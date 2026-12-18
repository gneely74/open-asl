import { describe, expect, it } from 'vitest';
import type { ScenarioDef } from '../src';
import { act, makeEngine } from './fixtures';

// A card that says "win immediately upon Exiting ≥ N VP" (S14: "The American player wins immediately upon Exiting ≥ 7
// VP off the south edge") ends the game the moment the exits reach N VP: the rest of that Movement Phase, and of the
// Player Turn, is never played. A condition the card does not word so is judged at game end.
const forces = [
  { side: 'am', units: [], setup: { kind: 'area' as const, description: 'test', hexes: [] } },
  { side: 'ge', units: [], setup: { kind: 'area' as const, description: 'test', hexes: [] } },
];
const exitVc = (immediate: boolean): Partial<ScenarioDef> => ({
  forces,
  firstSide: 'am',
  victory: [{ kind: 'exitVp', side: 'am', edge: 'N', hexes: ['yN1'], vp: 4, ...(immediate ? { immediate: true } : {}) }],
});
// Two 7-4-7 (2 VP each) on the north edge, a third still to move, and a German far away.
const pieces = [
  { id: 'a1', def: 'am.747', side: 'am', hex: 'yN1' },
  { id: 'a2', def: 'am.747', side: 'am', hex: 'yN1' },
  { id: 'a3', def: 'am.747', side: 'am', hex: 'yN5' },
  { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yA10' },
];

function exitOne(engine: ReturnType<typeof makeEngine>['engine'], state: ReturnType<typeof makeEngine>['state'], unit: string) {
  let s = act(engine, state, { type: 'move.start', units: [unit], doubleTime: false, assault: false }).state;
  expect(engine.legalActions(s, 'am')).toContainEqual(expect.objectContaining({ type: 'move.exit', unit }));
  s = act(engine, s, { type: 'move.exit', unit }).state;
  // The Germans may be asked about Defensive First Fire; they pass.
  for (let i = 0; i < 5 && !s.result && engine.currentDecision(s)?.owner === 'ge'; i++) s = act(engine, s, { type: 'defPass' }).state;
  return s;
}

describe('"win immediately" ends the game the moment it is met', () => {
  it('an exit VC worded "immediately" ends the game mid-MPh, with the third squad still unmoved', () => {
    const { engine, state } = makeEngine({ scenario: exitVc(true), pieces, startPhase: 'MPh' });
    let s = exitOne(engine, state, 'a1');
    expect(s.result).toBeNull();
    s = exitOne(engine, s, 'a2');
    expect(s.phase).toBe('MPh');
    expect(s.pieces['a3']!.tags['moved']).toBeUndefined();
    expect(s.result).toEqual({ winner: 'am', reason: 'sudden death' });
  });

  it('the same exits under a condition judged at game end keep the game going, into the next Player Turn', () => {
    const { engine, state } = makeEngine({ scenario: exitVc(false), pieces, startPhase: 'MPh' });
    let s = exitOne(engine, exitOne(engine, state, 'a1'), 'a2');
    expect(s.result).toBeNull();
    for (let i = 0; i < 200 && !s.result && s.attacker === 'am'; i++) {
      const d = engine.currentDecision(s)!;
      const a = engine.legalActions(s, d.owner).find((x) => x.type === 'endPhase' || x.type === 'pass' || x.type === 'defPass' || x.type === 'move.end') ?? engine.legalActions(s, d.owner)[0]!;
      s = engine.submit(s, a).state;
    }
    expect(s.attacker).toBe('ge');
    expect(s.result).toBeNull();
  });
});
