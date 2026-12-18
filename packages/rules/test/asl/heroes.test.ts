import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, clearanceTasks, shotContext, type OrdnanceShot, fortCounters, inCoveredArc, nearestSpine, piecesModule, statics, taskDrm, turnModule, type CounterDef, type FireDeclaration, type FortPlacement, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Heroes' weapons and Clearance (ASLRB A15.23, A15.24, A21.11-.13, B24.7): a hero forfeits his inherent FP in a phase he
 * uses a SW; he mans a Gun as an enemy crew would fire a captured one, with no heroic DRM, a Gun > 82mm only once per Game
 * Turn in the MPh/DFPh, and never turns a NT Gun with M# < 9; he takes part in Wire and minefield Clearance at -1.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];

const testModule: RuleModule = {
  id: 'test.heroes',
  install(r) {
    r.action<Action & { id: string; tags: Record<string, unknown> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> });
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
    r.action<Action & { id: string; hex: string; wire?: 'on' | 'beneath' }>({
      type: 'test.teleport',
      decisionKinds: ['phase'],
      resolve(ctx, a) {
        ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex, ...(a.wire ? { pos: { wire: a.wire } } : {}) } });
      },
    });
  },
};
const ASL: RuleModule[] = [...SK, ...aslCoreModules, testModule];

const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }], forces: [] };
const RU_GE: Partial<ScenarioDef> = { ...GE_RU, firstSide: 'ru' };

const HEROES: Record<string, CounterDef> = {
  'ru.hero': { id: 'ru.hero', nationality: 'ru', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } },
  'ge.hero': { id: 'ge.hero', nationality: 'ge', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } },
  // A NT 75mm Gun with M# 8: a hero may not turn it (A15.23).
  'ge.AT75Lm8': { ...COUNTERS['ge.AT75L']!, id: 'ge.AT75Lm8', m: 8 } as CounterDef,
  // A Russian 45mm AT Gun: captured in German hands (A21.11).
  'ru.AT45L': { ...COUNTERS['ge.AT75L']!, id: 'ru.AT45L', nationality: 'ru', caliber: 45 } as CounterDef,
};

const game = (pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string; scenario?: Partial<ScenarioDef>; modules?: RuleModule[] } = {}) =>
  makeEngine({ board: 'u', scenario: opts.scenario ?? GE_RU, modules: opts.modules ?? ASL, startPhase: opts.startPhase ?? 'PFPh', pieces, counters: HEROES, dice: [...(opts.dice ?? []), ...Array(60).fill(4)] }) as { engine: Engine; state: GameState };

const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as never);
};
const fire = (decl: FireDeclaration) => ({ type: 'fire', decl });
const fireActs = (engine: Engine, s: GameState, side: string) => engine.legalActions(s, side).filter((a) => a.type === 'fire').map((a) => (a as unknown as { decl: FireDeclaration }).decl);
/** Plays on, passing and ending phases, until `until` holds. */
const playTo = (engine: Engine, s0: GameState, until: (s: GameState) => boolean) => {
  let s = s0;
  const events: { type: string; payload: unknown }[] = [];
  for (let i = 0; i < 400 && !until(s); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal[0]!;
    const r = act(engine, s, a);
    events.push(...r.events);
    s = r.state;
  }
  return { s, events };
};
const shots = (events: { type: string; payload: unknown }[]) => events.filter((e) => e.type === 'sk2.ordnance.shot').map((e) => e.payload as { red: boolean; explain: { label: string }[] });
/** The hexspine a Gun in `gunHex` faces to cover `target`. */
const spineFor = (engine: Engine, s: GameState, gunHex: string, target: string) => {
  const map = statics(engine.env(s)).map;
  return inCoveredArc(map.hex(gunHex)!.cube, 0, map.hex(target)!.cube) ? 0 : nearestSpine(map.hex(gunHex)!.cube, 0, map.hex(target)!.cube)!;
};

