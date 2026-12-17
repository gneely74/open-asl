import type { Ctx, PieceId, QueryEnv, SideId } from '@asl/engine';
import { PHASE_DECISION, askPhaseOwner } from './turn';
import { MOVE_ENTER, moveInternals, rofChoices, type MoveEnterFn, type MoveState } from '../sk1/movement';
import { moveState } from '../sk1/moveState';

/*
 * Impulse Movement (ASLRB D14.3, D14.31, D14.32), the part shared by the Banzai Charge (SK4 8.1.8.6) and the Human Wave
 * (ASLRB A25.23). "During Impulse Movement, all participating units move as a stack ... even if moving in multiple
 * Locations": each Impulse every participant makes at most one MF expenditure (here a one-unit move on the movement
 * machinery, `MOVE_ENTER`, so terrain costs, Bog and the rest apply), "the MF/MP cost of an Impulse is equal to the most
 * MF/MP spent by any unit during that Impulse, and all the units are considered to have spent this number", and
 * "Defensive/Bounding First Fire may only be declared at the end of each Impulse": the step's own First Fire is held back
 * (`stepping`) and, once every participant has acted, each place the movers stand in gets its First Fire window in turn
 * (`dff`), the DEFENDER free to go to another's first.
 *
 * A rule pack keeps its own state record (extending `ImpulseState`) and supplies an `ImpulseDriver`: how to read and write
 * that record, where a unit stands for its window (a hex for the Banzai Charge, a Location for the Human Wave), the
 * window's halted stack, and the next Impulse. Its own events and checks stay its own.
 */

/** The state every Impulse-moving rule keeps. Places are hex ids or Location ids, as the driver says. */
export interface ImpulseState {
  side: SideId;
  /** Units still moving by Impulse, in id order. */
  units: PieceId[];
  allowance: Record<PieceId, number>;
  spent: Record<PieceId, number>;
  /** The places each unit has left in a prior Impulse. */
  left: Record<PieceId, string[]>;
  impulse: number;
  /** Units that have made their expenditure this Impulse, and each unit's MF at the Impulse's start. */
  moved: PieceId[];
  startSpent: Record<PieceId, number>;
  /** A step in progress: its Defensive First Fire waits for the Impulse's end. */
  stepping?: boolean;
  /** Impulse-end Defensive First Fire windows still to open, one per place. */
  dff?: string[];
  /** This Impulse's First Fire at each place whose window the DEFENDER left for another one: who fired there, how often. */
  dffFired?: Record<string, Record<PieceId, number>>;
}

export interface ImpulseDriver<S extends ImpulseState> {
  get(env: QueryEnv): S | undefined;
  set(ctx: Ctx, st: S | null): void;
  /** Where a unit stands, as the windows count places (its hex, or its Location). */
  where(env: QueryEnv, unit: PieceId): string | undefined;
  /** The halted stack a place's Impulse-end First Fire window shows the DEFENDER, or null with none of the movers there. */
  windowState(env: QueryEnv, place: string): MoveState | null;
  /** Opens the window of the halted stack just set (by default the movement machinery's First Fire offer). */
  openWindow?(ctx: Ctx): void;
  /** The Impulse's end, once every unit has acted: its event (the MF it cost). */
  impulseEnded(ctx: Ctx, st: S, mf: number): void;
  /** Every window has been run: the next Impulse (or the end). */
  next(ctx: Ctx): void;
}

/** A one-unit MoveState for an Impulse mover standing in `hex`: the movement machinery's view of its step. */
export function impulseUnitMove(st: ImpulseState, unit: PieceId, hex: string | null, patch: Partial<MoveState> = {}): MoveState {
  return {
    units: [unit],
    started: [unit],
    hex,
    off: null,
    allowance: { [unit]: st.allowance[unit] ?? 0 },
    spent: { [unit]: st.spent[unit] ?? 0 },
    doubleTime: false,
    assault: false,
    hexesEntered: hex ? st.left[unit]?.length ?? 0 : 0,
    roadOnly: false,
    viaRoad: false,
    mfHere: 0,
    firedHere: {},
    residualDrmHere: null,
    smokeTried: true,
    leaderBonus: [],
    from: null,
    ...patch,
  };
}

/**
 * One unit's step of an Impulse through the movement machinery: it is marked as having acted, `from` joins the places it
 * left, its First Fire is held (`stepping`), `announce` emits the rule's own step event, then the entry (`MOVE_ENTER`).
 * What the machinery left is read back: the unit's MF (a bounce spends them in place). The moving stack is left in place
 * for the caller to act on (mandatory fire at the entry) and clear.
 */
