import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent, RuleModule } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, CZ_WINDOW, aslConcealmentModules, aslCoreModules, czAt, czStandingChoice, hiddenUnitsModule, piecesModule, redactState, turnModule, type HexTerrainSpec } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { makeEngine, type PieceSpec } from '../fixtures';

/*
 * The RtPh and concealed or hidden units (ASLRB A10.533, A12.32):
 * - A10.533: "A concealed unit can possibly claim Interdiction or force a routing unit to alter its route by becoming Known
 *   (i.e., by forfeiting its concealment) during that RtPh while in the LOS of the routing unit."
 * - A12.32: "A hidden unit may sacrifice its hidden status and become concealed ... to affect an enemy unit during that unit's
 *   RtPh."
 * - Q&A [K33] to A10.5 & A12.3: a broken unit routs ADJACENT to a HIP unit and declares its rout done; the HIP unit may then
 *   drop HIP, and "It must rout further if it can; otherwise, it must Surrender or be eliminated for Failure to Rout"; one that
 *   waits until a second broken unit begins its rout does not eliminate the first.
 *
 * The Interdict window opens at the start of a side's rout step and again as each router's rout ends, on a public condition:
 * the router in the LOS of an enemy "?" stack or of a Location where the card lets the enemy hide a unit (A12.1 footnote 18).
 *
 * Board z is Open Ground but for the zK8 woods and the zJ8 brush, where the card lets the Germans hide units; zJ8 is ADJACENT
 * to zK8 and zK9, two hexes from zL8. The broken Russian 4-4-7 under DM in zK5 routs to the zK8 woods (zK6, zK7: 4 MF).
 */
const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules, hiddenUnitsModule];
const scenario = (spots: string[]) => ({
  firstSide: 'ru',
  date: '20 August 1942',
  month: 8,
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
  forces: [{ id: 'ge', side: 'ge', units: [], setup: { kind: 'area', description: 'test', hexes: spots } }],
  ssr: [{ module: 'hidden-units', params: { side: 'ge', quota: 2 }, text: 'HIP' }],
});
const ROUTER: PieceSpec = { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { broken: true, dm: true } };
// A Good Order German far off: he Controls zA1 in both twins of every comparison (A26.1), out of the rout's Normal Range.
const KEEP: PieceSpec = { id: 'g9', def: 'ge.467', side: 'ge', hex: 'zA1' };
const hid = (id: string, hex = 'zJ8', def = 'ge.467'): PieceSpec => ({ id, def, side: 'ge', hex, tags: { hip: true } });
const TERRAIN: Record<string, HexTerrainSpec> = { zK8: { terrain: 'woods' }, zJ8: { terrain: 'brush' } };
const bed = (pieces: PieceSpec[], opts: { spots?: string[]; terrain?: Record<string, HexTerrainSpec>; dice?: number[]; keep?: PieceSpec } = {}) =>
  makeEngine({
    board: 'z',
    scenario: scenario(opts.spots ?? ['zJ8']) as never,
    modules: ASL,
    startPhase: 'AFPh',
    counters: { [CZ_DEF_ID]: CZ_DEF },
    terrain: { ...TERRAIN, ...opts.terrain },
    pieces: [ROUTER, opts.keep ?? KEEP, ...pieces],
    seed: 'hipRout',
    ...(opts.dice ? { dice: opts.dice } : {}),
  });

