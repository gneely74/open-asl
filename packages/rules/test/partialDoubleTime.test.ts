import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';
import { moveState } from '../src';

/*
 * Double Time is each unit's own: "An Infantry unit that is neither broken, wounded, nor already Counter Exhausted (CX) may
 * Double Time if the player announces the option at the beginning of that unit's MPh and places a CX counter on it" (SK1
 * 3.3). So a stack may move with only some of its units Double Timing: those gain two MF and become CX, the rest keep
 * their own MF and status. A leader lends his IPC as his own Double Time leaves it (SK1 4.0: none while CX).
 *
 * Board z, open ground; the Russian 4-4-7 r1 holds a MMG (5 PP against IPC 3).
 */
const terrain = { zK5: { terrain: 'building-stone' } };
const game = (pieces: PieceSpec[], startPhase = 'MPh') =>
  makeEngine({ board: 'z', terrain, scenario: RU_VS_GE, startPhase, pieces: [...pieces, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK5' }] });
const why = (engine: Engine, s: GameState, a: Record<string, unknown>) =>
  engine.validate(s, { type: 'move.start', ...a, side: 'ru', decisionId: engine.currentDecision(s)!.id } as never);
const ms = (s: GameState) => moveState({ state: s } as never)!;

const MMG_SQUAD: PieceSpec[] = [
  { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zF5' },
  { id: 'rMMG', def: 'ru.MMG', side: 'ru', heldBy: 'r1' },
];

describe('only some units of a moving stack Double Time (SK1 3.3)', () => {
  it('the MMG squad Double Times to keep up with its leader, who does not: both have six MF, only the squad is CX', () => {
    const { engine, state } = game([...MMG_SQUAD, { id: 'l1', def: 'ru.L91', side: 'ru', hex: 'zF5' }]);
    // Plain: 6 MF with the leader, 5 PP against 3 + 1 IPC: 5 MF (SK1 4.0 example). The whole stack Double Timing: the
    // squad's IPC 2, the CX leader lends none: 8 - 3 = 5.
    expect(ms(act(engine, state, { type: 'move.start', units: ['r1', 'l1'] }).state).allowance['r1']).toBe(5);
    expect(ms(act(engine, state, { type: 'move.start', units: ['r1', 'l1'], doubleTime: true }).state).allowance['r1']).toBe(5);
    // The squad alone: 8 MF, IPC 2 plus the leader's 1 (he is not CX): 2 PP over, 6 MF.
    const s = act(engine, state, { type: 'move.start', units: ['r1', 'l1'], doubleTime: true, dtUnits: ['r1'] }).state;
    expect(ms(s)).toMatchObject({ allowance: { r1: 6, l1: 6 }, doubleTime: false, dtUnits: ['r1'] });
    expect(s.pieces['r1']!.tags['cx']).toBe(true);
    expect(s.pieces['l1']!.tags['cx']).toBeUndefined();
  });

  it('the stack moves together while each has MF; a unit out of MF stops the step', () => {
    const { engine, state } = game([...MMG_SQUAD, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zF5' }]);
    // r1: 2 MF, 3 Double Timing; r2: 4 MF.
    let s = act(engine, state, { type: 'move.start', units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r1'] }).state;
    expect(ms(s).allowance).toEqual({ r1: 3, r2: 4 });
    for (const to of ['zF4', 'zF3', 'zF2']) {
      s = act(engine, s, { type: 'move.step', to }).state;
      while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    }
    expect(s.pieces['r1']!.loc).toMatchObject({ hex: 'zF2' });
    expect(s.pieces['r2']!.loc).toMatchObject({ hex: 'zF2' });
    const d = engine.currentDecision(s)!;
    expect(engine.validate(s, { type: 'move.step', to: 'zF1', side: 'ru', decisionId: d.id } as never)).toMatch(/r1 lacks the MF/);
  });

  it('each named unit must be able to Double Time; the others need not', () => {
    const { engine, state } = game([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zF5' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zF5', tags: { cxPrev: true } },
      { id: 'r3', def: 'ru.447', side: 'ru', hex: 'zH5' },
    ]);
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true })).toMatch(/r2 cannot Double Time/);
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r1'] })).toBeNull();
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r2'] })).toMatch(/r2 cannot Double Time/);
    // Only moving units, each once, and some; never with Assault Movement.
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r3'] })).toMatch(/Choose which of the moving units/);
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true, dtUnits: [] })).toMatch(/Choose which of the moving units/);
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r1', 'r1'] })).toMatch(/Choose which of the moving units/);
    expect(why(engine, state, { units: ['r1', 'r2'], dtUnits: ['r1'] })).toMatch(/Choose which of the moving units/);
    expect(why(engine, state, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r1'], assault: true })).toMatch(/exclusive/);
  });

  it('naming every unit is the whole stack Double Timing', () => {
    const { engine, state } = game([...MMG_SQUAD, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zF5' }]);
    const s = act(engine, state, { type: 'move.start', units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r2', 'r1'] }).state;
    expect(ms(s).doubleTime).toBe(true);
    expect(ms(s).dtUnits).toBeUndefined();
  });

  it('cancelled, nobody is CX; into the next Russian MPh the CX unit may not Double Time, the other may', () => {
    const { engine, state } = game([...MMG_SQUAD, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zF5' }]);
    const started = act(engine, state, { type: 'move.start', units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r1'] }).state;
    const cancelled = act(engine, started, { type: 'move.cancel' }).state;
    expect([cancelled.pieces['r1']!.tags['cx'], cancelled.pieces['r2']!.tags['cx']]).toEqual([undefined, undefined]);

    let s = act(engine, started, { type: 'move.step', to: 'zF4' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.end' }).state;
    // On to the Russians' next MPh.
    for (let i = 0; i < 200 && !(s.attacker === 'ru' && s.phase === 'MPh' && s.turn > state.turn); i++) {
      const d = engine.currentDecision(s)!;
      const l = engine.legalActions(s, d.owner);
      s = engine.submit(s, l.find((a) => a.type === 'defPass') ?? l.find((a) => a.type === 'move.end') ?? l.find((a) => a.type === 'endPhase') ?? l[0]!).state;
    }
    expect([s.attacker, s.phase]).toEqual(['ru', 'MPh']);
    expect(s.pieces['r1']!.tags['cx']).toBeUndefined();
    expect(why(engine, s, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r1'] })).toMatch(/r1 cannot Double Time/);
    expect(why(engine, s, { units: ['r1', 'r2'], doubleTime: true, dtUnits: ['r2'] })).toBeNull();
    s = act(engine, s, { type: 'move.start', units: ['r1', 'r2'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zF3' }).state;
    expect(s.pieces['r1']!.loc).toMatchObject({ hex: 'zF3' });
  });
});
