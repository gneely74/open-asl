import { describe, expect, it } from 'vitest';
import type { Action, GameState } from '@asl/engine';
import { ASL_TESTBED_MOVEMENT_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { aslCoreModules, sk2CoreModules, sk3CoreModules, moveState } from '@asl/rules';
import { act, makeEngine, RU_VS_GE } from '../../../packages/rules/test/fixtures';
import { describeEvents } from '../src/game/describe';
import { previewMovingSelection, dashEndHexes, dashEntry, dashTargets, evadeEntries, lateDoubleTimeEntries, minimumMoveNote, moveEndsItself, moveGoesOn, moveIntoEntry, ovrStep, tpbfPanel } from '../src/game/movementEntries';
import { EXIT_ENTRY, EXIT_HINT } from '../src/game/movementEntries';

/*
 * The full ASL movement options as the app offers them (ASLRB A4.134, A4.5, A4.63, A4.15, A4.151, A8.312), on the
 * movement test bed fixtures: the labels, the costs and the reasons a greyed entry shows.
 */
function load(id: string, seed = 'movement-entries') {
  const g = newGame(ASL_TESTBED_MOVEMENT_SCENARIO, seed);
  let state = g.state;
  for (const a of fixtureActions(g.engine, state, id)) state = g.engine.submit(state, a).state;
  const submit = (s: GameState, a: Record<string, unknown>) => {
    const d = g.engine.currentDecision(s)!;
    return g.engine.submit(s, { ...a, side: d.owner, decisionId: d.id } as Action).state;
  };
  const check = (s: GameState) => (a: Record<string, unknown>) => {
    const d = g.engine.currentDecision(s)!;
    return g.engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action);
  };
  const unit = (s: GameState, side: string, def: string, n = 1) => Object.values(s.pieces).filter((p) => p.side === side && p.defId === def).sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;
  return { g, state, submit, check, unit };
}

