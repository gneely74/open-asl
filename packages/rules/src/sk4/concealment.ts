import type { Action, Ctx, Decision, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, hexOf, isVehicleDef, otherSide, personnelAt, statics, swHeldBy, unitsAt } from '../common/pieces';
import { hexOfLoc, locKey, locOf, type LocId } from '../common/location';
import { UNKNOWN_DEF_ID } from '../common/statics';
import { PHASE_DECISION, PHASE_DONE, type PhaseDoneFn } from '../common/turn';
import { FP, areaFireColumn, type ApplyResultFn, type FireAttackCtx, type FireMode } from '../sk1/fire';
import { hasLos, isVisibleTo, knownEnemyAt } from '../sk1/known';
import { MOVE_ENTER, MOVE_ENTERED, moveInternals, moveState, type MoveEnteredFn, type MoveEnterFn } from '../sk1/movement';
import { P as MP, type CasualtyFn, type UnitFn } from '../sk1/morale';
import { ROUT_ENTER, ROUT_START_SIDE, type RoutEnterFn, type RoutStartSideFn } from '../sk1/rout';
import { OFFBOARD_SETUP_DECISION, SETUP_PLACED, type SetupAction, type SetupPlacedFn } from '../sk1/scenario';
import { gun, isBroken, isGoodOrder, mmc, pieceOf, setTags, smc, sw } from '../sk1/status';
import { isWoodsRoad, terrainOf } from '../sk1/terrain';
import { REVEAL_GUN } from '../sk2/guns';
import { heightAdvantageHex } from '../sk2/elevation';
import { hiddenActs, revealHex } from '../sk2/hip';
import { isEmplaced, isHidden } from '../sk2/status';
import { PTO_TERRAIN_MODULE } from './pto';
import { T4, concealedAt, isConcealed, standInDoneTags } from './status';

export const CONCEALMENT_MODULE = 'concealment';
/** The RtPh offer to a side with concealed units in LOS of an enemy broken unit: drop the "?" now, or keep it (SK4 8.3.4). */
export const CONCEAL_RTPH_DECISION = 'concealRtPh';
const EXT = 'sk4.concealment';

interface ConcealmentState {
  /** OB concealment counters each side has used at setup (SK4 8.3: "one (only) concealment counter" per stack). */
  obUsed: Record<SideId, number>;
  /** The rout step ("turn:attacker:side") whose 8.3.4 offer has been made, so it is asked once. */
  rtphOffered?: string;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Whether a Location is Concealment Terrain (SK4 8.3: jungle, palm trees, kunai, bamboo, huts, buildings). */
    'hex.concealmentTerrain': { ctx: { hex: HexId }; value: boolean };
    /** Whether concealment is in play: by default the SK4 test (PTO Terrain, or the card's SSR); full ASL: always (A12). */
    'concealment.active': { ctx: Record<string, never>; value: boolean };
    /**
     * Whether a ruleset plays its own concealment where the Starter Kit's differs (full ASL: the A12.121 Table, Dummies,
     * Detection); the SK4 parts it replaces then stand aside. Default false.
     */
    'concealment.fullAsl': { ctx: Record<string, never>; value: boolean };
    /**
     * Whether a "?" lost for `reason` comes off in the LOS of a Good Order enemy of `side` to one of `hexes`: by default
     * any such LOS (SK4 8.3); full ASL limits it by range per the Concealment Table (A12.121, A12.14).
     */
    'concealment.lossSeen': { ctx: { hexes: HexId[]; side: SideId; reason: string; units?: PieceId[] }; value: boolean };
    /**
     * Whether a "?" stack of `side` stands in a Location apart from its concealed units: full ASL's "?" counters, a Dummy
     * stack included (ASLRB A12.11). None in the Starter Kit, whose "?" is the concealed units' own.
     */
    'concealment.stackAt': { ctx: { loc: LocId; side: SideId }; value: boolean };
    /**
     * The row of the Concealment Table a unit's "?" is judged on: 'infantry' by default (SK4 8.3 has one rule for all); full
     * ASL: 'gun' for Infantry manning an Emplaced Gun, 'vehicle' for a vehicle or Infantry manning an unemplaced Gun (A12.121).
     */
    'concealment.row': { ctx: { unit: PieceId }; value: 'infantry' | 'gun' | 'vehicle' };
  }
}

/** Concealment is in play: PTO Terrain is in effect, or the card says so by SSR (SK4 8.3). */
export const concealmentActive = (env: QueryEnv) => env.query('concealment.active', {}, statics(env).scenario.ssr.some((s) => s.module === PTO_TERRAIN_MODULE || s.module === CONCEALMENT_MODULE));
/** The Starter Kit's own concealment (not a ruleset that replaces parts of it, `concealment.fullAsl`). */
const skOnly = (env: QueryEnv) => !env.query('concealment.fullAsl', {}, false);

const isInfantry = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);
/**
 * A unit that may hold a "?": Infantry (SK4 8.3), and in full ASL a vehicle too (ASLRB A12.2: "The rules of concealment
 * apply equally to vehicles (and their PRC)"); a wreck has no crew and drops it (`dropConcealment`), never gains one.
 */
const concealable = (env: QueryEnv, p: Piece, gaining = false) => isInfantry(env, p) || (!skOnly(env) && isVehicleDef(defOf(env, p)) && !(gaining && p.tags['wreck'] === true));
const stateOf = (env: QueryEnv): ConcealmentState => (env.state.ext[EXT] as ConcealmentState | undefined) ?? { obUsed: {} };

/**
 * Enemies of `side` whose LOS to `hex` denies or costs Concealment: non-HIP enemy ground units in Good Order (loss, SK4
 * 8.3) or merely unbroken (gain, 8.3.1). Vehicles count as Known Enemy Units (SK4 glossary) unless wrecked.
 */
export function enemyLosTo(env: QueryEnv, hex: LocId, side: SideId, who: 'goodOrder' | 'unbroken'): Piece[] {
  const enemy = otherSide(env.state, side);
  return Object.values(env.state.pieces)
    .filter((e) => {
      if (e.side !== enemy || e.loc.kind !== 'hex' || isHidden(e)) return false;
      if (isInfantry(env, e)) {
        if (isBroken(e)) return false;
        if (who === 'goodOrder' && !isGoodOrder(env, e)) return false;
      } else if (!isVehicleDef(defOf(env, e)) || e.tags['wreck'] === true) return false;
      return hasLos(env, locKey(e.loc), hex);
    })
    .sort(byId);
}

/** A unit with the Gun it mans (8.3.3: "Guns share the concealment status of their manning Infantry"). */
const withGun = (env: QueryEnv, unit: PieceId): PieceId[] => [unit, ...swHeldBy(env.state, unit).filter((w) => gun(env, w)).map((w) => w.id)];

/** Full ASL: a "?"-loss activity no unconcealed Good Order enemy saw (the ruleset that installs it decides what follows). */
export const CZ_UNSEEN_LOSS = 'sk4.concealment.unseenLoss';
export type UnseenLossFn = (ctx: Ctx, units: PieceId[], reason: string, hexes: HexId[]) => void;

