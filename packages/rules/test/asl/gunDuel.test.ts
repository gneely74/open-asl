import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type HexTerrainSpec } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T3 } from '../../src/sk3/status';
import {
  GUN_DUEL_EXT,
  gunDuelFirerDrm,
  gunDuelIllegal,
  gunDuelState,
  resolveGunDuel,
} from '../../src/asl/gunDuel';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const ev = (r: { events: { type: string; payload: unknown }[] }, type: string) =>
  r.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);

const far: PieceSpec[] = [
  { id: 'gfar', def: 'ge.467', side: 'ge', hex: 'uY10' },
  { id: 'rfar', def: 'ru.447', side: 'ru', hex: 'uA1' },
];

function setup(opts: {
  pieces?: PieceSpec[];
  terrain?: Record<string, HexTerrainSpec>;
  phase?: string;
  dice?: number[];
} = {}) {
  const scenario = {
    firstSide: 'ge',
    sides: [
      { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
      { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    ],
    forces: [],
  };
  const pieces: PieceSpec[] = [
    ...(opts.pieces ?? [
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0, [T3.ce]: true } },
      { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 3, ca: 3, [T3.ce]: true } },
    ]),
    ...far,
  ];
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {},
    scenario,
    modules: ASL,
    pieces,
    startPhase: opts.phase ?? 'MPh',
    dice: opts.dice ?? [],
  });
}

/** Start a German vehicle (`pz4`) in MPh, spend MP to enter hexes, and stop in `firstFire` window. */
function driveVehicleToFirstFire(engine: Engine, state: GameState, vehicleId: string, hexes: string[]): GameState {
  let s = act(engine, state, { type: 'vmove.start', vehicle: vehicleId }).state;
  for (let i = 0; i < hexes.length; i++) {
    if (engine.currentDecision(s)?.kind === 'firstFire') {
      s = act(engine, s, { type: 'defPass' }).state;
    }
    s = act(engine, s, { type: 'move.step', to: hexes[i]! }).state;
  }
  expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ru' });
  return s;
}

/** Start a German infantry unit (`g1`) in MPh and step into `to`, landing in `firstFire`. */
function stepInfantryToFirstFire(engine: Engine, state: GameState, units: string[], to: string, doubleTime = false): GameState {
  let s = act(engine, state, { type: 'move.start', units, ...(doubleTime ? { doubleTime: true } : {}) }).state;
  s = act(engine, s, { type: 'move.step', to }).state;
  expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ru' });
  return s;
}