export function impulseEnter<S extends ImpulseState>(ctx: Ctx, d: ImpulseDriver<S>, unit: PieceId, from: string, ms: MoveState, to: string, cost: number, announce: () => void, extra?: Partial<MoveState>) {
  const st = d.get(ctx)!;
  d.set(ctx, { ...st, stepping: true, moved: [...st.moved, unit], left: { ...st.left, [unit]: [...(st.left[unit] ?? []), from] } });
  ctx.emit('sk1.move.state', { state: ms });
  announce();
  ctx.proc<MoveEnterFn>(MOVE_ENTER)(ctx, ms, to, cost, undefined, extra);
  const after = moveState(ctx);
  const spent = after?.spent[unit] ?? (st.spent[unit] ?? 0) + cost;
  const cur = d.get(ctx)!;
  d.set(ctx, { ...cur, stepping: false, spent: { ...cur.spent, [unit]: spent } });
}

/** Gives the mover the phase decision back (the next unit's turn). */
export function impulseReAsk(ctx: Ctx) {
  const top = ctx.state.decisions[ctx.state.decisions.length - 1];
  if (top?.kind === PHASE_DECISION) ctx.popDecision(top.id);
  if (!ctx.state.result) askPhaseOwner(ctx, ctx.state.attacker);
}

/** Every unit has acted: all have spent the Impulse's most; the DEFENDER may fire at each of `places` in turn. */
export function impulseEnd<S extends ImpulseState>(ctx: Ctx, d: ImpulseDriver<S>, places: string[]) {
  const st = d.get(ctx)!;
  const max = Math.max(0, ...st.units.map((u) => (st.spent[u] ?? 0) - (st.startSpent[u] ?? 0)));
  const spent = { ...st.spent };
  for (const u of st.units) spent[u] = (st.startSpent[u] ?? spent[u] ?? 0) + max;
  d.impulseEnded(ctx, st, max);
  d.set(ctx, { ...st, spent, dff: places });
  impulseNextWindow(ctx, d);
}

/** Open the First Fire window for the next place, or (none left) go on to the next Impulse. */
export function impulseNextWindow<S extends ImpulseState>(ctx: Ctx, d: ImpulseDriver<S>) {
  const st = d.get(ctx);
  if (!st?.dff) return;
  const [place, ...rest] = st.dff;
  if (!place) {
    d.set(ctx, { ...st, dff: undefined, dffFired: undefined });
    d.next(ctx);
    return;
  }
  d.set(ctx, { ...st, dff: rest });
  const ms = d.windowState(ctx, place);
  if (!ms) {
    impulseNextWindow(ctx, d);
    return;
  }
  ctx.emit('sk1.move.state', { state: ms });
  if (d.openWindow) d.openWindow(ctx);
  else moveInternals.offerFirstFire(ctx);
}

/** The places whose Impulse-end First Fire window is still to come, while one is open. */
export function impulseWindowsPending<S extends ImpulseState>(env: QueryEnv, d: ImpulseDriver<S>, where: (ms: MoveState) => string | undefined): string[] {
  const st = d.get(env);
  const ms = moveState(env);
  if (!st?.dff || !ms?.halted || !ms.hex) return [];
  const here = where(ms);
  return st.dff.filter((h) => h !== here && st.units.some((u) => d.where(env, u) === h));
}

/**
 * The DEFENDER goes from the open window to `place`'s first. The one he leaves comes up again next, with what already
 * fired there; a weapon that kept ROF there keeps it, as when passing (no Residual FP).
 */
export function impulseSwitchWindow<S extends ImpulseState>(ctx: Ctx, d: ImpulseDriver<S>, place: string, here: string) {
  const st = d.get(ctx)!;
  const ms = moveState(ctx)!;
  if (rofChoices(ctx).length) ctx.emit('sk1.rofChoice', { choices: null });
  d.set(ctx, { ...st, dff: [place, here, ...st.dff!.filter((h) => h !== place)], dffFired: { ...st.dffFired, [here]: { ...ms.firedHere } } });
  ctx.popDecision();
  impulseNextWindow(ctx, d);
}

/**
 * The movement machinery asks the mover again as each window's stack is finished: while windows are being run, that
 * question is taken back and the next window opened instead. True when it did so.
 */
export function impulseWindowAsked<S extends ImpulseState>(ctx: Ctx, d: ImpulseDriver<S>, decision: { kind: string; id: string }): boolean {
  const st = d.get(ctx);
  if (!st?.dff || decision.kind !== PHASE_DECISION || ctx.state.phase !== 'MPh') return false;
  ctx.popDecision(decision.id);
  impulseNextWindow(ctx, d);
  return true;
}
