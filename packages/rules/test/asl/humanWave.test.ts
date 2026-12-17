import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameState, RuleModule } from '@asl/engine';
import {
  CZ_DEF,
  CZ_DEF_ID,
  aslConcealmentModules,
  aslCoreModules,
  fortCounters,
  humanWaveState,
  hwCandidates,
  hwChoice,
  hwDeclareIllegal,
  hwForwardSide,
  hwGrainRange,
  hwGrains,
  hwStepIllegal,
  moveState,
  piecesModule,
  turnModule,
  type FortPlacement,
  type HexTerrainSpec,
} from '../../src';
import { hobExempt } from '../../src/asl/heatOfBattle';
import { isLax } from '../../src/asl/stealth';
import { P as MP, type CheckUnitFn, type UnitFn } from '../../src/sk1/morale';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, RU_VS_GE, type PieceSpec } from '../fixtures';

/*
 * The Russian Human Wave (ASLRB A25.23–A25.234, D14.3–D14.32; the A25.23 EX). Board u, all Open Ground unless a test lays
 * out terrain. The chain: two 4-4-7 in each of uE3, uE4, uE5 and an 8-1 in uE4; a German 4-6-7 in uI4 is the target. From
 * E3–E5 the alternate Hex Grains through I4 along the NE/SE hexspine (`a10`, `a11`) are at range 0: forward hexes are the
 * NE and SE ones, side hexes the N and S ones.
 */

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules];
type Ev = { type: string; payload: unknown }[];

const testModule: RuleModule = {
  id: 'test.hw',
  install(r) {
    r.action<Action & { unit: string; kind: 'PTC' | 'pin' }>({
      type: 'test.check',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx: Ctx, a) {
        if (a.kind === 'pin') ctx.proc<UnitFn>(MP.pin)(ctx, a.unit, 'test');
        else ctx.proc<CheckUnitFn>(MP.checkUnit)(ctx, a.unit, { kind: 'PTC', mod: 0, reason: 'test' });
      },
    });
    r.action<Action & { fortSide: string; counters: FortPlacement[] }>({
      type: 'test.fortPlace',
      decisionKinds: ['phase'],
      resolve(ctx, a) {
        const n = fortCounters(ctx).length;
        ctx.emit('asl.fort.placed', { side: a.fortSide, counters: a.counters.map((c, i) => ({ ...c, id: `${a.fortSide}.fort${n + i + 1}`, side: a.fortSide })) });
      },
    });
  },
};

const CHAIN: PieceSpec[] = [
  { id: 'l', def: 'ru.L81', side: 'ru', hex: 'uE4' },
  { id: 'a1', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'a2', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'b2', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'c1', def: 'ru.447', side: 'ru', hex: 'uE5' },
  { id: 'c2', def: 'ru.447', side: 'ru', hex: 'uE5' },
];
const UNITS = CHAIN.map((p) => p.id).sort();
const GE: PieceSpec = { id: 'g', def: 'ge.467', side: 'ge', hex: 'uI4' };

