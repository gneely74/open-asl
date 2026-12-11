import { describe, expect, it } from 'vitest';
import type { Action, RuleModule, Scalar } from '@asl/engine';
import {
  adjacentLocs,
  aslCoreModules,
  locationsOf,
  locationAt,
  locOf,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  ROOFTOPS_MODULE,
  hasRooftop,
  isRoofLoc,
  roofHeight,
  roofLoc,
  rooftopsActive,
  rooftopsSsrModule,
} from '../../src/asl/rooftops';
import { buildAttack } from '../../src/sk1/fire';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { concealmentModule, gainConcealment } from '../../src/sk4/concealment';
import { T, hasDm, setTags } from '../../src/sk1/status';
import { isConcealed } from '../../src/sk4/status';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_ROOFTOPS: RuleModule[] = [...SK, ...aslCoreModules, rooftopsSsrModule];

const roofTestHelpers: RuleModule = {
  id: 'test.rooftops-helpers',
  install(r) {
    r.action<Action & { unit: string; loc: string }>({
      type: 'test.placeAt',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.moved', { id: a.unit, loc: locationAt(a.loc) });
      },
    });
    r.action<Action & { unit: string; tags: Record<string, Scalar> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        setTags(ctx, a.unit, a.tags);
      },
    });
    r.action<Action & { units: string[]; reason?: string }>({
      type: 'test.gainCz',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        gainConcealment(ctx, a.units, a.reason ?? 'endOfTurn');
      },
    });
  },
};

/*
 * Board u test layout:
 * - uP5: 2-story stone building B1 with printed stairwell (upper: 1, elev: 0 -> roof height 1.5)
 * - uP6: 2-story stone building B1, NO stairwell (upper: 1, elev: 0 -> roof height 1.5, adjacent to uP5)
 * - uQ5: 3-story stone building B1 with printed stairwell (upper: 2, elev: 0 -> roof height 2.5, different height from uP5)
 * - uO5: 2-story wooden building B2 with inherent stairwell (upper: 1, elev: 0 -> roof height 1.5, different buildingId)
 * - uO6: single-story stone building B3 (upper: 0 -> NO rooftop)
 * - uN5: hill hex at elevation 2 (higher than uP5:roof height 1.5)
 * - uN6: open ground at elevation 0 (lower than uP5:roof height 1.5)
 */
const GROUND: Record<string, HexTerrainSpec> = {
  uP5: { terrain: 'building-stone', buildingId: 'B1', building: { upper: 1, stairwell: 'printed' } },
  uP6: { terrain: 'building-stone', buildingId: 'B1', building: { upper: 1 } },
  uQ5: { terrain: 'building-stone', buildingId: 'B1', building: { upper: 2, stairwell: 'printed' } },
  uO5: { terrain: 'building-wood', buildingId: 'B2', building: { upper: 1, stairwell: 'inherent' } },
  uO6: { terrain: 'building-stone', buildingId: 'B3', building: { upper: 0 } },
  uN5: { terrain: 'open', elevation: 2 },
  uN6: { terrain: 'open', elevation: 0 },
};

function makeRoofGame(
  pieces: PieceSpec[],
  opts: {
    ssrActive?: boolean;
    extraSsr?: { module: string; params?: Record<string, unknown> }[];
    startPhase?: string;
    terrain?: Record<string, HexTerrainSpec>;
    withConcealment?: boolean;
  } = {},
) {
  const ssr = [
    ...(opts.ssrActive === false ? [] : [{ module: ROOFTOPS_MODULE }]),
    ...(opts.extraSsr ?? []),
  ];
  return makeEngine({
    board: 'u',
    terrain: { ...GROUND, ...opts.terrain },
    scenario: { ...GE_VS_BR, ssr },
    modules: opts.withConcealment ? [...ASL_ROOFTOPS, concealmentModule] : ASL_ROOFTOPS,
    extra: [roofTestHelpers],
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
  });
}

