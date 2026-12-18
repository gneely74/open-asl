import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { freshId } from './freshId';
import { GAME_SETTLE_END, type GameSettleEndFn } from '../common/turn';
import { RP, type FieldPromotionFn } from '../sk1/rally';
import { byId, defOf, hasLeftMap, isVehicleDef, otherSide, personnelAt, statics, swHeldBy } from '../common/pieces';
import { locOf, locationAt, type LocId } from '../common/location';
import { casualties } from '../sk1/scenario';
import { isKnownTo } from '../sk1/known';
import { P as MP, type CasualtyFn, type FailMcFn } from '../sk1/morale';
import { T, gun, isBroken, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { dropConcealment } from '../sk4/concealment';
import { isConcealed } from '../sk4/status';

/**
 * Prisoners (ASLRB A20): the prisoner piece, its Guard, the Unarmed unit, and the Victory Condition value of a capture.
 *
 * - A20.5: a captured Personnel unit is exchanged for a white Unarmed counter of its size (a crew becomes an Unarmed HS,
 *   A20.51) placed above its captor, the Guard; a captured SMC keeps his own counter, Morale and leadership. Here a
 *   prisoner's Location is `{ kind: 'guarded', by }`: it moves with its Guard, and is in no rule's "units in a Location"
 *   (it is not Known, A12.11 Index "Known Enemy Unit": "non-prisoner"; it does not affect rout, A20.5; it is not armed for
 *   Control, A26.11; it never overstacks, A20.51; a CC attack against a Guard does not affect it, A20.54).
 * - A20.51: a Guard guards prisoners of total US# (A1.6: SMC 1, HS/crew 2, squad 3) up to five times its own.
 * - A20.5: should the Guard be eliminated, a unit capable of accepting their transfer takes it on at once (Good Order,
 *   armed, with the capacity: A4.431's transfer); with no enemy unit left in their Location they are no longer prisoners,
 *   free Unarmed units moved by their owner; what an insufficient Guard cannot hold is freed the same way.
 * - Index "Armed": a Personnel unit is armed unless an Unarmed counter not possessing a functioning SW; a leader is armed
 *   unless a prisoner (A1.11 Q&A).
 * - A20.54: a prisoner or Unarmed unit that fails a MC is not broken: it suffers Casualty Reduction instead.
 * - A26.222: the captor receives the unit's CVP at capture; "If it is no longer captured, these CVP are immediately
 *   lost"; a captured unit later eliminated is worth its normal CVP, double at once when eliminated by an attack of its own
 *   side (A20.54); A20.1: a prisoner "still under guard at the end of a scenario is worth double".
 * The ledger stays append-only: a capture is a 'captured' row, a release a 'released' row taking its CVP back.
 */

export const PRISONER = 'prisoner';
/** The counter a prisoner or Unarmed unit was before its capture (its nationality and size for rearming, A20.551). */
export const WAS_DEF = 'wasDef';
/** The side that abandoned this prisoner (A20.53: its later elimination by that side is a Massacre). */
export const ABANDONED_BY = 'abandonedBy';
/** A prisoner in the act of escape this CCPh (A20.55): not Massacrable (A20.4). */
export const ESCAPING = 'escaping';
export const PRISONERS_EXT = 'asl.prisoners';
export const UNARMED_SQUAD = 'x.unarmed';
export const UNARMED_HS = 'x.unarmedh';

/** A capture in CC this phase, for A20.221: its prisoner as it was, so a void capture can be undone. */
export interface CcCapture {
  loc: LocId;
  prisoner: PieceId;
  captor: SideId;
  was: { defId: string; tags: Piece['tags'] };
  /** A HS taken from a squad (A20.22): the squad's other HS and the squad def, rejoined if the capture is void. */
  half?: { of: PieceId; squad: string };
}
export interface PrisonersState {
  /** Sides that invoked No Quarter (A20.3): enemy units never surrender to them by the RtPh method. */
  noQuarter?: SideId[];
  /** Sides that Massacred (A20.4): every enemy unit's ELR +1, once, at most 6. */
  massacre?: SideId[];
  /** The captures made in the CC Location under way (A20.221), until its end. */
  cc?: CcCapture[];
  /** Hexes that have had their Scrounging DR this MPh (A20.552); off as the MPh ends. */
  scrounged?: string[];
}
/** A captor's choice of Guard among several units able to take the prisoners (A20.5 "captor's choice"). */
export interface GuardChoice {
  id: string;
  side: SideId;
  units: PieceId[];
  candidates: PieceId[];
  /** Where they are (the CC overlay shows the choice in its Location). */
  loc?: LocId;
}
/** An owner's choice between two Green counters to rearm as (A20.551 "a Green or Conscript squad/HS of its size"). */
export interface RearmChoice {
  unit: PieceId;
  options: string[];
}
interface Choices {
  guard?: GuardChoice[];
  rearm?: RearmChoice[];
}
const CHOICES_EXT = 'asl.prisoners.choices';
export const GUARD_CHOICE_DECISION = 'asl.guardChoice';
export const REARM_CHOICE_DECISION = 'asl.rearmChoice';
/** Prisoner interrupts: none is asked while another is on the stack. */
export const PRISONER_INTERRUPTS = ['asl.surrender', 'asl.captureChoice', 'asl.escape', GUARD_CHOICE_DECISION, REARM_CHOICE_DECISION];
export const choicesOf = (env: QueryEnv): Choices => (env.state.ext[CHOICES_EXT] as Choices | undefined) ?? {};
const guardChoiceLive = (env: QueryEnv, g: GuardChoice) => g.units.some((u) => env.state.pieces[u]?.loc.kind === 'guarded') && g.candidates.filter((c) => env.state.pieces[c]?.loc.kind === 'hex').length > 1;
/** Why `to` may not take the prisoners of the choice, or null. */
export function chooseGuardIllegal(env: QueryEnv, g: GuardChoice, to: PieceId): string | null {
  if (!g.candidates.includes(to)) return 'Not a unit that may take them (ASLRB A20.5)';
  const t = env.state.pieces[to];
  if (!t || t.loc.kind !== 'hex' || !isArmedPersonnel(env, t)) return 'It may no longer guard them';
  const moving = g.units.filter((u) => env.state.pieces[u]?.loc.kind === 'guarded' && (env.state.pieces[u]!.loc as { by: PieceId }).by !== to);
  const us = moving.reduce((n, u) => n + usNumber(env, env.state.pieces[u]!), 0);
  return us > guardRoom(env, t) ? `Over its capacity: ${us} US# > ${Math.max(0, guardRoom(env, t))} left (ASLRB A20.51)` : null;
}
/** Ask the captor which of `candidates` guards `units` (more than one able): the units go to the first meanwhile. */
export function queueGuardChoice(ctx: Ctx, side: SideId, units: PieceId[], candidates: PieceId[]) {
  if (candidates.length < 2 || !units.length) return;
  const cur = choicesOf(ctx).guard ?? [];
  if (cur.some((x) => x.units.some((u) => units.includes(u)))) return;
  const at = ctx.state.pieces[candidates[0]!] ? locOf(ctx.state, ctx.state.pieces[candidates[0]!]!) : null;
  ctx.emit('asl.prisoners.choices', { guard: [...cur, { id: freshId(ctx, 'grd'), side, units: [...units].sort(), candidates: [...candidates].sort(), ...(at ? { loc: at } : {}) }] });
}

export const prisonersState = (env: QueryEnv): PrisonersState => (env.state.ext[PRISONERS_EXT] as PrisonersState | undefined) ?? {};
export const putPrisoners = (ctx: Ctx, f: (s: PrisonersState) => PrisonersState) => {
  const next = f(prisonersState(ctx));
  const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))) as PrisonersState;
  ctx.emit('asl.prisoners.state', { state: Object.keys(clean).length ? clean : null });
};

