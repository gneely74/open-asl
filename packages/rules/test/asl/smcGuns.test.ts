import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, inCoveredArc, nearestSpine, piecesModule, shotContext, statics, turnModule, SMC_LONE, SMC_NAME_HELPER, type CounterDef, type OrdnanceShot, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * SMC and crew-served weapons (ASLRB A21.13, A4.43, C9.2): a SMC possesses and Recovers a Gun; two or more SMC fire one as a
 * non-qualified MMC (the A21.11-.12 penalties, doubled for a captured Gun); a lone SMC only if heroic, or a mortar ≤ 82mm as
 * if it were a light mortar, with no Covered Arc, normal leadership and no Multiple ROF.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }], forces: [] };
const RU_GE: Partial<ScenarioDef> = { ...GE_RU, firstSide: 'ru' };

const DEFS: Record<string, CounterDef> = {
  'ge.MTR81s': { ...COUNTERS['am.MTR81s']!, id: 'ge.MTR81s', nationality: 'ge' } as CounterDef,
  'ru.MTR82s': { ...COUNTERS['am.MTR81s']!, id: 'ru.MTR82s', nationality: 'ru', caliber: 82 } as CounterDef,
  'ge.MTR120': { ...COUNTERS['am.MTR81s']!, id: 'ge.MTR120', nationality: 'ge', caliber: 120 } as CounterDef,
  'ru.AT45L': { ...COUNTERS['ge.AT75L']!, id: 'ru.AT45L', nationality: 'ru', caliber: 45 } as CounterDef,
  'ge.AA40L': { ...COUNTERS['br.AA40L']!, id: 'ge.AA40L', nationality: 'ge' } as CounterDef,
  'ru.AA40L': { ...COUNTERS['br.AA40L']!, id: 'ru.AA40L', nationality: 'ru' } as CounterDef,
  'ge.hero': { id: 'ge.hero', nationality: 'ge', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } },
};

const game = (pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string; scenario?: Partial<ScenarioDef>; modules?: RuleModule[] } = {}) =>
  makeEngine({ board: 'u', scenario: opts.scenario ?? GE_RU, modules: opts.modules ?? ASL, startPhase: opts.startPhase ?? 'PFPh', pieces, counters: DEFS, dice: [...(opts.dice ?? []), ...Array(80).fill(4)] }) as { engine: Engine; state: GameState };

const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as never);
};
const ordnanceActs = (engine: Engine, s: GameState, side: string, type = 'fire.ordnance') =>
  engine.legalActions(s, side).filter((a) => a.type === type).map((a) => (a as unknown as { shot: OrdnanceShot }).shot);
const spineFor = (engine: Engine, s: GameState, gunHex: string, target: string) => {
  const map = statics(engine.env(s)).map;
  return inCoveredArc(map.hex(gunHex)!.cube, 0, map.hex(target)!.cube) ? 0 : nearestSpine(map.hex(gunHex)!.cube, 0, map.hex(target)!.cube)!;
};
const drmLabels = (engine: Engine, s: GameState, shot: OrdnanceShot, side = 'ge') => {
  const env = engine.env(s);
  return env.explain('ordnance.thDrm', shotContext(env, shot, 'prep', side), 0).trace.filter((t) => !t.suppressedBy && t.before !== t.after).map((t) => t.label ?? t.id);
};