/** Full ASL: an Emplaced Gun's shot and its "?" (ASLRB A12.121 Case G): `units` are its firer and any director. */
export const CZ_CASE_G = 'sk4.concealment.caseG';
export type CaseGFn = (ctx: Ctx, units: PieceId[], dr: [number, number], range?: number) => void;

/** The "?" comes off these units (and the Guns they man). `ifSeen`: only when a Good Order enemy has a LOS to one of those hexes. */
export function dropConcealment(ctx: Ctx, units: PieceId[], reason: string, ifSeen?: HexId[]) {
  // Full ASL: a hidden unit making a "?"-loss activity is first placed beneath a "?" where the ruleset says so (ASLRB
  // A12.31, A12.32; Q&A [K33] to A12.14 & A12.3), then the Table decides as for any concealed unit. Otherwise it stays hidden.
  if (!skOnly(ctx)) for (const id of [...new Set(units)].sort()) hiddenActs(ctx, id, reason, 'stay');
  const dropping = [...new Set(units)].map((u) => ctx.state.pieces[u]).filter((p): p is Piece => !!p && isConcealed(p) && concealable(ctx, p));
  if (dropping.length === 0) return;
  // Full ASL: the Table's rows judge the same activity by different ranges (A12.121: a vehicle's or unemplaced Gun's
  // firing or moving costs it at any range in a Good Order LOS, an Infantry unit's within 16 hexes), so each row is judged
  // on its own.
  if (ifSeen && !skOnly(ctx)) {
    const rows = new Map<string, PieceId[]>();
    for (const p of dropping) {
      const row = ctx.query('concealment.row', { unit: p.id }, 'infantry');
      rows.set(row, [...(rows.get(row) ?? []), p.id]);
    }
    if (rows.size > 1) {
      for (const ids of rows.values()) dropConcealment(ctx, ids, reason, ifSeen);
      return;
    }
  }
  if (ifSeen && !ctx.query('concealment.lossSeen', { hexes: ifSeen, side: dropping[0]!.side, reason, units: dropping.map((p) => p.id) }, ifSeen.some((h) => enemyLosTo(ctx, h, dropping[0]!.side, 'goodOrder').length > 0))) {
    // Full ASL: no unconcealed Good Order enemy sees it, but a concealed or hidden one may choose to (A12.14).
    if (!skOnly(ctx)) ctx.proc<UnseenLossFn>(CZ_UNSEEN_LOSS)(ctx, dropping.map((p) => p.id), reason, ifSeen);
    return;
  }
  const byHex = new Map<string, PieceId[]>();
  for (const p of dropping) {
    const hex = hexOf(ctx.state, p) ?? '';
    byHex.set(hex, [...(byHex.get(hex) ?? []), p.id]);
    for (const id of withGun(ctx, p.id)) if (isConcealed(pieceOf(ctx, id))) setTags(ctx, id, { [T4.concealed]: null });
  }
  for (const [hex, ids] of byHex) ctx.emit('sk4.concealment.lost', { units: ids, hex, side: dropping[0]!.side, reason });
}

/** The "?" goes on these units and the Guns they man. */
export function gainConcealment(ctx: Ctx, units: PieceId[], reason: string) {
  const gaining = [...new Set(units)].map((u) => ctx.state.pieces[u]).filter((p): p is Piece => !!p && !isConcealed(p) && concealable(ctx, p, true));
  if (gaining.length === 0) return;
  const byHex = new Map<string, PieceId[]>();
  for (const p of gaining) {
    const hex = hexOf(ctx.state, p) ?? (p.loc.kind === 'offboard' ? (p.loc.hex ?? '') : '');
    byHex.set(hex, [...(byHex.get(hex) ?? []), p.id]);
    for (const id of withGun(ctx, p.id)) setTags(ctx, id, { [T4.concealed]: true });
  }
  for (const [hex, ids] of byHex) ctx.emit('sk4.concealment.gained', { units: ids, hex, side: gaining[0]!.side, reason });
}

const isConcealmentTerrain = (env: QueryEnv, hex: HexId) => env.query('hex.concealmentTerrain', { hex }, !!terrainOf(env, hex).concealment);

/**
 * Is a unit of `side` entering `hex` in Open Ground "as defined for purposes of Interdiction" (SK4 8.3) in the LOS of a
 * Good Order enemy? That is a hex where an enemy could apply the -1 FFMO DRM (SK4 3.6), and "the FFMO DRM is negated if
 * there is a Hindrance between": so Open Ground terrain (or a Woods-Road entered along its road, out of the woods) seen
 * by a Good Order enemy along an unhindered LOS. SMOKE in the hex itself hinders that LOS too (ASLRB A4.6: a Hindrance
 * "between the target and firer or in the target Location itself" negates FFMO). Nor can an enemy below: a unit eligible
 * for the +1 Height Advantage TEM "is not subject to Interdiction or FFMO" from it (SK4 1.1.1), unless, in the MPh, it
 * crossed a Crest Line into the hex through the hexside that enemy's LOS crosses (`from`, the hex it moved from).
 */
function seenInTheOpen(env: QueryEnv, hex: HexId, side: SideId, viaRoad: boolean, from?: HexId | null): boolean {
  const open = env.query('hex.openGround', { hex }, false);
  if (!open && !(viaRoad && isWoodsRoad(env, hex))) return false;
  return enemyLosTo(env, hex, side, 'goodOrder').some((e) => {
    const at = locOf(env.state, e)!;
    const los = env.query('los.trace', { from: at, to: hex }, { clear: true, hindrance: 0, parts: [] });
    return los.clear && los.hindrance === 0 && (open || !los.woods?.includes(hex)) && !heightAdvantageHex(env, hex, [at], from ? { from } : undefined);
  });
}

export type ConcealAction = Action & { type: 'conceal.drop'; units: PieceId[] };

/**
 * Concealment (SK4 8.3): a "?" on an Infantry stack hides its contents from the enemy and makes attacks on it Area Fire
 * (+2 To Hit for ordnance), at the price of coming off whenever the stack fires, moves in the open, is hit, and so on.
 * The tag `concealed` sits on each concealed unit (and the Gun it mans); the counter the board shows is the side's
 * concealed subset of a hex. In play only when PTO Terrain is in effect or the card says so by SSR.
 */
