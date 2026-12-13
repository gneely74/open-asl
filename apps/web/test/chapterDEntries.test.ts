import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_CHAPTER_D_SCENARIO, newGame } from '@asl/content';
import {
  aslCoreModules,
  moveState,
  piecesModule,
  sk1CoreModules,
  sk2CoreModules,
  sk3CoreModules,
  turnModule,
} from '@asl/rules';
import { makeEngine } from '../../../packages/rules/test/fixtures';
import { firstFireChapterDEntries, hexVehicleChapterDEntries, movingVehicleChapterDEntries } from '../src/game/chapterDEntries';

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

function doAct(engine: Engine, state: GameState, action: Record<string, unknown>): GameState {
  const d = engine.currentDecision(state);
  expect(d, `no active decision before ${String(action['type'])}`).toBeTruthy();
  return engine.submit(state, { ...action, side: d!.owner, decisionId: d!.id } as Action).state;
}

function checkOf(engine: Engine, state: GameState) {
  const d = engine.currentDecision(state);
  return (a: Record<string, unknown>) => {
    if (!d) return 'No active decision';
    return engine.validate(state, { ...a, side: d.owner, decisionId: d.id } as Action);
  };
}

describe('chapterDEntries (Full ASL Chapter D UI models)', () => {
  it('initializes T21 Chapter D sandbox cleanly with Russian and German armor', () => {
    const { state } = newGame(ASL_TESTBED_CHAPTER_D_SCENARIO, 'chapter-d-ui-seed');
    const defs = Object.values(state.pieces).map((p) => p.defId);
    expect(defs).toContain('ru.T34M41');
    expect(defs).toContain('ge.pzivf2');
    expect(defs).toContain('ge.psw2341');
    expect(defs).toContain('ru.AT45L');
  });

  it('exposes hex vehicle entries in MPh (Crew/Abandon, Armored Assault, PRC & Towing, Platoon Move)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      modules: ASL,
      startPhase: 'MPh',
      scenario: {
        firstSide: 'ru',
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
        ],
      },
      pieces: [
        { id: 't34a', def: 'ru.T34M41', side: 'ru', hex: 'uI5', tags: { vca: 1, ca: 1 } },
        { id: 't34b', def: 'ru.T34M41', side: 'ru', hex: 'uI6', tags: { vca: 1, ca: 1 } },
        { id: 'sq1', def: 'ru.447', side: 'ru', hex: 'uI5' },
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uM5', tags: { vca: 4, ca: 4 } },
      ],
    });

    const env = engine.env(state);
    const entries = hexVehicleChapterDEntries(env, 'uI5', 'ru', 'MPh', moveState(env), checkOf(engine, state));
    const labels = entries.map((e) => e.label);

    expect(labels).toContain('Crew / Abandon AFV…');
    expect(labels).toContain('Armored Assault…');
    expect(labels).toContain('PRC & Towing…');
    expect(labels.some((l) => l.startsWith('Platoon Move'))).toBe(true);
  });

  it('offers ESB on the moving vehicle hex and Motion Attempt / Gun Duel during firstFire', () => {
    const { engine, state: s0 } = makeEngine({
      modules: ASL,
      startPhase: 'MPh',
      dice: [2, 2],
      scenario: {
        firstSide: 'ru',
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
        ],
      },
      pieces: [
        { id: 't34a', def: 'ru.T34M41', side: 'ru', hex: 'yM5', tags: { vca: 1, ca: 1 } },
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'yM7', tags: { vca: 4, ca: 4 } },
      ],
    });

    const s1 = doAct(engine, s0, { type: 'vmove.start', vehicle: 't34a' });
    // During German firstFire window, German PzIV in yM7 gets Motion Attempt and Gun Duel
    const dffEnv = engine.env(s1);
    const dffEntries = firstFireChapterDEntries(dffEnv, 'yM7', 'ge', moveState(dffEnv), checkOf(engine, s1));
    const dffLabels = dffEntries.map((e) => e.label);
    expect(dffLabels.some((l) => l.startsWith('Motion Attempt (D2.401)'))).toBe(true);
    expect(dffLabels.some((l) => l.startsWith('Gun Duel:'))).toBe(true);

    // Pass firstFire to return to moving Russian T-34 and verify ESB options
    let s2 = s1;
    while (engine.currentDecision(s2)?.owner === 'ge') {
      s2 = doAct(engine, s2, { type: 'defPass' });
    }
    const moveEnv = engine.env(s2);
    const ownHexEntries = movingVehicleChapterDEntries(moveEnv, moveState(moveEnv), 'yM5', checkOf(engine, s2));
    const esb = ownHexEntries.find((e) => e.label === 'ESB (Extra MP)…');
    expect(esb).toBeDefined();
    expect('items' in esb! && esb.items.length).toBe(3);
  });
});
