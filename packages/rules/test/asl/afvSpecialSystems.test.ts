import { describe, expect, it } from 'vitest';
import type { Action, RuleModule, Scalar } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type CounterDef, type HexTerrainSpec, type VehicleDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { concealmentModule } from '../../src/sk4/concealment';
import { setTags } from '../../src/sk1/status';
import { smoke58Counters } from '../../src/sk1/terrain';
import type { ShotCtx } from '../../src/sk2/ordnance';
import { T3 } from '../../src/sk3/status';
import {
  AFV_SPECIAL_EXT,
  AFV_SPECIAL_TAG,
  afvSpecialState,
  armoredCupolaRules,
  armorLeaderModifier,
  aslAfvSpecialSystemsModule,
  gyroBoundingFireDrm,
  hasGyrostabilizer,
  hasSchuerzen,
  isArmoredCupola,
  isOneManTurret,
  isRadiolessAfv,
  nahverteidigungswaffeIllegal,
  oneManTurretThDrm,
  radiolessSoloTcNeeded,
  radiolessSoloTcRequired,
  schuerzenAfBonus,
  schuerzenDoublesLowerTkDr,
  sNUsageNumber,
  type VehicleSnEvent,
} from '../../src/asl/afvSpecialSystems';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, concealmentModule];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const HAGO_1MT: VehicleDef = {
  id: 'ja.ty95hago',
  nationality: 'ja',
  name: 'Type 95 HA-GO',
  kind: 'vehicle',
  tracked: true,
  mp: 15,
  groundPressure: 'low',
  af: { hull: { front: 1, side: 1, rear: 1 }, turret: { front: 2, side: 2, rear: 2 } },
  turret: '1MT',
  targetSize: 'small',
  ma: { type: 'AT', caliber: 37, ammo: { he: true, ap: true } },
  mg: { bmg: 2, rmg: 2 },
  cs: 3,
  ceDrm: 2,
  crewMorale: 8,
  cvp: 0,
};

const PZIVJ_SN: VehicleDef = {
  id: 'ge.pzivj',
  nationality: 'ge',
  name: 'PzKw IVJ',
  kind: 'vehicle',
  tracked: true,
  mp: 13,
  groundPressure: 'normal',
  af: { hull: { front: 8, side: 3, rear: 3 }, turret: { front: 6, side: 4, rear: 4 } },
  turret: 'ST',
  targetSize: 'normal',
  ma: { type: 'AT', caliber: 75, barrel: 'L', rof: 1, ammo: { he: true, ap: true } },
  mg: { bmg: 3, cmg: 5 },
  smoke: [{ kind: 'sN', n: 7 }],
  ceDrm: 2,
  crewMorale: 8,
  cvp: 0,
};

const EXTRA_DEFS: Record<string, CounterDef> = {
  'ja.ty95hago': HAGO_1MT,
  'ge.pzivj': PZIVJ_SN,
};

