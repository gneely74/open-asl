import type { Action, Ctx, Decision, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, isVehicleDef, otherSide, swHeldBy } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import { PHASE_DECISION, PHASE_DONE, type PhaseDoneFn } from '../common/turn';
import { hasLos, isKnownTo } from '../sk1/known';
import { P as MP, type FlushFn, type UnitFn } from '../sk1/morale';
import { ROUT_START_SIDE, routFinishable, routRequirement, type RoutStartSideFn } from '../sk1/rout';
import { rtphSurrender } from './surrender';
import { T, gun, inMelee, isBroken, isMalf, mmc, pieceOf, smc, sw } from '../sk1/status';
import { hiddenActs } from '../sk2/hip';
import { isHidden } from '../sk2/status';
import { adjacent } from './disruption';
import { blazeAt, cannotBreak } from './fire';

/**
 * Voluntary Break (ASLRB A10.41, A10.62, A10.532; the Comprehensive Rout Example).
 *
 * "Units within both the LOS and Normal Range per A10.532 of an armed, unbroken Known enemy ground—and/or ADJACENT to any
 * unbroken enemy ground unit—may voluntarily break (even if pinned) at the start of the RtPh so as to be able to rout during
 * that RtPh (but only if breaking will not cause their immediate Reduction or elimination)."
 * - A step of its own at the start of each side's rout step, before any unit routs ("which it must declare before any units
 *   rout"); the DEFENDER's after the ATTACKER has finished its routs (Q&A to A10.41). The Disrupted units surrender after
 *   it, then the routs begin.
 * - Normal Range is capped at 16 hexes, ordnance and vehicles at 16; "A leader without a SW has no range" (A10.532). A pinned
 *   enemy still counts (Q&A to A10.5, A10.532 & A10.62).
 * - The ADJACENT clause asks for no Known unit: an enemy under a "?" counts. So the step is offered beside any enemy "?" stack,
 *   real or Dummy alike, since which it is may not be told by the offer (A12.1 footnote 18). Declared beside Dummies alone,
 *   the break is refused: a Dummy is no unit (A12.11), so nothing permits it; the unit stays as it was, and the Dummy stacks
 *   ADJACENT to it are revealed and removed (the "?" owner's side record shows them empty; `asl.volBreak.refused`).
 * - A hidden (HIP) enemy does not: it is on no
 *   board but a side record, and "A hidden unit may sacrifice its hidden status and become concealed ... to affect an enemy
 *   unit during that unit's RtPh" (A12.32), its owner's choice; until it does, the breaking player is offered nothing on
 *   its account (legality never rests on a secret, A12.3).
 * - Not if it would be Reduced or eliminated: a unit with no broken side, or one that, broken, would have to rout and could
 *   reach no legal end to a rout on the current Known enemy units (Failure to Rout; Q&A to A10.41); Interdiction on the way
 *   is no bar. Not in Melee (it could not rout, A11.16); a unit in a Blaze breaks by the B25.4 step instead.
 * - The break is a break: broken, DM (A10.62), Pin and CX off; a leader so broken causes the LLTC (A10.2). No MC is taken:
 *   no ELR, Disruption, CVP or Field Promotion.
 * No break into an immediate surrender (Q&A to A10.41 & A20.21: `rtphSurrender`).
 */

export const VOL_BREAK_DECISION = 'volBreak';
export const VOL_BREAK_EXT = 'asl.volBreak';
export const VOL_BREAK_EVENT = 'asl.volBreak';
export interface VolBreakState {
  side: SideId;
  /** The side has ended its Voluntary Break step: its routs may begin. */
  done: boolean;
}
export interface VolBreakEvent {
  unit: PieceId;
  /** The enemy unit that permitted it, and how. */
  by: PieceId;
  clause: 'range' | 'adjacent';
}
export type VolBreakAction = Action & { type: 'rout.volBreak'; unit: PieceId };
/** A Voluntary Break declared beside enemy "?" stacks that held only Dummies: refused, those stacks revealed (A10.41, A12.11). */
export const VOL_BREAK_REFUSED_EVENT = 'asl.volBreak.refused';
export interface VolBreakRefusedEvent {
  unit: PieceId;
  /** The enemy side's "?" stacks ADJACENT to the unit, every one a Dummy stack. */
  side: SideId;
  locs: LocId[];
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /**
     * Whether the side's Voluntary Break step opens though none of its units may break: a condition the other side can
     * know holds where a unit it cannot see could (a "?" stack, real or Dummy alike; A12.1 footnote 18).
     */
    'rout.volBreakOpens': { ctx: { side: SideId }; value: boolean };
    /**
     * The enemy "?" stacks ADJACENT to `unit` (a "?" counter of each, in Location order), real or Dummy alike: what the ADJACENT
     * clause of A10.41 may rest on as the breaking side sees it. None without the full concealment rules.
     */
    'rout.volBreakCz': { ctx: { unit: PieceId }; value: PieceId[] };
  }
}

