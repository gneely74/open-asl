import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  dcUserXPenalty,
  piecesModule,
  turnModule,
  type CounterDef,
  type ScenarioDef,
} from '../../src';
import {
  NATIONALITY_EXTRAS_EXT,
  aslNationalityExtrasModule,
  finnishCapabilities,
  isAlliedMinor,
  isAxisMinor,
  isFinnish,
  isFrench,
  isItalian,
  isPartisan,
  italianCapabilities,
  minorNationalityCapabilities,
  nationalityIsStealthy,
  nationalitySelfRallyDrm,
  partisanCapabilities,
} from '../../src/asl/nationalityExtras';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const EXTRA_COUNTERS: Record<string, CounterDef> = {
  // Partisans (A25.24)
  'pa.337': { id: 'pa.337', nationality: 'pa', kind: 'squad', quality: '2', fp: 3, range: 3, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false, reducesTo: 'pa.127h' },
  'pa.127h': { id: 'pa.127h', nationality: 'pa', kind: 'hs', quality: '2', fp: 1, range: 2, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false },
  'pa.L81': { id: 'pa.L81', nationality: 'pa', kind: 'leader', morale: 8, brokenMorale: 8, leadership: -1, selfRally: true },
  // Finnish (A25.7)
  'fi.838': { id: 'fi.838', nationality: 'fi', kind: 'squad', quality: 'E', fp: 8, range: 3, morale: 8, brokenMorale: 8, smoke: 2, selfRally: false, assaultFire: true, sprayingFire: true, elrExempt: true, reducesTo: 'fi.338h' },
  'fi.338h': { id: 'fi.338h', nationality: 'fi', kind: 'hs', quality: 'E', fp: 3, range: 3, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true },
  'fi.648': { id: 'fi.648', nationality: 'fi', kind: 'squad', quality: '1', fp: 6, range: 4, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, sprayingFire: true, elrExempt: false, reducesTo: 'fi.338h' },
  'fi.537': { id: 'fi.537', nationality: 'fi', kind: 'squad', quality: '2', fp: 5, range: 3, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false },
  'fi.437': { id: 'fi.437', nationality: 'fi', kind: 'squad', quality: 'C', fp: 4, range: 3, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false },
  'fi.L91': { id: 'fi.L91', nationality: 'fi', kind: 'leader', morale: 9, brokenMorale: 9, leadership: -1, selfRally: true },
  'fi.DC': { id: 'fi.DC', nationality: 'fi', kind: 'sw', type: 'DC', fp: 30, range: 1, x: 12, pp: 1 },
  // Italian (A25.6)
  'it.447': { id: 'it.447', nationality: 'it', kind: 'squad', quality: 'E', fp: 4, range: 4, morale: 7, brokenMorale: 7, smoke: 1, selfRally: false, assaultFire: false, elrExempt: false, elrReplacement: 'it.346' },
  'it.347': { id: 'it.347', nationality: 'it', kind: 'squad', quality: '1', fp: 3, range: 4, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false },
  'it.346': { id: 'it.346', nationality: 'it', kind: 'squad', quality: '1', fp: 3, range: 4, morale: 6, brokenMorale: 5, selfRally: false, assaultFire: false, elrExempt: false },
  // French (A25.5)
  'fr.457': { id: 'fr.457', nationality: 'fr', kind: 'squad', quality: '1', fp: 4, range: 5, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false },
  'fr.437': { id: 'fr.437', nationality: 'fr', kind: 'squad', quality: 'G', fp: 4, range: 3, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false },
  // Axis Minor (A25.8)
  'ax.347': { id: 'ax.347', nationality: 'ax', kind: 'squad', quality: '1', fp: 3, range: 4, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false },
  'ax.447': { id: 'ax.447', nationality: 'ax', kind: 'squad', quality: 'E', fp: 4, range: 4, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false },
  // Allied Minor (A25.9)
  'al.458': { id: 'al.458', nationality: 'al', kind: 'squad', quality: 'E', fp: 4, range: 5, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: false },
  'al.457': { id: 'al.457', nationality: 'al', kind: 'squad', quality: '1', fp: 4, range: 5, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false },
  // US Airborne for non-duplication check
  'am.747': { id: 'am.747', nationality: 'am', kind: 'squad', quality: 'E', fp: 7, range: 4, morale: 7, brokenMorale: 8, smoke: 3, selfRally: false, assaultFire: true, elrExempt: true },
};

