import type { Ctx, GameEvent, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { GAME_SETTLE_END, type GameSettleEndFn } from '../common/turn';
import { byId, otherSide, swHeldBy } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { casualties, exitRows, type Casualty, type EliminatedCvp, type ExitRow } from '../sk1/scenario';
import { T, gun, pieceOf, setTags } from '../sk1/status';
import { T3, isRecalled, isWreck, vehicle, vehicleMgDefId } from '../sk3/status';
import { PRISONER, WAS_DEF, heldCvp, isGuarded, isPrisoner } from './prisoners';

/**
 * Victory Points of equipment and its capture (ASLRB A26.21-A26.222).
 *
 * - A26.212: "Each ... non-vehicular Gun (even if dismantled) is worth two VP" (a dismantled mortar keeps its counter, so
 *   its two VP: Q&A to A9.8 & A26.212). A light mortar is a SW (C9.2), worth nothing like every SW.
 * - A26.212: "Each vehicle ... is worth one VP plus: one VP for a MA which is not malfunctioned/disabled; one VP for every
 *   multiple of five AF (FRU; a 0 AF is worth one VP) based on the AFV's single strongest AF", and A26.213 its inherent
 *   crew two VP (A26.211). The EX: a T-70 six, a KV-1E seven, a T-37 five, an IS-3 ten; an unarmed truck one (no crew).
 *   A wreck has been booked when wrecked and is worth nothing more.
 * - A26.221: the CVP exception for Recall is for leaving the map: a Recalled vehicle eliminated on the map scores its
 *   value; A26.23 EXC: it exits for no VP.
 * - A26.222: a Gun is captured if the opponent is the last to have Recovered it, manned or not: the captor receives its
 *   CVP at once, loses them at once if its owner Recovers it back, and holds them double as soon as the scenario has ended;
 *   a Gun eliminated while captured is no longer captured, and its elimination gives the capturing side its normal CVP.
 *   The Gun carries `capturedFrom` (the side it was captured from) while captured.
 */

/** A Gun captured from this side (A26.222): set by the enemy Recovery that changes its side, off when its owner Recovers it. */
export const CAPTURED_FROM = 'capturedFrom';

/** The side a Gun was captured from, while it is captured (A26.222). */
export const capturedFrom = (p: Piece): SideId | undefined => p.tags[CAPTURED_FROM] as SideId | undefined;

/** Whether a vehicle's MA is neither malfunctioned nor disabled (A26.212); a MA that is one of its MGs reads that MG. */
function maWorks(env: QueryEnv, p: Piece, d: VehicleDef): boolean {
  if (d.ma) return !p.tags[T.malf] && !p.tags[T3.maDisabled];
  if (!d.maMg) return false;
  const mg = swHeldBy(env.state, p.id).find((w) => w.defId === vehicleMgDefId(d.id, d.maMg!.mg));
  return !!mg && !mg.tags[T.malf] && !mg.tags[T3.mgDisabled];
}

/** Whether a vehicle has an inherent crew: every armored one, and an unarmored one with a MA (the A26.212 EX's truck has none). */
export const hasInherentCrew = (d: VehicleDef): boolean => !d.unarmored || !!(d.ma || d.maMg);

/**
 * A vehicle's VP value (A26.212, A26.213): one, plus one for a working MA, plus one per multiple of five of its single
 * strongest AF (FRU, a 0 AF one; none for an unarmored vehicle), plus two for its inherent crew. Reading: an unarmored
 * vehicle without a MA has no inherent crew (the EX's "unarmed truck ... one point (no crew)"); every armored vehicle and
 * every armed one has its crew aboard (no crew survival is built, D5.6).
 */
export function vehicleVp(env: QueryEnv, p: Piece, d: VehicleDef): number {
  const v = vehicleVpParts(env, p, d);
  return v.base + v.ma + v.af + v.crew;
}

/** The terms of a vehicle's VP value (A26.212, A26.213), as `vehicleVp` sums them: for its hover card. */
export function vehicleVpParts(env: QueryEnv, p: Piece, d: VehicleDef): { base: 1; ma: number; af: number; crew: number } {
  const ma = maWorks(env, p, d) ? 1 : 0;
  if (d.unarmored) return { base: 1, ma, af: 0, crew: hasInherentCrew(d) ? 2 : 0 };
  const strongest = Math.max(...Object.values(d.af.hull), ...Object.values(d.af.turret));
  return { base: 1, ma, af: Math.max(1, Math.ceil(strongest / 5)), crew: 2 };
}

/** The value a piece about to be eliminated is worth, and to whose loss it is booked, when its tags decide either. */
function eliminatedCvp(env: QueryEnv, p: Piece): EliminatedCvp | null {
  const from = capturedFrom(p);
  if (from) return { side: from, vp: env.query('vp.casualty', { unit: p.id }, 0) };
  if (vehicle(env, p) || (p.tags[WAS_DEF] !== undefined && isPrisoner(p))) return { side: p.side, vp: env.query('vp.casualty', { unit: p.id }, 0) };
  return null;
}

function book(ctx: Ctx, p: Piece, side: SideId, kind: 'captured' | 'released', vp: number, reason: string, double?: 'end') {
  if (!vp) return;
  ctx.emit('sk1.casualty', { unit: p.id, side, kind, defId: p.defId, vp, turn: ctx.state.turn, phase: ctx.state.phase, reason, ...(double ? { double } : {}) });
}

/** Captured Guns still in play, by id. */
export const capturedGuns = (env: QueryEnv): Piece[] =>
  Object.values(env.state.pieces)
    .filter((p) => capturedFrom(p) !== undefined && p.loc.kind !== 'eliminated')
    .sort(byId);

/**
 * The casualty ledger of the side that took the losses, sorted for reading (ASLRB A26.22, A26.222, A20.1):
 * - `eliminated`: eliminations and Casualty Reductions, and a prisoner's own-side double (A20.54), which never goes away;
 * - `captured`: each capture still held, prisoner or Gun, which doubles at the end; `abandoned` marks a prisoner its
 *   Guard abandoned (A20.53), which keeps its CVP but is not doubled, being no longer "under guard" (A20.1);
 * - `released`: each capture taken back (escaped, freed, recaptured, eliminated), with the reason the release gave;
 *   a release with no capture left to take back is kept as its own row (`row` negative, `of` absent);
 * - `doubled`: the rows the end of the scenario added;
 * - `atEnd`: what the end doubling would add if the scenario ended now (0 once it has ended).
 * It reads only what every seat sees: the ledger, which is public (A26.22), and the pieces the view holds. A capture
 * whose unit the view does not hold (a prisoner under a concealed Guard, its id kept out of the view) is a prisoner
 * under guard, so it counts toward `atEnd` as the truth does.
 */
export interface CvpLedger {
  eliminated: Casualty[];
  captured: { row: Casualty; abandoned: boolean }[];
  released: { row: Casualty; of?: Casualty }[];
  doubled: Casualty[];
  atEnd: number;
}

export function cvpLedger(env: QueryEnv, lostBy: SideId): CvpLedger {
  const out: CvpLedger = { eliminated: [], captured: [], released: [], doubled: [], atEnd: 0 };
  const open: { row: Casualty; abandoned: boolean }[] = [];
  for (const c of casualties(env, lostBy)) {
    if (c.kind === 'eliminated' || c.kind === 'reduced' || (c.kind === 'captured' && c.double === 'ownFire')) out.eliminated.push(c);
    else if (c.kind === 'captured' && c.double === 'end') out.doubled.push(c);
    else if (c.kind === 'captured') open.push({ row: c, abandoned: false });
    else {
      // A release takes back the latest captures of its unit until its CVP are covered. A view that may not name the
      // unit (its id kept out) pairs it with the latest capture kept out the same way, of the same value if any.
      let left = -c.vp;
      let took = false;
      const anon = c.unit === undefined ? (open.findLast((o) => o.row.unit === undefined && o.row.vp === -c.vp) ?? open.findLast((o) => o.row.unit === undefined)) : undefined;
      for (let i = open.length - 1; i >= 0 && left > 0; i--) {
        const o = open[i]!;
        if (c.unit === undefined ? o !== anon : o.row.unit !== c.unit) continue;
        open.splice(i, 1);
        left -= o.row.vp;
        out.released.push({ row: c, of: o.row });
        took = true;
      }
      if (!took) out.released.push({ row: c });
    }
  }
  const ended = !!env.state.result;
  for (const o of open) {
    const p = o.row.unit === undefined ? undefined : env.state.pieces[o.row.unit];
    const abandoned = !!p && p.tags[PRISONER] === true && !isGuarded(p);
    out.captured.push({ ...o, abandoned });
    if (ended || o.row.vp <= 0) continue;
    // What GAME_SETTLE_END doubles: prisoners still under guard (A20.1) and Guns still captured (A26.222).
    const doubles = !p || (p.loc.kind !== 'eliminated' && (isGuarded(p) || capturedFrom(p) !== undefined));
    if (doubles) out.atEnd += o.row.vp;
  }
  return out;
}

/**
 * The Exit VP the end of the scenario would add to `side` now: its prisoners' exit rows, double at the end (A26.23); 0 once
 * the scenario has ended (the doubled rows are then in the tally).
 */
export function exitVpAtEnd(env: QueryEnv, side: SideId): number {
  if (env.state.result) return 0;
  const rows: ExitRow[] = exitRows(env, side);
  if (rows.some((r) => r.double)) return 0;
  return rows.filter((r) => r.prisoner && r.vp > 0).reduce((n, r) => n + r.vp, 0);
}

export const aslVictoryModule: RuleModule = {
  id: 'asl.victory',
  ref: 'ASLRB A26.21, A26.212, A26.213, A26.221, A26.222, A26.23',
  summary: 'VP values of Guns and vehicles, a Recalled vehicle destroyed on the map, and the capture of Guns.',
  requires: ['sk1.scenario', 'asl.prisoners'],
  install(r) {
    r.contribute({
      id: 'asl.victory.vp',
      query: 'vp.casualty',
      ref: 'ASLRB A26.212, A26.213, A26.221',
      layer: 100,
      apply(v, { unit }, env) {
        const p = env.state.pieces[unit];
        if (!p) return v;
        if (gun(env, p)) return 2;
        const d = vehicle(env, p);
        if (!d) return v;
        return isWreck(p) ? 0 : vehicleVp(env, p, d);
      },
    });
    // A26.23 EXC: no exit VP for a vehicle under Recall, whatever its value now is.
    r.contribute({
      id: 'asl.victory.recallExit',
      query: 'vp.exit',
      ref: 'ASLRB A26.23',
      layer: 20,
      when: ({ unit }, env) => !!env.state.pieces[unit] && !!vehicle(env, env.state.pieces[unit]!) && isRecalled(env.state.pieces[unit]!),
      apply: () => 0,
    });

    // The elimination carries the piece's value and the side it is booked to, read before it leaves play (its tags go).
    r.replace<{ id: PieceId; reason: string; cvp?: EliminatedCvp }>({
      id: 'asl.victory.eliminatedCvp',
      event: 'piece.eliminated',
      when: (env, ev) => ev.payload.cvp === undefined && !!env.state.pieces[ev.payload.id] && env.state.pieces[ev.payload.id]!.loc.kind !== 'eliminated',
      replace(env, ev) {
        const cvp = eliminatedCvp(env, env.state.pieces[ev.payload.id]!);
        return cvp ? [{ ...ev, payload: { ...ev.payload, cvp } } as GameEvent] : [ev];
      },
    });

    // A26.222: an enemy Recovery that changes a Gun's side captures it; its owner's Recovery takes it back.
    r.on<{ id: PieceId; side: SideId }>({
      id: 'asl.victory.gunCapture',
      event: 'sk1.sw.owner',
      handler(ctx, ev) {
        const g = ctx.state.pieces[ev.payload.id];
        if (!g || !gun(ctx, g)) return;
        const from = capturedFrom(g);
        if (from === ev.payload.side) {
          book(ctx, g, from, 'released', -heldCvp(ctx, g.id), 'recovered by its owner (ASLRB A26.222)');
          setTags(ctx, g.id, { [CAPTURED_FROM]: null });
          return;
        }
        if (from) return;
        const owner = otherSide(ctx.state, ev.payload.side);
        setTags(ctx, g.id, { [CAPTURED_FROM]: owner });
        book(ctx, g, owner, 'captured', ctx.query('vp.casualty', { unit: g.id }, 0), 'captured (ASLRB A26.222)');
      },
    });
    // A captured Gun eliminated: the capture's CVP go; its elimination books the normal CVP to the captor (A26.222).
    r.on<{ id: PieceId; cvp?: EliminatedCvp }>({
      id: 'asl.victory.capturedEliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !gun(ctx, p)) return;
        const held = heldCvp(ctx, p.id);
        if (held) book(ctx, p, ev.payload.cvp?.side ?? p.side, 'released', -held, 'a captured Gun eliminated: normal CVP instead (ASLRB A26.222)');
      },
    });
    // A26.222: as soon as the scenario has ended, a Gun still captured is worth double to its captor.
    r.procedure<GameSettleEndFn>(GAME_SETTLE_END, (next) => (ctx) => {
      next?.(ctx);
      for (const g of capturedGuns(ctx)) {
        const held = heldCvp(ctx, g.id);
        if (held > 0) book(ctx, pieceOf(ctx, g.id), capturedFrom(g)!, 'captured', held, 'captured at the end of the scenario: double (ASLRB A26.222)', 'end');
      }
    });
  },
};
