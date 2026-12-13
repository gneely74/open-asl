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
import { ASL_EXTRA_TERRAIN } from '../../src/asl/terrainPack';
import {
  CLIMBING_TAG,
  ROADS_CLIFFS_EXT,
  aslRoadsAndCliffsModule,
  cliffClimbIllegal,
  climbingFireDrm,
  isClimbing,
  isElevatedRoad,
  isRunway,
  isSunkenRoad,
  railroadEntryCost,
  railroadKindAt,
  roadTerrainTem,
  type CliffClimbedEvent,
  type RoadsCliffsState,
} from '../../src/asl/roadsAndCliffs';
import { sk1CoreModules } from '../../src/sk1';
import { buildAttack } from '../../src/sk1/fire';
import { sk2CoreModules } from '../../src/sk2';
import { heightOf } from '../../src/sk2/elevation';
import { sk3CoreModules } from '../../src/sk3';
import { T } from '../../src/sk1/status';
import { COUNTERS, TABLES, act, harness, scenario, type PieceSpec } from '../fixtures';

const FULL_TERRAIN = { ...SK4_TERRAIN, ...ASL_EXTRA_TERRAIN };
const ASL_MODULES: RuleModule[] = [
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

function makeGame(opts: {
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
    buildRuleset('test-roads-and-cliffs', [...ASL_MODULES, harness(opts.pieces, opts.startPhase ?? 'MPh')]),
    statics,
    opts.dice ? { forcedDice: opts.dice } : {},
  );
  const { state } = engine.createGame({
    scenarioId: 'test-roads-and-cliffs',
    sides: sc.sides.map((x) => x.side),
    attacker: sc.firstSide,
    seed: 'roads-and-cliffs',
  });
  return { engine, state, statics };
}

const makeEnv = (engine: Engine, state: GameState, _statics: Statics) => engine.env(state);

const validate = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as Action);
};

describe('B4 Sunken Roads & B5 Elevated Roads', () => {
  it('computes Sunken Road (-1 level, +1 Depression TEM vs 0 along road) and Elevated Road (+1 level, +1 TEM)', () => {
    const { engine, state, statics } = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' }],
      terrain: {
        uC3: { terrain: 'open', elevation: 0 },
        uD3: { terrain: 'open', elevation: 0, features: ['road', 'sunken-road'] },
        uE3: { terrain: 'open', elevation: 0, features: ['road', 'elevated-road'] },
      },
    });
    const env = makeEnv(engine, state, statics);

    expect(isSunkenRoad(env, 'uD3')).toBe(true);
    expect(isSunkenRoad(env, 'uC3')).toBe(false);
    expect(isElevatedRoad(env, 'uE3')).toBe(true);
    expect(isElevatedRoad(env, 'uD3')).toBe(false);

    // Elevation offsets: Sunken Road = -1, Elevated Road = +1
    expect(heightOf(env, 'uC3')).toBe(0);
    expect(heightOf(env, 'uD3')).toBe(-1);
    expect(heightOf(env, 'uE3')).toBe(1);

    // TEM rules
    expect(roadTerrainTem(env, 'uD3', true)).toBe(1);
    expect(roadTerrainTem(env, 'uD3', false)).toBe(0);
    expect(roadTerrainTem(env, 'uE3')).toBe(1);
    expect(roadTerrainTem(env, 'uC3')).toBe(0);

    // B4.41: Infantry entering Sunken Road across a non-road hexside pays 2 MF
    const nonRoadCost = env.query('move.cost', { unit: 'g1', from: 'uC3', to: 'uD3', viaRoad: false }, 1);
    expect(nonRoadCost).toBe(2);
  });
});

describe('B7 Runways', () => {
  it('treats Runway hexes as 0 TEM Open Ground at base elevation', () => {
    const { engine, state, statics } = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' }],
      terrain: {
        uD3: { terrain: 'runway', elevation: 0 },
        uE3: { terrain: 'open', elevation: 1, features: ['runway'] },
      },
    });
    const env = makeEnv(engine, state, statics);

    expect(isRunway(env, 'uD3')).toBe(true);
    expect(isRunway(env, 'uE3')).toBe(true);
    expect(isRunway(env, 'uC3')).toBe(false);
    expect(roadTerrainTem(env, 'uD3')).toBe(0);
    expect(roadTerrainTem(env, 'uE3')).toBe(0);
    expect(env.query('hex.openGround', { hex: 'uD3' }, false)).toBe(true);
    expect(heightOf(env, 'uD3')).toBe(0);
    expect(heightOf(env, 'uE3')).toBe(1);
  });
});

