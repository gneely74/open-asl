import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { sk2CoreModules } from '../src/sk2';
import { sk3CoreModules } from '../src/sk3';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * "A Motion vehicle may not fire in the PFPh; it must wait until the Movement Phase" (SK4 3.2.5), and "A vehicle that starts
 * its Player Turn in Motion may not Prep Fire and must expend MP even if it is just to stop and Delay" (SK4 3.3.2). A
 * PzKpfw IVF2 in Motion in yK5 at the start of the German Player Turn; a Russian squad in yK8.
 */
function game() {
  return makeEngine({
    scenario: { ...RU_VS_GE, firstSide: 'ge' },
    extra: [...sk2CoreModules, ...sk3CoreModules],
    startPhase: 'PFPh',
    dice: Array(200).fill(4),
    pieces: [
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'yK5', tags: { vca: 3, ca: 3, motion: true } },
      { id: 'pz.bmg', def: 'ge.pzivf2.bmg', side: 'ge', heldBy: 'pz' },
      { id: 'pz.cmg', def: 'ge.pzivf2.cmg', side: 'ge', heldBy: 'pz' },
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'yK8' },
    ],
  });
}
const why = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as never);
};
const cmgFire = { type: 'fire', decl: { units: [], sw: ['pz.cmg'], target: 'yK8' } };
/** Acts, then passes any Defensive First Fire it opens. */
function go(engine: Engine, s0: GameState, a: Record<string, unknown>): GameState {
  let s = act(engine, s0, a as never).state;
  while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
  return s;
}
const legalTypes = (engine: Engine, s: GameState) => engine.legalActions(s, engine.currentDecision(s)!.owner).map((a) => a.type);
/** Ends phases (and passes Defensive First Fire) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string): GameState {
  let s = s0;
  for (let i = 0; i < 100 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    s = act(engine, s, { type: d.kind === 'firstFire' ? 'defPass' : 'endPhase' }).state;
  }
  expect([s.phase, s.attacker]).toEqual([phase, attacker]);
  return s;
}

describe('A vehicle that starts its Player Turn in Motion (SK4 3.2.5, 3.3.2)', () => {
  it('may not Prep Fire its MGs or MA, nor end its MPh without expending MP; stopped, it fires next Player Turn', () => {
    const { engine, state } = game();
    expect(why(engine, state, cmgFire)).toMatch(/in Motion may not Prep Fire/);
    expect(why(engine, state, { type: 'fire.ordnance', shot: { weapon: 'pz', target: 'yK8', targetType: 'ITT' } })).toMatch(/in Motion may not Prep Fire/);

    let s = act(engine, state, { type: 'endPhase' }).state;
    expect(s.phase).toBe('MPh');
    expect(why(engine, s, { type: 'endPhase' })).toMatch(/is in Motion: it must expend MP/);
    expect(legalTypes(engine, s)).not.toContain('endPhase');

    s = go(engine, s, { type: 'vmove.start', vehicle: 'pz' });
    s = go(engine, s, { type: 'vmove.stop' });
    s = go(engine, s, { type: 'vmove.end' });
    expect(s.pieces['pz']!.tags['motion']).toBeFalsy();
    expect(why(engine, s, { type: 'endPhase' })).toBeNull();

    // The next German Player Turn: stopped, it Prep Fires and ends its MPh where it is.
    s = until(engine, s, 'PFPh', 'ge');
    expect(s.turn).toBe(2);
    expect(why(engine, s, cmgFire)).toBeNull();
    s = until(engine, act(engine, s, cmgFire).state, 'MPh', 'ge');
    expect(why(engine, s, { type: 'endPhase' })).toBeNull();
  });
});
