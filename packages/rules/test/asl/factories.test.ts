import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  locationsOf,
  moveState,
  piecesModule,
  statics,
  turnModule,
  type FireAttackCtx,
  type HexTerrainSpec,
} from '../../src';
import {
  factoryObstacleHeight,
  factoryTem,
  factoryVehicleEntryAllowed,
  isFactoryHex,
} from '../../src/asl/factories';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { NO_AFV_BUILDINGS_MODULE, noAfvBuildingsModule } from '../../src/sk3/noAfvBuildings';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_FACTORIES: RuleModule[] = [...SK, ...aslCoreModules];

function makeFactoryGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    roadHexsides?: [string, string][];
    startPhase?: string;
    dice?: number[];
    noAfvBuildings?: boolean;
  } = {},
) {
  const scenario = opts.noAfvBuildings
    ? { ...GE_VS_BR, ssr: [...(GE_VS_BR.ssr ?? []), { module: NO_AFV_BUILDINGS_MODULE }] }
    : GE_VS_BR;
  const modules = opts.noAfvBuildings ? [...ASL_FACTORIES, noAfvBuildingsModule] : ASL_FACTORIES;
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      // 3-hex stone Factory: uK4 - uK5 - uK6
      uK4: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'], building: { upper: 1, stairwell: 'inherent' } },
      uK5: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'], building: { upper: 1, stairwell: 'inherent' } },
      uK6: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'], building: { upper: 2, stairwell: 'printed' } },
      // Regular 2-story stone building (non-factory) for comparison
      uM4: { terrain: 'building-stone', buildingId: 'B2', building: { upper: 1, stairwell: 'inherent' }, obstacleHeight: 1.5 },
      // Wooden Factory hex
      uN4: { terrain: 'building-wood', buildingId: 'F2', features: ['factory'] },
      uN5: { terrain: 'building-wood', buildingId: 'F2', features: ['factory'] },
    },
    ...(opts.roadHexsides ? { roadHexsides: opts.roadHexsides } : {}),
    scenario,
    modules,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

function fireDrmFor(
  env: ReturnType<ReturnType<typeof makeFactoryGame>['engine']['env']>,
  firer: string,
  targetUnit: string,
  targetHex: string,
  opts: { indirect?: boolean } = {},
): number {
  const firerPiece = env.state.pieces[firer]!;
  const firerHex = firerPiece.loc.kind === 'hex' ? firerPiece.loc.hex : targetHex;
  const attack: FireAttackCtx = {
    mode: 'prep',
    side: firerPiece.side,
    target: targetHex,
    parts: [{ firer, piece: firer, kind: 'inherent', hex: firerHex, range: 6, dist: statics(env).map.distance(firerHex, targetHex) }],
    targets: [targetUnit],
    hindrance: 0,
    ...(opts.indirect ? { ordnance: { targetType: 'ATT', ch: false, column: 8, indirect: true } } : {}),
  };
  return env.query('fire.drm', { attack }, 0) + env.query('fire.unitDrm', { attack, unit: targetUnit }, 0);
}