const testHelpers: RuleModule = {
  id: 'test.afvSpecialSystems',
  install(r) {
    r.action<Action & { unit: string; tags: Record<string, Scalar> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        setTags(ctx, a.unit, a.tags);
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

function makeSpecialGame(
  pieces: PieceSpec[],
  opts: { startPhase?: string; dice?: number[]; terrain?: Record<string, HexTerrainSpec> } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {},
    scenario: SCENARIO,
    modules: ASL,
    extra: [testHelpers],
    counters: EXTRA_DEFS,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces: [...pieces, ...FAR],
    dice: opts.dice ?? [],
  });
}

function makeShotCtx(
  weapon: string,
  side: string,
  hex: string,
  target: string,
  mode: ShotCtx['mode'],
  def: ShotCtx['def'],
): ShotCtx {
  return {
    shot: { weapon, target, targetType: 'VTT', ammo: 'AP' },
    side,
    mode,
    weapon,
    def,
    firer: weapon,
    hex,
    target,
    range: 3,
    spines: 0,
    hindrance: 0,
    nonQualified: false,
    captured: false,
    ammo: 'AP',
    firerVehicle: weapon,
  };
}

describe('ASLRB D3.4: Armor Leaders', () => {
  it('applies -1 / -2 / -3 leadership modifier (even while BU) and loses it if stunned, recalled, or abandoned', () => {
    const { engine, state } = makeSpecialGame([
      { id: 'pz1', def: 'ge.pzivf2', side: 'ge', hex: 'uG5', tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.armorLeader]: -2 } },
      { id: 'pz2', def: 'ge.pzivf2', side: 'ge', hex: 'uG6', tags: { vca: 0, ca: 0, [T3.ce]: true, [AFV_SPECIAL_TAG.armorLeader]: -1 } },
      { id: 'ru1', def: 'ru.T34M43', side: 'ru', hex: 'uG2', tags: { vca: 3, ca: 3 } },
    ]);

    const env0 = engine.env(state);
    // BU AFV still benefits from Armor Leader (D3.44).
    expect(armorLeaderModifier(env0, 'pz1')).toBe(-2);
    expect(env0.query('afv.armorLeader', { vehicle: 'pz1' }, 0)).toBe(-2);
    expect(armorLeaderModifier(env0, 'pz2')).toBe(-1);
    expect(armorLeaderModifier(env0, 'ru1')).toBe(0);

    // Wiring into ordnance.thDrm: verify Armor Leader contributes -2 to TH DRM.
    const thRes = env0.explain(
      'ordnance.thDrm',
      makeShotCtx('pz1', 'ge', 'uG5', 'uG2', 'prep', {
        id: 'pz1',
        kind: 'gun',
        nationality: 'ge',
        type: 'AT',
        caliber: 75,
        barrel: 'L',
        ammo: { he: true, ap: true },
        vehicle: true,
        m: 0,
        targetSize: 'normal',
        mount: 'T',
        qsu: false,
        gunshield: false,
      }),
      0,
    );
    expect(thRes.trace.some((t) => t.id === 'asl.afv.th.armorLeader' && Number(t.after) - Number(t.before) === -2)).toBe(true);

    // Lost when CE & Stunned (fresh or +1) or Recalled.
    const stunned = act(engine, state, { type: 'test.tag', unit: 'pz2', tags: { [T3.stun]: 'fresh' } }).state;
    expect(armorLeaderModifier(engine.env(stunned), 'pz2')).toBe(0);

    const recalled = act(engine, state, { type: 'test.tag', unit: 'pz1', tags: { [T3.recall]: true } }).state;
    expect(armorLeaderModifier(engine.env(recalled), 'pz1')).toBe(0);

    const abandoned = act(engine, state, { type: 'test.tag', unit: 'pz1', tags: { [AFV_SPECIAL_TAG.abandoned]: true } }).state;
    expect(armorLeaderModifier(engine.env(abandoned), 'pz1')).toBe(0);
  });
});

describe('ASLRB D11.1: Gyrostabilizers', () => {
  it('computes Stabilized Gun Case C / C4 DRM (Case B + 1 stopped, +1 non-stopped without lower-die doubling)', () => {
    const { engine, state } = makeSpecialGame([
      { id: 'sh1', def: 'ru.ShermanIII', side: 'ru', hex: 'uG5', tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.gyro]: true } },
      { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uG6', tags: { vca: 0, ca: 0 } },
    ]);

    const env = engine.env(state);
    expect(hasGyrostabilizer(env, 'sh1')).toBe(true);
    expect(env.query('afv.hasGyro', { vehicle: 'sh1' }, false)).toBe(true);
    expect(hasGyrostabilizer(env, 't34')).toBe(false);

    // Stopped Stabilized Gun: Case B + 1 = +3 instead of +4 (C5.3 EX, D11.11); C1 +5 -> +4; C2 +6 -> +5.
    expect(gyroBoundingFireDrm(4, true, true)).toBe(3);
    expect(gyroBoundingFireDrm(5, true, true)).toBe(4);
    expect(gyroBoundingFireDrm(6, true, false)).toBe(5);

    // Non-Stopped / Motion Stabilized Gun: adds +1 to stabilized Case C/C1/C2 (C5.35, D11.11), no lower-die doubling.
    expect(gyroBoundingFireDrm(4, false, true)).toBe(4);
    expect(gyroBoundingFireDrm(5, false, false)).toBe(5);
    expect(gyroBoundingFireDrm(6, false, true)).toBe(6);

    // Verify ordnance.thExtra suppresses sk3.th.extra.lower-die for a Motion Stabilized Gun.
    const motionSh = act(engine, state, { type: 'test.tag', unit: 'sh1', tags: { [T3.motion]: true } }).state;
    const extraRes = engine.env(motionSh).query(
      'ordnance.thExtra',
      {
        sc: makeShotCtx('sh1', 'ru', 'uG5', 'uG2', 'bounding', {
          id: 'sh1',
          kind: 'gun',
          nationality: 'ru',
          type: 'AT',
          caliber: 75,
          ammo: { he: true, ap: true },
          vehicle: true,
          m: 0,
          targetSize: 'large',
          mount: 'T',
          qsu: false,
          gunshield: false,
        }),
        dice: [2, 5],
      },
      0,
    );
    expect(extraRes).toBe(0);
  });
});