const volState = (env: QueryEnv) => env.state.ext[VOL_BREAK_EXT] as VolBreakState | undefined;

const isPersonnel = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);
const isGroundUnit = (env: QueryEnv, p: Piece) => isPersonnel(env, p) || (isVehicleDef(defOf(env, p)) && p.tags['wreck'] !== true);

/** A unit's Normal Range for A10.532: its own, or its longest SW's; ordnance, Guns and vehicles 16; a leader without a SW none. */
export function normalRange(env: QueryEnv, p: Piece): number {
  const held = swHeldBy(env.state, p.id).filter((w) => !isMalf(w));
  const swRange = Math.max(0, ...held.map((w) => (gun(env, w) ? 16 : (sw(env, w)?.range ?? 0))));
  const own = mmc(env, p)?.range ?? 0;
  const vehicle = isVehicleDef(defOf(env, p)) ? 16 : 0;
  return Math.min(16, Math.max(own, swRange, vehicle));
}

/**
 * What permits `p` to break voluntarily: a Known enemy in LOS and Normal Range, or an enemy on the board ADJACENT (Known or
 * under a "?"; never a hidden one, A12.32); null when none does.
 */
export function volBreakEnabler(env: QueryEnv, p: Piece): { by: Piece; clause: VolBreakEvent['clause'] } | null {
  const loc = locOf(env.state, p);
  if (!loc) return null;
  const enemy = otherSide(env.state, p.side);
  const all = Object.values(env.state.pieces)
    .filter((e) => e.side === enemy && e.loc.kind === 'hex' && isGroundUnit(env, e) && !isBroken(e))
    .sort(byId);
  const map = (env.statics as { map: { distance(a: string, b: string): number } }).map;
  const known = all.filter((e) => isKnownTo(env, e, p.side));
  for (const e of known) {
    const el = locOf(env.state, e)!;
    const range = normalRange(env, e);
    if (range > 0 && map.distance(el.split(':')[0]!, loc.split(':')[0]!) <= range && hasLos(env, el, loc)) return { by: e, clause: 'range' };
  }
  const near = (e: Piece) => adjacent(env, loc, locOf(env.state, e)!);
  const k = known.find(near) ?? all.find((e) => !isKnownTo(env, e, p.side) && !isHidden(e) && near(e));
  if (k) return { by: k, clause: 'adjacent' };
  // An enemy "?" stack ADJACENT with no unit beneath: offered all the same (the "?" may not tell), refused when declared.
  const cz = env.query('rout.volBreakCz', { unit: p.id }, [])[0];
  return cz && env.state.pieces[cz] ? { by: env.state.pieces[cz]!, clause: 'adjacent' } : null;
}

/** Whether what permits `p` to break is only enemy "?" stacks with no unit beneath (Dummies): the break is then refused. */
const dummiesOnly = (env: QueryEnv, p: Piece, by: Piece): boolean => !isGroundUnit(env, by) && env.query('rout.volBreakCz', { unit: p.id }, []).includes(by.id);

export const VB_NO_ENEMY = 'No armed, unbroken Known enemy has it in LOS and Normal Range, nor is an unbroken enemy ground unit ADJACENT (ASLRB A10.41)';
export const VB_FAILURE_TO_ROUT = 'Broken, it could not rout without being eliminated for Failure to Rout (ASLRB A10.41)';
export const VB_SURRENDER = 'Broken, it would surrender at once (Q&A to ASLRB A10.41 & A20.21)';
export const VB_MELEE = 'In Melee: it could not rout (ASLRB A11.16)';
export const VB_NO_BROKEN_SIDE = 'It has no broken side: breaking would Reduce it (ASLRB A10.41)';
export const VB_BLAZE = 'In a Blaze: it breaks by the Blaze step (ASLRB B25.4)';

/**
 * The answers already worked out for a state: the Failure to Rout test plans a rout, and the step, `legal()`, `validate` and the
 * wheel all ask for the same units of the same (immutable) state.
 */
const answers = new WeakMap<object, Map<PieceId, string | null>>();

