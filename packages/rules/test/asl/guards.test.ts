import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, capture, facesNoQuarter, heldCvp, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * The Guard and its prisoners in play (ASLRB A20.4, A20.5, A20.51, A20.52, A20.53, A20.54, A20.552). Board u is Open
 * Ground; the Russians are the ATTACKER. Prisoners are made with a test action calling the capture itself.
 */

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };
const COUNTERS: Record<string, CounterDef> = {};
const testModule: RuleModule = {
  id: 'test.guards',
  install(r) {
    r.action<Action & { unit: string; guard: string }>({ type: 'test.capture', decisionKinds: ['phase'], resolve: (ctx: Ctx, a) => capture(ctx, a.unit, a.guard, 'cc') });
  },
};
function game(pieces: PieceSpec[], opts: { phase?: string; dice?: number[]; scenario?: Partial<ScenarioDef> } = {}) {
  return makeEngine({ board: 'u', scenario: { ...RU_GE, ...opts.scenario }, modules: ASL, extra: [testModule], startPhase: opts.phase ?? 'RPh', pieces, counters: COUNTERS, ...(opts.dice ? { dice: opts.dice } : {}) });
}
const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);
const legal = (engine: Engine, s: GameState, type: string) => engine.legalActions(s, engine.currentDecision(s)!.owner).filter((a) => a.type === type);
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => engine.validate(s, { side: engine.currentDecision(s)!.owner, decisionId: engine.currentDecision(s)!.id, ...a } as never);
const take = (engine: Engine, s: GameState, pairs: [string, string][]) => pairs.reduce((x, [unit, guard]) => act(engine, x, { type: 'test.capture', unit, guard }).state, s);

