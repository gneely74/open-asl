import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  statics,
  turnModule,
  type FireAttackCtx,
  type HexTerrainSpec,
  type Weather,
} from '../../src';
import {
  SKI_TAG,
  WEATHER_MISC_E_EXT,
  aslWeatherMiscEModule,
  drowningThreshold,
  groundConditionOf,
  interrogateIllegal,
  interrogationDrm,
  isFrigidWater,
  isOvercast,
  onSkis,
  skiMfBonus,
  skiToggleIllegal,
  swimJumpMcDrm,
  weatherEState,
  weatherLvDrm,
  weatherMfExtra,
  type InterrogationEvent,
  type SkiToggleEvent,
} from '../../src/asl/weatherAndMiscE';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeWeatherGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    weather?: Partial<Weather>;
    ssr?: { module: string; params?: Record<string, unknown> }[];
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uP4: { terrain: 'open' },
      uP5: { terrain: 'open' },
      uP6: { terrain: 'building-wood' },
      uP7: { terrain: 'rubble-wooden' },
    },
    scenario: {
      ...GE_VS_BR,
      ec: 'moderate',
      ...(opts.weather ? { weather: opts.weather } : {}),
      ...(opts.ssr ? { ssr: opts.ssr } : {}),
    },
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

function fireDrmAtRange(
  env: ReturnType<ReturnType<typeof makeWeatherGame>['engine']['env']>,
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

describe('ASLRB E3: Weather LV Hindrance DRMs (Mist, Rain, Heavy Rain, Falling Snow)', () => {
  it('computes Mist/Rain/Falling Snow LV DRMs per 6 hexes beyond 6 and Heavy Rain +1 at all ranges', () => {
    const pieces: PieceSpec[] = [
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'b1', def: 'am.666', side: 'br', hex: 'uP5' },
    ];

    // Clear (none)
    const clear = makeWeatherGame(pieces);
    const clearEnv = clear.engine.env(clear.state);
    expect(weatherLvDrm(clearEnv, 6)).toBe(0);
    expect(weatherLvDrm(clearEnv, 12)).toBe(0);
    expect(fireDrmAtRange(clearEnv, 'g1', 'b1', 'uP5', 10)).toBe(0);

    // Mist (E3.32): 0 at <= 6, +1 at 7–12, +2 at 13–18
    const mist = makeWeatherGame(pieces, { weather: { sky: 'mist' } });
    const mistEnv = mist.engine.env(mist.state);
    expect(weatherLvDrm(mistEnv, 1)).toBe(0);
    expect(weatherLvDrm(mistEnv, 6)).toBe(0);
    expect(weatherLvDrm(mistEnv, 7)).toBe(1);
    expect(weatherLvDrm(mistEnv, 12)).toBe(1);
    expect(weatherLvDrm(mistEnv, 13)).toBe(2);
    expect(weatherLvDrm(mistEnv, 18)).toBe(2);
    expect(weatherLvDrm(mistEnv, 19)).toBe(3);

    // Rain (E3.52) and Falling Snow (E3.711) automatically cause Mist
    const rain = makeWeatherGame(pieces, { weather: { sky: 'rain' } });
    const rainEnv = rain.engine.env(rain.state);
    expect(weatherLvDrm(rainEnv, 6)).toBe(0);
    expect(weatherLvDrm(rainEnv, 8)).toBe(1);
    expect(fireDrmAtRange(rainEnv, 'g1', 'b1', 'uP5', 8)).toBe(1);
    // E3.32: Residual FP is exempt from LV Hindrance DRM
    expect(fireDrmAtRange(rainEnv, 'g1', 'b1', 'uP5', 8, true)).toBe(0);

    const snow = makeWeatherGame(pieces, { weather: { sky: 'fallingSnow' } });
    const snowEnv = snow.engine.env(snow.state);
    expect(weatherLvDrm(snowEnv, 6)).toBe(0);
    expect(weatherLvDrm(snowEnv, 13)).toBe(2);

    // Heavy Rain (E3.51): +1 at <= 6 hexes, +2 at 7–12, +3 at 13–18
    const heavyRain = makeWeatherGame(pieces, {
      ssr: [{ module: WEATHER_MISC_E_EXT, params: { precipitation: 'heavyRain' } }],
    });
    const heavyEnv = heavyRain.engine.env(heavyRain.state);
    expect(weatherLvDrm(heavyEnv, 1)).toBe(1);
    expect(weatherLvDrm(heavyEnv, 6)).toBe(1);
    expect(weatherLvDrm(heavyEnv, 7)).toBe(2);
    expect(weatherLvDrm(heavyEnv, 13)).toBe(3);
    expect(fireDrmAtRange(heavyEnv, 'g1', 'b1', 'uP5', 4)).toBe(1);
    expect(fireDrmAtRange(heavyEnv, 'g1', 'b1', 'uP5', 10)).toBe(2);
  });
});

