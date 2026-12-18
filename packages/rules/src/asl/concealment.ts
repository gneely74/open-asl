import { sha256Hex, type Action, type Ctx, type Decision, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { byId, defOf, hexOf, isVehicleDef, otherSide, statics, swHeldBy } from '../common/pieces';
import { hexOfLoc, locKey, locOf, locationsOf, parseLoc, type LocId } from '../common/location';
import { UNKNOWN_DEF_ID, type UnknownDef } from '../common/statics';
import { FP, areaFireColumn, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { hasLos, isVisibleTo, knownEnemyAt } from '../sk1/known';
import { FIRST_FIRE, MOVE_ENTER, MOVE_ENTERED, MOVE_FINISH, type MoveEnteredFn, moveInternals, moveState, type MoveEnterFn, type MoveFinishFn, type MoveState } from '../sk1/movement';
import { OFFBOARD_SETUP_DECISION, SETUP_PLACED, placementHexes, type SetupAction, type SetupPlacedFn } from '../sk1/scenario';
import { P as MP, type CasualtyFn } from '../sk1/morale';
import { ROUT_ENDING, ROUT_ENTER, ROUT_START_SIDE, type RoutEndingFn, type RoutEnterFn, type RoutStartSideFn } from '../sk1/rout';
import { CCP, ccStateOf, type CcFn, type CcRunFn } from '../sk1/closeCombat';
import { isOrchardRoad, isWoodsRoad } from '../sk1/terrain';
import { BYPASS_CZ, type BypassCzFn } from './bypass';
import { WA_CONTEST, forfeitWa, hasWa, waUnseenAcross, type WaContestFn } from './wallAdvantage';
import { gun, inMelee, isBroken, isGoodOrder, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { VOL_BREAK_REFUSED_EVENT, volBreakEnabler, volBreakStepPending, type VolBreakRefusedEvent } from './volBreak';
import { blazeAt } from './fire';
import { adjacent } from './disruption';
import { T2, isEmplaced, isHidden } from '../sk2/status';
import { T3, inMotion, vehicle as vehicleDef } from '../sk3/status';
import { T4, isConcealed, standInDoneTags } from '../sk4/status';
import { CZ_CASE_G, CZ_UNSEEN_LOSS, concealmentActive, type CaseGFn, dropConcealment, gainConcealment, type UnseenLossFn } from '../sk4/concealment';
import { hiddenUnitsParams } from '../sk2/hiddenUnits';
import { revealGun } from '../sk2/guns';
import { hiddenActs, revealUnit } from '../sk2/hip';
import { CZ_START_ANSWER, CZ_WINDOW, askCzWindow, type CzChoice, type CzStartAnswerFn, type CzWindowData } from './czWindow';
import { locationHindrance, ovrEnter, ovrIllegal, ovrTarget } from './infantryOvr';
import { concealmentTerrainAt, isPillboxLoc, minefieldAt } from './fortifications';
import { usNumber } from './prisoners';
import { isLax, isStealthy } from './stealth';
import { noteOriginalDr } from '../common/dice';

/*
 * Full ASL concealment, "?" counters and Dummies (ASLRB A12.1-A12.16 with A.9; the Concealment Loss/Gain Table, A12.121,
 * for Infantry). The Starter Kit's module (`sk4/concealment.ts`) keeps the `concealed` tag on each concealed unit and
 * its hooks for the activities that cost a "?"; this module adds what full ASL has beyond it:
 *
 * - every "?" counter is a piece (def `asl.cz`): a side's concealed stack in a Location is its "?" pieces with its
 *   concealed units, and a Dummy stack is "?" pieces with no concealed unit beneath (A12.11). The other side sees one
 *   stand-in per stack whose height counts every counter in it, "?" included (footnote 18: no lone "?");
 * - the "?" arithmetic: a concealed group that leaves part of its stack behind gets "its own newly created '?'", two
 *   concealed stacks that combine lose one "?", the last real unit losing its "?" takes one with it, and a single "?"
 *   left with nothing beneath it is removed (A12.11; footnote 18);
 * - loss by range (A12.121 Cases A-F, A12.14): the activities in the LOS of a Good Order enemy ground unit within 16
 *   hexes; a PTC or worse at any range in such a LOS; breaking, Reduction or a failed MC regardless of LOS;
 * - Dummies: moved "as if it contains a real unit" and removed by Non-Assault Movement or Open Ground in a Good Order
 *   enemy's LOS within 16 hexes (A12.11); attacked, removed by a PTC or worse in a Good Order enemy's LOS, else the
 *   Morale Level 7 checks (A12.14); never Good Order, never Personnel (A26.15, A5.1: kind `unknown`);
 * - Detection (A12.15 with A.9) in the MPh, gain at the end of the Player Turn by Cases I, J and K with the
 *   Concealment dr (A12.122), and setup with OB "?" in red terrain and the automatic non-OB "?" (A12.12).
 */

export const CZ_DEF_ID = 'asl.cz';
/** The "?" counter's def: no rule treats it as a unit (kind `unknown`, as the stand-in). */
export const CZ_DEF: UnknownDef = { id: CZ_DEF_ID, kind: 'unknown', nationality: '?' };
/**
 * The 5/8" "?" counter (A12.2): the "?" of a stack holding a vehicle or Gun, any OB "?" its owner takes in that size
 * ("When a scenario OB gives a side a number of 1/2-inch '?' counters, the player may choose some/all 5/8-inch '?' counters
 * instead"), and a 5/8" Dummy stack, which "can claim to be an Emplaced Gun (without Emplacement TEM) or a vehicle" (A12.11).
 */
export const CZ5_DEF_ID = 'asl.cz5';
export const CZ5_DEF: UnknownDef = { id: CZ5_DEF_ID, kind: 'unknown', nationality: '?', big: true };
/** What a 5/8" Dummy stack claims to be (A12.11): its owner's secret, on each of its "?" pieces. */
export type CzClaim = 'vehicle' | 'gun';
/** Tags of a 5/8" Dummy stack's "?" pieces: its claim and the Covered Arc it was placed with (Q&A [K33] to A2.9, A12.3 & C3.2). */
export const CZ_CLAIM = 'czClaim';
export const CZ_CA = 'czCa';
const EXT = 'asl.cz';
/** A Dummy stack's Morale Level when attacked out of the LOS of every enemy ground unit (A12.14). */
export const DUMMY_MORALE = 7;
/** Infantry "?" loss and gain range bands (A12.121): within 16 hexes, 17 or more. */
const NEAR = 16;

interface CzState {
  /** The next "?" piece number: "?" ids are drawn from their own counter, never from the event count. */
  next: number;
  /** OB "?" each side has placed at setup. */
  obUsed: Record<SideId, number>;
  /** The rout step ("turn:attacker:side") whose Interdict window has been opened, so it opens once (A10.533). */
  rtph?: string;
  /** Units whose owner declined the non-OB "?" at setup (A12.12: "may"). */
  declined?: PieceId[];
  /** OB "?" of each entering force (its index) placed as Dummies with it (A12.11). */
  entryUsed?: Record<string, number>;
  /**
   * The force-out pairs ("side|watcher>target" Locations, public) the window has been offered for and that still hold
   * (A12.14 with A12.34, A12.2): a pair offered once is not offered again while it holds; one that arises anew is.
   */
  force?: string[];
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Whether a piece that is not Personnel may move as a unit in the MPh (full ASL: a "?" counter, A12.11). */
    'move.movable': { ctx: { piece: PieceId }; value: boolean };
  }
}

export const isCz = (p: Piece | undefined): boolean => p?.defId === CZ_DEF_ID || p?.defId === CZ5_DEF_ID;
/** A 5/8" "?" counter (A12.2). */
export const isCz5 = (p: Piece | undefined): boolean => p?.defId === CZ5_DEF_ID;
const isInfantry = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);
const isVehicle = (env: QueryEnv, p: Piece) => isVehicleDef(defOf(env, p));
/** A real unit that may hold a "?" (A12.2): Infantry, or a vehicle that is not a wreck. */
const isCzUnit = (env: QueryEnv, p: Piece) => isInfantry(env, p) || (isVehicle(env, p) && p.tags[T3.wreck] !== true);

/**
 * The row of the Concealment Table a unit's "?" is judged on (A12.121): 'vehicle' for a vehicle and for Infantry manning an
 * unemplaced Gun ("VEHICLE (and PRC)/UNEMPLACED GUN (and manning Inf)"), 'gun' for Infantry manning an Emplaced Gun, else
 * 'infantry'.
 */
export function czRow(env: QueryEnv, p: Piece): 'infantry' | 'gun' | 'vehicle' {
  if (isVehicle(env, p)) return 'vehicle';
  // A 5/8" Dummy stack's "?" is judged on the row of what it claims to be (A12.11): a vehicle's, or an Emplaced Gun's.
  if (isCz(p) && typeof p.tags[CZ_CLAIM] === 'string') return p.tags[CZ_CLAIM] === 'gun' ? 'gun' : 'vehicle';
  const g = isInfantry(env, p) ? swHeldBy(env.state, p.id).find((w) => !!gun(env, w)) : undefined;
  if (!g) return 'infantry';
  return isEmplaced(g) ? 'gun' : 'vehicle';
}
const stateOf = (env: QueryEnv): CzState => (env.state.ext[EXT] as CzState | undefined) ?? { next: 1, obUsed: {} };
const locOfP = (env: QueryEnv, p: Piece): LocId | null => (p.loc.kind === 'hex' ? locKey(p.loc) : null);

/** The "?" pieces of `side` in a Location. */
export function czAt(env: QueryEnv, loc: LocId, side: SideId): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => isCz(p) && p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc)
    .sort(byId);
}
/**
 * The stand-in a seat's view shows for an enemy "?" stack in a Location (`piece.standIn`: one concealed piece of the unknown
 * def standing for every "?" and concealed unit there). Never in the true state.
 */
const isCzStandIn = (p: Piece): boolean => p.defId === UNKNOWN_DEF_ID && p.tags[T4.concealed] === true && p.loc.kind === 'hex';
/**
 * The "?" of `side` in a Location as any seat sees them: its "?" pieces, or in a seat's view the stand-in for the enemy's
 * stack. A public condition reads these (a "?" stands there, real or Dummy alike: A12.1 footnote 18), so it reads the same on
 * the truth and in each seat's view.
 */
export function czShownAt(env: QueryEnv, loc: LocId, side: SideId): Piece[] {
  const cz = czAt(env, loc, side);
  if (cz.length) return cz;
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && isCzStandIn(p) && locKey(p.loc as never) === loc)
    .sort(byId);
}
/** The concealed real units of `side` in a Location: Infantry and vehicles (A12.2). */
export function realConcealedAt(env: QueryEnv, loc: LocId, side: SideId): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc && isConcealed(p) && isCzUnit(env, p) && !isHidden(p))
    .sort(byId);
}
/** A Dummy stack: "?" with no concealed real unit beneath (A12.11). */
export const isDummyStack = (env: QueryEnv, loc: LocId, side: SideId): boolean => czAt(env, loc, side).length > 0 && realConcealedAt(env, loc, side).length === 0;

/**
 * Whether a side's concealed stack in a Location holds a vehicle or a Gun (a concealed unit's possessed Gun, or a concealed
 * vehicle): its "?" is 5/8" by itself, as the counters beneath it are (A12.2).
 */
export function czHoldsBig(env: QueryEnv, loc: LocId, side: SideId): boolean {
  return Object.values(env.state.pieces).some((p) => {
    if (p.side !== side || p.loc.kind !== 'hex' || locKey(p.loc) !== loc || !isConcealed(p) || isHidden(p)) return false;
    if (isVehicleDef(defOf(env, p))) return p.tags['wreck'] !== true;
    return isInfantry(env, p) && swHeldBy(env.state, p.id).some((w) => !!gun(env, w));
  });
}

/**
 * What the other side sees of a concealed stack's size and facing: 5/8" when one of its "?" is 5/8" or it holds a vehicle
 * or Gun (A12.2); then its Covered Arc too, which a concealed vehicle, Gun or 5/8" Dummy stack is placed with (Q&A [K33] to
 * A2.9, A12.3 & C3.2): a Dummy stack's claimed CA, else the Gun's CA or the vehicle's VCA, else the CA an OB "?" taken 5/8"
 * over Infantry was placed with (A12.2).
 */
export function czLook(env: QueryEnv, loc: LocId, side: SideId): { big: boolean; ca?: number } {
  const cz = czAt(env, loc, side);
  // In a seat's view the enemy's stack is its stand-in, which carries what the seat sees: 5/8" and its Covered Arc.
  const standIn = cz.length ? undefined : czShownAt(env, loc, side)[0];
  if (standIn) return standIn.tags['big'] === true ? { big: true, ...(typeof standIn.tags[CZ_CA] === 'number' ? { ca: standIn.tags[CZ_CA] as number } : {}) } : { big: false };
  const big = cz.some(isCz5) || czHoldsBig(env, loc, side);
  if (!big) return { big };
  // The "?" a 5/8" Dummy stack moving as a vehicle carries along, a moment behind it in the Location it left, show no Covered
  // Arc, as those left behind a moment by a real vehicle do not: the Arc moves with the "?" that moves.
  const m = movingDummyVehicle(env);
  if (m && m.side === side && moveState(env)?.hex === loc && locOfP(env, m) !== loc) return { big };
  const claimed = cz.find((q) => typeof q.tags[CZ_CA] === 'number' && typeof q.tags[CZ_CLAIM] === 'string');
  // A 5/8" Dummy stack that has turned as the vehicle it moves as faces its new VCA (A12.11).
  if (claimed) return { big, ca: (typeof claimed.tags[T3.vca] === 'number' ? claimed.tags[T3.vca] : claimed.tags[CZ_CA]) as number };
  const real = realLook(env, loc, side);
  if (real !== undefined) return { big, ca: real };
  // An OB "?" taken 5/8" over Infantry: the CA it was placed with (A12.2).
  const faced = cz.find((q) => typeof q.tags[CZ_CA] === 'number');
  return faced ? { big, ca: faced.tags[CZ_CA] as number } : { big };
}

/** The CA of a concealed vehicle (its VCA) or of a Gun held by concealed Infantry in a Location of `side`. */
function realLook(env: QueryEnv, loc: LocId, side: SideId): number | undefined {
  for (const p of Object.values(env.state.pieces).sort(byId)) {
    if (p.side !== side || p.loc.kind !== 'hex' || locKey(p.loc) !== loc || !isConcealed(p) || isHidden(p)) continue;
    if (isVehicleDef(defOf(env, p)) && typeof p.tags['vca'] === 'number') return p.tags['vca'] as number;
    const g = isInfantry(env, p) ? swHeldBy(env.state, p.id).find((w) => !!gun(env, w) && typeof w.tags[T2.ca] === 'number') : undefined;
    if (g) return g.tags[T2.ca] as number;
  }
  return undefined;
}

/**
 * What every seat saw of a 5/8" stack's moves as a vehicle: a moving target (C6.1 Case J), and where it spent its MP (C6.11,
 * C6.12), as the concealed vehicle or the 5/8" Dummy stack moving as one carries them. Its moves were made in plain view (A12.16:
 * MP spent shown), so its stand-in carries them, and a shot's To Hit preview reads the Case J the shot will apply.
 */
function movedAsVehicle(env: QueryEnv, loc: LocId, side: SideId): Record<string, unknown> {
  const members = [...czAt(env, loc, side), ...Object.values(env.state.pieces).filter((q) => q.side === side && q.loc.kind === 'hex' && locKey(q.loc) === loc && isConcealed(q) && !isHidden(q) && isVehicle(env, q))];
  const moving = members.find((q) => q.tags[T3.movingTarget] === true);
  if (!moving) return {};
  const trail = members.find((q) => typeof q.tags[T3.mpTrail] === 'string')?.tags[T3.mpTrail];
  return { [T3.movingTarget]: true, ...(trail !== undefined ? { [T3.mpTrail]: trail } : {}) };
}

/** What a 5/8" Dummy stack of `side` in a Location claims to be (A12.11), or null when it is no 5/8" Dummy stack. */
export function dummyClaim(env: QueryEnv, loc: LocId, side: SideId): CzClaim | null {
  if (!isDummyStack(env, loc, side)) return null;
  const c = czAt(env, loc, side).find((q) => typeof q.tags[CZ_CLAIM] === 'string');
  return c ? (c.tags[CZ_CLAIM] as CzClaim) : null;
}

/**
 * The vehicle types a 5/8" Dummy stack of `side` may move as: those of its OB still in play, on the map or waiting
 * offboard, not wrecked (A12.11 "as if it contains a real unit"; A12.16: never beyond the capability of a concealed unit).
 */
export function dummyVehicleTypes(env: QueryEnv, side: SideId): string[] {
  const out = new Set<string>();
  for (const p of Object.values(env.state.pieces)) {
    if (p.side !== side || !isVehicle(env, p) || p.tags[T3.wreck] === true) continue;
    if (p.loc.kind === 'hex' || (p.loc.kind === 'offboard' && p.loc.edge !== 'exited')) out.add(p.defId);
  }
  return [...out].sort();
}

/** The "?" pieces of a 5/8" Dummy stack moving as a vehicle (A12.11): the move's own, when it is one. */
export function movingDummyVehicle(env: QueryEnv): Piece | null {
  const ms = moveState(env);
  if (!ms?.vehicle || !ms.czAs) return null;
  const p = env.state.pieces[ms.units[0]!];
  return p && isCz(p) ? p : null;
}

/** The counters a real unit stands for in a stack: itself and the weapons it holds; a vehicle's MGs are part of its counter. */
const counterCount = (env: QueryEnv, p: Piece): number => 1 + (isVehicle(env, p) ? 0 : swHeldBy(env.state, p.id).filter((w) => !isHidden(w)).length);

/** The height of a concealed stack as the other side sees it: its "?" and its real counters (units, weapons held). */
export function czHeight(env: QueryEnv, loc: LocId, side: SideId): number {
  const real = realConcealedAt(env, loc, side).filter((p) => !isHidden(p));
  return czAt(env, loc, side).length + real.reduce((n, p) => n + counterCount(env, p), 0);
}

// ---------------------------------------------------------------- the "?" arithmetic

function setState(ctx: Ctx, patch: Partial<CzState>) {
  ctx.emit('asl.cz.state', { state: { ...stateOf(ctx), ...patch } });
}

/** A new "?" piece on top of `side`'s stack in a Location: 5/8" with `big` (A12.2), carrying a 5/8" Dummy stack's claim in `tags`. */
function createCz(ctx: Ctx, side: SideId, loc: ({ kind: 'hex'; hex: HexId } | { kind: 'offboard'; edge?: string; hex: HexId }) & Record<string, unknown>, opts: { big?: boolean; tags?: Record<string, unknown> } = {}): PieceId {
  const st = stateOf(ctx);
  // Unguessable: keyed by the dice generator's state, which no view holds (`VIEW_RNG`), so a modified client cannot
  // probe for a "?" by naming it in an order.
  const id = `${side}.cz.${st.next}.${sha256Hex(`${JSON.stringify(ctx.state.rng)}:${side}:${st.next}`).slice(0, 8)}`;
  setState(ctx, { next: st.next + 1 });
  ctx.emit('piece.created', { piece: { id, defId: opts.big ? CZ5_DEF_ID : CZ_DEF_ID, side, loc, tags: { ...opts.tags } } });
  return id;
}

function removeCz(ctx: Ctx, ids: PieceId[], reason: string) {
  for (const id of ids) if (ctx.state.pieces[id]?.loc.kind === 'hex' || offKey(ctx.state.pieces[id]!)) ctx.emit('piece.eliminated', { id, reason });
}

/**
 * The stack of `side` in a Location made whole: concealed units with no "?" get one; a single "?" with nothing beneath
 * goes ("A '?' can exist alone in a hex only when this system is in use", A12.1 footnote 18; A12.11).
 */
export function settle(ctx: Ctx, loc: LocId, side: SideId) {
  const real = realConcealedAt(ctx, loc, side);
  const cz = czAt(ctx, loc, side);
  // The "?" over a stack holding a vehicle or Gun is 5/8" (A12.2).
  if (real.length && cz.length === 0) createCz(ctx, side, { ...(real[0]!.loc as { kind: 'hex'; hex: HexId }), ...{} } as never, { big: czHoldsBig(ctx, loc, side) });
  else if (!real.length && cz.length === 1) {
    removeCz(ctx, [cz[0]!.id], 'lone');
    ctx.emit('asl.cz.dummyRemoved', { loc, side, reason: 'lone' });
  }
}

/** The Dummy stack of `side` in a Location is removed (A12.11, A12.14, A12.15, and Searching and Mopping Up: A12.152, A12.153). */
export function removeDummyStack(ctx: Ctx, loc: LocId, side: SideId, reason: string) {
  const cz = czAt(ctx, loc, side);
  if (!cz.length) return;
  removeCz(ctx, cz.map((p) => p.id), reason);
  ctx.emit('asl.cz.dummyRemoved', { loc, side, reason, n: cz.length });
}

/**
 * Every Dummy "?" of `side` in a Location removed (A12.153 "all enemy Dummies are removed"): the whole stack when no real
 * concealed unit is beneath it, else every "?" but the one over the real units. Returns the number removed.
 */
export function removeDummies(ctx: Ctx, loc: LocId, side: SideId, reason: string): number {
  const cz = czAt(ctx, loc, side);
  if (!cz.length) return 0;
  if (!realConcealedAt(ctx, loc, side).length) {
    removeDummyStack(ctx, loc, side, reason);
    return cz.length;
  }
  const extra = cz.slice(1);
  if (!extra.length) return 0;
  removeCz(ctx, extra.map((p) => p.id), reason);
  ctx.emit('asl.cz.dummyRemoved', { loc, side, reason, n: extra.length, beneath: true });
  return extra.length;
}

// ---------------------------------------------------------------- the Concealment Table's ranges

/**
 * A Good Order ground unit for "?" loss (A12.1, A12.14): Good Order Infantry, or a vehicle with an inherent crew. "A vehicle
 * that has neither an inherent crew, nor Passenger(s), nor Rider(s), is considered 'broken' for '?' gain/loss purposes",
 * so a crewed vehicle forces the loss. A wreck has no crew; no other vehicle is crewless while Abandonment (D5.4) is not in
 * play.
 */
const isLossWatcher = (env: QueryEnv, e: Piece): boolean =>
  isInfantry(env, e) ? !isBroken(e) && isGoodOrder(env, e) : isVehicleDef(defOf(env, e)) && e.tags['wreck'] !== true;

/** Good Order enemy ground units of `side` with a LOS to a Location, and the nearest one's range (A12.121, A12.14). */
export function goodOrderWatchers(env: QueryEnv, loc: LocId, side: SideId): { piece: Piece; range: number }[] {
  const enemy = otherSide(env.state, side);
  const map = statics(env).map;
  const hex = hexOfLoc(loc);
  return Object.values(env.state.pieces)
    .filter((e) => e.side === enemy && e.loc.kind === 'hex' && !isHidden(e) && !isConcealed(e) && isLossWatcher(env, e) && hasLos(env, locKey(e.loc), loc))
    .map((e) => ({ piece: e, range: map.distance(hexOf(env.state, e)!, hex) }))
    .sort((a, b) => a.range - b.range);
}

/** Whether `reason` is a cause that costs the "?" at any range in a Good Order LOS (Case A/E: a PTC or worse, A12.14; attacked by a Sniper dr, A14.3). */
const ANY_RANGE = new Set(['hit', 'sniper', 'berserk', 'overstacked', 'ife', 'range0', 'caseH', 'motion', 'vehicleHit', 'immobilized', 'smokeDispenser', 'pushed']);
/**
 * The vehicle row's causes that need a Good Order LOS within 16 hexes (A12.121: "≤ 16 ... ABCD", "≥ 17 ... AB"): Case C
 * (any other action) and Case D (an Opportunity Firer designation, a CA change). Every other cause (moving, Motion, firing,
 * a hit, Case A's) costs a vehicle or an unemplaced Gun its "?" at any range in such a LOS.
 */
