import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { fixtureActions, newGame, scenarioById } from '@asl/content';
import { describeEvents } from '../src/game/describe';
import { markerImage } from '../src/game/assets';
import { guardLine, noQuarterBadges, prisonerEntries, prisonerLines, surrenderClick, surrenderHover, surrenderView } from '../src/game/prisoners';

/*
 * Prisoners in the app (ASLRB A20.21, A20.3, A20.4, A20.5, A20.51, A20.54): the surrender lit on the map, the wheel entries
 * with the engine's reasons, the StackPeek lines, the No Quarter badge and the log lines.
 */

function load(id: string) {
  const g = newGame(scenarioById('asl-testbed-prisoners')!, 'fixture-test');
  let state = g.state;
  for (const a of fixtureActions(g.engine, g.state, id)) state = g.engine.submit(state, a).state;
  return { engine: g.engine, state };
}
const unit = (s: GameState, side: string, def: string, n = 1) =>
  Object.values(s.pieces)
    .filter((p) => p.side === side && p.defId === def)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
const submit = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.submit(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};

describe('the surrender on the map (A20.21, A20.3)', () => {
  it('the stack ringed, both German squads lit as receivers with their room; a click takes it; the wheel refuses', () => {
    const { engine, state } = load('pw-rout-surrender');
    const env = engine.env(state);
    const v = surrenderView(env, engine.currentDecision(state))!;
    expect(v.hex).toBe('uP10');
    expect(v.receivers.length).toBeGreaterThan(0);
    const r = v.receivers[0]!;
    expect(r.text).toMatch(/Takes 4-4-7 prisoner; Guard capacity 0 of 15 US# \(A20\.51\)$/);
    expect(surrenderHover(v, r.hex)!.text).toMatch(/Click to accept the surrender \(A20\.21\)/);
    const a = surrenderClick(v, r.hex)!;
    expect(check(engine, state, a)).toBeNull();
    const entries = prisonerEntries(env, engine.currentDecision(state), 'ge', 'uP10');
    expect(entries[0]).toMatchObject({ label: 'Refuse: No Quarter (A20.3)', danger: true, action: { type: 'surrender.refuse' } });
    expect(check(engine, state, entries[0]!.action)).toBeNull();
    // A unit with room: "Free as Unarmed" refused with the engine's reason.
    expect(check(engine, state, entries[1]!.action)).toMatch(/A Guard still has room/);
    const t = submit(engine, state, a);
    const p = t.state.pieces[v.units[0]!]!;
    expect(prisonerLines(engine.env(t.state), p)[0]).toMatch(/^Russian prisoner, guarded by German 4\S*-6-7 \(A20\.5\)$/);
    expect(prisonerLines(engine.env(t.state), p)).toContain('Unarmed: (1) in CC only; Inexperienced; never broken, a failed MC is Casualty Reduction (A20.5, A20.54, A19.3)');
    expect(guardLine(engine.env(t.state), t.state.pieces[r.unit]!)).toBe('Guard of Unarmed squad: 3 of 15 US# (A20.51)');
    const log = describeEvents(engine.env(t.state), t.events.map((e, i) => ({ ...e, seq: i + 1 })) as never, null).map((x) => x.text);
    // The Guard's hex, where the prisoner is placed, not the surrender's P10.
    expect(log.some((l) => new RegExp(`surrenders to German 4\\S*-6-7 in ${r.hex.replace(/^u/, '')}: a prisoner above its Guard \\(A20\\.5, A20\\.21\\)`).test(l))).toBe(true);
    // Refused instead: No Quarter, its badge the VASL counter with the German cross.
    const n = submit(engine, state, { type: 'surrender.refuse' });
    expect(noQuarterBadges(engine.env(n.state))).toEqual([{ side: 'ge', marker: 'NoQuarter-ge', tip: expect.stringMatching(/No Quarter \(ASLRB A20\.3\)/) }]);
    expect(markerImage('NoQuarter-ge')).toMatch(/NoQuarter-ge/);
    expect(describeEvents(engine.env(n.state), n.events.map((e, i) => ({ ...e, seq: i + 1 })) as never, null).map((x) => x.text)).toContain('No Quarter: the German side has invoked No Quarter; its enemy will never surrender to them by the RtPh method (A20.3)');
  }, 60_000);
});

describe('Guard actions and Massacre on the wheel (A20.4, A20.5, A20.51)', () => {
  it('the Russian RPh: transfer, abandon, split, Deploy on the Guard\'s stack, each accepted by the engine', () => {
    const { engine, state } = load('pw-guard');
    const env = engine.env(state);
    const entries = prisonerEntries(env, engine.currentDecision(state), 'ru', 'uP2');
    expect(entries.map((e) => e.action.type)).toEqual(expect.arrayContaining(['prisoners.transfer', 'prisoners.abandon', 'prisoners.exchange', 'prisoners.guardDeploy']));
    for (const e of entries) expect(check(engine, state, e.action), e.label).toBeNull();
  }, 60_000);

  it('the Russian PFPh: Massacre, confirmed first with its consequences listed', () => {
    const { engine, state } = load('pw-massacre');
    const env = engine.env(state);
    const m = prisonerEntries(env, engine.currentDecision(state), 'ru', 'uP2').filter((e) => e.action.type === 'prisoners.massacre');
    expect(m.length).toBeGreaterThan(0);
    expect(m[0]!.confirm!.lines.join(' ')).toMatch(/ELR rises by one .*No Quarter/);
    expect(check(engine, state, m[0]!.action)).toBeNull();
    const g = unit(state, 'ru', 'ru.447', 1);
    void g;
  }, 60_000);
});

describe('Escort prisoners off on the Guard\'s wheel (A20.53)', () => {
  const loadVictory = (id: string) => {
    const g = newGame(scenarioById('asl-testbed-victory')!, 'fixture-test');
    let state = g.state;
    for (const a of fixtureActions(g.engine, g.state, id)) state = g.engine.submit(state, a).state;
    return { engine: g.engine, state };
  };
  it('the Guard on the east edge: greyed until it moves, then enabled; the north-edge Guard greyed with the reason; the log line', () => {
    const { engine, state } = loadVictory('escort-off');
    const guard = unit(state, 'ge', 'ge.467', 2);
    const north = unit(state, 'ge', 'ge.467', 1);
    const at = (s: GameState, hex: string) => prisonerEntries(engine.env(s), engine.currentDecision(s), 'ge', hex).filter((e) => e.action.type === 'escort.off');
    const e = at(state, 'uGG10');
    expect(e.map((x) => x.label)).toEqual(['Escort prisoners off (east edge)']);
    // The prisoners named as the log names them, with their nationality, alike ones counted.
    expect(e[0]!.hint).toMatch(/^4¹-6-7 leaves the map with 2 Russian Unarmed squads: not eliminated/);
    expect(check(engine, state, e[0]!.action)).toMatch(/start its move first/);
    const n = at(state, 'uS1');
    expect(n.map((x) => x.label)).toEqual(['Escort prisoners off (east edge)']);
    let s = submit(engine, state, { type: 'move.start', units: [north] }).state;
    expect(check(engine, s, at(s, 'uS1')[0]!.action)).toBe('Only from a hex of your Friendly Board Edge: east (ASLRB A20.53)');
    s = submit(engine, s, { type: 'move.end' }).state;
    s = submit(engine, s, { type: 'move.start', units: [guard] }).state;
    expect(check(engine, s, at(s, 'uGG10')[0]!.action)).toBeNull();
    const t = submit(engine, s, at(s, 'uGG10')[0]!.action);
    const log = describeEvents(engine.env(t.state), t.events.map((x, i) => ({ ...x, seq: i + 1 })) as never, null).map((x) => x.text);
    expect(log.some((l) => /escorts 2 prisoners off the east edge/.test(l))).toBe(true);
  }, 60_000);
});

describe('an abandoned prisoner freed when its Guard advances out (A20.5)', () => {
  it('the log says so: "freed: no enemy unit left in its Location"', () => {
    const g = newGame(scenarioById('asl-testbed-victory')!, 'fixture-test');
    let state = g.state;
    const events: unknown[] = [];
    for (const a of fixtureActions(g.engine, g.state, 'control-armed')) {
      const t = g.engine.submit(state, a);
      events.push(...t.events);
      state = t.state;
    }
    const log = describeEvents(g.engine.env(state), events.map((x, i) => ({ ...(x as object), seq: i + 1 })) as never, 'ru').map((l) => l.text);
    expect(log.filter((l) => /freed: no enemy unit left in its Location, no longer a prisoner \(A20\.5\)/.test(l))).toEqual([expect.stringMatching(/Russian Unarmed squad in GG10: freed/)]);
  }, 120_000);
});

describe('one surrender, one line (A20.21, A15.5)', () => {
  it('a surrender logged with its cause, then the Guard it becomes the prisoner of, not a second surrender', () => {
    const { engine, state } = load('pw-rout-surrender');
    const ru = unit(state, 'ru', 'ru.447');
    const ge = unit(state, 'ge', 'ge.467');
    const lines = (evs: { type: string; payload: Record<string, unknown> }[]) => describeEvents(engine.env(state), evs.map((e, i) => ({ ...e, seq: i + 1 })) as never, null).map((l) => l.text);
    const captured = { type: 'asl.prisoners.captured', payload: { unit: ru, guard: ge, at: 'uP10', how: 'surrender', why: 'rout' } };
    const log = lines([{ type: 'asl.surrender', payload: { units: [ru], at: 'uP10', why: 'rout' } }, captured]);
    expect(log.filter((l) => /surrender/.test(l))).toHaveLength(1);
    expect(log).toContainEqual(expect.stringMatching(/becomes the prisoner of German 4\S*-6-7 in P10: a prisoner above its Guard/));
    // A Heat of Battle Surrender is said once, by its own line.
    const hob = lines([{ type: 'asl.hob.surrender', payload: { unit: ru, receivers: [ge] } }, { type: 'asl.surrender', payload: { units: [ru], at: 'uP10', why: 'heatOfBattle' } }, captured]);
    expect(hob.filter((l) => /surrender/.test(l))).toHaveLength(1);
  });
});

describe('the capture line names the Guard\'s Location (A20.21, A20.5)', () => {
  it('a Disrupted 4-2-6 in P5 surrenders to a 4-6-7 beside it: it becomes the prisoner of the 4-6-7 in the 4-6-7\'s hex, where it is placed', () => {
    const { engine, state } = load('pw-disrupted');
    const to = unit(state, 'ge', 'ge.467', 3);
    const r = unit(state, 'ru', 'ru.426', 1);
    const guardHex = (state.pieces[to]!.loc as { hex: string }).hex;
    expect(guardHex).not.toBe('uP5');
    const t = submit(engine, state, { type: 'surrender.accept', to, units: [r] });
    const cap = t.events.find((e) => e.type === 'asl.prisoners.captured')!;
    expect(cap.payload).toMatchObject({ at: 'uP5', guardAt: guardHex });
    const log = describeEvents(engine.env(t.state), t.events.map((x, i) => ({ ...x, seq: i + 1 })) as never, null).map((l) => l.text);
    const line = log.find((l) => /becomes the prisoner of|surrenders to/.test(l));
    expect(line).toMatch(new RegExp(`German 4\\S*-6-7 in ${guardHex.slice(1)}: a prisoner above its Guard`));
  }, 60_000);
});

