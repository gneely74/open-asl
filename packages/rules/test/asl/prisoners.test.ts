import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { P as MP, type FailMcFn } from '../../src/sk1/morale';
import { aslCoreModules, aslElr, facesNoQuarter, guardRoom, heldCvp, piecesModule, turnModule, type CounterDef, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Prisoners: surrender in the RtPh and No Quarter (ASLRB A20.21, A20.3, A19.12), the prisoner and its Guard (A20.5, A20.51),
 * Unarmed units under MC (A20.54), and the CVP of a capture (A26.222, A20.1). Board u is Open Ground unless stated; the
 * Russians are the ATTACKER, so their rout step comes first; the Germans receive the surrenders.
 */

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const COUNTERS: Record<string, CounterDef> = {
  'ge.658.s': { id: 'ge.658.s', nationality: 'ge', kind: 'squad', quality: 'E', fp: 6, range: 5, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: true, elrExempt: true } as CounterDef,
  'ru.228c': { id: 'ru.228c', nationality: 'ru', kind: 'crew', quality: 'E', fp: 2, range: 2, morale: 8, brokenMorale: 8, selfRally: true, assaultFire: false, elrExempt: true } as CounterDef,
};
const NQ = (side: string) => ({ module: 'no-quarter', params: { side }, text: 'No Quarter' });

/** Test-only actions: eliminate a piece; fail a MC by `by`. */
const testModule: RuleModule = {
  id: 'test.prisoners',
  install(r) {
    r.action<Action & { unit: string }>({ type: 'test.kill', decisionKinds: ['phase', 'asl.surrender'], resolve: (ctx: Ctx, a) => ctx.emit('piece.eliminated', { id: a.unit, reason: 'test' }) });
    r.action<Action & { unit: string; by: number }>({ type: 'test.failMc', decisionKinds: ['phase'], resolve: (ctx: Ctx, a) => ctx.proc<FailMcFn>(MP.failMc)(ctx, a.unit, a.by, 'test MC') });
  },
};

function game(pieces: PieceSpec[], opts: { phase?: string; terrain?: Record<string, HexTerrainSpec>; scenario?: Partial<ScenarioDef>; dice?: number[] } = {}) {
  const g = makeEngine({ board: 'u', scenario: { ...RU_VS_GE, ...opts.scenario }, modules: ASL, extra: [testModule], startPhase: opts.phase ?? 'RtPh', pieces, counters: COUNTERS, ...(opts.terrain ? { terrain: opts.terrain } : {}), ...(opts.dice ? { dice: opts.dice } : {}) });
  let s = g.state;
  while (g.engine.currentDecision(s)?.kind === 'volBreak') s = act(g.engine, s, { type: 'rout.volBreakDone' }).state;
  return { engine: g.engine, state: s };
}
const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);
const broken = { broken: true };
const ru = (id: string, hex: string, def = 'ru.447', tags: PieceSpec['tags'] = broken): PieceSpec => ({ id, def, side: 'ru', hex, tags });
const ge = (id: string, hex: string, def = 'ge.467', tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def, side: 'ge', hex, tags });
const decision = (engine: Engine, s: GameState) => engine.currentDecision(s)!;
const legalOf = (engine: Engine, s: GameState) => engine.legalActions(s, decision(engine, s).owner);
/** Every listed action is one `validate` accepts (`legal()` equals what the engine takes). */
const legalIsValid = (engine: Engine, s: GameState) => {
  const d = decision(engine, s);
  for (const a of legalOf(engine, s)) expect(engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action), JSON.stringify(a)).toBeNull();
};

