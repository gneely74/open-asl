import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { activeRout, activeRoutEnds, pendingRouts, planRout, routEscorts, routMfLeft, routStepStrands, sk2CoreModules } from '../src';
import { RU_VS_GE, act, makeEngine, testMap } from './fixtures';

/** The legal `rout.step` of `unit` into `to` (normal or Low Crawl). */
const stepTo = (engine: Engine, s: GameState, side: string, unit: string, to: string, lowCrawl = false) =>
  engine.legalActions(s, side).find((a) => a.type === 'rout.step' && a['unit'] === unit && a['to'] === to && !!a['lowCrawl'] === lowCrawl);
const stepTargets = (engine: Engine, s: GameState, side: string, unit: string, lowCrawl = false) =>
  engine
    .legalActions(s, side)
    .filter((a) => a.type === 'rout.step' && a['unit'] === unit && !!a['lowCrawl'] === lowCrawl)
    .map((a) => a['to'] as string)
    .sort();

/** Board y, American (attacker) routs first. */
describe('Rout Phase', () => {
  it('a rout may not end in a building that is not the nearest shelter, and the refusal names the one it must reach (SK1 3.6)', () => {
    // N5 is open, in the LOS of the German squad in P5. M6 is a Woods-Road hex entered along the road for 1 MF, farther
    // from the German than N5, so it is the nearest shelter and may not be ignored. The stone building M5 costs 2 MF:
    // the rout may pass through it on the way to M6, but not end there.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yM6: { terrain: 'woods', features: ['road:dirt', 'woods-road'] }, yM5: { terrain: 'building-stone', buildingId: 'b-M5' }, yN5: { terrain: 'open', features: ['road:dirt'] } },
      roadHexsides: [['yN5', 'yM6']],
      pieces: [
        { id: 'r', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    expect(stepTargets(engine, state, 'am', 'r')).toContain('yM5');
    const inBuilding = act(engine, state, stepTo(engine, state, 'am', 'r', 'yM5')!).state;
    expect(engine.legalActions(inBuilding, 'am').some((a) => a.type === 'rout.stop')).toBe(false);
    // The refusal says where the rout must end and that this building is not it, not merely that it must go on.
    expect(engine.validate(inBuilding, { type: 'rout.stop', unit: 'r', side: 'am', decisionId: engine.currentDecision(inBuilding)!.id })).toMatch(
      /^Rout must go on to the nearest legal building or woods hex \(M6\); M5 is not it/,
    );
    // M6 ends it.
    const there = act(engine, inBuilding, stepTo(engine, inBuilding, 'am', 'r', 'yM6')!).state;
    expect(engine.legalActions(there, 'am').some((a) => a.type === 'rout.stop')).toBe(true);
  });

  it('only a broken unit under DM may rout (SK1 3.6): one without DM is listed as staying, and its rout is refused', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yA1: { terrain: 'woods' }, yA3: { terrain: 'woods' } },
      pieces: [
        // In woods far from the enemy: no need to rout; with and without DM.
        { id: 'dm', def: 'am.747', side: 'am', hex: 'yA1', tags: { broken: true, dm: true } },
        { id: 'nodm', def: 'am.747', side: 'am', hex: 'yA3', tags: { broken: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yZ10' },
      ],
    });
    const listed = Object.fromEntries(pendingRouts(engine.env(state)).map((r) => [r.unit, r]));
    expect(listed['dm']).toMatchObject({ must: false, cannot: null });
    expect(listed['nodm']).toMatchObject({ must: false, cannot: 'noDm' });
    expect(stepTargets(engine, state, 'am', 'nodm')).toEqual([]);
    expect(stepTargets(engine, state, 'am', 'dm').length).toBeGreaterThan(0);
    // It stays put, and the phase ends without it.
    const s = act(engine, state, { type: 'endPhase' }).state;
    expect(s.pieces['nodm']!.loc).toEqual({ kind: 'hex', hex: 'yA3' });
  });

  it('a broken unit in Open Ground where an enemy could Interdict it must rout (SK1 3.6)', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      // The Interdiction NMC in the open hex M5 on the way: DR 3, passed.
      dice: [2, 1],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    const env = engine.env(state);
    expect(pendingRouts(env)).toEqual([{ unit: 'a1', must: true, reason: { kind: 'openGround', enemy: 'g1', hex: 'yP5' }, done: false, cannot: null }]);
    expect(state.pieces['a1']!.tags['dm']).toBe(true);
    // Neither staying put nor ending the phase is allowed while it has not routed.
    expect(() => act(engine, state, { type: 'rout.stay', unit: 'a1' })).toThrow(/must rout/);
    // The refusal names the units it waits on (the interface shows them as "unit in hex").
    expect(() => act(engine, state, { type: 'endPhase' })).toThrow(/1 unit must rout first: a1$/);
    expect(env.query('phase.endBlocked', {}, null)).toBe('1 unit must rout first: a1');
    expect(engine.legalActions(state, 'am').some((a) => a.type === 'endPhase')).toBe(false);
    // The rout is walked a hex at a time toward the woods: any way that does not close on the enemy will do.
    const targets = stepTargets(engine, state, 'am', 'a1');
    expect(targets).toContain('yM5');
    expect(targets.some((h) => h.startsWith('yO'))).toBe(false);
    const s1 = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yM5')!).state;
    expect(s1.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(activeRout(engine.env(s1))).toMatchObject({ unit: 'a1', path: ['yM5'], spent: 1, reached: false });
    expect(routMfLeft(engine.env(s1), 'a1')).toBe(5);
    // Mid-rout nothing else may happen: no stopping short of the woods, no other unit, no ending the phase.
    expect(engine.legalActions(s1, 'am').some((a) => a.type === 'rout.stop')).toBe(false);
    expect(() => act(engine, s1, { type: 'endPhase' })).toThrow(/not finished routing/);
    expect(stepTargets(engine, s1, 'am', 'a1')).toContain('yL5');
    const s2 = act(engine, s1, stepTo(engine, s1, 'am', 'a1', 'yL5')!).state;
    expect(s2.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    // Nowhere further to go: the rout ended by itself.
    expect(activeRout(engine.env(s2))).toBeUndefined();
  });

  it('SK1 3.6: Open Ground forces a rout only where Interdiction could happen: not through a Hindrance, nor from a pinned or CX enemy', () => {
    const must = (terrain: Record<string, { terrain: string }>, tags: Record<string, boolean> = {}) => {
      const { engine, state } = makeEngine({
        startPhase: 'RtPh',
        terrain: { yL5: { terrain: 'woods' }, ...terrain },
        pieces: [
          { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true } },
          { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5', tags },
        ],
      });
      // A unit that need not rout (and is not under DM) has nothing pending.
      return !!pendingRouts(engine.env(state))[0]?.must;
    };
    expect(must({})).toBe(true);
    // Orchard between: a Hindrance, so no Interdiction and no forced rout (full ASL A10.5 would force it).
    expect(must({ yO5: { terrain: 'orchard' } })).toBe(false);
    expect(must({}, { pinned: true })).toBe(false);
    expect(must({}, { cx: true })).toBe(false);
  });

  it('the player picks the path: Open Ground under the enemy guns is a legal (and Interdicted) way to a building the cover hex also reaches', () => {
    // From L3 the broken leader may make for the stone building in K4 (2 MF) at once,
    // or step into the open in K3 first, under the guns of the American squad in N3, and reach K4 from there.
    const build = (dice: number[]) =>
      makeEngine({
        startPhase: 'RtPh',
        dice,
        terrain: { yK4: { terrain: 'building-stone', buildingId: 'B11' }, yJ3: { terrain: 'building-stone', buildingId: 'B9' } },
        pieces: [
          { id: 'gL', def: 'ge.L80', side: 'ge', hex: 'yL3', tags: { broken: true, dm: true } },
          { id: 'a1', def: 'am.747', side: 'am', hex: 'yN3' },
        ],
      });
    const { engine, state } = build([6, 6]);
    expect(engine.currentDecision(state)!.owner).toBe('ge');
    const s0 = state;
    const targets = stepTargets(engine, s0, 'ge', 'gL');
    expect(targets).toContain('yK4');
    expect(targets).toContain('yK3');
    expect(targets.some((h) => h === 'yM3' || h === 'yM4' || h === 'yM2')).toBe(false);
    // Through K3: Interdicted there (NMC vs morale 8, a 12 is rolled: eliminated).
    const bad = act(engine, s0, stepTo(engine, s0, 'ge', 'gL', 'yK3')!);
    expect(bad.events.some((e) => e.type === 'dice.rolled')).toBe(true);
    expect(bad.state.pieces['gL']!.loc.kind).toBe('eliminated');
    // The careful way: K4, where the rout may stop or go on into the next building hex J3 (SK1 3.6).
    const careful = build([]);
    const c0 = careful.state;
    const c1 = act(careful.engine, c0, stepTo(careful.engine, c0, 'ge', 'gL', 'yK4')!);
    expect(c1.events.some((e) => e.type === 'dice.rolled')).toBe(false);
    expect(activeRout(careful.engine.env(c1.state))).toMatchObject({ unit: 'gL', reached: true });
    expect(careful.engine.legalActions(c1.state, 'ge').some((a) => a.type === 'rout.stop' && a['unit'] === 'gL')).toBe(true);
    // Only shelter hexes from here: J3 (building) yes, open K3/L4 no.
    expect(stepTargets(careful.engine, c1.state, 'ge', 'gL')).toEqual(['yJ3']);
    const c2 = act(careful.engine, c1.state, stepTo(careful.engine, c1.state, 'ge', 'gL', 'yJ3')!).state;
    expect(c2.pieces['gL']!.loc).toEqual({ kind: 'hex', hex: 'yJ3' });
    // And stopping in K4 is just as legal.
    const stopped = act(careful.engine, c1.state, { type: 'rout.stop', unit: 'gL' }).state;
    expect(stopped.pieces['gL']!.loc).toEqual({ kind: 'hex', hex: 'yK4' });
    expect(activeRout(careful.engine.env(stopped))).toBeUndefined();
  });

  it('a broken unit under cover and not adjacent to the enemy may stay', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yN5: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    expect(pendingRouts(engine.env(state))[0]).toMatchObject({ unit: 'a1', must: false });
    const t = act(engine, state, { type: 'rout.stay', unit: 'a1' });
    expect(t.state.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yN5' });
  });

  it('a unit that must rout but has no legal rout path is eliminated for failure to rout', () => {
    const neighbours = testMap().neighbors('yN5');
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true } },
        ...neighbours.map((h, i) => ({ id: `g${i}`, def: 'ge.467', side: 'ge', hex: h })),
      ],
    });
    expect(state.pieces['a1']!.loc.kind).toBe('eliminated');
  });

  it('a step that leaves the rout no way on beside an unbroken Known enemy is legal, is named as stranding, and eliminates the unit (SK1 3.6)', () => {
    // Woods B5 (start), C5, B6 and C6. The German squad in C7 is beside B6 and C6 but out of the LOS of B5 and C5 (the
    // woods in C6 between). Each woods hex costs 2 MF of the 6.
    const woods = { terrain: 'woods' as const };
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yB5: woods, yC5: woods, yB6: woods, yC6: woods },
      pieces: [
        { id: 'r', def: 'am.747', side: 'am', hex: 'yB5', tags: { broken: true, dm: true } },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'yC7' },
      ],
    });
    // Straight into B6 leaves 4 MF to go on with: not stranded.
    expect(stepTo(engine, state, 'am', 'r', 'yB6')).toBeTruthy();
    expect(routStepStrands(engine.env(state), 'r', 'yB6')).toBeNull();
    // Into C5 and back into B5 spends 4 MF; B6 then takes the last 2, beside the squad in C7.
    let s = act(engine, state, stepTo(engine, state, 'am', 'r', 'yC5')!).state;
    s = act(engine, s, stepTo(engine, s, 'am', 'r', 'yB5')!).state;
    expect(routMfLeft(engine.env(s), 'r')).toBe(2);
    expect(routStepStrands(engine.env(s), 'r', 'yC5')).toBeNull();
    expect(routStepStrands(engine.env(s), 'r', 'yB6')?.id).toBe('g');
    // The step is still the player's to take, and it ends in failure to rout.
    s = act(engine, s, stepTo(engine, s, 'am', 'r', 'yB6')!).state;
    expect(s.pieces['r']!.loc.kind).toBe('eliminated');
    expect(activeRout(engine.env(s))).toBeFalsy();
  });

  it('a unit broken during the RtPh by a Leader Loss MC must rout too, and with no legal rout is eliminated (SK1 3.6, ASLRB A10.2)', () => {
    // The broken 8-0 and an unbroken 7-4-7 share N5, ringed by German squads. The 8-0 has no legal rout and is
    // eliminated for failure to rout; the 7-4-7 takes a LLMC (DR 9 vs 7) and breaks, beside unbroken Known enemy
    // units: "During the RtPh a broken unit ... may not end a RtPh adjacent to ... a unbroken Known Enemy Unit".
    const neighbours = testMap().neighbors('yN5');
    const { state } = makeEngine({
      startPhase: 'RtPh',
      dice: [6, 3],
      pieces: [
        { id: 'l1', def: 'am.L80', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        ...neighbours.map((h, i) => ({ id: `g${i}`, def: 'ge.467', side: 'ge', hex: h })),
      ],
    });
    expect(state.pieces['l1']!.loc.kind).toBe('eliminated');
    expect(state.pieces['a1']!.loc.kind).toBe('eliminated');
  });


  it('a shelter no farther from any one Known Enemy Unit than the start may be ignored, though nearer another (SK1 3.6, ASLRB A10.51 EX)', () => {
    // L3 is next to the 4-6-7 in M4 and as far from the one in N6 as the K4 building is. K4 is farther from M4 than L3,
    // but no farther from N6: it may be ignored for the buildings in J3 and K2, 3 MF away.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yK4: { terrain: 'building-stone' }, yJ3: { terrain: 'building-stone' }, yK2: { terrain: 'building-stone' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yL3', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yM4' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'yN6' },
      ],
    });
    const d = (a: string, b: string) => testMap().distance(a, b);
    expect([d('yL3', 'yN6'), d('yK4', 'yN6')]).toEqual([d('yL3', 'yN6'), d('yL3', 'yN6')]);
    expect(d('yK4', 'yM4')).toBeGreaterThan(d('yL3', 'yM4'));
    // Toward K4, or toward J3 and K2 through K3 or L2 (each leads only there).
    expect(stepTargets(engine, state, 'am', 'a1').sort()).toEqual(['yK3', 'yK4', 'yL2']);
  });

  it('a building next door on higher ground may be farther in MF than one two hexes away, and the refusal says so (SK1 3.6, SK4 1.1.1)', () => {
    // The building in M5 is on a hill: its COT of 2 is doubled for crossing the Crest Line uphill, 4 MF. N3 is 3 MF away
    // through the open N4 and farther from the 4-6-7 in N9 than N5, so it is the nearest shelter and M5 may not be entered.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      extra: [...sk2CoreModules],
      terrain: { yM5: { terrain: 'building-stone', elevation: 1 }, yN3: { terrain: 'building-stone' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yN9' },
      ],
    });
    expect(stepTargets(engine, state, 'am', 'a1')).not.toContain('yM5');
    expect(stepTargets(engine, state, 'am', 'a1')).toContain('yN4');
    const why = engine.validate(state, { type: 'rout.step', unit: 'a1', to: 'yM5', side: 'am', decisionId: engine.currentDecision(state)!.id });
    expect(why).toMatch(/\(N3\)/);
    expect(why).toMatch(/M5 is a building or woods hex too, but 4 MF away against 3 for N3/);
  });

  it('a rout may not leave the mapboard, and the refusal says so (ASLRB A2.6)', () => {
    // A1 is a board-edge hex; A0 is the imaginary off-board hex beyond it (A2.6), drawn but not on the map.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yA1', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yC2' },
      ],
    });
    expect(stepTargets(engine, state, 'am', 'a1')).not.toContain('yA0');
    const why = engine.validate(state, { type: 'rout.step', unit: 'a1', to: 'yA0', side: 'am', decisionId: engine.currentDecision(state)!.id });
    expect(why).toBe('The mapboard cannot be left during the RtPh (ASLRB A2.6)');
  });

  it('a rout may not enter a hex it would overstack, so a full shelter is ignored (SK1 3.6)', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yO5: { terrain: 'orchard' }, yL5: { terrain: 'woods' } },
      pieces: [
        // Under DM, so it may rout (the orchard's Hindrance means it need not: SK1 3.6).
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        // The woods at L5 already hold three squads: full.
        { id: 'f1', def: 'am.747', side: 'am', hex: 'yL5' },
        { id: 'f2', def: 'am.747', side: 'am', hex: 'yL5' },
        { id: 'f3', def: 'am.747', side: 'am', hex: 'yL5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    const env = engine.env(state);
    expect(pendingRouts(env)[0]).toMatchObject({ unit: 'a1' });
    // Walk the rout wherever it may go: it never ends in L5.
    let s = state;
    for (let i = 0; i < 8; i++) {
      const steps = engine.legalActions(s, 'am').filter((a) => a.type === 'rout.step' && a['unit'] === 'a1' && !a['lowCrawl']);
      expect(steps.some((a) => a['to'] === 'yL5')).toBe(false);
      if (!steps.length) break;
      s = act(engine, s, steps[0]!).state;
    }
    expect(s.pieces['a1']!.loc).not.toEqual({ kind: 'hex', hex: 'yL5' });
  });

  it('failure to rout that takes another unit with it (Leader Loss) leaves no rout to plan for the dead', () => {
    const neighbours = testMap().neighbors('yN5');
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      // The leader is eliminated first; the Leader Loss Morale Check rolls an original 12 and kills the broken half-squad.
      dice: [6, 6, 6, 6],
      pieces: [
        { id: 'a0', def: 'am.L91', side: 'am', hex: 'yN5', tags: { broken: true } },
        { id: 'a1', def: 'am.347', side: 'am', hex: 'yN5', tags: { broken: true } },
        ...neighbours.map((h, i) => ({ id: `g${i}`, def: 'ge.467', side: 'ge', hex: h })),
      ],
    });
    expect(state.pieces['a0']!.loc.kind).toBe('eliminated');
    expect(state.pieces['a1']!.loc.kind).toBe('eliminated');
  });

  it('a Good Order leader may rout with a broken unit, adds his DRM to the Interdiction NMC, and dies if it fails (SK1 3.6)', () => {
    // Open Ground all the way from yN5 to the woods at yL5, German squad at yP5 in LOS: both steps are interdicted.
    const build = (dice: number[]) =>
      makeEngine({
        startPhase: 'RtPh',
        terrain: { yL5: { terrain: 'woods' } },
        dice,
        pieces: [
          { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
          { id: 'aL', def: 'am.L91', side: 'am', hex: 'yN5' },
          { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
        ],
      });
    const { engine, state } = build([3, 4, 3, 4]);
    expect(routEscorts(engine.env(state), 'a1')).toEqual(['aL']);
    const first = stepTo(engine, state, 'am', 'a1', 'yM5')!;
    // A 7 against morale 7 pins the unit at the first hex; with the leader's -1 it passes and the rout goes on.
    const alone = act(engine, state, first).state;
    expect(alone.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(activeRout(engine.env(alone))).toBeUndefined();
    // The Pin result is placed (SK4 3.6 "suffers a pin result"), so the board says why the rout stopped; it comes off
    // when the Player Turn ends, as any Pin does.
    expect(alone.pieces['a1']!.tags['pinned']).toBe(true);
    let next = alone;
    for (let i = 0; i < 20 && next.attacker === state.attacker; i++) {
      const d = engine.currentDecision(next)!;
      next = act(engine, next, { type: 'endPhase', side: d.owner }).state;
    }
    expect(next.attacker).not.toBe(state.attacker);
    expect(next.pieces['a1']!.tags['pinned']).toBeUndefined();
    const together = act(engine, state, { ...first, leaders: ['aL'] }).state;
    expect(together.pieces['aL']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(activeRout(engine.env(together))).toMatchObject({ unit: 'a1', escort: ['aL'] });
    // Leaders join at the first hex only.
    expect(() => act(engine, together, { ...stepTo(engine, together, 'am', 'a1', 'yL5')!, leaders: ['aL'] })).toThrow(/first hex/);
    const done = act(engine, together, stepTo(engine, together, 'am', 'a1', 'yL5')!).state;
    expect(done.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(done.pieces['aL']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(done.pieces['aL']!.tags['broken']).toBeFalsy();
    expect(routEscorts(engine.env(done), 'a1')).toEqual([]);
    // A failed Interdiction MC reduces the unit and eliminates the leader with it.
    const bad = build([6, 5]);
    const t = act(bad.engine, bad.state, { ...first, leaders: ['aL'] });
    expect(t.state.pieces['aL']!.loc.kind).toBe('eliminated');
    expect(t.state.pieces['a1']!.loc.kind).not.toBe('eliminated');
    // A pinned or broken leader may not go along.
    const pinned = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'aL', def: 'am.L91', side: 'am', hex: 'yN5', tags: { pinned: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    expect(routEscorts(pinned.engine.env(pinned.state), 'a1')).toEqual([]);
    expect(() => act(pinned.engine, pinned.state, { ...first, leaders: ['aL'] })).toThrow(/cannot rout with/);
  });

  it('a stack routs one unit at a time, each walked to the woods: MMC with a Good Order leader along, then another MMC, then a broken leader (SK1 3.6)', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      dice: Array(12).fill(1),
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'a2', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'aB', def: 'am.L91', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'aL', def: 'am.L91', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    // The broken leader routs in his own right; the Good Order one only as an escort.
    expect(pendingRouts(engine.env(state)).map((r) => r.unit)).toEqual(['a1', 'a2', 'aB']);
    let s = act(engine, state, { ...stepTo(engine, state, 'am', 'a1', 'yM5')!, leaders: ['aL'] }).state;
    // While a1 is on its way nobody else may start.
    expect(stepTargets(engine, s, 'am', 'a2')).toEqual([]);
    expect(() => act(engine, s, { type: 'rout.step', unit: 'a2', to: 'yM5' })).toThrow(/not finished routing/);
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yL5')!).state;
    for (const u of ['a2', 'aB']) {
      s = act(engine, s, stepTo(engine, s, 'am', u, 'yM5')!).state;
      s = act(engine, s, stepTo(engine, s, 'am', u, 'yL5')!).state;
    }
    for (const id of ['a1', 'a2', 'aB', 'aL']) expect(s.pieces[id]!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(s.pieces['aL']!.tags['broken']).toBeFalsy();
    expect(pendingRouts(engine.env(s)).every((r) => r.done)).toBe(true);
  });

  it('Low Crawl is a one-hex rout that uses every MF and cannot be Interdicted', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    expect(stepTargets(engine, state, 'am', 'a1', true)).toContain('yM5');
    const t = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yM5', true)!);
    expect(t.events.some((e) => e.type === 'dice.rolled')).toBe(false);
    expect(t.state.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(activeRout(engine.env(t.state))).toBeUndefined();
  });

  it('each rout step says on its state event whether it was a Low Crawl and why it was or was not open to Interdiction', () => {
    const stepOf = (t: { events: { type: string; payload: unknown }[] }) => (t.events.find((e) => e.type === 'sk1.rout.state' && (e.payload as { step?: unknown }).step)?.payload as { step?: unknown }).step;
    const opts = (g1: string) => ({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      dice: [2, 1],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: g1 },
      ],
    });
    // Into Open Ground in the German's Normal Range and clear LOS: Interdiction, by g1.
    const { engine, state } = makeEngine(opts('yP5'));
    const t1 = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yM5')!);
    expect(stepOf(t1)).toEqual({ unit: 'a1', to: 'yM5', lowCrawl: false, interdiction: 'checked', by: ['g1'], byFrom: ['yP5'] });
    // On into the woods: not Open Ground.
    const t2 = act(engine, t1.state, stepTo(engine, t1.state, 'am', 'a1', 'yL5')!);
    expect(stepOf(t2)).toEqual({ unit: 'a1', to: 'yL5', lowCrawl: false, interdiction: 'notOpen' });
    // A Low Crawl into the same Open Ground hex: never Interdicted.
    const t3 = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yM5', true)!);
    expect(stepOf(t3)).toEqual({ unit: 'a1', to: 'yM5', lowCrawl: true, interdiction: 'lowCrawl' });
    // Open Ground with the only German far out of Normal Range (the rout runs away from it, east): no enemy able to interdict.
    const far = makeEngine(opts('yA1'));
    const t4 = act(far.engine, far.state, stepTo(far.engine, far.state, 'am', 'a1', 'yO5')!);
    expect(stepOf(t4)).toEqual({ unit: 'a1', to: 'yO5', lowCrawl: false, interdiction: 'none' });
    // The step rides on the state event the step always emitted: no event of its own.
    expect(t4.events.map((e) => e.type)).not.toContain('sk1.rout.step');
  });

  it('two broken units of one hex both Low Crawl into the same hex, neither Interdicted (tester report)', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'a2', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    let s = state;
    for (const u of ['a1', 'a2']) {
      const t = act(engine, s, stepTo(engine, s, 'am', u, 'yM5', true)!);
      expect(t.events.some((e) => e.type === 'dice.rolled'), u).toBe(false);
      s = t.state;
      expect(s.pieces[u]!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
      expect(activeRout(engine.env(s))).toBeUndefined();
    }
  });

  it('a rout is never offered into a hex beside an unbroken Known enemy unit, where it would be eliminated (SK1 3.6)', () => {
    // a1 need not rout (woods, the enemy two hexes off behind the N4 woods). Its other neighbours are full, so the only
    // hex it could enter is N4, beside g1. N4 is the nearest woods, which the rout must make for (g1 is out of a1's LOS),
    // but it may not stop beside g1 and has nowhere to go on to: ending there eliminates it. So it is offered no rout
    // and simply stays.
    const full = ['yO5', 'yO6', 'yN6', 'yM6', 'yM5'].flatMap((h) => [0, 1, 2].map((i) => ({ id: `f${h}${i}`, def: 'am.747', side: 'am', hex: h })));
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yN5: { terrain: 'woods' }, yN4: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yN3' },
        ...full,
      ],
    });
    expect([...planRout(engine.env(state), 'a1').destinations]).toEqual(['yN4']);
    expect(stepTargets(engine, state, 'am', 'a1')).toEqual([]);
    expect(stepTargets(engine, state, 'am', 'a1', true)).toEqual([]);
    let s = state;
    for (let i = 0; i < 6 && s.phase === 'RtPh'; i++) {
      const side = engine.legalActions(s, 'am').length ? 'am' : 'ge';
      const next = engine.legalActions(s, side).find((a) => a.type === 'rout.stay' || a.type === 'endPhase');
      if (!next) break;
      s = act(engine, s, next).state;
    }
    expect(s.phase).not.toBe('RtPh');
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yN5' });
  });

  it('woods beside an enemy out of its LOS are made for but are no place to stop; it goes on to any hex the restrictions allow (SK1 3.6)', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yN5: { terrain: 'woods' }, yN4: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yN3' },
      ],
    });
    // N4 is the nearest woods, and g1 behind it is out of a1's LOS: N4 is where the rout must make for.
    const plan = planRout(engine.env(state), 'a1');
    expect(plan.sheltered).toBe(true);
    expect([...plan.destinations]).toEqual(['yN4']);
    // There g1 is beside it: it may not stop, and with no other building or woods in reach it may go on to any hex not
    // beside an unbroken Known enemy unit.
    const s = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yN4')!).state;
    expect(engine.legalActions(s, 'am').some((a) => a.type === 'rout.stop')).toBe(false);
    const ends = activeRoutEnds(engine.env(s));
    expect(ends).toBeNull();
    const on = stepTargets(engine, s, 'am', 'a1');
    expect(on.length).toBeGreaterThan(0);
    for (const h of testMap().neighbors('yN3')) expect(on).not.toContain(h);
  });

  it('with no building or woods within reach the unit may rout up to its MF in any legal direction and stop where it likes', () => {
    // The test board is Open Ground throughout: the plan has no shelters, so any hex away from the enemy will do.
    // Interdicted at every hex (low dice: passed).
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      dice: Array(12).fill(1),
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    let s = state;
    for (const h of ['yM5', 'yL5', 'yK5']) s = act(engine, s, stepTo(engine, s, 'am', 'a1', h)!).state;
    expect(activeRout(engine.env(s))).toMatchObject({ unit: 'a1', spent: 3, sheltered: false });
    expect(stepTargets(engine, s, 'am', 'a1').length).toBeGreaterThan(0);
    expect(engine.legalActions(s, 'am').some((a) => a.type === 'rout.stop')).toBe(true);
    const stopped = act(engine, s, { type: 'rout.stop', unit: 'a1' }).state;
    expect(stopped.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yK5' });
  });

  it('a rout ends in the first building or woods it reaches unless the next hex is one too, MF left or not (SK1 3.6, A10.51)', () => {
    // I3 (open) to the stone building in I4 (2 MF), straight on into the next building in I5 (4 MF), and
    // no further: nothing beside I5 is a building or woods here (H7 and J7 are two hexes on), so the 2 MF
    // left are forfeit.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: {
        yI4: { terrain: 'building-stone', buildingId: 'B6' },
        yI5: { terrain: 'building-stone', buildingId: 'B7' },
        yH7: { terrain: 'woods' },
        yJ7: { terrain: 'woods' },
      },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yI3', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yI1' },
      ],
    });
    expect(routMfLeft(engine.env(state), 'a1')).toBe(6);
    let s = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yI4')!).state;
    // In I4 the rout may stop, or go on directly into the next building.
    expect(engine.legalActions(s, 'am').some((a) => a.type === 'rout.stop')).toBe(true);
    expect(stepTargets(engine, s, 'am', 'a1')).toEqual(['yI5']);
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yI5')!).state;
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yI5' });
    // 4 MF spent, 2 left, but no building or woods next door: the rout ended by itself.
    expect(activeRout(engine.env(s))).toBeUndefined();
  });

  it('a rout from building to building runs to its full 6 MF: J3, I4, I5 and I6 on board y (tester report, ASLRB B23.1)', () => {
    // Board y as printed: I6 holds three small buildings, none touching the centre dot, which still makes
    // it a building hex (B23.1). The import once read I6 as open ground and stopped this rout in I5.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: {
        yJ3: { terrain: 'building-stone', buildingId: 'B9' },
        yI4: { terrain: 'building-stone', buildingId: 'B6' },
        yI5: { terrain: 'building-stone', buildingId: 'B7' },
        yI6: { terrain: 'building-stone', buildingId: 'B39' },
      },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yJ3', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yK3' },
      ],
    });
    let s = state;
    for (const h of ['yI4', 'yI5', 'yI6']) {
      expect(activeRout(engine.env(s))?.spent ?? 0).toBeLessThan(6);
      s = act(engine, s, stepTo(engine, s, 'am', 'a1', h)!).state;
    }
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yI6' });
    expect(activeRout(engine.env(s))).toBeUndefined();
  });

  it('a step that brings an enemy into view closes the ROUT END toward it; the rout doubles back through its start to the other (ASLRB A10.51)', () => {
    // S3 on boards y/z: a broken squad routed out of a woods hex into an orchard, from where an enemy far off came
    // into view. The woods ahead was toward it, so the only way on was back through the start hex to a building;
    // the board still marked the closed woods as ROUT END and the game looked frozen. Here: woods M5 (start),
    // open L5, woods K5 (toward the German in H5, out of M5's view) and the building O5 the other way.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yM5: { terrain: 'woods' }, yK5: { terrain: 'woods' }, yO5: { terrain: 'building-stone', buildingId: 'B1' } },
      // The Interdiction NMCs entering L5 and N5 in the German's view: DR 2, passed.
      dice: [1, 1, 1, 1],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yM5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yH5' },
      ],
    });
    expect(stepTargets(engine, state, 'am', 'a1')).toEqual(expect.arrayContaining(['yL5', 'yN5']));
    let s = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yL5')!).state;
    const env = engine.env(s);
    expect(activeRout(env)).toMatchObject({ destinations: ['yK5', 'yO5'], seen: [], spent: 1 });
    // From L5 the German is in view and K5 is closer to him: closed. O5 is still in reach, back through M5 (6 MF).
    expect(stepTargets(engine, s, 'am', 'a1')).not.toContain('yK5');
    expect(stepTargets(engine, s, 'am', 'a1')).toContain('yM5');
    expect([...activeRoutEnds(env)!]).toEqual(['yO5']);
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yM5')!).state;
    // Back in the start hex it may not stop: it walks on to the building.
    expect(engine.legalActions(s, 'am').some((a) => a.type === 'rout.stop')).toBe(false);
    expect([...activeRoutEnds(engine.env(s))!]).toEqual(['yO5']);
    for (const h of ['yN5', 'yO5']) s = act(engine, s, stepTo(engine, s, 'am', 'a1', h)!).state;
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yO5' });
    expect(activeRout(engine.env(s))).toBeUndefined();
    expect(activeRoutEnds(engine.env(s))).toBeNull();
  });

  it('a rout may chain building/woods hexes, one entered directly after another, until its MF run out (SK1 3.6, A10.51)', () => {
    // I3 open, then I4 and I5 (buildings) and I6 (woods): 2 + 2 + 2 = 6 MF, every step straight into more cover.
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: {
        yI4: { terrain: 'building-stone', buildingId: 'B6' },
        yI5: { terrain: 'building-stone', buildingId: 'B7' },
        yI6: { terrain: 'woods' },
        yI7: { terrain: 'woods' },
      },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yI3', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yI1' },
      ],
    });
    let s = state;
    for (const h of ['yI4', 'yI5']) {
      s = act(engine, s, stepTo(engine, s, 'am', 'a1', h)!).state;
      expect(activeRout(engine.env(s))).toBeDefined();
    }
    expect(stepTargets(engine, s, 'am', 'a1')).toEqual(['yI6']);
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yI6')!).state;
    // Woods in I7 is next, but 6 MF are spent.
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yI6' });
    expect(activeRout(engine.env(s))).toBeUndefined();
  });

  it('a whole-path rout (older recordings) is still accepted and walked the same way', () => {
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      dice: [1, 1, 1, 1],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    expect(engine.legalActions(state, 'am').some((a) => a.type === 'rout')).toBe(false);
    const whole: Omit<Action, 'decisionId' | 'side'> = { type: 'rout', unit: 'a1', path: ['yM5', 'yL5'] };
    const t = act(engine, state, whole);
    expect(t.state.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(activeRout(engine.env(t.state))).toBeUndefined();
    expect(() => act(engine, state, { type: 'rout', unit: 'a1', path: ['yM5'] })).toThrow(/nearest legal building or woods/);
  });
});

