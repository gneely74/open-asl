import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type CounterDef,
  type ScenarioDef,
} from '../../src';
import {
  DARE_DEATH_DECLARED_EVENT,
  DARE_DEATH_TAG,
  PTO_NATIONALITIES_EXT,
  TH_HERO_CREATED_EVENT,
  TH_HERO_TAG,
  aslPtoNationalitiesModule,
  chineseCapabilities,
  dareDeathIllegal,
  isChinese,
  isJapaneseUnit,
  isRedChinese,
  isUsmc,
  japaneseHthCcAllowed,
  japaneseStepReduction,
  ptoNationalitiesState,
  thHeroIllegal,
  usmcCapabilities,
  type DareDeathEvent,
  type ThHeroEvent,
} from '../../src/asl/ptoNationalities';
import { FANATIC } from '../../src/asl/fanatic';
import { STEALTHY } from '../../src/asl/stealth';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const PTO_COUNTERS: Record<string, CounterDef> = {
  // Japanese (G1)
  'ja.448': {
    id: 'ja.448',
    nationality: 'ja',
    kind: 'squad',
    quality: 'E',
    fp: 4,
    range: 4,
    morale: 8,
    brokenMorale: 8,
    selfRally: false,
    assaultFire: false,
    elrExempt: true,
    noBrokenSide: true,
    stepTo: 'ja.348',
    reducesTo: 'ja.238h',
  },
  'ja.348': {
    id: 'ja.348',
    nationality: 'ja',
    kind: 'squad',
    quality: 'E',
    fp: 3,
    range: 4,
    morale: 8,
    brokenMorale: 8,
    selfRally: false,
    assaultFire: false,
    elrExempt: true,
    noBrokenSide: true,
    fullOf: 'ja.448',
    reducesTo: 'ja.238h',
  },
  'ja.238h': {
    id: 'ja.238h',
    nationality: 'ja',
    kind: 'hs',
    quality: 'E',
    fp: 2,
    range: 3,
    morale: 8,
    brokenMorale: 8,
    selfRally: false,
    assaultFire: false,
    elrExempt: true,
  },
  'ja.447': {
    id: 'ja.447',
    nationality: 'ja',
    kind: 'squad',
    quality: '1',
    fp: 4,
    range: 4,
    morale: 7,
    brokenMorale: 7,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
    noBrokenSide: true,
    stepTo: 'ja.347',
    reducesTo: 'ja.237h',
  },
  'ja.347': {
    id: 'ja.347',
    nationality: 'ja',
    kind: 'squad',
    quality: '1',
    fp: 3,
    range: 4,
    morale: 7,
    brokenMorale: 7,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
    noBrokenSide: true,
    fullOf: 'ja.447',
    reducesTo: 'ja.237h',
  },
  'ja.237h': {
    id: 'ja.237h',
    nationality: 'ja',
    kind: 'hs',
    quality: '1',
    fp: 2,
    range: 3,
    morale: 7,
    brokenMorale: 7,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
  },
  'ja.hero': {
    id: 'ja.hero',
    nationality: 'ja',
    kind: 'leader',
    morale: 9,
    brokenMorale: 9,
    leadership: 0,
    selfRally: true,
    noBrokenSide: true,
    hero: { fp: 1, range: 4 },
  },
  'ja.DC': {
    id: 'ja.DC',
    nationality: 'ja',
    kind: 'sw',
    type: 'DC',
    fp: 30,
    range: 1,
    x: 12,
    pp: 1,
  },
  // USMC (G17)
  'am.768': {
    id: 'am.768',
    nationality: 'am',
    kind: 'squad',
    quality: 'E',
    fp: 7,
    range: 6,
    morale: 8,
    brokenMorale: 8,
    smoke: 3,
    selfRally: false,
    assaultFire: true,
    sprayingFire: true,
    elrExempt: true,
    reducesTo: 'am.348h',
  },
  'am.668': {
    id: 'am.668',
    nationality: 'am',
    kind: 'squad',
    quality: 'E',
    fp: 6,
    range: 6,
    morale: 8,
    brokenMorale: 8,
    smoke: 3,
    selfRally: false,
    assaultFire: true,
    sprayingFire: true,
    elrExempt: true,
    reducesTo: 'am.348h',
  },
  'am.558r': {
    id: 'am.558r',
    nationality: 'am',
    kind: 'squad',
    quality: 'E',
    fp: 5,
    range: 5,
    morale: 8,
    brokenMorale: 8,
    smoke: 3,
    selfRally: false,
    assaultFire: true,
    elrExempt: true,
    raider: true,
    reducesTo: 'am.238rh',
  },
  'am.558p': {
    id: 'am.558p',
    nationality: 'am',
    kind: 'squad',
    quality: 'E',
    fp: 5,
    range: 5,
    morale: 8,
    brokenMorale: 8,
    smoke: 3,
    selfRally: false,
    assaultFire: true,
    elrExempt: true,
    reducesTo: 'am.238ph',
  },
  'am.666': {
    id: 'am.666',
    nationality: 'am',
    kind: 'squad',
    quality: '1',
    fp: 6,
    range: 6,
    morale: 6,
    brokenMorale: 7,
    smoke: 2,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
  },
  // Enemy AFV and unarmored truck for T-H Hero tests
  'am.sherman': {
    id: 'am.sherman',
    nationality: 'am',
    kind: 'vehicle',
    name: 'M4A2 Sherman',
    tracked: true,
    mp: 14,
    groundPressure: 'normal',
    af: {
      hull: { front: 8, side: 4, rear: 4 },
      turret: { front: 11, side: 6, rear: 6 },
    },
    turret: 'T',
    targetSize: 'normal',
    mg: { bmg: 4, cmg: 4, aamg: 4 },
    ceDrm: 2,
    crewMorale: 7,
    cvp: 6,
  },
  'am.truck': {
    id: 'am.truck',
    nationality: 'am',
    kind: 'vehicle',
    name: '2.5-ton Truck',
    tracked: false,
    mp: 16,
    groundPressure: 'high',
    unarmored: true,
    af: {
      hull: { front: 0, side: 0, rear: 0 },
      turret: { front: 0, side: 0, rear: 0 },
    },
    turret: 'NT',
    targetSize: 'normal',
    mg: {},
    ceDrm: 0,
    crewMorale: 6,
    cvp: 2,
  },
  // Chinese (G18)
  'cn.447': {
    id: 'cn.447',
    nationality: 'cn',
    kind: 'squad',
    quality: 'E',
    fp: 4,
    range: 4,
    morale: 7,
    brokenMorale: 7,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
    reducesTo: 'cn.237h',
  },
  'cn.337': {
    id: 'cn.337',
    nationality: 'cn',
    kind: 'squad',
    quality: '1',
    fp: 3,
    range: 3,
    morale: 7,
    brokenMorale: 6,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
    reducesTo: 'cn.127h',
  },
  'cn.537': {
    id: 'cn.537',
    nationality: 'cn',
    kind: 'squad',
    quality: 'E',
    fp: 5,
    range: 3,
    morale: 7,
    brokenMorale: 7,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
  },
  'cn.127h': {
    id: 'cn.127h',
    nationality: 'cn',
    kind: 'hs',
    quality: '1',
    fp: 1,
    range: 2,
    morale: 7,
    brokenMorale: 6,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
  },
  'rc.337': {
    id: 'rc.337',
    nationality: 'rc',
    kind: 'squad',
    quality: '1',
    fp: 3,
    range: 3,
    morale: 7,
    brokenMorale: 6,
    selfRally: false,
    assaultFire: false,
    elrExempt: false,
  },
};

