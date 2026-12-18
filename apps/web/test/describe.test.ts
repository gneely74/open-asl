import { describe, expect, it } from 'vitest';
import type { Action, Ctx, RuleModule } from '@asl/engine';
import { FP, aslCoreModules, concealmentModule, hiddenUnitsModule, japaneseModule, piecesModule, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule, type FireDeclaration, type FireMode, type ResolveFireFn } from '@asl/rules';
import { RU_VS_GE, act, makeEngine } from '../../../packages/rules/test/fixtures';
import { ASL_TESTBED_SCENARIO, DEMO_VEHICLES_SCENARIO, fixtureActions, newGame, PLAYABLE_SCENARIOS } from '@asl/content';
import type { GameState } from '@asl/engine';
import { describeEvents, entryRoll, fpSummary, phaseSections, type LogLine } from '../src/game/describe';

/** Resolves a declared fire attack directly (the fire tests' harness action). */
const testFire: RuleModule = {
  id: 'test.fire',
  install(r) {
    r.action<Action & { decl: FireDeclaration; mode: FireMode }>({
      type: 'test.fire',
      decisionKinds: ['phase'],
      validate: (env, a) => env.query('fire.illegal', { decl: a.decl, mode: a.mode, side: a.side }, null),
      resolve(ctx: Ctx, a) {
        ctx.proc<ResolveFireFn>(FP.resolve)(ctx, a.decl, a.mode);
      },
    });
  },
};

const terrain = { yP5: { terrain: 'building-stone' }, yO5: { terrain: 'orchard' } };

