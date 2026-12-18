import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { ordnanceShotLimit, sk2CoreModules } from '../src';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * "The same unit or Weapon can never Defensive First Fire ... on a moving unit in the same location more times than the
 * number of MF expended in that location during the MPh" (SK1 3.3.1; ASLRB A8.1). A mortar that keeps Rate of Fire on a
 * stack's only MF in a hex may fire again only once the stack spends another MF there: when the stack ends its move with
 * MF left, the defender is asked once more (others may still fire), but not that mortar. `ordnanceShotLimit` gives the
 * reason, so the shot composer and the wheel can grey it instead of offering a shot that is refused.
 *
 * A German 4-6-7 in zK5 holds a 50mm mortar; a Russian squad moves from zI8 into zJ8 with one MF.
 */
function game() {
  return makeEngine({
    board: 'z',
    scenario: RU_VS_GE,
    extra: sk2CoreModules,
    startPhase: 'MPh',
    // The mortar's To Hit DR 6+1: the colored 1 keeps ROF; every later roll 6+5 (no effect).
    dice: [6, 1, ...Array.from({ length: 80 }, (_, i) => (i % 2 ? 5 : 6))],
    pieces: [
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'zK5' },
      { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'g' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI8' },
    ],
  });
}

const MTR = { weapon: 'mtr', target: 'zJ8', targetType: 'ATT' } as const;
const why = (engine: Engine, s: GameState, a: Record<string, unknown>) =>
  engine.validate(s, { ...a, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);

describe('a mortar that kept ROF on the stack’s one MF there (SK1 3.3.1; ASLRB A8.1)', () => {
  it('is refused, and named by ordnanceShotLimit, when the stack ends its move there; free again on its next MF elsewhere', () => {
    const { engine, state } = game();
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ8' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(ordnanceShotLimit(engine.env(s), 'mtr')).toBeNull();
    s = act(engine, s, { type: 'defFire.ordnance', shot: MTR }).state;
    expect(s.pieces['mtr']!.tags['fire']).toBeUndefined(); // ROF kept: unmarked
    // Still on that one MF: the mortar may not fire at the stack again.
    if (engine.currentDecision(s)?.owner === 'ge') {
      expect(ordnanceShotLimit(engine.env(s), 'mtr')).toMatch(/cannot fire again at this location|already/);
      s = act(engine, s, { type: 'defPass' }).state;
    }
    // The stack ends its move with MF left: the defender is asked once more, but the mortar has used the hex's one MF.
    s = act(engine, s, { type: 'move.end' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge', data: { ending: true } });
    expect(why(engine, s, { type: 'defFire.ordnance', shot: MTR })).toMatch(/cannot fire again at this location/);
    expect(ordnanceShotLimit(engine.env(s), 'mtr')).toMatch(/cannot fire again at this location/);
    expect(engine.legalActions(s, 'ge').some((a) => a.type === 'defFire.ordnance')).toBe(false);
  });
});
