import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, redactState, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule } from '@asl/rules';
import { fixtureActions, newGame, scenarioById } from '@asl/content';
import { act, makeEngine } from '../../../packages/rules/test/fixtures';
import { controlLine } from '../src/game/victory';

/*
 * The hex hover's Control line in full ASL (ASLRB A26.1, A26.11, A26.12, A26.15): read from each seat's own view, never the
 * truth; nobody's hex says so; the Starter Kit has no such line.
 */
const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

describe('the Control line of the hex hover', () => {
  it('a concealed Russian stack taking a German building: the Russian reads it as his, the German and a spectator as German (A26.15)', () => {
    const scenario = { ruleset: 'full-asl', firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
    const { engine, state } = makeEngine({
      board: 'z',
      scenario: scenario as never,
      modules: ASL,
      startPhase: 'MPh',
      terrain: { zK5: { terrain: 'building-stone', buildingId: 'K5' } },
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zJ4', tags: { concealed: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zM8' },
      ],
    });
    const ge = { hexes: { zK5: 'ge' }, buildings: { K5: 'ge' } };
    const held = engine.applyEvents(state, [
      { type: 'sk1.control', payload: { state: ge } },
      { type: 'asl.control.declared', payload: { state: ge, known: { ge, ru: ge } } },
    ]);
    let s = act(engine, held, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zK5' }).state;
    const line = (viewer: string | null) => controlLine(engine.env(redactState(engine, s, viewer)), 'zK5');
    expect(line('ru')).toBe('Controlled by: Russian (A26.1)');
    expect(line('ge')).toBe('Controlled by: German (A26.1)');
    expect(line(null)).toBe('Controlled by: German (A26.1)');
    // A hex no one has taken.
    expect(controlLine(engine.env(redactState(engine, s, 'ge')), 'zA10')).toBe('Controlled by: nobody (A26.1)');
  });

  it('the Starter Kit has no Control line', () => {
    const { engine, state } = makeEngine({ board: 'z', scenario: { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] } as never, modules: ASL, startPhase: 'MPh', pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'zM8' }] });
    expect(controlLine(engine.env(state), 'zM8')).toBeNull();
  });

  it('the freed Unarmed squad\'s hex stays German (A26.11); the armed AFV alone in Q7 holds it for the Germans (A26.12): alike in both seats and a spectator', () => {
    const g = newGame(scenarioById('asl-testbed-victory')!, 'fixture-test');
    let s = g.state;
    for (const a of fixtureActions(g.engine, g.state, 'control-armed')) s = g.engine.submit(s, a).state;
    for (const viewer of ['ru', 'ge', null]) {
      const env = g.engine.env(redactState(g.engine, s, viewer));
      expect(controlLine(env, 'uGG10'), String(viewer)).toBe('Controlled by: German (A26.1)');
      expect(controlLine(env, 'uQ7'), String(viewer)).toBe('Controlled by: German (A26.1)');
    }
  }, 120_000);
});
