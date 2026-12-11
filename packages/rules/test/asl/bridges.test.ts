import { describe, expect, it } from 'vitest';
import type { Action, RuleModule } from '@asl/engine';
import {
  adjacentLocs,
  aslCoreModules,
  locationsOf,
  locOf,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  BRIDGE_EXT,
  bridgeKind,
  bridgeLoc,
  destroyBridge,
  hasBridge,
  isBridgeDestroyed,
  isBridgeLoc,
  isWaterObstacle,
  waterEntryIllegal,
} from '../../src/asl/bridges';
import { buildAttack, ffmoApplies } from '../../src/sk1/fire';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_BRIDGES: RuleModule[] = [...SK, ...aslCoreModules];

const destroyTestModule: RuleModule = {
  id: 'test.bridge-destroy',
  install(r) {
    r.action<Action & { hex: string }>({
      type: 'test.destroyBridge',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        destroyBridge(ctx, a.hex);
      },
    });
  },
};

/*
 * Board u test layout:
 * - uP4: road bank (open, road:paved)
 * - uP5: water hex with stone bridge (water, bridge:stone, road:paved, elevation 1)
 * - uP6: road bank (open, road:paved)
 * - uQ5: plain water obstacle (water, no bridge, no ford)
 * - uO5: water hex with wooden bridge (water, bridge:wood, road:paved)
 * - uN5: water hex with ford (water, ford)
 * - uN6: water hex with shallow ford (water, ford:shallow)
 * - uM5: open ground bank adjacent to uN5
 */
const GROUND: Record<string, HexTerrainSpec> = {
  uP4: { terrain: 'open', features: ['road:paved'] },
  uP5: { terrain: 'water', elevation: 1, features: ['bridge:stone', 'road:paved'] },
  uP6: { terrain: 'open', features: ['road:paved'] },
  uQ5: { terrain: 'water' },
  uO5: { terrain: 'water', features: ['bridge:wood', 'road:paved'] },
  uO4: { terrain: 'open', features: ['road:paved'] },
  uO6: { terrain: 'open', features: ['road:paved'] },
  uN5: { terrain: 'water', features: ['ford'] },
  uN6: { terrain: 'water', features: ['ford:shallow'] },
  uM5: { terrain: 'open' },
};

const ROADS: [string, string][] = [
  ['uP4', 'uP5'],
  ['uP5', 'uP6'],
  ['uO4', 'uO5'],
  ['uO5', 'uO6'],
];

function makeBridgeGame(
  pieces: PieceSpec[],
  opts: {
    startPhase?: string;
    terrain?: Record<string, HexTerrainSpec>;
    roadHexsides?: [string, string][];
    ssr?: { module: string; params?: Record<string, unknown> }[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: { ...GROUND, ...opts.terrain },
    roadHexsides: opts.roadHexsides ?? ROADS,
    scenario: { ...GE_VS_BR, ...(opts.ssr ? { ssr: opts.ssr } : {}) },
    modules: ASL_BRIDGES,
    extra: [destroyTestModule],
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
  });
}

