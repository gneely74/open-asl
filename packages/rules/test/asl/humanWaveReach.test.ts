import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { aslCoreModules, humanWaveState, hwCandidates, piecesModule, turnModule } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { slow } from '../../../../testing/slow';
import { act, makeEngine, RU_VS_GE, type PieceSpec } from '../fixtures';

/*
 * Every decision of a Human Wave can be answered from `legal()` alone (ASLRB A25.23-A25.234, D14.31, D14.32): the
 * declaration, each unit's step, a SW dropped during an Impulse, and the DEFENDER's First Fire windows at each HW Location,
 * taken in any order he picks (`hw.window`). A player choosing among the listed actions at random always brings the wave
 * to its end and the game to the next Player Turn: no decision is left with nothing to answer it, and switching windows
 * cannot go round in circles.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const CHAIN: PieceSpec[] = [
  { id: 'l', def: 'ru.L81', side: 'ru', hex: 'uE4' },
  { id: 'a1', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'a2', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'lmg', def: 'ru.LMG', side: 'ru', heldBy: 'a2' },
  { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'b2', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'c1', def: 'ru.447', side: 'ru', hex: 'uE5' },
  { id: 'c2', def: 'ru.447', side: 'ru', hex: 'uE5' },
];
const GERMANS: PieceSpec[] = [
  { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uI4' },
  { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g1' },
  { id: 'gl', def: 'ge.L81', side: 'ge', hex: 'uI4' },
  { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uJ6' },
];

/** A small seeded generator (mulberry32), so a failing seed replays. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('A Human Wave answered from legal() alone (A25.23, D14.32)', () => {
  it(
    'declared, then every decision picked at random from the listed actions: the wave ends, its MPh ends, the next Player Turn begins',
    { timeout: slow(60_000) },
    () => {
      const seen = new Set<string>();
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const { engine, state } = makeEngine({ board: 'u', scenario: { ...RU_VS_GE, turns: 3 }, modules: ASL, startPhase: 'MPh', seed: `hw-reach-${seed}`, pieces: [...CHAIN, ...GERMANS] });
        const decl = hwCandidates(engine.env(state), 'ru');
        expect(decl.length, `seed ${seed}`).toBeGreaterThan(0);
        const r = rng(seed);
        let s: GameState = act(engine, state, { type: 'hw.declare', ...decl[Math.floor(r() * decl.length)]! }).state;
        let waveOver = -1;
        let i = 0;
        for (; i < 3000 && !(s.attacker === 'ge' && s.phase === 'MPh') && !s.result; i++) {
          if (waveOver < 0 && !humanWaveState(engine.env(s))) waveOver = i;
          const d = engine.currentDecision(s);
          expect(d, `seed ${seed}: no decision at step ${i}`).toBeTruthy();
          const legal = engine.legalActions(s, d!.owner);
          expect(legal.length, `seed ${seed}: nothing listed for ${d!.kind} at step ${i} (phase ${s.phase})`).toBeGreaterThan(0);
          for (const a of legal) if (a.type.startsWith('hw.')) seen.add(a.type);
          // While the wave lasts its own actions are weighted up, so its windows and drops come up; else any listed action.
          const hw = legal.filter((a) => a.type.startsWith('hw.'));
          const pool = hw.length && r() < 0.7 ? hw : legal;
          const pick = pool[Math.floor(r() * pool.length)]! as Action;
          s = act(engine, s, pick).state;
        }
        expect(waveOver, `seed ${seed}: the Human Wave never ended`).toBeGreaterThanOrEqual(0);
        expect(s.attacker === 'ge' || !!s.result, `seed ${seed}: stuck in ${s.phase} after ${i} actions`).toBe(true);
        expect(s.ext['asl.humanWave']).toBeUndefined();
      }
      // The wave's own decisions were all offered somewhere in these games.
      expect([...seen].sort()).toEqual(['hw.drop', 'hw.step', 'hw.window']);
    },
  );
});
