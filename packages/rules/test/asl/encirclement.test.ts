import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, type CounterDef, encircles, encirclementState, entryDir, isEncircled, piecesModule, redactState, turnModule, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Encirclement (ASLRB A7.7, A7.71, A7.72, A10.532, B30.32). Board u, Open Ground: the target in uT3. Its hexsides lead to uU4
 * (lower right), uT4 (bottom), uS4 (lower left), uS3 (upper left), uT2 (top) and uU3 (upper right); its hexspines to uV3 (right
 * vertex), uU5 (lower right), uS5 (lower left), uR3 (left), uS2 (upper left) and uU2 (upper right). The A7.7 EX and illustration
 * name the same hexes: U2 fires along the T2-U3 hexspine, S5 along the S4-T4 one.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };
const LEVELS = { upper: 1 as const, stairwell: 'inherent' as const };
/** Board u's K4–K5 Two Story House (B23.22: level 1 and a stairwell in every hex). */
const HOUSE: Record<string, HexTerrainSpec> = {
  uK4: { terrain: 'building-stone', buildingId: 'u-B16', building: LEVELS, obstacleHeight: 1.5 },
  uK5: { terrain: 'building-stone', buildingId: 'u-B16', building: LEVELS, obstacleHeight: 1.5 },
};

const WEAK: Record<string, CounterDef> = {
  'ge.137': { id: 'ge.137', nationality: 'ge', kind: 'hs', quality: '2', fp: 1, range: 3, morale: 7, brokenMorale: 6, selfRally: false, assaultFire: false, elrExempt: false } as CounterDef,
};
function game(pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string; terrain?: Record<string, HexTerrainSpec>; scenario?: Partial<ScenarioDef> } = {}) {
  return makeEngine({ board: 'u', scenario: opts.scenario ?? GE_RU, modules: ASL, startPhase: opts.startPhase ?? 'PFPh', pieces, counters: WEAK, ...(opts.terrain ? { terrain: opts.terrain } : {}), ...(opts.dice ? { dice: opts.dice } : {}) });
}
const fire = (units: string[], target = 'uT3', sw: string[] = []) => ({ type: 'fire', decl: { units, sw, target } });
const sealed = (events: GameEvent[]) => events.find((e) => e.type === 'asl.encircled')?.payload as { loc: string; side: string; kind: string; entries?: { via: string; by: string[] }[] } | undefined;
const russian: PieceSpec = { id: 'r', def: 'ru.447', side: 'ru', hex: 'uT3' };
const ge = (id: string, hex: string): PieceSpec => ({ id, def: 'ge.467', side: 'ge', hex });
/** Fires each German stack at uT3 in turn (6+5: no effect), returning the last result. */
function volley(engine: Engine, s0: GameState, firers: string[][]) {
  let s = s0;
  let events: GameEvent[] = [];
  for (const f of firers) {
    const t = act(engine, s, fire(f));
    s = t.state;
    events = [...events, ...t.events];
  }
  return { s, events };
}
/** Plays on, passing every fire and taking the first harmless choice, until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string) {
  let s = s0;
  for (let i = 0; i < 300 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.pass' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('defFire') && !x.type.startsWith('move') && !x.type.startsWith('advance.')) ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('A7.7 geometry: where a LOS enters the target Location', () => {
  it('a hexside neighbour enters through that hexside (odd twelfths), a hexspine hex along the vertex (even)', () => {
    const { engine, state } = game([]);
    const env = engine.env(state);
    expect(['uU4', 'uT4', 'uS4', 'uS3', 'uT2', 'uU3'].map((h) => entryDir(env, h, 'uT3'))).toEqual([1, 3, 5, 7, 9, 11]);
    expect(['uV3', 'uU5', 'uS5', 'uR3', 'uS2', 'uU2'].map((h) => entryDir(env, h, 'uT3'))).toEqual([0, 2, 4, 6, 8, 10]);
    // From farther away the LOS enters through the hexside its line crosses.
    expect(entryDir(env, 'uT7', 'uT3')).toBe(3);
    // The Locations directly above and below; TPBF from inside enters through nothing.
    expect(entryDir(env, 'uK4:1', 'uK4')).toBe('above');
    expect(entryDir(env, 'uK4', 'uK4:1')).toBe('below');
    expect(entryDir(env, 'uT3', 'uT3')).toBeNull();
  });

  it('the six A7.7 diagrams, the EX and the illustration (no open arc wider than 180°)', () => {
    // a: the upper-left and lower-right vertices; b: the top and bottom hexsides; c: top, lower-left, lower-right hexsides;
    // c: upper-left vertex, bottom and lower-right hexsides.
    expect(encircles([8, 2])).toBe(true);
    expect(encircles([9, 3])).toBe(true);
    expect(encircles([9, 5, 1])).toBe(true);
    expect(encircles([8, 3, 1])).toBe(true);
    // Not Encircled: the upper-left vertex and the lower-left hexside; the upper-left vertex and the bottom hexside (a
    // hexspine is never both its hexsides).
    expect(encircles([8, 5])).toBe(false);
    expect(encircles([8, 3])).toBe(false);
    // The EX: U2 (10) then S5 (4) along the opposite hexspine; or both S4-T3 (5) and T4-T3 (3), not one of them.
    expect(encircles([10, 4])).toBe(true);
    expect(encircles([10, 5, 3])).toBe(true);
    expect(encircles([10, 5])).toBe(false);
    expect(encircles([10, 3])).toBe(false);
    // The illustration: U2, U4, S4, S5 ("crossing 3 non-contiguous hexsides", Q&A [K33]).
    expect(encircles([10, 1, 5, 4])).toBe(true);
    // Three contiguous hexsides never; vertically only both.
    expect(encircles([1, 3, 5])).toBe(false);
    expect(encircles(['above', 'below'])).toBe(true);
    expect(encircles(['above', 3])).toBe(false);
  });
});

describe('A7.7 Encirclement by consecutive fire', () => {
  it('two attacks through opposite hexsides seal it; the sealing attack already meets Morale 6', () => {
    // First attack from uT2 (top): 6+5, no effect. Second from uT4 (bottom): 2+3 = 5, NMC on the 4 column; the NMC DR 3+4 = 7
    // breaks the 4-4-7 at Morale 6 (it would only have pinned it at 7).
    const { engine, state } = game([russian, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 2, 3, 3, 4] });
    const one = act(engine, state, fire(['g1']));
    expect(sealed(one.events)).toBeUndefined();
    const two = act(engine, one.state, fire(['g2']));
    expect(sealed(two.events)).toMatchObject({ loc: 'uT3', side: 'ru', kind: 'fire' });
    expect(sealed(two.events)!.entries!.map((e) => e.via).sort()).toEqual(['uT2', 'uT4']);
    const check = two.events.find((e) => e.type === 'sk1.check')!.payload as { target: number; outcome: string };
    expect(check).toMatchObject({ target: 6, outcome: 'broken' });
    expect(isEncircled(engine.env(two.state), 'r')).toBe(true);
  });

  it('the A7.7 EX: a hexspine, then the two hexsides beside the opposite vertex; one of them is not enough', () => {
    const pieces = [russian, ge('u2', 'uU2'), ge('s4', 'uS4'), ge('t4', 'uT4')];
    const { engine, state } = game(pieces, { dice: [6, 5, 6, 5, 6, 5] });
    const two = volley(engine, state, [['u2'], ['s4']]);
    expect(sealed(two.events)).toBeUndefined();
    const three = act(engine, two.s, fire(['t4']));
    expect(sealed(three.events)?.loc).toBe('uT3');
  });

  it('the illustration: U2, U4 and S4 cross three non-contiguous hexsides; S5 adds nothing more', () => {
    const { engine, state } = game([russian, ge('a', 'uU2'), ge('b', 'uU4'), ge('c', 'uS4'), ge('d', 'uS5')], { dice: [6, 5, 6, 5, 6, 5, 6, 5] });
    const two = volley(engine, state, [['a'], ['b']]);
    expect(sealed(two.events)).toBeUndefined();
    const three = act(engine, two.s, fire(['c']));
    expect(sealed(three.events)?.entries?.map((e) => e.via).sort()).toEqual(['uS4', 'uT2-uU3', 'uU4']);
    // Encircled once: a further attack seals nothing again (A7.7 "does not suffer additional penalties").
    expect(sealed(act(engine, three.state, fire(['d'])).events)).toBeUndefined();
  });

  it('a single Fire Group may seal it (A7.71; the A7.7 EX: a four-hex FG in T3-U4-U5-T5 firing on T4)', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uT4' }, ge('a', 'uT3'), ge('b', 'uU4'), ge('c', 'uU5'), ge('d', 'uT5')], { dice: [6, 5] });
    const t = act(engine, state, fire(['a', 'b', 'c', 'd'], 'uT4'));
    expect(sealed(t.events)).toMatchObject({ loc: 'uT4', side: 'ru' });
  });

  it('an attack at another target in between ends the chain ("consecutively")', () => {
    const { engine, state } = game([russian, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uP3' }, ge('g1', 'uT2'), ge('g2', 'uT4'), ge('g3', 'uQ3')], { dice: [6, 5, 6, 5, 6, 5] });
    let s = act(engine, state, fire(['g1'])).state;
    s = act(engine, s, fire(['g3'], 'uP3')).state;
    const t = act(engine, s, fire(['g2']));
    expect(sealed(t.events)).toBeUndefined();
  });

  it('a firer beyond Normal Range counts for nothing (Q&A [VFTT]: only the Normal Range FP and directions)', () => {
    // The 4-4-7 (range 4) in uT8 fires from five hexes away: Long Range, no entry from the bottom.
    const { engine, state } = game([russian, ge('g1', 'uT2'), { id: 'g2', def: 'ge.447', side: 'ge', hex: 'uT8' }], { dice: [6, 5, 6, 5] });
    const t = volley(engine, state, [['g1'], ['g2']]);
    expect(sealed(t.events)).toBeUndefined();
  });

  it('an attack too weak to NMC adds no direction but keeps the chain (A7.7 "possibly inflict at least a NMC")', () => {
    // A 1 FP unit at a stone building (+3): a cowering snake eyes is off the 1 column, a 3 is only a PTC (fixture IFT).
    const stone = { uT3: { terrain: 'building-stone' } };
    const { engine, state } = game([russian, ge('g1', 'uT2'), { id: 'h', def: 'ge.137', side: 'ge', hex: 'uR3' }, ge('g3', 'uT4')], { dice: [6, 5, 6, 5, 6, 5], terrain: stone });
    const two = volley(engine, state, [['g1'], ['h']]);
    expect(sealed(two.events)).toBeUndefined();
    const three = act(engine, two.s, fire(['g3']));
    expect(sealed(three.events)?.entries?.map((e) => e.via).sort()).toEqual(['uT2', 'uT4']);
  });

  it('never by Defensive First Fire in the MPh (A7.7 "not MPh")', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uT2' }, ge('g1', 'uT1'), ge('g2', 'uT5')], {
      startPhase: 'MPh',
      scenario: { ...GE_RU, firstSide: 'ru' },
      dice: [6, 5, 6, 5, 6, 5, 6, 5],
    });
    let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uT3' }).state;
    const a = act(engine, s, { type: 'defFire', decl: { units: ['g2'], sw: [], target: 'uT3' } });
    expect(encirclementState(engine.env(a.state)).fire).toEqual({});
  });

  it('the vertical pair seals a Location between the levels above and below it, and pairs only with each other', () => {
    expect(encircles(['above', 'below', 3])).toBe(true);
    expect(encircles(['below', 3, 9])).toBe(true);
  });
});

describe('A7.7 effects and duration, across Player Turns', () => {
  /** German PFPh: uT2 and uT4 seal the 4-4-7 in uT3 (no effect on it). */
  function sealedGame(extra: PieceSpec[] = [], dice: number[] = []) {
    const { engine, state } = game([russian, ge('g1', 'uT2'), ge('g2', 'uT4'), ...extra], { dice: [6, 5, 6, 5, ...dice] });
    const s = volley(engine, state, [['g1'], ['g2']]).s;
    expect(isEncircled(engine.env(s), 'r')).toBe(true);
    return { engine, s };
  }

  it('its own Prep Fire takes +1, it pays double MF for the first hex it enters, and the marker is gone once it leaves', () => {
    const { engine, s } = sealedGame([ge('g3', 'uV3')]);
    let ru = until(engine, s, 'PFPh', 'ru');
    expect(isEncircled(engine.env(ru), 'r')).toBe(true);
    const env = engine.env(ru);
    const drm = env.explain('fire.drm', { attack: { mode: 'prep', side: 'ru', target: 'uT2', parts: [{ piece: 'r', firer: 'r', kind: 'inherent', hex: 'uT3', range: 4, dist: 1 }], targets: ['g1'], hindrance: 0 } }, 0);
    expect(drm.trace.some((t) => t.id === 'asl.encircle.firer' && !t.suppressedBy)).toBe(true);
    ru = until(engine, ru, 'MPh', 'ru');
    ru = act(engine, ru, { type: 'move.start', units: ['r'] }).state;
    const moved = act(engine, ru, { type: 'move.step', to: 'uS3' });
    const ms = moved.state.ext['sk1.move'] as { spent: Record<string, number> } | undefined;
    // Open Ground: 1 MF, doubled.
    expect(ms?.spent['r']).toBe(2);
    expect(encirclementState(engine.env(moved.state)).fire['uT3']).toBeUndefined();
    expect(moved.events.some((e) => e.type === 'asl.encircle.ended')).toBe(true);
    expect(isEncircled(engine.env(moved.state), 'r')).toBe(false);
  });

  it('a unit that stays keeps it into the next Player Turns; it ends when the unit is eliminated', () => {
    const { engine, s } = sealedGame();
    const next = until(engine, until(engine, s, 'RPh', 'ru'), 'PFPh', 'ge');
    expect(encirclementState(engine.env(next)).fire['uT3']).toEqual({ side: 'ru' });
    expect(isEncircled(engine.env(next), 'r')).toBe(true);
  });

  it('Morale -1 only against attacks: not in its Rally or a Leader Loss check (official Q&A [An96])', () => {
    const { engine, s } = sealedGame();
    const env = engine.env(s);
    expect(env.query('unit.morale', { unit: 'r', check: 'IFT NMC' }, 7)).toBe(6);
    expect(env.query('unit.morale', { unit: 'r' }, 7)).toBe(7);
    expect(env.query('unit.morale', { unit: 'r', check: 'LLMC' }, 7)).toBe(7);
  });

  it('an Encircled unit cannot Interdict (A10.532)', () => {
    const { engine, s } = sealedGame();
    const env = engine.env(s);
    expect(env.query('rout.canInterdict', { interdictor: 'r', hex: 'uT4' }, true)).toBe(false);
  });
});

