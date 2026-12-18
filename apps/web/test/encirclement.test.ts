import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_BRITISH_SCENARIO, ASL_TESTBED_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { describeEvents } from '../src/game/describe';
import { markerImage } from '../src/game/assets';
import { slow } from '../../../testing/slow';

/*
 * Encirclement, Cowering and FPF in the app (ASLRB A7.7, A7.72, A7.9, A8.31): the log lines and the counters the board draws.
 */

function load(id: string, sc = ASL_TESTBED_SCENARIO) {
  const g = newGame(sc, 'fixture-test');
  let state = g.state;
  for (const a of fixtureActions(g.engine, g.state, id)) state = g.engine.submit(state, a).state;
  return { engine: g.engine, state };
}
const unit = (s: GameState, side: string, def: string, n = 1) =>
  Object.values(s.pieces)
    .filter((p) => p.side === side && p.defId === def)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;
const submit = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.submit(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};

describe('Encirclement in the log and on the board (ASLRB A7.7, A7.72)', () => {
  it('the sealing attack logs the hexsides and firers; leaving logs its end', () => {
    const { engine, state } = load('encircle-fire');
    const one = submit(engine, state, { type: 'fire', decl: { units: [unit(state, 'ge', 'ge.447', 1)], sw: [], target: 'uP5' } });
    const two = submit(engine, one.state, { type: 'fire', decl: { units: [unit(state, 'ge', 'ge.447', 2)], sw: [], target: 'uP5' } });
    const log = describeEvents(engine.env(two.state), two.events as never, null).map((x) => x.text);
    expect(log).toContainEqual(expect.stringMatching(/^P5 Encircled \(A7\.7\): fire through the P4-P5 hexside \(German 4-4-7\), through the P6-P5 hexside \(German 4-4-7\) — Morale one lower against attacks/));
    const ended = describeEvents(engine.env(two.state), [{ seq: 1, type: 'asl.encircle.ended', payload: { loc: 'uP5', side: 'ru', kind: 'fire', reason: 'the units it affected have left' } }] as never, null).map((x) => x.text);
    expect(ended).toEqual(['P5 no longer Encircled: the units it affected have left']);
    // The fixture passes a RtPh: each side's Voluntary Break step plans the rout of every unit that may break (A10.41).
  }, slow(30_000));

  it('the upper-level Encirclement logs its cause', () => {
    const { engine, state } = load('encircle-upper');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 2)] }).state;
    for (const to of ['uR4', 'uQ4']) {
      s = submit(engine, s, { type: 'move.step', to }).state;
      while (engine.currentDecision(s)?.kind === 'firstFire') s = submit(engine, s, { type: 'defPass' }).state;
    }
    const t = submit(engine, s, { type: 'move.step', to: 'uP3' });
    expect(describeEvents(engine.env(t.state), t.events as never, null).map((x) => x.text)).toContainEqual(expect.stringMatching(/^P3 \(level 1\)|^P3:1|P3.* Encircled \(upper level, A7\.72\)/));
  });

  it('the board has VASL\'s Encircled and Upper Level Encirc counters', () => {
    expect(markerImage('Encircled')).toMatch(/Encircled/);
    expect(markerImage('UpperEncircled')).toMatch(/UpperEncircled/);
  });
});

describe('Cowering in the log (ASLRB A7.9)', () => {
  it('names the Random Selection and the unit marked with its SW', () => {
    const { engine, state } = load('cower-british', ASL_TESTBED_BRITISH_SCENARIO);
    const lines = describeEvents(engine.env(state), [{ seq: 1, type: 'asl.cower.marked', payload: { among: [unit(state, 'br', 'br.447', 1), unit(state, 'br', 'br.436')], units: [unit(state, 'br', 'br.447', 1)], sw: [] } }] as never, null).map((x) => x.text);
    expect(lines).toEqual(['  Cowers (A7.9): Random Selection among British 4-4-7, British 4-3-6 → British 4-4-7 marked']);
  });

  it('after the Random Selection\'s own line (its dr, A.9) the Cowering line names only the unit marked: no second selection', () => {
    const { engine, state } = load('cower-british', ASL_TESTBED_BRITISH_SCENARIO);
    const [a, b] = [unit(state, 'br', 'br.447', 1), unit(state, 'br', 'br.436')];
    const roll = (id: string, v: number) => ({ type: 'dice.rolled', payload: { label: `Cowering: random selection (${id})`, dice: [v] } });
    const evs = [roll(a, 5), roll(b, 2), { type: 'asl.cower.marked', payload: { among: [a, b], units: [a], sw: [] } }];
    const lines = describeEvents(engine.env(state), evs.map((e, i) => ({ seq: i + 1, ...e })) as never, null).map((x) => x.text);
    expect(lines).toEqual(['  Cowering, Random Selection (highest dr): British 4-4-7 5, British 4-3-6 2 → British 4-4-7', '  Cowers (A7.9): British 4-4-7 marked']);
  });
});
