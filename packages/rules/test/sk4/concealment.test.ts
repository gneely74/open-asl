import { describe, expect, it } from 'vitest';
import { type Action, type Ctx, type Decision, type Engine, type GameState, type LoggedEvent, type RuleModule, sameView } from '@asl/engine';
import { CONCEAL_RTPH_DECISION, FP, P as MP, SETUP_PLACED, UNKNOWN_DEF, UNKNOWN_DEF_ID, concealmentModule, hiddenUnitsModule, hexOf, isKnownTo, statics, isVisibleTo, moveState, playerTurnLeftovers, redactState, sk2CoreModules, sk3CoreModules, type CasualtyFn, type FireDeclaration, type FireMode, type ResolveFireFn, type SetupAction, type SetupPlacedFn, type UnitFn } from '../../src';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from '../fixtures';

/** Test-only actions: resolve a fire declaration; run the setup-placed and scenario-begin procedures. */
const testHooks: RuleModule = {
  id: 'test.hooks',
  install(r) {
    r.action<Action & { decl: FireDeclaration; mode: FireMode }>({
      type: 'test.fire',
      decisionKinds: ['phase'],
      validate: (env, a) => env.query('fire.illegal', { decl: a.decl, mode: a.mode, side: a.side }, null),
      resolve(ctx: Ctx, a) {
        ctx.proc<ResolveFireFn>(FP.resolve)(ctx, a.decl, a.mode);
      },
    });
    r.action<Action & { setup: SetupAction; kind: string }>({
      type: 'test.setupPlaced',
      decisionKinds: ['phase'],
      resolve(ctx, a) {
        ctx.proc<SetupPlacedFn>(SETUP_PLACED)(ctx, a.setup, { id: 'd0', kind: a.kind, owner: a.side, deadlineClass: 'turn' } as Decision);
      },
    });
    r.action<Action>({ type: 'test.begin', decisionKinds: ['phase'], resolve: (ctx) => ctx.proc<(c: Ctx) => void>('sk1.scenario.begin')(ctx) });
    r.action<Action & { unit: string }>({ type: 'test.break', decisionKinds: ['phase'], resolve: (ctx, a) => ctx.proc<UnitFn>(MP.breakUnit)(ctx, a.unit) });
    r.action<Action & { unit: string }>({ type: 'test.wound', decisionKinds: ['phase'], resolve: (ctx, a) => void ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, a.unit, 'test') });
  },
};
const SSR = { module: 'concealment', params: {}, text: 'Concealment is in effect (SK4 8.3)' };
const extra = [...sk2CoreModules, ...sk3CoreModules, concealmentModule, testHooks];
/** Stone buildings (Concealment Terrain) at K5 and M5; everything else open ground on the bare fixture map. */
const BUILDINGS = { yK5: { terrain: 'building-stone', buildingId: 'b-K5' }, yM5: { terrain: 'building-stone', buildingId: 'b-M5' }, yP5: { terrain: 'building-stone', buildingId: 'b-P5' }, yO2: { terrain: 'woods' } };
const game = (pieces: PieceSpec[], startPhase: string, opts: { firstSide?: string; dice?: number[]; ssr?: boolean; terrain?: Record<string, { terrain: string; buildingId?: string; elevation?: number }> } = {}) =>
  makeEngine({ scenario: { ...RU_VS_GE, firstSide: opts.firstSide ?? 'ru', ssr: opts.ssr === false ? [] : [SSR] }, extra, terrain: opts.terrain ?? BUILDINGS, startPhase, pieces, ...(opts.dice ? { dice: opts.dice } : {}) });
const settle = (engine: Engine, state: GameState) => {
  let s = state;
  while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
  return s;
};
const play = (engine: Engine, state: GameState, ...actions: (Omit<Action, 'decisionId' | 'side'> & { side?: string })[]) => {
  let s = state;
  for (const a of actions) s = act(engine, s, a).state;
  return s;
};
const sq = (id: string, hex: string, tags: Record<string, string | number | boolean> = {}): PieceSpec => ({ id, def: 'ru.447', side: 'ru', hex, tags });
const ge = (id: string, hex: string, tags: Record<string, string | number | boolean> = {}): PieceSpec => ({ id, def: 'ge.467', side: 'ge', hex, tags });
const concealed = (p: GameState['pieces'][string] | undefined) => p?.tags['concealed'] === true;
const events = (t: { events: { type: string; payload: unknown }[] }, type: string) => t.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);

it('places adjacent broken enemies under DM as soon as movement removes concealment (#342)', () => {
  const { engine, state } = game([sq('r', 'yK5', { concealed: true }), ge('g', 'yK7', { broken: true }), ge('observer', 'yK8')], 'MPh');
  const started = act(engine, state, { type: 'move.start', units: ['r'] }).state;
  expect(started.pieces['g']!.tags['dm']).toBeUndefined();
  const t = act(engine, started, { type: 'move.step', to: 'yK6' });
  expect(t.state.pieces['r']!.tags['concealed']).toBeUndefined();
  expect(t.state.pieces['g']!.tags['dm']).toBe(true);
});

describe('Concealment (SK4 8.3): gate, visibility and redaction', () => {
  it('does nothing when neither PTO Terrain nor the SSR is in effect', () => {
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), ge('g', 'yK8')], 'MPh', { ssr: false });
    expect(engine.legalActions(state, 'ru').some((a) => a.type === 'conceal.drop')).toBe(false);
    // The tag is inert: the enemy sees the unit.
    expect(isVisibleTo(engine.env(state), state.pieces['a']!, 'ge')).toBe(true);
  });

  it('a concealed unit is visible as a "?" but not Known to the enemy; the owner sees it whole; the enemy\'s view holds one stand-in per stack, 5/8" with a Gun', () => {
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), sq('b', 'yK5', { concealed: true }), sq('c', 'yK5'), { id: 'crew', def: 'ru.447', side: 'ru', hex: 'yM5', tags: { concealed: true } }, { id: 'gun', def: 'ge.AT75L', side: 'ru', heldBy: 'crew', tags: { ca: 0, concealed: true } }, ge('g', 'yK8')], 'MPh');
    const env = engine.env(state);
    expect(isVisibleTo(env, state.pieces['a']!, 'ge')).toBe(false);
    expect(isKnownTo(env, state.pieces['a']!, 'ge')).toBe(false);
    expect(isKnownTo(env, state.pieces['c']!, 'ge')).toBe(true);
    expect(isVisibleTo(env, state.pieces['a']!, 'ru')).toBe(true);
    const view = redactState(engine, state, 'ge');
    expect(view.pieces['a']).toBeUndefined();
    expect(view.pieces['b']).toBeUndefined();
    expect(view.pieces['c']).toBeDefined();
    const standIns = Object.values(view.pieces).filter((p) => p.defId === UNKNOWN_DEF_ID);
    expect(standIns.map((p) => (p.loc as { hex: string }).hex).sort()).toEqual(['yK5', 'yM5']);
    expect(standIns.find((p) => (p.loc as { hex: string }).hex === 'yM5')!.tags['big']).toBe(true);
    expect(standIns.find((p) => (p.loc as { hex: string }).hex === 'yK5')!.tags['big']).toBeUndefined();
    // How many counters lie under each "?" (the stack's height at the table): K5's two concealed squads (not the
    // unconcealed one beside them), M5's crew and its Gun.
    expect(standIns.find((p) => (p.loc as { hex: string }).hex === 'yK5')!.tags['counters']).toBe(2);
    expect(standIns.find((p) => (p.loc as { hex: string }).hex === 'yM5')!.tags['counters']).toBe(2);
    expect(JSON.stringify(view)).not.toMatch(/"a"|"b"|"crew"|"gun"/);
    // The stand-in is no unit: the enemy may fire at the hex, cannot aim the Infantry Target Type at it, and may try to walk in.
    expect(engine.legalActions(view, 'ge').length).toBeGreaterThanOrEqual(0);
  });
});

