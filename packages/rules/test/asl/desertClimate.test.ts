import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type FireAttackCtx,
  type HexTerrainSpec,
  type Weather,
} from '../../src';
import {
  DESERT_CLIMATE_EXT,
  aslDesertClimateModule,
  desertClimateState,
  dustLevelOf,
  dustLvDrm,
  heatHazeAndWaterShortage,
  heatHazeLvDrm,
  sunBlindnessDrm,
  vehicularDustHindrance,
  type DesertClimateState,
  type DustPlumeEvent,
} from '../../src/asl/desertClimate';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, RU_VS_GE, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeDesertGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    weather?: Partial<Weather>;
    ssr?: { module: string; params?: Record<string, unknown> }[];
    scenario?: typeof GE_VS_BR;
    board?: string;
  } = {},
) {
  return makeEngine({
    board: opts.board ?? 'u',
    terrain: opts.terrain ?? {
      uP4: { terrain: 'open' },
      uP5: { terrain: 'open' },
      uP8: { terrain: 'open' },
      uQ5: { terrain: 'open' },
      uR5: { terrain: 'open' },
      uS5: { terrain: 'open' },
      uN5: { terrain: 'open' },
    },
    scenario: {
      ...(opts.scenario ?? GE_VS_BR),
      ec: 'dry',
      ...(opts.weather ? { weather: opts.weather } : {}),
      ...(opts.ssr ? { ssr: opts.ssr } : {}),
    },
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
  });
}

function fireDrmAtRange(
  env: ReturnType<ReturnType<typeof makeDesertGame>['engine']['env']>,
  firer: string,
  targetUnit: string,
  targetHex: string,
  dist: number,
  residual = false,
): number {
  const firerPiece = env.state.pieces[firer]!;
  const firerHex = firerPiece.loc.kind === 'hex' ? firerPiece.loc.hex : targetHex;
  const attack: FireAttackCtx = {
    mode: 'prep',
    side: firerPiece.side,
    target: targetHex,
    parts: [
      {
        firer,
        piece: firer,
        kind: 'inherent',
        hex: firerHex,
        range: 20,
        dist,
      },
    ],
    targets: [targetUnit],
    hindrance: 0,
    ...(residual ? { residual: true } : {}),
  };
  return env.query('fire.drm', { attack }, 0);
}

function passDefenderWindows(engine: Engine, s0: GameState, defenderSide: string): GameState {
  let s = s0;
  while (engine.currentDecision(s)?.owner === defenderSide) {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
}

describe('ASLRB F11.71–F11.732: Dust LV Hindrance calculation & fire.drm hook', () => {
  it('computes Light, Moderate, Heavy, and Extremely Heavy Dust LV DRMs (range-based and dr-based) and applies via fire.drm', () => {
    // Pure helper: range-scaled mode (no dr)
    expect(dustLvDrm('none', 10)).toBe(0);
    expect(dustLvDrm('light', 5)).toBe(0);
    expect(dustLvDrm('light', 6)).toBe(1);
    expect(dustLvDrm('light', 12)).toBe(2);

    expect(dustLvDrm('moderate', 2)).toBe(0);
    expect(dustLvDrm('moderate', 3)).toBe(1);
    expect(dustLvDrm('moderate', 6)).toBe(2);

    expect(dustLvDrm('heavy', 0)).toBe(0);
    expect(dustLvDrm('heavy', 1)).toBe(1);
    expect(dustLvDrm('heavy', 3)).toBe(2);
    expect(dustLvDrm('heavy', 6)).toBe(3);

    expect(dustLvDrm('extremelyHeavy', 0)).toBe(1);
    expect(dustLvDrm('extremelyHeavy', 4)).toBe(5);
    expect(dustLvDrm('extremelyHeavy', 6)).toBe(7);

    // Pure helper: explicit subsequent dr mode (F11.71–F11.732)
    expect(dustLvDrm('light', 4, 3)).toBe(1); // floor(3/2)
    expect(dustLvDrm('moderate', 4, 3)).toBe(2); // ceil(3/2)
    expect(dustLvDrm('heavy', 4, 3)).toBe(3); // ceil(4/2) + floor(3/2)
    expect(dustLvDrm('extremelyHeavy', 4, 3)).toBe(6); // 4 + ceil(3/2)

    // fire.drm hook wiring across Dust levels
    const pieces: PieceSpec[] = [
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uR5' },
    ];

    const light = makeDesertGame(pieces, {
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, dustLevel: 'light' } }],
    });
    const lightEnv = light.engine.env(light.state);
    expect(dustLevelOf(lightEnv)).toBe('light');
    expect(fireDrmAtRange(lightEnv, 'g1', 'b1', 'uR5', 6)).toBe(1);
    // Residual FP is exempt from Dust DLV (F11.71 / F11.794)
    expect(fireDrmAtRange(lightEnv, 'g1', 'b1', 'uR5', 6, true)).toBe(0);

    const mod = makeDesertGame(pieces, {
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, dustLevel: 'moderate' } }],
    });
    expect(fireDrmAtRange(mod.engine.env(mod.state), 'g1', 'b1', 'uR5', 6)).toBe(2);

    const heavy = makeDesertGame(pieces, {
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, dustLevel: 'heavy' } }],
    });
    expect(fireDrmAtRange(heavy.engine.env(heavy.state), 'g1', 'b1', 'uR5', 6)).toBe(3);

    const extHeavy = makeDesertGame(pieces, {
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, dustLevel: 'extremelyHeavy' } }],
    });
    expect(fireDrmAtRange(extHeavy.engine.env(extHeavy.state), 'g1', 'b1', 'uR5', 6)).toBe(7);

    // Rain permanently eliminates Dust (F11.77)
    const rain = makeDesertGame(pieces, {
      weather: { sky: 'rain' },
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, dustLevel: 'heavy' } }],
    });
    expect(dustLevelOf(rain.engine.env(rain.state))).toBe('none');
    expect(fireDrmAtRange(rain.engine.env(rain.state), 'g1', 'b1', 'uR5', 6)).toBe(0);
  });
});

