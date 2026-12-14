import { describe, expect, it } from 'vitest';
import type { Action, LoggedEvent } from '@asl/engine';
import {
  ALL_SCENARIOS,
  ASL_TESTBED_CHAPTERS_AD_SCENARIO,
  ASL_TESTBED_CHAPTERS_BC_SCENARIO,
  ASL_TESTBED_CHAPTERS_EFG_SCENARIO,
  ASL_TESTBED_CHAPTER_D_SCENARIO,
  newGame,
} from '@asl/content';
import type { ScenarioDef } from '@asl/rules';
import { rankLegalActions } from '../src/ai/heuristic';
import { auditState, type AuditAnomaly } from '../src/game/liveAudit';

/** Deterministic PRNG (Mulberry32) so every audit failure is 100% reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Play up to `maxSteps` of a scenario with mixed heuristic + exploratory choices, auditing every step. */
function runPlaytest(scenario: ScenarioDef, seedNum: number, maxSteps = 120): { steps: number; anomalies: AuditAnomaly[]; finalTurn: number; finalPhase: string } {
  const { engine, state: s0 } = newGame(scenario, `audit-${scenario.id}-${seedNum}`);
  const rng = mulberry32(seedNum);
  let state = s0;
  let allEvents: LoggedEvent[] = [];
  const anomalies: AuditAnomaly[] = [];
  let stuckCount = 0;
  let lastKey = '';

  let step = 0;
  for (; step < maxSteps; step++) {
    const d = engine.currentDecision(state);
    if (!d) break; // Game ended cleanly

    const stepAnomalies = auditState(engine, state, allEvents.slice(-30), scenario.id, step);
    anomalies.push(...stepAnomalies);
    if (anomalies.length >= 5) break;

    const ranked = rankLegalActions(engine, state, d);
    if (ranked.length === 0) {
      anomalies.push({
        scenarioId: scenario.id,
        step,
        turn: state.turn,
        phase: state.phase,
        decisionKind: d.kind,
        category: 'deadlock',
        detail: `No legal actions for ${d.owner} on decision ${d.kind}`,
      });
      break;
    }

    const key = `${state.turn}:${state.phase}:${d.kind}:${d.owner}:${ranked[0]!.action.type}`;
    if (key === lastKey) stuckCount++;
    else {
      stuckCount = 0;
      lastKey = key;
    }
    if (stuckCount > 25) {
      anomalies.push({
        scenarioId: scenario.id,
        step,
        turn: state.turn,
        phase: state.phase,
        decisionKind: d.kind,
        category: 'deadlock',
        detail: `Stuck repeating ${key} >25 times`,
      });
      break;
    }

    // 70% top heuristic action, 30% exploratory top-5 action (to exercise fire, move, OVR, VBM, etc.)
    const pickIdx = ranked.length > 1 && rng() < 0.3 ? Math.floor(rng() * Math.min(ranked.length, 5)) : 0;
    const chosen = ranked[pickIdx]!;

    try {
      const tr = engine.submit(state, { ...chosen.action, side: d.owner, decisionId: d.id } as Action);
      state = tr.state;
      allEvents = [...allEvents, ...tr.events];
    } catch (e) {
      anomalies.push({
        scenarioId: scenario.id,
        step,
        turn: state.turn,
        phase: state.phase,
        decisionKind: d.kind,
        category: 'apply-crash',
        detail: `submit(${chosen.action.type}) threw: ${e instanceof Error ? `${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}` : String(e)}`,
      });
      break;
    }
  }

  return { steps: step, anomalies, finalTurn: state.turn, finalPhase: state.phase };
}

describe('Automated Playtest & Invariant Bug-Hunter', () => {
  const TARGETS: ScenarioDef[] = [
    ASL_TESTBED_CHAPTERS_BC_SCENARIO,
    ASL_TESTBED_CHAPTER_D_SCENARIO,
    ASL_TESTBED_CHAPTERS_AD_SCENARIO,
    ASL_TESTBED_CHAPTERS_EFG_SCENARIO,
    ...ALL_SCENARIOS.filter((s) => s.id === 'sk-s7' || s.id === 'asl-a'),
  ];

  for (const sc of TARGETS) {
    it(`plays ${sc.number} (${sc.id}) cleanly for 120 steps with zero deadlocks, mismatches, or UI crashes`, () => {
      const res = runPlaytest(sc, 42, 120);
      expect(res.anomalies, JSON.stringify(res.anomalies, null, 2)).toEqual([]);
      expect(res.steps).toBeGreaterThan(5);
    });
  }
});