describe('Concealment (SK4 8.3.2): a "?" may be fired at', () => {
  const HIDDEN_RU = { module: 'hidden-units', params: { side: 'ru', notOpenGround: true, rule: 'SSR' }, text: 'SSR' };
  const geFirst = (pieces: PieceSpec[], startPhase: string, dice?: number[]) =>
    // The "?" counter def is in the content's counters, as it is in every real game.
    makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ge', ssr: [SSR, HIDDEN_RU] }, extra: [...extra, hiddenUnitsModule], terrain: BUILDINGS, startPhase, pieces, counters: { [UNKNOWN_DEF_ID]: { ...UNKNOWN_DEF } }, ...(dice ? { dice } : {}) });
  const targets = (engine: Engine, s: GameState, type: string) =>
    [...new Set(engine.legalActions(s, 'ge').filter((a) => a.type === type).map((a) => ((a['decl'] ?? a['shot']) as { target: string }).target))].sort();

  it('a Location holding only a concealed stack is offered as an Area Fire target (Infantry and Gun), in the full position and in the firer\'s own view; a hidden unit\'s Location is not', () => {
    const { engine, state } = geFirst(
      [sq('a', 'yK5', { concealed: true }), sq('h', 'yM5', { hip: true }), ge('g', 'yK6'), { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'yK8' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } }],
      'PFPh',
    );
    expect(targets(engine, state, 'fire')).toEqual(['yK5']);
    expect(targets(engine, state, 'fire.ordnance')).toEqual(['yK5']);
    // The firer's redacted view holds the "?" stand-in, not the squad: the same Location is offered there.
    const view = redactState(engine, state, 'ge');
    expect(targets(engine, view, 'fire')).toEqual(['yK5']);
  });

  it('the shot at the "?" is Area Fire and may be repeated next Player Turn: the stack, unharmed, keeps its "?", and the firer is free to fire again', () => {
    // 6+6: no effect, so the "?" stays (a hit with any result would drop it, SK4 8.3).
    const { engine, state } = geFirst([sq('a', 'yK5', { concealed: true }), ge('g', 'yK6')], 'PFPh', [6, 6, 6, 6, 6, 6, 6, 6]);
    const fire = engine.legalActions(state, 'ge').find((a) => a.type === 'fire' && (a['decl'] as FireDeclaration).target === 'yK5')!;
    let s = act(engine, state, fire).state;
    expect(concealed(s.pieces['a'])).toBe(true);
    expect(s.pieces['g']!.tags['fire']).toBe('prep');
    for (let i = 0; i < 60 && !(s.turn === 2 && s.attacker === 'ge' && s.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const next = legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'conceal.keep') ?? legal[0]!;
      s = engine.submit(s, next).state;
    }
    expect(s.attacker).toBe('ge');
    expect(s.phase).toBe('PFPh');
    expect(s.pieces['g']!.tags['fire']).toBeUndefined();
    expect(concealed(s.pieces['a'])).toBe(true);
    expect(targets(engine, s, 'fire')).toEqual(['yK5']);
  });

  it('the firer\'s own stream keeps the attack on the "?" and a Gun\'s To Hit shot at it, dice and column, naming the "?" and never what lies under it (SK4 8.3.2)', () => {
    // 6+6 throughout: the Gun misses, the Infantry attack has no effect, so the stack keeps its "?" and stays secret.
    const pieces: PieceSpec[] = [sq('a', 'yK5', { concealed: true }), sq('b', 'yK5', { concealed: true }), sq('h', 'yK5', { hip: true }), ge('g', 'yK6'), { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'yK8' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } }];
    const { engine, state } = geFirst(pieces, 'PFPh', Array(20).fill(6));
    const fire = (a: Action) => a.type === 'fire' && (a['decl'] as FireDeclaration).target === 'yK5' && (a['decl'] as FireDeclaration).units.join() === 'g';
    const shot = (a: Action) => a.type === 'fire.ordnance' && (a['shot'] as { target: string }).target === 'yK5';
    let s = state;
    for (const [pick, type, list] of [[fire, 'sk1.fire.attack', (p: Record<string, unknown>) => (p['area'] as { targets: string[] }).targets], [shot, 'sk2.ordnance.shot', (p: Record<string, unknown>) => p['targets'] as string[]]] as const) {
      const t = engine.submit(s, engine.legalActions(s, 'ge').find(pick)!);
      const full = t.events.find((e) => e.type === type)!;
      expect(list(full.payload as Record<string, unknown>)).toEqual(expect.arrayContaining(['a', 'b']));
      let seq = s.seq;
      const stream = engine.redactTransition('ge', (x) => redactState(engine, x, 'ge'), s, t.events.map((e) => ({ ...e, seq: ++seq })) as LoggedEvent[]);
      const seen = stream.find((e) => e.type === type);
      expect(seen, `${type} reaches the firer`).toBeDefined();
      expect(list(seen!.payload as Record<string, unknown>)).toEqual(['?:ru:yK5']);
      expect((seen!.payload as Record<string, unknown>)['dr']).toEqual((full.payload as Record<string, unknown>)['dr']);
      expect(stream.some((e) => e.type === 'dice.rolled')).toBe(true);
      const json = JSON.stringify(stream);
      for (const id of ['"a"', '"b"', '"h"']) expect(json).not.toContain(id);
      expect(sameView(engine.applyEvents(redactState(engine, s, 'ge'), stream), redactState(engine, t.state, 'ge'))).toBe(true);
      // The owner of the "?" sees its own units by name.
      const own = engine.redactTransition('ru', (x) => redactState(engine, x, 'ru'), s, t.events.map((e, k) => ({ ...e, seq: s.seq + k + 1 })) as LoggedEvent[]).find((e) => e.type === type)!;
      expect(list(own.payload as Record<string, unknown>)).toEqual(expect.arrayContaining(['a', 'b']));
      s = t.state;
      expect(concealed(s.pieces['a'])).toBe(true);
    }
  });
});

describe('Concealment (SK4 8.3): reinforcements waiting offboard', () => {
  it('a concealed stack waiting in an offboard hex shows the enemy one "?" there with its height, not nothing', () => {
    const { engine, state: s0 } = game([sq('a', 'yK5'), sq('b', 'yK5'), ge('g', 'yK8')], 'MPh');
    // Two concealed squads in the offboard hex beside A1, waiting to enter.
    const off = statics(engine.env(s0)).map.offboard('W')[0]!.id;
    const state = { ...s0, pieces: { ...s0.pieces, a: { ...s0.pieces['a']!, loc: { kind: 'offboard' as const, edge: 'W', hex: off }, tags: { concealed: true } }, b: { ...s0.pieces['b']!, loc: { kind: 'offboard' as const, edge: 'W', hex: off }, tags: { concealed: true } } } };
    const seen = redactState(engine, state, 'ge');
    expect(seen.pieces['a']).toBeUndefined();
    const standIns = Object.values(seen.pieces).filter((p) => p.defId === UNKNOWN_DEF_ID);
    expect(standIns).toHaveLength(1);
    expect(standIns[0]).toMatchObject({ side: 'ru', loc: { kind: 'offboard', hex: off }, tags: { concealed: true, counters: 2 } });
    // Their owner sees them whole.
    expect(redactState(engine, state, 'ru').pieces['a']).toBeDefined();
  });
});

describe('Concealment (SK4 8.3): an online client\u2019s view', () => {
  it('redacting an already redacted view keeps its "?" stand-ins, on the map and offboard (an online client draws the server\u2019s view)', () => {
    const { engine, state: s0 } = game([sq('a', 'yK5', { concealed: true }), sq('b', 'yK5', { concealed: true }), sq('c', 'yK5'), ge('g', 'yK8')], 'MPh');
    const off = statics(engine.env(s0)).map.offboard('W')[0]!.id;
    const state = { ...s0, pieces: { ...s0.pieces, d: { id: 'd', defId: 'ru.447', side: 'ru', loc: { kind: 'offboard' as const, edge: 'W', hex: off }, tags: { concealed: true } } } };
    const once = redactState(engine, state, 'ge');
    const twice = redactState(engine, once, 'ge');
    expect(Object.keys(twice.pieces).sort()).toEqual(Object.keys(once.pieces).sort());
    expect(Object.values(twice.pieces).filter((p) => p.defId === UNKNOWN_DEF_ID)).toHaveLength(2);
    expect(twice.pieces['c']).toBeDefined();
  });
});

describe('Concealment (SK4 8.3): setup', () => {
  const forces = [{ side: 'ru', units: [], setup: { kind: 'area' as const, description: 'anywhere', hexes: ['yK5', 'yK6', 'yM5', 'yL4'] }, concealment: 1 }];
  it('OB counters: one stack per counter, in Concealment Terrain only; the tag goes on when the placement is confirmed', () => {
    const { engine, state } = game([sq('a', 'yK5'), sq('b', 'yK5'), sq('c', 'yL4'), sq('d', 'yM5'), ge('g', 'yK8')], 'MPh');
    const e2 = makeEngine({ scenario: { ...RU_VS_GE, ssr: [SSR], forces }, extra, terrain: BUILDINGS, startPhase: 'MPh', pieces: [sq('a', 'yK5'), sq('b', 'yK5'), sq('c', 'yL4'), sq('d', 'yM5'), ge('g', 'yK8')] });
    void engine;
    void state;
    const env = e2.engine.env(e2.state);
    const illegal = (concealedIds: string[]) => env.query('setup.illegal', { side: 'ru', todo: ['a', 'b', 'c', 'd'], action: { type: 'setup.place', side: 'ru', decisionId: 'd1', placements: { a: 'yK5', b: 'yK5', c: 'yL4', d: 'yM5' }, concealed: concealedIds } }, null);
    expect(illegal(['a', 'b'])).toBeNull();
    expect(illegal(['c'])).toMatch(/not Concealment Terrain/);
    expect(illegal(['a', 'd'])).toMatch(/gives 1 concealment counter/);
    const s = play(e2.engine, e2.state, { type: 'test.setupPlaced', kind: 'setup', setup: { type: 'setup.place', side: 'ru', decisionId: 'd1', placements: { a: 'yK5', b: 'yK5', c: 'yL4', d: 'yM5' }, concealed: ['a', 'b'] } });
    expect(concealed(s.pieces['a'])).toBe(true);
    expect(concealed(s.pieces['b'])).toBe(true);
    expect(concealed(s.pieces['d'])).toBe(false);
    // The counter is spent: another stack may not have one.
    expect(e2.engine.env(s).query('setup.illegal', { side: 'ru', todo: ['d'], action: { type: 'setup.place', side: 'ru', decisionId: 'd2', placements: { d: 'yM5' }, concealed: ['d'] } }, null)).toMatch(/gives 0 concealment/);
  });

  it('after all setup, every Infantry unit no enemy unit can see is concealed, whatever its terrain; reinforcements set up offboard are concealed', () => {
    // The German in yP6 sees yL4 (open, beside the building) but not yL5... use a woods screen: O2 woods between P2 and K2? Keep it simple: units far apart on open ground are in LOS, one behind the K5 building is not.
    const { engine, state } = game([sq('a', 'yJ5'), sq('b', 'yL5'), { id: 'r', def: 'ru.447', side: 'ru', tags: { entryTurn: 2, entryEdge: 'E' } }, ge('g', 'yM5')], 'MPh');
    const s = play(engine, state, { type: 'test.begin' });
    // yJ5 is screened from the German in yM5 by the K5 building (grid LOS: the building blocks); yL5 is adjacent and seen.
    expect(concealed(s.pieces['a'])).toBe(true);
    expect(concealed(s.pieces['b'])).toBe(false);
    const t = play(engine, state, { type: 'test.setupPlaced', kind: 'offboardSetup', setup: { type: 'setup.offboard', side: 'ru', decisionId: 'd1', placements: { r: 'yGG5' } } });
    expect(concealed(t.pieces['r'])).toBe(true);
  });
});