describe('ASLRB F11.74: Vehicular Dust creation on movement & phase-end clearing', () => {
  it('places +2 Vehicular Dust plume on vehicle movement (with +1 trailing plume), applies to fire.drm, and clears at phase end', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yM5', tags: { vca: 0, ca: 0 } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yM8' },
    ];
    const { engine, state: s0 } = makeDesertGame(pieces, {
      board: 'y',
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      terrain: {
        yM5: { terrain: 'open' },
        yM4: { terrain: 'open' },
        yM3: { terrain: 'open' },
        yM8: { terrain: 'open' },
      },
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true } }],
    });

    expect(vehicularDustHindrance(engine.env(s0), 'yM4')).toBe(0);

    // Start tank and move from yM5 -> yM4 -> yM3 (along VCA 0)
    let s = act(engine, s0, { type: 'vmove.start', vehicle: 't1' }).state;
    s = passDefenderWindows(engine, s, 'ge');

    const step1 = act(engine, s, { type: 'move.step', to: 'yM4' });
    const plumes1 = step1.events
      .filter((e) => e.type === 'asl.desert.dustPlume')
      .map((e) => e.payload as DustPlumeEvent);
    expect(plumes1).toEqual([{ vehicleId: 't1', hex: 'yM4', hindrance: 2, phase: 'MPh' }]);

    s = passDefenderWindows(engine, step1.state, 'ge');
    expect(vehicularDustHindrance(engine.env(s), 'yM4')).toBe(2);
    // Firing into the Vehicular Dust hex incurs +2 DRM
    expect(fireDrmAtRange(engine.env(s), 'g1', 't1', 'yM4', 4)).toBe(2);

    // Move a second hex: yM3 gets +2, trailing yM4 downgrades to +1
    const step2 = act(engine, s, { type: 'move.step', to: 'yM3' });
    s = passDefenderWindows(engine, step2.state, 'ge');
    expect(vehicularDustHindrance(engine.env(s), 'yM3')).toBe(2);
    expect(vehicularDustHindrance(engine.env(s), 'yM4')).toBe(1);

    // Stop vehicle, end vehicle move, and end MPh -> phase-end clearing removes all Vehicular Dust
    s = act(engine, s, { type: 'vmove.stop' }).state;
    s = passDefenderWindows(engine, s, 'ge');
    s = act(engine, s, { type: 'vmove.end' }).state;
    s = passDefenderWindows(engine, s, 'ge');
    const endPhase = act(engine, s, { type: 'endPhase' });
    expect(endPhase.events.some((e) => e.type === 'asl.desert.dustCleared')).toBe(true);
    expect(vehicularDustHindrance(engine.env(endPhase.state), 'yM3')).toBe(0);
    expect(vehicularDustHindrance(engine.env(endPhase.state), 'yM4')).toBe(0);
    expect(desertClimateState(engine.env(endPhase.state)).vehicularDust).toEqual([]);
  });
});