describe('A4.43: a SMC possesses, Recovers and takes a Gun in transfer (full ASL only)', () => {
  const pieces = (gunAt: 'loose' | 'crew'): PieceSpec[] => [
    { id: 'l', def: 'ge.L81', side: 'ge', hex: 'uJ6' },
    ...(gunAt === 'crew' ? [{ id: 'c', def: 'ge.228c', side: 'ge', hex: 'uJ6' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c', tags: { ca: 0 } }] : [{ id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uJ6', tags: { ca: 0 } }]),
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ2' },
  ];

  it('Recovery in the RPh by a lone leader; the Starter Kit refuses him', () => {
    const { engine, state } = game(pieces('loose'), { startPhase: 'RPh', dice: [1] });
    expect(check(engine, state, { type: 'rally.recover', unit: 'l', sw: 'gun' })).toBeNull();
    const t = act(engine, state, { type: 'rally.recover', unit: 'l', sw: 'gun' });
    expect(t.state.pieces['gun']!.loc).toEqual({ kind: 'held', by: 'l' });
    const sk = game(pieces('loose'), { startPhase: 'RPh', modules: SK });
    expect(check(sk.engine, sk.state, { type: 'rally.recover', unit: 'l', sw: 'gun' })).toBe('Only a MMC may possess a Gun');
  });

  it('a transfer from the crew to the leader; the Starter Kit refuses it', () => {
    const { engine, state } = game(pieces('crew'), { startPhase: 'RPh' });
    expect(check(engine, state, { type: 'rally.transfer', sw: 'gun', to: 'l' })).toBeNull();
    const sk = game(pieces('crew'), { startPhase: 'RPh', modules: SK });
    expect(check(sk.engine, sk.state, { type: 'rally.transfer', sw: 'gun', to: 'l' })).toBe('Only a MMC may possess a Gun');
  });

  it('Recovery by a moving leader in the MPh (A4.44)', () => {
    const { engine, state } = game(pieces('loose').map((p) => (p.id === 'l' ? { ...p, hex: 'uJ7' } : p)), { startPhase: 'MPh', dice: [1] });
    let s = act(engine, state, { type: 'move.start', units: ['l'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uJ6' }).state;
    if (engine.currentDecision(s)!.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    expect(check(engine, s, { type: 'move.recover', unit: 'l', sw: 'gun' })).toBeNull();
  });

  it('a lone enemy leader Recovering a Gun captures it (A26.222)', () => {
    const { engine, state } = game([{ id: 'rl', def: 'ru.L81', side: 'ru', hex: 'uJ6' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uJ6', tags: { ca: 0 } }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ1' }], { startPhase: 'RPh', scenario: RU_GE, dice: [1] });
    const t = act(engine, state, { type: 'rally.recover', unit: 'rl', sw: 'gun' });
    expect(t.state.pieces['gun']!.side).toBe('ru');
    expect(t.state.pieces['gun']!.tags['capturedFrom']).toBe('ge');
  });
});

describe('A21.13: two or more SMC fire a crew-served weapon as a non-qualified MMC', () => {
  // The 8-1 possesses a 75L AT Gun in uJ6 with the 9-1 beside him; a Russian 4-4-7 in uJ4.
  const base = (gun = 'ge.AT75L', extra: PieceSpec[] = []): PieceSpec[] => [
    { id: 'l1', def: 'ge.L81', side: 'ge', hex: 'uJ6' },
    { id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ6' },
    { id: 'gun', def: gun, side: 'ge', heldBy: 'l1', tags: { ca: 0 } },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    ...extra,
  ];
  const setCa = (engine: Engine, s: GameState) => spineFor(engine, s, 'uJ6', 'uJ4');
  const shotOf = (ca: number, extra: Partial<OrdnanceShot> = {}): OrdnanceShot => ({ weapon: 'gun', target: 'uJ4', targetType: 'ITT', ...extra });

  it('with the second SMC named the shot is legal and offered; without, the refusal names him', () => {
    const probe = game(base());
    const ca = setCa(probe.engine, probe.state);
    const { engine, state } = game(base().map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p)));
    expect(check(engine, state, { type: 'fire.ordnance', shot: shotOf(ca) })).toBe(SMC_NAME_HELPER);
    expect(check(engine, state, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2' }) })).toBeNull();
    const offered = ordnanceActs(engine, state, 'ge');
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((s) => s.helper === 'l2')).toBe(true);
    expect(engine.env(state).query('ordnance.weaponIllegal', { weapon: 'gun', mode: 'prep', side: 'ge' }, null)).toBeNull();
  });

  it('the Non-Qualified Use penalties: red TH#, +2 To Hit, B# -2, ROF -1; both SMC have used a SW', () => {
    const probe = game(base());
    const ca = setCa(probe.engine, probe.state);
    const { engine, state } = game(base().map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p)), { dice: [3, 4] });
    const env = engine.env(state);
    const sc = shotContext(env, shotOf(ca, { helper: 'l2' }), 'prep', 'ge');
    expect(sc.nonQualified).toBe(true);
    expect(sc.captured).toBe(false);
    expect(env.query('ordnance.redTh', sc, false)).toBe(true);
    expect(env.query('ordnance.rof', sc, 0)).toBe(1);
    expect(env.query('ordnance.breakdown', sc, 12)).toBe(10);
    expect(drmLabels(engine, state, shotOf(ca, { helper: 'l2' }))).toContain('+2 Non-Qualified Use');
    const t = act(engine, state, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2' }) });
    // The shot names both firers, for its log line.
    expect(t.events.find((e) => e.type === 'sk2.ordnance.shot')?.payload).toMatchObject({ firer: 'l1', helper: 'l2' });
    expect(t.state.pieces['l1']!.tags['firedSw']).toBe(true);
    expect(t.state.pieces['l2']!.tags['firedSw']).toBe(true);
    expect(t.state.pieces['l2']!.tags['mgHelped']).toBe(true);
    // The 9-1 has used a SW, this Gun: he may fire it again with the 8-1 (A21.13), and no other weapon (SK1 4.0).
    expect(t.state.pieces['l2']!.tags['gunHelped']).toBe('gun');
  });

  it('a kept ROF is fired again by the same two SMC; after it is lost, Intensive Fire with them; the record goes as the phase ends', () => {
    const probe = game(base());
    const ca = setCa(probe.engine, probe.state);
    // Colored dr 1: within the ROF of 2 less the Non-Qualified Use one (A21.11), kept; then a 6, lost.
    const { engine, state } = game(base().map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p)), { dice: [5, 1, 5, 6] });
    let s = act(engine, state, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2' }) }).state;
    expect(s.pieces['gun']!.tags['fire']).toBeUndefined();
    expect(ordnanceActs(engine, s, 'ge').filter((x) => !x.intensive).every((x) => x.helper === 'l2')).toBe(true);
    expect(check(engine, s, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2' }) })).toBeNull();
    s = act(engine, s, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2' }) }).state;
    expect(s.pieces['gun']!.tags['fire']).toBe('prep');
    // ROF lost: one more shot as Intensive Fire, by the same pair (SK4 3.2.4).
    expect(check(engine, s, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2', intensive: true }) })).toBeNull();
    expect(ordnanceActs(engine, s, 'ge').some((x) => x.intensive && x.helper === 'l2')).toBe(true);
    s = act(engine, s, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2', intensive: true }) }).state;
    expect(s.pieces['gun']!.tags['intensive']).toBe(true);
    // The pair's record ends with the phase.
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.pieces['l2']!.tags['gunHelped']).toBeUndefined();
  });

  it('a second SMC who fired the Gun with its possessor helps fire no other weapon this phase (SK1 4.0)', () => {
    const probe = game(base());
    const ca = setCa(probe.engine, probe.state);
    const pieces = base().map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p)).concat([{ id: 'l3', def: 'ge.L80', side: 'ge', hex: 'uJ6' }, { id: 'gun2', def: 'ge.AT75L', side: 'ge', heldBy: 'l3', tags: { ca } }]);
    const { engine, state } = game(pieces, { dice: [5, 6] });
    const s = act(engine, state, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2' }) }).state;
    expect(check(engine, s, { type: 'fire.ordnance', shot: { weapon: 'gun2', target: 'uJ4', targetType: 'ITT', helper: 'l2' } })).toMatch(/already used a SW this phase/);
  });

  it('a Gun captured from the enemy doubles the penalties: +4 To Hit, B# -4, ROF -2', () => {
    const probe = game(base('ru.AT45L'));
    const ca = setCa(probe.engine, probe.state);
    const { engine, state } = game(base('ru.AT45L').map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p)));
    const env = engine.env(state);
    const sc = shotContext(env, shotOf(ca, { helper: 'l2' }), 'prep', 'ge');
    expect(sc.nonQualified && sc.captured).toBe(true);
    expect(env.query('ordnance.rof', sc, 0)).toBe(0);
    expect(env.query('ordnance.breakdown', sc, 12)).toBe(8);
    const labels = drmLabels(engine, state, shotOf(ca, { helper: 'l2' }));
    expect(labels).toEqual(expect.arrayContaining(['+2 Non-Qualified Use', '+2 captured use']));
  });

  it('a lone SMC may not fire it: the reason names A21.13; a broken or spent second SMC is no help', () => {
    const lone = game(base().filter((p) => p.id !== 'l2'));
    expect(lone.engine.env(lone.state).query('ordnance.weaponIllegal', { weapon: 'gun', mode: 'prep', side: 'ge' }, null)).toBe(SMC_LONE);
    expect(check(lone.engine, lone.state, { type: 'fire.ordnance', shot: shotOf(0) })).toBe(SMC_LONE);
    expect(ordnanceActs(lone.engine, lone.state, 'ge')).toEqual([]);
    const broken = game(base().map((p) => (p.id === 'l2' ? { ...p, tags: { broken: true } } : p)));
    expect(broken.engine.env(broken.state).query('ordnance.weaponIllegal', { weapon: 'gun', mode: 'prep', side: 'ge' }, null)).toBe(`${SMC_LONE}; l2 is not in Good Order`);
    expect(check(broken.engine, broken.state, { type: 'fire.ordnance', shot: shotOf(0, { helper: 'l2' }) })).toBe('l2 is not in Good Order');
    const spent = game(base().map((p) => (p.id === 'l2' ? { ...p, tags: { firedSw: true } } : p)));
    expect(check(spent.engine, spent.state, { type: 'fire.ordnance', shot: shotOf(0, { helper: 'l2' }) })).toMatch(/already used a SW this phase/);
    // A SMC of another Location is none of his.
    const apart = game(base().map((p) => (p.id === 'l2' ? { ...p, hex: 'uJ7' } : p)));
    expect(check(apart.engine, apart.state, { type: 'fire.ordnance', shot: shotOf(0, { helper: 'l2' }) })).toMatch(/is not in the Location of l1/);
  });

  it('no third leader directs it, nor does either SMC (A7.531)', () => {
    const probe = game(base());
    const ca = setCa(probe.engine, probe.state);
    const { engine, state } = game(base().map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p)).concat([{ id: 'l3', def: 'ge.L80', side: 'ge', hex: 'uJ6' }]));
    expect(check(engine, state, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2', director: 'l3' }) })).toMatch(/A7.531/);
    expect(check(engine, state, { type: 'fire.ordnance', shot: shotOf(ca, { helper: 'l2', director: 'l2' }) })).toMatch(/cannot direct|takes no leadership DRM/);
  });

  it('the Covered Arc is turned by two SMC, never by a lone one', () => {
    const { engine, state } = game(base());
    const env = engine.env(state);
    expect(env.query('gun.canChangeCa', { gun: 'gun' }, null)).toBeNull();
    const lone = game(base().filter((p) => p.id !== 'l2'));
    expect(lone.engine.env(lone.state).query('gun.canChangeCa', { gun: 'gun' }, null)).toBe(SMC_LONE);
    expect(check(lone.engine, lone.state, { type: 'gun.changeCa', gun: 'gun', ca: 3 })).toBe(SMC_LONE);
  });

  it('Defensive First Fire at a moving unit, and Final Fire in the DFPh, offered with the second SMC', () => {
    const probe = game(base());
    const ca = spineFor(probe.engine, probe.state, 'uJ6', 'uJ4');
    const pieces = base().map((p) => (p.id === 'gun' ? { ...p, tags: { ca } } : p.id === 'r' ? { ...p, hex: 'uJ3' } : p));
    const { engine, state } = game(pieces, { scenario: RU_GE, startPhase: 'MPh' });
    let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uJ4' }).state;
    expect(engine.currentDecision(s)!.kind).toBe('firstFire');
    const dff = ordnanceActs(engine, s, 'ge', 'defFire.ordnance');
    expect(dff.length).toBeGreaterThan(0);
    expect(dff.every((x) => x.helper === 'l2')).toBe(true);
    const dfph = game(pieces.map((p) => (p.id === 'r' ? { ...p, hex: 'uJ4' } : p)), { scenario: RU_GE, startPhase: 'DFPh' });
    expect(ordnanceActs(dfph.engine, dfph.state, 'ge').some((x) => x.helper === 'l2')).toBe(true);
  });

  it('the Starter Kit is untouched: no SMC fires a Gun, and no second SMC is named for one', () => {
    const { engine, state } = game(base(), { modules: SK });
    expect(check(engine, state, { type: 'fire.ordnance', shot: shotOf(0) })).toBe('Only a MMC may fire a Gun');
    expect(check(engine, state, { type: 'fire.ordnance', shot: shotOf(0, { helper: 'l2' }) })).toBe('Only a MMC may fire a Gun');
    expect(ordnanceActs(engine, state, 'ge')).toEqual([]);
  });
});

describe('A21.13 with C2.29: two SMC fire a crew-served Gun\'s IFE as a non-qualified MMC', () => {
  // The 8-1 possesses a 40L AA Gun (IFE 8, ROF 3) in uJ6 with the 9-1 beside him; a Russian 4-4-7 in uJ4.
  const base = (gun = 'ge.AA40L', ca = 0, extra: PieceSpec[] = []): PieceSpec[] => [
    { id: 'l1', def: 'ge.L81', side: 'ge', hex: 'uJ6' },
    { id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ6' },
    { id: 'gun', def: gun, side: 'ge', heldBy: 'l1', tags: { ca } },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    ...extra,
  ];
  const facing = (gun = 'ge.AA40L', extra: PieceSpec[] = [], opts: Parameters<typeof game>[1] = {}) => {
    const probe = game(base(gun));
    return game(base(gun, spineFor(probe.engine, probe.state, 'uJ6', 'uJ4'), extra), opts);
  };
  const ife = (extra: Partial<OrdnanceShot> = {}): OrdnanceShot => ({ weapon: 'gun', target: 'uJ4', targetType: 'IFE', ...extra });
  const attackOf = (events: { type: string; payload: Record<string, unknown> }[]) => events.find((e) => e.type === 'sk1.fire.attack')?.payload as { fp: number; drm: number; explain: { label: string }[] } | undefined;

  it('with the second SMC named the IFE shot is legal and offered; without, the refusal names him', () => {
    const { engine, state } = facing();
    expect(check(engine, state, { type: 'fire.ordnance', shot: ife() })).toBe(SMC_NAME_HELPER);
    expect(check(engine, state, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) })).toBeNull();
    const offered = ordnanceActs(engine, state, 'ge').filter((x) => x.targetType === 'IFE');
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((x) => x.helper === 'l2' && x.director === undefined)).toBe(true);
  });

  it('the penalties that reach the IFT: B# -2, Multiple ROF less one on top of the IFE\'s one; no +2, no halving; both SMC have used a SW', () => {
    const { engine, state } = facing('ge.AA40L', [], { dice: [3, 4] });
    const env = engine.env(state);
    expect(env.query('sw.breakdown', { sw: 'gun', user: 'l1' }, null)).toBe(10);
    expect(env.query('sw.rof', { sw: 'gun', user: 'l1' }, 0)).toBe(1);
    const t = act(engine, state, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) });
    const a = attackOf(t.events as never)!;
    // IFE 8 at full FP: two SMC fire it, so it is no lone SMC's Area Fire; A21.12's +2 is for To Hit attempts only.
    expect(a.fp).toBe(8);
    expect(a.explain.map((n) => n.label)).not.toContain('+2 Non-Qualified Use');
    expect(t.state.pieces['l1']!.tags['firedSw']).toBe(true);
    expect(t.state.pieces['l2']!.tags).toMatchObject({ firedSw: true, mgHelped: true, gunHelped: 'gun' });
    // The 9-1 has used a SW, this Gun: he helps fire no other weapon this phase (SK1 4.0).
    expect(t.state.pieces['gun']!.tags['fire']).toBe('prep');
  });

  it('a kept ROF is fired again by the same two SMC; the record goes as the phase ends', () => {
    const { engine, state } = facing('ge.AA40L', [], { dice: [3, 1, 3, 6] });
    let s = act(engine, state, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) }).state;
    expect(s.pieces['gun']!.tags['fire']).toBeUndefined();
    expect(check(engine, s, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) })).toBeNull();
    s = act(engine, s, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) }).state;
    expect(s.pieces['gun']!.tags['fire']).toBe('prep');
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.pieces['l2']!.tags['gunHelped']).toBeUndefined();
  });

  it('C2.29: no leader directs it, and no other unit joins it in a Fire Group', () => {
    const { engine, state } = facing('ge.AA40L', [{ id: 'l3', def: 'ge.L80', side: 'ge', hex: 'uJ6' }]);
    expect(check(engine, state, { type: 'fire.ordnance', shot: ife({ helper: 'l2', director: 'l3' }) })).toMatch(/A7.531/);
    expect(check(engine, state, { type: 'fire', decl: { units: ['l3'], sw: ['gun'], target: 'uJ4', mgHelpers: { gun: 'l2' } } })).not.toBeNull();
  });

  it('a Gun captured from the enemy doubles the IFT penalties: B# -4, ROF -2 on top of the IFE\'s one', () => {
    const { engine, state } = facing('ru.AA40L');
    const env = engine.env(state);
    expect(env.query('sw.breakdown', { sw: 'gun', user: 'l1' }, null)).toBe(8);
    expect(env.query('sw.rof', { sw: 'gun', user: 'l1' }, 0)).toBe(0);
    expect(check(engine, state, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) })).toBeNull();
  });

  it('a spent or broken second SMC is no help', () => {
    const spent = facing('ge.AA40L', []);
    const s = { ...spent.state, pieces: { ...spent.state.pieces, l2: { ...spent.state.pieces['l2']!, tags: { ...spent.state.pieces['l2']!.tags, firedSw: true } } } };
    expect(check(spent.engine, s, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) })).toMatch(/already used a SW this phase/);
    const b = { ...spent.state, pieces: { ...spent.state.pieces, l2: { ...spent.state.pieces['l2']!, tags: { ...spent.state.pieces['l2']!.tags, broken: true } } } };
    expect(check(spent.engine, b, { type: 'fire.ordnance', shot: ife({ helper: 'l2' }) })).toMatch(/not in Good Order/);
  });

  it('the Starter Kit is untouched: a squad firing the Gun\'s IFE still takes the +2 Non-Qualified Use on the IFT', () => {
    const pieces = (ca: number): PieceSpec[] => [
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uJ6' },
      { id: 'gun', def: 'ge.AA40L', side: 'ge', heldBy: 'sq', tags: { ca } },
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    ];
    const probe = game(pieces(0), { modules: SK });
    const ca = spineFor(probe.engine, probe.state, 'uJ6', 'uJ4');
    const labels = (modules: RuleModule[]) => {
      const { engine, state } = game(pieces(ca), { modules, dice: [3, 4] });
      return attackOf(act(engine, state, { type: 'fire.ordnance', shot: ife() }).events as never)!.explain.map((n) => n.label);
    };
    expect(labels(SK)).toContain('+2 Non-Qualified Use');
    expect(labels(ASL)).not.toContain('+2 Non-Qualified Use');
  });
});