describe('movement wheel entries', () => {
  it('min-move: the step into the S3 woods reads as a Minimum Move with its cost and who ends pinned and CX', () => {
    const { g, state, submit, unit } = load('min-move');
    const s = submit(state, { type: 'move.start', units: [unit(state, 'ge', 'ge.467', 4)] });
    const env = g.engine.env(s);
    expect(minimumMoveNote(env, moveState(env)!, 'uS3')).toBe('Minimum Move into S3 (2 MF): the 4-6-7 ends pinned and CX (A4.134)');
    expect(minimumMoveNote(env, moveState(env)!, 'uR4')).toBeNull();
  });

  it('the log names the Minimum Move and the Dash (A4.134, A4.63)', () => {
    const { g, state, submit, unit } = load('min-move');
    const s = submit(state, { type: 'move.start', units: [unit(state, 'ge', 'ge.467', 4)] });
    const d = g.engine.currentDecision(s)!;
    const t = g.engine.submit(s, { type: 'move.step', to: 'uS3', side: d.owner, decisionId: d.id } as Action);
    expect(describeEvents(g.engine.env(t.state), t.events).map((l) => l.text).join('\n')).toMatch(/makes a Minimum Move into S3 \(2 MF\): pinned and CX once the First Fire at it is over \(ASLRB A4\.134\)/);
    const dash = load('dash');
    const s2 = dash.submit(dash.state, { type: 'move.start', units: [dash.unit(dash.state, 'ge', 'ge.447', 1), dash.unit(dash.state, 'ge', 'ge.L80')].sort() });
    const d2 = dash.g.engine.currentDecision(s2)!;
    const t2 = dash.g.engine.submit(s2, { type: 'move.dash', road: 'uN8', to: 'uM9', side: d2.owner, decisionId: d2.id } as Action);
    expect(describeEvents(dash.g.engine.env(t2.state), t2.events).map((l) => l.text).join('\n')).toMatch(/Dash from O8 across N8 to M9 \(ASLRB A4\.63\)/);
  });

  it('double-time-late: one entry for the moving 4-4-7; an Assault Moving stack gets it greyed with A4.61', () => {
    const { g, state, submit, unit } = load('double-time-late');
    expect(lateDoubleTimeEntries(g.engine.env(state))).toEqual([{ units: [unit(state, 'ge', 'ge.447', 2)], label: 'Double Time now (+1 MF, CX)', disabled: null }]);
    let s = submit(state, { type: 'move.end' });
    for (let i = 0; i < 5 && g.engine.currentDecision(s)?.owner === 'ru'; i++) s = submit(s, { type: 'defPass' });
    s = submit(s, { type: 'move.start', units: [unit(s, 'ge', 'ge.447', 1)], assault: true });
    expect(lateDoubleTimeEntries(g.engine.env(s))[0]).toMatchObject({ disabled: 'Assault Movement cannot be voluntarily voided (ASLRB A4.61)' });
  });

  it('dash: "Dash…" on the stack beside N8, the end hexes with their two-hex cost and the Open Ground warning on N9', () => {
    const { g, state, submit, unit } = load('dash');
    const s = submit(state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1), unit(state, 'ge', 'ge.L80')].sort() });
    const env = g.engine.env(s);
    expect(dashEntry(env)).toMatchObject({ label: 'Dash…', disabled: null });
    expect(dashTargets(env).filter((t) => t.road === 'uN8')).toEqual([
      { road: 'uN8', to: 'uM9', cost: 3, badge: 'Dash 3 MF', warning: null },
      { road: 'uN8', to: 'uN9', cost: 2, badge: 'Dash 2 MF', warning: 'N9 is Open Ground: Dash benefits apply only against units that cannot see it (A4.63, A10.531)' },
    ]);
    const after = submit(s, { type: 'move.dash', road: 'uN8', to: 'uM9' });
    expect(dashEntry(g.engine.env(after))).toMatchObject({ label: 'Dashing to M9', disabled: 'Dashing to M9 (A4.63)' });
  });

  it('dash: N9 lies beyond both N8 and O9, so the map offers both road hexes and the Dash names the one clicked (A4.63)', () => {
    // A Dash is declared "to a particular Location" across a road Location (A4.63): the road hex is part of the
    // declaration, and from O8 two road hexes lead to N9 (and two to P9).
    const { g, state, submit, unit } = load('dash');
    const s = submit(state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1), unit(state, 'ge', 'ge.L80')].sort() });
    const env = g.engine.env(s);
    const ends = dashEndHexes(dashTargets(env));
    expect(ends.map((e) => [e.to, e.badge, e.routes.map((r) => r.via)])).toEqual([
      ['uM9', 'Dash 3 MF', ['via N8 · 3 MF']],
      ['uN9', 'Dash 2 MF · 2 roads', ['via N8 · 2 MF', 'via O9 · 2 MF']],
      ['uO10', 'Dash 2 MF', ['via O9 · 2 MF']],
      ['uP9', 'Dash 2 MF · 2 roads', ['via O9 · 2 MF', 'via P8 · 2 MF']],
    ]);
    // The road hex not listed first is a legal Dash too, and the stack steps into it.
    const after = submit(s, { type: 'move.dash', road: 'uO9', to: 'uN9' });
    expect(moveState(g.engine.env(after))).toMatchObject({ hex: 'uO9', dash: { road: 'uO9', to: 'uN9' } });
    // Routes of different cost give the end hex the range.
    expect(dashEndHexes([2, 3].map((cost, i) => ({ road: ['uN8', 'uO9'][i]!, to: 'uN9', cost, badge: '', warning: null })))[0]!.badge).toBe('Dash 2–3 MF · 2 roads');
  });

  it.each([false, true])('allows ordinary movement into disrupted enemies (with squad: %s) (#338)', (withSquad) => {
    const { engine, state } = makeEngine({
      scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra: [...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules], startPhase: 'MPh',
      pieces: [
        { id: 'm', def: 'ge.467', side: 'ge', hex: 'yK5' },
        { id: 'l', def: 'ru.L61', side: 'ru', hex: 'yK6', tags: { broken: true, disrupted: true } },
        ...(withSquad ? [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'yK6', tags: { broken: true, disrupted: true } }] : []),
      ],
    });
    const s = act(engine, state, { type: 'move.start', units: ['m'] }).state;
    const env = engine.env(s);
    expect(ovrStep(env, moveState(env)!, 'yK6', () => null)).toBeNull();
    expect(env.query('move.stepCost', { ms: moveState(env)!, to: 'yK6' }, 1)).toBe(1);
    const t = act(engine, s, { type: 'move.step', to: 'yK6' });
    expect(t.state.pieces['m']!.loc).toMatchObject({ hex: 'yK6' });
    expect(t.events.some((e) => e.type === 'dice.rolled')).toBe(false);
    expect(engine.currentDecision(t.state)?.kind).not.toBe('ovrEvade');
  });

  it('ovr-leader: the step into N10 offers the leader\'s NTC and each squad\'s, with the woods +1 and the doubled cost', () => {
    const { g, state, submit, check, unit } = load('ovr-leader');
    const s = submit(state, { type: 'move.start', units: [unit(state, 'ge', 'ge.L92'), unit(state, 'ge', 'ge.838'), unit(state, 'ge', 'ge.548')].sort() });
    const env = g.engine.env(s);
    const step = ovrStep(env, moveState(env)!, 'uN10', check(s))!;
    expect(step.refusal).toBeNull();
    expect(step.options.map((o) => o.label)).toEqual(['Overrun the 7-0 (NTC +1 TEM (Woods); 4 MF): leader takes the NTC (exempts all)', 'Overrun the 7-0 (NTC +1 TEM (Woods); 4 MF): each squad takes its own NTC']);
    expect(step.options.map((o) => o.action)).toEqual([{ type: 'move.step', to: 'uN10' }, { type: 'move.step', to: 'uN10', ovr: 'each' }]);
    expect(evadeEntries(env, unit(s, 'ru', 'ru.L70'))).toMatchObject({ slipDisabled: null });
  });

  it('ovr-armed: after the 9-1 stays, the mandatory TPBF panel names him with the LMG', () => {
    for (let i = 0; i < 40; i++) {
      const { g, state, submit, unit } = load('ovr-armed', `movement-entries-${i}`);
      let s = submit(state, { type: 'move.start', units: [unit(state, 'ge', 'ge.L80'), unit(state, 'ge', 'ge.467', 3), unit(state, 'ge', 'ge.447', 1)].sort() });
      s = submit(s, { type: 'move.step', to: 'uN10' });
      if (g.engine.currentDecision(s)?.kind !== 'ovrEvade') continue;
      s = submit(s, { type: 'ovr.stay' });
      expect(tpbfPanel(g.engine.env(s), 'uN10')).toMatchObject({ required: '9-1 with LMG', optional: [] });
      return;
    }
    throw new Error('no seed passed the OVR NTC');
  });
  it('a step by the units going on is no Minimum Move for a unit left behind, nor for a stack that has spent MF (A4.134)', () => {
    const { g, state, submit, unit } = load('min-move');
    const leader = unit(state, 'ge', 'ge.L92');
    const squads = [unit(state, 'ge', 'ge.838'), unit(state, 'ge', 'ge.548')];
    let s = submit(state, { type: 'move.start', units: [leader, ...squads].sort() });
    const to = g.engine.legalActions(s, 'ge').find((a) => a.type === 'move.step')!['to'] as string;
    s = submit(s, { type: 'move.step', to });
    for (let i = 0; i < 5 && g.engine.currentDecision(s)?.owner === 'ru'; i++) s = submit(s, { type: 'defPass' });
    const env = g.engine.env(s);
    const ms = moveState(env)!;
    // One squad has run out of MF; the others step on without it.
    const spent = { ...ms, spent: { ...ms.spent, [squads[1]!]: ms.allowance[squads[1]!]! } };
    const next = g.engine.legalActions(s, 'ge').find((a) => a.type === 'move.step')!['to'] as string;
    expect(minimumMoveNote(env, spent, next, [leader, squads[0]!])).toBeNull();
    // Even for the whole stack: MF were spent this MPh, so a Minimum Move is not allowed (A4.134).
    expect(minimumMoveNote(env, spent, next)).toBeNull();
  });

  it('a spent stack stays open while it may still Double Time, and ends once it may not (A4.5)', () => {
    const { g, state, submit } = load('double-time-late');
    const settle = (s: GameState) => {
      for (let i = 0; i < 5 && g.engine.currentDecision(s)?.owner === 'ru'; i++) s = submit(s, { type: 'defPass' });
      return s;
    };
    const left = (s: GameState) => {
      const ms = moveState(g.engine.env(s))!;
      return ms.units.reduce((m, u) => Math.min(m, (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0)), Infinity);
    };
    let s = state;
    for (const to of ['uP6', 'uO6']) if (left(s) > 0) s = settle(submit(s, { type: 'move.step', to }));
    expect(left(s)).toBe(0);
    let legal = g.engine.legalActions(s, 'ge');
    expect(legal.some((a) => a.type === 'move.doubleTime')).toBe(true);
    expect(moveGoesOn(legal)).toBe(true);
    s = submit(s, legal.find((a) => a.type === 'move.doubleTime')!);
    expect(left(s)).toBe(1);
    const step = g.engine.legalActions(s, 'ge').find((a) => a.type === 'move.step' && left(s) > 0)!;
    s = settle(submit(s, step));
    legal = g.engine.legalActions(s, 'ge');
    expect(left(s)).toBe(0);
    expect(legal.some((a) => a.type === 'move.doubleTime')).toBe(false);
    expect(moveGoesOn(legal)).toBe(false);
  });
});

