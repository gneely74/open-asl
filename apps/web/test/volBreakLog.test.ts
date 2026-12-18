import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, CZ_WINDOW, aslConcealmentModules, aslCoreModules, piecesModule, redactState, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule } from '@asl/rules';
import { makeEngine, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { describeEvents } from '../src/game/describe';

/*
 * A Voluntary Break declared ADJACENT to an enemy "?" stack (ASLRB A10.41, A12.11): every seat gets the line, the "?" named
 * as the "?" in its hex, never the unit beneath it; beside Dummies alone the refusal reads alike in both seats.
 */
const MODULES = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules];
const REAL: PieceSpec[] = [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zJ8', tags: { concealed: true } }, { id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];
const DUMMY: PieceSpec[] = [{ id: 'q1', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }, { id: 'q2', def: CZ_DEF_ID, side: 'ge', hex: 'zJ8' }];

function declare(ge: PieceSpec[]): { engine: Engine; after: GameState; steps: { before: GameState; events: LoggedEvent[] }[] } {
  const { engine, state } = makeEngine({
    board: 'z',
    scenario: { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] } as never,
    modules: MODULES,
    startPhase: 'RtPh',
    counters: { [CZ_DEF_ID]: CZ_DEF },
    terrain: { zK8: { terrain: 'woods' } },
    pieces: [{ id: 'r2', def: 'ru.447', side: 'ru', hex: 'zK9' }, { id: 'g9', def: 'ge.467', side: 'ge', hex: 'zA1' }, ...ge],
    seed: 'volBreakLog',
  });
  const d = engine.currentDecision(state)!;
  expect(d.kind).toBe('volBreak');
  const steps: { before: GameState; events: LoggedEvent[] }[] = [];
  let s = state;
  const go = (a: Record<string, unknown>) => {
    const t = engine.submit(s, { side: engine.currentDecision(s)!.owner, decisionId: engine.currentDecision(s)!.id, ...a } as Action);
    steps.push({ before: s, events: t.events as LoggedEvent[] });
    s = t.state;
  };
  go({ type: 'rout.volBreak', unit: 'r2' });
  // Broken beside the real "?", the squad is a router in its LOS: the German's Interdict window, answered "no" (A10.533).
  while (engine.currentDecision(s)?.kind === CZ_WINDOW) go({ type: 'cz.window', choice: { locs: [], units: [] } });
  return { engine, after: s, steps };
}
const lines = (r: ReturnType<typeof declare>, viewer: string | null) => {
  const view = (s: GameState) => redactState(r.engine, s, viewer);
  const seen = r.steps.flatMap((st) => r.engine.redactTransition(viewer, view, st.before, st.events));
  return describeEvents(r.engine.env(view(r.after)), seen, viewer).map((l) => l.text).filter((t) => /voluntarily/.test(t));
};

describe('Voluntary Break beside a "?" in each seat\'s log (A10.41, A12.11)', () => {
  it('beside a real "?": the breaking seat and a spectator read the break ADJACENT to a "?" in J8, never the unit beneath; its owner reads his own unit', () => {
    const r = declare(REAL);
    expect(r.after.pieces['r2']!.tags['broken']).toBe(true);
    for (const viewer of ['ru', null]) {
      const got = lines(r, viewer);
      expect(got, String(viewer)).toEqual(['Russian 4-4-7 breaks voluntarily (A10.41): ADJACENT to a "?" in J8; DM, it may rout']);
    }
    expect(lines(r, 'ge')).toEqual([expect.stringMatching(/^Russian 4-4-7 breaks voluntarily \(A10\.41\): ADJACENT to German 4.*-6-7; DM, it may rout$/)]);
  });

  it('beside Dummies alone: both seats read the refusal', () => {
    const r = declare(DUMMY);
    expect(r.after.pieces['r2']!.tags['broken']).toBeUndefined();
    for (const viewer of ['ru', 'ge']) expect(lines(r, viewer)).toEqual([expect.stringMatching(/may not break voluntarily: the "\?" ADJACENT in .*J8 held no unit, only Dummies/)]);
  });
});