export const CAPTURED_EVENT = 'asl.prisoners.captured';
export const GUARD_EVENT = 'asl.prisoners.guard';
export const FREED_EVENT = 'asl.prisoners.freed';
export const REARMED_EVENT = 'asl.prisoners.rearmed';
export const NO_QUARTER_EVENT = 'asl.prisoners.noQuarter';
export interface CapturedEvent {
  unit: PieceId;
  guard: PieceId;
  /** The counter it was, and the one it is now (an Unarmed counter, or a SMC's own). */
  from: string;
  to: string;
  how: 'surrender' | 'cc' | 'mph';
  /** A surrender to a building secured by Mopping Up (A12.153, A20.23), rather than the RtPh or Disrupted one (A20.21). */
  why?: 'mopUp';
  at: LocId;
  /** Where its Guard stands, when not `at` (a surrender to an adjacent Guard, A20.21): the prisoner is placed there. */
  guardAt?: LocId;
  /** Tags it keeps (a SMC's wounds). */
  tags: Piece['tags'];
}
export interface GuardEvent {
  units: PieceId[];
  guard: PieceId;
  from: PieceId | null;
  why: 'transfer' | 'succession' | 'deploy' | 'combine' | 'choice';
}
export interface FreedEvent {
  unit: PieceId;
  at: LocId;
  why: 'noEnemy' | 'abandoned' | 'excess' | 'escaped' | 'void';
  /** For an abandonment: the side that abandoned it. */
  by?: SideId;
}
export interface RearmedEvent {
  unit: PieceId;
  from: string;
  to: string;
  why: string;
}
export interface NoQuarterEvent {
  side: SideId;
  why: 'refused' | 'massacre' | 'ssr';
}

// ---------------------------------------------------------------------------------------------------- queries

export const isGuarded = (p: Piece): boolean => p.loc.kind === 'guarded';
/** A prisoner: guarded, or abandoned in a Location still holding an enemy unit (A20.5, A20.53). */
export const isPrisoner = (p: Piece): boolean => p.loc.kind === 'guarded' || p.tags[PRISONER] === true;
export const guardOf = (env: QueryEnv, p: Piece): Piece | undefined => (p.loc.kind === 'guarded' ? env.state.pieces[p.loc.by] : undefined);
/** The prisoners directly above `guard`, by id. */
export const prisonersOf = (env: QueryEnv, guard: PieceId): Piece[] => Object.values(env.state.pieces).filter((p) => p.loc.kind === 'guarded' && p.loc.by === guard).sort(byId);
/** Every guarded prisoner, by id. */
export const allPrisoners = (env: QueryEnv): Piece[] => Object.values(env.state.pieces).filter(isGuarded).sort(byId);
/** Where a prisoner is: its Guard's Location; any other piece's own. */
export const prisonerLoc = (env: QueryEnv, p: Piece): LocId | null => {
  const g = guardOf(env, p);
  return g ? locOf(env.state, g) : locOf(env.state, p);
};

/** A white Unarmed counter (A20.5). */
export const isUnarmedDef = (env: QueryEnv, p: Piece): boolean => !!(mmc(env, p) as { unarmed?: true } | undefined)?.unarmed;
const isPersonnel = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);

/**
 * Index "Armed": "any Personnel unit is Armed unless currently represented by an Unarmed counter (A20.54) not possessing a
 * functioning Gun/SW"; a leader is armed unless a prisoner (official Q&A to A1.11).
 */
export function isArmedPersonnel(env: QueryEnv, p: Piece): boolean {
  if (!isPersonnel(env, p) || isPrisoner(p)) return false;
  if (!isUnarmedDef(env, p)) return true;
  return swHeldBy(env.state, p.id).some((w) => w.tags[T.malf] !== true);
}

