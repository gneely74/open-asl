import { describe, expect, it } from 'vitest';
import type { Engine, GameState, Piece } from '@asl/engine';
import { CAPTURED_FROM, aslCoreModules, cvpLedger, exitVpAtEnd, piecesModule, turnModule, vehicleVp, vehicleVpParts, type Casualty, type ExitRow, type ScenarioDef, type VehicleDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS, makeEngine } from '../fixtures';

/*
 * The casualty ledger as a seat reads it (ASLRB A26.22, A26.222, A20.1, A20.53, A20.54) and the Exit VP the end adds
 * (A26.23): eliminations; captures still held, which double at the end, an abandoned prisoner's not; captures taken back
 * with the release's reason; the end's own rows. A view that may not name a unit (a prisoner under a concealed Guard) reads
 * the same figures.
 */

const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }], forces: [] };
const MODULES = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

const game = () =>
  makeEngine({
    board: 'u',
    scenario: RU_GE,
    modules: MODULES,
    startPhase: 'RPh',
    pieces: [
      { id: 'g', def: 'ru.447', side: 'ru', hex: 'uJ6' },
      { id: 'a', def: 'ge.467', side: 'ge', hex: 'uJ6', tags: { prisoner: true, wasDef: 'ge.467' } },
      { id: 'q', def: 'ge.467', side: 'ge', hex: 'uJ8' },
      { id: 'gun', def: 'ge.AT75L', side: 'ru', hex: 'uK6', tags: { [CAPTURED_FROM]: 'ge', ca: 0 } },
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uM6', tags: { vca: 0 } },
    ],
    dice: Array(40).fill(3),
  }) as { engine: Engine; state: GameState };

const row = (unit: string | undefined, kind: Casualty['kind'], vp: number, reason: string, more: Partial<Casualty> = {}): Casualty => ({ ...(unit ? { unit } : {}), side: 'ge', kind, defId: 'ge.467', vp, turn: 1, phase: 'CCPh', reason, ...more }) as Casualty;

/** The state with prisoner `p` under the Guard, the ledger rows given, and the exit rows given. */
function withLedger(s0: GameState, rows: Casualty[], exits: ExitRow[] = []): GameState {
  const p: Piece = { id: 'p', defId: 'x.unarmed', side: 'ge', loc: { kind: 'guarded', by: 'g' }, tags: { wasDef: 'ge.467' } };
  return { ...s0, pieces: { ...s0.pieces, p }, ext: { ...s0.ext, 'sk1.casualties': rows, 'sk1.exited': exits } };
}

const ROWS = [
  row('e', 'eliminated', 2, 'IFT KIA'),
  row('p', 'captured', 2, 'captured (ASLRB A20.22)'),
  row('q', 'captured', 2, 'captured (ASLRB A20.22)'),
  row('q', 'released', -2, 'escaped (ASLRB A20.55)'),
  row('a', 'captured', 2, 'surrendered (ASLRB A20.21)'),
  row('gun', 'captured', 2, 'captured (ASLRB A26.222)', { defId: 'ge.AT75L' }),
  row('k', 'captured', 2, 'eliminated by its own side\'s fire: double (ASLRB A20.54)', { double: 'ownFire' }),
];

