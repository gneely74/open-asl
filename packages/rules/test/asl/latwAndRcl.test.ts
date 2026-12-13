import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
  type ScenarioDef,
} from '../../src';
import {
  ATMM_CC_DRM,
  LATW_RCL_EXT,
  aslLatwRclModule,
  atmmCheckDrm,
  atmmIllegal,
  atmmModifier,
  backblastAttackFp,
  backblastRequired,
  evaluateBackblast,
  hasBackblast,
  latwRclState,
  molotovProjectorCheck,
  piatRules,
  rclConcealmentLoss,
  type AtmmEvent,
  type LatwBackblastEvent,
} from '../../src/asl/latwAndRcl';
import { sk1CoreModules } from '../../src/sk1';
import { T, isPinned } from '../../src/sk1/status';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T3 } from '../../src/sk3/status';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const GE_VS_RU_1944: Partial<ScenarioDef> = {
  date: 'July 1944',
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3, san: 0 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 0 },
  ],
};

const GE_VS_RU_1943: Partial<ScenarioDef> = {
  date: 'August 1943',
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3, san: 0 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3, san: 0 },
  ],
};

function makeLatwGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    scenario?: Partial<ScenarioDef>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      // Ground/upper stone building (uK4), Factory (uL4), Rubble (uM4), Cave (uN4), Hill level 1 (uO4)
      uK4: { terrain: 'building-stone', buildingId: 'B1', building: { upper: 1, stairwell: 'inherent' } },
      uL4: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'] },
      uM4: { terrain: 'rubble-stone' },
      uN4: { terrain: 'open', features: ['cave'] },
      uO4: { terrain: 'open', elevation: 1 },
      uO5: { terrain: 'open', elevation: 0 },
      uP4: { terrain: 'open', elevation: 2 },
    },
    scenario: opts.scenario ?? GE_VS_RU_1944,
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

