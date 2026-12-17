import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { aslCoreModules } from '../src';
import { ccAttackPreview } from '../src/sk1/closeCombat';
import { controlState } from '../src/sk1/scenario';
import { interdicted } from '../src/sk1/rout';
import { sk2CoreModules } from '../src/sk2';
import { sk3CoreModules } from '../src/sk3';
import { T3 } from '../src/sk3/status';
import { COUNTERS, RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';
import type { VehicleDef } from '../src';

/*
 * Infantry against vehicles (SK4 3.7, 3.8, 3.3.4, 3.2.2.1, 4.2, 4.3, 7.13): the PAATC, Close Combat
 * with a vehicle (sequential, CCV attacks, vehicle MG attacks), CC Reaction Fire, Triple Point Blank
 * Fire, Melee with vehicles, Flamethrowers and DCs against an AFV, Open-Topped AFVs, Interdiction by
 * vehicles and the hex Control of an AFV. The SK4 "PAATC and Close Combat" and "PF and Same Hex Fire"
 * examples are replayed where the fixtures allow.
 */

const extra = [...sk2CoreModules, ...sk3CoreModules];
const t34 = (hex: string, tags: Record<string, string | number | boolean> = {}): PieceSpec => ({ id: 't34', def: 'ru.T34M43', side: 'ru', hex, tags: { vca: 0, ca: 0, ...tags } });
const pziv = (hex: string, tags: Record<string, string | number | boolean> = {}): PieceSpec => ({ id: 'pziv', def: 'ge.pzivf2', side: 'ge', hex, tags: { vca: 3, ca: 3, ...tags } });
const sq = (id: string, hex: string, side = 'ru', tags: Record<string, string | number | boolean> = {}): PieceSpec => ({ id, def: side === 'ru' ? 'ru.447' : 'ge.467', side, hex, tags });
const ev = (r: { events: { type: string; payload: unknown }[] }, type: string) => r.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);
const decisionOf = (engine: Engine, s: GameState) => engine.currentDecision(s)!;
const validate = (engine: Engine, s: GameState, a: Record<string, unknown>) => engine.validate(s, { ...a, side: decisionOf(engine, s).owner, decisionId: decisionOf(engine, s).id } as never);
/** Play actions, passing every Defensive First Fire chance offered on the way. */
const passDff = (engine: Engine, s: GameState) => {
  while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
  return s;
};
/** Answer the CCPh's hex choice so the declarations begin. */
const chooseHex = (engine: Engine, s: GameState, hex: string) => {
  if (engine.currentDecision(s)?.kind === 'ccHex') s = act(engine, s, { type: 'cc.chooseHex', hex }).state;
  while (engine.currentDecision(s)?.kind === 'ccArrange') s = act(engine, s, { type: 'cc.arranged' }).state;
  return s;
};
const play = (engine: Engine, state: GameState, ...actions: (Omit<Action, 'decisionId' | 'side'> & { side?: string })[]) => {
  let s = state;
  for (const a of actions) s = passDff(engine, act(engine, s, a).state);
  return s;
};