describe('ASLRB B6: Bridge Locations, Elevation, TEM & FFMO', () => {
  it('exposes <hex>:bridge in hex.locations at road elevation, with +1 TEM (no FFMO) for stone and 0 TEM (FFMO) for wood', () => {
    const { engine, state } = makeBridgeGame([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'b', def: 'br.457', side: 'br', hex: 'uP6' },
    ]);
    const env = engine.env(state);

    // Bridge identification helpers
    expect(bridgeLoc('uP5')).toBe('uP5:bridge');
    expect(isBridgeLoc('uP5:bridge')).toBe(true);
    expect(isBridgeLoc('uP5')).toBe(false);
    expect(hasBridge(env, 'uP5')).toBe(true);
    expect(bridgeKind(env, 'uP5')).toBe('stone');
    expect(bridgeKind(env, 'uO5')).toBe('wood');
    expect(bridgeKind(env, 'uQ5')).toBeNull();
    expect(isBridgeDestroyed(env, 'uP5')).toBe(false);

    // hex.locations & loc.height
    expect(locationsOf(env, 'uP5')).toContain('uP5:bridge');
    expect(locationsOf(env, 'uO5')).toContain('uO5:bridge');
    expect(locationsOf(env, 'uQ5')).not.toContain('uQ5:bridge');
    expect(env.query('loc.height', { loc: 'uP5:bridge' }, 0)).toBe(1);

    // Adjacency: bridge connects to road neighbors, NOT beneath-bridge ground hex
    const bridgeAdj = adjacentLocs(env, 'uP5:bridge');
    expect(bridgeAdj).toContain('uP4');
    expect(bridgeAdj).toContain('uP6');
    expect(bridgeAdj).not.toContain('uP5');
    expect(adjacentLocs(env, 'uP4')).toContain('uP5:bridge');

    // LOS blocked between bridge and beneath-bridge (B6.2)
    const verticalLos = env.query('los.trace', { from: 'uP5:bridge', to: 'uP5' }, { clear: true, hindrance: 0, parts: [] });
    expect(verticalLos.clear).toBe(false);

    // TEM & Open Ground (FFMO)
    expect(env.query('hex.tem', { hex: 'uP5:bridge' }, 0)).toBe(1);
    expect(env.query('hex.openGround', { hex: 'uP5:bridge' }, true)).toBe(false);
    expect(env.query('hex.tem', { hex: 'uO5:bridge' }, 0)).toBe(0);
    expect(env.query('hex.openGround', { hex: 'uO5:bridge' }, false)).toBe(true);

    // Verify FFMO applies on wood bridge but NOT on stone bridge
    const moving = { assault: false, viaRoadIntoWoodsRoad: false, vehicle: false, pinned: false, noFfnamFfmo: false };
    const stoneAttack = buildAttack(env, { units: ['b'], sw: [], target: 'uP5:bridge' }, 'first', 'br', ['g'], moving);
    const woodAttack = buildAttack(env, { units: ['b'], sw: [], target: 'uO5:bridge' }, 'first', 'br', ['g'], moving);
    expect(ffmoApplies(env, stoneAttack)).toBe(false);
    expect(ffmoApplies(env, woodAttack)).toBe(true);
  });
});

describe('ASLRB B21 & B6.4: Water Obstacles & Bridge Crossing', () => {
  it('blocks normal Infantry and vehicle entry into Water Obstacles, while allowing crossing via intact :bridge', () => {
    const { engine, state: s0 } = makeBridgeGame([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'v', def: 'ge.pzivf2', side: 'ge', hex: 'uP4', tags: { vca: 2 } },
    ]);
    const env0 = engine.env(s0);

    expect(isWaterObstacle(env0, 'uQ5')).toBe(true);
    expect(isWaterObstacle(env0, 'uP5')).toBe(true);
    expect(isWaterObstacle(env0, 'uP4')).toBe(false);

    // Direct helper checks
    expect(waterEntryIllegal(env0, 'uQ5', { vehicle: false })).toBeTruthy();
    expect(waterEntryIllegal(env0, 'uQ5', { vehicle: true })).toBeTruthy();
    expect(waterEntryIllegal(env0, 'uP5', { vehicle: false })).toBeTruthy();
    expect(waterEntryIllegal(env0, 'uP5:bridge', { vehicle: false })).toBeNull();
    expect(waterEntryIllegal(env0, 'uP5:bridge', { vehicle: true })).toBeNull();

    // Infantry: start move in uP4, blocked from entering water uP5 ground, allowed onto uP5:bridge (1 MF), then uP6
    let s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    const legalFromP4 = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step');
    expect(legalFromP4.some((a) => a.to === 'uP5')).toBe(false);
    expect(legalFromP4.some((a) => a.to === 'uP5:bridge')).toBe(true);

    // Step onto stone bridge (costs 1 MF road rate)
    s = act(engine, s, { type: 'move.step', to: 'uP5:bridge' }).state;
    expect(locOf(s, s.pieces['g']!)).toBe('uP5:bridge');

    // Direct movement from bridge to beneath-bridge (uP5) is barred (B6.33)
    const legalFromBridge = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step');
    expect(legalFromBridge.some((a) => a.to === 'uP5')).toBe(false);
    expect(legalFromBridge.some((a) => a.to === 'uP6')).toBe(true);

    // Finish crossing to uP6
    s = act(engine, s, { type: 'move.step', to: 'uP6' }).state;
    expect(locOf(s, s.pieces['g']!)).toBe('uP6');
    s = act(engine, s, { type: 'move.end' }).state;

    // Vehicle: blocked from entering plain water hex uQ5
    const { engine: vEng, state: vs0 } = makeBridgeGame([
      { id: 'v', def: 'ge.pzivf2', side: 'ge', hex: 'uP4', tags: { vca: 2 } },
    ]);
    let vs = act(vEng, vs0, { type: 'vmove.begin', vehicle: 'v' }).state;
    vs = act(vEng, vs, { type: 'vmove.start', vehicle: 'v' }).state;
    const vSteps = vEng.legalActions(vs, 'ge').filter((a) => a.type === 'move.step');
    expect(vSteps.some((a) => a.to === 'uQ5')).toBe(false);
    // Vehicle CAN cross uP5 via intact bridge road hexside
    expect(vSteps.some((a) => a.to === 'uP5')).toBe(true);
  });
});

