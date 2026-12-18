import { recordingLoader, reconstructRecording, storedRecording, type RecordingRuntime } from '@asl/content';
import { sha256Hex, type Action, type LoggedEvent } from '@asl/engine';
import type { MatchDoc } from '@asl/platform';
import { activeRuntimeId } from '../firebase';
import { loadGameUpdate } from '../diagnostics/gameRecovery';
import manifest from '../../../../runtime-archive/manifest.json';
import { t } from '../i18n';

export const runtimeManifest = manifest;
export const runtimes = recordingLoader(manifest, async (id) => {
  const response = await fetch(`/runtimes/${id}.mjs`, { cache: 'force-cache' });
  if (!response.ok) throw new Error(t('match.recordingRuntime.loadFailed', { status: response.status }));
  const bytes = await response.arrayBuffer();
  // WebCrypto `crypto.subtle` is unavailable over plain LAN HTTP; fall back to pure-JS SHA-256.
  const digest = globalThis.crypto?.subtle
    ? Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
    : sha256Hex(new TextDecoder().decode(bytes));
  if (digest !== id) throw new Error(t('match.recordingRuntime.integrity', { id }));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return await import(/* @vite-ignore */ url) as Omit<RecordingRuntime, 'id'>; }
  finally { URL.revokeObjectURL(url); }
});

export async function prepareRecording(match: MatchDoc, actions: Action[], live = false) {
  if (!match.recording) return;
  const recording = storedRecording(match.recording, match.seed ?? '', actions);
  // An older tab can encounter a newer recording before reaching activeRuntimeId's update check.
  // Check historical segments too: completed games and public replays never ask for the live release.
  const ids = [recording.initialRuntimeId, ...recording.segments.map((s) => s.runtimeId)];
  if (ids.some((id) => /^[a-f0-9]{64}$/.test(id) && !manifest.runtimeIds.includes(id))) {
    return loadGameUpdate();
  }
  await runtimes.prepare(recording);
  if (live) {
    const target = await activeRuntimeId();
    await runtimes.ensure(target);
    const last = recording.segments.at(-1)!.runtimeId;
    if (last !== target) runtimes.migration(last, target);
    return target;
  }
}

export function restoreLocalRecording(match: MatchDoc, actions: Action[], targetRuntimeId?: string) {
  const recording = storedRecording(match.recording!, match.seed ?? '', actions);
  const events: LoggedEvent[] = [];
  const result = reconstructRecording(recording, runtimes.registry, (step) => events.push(...step.events));
  let { engine, state } = result;
  if (targetRuntimeId && result.runtimeId !== targetRuntimeId && match.status === 'active' && !state.result) {
    const migrationId = runtimes.migration(result.runtimeId, targetRuntimeId);
    state = runtimes.registry.migrate(migrationId, result.runtimeId, targetRuntimeId, state);
    engine = runtimes.registry.runtime(targetRuntimeId).create(recording.scenario, recording.seed).engine;
  }
  return { engine, state, events: [...result.initial.events, ...events], count: actions.length, error: null };
}
