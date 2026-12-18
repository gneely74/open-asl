import { describe, expect, it } from 'vitest';
import type { Engine, GameState, LoggedEvent, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '@asl/rules';
import { sk1CoreModules } from '../../../packages/rules/src/sk1';
import { sk2CoreModules } from '../../../packages/rules/src/sk2';
import { sk3CoreModules } from '../../../packages/rules/src/sk3';
import { COUNTERS, act, makeEngine, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { unitMarkers } from '../src/board/BoardView';
import { describeEvents } from '../src/game/describe';
import { carryEntries, ccHeroicChips, counterShort, hardenCauseText, hardenEntries, hardenLabel, hardenMark, hardenQuestion, heroicFireWays, hobLines, mayDirect, toggleHeroicIn, woundMarker, woundedHeroFace } from '../src/game/heatOfBattle';

/*
 * Heat of Battle in the app (ASLRB A15.1, A15.2, A15.21, A15.24, A15.3, A15.4, A15.41, A15.5, A17.1, A17.2): the Battle
 * Hardening question on the unit's wheel, a heroic leader's two ways into an attack, carrying a wounded man, the markers,
 * the StackPeek lines and the log lines.
 */

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };
/** The Battle Hardening exchanges the tests use (A15.3's table; the content set carries the real one) and the hero counters. */
const BH: Record<string, CounterDef> = {
  'ru.447': { ...COUNTERS['ru.447']!, battleHardening: 'ru.458' } as CounterDef,
  'ru.458': { ...COUNTERS['ru.458']!, battleHardening: 'fanatic' } as CounterDef,
  'ru.L81': { ...COUNTERS['ru.L81']!, battleHardening: 'ru.L91' } as CounterDef,
  'ru.L91': { id: 'ru.L91', nationality: 'ru', kind: 'leader', morale: 9, brokenMorale: 9, leadership: -1, selfRally: true },
  'ge.L92': { id: 'ge.L92', nationality: 'ge', kind: 'leader', morale: 9, brokenMorale: 9, leadership: -2, selfRally: true },
  'ru.hero': { id: 'ru.hero', nationality: 'ru', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } },
  'ge.hero': { id: 'ge.hero', nationality: 'ge', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } },
};
const game = (pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string } = {}) =>
  makeEngine({ board: 'u', scenario: GE_RU, modules: ASL, startPhase: opts.startPhase ?? 'PFPh', pieces, counters: BH, ...(opts.dice ? { dice: opts.dice } : {}) }) as { engine: Engine; state: GameState };
const checker = (engine: Engine, s: GameState) => (a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as never);
};
const logOf = (engine: Engine, s: GameState, events: { type: string; payload: unknown }[]) =>
  describeEvents(engine.env(s), events.map((e, i) => ({ ...e, seq: i + 1 })) as LoggedEvent[], null).map((l) => l.text);

