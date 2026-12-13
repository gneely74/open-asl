import { describe, expect, it } from 'vitest';
import type { Action, RuleModule, Scalar } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type HexTerrainSpec } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T, setTags } from '../../src/sk1/status';
import { T3 } from '../../src/sk3/status';
import { SPECIAL_AMMO_EXT } from '../../src/asl/specialAmmo';
import {
  DELIBERATE_IMMOB_MAX_RANGE,
  ORDNANCE_ADVANCED_EXT,
  aslOrdnanceAdvancedModule,
  canisterConeHexes,
  canisterIllegal,
  criticalHitEffect,
  deliberateImmobIllegal,
  deliberateImmobThDrm,
  gunshieldTem,
  isCriticalHit,
  isDudRoll,
  ovrPreventionIllegal,
  type CanisterEvent,
  type OrdnanceAdvancedState,
} from '../../src/asl/ordnanceAdvanced';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const testHelpers: RuleModule = {
  id: 'test.ordnanceAdvanced',
  install(r) {
    r.action<Action & { unit: string; tags: Record<string, Scalar> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        setTags(ctx, a.unit, a.tags);
      },
    });
    r.action<Action & { payload: CanisterEvent }>({
      type: 'test.emitCanister',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('asl.ordnance.canister', a.payload);
      },
    });
    r.action<Action & { weapon: string }>({
      type: 'test.depleteCanister',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('asl.specialAmmo.depleted', { weapon: a.weapon, ammo: 'CANISTER' });
      },
    });
  },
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

function makeAdvGame(pieces: PieceSpec[], terrain: Record<string, HexTerrainSpec> = {}) {
  return makeEngine({
    board: 'u',
    terrain,
    scenario: SCENARIO,
    modules: ASL,
    extra: [testHelpers],
    startPhase: 'PFPh',
    pieces: [...pieces, ...FAR],
    dice: [],
  });
}

describe('ASLRB C3.7: Critical Hit detection & C3.71–C3.74 effects', () => {
  it('detects CH on VTT/ITT Original DR 2, ITT < half Final TH#, and ATT subsequent dr 1', () => {
    // VTT/ITT: Original DR 2 with Final TH# > 2 is automatic CH.
    expect(isCriticalHit(2, 8, false)).toBe(true);
    // ITT: DR < half Final TH# (3 < 4 for TH# 8, 3 < 3.5 for TH# 7; 4 is not < 4).
    expect(isCriticalHit(3, 8, false)).toBe(true);
    expect(isCriticalHit(3, 7, false)).toBe(true);
    expect(isCriticalHit(4, 8, false)).toBe(false);
    expect(isCriticalHit(3, 6, false)).toBe(false);

    // VTT/ITT when Final TH# <= 2: requires subsequent dr === 1 (C3.7 EXC / C3.6).
    expect(isCriticalHit(2, 2, false)).toBe(false);
    expect(isCriticalHit(2, 2, false, 1)).toBe(true);
    expect(isCriticalHit(2, 2, false, 2)).toBe(false);

    // ATT: Original DR 2 requires subsequent dr === 1 on the target.
    expect(isCriticalHit(2, 7, true)).toBe(false);
    expect(isCriticalHit(2, 7, true, 1)).toBe(true);
    expect(isCriticalHit(2, 7, true, 2)).toBe(false);
    expect(isCriticalHit(3, 8, true, 1)).toBe(false);
  });

  it('computes reversed TEM / doubled FP for Infantry & Gun, doubled TK# for AFV, and possible rubble', () => {
    // Infantry hit by 75mm (12 FP) in +3 stone building => 24 FP, -3 reversed TEM.
    expect(criticalHitEffect(75, 'infantry', 3, 14)).toEqual({
      targetKind: 'infantry',
      baseFp: 12,
      doubledFp: 24,
      reversedTem: -3,
      doubledTk: 0,
      hitLocationApplies: false,
      autoDestroyGun: false,
      possibleRubble: false,
    });

    // Negative TEM (Air Burst -1) is NOT reversed on CH (C3.71).
    expect(criticalHitEffect(81, 'infantry', -1, 0).reversedTem).toBe(-1);

    // Gun target: automatically destroys Gun & crew (C3.71 / C11.4).
    const gunFx = criticalHitEffect(75, 'gun', 2, 0);
    expect(gunFx.autoDestroyGun).toBe(true);
    expect(gunFx.doubledFp).toBe(24);
    expect(gunFx.reversedTem).toBe(-2);

    // AFV target: doubled Basic TK#, hull/turret hit location applies, no TEM reversal.
    expect(criticalHitEffect(75, 'afv', 2, 14)).toEqual({
      targetKind: 'afv',
      baseFp: 12,
      doubledFp: 0,
      reversedTem: 0,
      doubledTk: 28,
      hitLocationApplies: true,
      autoDestroyGun: false,
      possibleRubble: false,
    });

    // Heavy ordnance (>= 150mm) flags possible rubble.
    const heavy = criticalHitEffect(150, 'infantry', 3, 0);
    expect(heavy.doubledFp).toBe(60);
    expect(heavy.possibleRubble).toBe(true);
  });
});

