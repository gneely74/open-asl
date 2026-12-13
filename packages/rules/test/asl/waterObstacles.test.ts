import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  sideToward,
  statics,
  turnModule,
  type FireAttackCtx,
  type HexTerrainSpec,
} from '../../src';
import {
  SWIMMING_TAG,
  WATER_OBSTACLES_EXT,
  aslWaterObstaclesModule,
  isFordHex,
  isPontoonBridge,
  isRiverHex,
  isSwimming,
  pontoonBridgeCapacity,
  riverCurrent,
  streamDepthAt,
  streamHexTerrainModifiers,
  swimIllegal,
  swimmingFireDrm,
  waterBogRequired,
  waterEntryMf,
  waterState,
  type SwimDriftEvent,
} from '../../src/asl/waterObstacles';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeWaterGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    ssr?: { module: string; params?: Record<string, unknown> }[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uP4: { terrain: 'open' },
      uP5: { terrain: 'stream-dry' },
      uP6: { terrain: 'stream-shallow' },
      uP7: { terrain: 'stream-deep' },
      uP8: { terrain: 'stream-flooded' },
      uQ5: { terrain: 'stream-shallow', features: ['ford'] },
      uQ6: { terrain: 'river' },
      uQ7: { terrain: 'river', features: ['ford'] },
      uQ8: { terrain: 'river', features: ['ford:shallow'] },
      uR5: { terrain: 'river', features: ['bridge:pontoon', 'road:paved'] },
      uR6: { terrain: 'river', features: ['bridge:foot'] },
      uR7: { terrain: 'river', features: ['bridge:pontoon:underwater'] },
      uR8: { terrain: 'river', features: ['bridge:wood', 'road:paved'] },
      uO5: { terrain: 'stream-woods' },
      uO6: { terrain: 'stream-orchard' },
      uO7: { terrain: 'stream-brush' },
      uO8: { terrain: 'stream-bridge', features: ['bridge:stone', 'road:paved'] },
      uM5: { terrain: 'open' },
    },
    scenario: { ...GE_VS_BR, ...(opts.ssr ? { ssr: opts.ssr } : {}) },
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
  });
}

function fireDrmFor(
  env: ReturnType<ReturnType<typeof makeWaterGame>['engine']['env']>,
  firer: string,
  targetUnit: string,
  targetHex: string,
  moving = false,
): number {
  const firerPiece = env.state.pieces[firer]!;
  const firerHex = firerPiece.loc.kind === 'hex' ? firerPiece.loc.hex : targetHex;
  const attack: FireAttackCtx = {
    mode: moving ? 'first' : 'prep',
    side: firerPiece.side,
    target: targetHex,
    parts: [
      {
        firer,
        piece: firer,
        kind: 'inherent',
        hex: firerHex,
        range: 6,
        dist: statics(env).map.distance(firerHex, targetHex),
      },
    ],
    targets: [targetUnit],
    hindrance: 0,
    ...(moving
      ? {
          moving: {
            assault: false,
            viaRoadIntoWoodsRoad: false,
            vehicle: false,
            pinned: false,
            noFfnamFfmo: false,
          },
        }
      : {}),
  };
  return env.query('fire.drm', { attack }, 0) + env.query('fire.unitDrm', { attack, unit: targetUnit }, 0);
}

