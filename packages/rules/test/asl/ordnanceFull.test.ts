import { describe, expect, it } from 'vitest';
import type { Action, GameState, RuleModule, Scalar } from '@asl/engine';
import {
  aslCoreModules,
  fortCounters,
  locationAt,
  piecesModule,
  turnModule,
  type FortPlacement,
  type HexTerrainSpec,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { CONCEALMENT_MODULE, concealmentModule, gainConcealment } from '../../src/sk4/concealment';
import { setTags } from '../../src/sk1/status';
import { shotContext } from '../../src/sk2/ordnance';
import { T2, acquisitionOf } from '../../src/sk2/status';
import { T3 } from '../../src/sk3/status';
import {
  DELIB_IMMOB_EXT,
  acqLostOnAction,
  areaCriticalHit,
  areaTargetFp,
  delibImmobDrm,
  fullAcqBonus,
  isDeliberateImmobEligible,
  type FullOrdnanceShot,
} from '../../src/asl/ordnanceFull';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_ORD: RuleModule[] = [...SK, ...aslCoreModules];

const testHelpers: RuleModule = {
  id: 'test.ordnanceFull',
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
    r.action<Action & { units: string[] }>({
      type: 'test.gainCz',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        gainConcealment(ctx, a.units, 'setup');
      },
    });
    r.action<Action & { weapon: string; target?: string }>({
      type: 'test.setDelib',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('asl.ordnance.delibImmob.set', { state: { weapon: a.weapon, ...(a.target ? { target: a.target } : {}) } });
      },
    });
    r.action<Action & { fortSide: string; counters: FortPlacement[] }>({
      type: 'test.fortPlace',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        const n = fortCounters(ctx).length;
        ctx.emit('asl.fort.placed', {
          side: a.fortSide,
          counters: a.counters.map((c, i) => ({ ...c, id: `${a.fortSide}.fort${n + i + 1}`, side: a.fortSide })),
        });
      },
    });
    r.action<Action & { id: string; hex: string; ent?: 'trench' }>({
      type: 'test.entrench',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex, ...(a.ent ? { pos: { ent: a.ent } } : {}) } });
      },
    });
  },
};

const GROUND: Record<string, HexTerrainSpec> = {
  uP5: { terrain: 'building-stone', buildingId: 'B1', building: { upper: 1, stairwell: 'inherent' } },
};

const SCENARIO = {
  firstSide: 'ge' as const,
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
  forces: [],
};

const FAR: PieceSpec[] = [
  { id: 'gfar', def: 'ge.467', side: 'ge', hex: 'uY10' },
  { id: 'rfar', def: 'ru.447', side: 'ru', hex: 'uA1' },
];

const ev = (r: { events: { type: string; payload: unknown }[] }, type: string) =>
  r.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);

function makeOrdGame(
  pieces: PieceSpec[],
  opts: { dice?: number[]; withConcealment?: boolean; terrain?: Record<string, HexTerrainSpec> } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: { ...GROUND, ...opts.terrain },
    scenario: { ...SCENARIO, ...(opts.withConcealment ? { ssr: [{ module: CONCEALMENT_MODULE }] } : {}) },
    modules: opts.withConcealment ? [...ASL_ORD, concealmentModule] : ASL_ORD,
    extra: [testHelpers],
    startPhase: 'PFPh',
    pieces: [...pieces, ...FAR],
    dice: opts.dice ?? [],
  });
}