const VEHICLE_NEAR = new Set(['ca', 'opportunity', 'tc', 'lltc', 'entrench', 'kindle', 'pf', 'mol', 'clearance', 'leadership', 'smoke', 'dc', 'dcThrow', 'dcSet', 'deploy', 'recombine', 'transfer', 'search', 'mopUp', 'volBreak', 'sniperCheck']);

/** The range within which a Good Order LOS costs `units` their "?" for `reason` (A12.121 by row). */
function lossRange(env: QueryEnv, reason: string, units?: PieceId[]): number {
  if (ANY_RANGE.has(reason)) return Infinity;
  const vehicleRow = (units ?? []).some((u) => { const p = env.state.pieces[u]; return !!p && czRow(env, p) === 'vehicle'; });
  return vehicleRow && !VEHICLE_NEAR.has(reason) ? Infinity : NEAR;
}

/**
 * A12.121, A12.14: the activities (moving, firing, the Case C actions) cost the "?" only in the LOS of a Good Order
 * enemy ground unit within 16 hexes; a PTC or worse on the IFT at any range in such a LOS. "Any LOS that causes loss
 * must be from a Good Order enemy ground unit"; a Hindrance on it does not prevent loss.
 */
function lossSeen(env: QueryEnv, hexes: HexId[], side: SideId, reason: string, units?: PieceId[]): boolean {
  const range = lossRange(env, reason, units);
  return hexes.some((h) => goodOrderWatchers(env, h, side).some((x) => x.range <= range));
}

// ---------------------------------------------------------------- the Strip choice (A12.14 last case)

/**
 * The concealed and hidden Good Order units of the side opposing `side` that could force the loss of a "?" whose
 * activity was at `hexes`: each concealed stack (its Location) with a real Good Order unit, and each hidden unit, with a
 * LOS to one of them within the range the cause needs (A12.14: "If the only Good Order enemy unit in LOS is itself
 * concealed, it must completely forfeit its '?' momentarily ... if it opts to force the loss"; Q&A [K33] to A12.31 &
 * A12.32: a HIP unit may be placed beneath a "?" to do so).
 */
export function stripWatchers(env: QueryEnv, hexes: LocId[], side: SideId, reason: string, actors?: PieceId[]): { stacks: LocId[]; units: PieceId[] } {
  const enemy = otherSide(env.state, side);
  if (!enemy) return { stacks: [], units: [] };
  const map = statics(env).map;
  const range = lossRange(env, reason, actors);
  const sees = (from: LocId) => hexes.some((h) => map.distance(hexOfLoc(from), hexOfLoc(h)) <= range && hasLos(env, from, h));
  const stacks = czLocs(env, enemy).filter((loc) => realConcealedAt(env, loc, enemy).some((u) => !isBroken(u) && isGoodOrder(env, u)) && sees(loc));
  const units = Object.values(env.state.pieces)
    .filter((p) => p.side === enemy && p.loc.kind === 'hex' && isHidden(p) && isCzUnit(env, p) && !isBroken(p) && isGoodOrder(env, p) && sees(locKey(p.loc as never)))
    .map((p) => p.id)
    .sort();
  return { stacks, units };
}

/**
 * The Locations where the card lets `side` hold a hidden unit, as the other side can know them: the setup hexes of the
 * forces it may hide (on the map; a hidden unit that moves is placed beneath a "?", A12.32, so none leaves them hidden),
 * with the card's terrain limits, each at every Location of its hex. Public: the card and the map decide it.
 */
const hiddenSpots = new WeakMap<object, LocId[] | 'anywhere'>();
function hiddenPossibleLocs(env: QueryEnv, side: SideId): LocId[] | 'anywhere' {
  const p = hiddenUnitsParams(env);
  if (!p || p.side !== side) return [];
  const key = statics(env).scenario as object;
  const hit = hiddenSpots.get(key);
  if (hit) return hit;
  const map = statics(env).map;
  const hexes = new Set<HexId>();
  for (const f of statics(env).scenario.forces) {
    if (f.side !== side || (p.forces && !p.forces.includes(f.id ?? ''))) continue;
    if (f.setup.kind === 'area' || f.setup.kind === 'hexes') for (const h of f.setup.hexes) hexes.add(h);
    else {
      // A force set up some other way (entering, scattered) could hide where the card does not say: anywhere.
      hiddenSpots.set(key, 'anywhere');
      return 'anywhere';
    }
  }
  const out = [...hexes]
    .filter((h) => !!map.hex(h))
    .filter((h) => !p.notOpenGround || !env.query('hex.openGround', { hex: h }, false))
    .filter((h) => !p.inConcealmentTerrain || env.query('hex.concealmentTerrain', { hex: h }, false))
    .sort()
    .flatMap((h) => locationsOf(env, h));
  hiddenSpots.set(key, out);
  return out;
}

/**
 * The Locations where `side` could hold a hidden Gun with its crew (SK4 6.4, ASLRB A12.34: an Emplaced Gun may set up
 * hidden): the setup hexes of its forces that hold a Gun, as the other side can know them from the card. Public.
 */
const gunSpots = new WeakMap<object, Map<SideId, LocId[] | 'anywhere'>>();
function hiddenGunLocs(env: QueryEnv, side: SideId): LocId[] | 'anywhere' {
  const key = statics(env).scenario as object;
  const hit = gunSpots.get(key)?.get(side);
  if (hit) return hit;
  const counters = statics(env).counters;
  const hexes = new Set<HexId>();
  let anywhere = false;
  for (const f of statics(env).scenario.forces) {
    if (f.side !== side || !f.units.some((u) => [u.def, ...(u.withSw ?? [])].some((d) => counters[d]?.kind === 'gun'))) continue;
    if (f.setup.kind === 'area' || f.setup.kind === 'hexes') for (const h of f.setup.hexes) hexes.add(h);
    else if (f.setup.kind !== 'enter') anywhere = true;
  }
  const out: LocId[] | 'anywhere' = anywhere ? 'anywhere' : [...hexes].filter((h) => !!statics(env).map.hex(h)).sort().flatMap((h) => locationsOf(env, h));
  const m = gunSpots.get(key) ?? new Map<SideId, LocId[] | 'anywhere'>();
  m.set(side, out);
  gunSpots.set(key, m);
  return out;
}

/**
 * Whether the Defensive First Fire offer opens for `side`'s hidden units, on a public condition (A12.1 footnote 18; A12.3):
 * a Location where the card lets that side hold a hidden unit or Gun with a LOS to the moving stack, at any range, whether a
 * hidden unit is there or not. Their real ability to fire is never read (`move.firstFireCountsHidden` is off in full ASL).
 */
export function hiddenOfferPublic(env: QueryEnv, side: SideId, hex: LocId): boolean {
  const spots = [hiddenPossibleLocs(env, side), hiddenGunLocs(env, side)];
  if (spots.includes('anywhere')) return true;
  const target = hexOfLoc(hex);
  for (const list of spots as LocId[][]) for (const loc of list) if (hexOfLoc(loc) !== target && hasLos(env, loc, hex)) return true;
  return false;
}

/**
 * Whether one of `locs` is a Location where the card could let `side` hold a hidden unit or Gun (public: the card and the
 * map). The offers a hidden unit could take from such a Location open on it, whether one is there or not (A12.1 footnote
 * 18; A12.3): Street Fighting from a building beside the vehicle's road hex (A11.8, D7.211), Reaction Fire in the moving
 * vehicle's own Location (D7.21).
 */
export function hiddenSpotAmong(env: QueryEnv, side: SideId, locs: LocId[]): boolean {
  const spots = [hiddenPossibleLocs(env, side), hiddenGunLocs(env, side)];
  if (spots.includes('anywhere')) return true;
  return (spots as LocId[][]).some((list) => list.some((l) => locs.includes(l)));
}

/**
 * Whether a hidden unit of `side` could break voluntarily somewhere the card lets it hide (A10.41, A12.3), judged for a unit
 * standing there (an enemy ADJACENT, or a Known armed one in LOS and Normal Range; not in Melee or a Blaze), whether one is
 * there or not. Where the card's spots are unknown ('anywhere'), whenever the side may hide units at all.
 */
function hiddenMayBreak(env: QueryEnv, side: SideId): boolean {
  const spots = hiddenPossibleLocs(env, side);
  if (spots === 'anywhere') return true;
  return spots.some((loc) => {
    if (inMelee(env, loc) || blazeAt(env, loc)) return false;
    const { hex, level, sub } = parseLoc(loc);
    const probe = { id: '?', defId: CZ_DEF_ID, side, loc: { kind: 'hex', hex, ...(level ? { level } : {}), ...(sub ? { sub } : {}) }, tags: {} } as unknown as Piece;
    return !!volBreakEnabler(env, probe);
  });
}

/**
 * Whether a Strip window opens: a public condition, never whether the watcher is real (design of the fixed window). A "?"
 * stack of the other side with a LOS to the activity within the cause's range, or a Location where the card could let it
 * hold a hidden unit with such a LOS (`hiddenPossibleLocs`); both from what each side sees and the card.
 */
function stripPublic(env: QueryEnv, hexes: LocId[], side: SideId, reason: string, actors?: PieceId[]): boolean {
  const enemy = otherSide(env.state, side);
  if (!enemy) return false;
  const map = statics(env).map;
  // The cause's range by the actors' row: the row is public (a 5/8" "?" shows a vehicle or Gun may be beneath it), so the
  // window's existence still tells nothing a player at the table would not know.
  const range = lossRange(env, reason, actors);
  const sees = (loc: LocId) => hexes.some((h) => map.distance(hexOfLoc(loc), hexOfLoc(h)) <= range && hasLos(env, loc, h));
  const spots = hiddenPossibleLocs(env, enemy);
  return czLocs(env, enemy).some(sees) || spots === 'anywhere' || spots.some(sees);
}

/** The watcher forfeits its "?" momentarily (shown, and the "?" regained at once), or a hidden one goes beneath a "?" first. */
function showWatcher(ctx: Ctx, w: { stacks: LocId[]; units: PieceId[] }, side: SideId): boolean {
  const enemy = otherSide(ctx.state, side)!;
  if (w.stacks.length) {
    const loc = w.stacks[0]!;
    const unit = realConcealedAt(ctx, loc, enemy).find((u) => !isBroken(u) && isGoodOrder(ctx, u))!;
    ctx.emit('asl.cz.shown', { loc, side: enemy, def: unit.defId, reason: 'strip' });
    return true;
  }
  const h = w.units.map((id) => ctx.state.pieces[id]).find((p): p is Piece => !!p && isHidden(p));
  if (!h || h.loc.kind !== 'hex') return false;
  revealBeneathCz(ctx, h);
  ctx.emit('asl.cz.shown', { loc: locKey(h.loc), side: enemy, def: h.defId, reason: 'strip' });
  return true;
}

/**
 * A "?"-loss activity no unconcealed Good Order enemy saw (A12.14): the Strip window, owned by the other side, when its
 * public condition holds. In the MPh the mover's own activity is answered through the Defensive First Fire prompt
 * (`cz.strip`), which that side holds then anyway.
 */
function unseenLoss(ctx: Ctx, units: PieceId[], reason: string, hexes: LocId[]) {
  const side = ctx.state.pieces[units[0]!]?.side;
  if (!side || !hexes.length) return;
  if (ctx.state.phase === 'MPh' && side === ctx.state.attacker && moveState(ctx)) return;
  // A hit is answered once per attack, for the whole "?" stack (`hitStrip`), so a Dummy stack is asked as a real one is.
  if (reason === 'hit') return;
  if (!stripPublic(ctx, hexes, side, reason, units)) return;
  const w = stripWatchers(ctx, hexes, side, reason, units);
  const enemy = otherSide(ctx.state, side)!;
  const choice = askCzWindow(ctx, enemy, { window: 'strip', loc: hexes[0], stacks: w.stacks, units: w.units, fallback: { yes: w.stacks.length > 0 } });
  if (!choice.yes) return;
  if (showWatcher(ctx, w, side)) dropConcealment(ctx, units, reason);
}

/**
 * The mover's activity this expenditure, for the Strip choice in the DEFENDER's First Fire prompt. A Dummy stack moving is
 * asked about as a real one is (`dummy`: its "?" are the units; forced, it is removed), so the prompt's entries never tell
 * the DEFENDER which it is (A12.14; A12.1 footnote 18); a 5/8" Dummy stack moving as a vehicle on the vehicle row (A12.11).
 */
function moverStrip(env: QueryEnv): { units: PieceId[]; reason: string; at: LocId; dummy?: true } | null {
  const ms = moveState(env);
  if (!ms?.hex || env.state.phase !== 'MPh') return null;
  const real = ms.units.filter((u) => isConcealed(pieceOf(env, u)) && isCzUnit(env, pieceOf(env, u)));
  const cz = czMoving(env, ms).filter((u) => env.state.pieces[u]?.loc.kind === 'hex');
  const dummy = !real.length && cz.length > 0 && !ms.units.some((u) => env.state.pieces[u] && isCzUnit(env, pieceOf(env, u)));
  if (!real.length && !dummy) return null;
  const open = env.query('hex.openGround', { hex: hexOfLoc(ms.hex) }, false);
  if (ms.assault && !open) return null;
  return { units: dummy ? cz : real, reason: ms.assault ? 'open' : 'moved', at: ms.hex, ...(dummy ? { dummy: true as const } : {}) };
}

// ---------------------------------------------------------------- Dummies under fire (A12.14)

/**
 * An IFT attack on a Location holding an enemy Dummy stack: "Any K/KIA result eliminates the stack"; a PTC or worse in
 * the LOS of a Good Order enemy ground unit removes it (Cases A, E); out of such LOS it takes Morale Level 7 checks,
 * "the owner declares how many DRs (at least one)", and "any failed MC or Pin result eliminates the stack".
 */
function dummyIft(ctx: QueryEnv, attack: FireAttackCtx, column: number, baseFinal: number) {
  const half = attack.residual ? column : areaFireColumn(ctx, { ...attack, targets: [] }, column);
  if (half === null) return null;
  const tem = Math.max(0, ctx.query('hex.tem', { hex: hexOfLoc(attack.target) }, 0));
  return { res: statics(ctx).tables.ift(half, baseFinal + tem), tem };
}

const CHECK_RESULTS = new Set(['MC', 'NMC', 'PTC']);

/**
 * The Checks window (A12.14 "the owner declares how many DRs (at least one) he will make"): opened when an IFT attack on
 * a "?" stack, real or Dummy alike, whose Location no Good Order ground unit of the attacking side sees, calls for checks.
 * Asked before any check is rolled, so a real stack and a Dummy stack show the same window. Returns the DRs declared.
 */
function checksWindow(ctx: Ctx, attack: FireAttackCtx, column: number, baseFinal: number): number | undefined {
  const side = otherSide(ctx.state, attack.side);
  if (!side || !czAt(ctx, attack.target, side).length || goodOrderWatchers(ctx, attack.target, side).length) return undefined;
  const r = dummyIft(ctx, attack, column, baseFinal);
  if (!r || !CHECK_RESULTS.has(r.res.kind)) return undefined;
  const max = Math.max(1, czHeight(ctx, attack.target, side) - 1);
  const choice = askCzWindow(ctx, side, { window: 'checks', loc: attack.target, stacks: [attack.target], max, fallback: { n: Math.min(max, rollsAsOf(ctx, czAt(ctx, attack.target, side))) } });
  return choice.n;
}

/**
 * A PTC or worse on a "?" stack that no unconcealed Good Order enemy sees (A12.14, Cases A and E): the attacker's
 * concealed or hidden watcher may force the loss. One Strip window per attack, for the stack whole, before any check,
 * real or Dummy alike (judged on the stack's public column and the Location's TEM).
 */
function hitStrip(ctx: Ctx, attack: FireAttackCtx, column: number, baseFinal: number) {
  const side = otherSide(ctx.state, attack.side);
  if (!side || !czAt(ctx, attack.target, side).length || goodOrderWatchers(ctx, attack.target, side).length) return;
  const r = attack.ordnance ? { res: statics(ctx).tables.ift(column, baseFinal + Math.max(0, ctx.query('hex.tem', { hex: hexOfLoc(attack.target) }, 0))) } : dummyIft(ctx, attack, column, baseFinal);
  if (!r || r.res.kind === 'none' || !stripPublic(ctx, [attack.target], side, 'hit')) return;
  const w = stripWatchers(ctx, [attack.target], side, 'hit');
  const choice = askCzWindow(ctx, attack.side, { window: 'strip', loc: attack.target, stacks: w.stacks, units: w.units, fallback: { yes: w.stacks.length > 0 } });
  if (!choice.yes || !showWatcher(ctx, w, side)) return;
  const real = realConcealedAt(ctx, attack.target, side).map((p) => p.id);
  if (real.length) dropConcealment(ctx, real, 'hit');
  else removeDummyStack(ctx, attack.target, side, 'attacked');
}

function attackDummies(ctx: Ctx, attack: FireAttackCtx, column: number, baseFinal: number, declared?: number) {
  const side = otherSide(ctx.state, attack.side);
  if (!side || !isDummyStack(ctx, attack.target, side)) return;
  const r = dummyIft(ctx, attack, column, baseFinal);
  if (!r) return;
  const { res, tem } = r;
  ctx.emit('asl.cz.attacked', { loc: attack.target, side, result: res, finalDr: baseFinal + tem });
  if (res.kind === 'none') return;
  if (res.kind === 'K' || res.kind === 'KIA') return removeDummyStack(ctx, attack.target, side, 'attacked');
  if (goodOrderWatchers(ctx, attack.target, side).length) return removeDummyStack(ctx, attack.target, side, 'attacked');
  const cz = czAt(ctx, attack.target, side);
  const n = Math.max(1, declared ?? rollsAsOf(ctx, cz));
  const mod = res.kind === 'PTC' ? 0 : (res.n ?? 0);
  // Labelled as a real unit's check is (`<reason>: MC for <unit>`): the other side reads "MC for ?" either way.
  const reason = res.kind === 'PTC' ? 'IFT PTC' : `IFT ${res.n ? `${res.n}MC` : 'NMC'}`;
  const kind = res.kind === 'PTC' ? 'PTC' : 'MC';
  for (let i = 0; i < n; i++) {
    const roll = ctx.roll(`${reason}: ${kind} for ${cz[i % cz.length]!.id}`, 2);
    // A Dummy stack checks as a real one would (A12.11): its DR counts as the MC or PTC of a unit (A14.1).
    noteOriginalDr(ctx, roll, kind === 'PTC' ? 'TC' : 'MC', side);
    const dr = roll.total + mod;
    if (dr > DUMMY_MORALE) return removeDummyStack(ctx, attack.target, side, 'checks');
  }
}

/** The engine's own "Rolls as N units" for a Dummy stack: its height less one (at least one). */
export function rollsAsOf(_env: QueryEnv, cz: Piece[]): number {
  return Math.max(1, cz.length - 1);
}

// ---------------------------------------------------------------- gain (A12.12, A12.121 Cases I, J, K; A12.122)

/** Unbroken enemy ground units (Dummies included, A12.1; hidden and prisoners not) of `side` and their LOS and range to a Location. */
function deniers(env: QueryEnv, loc: LocId, side: SideId): { range: number; los: boolean }[] {
  const enemy = otherSide(env.state, side);
  const map = statics(env).map;
  const hex = hexOfLoc(loc);
  const out: { range: number; los: boolean }[] = [];
  const seen = new Set<string>();
  for (const e of Object.values(env.state.pieces)) {
    if (e.side !== enemy || e.loc.kind !== 'hex' || isHidden(e) || e.tags['prisoner'] !== undefined) continue;
    const ground = isInfantry(env, e) ? !isBroken(e) : isCz(e) ? true : isVehicleDef(defOf(env, e)) && e.tags['wreck'] !== true;
    if (!ground) continue;
    const from = locKey(e.loc);
    if (seen.has(from)) continue;
    seen.add(from);
    out.push({ range: map.distance(hexOfLoc(from), hex), los: hasLos(env, from, loc) });
  }
  return out;
}

/**
 * The A12.122 Concealment dr modifiers for a unit: +X its US# (or its possessed Gun's), +Z the Leadership of the best leader
 * in its Location "unless alone" (A10.7: a leader influences "another Personnel unit", a hero or a second leader too, never
 * himself), +1 Lax, -Y "TEM & Hindrance DRM of Location occupied" (hexside TEM NA), -1 Stealthy. The A12.122 EX: a Hero
 * with an 8-1 gains "?" on a 6 (6 +1 US# -1 Leadership -1 Stealthy), the 8-1 himself only on a 4; in Open Ground with a
 * Dispersed Smoke counter (+2 Hindrance) each passes on a dr two higher.
 */
function gainDrm(env: QueryEnv, p: Piece, loc: LocId): number {
  let drm = czUsNumber(env, p);
  const leaders = realAt(env, loc, p.side).filter((q) => q.id !== p.id && smc(env, q)?.leadership !== undefined && !(defOf(env, q) as { hero?: unknown }).hero && isGoodOrder(env, q));
  if (leaders.length) drm += Math.min(...leaders.map((l) => env.query('unit.leadership', { unit: l.id, for: p.id }, smc(env, l)!.leadership!)));
  if (isLax(env, p)) drm += 1;
  drm -= Math.max(0, env.query('hex.tem', { hex: hexOfLoc(loc) }, 0));
  drm -= locationHindrance(env, loc);
  if (isStealthy(env, p)) drm -= 1;
  return drm;
}

const realAt = (env: QueryEnv, loc: LocId, side: SideId) => Object.values(env.state.pieces).filter((q) => q.side === side && q.loc.kind === 'hex' && locKey(q.loc) === loc && isInfantry(env, q));

/**
 * A12.122's +X: "US# of unit or its possessed Gun": a 5/8" counter's is 4, a large or very large vehicle's or Gun's 5 (A1.6);
 * Personnel by their size.
 */
function czUsNumber(env: QueryEnv, p: Piece): number {
  const big = (size: string | undefined) => (size === 'large' || size === 'veryLarge' ? 5 : 4);
  const v = vehicleDef(env, p);
  if (v) return big(v.targetSize);
  const g = swHeldBy(env.state, p.id).map((w) => gun(env, w)).find((d) => !!d);
  if (g) return big(g.targetSize);
  return usNumber(env, p);
}

/**
 * Whether a unit's Location is Concealment Terrain for the Table (A12.121): the Terrain Chart's red terrain (a pillbox,
 * B30.7). A vehicle in a woods-road or orchard-road hex is on the road (A12.2, B13.31): Concealment Terrain only for its
 * setup ("for the purposes of placing OB-designated '?' (12.12) and of using SSR-allowed HIP"), thereafter in Open Ground to a
 * LOS along the road; with `from`, judged for that LOS (it crosses the woods or orchard of the hex: Concealment Terrain).
 */
export function czTerrainFor(env: QueryEnv, p: Piece, loc: LocId, from?: LocId, vehicleLike = isVehicle(env, p)): boolean {
  const hex = hexOfLoc(loc);
  if (isPillboxLoc(loc)) return true;
  if (!concealmentTerrainAt(env, hex)) return false;
  if (!vehicleLike) return true;
  const woodsRoad = isWoodsRoad(env, hex);
  const orchardRoad = isOrchardRoad(env, hex);
  if (!woodsRoad && !orchardRoad) return true;
  if (!from) return false;
  const los = env.query('los.trace', { from, to: loc }, { clear: true, hindrance: 0, parts: [] });
  return woodsRoad ? !!los.woods?.includes(hex) : !!los.orchard?.includes(hex);
}

