import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, hwChoice, piecesModule, turnModule, type CounterDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { makeEngine, type PieceSpec } from '../fixtures';
import { canon, seatStream, seatView } from './helpers';

/*
 * Non-interference twins for the Commissar (ASLRB A25.22, A25.221; A12.1 footnote 18): a Commissar under a "?" and the
 * leaders the Russian makes Commissars at setup are the Russian's own until the rules show the counters. For the German seat
 * and a spectator the snapshots, the events of each step, the legal list and every probe's refusal must be the same in both
 * twins until then.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules];
const VIEWERS = ['ge', null] as const;
const leader = (id: string, morale: number, leadership: number, extra: Record<string, unknown> = {}) =>
  ({ id, nationality: 'ru', kind: 'leader', morale, brokenMorale: morale, leadership, selfRally: true, ...extra }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  [CZ_DEF_ID]: CZ_DEF,
  'ru.L100c': leader('ru.L100c', 10, 0, { commissar: true }),
  'ru.L90c': leader('ru.L90c', 9, 0, { commissar: true }),
  'ru.L81': leader('ru.L81', 8, -1, { elrReplacement: 'ru.L80' }),
  'ru.L80': leader('ru.L80', 8, 0),
};
const SIDES = { firstSide: 'ge', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
const legalOf = (engine: Engine, s: GameState, side: string) => (engine.currentDecision(s)?.owner === side ? JSON.stringify(engine.legalActions(s, side).map(({ decisionId: _d, ...a }) => a)) : '[]');
const step = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.submit(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
const probe = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
/** The viewer's events of a transition, one canonical string each. */
const eventsFor = (engine: Engine, before: GameState, events: LoggedEvent[], viewer: string | null): string[] =>
  (JSON.parse(seatStream(engine, before, events, viewer)) as unknown[]).map((e) => canon(e));

