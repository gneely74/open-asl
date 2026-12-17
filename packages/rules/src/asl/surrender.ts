import type { Action, Ctx, Decision, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, isVehicleDef, otherSide, statics, swHeldBy } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import { PHASE_DECISION, PHASE_DONE, type PhaseDoneFn } from '../common/turn';
import { isKnownTo } from '../sk1/known';
import { P as MP, eliminate, type FlushFn } from '../sk1/morale';
import { ROUT_FAILURE, ROUT_START_SIDE, routFinishableUninterdicted, routRequirement, type RoutFailureFn, type RoutStartSideFn } from '../sk1/rout';
import { T, inMelee, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { adjacent, isDisrupted } from './disruption';
import { isEncircled } from './encirclement';
import { isFanatic } from './fanatic';
import { isGurkha, isRussianSide, isSsUnit } from './nationality';
import { PRISONER_INTERRUPTS, WAS_DEF, capture, facesNoQuarter, guardRoom, invokeNoQuarter, isArmedPersonnel, isUnarmedDef, rearm, unarmedDefFor, usNumber } from './prisoners';

/**
 * Surrender (ASLRB A20.21, A19.12, A7.7) and No Quarter (A20.3).
 *
 * - A20.21: a broken Infantry unit in its RtPh, ADJACENT to a Known, Good Order, armed enemy Infantry unit and "unable to rout
 *   away from it or only able to rout while being subject to Interdiction or resorting to Low Crawl" surrenders to it as its
 *   prisoner "(captor's choice of unit receiving surrender if more than one unit qualifies)", its SW abandoned first. A unit in
 *   the same Location is ADJACENT for this (Q&A to Index "ADJACENT", A.8 & A20.21). The whole current rout path counts (Q&A
 *   to A20.21). "Regardless of ... if the possible unconcealed Interdictor is Known to it": with no "?" in play, every
 *   enemy unit not hidden is unconcealed and Known, so the rout's own Interdiction test is the one.
 * - A stack of broken units in a Location surrenders together, "accepted or rejected (20.3) as a stack"; what the Guards
 *   cannot hold (A20.51) is "freed as Unarmed (20.5)", the captor's choice.
 * - Disrupted (A19.12) or Encircled (A7.7) broken units surrender "even if it had a legal rout path"; a Disrupted unit also
 *   in any phase it shares a Location with such an enemy (A19.12), before the routs (Comprehensive Rout Example, Q2).
 * - Never: a pinned unit (A10.53: eliminated for Failure to Rout), Fanatics (A10.8), SS facing Russians (A25.11), units faced
 *   with No Quarter (A20.3); only in-Melee or vehicular enemies ADJACENT: no surrender (A20.21).
 * - A20.3: the captor may reject the surrender "at the instant of its capture and eliminate it instead": then every enemy unit
 *   facing that side "will subsequently always use Low Crawl or risk Interdiction to avoid surrendering—even if Disrupted".
 *   The rejected leader is eliminated where he stands and causes a LLMC (Q&A to A10.2, A20.21 & A20.3); a surrendering one
 *   causes none (Q&A to A10.2 & A20.21).
 * The captor answers an interrupt decision: the receiving unit on the map, or Refuse. A unit that breaks or is stopped during
 * its side's routs and must then surrender (Q&A to A10.5) surrenders at once to the receiving unit with the most room.
 */

export const SURRENDER_DECISION = 'asl.surrender';
export const SURRENDER_STACK_EVENT = 'asl.surrender';
export const SURRENDER_REFUSED_EVENT = 'asl.surrender.refused';
export const SURRENDER_FREED_EVENT = 'asl.surrender.freed';
/** Units whose rout failed beside a receiving unit during the routs, waiting for the captor's answer (A10.5, A20.21). */
export const FAILURE_PENDING_EVENT = 'asl.surrender.failurePending';
const FAILURE_EXT = 'asl.surrender.failure';
export const failurePending = (env: QueryEnv): PieceId[] => (env.state.ext[FAILURE_EXT] as PieceId[] | undefined) ?? [];

export type SurrenderWhy = 'rout' | 'disrupted' | 'encircled' | 'disruptedSame' | 'failure' | 'heatOfBattle';
/**
 * Heat of Battle Surrender (ASLRB A15.5): units given it, broken and Disrupted, that surrender "immediately to any ADJACENT
 * Known Good Order armed enemy Infantry ... as if they shared the same Location": asked of the captor as the next decision
 * is, like a rout's failure (A20.3 "a RtPh/Disrupted surrendering unit"). Only the affected unit, not its stack.
 */
export const HOB_PENDING_EVENT = 'asl.surrender.hobPending';
const HOB_EXT = 'asl.surrender.hob';
export const hobSurrenderPending = (env: QueryEnv): PieceId[] => (env.state.ext[HOB_EXT] as PieceId[] | undefined) ?? [];
/** Queue a Heat of Battle Surrender (A15.5) for the captor's answer at the next decision. */
export function queueHobSurrender(ctx: Ctx, unit: PieceId) {
  ctx.emit(HOB_PENDING_EVENT, { units: [...hobSurrenderPending(ctx), unit].filter((x, i, a) => a.indexOf(x) === i).sort() });
}
export interface SurrenderStackEvent {
  side: SideId;
  units: PieceId[];
  at: LocId;
  why: SurrenderWhy;
  receivers: PieceId[];
}
export interface SurrenderAcceptAction extends Action {
  type: 'surrender.accept';
  to: PieceId;
  units: PieceId[];
}
export interface SurrenderFreeAction extends Action {
  type: 'surrender.free';
  unit: PieceId;
}
export interface SurrenderDecisionData {
  at: LocId;
  units: PieceId[];
  why: SurrenderWhy;
  /** 'rtph': the routing side's step resumes after; 'any': a decision interrupted (A19.12 "during any phase"). */
  context: 'rtph' | 'any';
  side: SideId;
  /** Some unit of the stack has been accepted: no refusal any more (A20.3 "as a stack"). */
  accepted?: true;
}

// ---------------------------------------------------------------------------------------------------- who surrenders

/** SS counters (A25.11). */

/** Why `p` never surrenders by the RtPh method to `captor` (A20.21, A19.12), or null. */
export function surrenderExempt(env: QueryEnv, p: Piece, captor: SideId): string | null {
  if (isFanatic(p)) return 'Fanatic: never surrenders (ASLRB A10.8, A20.21)';
  // Every SS MMC, the SS Assault Engineers included, not a Late War SS Conscript (A25.11, A25.111).
  if (isSsUnit(env, p) && isRussianSide(env, captor)) return 'SS facing Russians: never surrender (ASLRB A25.11, A20.21)';
  if (isGurkha(p)) return 'Gurkha: never surrenders by the RtPh method (ASLRB A25.43, A20.21)';
  if (facesNoQuarter(env, p.side)) return 'No Quarter: never surrenders (ASLRB A20.3)';
  return null;
}

/**
 * The enemy units `p` would surrender to (A20.21, A19.12): Known, Good Order, armed, Infantry (non-vehicular), not in Melee,
 * in its Location or ADJACENT (`adjacentToo`), by id.
 */
export function receiversOf(env: QueryEnv, p: Piece, adjacentToo: boolean): Piece[] {
  const loc = locOf(env.state, p);
  if (!loc) return [];
  const enemy = otherSide(env.state, p.side);
  return Object.values(env.state.pieces)
    .filter((e) => e.side === enemy && e.loc.kind === 'hex' && !isVehicleDef(defOf(env, e)) && isArmedPersonnel(env, e) && isGoodOrder(env, e) && isKnownTo(env, e, p.side))
    .filter((e) => {
      const el = locOf(env.state, e)!;
      return el === loc || (adjacentToo && adjacent(env, loc, el));
    })
    .sort(byId);
}

/** Why a broken unit of the side routing surrenders at the start of its rout step, or null (A20.21, A19.12, A7.7). */
export function rtphSurrender(env: QueryEnv, p: Piece): SurrenderWhy | null {
  if (p.loc.kind !== 'hex' || !isBroken(p) || isPinned(p) || (!mmc(env, p) && !smc(env, p))) return null;
  const loc = locOf(env.state, p)!;
  if (inMelee(env, loc)) return null;
  const takers = receiversOf(env, p, true);
  if (!takers.length || surrenderExempt(env, p, takers[0]!.side)) return null;
  if (isDisrupted(p)) return 'disrupted';
  const asRouting: Piece = { ...p, tags: { ...p.tags, [T.dm]: true } };
  if (!routRequirement(env, asRouting)) return null;
  if (isEncircled(env, p.id)) return 'encircled';
  return routFinishableUninterdicted(env, p.id) ? null : 'rout';
}

/** The first Location (by id) where units of `side` must surrender now, and those units. */
function nextStack(env: QueryEnv, side: SideId, rtph: boolean): { at: LocId; units: PieceId[]; why: SurrenderWhy } | null {
  const byLoc = new Map<LocId, { units: PieceId[]; why: SurrenderWhy }>();
  for (const p of Object.values(env.state.pieces).filter((x) => x.side === side && x.loc.kind === 'hex').sort(byId)) {
    const why = rtph
      ? rtphSurrender(env, p)
      : hobSurrenderPending(env).includes(p.id) && isBroken(p) && receiversOf(env, p, true).length
        ? 'heatOfBattle'
        : sameLocationDisrupted(env, p)
          ? 'disruptedSame'
          : failurePending(env).includes(p.id) && isBroken(p) && receiversOf(env, p, true).length
            ? 'failure'
            : null;
    if (!why) continue;
    const at = locOf(env.state, p)!;
    const cur = byLoc.get(at);
    byLoc.set(at, { units: [...(cur?.units ?? []), p.id], why: cur?.why ?? why });
  }
  const first = [...byLoc.keys()].sort()[0];
  return first ? { at: first, ...byLoc.get(first)! } : null;
}

/** A19.12 "during any phase it occupies the same Location as" a receiving enemy: a Disrupted unit, unless facing No Quarter. */
function sameLocationDisrupted(env: QueryEnv, p: Piece): boolean {
  if (!isDisrupted(p) || p.loc.kind !== 'hex' || isFanatic(p)) return false;
  const takers = receiversOf(env, p, false);
  return takers.length > 0 && !surrenderExempt(env, p, takers[0]!.side);
}

/** Receivers for the stack still to be placed: every unit any of them would surrender to. */
export function stackReceivers(env: QueryEnv, d: SurrenderDecisionData): Piece[] {
  const units = surrenderRemaining(env, d);
  const adj = d.why !== 'disruptedSame';
  const ids = new Set(units.flatMap((u) => receiversOf(env, pieceOf(env, u), adj).map((e) => e.id)));
  return [...ids].sort().map((id) => pieceOf(env, id));
}

/** The units of the surrendering stack not yet taken or freed. */
export const surrenderRemaining = (env: QueryEnv, d: SurrenderDecisionData): PieceId[] => d.units.filter((u) => env.state.pieces[u]?.loc.kind === 'hex' && !isUnarmedDef(env, env.state.pieces[u]!) && locOf(env.state, env.state.pieces[u]!) === d.at);

/** The units `to` can take of `units`, in order, while its room lasts (A20.51). */
export function fitting(env: QueryEnv, to: Piece, units: PieceId[]): PieceId[] {
  let room = guardRoom(env, to);
  const out: PieceId[] = [];
  for (const u of units) {
    const n = usNumber(env, pieceOf(env, u));
    if (n <= room) {
      out.push(u);
      room -= n;
    }
  }
  return out;
}

export function acceptIllegal(env: QueryEnv, d: SurrenderDecisionData, to: PieceId, units: PieceId[]): string | null {
  const left = surrenderRemaining(env, d);
  if (!units.length) return 'Name the units taken';
  if (units.some((u) => !left.includes(u))) return 'Not a unit of this surrender';
  const g = env.state.pieces[to];
  if (!g || !stackReceivers(env, d).some((e) => e.id === to)) return 'Not a unit that may receive this surrender (ASLRB A20.21)';
  const us = units.reduce((n, u) => n + usNumber(env, pieceOf(env, u)), 0);
  if (us > guardRoom(env, g)) return `Over its capacity: ${us} US# > ${Math.max(0, guardRoom(env, g))} left (ASLRB A20.51)`;
  return null;
}

export function freeIllegal(env: QueryEnv, d: SurrenderDecisionData, unit: PieceId): string | null {
  if (!surrenderRemaining(env, d).includes(unit)) return 'Not a unit of this surrender';
  const n = usNumber(env, pieceOf(env, unit));
  if (stackReceivers(env, d).some((g) => guardRoom(env, g) >= n)) return 'A Guard still has room for it: only the excess is freed (ASLRB A20.21)';
  return null;
}

// ---------------------------------------------------------------------------------------------------- doing it

function ask(ctx: Ctx, side: SideId, stack: { at: LocId; units: PieceId[]; why: SurrenderWhy }, context: SurrenderDecisionData['context']) {
  const receivers = stack.units.flatMap((u) => receiversOf(ctx, pieceOf(ctx, u), stack.why !== 'disruptedSame'));
  const captor = otherSide(ctx.state, side);
  ctx.emit(SURRENDER_STACK_EVENT, { side, units: stack.units, at: stack.at, why: stack.why, receivers: [...new Set(receivers.map((r) => r.id))].sort() } satisfies SurrenderStackEvent);
  ctx.pushDecision({ kind: SURRENDER_DECISION, owner: captor, deadlineClass: 'interrupt', data: { ...stack, context, side } satisfies SurrenderDecisionData as unknown as Record<string, unknown> });
}

/** Freed as Unarmed in its own Location (A20.21 "the excess units ... are freed as Unarmed"): its SW abandoned there (A20.24). */
function freeAsUnarmed(ctx: Ctx, unit: PieceId) {
  const p = pieceOf(ctx, unit);
  for (const w of swHeldBy(ctx.state, unit).sort(byId)) ctx.emit('piece.moved', { id: w.id, loc: { ...p.loc } });
  if (mmc(ctx, p)) ctx.emit('piece.replaced', { id: unit, defId: unarmedDefFor(ctx, p), from: p.defId, reason: 'freed as Unarmed' });
  const clear = Object.fromEntries(Object.keys(p.tags).filter((k) => k !== T.wounds && k !== 'lastHex').map((k) => [k, null]));
  setTags(ctx, unit, { ...clear, ...(mmc(ctx, p) ? { [WAS_DEF]: p.defId } : {}) });
  ctx.emit(SURRENDER_FREED_EVENT, { unit, at: locOf(ctx.state, p)! });
}

/** A20.551: an Unarmed unit of the captor's in the surrendering unit's Location may be rearmed at once. */
function rearmBeside(ctx: Ctx, at: LocId, captor: SideId) {
  const u = Object.values(ctx.state.pieces).filter((p) => p.side === captor && p.loc.kind === 'hex' && locOf(ctx.state, p) === at && isUnarmedDef(ctx, p) && p.tags['prisoner'] !== true).sort(byId)[0];
  if (u) rearm(ctx, u.id, 'an armed enemy unit in its Location surrendered (ASLRB A20.551)');
}

/** The stack is settled: back to what was interrupted. */
function finish(ctx: Ctx, d: Decision) {
  const data = d.data as unknown as SurrenderDecisionData;
  ctx.popDecision(d.id);
  ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
  if (data.context === 'any') {
    for (const side of ctx.state.sides) {
      const next = nextStack(ctx, side, false);
      if (next) return ask(ctx, side, next, 'any');
    }
    return;
  }
  ctx.proc<RoutStartSideFn>(ROUT_START_SIDE)(ctx, data.side);
  if (ctx.state.decisions.length === 0) {
    const decision: Decision = { id: 'auto', kind: PHASE_DECISION, owner: data.side, deadlineClass: 'turn' };
    ctx.proc<PhaseDoneFn>(PHASE_DONE)(ctx, decision);
  }
}

/** After a unit is taken or freed: the same decision goes on (renewed) while units of the stack remain. */
function goOn(ctx: Ctx, d: Decision, accepted: boolean) {
  const data = d.data as unknown as SurrenderDecisionData;
  const left = surrenderRemaining(ctx, data);
  if (!left.length) return finish(ctx, d);
  ctx.popDecision(d.id);
  ctx.pushDecision({ kind: SURRENDER_DECISION, owner: d.owner, deadlineClass: 'interrupt', data: { ...data, units: left, ...(accepted || data.accepted ? { accepted: true } : {}) } as unknown as Record<string, unknown> });
}

/** The captor's default (a timeout, or a surrender during the routs): every unit to the receiving unit with most room, the rest freed. */
export function defaultAnswer(env: QueryEnv, d: SurrenderDecisionData): Omit<SurrenderAcceptAction, 'side' | 'decisionId'> | Omit<SurrenderFreeAction, 'side' | 'decisionId'> | null {
  const left = surrenderRemaining(env, d);
  if (!left.length) return null;
  const best = stackReceivers(env, d).sort((a, b) => guardRoom(env, b) - guardRoom(env, a) || byId(a, b))[0];
  const fit = best ? fitting(env, best, left) : [];
  if (best && fit.length) return { type: 'surrender.accept', to: best.id, units: fit };
  return { type: 'surrender.free', unit: left[0]! };
}

export const aslSurrenderModule: RuleModule = {
  id: 'asl.surrender',
  ref: 'ASLRB A20.21, A20.3, A19.12, A7.7',
  summary: 'Surrender in the RtPh (and a Disrupted unit in any phase), the captor\'s choice of receiving unit, No Quarter.',
  requires: ['sk1.rout', 'asl.prisoners', 'asl.disruption', 'asl.encirclement'],
  install(r) {
    r.event<SurrenderStackEvent>({ type: SURRENDER_STACK_EVENT, apply() {} });
    r.event<{ side: SideId; units: PieceId[]; at: LocId }>({ type: SURRENDER_REFUSED_EVENT, apply() {} });
    r.event<{ unit: PieceId; at: LocId }>({ type: SURRENDER_FREED_EVENT, apply() {} });
    r.event<{ units: PieceId[] }>({
      type: HOB_PENDING_EVENT,
      apply(d, p) {
        if (p.units.length) d.ext[HOB_EXT] = p.units;
        else delete d.ext[HOB_EXT];
      },
    });
    r.event<{ units: PieceId[] }>({
      type: FAILURE_PENDING_EVENT,
      apply(d, p) {
        if (p.units.length) d.ext[FAILURE_EXT] = p.units;
        else delete d.ext[FAILURE_EXT];
      },
    });

    // Who surrenders asks first, before the routs (after the Voluntary Breaks: the volBreak step wraps this one).
    r.procedure<RoutStartSideFn>(ROUT_START_SIDE, (next) => (ctx, side) => {
      const stack = nextStack(ctx, side, true);
      if (stack) {
        ask(ctx, side, stack, 'rtph');
        return;
      }
      next!(ctx, side);
    });

    // A rout's Failure to Rout where a receiving unit qualifies is a surrender instead (A10.5 "[EXC: Surrender; 20.21]";
    // Q&A to A10.5: a router stopped "will Surrender or be eliminated"), to the unit with most room; a pinned unit is
    // eliminated (A10.53).
    r.procedure<RoutFailureFn>(ROUT_FAILURE, (next) => (ctx, unit, reason) => {
      const p = ctx.state.pieces[unit];
      // Only a unit that cannot rout away without Interdiction or Low Crawl (A20.21); one that could and did not is
      // eliminated for Failure to Rout (A10.5). Pinned: eliminated (A10.53).
      const takers = p && p.loc.kind === 'hex' && !isPinned(p) && !surrenderExemptAny(ctx, p) && !routFinishableUninterdicted(ctx, unit) ? receiversOf(ctx, p, true) : [];
      if (!p || !takers.length) return next!(ctx, unit, reason);
      // The captor is asked as the next decision is (A20.3 "at the instant of its capture"); refused, it is eliminated.
      ctx.emit(FAILURE_PENDING_EVENT, { units: [...failurePending(ctx), unit].filter((x, i, a) => a.indexOf(x) === i).sort() });
    });
    r.contribute({
      id: 'asl.surrender.to',
      query: 'rout.surrenderTo',
      ref: 'ASLRB A20.21',
      apply(v, { unit }, env) {
        if (v) return v;
        const p = env.state.pieces[unit];
        return p && rtphSurrender(env, p) ? (receiversOf(env, p, true)[0]?.id ?? null) : null;
      },
    });

    r.action<SurrenderAcceptAction>({
      type: 'surrender.accept',
      decisionKinds: [SURRENDER_DECISION],
      legal(env, d) {
        const data = d.data as unknown as SurrenderDecisionData;
        const left = surrenderRemaining(env, data);
        const out: Omit<SurrenderAcceptAction, 'side' | 'decisionId'>[] = [];
        for (const g of stackReceivers(env, data)) {
          const fit = fitting(env, g, left);
          if (fit.length) out.push({ type: 'surrender.accept', to: g.id, units: fit });
          if (left.length > 1) for (const u of fit) if (fit.length > 1) out.push({ type: 'surrender.accept', to: g.id, units: [u] });
        }
        return out;
      },
      validate: (env, a, d) => acceptIllegal(env, d.data as unknown as SurrenderDecisionData, a.to, a.units),
      resolve(ctx, a, d) {
        const data = d.data as unknown as SurrenderDecisionData;
        for (const u of [...a.units].sort()) capture(ctx, u, a.to, 'surrender');
        rearmBeside(ctx, data.at, d.owner);
        goOn(ctx, d, true);
      },
    });
    r.action<SurrenderFreeAction>({
      type: 'surrender.free',
      decisionKinds: [SURRENDER_DECISION],
      legal: (env, d) =>
        surrenderRemaining(env, d.data as unknown as SurrenderDecisionData)
          .filter((u) => !freeIllegal(env, d.data as unknown as SurrenderDecisionData, u))
          .map((unit) => ({ type: 'surrender.free', unit })),
      validate: (env, a, d) => freeIllegal(env, d.data as unknown as SurrenderDecisionData, a.unit),
      resolve(ctx, a, d) {
        freeAsUnarmed(ctx, a.unit);
        goOn(ctx, d, false);
      },
    });
    r.action<Action & { type: 'surrender.refuse' }>({
      type: 'surrender.refuse',
      decisionKinds: [SURRENDER_DECISION],
      legal: (env, d) => ((d.data as unknown as SurrenderDecisionData).accepted ? [] : [{ type: 'surrender.refuse' }]),
      validate: (_env, _a, d) => ((d.data as unknown as SurrenderDecisionData).accepted ? 'Part of the stack is already taken: a stack is accepted or rejected as a stack (ASLRB A20.21)' : null),
      resolve(ctx, _a, d) {
        const data = d.data as unknown as SurrenderDecisionData;
        const units = surrenderRemaining(ctx, data);
        ctx.emit(SURRENDER_REFUSED_EVENT, { side: data.side, units, at: data.at });
        // Eliminated where it stands; a leader's elimination causes a LLMC (Q&A to A10.2, A20.21 & A20.3).
        for (const u of units) if (ctx.state.pieces[u]?.loc.kind === 'hex') eliminate(ctx, u, 'surrender refused: No Quarter (ASLRB A20.3)');
        invokeNoQuarter(ctx, d.owner, 'refused');
        finish(ctx, d);
      },
    });
    r.autoResolver({
      id: 'asl.surrender.timeout',
      decisionKind: SURRENDER_DECISION,
      resolve: (env, d, reason) => (reason === 'timeout' ? defaultAnswer(env, d.data as unknown as SurrenderDecisionData) : null),
    });

    // A19.12 "during any phase": a Disrupted unit sharing a Location with a receiving enemy surrenders as soon as the game
    // asks for a decision, before it is answered.
    r.on({
      id: 'asl.surrender.disruptedSame',
      event: 'decision.pushed',
      handler(ctx) {
        if (ctx.state.result || ctx.state.phase === 'setup') return;
        const top = ctx.state.decisions[ctx.state.decisions.length - 1];
        if (!top || ctx.state.decisions.some((x) => PRISONER_INTERRUPTS.includes(x.kind))) return;
        // A rout's failure beside a receiving unit: still there to surrender, else the Failure to Rout stands (A10.5).
        const pend = failurePending(ctx);
        if (pend.length) {
          const live = pend.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex' && isBroken(ctx.state.pieces[u]!));
          for (const u of live.filter((x) => !receiversOf(ctx, pieceOf(ctx, x), true).length)) eliminate(ctx, u, 'failure to rout');
          const keep = live.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex');
          if (keep.length !== pend.length) ctx.emit(FAILURE_PENDING_EVENT, { units: keep });
          if (live.length !== keep.length) ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
        }
        for (const side of ctx.state.sides) {
          const stack = nextStack(ctx, side, false);
          if (stack) {
            // A Heat of Battle Surrender is asked once (A15.5 "immediately"): the units asked leave the queue.
            const hob = hobSurrenderPending(ctx);
            if (stack.why === 'heatOfBattle') ctx.emit(HOB_PENDING_EVENT, { units: hob.filter((u) => !stack.units.includes(u)) });
            ask(ctx, side, stack, 'any');
            return;
          }
        }
        // A15.5 "If no such enemy unit is ADJACENT, the unit is only Disrupted instead": nothing more to ask.
        if (hobSurrenderPending(ctx).length) ctx.emit(HOB_PENDING_EVENT, { units: [] });
      },
    });
  },
};

/** Exempt from surrender whoever would receive it (A20.21). */
function surrenderExemptAny(env: QueryEnv, p: Piece): boolean {
  return !!surrenderExempt(env, p, otherSide(env.state, p.side));
}