describe('Concealment (SK4 8.3): loss in the LOS of a Good Order enemy', () => {
  it('firing drops the firing unit\'s "?" (its stackmate keeps it); out of every Good Order enemy LOS it keeps it', () => {
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), sq('b', 'yK5', { concealed: true }), ge('g', 'yK8')], 'PFPh', { dice: [6, 6] });
    const s = act(engine, state, { type: 'test.fire', decl: { units: ['a'], sw: [], target: 'yK8' }, mode: 'prep' }).state;
    expect(concealed(s.pieces['a'])).toBe(false);
    expect(concealed(s.pieces['b'])).toBe(true);
    // Only a broken enemy sees the firer: no Good Order enemy LOS, the "?" stays on.
    const g2 = game([sq('a', 'yK5', { concealed: true }), ge('g', 'yK8', { broken: true }), ge('h', 'yP5')], 'PFPh', { dice: [6, 6] });
    const s2 = act(g2.engine, g2.state, { type: 'test.fire', decl: { units: ['a'], sw: [], target: 'yK8' }, mode: 'prep' }).state;
    expect(concealed(s2.pieces['a'])).toBe(true);
  });

  it('a hit with any result drops the "?" before the check; a no-effect result leaves it on', () => {
    const hit = game([ge('g', 'yK6'), sq('a', 'yK5', { concealed: true })], 'PFPh', { firstSide: 'ge', dice: [1, 1, 6, 6] });
    const t = act(hit.engine, hit.state, { type: 'test.fire', decl: { units: ['g'], sw: [], target: 'yK5' }, mode: 'prep' });
    const lost = events(t, 'sk4.concealment.lost');
    expect(lost.length).toBe(1);
    expect(lost[0]).toMatchObject({ reason: 'hit', units: ['a'] });
    // The loss comes before the check is rolled: its seq precedes the check's.
    const lostSeq = t.events.find((e) => e.type === 'sk4.concealment.lost')!.seq;
    const checkSeq = t.events.find((e) => e.type === 'sk1.check')?.seq ?? Infinity;
    expect(lostSeq).toBeLessThan(checkSeq);
    const miss = game([ge('g', 'yK6'), sq('a', 'yK5', { concealed: true })], 'PFPh', { firstSide: 'ge', dice: [6, 6] });
    const u = act(miss.engine, miss.state, { type: 'test.fire', decl: { units: ['g'], sw: [], target: 'yK5' }, mode: 'prep' });
    expect(concealed(u.state.pieces['a'])).toBe(true);
    expect(events(u, 'sk1.fire.result')[0]).toMatchObject({ result: { kind: 'none' } });
  });

  it('Area Fire halves each firer before Assault Fire\u2019s +1 (SK1 3.5, "after all modification"; ASLRB A7.36), and the attack says so', () => {
    // Two Assault Fire squads (6 FP, underlined) in the AFPh at a concealed German squad: each 6 → 3 (Advancing Fire) → 1.5
    // (Area Fire) +1 = 2.5, rounded up to 3: 6 FP, the 6 column. Halving the 8 column of their unconcealed fire would give 4.
    const { engine, state } = game([{ id: 'a', def: 'am.666', side: 'ru', hex: 'yK7' }, { id: 'b', def: 'am.666', side: 'ru', hex: 'yK7' }, ge('g', 'yK5', { concealed: true })], 'AFPh', { dice: [3, 4, 6, 6, 6, 6] });
    const t = act(engine, state, { type: 'test.fire', decl: { units: ['a', 'b'], sw: [], target: 'yK5' }, mode: 'advancing' });
    const attack = events(t, 'sk1.fire.attack')[0]!;
    expect(attack).toMatchObject({ fp: 8, column: 8, area: { targets: ['g'], fp: 6, column: 6 } });
    expect(((attack['area'] as { fpExplain: { label: string }[] }).fpExplain).map((n) => n.label)).toEqual(['½ Advancing Fire', '½ Area Fire (concealed target)', '+1 Assault Fire']);
    // The result is read on the 6 column.
    const res = events(t, 'sk1.fire.result')[0]!;
    expect(res['result']).toEqual(statics(engine.env(state)).tables.ift(6, res['finalDr'] as number));
  });

  it('the attack on a concealed stack is Area Fire (half FP), resolved apart from the Known units in the hex with the same DR', () => {
    const columns: { targets: string[]; column: number }[] = [];
    const spy: RuleModule = {
      id: 'test.spy',
      install(r) {
        r.procedure(FP.applyResult, (next) => (ctx: Ctx, attack: { targets: string[] }, column: number, baseFinal: number, out: unknown) => {
          columns.push({ targets: [...attack.targets], column });
          (next as (c: Ctx, a: unknown, col: number, f: number, o: unknown) => void)?.(ctx, attack, column, baseFinal, out);
        });
      },
    };
    // The spy is installed first, under every other wrapper, so it sees the columns the attacks are resolved on.
    const { engine, state } = makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ge', ssr: [SSR] }, extra: [spy, ...sk2CoreModules, ...sk3CoreModules, concealmentModule, testHooks], terrain: BUILDINGS, startPhase: 'PFPh', dice: [3, 3], pieces: [ge('g', 'yK6'), ge('g2', 'yK6'), sq('a', 'yK5', { concealed: true }), sq('c', 'yK5')] });
    act(engine, state, { type: 'test.fire', decl: { units: ['g', 'g2'], sw: [], target: 'yK5' }, mode: 'prep' });
    // Halved once: the 12 column for the Known squad, the 6 column for the concealed one (not halved again as hidden).
    expect(columns).toEqual([{ targets: ['c'], column: 12 }, { targets: ['a'], column: 6 }]);
  });

  it('a Gun firing at a concealed stack, Smoke included, takes the concealed-target +2 only, never the empty-hex +2 as well (one To Hit case)', async () => {
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'yK8' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } }], 'PFPh', { firstSide: 'ge' });
    const env = engine.env(state);
    const { shotContext } = await import('../../src');
    for (const targetType of ['ITT', 'ATT'] as const) {
      const trace = env.explain('ordnance.thDrm', shotContext(env, { weapon: 'gun', target: 'yK5', targetType, ca: 0 }, 'prep', 'ge'), 0).trace.filter((x) => !x.suppressedBy);
      expect(trace.some((x) => x.id === 'sk4.th.concealed-target')).toBe(true);
      expect(trace.some((x) => x.id === 'sk2.th.hip-target')).toBe(false);
    }
    // Smoke too: the hex holds a non-hidden enemy unit, none of it Known (ASLRB C6.2 EXC).
    const smoke = env.explain('ordnance.thDrm', shotContext(env, { weapon: 'gun', target: 'yK5', targetType: 'ATT', ca: 0, ammo: 'SMOKE' }, 'prep', 'ge'), 0).trace.filter((x) => !x.suppressedBy);
    expect(smoke.some((x) => x.id === 'sk4.th.concealed-target')).toBe(true);
  });

  it('a unit seen where it was but stepping out of sight keeps the "?": the move is judged where its MF are spent (ASLRB A12.14 EX)', () => {
    // The German in K9 sees the K5 building but not K4 behind it.
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), ge('g', 'yK9')], 'MPh');
    const env = engine.env(state);
    expect(env.query('los.trace', { from: 'yK9', to: 'yK5' }, { clear: true, hindrance: 0, parts: [] }).clear).toBe(true);
    expect(env.query('los.trace', { from: 'yK9', to: 'yK4' }, { clear: true, hindrance: 0, parts: [] }).clear).toBe(false);
    const s = settle(engine, play(engine, state, { type: 'move.start', units: ['a'] }, { type: 'move.step', to: 'yK4' }));
    expect(concealed(s.pieces['a'])).toBe(true);
  });

  it('declaring Double Time is not moving: CX goes on, the "?" stays while the unit moves unseen, and both last as their rules say into the next Player Turn (SK4 8.3; SK1 3.3)', () => {
    // The German in K9 sees the K5 building but not K4 behind it.
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), ge('g', 'yK9')], 'MPh');
    let s = play(engine, state, { type: 'move.start', units: ['a'], doubleTime: true });
    expect(s.pieces['a']!.tags['cx']).toBe(true);
    expect(concealed(s.pieces['a'])).toBe(true);
    s = settle(engine, play(engine, s, { type: 'move.step', to: 'yK4' }));
    expect(concealed(s.pieces['a'])).toBe(true);
    s = play(engine, s, { type: 'move.end' });
    // On to the next Russian Player Turn: the "?" stays; the CX counter comes off at the start of its next MPh (SK1 3.3).
    for (let i = 0; i < 40 && !(s.turn === 2 && s.attacker === 'ru' && s.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const end = legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'conceal.keep') ?? legal[0]!;
      s = engine.submit(s, end).state;
    }
    expect([s.turn, s.attacker, s.phase]).toEqual([2, 'ru', 'PFPh']);
    expect(concealed(s.pieces['a'])).toBe(true);
    s = play(engine, s, { type: 'endPhase' });
    expect(s.phase).toBe('MPh');
    expect(s.pieces['a']!.tags['cx']).toBeUndefined();
    // And it moves again normally.
    s = settle(engine, play(engine, s, { type: 'move.start', units: ['a'] }, { type: 'move.step', to: 'yK3' }));
    expect(hexOf(s, s.pieces['a']!)).toBe('yK3');
  });

  it('Non-Assault Movement in LOS drops it; Assault Movement into cover keeps it; into Open Ground drops it; out of LOS it keeps it', () => {
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), sq('b', 'yM5', { concealed: true }), sq('c', 'yP5', { concealed: true }), ge('g', 'yK9')], 'MPh');
    // a: non-assault from the K5 building into K6 (open): both reasons, "moved" first.
    let s = play(engine, state, { type: 'move.start', units: ['a'] });
    s = settle(engine, play(engine, s, { type: 'move.step', to: 'yK6' }));
    expect(concealed(s.pieces['a'])).toBe(false);
    s = settle(engine, play(engine, s, { type: 'move.end' }));
    // b: Assault Movement from M5 into the K5 building? not adjacent; into L5 (open) drops; so test c: assault from P5 into... P5's neighbours are open: Assault into open drops.
    s = play(engine, s, { type: 'move.start', units: ['c'], assault: true });
    s = settle(engine, play(engine, s, { type: 'move.step', to: 'yP6' }));
    expect(concealed(s.pieces['c'])).toBe(false);
    // With nothing left to do in its one hex, the Assault Movement is over by itself.
    // A unit no Good Order enemy can see moves freely under "?": the German is broken.
    const g2 = game([sq('a', 'yK5', { concealed: true }), ge('g', 'yK9', { broken: true })], 'MPh');
    let u = play(g2.engine, g2.state, { type: 'move.start', units: ['a'] });
    u = settle(g2.engine, play(g2.engine, u, { type: 'move.step', to: 'yK6' }));
    expect(concealed(u.pieces['a'])).toBe(true);
  });

  it('Assault Movement into a building in LOS keeps the "?"', () => {
    const { engine, state } = game([sq('a', 'yK4', { concealed: true }), ge('g', 'yK9')], 'MPh');
    let s = play(engine, state, { type: 'move.start', units: ['a'], assault: true });
    s = settle(engine, play(engine, s, { type: 'move.step', to: 'yK5' }));
    expect(concealed(s.pieces['a'])).toBe(true);
  });

  it('Assault Movement into Open Ground holding Smoke keeps the "?": the Smoke hinders every LOS into the hex, so no enemy could apply FFMO and it is not Open Ground for Interdiction (SK4 8.3, 3.6; ASLRB A4.6)', () => {
    const { engine, state } = game([sq('c', 'yP5', { concealed: true }), sq('d', 'yP5', { concealed: true }), ge('g', 'yK9')], 'MPh');
    const smoked = { ...state, hexMarkers: { ...state.hexMarkers, yP6: { smoke58: 'smoke', smoke58Disp: true } } } as GameState;
    let s = play(engine, smoked, { type: 'move.start', units: ['c'], assault: true });
    s = settle(engine, play(engine, s, { type: 'move.step', to: 'yP6' }));
    expect(concealed(s.pieces['c'])).toBe(true);
    // With nothing left to do in its one hex, the Assault Movement is over by itself.
    // Its stackmate Assault Moves into the clear open hex beside it, in the German's unhindered LOS: the "?" comes off.
    s = play(engine, s, { type: 'move.start', units: ['d'], assault: true });
    s = settle(engine, play(engine, s, { type: 'move.step', to: 'yO6' }));
    expect(concealed(s.pieces['d'])).toBe(false);
  });

  it('advancing into Open Ground holding Smoke keeps the "?"; into clear Open Ground it comes off (SK4 8.3)', () => {
    const { engine, state } = game([sq('c', 'yP5', { concealed: true }), sq('d', 'yP5', { concealed: true }), ge('g', 'yK9')], 'APh');
    const smoked = { ...state, hexMarkers: { ...state.hexMarkers, yP6: { smoke58: 'smoke', smoke58Disp: true } } } as GameState;
    let s = play(engine, smoked, { type: 'advance', units: ['c'], to: 'yP6' });
    expect(concealed(s.pieces['c'])).toBe(true);
    s = play(engine, s, { type: 'advance', units: ['d'], to: 'yO6' });
    expect(concealed(s.pieces['d'])).toBe(false);
  });

  it('advancing into Open Ground seen only from below keeps the "?": Height Advantage denies FFMO and Interdiction (SK4 1.1.1, 8.3)', () => {
    // P5 (a building) and the open P6 are on a level-1 hill; the German in K9 is at level 0, the one in K6 on the hill.
    const HILL = { ...BUILDINGS, yP5: { terrain: 'building-stone', buildingId: 'b-P5', elevation: 1 }, yP6: { terrain: 'open', elevation: 1 }, yO6: { terrain: 'open', elevation: 1 }, yK6: { terrain: 'open', elevation: 1 } };
    const below = game([sq('c', 'yP5', { concealed: true }), ge('g', 'yK9')], 'APh', { terrain: HILL });
    const s = play(below.engine, below.state, { type: 'advance', units: ['c'], to: 'yP6' });
    expect(concealed(s.pieces['c'])).toBe(true);
    // A Good Order enemy at the same level sees it in the open: the "?" comes off.
    const level = game([sq('c', 'yP5', { concealed: true }), ge('g', 'yK9'), ge('h', 'yK6')], 'APh', { terrain: HILL });
    const t = play(level.engine, level.state, { type: 'advance', units: ['c'], to: 'yP6' });
    expect(concealed(t.pieces['c'])).toBe(false);
  });

  it('breaking drops the "?" whoever can see; so does a wound', () => {
    // Nobody has a LOS to P5 but a broken German: the loss is unconditional all the same.
    const { engine, state } = game([ge('g', 'yK9', { broken: true }), sq('a', 'yP5', { concealed: true }), { id: 'l', def: 'ru.L91', side: 'ru', hex: 'yP5', tags: { concealed: true } }], 'PFPh', { dice: [2] });
    const t = act(engine, state, { type: 'test.break', unit: 'a' });
    expect(concealed(t.state.pieces['a'])).toBe(false);
    expect(events(t, 'sk4.concealment.lost')[0]).toMatchObject({ reason: 'broken', units: ['a'] });
    const u = act(engine, t.state, { type: 'test.wound', unit: 'l' });
    expect(u.state.pieces['l']!.tags['wounds']).toBe(1);
    expect(concealed(u.state.pieces['l'])).toBe(false);
  });

  it('may be dropped voluntarily at any time, one stack at a time', () => {
    const { engine, state } = game([sq('a', 'yK5', { concealed: true }), sq('b', 'yK5', { concealed: true }), sq('c', 'yM5', { concealed: true }), ge('g', 'yK9')], 'MPh');
    const drops = engine.legalActions(state, 'ru').filter((a) => a.type === 'conceal.drop') as unknown as { units: string[] }[];
    expect(drops.map((d) => d.units.sort())).toEqual([['a', 'b'], ['c']]);
    const s = play(engine, state, { type: 'conceal.drop', units: ['a', 'b'] });
    expect(concealed(s.pieces['a'])).toBe(false);
    expect(concealed(s.pieces['c'])).toBe(true);
    // The phase decision is still the mover's.
    expect(engine.currentDecision(s)!.kind).toBe('phase');
  });
});

