import type { Action, Ctx, Decision, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, isVehicleDef, otherSide, statics, swHeldBy } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import type { HexsideObstacle } from '../common/statics';
import { PHASE_DECISION, PHASE_DONE, type PhaseDoneFn } from '../common/turn';
import { knownEnemyAt } from '../sk1/known';
import { fireMarker, isBroken, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { levelOf } from '../sk2/elevation';
import { isTi } from './labor';
import { vehicle } from '../sk3/status';

/*
 * Wall Advantage (ASLRB B9.32–B9.323, B9.41) over the hexside obstacles in play: today the roadblocks (B29.3, a stone wall
 * "in all respects"); printed walls and hedges reuse it when a board has them.
 *
 * A unit claiming WA carries the `wa` tag (the Location it claimed in): it has WA over every wall hexside of its hex at
 * its level (B9.321), takes the wall TEM against fire across those hexsides and no in-hex TEM at all (B9.31), and denies
 * WA to every enemy unit across a shared wall hexside, which then may claim it over none of its hexsides (B9.321).
 * - Who may claim (B9.32): an armed, unbroken ground-level Infantry unit not in a pillbox, beneath an entrenchment, on top
 *   of Wire, nor in a Location holding a Known enemy unit, at the level of the wall (a Hillside wall: only from the higher
 *   hex, B9.6). Broken or unarmed units may (must, under B9.323) claim it beside a unit of theirs claiming it there.
 * - Mandatory WA (B9.323): a unit unable to claim an in-hex TEM of at least +1 claims WA as soon as it can, and cannot
 *   forfeit it voluntarily; the engine grants it after every move, status change and phase start, ATTACKER first.
 * - Voluntary claim and forfeit (B9.322): in the owner's MPh and APh, and at the end of any RPh (ASOP 1.32B,
 *   ATTACKER first): a `waRph` decision for the ATTACKER, then the DEFENDER, once both have done their rallying, offered
 *   only to a side with a claim or forfeit open to it; never by a pinned or TI unit.
 * - Loss (B9.32, B9.41): at once when the unit no longer qualifies (broken, pinned beneath nothing changes this, moved to
 *   another Location, an enemy in its Location), or when its hex has no wall hexside left (the roadblock removed).
 * - Vehicles (B9.32, B9.323): a vehicle may claim WA (and must, under B9.323) unless it is eligible for an in-hex TEM of +1
 *   or more; a vehicle subject to the wall TEM is HD to Direct Fire ordnance instead (B9.36, `asl/hullDown.ts`). Its wall
 *   TEM against non-ordnance (an IFT attack on its crew) is `asl/roadblocks.ts` (B9.36); Bypass WA (B9.32) waits for VBM.
 * Concealment (B9.324): a claim, voluntary or mandatory, over a hexside a "?" or concealed enemy may hold WA over is
 * contested (`WA_CONTEST`, built by the concealment module). Deluxe ASL per-hexside WA waits for its chapter.
 */

export const WA_TAG = 'wa';
export type WaAction = Action & { type: 'wa.claim' | 'wa.forfeit'; unit: PieceId };
/** The end-of-RPh WA step (B9.322, ASOP 1.32B): the ATTACKER's, then the DEFENDER's. */
export const WA_RPH_DECISION = 'waRph';
const WA_RPH_EXT = 'asl.wa.rph';

const obstacles = (env: QueryEnv): HexsideObstacle[] => env.query('los.hexsides', {}, []);
/** The hex across obstacle `o` from `hex` (one of its two hexes). */
export const acrossObstacle = (o: HexsideObstacle, hex: HexId): HexId => (o.a === hex ? o.b : o.a);

/** The wall hexsides of a unit's hex it could have WA over: at its level, from the higher hex of a Hillside wall (B9.32, B9.6). */
export function wallSidesOf(env: QueryEnv, p: Piece): HexsideObstacle[] {
  if (p.loc.kind !== 'hex' || p.loc.level || p.loc.sub) return [];
  const hex = p.loc.hex;
  return obstacles(env).filter((o) => (o.a === hex || o.b === hex) && levelOf(env, hex) === o.level);
}

/** Holds WA in the Location it claimed it in. */
export const hasWa = (env: QueryEnv, p: Piece | undefined): boolean => !!p && typeof p.tags[WA_TAG] === 'string' && locOf(env.state, p) === p.tags[WA_TAG];
/** Holds WA over `o` (B9.321: over every possible wall hexside of its hex). */
export const hasWaOver = (env: QueryEnv, p: Piece, o: HexsideObstacle): boolean => hasWa(env, p) && wallSidesOf(env, p).some((x) => x.id === o.id);

/** A "?" counter: a Dummy stack may claim WA as a concealed unit may (B9.324). */
const isCzPiece = (p: Piece) => p.defId === 'asl.cz' || p.defId === 'asl.cz5';
/** A unit whose WA the other side cannot see: concealed, or a "?" (B9.324: contested when claimed against, not refused). */
const unseen = (p: Piece) => isCzPiece(p) || p.tags['concealed'] === true;

const armed = (env: QueryEnv, p: Piece): boolean => {
  if (isCzPiece(p)) return true;
  const v = vehicle(env, p);
  if (v) return !!v.ma || Object.values(v.mg).some((fp) => !!fp);
  const m = mmc(env, p);
  if (m) return (m.fp ?? 0) > 0 || swHeldBy(env.state, p.id).length > 0;
  return swHeldBy(env.state, p.id).length > 0;
};

/** The enemy units across a wall hexside of `p`'s hex that claim WA (and so deny it to `p`, B9.321). */
export function waDeniers(env: QueryEnv, p: Piece): Piece[] {
  if (p.loc.kind !== 'hex') return [];
  const hex = p.loc.hex;
  const enemy = otherSide(env.state, p.side);
  const across = new Set(wallSidesOf(env, p).map((o) => acrossObstacle(o, hex)));
  return Object.values(env.state.pieces)
    .filter((e) => e.side === enemy && e.loc.kind === 'hex' && across.has(e.loc.hex) && hasWa(env, e))
    .sort(byId);
}

/**
 * Why `p` may not hold WA (B9.32), or null. `withOthers`: units of its side in its Location claim WA, which lets a broken or
 * unarmed unit claim it too.
 */
export function waIneligible(env: QueryEnv, p: Piece, withOthers = false): string | null {
  if (p.loc.kind !== 'hex') return 'Not on the map';
  const isVehicle = isVehicleDef(defOf(env, p));
  if (isVehicle) {
    // B9.32: of vehicles only "a vehicle eligible to receive in-hex TEM of ≥ 1" is barred (Height Advantage excepted: it is
    // no in-hex TEM here); a wreck is no unit. Column/Convoy, bridges and VBM do not exist here.
    if (p.tags['wreck'] === true) return 'A wreck is not a unit';
    if (env.query('hex.tem', { hex: locOf(env.state, p)! }, 0) >= 1) return 'In-hex TEM of +1 or more: no WA for a vehicle (ASLRB B9.32)';
  } else if (!mmc(env, p) && !smc(env, p) && !isCzPiece(p)) return 'Not an Infantry unit';
  if (p.loc.level || p.loc.sub === 'pb') return p.loc.sub === 'pb' ? 'A unit in a pillbox may not claim WA (ASLRB B9.32)' : 'Only a ground-level unit may claim WA (ASLRB B9.32)';
  if (wallSidesOf(env, p).length === 0) return 'No wall hexside of its hex at its level (ASLRB B9.32, B9.6)';
  if (p.loc.pos?.ent) return 'A unit beneath an entrenchment may not claim WA (ASLRB B9.32)';
  if (p.loc.pos?.wire === 'on') return 'A unit on top of Wire may not claim WA (ASLRB B9.32)';
  if (knownEnemyAt(env, locOf(env.state, p)!, p.side).length) return 'An enemy unit is in its Location (ASLRB B9.32)';
  if ((isBroken(p) || !armed(env, p)) && !withOthers) return `${isBroken(p) ? 'A broken' : 'An unarmed'} unit claims WA only beside a unit of its side claiming it (ASLRB B9.32)`;
  return null;
}

/** A unit unable to claim an in-hex TEM of at least +1 must claim WA (B9.323). */
export const mandatoryWa = (env: QueryEnv, p: Piece): boolean => p.loc.kind === 'hex' && env.query('hex.tem', { hex: locOf(env.state, p)! }, 0) < 1;

const othersClaim = (env: QueryEnv, p: Piece) => Object.values(env.state.pieces).some((q) => q.id !== p.id && q.side === p.side && locOf(env.state, q) === locOf(env.state, p) && hasWa(env, q) && !isBroken(q) && armed(env, q));

/** Why `p` may not claim WA now of its own choice (B9.32, B9.321, B9.322), or null. */
export function waClaimIllegal(env: QueryEnv, p: Piece): string | null {
  if (hasWa(env, p)) return 'Already claiming WA';
  const why = waIneligible(env, p, othersClaim(env, p));
  if (why) return why;
  if (isPinned(p) || isTi(p)) return 'A pinned or TI unit cannot voluntarily claim or forfeit WA (ASLRB B9.322)';
  // B9.322 ties a claim in the MPh to the unit's movement: one that Prep Fired may not claim it then (Q&A [K33] to B9.322).
  if (env.state.phase === 'MPh' && fireMarker(p) === 'prep') return 'A unit that Prep Fired cannot claim WA in its MPh (ASLRB B9.322)';
  // Nor one marked for Opportunity Fire (Q&A to B9.322: "No").
  if (env.state.phase === 'MPh' && fireMarker(p) === 'opp') return 'A unit designated Opportunity Fire cannot claim WA in its MPh (ASLRB B9.322, A7.25)';
  // A concealed or Dummy denier is contested when the claim is made (B9.324), never refused up front: whether it holds WA
  // is not the claimant's to know.
  const d = waDeniers(env, p).filter((e) => !unseen(e));
  if (d.length) return `Denied: the enemy across ${d[0]!.loc.kind === 'hex' ? d[0]!.loc.hex : ''} claims WA over the shared hexside (ASLRB B9.321)`;
  return null;
}
/** Why `p` may not forfeit WA now of its own choice (B9.322, B9.323), or null. */
export function waForfeitIllegal(env: QueryEnv, p: Piece): string | null {
  if (!hasWa(env, p)) return 'Not claiming WA';
  if (isPinned(p) || isTi(p)) return 'A pinned or TI unit cannot voluntarily claim or forfeit WA (ASLRB B9.322)';
  if (mandatoryWa(env, p)) return 'Mandatory WA: with no in-hex TEM of +1 or more it cannot be forfeited (ASLRB B9.323)';
  return null;
}

/** Whether `side` may claim or forfeit WA of its own choice in this decision (B9.322). */
const waPhase = (env: QueryEnv, side: SideId, d?: Pick<Decision, 'kind' | 'owner'>): boolean => {
  if (env.state.phase === 'MPh' || env.state.phase === 'APh') return env.state.attacker === side && (!d || d.kind === PHASE_DECISION);
  return env.state.phase === 'RPh' && !!d && d.kind === WA_RPH_DECISION && d.owner === side;
};
/** A claim or forfeit `side` could make of its own choice now (B9.32, B9.322, B9.323). */
const waChoices = (env: QueryEnv, side: SideId): boolean =>
  Object.values(env.state.pieces).some((p) => p.side === side && p.loc.kind === 'hex' && (!waClaimIllegal(env, p) || !waForfeitIllegal(env, p)));

function setWa(ctx: Ctx, p: Piece, on: boolean, reason: string, mandatory = false) {
  setTags(ctx, p.id, { [WA_TAG]: on ? (locOf(ctx.state, p) as string) : null });
  ctx.emit('asl.wa.changed', { unit: p.id, wa: on, reason, ...(mandatory ? { mandatory: true } : {}) });
}

/** The mandatory claims already contested under B9.324, as `unit@Location` (once per Location the unit stands in). */
const CONTESTED_EXT = 'asl.wa.contested';
const contested = (env: QueryEnv): string[] => (env.state.ext[CONTESTED_EXT] as string[] | undefined) ?? [];
const contestKey = (env: QueryEnv, p: Piece) => `${p.id}@${locOf(env.state, p)}`;
/** Records that `p`'s claim in its Location has been contested (keys of units no longer where they were are dropped). */
function markContested(ctx: Ctx, p: Piece) {
  const here = new Set(Object.values(ctx.state.pieces).map((q) => (q.loc.kind === 'hex' ? contestKey(ctx, q) : '')));
  ctx.emit('asl.wa.contested', { keys: [...new Set([...contested(ctx).filter((k) => here.has(k)), contestKey(ctx, p)])].sort() });
}

/** The engine's part of WA: forfeits that are forced (B9.32, B9.41) and the mandatory claims (B9.323), ATTACKER first. */
function sweep(ctx: Ctx) {
  if (ctx.state.phase === 'setup') return;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const pieces = Object.values(ctx.state.pieces).sort(byId);
    for (const p of pieces) {
      if (p.tags[WA_TAG] === undefined) continue;
      const moved = locOf(ctx.state, p) !== p.tags[WA_TAG];
      const why = moved ? 'entered another Location (ASLRB B9.41)' : waIneligible(ctx, p, othersClaim(ctx, p));
      if (why) {
        setWa(ctx, p, false, why);
        changed = true;
      }
    }
    const order = (q: Piece) => (q.side === ctx.state.attacker ? 0 : 1);
    for (const p of Object.values(ctx.state.pieces).sort((x, y) => order(x) - order(y) || byId(x, y))) {
      const fresh = ctx.state.pieces[p.id]!;
      if (hasWa(ctx, fresh) || fresh.loc.kind !== 'hex' || isCzPiece(fresh) || !mandatoryWa(ctx, fresh)) continue;
      if (waIneligible(ctx, fresh, othersClaim(ctx, fresh)) || waDeniers(ctx, fresh).some((e) => !unseen(e))) continue;
      // B9.324: the claim is made against concealed units or "?" across a shared hexside too: once per Location the
      // claimant reaches, the "?" side shows a non-Dummy unit holding WA there or forfeits it. Opened whether or not the
      // "?" across holds WA (the claimant cannot know), so its opening tells nothing.
      if (waUnseenAcross(ctx, fresh).length) {
        if (!contested(ctx).includes(contestKey(ctx, fresh))) {
          markContested(ctx, fresh);
          if (!ctx.proc<WaContestFn>(WA_CONTEST)(ctx, fresh)) continue;
        }
        const now = ctx.state.pieces[fresh.id];
        if (!now || hasWa(ctx, now) || waDeniers(ctx, now).length || waIneligible(ctx, now, othersClaim(ctx, now))) continue;
      }
      setWa(ctx, fresh, true, 'no in-hex TEM of +1 or more (ASLRB B9.323)', true);
      changed = true;
    }
    if (!changed) break;
  }
}