const BASE_SCENARIO: Partial<ScenarioDef> = {
  firstSide: 'ge',
  date: 'July 1943',
  sides: [
    { side: 'ge', name: 'Axis', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Allies', nationality: 'ru', elr: 2 },
  ],
};

function game(
  pieces: PieceSpec[],
  opts: { scenario?: Partial<ScenarioDef>; startPhase?: string } = {},
) {
  return makeEngine({
    board: 'u',
    scenario: opts.scenario ?? BASE_SCENARIO,
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    counters: EXTRA_COUNTERS,
  });
}

describe('asl.nationalityExtras (ASLRB A25.24, A25.5–A25.9)', () => {
  it('exports module metadata and predicates cleanly', () => {
    expect(NATIONALITY_EXTRAS_EXT).toBe('asl.nationalityExtras');
    expect(aslNationalityExtrasModule.id).toBe(NATIONALITY_EXTRAS_EXT);
    expect(aslNationalityExtrasModule.ref).toBe('ASLRB A25.24, A25.5–A25.8');

    const { engine, state } = game([
      { id: 'pa', def: 'pa.337', side: 'ru', hex: 'uB2' },
      { id: 'fi', def: 'fi.648', side: 'ge', hex: 'uB3' },
      { id: 'it', def: 'it.346', side: 'ge', hex: 'uB4' },
      { id: 'fr', def: 'fr.457', side: 'ru', hex: 'uB5' },
      { id: 'ax', def: 'ax.347', side: 'ge', hex: 'uB6' },
      { id: 'al', def: 'al.457', side: 'ru', hex: 'uB7' },
    ]);
    const env = engine.env(state);
    expect(isPartisan(env, state.pieces['pa']!)).toBe(true);
    expect(isFinnish(env, state.pieces['fi']!)).toBe(true);
    expect(isItalian(env, state.pieces['it']!)).toBe(true);
    expect(isFrench(env, state.pieces['fr']!)).toBe(true);
    expect(isAxisMinor(env, state.pieces['ax']!)).toBe(true);
    expect(isAlliedMinor(env, state.pieces['al']!)).toBe(true);
    expect(isPartisan(env, state.pieces['fi']!)).toBe(false);
  });

  it('A25.24 Partisans: Stealthy when Good Order, ELR 5, never Inexperienced, no surrender/Disruption, and isolated leadership', () => {
    const { engine, state } = game([
      { id: 'p1', def: 'pa.337', side: 'ru', hex: 'uC3' },
      { id: 'pBroken', def: 'pa.337', side: 'ru', hex: 'uC4', tags: { broken: true } },
      { id: 'pLdr', def: 'pa.L81', side: 'ru', hex: 'uC3' },
      { id: 'ruSq', def: 'ru.447', side: 'ru', hex: 'uC3' },
      { id: 'geLdr', def: 'ge.L91', side: 'ru', hex: 'uC3' },
    ]);
    const env = engine.env(state);

    const caps = partisanCapabilities(env, state.pieces['p1']!);
    expect(caps).toEqual({
      stealthy: true,
      elr: 5,
      noRtPhSurrender: true,
      noDisruption: true,
      neverElite: true,
      neverInexperienced: true,
      isolatedLeadership: true,
      redThNumbers: true,
      hobDrm: 1,
    });
    expect(partisanCapabilities(env, state.pieces['ruSq']!)).toBeNull();

    // Good Order Partisan is Stealthy (-1 Ambush dr); broken Partisan loses Stealthy (+1 broken Ambush drm only).
    expect(nationalityIsStealthy(env, state.pieces['p1']!)).toBe(true);
    expect(nationalityIsStealthy(env, state.pieces['pBroken']!)).toBe(false);
    expect(env.query('cc.ambushDrm', { side: 'ru', hex: 'uC3', units: ['p1'] }, 0)).toBe(-1);
    expect(env.query('cc.ambushDrm', { side: 'ru', hex: 'uC4', units: ['pBroken'] }, 0)).toBe(1);

    // ELR 5 regardless of allied scenario ELR (2), never Inexperienced, exempt from HoB surrender.
    expect(env.query('unit.elr', { unit: 'p1' }, 2)).toBe(5);
    expect(env.query('unit.inexperienced', { unit: 'p1' }, true)).toBe(false);
    expect(env.query('hob.surrenderExempt', { unit: 'p1' }, null)).toMatch(/Partisans/);

    // Isolated leadership: Partisan leader has 0 leadership over regular squad and cannot rally it, and vice versa.
    expect(env.query('unit.leadership', { unit: 'pLdr', for: 'p1', morale: true }, -1)).toBe(-1);
    expect(env.query('unit.leadership', { unit: 'pLdr', for: 'ruSq', morale: true }, -1)).toBe(0);
    expect(env.query('unit.leadership', { unit: 'geLdr', for: 'p1', morale: true }, -1)).toBe(0);
    expect(env.query('rally.byLeaderIllegal', { leader: 'pLdr', unit: 'ruSq' }, null)).toMatch(/Partisan/);
    expect(env.query('rally.byLeaderIllegal', { leader: 'geLdr', unit: 'p1' }, null)).toMatch(/Partisan/);
    expect(env.query('rally.byLeaderIllegal', { leader: 'pLdr', unit: 'pBroken' }, null)).toBeNull();
  });

  it('A25.7 Finnish: Self-Rally capability (EXC: Conscripts), Cowering immunity, Stealthy for Elite/1st-Line, Sissi, and 1st-Line elite DC usage', () => {
    const { engine, state } = game([
      { id: 'sissi', def: 'fi.838', side: 'ge', hex: 'uD3' },
      { id: 'f1', def: 'fi.648', side: 'ge', hex: 'uD4', tags: { broken: true } },
      { id: 'f1go', def: 'fi.648', side: 'ge', hex: 'uD5' },
      { id: 'f2', def: 'fi.537', side: 'ge', hex: 'uD6', tags: { broken: true } },
      { id: 'f2go', def: 'fi.537', side: 'ge', hex: 'uD7' },
      { id: 'fc', def: 'fi.437', side: 'ge', hex: 'uD8', tags: { broken: true } },
      { id: 'fcgo', def: 'fi.437', side: 'ge', hex: 'uD9' },
      { id: 'dc', def: 'fi.DC', side: 'ge', heldBy: 'f1go' },
    ]);
    const env = engine.env(state);

    const sissiCaps = finnishCapabilities(env, state.pieces['sissi']!);
    expect(sissiCaps).toMatchObject({
      selfRallyCapable: true,
      selfRallyExtraDrm: 0,
      cowerImmune: true,
      stealthy: true,
      skiCapable: true,
      noFieldPromotion: true,
      leaderlessDeployAndRecombine: true,
      firstLineBattleHardensToFanatic: false,
      eliteFtDcUsage: true,
      sprayingFire: true,
      sissi: true,
      redThNumbers: true,
      hobDrm: -1,
    });

    const f1Caps = finnishCapabilities(env, state.pieces['f1go']!);
    expect(f1Caps).toMatchObject({
      selfRallyCapable: true,
      cowerImmune: true,
      stealthy: true,
      firstLineBattleHardensToFanatic: true,
      eliteFtDcUsage: true,
      sprayingFire: true,
      sissi: false,
    });

    const fcCaps = finnishCapabilities(env, state.pieces['fcgo']!);
    expect(fcCaps).toMatchObject({
      selfRallyCapable: false,
      cowerImmune: false,
      stealthy: false,
      firstLineBattleHardensToFanatic: false,
      eliteFtDcUsage: false,
      sprayingFire: false,
    });

    // Self-Rally capability (A25.7): non-Conscript Finns = true; Conscripts = false.
    expect(env.query('unit.selfRally', { unit: 'f1' }, false)).toBe(true);
    expect(env.query('unit.selfRally', { unit: 'f2' }, false)).toBe(true);
    expect(env.query('unit.selfRally', { unit: 'fc' }, false)).toBe(false);

    // Self-Rally DRM (A10.63): +1 still applies; nationalitySelfRallyDrm adds 0.
    expect(nationalitySelfRallyDrm(env, state.pieces['f1']!)).toBe(0);
    expect(env.query('rally.drm', { unit: 'f1', leader: null, self: true }, 0)).toBe(1);

    // Ambush Stealthy (A25.7): Elite & 1st-Line get -1; 2nd-Line gets 0; Conscript gets +1 Inexperienced (not Stealthy).
    expect(env.query('cc.ambushDrm', { side: 'ge', hex: 'uD3', units: ['sissi'] }, 0)).toBe(-1);
    expect(env.query('cc.ambushDrm', { side: 'ge', hex: 'uD5', units: ['f1go'] }, 0)).toBe(-1);
    expect(env.query('cc.ambushDrm', { side: 'ge', hex: 'uD7', units: ['f2go'] }, 0)).toBe(0);
    expect(env.query('cc.ambushDrm', { side: 'ge', hex: 'uD9', units: ['fcgo'] }, 0)).toBe(1);

    // Cowering immunity (A25.7 / A7.9): non-Conscript Finns zero out cowerShift; Conscripts still cower.
    const attackOf = (firer: string) => ({
      decl: { units: [firer], sw: [], target: 'uJ4' },
      parts: [{ piece: firer, firer, fp: 6, range: 4, hex: 'uD5', dist: 1, form: 'inherent' as const }],
      fp: 6,
      drm: 0,
      kind: 'prep' as const,
      firers: [firer],
      leaders: [],
    });
    expect(env.query('fire.cowerShift', { attack: attackOf('f1go') as never }, 1)).toBe(0);
    expect(env.query('fire.cowerShift', { attack: attackOf('f2go') as never }, 1)).toBe(0);
    expect(env.query('fire.cowerShift', { attack: attackOf('fcgo') as never }, 2)).toBe(2);

    // A25.74: Finnish 1st-Line uses DC as Elite (0 X# penalty).
    expect(dcUserXPenalty(env, 'dc', 'f1go')).toBe(0);
  });

  it('A25.6 Italian & A25.66 Eritrean: Elite deployment, non-elite Lax/1PAATC/HoB Surrender, and no double-counted Lax', () => {
    const { engine, state } = game([
      { id: 'itE', def: 'it.447', side: 'ge', hex: 'uE2' },
      { id: 'it1', def: 'it.346', side: 'ge', hex: 'uE3' },
      { id: 'eri', def: 'it.347', side: 'ge', hex: 'uE4', tags: { eritrean: true } },
    ]);
    const env = engine.env(state);

    expect(italianCapabilities(env, state.pieces['itE']!)).toEqual({
      elite: true,
      eritrean: false,
      mayDeploy: true,
      lax: false,
      paatcPenalty: 0,
      noCaptureDrmPenalty: false,
      neverEscapes: true,
      hobSurrenderOnTen: false,
      redThNumbers: true,
      hobDrm: 3,
    });

    expect(italianCapabilities(env, state.pieces['it1']!)).toEqual({
      elite: false,
      eritrean: false,
      mayDeploy: false,
      lax: true,
      paatcPenalty: 1,
      noCaptureDrmPenalty: true,
      neverEscapes: true,
      hobSurrenderOnTen: true,
      redThNumbers: true,
      hobDrm: 3,
    });

    // A25.66: Eritreans are not Lax and take normal PAATC.
    expect(italianCapabilities(env, state.pieces['eri']!)).toMatchObject({
      eritrean: true,
      lax: false,
      paatcPenalty: 0,
    });

    // Ensure no double-counting of Italian Lax (+1 only, from aslNationalitiesModule / aslStealthModule).
    expect(env.query('cc.ambushDrm', { side: 'ge', hex: 'uE3', units: ['it1'] }, 0)).toBe(1);
  });

  it('A25.5 French & A25.53 Free French: 1940 baseline vs late-war Free French Assault Fire and WP', () => {
    const early = game(
      [
        { id: 'fr1940', def: 'fr.457', side: 'ru', hex: 'uF2' },
        { id: 'ffEarly', def: 'fr.457', side: 'ru', hex: 'uF3', tags: { freeFrench: true } },
      ],
      { scenario: { ...BASE_SCENARIO, date: 'June 1943' } },
    );
    const earlyEnv = early.engine.env(early.state);
    expect(minorNationalityCapabilities(earlyEnv, early.state.pieces['fr1940']!)).toEqual({
      nationality: 'fr',
      freeFrench: false,
      assaultFire: false,
      wpCapable: false,
      brokenMoraleAdjustment: 0,
      paatcPenalty: 0,
      hobSurrenderOnTen: false,
      neverEscapes: false,
      ordnanceRedTh: false,
      hobDrm: 1,
    });
    expect(minorNationalityCapabilities(earlyEnv, early.state.pieces['ffEarly']!)).toMatchObject({
      freeFrench: true,
      assaultFire: false,
      wpCapable: false,
    });
    expect(earlyEnv.query('unit.assaultFire', { unit: 'ffEarly' }, false)).toBe(false);

    const late = game(
      [{ id: 'ffLate', def: 'fr.457', side: 'ru', hex: 'uF4', tags: { freeFrench: true } }],
      { scenario: { ...BASE_SCENARIO, date: 'May 1944' } },
    );
    const lateEnv = late.engine.env(late.state);
    expect(minorNationalityCapabilities(lateEnv, late.state.pieces['ffLate']!)).toMatchObject({
      nationality: 'fr',
      freeFrench: true,
      assaultFire: true,
      wpCapable: true,
      hobDrm: 1,
    });
    expect(lateEnv.query('unit.assaultFire', { unit: 'ffLate' }, false)).toBe(true);
  });

  it('A25.8 Axis Minors: broken Morale penalty, home-defense +1 bonus, Romanian 1PAATC exception, and HoB surrender', () => {
    const standard = game([
      { id: 'ax1', def: 'ax.347', side: 'ge', hex: 'uG2', tags: { broken: true } },
      { id: 'axE', def: 'ax.447', side: 'ge', hex: 'uG3', tags: { broken: true } },
    ]);
    const stdEnv = standard.engine.env(standard.state);
    expect(minorNationalityCapabilities(stdEnv, standard.state.pieces['ax1']!)).toEqual({
      nationality: 'ax',
      freeFrench: false,
      assaultFire: false,
      wpCapable: false,
      brokenMoraleAdjustment: -1,
      paatcPenalty: 1,
      hobSurrenderOnTen: true,
      neverEscapes: true,
      ordnanceRedTh: true,
      hobDrm: 3,
    });
    // Non-elite Axis Minor 3-4-7 (printed 7/7) drops to 6 broken Morale; Elite 4-4-7 stays 7.
    expect(stdEnv.query('unit.morale', { unit: 'ax1' }, 7)).toBe(6);
    expect(stdEnv.query('unit.morale', { unit: 'axE' }, 7)).toBe(7);

    // Home defense + Romanian 1st-Line >= 7/43 exception (A25.8, A25.81, A25.82).
    const homeDef = game(
      [{ id: 'rom1', def: 'ax.347', side: 'ge', hex: 'uG4', tags: { broken: true } }],
      {
        scenario: {
          ...BASE_SCENARIO,
          date: 'August 1943',
          ssr: [{ module: 'axis-minor', params: { side: 'ge', subtype: 'romanian', homeDefense: true, vsRussians: true } }],
        },
      },
    );
    const hdEnv = homeDef.engine.env(homeDef.state);
    expect(minorNationalityCapabilities(hdEnv, homeDef.state.pieces['rom1']!)).toMatchObject({
      brokenMoraleAdjustment: 1,
      paatcPenalty: 0,
      neverEscapes: false,
    });
    expect(hdEnv.query('unit.morale', { unit: 'rom1' }, 7)).toBe(8);
  });

  it('A25.9 Allied Minors & Stealthy non-duplication: no double broken-morale penalty or double Stealthy Ambush DRM', () => {
    const { engine, state } = game([
      { id: 'al1', def: 'al.457', side: 'ru', hex: 'uH2', tags: { broken: true } },
      { id: 'alE', def: 'al.458', side: 'ru', hex: 'uH3' },
      { id: 'pa', def: 'pa.337', side: 'ru', hex: 'uH4' },
      { id: 'para', def: 'am.747', side: 'ru', hex: 'uH4' },
      { id: 'stealthTagged', def: 'pa.337', side: 'ru', hex: 'uH5', tags: { stealthy: true } },
    ]);
    const env = engine.env(state);

    expect(minorNationalityCapabilities(env, state.pieces['al1']!)).toMatchObject({
      nationality: 'al',
      brokenMoraleAdjustment: -1,
      paatcPenalty: 1,
      hobDrm: 2,
    });
    expect(minorNationalityCapabilities(env, state.pieces['alE']!)).toMatchObject({
      nationality: 'al',
      paatcPenalty: 0,
    });

    // Broken Allied Minor 4-5-7 (printed 7/7) gets -1 once from aslNationalitiesModule (morale = 6, not 5).
    expect(env.query('unit.morale', { unit: 'al1' }, 7)).toBe(6);

    // Mixed Partisan + Airborne stack and SSR-stealthy Partisan each get -1 Ambush DRM (never -2).
    expect(env.query('cc.ambushDrm', { side: 'ru', hex: 'uH4', units: ['pa', 'para'] }, 0)).toBe(-1);
    expect(env.query('cc.ambushDrm', { side: 'ru', hex: 'uH5', units: ['stealthTagged'] }, 0)).toBe(-1);
  });
});