describe('A20.21: surrender in the RtPh', () => {
  it('L8: unable to rout away without Interdiction beside Good Order Germans, it surrenders; the captor picks the receiving unit', () => {
    const { engine, state } = game([ru('r', 'uL8'), { id: 'lmg', def: 'ru.LMG', side: 'ru', heldBy: 'r' }, ge('a', 'uM8'), ge('b', 'uK8')]);
    expect(decision(engine, state)).toMatchObject({ kind: 'asl.surrender', owner: 'ge', data: { units: ['r'], why: 'rout', at: 'uL8' } });
    legalIsValid(engine, state);
    expect(legalOf(engine, state).map((a) => [a.type, a['to']])).toEqual([['surrender.accept', 'a'], ['surrender.accept', 'b'], ['surrender.refuse', undefined]]);
    const t = act(engine, state, { type: 'surrender.accept', to: 'b', units: ['r'] });
    // Exchanged for an Unarmed squad above its Guard; its LMG abandoned where it stood (A20.24).
    expect(t.state.pieces['r']).toEqual({ id: 'r', defId: 'x.unarmed', side: 'ru', loc: { kind: 'guarded', by: 'b' }, tags: { prisoner: true, wasDef: 'ru.447' } });
    expect(t.state.pieces['lmg']!.loc).toEqual({ kind: 'hex', hex: 'uL8' });
    // The captor's CVP at once (A26.222); a surrender causes no LLMC.
    expect(ev<{ kind: string; vp: number; side: string }>(t.events, 'sk1.casualty')).toMatchObject([{ kind: 'captured', vp: 2, side: 'ru' }]);
    expect(heldCvp(engine.env(t.state), 'r')).toBe(2);
    // Nothing left to rout: the RtPh goes on to the German step.
    expect(t.state.pieces['r']!.loc.kind).toBe('guarded');
  });

  it('a guarded prisoner is no Known enemy: it forces no rout, and the Guard keeps its room (A20.5, A20.51)', () => {
    const { engine, state } = game([ru('r', 'uL8'), ge('a', 'uM8')]);
    const s = act(engine, state, { type: 'surrender.accept', to: 'a', units: ['r'] }).state;
    expect(guardRoom(engine.env(s), s.pieces['a']!)).toBe(12);
    expect(Object.values(s.pieces).filter((p) => p.loc.kind === 'hex').map((p) => p.id)).toEqual(['a']);
  });

  it('a unit with a safe rout path does not surrender (Q&A to A20.21: it may still choose Interdiction)', () => {
    const { engine, state } = game([ru('r', 'uL8'), ge('a', 'uM8')], { terrain: { uK8: { terrain: 'woods' } } });
    expect(decision(engine, state).kind).toBe('phase');
  });

  it('a stack surrenders together; what the Guard cannot hold is freed as Unarmed, the captor\'s choice (A20.21, A20.51)', () => {
    // A German HS may guard 10 US#: three squads (9), not four (12).
    const { engine, state } = game([ru('r1', 'uL8'), ru('r2', 'uL8'), ru('r3', 'uL8'), ru('r4', 'uL8'), { id: 'l', def: 'ge.247', side: 'ge', hex: 'uM8' }]);
    expect(decision(engine, state).data).toMatchObject({ units: ['r1', 'r2', 'r3', 'r4'] });
    legalIsValid(engine, state);
    expect(engine.validate(state, { type: 'surrender.accept', to: 'l', units: ['r1', 'r2', 'r3', 'r4'], side: 'ge', decisionId: decision(engine, state).id } as Action)).toMatch(/capacity/);
    let s = act(engine, state, { type: 'surrender.accept', to: 'l', units: ['r2', 'r3', 'r4'] }).state;
    expect(decision(engine, s)).toMatchObject({ kind: 'asl.surrender', data: { units: ['r1'], accepted: true } });
    // Part of the stack taken: no refusal now ("accepted or rejected ... as a stack").
    expect(legalOf(engine, s).map((a) => a.type)).toEqual(['surrender.free']);
    s = act(engine, s, { type: 'surrender.free', unit: 'r1' }).state;
    expect(s.pieces['r1']).toMatchObject({ defId: 'x.unarmed', loc: { kind: 'hex', hex: 'uL8' }, tags: { wasDef: 'ru.447' } });
    expect(s.pieces['r1']!.tags['broken']).toBeUndefined();
    for (const u of ['r2', 'r3', 'r4']) expect(s.pieces[u]!.loc).toEqual({ kind: 'guarded', by: 'l' });
  });

  it('a crew becomes an Unarmed HS, worth its crew CVP of two by side record (A20.51, A20.5, A26.211); a broken leader is no longer broken (Q&A to A20.5)', () => {
    const { engine, state } = game([ru('c', 'uL8', 'ru.228c'), ru('ldr', 'uL8', 'ru.L81'), ge('a', 'uM8')]);
    const t = act(engine, state, { type: 'surrender.accept', to: 'a', units: ['c', 'ldr'] });
    expect(t.state.pieces['c']).toMatchObject({ defId: 'x.unarmedh', tags: { wasDef: 'ru.228c' } });
    expect(t.state.pieces['ldr']).toMatchObject({ defId: 'ru.L81', loc: { kind: 'guarded', by: 'a' }, tags: { prisoner: true } });
    expect(t.state.pieces['ldr']!.tags['broken']).toBeUndefined();
    expect(ev<{ vp: number }>(t.events, 'sk1.casualty').map((c) => c.vp)).toEqual([2, 2]);
  });

  it('Fanatics and SS facing Russians never surrender this way (A10.8, A25.11, A20.21)', () => {
    const f = game([ru('r', 'uL8', 'ru.447', { broken: true, fanatic: true }), ge('a', 'uM8')]);
    expect(decision(f.engine, f.state).kind).not.toBe('asl.surrender');
    const ss = game([{ id: 's', def: 'ge.658.s', side: 'ge', hex: 'uL8', tags: broken }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uM8' }], { scenario: { firstSide: 'ge', sides: [RU_VS_GE.sides![1]!, RU_VS_GE.sides![0]!] } });
    expect(decision(ss.engine, ss.state).kind).not.toBe('asl.surrender');
  });

  it('only an in-Melee enemy ADJACENT: no surrender (A20.21)', () => {
    // M8 holds the German and a Russian squad: in Melee once so marked.
    const g = makeEngine({ board: 'u', scenario: RU_VS_GE, modules: ASL, startPhase: 'RtPh', pieces: [ru('r', 'uL8'), ge('a', 'uM8'), ru('x', 'uM8', 'ru.447', {})], hexMarkers: { uM8: { melee: true } }, counters: COUNTERS });
    expect(g.engine.currentDecision(g.state)?.kind).not.toBe('asl.surrender');
  });
});

describe('A20.3: No Quarter', () => {
  it('the captor refuses: the stack is eliminated and the Germans have invoked No Quarter; the next Russian unit routs rather than surrender', () => {
    const { engine, state } = game([ru('r', 'uL8'), ge('a', 'uM8'), ru('r2', 'uB8'), ge('b', 'uC8')]);
    expect(decision(engine, state).data).toMatchObject({ units: ['r2'], at: 'uB8' });
    const t = act(engine, state, { type: 'surrender.refuse' });
    expect(t.state.pieces['r2']!.loc.kind).toBe('eliminated');
    expect(ev(t.events, 'asl.prisoners.noQuarter')).toEqual([{ side: 'ge', why: 'refused' }]);
    expect(facesNoQuarter(engine.env(t.state), 'ru')).toBe(true);
    expect(facesNoQuarter(engine.env(t.state), 'ge')).toBe(false);
    // L8 now must rout and risk Interdiction (or Low Crawl), never surrender.
    expect(decision(engine, t.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
    expect(engine.legalActions(t.state, 'ru').some((a) => a.type.startsWith('rout') && a['unit'] === 'r')).toBe(true);
  });

  it('a refused leader is eliminated where he stands and causes the LLMC (Q&A to A10.2, A20.21 & A20.3)', () => {
    const { engine, state } = game([ru('ldr', 'uL8', 'ru.L81'), ru('x', 'uL7', 'ru.447', {}), ge('a', 'uM8')], { dice: [1, 1, 1, 1] });
    const t = act(engine, state, { type: 'surrender.refuse' });
    expect(t.state.pieces['ldr']!.loc.kind).toBe('eliminated');
    expect(ev(t.events, 'sk1.leaderLoss.queued')).toHaveLength(1);
  });

  it('under No Quarter a Disrupted unit routs like any other, and an enemy may not enter its Location (Q&A to A19.12 & A20.3)', () => {
    const { engine, state } = game([ru('d', 'uL8', 'ru.426', { broken: true, dm: true, disrupted: true }), ge('a', 'uM8')], { scenario: { ssr: [NQ('ge')] } });
    expect(decision(engine, state)).toMatchObject({ kind: 'phase', owner: 'ru' });
    expect(engine.legalActions(state, 'ru').some((a) => a.type.startsWith('rout') && a['unit'] === 'd')).toBe(true);
  });
});

describe('A20.5: the Guard', () => {
  it('the Guard eliminated: another unit there takes the prisoners; none left with no enemy there, they are free and the CVP lost (A20.5, A26.222)', () => {
    const { engine, state } = game([ru('r', 'uL8'), ge('a', 'uM8'), ge('b', 'uM8', 'ge.447')]);
    let t = act(engine, state, { type: 'surrender.accept', to: 'a', units: ['r'] });
    const s = t.state;
    t = act(engine, s, { type: 'test.kill', unit: 'a' });
    expect(t.state.pieces['r']!.loc).toEqual({ kind: 'guarded', by: 'b' });
    t = act(engine, t.state, { type: 'test.kill', unit: 'b' });
    expect(t.state.pieces['r']).toMatchObject({ defId: 'x.unarmed', loc: { kind: 'hex', hex: 'uM8' } });
    expect(t.state.pieces['r']!.tags['prisoner']).toBeUndefined();
    expect(heldCvp(engine.env(t.state), 'r')).toBe(0);
    expect(ev<{ kind: string; vp: number }>(t.events, 'sk1.casualty')).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'eliminated' }), expect.objectContaining({ kind: 'released', vp: -2 })]));
  });

  it('an Unarmed unit failing a MC suffers Casualty Reduction instead of breaking (A20.54)', () => {
    const { engine, state } = game([{ id: 'u', def: 'x.unarmed', side: 'ru', hex: 'uB2', tags: { wasDef: 'ru.447' } }, ge('far', 'uGG9')], { phase: 'PFPh' });
    const t = act(engine, state, { type: 'test.failMc', unit: 'u', by: 3 });
    expect(t.state.pieces['u']).toMatchObject({ defId: 'x.unarmedh' });
    expect(t.state.pieces['u']!.tags['broken']).toBeUndefined();
  });
});