describe('Pre-AFV Advance/Attack Task Check (SK4 3.7)', () => {
  it('MMC roll ≤ morale (leader DRM) to advance into an enemy AFV hex; a failure pins; the leader needs none', () => {
    // The SK4 example in miniature: a -1 leader with two squads; DR 8 passes at 7 with him, DR 10 fails and pins.
    const { engine, state } = makeEngine({
      pieces: [sq('a', 'yM6'), sq('b', 'yM6'), { id: 'l', def: 'ru.L91', side: 'ru', hex: 'yM6' }, pziv('yM5')],
      scenario: RU_VS_GE,
      extra,
      startPhase: 'APh',
      dice: [4, 4, 5, 5],
    });
    const r = act(engine, state, { type: 'advance', units: ['a', 'b', 'l'], to: 'yM5' });
    const checks = ev(r, 'sk3.paatc');
    expect(checks.map((c) => [c['unit'], c['drm'], c['passed']])).toEqual([
      ['a', -1, true],
      ['b', -1, false],
    ]);
    expect(r.state.pieces['a']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(r.state.pieces['l']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(r.state.pieces['b']!.loc).toEqual({ kind: 'hex', hex: 'yM6' });
    expect(r.state.pieces['b']!.tags['pinned']).toBe(true);
    expect(r.state.hexMarkers['yM5']?.['cc']).toBe(true);
  });
});

describe('Close Combat with a vehicle (SK4 3.8)', () => {
  const setup = (dice: number[], vehicleTags: Record<string, string | number | boolean> = {}) => {
    const g = makeEngine({
      pieces: [sq('a', 'yM5', 'ru', { advancedInto: 'yM5' }), sq('b', 'yM5', 'ru', { advancedInto: 'yM5' }), { id: 'l', def: 'ru.L91', side: 'ru', hex: 'yM5', tags: { stackedOn: 'a', advancedInto: 'yM5' } }, pziv('yM5', vehicleTags)],
      scenario: RU_VS_GE,
      extra,
      startPhase: 'CCPh',
      dice,
    });
    return { engine: g.engine, state: chooseHex(g.engine, g.state, 'yM5') };
  };

  it('attacks are sequential, the non-vehicular player first; a leader with a squad has CCV 6; DR = CCV Immobilizes (SK4 example)', () => {
    // The Panther of the example: CE and in Motion → -1 leader, -1 CE, +2 Motion = 0; the Russian rolls a 6.
    const { engine, state } = setup([3, 3], { ce: true, motion: true });
    expect(decisionOf(engine, state)).toMatchObject({ kind: 'ccDeclare', owner: 'ru', data: { sequential: true } });
    const opts = engine.legalActions(state, 'ru').map((a) => a['attacks'] as { attackers: string[]; targets: string[] }[]);
    // A pass, the two squads together at nothing (no enemy Infantry), each unit alone or with the leader at the panzer.
    expect(opts).toContainEqual([{ attackers: ['a', 'l'], targets: ['pziv'] }]);
    expect(opts).toContainEqual([{ attackers: ['b'], targets: ['pziv'] }]);
    expect(opts).not.toContainEqual([{ attackers: ['a', 'b'], targets: ['pziv'] }]);
    expect(validate(engine, state, { type: 'cc.declare', attacks: [{ attackers: ['a', 'b'], targets: ['pziv'] }] })).toMatch(/MMC with a SMC/);
    // What the panel shows before the roll is what the roll then uses: CCV 6 (no odds column), DRM 0, eliminated under 6.
    const pv = ccAttackPreview(engine.env(state), 'yM5', 'ru', { attackers: ['a', 'l'], targets: ['pziv'] });
    expect(pv).toMatchObject({ ccv: { value: 6 }, odds: null, drm: 0, kill: 5, illegal: null });
    expect(ccAttackPreview(engine.env(state), 'yM5', 'ru', { attackers: ['b'], targets: ['pziv'] }).ccv?.value).toBe(5);
    const r = act(engine, state, { type: 'cc.declare', attacks: [{ attackers: ['a', 'l'], targets: ['pziv'] }] });
    const cc = ev(r, 'sk3.cc.vsVehicle')[0]!;
    expect(cc).toMatchObject({ ccv: 6, drm: 0, result: 'immobilized' });
    // The panzer's attack on the Infantry is odds of its FP against their CCV, as before.
    expect(ccAttackPreview(engine.env(r.state), 'yM5', 'ge', { attackers: ['pziv'], targets: ['a', 'b', 'l'] }).ccv).toBeUndefined();
    expect(cc['drmExplain']).toEqual(expect.arrayContaining([expect.objectContaining({ label: '-1 vs Crew Exposed AFV' }), expect.objectContaining({ label: '+2 vs Motion/Non-Stopped vehicle' })]));
    expect(r.state.pieces['pziv']!.tags[T3.immob]).toBe(true);
    // The German's turn: the panzer attacks with its 5 FP CMG against the Russians' CCV.
    expect(decisionOf(engine, r.state)).toMatchObject({ kind: 'ccDeclare', owner: 'ge' });
    const geOpts = engine.legalActions(r.state, 'ge').map((a) => a['attacks'] as { attackers: string[]; targets: string[] }[]);
    expect(geOpts).toContainEqual([{ attackers: ['pziv'], targets: ['a', 'b', 'l'] }]);
  });

  it('a vehicle attacks Infantry with its MG FP at odds against their CCV; the sides alternate until everyone has attacked', () => {
    // Russian squad b alone first (CCV 5, no DRM): DR 9 → nothing. Panzer: CMG 5 vs b's CCV 5 → 1:1 (kill 5): DR 5 → casualty reduction.
    const { engine, state } = setup([4, 5, 2, 3, 6, 6]);
    let s = act(engine, state, { type: 'cc.declare', attacks: [{ attackers: ['b'], targets: ['pziv'] }] }).state;
    expect(decisionOf(engine, s).owner).toBe('ge');
    const r = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['pziv'], targets: ['b'] }] });
    expect(ev(r, 'sk1.cc.attack')[0]).toMatchObject({ side: 'ge', odds: '1:1', result: 'casualty reduction' });
    s = r.state;
    // Back to the Russians: a and the leader still may attack; the panzer has.
    expect(decisionOf(engine, s).owner).toBe('ru');
    expect(engine.legalActions(s, 'ru').map((a) => a['attacks'] as unknown[]).some((at) => JSON.stringify(at).includes('"b"'))).toBe(false);
    s = act(engine, s, { type: 'cc.declare', attacks: [] }).state;
    // Everyone has attacked or passed: the CC is over; the panzer (not in Motion) holds the Russians in Melee.
    expect(s.hexMarkers['yM5']?.['melee']).toBe(true);
    expect(s.phase).not.toBe('CCPh');
  });

  it('a vehicle attacks with its CMG and RMG combined; only a CMG marked "VCA only" on the counter stays out (SK4 3.8; ASLRB A11.62, D1.82)', () => {
    // A German 4-6-7 advanced into the KV-2's hex. The non-vehicular side goes first and passes; the KV-2 attacks with
    // CMG 4 + RMG 2 = 6 against the squad's CCV 5: 1:1 (its BMG may not attack in CC).
    const kv = makeEngine({
      pieces: [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'yM5', tags: { advancedInto: 'yM5' } }, { id: 'kv', def: 'ru.KV2', side: 'ru', hex: 'yM5', tags: { vca: 0, ca: 0 } }],
      scenario: { ...RU_VS_GE, firstSide: 'ge' },
      extra,
      startPhase: 'CCPh',
      dice: [5, 5],
    });
    let s = chooseHex(kv.engine, kv.state, 'yM5');
    expect(decisionOf(kv.engine, s).owner).toBe('ge');
    s = act(kv.engine, s, { type: 'cc.declare', attacks: [] }).state;
    const r = act(kv.engine, s, { type: 'cc.declare', attacks: [{ attackers: ['kv'], targets: ['g'] }] });
    expect(ev(r, 'sk1.cc.attack')[0]).toMatchObject({ side: 'ru', odds: '1:1', fp: { attack: [['kv', 6]], defense: [['g', 5]] } });
    // The StuG IIIG (L)'s CMG fires through its VCA only: Buttoned Up it has no CC attack at all; Crew Exposed, its AAMG.
    const stug = (ce: boolean) =>
      makeEngine({ pieces: [{ id: 'st', def: 'ge.stgiiigl', side: 'ge', hex: 'yM5', tags: { vca: 0, ca: 0, ...(ce ? { ce: true } : {}) } }], scenario: RU_VS_GE, extra, startPhase: 'CCPh' });
    for (const ce of [false, true]) {
      const g = stug(ce);
      expect(g.engine.query(g.state, 'cc.attackFp', { unit: 'st' }, 0).value).toBe(ce ? 1 : 0);
    }
  });

  it('an original 2 that could not otherwise succeed rolls a third die; an original 12 is a Casualty Reduction for the attacker', () => {
    // Panzer in Motion (+2): a lone leader (CCV 2) needs < 0: impossible; original 2 → third die 1 → eliminated.
    const two = setup([1, 1, 1], { motion: true });
    let r = act(two.engine, two.state, { type: 'cc.declare', attacks: [{ attackers: ['l'], targets: ['pziv'] }] });
    expect(ev(r, 'sk3.cc.vsVehicle')[0]).toMatchObject({ third: 1, result: 'eliminated' });
    expect(r.state.pieces['pziv']!.tags[T3.wreck]).toBe(true);
    const twelve = setup([6, 6]);
    r = act(twelve.engine, twelve.state, { type: 'cc.declare', attacks: [{ attackers: ['b'], targets: ['pziv'] }] });
    expect(ev(r, 'sk3.cc.vsVehicle')[0]!['result']).toBe('casualtyReduction');
    expect(ev(r, 'sk1.casualty')[0]).toMatchObject({ unit: 'b', kind: 'reduced' });
  });

  it('a Motion vehicle holds nobody in Melee; an immobile one adds -1 and a vehicle without an MG -1', () => {
    const { engine, state } = setup([6, 6, 6, 6], { motion: true });
    let s = act(engine, state, { type: 'cc.declare', attacks: [] }).state;
    if (decisionOf(engine, s)?.kind === 'ccDeclare') s = act(engine, s, { type: 'cc.declare', attacks: [] }).state;
    expect(s.hexMarkers['yM5']?.['melee']).toBeUndefined();
    const env = engine.env(setup([], { immob: true }).state);
    const drm = env.explain('cc.drm', { hex: 'yM5', attackers: ['b'], targets: ['pziv'], side: 'ru' }, 0);
    expect(drm.value).toBe(-1);
    expect(drm.trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label)).toEqual(expect.arrayContaining(['-1 vs immobile AFV']));
  });

  it('the -1 for a vehicle without manned MG armament: a Stunned or Shocked crew mans none, a BU AAMG is unmanned (ASLRB A11.51)', () => {
    const labels = (state: GameState, target: string) =>
      engine0(state)
        .explain('cc.drm', { hex: 'yM5', attackers: ['b'], targets: [target], side: 'ru' }, 0)
        .trace.filter((t) => !t.suppressedBy && t.label)
        .map((t) => t.label);
    const engine0 = (state: GameState) => setup([]).engine.env(state);
    const noMg = '-1 vs vehicle without a usable MG';
    expect(labels(setup([]).state, 'pziv')).not.toContain(noMg);
    expect(labels(setup([], { stun: 'fresh' }).state, 'pziv')).toContain(noMg);
    expect(labels(setup([], { shock: 1 }).state, 'pziv')).toContain(noMg);
    const stug = (tags: Record<string, string | number | boolean>) => {
      const g = makeEngine({
        pieces: [sq('a', 'yM5', 'ru', { advancedInto: 'yM5' }), sq('b', 'yM5', 'ru', { advancedInto: 'yM5' }), { id: 'stug', def: 'ge.aaonly', side: 'ge', hex: 'yM5', tags: { vca: 3, ...tags } }],
        // A StuG IIIG: its only MG is an AAMG.
        counters: {
          'ge.aaonly': { ...(COUNTERS['ge.stgiiigl'] as VehicleDef), id: 'ge.aaonly', mg: { aamg: 2 } },
          'ge.aaonly.aamg': { ...COUNTERS['ge.stgiiigl.aamg']!, id: 'ge.aaonly.aamg' },
        },
        scenario: RU_VS_GE,
        extra,
        startPhase: 'CCPh',
      });
      return g.engine.env(chooseHex(g.engine, g.state, 'yM5')).explain('cc.drm', { hex: 'yM5', attackers: ['b'], targets: ['stug'], side: 'ru' }, 0).trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label);
    };
    expect(stug({})).toContain(noMg);
    expect(stug({ ce: true })).not.toContain(noMg);
  });
});