describe('game log', () => {
  it('names the LLTC and spells out the reversed leadership modifier (#352)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'yK5' }] });
    const line = describeEvents(engine.env(state), [{ seq: 1, type: 'sk1.check', payload: {
      unit: 'g', kind: 'PTC', reason: 'LLTC', dr: 4, drm: 2, final: 6, target: 8, outcome: 'passed', explain: [{ id: 'mc.mod', label: '+2 PTC' }],
    } }] as never)[0]!;
    expect(line.text).toMatch(/LLTC .*DR 4 \+2 reversed leadership → 6 vs 8 — passed/);
    expect(line.rows?.[0]?.v).toContain('+2 reversed leadership → 6 vs 8');
  });

  it('an 8-0 made a Commissar at setup reads as an exchange, not a loss (ASLRB A25.22)', () => {
    const counters = { 'ru.L80': { id: 'ru.L80', nationality: 'ru', kind: 'leader', morale: 8, brokenMorale: 8, leadership: 0, selfRally: true }, 'ru.L90c': { id: 'ru.L90c', nationality: 'ru', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, commissar: true } } as never;
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, counters, pieces: [{ id: 'l', def: 'ru.L90c', side: 'ru', hex: 'yK5' }] });
    const lines = describeEvents(engine.env(state), [{ seq: 1, type: 'piece.replaced', payload: { id: 'l', defId: 'ru.L90c', from: 'ru.L80', reason: 'commissar-sub' } }] as never);
    expect(lines.map((l) => l.text)).toEqual([expect.stringMatching(/8-0 leader.* is made a 9-0 Commissar \(A25\.22\)/)]);
  });

  it('a Heat of Battle result barred for the unit is named with its reason; with nothing left the DR has no effect (ASLRB A25.221, A15.3)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [{ id: 'c', def: 'ru.L81', side: 'ru', hex: 'yK5' }] });
    const line = describeEvents(engine.env(state), [{ seq: 1, type: 'asl.hob', payload: { unit: 'c', source: 'IFT NMC', dr: 7, drm: 1, final: 8, explain: [], results: [], barred: [{ result: 'harden', why: 'a Commissar is not subject to Unit Substitution' }] } }] as never)[0]!;
    expect(line.text).toMatch(/= 8: no .*Unit Substitution/);
  });

  it('a phase header names the side the phase belongs to: the DEFENDER in the Defensive Fire Phase (SK1 3.4)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [] });
    const env = engine.env(state);
    const head =(phase: string) => describeEvents(env, [{ seq: 1, type: 'turn.phaseStarted', payload: { phase, turn: 4, attacker: 'ru' } }] as never)[0]!;
    expect(head('DFPh').phase).toMatchObject({ turn: 4, side: 'ge', name: 'Defensive Fire Phase' });
    expect(head('DFPh').text).toBe('Turn 4 — German Defensive Fire Phase');
    for (const phase of ['RPh', 'PFPh', 'MPh', 'AFPh', 'RtPh', 'APh', 'CCPh']) expect(head(phase).phase!.side, phase).toBe('ru');
  });

  it('a Banzai Impulse gets a line where it begins as well as where it ends, so the steps read as Impulses (SK4 8.1.8.6)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [] });
    const env = engine.env(state);
    const lines = describeEvents(env, [
      { seq: 1, type: 'sk4.banzai.impulse', payload: { impulse: 2, mf: 0, units: ['a', 'b'] } },
      { seq: 2, type: 'sk4.banzai.impulse', payload: { impulse: 2, mf: 2, units: ['a', 'b'] } },
    ] as never).map((l) => l.text);
    expect(lines[0]).toMatch(/Banzai Impulse 2: .* each move one hex, then the defender may fire/);
    expect(lines[1]).toMatch(/Impulse 2 over: every Banzai unit is charged 2 MF/);
  });

  it('a Human Wave reads as its declaration, its Impulses, each unit\u2019s action (only or forced) and the units that stay or drop out (ASLRB A25.23, A25.2322, A25.233, A25.234)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [{ id: 'l', def: 'ru.L81', side: 'ru', hex: 'yK5' }, { id: 'a', def: 'ru.447', side: 'ru', hex: 'yK5' }] });
    const lines = describeEvents(engine.env(state), [
      { seq: 1, type: 'asl.humanWave.declared', payload: { side: 'ru', leader: 'l', units: ['a', 'l'], target: 'yO5', grain: 'g2', hexes: ['yK4', 'yK5', 'yK6'] } },
      { seq: 2, type: 'asl.humanWave.impulse', payload: { impulse: 1, units: ['a', 'l'] } },
      { seq: 3, type: 'asl.humanWave.step', payload: { unit: 'a', from: 'yK5', to: 'yL5', kind: 'forward', impulse: 1, cost: 1, only: true, forced: true } },
      { seq: 4, type: 'asl.humanWave.step', payload: { unit: 'l', from: 'yK5', to: 'yK5', kind: 'wire', impulse: 1, cost: 1 } },
      { seq: 5, type: 'asl.humanWave.stays', payload: { unit: 'l', why: 'no Forward Location to enter' } },
      { seq: 6, type: 'asl.humanWave.impulseEnded', payload: { impulse: 1, mf: 2, units: ['a', 'l'] } },
      { seq: 7, type: 'asl.humanWave.out', payload: { unit: 'a', why: 'broken' } },
      { seq: 8, type: 'asl.humanWave.ptcExempt', payload: { unit: 'l', reason: 'LLTC' } },
      { seq: 9, type: 'asl.humanWave.ended', payload: { side: 'ru', why: 'no HW Unit is left' } },
    ] as never).map((l) => l.text);
    expect(lines[0]).toMatch(/Human Wave! .* leads .* from .*K4, .*K5, .*K6 at .*O5/);
    expect(lines[1]).toMatch(/Human Wave Impulse 1: .* each act once/);
    expect(lines[2]).toMatch(/surges .*K5 → .*L5 \(1 MF, Impulse 1, its only option, forced toward the enemy \(ASLRB A25\.233\)\)/);
    expect(lines[3]).toMatch(/beneath the Wire in .*K5/);
    expect(lines[4]).toMatch(/stays where it is \(ASLRB A25\.2322\): no Forward Location/);
    expect(lines[5]).toMatch(/Impulse 1 over: every HW Unit is charged 2 MF/);
    expect(lines[6]).toMatch(/no longer a HW Unit: broken/);
    expect(lines[7]).toMatch(/takes no PTC/);
    expect(lines[8]).toMatch(/Human Wave is over: no HW Unit is left/);
  });

  it('a side that declares no CC attack in a hex gets a log line, once; a declared attack none (SK4 3.8: one side at a time vs a vehicle)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [] });
    const env = engine.env(state);
    const cc = (seq: number, declared: Record<string, unknown[]>, hex = 'yK5') => ({ seq, type: 'sk1.cc.state', payload: { state: { hex, declared, pending: [] } } });
    const at = { attackers: ['a'], targets: ['b'] };
    const lines = describeEvents(env, [cc(1, {}), cc(2, { ge: [] }), cc(3, { ge: [], ru: [at] }), cc(4, {}, 'yL5'), cc(5, { ru: [at] }, 'yL5')] as never).map((l) => l.text);
    expect(lines).toEqual(['CC in K5 (German): no attack declared']);
  });

  it('a rout step that drew Interdiction carries the LOS it was interdicted along, to be drawn like a shot\u2019s', () => {
    // Open Ground from N5 to the woods at L5; a German squad at P5 sees M5 (SK1 3.6).
    const { engine, state } = makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      dice: [3, 3, 3, 3],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
    });
    const t = act(engine, state, { type: 'rout.step', unit: 'a1', to: 'yM5' });
    const line = describeEvents(engine.env(t.state), t.events).find((l) => l.text.startsWith('Rout:'))!;
    expect(line.text).toMatch(/Interdiction by/);
    expect(line.los).toEqual({ from: ['yP5'], to: 'yM5' });
  });

  it('tells a Stun from a STUN by its case: a CE crew that fails its MC is Stunned, an original 12 STUNs it (SK4 7.7, 7.10; ASLRB D5.34)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'stun', { los: 'grid' });
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!;
    const line = (status: string, by: string) => describeEvents(engine.env(state), [{ seq: 1, type: 'sk3.vehicle.status', payload: { vehicle: v.id, status, by } }] as never)[0]!.text;
    expect(line('stun', 'fire on the CE crew: the CE crew failed its MC')).toMatch(/ is Stunned \(fire on the CE crew: the CE crew failed its MC\)$/);
    expect(line('STUN', 'fire on the CE crew: the CE crew rolled 12 on its MC')).toMatch(/ is STUNNED and Recalled \(/);
  });

  it('a DC Position DR line: Optimally Positioned on the Aerial AF (ASLRB C7.346, C7.12); 12 or more Area Fire on the others', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'dc', { los: 'grid' });
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!;
    const line = (final: number, result: string, aerialAf?: number) =>
      describeEvents(engine.env(state), [{ seq: 1, type: 'sk3.dcPlacement', payload: { dc: 'x', vehicle: v.id, dr: [2, 2], drm: final - 4, explain: [], final, result, ...(aerialAf !== undefined ? { aerialAf } : {}) } }] as never)[0]!.text;
    expect(line(4, 'armor', 2)).toMatch(/= 4 → Optimally Positioned: against the Aerial AF 2 \(TK 16, ASLRB C7\.346\)$/);
    expect(line(7, 'armor')).toMatch(/= 7 → against the armor \(TK 16\)$/);
    expect(line(12, 'area')).toMatch(/= 12 → Area Fire on the other units in the Location: the AFV is spared$/);
  });

  it('a Thrown DC: the throw, its two attacks named by Location, and a malfunction (ASLRB A23.6, A23.4)', () => {
    const modules = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
    const pieces = [
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'yM5' },
      { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'g' },
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'yM6' },
    ];
    const run = (dice: number[]) => {
      const { engine, state } = makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ge' }, modules, pieces, startPhase: 'PFPh', dice: [...dice, ...Array(20).fill(6)] });
      const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['dc'], target: 'yM6', dcThrow: 'g' } });
      return describeEvents(engine.env(state), t.events as never).map((l) => l.text);
    };
    const lines = run([3, 4, 6, 6]);
    expect(lines.find((l) => l.includes('Throws a DC'))).toMatch(/Throws a DC at .*\(Prep Fire; X# 10\): \+2; then its own Location .*, \+3 \(ASLRB A23\.6\)$/);
    expect(lines.filter((l) => l.startsWith('Thrown DC ('))).toHaveLength(2);
    expect(lines.find((l) => l.includes("the Thrower's Location"))).toMatch(/30 FP/);
    const bad = run([5, 5]);
    expect(bad.find((l) => l.includes('malfunctions'))).toMatch(/DR 5\+5=10 ≥ X# 10; it is removed without detonating, and nothing is attacked \(ASLRB A23\.4\)$/);
  });

  it('a Set DC: the act, its dr, the record, its removal and reveal, the detonator record, the "?" lost (ASLRB A23.7, A23.72)', () => {
    const modules = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
    const pieces = [
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'yM5' },
      { id: 'l', def: 'ge.L81', side: 'ge', hex: 'yM5' },
      { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'g' },
    ];
    const { engine, state } = makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ge' }, modules, pieces, startPhase: 'MPh', dice: [4, ...Array(20).fill(6)] });
    const t = act(engine, state, { type: 'move.setDc', setter: 'g', dc: 'dc', leader: 'l' });
    const lines = describeEvents(engine.env(state), t.events as never).map((l) => l.text);
    expect(lines.find((l) => l.includes('Sets a DC'))).toMatch(/Sets a DC in .*, .* assisting: all of its MF \(6\) as Hazardous Movement \(ASLRB A23\.7, A4\.62\)$/);
    expect(lines.find((l) => l.includes('Set DC dr'))).toMatch(/Set DC dr 4 -1 \(.*\) vs US# 3: the DC is Set \(ASLRB A23\.7\)$/);
    expect(lines.find((l) => l.includes('▣ Set DC in'))).toMatch(/▣ Set DC in .*: Set; detonator .* \(ASLRB A23\.7\)$/);
    const env = engine.env(t.state);
    const one = (type: string, payload: Record<string, unknown>) => describeEvents(env, [{ seq: 1, type, payload }] as never)[0]?.text ?? '';
    expect(one('asl.dc.setDr', { dc: 'dc', setter: 'g', loc: 'yM5', set: false, why: 'pinned' })).toMatch(/was pinned before its dr: the DC is not Set \(ASLRB A23\.7\)$/);
    expect(one('asl.dc.setDr', { dc: 'dc', setter: 'g', loc: 'yM5', set: true })).toMatch(/Set DC dr: the DC is Set/);
    expect(one('asl.dc.setPlaced', { side: 'ge', ssr: true, records: [{ dc: 'dc', loc: 'yM5', hidden: true, setIn: null }] })).toMatch(/Set before play, hidden \(ASLRB A23\.7\)$/);
    expect(one('asl.dc.setRemoved', { dc: 'dc', loc: 'yM5', side: 'ge', reason: 'rubble' })).toMatch(/Set DC in .* removed: rubble \(ASLRB A23\.72\)$/);
    expect(one('asl.dc.setRevealed', { record: { dc: 'dc', loc: 'yM5' }, reason: 'search' })).toMatch(/revealed \(Searching; ASLRB A23\.72\)$/);
    expect(one('asl.dc.detonator', { dc: 'dc', side: 'ge', detonator: 'g', choose: ['g', 'g2'], reason: 'deployed' })).toMatch(/record which HS keeps the ability/);
    expect(one('asl.dc.detonator', { dc: 'dc', side: 'ge', detonator: null, reason: 'recombined' })).toMatch(/never transferred/);
    expect(one('sk4.concealment.lost', { units: ['g'], side: 'ge', reason: 'dcSet' })).toMatch(/Set a DC in a Good Order enemy's LOS \(ASLRB A12\.141, Case C\)/);
  });

  it('a Set DC detonated: the declaration and its NTC, the attack, a malfunction, Random SW Destruction, a Search, a Clearance (ASLRB A23.7, A23.71, A23.72, A9.74, B24.75)', () => {
    const modules = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
    const pieces = [
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'yM9' },
      { id: 'dc', def: 'ge.DC', side: 'ge', heldBy: 'g' },
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'yM5' },
    ];
    const { engine, state } = makeEngine({ scenario: { ...RU_VS_GE, firstSide: 'ge' }, modules, pieces, startPhase: 'PFPh', dice: [3, 3, 4, 4, ...Array(20).fill(6)] });
    const env = engine.env(state);
    const one = (type: string, payload: Record<string, unknown>) => describeEvents(env, [{ seq: 1, type, payload }] as never)[0]?.text ?? '';
    expect(one('asl.dc.detonate', { dc: 'dc', loc: 'yM5', side: 'ge', mode: 'prep', detonator: 'g', from: 'yM9', dr: [3, 3], drm: -1, morale: 7, passed: true })).toMatch(/\(M9\) detonates the Set DC in M5 \(Prep Fire\): NTC DR 3\+3=6 -1 vs 7 — passed: it detonates \(ASLRB A23\.7\)$/);
    expect(one('asl.dc.detonate', { dc: 'dc', loc: 'yM5', side: 'ge', mode: 'first', dr: [5, 5], passed: false })).toMatch(/^its detonator detonates the Set DC in M5 \(.*\): NTC DR 5\+5=10 — failed: no detonation; the attempt was its use of a SW \(ASLRB A23\.7\)$/);
    expect(one('asl.dc.setMalfunction', { dc: 'dc', loc: 'yM5', dr: [4, 5], enemies: 1, x: 10 })).toMatch(/The Set DC malfunctions: DR \d\+\d=9 \+1 \(enemy Infantry unit there\) ≥ X# 10; it is removed without detonating \(ASLRB A23\.7\)$/);
    expect(one('asl.dc.setDestruction', { dc: 'dc', loc: 'yM5', side: 'ge', dr: 3, column: 12, result: 'K', destroyed: true })).toMatch(/Random SW Destruction of the Set DC in M5: dr 3 on the 12 column: K, eliminated \(ASLRB A9\.74, A23\.72\)$/);
    const attack = one('sk1.fire.attack', { attack: { mode: 'prep', target: 'yM5', parts: ['dc'], dcSet: { detonator: 'g' } }, from: ['yM5'], fp: 36, column: 36, dr: [4, 4], drm: -3, cowered: false, explain: [{ id: 'asl.dcSet.drm', label: '-3 Set DC (ASLRB A23.71)' }] });
    expect(attack).toMatch(/^Set DC detonates in M5: 36 FP → .*, DR 4\+4=8, DRM -3 \(no TEM; ASLRB A23\.71\)$/);
    expect(one('asl.search.found', { hex: 'yM5', side: 'ru', dummies: 0, units: [], hidden: [], forts: [], fortified: [], setDc: ['yM5'] })).toMatch(/a hidden Set DC revealed \(A23\.72\)/);
    expect(one('asl.clearance.declared', { task: { kind: 'setDc', loc: 'yM5', units: ['r'] } })).toMatch(/start clearing the Set DC in M5: TI, DR at the end of the CCPh \(ASLRB B24\.75\)$/);
  });

  it('a To Kill line writes the stun the crew ends up with (SK4 7.10)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'stun', { los: 'grid' });
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!;
    const tk = (stunned?: string) =>
      describeEvents(engine.env(state), [{ seq: 1, type: 'sk3.toKill', payload: { weapon: v.id, target: v.id, ammo: 'AP', ch: false, location: 'hull', facing: 'rear', af: 3, tk: 6, modifiedTk: 7, finalTk: 4, dr: [2, 2], result: 'stun', ...(stunned ? { stunned } : {}) } }] as never)[0]!.text;
    expect(tk('stun')).toMatch(/→ Stun$/);
    expect(tk('STUN')).toMatch(/→ STUN$/);
    // A game recorded before the event carried the outcome reads as it did.
    expect(tk()).toMatch(/→ Stun$/);
  });

  it('a Flamethrower To Kill DR equal to the Final TK# reads as eliminated, one below as burning (ASLRB C7.5, C7.6)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'ft', { los: 'grid' });
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!;
    const tk = (dr: [number, number]) =>
      describeEvents(engine.env(state), [{ seq: 1, type: 'sk3.toKill', payload: { weapon: v.id, target: v.id, ammo: 'FT', ch: false, location: 'hull', facing: 'side', af: 0, tk: 8, modifiedTk: 9, finalTk: 9, dr, result: 'kill', explain: [{ id: 'sk3.ft.tk', label: 'FT To Kill 8' }] } }] as never)[0]!.text;
    expect(tk([4, 5])).toMatch(/→ eliminated \(DR = Final TK#, ASLRB C7\.5\)$/);
    expect(tk([4, 4])).toMatch(/→ burns$/);
  });

  it('a full ASL FT To Kill DR names its hit location and facing and its DRM, the Final DR deciding (ASLRB C7.344, C7.21, C3.9)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'ftasl', { los: 'grid' });
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!;
    const line = describeEvents(engine.env(state), [{ seq: 1, type: 'sk3.toKill', payload: { weapon: v.id, target: v.id, ammo: 'FT', ch: false, location: 'turret', facing: 'rear', af: 0, tk: 8, modifiedTk: 8, finalTk: 9, dr: [4, 3], result: 'kill', explain: [{ id: 'sk3.ft.tk', label: 'FT To Kill 8' }, { id: 'asl.ft.caseA', label: '+1 rear Target Facing (ASLRB C7.21)' }], drm: 2, drmExplain: [{ id: 'asl.ft.caseK', label: '+2 concealed target (Case K, ASLRB C7.344)' }] } }] as never)[0]!.text;
    expect(line).toMatch(/\(turret rear\): TK 9 \(FT To Kill 8, \+1 rear Target Facing \(ASLRB C7\.21\)\), DR .* \+2 = 9 \(\+2 concealed target .*\) → eliminated \(DR = Final TK#, ASLRB C7\.5\)$/);
  });

  it('a FT at what its side cannot see says what it attacks (Q&A to A22.34)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'ftunseen', { los: 'grid' });
    const line = (kind: string) => describeEvents(engine.env(state), [{ seq: 1, type: 'asl.ft.unseen', payload: { ft: 'ft', target: 'yM6', kind } }] as never)[0]!.text;
    expect(line('hidden')).toMatch(/attacks any hidden vehicle in .*: a To Kill DR whether or not one is there \(\+2 Case K; ASLRB A22\.34, C7\.344\)$/);
    expect(line('concealed')).toMatch(/predesignates the 5\/8" "\?" in .* as an AFV/);
  });

  it('the MOL Check, a MOL attack by a HS alone, and the coloured dr say what happened (ASLRB A22.611, A22.6111)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'mol', { los: 'grid' });
    const u = Object.values(state.pieces).find((p) => p.loc.kind === 'hex')!.id;
    const lines = describeEvents(engine.env(state), [
      { seq: 1, type: 'asl.mol.check', payload: { unit: u, target: 'yM6', mode: 'prep', dr: 2, drm: 1, final: 3, notes: ['+1 vs non-AFV'], passed: true } },
      { seq: 2, type: 'sk1.fire.attack', payload: { attack: { mode: 'prep', target: 'yM6', parts: [], mol: u }, fp: 4, column: 4, dr: [3, 1], drm: 0, cowered: false, explain: [] } },
      { seq: 3, type: 'asl.mol.coloured', payload: { thrower: u, target: 'yM6', colored: 6, white: 2, breaks: true, flame: { loc: 'yM7', white: 2, drm: -2, explain: ['EC -2'], placed: false } } },
      { seq: 4, type: 'asl.fire.flame', payload: { loc: 'yM6', flame: { id: 1 }, source: 'mol' } },
    ] as never);
    expect(lines[0]!.text).toMatch(/MOL Check: dr 2 \+1 = 3 \(final 1-3 has a MOL, ASLRB A22\.611\) → MOL: \+4 FP$/);
    expect(lines[1]!.text).toMatch(/^Prep Fire with a MOL on .*: 4 FP/);
    expect(lines[1]!.title).not.toMatch(/Residual/);
    expect(lines[2]!.text).toMatch(/MOL coloured dr 6: .*FP and the MOL voided, .* breaks; no Flame in .* \(white dr 2 -2 = 0: EC -2\) \(ASLRB A22\.6111\)$/);
    expect(lines).toHaveLength(3);
  });

  it('a MOL at an AFV and in a Kindling attempt: the check, the To Kill on the attack\'s DR, a negated attempt (ASLRB A22.612, A22.613)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'molAfv', { los: 'grid' });
    const u = Object.values(state.pieces).find((p) => p.loc.kind === 'hex')!.id;
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!.id;
    const lines = describeEvents(engine.env(state), [
      { seq: 1, type: 'asl.mol.check', payload: { unit: u, target: 'yM6', mode: 'prep', dr: 3, drm: 0, final: 3, notes: [], passed: true, use: 'afv' } },
      { seq: 2, type: 'sk3.toKill', payload: { weapon: u, target: v, ammo: 'MOL', ch: false, location: 'hull', facing: 'rear', af: 0, tk: 6, modifiedTk: 7, finalTk: 7, dr: [4, 3], result: 'kill', explain: [{ id: 'asl.mol.tk', label: 'MOL To Kill 6' }, { id: 'asl.mol.caseA', label: '+1 rear Target Facing (ASLRB C7.21)' }] } },
      { seq: 3, type: 'asl.mol.tkNegated', payload: { thrower: u, target: 'yM6' } },
      { seq: 4, type: 'asl.mol.check', payload: { unit: u, target: 'yM6', mode: 'prep', dr: 3, drm: 1, final: 4, notes: ['+1 vs non-AFV'], passed: false, use: 'kindle' } },
      { seq: 5, type: 'asl.mol.check', payload: { unit: u, target: 'yM6', mode: 'prep', dr: 4, drm: 0, final: 4, notes: [], passed: false, use: 'afv' } },
      { seq: 6, type: 'asl.mol.check', payload: { unit: u, target: 'yM6', mode: 'prep', dr: 2, drm: 2, final: 4, notes: ['+2 SMC'], passed: false, use: 'afv', noAttack: true } },
    ] as never);
    expect(lines[0]!.text).toMatch(/MOL Check: dr 3 .*→ MOL: the attack's DR is its To Kill DR vs the AFV \(ASLRB A22\.612\)$/);
    expect(lines[1]!.text).toMatch(/MOL To Kill .* \(hull rear\), thrown by .*: TK 7 \(MOL To Kill 6, \+1 rear Target Facing \(ASLRB C7\.21\)\), the attack's DR \S+=7 → eliminated \(DR = Final TK#, ASLRB C7\.5\)$/);
    expect(lines[2]!.text).toMatch(/To Kill attempt is negated, and no Collateral Attack \(ASLRB A22\.612\)$/);
    expect(lines[3]!.text).toMatch(/MOL Check \(Kindling\): .*no MOL: the attempt goes on with no DRM \(ASLRB A22\.613\)$/);
    expect(lines[4]!.text).toMatch(/no MOL: the attack, less the MOL's 4 FP, is made on every non-armored unit in the Location \(ASLRB A22\.612\)$/);
    // A lone SMC that fails has no FP left: no attack is made, and none is told.
    expect(lines[5]!.text).toMatch(/no MOL and no attack: a HS, crew or SMC that fails may not attack at all \(ASLRB A22\.611\)$/);
    expect(lines[5]!.text).not.toMatch(/less the MOL/);
  });

  it('a MOL at a lone AFV: the DR is its To Kill DR, no IFT attack told (ASLRB A22.612)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'molAlone', { los: 'grid' });
    const u = Object.values(state.pieces).find((p) => p.loc.kind === 'hex')!.id;
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!.id;
    const lines = describeEvents(engine.env(state), [
      { seq: 1, type: 'asl.mol.noIft', payload: { thrower: u, target: 'yM6', vehicle: v } },
      { seq: 2, type: 'sk1.fire.attack', payload: { attack: { mode: 'prep', target: 'yM6', parts: [u], mol: u }, from: ['yM7'], fp: 4, column: 4, dr: [3, 3], drm: 0, cowered: false, explain: [] } },
    ] as never);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toMatch(/^Prep Fire with a MOL at .* in .*: DR 3\+3=6, the To Kill DR; no IFT attack, no other non-armored unit in its Location \(ASLRB A22\.612\)$/);
    expect(lines[0]!.text).not.toMatch(/FP|column/);
  });

  it('a FT Long Range attack through an obstructed LOS says so, not "no LOS" (ASLRB A22.32)', () => {
    const { engine, state } = newGame(DEMO_VEHICLES_SCENARIO, 'ftlos', { los: 'grid' });
    const v = Object.values(state.pieces).find((p) => p.defId === 'am.M4A3')!;
    const line = describeEvents(engine.env(state), [{ seq: 1, type: 'sk1.fire.noLos', payload: { attack: { mode: 'prep', target: 'yM6', parts: [v.id] }, from: ['yM8'], blockedBy: ['an obstructed LOS: a FT cannot attack at Long Range through it (ASLRB A22.32)'], dr: [2, 3], cowered: false, obstructed: true } }] as never)[0]!.text;
    expect(line).toMatch(/LOS obstructed: a FT cannot attack at Long Range through it \(ASLRB A22\.32\) — .* fired for nothing \(DR /);
    expect(line).not.toMatch(/no LOS/);
  });

  it('a cowering attack shows the column it came to and the one it cowered to (SK1 3.2)', () => {
    const { engine, state } = makeEngine({ terrain, pieces: [{ id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yO5' }] });
    const ev = { seq: 1, type: 'sk1.fire.attack', payload: { attack: { mode: 'first', target: 'yO5', parts: ['a1'] }, from: ['yN5'], fp: 10, column: 6, dr: [6, 6], drm: 1, cowered: true, explain: [] } };
    const lines = describeEvents(engine.env(state), [ev] as never).map((l) => l.text.trim());
    expect(lines[0]).toMatch(/: 10 FP → 8 column, cowers to the 6 column, DR /);
  });

  it('says how many columns an attack cowers and why, and that a shift below the 1 column has no effect (SK1 3.2, 5.4)', () => {
    // A Conscript half-squad (Inexperienced) at 2 FP, two hexes off (no Point Blank Fire), rolls doubles: two columns left of the 2 column is below the 1 column.
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      terrain,
      extra: [testFire],
      pieces: [
        { id: 'r1', def: 'ru.226', side: 'ru', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
      dice: [2, 2],
    });
    const t = act(engine, state, { type: 'test.fire', mode: 'prep', decl: { units: ['r1'], sw: [], target: 'yP5' } });
    const attack = t.events.find((e) => e.type === 'sk1.fire.attack')!;
    expect(attack.payload).toMatchObject({ cowered: true, cowerShift: 2, column: null, inexperienced: ['r1'] });
    const log = describeEvents(engine.env(t.state), t.events);
    const line = log.find((l) => l.kind === 'fire' && /on P5: /.test(l.text))!;
    expect(line.text).toMatch(/: 2 FP → 2 column, cowers two columns \(Inexperienced: .*Conscript\), below the 1 column: no effect, DR /);
    expect(line.rows!.find((r) => r.k === 'Strength')!.v).toMatch(/cowers two columns \(Inexperienced: .*Conscript\), below the 1 column: no effect$/);
    // An event recorded before the shift was carried reads as it did.
    const old = { ...attack, payload: { ...(attack.payload as object), cowerShift: undefined, inexperienced: undefined } };
    expect(describeEvents(engine.env(t.state), [old] as never)[0]!.text).toMatch(/2 FP → 2 column, cowers to the — column/);
  });

  it("breaks a Fire Group's FP down unit by unit, so each modifier reads against the unit it applies to (SK1 3.2, 3.5)", () => {
    // Advancing Fire: the 6-6-6 at normal range is halved and gets the Assault Fire +1; the 7-4-7 at long range is halved
    // twice and gets no +1, Assault Fire applying only within normal range.
    const { engine, state } = makeEngine({
      startPhase: 'AFPh',
      extra: [testFire],
      pieces: [
        { id: 'a1', def: 'am.666', side: 'am', hex: 'yN9' },
        { id: 'a2', def: 'am.747', side: 'am', hex: 'yN10' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yN5' },
      ],
      dice: [3, 4],
    });
    const t = act(engine, state, { type: 'test.fire', mode: 'advancing', decl: { units: ['a1', 'a2'], sw: [], target: 'yN5' } });
    const attack = t.events.find((e) => e.type === 'sk1.fire.attack')!;
    expect(attack.payload).toMatchObject({ fp: 5.75, fpParts: [{ piece: 'a1', base: 6, fp: 4 }, { piece: 'a2', base: 7, fp: 1.75 }] });
    const line = describeEvents(engine.env(t.state), t.events).find((l) => l.kind === 'fire' && /on N5: /.test(l.text))!;
    const mods = line.rows!.find((r) => r.k === 'Strength')!.mods!;
    expect(mods).toHaveLength(2);
    expect(mods[0]).toMatch(/6¹-6-6: 6 → 4 FP \(.*½ Advancing Fire.*\+1 Assault Fire.*\)$/);
    expect(mods[1]).toMatch(/7²-4-7: 7 → 1.75 FP \(.*½ long range.*½ Advancing Fire.*\)$/);
    expect(mods[1]).not.toMatch(/Assault/);
    expect(line.detail).toMatch(/FP: .*6¹-6-6: 6 → 4 FP .*; .*7²-4-7: 7 → 1.75 FP/);
    // The toast sums them over the Fire Group: each modifier once, with the units it applied to.
    expect(fpSummary(attack.payload as Record<string, unknown>)).toEqual(['½ Advancing Fire (2 units)', '+1 Assault Fire', '½ long range (Area Fire)']);
    // An event recorded before the breakdown was carried lists the modifiers as before.
    const old = { ...attack, payload: { ...(attack.payload as object), fpParts: undefined } };
    expect(describeEvents(engine.env(t.state), [old] as never)[0]!.rows!.find((r) => r.k === 'Strength')!.mods!.join(', ')).toMatch(/Advancing Fire/);
  });

  it('a Smoke grenade line names the hex, the dr needed and whether Smoke was placed (SK1 3.3)', () => {
    const { engine, state } = makeEngine({ startPhase: 'MPh', dice: [5], pieces: [{ id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' }] });
    const t = act(engine, state, { type: 'move.start', units: ['a1'] });
    const s = engine.currentDecision(t.state)?.kind === 'firstFire' ? act(engine, t.state, { type: 'defPass' }).state : t.state;
    const r = act(engine, s, { type: 'move.smoke', unit: 'a1', target: 'yN6' });
    const roll = r.events.filter((e) => e.type === 'dice.rolled' && /Smoke grenades/.test((e.payload as { label: string }).label));
    expect(describeEvents(engine.env(r.state), roll as never)[0]!.text.trim()).toBe('Smoke grenades by a1 into yN6: dr 5 (needs ≤ 2) → no Smoke');
    const placed = { ...roll[0]!, payload: { ...(roll[0]!.payload as object), dice: [2] } };
    expect(describeEvents(engine.env(r.state), [placed] as never)[0]!.text).toMatch(/dr 2 \(needs ≤ 2\) → Smoke placed$/);
    // An older recording's label: the dr alone.
    const old = { ...roll[0]!, payload: { label: 'Smoke grenades by a1', dice: [5] } };
    expect(describeEvents(engine.env(r.state), [old] as never)[0]!.text.trim()).toBe('Smoke grenades by a1: dr 5');
  });

  it('names what makes up a Close Combat DRM: a CX attacker\'s +1 (SK1 3.8)', () => {
    const { engine, state } = makeEngine({
      startPhase: 'APh',
      dice: Array(20).fill(3),
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yO5', tags: { cx: true } },
      ],
    });
    let s: GameState = act(engine, state, { type: 'advance', units: ['a1'], to: 'yO5' }).state;
    s = act(engine, s, { type: 'endPhase' }).state;
    for (let guard = 0; guard < 10 && engine.currentDecision(s)?.kind !== 'ccDeclare'; guard++) s = engine.submit(s, engine.legalActions(s, engine.currentDecision(s)!.owner)[0]!).state;
    s = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['a1'], targets: ['g1'] }] }).state;
    const t = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['g1'], targets: ['a1'] }] });
    const ge = t.events.filter((e) => e.type === 'sk1.cc.attack' && (e.payload as { side: string }).side === 'ge');
    expect(ge[0]!.payload).toMatchObject({ drm: 1, drmLabels: ['+1 CX attacker'] });
    expect(describeEvents(engine.env(t.state), ge as never)[0]!.text).toMatch(/ \+1 \[\+1 CX attacker\] vs kill /);
  });

  it('names the chart a Close Combat kill number comes from when it is not the normal one (SK4 8.1.8.4 Hand-to-Hand)', () => {
    const { engine, state } = makeEngine({ pieces: [{ id: 'a1', def: 'am.747', side: 'am', hex: 'yO5' }] });
    const ev = { seq: 1, type: 'sk1.cc.attack', payload: { hex: 'yO5', side: 'am', attack: { attackers: ['a1'], targets: [] }, odds: '1:1', drm: 0, dr: 7, kill: 7, result: 'casualty reduction', killLabels: ['Hand-to-Hand'] } };
    expect(describeEvents(engine.env(state), [ev] as never)[0]!.text).toMatch(/1:1, DR .* vs Hand-to-Hand kill 7 — casualty reduction$/);
    const plain = { ...ev, payload: { ...ev.payload, killLabels: undefined, kill: 5 } };
    expect(describeEvents(engine.env(state), [plain] as never)[0]!.text).toMatch(/ vs kill 5 — casualty reduction$/);
  });

  it('writes the strengths behind Close Combat odds, unit by unit (a pinned unit at half FP)', () => {
    const { engine, state } = makeEngine({
      terrain,
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yO5' },
        { id: 'a2', def: 'am.747', side: 'am', hex: 'yO5', tags: { pinned: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yO5' },
      ],
    });
    // 4 + 2 (the pinned one, halved) = 6 against 4: 3:2.
    const ev = { seq: 1, type: 'sk1.cc.attack', payload: { hex: 'yO5', side: 'am', attack: { attackers: ['a1', 'a2'], targets: ['g1'] }, odds: '3:2', drm: 0, dr: 4, kill: 6, result: 'eliminated', fp: { attack: [['a1', 4], ['a2', 2]], defense: [['g1', 4]] } } };
    const lines = describeEvents(engine.env(state), [ev] as never).map((l) => l.text.trim());
    expect(lines[0]).toMatch(/^CC in O5 \(American\): American 7²-4-7 4 \+ American 7²-4-7 2 \[pinned: FP halved\] = 6 vs German 4¹-6-7 4 → 3:2, DR /);
    // The note the attack recorded stands after the Pin has come off (end of the Player Turn): a2 is no longer pinned.
    const later = { ...ev, payload: { ...ev.payload, fp: { ...ev.payload.fp, notes: { a2: 'pinned: FP halved' } } } };
    const unpinned = { ...state, pieces: { ...state.pieces, a2: { ...state.pieces['a2']!, tags: {} } } };
    expect(describeEvents(engine.env(unpinned), [later] as never)[0]!.text).toMatch(/7²-4-7 2 \[pinned: FP halved\] = 6 vs German 4¹-6-7 4 →/);
    // A pinned defender keeps its full FP (ASLRB A7.8): no note on it.
    const vsPinned = { seq: 2, type: 'sk1.cc.attack', payload: { hex: 'yO5', side: 'ge', attack: { attackers: ['g1'], targets: ['a2'] }, odds: '1:1', drm: 0, dr: 9, kill: 5, result: 'no effect', fp: { attack: [['g1', 4]], defense: [['a2', 7]] } } };
    expect(describeEvents(engine.env(state), [vsPinned] as never)[0]!.text).toMatch(/German 4¹-6-7 4 vs American 7²-4-7 7 → 1:1/);
  });

  it('gives the Area Fire figure against concealed units beside the attack\u2019s own, without naming them (SK4 8.3.2)', () => {
    const { engine, state } = makeEngine({ terrain, pieces: [{ id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yO5' }] });
    const ev = { seq: 1, type: 'sk1.fire.attack', payload: { attack: { mode: 'advancing', target: 'yO5', parts: ['a1'] }, from: ['yN5'], fp: 4.5, column: 4, area: { targets: ['g1'], fp: 3, column: 2, fpExplain: [{ id: 'x', label: '½ Area Fire (concealed target)' }] }, dr: [4, 4], drm: 0, cowered: false, explain: [] } };
    const line = describeEvents(engine.env(state), [ev] as never)[0]!;
    expect(line.text).toMatch(/: 4\.5 FP → 4 column; vs the concealed unit, Area Fire: 3 FP → 2 column, DR /);
    expect(line.detail).toMatch(/Area Fire FP: ½ Area Fire \(concealed target\)/);
  });

  it('writes the Ambush drs of a new CC with every part of their drm, even parts that cancel out (SK1 3.8; SK4 8.3.2)', () => {
    const { engine, state } = makeEngine({
      scenario: { firstSide: 'ja', sides: [{ side: 'am', name: 'American', nationality: 'am', elr: 5 }, { side: 'ja', name: 'Japanese', nationality: 'ja', elr: 3 }] },
      extra: [japaneseModule],
      pieces: [],
    });
    const ambush = {
      rolls: [
        { side: 'ja', dr: 1, drm: 0, final: 1, notes: ['-1 Elite/1st Line Japanese', '+1 ATTACKER in jungle/kunai/bamboo'] },
        { side: 'am', dr: 3, drm: -2, final: 1, notes: ['-2 concealed'] },
      ],
      ambusher: null,
    };
    const ev = { seq: 1, type: 'sk1.cc.state', payload: { state: { pending: [], declared: {}, hex: 'yO5', ambusher: null, step: 'simultaneous-attacker' }, ambush } };
    const lines = describeEvents(engine.env(state), [ev] as never).map((l) => l.text.trim());
    expect(lines).toEqual(['Ambush dr in O5: Japanese 1 (-1 Elite/1st Line Japanese, +1 ATTACKER in jungle/kunai/bamboo) = 1, American 3 (-2 concealed) = 1 → no ambush']);
    // A cc.state with no Ambush drs (every later step of the hex) writes nothing.
    expect(describeEvents(engine.env(state), [{ ...ev, payload: { state: ev.payload.state } }] as never)).toEqual([]);
  });

  it('says why a CC strength is not the printed FP, where a rule changes it (`cc.fpNote`)', () => {
    // A rule that changes a unit's CC strength names itself in the log; none in the Starter Kit does, so a test one.
    const doubled: RuleModule = { id: 'test.cc-note', install: (r) => r.contribute({ id: 'test.cc-note', query: 'cc.fpNote', apply: (v, { unit }) => v ?? (unit === 'r' ? 'doubled (test rule)' : null) }) };
    const { engine, state } = makeEngine({
      scenario: { firstSide: 'ja', sides: [{ side: 'am', name: 'American', nationality: 'am', elr: 5 }, { side: 'ja', name: 'Japanese', nationality: 'ja', elr: 3 }] },
      extra: [japaneseModule, doubled],
      pieces: [
        { id: 'r', def: 'ja.347r', side: 'ja', hex: 'yO5' },
        { id: 'm', def: 'am.768', side: 'am', hex: 'yO5' },
      ],
    });
    const ev = { seq: 1, type: 'sk1.cc.attack', payload: { hex: 'yO5', side: 'ja', attack: { attackers: ['r'], targets: ['m'] }, odds: '1:1', drm: -1, dr: 7, kill: 6, result: 'no effect', fp: { attack: [['r', 6]], defense: [['m', 7]] } } };
    const line = describeEvents(engine.env(state), [ev] as never)[0]!.text;
    expect(line).toMatch(/3.?-4-7 6 \[doubled \(test rule\)\] vs .*7 → 1:1/);
  });

  it('says how much Residual FP an attack left and why (ASLRB A8.26: one column less per point of DRM from outside the hex)', () => {
    const { engine, state } = makeEngine({
      terrain,
      extra: [testFire],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.447', side: 'ge', hex: 'yP5' },
      ],
      // 7 FP on the 6 column through the O5 orchard (+1 Hindrance, outside the target hex) into the P5 building (+3 TEM).
      dice: [6, 5],
    });
    const t = act(engine, state, { type: 'test.fire', mode: 'first', decl: { units: ['a1'], sw: [], target: 'yP5' } });
    const lines = describeEvents(engine.env(t.state), t.events).map((l) => l.text.trim());
    expect(lines).toContainEqual('Residual FP 1 left in P5 (half the 6 column: 2, −1 column for +1 DRM from outside the hex)');
  });

  it('writes a Random Selection as one line, round by round: ties rolled again, and who was selected (ASLRB A.9)', () => {
    const { engine, state } = makeEngine({
      terrain,
      pieces: [
        { id: 'h1', def: 'ge.447', side: 'ge', hex: 'yP5' },
        { id: 'h2', def: 'ge.467', side: 'ge', hex: 'yP5' },
        { id: 'l1', def: 'ge.L91', side: 'ge', hex: 'yP5' },
      ],
    });
    const roll = (seq: number, id: string, v: number) => ({ seq, type: 'dice.rolled', payload: { label: `KIA result: random selection (${id})`, dice: [v] } });
    // 1KIA on three units: 6, 4, 6 ties h1 and the leader; they roll 2, 2 (a tie again), then 1, 3: the leader.
    const events = [roll(1, 'h1', 6), roll(2, 'h2', 4), roll(3, 'l1', 6), roll(4, 'h1', 2), roll(5, 'l1', 2), roll(6, 'h1', 1), roll(7, 'l1', 3)];
    const lines = describeEvents(engine.env(state), events as never).map((l) => l.text.trim());
    expect(lines).toEqual([
      'KIA result, Random Selection (highest dr): German 4-4-7 6, German 4¹-6-7 4, German 9-1 leader 6 · tie, re-roll: German 4-4-7 2, German 9-1 leader 2 · tie, re-roll: German 4-4-7 1, German 9-1 leader 3 → German 9-1 leader',
    ]);
    // 2KIA: a clean first pick, then the next one among the rest.
    const two = describeEvents(engine.env(state), [roll(1, 'h1', 5), roll(2, 'h2', 2), roll(3, 'l1', 1), roll(4, 'h2', 4), roll(5, 'l1', 6)] as never).map((l) => l.text.trim());
    expect(two).toEqual(['KIA result, Random Selection (highest dr): German 4-4-7 5, German 4¹-6-7 2, German 9-1 leader 1 · next: German 4¹-6-7 4, German 9-1 leader 6 → German 4-4-7, German 9-1 leader']);
  });

  it('reads a 2KIA whose picks both tie: each round is the tied units or the units left, not split where a unit repeats', () => {
    const { engine, state } = makeEngine({
      terrain,
      pieces: [
        { id: 'h1', def: 'ge.447', side: 'ge', hex: 'yP5' },
        { id: 'h2', def: 'ge.467', side: 'ge', hex: 'yP5' },
        { id: 'l1', def: 'ge.L91', side: 'ge', hex: 'yP5' },
      ],
    });
    const roll = (seq: number, id: string, v: number) => ({ seq, type: 'dice.rolled', payload: { label: `KIA result: random selection (${id})`, dice: [v] } });
    // 4, 3, 4 ties h1 and the leader; 6, 1 picks h1. Then h2 and the leader: 4, 4 a tie; 4, 3 picks h2.
    const seq: [string, number][] = [['h1', 4], ['h2', 3], ['l1', 4], ['h1', 6], ['l1', 1], ['h2', 4], ['l1', 4], ['h2', 4], ['l1', 3]];
    const events = seq.map(([id, v], i) => roll(i + 1, id, v));
    const lines = describeEvents(engine.env(state), events as never).map((l) => l.text.trim());
    expect(lines).toEqual([
      'KIA result, Random Selection (highest dr): German 4-4-7 4, German 4¹-6-7 3, German 9-1 leader 4 · tie, re-roll: German 4-4-7 6, German 9-1 leader 1 · next: German 4¹-6-7 4, German 9-1 leader 4 · tie, re-roll: German 4¹-6-7 4, German 9-1 leader 3 → German 4-4-7, German 4¹-6-7',
    ]);
    // The log is written again as each dr is revealed: every prefix of the rolls reads without error.
    for (let k = 1; k <= events.length; k++) expect(() => describeEvents(engine.env(state), events.slice(0, k) as never)).not.toThrow();
  });

  it('says when a PTC has no effect on a unit already pinned, so the pins of an earlier attack do not read as the PTC’s', () => {
    const { engine, state } = makeEngine({
      terrain,
      extra: [testFire],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.447', side: 'ge', hex: 'yP5', tags: { pinned: true } },
        { id: 'g2', def: 'ge.447', side: 'ge', hex: 'yP5' },
      ],
      // Attack DR 1+3 = 4, +3 TEM +1 Hindrance: 8 on the 6 column, a PTC. g2's PTC 1+2 = 3 passes; g1 rolls nothing.
      dice: [1, 3, 1, 2],
    });
    const t = act(engine, state, { type: 'test.fire', mode: 'prep', decl: { units: ['a1'], sw: [], target: 'yP5' } });
    const lines = describeEvents(engine.env(t.state), t.events).map((l) => l.text.trim());
    expect(lines.find((l) => l.includes('4-4-7') && l.includes('PTC (final DR 8)') && l.includes('no effect'))).toMatch(/no effect: already pinned or broken/);
    expect(lines.filter((l) => /no effect: already pinned/.test(l))).toHaveLength(1);
    // The check event keeps only the total; the dice come from its roll, colored die (2) first.
    expect(lines).toContainEqual(expect.stringMatching(/^PTC German 4-4-7: DR 2\+1=3 → 3 vs 7 — passed$/));
    // Revealed step by step: up to the last result, before the check arrives, no line says "no effect" yet.
    const lastResult = t.events.map((e) => e.type).lastIndexOf('sk1.fire.result');
    for (let k = 1; k <= lastResult + 1; k++) expect(describeEvents(engine.env(t.state), t.events.slice(0, k)).map((l) => l.text).join('\n'), `first ${k}`).not.toMatch(/no effect/);
  });

  it('does not call a Crew Exposed crew’s PTC "no effect" when the crew then takes it (SK4 7.7)', () => {
    const { engine, state } = makeEngine({ terrain, pieces: [{ id: 'v', def: 'ge.pzivf2', side: 'ge', hex: 'yP5', tags: { ce: true } }] });
    const events = [
      { seq: 1, type: 'sk1.fire.result', payload: { unit: 'v', result: { kind: 'PTC' }, finalDr: 8, drm: 2, explain: [{ id: 'sk3.ce', label: '+2 Crew Exposed' }] } },
      { seq: 2, type: 'sk3.vehicle.check', payload: { vehicle: 'v', kind: 'PTC', dr: [1, 1], morale: 8, passed: true, reason: 'fire on the CE crew' } },
    ];
    const lines = describeEvents(engine.env(state), events as never).map((l) => l.text.trim());
    expect(lines.some((l) => l.includes('PTC (final DR 8'))).toBe(true);
    expect(lines.filter((l) => /no effect: already pinned/.test(l))).toEqual([]);
  });

  it('names a unit as it was at each event and says when ELR replaced it', () => {
    const { engine, state } = makeEngine({
      terrain,
      extra: [testFire],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'a2', def: 'am.666', side: 'am', hex: 'yO6' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
      // Attack DR 4+2; g1 MC 6+5 = 11 vs morale 7: failed by 4, more than ELR 3.
      dice: [4, 2, 6, 5],
    });
    const t = act(engine, state, { type: 'test.fire', mode: 'prep', decl: { units: ['a1', 'a2'], sw: [], target: 'yP5' } });
    expect(t.state.pieces['g1']!.defId).toBe('ge.447');
    const all = describeEvents(engine.env(t.state), t.events);
    const lines = all.map((l) => l.text.trim());
    // The attack line explains the FP unit by unit (Point Blank Fire for the adjacent 6-6-6 only) and every DRM.
    expect(all.find((l) => /^[A-Z][\w ]* on P5: /.test(l.text))!.detail).toBe(
      'FP: American 7²-4-7: 7 → 7 FP; American 6¹-6-6: 6 → 12 FP (x2 Point Blank Fire) · DRM: +3 TEM (Stone Building), +1 LOS Hindrance',
    );
    // Before the replacement the unit is the 4-6-7 it was; the ELR line names both counters.
    expect(lines).toContainEqual(expect.stringMatching(/^German 4.?-6-7: NMC/));
    expect(lines).toContainEqual(expect.stringMatching(/^MC German 4.?-6-7: DR 5\+6=11 → 11 vs 7 — broken$/));
    expect(lines).toContainEqual(expect.stringMatching(/^↓ ELR: German 4.?-6-7 becomes 4-4-7 \(failed by 4, ELR 3\)$/));
    expect(lines.filter((l) => /becomes/.test(l))).toHaveLength(1);
    expect(lines.join('\n')).not.toMatch(/4-4-7 becomes/);
  });

  it('labels a Casualty Reduction as such', () => {
    const { engine, state } = makeEngine({
      terrain,
      extra: [testFire],
      pieces: [
        { id: 'a4', def: 'am.536', side: 'am', hex: 'yN4' },
        { id: 'g4', def: 'ge.467', side: 'ge', hex: 'yO5' },
      ],
      // Original 12 on a 1MC (final 13 vs 7): ELR replacement, then Casualty Reduction (ASLRB A10.31).
      dice: [2, 2, 6, 6],
    });
    const t = act(engine, state, { type: 'test.fire', mode: 'prep', decl: { units: ['a4'], sw: [], target: 'yO5' } });
    const lines = describeEvents(engine.env(t.state), t.events).map((l) => l.text.trim());
    const elr = lines.findIndex((l) => /^↓ ELR: German 4.?-6-7 becomes 4-4-7 \(failed by 6, ELR 3\)$/.test(l));
    const cr = lines.findIndex((l) => /^↓ Casualty Reduction: German 4-4-7 becomes 2-3-7 HS$/.test(l));
    expect(elr).toBeGreaterThan(lines.findIndex((l) => /^MC German .* — reduced$/.test(l)));
    expect(cr).toBeGreaterThan(elr);
  });
});

describe('fortified buildings in the log', () => {
  it('reports the designation without naming the buildings, and each reveal with its cause', async () => {
    const { FORTIFIED_MODULE, fortifiedModule } = await import('@asl/rules');
    const { engine, state } = makeEngine({
      terrain: { yP5: { terrain: 'building-stone', buildingId: 'b-P5' } },
      extra: [fortifiedModule, testFire],
      scenario: { forces: [{ side: 'ge', units: [], setup: { kind: 'area', description: 'P', hexes: ['yP5'] } }], ssr: [{ module: FORTIFIED_MODULE, params: { side: 'ge', count: 1 } }] },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
      // DR 3: final 6 is a 1MC on the 6 column, 7 a NMC, so the +1 matters and is told of.
      dice: [1, 2, 3, 3],
    });
    const t1 = act(engine, state, { type: 'fortify.designate', buildings: ['b-P5'] });
    const lines1 = describeEvents(engine.env(t1.state), t1.events).map((l) => l.text);
    expect(lines1).toContain('German secretly designated 1 fortified building (SSR)');
    expect(lines1.join('\n')).not.toMatch(/b-P5|P5/);
    const t2 = act(engine, t1.state, { type: 'test.fire', mode: 'prep', decl: { units: ['a1'], sw: [], target: 'yP5' } });
    const log2 = describeEvents(engine.env(t2.state), t2.events);
    const lines2 = log2.map((l) => l.text);
    expect(lines2).toContain('  ▣ Building P5 is fortified (+1 TEM): revealed by fire on P5');
    expect(log2.find((l) => /^[A-Z][\w ]* on P5: /.test(l.text))!.detail).toContain('+1 Fortified Building');
  });

  it('says nothing of a fortified building the +1 made no difference to', async () => {
    const { FORTIFIED_MODULE, fortifiedModule } = await import('@asl/rules');
    const { engine, state } = makeEngine({
      terrain: { yP5: { terrain: 'building-stone', buildingId: 'b-P5' } },
      extra: [fortifiedModule, testFire],
      scenario: { forces: [{ side: 'ge', units: [], setup: { kind: 'area', description: 'P', hexes: ['yP5'] } }], ssr: [{ module: FORTIFIED_MODULE, params: { side: 'ge', count: 1 } }] },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
      // DR 6: final 9 and 10 are both blank on the 6 column.
      dice: [3, 3],
    });
    const t1 = act(engine, state, { type: 'fortify.designate', buildings: ['b-P5'] });
    const t2 = act(engine, t1.state, { type: 'test.fire', mode: 'prep', decl: { units: ['a1'], sw: [], target: 'yP5' } });
    const log2 = describeEvents(engine.env(t2.state), t2.events);
    expect(log2.map((l) => l.text).join('\n')).not.toMatch(/fortified/i);
    const fire = log2.find((l) => /^[A-Z][\w ]* on P5: /.test(l.text))!;
    expect(fire.text).toContain('DR 3+3=6, DRM +3');
    expect(fire.detail ?? '').not.toContain('Fortified');
  });

  it('tells the fortifying side, and only that side, of the secret +1 that changed nothing (SSR; ASLRB B23.9)', async () => {
    const { FORTIFIED_MODULE, fortifiedModule, redactState } = await import('@asl/rules');
    const { engine, state } = makeEngine({
      terrain: { yP5: { terrain: 'building-stone', buildingId: 'b-P5' } },
      extra: [fortifiedModule, testFire],
      scenario: { forces: [{ side: 'ge', units: [], setup: { kind: 'area', description: 'P', hexes: ['yP5'] } }], ssr: [{ module: FORTIFIED_MODULE, params: { side: 'ge', count: 1 } }] },
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
      // DR 6: final 9 and 10 are both blank on the 6 column.
      dice: [3, 3],
    });
    const t1 = act(engine, state, { type: 'fortify.designate', buildings: ['b-P5'] });
    const t2 = act(engine, t1.state, { type: 'test.fire', mode: 'prep', decl: { units: ['a1'], sw: [], target: 'yP5' } });
    const fireLine = (viewer: string | null, st = t2.state) => describeEvents(engine.env(st), t2.events, viewer).find((l) => /^[A-Z][\w ]* on P5: /.test(l.text))!;
    const own = fireLine('ge');
    expect(own.text).toContain('DR 3+3=6, DRM +3');
    expect(own.detail).toMatch(/\+1 Fortified Building \(kept secret: it changed no result\)/);
    expect(own.rows!.find((r) => r.k === 'DRM, all')!.mods!.join('\n')).toMatch(/\+1 Fortified Building \(kept secret/);
    // The attacker, a shared hotseat screen and a spectator are not told, whether reading the real state or their own view.
    for (const viewer of ['am', null]) {
      expect(JSON.stringify(fireLine(viewer))).not.toMatch(/Fortified/i);
      expect(JSON.stringify(fireLine(viewer, redactState(engine, t2.state, viewer)))).not.toMatch(/Fortified/i);
    }
  });
});

describe('SK3 log lines', () => {
  it("reports a vehicular MG malfunction as the vehicle's MG (its piece is never drawn)", async () => {
    const { sk2CoreModules, sk3CoreModules } = await import('@asl/rules');
    const { RU_VS_GE } = await import('../../../packages/rules/test/fixtures');
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      extra: [...sk2CoreModules, ...sk3CoreModules],
      startPhase: 'PFPh',
      dice: [6, 6],
      pieces: [
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yM8', tags: { vca: 0, ca: 0 } },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' },
      ],
    });
    const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['t34.cmg'], target: 'yM6' } });
    expect(t.state.pieces['t34.cmg']!.tags['malf']).toBe(true);
    const lines = describeEvents(engine.env(t.state), t.events).map((l) => l.text.trim());
    const malf = lines.find((l) => /malfunctions/.test(l));
    expect(malf).toMatch(/CMG malfunctions/);
    expect(malf).toMatch(/T-34|T34/);
  });
});