describe('ASLRB B23.74: Factory detection, ground-only interior, and obstacle height', () => {
  it('detects Factory hexes and suppresses upper interior building locations', () => {
    const { engine, state } = makeFactoryGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uM4' },
    ]);
    const env = engine.env(state);

    expect(isFactoryHex(env, 'uK4')).toBe(true);
    expect(isFactoryHex(env, 'uK6')).toBe(true);
    expect(isFactoryHex(env, 'uM4')).toBe(false);
    expect(isFactoryHex(env, 'uJ4')).toBe(false);

    // Factory hexes have no upper interior locations (ground only) even when building.upper > 0.
    expect(locationsOf(env, 'uK4')).toEqual(['uK4']);
    expect(locationsOf(env, 'uK6')).toEqual(['uK6']);

    // Non-factory 2-story building retains its upper level.
    expect(locationsOf(env, 'uM4')).toEqual(['uM4', 'uM4:1']);
  });

  it('allows explicit rooftop sub-location on a Factory hex while suppressing interior upper floors', () => {
    const { engine, state } = makeFactoryGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' }], {
      terrain: {
        uK4: {
          terrain: 'building-stone',
          buildingId: 'F1',
          features: ['factory', 'rooftop'],
          building: { upper: 2, stairwell: 'printed' },
        },
      },
    });
    const env = engine.env(state);
    expect(locationsOf(env, 'uK4')).toEqual(['uK4', 'uK4:roof']);
  });

  it('reports 1.5-level (1-story) and 2.5-level (2-story) obstacle heights and blocks external LOS accordingly', () => {
    const { engine, state } = makeFactoryGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK3' }], {
      terrain: {
        // Straight N-S line through 1-story Factory uK4 (1.5 levels)
        uK3: { terrain: 'open', elevation: 1 },
        uK4: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'] },
        uK5: { terrain: 'open', elevation: 1 },
        // Straight N-S line through 2-story Factory uM4 (2.5 levels)
        uM3: { terrain: 'open', elevation: 2 },
        uM4: { terrain: 'building-stone', buildingId: 'F2', features: ['factory'], building: { upper: 2, stairwell: 'printed' } },
        uM5: { terrain: 'open', elevation: 2 },
        // Level 2 -> Level 2 over 1-story Factory uO4 (1.5 levels) sees over it
        uO3: { terrain: 'open', elevation: 2 },
        uO4: { terrain: 'building-stone', buildingId: 'F3', features: ['factory'] },
        uO5: { terrain: 'open', elevation: 2 },
      },
    });
    const env = engine.env(state);

    expect(factoryObstacleHeight(env, 'uK4')).toBe(1.5);
    expect(factoryObstacleHeight(env, 'uM4')).toBe(2.5);
    expect(factoryObstacleHeight(env, 'uK3')).toBe(0);

    // 1-story Factory (1.5 levels) blocks external LOS between level 1 hexes, but level 2 sees over it.
    const blocked1 = env.query('los.trace', { from: 'uK3', to: 'uK5' }, { clear: true, hindrance: 0, parts: [] });
    expect(blocked1.clear).toBe(false);
    const clearOver1 = env.query('los.trace', { from: 'uO3', to: 'uO5' }, { clear: true, hindrance: 0, parts: [] });
    expect(clearOver1.clear).toBe(true);

    // 2-story Factory (2.5 levels) blocks external LOS between level 2 hexes.
    const blocked2 = env.query('los.trace', { from: 'uM3', to: 'uM5' }, { clear: true, hindrance: 0, parts: [] });
    expect(blocked2.clear).toBe(false);
  });
});

