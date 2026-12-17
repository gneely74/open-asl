import { describe, expect, it } from 'vitest';
import type { Action, Ctx, GameEvent, GameState, RuleModule } from '@asl/engine';
import { COMMISSAR_MUST_RALLY, aslCoreModules, commissarCandidates, commissarSetupIllegal, commissarSubIllegal, commissarModule, goBerserk, isCommissar, lendsLeadershipTo, piecesModule, turnModule, type CounterDef, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { P as MP, eliminate, type FlushFn } from '../../src/sk1/morale';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * The full ASL Commissar (ASLRB A25.22–A25.224) on his own counters. Russians in the stone building uJ3; a German 4-6-7 in
 * uK5 fires at them (the fixture IFT's 4 column: DR 2 +3 TEM is 5, a NMC).
 */

const SK = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL = [...SK, ...aslCoreModules];
const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
const GE_RU: Partial<ScenarioDef> = { ...RU_GE, firstSide: 'ge' };
const leader = (id: string, morale: number, leadership: number, extra: Record<string, unknown> = {}) =>
  ({ id, nationality: 'ru', kind: 'leader', morale, brokenMorale: morale, leadership, selfRally: true, ...extra }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  'ru.L100c': leader('ru.L100c', 10, 0, { commissar: true }),
  'ru.L90c': leader('ru.L90c', 9, 0, { commissar: true }),
  'ru.L8p1c': leader('ru.L8p1c', 8, 1, { commissar: true }),
  'ru.L102': leader('ru.L102', 10, -2, { elrReplacement: 'ru.L92' }),
  'ru.L92': leader('ru.L92', 9, -2, { elrReplacement: 'ru.L91' }),
  'ru.L91': leader('ru.L91', 9, -1, { elrReplacement: 'ru.L81' }),
  'ru.L81': leader('ru.L81', 8, -1, { elrReplacement: 'ru.L80' }),
  'ru.L80': leader('ru.L80', 8, 0, { elrReplacement: 'ru.L70' }),
  'ru.L70': leader('ru.L70', 7, 0, { elrReplacement: 'ru.L61' }),
  'ru.L61': leader('ru.L61', 6, 1),
  'ru.hero': leader('ru.hero', 9, 0, { hero: { fp: 1, range: 4 } }),
  // A Morale 10 squad, and an underscored squad and HS (no Russian counter is underscored: Q&A [Bruce Probst] to A25.222).
  'ru.6510': { id: 'ru.6510', nationality: 'ru', kind: 'squad', quality: 'E', fp: 6, range: 5, morale: 10, brokenMorale: 10, selfRally: false, assaultFire: false, elrExempt: false, reducesTo: 'ru.247' } as CounterDef,
  'ru.u48': { id: 'ru.u48', nationality: 'ru', kind: 'squad', quality: 'E', fp: 4, range: 4, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true, reducesTo: 'ru.u28h' } as CounterDef,
  'ru.u28h': { id: 'ru.u28h', nationality: 'ru', kind: 'hs', quality: 'E', fp: 2, range: 4, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: true } as CounterDef,
  'ru.226': { id: 'ru.226', nationality: 'ru', kind: 'hs', quality: 'C', fp: 2, range: 2, morale: 6, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false } as CounterDef,
  'ru.237': { id: 'ru.237', nationality: 'ru', kind: 'hs', quality: '1', fp: 2, range: 3, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false, elrReplacement: 'ru.226' } as CounterDef,
  'ru.228c': { id: 'ru.228c', nationality: 'ru', kind: 'crew', quality: 'E', fp: 2, range: 2, morale: 8, brokenMorale: 8, selfRally: true, assaultFire: false, elrExempt: true } as CounterDef,
  'ru.447': { id: 'ru.447', nationality: 'ru', kind: 'squad', quality: '1', fp: 4, range: 4, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false, reducesTo: 'ru.237', elrReplacement: 'ru.426' } as CounterDef,
};
const TERRAIN: Record<string, HexTerrainSpec> = { uJ3: { terrain: 'building-stone' }, uK5: { terrain: 'building-stone' } };

/** Test-only: a unit is eliminated "by ... any other cause" (A10.2), and the Leader Loss checks are made. */
const testKill: RuleModule = {
  id: 'test.kill',
  install(r) {
    r.action<Action & { unit: string }>({
      type: 'test.kill',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        eliminate(ctx, a.unit, 'test');
        ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      },
    });
    r.action<Action & { unit: string }>({
      type: 'test.berserk',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        goBerserk(ctx, a.unit, 'test');
        ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      },
    });
  },
};