describe('ASLRB C13.8 / C13.81: Backblast detection, FP, Case C3 DRM, and latw.backblast query', () => {
  it('classifies backblast weapons vs non-backblast weapons and computes building/pillbox/open-ground consequences', () => {
    expect(hasBackblast('BAZ')).toBe(true);
    expect(hasBackblast('PSK')).toBe(true);
    expect(hasBackblast('PF')).toBe(true);
    expect(hasBackblast('PFk')).toBe(true);
    expect(hasBackblast('RCL')).toBe(true);
    expect(hasBackblast('PIAT')).toBe(false);
    expect(hasBackblast('ATR')).toBe(false);
    expect(hasBackblast('MOL-P')).toBe(false);

    // Desperation backblast IFT FP (C13.81: 1 FP column on IFT using colored dr; 0 when non-Desperation or non-backblast)
    expect(backblastAttackFp('BAZ', true)).toBe(1);
    expect(backblastAttackFp('PSK', true)).toBe(1);
    expect(backblastAttackFp('PF', true)).toBe(1);
    expect(backblastAttackFp('RCL', true)).toBe(1);
    expect(backblastAttackFp('BAZ', false)).toBe(0);
    expect(backblastAttackFp('PIAT', true)).toBe(0);
    expect(backblastAttackFp('ATR', true)).toBe(0);

    const { engine, state } = makeLatwGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    // Restrictive enclosed Locations require backblast handling; Open Ground, Factory, Rooftop do not
    expect(backblastRequired(env, 'uK4', 'BAZ')).toBe(true);
    expect(backblastRequired(env, 'uK4:1', 'PSK')).toBe(true);
    expect(backblastRequired(env, 'uM4', 'PF')).toBe(true);
    expect(backblastRequired(env, 'uN4', 'BAZ')).toBe(true);
    expect(backblastRequired(env, 'uK4:pb', 'BAZ')).toBe(true);
    expect(backblastRequired(env, 'uK4:sewer', 'PSK')).toBe(true);
    expect(backblastRequired(env, 'uL4', 'BAZ')).toBe(false); // Factory exempt (C13.8)
    expect(backblastRequired(env, 'uK4:roof', 'BAZ')).toBe(false); // Rooftop exempt (C13.8)
    expect(backblastRequired(env, 'uJ4', 'BAZ')).toBe(false); // Open ground
    expect(backblastRequired(env, 'uK4', 'PIAT')).toBe(false); // PIAT has no backblast

    // Ground-level building: choice between +2 Case C3 TH DRM (non-Desperation) or 1 FP Desperation
    const bldgChoice = env.query(
      'latw.backblast',
      { loc: 'uK4', weaponKind: 'BAZ', desperation: false },
      evaluateBackblast(env, 'uJ4', 'ATR'),
    );
    expect(bldgChoice).toMatchObject({
      hasBackblast: true,
      required: true,
      canAvoidWithCaseC3: true,
      desperation: false,
      thDrm: 2,
      fp: 0,
    });

    const bldgDesp = env.query(
      'latw.backblast',
      { loc: 'uK4', weaponKind: 'PSK', desperation: true },
      evaluateBackblast(env, 'uJ4', 'ATR'),
    );
    expect(bldgDesp).toMatchObject({
      hasBackblast: true,
      required: true,
      desperation: true,
      thDrm: 0,
      fp: 1,
    });

    // Pillbox / upper level / sewer: Desperation mandatory even when desperation=false is requested
    const pillboxRes = env.query(
      'latw.backblast',
      { loc: 'uK4:pb', weaponKind: 'BAZ', desperation: false },
      evaluateBackblast(env, 'uJ4', 'ATR'),
    );
    expect(pillboxRes).toMatchObject({
      required: true,
      canAvoidWithCaseC3: false,
      desperation: true,
      thDrm: 0,
      fp: 1,
    });

    // Open ground: no backblast penalty
    const openRes = env.query(
      'latw.backblast',
      { loc: 'uJ4', weaponKind: 'BAZ' },
      evaluateBackblast(env, 'uJ4', 'ATR'),
    );
    expect(openRes).toMatchObject({
      hasBackblast: true,
      required: false,
      desperation: false,
      thDrm: 0,
      fp: 0,
    });

    // Reducer records asl.latw.backblast events in state.ext[LATW_RCL_EXT]
    const bbEvent: LatwBackblastEvent = {
      weaponKind: 'PSK',
      loc: 'uK4',
      desperation: true,
      fp: 1,
      thDrm: 0,
      flameCheck: true,
    };
    const nextState = engine.applyEvents(state, [{ type: 'asl.latw.backblast', payload: bbEvent }]);
    expect(latwRclState(engine.env(nextState)).backblastLog).toEqual([bbEvent]);
    expect(nextState.ext[LATW_RCL_EXT]).toBeDefined();
  });
});

describe('ASLRB C13.6: PIAT no-backblast, height restriction (C13.61), and SMC usage (C13.62)', () => {
  it('enforces max range 3, forbids firing 1+ levels lower at same/adjacent hex, and allows SMC at full effect', () => {
    const { engine, state } = makeLatwGame(
      [
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uK4:1' },
        { id: 'ldr', def: 'br.L91', side: 'br', hex: 'uO4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uY1' },
      ],
      { scenario: GE_VS_BR },
    );
    const env = engine.env(state);

    // Firing from level 1 building (uK4:1) at same-hex ground level (uK4) -> illegal (C13.61)
    const sameHexLower = piatRules(env, 'b1', 'uK4');
    expect(sameHexLower.canFire).toBe(false);
    expect(sameHexLower.hasBackblast).toBe(false);
    expect(sameHexLower.reason).toMatch(/C13\.61/i);

    // Firing from level 1 hill (uO4) at adjacent level 0 hex (uO5) -> illegal (C13.61)
    const adjLower = piatRules(env, 'ldr', 'uO5');
    expect(adjLower.canFire).toBe(false);
    expect(adjLower.isSmcFirer).toBe(true);
    expect(adjLower.smcPenaltyDrm).toBe(0);
    expect(adjLower.selfLeadershipApplies).toBe(false);
    expect(adjLower.breakdownNumber).toBe(10);
    expect(adjLower.reason).toMatch(/C13\.61/i);

    // Firing from level 1 hill (uO4) at level 2 hill (uP4, adjacent, higher) -> legal
    const adjHigher = piatRules(env, 'ldr', 'uP4');
    expect(adjHigher.canFire).toBe(true);
    expect(adjHigher.reason).toBeNull();

    // Firing at range 2 to lower level (uM5) -> legal (C13.61 only restricts same/adjacent hex)
    const range2Lower = piatRules(env, 'ldr', 'uM5');
    expect(range2Lower.canFire).toBe(true);
    expect(range2Lower.range).toBe(2);

    // Beyond max range 3 -> illegal (C13.6)
    const outOfRange = piatRules(env, 'ldr', 'uK4');
    expect(outOfRange.canFire).toBe(false);
    expect(outOfRange.reason).toMatch(/maximum range/i);
  });
});