describe('ASLRB C5.7: Deliberate Immobilization eligibility, DRM, and hit resolution', () => {
  it('verifies eligibility: VTT AP/HEAT at range <= 6 with Basic TK# > lowest hull AF; rejects range > 6, ATT, immobilized, HD, and Smoke', () => {
    const { engine, state } = makeOrdGame([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0 } },
      { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 0, ca: 0 } },
      { id: 't34far', def: 'ru.T34M43', side: 'ru', hex: 'uN2', tags: { vca: 0, ca: 0 } },
      { id: 't34immob', def: 'ru.T34M43', side: 'ru', hex: 'uO6', tags: { vca: 0, ca: 0, [T3.immob]: true } },
    ]);
    const env = engine.env(state);

    // Range 4 (<= 6), VTT, AP: eligible.
    const scOk = shotContext(env, { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'AP' }, 'prep', 'ge');
    expect(isDeliberateImmobEligible(env, scOk)).toBe(true);

    // Range 7 (> 6): ineligible.
    const scFar = shotContext(env, { weapon: 'pz', target: 'uN2', targetType: 'VTT', ammo: 'AP' }, 'prep', 'ge');
    expect(isDeliberateImmobEligible(env, scFar)).toBe(false);

    // Area Target Type: ineligible.
    const scAtt = shotContext(env, { weapon: 'pz', target: 'uN5', targetType: 'ATT', ammo: 'HE' }, 'prep', 'ge');
    expect(isDeliberateImmobEligible(env, scAtt)).toBe(false);

    // Smoke: ineligible.
    const scSmoke = shotContext(env, { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'SMOKE' }, 'prep', 'ge');
    expect(isDeliberateImmobEligible(env, scSmoke)).toBe(false);

    // Already immobilized target: ineligible.
    const scImmob = shotContext(env, { weapon: 'pz', target: 'uO6', targetType: 'VTT', ammo: 'AP' }, 'prep', 'ge');
    expect(isDeliberateImmobEligible(env, scImmob)).toBe(false);

    // Hull Down target (beneath trench): ineligible.
    let sHd: GameState = act(engine, state, { type: 'test.entrench', id: 't34', hex: 'uN5', ent: 'trench' }).state;
    sHd = act(engine, sHd, { type: 'test.fortPlace', fortSide: 'ru', counters: [{ kind: 'trench', hex: 'uN5', hidden: false }] }).state;
    const envHd = engine.env(sHd);
    const scHd = shotContext(envHd, { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'AP' }, 'prep', 'ge');
    expect(isDeliberateImmobEligible(envHd, scHd)).toBe(false);
  });

  it('applies Case G +5 TH DRM at all eligible ranges (C5.7) and suppresses Acquisition DRM during the attempt (C5.71)', () => {
    expect(delibImmobDrm(1)).toBe(5);
    expect(delibImmobDrm(4)).toBe(5);
    expect(delibImmobDrm(6)).toBe(5);

    const { engine, state } = makeOrdGame([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0, [T2.acq]: 'ITT', [T2.acqHex]: 'uN5', [T2.acqLevel]: 2 } },
      { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 0, ca: 0 } },
    ]);
    const env = engine.env(state);
    const normalSc = shotContext(env, { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'AP' }, 'prep', 'ge');
    const delibShot: FullOrdnanceShot = { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'AP', delibImmob: true };
    const delibSc = shotContext(env, delibShot, 'prep', 'ge');

    const normalDrm = env.explain('ordnance.thDrm', normalSc, 0);
    const delibDrm = env.explain('ordnance.thDrm', delibSc, 0);

    // Normal shot gets -2 Acquisition; Delib Immob loses the -2 Acquisition AND adds +5 Case G => delta +7.
    expect(normalDrm.trace.some((t) => t.id === 'asl.th.fullAcq' && !t.suppressedBy)).toBe(true);
    expect(delibDrm.trace.some((t) => t.id === 'asl.th.fullAcq' && !t.suppressedBy)).toBe(false);
    expect(delibDrm.trace.some((t) => t.id === 'asl.th.delibImmob' && !t.suppressedBy)).toBe(true);
    expect(delibDrm.value - normalDrm.value).toBe(7);
  });

  it('C5.72: hull hit (colored >= white, even Original 2) immobilizes without TK Table and rolls Crew TC; turret hit has no effect', () => {
    // Hull hit via Original 2 [1, 1] + Crew TC [3, 4] = 7 (passes 8 morale), declared via DELIB_IMMOB_EXT.
    const gHull = makeOrdGame(
      [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0 } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 0, ca: 0 } },
      ],
      { dice: [1, 1, 3, 4] },
    );
    let s = act(gHull.engine, gHull.state, { type: 'test.setDelib', weapon: 'pz', target: 't34' }).state;
    expect(s.ext[DELIB_IMMOB_EXT]).toEqual({ weapon: 'pz', target: 't34' });
    const rHull = act(gHull.engine, s, {
      type: 'fire.ordnance',
      shot: { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'AP' },
    });
    expect(ev(rHull, 'sk3.toKill')).toHaveLength(0);
    expect(ev(rHull, 'asl.ordnance.delibImmob')[0]).toMatchObject({
      weapon: 'pz',
      target: 't34',
      location: 'hull',
      immobilized: true,
      crewTc: { passed: true },
    });
    expect(rHull.state.pieces['t34']!.tags[T3.immob]).toBe(true);
    // One-shot DELIB_IMMOB_EXT is cleared after the shot, while Acquisition is still gained (C5.71).
    expect(rHull.state.ext[DELIB_IMMOB_EXT]).toBeUndefined();
    expect(acquisitionOf(rHull.state.pieces['pz']!)).toMatchObject({ hex: 'uN5', level: 1 });

    // Turret hit: white=3, colored=1 (colored < white => turret hit) => no effect!
    const gTurret = makeOrdGame(
      [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0 } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 0, ca: 0 } },
      ],
      { dice: [3, 1] },
    );
    const rTurret = act(gTurret.engine, gTurret.state, {
      type: 'fire.ordnance',
      shot: { weapon: 'pz', target: 'uN5', targetType: 'VTT', ammo: 'AP', delibImmob: true } as FullOrdnanceShot,
    });
    expect(ev(rTurret, 'sk3.toKill')).toHaveLength(0);
    expect(ev(rTurret, 'asl.ordnance.delibImmob')[0]).toMatchObject({
      weapon: 'pz',
      target: 't34',
      location: 'turret',
      immobilized: false,
    });
    expect(rTurret.state.pieces['t34']!.tags[T3.immob]).toBeUndefined();
  });
});

