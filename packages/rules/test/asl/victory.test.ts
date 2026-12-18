import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { askPhaseOwner } from '../../src/common/turn';
import { CAPTURED_FROM, aslCoreModules, bpvOf, capture, isCaptured, casualties, casualtyVp, heldCvp, piecesModule, turnModule, vehicleVp, type CounterDef, type ScenarioDef, type VehicleDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS as BASE, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Victory Points of crews, Guns and vehicles and the capture of Guns (ASLRB A26.21, A26.211, A26.212, A26.213, A26.221,
 * A26.222, A26.23; A20.5 with the Q&A to A20.5, A26.21 & A26.222). Board u is Open Ground for these tests.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const testModule: RuleModule = {
  id: 'test.victory',
  install(r) {
    const again = (ctx: Ctx, d: { id: string; owner: string }) => {
      ctx.popDecision(d.id);
      askPhaseOwner(ctx, d.owner);
    };
    r.action<Action & { unit: string }>({ type: 'test.kill', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (ctx.emit('piece.eliminated', { id: a.unit, reason: 'test' }), again(ctx, d)) });
    r.action<Action & { unit: string; guard: string }>({ type: 'test.capture', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (capture(ctx, a.unit, a.guard, 'cc'), again(ctx, d)) });
    r.action<Action & { id: string; hex: string }>({ type: 'test.move', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex } }), again(ctx, d)) });
    r.action<Action & { id: string; def: string; hex: string }>({ type: 'test.spawn', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (ctx.emit('piece.created', { piece: { id: a.id, defId: a.def, side: a.side, loc: { kind: 'hex', hex: a.hex }, tags: {} } }), again(ctx, d)) });
    r.action<Action & { id: string; tags: Record<string, unknown> }>({ type: 'test.tag', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> }), again(ctx, d)) });
  },
};
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }], forces: [] };

const vehicleDef = (id: string, strongest: number, more: Partial<VehicleDef> = {}): VehicleDef =>
  ({ ...(BASE['ge.pzivf2'] as VehicleDef), id, nationality: 'ru', name: id, af: { hull: { front: strongest, side: 1, rear: 1 }, turret: { front: 1, side: 1, rear: 1 } }, ...more }) as VehicleDef;
const COUNTERS: Record<string, CounterDef> = {
  'ru.228c': { id: 'ru.228c', nationality: 'ru', kind: 'crew', quality: 'E', fp: 2, range: 2, morale: 8, brokenMorale: 8, selfRally: true, assaultFire: false, elrExempt: true } as CounterDef,
  // A Gun the Germans field, a light-enough mortar (a Gun counter, not a SW) and a Gun on a fixture-style crew.
  'ge.MTR81s': { ...BASE['ge.AT75L']!, id: 'ge.MTR81s', type: 'MTR', caliber: 81, m: 10 } as CounterDef,
  // The A26.212 EX's vehicles by their single strongest AF: a T-70 (6), a KV-1E (11), a T-37 (1), an IS-3 (26).
  'ru.t70': vehicleDef('ru.t70', 6),
  'ru.kv1e': vehicleDef('ru.kv1e', 11),
  'ru.t37': vehicleDef('ru.t37', 1),
  'ru.is3': vehicleDef('ru.is3', 26),
  // An unarmed truck (no crew) and an unarmored AA vehicle with its MA and crew.
  'ru.truck': { ...(BASE['ge.truck'] as VehicleDef), id: 'ru.truck', nationality: 'ru' } as CounterDef,
  'ru.iag10': { ...(BASE['ge.truck'] as VehicleDef), id: 'ru.iag10', nationality: 'ru', ma: { type: 'AA', caliber: 76, ammo: { he: true, ap: true } } } as CounterDef,
};