describe('the CVP ledger in its groups (A26.22, A26.222, A20.1)', () => {
  it('eliminated, captured still held (the abandoned prisoner marked), released with its reason; the end would add the guarded prisoner and the Gun', () => {
    const { engine, state } = game();
    const l = cvpLedger(engine.env(withLedger(state, ROWS)), 'ge');
    expect(l.eliminated.map((c) => [c.unit, c.vp])).toEqual([['e', 2], ['k', 2]]);
    expect(l.captured.map((c) => [c.row.unit, c.abandoned])).toEqual([['p', false], ['a', true], ['gun', false]]);
    expect(l.released.map((r) => [r.of?.unit, r.row.reason])).toEqual([['q', 'escaped (ASLRB A20.55)']]);
    expect(l.doubled).toEqual([]);
    // A20.1: the abandoned prisoner keeps its 2 CVP but is no longer under guard, so it does not double.
    expect(l.atEnd).toBe(4);
  });

  it('once the scenario has ended: the end rows under their own group, nothing more to add', () => {
    const { engine, state } = game();
    const end = [...ROWS, row('p', 'captured', 2, 'still under guard at the end of the scenario: double (ASLRB A20.1)', { double: 'end' }), row('gun', 'captured', 2, 'captured at the end of the scenario: double (ASLRB A26.222)', { defId: 'ge.AT75L', double: 'end' })];
    const s = { ...withLedger(state, end), result: { winner: 'ru', reason: 'scenario end' } } as GameState;
    const l = cvpLedger(engine.env(s), 'ge');
    expect(l.doubled.map((c) => c.unit)).toEqual(['p', 'gun']);
    expect(l.captured.map((c) => c.row.unit)).toEqual(['p', 'a', 'gun']);
    expect(l.atEnd).toBe(0);
  });

  it('a view that may not name the units reads the same figures: a hidden prisoner counts, its own release pairs with its capture', () => {
    const { engine, state } = game();
    const truth = cvpLedger(engine.env(withLedger(state, ROWS)), 'ge');
    // The prisoner under a concealed Guard (its id kept out of the view, the piece absent) and the escaped unit, now concealed too.
    const scrub = (c: Casualty): Casualty => (c.unit === 'p' || c.unit === 'q' ? (({ unit: _u, ...rest }) => rest as Casualty)(c) : c);
    const s = withLedger(state, ROWS.map(scrub));
    const { p: _p, ...pieces } = s.pieces;
    const l = cvpLedger(engine.env({ ...s, pieces }), 'ge');
    expect(l.atEnd).toBe(truth.atEnd);
    expect(l.captured.length).toBe(truth.captured.length);
    expect(l.released.length).toBe(1);
    expect(l.released[0]!.of).toBeDefined();
  });
});

describe('the Exit VP the end adds (A26.23)', () => {
  it('a prisoner\'s exit row doubles at the end; a Guard\'s own does not; nothing once the end rows are in', () => {
    const { engine, state } = game();
    const exits: ExitRow[] = [{ unit: 'g2', side: 'ge', vp: 2 }, { unit: 'x1', side: 'ge', vp: 2, prisoner: true, guard: 'g2' }, { unit: 'x2', side: 'ge', vp: 1, prisoner: true, guard: 'g2' }];
    expect(exitVpAtEnd(engine.env(withLedger(state, [], exits)), 'ge')).toBe(3);
    expect(exitVpAtEnd(engine.env(withLedger(state, [], exits)), 'ru')).toBe(0);
    const doubled = [...exits, { ...exits[1]!, double: true as const }, { ...exits[2]!, double: true as const }];
    expect(exitVpAtEnd(engine.env(withLedger(state, [], doubled)), 'ge')).toBe(0);
  });
});

describe('a vehicle\'s VP by its terms (A26.212, A26.213)', () => {
  it('the PzKpfw IVF2: 1 + MA 1 + AF 2 + crew 2; its MA malfunctioned, MA 0', () => {
    const { engine, state } = game();
    const env = engine.env(state);
    const d = COUNTERS['ge.pzivf2'] as VehicleDef;
    const parts = vehicleVpParts(env, state.pieces['pz']!, d);
    expect(parts.base + parts.ma + parts.af + parts.crew).toBe(vehicleVp(env, state.pieces['pz']!, d));
    expect(parts.ma).toBe(1);
    expect(parts.crew).toBe(2);
    const malf = { ...state.pieces['pz']!, tags: { ...state.pieces['pz']!.tags, malf: true } };
    expect(vehicleVpParts(env, malf, d).ma).toBe(0);
  });
});