describe('B32 Railroads (GLRR, EmRR, SuRR, ElRR)', () => {
  it('computes railroad kinds, elevations, TEM, MF/MP entry costs, and vehicle bog checks', () => {
    const { engine, state, statics } = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uB3' }],
      terrain: {
        uC3: { terrain: 'glrr', elevation: 0 },
        uD3: { terrain: 'emrr', elevation: 0 },
        uE3: { terrain: 'surr', elevation: 0 },
        uF3: { terrain: 'elrr', elevation: 0 },
        uF4: { terrain: 'brush', elevation: 0, features: ['rr:elrr'] },
      },
    });
    const env = makeEnv(engine, state, statics);

    expect(railroadKindAt(env, 'uB3')).toBeNull();
    expect(railroadKindAt(env, 'uC3')).toBe('glrr');
    expect(railroadKindAt(env, 'uD3')).toBe('emrr');
    expect(railroadKindAt(env, 'uE3')).toBe('surr');
    expect(railroadKindAt(env, 'uF3')).toBe('elrr');
    expect(railroadKindAt(env, 'uF4')).toBe('elrr');

    // Elevations (B32.1)
    expect(heightOf(env, 'uC3')).toBe(0);
    expect(heightOf(env, 'uD3')).toBe(0.5);
    expect(heightOf(env, 'uE3')).toBe(-1);
    expect(heightOf(env, 'uF3')).toBe(1);

    // TEM
    expect(roadTerrainTem(env, 'uC3')).toBe(0);
    expect(roadTerrainTem(env, 'uD3')).toBe(1);
    expect(roadTerrainTem(env, 'uE3', true)).toBe(1);
    expect(roadTerrainTem(env, 'uE3', false)).toBe(0);
    expect(roadTerrainTem(env, 'uF3')).toBe(1);

    // Infantry entry costs (along track vs non-RR hexside)
    expect(railroadEntryCost(env, 'uC3', false, true)).toEqual({ kind: 'glrr', cost: 1, bogCheck: false, impassable: false });
    expect(railroadEntryCost(env, 'uC3', false, false)).toEqual({ kind: 'glrr', cost: 1, bogCheck: false, impassable: false });
    expect(railroadEntryCost(env, 'uD3', false, true).cost).toBe(1);
    expect(railroadEntryCost(env, 'uD3', false, false).cost).toBe(2);
    expect(railroadEntryCost(env, 'uE3', false, false).cost).toBe(2);
    expect(railroadEntryCost(env, 'uF3', false, false).cost).toBe(2);
    // B32.32 EX: brush + ElRR across non-RR hexside = 4 MF for Infantry, 7 MP + Bog Check for Vehicle
    expect(railroadEntryCost(env, 'uF4', false, false)).toEqual({ kind: 'elrr', cost: 4, bogCheck: false, impassable: false });
    expect(railroadEntryCost(env, 'uF4', true, false)).toEqual({ kind: 'elrr', cost: 7, bogCheck: true, impassable: false });

    // Vehicle entry costs & bog check (B32.3, B32.33)
    expect(railroadEntryCost(env, 'uC3', true, true)).toEqual({ kind: 'glrr', cost: 2, bogCheck: false, impassable: false });
    expect(railroadEntryCost(env, 'uD3', true, false)).toEqual({ kind: 'emrr', cost: 3, bogCheck: true, impassable: false });
    expect(railroadEntryCost(env, 'uF3', true, false)).toEqual({ kind: 'elrr', cost: 6, bogCheck: true, impassable: false });
    expect(railroadEntryCost(env, 'uE3', true, false)).toEqual({ kind: 'surr', cost: Infinity, bogCheck: false, impassable: true });
    expect(railroadEntryCost(env, 'uE3', true, true)).toEqual({ kind: 'surr', cost: 2, bogCheck: false, impassable: false });
  });
});