/** The Table's gain Case for a unit (A12.121): [NA], a Case needing the Concealment dr (I, K), or none needed (J). */
export function gainCase(env: QueryEnv, p: Piece): 'na' | 'dr' | 'free' {
  const loc = locOfP(env, p)!;
  if (realAt(env, loc, otherSide(env.state, p.side)!).some((e) => !isBroken(e))) return 'na';
  const d = deniers(env, loc, p.side);
  const inLos = d.filter((x) => x.los);
  // B30.7: "A pillbox Location is Concealment Terrain"; a vehicle on a woods-road is on the road (A12.2).
  const terrain = czTerrainFor(env, p, loc);
  if (inLos.some((x) => x.range <= NEAR)) return 'na';
  // Case I is the Infantry row's alone (A12.122 "An Infantry unit (not manning a Gun)"): the Emplaced Gun and vehicle rows
  // are [NA] in any LOS.
  if (inLos.length) return terrain && czRow(env, p) === 'infantry' ? 'dr' : 'na'; // Case I, else [NA]
  if (!terrain) return d.some((x) => x.range <= NEAR) ? 'dr' : 'free'; // Case K (dr only with an enemy within 16 hexes)
  return 'free'; // Case J
}

/** The units of `side` that may gain "?" at the end of its Player Turn, before any Concealment dr (A12.12). */
const gainCandidates = (env: QueryEnv, side: SideId) =>
  Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && isCzUnit(env, p) && !isConcealed(p) && !isHidden(p) && isGoodOrder(env, p) && !isBroken(p) && p.tags['berserk'] !== true)
    .sort(byId);

/**
 * The Deny window (A12.32): before the ATTACKER's "?" gain, the other side's hidden units may give up HIP (placed
 * beneath a "?") to be unbroken enemy ground units that deny it. Opened whenever that side may hold hidden units by the
 * card and some unit could gain: both public, so the window tells nothing of where, or whether, a hidden unit is.
 */
function denyWindow(ctx: Ctx, side: SideId) {
  const enemy = otherSide(ctx.state, side);
  if (!enemy || hiddenUnitsParams(ctx)?.side !== enemy) return;
  const could = gainCandidates(ctx, side).filter((p) => gainCase(ctx, p) !== 'na');
  if (!could.length) return;
  const locs = [...new Set(could.map((p) => locOfP(ctx, p)!))];
  const units = Object.values(ctx.state.pieces)
    .filter((p) => p.side === enemy && p.loc.kind === 'hex' && isHidden(p) && isCzUnit(ctx, p) && !isBroken(p) && locs.some((l) => hasLos(ctx, locKey(p.loc as never), l)))
    .map((p) => p.id)
    .sort();
  const choice = askCzWindow(ctx, enemy, { window: 'deny', units, fallback: { units: [] } });
  for (const id of choice.units ?? []) {
    const p = ctx.state.pieces[id];
    if (p && isHidden(p)) revealBeneathCz(ctx, p);
  }
}

/**
 * A hidden unit (and the weapons it holds, a Gun it mans with them: A12.2) placed beneath a "?" (A12.32, A12.15). `reason`
 * names why for the log: 'hip' when a rule places it, 'hipAct' to act, 'comeOut' by its owner's choice (A12.31).
 */
export function revealBeneathCz(ctx: Ctx, p: Piece, reason: 'hip' | 'hipAct' | 'comeOut' = 'hip') {
  gainConcealment(ctx, [p.id], reason);
  setTags(ctx, p.id, { [T2.hip]: null });
  for (const w of swHeldBy(ctx.state, p.id)) if (isHidden(w)) setTags(ctx, w.id, { [T2.hip]: null });
  if (p.loc.kind === 'hex') settle(ctx, locKey(p.loc), p.side);
}

/** A12.12: at the end of its own Player Turn, each Good Order unconcealed unit (a vehicle too, A12.2) may gain "?" per the Table. */
function gainAtTurnEnd(ctx: Ctx, side: SideId) {
  denyWindow(ctx, side);
  const gaining: PieceId[] = [];
  for (const p of gainCandidates(ctx, side)) {
    const loc = locOfP(ctx, p)!;
    const c = gainCase(ctx, p);
    if (c === 'na') continue;
    if (c === 'dr') {
      const dr = ctx.roll('Concealment dr', 1).total + gainDrm(ctx, p, loc);
      if (dr > 5) continue;
    }
    gaining.push(p.id);
  }
  if (gaining.length) gainConcealment(ctx, gaining, 'endOfTurn');
}

// ---------------------------------------------------------------- setup (A12.12)

/** The OB "?" a side's forces hand out. */
export const obCz = (env: QueryEnv, side: SideId): { total: number; used: number } => ({
  // An entering force's OB "?" come with it (A12.11: Dummies "among OB-designated '?' reinforcements during their initial
  // turn of entry"), not at the initial setup.
  total: statics(env).scenario.forces.filter((f) => f.side === side && f.setup.kind !== 'enter').reduce((n, f) => n + (f.concealment ?? 0), 0),
  used: stateOf(env).obUsed[side] ?? 0,
});

/** The OB "?" the forces of `todo` (units being set up to enter) bring with them, and how many are placed. */
export function entryCz(env: QueryEnv, todo: PieceId[]): { total: number; used: number; forces: number[] } {
  const forces = [...new Set(todo.map((id) => env.state.pieces[id]?.tags['force']).filter((f): f is number => typeof f === 'number'))].sort((a, b) => a - b);
  const sc = statics(env).scenario;
  const used = stateOf(env).entryUsed ?? {};
  return { forces, total: forces.reduce((n, f) => n + (sc.forces[f]?.concealment ?? 0), 0), used: forces.reduce((n, f) => n + (used[String(f)] ?? 0), 0) };
}

/** Whether `todo` are units being set up to enter (offboard, not the initial setup's tray). */
const settingUpToEnter = (env: QueryEnv, todo: PieceId[]): boolean =>
  todo.length > 0 && todo.every((id) => { const l = env.state.pieces[id]?.loc; return l?.kind === 'offboard' && l.edge !== 'setup'; });
/** The offboard key of a piece waiting to enter at an offboard hex ("off:<hex>"), else null. */
export const offKey = (p: Piece): string | null => (p.loc.kind === 'offboard' && p.loc.hex && p.loc.edge !== 'setup' && p.loc.edge !== 'exited' ? `off:${p.loc.hex}` : null);
/** The "?" of `side` waiting offboard at an offboard hex. */
export const czOffboard = (env: QueryEnv, hex: HexId, side: SideId): Piece[] => Object.values(env.state.pieces).filter((p) => isCz(p) && p.side === side && offKey(p) === `off:${hex}`).sort(byId);

/** A 5/8" Dummy stack set up from the OB "?" (A12.2, A12.11): `n` "?" (two or more), its claim and its Covered Arc. */
export interface Cz58Dummy {
  n: number;
  claim: CzClaim;
  ca: number;
}

/**
 * Setup's OB "?": `concealed` units (each Location's get one "?") and `dummies` (more "?" per Location); `big`, the
 * Locations of `concealed` units whose "?" is taken 5/8" (A12.2; a stack holding a Gun or vehicle has one anyway);
 * `dummies58`, 5/8" Dummy stacks (A12.11); `noCz`, units that decline the non-OB "?" placed after both sides have set up
 * (A12.12: each eligible unit "may" take one).
 */
/**
 * `bigCa`: the Covered Arc each OB "?" taken 5/8" over Infantry alone is placed with (A12.2; Q&A [K33] to A2.9, A12.3 & C3.2:
 * concealed vehicles, Guns and 5/8" Dummies are placed with their CA). A 5/8" "?" over Infantry shows one too, else the want
 * of a CA would tell the other side that no vehicle or Gun is beneath (A12.1 footnote 18). Over a vehicle or a Gun the CA is
 * theirs.
 */
export type CzSetupAction = SetupAction & { dummies?: Record<LocId, number>; big?: LocId[]; bigCa?: Record<LocId, number>; dummies58?: Record<LocId, Cz58Dummy>; noCz?: PieceId[] };

/** Whether the units an OB "?" goes over in a Location of this setup hold a vehicle or a Gun (their CA is the stack's, A12.2). */
function setupStackHoldsBig(env: QueryEnv, a: CzSetupAction, loc: LocId): boolean {
  const ids = (a.concealed ?? []).filter((id) => a.placements[id] === loc);
  if (ids.some((id) => !!env.state.pieces[id] && isVehicle(env, env.state.pieces[id]!))) return true;
  return Object.values(env.state.pieces).some((w) => {
    if (!gun(env, w)) return false;
    const by = a.sw?.[w.id] ?? (w.loc.kind === 'held' ? w.loc.by : null);
    return !!by && ids.includes(by);
  });
}

/** The hexes of `side`'s initial setup on the map (its forces that set up on the map, by area or hex list). */
function setupAreaHexes(env: QueryEnv, side: SideId): Set<HexId> {
  const out = new Set<HexId>();
  for (const f of statics(env).scenario.forces)
    if (f.side === side && (f.setup.kind === 'area' || f.setup.kind === 'hexes')) for (const h of f.setup.hexes) out.add(h);
  return out;
}

/** Why a Dummy stack of `side` may not set up in a hex outside its setup area (A2.9: it sets up where a real stack could), or null. */
export function czSetupAreaRefusal(env: QueryEnv, side: SideId, hex: HexId): string | null {
  const area = setupAreaHexes(env, side);
  return area.size && !area.has(hex) ? `${hex} is not in your setup area` : null;
}

/**
 * Why a 5/8" Dummy stack may not be set up in a Location, or null (A12.11, A12.12, A12.2): OB "?" go only in terrain listed in
 * red (a woods-road or orchard-road hex is such terrain for a vehicle too, A12.2), within the side's setup area, two or more
 * (A12.1 footnote 18), claiming a vehicle or an Emplaced Gun, with a Covered Arc. The count against the OB is the caller's.
 */
export function cz58Illegal(env: QueryEnv, side: SideId, loc: LocId, d: Cz58Dummy): string | null {
  const hex = hexOfLoc(loc);
  if (!statics(env).map.hex(hex)) return `${loc} is not on the map`;
  if (!Number.isInteger(d.n) || d.n < 2) return 'A single "?" may not stand alone (A12.1 footnote 18): a Dummy stack needs two or more';
  if (d.claim !== 'vehicle' && d.claim !== 'gun') return 'A 5/8" Dummy stack claims to be a vehicle or an Emplaced Gun (A12.11)';
  if (!Number.isInteger(d.ca) || d.ca < 0 || d.ca > 5) return 'A 5/8" Dummy stack is placed with a Covered Arc (Q&A to A2.9, A12.3 & C3.2)';
  if (!concealmentTerrainAt(env, hex)) return `${hex} is not terrain listed in red on the Terrain Chart: no OB "?" may be placed there (A12.12)`;
  return czSetupAreaRefusal(env, side, hex);
}

function setupIllegal(env: QueryEnv, side: SideId, todo: PieceId[], a: CzSetupAction): string | null {
  for (const id of a.noCz ?? []) if (!todo.includes(id)) return `${id} is not being set up`;
  // Setting up to enter: Dummies only, from the entering forces' OB "?", at an offboard hex where they may wait (A12.11).
  if (settingUpToEnter(env, todo)) {
    // Units named `concealed` take the "?" every entering Good Order unit gets anyway (A12.12).
    for (const id of a.concealed ?? []) if (!todo.includes(id)) return `${id} is not being set up`;
    const counts = Object.entries(a.dummies ?? {});
    const big = Object.entries(a.dummies58 ?? {});
    if (!counts.length && !big.length) return null;
    const ok = new Set(todo.flatMap((id) => placementHexes(env, pieceOf(env, id))));
    for (const [hex, n] of counts) {
      if (!Number.isInteger(n) || n < 1) return 'Place whole "?" counters';
      if (!ok.has(hex)) return `${hex} is not where the entering units may wait`;
      const real = Object.entries(a.placements).some(([id, at]) => at === hex && isCzUnit(env, pieceOf(env, id)));
      if (!real && n < 2) return 'A single "?" may not stand alone (A12.1 footnote 18): a Dummy stack needs two or more';
    }
    // 5/8" Dummy stacks among the entering OB "?" (A12.2 "the player may choose some/all 5/8-inch '?' counters instead";
    // A12.11): each claims a vehicle (no Emplaced Gun enters from off the board) with a Covered Arc, alone at its offboard hex.
    for (const [hex, d] of big) {
      if (!ok.has(hex)) return `${hex} is not where the entering units may wait`;
      if (!Number.isInteger(d.n) || d.n < 2) return 'A single "?" may not stand alone (A12.1 footnote 18): a Dummy stack needs two or more';
      if (d.claim !== 'vehicle') return 'An entering 5/8" Dummy stack claims to be a vehicle: an Emplaced Gun does not enter (A12.11, C11.2)';
      if (!Number.isInteger(d.ca) || d.ca < 0 || d.ca > 5) return 'A 5/8" Dummy stack is placed with a Covered Arc (Q&A to A2.9, A12.3 & C3.2)';
      if (a.dummies?.[hex] || Object.values(a.placements).includes(hex)) return 'A 5/8" Dummy stack takes no other "?" and no unit beneath it in its Location (A12.11)';
    }
    const e = entryCz(env, todo);
    const total = counts.reduce((x, [, n]) => x + n, 0) + big.reduce((x, [, d]) => x + d.n, 0);
    if (total > e.total - e.used) return `The entering forces bring ${e.total - e.used} OB "?"; ${total} placed (A12.11)`;
    return null;
  }
  const counts = new Map<LocId, number>();
  for (const id of a.concealed ?? []) {
    if (!todo.includes(id)) return `${id} is not being set up`;
    const p = env.state.pieces[id];
    const at = a.placements[id];
    if (!p || !at) return `${id} must be placed to set up concealed`;
    if (!isCzUnit(env, p)) return 'Only Infantry and vehicles may set up beneath a "?" (A12.12, A12.2)';
    if ((a as { hidden?: PieceId[] }).hidden?.includes(id)) return 'A unit set up HIP is not on the board, so no "?" goes over it (A12.3; no HIP Dummies)';
    if (!statics(env).map.hex(hexOfLoc(at))) return 'Units entering from offboard take their "?" as they enter (A12.12)';
    counts.set(at, 1);
  }
  for (const [loc, n] of Object.entries(a.dummies ?? {})) {
    if (!Number.isInteger(n) || n < 1) return 'Place whole "?" counters';
    // A Dummy stack sets up where its side does (A2.9: the setup's own hexes), as a real stack would.
    const outside = statics(env).map.hex(hexOfLoc(loc)) && !(a.concealed ?? []).some((id) => a.placements[id] === loc) ? czSetupAreaRefusal(env, side, hexOfLoc(loc)) : null;
    if (outside) return outside;
    counts.set(loc, (counts.get(loc) ?? 0) + n);
  }
  for (const loc of a.big ?? []) if (!(a.concealed ?? []).some((id) => a.placements[id] === loc)) return `No OB "?" over units in ${loc} to take 5/8" (A12.2)`;
  for (const [loc, ca] of Object.entries(a.bigCa ?? {})) {
    if (!(a.big ?? []).includes(loc)) return `No 5/8" "?" in ${loc} to face (A12.2)`;
    if (setupStackHoldsBig(env, a, loc)) return `The 5/8" "?" in ${loc} takes the Covered Arc of the vehicle or Gun beneath it (A12.2)`;
    if (!Number.isInteger(ca) || ca < 0 || ca > 5) return 'Choose one of the six hexspines for the Covered Arc';
  }
  for (const loc of a.big ?? []) if (!setupStackHoldsBig(env, a, loc) && a.bigCa?.[loc] === undefined) return `A 5/8" "?" is placed with a Covered Arc, as a concealed vehicle, Gun or 5/8" Dummy stack is: face the one in ${hexOfLoc(loc)} (A12.2; Q&A to A2.9, A12.3 & C3.2)`;
  let big = 0;
  for (const [loc, d] of Object.entries(a.dummies58 ?? {})) {
    const why = cz58Illegal(env, side, loc, d);
    if (why) return why;
    // One concealed stack per Location: its "?" are those of the units beneath, or the 5/8" Dummy stack's alone.
    if (counts.has(loc)) return 'A 5/8" Dummy stack takes no other "?" and no unit beneath it in its Location (A12.11)';
    big += d.n;
  }
  for (const [loc, n] of counts) {
    if (!statics(env).map.hex(hexOfLoc(loc))) return `${loc} is not on the map`;
    if (!concealmentTerrainAt(env, hexOfLoc(loc))) return `${hexOfLoc(loc)} is not terrain listed in red on the Terrain Chart: no OB "?" may be placed there (A12.12)`;
    const real = (a.concealed ?? []).some((id) => a.placements[id] === loc);
    if (!real && n < 2) return 'A single "?" may not stand alone (A12.1 footnote 18): a Dummy stack needs two or more';
  }
  const total = [...counts.values()].reduce((x, y) => x + y, 0) + big;
  const left = obCz(env, side).total - obCz(env, side).used;
  if (total > left) return `The OB gives ${left} "?" counter${left === 1 ? '' : 's'}; ${total} placed (A12.12)`;
  return null;
}

/** A12.12: after both sides have set up, a non-OB "?" on each unconcealed stack out of the LOS of every unbroken enemy ground unit within 16 hexes (or 17 or more hexes from all). */
function nonObAtStart(ctx: Ctx) {
  for (const side of ctx.state.sides) {
    const byLoc = new Map<LocId, PieceId[]>();
    for (const p of Object.values(ctx.state.pieces).sort(byId)) {
      if (p.side !== side || p.loc.kind !== 'hex' || !isCzUnit(ctx, p) || isConcealed(p) || isHidden(p)) continue;
      const loc = locKey(p.loc);
      // Not on a previously placed "?" (A12.12; Q&A: a unit above OB "?" in its stack takes no non-OB "?").
      if (czAt(ctx, loc, side).length || stateOf(ctx).declined?.includes(p.id)) continue;
      byLoc.set(loc, [...(byLoc.get(loc) ?? []), p.id]);
    }
    for (const [loc, units] of byLoc) {
      if (deniers(ctx, loc, side).some((d) => d.los && d.range <= NEAR)) continue;
      gainConcealment(ctx, units, 'setup-unseen');
    }
  }
}

// ---------------------------------------------------------------- Detection (A12.15, A.9)

/** The counters beneath the top "?" of a concealed stack: Dummy "?", real units and the weapons they hold (A.9). */
function beneathTop(env: QueryEnv, loc: LocId, side: SideId): { id: PieceId; kind: 'dummy' | 'unit' | 'sw'; unit?: PieceId }[] {
  const cz = czAt(env, loc, side);
  const out: { id: PieceId; kind: 'dummy' | 'unit' | 'sw'; unit?: PieceId }[] = cz.slice(1).map((p) => ({ id: p.id, kind: 'dummy' as const }));
  for (const u of realConcealedAt(env, loc, side)) {
    out.push({ id: u.id, kind: 'unit' });
    // A vehicle's MGs are part of its counter.
    if (!isVehicle(env, u)) for (const w of swHeldBy(env.state, u.id)) out.push({ id: w.id, kind: 'sw', unit: u.id });
  }
  return out;
}

/**
 * A12.15: Random Selection among every counter beneath the top "?" (A.9): a dr each; the highest is revealed (a SW
 * its possessor), all tied for it alike; a Dummy picked is removed and the next lower dr used, until a non-Dummy unit
 * is revealed. Returns the units revealed.
 */
function detect(ctx: Ctx, loc: LocId, side: SideId): PieceId[] {
  const counters = beneathTop(ctx, loc, side);
  const drs = counters.map((c, k) => ({ c, dr: ctx.roll(`Detection dr ${k + 1}`, 1).total }));
  const values = [...new Set(drs.map((d) => d.dr))].sort((a, b) => b - a);
  const revealed: PieceId[] = [];
  for (const v of values) {
    const tied = drs.filter((d) => d.dr === v).map((d) => d.c);
    const dummies = tied.filter((c) => c.kind === 'dummy');
    if (dummies.length) removeCz(ctx, dummies.map((c) => c.id), 'detected');
    for (const c of tied) {
      const unit = c.kind === 'unit' ? c.id : c.kind === 'sw' ? c.unit! : null;
      if (unit && !revealed.includes(unit)) revealed.push(unit);
    }
    if (revealed.length) break;
  }
  if (revealed.length) dropConcealment(ctx, revealed, 'detected');
  return revealed;
}

/**
 * Hidden units in a Location are placed beneath a "?" (A12.15 on entry; A12.31 with A12.152 and A12.153 when a Search or a
 * Mopping Up finds them), with the weapons they hold.
 */
export function hiddenBeneathCz(ctx: Ctx, loc: LocId, side: SideId) {
  const hidden = Object.values(ctx.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc && isHidden(p) && isCzUnit(ctx, p)).sort(byId);
  if (!hidden.length) return;
  gainConcealment(ctx, hidden.map((p) => p.id), 'hip');
  for (const p of hidden) {
    setTags(ctx, p.id, { [T2.hip]: null });
    for (const w of swHeldBy(ctx.state, p.id)) if (isHidden(w)) setTags(ctx, w.id, { [T2.hip]: null });
  }
  settle(ctx, loc, side);
}

function bounce(ctx: Ctx, ms: MoveState, to: LocId, cost: number) {
  ctx.emit('sk4.concealment.bounce', { units: ms.units, hex: hexOfLoc(to), side: ctx.state.attacker });
  // Entering from offboard: bumped back offboard, its MPh over, no Defensive First Fire at all (it may enter in the APh;
  // Q&A [K33-ML] to A12.15).
  if (!ms.hex || !statics(ctx).map.hex(hexOfLoc(ms.hex))) {
    moveInternals.finishStack(ctx);
    moveInternals.reAskMover(ctx);
    return;
  }
  moveInternals.spendInPlace(ctx, moveState(ctx) ?? ms, cost, { halted: true, residualDrmHere: null });
  moveInternals.afterMfExpenditure(ctx);
  const after = moveState(ctx);
  if (after && ctx.state.decisions[ctx.state.decisions.length - 1]?.kind !== 'firstFire') {
    moveInternals.finishStack(ctx);
    moveInternals.reAskMover(ctx);
  }
}

/**
 * A 5/8" Dummy stack moving as a vehicle has spent MP (entered a hex, started, stopped, Delayed, turned): in the LOS of a Good
 * Order enemy ground unit, at any range, it is removed, as the vehicle it claims would lose its "?" there (A12.11: "except
 * for moving, is treated like a 1/2-inch Dummy stack"; A12.2 "lost immediately if the unit moves ... in any way"; the Table's
 * vehicle row, Case B at 17 hexes or more too).
 */
function dummyVehicleSpent(ctx: Ctx) {
  const p = movingDummyVehicle(ctx);
  if (!p || p.loc.kind !== 'hex') return;
  const loc = locKey(p.loc);
  if (!goodOrderWatchers(ctx, loc, p.side).length) return;
  removeDummyStack(ctx, loc, p.side, 'vehicleMoved');
  moveInternals.pruneMovers(ctx);
}

/** The top "?" of each 5/8" Dummy stack of `side` on the map claiming a vehicle (A12.11), by Location. */
function dummyVehicleStacks(env: QueryEnv, side: SideId): { loc: LocId; top: Piece }[] {
  return czLocs(env, side)
    .filter((loc) => dummyClaim(env, loc, side) === 'vehicle')
    .map((loc) => ({ loc, top: czAt(env, loc, side)[0]! }));
}
/** A 5/8" Dummy stack claiming a vehicle is in Motion when the "?" that moved it is (it ended its MPh without stopping). */
const dummyInMotion = (env: QueryEnv, loc: LocId, side: SideId) => czAt(env, loc, side).some((q) => inMotion(q));

// ---------------------------------------------------------------- the module

/** The moving stack without the "?" it lost on the way. */
const alive = (env: QueryEnv, ms: MoveState): MoveState => ({ ...ms, units: ms.units.filter((u) => env.state.pieces[u]) });
const czMoving = (env: QueryEnv, ms: MoveState) => ms.units.filter((u) => isCz(env.state.pieces[u]));

