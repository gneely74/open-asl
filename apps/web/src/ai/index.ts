import { useEffect, useRef, useState } from 'react';
import type { Ping, Session } from '../game/session';
import { isTrivialDecision, rankLegalActions, type ScoredAction } from './heuristic';
import { buildTacticalPrompt } from './prompt';

export interface ComputerSeat {
  side: string;
  bot: string;
}

export type ComputerSpeed = 'slow' | 'normal' | 'fast';

export const BOT_VERSION = 'antigravity-1.0';

const PACE_MS: Record<ComputerSpeed, number> = {
  slow: 900,
  normal: 350,
  fast: 80,
};

interface AiMoveResponse {
  ok: boolean;
  actionIndex?: number;
  reasoning?: string;
  source?: string;
  error?: string;
}

async function askAntigravity(prompt: string, actionCount: number, signal: AbortSignal): Promise<AiMoveResponse | null> {
  try {
    const res = await fetch('/__ai/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, actionCount }),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as AiMoveResponse;
  } catch {
    return null;
  }
}

/**
 * Hybrid Antigravity AI opponent:
 * - Instant local heuristics handle trivial/mandatory decisions (setup, rallies, single legal action).
 * - Tactical decisions query `/__ai/move` backed by local `agy` CLI (Google One AI Ultra monthly plan).
 * - Automatically falls back to local tactical heuristics if `agy` is unavailable or times out.
 */
export function useComputerOpponent(
  session: Session,
  _scenarioId: string,
  _balance: string[],
  seat: ComputerSeat | null,
  opts: { budgetMs?: number; speed?: ComputerSpeed; paused?: boolean; onMove?: (thinkMs: number) => void; campaign?: unknown } = {},
) {
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [pings, setPings] = useState<Ping[]>([]);
  const pingId = useRef(1);
  const inFlight = useRef<string | null>(null);
  const loopGuard = useRef<{ scope: string; counts: Record<string, number> }>({ scope: '', counts: {} });

  const decision = session.engine.currentDecision(session.state);
  const speed = opts.speed ?? 'normal';
  const paused = !!opts.paused;

  useEffect(() => {
    if (!seat || paused || !decision || decision.owner !== seat.side) {
      setThinking(false);
      return;
    }

    const key = `${decision.id}:${session.actionCount}`;
    if (inFlight.current === key) return;
    inFlight.current = key;

    const ac = new AbortController();
    let cancelled = false;
    const t0 = performance.now();
    setThinking(true);
    setError(null);

    const runTurn = async () => {
      try {
        const ranked = rankLegalActions(session.engine, session.state, decision);
        if (ranked.length === 0) {
          if (!cancelled) {
            setThinking(false);
            setError('No legal actions available for computer seat');
          }
          return;
        }

        const scope = `${session.state.turn}:${session.state.phase}:${decision.kind}:${decision.owner}`;
        if (loopGuard.current.scope !== scope) {
          loopGuard.current = { scope, counts: {} };
        }
        // Prevent reversible toggle loops (e.g. cc.announce toggling a unit in/out repeatedly):
        // if an action type has already been repeated >= 2 times in the same decision scope,
        // prefer any non-repeated closing/advancing action.
        const filtered = ranked.filter((r) => (loopGuard.current.counts[String(r.action.type)] ?? 0) < 2);
        const pool = filtered.length > 0 ? filtered : ranked;

        let chosen: ScoredAction = pool[0]!;
        let reason = chosen.label;

        if (!isTrivialDecision(decision, pool)) {
          const candidates = pool.slice(0, 24);
          const env = session.engine.env(session.state);
          const prompt = buildTacticalPrompt(env, session.state, decision, candidates);
          if (!cancelled) setCaption('thinking via Antigravity…');

          const reply = await askAntigravity(prompt, candidates.length, ac.signal);
          if (reply?.ok && typeof reply.actionIndex === 'number' && reply.actionIndex >= 0 && reply.actionIndex < candidates.length) {
            chosen = candidates[reply.actionIndex]!;
            reason = reply.reasoning?.trim() || chosen.label;
          }
        }
        const chosenType = String(chosen.action.type);
        loopGuard.current.counts[chosenType] = (loopGuard.current.counts[chosenType] ?? 0) + 1;

        const elapsed = performance.now() - t0;
        const wait = Math.max(0, PACE_MS[speed] - elapsed);
        if (wait > 0) {
          await new Promise((r) => setTimeout(r, wait));
        }
        if (cancelled) return;

        if (chosen.hex) {
          const id = pingId.current++;
          setPings([{ id, side: seat.side, hex: chosen.hex }]);
        }
        setCaption(reason);
        opts.onMove?.(performance.now() - t0);

        const err = session.act(chosen.action);
        if (err && ranked.length > 1) {
          // Fallback to first engine-accepted action if the picked action became stale
          for (const fallback of ranked) {
            if (session.act(fallback.action) === null) {
              setCaption(fallback.label);
              break;
            }
          }
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) {
          setThinking(false);
          inFlight.current = null;
        }
      }
    };

    void runTurn();
    return () => {
      cancelled = true;
      ac.abort();
      if (inFlight.current === key) inFlight.current = null;
    };
  }, [seat, paused, decision?.id, decision?.owner, session.actionCount, speed]);

  return { thinking, error, stalled: false, caption, pings };
}
