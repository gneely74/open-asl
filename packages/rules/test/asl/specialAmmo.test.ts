import { describe, expect, it } from 'vitest';
import type { Action, HexId, PieceId, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  blazeAt,
  flamesAt,
  isAblaze,
  isBroken,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { PHASE_DECISION } from '../../src/common/turn';
import { wpAt, wpDrm } from '../../src/asl/wp';
import {
  SPECIAL_AMMO_EXT,
  ammoDepleted,
  burningWreckRoll,
  canisterEligible,
  canisterFp,
  checkAmmoDepletion,
  crewSurvivalDr,
  depletedAmmoOf,
  isBurningWreck,
  resolveWpOrdnanceHit,
  type AmmoDepletionResult,
  type BurningWreckOpts,
  type BurningWreckResult,
  type SpecialAmmoType,
  type WpOrdnanceHitOpts,
} from '../../src/asl/specialAmmo';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const MAP: Record<string, HexTerrainSpec> = {
  uD5: { terrain: 'open' },
  uD6: { terrain: 'open' },
  uD7: { terrain: 'open' },
  uD8: { terrain: 'open' },
  uD9: { terrain: 'open' },
  uE6: { terrain: 'building-wood', buildingId: 'u-B1' },
  uC6: { terrain: 'woods' },
};

let lastDepletion: AmmoDepletionResult | null = null;
let lastBurning: BurningWreckResult | null = null;

/** Test-only action wrapper to invoke ctx-based specialAmmo helpers inside engine transactions. */
const testSpecialAmmoModule: RuleModule = {
  id: 'test.specialAmmo.harness',
  requires: ['asl.specialAmmo'],
  install(r) {
    r.action<
      Action & {
        type: 'test.checkDepletion';
        weapon: PieceId;
        ammo: SpecialAmmoType;
        originalDr: number;
        depletionNumber: number;
      }
    >({
      type: 'test.checkDepletion',
      decisionKinds: [PHASE_DECISION],
      validate: () => null,
      resolve(ctx, a) {
        lastDepletion = checkAmmoDepletion(ctx, a.weapon, a.ammo, a.originalDr, a.depletionNumber);
      },
    });

    r.action<Action & { type: 'test.wpHit'; hex: HexId; opts?: WpOrdnanceHitOpts }>({
      type: 'test.wpHit',
      decisionKinds: [PHASE_DECISION],
      validate: () => null,
      resolve(ctx, a) {
        resolveWpOrdnanceHit(ctx, a.hex, a.opts);
      },
    });

    r.action<
      Action & {
        type: 'test.burningWreck';
        vehicle: PieceId;
        finalTkDr: number;
        finalTk: number;
        opts?: BurningWreckOpts;
      }
    >({
      type: 'test.burningWreck',
      decisionKinds: [PHASE_DECISION],
      validate: () => null,
      resolve(ctx, a) {
        lastBurning = burningWreckRoll(ctx, a.vehicle, a.finalTkDr, a.finalTk, a.opts);
      },
    });
  },
};

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules, testSpecialAmmoModule];