export const aslConcealmentModule: RuleModule = {
  id: 'asl.concealment',
  ref: 'ASLRB A12.1-A12.16, A.9',
  summary: 'Full ASL concealment: "?" counters and Dummies, the Concealment Table by range, Detection, gain by Cases I/J/K, setup.',
  requires: ['sk4.concealment', 'sk1.movement', 'sk1.fire', 'sk1.scenario'],
  install(r) {
    r.event<{ state: CzState }>({ type: 'asl.cz.state', apply: (d, p) => void (d.ext[EXT] = p.state) });
    r.event<{ loc: LocId; side: SideId; reason: string; n?: number; beneath?: true }>({ type: 'asl.cz.dummyRemoved', apply() {} });
    r.event<{ loc: LocId; side: SideId; def: string; reason?: string }>({ type: 'asl.cz.shown', apply() {} });
    r.event<{ loc: LocId; side: SideId; result: unknown; finalDr: number }>({ type: 'asl.cz.attacked', apply() {} });
    // Only the owner learns that the stack attacked was a Dummy stack.
    r.redact({ id: 'asl.cz.attacked.redact', events: ['asl.cz.attacked'], redactEvent: (ev, viewer) => (viewer === (ev.payload as { side: SideId }).side ? ev : null) });
    // Which "?" are Dummies, and how many there are, is the owner's: the counter and standing orders stay his.
    r.redact({
      id: 'asl.cz.redact',
      ext: EXT,
      redactExt: (slice, viewer, env) => {
        void viewer;
        void env;
        return { obUsed: (slice as CzState).obUsed };
      },
    });

    r.contribute({ id: 'asl.cz.active', query: 'concealment.active', ref: 'ASLRB A12.1', apply: () => true });
    r.contribute({ id: 'asl.cz.fullAsl', query: 'concealment.fullAsl', apply: () => true });
    r.contribute({ id: 'asl.cz.lossSeen', query: 'concealment.lossSeen', ref: 'ASLRB A12.121, A12.14', apply: (_v, c, env) => lossSeen(env, c.hexes, c.side, c.reason, c.units) });
    r.contribute({ id: 'asl.cz.row', query: 'concealment.row', ref: 'ASLRB A12.121', apply: (v, { unit }, env) => (env.state.pieces[unit] ? czRow(env, env.state.pieces[unit]!) : v) });
    // Concealment Terrain is the Terrain Chart's red terrain (A12.12).
    r.contribute({ id: 'asl.cz.terrain', query: 'hex.concealmentTerrain', layer: 1, apply: (_v, { hex }, env) => concealmentTerrainAt(env, hex) });

    // ---------------------------------------------------------------- the Strip choice (A12.14)
    r.procedure<UnseenLossFn>(CZ_UNSEEN_LOSS, () => (ctx, units, reason, hexes) => unseenLoss(ctx, units, reason, hexes));
    r.action<Action & { type: 'cz.strip' }>({
      type: 'cz.strip',
      decisionKinds: [FIRST_FIRE],
      legal(env) {
        const m = concealmentActive(env) ? moverStrip(env) : null;
        if (!m) return [];
        const w = stripWatchers(env, [m.at], env.state.attacker, m.reason, m.units);
        return w.stacks.length || w.units.length ? [{ type: 'cz.strip' }] : [];
      },
      validate(env) {
        const m = concealmentActive(env) ? moverStrip(env) : null;
        if (!m) return 'No concealed unit of the moving stack has made a "?"-loss activity here (A12.14)';
        const w = stripWatchers(env, [m.at], env.state.attacker, m.reason, m.units);
        return w.stacks.length || w.units.length ? null : 'None of your concealed or hidden Good Order units sees it within 16 hexes (A12.14)';
      },
      resolve(ctx) {
        const m = moverStrip(ctx)!;
        const w = stripWatchers(ctx, [m.at], ctx.state.attacker, m.reason, m.units);
        if (!showWatcher(ctx, w, ctx.state.attacker)) return;
        // A Dummy stack cannot lose a "?" and stay: it is removed (A12.14 "loses its concealment" of nothing real).
        if (m.dummy) removeDummyStack(ctx, m.at, ctx.state.attacker, 'strip');
        else dropConcealment(ctx, m.units, m.reason);
      },
    });

    // ---------------------------------------------------------------- what the enemy sees
    r.contribute({
      id: 'asl.cz.visible',
      query: 'piece.visibleTo',
      layer: 1,
      apply: (v, { piece, viewer }, env) => (v && isCz(env.state.pieces[piece]) && viewer !== env.state.pieces[piece]!.side ? false : v),
    });
    // A prisoner shares its Guard's "?" (Q&A to A12.121 & A20.5): a Guard the viewer cannot see is named by its "?".
    r.contribute({
      id: 'asl.cz.prisonerGuard',
      query: 'piece.redact',
      apply(v, { viewer }, env) {
        if (v.loc.kind !== 'guarded') return v;
        const guard = env.state.pieces[v.loc.by];
        if (!guard || guard.side === viewer || isVisibleTo(env, guard, viewer)) return v;
        const standIn = env.query('piece.standIn', { piece: guard.id, viewer }, null);
        return standIn ? { ...v, loc: { ...v.loc, by: standIn.id } } : v;
      },
    });
    r.contribute({ id: 'asl.cz.known', query: 'piece.knownTo', apply: (v, { piece, viewer }, env) => (isCz(env.state.pieces[piece]) && viewer !== env.state.pieces[piece]!.side ? false : v) });
    r.contribute({ id: 'asl.cz.fireTarget', query: 'piece.fireTarget', apply: (v, { piece, viewer }, env) => (isCz(env.state.pieces[piece]) && viewer !== env.state.pieces[piece]!.side ? true : v) });
    // One stand-in per concealed stack: its height counts each "?" and each real counter beneath (A12.11; footnote 18).
    r.contribute({
      id: 'asl.cz.standIn',
      query: 'piece.standIn',
      layer: 900,
      apply(v, { piece, viewer }, env) {
        const p = env.state.pieces[piece];
        if (!p || viewer === p.side || isHidden(p)) return v;
        if (!isCz(p) && !(isConcealed(p) && isCzUnit(env, p))) return v;
        // Waiting offboard to enter: one stand-in for the "?" and concealed units at that offboard hex (A12.11, A12.12).
        const off = offKey(p);
        if (off && p.loc.kind === 'offboard') {
          const hex = p.loc.hex!;
          const real = Object.values(env.state.pieces).filter((q) => q.side === p.side && offKey(q) === off && !isCz(q) && isConcealed(q) && isCzUnit(env, q) && !isHidden(q));
          const counters = czOffboard(env, hex, p.side).length + real.reduce((n, q) => n + counterCount(env, q), 0);
          // 5/8" when one of its "?" is, or a vehicle or Gun waits beneath it (A12.2).
          const big = czOffboard(env, hex, p.side).some(isCz5) || real.some((q) => isVehicle(env, q) || swHeldBy(env.state, q.id).some((w) => !!gun(env, w)));
          return { id: `?:${p.side}:${hex}`, defId: UNKNOWN_DEF_ID, side: p.side, loc: p.loc, tags: { [T4.concealed]: true, counters, ...(big ? { big: true } : {}) } };
        }
        if (p.loc.kind !== 'hex') return v;
        const loc = locKey(p.loc);
        const top = czAt(env, loc, p.side)[0];
        // Dummies move as real units do (A12.11), so a stack of either kind shows it has moved alike.
        const done = standInDoneTags([...czAt(env, loc, p.side), ...realConcealedAt(env, loc, p.side)]);
        // 5/8" with its Covered Arc when it is a 5/8" stack (A12.2; Q&A [K33] to A2.9, A12.3 & C3.2); a Dummy's claim never shows.
        const look = czLook(env, loc, p.side);
        return { id: `?:${p.side}:${loc}`, defId: UNKNOWN_DEF_ID, side: p.side, loc: top?.loc ?? p.loc, tags: { [T4.concealed]: true, counters: czHeight(env, loc, p.side), ...done, ...(look.big ? { big: true } : {}), ...(look.ca !== undefined ? { [CZ_CA]: look.ca } : {}), ...(look.big ? movedAsVehicle(env, loc, p.side) : {}) } };
      },
    });

    // A Defensive First Fire chance is offered on a public condition: a "?" stack of the DEFENDER with a LOS to the
    // moving stack, real or Dummy alike, so the offer never tells the mover which "?" holds a unit that could fire
    // (A12.1 footnote 18; A12.11 "not a Known enemy unit").
    r.contribute({
      id: 'asl.cz.dffOffer',
      query: 'move.firstFireAvailable',
      layer: 900,
      apply(v, { hex, side }, env) {
        if (v || !concealmentActive(env)) return v;
        return czLocs(env, side).some((loc) => czShownAt(env, loc, side).length > 0 && hasLos(env, loc, hex));
      },
    });

    // The same for hidden units (A12.3): the offer counts none of them; it opens where the card could let the DEFENDER hold
    // one with a LOS to the mover, so its pause never tells that a hidden unit able to fire is there (A12.1 footnote 18).
    r.contribute({ id: 'asl.hip.offerHidden', query: 'move.firstFireCountsHidden', ref: 'ASLRB A12.3, A12.1', apply: () => false });
    r.contribute({
      id: 'asl.hip.dffOffer',
      query: 'move.firstFireAvailable',
      layer: 900,
      ref: 'ASLRB A12.3, A12.1',
      apply: (v, { hex, side }, env) => v || hiddenOfferPublic(env, side, hex),
    });
    // Reaction Fire by a hidden unit in the moving vehicle's own Location (D7.21): the offer opens where the card could let
    // the DEFENDER hide one there, never on whether one is (the Reaction Fire offer counts no hidden unit in full ASL).
    r.contribute({
      id: 'asl.hip.reactionOffer',
      query: 'move.firstFireAvailable',
      layer: 900,
      ref: 'ASLRB A12.3, A12.1, D7.21',
      apply: (v, { hex, side }, env) => v || (!!moveState(env)?.vehicle && hiddenSpotAmong(env, side, [hex])),
    });

    // Case K's +2 against a "?" stack is one DRM whatever is beneath it (A12.11, C6.2): a Dummy stack is not "a hex with no
    // known enemy" but a concealed target, as a real one is, so the shot reads alike.
    r.contribute({ id: 'asl.cz.stackAt', query: 'concealment.stackAt', ref: 'ASLRB A12.11', apply: (v, { loc, side }, env) => v || czShownAt(env, loc, side).length > 0 });
    r.suppress<'ordnance.thDrm'>({
      id: 'asl.cz.noHipTarget',
      query: 'ordnance.thDrm',
      target: 'sk2.th.hip-target',
      ref: 'ASLRB A12.11, C6.2',
      when: (sc, env) => {
        const enemy = otherSide(env.state, sc.side);
        return !!enemy && czShownAt(env, sc.target, enemy).length > 0;
      },
    });

    // A12.2: "a concealed vehicle's or Gun's Target Size DRM is revealed only after the To Hit DR and only if it turns a miss
    // into a hit or a hit into a miss"; A12.11: a 5/8" Dummy stack claims an Emplaced Gun "without Emplacement TEM". Against
    // a Location holding a "?" stack or a concealed or hidden Gun, both To Hit DRMs are secret contributions, so a shot at a
    // real Gun and at a Dummy read alike until one of them decides (a Small Target turning a hit into a miss then keeps the
    // "?": no hit, no Case A).
    r.contribute({
      id: 'asl.cz.thSecret',
      query: 'ordnance.thSecret',
      ref: 'ASLRB A12.2, A12.11',
      apply(v, { sc }, env) {
        if (v || !concealmentActive(env)) return v;
        const enemy = otherSide(env.state, sc.side);
        if (!enemy) return v;
        return czShownAt(env, sc.target, enemy).length > 0 || Object.values(env.state.pieces).some((p) => p.side === enemy && !!gun(env, p) && (isConcealed(p) || isHidden(p)) && locOf(env.state, p) === sc.target);
      },
    });

    // A12.13 with A12.121 EX: ordnance at a Location of Known and concealed enemy units: one To Hit DR, the concealed
    // units' number Case K's +2 lower (C6.2; never in a pillbox, B30.7). Judged on the "?" there, real or Dummy alike, so
    // the shot's report reads the same either way; only real concealed units can be hit.
    // A hidden unit there is a concealed target too (A12.3: "Hidden Status is considered the equal of concealment"), hit only
    // on Case K's number, but never told of: the shot reports Case K only where a "?" shows it (A12.13 EX: the owner "must
    // make these calculations mentally and reveal the unit if affected"). Where no enemy unit there is Known, the whole shot
    // already takes the +2 (`sk2.th.hip-target`, `sk4.th.concealed-target`), so no unit needs its own number.
    r.contribute({
      id: 'asl.cz.caseK',
      query: 'ordnance.caseK',
      ref: 'ASLRB A12.13, A12.121, A12.3, C6.2',
      apply(v, { sc, targets }, env) {
        if (!concealmentActive(env) || String(sc.target).endsWith(':pb')) return v;
        const enemy = otherSide(env.state, sc.side);
        if (!enemy || !knownEnemyAt(env, sc.target, sc.side).length) return v;
        const unseen = (u: PieceId, hidden: boolean) => !!env.state.pieces[u] && (hidden ? isHidden(env.state.pieces[u]!) : isConcealed(env.state.pieces[u]!)) && !isVisibleTo(env, env.state.pieces[u]!, sc.side);
        const hidden = targets.filter((u) => unseen(u, true));
        if (!czShownAt(env, sc.target, enemy).length) return hidden.length ? { present: v.present, units: [...v.units, ...hidden] } : v;
        return { present: true, units: [...targets.filter((u) => unseen(u, false)), ...hidden] };
      },
    });

    // Area Fire against a hidden unit (A12.3, A12.13, A7.23) is the concealment resolution's (`sk4/concealment.ts`): each
    // firer's FP halved once, with A12.13's EXCs (Residual FP, OBA, ordnance, Sniper, minefield attacks) and A9.4's MG beyond
    // 16 hexes counted as the same concealment. The Starter Kit's own halving of the column (SK4 6.4) is not applied again.
    r.contribute({ id: 'asl.hip.areaFire', query: 'hip.areaFire', ref: 'ASLRB A12.3, A12.13', apply: (v, _c, env) => v && !concealmentActive(env) });
    // The attack's report names its Area Fire targets on what every viewer may know (A12.13 EX): wherever the firer sees an
    // enemy "?" in the target Location it reads the same, a Dummy stack or real units beneath; a hidden unit is never named.
    r.contribute({
      id: 'asl.cz.areaShown',
      query: 'fire.areaShown',
      ref: 'ASLRB A12.13, A12.3',
      apply(v, { attack }, env) {
        if (!concealmentActive(env)) return v;
        const shown = v.filter((u) => !env.state.pieces[u] || !isHidden(env.state.pieces[u]!));
        const enemy = otherSide(env.state, attack.side);
        // A "?" in a pillbox is attacked at full FP (B30.7), and these never halve for concealment (A12.13 EXC).
        if (!enemy || attack.ordnance || attack.residual || attack.mine || isPillboxLoc(attack.target)) return shown;
        const cz = czShownAt(env, attack.target, enemy).map((p) => p.id);
        return cz.length ? [...new Set([...shown, ...cz])] : shown;
      },
    });

    // ---------------------------------------------------------------- the "?" Part 1 reaches at once (M1)
    // A12.4: "The presence of any concealed unit(s) in a Location does not itself prevent an enemy vehicle from entering that
    // Location", and A12.3 makes hidden units concealed ones: a vehicle entering hidden units' Location neither reveals them nor
    // is turned back; A12.41 (below) decides what they do.
    r.contribute({ id: 'asl.cz.vehicleEntry', query: 'hip.vehicleEntryReveals', ref: 'ASLRB A12.4, A12.41, A12.3', apply: (v, _c, env) => v && !concealmentActive(env) });
    // A12.41: a vehicle entering a "?" Location, or one where hidden units may be (not by Bypass or along a woods-road).
    // Along a woods-road: this step crosses a road hexside into a Woods-Road hex (a vehicle is then on the road, B13.31); the
    // move's `viaRoad` still tells of the step before.
    r.procedure<MoveEnterFn>(MOVE_ENTER, (next) => (ctx, ms, to, cost, woods, extra) => {
      if (concealmentActive(ctx) && ms.vehicle && !ms.bypass && !(isWoodsRoad(ctx, hexOfLoc(to)) && moveInternals.roadSideTo(ctx, ms, to))) {
        if (concealedVehicleDemand(ctx, ms, to) === 'gone') return moveInternals.reAskMover(ctx);
        vehicleEntersCz(ctx, ms, to);
      }
      return next?.(ctx, moveState(ctx) ?? ms, to, cost, woods, extra);
    });
    // A12.151 (Infantry ending its MPh in Bypass: every "?" there lost), A12.42 (a vehicle: the PAATC), A12.15 (into the
    // obstacle from Bypass: Detection, forced back into the Bypass; Q&A [K33] to A12.15).
    r.procedure<BypassCzFn>(BYPASS_CZ, (next) => (ctx, ms, hex, mode) => {
      if (!concealmentActive(ctx)) return next?.(ctx, ms, hex, mode) ?? false;
      const loc = hex as LocId;
      const enemy = otherSide(ctx.state, ctx.state.attacker)!;
      if (ms.vehicle) {
        if (mode === 'end' || !(ms.viaRoad && isWoodsRoad(ctx, hex))) vehicleEntersCz(ctx, ms, loc);
        return next?.(ctx, ms, hex, mode) ?? false;
      }
      if (mode === 'enter') {
        const r = detectAt(ctx, ms, loc);
        if (r !== 'on') return true;
        return next?.(ctx, ms, hex, mode) ?? false;
      }
      const real = realConcealedAt(ctx, loc, enemy);
      if (real.length) dropConcealment(ctx, real.map((p) => p.id), 'bypass');
      if (czAt(ctx, loc, enemy).length) removeDummyStack(ctx, loc, enemy, 'bypass');
      return next?.(ctx, ms, hex, mode) ?? false;
    });
    // A10.533: a router entering a "?" Location is repulsed by a unit made Known; the RtPh forfeit (the Interdict window).
    r.procedure<RoutEnterFn>(ROUT_ENTER, (next) => (ctx, unit, hex) => {
      if (concealmentActive(ctx) && routEntersCz(ctx, unit, hex)) return false;
      return next?.(ctx, unit, hex) ?? true;
    });
    r.procedure<RoutStartSideFn>(ROUT_START_SIDE, (next) => (ctx, side) => {
      // After the side's Voluntary Break step (A10.41), so the units broken there are routers too: that step, when it opens,
      // comes back here as it ends.
      if (concealmentActive(ctx) && !volBreakStepPending(ctx, side)) interdictWindow(ctx, side);
      next?.(ctx, side);
    });
    // Q&A [K33] to A10.5 & A12.3: a concealed or hidden unit may become Known after a router has declared its rout done.
    r.procedure<RoutEndingFn>(ROUT_ENDING, (next) => (ctx, unit) => {
      const made = concealmentActive(ctx) && routEndWindow(ctx, unit);
      return next?.(ctx, unit) || made;
    });
    // A10.41 with A12.1 footnote 18: the Voluntary Break step opens wherever a "?" stack stands where a unit could break
    // (an enemy ADJACENT, or a Known armed one in LOS and Normal Range; not in Melee or a Blaze), real or Dummy alike, so
    // the step's existence never tells that a unit is under the "?".
    // A hidden unit may break voluntarily too (beneath a "?" first: A12.31; Q&A [K33] to A12.14 & A12.3), so the step also
    // opens wherever the card lets the side hide a unit and a unit there could break (public: the card and the map).
    // A10.41's ADJACENT clause as the breaking side sees it: every enemy "?" stack ADJACENT, real or Dummy (A12.1 footnote 18).
    r.contribute({
      id: 'asl.cz.volBreakCz',
      query: 'rout.volBreakCz',
      ref: 'ASLRB A10.41, A12.1',
      apply(v, { unit }, env) {
        const p = env.state.pieces[unit];
        const loc = p && p.loc.kind === 'hex' ? locKey(p.loc) : null;
        if (!concealmentActive(env) || !p || !loc) return v;
        const enemy = otherSide(env.state, p.side);
        const locs = czLocs(env, enemy).filter((l) => l !== loc && czShownAt(env, l, enemy).length > 0 && adjacent(env, loc, l));
        return [...v, ...locs.map((l) => czShownAt(env, l, enemy)[0]!.id)];
      },
    });
    // Declared beside Dummy stacks alone, a Voluntary Break is refused and they are revealed and removed (A10.41, A12.11).
    r.on<VolBreakRefusedEvent>({
      id: 'asl.cz.volBreakRefused',
      event: VOL_BREAK_REFUSED_EVENT,
      handler(ctx, ev) {
        for (const loc of ev.payload.locs) if (isDummyStack(ctx, loc, ev.payload.side)) removeDummyStack(ctx, loc, ev.payload.side, 'volBreak');
      },
    });
    r.contribute({
      id: 'asl.cz.volBreakOpens',
      query: 'rout.volBreakOpens',
      ref: 'ASLRB A10.41, A12.1',
      apply: (v, { side }, env) =>
        v || (concealmentActive(env) && (czLocs(env, side).some((loc) => czShownAt(env, loc, side).length > 0 && !inMelee(env, loc) && !blazeAt(env, loc) && !!volBreakEnabler(env, czShownAt(env, loc, side)[0]!)) || hiddenMayBreak(env, side))),
    });
    // B9.324: a claim of WA over a hexside a "?" stack may hold it over. The claimant proves a non-Dummy unit (shown, if all
    // are concealed); then the "?" side shows a non-Dummy unit or forfeits WA: the WA window, opened whenever a "?" stack is
    // across the hexside (public), whether it holds WA or not.
    r.procedure<WaContestFn>(WA_CONTEST, (next) => (ctx, p) => {
      if (!concealmentActive(ctx) || p.loc.kind !== 'hex') return next?.(ctx, p) ?? true;
      const across = waUnseenAcross(ctx, p);
      if (!across.length) return true;
      const enemy = across[0]!.side;
      const ploc = locKey(p.loc);
      if (isCz(p) || isConcealed(p)) {
        const real = realConcealedAt(ctx, ploc, p.side);
        const holders = across.filter((e) => hasWa(ctx, e));
        if (!real.length) {
          // A Dummy stack cannot prove a non-Dummy unit: its claim stands only if no "?" across holds WA.
          if (holders.length) return false;
          return true;
        }
        ctx.emit('asl.cz.shown', { loc: ploc, side: p.side, def: real[0]!.defId, reason: 'wa' });
      }
      const locs = [...new Set(across.map((e) => locKey(e.loc as never)))];
      const choice = askCzWindow(ctx, enemy, { window: 'wa', loc: locs[0], stacks: locs, fallback: { yes: true } });
      let stands = true;
      for (const loc of locs) {
        const here = across.filter((e) => locKey(e.loc as never) === loc && hasWa(ctx, e));
        if (!here.length) continue;
        const real = realConcealedAt(ctx, loc, enemy);
        if (choice.yes && real.length) {
          ctx.emit('asl.cz.shown', { loc, side: enemy, def: real[0]!.defId, reason: 'wa' });
          stands = false;
        } else for (const e of here) forfeitWa(ctx, e, 'a claim across the hexside (ASLRB B9.324)');
      }
      return stands;
    });
    r.event<{ unit: PieceId; loc: LocId }>({ type: 'asl.cz.repulsed', apply() {} });
    r.event<{ loc: LocId; side: SideId; vehicle: PieceId; passed: boolean }>({ type: 'asl.cz.paatc', apply() {} });
    // A11.19: CC vs a concealed unit is halved; Dummies go before designation; hidden units beneath a "?"; the Strength
    // Factor shown (so the counter is drawn in the CC Location, still concealed); "?" lost only by attacking or CR.
    r.contribute({
      id: 'asl.cz.ccHalf',
      query: 'cc.attackFp',
      layer: 250,
      ref: 'ASLRB A11.19, A12.13',
      apply: (v, { targets }, env) => (concealmentActive(env) && (targets ?? []).some((t) => env.state.pieces[t] && isConcealed(env.state.pieces[t]!)) ? v / 2 : v),
    });
    r.contribute({
      id: 'asl.cz.ccShown',
      query: 'piece.visibleTo',
      layer: 950,
      apply(v, { piece, viewer }, env) {
        const p = env.state.pieces[piece];
        if (v || !p || viewer === p.side || !isConcealed(p) || isHidden(p) || !isCzUnit(env, p) || !concealmentActive(env)) return v;
        return inCcLocation(env, p);
      },
    });
    r.procedure<CcFn>(CCP.startLocation, (next) => (ctx) => {
      const st = ccStateOf(ctx);
      if (concealmentActive(ctx) && st?.hex) ccStart(ctx, st.hex as LocId);
      next?.(ctx);
    });
    r.procedure<CcRunFn>(CCP.runAttacks, (next) => (ctx, items, then) => {
      const st = ccStateOf(ctx);
      next?.(ctx, items, then);
      if (!concealmentActive(ctx) || !st?.hex) return;
      for (const it of items) {
        const enemyLeft = Object.values(ctx.state.pieces).some((e) => e.side !== it.side && e.loc.kind === 'hex' && locKey(e.loc) === st.hex && isInfantry(ctx, e));
        // EXC: a successful Ambush, one that eliminated or captured every enemy unit there (A11.19, A12.121 Case A).
        if (st.ambusher === it.side && !enemyLeft) continue;
        dropConcealment(ctx, it.at.attackers.filter((u) => ctx.state.pieces[u]), 'cc');
      }
    });
    // CC Reaction Fire (D7.21, Street Fighting D7.211) is an activity of the unit (A12.141): a hidden one is first placed beneath
    // a "?" (A12.31, A12.32; Q&A [K33] to A12.14 & A12.3), then it loses the "?" in the LOS of a Good Order enemy ground unit
    // within 16 hexes, the vehicle it attacks among them. Its PAATC is no activity (A12.141 EXC): a unit that fails it and
    // does not attack keeps its status.
    // Declared, the attempt is made in the open: a hidden unit comes out beneath a "?" before its PAATC is rolled.
    r.on<{ unit: PieceId; reason: string }>({
      id: 'asl.cz.ccReactionPaatc',
      event: 'sk3.paatc',
      handler(ctx, ev) {
        if (ev.payload.reason !== 'reactionFire' || !concealmentActive(ctx)) return;
        hiddenActs(ctx, ev.payload.unit, 'ccReaction', 'stay');
      },
    });
    r.on<{ attackers: PieceId[]; reaction: boolean }>({
      id: 'asl.cz.ccReaction',
      event: 'sk3.cc.vsVehicle',
      handler(ctx, ev) {
        if (!ev.payload.reaction || !concealmentActive(ctx)) return;
        const units = ev.payload.attackers.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex');
        if (units.length) dropConcealment(ctx, units, 'ccReaction', [...new Set(units.map((u) => hexOf(ctx.state, ctx.state.pieces[u]!)!))]);
      },
    });
    r.procedure<CasualtyFn>(MP.casualtyReduce, (next) => (ctx, unit, reason) => {
      const out = next?.(ctx, unit, reason) ?? 'eliminated';
      // A12.14: Reduction costs the "?" regardless of LOS (the HS left in its place); a hidden unit Reduced other than by an
      // attack (which reveals it first) is placed beneath a "?" for it (A12.3, `asl.hipFull`).
      const p = ctx.state.pieces[unit];
      if (concealmentActive(ctx) && out === 'reduced' && p && (isConcealed(p) || isHidden(p))) dropConcealment(ctx, [unit], 'reduced');
      return out;
    });

    // A12.121 Case G: an Emplaced Gun firing loses its "?" by the colored dr: 5 or more within 16 hexes of the nearest Good
    // Order enemy ground unit with a LOS to it, a 6 at 17 or more; "or fires its Gun at a range of zero" at any range in such
    // a LOS (its IFE is the IFT attack's, `sk4/concealment.ts`); out of every such LOS it keeps it (its director, if any, by
    // the activity rule as for any fire).
    r.procedure<CaseGFn>(CZ_CASE_G, () => (ctx, units, dr, range) => {
      const [crew, ...directors] = units;
      const p = crew ? ctx.state.pieces[crew] : undefined;
      if (p && p.loc.kind === 'hex') {
        const w = goodOrderWatchers(ctx, locKey(p.loc), p.side);
        const near = w[0]?.range;
        if (near !== undefined && range === 0) dropConcealment(ctx, [crew!], 'range0');
        else if (near !== undefined && (near <= NEAR ? dr[1] >= 5 : dr[1] === 6)) dropConcealment(ctx, [crew!], 'fire');
      }
      if (directors.length) dropConcealment(ctx, directors, 'fire', [...new Set(directors.map((u) => locKey(ctx.state.pieces[u]!.loc as never)))]);
    });

    // A12.11: before mine attacks on a stack topped by a "?", the minefield's owner has a non-Dummy unit shown (the demand
    // costs him nothing, so it is always made); a Dummy stack cannot and is removed, as is a Dummy stack entering its own
    // side's minefield (Q&A [An97] to A12.11 & B28.41).
    r.procedure<MoveEnteredFn>(MOVE_ENTERED, (next) => (ctx, ms) => {
      const c = concealmentActive(ctx) && ms.hex && !ms.vehicle && !ms.level && !ms.sub ? minefieldAt(ctx, hexOfLoc(ms.hex)) : undefined;
      const cz = czMoving(ctx, ms);
      if (c && cz.length && !c.mines?.dummy) {
        const real = ms.units.map((u) => ctx.state.pieces[u]).filter((p): p is Piece => !!p && isInfantry(ctx, p)).sort(byId);
        if (!real.length) {
          removeCz(ctx, cz, 'mines');
          ctx.emit('asl.cz.dummyRemoved', { loc: ms.hex, side: ctx.state.attacker, reason: 'mines' });
          moveInternals.pruneMovers(ctx);
          const left = moveState(ctx);
          if (!left) {
            moveInternals.reAskMover(ctx);
            return;
          }
          return next?.(ctx, left);
        }
        if (c.side !== ctx.state.attacker) ctx.emit('asl.cz.shown', { loc: ms.hex, side: ctx.state.attacker, def: real[0]!.defId, reason: 'mines' });
      }
      next?.(ctx, moveState(ctx) ?? ms);
    });

    // ---------------------------------------------------------------- what the other side learns of a "?" move (A12.16)
    // "Players should simply not ask for verification of MF/MP expended by concealed moving units": a view of another
    // side's moving stack with a "?" or a concealed unit holds the MF spent, never the allowance (the MF left).
    r.redact({
      id: 'asl.cz.moveRedact',
      ext: 'sk1.move',
      redactExt(slice, viewer, env) {
        const ms = slice as MoveState | undefined;
        if (!ms || !concealmentActive(env) || viewer === env.state.attacker) return slice;
        const hid = ms.units.some((u) => {
          const p = env.state.pieces[u];
          return !!p && (isCz(p) || (isConcealed(p) && isCzUnit(env, p)));
        });
        // The vehicle type a 5/8" Dummy stack moves as is its owner's claim (A12.11).
        const { czAs: _as, ...rest } = ms;
        void _as;
        return hid ? { ...rest, allowance: {} } : slice;
      },
    });

    // ---------------------------------------------------------------- A12.141 activities, and A12.11 a dropped SW
    const activity = (ctx: Ctx, units: (PieceId | undefined | null)[], reason: string) => {
      if (!concealmentActive(ctx)) return;
      const ids = units.filter((u): u is PieceId => !!u && !!ctx.state.pieces[u] && ctx.state.pieces[u]!.loc.kind === 'hex');
      if (!ids.length) return;
      dropConcealment(ctx, ids, reason, [...new Set(ids.map((u) => locKey(ctx.state.pieces[u]!.loc as never)))]);
    };
    // Taking a LLTC/LLMC; a Task Check other than a PAATC (Q&A [An97] to A12.14); entrenching; kindling; a PF check;
    // Clearance (Q&A [An97] to A12.141: the attempt). Each in a Good Order enemy's LOS within 16 hexes (A12.141, Case C).
    r.on<{ unit: PieceId; kind: string; reason?: string }>({
      id: 'asl.cz.check',
      event: 'sk1.check',
      handler(ctx, ev) {
        const { unit, kind, reason = '' } = ev.payload;
        if (/LL[MT]C/.test(reason)) activity(ctx, [unit], 'lltc');
        else if ((kind === 'TC' || kind === 'NTC') && !/PAATC|Set DC/.test(reason)) activity(ctx, [unit], 'tc');
      },
    });
    r.on<{ unit: PieceId; director?: PieceId }>({ id: 'asl.cz.entrench', event: 'asl.entrench.attempt', handler: (ctx, ev) => activity(ctx, [ev.payload.unit, ev.payload.director], 'entrench') });
    r.on<{ unit: PieceId; director?: PieceId }>({ id: 'asl.cz.kindle', event: 'asl.fire.kindle', handler: (ctx, ev) => activity(ctx, [ev.payload.unit, ev.payload.director], 'kindle') });
    r.on<{ unit: PieceId }>({ id: 'asl.cz.pf', event: 'sk3.pf.check', handler: (ctx, ev) => activity(ctx, [ev.payload.unit], 'pf') });
    // A MOL Check (Concealment Table Case C: "PF/MOL/ATMM Check").
    r.on<{ unit: PieceId }>({ id: 'asl.cz.mol', event: 'asl.mol.check', handler: (ctx, ev) => activity(ctx, [ev.payload.unit], 'mol') });
    // Throwing a DC (Case C; Q&A [K33-d] to A23.3 & A23.6), before its DR: lost even if it malfunctions.
    r.on<{ thrower: PieceId }>({ id: 'asl.cz.dcThrow', event: 'asl.dc.throw', handler: (ctx, ev) => activity(ctx, [ev.payload.thrower], 'dcThrow') });
    // Setting a DC, by the setter and the leader assisting it (Case C, at the declaration; its all-MF expenditure is Non-Assault
    // Movement, Case A, answered on the DEFENDER's First Fire as any expenditure). Its detonation NTC is exempt (Case C EXC).
    r.on<{ setter: PieceId; leader?: PieceId }>({ id: 'asl.cz.dcSet', event: 'asl.dc.set', handler: (ctx, ev) => activity(ctx, [ev.payload.setter, ev.payload.leader], 'dcSet') });
    r.on<{ units: PieceId[]; director?: PieceId }>({ id: 'asl.cz.clearance', event: 'asl.clearance.dr', handler: (ctx, ev) => activity(ctx, [...(ev.payload.units ?? []), ev.payload.director], 'clearance') });
    // A12.11: "an unpossessed SW ... cannot gain/retain a '?'".
    r.on<{ id: PieceId; loc: { kind: string } }>({
      id: 'asl.cz.swDropped',
      event: 'piece.moved',
      handler(ctx, ev) {
        const w = ctx.state.pieces[ev.payload.id];
        if (!w || ev.payload.loc.kind !== 'hex' || !isConcealed(w) || isCzUnit(ctx, w) || isCz(w) || !concealmentActive(ctx)) return;
        setTags(ctx, w.id, { [T4.concealed]: null });
      },
    });

    // ---------------------------------------------------------------- the vehicle row (A12.2, A12.121)
    // Case B: "expends any vehicular MP" (a start, a stop, a Delay, a VCA change), at any range in a Good Order LOS; Case D:
    // a TCA change (C3.2: a vehicle's CA is its MA's), within 16 hexes. A hex entered is the move's own (`sk4.concealment`).
    r.on<{ vehicle: PieceId; kind: string; mp: number }>({
      id: 'asl.cz.vehicleMove',
      event: 'sk3.vehicle.move',
      handler(ctx, ev) {
        if (ctx.state.phase === 'setup') return;
        const { vehicle, kind, mp } = ev.payload;
        // A 5/8" Dummy stack moving as a vehicle: any MP it spends in a Good Order LOS, at any range (A12.11, A12.2).
        if (isCz(ctx.state.pieces[vehicle])) return void (mp > 0 && kind !== 'end' && kind !== 'motion' && dummyVehicleSpent(ctx));
        if (kind === 'turret') activity(ctx, [vehicle], 'ca');
        else if (mp > 0 && kind !== 'end' && kind !== 'motion') activity(ctx, [vehicle], 'moved');
      },
    });
    // A vehicle in Motion turning in the DFPh (it is in Motion already: Case B); its turret, Case D.
    r.on<{ vehicle: PieceId }>({ id: 'asl.cz.motionTurn', event: 'sk3.vehicle.motionTurn', handler: (ctx, ev) => activity(ctx, [ev.payload.vehicle], 'ca') });
    // "Only successfully firing a Smoke Dispenser—not just an attempt to do so—causes loss of that AFV's '?'" (A12.2; Case B).
    r.on<{ vehicle: PieceId; placed: boolean }>({ id: 'asl.cz.smokeDispenser', event: 'sk3.vehicle.smoke', handler: (ctx, ev) => ev.payload.placed && activity(ctx, [ev.payload.vehicle], 'smokeDispenser') });
    // Case A "is a vehicle hit by ordnance": a hit on any To Hit Table, the Target Type whatever it is (Q&A [K33] to A12.2), in
    // a Good Order LOS at any range. A concealed unit missed by Case K's number (A12.13) was not hit.
    r.on<{ outcome?: string; targets?: PieceId[]; targetUnit?: PieceId; caseK?: { hit: boolean } }>({
      id: 'asl.cz.vehicleHit',
      event: 'sk2.ordnance.shot',
      handler(ctx, ev) {
        const { outcome, targets = [], targetUnit, caseK } = ev.payload;
        if (outcome !== 'hit' && outcome !== 'ch') return;
        const hit = [...new Set([...targets, ...(targetUnit ? [targetUnit] : [])])].filter((u) => {
          const p = ctx.state.pieces[u];
          return !!p && isVehicle(ctx, p) && isConcealed(p) && !(caseK && !caseK.hit);
        });
        if (hit.length) activity(ctx, hit, 'vehicleHit');
      },
    });
    // "... or by an A-T Mine attack Immobilization result or better" (A12.2; Case A); an A-P Mine attack never (B28.411).
    r.on<{ vehicle: PieceId; kind: string; effect: string }>({
      id: 'asl.cz.atMine',
      event: 'asl.mines.vehicle',
      handler: (ctx, ev) => ev.payload.kind === 'at' && ev.payload.effect !== 'none' && activity(ctx, [ev.payload.vehicle], 'immobilized'),
    });
    // A wreck has no crew: it cannot hold a "?" (A12.1).
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.cz.wreck',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T3.wreck] !== true) return;
        const p = ctx.state.pieces[ev.payload.id];
        if (p && isConcealed(p) && concealmentActive(ctx)) dropConcealment(ctx, [p.id], 'wreck');
      },
    });
    // Pushing a Gun (C10.3) is Non-Assault Movement: the crew and helpers spend their MF where the Gun goes (or where they
    // stand, when the attempt fails), and the Table judges that Location (A12.14 EX). A Gun being pushed is no longer Emplaced
    // (C11.2): its crew is the vehicle/unemplaced Gun row, whose Case A ("uses Non-Assault Movement") applies at 17 or more
    // hexes too; a helper is Infantry, within 16 hexes.
    r.on<{ gun: PieceId; units: PieceId[]; from: HexId; to: HexId; outcome: string }>({
      id: 'asl.cz.manhandle',
      event: 'sk2.gun.manhandle',
      handler(ctx, ev) {
        if (!concealmentActive(ctx)) return;
        const at = [ev.payload.outcome === 'failed' ? ev.payload.from : ev.payload.to];
        const g = ctx.state.pieces[ev.payload.gun];
        const crew = g && g.loc.kind === 'held' ? g.loc.by : null;
        const helpers = ev.payload.units.filter((u) => ctx.state.pieces[u] && u !== crew);
        if (crew && ctx.state.pieces[crew]) dropConcealment(ctx, [crew], 'pushed', at);
        if (helpers.length) dropConcealment(ctx, helpers, 'moved', at);
      },
    });
    // The standing causes (A12.2): out of Concealment Terrain in a Good Order LOS (Case H), or a vehicle in Motion in one
    // (Case B "is in Motion"), at any range, whenever a piece moves or a tag changes, and at each phase start.
    for (const event of ['piece.moved', 'piece.tagged', 'turn.phaseStarted']) r.on({ id: `asl.cz.vehicleRow.${event}`, event, handler: (ctx) => vehicleRowSweep(ctx) });
    // A concealed or hidden watcher's choice to force them out (A12.14 with A12.34, A12.2), at the start of each RPh: the
    // ATTACKER's watchers first, then the DEFENDER's.
    r.on<{ phase: string }>({
      id: 'asl.cz.forceOut',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase === 'RPh') forceOutCheck(ctx, true);
      },
    });
    // ... and as soon as a pair newly holds: after each step of a moving stack, an advance or a rout (a piece moved with no
    // move under way), a "?" gained (created over a stack, or put on a unit).
    r.on<{ state: MoveState | null }>({ id: 'asl.cz.forceOut.step', event: 'sk1.move.state', handler: (ctx, ev) => ev.payload.state && forceOutCheck(ctx, false) });
    r.on({ id: 'asl.cz.forceOut.moved', event: 'piece.moved', handler: (ctx) => !moveState(ctx) && forceOutCheck(ctx, false) });
    r.on<{ piece: Piece }>({ id: 'asl.cz.forceOut.created', event: 'piece.created', handler: (ctx, ev) => isCz(ev.payload.piece) && ev.payload.piece.loc.kind === 'hex' && forceOutCheck(ctx, false) });
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({ id: 'asl.cz.forceOut.tagged', event: 'piece.tagged', handler: (ctx, ev) => ev.payload.tags[T4.concealed] === true && forceOutCheck(ctx, false) });
    // A concealed vehicle moving takes its stack's "?" with it when nothing else concealed stays behind (A12.11): on into
    // the Location it enters, where joining another concealed stack of its side takes its top "?" off ("must remove the top
    // '?' counter from all but the original concealed ... stack"). Leaving concealed units behind, it gets "its own newly
    // created '?'" there (`settle`).
    r.replace<{ id: PieceId; loc: Piece['loc'] }>({
      id: 'asl.cz.vehicleCarry',
      event: 'piece.moved',
      when(env, ev) {
        const p = env.state.pieces[ev.payload.id];
        if (env.state.phase === 'setup' || !p || ev.payload.loc.kind !== 'hex' || !concealmentActive(env)) return false;
        // A 5/8" Dummy stack moving as a vehicle (A12.11): its other "?" go with the one that moves, from the map or onto it.
        if (isCz(p)) return movingDummyVehicle(env)?.id === p.id && (p.loc.kind === 'hex' || !!offKey(p));
        return p.loc.kind === 'hex' && isVehicle(env, p) && isConcealed(p) && !isHidden(p);
      },
      replace(env, ev) {
        const p = env.state.pieces[ev.payload.id]!;
        const from = p.loc.kind === 'hex' ? locKey(p.loc as never) : offKey(p)!;
        const to = locKey(ev.payload.loc as never);
        const cz = (p.loc.kind === 'hex' ? czAt(env, from, p.side) : czOffboard(env, (p.loc as { hex: HexId }).hex, p.side)).filter((q) => q.id !== p.id);
        if (from === to || !cz.length || (p.loc.kind === 'hex' && realConcealedAt(env, from, p.side).some((q) => q.id !== p.id))) return [ev];
        const joins = czAt(env, to, p.side).length > 0 || realConcealedAt(env, to, p.side).length > 0;
        // Joining another concealed stack, the arriving stack loses its top "?" (A12.11): for a Dummy stack one of those
        // carried, the one that moves staying the move's.
        const carried = joins ? cz.slice(1) : cz;
        return [
          ev,
          ...(joins ? [{ type: 'piece.eliminated', payload: { id: cz[0]!.id, reason: 'combined' } }] : []),
          ...carried.map((q) => ({ type: 'piece.moved', payload: { id: q.id, loc: ev.payload.loc } })),
        ];
      },
    });

    // ---------------------------------------------------------------- the arithmetic after a loss or a gain
    r.on<{ units: PieceId[]; hex: string; side: SideId; reason: string }>({
      id: 'asl.cz.lost',
      event: 'sk4.concealment.lost',
      handler(ctx, ev) {
        const locs = new Set(ev.payload.units.map((u) => ctx.state.pieces[u]).filter((p): p is Piece => !!p && p.loc.kind === 'hex').map((p) => locKey(p.loc as never)));
        for (const loc of locs) {
          // The last real unit losing its "?" takes one "?" with it; any left are a Dummy stack (A12.11).
          if (realConcealedAt(ctx, loc, ev.payload.side).length === 0) {
            const cz = czAt(ctx, loc, ev.payload.side);
            if (cz.length) removeCz(ctx, [cz[0]!.id], 'lost');
          }
          settle(ctx, loc, ev.payload.side);
        }
      },
    });
    r.on<{ units: PieceId[]; hex: string; side: SideId; reason: string }>({
      id: 'asl.cz.gained',
      event: 'sk4.concealment.gained',
      handler(ctx, ev) {
        const locs = new Set(ev.payload.units.map((u) => ctx.state.pieces[u]).filter((p): p is Piece => !!p && p.loc.kind === 'hex').map((p) => locKey(p.loc as never)));
        for (const loc of locs) settle(ctx, loc, ev.payload.side);
      },
    });
    // A concealed unit eliminated or leaving the map: its stack made whole.
    r.on<{ id: PieceId }>({
      id: 'asl.cz.gone',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        // A "?" taken off by a rule is part of a removal that settles its own stack (a Dummy stack removed whole, the
        // Dummies of a Search or Mopping Up): no "lone" removal in the middle of it.
        if (isCz(ctx.state.pieces[ev.payload.id])) return;
        for (const side of ctx.state.sides) {
          const locs = new Set(czLocs(ctx, side));
          for (const loc of locs) if (realConcealedAt(ctx, loc, side).length === 0 && czAt(ctx, loc, side).length === 1) settle(ctx, loc, side);
        }
      },
    });
    // A hidden unit placed beneath a "?" as its HIP comes off (a Gun's crew revealed by its shot, A12.34; A12.32): once the
    // hidden tag is gone its stack gets its "?" (A12.11).
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.cz.hipOff',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T2.hip] !== null || !concealmentActive(ctx)) return;
        const p = ctx.state.pieces[ev.payload.id];
        if (p && p.loc.kind === 'hex' && isConcealed(p) && isCzUnit(ctx, p)) settle(ctx, locKey(p.loc), p.side);
      },
    });
    // An advance or a rout moves a concealed unit alone: the Locations it left and reached are made whole.
    r.on<{ id: PieceId; loc: { kind: string } }>({
      id: 'asl.cz.moved',
      event: 'piece.moved',
      handler(ctx, ev) {
        if (moveState(ctx) || ctx.state.phase === 'setup') return;
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !isInfantry(ctx, p)) return;
        for (const loc of czLocs(ctx, p.side)) settle(ctx, loc, p.side);
        if (p.loc.kind === 'hex') settle(ctx, locKey(p.loc), p.side);
      },
    });

    // ---------------------------------------------------------------- moving "?" (A12.11)
    r.contribute({ id: 'asl.cz.movable', query: 'move.movable', apply: (v, { piece }, env) => v || isCz(env.state.pieces[piece]) });
    // A "?" moves with its stack; a Dummy stack moves "as if it contains a real unit" (4 MF, 6 claiming a leader).
    r.contribute({
      id: 'asl.cz.mf',
      query: 'unit.mf',
      layer: 900,
      apply(v, { unit, stack, doubleTime, czLeader }, env) {
        if (!isCz(env.state.pieces[unit])) return v;
        const others = stack.filter((u) => !isCz(env.state.pieces[u]));
        if (others.length) return Math.max(...others.map((u) => env.query('unit.mf', { unit: u, stack, doubleTime }, 0)));
        // A Dummy stack may claim the leader bonus and Double Time a real stack could have (A12.11, A4.5).
        return 4 + (czLeader ? 2 : 0) + (doubleTime ? 2 : 0);
      },
    });
    r.contribute({
      id: 'asl.cz.cannotStart',
      query: 'move.cannotStart',
      layer: 1,
      apply(v, { units }, env) {
        if (v) return v;
        const cz = units.map((u) => env.state.pieces[u]!).filter(isCz);
        const first = env.state.pieces[units[0]!];
        // A 5/8" Dummy stack moves as the vehicle it claims (A12.11; Q&A [K33] to A9.8 & A12.11), never with Infantry MF; one
        // claiming an Emplaced Gun does not move at all.
        if (cz.some(isCz5) && units.every((u) => isCz(env.state.pieces[u]))) {
          return cz.some((q) => q.tags[CZ_CLAIM] === 'gun') ? 'A 5/8" Dummy stack claiming an Emplaced Gun does not move (A12.11)' : 'A 5/8" Dummy stack moves as the vehicle it claims: "Moves as …" (A12.11)';
        }
        // Waiting offboard to enter (A12.11): the whole group's "?" go with it, or a Dummy stack of two or more alone.
        const off = first ? offKey(first) : null;
        if (off && first?.loc.kind === 'offboard' && cz.length) {
          const leftCz = czOffboard(env, first.loc.hex!, first.side).filter((p) => !units.includes(p.id));
          const realHere = Object.values(env.state.pieces).filter((q) => q.side === first.side && offKey(q) === off && !isCz(q) && isInfantry(env, q));
          const leftReal = realHere.filter((q) => !units.includes(q.id));
          if (leftCz.length === 1 && !leftReal.length) return 'That would leave a lone "?" (A12.11, A12.1 footnote 18)';
          if (!units.some((u) => !isCz(env.state.pieces[u])) && cz.length < 2) return 'A single "?" may not move alone (A12.1 footnote 18)';
          return v;
        }
        if (!first || first.loc.kind !== 'hex') return cz.length ? 'A "?" moves only on the map' : v;
        const loc = locKey(first.loc);
        const side = first.side;
        const movingReal = units.map((u) => env.state.pieces[u]!).filter((p) => isConcealed(p) && isInfantry(env, p));
        // Units moved without naming any "?" take their stack's "?" with them (or a new one when part of it stays):
        // only a choice of "?" can leave a lone one.
        if (!cz.length) return v;
        const leftReal = realConcealedAt(env, loc, side).filter((p) => !units.includes(p.id));
        const leftCz = czAt(env, loc, side).filter((p) => !units.includes(p.id));
        const split = leftReal.length + leftCz.length > 0;
        if (!split) return v;
        // The part left behind keeps a "?" over its concealed units, and is not a lone "?" (A12.11; footnote 18).
        if (leftReal.length && leftCz.length === 0) return 'The concealed units left behind keep their "?": leave at least one "?" with them (A12.11)';
        if (!leftReal.length && leftCz.length === 1) return 'That would leave a lone "?" (A12.11, A12.1 footnote 18)';
        return v;
      },
    });
    // The start list: each concealed stack whole, and a Dummy stack on its own.
    r.contribute({
      id: 'asl.cz.startList',
      query: 'move.startList',
      apply(v, _c, env) {
        if (env.state.phase !== 'MPh') return v;
        const out = [...v];
        const side = env.state.attacker;
        // Offboard: the entering group with its Dummies, and the Dummies alone (A12.11).
        const offs = [...new Set(Object.values(env.state.pieces).filter((p) => isCz(p) && p.side === side && !p.tags['moved']).map(offKey).filter((k): k is string => !!k))].sort();
        for (const off of offs) {
          const cz = Object.values(env.state.pieces).filter((p) => isCz(p) && p.side === side && offKey(p) === off).map((p) => p.id).sort();
          const units = Object.values(env.state.pieces).filter((p) => p.side === side && offKey(p) === off && !isCz(p) && isInfantry(env, p) && !p.tags['moved']).map((p) => p.id).sort();
          for (const set of units.length ? [[...units, ...cz], cz] : [cz]) if (!env.query('move.cannotStart', { units: set, doubleTime: false, assault: false }, null)) out.push({ type: 'move.start', units: set });
        }
        for (const loc of czLocs(env, side)) {
          const cz = czAt(env, loc, side).map((p) => p.id);
          if (cz.some((id) => env.state.pieces[id]!.tags['moved'])) continue;
          const units = Object.values(env.state.pieces)
            .filter((p) => p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc && isInfantry(env, p) && isConcealed(p))
            .map((p) => p.id);
          for (const set of [units.length ? [...units, ...cz] : cz]) {
            if (!env.query('move.cannotStart', { units: set, doubleTime: false, assault: false }, null)) out.push({ type: 'move.start', units: set });
            if (!env.query('move.cannotStart', { units: set, doubleTime: false, assault: true }, null)) out.push({ type: 'move.start', units: set, assault: true });
          }
        }
        return out;
      },
    });
    // A split: the concealed part that moves off gets its own newly created "?" on top (A12.11).
    r.on<{ state: MoveState | null }>({
      id: 'asl.cz.split',
      event: 'sk1.move.state',
      handler(ctx, ev) {
        if (!concealmentActive(ctx)) return;
        czMoveState(ctx, ev.payload.state);
        // Every stack the move has touched made whole (a "?" left alone on the way, A12.11).
        for (const loc of czLocs(ctx, ctx.state.attacker)) settle(ctx, loc, ctx.state.attacker);
      },
    });
    function czMoveState(ctx: Ctx, ms: MoveState | null) {
      {
        // A vehicle's "?" (and a 5/8" Dummy stack moving as one) go with it by `asl.cz.vehicleCarry`.
        if (!ms || ms.vehicle) return;
        // A real stack's "?" stays with its units: when every concealed unit of the stack has dropped out of the move (a
        // Pin, no MF left), its "?" stays with them where they stopped; only a Dummy stack moves on its own.
        const czNow = czMoving(ctx, ms);
        if (czNow.length && ms.hex) {
          const realNow = ms.units.some((u) => isInfantry(ctx, pieceOf(ctx, u)));
          const wasReal = (ms.started ?? []).some((u) => ctx.state.pieces[u] && isInfantry(ctx, pieceOf(ctx, u)));
          if (!realNow && wasReal) {
            const units = ms.units.filter((u) => !czNow.includes(u));
            ctx.emit('sk1.move.state', { state: units.length ? { ...ms, units } : null });
            for (const id of czNow) setTags(ctx, id, { moved: true });
            settle(ctx, ms.hex, ctx.state.attacker);
            return;
          }
        }
        // Concealed units that go on with no "?" (theirs left behind with units stopping on the way) are a new stack:
        // it gets its own newly created "?" (A12.11).
        if (ms.hex && (ms.hexesEntered > 0 || (ms as { czSplit?: true }).czSplit) && !czNow.length) {
          const realMoving = ms.units.filter((u) => isConcealed(pieceOf(ctx, u)) && isInfantry(ctx, pieceOf(ctx, u)));
          if (realMoving.length) {
            const id = createCz(ctx, ctx.state.attacker, pieceOf(ctx, realMoving[0]!).loc as never);
            const cur = moveState(ctx)!;
            ctx.emit('sk1.move.state', { state: { ...cur, units: [...cur.units, id].sort(), allowance: { ...cur.allowance, [id]: Math.max(...cur.units.map((u) => cur.allowance[u] ?? 0)) }, spent: { ...cur.spent, [id]: Math.max(...cur.units.map((u) => cur.spent[u] ?? 0)) } } });
            return;
          }
        }
        if (ms.hexesEntered !== 0 || ms.trail?.length || !ms.hex || (ms as { czSplit?: true }).czSplit) return;
        const cz = czMoving(ctx, ms);
        const first = ctx.state.pieces[ms.units[0]!];
        if (!first || first.loc.kind !== 'hex') return;
        const loc = locKey(first.loc);
        const leftReal = realConcealedAt(ctx, loc, first.side).filter((p) => !ms.units.includes(p.id));
        const leftCz = czAt(ctx, loc, first.side).filter((p) => !ms.units.includes(p.id));
        const realMoving = ms.units.filter((u) => isConcealed(pieceOf(ctx, u)) && isInfantry(ctx, pieceOf(ctx, u)));
        if ((!cz.length && !realMoving.length) || leftReal.length + leftCz.length === 0) return;
        const cur = moveState(ctx)!;
        if (!cz.length && !leftReal.length) {
          // Every concealed unit of the stack moves: its "?" go with it, Dummies included (no split).
          const carried = leftCz.map((p) => p.id);
          const top = Math.max(...cur.units.map((u) => cur.allowance[u] ?? 0));
          ctx.emit('sk1.move.state', { state: { ...cur, units: [...cur.units, ...carried].sort(), started: [...(cur.started ?? cur.units), ...carried].sort(), allowance: { ...cur.allowance, ...Object.fromEntries(carried.map((c) => [c, top])) }, spent: { ...cur.spent, ...Object.fromEntries(carried.map((c) => [c, 0])) }, czSplit: true } });
          return;
        }
        const id = createCz(ctx, first.side, first.loc as never);
        ctx.emit('sk1.move.state', { state: { ...cur, units: [...cur.units, id].sort(), started: [...(cur.started ?? cur.units), id].sort(), allowance: { ...cur.allowance, [id]: Math.max(...cur.units.map((u) => cur.allowance[u] ?? 0)) }, spent: { ...cur.spent, [id]: 0 }, czSplit: true } });
      }
    }
    // A Dummy stack moving in the LOS of a Good Order enemy within 16 hexes without Assault Movement, or into Open
    // Ground, is removed (A12.11, A12.14), judged where the MF are spent (A12.14 EX).
    r.procedure<MoveEnterFn>(MOVE_ENTER, (next) => (ctx, ms, to, cost, woods, extra) => {
      if (!concealmentActive(ctx)) return next?.(ctx, ms, to, cost, woods, extra);
      next?.(ctx, ms, to, cost, woods, extra);
      const cur = moveState(ctx);
      if (!cur) return;
      // A 5/8" Dummy stack moving as a vehicle is judged as the vehicle it claims (A12.11, A12.2).
      if (cur.vehicle) return dummyVehicleSpent(ctx);
      const cz = czMoving(ctx, cur);
      if (!cz.length) return;
      const realMoving = cur.units.filter((u) => isConcealed(pieceOf(ctx, u)) && isInfantry(ctx, pieceOf(ctx, u)));
      if (realMoving.length) return;
      const at = cur.hex ?? hexOfLoc(to);
      const near = goodOrderWatchers(ctx, at, ctx.state.attacker).some((w) => w.range <= NEAR);
      const open = ctx.query('hex.openGround', { hex: at }, false);
      if (near && (!cur.assault || open)) {
        removeCz(ctx, cz, cur.assault ? 'open' : 'moved');
        ctx.emit('asl.cz.dummyRemoved', { loc: at, side: ctx.state.attacker, reason: cur.assault ? 'open' : 'moved' });
        moveInternals.pruneMovers(ctx);
      }
    });
    // Two concealed stacks that combine keep one stack: the top "?" of the one arriving goes (A12.11).
    r.procedure<MoveFinishFn>(MOVE_FINISH, (next) => (ctx) => {
      const ms = moveState(ctx);
      // A 5/8" Dummy stack moving as a vehicle combined on the way, as a vehicle's "?" does (`asl.cz.vehicleCarry`).
      const cz = ms && !ms.vehicle ? czMoving(ctx, ms) : [];
      const first = ms ? ms.units.map((u) => ctx.state.pieces[u]).find((p) => p && p.loc.kind === 'hex') : undefined;
      next?.(ctx);
      if (!first || first.loc.kind !== 'hex') return;
      const loc = locKey(first.loc);
      const there = [...realConcealedAt(ctx, loc, first.side), ...czAt(ctx, loc, first.side)].filter((p) => !ms!.units.includes(p.id));
      const arriving = cz.filter((id) => ctx.state.pieces[id]);
      if (there.length && arriving.length) removeCz(ctx, [arriving[0]!], 'combined');
      settle(ctx, loc, first.side);
    });

    // ---------------------------------------------------------------- Dummies under fire
    r.procedure<ApplyResultFn>(FP.applyResult, (next) => (ctx, attack, column, baseFinal, out) => {
      if (!attack.mine && concealmentActive(ctx)) hitStrip(ctx, attack, column, baseFinal);
      const declared = !attack.mine && !attack.ordnance && concealmentActive(ctx) ? checksWindow(ctx, attack, column, baseFinal) : undefined;
      // A "?" counter is no unit: the attack on the units resolves without it (a moving stack lists its "?" among its
      // pieces); a Dummy stack's fate is `attackDummies`'s (A12.14).
      next?.(ctx, attack.targets.some((t) => isCz(ctx.state.pieces[t])) ? { ...attack, targets: attack.targets.filter((t) => !isCz(ctx.state.pieces[t])) } : attack, column, baseFinal, out);
      if (!attack.mine && !attack.ordnance && concealmentActive(ctx)) attackDummies(ctx, attack, column, baseFinal, declared);
    });

    // Dummies brought by entering forces exist only in their turn of entry (A12.11): those still offboard when the APh ends
    // are removed, as units that fail to enter are.
    r.on<{ phase: string }>({
      id: 'asl.cz.entryOver',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'APh') return;
        const left = Object.values(ctx.state.pieces).filter((p) => isCz(p) && offKey(p)).sort(byId);
        for (const off of [...new Set(left.map((p) => `${p.side}|${p.loc.kind === 'offboard' ? p.loc.hex : ''}`))]) {
          const [side, hex] = off.split('|') as [SideId, HexId];
          removeCz(ctx, czOffboard(ctx, hex, side).map((p) => p.id), 'notEntered');
          ctx.emit('asl.cz.dummyRemoved', { loc: `off:${hex}`, side, reason: 'notEntered' });
        }
      },
    });

    // ---------------------------------------------------------------- gain at the end of the Player Turn
    r.on<{ phase: string; attacker: SideId }>({
      id: 'asl.cz.turnEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        const phases = ctx.query('turn.phases', {}, [] as string[]);
        if (ev.payload.phase !== phases[phases.length - 1] || !concealmentActive(ctx)) return;
        gainAtTurnEnd(ctx, ev.payload.attacker);
      },
    });

    // ---------------------------------------------------------------- setup
    r.contribute({
      id: 'asl.cz.setup',
      query: 'setup.illegal',
      apply: (v, { side, todo, action }, env) => v ?? (concealmentActive(env) ? setupIllegal(env, side, todo, action as CzSetupAction) : null),
    });
    // The default setup (and the computer opponent's, and random play's) spends the OB "?": one over each stack in red
    // terrain, then the rest as Dummy stacks of two in empty red terrain of the setup area.
    r.contribute({
      id: 'asl.cz.setupDefaults',
      query: 'setup.defaults',
      layer: 950,
      apply(v, { side, todo, placements }, env) {
        if (!concealmentActive(env)) return v;
        // Setting up to enter: the entering forces' OB "?" as one Dummy stack at a free offboard hex of theirs (A12.11).
        if (settingUpToEnter(env, todo)) {
          const e = entryCz(env, todo);
          const n = e.total - e.used;
          const used = new Set(Object.values(placements));
          const free = placementHexes(env, pieceOf(env, [...todo].sort()[0]!)).filter((h) => !used.has(h)).sort();
          if (n < 2 || !free.length) return v;
          return { ...v, dummies: { [free[Math.floor(free.length / 2)]!]: n } };
        }
        let left = obCz(env, side).total - obCz(env, side).used;
        if (left <= 0) return v;
        const concealed: PieceId[] = [];
        const byLoc = new Map<LocId, PieceId[]>();
        for (const id of [...todo].sort()) {
          const at = placements[id];
          const p = env.state.pieces[id];
          if (!at || !p || !isInfantry(env, p) || ((v as { hidden?: PieceId[] }).hidden ?? []).includes(id) || !statics(env).map.hex(hexOfLoc(at)) || !concealmentTerrainAt(env, hexOfLoc(at))) continue;
          byLoc.set(at, [...(byLoc.get(at) ?? []), id]);
        }
        for (const ids of byLoc.values()) {
          if (left <= 0) break;
          concealed.push(...ids);
          left--;
        }
        const dummies: Record<LocId, number> = {};
        const used = new Set(Object.values(placements));
        const area = statics(env).scenario.forces.filter((f) => f.side === side && f.setup.kind === 'area').flatMap((f) => (f.setup as { hexes: HexId[] }).hexes);
        const free = [...new Set(area)].sort().filter((h) => !used.has(h) && statics(env).map.hex(h) && concealmentTerrainAt(env, h));
        for (let k = 0; left >= 2 && free.length; k += 7) {
          const h = free[k % free.length]!;
          if (dummies[h]) break;
          dummies[h] = 2;
          left -= 2;
        }
        return { ...v, ...(concealed.length ? { concealed } : {}), ...(Object.keys(dummies).length ? { dummies } : {}) };
      },
    });
    // Random play's other setup: the default's OB "?" taken 5/8" (A12.2 "the player may choose some/all 5/8-inch '?' counters
    // instead"): over every concealed stack, and every Dummy stack a 5/8" one claiming a vehicle or an Emplaced Gun by turns
    // (an entering one a vehicle, C11.2), its Covered Arc by turns (Q&A [K33] to A2.9, A12.3 & C3.2). Offered only when legal.
    r.contribute({
      id: 'asl.cz.setupVariants',
      query: 'setup.variants',
      apply(v, { side, todo, action }, env) {
        if (!concealmentActive(env)) return v;
        const a = action as CzSetupAction;
        const entering = settingUpToEnter(env, todo);
        const big = entering ? [] : [...new Set((a.concealed ?? []).map((id) => a.placements[id]).filter((l): l is LocId => !!l))].sort();
        const dummies58: Record<LocId, Cz58Dummy> = {};
        const rest: Record<LocId, number> = {};
        Object.entries(a.dummies ?? {})
          .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
          .forEach(([loc, n], k) => {
            const alone = !(a.concealed ?? []).some((id) => a.placements[id] === loc) && !Object.values(a.placements).includes(loc);
            if (n >= 2 && alone) dummies58[loc] = { n, claim: entering || k % 2 === 0 ? 'vehicle' : 'gun', ca: k % 6 };
            else rest[loc] = n;
          });
        if (!big.length && !Object.keys(dummies58).length) return v;
        // Each 5/8" "?" over Infantry alone faces a hexspine by turns, as a Dummy stack does (A12.2).
        const bigCa = Object.fromEntries(big.filter((l) => !setupStackHoldsBig(env, a, l)).map((l, k) => [l, k % 6]));
        const variant: CzSetupAction = { ...a, ...(big.length ? { big } : {}), ...(Object.keys(bigCa).length ? { bigCa } : {}), ...(Object.keys(dummies58).length ? { dummies58 } : {}) };
        if (Object.keys(rest).length) variant.dummies = rest;
        else delete variant.dummies;
        return env.query('setup.illegal', { side, todo, action: variant }, null) ? v : [...v, variant];
      },
    });
    r.procedure<SetupPlacedFn>(SETUP_PLACED, (next) => (ctx, action, decision: Decision) => {
      next?.(ctx, action, decision);
      if (!concealmentActive(ctx)) return;
      // Reinforcements set up to enter: a "?" on each Good Order unit before it first enters (A12.12 "any non-concealed Good
      // Order unit/stack", a vehicle too, A12.2; Q&A [K33] to A12.12: at the start of the RPh in which they set up to enter),
      // automatic as the non-OB "?" at setup.
      if (decision.kind === OFFBOARD_SETUP_DECISION) {
        const entering = Object.keys((action as SetupAction).placements ?? {})
          .map((id) => ctx.state.pieces[id])
          .filter((p): p is Piece => !!p && p.loc.kind === 'offboard' && isCzUnit(ctx, p) && isGoodOrder(ctx, p) && !isConcealed(p))
          .map((p) => p.id)
          .sort();
        if (entering.length) gainConcealment(ctx, entering, 'reinforcement');
        // OB "?" reinforcements may include Dummies in their turn of entry (A12.11), waiting with them offboard.
        const dummies = Object.entries((action as CzSetupAction).dummies ?? {}).sort();
        const dummies58 = Object.entries((action as CzSetupAction).dummies58 ?? {}).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
        if (dummies.length || dummies58.length) {
          const todo = Object.keys((action as SetupAction).placements ?? {});
          const e = entryCz(ctx, todo);
          let left = dummies.reduce((n, [, k]) => n + k, 0) + dummies58.reduce((n, [, d]) => n + d.n, 0);
          const entryUsed = { ...(stateOf(ctx).entryUsed ?? {}) };
          const sc = statics(ctx).scenario;
          for (const f of e.forces) {
            const take = Math.min(left, (sc.forces[f]?.concealment ?? 0) - (entryUsed[String(f)] ?? 0));
            if (take > 0) entryUsed[String(f)] = (entryUsed[String(f)] ?? 0) + take;
            left -= Math.max(0, take);
          }
          setState(ctx, { entryUsed });
          const edge = Object.keys((action as SetupAction).placements ?? {}).map((id) => ctx.state.pieces[id]?.loc).find((l) => l?.kind === 'offboard') as { edge?: string } | undefined;
          for (const [hex, n] of dummies) for (let i = 0; i < n; i++) createCz(ctx, decision.owner, { kind: 'offboard', ...(edge?.edge ? { edge: edge.edge } : {}), hex });
          for (const [hex, d] of dummies58) for (let i = 0; i < d.n; i++) createCz(ctx, decision.owner, { kind: 'offboard', ...(edge?.edge ? { edge: edge.edge } : {}), hex }, { big: true, tags: { [CZ_CLAIM]: d.claim, [CZ_CA]: d.ca } });
        }
        return;
      }
      const a = action as CzSetupAction;
      if (a.noCz?.length) setState(ctx, { declined: [...(stateOf(ctx).declined ?? []), ...a.noCz.filter((id) => ctx.state.pieces[id])].sort() });
      const chosen = (a.concealed ?? []).filter((id) => ctx.state.pieces[id] && ctx.state.pieces[id]!.loc.kind === 'hex');
      const dummies = Object.entries(a.dummies ?? {});
      const dummies58 = Object.entries(a.dummies58 ?? {}).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
      if (!chosen.length && !dummies.length && !dummies58.length) return;
      const st = stateOf(ctx);
      const locs = new Set(chosen.map((id) => locKey(pieceOf(ctx, id).loc as never)));
      const total = locs.size + dummies.reduce((n, [, k]) => n + k, 0) + dummies58.reduce((n, [, d]) => n + d.n, 0);
      setState(ctx, { obUsed: { ...st.obUsed, [decision.owner]: (st.obUsed[decision.owner] ?? 0) + total } });
      // An OB "?" taken 5/8" (A12.2): it goes on first, so the stack's "?" is that one.
      for (const loc of [...new Set(a.big ?? [])].filter((l) => locs.has(l)).sort()) {
        const unit = chosen.map((id) => pieceOf(ctx, id)).find((p) => locKey(p.loc as never) === loc)!;
        const ca = setupStackHoldsBig(ctx, a, loc) ? undefined : a.bigCa?.[loc];
        createCz(ctx, decision.owner, unit.loc as never, { big: true, ...(ca !== undefined ? { tags: { [CZ_CA]: ca } } : {}) });
      }
      if (chosen.length) gainConcealment(ctx, chosen, 'setup');
      for (const [loc, n] of dummies.sort()) {
        const hex = hexOfLoc(loc);
        const at = loc === hex ? { kind: 'hex' as const, hex } : (Object.values(ctx.state.pieces).find((p) => p.loc.kind === 'hex' && locKey(p.loc) === loc)?.loc ?? { kind: 'hex' as const, hex });
        for (let i = 0; i < n; i++) createCz(ctx, decision.owner, at as never);
      }
      // 5/8" Dummy stacks, each "?" carrying the stack's claim and CA (A12.11; Q&A [K33] to A2.9, A12.3 & C3.2).
      for (const [loc, d] of dummies58) {
        const hex = hexOfLoc(loc);
        const at = loc === hex ? { kind: 'hex' as const, hex } : { kind: 'hex' as const, ...parseLoc(loc) };
        for (let i = 0; i < d.n; i++) createCz(ctx, decision.owner, at as never, { big: true, tags: { [CZ_CLAIM]: d.claim, [CZ_CA]: d.ca } });
      }
    });
    r.procedure<(c: Ctx) => void>('sk1.scenario.begin', (next) => (ctx) => {
      if (!concealmentActive(ctx)) return next?.(ctx);
      nonObAtStart(ctx);
      beginning.add(ctx);
      try {
        next?.(ctx);
      } finally {
        beginning.delete(ctx);
      }
      // The first RPh has begun with both sides on the map: its force-out windows now (A12.34).
      if (ctx.state.phase !== 'setup' && !ctx.state.result) startForceOut(ctx, 0);
    });
    r.procedure<CzStartAnswerFn>(CZ_START_ANSWER, (next) => (ctx, d, choice) => {
      const w = d.data as unknown as CzWindowData;
      if (w.window !== 'forceOut' || w.start === undefined) return next?.(ctx, d, choice);
      ctx.popDecision(d.id);
      const side = otherSide(ctx.state, d.owner);
      if (side) {
        forcing.add(ctx);
        try {
          forceOutChosen(ctx, d.owner, choice, side, w.stacks ?? [], w.units ?? []);
        } finally {
          forcing.delete(ctx);
        }
      }
      startForceOut(ctx, w.start + 1);
    });
  },
};

