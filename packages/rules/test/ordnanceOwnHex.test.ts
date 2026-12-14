import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { inCoveredArc, nearestSpine, panzerfaustModule, pfIllegal, simplePfShots, simpleShots, statics } from '../src';
import { sk2CoreModules } from '../src/sk2';
import { sk3CoreModules } from '../src/sk3';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';

/*
 * "A unit may not fire outside its hex when an enemy unit is in its hex" (SK4 3.2.2.1; ASLRB A7.212). That holds for
 * ordnance as for the IFT: a Gun crew, a Mortar or a PF firer sharing its hex with an enemy AFV may shoot at that AFV, but
 * not at a squad a few hexes away. Once the AFV has gone it fires out of the hex again.
 */

const extra = [...sk2CoreModules, ...sk3CoreModules, panzerfaustModule];

/** German PFPh, October 1944 (Panzerfausts): a crew with an AT Gun and a squad with a Mortar in yK5; a Russian squad in yK7, in the Gun's
 * Covered Arc and in PF range. */
function game(tankHex: string | null, ca?: number): { engine: Engine; state: GameState } {
  if (ca === undefined) {
    const probe = game(tankHex, 0);
    const map = statics(probe.engine.env(probe.state)).map;
    const [from, to] = [map.hex('yK5')!.cube, map.hex('yK7')!.cube];
    return game(tankHex, inCoveredArc(from, 0, to) ? 0 : nearestSpine(from, 0, to)!);
  }
  const pieces: PieceSpec[] = [
    { id: 'c', def: 'ge.228c', side: 'ge', hex: 'yK5' },
    { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c', tags: { ca } },
    { id: 'u', def: 'ge.467', side: 'ge', hex: 'yK5' },
    { id: 'm', def: 'ge.MTR', side: 'ge', heldBy: 'u' },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'yK7' },
    ...(tankHex ? [{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: tankHex, tags: { vca: 0, ca: 0 } } as PieceSpec] : []),
  ];
  return makeEngine({
    scenario: {
      ...RU_VS_GE,
      firstSide: 'ge',
      date: '10 October 1944',
      month: 10,
      forces: [
        { id: 'ge', group: 'G', side: 'ge', units: [{ def: 'ge.467', count: 1 }], setup: { kind: 'area', description: '', hexes: [] } },
        { id: 'ru', group: 'R', side: 'ru', units: [{ def: 'ru.T34M43', count: 1 }], setup: { kind: 'area', description: '', hexes: [] } },
      ],
    },
    extra,
    startPhase: 'PFPh',
    dice: Array(60).fill(4),
    pieces,
  });
}

const refusal = (engine: Engine, s: GameState, a: Record<string, unknown>) =>
  engine.validate(s, { ...a, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);
const gunAtSquad = { type: 'fire.ordnance', shot: { weapon: 'gun', target: 'yK7', targetType: 'ITT' } };
const mortarAtSquad = { type: 'fire.ordnance', shot: { weapon: 'm', target: 'yK7', targetType: 'ATT' } };

describe('Ordnance from a hex an enemy unit shares (SK4 3.2.2.1; ASLRB A7.212)', () => {
  it('a Gun and a Mortar may not fire out of a hex holding an enemy AFV, nor are such shots offered', () => {
    const { engine, state } = game('yK5');
    expect(refusal(engine, state, gunAtSquad)).toMatch(/enemy unit is in its hex/);
    expect(refusal(engine, state, mortarAtSquad)).toMatch(/enemy unit is in its hex/);
    const offered = simpleShots(engine.env(state), 'ge', ['yK7'], 'prep');
    expect(offered.filter((s) => s.target === 'yK7')).toEqual([]);
  });

  it('a shot at the AFV in its own hex is not refused for it', () => {
    const { engine, state } = game('yK5');
    // The Gun has no To Hit number at range 0 (a refusal of its own); the rule here does not bar it.
    expect(refusal(engine, state, { type: 'fire.ordnance', shot: { weapon: 'gun', target: 'yK5', targetType: 'VTT' } })).not.toMatch(/enemy unit is in its hex/);
    expect(pfIllegal(engine.env(state), 'ge', { unit: 'u', target: 'yK5', targetType: 'VTT', targetUnit: 't34' }, 'prep')).toBeNull();
  });

  it('a PF may not be fired out of the hex either', () => {
    const { engine, state } = game('yK5');
    const env = engine.env(state);
    expect(pfIllegal(env, 'ge', { unit: 'u', target: 'yK7', targetType: 'VTT', targetUnit: 't34' }, 'prep')).toMatch(/enemy unit is in its hex/);
    expect(simplePfShots(env, 'ge', 'prep', ['yK5', 'yK7']).map((s) => s.target)).not.toContain('yK7');
  });

  it('with the AFV elsewhere the same shots are legal, and the Gun fires and the phase goes on', () => {
    const { engine, state } = game('yN5');
    expect(refusal(engine, state, gunAtSquad)).toBeNull();
    expect(refusal(engine, state, mortarAtSquad)).toBeNull();
    const after = act(engine, state, gunAtSquad).state;
    expect(engine.currentDecision(after)).toBeTruthy();
  });
});