describe('SK2 log lines', () => {
  it('describes a Gun shot, its ROF, acquisition and a Direct Hit in words, naming the Gun', async () => {
    const { sk2CoreModules, GE_VS_BR: _ } = { ...(await import('@asl/rules')), GE_VS_BR: null };
    const { GE_VS_BR } = await import('../../../packages/rules/test/fixtures');
    const { engine, state } = makeEngine({
      scenario: GE_VS_BR,
      extra: sk2CoreModules,
      terrain: { yM5: { terrain: 'woods' } },
      // 3+1 = 4, +1 woods → 5 ≤ 8: a hit; the IFT DR 2+2 on the 12 column is a KIA.
      dice: [3, 1, 2, 2],
      pieces: [
        { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yK5' },
        { id: 'g75', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 1 } },
        { id: 'bc', def: 'br.228c', side: 'br', hex: 'yM5' },
        { id: 'g40', def: 'br.AA40L', side: 'br', heldBy: 'bc', tags: { ca: 0 } },
      ],
    });
    const map = (engine.statics as { map: { hex(id: string): { cube: { q: number; r: number; s: number } } | undefined } }).map;
    const { inCoveredArc, nearestSpine } = await import('@asl/rules');
    const ca = inCoveredArc(map.hex('yK5')!.cube, 1, map.hex('yM5')!.cube) ? undefined : nearestSpine(map.hex('yK5')!.cube, 1, map.hex('yM5')!.cube)!;
    const t = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'g75', target: 'yM5', targetType: 'ITT', ...(ca !== undefined ? { ca } : {}) } });
    const lines = describeEvents(engine.env(t.state), t.events).map((l) => l.text.trim());
    expect(lines.some((l) => /^German 75L AT Gun at M5 \(ITT, range 2\): TH 9, DR 1\+3=4 \+\d → \d: HIT$/.test(l))).toBe(true);
    expect(lines.some((l) => /German 75L AT Gun (keeps|loses) ROF/.test(l))).toBe(true);
    // The shot eliminated its only target: the counter waits in the hex (SK4 6.10 and ASLRB C6.5 do not count the
    // target's elimination among the ways Acquisition is lost; C6.51).
    expect(lines.some((l) => /acquires hex .*-1 Acquired Target counter placed/.test(l))).toBe(true);
    expect(lines.some((l) => /British 40L AA Gun destroyed \(Direct Hit \(KIA\)\)/.test(l))).toBe(true);
    expect(lines.join('\n')).not.toMatch(/\b(ge|br)\.\d/);
  });

  it('gives the To Hit line and the hit itself the Gun\'s LOS, from its hex, for the map', async () => {
    const { sk2CoreModules } = await import('@asl/rules');
    const { GE_VS_BR } = await import('../../../packages/rules/test/fixtures');
    const { engine, state } = makeEngine({
      scenario: GE_VS_BR,
      extra: sk2CoreModules,
      terrain: { yM5: { terrain: 'woods' } },
      dice: [3, 1, 2, 2],
      pieces: [
        { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yK5' },
        { id: 'g75', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 1 } },
        { id: 'bc', def: 'br.228c', side: 'br', hex: 'yM5' },
        { id: 'g40', def: 'br.AA40L', side: 'br', heldBy: 'bc', tags: { ca: 0 } },
      ],
    });
    const map = (engine.statics as { map: { hex(id: string): { cube: { q: number; r: number; s: number } } | undefined } }).map;
    const { inCoveredArc, nearestSpine } = await import('@asl/rules');
    const ca = inCoveredArc(map.hex('yK5')!.cube, 1, map.hex('yM5')!.cube) ? undefined : nearestSpine(map.hex('yK5')!.cube, 1, map.hex('yM5')!.cube)!;
    const t = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'g75', target: 'yM5', targetType: 'ITT', ...(ca !== undefined ? { ca } : {}) } });
    const shot = t.events.find((e) => e.type === 'sk2.ordnance.shot')!;
    expect((shot.payload as { from: string }).from).toBe('yK5');
    const lines = describeEvents(engine.env(t.state), t.events);
    const th = lines.find((l) => /^German 75L AT Gun at M5/.test(l.text))!;
    expect(th.los).toEqual({ from: ['yK5'], to: 'yM5' });
    const hit = lines.find((l) => /^[A-Z][\w ]* on M5: /.test(l.text))!;
    expect(hit.los).toEqual({ from: ['yK5'], to: 'yM5' });
    // A recording from before the events named the hex: the held Gun is placed where its crew stands.
    const old = t.events.map((e) => (e.type === 'sk2.ordnance.shot' || e.type === 'sk1.fire.attack' ? { ...e, payload: { ...(e.payload as object), from: undefined } } : e));
    const oldLines = describeEvents(engine.env(t.state), old);
    expect(oldLines.find((l) => /^German 75L AT Gun at M5/.test(l.text))!.los).toEqual({ from: ['yK5'], to: 'yM5' });
    expect(oldLines.find((l) => /^[A-Z][\w ]* on M5: /.test(l.text))!.los).toEqual({ from: ['yK5'], to: 'yM5' });
  });

  it('says a Defensive First Fire hit by Intensive Fire leaves no Residual FP, where no counter appears (SK4 3.3.5)', async () => {
    const { sk2CoreModules } = await import('@asl/rules');
    const { GE_VS_BR } = await import('../../../packages/rules/test/fixtures');
    const { engine, state } = makeEngine({
      scenario: GE_VS_BR,
      extra: sk2CoreModules,
      pieces: [
        { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yK5' },
        { id: 'g75', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 1 } },
      ],
    });
    const shot = (mode: string, outcome: string, intensive: boolean) => ({ seq: 1, type: 'sk2.ordnance.shot', payload: { weapon: 'g75', from: 'yK5', target: 'yM5', targetType: 'ITT', ammo: 'HE', range: 2, th: 8, dr: [2, 1], drm: 0, mode, outcome, intensive } });
    const rof = (why: string) => ({ seq: 2, type: 'sk2.ordnance.rof', payload: { weapon: 'g75', colored: 1, rof: 1, kept: false, why } });
    const rofLine = (events: unknown[]) => describeEvents(engine.env(state), events as never).map((l) => l.text.trim()).find((l) => /loses ROF/.test(l));
    expect(rofLine([shot('subsequentFirst', 'hit', true), rof('intensive')])).toBe('German 75L AT Gun loses ROF: Intensive Fire never retains ROF; no Residual FP (Intensive Fire leaves none)');
    // Prep Fire never leaves Residual FP, and a miss has nothing to leave: no word of it.
    expect(rofLine([shot('prep', 'hit', true), rof('intensive')])).toBe('German 75L AT Gun loses ROF: Intensive Fire never retains ROF');
    expect(rofLine([shot('first', 'miss', true), rof('intensive')])).toBe('German 75L AT Gun loses ROF: Intensive Fire never retains ROF');
  });
});

