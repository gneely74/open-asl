import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  CAVES_DOZERS_EXT,
  aslCavesDozersModule,
  caveComplexConnected,
  caveComplexMoveIllegal,
  caveTem,
  cavesDozersState,
  dozerBladeAfBonus,
  dozerClearIllegal,
  isArmoredBulldozer,
  isBulldozer,
  type CaveComplexMoveEvent,
  type CaveComplexRecord,
  type CavesDozersState,
  type DozerClearEvent,
} from '../../src/asl/cavesAndDozers';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeCavesDozersGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
    hexMarkers?: Record<string, Record<string, unknown>>;
    complexes?: CaveComplexRecord[];
  } = {},
) {
  const res = makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uP4: { terrain: 'open' },
      uP5: { terrain: 'open' },
      uP6: { terrain: 'rubble-stone' },
      uQ4: { terrain: 'open' },
      uQ5: { terrain: 'open' },
      uQ6: { terrain: 'open' },
      uR4: { terrain: 'open' },
      uR5: { terrain: 'open' },
    },
    scenario: GE_VS_BR,
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
    ...(opts.hexMarkers ? { hexMarkers: opts.hexMarkers } : {}),
  });

  if (opts.complexes) {
    const extState: CavesDozersState = {
      complexes: opts.complexes,
      complexMoves: [],
      clearances: [],
    };
    return {
      engine: res.engine,
      state: {
        ...res.state,
        ext: {
          ...res.state.ext,
          [CAVES_DOZERS_EXT]: extState,
        },
      },
    };
  }
  return res;
}

