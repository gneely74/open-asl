import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { TAG_LIFECYCLE, aslCoreModules, humanWaveState, hwGrains, piecesModule, turnModule } from '../../src';
import { isLax } from '../../src/asl/stealth';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, RU_VS_GE, type PieceSpec } from '../fixtures';

/*
 * The Human Wave across turns (ASLRB A25.23, A25.2321, A25.234): declared in the Russian MPh, played out of MF, then the
 * rest of that Player Turn (its +1 Morale and Lax last it), the German Player Turn and the next Russian MPh. Nothing it set
 * outlives its Player Turn: the units move, fire and are fired at normally.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const CHAIN: PieceSpec[] = [
  { id: 'l', def: 'ru.L81', side: 'ru', hex: 'uE4' },
  { id: 'a1', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'a2', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'b2', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'c1', def: 'ru.447', side: 'ru', hex: 'uE5' },
  { id: 'c2', def: 'ru.447', side: 'ru', hex: 'uE5' },
];
const UNITS = CHAIN.map((p) => p.id).sort();

/** Ends phases (passing every interrupt) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string) {
  let s = s0;
  for (let i = 0; i < 600 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.volBreakDone' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('move') && !x.type.startsWith('hw.') && !x.type.startsWith('advance.') && !x.type.startsWith('rout.volBreak') && x.type !== 'defFire') ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('A25.23 across turns', () => {
  it('the Human Wave played out, then the rest of the Player Turn, the German turn and the next Russian MPh: no tag or record left, the units act', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: { ...RU_VS_GE, turns: 3 },
      modules: ASL,
      startPhase: 'MPh',
      seed: 'hw-turns',
      pieces: [...CHAIN, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uI9' }],
    });
    const grain = hwGrains(engine.env(state), UNITS, 'uI9')[0]!;
    let s = act(engine, state, { type: 'hw.declare', leader: 'l', units: UNITS, target: 'uI9', grain }).state;
    // Each unit takes its first option every Impulse; the German passes his windows (and fires any mandatory TPBF).
    for (let i = 0; i < 200 && humanWaveState(engine.env(s)); i++) {
      const d = engine.currentDecision(s)!;
      if (d.owner === 'ge') {
        const legal = engine.legalActions(s, 'ge');
        s = act(engine, s, d.kind === 'mandatoryTpbf' ? legal.find((x) => x.type === 'tpbf.fire')! : legal.find((x) => x.type === 'defPass') ?? legal[0]!).state;
        continue;
      }
      const steps = engine.legalActions(s, 'ru', ['hw.step']);
      s = act(engine, s, steps[0] ?? engine.legalActions(s, d.owner)[0]!).state;
    }
    expect(humanWaveState(engine.env(s))).toBeUndefined();
    const live = UNITS.filter((u) => s.pieces[u]?.loc.kind === 'hex' && !s.pieces[u]!.tags['broken']);
    expect(live.length).toBeGreaterThan(0);
    const u = live[0]!;
    // The rest of the Player Turn: +1 Morale unless broken, and Lax (A25.23); no longer a HW Unit (pins again).
    s = until(engine, s, 'AFPh', 'ru');
    expect(s.pieces[u]!.tags['humanWave']).toBe('ended');
    expect(s.pieces[u]!.tags['hwRange']).toBeUndefined();
    expect(engine.env(s).query('unit.morale', { unit: u }, 0)).toBe(u === 'l' ? 9 : 8);
    expect(isLax(engine.env(s), s.pieces[u]!)).toBe(true);
    // The German Player Turn: all of it gone; the German fires at them as at any unit.
    s = until(engine, s, 'PFPh', 'ge');
    for (const id of UNITS) if (s.pieces[id]) {
      expect(s.pieces[id]!.tags['humanWave'], id).toBeUndefined();
      expect(s.pieces[id]!.tags['hwRange'], id).toBeUndefined();
    }
    expect(s.ext['asl.humanWave']).toBeUndefined();
    expect(engine.env(s).query('unit.morale', { unit: u }, 0)).toBe(u === 'l' ? 8 : 7);
    expect(isLax(engine.env(s), s.pieces[u]!)).toBe(false);
    // The next Russian MPh: the units move as any other, and may take part in a new Human Wave.
    s = until(engine, s, 'MPh', 'ru');
    const fresh = UNITS.filter((id) => s.pieces[id]?.loc.kind === 'hex' && !s.pieces[id]!.tags['broken'] && !s.pieces[id]!.tags['pinned']);
    const d = engine.currentDecision(s)!;
    expect(engine.validate(s, { type: 'move.start', units: [fresh[0]!], side: 'ru', decisionId: d.id } as Action)).toBeNull();
    // Both tags are listed, lasting no longer than the Player Turn.
    expect(TAG_LIFECYCLE['humanWave']).toBe('playerTurn');
    expect(TAG_LIFECYCLE['hwRange']).toBe('playerTurn');
  });
});