describe('A21.13 with C2.29 across turns: two SMC fire the Gun\'s IFE, the Player Turn ends, and they play on normally', () => {
  const playTo = (engine: Engine, s0: GameState, until: (s: GameState) => boolean) => {
    let s = s0;
    for (let i = 0; i < 400 && !until(s); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal[0]!;
      s = act(engine, s, a).state;
    }
    return s;
  };
  const MARKS = ['fire', 'firedSw', 'firedSwAs', 'mgHelped', 'gunHelped', 'rofFired', 'intensive'];
  const marks = (s: GameState, ids: string[]) => ids.flatMap((id) => MARKS.filter((m) => s.pieces[id]?.tags[m] !== undefined).map((m) => `${id}.${m}`));

  it('fired in the PFPh; next Player Turn the marks are gone and the pair fires the IFE again', () => {
    const probe = game([{ id: 'x', def: 'ge.L80', side: 'ge', hex: 'uJ6' }]);
    const ca = spineFor(probe.engine, probe.state, 'uJ6', 'uJ4');
    const { engine, state } = game(
      [
        { id: 'l1', def: 'ge.L81', side: 'ge', hex: 'uJ6' },
        { id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ6' },
        { id: 'gun', def: 'ge.AA40L', side: 'ge', heldBy: 'l1', tags: { ca } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
      ],
      { dice: [3, 4] },
    );
    const shot: OrdnanceShot = { weapon: 'gun', target: 'uJ4', targetType: 'IFE', helper: 'l2' };
    let s = act(engine, state, { type: 'fire.ordnance', shot }).state;
    expect(marks(s, ['l1', 'l2'])).toEqual(expect.arrayContaining(['l1.firedSw', 'l2.firedSw', 'l2.mgHelped', 'l2.gunHelped']));
    s = playTo(engine, s, (x) => x.attacker === 'ru' && x.phase === 'PFPh');
    expect(marks(s, ['l1', 'l2', 'gun'])).toEqual([]);
    s = playTo(engine, s, (x) => x.attacker === 'ge' && x.phase === 'PFPh' && x.turn === 2);
    expect(marks(s, ['l1', 'l2', 'gun'])).toEqual([]);
    expect(check(engine, s, { type: 'fire.ordnance', shot })).toBeNull();
    expect(ordnanceActs(engine, s, 'ge').some((x) => x.targetType === 'IFE' && x.helper === 'l2')).toBe(true);
  });
});

describe('A21.13 EXC, C9.2: a lone SMC fires a mortar ≤ 82mm as if it were a light mortar', () => {
  // The 8-1 possesses an 81mm mortar in uJ8 (Covered Arc spine 3); a Russian 4-4-7 four hexes off, in uJ4, outside it.
  const base = (mtr = 'ge.MTR81s', extra: PieceSpec[] = []): PieceSpec[] => [
    { id: 'l1', def: 'ge.L81', side: 'ge', hex: 'uJ8' },
    { id: 'm', def: mtr, side: 'ge', heldBy: 'l1', tags: { ca: 3 } },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    ...extra,
  ];
  const shot = (extra: Partial<OrdnanceShot> = {}): OrdnanceShot => ({ weapon: 'm', target: 'uJ4', targetType: 'ATT', ...extra });

  it('no Non-Qualified Use penalty, no Covered Arc, no Multiple ROF', () => {
    const { engine, state } = game(base());
    const map = statics(engine.env(state)).map;
    expect(inCoveredArc(map.hex('uJ8')!.cube, 3, map.hex('uJ4')!.cube)).toBe(false);
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot() })).toBeNull();
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot({ ca: 0 }) })).toMatch(/has no Covered Arc/);
    const env = engine.env(state);
    const sc = shotContext(env, shot(), 'prep', 'ge');
    expect(sc.asLightMortar).toBe(true);
    expect(sc.nonQualified).toBe(false);
    expect(env.query('ordnance.rof', sc, 3)).toBe(0);
    expect(env.query('ordnance.breakdown', sc, 12)).toBe(12);
    expect(drmLabels(engine, state, shot())).not.toContain('+2 Non-Qualified Use');
    expect(drmLabels(engine, state, shot()).some((l) => /Covered Arc/.test(l))).toBe(false);
    expect(ordnanceActs(engine, state, 'ge')).toContainEqual(expect.objectContaining({ weapon: 'm', target: 'uJ4', targetType: 'ATT' }));
    expect(ordnanceActs(engine, state, 'ge').every((s) => s.ca === undefined)).toBe(true);
    // The shot says it was fired as a light mortar, for its log line.
    const t = act(engine, state, { type: 'fire.ordnance', shot: shot() });
    expect(t.events.find((e) => e.type === 'sk2.ordnance.shot')?.payload).toMatchObject({ firer: 'l1', asLightMortar: true });
  });

  it('another leader of his Location may direct it (normal leadership To Hit modification)', () => {
    const { engine, state } = game(base('ge.MTR81s', [{ id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ8' }]));
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot({ director: 'l2' }) })).toBeNull();
    expect(drmLabels(engine, state, shot({ director: 'l2' }))).toContain('-1 leadership');
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot({ director: 'l1' }) })).toMatch(/cannot direct his own fire/);
  });

  it('with a second SMC named it is fired as a crew-served weapon: the Non-Qualified Use penalties, ROF 3 - 1', () => {
    const probe = game(base());
    const ca = spineFor(probe.engine, probe.state, 'uJ8', 'uJ4');
    const { engine, state } = game(base('ge.MTR81s', [{ id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ8' }]).map((p) => (p.id === 'm' ? { ...p, tags: { ca } } : p)));
    const env = engine.env(state);
    const sc = shotContext(env, shot({ helper: 'l2' }), 'prep', 'ge');
    expect(sc.asLightMortar).toBeUndefined();
    expect(sc.nonQualified).toBe(true);
    expect(env.query('ordnance.rof', sc, 0)).toBe(2);
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot({ helper: 'l2' }) })).toBeNull();
  });

  it('an enemy mortar keeps the captured penalties (A21.11-.12)', () => {
    const { engine, state } = game(base('ru.MTR82s'));
    const sc = shotContext(engine.env(state), shot(), 'prep', 'ge');
    expect(sc.captured).toBe(true);
    expect(sc.nonQualified).toBe(false);
    expect(drmLabels(engine, state, shot())).toContain('+2 captured use');
  });

  it('fired as a light mortar it is a SW: no Intensive Fire once its shot is spent (C9.2)', () => {
    const { engine, state } = game(base(), { dice: [5, 6] });
    const s = act(engine, state, { type: 'fire.ordnance', shot: shot() }).state;
    expect(check(engine, s, { type: 'fire.ordnance', shot: shot({ intensive: true }) })).toBe('A mortar fired as a light mortar is a SW: no Intensive Fire (ASLRB A21.13, C9.2)');
    expect(ordnanceActs(engine, s, 'ge').some((x) => x.intensive)).toBe(false);
  });

  it('a hero has both ways: as a light mortar, or as a hero firing a crew-served weapon (A15.23); a leader not heroic only the first', () => {
    const probe = game(base());
    const ca = spineFor(probe.engine, probe.state, 'uJ8', 'uJ4');
    const hero = base().map((p) => (p.id === 'l1' ? { ...p, def: 'ge.hero' } : p.id === 'm' ? { ...p, tags: { ca } } : p));
    const { engine, state } = game(hero);
    const env = engine.env(state);
    expect(env.query('ordnance.heroChoice', { weapon: 'm' }, false)).toBe(true);
    const offered = ordnanceActs(engine, state, 'ge');
    expect(offered.some((x) => !x.asHero)).toBe(true);
    expect(offered.some((x) => x.asHero)).toBe(true);
    // As a light mortar: no penalty, no Multiple ROF.
    const light = shotContext(env, shot(), 'prep', 'ge');
    expect(light.asLightMortar).toBe(true);
    expect(env.query('ordnance.rof', light, 3)).toBe(0);
    // As a hero: "as if it were captured and being fired by an enemy crew": the penalties, its Covered Arc, ROF less one.
    const asHero = shotContext(env, shot({ asHero: true }), 'prep', 'ge');
    expect(asHero.asLightMortar).toBeUndefined();
    expect(asHero.nonQualified).toBe(true);
    expect(env.query('ordnance.rof', asHero, 0)).toBe(2);
    expect(drmLabels(engine, state, shot({ asHero: true }))).toContain('+2 Non-Qualified Use');
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot({ asHero: true }) })).toBeNull();
    const t = act(engine, state, { type: 'fire.ordnance', shot: shot({ asHero: true }) });
    expect(t.events.find((e) => e.type === 'sk2.ordnance.shot')?.payload).toMatchObject({ firer: 'l1', asHero: true });
    expect(t.events.find((e) => e.type === 'sk2.ordnance.shot')?.payload).not.toHaveProperty('asLightMortar');
    // No leader directs the hero's shot (A7.531); the light-mortar way may be directed (C9.2).
    const two = game(hero.concat([{ id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ8' }]));
    expect(check(two.engine, two.state, { type: 'fire.ordnance', shot: shot({ asHero: true, director: 'l2' }) })).toMatch(/A7.531/);
    expect(check(two.engine, two.state, { type: 'fire.ordnance', shot: shot({ director: 'l2' }) })).toBeNull();
    // An 8-1 who is no hero has only the light-mortar way; the Starter Kit has neither.
    const plain = game(base());
    expect(plain.engine.env(plain.state).query('ordnance.heroChoice', { weapon: 'm' }, false)).toBe(false);
    expect(check(plain.engine, plain.state, { type: 'fire.ordnance', shot: shot({ asHero: true }) })).toMatch(/Only a hero possessing a mortar/);
    expect(ordnanceActs(plain.engine, plain.state, 'ge').some((x) => x.asHero)).toBe(false);
  });

  it('a mortar over 82mm is a crew-served weapon a lone SMC may not fire', () => {
    const { engine, state } = game(base('ge.MTR120'));
    expect(engine.env(state).query('ordnance.weaponIllegal', { weapon: 'm', mode: 'prep', side: 'ge' }, null)).toBe(SMC_LONE);
    expect(check(engine, state, { type: 'fire.ordnance', shot: shot() })).toBe(SMC_LONE);
  });
});

