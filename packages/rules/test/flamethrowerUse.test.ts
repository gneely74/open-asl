import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { simpleDeclarations, type FireDeclaration, type FireMode } from '../src/sk1/fire';
import { sk2CoreModules } from '../src/sk2';
import { sk3CoreModules } from '../src/sk3';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';

/*
 * The Flamethrower's line of fire and its use per Player Turn (ASLRB A22.32, A22.3; SK4 4.2 is silent on both):
 *  - "a FT ... cannot attack at Long Range if the LOS is obstructed" (A22.32): a LOS Hindrance in a hex between the firer
 *    and the target voids a Long Range FT attack. The LOS is checked only once the attack is declared (A6.11; SK1 3.2), so,
 *    as for a blocked LOS, the FT has fired for all purposes and its DR is still made for its X#;
 *  - "A unit may only use one FT/DC in a Player Turn" (A22.3; Q&A to A22.3: a FT and a DC, no): a unit that fired a FT or
 *    attempted to Place a DC uses no other FT or DC that Player Turn; the same FT may fire again (Defensive First Fire, then
 *    Final Fire at an adjacent hex, A8.4).
 */

const extra = [...sk2CoreModules, ...sk3CoreModules];
const ev = (r: { events: { type: string; payload: unknown }[] }, type: string) => r.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);
const illegal = (engine: Engine, s: GameState, decl: FireDeclaration, mode: FireMode, side = 'ge') => engine.env(s).query('fire.illegal', { decl, mode, side }, null);
/** Play on, every side choosing to end its phase or pass, until `until` holds. */
function playUntil(engine: Engine, state: GameState, until: (s: GameState) => boolean, steps = 200): GameState {
  let s = state;
  for (let i = 0; i < steps && !until(s); i++) {
    const d = engine.currentDecision(s)!;
    const options = engine.legalActions(s, d.owner);
    s = engine.submit(s, options.find((x) => x.type === 'endPhase') ?? options.find((x) => x.type === 'defPass') ?? options.find((x) => x.type === 'move.end') ?? options[0]!).state;
  }
  return s;
}

