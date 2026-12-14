import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  PTO_TERRAIN_EXT,
  animalPackCanEnter,
  animalPackInfo,
  animalPackPeriodTurns,
  aslPtoTerrainModule,
  hutCollapseCheck,
  isHeavyRainOrMonsoon,
  isPtoTerrainActive,
  panjiAttackCheck,
  ptoTerrainInfo,
  ptoTerrainState,
  ptoTerrainTransform,
  ricePaddyBankTem,
  ricePaddyHullDown,
  swampEntryIllegal,
  tropicalWeatherRoll,
  type PanjiAttackEvent,
  type PtoTerrainState,
} from '../../src/asl/ptoTerrain';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makePtoGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    ssr?: { module: string; params?: Record<string, unknown> }[];
    ptoState?: Partial<PtoTerrainState>;
  } = {},
) {
  const res = makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uK4: { terrain: 'open', features: ['light-jungle'] },
      uK5: { terrain: 'open', features: ['dense-jungle'] },
      uL4: { terrain: 'open', features: ['bamboo'] },
      uL5: { terrain: 'open', features: ['palm-trees'] },
      uM4: { terrain: 'open', features: ['hut'] },
      uM5: { terrain: 'open', features: ['kunai'] },
      uN4: { terrain: 'open', features: ['swamp'] },
      uN5: { terrain: 'open', features: ['rice-paddy:dry'] },
      uO4: { terrain: 'open', features: ['rice-paddy:drained'] },
      uO5: { terrain: 'open', features: ['rice-paddy:irrigated'] },
      uP4: { terrain: 'open', features: ['panji:0,1,2'] },
      uP5: { terrain: 'open' },
    },
    scenario: { ...GE_VS_BR, ...(opts.ssr ? { ssr: opts.ssr } : {}) },
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
  });

  if (opts.ptoState) {
    res.state = {
      ...res.state,
      ext: {
        ...res.state.ext,
        [PTO_TERRAIN_EXT]: opts.ptoState,
      },
    };
  }
  return res;
}

describe('ASLRB G2: Light Jungle & Dense Jungle', () => {
  it('returns accurate descriptors and hex.tem for Light Jungle (G2.1) and Dense Jungle (G2.2)', () => {
    const { engine, state } = makePtoGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    const light = env.query('pto.terrainInfo', { hex: 'uK4' }, null);
    expect(light).not.toBeNull();
    expect(light?.kind).toBe('lightJungle');
    expect(light?.tem).toBe(1);
    expect(light?.mfCost).toBe(2);
    expect(light?.height).toBe(2);
    expect(light?.blocksLos).toBe(true);
    expect(light?.bypassAllowed).toBe(true);
    expect(light?.concealmentTerrain).toBe(true);
    expect(env.query('hex.tem', { hex: 'uK4' }, 0)).toBe(1);

    const dense = ptoTerrainInfo(env, 'uK5');
    expect(dense).not.toBeNull();
    expect(dense?.kind).toBe('denseJungle');
    expect(dense?.tem).toBe(2);
    expect(dense?.mfCost).toBe(2);
    expect(dense?.height).toBe(2);
    expect(dense?.blocksLos).toBe(true);
    expect(dense?.inherent).toBe(true);
    expect(dense?.bypassAllowed).toBe(false);
    expect(dense?.bogCheck).toBe(true);
    expect(dense?.bogDrm).toBe(2);
    expect(dense?.stackingSeLimit).toBe(2);
    expect(env.query('hex.tem', { hex: 'uK5' }, 0)).toBe(2);
  });
});

describe('ASLRB G3–G4: Bamboo & Palm Trees', () => {
  it('models Bamboo (all MF, CX, +1 TEM, -1 HE TEM) and Palm Trees (+1 hindrance, 1 MF, concealment)', () => {
    const { engine, state } = makePtoGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    const bamboo = ptoTerrainInfo(env, 'uL4');
    expect(bamboo).not.toBeNull();
    expect(bamboo?.kind).toBe('bamboo');
    expect(bamboo?.tem).toBe(1);
    expect(bamboo?.heTem).toBe(-1);
    expect(bamboo?.allMf).toBe(true);
    expect(bamboo?.cxOnEntry).toBe(true);
    expect(bamboo?.blocksLos).toBe(true);
    expect(bamboo?.concealmentTerrain).toBe(true);

    const palm = ptoTerrainInfo(env, 'uL5');
    expect(palm).not.toBeNull();
    expect(palm?.kind).toBe('palmTrees');
    expect(palm?.tem).toBe(0);
    expect(palm?.hindrance).toBe(1);
    expect(palm?.mfCost).toBe(1);
    expect(palm?.mpCost).toBe(1);
    expect(palm?.blocksLos).toBe(false);
    expect(palm?.concealmentTerrain).toBe(true);
  });
});

