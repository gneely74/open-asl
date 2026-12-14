#!/usr/bin/env tsx
/**
 * On-demand live match auditor for Open-ASL matches stored in the Firestore emulator.
 *
 * Usage:
 *   pnpm --filter @asl/web exec tsx scripts/audit-live-match.ts                    # audit most recently updated match on 192.168.74.210
 *   pnpm --filter @asl/web exec tsx scripts/audit-live-match.ts --list             # list recent matches
 *   pnpm --filter @asl/web exec tsx scripts/audit-live-match.ts --match <matchId>  # audit a specific match
 *   pnpm --filter @asl/web exec tsx scripts/audit-live-match.ts --every-step       # audit every historical step during replay
 *   pnpm --filter @asl/web exec tsx scripts/audit-live-match.ts --host 127.0.0.1   # target a different Firestore emulator host
 */
import { execFileSync } from 'node:child_process';
import type { Action, LoggedEvent } from '@asl/engine';
import { ALL_SCENARIOS, newGame } from '@asl/content';
import type { ScenarioDef } from '@asl/rules';
import { auditState, formatAuditReport, runLiveAuditSummary, type AuditAnomaly } from '../src/game/liveAudit';

const PROJECT_ID = 'demo-asl-web';
const DEFAULT_HOST = '192.168.74.210';
const DEFAULT_SSH_USER = 'gneely';

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
  updateTime?: string;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  booleanValue?: boolean;
  timestampValue?: string;
  mapValue?: { fields?: Record<string, FirestoreValue> };
  arrayValue?: { values?: FirestoreValue[] };
}

function str(v?: FirestoreValue): string {
  return v?.stringValue ?? '';
}

function num(v?: FirestoreValue): number {
  return v?.integerValue !== undefined ? Number(v.integerValue) : 0;
}

function docId(name: string): string {
  const parts = name.split('/');
  return parts[parts.length - 1] ?? name;
}

async function fetchEmulatorJson(host: string, sshUser: string, path: string): Promise<Record<string, unknown>> {
  const directUrl = `http://${host}:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
  try {
    const res = await fetch(directUrl, {
      headers: { Authorization: 'Bearer owner' },
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) return (await res.json()) as Record<string, unknown>;
  } catch {
    // Port 8080 may be bound to loopback on the remote host; fall back to SSH + curl.
  }
  const localUrl = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
  const out = execFileSync(
    'ssh',
    [`${sshUser}@${host}`, `curl -sS -H "Authorization: Bearer owner" "${localUrl}"`],
    { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 },
  );
  return JSON.parse(out) as Record<string, unknown>;
}

async function listAllDocs(host: string, sshUser: string, collectionPath: string): Promise<FirestoreDoc[]> {
  const docs: FirestoreDoc[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page++) {
    const sep = collectionPath.includes('?') ? '&' : '?';
    const q = `${collectionPath}${sep}pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const data = await fetchEmulatorJson(host, sshUser, q);
    const batch = (data.documents as FirestoreDoc[] | undefined) ?? [];
    docs.push(...batch);
    pageToken = (data.nextPageToken as string | undefined) ?? '';
    if (!pageToken) break;
  }
  return docs;
}

async function main() {
  const args = process.argv.slice(2);
  let host = DEFAULT_HOST;
  let sshUser = DEFAULT_SSH_USER;
  let matchId = '';
  let listOnly = false;
  let everyStep = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--host' && args[i + 1]) host = args[++i]!;
    else if (a === '--ssh-user' && args[i + 1]) sshUser = args[++i]!;
    else if (a === '--match' && args[i + 1]) matchId = args[++i]!;
    else if (a === '--list') listOnly = true;
    else if (a === '--every-step') everyStep = true;
  }

  let matchDoc: FirestoreDoc | undefined;
  if (matchId) {
    matchDoc = (await fetchEmulatorJson(host, sshUser, `matches/${matchId}`)) as unknown as FirestoreDoc;
    if (!matchDoc.fields) {
      console.error(`Match "${matchId}" not found on ${host}.`);
      process.exit(1);
    }
  } else {
    const matches = await listAllDocs(host, sshUser, 'matches');
    matches.sort((a, b) => (b.updateTime ?? '').localeCompare(a.updateTime ?? ''));
    if (listOnly) {
      console.log(`Recent matches on ${host} (${matches.length} total):`);
      for (const m of matches.slice(0, 15)) {
        const f = m.fields ?? {};
        console.log(
          `  ${docId(m.name)}  ${str(f.scenarioId).padEnd(28)}  status=${str(f.status).padEnd(8)}  updated=${m.updateTime ?? '?'}`,
        );
      }
      return;
    }
    matchDoc = matches[0];
    if (!matchDoc) {
      console.error(`No matches found on ${host}.`);
      process.exit(1);
    }
    matchId = docId(matchDoc.name);
  }

  const f = matchDoc.fields ?? {};
  const scenarioId = str(f.scenarioId);
  const seed = str(f.seed);
  const recFields = f.recording?.mapValue?.fields;
  const scenarioJson = str(recFields?.scenarioJson);
  const scenario: ScenarioDef | undefined = scenarioJson
    ? (JSON.parse(scenarioJson) as ScenarioDef)
    : ALL_SCENARIOS.find((s) => s.id === scenarioId);

  if (!scenario) {
    console.error(`Unknown scenario "${scenarioId}" in match ${matchId}.`);
    process.exit(1);
  }

  const actionDocs = await listAllDocs(host, sshUser, `matches/${matchId}/actions`);
  const actions = actionDocs
    .map((d) => ({
      seq: num(d.fields?.seq),
      action: JSON.parse(str(d.fields?.json)) as Action,
    }))
    .sort((a, b) => a.seq - b.seq);

  console.log(`Auditing match ${matchId} (${scenario.number} ${scenario.id}) — ${actions.length} recorded actions...`);

  const { engine, state: s0 } = newGame(scenario, seed);
  let state = s0;
  let allEvents: LoggedEvent[] = [];
  const replayAnomalies: AuditAnomaly[] = [];

  for (const { seq, action } of actions) {
    const err = engine.validate(state, action);
    if (err !== null) {
      replayAnomalies.push({
        scenarioId: scenario.id,
        step: seq,
        turn: state.turn,
        phase: state.phase,
        decisionKind: engine.currentDecision(state)?.kind ?? 'none',
        category: 'apply-crash',
        detail: `Recorded action #${seq} (${action.type}) failed validate(): ${err}`,
      });
      break;
    }
    try {
      const tr = engine.submit(state, action);
      state = tr.state;
      allEvents = [...allEvents, ...tr.events];
    } catch (e) {
      replayAnomalies.push({
        scenarioId: scenario.id,
        step: seq,
        turn: state.turn,
        phase: state.phase,
        decisionKind: engine.currentDecision(state)?.kind ?? 'none',
        category: 'apply-crash',
        detail: `Recorded action #${seq} (${action.type}) threw: ${e instanceof Error ? e.message : String(e)}`,
      });
      break;
    }

    if (everyStep) {
      const stepIssues = auditState(engine, state, allEvents.slice(-30), scenario.id, seq);
      replayAnomalies.push(...stepIssues);
      if (replayAnomalies.length >= 10) break;
    }
  }

  const summary = runLiveAuditSummary(engine, state, allEvents, scenario.id, actions.length, matchId);
  summary.anomalies = [...replayAnomalies, ...summary.anomalies];

  console.log('');
  console.log(formatAuditReport(summary));
  if (summary.anomalies.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
