import { prepareRecording, restoreLocalRecording } from '../match/recordingRuntime';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { RuleError, type Action, type Engine, type GameState, type LoggedEvent } from '@asl/engine';
import { newSk1Game, decodeRecordedAction } from '@asl/content';
import type { ScenarioDef } from '@asl/rules';
import { COL, type MatchActionDoc, type MatchDoc } from '@asl/platform';
import { api, db, errorOf } from '../firebase';
import { recordError } from '../diagnostics/errorLog';
import { useOnlineExtras } from './onlineExtras';
import type { OnlineSession } from './onlineSession';
import { t } from '../i18n';

/** A position reached by replaying a prefix of the recording. */
interface Position {
  engine?: Engine;
  count: number;
  state: GameState;
  log: LoggedEvent[];
  /** The recorded actions, as stored, so a snapshot can be matched against what is shown. */
  jsons: string[];
}

function advance(engine: Engine, from: Position, jsons: string[]): Position {
  let { state } = from;
  const log = [...from.log];
  for (const json of jsons) {
    const t = engine.submit(state, JSON.parse(json) as Action);
    state = t.state;
    log.push(...t.events);
  }
  return { count: from.count + jsons.length, state, log, jsons: [...from.jsons, ...jsons] };
}

const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((j, i) => j === b[i]);

/**
 * The recording model (online matches without `model: 'views'`, from before the per-viewer views): the server holds
 * the recording and referees every order; this browser replays the recording as it grows and, for its own side,
 * applies orders optimistically while they are sent; a refused order puts the board back to the recorded position.
 * Kept until the last such live match ends, then deleted.
 */
export function useOnlineGameLegacy(matchId: string, scenario: ScenarioDef, seed: string, mySide: string | null, match?: MatchDoc): OnlineSession {
  const game = useMemo(() => newSk1Game(scenario, seed), [scenario, seed]);
  const start = useMemo((): Position => ({ count: 0, state: game.state, log: [...game.events], jsons: [] }), [game]);

  /** The last position confirmed by the recording. */
  const server = useRef<Position>(start);
  const [shown, setShown] = useState<Position>(start);
  const engine = shown.engine ?? game.engine;
  const [ready, setReady] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [outstanding, setOutstanding] = useState(0);
  // The same count, readable from the recording listener.
  const inFlight = useRef(0);
  // Orders go out one at a time, in the order they were given; a refusal drops the ones behind it.
  const chain = useRef(Promise.resolve());
  const generation = useRef(0);

  const extras = useOnlineExtras(matchId, mySide);

  useEffect(() => {
    server.current = start;
    setShown(start);
    setReady(false);
    setReplayError(null);
    const q = query(collection(doc(db, COL.matches, matchId), COL.actions), orderBy('seq'));
    let snapshotGeneration = 0;
    const stop = onSnapshot(
      q,
      async (snap) => {
        const token = ++snapshotGeneration;
        const jsons = snap.docs.map((d) => (d.data() as MatchActionDoc).json);
        // Extend the last confirmed position when the recording still begins with it; otherwise start over.
        const base = isPrefix(server.current.jsons, jsons) ? server.current : start;
        let pos: Position;
        try {
          if (match?.recording) {
            const actions = snap.docs.map((d) => decodeRecordedAction(d.data() as MatchActionDoc));
            const runtimeId = await prepareRecording(match, actions, true);
            const restored = restoreLocalRecording(match, actions, runtimeId);
            pos = { count: actions.length, state: restored.state, log: restored.events, engine: restored.engine, jsons };
          } else pos = advance(game.engine, base, jsons.slice(base.count));
          if (token !== snapshotGeneration) return;
        } catch (e) {
          setReplayError(t('game.session.replayFailed', { error: (e as Error).message }));
          return;
        }
        server.current = pos;
        setReady(true);
        // Keep an optimistic position only while its orders are still on their way and the recording
        // is behind it along the same line. Otherwise a shorter recording is an undo: follow it back.
        setShown((cur) => (inFlight.current > 0 && cur.count > pos.count && isPrefix(pos.jsons, cur.jsons) ? cur : pos));
      },
      (e) => setLoadError(e.message),
    );
    return () => { snapshotGeneration++; stop(); };
  }, [matchId, game.engine, start, match?.recording?.initialRuntimeId, match?.recording?.scenarioJson]);

  const withSide = useCallback(
    (a: Omit<Action, 'side' | 'decisionId'>, s: GameState): Action | null => {
      const d = engine.currentDecision(s);
      return d ? ({ ...a, side: d.owner, decisionId: d.id } as Action) : null;
    },
    [engine],
  );

  const check = useCallback(
    (a: Omit<Action, 'side' | 'decisionId'>) => {
      if (!mySide) return t('game.session.watching');
      const d = engine.currentDecision(shown.state);
      if (!d) return t('game.session.over');
      if (d.owner !== mySide) return t('game.session.waiting');
      return engine.validate(shown.state, withSide(a, shown.state)!);
    },
    [engine, shown.state, mySide, withSide],
  );

  const act = useCallback(
    (a: Omit<Action, 'side' | 'decisionId'>) => {
      if (!mySide) return t('game.session.watching');
      const d = engine.currentDecision(shown.state);
      if (!d) return t('game.session.over');
      if (d.owner !== mySide) return t('game.session.waiting');
      const full = withSide(a, shown.state)!;
      let step;
      try {
        step = engine.submit(shown.state, full);
      } catch (e) {
        if (e instanceof RuleError) return e.message;
        console.error(e);
        return t('game.session.engineError', { error: (e as Error).message });
      }
      const seq = shown.count + 1;
      setShown({ engine, count: seq, state: step.state, log: [...shown.log, ...step.events], jsons: [...shown.jsons, JSON.stringify(full)] });
      setSendError(null);
      setOutstanding((n) => n + 1);
      inFlight.current++;
      const gen = generation.current;
      chain.current = chain.current
        .then(async () => {
          // An earlier order was refused: this one was built on it and is moot.
          if (generation.current !== gen) return;
          try {
            await api('submitAction', { matchId, seq, action: full });
          } catch (e) {
            generation.current++;
            setSendError(errorOf(e).message);
            recordError('refused', `${full.type} (order ${seq}): ${errorOf(e).message}`);
            setShown(server.current);
          }
        })
        .finally(() => {
          inFlight.current--;
          setOutstanding((n) => n - 1);
        });
      return null;
    },
    [engine, shown, mySide, matchId, withSide],
  );

  const undo = useCallback(() => {}, []);
  const lastSide = useMemo(() => (shown.jsons.length ? (JSON.parse(shown.jsons[shown.jsons.length - 1]!) as Action).side : null), [shown.jsons]);

  return {
    engine,
    state: shown.state,
    log: shown.log,
    act,
    check,
    undo,
    canUndo: false,
    actionCount: shown.count,
    replayError,
    mySide,
    ready,
    sending: outstanding > 0,
    sendError,
    loadError,
    lastSide,
    ...extras,
  };
}