describe('ASLRB B23.741: Factory TEM and interior LOS', () => {
  it('applies +3 stone TEM to fire from outside the Factory and +1 TEM to fire traced inside the same Factory', () => {
    const { engine, state } = makeFactoryGame([
      { id: 'out', def: 'ge.467', side: 'ge', hex: 'uJ4' },
      { id: 'in1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'tgt', def: 'br.457', side: 'br', hex: 'uK5' },
      { id: 'wIn', def: 'ge.467', side: 'ge', hex: 'uN4' },
      { id: 'wOut', def: 'ge.467', side: 'ge', hex: 'uO5' },
      { id: 'wTgt', def: 'br.457', side: 'br', hex: 'uN5' },
    ]);
    const env = engine.env(state);

    // Helper checks: outside -> Factory (+3 stone / +2 wood) vs inside same Factory (+1).
    expect(factoryTem(env, 'uJ4', 'uK5')).toBe(3);
    expect(factoryTem(env, 'uK4', 'uK5')).toBe(1);
    expect(factoryTem(env, 'uO5', 'uN5')).toBe(2);
    expect(factoryTem(env, 'uN4', 'uN5')).toBe(1);

    // Indirect fire always receives normal building TEM (+3 stone).
    expect(factoryTem(env, 'uK4', 'uK5', { indirect: true })).toBe(3);

    // Live `fire.drm` pipeline: outside firer gets +3 stone TEM; inside firer gets +1 Factory TEM.
    expect(fireDrmFor(env, 'out', 'tgt', 'uK5')).toBe(3);
    expect(fireDrmFor(env, 'in1', 'tgt', 'uK5')).toBe(1);
    expect(fireDrmFor(env, 'wOut', 'wTgt', 'uN5')).toBe(2);
    expect(fireDrmFor(env, 'wIn', 'wTgt', 'uN5')).toBe(1);
    expect(fireDrmFor(env, 'in1', 'tgt', 'uK5', { indirect: true })).toBe(3);
  });

  it('keeps normal +3 building TEM when fire between two hexes of the same Factory crosses an open courtyard', () => {
    const { engine, state } = makeFactoryGame(
      [
        { id: 'in1', def: 'ge.467', side: 'ge', hex: 'uK4' },
        { id: 'tgt', def: 'br.457', side: 'br', hex: 'uK6' },
      ],
      {
        terrain: {
          uK4: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'] },
          uK5: { terrain: 'open' },
          uK6: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'] },
        },
      },
    );
    const env = engine.env(state);

    expect(factoryTem(env, 'uK4', 'uK6')).toBe(3);
    expect(fireDrmFor(env, 'in1', 'tgt', 'uK6')).toBe(3);
  });

  it('traces interior Factory LOS through intervening Factory hexes with +1 Factory Hindrance per hex', () => {
    const { engine, state } = makeFactoryGame([
      { id: 'in1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'tgt', def: 'br.457', side: 'br', hex: 'uK6' },
    ]);
    const env = engine.env(state);

    const los = env.query('los.trace', { from: 'uK4', to: 'uK6' }, { clear: true, hindrance: 0, parts: [] });
    expect(los.clear).toBe(true);
    expect(los.hindrance).toBe(1);
    expect(los.parts).toEqual([{ label: '+1 Factory hindrance', hex: 'uK5', drm: 1, terrain: 'factory' }]);
  });
});

describe('ASLRB B23.742: Factory movement and tracked AFV vehicular entry with Bog Check', () => {
  it('charges Infantry 1 MF between contiguous Factory hexes of the same Factory', () => {
    const { engine, state } = makeFactoryGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
      ],
      { startPhase: 'MPh' },
    );
    let s = act(engine, state, { type: 'move.start', units: ['g1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uK5' }).state;
    expect(s.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'uK5' });
    expect(moveState(engine.env(s))!.spent['g1']).toBe(1);
  });

  it('allows a tracked BU AFV to enter a Factory hex at half MP with a Bog Check, overriding noAfvBuildings', () => {
    const { engine, state } = makeFactoryGame(
      [
        // PzKw IVF2 (tracked, 14 MP, BU by default) facing uK4 (spine 1 from uJ4 -> uK4/uK5)
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uJ4', tags: { vca: 1 } },
        { id: 'ac', def: 'ge.psw2341', side: 'ge', hex: 'uJ5', tags: { vca: 1 } },
        { id: 'tr', def: 'ge.truck', side: 'ge', hex: 'uJ6', tags: { vca: 1 } },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
      ],
      {
        startPhase: 'MPh',
        noAfvBuildings: true,
        // Low Bog Check roll (2+2 = 4, +1 normal GP + 4 stone building = 9 < 12 -> does not bog)
        dice: [2, 2],
      },
    );
    const env = engine.env(state);

    // Tracked AFV allowed into Factory; Armored Car and unarmored truck not allowed.
    expect(factoryVehicleEntryAllowed(env, 'pz', 'uJ4', 'uK4')).toBe(true);
    expect(factoryVehicleEntryAllowed(env, 'ac', 'uJ5', 'uK5')).toBe(false);
    expect(factoryVehicleEntryAllowed(env, 'tr', 'uJ6', 'uK6')).toBe(false);
    // Normal building is not a Factory.
    expect(factoryVehicleEntryAllowed(env, 'pz', 'uL4', 'uM4')).toBe(false);

    // Start moving PzKw IVF2 (1 MP) and enter Factory hex uK4 (7 MP = half of 14 MP) + Bog Check.
    let s = act(engine, state, { type: 'vmove.start', vehicle: 'pz' }).state;
    const stepRes = act(engine, s, { type: 'move.step', to: 'uK4' });
    s = stepRes.state;

    expect(s.pieces['pz']!.loc).toEqual({ kind: 'hex', hex: 'uK4' });
    // 1 MP start + 7 MP half-MP building entry = 8 MP spent.
    expect(moveState(engine.env(s))!.spent['pz']).toBe(8);
    // Bog Check event was emitted upon entering the Factory hex.
    const bogEvent = stepRes.events.find((e) => e.type === 'sk3.vehicle.bog');
    expect(bogEvent).toBeDefined();
    expect((bogEvent!.payload as { hex: string; bogged: boolean }).hex).toBe('uK4');
    expect((bogEvent!.payload as { hex: string; bogged: boolean }).bogged).toBe(false);
  });

  it('blocks vehicular entry across a walled Factory hexside unless a road hexside crosses it', () => {
    const { engine, state } = makeFactoryGame(
      [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uJ4', tags: { vca: 1 } },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
      ],
      {
        startPhase: 'MPh',
        terrain: {
          uK4: { terrain: 'building-stone', buildingId: 'F1', features: ['factory', 'wall:uJ4'] },
          uK5: { terrain: 'building-stone', buildingId: 'F1', features: ['factory', 'wall:uJ5', 'road:paved'] },
        },
        roadHexsides: [['uJ5', 'uK5']],
      },
    );
    const env = engine.env(state);

    expect(factoryVehicleEntryAllowed(env, 'pz', 'uJ4', 'uK4')).toBe(false);
    expect(factoryVehicleEntryAllowed(env, 'pz', 'uJ5', 'uK5')).toBe(true);

    const s = act(engine, state, { type: 'vmove.start', vehicle: 'pz' }).state;
    expect(() => act(engine, s, { type: 'move.step', to: 'uK4' })).toThrow(/walled hexside/);
  });
});
