import { describe, expect, it } from 'vitest';
import type { GameState, Piece, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { ABANDONED_TAG } from '../../src/asl/crewSurvival';
import { UNARMED_HS, UNARMED_SQUAD, WAS_DEF } from '../../src/asl/prisoners';
import {
  VICTORY_ACCOUNTING_EXT,
  prisonerCvpValue,
  sideCvpLost,
  sideEvpScored,
  unitCvpValue,
  victoryLedger,
  type CvpBreakdown,
  type EvpBreakdown,
  type VictoryLedger,
} from '../../src/asl/victoryAccounting';
import { makeEngine } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const EXTRA_COUNTERS: Record<string, CounterDef> = {
  'ge.hero': {
    id: 'ge.hero',
    nationality: 'ge',
    kind: 'leader',
    morale: 9,
    brokenMorale: 9,
    leadership: 0,
    selfRally: true,
    noBrokenSide: true,
    hero: { fp: 1, range: 4 },
  },
  'ge.printedAfv': {
    id: 'ge.printedAfv',
    nationality: 'ge',
    name: 'Printed VP Tank',
    kind: 'vehicle',
    tracked: true,
    mp: 12,
    groundPressure: 'normal',
    af: { hull: { front: 6, side: 3, rear: 3 }, turret: { front: 6, side: 4, rear: 4 } },
    turret: 'T',
    targetSize: 'normal',
    ma: { type: 'AT', caliber: 75, barrel: 'L', rof: 1, ammo: { he: true, ap: true } },
    mg: {},
    ceDrm: 2,
    crewMorale: 8,
    cvp: 9,
  },
};

function withPieceMutated(state: GameState, id: string, patch: Partial<Piece>): GameState {
  const cur = state.pieces[id]!;
  return {
    ...state,
    pieces: {
      ...state.pieces,
      [id]: { ...cur, ...patch },
    },
  };
}

describe('Full ASL Victory Conditions & CVP/EVP Accounting (ASLRB A26.22–A26.3)', () => {
  it('computes unitCvpValue for squads, half-squads, crews, and leaders (including negative/zero/positive DRM and wounded)', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      counters: EXTRA_COUNTERS,
      pieces: [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yN5' },
        { id: 'hs', def: 'ge.247', side: 'ge', hex: 'yN5' },
        { id: 'cr', def: 'ge.228c', side: 'ge', hex: 'yN5' },
        { id: 'l92', def: 'ru.L92', side: 'ru', hex: 'yP9' },
        { id: 'l91', def: 'ge.L91', side: 'ge', hex: 'yN5' },
        { id: 'l91w', def: 'ge.L91', side: 'ge', hex: 'yN5', tags: { wounds: 1 } },
        { id: 'l80', def: 'ge.L80', side: 'ge', hex: 'yN5' },
        { id: 'l6p1', def: 'ru.L61', side: 'ru', hex: 'yP9' },
        { id: 'hero', def: 'ge.hero', side: 'ge', hex: 'yN5' },
      ],
    });
    const env = engine.env(state);

    expect(VICTORY_ACCOUNTING_EXT).toBe('asl.victoryAccounting');
    expect(unitCvpValue(env, state.pieces['sq']!)).toBe(2);
    expect(unitCvpValue(env, state.pieces['hs']!)).toBe(1);
    expect(unitCvpValue(env, state.pieces['cr']!)).toBe(2);
    expect(unitCvpValue(env, state.pieces['l92']!)).toBe(3); // 1 + |-2|
    expect(unitCvpValue(env, state.pieces['l91']!)).toBe(2); // 1 + |-1|
    expect(unitCvpValue(env, state.pieces['l91w']!)).toBe(2); // wounded keeps full VP (A26.211)
    expect(unitCvpValue(env, state.pieces['l80']!)).toBe(1); // 1 + 0
    expect(unitCvpValue(env, state.pieces['l6p1']!)).toBe(1); // positive DRM still 1 VP
    expect(unitCvpValue(env, state.pieces['hero']!)).toBe(0); // Hero = 0 CVP (A26.211)
  });

  it('doubles CVP for guarded prisoners and unarmed counters with WAS_DEF per A26.222', () => {
    const { engine, state: base } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      pieces: [
        { id: 'guard', def: 'ru.447', side: 'ru', hex: 'yN5' },
        { id: 'pSq', def: UNARMED_SQUAD, side: 'ge', hex: 'yN5', tags: { [WAS_DEF]: 'ge.467' } },
        { id: 'pCrew', def: UNARMED_HS, side: 'ge', hex: 'yN5', tags: { [WAS_DEF]: 'ge.228c' } },
        { id: 'pLdr', def: 'ge.L91', side: 'ge', hex: 'yN5' },
        { id: 'pElim', def: UNARMED_SQUAD, side: 'ge', hex: 'yN5', tags: { [WAS_DEF]: 'ge.467', prisoner: true } },
      ],
    });

    let state = withPieceMutated(base, 'pSq', { loc: { kind: 'guarded', by: 'guard' } });
    state = withPieceMutated(state, 'pCrew', { loc: { kind: 'guarded', by: 'guard' } });
    state = withPieceMutated(state, 'pLdr', { loc: { kind: 'guarded', by: 'guard' } });
    // Eliminated prisoner reverts to normal CVP (2, not 4) per A26.222.
    state = withPieceMutated(state, 'pElim', { loc: { kind: 'eliminated' } });

    const env = engine.env(state);
    expect(prisonerCvpValue(env, state.pieces['pSq']!)).toBe(4);
    expect(prisonerCvpValue(env, state.pieces['pCrew']!)).toBe(4); // Crew = 2 normal -> 4 captured
    expect(prisonerCvpValue(env, state.pieces['pLdr']!)).toBe(4); // 9-1 = 2 normal -> 4 captured

    const breakdown = sideCvpLost(env, 'ge');
    expect(breakdown.prisoners).toBe(12); // 4 + 4 + 4
    expect(breakdown.eliminatedPersonnel).toBe(2); // eliminated squad = 2 normal
    expect(breakdown.total).toBe(14);
  });

  it('calculates vehicle, wreck, abandoned AFV, malfunctioned MA, unarmored truck, and printed-CVP values per A26.212 / A26.222', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      counters: EXTRA_COUNTERS,
      pieces: [
        // PzKw IVF2: base 1 + AF 6 (ceil(6/5)=2) + MA 1 + inherent crew 2 = 6
        { id: 'pzWreck', def: 'ge.pzivf2', side: 'ge', hex: 'yN5', tags: { wreck: true } },
        // Abandoned PzKw IVF2 wreck: base 1 + AF 6 (2) + MA 1 + no crew (0) = 4
        { id: 'pzAbandWreck', def: 'ge.pzivf2', side: 'ge', hex: 'yN6', tags: { wreck: true, [ABANDONED_TAG]: true } },
        // Abandoned non-wreck AFV on map (not captured): 0 CVP lost until destroyed or captured
        { id: 'pzAbandLive', def: 'ge.pzivf2', side: 'ge', hex: 'yN7', tags: { [ABANDONED_TAG]: true } },
        // T-34 M43 (AF 11 -> 3) with malf MA (0) and abandoned (0): 1 + 3 = 4 (A26.222 KV-1E example)
        { id: 't34MalfAband', def: 'ru.T34M43', side: 'ru', hex: 'yP8', tags: { malf: true, [ABANDONED_TAG]: true } },
        // Unarmed, unarmored truck: 1 VP base only (A26.212 EX)
        { id: 'truck', def: 'ge.truck', side: 'ge', hex: 'yN8', tags: { wreck: true } },
        // Printed cvp = 9
        { id: 'printed', def: 'ge.printedAfv', side: 'ge', hex: 'yN9', tags: { wreck: true } },
        // Captured Russian T-34 M43 held by Germans (active, not wreck): normal 7 -> doubled 14
        { id: 'capT34', def: 'ru.T34M43', side: 'ge', hex: 'yO5' },
      ],
    });
    const env = engine.env(state);

    expect(unitCvpValue(env, state.pieces['pzWreck']!)).toBe(6);
    expect(unitCvpValue(env, state.pieces['pzAbandWreck']!)).toBe(4);
    expect(unitCvpValue(env, state.pieces['t34MalfAband']!)).toBe(4);
    expect(unitCvpValue(env, state.pieces['truck']!)).toBe(1);
    expect(unitCvpValue(env, state.pieces['printed']!)).toBe(9);
    expect(unitCvpValue(env, state.pieces['capT34']!)).toBe(7);

    const geLost = sideCvpLost(env, 'ge');
    expect(geLost.vehicles).toBe(6 + 4 + 1 + 9); // pzAbandLive is NOT wrecked or captured -> 0
    expect(geLost.capturedEquipment).toBe(0);
    expect(geLost.total).toBe(20);

    const ruLost = sideCvpLost(env, 'ru');
    expect(ruLost.vehicles).toBe(0); // t34MalfAband is alive on map
    expect(ruLost.capturedEquipment).toBe(14); // captured T-34 doubled (7 * 2)
    expect(ruLost.total).toBe(14);
  });

  it('accounts for eliminated and captured non-vehicular Guns (2 VP normal, 4 VP captured)', () => {
    const { engine, state: base } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      pieces: [
        { id: 'gunElim', def: 'ge.AT75L', side: 'ge', hex: 'yN5' },
        { id: 'gunCap', def: 'ge.AA88L', side: 'ru', hex: 'yN6' }, // German Gun held by Russian side -> captured
        { id: 'gunLive', def: 'ge.AT75L', side: 'ge', hex: 'yN7' },
      ],
    });

    const state = withPieceMutated(base, 'gunElim', { loc: { kind: 'eliminated' } });
    const env = engine.env(state);

    expect(unitCvpValue(env, state.pieces['gunElim']!)).toBe(2);
    expect(unitCvpValue(env, state.pieces['gunCap']!)).toBe(2);

    const geLost = sideCvpLost(env, 'ge');
    expect(geLost.guns).toBe(2);
    expect(geLost.capturedEquipment).toBe(4);
    expect(geLost.total).toBe(6);

    const ruLost = sideCvpLost(env, 'ru');
    expect(ruLost.total).toBe(0);
  });

  it('scores Exit VP for unbroken personnel, non-Recalled vehicles with inherent crew, Guns, and exited prisoners doubled per A26.23 / A26.3', () => {
    const { engine, state: base } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      pieces: [
        { id: 'sqOk', def: 'ru.447', side: 'ru', hex: 'yN5' }, // 2 EVP
        { id: 'ldrOk', def: 'ru.L92', side: 'ru', hex: 'yN5' }, // 3 EVP
        { id: 'sqBroken', def: 'ru.447', side: 'ru', hex: 'yN5', tags: { broken: true } }, // 0 EVP (broken)
        { id: 't34Ok', def: 'ru.T34M43', side: 'ru', hex: 'yN5' }, // 7 EVP (1 + 3 AF + 1 MA + 2 crew)
        { id: 't34Recall', def: 'ru.T34M43', side: 'ru', hex: 'yN5', tags: { recall: true } }, // 0 EVP (Recalled)
        { id: 'prisoner', def: UNARMED_SQUAD, side: 'ge', hex: 'yN5', tags: { [WAS_DEF]: 'ge.467' } }, // 4 EVP (doubled)
      ],
    });

    let state = withPieceMutated(base, 'sqOk', { loc: { kind: 'offboard', edge: 'exited' } });
    state = withPieceMutated(state, 'ldrOk', { loc: { kind: 'offboard', edge: 'exited' } });
    state = withPieceMutated(state, 'sqBroken', { loc: { kind: 'offboard', edge: 'exited' } });
    state = withPieceMutated(state, 't34Ok', { loc: { kind: 'offboard', edge: 'exited' } });
    state = withPieceMutated(state, 't34Recall', { loc: { kind: 'offboard', edge: 'exited' } });
    state = withPieceMutated(state, 'prisoner', { loc: { kind: 'guarded', by: 'sqOk' } });

    const env = engine.env(state);
    const evp = sideEvpScored(env, 'ru');
    expect(evp.personnel).toBe(5); // 2 (squad) + 3 (9-2 leader); broken squad excluded
    expect(evp.vehicles).toBe(7); // T-34 M43 with inherent crew; Recalled T-34 excluded
    expect(evp.guns).toBe(0);
    expect(evp.prisoners).toBe(4); // German squad prisoner escorted offboard by exited Guard -> doubled
    expect(evp.total).toBe(16);

    const queried = env.query('victory.evpScored', { side: 'ru' }, null as unknown as EvpBreakdown);
    expect(queried).toEqual(evp);
  });

  it('exposes victory.cvpLost, victory.evpScored, and victory.ledger queries with full per-side summary', () => {
    const { engine, state: base } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      pieces: [
        { id: 'ruSqElim', def: 'ru.447', side: 'ru', hex: 'yN5' }, // 2 CVP lost by ru
        { id: 'ruTankExit', def: 'ru.T34M43', side: 'ru', hex: 'yN6' }, // 7 EVP scored by ru
        { id: 'geLdrElim', def: 'ge.L91', side: 'ge', hex: 'yP8' }, // 2 CVP lost by ge
        { id: 'geGunElim', def: 'ge.AT75L', side: 'ge', hex: 'yP9' }, // 2 CVP lost by ge
        { id: 'geSqExit', def: 'ge.467', side: 'ge', hex: 'yP7' }, // 2 EVP scored by ge
      ],
    });

    let state = withPieceMutated(base, 'ruSqElim', { loc: { kind: 'eliminated' } });
    state = withPieceMutated(state, 'ruTankExit', { loc: { kind: 'offboard', edge: 'exited' } });
    state = withPieceMutated(state, 'geLdrElim', { loc: { kind: 'eliminated' } });
    state = withPieceMutated(state, 'geGunElim', { loc: { kind: 'eliminated' } });
    state = withPieceMutated(state, 'geSqExit', { loc: { kind: 'offboard', edge: 'exited' } });

    const env = engine.env(state);
    const ruCvp = env.query('victory.cvpLost', { side: 'ru' }, null as unknown as CvpBreakdown);
    const geCvp = env.query('victory.cvpLost', { side: 'ge' }, null as unknown as CvpBreakdown);
    const ledger = env.query('victory.ledger', {}, null as unknown as VictoryLedger);

    expect(ruCvp.total).toBe(2);
    expect(geCvp.total).toBe(4);
    expect(ledger).toEqual(victoryLedger(env));

    expect(ledger.sides['ru']!.cvpLost.total).toBe(2);
    expect(ledger.sides['ru']!.cvpInflicted).toBe(4);
    expect(ledger.sides['ru']!.evpScored.total).toBe(7);

    expect(ledger.sides['ge']!.cvpLost.total).toBe(4);
    expect(ledger.sides['ge']!.cvpInflicted).toBe(2);
    expect(ledger.sides['ge']!.evpScored.total).toBe(2);
  });

  it('includes squad Casualty Reductions from the casualty ledger in sideCvpLost', () => {
    const { engine, state: base } = makeEngine({
      modules: ASL,
      scenario: RU_GE,
      pieces: [
        { id: 'geHs', def: 'ge.247', side: 'ge', hex: 'yN5' }, // reduced from 4-6-7, still on map
      ],
    });

    const state: GameState = {
      ...base,
      ext: {
        ...base.ext,
        'sk1.casualties': [
          { unit: 'geHs', side: 'ge', kind: 'reduced', defId: 'ge.467', vp: 1, turn: 1, phase: 'PFPh', reason: '1KIA' },
        ],
      },
    };

    const env = engine.env(state);
    const geCvp = env.query('victory.cvpLost', { side: 'ge' }, null as unknown as CvpBreakdown);
    expect(geCvp.eliminatedPersonnel).toBe(1);
    expect(geCvp.total).toBe(1);
  });
});