describe('5.3 #1: a concealed stack with or without a Commissar, attacked by the German (A25.221, A12.1)', () => {
  /** The Russian "?" stack in zK5 (woods): a squad and a leader, the leader a 9-0 Commissar or a 9-1. */
  const bed = (leaderDef: string) =>
    makeEngine({
      board: 'z',
      scenario: SIDES,
      modules: ASL,
      startPhase: 'PFPh',
      counters: COUNTERS,
      terrain: { zK5: { terrain: 'woods' } },
      pieces: [
        { id: 'a', def: CZ_DEF_ID, side: 'ru', hex: 'zK5' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } },
        { id: 'l1', def: leaderDef, side: 'ru', hex: 'zK5', tags: { concealed: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK3' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'zL3' },
      ],
      // The attack's DR 2, then the checks.
      dice: [1, 1, 4, 4, 4, 4, 4, 4],
      seed: 'twins',
    });

  it('the same view, legal list and refusals before the shot; the same events until the first check reveals a unit', () => {
    const A = bed('ru.L90c');
    const B = bed('ru.L91');
    for (const v of VIEWERS) expect(seatView(A.engine, A.state, v), `view of ${String(v)}`).toBe(seatView(B.engine, B.state, v));
    expect(legalOf(A.engine, A.state, 'ge')).toBe(legalOf(B.engine, B.state, 'ge'));
    const shot = { type: 'fire', decl: { units: ['g1', 'g2'], sw: [], target: 'zK5' } };
    expect(probe(A.engine, A.state, shot)).toBe(probe(B.engine, B.state, shot));
    const ta = step(A.engine, A.state, shot);
    const tb = step(B.engine, B.state, shot);
    // The shot reached the stack and made it check (else the twin proves nothing).
    expect(ta.events.some((e) => e.type === 'sk1.check')).toBe(true);
    for (const v of VIEWERS) {
      const ea = eventsFor(A.engine, A.state, ta.events, v);
      const eb = eventsFor(B.engine, B.state, tb.events, v);
      const firstCheck = ea.findIndex((e) => e.includes('"sk1.check"') || e.includes('"view.patch"'));
      expect(firstCheck, `a check reaches ${String(v)}`).toBeGreaterThan(0);
      expect(ea.slice(0, firstCheck), `events for ${String(v)} before the first check`).toEqual(eb.slice(0, firstCheck));
    }
  });
});

describe('5.3 #7: the Russian setup with or without a Commissar exchange, seen from the German seat (A25.22, A12.12)', () => {
  const AREA = ['zK5', 'zK6', 'zL5'];
  /** A 1942 scenario: the Russians set up first, concealed, in woods; an 8-0, an 8-1 and two 9-1s among them. */
  const bed = () =>
    makeEngine({
      board: 'z',
      scenario: {
        ...SIDES,
        date: 'August 1942',
        month: 8,
        forces: [
          {
            id: 'ru',
            side: 'ru',
            concealment: 6,
            units: [
              { def: 'ru.447', count: 2 },
              { def: 'ru.L80', count: 1 },
              { def: 'ru.L81', count: 1 },
              { def: 'ru.L91', count: 2 },
            ],
            setup: { kind: 'area', description: 'test', hexes: AREA },
          },
        ],
      } as never,
      modules: ASL,
      startPhase: 'setup',
      counters: COUNTERS,
      terrain: Object.fromEntries(AREA.map((h) => [h, { terrain: 'woods' }])),
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zA1' }],
      seed: 'twins',
    });

  it('the exchange is the Russian\'s choice in his setup, and the German sees the same until the counters are shown', () => {
    const A = bed();
    const B = bed();
    const d = A.engine.currentDecision(A.state)!;
    expect(d.owner).toBe('ru');
    // The base placement, every Russian unit concealed (A12.12), with and without both exchanges.
    const base = A.engine.legalActions(A.state, 'ru').find((a) => a.type === 'setup.place')!;
    const ids = Object.keys(base['placements'] as Record<string, string>).sort();
    const l80 = ids.find((id) => A.state.pieces[id]!.defId === 'ru.L80')!;
    const l81 = ids.find((id) => A.state.pieces[id]!.defId === 'ru.L81')!;
    const placements = Object.fromEntries(ids.map((id) => [id, 'zK5']));
    const plain = { type: 'setup.place', placements, concealed: ids };
    const exchanged = { ...plain, commissars: [l80, l81] };
    expect(probe(A.engine, A.state, exchanged)).toBeNull();
    // The choice is in the Russian's action alone: nothing before it shows the German anything.
    for (const v of VIEWERS) expect(seatView(A.engine, A.state, v)).toBe(seatView(B.engine, B.state, v));
    const ta = step(A.engine, A.state, exchanged);
    const tb = step(B.engine, B.state, plain);
    expect(ta.state.pieces[l80]!.defId).toBe('ru.L90c');
    expect(ta.state.pieces[l81]!.defId).toBe('ru.L100c');
    expect(tb.state.pieces[l80]!.defId).toBe('ru.L80');
    for (const v of VIEWERS) {
      expect(seatStream(A.engine, A.state, ta.events, v), `events for ${String(v)}`).toBe(seatStream(B.engine, B.state, tb.events, v));
      expect(seatView(A.engine, ta.state, v), `view of ${String(v)} after the setup`).toBe(seatView(B.engine, tb.state, v));
    }
    expect(legalOf(A.engine, ta.state, 'ge')).toBe(legalOf(B.engine, tb.state, 'ge'));
    // The Russian sees his own.
    expect(seatView(A.engine, ta.state, 'ru')).toContain('ru.L90c');
  });
});

/*
 * Non-interference twins for the Human Wave (ASLRB A25.23, A25.233; A12.1, A12.3): the German's "?" stacks (real or Dummy)
 * and hidden units are his own. For the Russian seat and a spectator the snapshots, the declarations and options offered,
 * every probe's refusal and the events of each step must be the same in both twins until a public event (a Detection, a
 * Dummy removed, a hidden unit revealed). The chain: two 4-4-7 in each of uE3, uE4, uE5 and an 8-1 in uE4; a German 4-6-7
 * in uI4.
 */
const HW_CHAIN: PieceSpec[] = [
  { id: 'l', def: 'ru.L81', side: 'ru', hex: 'uE4' },
  { id: 'a1', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'a2', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'b2', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'c1', def: 'ru.447', side: 'ru', hex: 'uE5' },
  { id: 'c2', def: 'ru.447', side: 'ru', hex: 'uE5' },
];
const HW_UNITS = HW_CHAIN.map((p) => p.id).sort();
const RU_FIRST = { ...SIDES, firstSide: 'ru' };
const HW_VIEWERS = ['ru', null] as const;
const gcz = (id: string, hex: string): PieceSpec => ({ id, def: CZ_DEF_ID, side: 'ge', hex });
const gReal = (id: string, hex: string): PieceSpec => ({ id, def: 'ge.467', side: 'ge', hex, tags: { concealed: true } });
/** A German "?" stack two counters high: a Dummy, or a "?" over a concealed 4-6-7. */
const qStack = (hex: string, real: boolean): PieceSpec[] => [gcz('q1', hex), real ? gReal('q2', hex) : gcz('q2', hex)];
const hwBed = (extra: PieceSpec[], target = true) =>
  makeEngine({ board: 'u', scenario: RU_FIRST, modules: ASL, startPhase: 'MPh', counters: COUNTERS, seed: 'hw-twins', pieces: [...HW_CHAIN, ...(target ? [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uI4' }] : []), ...extra] });
const HW_PUBLIC = new Set(['sk4.concealment.lost', 'asl.cz.dummyRemoved', 'asl.cz.shown', 'sk4.concealment.bounce', 'sk2.hip.unitRevealed', 'asl.cz.detected', 'dice.rolled']);
type Bed = ReturnType<typeof hwBed>;
/**
 * A public event: one of those above, a counter put on the map for the viewer (a hidden unit revealed), or the mandatory
 * TPBF of a concealed unit in the Location entered (A8.312 has no exception for it: its shot shows it).
 */
const isPublic = (e: string) =>
  [...HW_PUBLIC].some((t) => e.includes(`"type":"${t}"`)) || (e.includes('"type":"view.patch"') && (e.includes('"pieces":{"set"') || e.includes('"kind":"mandatoryTpbf"'))) || e.includes('"kind":"mandatoryTpbf"');

/** Each side's view and the Russian's legal list are the same in both twins. */
function sameSeat(A: Bed, sa: GameState, B: Bed, sb: GameState, at: string) {
  for (const v of HW_VIEWERS) {
    expect(seatView(A.engine, sa, v), `${at}: view of ${String(v)}`).toBe(seatView(B.engine, sb, v));
  }
  expect(legalOf(A.engine, sa, 'ru'), `${at}: the Russian's legal list`).toBe(legalOf(B.engine, sb, 'ru'));
}
/**
 * Plays the same Russian actions in both twins (the German passing each window: his passes are steps too), comparing each
 * step's events for both viewers up to the first public event, and the decision each seat is asked between steps; returns
 * the step index and event type of that event, if any. Past the script, the first HW action offered is played.
 */
function playTwins(A: Bed, B: Bed, script: Record<string, unknown>[], more = 0): { at: number; type: string } | null {
  let sa = A.state;
  let sb = B.state;
  let k = 0;
  for (let i = 0; i < 200 && k < script.length + more; i++) {
    const da = A.engine.currentDecision(sa)!;
    const db = B.engine.currentDecision(sb)!;
    expect(`${da.owner} ${da.kind}`, `decision before step ${i}`).toBe(`${db.owner} ${db.kind}`);
    let a: Record<string, unknown>;
    if (da.owner === 'ge') a = { type: 'defPass' };
    else {
      const next = A.engine.legalActions(sa, 'ru', ['hw.step'])[0];
      a = script[k] ?? (next ? { type: next.type, unit: next['unit'], to: next['to'], kind: next['kind'] } : { type: 'endPhase' });
      k++;
    }
    expect(probe(A.engine, sa, a), `step ${i}: refusal`).toBe(probe(B.engine, sb, a));
    const ta = step(A.engine, sa, a);
    const tb = step(B.engine, sb, a);
    for (const v of HW_VIEWERS) {
      const ea = eventsFor(A.engine, sa, ta.events, v);
      const eb = eventsFor(B.engine, sb, tb.events, v);
      const pub = (es: string[]) => es.findIndex(isPublic);
      const cut = Math.min(...[pub(ea), pub(eb)].map((n) => (n < 0 ? Infinity : n)));
      expect(Number.isFinite(cut) ? ea.slice(0, cut) : ea, `step ${i} (${String(a['type'])}) for ${String(v)}`).toEqual(Number.isFinite(cut) ? eb.slice(0, cut) : eb);
      if (Number.isFinite(cut)) return { at: k, type: JSON.parse(pub(ea) === cut ? ea[cut]! : eb[cut]!).type as string };
    }
    sa = ta.state;
    sb = tb.state;
    sameSeat(A, sa, B, sb, `after step ${i}`);
  }
  return null;
}
const declareHw = (target = 'uI4', grain = 'a10') => ({ type: 'hw.declare', leader: 'l', units: HW_UNITS, target, grain });
const hwStep = (unit: string, to: string) => ({ type: 'hw.step', unit, to, kind: 'forward' });
const IMPULSE_1 = [hwStep('a1', 'uF2'), hwStep('a2', 'uF2'), hwStep('b1', 'uF3'), hwStep('b2', 'uF3'), hwStep('c1', 'uF4'), hwStep('c2', 'uF4'), hwStep('l', 'uF3')];

describe('5.3 #2: a "?" ADJACENT to the chain, real or Dummy (A25.23)', () => {
  it('the same refusal, with the same reason, both ways; the same legal list', () => {
    const A = hwBed(qStack('uD5', true));
    const B = hwBed(qStack('uD5', false));
    sameSeat(A, A.state, B, B.state, 'start');
    const why = probe(A.engine, A.state, declareHw());
    expect(why).toMatch(/ADJACENT/);
    expect(probe(B.engine, B.state, declareHw())).toBe(why);
  });
});

describe('5.3 #3: the target a "?" stack, real or Dummy (A25.23)', () => {
  it('the same declarations, grains and options, and the same steps until a public event', () => {
    const A = hwBed([...qStack('uI4', true), { id: 'g', def: 'ge.467', side: 'ge', hex: 'uI9' }], false);
    const B = hwBed([...qStack('uI4', false), { id: 'g', def: 'ge.467', side: 'ge', hex: 'uI9' }], false);
    sameSeat(A, A.state, B, B.state, 'start');
    expect(A.engine.legalActions(A.state, 'ru', ['hw.declare']).length).toBeGreaterThan(0);
    const t = playTwins(A, B, [declareHw(), ...IMPULSE_1]);
    expect(t).toBeNull();
  });
});

describe('5.3 #4: a Forward Location holding a "?" stack, real or Dummy, or nothing (A25.233)', () => {
  it('the same options for the Russian, never forced (a "?" is not Known); entered, the stack is not detected (A12.15 EXC) and the first divergence is public', () => {
    const A = hwBed(qStack('uG3', true));
    const B = hwBed(qStack('uG3', false));
    const C = hwBed([]);
    expect(playTwins(A, B, [declareHw(), ...IMPULSE_1])).toBeNull();
    // Played to the second Impulse in each, the options are the same as with nothing there.
    let s = { A: A.state, B: B.state, C: C.state };
    for (const [k, bed] of [['A', A], ['B', B], ['C', C]] as const) {
      let x = bed.state;
      for (const a of [declareHw(), ...IMPULSE_1]) {
        for (let i = 0; i < 20 && bed.engine.currentDecision(x)?.owner === 'ge'; i++) x = step(bed.engine, x, { type: 'defPass' }).state;
        x = step(bed.engine, x, a).state;
      }
      for (let i = 0; i < 20 && bed.engine.currentDecision(x)?.owner === 'ge'; i++) x = step(bed.engine, x, { type: 'defPass' }).state;
      s = { ...s, [k]: x };
    }
    for (const u of ['a1', 'b1', 'c1']) {
      const oa = hwChoice(A.engine.env(s.A), u);
      expect(oa.forced, u).toBe(false);
      expect(JSON.stringify(oa), u).toBe(JSON.stringify(hwChoice(B.engine.env(s.B), u)));
      expect(JSON.stringify(oa.options), u).toBe(JSON.stringify(hwChoice(C.engine.env(s.C), u).options));
    }
    expect(hwChoice(A.engine.env(s.A), 'b1').options.map((o) => o.to)).toContain('uG3');
    // Into the "?", and the rest of the Impulse: the "?" stays (a HW Unit enters without Detection, A12.15 EXC); the first
    // divergence is public (a real unit's mandatory TPBF at the Impulse's end, A8.312), no earlier than that entry.
    const t = playTwins(A, B, [declareHw(), ...IMPULSE_1, hwStep('b1', 'uG3')], 12);
    expect(t).not.toBeNull();
    expect(t!.at).toBeGreaterThanOrEqual(IMPULSE_1.length + 1);
  });
});

describe('5.3 #5: a hidden unit in a Location a HW Unit enters, or none (A12.3, D14.32)', () => {
  it('identical until the Impulse\'s end, where the reveal is public', () => {
    const A = hwBed([{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uG3', tags: { hip: true } }]);
    const B = hwBed([]);
    sameSeat(A, A.state, B, B.state, 'start');
    const script = [declareHw(), ...IMPULSE_1, hwStep('b1', 'uG3')];
    // The entry itself shows nothing; the reveal comes as the Impulse ends, after every HW Unit has acted.
    const t = playTwins(A, B, script, 12);
    expect(t).not.toBeNull();
    expect(t!.at).toBeGreaterThan(IMPULSE_1.length + 2);
  });
});

describe('5.3 #6: a hidden unit ADJACENT to the chain, or none (A25.23, A12.3)', () => {
  it('the same declaration offered and accepted', () => {
    const A = hwBed([{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uD5', tags: { hip: true } }]);
    const B = hwBed([]);
    sameSeat(A, A.state, B, B.state, 'start');
    expect(probe(A.engine, A.state, declareHw())).toBeNull();
    expect(probe(B.engine, B.state, declareHw())).toBeNull();
    expect(playTwins(A, B, [declareHw()])).toBeNull();
  });
});
