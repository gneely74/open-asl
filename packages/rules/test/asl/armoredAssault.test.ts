import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type HexTerrainSpec } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import type { FireAttackCtx } from '../../src/sk1/fire';
import { T } from '../../src/sk1/status';
import { T3 } from '../../src/sk3/status';
import { WRECK_BURNING_TAG } from '../../src/asl/mgVehicles';
import {
  ARMORED_ASSAULT_EXT,
  afvTemAvailable,
  armoredAssaultIllegal,
  armoredAssaultState,
  inArmoredAssault,
} from '../../src/asl/armoredAssault';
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
  dice?: number[];
  pieces?: PieceSpec[];
  terrain?: Record<string, HexTerrainSpec>;
  phase?: string;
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
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN8', tags: { vca: 0, ca: 0 } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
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

function makeAttack(overrides: Partial<FireAttackCtx> = {}): FireAttackCtx {
  return {
    mode: 'prep',
    side: 'ru',
    target: 'uN8',
    parts: [{ piece: 'r1', firer: 'r1', kind: 'inherent', hex: 'uN5', range: 4, dist: 3 }],
    targets: ['g1'],
    hindrance: 0,
    ...overrides,
  };
}

function advancePhase(engine: Engine, s0: GameState): GameState {
  let s = s0;
  const startPhase = s.phase;
  for (let i = 0; i < 100 && s.phase === startPhase; i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const a =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end' || x.type === 'vmove.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'wa.done') ??
      legal[0]!;
    s = act(engine, s, a).state;
  }
  return s;
}