function game(opts: { pieces?: PieceSpec[]; terrain?: Record<string, HexTerrainSpec>; dice?: number[]; chain?: PieceSpec[] } = {}) {
  return makeEngine({ board: 'u', counters: { [CZ_DEF_ID]: CZ_DEF }, scenario: { ...RU_VS_GE, turns: 3 }, modules: ASL, extra: [testModule], startPhase: 'MPh', terrain: opts.terrain, dice: opts.dice ?? [], seed: 'hw', pieces: [...(opts.chain ?? CHAIN), ...(opts.pieces ?? [GE])] });
}
const declare = (engine: Engine, s: GameState, grain = 'a10', target = 'uI4', units = UNITS) => act(engine, s, { type: 'hw.declare', leader: 'l', units, target, grain });
const refusal = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as Action);
};
const hexOf = (s: GameState, id: string) => (s.pieces[id]!.loc as { hex?: string }).hex;
/** The German passes every First Fire window; a mandatory TPBF he fires. */
function passWindows(engine: Engine, s0: GameState): { s: GameState; events: Ev } {
  let s = s0;
  const events: Ev = [];
  for (let i = 0; i < 40; i++) {
    const d = engine.currentDecision(s);
    if (!d || d.owner !== 'ge') break;
    const a = d.kind === 'mandatoryTpbf' ? engine.legalActions(s, 'ge').find((x) => x.type === 'tpbf.fire')! : { type: 'defPass' };
    const t = act(engine, s, a);
    events.push(...t.events);
    s = t.state;
  }
  return { s, events };
}
/** Every pending HW Unit takes its first option; then the German's windows. */
function impulse(engine: Engine, s0: GameState, pick: Record<string, string> = {}): { s: GameState; events: Ev } {
  let s = s0;
  const events: Ev = [];
  const start = humanWaveState(engine.env(s))!.impulse;
  for (let i = 0; i < 20; i++) {
    const st = humanWaveState(engine.env(s));
    if (!st || st.impulse !== start || st.dff || engine.currentDecision(s)?.owner !== 'ru') break;
    const steps = engine.legalActions(s, 'ru', ['hw.step']);
    if (!steps.length) break;
    const a = steps.find((x) => pick[x['unit'] as string] === x['to']) ?? steps.find((x) => !pick[x['unit'] as string]) ?? steps[0]!;
    const t = act(engine, s, a);
    events.push(...t.events);
    s = t.state;
  }
  const w = passWindows(engine, s);
  return { s: w.s, events: [...events, ...w.events] };
}