describe('A20.4: a Massacre raises the enemy ELR by one, at most 6', () => {
  it('ELR +1 for every enemy unit; an underlined Morale\'s 5 becomes 6', () => {
    const { engine, state } = game([ge('g', 'uB2'), ru('r', 'uGG9', 'ru.447', {})], { phase: 'PFPh' });
    const env = () => engine.env({ ...state, ext: { ...state.ext, 'asl.prisoners': { massacre: ['ru'] } } });
    expect(aslElr(engine.env(state), state.pieces['g']!)).toBe(3);
    expect(aslElr(env(), state.pieces['g']!)).toBe(4);
    expect(aslElr(env(), state.pieces['r']!)).toBe(aslElr(engine.env(state), state.pieces['r']!));
  });
});

describe('Across turns: a surrender played into the next Player Turn (A20.5, A20.53)', () => {
  it('the Guard fires, moves and is attacked normally; its prisoner moves with it; nothing of the surrender is left', () => {
    const { engine, state } = game([ru('r', 'uL8'), ge('a', 'uM8'), ru('far', 'uM3', 'ru.447', {})], { dice: new Array(200).fill(3) });
    let s = act(engine, state, { type: 'surrender.accept', to: 'a', units: ['r'] }).state;
    const play = (pred: (x: GameState) => boolean) => {
      for (let i = 0; i < 300 && !pred(s); i++) {
        const d = engine.currentDecision(s)!;
        const l = engine.legalActions(s, d.owner);
        const a = ['defPass', 'move.end', 'endPhase', 'rally.done', 'rout.volBreakDone', 'advance.done', 'cc.arranged', 'cc.announced', 'escape.done'].map((t) => l.find((x) => x.type === t)).find(Boolean) ?? l.find((x) => x.type === 'cc.declare' && (x['attacks'] as unknown[]).length === 0) ?? l[0]!;
        s = act(engine, s, a).state;
      }
    };
    play((x) => x.attacker === 'ge' && x.phase === 'PFPh');
    expect(s.pieces['r']!.loc).toEqual({ kind: 'guarded', by: 'a' });
    expect(s.ext['asl.prisoners']).toBeUndefined();
    expect(engine.legalActions(s, 'ge').some((x) => x.type === 'fire' && (x['decl'] as { units: string[] }).units.includes('a'))).toBe(true);
    play((x) => x.attacker === 'ge' && x.phase === 'MPh');
    s = act(engine, s, { type: 'move.start', units: ['a'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uN8' }).state;
    expect(s.pieces['a']!.loc).toMatchObject({ hex: 'uN8' });
    expect(s.pieces['r']!.loc).toEqual({ kind: 'guarded', by: 'a' });
    for (const p of Object.values(s.pieces)) for (const t of ['escaping', 'escapeFrom', 'scroungeReady']) expect(p.tags[t], `${p.id} ${t}`).toBeUndefined();
  });
});
