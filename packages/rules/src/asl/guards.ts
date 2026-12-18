import type { Action, Ctx, Decision, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { freshId } from './freshId';
import { byId, defOf, hasLeftMap, otherSide, personnelAt, statics } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { FP, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { MOVE_BEFORE_RESUME, MOVE_ENTER, MOVE_FINISH, moveInternals, type MoveEnterFn, type MoveFinishFn, type MoveHoldFn } from '../sk1/movement';
import { CC_MPH_DONE, beginMphCc, ccStateOf, ccUnits, type CcMphDoneFn } from '../sk1/closeCombat';
import { moveState } from '../sk1/moveState';
import { P as MP, eliminate, type CasualtyFn, type FlushFn, type RandomSelectFn } from '../sk1/morale';
import { isKnownTo } from '../sk1/known';
import { T, inMelee, isBroken, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { splitSquad } from '../sk1/setupDeploy';
import { pieceLabel } from '../labels';
import { isSsUnit } from './nationality';
import { isNonCombatantPrisoner } from './escape';
import type { IftResult } from '../common/statics';
import {
  ABANDONED_BY,
  ESCAPING,
  FREED_EVENT,
  PRISONER,
  UNARMED_HS,
  UNARMED_SQUAD,
  WAS_DEF,
  free,
  guardOf,
  guardRoom,
  heldCvp,
  invokeNoQuarter,
  isArmedPersonnel,
  isPrisoner,
  isUnarmedDef,
  massacred,
  mayGuard,
  normalCvp,
  prisonersOf,
  putPrisoners,
  rearm,
  setGuard,
  settlePrisoners,
  successors,
  usNumber,
  type FreedEvent,
} from './prisoners';

/**
 * The Guard and its prisoners in play (ASLRB A20.4, A20.5, A20.51, A20.53, A20.54, A20.551, A20.552).
 *
 * - A20.5: in a friendly RPh or APh the prisoners, unless in Melee with the Guard, may be transferred above another unit able
 *   to take them ("in the same manner as a SW (4.431)": Good Order, with the room) or abandoned, at no cost to either unit's
 *   other actions (Q&A to A3.1, A4.431 & A20.5); never in the MPh (Q&A to A20). An abandoned prisoner stays a prisoner while
 *   an enemy is in its Location (A20.5) and keeps the protection of A20.3–.4 (A20.53).
 * - A20.51: two prisoner HS (or crews) and an Unarmed squad are exchanged automatically, either way.
 * - A20.5: "An unbroken Guard squad can Deploy into HS automatically at any time": offered whenever its side holds a RPh or
 *   APh decision; the prisoners go with the first HS while it has room.
 * - A20.4: "Only SS, Japanese, Partisan, Russian ... Infantry ... if not in Melee—may eliminate an unarmed unit in their
 *   Location not in the act of escape ... in their fire phase as if using a SW": the unit's SW use; then every enemy unit's
 *   ELR +1 (once, at most 6) and No Quarter (A20.3). An abandoned prisoner later eliminated by the side that abandoned it
 *   is a Massacre at once (A20.53).
 * - A20.54: fire from outside into a Guard's Location affects its prisoners "as if they were combatants in a Melee": each
 *   takes the Guard's result as a MC (a failure is Casualty Reduction; never broken, no LLMC); a KIA's other units are
 *   broken, a prisoner Casualty Reduced instead. A prisoner eliminated by its own side's fire counts double at once.
 * - A20.53: prisoners rout with a routing Guard (they move with it); a Guard withdrawing from Melee leaves them (Q&A to
 *   A11.22 & A20.55).
 * - A20.54: "A non-prisoner, unarmed Infantry unit may not enter a Known enemy-occupied Location."
 * - A20.552: an Unarmed unit that spent all its MF in movement in its MPh scrounges at the end of it: a DR of 2 (no
 *   leadership, ∆) rearms one Unarmed counter in that hex (A20.551); one DR per hex per MPh.
 */

export const MASSACRE_EVENT = 'asl.prisoners.massacre';
export const RECAPTURE_EVENT = 'asl.prisoners.recapture';
const RECAPTURE_EXT = 'asl.recapture';

/** Known non-prisoner Unarmed units of the enemy of `side` in `loc`. */
const unarmedEnemyAt = (env: QueryEnv, loc: LocId, side: SideId) =>
  personnelAt(env, loc, otherSide(env.state, side)).filter((e) => isUnarmedDef(env, e) && !isPrisoner(e) && isKnownTo(env, e, side));

/** The Unarmed units a moving Infantry stack would enter `to` to recapture (A20.54, A4.14): only such enemy there, or none. */
function recaptureTarget(env: QueryEnv, ms: { units: PieceId[]; vehicle?: unknown }, to: LocId): Piece[] {
  if (ms.vehicle || env.state.phase !== 'MPh' || !ms.units.length) return [];
  const side = env.state.pieces[ms.units[0]!]?.side;
  if (!side || ms.units.some((u) => !env.state.pieces[u] || !isArmedPersonnel(env, env.state.pieces[u]!))) return [];
  const enemy = personnelAt(env, to, otherSide(env.state, side));
  const vehicles = Object.values(env.state.pieces).some((v) => v.side !== side && v.loc.kind === 'hex' && locOf(env.state, v) === to && defOf(env, v).kind === 'vehicle' && v.tags['wreck'] !== true);
  const unarmed = unarmedEnemyAt(env, to, side);
  return !vehicles && enemy.length > 0 && unarmed.length === enemy.length ? unarmed : [];
}
export const SCROUNGE_EVENT = 'asl.prisoners.scrounge';
export const PRISONER_FIRE_EVENT = 'asl.prisoners.fire';
/** An Unarmed unit that spent all its MF in movement this MPh (A20.552): scrounges at its end. */
export const SCROUNGE_READY = 'scroungeReady';

export interface MassacreEvent {
  side: SideId;
  by: PieceId | null;
  units: PieceId[];
  why: 'massacre' | 'abandoned';
}
export interface ScroungeEvent {
  hex: HexId;
  dr: [number, number];
  unit: PieceId | null;
  to: string | null;
}

// ---------------------------------------------------------------------------------------------------- Guard actions

/** The side whose RPh/APh decision this is, when Guard actions may be taken in it. */
function guardPhaseSide(env: QueryEnv, d: Decision): SideId | null {
  if (env.state.phase === 'RPh') {
    const side = (d.data?.['side'] as SideId | undefined) ?? env.state.attacker;
    return side === env.state.attacker && d.owner === side ? side : null;
  }
  if (env.state.phase === 'APh' && d.owner === env.state.attacker && !env.state.ext['sk1.advance.state']) return env.state.attacker;
  return null;
}

/** Prisoners that left the map with their Guard are out of play: none of the Guard actions reaches them (A20.53, A26.23). */
const OFF_MAP = 'They have left the map with their Guard (ASLRB A20.53, A26.23)';

/** Why `units` (prisoners above one Guard) may not be transferred above `to` now, or null (A20.5, A4.431). */
export function transferIllegal(env: QueryEnv, side: SideId | null, units: PieceId[], to: PieceId): string | null {
  if (!side) return 'Only in a friendly RPh or at the start of the APh (ASLRB A20.5)';
  const ps = units.map((u) => env.state.pieces[u]);
  if (!ps.length || ps.some((p) => !p || p.loc.kind !== 'guarded')) return 'Not prisoners';
  const g = guardOf(env, ps[0]!)!;
  if (ps.some((p) => guardOf(env, p!)?.id !== g.id)) return 'Not prisoners of one Guard';
  if (g.side !== side) return 'Not your prisoners';
  if (hasLeftMap(g)) return OFF_MAP;
  const t = env.state.pieces[to];
  if (!t || t.id === g.id || t.side !== side || locOf(env.state, t) !== locOf(env.state, g)) return 'Only to another unit in the same Location (ASLRB A4.431)';
  if (inMelee(env, locOf(env.state, g))) return 'In Melee with its Guard (ASLRB A20.5)';
  if (!mayGuard(env, t)) return `${pieceLabel(env, t)} may not take them: a Good Order, armed unit takes a transfer (ASLRB A4.431, A20.5)`;
  const us = ps.reduce((n, p) => n + usNumber(env, p!), 0);
  if (us > guardRoom(env, t)) return `Over capacity: ${5 * usNumber(env, t) - guardRoom(env, t)} + ${us} > ${5 * usNumber(env, t)} US# (ASLRB A20.51)`;
  return null;
}

export function abandonIllegal(env: QueryEnv, side: SideId | null, units: PieceId[]): string | null {
  if (!side) return 'Only in a friendly RPh or at the start of the APh (ASLRB A20.5)';
  const ps = units.map((u) => env.state.pieces[u]);
  if (!ps.length || ps.some((p) => !p || p.loc.kind !== 'guarded' || guardOf(env, p)?.side !== side)) return 'Not your prisoners';
  if (hasLeftMap(guardOf(env, ps[0]!)!)) return OFF_MAP;
  if (inMelee(env, locOf(env.state, guardOf(env, ps[0]!)!))) return 'In Melee with its Guard (ASLRB A20.5)';
  return null;
}

/** Two prisoner HS of one Guard into an Unarmed squad, or a prisoner squad into two HS (A20.51): why not, or null. */
export function exchangeIllegal(env: QueryEnv, side: SideId | null, units: PieceId[]): string | null {
  if (!side) return 'Only in a friendly RPh or at the start of the APh (ASLRB A20.5)';
  const ps = units.map((u) => env.state.pieces[u]);
  if (ps.some((p) => !p || p.loc.kind !== 'guarded' || guardOf(env, p)?.side !== side || !isUnarmedDef(env, p))) return 'Not your prisoners';
  if (hasLeftMap(guardOf(env, ps[0]!)!)) return OFF_MAP;
  if (ps.length === 2) {
    if (ps.some((p) => p!.defId !== UNARMED_HS)) return 'Two prisoner HS combine (ASLRB A20.51)';
    if (guardOf(env, ps[0]!)!.id !== guardOf(env, ps[1]!)!.id) return 'Not prisoners of one Guard';
    const nat = (p: Piece) => statics(env).counters[(p.tags[WAS_DEF] as string | undefined) ?? '']?.nationality;
    if (nat(ps[0]!) !== nat(ps[1]!)) return 'Of two nationalities';
    return null;
  }
  if (ps.length === 1) return ps[0]!.defId === UNARMED_SQUAD ? null : 'Only a prisoner squad splits (ASLRB A20.51)';
  return 'Name one squad or two HS';
}

/** Why `guard` may not Deploy now (A20.5: "An unbroken Guard squad can Deploy into HS automatically at any time"), or null. */
export function guardDeployIllegal(env: QueryEnv, side: SideId | null, guard: PieceId): string | null {
  const g = env.state.pieces[guard];
  if (!side || !g || g.side !== side) return 'Not your Guard';
  if (!prisonersOf(env, guard).length) return 'Not a Guard';
  if (hasLeftMap(g)) return OFF_MAP;
  const m = mmc(env, g);
  if (m?.kind !== 'squad' || !m.reducesTo) return 'Only a squad Deploys';
  if (isBroken(g)) return 'Only an unbroken Guard squad (ASLRB A20.5)';
  return null;
}

/** The Guard actions offered in a decision (for `legal()` and the wheel). */
function guardActions(env: QueryEnv, d: Decision): Omit<Action, 'side' | 'decisionId'>[] {
  const side = guardPhaseSide(env, d);
  if (!side) return [];
  const out: Omit<Action, 'side' | 'decisionId'>[] = [];
  const guards = Object.values(env.state.pieces).filter((g) => g.side === side && g.loc.kind === 'hex' && prisonersOf(env, g.id).length).sort(byId);
  for (const g of guards) {
    const ps = prisonersOf(env, g.id).map((p) => p.id);
    for (const to of personnelAt(env, locOf(env.state, g)!, side)) if (!transferIllegal(env, side, ps, to.id)) out.push({ type: 'prisoners.transfer', units: ps, to: to.id });
    if (!abandonIllegal(env, side, ps)) out.push({ type: 'prisoners.abandon', units: ps });
    const hs = ps.filter((u) => env.state.pieces[u]!.defId === UNARMED_HS);
    if (hs.length >= 2 && !exchangeIllegal(env, side, hs.slice(0, 2))) out.push({ type: 'prisoners.exchange', units: hs.slice(0, 2) });
    for (const u of ps) if (env.state.pieces[u]!.defId === UNARMED_SQUAD) out.push({ type: 'prisoners.exchange', units: [u] });
    if (!guardDeployIllegal(env, side, g.id)) out.push({ type: 'prisoners.guardDeploy', guard: g.id });
  }
  return out;
}

const reAsk = (ctx: Ctx, d: Decision) => {
  ctx.popDecision(d.id);
  askPhaseOwner(ctx, d.owner, { ...(d.data ?? {}) });
};

// ---------------------------------------------------------------------------------------------------- Massacre

/** Why `unit` may not Massacre the Unarmed units `targets` now (A20.4), or null. */
export function massacreIllegal(env: QueryEnv, side: SideId, unit: PieceId, targets: PieceId[]): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.side !== side || p.loc.kind !== 'hex') return 'Not your unit';
  if (!['PFPh', 'DFPh', 'AFPh'].includes(env.state.phase)) return 'Only in its fire phase (ASLRB A20.4)';
  if (!mmc(env, p) && !smc(env, p)) return 'Only Infantry (ASLRB A20.4)';
  if (!(defOf(env, p).nationality === 'ru' || defOf(env, p).nationality === 'ja' || isSsUnit(env, p))) return 'Only Russian, SS or Japanese Infantry Massacre (ASLRB A20.4)';
  const loc = locOf(env.state, p)!;
  if (inMelee(env, loc)) return 'In Melee (ASLRB A20.4)';
  if (isBroken(p) || !isArmedPersonnel(env, p)) return 'Broken or Unarmed: it fires nothing (ASLRB A20.4)';
  if (p.tags[T.fire] === 'final' || p.tags[T.fire] === 'prep' || p.tags[T.fire] === 'adv') return 'It has fired this phase';
  if (!targets.length) return 'Name the Unarmed units';
  for (const t of targets) {
    const u = env.state.pieces[t];
    if (!u || u.side === side) return 'Not an enemy unit';
    if (u.tags[ESCAPING] === true) return 'In the act of escape (ASLRB A20.4)';
    const at = u.loc.kind === 'guarded' ? locOf(env.state, guardOf(env, u)!) : locOf(env.state, u);
    if (at !== loc) return 'Not in its Location (ASLRB A20.4)';
    if (u.loc.kind !== 'guarded' && !isUnarmedDef(env, u) && !(smc(env, u) && isPrisoner(u))) return 'Not an Unarmed unit (ASLRB A20.4)';
  }
  return null;
}

/** The Unarmed enemy units `unit` could Massacre in its Location. */
export function massacreTargets(env: QueryEnv, unit: PieceId): PieceId[] {
  const p = env.state.pieces[unit];
  if (!p || p.loc.kind !== 'hex') return [];
  const loc = locOf(env.state, p)!;
  return Object.values(env.state.pieces)
    .filter((u) => u.side !== p.side && u.tags[ESCAPING] !== true)
    .filter((u) => (u.loc.kind === 'guarded' ? locOf(env.state, guardOf(env, u)!) === loc : u.loc.kind === 'hex' && locOf(env.state, u) === loc && (isUnarmedDef(env, u) || (smc(env, u) !== undefined && isPrisoner(u)))))
    .map((u) => u.id)
    .sort();
}

/** The consequences of a Massacre by `side` (A20.4): every enemy unit's ELR +1 once, and No Quarter (A20.3). */
export function massacreConsequences(ctx: Ctx, side: SideId) {
  if (!massacred(ctx, side)) putPrisoners(ctx, (s) => ({ ...s, massacre: [...(s.massacre ?? []), side].sort() }));
  invokeNoQuarter(ctx, side, 'massacre');
}

// ---------------------------------------------------------------------------------------------------- fire

/** A prisoner's MC from fire on its Guard's Location (A20.54); a failure is Casualty Reduction. */
function prisonerMc(ctx: Ctx, p: Piece, n: number, leaderDrm: number, why: string) {
  const morale = smc(ctx, p)?.morale ?? mmc(ctx, p)?.morale ?? 6;
  const roll = ctx.roll(`${n ? `${n}MC` : 'NMC'} for prisoner ${p.id}`);
  const final = roll.total + n + leaderDrm;
  const failed = final > morale;
  ctx.emit(PRISONER_FIRE_EVENT, { unit: p.id, mc: n, dr: roll.dice, drm: leaderDrm, morale, failed, why });
  if (failed) ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, p.id, 'prisoner failed MC: Casualty Reduction (ASLRB A20.54)');
}