describe('ASLRB B23.8: Rooftops activation, Locations, height & adjacency', () => {
  it('adds <hex>:roof to hex.locations only when SSR rooftops is active and only on multi-story buildings', () => {
    const inactive = makeRoofGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }], { ssrActive: false });
    const envOff = inactive.engine.env(inactive.state);
    expect(rooftopsActive(envOff)).toBe(false);
    expect(hasRooftop(envOff, 'uP5')).toBe(false);
    expect(locationsOf(envOff, 'uP5')).toEqual(['uP5', 'uP5:1']);

    const active = makeRoofGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }], { ssrActive: true });
    const envOn = active.engine.env(active.state);
    expect(rooftopsActive(envOn)).toBe(true);
    expect(roofLoc('uP5')).toBe('uP5:roof');
    expect(isRoofLoc('uP5:roof')).toBe(true);
    expect(isRoofLoc('uP5:1')).toBe(false);
    expect(isRoofLoc('uP5')).toBe(false);

    // Multi-story buildings get :roof; single-story and open ground do not
    expect(hasRooftop(envOn, 'uP5')).toBe(true);
    expect(hasRooftop(envOn, 'uP6')).toBe(true);
    expect(hasRooftop(envOn, 'uO5')).toBe(true);
    expect(hasRooftop(envOn, 'uO6')).toBe(false);
    expect(hasRooftop(envOn, 'uN6')).toBe(false);

    expect(locationsOf(envOn, 'uP5')).toEqual(['uP5', 'uP5:1', 'uP5:roof']);
    expect(locationsOf(envOn, 'uQ5')).toEqual(['uQ5', 'uQ5:1', 'uQ5:2', 'uQ5:roof']);
    expect(locationsOf(envOn, 'uO5')).toEqual(['uO5', 'uO5:1', 'uO5:roof']);
    expect(locationsOf(envOn, 'uO6')).toEqual(['uO6']);
    expect(locationsOf(envOn, 'uN6')).toEqual(['uN6']);

    // Roof height is elevation + upper + 0.5 (B23.8)
    expect(roofHeight(envOn, 'uP5')).toBe(1.5);
    expect(roofHeight(envOn, 'uQ5')).toBe(2.5);
    expect(envOn.query('loc.height', { loc: 'uP5:roof' }, 0)).toBe(1.5);
    expect(envOn.query('loc.height', { loc: 'uQ5:roof' }, 0)).toBe(2.5);
  });

  it('connects top floor <-> :roof only in stairwell hexes, and connects adjacent same-building same-height rooftops', () => {
    const { engine, state } = makeRoofGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }]);
    const env = engine.env(state);

    // Printed stairwell (uP5): uP5:1 <-> uP5:roof, and uP5:roof <-> uP6:roof (same building B1, same height 1.5)
    // Does NOT connect to uQ5:roof (height 2.5) or uO5:roof (building B2) or uP5 ground
    expect(adjacentLocs(env, 'uP5:roof')).toContain('uP5:1');
    expect(adjacentLocs(env, 'uP5:roof')).toContain('uP6:roof');
    expect(adjacentLocs(env, 'uP5:roof')).not.toContain('uP5');
    expect(adjacentLocs(env, 'uP5:roof')).not.toContain('uQ5:roof');
    expect(adjacentLocs(env, 'uP5:roof')).not.toContain('uO5:roof');
    expect(adjacentLocs(env, 'uP5:1')).toContain('uP5:roof');
    expect(adjacentLocs(env, 'uP5')).not.toContain('uP5:roof');

    // Non-stairwell hex (uP6): uP6:1 does NOT connect to uP6:roof
    expect(adjacentLocs(env, 'uP6:roof')).not.toContain('uP6:1');
    expect(adjacentLocs(env, 'uP6:1')).not.toContain('uP6:roof');
    expect(adjacentLocs(env, 'uP6:roof')).toContain('uP5:roof');

    // Inherent stairwell (uO5): uO5:1 <-> uO5:roof
    expect(adjacentLocs(env, 'uO5:roof')).toContain('uO5:1');
    expect(adjacentLocs(env, 'uO5:1')).toContain('uO5:roof');
  });

  it('costs 1 MF to ascend from top floor to rooftop via stairwell and 2 MF to move to an adjacent connected rooftop', () => {
    const { engine, state: s0 } = makeRoofGame(
      [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5', level: 1 }],
      { startPhase: 'MPh' },
    );
    const s1 = act(engine, s0, { type: 'move.start', side: 'ge', units: ['g'] }).state;
    const s2 = act(engine, s1, { type: 'move.step', side: 'ge', to: 'uP5:roof' }).state;
    expect(locOf(s2, s2.pieces['g']!)).toBe('uP5:roof');
    const ms2 = s2.ext['sk1.move'] as { spent?: Record<string, number> } | undefined;
    expect(ms2?.spent?.['g']).toBe(1);

    const s3 = act(engine, s2, { type: 'move.step', side: 'ge', to: 'uP6:roof' }).state;
    expect(locOf(s3, s3.pieces['g']!)).toBe('uP6:roof');
    const ms3 = s3.ext['sk1.move'] as { spent?: Record<string, number> } | undefined;
    expect(ms3?.spent?.['g']).toBe(3);
  });
});