describe('no FT Long Range attack through an obstructed LOS (ASLRB A22.32)', () => {
  /** German PFPh: an elite crew (X# 10) with a FT in yM8, Russians in yM6; `between` is yM7's terrain. */
  const game = (terrain: Record<string, string>, dice: number[], more: PieceSpec[] = []) =>
    makeEngine({
      terrain: Object.fromEntries(Object.entries(terrain).map(([h, t]) => [h, { terrain: t }])) as never,
      pieces: [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'yM6' }, { id: 'sq', def: 'ge.228c', side: 'ge', hex: 'yM8' }, { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'sq' }, ...more],
      scenario: { ...RU_VS_GE, firstSide: 'ge' },
      extra,
      startPhase: 'PFPh',
      dice,
    });
  const fire = (engine: Engine, s: GameState, vsVehicle?: string) => act(engine, s, { type: 'fire', decl: { units: [], sw: ['ft'], target: 'yM6', ...(vsVehicle ? { vsVehicle } : {}) } });

  it('an orchard between: declared, then no attack; the FT has fired and its DR is made for its X#', () => {
    const { engine, state } = game({ yM7: 'orchard' }, [2, 3]);
    // Declared as any attack (no LOS check before it, A6.11).
    expect(illegal(engine, state, { units: [], sw: ['ft'], target: 'yM6' }, 'prep')).toBeNull();
    const r = fire(engine, state);
    expect(ev(r, 'sk1.fire.attack')).toEqual([]);
    expect(ev(r, 'sk1.fire.noLos')[0]).toMatchObject({ attack: { parts: ['ft'] }, obstructed: true, dr: [2, 3] });
    expect(ev(r, 'sk1.fire.result')).toEqual([]);
    expect(r.state.pieces['ft']!.tags['fire']).toBe('prep');
    expect(r.state.pieces['r']!.tags['broken']).toBeUndefined();
    // An Original DR ≥ its X# still removes it.
    const x = game({ yM7: 'orchard' }, [5, 5]);
    expect(fire(x.engine, x.state).state.pieces['ft']!.loc.kind).toBe('eliminated');
  });

  it('a wreck between obstructs it too (a vehicle or wreck Hindrance, SK4 7.4.1)', () => {
    const { engine, state } = game({}, [2, 3], [{ id: 'w', def: 'ru.T34M43', side: 'ru', hex: 'yM7', tags: { vca: 0, ca: 0, wreck: true } }]);
    expect(ev(fire(engine, state), 'sk1.fire.noLos')[0]).toMatchObject({ obstructed: true });
  });

  it('a clear LOS: the Long Range attack at 12 FP; a Hindrance in the target hex itself obstructs nothing between', () => {
    for (const terrain of [{}, { yM6: 'orchard' }] as Record<string, string>[]) {
      const { engine, state } = game(terrain, [2, 3, 6, 6]);
      const r = fire(engine, state);
      expect(ev(r, 'sk1.fire.noLos'), JSON.stringify(terrain)).toEqual([]);
      expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 12 });
    }
  });

  it('at Normal Range a Hindrance changes nothing but the DRM', () => {
    const { engine, state } = makeEngine({
      terrain: { yM6: { terrain: 'orchard' } } as never,
      pieces: [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'yM6' }, { id: 'sq', def: 'ge.228c', side: 'ge', hex: 'yM7' }, { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'sq' }],
      scenario: { ...RU_VS_GE, firstSide: 'ge' },
      extra,
      startPhase: 'PFPh',
      dice: [2, 3, 6, 6],
    });
    const r = act(engine, state, { type: 'fire', decl: { units: [], sw: ['ft'], target: 'yM6' } });
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 24 });
  });

  it('a FT predesignating an AFV at Long Range: no To Kill attempt through an orchard', () => {
    const { engine, state } = game({ yM7: 'orchard' }, [2, 3], [{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yM6', tags: { vca: 0, ca: 0 } }]);
    const r = fire(engine, state, 't34');
    expect(ev(r, 'sk3.toKill')).toEqual([]);
    expect(ev(r, 'sk1.fire.noLos')[0]).toMatchObject({ obstructed: true, dr: [2, 3] });
    expect(r.state.pieces['t34']!.tags['wreck']).toBeUndefined();
    expect(r.state.pieces['ft']!.tags['fire']).toBe('prep');
    // Through a clear LOS it rolls (TK 4 at Long Range; DR 2+1 = 3 kills).
    const clear = game({}, [2, 1], [{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yM6', tags: { vca: 0, ca: 0 } }]);
    expect(ev(fire(clear.engine, clear.state, 't34'), 'sk3.toKill')[0]).toMatchObject({ result: 'kill' });
  });

  it('asked with its own hex as a stand-in target, a FT that has fired is refused for having fired, not for the hex', () => {
    // A menu asks this before any target is picked: the fired reason must come before the own-hex one.
    const { engine, state } = game({}, [2, 3, 6, 6]);
    expect(illegal(engine, state, { units: [], sw: ['ft'], target: 'yM8' }, 'prep')).toMatch(/own hex/);
    const after = fire(engine, state).state;
    expect(illegal(engine, after, { units: [], sw: ['ft'], target: 'yM8' }, 'prep')).toBe('ft has already fired this Player Turn');
  });
});

describe('a unit may only use one FT/DC in a Player Turn (ASLRB A22.3)', () => {
  /** Russian MPh: a Russian squad in zI4 moving toward a German crew in zK5 holding two FT. */
  const dff = (dice: number[]) =>
    makeEngine({
      board: 'z',
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      dice,
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI4' },
        { id: 'g1', def: 'ge.228c', side: 'ge', hex: 'zK5' },
        { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'g1' },
        { id: 'ft2', def: 'ge.FT', side: 'ge', heldBy: 'g1' },
      ],
    });

  it('a FT fired in Defensive First Fire is its holder\'s one FT/DC of the Player Turn', () => {
    const { engine, state } = dff([4, 3, 6, 6, 6, 6]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ4' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['ft'], target: 'zJ4' } }).state;
    expect(s.pieces['g1']!.tags['ftDcUsed']).toBe('ft');
    expect(s.pieces['ft']!.tags['fire']).toBe('first');
  });

  it('in the DFPh the FT that First Fired may Final Fire at an adjacent hex; the second FT may not fire, nor is it offered', () => {
    const { engine, state } = makeEngine({
      board: 'z',
      scenario: RU_VS_GE,
      startPhase: 'DFPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK4' },
        { id: 'g1', def: 'ge.228c', side: 'ge', hex: 'zK5', tags: { ftDcUsed: 'ft' } },
        { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'g1', tags: { fire: 'first' } },
        { id: 'ft2', def: 'ge.FT', side: 'ge', heldBy: 'g1' },
      ],
    });
    expect(illegal(engine, state, { units: [], sw: ['ft'], target: 'zK4' }, 'final')).toBeNull();
    expect(illegal(engine, state, { units: [], sw: ['ft2'], target: 'zK4' }, 'final')).toMatch(/g1 already used ft this Player Turn: a unit may use only one FT\/DC in a Player Turn \(ASLRB A22\.3\)/);
    // What the player and the computer opponent are offered: the FT that fired, never the second.
    const offered = simpleDeclarations(engine.env(state), 'ge', ['zK4'], 'final');
    expect(offered.some((d) => d.sw.includes('ft2'))).toBe(false);
    expect(offered.some((d) => d.sw.includes('ft'))).toBe(true);
    // Without the record both are open.
    const fresh = makeEngine({
      board: 'z',
      scenario: RU_VS_GE,
      startPhase: 'DFPh',
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK4' },
        { id: 'g1', def: 'ge.228c', side: 'ge', hex: 'zK5' },
        { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'g1' },
        { id: 'ft2', def: 'ge.FT', side: 'ge', heldBy: 'g1' },
      ],
    });
    expect(illegal(fresh.engine, fresh.state, { units: [], sw: ['ft2'], target: 'zK4' }, 'final')).toBeNull();
  });

  /** German MPh: a German squad (no smoke grenades) in yM7 holding a FT and a DC, Russians in yM5. */
  const dcGame = (dice: number[], tags: Record<string, string> = {}) =>
    makeEngine({
      scenario: { ...RU_VS_GE, firstSide: 'ge' },
      extra,
      startPhase: 'MPh',
      dice,
      pieces: [
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'yM5' },
        { id: 'sq', def: 'ge.447', side: 'ge', hex: 'yM7', tags },
        { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'sq' },
        { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'sq' },
      ],
    });

  it('a squad that attempted to Place its DC may not fire its FT in the AFPh, nor is the FT offered', () => {
    const { engine, state } = dcGame(Array(40).fill(6));
    let s = act(engine, state, { type: 'move.start', units: ['sq'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'yM6' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.placeDc', dc: 'dc', target: 'yM5' }).state;
    expect(s.pieces['sq']!.tags['ftDcUsed']).toBe('dc');
    s = playUntil(engine, s, (x) => x.phase === 'AFPh');
    expect(s.phase).toBe('AFPh');
    // The DC's 30 FP attack (DR 12) left the Russians in yM5.
    expect(s.pieces['r']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(illegal(engine, s, { units: [], sw: ['ft'], target: 'yM5' }, 'advancing')).toMatch(/already used dc this Player Turn: a unit may use only one FT\/DC in a Player Turn \(ASLRB A22\.3\)/);
    expect(simpleDeclarations(engine.env(s), 'ge', ['yM5'], 'advancing').some((d) => d.sw.includes('ft'))).toBe(false);
    // Its own FP is still offered.
    expect(simpleDeclarations(engine.env(s), 'ge', ['yM5'], 'advancing').some((d) => d.units.includes('sq'))).toBe(true);
  });

  it('a squad that fired its FT may not Place a DC, nor is the placement offered among what it may still do', () => {
    const { engine, state } = dcGame([], { ftDcUsed: 'ft' });
    let s = act(engine, state, { type: 'move.start', units: ['sq'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'yM6' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    const d = engine.currentDecision(s)!;
    expect(engine.validate(s, { type: 'move.placeDc', dc: 'dc', target: 'yM5', side: 'ge', decisionId: d.id } as never)).toMatch(/already used ft this Player Turn: a unit may use only one FT\/DC in a Player Turn \(ASLRB A22\.3\)/);
    expect(engine.env(s).query('move.moreToDo', {}, false)).toBe(false);
    // Without the FT used, the same placement is open.
    const fresh = dcGame([]);
    let f = act(fresh.engine, fresh.state, { type: 'move.start', units: ['sq'] }).state;
    f = act(fresh.engine, f, { type: 'move.step', to: 'yM6' }).state;
    while (fresh.engine.currentDecision(f)?.kind === 'firstFire') f = act(fresh.engine, f, { type: 'defPass' }).state;
    expect(fresh.engine.validate(f, { type: 'move.placeDc', dc: 'dc', target: 'yM5', side: 'ge', decisionId: fresh.engine.currentDecision(f)!.id } as never)).toBeNull();
    expect(fresh.engine.env(f).query('move.moreToDo', {}, false)).toBe(true);
  });

  it('across the turn: the record is gone when the next Player Turn begins, and the squad fires its FT then', () => {
    const { engine, state } = dcGame(Array(80).fill(6));
    let s = act(engine, state, { type: 'move.start', units: ['sq'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'yM6' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.placeDc', dc: 'dc', target: 'yM5' }).state;
    s = playUntil(engine, s, (x) => x.attacker === 'ru' && x.phase === 'RPh');
    expect([s.attacker, s.phase]).toEqual(['ru', 'RPh']);
    expect(s.pieces['sq']!.tags['ftDcUsed']).toBeUndefined();
    // In the Russian Player Turn the squad may First Fire its FT at an adjacent hex.
    expect(s.pieces['sq']!.loc).toEqual({ kind: 'hex', hex: 'yM6' });
    expect(s.pieces['ft']!.loc).toEqual({ kind: 'held', by: 'sq' });
    expect(s.pieces['r']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(illegal(engine, s, { units: [], sw: ['ft'], target: 'yM5' }, 'first', 'ge')).toBeNull();
  });
});