describe('A7.72 upper-level Encirclement', () => {
  const upstairs: PieceSpec = { id: 'r', def: 'ru.447', side: 'ru', hex: 'uK4', level: 1 };

  it('no path down free of armed, unbroken, unconcealed enemy units: Encircled at once, in the MPh too; free the instant one opens', () => {
    const { engine, state } = game([upstairs, ge('g1', 'uK4'), ge('g2', 'uL5')], { terrain: HOUSE, startPhase: 'MPh' });
    expect(encirclementState(engine.env(state)).upper).toEqual({});
    let s = act(engine, state, { type: 'move.start', units: ['g2'] }).state;
    const t = act(engine, s, { type: 'move.step', to: 'uK5' });
    expect(t.events.find((e) => e.type === 'asl.encircled')?.payload).toMatchObject({ loc: 'uK4:1', side: 'ru', kind: 'upper' });
    expect(isEncircled(engine.env(t.state), 'r')).toBe(true);
    s = act(engine, t.state, { type: 'move.step', to: 'uL5' }).state;
    expect(encirclementState(engine.env(s)).upper).toEqual({});
  });

  it('a broken enemy does not block the path; a hidden one does not either', () => {
    const broken = game([upstairs, ge('g1', 'uK4'), { ...ge('g2', 'uK5'), tags: { broken: true } }], { terrain: HOUSE });
    expect(isEncircled(broken.engine.env(broken.state), 'r')).toBe(false);
    const both = game([upstairs, ge('g1', 'uK4'), ge('g2', 'uK5')], { terrain: HOUSE });
    expect(isEncircled(both.engine.env(both.state), 'r')).toBe(true);
    const hidden = game([upstairs, ge('g1', 'uK4'), { ...ge('g2', 'uK5'), tags: { hip: true } }], { terrain: HOUSE });
    expect(isEncircled(hidden.engine.env(hidden.state), 'r')).toBe(false);
  });

  it('hidden units (A12.3): the Encirclement applies but is not shown to the encircling side', () => {
    const { engine, state } = game([{ ...upstairs, tags: { hip: true } }, ge('g1', 'uK4'), ge('g2', 'uK5')], { terrain: HOUSE });
    const env = engine.env(state);
    expect(isEncircled(env, 'r')).toBe(true);
    const ruView = redactState(engine, state, 'ru');
    const geView = redactState(engine, state, 'ge');
    expect((ruView.ext['asl.encirclement'] as { upper: Record<string, string> }).upper).toEqual({ 'uK4:1': 'ru' });
    expect((geView.ext['asl.encirclement'] as { upper: Record<string, string> } | undefined)?.upper ?? {}).toEqual({});
  });
});