describe('ASLRB B20.4: Stream depths, entry costs & vehicle bog checks', () => {
  it('computes Dry/Shallow/Deep/Flooded stream entry costs and vehicle bog requirements accurately', () => {
    const { engine, state } = makeWaterGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP4' },
      { id: 'v2', def: 'ge.pzivf2', side: 'ge', hex: 'uP4', tags: { amphibious: true } },
    ]);
    const env = engine.env(state);

    expect(streamDepthAt(env, 'uP4')).toBeNull();
    expect(streamDepthAt(env, 'uP5')).toBe('dry');
    expect(streamDepthAt(env, 'uP6')).toBe('shallow');
    expect(streamDepthAt(env, 'uP7')).toBe('deep');
    expect(streamDepthAt(env, 'uP8')).toBe('flooded');

    // Infantry MF costs across dry / shallow / deep / flooded streams (B20.41–B20.44)
    expect(waterEntryMf(env, 'uP5', 'uP4', false)).toBe(2);
    expect(waterEntryMf(env, 'uP6', 'uP4', false)).toBe(3);
    expect(waterEntryMf(env, 'uP7', 'uP4', false)).toBe(4);
    expect(waterEntryMf(env, 'uP8', 'uP4', false)).toBe(Infinity);

    // Ford in shallow stream reduces effective depth to dry (2 MF, B20.81)
    expect(isFordHex(env, 'uQ5')).toBe(true);
    expect(waterEntryMf(env, 'uQ5', 'uP4', false)).toBe(2);

    // Vehicle MP costs: 4 MP across bank, 2 MP along stream, Infinity for flooded (B20.46)
    expect(waterEntryMf(env, 'uP5', 'uP4', true)).toBe(4);
    expect(waterEntryMf(env, 'uP6', 'uP5', true)).toBe(2);
    expect(waterEntryMf(env, 'uP8', 'uP7', true)).toBe(Infinity);

    // Bog checks: required in shallow/deep stream for non-amphibious vehicle; exempt in dry stream, ford (B20.82), and amphibious
    expect(waterBogRequired(env, 'uP5', 'v1')).toBe(false);
    expect(waterBogRequired(env, 'uP6', 'v1')).toBe(true);
    expect(waterBogRequired(env, 'uP7', 'v1')).toBe(true);
    expect(waterBogRequired(env, 'uP8', 'v1')).toBe(false);
    expect(waterBogRequired(env, 'uQ5', 'v1')).toBe(false);
    expect(waterBogRequired(env, 'uP6', 'v2')).toBe(false);
    expect(waterBogRequired(env, 'uP6', 'g1')).toBe(false);
  });
});

describe('ASLRB B21: Rivers, Fords, Current & Drift', () => {
  it('identifies river/ford hexes, enforces river movement costs, and reads SSR current strength', () => {
    const { engine, state } = makeWaterGame(
      [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }],
      { ssr: [{ module: 'water', params: { current: 'moderate' } }] },
    );
    const env = engine.env(state);

    expect(isRiverHex(env, 'uQ6')).toBe(true);
    expect(isRiverHex(env, 'uP4')).toBe(false);
    expect(isFordHex(env, 'uQ7')).toBe(true);
    expect(isFordHex(env, 'uQ8')).toBe(true);
    expect(isFordHex(env, 'uQ6')).toBe(false);
    expect(riverCurrent(env)).toBe('moderate');

    // Deep river is impassable to vehicles and normal Infantry without swimming SSR
    expect(waterEntryMf(env, 'uQ6', 'uP4', true)).toBe(Infinity);
    expect(waterEntryMf(env, 'uQ6', 'uP4', false)).toBe(Infinity);

    // River ford: 4 MF standard, 3 MF shallow ford for Infantry; impassable to non-amphibious vehicles (B21.41)
    expect(waterEntryMf(env, 'uQ7', 'uP4', false)).toBe(4);
    expect(waterEntryMf(env, 'uQ8', 'uP4', false)).toBe(3);
    expect(waterEntryMf(env, 'uQ7', 'uP4', true)).toBe(Infinity);
  });

  it('drifts swimming units downstream in moderate/heavy river current at end of APh and records asl.water.drift', () => {
    const { engine, state: s0 } = makeWaterGame(
      [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uQ6', tags: { [SWIMMING_TAG]: true } }],
      { startPhase: 'APh', ssr: [{ module: 'water', params: { current: 'heavy' } }] },
    );
    // Set downstream direction from uQ6 toward uQ7 in extension state
    const downDir = sideToward(statics(engine.env(s0)).map, 'uQ6', 'uQ7')!;
    const sWithDir = {
      ...s0,
      ext: {
        ...s0.ext,
        [WATER_OBSTACLES_EXT]: {
          ...waterState(engine.env(s0)),
          current: 'heavy' as const,
          currentDir: downDir,
        },
      },
    };
    const res = act(engine, sWithDir, { type: 'endPhase' });
    const env1 = engine.env(res.state);
    const drifted = res.state.pieces['g1']!;

    expect(drifted.loc).toEqual({ kind: 'hex', hex: 'uQ7' });
    const st = waterState(env1);
    expect(st.drifts).toHaveLength(1);
    const drift: SwimDriftEvent = st.drifts[0]!;
    expect(drift).toEqual({ unit: 'g1', from: 'uQ6', to: 'uQ7', current: 'heavy' });
  });
});