describe('A15.23: a hero forfeits his own inherent FP during any phase in which he uses a SW', () => {
  // The German hero with a LMG and a 4-6-7 in uJ6; a Russian 4-4-7 two hexes off in uJ4.
  const pieces: PieceSpec[] = [
    { id: 'h', def: 'ge.hero', side: 'ge', hex: 'uJ6' },
    { id: 'mg', def: 'ge.LMG', side: 'ge', heldBy: 'h' },
    { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ6' },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uJ3' },
  ];

  it('not his SW and his inherent FP in one attack; the offered attacks fire his LMG without his FP', () => {
    const { engine, state } = game(pieces);
    expect(check(engine, state, fire({ units: ['h'], sw: ['mg'], target: 'uJ4' }))).toMatch(/forfeits his own inherent FP.*A15.23/);
    expect(check(engine, state, fire({ units: ['g'], sw: ['mg'], target: 'uJ4' }))).toBeNull();
    expect(check(engine, state, fire({ units: ['g', 'h'], sw: [], target: 'uJ4' }))).toBeNull();
    const offered = fireActs(engine, state, 'ge').filter((d) => d.target === 'uJ4');
    expect(offered.some((d) => d.units.includes('h') && d.sw.includes('mg'))).toBe(false);
    expect(offered).toContainEqual(expect.objectContaining({ units: ['g'], sw: ['mg'] }));
  });

  it('having used the SW, he may not fire his inherent FP that phase; the next phase he may (the tag is gone)', () => {
    // The LMG fires alone (DR 3+4: no malfunction, colored 4 loses ROF).
    const { engine, state } = game(pieces, { dice: [3, 4] });
    const t = act(engine, state, fire({ units: [], sw: ['mg'], target: 'uJ4' }));
    expect(t.state.pieces['h']!.tags['heroSw']).toBe(true);
    // At another target too (the first is closed to the Location's units by the Fire Group rule, A7.55).
    expect(check(engine, t.state, fire({ units: ['h'], sw: [], target: 'uJ3' }))).toMatch(/forfeits his own inherent FP/);
    expect(fireActs(engine, t.state, 'ge').some((d) => d.units.includes('h'))).toBe(false);
    // The PFPh ends: the record of his SW use goes with it (and with the Player Turn every mark of the fire).
    const { s } = playTo(engine, t.state, (x) => x.phase === 'MPh');
    expect(s.pieces['h']!.tags['heroSw']).toBeUndefined();
    const next = playTo(engine, s, (x) => x.attacker === 'ru' && x.phase === 'MPh').s;
    expect(next.pieces['h']!.tags['heroSw']).toBeUndefined();
    expect(next.pieces['h']!.tags['firedSw']).toBeUndefined();
  });

  it('having fired his inherent FP, he may not use a SW that phase, nor help fire another SMC\'s MG', () => {
    const { engine, state } = game([...pieces, { id: 'l', def: 'ge.L81', side: 'ge', hex: 'uJ6' }, { id: 'mg2', def: 'ge.LMG', side: 'ge', heldBy: 'l' }], { dice: [3, 4] });
    const t = act(engine, state, fire({ units: ['h'], sw: [], target: 'uJ4' }));
    expect(check(engine, t.state, fire({ units: [], sw: ['mg'], target: 'uJ3' }))).toMatch(/fired his own inherent FP this phase.*A15.23/);
    expect(check(engine, t.state, fire({ units: [], sw: ['mg2'], target: 'uJ3', mgHelpers: { mg2: 'h' } }))).toMatch(/fired his own inherent FP this phase.*A15.23/);
    expect(fireActs(engine, t.state, 'ge').some((d) => d.sw.includes('mg') || Object.values(d.mgHelpers ?? {}).includes('h'))).toBe(false);
  });

  it('a different phase is free: his MG\'s Defensive First Fire in the MPh, his own FP in the DFPh', () => {
    // The Russians move first; the 4-4-7 enters uJ4 and the hero's LMG First Fires alone (3+4).
    const { engine, state } = game(pieces.map((p) => (p.id === 'r' ? { ...p, hex: 'uJ3' } : p)), { scenario: RU_GE, startPhase: 'MPh', dice: [3, 4] });
    let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uJ4' }).state;
    expect(engine.currentDecision(s)!.kind).toBe('firstFire');
    expect(check(engine, s, { type: 'defFire', decl: { units: ['h'], sw: ['mg'], target: 'uJ4' } })).toMatch(/forfeits/);
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['mg'], target: 'uJ4' } }).state;
    expect(s.pieces['h']!.tags['heroSw']).toBe(true);
    s = playTo(engine, s, (x) => x.phase === 'DFPh').s;
    expect(s.pieces['h']!.tags['heroSw']).toBeUndefined();
    expect(check(engine, s, fire({ units: ['h'], sw: [], target: 'uJ4' }))).toBeNull();
  });

  it('the Starter Kit is untouched: its SMC holding a MG still fires both (SK1 4.0)', () => {
    const { engine, state } = game([...pieces.filter((p) => p.id !== 'h' && p.id !== 'mg'), { id: 'h', def: 'ge.hero', side: 'ge', hex: 'uJ6' }, { id: 'mg', def: 'ge.LMG', side: 'ge', heldBy: 'h' }], { modules: [...SK, testModule] });
    expect(check(engine, state, fire({ units: ['h'], sw: ['mg'], target: 'uJ4' }))).toBeNull();
  });
});