export const aslWallAdvantageModule: RuleModule = {
  id: 'asl.wallAdvantage',
  ref: 'ASLRB B9.32–B9.323, B9.41',
  summary: 'Wall Advantage over hexside obstacles: who may claim it, mandatory WA, denial across a shared hexside, loss on moving.',
  requires: ['sk1.movement', 'asl.labor'],
  install(r) {
    r.event<{ unit: PieceId; wa: boolean; reason: string; mandatory?: true }>({ type: 'asl.wa.changed', apply() {} });
    r.event<{ keys: string[] }>({
      type: 'asl.wa.contested',
      apply(d, p) {
        if (p.keys.length) d.ext[CONTESTED_EXT] = p.keys;
        else delete d.ext[CONTESTED_EXT];
      },
    });
    // B9.324's contest: none without a concealment ruleset; any concealed or Dummy denier then simply forfeits.
    r.procedure<WaContestFn>(WA_CONTEST, () => (ctx, p) => {
      for (const e of waDeniers(ctx, p)) setWa(ctx, e, false, 'a claim across the hexside (ASLRB B9.324)');
      return true;
    });
    let busy = false;
    const run = (ctx: Ctx) => {
      if (busy || !obstacles(ctx).length) return;
      busy = true;
      try {
        sweep(ctx);
      } finally {
        busy = false;
      }
    };
    for (const event of ['piece.moved', 'piece.tagged', 'piece.eliminated', 'turn.phaseStarted', 'asl.fort.removed', 'asl.fort.revealed']) r.on({ id: `asl.wa.sweep.${event}`, event, handler: run });

    // B9.322: at the end of any RPh, ASOP 1.32B, the ATTACKER first: once the DEFENDER's rallying is done, the
    // ATTACKER's WA step and then the DEFENDER's, each only for a side with a claim or forfeit open to it.
    r.event<{ step: 'attacker' | 'defender' | null }>({
      type: 'asl.wa.rph',
      apply(d, p) {
        if (p.step) d.ext[WA_RPH_EXT] = p.step;
        else delete d.ext[WA_RPH_EXT];
      },
    });
    const askWa = (ctx: Ctx, side: SideId) => ctx.pushDecision({ kind: WA_RPH_DECISION, owner: side, deadlineClass: 'turn' });
    const nextWaStep = (ctx: Ctx) => {
      const att = ctx.state.attacker;
      const def = otherSide(ctx.state, att);
      const step = ctx.state.ext[WA_RPH_EXT] as 'attacker' | 'defender' | undefined;
      if (!step && waChoices(ctx, att)) {
        ctx.emit('asl.wa.rph', { step: 'attacker' });
        askWa(ctx, att);
        return;
      }
      if (step !== 'defender' && waChoices(ctx, def)) {
        ctx.emit('asl.wa.rph', { step: 'defender' });
        askWa(ctx, def);
        return;
      }
      if (step) ctx.emit('asl.wa.rph', { step: null });
      const decision: Decision = { id: 'auto', kind: PHASE_DECISION, owner: def, deadlineClass: 'turn' };
      ctx.proc<PhaseDoneFn>(PHASE_DONE)(ctx, { ...decision, data: { waDone: true } });
    };
    r.procedure<PhaseDoneFn>(PHASE_DONE, (next) => (ctx, decision) => {
      if (ctx.state.phase !== 'RPh' || decision.owner === ctx.state.attacker || decision.data?.['waDone'] || !obstacles(ctx).length) return next!(ctx, decision);
      nextWaStep(ctx);
    });
    r.action<Action & { type: 'wa.done' }>({
      type: 'wa.done',
      decisionKinds: [WA_RPH_DECISION],
      legal: () => [{ type: 'wa.done' }],
      resolve(ctx) {
        ctx.popDecision();
        nextWaStep(ctx);
      },
    });

    for (const type of ['wa.claim', 'wa.forfeit'] as const) {
      r.action<WaAction>({
        type,
        decisionKinds: [PHASE_DECISION, WA_RPH_DECISION],
        legal(env, d) {
          if (!obstacles(env).length || !waPhase(env, d.owner, d)) return [];
          return Object.values(env.state.pieces)
            .filter((p) => p.side === d.owner && p.loc.kind === 'hex')
            .sort(byId)
            .filter((p) => (type === 'wa.claim' ? !waClaimIllegal(env, p) : !waForfeitIllegal(env, p)))
            .map((p) => ({ type, unit: p.id }) as WaAction);
        },
        validate(env, a) {
          const p = env.state.pieces[a.unit];
          if (!p || p.side !== a.side) return 'Not your unit';
          const d = env.state.decisions[env.state.decisions.length - 1];
          if (!waPhase(env, a.side, d)) return env.state.phase === 'RPh' ? 'In the RPh WA is claimed or forfeited at its end, the ATTACKER first (ASLRB B9.322)' : 'WA is claimed or forfeited in your MPh or APh, or at the end of a RPh (ASLRB B9.322)';
          return type === 'wa.claim' ? waClaimIllegal(env, p) : waForfeitIllegal(env, p);
        },
        resolve(ctx, a) {
          // B9.324: a claim over a hexside a concealed or Dummy enemy may hold WA over is contested first.
          if (type === 'wa.claim' && waUnseenAcross(ctx, pieceOf(ctx, a.unit)).length) markContested(ctx, pieceOf(ctx, a.unit));
          const ok = type === 'wa.forfeit' || ctx.proc<WaContestFn>(WA_CONTEST)(ctx, pieceOf(ctx, a.unit));
          if (ok) setWa(ctx, pieceOf(ctx, a.unit), type === 'wa.claim', type === 'wa.claim' ? 'claimed (ASLRB B9.322)' : 'forfeited (ASLRB B9.322)');
          // The end-of-RPh step stays open for more claims until the side is done (or has nothing left to choose).
          const d = ctx.state.decisions[ctx.state.decisions.length - 1];
          if (d?.kind === WA_RPH_DECISION && !waChoices(ctx, a.side)) {
            ctx.popDecision();
            nextWaStep(ctx);
          }
        },
      });
    }
    void statics;
  },
};