describe('ASLRB B21.4: Swimming declaration, SW dropping & -2 fire DRM', () => {
  it('allows unbroken Infantry adjacent to or in water to declare water.swim, drops possessed SW, and rejects invalid units', () => {
    const { engine, state: s0 } = makeWaterGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP6' }, // adjacent to river uQ6
      { id: 'sw1', def: 'ge.LMG', side: 'ge', heldBy: 'g1' },
      { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uP6', tags: { broken: true } },
      { id: 'g3', def: 'ge.467', side: 'ge', hex: 'uM5' }, // far from water
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP6' },
    ]);
    const env0 = engine.env(s0);

    expect(swimIllegal(env0, 'g1', 'ge')).toBeNull();
    expect(swimIllegal(env0, 'g2', 'ge')).toMatch(/unbroken/i);
    expect(swimIllegal(env0, 'g3', 'ge')).toMatch(/water hex/i);
    expect(swimIllegal(env0, 'v1', 'ge')).toMatch(/not Infantry/i);
    expect(swimIllegal(env0, 'g1', 'br')).toMatch(/Not your phase/i);

    const res = act(engine, s0, { type: 'water.swim', unit: 'g1' });
    const env1 = engine.env(res.state);

    expect(isSwimming(res.state.pieces['g1']!)).toBe(true);
    // B21.42: Possessed SW is dropped in the hex when declaring swimming
    expect(res.state.pieces['sw1']!.loc).toEqual({ kind: 'hex', hex: 'uP6' });
    expect(waterState(env1).swimmers).toContain('g1');
    expect(res.events.some((e) => e.type === 'asl.water.swam')).toBe(true);
    // Already swimming unit cannot declare swimming again
    expect(swimIllegal(env1, 'g1', 'ge')).toMatch(/already swimming/i);
  });

  it('applies -2 fire DRM with no TEM to swimming targets without double-counting FFMO/FFNAM', () => {
    const { engine, state: s0 } = makeWaterGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uQ6' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uP6' },
    ]);

    expect(swimmingFireDrm(engine.env(s0), 'g1')).toBe(0);

    const s1 = act(engine, s0, { type: 'water.swim', unit: 'g1' }).state;
    const env1 = engine.env(s1);

    expect(swimmingFireDrm(env1, 'g1')).toBe(-2);
    // Stationary fire vs swimming unit in river -> -2 DRM
    expect(fireDrmFor(env1, 'b1', 'g1', 'uQ6', false)).toBe(-2);
    // Moving fire vs swimming unit -> still -2 DRM (FFNAM/FFMO suppressed)
    expect(fireDrmFor(env1, 'b1', 'g1', 'uQ6', true)).toBe(-2);
  });
});

