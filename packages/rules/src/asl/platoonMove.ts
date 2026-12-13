import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, hexOf, statics, swHeldBy } from '../common/pieces';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { hasLos } from '../sk1/known';
import { moveInternals, type MoveState } from '../sk1/movement';
import { moveState } from '../sk1/moveState';
import { T, fireMarker, pieceOf, setTags } from '../sk1/status';
import { nearestSpine } from '../sk2/arc';
import { T2 } from '../sk2/status';
import { T3, inMotion, isBogged, isMobile, isWreck, moverDef, vcaOf, vehicle } from '../sk3/status';
import { vehicleEntryCost } from '../sk3/vehicleMove';

/*
 * Full ASL Platoon Movement for Radioless AFVs (ASLRB D14.1–D14.3).
 *
 * Two to four friendly mobile, non-wreck, non-immobilized, non-bogged, unmoved vehicles
 * forming a connected chain where each vehicle is within 3 hexes and in clear LOS of at
 * least one other member (D14.21) may declare Platoon Movement during their MPh (D14.2).
 *
 * On declaration, each vehicle receives its printed MP allowance minus 1 Start MP if not
 * already in Motion. Each impulse (`platoon.step`), participating vehicles step
 * simultaneously into adjacent hexes (updating hex, VCA, and remaining MP) while
 * maintaining the 3-hex LOS chain (D14.23), followed by DEFENDER First Fire windows.
 * Ending Platoon Movement (`platoon.end`) marks all platoon vehicles moved and clears
 * the platoon state (also auto-cleared when the MPh ends).
 */

export const PLATOON_EXT = 'asl.platoon';

const PLATOON_DFF_EXT = 'asl.platoon.dff';
const PLATOON_TAG = 'platoon';
const PLATOON_MIN = 2;
const PLATOON_MAX = 4;
const PLATOON_CHAIN_RANGE = 3;

export type PlatoonDeclareAction = Action & { type: 'platoon.declare'; vehicles: PieceId[] };
export type PlatoonStepAction = Action & { type: 'platoon.step'; steps: Record<PieceId, HexId> };
export type PlatoonEndAction = Action & { type: 'platoon.end' };

export type PlatoonAction = PlatoonDeclareAction | PlatoonStepAction | PlatoonEndAction;

export interface PlatoonActiveState {
  side: SideId;
  vehicles: PieceId[];
  impulses: number;
  mpRemaining: Record<PieceId, number>;
}

export interface PlatoonState {
  active: PlatoonActiveState | null;
}

interface PlatoonDffEntry {
  hex: HexId;
  units: PieceId[];
  mp: number;
}

interface PlatoonDffState {
  queue: PlatoonDffEntry[];
}

const EMPTY_PLATOON: PlatoonState = { active: null };

/** Current Platoon Movement state from `state.ext[PLATOON_EXT]`. */
export const platoonState = (env: QueryEnv): PlatoonState =>
  (env.state.ext[PLATOON_EXT] as PlatoonState | undefined) ?? EMPTY_PLATOON;

/** True if `vehicleId` is in the active Platoon Movement group. */
export const inPlatoon = (env: QueryEnv, vehicleId: PieceId): boolean =>
  platoonState(env).active?.vehicles.includes(vehicleId) ?? false;

const platoonDff = (env: QueryEnv): PlatoonDffState | undefined =>
  env.state.ext[PLATOON_DFF_EXT] as PlatoonDffState | undefined;

const setPlatoonState = (ctx: Ctx, state: PlatoonState) => ctx.emit('asl.platoon.state', { state });
const setPlatoonDff = (ctx: Ctx, dff: PlatoonDffState | null) => ctx.emit('asl.platoon.dff', { dff });

/** Whether a list of hex positions forms one connected graph under `edge(a, b)`. */
function isConnectedChain(hexes: HexId[], edge: (a: HexId, b: HexId) => boolean): boolean {
  if (hexes.length <= 1) return true;
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length > 0) {
    const i = queue.shift()!;
    for (let j = 0; j < hexes.length; j++) {
      if (seen.has(j)) continue;
      if (edge(hexes[i]!, hexes[j]!)) {
        seen.add(j);
        queue.push(j);
      }
    }
  }
  return seen.size === hexes.length;
}