describe('selected moving stack preview (#354)', () => {
  it('loses the leader bonus immediately on deselection, preserves MF spent, and leaves the saved state untouched', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, startPhase: 'MPh', pieces: [
      { id: 's', def: 'ru.447', side: 'ru', hex: 'yK5' },
      { id: 'l', def: 'ru.L81', side: 'ru', hex: 'yK5' },
    ] });
    let s = act(engine, state, { type: 'move.start', units: ['s', 'l'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'yL5' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    const before = structuredClone(s);
    const preview = previewMovingSelection(engine, s, 'ru', ['s']);
    expect(moveState(engine.env(preview))).toMatchObject({ units: ['s'], allowance: { s: 4 }, spent: { s: 1 } });
    expect(moveState(engine.env(s))).toMatchObject({ allowance: { s: 6, l: 6 } });
    expect(s).toEqual(before);
    expect(previewMovingSelection(engine, s, 'ru', null)).toBe(s);
    expect(previewMovingSelection(engine, s, undefined, ['s'])).toBe(s);
    const stepped = act(engine, s, { type: 'move.step', units: ['s'], to: 'yM6' }).state;
    expect(moveState(engine.env(stepped))).toMatchObject({ units: ['s'], allowance: { s: 4 }, spent: { s: 2 } });
  });
});