/** US# (A1.6): SMC 1, crew/HS 2, squad 3. */
export function usNumber(env: QueryEnv, p: Piece): number {
  if (smc(env, p)) return 1;
  const m = mmc(env, p);
  return m?.kind === 'squad' ? 3 : m ? 2 : 0;
}
/** US# a Guard may still take on (A20.51: up to five times its own). */
export const guardRoom = (env: QueryEnv, guard: Piece): number => 5 * usNumber(env, guard) - prisonersOf(env, guard.id).reduce((n, x) => n + usNumber(env, x), 0);
/** The US# its prisoners total. */
export const prisonerUs = (env: QueryEnv, guard: PieceId): number => prisonersOf(env, guard).reduce((n, x) => n + usNumber(env, x), 0);
/** A20.52: a Guard whose US# is less than its prisoners' total. */
export const overCapacity = (env: QueryEnv, guard: Piece): boolean => prisonersOf(env, guard.id).length > 0 && usNumber(env, guard) < prisonerUs(env, guard.id);

/** A unit able to take prisoners on (A20.5 "any armed Personnel unit"; a transfer's taker per A4.431: Good Order, not pinned). */
export function mayGuard(env: QueryEnv, g: Piece, opts: { broken?: boolean } = {}): boolean {
  if (g.loc.kind !== 'hex' || !isArmedPersonnel(env, g) || isVehicleDef(defOf(env, g))) return false;
  if (opts.broken) return true;
  return !isBroken(g) && !isPinned(g);
}

/** The counter a unit becomes when captured: its own for a SMC, an Unarmed counter of its size for an MMC (A20.5, A20.51). */
export function unarmedDefFor(env: QueryEnv, p: Piece): string {
  if (smc(env, p)) return p.defId;
  return mmc(env, p)?.kind === 'squad' ? UNARMED_SQUAD : UNARMED_HS;
}

/** Whether `side` has invoked No Quarter (A20.3): by refusing a surrender, by a Massacre, or by SSR from the start. */
export const noQuarterBy = (env: QueryEnv, side: SideId): boolean =>
  !!prisonersState(env).noQuarter?.includes(side) || statics(env).scenario.ssr.some((s) => s.module === NO_QUARTER_MODULE && (s.params as unknown as NoQuarterParams | undefined)?.side === side);
/** Whether units of `side` face No Quarter (A20.3): their enemy invoked it. */
export const facesNoQuarter = (env: QueryEnv, side: SideId): boolean => noQuarterBy(env, otherSide(env.state, side));
export const massacred = (env: QueryEnv, side: SideId): boolean => !!prisonersState(env).massacre?.includes(side);

// ---------------------------------------------------------------------------------------------------- CVP

/** The CVP the captor holds for `unit` now: its 'captured' rows less its 'released' rows (A26.222). */
export const heldCvp = (env: QueryEnv, unit: PieceId): number =>
  casualties(env)
    .filter((c) => c.unit === unit && (c.kind === 'captured' || c.kind === 'released'))
    .reduce((n, c) => n + c.vp, 0);

/** The normal CVP of a unit as the counter it was (A26.222: "normal VP" while captured; a crew by side record, A20.5). */
export function normalCvp(env: QueryEnv, p: Piece): number {
  const was = p.tags[WAS_DEF] as string | undefined;
  const d = was ? statics(env).counters[was] : defOf(env, p);
  if (!d) return 0;
  if (d.kind === 'squad' || d.kind === 'crew') return 2;
  if (d.kind === 'hs') return 1;
  if (d.kind === 'leader') return 1 + Math.max(0, -d.leadership);
  return 0;
}

function ledger(ctx: Ctx, p: Piece, kind: 'captured' | 'released', vp: number, reason: string, defId = p.defId, double?: 'end') {
  if (!vp) return;
  ctx.emit('sk1.casualty', { unit: p.id, side: p.side, kind, defId, vp, turn: ctx.state.turn, phase: ctx.state.phase, reason, ...(double ? { double } : {}) });
}

// ---------------------------------------------------------------------------------------------------- capture and release

/**
 * Capture `unit` as the prisoner of `guard` (A20.5): its SW abandoned in its Location first (A20.24), exchanged for an
 * Unarmed counter (a SMC keeps his; wounds kept), every other status gone (a captured broken unit is "Rallied", Q&A to
 * A20.5; Disrupted units "remain Disrupted until rallied or captured", A19.12; a captured Fanatic is not Fanatic, Q&A to
 * A10.8 & A20.5), placed above the Guard. CVP to the captor (A26.222).
 */
export function capture(ctx: Ctx, unit: PieceId, guard: PieceId, how: CapturedEvent['how'], why?: CapturedEvent['why']): void {
  const p = pieceOf(ctx, unit);
  const at = locOf(ctx.state, p) ?? locOf(ctx.state, pieceOf(ctx, guard))!;
  for (const w of swHeldBy(ctx.state, unit).sort(byId)) ctx.emit('piece.moved', { id: w.id, loc: p.loc.kind === 'hex' ? { ...p.loc } : locationAt(at) });
  const vp = normalCvp(ctx, p);
  const from = (p.tags[WAS_DEF] as string | undefined) ?? p.defId;
  const to = unarmedDefFor(ctx, p);
  const keep: Piece['tags'] = smc(ctx, p) && p.tags[T.wounds] !== undefined ? { [T.wounds]: p.tags[T.wounds]! } : {};
  // A concealed unit that "becomes ... captured" loses its "?" (A12.121 Case A): its captor, in its Location or beside it,
  // has it in hand, and a prisoner shares only its Guard's "?" (Q&A to A12.121 & A20.5). The loss goes first, so its stack
  // is made whole before the prisoner leaves it.
  if (isConcealed(p) && p.loc.kind === 'hex') dropConcealment(ctx, [unit], 'captured');
  const guardAt = locOf(ctx.state, pieceOf(ctx, guard));
  ctx.emit(CAPTURED_EVENT, { unit, guard, from, to, how, ...(why ? { why } : {}), at, ...(guardAt && guardAt !== at ? { guardAt } : {}), tags: keep } satisfies CapturedEvent);
  // A unit captured again (recaptured) was released before: its CVP go back to the captor.
  ledger(ctx, pieceOf(ctx, unit), 'captured', vp, why === 'mopUp' ? 'surrendered (Mopping Up, ASLRB A12.153)' : how === 'surrender' ? 'surrendered (ASLRB A20.21)' : 'captured (ASLRB A20.22)', from);
}

