import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, capture, heldCvp, piecesModule, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { playerTurnLeftovers } from '../../src/common/tagLifecycle';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Escape (ASLRB A20.55, A11.33, A20.551). Board u is Open Ground; the Germans are the ATTACKER and hold Russian prisoners
 * in uO5 above a German Guard. Fixture Kill Numbers: 1:2 is 4, 1:1 is 5.
 */

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };
const testModule: RuleModule = {
  id: 'test.escape',
  install(r) {
    r.action<Action & { unit: string; guard: string }>({ type: 'test.capture', decisionKinds: ['phase'], resolve: (ctx: Ctx, a) => capture(ctx, a.unit, a.guard, 'cc') });
  },
};
function game(pieces: PieceSpec[], prisoners: [string, string][], dice: number[]) {
  const g = makeEngine({ board: 'u', scenario: GE_RU, modules: ASL, extra: [testModule], startPhase: 'APh', pieces, dice });
  let s = g.state;
  for (const [unit, guard] of prisoners) s = act(g.engine, s, { type: 'test.capture', unit, guard }).state;
  return { engine: g.engine, state: act(g.engine, s, { type: 'endPhase' }).state };
}
const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => engine.validate(s, { side: engine.currentDecision(s)!.owner, decisionId: engine.currentDecision(s)!.id, ...a } as never);

