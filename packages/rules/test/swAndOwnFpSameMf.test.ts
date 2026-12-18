import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { sk2CoreModules } from '../src';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * "The same unit or Weapon can never Defensive First Fire or Subsequent First Fire or Final Protective Fire on a moving unit
 * in the same location more times than the number of MF expended in that location during the MPh" (SK1 3.3.1). A squad's
 * SW is a Weapon of its own beside the squad's inherent FP: on one MF the squad may fire its mortar and its own FP, in
 * either order (Q&A [K33] to A8.14: a squad firing "TH/FT/PSK/PF/Gun" may fire that weapon and its inherent FP "on the same
 * one point MF/MP expenditure"). A HS fires one weapon or its own FP (SK1 4.0): its mortar shot is the HS firing.
 *
 * A German 4-6-7 in zK5 holds a 50mm mortar; a Russian squad moves from zI8 into zJ8 (3 hexes) with one MF.
 */
function game(holder: 'ge.467' | 'ge.247') {
  return makeEngine({
    board: 'z',
    scenario: RU_VS_GE,
    extra: sk2CoreModules,
    startPhase: 'MPh',
    // Every roll 6+5: no IFT effect, no cowering; the mortar misses (TH 7) and keeps no ROF (colored 5).
    dice: Array.from({ length: 80 }, (_, i) => (i % 2 ? 5 : 6)),
    pieces: [
      { id: 'g', def: holder, side: 'ge', hex: 'zK5' },
      { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'g' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI8' },
    ],
  });
}

const MTR = { weapon: 'mtr', target: 'zJ8', targetType: 'ATT' } as const;
const OWN = { units: ['g'], sw: [], target: 'zJ8' };
const why = (engine: Engine, s: GameState, a: Record<string, unknown>) =>
  engine.validate(s, { ...a, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);
const offers = (engine: Engine, s: GameState, type: string) => engine.legalActions(s, 'ge').some((a) => a.type === type);

/** The Russian squad's first MF: into zJ8, where the German is asked for Defensive First Fire. */
function enterJ8(engine: Engine, state: GameState): GameState {
  let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
  s = act(engine, s, { type: 'move.step', to: 'zJ8' }).state;
  expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
  return s;
}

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

describe('a squad’s mortar and its own FP on the same MF (SK1 3.3.1; Q&A to A8.14)', () => {
  it('own FP first, then the mortar on that MF; neither again on it; the squad again on the next hex', () => {
    const { engine, state } = game('ge.467');
    let s = enterJ8(engine, state);
    s = act(engine, s, { type: 'defFire', decl: OWN }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(why(engine, s, { type: 'defFire.ordnance', shot: MTR })).toBeNull();
    expect(offers(engine, s, 'defFire.ordnance')).toBe(true);
    s = act(engine, s, { type: 'defFire.ordnance', shot: MTR }).state;
    expect(s.pieces['mtr']!.tags['fire']).toBe('first');
    // Each has fired once on this one MF: nothing more at it, so the mover carries on.
    expect(engine.currentDecision(s)).toMatchObject({ owner: 'ru' });

    // The next MF, into zJ7 (2 hexes): the squad's own FP again, as Subsequent First Fire. Not the mortar: Subsequent First
    // Fire is by "a DEFENDING Infantry unit/(its MG/IFE ...)" (A8.3), not its ordnance.
    s = act(engine, s, { type: 'move.step', to: 'zJ7' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(why(engine, s, { type: 'defFire', decl: { ...OWN, target: 'zJ7' } })).toBeNull();
    expect(why(engine, s, { type: 'defFire.ordnance', shot: { ...MTR, target: 'zJ7' } })).not.toBeNull();
  });

  it('the mortar first, then the squad’s own FP on that MF', () => {
    const { engine, state } = game('ge.467');
    let s = enterJ8(engine, state);
    s = act(engine, s, { type: 'defFire.ordnance', shot: MTR }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(why(engine, s, { type: 'defFire', decl: OWN })).toBeNull();
    expect(engine.legalActions(s, 'ge').some((a) => a.type === 'defFire' && (a as unknown as { decl: typeof OWN }).decl.units.includes('g'))).toBe(true);
    // The mortar itself may not fire again on this MF.
    expect(why(engine, s, { type: 'defFire.ordnance', shot: MTR })).not.toBeNull();
    s = act(engine, s, { type: 'defFire', decl: OWN }).state;
    expect(engine.currentDecision(s)).toMatchObject({ owner: 'ru' });
  });

  it('a HS fires one weapon or its own FP: after its own FP, no mortar shot', () => {
    const { engine, state } = game('ge.247');
    let s = enterJ8(engine, state);
    s = act(engine, s, { type: 'defFire', decl: OWN }).state;
    expect(why(engine, s, { type: 'defFire.ordnance', shot: MTR })).not.toBeNull();
    expect(offers(engine, s, 'defFire.ordnance')).toBe(false);
  });

  it('into the next Player Turn: the markers come off and the squad fires its own FP and the mortar in its PFPh', () => {
    const { engine, state } = game('ge.467');
    let s = enterJ8(engine, state);
    s = act(engine, s, { type: 'defFire', decl: OWN }).state;
    s = act(engine, s, { type: 'defFire.ordnance', shot: MTR }).state;
    s = until(engine, s, (x) => x.attacker === 'ge' && x.phase === 'PFPh');
    expect([s.pieces['g']!.tags['fire'], s.pieces['mtr']!.tags['fire']]).toEqual([undefined, undefined]);
    expect(why(engine, s, { type: 'fire', decl: OWN })).toBeNull();
    s = act(engine, s, { type: 'fire', decl: OWN }).state;
    expect(why(engine, s, { type: 'fire.ordnance', shot: MTR })).toBeNull();
  });
});