describe('ASLRB F11.61: Sun Blindness +1 DRM along sun hexgrain vs off-axis', () => {
  it('applies +1 DRM when firing directly toward the sun hexgrain in Early Morning (east) and Late Afternoon (west), and 0 off-axis or overcast', () => {
    const pieces: PieceSpec[] = [
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
      { id: 'bEast', def: 'br.457', side: 'br', hex: 'uR5' },
      { id: 'bSouth', def: 'br.457', side: 'br', hex: 'uP8' },
      { id: 'bWest', def: 'br.457', side: 'br', hex: 'uN5' },
    ];

    // Early Morning: sun in the east
    const morning = makeDesertGame(pieces, {
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, timeOfDay: 'earlyMorning' } }],
    });
    const mEnv = morning.engine.env(morning.state);
    expect(sunBlindnessDrm(mEnv, 'uP5', 'uR5')).toBe(1); // due east -> +1
    expect(sunBlindnessDrm(mEnv, 'uP5', 'uP8')).toBe(0); // due south (off-axis) -> 0
    expect(sunBlindnessDrm(mEnv, 'uP5', 'uN5')).toBe(0); // due west (away from sun) -> 0
    expect(sunBlindnessDrm(mEnv, 'uP5', 'uP5')).toBe(0); // same hex -> 0
    expect(fireDrmAtRange(mEnv, 'g1', 'bEast', 'uR5', 2)).toBe(1);
    expect(fireDrmAtRange(mEnv, 'g1', 'bSouth', 'uP8', 3)).toBe(0);

    // Late Afternoon: sun in the west
    const afternoon = makeDesertGame(pieces, {
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, timeOfDay: 'lateAfternoon' } }],
    });
    const aEnv = afternoon.engine.env(afternoon.state);
    expect(sunBlindnessDrm(aEnv, 'uP5', 'uN5')).toBe(1); // due west -> +1
    expect(sunBlindnessDrm(aEnv, 'uP5', 'uR5')).toBe(0); // due east -> 0
    expect(sunBlindnessDrm(aEnv, 'uP5', 'uP8')).toBe(0); // due south -> 0
    expect(fireDrmAtRange(aEnv, 'g1', 'bWest', 'uN5', 2)).toBe(1);

    // Overcast negates Sun Blindness (F11.61)
    const overcast = makeDesertGame(pieces, {
      weather: { sky: 'overcast' },
      ssr: [{ module: DESERT_CLIMATE_EXT, params: { desert: true, timeOfDay: 'earlyMorning' } }],
    });
    expect(sunBlindnessDrm(overcast.engine.env(overcast.state), 'uP5', 'uR5')).toBe(0);
    expect(fireDrmAtRange(overcast.engine.env(overcast.state), 'g1', 'bEast', 'uR5', 2)).toBe(0);
  });
});