import { entryLossesModule, entryOrderDrModule } from '@asl/rules';

/** Test-only action: start the Rally Phase, as the turn module does. */
const testRph: RuleModule = {
  id: 'test.rph',
  install(r) {
    r.action<Action>({
      type: 'test.rph',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx) {
        ctx.emit('turn.phaseStarted', { phase: 'RPh', turn: ctx.state.turn, attacker: ctx.state.attacker });
      },
    });
  },
};

describe('game log: order of entry and losses on entry (SSR)', () => {
  it('says which turn each group enters on and which counters the losses dr replaced', () => {
    const enter = (turn: number) => ({ kind: 'enter' as const, turn, edge: 'S' });
    const { engine, state } = makeEngine({
      extra: [entryOrderDrModule, entryLossesModule, testRph],
      scenario: {
        firstSide: 'br',
        sides: [
          { side: 'br', name: 'Free French', nationality: 'br', elr: 5 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
        forces: [
          { id: 'a', group: 'Group A', side: 'br', units: [{ def: 'br.458', count: 2 }], setup: enter(1) },
          { id: 'b', group: 'Group B', side: 'br', units: [{ def: 'br.458', count: 2 }], setup: enter(2) },
        ],
        ssr: [
          { module: 'entry-order-dr', params: { side: 'br', rule: 'SSR 1', outcomes: [{ dr: [1, 4], turns: { a: 1, b: 2 } }, { dr: [5, 6], turns: { a: 2, b: 1 } }] } },
          { module: 'entry-losses', params: { side: 'br', forces: ['a', 'b'], from: 'br.458', to: 'br.457', rule: 'SSR 2' } },
        ],
      },
      pieces: [
        { id: 'a1', def: 'br.458', side: 'br', tags: { force: 0, entryTurn: 1, entryEdge: 'S' } },
        { id: 'b1', def: 'br.458', side: 'br', tags: { force: 1, entryTurn: 2, entryEdge: 'S' } },
        { id: 'b2', def: 'br.458', side: 'br', tags: { force: 1, entryTurn: 2, entryEdge: 'S' } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yH5' },
      ],
      dice: [6, 2],
    });
    const t = act(engine, state, { type: 'test.rph' });
    const lines = describeEvents(engine.env(t.state), t.events).map((l) => l.text.trim());
    expect(lines).toContain('SSR 1: Free French order of entry dr 6 → Group A enters on Turn 2; Group B enters on Turn 1');
    expect(lines).toContain('SSR 2: Group B losses dr 2 → 1× 4²-5-8 becomes 4²-5-7');
    expect(lines.some((l) => l.includes('↓'))).toBe(false);
  });
});

describe('phaseSections', () => {
  it('puts phases and entries oldest first, each entry opening on its first line, its results after it', () => {
    const l = (seq: number, kind: LogLine['kind'], text: string): LogLine => ({ seq, kind, text });
    const out = phaseSections([
      l(1, 'phase', 'Turn 5 — German Movement Phase'),
      l(2, 'fire', 'Defensive First Fire on R7: ...'),
      l(3, 'fire', '  German 5-4-8: no effect'),
      l(4, 'fire', 'FPF on R7: ...'),
      l(5, 'check', '  FPF NMC on firer American 3-3-7: ...'),
      l(6, 'phase', 'Turn 5 — German Defensive Fire Phase'),
    ]);
    expect(out.map((s) => s.head?.seq)).toEqual([1, 6]);
    expect(out[0]!.lines.map((x) => x.seq)).toEqual([2, 3, 4, 5]);
    expect(out[0]!.lines.filter((x) => x.opens).map((x) => x.seq)).toEqual([2, 4]);
  });

  it('gives each phase its own section, oldest first, and keeps a phase where nothing happened', () => {
    const l = (seq: number, kind: LogLine['kind'], text: string): LogLine => ({ seq, kind, text });
    const out = phaseSections([
      l(1, 'info', 'German secretly designated 2 fortified buildings (SSR)'),
      l(2, 'phase', 'Turn 1 — German Rally Phase'),
      l(3, 'phase', 'Turn 1 — German Prep Fire Phase'),
      l(4, 'fire', 'Prep Fire on R7: ...'),
      l(5, 'fire', '  American 6-6-6: no effect'),
    ]);
    expect(out.map((s) => s.head?.seq ?? null)).toEqual([null, 2, 3]);
    expect(out.map((s) => s.lines.map((x) => x.seq))).toEqual([[1], [], [4, 5]]);
  });
});

describe('provisional reinforcements', () => {
  it('reads an entry dr against what it needed, for both forms of the rule', () => {
    expect(entryRoll('Ad hoc shock group: entry dr (needs < 3)', 2)).toEqual({ force: 'Ad hoc shock group', need: '< 3', enters: true });
    expect(entryRoll('Ad hoc shock group: entry dr (needs < 3)', 3)).toMatchObject({ enters: false });
    expect(entryRoll('Battle group: entry dr (needs ≤ 2)', 2)).toMatchObject({ need: '≤ 2', enters: true });
    expect(entryRoll('Smoke placement dr', 2)).toBeNull();
  });

  it('logs each entry dr of a force that enters "on a dr < twice the Turn number", and whether it enters', () => {
    const sc = PLAYABLE_SCENARIOS.find((s) => s.id === 'lma-7')!;
    const outcomes = new Set<boolean>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const { engine, state } = newGame(sc, seed, { los: 'grid' });
      let s: GameState = state;
      for (let i = 0; i < 40; i++) {
        const d = engine.currentDecision(s)!;
        const acts = engine.legalActions(s, d.owner);
        const t = engine.submit(s, acts.find((x) => x.type === 'endPhase') ?? acts.find((x) => /setup|pass|done/i.test(x.type)) ?? acts[0]!);
        const roll = t.events.find((e) => e.type === 'dice.rolled' && / entry dr /.test((e.payload as { label: string }).label));
        s = t.state;
        if (!roll) continue;
        const line = describeEvents(engine.env(s), t.events).find((l) => l.text.includes('entry dr'))!;
        const due = Object.values(s.pieces).some((p) => p.tags['entryRoll'] === 'drBelowTurnTimes' && p.tags['entryTurn'] === s.turn);
        expect(line.text).toBe(`Reinforcements: entry dr ${(roll.payload as { dice: number[] }).dice[0]} (needs < ${2 * s.turn}) → ${due ? 'enters this turn' : 'does not enter this turn'}`);
        outcomes.add(due);
        break;
      }
    }
    // The seeds cover a roll that brings the force on and one that does not.
    expect([...outcomes].sort()).toEqual([false, true]);
  });
});

describe('rout steps in the log', () => {
  const setup = (g1 = 'yP5') =>
    makeEngine({
      startPhase: 'RtPh',
      terrain: { yL5: { terrain: 'woods' } },
      // The Interdiction NMC in M5: DR 3, passed.
      dice: [2, 1],
      pieces: [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: g1 },
      ],
    });
  const step = (engine: ReturnType<typeof setup>['engine'], s: GameState, to: string, lowCrawl = false) =>
    act(engine, s, engine.legalActions(s, 'am').find((a) => a.type === 'rout.step' && a['to'] === to && !!a['lowCrawl'] === lowCrawl)!);
  const lines = (engine: ReturnType<typeof setup>['engine'], t: { state: GameState; events: Parameters<typeof describeEvents>[1] }) => describeEvents(engine.env(t.state), t.events).filter((l) => l.kind !== 'phase').map((l) => l.text);

  it('says of each hex whether it was a Low Crawl, and whether it drew Interdiction or why not (SK1 3.6)', () => {
    const { engine, state } = setup();
    const t1 = step(engine, state, 'yM5');
    expect(lines(engine, t1)).toEqual(['Rout: American 7²-4-7 to M5 · Interdiction by German 4¹-6-7', expect.stringMatching(/^ {2}Interdiction: American 7²-4-7 entering M5 — NMC, DR 1\+2=3 vs broken morale 7 → passed$/)]);
    expect(lines(engine, step(engine, t1.state, 'yL5'))).toEqual(['Rout: American 7²-4-7 to L5 · no Interdiction (not Open Ground)']);
    expect(lines(engine, step(engine, state, 'yM5', true))).toEqual(['Low Crawl: American 7²-4-7 to M5 · no Interdiction (Low Crawl)']);
    const far = setup('yA1');
    expect(lines(far.engine, step(far.engine, far.state, 'yO5'))).toEqual(['Rout: American 7²-4-7 to O5 · no Interdiction (no enemy able to interdict)']);
  });
});

describe('fortification counters in the log (full ASL A12.33, B28.45, B28.47)', () => {
  /** The test bed with its counters down and the Russians set up: the placement and the Secret dr events among the log. */
  function placed() {
    const g = newGame(ASL_TESTBED_SCENARIO, 'describe-forts');
    let state = g.state;
    // The Secret dr is rolled as the game is created, before any action.
    const events: unknown[] = [...g.events];
    for (const a of fixtureActions(g.engine, g.state, 'fort-placed')) {
      const t = g.engine.submit(state, a);
      state = t.state;
      events.push(...t.events);
    }
    return { env: g.engine.env(state), events: events as never };
  }
  it("the other side reads of the open counters only, the Known and Dummy minefields alike and without strength, and never of the Secret dr", () => {
    const { env, events } = placed();
    const german = describeEvents(env, events, 'ge').map((l) => l.text).filter((t) => /fortification|Minefield|minefield|Dummy/i.test(t));
    expect(german).toHaveLength(1);
    const line = german[0]!;
    expect(line).toMatch(/placed 11 fortification counters/);
    for (const open of ['trench O7', 'trench P6', 'Wire P9', 'minefield N9', 'minefield N10', 'foxhole 1S O10']) expect(line).toContain(open);
    expect(line).toMatch(/5 hidden or recorded/);
    for (const secret of ['O6', 'O4', 'P10', 'O9', 'O3', 'Dummy', 'Known', 'A-P', 'A-T', 'Secret dr', 'hidden)']) expect(line, secret).not.toContain(secret);
  });
  it('a HE KIA Breach of an unrevealed fortified Location is told to its owner only, and only where it Breached (B23.911, B23.9221)', () => {
    const { env } = placed();
    const breach = { type: 'asl.breach.he', payload: { loc: 'uP3', toward: 'uQ3', breached: true }, seq: 9002 };
    const none = { type: 'asl.breach.he', payload: { loc: 'uP3', toward: 'uQ3', breached: false }, seq: 9003 };
    const text = (viewer: string) => describeEvents(env, [breach, none] as never, viewer).map((l) => l.text).join('\n');
    expect(text('ge')).toBe('');
    expect(text('ru')).toMatch(/Breach: the P3\/Q3 hexside is open \(a HE KIA\)/);
    expect(text('ru').match(/Breach/g)).toHaveLength(1);
  });
  it('a DC Breach attempt reads alike short of a Breach; a Breach DR against a Location that is not fortified says so (B23.9221)', () => {
    const { env } = placed();
    const base = { dc: 'x', loc: 'uP3', toward: 'uQ3', dr: [5, 5], drm: 4, result: 'PTC', breached: false, malfunctioned: false };
    const line = (payload: Record<string, unknown>) => describeEvents(env, [{ type: 'asl.breach.attempt', payload, seq: 9004 }] as never, 'ge').map((l) => l.text).join('\n');
    expect(line(base)).toMatch(/Breach attempt on the P3\/Q3 hexside: DR .* \+4 — PTC: the wall holds/);
    expect(line({ ...base, dr: [3, 3], result: 'NMC', unfortified: true })).toMatch(/no Breach: P3 is not a Fortified Building Location, and the DC attacks only as Area Fire \(ASLRB B23.9221\)/);
  });
  it('a move beneath a hidden foxhole is told to its owner only (A12.33)', () => {
    const { env } = placed();
    const ru = Object.values(env.state.pieces).find((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.loc.hex === 'uO6')!;
    const move = { type: 'asl.entrench.move', payload: { units: [ru.id], hex: 'uO6', beneath: true, mf: 0, phase: 'MPh' }, seq: 9001 };
    expect(describeEvents(env, [move] as never, 'ge')).toEqual([]);
    expect(describeEvents(env, [move] as never, 'ru').map((l) => l.text).join('\n')).toMatch(/go beneath the entrenchment in O6/);
  });
  it('a secret roll is never taken for another side’s DR in the log', () => {
    const { env } = placed();
    const roll = { type: 'dice.rolled', payload: { label: 'ru: test', dice: [3, 4], secret: 'ru' }, seq: 9001 };
    const unit = Object.values(env.state.pieces).find((p) => p.side === 'ru' && p.loc.kind === 'hex')!.id;
    const nmc = { type: 'ssr.onceDr.nmc', payload: { unit, dr: 7, final: 7, morale: 7, failed: false, rule: 'SSR' }, seq: 9002 };
    const line = (viewer: string) => describeEvents(env, [roll, nmc] as never, viewer).find((l) => l.text.includes('NMC'))!.text;
    expect(line('ru')).toContain('DR 4+3=7');
    expect(line('ge')).toContain('DR 7 ');
  });
  it('the 0-MF moves out of and back beneath a hidden foxhole are in the owner\'s log only (A12.33)', () => {
    const g = newGame(ASL_TESTBED_SCENARIO, 'describe-foxhole');
    let state = g.state;
    const events: unknown[] = [...g.events];
    const submit = (a: Record<string, unknown>) => {
      const d = g.engine.currentDecision(state)!;
      const t = g.engine.submit(state, { ...a, side: d.owner, decisionId: d.id } as never);
      state = t.state;
      events.push(...t.events);
    };
    for (const a of fixtureActions(g.engine, g.state, 'foxhole-hidden')) submit(a);
    submit({ type: 'endPhase' });
    const sq = Object.values(state.pieces).find((p) => p.loc.kind === 'hex' && p.loc.hex === 'uC2')!.id;
    submit({ type: 'move.start', units: [sq] });
    submit({ type: 'move.entrenchment', beneath: false });
    submit({ type: 'move.entrenchment', beneath: true });
    const env = g.engine.env(state);
    const lines = (viewer: string) => describeEvents(env, events as never, viewer).map((l) => l.text).filter((t) => /entrenchment|foxhole/i.test(t));
    expect(lines('ge')).toEqual([]);
    expect(lines('ru').filter((t) => /climb out of|go beneath/.test(t))).toHaveLength(2);
  });
  it('the owner reads every counter, its strength and the Secret dr', () => {
    const { env, events } = placed();
    const russian = describeEvents(env, events, 'ru').map((l) => l.text);
    const line = russian.find((t) => /Russian placed:/.test(t))!;
    for (const s of ['foxhole 2S O6 (hidden)', 'minefield (A-P 8 + A-T 1) P10 (recorded)', 'Known minefield (A-P 6) N9', 'Dummy minefield N10', 'roadblock O9 (hidden)', 'pillbox 1+3+5 O3 (hidden)', 'Wire O4 (hidden)']) expect(line, s).toContain(s);
    expect(russian.some((t) => /Dummy Minefield Secret dr/.test(t))).toBe(true);
  });
  it('an Acquired Target counter coming off is logged, with the cause when its possessor fired its own FP (SK4 6.10, ASLRB C6.5)', () => {
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      pieces: [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yK5' },
        { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'sq' },
      ],
    });
    const env = engine.env(state);
    // The log from the game's start: the counter was placed first.
    const placed = { seq: 1, type: 'piece.tagged', payload: { id: 'mtr', tags: { acq: 'ATT', acqHex: 'yK6', acqUnits: '', acqLevel: 1 } } };
    const fire = { seq: 2, type: 'sk1.fire.attack', payload: { attack: { mode: 'prep', target: 'yK8', parts: ['sq'] }, from: ['yK5'], fp: 4, column: 4, dr: [5, 4], drm: 0, explain: [] } };
    const lost = (seq: number) => ({ seq, type: 'piece.tagged', payload: { id: 'mtr', tags: { acq: null, acqHex: null, acqUnits: null, acqLevel: null } } });
    const text = (events: unknown[]) => describeEvents(env, events as never).map((l) => l.text);
    const lines = text([placed, fire, lost(3)]).filter((t) => /Acquired Target/.test(t) && !/acquires/.test(t));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/◎ .+ loses its Acquired Target counter \(its possessor fired its own FP, SK4 6\.10\)$/);
    expect(text([lost(2)])[0]).toMatch(/loses its Acquired Target counter$/);
    // A shot at a new target clears the old counter and places a new one: only the new one is logged.
    const reacquired = { seq: 3, type: 'piece.tagged', payload: { id: 'mtr', tags: { acq: 'ATT', acqHex: 'yK8', acqUnits: '', acqLevel: 1 } } };
    expect(text([lost(2), reacquired]).some((t) => /loses its Acquired Target/.test(t))).toBe(false);
  });
});