/**
 * A12.2 with the Table's vehicle row: a concealed vehicle, or unemplaced Gun with its manning Infantry, in the LOS of a Good
 * Order enemy ground unit "and not in Concealment Terrain" loses its "?" at once, at any range (Case H); one in Motion in such
 * a LOS likewise (Case B "is in Motion"). A vehicle on a woods-road or orchard-road is in Open Ground to a LOS along the road
 * (`czTerrainFor`). Only unconcealed watchers count (A12.14: "any LOS necessary to cause '?' loss must be from a Good Order
 * ... enemy ground unit"; a concealed one is offered the choice at the start of the RPh).
 */
function vehicleRowSweep(ctx: Ctx) {
  if (ctx.state.phase === 'setup' || !concealmentActive(ctx)) return;
  for (const id of Object.keys(ctx.state.pieces).sort()) {
    const p = ctx.state.pieces[id];
    // A hidden vehicle set up in a woods-road (orchard-/brush-/grain-road) hex is in Concealment Terrain for HIP, and on the
    // road thereafter (A12.2): hidden status being concealment (A12.3), it is lost there at once in a Good Order enemy ground
    // unit's LOS that does not cross the woods (Case H), and a revealed hidden unit is totally discovered (A12.31).
    if (p && p.loc.kind === 'hex' && isHidden(p) && isVehicle(ctx, p) && p.tags[T3.wreck] !== true) {
      const loc = locKey(p.loc);
      if (goodOrderWatchers(ctx, loc, p.side).some((x) => !czTerrainFor(ctx, p, loc, locKey(x.piece.loc as never)))) revealUnit(ctx, p.id, 'caseH');
      continue;
    }
    if (!p || p.loc.kind !== 'hex' || !isConcealed(p) || isHidden(p) || !isCzUnit(ctx, p) || czRow(ctx, p) !== 'vehicle') continue;
    const loc = locKey(p.loc);
    const w = goodOrderWatchers(ctx, loc, p.side);
    if (!w.length) continue;
    if (isVehicle(ctx, p) && inMotion(p)) dropConcealment(ctx, [p.id], 'motion');
    else if (w.some((x) => !czTerrainFor(ctx, p, loc, locKey(x.piece.loc as never)))) dropConcealment(ctx, [p.id], 'caseH');
  }
  // A 5/8" Dummy stack claiming a vehicle is removed where the vehicle would lose its "?" (A12.11, A12.2): the Dummy and the
  // real piece read alike until that moment.
  for (const side of ctx.state.sides) {
    for (const { loc, top } of dummyVehicleStacks(ctx, side)) {
      const w = goodOrderWatchers(ctx, loc, side);
      if (!w.length || !ctx.state.pieces[top.id]) continue;
      if (dummyInMotion(ctx, loc, side)) removeDummyStack(ctx, loc, side, 'motion');
      else if (w.some((x) => !czTerrainFor(ctx, top, loc, locKey(x.piece.loc as never), true))) removeDummyStack(ctx, loc, side, 'caseH');
    }
  }
}

