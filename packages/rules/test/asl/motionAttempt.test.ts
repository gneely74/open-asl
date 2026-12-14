import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type HexTerrainSpec } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T3 } from '../../src/sk3/status';
import {
  MOTION_ATTEMPT_EXT,
  motionAttemptIllegal,
  motionAttemptNeeded,
  motionAttemptState,
} from '../../src/asl/motionAttempt';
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
  t34Tags?: Record<string, unknown>;
  t34Hex?: string;
  moverHex?: string;
  terrain?: Record<string, HexTerrainSpec>;
  phase?: string;
  extraPieces?: PieceSpec[];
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
    { id: 't34', def: 'ru.T34M43', side: 'ru', hex: opts.t34Hex ?? 'uN5', tags: { vca: 0, ca: 0, ...opts.t34Tags } },
    { id: 'g1', def: 'ge.467', side: 'ge', hex: opts.moverHex ?? 'uN9' },
    ...(opts.extraPieces ?? []),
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

function stepMoverToFirstFire(engine: Engine, state: GameState, to = 'uN8'): GameState {
  let s = act(engine, state, { type: 'move.start', units: ['g1'] }).state;
  s = act(engine, s, { type: 'move.step', to }).state;
  expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ru' });
  return s;
}

function advanceTo(engine: Engine, s0: GameState, phase: string, attacker: string, turn: number): GameState {
  let s = s0;
  for (
    let i = 0;
    i < 800 && !(s.turn === turn && s.phase === phase && s.attacker === attacker && engine.currentDecision(s)?.kind === 'phase');
    i++
  ) {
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
  expect(s).toMatchObject({ turn, phase, attacker });
  return s;
}

describe('ASLRB D2.401: DEFENDER Motion Attempts during enemy MPh', () => {
  it('succeeds when 1d6 dr <= 1 + mpInLos, setting Motion tag and performing a free VCA/TCA change', () => {
    // g1 spends 1 MF entering uN8 in LOS -> needed = 1 + 1 = 2; die roll 2 passes.
    const { engine, state } = setup({ dice: [2] });
    const s = stepMoverToFirstFire(engine, state, 'uN8');

    const legal = engine.legalActions(s, 'ru');
    expect(legal.some((a) => a.type === 'vmove.motionAttempt' && a['vehicle'] === 't34')).toBe(true);
    expect(motionAttemptNeeded(engine.env(s), 't34')).toBe(2);

    const r = act(engine, s, { type: 'vmove.motionAttempt', vehicle: 't34', vca: 3 });
    expect(ev(r, 'asl.motionAttempt.tried')).toEqual([{ vehicle: 't34' }]);
    expect(ev(r, 'asl.motionAttempt.result')).toEqual([
      { vehicle: 't34', dr: 2, needed: 2, passed: true, vca: 3 },
    ]);

    const t34 = r.state.pieces['t34']!;
    expect(t34.tags[T3.motion]).toBe(true);
    expect(t34.tags[T3.movingTarget]).toBe(true);
    expect(t34.tags[T3.vca]).toBe(3);
    expect(t34.tags['ca']).toBe(3);
    expect(motionAttemptState(engine.env(r.state)).tried).toContain('t34');
  });

  it('fails when 1d6 dr > needed: does not set Motion or change VCA, and forbids retrying in the same MPh', () => {
    // g1 spends 1 MF entering uN8 -> needed = 2; die roll 5 fails.
    const { engine, state } = setup({ dice: [5] });
    let s = stepMoverToFirstFire(engine, state, 'uN8');

    const r = act(engine, s, { type: 'vmove.motionAttempt', vehicle: 't34', vca: 4 });
    expect(ev(r, 'asl.motionAttempt.result')).toEqual([
      { vehicle: 't34', dr: 5, needed: 2, passed: false, vca: 0 },
    ]);

    const t34 = r.state.pieces['t34']!;
    expect(t34.tags[T3.motion]).toBeUndefined();
    expect(t34.tags[T3.vca]).toBe(0);
    expect(motionAttemptState(engine.env(r.state)).tried).toContain('t34');

    // Cannot retry on the same expenditure or a later expenditure in the same MPh.
    expect(motionAttemptIllegal(engine.env(r.state), 't34', 'ru')).toMatch(/already attempted Motion/i);
    s = act(engine, r.state, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.step', to: 'uN7' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ru' });
    expect(motionAttemptIllegal(engine.env(s), 't34', 'ru')).toMatch(/already attempted Motion/i);
  });

  it('refuses vehicles that are already in Motion, have fired, or are immobilized/bogged/shocked/stunned', () => {
    const cases: { name: string; tags: Record<string, unknown>; pattern: RegExp }[] = [
      { name: 'already in Motion', tags: { [T3.motion]: true }, pattern: /already in Motion/i },
      { name: 'marked First Fire', tags: { fire: 'first' }, pattern: /fired/i },
      { name: 'immobilized', tags: { [T3.immob]: true }, pattern: /Immobilized/i },
      { name: 'bogged', tags: { [T3.bog]: 'bogged' }, pattern: /Bogged/i },
      { name: 'shocked', tags: { [T3.shock]: 'shock' }, pattern: /Shocked/i },
      { name: 'stunned', tags: { [T3.stun]: 'fresh' }, pattern: /Stunned/i },
    ];

    for (const c of cases) {
      const { engine, state } = setup({
        t34Tags: c.tags,
        // Keep a Russian squad in LOS so the Defensive First Fire window always opens even when t34 cannot fire/attempt Motion.
        extraPieces: [{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'uP7' }],
      });
      const s = stepMoverToFirstFire(engine, state, 'uN8');
      const err = motionAttemptIllegal(engine.env(s), 't34', 'ru');
      expect(err, c.name).toMatch(c.pattern);
      expect(
        engine.legalActions(s, 'ru').some((a) => a.type === 'vmove.motionAttempt' && a['vehicle'] === 't34'),
        c.name,
      ).toBe(false);
    }
  });

  it('refuses an out-of-LOS vehicle and refuses attempts outside a firstFire window', () => {
    // Stone building in uN6 blocks LOS from uN5 to uN8; r2 in uP7 sees uN8 so firstFire still opens.
    const terrain: Record<string, HexTerrainSpec> = {
      uN6: { terrain: 'building-stone', buildingId: 'u-B1', obstacleHeight: 2 },
    };
    const { engine, state } = setup({
      terrain,
      extraPieces: [{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'uP7' }],
    });

    // Outside firstFire (in MPh phase decision before any unit moves).
    expect(motionAttemptIllegal(engine.env(state), 't34', 'ru')).toMatch(/Defensive First Fire/i);

    const s = stepMoverToFirstFire(engine, state, 'uN8');
    expect(motionAttemptIllegal(engine.env(s), 't34', 'ru')).toMatch(/not in LOS/i);
    expect(
      engine.legalActions(s, 'ru').some((a) => a.type === 'vmove.motionAttempt' && a['vehicle'] === 't34'),
    ).toBe(false);
  });

  it('caps motionAttemptNeeded at 6 and supports an explicit mpInLos override', () => {
    const { engine, state } = setup();
    const s = stepMoverToFirstFire(engine, state, 'uN8');
    const env = engine.env(s);

    expect(motionAttemptNeeded(env, 't34')).toBe(2);
    expect(motionAttemptNeeded(env, 't34', 0)).toBe(1);
    expect(motionAttemptNeeded(env, 't34', 3)).toBe(4);
    expect(motionAttemptNeeded(env, 't34', 5)).toBe(6);
    expect(motionAttemptNeeded(env, 't34', 10)).toBe(6);
  });

  it('resets per-MPh attempted state when the MPh ends so the vehicle can attempt again next enemy MPh', () => {
    // Turn 1 German MPh: first roll 6 (fails). Subsequent rolls (including Wind Change DRs and Turn 2 attempt) roll 1.
    const { engine, state } = setup({ dice: [6, ...Array<number>(40).fill(1)] });
    let s = stepMoverToFirstFire(engine, state, 'uN8');

    const failRes = act(engine, s, { type: 'vmove.motionAttempt', vehicle: 't34' });
    expect(ev(failRes, 'asl.motionAttempt.result')[0]).toMatchObject({ passed: false });
    expect(motionAttemptState(engine.env(failRes.state)).tried).toEqual(['t34']);

    // Finish Turn 1 German MPh -> DFPh: ext state should be cleared.
    s = advanceTo(engine, failRes.state, 'DFPh', 'ge', 1);
    expect(s.ext[MOTION_ATTEMPT_EXT]).toBeUndefined();
    expect(motionAttemptState(engine.env(s)).tried).toEqual([]);

    // Advance to Turn 2 German MPh and move g1 again: t34 can now attempt Motion and succeed.
    s = advanceTo(engine, s, 'MPh', 'ge', 2);
    s = stepMoverToFirstFire(engine, s, 'uN7');
    expect(motionAttemptIllegal(engine.env(s), 't34', 'ru')).toBeNull();

    const passRes = act(engine, s, { type: 'vmove.motionAttempt', vehicle: 't34', vca: 2 });
    expect(ev(passRes, 'asl.motionAttempt.result')[0]).toMatchObject({ dr: 1, passed: true, vca: 2 });
    expect(passRes.state.pieces['t34']!.tags[T3.motion]).toBe(true);
    expect(passRes.state.pieces['t34']!.tags[T3.vca]).toBe(2);
  });

  it('blocks an IN MOTION vehicle from Prep Firing its vehicular MGs in the PFPh (ASLRB D2.4)', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      startPhase: 'PFPh',
      scenario: {
        firstSide: 'ge',
        sides: [
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
        ],
      },
      pieces: [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'yM5', tags: { vca: 3, ca: 3, [T3.motion]: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yM7' },
      ],
    });
    const env = engine.env(state);
    const mgs = Object.values(state.pieces).filter((p) => p.loc.kind === 'held' && p.loc.by === 'pz4');
    expect(mgs.length).toBeGreaterThan(0);
    const err = env.query(
      'fire.illegal',
      { decl: { units: [], sw: [mgs[0]!.id], target: 'yM7' }, mode: 'prep', side: 'ge' },
      null,
    );
    expect(err).toMatch(/Motion.*Prep Fire.*D2\.4/i);
  });
});