describe('concealment in the log (SK4 8.3)', () => {
  it('the enemy reads of a "?" going down, but not of one over units still hidden (SK2 HIP; ASLRB A12.3): no line names their hex', () => {
    const ssr = [
      { module: 'concealment', params: {}, text: 'Concealment is in effect (SK4 8.3)' },
      { module: 'hidden-units', params: { side: 'ru', notOpenGround: true, rule: 'SSR' }, text: 'SSR' },
    ];
    const { engine, state } = makeEngine({
      scenario: { ...RU_VS_GE, ssr },
      extra: [...sk2CoreModules, ...sk3CoreModules, concealmentModule, hiddenUnitsModule],
      terrain: { yK5: { terrain: 'building-stone', buildingId: 'b-K5' }, yM5: { terrain: 'building-stone', buildingId: 'b-M5' } },
      pieces: [
        { id: 'h', def: 'ru.447', side: 'ru', hex: 'yM5', tags: { hip: true, concealed: true } },
        { id: 'c', def: 'ru.447', side: 'ru', hex: 'yK5', tags: { concealed: true } },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'yK9' },
      ],
    });
    const events = [
      { seq: 1, type: 'sk4.concealment.gained', payload: { units: ['h'], hex: 'yM5', side: 'ru', reason: 'setup' } },
      { seq: 2, type: 'sk4.concealment.gained', payload: { units: ['c'], hex: 'yK5', side: 'ru', reason: 'setup' } },
    ];
    const lines = (viewer: string | null) => describeEvents(engine.env(state), events, viewer).map((l) => l.text);
    for (const viewer of ['ge', null]) {
      expect(lines(viewer).filter((t) => /M5/.test(t))).toEqual([]);
      expect(lines(viewer).filter((t) => /concealment counter in .*K5/.test(t))).toHaveLength(1);
    }
    expect(lines('ru').filter((t) => /M5/.test(t))).toHaveLength(1);
  });

  it('the owner reads why a hidden unit came out beneath a "?" (ASLRB A12.31) and why the act then cost it (A12.14)', () => {
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      extra: [...sk2CoreModules, ...sk3CoreModules, concealmentModule, hiddenUnitsModule],
      pieces: [{ id: 'c', def: 'ru.447', side: 'ru', hex: 'yK5', tags: { concealed: true } }],
    });
    const events = [
      { seq: 1, type: 'sk4.concealment.gained', payload: { units: ['c'], hex: 'yK5', side: 'ru', reason: 'comeOut' } },
      { seq: 2, type: 'sk4.concealment.gained', payload: { units: ['c'], hex: 'yK5', side: 'ru', reason: 'hipAct' } },
      { seq: 3, type: 'sk4.concealment.lost', payload: { units: ['c'], hex: 'yK5', side: 'ru', reason: 'opportunity' } },
    ];
    const lines = describeEvents(engine.env(state), events, 'ru').map((l) => l.text);
    expect(lines[0]).toMatch(/came out beneath a "\?" \(ASLRB A12\.31\)/);
    expect(lines[1]).toMatch(/beneath a "\?" to act \(ASLRB A12\.31, A12\.14\)/);
    expect(lines[2]).toMatch(/designated an Opportunity Firer in a Good Order enemy's LOS \(ASLRB A12\.14\)/);
  });

  it('a hidden squad Reduced other than by an attack: placed on the board concealed, then the Reduction costs it (ASLRB A12.14)', () => {
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      extra: [...sk2CoreModules, ...sk3CoreModules, concealmentModule, hiddenUnitsModule],
      pieces: [{ id: 'c', def: 'ru.447', side: 'ru', hex: 'yK5', tags: { concealed: true } }],
    });
    const lines = describeEvents(engine.env(state), [{ seq: 1, type: 'sk4.concealment.lost', payload: { units: ['c'], hex: 'yK5', side: 'ru', reason: 'reduced' } }] as never, 'ru').map((l) => l.text);
    expect(lines[0]).toMatch(/suffered Casualty Reduction \(ASLRB A12\.14\)/);
  });
  it('every cause of the vehicle row reads with its Case (ASLRB A12.2, A12.121)', () => {
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      extra: [...sk2CoreModules, ...sk3CoreModules, concealmentModule, hiddenUnitsModule],
      pieces: [{ id: 'c', def: 'ru.447', side: 'ru', hex: 'yK5', tags: { concealed: true } }],
    });
    const reasons: [string, RegExp][] = [
      ['caseH', /out of Concealment Terrain in a Good Order enemy's LOS \(ASLRB A12\.2, Case H\)/],
      ['motion', /in Motion in a Good Order enemy's LOS \(ASLRB A12\.2, Case B\)/],
      ['vehicleHit', /hit by ordnance .*Case A\)/],
      ['immobilized', /Immobilized by A-T mines .*Case A\)/],
      ['smokeDispenser', /fired its Smoke Dispenser .*Case B\)/],
      ['wreck', /a wreck has no crew \(ASLRB A12\.1\)/],
      ['pushed', /pushed its Gun .*Case A\)/],
    ];
    for (const [reason, re] of reasons) {
      const lines = describeEvents(engine.env(state), [{ seq: 1, type: 'sk4.concealment.lost', payload: { units: ['c'], hex: 'yK5', side: 'ru', reason } }] as never, 'ru').map((l) => l.text);
      expect(lines[0], reason).toMatch(re);
    }
  });
  it('a hidden unit revealed by an entering vehicle\'s PAATC, voluntarily or by failing it, reads with A12.41', () => {
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      extra: [...sk2CoreModules, ...sk3CoreModules, concealmentModule, hiddenUnitsModule],
      pieces: [{ id: 'c', def: 'ru.447', side: 'ru', hex: 'yK5' }],
    });
    const reasons: [string, RegExp][] = [
      ['voluntary', /revealed rather than take the PAATC .*\(ASLRB A12\.41, A12\.3\)/],
      ['paatc', /failed the PAATC .*pinned \(ASLRB A12\.41, A12\.3\)/],
    ];
    for (const [reason, re] of reasons) {
      const lines = describeEvents(engine.env(state), [{ seq: 1, type: 'sk2.hip.unitRevealed', payload: { unit: 'c', hex: 'yK5', reason } }] as never, 'ru').map((l) => l.text);
      expect(lines[0], reason).toMatch(re);
    }
  });
  it('a router made to rout on by an enemy unit made Known as its rout ended reads with A10.533 and A12.32', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, extra: [...sk2CoreModules, ...sk3CoreModules, concealmentModule, hiddenUnitsModule], pieces: [{ id: 'c', def: 'ru.447', side: 'ru', hex: 'yK5' }] });
    const ev = { seq: 1, type: 'sk1.rout.state', payload: { state: { side: 'ru', mustRout: [], done: [] }, reopened: { unit: 'c', loc: 'yK5' } } };
    const lines = describeEvents(engine.env(state), [ev] as never, 'ge').map((l) => l.text);
    expect(lines).toEqual([expect.stringMatching(/must rout on with the MF it has left \(ASLRB A10\.533, A12\.32, A10\.51\)/)]);
  });
});