/** Validate that `hexes` form a connected 3-hex chain with clear LOS (ASLRB D14.21). */
function chainIllegal(env: QueryEnv, hexes: HexId[], ref: 'D14.21' | 'D14.23'): string | null {
  const map = statics(env).map;
  const withinRange = isConnectedChain(hexes, (a, b) => map.distance(a, b) <= PLATOON_CHAIN_RANGE);
  if (!withinRange) {
    return `Platoon vehicles must remain in a connected chain within ${PLATOON_CHAIN_RANGE} hexes of another member (ASLRB ${ref})`;
  }
  const withinRangeAndLos = isConnectedChain(
    hexes,
    (a, b) => map.distance(a, b) <= PLATOON_CHAIN_RANGE && hasLos(env, a, b),
  );
  if (!withinRangeAndLos) {
    return `Platoon vehicles must maintain clear LOS along the ${PLATOON_CHAIN_RANGE}-hex chain (ASLRB ${ref})`;
  }
  return null;
}

/** Why one vehicle is ineligible to join a Platoon Movement declaration (ASLRB D14.2). */
function platoonVehicleIllegal(env: QueryEnv, id: PieceId, side: SideId): string | null {
  const p = env.state.pieces[id];
  if (!p || !vehicle(env, p)) return `${id} is not a vehicle (ASLRB D14.2)`;
  if (p.side !== side) return `${id} is not a friendly vehicle (ASLRB D14.2)`;
  if (p.loc.kind !== 'hex') return `${id} is not on the map (ASLRB D14.2)`;
  if (isWreck(p)) return `${id} is a wreck and may not use Platoon Movement (ASLRB D14.2)`;
  if (p.tags[T3.immob] === true) return `${id} is Immobilized and may not use Platoon Movement (ASLRB D14.2)`;
  if (isBogged(p)) return `${id} is Bogged and may not use Platoon Movement (ASLRB D14.2)`;
  if (p.tags[T3.dugIn] === true) return `${id} is dug-in and may not use Platoon Movement (ASLRB D14.2)`;
  if (!isMobile(p)) return `${id} is not mobile and may not use Platoon Movement (ASLRB D14.2)`;
  if (p.tags[T.moved] !== undefined) return `${id} has already moved this MPh (ASLRB D14.2)`;
  if (fireMarker(p) || swHeldBy(env.state, id).some((w) => fireMarker(w))) {
    return `${id} fired in the PFPh and may not move (ASLRB D14.2)`;
  }
  if (p.tags[T2.caLocked]) {
    return `${id} turned without MP at the end of the PFPh and may not move (ASLRB C3.22, D14.2)`;
  }
  return null;
}

/**
 * Why `side` may not declare Platoon Movement with `vehicles`, or null (ASLRB D14.2, D14.21).
 */
export function platoonDeclareIllegal(env: QueryEnv, vehicles: PieceId[], side: SideId): string | null {
  if (env.state.phase !== 'MPh') return 'Platoon Movement may only be declared in the Movement Phase (ASLRB D14.2)';
  if (env.state.attacker !== side) return 'Only the ATTACKER may declare Platoon Movement (ASLRB D14.2)';
  if (moveState(env)) return 'Finish moving the current stack first (ASLRB D14.2)';
  if (platoonState(env).active) return 'Platoon Movement is already active (ASLRB D14.2)';
  if (vehicles.length < PLATOON_MIN) return `Platoon Movement requires at least ${PLATOON_MIN} vehicles (ASLRB D14.2)`;
  if (vehicles.length > PLATOON_MAX) return `Platoon Movement is limited to at most ${PLATOON_MAX} vehicles (ASLRB D14.2)`;
  if (new Set(vehicles).size !== vehicles.length) return 'Duplicate vehicle in Platoon Movement declaration (ASLRB D14.2)';

  const hexes: HexId[] = [];
  for (const id of vehicles) {
    const why = platoonVehicleIllegal(env, id, side);
    if (why) return why;
    hexes.push(hexOf(env.state, env.state.pieces[id]!)!);
  }

  return chainIllegal(env, hexes, 'D14.21');
}