describe('ASLRB C12: Recoilless Rifle (RCL) backblast & mandatory concealment loss (C12.22)', () => {
  it('forfeits concealment whenever any Good Order enemy ground unit has LOS, and preserves it when none can see', () => {
    // Case 1: Good Order enemy ground unit in clear LOS (even at long range) -> loses concealment
    const g1 = makeLatwGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uJ2' },
      { id: 'rcl', def: 'ge.AT75L', side: 'ge', heldBy: 'crew' },
      { id: 'enemy', def: 'ru.447', side: 'ru', hex: 'uT2' },
    ]);
    const resSeen = rclConcealmentLoss(g1.engine.env(g1.state), 'rcl');
    expect(resSeen.losesConcealment).toBe(true);
    expect(resSeen.createsBackblastZone).toBe(true);
    expect(resSeen.flameCheckOnOriginal11).toBe(true);
    expect(resSeen.affectedUnits).toEqual(['rcl', 'crew']);
    expect(resSeen.spottedBy).toEqual(['enemy']);

    // Case 2: Only enemy unit is broken (not Good Order) -> does not cause C12.22 concealment loss
    const g2 = makeLatwGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uJ2' },
      { id: 'rcl', def: 'ge.AT75L', side: 'ge', heldBy: 'crew' },
      { id: 'enemy', def: 'ru.447', side: 'ru', hex: 'uT2', tags: { [T.broken]: true } },
    ]);
    const resBroken = rclConcealmentLoss(g2.engine.env(g2.state), 'rcl');
    expect(resBroken.losesConcealment).toBe(false);
    expect(resBroken.spottedBy).toEqual([]);

    // Case 3: LOS blocked by building/hills (uJ4 -> uT4) -> does not lose concealment
    const g3 = makeLatwGame([
      { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uJ4' },
      { id: 'rcl', def: 'ge.AT75L', side: 'ge', heldBy: 'crew' },
      { id: 'enemy', def: 'ru.447', side: 'ru', hex: 'uT4' },
    ]);
    const resBlocked = rclConcealmentLoss(g3.engine.env(g3.state), 'rcl');
    expect(resBlocked.losesConcealment).toBe(false);
    expect(resBlocked.spottedBy).toEqual([]);
  });
});