describe('a move ends by itself only once MF were spent (SK1 4.0; ASLRB A4.43)', () => {
  // A German 4-6-7 holding a MMG (5 PP) and a mortar (5 PP) against IPC 3: 4 - 7 = no MF. It starts to move, then drops.
  const setup = () =>
    makeEngine({
      scenario: { ...RU_VS_GE, firstSide: 'ge' },
      extra: sk2CoreModules,
      startPhase: 'MPh',
      pieces: [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'yK5' },
        { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
        { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'g' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'yA1' },
      ],
    });

  it('an overloaded unit at no MF is not ended: it drops its weapons and moves', () => {
    const { engine, state } = setup();
    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    const ms = () => moveState({ state: s } as never)!;
    expect(ms().allowance['g']).toBeLessThanOrEqual(0);
    expect(moveEndsItself(ms(), engine.legalActions(s, 'ge'))).toBe(false);
    s = act(engine, s, { type: 'move.drop', sw: 'mmg' }).state;
    expect(ms().allowance['g']).toBe(2);
    s = act(engine, s, { type: 'move.drop', sw: 'mtr' }).state;
    expect(ms().allowance['g']).toBe(4);
    s = act(engine, s, { type: 'move.step', to: 'yK4' }).state;
    expect(s.pieces['g']!.loc).toMatchObject({ hex: 'yK4' });
  });

  it('a stack that has spent all its MF ends by itself', () => {
    const { engine, state } = setup();
    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    s = act(engine, s, { type: 'move.drop', sw: 'mmg' }).state;
    for (const to of ['yK4', 'yK3']) s = act(engine, s, { type: 'move.step', to }).state;
    const ms = moveState({ state: s } as never)!;
    expect(ms.spent['g']).toBe(ms.allowance['g']);
    expect(moveEndsItself(ms, engine.legalActions(s, 'ge'))).toBe(true);
  });
});

