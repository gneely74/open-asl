import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, hasLos, inspectionCounters, knownEnemyUnits, piecesModule, redactState, turnModule, viewMemo } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';
import { testFire } from './helpers';

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules, testFire];
const SIDES = { firstSide: 'ge', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
/** Woods in zK4 stand between zK2 and the Russian stack in zK5. */
const WOODS = { zK4: { terrain: 'woods' } };
/** The Russian stack in zK5: a 4-4-7 with a LMG, a 4-5-8 and a 9-1 leader (the leader on top by the engine's order). */
const RUSSIANS: PieceSpec[] = [
  { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' },
  { id: 'rl', def: 'ru.LMG', side: 'ru', heldBy: 'r1' },
  { id: 'r2', def: 'ru.458', side: 'ru', hex: 'zK5' },
  { id: 'L1', def: 'ru.L91', side: 'ru', hex: 'zK5' },
];
const bed = (ge: PieceSpec[], opts: { ru?: PieceSpec[]; phase?: string; terrain?: Record<string, { terrain: string }>; hexMarkers?: Record<string, Record<string, unknown>> } = {}) =>
  makeEngine({ board: 'z', scenario: SIDES, modules: ASL, startPhase: opts.phase ?? 'PFPh', counters: { [CZ_DEF_ID]: CZ_DEF }, terrain: opts.terrain ?? WOODS, pieces: [...(opts.ru ?? RUSSIANS), ...ge], ...(opts.hexMarkers ? { hexMarkers: opts.hexMarkers } : {}) });
const russianIn = (s: GameState, hex: string) => Object.values(s.pieces).filter((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.loc.hex === hex);
const ids = (s: GameState) => Object.keys(s.pieces).filter((id) => s.pieces[id]!.side === 'ru').sort();
const G = (id: string, hex: string, tags?: Record<string, string | number | boolean>): PieceSpec => ({ id, def: 'ge.467', side: 'ge', hex, ...(tags ? { tags } : {}) });

describe('A12.16 Right of Inspection', () => {
  it('a stack in the LOS of a Good Order enemy ground unit is shown whole (A12.16)', () => {
    const { engine, state } = bed([G('g1', 'zK2')], { terrain: {} });
    expect(hasLos(engine.env(state), 'zK2', 'zK5')).toBe(true);
    const ge = redactState(engine, state, 'ge');
    expect(ids(ge)).toEqual(['L1', 'r1', 'r2', 'rl']);
  });

  it('out of the LOS of all his Good Order ground units the enemy sees the top counter and one stand-in carrying the height, Known (A12.16)', () => {
    const { engine, state } = bed([G('g1', 'zK2')]);
    expect(hasLos(engine.env(state), 'zK2', 'zK5')).toBe(false);
    const ge = redactState(engine, state, 'ge');
    // The leader is the top counter by the engine's order (on the MMC he is stacked on, SK1 3.8).
    expect(ids(ge)).toEqual(['?u:ru:zK5', 'L1']);
    expect(ge.pieces['?u:ru:zK5']!.tags).toEqual({ uninspected: true, known: true, counters: 3 });
    expect(JSON.stringify(ge)).not.toMatch(/"(r1|r2|rl)"/);
    // The owner sees his own stack whole.
    expect(ids(redactState(engine, state, 'ru'))).toEqual(['L1', 'r1', 'r2', 'rl']);
  });

  it('in Melee: the units sharing the enemy\'s Location are shown whole to him, though Melee leaves him no Good Order unit (A11.19, A.7, A12.16)', () => {
    // The German 4-6-7 in the Russian stack's Location, both held in Melee: no German unit is in Good Order (A.7), yet a unit
    // in CC reveals itself before CC attacks are declared there (A11.19), and the German must be able to name each target.
    const melee = { zK5: { melee: true } };
    const { engine, state } = bed([G('g1', 'zK5'), G('g2', 'zK2')], { hexMarkers: melee });
    expect(ids(redactState(engine, state, 'ge'))).toEqual(['L1', 'r1', 'r2', 'rl']);
    expect(ids(redactState(engine, state, null))).toEqual(['L1', 'r1', 'r2', 'rl']);
    // Out of Melee and of the LOS (the woods), the same German sees the top counter only.
    const { engine: e2, state: s2 } = bed([G('g2', 'zK2')]);
    expect(ids(redactState(e2, s2, 'ge'))).toEqual(['?u:ru:zK5', 'L1']);
  });

  it('in CC (a CC counter, not yet Melee): the same (A11.19)', () => {
    const { engine, state } = bed([G('g1', 'zK5', { broken: true })], { hexMarkers: { zK5: { cc: true } } });
    expect(ids(redactState(engine, state, 'ge'))).toEqual(['L1', 'r1', 'r2', 'rl']);
  });

  it('the top counter shows with the weapons it possesses: a SW sits on top of its possessor (A4.43)', () => {
    const { engine, state } = bed([G('g1', 'zK2')], { ru: [{ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' }, { id: 'rl', def: 'ru.LMG', side: 'ru', heldBy: 'r1' }, { id: 'r2', def: 'ru.458', side: 'ru', hex: 'zK5', tags: { onTop: 1 } }] });
    const ge = redactState(engine, state, 'ge');
    expect(ids(ge)).toEqual(['?u:ru:zK5', 'r2']);
    const s2 = { ...state, pieces: { ...state.pieces, r1: { ...state.pieces['r1']!, tags: { onTop: 2 } } } };
    const ge2 = redactState(engine, s2, 'ge');
    expect(ids(ge2)).toEqual(['?u:ru:zK5', 'r1', 'rl']);
    expect(ge2.pieces['?u:ru:zK5']!.tags['counters']).toBe(1);
  });

  it('a Hindrance on the LOS does not prevent inspection, and range does not matter (A12.16)', () => {
    const smoke = { zK4: { smoke: true } };
    const { engine, state } = bed([G('g1', 'zK2')], { terrain: {}, hexMarkers: smoke });
    const trace = engine.env(state).query('los.trace', { from: 'zK2', to: 'zK5' }, { clear: true, hindrance: 0, parts: [] });
    expect(trace.clear && trace.hindrance > 0).toBe(true);
    expect(ids(redactState(engine, state, 'ge'))).toEqual(['L1', 'r1', 'r2', 'rl']);
    // Far off (22 hexes), with a clear LOS: no range limit.
    const far = bed([G('g1', 'zGG5')], { terrain: {} });
    expect(far.engine.env(far.state).query('los.trace', { from: 'zGG5', to: 'zK5' }, { clear: true, hindrance: 0, parts: [] }).clear).toBe(true);
    expect(ids(redactState(far.engine, far.state, 'ge'))).toEqual(['L1', 'r1', 'r2', 'rl']);
  });

  it("the viewer's own concealed and hidden units count: he knows where they are (A12.16)", () => {
    for (const tags of [{ concealed: true }, { hip: true }] as Record<string, boolean>[]) {
      const { engine, state } = bed([G('g1', 'zK2'), G('g2', 'zK7', tags)]);
      expect(hasLos(engine.env(state), 'zK7', 'zK5')).toBe(true);
      expect(ids(redactState(engine, state, 'ge')), JSON.stringify(tags)).toEqual(['L1', 'r1', 'r2', 'rl']);
    }
  });

  it('a Dummy is never Good Order and sees nothing for its side; nor does a broken unit (A12.11, A12.16)', () => {
    const dummies: PieceSpec[] = [
      { id: 'd1', def: CZ_DEF_ID, side: 'ge', hex: 'zK7' },
      { id: 'd2', def: CZ_DEF_ID, side: 'ge', hex: 'zK7' },
    ];
    const a = bed([G('g1', 'zK2'), ...dummies]);
    expect(ids(redactState(a.engine, a.state, 'ge'))).toEqual(['?u:ru:zK5', 'L1']);
    const b = bed([G('g1', 'zK2'), G('g2', 'zK7', { broken: true })]);
    expect(ids(redactState(b.engine, b.state, 'ge'))).toEqual(['?u:ru:zK5', 'L1']);
  });

  it('before play begins no enemy stack may be inspected, even in plain view (A2.9)', () => {
    const { engine, state } = bed([G('g1', 'zK2')], { terrain: {} });
    const setup = { ...state, phase: 'setup' };
    expect(ids(redactState(engine, setup, 'ge'))).toEqual(['?u:ru:zK5', 'L1']);
    expect(ids(redactState(engine, setup, 'ru'))).toEqual(['L1', 'r1', 'r2', 'rl']);
  });

  it('the public view of a stack is its enemy view, never more', () => {
    const { engine, state } = bed([G('g1', 'zK2'), G('g2', 'zK3')]);
    const pub = redactState(engine, state, null);
    expect(ids(pub)).toEqual(['?u:ru:zK5', 'L1']);
    // Each side's stack as the public sees it is that side's enemy view of it.
    const sideOf = (v: GameState, side: string) => JSON.stringify(Object.fromEntries(Object.entries(v.pieces).filter(([, p]) => p.side === side)));
    expect(sideOf(pub, 'ru')).toBe(sideOf(redactState(engine, state, 'ge'), 'ru'));
    expect(sideOf(pub, 'ge')).toBe(sideOf(redactState(engine, state, 'ru'), 'ge'));
  });

  it('known but not inspected: the rules still count the units beneath as Known Enemy Units (A12.16 "verification")', () => {
    const { engine, state } = bed([G('g1', 'zK2')]);
    expect(knownEnemyUnits(engine.env(state), 'ge').map((p) => p.id).sort()).toEqual(['L1', 'r1', 'r2']);
  });

  it('a view is the same with or without a memo, and a memo carried across states traces each LOS once', () => {
    const { engine, state } = bed([G('g1', 'zK2'), G('g2', 'zM2'), G('g3', 'zP3')]);
    const memo = viewMemo();
    expect(redactState(engine, state, 'ge', memo)).toEqual(redactState(engine, state, 'ge'));
    const before = inspectionCounters.traces;
    const again = { ...state, seq: state.seq + 1 };
    redactState(engine, again, 'ge', memo);
    expect(inspectionCounters.traces - before).toBe(0);
  });

  it('a memo carried across states follows the top counter coming out from beneath an entrenchment: the stand-in stands with it', () => {
    const { engine, state } = bed([G('g1', 'zK2')]);
    const memo = viewMemo();
    const beneath = { ...state, pieces: { ...state.pieces, L1: { ...state.pieces['L1']!, loc: { kind: 'hex' as const, hex: 'zK5', pos: { ent: 'foxhole' as const } } } } };
    expect(redactState(engine, beneath, 'ge', memo)).toEqual(redactState(engine, beneath, 'ge'));
    const onTop = { ...beneath, seq: beneath.seq + 1, pieces: { ...beneath.pieces, L1: { ...beneath.pieces['L1']!, loc: { kind: 'hex' as const, hex: 'zK5' } } } };
    expect(redactState(engine, onTop, 'ge', memo)).toEqual(redactState(engine, onTop, 'ge'));
  });

  it('the Starter Kit has no Right of Inspection: its views are unchanged', () => {
    const sk = makeEngine({ board: 'z', scenario: SIDES, modules: [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules], startPhase: 'PFPh', terrain: WOODS, pieces: [...RUSSIANS, G('g1', 'zK2')] });
    expect(sk.engine.pipeline.has('piece.inspectableBy')).toBe(false);
    expect(JSON.stringify(redactState(sk.engine, sk.state, 'ge').pieces)).toBe(JSON.stringify(sk.state.pieces));
  });
});

describe('A12.16 the top counter is the owner\'s to choose ("Put on top")', () => {
  const put = (engine: Engine, s: GameState, unit: string, side = 'ru') => {
    const d = engine.currentDecision(s)!;
    return { why: engine.validate(s, { type: 'stack.top', unit, side: d.owner === side ? side : side, decisionId: d.id } as Action), d };
  };

  it('the owner puts a unit on top in a decision he holds; the enemy then sees that unit, and the engine order is the default', () => {
    const { engine, state } = bed([G('g1', 'zK2')], { phase: 'MPh' });
    // The German holds the MPh decision: the Russian may not reorder now.
    expect(put(engine, state, 'r2').why).toMatch(/decision/);
    const ru = bed([G('g1', 'zK2')], { phase: 'PFPh' });
    let s = { ...ru.state };
    // Russian Prep Fire: hand the phase to the Russian.
    s = { ...s, attacker: 'ru', decisions: s.decisions.map((d) => ({ ...d, owner: 'ru' })) };
    expect(put(ru.engine, s, 'r2').why).toBeNull();
    const t = act(ru.engine, s, { type: 'stack.top', unit: 'r2' } as never);
    expect(t.state.pieces['r2']!.tags['onTop']).toBe(1);
    expect(ids(redactState(ru.engine, t.state, 'ge'))).toEqual(['?u:ru:zK5', 'r2']);
    // The decision is still his: a free action.
    expect(ru.engine.currentDecision(t.state)!.id).toBe(ru.engine.currentDecision(s)!.id);
    // Then the 4-4-7 on top of it: the later choice wins, and it shows with its LMG.
    const t2 = act(ru.engine, t.state, { type: 'stack.top', unit: 'r1' } as never);
    expect(t2.state.pieces['r1']!.tags['onTop']).toBe(2);
    expect(ids(redactState(ru.engine, t2.state, 'ge'))).toEqual(['?u:ru:zK5', 'r1', 'rl']);
    // Not among the legal actions: random play and the computer opponent never spend an action on it.
    expect(ru.engine.legalActions(t2.state, 'ru').some((a) => a.type === 'stack.top')).toBe(false);
  });

  it('refused with a reason: the top counter already, alone, concealed, hidden, a weapon, the enemy\'s or no such piece', () => {
    const { engine, state: s0 } = bed([G('g1', 'zK2')], {
      ru: [...RUSSIANS, { id: 'a1', def: 'ru.447', side: 'ru', hex: 'zP5' }, { id: 'c1', def: 'ru.447', side: 'ru', hex: 'zP7', tags: { concealed: true } }, { id: 'cz1', def: CZ_DEF_ID, side: 'ru', hex: 'zP7' }, { id: 'h1', def: 'ru.447', side: 'ru', hex: 'zP9', tags: { hip: true } }],
    });
    const s = { ...s0, decisions: s0.decisions.map((d) => ({ ...d, owner: 'ru' })) };
    expect(put(engine, s, 'L1').why).toMatch(/Already the top counter/);
    expect(put(engine, s, 'a1').why).toMatch(/Alone/);
    expect(put(engine, s, 'c1').why).toMatch(/"\?" is the top counter/);
    expect(put(engine, s, 'h1').why).toMatch(/hidden/);
    expect(put(engine, s, 'rl').why).toMatch(/Only a unit/);
    expect(put(engine, s, 'g1').why).toBe(put(engine, s, 'nosuch').why);
  });
});
