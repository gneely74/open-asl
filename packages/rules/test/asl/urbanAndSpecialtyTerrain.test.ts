import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  statics,
  turnModule,
  type FireAttackCtx,
  type HexTerrainSpec,
} from '../../src';
import {
  AT_DITCH_INFANTRY_TEM,
  ROWHOUSE_BYPASS_EXTRA_MF,
  URBAN_SPECIALTY_EXT,
  aslUrbanSpecialtyModule,
  atDitchEntryIllegal,
  cellarLosAllowed,
  cellarTem,
  hasRowhouseBar,
  heRubbleCreationCheck,
  heShellholeCreationCheck,
  isAtDitch,
  isCellarLoc,
  rowhouseBypassIllegal,
  specialtyTerrainInfo,
  urbanSpecialtyState,
} from '../../src/asl/urbanAndSpecialtyTerrain';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeUrbanGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      // Rowhouse pair uK4 - uK5 separated by a thick black bar
      uK4: { terrain: 'building-stone', buildingId: 'RH1', features: ['rowhouse:uK5'], building: { upper: 1, stairwell: 'inherent' } },
      uK5: { terrain: 'building-stone', buildingId: 'RH1', features: ['rowhouse:uK4'], building: { upper: 1, stairwell: 'inherent' } },
      // Wooden building & Factory for cellar tests
      uL4: { terrain: 'building-wood', buildingId: 'W1' },
      uL5: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'] },
      // Anti-Tank Ditches (unbridged and bridged)
      uM4: { terrain: 'open', features: ['at-ditch'] },
      uM5: { terrain: 'open', features: ['at-ditch', 'at-ditch:bridged'] },
      // Specialty terrain hexes (B31, B34, B35, B36, B37)
      uN4: { terrain: 'building-stone', features: ['village', 'narrow-street'] },
      uN5: { terrain: 'open', features: ['tower', 'tower:2'] },
      uO4: { terrain: 'open', features: ['light-woods'] },
      uO5: { terrain: 'open', features: ['pfz', 'pfz:ge'] },
      uP4: { terrain: 'open', features: ['debris'] },
    },
    scenario: GE_VS_BR,
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

describe('ASLRB B23.71 / B23.74: Rowhouse black-bar block vs breach and vertex bypass', () => {
  it('blocks direct movement across an unbreached rowhouse black bar and allows movement when breached', () => {
    const { engine, state } = makeUrbanGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    expect(hasRowhouseBar(env, 'uK4', 'uK5')).toBe(true);
    expect(hasRowhouseBar(env, 'uK4', 'uL4')).toBe(false);

    // Unbreached black bar blocks direct movement; vertex bypass costs +1 MF
    const blocked = rowhouseBypassIllegal(env, 'uK4', 'uK5', false);
    expect(blocked).not.toBeNull();
    expect(blocked).toMatch(/black bar/i);
    expect(ROWHOUSE_BYPASS_EXTRA_MF).toBe(1);

    // Breached hexside allows direct movement
    expect(rowhouseBypassIllegal(env, 'uK4', 'uK5', true)).toBeNull();
    // Non-rowhouse adjacent hexes are unaffected
    expect(rowhouseBypassIllegal(env, 'uK4', 'uL4', false)).toBeNull();
  });
});

describe('ASLRB B23.41 / O6: Cellars', () => {
  it('identifies cellar locations, computes stone/wooden/factory cellar TEM, and restricts cellar LOS', () => {
    const { engine, state } = makeUrbanGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    expect(isCellarLoc('uK4:cellar')).toBe(true);
    expect(isCellarLoc('uK4:-1')).toBe(true);
    expect(isCellarLoc('uK4')).toBe(false);
    expect(isCellarLoc('uK4:1')).toBe(false);

    // +3 stone building cellar, +2 wooden building cellar, 0 for Factory or open ground
    expect(cellarTem(env, 'uK4')).toBe(3);
    expect(cellarTem(env, 'uK4:cellar')).toBe(3);
    expect(cellarTem(env, 'uL4')).toBe(2);
    expect(cellarTem(env, 'uL5')).toBe(0);
    expect(cellarTem(env, 'uJ4')).toBe(0);

    // hex.tem query returns cellar TEM for cellar locations
    expect(env.query('hex.tem', { hex: 'uK4:cellar' }, 0)).toBe(3);
    expect(env.query('hex.tem', { hex: 'uL4:cellar' }, 0)).toBe(2);

    // Cellar LOS is restricted to adjacent hexes or same-building locations
    expect(cellarLosAllowed(env, 'uK4:cellar', 'uK4')).toBe(true);
    expect(cellarLosAllowed(env, 'uK4:cellar', 'uK5')).toBe(true);
    expect(cellarLosAllowed(env, 'uK4:cellar', 'uY1')).toBe(false);
  });
});