function game(pieces: PieceSpec[], opts: { asl?: boolean; dice?: number[]; startPhase?: string; scenario?: Partial<ScenarioDef>; extra?: RuleModule[] } = {}) {
  // Full ASL rolls the Wind Change DR as the RPh begins (B25.65): a 7 changes nothing; the Starter Kit rolls none.
  const wind = opts.asl !== false && opts.startPhase === 'RPh' ? [3, 4] : [];
  return makeEngine({ board: 'u', terrain: TERRAIN, scenario: opts.scenario ?? RU_GE, modules: opts.asl === false ? SK : ASL, extra: [testKill, ...(opts.extra ?? [])], startPhase: opts.startPhase ?? 'DFPh', pieces, counters: COUNTERS, ...(opts.dice ? { dice: [...wind, ...opts.dice] } : {}) });
}
type Check = { unit: string; reason: string; final: number; target: number; outcome: string; kind: string; drm: number; explain?: { id: string; label: string }[] };
const checks = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.check').map((e) => e.payload as Check);
const fireAtJ3 = { type: 'fire', decl: { units: ['g1'], sw: [], target: 'uJ3' } };
const G1: PieceSpec = { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' };
const morale = (s: GameState, engine: ReturnType<typeof game>['engine'], unit: string) => engine.env(s).query('unit.morale', { unit }, 0);
const tag = (s: GameState, id: string, t: GameState['pieces'][string]['tags']): GameState => ({ ...s, pieces: { ...s.pieces, [id]: { ...s.pieces[id]!, tags: { ...s.pieces[id]!.tags, ...t } } } });

describe('A25.22: the Commissar counters', () => {
  it('a Commissar counter is a Commissar (`unit.commissar`); a plain leader is not; the Starter Kit answers the card\'s SSR only', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 'l', def: 'ru.L80', side: 'ru', hex: 'uJ3' }, G1]);
    const env = engine.env(state);
    expect([isCommissar(env, state.pieces['c']!), isCommissar(env, state.pieces['l']!)]).toEqual([true, false]);
    const sk = makeEngine({ board: 'u', scenario: { ...RU_GE, ssr: [{ module: 'commissar', params: { side: 'ru', leaders: { 'ru.L61': { morale: 10, leadership: 0 } } }, text: 'SSR' }] }, extra: [commissarModule], startPhase: 'RPh', counters: COUNTERS, pieces: [{ id: 'k', def: 'ru.L61', side: 'ru', hex: 'uJ3' }, { id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, G1] });
    const skEnv = sk.engine.env(sk.state);
    expect([isCommissar(skEnv, sk.state.pieces['k']!), isCommissar(skEnv, sk.state.pieces['c']!)]).toEqual([true, false]);
  });
});