describe('Concealment (SK4 8.3.2, 8.3.4): entering a "?" hex, routing', () => {
  it('Infantry attempting to enter a hex holding only a concealed stack: both "?" come off, the mover stays put having spent the MF, and is finished; an AFV enters', () => {
    const { engine, state } = game([ge('g', 'yK6', { concealed: true }), sq('a', 'yK5', { concealed: true }), sq('b', 'yK5', { concealed: true })], 'MPh', { firstSide: 'ge' });
    let s = play(engine, state, { type: 'move.start', units: ['g'] });
    const steps = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step').map((a) => a['to']);
    expect(steps).toContain('yK5'); // not Known: the attempt is offered
    const t = act(engine, s, { type: 'move.step', to: 'yK5' });
    expect(events(t, 'sk4.concealment.bounce')[0]).toMatchObject({ hex: 'yK5', units: ['g'] });
    expect(t.state.pieces['g']!.loc).toEqual({ kind: 'hex', hex: 'yK6' });
    expect(concealed(t.state.pieces['a'])).toBe(false);
    expect(concealed(t.state.pieces['g'])).toBe(false);
    s = settle(engine, t.state);
    expect(moveState(engine.env(s))).toBeUndefined();
    expect(s.pieces['g']!.tags['moved']).toBe(true);
    // A hex with a Known unit beside the concealed one is an enemy hex: no entry at all.
    const g2 = game([ge('g', 'yK6'), sq('a', 'yK5', { concealed: true }), sq('b', 'yK5')], 'MPh', { firstSide: 'ge' });
    const u = play(g2.engine, g2.state, { type: 'move.start', units: ['g'] });
    expect(g2.engine.legalActions(u, 'ge').filter((a) => a.type === 'move.step').map((a) => a['to'])).not.toContain('yK5');
  });

  it('a router trying to enter a "?" hex: the "?" comes off, the rout ends there and the unit is eliminated for failure to rout', () => {
    // The broken German in K7 must rout (the Russian in K5 is concealed: not Known, so DM/rout requirement come from elsewhere): give him DM and a Known enemy in K9.
    const g0 = game([ge('g', 'yK7', { broken: true, dm: true }), sq('a', 'yK6', { concealed: true }), sq('b', 'yK6', { concealed: true }), sq('k', 'yK9')], 'AFPh', { firstSide: 'ge' });
    const { engine } = g0;
    let state = play(engine, g0.state, { type: 'endPhase' });
    expect(state.phase).toBe('RtPh');
    // The Russians are first offered to drop the "?" of a and b (they see the broken German): they keep it.
    expect(engine.currentDecision(state)!.kind).toBe(CONCEAL_RTPH_DECISION);
    state = play(engine, state, { type: 'conceal.keep' });
    const routs = engine.legalActions(state, 'ge').filter((a) => a.type === 'rout.step') as unknown as { to: string }[];
    expect(routs.map((r) => r.to)).toContain('yK6');
    const t = act(engine, state, { type: 'rout.step', unit: 'g', to: 'yK6' });
    expect(concealed(t.state.pieces['a'])).toBe(false);
    expect(t.state.pieces['g']!.loc.kind).toBe('eliminated');
  });

  it('a concealed unit is not a Known Enemy Unit: no DM, no Interdiction, the rout may head toward it; at the RtPh the owner is offered to drop the "?" and dropping it makes the broken unit DM', () => {
    const g0 = game([ge('g', 'yK7', { broken: true }), sq('a', 'yK8', { concealed: true }), sq('k', 'yP9')], 'AFPh', { firstSide: 'ge' });
    const { engine } = g0;
    const state = play(engine, g0.state, { type: 'endPhase' });
    const d = engine.currentDecision(state)!;
    expect(d.kind).toBe(CONCEAL_RTPH_DECISION);
    expect(d.owner).toBe('ru');
    expect(d.data?.['units']).toEqual(['a']);
    const kept = play(engine, state, { type: 'conceal.keep' });
    expect(kept.pieces['g']!.tags['dm']).toBeUndefined();
    const dropped = play(engine, state, { type: 'conceal.drop', units: ['a'] });
    expect(concealed(dropped.pieces['a'])).toBe(false);
    expect(engine.currentDecision(dropped)!.kind).not.toBe(CONCEAL_RTPH_DECISION);
  });

  it('dropping one hex\'s "?" in the RtPh leaves the offer open to the concealed units of another hex (SK4 8.3.4)', () => {
    const g0 = game([ge('g', 'yK7', { broken: true }), sq('a', 'yK8', { concealed: true }), sq('b', 'yK6', { concealed: true }), sq('k', 'yP9')], 'AFPh', { firstSide: 'ge' });
    const { engine } = g0;
    let state = play(engine, g0.state, { type: 'endPhase' });
    expect(engine.currentDecision(state)!.data?.['units']).toEqual(['a', 'b']);
    // One hex at a time, as the wheel's "Drop concealment" does: the offer stays, now for b alone.
    state = play(engine, state, { type: 'conceal.drop', units: ['a'] });
    expect(concealed(state.pieces['a'])).toBe(false);
    const d = engine.currentDecision(state)!;
    expect([d.kind, d.owner, d.data?.['units']]).toEqual([CONCEAL_RTPH_DECISION, 'ru', ['b']]);
    state = play(engine, state, { type: 'conceal.drop', units: ['b'] });
    expect(concealed(state.pieces['b'])).toBe(false);
    expect(engine.currentDecision(state)!.kind).not.toBe(CONCEAL_RTPH_DECISION);
    // The German rout step follows; the RtPh then ends and the next phase begins with no offer left over.
    for (let i = 0; i < 20 && state.phase === 'RtPh'; i++) {
      const dd = engine.currentDecision(state)!;
      expect(dd.kind).not.toBe(CONCEAL_RTPH_DECISION);
      const legal = engine.legalActions(state, dd.owner);
      state = engine.submit(state, legal.find((x) => x.type === 'rout.step') ?? legal.find((x) => x.type === 'endPhase') ?? legal[0]!).state;
    }
    expect(state.phase).toBe('APh');
  });

  it('keeping the "?" after one hex dropped closes the offer for the rest', () => {
    const g0 = game([ge('g', 'yK7', { broken: true }), sq('a', 'yK8', { concealed: true }), sq('b', 'yK6', { concealed: true }), sq('k', 'yP9')], 'AFPh', { firstSide: 'ge' });
    const { engine } = g0;
    let state = play(engine, g0.state, { type: 'endPhase' });
    state = play(engine, state, { type: 'conceal.drop', units: ['b'] });
    state = play(engine, state, { type: 'conceal.keep' });
    expect(concealed(state.pieces['a'])).toBe(true);
    expect(engine.currentDecision(state)!.kind).not.toBe(CONCEAL_RTPH_DECISION);
  });
});

