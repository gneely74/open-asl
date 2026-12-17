import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { directorIllegal, type FireDeclaration } from '../src';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * A leader who directed a Defensive First Fire may direct later Defensive Fire that Player Turn only "if all the units/SW
 * involved are the same ones he had directed in that previous First Fire attack" (Q&A to A7.53; SK1 1.2.1 lets him
 * "direct ROF and/or Defensive Fire attacks" again). A squad's own FP and the MG it holds are different firers: a leader who
 * directed the MG alone may not then direct the squad's inherent FP, though he may still direct the MG ("lead down").
 *
 * A German 4-6-7 with a MMG and a 9-1 in a stone building in zK5; a Russian squad walks zI4 -> zJ4 (2 hexes away).
 */
function setup() {
  return makeEngine({
    board: 'z',
    terrain: { zK5: { terrain: 'building-stone' } },
    scenario: RU_VS_GE,
    startPhase: 'MPh',
    // The MMG's shot: 6+5 (colored 5 > ROF 2: ROF lost), no effect. Every later roll is high: nothing breaks.
    dice: [6, 5, ...Array(40).fill(6)],
    pieces: [
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI4' },
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'zK5' },
      { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
      { id: 'gL', def: 'ge.L91', side: 'ge', hex: 'zK5' },
    ],
  });
}

const fireCheck = (engine: Engine, s: GameState, decl: FireDeclaration) =>
  engine.validate(s, { type: 'fire', decl, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);

/** Play on (passing, ending) until `done`. */
function until(engine: Engine, s: GameState, done: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 60 && !done(s); i++) {
    const d = engine.currentDecision(s)!;
    const l = engine.legalActions(s, d.owner);
    s = engine.submit(s, l.find((a) => a.type === 'defPass') ?? l.find((a) => a.type === 'move.end') ?? l.find((a) => a.type === 'endPhase') ?? l[0]!).state;
  }
  expect(done(s)).toBe(true);
  return s;
}

describe('leader direction in later Defensive Fire: the same units and weapons only (Q&A to A7.53)', () => {
  it('directed the MMG alone in the MPh, he may not direct the squad’s own FP in the DFPh; he may direct the MMG, and the squad fires undirected', () => {
    const { engine, state } = setup();
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ4' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'zJ4', directors: ['gL'] } }).state;
    expect(s.pieces['gL']!.tags['fire']).toBe('first');
    expect(s.pieces['mmg']!.tags['fire']).toBe('first');
    expect(s.pieces['g']!.tags['fire']).toBeUndefined();

    s = until(engine, s, (x) => x.phase === 'DFPh');
    const env = engine.env(s);
    // The squad's inherent FP is a firer he did not direct.
    expect(directorIllegal(env, 'gL', 'final', ['g'])).toMatch(/already directed/);
    expect(fireCheck(engine, s, { units: ['g'], sw: [], target: 'zJ4', directors: ['gL'] })).toMatch(/already directed/);
    // Undirected, the unmarked squad fires (Final Fire at any range, A8.4).
    expect(fireCheck(engine, s, { units: ['g'], sw: [], target: 'zJ4' })).toBeNull();
    // The MMG he did direct: him directing it again is allowed (at an adjacent target only, the MMG being marked First Fire).
    expect(directorIllegal(env, 'gL', 'final', ['mmg'])).toBeNull();
    // Nor is a directed squad attack offered to the player or the computer.
    const offered = engine.legalActions(s, 'ge').filter((a) => a.type === 'fire') as unknown as { decl: FireDeclaration }[];
    expect(offered.some((a) => a.decl.units.includes('g'))).toBe(true);
    expect(offered.some((a) => a.decl.units.includes('g') && a.decl.directors?.includes('gL'))).toBe(false);

    // The Player Turn over, the record is gone: in his own PFPh he directs the squad and its MMG.
    s = until(engine, s, (x) => x.attacker === 'ge' && x.phase === 'PFPh');
    expect(directorIllegal(engine.env(s), 'gL', 'prep', ['g', 'mmg'])).toBeNull();
    expect(s.pieces['gL']!.tags['fire']).toBeUndefined();
  });

  it('directed the squad and its MMG together, he may later direct either of them ("lead down")', () => {
    const { engine, state } = setup();
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ4' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: ['g'], sw: ['mmg'], target: 'zJ4', directors: ['gL'] } }).state;
    const env = engine.env(s);
    expect(directorIllegal(env, 'gL', 'subsequentFirst', ['g'])).toBeNull();
    expect(directorIllegal(env, 'gL', 'subsequentFirst', ['mmg'])).toBeNull();
    expect(directorIllegal(env, 'gL', 'subsequentFirst', ['g', 'mmg'])).toBeNull();
  });
});