/** A prisoner set free in `at` (A20.5): Unarmed, its own side's again; the captor's CVP for it lost (A26.222). */
export function free(ctx: Ctx, unit: PieceId, at: LocId, why: FreedEvent['why'], by?: SideId): void {
  const held = heldCvp(ctx, unit);
  ctx.emit(FREED_EVENT, { unit, at, why, ...(by ? { by } : {}) } satisfies FreedEvent);
  if (why !== 'abandoned') ledger(ctx, pieceOf(ctx, unit), 'released', -held, why === 'escaped' ? 'escaped (ASLRB A20.55)' : 'no longer a prisoner (ASLRB A20.5)');
}

/** Put prisoners above `guard` (a transfer, a succession, a Deployment). */
export function setGuard(ctx: Ctx, units: PieceId[], guard: PieceId, why: GuardEvent['why'], from: PieceId | null) {
  if (units.length) ctx.emit(GUARD_EVENT, { units: [...units].sort(), guard, from, why } satisfies GuardEvent);
}

/** The units of `side` in `loc` that may take over prisoners of total `us` US# (A20.5), best room first. */
export function successors(env: QueryEnv, loc: LocId, side: SideId, exclude: PieceId[] = []): Piece[] {
  return personnelAt(env, loc, side)
    .filter((g) => !exclude.includes(g.id) && mayGuard(env, g))
    .sort((a, b) => guardRoom(env, b) - guardRoom(env, a) || byId(a, b));
}

/** Whether an enemy unit of the prisoner's side (other than prisoners) is in `loc`. */
const enemyIn = (env: QueryEnv, loc: LocId, prisonerSide: SideId) => personnelAt(env, loc, otherSide(env.state, prisonerSide)).some((e) => !isPrisoner(e)) || Object.values(env.state.pieces).some((v) => v.side !== prisonerSide && v.loc.kind === 'hex' && isVehicleDef(defOf(env, v)) && v.tags['wreck'] !== true && locOf(env.state, v) === loc);

/**
 * Settle every prisoner after whatever happened (A20.5): a prisoner whose Guard is gone goes to the friendly unit of the
 * Guard there with the most room (several: the one with most room, the captor's best), else stays a prisoner in its
 * Location while an enemy unit is there, else is free; what a Guard cannot hold (A20.51) is freed. Captures of a CC
 * Location under way wait for its end (A20.221).
 */
export function settlePrisoners(ctx: Ctx): void {
  const pending = new Set((prisonersState(ctx).cc ?? []).map((c) => c.prisoner));
  for (const p of allPrisoners(ctx)) {
    if (pending.has(p.id)) continue;
    const cur = ctx.state.pieces[p.id];
    if (!cur || cur.loc.kind !== 'guarded') continue;
    const g = ctx.state.pieces[cur.loc.by];
    // Off the map with their Guard (exited or escorted off a Friendly Board Edge): no Location, nobody to free them; they
    // stay its prisoners for good (A20.53, A26.23).
    if (g && hasLeftMap(g)) continue;
    const gLoc = g ? (g.loc.kind === 'hex' ? locOf(ctx.state, g) : null) : null;
    if (g && gLoc && g.side !== p.side && isArmedPersonnel(ctx, g)) continue;
    // The Guard is gone (eliminated, captured, no longer armed): where it last stood.
    // A Guard itself captured stands with its own Guard.
    const at = gLoc ?? (g?.loc.kind === 'guarded' ? prisonerLoc(ctx, g) : null) ?? (g?.tags['lastHex'] as LocId | undefined) ?? null;
    if (!at) continue;
    const able = successors(ctx, at, g?.side ?? otherSide(ctx.state, p.side)).filter((x) => guardRoom(ctx, x) >= usNumber(ctx, p));
    const next = able[0];
    if (next) {
      // "any unit capable of accepting their transfer ... may immediately assume the Guard position": the captor's
      // choice where several may; the one with most room meanwhile.
      setGuard(ctx, [p.id], next.id, 'succession', g?.id ?? null);
      queueGuardChoice(ctx, next.side, [p.id], able.map((x) => x.id));
      continue;
    }
    if (enemyIn(ctx, at, p.side)) {
      // Unguarded among the enemy: still a prisoner (A20.5), as one abandoned is (A20.53).
      ctx.emit(FREED_EVENT, { unit: p.id, at, why: 'abandoned' } satisfies FreedEvent);
    } else free(ctx, p.id, at, 'noEnemy');
  }
  // Over capacity (a Guard Casualty Reduced): the excess, last first, freed (A20.5 "the remainder may be moved by their
  // previous owner as if there were no Guard unit present").
  for (const g of Object.values(ctx.state.pieces).filter((x) => x.loc.kind === 'hex').sort(byId)) {
    let room = guardRoom(ctx, g);
    if (room >= 0) continue;
    for (const p of prisonersOf(ctx, g.id).reverse()) {
      if (room >= 0 || pending.has(p.id)) break;
      room += usNumber(ctx, p);
      free(ctx, p.id, locOf(ctx.state, g)!, 'excess');
    }
  }
  // Unguarded prisoners with no enemy left in their Location are prisoners no more (A20.5).
  for (const p of Object.values(ctx.state.pieces).filter((x) => x.loc.kind === 'hex' && x.tags[PRISONER] === true).sort(byId)) {
    const loc = locOf(ctx.state, p)!;
    // "Should no enemy unit be in that Location, the unarmed units are no longer prisoners" (A20.5): freed, and said.
    if (!enemyIn(ctx, loc, p.side)) free(ctx, p.id, loc, 'noEnemy');
  }
}