/** The fire attack being applied: its Guards' prisoners (as they were) and the units its K/KIA Random Selection chose. */
let firing: { prisoners: Map<PieceId, PieceId[]>; selected: Set<PieceId> } | null = null;

/**
 * Apply the Guard's IFT result to its prisoners (A20.54: "as if they were combatants in a Melee"): the Casualty Reduction of
 * a K/# and the units a #KIA eliminates were chosen by Random Selection among the Guard and its prisoners; every other
 * prisoner takes the MC (a failure is Casualty Reduction); a KIA's survivors, who would break, are Casualty Reduced.
 */
function fireOnPrisoners(ctx: Ctx, ids: PieceId[], res: IftResult, selected: Set<PieceId>) {
  const ps = ids.map((id) => ctx.state.pieces[id]).filter((p): p is Piece => !!p && p.loc.kind !== 'eliminated');
  if (!ps.length || res.kind === 'none' || res.kind === 'PTC') return;
  // A captured leader's leadership applies to the other prisoners' MC (Q&A to A20.54 & A20.55).
  const leaders = ps.filter((p) => !!smc(ctx, p)).map((p) => ({ id: p.id, l: smc(ctx, p)!.leadership })).sort((a, b) => a.l - b.l);
  for (const p of ps) {
    if (res.kind === 'KIA') {
      if (selected.has(p.id)) continue;
      ctx.emit(PRISONER_FIRE_EVENT, { unit: p.id, kia: true, why: 'KIA on its Guard\'s Location' });
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, p.id, 'KIA on its Guard\'s Location: Casualty Reduction (ASLRB A20.54)');
      continue;
    }
    // A wounded SMC chosen for a K's Casualty Reduction takes no MC (A7.302).
    if (res.kind === 'K' && selected.has(p.id) && smc(ctx, p)) continue;
    const best = leaders.find((l) => l.id !== p.id);
    prisonerMc(ctx, pieceOf(ctx, p.id), res.n ?? 0, best?.l ?? 0, res.kind === 'K' ? `K/${res.n ?? 0}` : res.n ? `${res.n}MC` : 'NMC');
  }
}

