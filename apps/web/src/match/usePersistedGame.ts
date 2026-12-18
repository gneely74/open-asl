import { RECORDING_META } from '@asl/content';
import { restoreLocalRecording, runtimes } from './recordingRuntime';
import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, doc, getDocFromServer, serverTimestamp, writeBatch } from 'firebase/firestore';
import type { Action, Engine, GameState } from '@asl/engine';
import type { ScenarioDef } from '@asl/rules';
import { COL, actionDocId, type MatchDoc } from '@asl/platform';
import { api, db, errorOf } from '../firebase';
import { useLocalGame, type Session } from '../game/session';
import { RecordingTracker, summaryKey } from './recordingSync';
import { t } from '../i18n';

/**
 * Why this board can no longer be played: the recording was appended to or undone from another
 * device, the match ended elsewhere, a release activated, or saving failed.
 */
export type HotseatLock = 'moved' | 'ended' | 'updated' | 'save-failed';

/**
 * A hotseat game recorded to its match document as it is played: each action is appended to
 * the actions subcollection and the lobby summary is kept current. When the engine declares a
 * result the server is asked to replay the recording and score it.
 */
export function usePersistedGame(matchId: string, match: MatchDoc, scenario: ScenarioDef, initialActions: Action[], opts: { runtimeId?: string; meta?: (action: Action) => Record<string, unknown> | undefined } = {}) {
  const runtimeId = useRef(opts.runtimeId).current;
  const priorRuntime = (initialActions.at(-1)?.[RECORDING_META] as { runtimeId?: string } | undefined)?.runtimeId ?? match.recording?.initialRuntimeId;
  const boundaryAt = initialActions.length + 1;
  const migrationId = match.recording && runtimeId && priorRuntime !== runtimeId ? runtimes.migration(priorRuntime!, runtimeId) : undefined;
  const meta = useRef(opts.meta);
  meta.current = opts.meta;
  const matchRef = doc(db, COL.matches, matchId);
  const actions = collection(matchRef, COL.actions);
  // Writes are chained so the completion call never races the last append. After a refused write nothing more is
  // written: a later action saved past it would leave a gap in the recording.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const failed = useRef(false);
  const committedCount = useRef(match.actionCount);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [lock, setLock] = useState<HotseatLock | null>(null);
  const enqueue = useCallback((work: () => Promise<unknown>) => {
    queue.current = queue.current.then(() => (failed.current ? undefined : work())).catch(async (e) => {
      failed.current = true;
      setWriteError(errorOf(e).message);
      // A refused write can mean activation, expired authorization, or a real competing writer.
      // Do not tell players another screen took over unless the saved position actually moved.
      setLock('save-failed');
      try {
        const saved = (await getDocFromServer(matchRef)).data() as MatchDoc | undefined;
        const release = match.recording ? (await getDocFromServer(doc(db, 'releases', 'rules'))).data() : undefined;
        if (saved && saved.status !== 'active') setLock('ended');
        else if (release?.runtimeId && release.runtimeId !== runtimeId) setLock('updated');
        else if (saved && saved.actionCount !== committedCount.current) setLock('moved');
      } catch { /* Keep the save error when the connection is unavailable. */ }
    });
  }, []);

  const engine = useRef<Engine | null>(null);
  const summary = (s: GameState) => ({ turn: s.turn, phase: s.phase, attacker: s.attacker, seq: s.seq, toMove: s.result ? null : (engine.current?.currentDecision(s)?.owner ?? null) });

  // Versioned games commit the count with every action, providing an atomic freshness check across devices and releases.
  // Legacy games retain the earlier summary-only writes.
  const lastSummary = useRef(summaryKey(match.summary, false));
  const onAct = useCallback(
    (seq: number, action: Action, state: GameState) =>
      enqueue(() => {
        const b = writeBatch(db);
        b.set(doc(actions, actionDocId(seq)), { seq, json: JSON.stringify(action), at: serverTimestamp(), ...meta.current?.(action), ...(match.recording ? { runtimeId, ...(seq === boundaryAt && migrationId ? { migrationId } : {}) } : {}) });
        const key = summaryKey(state, !!state.result);
        if (match.recording || key !== lastSummary.current) {
          lastSummary.current = key;
          tracker.current.wrote(seq);
          b.update(matchRef, { summary: summary(state), actionCount: seq, updatedAt: serverTimestamp() });
        }
        return b.commit().then(() => { committedCount.current = seq; });
      }),
    // The refs are derived from matchId.
    [matchId, enqueue],
  );
  const onUndo = useCallback(
    (seq: number, state: GameState) =>
      enqueue(async () => {
        tracker.current.wrote(seq - 1);
        lastSummary.current = summaryKey(state, !!state.result);
        const b = writeBatch(db);
        b.delete(doc(actions, actionDocId(seq)));
        b.update(matchRef, { summary: summary(state), actionCount: seq - 1, updatedAt: serverTimestamp() });
        await b.commit();
        committedCount.current = seq - 1;
      }),
    [matchId, enqueue],
  );

  // Hotseat and computer games always carry their seed (their owner's browser plays them).
  const played: Session = useLocalGame(scenario, match.seed ?? '', { initialActions, onAct, onUndo, ...(match.recording ? { restore: () => restoreLocalRecording(match, initialActions, runtimeId) } : {}) });
  engine.current = played.engine;

  // The recording was read once, when the board opened; from then on every count the match
  // document takes should be one this browser wrote. Any other count means another device has
  // played (or undone) since, and nothing more may be written from here.
  const tracker = useRef(new RecordingTracker(match.actionCount));
  useEffect(() => {
    if (!failed.current && !tracker.current.observe(match.actionCount)) setLock('moved');
  }, [match.actionCount]);
  const endedElsewhere = match.status !== 'active' && !played.state.result;
  useEffect(() => {
    if (endedElsewhere) setLock('ended');
  }, [endedElsewhere]);
  const session: Session = lock ? { ...played, act: () => t('match.usePersistedGame.locked'), check: () => t('match.usePersistedGame.locked'), applyActions: undefined, undo: () => {}, canUndo: false } : played;

  // Report the finished game once; the server replays the recording and awards the result.
  const reported = useRef(false);
  const [scored, setScored] = useState<'pending' | 'done' | string>('pending');
  const finished = !!session.state.result;
  useEffect(() => {
    if (!finished || lock || reported.current || match.status !== 'active') return;
    reported.current = true;
    enqueue(() => api('completeHotseatMatch', { matchId }).then(() => setScored('done')).catch((e) => setScored(errorOf(e).message)));
  }, [finished, lock, match.status, matchId, enqueue]);

  return { session, writeError, scored, lock };
}