describe('ASLRB B24.11 / B2.1: HE/OBA Rubble & Shellhole creation thresholds', () => {
  it('evaluates HE rubble creation thresholds by caliber, original DR, and stone vs wooden construction', () => {
    // < 70mm HE can never rubble a building
    expect(heRubbleCreationCheck(50, 2, false)).toBe(false);
    expect(heRubbleCreationCheck(50, 2, true)).toBe(false);

    // 75mm: DR 2 (2KIA) can rubble both stone and wood; DR 3 (1KIA) only wooden (stone +1 drm prevents)
    expect(heRubbleCreationCheck(75, 2, true)).toBe(true);
    expect(heRubbleCreationCheck(75, 2, false)).toBe(true);
    expect(heRubbleCreationCheck(75, 3, false)).toBe(true);
    expect(heRubbleCreationCheck(75, 3, true)).toBe(false);
    expect(heRubbleCreationCheck(75, 4, false)).toBe(false);

    // 105mm: DR 2-3 can rubble stone & wood; DR 4 only wood
    expect(heRubbleCreationCheck(105, 3, true)).toBe(true);
    expect(heRubbleCreationCheck(105, 4, false)).toBe(true);
    expect(heRubbleCreationCheck(105, 4, true)).toBe(false);

    // 150mm+: DR 2-4 can rubble stone & wood; DR 5 only wood; DR 6 neither
    expect(heRubbleCreationCheck(150, 4, true)).toBe(true);
    expect(heRubbleCreationCheck(150, 5, false)).toBe(true);
    expect(heRubbleCreationCheck(150, 5, true)).toBe(false);
    expect(heRubbleCreationCheck(150, 6, false)).toBe(false);
  });

  it('evaluates HE shellhole creation thresholds and tracks asl.terrain.shellholeCreated events', () => {
    // 150mm+ creates shellholes on any KIA (DR <= 5)
    expect(heShellholeCreationCheck(150, 2)).toBe(true);
    expect(heShellholeCreationCheck(150, 5)).toBe(true);
    expect(heShellholeCreationCheck(150, 6)).toBe(false);

    // 100-149mm creates shellholes only on Original DR 2
    expect(heShellholeCreationCheck(105, 2)).toBe(true);
    expect(heShellholeCreationCheck(105, 3)).toBe(false);

    // < 100mm never creates shellholes
    expect(heShellholeCreationCheck(75, 2)).toBe(false);

    // Verify asl.terrain.shellholeCreated event updates URBAN_SPECIALTY_EXT
    const { engine, state } = makeUrbanGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const nextState = engine.applyEvents(state, [
      {
        type: 'asl.terrain.shellholeCreated',
        payload: { hex: 'uJ4', caliber: 150, originalDr: 4, source: 'oba' },
      },
    ]);
    expect(urbanSpecialtyState(engine.env(nextState)).shellholes).toEqual(['uJ4']);
    expect(nextState.ext[URBAN_SPECIALTY_EXT]).toBeDefined();
  });
});