describe('ASLRB F11.5 / F11.62: Heat Haze & Extreme Heat / Water Shortage', () => {
  it('computes Heat Haze +1 LV beyond 6 hexes and Water Shortage CX/morale penalties, and wires Heat Haze into fire.drm', () => {
    const pieces: PieceSpec[] = [
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uR5' },
    ];

    const hot = makeDesertGame(pieces, {
      ssr: [
        {
          module: DESERT_CLIMATE_EXT,
          params: { desert: true, heatHaze: true, extremeHeat: true, waterShortage: true },
        },
      ],
    });
    const env = hot.engine.env(hot.state);
    const summary = heatHazeAndWaterShortage(env);
    expect(summary).toEqual({
      heatHaze: true,
      intenseHeatHaze: false,
      heatHazeLvBeyond6: 1,
      extremeHeat: true,
      waterShortage: true,
      moralePenalty: 1,
      cxPenalty: true,
    });

    expect(heatHazeLvDrm(env, 6)).toBe(0);
    expect(heatHazeLvDrm(env, 7)).toBe(1);
    expect(heatHazeLvDrm(env, 12)).toBe(1);
    expect(heatHazeLvDrm(env, 13)).toBe(2);
    expect(fireDrmAtRange(env, 'g1', 'b1', 'uR5', 6)).toBe(0);
    expect(fireDrmAtRange(env, 'g1', 'b1', 'uR5', 8)).toBe(1);

    // Overcast negates Heat Haze but does not remove Water Shortage
    const overcastHot = makeDesertGame(pieces, {
      weather: { sky: 'overcast' },
      ssr: [
        {
          module: DESERT_CLIMATE_EXT,
          params: { desert: true, heatHaze: true, waterShortage: true },
        },
      ],
    });
    const ocSummary = heatHazeAndWaterShortage(overcastHot.engine.env(overcastHot.state));
    expect(ocSummary.heatHaze).toBe(false);
    expect(ocSummary.heatHazeLvBeyond6).toBe(0);
    expect(ocSummary.waterShortage).toBe(true);
    expect(ocSummary.moralePenalty).toBe(1);
    expect(ocSummary.cxPenalty).toBe(true);
  });
});

describe('ASLRB F11.76 & desert.climate query: Wind-borne Sandstorm and query integration', () => {
  it('suppresses Vehicular Dust during Sandstorm and exposes DesertClimateState via desert.climate query', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yM5', tags: { vca: 0, ca: 0 } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yM8' },
    ];
    const { engine, state: s0 } = makeDesertGame(pieces, {
      board: 'y',
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      terrain: {
        yM5: { terrain: 'open' },
        yM4: { terrain: 'open' },
        yM8: { terrain: 'open' },
      },
      ssr: [
        {
          module: DESERT_CLIMATE_EXT,
          params: { desert: true, dustLevel: 'heavy', sandstorm: true },
        },
      ],
    });

    const queried = engine.env(s0).query('desert.climate', {}, {} as DesertClimateState);
    expect(queried.desert).toBe(true);
    expect(queried.dustLevel).toBe('heavy');
    expect(queried.sandstorm).toBe(true);

    // Moving a vehicle during a Sandstorm (Heavy Winds) does not create Vehicular Dust (F11.74)
    let s = act(engine, s0, { type: 'vmove.start', vehicle: 't1' }).state;
    s = passDefenderWindows(engine, s, 'ge');
    const step = act(engine, s, { type: 'move.step', to: 'yM4' });
    expect(step.events.some((e) => e.type === 'asl.desert.dustPlume')).toBe(false);
    expect(vehicularDustHindrance(engine.env(step.state), 'yM4')).toBe(0);
  });
});

describe('ASLRB F11: Non-desert scenario no-op', () => {
  it('does not apply Dust, Sun Blindness, Heat Haze, Water Shortage, or Vehicular Dust in non-desert scenarios', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yM5', tags: { vca: 0, ca: 0 } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yM8' },
    ];
    const { engine, state: s0 } = makeDesertGame(pieces, {
      board: 'y',
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      terrain: {
        yM5: { terrain: 'open' },
        yM4: { terrain: 'open' },
        yM8: { terrain: 'open' },
      },
      ssr: [],
    });

    const env0 = engine.env(s0);
    expect(desertClimateState(env0).desert).toBe(false);
    expect(dustLevelOf(env0)).toBe('none');
    expect(sunBlindnessDrm(env0, 'yM5', 'yM4')).toBe(0);
    expect(heatHazeAndWaterShortage(env0)).toEqual({
      heatHaze: false,
      intenseHeatHaze: false,
      heatHazeLvBeyond6: 0,
      extremeHeat: false,
      waterShortage: false,
      moralePenalty: 0,
      cxPenalty: false,
    });
    expect(fireDrmAtRange(env0, 'g1', 't1', 'yM5', 10)).toBe(0);

    // Moving a vehicle in a non-desert scenario leaves no Vehicular Dust
    let s = act(engine, s0, { type: 'vmove.start', vehicle: 't1' }).state;
    s = passDefenderWindows(engine, s, 'ge');
    const step = act(engine, s, { type: 'move.step', to: 'yM4' });
    expect(step.events.some((e) => e.type === 'asl.desert.dustPlume')).toBe(false);
    expect(vehicularDustHindrance(engine.env(step.state), 'yM4')).toBe(0);
  });
});