describe('ASLRB C5.7: Deliberate Immobilization range, DRM, and refusals', () => {
  it('returns +5 Case G TH DRM and validates range, weapon type, ammo, and vehicle status', () => {
    expect(deliberateImmobThDrm()).toBe(5);
    expect(DELIBERATE_IMMOB_MAX_RANGE).toBe(6);

    const { engine, state } = makeAdvGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN9' },
      { id: 'at', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } },
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uN9' },
      { id: 'baz', def: 'ge.BAZ43', side: 'ge', heldBy: 'sq' },
      { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'sq' },
      { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 0, ca: 0 } },
      { id: 't34immob', def: 'ru.T34M43', side: 'ru', hex: 'uO6', tags: { vca: 0, ca: 0, [T3.immob]: true } },
      { id: 't34wreck', def: 'ru.T34M43', side: 'ru', hex: 'uM6', tags: { vca: 0, ca: 0, [T3.wreck]: true } },
    ]);
    const env = engine.env(state);

    // Legal at range 4 (and query mirrors helper).
    expect(deliberateImmobIllegal(env, 'at', 't34', 4)).toBeNull();
    expect(env.query('ordnance.deliberateImmobIllegal', { gun: 'at', target: 't34', range: 4 }, null)).toBeNull();

    // Illegal beyond max range (range 7 > 6).
    expect(deliberateImmobIllegal(env, 'at', 't34', 7)).toMatch(/range <= 6/);
    expect(env.query('ordnance.deliberateImmobIllegal', { gun: 'at', target: 't34', range: 7 }, null)).toMatch(/range <= 6/);

    // Refusals: LATW, Mortar, Smoke ammo, already immobilized, wreck.
    expect(deliberateImmobIllegal(env, 'baz', 't34', 2)).toMatch(/LATW/);
    expect(deliberateImmobIllegal(env, 'mtr', 't34', 4)).toMatch(/Mortar/);
    expect(deliberateImmobIllegal(env, 'at', 't34', 4, 'SMOKE')).toMatch(/Smoke/);
    expect(deliberateImmobIllegal(env, 'at', 't34immob', 3)).toMatch(/immobilized/);
    expect(deliberateImmobIllegal(env, 'at', 't34wreck', 3)).toMatch(/wreck/);
  });
});

