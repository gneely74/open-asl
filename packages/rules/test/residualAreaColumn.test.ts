import { describe, expect, it } from 'vitest';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, concealmentModule, sk2CoreModules, sk3CoreModules } from '../src';
import { RU_VS_GE, act, fixtureIft, makeEngine } from './fixtures';

/**
 * Residual FP is "half ... of the highest IFT FP column used for that attack" (SK4 3.3.5; ASLRB A8.2). An attack whose
 * every target is concealed is resolved only as Area Fire (SK4 8.3.2; ASLRB A12.13), so its halved column is the
 * highest used: a German 4-6-7 at Point Blank Range (8 FP) on a concealed mover resolves on the 4 column and leaves
 * 2 Residual FP. A known unit among the targets is attacked on the 8 column, which leaves 4.
 */
function firstFire(opts: { fullAsl?: boolean; mixed?: boolean }) {
  const { engine, state } = makeEngine({
    scenario: { ...RU_VS_GE, ssr: [{ module: 'concealment', params: {}, text: 'SK4 8.3' }] },
    extra: [...sk2CoreModules, ...sk3CoreModules, ...(opts.fullAsl ? [...aslCoreModules, ...aslConcealmentModules] : [concealmentModule])],
    startPhase: 'MPh',
    terrain: { yK5: { terrain: 'woods' }, yK6: { terrain: 'woods' } },
    counters: { [CZ_DEF_ID]: CZ_DEF },
    pieces: [
      { id: 'squad', def: 'ru.447', side: 'ru', hex: 'yK5', tags: { concealed: true } },
      ...(opts.mixed ? [{ id: 'leader', def: 'ru.L92', side: 'ru', hex: 'yK5' }] : []),
      { id: 'enemy', def: 'ge.467', side: 'ge', hex: 'yK7' },
    ],
    tables: { ift: fixtureIft },
    dice: [5, 6, ...Array(30).fill(6)],
  });
  let s = act(engine, state, { type: 'move.start', units: opts.mixed ? ['squad', 'leader'] : ['squad'], assault: true }).state;
  s = act(engine, s, { type: 'move.step', to: 'yK6' }).state;
  expect(s.pieces['squad']!.tags['concealed']).toBe(true);
  const r = act(engine, s, { type: 'defFire', decl: { units: ['enemy'], sw: [], target: 'yK6' } });
  const attack = r.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { fp: number; column: number; area?: { column: number } };
  return { attack, residual: r.state.hexMarkers['yK6']?.['residualFp'] };
}

describe('Residual FP from an attack on concealed units (SK4 3.3.5, 8.3.2; ASLRB A8.2, A12.13)', () => {
  it.each([
    { rules: 'Starter Kit', fullAsl: false, mixed: false, residual: 2 },
    { rules: 'Starter Kit', fullAsl: false, mixed: true, residual: 4 },
    { rules: 'full ASL', fullAsl: true, mixed: false, residual: 2 },
    { rules: 'full ASL', fullAsl: true, mixed: true, residual: 4 },
  ])('$rules, a known unit among the targets: $mixed: $residual Residual FP', ({ fullAsl, mixed, residual }) => {
    const t = firstFire({ fullAsl, mixed });
    expect(t.attack).toMatchObject({ fp: 8, column: 8, area: { column: 4 } });
    expect(t.residual).toBe(residual);
  });
});
