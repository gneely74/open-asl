import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { concealmentModule } from '../../src/sk4/concealment';
import {
  PLATOON_EXT,
  inPlatoon,
  platoonDeclareIllegal,
  platoonState,
  platoonStepIllegal,
} from '../../src/asl/platoonMove';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/* Full ASL Platoon Movement for Radioless AFVs (ASLRB D14.1–D14.3). */

const ASL_PLATOON: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  concealmentModule,
  ...aslCoreModules,
];

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

function makePlatoonGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'y',
    scenario: RU_GE,
    modules: ASL_PLATOON,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.terrain ? { terrain: opts.terrain } : {}),
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

function passAllFirstFire(engine: Engine, state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 20; i++) {
    const d = engine.currentDecision(s);
    if (!d || d.kind !== 'firstFire') break;
    s = act(engine, s, { type: 'defPass', side: d.owner }).state;
  }
  return s;
}

describe('D14.1–D14.3: Full ASL Platoon Movement', () => {
  it('declares a 2-AFV and 3-AFV platoon within a 3-hex LOS chain and deducts Start MP when stopped', () => {
    // 3-AFV chain: t1 at yG6, t2 at yJ6 (dist 3 from yG6), t3 at yM6 (dist 3 from yJ6, dist 6 from yG6).
    // t3 is already in Motion so it does not pay the 1 Start MP.
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yG6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yJ6', tags: { vca: 0, ca: 0 } },
      { id: 't3', def: 'ru.T34M43', side: 'ru', hex: 'yM6', tags: { vca: 0, ca: 0, motion: true } },
    ];
    const { engine, state } = makePlatoonGame(pieces);

    expect(platoonState(engine.env(state))).toEqual({ active: null });
    expect(platoonDeclareIllegal(engine.env(state), ['t1', 't2'], 'ru')).toBeNull();
    expect(platoonDeclareIllegal(engine.env(state), ['t1', 't2', 't3'], 'ru')).toBeNull();

    const res = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2', 't3'] });
    const s = res.state;
    const st = platoonState(engine.env(s));

    expect(s.ext[PLATOON_EXT]).toEqual(st);
    expect(st.active).toEqual({
      side: 'ru',
      vehicles: ['t1', 't2', 't3'],
      impulses: 0,
      mpRemaining: { t1: 15, t2: 15, t3: 16 },
    });
    expect(inPlatoon(engine.env(s), 't1')).toBe(true);
    expect(inPlatoon(engine.env(s), 't2')).toBe(true);
    expect(inPlatoon(engine.env(s), 't3')).toBe(true);
    expect(inPlatoon(engine.env(s), 'other')).toBe(false);
    expect(res.events.find((e) => e.type === 'asl.platoon.declared')?.payload).toEqual({
      side: 'ru',
      vehicles: ['t1', 't2', 't3'],
    });
  });

  it('refuses declarations with < 2 or > 4 vehicles or ineligible vehicles (wreck, immobilized, bogged, moved)', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yI6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yJ6', tags: { vca: 0, ca: 0 } },
      { id: 't3', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
      { id: 't4', def: 'ru.T34M43', side: 'ru', hex: 'yL6', tags: { vca: 0, ca: 0 } },
      { id: 't5', def: 'ru.T34M43', side: 'ru', hex: 'yM6', tags: { vca: 0, ca: 0 } },
      { id: 'tWreck', def: 'ru.T34M43', side: 'ru', hex: 'yI5', tags: { vca: 0, ca: 0, wreck: true } },
      { id: 'tImmob', def: 'ru.T34M43', side: 'ru', hex: 'yJ5', tags: { vca: 0, ca: 0, immob: true } },
      { id: 'tBog', def: 'ru.T34M43', side: 'ru', hex: 'yK5', tags: { vca: 0, ca: 0, bog: 'bogged' } },
      { id: 'tMoved', def: 'ru.T34M43', side: 'ru', hex: 'yL5', tags: { vca: 0, ca: 0, moved: true } },
    ];
    const { engine, state } = makePlatoonGame(pieces);
    const env = engine.env(state);

    expect(platoonDeclareIllegal(env, ['t1'], 'ru')).toMatch(/at least 2.*D14\.2/);
    expect(platoonDeclareIllegal(env, ['t1', 't2', 't3', 't4', 't5'], 'ru')).toMatch(/at most 4.*D14\.2/);
    expect(platoonDeclareIllegal(env, ['t1', 'tWreck'], 'ru')).toMatch(/wreck.*D14\.2/);
    expect(platoonDeclareIllegal(env, ['t1', 'tImmob'], 'ru')).toMatch(/Immobilized.*D14\.2/);
    expect(platoonDeclareIllegal(env, ['t1', 'tBog'], 'ru')).toMatch(/Bogged.*D14\.2/);
    expect(platoonDeclareIllegal(env, ['t1', 'tMoved'], 'ru')).toMatch(/already moved.*D14\.2/);
    expect(platoonDeclareIllegal(env, ['t1', 't2'], 'ge')).toMatch(/ATTACKER.*D14\.2/);
  });

  it('refuses declarations when vehicles are > 3 hexes apart or out of LOS (D14.21)', () => {
    // 4 hexes apart (yG6 to yK6).
    const far = makePlatoonGame([
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yG6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
    ]);
    expect(platoonDeclareIllegal(far.engine.env(far.state), ['t1', 't2'], 'ru')).toMatch(/3 hexes.*D14\.21/);

    // 2 hexes apart (yI6 to yK6), but woods in yJ6 block LOS.
    const noLos = makePlatoonGame(
      [
        { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yI6', tags: { vca: 0, ca: 0 } },
        { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
      ],
      { terrain: { yJ6: { terrain: 'woods' }, yJ5: { terrain: 'woods' }, yJ7: { terrain: 'woods' } } },
    );
    expect(platoonDeclareIllegal(noLos.engine.env(noLos.state), ['t1', 't2'], 'ru')).toMatch(/LOS.*D14\.21/);
  });

  it('executes simultaneous impulse steps updating hexes, VCA, impulses, and remaining MP', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yI6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
    ];
    const { engine, state } = makePlatoonGame(pieces, {
      terrain: { yK5: { terrain: 'brush' } }, // brush costs 2 MP for tracked AFV
    });

    let s = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2'] }).state;
    const stepRes = act(engine, s, {
      type: 'platoon.step',
      steps: { t1: 'yI5', t2: 'yK5' },
    });
    s = stepRes.state;

    expect(s.pieces['t1']!.loc).toEqual({ kind: 'hex', hex: 'yI5' });
    expect(s.pieces['t2']!.loc).toEqual({ kind: 'hex', hex: 'yK5' });
    expect(s.pieces['t1']!.tags['movingTarget']).toBe(true);
    expect(s.pieces['t2']!.tags['movingTarget']).toBe(true);

    const st = platoonState(engine.env(s)).active!;
    expect(st.impulses).toBe(1);
    expect(st.mpRemaining['t1']).toBe(14); // 15 - 1 (open ground)
    expect(st.mpRemaining['t2']).toBe(13); // 15 - 2 (brush)
    expect(stepRes.events.find((e) => e.type === 'asl.platoon.impulse')?.payload).toEqual({
      steps: { t1: 'yI5', t2: 'yK5' },
      mpSpent: 2,
    });

    // No enemy on board -> control returned directly to ATTACKER phase decision, no dangling MoveState.
    expect(engine.currentDecision(s)?.kind).toBe('phase');
    expect(engine.currentDecision(s)?.owner).toBe('ru');
  });

  it('offers DEFENDER First Fire window after a platoon impulse and resumes platoon movement after pass', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yI6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
      { id: 'g1', def: 'ge.pzivf2', side: 'ge', hex: 'yJ3', tags: { vca: 3, ca: 3 } },
    ];
    const { engine, state } = makePlatoonGame(pieces);

    let s = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2'] }).state;
    s = act(engine, s, { type: 'platoon.step', steps: { t1: 'yI5', t2: 'yK5' } }).state;

    // DEFENDER ('ge') gets a First Fire interrupt window!
    expect(engine.currentDecision(s)?.kind).toBe('firstFire');
    expect(engine.currentDecision(s)?.owner).toBe('ge');

    // After DEFENDER passes all First Fire windows, ATTACKER regains control and can execute impulse 2.
    s = passAllFirstFire(engine, s);
    expect(engine.currentDecision(s)?.kind).toBe('phase');
    expect(engine.currentDecision(s)?.owner).toBe('ru');
    expect(s.pieces['t1']!.tags['moved']).toBeUndefined();

    s = act(engine, s, { type: 'platoon.step', steps: { t1: 'yI4', t2: 'yK4' } }).state;
    expect(platoonState(engine.env(s)).active!.impulses).toBe(2);
  });

  it('refuses an impulse that would break 3-hex cohesion, step non-adjacently, or exceed remaining MP', () => {
    // t1 at yH6, t2 at yK6 (distance 3). Stepping t1 west to yG6 and t2 east to yL6 breaks 3-hex cohesion (dist 5).
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.KV2', side: 'ru', hex: 'yH6', tags: { vca: 0, ca: 0 } }, // KV-2 has 9 MP -> 8 after start
      { id: 't2', def: 'ru.KV2', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
    ];
    const { engine, state } = makePlatoonGame(pieces, {
      terrain: {
        yH5: { terrain: 'woods' }, // half of 9 = 4.5 MP
        yH4: { terrain: 'woods' }, // another 4.5 MP -> 9 MP total > 8 MP remaining
      },
    });

    let s = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2'] }).state;

    // Cohesion broken (> 3 hexes apart).
    expect(platoonStepIllegal(engine.env(s), { t1: 'yG6', t2: 'yL6' }, 'ru')).toMatch(/3 hexes.*D14\.23/);

    // Non-adjacent target hex.
    expect(platoonStepIllegal(engine.env(s), { t1: 'yH4' }, 'ru')).toMatch(/not adjacent.*D14\.23/);

    // Step once into woods (4.5 MP -> 3.5 MP left for t1).
    s = act(engine, s, { type: 'platoon.step', steps: { t1: 'yH5', t2: 'yK5' } }).state;
    expect(platoonState(engine.env(s)).active!.mpRemaining['t1']).toBe(3.5);

    // Second woods hex costs 4.5 MP > 3.5 MP remaining -> refused!
    expect(platoonStepIllegal(engine.env(s), { t1: 'yH4', t2: 'yK4' }, 'ru')).toMatch(/MP.*D14\.23/);
  });

  it('ends Platoon Movement via platoon.end, marking all platoon AFVs moved and clearing PlatoonState', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yI6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
    ];
    const { engine, state } = makePlatoonGame(pieces);

    let s = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2'] }).state;
    s = act(engine, s, { type: 'platoon.step', steps: { t1: 'yI5', t2: 'yK5' } }).state;

    const endRes = act(engine, s, { type: 'platoon.end' });
    s = endRes.state;

    expect(platoonState(engine.env(s))).toEqual({ active: null });
    expect(inPlatoon(engine.env(s), 't1')).toBe(false);
    expect(inPlatoon(engine.env(s), 't2')).toBe(false);
    expect(s.pieces['t1']!.tags['moved']).toBe(true);
    expect(s.pieces['t2']!.tags['moved']).toBe(true);
    expect(endRes.events.find((e) => e.type === 'asl.platoon.ended')?.payload).toEqual({ reason: 'ended' });

    // Already moved vehicles cannot declare a second platoon this MPh.
    expect(platoonDeclareIllegal(engine.env(s), ['t1', 't2'], 'ru')).toMatch(/already moved/);
  });

  it('auto-clears active PlatoonState when the MPh ends', () => {
    const pieces: PieceSpec[] = [
      { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'yI6', tags: { vca: 0, ca: 0 } },
      { id: 't2', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } },
    ];
    const { engine, state } = makePlatoonGame(pieces);

    let s = act(engine, state, { type: 'platoon.declare', vehicles: ['t1', 't2'] }).state;
    expect(platoonState(engine.env(s)).active).not.toBeNull();

    const endPhase = act(engine, s, { type: 'endPhase' });
    s = endPhase.state;

    expect(s.phase).not.toBe('MPh');
    expect(platoonState(engine.env(s))).toEqual({ active: null });
    expect(endPhase.events.find((e) => e.type === 'asl.platoon.ended')?.payload).toEqual({ reason: 'MPh ended' });
  });
});