describe('ASLRB D11.2: Schürzen', () => {
  it('grants +2 AF bonus vs HEAT/SCW/ATR/PIAT on side hull/turret (and turret rear on turreted AFVs)', () => {
    const { engine, state } = makeSpecialGame([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uG5', tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.schuerzen]: true } },
      { id: 'stug', def: 'ge.stug3g', side: 'ge', hex: 'uG6', tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.schuerzen]: true } },
    ]);

    const env = engine.env(state);
    expect(hasSchuerzen(env, 'pz')).toBe(true);
    expect(hasSchuerzen(env, 'stug')).toBe(true);

    // Turreted AFV: hull-side, turret-side, turret-rear protected.
    expect(schuerzenAfBonus(env, 'pz', 'side', 'HEAT')).toBe(2);
    expect(schuerzenAfBonus(env, 'pz', 'hull-side', 'PIAT')).toBe(2);
    expect(schuerzenAfBonus(env, 'pz', 'turret-side', 'ATR')).toBe(2);
    expect(schuerzenAfBonus(env, 'pz', 'turret-rear', 'BAZ')).toBe(2);
    expect(env.query('afv.schuerzenAfBonus', { vehicle: 'pz', aspect: 'side', ammoKind: 'HEAT' }, 0)).toBe(2);

    // Non-turreted AFV (StuG IIIG): sides protected, rear NOT protected (D11.2).
    expect(schuerzenAfBonus(env, 'stug', 'side', 'HEAT')).toBe(2);
    expect(schuerzenAfBonus(env, 'stug', 'rear', 'HEAT')).toBe(0);

    // Front hits and AP/HE ammo receive 0 bonus.
    expect(schuerzenAfBonus(env, 'pz', 'front', 'HEAT')).toBe(0);
    expect(schuerzenAfBonus(env, 'pz', 'side', 'AP')).toBe(0);
    expect(schuerzenAfBonus(env, 'pz', 'side', 'HE')).toBe(0);

    // Verbatim D11.23 lower TK dr doubling for HEAT/SCW (not ATR).
    expect(schuerzenDoublesLowerTkDr(env, 'pz', 'side', 'HEAT')).toBe(true);
    expect(schuerzenDoublesLowerTkDr(env, 'pz', 'side', 'ATR')).toBe(false);

    // Lost after entering rubble/woods/building obstacle (D11.22).
    const lost = act(engine, state, { type: 'test.tag', unit: 'pz', tags: { [AFV_SPECIAL_TAG.schuerzenLost]: true } }).state;
    expect(hasSchuerzen(engine.env(lost), 'pz')).toBe(false);
    expect(schuerzenAfBonus(engine.env(lost), 'pz', 'side', 'HEAT')).toBe(0);
  });
});

describe('ASLRB D9.5: Armored Cupola', () => {
  it('identifies Armored Cupola rules: immobile, 360° turret, turret-only, Small (+1), always BU, no leadership, +2 indirect TEM', () => {
    const { engine, state } = makeSpecialGame([
      {
        id: 'cup1',
        def: 'ge.pzivf2',
        side: 'ge',
        hex: 'uG5',
        tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.armoredCupola]: true, [AFV_SPECIAL_TAG.armorLeader]: -2 },
      },
      { id: 'pz1', def: 'ge.pzivf2', side: 'ge', hex: 'uG6', tags: { vca: 0, ca: 0 } },
    ]);

    const env = engine.env(state);
    expect(isArmoredCupola(env, 'cup1')).toBe(true);
    expect(isArmoredCupola(env, 'pz1')).toBe(false);
    expect(armoredCupolaRules(env, 'pz1')).toBeNull();

    const rules = armoredCupolaRules(env, 'cup1');
    expect(rules).toEqual({
      immobile: true,
      turret360: true,
      turretOnly: true,
      hitLocationNa: true,
      targetSizeDrm: 1,
      alwaysBu: true,
      noLeadership: true,
      noWreck: true,
      noConcealment: true,
      indirectTem: 2,
    });
    expect(env.query('afv.armoredCupola', { vehicle: 'cup1' }, null)).toEqual(rules);
    // D9.51: Armored Cupola is not subject to any leadership DRM.
    expect(armorLeaderModifier(env, 'cup1')).toBe(0);
  });
});