describe('ASLRB C13.5: Molotov Projector range, elevation restriction, and combat effects', () => {
  it('enforces range 1–2, elevation difference <= range, no backblast, and malfunction/effect stats', () => {
    const { engine, state } = makeLatwGame([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uO5' },
      { id: 'molp', def: 'ru.ATR', side: 'ru', heldBy: 'r1' },
      { id: 'molpMalf', def: 'ru.ATR', side: 'ru', heldBy: 'r1', tags: { [T.malf]: true } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    // Legal shot at range 1, elevation diff 1 (uO5 level 0 -> uO4 level 1)
    const ok1 = molotovProjectorCheck(env, 'molp', 'uO4');
    expect(ok1).toMatchObject({
      canFire: true,
      reason: null,
      range: 1,
      elevationDiff: 1,
      hasBackblast: false,
      afvBasicTk: 6,
      unarmoredKillNumber: 9,
      infantryHeFp: 4,
      placesDispersedSmoke: true,
      flameCheckOnHit: true,
      malfDr: 11,
      elimFlameDr: 12,
    });

    // Legal shot at range 2 (uO5 -> uM5)
    const ok2 = molotovProjectorCheck(env, 'molp', 'uM5');
    expect(ok2.canFire).toBe(true);
    expect(ok2.range).toBe(2);

    // Illegal: range 0 (same hex)
    const tooClose = molotovProjectorCheck(env, 'molp', 'uO5');
    expect(tooClose.canFire).toBe(false);
    expect(tooClose.reason).toMatch(/1–2/);

    // Illegal: range 3 (beyond max range 2)
    const tooFar = molotovProjectorCheck(env, 'molp', 'uL5');
    expect(tooFar.canFire).toBe(false);
    expect(tooFar.reason).toMatch(/1–2/);

    // Illegal: elevation difference (2) exceeds range (1) (uO5 level 0 -> uP4 level 2)
    const tooSteep = molotovProjectorCheck(env, 'molp', 'uP4');
    expect(tooSteep.canFire).toBe(false);
    expect(tooSteep.reason).toMatch(/C13\.51/i);

    // Illegal: malfunctioned weapon
    const malf = molotovProjectorCheck(env, 'molpMalf', 'uO4');
    expect(malf.canFire).toBe(false);
    expect(malf.reason).toMatch(/malfunctioned/i);
  });
});

describe('ASLRB C13.7: ATMM action (latw.atmm) availability check (pass/fail/pin) & CC bonus', () => {
  it('places ATMM on dr <= 3 (applying -3 cc.drm), fails cleanly on dr 4–5, and pins on Original 6', () => {
    expect(atmmModifier()).toEqual({ ccDrm: -3, malfOriginalDr: 12, pinCcvPenalty: -1 });

    // 1) Pass (dr 2 <= 3): placed, grants -3 CC DRM via cc.drm query
    const gPass = makeLatwGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ4' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uJ4' },
      ],
      { startPhase: 'CCPh', dice: [2] },
    );
    const resPass = act(gPass.engine, gPass.state, { type: 'latw.atmm', side: 'ge', unit: 'g1', vehicle: 't34' });
    const evPass = resPass.events.find((e) => e.type === 'asl.latw.atmm')?.payload as AtmmEvent | undefined;
    expect(evPass).toMatchObject({
      unit: 'g1',
      vehicle: 't34',
      dr: 2,
      drm: 0,
      final: 2,
      outcome: 'placed',
      ccDrm: ATMM_CC_DRM,
    });
    expect(latwRclState(gPass.engine.env(resPass.state)).atmmPlaced['g1']).toEqual({ vehicle: 't34', ccDrm: -3 });
    expect(
      gPass.engine.env(resPass.state).query('cc.drm', { hex: 'uJ4', attackers: ['g1'], targets: ['t34'], side: 'ge' }, 0),
    ).toBe(-3);

    // 2) Fail (dr 4, no ATMM available, unit remains unpinned)
    const gFail = makeLatwGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ4' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uJ4' },
      ],
      { startPhase: 'CCPh', dice: [4] },
    );
    const resFail = act(gFail.engine, gFail.state, { type: 'latw.atmm', side: 'ge', unit: 'g1', vehicle: 't34' });
    const evFail = resFail.events.find((e) => e.type === 'asl.latw.atmm')?.payload as AtmmEvent | undefined;
    expect(evFail).toMatchObject({ dr: 4, final: 4, outcome: 'none', ccDrm: 0 });
    expect(isPinned(resFail.state.pieces['g1']!)).toBe(false);

    // 3) Original 6: pins unit (even if berserk)
    const gPin = makeLatwGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ4', tags: { berserk: true } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uJ4' },
      ],
      { startPhase: 'CCPh', dice: [6] },
    );
    const resPin = act(gPin.engine, gPin.state, { type: 'latw.atmm', side: 'ge', unit: 'g1', vehicle: 't34' });
    const evPin = resPin.events.find((e) => e.type === 'asl.latw.atmm')?.payload as AtmmEvent | undefined;
    expect(evPin).toMatchObject({ dr: 6, outcome: 'pinned', ccDrm: 0 });
    expect(isPinned(resPin.state.pieces['g1']!)).toBe(true);

    // 4) ATMM Check drm: HS +1, SMC +2, CX +1, vs non-armored vehicle +1
    const gDrm = makeLatwGame(
      [
        { id: 'hs', def: 'ge.247', side: 'ge', hex: 'uJ4', tags: { [T.cx]: true } },
        { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uJ4' },
        { id: 'trk', def: 'ge.truck', side: 'ru', hex: 'uJ4' },
      ],
      { startPhase: 'CCPh' },
    );
    const envDrm = gDrm.engine.env(gDrm.state);
    expect(atmmCheckDrm(envDrm, 'hs', 'trk').drm).toBe(3); // +1 HS, +1 CX, +1 unarmored
    expect(atmmCheckDrm(envDrm, 'ldr', 'trk').drm).toBe(3); // +2 SMC, +1 unarmored
  });
});