/** Entry MP cost for platoon vehicle `p` moving from `from` to adjacent `to`. */
function platoonEntryCost(env: QueryEnv, p: Piece, from: HexId, to: HexId, remaining: number): number {
  const map = statics(env).map;
  const viaRoad = map.roadHexside?.(from, to) ?? false;
  return vehicleEntryCost(env, p, from, to, { viaRoad, remaining });
}

/**
 * Why `side` may not execute `steps` as the next Platoon Movement impulse, or null (ASLRB D14.23).
 */
export function platoonStepIllegal(
  env: QueryEnv,
  steps: Record<PieceId, HexId>,
  side: SideId,
): string | null {
  const st = platoonState(env).active;
  if (!st) return 'No Platoon Movement is currently active (ASLRB D14.23)';
  if (st.side !== side) return 'Active Platoon Movement belongs to the other side (ASLRB D14.23)';
  if (env.state.phase !== 'MPh') return 'Platoon Movement steps are only allowed in the Movement Phase (ASLRB D14.23)';
  if (platoonDff(env)) return 'Resolve DEFENDER First Fire before the next Platoon impulse (ASLRB D14.23)';

  const entries = Object.entries(steps);
  if (entries.length === 0) return 'At least one platoon vehicle must step in an impulse (ASLRB D14.23)';

  const map = statics(env).map;
  for (const [vid, to] of entries) {
    if (!st.vehicles.includes(vid)) return `${vid} is not in the active platoon (ASLRB D14.23)`;
    const p = env.state.pieces[vid];
    if (!p || p.loc.kind !== 'hex' || !isMobile(p)) {
      return `${vid} is no longer mobile on the map (ASLRB D14.23)`;
    }
    const from = p.loc.hex;
    if (!map.hex(to)) return `No such hex ${to} (ASLRB D14.23)`;
    if (!map.neighbors(from).includes(to)) {
      return `${to} is not adjacent to ${from} for ${vid} (ASLRB D14.23)`;
    }
    const left = st.mpRemaining[vid] ?? 0;
    const cost = platoonEntryCost(env, p, from, to, left);
    if (!Number.isFinite(cost)) {
      return `${vid} cannot enter ${to} (ASLRB D14.23)`;
    }
    if (cost > left) {
      return `${vid} needs ${cost} MP to enter ${to} (${left} MP remaining; ASLRB D14.23)`;
    }
  }

  // Resulting positions of all on-map platoon vehicles must maintain the 3-hex LOS chain (D14.23).
  const resultingHexes: HexId[] = [];
  for (const vid of st.vehicles) {
    if (steps[vid] !== undefined) {
      resultingHexes.push(steps[vid]!);
    } else {
      const p = env.state.pieces[vid];
      if (p && p.loc.kind === 'hex') resultingHexes.push(p.loc.hex);
    }
  }
  if (resultingHexes.length >= 2) {
    const chainErr = chainIllegal(env, resultingHexes, 'D14.23');
    if (chainErr) return chainErr;
  }

  return null;
}

function platoonEndIllegal(env: QueryEnv, side: SideId): string | null {
  const st = platoonState(env).active;
  if (!st) return 'No Platoon Movement is currently active (ASLRB D14.2)';
  if (st.side !== side) return 'Active Platoon Movement belongs to the other side (ASLRB D14.2)';
  if (env.state.phase !== 'MPh') return 'Platoon Movement may only be ended in the Movement Phase (ASLRB D14.2)';
  if (platoonDff(env)) return 'Resolve DEFENDER First Fire before ending Platoon Movement (ASLRB D14.23)';
  return null;
}

function reAsk(ctx: Ctx) {
  const top = ctx.state.decisions[ctx.state.decisions.length - 1];
  if (top?.kind === PHASE_DECISION) ctx.popDecision(top.id);
  if (!ctx.state.result) askPhaseOwner(ctx, ctx.state.attacker);
}