/**
 * SK1 3.6: "A routing unit must move to the nearest (in MF) building or woods hex within 6 MF." The restrictions on the
 * way count only enemy units in its LOS ("Otherwise a routing unit may move towards an enemy unit"), so woods beside an
 * enemy it cannot see are still where it must go. There it may not stop ("Upon reaching the nearest legal woods or
 * building hex not adjacent to an enemy unit, a routing unit must stop"), and it goes on with the MF left.
 */
describe('The nearest woods beside an enemy out of the router\'s LOS (SK1 3.6)', () => {
  // a1 broken in Open Ground at N5, beside g2 in O6. g1 in N3 is out of its LOS behind the N4 woods. N4 (2 MF) is nearer
  // than the L5 woods (3 MF, through the open M5).
  const setup = (dice: number[] = []) =>
    makeEngine({
      startPhase: 'RtPh',
      dice,
      terrain: { yN4: { terrain: 'woods' }, yL5: { terrain: 'woods' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yN3' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'yO6' },
      ],
    });

  it('must make for N4, so it may not Low Crawl into the open M5 toward the farther L5', () => {
    const { engine, state } = setup();
    expect([...planRout(engine.env(state), 'a1').destinations]).toEqual(['yN4']);
    expect(stepTargets(engine, state, 'am', 'a1')).toContain('yN4');
    // A Low Crawl ends the rout: into M5 it heads away from N4; into N4 it would end beside g1.
    expect(stepTargets(engine, state, 'am', 'a1', true)).toEqual([]);
  });

  it('in N4 it sees g1 and may not stop; it goes on through M5, open to Interdiction by g2, to the L5 woods', () => {
    // Interdiction NMC in M5: DR 2+1 passes.
    const { engine, state } = setup([2, 1, 6, 6]);
    let s = act(engine, state, stepTo(engine, state, 'am', 'a1', 'yN4')!).state;
    expect(engine.legalActions(s, 'am').some((a) => a.type === 'rout.stop')).toBe(false);
    expect([...activeRoutEnds(engine.env(s))!]).toEqual(['yL5']);
    // Not into M4 or O5 (beside g1 again), only on toward L5.
    expect(stepTargets(engine, s, 'am', 'a1')).toEqual(['yM5']);
    const t = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yM5')!);
    expect(t.events.some((e) => e.type === 'dice.rolled')).toBe(true);
    s = t.state;
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yL5')!).state;
    if (activeRout(engine.env(s))) s = act(engine, s, engine.legalActions(s, 'am').find((a) => a.type === 'rout.stop')!).state;
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(activeRout(engine.env(s))).toBeUndefined();
  });
});

/**
 * SK1 3.6: "All broken units, except wounded SMC, have 6 MF for use in the RtPh"; a leader routing with a broken unit
 * "must remain with the unit throughout the RtPh". A wounded leader has three MF (ASLRB A17.2, "even ... during the
 * RtPh"), so the two rout together only as far as three MF reach.
 */
describe('A wounded leader routing with a broken unit (SK1 3.6)', () => {
  // a1 broken in Open Ground at N5 beside g2 in O6, with the wounded aL. The nearest building, K5, is 4 MF away
  // (M5, L5 open; K5 two MF), or the L5 woods 3 MF away when `woods`.
  const setup = (woods: boolean, wounded = 1) =>
    makeEngine({
      startPhase: 'RtPh',
      dice: [2, 1, 2, 1, 2, 1, 2, 1],
      terrain: woods ? { yL5: { terrain: 'woods' } } : { yK5: { terrain: 'building-stone' } },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'aL', def: 'am.L80', side: 'am', hex: 'yN5', tags: wounded ? { wounds: wounded } : {} },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'yO6' },
      ],
    });

  it('a building 4 MF away is beyond the pair: the squad may rout there alone, not with him', () => {
    const { engine, state } = setup(false);
    expect([...planRout(engine.env(state), 'a1').destinations]).toEqual(['yK5']);
    const first = stepTo(engine, state, 'am', 'a1', 'yM5')!;
    expect(first).toBeDefined();
    expect(() => act(engine, state, { ...first, leaders: ['aL'] })).toThrow();
    let s = act(engine, state, first).state;
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yL5')!).state;
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yK5')!).state;
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yK5' });
    expect(s.pieces['aL']!.loc).toEqual({ kind: 'hex', hex: 'yN5' });
  });

  it('woods 3 MF away are within his three MF: the two rout together', () => {
    const { engine, state } = setup(true);
    let s = act(engine, state, { ...stepTo(engine, state, 'am', 'a1', 'yM5')!, leaders: ['aL'] }).state;
    expect(routMfLeft(engine.env(s), 'a1')).toBe(2);
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yL5')!).state;
    expect(s.pieces['a1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(s.pieces['aL']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
  });

  it('an unwounded leader goes the whole 4 MF with the squad', () => {
    const { engine, state } = setup(false, 0);
    let s = act(engine, state, { ...stepTo(engine, state, 'am', 'a1', 'yM5')!, leaders: ['aL'] }).state;
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yL5')!).state;
    s = act(engine, s, stepTo(engine, s, 'am', 'a1', 'yK5')!).state;
    expect(s.pieces['aL']!.loc).toEqual({ kind: 'hex', hex: 'yK5' });
  });
});