function game(pieces: PieceSpec[], opts: { phase?: string; dice?: number[]; scenario?: Partial<ScenarioDef>; modules?: RuleModule[] } = {}) {
  return makeEngine({ board: 'u', scenario: { ...RU_GE, ...opts.scenario }, modules: opts.modules ?? ASL, extra: [testModule], startPhase: opts.phase ?? 'RPh', pieces, counters: COUNTERS, dice: [...(opts.dice ?? []), ...Array(80).fill(3)] }) as { engine: Engine; state: GameState };
}
const vp = (engine: Engine, s: GameState, unit: string) => engine.env(s).query('vp.casualty', { unit }, 0);
const exitVp = (engine: Engine, s: GameState, unit: string) => engine.env(s).query('vp.exit', { unit }, 0);
const rows = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.casualty').map((e) => e.payload as { unit: string; side: string; kind: string; vp: number; reason: string });
/** Gives the phase decision, answering any other decision first with its first legal action. */
function toPhase(engine: Engine, s0: GameState) {
  let s = s0;
  for (let i = 0; i < 20 && engine.currentDecision(s)!.kind !== 'phase'; i++) s = act(engine, s, engine.legalActions(s, engine.currentDecision(s)!.owner)[0]!).state;
  return s;
}
/** Plays on, ending phases and passing, until `until` holds. */
function playTo(engine: Engine, s0: GameState, until: (s: GameState) => boolean) {
  let s = s0;
  const events: GameEvent[] = [];
  for (let i = 0; i < 400 && !until(s) && !s.result; i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal[0]!;
    const r = act(engine, s, a);
    events.push(...r.events);
    s = r.state;
  }
  return { s, events };
}

describe('A26.211: crews (S1: the Starter Kit values a crew as the cards and A26.211 do)', () => {
  it('a crew eliminated books two CVP under both rulesets', () => {
    for (const modules of [SK, ASL]) {
      const { engine, state } = game([{ id: 'c', def: 'ru.228c', side: 'ru', hex: 'uB2' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ9' }], { modules });
      const s = toPhase(engine, state);
      const t = act(engine, s, { type: 'test.kill', unit: 'c' });
      expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'c', side: 'ru', kind: 'eliminated', vp: 2 })]);
    }
  });

  it('a captured crew is two CVP by side record, also when eliminated as a prisoner; freed and still Unarmed it is worth one (A20.5, Q&A to A20.5, A26.21 & A26.222)', () => {
    const { engine, state } = game([{ id: 'c', def: 'ru.228c', side: 'ru', hex: 'uB3' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uB2' }]);
    let s = toPhase(engine, state);
    let t = act(engine, s, { type: 'test.capture', unit: 'c', guard: 'g' });
    s = t.state;
    expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'c', side: 'ru', kind: 'captured', vp: 2 })]);
    expect(s.pieces['c']).toMatchObject({ defId: 'x.unarmedh', tags: { wasDef: 'ru.228c' } });
    expect(vp(engine, s, 'c')).toBe(2);
    // Eliminated while a prisoner: the capture's two go, its normal two are booked by the elimination (A26.222).
    t = act(engine, s, { type: 'test.kill', unit: 'c' });
    expect(rows(t.events).map((r) => [r.kind, r.vp])).toEqual(expect.arrayContaining([['eliminated', 2], ['released', -2]]));
    expect(casualtyVp(engine.env(t.state), 'ru')).toBe(2);
    // The same ex-crew no longer a prisoner (its Guard gone, released) is an Unarmed HS: one VP.
    const free = game([{ id: 'c', def: 'x.unarmedh', side: 'ru', hex: 'uB3', tags: { wasDef: 'ru.228c' } }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ9' }]);
    const fs = toPhase(free.engine, free.state);
    expect(vp(free.engine, fs, 'c')).toBe(1);
    expect(rows(act(free.engine, fs, { type: 'test.kill', unit: 'c' }).events)).toEqual([expect.objectContaining({ unit: 'c', kind: 'eliminated', vp: 1 })]);
  });
});