const JA_VS_AM_SCENARIO: Partial<ScenarioDef> = {
  firstSide: 'ja',
  date: 'November 1944',
  sides: [
    { side: 'ja', name: 'Japanese', nationality: 'ja', elr: 4 },
    { side: 'am', name: 'USMC', nationality: 'am', elr: 4 },
  ],
};

const CN_VS_JA_SCENARIO: Partial<ScenarioDef> = {
  firstSide: 'cn',
  date: 'May 1943',
  sides: [
    { side: 'cn', name: 'Chinese', nationality: 'cn', elr: 3 },
    { side: 'ja', name: 'Japanese', nationality: 'ja', elr: 4 },
  ],
};

function makePtoGame(
  pieces: PieceSpec[],
  opts: {
    scenario?: Partial<ScenarioDef>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: {
      uC3: { terrain: 'open' },
      uC4: { terrain: 'open' },
      uC5: { terrain: 'open' },
      uC6: { terrain: 'open' },
      uC7: { terrain: 'open' },
      uC8: { terrain: 'open' },
      uC9: { terrain: 'open' },
      uC10: { terrain: 'open' },
      uL3: { terrain: 'open' },
    },
    scenario: opts.scenario ?? JA_VS_AM_SCENARIO,
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    counters: PTO_COUNTERS,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

describe('asl.ptoNationalities (ASLRB G1, G17–G18)', () => {
  it('exports module metadata, state accessor, and nationality predicates', () => {
    expect(PTO_NATIONALITIES_EXT).toBe('asl.ptoNationalities');
    expect(TH_HERO_TAG).toBe('thHero');
    expect(DARE_DEATH_TAG).toBe('dareDeath');
    expect(aslPtoNationalitiesModule.id).toBe(PTO_NATIONALITIES_EXT);
    expect(aslPtoNationalitiesModule.ref).toBe('ASLRB G1, G17–G18');

    const { engine, state } = makePtoGame([
      { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC3' },
      { id: 'usmc1', def: 'am.768', side: 'am', hex: 'uC4' },
      { id: 'army1', def: 'am.666', side: 'am', hex: 'uC5' },
      { id: 'gmd1', def: 'cn.337', side: 'am', hex: 'uC6' },
      { id: 'red1', def: 'rc.337', side: 'am', hex: 'uC7' },
    ]);
    const env = engine.env(state);

    expect(ptoNationalitiesState(env).thHeroesCreated).toEqual([]);
    expect(ptoNationalitiesState(env).dareDeathUnits).toEqual([]);

    expect(isJapaneseUnit(env, state.pieces['ja1']!)).toBe(true);
    expect(isJapaneseUnit(env, state.pieces['usmc1']!)).toBe(false);

    expect(isUsmc(env, state.pieces['usmc1']!)).toBe(true);
    expect(isUsmc(env, state.pieces['army1']!)).toBe(false);

    expect(isChinese(env, state.pieces['gmd1']!)).toBe(true);
    expect(isRedChinese(env, state.pieces['gmd1']!)).toBe(false);
    expect(isChinese(env, state.pieces['red1']!)).toBe(true);
    expect(isRedChinese(env, state.pieces['red1']!)).toBe(true);
  });

  it('G1.11–G1.12 Japanese Step Reduction: Full → Stripe → Half-Squad → eliminated', () => {
    const { engine, state } = makePtoGame([
      { id: 'full', def: 'ja.448', side: 'ja', hex: 'uC3' },
      { id: 'striped', def: 'ja.348', side: 'ja', hex: 'uC4' },
      { id: 'hs', def: 'ja.238h', side: 'ja', hex: 'uC5' },
      { id: 'us', def: 'am.666', side: 'am', hex: 'uC6' },
    ]);
    const env = engine.env(state);

    const rFull = japaneseStepReduction(env, state.pieces['full']!);
    expect(rFull.applicable).toBe(true);
    expect(rFull.stage).toBe('full');
    expect(rFull.outcome).toBe('stripe');
    expect(rFull.nextDefId).toBe('ja.348');
    expect(rFull.staysUnbroken).toBe(true);
    expect(rFull.retainsStatus).toBe(true);

    const rStriped = japaneseStepReduction(env, state.pieces['striped']!);
    expect(rStriped.applicable).toBe(true);
    expect(rStriped.stage).toBe('reduced');
    expect(rStriped.outcome).toBe('halfSquad');
    expect(rStriped.nextDefId).toBe('ja.238h');
    expect(rStriped.staysUnbroken).toBe(true);

    const rHs = japaneseStepReduction(env, state.pieces['hs']!);
    expect(rHs.applicable).toBe(true);
    expect(rHs.stage).toBe('hs');
    expect(rHs.outcome).toBe('eliminate');
    expect(rHs.nextDefId).toBeNull();
    expect(rHs.staysUnbroken).toBe(false);

    const rUs = japaneseStepReduction(env, state.pieces['us']!);
    expect(rUs.applicable).toBe(false);
    expect(rUs.outcome).toBe('na');
  });

  it('G1.64 Japanese Hand-to-Hand CC: allowed for unbroken/unpinned Japanese and grants -1 CC DRM', () => {
    const { engine, state } = makePtoGame(
      [
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC3' },
        { id: 'us1', def: 'am.666', side: 'am', hex: 'uC3' },
      ],
      { startPhase: 'CCPh' },
    );
    const env = engine.env(state);

    expect(japaneseHthCcAllowed(env, 'ja')).toBe(true);
    expect(japaneseHthCcAllowed(env, 'ja', 'uC3')).toBe(true);
    expect(japaneseHthCcAllowed(env, 'am')).toBe(false);

    const ccDrm = env.query(
      'cc.drm',
      { hex: 'uC3', attackers: ['ja1'], targets: ['us1'], side: 'ja' },
      0,
    );
    expect(ccDrm).toBe(-1);

    // Pinned Japanese squad cannot invoke H-t-H CC
    const pinnedGame = makePtoGame(
      [
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC3', tags: { pinned: true } },
        { id: 'us1', def: 'am.666', side: 'am', hex: 'uC3' },
      ],
      { startPhase: 'CCPh' },
    );
    const pinnedEnv = pinnedGame.engine.env(pinnedGame.state);
    expect(japaneseHthCcAllowed(pinnedEnv, 'ja', 'uC3')).toBe(false);
  });

  it('G1.42 Tank-Hunter Hero: pto.thHero creates T-H Hero with ATMM, 8 MF, impervious to pins on dr <= 3', () => {
    const { engine, state } = makePtoGame(
      [
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC3' },
        { id: 'tank1', def: 'am.sherman', side: 'am', hex: 'uC6' },
      ],
      { startPhase: 'MPh', dice: [2] },
    );

    const res = act(engine, state, {
      type: 'pto.thHero',
      unit: 'ja1',
      targetVehicle: 'tank1',
    });
    const ev = res.events.find((e) => e.type === TH_HERO_CREATED_EVENT);
    expect(ev).toBeDefined();
    const payload = ev!.payload as ThHeroEvent;
    expect(payload.created).toBe(true);
    expect(payload.dr).toBe(2);
    expect(payload.finalDr).toBe(2);
    expect(payload.heroId).toBeTruthy();
    expect(payload.hasAtmm).toBe(true);
    expect(payload.mfAllowance).toBe(8);
    expect(payload.pinExempt).toBe(true);

    const hero = res.state.pieces[payload.heroId!]!;
    expect(hero).toBeDefined();
    expect(hero.tags[TH_HERO_TAG]).toBe(true);
    expect(hero.tags['atmm']).toBe(true);
    expect(hero.tags['mf']).toBe(8);
    expect(hero.tags['pinExempt']).toBe(true);
    expect(hero.tags['targetVehicle']).toBe('tank1');

    const ptoState = ptoNationalitiesState(engine.env(res.state));
    expect(ptoState.thHeroesCreated).toHaveLength(1);
    expect(ptoState.thHeroAttemptsThisPhase).toContain('ja1');
  });

  it('G1.42 Tank-Hunter Hero: illegal refusals (non-Japanese, >8 hexes, unarmored target, pinned, wrong phase)', () => {
    const { engine, state } = makePtoGame(
      [
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC3' },
        { id: 'jaPin', def: 'ja.447', side: 'ja', hex: 'uC4', tags: { pinned: true } },
        { id: 'us1', def: 'am.666', side: 'am', hex: 'uC5' },
        { id: 'tankNear', def: 'am.sherman', side: 'am', hex: 'uC6' },
        { id: 'tankFar', def: 'am.sherman', side: 'am', hex: 'uL3' },
        { id: 'truck', def: 'am.truck', side: 'am', hex: 'uC7' },
      ],
      { startPhase: 'MPh' },
    );
    const env = engine.env(state);

    // Legal baseline
    expect(thHeroIllegal(env, 'ja1', 'tankNear', 'ja')).toBeNull();
    // Non-Japanese unit
    expect(thHeroIllegal(env, 'us1', 'tankNear', 'am')).toMatch(/Only Japanese/);
    // Pinned Japanese unit
    expect(thHeroIllegal(env, 'jaPin', 'tankNear', 'ja')).toMatch(/Fire, Pin, or TI/);
    // Target > 8 hexes away
    expect(thHeroIllegal(env, 'ja1', 'tankFar', 'ja')).toMatch(/max 8/);
    // Unarmored truck is not an AFV
    expect(thHeroIllegal(env, 'ja1', 'truck', 'ja')).toMatch(/active enemy AFV/);

    // Wrong phase (PFPh)
    const pfph = makePtoGame(
      [
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC3' },
        { id: 'tankNear', def: 'am.sherman', side: 'am', hex: 'uC6' },
      ],
      { startPhase: 'PFPh' },
    );
    expect(thHeroIllegal(pfph.engine.env(pfph.state), 'ja1', 'tankNear', 'ja')).toMatch(/not allowed in PFPh/);
  });

  it('G17 U.S.M.C. capabilities: 7-6-8 / 6-6-8 Assault & Spraying Fire, ELR 5, 60mm MTR OBA, Stealthy Raiders', () => {
    const { engine, state } = makePtoGame([
      { id: 'm768', def: 'am.768', side: 'am', hex: 'uC3' },
      { id: 'm668', def: 'am.668', side: 'am', hex: 'uC4' },
      { id: 'raider', def: 'am.558r', side: 'am', hex: 'uC5' },
      { id: 'para', def: 'am.558p', side: 'am', hex: 'uC6' },
      { id: 'army', def: 'am.666', side: 'am', hex: 'uC7' },
    ]);
    const env = engine.env(state);

    const c768 = usmcCapabilities(env, state.pieces['m768']!);
    expect(c768.isUsmc).toBe(true);
    expect(c768.elite).toBe(true);
    expect(c768.elr).toBe(5);
    expect(c768.noDisruption).toBe(true);
    expect(c768.assaultFire).toBe(true);
    expect(c768.sprayingFire).toBe(true);
    expect(c768.mortar60mmOba).toBe(true);
    expect(c768.freeSetupDeploy).toBe(true);
    expect(c768.leaderlessDeployNtc).toBe(true);

    // ELR query override for USMC
    expect(env.query('unit.elr', { unit: 'm768' }, 3)).toBe(5);

    const c668 = usmcCapabilities(env, state.pieces['m668']!);
    expect(c668.assaultFire).toBe(true);
    expect(c668.sprayingFire).toBe(true);
    expect(c668.freeSetupDeploy).toBe(false);

    const cRaider = usmcCapabilities(env, state.pieces['raider']!);
    expect(cRaider.stealthyRaider).toBe(true);
    expect(env.query('cc.ambushDrm', { hex: 'uC5', side: 'am', units: ['raider'] }, 0)).toBe(-1);

    const cPara = usmcCapabilities(env, state.pieces['para']!);
    expect(cPara.paramarine).toBe(true);

    const cArmy = usmcCapabilities(env, state.pieces['army']!);
    expect(cArmy.isUsmc).toBe(false);
    expect(cArmy.mortar60mmOba).toBe(false);
  });

  it('G18 Chinese capabilities: G.M.D. vs Red Chinese (Commissars, Human Wave, Temporary Crews, No Quarter)', () => {
    const { engine, state } = makePtoGame(
      [
        { id: 'gmd', def: 'cn.337', side: 'cn', hex: 'uC3' },
        { id: 'gmd537', def: 'cn.537', side: 'cn', hex: 'uC4' },
        { id: 'gmdHs', def: 'cn.127h', side: 'cn', hex: 'uC5' },
        { id: 'red', def: 'rc.337', side: 'cn', hex: 'uC6' },
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC8' },
      ],
      { scenario: CN_VS_JA_SCENARIO },
    );
    const env = engine.env(state);

    const cGmd = chineseCapabilities(env, state.pieces['gmd']!);
    expect(cGmd.faction).toBe('gmd');
    expect(cGmd.commissarsAllowed).toBe(false);
    expect(cGmd.humanWaveAllowed).toBe(true);
    expect(cGmd.cowerImmune).toBe(false);
    expect(cGmd.noQuarterInEffect).toBe(true);
    expect(cGmd.capturedEquipmentVpMultiplier).toBe(4);
    expect(cGmd.dareDeathEligible).toBe(true);
    expect(cGmd.onePaatc).toBe(true);
    expect(cGmd.laxAtNight).toBe(true);

    const c537 = chineseCapabilities(env, state.pieces['gmd537']!);
    expect(c537.wpCapable).toBe(true);
    expect(c537.dareDeathEligible).toBe(false);

    const cHs = chineseCapabilities(env, state.pieces['gmdHs']!);
    expect(cHs.temporaryCrewStartDrm).toBe(2);

    const cRed = chineseCapabilities(env, state.pieces['red']!);
    expect(cRed.faction).toBe('red');
    expect(cRed.isRedChinese).toBe(true);
    expect(cRed.commissarsAllowed).toBe(true);
    expect(cRed.commissarNoReplacementOnFail).toBe(true);
    expect(cRed.humanWaveAllowed).toBe(true);
    expect(cRed.cowerImmune).toBe(true);
    expect(cRed.partisanRules).toBe(true);
    expect(cRed.noQuarterInEffect).toBe(true);
    expect(cRed.onePaatc).toBe(false);
  });

  it('G18.6 Chinese Dare-Death Squads: pto.dareDeath grants Fanatic + Stealthy and enforces 5-3-7 & 10% cap refusals', () => {
    const { engine, state } = makePtoGame(
      [
        { id: 'cn1', def: 'cn.337', side: 'cn', hex: 'uC3' },
        { id: 'cn2', def: 'cn.447', side: 'cn', hex: 'uC4' },
        { id: 'cn537', def: 'cn.537', side: 'cn', hex: 'uC5' },
        { id: 'ja1', def: 'ja.448', side: 'ja', hex: 'uC6' },
      ],
      { scenario: CN_VS_JA_SCENARIO, startPhase: 'MPh' },
    );
    const env = engine.env(state);

    // 5-3-7 is ineligible; non-Chinese is ineligible
    expect(dareDeathIllegal(env, 'cn537', 'cn')).toMatch(/5-3-7/);
    expect(dareDeathIllegal(env, 'ja1', 'ja')).toMatch(/Only Chinese/);
    expect(dareDeathIllegal(env, 'cn1', 'cn')).toBeNull();

    // Declare cn1 as Dare-Death
    const res = act(engine, state, { type: 'pto.dareDeath', unit: 'cn1' });
    const ev = res.events.find((e) => e.type === DARE_DEATH_DECLARED_EVENT);
    expect(ev).toBeDefined();
    const payload = ev!.payload as DareDeathEvent;
    expect(payload.unit).toBe('cn1');
    expect(payload.fanatic).toBe(true);
    expect(payload.stealthy).toBe(true);
    expect(payload.humanWaveEligible).toBe(true);
    expect(payload.atAttackEligible).toBe(true);

    const ddPiece = res.state.pieces['cn1']!;
    expect(ddPiece.tags[DARE_DEATH_TAG]).toBe(true);
    expect(ddPiece.tags[FANATIC]).toBe(true);
    expect(ddPiece.tags[STEALTHY]).toBe(true);

    const nextEnv = engine.env(res.state);
    expect(ptoNationalitiesState(nextEnv).dareDeathUnits).toContain('cn1');
    // Second declaration exceeds 10% FRU cap (3 Chinese squads → max 1)
    expect(dareDeathIllegal(nextEnv, 'cn2', 'cn')).toMatch(/Maximum Dare-Death/);
    // Re-declaring same unit is illegal
    expect(dareDeathIllegal(nextEnv, 'cn1', 'cn')).toMatch(/already a Dare-Death/);
  });
});
