import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  captureDrm,
  dcUserXPenalty,
  piecesModule,
  turnModule,
  type CounterDef,
  type ScenarioDef,
} from '../../src';
import {
  battleHardeningOverride,
  earlyWarDoctrineActive,
  isAirborne,
  isAlliedMinor,
  isAnzac,
  isAssaultEngineer,
  isCombatEngineer,
  isGurkha,
  isItalian,
  isLateWarSs,
  isNonEliteItalian,
  isSs,
  isVolksgrenadier,
} from '../../src/asl/nationalities';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS, act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const EXTRA_COUNTERS: Record<string, CounterDef> = {
  'ge.468': { id: 'ge.468', nationality: 'ge', kind: 'squad', quality: 'E', fp: 4, range: 6, morale: 8, brokenMorale: 8, smoke: 2, selfRally: false, assaultFire: false, elrExempt: false, elrReplacement: 'ge.467', reducesTo: 'ge.248h' },
  'ge.838': { id: 'ge.838', nationality: 'ge', kind: 'squad', quality: 'E', fp: 8, range: 3, morale: 8, brokenMorale: 8, smoke: 3, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'ge.338h' },
  'ge.838.ae': { id: 'ge.838.ae', nationality: 'ge', kind: 'squad', quality: '1', fp: 8, range: 3, morale: 8, brokenMorale: 8, smoke: 5, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'ge.338h.ae' },
  'ge.838.s': { id: 'ge.838.s', nationality: 'ge', kind: 'squad', quality: '1', fp: 8, range: 3, morale: 8, brokenMorale: 9, smoke: 3, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'ge.338h.s' },
  'ge.658.s': { id: 'ge.658.s', nationality: 'ge', kind: 'squad', quality: '1', fp: 6, range: 5, morale: 8, brokenMorale: 9, smoke: 2, selfRally: false, assaultFire: false, elrExempt: true, reducesTo: 'ge.348h.s', battleHardening: 'fanatic' },
  'ge.548.s': { id: 'ge.548.s', nationality: 'ge', kind: 'squad', quality: '1', fp: 5, range: 4, morale: 8, brokenMorale: 9, smoke: 2, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'ge.238h.s' },
  'ge.447.s': { id: 'ge.447.s', nationality: 'ge', kind: 'squad', quality: '1', fp: 4, range: 4, morale: 7, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true, reducesTo: 'ge.237h.s' },
  'ge.338h': { id: 'ge.338h', nationality: 'ge', kind: 'hs', quality: 'E', fp: 3, range: 3, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true },
  'ge.338h.ae': { id: 'ge.338h.ae', nationality: 'ge', kind: 'hs', quality: '1', fp: 3, range: 3, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true },
  'ge.338h.s': { id: 'ge.338h.s', nationality: 'ge', kind: 'hs', quality: '1', fp: 3, range: 3, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true },
  'ge.348h.s': { id: 'ge.348h.s', nationality: 'ge', kind: 'hs', quality: '1', fp: 3, range: 4, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true },
  'ge.238h.s': { id: 'ge.238h.s', nationality: 'ge', kind: 'hs', quality: '1', fp: 2, range: 3, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true },
  'ge.237h.s': { id: 'ge.237h.s', nationality: 'ge', kind: 'hs', quality: '1', fp: 2, range: 3, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: true },
  'ge.FT': { id: 'ge.FT', nationality: 'ge', kind: 'sw', type: 'FT', fp: 24, range: 1, x: 10, pp: 2 },
  'ge.DC': { id: 'ge.DC', nationality: 'ge', kind: 'sw', type: 'DC', fp: 30, range: 1, x: 12, pp: 1 },
  'ru.426': { ...COUNTERS['ru.426']!, battleHardening: 'ru.527' } as CounterDef,
  'ru.447': { ...COUNTERS['ru.447']!, battleHardening: 'ru.458' } as CounterDef,
  'ru.527': { ...COUNTERS['ru.527']!, battleHardening: 'ru.628' } as CounterDef,
  'ru.226h': { id: 'ru.226h', nationality: 'ru', kind: 'hs', quality: 'C', fp: 2, range: 2, morale: 6, brokenMorale: 4, selfRally: false, assaultFire: false, elrExempt: false, battleHardening: 'ru.227h' },
  'ru.237h': { id: 'ru.237h', nationality: 'ru', kind: 'hs', quality: '1', fp: 2, range: 3, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false },
  'am.747': { id: 'am.747', nationality: 'am', kind: 'squad', quality: 'E', fp: 7, range: 4, morale: 7, brokenMorale: 8, smoke: 3, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'am.337h' },
  'br.648': { id: 'br.648', nationality: 'br', kind: 'squad', quality: 'E', fp: 6, range: 4, morale: 8, brokenMorale: 8, smoke: 2, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'br.338h' },
  'br.436': { id: 'br.436', nationality: 'br', kind: 'squad', quality: 'G', fp: 4, range: 3, morale: 6, brokenMorale: 6, smoke: 2, selfRally: false, assaultFire: false, elrExempt: false },
  'it.447': { id: 'it.447', nationality: 'it', kind: 'squad', quality: 'E', fp: 4, range: 4, morale: 7, brokenMorale: 7, smoke: 1, selfRally: false, assaultFire: false, elrExempt: false, elrReplacement: 'it.346' },
  'it.346': { id: 'it.346', nationality: 'it', kind: 'squad', quality: '1', fp: 3, range: 4, morale: 6, brokenMorale: 5, selfRally: false, assaultFire: false, elrExempt: false, elrReplacement: 'it.336' },
  'it.336': { id: 'it.336', nationality: 'it', kind: 'squad', quality: 'C', fp: 3, range: 3, morale: 6, brokenMorale: 5, selfRally: false, assaultFire: false, elrExempt: false },
  'it.L81': { id: 'it.L81', nationality: 'it', kind: 'leader', morale: 8, brokenMorale: 8, leadership: -1, selfRally: true },
  'al.458': { id: 'al.458', nationality: 'al', kind: 'squad', quality: 'E', fp: 4, range: 5, morale: 8, brokenMorale: 8, smoke: 1, selfRally: false, assaultFire: false, elrExempt: false },
  'al.457': { id: 'al.457', nationality: 'al', kind: 'squad', quality: '1', fp: 4, range: 5, morale: 7, brokenMorale: 7, smoke: 1, selfRally: false, assaultFire: false, elrExempt: false },
  'al.437': { id: 'al.437', nationality: 'al', kind: 'squad', quality: 'G', fp: 4, range: 3, morale: 7, brokenMorale: 7, smoke: 1, selfRally: false, assaultFire: false, elrExempt: false },
};