describe('A26.212, A26.213: Guns and vehicles', () => {
  it('a non-vehicular Gun is worth two VP, even dismantled; the Starter Kit books it nothing (its cards price Guns themselves)', () => {
    const pieces: PieceSpec[] = [{ id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uB2' }, { id: 'm', def: 'ge.MTR81s', side: 'ge', hex: 'uB3', tags: { dismantled: true } }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ9' }];
    const sk = game(pieces, { modules: SK });
    expect([vp(sk.engine, sk.state, 'gun'), vp(sk.engine, sk.state, 'm')]).toEqual([0, 0]);
    const full = game(pieces);
    expect([vp(full.engine, full.state, 'gun'), vp(full.engine, full.state, 'm')]).toEqual([2, 2]);
    const s = toPhase(full.engine, full.state);
    expect(rows(act(full.engine, s, { type: 'test.kill', unit: 'gun' }).events)).toEqual([expect.objectContaining({ unit: 'gun', side: 'ge', kind: 'eliminated', vp: 2 })]);
  });

  it('the EX\'s vehicles: a T-70 six, a KV-1E seven, a T-37 five, an IS-3 ten; an unarmed truck one, an armed unarmored one four', () => {
    const ids = ['ru.t70', 'ru.kv1e', 'ru.t37', 'ru.is3', 'ru.truck', 'ru.iag10'];
    const { engine, state } = game(ids.map((def, i) => ({ id: `v${i}`, def, side: 'ru', hex: `uB${i + 2}` })));
    const env = engine.env(state);
    expect(ids.map((_, i) => vehicleVp(env, state.pieces[`v${i}`]!, COUNTERS[ids[i]!] as VehicleDef))).toEqual([6, 7, 5, 10, 1, 4]);
    expect(ids.map((_, i) => vp(engine, state, `v${i}`))).toEqual([6, 7, 5, 10, 1, 4]);
  });

  it('the counters in play: PzKpfw IVF2 six, T-34 M41 seven, PSW 234/1 five; one less with the MA malfunctioned or disabled (A26.21, A26.212)', () => {
    const { engine, state } = game([
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uB2' },
      { id: 't34', def: 'ru.T34M41', side: 'ru', hex: 'uB3' },
      { id: 'psw', def: 'ge.psw2341', side: 'ge', hex: 'uB4' },
      { id: 'malf', def: 'ge.pzivf2', side: 'ge', hex: 'uB5', tags: { malf: true } },
      { id: 'dis', def: 'ge.pzivf2', side: 'ge', hex: 'uB6', tags: { maDisabled: true } },
    ]);
    expect(['pz', 't34', 'psw', 'malf', 'dis'].map((u) => vp(engine, state, u))).toEqual([6, 7, 5, 5, 5]);
  });

  it('the Starter Kit still books a vehicle its counter\'s value (none), and none under Recall', () => {
    const { engine, state } = game([{ id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uB2' }, { id: 'rc', def: 'ge.pzivf2', side: 'ge', hex: 'uB3', tags: { recall: true } }], { modules: SK });
    expect([vp(engine, state, 'pz'), vp(engine, state, 'rc')]).toEqual([0, 0]);
  });

  it('a Recalled vehicle eliminated on the map scores (A26.221), but exits for no VP (A26.23)', () => {
    const { engine, state } = game([{ id: 'rc', def: 'ge.pzivf2', side: 'ge', hex: 'uB3', tags: { recall: true, maDisabled: true } }, { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uB4' }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ9' }]);
    expect(vp(engine, state, 'rc')).toBe(5);
    expect(exitVp(engine, state, 'rc')).toBe(0);
    expect(exitVp(engine, state, 'pz')).toBe(6);
    const t = act(engine, toPhase(engine, state), { type: 'test.kill', unit: 'rc' });
    expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'rc', side: 'ge', kind: 'eliminated', vp: 5 })]);
  });

  it('a wreck removed later books nothing more: its value was booked when it was wrecked', () => {
    const { engine, state } = game([{ id: 'wk', def: 'ge.pzivf2', side: 'ge', hex: 'uB3', tags: { wreck: true } }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ9' }]);
    expect(vp(engine, state, 'wk')).toBe(0);
    expect(rows(act(engine, toPhase(engine, state), { type: 'test.kill', unit: 'wk' }).events)).toEqual([]);
  });

  it('a Gun removed on a repair dr of 6 is eliminated for CVP (Q&A to A26.212)', () => {
    const { engine, state } = game([{ id: 'c', def: 'ge.228c', side: 'ge', hex: 'uB2' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c', tags: { malf: true } }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ9' }], { scenario: { firstSide: 'ge' }, dice: Array(10).fill(6) });
    const s = toPhase(engine, state);
    const t = act(engine, s, { type: 'rally.repair', unit: 'c', sw: 'gun' });
    expect(t.state.pieces['gun']!.loc.kind).toBe('eliminated');
    expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'gun', side: 'ge', kind: 'eliminated', vp: 2 })]);
  });

  it('a Gun destroyed by its own crew is eliminated for CVP (A9.73, A26.221)', () => {
    const { engine, state } = game([{ id: 'c', def: 'ge.228c', side: 'ge', hex: 'uB2' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c' }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ9' }], { scenario: { firstSide: 'ge' }, phase: 'PFPh' });
    const t = act(engine, toPhase(engine, state), { type: 'sw.destroy', sw: 'gun' });
    expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'gun', side: 'ge', kind: 'eliminated', vp: 2 })]);
  });

  it('the Casualty Tally counts no Gun or vehicle (A16.11: MMC only)', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ9' }]);
    const env = engine.env(state);
    expect([bpvOf(env, 'ge.AT75L'), bpvOf(env, 'ge.pzivf2'), bpvOf(env, 'ge.MTR81s')]).toEqual([0, 0, 0]);
  });
});