/** A run of actions, each made by the owner of the decision then open; collects the events and the state before each. */
class Run {
  events: LoggedEvent[] = [];
  steps: { before: GameState; events: LoggedEvent[] }[] = [];
  constructor(
    readonly engine: Engine,
    public s: GameState,
  ) {}
  go(a: Record<string, unknown>) {
    const d = this.engine.currentDecision(this.s)!;
    const t = this.engine.submit(this.s, { side: d.owner, decisionId: d.id, ...a } as Action);
    this.steps.push({ before: this.s, events: t.events as LoggedEvent[] });
    this.events.push(...(t.events as LoggedEvent[]));
    this.s = t.state;
    return this;
  }
  get decision() {
    return this.engine.currentDecision(this.s);
  }
  get window() {
    const d = this.decision;
    return d?.kind === CZ_WINDOW ? (d.data as { window: string; loc?: string; stacks?: string[]; units?: string[] }) : null;
  }
  answer(choice: Record<string, unknown> = { locs: [], units: [] }) {
    expect(this.window?.window).toBe('interdict');
    return this.go({ type: 'cz.window', choice });
  }
  of(type: string) {
    return this.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);
  }
  /** The routing steps, the end of the rout asked for if the last step did not end it. */
  rout(path: string[], stop = true) {
    for (const to of path) this.go({ type: 'rout.step', unit: 'r1', to });
    if (stop && !this.window && this.engine.legalActions(this.s, 'ru').some((a) => a.type === 'rout.stop')) this.go({ type: 'rout.stop', unit: 'r1' });
    return this;
  }
}
/** To the Russian rout step: the start window (when it opens) is left to the test. */
const toRtph = (b: { engine: Engine; state: GameState }) => new Run(b.engine, b.state).go({ type: 'endPhase' });
const isHid = (s: GameState, id: string) => s.pieces[id]?.tags['hip'] === true;
const lost = (r: Run) => r.of('piece.eliminated').filter((e) => e['id'] === 'r1');
const at = (s: GameState, id: string) => (s.pieces[id]?.loc.kind === 'hex' ? (s.pieces[id]!.loc as { hex: string }).hex : null);

describe('A10.533, A12.32: the Interdict window at the start of the rout step', () => {
  it('opens where a broken unit is in the LOS of a Location the card lets the enemy hide in, whether a unit is there or not; the owner sees his hidden units listed', () => {
    const r = toRtph(bed([hid('h1')]));
    expect(r.window).toMatchObject({ window: 'interdict', stacks: [], units: ['h1'], fallback: { locs: [], units: [] } });
    expect(r.window?.loc).toBeUndefined();
    expect(r.decision!.owner).toBe('ge');
    const empty = toRtph(bed([]));
    expect(empty.window?.units).toEqual([]);
    // The Russian is told only that the window is open.
    expect(redactState(empty.engine, empty.s, 'ru').decisions.at(-1)!.data).toEqual({ window: 'interdict' });
    // No "?" stack and no Location the card lets the Germans hide in sees a broken Russian: no window.
    const none = toRtph(bed([], { spots: ['zA10'], terrain: { zA9: { terrain: 'woods' }, zB9: { terrain: 'woods' }, zB10: { terrain: 'woods' }, zA11: { terrain: 'woods' }, zB11: { terrain: 'woods' } } }));
    expect(none.window).toBeNull();
  });

  it('a hidden squad unmasked there becomes Known (beneath a "?" first, A12.32), and Interdicts the rout through Open Ground in its LOS', () => {
    // The squad hides in the zL3 brush, behind the router: routing away from it, the router's steps through Open Ground are in its LOS
    // and Normal Range.
    const r = toRtph(bed([hid('h1', 'zL3')], { spots: ['zL3'], terrain: { zL3: { terrain: 'brush' } }, dice: [3, 3] })).answer({ locs: [], units: ['h1'] });
    expect(r.of('sk4.concealment.gained')).toEqual([expect.objectContaining({ units: ['h1'], reason: 'hipAct' })]);
    expect(r.of('sk4.concealment.lost')).toEqual([expect.objectContaining({ units: ['h1'], reason: 'voluntary' })]);
    expect([isHid(r.s, 'h1'), r.s.pieces['h1']!.tags['concealed']]).toEqual([false, undefined]);
    expect(czAt(r.engine.env(r.s), 'zL3', 'ge')).toEqual([]);
    r.go({ type: 'rout.step', unit: 'r1', to: 'zK6' });
    const step = r.of('sk1.rout.state').at(-1)!['step'] as { interdiction: string; by?: string[] };
    expect(step).toMatchObject({ interdiction: 'checked', by: ['h1'] });
  });

  it('the standing order "Unmask to Interdict" of a hidden unit answers it; off by default', () => {
    const d = toRtph(bed([hid('h1')])).decision!;
    expect(czStandingChoice(d, {}, () => [])).toEqual({ locs: [], units: [] });
    expect(czStandingChoice(d, { orders: { h1: { interdict: true } } }, () => [])).toEqual({ locs: [], units: ['h1'] });
  });
});

