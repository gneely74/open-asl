import { describe, expect, it } from 'vitest';
import { ASL_TESTBED_VICTORY_SCENARIO, fixtureActions, newGame } from '@asl/content';
import type { Action, GameState } from '@asl/engine';
import { buildAar, type AarMeta } from '../src';
import { slow } from '../../../testing/slow';

/*
 * The report's victory rows (ASLRB A26.212, A26.222, A26.23, A20.1): a captured Gun is a Gun row; the end's doubled rows
 * say so; prisoners exited with their Guard have a row each, under the Guard named.
 */

const SC = ASL_TESTBED_VICTORY_SCENARIO;
const SEED = 'fixture-test';
const meta: AarMeta = {
  matchId: 'm1',
  mode: 'hotseat',
  competition: 'friendly',
  players: { ru: { uid: 'u1', nickname: 'A', elo: 1500, eloDelta: 0 }, ge: { uid: 'u2', nickname: 'B', elo: 1500, eloDelta: 0 } },
  result: { winner: null, reason: 'scenario end' },
  playedAt: '2026-11-04T10:00:00Z',
  createdAt: '2026-11-04T10:00:00Z',
  durationMin: 30,
};

/** The fixture's actions, then `more` (each given the decision then current). */
function actions(id: string, more: (s: GameState) => Record<string, unknown>[]): Action[] {
  const { engine, state } = newGame(SC, SEED, { los: 'grid' });
  const out = [...fixtureActions(engine, state, id)];
  let s = state;
  for (const a of out) s = engine.submit(s, a).state;
  for (const m of more(s)) {
    const d = engine.currentDecision(s)!;
    const a = { side: d.owner, decisionId: d.id, ...m } as Action;
    s = engine.submit(s, a).state;
    out.push(a);
  }
  return out;
}

describe('the report\'s victory rows', () => {
  it('prisoners exited with their Guard: an exit row each, the Guard named, flagged prisoner (A26.23)', { timeout: slow(240_000) }, () => {
    const acts = actions('prisoner-exit', (s) => {
      const guard = Object.values(s.pieces).find((p) => p.side === 'ge' && p.defId === 'ge.467' && p.loc.kind === 'hex' && p.loc.hex === 'uA1')!.id;
      return [{ type: 'move.start', units: [guard] }, { type: 'move.exit', unit: guard }];
    });
    const doc = buildAar(SC, SEED, acts, meta, { los: 'grid' });
    const ex = doc.exits ?? [];
    expect(ex.filter((r) => r.prisoner).length).toBe(2);
    expect(ex.filter((r) => r.prisoner).every((r) => r.side === 'ge' && r.vp === 2 && !!r.guard)).toBe(true);
    expect(ex.filter((r) => !r.prisoner).map((r) => r.vp)).toEqual([2]);
  });

  it('the end of the scenario: the captured Gun\'s row is a Gun row, and the end\'s rows are marked doubled (A26.222, A20.1)', { timeout: slow(240_000) }, () => {
    const doc = buildAar(SC, SEED, actions('game-end', () => [{ type: 'endPhase' }]), meta, { los: 'grid' });
    const rows = doc.casualties;
    expect(rows.filter((c) => c.gun).length).toBeGreaterThanOrEqual(2);
    expect(rows.some((c) => c.double === 'end' && c.gun)).toBe(true);
    expect(rows.filter((c) => c.double === 'end' && !c.gun).length).toBeGreaterThan(0);
    // A prisoner still guarded on the map is where its Guard is, as the captured Gun is where its holder is (A20.5).
    const guarded = rows.filter((c) => c.double === 'end' && !c.gun);
    expect(guarded.every((c) => !!c.hex)).toBe(true);
    // Prisoners the SSR sets up as such surrendered in no play.
    const ssr = rows.filter((c) => c.kind === 'captured' && c.phase === 'setup');
    expect(ssr.length).toBeGreaterThan(0);
    expect(ssr.every((c) => c.cause === 'Began the scenario as a prisoner, by SSR')).toBe(true);
    // The chart races Casualty VP: only a CVP goal is drawn (the Russians' 15, the German CVP cap), never the 12 Exit VP.
    expect(doc.race).toMatchObject({ kind: 'cvp', goal: { ru: 15 } });
    expect(doc.race!.goal!['ge']).toBeUndefined();
  });

  it('prisoners exited then the end: their doubled Exit VP rows are dated at the game\'s end, as the Casualties table\'s end rows are (A26.23, A20.1)', { timeout: slow(240_000) }, () => {
    const acts = actions('prisoner-exit', (s) => {
      const guard = Object.values(s.pieces).find((p) => p.side === 'ge' && p.defId === 'ge.467' && p.loc.kind === 'hex' && p.loc.hex === 'uA1')!.id;
      return [{ type: 'move.start', units: [guard] }, { type: 'move.exit', unit: guard }];
    });
    const { engine, state } = newGame(SC, SEED, { los: 'grid' });
    let s = state;
    for (const a of acts) s = engine.submit(s, a).state;
    for (let i = 0; i < 400 && !s.result; i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const pick = ['defPass', 'move.end', 'rout.volBreakDone', 'endPhase'].map((t) => legal.find((a) => a.type === t)).find(Boolean) ?? legal.find((a) => a.type === 'cc.declare' && (a['attacks'] as unknown[]).length === 0) ?? legal[0]!;
      acts.push(pick);
      s = engine.submit(s, pick).state;
    }
    expect(s.result).toBeTruthy();
    const doc = buildAar(SC, SEED, acts, meta, { los: 'grid' });
    const ends = doc.casualties.filter((c) => c.double === 'end');
    const doubled = (doc.exits ?? []).filter((r) => r.double);
    expect(ends.length).toBeGreaterThan(0);
    expect(doubled.length).toBe(2);
    expect(new Set([...ends, ...doubled].map((r) => `${r.turn} ${r.phase}`))).toEqual(new Set([`${s.turn} ${s.phase}`]));
  });
});
