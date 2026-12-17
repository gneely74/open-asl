import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { sk2CoreModules, type FireDeclaration } from '../src';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * "A squad may fire any one SW at no cost to its own FP. A squad may fire two SW (and a HS fire one SW) but forfeits its own
 * FP for the current and any remaining fire phases in that Player Turn (except for SFF, FPF, and Final Fire vs adjacent
 * units)" (SK1 4.0; ASLRB A7.351 "a squad using two SW/Gun loses its inherent FP until the CCPh"). A mortar's To Hit shot is
 * a SW use like a MG's IFT attack, and a SW fired in the MPh and another in the DFPh are two SW used (Q&A to A7.351 &
 * C13.31).
 *
 * A German 4-6-7 in zK5 holds a MMG and a 50mm mortar; Russian squads in zK8 (3 hexes) and zK6 (adjacent).
 */
function game(startPhase: string, dice: number[], extra: { id: string; def: string; side: string; hex: string }[] = []) {
  return makeEngine({
    board: 'z',
    scenario: RU_VS_GE,
    extra: sk2CoreModules,
    startPhase,
    dice: [...dice, ...Array.from({ length: 60 }, (_, i) => (i % 2 ? 5 : 6))],
    pieces: [
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'zK5' },
      { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
      { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'g' },
      { id: 'far', def: 'ru.447', side: 'ru', hex: 'zK8' },
      ...extra,
    ],
  });
}

const why = (engine: Engine, s: GameState, decl: FireDeclaration) =>
  engine.validate(s, { type: 'fire', decl, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);
const offered = (engine: Engine, s: GameState) => (engine.legalActions(s, 'ge').filter((a) => a.type === 'fire') as unknown as { decl: FireDeclaration }[]).map((a) => a.decl);

/** Play on (passing, ending) until `done`. */
function until(engine: Engine, s: GameState, done: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 80 && !done(s); i++) {
    const d = engine.currentDecision(s)!;
    const l = engine.legalActions(s, d.owner);
    s = engine.submit(s, l.find((a) => a.type === 'defPass') ?? l.find((a) => a.type === 'move.end') ?? l.find((a) => a.type === 'endPhase') ?? l[0]!).state;
  }
  expect(done(s)).toBe(true);
  return s;
}

describe('two SW in a Player Turn forfeit the squad’s own FP (SK1 4.0, ASLRB A7.351)', () => {
  it('in the DFPh: after its mortar fired, the squad may fire its MMG but not with its own FP; then its own FP only at an adjacent hex', () => {
    // Every roll is 6+5: the mortar misses (TH 7) and loses ROF (colored 5 > 3), the MMG loses ROF; no IFT effect, no cowering.
    const { engine, state } = game('MPh', [], [{ id: 'near', def: 'ru.447', side: 'ru', hex: 'zK6' }]);
    let s = until(engine, state, (x) => x.phase === 'DFPh');
    expect(engine.currentDecision(s)!.owner).toBe('ge');
    s = act(engine, s, { type: 'fire.ordnance', shot: { weapon: 'mtr', target: 'zK8', targetType: 'ATT' } }).state;
    expect(s.pieces['mtr']!.tags['fire']).toBe('final');
    // The MMG with the squad's own FP: a second SW, so no own FP (the case reported: MTR, then MMG + inherent at range 3).
    expect(why(engine, s, { units: ['g'], sw: ['mmg'], target: 'zK8' })).toMatch(/two SW/);
    expect(offered(engine, s).some((d) => d.units.includes('g') && d.sw.includes('mmg') && d.target === 'zK8')).toBe(false);
    // At the adjacent hex the exception gives the squad its own FP with the MMG (SK1 4.0, ASLRB A7.353).
    expect(why(engine, s, { units: ['g'], sw: ['mmg'], target: 'zK6' })).toBeNull();
    // The MMG alone is the squad's second SW: allowed, and it forfeits the squad's own FP.
    expect(why(engine, s, { units: [], sw: ['mmg'], target: 'zK8' })).toBeNull();
    s = act(engine, s, { type: 'fire', decl: { units: [], sw: ['mmg'], target: 'zK8' } }).state;
    expect(s.pieces['g']!.tags['ownFpForfeit']).toBe(true);
    expect(why(engine, s, { units: ['g'], sw: [], target: 'zK8' })).toMatch(/forfeited its own FP/);
    expect(offered(engine, s).some((d) => d.units.includes('g') && d.target === 'zK8')).toBe(false);
    // Final Fire vs an adjacent hex is the exception.
    expect(why(engine, s, { units: ['g'], sw: [], target: 'zK6' })).toBeNull();

    // The next Player Turn: no forfeit, no markers; in its PFPh the squad fires its own FP with the MMG.
    s = until(engine, s, (x) => x.attacker === 'ge' && x.phase === 'PFPh');
    expect(s.pieces['g']!.tags['ownFpForfeit']).toBeUndefined();
    expect([s.pieces['mmg']!.tags['fire'], s.pieces['mtr']!.tags['fire']]).toEqual([undefined, undefined]);
    expect(why(engine, s, { units: ['g'], sw: ['mmg'], target: 'zK6' })).toBeNull();
  });

  it('across phases: a MMG First Fired in the MPh, then the mortar in the DFPh is the second SW; the squad’s own FP is forfeit', () => {
    // MMG First Fire: 6+5 (colored 5: ROF lost, marked First Fire), no effect. Mortar: 6+5 misses.
    const { engine, state } = game('MPh', [], [{ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI8' }]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ8' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'zJ8' } }).state;
    expect(s.pieces['mmg']!.tags['fire']).toBe('first');
    expect(s.pieces['g']!.tags['ownFpForfeit']).toBeUndefined();
    s = until(engine, s, (x) => x.phase === 'DFPh');
    // Own FP with the mortar would be two SW and the inherent FP in the Player Turn.
    expect(engine.env(s).query('ordnance.illegal', { shot: { weapon: 'mtr', target: 'zK8', targetType: 'ATT' } as never, mode: 'final' as never, side: 'ge' }, null)).toBeNull();
    s = act(engine, s, { type: 'fire.ordnance', shot: { weapon: 'mtr', target: 'zK8', targetType: 'ATT' } }).state;
    expect(s.pieces['g']!.tags['ownFpForfeit']).toBe(true);
    expect(why(engine, s, { units: ['g'], sw: [], target: 'zK8' })).toMatch(/forfeited its own FP/);
  });

  it('one SW in the MPh leaves the squad its own FP in the DFPh, with no second SW', () => {
    const { engine, state } = game('MPh', [], [{ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI8' }]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ8' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'zJ8' } }).state;
    s = until(engine, s, (x) => x.phase === 'DFPh');
    expect(why(engine, s, { units: ['g'], sw: [], target: 'zK8' })).toBeNull();
    expect(offered(engine, s).some((d) => d.units.includes('g') && d.sw.length === 0)).toBe(true);
  });
});