describe('ASLRB E3.6 & E3.72–E3.73: Mud, Ground Snow & Deep Snow MF/MP penalties', () => {
  it('computes off-road and on-road MF/MP penalties for infantry and vehicles across ground conditions', () => {
    const pieces: PieceSpec[] = [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }];

    const normal = makeWeatherGame(pieces);
    const normalEnv = normal.engine.env(normal.state);
    expect(groundConditionOf(normalEnv)).toBe('normal');
    expect(weatherMfExtra(normalEnv, false, false)).toBe(0);
    expect(weatherMfExtra(normalEnv, true, false)).toBe(0);

    // E3.64 Mud: +1/2 MF infantry, +1 MP vehicle off-road; 0 on paved road
    const mud = makeWeatherGame(pieces, { weather: { ground: 'mud' } });
    const mudEnv = mud.engine.env(mud.state);
    expect(groundConditionOf(mudEnv)).toBe('mud');
    expect(weatherMfExtra(mudEnv, false, false)).toBe(0.5);
    expect(weatherMfExtra(mudEnv, true, false)).toBe(1);
    expect(weatherMfExtra(mudEnv, false, true)).toBe(0);
    expect(weatherMfExtra(mudEnv, true, true)).toBe(0);

    // E3.72 Ground Snow: +1/2 MF infantry, +1 MP vehicle off-road; 0 on plowed road
    const groundSnow = makeWeatherGame(pieces, { weather: { ground: 'snow' } });
    const gsEnv = groundSnow.engine.env(groundSnow.state);
    expect(groundConditionOf(gsEnv)).toBe('groundSnow');
    expect(weatherMfExtra(gsEnv, false, false)).toBe(0.5);
    expect(weatherMfExtra(gsEnv, true, false)).toBe(1);
    expect(weatherMfExtra(gsEnv, false, true)).toBe(0);

    // E3.73 Deep Snow: +1 MF infantry, +2 MP vehicle off-road; 0 on plowed road
    const deepSnow = makeWeatherGame(pieces, {
      ssr: [{ module: WEATHER_MISC_E_EXT, params: { groundCondition: 'deepSnow' } }],
    });
    const dsEnv = deepSnow.engine.env(deepSnow.state);
    expect(groundConditionOf(dsEnv)).toBe('deepSnow');
    expect(weatherMfExtra(dsEnv, false, false)).toBe(1);
    expect(weatherMfExtra(dsEnv, true, false)).toBe(2);
    expect(weatherMfExtra(dsEnv, false, true)).toBe(0);
    expect(weatherMfExtra(dsEnv, true, true)).toBe(0);
  });
});

describe('ASLRB E3.5: Overcast flag & weather.eState query', () => {
  it('tracks overcast status directly and implicitly under Rain/Heavy Rain/Falling Snow via weather.eState query', () => {
    const pieces: PieceSpec[] = [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }];

    const clear = makeWeatherGame(pieces);
    const clearEnv = clear.engine.env(clear.state);
    expect(isOvercast(clearEnv)).toBe(false);
    const clearState = clearEnv.query('weather.eState', {}, weatherEState(clearEnv));
    expect(clearState.precipitation).toBe('none');
    expect(clearState.ground).toBe('normal');
    expect(clearState.overcast).toBe(false);

    const overcast = makeWeatherGame(pieces, { weather: { sky: 'overcast' } });
    const ovEnv = overcast.engine.env(overcast.state);
    expect(isOvercast(ovEnv)).toBe(true);
    expect(ovEnv.query('weather.eState', {}, weatherEState(ovEnv)).overcast).toBe(true);

    const rain = makeWeatherGame(pieces, { weather: { sky: 'rain' } });
    expect(isOvercast(rain.engine.env(rain.state))).toBe(true);

    const fallingSnow = makeWeatherGame(pieces, { weather: { sky: 'fallingSnow' } });
    expect(isOvercast(fallingSnow.engine.env(fallingSnow.state))).toBe(true);

    const mistOnly = makeWeatherGame(pieces, { weather: { sky: 'mist' } });
    expect(isOvercast(mistOnly.engine.env(mistOnly.state))).toBe(false);
  });
});

