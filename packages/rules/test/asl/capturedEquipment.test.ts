import { describe, expect, it } from 'vitest';
import type { Engine, GameState, QueryEnv, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { shotContext } from '../../src/sk2/ordnance';
import { ABANDONED_TAG } from '../../src/asl/crewSurvival';
import {
  CAPTURED_EXT,
  CAPTURED_TAG,
  captureEquipmentIllegal,
  capturedAfvRedMp,
  capturedBreakdownPenalty,
  capturedOrdnanceThDrm,
  isCapturedEquipment,
  type CapturedEquipmentState,
  type EquipmentCapturedEvent,
} from '../../src/asl/capturedEquipment';
import { act, makeEngine } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const RU_CREW: Record<string, CounterDef> = {
  'ru.228c': {
    id: 'ru.228c',
    nationality: 'ru',
    kind: 'crew',
    quality: 'E',
    fp: 2,
    range: 2,
    morale: 8,
    brokenMorale: 8,
    selfRally: true,
    assaultFire: false,
    elrExempt: true,
  },
};

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const MIXED_ALLIED_GE: Partial<ScenarioDef> = {
  firstSide: 'al',
  sides: [
    { side: 'al', name: 'Allied', nationality: 'am', nationalities: ['am', 'ru'], elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

function envOf(engine: Engine, state: GameState): QueryEnv {
  return {
    state,
    statics: engine.statics,
    query: (name, ctx, fallback) => engine.query(state, name, ctx, fallback).value,
    explain: (name, ctx, fallback) => engine.query(state, name, ctx, fallback),
  };
}

function check(engine: Engine, state: GameState, action: Record<string, unknown>) {
  const d = engine.currentDecision(state)!;
  return engine.validate(state, { side: d.owner, decisionId: d.id, ...action } as never);
}

describe('Full ASL Captured Equipment (ASLRB A21.1–A21.2)', () => {
  it('detects captured SW and Gun and applies -2 B# penalty via helper and sw.breakdown query (A21.11)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: RU_CREW,
      startPhase: 'PFPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'c1', def: 'ru.228c', side: 'ru', hex: 'uK6' },
        // German LMG (printed B# 11) and German 75L AT Gun (inherent B# 12) possessed by Russians
        { id: 'lmg', def: 'ge.LMG', side: 'ru', heldBy: 'r1' },
        { id: 'atg', def: 'ge.AT75L', side: 'ru', heldBy: 'c1' },
      ],
    });
    const env = envOf(engine, state);

    expect(isCapturedEquipment(env, 'lmg', 'ru')).toBe(true);
    expect(isCapturedEquipment(env, 'atg', 'ru')).toBe(true);
    expect(capturedBreakdownPenalty(env, 'lmg', 'ru')).toBe(2);
    expect(capturedBreakdownPenalty(env, 'atg', 'ru')).toBe(2);

    // sw.breakdown query applies -2 once (replaces SK1 captured penalty without double-penalizing).
    expect(engine.query(state, 'sw.breakdown', { sw: 'lmg', user: 'r1' }, null).value).toBe(9);
    expect(engine.query(state, 'sw.breakdown', { sw: 'atg', user: 'c1' }, null).value).toBe(10);
  });

  it('applies +2 TH DRM and Red TH#s for captured Gun and captured AFV MA (A21.12–A21.13)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: RU_CREW,
      startPhase: 'PFPh',
      pieces: [
        { id: 'c1', def: 'ru.228c', side: 'ru', hex: 'uK5' },
        { id: 'atg', def: 'ge.AT75L', side: 'ru', heldBy: 'c1', tags: { ca: 0 } },
        { id: 'pz', def: 'ge.pzivf2', side: 'ru', hex: 'uK6', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK8' },
      ],
    });
    const env = envOf(engine, state);

    expect(capturedOrdnanceThDrm(env, 'atg', 'ru')).toBe(2);
    expect(capturedOrdnanceThDrm(env, 'pz', 'ru')).toBe(2);

    const gunShot = shotContext(
      env,
      { weapon: 'atg', target: 'uK8', targetType: 'ITT' },
      'prep',
      'ru',
    );
    const gunTh = engine.query(state, 'ordnance.thDrm', gunShot, 0);
    const capturedTrace = gunTh.trace.filter((t) => !t.suppressedBy && t.id === 'asl.capturedEquipment.thDrm');
    const suppressedSk2 = gunTh.trace.filter((t) => t.id === 'sk2.th.captured' && !!t.suppressedBy);
    expect(capturedTrace).toHaveLength(1);
    expect(suppressedSk2).toHaveLength(1);
    expect(engine.query(state, 'ordnance.redTh', gunShot, false).value).toBe(true);

    const afvShot = shotContext(
      env,
      { weapon: 'pz', target: 'uK8', targetType: 'ITT' },
      'prep',
      'ru',
    );
    const afvTh = engine.query(state, 'ordnance.thDrm', afvShot, 0);
    expect(afvTh.trace.some((t) => !t.suppressedBy && t.id === 'asl.capturedEquipment.thDrm')).toBe(true);
    expect(engine.query(state, 'ordnance.redTh', afvShot, false).value).toBe(true);
  });

  it('detects Red MP penalty on a captured AFV and exempts same-nationality AFVs (A21.22)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        // German PzKpfw IVF2 operated by Russians -> captured AFV -> Red MP applies
        { id: 'capPz', def: 'ge.pzivf2', side: 'ru', hex: 'uK5' },
        // German PzKpfw IVF2 operated by Germans -> same nationality -> not captured
        { id: 'ownPz', def: 'ge.pzivf2', side: 'ge', hex: 'uK8' },
      ],
    });
    const env = envOf(engine, state);

    expect(isCapturedEquipment(env, 'capPz')).toBe(true);
    expect(capturedAfvRedMp(env, 'capPz')).toBe(true);
    expect(isCapturedEquipment(env, 'ownPz')).toBe(false);
    expect(capturedAfvRedMp(env, 'ownPz')).toBe(false);
  });

  it('claims an unpossessed enemy SW during MPh and an Abandoned enemy AFV during CCPh via equipment.capture', () => {
    // 1. Unpossessed enemy SW capture in MPh
    const swSetup = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'lmg', def: 'ge.LMG', side: 'ge', hex: 'uK5' },
      ],
    });
    const swRes = act(swSetup.engine, swSetup.state, {
      type: 'equipment.capture',
      unit: 'r1',
      target: 'lmg',
    });

    const swPiece = swRes.state.pieces['lmg']!;
    expect(swPiece.side).toBe('ru');
    expect(swPiece.loc).toEqual({ kind: 'held', by: 'r1' });
    expect(swPiece.tags[CAPTURED_TAG]).toBe(true);

    const swEvent = swRes.events.find((e) => e.type === 'asl.equipment.captured');
    expect(swEvent?.payload).toEqual({
      unit: 'r1',
      target: 'lmg',
      side: 'ru',
      originalNationality: 'ge',
    } satisfies EquipmentCapturedEvent);

    const swExt = swRes.state.ext[CAPTURED_EXT] as CapturedEquipmentState;
    expect(swExt.captured['lmg']?.originalNationality).toBe('ge');

    // 2. Abandoned enemy AFV capture in CCPh
    const afvSetup = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'CCPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
      ],
    });
    const afvRes = act(afvSetup.engine, afvSetup.state, {
      type: 'equipment.capture',
      unit: 'r1',
      target: 'pz',
    });

    const pzPiece = afvRes.state.pieces['pz']!;
    expect(pzPiece.side).toBe('ru');
    expect(pzPiece.tags[CAPTURED_TAG]).toBe(true);
    expect(pzPiece.tags[ABANDONED_TAG]).toBeUndefined();
    expect(afvRes.state.pieces['r1']!.loc.kind).toBe('eliminated');

    const afvEvent = afvRes.events.find((e) => e.type === 'asl.equipment.captured');
    expect(afvEvent?.payload).toEqual({
      unit: 'r1',
      target: 'pz',
      side: 'ru',
      originalNationality: 'ge',
    } satisfies EquipmentCapturedEvent);

    const afvEnv = envOf(afvSetup.engine, afvRes.state);
    expect(capturedAfvRedMp(afvEnv, 'pz')).toBe(true);
    // Squad/HS temporary crew doubles captured TH DRM (+4) per A21.22.
    expect(capturedOrdnanceThDrm(afvEnv, 'pz', 'ru')).toBe(4);
  });

  it('exempts same-nationality equipment and allied co-belligerents on mixed forces (A21.11)', () => {
    const sameNat = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: RU_CREW,
      startPhase: 'PFPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'c1', def: 'ru.228c', side: 'ru', hex: 'uK6' },
        { id: 'lmg', def: 'ru.LMG', side: 'ru', heldBy: 'r1' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uK7' },
      ],
    });
    const env1 = envOf(sameNat.engine, sameNat.state);
    expect(isCapturedEquipment(env1, 'lmg', 'ru')).toBe(false);
    expect(capturedBreakdownPenalty(env1, 'lmg', 'ru')).toBe(0);
    expect(capturedOrdnanceThDrm(env1, 't34', 'ru')).toBe(0);
    expect(capturedAfvRedMp(env1, 't34')).toBe(false);
    // ru.LMG has printed B# 11; same nationality incurs no penalty.
    expect(sameNat.engine.query(sameNat.state, 'sw.breakdown', { sw: 'lmg', user: 'r1' }, null).value).toBe(11);

    // Mixed Allied side fielding both 'am' and 'ru': Russian LMG (B# 11) held by US squad is NOT captured,
    // and receives only the -1 allied cross-nationality B# penalty (-> 10).
    const mixed = makeEngine({
      board: 'u',
      scenario: MIXED_ALLIED_GE,
      modules: ASL,
      startPhase: 'PFPh',
      pieces: [
        { id: 'us1', def: 'am.666', side: 'al', hex: 'uK5' },
        { id: 'rlmg', def: 'ru.LMG', side: 'al', heldBy: 'us1' },
      ],
    });
    const env2 = envOf(mixed.engine, mixed.state);
    expect(isCapturedEquipment(env2, 'rlmg', 'al')).toBe(false);
    expect(capturedBreakdownPenalty(env2, 'rlmg', 'al')).toBe(1);
    expect(mixed.engine.query(mixed.state, 'sw.breakdown', { sw: 'rlmg', user: 'us1' }, null).value).toBe(10);
  });

  it('refuses illegal capture attempts (non-abandoned AFV, wrong phase, enemy present, broken unit, different hex, wreck)', () => {
    // Non-abandoned AFV in CCPh
    const nonAband = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'CCPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
      ],
    });
    expect(check(nonAband.engine, nonAband.state, { type: 'equipment.capture', unit: 'r1', target: 'pz' })).toMatch(
      /Abandoned/i,
    );

    // Abandoned AFV in wrong phase (MPh instead of CCPh)
    const wrongPhaseAfv = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
      ],
    });
    expect(
      captureEquipmentIllegal(envOf(wrongPhaseAfv.engine, wrongPhaseAfv.state), 'r1', 'pz', 'ru'),
    ).toMatch(/CCPh/i);

    // Enemy Personnel present in same Location blocks automatic capture
    const enemyPresent = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'lmg', def: 'ge.LMG', side: 'ge', hex: 'uK5' },
      ],
    });
    expect(
      captureEquipmentIllegal(envOf(enemyPresent.engine, enemyPresent.state), 'r1', 'lmg', 'ru'),
    ).toMatch(/enemy Personnel/i);

    // Broken unit, different hex, wreck, and already possessed SW
    const misc = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'rGood', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'rBroken', def: 'ru.447', side: 'ru', hex: 'uK5', tags: { broken: true } },
        { id: 'farSw', def: 'ge.LMG', side: 'ge', hex: 'uK6' },
        { id: 'heldSw', def: 'ge.LMG', side: 'ru', heldBy: 'rGood' },
        { id: 'wreckPz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { wreck: true, [ABANDONED_TAG]: true } },
        { id: 'ownSw', def: 'ru.LMG', side: 'ru', hex: 'uK5' },
      ],
    });
    const miscEnv = envOf(misc.engine, misc.state);
    expect(captureEquipmentIllegal(miscEnv, 'rBroken', 'farSw', 'ru')).toMatch(/broken/i);
    expect(captureEquipmentIllegal(miscEnv, 'rGood', 'farSw', 'ru')).toMatch(/same Location/i);
    expect(captureEquipmentIllegal(miscEnv, 'rGood', 'heldSw', 'ru')).toMatch(/already possessed/i);
    expect(captureEquipmentIllegal(miscEnv, 'rGood', 'ownSw', 'ru')).toMatch(/already belongs/i);

    // Wreck in CCPh
    const wreckCc = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'CCPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'wreckPz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { wreck: true, [ABANDONED_TAG]: true } },
      ],
    });
    expect(captureEquipmentIllegal(envOf(wreckCc.engine, wreckCc.state), 'r1', 'wreckPz', 'ru')).toMatch(/wreck/i);
  });
});