describe('the step on the wheel of the hex a moving stack would enter (SK1 3.3)', () => {
  // A 9-1 moving from N5; a broken 7-4-7 of its own side in N6 (where it may go), an enemy 4-6-7 in N4 (where it may not).
  const forces = [
    { side: 'am', units: [], setup: { kind: 'area' as const, description: 'test', hexes: [] } },
    { side: 'ge', units: [], setup: { kind: 'area' as const, description: 'test', hexes: [] } },
  ];
  const setup = () => {
    const { engine, state } = makeEngine({
      scenario: { forces, firstSide: 'am' },
      startPhase: 'MPh',
      pieces: [
        { id: 'l', def: 'am.L91', side: 'am', hex: 'yN5' },
        { id: 'b', def: 'am.747', side: 'am', hex: 'yN6', tags: { broken: true, dm: true } },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'yN4' },
      ],
    });
    const s = act(engine, state, { type: 'move.start', units: ['l'], doubleTime: false, assault: false }).state;
    const env = engine.env(s);
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, 'am') as unknown as Record<string, unknown>[];
    const check = (a: Record<string, unknown>) => engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action);
    return { engine, s, env, legal, check, ms: moveState(env)! };
  };

  it('offers the step into a hex holding other units of its side, with its cost; it moves the stack there', () => {
    const { engine, s, env, legal, check, ms } = setup();
    const entry = moveIntoEntry(env, ms, 'yN6', true, legal, check)!;
    expect(entry).toMatchObject({ label: 'Move into N6 · 1 MF', disabled: null });
    const t = act(engine, s, { type: 'move.step', to: 'yN6' });
    expect(t.state.pieces['l']!.loc).toEqual({ kind: 'hex', hex: 'yN6' });
  });

  it('greys the step where it may not go, with the engine’s reason; nothing for the stack’s own hex or a far hex', () => {
    const { env, legal, check, ms } = setup();
    const entry = moveIntoEntry(env, ms, 'yN4', true, legal, check)!;
    expect(entry.label).toBe('Move into N4');
    expect(entry.disabled).toBe(check({ type: 'move.step', to: 'yN4' }));
    expect(entry.disabled).toBeTruthy();
    expect(moveIntoEntry(env, ms, 'yN5', true, legal, check)).toBeNull();
    expect(moveIntoEntry(env, ms, 'yN9', false, legal, check)).toBeNull();
  });
});

describe('the moving stack\'s exit hint names the ways off the map that are there', () => {
  it('the hex beyond the edge, or the wheel entry by its label; no control "above" (A2.6)', () => {
    expect(EXIT_HINT).toContain('click the green hex beyond the map edge');
    expect(EXIT_HINT).toContain(`right-click the stack and choose ${EXIT_ENTRY}`);
    expect(EXIT_HINT).not.toMatch(/above/);
  });
});