// ---------------------------------------------------------------------------------------------------- rearming

/**
 * The Green or Conscript squad/HS of `nationality` and `size` an Unarmed unit is rearmed as (A20.551), or several where the
 * counter set has more than one (the American 5-3-6 and 3-3-6). By the nationality's lowest-quality MMC of that size in the
 * counter set (Conscript first, else Green), squads before HS.
 */
export function rearmChoices(env: QueryEnv, nationality: string, size: 'squad' | 'hs'): string[] {
  const all = Object.values(statics(env).counters).filter((d) => d.kind === size && d.nationality === nationality && !(d as { unarmed?: true }).unarmed);
  for (const q of ['C', 'G'] as const) {
    const m = all.filter((d) => (d as { quality?: string }).quality === q && !(d as { fullOf?: string }).fullOf).map((d) => d.id).sort();
    if (m.length) return q === 'G' && m.length > 1 ? m.sort((a, b) => (statics(env).counters[b] as { fp: number }).fp - (statics(env).counters[a] as { fp: number }).fp) : m;
  }
  return [];
}

/** The counter an Unarmed unit's nationality and size rearm it as, first choice (A20.551). */
export function rearmDef(env: QueryEnv, p: Piece, choice?: string): string | null {
  const was = p.tags[WAS_DEF] as string | undefined;
  const nat = was ? statics(env).counters[was]?.nationality : undefined;
  if (!nat) return null;
  const options = rearmChoices(env, nat, mmc(env, p)?.kind === 'squad' ? 'squad' : 'hs');
  return choice && options.includes(choice) ? choice : (options[0] ?? null);
}

/** Rearm an Unarmed unit (A20.551): exchanged for a Green/Conscript MMC of its size and nationality; no longer protected by A20.3–.4. */
export function rearm(ctx: Ctx, unit: PieceId, why: string, choice?: string): boolean {
  const p = pieceOf(ctx, unit);
  if (!isUnarmedDef(ctx, p) || isPrisoner(p)) return false;
  const to = rearmDef(ctx, p, choice);
  if (!to) return false;
  // Two Green counters of its size (the Americans): the owner picks; the one of higher FP meanwhile (A20.551).
  const was = p.tags[WAS_DEF] as string | undefined;
  const nat = was ? statics(ctx).counters[was]?.nationality : undefined;
  const options = nat ? rearmChoices(ctx, nat, mmc(ctx, p)?.kind === 'squad' ? 'squad' : 'hs') : [];
  if (!choice && options.length > 1) ctx.emit('asl.prisoners.choices', { rearm: [...(choicesOf(ctx).rearm ?? []), { unit, options }] });
  ctx.emit('piece.replaced', { id: unit, defId: to, from: p.defId, reason: 'rearmed' });
  setTags(ctx, unit, { [WAS_DEF]: null, [ABANDONED_BY]: null, [ESCAPING]: null });
  ctx.emit(REARMED_EVENT, { unit, from: p.defId, to, why } satisfies RearmedEvent);
  return true;
}

// ---------------------------------------------------------------------------------------------------- No Quarter, Massacre

export function invokeNoQuarter(ctx: Ctx, side: SideId, why: NoQuarterEvent['why']) {
  if (noQuarterBy(ctx, side)) return;
  putPrisoners(ctx, (s) => ({ ...s, noQuarter: [...(s.noQuarter ?? []), side].sort() }));
  ctx.emit(NO_QUARTER_EVENT, { side, why } satisfies NoQuarterEvent);
}

// ---------------------------------------------------------------------------------------------------- SSR

export const NO_QUARTER_MODULE = 'no-quarter';
/** SSR: `side` has invoked No Quarter from the start (A20.3). */
export interface NoQuarterParams {
  side: SideId;
  rule?: string;
}
export const SET_UP_PRISONERS_MODULE = 'set-up-prisoners';
/**
 * SSR (a test bed's start): units of `side` set up in `hexes` begin as prisoners of the enemy unit set up in the same hex
 * with the most room (A20.5), or, with `abandoned`, as Unarmed units abandoned there (A20.53).
 */
export interface SetUpPrisonersParams {
  side: SideId;
  hexes: HexId[];
  /** The enemy units set up in this hex guard them (any armed one, broken or not); else those in their own hex. */
  guardHex?: HexId;
  abandoned?: boolean;
  rule?: string;
}

// ---------------------------------------------------------------------------------------------------- module

export const PRISONERS_MODULE_ID = 'asl.prisoners';