/** Build a MoveState for one hex of a Platoon impulse so DEFENDER First Fire can target it. */
function platoonWindowMoveState(ctx: Ctx, entry: PlatoonDffEntry, st: PlatoonActiveState): MoveState | null {
  const units = entry.units.filter((u) => {
    const p = ctx.state.pieces[u];
    return !!p && p.loc.kind === 'hex' && p.loc.hex === entry.hex;
  });
  if (units.length === 0) return null;
  const lead = pieceOf(ctx, units[0]!);
  const d = moverDef(ctx, lead);
  if (!d) return null;
  const allowance: Record<PieceId, number> = {};
  const spent: Record<PieceId, number> = {};
  for (const u of units) {
    const up = pieceOf(ctx, u);
    const ud = moverDef(ctx, up) ?? d;
    const printed = ctx.query('unit.mf', { unit: u, stack: [u], doubleTime: false }, ud.mp);
    allowance[u] = printed;
    spent[u] = Math.max(0, printed - (st.mpRemaining[u] ?? 0));
  }
  const mpHere = Math.max(1, entry.mp);
  return {
    units,
    started: units,
    hex: entry.hex,
    off: null,
    allowance,
    spent,
    doubleTime: false,
    assault: false,
    hexesEntered: 1,
    roadOnly: false,
    viaRoad: false,
    mfHere: mpHere,
    firedHere: {},
    residualDrmHere: null,
    smokeTried: true,
    leaderBonus: [],
    from: null,
    trail: [{ hex: entry.hex, mp: mpHere }],
    vehicle: { started: true, stopped: false, sinceTurret: 0, origin: entry.hex },
    stack: `platoon.${st.impulses}.${entry.hex}`,
  };
}

/** Open the next queued DEFENDER First Fire window for the current Platoon impulse. */
function nextPlatoonDff(ctx: Ctx) {
  const dff = platoonDff(ctx);
  const st = platoonState(ctx).active;
  if (!dff || !st) return;
  const [head, ...rest] = dff.queue;
  if (!head) {
    setPlatoonDff(ctx, null);
    if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });
    reAsk(ctx);
    return;
  }
  setPlatoonDff(ctx, { queue: rest });
  const ms = platoonWindowMoveState(ctx, head, st);
  if (!ms) {
    nextPlatoonDff(ctx);
    return;
  }
  ctx.emit('sk1.move.state', { state: ms });
  moveInternals.offerFirstFire(ctx);
}

/** End active Platoon Movement, marking vehicles moved (optional) and clearing state. */
function finishPlatoon(ctx: Ctx, reason: string, markMoved: boolean) {
  const st = platoonState(ctx).active;
  if (!st) return;
  for (const vid of st.vehicles) {
    const p = ctx.state.pieces[vid];
    if (!p || p.loc.kind === 'eliminated') continue;
    setTags(ctx, vid, { [PLATOON_TAG]: null, ...(markMoved ? { [T.moved]: true } : {}) });
    if (markMoved) {
      for (const w of swHeldBy(ctx.state, vid)) setTags(ctx, w.id, { [T.moved]: true });
    }
  }
  if (platoonDff(ctx)) setPlatoonDff(ctx, null);
  if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });
  setPlatoonState(ctx, EMPTY_PLATOON);
  ctx.emit('asl.platoon.ended', { reason });
}

/** Legal `platoon.declare` actions offered by `legal()`. */
function legalDeclarations(env: QueryEnv): Omit<PlatoonDeclareAction, 'side' | 'decisionId'>[] {
  if (env.state.phase !== 'MPh' || moveState(env) || platoonState(env).active) return [];
  const side = env.state.attacker;
  const eligible = Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && !platoonVehicleIllegal(env, p.id, side))
    .sort(byId)
    .map((p) => p.id);
  if (eligible.length < PLATOON_MIN) return [];

  const out: Omit<PlatoonDeclareAction, 'side' | 'decisionId'>[] = [];
  const maxSubsetPool = eligible.slice(0, 8);
  const n = maxSubsetPool.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const pair = [maxSubsetPool[i]!, maxSubsetPool[j]!];
      if (!platoonDeclareIllegal(env, pair, side)) out.push({ type: 'platoon.declare', vehicles: pair });
      for (let k = j + 1; k < n; k++) {
        const triple = [maxSubsetPool[i]!, maxSubsetPool[j]!, maxSubsetPool[k]!];
        if (!platoonDeclareIllegal(env, triple, side)) out.push({ type: 'platoon.declare', vehicles: triple });
        for (let l = k + 1; l < n; l++) {
          const quad = [maxSubsetPool[i]!, maxSubsetPool[j]!, maxSubsetPool[k]!, maxSubsetPool[l]!];
          if (!platoonDeclareIllegal(env, quad, side)) out.push({ type: 'platoon.declare', vehicles: quad });
        }
      }
    }
  }
  return out;
}

