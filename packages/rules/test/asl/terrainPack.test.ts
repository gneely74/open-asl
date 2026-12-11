import { describe, expect, it } from 'vitest';
import { Engine, buildRuleset, type Action, type GameState, type RuleModule } from '@asl/engine';
import {
  HexGridMap,
  SK4_TERRAIN,
  aslCoreModules,
  piecesModule,
  turnModule,
  type GameMap,
  type HexTerrainSpec,
  type ScenarioDef,
  type Statics,
} from '../../src';
import { ASL_EXTRA_TERRAIN, aslTerrainPackModule } from '../../src/asl/terrainPack';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS, TABLES, act, harness, scenario, type PieceSpec } from '../fixtures';

const FULL_TERRAIN = { ...SK4_TERRAIN, ...ASL_EXTRA_TERRAIN };
const MODULES: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const GE_RU: Partial<ScenarioDef> = {
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

function makePackGame(opts: {
  pieces: PieceSpec[];
  terrain?: Record<string, HexTerrainSpec>;
  roadHexsides?: [string, string][];
  cliffHexsides?: [string, string][];
  startPhase?: string;
  dice?: number[];
  scenario?: Partial<ScenarioDef>;
}) {
  const board = 'u';
  const baseMap = new HexGridMap({
    boards: [{ board, x: 0, y: 0 }],
    terrain: opts.terrain ?? {},
    losEffect: (t) => FULL_TERRAIN[t]?.los ?? 'none',
    inherent: (t) => !!FULL_TERRAIN[t]?.inherent,
    height: (t) => FULL_TERRAIN[t]?.height,
    roadHexsides: opts.roadHexsides,
  });
  let map: GameMap = baseMap;
  if (opts.cliffHexsides?.length) {
    const pairs = new Set(opts.cliffHexsides.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
    map = Object.assign(Object.create(baseMap) as GameMap, {
      hexside: (a: string, b: string) => (pairs.has(`${a}|${b}`) ? [{ kind: 'cliff' as const }] : undefined),
    });
  }
  const sc = scenario({ ...GE_RU, ...opts.scenario });
  const statics: Statics = {
    map,
    counters: COUNTERS,
    terrain: FULL_TERRAIN,
    tables: TABLES,
    scenario: sc,
  };
  const engine = new Engine(
    buildRuleset('test-terrain-pack', [...MODULES, harness(opts.pieces, opts.startPhase ?? 'MPh')]),
    statics,
    opts.dice ? { forcedDice: opts.dice } : {},
  );
  const { state } = engine.createGame({
    scenarioId: 'test-terrain-pack',
    sides: sc.sides.map((x) => x.side),
    attacker: sc.firstSide,
    seed: 'terrain-pack',
  });
  return { engine, state, statics };
}

const passAll = (engine: Engine, s0: GameState) => {
  let s = s0;
  for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ru'; i++) {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
};

const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as Action);
};

describe('ASL_EXTRA_TERRAIN catalog', () => {
  it('exports all 10 required Chapter B minor terrain definitions', () => {
    const keys = [
      'shellholes',
      'marsh',
      'crag',
      'graveyard',
      'gully',
      'stream',
      'stream-dry',
      'stream-shallow',
      'stream-deep',
      'water',
    ];
    for (const k of keys) {
      expect(ASL_EXTRA_TERRAIN[k]).toBeDefined();
      expect(ASL_EXTRA_TERRAIN[k]!.id).toBe(k);
    }
    expect(aslTerrainPackModule.id).toBe('asl.terrainPack');
  });
});

