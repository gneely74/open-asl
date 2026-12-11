import { describe, expect, it } from 'vitest';
import {
  achieved,
  evaluateVictory,
  observeVictory,
  unbrokenSquadEquivalents,
  type VictoryCondition,
} from '../src';
import { RU_VS_GE, makeEngine, type PieceSpec } from './fixtures';

const RATIO_3_TO_1: VictoryCondition = {
  kind: 'squadEquivalentsRatio',
  side: 'ru',
  ratio: 3,
};

function setupRatio(pieces: PieceSpec[]) {
  const { engine, state } = makeEngine({
    scenario: { ...RU_VS_GE, victory: [RATIO_3_TO_1] },
    pieces,
  });
  return { env: engine.env(state), state };
}

describe('squadEquivalentsRatio victory condition', () => {
  it('holds at the exact required ratio and evaluates the side as winner', () => {
    const { env } = setupRatio([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yA1' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yA2' },
      { id: 'r3', def: 'ru.447', side: 'ru', hex: 'yA3' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yB1' },
    ]);
    expect(unbrokenSquadEquivalents(env, 'ru')).toBe(3);
    expect(unbrokenSquadEquivalents(env, 'ge')).toBe(1);
    expect(achieved(env, RATIO_3_TO_1)).toBe(true);
    expect(evaluateVictory(env)).toBe('ru');

    const [obs] = observeVictory(env);
    expect(obs?.achieved).toBe(true);
    expect(obs?.metrics).toEqual([
      {
        id: 'unbrokenSe',
        scope: 'condition',
        current: 3,
        required: 3,
        comparison: '>=',
        unit: 'se',
      },
    ]);
  });

  it('fails below the required ratio and awards victory to the defending side', () => {
    const { env } = setupRatio([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yA1' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yA2' },
      { id: 'r3', def: 'ru.247', side: 'ru', hex: 'yA3' }, // 0.5 SE -> 2.5 total
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yB1' },
    ]);
    expect(unbrokenSquadEquivalents(env, 'ru')).toBe(2.5);
    expect(unbrokenSquadEquivalents(env, 'ge')).toBe(1);
    expect(achieved(env, RATIO_3_TO_1)).toBe(false);
    expect(evaluateVictory(env)).toBe('ge');
  });

  it('counts half-squads and crews as 0.5 SE and ignores leaders and offboard units', () => {
    const { env } = setupRatio([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yA1' }, // 1.0
      { id: 'r2', def: 'ru.247', side: 'ru', hex: 'yA2' }, // 0.5 -> 1.5 total
      { id: 'rl', def: 'ru.L91', side: 'ru', hex: 'yA1' }, // leader: 0
      { id: 'ro', def: 'ru.447', side: 'ru' }, // offboard: 0
      { id: 'g1', def: 'ge.228c', side: 'ge', hex: 'yB1' }, // crew: 0.5
      { id: 'gl', def: 'ge.L91', side: 'ge', hex: 'yB1' }, // leader: 0
    ]);
    expect(unbrokenSquadEquivalents(env, 'ru')).toBe(1.5);
    expect(unbrokenSquadEquivalents(env, 'ge')).toBe(0.5);
    expect(achieved(env, RATIO_3_TO_1)).toBe(true);
  });

  it('excludes broken squads from both sides', () => {
    const { env } = setupRatio([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yA1' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yA2' },
      { id: 'r3', def: 'ru.447', side: 'ru', hex: 'yA3', tags: { broken: true } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yB1' },
      { id: 'g2', def: 'ge.467', side: 'ge', hex: 'yB2', tags: { broken: true } },
    ]);
    expect(unbrokenSquadEquivalents(env, 'ru')).toBe(2);
    expect(unbrokenSquadEquivalents(env, 'ge')).toBe(1);
    expect(achieved(env, RATIO_3_TO_1)).toBe(false);
  });

  it('holds when enemy has 0 unbroken SE iff the side has > 0 unbroken SE', () => {
    const withOneHs = setupRatio([
      { id: 'r1', def: 'ru.247', side: 'ru', hex: 'yA1' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yB1', tags: { broken: true } },
    ]);
    expect(unbrokenSquadEquivalents(withOneHs.env, 'ru')).toBe(0.5);
    expect(unbrokenSquadEquivalents(withOneHs.env, 'ge')).toBe(0);
    expect(achieved(withOneHs.env, RATIO_3_TO_1)).toBe(true);

    const [obs] = observeVictory(withOneHs.env);
    expect(obs?.achieved).toBe(true);
    expect(obs?.metrics).toEqual([
      {
        id: 'unbrokenSe',
        scope: 'condition',
        current: 0.5,
        required: 0,
        comparison: '>',
        unit: 'se',
      },
    ]);

    const neitherUnbroken = setupRatio([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yA1', tags: { broken: true } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yB1', tags: { broken: true } },
    ]);
    expect(unbrokenSquadEquivalents(neitherUnbroken.env, 'ru')).toBe(0);
    expect(unbrokenSquadEquivalents(neitherUnbroken.env, 'ge')).toBe(0);
    expect(achieved(neitherUnbroken.env, RATIO_3_TO_1)).toBe(false);
    expect(evaluateVictory(neitherUnbroken.env)).toBe('ge');
  });
});