describe('ASLRB E2: Interrogation action, outcomes & refusals', () => {
  it('reveals HIP and concealed enemy units on low Interrogation DR and emits asl.interrogate.result', () => {
    // Dice [1, 2] -> DR 3; squad prisoner (-1) + inexperienced ('x.unarmed' quality 'C', -1) -> Final DR 1 (<= 2: Defenses Compromised)
    const { engine, state } = makeWeatherGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'pr1', def: 'x.unarmed', side: 'br', hex: 'uP4', tags: { prisoner: true } },
        { id: 'con1', def: 'am.666', side: 'br', hex: 'uP5', tags: { concealed: true } },
        { id: 'hip1', def: 'am.666', side: 'br', hex: 'uP6', tags: { hip: true } },
      ],
      { dice: [1, 2] },
    );

    const env0 = engine.env(state);
    expect(interrogateIllegal(env0, 'g1', 'pr1', 'ge')).toBeNull();
    expect(interrogationDrm(env0, state.pieces['g1']!, state.pieces['pr1']!)).toBe(-2);

    const res = act(engine, state, { type: 'interrogate.attempt', side: 'ge', guard: 'g1', prisoner: 'pr1' });
    const ev = res.events.find((e) => e.type === 'asl.interrogate.result')?.payload as InterrogationEvent | undefined;
    expect(ev).toBeDefined();
    expect(ev!.dr).toEqual([1, 2]);
    expect(ev!.drm).toBe(-2);
    expect(ev!.finalDr).toBe(1);
    expect(ev!.outcome).toBe('defensesCompromised');
    expect(ev!.revealed).toContain('hip1');
    expect(ev!.revealed).toContain('con1');

    // HIP unit is placed on board beneath '?'; concealed unit loses '?'
    expect(res.state.pieces['hip1']!.tags['hip']).toBeUndefined();
    expect(res.state.pieces['hip1']!.tags['concealed']).toBe(true);
    expect(res.state.pieces['con1']!.tags['concealed']).toBeUndefined();

    // E2.1: Cannot interrogate the same prisoner again, nor can the same guard interrogate again this turn
    const env1 = engine.env(res.state);
    expect(interrogateIllegal(env1, 'g1', 'pr1', 'ge')).toMatch(/already been interrogated/i);
  });

  it('produces No Effect on Final DR >= 6 and enforces all E2 refusal rules', () => {
    // Dice [5, 6] -> DR 11; Final DR 9 -> 'none'
    const { engine, state } = makeWeatherGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'gBroken', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { broken: true } },
        { id: 'gFar', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'pr1', def: 'x.unarmed', side: 'br', hex: 'uP4', tags: { prisoner: true } },
        { id: 'pr2', def: 'x.unarmedh', side: 'br', hex: 'uP4', tags: { prisoner: true } },
        { id: 'bFree', def: 'am.666', side: 'br', hex: 'uP4' },
      ],
      { dice: [5, 6] },
    );

    const env = engine.env(state);
    // Refusals: broken guard, different hex, non-prisoner target, wrong side
    expect(interrogateIllegal(env, 'gBroken', 'pr1', 'ge')).toMatch(/Good Order/i);
    expect(interrogateIllegal(env, 'gFar', 'pr1', 'ge')).toMatch(/same hex/i);
    expect(interrogateIllegal(env, 'g1', 'bFree', 'ge')).toMatch(/not a Prisoner/i);
    expect(interrogateIllegal(env, 'g1', 'pr1', 'br')).toMatch(/active side/i);

    const res = act(engine, state, { type: 'interrogate.attempt', side: 'ge', guard: 'g1', prisoner: 'pr1' });
    const ev = res.events.find((e) => e.type === 'asl.interrogate.result')?.payload as InterrogationEvent | undefined;
    expect(ev?.outcome).toBe('none');
    expect(ev?.revealed).toEqual([]);

    // Same guard cannot interrogate a second prisoner in the same turn
    const envAfter = engine.env(res.state);
    expect(interrogateIllegal(envAfter, 'g1', 'pr2', 'ge')).toMatch(/already attempted interrogation/i);
  });
});