describe('B2 Shellholes', () => {
  it('costs Infantry 2 MF, grants +1 TEM, and negates FFMO', () => {
    const { engine, state } = makePackGame({
      terrain: { uQ6: { terrain: 'shellholes' } },
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    expect(engine.query(state, 'hex.tem', { hex: 'uQ6' }, 0).value).toBe(1);
    expect(engine.query(state, 'hex.openGround', { hex: 'uQ6' }, true).value).toBe(false);
    expect(engine.query(state, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: false }, 0).value).toBe(2);

    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    const step = act(engine, s, { type: 'move.step', to: 'uQ6' });
    s = step.state;
    expect(s.pieces['g']!.loc).toEqual({ kind: 'hex', hex: 'uQ6' });
    // Spent 2 of 4 MF entering shellholes.
    const ms = s.ext['sk1.move'] as { spent: Record<string, number> };
    expect(ms.spent['g']).toBe(2);
  });

  it('costs a tracked vehicle 1 MP and triggers a Bog Check', () => {
    // Forced dice [2, 2] = 4 (passes Bog check, still emits sk3.vehicle.bog).
    const { engine, state } = makePackGame({
      terrain: { uQ6: { terrain: 'shellholes' } },
      pieces: [
        { id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'uQ5', tags: { vca: 3, tca: 3 } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
      dice: [2, 2],
    });
    let s = act(engine, state, { type: 'vmove.start', vehicle: 't' }).state;
    s = passAll(engine, s);
    const step = act(engine, s, { type: 'move.step', to: 'uQ6' });
    expect(step.events.some((e) => e.type === 'sk3.vehicle.bog')).toBe(true);
    const ms = step.state.ext['sk1.move'] as { spent: Record<string, number> };
    // 1 MP start + 1 MP entering shellholes = 2 MP.
    expect(ms.spent['t']).toBe(2);
  });
});

describe('B16 Marsh', () => {
  it('requires all Infantry MF to enter, has 0 TEM, +1 LOS hindrance, and bars APh advance & vehicles', () => {
    const { engine, state } = makePackGame({
      terrain: { uQ6: { terrain: 'marsh' } },
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ8' },
      ],
    });
    expect(engine.query(state, 'hex.tem', { hex: 'uQ6' }, 99).value).toBe(0);
    expect(engine.query(state, 'hex.openGround', { hex: 'uQ6' }, true).value).toBe(false);
    expect(engine.query(state, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: false }, 0).value).toBe(4);

    // LOS through uQ6 (marsh) between uQ5 and uQ8 gets +1 hindrance (B16.2).
    const los = engine.query(state, 'los.trace', { from: 'uQ5', to: 'uQ8' }, { clear: true, hindrance: 0, parts: [] }).value;
    expect(los.clear).toBe(true);
    expect(los.hindrance).toBe(1);

    // Entering fresh in MPh spends all 4 MF.
    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uQ6' }).state;
    const ms = s.ext['sk1.move'] as { spent: Record<string, number> };
    expect(ms.spent['g']).toBe(4);
  });

  it('refuses Infantry entering marsh after already spending MF', () => {
    const { engine, state } = makePackGame({
      terrain: { uQ7: { terrain: 'marsh' } },
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    s = passAll(engine, act(engine, s, { type: 'move.step', to: 'uQ6' }).state);
    expect(check(engine, s, { type: 'move.step', to: 'uQ7' })).toMatch(/marsh/i);
  });

  it('forbids advancing into marsh in APh and forbids vehicles entering marsh', () => {
    const { engine: advEng, state: advState } = makePackGame({
      terrain: { uQ6: { terrain: 'marsh' } },
      startPhase: 'APh',
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    expect(check(advEng, advState, { type: 'advance', units: ['g'], to: 'uQ6' })).toMatch(/marsh/i);

    const { engine: vehEng, state: vehState } = makePackGame({
      terrain: { uQ6: { terrain: 'marsh' } },
      pieces: [
        { id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'uQ5', tags: { vca: 3, tca: 3 } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    let s = passAll(vehEng, act(vehEng, vehState, { type: 'vmove.start', vehicle: 't' }).state);
    expect(check(vehEng, s, { type: 'move.step', to: 'uQ6' })).toMatch(/cannot enter|marsh/i);
  });
});

describe('B17 Crags', () => {
  it('costs Infantry 2 MF, grants +1 TEM, +1 LOS hindrance, and bans vehicles', () => {
    const { engine, state } = makePackGame({
      terrain: { uQ6: { terrain: 'crag' } },
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ8' },
      ],
    });
    expect(engine.query(state, 'hex.tem', { hex: 'uQ6' }, 0).value).toBe(1);
    expect(engine.query(state, 'hex.openGround', { hex: 'uQ6' }, true).value).toBe(false);
    expect(engine.query(state, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: false }, 0).value).toBe(2);

    const los = engine.query(state, 'los.trace', { from: 'uQ5', to: 'uQ8' }, { clear: true, hindrance: 0, parts: [] }).value;
    expect(los.clear).toBe(true);
    expect(los.hindrance).toBe(1);

    const { engine: vehEng, state: vehState } = makePackGame({
      terrain: { uQ6: { terrain: 'crag' } },
      pieces: [
        { id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'uQ5', tags: { vca: 3, tca: 3 } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    let s = passAll(vehEng, act(vehEng, vehState, { type: 'vmove.start', vehicle: 't' }).state);
    expect(check(vehEng, s, { type: 'move.step', to: 'uQ6' })).toMatch(/cannot enter|crag/i);
  });
});

describe('B18 Graveyards', () => {
  it('grants +1 TEM, +1 LOS hindrance, 1 MF Infantry (B18.41), half-MP + Bog (+3 DRM) for tracked vehicles, and bars non-tracked off-road', () => {
    const { engine, state } = makePackGame({
      terrain: { uQ6: { terrain: 'graveyard' } },
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'uQ5', tags: { vca: 3, tca: 3 } },
        { id: 'ac', def: 'ge.psw2341', side: 'ge', hex: 'uQ5', tags: { vca: 3, tca: 3 } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ8' },
      ],
      dice: [2, 2],
    });
    expect(engine.query(state, 'hex.tem', { hex: 'uQ6' }, 0).value).toBe(1);
    expect(engine.query(state, 'hex.openGround', { hex: 'uQ6' }, true).value).toBe(false);
    expect(engine.query(state, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: false }, 0).value).toBe(1);

    const los = engine.query(state, 'los.trace', { from: 'uQ5', to: 'uQ8' }, { clear: true, hindrance: 0, parts: [] }).value;
    expect(los.clear).toBe(true);
    expect(los.hindrance).toBe(1);

    // Bog Check DRM for entering graveyard off-road includes +3 (B18.41) on top of base vehicle DRM.
    const openBog = engine.query(state, 'vehicle.bogDrm', { vehicle: 't', hex: 'uQ5', halfMp: false }, 0).value;
    const gyBog = engine.query(state, 'vehicle.bogDrm', { vehicle: 't', hex: 'uQ6', halfMp: false }, 0).value;
    expect(gyBog - openBog).toBe(3);

    // Tracked vehicle enters at half MP (14 / 2 = 7 MP) and rolls Bog Check.
    let s = passAll(engine, act(engine, state, { type: 'vmove.start', vehicle: 't' }).state);
    const step = act(engine, s, { type: 'move.step', to: 'uQ6' });
    expect(step.events.some((e) => e.type === 'sk3.vehicle.bog')).toBe(true);
    const ms = step.state.ext['sk1.move'] as { spent: Record<string, number> };
    expect(ms.spent['t']).toBe(8); // 1 start + 7 half-MP

    // Non-tracked armored car cannot enter graveyard off-road.
    let s2 = passAll(engine, act(engine, state, { type: 'vmove.start', vehicle: 'ac' }).state);
    expect(check(engine, s2, { type: 'move.step', to: 'uQ6' })).toMatch(/cannot enter|graveyard/i);
  });
});

describe('B11 Cliffs', () => {
  it('blocks Infantry movement, vehicles, advance, and rout across a cliff hexside (features & map.hexside)', () => {
    // 1. Infantry movement blocked via features: ['cliff:uQ6']
    const { engine: moveEng, state: moveState0 } = makePackGame({
      terrain: { uQ5: { terrain: 'open', features: ['cliff:uQ6'] } },
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    expect(moveEng.query(moveState0, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: false }, 0).value).toBe(Infinity);
    const sMove = act(moveEng, moveState0, { type: 'move.start', units: ['g'] }).state;
    expect(check(moveEng, sMove, { type: 'move.step', to: 'uQ6' })).toMatch(/cliff/i);

    // 2. Vehicle movement blocked via map.hexside
    const { engine: vehEng, state: vehState0 } = makePackGame({
      cliffHexsides: [['uQ5', 'uQ6']],
      pieces: [
        { id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'uQ5', tags: { vca: 3, tca: 3 } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    const sVeh = passAll(vehEng, act(vehEng, vehState0, { type: 'vmove.start', vehicle: 't' }).state);
    expect(check(vehEng, sVeh, { type: 'move.step', to: 'uQ6' })).toMatch(/cliff/i);

    // 3. Advance blocked across cliff
    const { engine: advEng, state: advState0 } = makePackGame({
      cliffHexsides: [['uQ5', 'uQ6']],
      startPhase: 'APh',
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ9' },
      ],
    });
    expect(check(advEng, advState0, { type: 'advance', units: ['g'], to: 'uQ6' })).toMatch(/cliff/i);

    // 4. Rout blocked across cliff
    const { engine: routEng, state: routState0 } = makePackGame({
      cliffHexsides: [['uQ5', 'uQ6']],
      terrain: { uQ6: { terrain: 'woods' } },
      startPhase: 'RtPh',
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5', tags: { broken: true, dm: true } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ4' },
      ],
    });
    expect(routEng.query(routState0, 'rout.stepIllegal', { unit: 'g', from: 'uQ5', to: 'uQ6' }, null).value).toMatch(/cliff/i);
  });
});

describe('B13.3 Woods-Road', () => {
  it('charges 1 MF along the road hexside and denies woods +1 TEM while applying -1 FFMO to fire along the road', () => {
    const { engine, state } = makePackGame({
      terrain: {
        uQ5: { terrain: 'open', features: ['road:paved'] },
        uQ6: { terrain: 'woods', features: ['woods-road', 'road:paved'] },
        uQ7: { terrain: 'open', features: ['road:paved'] },
      },
      roadHexsides: [
        ['uQ5', 'uQ6'],
        ['uQ6', 'uQ7'],
      ],
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uQ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uQ7' },
      ],
    });
    expect(engine.query(state, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: true }, 0).value).toBe(1);
    expect(engine.query(state, 'move.cost', { unit: 'g', from: 'uQ5', to: 'uQ6', viaRoad: false }, 0).value).toBe(2);

    // Move along road into woods-road: costs 1 MF, and DFF from uQ7 along road gets FFNAM (-1) + FFMO (-1) and no +1 woods TEM.
    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uQ6' }).state;
    const ms = s.ext['sk1.move'] as { spent: Record<string, number>; viaRoad: boolean };
    expect(ms.spent['g']).toBe(1);
    expect(ms.viaRoad).toBe(true);

    const dff = act(engine, s, { type: 'defFire', decl: { units: ['r'], sw: [], target: 'uQ6' } });
    const fireEv = dff.events.find((e) => e.type === 'sk1.fire.attack') as { payload?: { drm?: number } } | undefined;
    expect(fireEv?.payload?.drm).toBe(-2);
  });
});