describe('B11.4 Cliff Climbing', () => {
  it('succeeds on Falling DR ≤ 9: sets climbing tag, emits asl.cliff.climbed, and completes climb on follow-up', () => {
    const { engine, state } = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' }],
      terrain: {
        uC3: { terrain: 'open', elevation: 0 },
        uD3: { terrain: 'open', elevation: 1 },
      },
      cliffHexsides: [['uC3', 'uD3']],
      dice: [2, 3, 3, 4], // DR 5 (climb onto cliff), then DR 7 (complete climb)
    });

    const res1 = act(engine, state, { type: 'cliff.climb', unit: 'g1', to: 'uD3' });
    const ev1 = res1.events.find((e) => e.type === 'asl.cliff.climbed')?.payload as CliffClimbedEvent | undefined;
    expect(ev1).toBeDefined();
    expect(ev1).toMatchObject({ unit: 'g1', from: 'uC3', to: 'uD3', dr: 5, outcome: 'climbing' });
    expect(isClimbing(res1.state.pieces['g1'])).toBe(true);
    expect(res1.state.pieces['g1']!.tags[CLIMBING_TAG]).toBe(true);
    expect(res1.state.pieces['g1']!.tags[T.moved]).toBe(true);
    expect((res1.state.ext[ROADS_CLIFFS_EXT] as RoadsCliffsState | undefined)?.climbing['g1']).toBeDefined();

    // Simulate next MPh (clear moved tag) and complete the climb off the Climb counter into uD3
    const nextMph: GameState = {
      ...res1.state,
      pieces: {
        ...res1.state.pieces,
        g1: { ...res1.state.pieces['g1']!, tags: { ...res1.state.pieces['g1']!.tags, [T.moved]: false } },
      },
    };
    const res2 = act(engine, nextMph, { type: 'cliff.climb', unit: 'g1', to: 'uD3' });
    const ev2 = res2.events.find((e) => e.type === 'asl.cliff.climbed')?.payload as CliffClimbedEvent | undefined;
    expect(ev2).toMatchObject({ unit: 'g1', from: 'uC3', to: 'uD3', dr: 7, outcome: 'climbed' });
    expect(isClimbing(res2.state.pieces['g1'])).toBe(false);
    expect(res2.state.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'uD3' });
    expect(res2.state.pieces['g1']!.tags[T.cx]).toBe(true);
    expect(res2.state.ext[ROADS_CLIFFS_EXT]).toBeUndefined();
  });

  it('stalls on Falling DR 10–11 and eliminates unit on Falling DR 12 (B11.41)', () => {
    // Stall on DR 10
    const gStall = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' }],
      terrain: {
        uC3: { terrain: 'open', elevation: 0 },
        uD3: { terrain: 'open', elevation: 1 },
      },
      cliffHexsides: [['uC3', 'uD3']],
      dice: [5, 5], // DR 10
    });
    const stallRes = act(gStall.engine, gStall.state, { type: 'cliff.climb', unit: 'g1', to: 'uD3' });
    const stallEv = stallRes.events.find((e) => e.type === 'asl.cliff.climbed')?.payload as CliffClimbedEvent | undefined;
    expect(stallEv).toMatchObject({ unit: 'g1', dr: 10, outcome: 'stalled' });
    expect(isClimbing(stallRes.state.pieces['g1'])).toBe(true);
    expect(stallRes.state.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'uC3' });

    // Fall & elimination on DR 12
    const gFall = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' }],
      terrain: {
        uC3: { terrain: 'open', elevation: 0 },
        uD3: { terrain: 'open', elevation: 1 },
      },
      cliffHexsides: [['uC3', 'uD3']],
      dice: [6, 6], // DR 12
    });
    const fallRes = act(gFall.engine, gFall.state, { type: 'cliff.climb', unit: 'g1', to: 'uD3' });
    const fallEv = fallRes.events.find((e) => e.type === 'asl.cliff.climbed')?.payload as CliffClimbedEvent | undefined;
    expect(fallEv).toMatchObject({ unit: 'g1', dr: 12, outcome: 'fell', eliminated: true });
    expect(fallRes.state.pieces['g1']!.loc.kind).toBe('eliminated');
  });

  it('refuses illegal cliff climb attempts (no cliff, non-adjacent, CX, broken, wrong phase, already moved)', () => {
    const { engine, state, statics } = makeGame({
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' },
        { id: 'gCx', def: 'ge.467', side: 'ge', hex: 'uC3', tags: { [T.cx]: true } },
        { id: 'gBrk', def: 'ge.467', side: 'ge', hex: 'uC3', tags: { [T.broken]: true } },
        { id: 'gMoved', def: 'ge.467', side: 'ge', hex: 'uC3', tags: { [T.moved]: true } },
      ],
      terrain: {
        uC3: { terrain: 'open', elevation: 0 },
        uD3: { terrain: 'open', elevation: 1 },
        uC4: { terrain: 'open', elevation: 0 },
        uE3: { terrain: 'open', elevation: 1 },
      },
      cliffHexsides: [['uC3', 'uD3']],
    });
    // Note: CX is cleared at start of MPh (A4.51), so apply CX during MPh (e.g. after Double Time)
    const stateWithCx: GameState = {
      ...state,
      pieces: {
        ...state.pieces,
        gCx: { ...state.pieces['gCx']!, tags: { ...state.pieces['gCx']!.tags, [T.cx]: true } },
      },
    };
    const env = makeEnv(engine, stateWithCx, statics);

    // Legal target
    expect(cliffClimbIllegal(env, 'g1', 'uD3', 'ge')).toBeNull();
    // No cliff between uC3 and uC4
    expect(cliffClimbIllegal(env, 'g1', 'uC4', 'ge')).toMatch(/No cliff/i);
    expect(validate(engine, state, { type: 'cliff.climb', unit: 'g1', to: 'uC4' })).toMatch(/No cliff/i);
    // Non-adjacent
    expect(cliffClimbIllegal(env, 'g1', 'uE3', 'ge')).toMatch(/not adjacent/i);
    // CX unit cannot start climbing
    expect(cliffClimbIllegal(env, 'gCx', 'uD3', 'ge')).toMatch(/CX/i);
    // Broken unit cannot climb
    expect(cliffClimbIllegal(env, 'gBrk', 'uD3', 'ge')).toMatch(/Good Order/i);
    // Already moved unit cannot climb (requires all MF)
    expect(cliffClimbIllegal(env, 'gMoved', 'uD3', 'ge')).toMatch(/already moved/i);

    // Wrong phase (PFPh)
    const pfphGame = makeGame({
      pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' }],
      cliffHexsides: [['uC3', 'uD3']],
      startPhase: 'PFPh',
    });
    const pfphEnv = makeEnv(pfphGame.engine, pfphGame.state, pfphGame.statics);
    expect(cliffClimbIllegal(pfphEnv, 'g1', 'uD3', 'ge')).toMatch(/MPh/i);
  });

  it('applies -2 Hazardous Movement DRM to fire against Climbing units (B11.42)', () => {
    const { engine, state, statics } = makeGame({
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uC3' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uC4' },
      ],
      terrain: {
        uC3: { terrain: 'open', elevation: 0 },
        uD3: { terrain: 'open', elevation: 1 },
        uC4: { terrain: 'open', elevation: 0 },
      },
      cliffHexsides: [['uC3', 'uD3']],
      dice: [2, 3], // DR 5 → climbing
    });

    const envBefore = makeEnv(engine, state, statics);
    expect(climbingFireDrm(envBefore, 'g1')).toBe(0);

    const climbed = act(engine, state, { type: 'cliff.climb', unit: 'g1', to: 'uD3' }).state;
    const envAfter = makeEnv(engine, climbed, statics);
    expect(climbingFireDrm(envAfter, 'g1')).toBe(-2);

    // Verify wired fire.unitDrm contribution
    const attack = buildAttack(envAfter, { units: ['r1'], sw: [], target: 'uC3' }, 'first', 'ru');
    const unitDrm = envAfter.query('fire.unitDrm', { attack, unit: 'g1' }, 0);
    expect(unitDrm).toBe(-2);
  });
});