describe('ASLRB E4: Ski Troops toggle, snow requirement & downhill MF bonus', () => {
  it('requires snow to toggle skis, rejects restricted terrain/pinned units, and emits asl.ski.toggled', () => {
    // Non-snow scenario rejects ski.toggle
    const noSnow = makeWeatherGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }]);
    expect(skiToggleIllegal(noSnow.engine.env(noSnow.state), 'g1', true, 'ge')).toMatch(/Snow/i);

    // Snow scenario allows toggling ON (2 MF) and OFF (0 MF), rejects building/rubble/pinned/berserk
    const { engine, state } = makeWeatherGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'gFin', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { finnish: true } },
        { id: 'gBldg', def: 'ge.467', side: 'ge', hex: 'uP6' },
        { id: 'gPin', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { pinned: true } },
        { id: 'gZerk', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { berserk: true } },
      ],
      { weather: { ground: 'snow' }, startPhase: 'MPh' },
    );

    const env0 = engine.env(state);
    expect(skiToggleIllegal(env0, 'g1', true, 'ge')).toBeNull();
    expect(skiToggleIllegal(env0, 'g1', false, 'ge')).toMatch(/not on skis/i);
    expect(skiToggleIllegal(env0, 'gBldg', true, 'ge')).toMatch(/restricted terrain/i);
    expect(skiToggleIllegal(env0, 'gPin', true, 'ge')).toMatch(/Pinned/i);
    expect(skiToggleIllegal(env0, 'gZerk', true, 'ge')).toMatch(/Berserk/i);

    // Toggle ON for standard German infantry (2 MF)
    const r1 = act(engine, state, { type: 'ski.toggle', side: 'ge', unit: 'g1', on: true });
    expect(onSkis(r1.state.pieces['g1']!)).toBe(true);
    expect(r1.state.pieces['g1']!.tags[SKI_TAG]).toBe(true);
    const evOn = r1.events.find((e) => e.type === 'asl.ski.toggled')?.payload as SkiToggleEvent | undefined;
    expect(evOn).toEqual({ unit: 'g1', side: 'ge', hex: 'uP4', on: true, mfCost: 2 });

    // Toggle ON for Finnish infantry (1 MF per E4.2)
    const rFin = act(engine, r1.state, { type: 'ski.toggle', side: 'ge', unit: 'gFin', on: true });
    const evFin = rFin.events.find((e) => e.type === 'asl.ski.toggled')?.payload as SkiToggleEvent | undefined;
    expect(evFin?.mfCost).toBe(1);

    // Downhill MF bonus (E4.31): +2 MF downhill on skis in snow, 0 flat or off skis
    const envOn = engine.env(rFin.state);
    expect(skiMfBonus(envOn, 'g1', true)).toBe(2);
    expect(skiMfBonus(envOn, 'g1', false)).toBe(0);
    expect(skiMfBonus(envOn, 'gPin', true)).toBe(0);

    // Toggle OFF (0 MF)
    const rOff = act(engine, rFin.state, { type: 'ski.toggle', side: 'ge', unit: 'g1', on: false });
    expect(onSkis(rOff.state.pieces['g1']!)).toBe(false);
    const evOff = rOff.events.find((e) => e.type === 'asl.ski.toggled')?.payload as SkiToggleEvent | undefined;
    expect(evOff).toEqual({ unit: 'g1', side: 'ge', hex: 'uP4', on: false, mfCost: 0 });
    expect(skiMfBonus(engine.env(rOff.state), 'g1', true)).toBe(0);
  });
});

describe('ASLRB E6: Swimming drowning thresholds, jump MC DRM & frigid water', () => {
  it('computes E6.21 drowning thresholds, E6.1 jump MC DRM, and E3.713/E6.1 frigid water checks', () => {
    expect(drowningThreshold('none')).toBe(Infinity);
    expect(drowningThreshold('slow')).toBe(12);
    expect(drowningThreshold('moderate')).toBe(11);
    expect(drowningThreshold('heavy')).toBe(10);

    expect(swimJumpMcDrm(0)).toBe(0);
    expect(swimJumpMcDrm(2)).toBe(2);
    expect(swimJumpMcDrm(-1)).toBe(0);

    const normal = makeWeatherGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }]);
    expect(isFrigidWater(normal.engine.env(normal.state))).toBe(false);

    const snow = makeWeatherGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }], {
      weather: { ground: 'snow' },
    });
    expect(isFrigidWater(snow.engine.env(snow.state))).toBe(true);
  });
});