describe('ASLRB C3.33 & C3.7: Area Target Type half-FP, Critical Hit, and multi-location hits', () => {
  it('computes Area Target Type half-FP (rounded down) and doubled full FP on CH (C3.33, C3.71)', () => {
    expect(areaTargetFp(12)).toBe(6);
    expect(areaTargetFp(7)).toBe(3);
    expect(areaTargetFp(16)).toBe(8);
    expect(areaTargetFp(0)).toBe(0);
    // CH doubles full FP with no prior halving (C3.71).
    expect(areaTargetFp(12, true)).toBe(24);
    expect(areaTargetFp(7, true)).toBe(14);
    // Halved twice (C3.53 marsh/fording).
    expect(areaTargetFp(12, false, true)).toBe(3);
  });

  it('evaluates Area Target Type Critical Hits, Improbable Hits, and positive TEM reversal (C3.6, C3.7, C3.71)', () => {
    // Original 2 with room to spare: automatic CH, reverses positive TEM (+3 -> -3).
    expect(areaCriticalHit({ originalDr: 2, drm: 0, modifiedTh: 7, tem: 3 })).toEqual({
      hit: true,
      ch: true,
      improbable: false,
      needsSubsequentDr: false,
      effectiveTemDrm: -3,
    });

    // Negative TEM (Air Burst -1) is NOT reversed on CH (C3.71).
    expect(areaCriticalHit({ originalDr: 2, drm: 0, modifiedTh: 7, tem: -1 })).toMatchObject({
      hit: true,
      ch: true,
      effectiveTemDrm: -1,
    });

    // Non-2 Original DR: normal hit, TEM stays positive.
    expect(areaCriticalHit({ originalDr: 4, drm: 1, modifiedTh: 7, tem: 3 })).toEqual({
      hit: true,
      ch: false,
      improbable: false,
      needsSubsequentDr: false,
      effectiveTemDrm: 3,
    });

    // Lowest possible Final TH DR === modifiedTh: CH only on subsequent dr === 1 (C3.7 EXC).
    expect(areaCriticalHit({ originalDr: 2, drm: 5, modifiedTh: 7 })).toMatchObject({
      hit: true,
      ch: false,
      needsSubsequentDr: true,
    });
    expect(areaCriticalHit({ originalDr: 2, drm: 5, modifiedTh: 7, subsequentDr: 1, tem: 2 })).toMatchObject({
      hit: true,
      ch: true,
      effectiveTemDrm: -2,
    });
    expect(areaCriticalHit({ originalDr: 2, drm: 5, modifiedTh: 7, subsequentDr: 2, tem: 2 })).toMatchObject({
      hit: true,
      ch: false,
      effectiveTemDrm: 2,
    });

    // Improbable Hit (C3.6): 2 + drm > modifiedTh => dr 1 CH, dr 2-3 normal hit, dr 4-6 miss.
    expect(areaCriticalHit({ originalDr: 2, drm: 6, modifiedTh: 7, subsequentDr: 1 })).toMatchObject({
      hit: true,
      ch: true,
      improbable: true,
    });
    expect(areaCriticalHit({ originalDr: 2, drm: 6, modifiedTh: 7, subsequentDr: 3 })).toMatchObject({
      hit: true,
      ch: false,
      improbable: true,
    });
    expect(areaCriticalHit({ originalDr: 2, drm: 6, modifiedTh: 7, subsequentDr: 4 })).toMatchObject({
      hit: false,
      ch: false,
      improbable: true,
    });

    // MG or Deliberate Immobilization never scores a CH.
    expect(areaCriticalHit({ originalDr: 2, drm: 0, modifiedTh: 7, isMg: true }).ch).toBe(false);
    expect(areaCriticalHit({ originalDr: 2, drm: 0, modifiedTh: 7, delibImmob: true }).ch).toBe(false);
  });

  it('C3.33: ATT query fire.areaLocations includes all in-LOS levels of a multi-story building hex', () => {
    const { engine, state } = makeOrdGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN5' },
      { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 1 } },
      { id: 'r0', def: 'ru.447', side: 'ru', hex: 'uP5' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uP5' },
    ]);
    const s = act(engine, state, { type: 'test.placeAt', unit: 'r1', loc: 'uP5:1' }).state;
    const locs = engine.env(s).query('fire.areaLocations', { target: 'uP5', from: 'uN5' }, ['uP5']);
    expect(locs).toEqual(['uP5', 'uP5:1']);
  });
});