// ---------------------------------------------------------------------------------------------------- scrounging

/** A20.552: at the MPh end, one Scrounging DR per hex holding an Unarmed unit of the moving side that spent all its MF. */
function scrounge(ctx: Ctx) {
  const ready = Object.values(ctx.state.pieces).filter((p) => p.tags[SCROUNGE_READY] === true).sort(byId);
  for (const p of ready) setTags(ctx, p.id, { [SCROUNGE_READY]: null });
  const hexes = [...new Set(ready.filter((p) => p.loc.kind === 'hex' && isUnarmedDef(ctx, p) && !isPrisoner(p)).map((p) => locOf(ctx.state, p)!))].sort();
  for (const hex of hexes) {
    // "any non-water/marsh hex" (A20.552).
    const terrain = String(statics(ctx).map.hex(hex.split(':')[0]!)?.terrain ?? '');
    if (/water|marsh|river|pond|stream|ocean/.test(terrain)) continue;
    const roll = ctx.roll(`Scrounging DR in ${hex} (2 rearms)`);
    const unit = roll.total === 2 ? ready.find((p) => p.loc.kind === 'hex' && locOf(ctx.state, p) === hex && isUnarmedDef(ctx, pieceOf(ctx, p.id)))?.id ?? null : null;
    const before = unit ? pieceOf(ctx, unit).defId : null;
    if (unit) rearm(ctx, unit, 'Scrounging (ASLRB A20.552)');
    ctx.emit(SCROUNGE_EVENT, { hex: hex as HexId, dr: roll.dice as [number, number], unit, to: unit && before !== pieceOf(ctx, unit).defId ? pieceOf(ctx, unit).defId : null } satisfies ScroungeEvent);
  }
}