describe('ASLRB B27.56: Anti-Tank Ditch', () => {
  it('blocks tracked and wheeled vehicles from unbridged AT Ditches, allows bridged entry, and grants +2 infantry TEM', () => {
    const { engine, state } = makeUrbanGame(
      [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uL4', tags: { vca: 1 } },
        { id: 'tr', def: 'ge.truck', side: 'ge', hex: 'uL5', tags: { vca: 1 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM4' },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
      ],
      { startPhase: 'MPh' },
    );
    const env = engine.env(state);

    expect(isAtDitch(env, 'uM4')).toBe(true);
    expect(isAtDitch(env, 'uM5')).toBe(true);
    expect(isAtDitch(env, 'uJ4')).toBe(false);
    expect(env.query('terrain.atDitch', { hex: 'uM4' }, false)).toBe(true);
    expect(env.query('terrain.atDitch', { hex: 'uJ4' }, false)).toBe(false);

    // Both tracked AFV and wheeled truck are blocked from unbridged AT Ditch uM4
    expect(atDitchEntryIllegal(env, 'uM4', 'pz')).toMatch(/Anti-Tank Ditch/i);
    expect(atDitchEntryIllegal(env, 'uM4', 'tr')).toMatch(/Anti-Tank Ditch/i);
    // Infantry are not blocked
    expect(atDitchEntryIllegal(env, 'uM4', 'g1')).toBeNull();
    // Bridged AT Ditch uM5 allows vehicles
    expect(atDitchEntryIllegal(env, 'uM5', 'pz')).toBeNull();

    // Infantry inside AT Ditch receive +2 TEM
    expect(AT_DITCH_INFANTRY_TEM).toBe(2);
    expect(env.query('hex.tem', { hex: 'uM4' }, 0)).toBe(2);

    // Engine-level vehicle movement rejects moving into unbridged AT Ditch uM4
    const s = act(engine, state, { type: 'vmove.start', vehicle: 'pz' }).state;
    expect(() => act(engine, s, { type: 'move.step', to: 'uM4' })).toThrow(/Anti-Tank Ditch/);
  });
});

describe('ASLRB B31, B34–B37: Specialty Terrain Info & Prepared Fire Zone DRM', () => {
  it('returns accurate specialtyTerrainInfo for Village (B31) and Tower (B34)', () => {
    const { engine, state } = makeUrbanGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    const village = env.query('terrain.specialtyInfo', { hex: 'uN4' }, null);
    expect(village).toEqual({
      kind: 'village',
      tem: 3,
      hindrance: 0,
      mfCost: 2,
      mpCost: 1,
      bogCheck: false,
      height: 1.5,
    });

    const tower = specialtyTerrainInfo(env, 'uN5');
    expect(tower).toEqual({
      kind: 'tower',
      tem: 0,
      hindrance: 0,
      mfCost: 2,
      mpCost: Infinity,
      bogCheck: true,
      height: 2.5,
    });

    // Non-specialty hex returns null
    expect(env.query('terrain.specialtyInfo', { hex: 'uJ4' }, null)).toBeNull();
  });

  it('returns accurate specialtyTerrainInfo for Light Woods (B35) and Debris (B37)', () => {
    const { engine, state } = makeUrbanGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    const lightWoods = env.query('terrain.specialtyInfo', { hex: 'uO4' }, null);
    expect(lightWoods).toEqual({
      kind: 'light-woods',
      tem: 0,
      hindrance: 1,
      mfCost: 1.5,
      mpCost: 4,
      bogCheck: true,
      bogDrm: 1,
    });

    const debris = env.query('terrain.specialtyInfo', { hex: 'uP4' }, null);
    expect(debris).toEqual({
      kind: 'debris',
      tem: 1,
      hindrance: 1,
      mfCost: 2,
      mpCost: 4,
      bogCheck: true,
      bogDrm: 1,
    });
  });

  it('returns Prepared Fire Zone (B36) terrain info and applies -1 DRM only for the owning defender', () => {
    const { engine, state } = makeUrbanGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uO4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uO5' },
      { id: 'b2', def: 'br.457', side: 'br', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    const pfz = env.query('terrain.specialtyInfo', { hex: 'uO5' }, null);
    expect(pfz).toEqual({
      kind: 'pfz',
      tem: 0,
      hindrance: 0,
      mfCost: 1,
      mpCost: 1,
      bogCheck: false,
      pfzDrm: -1,
    });

    // Owning defender ('ge') gets -1 DRM; enemy ('br') gets 0
    expect(env.query('terrain.pfzDrm', { hex: 'uO5', firingSide: 'ge' }, 0)).toBe(-1);
    expect(env.query('terrain.pfzDrm', { hex: 'uO5', firingSide: 'br' }, 0)).toBe(0);

    // Fire DRM query reflects the -1 PFZ DRM for the owning defender
    const attack: FireAttackCtx = {
      mode: 'prep',
      side: 'ge',
      target: 'uO5',
      parts: [{ firer: 'g1', piece: 'g1', kind: 'inherent', hex: 'uO4', range: 6, dist: statics(env).map.distance('uO4', 'uO5') }],
      targets: ['b1'],
      hindrance: 0,
    };
    expect(env.query('fire.drm', { attack }, 0)).toBe(-1);
  });
});
