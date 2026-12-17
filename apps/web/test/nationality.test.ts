import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent } from '@asl/engine';
import { EWD_AFV_FIRST, aslCoreModules, humanize, piecesModule, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule, type CounterDef, type ScenarioDef } from '@asl/rules';
import { act, makeEngine, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { describeEvents } from '../src/game/describe';
import { ewdMoveHint, nationalityCardLines } from '../src/game/nationality';

/*
 * German and Russian Nationality Distinctions as the player is offered them (ASLRB A25.01, A25.11, A25.13, A25.2, A25.212):
 * Early War Doctrine's warning on the Infantry Move entries and the AFV's start entry greyed with the engine's reason once
 * Infantry moved; the hover card's lines; the log line of a SS unit only broken.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const sides = (enemy: string): Partial<ScenarioDef> => ({ firstSide: 'ru', ruleset: 'full-asl', sides: [{ side: 'ru', name: 'Enemy', nationality: enemy, elr: 1 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 1 }] }) as Partial<ScenarioDef>;
const sq = (id: string, fp: number, range: number, morale: number, extra: Record<string, unknown> = {}) =>
  ({ id, nationality: 'ge', kind: 'squad', quality: 'E', fp, range, morale, brokenMorale: morale + 1, selfRally: false, assaultFire: false, elrExempt: true, ...extra }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  'ge.658.s': sq('ge.658.s', 6, 5, 8),
  'ge.838.ae': sq('ge.838.ae', 8, 3, 8, { assaultFire: true, smoke: 5 }),
  'ge.537': sq('ge.537', 5, 3, 7, { quality: '2', battleHardening: 'fanatic' }),
  'ge.237h.s': { ...sq('ge.237h.s', 2, 3, 7), kind: 'hs' } as CounterDef,
};
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as Action);
};

describe('Early War Doctrine on the wheel (A25.212)', () => {
  const EWD = { ...sides('ru'), ssr: [{ module: 'early-war-doctrine', params: { side: 'ru' } }] };
  const bed = (scenario: Partial<ScenarioDef> = EWD, extra: PieceSpec[] = []) =>
    makeEngine({
      board: 'u',
      scenario,
      modules: ASL,
      startPhase: 'MPh',
      counters: COUNTERS,
      pieces: [{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uB5', tags: { vca: 0, ca: 0 } }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uB2' }, ...extra],
    });

  it('the Infantry Move entries warn while the AFV has not moved; the AFV start entry is open', () => {
    const { engine, state } = bed();
    const env = engine.env(state);
    expect(ewdMoveHint(env, 'ru', ['r'])).toBe('Early War Doctrine: once Infantry moves, the T-34 M43 in B5 may not move this MPh; move AFV first (ASLRB A25.212)');
    expect(check(engine, state, { type: 'vmove.start', vehicle: 't34' })).toBeNull();
    expect(check(engine, state, { type: 'move.start', units: ['r'] })).toBeNull();
  });

  it('once Infantry moved, no warning and the AFV start entry is greyed with the engine\'s reason', () => {
    const { engine, state } = bed();
    let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uB1' }).state;
    for (let i = 0; i < 20 && (engine.currentDecision(s)!.kind !== 'phase' || engine.legalActions(s, 'ru').some((a) => a.type === 'move.end')); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      s = act(engine, s, legal.find((a) => a.type === 'move.end') ?? legal.find((a) => a.type === 'defPass') ?? legal[0]!).state;
    }
    const env = engine.env(s);
    expect(ewdMoveHint(env, 'ru', [])).toBeNull();
    const why = check(engine, s, { type: 'vmove.start', vehicle: 't34' });
    expect(why).toBe(EWD_AFV_FIRST);
    expect(humanize(env, why!)).toMatch(/Early War Doctrine: an AFV moves before any Infantry/);
    // The AFV stays selectable (it may still stay put: Delay, fire), so its greyed start entry shows.
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'vmove.begin' && a['vehicle'] === 't34')).toBe(true);
  });

  it('no warning for a berserk stack, nor without the SSR', () => {
    const b = bed(EWD, [{ id: 'z', def: 'ru.447', side: 'ru', hex: 'uB8', tags: { berserk: true } }]);
    expect(ewdMoveHint(b.engine.env(b.state), 'ru', ['z'])).toBeNull();
    const plain = bed(sides('ru'));
    expect(ewdMoveHint(plain.engine.env(plain.state), 'ru', ['r'])).toBeNull();
  });
});

describe('the hover card', () => {
  const lines = (pieces: PieceSpec[], scenario: Partial<ScenarioDef>) => {
    const { engine, state } = makeEngine({ board: 'u', scenario, modules: ASL, startPhase: 'PFPh', counters: COUNTERS, pieces });
    const env = engine.env(state);
    return Object.fromEntries(pieces.map((p) => [p.id, nationalityCardLines(env, state.pieces[p.id]!).map((l) => l.label)]));
  };

  it('a SS 6-5-8 facing Russians in 1944, an Assault Engineer, a Volksgrenadier', () => {
    const got = lines(
      [
        { id: 's', def: 'ge.658.s', side: 'ge', hex: 'uB2' },
        { id: 'ae', def: 'ge.838.ae', side: 'ge', hex: 'uB3' },
        { id: 'vg', def: 'ge.537', side: 'ge', hex: 'uB4' },
      ],
      { ...sides('ru'), date: '1944' } as Partial<ScenarioDef>,
    );
    expect(got['s']).toEqual(['SS facing Russians: only broken, never Disrupted; never surrenders (ASLRB A25.11)', 'Assault Fire: SS in 1944-45 (ASLRB A25.11)']);
    expect(got['ae']).toEqual(['Assault Engineer: elite; its SMOKE exponent may not be increased (ASLRB A25.01)']);
    expect(got['vg']).toEqual(['Volksgrenadier: Fanatic on Battle Hardening (ASLRB A25.13)']);
  });

  it('facing Americans in 1943 a SS squad has no line; Late War SS and an elite formation add theirs', () => {
    expect(lines([{ id: 's', def: 'ge.658.s', side: 'ge', hex: 'uB2' }], { ...sides('am'), date: '1943' } as Partial<ScenarioDef>)['s']).toEqual([]);
    const lw = lines([{ id: 's', def: 'ge.658.s', side: 'ge', hex: 'uB2' }, { id: 'g', def: 'ge.AT75Lsa', side: 'ge', hex: 'uB3' }], {
      ...sides('am'),
      ssr: [
        { module: 'late-war-ss', params: { side: 'ge' } },
        { module: 'elite-formation', params: { side: 'ge', defs: ['ge.AT75Lsa'], formation: '12th SS Panzer Division' } },
      ],
    } as Partial<ScenarioDef>);
    expect(lw['s']).toEqual(['Late War SS: not underscored, Replaced on an ELR failure (ASLRB A25.111)']);
    expect(lw['g']).toEqual(['12th SS Panzer Division: Depletion Numbers +1 (ASLRB A25.11, A25.2)']);
  });

  it('none in the Starter Kit ruleset', () => {
    expect(lines([{ id: 's', def: 'ge.658.s', side: 'ge', hex: 'uB2' }], { ...sides('ru'), ruleset: 'sk3', date: '1944' } as Partial<ScenarioDef>)['s']).toEqual([]);
  });
});

describe('the log', () => {
  it('a SS HS only broken facing Russians says why', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: sides('ru'),
      modules: ASL,
      startPhase: 'PFPh',
      counters: COUNTERS,
      dice: [1, 2, 6, 5],
      pieces: [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ6' }, { id: 's', def: 'ge.237h.s', side: 'ge', hex: 'uJ4' }],
    });
    const t = act(engine, state, { type: 'fire', decl: { units: ['r'], sw: [], target: 'uJ4' } });
    expect(describeEvents(engine.env(t.state), t.events as LoggedEvent[]).map((l) => l.text).join('\n')).toMatch(/only broken \(failed by 6, ELR 5\): SS opposed by Russians: only broken, never Disrupted \(ASLRB A25.11, A19.12\)/);
  });
});