export const concealmentModule: RuleModule = {
  id: 'sk4.concealment',
  ref: 'SK4 8.3',
  summary: 'Concealment counters: setup under "?", loss by acting in enemy LOS, gain at the end of the Player Turn, Area Fire and ambush effects.',
  requires: ['sk1.scenario', 'sk1.fire', 'sk1.movement', 'sk1.rout', 'sk1.advance', 'sk1.cc', 'sk2.guns', 'sk2.hip', 'sk2.ordnance'],
  install(r) {
    r.event<{ units: PieceId[]; hex: string; side: SideId; reason: string }>({ type: 'sk4.concealment.gained', apply() {} });
    r.event<{ units: PieceId[]; hex: string; side: SideId; reason: string }>({ type: 'sk4.concealment.lost', apply() {} });
    r.event<{ units: PieceId[]; hex: HexId; side: SideId }>({ type: 'sk4.concealment.bounce', apply() {} });
    r.event<{ state: ConcealmentState }>({
      type: 'sk4.concealment.state',
      apply(d, p) {
        d.ext[EXT] = p.state;
      },
    });
    r.redact({ id: 'sk4.concealment.redact', ext: EXT, redactExt: () => undefined });
    // The module listens for the optional bookkeeping events (leader lending, Smoke and DC attempts): record them.
    r.contribute({ id: 'sk4.concealment.events', query: 'events.optional', apply: () => true });

    // ---------------------------------------------------------------- what the enemy sees: a "?" counter, nothing else
    r.contribute({
      id: 'sk4.concealment.visible',
      query: 'piece.visibleTo',
      layer: 1,
      apply(v, { piece, viewer }, env) {
        const p = env.state.pieces[piece];
        if (!v || !p || !isConcealed(p) || viewer === p.side || !concealmentActive(env)) return v;
        return false;
      },
    });
    r.contribute({
      id: 'sk4.concealment.standIn',
      query: 'piece.standIn',
      apply(v, { piece, viewer }, env) {
        const p = env.state.pieces[piece];
        // A unit still under HIP shows nothing, "?" included: its Location holds nothing the enemy can see (SK2 HIP;
        // ASLRB A12.3), though it may sit under an OB "?" too. Its "?" goes on the board when HIP is lost (8.3.3; A12.32).
        if (!p || !isConcealed(p) || isHidden(p) || viewer === p.side || !isInfantry(env, p) || !concealmentActive(env)) return v;
        // On the map, or waiting in an offboard hex to enter: reinforcements "may always set up concealed" (8.3), and
        // their "?" stands where they wait as it would on the map (not while still being set up, nor once exited).
        const offboard = p.loc.kind === 'offboard' && !!p.loc.hex && p.loc.edge !== 'setup' && p.loc.edge !== 'exited' ? p.loc.hex : null;
        if (p.loc.kind !== 'hex' && !offboard) return v;
        // One stand-in per concealed stack of a side in a hex; 5/8" when a Gun is in it (8.3.3). It tells how many
        // counters lie under the "?" (the units and the weapons they hold): at the table the stack's height is plain to
        // see, only what the counters are is hidden (8.3, ASLRB A12.1).
        const at = offboard ?? locOf(env.state, p)!;
        // Hidden units (and hidden weapons) beside it add nothing to its height.
        const stack = (
          offboard
            ? Object.values(env.state.pieces).filter((q) => q.side === p.side && q.loc.kind === 'offboard' && q.loc.hex === offboard && isConcealed(q) && isInfantry(env, q))
            : concealedAt(env, at, p.side).filter((q) => isInfantry(env, q))
        ).filter((q) => !isHidden(q));
        const held = (q: Piece) => swHeldBy(env.state, q.id).filter((w) => !isHidden(w));
        const big = stack.some((q) => held(q).some((w) => gun(env, w)));
        const counters = stack.reduce((n, q) => n + 1 + held(q).length, 0);
        return { id: `?:${p.side}:${at}`, defId: UNKNOWN_DEF_ID, side: p.side, loc: p.loc, tags: { [T4.concealed]: true, counters, ...(big ? { big: true } : {}), ...standInDoneTags(stack) } };
      },
    });
    r.contribute({
      id: 'sk4.concealment.known',
      query: 'piece.knownTo',
      apply(v, { piece, viewer }, env) {
        const p = env.state.pieces[piece];
        return p && isConcealed(p) && viewer !== p.side && concealmentActive(env) ? false : v;
      },
    });
    // The "?" is on the board, so its Location may be fired at, as Area Fire (8.3.2); a stand-in in a redacted view counts
    // the same. A unit still under HIP is not (its Location holds nothing the enemy can see).
    r.contribute({
      id: 'sk4.concealment.fireTarget',
      query: 'piece.fireTarget',
      apply(v, { piece, viewer }, env) {
        const p = env.state.pieces[piece];
        if (v || !p || p.loc.kind !== 'hex' || !isConcealed(p) || isHidden(p) || viewer === p.side || !concealmentActive(env)) return v;
        return true;
      },
    });
    r.contribute({ id: 'sk4.concealment.terrain', query: 'hex.concealmentTerrain', layer: 0, apply: (_v, { hex }, env) => !!terrainOf(env, hex).concealment });

    // ---------------------------------------------------------------- setup (SK4 8.3)
    const requiredAtSetup = (env: QueryEnv, p: Piece) => !!statics(env).scenario.forces[Number(p.tags['force'])]?.setupConcealed;
    const concealRequired = (ctx: Ctx, side: SideId) => gainConcealment(ctx, Object.values(ctx.state.pieces)
      .filter((p) => p.side === side && p.loc.kind === 'hex' && isInfantry(ctx, p) && requiredAtSetup(ctx, p) && !isConcealed(p) && !isHidden(p))
      .map((p) => p.id), 'setup');
    const obBudget = (env: QueryEnv, side: SideId) => statics(env).scenario.forces.filter((f) => f.side === side).reduce((n, f) => n + (f.concealment ?? 0), 0);
    r.contribute({
      id: 'sk4.concealment.setup',
      query: 'setup.illegal',
      apply(v, { side, todo, action }, env) {
        if (v || !concealmentActive(env) || !skOnly(env)) return v;
        const a = action as SetupAction;
        const chosen = a.concealed ?? [];
        if (chosen.length === 0) return null;
        const hexes = new Set<HexId>();
        for (const id of chosen) {
          if (!todo.includes(id)) return `${id} is not being set up`;
          const p = env.state.pieces[id];
          const loc = a.placements[id];
          if (!p || !loc) return `${id} must be placed to set up concealed`;
          if (!isInfantry(env, p)) return 'Only Infantry may be concealed (SK4 8.3)';
          const hex = hexOfLoc(loc);
          if (!statics(env).map.hex(hex)) return 'Units entering from offboard are concealed as they enter';
          if (!isConcealmentTerrain(env, hex)) return `${hex} is not Concealment Terrain (SK4 8.3): no OB concealment counter may be placed there`;
          hexes.add(hex);
        }
        const left = obBudget(env, side) - (stateOf(env).obUsed[side] ?? 0);
        if (hexes.size > left) return `The OB gives ${left} concealment counter${left === 1 ? '' : 's'} (one per stack); ${hexes.size} stacks chosen`;
        return null;
      },
    });
    r.procedure<SetupPlacedFn>(SETUP_PLACED, (next) => (ctx, action, decision: Decision) => {
      next?.(ctx, action, decision);
      if (!concealmentActive(ctx) || !skOnly(ctx)) return;
      if (decision.kind === OFFBOARD_SETUP_DECISION) {
        // "Reinforcements entering the board may always set up concealed."
        const entering = Object.keys(action.placements).filter((id) => ctx.state.pieces[id] && isInfantry(ctx, pieceOf(ctx, id)) && pieceOf(ctx, id).loc.kind === 'offboard');
        gainConcealment(ctx, entering, 'reinforcement');
        return;
      }
      concealRequired(ctx, decision.owner);
      const chosen = (action.concealed ?? []).filter((id) => ctx.state.pieces[id]);
      if (chosen.length === 0) return;
      const hexes = new Set(chosen.map((id) => hexOf(ctx.state, pieceOf(ctx, id))!));
      const st = stateOf(ctx);
      ctx.emit('sk4.concealment.state', { state: { obUsed: { ...st.obUsed, [decision.owner]: (st.obUsed[decision.owner] ?? 0) + hexes.size } } });
      gainConcealment(ctx, chosen, 'setup');
    });
    // "after all setup, no enemy unit has a LOS to it" (and so every unit when the enemy sets up nothing on board).
    const concealUnseen = (ctx: Ctx) => {
      if (!concealmentActive(ctx) || !skOnly(ctx)) return;
      for (const side of ctx.state.sides) {
        concealRequired(ctx, side);
        const enemy = otherSide(ctx.state, side);
        const unseen = Object.values(ctx.state.pieces)
          .filter((p) => p.side === side && p.loc.kind === 'hex' && isInfantry(ctx, p) && !isConcealed(p) && !isHidden(p))
          .filter((p) => !Object.values(ctx.state.pieces).some((e) => e.side === enemy && e.loc.kind === 'hex' && (isInfantry(ctx, e) || isVehicleDef(defOf(ctx, e))) && hasLos(ctx, locOf(ctx.state, e)!, locOf(ctx.state, p)!)))
          .map((p) => p.id);
        gainConcealment(ctx, unseen, 'setup-unseen');
      }
    };
    r.procedure<(c: Ctx) => void>('sk1.scenario.begin', (next) => (ctx) => {
      concealUnseen(ctx);
      next?.(ctx);
    });
    // A scenario whose every unit sets up in fixed hexes has no setup decision, so play starts from the turn
    // module's own start hook and never reaches `sk1.scenario.begin`: its setup ends here, before that hook.
    r.setup({
      id: 'sk4.concealment.fixedSetup',
      priority: 999,
      run(ctx) {
        if (ctx.state.decisions.length === 0) concealUnseen(ctx);
      },
    });

    // ---------------------------------------------------------------- loss in the LOS of a non-HIP Good Order enemy
    const firerOf = (env: QueryEnv, id: PieceId): PieceId => {
      const p = env.state.pieces[id];
      return p && p.loc.kind === 'held' ? p.loc.by : id;
    };
    const hexesOf = (env: QueryEnv, ids: PieceId[]): HexId[] => [...new Set(ids.map((id) => env.state.pieces[id] && hexOf(env.state, pieceOf(env, id))).filter((h): h is HexId => !!h))];
    const firedHandler = (ctx: Ctx, parts: PieceId[], directors: PieceId[]) => {
      if (!concealmentActive(ctx)) return;
      const units = [...new Set([...parts.map((id) => firerOf(ctx, id)), ...directors])];
      // Only a shot on a To Hit Table keeps a HIP Emplaced Gun's "?" on a low colored dr (8.3.3): an IFT attack by its
      // crew or its IFE was revealed as any other fire (ASLRB A12.34), so the mark its reveal left comes off.
      for (const u of units) for (const id of withGun(ctx, u)) if (ctx.state.pieces[id]?.tags[T4.hipFired] === true) setTags(ctx, id, { [T4.hipFired]: null });
      // Full ASL: an Emplaced Gun's IFE is the Table's Case G, "uses IFE", which costs its manning Infantry the "?" at any
      // range in a Good Order enemy's LOS (ASLRB A12.121); its director's is lost as for any fire.
      const ife = skOnly(ctx) ? [] : [...new Set(parts.filter((id) => { const g = ctx.state.pieces[id]; return !!g && !!gun(ctx, g) && isEmplaced(g); }).map((id) => firerOf(ctx, id)))];
      if (ife.length) dropConcealment(ctx, ife, 'ife', hexesOf(ctx, ife));
      const rest = units.filter((u) => !ife.includes(u));
      if (rest.length) dropConcealment(ctx, rest, 'fire', hexesOf(ctx, rest));
    };
    for (const event of ['sk1.fire.attack', 'sk1.fire.noLos', 'sk1.fire.noDr'])
      r.on<{ attack: { parts: PieceId[]; directors?: PieceId[] } }>({ id: `sk4.concealment.${event}`, event, handler: (ctx, ev) => firedHandler(ctx, ev.payload.attack.parts, ev.payload.attack.directors ?? []) });
    for (const event of ['sk2.ordnance.shot', 'sk2.ordnance.noLos'])
      r.on<{ weapon: PieceId; firer: PieceId; director?: PieceId; dr: [number, number]; range?: number; outcome?: string; noAmmo?: boolean }>({
        id: `sk4.concealment.${event}`,
        event,
        handler(ctx, ev) {
          if (!concealmentActive(ctx)) return;
          const g = ctx.state.pieces[ev.payload.weapon];
          // Full ASL: a Gun that never had the Special Ammunition "is considered not to have fired yet for any purpose" (C8.9),
          // so neither it nor its director loses a "?" (A12.34 EXC); and a hidden Gun still hidden after its shot kept its
          // HIP (A12.34 EXC: no Good Order enemy ground unit had a LOS to it), its director losing his "?" as for any fire.
          if (!skOnly(ctx) && (ev.payload.outcome === 'noAmmo' || ev.payload.noAmmo)) return;
          if (!skOnly(ctx) && g && gun(ctx, g) && isHidden(g)) {
            if (ev.payload.director !== undefined) dropConcealment(ctx, [ev.payload.director], 'fire', hexesOf(ctx, [ev.payload.director]));
            return;
          }
          // A HIP Emplaced Gun placed on board concealed by its shot keeps the "?" unless the colored dr is 5 or 6 (8.3.3).
          if (g?.tags[T4.hipFired] === true) {
            setTags(ctx, g.id, { [T4.hipFired]: null });
            if (ev.payload.dr[1] < 5) {
              if (ev.payload.director !== undefined) dropConcealment(ctx, [ev.payload.director], 'fire', hexesOf(ctx, [ev.payload.director]));
              return;
            }
          }
          const units = [ev.payload.firer, ...(ev.payload.director !== undefined ? [ev.payload.director] : [])];
          // Full ASL: an Emplaced Gun's shot is the Table's Case G (ASLRB A12.121), the ruleset's to judge.
          if (!skOnly(ctx) && g && isEmplaced(g)) return ctx.proc<CaseGFn>(CZ_CASE_G)(ctx, units, ev.payload.dr, ev.payload.range);
          dropConcealment(ctx, units, 'fire', hexesOf(ctx, units));
        },
      });
    // Any result on the IFT (KIA, K, MC, PTC) takes the "?" off before the check is rolled.
    r.on<{ unit: PieceId; result: { kind: string } }>({
      id: 'sk4.concealment.hit',
      event: 'sk1.fire.result',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || ev.payload.result.kind === 'none') return;
        dropConcealment(ctx, [ev.payload.unit], 'hit', hexesOf(ctx, [ev.payload.unit]));
      },
    });
    // A WP hit is a NMC for every unit in the Location (SK4 6.2), an MC result as the IFT's NMC is (8.3, Example 2): a
    // concealed unit there in the LOS of a Good Order enemy loses its "?" before it checks (ASLRB A24.31). Full ASL judges
    // it by the Concealment Table (`asl.wp`).
    r.on<{ target: HexId; units: PieceId[] }>({
      id: 'sk4.concealment.wp',
      event: 'sk2.ordnance.wp',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || !skOnly(ctx)) return;
        dropConcealment(ctx, ev.payload.units, 'wpNmc', hexesOf(ctx, ev.payload.units));
      },
    });
    r.on<{ unit: PieceId; target: HexId; dr: number; placed: boolean }>({ id: 'sk4.concealment.smoke', event: 'sk1.move.smoke', handler: (ctx, ev) => concealmentActive(ctx) && dropConcealment(ctx, [ev.payload.unit], 'smoke', hexesOf(ctx, [ev.payload.unit])) });
    r.on<{ dc: PieceId; placer: PieceId; target: LocId }>({
      id: 'sk4.concealment.dc',
      event: 'sk1.move.dcAttempt',
      handler(ctx, ev) {
        if (!concealmentActive(ctx)) return;
        // The placer's own "?" goes at the attempt (Case C; Q&A to A23.3 & A23.6); its targets' concealment is judged later,
        // when the DC becomes operably Placed (`dc.concealedTargets`).
        dropConcealment(ctx, [ev.payload.placer], 'dc', hexesOf(ctx, [ev.payload.placer]));
      },
    });
    // "Units that were concealed at the time the DC was operably placed" (SK4 8.3.2; ASLRB A23.1 "concealment at the time the
    // DC is … operably-Placed", and its EX: "If the 5-2-7 were concealed when the DC was operably placed, the attack would be
    // halved"; Q&A [Perry Cocke] to A23.1: a target that lost its "?" to Defensive First Fire on the placer before the DC was
    // operably Placed is attacked at full FP). Full ASL: a hidden unit as a concealed one (A12.3).
    r.contribute({
      id: 'sk4.concealment.dc-operable',
      query: 'dc.concealedTargets',
      ref: 'SK4 8.3.2; ASLRB A23.1, A12.13',
      apply(v, { placer, target }, env) {
        if (!concealmentActive(env)) return v;
        const side = pieceOf(env, placer).side;
        const enemy = otherSide(env.state, side);
        if (!enemy) return v;
        return [...v, ...unitsAt(env, target, enemy).filter((p) => (isConcealed(p) || (!skOnly(env) && isHidden(p))) && !isVisibleTo(env, p, side)).map((p) => p.id)];
      },
    });
    r.on<{ gun: PieceId; reason: string }>({
      id: 'sk4.concealment.ca',
      event: 'sk2.gun.ca',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || ev.payload.reason === 'setup') return;
        const g = ctx.state.pieces[ev.payload.gun];
        const manner = g && g.loc.kind === 'held' ? g.loc.by : null;
        if (manner) dropConcealment(ctx, [manner], 'ca', hexesOf(ctx, [manner]));
        // Full ASL: a vehicle turning its Main Armament changes its TCA (C3.2: a vehicle's CA is its MA's), Case D (ASLRB
        // A12.2 "even to change its CA"); a turn undone because the shot never happened (C8.9) is no change.
        else if (g && !skOnly(ctx) && isVehicleDef(defOf(ctx, g)) && ev.payload.reason !== 'noAmmo') dropConcealment(ctx, [g.id], 'ca', hexesOf(ctx, [g.id]));
      },
    });
    // Transferring or recovering a SW/Gun: the new possessor (the giver's loss is deferred: the event names only the receiver).
    r.on<{ id: PieceId; loc: { kind: string; by?: PieceId } }>({
      id: 'sk4.concealment.transfer',
      event: 'piece.moved',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || ctx.state.phase === 'setup' || ev.payload.loc.kind !== 'held' || !ev.payload.loc.by) return;
        const w = ctx.state.pieces[ev.payload.id];
        if (!w || !(sw(ctx, w) || gun(ctx, w))) return;
        dropConcealment(ctx, [ev.payload.loc.by], 'transfer', hexesOf(ctx, [ev.payload.loc.by]));
      },
    });
    r.on<{ id: PieceId; reason?: string }>({
      id: 'sk4.concealment.deploy',
      event: 'piece.replaced',
      handler(ctx, ev) {
        // Full ASL judges the attempt itself, before its NTC (asl/deploy.ts; A12.141 "attempts to ... Deploy, Recombine").
        if (!concealmentActive(ctx) || !skOnly(ctx) || ctx.state.phase === 'setup' || (ev.payload.reason !== 'deploy' && ev.payload.reason !== 'recombine')) return;
        dropConcealment(ctx, [ev.payload.id], ev.payload.reason, hexesOf(ctx, [ev.payload.id]));
      },
    });
    // A leader using his modifier: rallying, lending his DRM to a MC (fire direction is covered with the shot).
    r.on<{ unit: PieceId; kind: string; leader?: PieceId | null }>({
      id: 'sk4.concealment.rally-leader',
      event: 'sk1.check',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || ev.payload.kind !== 'rally' || !ev.payload.leader) return;
        dropConcealment(ctx, [ev.payload.leader], 'leadership', hexesOf(ctx, [ev.payload.leader]));
      },
    });
    r.on<{ leader: PieceId; to: PieceId }>({ id: 'sk4.concealment.lent', event: 'sk1.morale.lent', handler: (ctx, ev) => concealmentActive(ctx) && dropConcealment(ctx, [ev.payload.leader], 'leadership', hexesOf(ctx, [ev.payload.leader])) });

    // ---------------------------------------------------------------- movement (8.3, 8.3.2)
    // SK4 8.3: judge concealment in the hex just entered, before its Residual FP attack (#379).
    // MOVE_ENTER returns after residual fire; by then a hit may already have pinned/broken the movers.
    // Full ASL keeps its separate concealment windows and handling below.
    r.procedure<MoveEnteredFn>(MOVE_ENTERED, (next) => (ctx, ms) => {
      next?.(ctx, ms);
      if (!concealmentActive(ctx) || !skOnly(ctx)) return;
      const cur = moveState(ctx);
      if (!cur?.hex) return;
      if (!cur.assault) dropConcealment(ctx, cur.units, 'moved', [cur.hex]);
      else if (seenInTheOpen(ctx, cur.hex, ctx.state.attacker, cur.viaRoad, cur.from)) dropConcealment(ctx, cur.units, 'open');
    });
    // `extra` (full ASL only: an entrenchment, a mine entry, an OVR) is passed on untouched.
    r.procedure<MoveEnterFn>(MOVE_ENTER, (next) => (ctx, ms, to, cost, woods, extra) => {
      if (!concealmentActive(ctx)) return next?.(ctx, ms, to, cost, woods, extra);
      const toHex = hexOfLoc(to);
      const enemy = otherSide(ctx.state, ctx.state.attacker);
      const hidden = concealedAt(ctx, to, enemy).filter((p) => isInfantry(ctx, p));
      if (hidden.length && knownEnemyAt(ctx, to, ctx.state.attacker).length === 0 && skOnly(ctx)) {
        // "A unit or stack in its MPh may attempt to enter a hex that contains only a concealed stack": both "?" go. An AFV
        // enters normally; Infantry stop where they are, having spent the entry MF there (attacked by Residual FP again).
        dropConcealment(ctx, hidden.map((p) => p.id), 'entered');
        dropConcealment(ctx, ms.units, 'entering', ms.hex ? [ms.hex] : undefined);
        revealHex(ctx, toHex, ctx.state.attacker, 'entered');
        if (ms.vehicle) return next?.(ctx, moveState(ctx) ?? ms, to, cost, woods, extra);
        ctx.emit('sk4.concealment.bounce', { units: ms.units, hex: toHex, side: ctx.state.attacker });
        moveInternals.spendInPlace(ctx, moveState(ctx) ?? ms, cost, { halted: true, residualDrmHere: null });
        moveInternals.afterMfExpenditure(ctx);
        const after = moveState(ctx);
        if (after && ctx.state.decisions[ctx.state.decisions.length - 1]?.kind !== 'firstFire') {
          moveInternals.finishStack(ctx);
          moveInternals.reAskMover(ctx);
        }
        return;
      }
      next?.(ctx, ms, to, cost, woods, extra);
      const cur = moveState(ctx);
      if (!cur || skOnly(ctx)) return;
      // Judged where the MF are spent (ASLRB A12.14 EX: no loss "because the hexes in which it expends those MF are not in
      // LOS"): the hex entered, so a unit seen where it was but stepping out of sight keeps its "?"; or, for a stack forced
      // back by a hidden unit, the hex it never left (A12.15: the MF are "considered expended in the Location it is returned to").
      const spentIn = cur.hex ?? toHex;
      if (!cur.assault) dropConcealment(ctx, cur.units, 'moved', [spentIn]);
      else if (seenInTheOpen(ctx, spentIn, ctx.state.attacker, cur.viaRoad, cur.hex ? cur.from : ms.hex)) dropConcealment(ctx, cur.units, 'open');
    });
    // A stack forced back by a hidden unit (SK4 6.4) attempted to enter a hex with enemy concealment: hidden status is
    // concealment (ASLRB A12.3), so the "?" comes off the moving stack (SK4 8.3.2) in the LOS of a Good Order enemy (SK4
    // 8.3), judged in the hex it stays in (A12.15 "where it will lose Concealment"). The unit found is revealed outright.
    r.on<{ units: PieceId[]; hex: HexId }>({
      id: 'sk4.concealment.hip-bounce',
      event: 'sk2.hip.bounce',
      handler(ctx, ev) {
        if (!concealmentActive(ctx)) return;
        const at = [...new Set(ev.payload.units.map((u) => ctx.state.pieces[u] && hexOf(ctx.state, pieceOf(ctx, u))).filter((h): h is HexId => !!h))];
        dropConcealment(ctx, ev.payload.units, 'entering', at);
      },
    });
    // Advancing into Open Ground in the LOS of a Good Order enemy (8.3.2).
    r.on<{ id: PieceId; loc: { kind: string; hex?: HexId } }>({
      id: 'sk4.concealment.advanced',
      event: 'piece.moved',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || ctx.state.phase !== 'APh' || ev.payload.loc.kind !== 'hex' || !ev.payload.loc.hex) return;
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !isInfantry(ctx, p) || !isConcealed(p)) return;
        if (seenInTheOpen(ctx, ev.payload.loc.hex, p.side, false)) dropConcealment(ctx, [p.id], 'open');
      },
    });
    // A router trying to enter a concealed stack's hex: the "?" comes off and the rout ends there (8.3.4).
    r.procedure<RoutEnterFn>(ROUT_ENTER, (next) => (ctx, unit, hex) => {
      if (!concealmentActive(ctx)) return next?.(ctx, unit, hex) ?? true;
      const p = pieceOf(ctx, unit);
      const hidden = concealedAt(ctx, hex, otherSide(ctx.state, p.side)).filter((q) => isInfantry(ctx, q));
      if (hidden.length === 0) return next?.(ctx, unit, hex) ?? true;
      dropConcealment(ctx, hidden.map((q) => q.id), 'entered');
      return false;
    });

    // ---------------------------------------------------------------- loss regardless of LOS: broken, wounded
    r.procedure<UnitFn>(MP.breakUnit, (next) => (ctx, unit, reason) => {
      next?.(ctx, unit, reason);
      if (concealmentActive(ctx) && ctx.state.pieces[unit] && isBroken(pieceOf(ctx, unit))) dropConcealment(ctx, [unit], 'broken');
    });
    r.procedure<CasualtyFn>(MP.casualtyReduce, (next) => (ctx, unit, reason) => {
      const out = next?.(ctx, unit, reason) ?? 'eliminated';
      if (concealmentActive(ctx) && out === 'wounded' && ctx.state.pieces[unit]) dropConcealment(ctx, [unit], 'wounded');
      return out;
    });

    // ---------------------------------------------------------------- voluntarily, at any time
    r.action<ConcealAction>({
      type: 'conceal.drop',
      decisionKinds: ['phase', 'firstFire', 'rofResidual', 'ccDeclare', 'ccArrange', CONCEAL_RTPH_DECISION],
      legal(env, d) {
        if (!concealmentActive(env)) return [];
        const byHex = new Map<string, PieceId[]>();
        for (const p of Object.values(env.state.pieces).filter((q) => q.side === d.owner && isConcealed(q) && concealable(env, q) && q.loc.kind === 'hex').sort(byId)) {
          const loc = locOf(env.state, p)!;
          byHex.set(loc, [...(byHex.get(loc) ?? []), p.id]);
        }
        return [...byHex.values()].map((units) => ({ type: 'conceal.drop' as const, units }));
      },
      validate(env, a) {
        if (!concealmentActive(env)) return 'Concealment is not in play';
        if (a.units.length === 0) return 'Choose the units dropping their concealment';
        for (const id of a.units) {
          const p = env.state.pieces[id];
          if (!p || p.side !== a.side) return `${id} is not yours`;
          if (!isConcealed(p)) return `${id} is not concealed`;
        }
        return null;
      },
      resolve(ctx, a, d) {
        dropConcealment(ctx, a.units, 'voluntary');
        if (d.kind !== CONCEAL_RTPH_DECISION) return;
        // Each concealed unit is ignored "until they voluntarily drop Concealment during the RtPh" (SK4 8.3.4): dropping
        // one hex's "?" leaves the offer open to the others still concealed, until they are kept or none is left.
        const left = concealRtphUnits(d).filter((id) => ctx.state.pieces[id] && isConcealed(pieceOf(ctx, id)));
        if (!left.length) return finishRtphOffer(ctx, d);
        ctx.popDecision(d.id);
        ctx.pushDecision({ kind: CONCEAL_RTPH_DECISION, owner: d.owner, deadlineClass: 'interrupt', data: { ...d.data, units: left } });
      },
    });
    r.action<Action & { type: 'conceal.keep' }>({
      type: 'conceal.keep',
      decisionKinds: [CONCEAL_RTPH_DECISION],
      legal: () => [{ type: 'conceal.keep' }],
      resolve(ctx, _a, d) {
        finishRtphOffer(ctx, d);
      },
    });
    // The offer lapses as "keep" when the clock runs out; the computer opponent answers it the same way.
    r.autoResolver({ id: 'sk4.concealment.rtph-timeout', decisionKind: CONCEAL_RTPH_DECISION, resolve: (_env, _d, reason) => (reason === 'timeout' ? { type: 'conceal.keep' } : null) });
    // 8.3.4: before a side's rout step begins, the other side may drop the "?" of a concealed unit that sees one of its
    // broken units (to Interdict, or to be a Known Enemy Unit that forces a rout). Asked once per side and step.
    r.procedure<RoutStartSideFn>(ROUT_START_SIDE, (next) => (ctx, side) => {
      if (!concealmentActive(ctx) || !skOnly(ctx)) return next?.(ctx, side);
      const key = `${ctx.state.turn}:${ctx.state.attacker}:${side}`;
      const st = stateOf(ctx);
      if (st.rtphOffered !== key) {
        const watcher = otherSide(ctx.state, side);
        const broken = Object.values(ctx.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && isInfantry(ctx, p) && isBroken(p));
        const watchers = broken.length
          ? Object.values(ctx.state.pieces).filter((p) => p.side === watcher && p.loc.kind === 'hex' && isInfantry(ctx, p) && isConcealed(p) && broken.some((b) => hasLos(ctx, locOf(ctx.state, p)!, locOf(ctx.state, b)!)))
          : [];
        ctx.emit('sk4.concealment.state', { state: { ...st, rtphOffered: key } });
        if (watchers.length) {
          ctx.pushDecision({ kind: CONCEAL_RTPH_DECISION, owner: watcher, deadlineClass: 'interrupt', data: { units: watchers.map((p) => p.id).sort(), side } });
          return;
        }
      }
      next?.(ctx, side);
    });
    function finishRtphOffer(ctx: Ctx, d: Decision) {
      ctx.popDecision(d.id);
      const side = d.data?.['side'] as SideId;
      ctx.proc<RoutStartSideFn>(ROUT_START_SIDE)(ctx, side);
      // Nobody of that side routs: carry on as if its rout step had ended (the other side's step, then the next phase).
      if (ctx.state.decisions.length === 0) ctx.proc<PhaseDoneFn>(PHASE_DONE)(ctx, { id: 'auto', kind: PHASE_DECISION, owner: side, deadlineClass: 'turn' });
    }

    // ---------------------------------------------------------------- Close Combat (8.3.2; ASLRB A11.19 reading)
    r.on<{ state: { hex?: HexId; step?: string; ambusher?: SideId | null } }>({
      id: 'sk4.concealment.cc',
      event: 'sk1.cc.state',
      handler(ctx, ev) {
        // Full ASL plays A11.19 instead (`asl.concealment`).
        if (!concealmentActive(ctx) || !skOnly(ctx)) return;
        const st = ev.payload.state;
        if (!st || !st.hex) return;
        const inHex = (side: SideId) => personnelAt(ctx, st.hex!, side).map((p) => p.id);
        // The enemy a concealed unit engages in CC is in its hex and sees it. That enemy is "in Melee", so not Good
        // Order, and would never count as the Good Order enemy whose LOS takes a "?" off (SK4 8.3); any unbroken,
        // non-HIP enemy in the hex does.
        const engaged = (side: SideId) => personnelAt(ctx, st.hex!, otherSide(ctx.state, side)).some((e) => !isBroken(e) && !isHidden(e));
        const drop = (side: SideId) => dropConcealment(ctx, inHex(side), 'cc', engaged(side) ? undefined : [st.hex!]);
        if (st.step === 'simultaneous-attacker' || st.step === 'sequential') {
          // Declarations begin with no ambush: every concealed unit engaging in CC drops its "?".
          for (const side of ctx.state.sides) drop(side);
        } else if (st.step === 'ambusher' && st.ambusher) {
          drop(otherSide(ctx.state, st.ambusher));
        } else if (st.step === 'other' && st.ambusher) {
          // The ambusher's attacks are done. If an enemy unit is still in the hex (broken or not), it did not "both ambush and
          // eliminate all enemy units"; if none is, it keeps its "?" whoever sees the hex.
          if (inHex(otherSide(ctx.state, st.ambusher)).length > 0) drop(st.ambusher);
        }
      },
    });
    r.contribute({
      id: 'sk4.concealment.ambush-possible',
      query: 'cc.ambushPossible',
      ref: 'SK4 8.3.2',
      when: ({ hex }, env) => concealmentActive(env) && ctxSides(env).some((side) => concealedAt(env, hex, side).length > 0),
      apply: () => true,
    });
    r.contribute({
      id: 'sk4.concealment.ambush-drm',
      query: 'cc.ambushDrm',
      ref: 'SK4 8.3.2',
      label: '-2 concealed',
      when: ({ units }, env) => concealmentActive(env) && units.some((u) => isConcealed(pieceOf(env, u))),
      apply: (v) => v - 2,
    });
    // A HIP unit walked into is placed on board concealed (8.3.3): its -2 is the concealment's, not a second one.
    r.suppress({ id: 'sk4.concealment.no-hip-ambush', query: 'cc.ambushDrm', target: 'sk2.hip.ambush', when: (_c, env) => concealmentActive(env) });
    // "A concealed unit is never held in Melee (nor does it hold an enemy unit in Melee)."
    r.contribute({
      id: 'sk4.concealment.melee',
      query: 'cc.meleeHolds',
      layer: 900,
      // SK4 8.3.2's own rule: full ASL has none (A11.19 lets a concealed unit stay in the Location, still concealed).
      when: (_c, env) => concealmentActive(env) && skOnly(env),
      apply: (v, { hex }, env) => v && ctxSides(env).every((side) => personnelAt(env, hex, side).length === 0 || personnelAt(env, hex, side).some((p) => !isConcealed(p))),
    });
    // The end of the CCPh ends the Player Turn: "?" off any unit sharing a hex with an unbroken enemy, then gained by the
    // ATTACKER's Good Order Infantry in Concealment Terrain out of every unbroken non-HIP enemy's LOS (8.3.1).
    r.on<{ phase: string; attacker: SideId }>({
      id: 'sk4.concealment.turn-end',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (!concealmentActive(ctx)) return;
        const phases = ctx.query('turn.phases', {}, [] as string[]);
        if (ev.payload.phase !== phases[phases.length - 1]) return;
        for (const p of Object.values(ctx.state.pieces).filter((q) => skOnly(ctx) && q.loc.kind === 'hex' && isInfantry(ctx, q) && isConcealed(q)).sort(byId)) {
          const loc = locOf(ctx.state, p)!;
          if (unitsAt(ctx, loc, otherSide(ctx.state, p.side)).some((e) => isInfantry(ctx, e) && !isBroken(e))) dropConcealment(ctx, [p.id], 'melee');
        }
        if (!skOnly(ctx)) return;
        const gainers = Object.values(ctx.state.pieces)
          .filter((p) => p.side === ev.payload.attacker && p.loc.kind === 'hex' && isInfantry(ctx, p) && !isConcealed(p) && !isHidden(p) && isGoodOrder(ctx, p))
          .filter((p) => isConcealmentTerrain(ctx, locOf(ctx.state, p)!) && enemyLosTo(ctx, locOf(ctx.state, p)!, p.side, 'unbroken').length === 0)
          .map((p) => p.id)
          .sort();
        gainConcealment(ctx, gainers, 'endOfTurn');
      },
    });

    // ---------------------------------------------------------------- effects of being fired at (8.3.2)
    // Small arms vs concealed units: Area Fire, half FP; a mixed hex is resolved once per kind with the same DR (A12.13).
    // Each firer's FP is halved before Assault Fire's +1 (SK1 3.5: "after all modification"; ASLRB A7.36), so the
    // concealed targets' FP is worked out again (`vsConcealed`), not the attack's column halved.
    const concealedTargets = (env: QueryEnv, attack: FireAttackCtx): PieceId[] => {
      if (!concealmentActive(env)) return [];
      // B30.7: a "?" in a pillbox does not halve an attack on it (full ASL; the Starter Kit has no pillbox).
      const inPillbox = (u: PieceId) => !skOnly(env) && env.state.pieces[u]?.loc.kind === 'hex' && (env.state.pieces[u]!.loc as { sub?: string }).sub === 'pb';
      // A DC's explosion: the units concealed when it was operably Placed, as judged then (SK4 8.3.2; ASLRB A23.1). It is
      // no Residual FP, whatever its attack is built as.
      if (attack.dc !== undefined) {
        const then = String(env.state.pieces[attack.dc]?.tags[T4.dcVsConcealed] ?? '').split(' ');
        return attack.targets.filter((u) => then.includes(u) && !inPillbox(u));
      }
      // Full ASL: Residual FP is not halved vs a concealed unit (ASLRB A12.13 EXC).
      if (attack.ordnance || (attack.residual && !skOnly(env))) return [];
      // Full ASL: "Hidden Status is considered the equal of concealment" (ASLRB A12.3), so a hidden unit is attacked as Area
      // Fire as a concealed one is (A12.13, A7.23: each firer's FP halved, with its EXCs above); the Starter Kit halves an
      // attack on a hidden unit by its own reading (SK4 6.4, `sk2.hip`).
      const hiddenToo = !skOnly(env);
      return attack.targets.filter((u) => !inPillbox(u) && (isConcealed(pieceOf(env, u)) || (hiddenToo && isHidden(pieceOf(env, u)))) && !isVisibleTo(env, pieceOf(env, u), attack.side));
    };
    r.contribute({ id: 'sk4.concealment.area-targets', query: 'fire.areaTargets', ref: 'SK4 8.3.2', apply: (v, { attack }, env) => (v.length ? v : concealedTargets(env, attack)) });
    r.contribute({
      id: 'sk4.fp.vs-concealed',
      query: 'fire.partFp',
      layer: 250,
      ref: 'SK4 8.3.2; ASLRB A12.13',
      label: '½ Area Fire (concealed target)',
      when: ({ attack }) => !!attack.vsConcealed,
      apply: (v) => v / 2,
    });
    r.procedure<ApplyResultFn>(FP.applyResult, (next) => (ctx, attack, column, baseFinal, out) => {
      // A concealed unit is attacked by a minefield at full strength (full ASL, ASLRB B28.411).
      const concealed = attack.vsConcealed || attack.mine ? [] : concealedTargets(ctx, attack);
      if (concealed.length === 0) return next?.(ctx, attack, column, baseFinal, out);
      const rest = attack.targets.filter((u) => !concealed.includes(u));
      if (rest.length) next?.(ctx, { ...attack, targets: rest }, column, baseFinal, out);
      const half = areaFireColumn(ctx, { ...attack, targets: concealed }, column);
      if (half !== null) next?.(ctx, { ...attack, targets: concealed, vsConcealed: true }, half, baseFinal, out);
    });
    r.contribute({
      id: 'sk4.th.concealed-target',
      query: 'ordnance.thDrm',
      ref: 'SK4 8.3.2',
      label: '+2 concealed target',
      // C6.2 EXC: no Case K against a pillbox occupant (B30.7; Starter Kit Locations never are one).
      // Full ASL: Case K applies to a moving target too (C6.2 names no exception for Motion or movement).
      when: (sc, env) => concealmentActive(env) && (!sc.moving || !skOnly(env)) && !String(sc.target).endsWith(':pb') && knownEnemyAt(env, sc.target, sc.side).length === 0 && (concealedAt(env, sc.target, otherSide(env.state, sc.side)).length > 0 || env.query('concealment.stackAt', { loc: sc.target, side: otherSide(env.state, sc.side)! }, false)),
      apply: (v) => v + 2,
    });
    // HIP's "+2 at a hex with no known enemy" and this one never stack: a concealed stack is visible, so HIP's does not fire.

    // ---------------------------------------------------------------- 8.3.3 Guns and HIP
    r.procedure<(c: Ctx, gun: PieceId, reason: string) => void>(REVEAL_GUN, (next) => (ctx, gunId, reason) => {
      const g = ctx.state.pieces[gunId];
      const manner = g && g.loc.kind === 'held' ? g.loc.by : null;
      const emplaced = !!g && isEmplaced(g);
      // A Gun placed on board under a "?" gets the "?" before its HIP comes off: a view built event by event must
      // never show the real counter in between, so the crew and Gun go from hidden straight to concealed.
      // Full ASL: a hidden Gun its crew moves or pushes is first placed beneath a "?" too (A12.32: "If a hidden unit is to
      // move/advance it must first be placed on the mapboard beneath a '?'"; A12.2: the Gun and its manning Infantry together).
      const moved = !skOnly(ctx) && (reason === 'moved' || reason === 'manhandle');
      const conceals = concealmentActive(ctx) && !!manner && !!ctx.state.pieces[manner] && (reason === 'seen' || reason === 'advanced' || (reason === 'fire' && emplaced) || moved);
      if (conceals) gainConcealment(ctx, [manner!], 'hip');
      next?.(ctx, gunId, reason);
      if (conceals && reason === 'fire') setTags(ctx, gunId, { [T4.hipFired]: true });
    });
    r.on<{ unit: PieceId; reason: string }>({
      id: 'sk4.concealment.hip-unit',
      event: 'sk2.hip.unitRevealed',
      handler(ctx, ev) {
        if (!concealmentActive(ctx) || !ctx.state.pieces[ev.payload.unit]) return;
        if (ev.payload.reason === 'seen' || ev.payload.reason === 'advanced') gainConcealment(ctx, [ev.payload.unit], 'hip');
        // A hidden unit that moves or advances is first placed on board beneath a "?", and the normal concealment rules
        // then apply (ASLRB A12.32; SK4 is silent). In the MPh the move's own check takes it off if a Good Order enemy
        // sees the move (sk4.concealment's MOVE_ENTER, after the step that revealed it); an advance loses it in Open Ground.
        if (ev.payload.reason === 'moved' && (ctx.state.phase === 'MPh' || ctx.state.phase === 'APh')) {
          gainConcealment(ctx, [ev.payload.unit], 'hip');
          const hex = hexOf(ctx.state, pieceOf(ctx, ev.payload.unit));
          if (ctx.state.phase === 'APh' && hex && seenInTheOpen(ctx, hex, pieceOf(ctx, ev.payload.unit).side, false)) dropConcealment(ctx, [ev.payload.unit], 'open');
        }
      },
    });
  },
};

const ctxSides = (env: QueryEnv) => env.state.sides;

/** The units the RtPh offer is about (for the interface). */
export const concealRtphUnits = (d: Decision): PieceId[] => (d.data?.['units'] as PieceId[] | undefined) ?? [];

/** Whether `force` hands out OB concealment counters (for the setup tray). */
export const obConcealment = (env: QueryEnv, side: SideId): { total: number; used: number } => ({
  total: statics(env).scenario.forces.filter((f) => f.side === side).reduce((n, f) => n + (f.concealment ?? 0), 0),
  used: stateOf(env).obUsed[side] ?? 0,
});

export type { FireMode };

