import type { Ctx, Piece, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { Layer } from '@asl/engine';
import { byId, personnelAt } from '../common/pieces';
import { locOf, type LocId } from '../common/location';
import { P as MP, eliminate, type CasualtyFn, type FailMcFn, type FlushFn, type UnitFn } from '../sk1/morale';
import { T, lentLeadership, pieceOf, setTags, smc } from '../sk1/status';
import { DISRUPTED } from './disruption';
import { revealUnit } from '../sk2/hip';
import { isHidden } from '../sk2/status';
import { dropConcealment } from '../sk4/concealment';
import { isConcealed } from '../sk4/status';
import { BERSERK, HOB_EFFECT, hobExempt, isBerserk, type HobEffectFn } from './heatOfBattle';
import { noteOriginalDr } from '../common/dice';

/**
 * Berserk status (ASLRB A15.4, A15.41, A15.42, A15.46, A.7).
 *
 * - A15.4: a Final Heat of Battle DR of 9-11 (and A15.5's "Treat as Berserk"), Infantry only, marked with a BERSERK
 *   counter; "A broken unit which goes berserk is automatically rallied."
 * - A15.41: a leader who goes berserk "must (after first resolving any fire attack vs any other targets in that Location)
 *   attempt to change any [EXC: units not normally subject to Heat of Battle] other friendly units (even if broken or not
 *   subject to that same attack) in the same Location to berserk status also. Each such unit must take a NTC subject to the
 *   berserk leader's modification", then "forfeits his leadership DRM until he returns to normal". The TCs wait until the
 *   attack's every MC is done and come before its Leader Loss checks; leaders first, each new berserk leader's DRM then
 *   counting for the units after him (official Q&A to A15.41), however the leader went berserk (Q&A).
 * - A15.42: "a base Morale Level of 10"; a failed MC is Casualty Reduction ("never breaks"; units "which cannot be broken"
 *   suffer Casualty Reduction instead, A7.301; an Original 12 twice, Q&A to A15.42); no PAATC, LLMC/LLTC, Cowering (A7.9) or
 *   pin [EXC: PF/ATMM checks, Minimum Move, Wounds]; "never has its Morale Level lowered by any cause and automatically
 *   loses any CX, TI, Concealment or pinned status"; the Concealment Table, which "always takes precedence over the body of
 *   the rules" (A12.121), costs the "?" (or HIP, A12.3) of a unit that "becomes ... berserk" only in the LOS of a Good Order
 *   enemy ground unit, at any range (Cases A, E; A12.14), so out of every such LOS it keeps it (Case F has no berserk); "never receives the leadership benefit of a
 *   friendly leader even if this deprives Good Order units of such benefits"; not in Good Order (A.7), so no Control, no
 *   surrender to it, no Deploy, Recovery or Clearance; no ELR Replacement (A19.131 "unless berserk").
 * - A15.46: it "loses its berserk status and returns to Good Order whenever it (or the group it attacks with) eliminates all
 *   (but at least one) Known enemy units in its Location with either TPBF (halved) or FT during the AFPh or CC" (`asl/charge`).
 */

export const BERSERK_EVENT = 'asl.berserk';
export const BERSERK_TC_EVENT = 'asl.berserk.tc';
export const BERSERK_ENDED_EVENT = 'asl.berserk.ended';
const TC_EXT = 'asl.hob';
export interface BerserkEvent {
  unit: PieceId;
  why: string;
}
export interface BerserkTcEvent {
  unit: PieceId;
  leader: PieceId;
  dr: number;
  drm: number;
  final: number;
  morale: number;
  passed: boolean;
}
interface TcQueue {
  /** Berserk leaders whose A15.41 TCs wait for the attack's end, by Location. */
  tcs: { leader: PieceId; loc: LocId }[];
}

const queue = (env: QueryEnv): TcQueue['tcs'] => (env.state.ext[TC_EXT] as TcQueue | undefined)?.tcs ?? [];

/**
 * A15.4: `unit` goes berserk (rallied; CX, TI and pin lost). Its "?" or HIP comes off in the LOS of a Good Order enemy ground
 * unit at any range (A12.121 Cases A, E, A12.14, A12.3); out of every such LOS it is kept (Case F).
 */
export function goBerserk(ctx: Ctx, unit: PieceId, why: string) {
  const p = pieceOf(ctx, unit);
  setTags(ctx, unit, { [BERSERK]: true, [T.broken]: null, [T.dm]: null, [DISRUPTED]: null, [T.pinned]: null, [T.cx]: null, ti: null });
  ctx.emit(BERSERK_EVENT, { unit, why } satisfies BerserkEvent);
  const at = locOf(ctx.state, p);
  if (at && p.loc.kind === 'hex') {
    if (isHidden(pieceOf(ctx, unit)) && ctx.query('concealment.lossSeen', { hexes: [at], side: p.side, reason: 'berserk' }, false)) revealUnit(ctx, unit, 'berserk');
    if (isConcealed(pieceOf(ctx, unit))) dropConcealment(ctx, [unit], 'berserk', [at]);
  }
  if (smc(ctx, p)) {
    const loc = locOf(ctx.state, p);
    if (loc) ctx.emit('asl.berserk.queued', { tcs: [...queue(ctx), { leader: unit, loc }] });
  }
  ctx.proc<(c: Ctx, u: PieceId) => void>(BERSERK_STARTED)(ctx, unit);
}

/** (ctx, unit) => void: what follows a unit's going berserk (a unit moving then charges at once, A15.431). */
export const BERSERK_STARTED = 'asl.berserk.started';

/** A15.46, A15.431, A20.4: back to normal (Good Order). */
export function endBerserk(ctx: Ctx, unit: PieceId, why: string) {
  if (!ctx.state.pieces[unit] || !isBerserk(ctx.state.pieces[unit]!)) return;
  setTags(ctx, unit, { [BERSERK]: null });
  ctx.emit(BERSERK_ENDED_EVENT, { unit, why });
}

/**
 * The A15.41 Berserk TCs queued by this attack: for each berserk leader, every other friendly unit of his Location subject
 * to Heat of Battle (broken too), leaders first by Morale; the best DRM of the berserk leaders there applies.
 */
function berserkTcs(ctx: Ctx) {
  for (let guard = 0; guard < 10; guard++) {
    const q = queue(ctx);
    if (!q.length) return;
    ctx.emit('asl.berserk.queued', { tcs: [] });
    for (const loc of [...new Set(q.map((x) => x.loc))].sort()) {
      const first = q.find((x) => x.loc === loc)!;
      const side = ctx.state.pieces[first.leader]?.side;
      if (!side) continue;
      const drmOf = (u: Piece) => {
        // A leader whose DRM may not reach this TC (a Commissar's Location, A25.221) lends none.
        const berserkLeaders = personnelAt(ctx, loc, side).filter((x) => smc(ctx, x) && isBerserk(x) && !ctx.query('leadership.moraleBarred', { leader: x.id, unit: u.id }, false));
        // His own leadership DRM (wounded +1, A17.3); after the TCs he forfeits it (`asl.berserk.leadership`).
        return lentLeadership(ctx, berserkLeaders.map((l) => smc(ctx, l)!.leadership + ((l.tags[T.wounds] as number | undefined) ? 1 : 0)));
      };
      const others = personnelAt(ctx, loc, side).filter((x) => !isBerserk(x) && !hobExempt(ctx, x));
      const morale = (x: Piece) => ctx.query('unit.morale', { unit: x.id }, 0);
      const order = [...others.filter((x) => smc(ctx, x)).sort((a, b) => morale(b) - morale(a) || byId(a, b)), ...others.filter((x) => !smc(ctx, x)).sort(byId)];
      for (const u of order) {
        if (!ctx.state.pieces[u.id] || isBerserk(ctx.state.pieces[u.id]!)) continue;
        const drm = drmOf(u);
        const m = morale(pieceOf(ctx, u.id));
        const roll = ctx.roll(`Berserk TC for ${u.id}`);
        noteOriginalDr(ctx, roll, 'TC', u.side, u.id);
        const final = roll.total + drm;
        const passed = final <= m;
        ctx.emit(BERSERK_TC_EVENT, { unit: u.id, leader: first.leader, dr: roll.total, drm, final, morale: m, passed } satisfies BerserkTcEvent);
        if (passed) goBerserk(ctx, u.id, 'Berserk TC passed (ASLRB A15.41)');
      }
    }
  }
}

/** Whether a unit is under the A15.42 leadership ban (it receives none, a berserk leader gives none). */
const noLeadership = (env: QueryEnv, unit?: PieceId) => !!unit && !!env.state.pieces[unit] && isBerserk(env.state.pieces[unit]!);

/** A berserk leader whose A15.41 TCs wait for the end of the attack. */
const tcPending = (env: QueryEnv, leader: PieceId) => queue(env).some((x) => x.leader === leader);

export const aslBerserkModule: RuleModule = {
  id: 'asl.berserk',
  ref: 'ASLRB A15.4, A15.41, A15.42, A.7',
  summary: 'Berserk units: Morale 10, Casualty Reduction instead of breaking, no pins, Cowering or leadership, the berserk leader\'s TCs.',
  requires: ['asl.heatOfBattle', 'sk1.morale'],
  install(r) {
    r.event<BerserkEvent>({ type: BERSERK_EVENT, apply() {} });
    r.event<BerserkTcEvent>({ type: BERSERK_TC_EVENT, apply() {} });
    r.event<{ unit: PieceId; why: string }>({ type: BERSERK_ENDED_EVENT, apply() {} });
    r.event<TcQueue>({
      type: 'asl.berserk.queued',
      apply(d, p) {
        if (p.tcs.length) d.ext[TC_EXT] = { tcs: p.tcs };
        else delete d.ext[TC_EXT];
      },
    });
    r.procedure<(c: Ctx, u: PieceId) => void>(BERSERK_STARTED, () => () => {});
    r.procedure<HobEffectFn>(HOB_EFFECT, (next) => (ctx, unit, result, ev) => {
      if (result === 'berserk') return goBerserk(ctx, unit, ev.treated?.to === 'berserk' ? ev.treated.why : `Heat of Battle DR ${ev.final} (ASLRB A15.4)`);
      next!(ctx, unit, result, ev);
    });
    // The A15.41 TCs before the attack's Leader Loss checks (Q&A to A10.21).
    r.procedure<FlushFn>(MP.flushLeaderLoss, (next) => (ctx) => {
      berserkTcs(ctx);
      next!(ctx);
    });
    r.contribute({ id: 'asl.berserk.morale', query: 'unit.morale', ref: 'ASLRB A15.42', layer: Layer.Clamp - 5, when: ({ unit }, env) => noLeadership(env, unit), apply: () => 10 });
    // A berserk unit receives no leadership; a berserk leader gives none (after his TCs, which use it: `berserkTc`).
    r.contribute({
      id: 'asl.berserk.leadership',
      query: 'unit.leadership',
      ref: 'ASLRB A15.41, A15.42',
      layer: Layer.Clamp,
      // Until his Berserk TCs a leader gone berserk in this attack keeps it for its other checks (A15.41 "After the Berserk TC,
      // the leader forfeits his leadership DRM"; Q&A to A15.1 & A15.41: the next unit checks "with his old one if berserk").
      when: (c, env) => noLeadership(env, c.for) || (noLeadership(env, c.unit) && !tcPending(env, c.unit)),
      apply: () => 0,
    });
    r.contribute({ id: 'asl.berserk.stillLends', query: 'leadership.stillLends', ref: 'ASLRB A15.41', apply: (v, { leader }, env) => v || tcPending(env, leader) });
    r.contribute({ id: 'asl.berserk.elr', query: 'unit.elrExempt', ref: 'ASLRB A15.42, A19.131', apply: (v, { unit }, env) => v || noLeadership(env, unit) });
    r.contribute({ id: 'asl.berserk.paatc', query: 'paatc.exempt', ref: 'ASLRB A15.42, A11.6', apply: (v, { unit }, env) => v || noLeadership(env, unit) });
    r.contribute({ id: 'asl.berserk.noLl', query: 'leaderLoss.exempt', ref: 'ASLRB A15.42', apply: (v, { unit }, env) => v || noLeadership(env, unit) });
    // Never broken: a failed MC, a KIA's break, a Casualty MC's break are Casualty Reduction (A15.42, A7.301).
    r.procedure<FailMcFn>(MP.failMc, (next) => (ctx, unit, failedBy, reason) => {
      if (!noLeadership(ctx, unit)) return next!(ctx, unit, failedBy, reason);
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, `${reason}: berserk, Casualty Reduction (ASLRB A15.42)`);
    });
    r.procedure<UnitFn>(MP.breakUnit, (next) => (ctx, unit, reason) => {
      if (!noLeadership(ctx, unit)) return next!(ctx, unit, reason);
      // A SMC's Casualty MC wounds him once, with +1 (A10.31); a MMC is Reduced for the failure too (Q&A to A15.42).
      if (reason === 'casualtyMc' && smc(ctx, pieceOf(ctx, unit))) return;
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, 'berserk: cannot be broken, Casualty Reduction (ASLRB A7.301, A15.42)');
    });
    r.procedure<CasualtyFn>(MP.casualtyReduce, (next) => (ctx, unit, reason) => {
      const p = pieceOf(ctx, unit);
      if (!isBerserk(p) || !smc(ctx, p) || !/original 12/.test(reason) || (p.tags[T.wounds] as number | undefined)) return next!(ctx, unit, reason);
      // A10.31: "A hero/berserk-leader is wounded and must add +1 to his Wound Severity dr as if already wounded".
      const dr = ctx.roll(`${reason}: wound severity`, 1).total + 1;
      if (dr >= 5) {
        eliminate(ctx, unit, `${reason}: wound severity`);
        return 'eliminated';
      }
      setTags(ctx, unit, { [T.wounds]: 1 });
      return 'wounded';
    });
    // A15.432: "it may never fire during its PFPh ... However, it may fire during its AFPh (not Opportunity Fire) and
    // DFPh/opponent's MPh"; A7.54: "A berserk unit may never be part of a multi-Location FG"; A15.42: no leader directs it.
    r.contribute({
      id: 'asl.berserk.fire',
      query: 'fire.illegal',
      ref: 'ASLRB A15.432, A7.54, A15.42',
      apply(v, { decl, mode }, env) {
        if (v) return v;
        const firers = [...decl.units, ...decl.sw.map((w) => { const at = env.state.pieces[w]?.loc; return at?.kind === 'held' ? at.by : w; })];
        const berserk = firers.filter((id) => noLeadership(env, id));
        if (!berserk.length) return null;
        if (mode === 'prep') return 'A berserk unit never fires in its PFPh: it must charge (ASLRB A15.432)';
        const locs = new Set(firers.map((id) => locOf(env.state, pieceOf(env, id))));
        if (locs.size > 1) return 'A berserk unit may never be part of a multi-Location FG (ASLRB A7.54)';
        if ((decl.directors ?? []).length || decl.director) return 'A berserk unit never receives the leadership benefit of a friendly leader (ASLRB A15.42)';
        return null;
      },
    });
    r.procedure<UnitFn>(MP.pin, (next) => (ctx, unit, reason) => {
      if (noLeadership(ctx, unit) && reason !== 'wound') return;
      next!(ctx, unit, reason);
    });
  },
};