describe('ASLRB G11: Full Cave Complexes — TEM & subterranean tunnel movement', () => {
  it('applies +2 TEM through CA, null (immune) outside CA, and 0 (full effect) for FT/DC', () => {
    const { engine, state } = makeCavesDozersGame([], {
      complexes: [{ id: 'AA', caves: ['uP4', 'uQ4'], side: 'ge' }],
      hexMarkers: {
        uP5: { cave: true, caveGone: true },
      },
    });
    const env = engine.env(state);

    // Through Covered Arc: +2 TEM (G11.6)
    expect(caveTem(env, 'uP4', true)).toBe(2);
    // Outside Covered Arc: immune / impassable (null)
    expect(caveTem(env, 'uP4', false)).toBeNull();
    // FT / DC through CA: full effect (0 TEM)
    expect(caveTem(env, 'uP4', true, { ftOrDc: true })).toBe(0);
    // Eliminated cave (caveGone) or non-cave hex: 0 TEM
    expect(caveTem(env, 'uP5', true)).toBe(0);
    expect(caveTem(env, 'uR4', true)).toBe(0);
  });

  it('moves Good Order Infantry between connected caves in MPh/APh and conceals them on emergence', () => {
    const { engine, state: s0 } = makeCavesDozersGame(
      [{ id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP4' }],
      {
        startPhase: 'MPh',
        complexes: [{ id: 'AA', caves: ['uP4', 'uQ4', 'uR4'], side: 'ge' }],
      },
    );

    expect(caveComplexConnected(engine.env(s0), 'uP4', 'uR4')).toBe(true);
    expect(caveComplexMoveIllegal(engine.env(s0), 'sq1', 'uP4', 'uR4', 'ge')).toBeNull();

    const r1 = act(engine, s0, {
      type: 'cave.moveComplex',
      unit: 'sq1',
      fromCave: 'uP4',
      toCave: 'uR4',
    });

    expect(r1.state.pieces['sq1']!.loc).toEqual({ kind: 'hex', hex: 'uR4' });
    expect(r1.state.pieces['sq1']!.tags['concealed']).toBe(true);
    expect(r1.events.some((e) => e.type === 'asl.cave.complexMoved')).toBe(true);

    const st = cavesDozersState(engine.env(r1.state));
    expect(st.complexMoves).toHaveLength(1);
    const ev: CaveComplexMoveEvent = st.complexMoves[0]!;
    expect(ev).toMatchObject({
      unit: 'sq1',
      fromCave: 'uP4',
      toCave: 'uR4',
      complexId: 'AA',
      phase: 'MPh',
      concealed: true,
    });

    // Also permitted during APh
    const { engine: apEng, state: apState } = makeCavesDozersGame(
      [{ id: 'sq2', def: 'ge.467', side: 'ge', hex: 'uQ4' }],
      {
        startPhase: 'APh',
        complexes: [{ id: 'AA', caves: ['uP4', 'uQ4'], side: 'ge' }],
      },
    );
    const r2 = act(apEng, apState, {
      type: 'cave.moveComplex',
      unit: 'sq2',
      fromCave: 'uQ4',
      toCave: 'uP4',
    });
    expect(r2.state.pieces['sq2']!.loc).toEqual({ kind: 'hex', hex: 'uP4' });
    expect(cavesDozersState(apEng.env(r2.state)).complexMoves[0]!.phase).toBe('APh');
  });

  it('refuses Cave Complex movement between disconnected or eliminated caves', () => {
    const { engine, state } = makeCavesDozersGame(
      [
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'uQ4' },
      ],
      {
        complexes: [
          { id: 'AA', caves: ['uP4', 'uQ4'], side: 'ge' },
          { id: 'BB', caves: ['uR4', 'uR5'], side: 'ge' },
        ],
        hexMarkers: {
          uQ4: { caveGone: true },
        },
      },
    );
    const env = engine.env(state);

    // Different complexes are disconnected
    expect(caveComplexConnected(env, 'uP4', 'uR4')).toBe(false);
    expect(caveComplexMoveIllegal(env, 'sq1', 'uP4', 'uR4', 'ge')).toMatch(/not connected/i);

    // Same cave hex is not a valid tunnel move
    expect(caveComplexConnected(env, 'uP4', 'uP4')).toBe(false);
    expect(caveComplexMoveIllegal(env, 'sq1', 'uP4', 'uP4', 'ge')).toMatch(/differ/i);

    // Eliminated cave cannot be entered or exited
    expect(caveComplexConnected(env, 'uP4', 'uQ4')).toBe(false);
    expect(caveComplexMoveIllegal(env, 'sq1', 'uP4', 'uQ4', 'ge')).toMatch(/eliminated/i);
  });
});

describe('ASLRB G15: Bulldozers & Armored Bulldozers — blade AF bonus & obstacle clearance', () => {
  it('identifies unarmored/armored bulldozers and computes +2/+4 front hull blade AF bonus', () => {
    const { engine, state } = makeCavesDozersGame([
      { id: 'dzUnarm', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { bulldozer: true } },
      { id: 'dzArm', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { armoredBulldozer: true } },
      { id: 'dzTank', def: 'ge.pzivf2', side: 'ge', hex: 'uQ4', tags: { tankdozer: true } },
      { id: 'dzWreck', def: 'ge.pzivf2', side: 'ge', hex: 'uQ5', tags: { armoredBulldozer: true, wreck: true } },
      { id: 'tank', def: 'ge.pzivf2', side: 'ge', hex: 'uR4' },
      { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uR5' },
    ]);
    const env = engine.env(state);

    expect(isBulldozer(env, 'dzUnarm')).toBe(true);
    expect(isArmoredBulldozer(env, 'dzUnarm')).toBe(false);
    expect(dozerBladeAfBonus(env, 'dzUnarm', true)).toBe(2);
    expect(dozerBladeAfBonus(env, 'dzUnarm', false)).toBe(0);

    expect(isBulldozer(env, 'dzArm')).toBe(true);
    expect(isArmoredBulldozer(env, 'dzArm')).toBe(true);
    expect(dozerBladeAfBonus(env, 'dzArm', true)).toBe(4);
    expect(dozerBladeAfBonus(env, 'dzArm', false)).toBe(0);

    expect(isBulldozer(env, 'dzTank')).toBe(true);
    expect(isArmoredBulldozer(env, 'dzTank')).toBe(true);
    expect(dozerBladeAfBonus(env, 'dzTank', true)).toBe(4);

    // Wrecked dozer, normal AFV, and infantry receive 0 bonus
    expect(dozerBladeAfBonus(env, 'dzWreck', true)).toBe(0);
    expect(isBulldozer(env, 'tank')).toBe(false);
    expect(dozerBladeAfBonus(env, 'tank', true)).toBe(0);
    expect(isBulldozer(env, 'sq1')).toBe(false);
    expect(dozerBladeAfBonus(env, 'sq1', true)).toBe(0);
  });

  it('clears Wire, Panjis, Roadblock, Wall, and Rubble Trail Break on successful Clearance DR (-5 DRM)', () => {
    // 3 bulldozers clearing wire, panji, and rubble with rolls 3+3=6 (final 1 <= 2), 3+4=7 (final 2 <= 2), 2+2=4 (final -1 <= 2)
    const { engine, state: s0 } = makeCavesDozersGame(
      [
        { id: 'dz1', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { bulldozer: true } },
        { id: 'dz2', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { armoredBulldozer: true } },
        { id: 'dz3', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { armoredBulldozer: true } },
      ],
      {
        dice: [3, 3, 3, 4, 2, 2],
        hexMarkers: {
          uP4: { wire: true },
          uP5: { panji: true },
        },
      },
    );

    // Clear Wire in uP4
    const r1 = act(engine, s0, {
      type: 'dozer.clear',
      vehicle: 'dz1',
      targetHex: 'uP4',
      obstacle: 'wire',
    });
    expect(r1.events.some((e) => e.type === 'asl.dozer.cleared')).toBe(true);
    expect(r1.state.hexMarkers['uP4']?.['wire']).toBeUndefined();
    expect(r1.state.pieces['dz1']!.tags['ti']).toBe(true);

    // Clear Panjis in uP5
    const r2 = act(engine, r1.state, {
      type: 'dozer.clear',
      vehicle: 'dz2',
      targetHex: 'uP5',
      obstacle: 'panji',
    });
    expect(r2.state.hexMarkers['uP5']?.['panji']).toBeUndefined();
    expect(r2.state.hexMarkers['uP5']?.['panjiCleared']).toBe(true);

    // Clear Rubble Trail Break in adjacent uP6 (rubble-stone)
    const r3 = act(engine, r2.state, {
      type: 'dozer.clear',
      vehicle: 'dz3',
      targetHex: 'uP6',
      obstacle: 'rubble',
    });
    expect(r3.state.hexMarkers['uP6']?.['trailBreak']).toBe(true);

    const st = cavesDozersState(engine.env(r3.state));
    expect(st.clearances).toHaveLength(3);
    expect(st.clearances.every((c: DozerClearEvent) => c.cleared && c.drm === -5)).toBe(true);
    expect(st.clearances.map((c) => c.finalDr)).toEqual([1, 2, -1]);
  });

  it('leaves obstacle intact when Bulldozer Clearance DR fails (Final DR > 2) and marks dozer TI', () => {
    // Roll 5+5 = 10, -5 DRM = 5 > 2 -> failure
    const { engine, state: s0 } = makeCavesDozersGame(
      [{ id: 'dz1', def: 'ge.pzivf2', side: 'ge', hex: 'uQ4', tags: { armoredBulldozer: true } }],
      {
        dice: [5, 5],
        hexMarkers: {
          uQ4: { roadblock: true, wall: true },
        },
      },
    );

    const r1 = act(engine, s0, {
      type: 'dozer.clear',
      vehicle: 'dz1',
      targetHex: 'uQ4',
      obstacle: 'roadblock',
    });

    expect(r1.state.hexMarkers['uQ4']?.['roadblock']).toBe(true);
    expect(r1.state.pieces['dz1']!.tags['ti']).toBe(true);
    const ev = cavesDozersState(engine.env(r1.state)).clearances[0]!;
    expect(ev).toMatchObject({
      vehicle: 'dz1',
      targetHex: 'uQ4',
      obstacle: 'roadblock',
      roll: 10,
      drm: -5,
      finalDr: 5,
      cleared: false,
    });
  });

  it('refuses illegal Cave Complex moves and Bulldozer clearance actions with descriptive reasons', () => {
    const { engine, state: s0 } = makeCavesDozersGame(
      [
        { id: 'brokenSq', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { broken: true } },
        { id: 'pinnedSq', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { pinned: true } },
        { id: 'enemySq', def: 'br.457', side: 'br', hex: 'uP4' },
        { id: 'tank', def: 'ge.pzivf2', side: 'ge', hex: 'uP4' },
        { id: 'dzImmob', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { bulldozer: true, immob: true } },
        { id: 'dzTi', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { bulldozer: true, ti: true } },
        { id: 'dzFired', def: 'ge.pzivf2', side: 'ge', hex: 'uP4', tags: { tankdozer: true, prepFired: true } },
        { id: 'dzFar', def: 'ge.truck', side: 'ge', hex: 'uR5', tags: { bulldozer: true } },
      ],
      {
        startPhase: 'MPh',
        complexes: [{ id: 'AA', caves: ['uP4', 'uQ4'], side: 'ge' }],
        hexMarkers: {
          uP4: { wire: true },
        },
      },
    );
    const env = engine.env(s0);

    // Cave Complex refusals
    expect(caveComplexMoveIllegal(env, 'brokenSq', 'uP4', 'uQ4', 'ge')).toMatch(/broken/i);
    expect(caveComplexMoveIllegal(env, 'pinnedSq', 'uP4', 'uQ4', 'ge')).toMatch(/pinned/i);
    expect(caveComplexMoveIllegal(env, 'tank', 'uP4', 'uQ4', 'ge')).toMatch(/Infantry/i);
    expect(caveComplexMoveIllegal(env, 'enemySq', 'uP4', 'uQ4', 'br')).toMatch(/ATTACKER/i);

    // Dozer clearance refusals
    expect(dozerClearIllegal(env, 'tank', 'uP4', 'wire', 'ge')).toMatch(/Only a bulldozer/i);
    expect(dozerClearIllegal(env, 'dzImmob', 'uP4', 'wire', 'ge')).toMatch(/immobilized/i);
    expect(dozerClearIllegal(env, 'dzTi', 'uP4', 'wire', 'ge')).toMatch(/TI/i);
    expect(dozerClearIllegal(env, 'dzFired', 'uP4', 'wire', 'ge')).toMatch(/fired/i);
    expect(dozerClearIllegal(env, 'dzFar', 'uP4', 'wire', 'ge')).toMatch(/adjacent/i);
    expect(dozerClearIllegal(env, 'dzFar', 'uR5', 'panji', 'ge')).toMatch(/No panji/i);

    // Wrong phase (PFPh) refuses both cave.moveComplex and dozer.clear
    const { engine: pfEng, state: pfState } = makeCavesDozersGame(
      [
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'dz1', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { bulldozer: true } },
      ],
      {
        startPhase: 'PFPh',
        complexes: [{ id: 'AA', caves: ['uP4', 'uQ4'], side: 'ge' }],
        hexMarkers: { uP4: { wire: true } },
      },
    );
    const pfEnv = pfEng.env(pfState);
    expect(caveComplexMoveIllegal(pfEnv, 'sq1', 'uP4', 'uQ4', 'ge')).toMatch(/MPh or APh/i);
    expect(dozerClearIllegal(pfEnv, 'dz1', 'uP4', 'wire', 'ge')).toMatch(/MPh/i);

    // Verify extension key constant
    expect(CAVES_DOZERS_EXT).toBe('asl.cavesAndDozers');
  });
});
