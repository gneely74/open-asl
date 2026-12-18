import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_SCENARIO, ASL_TESTBED_VEHICLES_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { fieldOfFireIllegal, firstFireTargets, hexNamer, moveState, type FireDeclaration, type FireMode } from '@asl/rules';
import { fieldOfFireChoices, withUnambiguousFieldOfFire, fireButtonLabel, mgFieldsOfFire, mgWheelEntries, helperChoices, laneChoices, laneDrawings, lanePeekLines, lanePills, lanePreviews, lanesAt, lanesOnBoard, laneSnapChoices, nextLaneId, laneGrainHints, orderDrawings, orderHandles, placementFor, placementHandles, placementsAt, previewDrawing, sprayLaneEntries, weaponEntries } from '../src/game/mgRules';
import { describeEvents } from '../src/game/describe';
import { sprayEntries, sprayGroupItems } from '../src/game/sprayingFire';

/** A test bed with a fixture's actions applied. */
function load(id: string, sc = ASL_TESTBED_SCENARIO) {
  const g = newGame(sc, 'mg-web');
  let state = g.state;
  for (const a of fixtureActions(g.engine, g.state, id)) state = g.engine.submit(state, a).state;
  return { engine: g.engine, state };
}
const unit = (s: GameState, side: string, def: string, n = 1) =>
  Object.values(s.pieces)
    .filter((p) => p.side === side && p.defId === def)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;