export const aslPlatoonMoveModule: RuleModule = {
  id: 'asl.platoonMove',
  ref: 'ASLRB D14.1–D14.3',
  summary: 'Full ASL Platoon Movement for Radioless AFVs (ASLRB D14.1–D14.3): 2–4 vehicle 3-hex LOS chain, simultaneous impulse steps, and DEFENDER First Fire windows.',
  requires: ['sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    r.event<{ state: PlatoonState }>({
      type: 'asl.platoon.state',
      apply(d, p) {
        d.ext[PLATOON_EXT] = p.state;
      },
    });
    r.event<{ dff: PlatoonDffState | null }>({
      type: 'asl.platoon.dff',
      apply(d, p) {
        if (p.dff) d.ext[PLATOON_DFF_EXT] = p.dff;
        else delete d.ext[PLATOON_DFF_EXT];
      },
    });
    r.event<{ side: SideId; vehicles: PieceId[] }>({ type: 'asl.platoon.declared', apply() {} });
    r.event<{ steps: Record<PieceId, HexId>; mpSpent: number }>({ type: 'asl.platoon.impulse', apply() {} });
    r.event<{ reason: string }>({ type: 'asl.platoon.ended', apply() {} });

    r.redact({ id: 'asl.platoon.redact', ext: PLATOON_EXT, redactExt: (v) => v });
    r.redact({ id: 'asl.platoon.dff.redact', ext: PLATOON_DFF_EXT, redactExt: (v) => v });

    // Prevent starting other stacks or individual vehicles while a Platoon Movement is active.
    r.contribute({
      id: 'asl.platoon.no-other-move',
      query: 'move.cannotStart',
      ref: 'ASLRB D14.2',
      when: (_c, env) => !!platoonState(env).active,
      apply: (v) => v ?? 'Platoon Movement is active: finish or end it first (ASLRB D14.2)',
    });
    r.contribute({
      id: 'asl.platoon.no-other-vmove',
      query: 'vehicle.cannotStart',
      ref: 'ASLRB D14.2',
      when: (_c, env) => !!platoonState(env).active,
      apply: (v) => v ?? 'Platoon Movement is active: finish or end it first (ASLRB D14.2)',
    });

    // Advance Platoon impulse First Fire windows when the movement machinery returns control to the mover.
    r.on<{ decision: { kind: string; id: string } }>({
      id: 'asl.platoon.dff-next',
      event: 'decision.pushed',
      handler(ctx, ev) {
        const dff = platoonDff(ctx);
        if (!dff || ev.payload.decision.kind !== PHASE_DECISION || ctx.state.phase !== 'MPh') return;
        if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });
        if (dff.queue.length === 0) {
          setPlatoonDff(ctx, null);
          return;
        }
        ctx.popDecision(ev.payload.decision.id);
        nextPlatoonDff(ctx);
      },
    });

    // Auto-clear any active Platoon Movement when the MPh ends.
    r.on<{ phase: string }>({
      id: 'asl.platoon.mph-cleanup',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (platoonState(ctx).active) finishPlatoon(ctx, 'MPh ended', false);
      },
    });

    // ---------------------------------------------------------------- actions
    r.action<PlatoonDeclareAction>({
      type: 'platoon.declare',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => legalDeclarations(env),
      validate: (env, a) => platoonDeclareIllegal(env, a.vehicles, a.side),
      resolve(ctx, a) {
        const vehicles = [...a.vehicles].sort();
        const mpRemaining: Record<PieceId, number> = {};
        for (const vid of vehicles) {
          const p = pieceOf(ctx, vid);
          const d = moverDef(ctx, p)!;
          const printedMp = ctx.query('unit.mf', { unit: vid, stack: [vid], doubleTime: false }, d.mp);
          mpRemaining[vid] = inMotion(p) ? printedMp : Math.max(0, printedMp - 1);
          setTags(ctx, vid, { [PLATOON_TAG]: true });
        }
        setPlatoonState(ctx, {
          active: {
            side: a.side,
            vehicles,
            impulses: 0,
            mpRemaining,
          },
        });
        ctx.emit('asl.platoon.declared', { side: a.side, vehicles });
        reAsk(ctx);
      },
    });

    r.action<PlatoonStepAction>({
      type: 'platoon.step',
      decisionKinds: [PHASE_DECISION],
      legal: () => [],
      validate: (env, a) => platoonStepIllegal(env, a.steps, a.side),
      resolve(ctx, a) {
        const st = platoonState(ctx).active!;
        const map = statics(ctx).map;
        const steppedIds = Object.keys(a.steps).sort();

        // Compute entry costs and new VCAs simultaneously before mutating positions.
        const costs: Record<PieceId, number> = {};
        const newVcas: Record<PieceId, number> = {};
        for (const vid of steppedIds) {
          const p = pieceOf(ctx, vid);
          const from = hexOf(ctx.state, p)!;
          const to = a.steps[vid]!;
          const left = st.mpRemaining[vid] ?? 0;
          costs[vid] = platoonEntryCost(ctx, p, from, to, left);
          const fromCube = map.hex(from)!.cube;
          const toCube = map.hex(to)!.cube;
          newVcas[vid] = nearestSpine(fromCube, vcaOf(p), toCube) ?? vcaOf(p);
        }

        // Apply all steps simultaneously.
        const nextMp: Record<PieceId, number> = { ...st.mpRemaining };
        for (const vid of steppedIds) {
          const to = a.steps[vid]!;
          const p = pieceOf(ctx, vid);
          const d = moverDef(ctx, p);
          const vca = newVcas[vid]!;
          ctx.emit('piece.moved', { id: vid, loc: { kind: 'hex', hex: to } });
          setTags(ctx, vid, {
            [T3.vca]: vca,
            ...(d?.turret === 'NT' ? { [T2.ca]: vca } : {}),
            [T3.movingTarget]: true,
          });
          nextMp[vid] = Math.max(0, (nextMp[vid] ?? 0) - costs[vid]!);
        }

        const nextActive: PlatoonActiveState = {
          ...st,
          impulses: st.impulses + 1,
          mpRemaining: nextMp,
        };
        const mpSpent = Math.max(0, ...Object.values(costs));
        setPlatoonState(ctx, { active: nextActive });
        ctx.emit('asl.platoon.impulse', { steps: { ...a.steps }, mpSpent });

        // Group stepped vehicles by destination hex (sorted) and offer DEFENDER First Fire windows.
        const byHex = new Map<HexId, { units: PieceId[]; mp: number }>();
        for (const vid of steppedIds) {
          const to = a.steps[vid]!;
          const cur = byHex.get(to);
          const c = costs[vid]!;
          if (cur) {
            cur.units.push(vid);
            cur.mp = Math.max(cur.mp, c);
          } else {
            byHex.set(to, { units: [vid], mp: c });
          }
        }
        const queue: PlatoonDffEntry[] = [...byHex.entries()]
          .sort(([aHex], [bHex]) => (aHex < bHex ? -1 : aHex > bHex ? 1 : 0))
          .map(([hex, info]) => ({ hex, units: info.units.sort(), mp: info.mp }));

        setPlatoonDff(ctx, { queue });
        nextPlatoonDff(ctx);
      },
    });

    r.action<PlatoonEndAction>({
      type: 'platoon.end',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => (!platoonEndIllegal(env, env.state.attacker) ? [{ type: 'platoon.end' }] : []),
      validate: (env, a) => platoonEndIllegal(env, a.side),
      resolve(ctx) {
        finishPlatoon(ctx, 'ended', true);
        reAsk(ctx);
      },
    });
  },
};