describe('A25.221: +1 Morale in his Location', () => {
  const pieces: PieceSpec[] = [
    { id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' },
    { id: 'c2', def: 'ru.L8p1c', side: 'ru', hex: 'uJ3' },
    { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ3' },
    { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' },
    { id: 'b', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } },
    { id: 'ten', def: 'ru.6510', side: 'ru', hex: 'uJ3' },
    { id: 'away', def: 'ru.447', side: 'ru', hex: 'uK4' },
    G1,
  ];

  it('every other friendly Infantry unit there, broken too, gains one; not a Commissar, not a Morale 10 unit, nobody elsewhere', () => {
    const { engine, state } = game(pieces);
    expect(['c', 'c2', 'l', 's', 'b', 'ten', 'away'].map((u) => morale(state, engine, u))).toEqual([9, 8, 10, 8, 8, 10, 7]);
    // The Starter Kit has no Commissar counter rules.
    const sk = game(pieces, { asl: false });
    expect(['l', 's', 'b'].map((u) => morale(sk.state, sk.engine, u))).toEqual([9, 7, 7]);
  });

  it('a pinned or broken Commissar raises nobody (the 8+1 there is unpinned, so its +1 stands until it too is pinned)', () => {
    const { engine, state } = game(pieces);
    const pinned = tag(tag(state, 'c', { pinned: true }), 'c2', { pinned: true });
    expect(['s', 'b'].map((u) => morale(pinned, engine, u))).toEqual([7, 7]);
    const broken = tag(tag(state, 'c', { broken: true }), 'c2', { broken: true });
    expect(morale(broken, engine, 's')).toBe(7);
    expect(morale(tag(state, 'c', { pinned: true }), engine, 's')).toBe(8);
  });

  it('by Location: a Commissar on the level above raises nobody on the ground (A10.7)', () => {
    const house: Record<string, HexTerrainSpec> = { uJ3: { terrain: 'building-stone', buildingId: 'u-T', building: { upper: 1, stairwell: 'inherent' }, obstacleHeight: 1.5 } };
    const { engine, state } = makeEngine({ board: 'u', terrain: house, scenario: RU_GE, modules: ASL, startPhase: 'DFPh', counters: COUNTERS, pieces: [{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3', level: 1 }, { id: 'down', def: 'ru.447', side: 'ru', hex: 'uJ3' }, { id: 'up', def: 'ru.447', side: 'ru', hex: 'uJ3', level: 1 }, G1] });
    expect([morale(state, engine, 'down'), morale(state, engine, 'up')]).toEqual([7, 8]);
  });

  it('two Commissars give +1, not +2 (Q&A [K33] to A25.221 & G1.41); a card\'s SSR Commissar with a counter one: still +1', () => {
    const { engine, state } = game(pieces);
    expect(morale(state, engine, 's')).toBe(8);
    const ssr = makeEngine({ board: 'u', terrain: TERRAIN, scenario: { ...RU_GE, ssr: [{ module: 'commissar', params: { side: 'ru', leaders: { 'ru.L61': { morale: 10, leadership: 0 } } }, text: 'SSR' }] }, modules: ASL, extra: [commissarModule], startPhase: 'DFPh', counters: COUNTERS, pieces: [{ id: 'k', def: 'ru.L61', side: 'ru', hex: 'uJ3' }, { id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1] });
    expect(morale(ssr.state, ssr.engine, 's')).toBe(8);
  });
});

describe('A25.221: first to check, no other leader\'s DRM in his Location, none ever to him', () => {
  it('the 9-0 Commissar checks before a 10-2; the 10-2 lends nobody his -2; the squad checks at 8 (+1)', () => {
    // Fire DR 2 (NMC); Commissar 4,4 = 8 ≤ 9 passed; 10-2 5,5 = 10 ≤ 10 pinned; squad 4,4 = 8 ≤ 8 pinned, no -2.
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1], { dice: [1, 1, 4, 4, 5, 5, 4, 4] });
    const cs = checks(act(engine, state, fireAtJ3).events);
    expect(cs.map((c) => c.unit)).toEqual(['c', 'l', 's']);
    expect(cs.map((c) => [c.final, c.target])).toEqual([[8, 9], [10, 10], [8, 8]]);
    expect(cs[2]!.explain?.some((x) => x.id === 'mc.leader')).toBe(false);
  });

  it('the Starter Kit has the 10-2 first, lending his -2 to the squad', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1], { asl: false, dice: [1, 1, 4, 4, 4, 4, 4, 4] });
    const cs = checks(act(engine, state, fireAtJ3).events);
    expect(cs.map((c) => c.unit)).toEqual(['l', 'c', 's']);
    expect(cs[2]!.final).toBe(6);
  });

  it('no leader lends to a Commissar, nor to a unit where an unpinned, unbroken Commissar stands; a pinned one bars nothing', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L8p1c', side: 'ru', hex: 'uJ3' }, { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1]);
    const env = engine.env(state);
    const p = (id: string) => state.pieces[id]!;
    expect([lendsLeadershipTo(env, p('l'), p('c')), lendsLeadershipTo(env, p('l'), p('s'))]).toEqual([false, false]);
    expect(env.query('unit.leadership', { unit: 'l', for: 'c' }, -2)).toBe(0);
    const pinned = tag(state, 'c', { pinned: true });
    expect(lendsLeadershipTo(engine.env(pinned), p('l'), p('s'))).toBe(true);
    // Never to him, pinned or not (A25.221 "never receives").
    expect(lendsLeadershipTo(engine.env(pinned), p('l'), p('c'))).toBe(false);
  });
});

describe('A25.221: Leader Loss', () => {
  const pieces: PieceSpec[] = [{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1];

  it('a 10-2 eliminated: the squad takes the LLMC, the Commissar does not', () => {
    const { engine, state } = game(pieces, { scenario: GE_RU, startPhase: 'PFPh', dice: [2, 2, 2, 2] });
    expect(checks(act(engine, state, { type: 'test.kill', unit: 'l' }).events).map((c) => [c.unit, c.reason])).toEqual([['s', 'LLMC']]);
  });

  it('the Commissar eliminated: the 10-2 of higher Morale takes the LLMC too (A25.221), at no DRM from the 9-0', () => {
    const { engine, state } = game(pieces, { scenario: GE_RU, startPhase: 'PFPh', dice: [2, 2, 2, 2] });
    const cs = checks(act(engine, state, { type: 'test.kill', unit: 'c' }).events);
    expect(cs.map((c) => [c.unit, c.reason, c.drm])).toEqual([['l', 'LLMC', 0], ['s', 'LLMC', 0]]);
  });

  it('the 8+1 Commissar broken: the Good Order units take a LLTC, the 10-2 included, at no DRM (A10.2 reverses only a negative one)', () => {
    const p: PieceSpec[] = [{ id: 'c', def: 'ru.L8p1c', side: 'ru', hex: 'uJ3' }, { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1];
    // Fire DR 2 (NMC): the 8+1 checks first, 5,5 = 10 > 8, broken; then the LLTCs.
    const { engine, state } = game(p, { dice: [1, 1, 5, 5, 3, 3, 3, 3, 3, 3, 3, 3] });
    const cs = checks(act(engine, state, fireAtJ3).events);
    expect(cs[0]).toMatchObject({ unit: 'c', outcome: 'broken' });
    const lltc = cs.filter((c) => c.reason === 'LLTC');
    expect(lltc.map((c) => [c.unit, c.drm])).toEqual([['l', 0], ['s', 0]]);
  });
});

describe('A25.221: not subject to Unit Substitution', () => {
  it('ELR never Replaces nor Disrupts him: failing his MC by more than his ELR only breaks him', () => {
    // Fire DR 2 (NMC, +0): 6,5 = 11 > 9 by 2 (ELR 1).
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, G1], { dice: [1, 1, 6, 5], scenario: { ...RU_GE, sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 1 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] } });
    const t = act(engine, state, fireAtJ3);
    expect(t.state.pieces['c']).toMatchObject({ defId: 'ru.L90c', tags: { broken: true } });
    expect(t.state.pieces['c']!.tags['disrupted']).toBeUndefined();
    expect(engine.env(state).query('unit.elrExempt', { unit: 'c' }, false)).toBe(true);
  });
});