/** A12.34: Concealment Terrain for a hidden Gun's Location (the Terrain Chart's red terrain; a pillbox, B30.7). */
const gunCt = (env: QueryEnv, loc: LocId): boolean => isPillboxLoc(loc) || env.query('hex.concealmentTerrain', { hex: hexOfLoc(loc) }, false);

/**
 * The woods-road and orchard-road Locations where the card could let `side` hold a hidden vehicle (A12.2: "in Concealment
 * Terrain for OB '?' and HIP, and on the road afterwards"): the setup hexes of the forces the `hidden-units` rule lets it
 * hide that hold a vehicle, or every such hex where those forces could be anywhere. Public: the card and the map decide it.
 */
const vehicleRoadSpots = new WeakMap<object, Map<SideId, LocId[]>>();
function hiddenVehicleRoadLocs(env: QueryEnv, side: SideId): LocId[] {
  const params = hiddenUnitsParams(env);
  if (!params || params.side !== side) return [];
  const key = statics(env).scenario as object;
  const hit = vehicleRoadSpots.get(key)?.get(side);
  if (hit) return hit;
  const map = statics(env).map;
  const counters = statics(env).counters;
  const road = (h: HexId) => !!map.hex(h) && (isWoodsRoad(env, h) || isOrchardRoad(env, h));
  const hexes = new Set<HexId>();
  let anywhere = false;
  for (const f of statics(env).scenario.forces) {
    if (f.side !== side || (params.forces && !params.forces.includes(f.id ?? '')) || !f.units.some((u) => !!counters[u.def] && isVehicleDef(counters[u.def]!))) continue;
    if (f.setup.kind === 'area' || f.setup.kind === 'hexes') for (const h of f.setup.hexes) hexes.add(h);
    else if (f.setup.kind !== 'enter') anywhere = true;
  }
  const out = (anywhere ? [...map.hexes()].map((h) => h.id) : [...hexes]).filter(road).sort() as LocId[];
  const m = vehicleRoadSpots.get(key) ?? new Map<SideId, LocId[]>();
  m.set(side, out);
  vehicleRoadSpots.set(key, m);
  return out;
}
/** A LOS from `from` to the woods-road or orchard-road Location `to` along the road, not across its woods or orchard (A12.2). */
const ROAD_PROBE = { id: '?', defId: CZ5_DEF_ID, side: '', loc: { kind: 'offboard' }, tags: {} } as unknown as Piece;
const alongRoad = (env: QueryEnv, from: LocId, to: LocId): boolean => hexOfLoc(from) !== hexOfLoc(to) && hasLos(env, from, to) && !czTerrainFor(env, ROAD_PROBE, to, from, true);