describe('Declaring a Human Wave (A25.23, A25.231)', () => {
  it('offers the Russian ATTACKER the chain toward each enemy in sight with each grain of least range, in legal() and as a real action', () => {
    const { engine, state } = game();
    const env = engine.env(state);
    expect(hwGrains(env, UNITS, 'uI4')).toEqual(['a10', 'a11']);
    expect(hwCandidates(env, 'ru')).toEqual([
      { leader: 'l', units: UNITS, target: 'uI4', grain: 'a10' },
      { leader: 'l', units: UNITS, target: 'uI4', grain: 'a11' },
    ]);
    const legal = engine.legalActions(state, 'ru', ['hw.declare']);
    expect(legal).toHaveLength(2);
    expect(hwDeclareIllegal(env, 'ru', { leader: 'l', units: UNITS, target: 'uI4', grain: 'a10' })).toBeNull();
    // A grain that is not of least range, or a direction away from the target, is refused with its reason.
    expect(refusal(engine, state, { type: 'hw.declare', leader: 'l', units: UNITS, target: 'uI4', grain: 'g1' })).toMatch(/A25\.231/);
    expect(refusal(engine, state, { type: 'hw.declare', leader: 'l', units: UNITS, target: 'uI4', grain: 'a40' })).toMatch(/A25\.231/);
  });

  it('a target straight down the column gives the one Hex Grain through it (A25.231)', () => {
    const { engine, state } = game({ pieces: [{ ...GE, hex: 'uE9' }] });
    expect(hwGrains(engine.env(state), UNITS, 'uE9')).toEqual(['g3']);
    // Forward hexes of a Hex Grain: the hex in the HW Direction and the two beside it; no side hexes (A25.2311).
    expect(hwForwardSide(engine.env(state), 'g3', 'uE5')).toEqual({ forward: expect.arrayContaining(['uE6']), side: [] });
    expect(hwForwardSide(engine.env(state), 'g3', 'uE5').forward).toHaveLength(3);
  });

  it('refuses a chain that breaks the rule, each with its reason', () => {
    const { engine, state } = game();
    const env = engine.env(state);
    const why = (units: string[], leader = 'l', target = 'uI4') => hwDeclareIllegal(env, 'ru', { leader, units, target, grain: '' });
    // Three hexes, two MMC a hex on average, one MMC in each hex (A25.23).
    expect(why(['l', 'a1', 'a2', 'b1', 'b2'])).toMatch(/three or more hexes; this one is 2/);
    expect(why(['l', 'a1', 'b1', 'b2', 'c1'])).toMatch(/4 MMC in 3 hexes: an average of at least two/);
    expect(why(['a1', 'a2', 'b1', 'b2', 'c1', 'c2'], 'a1')).toMatch(/A leader of the chain/);
    // The target: a Location with an enemy unit, within eight hexes.
    expect(why(UNITS, 'l', 'uJ4')).toMatch(/holding an enemy unit/);
    // Only the ATTACKER, in his MPh; only Russians.
    expect(hwDeclareIllegal(env, 'ge', { leader: 'l', units: UNITS, target: 'uI4', grain: '' })).toMatch(/ATTACKER/);
  });

  it('a pinned unit, one that has moved or one beside an enemy unit may not take part (A25.23)', () => {
    const near = game({ pieces: [GE, { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uD5' }] });
    expect(hwDeclareIllegal(near.engine.env(near.state), 'ru', { leader: 'l', units: UNITS, target: 'uI4', grain: '' })).toMatch(/ADJACENT to c\d/);
    const pinned = game({ chain: CHAIN.map((p) => (p.id === 'c2' ? { ...p, tags: { pinned: true } } : p)) });
    expect(hwDeclareIllegal(pinned.engine.env(pinned.state), 'ru', { leader: 'l', units: UNITS, target: 'uI4', grain: '' })).toMatch(/c2 is not free to move/);
    const moved = game({ chain: CHAIN.map((p) => (p.id === 'a1' ? { ...p, tags: { moved: true } } : p)) });
    expect(hwDeclareIllegal(moved.engine.env(moved.state), 'ru', { leader: 'l', units: UNITS, target: 'uI4', grain: '' })).toMatch(/a1 has already started its MPh/);
  });

  it('no unit of the chain sees the target: refused (A25.23)', () => {
    const woods = Object.fromEntries(['uG1', 'uG2', 'uG3', 'uG4', 'uG5', 'uG6', 'uG7'].map((h) => [h, { terrain: 'woods' } as HexTerrainSpec]));
    const { engine, state } = game({ terrain: woods });
    expect(hwDeclareIllegal(engine.env(state), 'ru', { leader: 'l', units: UNITS, target: 'uI4', grain: '' })).toMatch(/LOS to the target/);
    expect(hwCandidates(engine.env(state), 'ru')).toEqual([]);
  });

  it('the declaration tags the units, drops their concealment and starts Impulse 1; other moves and the end of the MPh wait (A25.23, A25.232)', () => {
    const { engine, state } = game({ chain: CHAIN.map((p) => (p.hex === 'uE5' ? { ...p, tags: { concealed: true } } : p)).concat([{ id: 'cz', def: CZ_DEF_ID, side: 'ru', hex: 'uE5' }]) });
    const t = declare(engine, state);
    for (const u of UNITS) expect(t.state.pieces[u]!.tags['humanWave']).toBe('active');
    expect(t.state.pieces['c1']!.tags['concealed']).toBeUndefined();
    const st = humanWaveState(engine.env(t.state))!;
    expect(st).toMatchObject({ impulse: 1, target: 'uI4', grain: 'a10' });
    expect(st.allowance['b1']).toBe(8);
    expect(t.events.map((e) => e.type)).toContain('asl.humanWave.impulse');
    expect(refusal(engine, t.state, { type: 'endPhase' })).toMatch(/Human Wave is under way/);
  });
});

describe('Impulses (A25.232, A25.2311, D14.31)', () => {
  it('each unit has its Forward Locations; each acts once; the Impulse costs the most MF any spent, charged to all (D14.31)', () => {
    const { engine, state } = game({ terrain: { uF3: { terrain: 'woods' } } });
    const s = declare(engine, state).state;
    expect(hwChoice(engine.env(s), 'a1').options.map((o) => o.to).sort()).toEqual(['uF2', 'uF3']);
    expect(hwChoice(engine.env(s), 'c1').options.map((o) => o.to).sort()).toEqual(['uF4', 'uF5']);
    // b1 into the woods (2 MF), the rest into Open Ground (1 MF).
    let x = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uF3', kind: 'forward' }).state;
    expect(refusal(engine, x, { type: 'hw.step', unit: 'b1', to: 'uF4', kind: 'forward' })).toMatch(/acted this Impulse/);
    const r = impulse(engine, x, { a1: 'uF2', a2: 'uF2', b2: 'uF4', l: 'uF4', c1: 'uF4', c2: 'uF5' });
    x = r.s;
    const ended = r.events.find((e) => e.type === 'asl.humanWave.impulseEnded')!.payload as { mf: number };
    expect(ended.mf).toBe(2);
    const st = humanWaveState(engine.env(x))!;
    expect(st.impulse).toBe(2);
    for (const u of UNITS) expect(st.spent[u], u).toBe(2);
  });

  it('the DEFENDER fires only at the Impulse\'s end, at each HW Location in turn (D14.32)', () => {
    const { engine, state } = game();
    let s = declare(engine, state).state;
    // While the HW Units step, no First Fire is offered.
    s = act(engine, s, { type: 'hw.step', unit: 'a1', to: 'uF2', kind: 'forward' }).state;
    expect(engine.currentDecision(s)!.owner).toBe('ru');
    let r = { s, events: [] as Ev };
    for (const [u, to] of [['a2', 'uF2'], ['b1', 'uF3'], ['b2', 'uF3'], ['c1', 'uF4'], ['c2', 'uF4']] as const) r = { s: act(engine, r.s, { type: 'hw.step', unit: u, to, kind: 'forward' }).state, events: [] };
    s = act(engine, r.s, { type: 'hw.step', unit: 'l', to: 'uF3', kind: 'forward' }).state;
    const d = engine.currentDecision(s)!;
    expect(d).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    // One window per Location; the German may take the others first (any order, D14.32).
    const ms = moveState(engine.env(s))!;
    expect(ms.units.length).toBeGreaterThan(0);
    const other = ['uF2', 'uF3', 'uF4'].find((l) => l !== ms.hex)!;
    expect(refusal(engine, s, { type: 'hw.window', loc: other })).toBeNull();
    const w = act(engine, s, { type: 'hw.window', loc: other }).state;
    expect(moveState(engine.env(w))!.hex).toBe(other);
    // The window charges the Location's units the Impulse's MF.
    expect(moveState(engine.env(w))!.mfHere).toBe(1);
  });

  it('a Range counter goes on a unit moving off the grain, keeps it from moving farther, and comes off when it closes (A25.2321)', () => {
    // The target straight down the column: the Hex Grain is column E (g3); E5 → its SE neighbour is one hex off it.
    const { engine, state } = game({ pieces: [{ ...GE, hex: 'uE9' }] });
    let s = declare(engine, state, 'g3', 'uE9').state;
    const off = hwChoice(engine.env(s), 'c1').options.find((o) => o.range)!;
    expect(hwGrainRange(engine.env(s), 'uE9', 'g3', off.to)).toBe(1);
    s = impulse(engine, s, { c1: off.to }).s;
    expect(s.pieces['c1']!.tags['hwRange']).toBe(true);
    const c = hwChoice(engine.env(s), 'c1');
    for (const o of c.options) expect(hwGrainRange(engine.env(s), 'uE9', 'g3', o.to)).toBeLessThanOrEqual(1);
    expect(Object.values(c.refused).join(' ')).toMatch(/Range counter: it may not enter a hex farther from the HW Hex Grain \(ASLRB A25\.2321\)/);
    // On along the grain until a Location closer to it may be entered (not one ADJACENT to a Location it left, A25.2322):
    // the counter comes off then.
    for (let i = 0; i < 4 && s.pieces['c1']!.tags['hwRange']; i++) {
      const opts = hwChoice(engine.env(s), 'c1').options;
      const closer = opts.find((o) => hwGrainRange(engine.env(s), 'uE9', 'g3', o.to) === 0);
      s = impulse(engine, s, { c1: (closer ?? opts[0]!).to }).s;
      if (closer) expect(hexOf(s, 'c1')).toBe(closer.to);
    }
    expect(hwGrainRange(engine.env(s), 'uE9', 'g3', hexOf(s, 'c1')!)).toBe(0);
    expect(s.pieces['c1']!.tags['hwRange']).toBeUndefined();
  });

  it('a unit may not enter a Location ADJACENT to one it left this MPh; with no option it stays, and says why (A25.2322)', () => {
    const { engine, state } = game();
    let s = impulse(engine, declare(engine, state).state, { b1: 'uF3' }).s;
    expect(hexOf(s, 'b1')).toBe('uF3');
    // An enemy unit appearing in F4 (a side hex of F3, beside E4 which b1 left): refused, with the reason.
    const moved = JSON.parse(JSON.stringify(s)) as GameState;
    moved.pieces['g']!.loc = { kind: 'hex', hex: 'uF4' };
    const c = hwChoice(engine.env(moved), 'b1');
    expect(c.options.map((o) => o.to)).not.toContain('uF4');
    expect(c.refused['uF4']).toMatch(/ADJACENT to uE4, which b1 left earlier this MPh \(ASLRB A25\.2322\)/);
    expect(hwStepIllegal(engine.env(moved), { unit: 'b1', to: 'uF4', kind: 'side' })).toMatch(/A25\.2322/);
    void s;
  });

  it('a Forward Location with a Known, armed enemy unit and no friendly unit must be entered; one unit there frees the rest (A25.233)', () => {
    const { engine, state } = game({ pieces: [GE, { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uG3' }] });
    let s = impulse(engine, declare(engine, state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' }).s;
    const c = hwChoice(engine.env(s), 'b1');
    expect(c.forced).toBe(true);
    expect(c.options.every((o) => o.to === 'uG3')).toBe(true);
    expect(c.only).toMatchObject({ to: 'uG3', enemy: true });
    expect(refusal(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG4', kind: 'forward' })).toMatch(/must enter a Location holding a Known enemy unit|A25\.23/);
    const t = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG3', kind: 'forward' });
    expect(t.events.find((e) => e.type === 'asl.humanWave.step')!.payload).toMatchObject({ unit: 'b1', to: 'uG3', forced: true });
    s = t.state;
    // In with the German: the others are freed of it this Impulse.
    expect(hwChoice(engine.env(s), 'b2').forced).toBe(false);
  });

  it('entering the German\'s Location: mandatory TPBF at the Impulse\'s end, then the unit is no longer a HW Unit (A8.312, A25.234)', () => {
    const { engine, state } = game({ pieces: [GE, { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uG3' }] });
    let s = impulse(engine, declare(engine, state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' }).s;
    s = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG3', kind: 'forward' }).state;
    // The rest act, then the German's windows: one of them is the mandatory TPBF at G3.
    let kinds: string[] = [];
    for (let i = 0; i < 20 && engine.currentDecision(s)!.owner === 'ru'; i++) s = act(engine, s, engine.legalActions(s, 'ru', ['hw.step'])[0]!).state;
    for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ge'; i++) {
      const d = engine.currentDecision(s)!;
      kinds.push(d.kind);
      if (d.kind === 'mandatoryTpbf') {
        expect(moveState(engine.env(s))!.hex).toBe('uG3');
        s = act(engine, s, engine.legalActions(s, 'ge').find((x) => x.type === 'tpbf.fire')!).state;
      } else s = act(engine, s, { type: 'defPass' }).state;
    }
    expect(kinds).toContain('mandatoryTpbf');
    // At the next Impulse's start b1 shares its Location with an armed, Known enemy unit: out of the HW.
    if (s.pieces['b1']?.loc.kind === 'hex' && !s.pieces['b1']!.tags['broken']) {
      expect(s.pieces['b1']!.tags['humanWave']).toBe('ended');
      expect(humanWaveState(engine.env(s))!.units).not.toContain('b1');
    }
    kinds = [];
  });

  it('a mandatory TPBF comes before every other Impulse-end window, and the DEFENDER may not turn away to one (A8.312, D14.32)', () => {
    // "Immediately" is before any attack at the Impulse's units in another Location (A8.312; Q&A [An93b; An96]).
    const { engine, state } = game({ pieces: [GE, { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uG3' }, { id: 'g3', def: 'ge.467', side: 'ge', hex: 'uG5' }], dice: [6, 6, 6, 6, 6, 6] });
    let s = impulse(engine, declare(engine, state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' }).s;
    s = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG3', kind: 'forward' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'c1', to: 'uG5', kind: 'forward' }).state;
    // The rest stay out of the Germans' Locations.
    for (let i = 0; i < 20 && engine.currentDecision(s)!.owner === 'ru'; i++) {
      const steps = engine.legalActions(s, 'ru', ['hw.step']);
      s = act(engine, s, steps.find((x) => !['uG3', 'uG5'].includes(x['to'] as string)) ?? steps[0]!).state;
    }
    // Both TPBF Locations come first. At G3's First Fire window the German may turn to G5 (its TPBF), not to another one;
    // G3's window comes up again after G5, with no second TPBF; the others after them.
    const seen: string[] = [];
    let refused: string | null = null;
    let turned = false;
    for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ge'; i++) {
      const d = engine.currentDecision(s)!;
      const hex = moveState(engine.env(s))!.hex!;
      seen.push(`${d.kind}:${hex}`);
      if (d.kind === 'mandatoryTpbf') {
        s = act(engine, s, engine.legalActions(s, 'ge').find((x) => x.type === 'tpbf.fire')!).state;
      } else if (hex === 'uG3' && !turned) {
        refused = refusal(engine, s, { type: 'hw.window', loc: 'uG4' });
        expect(engine.legalActions(s, 'ge', ['hw.window']).map((a) => a['loc'])).toEqual(['uG5']);
        s = act(engine, s, { type: 'hw.window', loc: 'uG5' }).state;
        turned = true;
      } else s = act(engine, s, { type: 'defPass' }).state;
    }
    expect(refused).toMatch(/mandatory TPBF at uG5 comes first.*A8\.312/);
    expect(seen).toEqual(['mandatoryTpbf:uG3', 'firstFire:uG3', 'mandatoryTpbf:uG5', 'firstFire:uG5', 'firstFire:uG3', 'firstFire:uG2', 'firstFire:uG4']);
  });

  it('a lone enemy SMC entered is overrun automatically, with no NTC (A25.233)', () => {
    const { engine, state } = game({ pieces: [GE, { id: 'gl', def: 'ge.L81', side: 'ge', hex: 'uG3' }] });
    let s = impulse(engine, declare(engine, state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' }).s;
    s = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG3', kind: 'forward' }).state;
    let events: Ev = [];
    for (let i = 0; i < 20 && engine.currentDecision(s)!.owner === 'ru'; i++) s = act(engine, s, engine.legalActions(s, 'ru', ['hw.step'])[0]!).state;
    for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ge'; i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, 'ge');
      const t = act(engine, s, d.kind === 'mandatoryTpbf' ? legal.find((x) => x.type === 'tpbf.fire')! : legal.find((x) => x.type === 'defPass') ?? legal[0]!);
      events = [...events, ...t.events];
      s = t.state;
    }
    // No NTC: the Infantry OVR is automatic (A25.233); its CC comes at once, in the MPh (A4.152).
    expect(events.some((e) => e.type === 'asl.ovr.ntc')).toBe(false);
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'ccDeclare', data: { hex: 'uG3' } });
    // The CC played out, the Human Wave goes on: its next Impulse, or its end.
    for (let i = 0; i < 40 && !['phase'].includes(engine.currentDecision(s)!.kind); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const t = act(engine, s, legal.find((x) => x.type !== 'cc.pass') ?? legal[0]!);
      events = [...events, ...t.events];
      s = t.state;
    }
    expect(events.map((e) => e.type)).toContain('asl.ovr.cc');
    const st = humanWaveState(engine.env(s));
    if (st) expect(st.impulse).toBe(3);
    expect(engine.currentDecision(s)!.owner).toBe('ru');
  });
});

describe('A HW Unit\'s status (A25.23)', () => {
  it('+1 Morale and Lax while part of the HW; no PTC, no pin result, no Heat of Battle, PAATC or LLTC', () => {
    const { engine, state } = game();
    const s = declare(engine, state).state;
    const env = engine.env(s);
    expect(env.query('unit.morale', { unit: 'b1' }, 0)).toBe(8);
    expect(isLax(env, s.pieces['b1']!)).toBe(true);
    expect(hobExempt(env, s.pieces['b1']!)).toMatch(/Human Wave/);
    expect(env.query('paatc.exempt', { unit: 'b1' }, false)).toBe(true);
    expect(env.query('leaderLoss.exempt', { unit: 'b1', kind: 'LLTC' }, false)).toBe(true);
    expect(env.query('leaderLoss.exempt', { unit: 'b1', kind: 'LLMC' }, false)).toBe(false);
    const t = act(engine, s, { type: 'test.check', unit: 'b1', kind: 'PTC' });
    expect(t.events.map((e) => e.type)).toContain('asl.humanWave.ptcExempt');
    expect(t.state.pieces['b1']!.tags['pinned']).toBeUndefined();
    const p = act(engine, t.state, { type: 'test.check', unit: 'b1', kind: 'pin' });
    expect(p.state.pieces['b1']!.tags['pinned']).toBeUndefined();
    // A unit outside the HW keeps its printed Morale and takes its checks.
    const before = engine.env(state);
    expect(before.query('unit.morale', { unit: 'b1' }, 0)).toBe(7);
  });
});

describe('The end of the Human Wave (A25.234)', () => {
  it('out of MF the units leave the HW; the HW ends; the rest of the MPh goes on and the tags come off as the turn goes on', () => {
    const { engine, state } = game({ pieces: [{ ...GE, hex: 'uI9' }] });
    // Target uI9 at range ≤ 8: march the HW out of its MF.
    const g = hwGrains(engine.env(state), UNITS, 'uI9')[0]!;
    let s = declare(engine, state, g, 'uI9').state;
    for (let i = 0; i < 10 && humanWaveState(engine.env(s)); i++) s = impulse(engine, s).s;
    expect(humanWaveState(engine.env(s))).toBeUndefined();
    for (const u of UNITS) if (s.pieces[u]!.loc.kind === 'hex') expect(s.pieces[u]!.tags['humanWave']).toBe('ended');
    // The MPh goes on: the Russian may end it.
    expect(refusal(engine, s, { type: 'endPhase' })).toBeNull();
  });

  it('a minefield entered attacks at the Impulse\'s end, not at the step (Q&A to A12.33, D14.3 & E1.16)', () => {
    const { engine, state } = game();
    let s = act(engine, state, { type: 'test.fortPlace', fortSide: 'ge', counters: [{ kind: 'mines', hex: 'uF3', hidden: false, mines: { ap: 6, known: true } }] }).state;
    s = declare(engine, s).state;
    const step = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uF3', kind: 'forward' });
    expect(step.events.some((e) => e.type === 'asl.mines.attack')).toBe(false);
    const r = impulse(engine, step.state, { b2: 'uF3', l: 'uF3', a1: 'uF2', a2: 'uF2', c1: 'uF4', c2: 'uF4' });
    const att = r.events.filter((e) => e.type === 'asl.mines.attack').map((e) => e.payload as { units: string[] });
    expect(att).toHaveLength(1);
    expect(att[0]!.units).toEqual(['b1', 'b2', 'l']);
  });
});