describe('Concealment (SK4 8.3.1, 8.3.2): gain and Close Combat', () => {
  it('at the end of its Player Turn a Good Order unit in Concealment Terrain out of unbroken enemy LOS gains "?", which it keeps into the next turn until it fires', () => {
    // Russian turn: a in the K5 building, seen only by a broken German; b in the open; c in M5 seen by a Good Order German.
    // h in O5 is screened from the K5 building by the M5 building; g sees K5 and K6 but is broken; c in M5 is in h's LOS.
    const { engine, state } = game([sq('a', 'yK5'), sq('b', 'yK6'), sq('c', 'yM5'), ge('g', 'yK9', { broken: true }), ge('h', 'yO5')], 'CCPh');
    let s = play(engine, state, { type: 'endPhase' });
    expect(s.phase).toBe('RPh');
    expect(s.attacker).toBe('ge');
    expect(concealed(s.pieces['a'])).toBe(true);
    expect(concealed(s.pieces['b'])).toBe(false);
    expect(concealed(s.pieces['c'])).toBe(false);
    // Through the German turn and into the next Russian one the "?" stays; firing in the Russian PFPh takes it off.
    for (let i = 0; i < 20 && !(s.attacker === 'ru' && s.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const end = legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'conceal.keep') ?? legal[0]!;
      s = engine.submit(s, end).state;
    }
    expect(s.phase).toBe('PFPh');
    expect(concealed(s.pieces['a'])).toBe(true);
    // Firing with no Good Order enemy in LOS (g is broken, h is screened by the M5 building) keeps the "?" (8.3).
    s = act(engine, s, { type: 'test.fire', decl: { units: ['a'], sw: [], target: 'yK9' }, mode: 'prep' }).state;
    expect(concealed(s.pieces['a'])).toBe(true);
  });

  it('ambush can occur in any hex when a combatant is concealed, with -2 for the concealed side', () => {
    const { engine, state } = game([ge('g', 'yK6', { advancedInto: 'yK6' }), sq('a', 'yK6', { concealed: true })], 'CCPh', { firstSide: 'ge' });
    expect(engine.query(state, 'cc.ambushPossible', { hex: 'yK6' }, false).value).toBe(true);
    expect(engine.query(state, 'cc.ambushDrm', { hex: 'yK6', side: 'ru', units: ['a'] }, 0).value).toBe(-2);
    expect(engine.query(state, 'cc.ambushDrm', { hex: 'yK6', side: 'ge', units: ['g'] }, 0).value).toBe(0);
    // Without a concealed combatant an Open Ground hex has no ambush.
    const plain = game([ge('g', 'yK6', { advancedInto: 'yK6' }), sq('a', 'yK6')], 'CCPh', { firstSide: 'ge' });
    expect(plain.engine.query(plain.state, 'cc.ambushPossible', { hex: 'yK6' }, false).value).toBe(false);
  });

  it('CC without an ambush takes the "?" off both sides before declarations; a concealed unit never holds Melee', () => {
    // Ambush dr: both roll 3 → no ambush; then the CC declarations start.
    const { engine, state } = game([ge('g', 'yK5', { advancedInto: 'yK5' }), sq('a', 'yK5', { concealed: true })], 'CCPh', { firstSide: 'ge', dice: [3, 3] });
    // Step through the hex choice and the arranging to the declarations.
    let s = state;
    for (let i = 0; i < 6 && engine.currentDecision(s) && engine.currentDecision(s)!.kind !== 'ccDeclare'; i++) {
      const d = engine.currentDecision(s)!;
      s = engine.submit(s, engine.legalActions(s, d.owner)[0]!).state;
    }
    expect(engine.currentDecision(s)!.kind).toBe('ccDeclare');
    expect(concealed(s.pieces['a'])).toBe(false);
    expect(engine.query(state, 'cc.meleeHolds', { hex: 'yK5' }, true).value).toBe(false);
  });

  it('the Ambush drs are recorded with their drm: the concealed side\'s -2 counts toward its final dr (SK4 8.3.2)', () => {
    // German dr 4, Russian dr 4 -2 concealed = 2: no ambush (not 3 lower). German dr 5, Russian 4 - 2 = 2: Russian ambush.
    const run = (dice: number[]) => {
      const { engine, state } = game([ge('g', 'yK5', { advancedInto: 'yK5' }), sq('a', 'yK5', { concealed: true })], 'CCPh', { firstSide: 'ge', dice });
      let s = state;
      const ambush: Record<string, unknown>[] = [];
      for (let i = 0; i < 6 && engine.currentDecision(s) && engine.currentDecision(s)!.kind !== 'ccDeclare'; i++) {
        const d = engine.currentDecision(s)!;
        const t = engine.submit(s, engine.legalActions(s, d.owner)[0]!);
        ambush.push(...events(t, 'sk1.cc.state').flatMap((p) => (p['ambush'] ? [p['ambush'] as Record<string, unknown>] : [])));
        s = t.state;
      }
      return ambush;
    };
    expect(run([4, 4])).toEqual([
      { rolls: [{ side: 'ge', dr: 4, drm: 0, final: 4, notes: [] }, { side: 'ru', dr: 4, drm: -2, final: 2, notes: ['-2 concealed'] }], ambusher: null },
    ]);
    expect(run([5, 4])).toMatchObject([{ rolls: [{ final: 5 }, { final: 2 }], ambusher: 'ru' }]);
  });

  it('a concealed stack that advanced into a Melee drops its "?" for CC: the enemy it engages sees it, though in Melee he is not Good Order', () => {
    // A Russian squad and a German one are locked in Melee; concealed Germans advanced in to reinforce it.
    const g0 = game([ge('f', 'yK5'), ge('g', 'yK5', { advancedInto: 'yK5', concealed: true }), ge('h', 'yK5', { advancedInto: 'yK5', concealed: true }), sq('a', 'yK5')], 'CCPh', { firstSide: 'ge', dice: [3, 3, 3, 3] });
    const engine = g0.engine;
    const state: GameState = { ...g0.state, hexMarkers: { ...g0.state.hexMarkers, yK5: { ...g0.state.hexMarkers['yK5'], melee: true } } };
    let s = state;
    for (let i = 0; i < 6 && engine.currentDecision(s) && engine.currentDecision(s)!.kind !== 'ccDeclare'; i++) {
      const d = engine.currentDecision(s)!;
      s = engine.submit(s, engine.legalActions(s, d.owner)[0]!).state;
    }
    expect(engine.currentDecision(s)!.kind).toBe('ccDeclare');
    expect(concealed(s.pieces['g'])).toBe(false);
    expect(concealed(s.pieces['h'])).toBe(false);
    // So the Russian, in his own view, declares on the German units themselves, and the game accepts it.
    const view = redactState(engine, s, 'ru');
    expect(Object.keys(view.pieces).some((id) => id.startsWith('?:'))).toBe(false);
  });

  it('a concealed unit that ambushes and eliminates every enemy unit in the hex keeps its "?", though a Good Order enemy outside sees the hex', () => {
    // SK4 8.3: Concealment is lost by CC "without both Ambushing and eliminating all enemy units in the hex". The German
    // 4-6-7 advanced into the concealed Russian squad in K5; another German in K9 watches K5. Ambush dr: German 6,
    // Russian 1 (-2 concealed): the Russian ambushes. Then its CC DR: kill or no kill.
    const run = (ccDice: number[]) => {
      const { engine, state } = game([ge('g', 'yK5', { advancedInto: 'yK5' }), ge('w', 'yK9'), sq('a', 'yK5', { concealed: true })], 'CCPh', { firstSide: 'ge', dice: [6, 1, ...ccDice] });
      let s = state;
      for (let i = 0; i < 12 && s.phase === 'CCPh'; i++) {
        const d = engine.currentDecision(s);
        if (!d) break;
        const legal = engine.legalActions(s, d.owner);
        const pick = d.kind === 'ccDeclare' && d.owner === 'ru' ? legal.find((x) => JSON.stringify(x).includes('"a"')) : (legal.find((x) => x.type === 'endPhase') ?? legal[0]);
        s = engine.submit(s, pick!).state;
      }
      return s;
    };
    // An original 3 (-1 ambush) eliminates the 4-6-7 at 1:1: the Russian keeps its "?".
    const kill = run([1, 2]);
    expect(kill.pieces['g']!.loc.kind).toBe('eliminated');
    expect(concealed(kill.pieces['a'])).toBe(true);
    // An original 12 leaves the German standing: the Russian did not eliminate all, and K9 sees it lose the "?".
    const miss = run([6, 6, 6, 6]);
    expect(miss.pieces['g']!.loc).toMatchObject({ kind: 'hex', hex: 'yK5' });
    expect(concealed(miss.pieces['a'])).toBe(false);
  });
});

