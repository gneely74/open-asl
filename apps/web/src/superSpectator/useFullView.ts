import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, getDocs, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import type { Engine, LoggedEvent } from '@asl/engine';
import { engineFor } from '@asl/content';
import type { ScenarioDef } from '@asl/rules';
import { COL, ROOM_VIEWER, type FullViewDoc, type FullViewStepDoc } from '@asl/platform';
import { db } from '../firebase';
import type { Replay } from '../match/replayTimeline';
import { foldFullView, fullViewStart } from './fullView';
import { t } from '../i18n';

export interface FullView {
  replay: Replay;
  /** The release mark (null until read): the room has steps 0..seq; `held` while it trails the game. */
  mark: Pick<FullViewDoc, 'seq' | 'held'> | null;
  /** Every released step has been read. */
  ready: boolean;
}

/**
 * Follow the server's full view of a live match (`views/room`): the release mark as it moves, and each newly released
 * step read once (a step past the mark cannot be read at all, firestore.rules). A mark that goes back, or a rise in
 * `rewinds` (an undo of a step the room had), drops what was read past it and reads again.
 */
export function useFullView(matchId: string, scenario: ScenarioDef): FullView {
  const engine: Engine = useMemo(() => engineFor(scenario), [scenario]);
  const start = useMemo(() => fullViewStart(engine, scenario), [engine, scenario]);
  const [mark, setMark] = useState<FullViewDoc | null>(null);
  const [steps, setSteps] = useState<LoggedEvent[][]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let latest: FullViewDoc | null = null;
    let have: { steps: LoggedEvent[][]; rewinds: number } = { steps: [], rewinds: 0 };
    let busy = false;
    setSteps([]);
    setMark(null);
    setError(null);
    let live = true;
    const stepsRef = collection(db, COL.matches, matchId, COL.views, ROOM_VIEWER, COL.steps);
    /** Read what the latest mark releases, one range at a time, until the steps held match it. */
    const sync = async () => {
      if (busy) return;
      busy = true;
      try {
        for (;;) {
          const m = latest;
          if (!live || !m) return;
          const rewinds = m.rewinds ?? 0;
          let held = rewinds !== have.rewinds ? [] : have.steps;
          if (held.length > m.seq + 1) held = held.slice(0, m.seq + 1);
          if (held.length === m.seq + 1) {
            if (held !== have.steps || rewinds !== have.rewinds) {
              have = { steps: held, rewinds };
              setSteps(held);
            }
            return;
          }
          const snap = await getDocs(query(stepsRef, where('seq', '>', held.length - 1), where('seq', '<=', m.seq), orderBy('seq')));
          if (!live) return;
          const next = [...held];
          for (const d of snap.docs) {
            const st = d.data() as FullViewStepDoc;
            if (st.seq !== next.length) break;
            next.push(JSON.parse(st.json) as LoggedEvent[]);
          }
          if (next.length === held.length) {
            // An undo may have taken the step back as it was read: the next mark settles it. Otherwise it is missing.
            if (latest === m) throw new Error(t('superSpectator.useFullView.stepUnread', { step: held.length }));
            continue;
          }
          have = { steps: next, rewinds };
          setSteps(next);
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        busy = false;
      }
    };
    const stop = onSnapshot(
      doc(db, COL.matches, matchId, COL.views, ROOM_VIEWER),
      (snap) => {
        const d = snap.data() as FullViewDoc | undefined;
        if (!d) return setError(t('superSpectator.useFullView.noFullView'));
        latest = d;
        setMark(d);
        void sync();
      },
      (e) => setError(e.message),
    );
    return () => {
      live = false;
      stop();
    };
  }, [matchId]);

  const built = useRef<{ steps: LoggedEvent[][]; replay: Replay } | null>(null);
  const replay = useMemo(() => {
    const r = foldFullView(engine, start, steps, built.current);
    built.current = { steps, replay: r };
    return error && !r.error ? { ...r, error } : r;
  }, [engine, start, steps, error]);
  return { replay, mark: mark ? { seq: mark.seq, held: mark.held ?? null } : null, ready: !!mark && steps.length === mark.seq + 1 };
}