describe('ASLRB B6.331: Bridge Destruction', () => {
  it('eliminates units on :bridge, records destruction in state.ext[BRIDGE_EXT], and blocks further crossing', () => {
    const { engine, state: s0 } = makeBridgeGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uP4' },
    ]);

    // Move g1 onto the bridge
    let s = act(engine, s0, { type: 'move.start', units: ['g1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uP5:bridge' }).state;
    s = act(engine, s, { type: 'move.end' }).state;
    expect(locOf(s, s.pieces['g1']!)).toBe('uP5:bridge');

    // Destroy the bridge at uP5
    s = act(engine, s, { type: 'test.destroyBridge', hex: 'uP5' }).state;
    const env = engine.env(s);

    expect(isBridgeDestroyed(env, 'uP5')).toBe(true);
    expect(hasBridge(env, 'uP5')).toBe(false);
    expect((s.ext[BRIDGE_EXT] as { destroyed: string[] }).destroyed).toContain('uP5');
    expect(s.pieces['g1']!.loc.kind).toBe('eliminated');
    expect(locationsOf(env, 'uP5')).not.toContain('uP5:bridge');
    expect(waterEntryIllegal(env, 'uP5:bridge', { vehicle: false })).toBeTruthy();

    // g2 can no longer cross uP5:bridge
    s = act(engine, s, { type: 'move.start', units: ['g2'] }).state;
    const legal = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step');
    expect(legal.some((a) => a.to === 'uP5:bridge')).toBe(false);
    expect(legal.some((a) => a.to === 'uP5')).toBe(false);
  });
});

describe('ASLRB B20.9 & B21.41: Fords & Hazardous Movement', () => {
  it('allows Infantry to enter a ford (4 MF normal, 3 MF shallow) with +0 TEM and -2 Hazardous Movement DRM, while blocking vehicles', () => {
    const { engine, state: s0 } = makeBridgeGame([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uM5' },
      { id: 'b', def: 'br.457', side: 'br', hex: 'uO5' },
    ]);
    const env0 = engine.env(s0);

    // Ford entry legality & MF cost
    expect(waterEntryIllegal(env0, 'uN5', { vehicle: false, phase: 'MPh' })).toBeNull();
    expect(waterEntryIllegal(env0, 'uN5', { vehicle: true, phase: 'MPh' })).toBeTruthy();
    expect(waterEntryIllegal(env0, 'uN5', { vehicle: false, phase: 'APh' })).toBeTruthy();
    expect(env0.query('move.cost', { unit: 'g', from: 'uM5', to: 'uN5', viaRoad: false }, 1)).toBe(4);
    expect(env0.query('move.cost', { unit: 'g', from: 'uN5', to: 'uN6', viaRoad: false }, 1)).toBe(3);

    // Infantry steps into the ford in MPh
    let s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    const legalSteps = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step');
    expect(legalSteps.some((a) => a.to === 'uN5')).toBe(true);
    s = act(engine, s, { type: 'move.step', to: 'uN5' }).state;
    expect(locOf(s, s.pieces['g']!)).toBe('uN5');

    // +0 TEM and -2 Hazardous Movement DRM on fire against the unit in the ford
    const env = engine.env(s);
    expect(env.query('hex.tem', { hex: 'uN5' }, 0)).toBe(0);
    const attack = buildAttack(env, { units: ['b'], sw: [], target: 'uN5' }, 'final', 'br');
    const drm = env.explain('fire.drm', { attack }, 0);
    expect(drm.value).toBe(-2);
    expect(drm.trace.some((t) => t.id === 'asl.bridges.ford-hazardous-drm')).toBe(true);
  });
});
