import type { Engine, GameState, LoggedEvent } from '@asl/engine';
import { playerTurnOf, type ScenarioDef } from '@asl/rules';
import type { FullViewDoc, MatchDoc } from '@asl/platform';
import type { Replay } from '../match/replayTimeline';
import { t } from '../i18n';

/**
 * The commentators' full view as the server serves it (`views/room`, matches with `roomServed`): the whole events of
 * each action up to the release mark, folded here into the frames the room shows. While a "?" or a hidden unit is in
 * play the mark stays at the start of the current Player Turn (A12.1 footnote 18), so the room's last frame is that
 * position, not the game as it stands. Nothing is replayed and nothing rolled: there is no seed.
 */

/**
 * Whether the room follows the server's full view rather than replaying the recording with the seed: a live match
 * where a "?" or a hidden unit can be in play (`roomServed`). Once it is over the seed is back on the match and the
 * recording open, and the room replays it whole.
 */
export const servesFullView = (match: Pick<MatchDoc, 'roomServed' | 'status' | 'seed'>) => match.roomServed === true && (match.status === 'active' || match.status === 'open') && !match.seed;

/** The empty position every view folds from: the dice generator fixed, as the served steps leave it. */
export function fullViewStart(engine: Engine, scenario: ScenarioDef): GameState {
  return engine.initialState({ scenarioId: scenario.id, sides: scenario.sides.map((s) => s.side), attacker: scenario.firstSide, seed: 'view' });
}

/**
 * The frames of the served steps (`steps[k]`: the events of action k, 0 being the creation events). A replay built
 * from the same steps' beginning is carried on rather than folded again.
 */
export function foldFullView(engine: Engine, start: GameState, steps: LoggedEvent[][], prev: { steps: LoggedEvent[][]; replay: Replay } | null): Replay {
  if (!steps.length) return { engine, frames: [], log: [], error: null };
  const kept = prev && !prev.replay.error && prev.replay.frames.length <= steps.length && prev.replay.frames.every((_, k) => prev.steps[k] === steps[k]) ? prev.replay.frames.length : 0;
  const frames = kept ? prev!.replay.frames.slice(0, kept) : [];
  const log = kept ? prev!.replay.log.slice(0, frames[kept - 1]!.logLen) : [];
  let state = kept ? frames[kept - 1]!.state : start;
  for (let k = kept; k < steps.length; k++) {
    try {
      state = engine.applyEvents(state, steps[k]!);
    } catch (e) {
      return { engine, frames, log, error: t('superSpectator.fullView.foldError', { error: (e as Error).message }) };
    }
    log.push(...steps[k]!);
    frames.push({ state, logLen: log.length });
  }
  return { engine, frames, log, error: null };
}

/**
 * The room's banner line while the full view is held back: which Player Turn it ends with, and why ("Full view: end of
 * German Player Turn 2 (concealment in play, A12.1 fn 18)"). Null while it is live.
 */
export function fullViewDelay(frames: Replay['frames'], mark: Pick<FullViewDoc, 'seq' | 'held'>, sideName: (side: string) => string): string | null {
  if (!mark.held) return null;
  const why = mark.held === 'hidden' ? t('superSpectator.fullView.whyHidden') : t('superSpectator.fullView.whyConcealment');
  const at = frames[mark.seq];
  const before = frames[mark.seq - 1];
  if (!at) return t('superSpectator.fullView.heldBack', { why });
  if (before && playerTurnOf(at.state) !== playerTurnOf(before.state)) {
    if (before.state.phase === 'setup') return t('superSpectator.fullView.endOfSetup', { why });
    return t('superSpectator.fullView.endOfTurn', { side: sideName(before.state.attacker), turn: before.state.turn, why });
  }
  return t('superSpectator.fullView.heldToAction', { seq: mark.seq, why });
}