const AM_VS_GE = {
  firstSide: 'am',
  date: '10 July 1944',
  month: 7,
  sides: [
    { side: 'am', name: 'American', nationality: 'am', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const game = (
  pieces: PieceSpec[],
  opts: { startPhase?: string; dice?: number[] } = {},
) =>
  makeEngine({
    board: 'u',
    terrain: MAP,
    scenario: AM_VS_GE,
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });

describe('ASLRB C8.1–C8.3, C8.9: Special Ammunition Depletion', () => {
  it('DR < Depletion# succeeds and retains ammo without marking depleted', () => {
    const { engine, state } = game([
      { id: 'v1', def: 'ge.pzivf2', side: 'am', hex: 'uD5', tags: { vca: 0, ca: 0 } },
    ]);

    const res = act(engine, state, {
      type: 'test.checkDepletion',
      weapon: 'v1',
      ammo: 'APCR',
      originalDr: 4,
      depletionNumber: 6,
    });

    expect(lastDepletion).toEqual({
      weapon: 'v1',
      ammo: 'APCR',
      originalDr: 4,
      depletionNumber: 6,
      fired: true,
      depleted: false,
      outcome: 'kept',
    });
    const env = engine.env(res.state);
    expect(ammoDepleted(env, 'v1', 'APCR')).toBe(false);
    expect(depletedAmmoOf(env, 'v1')).toEqual([]);
    expect(res.state.ext[SPECIAL_AMMO_EXT]).toBeUndefined();
  });

  it('DR === Depletion# fires this shot and marks the ammo type depleted in state.ext', () => {
    const { engine, state } = game([
      { id: 'v1', def: 'ge.pzivf2', side: 'am', hex: 'uD5', tags: { vca: 0, ca: 0 } },
    ]);

    const res = act(engine, state, {
      type: 'test.checkDepletion',
      weapon: 'v1',
      ammo: 'HEAT',
      originalDr: 6,
      depletionNumber: 6,
    });

    expect(lastDepletion).toEqual({
      weapon: 'v1',
      ammo: 'HEAT',
      originalDr: 6,
      depletionNumber: 6,
      fired: true,
      depleted: true,
      outcome: 'last',
    });
    const env = engine.env(res.state);
    expect(ammoDepleted(env, 'v1', 'HEAT')).toBe(true);
    expect(ammoDepleted(env, 'v1', 'APCR')).toBe(false);
    expect(res.state.ext[SPECIAL_AMMO_EXT]).toEqual({ v1: ['HEAT'] });
    expect(env.query('ammo.denied', { gun: 'v1', kind: 'HEAT' }, null)).toMatch(/Out of HEAT/);
  });

  it('DR > Depletion# fails to fire (no ammo) and marks the ammo type depleted', () => {
    const { engine, state } = game([
      { id: 'v1', def: 'ge.pzivf2', side: 'am', hex: 'uD5', tags: { vca: 0, ca: 0 } },
    ]);

    const res = act(engine, state, {
      type: 'test.checkDepletion',
      weapon: 'v1',
      ammo: 'APDS',
      originalDr: 8,
      depletionNumber: 5,
    });

    expect(lastDepletion).toEqual({
      weapon: 'v1',
      ammo: 'APDS',
      originalDr: 8,
      depletionNumber: 5,
      fired: false,
      depleted: true,
      outcome: 'never',
    });
    const env = engine.env(res.state);
    expect(ammoDepleted(env, 'v1', 'APDS')).toBe(true);

    // Subsequent attempts with already-depleted ammo fail to fire without duplicating entries.
    const res2 = act(engine, res.state, {
      type: 'test.checkDepletion',
      weapon: 'v1',
      ammo: 'APDS',
      originalDr: 2,
      depletionNumber: 5,
    });
    expect(lastDepletion?.fired).toBe(false);
    expect(lastDepletion?.outcome).toBe('never');
    expect(depletedAmmoOf(engine.env(res2.state), 'v1')).toEqual(['APDS']);
  });
});

describe('ASLRB C8.4, C8.41: Canister eligibility and FP calculation', () => {
  it('is eligible only at range 1–2 hexes, in CA, not depleted, and not vs armored targets', () => {
    expect(canisterEligible(0)).toBe(false);
    expect(canisterEligible(1)).toBe(true);
    expect(canisterEligible(2)).toBe(true);
    expect(canisterEligible(3)).toBe(false);
    expect(canisterEligible(2, { inCa: false })).toBe(false);
    expect(canisterEligible(2, { armoredTarget: true })).toBe(false);
    expect(canisterEligible(2, { depleted: true })).toBe(false);
  });

  it('computes Canister IFT FP by caliber and C8.41 / C8.4 modifiers', () => {
    // ASLRB C8.4 Canister FP IFT Equivalency Table: 37mm = 12, 75mm = 20, 105mm = 24
    expect(canisterFp(37)).toBe(12);
    expect(canisterFp(45)).toBe(12);
    expect(canisterFp(50)).toBe(20);
    expect(canisterFp(75)).toBe(20);
    expect(canisterFp(76)).toBe(24);
    expect(canisterFp(105)).toBe(24);
    expect(canisterFp(0)).toBe(0);

    // C8.41: adjacent hex along LOS is halved as Area Fire; along hexside is quartered
    expect(canisterFp(37, { adjacentAlongLos: true })).toBe(6);
    expect(canisterFp(75, { adjacentAlongLos: true })).toBe(10);
    expect(canisterFp(105, { alongHexside: true })).toBe(6);

    // C8.4: out of LOS due solely to SMOKE/NVR halved (and halved again if concealed/HIP)
    expect(canisterFp(75, { outOfLosBySmokeOrNvr: true })).toBe(10);
    expect(canisterFp(75, { outOfLosBySmokeOrNvr: true, concealed: true })).toBe(5);
  });
});

describe('ASLRB C8.6: WP Ordnance hit via asl/wp.ts', () => {
  it('places fresh +2 WP Smoke in PFPh, triggers WP NMC on Infantry, and triggers WP Flame check in burnable terrain', () => {
    // Dice:
    // 1) WP NMC for g1 (morale 7 in woods, +1 TEM -> 5+5+1 = 11 > 7 => broken!)
    // 2) WP Flame DR in woods (kindle# 9, WP -1 DRM -> 6+6-1 = 11 >= 9 => Flame placed!)
    const { engine, state } = game(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC6' },
      ],
      { startPhase: 'PFPh', dice: [5, 5, 6, 6] },
    );

    const res = act(engine, state, { type: 'test.wpHit', hex: 'uC6' });
    const env = engine.env(res.state);

    // Fresh +2 WP Smoke placed in uC6
    const markers = wpAt(env, 'uC6');
    expect(markers).toHaveLength(1);
    expect(markers[0]!.dispersed).toBe(false);
    expect(wpDrm(env, 'uC6')).toBe(2);

    // WP NMC ran and broke g1
    expect(isBroken(res.state.pieces['g1']!)).toBe(true);

    // WP Flame check ran in burnable woods and placed a Flame
    expect(flamesAt(env, 'uC6')).toHaveLength(1);
    expect(res.events.some((e) => e.type === 'asl.specialAmmo.wpHit')).toBe(true);
  });

  it('places Dispersed (+1) WP Smoke when fired outside PFPh (e.g. DFPh)', () => {
    const { engine, state } = game([], { startPhase: 'DFPh' });
    const res = act(engine, state, { type: 'test.wpHit', hex: 'uD6', opts: { noNmc: true, noFlame: true } });
    const env = engine.env(res.state);

    const markers = wpAt(env, 'uD6');
    expect(markers).toHaveLength(1);
    expect(markers[0]!.dispersed).toBe(true);
    expect(wpDrm(env, 'uD6')).toBe(1);
  });

  it('routes ordnance WP hit on ATT through resolveWpOrdnanceHit and mirrors depletion into state.ext', () => {
    // am.MTR81s has WP8 (minRange 3). Distance uD5 -> uD8 is 3 hexes.
    // Dice: [4, 4] = 8 => equals Depletion# 8 (fires last WP round & marks depleted), TH hits ATT,
    // then WP NMC for g1 in open ground (0 TEM): [5, 5] = 10 > 7 => broken.
    const { engine, state } = game(
      [
        { id: 'c1', def: 'am.228c', side: 'am', hex: 'uD5' },
        { id: 'm1', def: 'am.MTR81s', side: 'am', heldBy: 'c1', tags: { ca: 3 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uD8' },
      ],
      { startPhase: 'PFPh', dice: [4, 4, 5, 5] },
    );

    const res = act(engine, state, {
      type: 'fire.ordnance',
      shot: { weapon: 'm1', target: 'uD8', targetType: 'ATT', ammo: 'WP' },
    });
    const env = engine.env(res.state);

    // WP Smoke placed via asl/wp.ts
    expect(wpAt(env, 'uD8')).toHaveLength(1);
    expect(wpDrm(env, 'uD8')).toBe(2);
    // WP NMC broke g1
    expect(isBroken(res.state.pieces['g1']!)).toBe(true);
    // Depletion mirrored into SPECIAL_AMMO_EXT
    expect(ammoDepleted(env, 'm1', 'WP')).toBe(true);
  });
});

describe('ASLRB C7.6 & D5.6: Burning Wrecks and Crew Survival', () => {
  it('marks AFV as Burning Wreck and places a Blaze on overkill TK DR <= floor(Final TK# / 2)', () => {
    const { engine, state } = game([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uD6', tags: { vca: 0, ca: 0, wreck: true } },
    ]);

    // Final TK# = 10, threshold = 5, Final TK DR = 5 => Burning Wreck + Blaze!
    const res = act(engine, state, {
      type: 'test.burningWreck',
      vehicle: 'pz',
      finalTkDr: 5,
      finalTk: 10,
      opts: { ammo: 'AP' },
    });
    const env = engine.env(res.state);

    expect(lastBurning).toEqual({
      vehicle: 'pz',
      burning: true,
      effectiveDr: 5,
      threshold: 5,
      blazePlaced: true,
    });
    expect(isBurningWreck(env, 'pz')).toBe(true);
    expect(isBurningWreck(res.state.pieces['pz']!)).toBe(true);
    expect(blazeAt(env, 'uD6')).toBeDefined();
    expect(isAblaze(env, 'uD6')).toBe(true);
  });

  it('does not burn the wreck when Final TK DR > floor(Final TK# / 2), unless D5.7 Brew Up -1 DRM brings it within threshold', () => {
    const { engine, state } = game([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uD6', tags: { vca: 0, ca: 0, wreck: true } },
    ]);

    // Final TK# = 10, Final TK DR = 6 > 5 => NOT burning
    const res1 = act(engine, state, {
      type: 'test.burningWreck',
      vehicle: 'pz',
      finalTkDr: 6,
      finalTk: 10,
      opts: { ammo: 'AP' },
    });
    expect(lastBurning?.burning).toBe(false);
    expect(isBurningWreck(engine.env(res1.state), 'pz')).toBe(false);
    expect(blazeAt(engine.env(res1.state), 'uD6')).toBeUndefined();

    // With D5.7 Brew Up -1 DRM: effectiveDr = 5 <= 5 => Burning Wreck!
    const res2 = act(engine, res1.state, {
      type: 'test.burningWreck',
      vehicle: 'pz',
      finalTkDr: 6,
      finalTk: 10,
      opts: { ammo: 'AP', burningWreckDrm: -1 },
    });
    expect(lastBurning?.burning).toBe(true);
    expect(isBurningWreck(engine.env(res2.state), 'pz')).toBe(true);
    expect(blazeAt(engine.env(res2.state), 'uD6')).toBeDefined();
  });

  it('automatically burns wrecks eliminated by FT/MOL when DR < Final TK# (C7.6), but not when DR === Final TK#', () => {
    const { engine, state } = game([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uD6', tags: { vca: 0, ca: 0, wreck: true } },
    ]);

    const eqRes = act(engine, state, {
      type: 'test.burningWreck',
      vehicle: 'pz',
      finalTkDr: 7,
      finalTk: 7,
      opts: { ammo: 'MOL' },
    });
    expect(lastBurning?.burning).toBe(false);
    expect(isBurningWreck(engine.env(eqRes.state), 'pz')).toBe(false);

    const underRes = act(engine, eqRes.state, {
      type: 'test.burningWreck',
      vehicle: 'pz',
      finalTkDr: 6,
      finalTk: 7,
      opts: { ammo: 'FT' },
    });
    expect(lastBurning?.burning).toBe(true);
    expect(isBurningWreck(engine.env(underRes.state), 'pz')).toBe(true);
    expect(blazeAt(engine.env(underRes.state), 'uD6')).toBeDefined();
  });

  it('checks Crew Survival DR <= CS# on non-Burning Wrecks, applies +1 DRM if Shocked/Stunned, and denies CS on Burning Wreck or CC kill (D5.6)', () => {
    expect(crewSurvivalDr(5, 5)).toEqual({
      eligible: true,
      survived: true,
      originalDr: 5,
      drm: 0,
      finalDr: 5,
      csNumber: 5,
    });
    expect(crewSurvivalDr(6, 5)).toMatchObject({ eligible: true, survived: false, finalDr: 6 });

    // +1 DRM when Shocked/Stunned turns dr=5 vs CS#=5 into finalDr=6 (fails)
    expect(crewSurvivalDr(5, 5, { shockedOrStunned: true })).toMatchObject({
      eligible: true,
      survived: false,
      drm: 1,
      finalDr: 6,
    });

    // Burning Wreck or CC elimination: Crew Survival is NA
    expect(crewSurvivalDr(2, 6, { burningWreck: true })).toMatchObject({
      eligible: false,
      survived: false,
    });
    expect(crewSurvivalDr(2, 6, { eliminatedInCc: true })).toMatchObject({
      eligible: false,
      survived: false,
    });
  });
});