describe('Q&A [K33] to A10.5 & A12.3: the Interdict window as each router\'s rout ends', () => {
  it('the router declares its rout done in zK8; the hidden squad in zJ8 drops HIP; ADJACENT to it now, the router routs on with its MF left', () => {
    const r = toRtph(bed([hid('h1')])).answer();
    r.rout(['zK6', 'zK7', 'zK8']);
    expect(r.window).toMatchObject({ window: 'interdict', loc: 'zK8', stacks: [], units: ['h1'] });
    r.answer({ locs: [], units: ['h1'] });
    expect(isHid(r.s, 'h1')).toBe(false);
    expect(r.of('sk1.rout.state').at(-1)!['reopened']).toEqual({ unit: 'r1', loc: 'zK8' });
    // It may not stop beside the Known squad; it goes on (A10.51: re-figured from zK8), here to zL8, two hexes from zJ8.
    expect(r.engine.legalActions(r.s, 'ru').some((a) => a.type === 'rout.stop')).toBe(false);
    expect(r.engine.validate(r.s, { type: 'rout.step', unit: 'r1', to: 'zK9', side: 'ru', decisionId: r.decision!.id } as Action)).not.toBeNull();
    r.rout(['zL8']);
    // A second end, still in the LOS of the card's spot: the window again, with nothing left hidden.
    if (r.window) r.answer();
    expect(at(r.s, 'r1')).toBe('zL8');
    expect(lost(r)).toEqual([]);
    expect(r.s.ext['sk1.rout']).toBeUndefined();
  });

  it('kept hidden ("no"): the rout ends in zK8 and the squad stays hidden; nothing else happens', () => {
    const r = toRtph(bed([hid('h1')])).answer();
    r.rout(['zK6', 'zK7', 'zK8']).answer();
    expect(isHid(r.s, 'h1')).toBe(true);
    expect(at(r.s, 'r1')).toBe('zK8');
    expect(r.of('sk1.rout.state').some((p) => p['reopened'])).toBe(false);
  });

  it('with no MF left (its path cost 6 MF) it cannot rout further: eliminated for Failure to Rout', () => {
    const r = toRtph(bed([hid('h1')], { terrain: { zK6: { terrain: 'brush' }, zK7: { terrain: 'brush' } } })).answer();
    r.rout(['zK6', 'zK7', 'zK8']).answer({ locs: [], units: ['h1'] });
    expect(lost(r)).toEqual([expect.objectContaining({ id: 'r1', reason: 'failure to rout (ended adjacent to enemy)' })]);
  });

  it('a unit made Known that is not ADJACENT to the router changes nothing: its rout stays done', () => {
    const r = toRtph(bed([hid('h1', 'zL10')], { spots: ['zL10'], terrain: { zL10: { terrain: 'brush' } } })).answer();
    r.rout(['zK6', 'zK7', 'zK8']).answer({ locs: [], units: ['h1'] });
    expect(isHid(r.s, 'h1')).toBe(false);
    expect(at(r.s, 'r1')).toBe('zK8');
    expect(r.of('sk1.rout.state').some((p) => p['reopened'])).toBe(false);
    expect(lost(r)).toEqual([]);
  });

  it('a "?" stack: a real one forfeiting its "?" makes the router rout on; a Dummy stack is removed and changes nothing', () => {
    const real = [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zJ8', tags: { concealed: true } }, { id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
    const dummy = [{ id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }, { id: 'q2', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
    const a = toRtph(bed(real, { spots: ['zA10'] })).answer();
    a.rout(['zK6', 'zK7', 'zK8']);
    expect(a.window).toMatchObject({ loc: 'zK8', stacks: ['zJ8'], units: [] });
    a.answer({ locs: ['zJ8'], units: [] });
    expect(a.s.pieces['g1']!.tags['concealed']).toBeUndefined();
    expect(a.of('sk1.rout.state').at(-1)!['reopened']).toEqual({ unit: 'r1', loc: 'zK8' });
    const b = toRtph(bed(dummy, { spots: ['zA10'] })).answer();
    b.rout(['zK6', 'zK7', 'zK8']).answer({ locs: ['zJ8'], units: [] });
    expect(czAt(b.engine.env(b.s), 'zJ8', 'ge')).toEqual([]);
    expect(at(b.s, 'r1')).toBe('zK8');
    expect(b.of('sk1.rout.state').some((p) => p['reopened'])).toBe(false);
  });

  it('a hidden vehicle may drop HIP too (A12.3: the equal of concealment) and, armed and unbroken, make the router go on', () => {
    const r = toRtph(bed([{ id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'zJ8', tags: { hip: true, vca: 0, ca: 0 } }])).answer();
    r.rout(['zK6', 'zK7', 'zK8']);
    expect(r.window?.units).toEqual(['pz']);
    r.answer({ locs: [], units: ['pz'] });
    expect([isHid(r.s, 'pz'), r.s.pieces['pz']!.tags['concealed']]).toEqual([false, undefined]);
    expect(r.of('sk1.rout.state').at(-1)!['reopened']).toEqual({ unit: 'r1', loc: 'zK8' });
  });

  it('a router repulsed by a "?" stack ends its RtPh there (A10.533): no window as its rout ends', () => {
    // The real "?" stack in the zK8 woods: the router entering it is repulsed back to zK7, beside the Known 4-6-7.
    const r = toRtph(bed([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK8', tags: { concealed: true } }, { id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zK8' }], { spots: ['zA10'] })).answer();
    r.rout(['zK6', 'zK7', 'zK8'], false);
    expect(r.of('asl.cz.repulsed')).toHaveLength(1);
    expect(r.window).toBeNull();
    // Ended ADJACENT to the Known 4-6-7: its Failure to Rout, here by Surrender (A20.21).
    expect(r.of('asl.surrender.failurePending')).toEqual([{ units: ['r1'] }]);
  });
});

describe('Twins: the Interdict windows as the routing side and a spectator see them, up to the public moment', () => {
  /** A seat's view and stream, decision ids opaque, keys sorted. */
  const canon = (x: unknown) =>
    JSON.stringify(x, (k, v) => ((k === 'id' && typeof v === 'string' && /^d\d+$/.test(v)) || k === 'stack' ? 'd' : k === 'rng' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, (v as Record<string, unknown>)[key]])) : v));
  const view = (engine: Engine, s: GameState, viewer: string | null) => canon({ ...redactState(engine, s, viewer), seq: 0 });
  const stream = (engine: Engine, before: GameState, events: LoggedEvent[], viewer: string | null) =>
    canon(engine.redactTransition(viewer, (x) => redactState(engine, x, viewer), before, events).map((e) => ({ type: e.type, payload: e.payload })));
  /** Both windows answered "no": every step's stream and the view after it, for the Russian seat and a spectator. */
  const play = (pieces: PieceSpec[], spots?: string[], keep?: PieceSpec) => {
    const r = toRtph(bed(pieces, { ...(spots ? { spots } : {}), ...(keep ? { keep } : {}) }));
    expect(r.window?.window).toBe('interdict');
    r.answer().rout(['zK6', 'zK7', 'zK8']);
    expect(r.window).toMatchObject({ window: 'interdict', loc: 'zK8' });
    r.answer();
    return ['ru', null].map((v) => r.steps.map((st, i) => [stream(r.engine, st.before, st.events, v), view(r.engine, r.steps[i + 1]?.before ?? r.s, v)].join('\n')));
  };

  it('a hidden squad beside the rout or none at all: the same windows, streams and views', () => {
    expect(play([hid('h1')])).toEqual(play([]));
  });

  it('a lone hidden squad, the only German holding Control anywhere, or none at all: no Control record shows in either view (A26.15)', () => {
    // The other German is broken, so he holds no Control (A26.1): Control is the hidden squad's alone, or nobody's.
    const broken = { ...KEEP, tags: { broken: true } };
    expect(play([hid('h1')], undefined, broken)).toEqual(play([], undefined, broken));
  });

  it('a real "?" stack or a Dummy stack in the LOS: the same windows, streams and views', () => {
    const real = [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zJ8', tags: { concealed: true } }, { id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
    const dummy = [{ id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }, { id: 'q2', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
    expect(play(real, ['zA10'])).toEqual(play(dummy, ['zA10']));
  });
});

describe('Twins: the Voluntary Break step beside a hidden unit or none (A10.41, A12.32)', () => {
  // A Good Order Russian 4-4-7 in zK9 is ADJACENT to zJ8, where the card lets the Germans hide a unit, and in no Known
  // German's LOS and Normal Range. A hidden German there affects the Russian RtPh only once its owner sacrifices its hidden
  // status (A12.32): until then the Russian is offered no Voluntary Break on its account, so nothing tells him it is there.
  const canon = (x: unknown) =>
    JSON.stringify(x, (k, v) => ((k === 'id' && typeof v === 'string' && /^d\d+$/.test(v)) || k === 'stack' ? 'd' : k === 'rng' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, (v as Record<string, unknown>)[key]])) : v));
  const view = (engine: Engine, s: GameState, viewer: string | null) => canon({ ...redactState(engine, s, viewer), seq: 0 });
  const stream = (engine: Engine, before: GameState, events: LoggedEvent[], viewer: string | null) =>
    canon(engine.redactTransition(viewer, (x) => redactState(engine, x, viewer), before, events).map((e) => ({ type: e.type, payload: e.payload })));
  const legal = (engine: Engine, s: GameState) => canon(engine.currentDecision(s)?.owner === 'ru' ? engine.legalActions(s, 'ru').map(({ decisionId: _d, ...a }) => a) : []);
  const play = (pieces: PieceSpec[]) => {
    const r = toRtph(bed([{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'zK9' }, ...pieces]));
    expect(r.decision?.kind).not.toBe('volBreak');
    expect(r.engine.legalActions(r.s, 'ru').some((a) => a.type === 'rout.volBreak')).toBe(false);
    r.answer().rout(['zK6', 'zK7', 'zK8']);
    r.answer();
    return r.steps.map((st, i) => [stream(r.engine, st.before, st.events, 'ru'), view(r.engine, r.steps[i + 1]?.before ?? r.s, 'ru'), legal(r.engine, r.steps[i + 1]?.before ?? r.s)].join('\n'));
  };

  it('the Russian seat: the same views, streams and legal lists through his rout step; the hidden squad stays hidden', () => {
    expect(play([hid('h1')])).toEqual(play([]));
  });
});

