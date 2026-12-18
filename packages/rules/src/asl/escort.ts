import type { Action, Ctx, GameEvent, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { GAME_SETTLE_END, askPhaseOwner, type GameSettleEndFn } from '../common/turn';
import { byId, otherSide, statics } from '../common/pieces';
import { exitHexes, exitRows, type ExitRow } from '../sk1/scenario';
import { moveState } from '../sk1/moveState';
import { remaining, type MoveState } from '../sk1/movement';
import { isGoodOrder, isPinned, pieceOf, setTags } from '../sk1/status';
import { friendlyEdges } from '../sk3/recall';
import { prisonersOf } from './prisoners';

/**
 * Prisoners leaving the map with their Guard (ASLRB A20.53, A26.221, A26.23).
 *
 * - A26.23: "Captured enemy units/equipment exited according to the Victory Conditions count as normal VP during play and
 *   double exit VP at scenario end". A Guard that exits takes its prisoners with it (A20.53: they move "as one combined
 *   stack"): each prisoner is an exit row of the captor at its normal VP (a captured crew two, A20.5), and a second row
 *   of the same value as the scenario ends. The prisoners stay above their Guard, off the map: no Location, nobody to free
 *   them, still prisoners, so their capture CVP double at the end too (A20.1 "still under guard").
 * - A20.53: "Guards may escort their prisoners off a Friendly Board Edge without the Guards being considered eliminated
 *   for Victory Conditions" (A26.221 EXC: no CVP for them). A Guard with prisoners on a hex of its side's Friendly Board
 *   Edge leaves the map with them in its MPh or APh, with normal MPh/APh capabilities (A2.6): the "Escort" entry, or a
 *   step (or advance) into the offboard hex beyond. It goes to `{ kind: 'offboard', edge: 'escorted' }`: no CVP, no exit
 *   VP. Where that hex is also on its exit area, the Guard exits for VP instead (A26.23), whichever way it leaves.
 * - A20.53 Friendly Board Edge of a side that set up on the board: one "through which no enemy units have entered", a
 *   game-state test (`'edges.friendly'`): an enemy unit that entered the map by an edge of its entry rule takes that edge
 *   from the other side for the rest of the game.
 */

export const ESCORT_EVENT = 'asl.escort.off';
export const ESCORT_ENTERED_EVENT = 'asl.escort.entered';
/** Edges enemy units have entered by, by the side they entered against (A20.53); kept to the end of the game. */
export const ESCORT_EXT = 'asl.escort';
export interface EscortState {
  /** Side → the edges its enemy has entered the map by, where they were among its Friendly Board Edges. */
  entered: Record<SideId, string[]>;
}
export interface EscortEvent {
  units: PieceId[];
  side: SideId;
  edge: string;
  /** The prisoners each Guard takes with it (A20.53). */
  prisoners: PieceId[];
}

const EDGE_NAME: Record<string, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };
export const edgeName = (e: string) => EDGE_NAME[e] ?? e;

const escortState = (env: QueryEnv): EscortState => (env.state.ext[ESCORT_EXT] as EscortState | undefined) ?? { entered: {} };

/** The Friendly Board Edges of `side` the hex is on (A20.53). */
export function friendlyEdgesAt(env: QueryEnv, side: SideId, hex: HexId): string[] {
  const map = statics(env).map;
  return friendlyEdges(env, side).filter((e) => map.edge(e).includes(hex));
}

/** The offboard hexes beyond `hex` across the Friendly Board Edges of `side` (where an escort steps off). */
export function escortTargets(env: QueryEnv, side: SideId, hex: HexId): HexId[] {
  const map = statics(env).map;
  return friendlyEdgesAt(env, side, hex)
    .flatMap((e) => map.offboard(e))
    .filter((o) => map.offboardNeighbors(o.id).onboard.includes(hex))
    .map((o) => o.id);
}

/** The offboard hexes beyond every Friendly Board Edge of `side` (drawn for a selected Guard). */
export const escortHexesEver = (env: QueryEnv, side: SideId): HexId[] => friendlyEdges(env, side).flatMap((e) => statics(env).map.offboard(e).map((o) => o.id));

