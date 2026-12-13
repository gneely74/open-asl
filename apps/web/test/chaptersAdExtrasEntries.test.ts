import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_CHAPTERS_AD_SCENARIO, newGame } from '@asl/content';
import {
  CYCLE_TAG,
  MOUNTED_TAG,
  aslCoreModules,
  moveState,
  piecesModule,
  sk1CoreModules,
  sk2CoreModules,
  sk3CoreModules,
  turnModule,
} from '@asl/rules';
import { makeEngine } from '../../../packages/rules/test/fixtures';
import { hexAdExtrasEntries, movingVehicleAdExtrasEntries } from '../src/game/chaptersAdExtrasEntries';

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

function checkOf(engine: Engine, state: GameState) {
  const d = engine.currentDecision(state);
  return (a: Record<string, unknown>) => {
    if (!d) return 'No active decision';
    return engine.validate(state, { ...a, side: d.owner, decisionId: d.id } as Action);
  };
}

describe('chaptersAdExtrasEntries (Full ASL Chapters A–D completion UI models)', () => {
  it('initializes T22 Chapters A–D Complete sandbox cleanly', () => {
    const { state } = newGame(ASL_TESTBED_CHAPTERS_AD_SCENARIO, 'chapters-ad-ui-seed');
    const defs = Object.values(state.pieces).map((p) => p.defId);
    expect(defs).toContain('ge.pzivf2');
    expect(defs).toContain('ru.T34M41');
    expect(defs).toContain('ge.PSK');
  });

  it('offers Cavalry (A13), ATMM (C13.7), and Cycle Dismount (D15) in hex wheel during MPh', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      startPhase: 'MPh',
      scenario: {
        date: 'July 1944',
        firstSide: 'ge',
        sides: [
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
        ],
      },
      pieces: [
        { id: 'cav1', def: 'ge.467', side: 'ge', hex: 'yM5', tags: { [MOUNTED_TAG]: true } },
        { id: 'cyc1', def: 'ge.467', side: 'ge', hex: 'yM5', tags: { [CYCLE_TAG]: 'motorcycle' } },
        { id: 't34', def: 'ru.T34M41', side: 'ru', hex: 'yM5', tags: { vca: 1, ca: 1 } },
      ],
    });

    const env = engine.env(state);
    const entries = hexAdExtrasEntries(env, 'yM5', 'ge', 'MPh', moveState(env), checkOf(engine, state));
    const labels = entries.map((e) => e.label);

    expect(labels).toContain('Cavalry (A13)…');
    expect(labels.some((l) => l.startsWith('ATMM vs'))).toBe(true);
    expect(labels.some((l) => l.startsWith('Dismount Motorcycle:'))).toBe(true);
  });

  it('offers Ram (D7.3) when a moving AFV shares a hex with an enemy vehicle', () => {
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
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'yM5', tags: { vca: 4, ca: 4 } },
      ],
    });

    const d0 = engine.currentDecision(s0)!;
    let s = engine.submit(s0, { type: 'vmove.start', vehicle: 't34a', side: d0.owner, decisionId: d0.id } as Action).state;
    while (engine.currentDecision(s)?.owner === 'ge') {
      const dg = engine.currentDecision(s)!;
      s = engine.submit(s, { type: 'defPass', side: dg.owner, decisionId: dg.id } as Action).state;
    }

    const env = engine.env(s);
    const entries = movingVehicleAdExtrasEntries(env, moveState(env), 'yM5', checkOf(engine, s));
    expect(entries.some((e) => e.label.startsWith('Ram'))).toBe(true);
  });
});