describe('Twins: the Voluntary Break step beside a real "?" stack or a Dummy stack (A10.41, A12.1)', () => {
  // A Good Order Russian 4-4-7 in zK9 is ADJACENT to a German "?" stack in zJ8, and in no Known German's LOS and Normal
  // Range. A10.41's ADJACENT clause ("ADJACENT to any unbroken enemy ground unit") asks for no Known unit, so a real "?" stack
  // permits a Voluntary Break; a Dummy stack is no unit. Whether the step is offered must not tell the Russian which it is
  // (A12.1 footnote 18): the step opens beside either, and the declaration is where the truth comes out.
  const canon = (x: unknown) =>
    JSON.stringify(x, (k, v) => ((k === 'id' && typeof v === 'string' && /^d\d+$/.test(v)) || k === 'stack' ? 'd' : k === 'rng' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, (v as Record<string, unknown>)[key]])) : v));
  const view = (engine: Engine, s: GameState, viewer: string | null) => canon({ ...redactState(engine, s, viewer), seq: 0 });
  const stream = (engine: Engine, before: GameState, events: LoggedEvent[], viewer: string | null) =>
    canon(engine.redactTransition(viewer, (x) => redactState(engine, x, viewer), before, events).map((e) => ({ type: e.type, payload: e.payload })));
  const legal = (engine: Engine, s: GameState) => canon(engine.currentDecision(s)?.owner === 'ru' ? engine.legalActions(s, 'ru').map(({ decisionId: _d, ...a }) => a) : []);
  const REAL: PieceSpec[] = [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zJ8', tags: { concealed: true } }, { id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
  const DUMMY: PieceSpec[] = [{ id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }, { id: 'q2', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
  /** To the Russian Voluntary Break step: every German window answered "no"; the Russian seat's streams, views and legal lists. */
  const toStep = (pieces: PieceSpec[]) => {
    const r = toRtph(bed([{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'zK9' }, ...pieces], { spots: ['zA10'] }));
    for (let i = 0; i < 6 && r.window; i++) r.answer();
    const seen = r.steps.map((st, i) => [stream(r.engine, st.before, st.events, 'ru'), view(r.engine, r.steps[i + 1]?.before ?? r.s, 'ru'), legal(r.engine, r.steps[i + 1]?.before ?? r.s)].join('\n'));
    return { r, seen };
  };

  it('the Russian seat: the same views, streams and legal lists until the declaration; the step is open beside either', () => {
    const a = toStep(REAL);
    const b = toStep(DUMMY);
    expect(a.seen).toEqual(b.seen);
    expect(a.r.decision?.kind).toBe('volBreak');
    expect(b.r.decision?.kind).toBe('volBreak');
    expect(a.r.engine.legalActions(a.r.s, 'ru')).toContainEqual(expect.objectContaining({ type: 'rout.volBreak', unit: 'r2' }));
    expect(legal(a.r.engine, a.r.s)).toBe(legal(b.r.engine, b.r.s));
  });

  it('in the Russian seat\'s own view (the German stack shown as one stand-in) the break is offered and passes the check, beside either', () => {
    const seat = (pieces: PieceSpec[]) => {
      const { r } = toStep(pieces);
      const v = redactState(r.engine, r.s, 'ru');
      expect(Object.values(v.pieces).filter((p) => p.side === 'ge' && p.loc.kind === 'hex' && (p.loc as { hex: string }).hex === 'zJ8').map((p) => p.defId)).toEqual(['?']);
      const d = r.engine.currentDecision(v)!;
      const offered = r.engine.legalActions(v, 'ru').filter((a) => a.type === 'rout.volBreak').map(({ decisionId: _d, ...a }) => a);
      return { offered, why: r.engine.validate(v, { type: 'rout.volBreak', unit: 'r2', side: 'ru', decisionId: d.id } as Action), truth: r.engine.validate(r.s, { type: 'rout.volBreak', unit: 'r2', side: 'ru', decisionId: r.decision!.id } as Action) };
    };
    const a = seat(REAL);
    const b = seat(DUMMY);
    expect(a.offered).toEqual([{ type: 'rout.volBreak', unit: 'r2', side: 'ru' }]);
    expect(a.why).toBeNull();
    expect(a.truth).toBeNull();
    expect(b).toEqual(a);
  });

  it('declared: beside the real "?" the squad breaks; beside the Dummy stack the break is refused, the Dummies removed', () => {
    // Broken, the squad is a router in the LOS of the real "?": its owner's Interdict window opens (answered "no").
    const declare = (r: Run) => {
      r.go({ type: 'rout.volBreak', unit: 'r2' });
      while (r.window) r.answer();
      return r;
    };
    const a = declare(toStep(REAL).r);
    expect(a.s.pieces['r2']!.tags['broken']).toBe(true);
    expect(a.of('asl.volBreak')).toEqual([expect.objectContaining({ unit: 'r2', clause: 'adjacent' })]);
    const b = declare(toStep(DUMMY).r);
    expect(b.s.pieces['r2']!.tags['broken']).toBeUndefined();
    expect(b.of('asl.volBreak')).toEqual([]);
    expect(b.of('asl.volBreak.refused')).toEqual([expect.objectContaining({ unit: 'r2', locs: ['zJ8'] })]);
    expect(b.of('asl.cz.dummyRemoved')).toEqual([expect.objectContaining({ loc: 'zJ8', side: 'ge', reason: 'volBreak' })]);
    expect(czAt(b.engine.env(b.s), 'zJ8', 'ge')).toEqual([]);
    // Nothing else permits it now: the step is over and the RtPh goes on.
    expect(b.decision?.kind).not.toBe('volBreak');
  });
});

describe('Across turns: a router made to rout on, then the next Player Turn', () => {
  function until(engine: Engine, s0: GameState, phase: string, attacker: string): GameState {
    let s = s0;
    for (let i = 0; i < 400; i++) {
      if (s.phase === phase && s.attacker === attacker) return s;
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const pick = ['defPass', 'move.end', 'rout.volBreakDone', 'endPhase'].map((t) => legal.find((a) => a.type === t)).find(Boolean) ?? legal.find((a) => a.type === 'cc.declare' && (a['attacks'] as unknown[]).length === 0) ?? legal[0]!;
      s = engine.submit(s, pick).state;
    }
    throw new Error(`never reached ${phase}`);
  }

  it('the rout state and windows are gone; the squad made Known moves and fires in the German Player Turn', () => {
    const r = toRtph(bed([hid('h1')])).answer();
    r.rout(['zK6', 'zK7', 'zK8']).answer({ locs: [], units: ['h1'] }).rout(['zL8']);
    if (r.window) r.answer();
    let s = until(r.engine, r.s, 'RPh', 'ge');
    expect(s.ext['sk1.rout']).toBeUndefined();
    expect(r.engine.currentDecision(s)?.kind).not.toBe(CZ_WINDOW);
    expect(s.pieces['h1']!.tags).toEqual({});
    s = until(r.engine, s, 'MPh', 'ge');
    const mover = new Run(r.engine, s).go({ type: 'move.start', units: ['h1'] }).go({ type: 'move.step', to: 'zJ9' });
    expect(at(mover.s, 'h1')).toBe('zJ9');
    s = until(r.engine, mover.s, 'AFPh', 'ge');
    const fired = new Run(r.engine, s).go({ type: 'fire', decl: { units: ['h1'], sw: [], target: 'zL8' } });
    expect(fired.of('sk1.fire.attack')).toHaveLength(1);
  });
});