describe('A25.222: he must rally the broken units of his Location', () => {
  const pieces: PieceSpec[] = [
    { id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3', heldBy: undefined },
    { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ3' },
    { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true, dm: true } },
    { id: 'b2', def: 'ru.426', side: 'ru', hex: 'uJ3', tags: { broken: true } },
    { id: 'w', def: 'ru.LMG', side: 'ru', hex: 'uJ3' },
    G1,
  ];

  it('another leader may not rally them, nor may they Self-Rally; the Commissar\'s other RPh actions are refused with the reason', () => {
    const { engine, state } = game(pieces, { startPhase: 'RPh' });
    const d = engine.currentDecision(state)!;
    expect(engine.validate(state, { type: 'rally.rally', leader: 'l', unit: 'b1', side: 'ru', decisionId: d.id } as Action)).toBe('The Commissar here must rally it (ASLRB A25.222)');
    expect(engine.validate(state, { type: 'rally.recover', unit: 'c', sw: 'w', side: 'ru', decisionId: d.id } as Action)).toBe(COMMISSAR_MUST_RALLY);
    // The 9-1 may still recover the weapon.
    expect(engine.validate(state, { type: 'rally.recover', unit: 'l', sw: 'w', side: 'ru', decisionId: d.id } as Action)).toBeNull();
    const legal = engine.legalActions(state, 'ru');
    expect(legal.filter((a) => a.type === 'commissar.rallyAll').map((a) => a['leader'])).toEqual(['c']);
    expect(legal.some((a) => a.type === 'rally.rally' && a['leader'] === 'l')).toBe(false);
  });

  it('"Rally all (Commissar)": no DM DRM, Morale +1, one DR each; a failure Replaces (A25.222); then his other actions are free', () => {
    // b1 (4-4-7 DM, 7+1 = 8): 4,4 -1 building = 7 rallies, no +4. b2 (4-2-6, 6+1 = 7): 5,4 -1 = 8 fails; no lower quality
    // squad, so Casualty Reduced (A25.222).
    const { engine, state } = game(pieces, { startPhase: 'RPh', dice: [4, 4, 5, 4] });
    const t = act(engine, state, { type: 'commissar.rallyAll', leader: 'c' });
    const cs = checks(t.events);
    expect(cs.map((c) => [c.unit, c.final, c.target, c.outcome])).toEqual([['b1', 7, 8, 'rallied'], ['b2', 8, 7, 'failed']]);
    expect(cs[0]!.explain?.some((x) => /Desperation/.test(x.label))).toBe(false);
    expect(t.state.pieces['b1']!.tags['broken']).toBeUndefined();
    expect(t.state.pieces['b2']!.defId).toBe('ru.226');
    const d = engine.currentDecision(t.state)!;
    // His one RPh action is spent rallying (A10.7): Recovery is now refused for that reason, not A25.222's.
    expect(engine.validate(t.state, { type: 'rally.recover', unit: 'c', sw: 'w', side: 'ru', decisionId: d.id } as Action)).toMatch(/one action per phase/);
  });

  it('left untried, they are rolled for as his side ends its RPh', () => {
    const { engine, state } = game(pieces, { startPhase: 'RPh', dice: [1, 1, 1, 1] });
    const t = act(engine, state, { type: 'endPhase' });
    const cs = checks(t.events);
    expect(cs.map((c) => [c.unit, c.reason])).toEqual([['b1', 'rally by c'], ['b2', 'rally by c']]);
  });

  it('a failure under him: a squad Replaced by its chain, a HS at its end eliminated, a crew eliminated, a leader Replaced, a 6+1 eliminated', () => {
    const many: PieceSpec[] = [
      { id: 'c', def: 'ru.L100c', side: 'ru', hex: 'uJ3' },
      { id: 'sq', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } },
      { id: 'hs', def: 'ru.226', side: 'ru', hex: 'uJ3', tags: { broken: true } },
      { id: 'hs2', def: 'ru.237', side: 'ru', hex: 'uJ3', tags: { broken: true } },
      { id: 'cr', def: 'ru.228c', side: 'ru', hex: 'uJ3', tags: { broken: true } },
      { id: 'l8', def: 'ru.L81', side: 'ru', hex: 'uJ3', tags: { broken: true } },
      { id: 'l6', def: 'ru.L61', side: 'ru', hex: 'uJ3', tags: { broken: true } },
      G1,
    ];
    const { engine, state } = game(many, { startPhase: 'RPh', dice: [6, 5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5, 3, 3, 3, 3, 3, 3] });
    const t = act(engine, state, { type: 'commissar.rallyAll', leader: 'c' });
    const at = (id: string) => (t.state.pieces[id]?.loc.kind === 'eliminated' ? 'eliminated' : t.state.pieces[id]!.defId);
    expect(['cr', 'hs', 'hs2', 'l6', 'l8', 'sq'].map(at)).toEqual(['eliminated', 'eliminated', 'ru.226', 'eliminated', 'ru.L80', 'ru.426']);
  });

  it('an underscored squad failing under him is Reduced, an underscored HS eliminated (Q&A [K33] to A1.23 & A25.222)', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L100c', side: 'ru', hex: 'uJ3' }, { id: 'sq', def: 'ru.u48', side: 'ru', hex: 'uJ3', tags: { broken: true } }, { id: 'hs', def: 'ru.u28h', side: 'ru', hex: 'uJ3', tags: { broken: true } }, G1], { startPhase: 'RPh', dice: [6, 5, 6, 5] });
    const t = act(engine, state, { type: 'commissar.rallyAll', leader: 'c' });
    expect(t.state.pieces['sq']!.defId).toBe('ru.u28h');
    expect(t.state.pieces['hs']!.loc.kind).toBe('eliminated');
  });

  it('his permission to Recombine waits on the rally (A10.7, A25.222)', () => {
    const { engine, state } = game([...pieces, { id: 'h1', def: 'ru.226', side: 'ru', hex: 'uJ3' }, { id: 'h2', def: 'ru.226', side: 'ru', hex: 'uJ3' }], { startPhase: 'RPh' });
    const d = engine.currentDecision(state)!;
    expect(engine.validate(state, { type: 'rally.recombine', units: ['h1', 'h2'], leader: 'c', side: 'ru', decisionId: d.id } as Action)).toBe(COMMISSAR_MUST_RALLY);
    expect(engine.legalActions(state, 'ru').some((a) => a.type === 'rally.recombine' && a['leader'] === 'c')).toBe(false);
    expect(engine.validate(state, { type: 'rally.recombine', units: ['h1', 'h2'], leader: 'l', side: 'ru', decisionId: d.id } as Action)).toBeNull();
  });

  it('a pinned Commissar still must rally them, without the +1 (A25.222 names no state)', () => {
    const { engine, state } = game(pieces, { startPhase: 'RPh', dice: [4, 4, 1, 1] });
    const pinned = tag(state, 'c', { pinned: true });
    const t = act(engine, pinned, { type: 'commissar.rallyAll', leader: 'c' });
    expect(checks(t.events).map((c) => [c.unit, c.target])).toEqual([['b1', 7], ['b2', 6]]);
  });

  it('a 9-1 may rally in the Location of a Commissar who no longer can (his action spent): with no DRM there', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3', tags: { rphAction: 'transfer' } }, { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ3' }, { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } }, G1], { startPhase: 'RPh', dice: [4, 4] });
    const t = act(engine, state, { type: 'rally.rally', leader: 'l', unit: 'b1' });
    // 4,4 -1 building = 7: the 9-1's -1 is barred while the unpinned Commissar stands there (A25.221).
    expect(checks(t.events)[0]).toMatchObject({ final: 7, target: 8, outcome: 'rallied', drm: -1 });
  });
});