describe('Rout within the starting building (tester report, 2026-11-03)', () => {
  // S2 on board z: two broken German squads in the stone building B31 (L6 and L7), Russians in N7
  // and in the building across the road (O6, O7). L7 is the nearest building hex to L6 and not beside
  // an enemy: SK1 3.6 names "the nearest (in MF) building or woods hex" and only *permits* routing
  // out of the starting building ("may always rout out"); ASLRB A10.51 says a unit "need not consider"
  // a hex of its own building as closest only "if it prefers to rout out of that building altogether".
  const setup = () =>
    makeEngine({
      board: 'z',
      scenario: { ...RU_VS_GE, firstSide: 'ru' },
      startPhase: 'RtPh',
      terrain: {
        zL5: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL6: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL7: { terrain: 'building-stone', buildingId: 'z-B31' },
        zM6: { terrain: 'building-stone', buildingId: 'z-B31' },
        zM7: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL8: { terrain: 'building-stone', buildingId: 'z-B27' },
        zM8: { terrain: 'building-stone', buildingId: 'z-B33' },
        zO6: { terrain: 'building-stone', buildingId: 'z-B37' },
        zO7: { terrain: 'building-stone', buildingId: 'z-B37' },
      },
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zL6', tags: { broken: true, dm: true } },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'zL7', tags: { broken: true, dm: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zN7' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zO6' },
        { id: 'r3', def: 'ru.447', side: 'ru', hex: 'zO7' },
      ],
    });

  it('L6 may rout to L7, the nearest building hex of its own building', () => {
    const { engine, state: s } = setup();
    // Russians rout first (ATTACKER); nothing of theirs is broken, so it is the Germans' step at once.
    expect(s.phase).toBe('RtPh');
    expect(stepTargets(engine, s, 'ge', 'g1')).toContain('zL7');
    const s1 = act(engine, s, stepTo(engine, s, 'ge', 'g1', 'zL7')!).state;
    expect(s1.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'zL7' });
    // L7 is a destination: the rout may end there.
    expect(engine.legalActions(s1, 'ge').some((a) => a.type === 'rout.stop' && a['unit'] === 'g1')).toBe(true);
  });

  it('L6 may instead leave the building altogether (SK1 3.6 "may always rout out of a building")', () => {
    const { engine, state: s } = setup();
    // Out through K6/K7 (open) away from the Russians: a legal first step, not only L7.
    const targets = stepTargets(engine, s, 'ge', 'g1');
    expect(targets.some((h) => h.startsWith('zK'))).toBe(true);
  });

  // M6 starts in the same building, a Russian squad beside it in L5 (another in O2). Its nearest shelters are
  // M7 (its own building) and the building across the road (O6, O7); M8, another building one hex past M7, is farther.
  const fromM6 = () =>
    makeEngine({
      board: 'z',
      scenario: { ...RU_VS_GE, firstSide: 'ru' },
      startPhase: 'RtPh',
      terrain: {
        zL5: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL6: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL7: { terrain: 'building-stone', buildingId: 'z-B31' },
        zM6: { terrain: 'building-stone', buildingId: 'z-B31' },
        zM7: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL8: { terrain: 'building-stone', buildingId: 'z-B27' },
        zM8: { terrain: 'building-stone', buildingId: 'z-B33' },
        zO6: { terrain: 'building-stone', buildingId: 'z-B37' },
        zO7: { terrain: 'building-stone', buildingId: 'z-B37' },
      },
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zM6', tags: { broken: true, dm: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zL5' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zO2' },
      ],
    });

  it('from M7, a hex of its own building it was free not to ignore, the rout goes straight on into the M8 building (SK1 3.6 "can immediately enter another building")', () => {
    const { engine, state: s } = fromM6();
    const s1 = act(engine, s, stepTo(engine, s, 'ge', 'g1', 'zM7')!).state;
    expect(engine.legalActions(s1, 'ge').some((a) => a.type === 'rout.stop' && a['unit'] === 'g1')).toBe(true);
    expect(stepTargets(engine, s1, 'ge', 'g1')).toContain('zM8');
    expect([...activeRoutEnds(engine.env(s1))!]).toContain('zM8');
    const s2 = act(engine, s1, stepTo(engine, s1, 'ge', 'g1', 'zM8')!).state;
    expect(s2.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'zM8' });
    // In M8 it has reached shelter outside its building: it may stop, or go on only into more building or woods.
    expect(engine.legalActions(s2, 'ge').some((a) => a.type === 'rout.stop' && a['unit'] === 'g1')).toBe(true);
    for (const h of stepTargets(engine, s2, 'ge', 'g1')) expect(['zL8', 'zM7', 'zL7']).toContain(h);
    const done = act(engine, s2, engine.legalActions(s2, 'ge').find((a) => a.type === 'rout.stop')!).state;
    expect(activeRout(engine.env(done))).toBeFalsy();
    expect(done.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'zM8' });
  });

  // SK1 3.6 "Upon reaching the nearest legal woods or building hex ... must stop ... unless the unit can immediately enter
  // another building or woods hex": another building hex, even of the same building. Board z's stone building
  // M7-M6-L6-L5: a broken German squad in M7 with Russians beside it in L8 and M8 (other buildings in M5 and K5, and O6-O7
  // three MF off) routs into M6, a nearest hex of its own building, then into L5, a farther hex of that building.
  const fromM7 = () =>
    makeEngine({
      board: 'z',
      scenario: { ...RU_VS_GE, firstSide: 'ru' },
      startPhase: 'RtPh',
      terrain: {
        zM7: { terrain: 'building-stone', buildingId: 'z-B31' },
        zM6: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL6: { terrain: 'building-stone', buildingId: 'z-B31' },
        zL5: { terrain: 'building-stone', buildingId: 'z-B31' },
        zM5: { terrain: 'building-stone', buildingId: 'z-B32' },
        zK5: { terrain: 'building-stone', buildingId: 'z-B29' },
        zO6: { terrain: 'building-stone', buildingId: 'z-B37' },
        zO7: { terrain: 'building-stone', buildingId: 'z-B37' },
      },
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zM7', tags: { broken: true, dm: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zL8' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zM8' },
      ],
    });

  it('from M6, a nearest hex of its own building, the rout goes on into L5 of that same building and may end there (SK1 3.6)', () => {
    const { engine, state: s } = fromM7();
    const s1 = act(engine, s, stepTo(engine, s, 'ge', 'g1', 'zM6')!).state;
    expect(stepTargets(engine, s1, 'ge', 'g1')).toContain('zL5');
    const s2 = act(engine, s1, stepTo(engine, s1, 'ge', 'g1', 'zL5')!).state;
    expect(s2.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'zL5' });
    expect([...activeRoutEnds(engine.env(s2))!]).toContain('zL5');
    const stop = engine.legalActions(s2, 'ge').find((a) => a.type === 'rout.stop' && a['unit'] === 'g1');
    expect(stop).toBeTruthy();
    const done = act(engine, s2, stop!).state;
    expect(activeRout(engine.env(done))).toBeFalsy();
    expect(done.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'zL5' });
  });

  it('stepping on through its own building never binds it to shelter: from M6 it may still rout out, from L5 on into M5 or K5', () => {
    const { engine, state: s } = fromM7();
    const m6 = act(engine, s, stepTo(engine, s, 'ge', 'g1', 'zM6')!).state;
    // Out of the building into Open Ground (SK1 3.6 "may always rout out of a building in which it begins its RtPh").
    expect(stepTargets(engine, m6, 'ge', 'g1')).toEqual(['zL5', 'zM5', 'zN5', 'zN6']);
    const l5 = act(engine, m6, stepTo(engine, m6, 'ge', 'g1', 'zL5')!).state;
    // Two MF left: the other buildings beside L5 (Open Ground would leave it short of any shelter).
    expect(stepTargets(engine, l5, 'ge', 'g1')).toEqual(['zK5', 'zM5']);
    const m5 = act(engine, l5, stepTo(engine, l5, 'ge', 'g1', 'zM5')!).state;
    expect(m5.pieces['g1']!.loc).toEqual({ kind: 'hex', hex: 'zM5' });
    expect(activeRout(engine.env(m5))).toBeFalsy();
  });
});