describe('ASLRB C6.5: Full Acquisition progression, Area vs Unit tracking, and loss triggers', () => {
  it('evaluates acqLostOnAction for all C6.5 loss and retention triggers', () => {
    expect(acqLostOnAction('move')).toBe(true);
    expect(acqLostOnAction('move', { gyrostabilizer: true })).toBe(false);
    expect(acqLostOnAction('changeCaNoFire')).toBe(true);
    expect(acqLostOnAction('fireOtherTarget')).toBe(true);
    expect(acqLostOnAction('fireSmoke')).toBe(true);
    expect(acqLostOnAction('fireIfe')).toBe(true);
    expect(acqLostOnAction('malfunction')).toBe(true);
    expect(acqLostOnAction('crewNotGoodOrder')).toBe(true);
    expect(acqLostOnAction('crewFiresInherentOrSw')).toBe(true);
    expect(acqLostOnAction('unlimberOrDismantle')).toBe(true);
    // Target leaving LOS: Unit Acq stops tracking (true), Area Acq stays on the hex (false).
    expect(acqLostOnAction('targetLeavesLos', { kind: 'unit' })).toBe(true);
    expect(acqLostOnAction('targetLeavesLos', { kind: 'area' })).toBe(false);
    // Firing at same target or turning CA to fire at acquired target keeps Acquisition.
    expect(acqLostOnAction('fireSameTarget')).toBe(false);
    expect(acqLostOnAction('changeCaToFireAcquired')).toBe(false);
  });

  it('C6.51, C6.52, C6.521, C6.57: Area Acq covers all levels of a hex and brackets to Known targets only; Unit Acq is per-Location', () => {
    const { engine, state } = makeOrdGame(
      [
        { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN5' },
        { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 1 } },
        { id: 'r0', def: 'ru.447', side: 'ru', hex: 'uP5' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uP5' },
      ],
      { withConcealment: true },
    );
    let s = act(engine, state, { type: 'test.placeAt', unit: 'r1', loc: 'uP5:1' }).state;

    // 5/8" Area Acquisition (-1) on uP5 applies to both uP5 and uP5:1 on ATT, and transfers to ITT vs Known r1.
    s = act(engine, s, { type: 'test.tag', unit: 'gun', tags: { [T2.acq]: 'ATT', [T2.acqHex]: 'uP5', [T2.acqLevel]: 1 } }).state;
    let env = engine.env(s);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5', targetType: 'ATT', ammo: 'HE' }, 'prep', 'ge'))).toBe(-1);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5:1', targetType: 'ATT', ammo: 'HE' }, 'prep', 'ge'))).toBe(-1);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5:1', targetType: 'ITT', ammo: 'HE' }, 'prep', 'ge'))).toBe(-1);

    // Conceal r1 at uP5:1 => C6.57: Area Acq CANNOT transfer to ITT vs concealed target, but still works on ATT!
    s = act(engine, s, { type: 'test.gainCz', units: ['r1'] }).state;
    env = engine.env(s);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5:1', targetType: 'ITT', ammo: 'HE' }, 'prep', 'ge'))).toBe(0);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5:1', targetType: 'ATT', ammo: 'HE' }, 'prep', 'ge'))).toBe(-1);

    // 1/2" Unit Acquisition (-2) on uP5 applies to uP5 (ITT) and transfers to ATT on uP5, but NOT to uP5:1 (ITT).
    s = act(engine, s, { type: 'test.tag', unit: 'gun', tags: { [T2.acq]: 'ITT', [T2.acqHex]: 'uP5', [T2.acqLevel]: 2 } }).state;
    env = engine.env(s);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5', targetType: 'ITT', ammo: 'HE' }, 'prep', 'ge'))).toBe(-2);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5:1', targetType: 'ITT', ammo: 'HE' }, 'prep', 'ge'))).toBe(0);
    expect(fullAcqBonus(env, shotContext(env, { weapon: 'gun', target: 'uP5', targetType: 'ATT', ammo: 'HE' }, 'prep', 'ge'))).toBe(-2);
  });

  it('C6.53 & C6.5: progresses -1 to -2 on consecutive shots and clears Acquisition on CA change without firing', () => {
    // Shot 1: TH [4, 1] (colored=1 <= ROF 2 => keeps ROF, gains -1 acq). IFT [5, 5].
    // Shot 2: TH [4, 5] (uses -1 acq, flips to -2 acq). IFT [5, 5].
    const { engine, state } = makeOrdGame(
      [
        { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN5' },
        { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 1 } },
        { id: 'r0', def: 'ru.447', side: 'ru', hex: 'uP5' },
      ],
      { dice: [4, 1, 5, 5, 4, 5, 5, 5] },
    );

    const r1 = act(engine, state, {
      type: 'fire.ordnance',
      shot: { weapon: 'gun', target: 'uP5', targetType: 'ITT', ammo: 'HE' },
    });
    expect(acquisitionOf(r1.state.pieces['gun']!)).toMatchObject({ type: 'ITT', hex: 'uP5', level: 1 });

    const r2 = act(engine, r1.state, {
      type: 'fire.ordnance',
      shot: { weapon: 'gun', target: 'uP5', targetType: 'ITT', ammo: 'HE' },
    });
    const shot2 = ev(r2, 'sk2.ordnance.shot')[0]!;
    expect((shot2['explain'] as { id: string }[]).some((e) => e.id === 'asl.th.fullAcq')).toBe(true);
    expect(acquisitionOf(r2.state.pieces['gun']!)).toMatchObject({ type: 'ITT', hex: 'uP5', level: 2 });

    // Changing CA without firing clears Acquisition.
    const g2 = makeOrdGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN5' },
      { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 1, [T2.acq]: 'ITT', [T2.acqHex]: 'uP5', [T2.acqLevel]: 2 } },
      { id: 'r0', def: 'ru.447', side: 'ru', hex: 'uP5' },
    ]);
    const rCa = act(g2.engine, g2.state, { type: 'gun.changeCa', gun: 'gun', ca: 3 });
    expect(acquisitionOf(rCa.state.pieces['gun']!)).toBeNull();
  });
});