describe('A25.221: a broken Commissar must Self-Rally, even with another leader', () => {
  const pieces: PieceSpec[] = [{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3', tags: { broken: true, dm: true } }, { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ3' }, G1];

  it('he may Self-Rally beside a Good Order 9-1, who may not rally him; DM and the Self-Rally +1 apply (Q&A [K33] to A10.63 & A25.222)', () => {
    const { engine, state } = game(pieces, { startPhase: 'RPh', dice: [1, 1] });
    const d = engine.currentDecision(state)!;
    expect(engine.validate(state, { type: 'rally.rally', leader: 'l', unit: 'c', side: 'ru', decisionId: d.id } as Action)).toMatch(/never receives another leader/);
    const t = act(engine, state, { type: 'rally.selfRally', unit: 'c' });
    // 1,1 +4 DM +1 Self-Rally -1 building = 6.
    expect(checks(t.events)[0]).toMatchObject({ unit: 'c', final: 6, target: 9, outcome: 'rallied' });
  });

  it('not taken, it is rolled for as his side ends its RPh', () => {
    const { engine, state } = game(pieces, { startPhase: 'RPh', dice: [1, 2] });
    const cs = checks(act(engine, state, { type: 'endPhase' }).events);
    expect(cs.map((c) => [c.unit, c.reason])).toEqual([['c', 'self-rally']]);
  });

  it('the Starter Kit has no such Self-Rally beside a Good Order leader', () => {
    const { engine, state } = game(pieces, { startPhase: 'RPh', asl: false });
    const d = engine.currentDecision(state)!;
    expect(engine.validate(state, { type: 'rally.selfRally', unit: 'c', side: 'ru', decisionId: d.id } as Action)).not.toBeNull();
  });
});