/** The friendly edge `unit` would leave by from `hex`, for the log (its first Friendly Board Edge there). */
const edgeOf = (env: QueryEnv, side: SideId, hex: HexId) => friendlyEdgesAt(env, side, hex)[0] ?? '';

/** Whether leaving from `hex` would exit `unit` for VP: its exit area there is open now (A26.23 rules over the escort). */
const exitsHere = (env: QueryEnv, side: SideId, unit: PieceId, hex: HexId) => !!exitHexes(env, side, unit)?.has(hex);

/** The MF leaving the map off a Friendly Board Edge from `hex` costs `unit` (the cheapest offboard hex beyond it). */
function escortMf(env: QueryEnv, ms: MoveState, unit: PieceId, hex: HexId): { cost: number; left: number } {
  const map = statics(env).map;
  let best: { cost: number; left: number } | null = null;
  for (const to of escortTargets(env, pieceOf(env, unit).side, hex)) {
    const viaRoad = map.roadHexside?.(hex, to) ?? false;
    const cost = env.query('move.cost', { unit, from: hex, to, viaRoad }, 1);
    const left = remaining(env, ms, unit) + (ms.roadOnly && viaRoad ? 1 : 0);
    if (!best || left - cost > best.left - best.cost) best = { cost, left };
  }
  return best ?? { cost: 1, left: remaining(env, ms, unit) };
}

/**
 * Why `unit` of `side` may not escort its prisoners off a Friendly Board Edge now, or null (A20.53, A2.6): a Guard with
 * prisoners, on a hex of its side's Friendly Board Edge that is not its exit area, moving with the MF to step off (MPh) or
 * free to advance (APh).
 */
export function escortRefusal(env: QueryEnv, side: SideId, unit: PieceId): string | null {
  const phase = env.state.phase;
  if (phase !== 'MPh' && phase !== 'APh') return 'Guards escort their prisoners off in the MPh or APh (ASLRB A20.53)';
  const p = env.state.pieces[unit];
  if (!p || p.side !== side || p.loc.kind !== 'hex') return 'Not your unit on the map';
  if (side !== env.state.attacker) return 'Only the ATTACKER moves and advances';
  if (!prisonersOf(env, unit).length) return 'Only a Guard escorting prisoners may leave by a Friendly Board Edge (ASLRB A20.53)';
  const edges = friendlyEdges(env, side);
  if (!edges.length) return 'Your side has no Friendly Board Edge (ASLRB A20.53)';
  const hex = p.loc.hex;
  if (!friendlyEdgesAt(env, side, hex).length) return `Only from a hex of your Friendly Board Edge: ${edges.map(edgeName).join(' or ')} (ASLRB A20.53)`;
  if (exitsHere(env, side, unit, hex)) return 'This hex is on your exit area: leave the map here to exit for VP, the prisoners with their Guard (ASLRB A26.23)';
  if (!isGoodOrder(env, p) || isPinned(p)) return 'Only a Good Order, unpinned Guard leaves the map (ASLRB A2.6)';
  if (phase === 'MPh') {
    const ms = moveState(env);
    if (!ms || !ms.units.includes(unit)) return 'Only a moving Guard leaves the map: start its move first (ASLRB A2.6, A20.53)';
    if (ms.halted) return 'The stack has ended its movement';
    const { cost, left } = escortMf(env, ms, unit, hex);
    if (cost > left) return `Leaving the map costs ${cost} MF (${left} left)`;
    return null;
  }
  if (p.tags['advanced']) return 'It has already advanced';
  return env.query('unit.cannotAdvance', { unit }, null);
}

