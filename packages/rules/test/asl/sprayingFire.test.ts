import { describe, expect, it } from 'vitest';
import { type Action, type Engine, type GameEvent, type GameState, type LoggedEvent, type RuleModule, sameView } from '@asl/engine';
import { aslCoreModules, piecesModule, redactState, turnModule, type CounterDef, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Spraying Fire (ASLRB A9.5, A9.51, A9.52, A7.34, A8.24; C2.29). Board u, Open Ground unless a test says otherwise: uG4 sees
 * uH3 (adjacent) and uI4 (two hexes), which share a hexside (the A9.5 EX); uA5 sees uC5 (two hexes) and uD4 (three), which
 * share one (the A7.34 EX); uQ5 and uS5 are both adjacent to uR4 and uR5.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };
const RU_GE: Partial<ScenarioDef> = { ...GE_RU, firstSide: 'ru' };
const AM_RU: Partial<ScenarioDef> = { firstSide: 'am', sides: [{ side: 'am', name: 'American', nationality: 'am', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };

const squad = (id: string, fp: number, range: number, extra: Partial<CounterDef> = {}): CounterDef =>
  ({ id, nationality: id.slice(0, 2), kind: 'squad', quality: '1', fp, range, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: false, elrExempt: false, ...extra }) as CounterDef;
/** The counters with their Range underlined (A1.22), as the real ones are; the Mark VIB (its CMG is the MA). */
const SPRAY_COUNTERS: Record<string, CounterDef> = {
  'ge.548': squad('ge.548', 5, 4, { quality: 'E', assaultFire: true, sprayingFire: true } as Partial<CounterDef>),
  'ru.628': squad('ru.628', 6, 2, { quality: 'E', sprayingFire: true } as Partial<CounterDef>),
  'ge.467': { ...COUNTERS['ge.467']!, sprayingFire: true } as CounterDef,
  'ru.527': { ...COUNTERS['ru.527']!, sprayingFire: true } as CounterDef,
  // A squad with both underlines (Q&A [K33-ARE] to A7.34 & A7.36 asks of a 6-6-6), and one of Range 2.
  'am.666': { ...COUNTERS['am.666']!, sprayingFire: true } as CounterDef,
  'am.528': squad('am.528', 5, 2, { quality: 'E', assaultFire: true, sprayingFire: true } as Partial<CounterDef>),
  'br.mkvib': { id: 'br.mkvib', nationality: 'br', name: 'Mark VIB', kind: 'vehicle', tracked: true, mp: 18, groundPressure: 'low', af: { hull: { front: 1, side: 1, rear: 1 }, turret: { front: 1, side: 1, rear: 1 } }, turret: 'ST', targetSize: 'small', mg: { cmg: 10 }, maMg: { mg: 'cmg', rof: 1 }, cs: 3, ceDrm: 2, crewMorale: 8, cvp: 0 } as CounterDef,
  'br.mkvib.cmg': { id: 'br.mkvib.cmg', nationality: 'br', kind: 'sw', type: 'CMG', fp: 10, range: 12, pp: 0, fixed: true, rof: 1, b: 12, repair: 1 } as CounterDef,
};

function game(pieces: PieceSpec[], opts: { asl?: boolean; scenario?: Partial<ScenarioDef>; terrain?: Record<string, HexTerrainSpec>; startPhase?: string; dice?: number[] } = {}) {
  return makeEngine({
    board: 'u',
    scenario: opts.scenario ?? GE_RU,
    modules: opts.asl === false ? SK : ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    counters: SPRAY_COUNTERS,
    ...(opts.terrain ? { terrain: opts.terrain } : {}),
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as never);
};
type Attack = { attack: { target: string; spray?: string[]; parts: string[] }; fp: number; column: number | null; dr: [number, number]; drm: number; fpExplain: { label?: string }[]; explain: { label?: string }[] };
const attacks = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.fire.attack').map((e) => e.payload as Attack);
const results = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.fire.result').map((e) => e.payload as { unit: string; result: { kind: string; n?: number } });
const fire = (units: string[], sw: string[], target: string, spray?: string, extra: Record<string, unknown> = {}) => ({ type: 'fire', decl: { units, sw, target, ...(spray ? { spray } : {}), ...extra } });
/** Ends phases (passing any interrupt) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker?: string) {
  let s = s0;
  for (let i = 0; i < 200 && !(s.phase === phase && (!attacker || s.attacker === attacker)); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.pass' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('move') && !x.type.startsWith('advance.') && x.type !== 'defFire') ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('Spraying Fire is full ASL only', () => {
  it('the Starter Kit refuses any spray (SK1 3.2; SK1 1.2.2 "ignore underline")', () => {
    const { engine, state } = game([{ id: 'g', def: 'ge.548', side: 'ge', hex: 'uG4' }, { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' }, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' }], { asl: false });
    expect(check(engine, state, fire(['g'], [], 'uH3', 'uI4'))).toMatch(/No Spraying Fire in the Starter Kit/);
    expect(engine.legalActions(state, 'ge').some((a) => (a['decl'] as { spray?: string } | undefined)?.spray)).toBe(false);
  });
});

describe('A9.5 the attack: two Locations, one Original DR', () => {
  const pieces: PieceSpec[] = [
    { id: 'g', def: 'ge.548', side: 'ge', hex: 'uG4' },
    { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
    { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
    { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' },
  ];
  const WOOD = { uH3: { terrain: 'building-wood', buildingId: 'u-H3' } };

  it('the A9.5 EX: a 5-4-8 with a LMG sprays H3 (8 FP PBF, the building TEM) and I4 (4 FP, no DRM) with one DR; marked once', () => {
    const { engine, state } = game(pieces, { terrain: WOOD });
    engine.forceDice(3, 4);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    const [a, b] = attacks(r.events);
    expect(attacks(r.events)).toHaveLength(2);
    expect(a!.attack).toMatchObject({ target: 'uH3', spray: ['uH3', 'uI4'] });
    expect(b!.attack).toMatchObject({ target: 'uI4', spray: ['uH3', 'uI4'] });
    expect([a!.fp, b!.fp]).toEqual([8, 4]);
    expect(a!.fpExplain.map((n) => n.label)).toContain('½ Spraying Fire (Area Fire)');
    expect(a!.drm).toBeGreaterThan(0);
    expect(b!.drm).toBe(0);
    expect(a!.dr).toEqual([3, 4]);
    expect(b!.dr).toEqual([3, 4]);
    // One roll, one ROF outcome, the firers marked once.
    expect(r.events.filter((e) => e.type === 'sk1.fire.rof')).toHaveLength(1);
    expect(r.state.pieces['g']!.tags['fire']).toBe('prep');
    expect(r.state.pieces['lmg']!.tags['fire']).toBe('prep');
    // Each Location's units take that Location's result.
    expect(results(r.events).map((x) => x.unit).sort()).toEqual(['r1', 'r2']);
  });

  it('a Location out of a firer\'s LOS is unaffected; the other is attacked (A9.5, A6.11)', () => {
    // Woods in uH3 block the LOS from uG4 to uI3 (through its centre), not to uI4 (along its hexside).
    const { engine, state } = game([...pieces.filter((p) => p.id !== 'r1'), { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uI3' }], { terrain: { uH3: { terrain: 'woods' } } });
    const env = engine.env(state);
    expect(env.query('los.trace', { from: 'uG4', to: 'uI3' }, { clear: true, hindrance: 0, parts: [] }).clear).toBe(false);
    expect(env.query('los.trace', { from: 'uG4', to: 'uI4' }, { clear: true, hindrance: 0, parts: [] }).clear).toBe(true);
    engine.forceDice(3, 4);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uI3', 'uI4'));
    expect(attacks(r.events).map((x) => x.attack.target)).toEqual(['uI4']);
    expect(r.events.find((e) => e.type === 'sk1.fire.noLos')?.payload).toMatchObject({ attack: { target: 'uI3', spray: ['uI3', 'uI4'] } });
    expect(results(r.events).map((x) => x.unit)).toEqual(['r2']);
    expect(r.state.pieces['g']!.tags['fire']).toBe('prep');
  });

  it('a leader directing the spray gives his DRM in both Locations (A7.53; Q&A [Probst] to A7.34 & A9.5)', () => {
    const { engine, state } = game([...pieces, { id: 'l', def: 'ge.L91', side: 'ge', hex: 'uG4' }]);
    engine.forceDice(3, 4);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4', { directors: ['l'] }));
    const [a, b] = attacks(r.events);
    for (const x of [a!, b!]) expect(x.explain.map((n) => n.label)).toContain('-1 leadership');
    expect(r.state.pieces['l']!.tags['fire']).toBe('prep');
  });

  it('KIA in each specifically targeted Location, by Random Selection there (A7.301; Q&A [Cole] to A9.5)', () => {
    const { engine, state } = game([...pieces, { id: 'r3', def: 'ru.447', side: 'ru', hex: 'uH3' }, { id: 'r4', def: 'ru.447', side: 'ru', hex: 'uI4' }]);
    // 8 FP (column 8) at H3, 4 FP (column 4) at I4: a DR of 3 is a KIA at H3 and a 2MC at I4 on the test IFT.
    engine.forceDice(1, 2);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    const kia = r.events.filter((e) => e.type === 'piece.eliminated').map((e) => (e.payload as { id: string }).id);
    expect(kia.filter((id) => id === 'r1' || id === 'r3').length).toBeGreaterThan(0);
    expect(kia.some((id) => id === 'r2' || id === 'r4')).toBe(false);
  });

  it('breakdown, ROF and cowering once, from the one DR (A9.7, A9.2, A7.9)', () => {
    // An Original 11 breaks the LMG down (B11): once, though two Locations are attacked.
    const { engine, state } = game(pieces);
    engine.forceDice(5, 6);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    expect(r.state.pieces['lmg']!.tags['malf']).toBe(true);
    expect(r.events.filter((e) => e.type === 'sk1.fire.rof')).toHaveLength(0);
    // Doubles cower both attacks one column, once (the squad is not Inexperienced).
    const { engine: e2, state: s2 } = game(pieces);
    e2.forceDice(4, 4);
    const r2 = act(e2, s2, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    const [a, b] = attacks(r2.events);
    expect([a!.column, b!.column]).toEqual([6, 2]);
    expect(r2.state.pieces['g']!.tags['fire']).toBe('prep');
    // The LMG keeps its ROF on a colored 1 and stays unmarked for a second spray (A9.2).
    const { engine: e3, state: s3 } = game(pieces);
    e3.forceDice(4, 1);
    const r3 = act(e3, s3, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    expect(r3.events.filter((e) => e.type === 'sk1.fire.rof')).toHaveLength(1);
    expect(r3.state.pieces['lmg']!.tags['fire']).toBeUndefined();
    expect(check(e3, r3.state, fire([], ['lmg'], 'uH3', 'uI4'))).toBeNull();
  });
});

describe('A7.34 squad Spraying Fire', () => {
  it('the A7.34 EX: a 6-2-8 sprays C5 (3 FP) and D4 at three hexes (Long Range: 1½ FP, the woods TEM), one DR', () => {
    const { engine, state } = game(
      [
        { id: 'r', def: 'ru.628', side: 'ru', hex: 'uA5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC5' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uD4' },
      ],
      { scenario: RU_GE, terrain: { uD4: { terrain: 'woods' } } },
    );
    engine.forceDice(1, 2);
    const r = act(engine, state, fire(['r'], [], 'uC5', 'uD4'));
    const [a, b] = attacks(r.events);
    expect([a!.fp, b!.fp]).toEqual([3, 1.5]);
    expect(b!.fpExplain.map((n) => n.label)).toEqual(expect.arrayContaining(['½ long range (Area Fire)', '½ Spraying Fire (Area Fire)']));
    expect([a!.column, b!.column]).toEqual([2, 1]);
    expect(a!.drm).toBe(0);
    expect(b!.drm).toBe(1);
  });

  it('is limited to three hexes; never a HS (A7.34); a squad without the underlined Range fires its MG alone (A1.22)', () => {
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uG4' },
      { id: 'hs', def: 'ge.247', side: 'ge', hex: 'uG4' },
      { id: 'p', def: 'ge.447', side: 'ge', hex: 'uG5' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'p' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uK3' },
    ]);
    const env = engine.env(state);
    const map = (env as unknown as { statics: { map: { distance(a: string, b: string): number } } }).statics.map;
    // Two adjacent Locations four hexes off.
    expect([map.distance('uG4', 'uK3'), map.distance('uG4', 'uK4'), map.distance('uK3', 'uK4')]).toEqual([4, 4, 1]);
    expect(check(engine, state, fire(['g'], [], 'uK3', 'uK4'))).toMatch(/limited to three hexes.*A7\.34/);
    expect(check(engine, state, fire(['hs'], [], 'uH3', 'uI4'))).toMatch(/half-squad never uses Spraying Fire.*A7\.34/);
    expect(check(engine, state, fire(['p'], ['lmg'], 'uH3', 'uI4'))).toMatch(/no underlined Range.*fire its MG alone/);
    expect(check(engine, state, fire([], ['lmg'], 'uH3', 'uI4'))).toBeNull();
  });

  it('a squad without the underlined Range and without a MG is refused with no word of a MG (A1.22, A7.34)', () => {
    const { engine, state } = game([
      { id: 'p', def: 'ge.447', side: 'ge', hex: 'uG5' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
    ]);
    const why = check(engine, state, fire(['p'], [], 'uH3', 'uI4'));
    expect(why).toMatch(/no underlined Range, ASLRB A1\.22, A7\.34\)$/);
    expect(why).not.toMatch(/MG/);
  });

  it('AFPh: halved, halved again, +1 Assault Fire within Normal Range only (A7.36; Q&A [K33-ARE]: a 6-6-6 sprays 3 FP per hex)', () => {
    const { engine, state } = game(
      [
        { id: 'a', def: 'am.666', side: 'am', hex: 'uG4' },
        { id: 'b', def: 'am.528', side: 'am', hex: 'uA5' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uI3' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' },
        { id: 'r3', def: 'ru.447', side: 'ru', hex: 'uC5' },
        { id: 'r4', def: 'ru.447', side: 'ru', hex: 'uD4' },
      ],
      { scenario: AM_RU, startPhase: 'AFPh' },
    );
    engine.forceDice(4, 3);
    let r = act(engine, state, fire(['a'], [], 'uI3', 'uI4'));
    expect(attacks(r.events).map((x) => x.fp)).toEqual([3, 3]);
    // Range 2: C5 within Normal Range (5 × ½ × ½ + 1, FRU = 3), D4 at three hexes Long Range, no +1 (5 × ⅛ = ⅝).
    engine.forceDice(4, 3);
    r = act(engine, r.state, fire(['b'], [], 'uC5', 'uD4'));
    const [c, d] = attacks(r.events);
    expect(c!.fp).toBe(3);
    expect(c!.fpExplain.map((n) => n.label)).toContain('+1 Assault Fire');
    expect(d?.fpExplain.map((n) => n.label) ?? []).not.toContain('+1 Assault Fire');
  });
});

describe('A9.5, A9.52 the Locations and the Fire Group', () => {
  const base: PieceSpec[] = [
    { id: 'g', def: 'ge.467', side: 'ge', hex: 'uG4' },
    { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
    { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
    { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' },
  ];

  it('two Locations sharing a hexside; never the firer\'s own; no Snap Shot (A9.5, A7.212, A8.15)', () => {
    const { engine, state } = game([...base, { id: 'r5', def: 'ru.447', side: 'ru', hex: 'uI3' }]);
    expect(check(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI3'))).toBeNull();
    expect(check(engine, state, fire(['g'], ['lmg'], 'uH3', 'uJ4'))).toMatch(/share a common hexside.*A9\.5/);
    expect(check(engine, state, fire(['g'], ['lmg'], 'uH3', 'uH3'))).toMatch(/two different Locations/);
    expect(check(engine, state, fire(['g'], ['lmg'], 'uG4', 'uH3'))).toMatch(/own Location.*A9\.5, A7\.212/);
    expect(check(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4', { snap: ['uH3', 'uG3'] }))).toMatch(/Snap Shot cannot be Spraying Fire/);
  });

  it('outside the MPh either Location may hold no Known enemy unit (A9.5 "any two target Locations")', () => {
    const { engine, state } = game(base.filter((p) => p.id !== 'r2'));
    expect(check(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4'))).toBeNull();
    engine.forceDice(3, 4);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    expect(attacks(r.events)).toHaveLength(2);
  });

  it('a Fire Group sprays only if every member can (A9.52); a leader adds no FP', () => {
    const { engine, state } = game([...base, { id: 'p', def: 'ge.447', side: 'ge', hex: 'uG4' }]);
    expect(check(engine, state, fire(['g', 'p'], ['lmg'], 'uH3', 'uI4'))).toMatch(/no underlined Range/);
  });

  it('two levels of one building hex within one level; a level 1 and the ground of the hex next door (A9.5)', () => {
    const LEVELS = { upper: 1 as const, stairwell: 'inherent' as const };
    const HOUSE: Record<string, HexTerrainSpec> = {
      uK4: { terrain: 'building-stone', buildingId: 'u-B16', building: LEVELS, obstacleHeight: 1.5 },
      uK5: { terrain: 'building-stone', buildingId: 'u-B16', building: LEVELS, obstacleHeight: 1.5 },
    };
    const { engine, state } = game(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uI4' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK4' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uK4', level: 1 },
        { id: 'r3', def: 'ru.447', side: 'ru', hex: 'uK5' },
      ],
      { terrain: HOUSE },
    );
    expect(check(engine, state, fire(['g'], [], 'uK4', 'uK4:1'))).toBeNull();
    // Q2: the level limit binds two Locations of one hex only; level 1 of K4 and the ground of K5 share a hexside.
    expect(check(engine, state, fire(['g'], [], 'uK4:1', 'uK5'))).toBeNull();
    // The open hex uJ4 has no level 1: two "Locations" of one non-building hex are refused.
    expect(check(engine, state, fire(['g'], [], 'uJ5', 'uJ5:1'))).not.toBeNull();
  });

  it('Mandatory Fire Group: a spray is an attack on each Location, whichever comes first (A7.55; Q&A [K33] to A7.55 & A9.52)', () => {
    const pieces: PieceSpec[] = [
      { id: 'p', def: 'ge.447', side: 'ge', hex: 'uG4' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'p' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' },
    ];
    // The LMG sprays alone, then the 4-4-7 may not fire its own FP at either Location.
    const { engine, state } = game(pieces);
    engine.forceDice(3, 4);
    const s = act(engine, state, fire([], ['lmg'], 'uH3', 'uI4')).state;
    expect(check(engine, s, fire(['p'], [], 'uI4'))).toMatch(/already attacked uI4/);
    expect(check(engine, s, fire(['p'], [], 'uH3'))).toMatch(/already attacked uH3/);
    // The other order: the 4-4-7 fires at I4, then the LMG may not spray H3 and I4.
    const { engine: e2, state: s2 } = game(pieces);
    e2.forceDice(3, 4);
    const t = act(e2, s2, fire(['p'], [], 'uI4')).state;
    expect(check(e2, t, fire([], ['lmg'], 'uH3', 'uI4'))).toMatch(/A7\.55, A9\.52/);
  });
});

describe('Who sprays: MGs, a vehicle\'s MA MG, IFE (A9.5, C2.29)', () => {
  it('refuses a FT, an ATR and a vehicle\'s BMG/CMG that is not the MA; allows the Mark VIB\'s CMG MA and a vehicle\'s IFE', () => {
    const { engine, state } = game(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uG4' },
        { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'g' },
        { id: 'h', def: 'ge.467', side: 'ge', hex: 'uG5' },
        { id: 'atr', def: 'ru.ATR', side: 'ge', heldBy: 'h' },
        { id: 'psw', def: 'ge.psw2341', side: 'ge', hex: 'uF4', tags: { vca: 1, ca: 1 } },
        { id: 'mk', def: 'br.mkvib', side: 'ge', hex: 'uF5', tags: { vca: 1, ca: 1 } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' },
      ],
    );
    expect(check(engine, state, fire([], ['ft'], 'uH3', 'uI4'))).toMatch(/FT cannot use Spraying Fire/);
    expect(check(engine, state, fire([], ['atr'], 'uH3', 'uI4'))).toMatch(/not the ATR/);
    expect(check(engine, state, fire([], ['psw.cmg'], 'uH3', 'uI4'))).toMatch(/CMG cannot use Spraying Fire: only a MG that is the MA/);
    expect(engine.env(state).query('fire.sprayIllegal', { decl: { units: [], sw: ['mk.cmg'], target: 'uH3', spray: 'uI4' }, mode: 'prep', side: 'ge' }, 'x')).toBeNull();
    expect(engine.env(state).query('fire.sprayIllegal', { decl: { units: [], sw: ['psw'], target: 'uH3', spray: 'uI4' }, mode: 'prep', side: 'ge' }, 'x')).toBeNull();
  });

  it('A9.51: no effect on a Buttoned Up AFV; a CE one\'s crew is attacked as by Small Arms', () => {
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uG4' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'uH3', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'uI4', tags: { vca: 0, ca: 0, ce: true } },
    ]);
    engine.forceDice(1, 2);
    const r = act(engine, state, fire(['g'], ['lmg'], 'uH3', 'uI4'));
    const rs = results(r.events);
    expect(rs.find((x) => x.unit === 't1')!.result.kind).toBe('none');
    expect(r.events.some((e) => e.type === 'sk3.vehicle.check' && (e.payload as { vehicle: string }).vehicle === 't1')).toBe(false);
    expect(rs.find((x) => x.unit === 't2')!.result.kind).not.toBe('none');
    expect(r.events.some((e) => e.type === 'sk3.vehicle.check' && (e.payload as { vehicle: string }).vehicle === 't2')).toBe(true);
  });
});

describe('A9.52, A8.24 the MPh: the moving unit in one Location, Residual FP in both', () => {
  // Russian Turn: the 4-4-7 'm' enters uR4 from uR3; the Russian 'n' sits in uR5. The German 4-6-7 with its LMG in uS5 is
  // adjacent to both.
  const pieces: PieceSpec[] = [
    { id: 'm', def: 'ru.447', side: 'ru', hex: 'uR3' },
    { id: 'n', def: 'ru.447', side: 'ru', hex: 'uR5' },
    { id: 'g', def: 'ge.467', side: 'ge', hex: 'uS5' },
    { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
  ];
  const moved = (engine: Engine, s0: GameState) => {
    const s = act(engine, s0, { type: 'move.start', units: ['m'] }).state;
    return act(engine, s, { type: 'move.step', to: 'uR4' }).state;
  };
  const defFire = (units: string[], sw: string[], target: string, spray?: string) => ({ type: 'defFire', decl: { units, sw, target, ...(spray ? { spray } : {}) } });

  it('only the mover is attacked; the other Location\'s FP is halved again and only leaves Residual FP; both counters go at the MPh end', () => {
    const { engine, state } = game(pieces, { scenario: RU_GE, startPhase: 'MPh' });
    const s = moved(engine, state);
    expect(engine.currentDecision(s)!.owner).toBe('ge');
    engine.forceDice(3, 4);
    const r = act(engine, s, defFire(['g'], ['lmg'], 'uR4', 'uR5'));
    const [a, b] = attacks(r.events);
    // R4: 7 × 2 (PBF) × ½ = 7; R5: × ½ again = 3½, no unit attacked.
    expect([a!.fp, b!.fp]).toEqual([7, 3.5]);
    expect(b!.fpExplain.map((n) => n.label)).toContain('½ no moving unit here: Residual FP only');
    expect(results(r.events).map((x) => x.unit)).toEqual(['m']);
    expect(r.state.hexMarkers['uR4']?.['residualFp']).toBe(2);
    expect(r.state.hexMarkers['uR5']?.['residualFp']).toBe(1);
    expect(r.state.pieces['g']!.tags['fire']).toBe('first');
    // The next German Player Turn: no counter is left, and the 4-6-7 Prep Fires normally.
    let t = until(engine, r.state, 'DFPh', 'ru');
    expect(t.hexMarkers['uR4']?.['residualFp']).toBeUndefined();
    expect(t.hexMarkers['uR5']?.['residualFp']).toBeUndefined();
    t = until(engine, t, 'PFPh', 'ge');
    expect(t.pieces['g']!.tags['fire']).toBeUndefined();
    expect(t.pieces['lmg']!.tags['fire']).toBeUndefined();
    engine.forceDice(3, 4);
    const u = act(engine, t, fire(['g'], ['lmg'], 'uR4', 'uR5'));
    expect(attacks(u.events)).toHaveLength(2);
    expect(u.state.pieces['g']!.tags['fire']).toBe('prep');
  });

  it('two Locations without the moving unit are refused (A9.52; Q&A [Gen26.5] to A7.34 & A9.52)', () => {
    const { engine, state } = game([...pieces, { id: 'x', def: 'ru.447', side: 'ru', hex: 'uT5' }], { scenario: RU_GE, startPhase: 'MPh' });
    const s = moved(engine, state);
    expect(check(engine, s, defFire(['g'], ['lmg'], 'uR5', 'uR4'))).not.toBeNull();
    expect(check(engine, s, defFire(['g'], ['lmg'], 'uR5', 'uS4'))).not.toBeNull();
    expect(check(engine, s, defFire(['g'], ['lmg'], 'uR4', 'uR5'))).toBeNull();
  });

  it('a MG keeping ROF leaves Residual FP in neither Location, unless it gives the ROF up: then in both (A8.23, A8.24)', () => {
    const { engine, state } = game(pieces, { scenario: RU_GE, startPhase: 'MPh' });
    const s = moved(engine, state);
    engine.forceDice(4, 1);
    const r = act(engine, s, defFire([], ['lmg'], 'uR4', 'uR5'));
    expect(r.state.pieces['lmg']!.tags['fire']).toBeUndefined();
    expect(r.state.hexMarkers['uR4']?.['residualFp']).toBeUndefined();
    expect(r.state.hexMarkers['uR5']?.['residualFp']).toBeUndefined();
    const legal = engine.legalActions(r.state, 'ge');
    expect(legal.some((a) => a.type === 'defRofDecline' && a['sw'] === 'lmg')).toBe(true);
    const d = act(engine, r.state, { type: 'defRofDecline', sw: 'lmg' });
    // LMG 3 FP × 2 PBF × ½ = 3 (column 2, Residual 1) at R4; × ½ again = 1½ (column 1, none) at R5.
    expect(d.state.hexMarkers['uR4']?.['residualFp']).toBe(1);
    expect(d.state.hexMarkers['uR5']?.['residualFp']).toBeUndefined();
  });

  it('Subsequent First Fire: both Locations within Normal Range and no farther than the closest Known enemy (A8.3)', () => {
    const { engine, state } = game([...pieces.map((p) => (p.id === 'g' ? { ...p, tags: { fire: 'first' } } : p)), { id: 'k', def: 'ru.447', side: 'ru', hex: 'uS6' }], { scenario: RU_GE, startPhase: 'MPh' });
    const s = moved(engine, state);
    // The Russian in uS6 is adjacent to the 4-6-7: R4 and R5 are no farther, so the spray is allowed.
    expect(check(engine, s, defFire(['g'], [], 'uR4', 'uR5'))).toBeNull();
    // From uS5 uQ4 is farther than uS6 (A8.3): a spray at R4 and Q4 is refused.
    expect(check(engine, s, defFire(['g'], [], 'uR4', 'uQ4'))).toMatch(/closest Known Enemy Unit/);
  });
});

describe('A9.52 Final Fire under a First Fire marker', () => {
  it('both hexes adjacent to the firer, or refused', () => {
    const { engine, state } = game(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uG4', tags: { fire: 'first' } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uH4' },
        { id: 'r3', def: 'ru.447', side: 'ru', hex: 'uI4' },
      ],
      { scenario: RU_GE, startPhase: 'DFPh' },
    );
    expect(check(engine, state, fire(['g'], [], 'uH3', 'uI4'))).toMatch(/both hexes are adjacent.*A9\.52/);
    expect(check(engine, state, fire(['g'], [], 'uH3', 'uH4'))).toBeNull();
  });
});

describe('Hidden units in a sprayed Location (A12.3, A12.13)', () => {
  const VIEWERS = ['ge', 'ru', null] as const;
  /** The German 4-6-7 with its LMG sprays H3 (a Russian in view) and I4, where a Russian 4-4-7 is hidden; each viewer's stream. */
  const play = (decl: Record<string, unknown>, dice: [number, number]) => {
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uG4' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
      { id: 'h', def: 'ru.447', side: 'ru', hex: 'uI4', tags: { hip: true } },
    ]);
    engine.forceDice(...dice);
    const t = engine.submit(state, { side: 'ge', decisionId: engine.currentDecision(state)!.id, type: 'fire', decl } as Action);
    const streams: Record<string, string> = {};
    for (const viewer of VIEWERS) {
      const redact = (x: GameState) => redactState(engine, x, viewer);
      const stream = engine.redactTransition(viewer, redact, state, t.events as LoggedEvent[]);
      expect(sameView(engine.applyEvents(redact(state), stream), redact(t.state)), `${viewer}`).toBe(true);
      streams[String(viewer)] = JSON.stringify(stream);
    }
    return { state: t.state, streams };
  };

  it('an attack that does nothing there leaves it hidden from the firer and the spectator, as a normal attack at I4 would', () => {
    const spray = play({ units: ['g'], sw: ['lmg'], target: 'uH3', spray: 'uI4' }, [6, 5]);
    const plain = play({ units: ['g'], sw: ['lmg'], target: 'uI4' }, [6, 5]);
    for (const x of [spray, plain]) {
      expect(x.state.pieces['h']!.tags['hip']).toBe(true);
      expect(x.streams['ge']).not.toContain('"h"');
      expect(x.streams['null']).not.toContain('"h"');
      expect(x.streams['ru']).toContain('"h"');
    }
  });
});