const GE_RU: Partial<ScenarioDef> = {
  firstSide: 'ge',
  date: 'July 1943',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

function game(
  pieces: PieceSpec[],
  opts: { scenario?: Partial<ScenarioDef>; startPhase?: string; dice?: number[] } = {},
) {
  return makeEngine({
    board: 'u',
    scenario: opts.scenario ?? GE_RU,
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    counters: EXTRA_COUNTERS,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

const fireAt = (engine: Engine, s: GameState, units = ['g']) =>
  act(engine, s, { type: 'fire', decl: { units, sw: [], target: 'uJ4' } });

const settleHarden = (engine: Engine, t: ReturnType<typeof act>, accept = true) => {
  while (engine.currentDecision(t.state)?.kind === 'asl.hobHarden') {
    t = act(engine, t.state, { type: 'hob.harden', accept, side: engine.currentDecision(t.state)!.owner });
  }
  return t;
};

describe('A25.01 Assault Engineers & A25.12 German Combat Engineers', () => {
  it('adds +1 Smoke exponent to SSR-designated AE squads without double-adding on printed .ae counters', () => {
    const { engine, state } = game(
      [
        { id: 'ssrAe', def: 'ge.468', side: 'ge', hex: 'uB2' },
        { id: 'printedAe', def: 'ge.838.ae', side: 'ge', hex: 'uB3' },
        { id: 'ce', def: 'ge.838', side: 'ge', hex: 'uB4' },
      ],
      {
        scenario: {
          ...GE_RU,
          ssr: [{ module: 'assault-engineer', params: { side: 'ge', defs: ['ge.468'] } }],
        },
      },
    );
    const env = engine.env(state);
    expect(isAssaultEngineer(env, state.pieces['ssrAe']!)).toBe(true);
    expect(isAssaultEngineer(env, state.pieces['printedAe']!)).toBe(true);
    // A25.12: 8-3-8 is a Combat Engineer, not automatically an Assault Engineer.
    expect(isCombatEngineer(env, state.pieces['ce']!)).toBe(true);
    expect(isAssaultEngineer(env, state.pieces['ce']!)).toBe(false);

    // SSR AE squad gets +1 Smoke (2 -> 3); printed .ae already has 5; plain 8-3-8 keeps 3.
    expect(env.query('unit.smoke', { unit: 'ssrAe' }, 0)).toBe(3);
    expect(env.query('unit.smoke', { unit: 'printedAe' }, 0)).toBe(5);
    expect(env.query('unit.smoke', { unit: 'ce' }, 0)).toBe(3);
    // A25.12: 8-3-8 has ELR 5 regardless of scenario ELR 3.
    expect(env.query('unit.elr', { unit: 'ce' }, 3)).toBe(5);
  });

  it('exempts Assault Engineers from non-elite FT and DC X# penalties', () => {
    const { engine, state } = game(
      [
        { id: 'ae', def: 'ge.838.ae', side: 'ge', hex: 'uB2' },
        { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'ae' },
        { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'ae' },
        { id: 'reg', def: 'ge.467', side: 'ge', hex: 'uB3' },
        { id: 'ft2', def: 'ge.FT', side: 'ge', heldBy: 'reg' },
        { id: 'dc2', def: 'ge.DC', side: 'ge', heldBy: 'reg' },
      ],
    );
    const env = engine.env(state);
    // Printed ge.838.ae has quality '1' in counters.json, yet as an Assault Engineer has no -2 X# penalty.
    expect(env.query('sw.breakdown', { sw: 'ft', user: 'ae' }, null)).toBe(10);
    expect(dcUserXPenalty(env, 'dc', 'ae')).toBe(0);
    // Non-elite 4-6-7 still pays the -2 FT and DC X# penalties.
    expect(env.query('sw.breakdown', { sw: 'ft2', user: 'reg' }, null)).toBe(8);
    expect(dcUserXPenalty(env, 'dc2', 'reg')).toBe(2);
  });
});

describe('A25.11 German SS & A25.111 Late War SS', () => {
  it('gives +1 broken Morale only to non-printed SS MMC (never double-adding .s counters or SMC) and 1944-45 Assault Fire to 6-5-8', () => {
    const { engine: e44, state: s44 } = game(
      [
        { id: 'ssPrinted', def: 'ge.658.s', side: 'ge', hex: 'uB2', tags: { broken: true } },
        { id: 'ssTag', def: 'ge.468', side: 'ge', hex: 'uB3', tags: { ss: true, broken: true } },
        { id: 'ssLeader', def: 'ge.L81', side: 'ge', hex: 'uB3', tags: { ss: true, broken: true } },
      ],
      { scenario: { ...GE_RU, date: 'August 1944' } },
    );
    const env44 = e44.env(s44);
    expect(isSs(env44, s44.pieces['ssPrinted']!)).toBe(true);
    expect(isSs(env44, s44.pieces['ssTag']!)).toBe(true);
    // Printed .s counter already has brokenMorale 9 — no double-add.
    expect(env44.query('unit.morale', { unit: 'ssPrinted' }, 0)).toBe(9);
    // Tagged non-.s squad gets +1 broken morale (8 -> 9); SS SMC does not (8 -> 8).
    expect(env44.query('unit.morale', { unit: 'ssTag' }, 0)).toBe(9);
    expect(env44.query('unit.morale', { unit: 'ssLeader' }, 0)).toBe(8);
    // 1944-45: SS 6-5-8 has Assault Fire.
    expect(env44.query('unit.assaultFire', { unit: 'ssPrinted' }, false)).toBe(true);

    const { engine: e43, state: s43 } = game([{ id: 'ssPrinted', def: 'ge.658.s', side: 'ge', hex: 'uB2' }], {
      scenario: { ...GE_RU, date: 'July 1943' },
    });
    expect(e43.env(s43).query('unit.assaultFire', { unit: 'ssPrinted' }, false)).toBe(false);
  });

  it('exempts SS facing Russians from RtPh surrender and HoB Surrender, but not when facing Americans', () => {
    const { engine: eRu, state: sRu } = game(
      [
        { id: 'ss', def: 'ge.658.s', side: 'ge', hex: 'uJ4', tags: { broken: true } },
        { id: 'ru', def: 'ru.447', side: 'ru', hex: 'uJ5' },
      ],
      { startPhase: 'RtPh' },
    );
    const envRu = eRu.env(sRu);
    expect(envRu.query('hob.surrenderExempt', { unit: 'ss' }, null)).toMatch(/SS facing Russians/);
    expect(envRu.query('rout.surrenderTo', { unit: 'ss' }, null)).toBeNull();

    const { engine: eAm, state: sAm } = game(
      [
        { id: 'ss', def: 'ge.658.s', side: 'ge', hex: 'uJ4', tags: { broken: true } },
        { id: 'am', def: 'am.666', side: 'am', hex: 'uJ5' },
      ],
      {
        startPhase: 'RtPh',
        scenario: {
          firstSide: 'ge',
          sides: [
            { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
            { side: 'am', name: 'American', nationality: 'am', elr: 3 },
          ],
        },
      },
    );
    const envAm = eAm.env(sAm);
    expect(envAm.query('hob.surrenderExempt', { unit: 'ss' }, null)).toBeNull();
  });

  it('handles A25.111 Late War SS non-underscored status and Battle Hardening progression', () => {
    const { engine, state } = game(
      [
        { id: 's658', def: 'ge.658.s', side: 'ge', hex: 'uB2' },
        { id: 's548', def: 'ge.548.s', side: 'ge', hex: 'uB3' },
        { id: 's838', def: 'ge.838.s', side: 'ge', hex: 'uB4' },
      ],
      {
        scenario: {
          ...GE_RU,
          date: 'December 1944',
          ssr: [{ module: 'late-war-ss', params: { side: 'ge' } }],
        },
      },
    );
    const env = engine.env(state);
    expect(isLateWarSs(env, state.pieces['s658']!)).toBe(true);
    // Late War SS 6-5-8/5-4-8 are not underscored; 8-3-8 stays underscored with ELR 5.
    expect(env.query('unit.elrExempt', { unit: 's658' }, true)).toBe(false);
    expect(env.query('unit.elrExempt', { unit: 's548' }, true)).toBe(false);
    expect(env.query('unit.elrExempt', { unit: 's838' }, true)).toBe(true);
    expect(env.query('unit.elr', { unit: 's838' }, 3)).toBe(5);
    expect(battleHardeningOverride(env, state.pieces['s548']!)).toBe('ge.658.s');
    expect(battleHardeningOverride(env, state.pieces['s658']!)).toBe('fanatic');
  });
});

describe('A25.13 Volksgrenadier', () => {
  it('grants Assault Fire to Volksgrenadier squads and Fanaticism on Battle Hardening', () => {
    const { engine, state } = game(
      [{ id: 'vg', def: 'ge.447', side: 'ge', hex: 'uB2' }],
      {
        scenario: {
          ...GE_RU,
          date: 'January 1945',
          ssr: [{ module: 'volksgrenadier', params: { side: 'ge', defs: ['ge.447'] } }],
        },
      },
    );
    const env = engine.env(state);
    expect(isVolksgrenadier(env, state.pieces['vg']!)).toBe(true);
    expect(env.query('unit.assaultFire', { unit: 'vg' }, false)).toBe(true);
    expect(battleHardeningOverride(env, state.pieces['vg']!)).toBe('fanatic');
  });
});

describe('A25.211 Russian SMG Squads & A25.212 Early War Doctrine', () => {
  it('Battle Hardens pre-1941 Russian 4-2-6 to 4-4-7 (not 5-2-7) when no 6-2-8/5-2-7 in OB', () => {
    const pieces: PieceSpec[] = [
      { id: 'r', def: 'ru.426', side: 'ru', hex: 'uJ4' },
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ6' },
    ];
    // Attack DR 5 (NMC), MC 1+1 (HoB), HoB DR 2+3 +2 Russian +1 Inexperienced = 8 -> Battle Hardening.
    const { engine, state } = game(pieces, {
      scenario: { ...GE_RU, date: 'February 1940' },
      dice: [2, 3, 1, 1, 2, 3],
    });
    expect(battleHardeningOverride(engine.env(state), state.pieces['r']!)).toBe('ru.447');
    const t = settleHarden(engine, fireAt(engine, state));
    expect(t.state.pieces['r']!.defId).toBe('ru.447');

    // In 1942 (or when a 5-2-7 is in the OB), 4-2-6 Battle Hardens normally to 5-2-7.
    const { engine: e42, state: s42 } = game(pieces, {
      scenario: { ...GE_RU, date: 'July 1942' },
      dice: [2, 3, 1, 1, 2, 3],
    });
    expect(battleHardeningOverride(e42.env(s42), s42.pieces['r']!)).toBeNull();
    const t42 = settleHarden(e42, fireAt(e42, s42));
    expect(t42.state.pieces['r']!.defId).toBe('ru.527');
  });

  it('applies -1 CC target DRM vs Russian 4-2-6/2-2-6 under Early War Doctrine, non-cumulative with capture -1', () => {
    const { engine, state } = game(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ4' },
        { id: 'r', def: 'ru.426', side: 'ru', hex: 'uJ4' },
      ],
      {
        startPhase: 'CCPh',
        scenario: {
          ...GE_RU,
          date: 'June 1941',
          ssr: [{ module: 'early-war-doctrine', params: { side: 'ru' } }],
        },
      },
    );
    const env = engine.env(state);
    expect(earlyWarDoctrineActive(env)).toBe(true);
    // Normal CC attack vs 4-2-6 gets -1 Early War Doctrine DRM.
    expect(env.query('cc.targetDrm', { hex: 'uJ4', attackers: ['g'], targets: ['r'], side: 'ge', target: 'r' }, 0)).toBe(-1);
    // Capture attempt already gives -1 vs Inexperienced: Early War Doctrine does not stack on top of capture.
    expect(env.query('cc.targetDrm', { hex: 'uJ4', attackers: ['g'], targets: ['r'], side: 'ge', target: 'r', capture: true }, 0)).toBe(-1);
  });
});

describe('A25.31 US Paratroops, A25.42 British Airborne & A25.44 ANZAC', () => {
  it('grants ELR 5 and Stealthy (-1 Ambush dr) when unbroken, unpinned, non-CX, and not Inexperienced', () => {
    const { engine, state } = game(
      [
        { id: 'para', def: 'am.747', side: 'am', hex: 'uB2' },
        { id: 'paraPinned', def: 'am.747', side: 'am', hex: 'uB3', tags: { pinned: true } },
        { id: 'paraCx', def: 'am.747', side: 'am', hex: 'uB4', tags: { cx: true } },
        { id: 'brPara', def: 'br.648', side: 'br', hex: 'uC2' },
        { id: 'anzac', def: 'br.457', side: 'br', hex: 'uC3' },
        { id: 'anzacGreen', def: 'br.436', side: 'br', hex: 'uC4' },
      ],
      {
        scenario: {
          firstSide: 'am',
          sides: [
            { side: 'am', name: 'American', nationality: 'am', elr: 3 },
            { side: 'br', name: 'British', nationality: 'br', elr: 3 },
          ],
          ssr: [{ module: 'anzac', params: { side: 'br', defs: ['br.457', 'br.436'] } }],
        },
      },
    );
    const env = engine.env(state);
    expect(isAirborne(env, state.pieces['para']!)).toBe(true);
    expect(isAirborne(env, state.pieces['brPara']!)).toBe(true);
    expect(isAnzac(env, state.pieces['anzac']!)).toBe(true);

    // A25.31 / A25.42: ELR 5 regardless of scenario ELR 3.
    expect(env.query('unit.elr', { unit: 'para' }, 3)).toBe(5);
    expect(env.query('unit.elr', { unit: 'brPara' }, 3)).toBe(5);

    // Good Order unpinned non-CX Airborne/ANZAC get -1 Stealthy on Ambush dr.
    expect(env.query('cc.ambushDrm', { hex: 'uB2', side: 'am', units: ['para'] }, 0)).toBe(-1);
    expect(env.query('cc.ambushDrm', { hex: 'uC2', side: 'br', units: ['brPara'] }, 0)).toBe(-1);
    expect(env.query('cc.ambushDrm', { hex: 'uC3', side: 'br', units: ['anzac'] }, 0)).toBe(-1);

    // Pinned, CX, and Green/Inexperienced lose the -1 Stealthy bonus.
    expect(env.query('cc.ambushDrm', { hex: 'uB3', side: 'am', units: ['paraPinned'] }, 0)).toBeGreaterThanOrEqual(0);
    expect(env.query('cc.ambushDrm', { hex: 'uB4', side: 'am', units: ['paraCx'] }, 0)).toBeGreaterThanOrEqual(0);
    expect(env.query('cc.ambushDrm', { hex: 'uC4', side: 'br', units: ['anzacGreen'] }, 0)).toBe(1); // +1 Lax (Inexperienced), no -1 Stealthy
  });
});

describe('A25.43 Gurkha', () => {
  it('is Stealthy, gets -1 HtH CC DRM vs Infantry, never surrenders, and is immune to HoB Surrender', () => {
    const { engine, state } = game(
      [
        { id: 'gk', def: 'br.458', side: 'br', hex: 'uJ4' },
        { id: 'gkPinned', def: 'br.458', side: 'br', hex: 'uJ5', tags: { pinned: true } },
        { id: 'ge', def: 'ge.467', side: 'ge', hex: 'uJ4' },
      ],
      {
        startPhase: 'CCPh',
        scenario: {
          firstSide: 'br',
          sides: [
            { side: 'br', name: 'British', nationality: 'br', elr: 3 },
            { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
          ],
          ssr: [{ module: 'gurkha', params: { side: 'br' } }],
        },
      },
    );
    const hthState = { ...state, hexMarkers: { ...state.hexMarkers, uJ4: { ...state.hexMarkers['uJ4'], hth: 'gurkha' } } };
    const env = engine.env(hthState);
    expect(isGurkha(env, hthState.pieces['gk']!)).toBe(true);
    expect(env.query('cc.ambushDrm', { hex: 'uJ4', side: 'br', units: ['gk'] }, 0)).toBe(-1);
    expect(env.query('cc.drm', { hex: 'uJ4', attackers: ['gk'], targets: ['ge'], side: 'br' }, 0)).toBe(-1);
    // Pinned Gurkha does not get the -1 CC DRM.
    expect(env.query('cc.drm', { hex: 'uJ5', attackers: ['gkPinned'], targets: ['ge'], side: 'br' }, 0)).toBe(0);
    expect(env.query('hob.surrenderExempt', { unit: 'gk' }, null)).toMatch(/Gurkha/);
    expect(env.query('rout.surrenderTo', { unit: 'gk' }, null)).toBeNull();
  });
});

describe('A25.63 & A25.64 Italian', () => {
  it('marks non-elite Italians as always Lax (+1 Ambush dr) while elite Italians and leaders are not, and applies A25.63 capture DRM 0', () => {
    const { engine, state } = game(
      [
        { id: 'it1', def: 'it.346', side: 'it', hex: 'uB2' },
        { id: 'itE', def: 'it.447', side: 'it', hex: 'uB3' },
        { id: 'itL', def: 'it.L81', side: 'it', hex: 'uB4' },
        { id: 'br', def: 'br.457', side: 'br', hex: 'uB2' },
      ],
      {
        scenario: {
          firstSide: 'it',
          sides: [
            { side: 'it', name: 'Italian', nationality: 'it', elr: 3 },
            { side: 'br', name: 'British', nationality: 'br', elr: 3 },
          ],
        },
      },
    );
    const env = engine.env(state);
    expect(isItalian(env, state.pieces['it1']!)).toBe(true);
    expect(isNonEliteItalian(env, state.pieces['it1']!)).toBe(true);
    expect(isNonEliteItalian(env, state.pieces['itE']!)).toBe(false);
    expect(isNonEliteItalian(env, state.pieces['itL']!)).toBe(false);

    // A25.64: Non-elite Italian is Lax (+1 Ambush dr); elite Italian and leader are not.
    expect(env.query('cc.ambushDrm', { hex: 'uB2', side: 'it', units: ['it1'] }, 0)).toBe(1);
    expect(env.query('cc.ambushDrm', { hex: 'uB3', side: 'it', units: ['itE'] }, 0)).toBe(0);
    expect(env.query('cc.ambushDrm', { hex: 'uB4', side: 'it', units: ['itL'] }, 0)).toBe(0);

    // A25.63: Capture DRM vs non-elite Italian is 0 (vs +1 for elite).
    expect(captureDrm(env, 'it1')).toBe(0);
    expect(captureDrm(env, 'itE')).toBe(1);
  });
});

describe('A25.9 Allied Minors', () => {
  it('reduces broken squad Morale by 1 by default, exempts Greek/Yugoslavian vs all-Italian OB, and grants Polish/Belgian Assault Fire via SSR', () => {
    const { engine: eGe, state: sGe } = game(
      [
        { id: 'alE', def: 'al.458', side: 'al', hex: 'uB2', tags: { broken: true } },
        { id: 'al1', def: 'al.457', side: 'al', hex: 'uB3', tags: { broken: true } },
        { id: 'alG', def: 'al.437', side: 'al', hex: 'uB4' },
      ],
      {
        scenario: {
          firstSide: 'al',
          sides: [
            { side: 'al', name: 'Allied Minor', nationality: 'al', elr: 3 },
            { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
          ],
          ssr: [{ module: 'allied-minor', params: { side: 'al', subtype: 'belgian', assaultFire: true } }],
        },
      },
    );
    const envGe = eGe.env(sGe);
    expect(isAlliedMinor(envGe, sGe.pieces['alE']!)).toBe(true);
    // Standard Allied Minor squads: broken Morale is 1 less than unbroken Morale (8->7, 7->6).
    expect(envGe.query('unit.morale', { unit: 'alE' }, 0)).toBe(7);
    expect(envGe.query('unit.morale', { unit: 'al1' }, 0)).toBe(6);
    // Belgian elite & 1st-Line squads gain Assault Fire; Green does not.
    expect(envGe.query('unit.assaultFire', { unit: 'alE' }, false)).toBe(true);
    expect(envGe.query('unit.assaultFire', { unit: 'al1' }, false)).toBe(true);
    expect(envGe.query('unit.assaultFire', { unit: 'alG' }, false)).toBe(false);

    // Greek forces opposing an all-Italian OB keep their unbroken Morale on the broken side (A25.9 EXC).
    const { engine: eIt, state: sIt } = game(
      [{ id: 'grk', def: 'al.457', side: 'al', hex: 'uB2', tags: { broken: true } }],
      {
        scenario: {
          firstSide: 'al',
          sides: [
            { side: 'al', name: 'Greek', nationality: 'al', elr: 3 },
            { side: 'it', name: 'Italian', nationality: 'it', elr: 3 },
          ],
          ssr: [{ module: 'allied-minor', params: { side: 'al', subtype: 'greek' } }],
        },
      },
    );
    expect(eIt.env(sIt).query('unit.morale', { unit: 'grk' }, 0)).toBe(7);
  });
});