describe('ASLRB G5–G6: Huts (with Collapse) & Kunai', () => {
  it('models Hut TEM/collapse transitions and Kunai hindrance/concealment', () => {
    const { engine, state } = makePtoGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM4' },
    ]);
    const env = engine.env(state);

    const hut = ptoTerrainInfo(env, 'uM4');
    expect(hut?.kind).toBe('hut');
    expect(hut?.tem).toBe(1);
    expect(hut?.hindrance).toBe(1);
    expect(hut?.blocksLos).toBe(false);
    expect(hut?.collapsed).toBe(false);
    expect(env.query('hex.tem', { hex: 'uM4' }, 0)).toBe(1);

    // G5.5 collapse triggers: DC/HE KIA, AFV entry, Blaze — but not Small Arms or VTT
    expect(hutCollapseCheck({ attackKind: 'he', isKia: true })).toEqual({ collapses: true, ptcRequired: true, ptcMorale: 8 });
    expect(hutCollapseCheck({ attackKind: 'afvEntry' })).toEqual({ collapses: true, ptcRequired: true, ptcMorale: 8 });
    expect(hutCollapseCheck({ attackKind: 'afvEntry', isDozer: true })).toEqual({ collapses: true, ptcRequired: false, ptcMorale: 8 });
    expect(hutCollapseCheck({ attackKind: 'smallArms', isKia: true }).collapses).toBe(false);
    expect(hutCollapseCheck({ attackKind: 'he', isKia: true, vehicleTargetType: true }).collapses).toBe(false);

    // Applying asl.pto.hutCollapsed drops Hut TEM to 0
    const collapsedState = engine.applyEvents(state, [{ type: 'asl.pto.hutCollapsed', payload: { hex: 'uM4' } }]);
    const collapsedEnv = engine.env(collapsedState);
    const collapsedHut = ptoTerrainInfo(collapsedEnv, 'uM4');
    expect(collapsedHut?.collapsed).toBe(true);
    expect(collapsedHut?.tem).toBe(0);
    expect(collapsedEnv.query('hex.tem', { hex: 'uM4' }, 0)).toBe(0);

    // G6 Kunai
    const kunai = ptoTerrainInfo(env, 'uM5');
    expect(kunai?.kind).toBe('kunai');
    expect(kunai?.tem).toBe(0);
    expect(kunai?.hindrance).toBe(1);
    expect(kunai?.mfCost).toBe(2);
    expect(kunai?.concealmentTerrain).toBe(true);
    expect(kunai?.blocksLos).toBe(false);
  });
});

describe('ASLRB G7: Swamp', () => {
  it('sets +1 TEM, 4 MF, Bog, 2-level obstacle, and blocks non-amphibious vehicles', () => {
    const { engine, state } = makePtoGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    const swamp = ptoTerrainInfo(env, 'uN4');
    expect(swamp?.kind).toBe('swamp');
    expect(swamp?.tem).toBe(1);
    expect(swamp?.mfCost).toBe(4);
    expect(swamp?.mpCost).toBe(Infinity);
    expect(swamp?.bogCheck).toBe(true);
    expect(swamp?.blocksLos).toBe(true);
    expect(swamp?.height).toBe(2);
    expect(swamp?.impassableToNonAmphibVehicles).toBe(true);

    const illegal = swampEntryIllegal(env, 'uN4', 'v1');
    expect(illegal).not.toBeNull();
    expect(illegal).toMatch(/impassable/i);

    // Non-swamp hex is not blocked by swampEntryIllegal
    expect(swampEntryIllegal(env, 'uP5', 'v1')).toBeNull();
  });
});