describe('ROF lost to a Final Fire counter', () => {
  it('names the Final Fire counter as the reason, and never says the weapon may fire again (SK4 1.2.4.1)', () => {
    const { engine, state } = makeEngine({ scenario: RU_VS_GE, pieces: [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' }, { id: 'gMMG', def: 'ge.MMG', side: 'ge', heldBy: 'g1' }] });
    const lines = describeEvents(engine.env(state), [{ seq: 1, type: 'sk1.fire.rof', payload: { colored: 1, kept: [], lost: [{ sw: 'gMMG', rof: 2, why: 'final' }] } }] as never).map((l) => l.text.trim());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/loses ROF: it or its manning unit is marked Final Fire by Subsequent First Fire or FPF, so it may not fire again \(SK4 1\.2\.4\.1\)$/);
    expect(lines[0]).not.toMatch(/may fire again this phase/);
  });
});

describe('a Fire Group\'s FP modifiers in its toast (SK1 3.5; ASLRB A7.36)', () => {
  it('three squads\' Assault Fire reads "+3 Assault Fire (3 units)", not one "+1"', () => {
    const one = [{ label: '½ Advancing Fire' }, { label: '+1 Assault Fire' }];
    const p = { fpExplain: one, fpParts: [{ piece: 'a', base: 4, fp: 3, explain: one }, { piece: 'b', base: 4, fp: 3, explain: one }, { piece: 'c', base: 4, fp: 3, explain: one }] };
    expect(fpSummary(p)).toEqual(['½ Advancing Fire (3 units)', '+3 Assault Fire (3 units)']);
    // One firer: its own list.
    expect(fpSummary({ fpExplain: one })).toEqual(['½ Advancing Fire', '+1 Assault Fire']);
  });
});
