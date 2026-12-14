import { describe, expect, it } from 'vitest';
import { ASL_TESTBED_CHAPTER_D_SCENARIO, newGame } from '@asl/content';
import { aslCoreModules, piecesModule, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule } from '@asl/rules';
import { makeEngine } from '../../../packages/rules/test/fixtures';
import { isTrivialDecision, rankLegalActions } from '../src/ai/heuristic';
import { buildTacticalPrompt } from '../src/ai/prompt';
import { BOT_VERSION } from '../src/ai';

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

describe('Antigravity Hybrid AI opponent', () => {
  it('exports antigravity BOT_VERSION and generates valid setup.place on T21', () => {
    expect(BOT_VERSION).toContain('antigravity');
    const { engine, state } = newGame(ASL_TESTBED_CHAPTER_D_SCENARIO, 'ai-test-seed');
    const d = engine.currentDecision(state)!;
    const ranked = rankLegalActions(engine, state, d);
    expect(ranked.length).toBeGreaterThan(0);
    expect(isTrivialDecision(d, ranked)).toBe(true);
    expect(engine.validate(state, { ...ranked[0]!.action, side: d.owner, decisionId: d.id } as never)).toBeNull();
  });

  it('builds concealment-safe tactical prompts and routes multi-choice MPh decisions to agy', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      startPhase: 'MPh',
      scenario: {
        firstSide: 'ge',
        sides: [
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
        ],
      },
      pieces: [
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'yM5' },
        { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'yM6' },
        { id: 'en1', def: 'ru.447', side: 'ru', hex: 'yM8', tags: { hip: true } },
        { id: 'en2', def: 'ru.447', side: 'ru', hex: 'yM9', tags: { concealed: true } },
      ],
    });

    const d = engine.currentDecision(state)!;
    const ranked = rankLegalActions(engine, state, d);
    expect(ranked.length).toBeGreaterThan(1);
    expect(isTrivialDecision(d, ranked)).toBe(false);

    const prompt = buildTacticalPrompt(engine.env(state), state, d, ranked.slice(0, 12));
    expect(prompt).toContain('German');
    expect(prompt).toContain('Concealed?');
    expect(prompt).not.toContain('en1');
    expect(prompt).toContain('actionIndex');
  });

  it('confirms Close Combat withdrawal announcements instead of oscillating cc.announce toggles', () => {
    const { engine, state } = makeEngine({
      modules: ASL,
      startPhase: 'CCPh',
      scenario: {
        firstSide: 'ru',
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
        ],
      },
      pieces: [
        { id: 'ru1', def: 'ru.447', side: 'ru', hex: 'yM5' },
        { id: 'ruL', def: 'ru.L91', side: 'ru', hex: 'yM5' },
        { id: 'ge1', def: 'ge.467', side: 'ge', hex: 'yM5' },
        { id: 'geL', def: 'ge.L91', side: 'ge', hex: 'yM5' },
      ],
    });

    // Advance into CCPh withdrawal announcement decision
    let cur = state;
    for (let i = 0; i < 6; i++) {
      const d = engine.currentDecision(cur);
      if (!d) break;
      const ranked = rankLegalActions(engine, cur, d);
      if (ranked.some((r) => r.action.type === 'cc.announced')) {
        expect(ranked[0]!.action.type).toBe('cc.announced');
        expect(isTrivialDecision(d, ranked)).toBe(true);
        return;
      }
      cur = engine.submit(cur, { ...ranked[0]!.action, side: d.owner, decisionId: d.id } as never).state;
    }
    throw new Error('Expected to reach cc.announced decision in CCPh');
  });
});