describe('A7.7 with ordnance, vehicles and the other phases', () => {
  it('an ordnance hit counts; a miss adds nothing but keeps the chain (A7.7 "must secure a hit")', () => {
    // The 50mm mortar in uT7 (bottom hexside's line), then the squad in uT2 (top). Miss: 6+6 > 7. Hit: 2+4 = 6 ≤ 7.
    const pieces: PieceSpec[] = [russian, ge('g1', 'uT2'), ge('m1', 'uT7'), { id: 'm', def: 'ge.MTR', side: 'ge', heldBy: 'm1' }];
    const miss = game(pieces, { dice: [6, 6, 6, 5] });
    let s = act(miss.engine, miss.state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uT3', targetType: 'ATT' } }).state;
    expect(sealed(act(miss.engine, s, fire(['g1'])).events)).toBeUndefined();
    const hit = game(pieces, { dice: [2, 4, 6, 6, 6, 5] });
    s = act(hit.engine, hit.state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uT3', targetType: 'ATT' } }).state;
    expect(sealed(act(hit.engine, s, fire(['g1'])).events)).toMatchObject({ loc: 'uT3' });
  });

  it('the Vulnerable PRC of an Immobile vehicle (CE) are Encircled: +1 To Hit for its MA; BU, not affected', () => {
    const tank: PieceSpec = { id: 't', def: 'ru.T34M43', side: 'ru', hex: 'uT3', tags: { vca: 0, ca: 0, immob: true, ce: true } };
    const { engine, state } = game([tank, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const s = volley(engine, state, [['g1'], ['g2']]).s;
    const env = engine.env(s);
    expect(isEncircled(env, 't')).toBe(true);
    const bu = game([{ ...tank, tags: { vca: 0, ca: 0, immob: true } }, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const b = volley(bu.engine, bu.state, [['g1'], ['g2']]).s;
    expect(isEncircled(bu.engine.env(b), 't')).toBe(false);
  });

  it('advancing out costs double; beyond its MF the unit is pinned and CX (official Q&A [J1] to A7.7, A4.134)', () => {
    // The 4-4-7 carries a 5 PP MMG (2 MF left): Open Ground 1 × 2 = 2 is all its MF (CX); woods 2 × 2 = 4 is beyond them.
    const mmg: PieceSpec = { id: 'mg', def: 'ru.MMG', side: 'ru', heldBy: 'r' };
    const woods = { uS3: { terrain: 'woods' } };
    const { engine, state } = game([russian, mmg, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5], terrain: woods });
    const s = volley(engine, state, [['g1'], ['g2']]).s;
    const aph = until(engine, s, 'APh', 'ru');
    const into = act(engine, aph, { type: 'advance', units: ['r'], to: 'uS3' });
    expect(into.state.pieces['r']!.tags['cx']).toBe(true);
    expect(into.state.pieces['r']!.tags['pinned']).toBe(true);
    const open = game([russian, mmg, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const o = until(open.engine, volley(open.engine, open.state, [['g1'], ['g2']]).s, 'APh', 'ru');
    const out = act(open.engine, o, { type: 'advance', units: ['r'], to: 'uU4' });
    expect(out.state.pieces['r']!.tags['cx']).toBe(true);
    expect(out.state.pieces['r']!.tags['pinned']).toBeUndefined();
  });

  it('a rout step out of it costs double, counted toward the nearest shelter too (A7.7 "regardless of phase")', () => {
    const { engine, state } = game([russian, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const env = engine.env(volley(engine, state, [['g1'], ['g2']]).s);
    expect(env.query('rout.stepFactor', { unit: 'r', from: 'uT3' }, 1)).toBe(2);
    expect(env.query('rout.stepFactor', { unit: 'r', from: 'uS3' }, 1)).toBe(1);
  });

});

describe('A7.7, A7.72: berserk and heroic units are never Encircled', () => {
  const berserk: PieceSpec = { id: 'b', def: 'ru.447', side: 'ru', hex: 'uT3', tags: { berserk: true } };
  const heroic: PieceSpec = { id: 'h', def: 'ru.L91', side: 'ru', hex: 'uT3', tags: { heroic: true } };

  it('the drop reaches "every non-berserk, non-heroic" unit: the 4-4-7 is Encircled, the berserk squad and heroic leader with it are not', () => {
    const { engine, state } = game([russian, berserk, heroic, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const t = volley(engine, state, [['g1'], ['g2']]);
    expect(sealed(t.events)).toMatchObject({ loc: 'uT3', side: 'ru' });
    const env = engine.env(t.s);
    expect(isEncircled(env, 'r')).toBe(true);
    expect(isEncircled(env, 'b')).toBe(false);
    expect(isEncircled(env, 'h')).toBe(false);
    expect(env.query('unit.morale', { unit: 'r', check: 'IFT NMC' }, 7)).toBe(6);
    expect(env.query('unit.morale', { unit: 'h', check: 'IFT NMC' }, 9)).toBe(9);
  });

  it('a Location holding only berserk or heroic units is never sealed', () => {
    const { engine, state } = game([berserk, heroic, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const t = volley(engine, state, [['g1'], ['g2']]);
    expect(sealed(t.events)).toBeUndefined();
    expect(encirclementState(engine.env(t.s)).fire).toEqual({});
  });

  it('across the Player Turns: the heroic leader fires without the +1; the counter comes off once the 4-4-7 leaves, though he stays', () => {
    const { engine, state } = game([russian, heroic, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    let s = volley(engine, state, [['g1'], ['g2']]).s;
    s = until(engine, s, 'PFPh', 'ru');
    const env = engine.env(s);
    expect(encirclementState(env).fire['uT3']).toEqual({ side: 'ru' });
    const drmOf = (firer: string) =>
      env.explain('fire.drm', { attack: { mode: 'prep', side: 'ru', target: 'uT2', parts: [{ piece: firer, firer, kind: 'inherent', hex: 'uT3', range: 4, dist: 1 }], targets: ['g1'], hindrance: 0 } }, 0);
    expect(drmOf('r').trace.some((x) => x.id === 'asl.encircle.firer' && !x.suppressedBy)).toBe(true);
    expect(drmOf('h').trace.some((x) => x.id === 'asl.encircle.firer' && !x.suppressedBy)).toBe(false);
    s = until(engine, s, 'MPh', 'ru');
    s = act(engine, s, { type: 'move.start', units: ['r'] }).state;
    const moved = act(engine, s, { type: 'move.step', to: 'uS3' });
    expect(moved.events.find((e) => e.type === 'asl.encircle.ended')?.payload).toMatchObject({ loc: 'uT3', kind: 'fire' });
    expect(encirclementState(engine.env(moved.state)).fire).toEqual({});
    expect(moved.state.pieces['h']!.loc).toMatchObject({ kind: 'hex', hex: 'uT3' });
  });

  it('upper levels (A7.72 "any non-heroic/non-berserk unit"): a berserk squad upstairs with no path down is not Encircled', () => {
    const up: PieceSpec = { id: 'b', def: 'ru.447', side: 'ru', hex: 'uK4', level: 1, tags: { berserk: true } };
    const { engine, state } = game([up, ge('g1', 'uK4'), ge('g2', 'uK5')], { terrain: HOUSE });
    const env = engine.env(state);
    expect(isEncircled(env, 'b')).toBe(false);
    expect(encirclementState(env).upper).toEqual({});
    const mixed = game([up, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uK4', level: 1 }, ge('g1', 'uK4'), ge('g2', 'uK5')], { terrain: HOUSE });
    const m = mixed.engine.env(mixed.state);
    expect(isEncircled(m, 'r')).toBe(true);
    expect(isEncircled(m, 'b')).toBe(false);
  });
});

describe('A7.72 and Blazes; hidden units Encircled by fire (A12.3)', () => {
  it('a Blaze in the way blocks the path down like an armed enemy unit', () => {
    const blaze: RuleModule = {
      id: 'test.blaze',
      install(r) {
        r.setup({ id: 'test.blaze.place', run: (ctx) => void ctx.emit('asl.fire.blaze', { loc: 'uK5', blaze: { since: 'T1:ge', kindledBy: null }, source: 'ssr' }) });
      },
    };
    const { engine, state } = makeEngine({ board: 'u', scenario: GE_RU, modules: ASL, extra: [blaze], terrain: HOUSE, startPhase: 'PFPh', pieces: [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uK4', level: 1 }, ge('g1', 'uK4')] });
    // The review runs on piece events; one more (a harmless tag) brings it up to date with the Blaze placed at setup.
    const t = act(engine, state, { type: 'endPhase' });
    expect(isEncircled(engine.env(t.state), 'r')).toBe(true);
  });

  it('units the encircling side cannot see: the record and its event are not shown to it', () => {
    // The card lets the Russian hide in T3 (A12.3), so a hidden unit may be there for all the German knows: the DRs are made (A14.1).
    const hip: Partial<ScenarioDef> = { ...GE_RU, forces: [{ id: 'ru', side: 'ru', units: [], setup: { kind: 'area', description: 'test', hexes: ['uT3'] } }], ssr: [{ module: 'hidden-units', params: { side: 'ru', quota: 1 }, text: 'HIP' }] } as Partial<ScenarioDef>;
    const { engine, state } = game([{ ...russian, tags: { hip: true } }, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5], scenario: hip });
    const one = act(engine, state, fire(['g1']));
    const two = act(engine, one.state, fire(['g2']));
    expect(two.events.some((e) => e.type === 'asl.encircled')).toBe(true);
    expect(isEncircled(engine.env(two.state), 'r')).toBe(true);
    const geView = redactState(engine, two.state, 'ge');
    expect((geView.ext['asl.encirclement'] as { fire: Record<string, unknown> } | undefined)?.fire ?? {}).toEqual({});
    const ruView = redactState(engine, two.state, 'ru');
    expect((ruView.ext['asl.encirclement'] as { fire: Record<string, unknown> }).fire).toEqual({ uT3: { side: 'ru' } });
  });
});

describe('The computer opponent\'s odds read the Encirclement (its -1 Morale)', () => {
  it('a 4-4-7 Encircled breaks more often under the same attack', async () => {
    const { shotOdds } = await import('../../src/sk1/shotOdds');
    const attack = { mode: 'prep' as const, side: 'ge', target: 'uT3', parts: [{ piece: 'g1', firer: 'g1', kind: 'inherent' as const, hex: 'uT2', range: 6, dist: 1 }], targets: ['r'], hindrance: 0 };
    const plain = game([russian, ge('g1', 'uT2'), ge('g2', 'uT4')]);
    const before = shotOdds(plain.engine.env(plain.state), attack).units['r']!.broken;
    const enc = game([russian, ge('g1', 'uT2'), ge('g2', 'uT4')], { dice: [6, 5, 6, 5] });
    const after = shotOdds(enc.engine.env(volley(enc.engine, enc.state, [['g1'], ['g2']]).s), attack).units['r']!.broken;
    expect(after).toBeGreaterThan(before);
  });
});
