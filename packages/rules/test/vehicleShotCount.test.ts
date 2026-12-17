import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { sk2CoreModules } from '../src/sk2';
import { sk3CoreModules } from '../src/sk3';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * A defender may fire at a moving unit in one Location as many times as the MF it spends there, at least 2 MF for a
 * second shot (SK1 3.3.1; ASLRB A8.3). A vehicle firing its MA is both the weapon and the firer: its shot counts once.
 */

const extra = [...sk2CoreModules, ...sk3CoreModules];
const validate = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as never);
};

/** A Russian squad in J6 moves; a German Pz IV in L6 watches K6 (woods, 2 MF) and K7 (open ground, 1 MF). Its shot misses (11). */
function moveInto(hex: string) {
  const { engine, state } = makeEngine({
    scenario: RU_VS_GE,
    extra,
    startPhase: 'MPh',
    terrain: { yK6: { terrain: 'woods' } },
    dice: [6, 5, ...Array(60).fill(6)],
    pieces: [
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'yJ6' },
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'yL6', tags: { vca: 3, ca: 3 } },
    ],
  });
  let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
  s = act(engine, s, { type: 'move.step', to: hex }).state;
  expect(engine.currentDecision(s)?.kind).toBe('firstFire');
  return { engine, s };
}

/** The Pz IV's first shot, turning its turret if it must; ROF is lost on the colored 6. */
function firstShot(engine: Engine, s: GameState, hex: string) {
  const base = { weapon: 'pz', target: hex, targetType: 'ITT' };
  const shot = [undefined, 0, 1, 2, 3, 4, 5].map((ca) => (ca === undefined ? base : { ...base, ca })).find((sh) => validate(engine, s, { type: 'defFire.ordnance', shot: sh }) === null);
  expect(shot).toBeDefined();
  return act(engine, s, { type: 'defFire.ordnance', shot }).state;
}

describe('a vehicle MA shot counts once against the moving unit (SK1 3.3.1)', () => {
  it('a unit that spends 2 MF in a building may take a second shot from the same AFV: here its Intensive Fire', () => {
    const { engine, s } = moveInto('yK6');
    const after = firstShot(engine, s, 'yK6');
    expect(engine.currentDecision(after)?.kind).toBe('firstFire');
    expect(validate(engine, after, { type: 'defFire.ordnance', shot: { weapon: 'pz', target: 'yK6', targetType: 'ITT', intensive: true } })).toBeNull();
  });

  it('a unit that spends 1 MF draws only one shot from it (its MGs, separate weapons, may still fire)', () => {
    const { engine, s } = moveInto('yK7');
    const after = firstShot(engine, s, 'yK7');
    expect(validate(engine, after, { type: 'defFire.ordnance', shot: { weapon: 'pz', target: 'yK7', targetType: 'ITT', intensive: true } })).toMatch(/fired on this expenditure|cannot fire again/);
  });
});