describe('ASLRB C5.64: OVR Prevention eligibility', () => {
  it('allows non-vehicular Gun in LOS of approaching AFV and rejects vehicular MA, broken crew, No IF after firing, and blocked LOS', () => {
    const { engine, state } = makeAdvGame(
      [
        { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN7' },
        { id: 'at', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } },
        { id: 'crew2', def: 'ge.228c', side: 'ge', hex: 'uM7' },
        { id: 'artNoIf', def: 'ge.AR170L', side: 'ge', heldBy: 'crew2', tags: { ca: 0 } },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uO7', tags: { vca: 0, ca: 0 } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 3, ca: 3 } },
        { id: 't34blind', def: 'ru.T34M43', side: 'ru', hex: 'uN3', tags: { vca: 3, ca: 3 } },
      ],
      {
        // Woods in uN4 blocks LOS from uN7 to uN3.
        uN4: { terrain: 'woods' },
      },
    );
    const env = engine.env(state);

    // Legal non-vehicular Gun with Good Order crew and LOS.
    expect(ovrPreventionIllegal(env, 'at', 't34')).toBeNull();
    expect(env.query('ordnance.ovrPreventionIllegal', { gun: 'at', vehicle: 't34' }, null)).toBeNull();

    // Vehicular MA is ineligible (C5.64: non-vehicular Guns only).
    expect(ovrPreventionIllegal(env, 'pz', 't34')).toMatch(/non-vehicular/);

    // Blocked LOS is ineligible.
    expect(ovrPreventionIllegal(env, 'at', 't34blind')).toMatch(/LOS/);

    // Unfired "No IF" Gun is still eligible (C5.641), but after firing it is ineligible (C5.64 EXC).
    expect(ovrPreventionIllegal(env, 'artNoIf', 't34')).toBeNull();
    const sFired = act(engine, state, { type: 'test.tag', unit: 'artNoIf', tags: { [T.fire]: 'first' } }).state;
    expect(ovrPreventionIllegal(engine.env(sFired), 'artNoIf', 't34')).toMatch(/No IF/);

    // Gun marked "No Fire" or with broken crew is ineligible.
    const sNoFire = act(engine, state, { type: 'test.tag', unit: 'at', tags: { noFire: true } }).state;
    expect(ovrPreventionIllegal(engine.env(sNoFire), 'at', 't34')).toMatch(/No Fire/);

    const sBroken = act(engine, state, { type: 'test.tag', unit: 'crew', tags: { [T.broken]: true } }).state;
    expect(ovrPreventionIllegal(engine.env(sBroken), 'at', 't34')).toMatch(/Good Order/);
  });
});

describe('ASLRB C8.4: Canister 1–2 hex cone, legality, and event recording', () => {
  it('validates 1–2 hex range & CA, computes 3-hex canister cone clusters, and records asl.ordnance.canister events', () => {
    const { engine, state } = makeAdvGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN6' },
      // Spine 0 lies between N (uN5) and NE (uO5).
      { id: 'at', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } },
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uN6' },
      { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'sq' },
    ]);
    const env = engine.env(state);

    // Range 1 (uN5, uO6) and Range 2 (uN4, uO5) inside CA spine 0 are legal.
    expect(canisterIllegal(env, 'at', 'uN5', 1)).toBeNull();
    expect(canisterIllegal(env, 'at', 'uO5', 2)).toBeNull();
    expect(env.query('ordnance.canisterIllegal', { gun: 'at', targetHex: 'uO5', range: 2 }, null)).toBeNull();

    // Illegal: range 0, range 3, outside CA (uN7 is south), Mortar, depleted Canister.
    expect(canisterIllegal(env, 'at', 'uN6', 0)).toMatch(/range 1–2/);
    expect(canisterIllegal(env, 'at', 'uN3', 3)).toMatch(/range 1–2/);
    expect(canisterIllegal(env, 'at', 'uN7', 1)).toMatch(/Covered Arc/);
    expect(canisterIllegal(env, 'mtr', 'uN5', 1)).toMatch(/cannot fire Canister/);

    const sDepleted = act(engine, state, { type: 'test.depleteCanister', weapon: 'at' }).state;
    expect(sDepleted.ext[SPECIAL_AMMO_EXT]).toEqual({ at: ['CANISTER'] });
    expect(canisterIllegal(engine.env(sDepleted), 'at', 'uN5', 1)).toMatch(/depleted/);

    // Cone geometry from uN6 spine 0 (N = uN5, NE = uO6; dist 2 = uN4, uO5, uP5):
    // Aiming at center dist-2 hex (uO5) covers its 3-hex cluster [uN5, uO5, uO6].
    const coneCenter = canisterConeHexes(env, 'uN6', 0, 'uO5');
    expect(coneCenter).toEqual(['uN5', 'uO5', 'uO6']);

    // Aiming at edge dist-2 hex (uN4) covers its 3-hex cluster [uN4, uN5, uO5].
    const coneEdge = canisterConeHexes(env, 'uN6', 0, 'uN4');
    expect(coneEdge).toEqual(['uN4', 'uN5', 'uO5']);

    // Aiming at dist-1 hex (uN5) covers its 3-hex cluster [uN4, uN5, uO5].
    const coneDist1 = canisterConeHexes(env, 'uN6', 0, 'uN5');
    expect(coneDist1).toEqual(['uN4', 'uN5', 'uO5']);

    // Out-of-CA or out-of-range returns empty cone.
    expect(canisterConeHexes(env, 'uN6', 0, 'uN7')).toEqual([]);
    expect(canisterConeHexes(env, 'uN6', 0, 'uN3')).toEqual([]);

    // Emitting `asl.ordnance.canister` records the shot in `state.ext[ORDNANCE_ADVANCED_EXT]`.
    const sShot = act(engine, state, {
      type: 'test.emitCanister',
      payload: { gun: 'at', targetHex: 'uO5', coneHexes: coneCenter, fp: 20, dr: [3, 4] },
    }).state;
    const ext = sShot.ext[ORDNANCE_ADVANCED_EXT] as OrdnanceAdvancedState;
    expect(ext.canisterShots).toHaveLength(1);
    expect(ext.canisterShots[0]).toEqual({ gun: 'at', targetHex: 'uO5', coneHexes: coneCenter, fp: 20, dr: [3, 4] });
  });
});