describe('A15.23: a hero fires a Gun as if it were captured and fired by an enemy crew (A21.11, A21.12)', () => {
  const withGun = (def: string, extra: PieceSpec[] = [], ca = 0): PieceSpec[] => [
    { id: 'h', def: 'ge.hero', side: 'ge', hex: 'uJ6' },
    { id: 'gun', def, side: 'ge', heldBy: 'h', tags: { ca } },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uJ3' },
    ...extra,
  ];
  const caFor = (def: string) => {
    const probe = game(withGun(def));
    return spineFor(probe.engine, probe.state, 'uJ6', 'uJ4');
  };

  it('≤ 82mm: red To Hit numbers, +2 To Hit, ROF -1, B# -2; no heroic DRM; his inherent FP forfeit that phase', () => {
    const ca = caFor('ge.AT75L');
    const { engine, state } = game(withGun('ge.AT75L', [], ca), { dice: [3, 4] });
    const env = engine.env(state);
    const shot: OrdnanceShot = { weapon: 'gun', target: 'uJ4', targetType: 'ITT' };
    expect(env.query('ordnance.rof', shotContext(env, shot, 'prep', 'ge'), 0)).toBe(1);
    expect(env.query('sw.breakdown', { sw: 'gun', user: 'h' }, 12)).toBe(10);
    expect(engine.legalActions(state, 'ge')).toContainEqual(expect.objectContaining({ type: 'fire.ordnance', shot: expect.objectContaining({ weapon: 'gun', targetType: 'ITT' }) }));
    const t = act(engine, state, { type: 'fire.ordnance', shot });
    const [s0] = shots(t.events);
    expect(s0!.red).toBe(true);
    const labels = s0!.explain.map((x) => x.label);
    expect(labels).toContain('+2 Non-Qualified Use');
    expect(labels.some((l) => /heroic/.test(l))).toBe(false);
    expect(t.state.pieces['h']!.tags['heroSw']).toBe(true);
    expect(check(engine, t.state, fire({ units: ['h'], sw: [], target: 'uJ3' }))).toMatch(/forfeits/);
  });

  it('a Gun captured from the enemy doubles the penalties (Q&A to A15.23 & A21.11)', () => {
    const ca = caFor('ru.AT45L');
    const { engine, state } = game(withGun('ru.AT45L', [], ca), { dice: [3, 4] });
    const env = engine.env(state);
    expect(env.query('ordnance.rof', shotContext(env, { weapon: 'gun', target: 'uJ4', targetType: 'ITT' }, 'prep', 'ge'), 0)).toBe(0);
    expect(env.query('sw.breakdown', { sw: 'gun', user: 'h' }, 12)).toBe(8);
    const t = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'gun', target: 'uJ4', targetType: 'ITT' } });
    expect(shots(t.events)[0]!.explain.map((x) => x.label)).toEqual(expect.arrayContaining(['+2 Non-Qualified Use', '+2 captured use']));
  });

  it('only a hero: a lone leader with the Gun may not fire it; nor may a hero in the Starter Kit (A21.13)', () => {
    const ca = caFor('ge.AT75L');
    const shot = { weapon: 'gun', target: 'uJ4', targetType: 'ITT' };
    const leader = game(withGun('ge.AT75L', [], ca).map((p) => (p.id === 'h' ? { ...p, def: 'ge.L81' } : p)));
    expect(check(leader.engine, leader.state, { type: 'fire.ordnance', shot })).toMatch(/A lone SMC fires a crew-served weapon only if heroic \(ASLRB A21.13\)/);
    const sk = game(withGun('ge.AT75L', [], ca), { modules: [...SK, testModule] });
    expect(check(sk.engine, sk.state, { type: 'fire.ordnance', shot })).toMatch(/Only a MMC may fire a Gun/);
  });

  it('having fired his inherent FP, he may not fire the Gun that phase', () => {
    const ca = caFor('ge.AT75L');
    const { engine, state } = game(withGun('ge.AT75L', [], ca), { dice: [3, 4] });
    const t = act(engine, state, fire({ units: ['h'], sw: [], target: 'uJ4' }));
    expect(check(engine, t.state, { type: 'fire.ordnance', shot: { weapon: 'gun', target: 'uJ3', targetType: 'ITT' } })).toMatch(/fired his own inherent FP this phase/);
    expect(engine.legalActions(t.state, 'ge').some((a) => a.type === 'fire.ordnance')).toBe(false);
  });

  it('> 82mm: only during the MPh/DFPh, and only once per Game Turn', () => {
    const ca = caFor('ge.INF150s');
    const shot = { weapon: 'gun', target: 'uJ4', targetType: 'ITT' };
    const pfph = game(withGun('ge.INF150s', [], ca));
    expect(check(pfph.engine, pfph.state, { type: 'fire.ordnance', shot })).toMatch(/> 82mm only during the MPh or DFPh/);
    expect(pfph.engine.legalActions(pfph.state, 'ge').some((a) => a.type === 'fire.ordnance')).toBe(false);
    // The Russian Player Turn: the German hero's DFPh.
    const { engine, state } = game(withGun('ge.INF150s', [], ca), { scenario: RU_GE, startPhase: 'DFPh', dice: [3, 4] });
    expect(check(engine, state, { type: 'fire.ordnance', shot })).toBeNull();
    const t = act(engine, state, { type: 'fire.ordnance', shot });
    expect(t.state.pieces['gun']!.tags['heroGun']).toBe(t.state.turn);
    // Fired this Game Turn: no more; a mark from an earlier Game Turn bars nothing.
    const again = act(engine, state, { type: 'test.tag', id: 'gun', tags: { heroGun: state.turn } }).state;
    expect(check(engine, again, { type: 'fire.ordnance', shot })).toMatch(/once per Game Turn/);
    const old = act(engine, state, { type: 'test.tag', id: 'gun', tags: { heroGun: state.turn - 1 } }).state;
    expect(check(engine, old, { type: 'fire.ordnance', shot })).toBeNull();
  });

  it('cannot change the CA of a NT Gun with M# < 9, on a shot or at the end of the phase; with M# ≥ 9 he can', () => {
    const away = (caFor('ge.AT75L') + 3) % 6;
    const turn = caFor('ge.AT75L');
    const low = game(withGun('ge.AT75Lm8', [], away));
    expect(check(low.engine, low.state, { type: 'fire.ordnance', shot: { weapon: 'gun', target: 'uJ4', targetType: 'ITT', ca: turn } })).toMatch(/cannot change the Covered Arc of a NT Gun.*A15.23/);
    expect(check(low.engine, low.state, { type: 'gun.changeCa', gun: 'gun', ca: turn })).toMatch(/cannot change the Covered Arc/);
    expect(low.engine.legalActions(low.state, 'ge').some((a) => a.type === 'gun.changeCa' || a.type === 'fire.ordnance')).toBe(false);
    const high = game(withGun('ge.AT75L', [], away));
    expect(check(high.engine, high.state, { type: 'fire.ordnance', shot: { weapon: 'gun', target: 'uJ4', targetType: 'ITT', ca: turn } })).toBeNull();
    expect(check(high.engine, high.state, { type: 'gun.changeCa', gun: 'gun', ca: turn })).toBeNull();
  });

  it('he may Recover an unpossessed Gun in the RPh, as any SMC may (A4.43: "All SW/Gun counters belong to the first Personnel unit")', () => {
    const pieces: PieceSpec[] = [{ id: 'h', def: 'ge.hero', side: 'ge', hex: 'uJ6' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uJ6' }, { id: 'l', def: 'ge.L81', side: 'ge', hex: 'uJ6' }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uA10' }];
    const { engine, state } = game(pieces, { startPhase: 'RPh' });
    let s = state;
    while (engine.currentDecision(s)!.kind !== 'phase') s = act(engine, s, engine.legalActions(s, engine.currentDecision(s)!.owner)[0]!).state;
    expect(check(engine, s, { type: 'rally.recover', unit: 'h', sw: 'gun' })).toBeNull();
    expect(check(engine, s, { type: 'rally.recover', unit: 'l', sw: 'gun' })).toBeNull();
  });
});