describe('A26.222: a captured Gun', () => {
  // The Russian 4-4-7 alone with the unpossessed German Gun in B2; a German 4-6-7 in B3 to take it back.
  const pieces: PieceSpec[] = [{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uB2' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ9' }];

  it('Recovered by the enemy it is captured: two CVP to the captor at once, the Gun marked as captured from its owner', () => {
    const { engine, state } = game(pieces, { dice: [1] });
    const t = act(engine, toPhase(engine, state), { type: 'rally.recover', unit: 'r', sw: 'gun' });
    expect(t.state.pieces['gun']).toMatchObject({ side: 'ru', loc: { kind: 'held', by: 'r' }, tags: { [CAPTURED_FROM]: 'ge' } });
    expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'gun', side: 'ge', kind: 'captured', vp: 2, reason: 'captured (ASLRB A26.222)' })]);
    expect(casualtyVp(engine.env(t.state), 'ge')).toBe(2);
  });

  it('held across Player Turns, then Recovered back by its owner: the capture\'s CVP are lost at once and the mark comes off; captured again, two once more', () => {
    const { engine, state } = game([...pieces.slice(0, 2), { id: 'g', def: 'ge.467', side: 'ge', hex: 'uB3' }], { dice: [1] });
    let s = act(engine, toPhase(engine, state), { type: 'rally.recover', unit: 'r', sw: 'gun' }).state;
    // The German Player Turn: the Gun is still captured, its two CVP still the Russians'.
    s = playTo(engine, s, (x) => x.attacker === 'ge' && x.phase === 'RPh').s;
    s = toPhase(engine, s);
    expect(s.pieces['gun']!.tags[CAPTURED_FROM]).toBe('ge');
    expect(heldCvp(engine.env(s), 'gun')).toBe(2);
    // The Russian is gone (the Gun left unpossessed in B2) and the German 4-6-7 is in B2: it Recovers its Gun.
    s = act(engine, s, { type: 'test.kill', unit: 'r' }).state;
    s = act(engine, s, { type: 'test.move', id: 'g', hex: 'uB2' }).state;
    let t = act(engine, toPhase(engine, s), { type: 'rally.recover', unit: 'g', sw: 'gun' });
    expect(t.state.pieces['gun']).toMatchObject({ side: 'ge', loc: { kind: 'held', by: 'g' } });
    expect(t.state.pieces['gun']!.tags[CAPTURED_FROM]).toBeUndefined();
    expect(rows(t.events)).toEqual([expect.objectContaining({ unit: 'gun', side: 'ge', kind: 'released', vp: -2, reason: 'recovered by its owner (ASLRB A26.222)' })]);
    expect(heldCvp(engine.env(t.state), 'gun')).toBe(0);
    // The German's own again: no captured penalty (A21.11 reads the weapon against its user's side).
    expect(isCaptured(engine.env(t.state), t.state.pieces['gun']!)).toBe(false);
    // Lost again and Recovered by a Russian: captured anew.
    s = act(engine, t.state, { type: 'test.kill', unit: 'g' }).state;
    s = playTo(engine, s, (x) => x.attacker === 'ru' && x.phase === 'RPh').s;
    s = act(engine, toPhase(engine, s), { type: 'test.spawn', id: 'r2', def: 'ru.447', side: 'ru', hex: 'uB2' }).state;
    t = act(engine, toPhase(engine, s), { type: 'rally.recover', unit: 'r2', sw: 'gun' });
    expect(t.state.pieces['gun']!.tags[CAPTURED_FROM]).toBe('ge');
    expect(heldCvp(engine.env(t.state), 'gun')).toBe(2);
  });

  it('eliminated while captured: no longer captured, and the captor keeps the normal two CVP (A26.222)', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uB2' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ9' }], { dice: [1] });
    let s = act(engine, toPhase(engine, state), { type: 'rally.recover', unit: 'r', sw: 'gun' }).state;
    const t = act(engine, toPhase(engine, s), { type: 'test.kill', unit: 'gun' });
    s = t.state;
    expect(rows(t.events).map((r) => [r.side, r.kind, r.vp])).toEqual(expect.arrayContaining([['ge', 'eliminated', 2], ['ge', 'released', -2]]));
    expect(rows(t.events).some((r) => r.side === 'ru')).toBe(false);
    expect(casualtyVp(engine.env(s), 'ge')).toBe(2);
    expect(casualtyVp(engine.env(s), 'ru')).toBe(0);
    expect(heldCvp(engine.env(s), 'gun')).toBe(0);
    expect(s.pieces['gun']!.tags[CAPTURED_FROM]).toBeUndefined();
  });

  it('still captured as the scenario ends: double to its captor (A26.222)', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uB2' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ9' }], { dice: [1], scenario: { turns: 1 } });
    const s0 = act(engine, toPhase(engine, state), { type: 'rally.recover', unit: 'r', sw: 'gun' }).state;
    const { s, events } = playTo(engine, s0, () => false);
    expect(s.result).not.toBeNull();
    expect(rows(events)).toEqual(expect.arrayContaining([expect.objectContaining({ unit: 'gun', side: 'ge', kind: 'captured', vp: 2, reason: 'captured at the end of the scenario: double (ASLRB A26.222)' })]));
    expect(heldCvp(engine.env(s), 'gun')).toBe(4);
    expect(casualties(engine.env(s), 'ge').filter((c) => c.unit === 'gun').length).toBe(2);
  });

  it('the Starter Kit books no CVP for a Gun Recovered by the enemy and marks nothing', () => {
    const { engine, state } = game(pieces, { dice: [1], modules: SK });
    const t = act(engine, toPhase(engine, state), { type: 'rally.recover', unit: 'r', sw: 'gun' });
    expect(t.state.pieces['gun']!.side).toBe('ru');
    expect(t.state.pieces['gun']!.tags[CAPTURED_FROM]).toBeUndefined();
    expect(rows(t.events)).toEqual([]);
  });
});