describe('ASLRB D1.322 / D1.5: One-Man Turret (1MT)', () => {
  it('applies +1 TH DRM for a 1MT AFV when BU or firing MA+MG and wires into ordnance.thDrm', () => {
    const { engine, state } = makeSpecialGame([
      { id: 'hago', def: 'ja.ty95hago', side: 'ge', hex: 'uG5', tags: { vca: 0, ca: 0 } },
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uG6', tags: { vca: 0, ca: 0 } },
    ]);

    const env0 = engine.env(state);
    expect(isOneManTurret(env0, 'hago')).toBe(true);
    expect(isOneManTurret(env0, 'pz')).toBe(false);
    // BU 1MT gets +1 TH DRM.
    expect(oneManTurretThDrm(env0, 'hago')).toBe(1);
    expect(oneManTurretThDrm(env0, 'pz')).toBe(0);

    // Wired into ordnance.thDrm.
    const thRes = env0.explain(
      'ordnance.thDrm',
      makeShotCtx('hago', 'ge', 'uG5', 'uG2', 'prep', {
        id: 'hago',
        kind: 'gun',
        nationality: 'ja',
        type: 'AT',
        caliber: 37,
        ammo: { he: true, ap: true },
        vehicle: true,
        m: 0,
        targetSize: 'small',
        mount: '1MT',
        qsu: false,
        gunshield: false,
      }),
      0,
    );
    expect(thRes.trace.some((t) => t.id === 'asl.afv.th.oneManTurret' && Number(t.after) - Number(t.before) === 1)).toBe(true);

    // CE without MA+MG -> 0; CE with firingMaAndMg -> +1.
    const ceState = act(engine, state, { type: 'test.tag', unit: 'hago', tags: { [T3.ce]: true } }).state;
    expect(oneManTurretThDrm(engine.env(ceState), 'hago')).toBe(0);

    const maMgState = act(engine, ceState, { type: 'test.tag', unit: 'hago', tags: { [AFV_SPECIAL_TAG.firingMaAndMg]: true } }).state;
    expect(oneManTurretThDrm(engine.env(maMgState), 'hago')).toBe(1);
  });
});