describe('A15.24, B24.7: a hero may use his DRM for Clearance attempts', () => {
  const wire = (hex: string): FortPlacement => ({ kind: 'wire', hex, hidden: false });
  const clearGame = (pieces: PieceSpec[], dice: number[] = []) => makeEngine({ board: 'u', scenario: RU_GE, modules: ASL, startPhase: 'MPh', pieces: [...pieces, { id: 'gfar', def: 'ge.467', side: 'ge', hex: 'uGG1' }], counters: HEROES, dice }) as { engine: Engine; state: GameState };
  const beneath = (engine: Engine, s0: GameState, ids: string[]) => ids.reduce((s, id) => act(engine, s, { type: 'test.teleport', id, hex: 'uN5', wire: 'beneath' }).state, s0);
  const declare = (units: string[], director?: string) => ({ type: 'clearance.declare', kind: 'wire', counter: 'ge.fort1', loc: 'uN5', units, ...(director ? { director } : {}) });

  it('-1 for each participating hero beside the MMC; offered with him; TI with them; the DR takes it', () => {
    // 4-4-7 -1, hero -1: a DR of 2+2 = 4 -2 = 2 succeeds.
    const { engine, state } = clearGame([{ id: 'a', def: 'ru.447', side: 'ru', hex: 'uN5' }, { id: 'h', def: 'ru.hero', side: 'ru', hex: 'uN5' }], [2, 2]);
    let s = act(engine, state, { type: 'test.fortPlace', fortSide: 'ge', counters: [wire('uN5')] }).state;
    s = beneath(engine, s, ['a', 'h']);
    expect(engine.legalActions(s, 'ru').filter((a) => a.type === 'clearance.declare')).toEqual([expect.objectContaining({ kind: 'wire', units: ['a', 'h'] })]);
    expect(taskDrm(engine.env(s), { kind: 'wire', loc: 'uN5', units: ['a', 'h'] })).toMatchObject({ drm: -2, explain: ['-1 one squad', '-1 hero'] });
    s = act(engine, s, declare(['a', 'h'])).state;
    expect(s.pieces['h']!.tags['ti']).toBe(true);
    const { s: end, events } = playTo(engine, s, (x) => x.attacker === 'ge');
    expect(events.find((e) => e.type === 'asl.clearance.dr')!.payload).toMatchObject({ success: true, drm: -2, units: ['a', 'h'] });
    expect(fortCounters(engine.env(end)).some((c) => c.kind === 'wire')).toBe(false);
    // The next Player Turn: TI and the Task are gone.
    expect(end.pieces['h']!.tags['ti']).toBeUndefined();
    expect(clearanceTasks(engine.env(end))).toEqual([]);
  });

  it('never alone (B24.7 "at least one MMC"); he directs none; not for rubble or a roadblock; a heroic leader directs or takes part', () => {
    const { engine, state } = clearGame([{ id: 'a', def: 'ru.447', side: 'ru', hex: 'uN5' }, { id: 'h', def: 'ru.hero', side: 'ru', hex: 'uN5' }, { id: 'l', def: 'ru.L81', side: 'ru', hex: 'uN5', tags: { heroic: true } }]);
    let s = act(engine, state, { type: 'test.fortPlace', fortSide: 'ge', counters: [wire('uN5')] }).state;
    s = beneath(engine, s, ['a', 'h', 'l']);
    expect(check(engine, s, declare(['h']))).toMatch(/At least one MMC/);
    expect(check(engine, s, declare(['a'], 'h'))).toMatch(/hero is not a leader/);
    expect(check(engine, s, declare(['a', 'l'], 'l'))).toMatch(/listed twice/);
    expect(check(engine, s, declare(['a', 'h', 'l']))).toBeNull();
    expect(check(engine, s, declare(['a', 'h'], 'l'))).toBeNull();
    // The heroic 8-1: -1 as a hero, -1 as a leader; directing, his leadership; taking part, his heroic DRM.
    expect(taskDrm(engine.env(s), { kind: 'wire', loc: 'uN5', units: ['a', 'h', 'l'] }).drm).toBe(-3);
    expect(taskDrm(engine.env(s), { kind: 'roadblock', loc: 'uN5', units: ['a', 'h'] }).drm).toBe(-1);
  });
});