describe('A25.223: the Commissar\'s berserk status spreads to his Location', () => {
  it('every friendly Infantry unit there goes berserk at once with no TC; a hero (immune to HoB) does not', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, { id: 'b', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } }, { id: 'h', def: 'ru.hero', side: 'ru', hex: 'uJ3' }, { id: 'away', def: 'ru.447', side: 'ru', hex: 'uK4' }, G1], { startPhase: 'PFPh', scenario: GE_RU });
    const t = act(engine, state, { type: 'test.berserk', unit: 'c' });
    const berserk = (id: string) => t.state.pieces[id]!.tags['berserk'] === true;
    expect(['c', 's', 'b', 'h', 'away'].map(berserk)).toEqual([true, true, true, false, false]);
    expect(t.events.some((e) => e.type === 'asl.berserk.tc')).toBe(false);
    expect(t.state.pieces['b']!.tags['broken']).toBeUndefined();
  });
});

describe('A25.22: the setup exchange of an 8-0 or 8-1 for a Commissar', () => {
  const AREA = ['uJ3', 'uK4'];
  const setupBed = (units: { def: string; count: number }[], opts: { date?: string; month?: number; asl?: boolean } = {}) =>
    makeEngine({
      board: 'u',
      terrain: TERRAIN,
      scenario: { ...GE_RU, ...(opts.date === undefined ? {} : { date: opts.date }), month: opts.month ?? 10, forces: [{ id: 'ru', side: 'ru', units, setup: { kind: 'area', description: 'test', hexes: AREA } }] } as never,
      modules: opts.asl === false ? SK : ASL,
      startPhase: 'setup',
      counters: COUNTERS,
      pieces: [G1],
    });
  const OB = [
    { def: 'ru.L80', count: 2 },
    { def: 'ru.L81', count: 1 },
    { def: 'ru.L91', count: 1 },
    { def: 'ru.447', count: 1 },
  ];
  const idsOf = (s: GameState, def: string) =>
    Object.values(s.pieces)
      .filter((p) => p.defId === def)
      .map((p) => p.id)
      .sort();

  it('dated 10/42 or earlier: one 8-0 and one 8-1; never a second of either, never more Commissars than other leaders', () => {
    const { engine, state } = setupBed(OB, { date: 'October 1942' });
    const env = engine.env(state);
    const [a, b] = idsOf(state, 'ru.L80');
    const [c] = idsOf(state, 'ru.L81');
    const [d] = idsOf(state, 'ru.L91');
    expect(commissarSubIllegal(env, 'ru', a!, [a!, c!])).toBeNull();
    expect(commissarSubIllegal(env, 'ru', b!, [a!, b!])).toMatch(/at most one/);
    expect(commissarSubIllegal(env, 'ru', d!)).toMatch(/Only a Russian 8-0/);
    expect(commissarCandidates(env, 'ru')).toEqual([a, b, c]);
    // Two of four leaders made Commissars leaves two others: allowed; a third is not (A25.22).
    expect(commissarSetupIllegal(env, 'ru', [a!, c!])).toBeNull();
  });

  it('refused: after 10/42, undated, or more Commissars than other leaders; a hero is no leader', () => {
    const late = setupBed(OB, { date: 'November 1942', month: 11 });
    expect(commissarSubIllegal(late.engine.env(late.state), 'ru', idsOf(late.state, 'ru.L80')[0]!)).toMatch(/10\/42 or earlier/);
    const undated = setupBed(OB);
    expect(commissarSubIllegal(undated.engine.env(undated.state), 'ru', idsOf(undated.state, 'ru.L80')[0]!)).toMatch(/10\/42 or earlier/);
    const two = setupBed([{ def: 'ru.L80', count: 1 }, { def: 'ru.L81', count: 1 }, { def: 'ru.hero', count: 1 }], { date: '1941' });
    const env = two.engine.env(two.state);
    const [a] = idsOf(two.state, 'ru.L80');
    const [c] = idsOf(two.state, 'ru.L81');
    expect(commissarSubIllegal(env, 'ru', a!, [a!])).toBeNull();
    expect(commissarSetupIllegal(env, 'ru', [a!, c!])).toMatch(/more Commissars than other leaders/);
  });

  it('chosen in the setup action: the exchanged counters are placed; the legal list offers the variant; the Starter Kit none', () => {
    const { engine, state } = setupBed(OB, { date: '1941' });
    const legal = engine.legalActions(state, 'ru').filter((x) => x.type === 'setup.place');
    expect(legal.map((x) => x['commissars'] ?? null)).toEqual([null, [idsOf(state, 'ru.L80')[0], idsOf(state, 'ru.L81')[0]].sort()]);
    const t = act(engine, state, legal[1]!);
    expect(idsOf(t.state, 'ru.L90c').length + idsOf(t.state, 'ru.L100c').length).toBe(2);
    expect(t.events.filter((e) => e.type === 'piece.replaced').map((e) => (e.payload as { reason: string }).reason)).toEqual(['commissar-sub', 'commissar-sub']);
    // A stale probe after the setup: the exchange is over.
    expect(commissarSubIllegal(engine.env(t.state), 'ru', idsOf(t.state, 'ru.L80')[0]!)).toMatch(/start of the scenario/);
    const sk = setupBed(OB, { date: '1941', asl: false });
    expect(sk.engine.legalActions(sk.state, 'ru').filter((x) => x.type === 'setup.place')).toHaveLength(1);
    const d = engine.currentDecision(state)!;
    expect(engine.validate(state, { ...legal[0]!, commissars: idsOf(state, 'ru.L80'), side: 'ru', decisionId: d.id } as Action)).toMatch(/at most one/);
  });
});