/**
 * B9.324: `p` claims WA over a hexside an enemy concealed unit or Dummy stack may hold it over. True when the claim stands
 * (the enemy's WA forfeited), false when the enemy showed a non-Dummy unit and keeps it.
 */
export const WA_CONTEST = 'asl.wa.contest';
export type WaContestFn = (ctx: Ctx, p: Piece) => boolean;

/** Units across a wall hexside of `p` the claimant cannot see the WA of (concealed, or "?"): who a claim is contested with. */
export function waUnseenAcross(env: QueryEnv, p: Piece): Piece[] {
  if (p.loc.kind !== 'hex') return [];
  const hex = p.loc.hex;
  const enemy = otherSide(env.state, p.side);
  const across = new Set(wallSidesOf(env, p).map((o) => acrossObstacle(o, hex)));
  return Object.values(env.state.pieces).filter((e) => e.side === enemy && e.loc.kind === 'hex' && across.has(e.loc.hex) && unseen(e)).sort(byId);
}

/** Forfeit `e`'s WA (B9.324). */
export const forfeitWa = (ctx: Ctx, e: Piece, reason: string) => setWa(ctx, e, false, reason);

/** The WA a viewer may see for the board's chits: the units claiming it, by Location. */
export function waUnits(env: QueryEnv): Record<LocId, PieceId[]> {
  const out: Record<LocId, PieceId[]> = {};
  for (const p of Object.values(env.state.pieces).sort(byId)) if (hasWa(env, p)) (out[locOf(env.state, p)!] ??= []).push(p.id);
  return out;
}
