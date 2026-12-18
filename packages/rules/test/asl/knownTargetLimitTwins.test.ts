import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, hiddenUnitsModule, panzerfaustModule, piecesModule, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { makeEngine, type PieceSpec } from '../fixtures';
import { seatView } from './helpers';

/*
 * A7.212's target selection limit holds a unit to its own Location only "while its own Location is occupied by a Known
 * enemy unit" (SK4 3.2.2.1's enemy unit, the glossary's Known Enemy Unit): a vehicle's Main Armament, a Panzerfaust and
 * Infantry fire alike. An enemy the firer's side cannot see (hidden) or knows only as a "?" (A12.11: "not a Known enemy
 * unit") does not hold it. Twins (A12.1 footnote 18): with a hidden Russian squad in the German stack's hex or without
 * it, the German seat reads the same view, the same legal list and the same answer to every shot; before, the hidden
 * squad refused the shots and so told the seat it was there.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, hiddenUnitsModule, panzerfaustModule];
const SSR = { module: 'hidden-units', params: { side: 'ru', rule: 'SSR 1' }, text: 'SSR 1' };
const scenario: Partial<ScenarioDef> = {
  firstSide: 'ge',
  date: '10 October 1944',
  month: 10,
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
  forces: [
    { id: 'ge', group: 'G', side: 'ge', units: [{ def: 'ge.467', count: 2 }], setup: { kind: 'area', description: '', hexes: [] } },
    { id: 'ru', group: 'R', side: 'ru', units: [{ def: 'ru.T34M43', count: 1 }], setup: { kind: 'area', description: '', hexes: [] } },
  ],
  ssr: [SSR],
} as never;
/** The German 4-6-7 and PzKpfw IVF2 in the K5 woods, a T-34 beside them in K6 and a Russian 4-4-7 in K8. */
const GERMANS: PieceSpec[] = [
  { id: 'g', def: 'ge.467', side: 'ge', hex: 'yK5' },
  { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'yK5', tags: { vca: 3, ca: 3 } },
];
const RUSSIANS: PieceSpec[] = [
  { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
  { id: 'r', def: 'ru.447', side: 'ru', hex: 'yK8' },
];
const HIDDEN: PieceSpec = { id: 'h', def: 'ru.447', side: 'ru', hex: 'yK5', tags: { hip: true } };
const bed = (extra: PieceSpec[]) => makeEngine({ scenario, modules: SK, terrain: { yK5: { terrain: 'woods' } }, startPhase: 'PFPh', pieces: [...GERMANS, ...RUSSIANS, ...extra], seed: 'twins' });
const PROBES: Omit<Action, 'side' | 'decisionId'>[] = [
  { type: 'fire', decl: { units: ['g'], sw: [], target: 'yK8' } } as never,
  { type: 'fire.ordnance', shot: { weapon: 'pz', target: 'yK6', targetType: 'VTT' } } as never,
  { type: 'fire.pf', pf: { unit: 'g', target: 'yK6', targetType: 'VTT', targetUnit: 't34' } } as never,
];
const answer = (engine: Engine, s: GameState, p: Omit<Action, 'side' | 'decisionId'>) => engine.validate(s, { ...p, side: 'ge', decisionId: engine.currentDecision(s)!.id } as Action);
const legalOf = (engine: Engine, s: GameState) => JSON.stringify(engine.legalActions(s, 'ge').map(({ decisionId: _d, ...a }) => a));

describe('A7.212 "Known": a hidden enemy in the firer\'s Location does not hold its fire there (Starter Kit and full ASL)', () => {
  it('twins: with the hidden 4-4-7 in K5 or without it, the German seat gets the same view, legal list and answers; every shot is open', () => {
    const hid = bed([HIDDEN]);
    const none = bed([]);
    expect(hid.state.pieces['h']).toBeDefined();
    expect(seatView(hid.engine, hid.state, 'ge')).toBe(seatView(none.engine, none.state, 'ge'));
    expect(legalOf(hid.engine, hid.state)).toBe(legalOf(none.engine, none.state));
    for (const p of PROBES) {
      expect(answer(hid.engine, hid.state, p), String(p.type)).toBe(answer(none.engine, none.state, p));
      expect(answer(hid.engine, hid.state, p), String(p.type)).toBeNull();
    }
  });

  it('a Known enemy unit in K5 still holds all three to K5 (SK4 3.2.2.1, A7.212)', () => {
    const { engine, state } = bed([{ ...HIDDEN, tags: {} }]);
    for (const p of PROBES) expect(answer(engine, state, p), String(p.type)).toMatch(/may only fire at that hex/);
  });
});

describe('A7.212 "Known" in full ASL: a "?" in the firer\'s Location is not a Known enemy unit (A12.11)', () => {
  const ASL: RuleModule[] = [...SK, ...aslCoreModules, ...aslConcealmentModules];
  const asl = (concealed: boolean) =>
    makeEngine({
      scenario: { ...scenario, ssr: [] } as never,
      modules: ASL,
      counters: { [CZ_DEF_ID]: CZ_DEF },
      terrain: { yK5: { terrain: 'woods' } },
      startPhase: 'PFPh',
      pieces: [...GERMANS, ...RUSSIANS, { id: 'h', def: 'ru.447', side: 'ru', hex: 'yK5', tags: concealed ? { concealed: true } : {} }, ...(concealed ? [{ id: 'q', def: CZ_DEF_ID, side: 'ru', hex: 'yK5' } as PieceSpec] : [])],
      seed: 'twins',
    });

  it('the Main Armament, the Panzerfaust and the squad may fire out of K5 past the concealed 4-4-7; once it is unconcealed, not', () => {
    const cz = asl(true);
    for (const p of PROBES) expect(answer(cz.engine, cz.state, p), String(p.type)).toBeNull();
    const seen = asl(false);
    for (const p of PROBES) expect(answer(seen.engine, seen.state, p), String(p.type)).toMatch(/may only fire at that hex/);
  });
});