describe('ASLRB D9.3 & D9.31: Armored Assault and +1 AFV/Wreck TEM', () => {
  it('grants +1 AFV TEM in Open Ground with a live AFV (D9.3)', () => {
    const { engine, state } = setup({ phase: 'PFPh' });
    const env = engine.env(state);

    expect(afvTemAvailable(env, 'uN8', ['g1'])).toBe(1);

    const attack = makeAttack();
    const unitDrm = env.explain('fire.unitDrm', { attack, unit: 'g1' }, 0);
    expect(unitDrm.value).toBe(1);
    expect(
      unitDrm.trace.some((t) => t.id === 'sk3.drm.afv-cover' && Number(t.after) - Number(t.before) === 1),
    ).toBe(true);
    // Hex-level fire.drm stays 0 so AFV cover is per-unit and does not double-count or leak hidden units.
    const drm = env.explain('fire.drm', { attack }, 0);
    expect(drm.value).toBe(0);
  });

  it('grants +1 Wreck TEM with a non-burning wreck and NO TEM from a burning wreck (D9.3)', () => {
    const { engine: eng1, state: s1 } = setup({
      phase: 'PFPh',
      pieces: [
        { id: 'w1', def: 'ge.pzivf2', side: 'ge', hex: 'uN8', tags: { vca: 0, [T3.wreck]: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    const env1 = eng1.env(s1);
    expect(afvTemAvailable(env1, 'uN8', ['g1'])).toBe(1);
    expect(env1.query('fire.unitDrm', { attack: makeAttack(), unit: 'g1' }, 0)).toBe(1);

    const { engine: eng2, state: s2 } = setup({
      phase: 'PFPh',
      pieces: [
        {
          id: 'w2',
          def: 'ge.pzivf2',
          side: 'ge',
          hex: 'uN8',
          tags: { vca: 0, [T3.wreck]: true, [WRECK_BURNING_TAG]: true },
        },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    const env2 = eng2.env(s2);
    expect(afvTemAvailable(env2, 'uN8', ['g1'])).toBe(0);
    expect(env2.query('fire.drm', { attack: makeAttack() }, 0)).toBe(0);
  });

  it('does not stack +1 AFV TEM with +3 Stone Building TEM and denies Indirect/AirBurst/UpperLevel', () => {
    const { engine, state } = setup({
      phase: 'PFPh',
      terrain: { uN8: { terrain: 'building-stone' } },
    });
    const env = engine.env(state);

    expect(afvTemAvailable(env, 'uN8', ['g1'])).toBe(0);
    const drm = env.explain('fire.drm', { attack: makeAttack() }, 0);
    expect(drm.value).toBe(3);
    expect(drm.trace.some((t) => t.id === 'asl.armoredAssault.afvTem')).toBe(false);

    // Open Ground checks for indirect / airBurst / fromUpperLevel exclusions
    const { engine: openEng, state: openState } = setup({ phase: 'PFPh' });
    const openEnv = openEng.env(openState);
    expect(afvTemAvailable(openEnv, 'uN8', ['g1'], { isIndirect: true })).toBe(0);
    expect(afvTemAvailable(openEnv, 'uN8', ['g1'], { isAirBurst: true })).toBe(0);
    expect(afvTemAvailable(openEnv, 'uN8', ['g1'], { fromUpperLevel: true })).toBe(0);
    expect(
      openEnv.query(
        'fire.drm',
        {
          attack: makeAttack({
            ordnance: { targetType: 'ATT', ch: false, column: 12, indirect: true },
          }),
        },
        0,
      ),
    ).toBe(0);
  });

  it('manages Armored Assault start/end lifecycle and clears automatically at MPh end (D9.31)', () => {
    const { engine, state } = setup({ phase: 'MPh' });
    expect(armoredAssaultState(engine.env(state))).toEqual({ active: null });
    expect(inArmoredAssault(engine.env(state), 'g1')).toBe(false);

    const legal = engine.legalActions(state, 'ge');
    expect(
      legal.some((a) => a.type === 'armoredAssault.start' && a['vehicle'] === 'pz4'),
    ).toBe(true);

    const rStart = act(engine, state, {
      type: 'armoredAssault.start',
      vehicle: 'pz4',
      units: ['g1'],
    });
    expect(ev(rStart, 'asl.armoredAssault.started')).toEqual([
      { vehicle: 'pz4', units: ['g1'], side: 'ge' },
    ]);
    expect(rStart.state.ext[ARMORED_ASSAULT_EXT]).toEqual({
      active: { vehicle: 'pz4', units: ['g1'], side: 'ge' },
    });
    expect(inArmoredAssault(engine.env(rStart.state), 'g1')).toBe(true);

    // Explicit end
    const rEnd = act(engine, rStart.state, { type: 'armoredAssault.end' });
    expect(ev(rEnd, 'asl.armoredAssault.ended')).toEqual([{ reason: 'declared ended' }]);
    expect(armoredAssaultState(engine.env(rEnd.state))).toEqual({ active: null });
    expect(inArmoredAssault(engine.env(rEnd.state), 'g1')).toBe(false);

    // Start again and verify automatic cleanup when MPh ends
    const rStart2 = act(engine, rEnd.state, {
      type: 'armoredAssault.start',
      vehicle: 'pz4',
      units: ['g1'],
    });
    expect(inArmoredAssault(engine.env(rStart2.state), 'g1')).toBe(true);
    const afterMph = advancePhase(engine, rStart2.state);
    expect(afterMph.phase).toBe('DFPh');
    expect(armoredAssaultState(engine.env(afterMph))).toEqual({ active: null });
    expect(inArmoredAssault(engine.env(afterMph), 'g1')).toBe(false);
  });

  it('suppresses FFMO during Defensive First Fire when Infantry move in Armored Assault (D9.31)', () => {
    // Baseline: g1 moves into Open Ground uN7 WITHOUT Armored Assault -> -1 FFNAM and -1 FFMO = -2 DRM.
    const { engine: baseEng, state: baseS0 } = setup({ phase: 'MPh' });
    let bs = act(baseEng, baseS0, { type: 'move.start', units: ['g1'] }).state;
    bs = act(baseEng, bs, { type: 'move.step', to: 'uN7' }).state;
    expect(baseEng.currentDecision(bs)).toMatchObject({ kind: 'firstFire', owner: 'ru' });

    const dffAttack: FireAttackCtx = {
      mode: 'first',
      side: 'ru',
      target: 'uN7',
      parts: [{ piece: 'r1', firer: 'r1', kind: 'inherent', hex: 'uN5', range: 4, dist: 2 }],
      targets: ['g1'],
      moving: { assault: false, viaRoadIntoWoodsRoad: false },
      hindrance: 0,
    };
    const baseDrm = baseEng.env(bs).explain('fire.drm', { attack: dffAttack }, 0);
    expect(baseDrm.value).toBe(-2);
    expect(baseDrm.trace.some((t) => t.id === 'sk1.drm.ffmo' && !t.suppressedBy)).toBe(true);

    // Armored Assault: declare Armored Assault first, then move g1 into uN7 -> FFMO is suppressed!
    const { engine, state: s0 } = setup({ phase: 'MPh' });
    let s = act(engine, s0, {
      type: 'armoredAssault.start',
      vehicle: 'pz4',
      units: ['g1'],
    }).state;
    s = act(engine, s, { type: 'move.start', units: ['g1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uN7' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ru' });

    const aaDrm = engine.env(s).explain('fire.drm', { attack: dffAttack }, 0);
    // Only -1 FFNAM applies; -1 FFMO is suppressed by asl.armoredAssault.noFfmo.
    expect(aaDrm.value).toBe(-1);
    const ffmoStep = aaDrm.trace.find((t) => t.id === 'sk1.drm.ffmo');
    expect(ffmoStep?.suppressedBy).toBe('asl.armoredAssault.noFfmo');
  });

  it('refuses illegal Armored Assault declarations (different hex, broken infantry, immobilized/wreck vehicle)', () => {
    // Different hex
    const { engine: e1, state: s1 } = setup({
      phase: 'MPh',
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN8', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN9' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    expect(armoredAssaultIllegal(e1.env(s1), 'pz4', ['g1'], 'ge')).toMatch(/same hex/i);

    // Broken infantry
    const { engine: e2, state: s2 } = setup({
      phase: 'MPh',
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN8', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [T.broken]: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    expect(armoredAssaultIllegal(e2.env(s2), 'pz4', ['g1'], 'ge')).toMatch(/broken/i);

    // Immobilized vehicle
    const { engine: e3, state: s3 } = setup({
      phase: 'MPh',
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN8', tags: { vca: 0, ca: 0, [T3.immob]: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    expect(armoredAssaultIllegal(e3.env(s3), 'pz4', ['g1'], 'ge')).toMatch(/mobile/i);

    // Wreck vehicle
    const { engine: e4, state: s4 } = setup({
      phase: 'MPh',
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uN8', tags: { vca: 0, [T3.wreck]: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    expect(armoredAssaultIllegal(e4.env(s4), 'pz4', ['g1'], 'ge')).toMatch(/wreck/i);

    // Wrong phase (PFPh)
    const { engine: e5, state: s5 } = setup({ phase: 'PFPh' });
    expect(armoredAssaultIllegal(e5.env(s5), 'pz4', ['g1'], 'ge')).toMatch(/MPh/i);

    // Stack currently moving
    const { engine: e6, state: s6 } = setup({ phase: 'MPh' });
    const moving = act(e6, s6, { type: 'move.start', units: ['g1'] }).state;
    expect(armoredAssaultIllegal(e6.env(moving), 'pz4', ['g1'], 'ge')).toMatch(/already moving/i);
  });
});