describe('ASLRB D13.34 / D13.5 & A11.622: Nahverteidigungswaffe (vehicle.sN)', () => {
  it('fires sN in smoke mode when BU (placing dispersed smoke) and enforces BU & once-per-turn limits', () => {
    const { engine, state } = makeSpecialGame(
      [{ id: 'pzj', def: 'ge.pzivj', side: 'ge', hex: 'uG5', tags: { vca: 0, ca: 0 } }],
      { dice: [2, 3] }, // DR 5 + 1 BU DRM = 6 <= 7 (sN7) -> succeeds
    );

    const env0 = engine.env(state);
    expect(sNUsageNumber(env0, 'pzj')).toBe(7);
    expect(nahverteidigungswaffeIllegal(env0, 'pzj', 'ge', 'smoke')).toBeNull();
    // HE mode illegal with no enemy infantry in hex.
    expect(nahverteidigungswaffeIllegal(env0, 'pzj', 'ge', 'he')).toMatch(/enemy/i);

    // CE crew cannot fire sN.
    const ceState = act(engine, state, { type: 'test.tag', unit: 'pzj', tags: { [T3.ce]: true } }).state;
    expect(nahverteidigungswaffeIllegal(engine.env(ceState), 'pzj', 'ge', 'smoke')).toMatch(/Buttoned Up/i);

    // Execute vehicle.sN smoke action.
    const res = act(engine, state, { type: 'vehicle.sN', vehicle: 'pzj', mode: 'smoke' });
    const ev = res.events.find((e) => e.type === 'asl.vehicle.sN')?.payload as VehicleSnEvent | undefined;
    expect(ev).toEqual({
      vehicle: 'pzj',
      side: 'ge',
      hex: 'uG5',
      mode: 'smoke',
      dr: [2, 3],
      drm: 1,
      usageNumber: 7,
      fired: true,
      fp: 0,
      targets: [],
    });

    // Dispersed smoke placed in uG5.
    expect(smoke58Counters(res.state.hexMarkers['uG5'])).toEqual([{ kind: 'smoke', dispersed: true, side: 'ge' }]);
    expect(afvSpecialState(engine.env(res.state)).sNUsed['pzj']).toBe(true);
    expect(res.state.ext[AFV_SPECIAL_EXT]).toBeDefined();

    // Cannot fire sN twice in the same Player Turn.
    expect(nahverteidigungswaffeIllegal(engine.env(res.state), 'pzj', 'ge', 'smoke')).toMatch(/already used/i);
  });

  it('fires sN in HE close-defense mode against own-hex enemy infantry (16 FP, no usage DRM)', () => {
    const { engine, state } = makeSpecialGame(
      [
        { id: 'pzj', def: 'ge.pzivj', side: 'ge', hex: 'uG5', tags: { vca: 0, ca: 0 } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uG5' },
      ],
      { dice: [3, 4] }, // Original DR 7 <= 7 (no BU DRM for HE in CC per D13.3 EXC / A11.622)
    );

    expect(nahverteidigungswaffeIllegal(engine.env(state), 'pzj', 'ge', 'he')).toBeNull();
    const res = act(engine, state, { type: 'vehicle.sN', vehicle: 'pzj', mode: 'he' });
    const ev = res.events.find((e) => e.type === 'asl.vehicle.sN')?.payload as VehicleSnEvent | undefined;
    expect(ev).toEqual({
      vehicle: 'pzj',
      side: 'ge',
      hex: 'uG5',
      mode: 'he',
      dr: [3, 4],
      drm: 0,
      usageNumber: 7,
      fired: true,
      fp: 16,
      targets: ['r1'],
    });
  });
});

describe('ASLRB D14.23: Radioless Solo-Movement TC', () => {
  it('requires NTC for solo mobile radioless AFV, waived when in Platoon Movement or Recalled (D14.22)', () => {
    const { engine, state } = makeSpecialGame(
      [
        { id: 't1', def: 'ru.T34M41', side: 'ge', hex: 'uG5', tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.radioless]: true } },
        { id: 't2', def: 'ru.T34M41', side: 'ge', hex: 'uG6', tags: { vca: 0, ca: 0, [AFV_SPECIAL_TAG.radioless]: true } },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uH5', tags: { vca: 0, ca: 0 } },
      ],
      { startPhase: 'MPh' },
    );

    const env0 = engine.env(state);
    expect(isRadiolessAfv(env0, 't1')).toBe(true);
    expect(isRadiolessAfv(env0, 'pz')).toBe(false);

    // Solo radioless AFV requires NTC equal to crewMorale (8).
    expect(radiolessSoloTcRequired(env0, 't1')).toBe(true);
    expect(radiolessSoloTcNeeded(env0, 't1')).toBe(8);
    expect(env0.query('afv.radiolessSoloTcRequired', { vehicle: 't1' }, false)).toBe(true);
    expect(env0.query('afv.radiolessSoloTcNeeded', { vehicle: 't1' }, null)).toBe(8);

    // Radio-equipped AFV does not require solo TC.
    expect(radiolessSoloTcRequired(env0, 'pz')).toBe(false);
    expect(radiolessSoloTcNeeded(env0, 'pz')).toBeNull();

    // Armor Leader morale overrides crew morale per D3.42.
    const withAl = act(engine, state, {
      type: 'test.tag',
      unit: 't1',
      tags: { [AFV_SPECIAL_TAG.armorLeader]: -1, [AFV_SPECIAL_TAG.armorLeaderMorale]: 9 },
    }).state;
    expect(radiolessSoloTcNeeded(engine.env(withAl), 't1')).toBe(9);

    // Recalled radioless AFV is treated as radio-equipped (D14.22).
    const recalled = act(engine, state, { type: 'test.tag', unit: 't1', tags: { [T3.recall]: true } }).state;
    expect(radiolessSoloTcRequired(engine.env(recalled), 't1')).toBe(false);
    expect(radiolessSoloTcNeeded(engine.env(recalled), 't1')).toBeNull();

    // Once declared in Platoon Movement, solo TC is no longer required.
    const inPlat = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2'] }).state;
    expect(radiolessSoloTcRequired(engine.env(inPlat), 't1')).toBe(false);
    expect(radiolessSoloTcRequired(engine.env(inPlat), 't2')).toBe(false);
    expect(radiolessSoloTcNeeded(engine.env(inPlat), 't1')).toBeNull();
  });
});
