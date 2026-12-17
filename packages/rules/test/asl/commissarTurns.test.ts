import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { TAG_LIFECYCLE, aslCoreModules, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine } from '../fixtures';

/*
 * The Commissar across turns (ASLRB A25.221, A25.222): his rally in the Russian RPh, the German Player Turn that follows,
 * and the next Russian RPh. Nothing he set outlives its Player Turn: the units he rallied and he himself move, fire and are
 * attacked normally, and he must rally again when another unit of his Location breaks.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', turns: 3, sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
const COUNTERS: Record<string, CounterDef> = {
  'ru.L90c': { id: 'ru.L90c', nationality: 'ru', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, commissar: true } as CounterDef,
};

/** Ends phases (passing every interrupt) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string) {
  let s = s0;
  for (let i = 0; i < 400 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.volBreakDone' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('move') && !x.type.startsWith('advance.') && !x.type.startsWith('rout.volBreak') && x.type !== 'defFire' && x.type !== 'commissar.rallyAll') ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('A25.222 across turns', () => {
  it('rally in the RPh, play on through the German turn into the next Russian RPh: no tag left, units act, he rallies again', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      startPhase: 'RPh',
      counters: COUNTERS,
      terrain: { uJ3: { terrain: 'woods' } },
      pieces: [
        { id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' },
        { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uJ3' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uJ6' },
      ],
      // Wind Change DR 7 (B25.65), then the rally 5 -1 woods (an original 2 would be Heat of Battle, A15.1): b1 rallies.
      dice: [3, 4, 2, 3],
      seed: 'commissar-turns',
    });
    const t = act(engine, state, { type: 'commissar.rallyAll', leader: 'c' });
    expect(t.state.pieces['b1']!.tags['broken']).toBeUndefined();
    expect(t.state.pieces['c']!.tags['rphAction']).toBe('rally');
    // Every tag the rally set is listed and is a Player Turn's.
    for (const id of ['c', 'b1']) for (const k of Object.keys(t.state.pieces[id]!.tags)) expect(TAG_LIFECYCLE[k], k).toBeDefined();
    // The Russian PFPh: the rallied squad and the stack fire.
    const pf = until(engine, t.state, 'PFPh', 'ru');
    expect(engine.validate(pf, { type: 'fire', decl: { units: ['b1', 'r2'], sw: [], target: 'uJ6' }, side: 'ru', decisionId: engine.currentDecision(pf)!.id } as never)).toBeNull();
    // The next Player Turn: no rally tag survives, his +1 stands, the German may attack the stack.
    const ge = until(engine, pf, 'PFPh', 'ge');
    for (const id of ['c', 'b1', 'r2']) {
      expect(ge.pieces[id]!.tags['rphAction'], id).toBeUndefined();
      expect(ge.pieces[id]!.tags['rallyTried'], id).toBeUndefined();
    }
    expect(engine.env(ge).query('unit.morale', { unit: 'r2' }, 0)).toBe(8);
    expect(engine.validate(ge, { type: 'fire', decl: { units: ['g1'], sw: [], target: 'uJ3' }, side: 'ge', decisionId: engine.currentDecision(ge)!.id } as never)).toBeNull();
    // The next Russian RPh with a freshly broken squad: he must rally it again, and his other actions wait.
    const ru = until(engine, ge, 'RPh', 'ru');
    const broken = { ...ru, pieces: { ...ru.pieces, r2: { ...ru.pieces['r2']!, tags: { ...ru.pieces['r2']!.tags, broken: true } } } };
    if (ru.pieces['c']!.loc.kind === 'hex' && !ru.pieces['c']!.tags['broken']) {
      expect(engine.legalActions(broken, 'ru').filter((a) => a.type === 'commissar.rallyAll').map((a) => a['leader'])).toEqual(['c']);
    }
    // The Russian MPh: he and the stack move.
    const mph = until(engine, ru, 'MPh', 'ru');
    expect(engine.legalActions(mph, 'ru').some((a) => a.type === 'move.start' && (a['units'] as string[]).includes('c'))).toBe(true);
  });
});
