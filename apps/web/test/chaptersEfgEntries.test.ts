import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_CHAPTERS_EFG_SCENARIO, newGame } from '@asl/content';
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
import { hexEfgEntries } from '../src/game/chaptersEfgEntries';

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

function checkOf(engine: Engine, state: GameState) {
  const d = engine.currentDecision(state);
  return (a: Record<string, unknown>) => {
    if (!d) return 'No active decision';
    return engine.validate(state, { ...a, side: d.owner, decisionId: d.id } as Action);
  };
}

describe('chaptersEfgEntries (Full ASL Chapters E, F & G UI models)', () => {
  it('initializes T23 Chapters E, F & G sandbox cleanly', () => {
    const { state } = newGame(ASL_TESTBED_CHAPTERS_EFG_SCENARIO, 'chapters-efg-ui-seed');
    const defs = Object.values(state.pieces).map((p) => p.defId);
    expect(defs).toContain('ge.pzivf2');
    expect(defs).toContain('ru.T34M41');
  });

  it('offers Night (E1) and Ski Troops (E4) wheel entries when night & ground snow SSRs are active', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      startPhase: 'MPh',
      scenario: {
        firstSide: 'ge',
        sides: [
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
        ],
        ssr: [
          { module: 'night', params: { nvr: 4 }, text: 'Night' },
          { module: 'weather-e', params: { ground: 'groundSnow' }, text: 'Ground Snow' },
        ],
      },
      pieces: [
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'yM5' },
        { id: 'l1', def: 'ge.L91', side: 'ge', hex: 'yM5' },
      ],
    });

    const env = engine.env(state);
    const entries = hexEfgEntries(env, 'yM5', 'ge', 'MPh', moveState(env), checkOf(engine, state));
    const labels = entries.map((e) => e.label);

    expect(labels).toContain('Night (E1)…');
    expect(labels.some((l) => l.startsWith('Don Skis:'))).toBe(true);
  });

  it('offers Japanese TH Hero creation (G1.42) when Japanese infantry faces an enemy AFV', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      startPhase: 'MPh',
      scenario: {
        firstSide: 'ja',
        sides: [
          { side: 'ja', name: 'Japanese', nationality: 'ja', elr: 4 },
          { side: 'am', name: 'American', nationality: 'am', elr: 4 },
        ],
      },
      pieces: [
        { id: 'jp1', def: 'ja.447', side: 'ja', hex: 'yM5' },
        { id: 'sherman', def: 'ge.pzivf2', side: 'am', hex: 'yM7', tags: { vca: 4, ca: 4 } },
      ],
    });

    const env = engine.env(state);
    const entries = hexEfgEntries(env, 'yM5', 'ja', 'MPh', moveState(env), checkOf(engine, state));
    expect(entries.some((e) => e.label.startsWith('Create TH Hero vs'))).toBe(true);
  });
});