export const aslPrisonersModule: RuleModule = {
  id: PRISONERS_MODULE_ID,
  ref: 'ASLRB A20.1, A20.5, A20.51, A20.53, A20.54, A20.551, A26.222',
  summary: 'Prisoners and Unarmed units: the Guard, its capacity and succession, release, rearming, CVP of captures.',
  requires: ['sk1.morale', 'sk1.scenario', 'asl.disruption'],
  install(r) {
    r.event<{ state: PrisonersState | null }>({
      type: 'asl.prisoners.state',
      apply(d, p) {
        if (p.state) d.ext[PRISONERS_EXT] = p.state;
        else delete d.ext[PRISONERS_EXT];
      },
    });
    r.event<CapturedEvent>({
      type: CAPTURED_EVENT,
      apply(d, p) {
        const piece = d.pieces[p.unit]!;
        piece.defId = p.to;
        piece.loc = { kind: 'guarded', by: p.guard };
        piece.tags = { ...p.tags, [PRISONER]: true, ...(p.to !== p.from ? { [WAS_DEF]: p.from } : {}) };
      },
    });
    r.event<GuardEvent>({
      type: GUARD_EVENT,
      apply(d, p) {
        for (const u of p.units) d.pieces[u]!.loc = { kind: 'guarded', by: p.guard };
      },
    });
    r.event<FreedEvent>({
      type: FREED_EVENT,
      apply(d, p) {
        const piece = d.pieces[p.unit]!;
        piece.loc = locationAt(p.at);
        // Abandoned among the enemy it stays a prisoner (A20.5, A20.53); freed, it is its side's again (a SMC armed again:
        // A20.551 "Escaped SMC are always Armed", and abandoned ones, Q&A to A20.551).
        if (p.why === 'abandoned') piece.tags[PRISONER] = true;
        else delete piece.tags[PRISONER];
        if (p.by) piece.tags[ABANDONED_BY] = p.by;
      },
    });
    r.event<RearmedEvent>({ type: REARMED_EVENT, apply() {} });
    r.event<NoQuarterEvent>({ type: NO_QUARTER_EVENT, apply() {} });

    // A20.54: a prisoner or Unarmed unit that fails a MC suffers Casualty Reduction instead of breaking.
    r.procedure<FailMcFn>(MP.failMc, (next) => (ctx, unit, failedBy, reason) => {
      const p = ctx.state.pieces[unit];
      if (p && (isUnarmedDef(ctx, p) || isPrisoner(p))) {
        ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, `${reason}: failed MC, Unarmed (ASLRB A20.54)`);
        return;
      }
      next!(ctx, unit, failedBy, reason);
    });

    // A26.222: a prisoner's normal CVP is the counter it was (a captured crew two VP by side record, A20.5). A unit no
    // longer a prisoner is worth the counter it now is: a released or escaped ex-crew still Unarmed is an Unarmed HS, one
    // VP (Q&A to A20.5, A26.21 & A26.222: "No"), as A26.21 values a piece by what it is when eliminated, captured or exited.
    r.contribute({
      id: 'asl.prisoners.vp',
      query: 'vp.casualty',
      ref: 'ASLRB A26.222, A20.5',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && p.tags[WAS_DEF] !== undefined && isPrisoner(p);
      },
      apply: (_v, { unit }, env) => normalCvp(env, pieceOf(env, unit)),
    });

    // A captured unit eliminated: the capture's CVP go, its normal CVP are counted by the elimination itself (A26.222).
    r.on<{ id: PieceId; reason: string }>({
      id: 'asl.prisoners.eliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        const p = ctx.state.pieces[ev.payload.id];
        // A captured Gun's capture is asl/victory's (booked to the side it was captured from).
        if (!p || gun(ctx, p)) return;
        const held = heldCvp(ctx, p.id);
        if (held) ledger(ctx, p, 'released', -held, 'a prisoner eliminated: normal CVP instead (ASLRB A26.222)');
      },
    });

    // Index "Armed": an Unarmed counter does not force a rout, direct one, or Interdict (A10.5, A10.51; A20.5 "(1)" only in CC).
    r.contribute({ id: 'asl.prisoners.forcesAdjacent', query: 'rout.forcesAdjacent', ref: 'ASLRB A10.5, Index "Armed"', apply: (v, { enemy }, env) => v && isArmedPersonnelOrOther(env, enemy) });
    r.contribute({ id: 'asl.prisoners.directs', query: 'rout.directs', ref: 'ASLRB A10.51, Index "Armed"', apply: (v, { enemy }, env) => v && isArmedPersonnelOrOther(env, enemy) });
    r.contribute({ id: 'asl.prisoners.interdict', query: 'rout.canInterdict', ref: 'ASLRB A20.5, A20.52', apply: (v, { interdictor }, env) => v && interdictAllowed(env, interdictor) });

    // The SSR starts.
    r.on<{ turn: number }>({
      id: 'asl.prisoners.ssr',
      event: 'turn.playerTurn',
      handler(ctx) {
        if (ctx.state.turn !== 1 || ctx.state.ext['asl.prisoners.ssrDone']) return;
        const ssr = statics(ctx).scenario.ssr;
        if (!ssr.some((s) => s.module === NO_QUARTER_MODULE || s.module === SET_UP_PRISONERS_MODULE)) return;
        ctx.emit('asl.prisoners.ssrDone', {});
        for (const s of ssr) {
          if (s.module === NO_QUARTER_MODULE) invokeNoQuarter(ctx, (s.params as unknown as NoQuarterParams).side, 'ssr');
          if (s.module !== SET_UP_PRISONERS_MODULE) continue;
          const q = s.params as unknown as SetUpPrisonersParams;
          for (const p of Object.values(ctx.state.pieces).filter((x) => x.side === q.side && x.loc.kind === 'hex' && q.hexes.includes(x.loc.hex) && isPersonnel(ctx, x)).sort(byId)) {
            const loc = locOf(ctx.state, p)!;
            if (q.abandoned) {
              for (const w of swHeldBy(ctx.state, p.id).sort(byId)) ctx.emit('piece.moved', { id: w.id, loc: { ...p.loc } });
              if (mmc(ctx, p)) ctx.emit('piece.replaced', { id: p.id, defId: unarmedDefFor(ctx, p), from: p.defId, reason: 'unarmed' });
              setTags(ctx, p.id, { ...(mmc(ctx, p) ? { [WAS_DEF]: p.defId } : {}), [ABANDONED_BY]: otherSide(ctx.state, q.side) });
              continue;
            }
            const at = q.guardHex ?? loc;
            const g = personnelAt(ctx, at, otherSide(ctx.state, q.side))
              .filter((x) => mayGuard(ctx, x, { broken: true }))
              .sort((a, b) => guardRoom(ctx, b) - guardRoom(ctx, a) || byId(a, b))
              .find((x) => guardRoom(ctx, x) >= usNumber(ctx, p));
            if (g) capture(ctx, p.id, g.id, 'surrender');
          }
        }
        settlePrisoners(ctx);
      },
    });
    r.event({ type: 'asl.prisoners.ssrDone', apply: (d) => void (d.ext['asl.prisoners.ssrDone'] = true) });

    // Settle the prisoners whenever a decision is asked, and as soon as a unit is eliminated, captured or moved (a Guard
    // gone, a Location emptied of enemies).
    for (const event of ['decision.pushed', 'piece.eliminated', CAPTURED_EVENT, 'piece.moved', 'piece.replaced']) {
      r.on({
        id: `asl.prisoners.settle.${event}`,
        event,
        priority: -10,
        handler(ctx) {
          if (ctx.state.result || ctx.state.phase === 'setup' || !needsSettling(ctx)) return;
          settlePrisoners(ctx);
        },
      });
    }

    // A18.2 Leader Creation by an Unarmed unit: the counter has no nationality of its own (A20.51 "lose all previous armed
    // identity"); the leader is of the army it came from.
    r.procedure<FieldPromotionFn>(RP.fieldPromotion, (next) => (ctx, unit, morale, opts) => {
      const p = ctx.state.pieces[unit];
      const was = p && isUnarmedDef(ctx, p) ? (p.tags[WAS_DEF] as string | undefined) : undefined;
      const nat = was ? statics(ctx).counters[was]?.nationality : undefined;
      if (!p || !nat) return next!(ctx, unit, morale, opts);
      const hex = locOf(ctx.state, p);
      if (!hex) return null;
      const dr = ctx.roll(`Leader Creation for ${unit}`, 1).total;
      const def = statics(ctx).tables.leaderCreation(nat, morale, dr, opts?.broken ?? false, opts?.ccColumnsBelowEven ?? 0);
      const at = def ? ctx.query('rally.createdLeaderAt', { unit }, { loc: locationAt(hex) }) : null;
      const id = def && at && 'loc' in at ? freshId(ctx, `${unit}.L`) : null;
      if (def && id && at && 'loc' in at) ctx.emit('piece.created', { piece: { id, defId: def, side: p.side, loc: at.loc, tags: {} } });
      ctx.emit('sk1.leaderCreation', { unit, dr, leader: id, defId: def, ...(at && 'why' in at ? { why: at.why } : {}) });
      return id;
    });

    // Two HS recombined (A1.32): the prisoners of the HS that goes are above the squad.
    r.on<{ squad: PieceId; removed: PieceId }>({
      id: 'asl.prisoners.recombined',
      event: 'asl.recombined',
      priority: -20,
      handler(ctx, ev) {
        const ps = Object.values(ctx.state.pieces).filter((p) => p.loc.kind === 'guarded' && p.loc.by === ev.payload.removed).map((p) => p.id);
        setGuard(ctx, ps, ev.payload.squad, 'combine', ev.payload.removed);
        settlePrisoners(ctx);
      },
    });

    // A20.1: a prisoner still under guard at the end of the scenario is worth double: its CVP again as the scenario ends,
    // however it ends (the last Player Turn played, a side wiped out or with nothing left), before the VC decide it.
    r.procedure<GameSettleEndFn>(GAME_SETTLE_END, (next) => (ctx) => {
      next?.(ctx);
      for (const p of allPrisoners(ctx)) {
        const held = heldCvp(ctx, p.id);
        if (held > 0) ledger(ctx, p, 'captured', held, 'still under guard at the end of the scenario: double (ASLRB A20.1)', (p.tags[WAS_DEF] as string | undefined) ?? p.defId, 'end');
      }
    });

    // The captor's choices that wait for the next decision: the Guard of prisoners several units could take (A20.5), and
    // the counter an American Unarmed unit is rearmed as (A20.551).
    r.event<{ guard?: GuardChoice[] | null; rearm?: RearmChoice[] | null }>({
      type: 'asl.prisoners.choices',
      apply(d, p) {
        const cur = (d.ext[CHOICES_EXT] as Choices | undefined) ?? {};
        const next: Choices = { ...cur, ...(p.guard !== undefined ? { guard: p.guard ?? undefined } : {}), ...(p.rearm !== undefined ? { rearm: p.rearm ?? undefined } : {}) };
        if (!next.guard?.length) delete next.guard;
        if (!next.rearm?.length) delete next.rearm;
        if (Object.keys(next).length) d.ext[CHOICES_EXT] = next;
        else delete d.ext[CHOICES_EXT];
      },
    });
    r.on({
      id: 'asl.prisoners.choices.ask',
      event: 'decision.pushed',
      priority: 5,
      handler(ctx) {
        if (ctx.state.result || ctx.state.phase === 'setup') return;
        if (ctx.state.decisions.some((x) => PRISONER_INTERRUPTS.includes(x.kind))) return;
        const c = choicesOf(ctx);
        const g = (c.guard ?? []).find((x) => guardChoiceLive(ctx, x));
        if (c.guard?.length && !g) ctx.emit('asl.prisoners.choices', { guard: (c.guard ?? []).filter((x) => guardChoiceLive(ctx, x)) });
        if (g) {
          ctx.pushDecision({ kind: GUARD_CHOICE_DECISION, owner: g.side, deadlineClass: 'interrupt', data: { ...g } as unknown as Record<string, unknown> });
          return;
        }
        const rc = (c.rearm ?? []).find((x) => ctx.state.pieces[x.unit]?.defId === x.options[0] && ctx.state.pieces[x.unit]?.loc.kind === 'hex');
        if (c.rearm?.length && !rc) ctx.emit('asl.prisoners.choices', { rearm: null });
        if (rc) ctx.pushDecision({ kind: REARM_CHOICE_DECISION, owner: ctx.state.pieces[rc.unit]!.side, deadlineClass: 'interrupt', data: { ...rc } as unknown as Record<string, unknown> });
      },
    });
    r.action<Action & { to: PieceId }>({
      type: 'prisoners.chooseGuard',
      decisionKinds: [GUARD_CHOICE_DECISION],
      legal: (env, d) => (d.data as unknown as GuardChoice).candidates.filter((to) => !chooseGuardIllegal(env, d.data as unknown as GuardChoice, to)).map((to) => ({ type: 'prisoners.chooseGuard', to })),
      validate: (env, a, d) => chooseGuardIllegal(env, d.data as unknown as GuardChoice, a.to),
      resolve(ctx, a, d) {
        const g = d.data as unknown as GuardChoice;
        const units = g.units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'guarded');
        const moving = units.filter((u) => (ctx.state.pieces[u]!.loc as { by: PieceId }).by !== a.to);
        if (moving.length) setGuard(ctx, moving, a.to, 'choice', (ctx.state.pieces[moving[0]!]!.loc as { by: PieceId }).by);
        ctx.emit('asl.prisoners.choices', { guard: (choicesOf(ctx).guard ?? []).filter((x) => x.id !== g.id) });
        ctx.popDecision(d.id);
      },
    });
    r.autoResolver({
      id: 'asl.prisoners.guardChoice.timeout',
      decisionKind: GUARD_CHOICE_DECISION,
      resolve: (env, d, reason) => {
        if (reason !== 'timeout') return null;
        const g = d.data as unknown as GuardChoice;
        const cur = env.state.pieces[g.units[0]!]?.loc;
        return { type: 'prisoners.chooseGuard', to: cur?.kind === 'guarded' ? cur.by : g.candidates[0]! };
      },
    });
    r.action<Action & { unit: PieceId; def: string }>({
      type: 'prisoners.rearmAs',
      decisionKinds: [REARM_CHOICE_DECISION],
      legal: (_env, d) => (d.data as unknown as RearmChoice).options.map((def) => ({ type: 'prisoners.rearmAs', unit: (d.data as unknown as RearmChoice).unit, def })),
      validate: (_env, a, d) => ((d.data as unknown as RearmChoice).options.includes(a.def) && a.unit === (d.data as unknown as RearmChoice).unit ? null : 'Not a counter it may be rearmed as (ASLRB A20.551)'),
      resolve(ctx, a, d) {
        const p = pieceOf(ctx, a.unit);
        if (p.defId !== a.def) {
          ctx.emit('piece.replaced', { id: a.unit, defId: a.def, from: p.defId, reason: 'rearmed' });
          ctx.emit(REARMED_EVENT, { unit: a.unit, from: p.defId, to: a.def, why: 'the owner\'s choice of Green counter (ASLRB A20.551)' } satisfies RearmedEvent);
        }
        ctx.emit('asl.prisoners.choices', { rearm: (choicesOf(ctx).rearm ?? []).filter((x) => x.unit !== a.unit) });
        ctx.popDecision(d.id);
      },
    });
    r.autoResolver({
      id: 'asl.prisoners.rearmChoice.timeout',
      decisionKind: REARM_CHOICE_DECISION,
      resolve: (_env, d, reason) => (reason === 'timeout' ? { type: 'prisoners.rearmAs', unit: (d.data as unknown as RearmChoice).unit, def: (d.data as unknown as RearmChoice).options[0]! } : null),
    });
  },
};