/**
 * What a Good Order unit of the side opposing `side` standing at `from` would force out by its mere LOS (A12.34, A12.2): each
 * hidden Gun of `side` out of Concealment Terrain, each concealed vehicle or unemplaced Gun of `side` out of it (as seen from
 * `from`) or in Motion, each hidden vehicle on a woods-road or orchard-road seen along the road. Real pieces: the window's
 * answer, never its opening, reads this.
 */
function forcedBy(env: QueryEnv, from: LocId, side: SideId): Forced {
  const guns: PieceId[] = [];
  const units: PieceId[] = [];
  const vehicles: PieceId[] = [];
  // A 5/8" Dummy stack claiming a vehicle, where that vehicle would be forced out: it cannot be, and is removed (A12.11).
  const dummies = dummyVehicleStacks(env, side)
    .filter(({ loc, top }) => hasLos(env, from, loc) && (dummyInMotion(env, loc, side) || !czTerrainFor(env, top, loc, from, true)))
    .map(({ loc }) => loc);
  for (const p of Object.values(env.state.pieces).sort(byId)) {
    if (p.side !== side) continue;
    const loc = locOf(env.state, p);
    if (!loc || !hasLos(env, from, loc)) continue;
    if (gun(env, p) && isHidden(p) && !gunCt(env, loc)) guns.push(p.id);
    // A hidden vehicle on a woods-road or orchard-road, seen along the road (A12.2 with A12.3; Case H).
    else if (p.loc.kind === 'hex' && isHidden(p) && isVehicle(env, p) && p.tags[T3.wreck] !== true && !czTerrainFor(env, p, loc, from)) vehicles.push(p.id);
    else if (p.loc.kind === 'hex' && isConcealed(p) && !isHidden(p) && isCzUnit(env, p) && czRow(env, p) === 'vehicle' && ((isVehicle(env, p) && inMotion(p)) || !czTerrainFor(env, p, loc, from))) units.push(p.id);
  }
  return { guns, units, dummies, vehicles };
}
type Forced = { guns: PieceId[]; units: PieceId[]; dummies: LocId[]; vehicles: PieceId[] };

/**
 * A12.14's last case for the standing causes (A12.34: a hidden Gun out of Concealment Terrain "must be placed onboard under a
 * '?' as soon as a Good Order enemy ground unit has a LOS to it regardless of range, e.g., at the start of the first RPh";
 * A12.2: Case H, and a vehicle in Motion): "If the only Good Order enemy unit in LOS is itself concealed, it must completely
 * forfeit its '?' momentarily ... if it opts to force the loss". The window is owned by `watcher` at the start of each RPh (the
 * rule's own example of the moment), opened on a public condition: one of its "?" stacks, or a Location where the card could
 * let it hold a hidden unit, with a LOS to a 5/8" "?" stack of the other side or to a Location out of Concealment Terrain
 * where the card could let that side hold a hidden Gun. Answered yes, each real Good Order watcher seeing such a unit is
 * shown (or a hidden one placed beneath a "?"), and what it sees comes out.
 */
/**
 * The public force-out pairs of `watcher` (A12.14 with A12.34, A12.2): a "?" stack of its own, or a Location where the card
 * could let it hold a hidden unit, with a LOS to a 5/8" "?" stack of the other side, to a Location out of Concealment
 * Terrain where the card could let that side hold a hidden Gun, or along the road to a woods-road or orchard-road Location
 * where it could hold a hidden vehicle. Each pair is "watcher|from>to": `from` a stack's top "?" or a
 * Location, `to` a Location ('*' where the card names none). Both ends are what the waiting side sees or reads on the card, never what lies beneath a "?".
 */
function forcePairs(env: QueryEnv, watcher: SideId): string[] {
  const side = otherSide(env.state, watcher);
  if (!side) return [];
  const watchSpots = hiddenPossibleLocs(env, watcher);
  const stacks = czLocs(env, watcher).filter((l) => czAt(env, l, watcher).length > 0);
  const gunSpots = hiddenGunLocs(env, side);
  const big = czLocs(env, side).filter((l) => czLook(env, l, side).big);
  const out = new Set<string>();
  // A "?" stack is named by its top "?" (the same stack as it moves on, as the other side sees it move), a fixed Location
  // by itself.
  const name = (from: string) => (from === '*' ? from : czAt(env, from as LocId, watcher)[0]?.id ?? from);
  const key = (from: string, to: string) => `${watcher}|${name(from)}>${to}`;
  const pair = (from: LocId, to: LocId) => {
    if (hexOfLoc(from) !== hexOfLoc(to) && hasLos(env, from, to)) out.add(key(from, to));
  };
  // A "?" stack against every target; a hideable Location (fixed) against the 5/8" stacks (which move). A hideable
  // Location against a hidden-Gun Location is fixed on both ends: the RPh window covers it.
  const gunTargets = gunSpots === 'anywhere' ? [] : gunSpots.filter((l) => !gunCt(env, l));
  // A woods-road or orchard-road Location where the card could hold a hidden vehicle, seen along the road (A12.2, A12.3).
  const roadTargets = hiddenVehicleRoadLocs(env, side);
  for (const from of stacks) {
    if (gunSpots === 'anywhere') out.add(key(from, '*'));
    for (const to of [...big, ...gunTargets]) pair(from, to);
    for (const to of roadTargets) if (alongRoad(env, from, to)) out.add(key(from, to));
  }
  for (const to of big) {
    if (watchSpots === 'anywhere') out.add(key('*', to));
    else for (const from of watchSpots) pair(from, to);
  }
  return [...out].sort();
}

/** The RPh window's own condition: any pair at all, the fixed ones included (A12.34 "e.g., at the start of the first RPh"). */
function forceOpenAtRph(env: QueryEnv, watcher: SideId): boolean {
  const side = otherSide(env.state, watcher);
  if (!side) return false;
  if (forcePairs(env, watcher).length) return true;
  const watchSpots = hiddenPossibleLocs(env, watcher);
  const gunSpots = hiddenGunLocs(env, side);
  // A hideable Location against a hidden vehicle's woods-road or orchard-road Location, along the road: fixed on both ends.
  const roads = hiddenVehicleRoadLocs(env, side);
  if (roads.length && (watchSpots === 'anywhere' || watchSpots.some((from) => roads.some((t) => alongRoad(env, from, t))))) return true;
  if (watchSpots === 'anywhere') return gunSpots === 'anywhere' || gunSpots.some((l) => !gunCt(env, l));
  if (gunSpots === 'anywhere') return watchSpots.length > 0;
  const targets = gunSpots.filter((l) => !gunCt(env, l));
  return watchSpots.some((from) => targets.some((t) => hexOfLoc(t) !== hexOfLoc(from) && hasLos(env, from, t)));
}

/**
 * "As soon as" (A12.34): besides the start of each RPh, the window opens whenever a force-out pair newly holds during play,
 * after a step of a "?" stack's move, advance or rout, or a "?" gained where the LOS already was, at the same moments a
 * Good Order watcher's LOS takes a hidden Gun out (`hip.gunSeen`) or a vehicle's "?" off (Case H). A pair offered once is
 * not offered again while it holds (`CzState.force`): a stack moving on within the LOS of the same Location is not asked
 * again; one that gains a LOS to another Location is. A vehicle's Motion beneath its "?" is no public change: it is offered
 * with its stack's move, and at the RPh.
 */
/** The resolutions inside a force-out window's answer: the "?" a hidden watcher comes out beneath is part of that answer. */
const forcing = new WeakSet<object>();
/** The transition that ends the setup and starts the first RPh: its force-out windows wait until it is done (`startForceOut`). */
const beginning = new WeakSet<object>();
function forceOutCheck(ctx: Ctx, atRph: boolean) {
  if (ctx.state.phase === 'setup' || !concealmentActive(ctx) || forcing.has(ctx) || beginning.has(ctx)) return;
  const attacker = ctx.state.attacker;
  for (const watcher of [attacker, otherSide(ctx.state, attacker)!]) {
    if (!watcher) continue;
    const now = forcePairs(ctx, watcher);
    const before = (stateOf(ctx).force ?? []).filter((k) => k.startsWith(`${watcher}|`));
    const fresh = now.filter((k) => !before.includes(k));
    const open = atRph ? forceOpenAtRph(ctx, watcher) : fresh.length > 0;
    if (JSON.stringify(before) !== JSON.stringify(now)) setState(ctx, { force: [...(stateOf(ctx).force ?? []).filter((k) => !k.startsWith(`${watcher}|`)), ...now].sort() });
    if (open) forceOutWindow(ctx, watcher);
  }
}

/**
 * The first RPh's force-out windows (A12.34 "e.g., at the start of the first RPh"): asked once the setup is done and the RPh
 * has begun, with both sides' units on the map, rather than inside the setup's own resolution, which would hold the last
 * side's setup back while its "?" stacks are asked about. The ATTACKER's watchers first, then the DEFENDER's; each window is
 * a decision of its own (`start`: which of the two), answered through `CZ_START_ANSWER`.
 */
function startForceOut(ctx: Ctx, from: number): boolean {
  const attacker = ctx.state.attacker;
  const watchers = [attacker, otherSide(ctx.state, attacker)];
  for (let k = from; k < watchers.length; k++) {
    const watcher = watchers[k];
    if (!watcher) continue;
    const now = forcePairs(ctx, watcher);
    const all = stateOf(ctx).force ?? [];
    if (JSON.stringify(all.filter((x) => x.startsWith(`${watcher}|`))) !== JSON.stringify(now)) setState(ctx, { force: [...all.filter((x) => !x.startsWith(`${watcher}|`)), ...now].sort() });
    if (!forceOpenAtRph(ctx, watcher)) continue;
    const c = forceOutContent(ctx, watcher);
    if (!c) continue;
    ctx.pushDecision({ kind: CZ_WINDOW, owner: watcher, deadlineClass: 'window', data: { window: 'forceOut', stacks: c.realStacks, units: c.hiddenUnits, fallback: { yes: c.realStacks.length > 0 }, start: k } as unknown as Record<string, unknown> });
    return true;
  }
  return false;
}

/** What a force-out window offers `watcher`'s owner, or null when there is no other side. */
function forceOutContent(ctx: Ctx, watcher: SideId): { side: SideId; realStacks: LocId[]; hiddenUnits: PieceId[] } | null {
  const side = otherSide(ctx.state, watcher);
  if (!side) return null;
  const stacks = czLocs(ctx, watcher).filter((l) => czAt(ctx, l, watcher).length > 0);
  // The owner's: his stacks with a real Good Order unit, and his hidden Good Order units, that see where something could be
  // forced out (`seesForceTarget`: what he may know, never what is really there, so the window's content tells him nothing
  // of the other side's hidden or concealed units either).
  const realStacks = stacks.filter((l) => realConcealedAt(ctx, l, watcher).some((u) => !isBroken(u) && isGoodOrder(ctx, u)) && seesForceTarget(ctx, l, side));
  const hiddenUnits = Object.values(ctx.state.pieces)
    .filter((p) => p.side === watcher && p.loc.kind === 'hex' && isHidden(p) && isCzUnit(ctx, p) && !isBroken(p) && isGoodOrder(ctx, p) && seesForceTarget(ctx, locKey(p.loc as never), side))
    .map((p) => p.id)
    .sort();
  return { side, realStacks, hiddenUnits };
}

function forceOutWindow(ctx: Ctx, watcher: SideId) {
  const c = forceOutContent(ctx, watcher);
  if (!c) return;
  const choice = askCzWindow(ctx, watcher, { window: 'forceOut', stacks: c.realStacks, units: c.hiddenUnits, fallback: { yes: c.realStacks.length > 0 } });
  forceOutChosen(ctx, watcher, choice, c.side, c.realStacks, c.hiddenUnits);
}

function forceOutChosen(ctx: Ctx, watcher: SideId, choice: CzChoice, side: SideId, realStacks: LocId[], hiddenUnits: PieceId[]) {
  if (!choice.yes) return;
  // A hidden watcher's new "?" is no new pair to ask about: it came out to answer this window. The pairs now holding are
  // recorded as offered.
  forcing.add(ctx);
  try {
    forceOutAnswered(ctx, watcher, side, realStacks, hiddenUnits);
  } finally {
    forcing.delete(ctx);
  }
  const now = forcePairs(ctx, watcher);
  const all = stateOf(ctx).force ?? [];
  if (JSON.stringify(all.filter((k) => k.startsWith(`${watcher}|`))) !== JSON.stringify(now)) setState(ctx, { force: [...all.filter((k) => !k.startsWith(`${watcher}|`)), ...now].sort() });
}

function forceOutAnswered(ctx: Ctx, watcher: SideId, side: SideId, realStacks: LocId[], hiddenUnits: PieceId[]) {
  const done = new Set<PieceId>();
  for (const loc of realStacks) {
    const f = forcedBy(ctx, loc, side);
    if (!f.guns.length && !f.units.length && !f.dummies.length && !f.vehicles.length) continue;
    const unit = realConcealedAt(ctx, loc, watcher).find((u) => !isBroken(u) && isGoodOrder(ctx, u));
    if (!unit) continue;
    ctx.emit('asl.cz.shown', { loc, side: watcher, def: unit.defId, reason: 'forceOut' });
    forceOut(ctx, f, done, side);
  }
  for (const id of hiddenUnits) {
    const p = ctx.state.pieces[id];
    if (!p || !isHidden(p) || p.loc.kind !== 'hex') continue;
    const loc = locKey(p.loc);
    const f = forcedBy(ctx, loc, side);
    if (!f.guns.filter((g) => !done.has(g)).length && !f.units.filter((u) => !done.has(u)).length && !f.vehicles.filter((v) => !done.has(v)).length && !f.dummies.some((l) => czAt(ctx, l, side).length)) continue;
    revealBeneathCz(ctx, p);
    ctx.emit('asl.cz.shown', { loc, side: watcher, def: p.defId, reason: 'forceOut' });
    forceOut(ctx, f, done, side);
  }
}
/**
 * Whether a unit at `from` sees a place where something of `side` could be forced out, as its owner can know it: a 5/8" "?"
 * stack of `side`, a Location out of Concealment Terrain where the card could let `side` hold a hidden Gun, or a woods-road or
 * orchard-road Location where it could hold a hidden vehicle, seen along the road.
 */
function seesForceTarget(env: QueryEnv, from: LocId, side: SideId): boolean {
  const gunSpots = hiddenGunLocs(env, side);
  if (gunSpots === 'anywhere') return true;
  const sees = (to: LocId) => hexOfLoc(from) !== hexOfLoc(to) && hasLos(env, from, to);
  return czLocs(env, side).some((l) => czLook(env, l, side).big && sees(l)) || gunSpots.some((l) => !gunCt(env, l) && sees(l)) || hiddenVehicleRoadLocs(env, side).some((l) => alongRoad(env, from, l));
}
function forceOut(ctx: Ctx, f: Forced, done: Set<PieceId>, side: SideId) {
  // A hidden vehicle seen along the road: revealed, a revealed hidden unit being totally discovered (A12.2, A12.3, A12.31).
  for (const v of f.vehicles) {
    if (done.has(v) || !ctx.state.pieces[v] || !isHidden(ctx.state.pieces[v]!)) continue;
    done.add(v);
    revealUnit(ctx, v, 'caseH');
  }
  for (const loc of f.dummies) {
    if (dummyClaim(ctx, loc, side) !== 'vehicle') continue;
    removeDummyStack(ctx, loc, side, dummyInMotion(ctx, loc, side) ? 'motion' : 'caseH');
  }
  for (const g of f.guns) {
    if (done.has(g) || !ctx.state.pieces[g] || !isHidden(ctx.state.pieces[g]!)) continue;
    done.add(g);
    revealGun(ctx, g, 'seen');
  }
  for (const u of f.units) {
    const p = ctx.state.pieces[u];
    if (done.has(u) || !p || !isConcealed(p)) continue;
    done.add(u);
    dropConcealment(ctx, [u], isVehicle(ctx, p) && inMotion(p) ? 'motion' : 'caseH');
  }
}

/** Every Location where `side` has a "?" or a concealed unit. */
function czLocs(env: QueryEnv, side: SideId): LocId[] {
  const out = new Set<LocId>();
  // A seat's view shows an enemy stack as its stand-in (`czShownAt`).
  for (const p of Object.values(env.state.pieces)) if (p.side === side && p.loc.kind === 'hex' && (isCz(p) || isCzStandIn(p) || (isConcealed(p) && isCzUnit(env, p)))) out.add(locKey(p.loc));
  return [...out].sort();
}

/**
 * A12.15 in the MPh: Infantry moving (not by Bypass) into a Location holding an enemy "?" or hidden unit. Hidden units
 * there go beneath a "?" first; a concealed mover must first show a non-Dummy unit, or its Dummy stack is removed; with
 * no real unit there every "?" is removed and the move goes on; otherwise Random Selection reveals at least one unit and
 * the mover is forced back to the Location it left, where it loses its "?" and ends its MPh. True when the entry ended.
 */
function detectionOnEntry(ctx: Ctx, ms: MoveState, to: LocId, cost: number): 'on' | 'done' | 'ovr' {
  if (ms.vehicle || ms.bypass) return 'on';
  const r = detectAt(ctx, ms, to, cost);
  if (r === 'bounced') bounce(ctx, ms, to, cost);
  return r === 'on' || r === 'ovr' ? r : 'done';
}

/** The ATTACKER's choice after a Detection that revealed only a SMC: overrun it, or be forced back (A12.15, A4.15). */
export const CZ_OVR_DECISION = 'czOvr';
export type CzOvrAction = Action & { type: 'cz.ovr'; ovr: boolean };