describe('Battle Hardening on the unit\'s wheel (A15.3 "Battle Hardening can be refused")', () => {
  // A German 4-6-7 in uJ6 fires at a Russian 4-4-7 in uJ4: a NMC (attack DR 5), the MC on 1+1, the HoB DR 1+3 +2 Russian = 6.
  const pieces: PieceSpec[] = [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ6' }];
  const fired = () => {
    const { engine, state } = game(pieces, { dice: [2, 3, 1, 1, 1, 3] });
    const t = act(engine, state, { type: 'fire', decl: { units: ['g'], sw: [], target: 'uJ4' } });
    return { engine, t };
  };

  it('the unit ringed for its owner, accept and refuse on its wheel, each accepted by the engine; nothing for the other side', () => {
    const { engine, t } = fired();
    const s = t.state;
    const d = engine.currentDecision(s)!;
    expect(d).toMatchObject({ kind: 'asl.hobHarden', owner: 'ru' });
    const env = engine.env(s);
    expect(hardenMark(env, d, 'ru')).toEqual({ hex: 'uJ4', text: 'Battle Harden? · wheel' });
    expect(hardenMark(env, d, 'ge')).toBeNull();
    const entries = hardenEntries(env, d, 'ru', 'uJ4', checker(engine, s));
    expect(entries.map((e) => e.label)).toEqual(['Battle Harden: 4-4-7 → 4-5-8 (A15.3)', 'Refuse Battle Hardening (A15.3)']);
    expect(entries.map((e) => e.why)).toEqual([null, null]);
    // The question says what brought it: the resolution waits, so none of the attack is in the log yet (A15.1, A15.3).
    expect(logOf(engine, s, t.events).some((l) => /Heat of Battle DR/.test(l))).toBe(false);
    const q = hardenQuestion(env, d, 'ru')!;
    expect(q.cause).toEqual({ kind: 'hob', source: 'IFT NMC', dr: 4, drm: 2, final: 6 });
    expect(hardenCauseText(env, q)).toBe('4-4-7 in J4 rolled an Original 2 on its MC (IFT NMC): Heat of Battle DR 4 +2 = 6, Battle Hardening (A15.1, A15.3).');
    expect(entries[0]!.hint.startsWith(hardenCauseText(env, q))).toBe(true);
    expect(hardenEntries(env, d, 'ge', 'uJ4', checker(engine, s))).toEqual([]);
    expect(hardenEntries(env, d, 'ru', 'uJ5', checker(engine, s))).toEqual([]);
    // Accepted: the exchange named as Battle Hardening, not as a loss. The resolution's events (the HoB DR, the hero it
    // created) come with the answer.
    const ok = act(engine, s, entries[0]!.action);
    expect(ok.state.pieces['r']!.defId).toBe('ru.458');
    const after = logOf(engine, ok.state, ok.events);
    expect(after).toContain('  ✦ Original 2 on the NMC of Russian 4-4-7: Heat of Battle DR 4 +2 Russian = 6: hero, Battle Hardening (A15.1, A15.21, A15.3)');
    expect(after).toContain('  ★ Heat of Battle: Russian 4-4-7 creates a hero (1-4-9) in its Location (A15.21)');
    expect(after).toContain('  ↑ Russian 4-4-7 Battle Hardens to a 4-5-8 (A15.3)');
    expect(after.filter((l) => /Battle Harden/.test(l) && !/Heat of Battle DR/.test(l))).toEqual(['  ↑ Russian 4-4-7 Battle Hardens to a 4-5-8 (A15.3)']);
    // Refused (the same attack again, its dice replayed): nothing changes, and the log says so.
    const again = fired();
    const no = act(again.engine, again.t.state, entries[1]!.action);
    expect(no.state.pieces['r']!.defId).toBe('ru.447');
    expect(logOf(again.engine, no.state, no.events)).toContain('  Russian 4-4-7 refuses Battle Hardening to a 4-5-8 (A15.3)');
  });

  it('an elite squad offers Fanaticism; a leader is named by his grade', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.458', side: 'ru', hex: 'uJ4' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ6' }], { dice: [2, 3, 1, 1, 2, 3] });
    const t = act(engine, state, { type: 'fire', decl: { units: ['g'], sw: [], target: 'uJ4' } });
    const d = engine.currentDecision(t.state)!;
    expect(d.kind).toBe('asl.hobHarden');
    expect(hardenEntries(engine.env(t.state), d, 'ru', 'uJ4', checker(engine, t.state))[0]!.label).toBe('Battle Harden: Fanatic (A15.3, A10.8)');
    expect(hardenLabel(engine.env(t.state), { unit: 'x', from: 'ru.L81', to: 'ru.L91' })).toBe('Battle Harden: 8-1 → 9-1 (A15.3)');
    expect(counterShort(engine.env(t.state), 'ru.hero')).toBe('hero 1-4-9');
  });
});