describe('ASLRB C11.5: Gunshield +2 TEM inside CA vs 0 outside CA', () => {
  it('grants +2 TEM through CA (+1 vs Indirect Fire) for crew-manned Gun with gunshield, and 0 outside CA / same hex / non-crew / no gunshield', () => {
    const { engine, state } = makeAdvGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uN6' },
      // Spine 0 covers N (uN5, uN4) and NE (uO5, uO4), NOT S (uN7).
      { id: 'at', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } },
      { id: 'crew2', def: 'ge.228c', side: 'ge', hex: 'uM6' },
      { id: 'noShield', def: 'ge.AR170L', side: 'ge', heldBy: 'crew2', tags: { ca: 0 } },
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uL6' },
      { id: 'atBySquad', def: 'ge.AT75L', side: 'ge', heldBy: 'sq', tags: { ca: 0 } },
    ]);
    const env = engine.env(state);

    // Inside CA: +2 TEM (both helper and query).
    expect(gunshieldTem(env, 'at', 'uN4')).toBe(2);
    expect(env.query('ordnance.gunshieldTem', { gun: 'at', firerHex: 'uN4' }, 0)).toBe(2);

    // Indirect Fire through CA: +1 TEM (C11.4).
    expect(gunshieldTem(env, 'at', 'uN4', { indirect: true })).toBe(1);
    expect(env.query('ordnance.gunshieldTem', { gun: 'at', firerHex: 'uN4', indirect: true }, 0)).toBe(1);

    // Outside CA: 0 TEM.
    expect(gunshieldTem(env, 'at', 'uN7')).toBe(0);
    expect(env.query('ordnance.gunshieldTem', { gun: 'at', firerHex: 'uN7' }, 0)).toBe(0);

    // Same hex, FT/flame, Gun without gunshield, or non-crew (squad): 0 TEM.
    expect(gunshieldTem(env, 'at', 'uN6')).toBe(0);
    expect(gunshieldTem(env, 'at', 'uN4', { flame: true })).toBe(0);
    expect(gunshieldTem(env, 'noShield', 'uM4')).toBe(0);
    expect(gunshieldTem(env, 'atBySquad', 'uL4')).toBe(0);
  });
});

describe('ASLRB C7.35: Dud To Kill DR 12', () => {
  it('treats Original TK DR 12 as a Dud regardless of HE vs non-HE ammunition', () => {
    expect(isDudRoll(12, false)).toBe(true);
    expect(isDudRoll(12, true)).toBe(true);
    expect(isDudRoll(11, false)).toBe(false);
    expect(isDudRoll(11, true)).toBe(false);
    expect(isDudRoll(2, false)).toBe(false);
  });
});