describe('ASLRB C13.7: Illegal ATMM refusals', () => {
  it('refuses pre-1944 scenarios, non-German units, wrong phase, different hex, broken/pinned units, wrecks, and wagons', () => {
    // Pre-1944 scenario (1943) -> illegal per C13.7 ("during or after 1944")
    const g1943 = makeLatwGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ4' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uJ4' },
      ],
      { scenario: GE_VS_RU_1943, startPhase: 'CCPh' },
    );
    expect(atmmIllegal(g1943.engine.env(g1943.state), 'g1', 't34', 'ge')).toMatch(/1944/);

    // Wrong phase (PFPh) -> illegal
    const gPfph = makeLatwGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ4' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uJ4' },
      ],
      { startPhase: 'PFPh' },
    );
    expect(atmmIllegal(gPfph.engine.env(gPfph.state), 'g1', 't34', 'ge')).toMatch(/CCPh|MPh/);

    // Various unit/target illegality checks in CCPh (1944)
    const g = makeLatwGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ4' },
        { id: 'gBroken', def: 'ge.467', side: 'ge', hex: 'uJ4', tags: { [T.broken]: true } },
        { id: 'gPinned', def: 'ge.467', side: 'ge', hex: 'uJ4', tags: { [T.pinned]: true } },
        { id: 'gFar', def: 'ge.467', side: 'ge', hex: 'uJ5' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uJ4' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uJ4' },
        { id: 'wreck', def: 'ru.T34M43', side: 'ru', hex: 'uJ4', tags: { [T3.wreck]: true } },
        { id: 'wagon', def: 'ge.truck', side: 'ru', hex: 'uJ4', tags: { wagon: true } },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uJ4' },
      ],
      { startPhase: 'CCPh', dice: [2] },
    );
    const env = g.engine.env(g.state);

    expect(atmmIllegal(env, 'r1', 'pz', 'ru')).toMatch(/German/i);
    expect(atmmIllegal(env, 'gBroken', 't34', 'ge')).toMatch(/broken/i);
    expect(atmmIllegal(env, 'gPinned', 't34', 'ge')).toMatch(/pinned/i);
    expect(atmmIllegal(env, 'gFar', 't34', 'ge')).toMatch(/same hex/i);
    expect(atmmIllegal(env, 'g1', 'wreck', 'ge')).toMatch(/wreck/i);
    expect(atmmIllegal(env, 'g1', 'wagon', 'ge')).toMatch(/wagon|motorcycle/i);
    expect(atmmIllegal(env, 'g1', 'pz', 'ge')).toMatch(/friendly/i);

    // Duplicate ATMM attempt by same unit in the same phase is refused
    const afterFirst = act(g.engine, g.state, { type: 'latw.atmm', side: 'ge', unit: 'g1', vehicle: 't34' });
    expect(atmmIllegal(g.engine.env(afterFirst.state), 'g1', 't34', 'ge')).toMatch(/already made/i);
  });
});
