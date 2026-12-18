import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { sk2CoreModules, statics } from '../src';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';

/*
 * Subsequent First Fire: a unit already marked First Fire may fire again "provided that the target is not at a range
 * greater than that to the closest enemy unit in LOS" (SK1 3.3.1). A half-squad that fired its LMG in Defensive First
 * Fire has used its one weapon (SK1 4.0): it wears that First Fire, and its own FP now is Subsequent First Fire (Q&A to
 * A7.353 & A8.31), halved and bound by the same limit. Example: a 2-3-8 in P5 fires its LMG at a squad entering O7; an
 * American squad then stands adjacent in O6; another moves into N5, two hexes off. The HS may not fire at N5.
 *
 * Here: a German HS with a LMG in zK5; a Russian squad moves zI8 into zJ8 and on into zJ7; with `adjacent`, another
 * Russian squad stands in zK4, next to the HS.
 */
function game(adjacent: boolean) {
  const pieces: PieceSpec[] = [
    { id: 'h', def: 'ge.247', side: 'ge', hex: 'zK5' },
    { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'h' },
    { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI8' },
    ...(adjacent ? [{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'zK4' } as PieceSpec] : []),
  ];
  return makeEngine({
    board: 'z',
    scenario: RU_VS_GE,
    extra: sk2CoreModules,
    startPhase: 'MPh',
    // Every roll 6+5: no IFT effect, no cowering, the LMG keeps no ROF.
    dice: Array.from({ length: 80 }, (_, i) => (i % 2 ? 5 : 6)),
    pieces,
  });
}

const why = (engine: Engine, s: GameState, a: Record<string, unknown>) =>
  engine.validate(s, { ...a, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);

/** The LMG fires at the squad entering zJ8; the squad then moves on into zJ7. */
function lmgThenNextHex(engine: Engine, state: GameState): GameState {
  let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
  s = act(engine, s, { type: 'move.step', to: 'zJ8' }).state;
  expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
  s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zJ8' } }).state;
  if (engine.currentDecision(s)?.owner === 'ge') s = act(engine, s, { type: 'defPass' }).state;
  return act(engine, s, { type: 'move.step', to: 'zJ7' }).state;
}

describe('a HS that fired its LMG uses Subsequent First Fire with its own FP, bound to the closest enemy (SK1 3.3.1, 4.0)', () => {
  it('may not fire its own FP past an enemy unit adjacent to it: not offered, so the German is not asked and the move goes on', () => {
    const { engine, state } = game(true);
    const s = lmgThenNextHex(engine, state);
    expect(engine.currentDecision(s)).toMatchObject({ owner: 'ru' });
    // The Russian ends his move and the next phases run; nothing of the HS's is left behind.
    const done = act(engine, s, { type: 'move.end' }).state;
    expect(engine.currentDecision(done)?.kind).not.toBe('firstFire');
  });

  it('with no enemy nearer it fires its own FP as Subsequent First Fire, halved', () => {
    const { engine, state } = game(false);
    let s = lmgThenNextHex(engine, state);
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(why(engine, s, { type: 'defFire', decl: { units: ['h'], sw: [], target: 'zJ7' } })).toBeNull();
    const r = act(engine, s, { type: 'defFire', decl: { units: ['h'], sw: [], target: 'zJ7' } });
    const attack = r.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { attack: { mode: string } };
    expect(attack.attack.mode).toBe('subsequentFirst');
    s = r.state;
  });
});

describe('a HS whose weapon is marked Final Fire uses FPF with its own FP, only at an adjacent hex (SK1 3.3.1; ASLRB A8.31)', () => {
  it('its LMG marked Final Fire (fired again as Subsequent First Fire): its own FP may not fire at a hex two away', () => {
    // As after the LMG's Subsequent First Fire earlier in this MPh: the LMG under Final Fire, the HS wearing that use.
    const { engine, state } = makeEngine({
      board: 'z',
      scenario: RU_VS_GE,
      extra: sk2CoreModules,
      startPhase: 'MPh',
      dice: Array.from({ length: 80 }, (_, i) => (i % 2 ? 5 : 6)),
      pieces: [
        { id: 'h', def: 'ge.247', side: 'ge', hex: 'zK5', tags: { firedSwAs: 'final', ownFpForfeit: true, swUsed: 'lmg' } },
        { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'h', tags: { fire: 'final' } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI8' },
      ],
    });
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ8' }).state;
    const env = engine.env(s);
    expect(statics(env).map.distance('zK5', 'zJ8')).toBeGreaterThan(1);
    const decl = { units: ['h'], sw: [], target: 'zJ8' };
    expect(env.query('fire.illegal', { decl, mode: 'fpf', side: 'ge', moving: ['r1'] }, null)).toMatch(/adjacent/);
    // So the German is not asked: nothing of his may fire at the stack there.
    expect(engine.currentDecision(s)).toMatchObject({ owner: 'ru' });
  });
});