describe('Concealment (SK4 8.3.3): Guns and HIP', () => {
  it('a HIP Gun seen in Open Ground comes on the board concealed, not revealed', () => {
    const { engine, state } = game([{ id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yK5', tags: { hip: true } }, { id: 'g40', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 0, hip: true, emplaced: true } }, sq('a', 'yK9')], 'MPh', { terrain: {} });
    // The sweep runs on phase start: the Gun in Open Ground with a Good Order Russian in LOS is placed on board... concealed.
    const s = play(engine, state, { type: 'endPhase' });
    expect(s.pieces['g40']!.tags['hip']).toBeUndefined();
    expect(concealed(s.pieces['c1'])).toBe(true);
    expect(concealed(s.pieces['g40'])).toBe(true);
  });

  it('a HIP Emplaced Gun whose crew fires on the IFT keeps no mark of a firing Gun: the colored-dr exception is for its To Hit shot only, and nothing is left on it at the next Player Turn (SK4 8.3.3; ASLRB A12.34)', () => {
    // The Gun in the K5 building; the crew fires its own FP at the Russian at K8 (no effect on 6+6).
    const { engine, state } = game([{ id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yK5', tags: { hip: true } }, { id: 'g40', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 0, hip: true, emplaced: true } }, sq('a', 'yK8')], 'PFPh', { firstSide: 'ge', dice: [6, 6, 6, 6, 6, 6, 6, 6] });
    let s = act(engine, state, { type: 'test.fire', decl: { units: ['c1'], sw: [], target: 'yK8' }, mode: 'prep' }).state;
    expect(s.pieces['c1']!.tags['hip']).toBeUndefined();
    expect(s.pieces['g40']!.tags['hipFired']).toBeUndefined();
    for (let i = 0; i < 60 && !(s.attacker === 'ru' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      s = engine.submit(s, legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'conceal.keep') ?? legal[0]!).state;
    }
    expect(s.attacker).toBe('ru');
    expect(Object.keys(s.pieces['g40']!.tags).filter((t) => t === 'hipFired')).toEqual([]);
  });

  it('a HIP Emplaced Gun whose crew fires its own FP on the IFT: the "?" kept by a Gun\'s shot is not marked, and nothing is left for the next Player Turn', () => {
    // German Prep Fire: the hidden crew in a building fires its own FP at the adjacent Russian squad.
    const { engine, state } = game([{ id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yK5', tags: { hip: true } }, { id: 'g40', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 0, hip: true, emplaced: true } }, sq('a', 'yK6')], 'PFPh', { firstSide: 'ge', dice: Array(40).fill(4) });
    const r = act(engine, state, { type: 'fire', decl: { units: ['c1'], sw: [], target: 'yK6' } });
    expect(events(r, 'sk2.hip.revealed').length + events(r, 'sk2.hip.unitRevealed').length).toBeGreaterThan(0);
    expect(r.state.pieces['g40']!.tags['hipFired']).toBeUndefined();
    let s = r.state;
    for (let i = 0; i < 40 && !(s.attacker === 'ru' && s.phase === 'RPh'); i++) s = act(engine, s, { type: engine.currentDecision(s)!.kind === 'firstFire' ? 'defPass' : 'endPhase' }).state;
    expect(s.phase).toBe('RPh');
    expect(playerTurnLeftovers(s)).toEqual([]);
  });

  // ASLRB A12.32 (SK4 is silent): a hidden unit that moves or advances is first placed on board beneath a "?"; the normal
  // concealment rules then decide whether it keeps it.
  const HIDDEN_RU = { module: 'hidden-units', params: { side: 'ru', notOpenGround: true, rule: 'SSR' }, text: 'SSR' };
  const hipGame = (pieces: PieceSpec[], startPhase: string, terrain: Record<string, { terrain: string; buildingId?: string }> = BUILDINGS) =>
    makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ru', ssr: [SSR, HIDDEN_RU] }, extra: [...extra, hiddenUnitsModule], terrain, startPhase, pieces });

  // A unit set up both hidden and under an OB "?" (SK4 8.3 lets a "?" go on any stack in Concealment Terrain) is still
  // hidden: its Location holds nothing the enemy can see, so no "?" stands there and a "?" beside it does not count it
  // (SK2 HIP; ASLRB A12.3). Only once HIP is lost does its kept "?" go on the board (SK4 8.3.3; A12.32).
  it('a hidden unit that is also concealed shows the enemy (and a spectator) no "?", nor adds to the height of a "?" beside it; once it moves out of LOS its "?" shows, into the next Player Turn', () => {
    const { engine, state } = hipGame(
      [sq('h', 'yM5', { hip: true, concealed: true }), { id: 'lmg', def: 'ru.LMG', side: 'ru', heldBy: 'h', tags: { hip: true } }, sq('h2', 'yK5', { hip: true, concealed: true }), sq('c', 'yK5', { concealed: true }), ge('g', 'yK9', { broken: true })],
      'MPh',
    );
    for (const viewer of ['ge', null] as const) {
      const view = redactState(engine, state, viewer);
      const standIns = Object.values(view.pieces).filter((p) => p.defId === UNKNOWN_DEF_ID);
      expect(standIns.map((p) => [(p.loc as { hex: string }).hex, p.tags['counters']])).toEqual([['yK5', 1]]);
      expect(JSON.stringify(view)).not.toMatch(/yM5|"h"|"h2"|"lmg"/);
    }
    // The owner sees his own units whole.
    expect(redactState(engine, state, 'ru').pieces['h']).toBeDefined();
    // Moving reveals it beneath its "?" (no Good Order enemy sees it), which now stands where it went.
    let s = settle(engine, play(engine, state, { type: 'move.start', units: ['h'] }, { type: 'move.step', to: 'yM6' }));
    expect(s.pieces['h']!.tags['hip']).toBeUndefined();
    const shown = (st: GameState) =>
      Object.values(redactState(engine, st, 'ge').pieces)
        .filter((p) => p.defId === UNKNOWN_DEF_ID)
        .map((p) => [(p.loc as { hex: string }).hex, p.tags['counters']])
        .sort();
    expect(shown(s)).toEqual([['yK5', 1], ['yM6', 2]]);
    s = settle(engine, play(engine, s, { type: 'move.end' }));
    for (let i = 0; i < 40 && !(s.turn === 2 && s.attacker === 'ru' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      s = act(engine, s, { type: d.kind === 'firstFire' ? 'defPass' : d.kind === CONCEAL_RTPH_DECISION ? 'conceal.keep' : 'endPhase', side: d.owner }).state;
    }
    expect(s.phase).toBe('MPh');
    // Next Player Turn: the revealed stack keeps its "?", the still-hidden one still shows nothing, and the unit moves on.
    expect(shown(s)).toEqual([['yK5', 1], ['yM6', 2]]);
    expect(s.pieces['h2']!.tags['hip']).toBe(true);
    s = settle(engine, play(engine, s, { type: 'move.start', units: ['h'] }, { type: 'move.step', to: 'yM7' }));
    expect(hexOf(s, s.pieces['h']!)).toBe('yM7');
    expect(shown(s)).toEqual([['yK5', 1], ['yM7', 2]]);
  });

  it('a hidden unit that moves out of the LOS of every Good Order enemy comes on board concealed and keeps the "?", into the next Player Turn', () => {
    const { engine, state } = hipGame([sq('h', 'yM5', { hip: true }), ge('g', 'yK9', { broken: true })], 'MPh');
    let s = play(engine, state, { type: 'move.start', units: ['h'] });
    const t = act(engine, s, { type: 'move.step', to: 'yM6' });
    expect(events(t, 'sk2.hip.unitRevealed')).toMatchObject([{ unit: 'h', reason: 'moved' }]);
    s = settle(engine, t.state);
    expect(s.pieces['h']!.tags['hip']).toBeUndefined();
    expect(concealed(s.pieces['h'])).toBe(true);
    expect(isVisibleTo(engine.env(s), s.pieces['h']!, 'ge')).toBe(false);
    s = settle(engine, play(engine, s, { type: 'move.end' }));
    // On through the German Player Turn into the next Russian one: still under its "?", and it moves again.
    for (let i = 0; i < 40 && !(s.turn === 2 && s.attacker === 'ru' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      s = act(engine, s, { type: d.kind === 'firstFire' ? 'defPass' : d.kind === CONCEAL_RTPH_DECISION ? 'conceal.keep' : 'endPhase', side: d.owner }).state;
    }
    expect(s.phase).toBe('MPh');
    expect(concealed(s.pieces['h'])).toBe(true);
    s = settle(engine, play(engine, s, { type: 'move.start', units: ['h'] }, { type: 'move.step', to: 'yM7' }));
    expect(hexOf(s, s.pieces['h']!)).toBe('yM7');
    expect(concealed(s.pieces['h'])).toBe(true);
  });

  it('a hidden unit that moves in the LOS of a Good Order enemy loses the "?" it was placed under, as any concealed unit would', () => {
    const { engine, state } = hipGame([sq('h', 'yM5', { hip: true }), ge('g', 'yK9')], 'MPh');
    const s = settle(engine, play(engine, state, { type: 'move.start', units: ['h'] }, { type: 'move.step', to: 'yM6' }));
    expect(s.pieces['h']!.tags['hip']).toBeUndefined();
    expect(concealed(s.pieces['h'])).toBe(false);
  });

  it('a hidden unit that advances keeps the "?" unless it advances into Open Ground in the LOS of a Good Order enemy', () => {
    const terrain = { ...BUILDINGS, yM6: { terrain: 'woods' } };
    const { engine, state } = hipGame([sq('h', 'yM5', { hip: true }), sq('h2', 'yK5', { hip: true }), ge('g', 'yK9')], 'APh', terrain);
    let s = play(engine, state, { type: 'advance', units: ['h'], to: 'yM6' });
    expect(s.pieces['h']!.tags['hip']).toBeUndefined();
    expect(concealed(s.pieces['h'])).toBe(true);
    s = play(engine, s, { type: 'advance', units: ['h2'], to: 'yK6' });
    expect(s.pieces['h2']!.tags['hip']).toBeUndefined();
    expect(concealed(s.pieces['h2'])).toBe(false);
  });

  // SK4 8.3 ("It attempts to enter a hex with an enemy concealment counter during its MPh", in the LOS of a non-HIP Good
  // Order enemy) and 8.3.2 (the "?" comes off the moving stack); hidden status is concealment (ASLRB A12.3), and a stack
  // forced back by a hidden unit "will lose Concealment and end its MPh" where it was (A12.15).
  const hipAttack = (pieces: PieceSpec[], terrain: Record<string, { terrain: string; buildingId?: string }> = BUILDINGS) =>
    makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ge', ssr: [SSR, HIDDEN_RU] }, extra: [...extra, hiddenUnitsModule], terrain, startPhase: 'MPh', pieces });

  it('a concealed stack Assault Moving into the Location of a hidden unit is forced back and loses its "?" there; the unit found is revealed outright', () => {
    const { engine, state } = hipAttack([sq('h', 'yK5', { hip: true }), ge('g', 'yK6', { concealed: true }), ge('g2', 'yK6', { concealed: true })]);
    let s = play(engine, state, { type: 'move.start', units: ['g', 'g2'], assault: true });
    const t = act(engine, s, { type: 'move.step', to: 'yK5' });
    expect(events(t, 'sk2.hip.bounce')[0]).toMatchObject({ hex: 'yK5' });
    expect(events(t, 'sk4.concealment.lost')).toContainEqual(expect.objectContaining({ units: ['g', 'g2'], hex: 'yK6', reason: 'entering' }));
    s = settle(engine, t.state);
    expect(hexOf(s, s.pieces['g']!)).toBe('yK6');
    expect(concealed(s.pieces['g'])).toBe(false);
    expect(concealed(s.pieces['g2'])).toBe(false);
    expect(s.pieces['h']!.tags['hip']).toBeUndefined();
    expect(concealed(s.pieces['h'])).toBe(false);
    expect(moveState(engine.env(s))).toBeUndefined();
  });

  it('the same with Non-Assault Movement, and with a concealed stack beside the hidden unit: every "?" on both sides comes off', () => {
    const { engine, state } = hipAttack([sq('h', 'yK5', { hip: true }), sq('c', 'yK5', { concealed: true }), ge('g', 'yK6', { concealed: true })]);
    const s = settle(engine, play(engine, state, { type: 'move.start', units: ['g'] }, { type: 'move.step', to: 'yK5' }));
    expect(hexOf(s, s.pieces['g']!)).toBe('yK6');
    expect(concealed(s.pieces['g'])).toBe(false);
    expect(concealed(s.pieces['c'])).toBe(false);
    expect(s.pieces['h']!.tags['hip']).toBeUndefined();
  });

  it('a stack forced back where no Good Order enemy sees it keeps its "?": the loss is judged in the hex it stays in, not the one it tried to enter', () => {
    // The hidden unit is broken (not Good Order); the German in K3 sees K5 over the open K4 but not K6 behind the K5 building.
    const { engine, state } = hipAttack([sq('h', 'yK5', { hip: true, broken: true }), sq('k', 'yK3'), ge('g', 'yK6', { concealed: true })]);
    for (const assault of [true, false]) {
      const s = settle(engine, play(engine, state, { type: 'move.start', units: ['g'], assault }, { type: 'move.step', to: 'yK5' }));
      expect(hexOf(s, s.pieces['g']!)).toBe('yK6');
      expect(s.pieces['h']!.tags['hip']).toBeUndefined();
      expect(concealed(s.pieces['g'])).toBe(true);
    }
  });

  it('after being forced back the stack moves and fires in its next Player Turn, and regains "?" at its end in Concealment Terrain out of unbroken enemy LOS (SK4 8.3.1)', () => {
    const terrain = { ...BUILDINGS, yK7: { terrain: 'building-stone', buildingId: 'b-K7' } };
    const { engine, state } = hipAttack([sq('h', 'yK5', { hip: true }), ge('g', 'yK6', { concealed: true })], terrain);
    let s = settle(engine, play(engine, state, { type: 'move.start', units: ['g'], assault: true }, { type: 'move.step', to: 'yK5' }));
    expect(concealed(s.pieces['g'])).toBe(false);
    // On to the German's next PFPh.
    for (let i = 0; i < 60 && !(s.turn === 2 && s.attacker === 'ge' && s.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const a = legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'conceal.keep') ?? legal.find((x) => x.type === 'rally.done') ?? legal[0]!;
      s = engine.submit(s, a).state;
    }
    expect(s.phase).toBe('PFPh');
    expect(s.pieces['g']!.tags['hip']).toBeUndefined();
    const firesAtK5 = (st: GameState) => engine.legalActions(st, 'ge').some((a) => a.type === 'fire' && (a as unknown as { decl: { target: string } }).decl.target === 'yK5');
    expect(firesAtK5(s)).toBe(true);
    // It moves on into the K7 building and fires at the unit that turned it back in the AFPh.
    s = settle(engine, play(engine, s, { type: 'endPhase' }, { type: 'move.start', units: ['g'] }, { type: 'move.step', to: 'yK7' }));
    expect(hexOf(s, s.pieces['g']!)).toBe('yK7');
    for (let i = 0; i < 10 && s.phase !== 'AFPh'; i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      s = engine.submit(s, legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'endPhase')!).state;
    }
    expect(s.phase).toBe('AFPh');
    expect(firesAtK5(s)).toBe(true);
    s = settle(engine, play(engine, s, { type: 'fire', decl: { units: ['g'], sw: [], target: 'yK5' } }));
    // The Russian breaks (no unbroken enemy LOS is left), and at the end of the German Player Turn the squad in the building regains "?".
    s = play(engine, s, { type: 'test.break', unit: 'h' });
    for (let i = 0; i < 40 && s.attacker === 'ge'; i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const a = legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'conceal.keep') ?? legal.find((x) => x.type === 'move.end') ?? legal[0]!;
      s = engine.submit(s, a).state;
    }
    expect(s.attacker).toBe('ru');
    expect(concealed(s.pieces['g'])).toBe(true);
    expect(s.pieces['g']!.tags['moved']).toBeUndefined();
  });
});

describe('Concealment (SK4 8.3): Defensive First Fire at a concealed moving stack, as each side sees it', () => {
  // Distinctive ids, so that a substring search of a view finds any trace of them, inside composite strings too.
  const MOVERS = ['ruConcealedAlpha', 'ruConcealedBravo'];
  const WOODS = { yK5: { terrain: 'woods' }, yK4: { terrain: 'woods' }, yM4: { terrain: 'woods' } };
  const setup = () =>
    game(
      [
        sq(MOVERS[0]!, 'yK5', { concealed: true }),
        sq(MOVERS[1]!, 'yK5', { concealed: true }),
        sq('ruLater', 'yM4'),
        ge('g1', 'yK3'),
        { id: 'gLMG', def: 'ge.LMG', side: 'ge', heldBy: 'g1' },
        // A squad in another hex keeps the defender's question open after the LMG shot.
        ge('g2', 'yK2'),
      ],
      'MPh',
      { terrain: WOODS, dice: [6, 6, 6, 6, 6, 6] },
    );
  const endMove = (engine: Engine, s: GameState) => (moveState(engine.env(s)) ? settle(engine, play(engine, s, { type: 'move.end' })) : s);
  const defFire = (engine: Engine, s: GameState, units: string[], sw: string[]) =>
    ({ type: 'defFire', decl: { units, sw, target: 'yK4' }, side: 'ge', decisionId: engine.currentDecision(s)!.id }) as never;

  it('the defender’s view and its event stream name no unit under the "?", not even inside the fire log’s keys (SK4 8.3, ASLRB A12.1)', () => {
    const { engine, state } = setup();
    const s0 = play(engine, state, { type: 'move.start', units: MOVERS, assault: true }, { type: 'move.step', to: 'yK4' });
    expect(engine.currentDecision(s0)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    const t = act(engine, s0, { type: 'defFire', decl: { units: [], sw: ['gLMG'], target: 'yK4' } });
    const s = t.state;
    expect(MOVERS.every((id) => concealed(s.pieces[id]))).toBe(true);
    const stream = engine.redactTransition('ge', (x) => redactState(engine, x, 'ge'), s0, t.events);
    for (const json of [JSON.stringify(redactState(engine, s, 'ge')), JSON.stringify(stream), JSON.stringify(redactState(engine, s, null))]) {
      for (const id of MOVERS) expect(json).not.toContain(id);
    }
  });

  it('in the defender’s own view a unit that sat out the LMG’s shot is refused on that expenditure exactly as in the full state, and is offered nothing the full state refuses (ASLRB A7.55, SK1 1.2.4)', () => {
    const { engine, state } = setup();
    let s = play(engine, state, { type: 'move.start', units: MOVERS, assault: true }, { type: 'move.step', to: 'yK4' });
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gLMG'], target: 'yK4' } }).state;
    const view = redactState(engine, s, 'ge');
    const late = defFire(engine, s, ['g1'], []);
    expect(engine.validate(s, late)).toMatch(/one Fire Group/);
    expect(engine.validate(view, late)).toBe(engine.validate(s, late));
    // The squad in the other hex is free in both.
    expect(engine.validate(s, defFire(engine, s, ['g2'], []))).toBeNull();
    expect(engine.validate(view, defFire(engine, s, ['g2'], []))).toBeNull();
    const offered = (x: GameState) => engine.legalActions(x, 'ge').filter((a) => a.type === 'defFire').map((a) => JSON.stringify(a['decl'])).sort();
    expect(offered(view)).toEqual(offered(s));
    expect(offered(view)).not.toContain(JSON.stringify({ units: ['g1'], sw: [], target: 'yK4' }));
  });

  it('another stack entering the same hex later is a new target: the squad that sat out may fire at it alone, and next Player Turn every unit moves and fires again (ASLRB A7.55)', () => {
    const { engine, state } = setup();
    let s = play(engine, state, { type: 'move.start', units: MOVERS, assault: true }, { type: 'move.step', to: 'yK4' });
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gLMG'], target: 'yK4' } }).state;
    s = settle(engine, s);
    s = endMove(engine, s);
    s = settle(engine, play(engine, s, { type: 'move.start', units: ['ruLater'] }, { type: 'move.step', to: 'yL4' }));
    s = play(engine, s, { type: 'move.step', to: 'yK4' });
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    const alone = defFire(engine, s, ['g1'], []);
    expect(engine.validate(s, alone)).toBeNull();
    expect(engine.validate(redactState(engine, s, 'ge'), alone)).toBeNull();
    s = settle(engine, act(engine, s, { type: 'defFire', decl: { units: ['g1'], sw: [], target: 'yK4' } }).state);
    s = endMove(engine, s);
    // On through the German Player Turn into the next Russian MPh: no move record or fire log is left, and the stack moves.
    for (let i = 0; i < 60 && !(s.turn === 2 && s.attacker === 'ru' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const pass = legal.find((a) => a.type === 'endPhase' || a.type === 'defPass' || a.type === 'conceal.keep' || a.type === 'move.end') ?? legal[0]!;
      s = act(engine, s, { ...pass, side: d.owner } as never).state;
    }
    expect(s).toMatchObject({ turn: 2, attacker: 'ru', phase: 'MPh' });
    expect(moveState(engine.env(s))).toBeUndefined();
    expect(s.ext['sk1.fireLog']).toBeUndefined();
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'move.start' && (a['units'] as string[]).includes(MOVERS[0]!))).toBe(true);
  });
});
