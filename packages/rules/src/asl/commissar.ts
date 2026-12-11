import { Layer, type Ctx, type Decision, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { byId, personnelAt } from '../common/pieces';
import { locOf } from '../common/location';
import { PHASE_DONE, type PhaseDoneFn } from '../common/turn';
import { commissarOf, overseeingCommissar } from '../sk1/commissar';
import { attemptRally } from '../sk1/rally';
import { T, isBroken, pieceOf } from '../sk1/status';
import { BERSERK_STARTED, goBerserk } from './berserk';
import { hobExempt, isBerserk } from './heatOfBattle';
import { HW_TAG } from './humanWave';

/**
 * Full ASL Commissar rules (ASLRB A25.221, A25.223), extending the Starter Kit SSR module (`sk1/commissar.ts`):
 * - A25.221: A Commissar is superior to all other leaders regardless of Morale Level — he takes IFT-dictated MCs first
 *   in his Location, is exempt from LLMC/LLTC, and causes LLMC/LLTC even to higher-morale leaders when he breaks or is
 *   eliminated.
 * - A25.221: An unpinned, unbroken Commissar prohibits the application of another leader's DRM to morale activities
 *   (MC, TC, PTC, Rally) for friendly units in the same Location. A Commissar never receives another leader's DRM on
 *   any MC/TC/PTC/Rally. A broken Commissar cannot be rallied by another leader and must always attempt Self-Rally
 *   during his RPh.
 * - A25.223: When a Commissar becomes berserk, every other unbroken, on-map, non-berserk, non-HoB-exempt friendly
 *   Infantry unit in the same Location automatically becomes berserk too.
 */

function leaderBlockedByCommissar(env: QueryEnv, leader: PieceId, target: PieceId): boolean {
  const l = env.state.pieces[leader];
  const t = env.state.pieces[target];
  if (!l || !t) return false;
  // A Commissar never receives another leader's DRM on any MC/TC/PTC/Rally.
  if (commissarOf(env, t) && leader !== target) return true;
  // An unpinned, unbroken Commissar prohibits another leader's DRM to morale activities in the same Location.
  return !commissarOf(env, l) && !!overseeingCommissar(env, t);
}

function forcedCommissarSelfRallies(ctx: Ctx, side: SideId) {
  const due = Object.values(ctx.state.pieces)
    .filter(
      (p) =>
        p.side === side &&
        p.loc.kind === 'hex' &&
        isBroken(p) &&
        !p.tags[T.rallyTried] &&
        !!commissarOf(ctx, p) &&
        !ctx.query('rally.selfIllegal', { unit: p.id }, null),
    )
    .sort(byId);
  for (const p of due) {
    const cur = ctx.state.pieces[p.id];
    if (!cur || !isBroken(cur) || cur.tags[T.rallyTried]) continue;
    attemptRally(ctx, p.id, null, true, false);
  }
}

export const aslCommissarModule: RuleModule = {
  id: 'asl.commissar',
  ref: 'ASLRB A25.221, A25.223',
  summary:
    'Full ASL Commissar: superior in MC order and LLMC/LLTC, prohibits other leaders’ DRM on morale activities, mandatory Self-Rally when broken, and automatic berserk contagion.',
  requires: ['sk1.status', 'sk1.morale', 'sk1.rally', 'common.turn', 'asl.berserk'],
  install(r) {
    r.contribute({
      id: 'asl.commissar.superior',
      query: 'leader.superior',
      ref: 'ASLRB A25.221',
      apply: (v, { unit }, env) => v || !!commissarOf(env, pieceOf(env, unit)),
    });
    r.contribute({
      id: 'asl.commissar.noLl',
      query: 'leaderLoss.exempt',
      ref: 'ASLRB A25.221',
      apply: (v, { unit }, env) => v || !!commissarOf(env, pieceOf(env, unit)),
    });
    r.contribute({
      id: 'asl.commissar.noOtherLeadership',
      query: 'unit.leadership',
      ref: 'ASLRB A25.221',
      layer: Layer.Clamp,
      when: ({ unit, for: target, morale }, env) => !!morale && !!target && leaderBlockedByCommissar(env, unit, target),
      apply: () => 0,
    });
    r.suppress({
      id: 'asl.commissar.noOtherRallyLeader',
      query: 'rally.drm',
      target: 'sk1.rally.leader',
      ref: 'ASLRB A25.221',
      label: 'no other leader DRM: Commissar present',
      when: ({ leader, unit, self }, env) => !!leader && !self && leaderBlockedByCommissar(env, leader, unit),
    });
    r.contribute({
      id: 'asl.commissar.noLeaderRally',
      query: 'rally.byLeaderIllegal',
      ref: 'ASLRB A25.221',
      apply: (v, { unit }, env) =>
        v ??
        (commissarOf(env, pieceOf(env, unit))
          ? 'A broken Commissar cannot be rallied by another leader and must attempt Self-Rally (ASLRB A25.221)'
          : null),
    });

    // A25.221: a broken Commissar must always attempt Self-Rally during his RPh.
    r.procedure<PhaseDoneFn>(PHASE_DONE, (next) => (ctx: Ctx, decision: Decision) => {
      if (ctx.state.phase === 'RPh') forcedCommissarSelfRallies(ctx, decision.owner);
      next!(ctx, decision);
    });

    // A25.223: when a Commissar goes berserk, every other eligible friendly Infantry unit in his Location goes berserk too.
    r.procedure<(c: Ctx, u: PieceId) => void>(BERSERK_STARTED, (next) => (ctx, unit) => {
      next?.(ctx, unit);
      const p = ctx.state.pieces[unit];
      if (!p || p.loc.kind !== 'hex' || !commissarOf(ctx, p)) return;
      const loc = locOf(ctx.state, p);
      if (!loc) return;
      const others = personnelAt(ctx, loc, p.side)
        .filter((u) => u.id !== unit && u.loc.kind === 'hex' && !isBroken(u) && !isBerserk(u) && !u.tags[HW_TAG] && !hobExempt(ctx, u))
        .sort(byId);
      for (const u of others) {
        const cur = ctx.state.pieces[u.id];
        if (!cur || isBerserk(cur)) continue;
        goBerserk(ctx, u.id, 'Commissar went berserk (ASLRB A25.223)');
      }
    });
  },
};
