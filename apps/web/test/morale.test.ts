import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_MORALE_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { DISRUPTED_NO_SELF_RALLY, VB_NO_ENEMY } from '@asl/rules';
import { describeEvents } from '../src/game/describe';
import { markerImage } from '../src/game/assets';
import { unitMarkers } from '../src/board/BoardView';
import { slow } from '../../../testing/slow';

/*
 * The Morale rules in the app (ASLRB A10.41, A19.12, A19.13, A10.8, A19.131): the counters the board draws, the log lines,
 * and the engine's reasons the wheel greys its entries with.
 */

function load(id: string) {
  const g = newGame(ASL_TESTBED_MORALE_SCENARIO, 'fixture-test');
  let state = g.state;
  for (const a of fixtureActions(g.engine, g.state, id)) state = g.engine.submit(state, a).state;
  return { engine: g.engine, state };
}
const unit = (s: GameState, side: string, def: string, n = 1) =>
  Object.values(s.pieces)
    .filter((p) => p.side === side && p.defId === def)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
const lines = (engine: Engine, s: GameState, type: string, payload: Record<string, unknown>) => describeEvents(engine.env(s), [{ seq: 1, type, payload }] as never, null).map((x) => x.text);

describe('VASL counters for Disruption and Fanaticism (ASLRB A19.12, A10.8)', () => {
  it('a Disrupted unit wears the Disrupt counter, a Fanatic one the Fanatic counter', () => {
    expect(unitMarkers({ id: 'x', defId: 'ru.426', side: 'ru', loc: { kind: 'hex', hex: 'uP5' }, tags: { broken: true, dm: true, disrupted: true } } as never)).toEqual(['dm', 'Disrupted']);
    expect(unitMarkers({ id: 'y', defId: 'ru.458', side: 'ru', loc: { kind: 'hex', hex: 'uP5' }, tags: { fanatic: true } } as never)).toEqual(['Fanatic']);
    expect(markerImage('Disrupted')).toMatch(/Disrupted/);
    expect(markerImage('Fanatic')).toMatch(/Fanatic/);
  });
});

describe('the greyed wheel entries give the engine\'s reasons', () => {
  it('Voluntary Break: the 4-2-6 out of every Normal Range (A10.41)', () => {
    const { engine, state } = load('vol-break');
    expect(check(engine, state, { type: 'rout.volBreak', unit: unit(state, 'ru', 'ru.426', 1) })).toBe(VB_NO_ENEMY);
    expect(check(engine, state, { type: 'rout.volBreak', unit: unit(state, 'ru', 'ru.447', 3) })).toBeNull();
  }, slow(60_000));

  it('Self-Rally of a Disrupted unit (A19.12)', () => {
    const { engine, state } = load('disrupted');
    const d = Object.values(state.pieces).find((p) => p.side === 'ru' && p.tags['disrupted'] === true)!;
    expect(check(engine, state, { type: 'rally.selfRally', unit: d.id })).toBe(DISRUPTED_NO_SELF_RALLY);
  }, slow(60_000));
});

describe('the log (ASLRB A10.41, A19.12, A19.13, A19.131)', () => {
  it('names the Voluntary Break (and one refused beside Dummies), the Disruption, the surrender, the split and the shortage', () => {
    const { engine, state } = load('vol-break');
    const r = unit(state, 'ru', 'ru.447', 3);
    const g = unit(state, 'ge', 'ge.467', 3);
    expect(lines(engine, state, 'asl.volBreak', { unit: r, by: g, clause: 'range' })).toEqual([expect.stringMatching(/^Russian 4-4-7 breaks voluntarily \(A10\.41\): in the LOS and Normal Range of German 4\S*-6-7; DM, it may rout$/)]);
    expect(lines(engine, state, 'asl.volBreak.refused', { unit: r, side: 'ge', locs: ['uS5'] })).toEqual([expect.stringMatching(/^Russian 4-4-7 may not break voluntarily: the "\?" ADJACENT in S5 held no unit, only Dummies, and a Dummy permits no Voluntary Break \(ASLRB A10\.41, A12\.11\); it stays as it was$/)]);
    expect(lines(engine, state, 'asl.cz.dummyRemoved', { loc: 'uS5', side: 'ge', reason: 'volBreak', n: 2 })).toEqual(['  ? S5: 2 Dummy "?" (a Dummy stack) removed: an enemy unit ADJACENT declared a Voluntary Break on its account, and it held no unit (ASLRB A10.41, A12.11)']);
    expect(lines(engine, state, 'asl.disrupted', { unit: unit(state, 'ru', 'ru.426', 1), failedBy: 3, elr: 1 })).toEqual(['  ↓ Russian 4-2-6 Disrupted (failed by 3, ELR 1; no lower unit to Replace it, A19.12): no Self-Rally, surrenders to an ADJACENT Good Order enemy']);
    expect(lines(engine, state, 'asl.surrender', { side: 'ru', units: [unit(state, 'ru', 'ru.426', 1)], at: 'uS5', why: 'disrupted', receivers: [g] })).toEqual([expect.stringMatching(/^Russian 4-2-6 in S5 surrenders: Disrupted, it surrenders despite any rout path \(A19\.12, A20\.21\)$/)]);
    expect(lines(engine, state, 'asl.elr.split', { unit: unit(state, 'ge', 'ge.838'), second: 'x', from: 'ge.838', to: 'ge.338h', failedBy: 6, elr: 5 })[0]).toMatch(/^ {2}↓ ELR: German 8\S*-3-8 failed by 6 > ELR 5 \(underscored Morale, A1\.23\): two broken 3-3-8 HS \(A19\.13\)$/);
    expect(lines(engine, state, 'asl.ammoShortage', { among: [g], units: [g], results: [{ unit: g, from: 'ge.467', to: 'ge.447' }] })).toEqual([expect.stringMatching(/^ {2}Original 12 under Ammunition Shortage \(A19\.131\): German 4\S*-6-7 Replaced by a 4-4-7$/)]);
  }, slow(60_000));
});
