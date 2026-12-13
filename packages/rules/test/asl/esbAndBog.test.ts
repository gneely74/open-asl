import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule } from '../../src';
import {
  bogRemovalIllegal,
  esbBaseNumber,
  esbBogState,
  esbIllegal,
  type BogRemovalEvent,
  type EsbResultEvent,
} from '../../src/asl/esbAndBog';
import { sk1CoreModules } from '../../src/sk1';
import { moveInternals, moveState } from '../../src/sk1/movement';
import { T } from '../../src/sk1/status';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T3 } from '../../src/sk3/status';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Full ASL Excessive Speed Breakdown (ASLRB D2.5) and Bog Removal (ASLRB D8.3).
 * Board y: yM5 is Open Ground. Russians move first.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const tank = (id: string, hex: string, def = 'ru.T34M43', tags: Record<string, string | number | boolean> = {}): PieceSpec => ({
  id,
  def,
  side: 'ru',
  hex,
  tags: { vca: 0, ca: 0, ...tags },
});

function game(pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string } = {}) {
  return makeEngine({
    pieces,
    scenario: RU_VS_GE,
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    dice: opts.dice ?? [],
  });
}

function startTank(engine: Engine, s0: GameState, id: string): GameState {
  let s = act(engine, s0, { type: 'vmove.start', vehicle: id }).state;
  while (engine.currentDecision(s)?.owner === 'ge') {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
}

const esbEvents = (events: { type: string; payload: unknown }[]) =>
  events.filter((e) => e.type === 'asl.esb.result').map((e) => e.payload as EsbResultEvent);

const unbogEvents = (events: { type: string; payload: unknown }[]) =>
  events.filter((e) => e.type === 'asl.bog.removal').map((e) => e.payload as BogRemovalEvent);

describe('D2.5: Excessive Speed Breakdown (ESB)', () => {
  it('computes base ESB numbers by vehicle type (tracked 10, armored car 9)', () => {
    const { engine, state } = game([
      tank('t1', 'yM5', 'ru.T34M43'),
      { id: 'ac1', def: 'ge.psw2341', side: 'ge', hex: 'yM8', tags: { vca: 3, ca: 3 } },
    ]);
    const env = engine.env(state);
    expect(esbBaseNumber(env, 't1')).toBe(10);
    expect(esbBaseNumber(env, 'ac1')).toBe(9);
  });

  it('ESB +1, +2, and +3 MP succeed with DRMs 0, +1, +2 and grant extra MP to the active move', () => {
    for (const [extraMp, dice, expectedDrm, expectedFinal] of [
      [1, [5, 5], 0, 10],
      [2, [4, 5], 1, 10],
      [3, [4, 4], 2, 10],
    ] as const) {
      const { engine, state } = game([tank('t1', 'yM5')], { dice: [...dice] });
      const started = startTank(engine, state, 't1');
      const msBefore = moveState(engine.env(started))!;
      const allowanceBefore = msBefore.allowance['t1']!;
      const remBefore = moveInternals.remaining(msBefore, 't1');

      const res = act(engine, started, { type: 'vmove.esb', extraMp });
      const ev = esbEvents(res.events)[0]!;
      expect(ev).toEqual({
        vehicle: 't1',
        extraMp,
        dr: [...dice],
        drm: expectedDrm,
        final: expectedFinal,
        needed: 10,
        passed: true,
        immobilized: false,
      });

      const msAfter = moveState(engine.env(res.state))!;
      expect(msAfter.allowance['t1']).toBe(allowanceBefore + extraMp);
      expect(moveInternals.remaining(msAfter, 't1')).toBe(remBefore + extraMp);
      expect(res.state.pieces['t1']!.tags[T3.immob]).toBeUndefined();
      expect(esbBogState(engine.env(res.state)).esbGranted['t1']).toBe(extraMp);
    }
  });

  it('ESB failure immobilizes the AFV and ends its move immediately', () => {
    // +2 MP adds +1 DRM; roll [5, 5] = 10 + 1 = 11 > 10 -> failure!
    const { engine, state } = game([tank('t1', 'yM5')], { dice: [5, 5] });
    const started = startTank(engine, state, 't1');

    const res = act(engine, started, { type: 'vmove.esb', extraMp: 2 });
    const ev = esbEvents(res.events)[0]!;
    expect(ev).toEqual({
      vehicle: 't1',
      extraMp: 2,
      dr: [5, 5],
      drm: 1,
      final: 11,
      needed: 10,
      passed: false,
      immobilized: true,
    });

    expect(res.state.pieces['t1']!.tags[T3.immob]).toBe(true);
    expect(res.state.pieces['t1']!.tags[T.moved]).toBe(true);
    expect(moveState(engine.env(res.state))).toBeUndefined();
  });

  it('enforces Red MP +1 DRM on ESB rolls (D2.51)', () => {
    // ru.T34M41 has redMp: true -> Mechanical Reliability roll [2, 2] on start, then ESB +1 MP roll [5, 5] = 10 + 1 (redMp) = 11 > 10 -> immobilized.
    const { engine, state } = game([tank('t1', 'yM5', 'ru.T34M41')], { dice: [2, 2, 5, 5] });
    const started = startTank(engine, state, 't1');

    const res = act(engine, started, { type: 'vmove.esb', extraMp: 1 });
    const ev = esbEvents(res.events)[0]!;
    expect(ev.drm).toBe(1);
    expect(ev.final).toBe(11);
    expect(ev.passed).toBe(false);
    expect(ev.immobilized).toBe(true);
    expect(res.state.pieces['t1']!.tags[T3.immob]).toBe(true);
  });

  it('allows at most one ESB attempt per MPh and refuses stopped or non-moving vehicles', () => {
    const { engine, state } = game([tank('t1', 'yM5')], { dice: [2, 3] });
    // Before starting, ESB is illegal.
    expect(esbIllegal(engine.env(state), 't1', 1)).toMatch(/moving vehicle/);
    expect(engine.legalActions(state, 'ru').some((a) => a.type === 'vmove.esb')).toBe(false);

    const started = startTank(engine, state, 't1');
    expect(engine.legalActions(started, 'ru').filter((a) => a.type === 'vmove.esb')).toHaveLength(3);

    const after = act(engine, started, { type: 'vmove.esb', extraMp: 1 }).state;
    expect(esbIllegal(engine.env(after), 't1', 1)).toMatch(/once per MPh/);
    expect(engine.legalActions(after, 'ru').some((a) => a.type === 'vmove.esb')).toBe(false);
    expect(() => act(engine, after, { type: 'vmove.esb', extraMp: 1 })).toThrow(/once per MPh/);
  });
});

describe('D8.3: Bog Removal', () => {
  it('succeeds on Final DR <= 7 and clears the bogged status', () => {
    const { engine, state } = game([tank('t1', 'yM5', 'ru.T34M43', { [T3.bog]: 'bogged' })], { dice: [3, 4] });
    expect(bogRemovalIllegal(engine.env(state), 't1', 'ru')).toBeNull();
    expect(engine.legalActions(state, 'ru')).toContainEqual(expect.objectContaining({ type: 'vmove.unbog', vehicle: 't1' }));

    const res = act(engine, state, { type: 'vmove.unbog', vehicle: 't1' });
    const ev = unbogEvents(res.events)[0]!;
    expect(ev).toEqual({
      vehicle: 't1',
      dr: [3, 4],
      drm: 0,
      final: 7,
      unbogged: true,
      mired: false,
    });

    expect(res.state.pieces['t1']!.tags[T3.bog]).toBeUndefined();
    expect(res.state.pieces['t1']!.tags[T.moved]).toBeUndefined();
  });

  it('fails on Final DR 8..10 keeping bogged and marking moved, and becomes mired on Original 12 or Final DR >= 11', () => {
    // Failure staying bogged: [4, 5] = 9
    const g1 = game([tank('t1', 'yM5', 'ru.T34M43', { [T3.bog]: 'bogged' })], { dice: [4, 5] });
    const r1 = act(g1.engine, g1.state, { type: 'vmove.unbog', vehicle: 't1' });
    expect(unbogEvents(r1.events)[0]).toEqual({
      vehicle: 't1',
      dr: [4, 5],
      drm: 0,
      final: 9,
      unbogged: false,
      mired: false,
    });
    expect(r1.state.pieces['t1']!.tags[T3.bog]).toBe('bogged');
    expect(r1.state.pieces['t1']!.tags[T.moved]).toBe(true);
    expect(esbBogState(g1.engine.env(r1.state)).unbogAttempts['t1']).toBe(1);
    expect(bogRemovalIllegal(g1.engine.env(r1.state), 't1', 'ru')).toMatch(/already moved|once per MPh/);

    // Original 12 -> mired
    const g2 = game([tank('t1', 'yM5', 'ru.T34M43', { [T3.bog]: 'bogged' })], { dice: [6, 6] });
    const r2 = act(g2.engine, g2.state, { type: 'vmove.unbog', vehicle: 't1' });
    expect(unbogEvents(r2.events)[0]).toEqual({
      vehicle: 't1',
      dr: [6, 6],
      drm: 0,
      final: 12,
      unbogged: false,
      mired: true,
    });
    expect(r2.state.pieces['t1']!.tags[T3.bog]).toBe('mired');
    expect(r2.state.pieces['t1']!.tags[T.moved]).toBe(true);
  });

  it('refuses Bog Removal for non-bogged, mired, stunned, shocked, or already-fired vehicles', () => {
    const { engine, state } = game([
      tank('clear', 'yM5'),
      tank('mired', 'yM6', 'ru.T34M43', { [T3.bog]: 'mired' }),
      tank('stunned', 'yM7', 'ru.T34M43', { [T3.bog]: 'bogged', [T3.stun]: 'fresh' }),
      tank('shocked', 'yM8', 'ru.T34M43', { [T3.bog]: 'bogged', [T3.shock]: 'shock' }),
      tank('fired', 'yM9', 'ru.T34M43', { [T3.bog]: 'bogged', [T.fire]: 'prep' }),
    ]);
    const env = engine.env(state);
    expect(bogRemovalIllegal(env, 'clear', 'ru')).toMatch(/Only a Bogged vehicle/);
    expect(bogRemovalIllegal(env, 'mired', 'ru')).toMatch(/Mired/);
    expect(bogRemovalIllegal(env, 'stunned', 'ru')).toMatch(/Stunned/);
    expect(bogRemovalIllegal(env, 'shocked', 'ru')).toMatch(/Shocked/);
    expect(bogRemovalIllegal(env, 'fired', 'ru')).toMatch(/fired/);
    expect(engine.legalActions(state, 'ru').some((a) => a.type === 'vmove.unbog')).toBe(false);
  });
});