describe('ASLRB B6.4 / B21: Pontoon & bridge capacity', () => {
  it('enforces 5/8" pontoon, 1/2" foot bridge, underwater pontoon, and wooden bridge collapse rules', () => {
    const { engine, state } = makeWaterGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }]);
    const env = engine.env(state);

    // 5/8" pontoon bridge: One-Lane vehicular, unlimited weight capacity (B6.41)
    expect(isPontoonBridge(env, 'uR5')).toBe(true);
    const pontoon = pontoonBridgeCapacity(env, 'uR5');
    expect(pontoon.kind).toBe('pontoon');
    expect(pontoon.vehiclesAllowed).toBe(true);
    expect(pontoon.oneLane).toBe(true);
    expect(pontoon.maxWeightTons).toBe(Infinity);
    expect(pontoon.collapseCheckRequired(60)).toBe(false);
    expect(waterEntryMf(env, 'uR5', 'uP4', true)).toBe(1);

    // 1/2" foot bridge: Infantry only, 1 SE stacking limit (B6.44)
    expect(isPontoonBridge(env, 'uR6')).toBe(true);
    const foot = pontoonBridgeCapacity(env, 'uR6');
    expect(foot.kind).toBe('foot');
    expect(foot.vehiclesAllowed).toBe(false);
    expect(foot.stackingSeLimit).toBe(1);
    expect(waterEntryMf(env, 'uR6', 'uP4', false)).toBe(1);
    expect(waterEntryMf(env, 'uR6', 'uP4', true)).toBe(Infinity);

    // Underwater pontoon bridge: double road movement cost (B6.45)
    expect(isPontoonBridge(env, 'uR7')).toBe(true);
    expect(waterEntryMf(env, 'uR7', 'uP4', false)).toBe(2);
    expect(waterEntryMf(env, 'uR7', 'uP4', true)).toBe(2);

    // Wooden bridge: 10-ton collapse threshold with +1 DRM per 5-ton increment (B6.42)
    expect(isPontoonBridge(env, 'uR8')).toBe(false);
    const wood = pontoonBridgeCapacity(env, 'uR8');
    expect(wood.kind).toBe('wood');
    expect(wood.maxWeightTons).toBe(10);
    expect(wood.collapseCheckRequired(10)).toBe(false);
    expect(wood.collapseCheckRequired(15)).toBe(true);
    expect(wood.collapseDrm(15)).toBe(1);
    expect(wood.collapseDrm(22)).toBe(3);
  });
});

describe('ASLRB B33: Stream-hex terrain combinations', () => {
  it('applies B33 modifiers and cumulative non-stream entry MF for stream-woods, stream-brush, stream-orchard, and stream-bridge', () => {
    const { engine, state } = makeWaterGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' }]);
    const env = engine.env(state);

    const woods = streamHexTerrainModifiers(env, 'uO5');
    expect(woods).toEqual({
      isStreamHex: true,
      supplemental: 'woods',
      nonStreamEntryExtraMf: 2,
      crestEntryMf: 3,
      tem: 1,
      airBurstApplies: true,
      risesFromCrestLevel: true,
    });

    const orchard = streamHexTerrainModifiers(env, 'uO6');
    expect(orchard).toEqual({
      isStreamHex: true,
      supplemental: 'orchard',
      nonStreamEntryExtraMf: 1,
      crestEntryMf: 2,
      tem: 0,
      airBurstApplies: false,
      risesFromCrestLevel: true,
    });

    const brush = streamHexTerrainModifiers(env, 'uO7');
    expect(brush.supplemental).toBe('brush');
    expect(brush.nonStreamEntryExtraMf).toBe(2);
    expect(brush.crestEntryMf).toBe(3);

    const bridge = streamHexTerrainModifiers(env, 'uO8');
    expect(bridge.supplemental).toBe('bridge');
    expect(bridge.tem).toBe(1);
    expect(bridge.nonStreamEntryExtraMf).toBe(0);

    // B33.11: Entering shallow stream-woods from non-stream costs 3 + 2 = 5 MF; along stream costs 3 MF
    expect(waterEntryMf(env, 'uO5', 'uP4', false)).toBe(5);
    expect(waterEntryMf(env, 'uO5', 'uP5', false)).toBe(3);
    // Shallow stream-orchard from non-stream costs 3 + 1 = 4 MF
    expect(waterEntryMf(env, 'uO6', 'uP4', false)).toBe(4);
  });
});