describe('A20.55: escape', () => {
  it('a broken Guard: the NTC, the Guard first, the escapers attack first; the Guard eliminated, they are free, one rearmed (A20.551)', () => {
    const { engine, state } = game(
      [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uO5', tags: { broken: true } }, { id: 'p1', def: 'ru.447', side: 'ru', hex: 'uO6' }, { id: 'p2', def: 'ru.447', side: 'ru', hex: 'uO6' }, { id: 'p3', def: 'ru.447', side: 'ru', hex: 'uO6' }],
      [['p1', 'g'], ['p2', 'g'], ['p3', 'g']],
      [1, 1, 1, 2, 6, 6, 1, 1, ...new Array(40).fill(6)],
    );
    expect(state.phase).toBe('CCPh');
    let s = state;
    for (let i = 0; i < 5 && engine.currentDecision(s)?.kind !== 'asl.escape'; i++) {
      const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = act(engine, s, l.find((a) => a.type === 'cc.chooseHex' || a.type === 'cc.announced' || a.type === 'cc.arranged')!).state;
    }
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'asl.escape', owner: 'ru', data: { step: 'ntc' } });
    let t = act(engine, s, { type: 'escape.try', unit: 'p1' });
    expect(ev(t.events, 'asl.escape.ntc')).toEqual([{ unit: 'p1', dr: [1, 1], drm: 0, morale: 6, passed: true }]);
    t = act(engine, t.state, { type: 'escape.try', unit: 'p2' });
    t = act(engine, t.state, { type: 'escape.try', unit: 'p3' });
    // 6+6 > 6: p3 goes back above its Guard, not involved at all.
    expect(t.state.pieces['p3']!.loc).toEqual({ kind: 'guarded', by: 'g' });
    s = t.state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'asl.escape', data: { step: 'attack' } });
    const opts = engine.legalActions(s, 'ru').filter((a) => a.type === 'escape.attack');
    expect(opts.map((a) => [a['attackers'], a['targets']])).toEqual([[['p1', 'p2'], ['g']]]);
    // 2 FP vs the broken 4-6-7's 4: 1:2, Kill 4; -2 vs broken: 1+1-2 = 0.
    t = act(engine, s, { type: 'escape.attack', attackers: ['p1', 'p2'], targets: ['g'] });
    s = t.state;
    expect(s.pieces['g']!.loc.kind).toBe('eliminated');
    // A20.551: one attacking Unarmed unit of equal or smaller size rearmed for the armed squad eliminated.
    expect(ev<{ unit: string; to: string }>(t.events, 'asl.prisoners.rearmed').map((x) => [x.unit, x.to])).toEqual([['p1', 'ru.426']]);
    // Play the CCPh out: no enemy left, the escapers are free; p3, its Guard gone, is free too.
    for (let i = 0; i < 20 && s.phase === 'CCPh'; i++) {
      const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = act(engine, s, l.find((a) => a.type === 'escape.done' || a.type === 'cc.announced' || a.type === 'cc.arranged') ?? l.find((a) => a.type === 'cc.declare' && (a['attacks'] as unknown[]).length === 0) ?? l[0]!).state;
    }
    for (const u of ['p2', 'p3']) expect(s.pieces[u]).toMatchObject({ defId: 'x.unarmed', loc: { kind: 'hex', hex: 'uO5' } });
    for (const u of ['p1', 'p2', 'p3']) expect(heldCvp(engine.env(s), u)).toBe(0);
    expect(playerTurnLeftovers(s).filter((x) => /escap/.test(x))).toEqual([]);
  });

  it('an escape attack that leaves the Guard alive makes a Melee that lasts into the next Player Turn ("Once Melee exists with a Guard", A20.55)', () => {
    const { engine, state } = game([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uO5', tags: { broken: true } }, { id: 'p1', def: 'ru.447', side: 'ru', hex: 'uO6' }], [['p1', 'g']], [1, 1, ...new Array(200).fill(6)]);
    let s = state;
    const pick = (types: string[]) => {
      const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
      return types.map((t) => l.find((a) => a.type === t)).find(Boolean) ?? l.find((a) => a.type === 'cc.declare' && (a['attacks'] as unknown[]).length === 0) ?? l[0]!;
    };
    for (let i = 0; i < 5 && engine.currentDecision(s)?.kind !== 'asl.escape'; i++) s = act(engine, s, pick(['cc.chooseHex', 'cc.announced', 'cc.arranged'])).state;
    s = act(engine, s, { type: 'escape.try', unit: 'p1' }).state;
    // 6+6 misses the broken Guard.
    s = act(engine, s, { type: 'escape.attack', attackers: ['p1'], targets: ['g'] }).state;
    for (let i = 0; i < 20 && s.phase === 'CCPh'; i++) s = act(engine, s, pick(['escape.done', 'cc.announced', 'cc.arranged'])).state;
    expect(s.pieces['p1']).toMatchObject({ loc: { kind: 'hex', hex: 'uO5' }, tags: { prisoner: true } });
    expect(s.hexMarkers['uO5']?.['melee']).toBe(true);
    for (let i = 0; i < 40 && s.phase !== 'MPh'; i++) s = act(engine, s, pick(['rally.done', 'endPhase'])).state;
    expect(s.hexMarkers['uO5']?.['melee']).toBe(true);
  });

  it('an escaper must attack its Guard first, or with it (A20.55)', () => {
    const { engine, state } = game(
      [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uO5', tags: { broken: true } }, { id: 'h', def: 'ge.247', side: 'ge', hex: 'uO5' }, { id: 'p1', def: 'ru.447', side: 'ru', hex: 'uO6' }],
      [['p1', 'g']],
      [1, 1, ...new Array(40).fill(6)],
    );
    let s = state;
    for (let i = 0; i < 5 && engine.currentDecision(s)?.kind !== 'asl.escape'; i++) {
      const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = act(engine, s, l.find((a) => a.type === 'cc.chooseHex' || a.type === 'cc.announced' || a.type === 'cc.arranged')!).state;
    }
    s = act(engine, s, { type: 'escape.try', unit: 'p1' }).state;
    expect(check(engine, s, { type: 'escape.attack', attackers: ['p1'], targets: ['h'] })).toMatch(/Guard .* first/);
    expect(check(engine, s, { type: 'escape.attack', attackers: ['p1'], targets: ['g', 'h'] })).toBeNull();
  });

  it('no escape while the Guard is Good Order and there is no Melee (A20.55)', () => {
    const { engine, state } = game([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uO5' }, { id: 'p1', def: 'ru.447', side: 'ru', hex: 'uO6' }], [['p1', 'g']], new Array(40).fill(6));
    expect(engine.currentDecision(state)?.kind).not.toBe('asl.escape');
    expect(state.pieces['p1']!.loc).toEqual({ kind: 'guarded', by: 'g' });
  });
});

describe('Across turns: an escape played into the next Player Turn (A20.55, A20.551)', () => {
  it('the escaper rearmed moves and fires as any unit; nothing of the escape is left', () => {
    const { engine, state } = game(
      [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uO5', tags: { broken: true } }, { id: 'p1', def: 'ru.447', side: 'ru', hex: 'uO6' }, { id: 'p2', def: 'ru.447', side: 'ru', hex: 'uO6' }, { id: 'e', def: 'ge.447', side: 'ge', hex: 'uO1' }],
      [['p1', 'g'], ['p2', 'g']],
      [1, 1, 1, 2, 1, 1, ...new Array(300).fill(4)],
    );
    let s = state;
    for (let i = 0; i < 400 && !(s.attacker === 'ru' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      const l = engine.legalActions(s, d.owner);
      const a = ['escape.try', 'escape.attack', 'defPass', 'move.end', 'endPhase', 'rally.done', 'rout.volBreakDone', 'advance.done', 'cc.arranged', 'cc.announced', 'cc.stay', 'escape.done', 'prisoners.chooseGuard'].map((t) => l.find((x) => x.type === t)).find(Boolean) ?? l.find((x) => x.type === 'cc.declare' && (x['attacks'] as unknown[]).length === 0) ?? l[0]!;
      s = act(engine, s, a).state;
    }
    expect(s.pieces['g']!.loc.kind).toBe('eliminated');
    expect(s.pieces['p1']).toMatchObject({ defId: 'ru.426', loc: { kind: 'hex', hex: 'uO5' } });
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'move.start' && (a['units'] as string[]).includes('p1'))).toBe(true);
    for (const p of Object.values(s.pieces)) for (const t of ['escaping', 'escapeFrom', 'prisoner']) expect(p.tags[t], `${p.id} ${t}`).toBeUndefined();
  });
});