describe('ASLRB B23.81: Rooftop TEM vs same/lower/higher fire & Air Bursts', () => {
  it('gives stone rooftop +1 TEM vs lower and same-level fire, 0 TEM vs higher fire and Air Bursts, and wooden rooftop 0 TEM', () => {
    const { engine, state: s0 } = makeRoofGame([
      { id: 'tStone', def: 'br.457', side: 'br', hex: 'uP5', level: 1 },
      { id: 'tWood', def: 'br.457', side: 'br', hex: 'uO5', level: 1 },
      { id: 'fLower', def: 'ge.467', side: 'ge', hex: 'uN6' },
      { id: 'fSame', def: 'ge.467', side: 'ge', hex: 'uP6', level: 1 },
      { id: 'fHigher', def: 'ge.467', side: 'ge', hex: 'uN5' },
    ]);

    let s = act(engine, s0, { type: 'test.placeAt', side: 'ge', unit: 'tStone', loc: 'uP5:roof' }).state;
    s = act(engine, s, { type: 'test.placeAt', side: 'ge', unit: 'tWood', loc: 'uO5:roof' }).state;
    s = act(engine, s, { type: 'test.placeAt', side: 'ge', unit: 'fSame', loc: 'uP6:roof' }).state;
    const env = engine.env(s);

    // Base hex.tem and hex.openGround
    expect(env.query('hex.tem', { hex: 'uP5:roof' }, 0)).toBe(1);
    expect(env.query('hex.openGround', { hex: 'uP5:roof' }, true)).toBe(false);
    expect(env.query('hex.tem', { hex: 'uO5:roof' }, 0)).toBe(0);
    expect(env.query('hex.openGround', { hex: 'uO5:roof' }, false)).toBe(true);

    // Stone rooftop vs lower-level fire (height 0 -> 1.5): +1 TEM (no double-counted Height Advantage)
    const atkLower = buildAttack(env, { units: ['fLower'], sw: [], target: 'uP5:roof' }, 'prep', 'ge');
    expect(env.query('fire.drm', { attack: atkLower }, 0)).toBe(1);
    expect(env.query('fire.unitDrm', { attack: atkLower, unit: 'tStone' }, 0)).toBe(0);

    // Stone rooftop vs same-level fire (height 1.5 -> 1.5): +1 TEM
    const atkSame = buildAttack(env, { units: ['fSame'], sw: [], target: 'uP5:roof' }, 'prep', 'ge');
    expect(env.query('fire.drm', { attack: atkSame }, 0)).toBe(1);

    // Stone rooftop vs higher-level fire (height 2 -> 1.5): 0 TEM
    const atkHigher = buildAttack(env, { units: ['fHigher'], sw: [], target: 'uP5:roof' }, 'prep', 'ge');
    expect(env.query('fire.drm', { attack: atkHigher }, 0)).toBe(0);

    // Stone rooftop vs Air Burst: rooftop +1 TEM is suppressed (only the -1 Air Burst DRM remains)
    const atkAirBurst = { ...atkLower, ordnance: { targetType: 'ATT' as const, ch: false, column: 6, airBurst: true } };
    const abExplain = env.explain('fire.drm', { attack: atkAirBurst }, 0);
    expect(abExplain.trace.find((t) => t.id === 'sk1.drm.tem')?.suppressedBy).toBeTruthy();
    expect(abExplain.value).toBe(-1);

    // Wooden rooftop vs lower-level fire (height 0 -> 1.5): 0 TEM (and no Height Advantage)
    const atkWoodLower = buildAttack(env, { units: ['fLower'], sw: [], target: 'uO5:roof' }, 'prep', 'ge');
    expect(env.query('fire.drm', { attack: atkWoodLower }, 0)).toBe(0);
    expect(env.query('fire.unitDrm', { attack: atkWoodLower, unit: 'tWood' }, 0)).toBe(0);

    // Wooden rooftop vs higher-level fire: 0 TEM
    const atkWoodHigher = buildAttack(env, { units: ['fHigher'], sw: [], target: 'uO5:roof' }, 'prep', 'ge');
    expect(env.query('fire.drm', { attack: atkWoodHigher }, 0)).toBe(0);
  });
});