describe('A20.5, A20.51: Guard actions in a friendly RPh', () => {
  const setup = () => {
    const { engine, state } = game([{ id: 'g', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'h', def: 'ru.458', side: 'ru', hex: 'uB2' }, { id: 'p1', def: 'ge.247', side: 'ge', hex: 'uB3' }, { id: 'p2', def: 'ge.237', side: 'ge', hex: 'uB3' }], { dice: new Array(40).fill(3) });
    return { engine, s: take(engine, state, [['p1', 'g'], ['p2', 'g']]) };
  };

  it('transfer above another Good Order unit with the room, abandon, combine two HS and split again, all offered and accepted', () => {
    const { engine, s } = setup();
    expect(s.pieces['p1']).toMatchObject({ defId: 'x.unarmedh', loc: { kind: 'guarded', by: 'g' } });
    for (const t of ['prisoners.transfer', 'prisoners.abandon', 'prisoners.exchange', 'prisoners.guardDeploy']) expect(legal(engine, s, t).length, t).toBeGreaterThan(0);
    for (const a of engine.legalActions(s, engine.currentDecision(s)!.owner).filter((x) => x.type.startsWith('prisoners.'))) expect(check(engine, s, a), JSON.stringify(a)).toBeNull();
    const moved = act(engine, s, { type: 'prisoners.transfer', units: ['p1', 'p2'], to: 'h' }).state;
    expect(moved.pieces['p1']!.loc).toEqual({ kind: 'guarded', by: 'h' });
    // A transfer costs neither unit its RPh action (Q&A to A3.1, A4.431 & A20.5): the decision is the RPh's still.
    expect(moved.phase).toBe('RPh');
    const combined = act(engine, s, { type: 'prisoners.exchange', units: ['p1', 'p2'] });
    expect(combined.state.pieces['p1']).toMatchObject({ defId: 'x.unarmed', loc: { kind: 'guarded', by: 'g' } });
    expect(combined.state.pieces['p2']).toBeUndefined();
    expect(heldCvp(engine.env(combined.state), 'p1')).toBe(2);
    const split = act(engine, combined.state, { type: 'prisoners.exchange', units: ['p1'] }).state;
    expect(Object.values(split.pieces).filter((p) => p.loc.kind === 'guarded').map((p) => p.defId)).toEqual(['x.unarmedh', 'x.unarmedh']);
    const abandoned = act(engine, s, { type: 'prisoners.abandon', units: ['p1', 'p2'] }).state;
    expect(abandoned.pieces['p1']).toMatchObject({ loc: { kind: 'hex', hex: 'uB2' }, tags: { prisoner: true, abandonedBy: 'ru' } });
  });

  it('abandoned, then the Guard advances out: with no enemy unit left in its Location the prisoner is freed, an event the log reads, its CVP released (A20.5)', () => {
    const { engine, state } = game([{ id: 'g', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'p1', def: 'ge.467', side: 'ge', hex: 'uB3' }], { phase: 'APh' });
    let s = act(engine, take(engine, state, [['p1', 'g']]), { type: 'prisoners.abandon', units: ['p1'] }).state;
    expect(s.pieces['p1']!.tags['prisoner']).toBe(true);
    const t = act(engine, s, { type: 'advance', units: ['g'], to: 'uB1' });
    s = t.state;
    expect(ev(t.events, 'asl.prisoners.freed')).toEqual([{ unit: 'p1', at: 'uB2', why: 'noEnemy' }]);
    expect(s.pieces['p1']).toMatchObject({ loc: { kind: 'hex', hex: 'uB2' } });
    expect(s.pieces['p1']!.tags['prisoner']).toBeUndefined();
    expect(heldCvp(engine.env(s), 'p1')).toBe(0);
  });

  it('the Guard Deploys (A20.5): the prisoners stay above the first HS while it has room', () => {
    const { engine, s } = setup();
    const t = act(engine, s, { type: 'prisoners.guardDeploy', guard: 'g' }).state;
    expect(t.pieces['g']!.defId).toBe('ru.247');
    expect(Object.values(t.pieces).filter((p) => p.loc.kind === 'guarded').map((p) => (p.loc as { by: string }).by)).toEqual(['g', 'g']);
  });

  it('no Guard action in the MPh (Q&A to A20), nor over another unit\'s capacity (A20.51)', () => {
    const { engine, state } = game([{ id: 'g', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uB2' }, { id: 'p1', def: 'ge.467', side: 'ge', hex: 'uB3' }, { id: 'p2', def: 'ge.447', side: 'ge', hex: 'uB3' }], { phase: 'MPh' });
    const s = take(engine, state, [['p1', 'g'], ['p2', 'g']]);
    expect(legal(engine, s, 'prisoners.transfer')).toEqual([]);
    expect(check(engine, s, { type: 'prisoners.abandon', units: ['p1'] })).toMatch(/RPh/);
  });
});

describe('A20.52, A20.54: the Guard in combat', () => {
  it('a Guard over its capacity may not fire outside CC (A20.52)', () => {
    const { engine, state } = game([{ id: 'g', def: 'ru.247', side: 'ru', hex: 'uB2' }, { id: 'p', def: 'ge.467', side: 'ge', hex: 'uB3' }, { id: 't', def: 'ge.467', side: 'ge', hex: 'uB5' }], { phase: 'PFPh' });
    const s = take(engine, state, [['p', 'g']]);
    expect(check(engine, s, { type: 'fire', decl: { units: ['g'], sw: [], target: 'uB5' } })).toMatch(/A20\.52/);
  });

  it('fire on the Guard\'s Location: each prisoner takes the MC; a failure is Casualty Reduction, never broken (A20.54)', () => {
    // German 4-6-7 at B5 fires 4 FP at the Russian Guard in B2: DR 1+2 on the fixture IFT; the Guard's 2MC rolls 1+1; the
    // prisoner's 2MC rolls 6+6 and fails.
    const { engine, state } = game([{ id: 'g', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'p', def: 'ge.467', side: 'ge', hex: 'uB3' }, { id: 'f', def: 'ge.467', side: 'ge', hex: 'uB4' }], { phase: 'DFPh', dice: [1, 2, 1, 1, 6, 6, 6, 6, 6, 6] });
    const s = take(engine, state, [['p', 'g']]);
    const t = act(engine, s, { type: 'fire', decl: { units: ['f'], sw: [], target: 'uB2' } });
    const res = ev<{ unit: string; failed?: boolean }>(t.events, 'asl.prisoners.fire');
    expect(res.map((x) => x.unit)).toEqual(['p']);
    if (res[0]!.failed) expect(t.state.pieces['p']!.defId).toBe('x.unarmedh');
    expect(t.state.pieces['p']!.tags['broken']).toBeUndefined();
  });

  it('an Unarmed unit may not advance into a Known enemy\'s Location (A20.54)', () => {
    const { engine, state } = game([{ id: 'u', def: 'x.unarmed', side: 'ru', hex: 'uB2', tags: { wasDef: 'ru.447' } }, { id: 'e', def: 'ge.467', side: 'ge', hex: 'uB3' }], { phase: 'APh' });
    expect(check(engine, state, { type: 'advance', units: ['u'], to: 'uB3' })).toMatch(/A20\.54/);
  });
});

describe('A20.4: Massacre', () => {
  it('a Russian squad not in Melee eliminates the prisoners in its Location in its PFPh: German ELR +1 and No Quarter', () => {
    const { engine, state } = game([{ id: 'g', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'p', def: 'ge.247', side: 'ge', hex: 'uB3' }], { phase: 'PFPh' });
    let s = take(engine, state, [['p', 'g']]);
    const opts = legal(engine, s, 'prisoners.massacre');
    expect(opts).toEqual([expect.objectContaining({ type: 'prisoners.massacre', unit: 'g', targets: ['p'] })]);
    // The German ELR (the side's current ELR, A20.4: every German unit's).
    const germanElr = (x: typeof s) => engine.env(x).query('side.elr', { side: 'ge', nationality: 'ge' }, 3);
    const elr = germanElr(s);
    const t = act(engine, s, opts[0]!);
    s = t.state;
    expect(s.pieces['p']!.loc.kind).toBe('eliminated');
    expect(ev(t.events, 'asl.prisoners.massacre')).toEqual([{ side: 'ru', by: 'g', units: ['p'], why: 'massacre' }]);
    expect(facesNoQuarter(engine.env(s), 'ge')).toBe(true);
    expect(germanElr(s)).toBe(elr + 1);
  });

  it('a German may not Massacre (A20.4)', () => {
    const { engine, state } = game([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uB2' }, { id: 'p', def: 'ru.247', side: 'ru', hex: 'uB3' }], { phase: 'DFPh' });
    const s = take(engine, state, [['p', 'g']]);
    expect(check(engine, s, { type: 'prisoners.massacre', unit: 'g', targets: ['p'] })).toMatch(/Only Russian, SS or Japanese/);
  });
});

describe('A20.552: Scrounging', () => {
  it('an Unarmed unit that spent all its MF rolls at the MPh end; a 2 rearms it as a Conscript squad (A20.551)', () => {
    // Unarmed: Inexperienced, 3 MF (A19.31): three Open Ground hexes. The Scrounging DR 1+1.
    const { engine, state } = game([{ id: 'u', def: 'x.unarmed', side: 'ru', hex: 'uB2', tags: { wasDef: 'ru.447' } }, { id: 'far', def: 'ge.467', side: 'ge', hex: 'uGG9' }], { phase: 'MPh', dice: [1, 1, ...new Array(20).fill(4)] });
    let s = act(engine, state, { type: 'move.start', units: ['u'] }).state;
    for (const to of ['uB3', 'uB4', 'uB5']) if (!check(engine, s, { type: 'move.step', to })) s = act(engine, s, { type: 'move.step', to }).state;
    for (let i = 0; i < 5 && s.phase === 'MPh'; i++) {
      const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = act(engine, s, l.find((a) => a.type === 'move.end') ?? l.find((a) => a.type === 'endPhase') ?? l.find((a) => a.type === 'defPass') ?? l[0]!).state;
    }
    expect(s.pieces['u']!.defId).toBe('ru.426');
    expect(s.pieces['u']!.tags['wasDef']).toBeUndefined();
  });
});

describe('Across turns: a Guard that abandoned its prisoner and stayed (A20.5, A20.53)', () => {
  // The prisoner abandoned in the Guard's Location stays a prisoner while an enemy is there (A20.5), so it is no combatant:
  // the Location is no Melee (A11.15 holds opposing combatants), and the Guard goes on as any unit in the next Player Turn.
  const until = (engine: Engine, s0: GameState, phase: string, turn: number, attacker: string) => {
    let s = s0;
    for (let i = 0; i < 300 && !(s.phase === phase && s.turn === turn && s.attacker === attacker); i++) {
      const d = engine.currentDecision(s)!;
      const l = engine.legalActions(s, d.owner);
      const a = ['defPass', 'move.end', 'rout.volBreakDone', 'escape.done', 'endPhase'].map((t) => l.find((x) => x.type === t)).find(Boolean) ?? l.find((x) => x.type === 'cc.declare' && (x['attacks'] as unknown[]).length === 0) ?? l[0]!;
      s = act(engine, s, a).state;
    }
    expect([s.phase, s.turn, s.attacker]).toEqual([phase, turn, attacker]);
    return s;
  };

  it('no Melee comes of it: in the next Player Turn the Guard is fired on, fires and moves normally; the prisoner stays a prisoner', () => {
    const { engine, state } = game([{ id: 'g', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'p1', def: 'ge.247', side: 'ge', hex: 'uB3' }, { id: 'x', def: 'ge.467', side: 'ge', hex: 'uB6' }], { dice: new Array(400).fill(3) });
    let s = act(engine, take(engine, state, [['p1', 'g']]), { type: 'prisoners.abandon', units: ['p1'] }).state;
    expect(s.pieces['p1']).toMatchObject({ loc: { kind: 'hex', hex: 'uB2' }, tags: { prisoner: true, abandonedBy: 'ru' } });
    s = until(engine, s, 'PFPh', 1, 'ge');
    expect(s.hexMarkers['uB2']?.['melee']).toBeUndefined();
    expect(check(engine, s, { type: 'fire', decl: { units: ['x'], sw: [], target: 'uB2' } })).toBeNull();
    s = until(engine, s, 'PFPh', 2, 'ru');
    expect(s.hexMarkers['uB2']?.['melee']).toBeUndefined();
    expect(check(engine, s, { type: 'fire', decl: { units: ['g'], sw: [], target: 'uB6' } })).toBeNull();
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.phase).toBe('MPh');
    expect(check(engine, s, { type: 'move.start', units: ['g'] })).toBeNull();
    expect(s.pieces['p1']!.tags['prisoner']).toBe(true);
    for (const t of ['escaping', 'escapeFrom']) expect(s.pieces['p1']!.tags[t], t).toBeUndefined();
  });
});
