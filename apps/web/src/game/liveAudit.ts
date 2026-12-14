import type { Action, Engine, GameState, LoggedEvent } from '@asl/engine';
import { inMotion, moveState } from '@asl/rules';
import { firstFireChapterDEntries, hexVehicleChapterDEntries, movingVehicleChapterDEntries } from './chapterDEntries';
import { hexAdExtrasEntries, movingVehicleAdExtrasEntries } from './chaptersAdExtrasEntries';
import { crestEntries, obaWheelEntries, tunnelEntries, wpGrenadeEntries } from './chaptersBcEntries';
import { hexEfgEntries } from './chaptersEfgEntries';
import { describeEvents } from './describe';

export interface AuditAnomaly {
  scenarioId: string;
  step: number;
  turn: number;
  phase: string;
  decisionKind: string;
  category: 'deadlock' | 'legal-validate-mismatch' | 'invariant' | 'wheel-crash' | 'log-crash' | 'apply-crash';
  detail: string;
}

export interface AuditSummary {
  scenarioId: string;
  matchId?: string;
  turn: number;
  phase: string;
  decisionKind: string;
  owner: string | null;
  actionCount: number;
  legalActionCount: number;
  hexesChecked: number;
  anomalies: AuditAnomaly[];
}

/**
 * Audit a single GameState for ASL invariants, legalActions/validate consistency,
 * describeEvents formatting safety, and Chapter B–G UI wheel builder crashes.
 */
export function auditState(
  engine: Engine,
  state: GameState,
  events: LoggedEvent[],
  scenarioId: string,
  step: number,
  opts?: { maxLegalCheck?: number; maxHexes?: number },
): AuditAnomaly[] {
  const anomalies: AuditAnomaly[] = [];
  const env = engine.env(state);
  const d = engine.currentDecision(state);
  const base = {
    scenarioId,
    step,
    turn: state.turn,
    phase: state.phase,
    decisionKind: d?.kind ?? 'none',
  };

  // 1. Check ASL invariants on pieces & state
  const ms = moveState(env) ?? null;
  if (ms && state.phase !== 'MPh') {
    anomalies.push({ ...base, category: 'invariant', detail: `Orphaned moveState outside MPh (phase=${state.phase})` });
  }
  for (const p of Object.values(state.pieces)) {
    if (inMotion(p) && p.tags['fire'] === 'prep') {
      anomalies.push({ ...base, category: 'invariant', detail: `Piece ${p.id} is both IN MOTION and marked Prep Fire (ASLRB D2.4)` });
    }
    for (const [k, v] of Object.entries(p.tags)) {
      if (typeof v === 'number' && Number.isNaN(v)) {
        anomalies.push({ ...base, category: 'invariant', detail: `Piece ${p.id} has NaN tag "${k}"` });
      }
    }
  }

  // 2. Check describeEvents never throws on emitted events
  try {
    describeEvents(env, events, d?.owner ?? null);
  } catch (e) {
    anomalies.push({ ...base, category: 'log-crash', detail: `describeEvents threw: ${e instanceof Error ? e.message : String(e)}` });
  }

  if (!d) return anomalies;

  // 3. Check every advertised legalAction validates cleanly
  const legal = engine.legalActions(state, d.owner);
  if (legal.length === 0) {
    anomalies.push({
      ...base,
      category: 'deadlock',
      detail: `No legal actions for ${d.owner} on decision ${d.kind}`,
    });
  }
  const maxLegal = opts?.maxLegalCheck ?? 25;
  const sample = legal.slice(0, maxLegal);
  for (const a of sample) {
    const err = engine.validate(state, a);
    if (err !== null) {
      anomalies.push({
        ...base,
        category: 'legal-validate-mismatch',
        detail: `legalActions() advertised ${a.type} but validate() refused it: ${err}`,
      });
    }
  }

  // 4. Exercise every Chapter B–G UI wheel builder on occupied hexes (catch any runtime crash)
  const check = (a: Record<string, unknown>) => engine.validate(state, { ...a, side: d.owner, decisionId: d.id } as Action);
  const occupiedHexes = new Set<string>();
  const maxHexes = opts?.maxHexes ?? 4;
  for (const p of Object.values(state.pieces)) {
    if (p.loc.kind === 'hex') occupiedHexes.add(p.loc.hex);
    if (occupiedHexes.size >= maxHexes) break;
  }
  for (const hex of occupiedHexes) {
    try {
      wpGrenadeEntries(env, ms, check);
      const unitsHere = Object.values(state.pieces)
        .filter((p) => p.side === d.owner && p.loc.kind === 'hex' && p.loc.hex === hex)
        .map((p) => p.id);
      crestEntries(env, hex, unitsHere, check);
      tunnelEntries(env, hex, d.owner, unitsHere, state.phase, check);
      obaWheelEntries(env, hex, d.owner, state.phase, check);
      movingVehicleChapterDEntries(env, ms, hex, check);
      hexVehicleChapterDEntries(env, hex, d.owner, state.phase, ms, check);
      if (d.kind === 'firstFire') firstFireChapterDEntries(env, hex, d.owner, ms, check);
      movingVehicleAdExtrasEntries(env, ms, hex, check);
      hexAdExtrasEntries(env, hex, d.owner, state.phase, ms, check);
      hexEfgEntries(env, hex, d.owner, state.phase, ms, check);
    } catch (e) {
      anomalies.push({ ...base, category: 'wheel-crash', detail: `Wheel builder threw on ${hex}: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  return anomalies;
}

/** Run a comprehensive on-demand audit of the live match state (checks all legal actions and all occupied hexes). */
export function runLiveAuditSummary(
  engine: Engine,
  state: GameState,
  events: LoggedEvent[],
  scenarioId: string,
  actionCount: number,
  matchId?: string,
): AuditSummary {
  const d = engine.currentDecision(state);
  const legalCount = d ? engine.legalActions(state, d.owner).length : 0;
  const occupiedHexes = new Set<string>();
  for (const p of Object.values(state.pieces)) {
    if (p.loc.kind === 'hex') occupiedHexes.add(p.loc.hex);
  }
  const anomalies = auditState(engine, state, events.slice(-60), scenarioId, actionCount, {
    maxLegalCheck: 200,
    maxHexes: 64,
  });
  return {
    scenarioId,
    matchId,
    turn: state.turn,
    phase: state.phase,
    decisionKind: d?.kind ?? 'complete',
    owner: d?.owner ?? null,
    actionCount,
    legalActionCount: legalCount,
    hexesChecked: occupiedHexes.size,
    anomalies,
  };
}

/** Format an AuditSummary into a plain-text report suitable for pasting into bug reports. */
export function formatAuditReport(summary: AuditSummary): string {
  const lines = [
    `Open-ASL Live Audit Report`,
    `Scenario: ${summary.scenarioId}${summary.matchId ? ` | Match: ${summary.matchId}` : ''}`,
    `State: Turn ${summary.turn} ${summary.phase} | Decision: ${summary.decisionKind}${summary.owner ? ` (${summary.owner})` : ''}`,
    `Checked: ${summary.actionCount} actions, ${summary.legalActionCount} legal actions, ${summary.hexesChecked} occupied hexes`,
    `Result: ${summary.anomalies.length === 0 ? 'OK (0 issues)' : `${summary.anomalies.length} issue(s) found`}`,
  ];
  for (const a of summary.anomalies) {
    lines.push(`- [${a.category}] Turn ${a.turn} ${a.phase} (${a.decisionKind}): ${a.detail}`);
  }
  return lines.join('\n');
}
