import type { Action, Ctx, Decision, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { askCaptureChoiceNow } from './capture';
import { byId, otherSide, personnelAt, swHeldBy } from '../common/pieces';
import { adjacentLocs, hexOfLoc, isAt, isGroundLoc, locExists, locOf, locationAt, type LocId } from '../common/location';
import { advanceTerms } from '../sk1/advance';
import { CONTROL_UPDATED, controlDenies, controlGains, storedControl, type ControlUpdatedFn } from '../sk1/scenario';
import {
  CCP,
  CC_DECLARE,
  applyCcAttack,
  ccAfterAttacks,
  ccAmbushDue,
  ccFieldPromotion,
  ccNextArrange,
  ccOdds,
  ccStateOf,
  type CcAttack,
  type CcAttackPlan,
  type CcFn,
  type CcRollOut,
  type CcRunFn,
  type CcRunItem,
  type CcThen,
  type ResolveCcAttackFn,
} from '../sk1/closeCombat';
import { knownEnemyAt } from '../sk1/known';
import { P as MP, eliminate, type FlushFn, type RandomSelectFn } from '../sk1/morale';
import { T, inMelee, isBroken, isCx, isPinned, mmc, pieceOf, ppOf, restack, setTags, smc, stackedOn } from '../sk1/status';
import { inPlay } from '../sk1/terrain';
import { hiddenGunsAt, hiddenUnitsAt, revealHex, revealUnit } from '../sk2/hip';
import { hexName, pieceLabel } from '../labels';
import { ccHoldings, ccSwLoss } from './closeCombat';
import { isDisrupted } from './disruption';
import { minefieldAt } from './fortifications';
import { mineAttack } from './mines';
import { onWire, wireArrive } from './wire';

/**
 * Full ASL Withdrawal from Melee, Infiltration and Ambush Withdrawal (ASLRB A11.2, A11.21, A11.22, A11.41, A11.16, A4.43,
 * A10.4, A18.12, B28.411), on top of the shared CC module's Location steps.
 *
 * Each Location's CC (A11.12) here runs:
 * 1. The announcement (A11.2 "by announcing its intention to do so (ATTACKER first) at the start of the CCPh prior to both
 *    sides' declaration of CC attacks in that Location"; A11.14 the solo SMC; A11.3 never cancelled): each side with a unit
 *    engaged in the Melee since the CCPh began (not a newcomer: Q&A to A11.2; the K4 example "If this were the first round of
 *    CC rather than Melee, the leader could not attempt to Withdraw"), not pinned nor Disrupted, or with a SMC that must
 *    announce his solo attack status, ATTACKER first. A broken unit in it must attempt to Withdraw (A11.16) and is entered at
 *    once. The SW a withdrawer keeps are within its IPC (A11.21; Q&A to A4.42 & A11.21: a SMC withdrawing with his MMC adds
 *    his IPC); the rest is dropped in the Location (A4.43 "at the start of a CCPh ... in order to Withdraw"; A10.4).
 * 2. The leaders' arrangement, the Ambush drs and the declarations (shared).
 * 3. The attacks, one roll at a time (A11.22: "The simultaneous nature of CC is momentarily suspended following an Original
 *    CC DR of 2/12"): the ATTACKER's, then the DEFENDER's, each as planned before any was resolved (A11.12 "even if those
 *    units have been eliminated, Reduced, or captured"), a Field Promotion made on its roll (A18.12). After an Original 2 the
 *    units that made the attack (and the leader it created, Q&A to A15.4 & A18.12), and after an Original 12 every unit of
 *    the other side in the Location (the K4 example: "who can now choose to Withdraw either or both squads before making an
 *    attack"), may withdraw at once, unless eliminated or pinned; every result rolled so far is applied first (Q&A to A11.22:
 *    a Reduced DEFENDER withdraws as the HS; an ATTACKER whose 2 eliminated every enemy keeps Control). A unit that leaves is
 *    taken out of every attack not yet rolled, which keeps its other units' strengths and DRM ("the 5-2-7 attacks both at 1:1
 *    odds with the same DRM as before").
 * 4. The end of the Location's CC: each announced withdrawer that was neither eliminated nor Reduced withdraws (A11.2), unit by
 *    unit, its destination chosen then (Q&A to A11.21: "The 4-6-7 can withdraw first and perhaps be eliminated. The 9-2 and
 *    548 can then withdraw to the same or a different Location, but they must withdraw"); the ambusher's Infantry may
 *    withdraw "after resolving all CC attacks by and against it, but only before Melee occurs" (A11.41); Street Fighters may
 *    return to the Location they came from (A11.8).
 *
 * A withdrawal enters an adjacent Location Accessible under APh conditions, CX where the advance would make it so (A4.72),
 * never one "currently occupied by a Known enemy unit" (A11.21); into a hidden enemy's Location it is eliminated, and one of
 * the hidden units there (by Random Selection) is placed on the map (A11.21; the G5 example's HIP AT Gun and crew). Mines
 * attack it leaving and entering a minefield hex (B28.41, B28.411 "and those withdrawing from CC").
 *
 * A11.16: a broken unit (not Disrupted) that began the CCPh in Melee and is still in it at the end of that CCPh is
 * eliminated for Failure to Rout; a broken unit first caught in CC this CCPh survives to the next (the J2 example).
 */

export const ASL_CC = 'asl.cc';
export const CC_ANNOUNCE = 'ccAnnounce';
export const CC_WITHDRAW = 'ccWithdraw';

export interface CcAnnouncement {
  /** Withdrawers and the SW each keeps; `defId`/`wounds` as announced (a Reduced or wounded one does not withdraw, A11.2). */
  withdraw: Record<PieceId, { keep: PieceId[]; defId: string; wounds: number }>;
  /** Broken units bound to Withdraw (A11.16): entered at once, never stood down. */
  forced: PieceId[];
  /** SMC announced to attack alone (A11.14). */
  solo: PieceId[];
  /** Sides that have finished announcing. */
  done: SideId[];
}
interface RunItem extends CcRunItem {
  total?: number;
  dice?: number[];
  applied?: boolean;
  skipped?: boolean;
}
interface RunState {
  hex: LocId;
  mode: 'batch' | 'each';
  items: RunItem[];
  next: number;
  then: CcThen;
}
/** A withdrawal choice under way. */
export interface CcPending {
  hex: LocId;
  side: SideId;
  reason: 'infiltration' | 'end';
  /** Infiltration: the Original DR, and the units that may withdraw. */
  dr?: number;
  units?: PieceId[];
}
export interface AslCcState {
  /** The Locations in Melee as the CCPh began (A11.2 "engaged in Melee"; A11.16). */
  meleeStart: LocId[];
  ann: Record<LocId, CcAnnouncement>;
  run?: RunState;
  pending?: CcPending;
  /** Sides done with the end-of-Location withdrawals of the current Location. */
  endDone?: SideId[];
}
export const aslCcState = (env: QueryEnv) => env.state.ext[ASL_CC] as AslCcState | undefined;
const put = (ctx: Ctx, f: (s: AslCcState) => AslCcState) => ctx.emit('asl.cc.state', { state: f(aslCcState(ctx) ?? { meleeStart: [], ann: {} }) });

/** Why a unit withdraws: announced (A11.2), bound by A11.16, Infiltration (A11.22), Ambush Withdrawal (A11.41). */
export type WithdrawReason = 'announced' | 'broken' | 'infiltration' | 'ambush' | 'street';
export interface CcWithdrewEvent {
  from: LocId;
  to: LocId;
  units: PieceId[];
  reason: WithdrawReason;
  /** `hidden`: eliminated in a hidden enemy unit's Location (A11.21); `mines`: stopped by a minefield exit attack. */
  outcome: 'withdrew' | 'hidden' | 'mines';
  revealed?: PieceId[];
  dropped?: PieceId[];
}
export interface CcAnnouncedEvent {
  hex: LocId;
  side: SideId;
  withdraw: PieceId[];
  forced: PieceId[];
  solo: PieceId[];
  dropped: PieceId[];
}

// ---------------------------------------------------------------------------------------------------- who and what

const isInfantry = (env: QueryEnv, p: Piece) => !!(mmc(env, p) || smc(env, p));
const annAt = (env: QueryEnv, loc: LocId) => aslCcState(env)?.ann[loc];
const wounds = (p: Piece) => Number(p.tags[T.wounds] ?? 0);

/** Whether a unit was engaged in the Melee of its Location as the CCPh began: not a newcomer advanced in (A11.2, A11.15). */
export function engagedInMelee(env: QueryEnv, p: Piece): boolean {
  const st = aslCcState(env);
  const loc = locOf(env.state, p);
  return !!st && !!loc && st.meleeStart.includes(loc) && p.tags[T.advancedInto] !== loc && isInfantry(env, p);
}

/** Why `unit` may not attempt to Withdraw from Melee this CCPh, or null (A11.2). */
export function withdrawalIneligible(env: QueryEnv, p: Piece): string | null {
  if (!isInfantry(env, p)) return 'Only Infantry withdraw from Melee (ASLRB A11.2)';
  if (p.tags['berserk'] === true) return 'Berserk: may never Withdraw from Melee (ASLRB A11.2)';
  const loc = locOf(env.state, p);
  if (loc && p.tags[T.advancedInto] === loc) return 'Advanced into this CC this Player Turn: no Withdrawal before the next Player Turn (ASLRB A11.2; Q&A)';
  if (!engagedInMelee(env, p)) return 'Not engaged in Melee: Withdrawal is from a Melee (ASLRB A11.2)';
  if (isDisrupted(p)) return 'Disrupted: may never Withdraw from Melee (ASLRB A11.2)';
  if (isPinned(p)) return 'Pinned: may not Withdraw from Melee (ASLRB A11.2)';
  return null;
}

/** Whether `unit` withdraws (announced or bound) from the Location it is in now. */
export function isWithdrawing(env: QueryEnv, unit: PieceId): boolean {
  const p = env.state.pieces[unit];
  const loc = p && locOf(env.state, p);
  return !!loc && !!annAt(env, loc)?.withdraw[unit];
}
export const isSoloAnnounced = (env: QueryEnv, unit: PieceId): boolean => {
  const p = env.state.pieces[unit];
  const loc = p && locOf(env.state, p);
  return !!loc && !!annAt(env, loc)?.solo.includes(unit);
};

/** Whether the CC of `loc` may have the DEFENDER designate first: an Ambush dr is due, or a vehicle makes it sequential. */
const ambushOrSequential = (env: QueryEnv, loc: LocId) => ccAmbushDue(env, loc as HexId) || env.query('cc.sequential', { hex: loc as HexId }, false);

/** Whether a SMC must announce his solo attack status now to attack alone (A11.14; see `soloMustAnnounce`). */
function soloCapable(env: QueryEnv, p: Piece, loc: LocId): boolean {
  if (!smc(env, p) || isBroken(p)) return false;
  if (!personnelAt(env, loc, p.side).some((x) => x.id !== p.id && mmc(env, x))) return false;
  return p.side !== env.state.attacker || ambushOrSequential(env, loc);
}

/** IPC of a unit (A4.42; CX takes one off). */
const ipcOf = (env: QueryEnv, id: PieceId) => env.query('unit.ipc', { unit: id }, 0);
const pp = (env: QueryEnv, ids: PieceId[]) => ids.reduce((n, w) => n + ppOf(env, pieceOf(env, w)), 0);

/**
 * The IPC a withdrawer may carry: its own, and for a MMC the IPC of the SMC withdrawing with it (Q&A to A4.42 & A11.21: a
 * SMC "adds his IPC 1"); `pool`: with every SMC stacked on it, for the check made before the riders are announced.
 */
function poolIpc(env: QueryEnv, unit: PieceId, riders: PieceId[]): number {
  return ipcOf(env, unit) + riders.reduce((n, r) => n + ipcOf(env, r), 0);
}
const ridersOf = (env: QueryEnv, m: Piece) => (mmc(env, m) ? personnelAt(env, locOf(env.state, m)!, m.side).filter((x) => smc(env, x) && stackedOn(env, x) === m.id).map((x) => x.id) : []);

/** Every largest set of a unit's SW within `ipc` PP (each set no other fitting set contains). */
export function keepOptions(env: QueryEnv, unit: PieceId, ipc: number): PieceId[][] {
  const ws = swHeldBy(env.state, unit).map((w) => w.id).sort();
  const fits: PieceId[][] = [];
  for (let m = 0; m < 1 << ws.length; m++) {
    const set = ws.filter((_, i) => m & (1 << i));
    if (pp(env, set) <= ipc) fits.push(set);
  }
  return fits.filter((a) => !fits.some((b) => b.length > a.length && a.every((x) => b.includes(x))));
}

/** The SW a broken unit keeps by default (A10.4: it abandons what exceeds its IPC): the heaviest first that fit. */
function defaultKeep(env: QueryEnv, unit: PieceId): PieceId[] {
  const ipc = poolIpc(env, unit, []);
  const ws = swHeldBy(env.state, unit).sort((a, b) => ppOf(env, b) - ppOf(env, a) || byId(a, b));
  const keep: PieceId[] = [];
  let used = 0;
  for (const w of ws) if (used + ppOf(env, w) <= ipc) {
    keep.push(w.id);
    used += ppOf(env, w);
  }
  return keep.sort();
}

/** Why a unit may not be announced as `as` now, or null. */
export function announceIllegal(env: QueryEnv, side: SideId, a: { unit: PieceId; as: 'withdraw' | 'solo' | 'stand'; keep?: PieceId[] }): string | null {
  const hex = ccStateOf(env)?.hex;
  const ann = hex ? annAt(env, hex) : undefined;
  if (!hex || !ann) return 'No Close Combat announcement now';
  const p = env.state.pieces[a.unit];
  if (!p || p.side !== side || !isAt(p, hex) || !isInfantry(env, p)) return 'Choose one of your units in this Close Combat';
  if (a.as === 'stand') {
    if (ann.forced.includes(a.unit)) return 'Broken in Melee: must attempt to Withdraw (ASLRB A11.16)';
    if (!ann.withdraw[a.unit] && !ann.solo.includes(a.unit)) return 'Nothing announced for it';
    return null;
  }
  if (a.as === 'solo') {
    if (!soloCapable(env, p, hex)) return smc(env, p) ? 'Only a SMC sharing his Location with a friendly MMC announces a solo attack, before the opponent designates (ASLRB A11.14)' : 'Only a SMC attacks alone (ASLRB A11.14)';
    if (ann.solo.includes(a.unit)) return 'Already announced to attack alone';
    if (ann.forced.includes(a.unit)) return 'Broken in Melee: must attempt to Withdraw (ASLRB A11.16)';
    return null;
  }
  const why = withdrawalIneligible(env, p);
  if (why) return why;
  const held = swHeldBy(env.state, a.unit).map((w) => w.id);
  const keep = a.keep ?? held;
  if (keep.some((w) => !held.includes(w))) return 'It may keep only SW it possesses';
  const pool = poolIpc(env, a.unit, mmc(env, p) ? ridersOf(env, p) : []);
  if (pp(env, keep) > pool) return `A withdrawing unit carries no more than its IPC (${pool} PP here): drop a SW (ASLRB A11.21, A4.43)`;
  return null;
}

/** A side's announcement as a whole: every withdrawing group within its IPC (A11.21), or why not. */
function announcementIllegal(env: QueryEnv, hex: LocId, side: SideId): string | null {
  const ann = annAt(env, hex);
  if (!ann) return null;
  for (const [unit, w] of Object.entries(ann.withdraw)) {
    const p = env.state.pieces[unit];
    if (!p || p.side !== side || !isAt(p, hex)) continue;
    if (smc(env, p) && stackedOn(env, p) && ann.withdraw[stackedOn(env, p)!]) continue;
    const riders = mmc(env, p) ? ridersOf(env, p).filter((r) => ann.withdraw[r]) : [];
    const carried = [w.keep, ...riders.map((r) => ann.withdraw[r]!.keep)].flat();
    const ipc = poolIpc(env, unit, riders);
    if (pp(env, carried) > ipc) return `${pieceLabel(env, p)} withdraws with ${pp(env, carried)} PP, over its IPC of ${ipc}: keep fewer SW (ASLRB A11.21)`;
  }
  return null;
}

/** What a side may announce in a Location: its units with their current status and what each may do. */
export interface AnnounceOption {
  unit: PieceId;
  status: 'withdraw' | 'solo' | 'stand';
  forced: boolean;
  /** Why it may not Withdraw, or null; its keep options when it may. */
  withdraw: string | null;
  keeps: PieceId[][];
  /** Why it may not announce a solo attack, or null. */
  solo: string | null;
}
export function announceOptions(env: QueryEnv, side: SideId): AnnounceOption[] {
  const hex = ccStateOf(env)?.hex;
  const ann = hex ? annAt(env, hex) : undefined;
  if (!hex || !ann) return [];
  return personnelAt(env, hex, side)
    .sort(byId)
    .map((p) => {
      const pool = poolIpc(env, p.id, mmc(env, p) ? ridersOf(env, p) : []);
      const withdraw = withdrawalIneligible(env, p);
      return {
        unit: p.id,
        status: ann.withdraw[p.id] ? 'withdraw' : ann.solo.includes(p.id) ? 'solo' : 'stand',
        forced: ann.forced.includes(p.id),
        withdraw,
        keeps: withdraw ? [] : keepOptions(env, p.id, pool),
        solo: announceIllegal(env, side, { unit: p.id, as: 'solo' }),
      } as AnnounceOption;
    });
}

/** Whether a side has anything to decide in the announcement (A11.2, A11.14): a choice, not only a bound unit. */
function hasAnnounceChoice(env: QueryEnv, hex: LocId, side: SideId): boolean {
  return announceOptions(env, side).some((o) => (!o.forced && (!o.withdraw || !o.solo)) || (o.forced && o.keeps.length > 1));
}

// ---------------------------------------------------------------------------------------------------- the withdrawal itself

/** The units that go with `unit` when it withdraws: a MMC takes the SMC withdrawing with it (Q&A to A11.21). */
function withdrawGroup(env: QueryEnv, unit: PieceId, announced: boolean): PieceId[] {
  const p = pieceOf(env, unit);
  const loc = locOf(env.state, p)!;
  if (!mmc(env, p) || !announced) return [unit];
  const ann = annAt(env, loc);
  return [unit, ...ridersOf(env, p).filter((r) => !!ann?.withdraw[r])].sort();
}

/**
 * Why `units` (one withdrawing group) may not withdraw into `to`, or null (A11.21): an adjacent Location Accessible under
 * APh conditions (enemy presence ignored), CX if the advance would make it so but never for a unit already CX there
 * (Q&A to A4.72 & A11.21), not "currently occupied by a Known enemy unit", nor barred to an advance by a rule of its own
 * (a Blaze, a pillbox, Wire held on top, a Fortified Building Location).
 */
export function withdrawIllegal(env: QueryEnv, units: PieceId[], to: LocId): string | null {
  const first = env.state.pieces[units[0]!];
  const from = first && locOf(env.state, first);
  if (!first || !from) return 'Not on the map';
  const side = first.side;
  if (!locExists(env, to) || !inPlay(env, hexOfLoc(to))) return 'Not a Location in play';
  if (!adjacentLocs(env, from).includes(to)) return 'A withdrawal enters an adjacent Location (ASLRB A11.21)';
  if (knownEnemyAt(env, to, side).some((e) => e.tags['wreck'] !== true)) return `${hexName(env, to)} holds a Known enemy unit: no withdrawal into it (ASLRB A11.21)`;
  for (const t of advanceTerms(env, units, to)) {
    if (!Number.isFinite(t.cost)) return `${pieceLabel(env, pieceOf(env, t.unit))} cannot enter ${hexName(env, to)} (ASLRB A11.21: Accessible under APh conditions)`;
    if (t.cx && isCx(pieceOf(env, t.unit))) return `${pieceLabel(env, pieceOf(env, t.unit))} is CX: no withdrawal into a Location that would make it CX (ASLRB A4.72, A11.21)`;
  }
  return env.query('advance.illegal', { units, to, side }, null);
}

/** The Locations a group may withdraw into, with whether each makes one of them CX. */
export function withdrawDestinations(env: QueryEnv, units: PieceId[]): { to: LocId; cx: boolean }[] {
  const first = env.state.pieces[units[0]!];
  const from = first && locOf(env.state, first);
  if (!from) return [];
  return [...adjacentLocs(env, from)]
    .sort()
    .filter((to) => !withdrawIllegal(env, units, to))
    .map((to) => ({ to, cx: advanceTerms(env, units, to).some((t) => t.cx) }));
}
/** The adjacent Locations a group may not withdraw into, each with why (for the greyed choices). */
export function refusedWithdrawals(env: QueryEnv, units: PieceId[]): { to: LocId; why: string }[] {
  const first = env.state.pieces[units[0]!];
  const from = first && locOf(env.state, first);
  if (!from) return [];
  return [...adjacentLocs(env, from)].sort().flatMap((to) => {
    const why = locExists(env, to) && inPlay(env, hexOfLoc(to)) ? withdrawIllegal(env, units, to) : null;
    return why ? [{ to, why }] : [];
  });
}

/** Move a withdrawing group into `to` (A11.21, B28.41, B26.4). */
function withdrawUnits(ctx: Ctx, units: PieceId[], to: LocId, reason: WithdrawReason, keep?: PieceId[]) {
  const first = pieceOf(ctx, units[0]!);
  const side = first.side;
  const from = locOf(ctx.state, first)!;
  const fromHex = hexOfLoc(from);
  const toHex = hexOfLoc(to);
  // An Infiltration or Ambush withdrawer drops what is over its IPC as it goes (A11.21).
  const dropped: PieceId[] = [];
  if (keep) for (const u of units) for (const w of swHeldBy(ctx.state, u).sort(byId)) if (!keep.includes(w.id)) {
    ctx.emit('piece.moved', { id: w.id, loc: locationAt(from) });
    dropped.push(w.id);
  }
  // Withdrawing after its Infiltration or Ambush DR eliminated every enemy unit in the Location, the side keeps Control
  // of it (Q&A to A11.2 & A26.11): taken now, as the CC counter holds the Location's Control until the CC is over.
  const takes =
    (reason === 'infiltration' || reason === 'ambush') &&
    units.some((u) => controlGains(ctx, pieceOf(ctx, u), isGroundLoc(from) ? 'hex' : 'location', null)) &&
    !Object.values(ctx.state.pieces).some((p) => p.side !== side && isAt(p, from) && controlDenies(ctx, p, isGroundLoc(from) ? 'hex' : 'location', null));
  if (takes) {
    const prev = storedControl(ctx);
    ctx.emit('sk1.control', { state: isGroundLoc(from) ? { ...prev, hexes: { ...prev.hexes, [fromHex]: side } } : { ...prev, locations: { ...(prev.locations ?? {}), [from]: side } } });
    ctx.proc<ControlUpdatedFn>(CONTROL_UPDATED)(ctx);
  }
  let movers = [...units].sort();
  const was = new Map(movers.map((u) => [u, { broken: isBroken(pieceOf(ctx, u)), pinned: isPinned(pieceOf(ctx, u)) }]));
  const stuck = (u: PieceId) => {
    const p = ctx.state.pieces[u];
    return !p || p.loc.kind !== 'hex' || (isBroken(p) && !was.get(u)!.broken) || (isPinned(p) && !was.get(u)!.pinned);
  };
  // Mines attack a unit leaving a minefield hex, then entering one (B28.41, B28.411, B28.412 EX).
  if (toHex !== fromHex && isGroundLoc(from) && minefieldAt(ctx, fromHex)) {
    mineAttack(ctx, { hex: fromHex, units: movers, way: 'exit', by: 'advance' });
    const left = movers.filter(stuck);
    movers = movers.filter((u) => !left.includes(u));
    if (!movers.length) {
      ctx.emit('asl.cc.withdrew', { from, to, units: [...units].sort(), reason, outcome: 'mines', ...(dropped.length ? { dropped } : {}) } satisfies CcWithdrewEvent);
      return;
    }
  }
  // Into a hidden enemy's Location: eliminated, and one hidden unit there is placed on the map (A11.21).
  const hiddenUnits = hiddenUnitsAt(ctx, toHex, side).filter((p) => isAt(p, to));
  const hiddenGuns = hiddenGunsAt(ctx, toHex, side).filter((p) => locOf(ctx.state, p) === to || (p.loc.kind === 'held' && hiddenUnits.some((u) => u.id === (p.loc as { by: PieceId }).by)));
  if (hiddenUnits.length || hiddenGuns.length) {
    for (const u of movers) eliminate(ctx, u, `withdrew into ${hexName(ctx, to)}, where a hidden enemy unit was (ASLRB A11.21)`);
    ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
    const before = new Set(Object.values(ctx.state.pieces).filter((p) => p.tags['hip'] === true).map((p) => p.id));
    if (hiddenUnits.length) {
      const [pick] = hiddenUnits.length > 1 ? ctx.proc<RandomSelectFn>(MP.randomSelect)(ctx, hiddenUnits.map((p) => p.id), 1, 'hidden unit placed on the map (ASLRB A11.21)') : [hiddenUnits[0]!.id];
      revealUnit(ctx, pick!, 'withdrawal');
    } else revealHex(ctx, toHex, side, 'withdrawal', to);
    const revealed = [...before].filter((id) => ctx.state.pieces[id]?.tags['hip'] !== true).sort();
    ctx.emit('asl.cc.withdrew', { from, to, units: movers, reason, outcome: 'hidden', revealed, ...(dropped.length ? { dropped } : {}) } satisfies CcWithdrewEvent);
    return;
  }
  const terms = new Map(advanceTerms(ctx, movers, to).map((t) => [t.unit, t]));
  restack(ctx, movers);
  for (const u of movers) {
    ctx.emit('piece.moved', { id: u, loc: locationAt(to) });
    if (terms.get(u)?.cx && !isCx(pieceOf(ctx, u))) setTags(ctx, u, { [T.cx]: true });
  }
  if (isGroundLoc(to)) wireArrive(ctx, movers, toHex);
  ctx.emit('asl.cc.withdrew', { from, to, units: movers, reason, outcome: 'withdrew', ...(dropped.length ? { dropped } : {}) } satisfies CcWithdrewEvent);
  if (toHex !== fromHex && isGroundLoc(to) && minefieldAt(ctx, toHex)) {
    mineAttack(ctx, { hex: toHex, units: movers, way: 'enter', by: 'advance' });
    ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
  }
}

// ---------------------------------------------------------------------------------------------------- withdrawal choices

/** The units that may (or must) withdraw now, by group leader, for the decision on top. */
export interface WithdrawCandidate {
  unit: PieceId;
  /** The units that go with it. */
  group: PieceId[];
  must: boolean;
  reason: WithdrawReason;
  /** A Street Fighter returns only to the Location it came from (A11.8). */
  only?: LocId;
  /** Its SW sets within the IPC, when it must leave some behind as it goes (Infiltration, Ambush Withdrawal). */
  keeps?: PieceId[][];
}

const streetFrom = (env: QueryEnv, p: Piece): LocId | null => env.query('cc.streetFrom', { unit: p.id }, null);

/** The withdrawal candidates of `side` for a decision of kind `kind` (the decision on top, or the declaration's Ambush Withdrawal). */
export function withdrawCandidates(env: QueryEnv, d: Decision | undefined): WithdrawCandidate[] {
  const cc = ccStateOf(env);
  const st = aslCcState(env);
  const hex = cc?.hex;
  if (!d || !cc || !st || !hex) return [];
  const side = d.owner;
  // A11.41 before CC: the ambusher, while it declares its attacks and before any is resolved.
  if (d.kind === CC_DECLARE) {
    if (cc.step !== 'ambusher' || cc.ambusher !== side) return [];
    return personnelAt(env, hex, side)
      .filter((p) => freeToGo(env, p))
      .sort(byId)
      .map((p) => ({ unit: p.id, group: [p.id], must: false, reason: 'ambush' as const, ...keepsOf(env, p) }));
  }
  if (d.kind !== CC_WITHDRAW || !st.pending || st.pending.side !== side) return [];
  if (st.pending.reason === 'infiltration') {
    return (st.pending.units ?? [])
      .map((u) => env.state.pieces[u])
      .filter((p): p is Piece => !!p && isAt(p, hex) && freeToGo(env, p))
      .sort(byId)
      .map((p) => ({ unit: p.id, group: [p.id], must: false, reason: 'infiltration' as const, ...keepsOf(env, p) }));
  }
  return endCandidates(env, hex, side);
}

/** A unit's SW sets within its IPC, when what it carries is over it (an Infiltration or Ambush withdrawer drops the rest). */
function keepsOf(env: QueryEnv, p: Piece): { keeps?: PieceId[][] } {
  const pool = poolIpc(env, p.id, []);
  const held = swHeldBy(env.state, p.id).map((w) => w.id);
  return held.length && pp(env, held) > pool ? { keeps: keepOptions(env, p.id, pool) } : {};
}
/** Free to take an Ambush or Infiltration Withdrawal: "pinned/berserk/Disrupted" units may not (A11.41, A11.2). */
const freeToGo = (env: QueryEnv, p: Piece) => isInfantry(env, p) && !isPinned(p) && !isDisrupted(p) && p.tags['berserk'] !== true;

/** The end of a Location's CC: the announced withdrawers left (A11.2), the ambusher's Infantry (A11.41), Street Fighters (A11.8). */
export function endCandidates(env: QueryEnv, hex: LocId, side: SideId): WithdrawCandidate[] {
  const cc = ccStateOf(env);
  const ann = annAt(env, hex);
  const out: WithdrawCandidate[] = [];
  const taken = new Set<PieceId>();
  const intact = (q: Piece) => {
    const wq = ann?.withdraw[q.id];
    return !!wq && q.defId === wq.defId && wounds(q) <= wq.wounds;
  };
  for (const p of personnelAt(env, hex, side).sort(byId)) {
    // "Any withdrawing unit which is not eliminated/reduced/captured in the CCPh successfully withdraws" (A11.2).
    if (!intact(p)) continue;
    // A SMC withdrawing with his MMC goes with it (Q&A to A11.21), unless his MMC no longer withdraws.
    const on = smc(env, p) ? stackedOn(env, p) : null;
    if (on && intact(pieceOf(env, on))) continue;
    const group = withdrawGroup(env, p.id, true).filter((u) => intact(pieceOf(env, u)));
    group.forEach((u) => taken.add(u));
    out.push({ unit: p.id, group, must: true, reason: ann!.forced.includes(p.id) ? 'broken' : 'announced' });
  }
  if (cc?.ambusher === side) {
    for (const p of personnelAt(env, hex, side).sort(byId)) if (!taken.has(p.id) && freeToGo(env, p)) out.push({ unit: p.id, group: [p.id], must: false, reason: 'ambush', ...keepsOf(env, p) });
  }
  for (const p of personnelAt(env, hex, side).sort(byId)) {
    const from = streetFrom(env, p);
    if (!from || taken.has(p.id) || out.some((c) => c.unit === p.id)) continue;
    // "If broken or pinned or on top of Wire, they would not be returned" (A11.8; the F4 and I5 examples).
    if (isBroken(p) || isPinned(p) || onWire(p)) continue;
    out.push({ unit: p.id, group: [p.id], must: false, reason: 'street', only: from });
  }
  return out;
}

/** A candidate's legal destinations now. */
export function candidateDestinations(env: QueryEnv, c: WithdrawCandidate): { to: LocId; cx: boolean }[] {
  const all = withdrawDestinations(env, c.group);
  return c.only ? all.filter((x) => x.to === c.only) : all;
}

/** Why the decision may not end with the remaining units staying: a bound unit with somewhere to go. */
function stayIllegal(env: QueryEnv, d: Decision): string | null {
  const must = withdrawCandidates(env, d).filter((c) => c.must && candidateDestinations(env, c).length > 0);
  if (!must.length) return null;
  return `${pieceLabel(env, pieceOf(env, must[0]!.unit))} must withdraw (ASLRB ${must[0]!.reason === 'broken' ? 'A11.16' : 'A11.2'}): choose its Location`;
}

type WithdrawAction = Action & { unit: PieceId; to: LocId; keep?: PieceId[] };
function withdrawActionIllegal(env: QueryEnv, a: WithdrawAction, d: Decision): string | null {
  const c = withdrawCandidates(env, d).find((x) => x.unit === a.unit);
  if (!c) return d.kind === CC_DECLARE ? 'Only the ambushing Infantry may decline the CC by withdrawing, before it is resolved (ASLRB A11.41)' : 'That unit may not withdraw now';
  if (c.only && a.to !== c.only) return `A Street Fighter returns only to ${hexName(env, c.only)}, the Location it came from (ASLRB A11.8)`;
  if (c.keeps) {
    if (!a.keep) return 'Choose the SW it keeps: it carries no more than its IPC (ASLRB A11.21)';
    if (!c.keeps.some((k) => k.length === a.keep!.length && k.every((x) => a.keep!.includes(x)))) return 'It carries no more than its IPC (ASLRB A11.21)';
  } else if (a.keep) return 'It keeps what it carries';
  return withdrawIllegal(env, c.group, a.to);
}

function withdrawLegal(env: QueryEnv, d: Decision): Omit<WithdrawAction, 'side' | 'decisionId'>[] {
  const out: Omit<WithdrawAction, 'side' | 'decisionId'>[] = [];
  for (const c of withdrawCandidates(env, d))
    for (const dest of candidateDestinations(env, c)) for (const keep of c.keeps ?? [undefined]) out.push({ type: 'cc.withdraw', unit: c.unit, to: dest.to, ...(keep ? { keep } : {}) });
  return out;
}

// ---------------------------------------------------------------------------------------------------- the attacks, one roll at a time

/** Take units that have left the Location out of a planned attack (A11.22): the strengths left, the DRM as declared. */
function replan(env: QueryEnv, hex: LocId, it: RunItem): RunItem | null {
  // In the Location's CC: there, or across its pillbox (B30.6).
  const inCc = (p: Piece) => isAt(p, hex) || env.query('cc.across', { hex: hex as HexId, unit: p.id }, false);
  const here = (u: PieceId) => !!env.state.pieces[u] && env.state.pieces[u]!.loc.kind === 'hex' && inCc(env.state.pieces[u]!);
  // A unit eliminated by an attack already applied still attacks (A11.12 "even if those units have been eliminated");
  // only one that withdrew is out of it.
  const gone = (u: PieceId) => {
    const p = env.state.pieces[u];
    return !!p && p.loc.kind === 'hex' && !inCc(p);
  };
  const attackers = it.at.attackers.filter((u) => !gone(u));
  const targets = it.at.targets.filter((u) => here(u));
  if (!attackers.length || !targets.length) return null;
  if (attackers.length === it.at.attackers.length && targets.length === it.at.targets.length) return it;
  if (!it.plan) return { ...it, at: { ...it.at, attackers, targets } };
  const fp = it.plan.fp;
  if (!fp) return { ...it, at: { ...it.at, attackers, targets } };
  const attack = fp.attack.filter(([u]) => attackers.includes(u));
  const defense = fp.defense.filter(([u]) => targets.includes(u));
  const odds = ccOdds(env, attack.reduce((n, [, f]) => n + f, 0), defense.reduce((n, [, f]) => n + f, 0));
  if (!odds) return null;
  const targetDrm = it.plan.targetDrm ? Object.fromEntries(Object.entries(it.plan.targetDrm).filter(([t]) => targets.includes(t))) : undefined;
  // A leader gone from an attack takes his direction with him.
  const lostLeader = it.at.attackers.some((u) => !attackers.includes(u) && !!smc(env, pieceOf(env, u)));
  const drm = lostLeader ? env.query('cc.drm', { hex: hex as HexId, attackers, targets, side: it.side }, 0) : it.plan.drm;
  const plan: CcAttackPlan = {
    ...it.plan,
    attackers,
    targets,
    attackFp: attack.reduce((n, [, f]) => n + f, 0),
    defenseFp: defense.reduce((n, [, f]) => n + f, 0),
    odds,
    drm,
    fp: { ...fp, attack, defense },
    ...(targetDrm && Object.keys(targetDrm).length ? { targetDrm } : { targetDrm: undefined }),
  };
  if (!plan.targetDrm) delete plan.targetDrm;
  return { ...it, at: { ...it.at, attackers, targets }, plan };
}

/** Apply a rolled attack of a simultaneous CC (with A11.13), once. */
function applyRolled(ctx: Ctx, it: RunItem) {
  if (it.applied || it.total === undefined || !it.plan) return;
  const before = ccHoldings(ctx, it.plan.targets);
  const kill = applyCcAttack(ctx, { side: it.side, plan: it.plan, roll: { total: it.total } });
  ccSwLoss(ctx, it.side, before, { dice: it.dice ?? [], ...(kill !== undefined ? { kill } : {}) } as CcRollOut);
  it.applied = true;
}

/** The units that may withdraw after an Original 2 or 12 (A11.22), or none. */
function infiltrators(env: QueryEnv, hex: LocId, it: RunItem, total: number, created: PieceId[]): { side: SideId; units: PieceId[] } | null {
  const free = (p: Piece | undefined): p is Piece => !!p && isAt(p, hex) && isInfantry(env, p) && !isPinned(p) && !isDisrupted(p);
  if (total === 2) {
    const units = [...new Set([...it.at.attackers, ...created])].map((u) => env.state.pieces[u]).filter(free);
    return units.length ? { side: it.side, units: units.map((p) => p.id).sort() } : null;
  }
  if (total === 12) {
    // "Any Infantry/Cavalry unit(s) attacked by an Original 12": an attack on a vehicle attacks no Infantry.
    if (!it.at.targets.some((t) => isInfantry(env, pieceOf(env, t)))) return null;
    const side = otherSide(env.state, it.side);
    const units = personnelAt(env, hex, side).filter(free);
    return units.length ? { side, units: units.map((p) => p.id).sort() } : null;
  }
  return null;
}

/** Roll the step's attacks on from where it stopped; pause for an Infiltration choice; then on to `then`. */
/** Resume the one-at-a-time attacks after a decision taken during them. */
export const CC_RESUME_RUN = 'asl.cc.resumeRun';
function stepRun(ctx: Ctx) {
  const st = aslCcState(ctx)!;
  const run = st.run!;
  const hex = run.hex;
  const items = run.items.map((x) => ({ ...x }));
  const save = (next: number) => put(ctx, (s) => ({ ...s, run: { ...run, items, next } }));
  const inCcph = ctx.state.phase === 'CCPh' && !ccStateOf(ctx)?.mph;
  for (let i = run.next; i < items.length; i++) {
    const r = replan(ctx, hex, items[i]!);
    if (!r) {
      items[i] = { ...items[i]!, skipped: true };
      continue;
    }
    items[i] = r;
    const it = items[i]!;
    const sideBefore = new Set(personnelAt(ctx, hex, it.side).map((p) => p.id));
    let total: number;
    if (run.mode === 'batch') {
      const roll = ctx.roll(`CC ${it.side} in ${hex}`);
      const rolled = { side: it.side, at: it.at, plan: it.plan!, roll };
      const others = items.filter((x, j) => j !== i && x.plan && !x.applied).map((x) => x as { side: SideId; at: CcAttack; plan: CcAttackPlan });
      ccFieldPromotion(ctx, rolled, others);
      items[i] = { ...it, at: rolled.at, plan: rolled.plan, total: roll.total, dice: [...roll.dice] };
      total = roll.total;
    } else {
      const out = ctx.proc<ResolveCcAttackFn>(CCP.resolveAttack)(ctx, it.side, it.at);
      items[i] = { ...it, applied: true, ...(out ? { total: out.dice.reduce((a, b) => a + b, 0), dice: [...out.dice] } : {}) };
      total = items[i]!.total ?? 0;
      // A capture at the Kill Number in a sequential CC: the defender's choice before the next attack (A20.22, A11.3).
      if (askCaptureChoiceNow(ctx, 'run')) {
        save(i + 1);
        return;
      }
    }
    if (!inCcph || (total !== 2 && total !== 12)) continue;
    // Every result rolled so far is applied before anyone leaves (Q&A to A11.22).
    for (const x of items.slice(0, i + 1)) applyRolled(ctx, x);
    const created = personnelAt(ctx, hex, it.side).filter((p) => !sideBefore.has(p.id) && smc(ctx, p)).map((p) => p.id);
    const inf = infiltrators(ctx, hex, items[i]!, total, created);
    if (!inf) continue;
    save(i + 1);
    put(ctx, (s) => ({ ...s, pending: { hex, side: inf.side, reason: 'infiltration', dr: total, units: inf.units } }));
    ctx.emit('asl.cc.infiltration', { hex, side: inf.side, dr: total, units: inf.units });
    ctx.pushDecision({ kind: CC_WITHDRAW, owner: inf.side, deadlineClass: 'turn', data: { hex, reason: 'infiltration', dr: total } });
    return;
  }
  for (const x of items) applyRolled(ctx, x);
  ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
  put(ctx, (s) => {
    const { run: _r, ...rest } = s;
    return rest;
  });
  ccAfterAttacks(ctx, run.then);
}

// ---------------------------------------------------------------------------------------------------- the end of a Location

function endStep(ctx: Ctx, next: CcFn) {
  const cc = ccStateOf(ctx)!;
  const hex = cc.hex!;
  const st = aslCcState(ctx)!;
  for (const side of [ctx.state.attacker, otherSide(ctx.state, ctx.state.attacker)]) {
    if (st.endDone?.includes(side)) continue;
    if (endCandidates(ctx, hex, side).length === 0) continue;
    put(ctx, (s) => ({ ...s, pending: { hex, side, reason: 'end' } }));
    ctx.emit('sk1.cc.state', { state: { ...ccStateOf(ctx)!, step: 'withdraw' } });
    ctx.pushDecision({ kind: CC_WITHDRAW, owner: side, deadlineClass: 'turn', data: { hex, reason: 'end' } });
    return;
  }
  put(ctx, (s) => {
    const { pending: _p, endDone: _e, ...rest } = s;
    return rest;
  });
  next(ctx);
}

/** A withdrawal decision is over: back to the attacks (Infiltration) or on through the end of the Location. */
function closePending(ctx: Ctx) {
  const st = aslCcState(ctx)!;
  const p = st.pending!;
  ctx.popDecision();
  if (p.reason === 'infiltration') {
    put(ctx, (s) => {
      const { pending: _p, ...rest } = s;
      return rest;
    });
    stepRun(ctx);
    return;
  }
  put(ctx, (s) => ({ ...s, endDone: [...(s.endDone ?? []), p.side] }));
  ctx.proc<CcFn>(CCP.endLocation)(ctx);
}

// ---------------------------------------------------------------------------------------------------- the announcement

function nextAnnounce(ctx: Ctx) {
  const hex = ccStateOf(ctx)!.hex!;
  const ann = annAt(ctx, hex)!;
  for (const side of [ctx.state.attacker, otherSide(ctx.state, ctx.state.attacker)]) {
    if (ann.done.includes(side)) continue;
    if (!hasAnnounceChoice(ctx, hex, side)) {
      finishAnnounce(ctx, hex, side);
      continue;
    }
    ctx.emit('sk1.cc.state', { state: { ...ccStateOf(ctx)!, step: 'announce' } });
    ctx.pushDecision({ kind: CC_ANNOUNCE, owner: side, deadlineClass: 'turn', data: { hex } });
    return;
  }
  if (ccStateOf(ctx)!.step === 'announce') ctx.emit('sk1.cc.state', { state: { ...ccStateOf(ctx)!, step: 'arrange' } });
  ccNextArrange(ctx);
}

/** A side's announcement made (public, A11.2 "announcing"): what it will not carry is dropped there (A4.43, A10.4). */
function finishAnnounce(ctx: Ctx, hex: LocId, side: SideId) {
  const ann = annAt(ctx, hex)!;
  const dropped: PieceId[] = [];
  const withdraw: PieceId[] = [];
  for (const [unit, w] of Object.entries(ann.withdraw).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const p = ctx.state.pieces[unit];
    if (!p || p.side !== side) continue;
    withdraw.push(unit);
    for (const sw of swHeldBy(ctx.state, unit).sort(byId)) if (!w.keep.includes(sw.id)) {
      ctx.emit('piece.moved', { id: sw.id, loc: { ...locationAt(hex), ...(p.loc.kind === 'hex' && p.loc.pos ? { pos: p.loc.pos } : {}) } });
      dropped.push(sw.id);
    }
  }
  const solo = ann.solo.filter((u) => ctx.state.pieces[u]?.side === side);
  put(ctx, (s) => ({ ...s, ann: { ...s.ann, [hex]: { ...s.ann[hex]!, done: [...s.ann[hex]!.done, side] } } }));
  if (withdraw.length || solo.length || dropped.length) ctx.emit('asl.cc.announced', { hex, side, withdraw, forced: ann.forced.filter((u) => withdraw.includes(u)), solo, dropped } satisfies CcAnnouncedEvent);
}

// ---------------------------------------------------------------------------------------------------- the module

export const aslWithdrawalModule: RuleModule = {
  id: 'asl.withdrawal',
  ref: 'ASLRB A11.2, A11.21, A11.22, A11.41, A11.16, A4.43, A18.12',
  summary: 'Withdrawal from Melee (announced, -2 per attack, destination at the end of the Location), Infiltration on an Original 2/12, Ambush Withdrawal, broken units bound to withdraw.',
  requires: ['sk1.cc', 'asl.cc', 'asl.mines', 'asl.wire', 'asl.disruption'],
  install(r) {
    r.procedure<CcFn>(CC_RESUME_RUN, () => (ctx) => stepRun(ctx));
    r.event<{ state: AslCcState | null }>({
      type: 'asl.cc.state',
      apply(d, p) {
        if (p.state) d.ext[ASL_CC] = p.state;
        else delete d.ext[ASL_CC];
      },
    });
    r.event<CcWithdrewEvent>({ type: 'asl.cc.withdrew', apply() {} });
    r.event<CcAnnouncedEvent>({ type: 'asl.cc.announced', apply() {} });
    r.event<{ hex: LocId; side: SideId; dr: number; units: PieceId[] }>({ type: 'asl.cc.infiltration', apply() {} });
    r.event<{ hex: LocId; units: PieceId[] }>({ type: 'asl.cc.failureToRout', apply() {} });

    r.contribute({ id: 'asl.wd.withdrawing', query: 'cc.withdrawing', ref: 'ASLRB A11.2', apply: (v, { unit }, env) => v || isWithdrawing(env, unit) });
    r.contribute({ id: 'asl.wd.solo', query: 'cc.solo', ref: 'ASLRB A11.14', apply: (v, { unit }, env) => v || isSoloAnnounced(env, unit) });
    r.contribute({ id: 'asl.wd.engaged', query: 'cc.engaged', ref: 'ASLRB A11.2, A11.15', apply: (v, { unit }, env) => (aslCcState(env) ? !!env.state.pieces[unit] && engagedInMelee(env, pieceOf(env, unit)) : v) });

    // The Locations in Melee as the CCPh begins (before the shared CC start asks for the first Location).
    r.on<{ phase: string }>({
      id: 'asl.wd.start',
      event: 'turn.phaseStarted',
      priority: -1,
      handler(ctx, ev) {
        if (ev.payload.phase !== 'CCPh') return;
        const meleeStart = Object.entries(ctx.state.hexMarkers).filter(([, m]) => m['melee'] === true).map(([h]) => h).sort();
        ctx.emit('asl.cc.state', { state: { meleeStart, ann: {} } });
      },
    });
    // A11.16: a broken unit (not Disrupted: A19.12's own elimination follows) that began the CCPh in Melee and is still
    // held in it at the end of the CCPh is eliminated "for Failure to Rout"; one first caught this CCPh waits for the next.
    r.on<{ phase: string }>({
      id: 'asl.wd.failureToRout',
      event: 'turn.phaseEnded',
      priority: -1,
      handler(ctx, ev) {
        if (ev.payload.phase !== 'CCPh') return;
        const doomed = Object.values(ctx.state.pieces)
          .filter((p) => p.loc.kind === 'hex' && isBroken(p) && !isDisrupted(p) && engagedInMelee(ctx, p) && inMelee(ctx, locOf(ctx.state, p)))
          .sort(byId);
        const locs = [...new Set(doomed.map((p) => locOf(ctx.state, p)!))].sort();
        for (const loc of locs) ctx.emit('asl.cc.failureToRout', { hex: loc, units: doomed.filter((p) => locOf(ctx.state, p) === loc).map((p) => p.id) });
        for (const p of doomed) eliminate(ctx, p.id, 'broken and unable to Withdraw from Melee: Failure to Rout (ASLRB A11.16)');
        if (doomed.length) {
          ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
          for (const loc of locs)
            if (ctx.state.hexMarkers[loc]?.['melee'] && !ctx.query('cc.meleeHolds', { hex: loc as HexId }, false)) ctx.emit('hex.marker', { hex: loc, key: 'melee', value: null });
        }
      },
    });
    // The CCPh's record goes with it (after A19.12's Disrupted elimination, which reads it).
    r.on<{ phase: string }>({
      id: 'asl.wd.end',
      event: 'turn.phaseEnded',
      priority: 10,
      handler(ctx, ev) {
        if (ev.payload.phase === 'CCPh' && aslCcState(ctx)) ctx.emit('asl.cc.state', { state: null });
      },
    });

    // ---------------------------------------------------------------- 1. the announcement
    r.procedure<CcFn>(CCP.startLocation, (next) => (ctx) => {
      const cc = ccStateOf(ctx);
      if (ctx.state.phase !== 'CCPh' || cc?.mph || !cc?.hex || !aslCcState(ctx)) return next!(ctx);
      const hex = cc.hex;
      const forced: PieceId[] = [];
      const withdraw: CcAnnouncement['withdraw'] = {};
      for (const p of personnelAt(ctx, hex).sort(byId)) {
        if (!isBroken(p) || withdrawalIneligible(ctx, p)) continue;
        forced.push(p.id);
        withdraw[p.id] = { keep: defaultKeep(ctx, p.id), defId: p.defId, wounds: wounds(p) };
      }
      put(ctx, (s) => ({ ...s, ann: { ...s.ann, [hex]: { withdraw, forced, solo: [], done: [] } }, endDone: [] }));
      nextAnnounce(ctx);
    });
    r.action<Action & { unit: PieceId; as: 'withdraw' | 'solo' | 'stand'; keep?: PieceId[] }>({
      type: 'cc.announce',
      decisionKinds: [CC_ANNOUNCE],
      legal(env, d) {
        const out: { type: 'cc.announce'; unit: PieceId; as: 'withdraw' | 'solo' | 'stand'; keep?: PieceId[] }[] = [];
        for (const o of announceOptions(env, d.owner)) {
          const cur = annAt(env, ccStateOf(env)!.hex!)!.withdraw[o.unit]?.keep;
          if (!o.withdraw) for (const keep of o.keeps) if (o.status !== 'withdraw' || !cur || cur.join() !== keep.join()) out.push({ type: 'cc.announce', unit: o.unit, as: 'withdraw', keep });
          if (!o.solo) out.push({ type: 'cc.announce', unit: o.unit, as: 'solo' });
          if (o.status !== 'stand' && !o.forced) out.push({ type: 'cc.announce', unit: o.unit, as: 'stand' });
        }
        return out.filter((a) => !announceIllegal(env, d.owner, a));
      },
      validate: (env, a, d) => announceIllegal(env, d.owner, a),
      resolve(ctx, a) {
        const hex = ccStateOf(ctx)!.hex!;
        const p = pieceOf(ctx, a.unit);
        put(ctx, (s) => {
          const cur = s.ann[hex]!;
          const withdraw = { ...cur.withdraw };
          let solo = cur.solo.filter((u) => u !== a.unit);
          if (a.as === 'withdraw') withdraw[a.unit] = { keep: [...(a.keep ?? swHeldBy(ctx.state, a.unit).map((w) => w.id))].sort(), defId: p.defId, wounds: wounds(p) };
          else delete withdraw[a.unit];
          if (a.as === 'solo') solo = [...solo, a.unit].sort();
          return { ...s, ann: { ...s.ann, [hex]: { ...cur, withdraw, solo } } };
        });
      },
    });
    r.action<Action>({
      type: 'cc.announced',
      decisionKinds: [CC_ANNOUNCE],
      legal: (env, d) => (announcementIllegal(env, ccStateOf(env)?.hex ?? '', d.owner) ? [] : [{ type: 'cc.announced' }]),
      validate: (env, _a, d) => announcementIllegal(env, ccStateOf(env)?.hex ?? '', d.owner),
      resolve(ctx, _a, d) {
        ctx.popDecision();
        finishAnnounce(ctx, ccStateOf(ctx)!.hex!, d.owner);
        nextAnnounce(ctx);
      },
    });
    // A clock running out stands everyone it may (the bound units go as entered).
    r.autoResolver({
      id: 'asl.wd.announce-timeout',
      decisionKind: CC_ANNOUNCE,
      resolve(env, d, reason) {
        if (reason !== 'timeout') return null;
        const hex = ccStateOf(env)?.hex;
        if (hex && announcementIllegal(env, hex, d.owner)) {
          const stand = announceOptions(env, d.owner).find((o) => o.status === 'withdraw' && !o.forced);
          if (stand) return { type: 'cc.announce', unit: stand.unit, as: 'stand' };
        }
        return { type: 'cc.announced' };
      },
    });

    // ---------------------------------------------------------------- 3. the attacks
    r.procedure<CcRunFn>(CCP.runAttacks, (next) => (ctx, items, then) => {
      const cc = ccStateOf(ctx);
      if (!aslCcState(ctx) || !cc?.hex) return next!(ctx, items, then);
      // Each attack's plan stays as it was made: the rolls follow one at a time (A11.22).
      const mode = then.kind === 'simultaneous' ? 'batch' : 'each';
      const run: RunState = { hex: cc.hex, mode, items: items.map((x) => ({ side: x.side, at: x.at, ...(x.plan ? { plan: x.plan } : {}) })), next: 0, then };
      put(ctx, (s) => ({ ...s, run }));
      stepRun(ctx);
    });

    // ---------------------------------------------------------------- 4. the end of the Location
    r.procedure<CcFn>(CCP.endLocation, (next) => (ctx) => {
      const cc = ccStateOf(ctx);
      if (ctx.state.phase !== 'CCPh' || cc?.mph || !cc?.hex || !aslCcState(ctx)) return next!(ctx);
      endStep(ctx, next!);
    });

    // ---------------------------------------------------------------- the withdrawal choices
    r.action<WithdrawAction>({
      type: 'cc.withdraw',
      decisionKinds: [CC_WITHDRAW, CC_DECLARE],
      legal: (env, d) => withdrawLegal(env, d),
      validate: (env, a, d) => withdrawActionIllegal(env, a, d),
      resolve(ctx, a, d) {
        const c = withdrawCandidates(ctx, d).find((x) => x.unit === a.unit)!;
        withdrawUnits(ctx, c.group, a.to, c.reason, a.keep);
        if (d.kind === CC_DECLARE) return;
        // On to the next unit, or done when nobody is left to choose.
        if (withdrawLegal(ctx, d).length === 0) closePending(ctx);
      },
    });
    r.action<Action>({
      type: 'cc.stay',
      decisionKinds: [CC_WITHDRAW],
      legal: (env, d) => (stayIllegal(env, d) ? [] : [{ type: 'cc.stay' }]),
      validate: (env, _a, d) => stayIllegal(env, d),
      resolve(ctx) {
        closePending(ctx);
      },
    });
    // One bound unit with one Location to go to, and nothing else to choose: it goes there. A clock running out sends
    // the bound units to their first Location and keeps the rest.
    r.autoResolver({
      id: 'asl.wd.withdraw-auto',
      decisionKind: CC_WITHDRAW,
      resolve(env, d, reason) {
        const legal = withdrawLegal(env, d);
        const stay = !stayIllegal(env, d);
        if (reason === 'timeout') return stay ? { type: 'cc.stay' } : (legal[0] ?? null);
        if (!stay && legal.length === 1) return legal[0]!;
        if (stay && legal.length === 0) return { type: 'cc.stay' };
        return null;
      },
    });
  },
};
