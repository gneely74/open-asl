import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent } from '@asl/engine';
import { aslCoreModules, humanWaveState, hwCandidates, hwChoice, hwPending, piecesModule, redactState, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule } from '@asl/rules';
import { fixtureActions, newGame, scenarioById } from '@asl/content';
import { act, makeEngine, RU_VS_GE, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { describeEvents } from '../src/game/describe';
import { emptyBook, noteView, type LastSeenBook } from '../src/game/lastSeen';
import {
  grainPath,
  hwClickAt,
  hwMarks,
  hwAutoStep,
  hwDeclareEntry,
  hwDraftView,
  hwEligible,
  hwHexes,
  hwLit,
  hwOpenEntry,
  hwPanel,
  hwPanelUnits,
  hwStepAt,
  hwStepper,
  hwTargetAt,
  hwUnitEntries,
  hwWindowCallout,
  hwWindowEntry,
  offersHumanWave,
  toggleHwHex,
  type HwDraft,
} from '../src/game/humanWave';

/*
 * The Human Wave as the player is offered it (ASLRB A25.23–A25.234, D14.31, D14.32). Board u, Open Ground: two 4-4-7 in
 * each of uE3, uE4, uE5, an 8-1 in uE4 (the chain), a German 4-6-7 in uI4 (the target, alternate Hex Grains a10 and a11).
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const CHAIN: PieceSpec[] = [
  { id: 'l', def: 'ru.L81', side: 'ru', hex: 'uE4' },
  { id: 'a1', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'a2', def: 'ru.447', side: 'ru', hex: 'uE3' },
  { id: 'lmg', def: 'ru.LMG', side: 'ru', heldBy: 'a2' },
  { id: 'b1', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'b2', def: 'ru.447', side: 'ru', hex: 'uE4' },
  { id: 'c1', def: 'ru.447', side: 'ru', hex: 'uE5' },
  { id: 'c2', def: 'ru.447', side: 'ru', hex: 'uE5' },
];
const UNITS = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'l'];
const GE: PieceSpec = { id: 'g', def: 'ge.467', side: 'ge', hex: 'uI4' };

function game(extra: PieceSpec[] = [], chain = CHAIN) {
  return makeEngine({ board: 'u', scenario: { ...RU_VS_GE, turns: 3 }, modules: ASL, startPhase: 'MPh', seed: 'hw-web', pieces: [...chain, GE, ...extra] }) as { engine: Engine; state: GameState };
}
const declare = (engine: Engine, s: GameState, grain = 'a10') => act(engine, s, { type: 'hw.declare', leader: 'l', units: UNITS, target: 'uI4', grain });
/** The Russians step as `pick` says (else their first option); the German passes his windows. */
function impulse(engine: Engine, s0: GameState, pick: Record<string, string> = {}): GameState {
  let s = s0;
  const start = humanWaveState(engine.env(s))!.impulse;
  for (let i = 0; i < 20; i++) {
    const st = humanWaveState(engine.env(s));
    if (!st || st.impulse !== start || st.dff || engine.currentDecision(s)?.owner !== 'ru') break;
    const steps = engine.legalActions(s, 'ru', ['hw.step']);
    if (!steps.length) break;
    s = act(engine, s, steps.find((x) => pick[x['unit'] as string] === x['to']) ?? steps.find((x) => !pick[x['unit'] as string]) ?? steps[0]!).state;
  }
  for (let i = 0; i < 40 && engine.currentDecision(s)?.owner === 'ge'; i++) {
    const d = engine.currentDecision(s)!;
    s = act(engine, s, d.kind === 'mandatoryTpbf' ? engine.legalActions(s, 'ge').find((x) => x.type === 'tpbf.fire')! : { type: 'defPass' }).state;
  }
  return s;
}

describe('"Human Wave…" on the leader\'s wheel (A25.23)', () => {
  it('offered on an unmoved Good Order Russian leader in his MPh, never on a German one or the DEFENDER\'s', () => {
    const { engine, state } = game([{ id: 'gl', def: 'ge.L81', side: 'ge', hex: 'uI4' }]);
    const env = engine.env(state);
    expect(offersHumanWave(env, 'ru', state.pieces['l']!)).toBe(true);
    expect(hwOpenEntry(env, 'ru', 'l')).toMatchObject({ label: 'Human Wave…', disabled: null });
    expect(offersHumanWave(env, 'ru', state.pieces['b1']!)).toBe(false);
    expect(offersHumanWave(env, 'ge', state.pieces['gl']!)).toBe(false);
  });

  it('greyed with the engine\'s reason: a pinned leader, a chain of two hexes, an enemy unit ADJACENT to the chain', () => {
    const pinned = game([], CHAIN.map((p) => (p.id === 'l' ? { ...p, tags: { pinned: true } } : p)));
    const e1 = hwOpenEntry(pinned.engine.env(pinned.state), 'ru', 'l');
    expect(e1.disabled).toMatch(/not free to move \(ASLRB A25\.23\)/);
    expect(e1.hint).toBe(e1.disabled);
    const short = game([], CHAIN.filter((p) => p.hex !== 'uE5'));
    expect(hwOpenEntry(short.engine.env(short.state), 'ru', 'l').disabled).toMatch(/three or more hexes; this one is 2 \(ASLRB A25\.23\)/);
    const adjacent = game([{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'uF3' }]);
    expect(hwOpenEntry(adjacent.engine.env(adjacent.state), 'ru', 'l').disabled).toMatch(/ADJACENT.*\(ASLRB A25\.23\)/);
  });

  it('a moved leader is not offered it; nor is anyone once a Human Wave is under way', () => {
    const { engine, state } = game();
    const moved = { ...state, pieces: { ...state.pieces, l: { ...state.pieces['l']!, tags: { ...state.pieces['l']!.tags, moved: true } } } };
    expect(offersHumanWave(engine.env(moved), 'ru', moved.pieces['l']!)).toBe(false);
    const s = declare(engine, state).state;
    expect(offersHumanWave(engine.env(s), 'ru', s.pieces['l']!)).toBe(false);
  });
});

describe('the Human Wave drawn up on the map (A25.23, A25.231)', () => {
  it('hex clicks tick and untick units, the enemy hex is the target, the grains are drawn with their counters, the wheel declares', () => {
    const { engine, state } = game();
    const env = engine.env(state);
    let d: HwDraft = { leader: 'l', units: ['l'], target: null, grain: null };
    const click = (hex: string) => {
      const r = toggleHwHex(env, 'ru', d, hex);
      if (r && 'draft' in r) d = r.draft;
      return r;
    };
    click('uE4');
    expect(d.units).toEqual(['b1', 'b2', 'l']);
    click('uE3');
    click('uE5');
    expect(d.units).toEqual(UNITS);
    // Untick and tick again: the leader stays.
    click('uE5');
    expect(d.units).toEqual(['a1', 'a2', 'b1', 'b2', 'l']);
    click('uE5');
    // Before a target: greyed, saying what to do.
    expect(hwDeclareEntry(env, 'ru', d)).toMatchObject({ label: 'Declare Human Wave (6 MMC, 3 hexes)', action: null, disabled: expect.stringMatching(/Click the enemy hex/) });
    expect(hwTargetAt(env, 'ru', 'uE4')).toBeNull();
    d = { ...d, target: hwTargetAt(env, 'ru', 'uI4') };
    expect(d.target).toBe('uI4');
    const v = hwDraftView(env, 'ru', d);
    expect(v.grains).toEqual(['a10', 'a11']);
    // Each grain's HW Direction counter on its own hex beyond the target, pointing along it.
    expect(v.drawings.map((g) => g.grain)).toEqual(['a10', 'a11']);
    expect(new Set(v.drawings.map((g) => g.marker)).size).toBe(2);
    for (const g of v.drawings) {
      expect(g.hexes[0]).toBe('uI4');
      expect(grainPath(env, 'uI4', g.grain)[0]).toBe(g.marker);
      expect(g.from).toBe('uI4');
    }
    expect(hwDeclareEntry(env, 'ru', d).disabled).toMatch(/Pick a Hex Grain.*A25\.231/);
    d = { ...d, grain: v.drawings[1]!.grain };
    const e = hwDeclareEntry(env, 'ru', d);
    expect(e.disabled).toBeNull();
    expect(e.action).toMatchObject({ type: 'hw.declare', leader: 'l', target: 'uI4', grain: 'a11', units: UNITS });
    // What the wheel sends is what the engine takes.
    const t = act(engine, state, e.action as Action);
    expect(humanWaveState(engine.env(t.state))).toMatchObject({ grain: 'a11', target: 'uI4', impulse: 1 });
  });

  it('hw-declare: a "?" target drawn up from the Russian seat\'s own view (a stand-in for the concealed stack) is offered as legal() offers it (A25.23, A12.1)', () => {
    const g = newGame(scenarioById('asl-testbed-russians')!, 'fixture-test');
    let full = g.state;
    for (const a of fixtureActions(g.engine, full, 'hw-declare')) full = g.engine.submit(full, a).state;
    const cand = hwCandidates(g.engine.env(full), 'ru').find((c) => c.target === 'uO8')!;
    expect(cand).toBeDefined();
    // The seat's client holds only its own view: the German stack in O8 is one "?" stand-in.
    const seat = g.engine.env(redactState(g.engine, full, 'ru'));
    expect(Object.values(seat.state.pieces).filter((p) => p.side === 'ge' && (p.loc as { hex?: string }).hex === 'uO8').map((p) => p.tags['concealed'])).toEqual([true]);
    let d: HwDraft = { leader: cand.leader, units: cand.units, target: null, grain: null };
    expect(hwOpenEntry(seat, 'ru', cand.leader).disabled).toBeNull();
    d = { ...d, target: hwTargetAt(seat, 'ru', 'uO8') };
    expect(d.target).toBe('uO8');
    const v = hwDraftView(seat, 'ru', d);
    expect(v.grains).toContain(cand.grain);
    d = { ...d, grain: cand.grain };
    const e = hwDeclareEntry(seat, 'ru', d);
    expect(e.disabled).toBeNull();
    // What the seat sends, the engine takes.
    expect(g.engine.validate(full, { ...(e.action as Action), side: 'ru', decisionId: g.engine.currentDecision(full)!.id } as Action)).toBeNull();
  }, 60_000);

  it('a target no unit of the chain sees: refused when it is clicked, with the reason (Q&A to A25.23)', () => {
    // A building between the chain and uI4 blocks every LOS to it.
    const blocked = makeEngine({
      board: 'u',
      scenario: { ...RU_VS_GE, turns: 3 },
      modules: ASL,
      startPhase: 'MPh',
      terrain: { uG3: { terrain: 'building-stone' }, uG4: { terrain: 'building-stone' }, uH4: { terrain: 'building-stone' }, uH3: { terrain: 'building-stone' }, uH5: { terrain: 'building-stone' }, uG5: { terrain: 'building-stone' } },
      pieces: [...CHAIN, GE],
    }) as { engine: Engine; state: GameState };
    const v = hwDraftView(blocked.engine.env(blocked.state), 'ru', { leader: 'l', units: UNITS, target: 'uI4', grain: null });
    expect(v.grains).toEqual([]);
    expect(v.why).toMatch(/LOS to the target.*A25\.23/);
  });

  it('a unit that may not take part is not ticked: the click says why', () => {
    const { engine, state } = game([], CHAIN.map((p) => (p.hex === 'uE3' && p.id !== 'lmg' ? { ...p, tags: { pinned: true } } : p)));
    const r = toggleHwHex(engine.env(state), 'ru', { leader: 'l', units: ['l'], target: null, grain: null }, 'uE3');
    expect(r).toMatchObject({ error: expect.stringMatching(/not free to move/) });
    expect(hwEligible(engine.env(state), 'ru').find((c) => c.id === 'a1')!.why).toMatch(/A25\.23/);
  });
});

describe('each Impulse on the map and the wheel (A25.232, A25.233, D14.31)', () => {
  it('a HW Unit lights its Forward Locations; a click steps it; its wheel drops a SW; the hexes to act and acted are told apart', () => {
    const { engine, state } = game();
    let s = declare(engine, state).state;
    const env = engine.env(s);
    expect(hwStepper(env, null)).toBe('a1');
    const lit = hwLit(env, 'a1');
    expect(lit.map((l) => l.tone)).toEqual(['forward', 'forward']);
    expect(lit.every((l) => !l.forced)).toBe(true);
    expect(hwHexes(env)).toEqual({ toAct: ['uE3', 'uE4', 'uE5'], acted: [] });
    // Not a Forward Location: the click says why.
    expect(hwStepAt(env, 'a1', 'uD3')).toMatchObject({ error: expect.stringMatching(/A25\.2311/) });
    // The holder of the LMG may drop it during the Impulse (D14.31), from its wheel; the engine takes it.
    const drops = hwUnitEntries(env, 'a2', 'uE3').filter((e) => e.action?.type === 'hw.drop');
    expect(drops).toHaveLength(1);
    expect(drops[0]!.label).toMatch(/drop LMG/);
    s = act(engine, s, drops[0]!.action!).state;
    expect(s.pieces['lmg']!.loc.kind).toBe('hex');
    const step = hwStepAt(engine.env(s), 'a1', lit[0]!.hex);
    expect('action' in step).toBe(true);
    s = act(engine, s, (step as { action: Action }).action).state;
    expect(hwHexes(engine.env(s)).toAct).toContain('uE3');
    expect(hwStepper(engine.env(s), 'a1')).toBe('a2');
  });

  it('hw-impulses: a Forward Location holding other HW Units still to act is lit green with a ring, and a click there steps the picked unit (A25.2311, A25.232)', () => {
    const g = newGame(scenarioById('asl-testbed-russians')!, 'fixture-test');
    let s = g.state;
    for (const a of fixtureActions(g.engine, s, 'hw-impulses')) s = g.engine.submit(s, a).state;
    const env = g.engine.env(s);
    const leader = Object.values(s.pieces).find((p) => p.defId === 'ru.L91' && p.side === 'ru')!.id;
    expect((s.pieces[leader]!.loc as { hex: string }).hex).toBe('uT7');
    // T6 holds 4-4-7s still to act, and is one of the 9-1's Forward Locations.
    expect(hwPending(env).some((u) => (s.pieces[u]!.loc as { hex: string }).hex === 'uT6')).toBe(true);
    const m = hwMarks(env, leader);
    expect(m.tones.get('uT6')).toBe('forward');
    expect(m.tones.get('uT8')).toBe('toAct');
    expect(m.rings).toContainEqual({ hex: 'uT6', tone: 'forward' });
    const r = hwClickAt(env, leader, 'uT6');
    expect(r).toMatchObject({ action: { type: 'hw.step', unit: leader, to: 'uT6', kind: 'forward' } });
    // A hex of HW Units to act that is not lit picks the next of them.
    expect(hwClickAt(env, leader, 'uT9')).toMatchObject({ pick: expect.any(String) });
  }, 60_000);

  it('hw-impulses: the DEFENDER\'s panel names the Human Wave Impulse, tells him what is coming, and at the Impulse\'s end says so (A25.23, D14.32)', () => {
    const g = newGame(scenarioById('asl-testbed-russians')!, 'fixture-test');
    let s = g.state;
    for (const a of fixtureActions(g.engine, s, 'hw-impulses')) s = g.engine.submit(s, a).state;
    const env = g.engine.env(s);
    // The ATTACKER's panel heads the Human Wave itself.
    expect(hwPanel(env, 'phase', 'ru')).toBeNull();
    const ge = hwPanel(env, 'phase', 'ge')!;
    expect(ge.title).toBe('Human Wave — Impulse 1');
    expect(ge.text).toMatch(/^Their Human Wave toward Q7: .*one thing an Impulse.*fire at the HW Units .* \(ASLRB A25\.23, D14\.32\)\.$/);
    expect(ge.text).not.toMatch(/uQ7/);
    // On to the Impulse's end: the DEFENDER's First Fire window is the Impulse's, not a stack's "Move over".
    for (let i = 0; i < 100; i++) {
      const d = g.engine.currentDecision(s)!;
      if (d.kind === 'firstFire') break;
      const a = g.engine.legalActions(s, d.owner).find((o) => o.type === 'hw.step')!;
      const { side: _s, decisionId: _d, ...rest } = a as Action;
      s = act(g.engine, s, rest).state;
    }
    expect(g.engine.currentDecision(s)!.kind).toBe('firstFire');
    expect(humanWaveState(g.engine.env(s))!.dff).toBeTruthy();
    expect(hwPanel(g.engine.env(s), 'firstFire', 'ge')!.title).toBe('Human Wave Impulse 1 over: Defensive First Fire?');
    // No Human Wave under way: nothing to say.
    expect(hwPanel(g.engine.env(g.state), 'phase', 'ge')).toBeNull();
  }, 60_000);

  it('a forced entry is ringed red; a unit with one option is the interface\'s to move, and the log says it was its only one', () => {
    const { engine, state } = game([{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'uG3' }]);
    const s = impulse(engine, declare(engine, state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' });
    const env = engine.env(s);
    const c = hwChoice(env, 'b1');
    expect(c.only).toMatchObject({ to: 'uG3' });
    expect(hwLit(env, 'b1')).toEqual([{ hex: 'uG3', tone: 'forward', forced: true }]);
    const auto = hwAutoStep(env)!;
    expect(auto).toBeTruthy();
    const t = act(engine, s, auto);
    const logged = describeEvents(engine.env(t.state), t.events as LoggedEvent[]).map((l) => l.text).join('\n');
    expect(logged).toMatch(/its only option/);
  });

  it('a unit with no option is told why on its wheel, and is not lit (A25.2322, D14.31)', () => {
    const { engine, state } = game();
    const s = JSON.parse(JSON.stringify(declare(engine, state).state)) as GameState;
    // Half a MF left: no Location it may afford.
    (s.ext['asl.humanWave'] as { spent: Record<string, number> }).spent['b1'] = 7.5;
    const env = engine.env(s);
    expect(hwLit(env, 'b1')).toEqual([]);
    const stays = hwUnitEntries(env, 'b1', 'uE4').find((e) => /stays this Impulse/.test(e.label))!;
    expect(stays.disabled).toMatch(/stays in E4: no Forward Location it may enter: .*lacks the MF \(0\.5\) to enter/);
    expect(stays.action).toBeNull();
  });

  it('the DEFENDER may turn to another HW Location\'s window from its wheel (D14.32)', () => {
    const { engine, state } = game([{ id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' }]);
    let s = declare(engine, state).state;
    for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ru'; i++) s = act(engine, s, engine.legalActions(s, 'ru', ['hw.step'])[0]!).state;
    const d = engine.currentDecision(s)!;
    expect(d).toMatchObject({ owner: 'ge', kind: 'firstFire' });
    const env = engine.env(s);
    const legal = engine.legalActions(s, 'ge');
    const windows = legal.filter((a) => a.type === 'hw.window');
    expect(windows.length).toBeGreaterThan(0);
    const loc = windows[0]!['loc'] as string;
    const e = hwWindowEntry(env, loc.split(':')[0]!, legal)!;
    expect(e).toMatchObject({ label: 'Fire at this Human Wave Location now', disabled: null });
    s = act(engine, s, e.action!).state;
    // Now at that Location; the one left comes back next and may not be left again.
    const back = engine.legalActions(s, 'ge').filter((a) => a.type === 'hw.window');
    expect(back.every((a) => a['loc'] !== loc)).toBe(true);
  });

  it('at an Impulse-end window the other seat\'s callout names the Human Wave Impulse, and only the HW side gets its panel, without eliminated units (D14.32, A25.234)', () => {
    const { engine, state } = game();
    let s = declare(engine, state).state;
    expect(hwWindowCallout(engine.env(s), 'F3')).toBeNull();
    expect(hwPanelUnits(engine.env(s), 'ru')).toEqual(UNITS);
    expect(hwPanelUnits(engine.env(s), 'ge')).toBeNull();
    for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ru'; i++) s = act(engine, s, engine.legalActions(s, 'ru', ['hw.step'])[0]!).state;
    expect(engine.currentDecision(s)).toMatchObject({ owner: 'ge', kind: 'firstFire' });
    expect(hwWindowCallout(engine.env(s), 'F3')).toBe('Human Wave Impulse 1 over · First Fire at F3');
    // The DEFENDER's own decision panel: no HW Unit list (its window has its own text).
    expect(hwPanelUnits(engine.env(s), 'ge')).toBeNull();
    // A HW Unit eliminated at the window drops off the ATTACKER's list.
    const gone = JSON.parse(JSON.stringify(s)) as GameState;
    gone.pieces['b1']!.loc = { kind: 'eliminated' };
    expect(hwPanelUnits(engine.env(gone), 'ru')).toEqual(UNITS.filter((u) => u !== 'b1'));
  });

  it('twins: a HW Unit the DEFENDER saw break in his Location keeps its name in his log once out of his sight, whatever is under the "?" now (A25.234, A12.16, A11.19)', () => {
    // b1 and b2 enter G3, where the German g2 is; the mandatory TPBF breaks both (4,5: 1MC; 6,6 each).
    const g = makeEngine({ board: 'u', scenario: { ...RU_VS_GE, turns: 3 }, modules: ASL, startPhase: 'MPh', seed: 'hw-web', dice: [4, 5, 6, 6, 6, 6], pieces: [...CHAIN, GE, { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uG3' }] }) as { engine: Engine; state: GameState };
    const { engine } = g;
    const view = (x: GameState) => redactState(engine, x, 'ge');
    let s = impulse(engine, declare(engine, g.state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' });
    s = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG3', kind: 'forward' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'b2', to: 'uG3', kind: 'forward' }).state;
    for (let i = 0; i < 20 && engine.currentDecision(s)!.owner === 'ru'; i++) {
      const steps = engine.legalActions(s, 'ru', ['hw.step']);
      s = act(engine, s, steps.find((x) => x['to'] !== 'uG3') ?? steps[0]!).state;
    }
    // The German's own log and last-seen book, step by step from his views.
    const log: LoggedEvent[] = [];
    let book: LastSeenBook = noteView(emptyBook(), view(s), 'ge');
    for (let i = 0; i < 20 && engine.currentDecision(s)?.owner === 'ge'; i++) {
      const d = engine.currentDecision(s)!;
      const t = act(engine, s, d.kind === 'mandatoryTpbf' ? engine.legalActions(s, 'ge').find((x) => x.type === 'tpbf.fire')! : { type: 'defPass' });
      const seen = engine.redactTransition('ge', view, s, t.events as LoggedEvent[]);
      log.push(...seen);
      s = t.state;
      book = noteView(book, view(s), 'ge', seen);
    }
    const outLines = (x: GameState, b: LastSeenBook) => describeEvents(engine.env(view(x)), log, 'ge', b.pieces).map((l) => l.text.trim()).filter((t) => /no longer a HW Unit: broken/.test(t));
    const now = outLines(s, book);
    expect(now).toEqual(['Russian 2-4-7 HS is no longer a HW Unit: broken (ASLRB A25.234)', 'Russian 2-4-7 HS is no longer a HW Unit: broken (ASLRB A25.234)']);
    // Later the two stand together in C3, out of the LOS of any Good Order German (both Germans broken): one is the
    // stack's top counter, the other under its "?" (A12.16). Twin B differs only under the "?".
    const later = JSON.parse(JSON.stringify(s)) as GameState;
    for (const u of ['b1', 'b2']) later.pieces[u]!.loc = { kind: 'hex', hex: 'uC3' };
    for (const u of ['g', 'g2']) later.pieces[u]!.tags['broken'] = true;
    const under = ['b1', 'b2'].find((u) => !(u in view(later).pieces))!;
    expect(under).toBeDefined();
    const twin = JSON.parse(JSON.stringify(later)) as GameState;
    twin.pieces[under]!.defId = 'ru.426';
    expect(view(twin).pieces[under]).toBeUndefined();
    const a = outLines(later, noteView(book, view(later), 'ge'));
    const b = outLines(twin, noteView(book, view(twin), 'ge'));
    // The same lines as when they broke, and the same in both twins: the past is told as seen, the "?" tells nothing.
    expect(a).toEqual(now);
    expect(b).toEqual(a);
    // The book holds only what the German was shown: never the counter under the "?".
    expect(noteView(book, view(twin), 'ge').pieces[under]!.defId).not.toBe('ru.426');
  });

  it('a window still behind a mandatory TPBF elsewhere is greyed on the wheel with that reason (A8.312, D14.32)', () => {
    const { engine, state } = game([{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'uG3' }, { id: 'g3', def: 'ge.467', side: 'ge', hex: 'uG5' }]);
    let s = impulse(engine, declare(engine, state).state, { a1: 'uF2', a2: 'uF2', b1: 'uF3', b2: 'uF3', l: 'uF3', c1: 'uF4', c2: 'uF4' });
    s = act(engine, s, { type: 'hw.step', unit: 'b1', to: 'uG3', kind: 'forward' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'c1', to: 'uG5', kind: 'forward' }).state;
    for (let i = 0; i < 20 && engine.currentDecision(s)!.owner === 'ru'; i++) {
      const steps = engine.legalActions(s, 'ru', ['hw.step']);
      s = act(engine, s, steps.find((x) => !['uG3', 'uG5'].includes(x['to'] as string)) ?? steps[0]!).state;
    }
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'mandatoryTpbf', data: { hex: 'uG3' } });
    s = act(engine, s, engine.legalActions(s, 'ge').find((x) => x.type === 'tpbf.fire')!).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', data: { hex: 'uG3' } });
    const env = engine.env(s);
    const legal = engine.legalActions(s, 'ge');
    expect(hwWindowEntry(env, 'uG5', legal)).toMatchObject({ disabled: null });
    const later = hwWindowEntry(env, 'uG4', legal)!;
    expect(later.action).toBeNull();
    expect(later.disabled).toMatch(/mandatory TPBF at G5 comes first.*A8\.312/);
  });
});