describe('CC Reaction Fire and same-hex fire (SK4 3.3.4, 3.2.2.1)', () => {
  const setup = (dice: number[], squadTags: Record<string, string | number | boolean> = {}) =>
    makeEngine({ pieces: [t34('yM8'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7', tags: squadTags }], scenario: RU_VS_GE, extra, startPhase: 'MPh', dice });

  it('Infantry in the hex of a moving vehicle may Reaction Fire after a PAATC: CCV 5, +2 Non-Stopped', () => {
    // Start (1 MP), step into M7 (1 MP): the squad is offered a shot; PAATC 3+3 passes; CC 1+1 +2 = 4 < 5 → wreck.
    const { engine, state } = setup([3, 3, 1, 1]);
    let s = act(engine, state, { type: 'vmove.start', vehicle: 't34' }).state;
    s = passDff(engine, s);
    s = act(engine, s, { type: 'move.step', to: 'yM7' }).state;
    expect(decisionOf(engine, s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(engine.legalActions(s, 'ge')).toContainEqual(expect.objectContaining({ type: 'reactionFire', unit: 'sq' }));
    const r = act(engine, s, { type: 'reactionFire', unit: 'sq' });
    expect(ev(r, 'sk3.paatc')[0]).toMatchObject({ unit: 'sq', vehicle: 't34', reason: 'reactionFire', passed: true });
    const cc = ev(r, 'sk3.cc.vsVehicle')[0]!;
    expect(cc).toMatchObject({ reaction: true, ccv: 5, drm: 2, result: 'eliminated' });
    expect(cc['third']).toBeUndefined();
    expect(r.state.pieces['t34']!.tags[T3.wreck]).toBe(true);
    expect(r.state.pieces['sq']!.tags['fire']).toBe('first');
  });

  it('a failed PAATC pins the unit and forbids Reaction Fire; a unit that already fired attacks at CCV -1', () => {
    const fail = setup([5, 5]);
    let s = act(fail.engine, fail.state, { type: 'vmove.start', vehicle: 't34' }).state;
    s = passDff(fail.engine, s);
    s = act(fail.engine, s, { type: 'move.step', to: 'yM7' }).state;
    const r = act(fail.engine, s, { type: 'reactionFire', unit: 'sq' });
    expect(ev(r, 'sk3.paatc')[0]!['passed']).toBe(false);
    expect(r.state.pieces['sq']!.tags['pinned']).toBe(true);
    expect(ev(r, 'sk3.cc.vsVehicle')).toHaveLength(0);
    // Already marked First Fire: Subsequent First Fire at CCV 4, marked Final afterwards.
    const fired = setup([3, 3, 4, 4], { fire: 'first' });
    s = act(fired.engine, fired.state, { type: 'vmove.start', vehicle: 't34' }).state;
    s = passDff(fired.engine, s);
    s = act(fired.engine, s, { type: 'move.step', to: 'yM7' }).state;
    const r2 = act(fired.engine, s, { type: 'reactionFire', unit: 'sq' });
    expect(ev(r2, 'sk3.cc.vsVehicle')[0]).toMatchObject({ ccv: 4, result: 'none' });
    expect(r2.state.pieces['sq']!.tags['fire']).toBe('final');
  });

  describe('a SMC combining with the MMC (SK4 3.3.4 "use the normal CC vs AFV rule", 3.8; ASLRB D7.21, A11.5, A11.51)', () => {
    // A German 4-6-7 and a 9-1 in yM7; the T-34 starts in yM8 (1 MP) and enters yM7 (1 MP).
    const pair = (dice: number[], tags: Record<string, string | number | boolean> = {}) =>
      makeEngine({
        pieces: [t34('yM8'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7', tags }, { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'yM7', tags }],
        scenario: RU_VS_GE,
        extra,
        startPhase: 'MPh',
        dice,
      });
    const enter = (engine: Engine, state: GameState) => {
      let s = act(engine, state, { type: 'vmove.start', vehicle: 't34' }).state;
      s = passDff(engine, s);
      return act(engine, s, { type: 'move.step', to: 'yM7' }).state;
    };

    it('the 9-1 joins the squad\'s attack: CCV 6, -1 leadership; a 5 with +2 Non-Stopped Immobilizes; both are marked First Fire', () => {
      // PAATC 3+3 -1 = 5 passes; CC 2+3 = 5, +2 -1 = 6 = CCV 6: Immobilized (alone the squad would need < 5 - 2).
      const { engine, state } = pair([3, 3, 2, 3]);
      const s = enter(engine, state);
      const offered = engine.legalActions(s, 'ge').filter((a) => a.type === 'reactionFire');
      expect(offered).toContainEqual(expect.objectContaining({ unit: 'sq', with: 'ldr' }));
      expect(offered).toContainEqual(expect.objectContaining({ unit: 'sq' }));
      expect(offered).toContainEqual(expect.objectContaining({ unit: 'ldr' }));
      const r = act(engine, s, { type: 'reactionFire', unit: 'sq', with: 'ldr' });
      expect(ev(r, 'sk3.paatc')).toHaveLength(1);
      expect(ev(r, 'sk3.cc.vsVehicle')[0]).toMatchObject({ attackers: ['sq', 'ldr'], ccv: 6, drm: 1, result: 'immobilized', reaction: true });
      expect(r.state.pieces['sq']!.tags['fire']).toBe('first');
      expect(r.state.pieces['ldr']!.tags['fire']).toBe('first');
    });

    it('only an MMC with a SMC combine, the MMC named first; a failed PAATC stops the combined attack', () => {
      const { engine, state } = makeEngine({
        pieces: [t34('yM8'), sq('sq', 'yM7', 'ge'), sq('sq2', 'yM7', 'ge'), { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'yM7' }],
        scenario: RU_VS_GE,
        extra,
        startPhase: 'MPh',
        dice: [5, 5],
      });
      const s = enter(engine, state);
      expect(validate(engine, s, { type: 'reactionFire', unit: 'sq', with: 'sq2' })).toMatch(/MMC with a SMC/);
      expect(validate(engine, s, { type: 'reactionFire', unit: 'ldr', with: 'sq' })).toMatch(/MMC with a SMC/);
      expect(validate(engine, s, { type: 'reactionFire', unit: 'sq', with: 'ldr' })).toBeNull();
      // PAATC 5+5 -1 = 9 > 7: the squad is pinned, no attack is made and the leader stays unmarked for an attack of his own.
      const r = act(engine, s, { type: 'reactionFire', unit: 'sq', with: 'ldr' });
      expect(r.state.pieces['sq']!.tags['pinned']).toBe(true);
      expect(ev(r, 'sk3.cc.vsVehicle')).toHaveLength(0);
      expect(r.state.pieces['ldr']!.tags['fire']).toBeUndefined();
    });

    it('as FPF both take the NMC on the original DR, the leader first; his DRM applies to the squad\'s only (ASLRB A8.31 EX)', () => {
      // Both marked Final Fire: CCV 6 -1 (already fired); PAATC 3+3; CC 4+4 = 8 (+1) none. NMC 8: the 9-1 passes (8 ≤ 9),
      // the 4-6-7 8 -1 = 7 = morale 7: pinned (without the leader's DRM it would break).
      const { engine, state } = pair([3, 3, 4, 4], { fire: 'final' });
      const r = act(engine, enter(engine, state), { type: 'reactionFire', unit: 'sq', with: 'ldr' });
      expect(ev(r, 'sk3.cc.vsVehicle')[0]).toMatchObject({ ccv: 5, result: 'none' });
      const checks = ev(r, 'sk1.check').filter((c) => c['reason'] === 'FPF');
      expect(checks.map((c) => [c['unit'], c['dr'], c['drm'], c['outcome']])).toEqual([
        ['ldr', 8, 0, 'passed'],
        ['sq', 8, -1, 'pinned'],
      ]);
    });

    it('across the turn: the fire markers come off, and in the next Player Turn the squad and the leader fire at the T-34', () => {
      // CC 4+4 +1 = 9: no effect, so the T-34 (in Motion, holding nobody in Melee) is still there to be shot at.
      const { engine, state } = pair([3, 3, 4, 4, ...Array(200).fill(3)]);
      let s = act(engine, enter(engine, state), { type: 'reactionFire', unit: 'sq', with: 'ldr' }).state;
      for (let i = 0; i < 200 && !(s.attacker === 'ge' && s.phase === 'PFPh'); i++) {
        const d = engine.currentDecision(s)!;
        const options = engine.legalActions(s, d.owner);
        s = engine.submit(s, options.find((x) => x.type === 'endPhase') ?? options.find((x) => x.type === 'defPass') ?? options.find((x) => x.type === 'vmove.end') ?? options.find((x) => x.type === 'move.end') ?? options[0]!).state;
      }
      expect([s.attacker, s.phase]).toEqual(['ge', 'PFPh']);
      for (const id of ['sq', 'ldr']) expect(s.pieces[id]!.tags['fire']).toBeUndefined();
      expect(s.pieces['t34']!.tags[T3.wreck]).toBeUndefined();
      expect(s.pieces['t34']!.loc).toMatchObject({ kind: 'hex', hex: 'yM7' });
      for (const id of ['sq', 'ldr']) expect(s.pieces[id]!.tags['pinned']).toBeUndefined();
      expect(engine.env(s).query('fire.illegal', { decl: { units: ['sq'], sw: [], target: 'yM7', directors: ['ldr'] }, mode: 'prep', side: 'ge' }, null)).toBeNull();
    });
  });

  it('fire into the firer\'s own hex at an enemy vehicle is tripled (TPBF); with an enemy unit in its hex a unit fires at that hex only', () => {
    // The T-34 sits CE in the German squad's hex in the German PFPh: 4 FP x3 = 12 column, +2 CE on the crew.
    const { engine, state } = makeEngine({ pieces: [t34('yM7', { ce: true }), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7' }, sq('ru', 'yM5')], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'PFPh', dice: [3, 3] });
    expect(validate(engine, state, { type: 'fire', decl: { units: ['sq'], sw: [], target: 'yM5' } })).toMatch(/only fire at that hex/);
    const r = act(engine, state, { type: 'fire', decl: { units: ['sq'], sw: [], target: 'yM7' } });
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 12 });
    expect(ev(r, 'sk1.fire.result').find((x) => x['unit'] === 't34')!['drm']).toBe(2);
  });
});

describe('Melee, Interdiction and Control with vehicles', () => {
  it('a vehicle in a Melee hex may still move away, but fires only into its hex while it stays', () => {
    const { engine, state } = makeEngine({ pieces: [t34('yM7'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7' }, sq('ru', 'yM7'), { id: 'ge2', def: 'ge.467', side: 'ge', hex: 'yM5' }], scenario: RU_VS_GE, extra, startPhase: 'PFPh', dice: [3, 3] });
    const s0 = { ...state, hexMarkers: { ...state.hexMarkers, yM7: { melee: true } } };
    expect(validate(engine, s0, { type: 'fire.ordnance', shot: { weapon: 't34', target: 'yM5', targetType: 'ITT' } })).toMatch(/only fire at that hex/);
    expect(validate(engine, s0, { type: 'fire', decl: { units: [], sw: ['t34.cmg'], target: 'yM5' } })).toMatch(/Melee hex|only fire at that hex/);
    expect(validate(engine, s0, { type: 'fire', decl: { units: [], sw: ['t34.cmg'], target: 'yM7' } })).toBeNull();
    const mph = makeEngine({ pieces: [t34('yM7'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7' }, sq('ru', 'yM7')], scenario: RU_VS_GE, extra, startPhase: 'MPh', dice: [3, 3] });
    const s1 = { ...mph.state, hexMarkers: { ...mph.state.hexMarkers, yM7: { melee: true } } };
    expect(validate(mph.engine, s1, { type: 'vmove.start', vehicle: 't34' })).toBeNull();
  });

  it('a Stopped vehicle holds Infantry in Melee only until it starts: then they may Reaction Fire, and fire at it once it has gone', () => {
    // Tester report: the T-34 and a German squad with a BAZ were left in Melee by an unresolved CC; the T-34
    // starts in its MPh and drives off. ASLRB A11.7 example: after its Start MP the squad is no longer held.
    const { engine, state } = makeEngine({
      pieces: [t34('yM7'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7' }, { id: 'baz', def: 'ge.BAZ43', side: 'ge', heldBy: 'sq' }],
      scenario: RU_VS_GE,
      extra,
      startPhase: 'MPh',
      dice: [6, 6],
    });
    const s0 = { ...state, hexMarkers: { ...state.hexMarkers, yM7: { melee: true } } };
    expect(engine.env(s0).query('cc.meleeHolds', { hex: 'yM7' }, false)).toBe(true);
    let s = act(engine, s0, { type: 'vmove.start', vehicle: 't34' }).state;
    expect(s.hexMarkers['yM7']?.['melee']).toBeUndefined();
    // Still in the hex after the Start MP: CC Reaction Fire (SK4 3.3.4).
    expect(decisionOf(engine, s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(engine.legalActions(s, 'ge')).toContainEqual(expect.objectContaining({ type: 'reactionFire', unit: 'sq' }));
    s = passDff(engine, s);
    s = act(engine, s, { type: 'move.step', to: 'yM6' }).state;
    // Gone to the next hex: the BAZ may fire at it as Defensive First Fire.
    expect(decisionOf(engine, s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(validate(engine, s, { type: 'defFire.ordnance', shot: { weapon: 'baz', target: 'yM6', targetType: 'VTT' } })).toBeNull();
  });

  it('a Melee counter comes off as soon as no enemy remains to hold it, without waiting for the CCPh', () => {
    // The Germans in M7 are gone (as after fire into the Melee): the next piece event clears the counter.
    const { engine, state } = makeEngine({ pieces: [sq('ru', 'yM7'), sq('ru2', 'yM3')], scenario: RU_VS_GE, extra, startPhase: 'MPh' });
    const s0 = { ...state, hexMarkers: { ...state.hexMarkers, yM7: { melee: true } } };
    const s = act(engine, s0, { type: 'move.start', units: ['ru2'] }).state;
    expect(s.hexMarkers['yM7']?.['melee']).toBeUndefined();
  });

  it('a vehicle with a usable MG in range interdicts a router; a Motion vehicle does not', () => {
    const still = makeEngine({ pieces: [t34('yM8'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM5', tags: { broken: true } }], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'RtPh' });
    expect(interdicted(still.engine.env(still.state), 'ge', 'yM6', 'yM5').map((p) => p.id)).toEqual(['t34']);
    const motion = makeEngine({ pieces: [t34('yM8', { motion: true }), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM5', tags: { broken: true } }], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'RtPh' });
    expect(interdicted(motion.engine.env(motion.state), 'ge', 'yM6', 'yM5')).toHaveLength(0);
  });

  it('a wreck or a friendly AFV in an Open Ground hex shields a router there from Interdiction; an enemy AFV does not (SK4 7.4)', () => {
    // German broken squad in yM5, Russian squad in yM2: yM5 and yM6 are Open Ground in its Normal Range and LOS, yM7 is
    // woods out of it. The +1 TEM of a wreck or friendly AFV negates FFMO (SK4 7.4), so no Interdictor could apply it.
    const build = (inM6: PieceSpec[]) =>
      makeEngine({
        pieces: [sq('ru', 'yM2'), sq('ge', 'yM5', 'ge', { broken: true }), ...inM6],
        terrain: { yM7: { terrain: 'woods' } },
        scenario: { ...RU_VS_GE, firstSide: 'ge' },
        extra,
        startPhase: 'RtPh',
        dice: [6, 6],
      });
    const open = build([]);
    expect(interdicted(open.engine.env(open.state), 'ge', 'yM6', 'yM5').map((p) => p.id)).toEqual(['ru']);
    for (const [label, piece] of [
      ['wreck', t34('yM6', { wreck: true })],
      ['friendly AFV', pziv('yM6')],
    ] as const) {
      const { engine, state } = build([piece]);
      expect(interdicted(engine.env(state), 'ge', 'yM6', 'yM5'), label).toHaveLength(0);
      // The rout through it takes no NMC (the dice would fail it) and the log says why.
      const step = engine.legalActions(state, 'ge').find((a) => a.type === 'rout.step' && a['unit'] === 'ge' && a['to'] === 'yM6' && !a['lowCrawl'])!;
      const r = act(engine, state, step);
      expect(ev(r, 'sk1.rout.state').find((p) => p['step'])?.['step'], label).toMatchObject({ to: 'yM6', interdiction: 'notOpen' });
      expect(ev(r, 'dice.rolled'), label).toHaveLength(0);
      expect(r.state.pieces['ge']!.tags['pinned'], label).toBeUndefined();
      const done = act(engine, r.state, engine.legalActions(r.state, 'ge').find((a) => a.type === 'rout.step' && a['to'] === 'yM7' && !a['lowCrawl'])!).state;
      expect(done.pieces['ge']!.loc).toEqual({ kind: 'hex', hex: 'yM7' });
    }
    // A broken unit already beside the wreck is not in Open Ground, so it need not rout for the Russian's LOS.
    const sheltered = makeEngine({ pieces: [sq('ru', 'yM2'), sq('ge', 'yM5', 'ge', { broken: true }), t34('yM5', { wreck: true })], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'RtPh' });
    expect(interdicted(sheltered.engine.env(sheltered.state), 'ge', 'yM5')).toHaveLength(0);
    // An enemy AFV is no cover (SK4 7.4 "wreck/friendly AFV").
    const enemy = build([t34('yM6')]);
    expect(interdicted(enemy.engine.env(enemy.state), 'ge', 'yM6', 'yM5').map((p) => p.id)).toContain('ru');
  });

  it('an AFV Controls the hex it sits in while no Good Order enemy unit is there, and Control reverts when it leaves', () => {
    const { engine, state } = makeEngine({ pieces: [t34('yM8')], scenario: RU_VS_GE, extra, startPhase: 'MPh', dice: [3, 3, 3, 3] });
    const s = play(engine, state, { type: 'vmove.start', vehicle: 't34' }, { type: 'move.step', to: 'yM7' });
    expect(controlState(engine.env(s)).hexes['yM7']).toBe('ru');
    const s2 = play(engine, s, { type: 'move.step', to: 'yM6' });
    const ctl = controlState(engine.env(s2));
    expect(ctl.hexes['yM6']).toBe('ru');
    expect(ctl.hexes['yM7']).toBeUndefined();
  });
});

describe('Flamethrowers, DCs and Open-Topped AFVs (SK4 4.2, 4.3, 7.13)', () => {
  it('a FT predesignating an AFV rolls on the HE & Flame table: TK 8 (+1 CE), below it the AFV burns; AF ignored', () => {
    const { engine, state } = makeEngine({ pieces: [t34('yM6', { ce: true }), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM7' }, { id: 'ft', def: 'ge.FT', side: 'ge', heldBy: 'sq' }], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'PFPh', dice: [4, 3] });
    // DR 7: below the non-elite 4-6-7's FT X# of 8 (SK1 4.2), so the FT stays to be marked.
    const r = act(engine, state, { type: 'fire', decl: { units: [], sw: ['ft'], target: 'yM6', vsVehicle: 't34' } });
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ weapon: 'ft', ammo: 'FT', finalTk: 9, result: 'kill' });
    expect(r.state.pieces['t34']!.tags[T3.wreck]).toBe(true);
    expect(r.state.pieces['ft']!.tags['fire']).toBe('prep');
    expect(validate(engine, state, { type: 'fire', decl: { units: ['sq'], sw: [], target: 'yM6', vsVehicle: 't34' } })).toMatch(/Flamethrower/);
  });

  it('a DC placed against an AFV needs a PAATC, then rolls its placement: ≤ 8 attacks the armor through the hexside it was placed from', () => {
    // German squad in M6 with a DC moves nothing: it places the DC on the T-34 in M5 (adjacent) during its MPh.
    const { engine, state } = makeEngine({ pieces: [t34('yM5', { vca: 0, ca: 0 }), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' }, { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'sq' }], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'MPh', dice: [3, 3, 2, 2, 5, 1] });
    let s = act(engine, state, { type: 'move.start', units: ['sq'], doubleTime: false, assault: false }).state;
    s = passDff(engine, s);
    const r = act(engine, s, { type: 'move.placeDc', dc: 'dc', target: 'yM5', vehicle: 't34' });
    expect(ev(r, 'sk3.paatc')[0]).toMatchObject({ unit: 'sq', reason: 'dc', passed: true });
    s = passDff(engine, r.state);
    expect(s.pieces['dc']!.tags).toMatchObject({ dcPlaced: true, dcVehicle: 't34', dcFrom: 'yM6' });
    // On to the AFPh: placement DR 2+2 = 4 (+1 CE? no, BU) → armor; hull (colored ≥ white), from the south of a north-facing T-34: rear, AF 6 → TK 17 − 6 = 11; TK DR 6 → kill.
    s = play(engine, s, { type: 'move.end' }, { type: 'endPhase' });
    expect(s.phase).toBe('DFPh');
    // Placed DCs detonate as the AFPh begins.
    const r2 = act(engine, s, { type: 'endPhase' });
    expect(ev(r2, 'sk3.dcPlacement')[0]).toMatchObject({ dc: 'dc', vehicle: 't34', result: 'armor' });
    expect(ev(r2, 'sk3.toKill')[0]).toMatchObject({ ammo: 'DC', facing: 'rear', location: 'hull', finalTk: 11, result: 'kill' });
    expect(r2.state.pieces['t34']!.tags[T3.wreck]).toBe(true);
    expect(r2.state.pieces['dc']!.loc.kind).toBe('eliminated');
  });

  it('a placer that fails its PAATC is pinned and moves no farther that Player Turn; the rest of its stack goes on (ASLRB A7.8)', () => {
    // A pinned unit "may not move/advance farther during that Player Turn" (A7.8), and a failed PAATC pins (SK4 3.7, 4.3).
    const { engine, state } = makeEngine({
      pieces: [t34('yM5'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' }, { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'yM6' }, { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'sq' }],
      scenario: { ...RU_VS_GE, firstSide: 'ge' },
      extra,
      startPhase: 'MPh',
      dice: [6, 6, ...Array<number>(40).fill(3)],
    });
    let s = passDff(engine, act(engine, state, { type: 'move.start', units: ['sq', 'sq2'], doubleTime: false, assault: false }).state);
    const r = act(engine, s, { type: 'move.placeDc', dc: 'dc', target: 'yM5', vehicle: 't34' });
    expect(ev(r, 'sk3.paatc')[0]).toMatchObject({ unit: 'sq', reason: 'dc', passed: false });
    s = passDff(engine, r.state);
    expect(s.pieces['sq']!.tags['pinned']).toBe(true);
    expect(s.pieces['dc']!.loc).toEqual({ kind: 'held', by: 'sq' });
    s = passDff(engine, act(engine, s, { type: 'move.step', to: 'yM7' }).state);
    expect(s.pieces['sq2']!.loc).toEqual({ kind: 'hex', hex: 'yM7' });
    expect(s.pieces['sq']!.loc).toEqual({ kind: 'hex', hex: 'yM6' });
    // Nor may it set out again on its own.
    s = play(engine, s, { type: 'move.end' });
    expect(validate(engine, s, { type: 'move.start', units: ['sq'], doubleTime: false, assault: false })).toMatch(/pinned/);
    // The Pin comes off with the Player Turn, and the squad moves normally in its next MPh.
    for (let i = 0; i < 80 && !(s.turn === 2 && s.attacker === 'ge' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      s = act(engine, s, { type: d.kind === 'firstFire' ? 'defPass' : 'endPhase', side: d.owner }).state;
    }
    expect([s.turn, s.attacker, s.phase]).toEqual([2, 'ge', 'MPh']);
    expect(s.pieces['sq']!.tags['pinned']).toBeUndefined();
    s = passDff(engine, act(engine, s, { type: 'move.start', units: ['sq'], doubleTime: false, assault: false }).state);
    s = passDff(engine, act(engine, s, { type: 'move.step', to: 'yM7' }).state);
    expect(s.pieces['sq']!.loc).toEqual({ kind: 'hex', hex: 'yM7' });
  });

  it('a lone placer that fails its PAATC ends its move where it is', () => {
    const { engine, state } = makeEngine({ pieces: [t34('yM5'), { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' }, { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'sq' }], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'MPh', dice: [6, 6, 3, 3, 3, 3] });
    let s = passDff(engine, act(engine, state, { type: 'move.start', units: ['sq'], doubleTime: false, assault: false }).state);
    s = passDff(engine, act(engine, s, { type: 'move.placeDc', dc: 'dc', target: 'yM5', vehicle: 't34' }).state);
    expect(s.pieces['sq']!.tags).toMatchObject({ pinned: true, moved: true });
    expect(validate(engine, s, { type: 'move.step', to: 'yM7' })).not.toBeNull();
    expect(validate(engine, s, { type: 'move.start', units: ['sq'], doubleTime: false, assault: false })).toMatch(/pinned/);
  });

  it('an Open-Topped AFV takes -1 on the Area Target Type and -2 in CC, and fires only its bow MG when Buttoned Up', () => {
    const { engine, state } = makeEngine({ pieces: [{ id: 'ot', def: 'ge.otv', side: 'ge', hex: 'yM5', tags: { vca: 3, ca: 3 } }, sq('ru', 'yM7')], scenario: RU_VS_GE, extra, startPhase: 'CCPh' });
    const env = engine.env(state);
    expect(env.explain('cc.drm', { hex: 'yM5', attackers: ['ru'], targets: ['ot'], side: 'ru' }, 0).trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label)).toContain('-2 vs Open-Topped AFV');
    const att = { mode: 'prep' as const, side: 'ru', target: 'yM5', parts: [], targets: ['ot'], hindrance: 0, ordnance: { targetType: 'ATT' as const } };
    expect(env.explain('fire.unitDrm', { attack: att as never, unit: 'ot' }, 0).trace.filter((t) => !t.suppressedBy && t.label).map((t) => t.label)).toContain('-1 Open-Topped (Area Target Type)');
    const pf = makeEngine({ pieces: [{ id: 'ot', def: 'ge.otv', side: 'ge', hex: 'yM5', tags: { vca: 3, ca: 3 } }, sq('ru', 'yM7')], scenario: { ...RU_VS_GE, firstSide: 'ge' }, extra, startPhase: 'PFPh' });
    expect(validate(pf.engine, pf.state, { type: 'fire.ordnance', shot: { weapon: 'ot', target: 'yM7', targetType: 'ITT' } })).toMatch(/Buttoned Up/);
    expect(validate(pf.engine, pf.state, { type: 'fire', decl: { units: [], sw: ['ot.cmg'], target: 'yM7' } })).toMatch(/bow MG/);
    expect(validate(pf.engine, pf.state, { type: 'fire', decl: { units: [], sw: ['ot.bmg'], target: 'yM7' } })).toBeNull();
  });

  it('a Buttoned Up Open-Topped crew is vulnerable to TPBF from its own hex, with the CE DRM (SK4 7.13, ASLRB A7.211)', () => {
    // A 4-4-7 in the Buttoned Up OT AFV's hex: 4 FP x3 = 12 column, +2 CE DRM on the crew; DR 4 + 2 = 6 is a 1MC,
    // which the crew (morale 8) then takes: a DR of 10 fails it.
    const { engine, state } = makeEngine({ pieces: [{ id: 'ot', def: 'ge.otv', side: 'ge', hex: 'yM5', tags: { vca: 3, ca: 3 } }, sq('ru', 'yM5')], scenario: RU_VS_GE, extra, startPhase: 'PFPh', dice: [2, 2, 5, 5] });
    expect(state.pieces['ot']!.tags[T3.ce]).not.toBe(true);
    const r = act(engine, state, { type: 'fire', decl: { units: ['ru'], sw: [], target: 'yM5' } });
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 12 });
    const res = ev(r, 'sk1.fire.result').find((x) => x['unit'] === 'ot')!;
    expect(res['drm']).toBe(2);
    expect(ev(r, 'sk3.vehicle.check')[0]).toMatchObject({ vehicle: 'ot', kind: 'MC', passed: false });
    // Fired on from another hex, the Buttoned Up crew is safe as before.
    const far = makeEngine({ pieces: [{ id: 'ot', def: 'ge.otv', side: 'ge', hex: 'yM5', tags: { vca: 3, ca: 3 } }, sq('ru', 'yM6')], scenario: RU_VS_GE, extra, startPhase: 'PFPh', dice: [1, 1] });
    const r2 = act(far.engine, far.state, { type: 'fire', decl: { units: ['ru'], sw: [], target: 'yM5' } });
    expect(ev(r2, 'sk1.fire.result').find((x) => x['unit'] === 'ot')!['result']).toEqual({ kind: 'none' });
  });

  it('a Fire Group partly outside the hex: full ASL attacks the crew with the FP from its own hex alone; the Starter Kit spares it (ASLRB A7.211)', () => {
    // A 4-4-7 in the OT AFV's hex (TPBF 12) and one next door (PBF 8) fire together at 20 FP. In full ASL the crew is
    // attacked on the 12 column (+2 CE): DR 5 + 2 = 7, a 2MC on the test IFT (the whole 20 column would make it a K/1).
    const pieces: PieceSpec[] = [{ id: 'ot', def: 'ge.otv', side: 'ge', hex: 'yM5', tags: { vca: 3, ca: 3 } }, sq('ru', 'yM5'), sq('ru2', 'yM6')];
    const run = (asl: boolean) => {
      const { engine, state } = makeEngine({ pieces, scenario: RU_VS_GE, extra: asl ? [...extra, ...aslCoreModules] : extra, startPhase: 'PFPh', dice: asl ? [2, 3, 5, 5] : [2, 3] });
      return act(engine, state, { type: 'fire', decl: { units: ['ru', 'ru2'], sw: [], target: 'yM5' } });
    };
    const r = run(true);
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 20 });
    const res = ev(r, 'sk1.fire.result').find((x) => x['unit'] === 'ot')!;
        expect(res).toMatchObject({ drm: 2, result: { kind: 'MC', n: 2 } });
    expect((res['explain'] as { label: string }[]).map((n) => n.label)).toContain('only the FP fired from its own hex (12 column)');
    expect(ev(run(false), 'sk1.fire.result').find((x) => x['unit'] === 'ot')!['result']).toEqual({ kind: 'none' });
  });
});