const submit = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.submit(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
const checker = (engine: Engine, s: GameState) => (a: { type: string; sw: string }) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
const nameOf = (s: GameState) => (id: string) => s.pieces[id]?.defId.split('.').pop() ?? id;

describe('Fire Lanes in the app (ASLRB A9.22, A9.221, A9.223)', () => {
  it('the fire panel offers a Fire Lane box on the HMG, the Fire button names it; a lone SMC\'s MG is greyed with the reason', () => {
    const { engine, state } = load('fire-lane');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR6' }).state;
    const env = engine.env(s);
    const hmg = unit(s, 'ru', 'ru.HMG');
    const decl: FireDeclaration = { units: [], sw: [hmg], target: 'uR6' };
    const [c] = laneChoices(env, decl, 'first', 'ru', nameOf(s));
    expect(c).toMatchObject({ mg: hmg, label: 'Fire Lane (HMG)', disabled: false });
    expect(fireButtonLabel({ ...decl, fireLane: [hmg] }, nameOf(s))).toBe('Fire (HMG lays a Fire Lane)');
    // Marked First Fire: greyed with the engine's reason.
    const marked = { ...s, pieces: { ...s.pieces, [hmg]: { ...s.pieces[hmg]!, tags: { ...s.pieces[hmg]!.tags, fire: 'first' } } } };
    expect(laneChoices(engine.env(marked), decl, 'first', 'ru', nameOf(s))[0]).toMatchObject({ disabled: true, hint: expect.stringMatching(/marked First Fire/) });
  });

  it('after the dice the placement step lists each grain hex with its FP chips and gaps; the lanes then show on the board and in StackPeek', () => {
    const { engine, state } = load('fire-lane');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR6' }).state;
    const hmg = unit(s, 'ru', 'ru.HMG');
    engine.forceDice(6, 5);
    s = submit(engine, s, { type: 'defFire', decl: { units: [], sw: [hmg], target: 'uR6', fireLane: [hmg] } }).state;
    const env = engine.env(s);
    const opts = lanePreviews(env, hexNamer(env));
    const t5 = opts.find((o) => o.to === 'uT5' && o.grain === 'hex')!;
    expect(t5.label).toBe('Hex Grain to T5');
    expect(t5.chips).toEqual([{ hex: 'uQ7', fp: 8 }, { hex: 'uR6', fp: 4 }, { hex: 'uS6', fp: 4 }, { hex: 'uT5', fp: 4 }]);
    const r = submit(engine, s, { type: 'fireLane.place', mg: hmg, grain: 'hex', to: 'uT5' });
    const env2 = engine.env(r.state);
    expect(lanesOnBoard(env2)[0]!.chips[0]).toEqual({ hex: 'uQ7', text: 'FL A 8' });
    expect(lanesAt(env2, 'uS6')).toEqual(['Fire Lane A: 4 FP (A9.22)']);
    const log = describeEvents(env2, r.events as never, null).map((x) => x.text).join('\n');
    expect(log).toMatch(/Fire Lane A \(.*\) placed along the Hex Grain to T5: 8 FP in Q7, 4 FP in R6, 4 FP in S6, 4 FP in T5 \(A9\.22\)/);
  });

  it('an Alternate Hex Grain crossing offers the Snap Shot and the in-hex attack in the DEFENDER\'s prompt', () => {
    const { engine, state } = load('fire-lane-alt');
    const hmg = unit(state, 'ru', 'ru.HMG');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR4' }).state;
    engine.forceDice(6, 5);
    s = submit(engine, s, { type: 'defFire', decl: { units: [], sw: [hmg], target: 'uR4', fireLane: [hmg] } }).state;
    s = submit(engine, s, { type: 'fireLane.place', mg: hmg, grain: 'alt-left', to: 'uS3' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = submit(engine, s, { type: 'defPass' }).state;
    s = submit(engine, s, { type: 'move.end' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = submit(engine, s, { type: 'defPass' }).state;
    s = submit(engine, s, { type: 'move.start', units: [unit(s, 'ge', 'ge.447', 2)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR3' }).state;
    const env = engine.env(s);
    const choices = laneSnapChoices(env, hexNamer(env));
    expect(choices.map((c) => c.type)).toEqual(['fireLane.snap', 'fireLane.inHex']);
    expect(choices[0]!.label).toMatch(/Fire Lane A: Snap Shot at R3-S4 \(\d+ FP, not halved\)/);
  });

  it('cancellation is logged with its cause', () => {
    const { engine, state } = load('fire-lane-cancel');
    const r = submit(engine, state, { type: 'endPhase' });
    const log = describeEvents(engine.env(r.state), r.events as never, null).map((x) => x.text).join('\n');
    expect(log).toMatch(/Fire Lane A cancelled: the MPh ended \(A9\.223\)/);
  });
});

describe('Two SMC, dm and deliberate malfunction in the app (ASLRB A9.12, A9.8, A9.73)', () => {
  it('the 8-0 may help the 9-2 fire the MMG: the box says what it costs', () => {
    const { engine, state } = load('two-smc-mg');
    const env = engine.env(state);
    const mmg = unit(state, 'ge', 'ge.MMG');
    const [h] = helperChoices(env, { units: [], sw: [mmg], target: 'uP7' }, 'prep', 'ge', nameOf(state));
    expect(h).toMatchObject({ helper: unit(state, 'ge', 'ge.L80'), disabled: false, label: 'L80 helps fire the MMG: full FP; he loses his leadership this phase (A9.12)' });
    // Directing the attack he cannot help fire it.
    expect(helperChoices(env, { units: [], sw: [mmg], target: 'uP7', directors: [unit(state, 'ge', 'ge.L80')] }, 'prep', 'ge', nameOf(state))[0]!.disabled).toBe(true);
  });

  it('the wheel offers Assemble on the dm MMG and Malfunction with the engine\'s reasons', () => {
    const { engine, state } = load('dm-mmg');
    const env = engine.env(state);
    const mmg = unit(state, 'ge', 'ge.MMG');
    const entries = weaponEntries(env, mmg, 'MMG', checker(engine, state));
    expect(entries.map((e) => [e.type, e.disabled])).toEqual([
      ['dm.assemble', false],
      ['sw.malfunction', false],
    ]);
    const lmg = unit(state, 'ge', 'ge.LMG');
    expect(weaponEntries(env, lmg, 'LMG', checker(engine, state)).map((e) => e.type)).toEqual(['sw.malfunction']);
  });

  it('the 81mm mortar offers Dismantle', () => {
    const { engine, state } = load('dm-mortar', ASL_TESTBED_VEHICLES_SCENARIO);
    const env = engine.env(state);
    const m = unit(state, 'ge', 'ge.MTR81s');
    expect(weaponEntries(env, m, '81mm MTR', checker(engine, state))[0]).toMatchObject({ type: 'dm.dismantle', disabled: false, label: 'Dismantle 81mm MTR (A9.8)' });
  });
});

describe('Fire Lanes drawn and offered (ASLRB A9.21, A9.22, A9.221, A9.222, A9.223)', () => {
  /** The fire-lane fixture after the HMG's lane went down along the Hex Grain to T5. */
  function placed() {
    const { engine, state } = load('fire-lane');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR6' }).state;
    const hmg = unit(s, 'ru', 'ru.HMG');
    engine.forceDice(6, 5);
    s = submit(engine, s, { type: 'defFire', decl: { units: [], sw: [hmg], target: 'uR6', fireLane: [hmg] } }).state;
    return { engine, s, hmg };
  }

  it('the placed lane is drawn from the MG through its hexes to the counter, with its FP per hex and the counter\'s FP', () => {
    const { engine, s, hmg } = placed();
    const r = submit(engine, s, { type: 'fireLane.place', mg: hmg, grain: 'hex', to: 'uT5' });
    const [d] = laneDrawings(engine.env(r.state));
    expect(d).toMatchObject({ id: 'A', from: 'uP7', grain: 'hex', end: 'uT5', path: ['uQ7', 'uR6', 'uS6', 'uT5'], fp: 4, gaps: [] });
    expect(d!.chips).toEqual([{ hex: 'uQ7', fp: 8 }, { hex: 'uR6', fp: 4 }, { hex: 'uS6', fp: 4 }, { hex: 'uT5', fp: 4 }]);
    // The HMG in its building has a fixed arc, but laying the lane it fires no more this MPh: no wedge over the lane (A9.22).
    expect(typeof r.state.pieces[hmg]!.tags['mgCa']).toBe('number');
    expect(mgFieldsOfFire(r.state, engine.statics as never)).toEqual([]);
    // The hover preview takes the next letter and draws the same lane in amber.
    const p = lanePreviews(engine.env(s), hexNamer(engine.env(s))).find((o) => o.grain === 'hex' && o.to === 'uT5')!;
    expect(previewDrawing(p, nextLaneId(engine.env(s)))).toMatchObject({ id: 'A', from: 'uP7', end: 'uT5', fp: 4, preview: true, path: d!.path, chips: d!.chips });
  });

  it('the placement step draws every grain faint with its counter hexes ringed; an Alternate Hex Grain\'s sides are told apart on the map', () => {
    const { engine, state } = load('fire-lane-alt');
    const hmg = unit(state, 'ru', 'ru.HMG');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR4' }).state;
    engine.forceDice(6, 5);
    s = submit(engine, s, { type: 'defFire', decl: { units: [], sw: [hmg], target: 'uR4', fireLane: [hmg] } }).state;
    const env = engine.env(s);
    const hints = laneGrainHints(env);
    expect(hints.map((h) => h.grain).sort()).toEqual(['alt-left', 'alt-right']);
    for (const h of hints) {
      expect(h.faint).toBe(true);
      expect(h.placements![0]).toBe('uR4');
      expect(h.end).toBe(h.placements![h.placements!.length - 1]);
    }
    const previews = lanePreviews(env, hexNamer(env));
    // Every hex the counter may go in is ringed, and every ring is a placement.
    expect(new Set(hints.flatMap((h) => h.placements!))).toEqual(new Set(previews.map((p) => p.to)));
    const here = placementsAt(previews, 'uS3');
    expect(here.map((p) => p.grain).sort()).toEqual(['alt-left', 'alt-right']);
    expect(placementFor(previews, 'uS3', 'alt-right')!.grain).toBe('alt-right');
    // Place straight on beyond the counter, Left and Right on either side of the line of fire, half a turn apart.
    const h = placementHandles(env, here, 0)!;
    expect(h.sides.map((x) => x.grain).sort()).toEqual(['alt-left', 'alt-right']);
    const [l, r] = [h.sides.find((x) => x.grain === 'alt-left')!.angle, h.sides.find((x) => x.grain === 'alt-right')!.angle];
    expect(((r - l + 360) % 360)).toBeCloseTo(180);
    expect(((h.place - l + 360) % 360)).toBeCloseTo(90);
    // A side whose spot holds counters swings round to a free one on its own side, never across the line of fire; with
    // nowhere free it stays put.
    const rightOver = (occ: (hex: string) => boolean) => placementHandles(env, here, 0, occ)!.sides.find((x) => x.grain === 'alt-right')!.angle;
    const neighbours = engine.statics.map.neighbors('uS3') as string[];
    const moving = neighbours.filter((n) => rightOver((hex) => hex === n) !== r);
    expect(moving).toHaveLength(1);
    const swung = rightOver((hex) => hex === moving[0]);
    const off = Math.abs(((swung - r + 540) % 360) - 180);
    expect(off === 30 || off === 60).toBe(true);
    expect(rightOver(() => true)).toBe(r);
  });

  it('a Hex Grain placement has Place only; the counter may go beyond Normal Range (Q&A to A9.22), exerting nothing there', () => {
    const { engine, s } = placed();
    const env = engine.env(s);
    const previews = lanePreviews(env, hexNamer(env));
    expect(placementHandles(env, placementsAt(previews, 'uT5'), 0)!.sides).toEqual([]);
    const far = previews.find((p) => p.to === 'uDD0')!;
    expect(far.chips.length).toBeLessThan(far.path.length);
  });

  it('a step into a lane hex names the lane and its FP for the moving player; StackPeek lists it with its source', () => {
    const { engine, state } = load('fire-lane-cancel');
    const env = engine.env(state);
    expect(lanePills(env, 'uS6')).toEqual(['Fire Lane A: 4 FP']);
    expect(lanePills(env, 'uQ7')).toEqual(['Fire Lane A: 8 FP']);
    expect(lanePills(env, 'uT6')).toEqual([]);
    const label = hexNamer(env);
    expect(lanePeekLines(env, 'uT5', nameOf(state), label)).toEqual([{ id: 'A', text: 'Fire Lane A: 4 FP from the HMG in P7; attacks after the hex\'s Residual FP; its counter lies here (A9.222)' }]);
    expect(lanePeekLines(env, 'uS5', nameOf(state), label)).toEqual([]);
  });

  it('a Hard Hindrance between the MG and the hex is named on the pill; a Soft one is not (A9.222)', () => {
    const { engine, state } = load('fire-lane-cancel');
    const env = engine.env(state);
    const trace = (parts: { label: string; hex: string; drm: number; terrain?: string }[]) => ({
      ...env,
      query: ((name: string, args: unknown, dflt: unknown) => (name === 'los.trace' ? { clear: true, hindrance: 0, parts } : env.query(name as never, args as never, dflt as never))) as typeof env.query,
    });
    expect(lanePills(trace([{ label: '+1 orchard hindrance', hex: 'uR6', drm: 1, terrain: 'orchard' }]), 'uS6')).toEqual(['Fire Lane A: 4 FP, +1 orchard']);
    expect(lanePills(trace([{ label: '+1 brush hindrance', hex: 'uR6', drm: 1, terrain: 'brush' }]), 'uS6')).toEqual(['Fire Lane A: 4 FP']);
  });

  it('a cancellation names the unit and the MG as players know them (A9.223)', () => {
    const { engine, state } = load('fire-lane-cancel');
    const env = engine.env(state);
    const hmg = unit(state, 'ru', 'ru.HMG');
    const sq = unit(state, 'ru', 'ru.447');
    const ev = (payload: Record<string, unknown>, seq: number) => ({ seq, type: 'asl.fireLane.cancelled', payload });
    const log = describeEvents(env, [ev({ lane: 'A', mg: hmg, reason: `${sq} was pinned`, unit: sq }, 1), ev({ lane: 'B', mg: hmg, reason: 'the MG malfunctioned' }, 2)] as never, null).map((x) => x.text);
    expect(log[0]).toMatch(/^Fire Lane A cancelled: the .*4-4-7.* was pinned \(A9\.223\)$/);
    expect(log[0]).not.toContain(sq);
    expect(log[1]).toMatch(/^Fire Lane B cancelled: the .*HMG.* malfunctioned \(A9\.223\)$/);
  });

  it('a shot by a MMG in a building fixes its Field of Fire, drawn as a wedge on its hex until the phase ends (A9.21)', () => {
    const { engine, state } = load('field-of-fire');
    const mmg = unit(state, 'ru', 'ru.MMG');
    expect(mgFieldsOfFire(state, engine.statics as never)).toEqual([]);
    // Colored dr 1: ROF kept, so it may fire again, inside the arc of this shot.
    engine.forceDice(5, 1);
    const s = submit(engine, state, { type: 'fire', decl: { units: [], sw: [mmg], target: 'uS6' } }).state;
    const ca = s.pieces[mmg]!.tags['mgCa'];
    expect(typeof ca).toBe('number');
    expect(s.pieces[mmg]!.tags['fire']).toBeUndefined();
    expect(mgFieldsOfFire(s, engine.statics as never)).toEqual([{ weapon: mmg, hex: 'uP7', spine: ca, nat: 'ru' }]);
    const next = submit(engine, s, { type: 'endPhase' }).state;
    expect(mgFieldsOfFire(next, engine.statics as never)).toEqual([]);
    // ROF lost (colored dr 6): marked Prep Fire, it fires no more this phase, so no wedge.
    engine.forceDice(5, 6);
    const spent = submit(engine, state, { type: 'fire', decl: { units: [], sw: [mmg], target: 'uS6' } }).state;
    expect(spent.pieces[mmg]!.tags['fire']).toBe('prep');
    expect(mgFieldsOfFire(spent, engine.statics as never)).toEqual([]);
  });
});

describe('MG entries of the wheel on the target (ASLRB A9.12, A9.22)', () => {
  const refuse = (engine: Engine, s: GameState, side: string, mode: FireMode) => (d: FireDeclaration) => {
    const env = engine.env(s);
    const ms = moveState(env);
    return env.query('fire.illegal', { decl: d, mode, side, ...(ms ? { moving: firstFireTargets(env, ms) } : {}) }, null);
  };
  /** The fire-lane fixture with the first German squad moved to R6: the Russian's Defensive First Fire. */
  function moved() {
    const { engine, state } = load('fire-lane');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR6' }).state;
    return { engine, s };
  }
  const decide = (engine: Engine, s: GameState, decl: FireDeclaration) => checker(engine, s)({ type: 'defFire', decl } as never);

  it('a squad and its HMG: "Fire + Fire Lane (HMG)" is live exactly when the engine takes that declaration', () => {
    const { engine, s } = moved();
    const env = engine.env(s);
    const hmg = unit(s, 'ru', 'ru.HMG');
    const decl: FireDeclaration = { units: [unit(s, 'ru', 'ru.447', 1)], sw: [hmg], target: 'uR6' };
    const [lane, ...rest] = mgWheelEntries(env, decl, 'first', 'ru', true, nameOf(s), refuse(engine, s, 'ru', 'first'));
    expect(rest).toEqual([]);
    expect(lane).toMatchObject({ kind: 'lane', label: 'Fire + Fire Lane (HMG)', disabled: false, decl: { ...decl, fireLane: [hmg] } });
    expect(decide(engine, s, lane!.decl)).toBeNull();
    // The plain shot is still the engine's too.
    expect(decide(engine, s, decl)).toBeNull();
    // Not in another phase's fire: no lane entry outside Defensive First Fire.
    expect(mgWheelEntries(env, decl, 'first', 'ru', false, nameOf(s), refuse(engine, s, 'ru', 'first'))).toEqual([]);
  });

  it('two MG in one stack, one manned by a pinned squad: its entry is greyed with the engine\'s reason, the other live', () => {
    const { engine, s: s0 } = moved();
    const hmg = unit(s0, 'ru', 'ru.HMG');
    const lmg = unit(s0, 'ru', 'ru.LMG');
    const lmgHolder = (s0.pieces[lmg]!.loc as { by: string }).by;
    // The LMG's squad stacked with the HMG's in P7, pinned: it may still fire (A7.8), but not lay a Fire Lane (A9.22 "unpinned").
    const hmgHolder = s0.pieces[(s0.pieces[hmg]!.loc as { by: string }).by]!;
    const s: GameState = { ...s0, pieces: { ...s0.pieces, [lmgHolder]: { ...s0.pieces[lmgHolder]!, loc: hmgHolder.loc, tags: { ...s0.pieces[lmgHolder]!.tags, pinned: true } } } };
    const env = engine.env(s);
    const decl: FireDeclaration = { units: [], sw: [hmg, lmg], target: 'uR6' };
    const entries = mgWheelEntries(env, decl, 'first', 'ru', true, nameOf(s), refuse(engine, s, 'ru', 'first'));
    const byMg = (mg: string) => entries.find((e) => e.decl.fireLane?.[0] === mg)!;
    expect(byMg(hmg).disabled).toBe(false);
    expect(byMg(lmg)).toMatchObject({ disabled: true, hint: expect.stringMatching(/unpinned/) });
    for (const e of entries) expect(decide(engine, s, e.decl) === null).toBe(!e.disabled);
  });

  it('a HMG already marked First Fire: its lane entry is greyed with the reason', () => {
    const { engine, s: s0 } = moved();
    const hmg = unit(s0, 'ru', 'ru.HMG');
    const s: GameState = { ...s0, pieces: { ...s0.pieces, [hmg]: { ...s0.pieces[hmg]!, tags: { ...s0.pieces[hmg]!.tags, fire: 'first' } } } };
    const [lane] = mgWheelEntries(engine.env(s), { units: [], sw: [hmg], target: 'uR6' }, 'first', 'ru', true, nameOf(s), refuse(engine, s, 'ru', 'first'));
    expect(lane).toMatchObject({ disabled: true });
    expect(lane!.hint.length).toBeGreaterThan(0);
  });

  it('the 9-2\'s MMG with the 8-0: "Fire the MMG with L92 and L80 (full FP)", the declaration the engine takes', () => {
    const { engine, state } = load('two-smc-mg');
    const env = engine.env(state);
    const mmg = unit(state, 'ge', 'ge.MMG');
    const decl: FireDeclaration = { units: [], sw: [mmg], target: 'uP7' };
    const entries = mgWheelEntries(env, decl, 'prep', 'ge', false, nameOf(state), refuse(engine, state, 'ge', 'prep'));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'helper', label: 'Fire the MMG with L92 and L80 (full FP)', disabled: false, decl: { mgHelpers: { [mmg]: unit(state, 'ge', 'ge.L80') } } });
    const d = engine.currentDecision(state)!;
    expect(engine.validate(state, { type: 'fire', decl: entries[0]!.decl, side: d.owner, decisionId: d.id } as Action)).toBeNull();
  });
});

describe('the fire-lane-two-mg fixture on the wheel (ASLRB A9.22)', () => {
  it('the HMG may lay a Fire Lane at W7, the LMG may not (beyond its Normal Range); both the engine\'s verdicts', () => {
    const { engine, state } = load('fire-lane-two-mg');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uW7' }).state;
    expect(engine.currentDecision(s)?.kind).toBe('firstFire');
    const env = engine.env(s);
    const hmg = unit(s, 'ru', 'ru.HMG');
    const lmg = unit(s, 'ru', 'ru.LMG');
    const decl: FireDeclaration = { units: [], sw: [hmg, lmg], target: 'uW7' };
    const ms = moveState(env)!;
    const refuse = (d: FireDeclaration) => env.query('fire.illegal', { decl: d, mode: 'first', side: 'ru', moving: firstFireTargets(env, ms) }, null);
    const entries = mgWheelEntries(env, decl, 'first', 'ru', true, nameOf(s), refuse);
    expect(entries.map((e) => [e.label, e.disabled])).toEqual([
      ['Fire + Fire Lane (HMG)', false],
      ['Fire + Fire Lane (LMG)', true],
    ]);
    expect(entries[1]!.hint).toMatch(/Normal Range/);
    for (const e of entries) expect(checker(engine, s)({ type: 'defFire', decl: e.decl } as never) === null).toBe(!e.disabled);
  });
});

describe('a spraying MG\'s Fire Lane and crossing lanes in the app (ASLRB A9.22, A9.222, A9.5)', () => {
  const refuseOn = (engine: Engine, s: GameState) => (d: FireDeclaration) => {
    const env = engine.env(s);
    return env.query('fire.illegal', { decl: d, mode: 'first', side: 'ru', moving: firstFireTargets(env, moveState(env)!) }, null);
  };

  it('spray-lane: "Spray R6 and R5 + Fire Lane (HMG)" is live exactly when the engine takes it; beside the squad it is greyed with the engine\'s reason', () => {
    const { engine, state } = load('spray-lane');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR6' }).state;
    const env = engine.env(s);
    const hmg = unit(s, 'ru', 'ru.HMG');
    const label = (l: string) => l.replace(/^u/, '');
    const [e, ...rest] = sprayLaneEntries(env, { units: [], sw: [hmg], target: 'uR6', spray: 'uR5' }, 'ru', nameOf(s), label, refuseOn(engine, s));
    expect(rest).toEqual([]);
    expect(e).toMatchObject({ kind: 'lane', label: 'Spray R6 and R5 + Fire Lane (HMG)', disabled: false, decl: { spray: 'uR5', fireLane: [hmg] } });
    expect(checker(engine, s)({ type: 'defFire', decl: e!.decl } as never)).toBeNull();
    // With the squad's own FP the spray is refused (no underlined Range), and the entry says so.
    const squad = unit(s, 'ru', 'ru.447', 1);
    const [g] = sprayLaneEntries(env, { units: [squad], sw: [hmg], target: 'uR6', spray: 'uR5' }, 'ru', nameOf(s), label, refuseOn(engine, s));
    expect(g).toMatchObject({ disabled: true, hint: expect.stringMatching(/Spraying Fire/) });
    expect(checker(engine, s)({ type: 'defFire', decl: g!.decl } as never)).not.toBeNull();
    // No spray, no entry.
    expect(sprayLaneEntries(env, { units: [], sw: [hmg], target: 'uR6' }, 'ru', nameOf(s), label, refuseOn(engine, s))).toEqual([]);
  });

  it('spray-lane: the wheel\'s Spraying Fire group holds the sprays at its top, the lane variants in a "+ Fire Lane (HMG)…" subgroup and the previews in a "Preview…" subgroup', () => {
    const { engine, state } = load('spray-lane');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.447', 1)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uR6' }).state;
    const env = engine.env(s);
    const hmg = unit(s, 'ru', 'ru.HMG');
    const label = (l: string) => l.replace(/^u/, '');
    const base: FireDeclaration = { units: [], sw: [hmg], target: 'uR6' };
    const entries = sprayEntries(env, base, label, () => '', refuseOn(engine, s));
    const lanes = entries.filter((e) => !e.disabled).flatMap((e) => sprayLaneEntries(env, { ...base, spray: e.spray }, 'ru', nameOf(s), label, refuseOn(engine, s)));
    const fired: string[] = [];
    const items = sprayGroupItems(entries, lanes, { fire: (e) => fired.push(`fire ${e.spray}`), lane: (l) => fired.push(`lane ${l.decl.spray}`), preview: (e) => fired.push(`preview ${e.spray}`), previewing: () => false });
    // The sprays at the top level, every one of them, a disabled one with the engine's reason.
    const top = items.filter((i) => i.kind === 'action');
    expect(top.map((i) => i.label)).toEqual(entries.map((e) => e.label));
    for (const [i, e] of top.map((x, n) => [x, entries[n]!] as const)) expect(i).toMatchObject({ disabled: e.disabled, hint: e.hint });
    const groups = items.filter((i): i is Extract<typeof i, { kind: 'group' }> => i.kind === 'group');
    expect(groups.map((g) => g.label)).toEqual(['+ Fire Lane (HMG)…', 'Preview…']);
    // The lane variants, each with its own hint; the previews, one per enabled spray.
    expect(groups[0]!.children.map((c) => c.label)).toEqual(lanes.map((l) => l.label));
    expect(groups[0]!.children.map((c) => c.hint)).toEqual(lanes.map((l) => l.hint));
    expect(groups[0]!.children.every((c) => /^Spray R6 and \w+ \+ Fire Lane \(HMG\)$/.test(c.label))).toBe(true);
    expect(groups[1]!.children.map((c) => c.label)).toEqual(entries.filter((e) => !e.disabled).map((e) => e.label));
    // Choosing an entry runs its own declaration.
    const r5 = groups[0]!.children.find((c) => c.label === 'Spray R6 and R5 + Fire Lane (HMG)')!;
    if (r5.kind === 'action') r5.onSelect();
    expect(fired).toEqual(['lane uR5']);
    // No lane may be declared (not Defensive First Fire): no lane subgroup.
    expect(sprayGroupItems(entries, [], { fire() {}, lane() {}, preview() {}, previewing: () => false }).filter((i) => i.kind === 'group').map((g) => g.label)).toEqual(['Preview…']);
  });

  it('lanes-crossing: the lanes to order are lit, each with a handle on S6 pointing back along it; picking one is the engine\'s action', () => {
    const { engine, state } = load('lanes-crossing');
    let s = submit(engine, state, { type: 'move.start', units: [unit(state, 'ge', 'ge.467', 3)] }).state;
    s = submit(engine, s, { type: 'move.step', to: 'uS6' }).state;
    const env = engine.env(s);
    const d = engine.currentDecision(s)!;
    expect(d.kind).toBe('fireLaneOrder');
    const lanes = d.data!['lanes'] as string[];
    expect(orderDrawings(env, lanes).map((x) => [x.id, !!x.lit])).toEqual([['A', true], ['B', true]]);
    expect(orderDrawings(env, ['B']).map((x) => [x.id, !!x.lit])).toEqual([['A', false], ['B', true]]);
    const hs = orderHandles(env, 'uS6', lanes, 0, nameOf(s), (h) => h.replace(/^u/, ''));
    expect(hs.map((h) => h.lane)).toEqual(['A', 'B']);
    // A comes from P7 (west of S6), B from N3 (north-west): two directions, both on the MG's side of the hex.
    expect(Math.abs(hs[0]!.angle - hs[1]!.angle)).toBeGreaterThan(10);
    for (const h of hs) expect(h.angle > 180 && h.angle < 360).toBe(true);
    expect(hs[0]!.hint).toMatch(/Fire Lane A \(the HMG in P7\) attacks next here with 4 FP/);
    for (const h of hs) expect(checker(engine, s)({ type: 'fireLane.next', lane: h.lane } as never)).toBeNull();
    // The log names the choice.
    const t = submit(engine, s, { type: 'fireLane.next', lane: 'B' });
    expect(describeEvents(engine.env(t.state), t.events as never, null).map((l) => l.text).join('\n')).toMatch(/Fire Lane B attacks in S6 before Fire Lane A: the order its owner chose \(A9\.222\)/);
  });
});

describe('choosing the Field of Fire before rolling (#362)', () => {
  it('offers both boundary arcs and preserves the chosen second arc after a ROF shot', () => {
    const { engine, state } = load('field-of-fire');
    const mmg = unit(state, 'ru', 'ru.MMG');
    const decl: FireDeclaration = { units: [], sw: [mmg], target: 'uS6' };
    const env = engine.env(state);
    const choices = fieldOfFireChoices(env, decl);
    expect(choices).toEqual([{ weapon: mmg, from: 'uP7', arcs: [
      { value: 0, hexes: ['uP6', 'uQ7'] }, { value: 1, hexes: ['uQ7', 'uQ8'] },
    ] }]);
    expect(state.pieces[mmg]!.tags['mgCa']).toBeUndefined();
    const chosen = { ...decl, mgCa: { [mmg]: 1 } };
    expect(fieldOfFireChoices(env, chosen)).toEqual([]);
    engine.forceDice(5, 1);
    const s = submit(engine, state, { type: 'fire', decl: chosen }).state;
    expect(s.pieces[mmg]!.tags['mgCa']).toBe(1);
    expect(s.pieces[mmg]!.tags['fire']).toBeUndefined();
    expect(fieldOfFireChoices(engine.env(s), decl)).toEqual([]);
    // R7 is in the chosen arc only; P6 is in the default arc only.
    expect(fieldOfFireIllegal(engine.env(s), { ...decl, target: 'uR7' })).toBeNull();
    expect(fieldOfFireIllegal(engine.env(s), { ...decl, target: 'uP6' })).toMatch(/outside/);
  });

  it('offers all six arcs for the same Location and the same choices for a Snap Shot', () => {
    const { engine, state } = load('field-of-fire');
    const mmg = unit(state, 'ru', 'ru.MMG');
    const env = engine.env(state);
    const decl: FireDeclaration = { units: [], sw: [mmg], target: 'uP7' };
    expect(fieldOfFireChoices(env, decl)[0]!.arcs.map((a) => a.value)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(fieldOfFireChoices(env, { ...decl, target: 'uS6', snap: ['uS6', 'uR6'] })[0]!.arcs).toHaveLength(2);
  });

  it('records the sole arc containing both Spraying Fire targets, even when it is not the default', () => {
    const { engine, state } = load('field-of-fire');
    const mmg = unit(state, 'ru', 'ru.MMG');
    const env = engine.env(state);
    const decl: FireDeclaration = { units: [], sw: [mmg], target: 'uS6', spray: 'uS7' };
    const chosen = withUnambiguousFieldOfFire(env, decl);
    expect(chosen.mgCa).toEqual({ [mmg]: 1 });
    expect(fieldOfFireChoices(env, chosen)).toEqual([]);
    expect(fieldOfFireIllegal(env, chosen)).toBeNull();
    engine.forceDice(5, 1);
    const s = submit(engine, state, { type: 'fire', decl: chosen }).state;
    expect(s.pieces[mmg]!.tags['mgCa']).toBe(1);
  });

  it('does not ask for an LMG, open-ground weapon, or Starter Kit game', () => {
    const { engine, state } = load('field-of-fire');
    const mmg = unit(state, 'ru', 'ru.MMG');
    const holder = (state.pieces[mmg]!.loc as { by: string }).by;
    const decl: FireDeclaration = { units: [], sw: [mmg], target: 'uS6' };
    const lmg = { ...state, pieces: { ...state.pieces, [mmg]: { ...state.pieces[mmg]!, defId: 'ru.LMG' } } };
    expect(fieldOfFireChoices(engine.env(lmg), decl)).toEqual([]);
    const open: GameState = { ...state, pieces: { ...state.pieces, [holder]: { ...state.pieces[holder]!, loc: { kind: 'hex', hex: 'uR6' } } } };
    expect(fieldOfFireChoices(engine.env(open), decl)).toEqual([]);
    const env = engine.env(state);
    const sk = { ...env, statics: { ...env.statics, scenario: { ...ASL_TESTBED_SCENARIO, ruleset: 'starter-kit' } } };
    expect(fieldOfFireChoices(sk, decl)).toEqual([]);
    expect(withUnambiguousFieldOfFire(sk, decl)).toBe(decl);
  });
});