/** Whether the moving stack could overrun the lone SMC just revealed in `to` at double the entry's MF (A12.15 "if possible", A4.15). */
function ovrAfterDetection(env: QueryEnv, ms: MoveState, to: LocId, cost: number): boolean {
  if (ovrIllegal(env, { ...ms, units: ms.units.filter((u) => !isCz(env.state.pieces[u])) }, to) || !ovrTarget(env, to)) return false;
  const mmcs = ms.units.filter((u) => !!mmc(env, pieceOf(env, u)));
  return mmcs.every((u) => (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0) >= 2 * cost);
}

/**
 * A12.15 at an attempt to enter `to` (MPh, or from Bypass into its obstacle): 'on' (no Detection, or Dummies only: the
 * move goes on), 'gone' (the concealed mover was a Dummy stack, removed), or 'bounced' (a unit revealed by Random
 * Selection; the mover has lost its "?" and must be forced back).
 */
function detectAt(ctx: Ctx, ms: MoveState, to: LocId, cost = 0): 'on' | 'gone' | 'bounced' | 'ovr' {
  const enemy = otherSide(ctx.state, ctx.state.attacker)!;
  const hidden = Object.values(ctx.state.pieces).some((p) => p.side === enemy && p.loc.kind === 'hex' && locKey(p.loc) === to && isHidden(p) && isCzUnit(ctx, p));
  if (!czAt(ctx, to, enemy).length && !hidden) return 'on';
  // A unit allowed to enter an enemy Location in the MPh (berserk, a Human Wave Unit: A4.14, A25.232) is not stopped.
  if (ms.units.some((u) => ctx.state.pieces[u]?.tags['berserk'] === true || ctx.state.pieces[u]?.tags['humanWave'] === 'active')) return 'on';
  // A Known enemy unit there already: the entry is no attempt on a concealed Location alone.
  if (Object.values(ctx.state.pieces).some((p) => p.side === enemy && p.loc.kind === 'hex' && locKey(p.loc) === to && isInfantry(ctx, p) && !isConcealed(p) && !isHidden(p))) return 'on';
  if (hidden) hiddenBeneathCz(ctx, to, enemy);
  // The DEFENDER's demand on a concealed mover: show a non-Dummy unit (A12.15).
  const movers = ms.units.map((u) => ctx.state.pieces[u]).filter((p): p is Piece => !!p);
  if (movers.some(isCz)) {
    const real = movers.filter((p) => isInfantry(ctx, p));
    const from = ms.hex;
    if (!real.length) {
      removeCz(ctx, movers.filter(isCz).map((p) => p.id), 'shown');
      ctx.emit('asl.cz.dummyRemoved', { loc: from ?? hexOfLoc(to), side: ctx.state.attacker, reason: 'detection' });
      moveInternals.pruneMovers(ctx);
      return 'gone';
    }
    ctx.emit('asl.cz.shown', { loc: from ?? hexOfLoc(to), side: ctx.state.attacker, def: real.sort(byId)[0]!.defId });
  }
  if (realConcealedAt(ctx, to, enemy).length === 0) {
    removeDummyStack(ctx, to, enemy, 'detected');
    return 'on';
  }
  const revealed = detect(ctx, to, enemy);
  settle(ctx, to, enemy);
  // "If the only concealed unit revealed is a SMC, the ATTACKER may, at his option, immediately attempt an Infantry OVR
  // (4.15) if possible, thereby forcing the DEFENDER to immediately reveal another non-Dummy unit in the Location (if he
  // has one)" (A12.15). The choice is asked only of an MPh Detection (not one from Bypass). It suspends the step, so the
  // question carries what the Random Selection showed (the SMC's counter, never its id), and the step resumes with it.
  let ovr = false;
  if (cost > 0 && revealed.length === 1 && smc(ctx, pieceOf(ctx, revealed[0]!)) && ovrAfterDetection(ctx, moveState(ctx) ?? ms, to, cost)) {
    const a = (ctx.answer() ?? ctx.suspend({ kind: CZ_OVR_DECISION, owner: ctx.state.attacker, deadlineClass: 'interrupt', data: { loc: to, def: pieceOf(ctx, revealed[0]!).defId, from: ms.hex ?? null, mf: 2 * cost } })) as CzOvrAction;
    if (a.ovr) {
      ctx.emit('asl.cz.ovr', { loc: to, smc: revealed[0]! });
      if (realConcealedAt(ctx, to, enemy).length) {
        detect(ctx, to, enemy);
        settle(ctx, to, enemy);
      } else {
        // Nothing else real there: the "?" left are Dummies, removed, and the OVR goes ahead (A12.15).
        removeDummyStack(ctx, to, enemy, 'detected');
        ovr = true;
      }
    }
  }
  // The mover always loses its "?" (A12.15 "where it will lose Concealment").
  dropConcealment(ctx, ms.units, 'detected');
  if (ms.hex) settle(ctx, ms.hex, ctx.state.attacker);
  return ovr ? 'ovr' : 'bounced';
}

// ---------------------------------------------------------------- A12.41, A12.42 vehicles and "?"

/**
 * A concealed stack entering a concealed enemy's Location as a vehicle (A12.41): the DEFENDER owes the PAATC only to a real
 * unbroken vehicle, so before he answers he has the mover shown, as A12.15 lets him demand of a concealed mover ("force him
 * to momentarily reveal a non-Dummy unit in that stack; if the ATTACKER cannot, his Dummy stack is removed"; A12.16, the
 * verification of an action taken). The demand costs him nothing, so it is always made: a real vehicle is shown and keeps
 * its "?"; a 5/8" Dummy stack moving as a vehicle is removed before it enters ('gone').
 *
 * Hidden units are concealed Personnel too (A12.3), so the demand is made where a hidden unit would take the PAATC (not one
 * exempt from it, which need not be announced: Q&A [K33-ML] to A12.41), as where a "?" stack stands. There the demand is the
 * moment the hidden unit's presence becomes known, as its PAATC dice would make it known; with nothing hidden there (or only
 * exempt units) neither a real vehicle nor a Dummy stack is asked anything, and both enter alike.
 */
function concealedVehicleDemand(ctx: Ctx, ms: MoveState, to: LocId): 'on' | 'gone' {
  const enemy = otherSide(ctx.state, ctx.state.attacker)!;
  if (!czAt(ctx, to, enemy).length && !hiddenPaatcUnits(ctx, to, enemy).length) return 'on';
  const from = ms.hex ?? (ms.off ? `off:${ms.off}` : null);
  const dummy = movingDummyVehicle(ctx);
  if (dummy) {
    const loc = dummy.loc.kind === 'hex' ? locKey(dummy.loc) : null;
    if (loc) removeDummyStack(ctx, loc, ctx.state.attacker, 'detection');
    else {
      const cz = czOffboard(ctx, (dummy.loc as { hex: HexId }).hex, ctx.state.attacker);
      removeCz(ctx, cz.map((p) => p.id), 'detection');
      ctx.emit('asl.cz.dummyRemoved', { loc: from ?? hexOfLoc(to), side: ctx.state.attacker, reason: 'detection', n: cz.length });
    }
    moveInternals.pruneMovers(ctx);
    return 'gone';
  }
  const v = ms.units.map((u) => ctx.state.pieces[u]).find((p): p is Piece => !!p && isVehicle(ctx, p) && isConcealed(p));
  if (v) ctx.emit('asl.cz.shown', { loc: from ?? hexOfLoc(to), side: ctx.state.attacker, def: v.defId, reason: 'paatc' });
  return 'on';
}

/**
 * The hidden Personnel of `side` in `loc` that an entering vehicle subjects to the combined PAATC (A12.41 "all concealed enemy
 * Personnel [EXC: those exempt from PAATC]", A12.3 "Hidden Status is considered the equal of concealment"): hidden Infantry,
 * a Gun's crew among them (the Gun goes with it, A12.2), not one exempt from a PAATC (berserk, Fanatic: `paatc.exempt`). A
 * hidden vehicle takes none and stays hidden (Q&A [VFTT 27 Feb 1999] to A12.15 & A12.2, for a concealed one).
 */
function hiddenPaatcUnits(env: QueryEnv, loc: LocId, side: SideId): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc && isHidden(p) && isInfantry(env, p) && !env.query('paatc.exempt', { unit: p.id }, false))
    .sort(byId);
}

/**
 * Whether the A12.41 choice is put to `side` at `loc` when an enemy vehicle enters it, on a public condition: a "?" stack of
 * that side stands there, or the card lets that side hold a hidden unit or Gun there (`hiddenSpotAmong`), whether one is
 * there or not (A12.1 footnote 18).
 */
const paatcWindowOpens = (env: QueryEnv, loc: LocId, side: SideId): boolean => czShownAt(env, loc, side).length > 0 || hiddenSpotAmong(env, side, [loc]);

/** A vehicle counts as "unbroken" for "?" loss unless it has no crew left to see with (A12.1). */
const unbrokenVehicle = (env: QueryEnv, ms: MoveState) =>
  ms.units.some((u) => {
    const v = env.state.pieces[u];
    return !!v && isVehicleDef(defOf(env, v)) && v.tags['wreck'] !== true && v.tags['abandoned'] !== true && v.tags['crewless'] !== true;
  });

/**
 * A12.41: an unbroken vehicle entering a concealed enemy's Location (not by Bypass or along a woods-road) makes the
 * concealed Personnel there reveal themselves voluntarily or take one combined PAATC: the lowest Morale Level among
 * them, the DRM of the best unpinned Good Order leader present; a Dummy stack at Morale Level 7. Failed: all pinned and
 * revealed. The choice is the PAATC window, opened on a public condition (`paatcWindowOpens`): where a "?" stack is, real or
 * Dummy alike, and where the card lets the side hold hidden units, whether any is there or not.
 *
 * Hidden Personnel there are among those concealed Personnel (A12.3): a voluntary reveal or a failed PAATC reveals them (and
 * pins them, for the failure); a passed PAATC leaves them hidden (Q&A [K33-ML] to A12.41: "HIP"). Exempt hidden units are
 * left out unannounced (the same Q&A). With nobody to take it (no "?" stack, no hidden Personnel subject to it) the window
 * closes with nothing rolled; a hidden unit's PAATC dice are the rules' own disclosure that something was there.
 */
export function vehicleEntersCz(ctx: Ctx, ms: MoveState, loc: LocId) {
  const enemy = otherSide(ctx.state, ctx.state.attacker)!;
  // A 5/8" Dummy stack moving as a vehicle is no vehicle and calls for no PAATC; but where anything would take one, the
  // DEFENDER's demand has removed it already (`concealedVehicleDemand`), so here nothing is there to take it, and the window
  // still opens as it would for the vehicle it claims to be.
  const dummyMover = !!movingDummyVehicle(ctx);
  if (!(unbrokenVehicle(ctx, ms) || dummyMover) || !paatcWindowOpens(ctx, loc, enemy)) return;
  const vehicle = ms.units.find((u) => isVehicleDef(defOf(ctx, pieceOf(ctx, u)))) ?? ms.units[0]!;
  // Concealed Personnel only: a concealed vehicle there takes no PAATC and keeps its "?" (Q&A [VFTT 27 Feb 1999] to A12.15 &
  // A12.2). A stack of concealed vehicles alone is asked as any "?" stack is, and its answer and dice change nothing.
  const stack = czAt(ctx, loc, enemy).length > 0;
  const all = realConcealedAt(ctx, loc, enemy);
  const real = all.filter((p) => isInfantry(ctx, p));
  const hidden = hiddenPaatcUnits(ctx, loc, enemy);
  const vehiclesOnly = !real.length && all.length > 0;
  const choice = askCzWindow(ctx, enemy, { window: 'paatc', loc, stacks: stack ? [loc] : [], units: hidden.map((p) => p.id), fallback: { yes: false } });
  if (dummyMover) return;
  if (choice.yes) {
    if (real.length) dropConcealment(ctx, real.map((p) => p.id), 'voluntary');
    else if (stack && !vehiclesOnly) removeDummyStack(ctx, loc, enemy, 'voluntary');
    for (const p of hidden) revealUnit(ctx, p.id, 'voluntary');
    return;
  }
  if (!stack && !hidden.length) return;
  const takers = [...real, ...hidden];
  const morale = takers.length ? Math.min(...takers.map((p) => ctx.query('unit.morale', { unit: p.id }, mmc(ctx, p)?.morale ?? smc(ctx, p)?.morale ?? 7))) : DUMMY_MORALE;
  const leaders = takers.filter((p) => smc(ctx, p) && isGoodOrder(ctx, p) && p.tags['pinned'] !== true && (smc(ctx, p)!.leadership ?? 0) !== 0);
  const drm = takers.length && leaders.length ? Math.min(...leaders.map((l) => smc(ctx, l)!.leadership ?? 0)) : 0;
  // Labelled alike for a real and a Dummy stack, and for hidden units: the opponent reads the dice and the outcome only.
  const roll = ctx.roll(`Combined PAATC vs ${vehicle}`);
  noteOriginalDr(ctx, roll, 'TC', enemy);
  const passed = roll.total + drm <= morale;
  ctx.emit('asl.cz.paatc', { loc, side: enemy, vehicle, passed });
  if (passed || (vehiclesOnly && !hidden.length)) return;
  for (const p of takers) ctx.proc<(c: Ctx, id: PieceId) => void>(MP.pin)(ctx, p.id);
  if (real.length) dropConcealment(ctx, real.map((p) => p.id), 'paatc');
  else if (stack && !vehiclesOnly) removeDummyStack(ctx, loc, enemy, 'paatc');
  for (const p of hidden) revealUnit(ctx, p.id, 'paatc');
}

// ---------------------------------------------------------------- A10.533 rout and "?"

/**
 * A10.533: a router entering a concealed unit's Location makes one concealed non-Dummy unit there Known by Random
 * Selection, repulsing the router (its RtPh ends where it was). Hidden units there go beneath a "?" first (A12.15); with
 * Dummies only, the "?" are removed and the rout goes on. True: the entry is refused.
 */
/** The routers repulsed in a resolution (A10.533: "wherein the routing unit must end its RtPh"): no window as their rout ends. */
const repulsed = new WeakMap<object, Set<PieceId>>();
function routEntersCz(ctx: Ctx, unit: PieceId, hex: HexId): boolean {
  const p = ctx.state.pieces[unit];
  if (!p) return false;
  const enemy = otherSide(ctx.state, p.side)!;
  const loc = hex as LocId;
  const hidden = Object.values(ctx.state.pieces).filter((q) => q.side === enemy && q.loc.kind === 'hex' && locKey(q.loc) === loc && isHidden(q) && isCzUnit(ctx, q));
  if (!czAt(ctx, loc, enemy).length && !hidden.length) return false;
  if (hidden.length) hiddenBeneathCz(ctx, loc, enemy);
  if (!realConcealedAt(ctx, loc, enemy).length) {
    removeDummyStack(ctx, loc, enemy, 'detected');
    return false;
  }
  detect(ctx, loc, enemy);
  settle(ctx, loc, enemy);
  ctx.emit('asl.cz.repulsed', { unit, loc });
  repulsed.set(ctx, new Set([...(repulsed.get(ctx) ?? []), unit]));
  return true;
}

/**
 * The hidden units of `side` (Infantry, a Gun's crew with its Gun, a vehicle: A12.3 "Hidden Status is considered the equal of
 * concealment") that may give up HIP in the RtPh "to affect an enemy unit during that unit's RtPh" (A12.32): those on the map,
 * unbroken, with a LOS to one of `locs`. The owner's own units and the routers' Locations (public) decide it.
 */
function hiddenInterdictors(env: QueryEnv, side: SideId, locs: LocId[]): PieceId[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && isHidden(p) && isCzUnit(env, p) && !isBroken(p) && locs.some((l) => hasLos(env, locKey(p.loc as never), l)))
    .map((p) => p.id)
    .sort();
}

/**
 * The forfeits chosen in an Interdict window (A10.533 "by becoming Known (i.e., by forfeiting its concealment)"): a "?" stack's
 * real units lose their "?" (a Dummy stack is removed); a hidden unit is first placed beneath a "?" (A12.32 "sacrifice its
 * hidden status and become concealed"; A12.31 "or if placed on board voluntarily") and then forfeits it. True when a real unit
 * became Known.
 */
function interdictForfeit(ctx: Ctx, side: SideId, choice: CzChoice, stacks: LocId[], units: PieceId[]): boolean {
  let made = false;
  for (const loc of (choice.locs ?? []).filter((l) => stacks.includes(l))) {
    const real = realConcealedAt(ctx, loc, side);
    if (real.length) {
      dropConcealment(ctx, real.map((p) => p.id), 'voluntary');
      made = true;
    } else if (czAt(ctx, loc, side).length) removeDummyStack(ctx, loc, side, 'voluntary');
  }
  // The "?" a hidden unit comes out beneath is forfeited at once: no force-out pair is asked about for it (A12.14).
  forcing.add(ctx);
  try {
    for (const id of (choice.units ?? []).filter((u) => units.includes(u))) {
      const p = ctx.state.pieces[id];
      if (!p || !isHidden(p) || p.loc.kind !== 'hex') continue;
      revealBeneathCz(ctx, p, 'hipAct');
      dropConcealment(ctx, [id], 'voluntary');
      made = true;
    }
  } finally {
    forcing.delete(ctx);
  }
  return made;
}

/**
 * A10.533: "A concealed unit can possibly claim Interdiction or force a routing unit to alter its route by becoming Known ...
 * during that RtPh while in the LOS of the routing unit"; A12.32: "A hidden unit may sacrifice its hidden status and become
 * concealed ... to affect an enemy unit during that unit's RtPh". The Interdict window at the start of a side's rout step,
 * opened on a public condition: a broken unit of that side is in the LOS of an enemy "?" stack, or of a Location where the card
 * lets the enemy hold a hidden unit or Gun (whether one is there or not, A12.1 footnote 18). The stacks and hidden units chosen
 * forfeit their concealment.
 */
export function interdictWindow(ctx: Ctx, side: SideId) {
  const enemy = otherSide(ctx.state, side);
  if (!enemy) return;
  const key = `${ctx.state.turn}:${ctx.state.attacker}:${side}`;
  if (stateOf(ctx).rtph === key) return;
  const broken = Object.values(ctx.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && isInfantry(ctx, p) && isBroken(p))
    .map((p) => locKey(p.loc as never));
  const stacks = czLocs(ctx, enemy).filter((loc) => czAt(ctx, loc, enemy).length && broken.some((b) => hasLos(ctx, loc, b)));
  setState(ctx, { rtph: key });
  if (!stacks.length && !broken.some((b) => hiddenOfferPublic(ctx, enemy, b))) return;
  const units = hiddenInterdictors(ctx, enemy, broken);
  const choice = askCzWindow(ctx, enemy, { window: 'interdict', stacks, units, fallback: { locs: [], units: [] } });
  interdictForfeit(ctx, enemy, choice, stacks, units);
}

/**
 * The Interdict window as each router's rout ends (Q&A [K33] to A10.5 & A12.3: a HIP unit may drop HIP after a broken unit has
 * declared its rout done, and "It must rout further if it can; otherwise, it must Surrender or be eliminated for Failure to
 * Rout"; waiting until a second unit begins its rout does not eliminate the first). Opened on a public condition: the router
 * stands in the LOS of an enemy "?" stack, or of a Location where the card lets the enemy hold a hidden unit or Gun; never for
 * a router repulsed by a "?" (A10.533: it "must end its RtPh" there). True when a real enemy unit became Known.
 */
function routEndWindow(ctx: Ctx, unit: PieceId): boolean {
  const p = ctx.state.pieces[unit];
  if (!p || p.loc.kind !== 'hex' || repulsed.get(ctx)?.has(unit)) return false;
  const enemy = otherSide(ctx.state, p.side);
  if (!enemy) return false;
  const at = locKey(p.loc);
  const stacks = czLocs(ctx, enemy).filter((loc) => czAt(ctx, loc, enemy).length && hasLos(ctx, loc, at));
  if (!stacks.length && !hiddenOfferPublic(ctx, enemy, at)) return false;
  const units = hiddenInterdictors(ctx, enemy, [at]);
  const choice = askCzWindow(ctx, enemy, { window: 'interdict', loc: at, stacks, units, fallback: { locs: [], units: [] } });
  return interdictForfeit(ctx, enemy, choice, stacks, units);
}

// ---------------------------------------------------------------- A11.19 Close Combat

/** A CC Location: a concealed unit there shows its Strength Factor (A11.19), so it is drawn for the other side. */
const inCcLocation = (env: QueryEnv, p: Piece): boolean => {
  if (env.state.phase !== 'CCPh' || p.loc.kind !== 'hex') return false;
  const loc = locKey(p.loc);
  return Object.values(env.state.pieces).some((e) => e.side !== p.side && e.loc.kind === 'hex' && locKey(e.loc) === loc && isInfantry(env, e) && !isHidden(e));
};

/**
 * The start of a Location's CC (A11.19): hidden units there are placed beneath a "?"; "Dummy units are automatically
 * removed prior to attack designation"; every concealed unit "must reveal its Strength Factor" (shown, keeping its "?").
 */
export function ccStart(ctx: Ctx, loc: LocId) {
  for (const side of ctx.state.sides) {
    const hidden = Object.values(ctx.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc && isHidden(p) && isCzUnit(ctx, p));
    if (hidden.length) hiddenBeneathCz(ctx, loc, side);
  }
  for (const side of ctx.state.sides) {
    if (isDummyStack(ctx, loc, side)) removeDummyStack(ctx, loc, side, 'cc');
    for (const p of realConcealedAt(ctx, loc, side)) ctx.emit('asl.cz.shown', { loc, side, def: p.defId, reason: 'cc' });
  }
}

export { isVisibleTo };

/**
 * A12.15 Detection at a step into a Location (`detectionOnEntry`), installed among the core rules so that it comes after
 * a minefield's exit attack (B28.41: the stack leaves the minefield hex first) and before a hidden unit's own bounce.
 */
export const aslCzDetectModule: RuleModule = {
  id: 'asl.czDetect',
  ref: 'ASLRB A12.15',
  install(r) {
    r.procedure<MoveEnterFn>(MOVE_ENTER, (next) => (ctx, ms, to, cost, woods, extra) => {
      const r = concealmentActive(ctx) ? detectionOnEntry(ctx, ms, to, cost) : 'on';
      if (r === 'done') return;
      // The SMC revealed alone is overrun: the OVR NTC and the entry at double the MF (A12.15, A4.15).
      if (r === 'ovr') return ovrEnter(ctx, alive(ctx, moveState(ctx) ?? ms), to, 2 * cost, woods, extra, ovrTarget(ctx, to)!, (c, m, t, k, w, x) => next?.(c, m, t, k, w, x));
      next?.(ctx, ms, to, cost, woods, extra);
    });
    r.event<{ loc: LocId; smc: PieceId }>({ type: 'asl.cz.ovr', apply() {} });
    r.action<CzOvrAction>({
      type: 'cz.ovr',
      decisionKinds: [CZ_OVR_DECISION],
      legal: () => [{ type: 'cz.ovr', ovr: false } as CzOvrAction, { type: 'cz.ovr', ovr: true } as CzOvrAction],
      validate: (_env, a) => (typeof a.ovr === 'boolean' ? null : 'Overrun or go back'),
      resolve: () => {
        throw new Error('answered through the suspended resolution');
      },
    });
    // Unanswered: no OVR, the stack is forced back (A12.15).
    r.autoResolver({ id: 'asl.cz.ovr.timeout', decisionKind: CZ_OVR_DECISION, resolve: (_env, _d, reason) => (reason === 'timeout' ? { type: 'cz.ovr', ovr: false } : null) });
  },
};

export const NO_CONCEALMENT_MODULE = 'no-concealment';
/**
 * A scenario special rule some cards carry: no "?" is placed or gained (A12.12 and A12.121 do not apply). The full ASL
 * test beds that test other rules carry it, so their positions are those the other rules were tested on.
 */
export const aslNoConcealmentModule: RuleModule = {
  id: 'asl.noConcealment',
  requires: ['asl.concealment'],
  install(r) {
    r.contribute({ id: 'asl.noConcealment.active', query: 'concealment.active', layer: 900, apply: () => false });
  },
};