describe('ASLRB G8: Rice Paddies (Dry, Drained, Irrigated & Bank TEM / Hull Down)', () => {
  it('computes Dry/Drained/Irrigated paddy costs, Bank +1 TEM, and Hull Down eligibility', () => {
    const { engine, state } = makePtoGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uO5' },
    ]);
    const env = engine.env(state);

    const dry = ptoTerrainInfo(env, 'uN5');
    expect(dry?.kind).toBe('ricePaddyDry');
    expect(dry?.mfCost).toBe(1.5);
    expect(dry?.hindrance).toBe(1);
    expect(dry?.bogCheck).toBe(false);

    const drained = ptoTerrainInfo(env, 'uO4');
    expect(drained?.kind).toBe('ricePaddyDrained');
    expect(drained?.mfCost).toBe(1);
    expect(drained?.mpCost).toBe(1);
    expect(drained?.tem).toBe(0);
    expect(drained?.bogCheck).toBe(false);

    const irrigated = ptoTerrainInfo(env, 'uO5');
    expect(irrigated?.kind).toBe('ricePaddyIrrigated');
    expect(irrigated?.mfCost).toBe(3);
    expect(irrigated?.mpCost).toBe(4);
    expect(irrigated?.tem).toBe(1);
    expect(irrigated?.bogCheck).toBe(true);

    // Bank +1 TEM when IN paddy (Irrigated or Drained), 0 when not IN paddy / on bank / indirect fire
    expect(ricePaddyBankTem(env, 'uO5', true)).toBe(1);
    expect(ricePaddyBankTem(env, 'uO4', true)).toBe(1);
    expect(ricePaddyBankTem(env, 'uO5', false)).toBe(0);
    expect(ricePaddyBankTem(env, 'uO5', true, { indirectFire: true })).toBe(0);
    expect(ricePaddyBankTem(env, 'uO5', true, { onBankCounter: true })).toBe(0);
    expect(ricePaddyBankTem(env, 'uP5', true)).toBe(0);

    // Query wiring & Hull Down
    expect(env.query('pto.ricePaddyBankTem', { hex: 'uO5', inPaddy: true }, 0)).toBe(1);
    expect(ricePaddyHullDown(env, 'uO5', true)).toBe(true);
    expect(ricePaddyHullDown(env, 'uO5', false)).toBe(false);
  });
});

describe('ASLRB G9: Panjis', () => {
  it('triggers 1 FP attack & +1 MF on covered hexside entry, respects bypass/cleared, and records asl.pto.panjiAttack', () => {
    const { engine, state } = makePtoGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    // Covered hexside (0, 1, or 2) triggers 1 FP attack / Panji NMC and +1 MF
    const hit = env.query('pto.panjiAttackCheck', { hex: 'uP4', hexside: 1 }, {
      triggered: false,
      coveredHexside: false,
      fp: 0,
      extraMf: 0,
      panjiMc: false,
    });
    expect(hit.triggered).toBe(true);
    expect(hit.coveredHexside).toBe(true);
    expect(hit.fp).toBe(1);
    expect(hit.extraMf).toBe(1);
    expect(hit.panjiMc).toBe(true);

    // Non-covered hexside (3) does not trigger
    const miss = panjiAttackCheck(env, 'uP4', 3);
    expect(miss.triggered).toBe(false);
    expect(miss.coveredHexside).toBe(false);

    // Bypassed or trench entry exempts from attack
    expect(panjiAttackCheck(env, 'uP4', 1, { bypassed: true }).triggered).toBe(false);
    expect(panjiAttackCheck(env, 'uP4', 1, { trenchOrSubterranean: true }).triggered).toBe(false);

    // Event recording: asl.pto.panjiAttack
    const ev: PanjiAttackEvent = { unit: 'g1', hex: 'uP4', hexside: 1, fp: 1, extraMf: 1, panjiMc: true };
    const afterAttack = engine.applyEvents(state, [{ type: 'asl.pto.panjiAttack', payload: ev }]);
    expect(ptoTerrainState(engine.env(afterAttack)).panjiAttacks).toHaveLength(1);
    expect(ptoTerrainState(engine.env(afterAttack)).panjiAttacks[0]).toEqual(ev);

    // Clearing Panji disables future attacks
    const afterClear = engine.applyEvents(afterAttack, [{ type: 'asl.pto.panjiCleared', payload: { hex: 'uP4' } }]);
    expect(panjiAttackCheck(engine.env(afterClear), 'uP4', 1).triggered).toBe(false);
  });
});

