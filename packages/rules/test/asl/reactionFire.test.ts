import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T3 } from '../../src/sk3/status';
import {
  REACTION_FIRE_EXT,
  ccReactionFireIllegal,
  nonCcReactionFireIllegal,
  reactionFireState,
  type CcReactionFireEvent,
  type NonCcReactionFireEvent,
} from '../../src/asl/reactionFire';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const scenario: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

const ev = <T,>(events: GameEvent[], type: string) =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

const passDff = (engine: Engine, s0: GameState): GameState => {
  let s = s0;
  while (engine.currentDecision(s)?.kind === 'firstFire') {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
};

function setup(opts: {
  dice?: number[];
  t34Hex?: string;
  t34Tags?: PieceSpec['tags'];
  g1Hex?: string;
  g1Tags?: PieceSpec['tags'];
  extraPieces?: PieceSpec[];
} = {}) {
  const pieces: PieceSpec[] = [
    {
      id: 't34',
      def: 'ru.T34M43',
      side: 'ru',
      hex: opts.t34Hex ?? 'uO4',
      tags: { vca: 3, ca: 3, ...opts.t34Tags },
    },
    { id: 't34c', def: 'ru.T34M43.cmg', side: 'ru', heldBy: 't34' },
    {
      id: 'g1',
      def: 'ge.467',
      side: 'ge',
      hex: opts.g1Hex ?? 'uO5',
      tags: { ...opts.g1Tags },
    },
    ...(opts.extraPieces ?? []),
  ];
  return makeEngine({
    board: 'u',
    scenario,
    modules: ASL,
    pieces,
    startPhase: 'MPh',
    dice: opts.dice ?? [],
  });
}

function driveIntoU05(engine: Engine, state: GameState): GameState {
  let s = passDff(engine, act(engine, state, { type: 'vmove.start', vehicle: 't34' }).state);
  s = act(engine, s, { type: 'move.step', to: 'uO5' }).state;
  return s;
}

describe('ASLRB D7.21, D7.22: Full ASL Reaction Fire', () => {
  it('CC Reaction Fire passes PAATC and destroys (wrecks) the AFV when Final DR <= CCV - 1', () => {
    // T-34 is CE and Non-Stopped: CC DRM = +2 (Non-Stopped) - 1 (CE) = +1.
    // German 4-6-7 has morale 7, CCV 5.
    // PAATC [3, 3] = 6 <= 7 (pass); CC [1, 2] = 3, Final = 3 + 1 = 4 <= 4 (CCV - 1) -> wreck.
    const { engine, state } = setup({
      dice: [3, 3, 1, 2],
      t34Tags: { ce: true },
    });
    const s = driveIntoU05(engine, state);
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(engine.legalActions(s, 'ge')).toContainEqual(
      expect.objectContaining({
        type: 'reactionFire.cc',
        units: ['g1'],
        vehicle: 't34',
      }),
    );

    const r = act(engine, s, { type: 'reactionFire.cc', units: ['g1'], vehicle: 't34' });
    const ccEvents = ev<CcReactionFireEvent>(r.events, 'asl.reactionFire.cc');
    expect(ccEvents).toEqual([
      {
        units: ['g1'],
        vehicle: 't34',
        paatcDr: 6,
        paatcPassed: true,
        ccDr: 3,
        ccv: 5,
        drm: 1,
        outcome: 'wreck',
      },
    ]);
    expect(r.state.pieces['t34']!.tags[T3.wreck]).toBe(true);
    expect(r.state.pieces['g1']!.tags['fire']).toBe('first');
    expect(reactionFireState(engine.env(r.state)).attacks).toHaveLength(1);
  });

  it('CC Reaction Fire immobilizes the AFV when Final DR === CCV', () => {
    // T-34 is BU and Non-Stopped: CC DRM = +2. German 4-6-7 CCV = 5.
    // PAATC [2, 3] = 5 <= 7 (pass); CC [1, 2] = 3, Final = 3 + 2 = 5 === CCV -> immobilized.
    const { engine, state } = setup({
      dice: [2, 3, 1, 2],
    });
    const s = driveIntoU05(engine, state);
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });

    const r = act(engine, s, { type: 'reactionFire.cc', units: ['g1'], vehicle: 't34' });
    const ccEvents = ev<CcReactionFireEvent>(r.events, 'asl.reactionFire.cc');
    expect(ccEvents).toEqual([
      {
        units: ['g1'],
        vehicle: 't34',
        paatcDr: 5,
        paatcPassed: true,
        ccDr: 3,
        ccv: 5,
        drm: 2,
        outcome: 'immobilized',
      },
    ]);
    expect(r.state.pieces['t34']!.tags[T3.immob]).toBe(true);
    expect(r.state.pieces['t34']!.tags[T3.wreck]).toBeUndefined();
    expect(r.state.pieces['g1']!.tags['fire']).toBe('first');
  });

  it('CC Reaction Fire failing PAATC pins the unit and makes no CC roll', () => {
    // PAATC [5, 4] = 9 > morale 7 -> fails, pins g1, no CC roll.
    const { engine, state } = setup({
      dice: [5, 4],
    });
    const s = driveIntoU05(engine, state);

    const r = act(engine, s, { type: 'reactionFire.cc', units: ['g1'], vehicle: 't34' });
    const ccEvents = ev<CcReactionFireEvent>(r.events, 'asl.reactionFire.cc');
    expect(ccEvents).toEqual([
      {
        units: ['g1'],
        vehicle: 't34',
        paatcDr: 9,
        paatcPassed: false,
        ccv: 5,
        drm: 2,
        outcome: 'paatcFailed',
      },
    ]);
    expect(ev(r.events, 'sk3.cc.vsVehicle')).toHaveLength(0);
    expect(r.state.pieces['g1']!.tags['pinned']).toBe(true);
    expect(r.state.pieces['t34']!.tags[T3.wreck]).toBeUndefined();
    expect(r.state.pieces['t34']!.tags[T3.immob]).toBeUndefined();
  });

  it('Non-CC Reaction Fire vs CE AFV crew uses TPBF and stuns/recalls the crew on a KIA/K result', () => {
    // German 4-6-7 (4 FP -> 12 FP TPBF) fires Small Arms at CE T-34 (+2 CE DRM).
    // DR [1, 1] = 2 + 2 = 4 on 12 FP -> 1KIA -> STUN + Recall.
    const { engine, state } = setup({
      dice: [1, 1],
      t34Tags: { ce: true },
    });
    const s = driveIntoU05(engine, state);
    expect(engine.legalActions(s, 'ge')).toContainEqual(
      expect.objectContaining({
        type: 'reactionFire.nonCc',
        unit: 'g1',
        vehicle: 't34',
      }),
    );

    const r = act(engine, s, { type: 'reactionFire.nonCc', unit: 'g1', vehicle: 't34' });
    const nonCcEvents = ev<NonCcReactionFireEvent>(r.events, 'asl.reactionFire.nonCc');
    expect(nonCcEvents).toEqual([
      {
        unit: 'g1',
        vehicle: 't34',
        fp: 12,
        dr: 2,
        drm: 2,
        outcome: 'STUN',
      },
    ]);
    expect(r.state.pieces['t34']!.tags[T3.stun]).toBe('fresh');
    expect(r.state.pieces['t34']!.tags[T3.stunRecall]).toBe(true);
    expect(r.state.pieces['t34']!.tags[T3.recall]).toBe(true);
    expect(r.state.pieces['g1']!.tags['fire']).toBe('first');
  });

  it('refuses Reaction Fire when AFV is in a different hex, unit is broken/pinned, or BU AFV for Small Arms', () => {
    // 1. AFV in different hex (uO4) while g1 is in uO5.
    const diffHex = setup({ t34Tags: { ce: true } });
    const sStart = act(diffHex.engine, diffHex.state, { type: 'vmove.start', vehicle: 't34' }).state;
    expect(diffHex.engine.currentDecision(sStart)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(ccReactionFireIllegal(diffHex.engine.env(sStart), ['g1'], 't34', 'ge')).toMatch(/same hex/i);
    expect(nonCcReactionFireIllegal(diffHex.engine.env(sStart), 'g1', 't34', 'ge')).toMatch(/same hex/i);

    // 2. Broken unit in same hex (extra unit g2 keeps firstFire open).
    const brokenGame = setup({
      t34Tags: { ce: true },
      g1Tags: { broken: true },
      extraPieces: [{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'uO5' }],
    });
    const sBroken = driveIntoU05(brokenGame.engine, brokenGame.state);
    expect(ccReactionFireIllegal(brokenGame.engine.env(sBroken), ['g1'], 't34', 'ge')).toMatch(/Broken/i);
    expect(nonCcReactionFireIllegal(brokenGame.engine.env(sBroken), 'g1', 't34', 'ge')).toMatch(/Broken/i);

    // 3. Pinned unit in same hex.
    const pinnedGame = setup({
      t34Tags: { ce: true },
      g1Tags: { pinned: true },
      extraPieces: [{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'uO5' }],
    });
    const sPinned = driveIntoU05(pinnedGame.engine, pinnedGame.state);
    expect(ccReactionFireIllegal(pinnedGame.engine.env(sPinned), ['g1'], 't34', 'ge')).toMatch(/Pinned/i);
    expect(nonCcReactionFireIllegal(pinnedGame.engine.env(sPinned), 'g1', 't34', 'ge')).toMatch(/Pinned/i);

    // 4. Buttoned Up closed-top AFV refuses Small Arms Non-CC Reaction Fire.
    const buGame = setup({});
    const sBu = driveIntoU05(buGame.engine, buGame.state);
    expect(nonCcReactionFireIllegal(buGame.engine.env(sBu), 'g1', 't34', 'ge')).toMatch(/Crew Exposed|Open-Topped|unarmored/i);
  });

  it('enforces once-per-MP and Final Fire limits, allowing First Fire -> Final Fire on a subsequent MP expenditure', () => {
    // Extra squad g2 in uO5 keeps the Defensive First Fire window open after g1 fires so we can verify once-per-MP refusal.
    const { engine, state } = setup({
      dice: [6, 5, 6, 5],
      t34Tags: { ce: true },
      extraPieces: [{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'uO5' }],
    });
    let s = driveIntoU05(engine, state);

    // 1st MP expenditure in uO5: g1 makes Non-CC Reaction Fire (misses with 6+5=11) -> marked First Fire.
    s = act(engine, s, { type: 'reactionFire.nonCc', unit: 'g1', vehicle: 't34' }).state;
    expect(s.pieces['g1']!.tags['fire']).toBe('first');
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    // Cannot fire again on the SAME MP expenditure.
    expect(nonCcReactionFireIllegal(engine.env(s), 'g1', 't34', 'ge')).toMatch(/already made Non-CC Reaction Fire|no shots/i);
    expect(ccReactionFireIllegal(engine.env(s), ['g1'], 't34', 'ge')).toMatch(/no shots/i);

    // Pass DFF; T-34 spends 1 MP to stop in uO5 (2nd MP expenditure).
    s = passDff(engine, s);
    s = act(engine, s, { type: 'vmove.stop' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });

    // Now g1 (marked First Fire) may fire FPF-style Non-CC Reaction Fire (halved TPBF = 6 FP) -> marked Final Fire.
    expect(nonCcReactionFireIllegal(engine.env(s), 'g1', 't34', 'ge')).toBeNull();
    const r2 = act(engine, s, { type: 'reactionFire.nonCc', unit: 'g1', vehicle: 't34' });
    expect(ev<NonCcReactionFireEvent>(r2.events, 'asl.reactionFire.nonCc')[0]).toMatchObject({
      unit: 'g1',
      fp: 6,
      dr: 11,
      drm: 2,
      outcome: 'none',
    });
    s = r2.state;
    expect(s.pieces['g1']!.tags['fire']).toBe('final');

    // Pass DFF; T-34 spends 1 MP Delay in uO5 (3rd MP expenditure).
    s = passDff(engine, s);
    s = act(engine, s, { type: 'vmove.delay', mp: 1 }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });

    // Marked Final Fire: both CC and Non-CC Reaction Fire are now refused.
    expect(ccReactionFireIllegal(engine.env(s), ['g1'], 't34', 'ge')).toMatch(/Final Fire/i);
    expect(nonCcReactionFireIllegal(engine.env(s), 'g1', 't34', 'ge')).toMatch(/Final Fire/i);
  });

  it('skips PAATC for PAATC-immune (Fanatic) Infantry and resets Reaction Fire state at end of MPh', () => {
    // Fanatic g1 is exempt from PAATC: no PAATC roll is consumed, goes straight to CC roll [1, 2] = 3.
    // T-34 is CE & Non-Stopped: drm = +1, CCV = 5, Final = 4 <= 4 -> wreck.
    const { engine, state } = setup({
      dice: [1, 2],
      t34Tags: { ce: true },
      g1Tags: { fanatic: true },
    });
    let s = driveIntoU05(engine, state);

    const r = act(engine, s, { type: 'reactionFire.cc', units: ['g1'], vehicle: 't34' });
    const cc = ev<CcReactionFireEvent>(r.events, 'asl.reactionFire.cc')[0]!;
    expect(cc.paatcDr).toBeUndefined();
    expect(cc.paatcPassed).toBe(true);
    expect(cc.ccDr).toBe(3);
    expect(cc.outcome).toBe('wreck');
    expect(ev(r.events, 'sk3.paatc')).toHaveLength(0);
    expect(r.state.ext[REACTION_FIRE_EXT]).toBeDefined();

    // End the MPh and verify `asl.reactionFire.reset` clears the tracking state.
    s = passDff(engine, r.state);
    const endRes = act(engine, s, { type: 'endPhase' });
    expect(ev(endRes.events, 'asl.reactionFire.reset')).toHaveLength(1);
    expect(endRes.state.ext[REACTION_FIRE_EXT]).toBeUndefined();
  });
});
