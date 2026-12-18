import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState } from '@asl/engine';
import { inCoveredArc, nearestSpine, panzerfaustModule, sk2CoreModules, statics, type ScenarioDef } from '../src';
import { sk3CoreModules } from '../src/sk3';
import { GE_VS_BR, act, makeEngine } from './fixtures';

/*
 * Ordnance Residual FP (ASLRB A8.25; SK4 3.3.5): a Defensive First Fire ordnance hit leaves Residual FP in the target
 * hex, but "Intensive Fire, AP ammunition and Panzerfausts" leave none, and neither does a miss.
 */

const BR_FIRST = { ...GE_VS_BR, firstSide: 'br' };
const shotOf = (events: GameEvent[]) => events.filter((e) => e.type === 'sk2.ordnance.shot').map((e) => e.payload as { outcome: string; intensive?: boolean; mode?: string });
const passFirstFire = (engine: Engine, s: GameState) => {
  let t = s;
  while (engine.currentDecision(t)?.kind === 'firstFire' && engine.currentDecision(t)?.owner === 'ge') t = act(engine, t, { type: 'defPass' }).state;
  return t;
};

/** A German 75L AT Gun in yR5 First Fires at a British squad moving into yO5 (TH 3+3 hits, colored 3 above ROF 2; IFT 5+6). */
function gunAtMover(dice: number[]) {
  const pieces = (ca: number) => [
    { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yR5' },
    { id: 'g75', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca } },
    { id: 'b1', def: 'br.457', side: 'br', hex: 'yM5' },
  ];
  const probe = makeEngine({ scenario: BR_FIRST, extra: sk2CoreModules, startPhase: 'MPh', pieces: pieces(0) });
  const map = statics(probe.engine.env(probe.state)).map;
  const [gun, to] = [map.hex('yR5')!.cube, map.hex('yO5')!.cube];
  const ca = inCoveredArc(gun, 0, to) ? 0 : nearestSpine(gun, 0, to)!;
  const { engine, state } = makeEngine({ scenario: BR_FIRST, extra: sk2CoreModules, startPhase: 'MPh', dice: [...dice, ...Array(40).fill(6)], pieces: pieces(ca) });
  let s = act(engine, state, { type: 'move.start', units: ['b1'] }).state;
  s = passFirstFire(engine, act(engine, s, { type: 'move.step', to: 'yN5' }).state);
  s = act(engine, s, { type: 'move.step', to: 'yO5' }).state;
  expect(engine.currentDecision(s)?.kind).toBe('firstFire');
  return { engine, s };
}

describe('Ordnance Residual FP: what leaves none (ASLRB A8.25; SK4 3.3.5)', () => {
  it('an HE hit as Defensive First Fire leaves Residual FP in the target hex', () => {
    const { engine, s } = gunAtMover([3, 3, 5, 6]);
    const t = act(engine, s, { type: 'defFire.ordnance', shot: { weapon: 'g75', target: 'yO5', targetType: 'ITT', ammo: 'HE' } });
    expect(shotOf(t.events)[0]).toMatchObject({ outcome: 'hit' });
    expect(t.state.hexMarkers['yO5']?.['residualFp']).toBeGreaterThan(0);
  });

  it('a miss leaves none', () => {
    const { engine, s } = gunAtMover([6, 5]);
    const t = act(engine, s, { type: 'defFire.ordnance', shot: { weapon: 'g75', target: 'yO5', targetType: 'ITT', ammo: 'HE' } });
    expect(shotOf(t.events)[0]).toMatchObject({ outcome: 'miss' });
    expect(t.state.hexMarkers['yO5']?.['residualFp']).toBeUndefined();
  });

  it('an AP hit leaves none', () => {
    const { engine, s } = gunAtMover([3, 3, 5, 6]);
    const t = act(engine, s, { type: 'defFire.ordnance', shot: { weapon: 'g75', target: 'yO5', targetType: 'ITT', ammo: 'AP' } });
    expect(shotOf(t.events)[0]).toMatchObject({ outcome: 'hit' });
    expect(t.state.hexMarkers['yO5']?.['residualFp']).toBeUndefined();
  });

  it('an Intensive Fire HE hit leaves none, though the Gun\'s first HE hit on the same mover left its own', () => {
    const { engine, s } = gunAtMover([3, 3, 5, 6, 3, 3, 5, 6]);
    let t = act(engine, s, { type: 'defFire.ordnance', shot: { weapon: 'g75', target: 'yO5', targetType: 'ITT', ammo: 'HE' } }).state;
    const first = t.hexMarkers['yO5']?.['residualFp'];
    expect(first).toBeGreaterThan(0);
    t = passFirstFire(engine, t);
    t = act(engine, t, { type: 'move.step', to: 'yP5' }).state;
    expect(engine.currentDecision(t)?.kind).toBe('firstFire');
    const r = act(engine, t, { type: 'defFire.ordnance', shot: { weapon: 'g75', target: 'yP5', targetType: 'ITT', ammo: 'HE', intensive: true } });
    expect(shotOf(r.events)[0]).toMatchObject({ outcome: 'hit', intensive: true });
    expect(r.state.hexMarkers['yP5']?.['residualFp']).toBeUndefined();
    expect(r.state.hexMarkers['yO5']?.['residualFp']).toBe(first);
  });

  it('a Panzerfaust hit on Infantry in a building leaves none', () => {
    // The Russian force holds a tank, so the Germans have Panzerfausts (SK4 4.4).
    const scenario: Partial<ScenarioDef> = {
      firstSide: 'ru',
      date: '10 October 1944',
      month: 10,
      sides: [
        { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
      ],
      forces: [
        { id: 'ge', group: 'G', side: 'ge', units: [{ def: 'ge.467', count: 1 }], setup: { kind: 'area', description: '', hexes: [] } },
        { id: 'ru', group: 'R', side: 'ru', units: [{ def: 'ru.447', count: 1 }, { def: 'ru.T34M43', count: 1 }], setup: { kind: 'area', description: '', hexes: [] } },
      ],
    };
    const { engine, state } = makeEngine({
      scenario,
      extra: [...sk2CoreModules, ...sk3CoreModules, panzerfaustModule],
      startPhase: 'MPh',
      terrain: { yK6: { terrain: 'building-stone', buildingId: 'K6' } },
      dice: [1, 2, 3, 5, 6, ...Array(40).fill(6)],
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'yK5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'yK7' },
      ],
    });
    let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'yK6' }).state;
    expect(engine.currentDecision(s)?.kind).toBe('firstFire');
    const r = act(engine, s, { type: 'defFire.pf', pf: { unit: 'g', target: 'yK6', targetType: 'ITT' } });
    expect(shotOf(r.events)[0]).toMatchObject({ outcome: 'hit' });
    expect(r.state.hexMarkers['yK6']?.['residualFp']).toBeUndefined();
  });
});