describe('a heroic leader directs or fires, never both (A15.21, A15.24, A7.531)', () => {
  const pieces: PieceSpec[] = [
    { id: 'l', def: 'ge.L92', side: 'ge', hex: 'uJ6', tags: { heroic: true } },
    { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ6' },
    { id: 'h', def: 'ge.hero', side: 'ge', hex: 'uJ6' },
    { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' },
  ];

  it('two fire-wheel entries, each with the engine\'s reason; a hero counter never directs', () => {
    const { engine, state } = game(pieces);
    const env = engine.env(state);
    const probe = (units: string[]) => env.query('fire.illegal', { decl: { units, sw: [], target: 'uJ4' }, mode: 'prep', side: 'ge' }, null);
    const ways = heroicFireWays(env, state.pieces['l']!, ['g'], { mode: 'prep', rofShot: false, probe })!;
    expect(ways.direct.label).toBe('Directed by the heroic 9-2: -2 (A7.531)');
    expect(ways.direct.why).toBeNull();
    expect(ways.heroic.label).toBe('Heroic 9-2: -1 (A15.24)');
    // His own fire is the engine's call on the group with him among the firers.
    expect(ways.heroic.why).toBe(probe(['g', 'l']));
    // Directing: the engine takes the group with him as its director, not among its firers.
    expect(probe(['g'])).toBeNull();
    expect(env.query('fire.illegal', { decl: { units: ['g'], sw: [], target: 'uJ4', directors: ['l'] }, mode: 'prep', side: 'ge' }, null)).toBeNull();
    // A hero fires his inherent FP as a unit of the stack, and directs nothing (A15.2).
    expect(mayDirect(env, state.pieces['h']!)).toBe(false);
    expect(mayDirect(env, state.pieces['l']!)).toBe(true);
    expect(heroicFireWays(env, state.pieces['h']!, ['g'], { mode: 'prep', rofShot: false, probe })).toBeNull();
    expect(probe(['g', 'h'])).toBeNull();
    // A leader who is not heroic keeps the plain "Directed by" entry.
    const plain = game([{ ...pieces[0]!, tags: {} }, pieces[1]!, pieces[3]!]);
    expect(heroicFireWays(plain.engine.env(plain.state), plain.state.pieces['l']!, ['g'], { mode: 'prep', rofShot: false, probe })).toBeNull();
  });

  it('in CC his chip toggles leadership and the heroic -1, named on the attack (A15.21)', () => {
    const { engine, state } = game(pieces);
    const env = engine.env(state);
    const at = { attackers: ['g', 'h', 'l'], targets: ['r'] };
    expect(ccHeroicChips(env, at)).toEqual([{ unit: 'l', on: false, label: 'Leadership 9-2 (A15.21)', hint: expect.stringMatching(/may not combine the two \(ASLRB A15\.21, A15\.24\)/) }]);
    const on = toggleHeroicIn(at, 'l');
    expect(on.heroic).toEqual(['l']);
    expect(ccHeroicChips(env, on)[0]).toMatchObject({ on: true, label: 'Heroic 9-2: -1 (A15.24)' });
    expect(toggleHeroicIn(on, 'l')).toEqual(at);
  });
});

describe('carrying a wounded man (A17.2)', () => {
  const W: PieceSpec = { id: 'l', def: 'ge.L81', side: 'ge', hex: 'uG5', tags: { wounds: 1 } };
  const enemy: PieceSpec = { id: 'x', def: 'ru.447', side: 'ru', hex: 'uB10' };

  it('one entry per MMC of his Location, greyed with the engine\'s reason; taken, the StackPeek names carrier and carried', () => {
    const { engine, state } = game([W, { id: 'a', def: 'ge.467', side: 'ge', hex: 'uG5' }, { id: 'b', def: 'ge.447', side: 'ge', hex: 'uG5', tags: { broken: true } }, enemy], { startPhase: 'MPh' });
    const d = engine.currentDecision(state)!;
    const env = engine.env(state);
    const entries = carryEntries(env, d, 'ge', 'uG5', checker(engine, state));
    expect(entries.map((e) => e.label)).toEqual(['Be carried by the 4¹-6-7 (5 PP, A17.2)', 'Be carried by the 4-4-7 (5 PP, A17.2)']);
    expect(entries[0]!.why).toBeNull();
    expect(entries[1]!.why).toMatch(/broken \(ASLRB A17\.2\)/);
    expect(carryEntries(env, d, 'ru', 'uG5', checker(engine, state))).toEqual([]);
    const t = act(engine, state, entries[0]!.action);
    const after = engine.env(t.state);
    expect(hobLines(after, t.state.pieces['l']!)).toContainEqual({ label: 'carried by the 4¹-6-7 (A17.2)' });
    expect(hobLines(after, t.state.pieces['a']!)).toContainEqual({ label: 'carrying the wounded 8-1: 5 PP (A17.2)' });
    expect(logOf(engine, t.state, t.events)).toContain('German 4¹-6-7 carries the wounded German 8-1 leader: 5 PP, they move as one stack (A17.2)');
    // Carried already: no entry offered again.
    expect(carryEntries(after, engine.currentDecision(t.state), 'ge', 'uG5', checker(engine, t.state))).toEqual([]);
  });

  it('not while he possesses a SW: the entry greyed with the engine\'s reason; not outside his MPh', () => {
    const { engine, state } = game([W, { id: 'a', def: 'ge.467', side: 'ge', hex: 'uG5' }, { id: 'm', def: 'ge.LMG', side: 'ge', heldBy: 'l' }, enemy], { startPhase: 'MPh' });
    const entries = carryEntries(engine.env(state), engine.currentDecision(state), 'ge', 'uG5', checker(engine, state));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.why).toMatch(/possesses a SW \(ASLRB A17\.2\)/);
    const pf = game([W, { id: 'a', def: 'ge.467', side: 'ge', hex: 'uG5' }, enemy]);
    expect(carryEntries(pf.engine.env(pf.state), pf.engine.currentDecision(pf.state), 'ge', 'uG5', checker(pf.engine, pf.state))).toEqual([]);
  });
});

describe('markers and faces (A15.2, A15.21, A15.4, A17.1)', () => {
  const at = { kind: 'hex', hex: 'uP5' } as const;
  it('a berserk unit wears VASL\'s Berserk counter, as a Pin counter is drawn', () => {
    expect(unitMarkers({ id: 'a', defId: 'ru.447', side: 'ru', loc: at, tags: { berserk: true } } as never)).toEqual(['Berserk']);
    expect(unitMarkers({ id: 'a', defId: 'ru.447', side: 'ru', loc: at, tags: { berserk: true, cx: true } } as never)[0]).toBe('Berserk');
  });
  it('a heroic leader wears the Heroic counter, its Wnd Heroic side once wounded; a wounded hero shows his back', () => {
    expect(unitMarkers({ id: 'l', defId: 'ge.L92', side: 'ge', loc: at, tags: { heroic: true } } as never)).toEqual(['Heroic']);
    expect(unitMarkers({ id: 'l', defId: 'ge.L92', side: 'ge', loc: at, tags: { heroic: true, wounds: 1 } } as never)).toEqual(['HeroicB']);
    expect(unitMarkers({ id: 'l', defId: 'ge.L92', side: 'ge', loc: at, tags: { wounds: 1 } } as never)).toEqual(['Wound']);
    const hero = { id: 'h', defId: 'ge.hero', side: 'ge', loc: at, tags: { wounds: 1 } } as never;
    expect(unitMarkers(hero)).toEqual([]);
    expect(woundMarker(hero)).toBeNull();
    expect(woundedHeroFace(hero)).toBe(true);
    expect(woundedHeroFace({ id: 'h', defId: 'ge.hero', side: 'ge', loc: at, tags: {} } as never)).toBe(false);
  });
  it('the StackPeek lines of a berserk unit, a hero and a heroic leader', () => {
    const { engine, state } = game([
      { id: 'b', def: 'ru.447', side: 'ru', hex: 'uJ4', tags: { berserk: true } },
      { id: 'h', def: 'ge.hero', side: 'ge', hex: 'uJ6' },
      { id: 'l', def: 'ge.L92', side: 'ge', hex: 'uJ6', tags: { heroic: true } },
    ]);
    const env = engine.env(state);
    expect(hobLines(env, state.pieces['b']!)).toEqual([{ label: 'Berserk: Morale 10, 8 MF; charges at the start of its MPh (A15.4)', marker: 'Berserk' }]);
    expect(hobLines(env, state.pieces['h']!)).toEqual([{ label: 'Hero: -1 to any attack he is part of (A15.24)' }]);
    expect(hobLines(env, state.pieces['l']!)[0]).toMatchObject({ label: expect.stringMatching(/^Hero: -1 to any attack he is part of \(A15\.24\); .*\(A15\.21\)$/), marker: 'Heroic' });
  });
});

describe('the log lines (A15.1, A15.21, A15.4, A15.41, A15.46, A15.5)', () => {
  it('berserk, its TC, its end, a HoB surrender and the heroic leader, each with its rule', () => {
    const { engine, state } = game([
      { id: 'b', def: 'ru.447', side: 'ru', hex: 'uJ4' },
      { id: 'c', def: 'ru.L81', side: 'ru', hex: 'uJ4' },
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ5' },
    ]);
    const log = logOf(engine, state, [
      { type: 'asl.hob', payload: { unit: 'b', source: 'IFT 1MC', dr: 8, drm: 2, final: 10, explain: [{ id: 'hob.nation', label: '+2 Russian' }], results: ['berserk'] } },
      { type: 'asl.berserk', payload: { unit: 'b', why: 'Heat of Battle DR 10 (ASLRB A15.4)' } },
      { type: 'asl.berserk.tc', payload: { unit: 'b', leader: 'c', dr: 5, drm: -1, final: 4, morale: 7, passed: true } },
      { type: 'asl.berserk.ended', payload: { unit: 'b', why: 'no Known enemy left' } },
      { type: 'asl.hob.surrender', payload: { unit: 'b', receivers: ['g'] } },
      { type: 'asl.hob.heroic', payload: { unit: 'c' } },
      { type: 'asl.hob', payload: { unit: 'b', source: 'IFT 2MC', dr: 11, drm: 2, final: 13, explain: [], results: ['berserk'], treated: { from: 'surrender', to: 'berserk', why: 'SS vs Russians (ASLRB A15.5)' } } },
    ]);
    expect(log).toContain('  ✦ Original 2 on the 1MC of Russian 4-4-7: Heat of Battle DR 8 +2 Russian = 10: berserk (A15.1, A15.4)');
    expect(log).toContain('  ⚡ Russian 4-4-7 goes berserk (Heat of Battle DR 10 (ASLRB A15.4)): Morale 10, 8 MF; it charges the nearest Known enemy (A15.4, A15.43)');
    expect(log).toContain('  ⚡ Russian 8-1 leader is berserk: Russian 4-4-7 takes a Berserk TC: DR 5 -1 = 4 vs 7: passes, berserk with him (A15.41)');
    expect(log).toContain('  Russian 4-4-7 is no longer berserk: no Known enemy left (A15.46)');
    expect(log).toContain('  ↓ Heat of Battle: Russian 4-4-7 is broken and Disrupted and surrenders to German 4¹-6-7 (A15.5, A19.12)');
    expect(log.some((l) => /Russian 8-1 leader becomes heroic: .*\(A15\.21, A15\.24\)$/.test(l))).toBe(true);
    expect(log).toContain('  ✦ Original 2 on the 2MC of Russian 4-4-7: Heat of Battle DR 11 = 13: berserk (Surrender treated as berserk: SS vs Russians (ASLRB A15.5)) (A15.1, A15.4)');
    // A HoB surrender in the captor's question names its cause (A15.5).
    const s = logOf(engine, state, [{ type: 'asl.surrender', payload: { units: ['b'], at: 'uJ4', why: 'heatOfBattle' } }]);
    expect(s[0]).toBe('Russian 4-4-7 in J4 surrenders: Heat of Battle Surrender, as if in the same Location (A15.5, A20.21)');
  });
});
