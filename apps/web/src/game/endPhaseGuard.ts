import type { Action, PieceId, QueryEnv } from '@asl/engine';
import { hasLeftMap, moveState } from '@asl/rules';
import { unfiredOpportunityFirers } from './opportunityFire';
import { commissarDuties } from './commissar';
import { t } from '../i18n';

/**
 * A "are you sure?" raised before the phase owner ends a phase with something still open.
 * None of these are rule violations: rally attempts are optional (SK1 3.1 e/f "may attempt")
 * and units need not move, so the engine allows the end and the UI merely asks first. A Commissar's rallies are the
 * exception (full ASL, A25.221, A25.222): they are not optional, and ending the RPh rolls for them.
 */
export interface EndPhaseWarning {
  title: string;
  /** Paragraphs, in order. */
  lines: string[];
  /** The units concerned, for listing (and highlighting). */
  units: PieceId[];
  /** True when going ahead loses units for good (offboard reinforcements at the end of the APh). */
  severe?: boolean;
}

/**
 * What the phase owner would be walking away from by ending the current phase now.
 * `legal` is the engine's legal action list for the owner; it already applies every
 * restriction (already moved, fired in the PFPh, already attempted to rally, entry turn...).
 */
export function endPhaseWarning(env: QueryEnv, legal: Omit<Action, 'side' | 'decisionId'>[]): EndPhaseWarning | null {
  const state = env.state;
  const phase = state.phase;

  if (phase === 'RPh') {
    // A Commissar's Self-Rally and the rallies he owes his Location are not optional (A25.221, A25.222).
    // The side ending its part of the RPh: the owner of the decision on top (each side rallies in turn).
    const duty = commissarDuties(env, state.decisions[state.decisions.length - 1]?.owner ?? state.attacker);
    const owed = new Set<PieceId>([...duty.selfRally, ...duty.rallyAll.flatMap((r) => r.units)]);
    const units = new Set<PieceId>();
    for (const a of legal) {
      if ((a.type === 'rally.selfRally' || a.type === 'rally.rally') && !owed.has(a['unit'] as PieceId)) units.add(a['unit'] as PieceId);
    }
    // Units keeping their DM, which their owner could still have removed (SK1 3.1 g).
    const dm = new Set(legal.filter((a) => a.type === 'rally.dmRemove').map((a) => a['unit'] as PieceId));
    if (units.size === 0 && dm.size === 0 && owed.size === 0) return null;
    const lines: string[] = [];
    if (duty.selfRally.length)
      lines.push(t('game.endPhaseGuard.commissarSelfRally', { count: duty.selfRally.length }));
    if (duty.rallyAll.length) {
      const k = duty.rallyAll.reduce((x, r) => x + r.units.length, 0);
      lines.push(t('game.endPhaseGuard.commissarRallyAll', { count: k }));
    }
    if (units.size)
      lines.push(t('game.endPhaseGuard.notRallied', { count: units.size }));
    if (dm.size)
      lines.push(t('game.endPhaseGuard.keepDm', { count: dm.size }));
    lines.push(owed.size ? t('game.endPhaseGuard.endRphRoll') : t('game.endPhaseGuard.endRph'));
    return {
      title: owed.size
        ? t('game.endPhaseGuard.commissarTitle')
        : units.size && dm.size
          ? t('game.endPhaseGuard.rallyDmTitle')
          : units.size
            ? t('game.endPhaseGuard.rallyTitle')
            : t('game.endPhaseGuard.dmTitle', { count: dm.size }),
      lines,
      units: [...new Set([...owed, ...units, ...dm])],
    };
  }

  if (phase === 'MPh') {
    // Asked per unit rather than from the legal list: while a stack is mid-move the engine
    // offers no `move.start`, yet the other units could still move once it stops.
    const moving = moveState(env)?.units ?? [];
    const units = new Set<PieceId>();
    for (const p of Object.values(state.pieces).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      if (p.side !== state.attacker || moving.includes(p.id)) continue;
      if (p.loc.kind !== 'hex' && p.loc.kind !== 'offboard') continue;
      const isVehicle = (env.statics as { counters: Record<string, { kind: string }> }).counters[p.defId]?.kind === 'vehicle';
      const canStart = () =>
        !env.query('move.cannotStart', { units: [p.id], doubleTime: false, assault: false }, null) ||
        // A unit possessing a Gun starts by manhandling it (SK4 6.5).
        Object.values(state.pieces).some((sw) => sw.loc.kind === 'held' && sw.loc.by === p.id && !env.query('move.cannotStart', { units: [p.id], doubleTime: false, assault: false, manhandle: sw.id }, null));
      if (isVehicle ? !env.query('vehicle.cannotStart', { vehicle: p.id }, null) : canStart()) units.add(p.id);
    }
    if (units.size === 0) return null;
    const off = [...units].filter((u) => state.pieces[u]?.loc.kind === 'offboard');
    const on = [...units].filter((u) => state.pieces[u]?.loc.kind === 'hex');
    const lines: string[] = [];
    if (off.length > 0) {
      lines.push(t('game.endPhaseGuard.offBoardMph', { count: off.length }));
    }
    if (on.length > 0) lines.push(t('game.endPhaseGuard.notMoved', { count: on.length }));
    const motion = on.filter((u) => state.pieces[u]?.tags['motion']);
    if (motion.length > 0) lines.push(t('game.endPhaseGuard.motion', { count: motion.length }));
    lines.push(t('game.endPhaseGuard.endMph'));
    return {
      title: off.length > 0 ? t('game.endPhaseGuard.notEnteredTitle') : t('game.endPhaseGuard.notMovedTitle'),
      lines,
      units: [...off, ...on],
    };
  }

  if (phase === 'AFPh') {
    // Full ASL: Opportunity Firers that have not fired lose the chance; their counters come off with the phase (ASLRB A3.5, A7.25).
    const units = unfiredOpportunityFirers(env);
    if (units.length === 0) return null;
    return {
      title: t('game.endPhaseGuard.oppTitle'),
      lines: [t('game.endPhaseGuard.oppNotFired', { count: units.length }), t('game.endPhaseGuard.endAfph')],
      units,
    };
  }

  if (phase === 'APh') {
    // Units due this turn that are still offboard are eliminated when the APh ends (SK1 3.3).
    const units = Object.values(state.pieces)
      .filter((p) => p.side === state.attacker && p.loc.kind === 'offboard' && p.loc.edge !== 'setup' && !hasLeftMap(p) && p.tags['entryTurn'] === state.turn)
      .map((p) => p.id)
      .sort();
    if (units.length === 0) return noAdvance(env, legal);
    return {
      title: t('game.endPhaseGuard.eliminatedTitle'),
      lines: [t('game.endPhaseGuard.offBoardAph', { count: units.length }), t('game.endPhaseGuard.endAphLose')],
      units,
      severe: true,
    };
  }

  return null;
}

/**
 * The Advance Phase is easily ended by mistake right after the Rout Phase moves on by itself: ask
 * when units could still advance and none has yet. Once one has, ending the phase is deliberate.
 */
function noAdvance(env: QueryEnv, legal: Omit<Action, 'side' | 'decisionId'>[]): EndPhaseWarning | null {
  const state = env.state;
  if (Object.values(state.pieces).some((p) => p.side === state.attacker && p.tags['advanced'])) return null;
  const units = [...new Set(legal.filter((a) => a.type === 'advance').flatMap((a) => a['units'] as PieceId[]))].sort();
  if (units.length === 0) return null;
  return {
    title: t('game.endPhaseGuard.noAdvanceTitle'),
    lines: [t('game.endPhaseGuard.couldAdvance', { count: units.length }), t('game.endPhaseGuard.endAphNoAdvance')],
    units,
  };
}
