import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { RU_VS_GE, act, makeEngine } from './fixtures';

/*
 * A HS that fires its SW forfeits its own FP "for the current and any remaining fire phases in that Player Turn (except for
 * SFF, FPF, and Final Fire vs adjacent units)" (SK1 4.0, ASLRB A7.352-.353). Having used its LMG in Defensive First Fire it
 * "can use its LMG or its inherent FP in Subsequent First Fire" (Q&A to A7.353 & A8.31): its own FP then is Subsequent First
 * Fire, halved, and the HS flips to Final Fire.
 *
 * A German 2-3-8 HS with a LMG in zK5; a Russian squad walks zI4 -> zJ4 (2 hexes) -> zK4 (adjacent).
 */
function setup() {
  return makeEngine({
    board: 'z',
    scenario: RU_VS_GE,
    startPhase: 'MPh',
    // The LMG: 6+5 (colored 5 > ROF 1: lost; 11 < its B#), no effect. Every later roll 6+5: no effect, no cowering.
    dice: Array.from({ length: 60 }, (_, i) => (i % 2 ? 5 : 6)),
    pieces: [
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI4' },
      { id: 'hs', def: 'ge.237', side: 'ge', hex: 'zK5' },
      { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'hs' },
    ],
  });
}
const why = (engine: Engine, s: GameState, decl: Record<string, unknown>) =>
  engine.validate(s, { type: 'defFire', decl, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);

describe('a HS that fired its LMG in First Fire may Subsequent First Fire with its own FP (Q&A to A7.353 & A8.31)', () => {
  it('is asked, fires its own FP halved as SFF, flips to Final Fire; next Player Turn it is clear', () => {
    const { engine, state } = setup();
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ4' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zJ4' } }).state;
    expect(s.pieces['hs']!.tags['ownFpForfeit']).toBe(true);
    expect(s.pieces['lmg']!.tags['fire']).toBe('first');
    // Done with this hex; the squad moves on, adjacent.
    if (engine.currentDecision(s)!.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.step', to: 'zK4' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    // Its own FP and the LMG together: never (A7.353). Its own FP alone: Subsequent First Fire.
    expect(why(engine, s, { units: ['hs'], sw: ['lmg'], target: 'zK4' })).not.toBeNull();
    expect(why(engine, s, { units: ['hs'], sw: [], target: 'zK4' })).toBeNull();
    const offered = engine.legalActions(s, 'ge').filter((a) => a.type === 'defFire') as unknown as { decl: { units: string[] } }[];
    expect(offered.some((a) => a.decl.units.includes('hs'))).toBe(true);
    const r = act(engine, s, { type: 'defFire', decl: { units: ['hs'], sw: [], target: 'zK4' } });
    const atk = r.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { attack: { mode: string }; fp: number };
    expect(atk.attack.mode).toBe('subsequentFirst');
    // 2 FP, x2 Point Blank Fire, halved for Subsequent First Fire.
    expect(atk.fp).toBe(2);
    s = r.state;
    expect(s.pieces['hs']!.tags['fire']).toBe('final');

    for (let i = 0; i < 60 && !(s.attacker === 'ge' && s.phase === 'PFPh'); i++) {
      const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = engine.submit(s, l.find((a) => a.type === 'defPass') ?? l.find((a) => a.type === 'move.end') ?? l.find((a) => a.type === 'endPhase') ?? l[0]!).state;
    }
    expect([s.attacker, s.phase]).toEqual(['ge', 'PFPh']);
    expect([s.pieces['hs']!.tags['fire'], s.pieces['hs']!.tags['ownFpForfeit'], s.pieces['lmg']!.tags['fire']]).toEqual([undefined, undefined, undefined]);
  });
});