describe('ASLRB C2.2401 / D3.3: Full ASL Gun Duels', () => {
  it('DEFENDER with lower Firer-Based DRM wins Gun Duel and fires first', () => {
    // pz4 (CE, moving BFF, 2 MP in LOS -> Case C2 = +6) vs t34 (CE, stationary, already in CA -> 0 DRM).
    const { engine, state } = setup();
    const s = driveVehicleToFirstFire(engine, state, 'pz4', ['uN8']);

    const legal = engine.legalActions(s, 'ru');
    expect(legal.some((a) => a.type === 'gunDuel.declare' && a['attacker'] === 'pz4' && a['defender'] === 't34')).toBe(true);

    const r = act(engine, s, { type: 'gunDuel.declare', attacker: 'pz4', defender: 't34', defenderCaChange: 0 });
    const resolved = ev(r, 'asl.gunDuel.resolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      attacker: 'pz4',
      defender: 't34',
      defenderDrm: 0,
      winner: 'defender',
      turn: 1,
      phase: 'MPh',
    });
    expect((resolved[0]!['attackerDrm'] as number)).toBeGreaterThan(0);

    const st = gunDuelState(engine.env(r.state));
    expect(st.last).toEqual(resolved[0]);
    expect(st.history).toHaveLength(1);
  });

  it('ATTACKER with lower Firer-Based DRM (stopped/in-CA after >3 MP vs DEFENDER turning CA in woods) wins Gun Duel', () => {
    // pz4 starts (1 MP) and enters uN8, uN7, uN6 (total 4 MP in LOS -> Case C = +4, CE = 0 -> attackerDrm = 4).
    // t34 is BU (+1) in woods turning 2 hexspines: ST/T CA change doubled in woods + BU >= 5 > 4 -> attacker wins!
    const terrain: Record<string, HexTerrainSpec> = {
      uN5: { terrain: 'woods' },
    };
    const { engine, state } = setup({
      terrain,
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0, [T3.ce]: true } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 0, ca: 0 } }, // BU, facing away
      ],
    });
    const s = driveVehicleToFirstFire(engine, state, 'pz4', ['uN8', 'uN7', 'uN6']);

    const r = act(engine, s, {
      type: 'gunDuel.declare',
      attacker: 'pz4',
      defender: 't34',
      defenderCaChange: 2,
    });
    const resolved = ev(r, 'asl.gunDuel.resolved')[0]!;
    expect(resolved['attackerDrm']).toBe(4);
    expect(resolved['defenderDrm'] as number).toBeGreaterThan(4);
    expect(resolved['winner']).toBe('attacker');
  });

  it('resolves tied Firer-Based DRMs as simultaneous', () => {
    // Moving Double Time (CX, +1) German squad vs BU Russian T-34 already in CA (+1) -> tied 1 vs 1 -> 'simultaneous'.
    const { engine, state } = setup({
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN9' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 3, ca: 3 } }, // BU (+1), in CA (0)
      ],
    });
    const s = stepInfantryToFirstFire(engine, state, ['g1'], 'uN8', true);

    const r = act(engine, s, {
      type: 'gunDuel.declare',
      attacker: 'g1',
      defender: 't34',
      defenderCaChange: 0,
    });
    const resolved = ev(r, 'asl.gunDuel.resolved')[0]!;
    expect(resolved).toMatchObject({
      attacker: 'g1',
      defender: 't34',
      attackerDrm: 1,
      defenderDrm: 1,
      winner: 'simultaneous',
    });
    expect(resolveGunDuel(3, 3)).toBe('simultaneous');
    expect(resolveGunDuel(2, 5)).toBe('attacker');
    expect(resolveGunDuel(5, 2)).toBe('defender');
  });

  it('computes BU +1, Case A CA change (with woods doubling), Gun/crew, and Infantry CX/pinned/leadership Firer-Based DRMs', () => {
    const terrain: Record<string, HexTerrainSpec> = {
      uP5: { terrain: 'woods' },
    };
    const { engine, state } = setup({
      phase: 'DFPh',
      terrain,
      pieces: [
        { id: 'pz4_ce', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0, [T3.ce]: true } },
        { id: 'pz4_bu', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0, ca: 0 } }, // BU in woods
        { id: 'crew', def: 'ge.228c', side: 'ge', hex: 'uM8' },
        { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'crew', tags: { ca: 0 } },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uL8', tags: { cx: true } },
        { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uL8' },
        { id: 'pinnedSq', def: 'ge.467', side: 'ge', hex: 'uK8', tags: { pinned: true } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 3, ca: 3, [T3.ce]: true } },
      ],
    });
    const env = engine.env(state);

    // CE turreted tank (Fast Turret 'T'): 0 spines = 0, 1 spine = +1, 2 spines = +2.
    expect(gunDuelFirerDrm(env, 'pz4_ce', { caChange: 0, isMovingBff: false })).toBe(0);
    expect(gunDuelFirerDrm(env, 'pz4_ce', { caChange: 1, isMovingBff: false })).toBe(1);
    expect(gunDuelFirerDrm(env, 'pz4_ce', { caChange: 2, isMovingBff: false })).toBe(2);

    // BU turreted tank in woods: +1 BU, plus 1 spine doubled in woods (+2) = +3.
    expect(gunDuelFirerDrm(env, 'pz4_bu', { caChange: 0, isMovingBff: false })).toBe(1);
    expect(gunDuelFirerDrm(env, 'pz4_bu', { caChange: 1, isMovingBff: false })).toBe(3);

    // Case C BFF on CE turreted tank (outside active move -> base Case C = +4).
    expect(gunDuelFirerDrm(env, 'pz4_ce', { isMovingBff: true })).toBe(4);

    // NT Gun manned by crew: 0 spines = 0, 1 spine = +3 (Case A NT).
    expect(gunDuelFirerDrm(env, 'gun', { caChange: 0 })).toBe(0);
    expect(gunDuelFirerDrm(env, 'gun', { caChange: 1 })).toBe(3);

    // Infantry: CX (+1) + 9-1 leader (-1) = 0; Pinned = +2.
    expect(gunDuelFirerDrm(env, 'sq')).toBe(1);
    expect(gunDuelFirerDrm(env, 'sq', { leaderId: 'ldr' })).toBe(0);
    expect(gunDuelFirerDrm(env, 'pinnedSq')).toBe(2);
  });

  it('refuses Gun Duel when out of LOS, outside MPh/firstFire, or when defender is broken/stunned/shocked/malf', () => {
    // Stone building in uN6 blocks LOS between uN5 (t34) and uN8 (pz4); r2 in uP7 keeps firstFire open.
    const terrain: Record<string, HexTerrainSpec> = {
      uN6: { terrain: 'building-stone', buildingId: 'u-B1', obstacleHeight: 2 },
    };
    const { engine, state } = setup({
      terrain,
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN9', tags: { vca: 0, ca: 0, [T3.ce]: true } },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uN5', tags: { vca: 3, ca: 3, [T3.ce]: true } },
        { id: 't34_shock', def: 'ru.T34M43', side: 'ru', hex: 'uP6', tags: { vca: 3, ca: 3, [T3.shock]: 'shock' } },
        { id: 't34_stun', def: 'ru.T34M43', side: 'ru', hex: 'uQ6', tags: { vca: 3, ca: 3, [T3.stun]: 'fresh' } },
        { id: 't34_malf', def: 'ru.T34M43', side: 'ru', hex: 'uR6', tags: { vca: 3, ca: 3, malf: true } },
        { id: 'r_brk', def: 'ru.447', side: 'ru', hex: 'uP7', tags: { broken: true } },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uQ7' },
      ],
    });

    // Outside firstFire (still at MPh phase decision before any unit moves).
    expect(gunDuelIllegal(engine.env(state), 'pz4', 't34')).toMatch(/Defensive First Fire/i);

    // Outside MPh (PFPh).
    const { engine: pfEng, state: pfState } = setup({ phase: 'PFPh' });
    expect(gunDuelIllegal(pfEng.env(pfState), 'pz4', 't34')).toMatch(/MPh/i);

    // Inside firstFire window:
    const s = driveVehicleToFirstFire(engine, state, 'pz4', ['uN8']);
    const env = engine.env(s);

    expect(gunDuelIllegal(env, 'pz4', 't34')).toMatch(/LOS/i);
    expect(gunDuelIllegal(env, 'pz4', 't34_shock')).toMatch(/Shocked/i);
    expect(gunDuelIllegal(env, 'pz4', 't34_stun')).toMatch(/Stunned/i);
    expect(gunDuelIllegal(env, 'pz4', 't34_malf')).toMatch(/malfunctioned/i);
    expect(gunDuelIllegal(env, 'pz4', 'r_brk')).toMatch(/Good Order/i);
    expect(gunDuelIllegal(env, 'pz4', 'r2')).toBeNull();
  });

  it('resets Gun Duel state at the end of MPh', () => {
    const { engine, state } = setup();
    let s = driveVehicleToFirstFire(engine, state, 'pz4', ['uN8']);
    s = act(engine, s, { type: 'gunDuel.declare', attacker: 'pz4', defender: 't34' }).state;
    expect(s.ext[GUN_DUEL_EXT]).toBeDefined();

    // Pass firstFire, stop vehicle, pass firstFire, end vehicle move, end MPh -> DFPh.
    s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'vmove.stop' }).state;
    if (engine.currentDecision(s)?.kind === 'firstFire') {
      s = act(engine, s, { type: 'defPass' }).state;
    }
    s = act(engine, s, { type: 'vmove.end' }).state;
    if (engine.currentDecision(s)?.kind === 'firstFire') {
      s = act(engine, s, { type: 'defPass' }).state;
    }
    const ended = act(engine, s, { type: 'endPhase' });
    expect(ended.state.phase).toBe('DFPh');
    expect(ev(ended, 'asl.gunDuel.reset')).toHaveLength(1);
    expect(ended.state.ext[GUN_DUEL_EXT]).toBeUndefined();
    expect(gunDuelState(engine.env(ended.state)).history).toEqual([]);
  });
});