/** Why `unit` may not break voluntarily now, or null (ASLRB A10.41). Whose step it is, is the caller's question. */
export function volBreakIllegal(env: QueryEnv, unit: PieceId): string | null {
  let known = answers.get(env.state);
  if (!known) answers.set(env.state, (known = new Map()));
  if (known.has(unit)) return known.get(unit)!;
  const why = volBreakIllegalNow(env, unit);
  known.set(unit, why);
  return why;
}

function volBreakIllegalNow(env: QueryEnv, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.loc.kind !== 'hex' || !isPersonnel(env, p)) return 'Only Infantry on the map may break voluntarily';
  if (isBroken(p)) return 'Already broken';
  if (cannotBreak(env, p)) return VB_NO_BROKEN_SIDE;
  const loc = locOf(env.state, p)!;
  if (inMelee(env, loc)) return VB_MELEE;
  if (blazeAt(env, loc)) return VB_BLAZE;
  if (!volBreakEnabler(env, p)) return VB_NO_ENEMY;
  // Broken where it stands, would it have to rout, and could it? (Failure to Rout on the current Known enemy units.)
  const asBroken: Piece = { ...p, tags: { ...p.tags, [T.broken]: true, [T.dm]: true, [T.pinned]: null as never } };
  if (routRequirement(env, asBroken) && !routFinishable(env, unit)) return VB_FAILURE_TO_ROUT;
  // No Voluntary Break into an immediate surrender (A20.21).
  if (rtphSurrender(env, asBroken)) return VB_SURRENDER;
  return null;
}

/**
 * The units of `side` that may break voluntarily now. A hidden unit may: it is first placed beneath a "?", which the break
 * then costs it (Q&A [K33] to A12.14 & A12.3: a hidden MMC may "voluntarily break ... in order to rout with a still
 * concealed/hidden leader"; A12.31, A12.14).
 */
export function volBreakers(env: QueryEnv, side: SideId): PieceId[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && isPersonnel(env, p) && !isBroken(p))
    .sort(byId)
    .filter((p) => volBreakIllegal(env, p.id) === null)
    .map((p) => p.id);
}

/** The side's Voluntary Break step under way, if any. */
export const volBreakStep = (env: QueryEnv): VolBreakState | undefined => {
  const st = volState(env);
  return st && !st.done && env.state.phase === 'RtPh' ? st : undefined;
};

/** The step's units as the decision shows them: hidden ones are found by its owner's `legal()`, never named in it. */
function ask(ctx: Ctx, side: SideId, units: PieceId[]) {
  ctx.pushDecision({ kind: VOL_BREAK_DECISION, owner: side, deadlineClass: 'interrupt', data: { units: units.filter((u) => !isHidden(ctx.state.pieces[u]!)) } });
}

/**
 * Whether the step is open to `side` on what the other side can see (A12.1 footnote 18): a unit it sees that may break, or a
 * public condition where a "?" or a hidden unit could be (`rout.volBreakOpens`); never on a hidden unit itself.
 */
const stepOpens = (env: QueryEnv, side: SideId, units: PieceId[]): boolean => units.some((u) => !isHidden(env.state.pieces[u]!)) || env.query('rout.volBreakOpens', { side }, false);

/**
 * Whether the side's Voluntary Break step is still to come before its routs (A10.41: "at the start of the RtPh", before any
 * unit routs): `ROUT_START_SIDE` will open it, and run again when it is over.
 */
export function volBreakStepPending(env: QueryEnv, side: SideId): boolean {
  const st = volState(env);
  return !(st && st.side === side && st.done) && stepOpens(env, side, volBreakers(env, side));
}

/** The side's step is over: its routs begin (the rest of its rout step), and its end if nothing is left to rout. */
function finish(ctx: Ctx, side: SideId) {
  ctx.emit('asl.volBreak.state', { state: { side, done: true } satisfies VolBreakState });
  ctx.proc<RoutStartSideFn>(ROUT_START_SIDE)(ctx, side);
  if (ctx.state.decisions.length === 0) {
    const decision: Decision = { id: 'auto', kind: PHASE_DECISION, owner: side, deadlineClass: 'turn' };
    ctx.proc<PhaseDoneFn>(PHASE_DONE)(ctx, decision);
  }
}