/** Every Guard of `side` that may escort its prisoners off now. */
export function escortable(env: QueryEnv, side: SideId): PieceId[] {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') return [];
  const ms = env.state.phase === 'MPh' ? moveState(env) : null;
  const units = env.state.phase === 'MPh' ? (ms?.units ?? []) : Object.values(env.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex').sort(byId).map((p) => p.id);
  return units.filter((u) => prisonersOf(env, u).length > 0 && escortRefusal(env, side, u) === null);
}

function escortEvent(env: QueryEnv, units: PieceId[], edge: string): EscortEvent {
  const side = pieceOf(env, units[0]!).side;
  return { units: [...units].sort(), side, edge, prisoners: units.flatMap((u) => prisonersOf(env, u).map((p) => p.id)).sort() };
}

export const ESCORT_MODULE_ID = 'asl.escort';

export const aslEscortModule: RuleModule = {
  id: ESCORT_MODULE_ID,
  ref: 'ASLRB A20.53, A26.221, A26.23',
  summary: 'Prisoners leaving the map with their Guard: the captor\'s Exit VP, and the escort off a Friendly Board Edge.',
  requires: ['sk1.scenario', 'asl.prisoners'],
  install(r) {
    r.event<EscortEvent>({
      type: ESCORT_EVENT,
      apply(d, p) {
        for (const u of p.units) d.pieces[u]!.loc = { kind: 'offboard', edge: 'escorted' };
      },
    });
    r.event<{ side: SideId; edges: string[] }>({
      type: ESCORT_ENTERED_EVENT,
      apply(d, p) {
        const cur = (d.ext[ESCORT_EXT] as EscortState | undefined) ?? { entered: {} };
        d.ext[ESCORT_EXT] = { entered: { ...cur.entered, [p.side]: [...new Set([...(cur.entered[p.side] ?? []), ...p.edges])].sort() } };
      },
    });

    // A20.53: "through which no enemy units have entered".
    r.contribute({
      id: 'asl.escort.friendlyEdges',
      query: 'edges.friendly',
      ref: 'ASLRB A20.53',
      apply(v, { side }, env) {
        const gone = escortState(env).entered[side];
        return gone?.length ? v.filter((e) => !gone.includes(e)) : v;
      },
    });
    // An enemy unit entering the map by an edge of its entry rule: that edge is no Friendly Board Edge of the other side
    // from then on. Recorded only where it was one, so a game whose entries change nothing records nothing.
    r.on<{ id: PieceId }>({
      id: 'asl.escort.entered',
      event: 'piece.moved',
      priority: -20,
      handler(ctx, ev) {
        const p = ctx.state.pieces[ev.payload.id];
        const tag = p?.tags['entryEdge'];
        if (!p || p.loc.kind !== 'hex' || typeof tag !== 'string') return;
        const other = otherSide(ctx.state, p.side);
        // A side whose forces entered has the edges they entered by, whoever else enters there (A20.53's first sentence).
        if (statics(ctx).scenario.forces.some((f) => f.side === other && f.setup.kind === 'enter')) return;
        const theirs = friendlyEdges(ctx, other);
        const edges = tag.split(',').filter((e) => theirs.includes(e));
        if (edges.length) ctx.emit(ESCORT_ENTERED_EVENT, { side: other, edges });
      },
    });

    // A Guard that exits takes its prisoners: each is the captor's Exit VP at its normal value (A26.23).
    r.on<ExitRow>({
      id: 'asl.escort.prisonersExit',
      event: 'sk1.exited',
      handler(ctx, ev) {
        if (ev.payload.prisoner || ev.payload.double) return;
        for (const p of prisonersOf(ctx, ev.payload.unit))
          ctx.emit('sk1.exited', { unit: p.id, side: ev.payload.side, vp: ctx.query('vp.casualty', { unit: p.id }, 0), prisoner: true, guard: ev.payload.unit } satisfies ExitRow);
      },
    });
    // A Guard leaving off a Friendly Board Edge that is not its exit area escorts its prisoners off: not an exit.
    r.replace<ExitRow>({
      id: 'asl.escort.notExit',
      event: 'sk1.exited',
      when: (env, ev) => {
        if (ev.payload.prisoner || ev.payload.double) return false;
        const p = env.state.pieces[ev.payload.unit];
        if (!p || p.loc.kind !== 'hex' || !prisonersOf(env, p.id).length) return false;
        return !exitsHere(env, p.side, p.id, p.loc.hex) && friendlyEdgesAt(env, p.side, p.loc.hex).length > 0;
      },
      replace(env, ev) {
        const p = env.state.pieces[ev.payload.unit]!;
        return [{ type: ESCORT_EVENT, payload: escortEvent(env, [p.id], edgeOf(env, p.side, (p.loc as { hex: HexId }).hex)) } as GameEvent];
      },
    });
    // A26.23: "double exit VP at scenario end", before the Victory Conditions decide the game.
    r.procedure<GameSettleEndFn>(GAME_SETTLE_END, (next) => (ctx) => {
      next?.(ctx);
      for (const row of exitRows(ctx).filter((x) => x.prisoner && !x.double)) {
        if (row.vp > 0) ctx.emit('sk1.exited', { ...row, double: true } satisfies ExitRow);
      }
    });

    // The step off the map (MPh) and the advance off it (APh) by Guards with prisoners on a Friendly Board Edge hex.
    r.contribute({
      id: 'asl.escort.step',
      query: 'move.exitIllegal',
      ref: 'ASLRB A20.53',
      layer: 950,
      when: ({ ms }) => !ms.vehicle && !!ms.hex,
      apply(v, { ms, to }, env) {
        if (v === null) return v;
        const side = env.state.attacker;
        if (!escortTargets(env, side, ms.hex!).includes(to)) return v;
        if (ms.units.some((u) => exitsHere(env, side, u, ms.hex!))) return v;
        for (const u of ms.units) {
          const why = escortRefusal(env, side, u);
          if (why) return why;
        }
        return null;
      },
    });
    r.contribute({
      id: 'asl.escort.advance',
      query: 'advance.exitIllegal',
      ref: 'ASLRB A20.53',
      layer: 950,
      apply(v, { units, to, side }, env) {
        if (v === null || !units.length) return v;
        const first = env.state.pieces[units[0]!];
        if (!first || first.loc.kind !== 'hex' || !escortTargets(env, side, first.loc.hex).includes(to)) return v;
        if (units.some((u) => exitsHere(env, side, u, (first.loc as { hex: HexId }).hex))) return v;
        for (const u of units) {
          const why = escortRefusal(env, side, u);
          if (why) return why;
        }
        return null;
      },
    });

    // The Guard's own entry: "Escort prisoners off (<edge> edge)".
    r.action<Action & { unit: PieceId }>({
      type: 'escort.off',
      decisionKinds: ['phase'],
      legal: (env, d) => escortable(env, d.owner).map((unit) => ({ type: 'escort.off' as const, unit })),
      validate: (env, a) => escortRefusal(env, a.side, a.unit),
      resolve(ctx, a) {
        const p = pieceOf(ctx, a.unit);
        const hex = (p.loc as { hex: HexId }).hex;
        if (ctx.state.phase === 'APh') {
          setTags(ctx, a.unit, { advanced: true });
          ctx.emit(ESCORT_EVENT, escortEvent(ctx, [a.unit], edgeOf(ctx, a.side, hex)) satisfies EscortEvent);
          ctx.popDecision();
          askPhaseOwner(ctx, ctx.state.attacker);
          return;
        }
        ctx.emit(ESCORT_EVENT, escortEvent(ctx, [a.unit], edgeOf(ctx, a.side, hex)) satisfies EscortEvent);
        // The rest of the stack goes on moving, as after an exit.
        const ms = moveState(ctx)!;
        const rest = ms.units.filter((u) => u !== a.unit);
        ctx.emit('sk1.move.state', { state: rest.length ? ({ ...ms, units: rest } satisfies MoveState) : null });
        ctx.popDecision();
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });
  },
};

/** Whether a piece is a Guard that escorted its prisoners off (A20.53). */
export const isEscorted = (p: Pick<Piece, 'loc'>) => p.loc.kind === 'offboard' && p.loc.edge === 'escorted';