// ---------------------------------------------------------------------------------------------------- module

export const aslGuardsModule: RuleModule = {
  id: 'asl.guards',
  ref: 'ASLRB A20.4, A20.5, A20.51, A20.53, A20.54, A20.551, A20.552',
  summary: 'Guard actions (transfer, abandon, exchange, Deploy), Massacre, fire on prisoners, Unarmed movement, Scrounging.',
  requires: ['asl.prisoners', 'sk1.fire', 'sk1.movement'],
  install(r) {
    r.event<MassacreEvent>({ type: MASSACRE_EVENT, apply() {} });
    r.event<ScroungeEvent>({ type: SCROUNGE_EVENT, apply() {} });
    r.event({ type: PRISONER_FIRE_EVENT, apply() {} });
    r.event<{ guard: PieceId; halves: PieceId[] }>({ type: 'asl.prisoners.guardDeploy', apply() {} });
    r.event<{ units: PieceId[]; into: PieceId[] }>({
      type: 'asl.prisoners.exchanged',
      apply(d, p) {
        // Two HS into one squad: the second counter goes; one squad into two HS: the second is created by `piece.created`.
        if (p.units.length === 2) delete d.pieces[p.units[1]!];
      },
    });

    // --------------------------------------------------------------- Guard actions
    r.action<Action & { units: PieceId[]; to: PieceId }>({
      type: 'prisoners.transfer',
      decisionKinds: [PHASE_DECISION],
      legal: (env, d) => guardActions(env, d).filter((a) => a.type === 'prisoners.transfer') as never,
      validate: (env, a, d) => transferIllegal(env, guardPhaseSide(env, d), a.units, a.to),
      resolve(ctx, a, d) {
        const from = guardOf(ctx, pieceOf(ctx, a.units[0]!))!.id;
        setGuard(ctx, a.units, a.to, 'transfer', from);
        reAsk(ctx, d);
      },
    });
    r.action<Action & { units: PieceId[] }>({
      type: 'prisoners.abandon',
      decisionKinds: [PHASE_DECISION],
      legal: (env, d) => guardActions(env, d).filter((a) => a.type === 'prisoners.abandon') as never,
      validate: (env, a, d) => abandonIllegal(env, guardPhaseSide(env, d), a.units),
      resolve(ctx, a, d) {
        const g = guardOf(ctx, pieceOf(ctx, a.units[0]!))!;
        const at = locOf(ctx.state, g)!;
        for (const u of [...a.units].sort()) ctx.emit(FREED_EVENT, { unit: u, at, why: 'abandoned', by: g.side } satisfies FreedEvent);
        settlePrisoners(ctx);
        reAsk(ctx, d);
      },
    });
    r.action<Action & { units: PieceId[] }>({
      type: 'prisoners.exchange',
      decisionKinds: [PHASE_DECISION],
      legal: (env, d) => guardActions(env, d).filter((a) => a.type === 'prisoners.exchange') as never,
      validate: (env, a, d) => exchangeIllegal(env, guardPhaseSide(env, d), a.units),
      resolve(ctx, a, d) {
        const [first, second] = [...a.units].sort() as [PieceId, PieceId | undefined];
        const p = pieceOf(ctx, first);
        const ledger = (unit: PieceId, kind: 'captured' | 'released', vp: number) =>
          vp && ctx.emit('sk1.casualty', { unit, side: p.side, kind, defId: (p.tags[WAS_DEF] as string | undefined) ?? p.defId, vp, turn: ctx.state.turn, phase: ctx.state.phase, reason: 'prisoners exchanged (ASLRB A20.51)' });
        if (second) {
          // Two HS into one Unarmed squad: the second's CVP move to the squad.
          const held = heldCvp(ctx, second);
          ledger(second, 'released', -held);
          ledger(first, 'captured', held);
          ctx.emit('piece.replaced', { id: first, defId: UNARMED_SQUAD, from: UNARMED_HS, reason: 'prisoners exchanged (ASLRB A20.51)' });
          ctx.emit('asl.prisoners.exchanged', { units: [first, second], into: [first] });
        } else {
          const other = freshId(ctx, `${first}.x`);
          const held = heldCvp(ctx, first);
          const wasHs = statics(ctx).counters[(p.tags[WAS_DEF] as string | undefined) ?? '']?.kind === 'squad' ? (mmc(ctx, { ...p, defId: p.tags[WAS_DEF] as string })?.reducesTo ?? (p.tags[WAS_DEF] as string)) : (p.tags[WAS_DEF] as string);
          ctx.emit('piece.replaced', { id: first, defId: UNARMED_HS, from: UNARMED_SQUAD, reason: 'prisoners exchanged (ASLRB A20.51)' });
          ctx.emit('piece.created', { piece: { id: other, defId: UNARMED_HS, side: p.side, loc: { ...p.loc }, tags: { [PRISONER]: true, ...(wasHs ? { [WAS_DEF]: wasHs } : {}) } } });
          if (wasHs) setTags(ctx, first, { [WAS_DEF]: wasHs });
          const half = Math.floor(held / 2);
          ledger(first, 'released', -(held - half));
          ledger(other, 'captured', held - half);
          ctx.emit('asl.prisoners.exchanged', { units: [first], into: [first, other] });
        }
        reAsk(ctx, d);
      },
    });
    r.action<Action & { guard: PieceId }>({
      type: 'prisoners.guardDeploy',
      decisionKinds: [PHASE_DECISION],
      legal: (env, d) => guardActions(env, d).filter((a) => a.type === 'prisoners.guardDeploy') as never,
      validate: (env, a, d) => guardDeployIllegal(env, guardPhaseSide(env, d), a.guard),
      resolve(ctx, a, d) {
        const ps = prisonersOf(ctx, a.guard).map((p) => p.id);
        const second = freshId(ctx, `${a.guard}.g`);
        splitSquad(ctx, a.guard, second);
        // The prisoners go with the first HS while it has room, the rest with the second (the captor's choice, G3).
        const keep: PieceId[] = [];
        let room = guardRoom(ctx, pieceOf(ctx, a.guard)) + ps.reduce((n, u) => n + usNumber(ctx, pieceOf(ctx, u)), 0);
        for (const u of ps) {
          const n = usNumber(ctx, pieceOf(ctx, u));
          if (n <= room) {
            keep.push(u);
            room -= n;
          }
        }
        setGuard(ctx, ps.filter((u) => !keep.includes(u)), second, 'deploy', a.guard);
        ctx.emit('asl.prisoners.guardDeploy', { guard: a.guard, halves: [a.guard, second] });
        settlePrisoners(ctx);
        reAsk(ctx, d);
      },
    });

    // --------------------------------------------------------------- Massacre
    r.action<Action & { unit: PieceId; targets: PieceId[] }>({
      type: 'prisoners.massacre',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (!['PFPh', 'DFPh', 'AFPh'].includes(env.state.phase)) return [];
        return Object.values(env.state.pieces)
          .filter((p) => p.side === d.owner && p.loc.kind === 'hex')
          .sort(byId)
          .flatMap((p) => {
            const t = massacreTargets(env, p.id);
            return t.length && !massacreIllegal(env, d.owner, p.id, t) ? [{ type: 'prisoners.massacre', unit: p.id, targets: t }] : [];
          });
      },
      validate: (env, a, d) => massacreIllegal(env, d.owner, a.unit, a.targets),
      resolve(ctx, a, d) {
        ctx.emit(MASSACRE_EVENT, { side: d.owner, by: a.unit, units: [...a.targets].sort(), why: 'massacre' } satisfies MassacreEvent);
        for (const t of [...a.targets].sort()) if (ctx.state.pieces[t]?.loc.kind !== 'eliminated') eliminate(ctx, t, 'Massacre (ASLRB A20.4)');
        // "as if using a SW": its SW use of the phase.
        setTags(ctx, a.unit, { [T.swDestroyed]: ((pieceOf(ctx, a.unit).tags[T.swDestroyed] as number | undefined) ?? 0) + 1 });
        massacreConsequences(ctx, d.owner);
        ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
        reAsk(ctx, d);
      },
    });

    // --------------------------------------------------------------- fire (A20.54, A20.53)
    r.procedure<ApplyResultFn>(FP.applyResult, (next) => (ctx, attack: FireAttackCtx, column, finalDr, out) => {
      const firer = attack.side;
      const watch = new Map<PieceId, { side: SideId; abandonedBy?: SideId; vp: number }>();
      const guards = attack.targets.filter((t) => prisonersOf(ctx, t).length > 0);
      const outer = firing;
      firing = { prisoners: new Map(guards.map((g) => [g, prisonersOf(ctx, g).map((p) => p.id)])), selected: new Set() };
      for (const p of Object.values(ctx.state.pieces)) {
        if (p.loc.kind === 'eliminated') continue;
        if (isPrisoner(p) || isUnarmedDef(ctx, p)) watch.set(p.id, { side: p.side, vp: normalCvp(ctx, p), ...(p.tags[ABANDONED_BY] ? { abandonedBy: p.tags[ABANDONED_BY] as SideId } : {}) });
      }
      const mine = firing;
      try {
        next!(ctx, attack, column, finalDr, out);
      } finally {
        firing = outer;
      }
      for (const g of guards) if (out[g]) fireOnPrisoners(ctx, mine.prisoners.get(g) ?? [], out[g]!, mine.selected);
      for (const [id, w] of [...watch].sort(([a], [b]) => (a < b ? -1 : 1))) {
        if (ctx.state.pieces[id]?.loc.kind !== 'eliminated') continue;
        // A20.54: eliminated by its own side's fire, it counts double at once.
        if (w.side === firer) {
          const vp = w.vp;
          if (vp) ctx.emit('sk1.casualty', { unit: id, side: w.side, kind: 'captured', defId: pieceOf(ctx, id).defId, vp, turn: ctx.state.turn, phase: ctx.state.phase, reason: 'eliminated by its own side\'s fire: double (ASLRB A20.54)', double: 'ownFire' });
        }
        // A20.53: an abandoned prisoner eliminated by the side that abandoned it: Massacre at once.
        if (w.abandonedBy === firer) {
          ctx.emit(MASSACRE_EVENT, { side: firer, by: null, units: [id], why: 'abandoned' } satisfies MassacreEvent);
          massacreConsequences(ctx, firer);
        }
      }
    });

    // A20.54: the K/# Casualty Reduction and the #KIA eliminations fall by Random Selection on the Guard or its prisoners.
    r.procedure<RandomSelectFn>(MP.randomSelect, (next) => (ctx, candidates, count, label, opts) => {
      if (!firing || (label !== 'K result' && label !== 'KIA result')) return next!(ctx, candidates, count, label, opts);
      const extra = candidates.flatMap((c) => firing!.prisoners.get(c) ?? []).filter((id) => ctx.state.pieces[id]?.loc.kind === 'guarded');
      const chosen = next!(ctx, [...candidates, ...extra], count, label, opts);
      for (const c of chosen) firing.selected.add(c);
      return chosen;
    });

    // A20.53, Q&A to A11.22 & A20.55: prisoners do not go with a Guard withdrawing from Melee.
    r.on<{ from: LocId; units: PieceId[] }>({
      id: 'asl.guards.withdrew',
      event: 'asl.cc.withdrew',
      handler(ctx, ev) {
        for (const g of ev.payload.units) {
          const ps = prisonersOf(ctx, g);
          if (!ps.length) continue;
          const side = pieceOf(ctx, g).side;
          for (const p of ps) {
            const next = successors(ctx, ev.payload.from, side, [g]).find((x) => guardRoom(ctx, x) >= usNumber(ctx, p));
            if (next) setGuard(ctx, [p.id], next.id, 'succession', g);
            else free(ctx, p.id, ev.payload.from, 'escaped');
          }
        }
      },
    });

    // A20.54: "A non-prisoner, unarmed Infantry unit may not enter a Known enemy-occupied Location."
    r.contribute({
      id: 'asl.guards.unarmedEntry',
      query: 'move.stepIllegal',
      ref: 'ASLRB A20.54',
      apply(v, { ms, to }, env) {
        if (v) return v;
        if (!ms.units.some((u) => env.state.pieces[u] && isUnarmedDef(env, env.state.pieces[u]!))) return null;
        const side = env.state.pieces[ms.units[0]!]!.side;
        const known = personnelAt(env, to, otherSide(env.state, side)).some((e) => isKnownTo(env, e, side));
        return known ? 'An Unarmed unit may not enter a Known enemy-occupied Location (ASLRB A20.54)' : null;
      },
    });
    r.contribute({
      id: 'asl.guards.unarmedAdvance',
      query: 'advance.illegal',
      ref: 'ASLRB A20.54',
      apply(v, { units, to, side }, env) {
        if (v) return v;
        if (!units.some((u) => env.state.pieces[u] && isUnarmedDef(env, env.state.pieces[u]!))) return null;
        const known = personnelAt(env, to, otherSide(env.state, side)).some((e) => isKnownTo(env, e, side));
        return known ? 'An Unarmed unit may not enter a Known enemy-occupied Location (ASLRB A20.54)' : null;
      },
    });

    // A20.54, A4.14: Unarmed units "can be recaptured normally by CC or by any Infantry/Cavalry unit entering their Location
    // and engaging in an immediate CC attack during the MPh. If they fail to eliminate or recapture those unarmed units
    // during the MPh, they are considered in Melee thereafter and may move no farther."
    r.event<{ state: { loc: LocId; units: PieceId[] } | null }>({
      type: RECAPTURE_EXT,
      apply(d, p) {
        if (p.state) d.ext[RECAPTURE_EXT] = p.state;
        else delete d.ext[RECAPTURE_EXT];
      },
    });
    r.event<{ loc: LocId; units: PieceId[]; outcome: 'recaptured' | 'melee' }>({ type: RECAPTURE_EVENT, apply() {} });
    r.contribute({
      id: 'asl.guards.recaptureEntry',
      query: 'move.enemyEntryAllowed',
      ref: 'ASLRB A20.54, A4.14',
      apply: (v, { ms, to }, env) => v || recaptureTarget(env, ms, to).length > 0,
    });
    r.procedure<MoveEnterFn>(MOVE_ENTER, (next) => (ctx, ms, to, cost, woods, extra) => {
      const targets = ctx.state.phase === 'MPh' ? recaptureTarget(ctx, ms, to) : [];
      // Noted before the entry: the DEFENDER's First Fire and the mover's next decision follow within it.
      if (targets.length) ctx.emit(RECAPTURE_EXT, { state: { loc: to, units: [...ms.units].sort() } });
      next!(ctx, ms, to, cost, woods, extra);
    });
    // After the DEFENDER's First Fire: the immediate CC (the CCPh's declarations for that one Location, the Unarmed units
    // making no attack, Q&A to A11.22, A18.12 & A20.54).
    r.procedure<MoveHoldFn>(MOVE_BEFORE_RESUME, (next) => (ctx) => {
      const rc = ctx.state.ext[RECAPTURE_EXT] as { loc: LocId; units: PieceId[] } | undefined;
      if (!rc || rc.loc.startsWith('cc:')) return next!(ctx);
      const ms = moveState(ctx);
      const movers = rc.units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex' && locOf(ctx.state, ctx.state.pieces[u]!) === rc.loc);
      const unarmed = unarmedEnemyAt(ctx, rc.loc, ctx.state.attacker);
      if (!ms || !movers.length || !unarmed.length) {
        ctx.emit(RECAPTURE_EXT, { state: null });
        return next!(ctx);
      }
      ctx.emit(RECAPTURE_EXT, { state: { loc: `cc:${rc.loc}`, units: movers } });
      const top = ctx.state.decisions[ctx.state.decisions.length - 1];
      if (top?.kind === 'phase') ctx.popDecision(top.id);
      const barred = [...ccUnits(ctx, rc.loc, ctx.state.attacker).map((p) => p.id).filter((u) => !movers.includes(u)), ...unarmed.map((p) => p.id)];
      beginMphCc(ctx, rc.loc, barred);
      return true;
    });
    r.procedure<CcMphDoneFn>(CC_MPH_DONE, (next) => (ctx, hex) => {
      next?.(ctx, hex);
      const rc = ctx.state.ext[RECAPTURE_EXT] as { loc: LocId; units: PieceId[] } | undefined;
      if (!rc || rc.loc !== `cc:${hex}`) return;
      ctx.emit(RECAPTURE_EXT, { state: null });
      const left = unarmedEnemyAt(ctx, hex, ctx.state.attacker);
      ctx.emit(RECAPTURE_EVENT, { loc: hex, units: rc.units, outcome: left.length ? 'melee' : 'recaptured' });
      if (left.length) {
        // In Melee: they may move no farther; the Melee counter goes on.
        ctx.emit('hex.marker', { hex, key: 'melee', value: true });
        if (moveState(ctx)) moveInternals.finishStack(ctx);
      }
      moveInternals.reAskMover(ctx);
    });
    // A20.5: "All unarmed units have a FP factor of '(1)', which can be used only in CC vs Personnel": no IFT fire.
    r.contribute({
      id: 'asl.guards.unarmedNoFire',
      query: 'fire.illegal',
      ref: 'ASLRB A20.5',
      apply: (v, { decl }, env) => v ?? (decl.units.some((u) => env.state.pieces[u] && isUnarmedDef(env, env.state.pieces[u]!)) ? 'An Unarmed unit\'s (1) FP is usable only in CC (ASLRB A20.5)' : null),
    });
    // A prisoner is no CC combatant: "A CC attack against a Guard does not affect its prisoners" (A20.54), and an abandoned
    // one stays a prisoner while an enemy is in its Location (A20.5); only in the act of escape does it attack and can be
    // attacked (A20.55). So a prisoner beside its former Guard makes no CC Location, and no Melee (`asl.cc.meleeHolds`).
    r.contribute({
      id: 'asl.guards.prisonerNoCc',
      query: 'cc.units',
      layer: 900,
      ref: 'ASLRB A20.5, A20.54, A20.55',
      apply: (v, _c, env) => {
        const out = (id: PieceId) => !!env.state.pieces[id] && isNonCombatantPrisoner(env, env.state.pieces[id]!);
        return v.some(out) ? v.filter((id) => !out(id)) : v;
      },
    });
    // A7.212 confines a unit's fire to its Location only while "occupied by a Known enemy unit", and a Known Enemy Unit is
    // a "non-prisoner" one (Index): a prisoner abandoned beside its former Guard (A20.53) leaves it free to fire elsewhere.
    r.contribute({
      id: 'asl.guards.prisonerConfinesNoFire',
      query: 'fire.confinesFire',
      ref: 'ASLRB A7.212, A20.5',
      apply: (v, { unit }, env) => v && !(env.state.pieces[unit] && isPrisoner(env.state.pieces[unit]!)),
    });
    // The Unarmed units make no attack in that CC.
    r.contribute({
      id: 'asl.guards.recaptureNoAttack',
      query: 'cc.mayAttack',
      ref: 'ASLRB A20.54',
      apply: (v, { unit }, env) => v && !(ccStateOf(env)?.mph && env.state.pieces[unit] && isUnarmedDef(env, env.state.pieces[unit]!)),
    });

    // A20.552: who spent all MF in movement, noted as its move ends; the DR at the end of the MPh.
    r.procedure<MoveFinishFn>(MOVE_FINISH, (next) => (ctx) => {
      const ms = moveState(ctx);
      if (ms && !ms.vehicle) {
        for (const u of ms.units) {
          const p = ctx.state.pieces[u];
          if (p && p.loc.kind === 'hex' && isUnarmedDef(ctx, p) && !isPrisoner(p) && (ms.spent[u] ?? 0) >= (ms.allowance[u] ?? Infinity) && (ms.allowance[u] ?? 0) > 0) setTags(ctx, u, { [SCROUNGE_READY]: true });
        }
      }
      next!(ctx);
    });
    r.on<{ phase: string }>({
      id: 'asl.guards.scrounge',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase === 'MPh' && Object.values(ctx.state.pieces).some((p) => p.tags[SCROUNGE_READY] === true)) scrounge(ctx);
        if (ev.payload.phase === 'MPh' && ctx.state.ext[RECAPTURE_EXT]) ctx.emit(RECAPTURE_EXT, { state: null });
        // `escaping` belongs to the CCPh (A20.55).
        if (ev.payload.phase === 'CCPh') for (const p of Object.values(ctx.state.pieces).filter((x) => x.tags[ESCAPING] === true).sort(byId)) setTags(ctx, p.id, { [ESCAPING]: null });
      },
    });
  },
};