describe('ASLRB B23.82–B23.85: Concealment, Rally & Automatic DM on Rooftops', () => {
  it('marks any broken unit on a rooftop automatically DM (B23.85) and denies building rally bonus (B23.83)', () => {
    const { engine, state: s0 } = makeRoofGame([
      { id: 'u1', def: 'ge.467', side: 'ge', hex: 'uP5', level: 1 },
      { id: 'u2', def: 'ge.467', side: 'ge', hex: 'uP5', level: 1, tags: { [T.broken]: true } },
    ]);

    // Move unbroken u1 onto rooftop, then break it -> automatically DM
    let s = act(engine, s0, { type: 'test.placeAt', side: 'ge', unit: 'u1', loc: 'uP5:roof' }).state;
    expect(hasDm(s.pieces['u1']!)).toBe(false);
    s = act(engine, s, { type: 'test.tag', side: 'ge', unit: 'u1', tags: { [T.broken]: true } }).state;
    expect(hasDm(s.pieces['u1']!)).toBe(true);

    // Attempting to clear DM while still broken on rooftop immediately re-applies DM
    s = act(engine, s, { type: 'test.tag', side: 'ge', unit: 'u1', tags: { [T.dm]: null } }).state;
    expect(hasDm(s.pieces['u1']!)).toBe(true);

    // Moving already-broken u2 (without DM) onto rooftop -> automatically DM
    expect(hasDm(s.pieces['u2']!)).toBe(false);
    s = act(engine, s, { type: 'test.placeAt', side: 'ge', unit: 'u2', loc: 'uP5:roof' }).state;
    expect(hasDm(s.pieces['u2']!)).toBe(true);

    // Rally DRM on rooftop gets +4 DM and +1 self-rally, NO -1 building rally cover (B23.83)
    const env = engine.env(s);
    expect(env.query('rally.drm', { unit: 'u1', leader: null, self: true }, 0)).toBe(5);
  });

  it('denies Concealment Terrain and Concealment gain on rooftops outside setup/Night (B23.82)', () => {
    const { engine, state: s0 } = makeRoofGame(
      [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5', level: 1 }],
      { withConcealment: true, extraSsr: [{ module: 'concealment' }] },
    );
    let s = act(engine, s0, { type: 'test.placeAt', side: 'ge', unit: 'g', loc: 'uP5:roof' }).state;
    const env = engine.env(s);
    expect(env.query('hex.concealmentTerrain', { hex: 'uP5:roof' }, true)).toBe(false);
    expect(env.query('hex.concealmentTerrain', { hex: 'uP5' }, false)).toBe(true);

    s = act(engine, s, { type: 'test.gainCz', side: 'ge', units: ['g'], reason: 'endOfTurn' }).state;
    expect(isConcealed(s.pieces['g']!)).toBe(false);
  });
});
