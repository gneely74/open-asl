import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { simpleDeclarations, simpleShots } from '../src';
import { sk2CoreModules } from '../src/sk2';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';

/*
 * "A unit/weapon may purposely attack a friendly unit(s) only if specifically allowed to by the rules governing a
 * particular circumstance (e.g., Prisoners, Melee, OBA, Area Target Type vs enemy units)" (ASLRB A7.4). A Location
 * holding a friendly unit and nothing of the enemy's but a weapon lying there unpossessed is no target: the weapon is
 * not a unit, so every unit the attack would affect is friendly. Example: a broken squad in V6 beside a dropped enemy
 * MMG, its own side's squad in W6 next door.
 */

const extra = [...sk2CoreModules];

/** German PFPh: a squad with a LMG and a squad with a Mortar in yK5; a broken German squad in yK6 with an unpossessed
 * Russian LMG; Russian squads in yK8 (and in yK6 too when `enemyThere`). */
function game(enemyThere = false): { engine: Engine; state: GameState } {
  const pieces: PieceSpec[] = [
    { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yK5' },
    { id: 'g1.lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g1' },
    { id: 'g2', def: 'ge.467', side: 'ge', hex: 'yK5' },
    { id: 'g2.m', def: 'ge.MTR', side: 'ge', heldBy: 'g2' },
    { id: 'gb', def: 'ge.467', side: 'ge', hex: 'yK6', tags: { broken: true } },
    { id: 'r.lmg', def: 'ru.LMG', side: 'ru', hex: 'yK6' },
    { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yK8' },
    ...(enemyThere ? [{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'yK6' } as PieceSpec] : []),
  ];
  return makeEngine({
    scenario: { ...RU_VS_GE, firstSide: 'ge' },
    extra,
    startPhase: 'PFPh',
    dice: Array(60).fill(4),
    pieces,
  });
}

const refusal = (engine: Engine, s: GameState, a: Record<string, unknown>) =>
  engine.validate(s, { ...a, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);
const fireAt = (target: string) => ({ type: 'fire', decl: { units: ['g1'], sw: ['g1.lmg'], target } });
const mortarAt = (target: string) => ({ type: 'fire.ordnance', shot: { weapon: 'g2.m', target, targetType: 'ATT' } });

describe('No fire on a Location holding only friendly units (ASLRB A7.4)', () => {
  it('a squad may not fire at its own broken squad beside an unpossessed enemy weapon, nor is it offered', () => {
    const { engine, state } = game();
    expect(refusal(engine, state, fireAt('yK6'))).toMatch(/friendly units \(ASLRB A7\.4\)/);
    const env = engine.env(state);
    expect(simpleDeclarations(env, 'ge', ['yK6'], 'prep')).toEqual([]);
    expect(simpleDeclarations(env, 'ge', ['yK8'], 'prep').length).toBeGreaterThan(0);
  });

  it('a Mortar may not fire the Area Target Type at it either', () => {
    const { engine, state } = game();
    expect(refusal(engine, state, mortarAt('yK6'))).toMatch(/friendly units \(ASLRB A7\.4\)/);
    expect(simpleShots(engine.env(state), 'ge', ['yK6'], 'prep').filter((s) => s.target === 'yK6')).toEqual([]);
  });

  it('with an enemy unit in the Location too (Melee) the fire is not refused for it, and is resolved', () => {
    const { engine, state } = game(true);
    expect(refusal(engine, state, fireAt('yK6'))).toBeNull();
    const after = act(engine, state, fireAt('yK6') as never);
    expect(after.events.some((e) => e.type === 'sk1.fire.attack')).toBe(true);
  });

  it('a Location with no unit at all stays a matter for the other rules', () => {
    const { engine, state } = game();
    expect(refusal(engine, state, fireAt('yK4') as never) ?? '').not.toMatch(/A7\.4/);
  });
});
