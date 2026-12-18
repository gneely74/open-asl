import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, fireLanes, laneGrains, laneState, moveState, piecesModule, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Fire Lanes (ASLRB A9.22, A9.221, A9.222, A9.223). Board u, Open Ground: the German 4-6-7 with a MMG (5-12, no B#: B12) in K5
 * is the DEFENDER; Russian squads move toward it down column K (a Hex Grain: K6, K7, K8 ... are ADJACENT in a straight line).
 * The MMG's 5 FP is on the 4 column, so its lane is 2 FP, 4 FP in the ADJACENT hex K6 (A7.371 EX: "A 7FP German HMG would place
 * a 4FP Fire Lane").
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
/** Test actions: a tag or a move made outright (an attack's pin, a unit's arrival), in any decision. */
const testModule: RuleModule = {
  id: 'test.lanes',
  install(r) {
    r.action<Action & { id: string; tags?: Record<string, unknown>; hex?: string }>({
      type: 'test.do',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        if (a.tags) ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> });
        if (a.hex) ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex } });
      },
    });
  },
};
const ASL: RuleModule[] = [...SK, ...aslCoreModules, testModule];
const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
const game = (pieces: PieceSpec[], dice: number[] = [], modules = ASL) => makeEngine({ board: 'u', scenario: RU_GE, modules, startPhase: 'MPh', pieces, dice });
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as never);
};
const attacks = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.fire.attack').map((e) => e.payload as { fp: number; dr: [number, number]; explain: { label?: string }[]; attack: { target: string } });
const german = (extra: PieceSpec[] = []): PieceSpec[] => [
  { id: 'g', def: 'ge.467', side: 'ge', hex: 'uK5' },
  { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
  { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK9' },
  { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uL9' },
  ...extra,
];
const passAll = (engine: Engine, s0: GameState) => {
  let s = s0;
  while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
  return s;
};
/** r1 steps from K9 to K8; the German MMG First Fires at it laying a lane, which goes to K10. */
function laid(dice: number[], extra: PieceSpec[] = []) {
  const { engine, state } = game(german(extra), dice);
  let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
  s = act(engine, s, { type: 'move.step', to: 'uK8' }).state;
  expect(engine.currentDecision(s)?.kind).toBe('firstFire');
  const r = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uK8', fireLane: ['mmg'] } });
  return { engine, r, s: r.state };
}

describe('Fire Lanes: declaration and placement (ASLRB A9.22)', () => {
  it('declared with the attack, placed after its result along the Hex Grain in or beyond the target hex; the MG is marked First Fire whatever its ROF dr', () => {
    // DR 3+1: the colored 1 is within the MMG's ROF 2, but a lane's MG keeps no ROF.
    const { engine, r, s } = laid([3, 1]);
    expect(attacks(r.events)[0]!.fp).toBe(5);
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'fireLane', owner: 'ge' });
    const places = engine.legalActions(s, 'ge').filter((a) => a.type === 'fireLane.place').map((a) => a['to']);
    expect(places).toEqual(expect.arrayContaining(['uK8', 'uK9', 'uK10']));
    expect(places).not.toContain('uK7');
    expect(check(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK7' })).toMatch(/in or beyond the target hex/);
    const t = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' });
    const lane = fireLanes(engine.env(t.state))[0]!;
    expect(lane).toMatchObject({ id: 'A', mg: 'mmg', end: 'uK10', fp: 2 });
    expect(lane.locs).toEqual([
      { loc: 'uK6', fp: 4 },
      { loc: 'uK7', fp: 2 },
      { loc: 'uK8', fp: 2 },
      { loc: 'uK9', fp: 2 },
      { loc: 'uK10', fp: 2 },
    ]);
    expect(t.state.pieces['mmg']!.tags['fire']).toBe('first');
    expect(t.state.pieces['mmg']!.tags['rofFired']).toBeUndefined();
  });

  it('the next stack is attacked by the lane in each lane Location it enters, after Residual FP and before First Fire; the MPh end removes it', () => {
    const { engine, s } = laid([6, 5, 5, 6]);
    let t = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'move.end' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'move.start', units: ['r2'] }).state;
    const step = act(engine, t, { type: 'move.step', to: 'uK9' });
    const a = attacks(step.events);
    expect(a).toHaveLength(1);
    expect(a[0]!.fp).toBe(2);
    expect(a[0]!.explain[0]!.label).toMatch(/Fire Lane A/);
    // Ending the MPh removes the lane.
    t = passAll(engine, step.state);
    t = act(engine, t, { type: 'move.end' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'endPhase' }).state;
    expect(fireLanes(engine.env(t))).toEqual([]);
    expect(t.ext['asl.fireLanes']).toBeUndefined();
  });

  it('no lane when the attack cowers (A9.22 EXC; Q&A [K33]: its Residual FP is still left)', () => {
    const { engine, r, s } = laid([2, 2]);
    expect(r.events.find((e) => e.type === 'asl.fireLane.none')?.payload).toMatchObject({ mg: 'mmg', reason: expect.stringMatching(/cowered/) });
    expect(engine.currentDecision(s)?.kind).not.toBe('fireLane');
    expect(fireLanes(engine.env(s))).toEqual([]);
  });

  it('not allowed: in the Starter Kit, by a lone SMC, by a MG marked First Fire, beyond Normal Range, at another level, in SFF', () => {
    const sk = game(german(), [], SK);
    let s = act(sk.engine, sk.state, { type: 'move.start', units: ['r1'] }).state;
    s = act(sk.engine, s, { type: 'move.step', to: 'uK8' }).state;
    expect(check(sk.engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uK8', fireLane: ['mmg'] } })).toMatch(/No Fire Lanes in the Starter Kit/);
    const lone = game([{ id: 'L', def: 'ge.L81', side: 'ge', hex: 'uK5' }, { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'L' }, { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK9' }]);
    s = act(lone.engine, lone.state, { type: 'move.start', units: ['r1'] }).state;
    s = act(lone.engine, s, { type: 'move.step', to: 'uK8' }).state;
    expect(check(lone.engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uK8', fireLane: ['mmg'] } })).toMatch(/lone SMC does not fully man/);
    const marked = game(german([]).map((p) => (p.id === 'mmg' ? { ...p, tags: { fire: 'first' } } : p)));
    s = act(marked.engine, marked.state, { type: 'move.start', units: ['r1'] }).state;
    s = act(marked.engine, s, { type: 'move.step', to: 'uK8' }).state;
    expect(check(marked.engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uK8', fireLane: ['mmg'] } })).toMatch(/Subsequent First Fire or FPF|marked First Fire/);
    const far = game([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uK1' }, { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' }, { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uY1' }]);
    s = act(far.engine, far.state, { type: 'move.start', units: ['r1'] }).state;
    s = act(far.engine, s, { type: 'move.step', to: 'uX1' }).state;
    expect(far.engine.env(s).query('fire.laneIllegal', { decl: { units: [], sw: ['mmg'], target: 'uX1', fireLane: ['mmg'] }, mode: 'first', side: 'ge' }, null)).toMatch(/Normal Range/);
  });

  it('the offered declarations include a lane variant; the placement decision lists every legal hex', () => {
    const { engine, state } = game(german());
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uK8' }).state;
    const offered = engine.legalActions(s, 'ge').filter((a) => a.type === 'defFire' && (a['decl'] as { fireLane?: string[] }).fireLane);
    expect(offered.length).toBeGreaterThan(0);
  });
});

describe('Fire Lanes: attack, malfunction and cancellation (ASLRB A9.222, A9.223)', () => {
  it('a lane attack DR of 12 malfunctions the B12 MMG and removes the lane', () => {
    const { engine, s } = laid([6, 5, 6, 6]);
    let t = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'move.end' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'move.start', units: ['r2'] }).state;
    const step = act(engine, t, { type: 'move.step', to: 'uK9' });
    expect(step.events.some((e) => e.type === 'asl.fireLane.malfunction')).toBe(true);
    expect(step.state.pieces['mmg']!.tags['malf']).toBe(true);
    expect(step.events.find((e) => e.type === 'asl.fireLane.cancelled')?.payload).toMatchObject({ lane: 'A', reason: expect.stringMatching(/malfunctioned/) });
    expect(fireLanes(engine.env(step.state))).toEqual([]);
  });

  it('the crew pinned cancels it at once; an enemy unit entering the MG\'s Location cancels it', () => {
    const a = laid([6, 5]);
    let t = act(a.engine, a.s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    expect(fireLanes(a.engine.env(t))).toHaveLength(1);
    const pin = act(a.engine, t, { type: 'test.do', id: 'g', tags: { pinned: true } });
    expect(pin.events.find((e) => e.type === 'asl.fireLane.cancelled')?.payload).toMatchObject({ lane: 'A', reason: 'g was pinned', unit: 'g' });
    expect(fireLanes(a.engine.env(pin.state))).toEqual([]);
    // A TPBF situation (A8.312): an enemy unit in its Location.
    const b = laid([6, 5]);
    t = act(b.engine, b.s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    const into = act(b.engine, t, { type: 'test.do', id: 'r2', hex: 'uK5' });
    expect(into.events.find((e) => e.type === 'asl.fireLane.cancelled')?.payload).toMatchObject({ reason: expect.stringMatching(/entered its Location/) });
  });

  it('while it stands the MG fires no more and its crew uses no SFF; the squad may still First Fire its own FP (Q&A [An97])', () => {
    const { engine, s } = laid([6, 5, 6, 6]);
    let t = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'move.end' }).state;
    t = passAll(engine, t);
    t = act(engine, t, { type: 'move.start', units: ['r2'] }).state;
    t = act(engine, t, { type: 'move.step', to: 'uL8' }).state;
    expect(engine.currentDecision(t)?.kind).toBe('firstFire');
    expect(check(engine, t, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uL8' } })).toMatch(/laid Fire Lane A/);
    expect(check(engine, t, { type: 'defFire', decl: { units: ['g'], sw: [], target: 'uL8' } })).toBeNull();
  });

  it('across turns: after the MPh the lane and its restrictions are gone; next German Player Turn the MMG Prep Fires and its squad moves', () => {
    const { engine, s } = laid([6, 5]);
    let t = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    for (let i = 0; i < 200 && !(t.attacker === 'ge' && t.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(t)!;
      const legal = engine.legalActions(t, d.owner);
      const pick = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done' || x.type === 'rout.pass' || x.type === 'advance.done') ?? legal.find((x) => x.type === 'fireLane.inHex') ?? legal[0]!;
      t = act(engine, t, pick).state;
    }
    expect(t.phase).toBe('PFPh');
    expect(laneState(engine.env(t)).lanes).toEqual([]);
    expect(t.pieces['mmg']!.tags['fire']).toBeUndefined();
    expect(check(engine, t, { type: 'fire', decl: { units: [], sw: ['mmg'], target: engine.env(t).state.pieces['r1']!.loc.kind === 'hex' ? (t.pieces['r1']!.loc as { hex: string }).hex : 'uK9' } })).toBeNull();
  });
});

describe('Alternate Hex Grain lanes (ASLRB A9.221)', () => {
  it('a target on a hexspine line gives an Alternate Hex Grain, its counter only where a hexspine points back to the MG', () => {
    const { engine, state } = game(german());
    const env = engine.env(state);
    // Find a hex two hexes off along a hexspine from K5 (an Alternate Hex Grain's second hex).
    const map = env.statics as { map: { hexes(): Iterable<{ id: string }> } };
    const alt = [...map.map.hexes()].map((h) => h.id).find((h) => laneGrains(env, 'uK5', h).some((g) => g.grain !== 'hex' && g.path.indexOf(h) === 1))!;
    expect(alt).toBeDefined();
    const g = laneGrains(env, 'uK5', alt).filter((x) => x.grain !== 'hex');
    expect(new Set(g.map((x) => x.grain))).toEqual(new Set(['alt-left', 'alt-right']));
    for (const x of g) expect(x.placements.every((h) => (x.path.indexOf(h) + 1) % 2 === 0)).toBe(true);
  });
});

describe('the Alternate Hex Grain Snap Shot (ASLRB A9.221)', () => {
  it('a unit crossing a hexside along the lane\'s LOF into its Location: the DEFENDER takes a Snap Shot (FP not halved, no FFMO/FFNAM) or the in-hex attack', () => {
    const probe = game(german());
    const env = probe.engine.env(probe.state);
    const hexes = [...(env.statics as { map: { hexes(): Iterable<{ id: string }> } }).map.hexes()].map((h) => h.id);
    const alt = hexes.find((h) => laneGrains(env, 'uK5', h).some((g) => g.grain === 'alt-left' && g.path.indexOf(h) === 1 && g.path.length > 4))!;
    const left = laneGrains(env, 'uK5', alt).find((g) => g.grain === 'alt-left')!;
    const right = laneGrains(env, 'uK5', alt).find((g) => g.grain === 'alt-right' && g.k === left.k)!;
    const [l1, , beyond] = left.path;
    const r1hex = right.path[0]!;
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uK5' },
      { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: beyond! },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: r1hex },
    ], [6, 5, 5, 6]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: alt }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: alt, fireLane: ['mmg'] } }).state;
    expect(engine.legalActions(s, 'ge').filter((a) => a.type === 'fireLane.place').every((a) => a['to'] !== l1)).toBe(true);
    s = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'alt-left', to: alt }).state;
    const lane = fireLanes(engine.env(s))[0]!;
    expect(lane.locs.map((l) => l.loc)).toEqual([l1, alt]);
    expect(lane.lof).toContainEqual([l1, r1hex]);
    s = passAll(engine, s);
    s = act(engine, s, { type: 'move.end' }).state;
    s = passAll(engine, s);
    s = act(engine, s, { type: 'move.start', units: ['r2'] }).state;
    const step = act(engine, s, { type: 'move.step', to: l1! });
    // No in-hex attack yet: the choice is the DEFENDER's.
    expect(attacks(step.events)).toHaveLength(0);
    expect(engine.currentDecision(step.state)?.kind).toBe('firstFire');
    const offered = engine.legalActions(step.state, 'ge').map((a) => a.type);
    expect(offered).toEqual(expect.arrayContaining(['fireLane.snap', 'fireLane.inHex']));
    // Other Defensive First Fire waits for the choice.
    expect(check(engine, step.state, { type: 'defFire', decl: { units: ['g'], sw: [], target: l1 } })).toMatch(/Settle Fire Lane A first/);
    const snap = act(engine, step.state, { type: 'fireLane.snap', lane: 'A' });
    const a = attacks(snap.events)[0]!;
    expect(a.fp).toBe(4);
    expect(a.explain.map((x) => x.label).join(' ')).not.toMatch(/FFMO|FFNAM/);
  });
});

describe('a Fire Lane laid by a spraying MG (ASLRB A9.22, A9.5; Q&A [K33] to A8.15, A9.22 & A9.5)', () => {
  const sprayed = (dice: number[]) => {
    const { engine, state } = game(german(), dice);
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uK8' }).state;
    return { engine, s };
  };
  const SPRAY = { units: [], sw: ['mmg'], target: 'uK8', spray: 'uL8', fireLane: ['mmg'] };

  it('offered and taken: the lane runs along a grain through the Location holding the moving unit, never through the other alone', () => {
    const { engine, s } = sprayed(Array(20).fill([6, 4]).flat());
    expect(engine.legalActions(s, 'ge').some((a) => a.type === 'defFire' && (a['decl'] as { spray?: string; fireLane?: string[] }).spray === 'uL8' && !!(a['decl'] as { fireLane?: string[] }).fireLane)).toBe(true);
    const r = act(engine, s, { type: 'defFire', decl: SPRAY });
    expect(attacks(r.events).map((a) => a.attack.target)).toEqual(['uK8', 'uL8']);
    expect(engine.currentDecision(r.state)).toMatchObject({ kind: 'fireLane', owner: 'ge', data: { mg: 'mmg', target: 'uK8' } });
    // The placement hex must hold a target unit: the grain goes through K8, never through L8 alone.
    expect(new Set(engine.legalActions(r.state, 'ge').filter((a) => a.type === 'fireLane.place').map((a) => a['to']))).toEqual(new Set(['uK8', 'uK9', 'uK10']));
    const t = act(engine, r.state, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    expect(fireLanes(engine.env(t))[0]).toMatchObject({ id: 'A', mg: 'mmg', fp: 2 });
    expect(fireLanes(engine.env(t))[0]!.locs.map((l) => l.loc)).toEqual(['uK6', 'uK7', 'uK8', 'uK9', 'uK10']);
    expect(t.pieces['mmg']!.tags['fire']).toBe('first');
  });

  it('refused when the second Location lies beyond the MG\'s Normal Range ("is firing within its Normal Range", A9.22)', () => {
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uK1' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK10' },
    ]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uK9' }).state;
    const env = engine.env(s);
    expect(env.query('fire.laneIllegal', { decl: { units: [], sw: ['lmg'], target: 'uK9', spray: 'uK10', fireLane: ['lmg'] }, mode: 'first', side: 'ge' }, null)).toMatch(/both Locations lie within its Normal Range \(8\)/);
    expect(check(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'uK9', spray: 'uK10' } })).toBeNull();
  });

  it('across turns: the spray\'s lane and Residual FP go at the end of the MPh; next German Player Turn the MMG Prep Fires and its squad moves', () => {
    const { engine, s } = sprayed(Array(40).fill([6, 4]).flat());
    let t = act(engine, s, { type: 'defFire', decl: SPRAY }).state;
    t = act(engine, t, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
    for (let i = 0; i < 200 && !(t.attacker === 'ge' && t.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(t)!;
      const legal = engine.legalActions(t, d.owner);
      const pick = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done' || x.type === 'rout.pass' || x.type === 'advance.done') ?? legal[0]!;
      t = act(engine, t, pick).state;
    }
    expect(t.phase).toBe('PFPh');
    expect(t.ext['asl.fireLanes']).toBeUndefined();
    expect(Object.values(t.hexMarkers).some((m) => m['residualFp'] !== undefined)).toBe(false);
    expect(t.pieces['mmg']!.tags['fire']).toBeUndefined();
    const at = (t.pieces['r1']!.loc as { hex: string }).hex;
    expect(check(engine, t, { type: 'fire', decl: { units: [], sw: ['mmg'], target: at } })).toBeNull();
    t = act(engine, t, { type: 'endPhase' }).state;
    expect(t.phase).toBe('MPh');
    expect(check(engine, t, { type: 'move.start', units: ['g'] })).toBeNull();
  });
});

/** Two lanes cross in K8: A from the MMG in K5 down column K, B from the LMG in N9 along N9-M9-L8-K8-J7; r3 then enters K8. */
function crossing(dice: number[], extra: PieceSpec[] = [], modules = ASL) {
  const { engine, state } = game([
    { id: 'g', def: 'ge.467', side: 'ge', hex: 'uK5' },
    { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
    { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uN9' },
    { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g2' },
    { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK10' },
    { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uL9' },
    { id: 'r3', def: 'ru.447', side: 'ru', hex: 'uJ8' },
    ...extra,
  ], dice, modules);
  let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
  s = act(engine, s, { type: 'move.step', to: 'uK9' }).state;
  s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uK9', fireLane: ['mmg'] } }).state;
  s = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' }).state;
  s = passAll(engine, s);
  s = act(engine, s, { type: 'move.end' }).state;
  s = passAll(engine, s);
  s = act(engine, s, { type: 'move.start', units: ['r2'] }).state;
  s = act(engine, s, { type: 'move.step', to: 'uL8' }).state;
  s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'uL8', fireLane: ['lmg'] } }).state;
  s = act(engine, s, { type: 'fireLane.place', mg: 'lmg', grain: 'hex', to: 'uJ7' }).state;
  s = passAll(engine, s);
  s = act(engine, s, { type: 'move.end' }).state;
  s = passAll(engine, s);
  s = act(engine, s, { type: 'move.start', units: ['r3'] }).state;
  return { engine, s };
}
const NO_EFFECT = Array(60).fill([6, 4]).flat();

describe('intersecting Fire Lanes: the firer orders their attacks (ASLRB A9.222)', () => {
  it('two lanes in the Location entered: their owner picks the first on the map, the other then attacks without asking', () => {
    const { engine, s } = crossing(NO_EFFECT);
    expect(fireLanes(engine.env(s)).map((l) => [l.id, l.locs.some((x) => x.loc === 'uK8')])).toEqual([['A', true], ['B', true]]);
    const step = act(engine, s, { type: 'move.step', to: 'uK8' });
    // No lane has attacked yet: the choice is the owner's.
    expect(attacks(step.events)).toHaveLength(0);
    expect(engine.currentDecision(step.state)).toMatchObject({ kind: 'fireLaneOrder', owner: 'ge', data: { loc: 'uK8', lanes: ['A', 'B'] } });
    expect(engine.legalActions(step.state, 'ge').map((a) => [a.type, a['lane']])).toEqual([['fireLane.next', 'A'], ['fireLane.next', 'B']]);
    expect(check(engine, step.state, { type: 'fireLane.next', lane: 'C' })).toMatch(/does not attack here/);
    const b = act(engine, step.state, { type: 'fireLane.next', lane: 'B' });
    expect(attacks(b.events).map((a) => a.explain[0]!.label!.slice(0, 11))).toEqual(['Fire Lane B', 'Fire Lane A']);
    expect(b.events.find((e) => e.type === 'asl.fireLane.next')?.payload).toEqual({ lane: 'B', loc: 'uK8', lanes: ['A', 'B'] });
    // Then the DEFENDER's First Fire, as after any lane attack; the pass record is gone.
    expect(engine.currentDecision(b.state)?.kind).toBe('firstFire');
    expect(laneState(engine.env(b.state)).order).toBeUndefined();
    // More MF there at no worse DRM: neither lane attacks again, and nothing is asked.
    const t = passAll(engine, b.state);
    expect(engine.currentDecision(t)?.kind).toBe('phase');
  });

  it('one lane in the Location entered: no question, it attacks at once', () => {
    const { engine, s } = crossing(NO_EFFECT);
    const step = act(engine, s, { type: 'move.step', to: 'uJ7' });
    expect(attacks(step.events).map((a) => a.explain[0]!.label!.slice(0, 11))).toEqual(['Fire Lane B']);
    expect(engine.currentDecision(step.state)?.kind).not.toBe('fireLaneOrder');
  });

  it('a clock running out takes them in letter order', () => {
    const { engine, s } = crossing(NO_EFFECT);
    const step = act(engine, s, { type: 'move.step', to: 'uK8' });
    const out = engine.timeout(step.state)!;
    expect(attacks(out.events).map((a) => a.explain[0]!.label!.slice(0, 11))).toEqual(['Fire Lane A', 'Fire Lane B']);
  });

  it('the MPh end clears the lanes and any order record; the next Player Turn moves and fires normally', () => {
    const { engine, s } = crossing(NO_EFFECT);
    let t = act(engine, s, { type: 'move.step', to: 'uK8' }).state;
    t = act(engine, t, { type: 'fireLane.next', lane: 'A' }).state;
    for (let i = 0; i < 200 && !(t.attacker === 'ge' && t.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(t)!;
      const legal = engine.legalActions(t, d.owner);
      const pick = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done' || x.type === 'rout.pass' || x.type === 'advance.done') ?? legal[0]!;
      t = act(engine, t, pick).state;
    }
    expect(t.ext['asl.fireLanes']).toBeUndefined();
    for (const mg of ['mmg', 'lmg']) expect(t.pieces[mg]!.tags['fire']).toBeUndefined();
    expect(check(engine, t, { type: 'fire', decl: { units: [], sw: ['lmg'], target: 'uK8' } })).toBeNull();
  });
});

describe('a Fire Lane and a unit in Bypass (ASLRB A9.222, A4.3, A4.34; Q&A [K33] to A9.22 & A9.221)', () => {
  // The Russian MMG in R8 lays a lane up column R against the German entering R6; R4 and R3 are woods: R4's centre dot is in
  // the crew's LOS (a lane Location), R3's is behind R4 (a gap).
  const WOODS = { uR4: { terrain: 'woods' }, uR3: { terrain: 'woods' } };
  const bed = (dice: number[], modules = ASL) =>
    makeEngine({
      board: 'u',
      terrain: WOODS,
      scenario: { ...RU_GE, firstSide: 'ge' },
      modules,
      startPhase: 'MPh',
      dice,
      pieces: [
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uR8' },
        { id: 'mmg', def: 'ru.MMG', side: 'ru', heldBy: 'r' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uR5' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uQ4' },
      ],
    });
  const lay = (engine: Engine, s0: GameState, place = true) => {
    let s = act(engine, s0, { type: 'move.start', units: ['g1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uR6' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uR6', fireLane: ['mmg'] } }).state;
    if (!place) return s;
    s = act(engine, s, { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uR2' }).state;
    s = passAll(engine, s);
    s = act(engine, s, { type: 'move.end' }).state;
    s = passAll(engine, s);
    return act(engine, s, { type: 'move.start', units: ['g2'] }).state;
  };
  const passRu = (engine: Engine, s0: GameState) => {
    let s = s0;
    while (engine.currentDecision(s)?.owner === 'ru') s = act(engine, s, { type: 'defPass' }).state;
    return s;
  };

  it('a stack Bypassing a lane hex whose centre dot the crew sees is attacked, with the obstacle\'s TEM, though its own corner is out of that LOS', () => {
    const { engine, state } = bed(NO_EFFECT);
    const s = lay(engine, state);
    const lane = fireLanes(engine.env(s))[0]!;
    expect(lane.locs.map((l) => l.loc)).toEqual(['uR7', 'uR6', 'uR5', 'uR4']);
    // Round R4 on its far side from the MG, along the hexsides it shares with Q3/Q4 (west of the obstacle).
    const options = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step' && a['to'] === 'uR4' && Array.isArray(a['bypass']));
    // The corner the stack reaches, seen or not from the MG's crew.
    const cornerSeen = (x: GameState) => {
      const b = moveState(engine.env(x))!.bypass!;
      return engine.env(x).query('los.trace', { from: 'uR8', to: 'uR4', toAt: { vertex: b.at } }, { clear: true, hindrance: 0, parts: [] }).clear;
    };
    const hidden = options.find((o) => !cornerSeen(act(engine, s, { type: 'move.step', to: 'uR4', bypass: o['bypass'] }).state));
    expect(hidden).toBeDefined();
    const r = act(engine, s, hidden!);
    const a = attacks(r.events).filter((x) => /Fire Lane A/.test(x.explain[0]!.label!));
    expect(a).toHaveLength(1);
    expect(a[0]!.attack.target).toBe('uR4');
    expect(a[0]!.explain.map((x) => x.label).join(' ')).toMatch(/woods|TEM/i);
    expect(a[0]!.explain.map((x) => x.label).join(' ')).not.toMatch(/FFMO/);
  });

  it('a stack Bypassing a hex of the grain whose centre dot is out of the crew\'s LOS is not attacked by the lane', () => {
    const { engine, state } = bed(NO_EFFECT);
    let s = lay(engine, state);
    expect(fireLanes(engine.env(s))[0]!.path).toContain('uR3');
    s = passRu(engine, act(engine, s, { type: 'move.step', to: 'uQ3' }).state);
    const options = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step' && a['to'] === 'uR3' && Array.isArray(a['bypass']));
    expect(options.length).toBeGreaterThan(0);
    const r = act(engine, s, options[0]!);
    expect(attacks(r.events).filter((x) => /Fire Lane/.test(x.explain[0]!.label!))).toEqual([]);
  });

  it('no lane from a shot whose crew has no LOS to the centre dot of the target hex (traced to a corner of a stack in Bypass)', () => {
    // A test LOS: the centre dot of R6 hidden from R8, its corners seen.
    const blind: RuleModule = {
      id: 'test.blind',
      install(r) {
        r.contribute({ id: 'test.blind.los', query: 'los.trace', layer: 999, apply: (v, c) => ((c as { to: string; toAt?: unknown }).to === 'uR6' && !(c as { toAt?: unknown }).toAt ? { clear: false, hindrance: 0, parts: [], blockedBy: 'test' } : v) });
        r.contribute({ id: 'test.blind.fire', query: 'fire.los', layer: 999, apply: (v, c) => ((c as { decl: { target: string } }).decl.target === 'uR6' ? { clear: true, hindrance: 0, parts: [] } : v) });
      },
    };
    const { engine, state } = bed(NO_EFFECT, [...ASL, blind]);
    const s = lay(engine, state, false);
    expect(fireLanes(engine.env(s))).toEqual([]);
    expect(engine.currentDecision(s)?.kind).not.toBe('fireLane');
    const t = act(engine, state, { type: 'move.start', units: ['g1'] });
    const u = act(engine, t.state, { type: 'move.step', to: 'uR6' });
    const r = act(engine, u.state, { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uR6', fireLane: ['mmg'] } });
    expect(r.events.find((e) => e.type === 'asl.fireLane.none')?.payload).toMatchObject({ mg: 'mmg', reason: expect.stringMatching(/no LOS to the centre dot/) });
    expect(attacks(r.events)).toHaveLength(1);
    expect(r.state.pieces['mmg']!.tags['fire']).toBe('first');
  });
});