const isArmedPersonnelOrOther = (env: QueryEnv, id: PieceId): boolean => {
  const p = env.state.pieces[id];
  if (!p) return false;
  return !isPersonnel(env, p) || isArmedPersonnel(env, p);
};

/** A20.5, A20.52: an Unarmed unit never Interdicts (its "(1)" is for CC only), nor a Guard over its capacity. */
function interdictAllowed(env: QueryEnv, id: PieceId): boolean {
  const p = env.state.pieces[id];
  if (!p) return false;
  if (isUnarmedDef(env, p)) return false;
  return !overCapacity(env, p);
}

function needsSettling(env: QueryEnv): boolean {
  const pending = new Set((prisonersState(env).cc ?? []).map((c) => c.prisoner));
  for (const p of Object.values(env.state.pieces)) {
    if (p.loc.kind === 'guarded') {
      if (pending.has(p.id)) continue;
      const g = env.state.pieces[p.loc.by];
      if (g && hasLeftMap(g)) continue;
      if (!g || g.loc.kind !== 'hex' || g.side === p.side || !isArmedPersonnel(env, g) || guardRoom(env, g) < 0) return true;
    } else if (p.loc.kind === 'hex' && p.tags[PRISONER] === true) {
      if (!enemyIn(env, locOf(env.state, p)!, p.side)) return true;
    }
  }
  return false;
}

/** Whether `side` (or any unit of it) sees this prisoner's Guard: for the board's drawing (a Guard's prisoners are shown with it). */
export const prisonerShownTo = (env: QueryEnv, p: Piece, viewer: SideId | null): boolean => {
  const g = guardOf(env, p);
  return !g || viewer === null || g.side === viewer || isKnownTo(env, g, viewer);
};

export const unarmedAmongEnemy = enemyIn;
