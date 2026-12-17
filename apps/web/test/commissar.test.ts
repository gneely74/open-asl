import { describe, expect, it } from 'vitest';
import { seedRng, type Action, type Engine, type GameState, type LoggedEvent } from '@asl/engine';
import { COMMISSAR_MUST_RALLY, aslCoreModules, piecesModule, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule, type CounterDef, type HexTerrainSpec, type ScenarioDef } from '@asl/rules';
import { act, makeEngine, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { describeEvents } from '../src/game/describe';
import { commissarCardLines, commissarDuties, commissarDutyLines, commissarOwes, commissarRallyEntries, commissarSetupEntries, isCommissarRallyAll } from '../src/game/commissar';
import { endPhaseWarning } from '../src/game/endPhaseGuard';
import { fixtureActions, newGame, scenarioById } from '@asl/content';

/*
 * The full ASL Commissar as the player is offered it (ASLRB A25.22–A25.224): the setup exchange on each 8-0 and 8-1, the
 * Rally Phase entries ("Rally all (Commissar)", a broken one's "Self-Rally (must)") and his other RPh actions greyed with
 * the engine's reason, the hover card's +1, the log.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] };
const leader = (id: string, morale: number, leadership: number, extra: Record<string, unknown> = {}) =>
  ({ id, nationality: 'ru', kind: 'leader', morale, brokenMorale: morale, leadership, selfRally: true, ...extra }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  'ru.L100c': leader('ru.L100c', 10, 0, { commissar: true }),
  'ru.L90c': leader('ru.L90c', 9, 0, { commissar: true }),
  'ru.L91': leader('ru.L91', 9, -1, { elrReplacement: 'ru.L81' }),
  'ru.L81': leader('ru.L81', 8, -1, { elrReplacement: 'ru.L80' }),
  'ru.L80': leader('ru.L80', 8, 0, { elrReplacement: 'ru.L70' }),
  'ru.L70': leader('ru.L70', 7, 0),
  // A 4-4-7 whose chain goes on to the 4-2-6, so a failure under the Commissar Replaces it (A25.222).
  'ru.447': { id: 'ru.447', nationality: 'ru', kind: 'squad', quality: '1', fp: 4, range: 4, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false, reducesTo: 'ru.237', elrReplacement: 'ru.426' } as CounterDef,
};
const TERRAIN: Record<string, HexTerrainSpec> = { uJ3: { terrain: 'building-stone' }, uK5: { terrain: 'building-stone' } };
const G1: PieceSpec = { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' };
const check = (engine: Engine, s: GameState) => (a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as Action);
};

describe('the setup exchange on the wheel (A25.22)', () => {
  const setupBed = (date: string | undefined) =>
    makeEngine({
      board: 'u',
      terrain: TERRAIN,
      scenario: { ...RU_GE, firstSide: 'ge', ...(date ? { date } : {}), month: 10, forces: [{ id: 'ru', side: 'ru', units: [{ def: 'ru.L80', count: 2 }, { def: 'ru.L81', count: 1 }, { def: 'ru.L91', count: 1 }, { def: 'ru.447', count: 1 }], setup: { kind: 'area', description: 'test', hexes: ['uJ3', 'uK4'] } }] } as never,
      modules: ASL,
      startPhase: 'setup',
      counters: COUNTERS,
      pieces: [G1],
    }) as { engine: Engine; state: GameState };
  const leaders = (s: GameState) => Object.values(s.pieces).filter((p) => p.side === 'ru' && /^ru\.L/.test(p.defId));

  it('each 8-0 and 8-1 has its entry; the 9-1 none; a second 8-0 is greyed with the reason; taken, it reads "again"', () => {
    const { engine, state } = setupBed('1941');
    const env = engine.env(state);
    let chosen: string[] = [];
    let e = commissarSetupEntries(env, 'ru', leaders(state), chosen);
    expect(e.map((x) => [state.pieces[x.unit]!.defId, x.label, x.disabled])).toEqual([
      ['ru.L80', 'Make 9-0 Commissar', null],
      ['ru.L80', 'Make 9-0 Commissar', null],
      ['ru.L81', 'Make 10-0 Commissar', null],
    ]);
    chosen = [e[0]!.unit];
    e = commissarSetupEntries(env, 'ru', leaders(state), chosen);
    expect(e[0]).toMatchObject({ on: true, label: 'Make 8-0 again', disabled: null });
    expect(e[1]!.disabled).toMatch(/at most one \(ASLRB A25\.22\)/);
    expect(e[1]!.hint).toBe(e[1]!.disabled);
    expect(e[2]!.disabled).toBeNull();
    // What the wheel collects is the setup action's `commissars`, which the engine takes.
    chosen = [...chosen, e[2]!.unit];
    const legal = engine.legalActions(state, 'ru').find((x) => x.type === 'setup.place')!;
    expect(check(engine, state)({ ...legal, commissars: chosen })).toBeNull();
    const t = act(engine, state, { ...legal, commissars: chosen });
    expect(chosen.map((id) => t.state.pieces[id]!.defId).sort()).toEqual(['ru.L100c', 'ru.L90c']);
    expect(describeEvents(engine.env(t.state), t.events as LoggedEvent[]).map((l) => l.text).join('\n')).toMatch(/Commissar/);
  });

  it('greyed with the date reason after 10/42 or undated (A25.22)', () => {
    const { engine, state } = setupBed(undefined);
    const e = commissarSetupEntries(engine.env(state), 'ru', leaders(state), []);
    expect(e.every((x) => /10\/42 or earlier \(ASLRB A25\.22\)/.test(x.disabled ?? ''))).toBe(true);
  });
});

describe('the Commissar in the Rally Phase (A25.221, A25.222)', () => {
  const pieces: PieceSpec[] = [
    { id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' },
    { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ3' },
    { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true, dm: true } },
    { id: 'b2', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } },
    { id: 'w', def: 'ru.LMG', side: 'ru', hex: 'uJ3' },
    G1,
  ];
  const game = (p: PieceSpec[], dice: number[] = []) => makeEngine({ board: 'u', terrain: TERRAIN, scenario: RU_GE, modules: ASL, startPhase: 'RPh', pieces: p, counters: COUNTERS, dice: [3, 4, ...dice] }) as { engine: Engine; state: GameState };

  it('"Rally all (Commissar)" with its must hint, in place of the generic "rallies all"; his Recovery greyed with the reason', () => {
    const { engine, state } = game(pieces);
    const env = engine.env(state);
    const here = Object.values(state.pieces).filter((p) => p.loc.kind === 'hex' && p.loc.hex === 'uJ3');
    const legal = engine.legalActions(state, 'ru');
    const e = commissarRallyEntries(env, 'ru', here, legal, check(engine, state));
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ label: expect.stringMatching(/^Rally all \(Commissar/), disabled: null, action: { type: 'commissar.rallyAll', leader: 'c' } });
    expect(e[0]!.hint).toMatch(/^Must: rolled for at the end of your RPh if not taken\. 2 broken units here.*no DM.*A25\.222/);
    // A generic "rallies all" for him would duplicate it: the wheel leaves it out.
    expect(legal.filter((a) => a.type === 'rally.rallyAll').every((a) => !isCommissarRallyAll(env, a) || a['leader'] === 'c')).toBe(true);
    // His other RPh entry (Recovery) is greyed with the engine's reason; the 9-1's is not; the 9-1 may not rally them.
    expect(check(engine, state)({ type: 'rally.recover', unit: 'c', sw: 'w' })).toBe(COMMISSAR_MUST_RALLY);
    expect(check(engine, state)({ type: 'rally.recover', unit: 'l', sw: 'w' })).toBeNull();
    expect(legal.some((a) => a.type === 'rally.rally' && a['leader'] === 'l')).toBe(false);
  });

  it('taken: each result logged with the Commissar, the failure Replaced; then no entry is left for him', () => {
    // b1 (7+1 = 8, no DM): 4,4 -1 = 7 rallies; b2: 6,5 -1 = 10 fails, Replaced by its chain's 4-2-6.
    const { engine, state } = game(pieces, [4, 4, 6, 5]);
    const legal = engine.legalActions(state, 'ru');
    const e = commissarRallyEntries(engine.env(state), 'ru', Object.values(state.pieces), legal, check(engine, state));
    const t = act(engine, state, e[0]!.action!);
    const text = describeEvents(engine.env(t.state), t.events as LoggedEvent[]).map((l) => l.text).join('\n');
    expect(text).toMatch(/rallied/);
    expect(text).toMatch(/Failed to rally under the Commissar \(A25\.222\): Russian 4-4-7 becomes/);
    expect(t.state.pieces['b2']!.defId).not.toBe('ru.447');
    const after = commissarRallyEntries(engine.env(t.state), 'ru', Object.values(t.state.pieces), engine.legalActions(t.state, 'ru'), check(engine, t.state));
    expect(after).toEqual([]);
  });

  it('a broken Commissar beside a Good Order 9-1: his one entry is "Self-Rally (must)"', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3', tags: { broken: true, dm: true } }, { id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ3' }, G1]);
    const legal = engine.legalActions(state, 'ru');
    const e = commissarRallyEntries(engine.env(state), 'ru', Object.values(state.pieces), legal, check(engine, state));
    expect(e).toEqual([expect.objectContaining({ label: expect.stringMatching(/^Self-Rally .*\(must\)$/), disabled: null, action: expect.objectContaining({ type: 'rally.selfRally', unit: 'c' }) })]);
    expect(e[0]!.hint).toMatch(/rolled for at the end of your RPh if not taken \(ASLRB A25\.221\)/);
  });

  it('the hover card: a squad with him reads its Morale with his +1; the Commissar his own powers; none for the German', () => {
    const { engine, state } = game(pieces);
    const env = engine.env(state);
    expect(commissarCardLines(env, state.pieces['b2']!)).toEqual([{ label: expect.stringMatching(/^Morale 8 \(\+1 Commissar/) }]);
    expect(commissarCardLines(env, state.pieces['c']!)[0]!.label).toMatch(/^Commissar: checks first/);
    expect(commissarCardLines(env, state.pieces['g1']!)).toEqual([]);
  });
});

describe('ending the RPh with a Commissar\'s rallies owed (A25.221, A25.222)', () => {
  const game = (p: PieceSpec[]) => makeEngine({ board: 'u', terrain: TERRAIN, scenario: RU_GE, modules: ASL, startPhase: 'RPh', pieces: p, counters: COUNTERS, dice: [3, 4] }) as { engine: Engine; state: GameState };
  const warn = (engine: Engine, s: GameState) => endPhaseWarning(engine.env(s), engine.legalActions(s, engine.currentDecision(s)!.owner));

  it('the units he must rally are owed, not optional: the prompt and the panel say "must"', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3' }, { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uJ3', tags: { broken: true } }, G1]);
    const w = warn(engine, state)!;
    expect(w.title).toBe('A Commissar must rally');
    expect(w.lines.join(' ')).toMatch(/must rally 1 broken unit.*A25\.222.*not optional/);
    expect(w.lines.join(' ')).not.toMatch(/optional \(SK1 3\.1\)/);
    expect(w.units).toEqual(['b1']);
    expect(commissarDutyLines(engine.env(state), 'ru')).toEqual([expect.stringMatching(/must rally 1 broken unit .*A25\.222/)]);
    expect(commissarOwes(engine.env(state), 'ru', 'b1')).toBe(true);
  });

  it('a broken Commissar must Self-Rally: the prompt and the panel say so; tried, nothing is owed', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.L90c', side: 'ru', hex: 'uJ3', tags: { broken: true } }, G1]);
    const w = warn(engine, state)!;
    expect(w.title).toBe('A Commissar must rally');
    expect(w.lines[0]).toMatch(/must Self-Rally \(ASLRB A25\.221\)\. It is not optional/);
    expect(commissarDutyLines(engine.env(state), 'ru')).toEqual([expect.stringMatching(/must Self-Rally.*A25\.221/)]);
    const t = act(engine, state, { type: 'rally.selfRally', unit: 'c' });
    expect(commissarDuties(engine.env(t.state), 'ru')).toEqual({ selfRally: [], rallyAll: [] });
  });
});

describe('a Commissar\'s rallies as the log tells them (A25.221, A25.222)', () => {
  it('commissar-rally: each roll names his +1 Morale and the DM he cancels; a failure is told as his doing, its rule cited once', () => {
    let reduced = 0;
    let gone = 0;
    let squads = 0;
    // The fixture reseeded before his roll, and the fixture played from other game seeds.
    const runs = [...Array.from({ length: 30 }, (_, k) => ['fixture-test', `r${k + 1}`]), ...Array.from({ length: 6 }, (_, k) => [`r${k + 1}`, null])];
    for (const [game, seed] of runs) {
      const g = newGame(scenarioById('asl-testbed-russians')!, game!);
      let s = g.state;
      for (const a of fixtureActions(g.engine, s, 'commissar-rally')) s = g.engine.submit(s, a).state;
      if (seed) s = { ...s, rng: seedRng(seed) };
      const com = Object.values(s.pieces).find((p) => p.defId === 'ru.L90c')!.id;
      const t = g.engine.submit(s, { type: 'commissar.rallyAll', leader: com, side: 'ru', decisionId: g.engine.currentDecision(s)!.id } as unknown as Action);
      const checks = t.events.filter((e) => e.type === 'sk1.check' && (e.payload as { kind?: string }).kind === 'rally').map((e) => e.payload as { unit: string; explain: { id: string; label?: string }[]; targetExplain?: { label?: string }[] });
      // Five broken units in his Location; a Leader Loss on the way may leave fewer to roll.
      // An original 2 stops for the owner's Battle Hardening choice (A15.1); this test reads only whole Rally-all runs.
      if (t.events.some((e) => e.type === 'decision.pushed' && (e.payload as { decision?: { kind?: string } }).decision?.kind === 'asl.hobHarden')) continue;
      expect(checks.length).toBeGreaterThan(0);
      for (const c of checks) expect(c.explain.map((n) => n.label)).toContain('no DM');
      // The 4-4-7's Morale 7 broken side is raised to 8 by him.
      const sq = checks.find((c) => s.pieces[c.unit]!.defId === 'ru.447');
      const lines = describeEvents(g.engine.env(t.state), t.events as LoggedEvent[]).map((l) => l.text);
      if (sq) {
        expect(sq.targetExplain?.map((n) => n.label)).toEqual(['+1 Commissar']);
        expect(lines.find((l) => l.includes('rally Russian 4-4-7'))).toMatch(/vs 8 \(\+1 Commissar\)/);
        squads++;
      }
      expect(lines.join('\n')).not.toMatch(/\(\(|\)\)/);
      // A failed rally under him Reduces a 4-2-6 (it has no lower Replacement); an original 12 is told as before.
      for (const l of lines.filter((x) => x.includes('Casualty Reduction'))) {
        if (/Failed to rally under the Commissar, Casualty Reduction \(A25\.222\): Russian 4-2-6 becomes/.test(l)) reduced++;
        else expect(l).toMatch(/^ {2}↓ Casualty Reduction: /);
      }
      for (const l of lines.filter((x) => x.includes('eliminated') && x.includes('Commissar'))) {
        expect(l).toMatch(/\(failed to rally under a Commissar, ASLRB A25\.222\)$/);
        gone++;
      }
    }
    expect(reduced).toBeGreaterThan(0);
    expect(gone).toBeGreaterThan(0);
    expect(squads).toBeGreaterThan(0);
  }, 60_000);
});