describe('A25.221, A15.3, A15.5: Heat of Battle for a Commissar', () => {
  // The German's DR 2 (NMC); the Commissar's Original 2 brings a Heat of Battle DR (A15.1): +2 Russian, -1 the leader's
  // elite DRM (A1.11), so +1 in all.
  const hob = (dice: number[]) => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 's', def: 'ru.447', side: 'ru', hex: 'uJ3' }, G1], { dice: [1, 1, 1, 1, ...dice, 2, 3, 2, 3] });
    const t = act(engine, state, fireAtJ3);
    return { t, ev: t.events.find((e) => e.type === 'asl.hob')!.payload as { final: number; results: string[]; barred?: { result: string; why: string }[]; treated?: { from: string; to: string } } };
  };

  it('a Final DR of 5-8 gives him no Battle Hardening, "a form of Unit Substitution" (A15.3) he is not subject to', () => {
    const { t, ev } = hob([3, 4]);
    expect(ev).toMatchObject({ final: 8, results: [], barred: [{ result: 'harden', why: expect.stringMatching(/Unit Substitution/) }] });
    expect(t.state.pieces['c']!.defId).toBe('ru.L90c');
    expect(t.state.pieces['c']!.tags['fanatic']).toBeUndefined();
    expect(t.events.some((e) => e.type === 'asl.hob.hardened')).toBe(false);
  });

  it('a Final DR of 12 is treated as Berserk (A15.5 "Commissars"), and his Location goes berserk with him (A25.223)', () => {
    const { t, ev } = hob([5, 6]);
    expect(ev).toMatchObject({ final: 12, results: ['berserk'], treated: { from: 'surrender', to: 'berserk' } });
    expect([t.state.pieces['c']!.tags['berserk'], t.state.pieces['s']!.tags['berserk']]).toEqual([true, true]);
  });
});