export const aslVolBreakModule: RuleModule = {
  id: 'asl.volBreak',
  ref: 'ASLRB A10.41, A10.532, A10.62',
  summary: 'Voluntary Break: a step at the start of each side\'s rout step; LOS and Normal Range, or ADJACENT; no break into Failure to Rout.',
  requires: ['sk1.rout', 'asl.fire', 'asl.disruption'],
  install(r) {
    r.event<{ state: VolBreakState | null }>({
      type: 'asl.volBreak.state',
      apply(d, p) {
        if (p.state) d.ext[VOL_BREAK_EXT] = p.state;
        else delete d.ext[VOL_BREAK_EXT];
      },
    });
    r.event<VolBreakEvent>({ type: VOL_BREAK_EVENT, apply() {} });
    // The break is made in plain sight; the "?" (or concealed unit) that permitted it is named, for a seat that may not
    // see it, by the stand-in that seat's view shows for its stack (A12.1: a "?" is not a Known unit).
    r.redact({
      id: 'asl.volBreak.redact',
      events: [VOL_BREAK_EVENT],
      redactEvent(ev, viewer, env) {
        const p = ev.payload as VolBreakEvent;
        const by = env.state.pieces[p.by];
        if (!by || by.side === viewer) return ev;
        const standIn = env.query('piece.standIn', { piece: by.id, viewer }, null);
        return standIn ? { ...ev, payload: { ...p, by: standIn.id } } : ev;
      },
    });
    r.event<VolBreakRefusedEvent>({ type: VOL_BREAK_REFUSED_EVENT, apply() {} });

    r.procedure<RoutStartSideFn>(ROUT_START_SIDE, (next) => (ctx, side) => {
      const st = volState(ctx);
      if (!(st && st.side === side && st.done)) {
        const units = volBreakers(ctx, side);
        if (stepOpens(ctx, side, units)) {
          ctx.emit('asl.volBreak.state', { state: { side, done: false } satisfies VolBreakState });
          ask(ctx, side, units);
          return;
        }
      }
      next!(ctx, side);
    });

    // Ending the step is listed first: a player (or a test) passing over the step breaks nothing.
    r.action<Action & { type: 'rout.volBreakDone' }>({
      type: 'rout.volBreakDone',
      decisionKinds: [VOL_BREAK_DECISION],
      legal: () => [{ type: 'rout.volBreakDone' }],
      resolve(ctx, _a, d) {
        ctx.popDecision(d.id);
        finish(ctx, d.owner);
      },
    });
    r.action<VolBreakAction>({
      type: 'rout.volBreak',
      decisionKinds: [VOL_BREAK_DECISION],
      legal: (env, d) => volBreakers(env, d.owner).map((unit) => ({ type: 'rout.volBreak', unit })),
      validate(env, a, d) {
        const p = env.state.pieces[a.unit];
        if (!p || p.side !== d.owner || p.side !== a.side) return 'Not your unit';
        return volBreakIllegal(env, a.unit);
      },
      resolve(ctx, a, d) {
        const p = pieceOf(ctx, a.unit);
        const en = volBreakEnabler(ctx, p)!;
        if (dummiesOnly(ctx, p, en.by)) {
          // No unit permits it: the unit stays as it was; the Dummy stacks ADJACENT are revealed and removed (A12.11).
          const locs = [...new Set(ctx.query('rout.volBreakCz', { unit: a.unit }, []).map((id) => locOf(ctx.state, pieceOf(ctx, id))!))];
          ctx.emit(VOL_BREAK_REFUSED_EVENT, { unit: a.unit, side: en.by.side, locs } satisfies VolBreakRefusedEvent);
          ctx.popDecision(d.id);
          const left = volBreakers(ctx, d.owner);
          if (stepOpens(ctx, d.owner, left)) ask(ctx, d.owner, left);
          else finish(ctx, d.owner);
          return;
        }
        ctx.emit(VOL_BREAK_EVENT, { unit: a.unit, by: en.by.id, clause: en.clause } satisfies VolBreakEvent);
        hiddenActs(ctx, a.unit, 'volBreak');
        ctx.proc<UnitFn>(MP.breakUnit)(ctx, a.unit, 'broke voluntarily (ASLRB A10.41)');
        ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
        ctx.popDecision(d.id);
        const units = volBreakers(ctx, d.owner);
        if (stepOpens(ctx, d.owner, units)) ask(ctx, d.owner, units);
        else finish(ctx, d.owner);
      },
    });
    // On a timeout no unit breaks.
    r.autoResolver({ id: 'asl.volBreak.timeout', decisionKind: VOL_BREAK_DECISION, resolve: (_env, _d, reason) => (reason === 'timeout' ? { type: 'rout.volBreakDone' } : null) });

    r.on<{ phase: string }>({
      id: 'asl.volBreak.rtphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase === 'RtPh' && volState(ctx)) ctx.emit('asl.volBreak.state', { state: null });
      },
    });
  },
};