describe('A21.13 with C9.2: the Starter Kit light mortar is untouched', () => {
  it('a Gun possessed by a crew is no concern of the module (no helper, no light-mortar shot)', () => {
    const { engine, state } = game([
      { id: 'c', def: 'ge.228c', side: 'ge', hex: 'uJ8' },
      { id: 'm', def: 'ge.MTR81s', side: 'ge', heldBy: 'c', tags: { ca: 0 } },
      { id: 'l', def: 'ge.L81', side: 'ge', hex: 'uJ8' },
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    ]);
    const sc = shotContext(engine.env(state), { weapon: 'm', target: 'uJ4', targetType: 'ATT' }, 'prep', 'ge');
    expect(sc.asLightMortar).toBeUndefined();
    expect(sc.nonQualified).toBe(false);
    expect(check(engine, state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uJ4', targetType: 'ATT', helper: 'l' } })).toMatch(/Only a SMC's MG is fired by two SMC|crew-served weapon possessed by a SMC/);
  });
});

describe('A21.13 across turns: two SMC fire the Gun, the Player Turn ends, and all of them play on normally', () => {
  /** Plays on, passing and ending phases, until `until` holds. */
  const playTo = (engine: Engine, s0: GameState, until: (s: GameState) => boolean) => {
    let s = s0;
    for (let i = 0; i < 400 && !until(s); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal[0]!;
      s = act(engine, s, a).state;
    }
    return s;
  };
  const MARKS = ['fire', 'firedSw', 'firedSwAs', 'mgHelped', 'gunHelped', 'rofFired', 'heroSw', 'intensive'];
  const marks = (s: GameState, ids: string[]) => ids.flatMap((id) => MARKS.filter((m) => s.pieces[id]?.tags[m] !== undefined).map((m) => `${id}.${m}`));

  it('fired in the PFPh; attacked in the enemy turn; next turn the marks are gone, they may fire again, and they move', () => {
    const probe = game([{ id: 'x', def: 'ge.L80', side: 'ge', hex: 'uJ6' }]);
    const ca = spineFor(probe.engine, probe.state, 'uJ6', 'uJ4');
    const { engine, state } = game(
      [
        { id: 'l1', def: 'ge.L81', side: 'ge', hex: 'uJ6' },
        { id: 'l2', def: 'ge.L91', side: 'ge', hex: 'uJ6' },
        { id: 'gun', def: 'ru.AT45L', side: 'ge', heldBy: 'l1', tags: { ca } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
      ],
      { dice: [3, 4] },
    );
    const shot: OrdnanceShot = { weapon: 'gun', target: 'uJ4', targetType: 'ITT', helper: 'l2' };
    let s = act(engine, state, { type: 'fire.ordnance', shot }).state;
    expect(marks(s, ['l1', 'l2'])).toEqual(expect.arrayContaining(['l1.firedSw', 'l2.firedSw', 'l2.mgHelped']));
    expect(check(engine, s, { type: 'fire.ordnance', shot })).not.toBeNull();
    // The Russian Player Turn: the marks of the German fire are gone, and the leaders are a target like any other.
    s = playTo(engine, s, (x) => x.attacker === 'ru' && x.phase === 'PFPh');
    expect(marks(s, ['l1', 'l2', 'gun'])).toEqual([]);
    expect(check(engine, s, { type: 'fire', decl: { units: ['r'], sw: [], target: 'uJ6' } })).toBeNull();
    s = act(engine, s, { type: 'fire', decl: { units: ['r'], sw: [], target: 'uJ6' } }).state;
    // The next German Prep Fire Phase: the two SMC may fire the Gun again, with the same penalties (they hold fire, to move).
    s = playTo(engine, s, (x) => x.attacker === 'ge' && x.phase === 'PFPh' && x.turn === 2);
    expect(marks(s, ['l1', 'l2', 'gun'])).toEqual([]);
    const alive = (id: string) => s.pieces[id]?.loc.kind !== 'eliminated' && !s.pieces[id]?.tags['broken'];
    // The dice (4s) leave both leaders unharmed by the Russian attack and the Gun working.
    expect(alive('l1') && alive('l2') && s.pieces['gun']?.loc.kind === 'held' && !s.pieces['gun']!.tags['malf']).toBe(true);
    {
      expect(check(engine, s, { type: 'fire.ordnance', shot })).toBeNull();
      const sc = shotContext(engine.env(s), shot, 'prep', 'ge');
      expect(sc.nonQualified && sc.captured).toBe(true);
      expect(ordnanceActs(engine, s, 'ge').some((x) => x.helper === 'l2')).toBe(true);
    }
    // The MPh: the 9-1 moves off; the 8-1 drops the Gun (A4.43) and moves too. The Russian declines his Defensive First Fire.
    const settle = (x: GameState) => {
      let y = x;
      while (engine.currentDecision(y)!.kind === 'firstFire') y = act(engine, y, { type: 'defPass' }).state;
      return y;
    };
    s = playTo(engine, s, (x) => x.attacker === 'ge' && x.phase === 'MPh');
    expect(marks(s, ['l1', 'l2', 'gun'])).toEqual([]);
    {
      s = act(engine, s, { type: 'move.start', units: ['l2'] }).state;
      s = act(engine, s, { type: 'move.step', to: 'uJ7' }).state;
      s = settle(s);
      expect(s.pieces['l2']!.loc).toMatchObject({ kind: 'hex', hex: 'uJ7' });
      s = settle(act(engine, s, { type: 'move.end' }).state);
    }
    {
      s = act(engine, s, { type: 'move.drop', sw: 'gun' }).state;
      s = act(engine, s, { type: 'move.start', units: ['l1'] }).state;
      s = act(engine, s, { type: 'move.step', to: 'uK6' }).state;
      s = settle(s);
      expect(s.pieces['l1']!.loc).toMatchObject({ kind: 'hex', hex: 'uK6' });
      expect(s.pieces['gun']!.loc).toMatchObject({ kind: 'hex', hex: 'uJ6' });
    }
  });
});