describe('legal() lists a bounded set of sprays (random play reaches them)', () => {
  it('in the PFPh: the group\'s sprayers at each listed target with each Location next to it that holds an enemy', () => {
    const { engine, state } = game([
      { id: 'p', def: 'ge.447', side: 'ge', hex: 'uG4' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'p' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uH3' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uI4' },
    ]);
    const sprays = engine.legalActions(state, 'ge').filter((a) => (a['decl'] as { spray?: string } | undefined)?.spray).map((a) => a['decl'] as { units: string[]; sw: string[]; target: string; spray: string });
    expect(sprays.map((d) => `${d.target}+${d.spray}`).sort()).toEqual(['uH3+uI4', 'uI4+uH3']);
    // The 4-4-7 cannot spray: its LMG alone (A7.34, A9.5).
    for (const d of sprays) expect([d.units, d.sw]).toEqual([[], ['lmg']]);
  });

  it('in the MPh: the moving stack\'s Location with each Location beside it, for Residual FP (A9.52, A8.24)', () => {
    const { engine, state } = game(
      [
        { id: 'm', def: 'ru.447', side: 'ru', hex: 'uR3' },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uS5' },
        { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g' },
      ],
      { scenario: RU_GE, startPhase: 'MPh' },
    );
    let s = act(engine, state, { type: 'move.start', units: ['m'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uR4' }).state;
    const sprays = engine.legalActions(s, 'ge').filter((a) => a.type === 'defFire' && (a['decl'] as { spray?: string }).spray).map((a) => a['decl'] as { target: string; spray: string });
    expect(sprays.length).toBeGreaterThan(0);
    expect(sprays.every((d) => d.target === 'uR4' && d.spray !== 'uS5')).toBe(true);
    for (const a of engine.legalActions(s, 'ge')) expect(check(engine, s, a)).toBeNull();
  });
});