describe('ASLRB G10: Animal Pack', () => {
  it('computes (Un)Packing Period, PTO terrain entry restrictions, and Animal Pack unit state', () => {
    // G10.3 example: 94mm ART Gun with M# 10 (non-MTR) -> 12 - 10 + 1 = 3 Game Turns (6 at Night)
    expect(animalPackPeriodTurns(10, false, false)).toBe(3);
    expect(animalPackPeriodTurns(10, false, true)).toBe(6);
    // Mortar with M# 11 -> 12 - 11 + 0 = 1 Game Turn; M# 12 -> minimum 1 Game Turn
    expect(animalPackPeriodTurns(11, true, false)).toBe(1);
    expect(animalPackPeriodTurns(12, true, false)).toBe(1);

    // PTO terrain movement restrictions for pack animals
    expect(animalPackCanEnter('lightJungle')).toBe(true);
    expect(animalPackCanEnter('denseJungle', false)).toBe(false);
    expect(animalPackCanEnter('denseJungle', true)).toBe(true);
    expect(animalPackCanEnter('bamboo', false)).toBe(false);
    expect(animalPackCanEnter('bamboo', true)).toBe(true);
    expect(animalPackCanEnter('swamp', true)).toBe(false);

    const { engine, state } = makePtoGame(
      [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' }],
      {
        ptoState: {
          animalPacks: {
            g1: { animal: 'mule', loadedGunId: 'gun1', packTi: true, turnsRemaining: 3 },
          },
        },
      },
    );
    const info = animalPackInfo(engine.env(state), 'g1');
    expect(info.isAnimalPack).toBe(true);
    expect(info.animal).toBe('mule');
    expect(info.loadedGunId).toBe('gun1');
    expect(info.packTi).toBe(true);
    expect(info.stackingSe).toBe(1);
  });
});

describe('ASLRB G16 / G.1: Tropical Climate & PTO Terrain Transformation', () => {
  it('transforms base terrain in PTO mode and evaluates G16.2 Tropical Weather / Heavy Rain', () => {
    // Pure transformation helper
    expect(ptoTerrainTransform('woods', true)).toBe('lightJungle');
    expect(ptoTerrainTransform('woods', true, { jungleType: 'dense' })).toBe('denseJungle');
    expect(ptoTerrainTransform('brush', true)).toBe('bamboo');
    expect(ptoTerrainTransform('grain', true)).toBe('kunai');
    expect(ptoTerrainTransform('orchard', true)).toBe('palmTrees');
    expect(ptoTerrainTransform('marsh', true)).toBe('swamp');
    expect(ptoTerrainTransform('woods', false)).toBe('woods');
    expect(ptoTerrainTransform('grain', false)).toBe('grain');

    // Live map transformation when PTO SSR is active
    const { engine, state } = makePtoGame(
      [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' }],
      {
        terrain: {
          uK4: { terrain: 'woods' },
          uK5: { terrain: 'brush' },
          uL4: { terrain: 'grain' },
          uL5: { terrain: 'orchard' },
          uP5: { terrain: 'open' },
        },
        ssr: [{ module: 'pto-terrain' }, { module: 'monsoon' }],
        ptoState: { isPto: true, jungleType: 'light', tropicalWeather: 'heavyRainMud' },
      },
    );
    const env = engine.env(state);
    expect(isPtoTerrainActive(env)).toBe(true);
    expect(ptoTerrainInfo(env, 'uK4')?.kind).toBe('lightJungle');
    expect(ptoTerrainInfo(env, 'uK5')?.kind).toBe('bamboo');
    expect(ptoTerrainInfo(env, 'uL4')?.kind).toBe('kunai');
    expect(ptoTerrainInfo(env, 'uL5')?.kind).toBe('palmTrees');
    expect(ptoTerrainInfo(env, 'uP5')).toBeNull();

    // G16.2 Tropical Weather Chart & Monsoon check
    expect(isHeavyRainOrMonsoon(env)).toBe(true);
    const monsoonRoll = tropicalWeatherRoll(2);
    expect(monsoonRoll.weather).toBe('heavyRainMud');
    expect(monsoonRoll.heavyRain).toBe(true);
    expect(monsoonRoll.mud).toBe(true);
    expect(monsoonRoll.streamsFlooded).toBe(true);

    const clearRoll = tropicalWeatherRoll(9);
    expect(clearRoll.weather).toBe('clear');
    expect(clearRoll.heavyRain).toBe(false);
  });
});
