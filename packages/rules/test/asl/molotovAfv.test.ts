import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, hiddenUnitsModule, piecesModule, statics, turnModule } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { panzerfaustModule } from '../../src/sk3/panzerfaust';
import { FT_HIDDEN_VEHICLE } from '../../src/asl/flamethrower';
import { MOL_USED } from '../../src/asl/molotov';
import { flamesAt } from '../../src/asl/fire';
import { simpleDeclarations } from '../../src/sk1/fire';
import { seatStream } from './helpers';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * A Molotov Cocktail against an AFV (ASLRB A22.612; C7.34, C7.344, C7.21, C7.22, C7.5, C7.6, C3.9, D3.2, D.8A, D.8B): the
 * predesignated AFV, one DR as its To Kill DR, the Specific Collateral Attack on its Vulnerable PRC and the IFT attack on the
 * rest of the Location, the failed check, the coloured dr, Residual FP.
 */
const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const MOL_SSR = (side = 'ru') => ({ module: 'molotov', params: { side }, text: 'MOL capability (A22.6)' });
const ev = (r: { events: { type: string; payload: unknown }[] }, type: string) => r.events.filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);
const sq = (id = 'r', hex = 'yM7', tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def: 'ru.447', side: 'ru', hex, tags });
/** A PzKpfw IVF2 whose hull and turret face hexspine 0: from yM7 it shows its rear (as the FT tests read the T-34 there). */
const pz = (hex = 'yM6', tags: PieceSpec['tags'] = {}, def = 'ge.pzivf2'): PieceSpec => ({ id: 'pz', def, side: 'ge', hex, tags: { vca: 0, ca: 0, ...tags } });
const ge = (hex = 'yM6', id = 'g'): PieceSpec => ({ id, def: 'ge.467', side: 'ge', hex });
const game = (o: { pieces: PieceSpec[]; dice?: number[]; terrain?: Record<string, Record<string, unknown>>; ssr?: unknown[]; modules?: RuleModule[]; phase?: string; first?: string; counters?: Record<string, unknown> }) =>
  makeEngine({
    terrain: (o.terrain ?? {}) as never,
    pieces: o.pieces,
    scenario: { ...RU_VS_GE, firstSide: o.first ?? 'ru', ssr: (o.ssr ?? [MOL_SSR()]) as never },
    modules: o.modules ?? ASL,
    startPhase: o.phase ?? 'PFPh',
    ...(o.counters ? { counters: o.counters as never } : {}),
    dice: [...(o.dice ?? []), ...Array(40).fill(4)],
  });
const fire = (engine: Engine, s: GameState, decl: Record<string, unknown>) => act(engine, s, { type: 'fire', decl: { units: [], sw: [], target: 'yM6', ...decl } });
const illegal = (engine: Engine, s: GameState, decl: Record<string, unknown>, mode = 'prep', side = 'ru') =>
  engine.env(s).query('fire.illegal', { decl: { units: [], sw: [], target: 'yM6', ...decl } as never, mode: mode as never, side }, null);

describe('A22.612: the AFV must be predesignated; a MOL attack may, with its Fire Group', () => {
  it('a MOL attack names the AFV; the Starter Kit still allows a lone FT only; a possible hidden vehicle and an unarmored one refused', () => {
    const { engine, state } = game({ pieces: [sq(), sq('r2'), pz()] });
    expect(illegal(engine, state, { units: ['r', 'r2'], mol: 'r', vsVehicle: 'pz' })).toBeNull();
    expect(illegal(engine, state, { units: ['r'], vsVehicle: 'pz' })).toBe('Only a Flamethrower attack may predesignate a vehicle');
    expect(illegal(engine, state, { units: ['r'], mol: 'r', vsVehicle: FT_HIDDEN_VEHICLE })).not.toBeNull();
    const truck = game({ pieces: [sq(), { id: 'pz', def: 'ge.truck', side: 'ge', hex: 'yM6' }] });
    expect(illegal(truck.engine, truck.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' })).toBe('A MOL predesignates an armored target: an unarmored vehicle is attacked on the IFT (ASLRB A22.612, A7.308)');
    const sk = game({ pieces: [sq(), pz()], modules: SK });
    expect(illegal(sk.engine, sk.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' })).toMatch(/Starter Kit/);
  });

  it('vs the AFV the MOL Check takes no "+1 vs non-AFV": a squad needs dr ≤ 3, a SMC ≤ 1', () => {
    const { engine, state } = game({ pieces: [sq(), { id: 'l', def: 'ru.L81', side: 'ru', hex: 'yM7' }, pz()], dice: [3, 6, 5] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.check')[0]).toMatchObject({ dr: 3, drm: 0, final: 3, passed: true });
    expect(illegal(engine, state, { mol: 'l', vsVehicle: 'pz' })).toBeNull();
  });
});

describe('A22.612, C7.34, C7.344: one DR is the MOL To Kill DR (Basic TK# 6), no AF, no DRM', () => {
  it('below the Final TK#: a burning wreck; the squad beside it attacked on the IFT with the Small Arms FP only (4 × 2 = 8)', () => {
    // MOL Check 1; DR 3,2 = 5: the turret (coloured < white), the rear from yM7: TK 6 +1 Case A = 7.
    const { engine, state } = game({ pieces: [sq(), pz(), ge()], dice: [1, 3, 2] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    const tk = ev(r, 'sk3.toKill')[0]!;
    expect(tk).toMatchObject({ weapon: 'r', target: 'pz', ammo: 'MOL', af: 0, tk: 6, finalTk: 7, dr: [3, 2], result: 'kill', facing: 'rear', location: 'turret' });
    expect(JSON.stringify(tk['explain'])).toContain('+1 rear Target Facing (ASLRB C7.21)');
    expect(r.state.pieces['pz']!.tags['wreck']).toBe(true);
    expect(JSON.stringify(ev(r, 'sk3.vehicle.wrecked'))).toContain('burning wreck');
    const atk = ev(r, 'sk1.fire.attack')[0]!;
    expect(atk).toMatchObject({ fp: 8, column: 8, attack: { parts: ['r'], mol: 'r' } });
    expect(JSON.stringify(atk['fpExplain'])).not.toContain('MOL');
    expect(ev(r, 'sk1.fire.result').map((x) => x['unit'])).toEqual(['g']);
    // The MOL is the squad's SW use (A22.611).
    expect(r.state.pieces['r']!.tags['firedSw']).toBe(true);
    expect(r.state.pieces['r']!.tags[MOL_USED]).toBe(true);
  });

  it('equal to the Final TK#: eliminated (C7.5); above it: no effect', () => {
    const eq = game({ pieces: [sq(), pz()], dice: [1, 4, 3] });
    const a = fire(eq.engine, eq.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(a, 'sk3.toKill')[0]).toMatchObject({ finalTk: 7, result: 'kill' });
    expect(JSON.stringify(ev(a, 'sk3.vehicle.wrecked'))).toContain('eliminated, ASLRB C7.5');
    const over = game({ pieces: [sq(), pz()], dice: [1, 5, 3] });
    const b = fire(over.engine, over.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(b, 'sk3.toKill')[0]).toMatchObject({ finalTk: 7, result: 'none' });
    expect(b.state.pieces['pz']!.tags['wreck']).toBeUndefined();
  });

  it('+1 CE or +2 OT, never both (A22.612, C7.344); the facing from the TK DR (Q&A to A22.34, A22.612 & C3.9)', () => {
    // From yM5 the PzKpfw facing hexspine 0 is hit in front: no Case A.
    const ce = game({ pieces: [sq('r', 'yM5'), pz('yM6', { ce: true })], dice: [1, 6, 5] });
    const a = fire(ce.engine, ce.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(a, 'sk3.toKill')[0]).toMatchObject({ facing: 'front', finalTk: 7 });
    expect(JSON.stringify(ev(a, 'sk3.toKill')[0]!['explain'])).toContain('+1 Crew Exposed');
    const ot = game({ pieces: [sq('r', 'yM5'), pz('yM6', { ce: true }, 'ge.otv')], dice: [1, 6, 5] });
    const b = fire(ot.engine, ot.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(b, 'sk3.toKill')[0]).toMatchObject({ finalTk: 8 });
    expect(JSON.stringify(ev(b, 'sk3.toKill')[0]!['explain'])).not.toContain('Crew Exposed');
  });

  it('the Basic TK# -2 vs a moving vehicle (A22.612, C.8), not once it is immobilized (Q&A to A22.612, C.8 & C6.1)', () => {
    const moving = game({ pieces: [sq('r', 'yM5'), pz('yM6', { motion: true })], dice: [1, 6, 5] });
    const a = fire(moving.engine, moving.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(a, 'sk3.toKill')[0]).toMatchObject({ finalTk: 4 });
    const stuck = game({ pieces: [sq('r', 'yM5'), pz('yM6', { motion: true, immob: true })], dice: [1, 6, 5] });
    const b = fire(stuck.engine, stuck.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(b, 'sk3.toKill')[0]).toMatchObject({ finalTk: 6 });
  });

  it('from the same hex a rear hit (A22.612, D3.2); Case B: +1 from a level higher, +2 vs OT (C7.22)', () => {
    const same = game({ pieces: [sq('r', 'yM6'), pz('yM6')], dice: [1, 6, 5] });
    const a = fire(same.engine, same.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(a, 'sk3.toKill')[0]).toMatchObject({ facing: 'rear', finalTk: 7 });
    const high = game({ pieces: [sq('r', 'yM5'), pz('yM6')], terrain: { yM5: { terrain: 'open', elevation: 1 } }, dice: [1, 6, 5] });
    const b = fire(high.engine, high.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(b, 'sk3.toKill')[0]).toMatchObject({ finalTk: 7 });
    expect(JSON.stringify(ev(b, 'sk3.toKill')[0]!['explain'])).toContain('+1 elevation advantage (ASLRB C7.22)');
    const highOt = game({ pieces: [sq('r', 'yM5'), pz('yM6', {}, 'ge.otv')], terrain: { yM5: { terrain: 'open', elevation: 1 } }, dice: [1, 6, 5] });
    expect(ev(fire(highOt.engine, highOt.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' }), 'sk3.toKill')[0]).toMatchObject({ finalTk: 10 });
  });

  it('no DRM to the MOL TK DR: a directing leader, a Hindrance and CX change nothing (A22.62; Q&A to A22.34 & A22.612)', () => {
    const { engine, state } = game({ pieces: [sq('r', 'yM5', { cx: true }), { id: 'l', def: 'ru.L91', side: 'ru', hex: 'yM5' }, pz('yM6')], dice: [1, 4, 4] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz', directors: ['l'] });
    // CX +1 on the check: dr 1 + 1 = 2. TK 6, DR 8: no effect, no DRM on it.
    expect(ev(r, 'asl.mol.check')[0]).toMatchObject({ drm: 1, passed: true });
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ finalTk: 6, dr: [4, 4], result: 'none' });
    expect(ev(r, 'sk3.toKill')[0]!['drm']).toBeUndefined();
  });
});

describe('A22.612, D.8A: the same DR is a Specific Collateral Attack on the Vulnerable PRC (Small Arms FP + the MOL\'s 4)', () => {
  it('a CE crew: 8 + 8 + 4 = 20 FP, only the CE DRM; none after a kill', () => {
    // TK 6 +1 CE +1 rear = 8; DR 4,5 = 9: no effect. Collateral on the 20 column with +2 CE: 11.
    const { engine, state } = game({ pieces: [sq(), sq('r2'), pz('yM6', { ce: true })], dice: [1, 4, 5] });
    const r = fire(engine, state, { units: ['r', 'r2'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ finalTk: 8, result: 'none' });
    expect(ev(r, 'sk3.collateral')[0]).toMatchObject({ weapon: 'r', target: 'pz', column: 20, dr: [4, 5], drm: 2, result: { kind: 'NMC' } });
    // Nobody else is in the Location: the IFT attack has no target, its FP halved for Residual FP (Q&A to A22.612 Q4).
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 8 });
    expect(JSON.stringify(ev(r, 'sk1.fire.attack')[0]!['fpExplain'])).toContain('no non-armored unit attacked beside the AFV');
    const kill = game({ pieces: [sq(), pz('yM6', { ce: true })], dice: [1, 3, 3] });
    expect(ev(fire(kill.engine, kill.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' }), 'sk3.collateral')).toEqual([]);
  });

  it('a BU crew takes nothing; a BU Open-Topped crew is vulnerable from its own hex (A7.211)', () => {
    const bu = game({ pieces: [sq(), pz()], dice: [1, 6, 5] });
    expect(ev(fire(bu.engine, bu.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' }), 'sk3.collateral')).toEqual([]);
    // TPBF from the OT AFV's hex: TK 6 +2 OT +1 rear = 9, DR 6,4 = 10: no effect; 4 × 3 + 4 = 16 on the crew.
    const ot = game({ pieces: [sq('r', 'yM6'), pz('yM6', {}, 'ge.otv')], dice: [1, 6, 4] });
    const r = fire(ot.engine, ot.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'sk3.collateral')[0]).toMatchObject({ column: 16, drm: 2 });
  });
});

describe('A22.612: a failed check; the coloured dr', () => {
  it('a failed check: the IFT attack without the 4 on every non-armored unit there, the CE crew included (the EX; Q&A to A22.612, D5.3 & D7)', () => {
    const { engine, state } = game({ pieces: [sq(), pz('yM6', { ce: true }), ge()], dice: [4, 3, 2] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.check')[0]).toMatchObject({ passed: false });
    expect(ev(r, 'sk3.toKill')).toEqual([]);
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 8, column: 8 });
    expect(ev(r, 'sk1.fire.result').map((x) => x['unit']).sort()).toEqual(['g', 'pz']);
    expect(r.state.pieces['r']!.tags['firedSw']).toBe(true);
  });

  it('a coloured 6 negates the To Kill attempt and the Collateral (Q&A to A22.612): the thrower breaks, the FG attacks the others', () => {
    const { engine, state } = game({ pieces: [sq(), sq('r2'), pz('yM6', { ce: true }), ge()], dice: [1, 1, 6] });
    const r = fire(engine, state, { units: ['r', 'r2'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.tkNegated')[0]).toEqual({ thrower: 'r', target: 'yM6' });
    expect(ev(r, 'sk3.toKill')).toEqual([]);
    expect(ev(r, 'sk3.collateral')).toEqual([]);
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 8 });
    expect(r.state.pieces['r']!.tags['broken']).toBe(true);
    expect(ev(r, 'sk1.fire.result').map((x) => x['unit'])).toEqual(['g']);
  });

  it('a coloured 1: a Flame in the AFV\'s burnable Location as well as the To Kill (Q&A to A22.612 Q5)', () => {
    const { engine, state } = game({ pieces: [sq(), pz()], terrain: { yM6: { terrain: 'woods' } }, dice: [1, 5, 1] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ result: 'kill' });
    expect(flamesAt(engine.env(r.state), 'yM6')).toHaveLength(1);
  });
});

describe('A22.611 by unit type vs an AFV: a HS or SMC throws alone', () => {
  it('a HS: the MOL alone, no IFT attack (no Small Arms FP), the To Kill all the same', () => {
    const { engine, state } = game({ pieces: [{ id: 'h', def: 'ru.247', side: 'ru', hex: 'yM7' }, pz()], dice: [1, 3, 2] });
    const r = fire(engine, state, { mol: 'h', vsVehicle: 'pz' });
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ fp: 0, column: null, attack: { parts: [], mol: 'h' } });
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ weapon: 'h', result: 'kill' });
    expect(r.state.pieces['h']!.tags['ownFpForfeit']).toBe(true);
  });

  it('a SMC: needs dr ≤ 1; he attacks alone, his Location\'s squad not made to join (the SMC exemption); fails on a 2', () => {
    const pieces = [sq(), { id: 'l', def: 'ru.L81', side: 'ru', hex: 'yM7' }, pz()];
    const a = game({ pieces, dice: [1, 3, 2] });
    expect(illegal(a.engine, a.state, { mol: 'l', vsVehicle: 'pz' })).toBeNull();
    const r = fire(a.engine, a.state, { mol: 'l', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.check')[0]).toMatchObject({ drm: 2, passed: true });
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ weapon: 'l', result: 'kill' });
    // The squad may still fire on its own at the hex afterwards (no Mandatory FG with the SMC's MOL).
    expect(illegal(a.engine, r.state, { units: ['r'] })).toBeNull();
    const b = game({ pieces, dice: [2, 3, 2] });
    const f = fire(b.engine, b.state, { mol: 'l', vsVehicle: 'pz' });
    expect(ev(f, 'asl.mol.check')[0]).toMatchObject({ final: 4, passed: false, noAttack: true });
    expect(ev(f, 'sk3.toKill')).toEqual([]);
    // He has no FP left to attack with: no attack is made (A22.611 "may not attack at all").
    expect(ev(f, 'sk1.fire.attack')).toEqual([]);
    // A squad that fails still attacks with its own FP: no `noAttack`.
    const c = game({ pieces: [sq(), pz(), ge()], dice: [4, 3, 2] });
    expect(ev(fire(c.engine, c.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' }), 'asl.mol.check')[0]).not.toHaveProperty('noAttack');
    expect(f.state.pieces['l']!.tags['fire']).toBe('prep');
  });

  it('a hero\'s MOL Check is his one SW use (A15.23)', () => {
    const counters = { 'ru.hero': { id: 'ru.hero', nationality: 'ru', kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, selfRally: true, hero: { fp: 1, range: 4 } } };
    const { engine, state } = game({ pieces: [{ id: 'h', def: 'ru.hero', side: 'ru', hex: 'yM7' }, pz()], counters, dice: [1, 6, 5] });
    const r = fire(engine, state, { mol: 'h', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.check')[0]).toMatchObject({ passed: true });
    expect(r.state.pieces['h']!.tags['heroSw']).toBe(true);
  });
});

describe('A22.612: no other non-armored unit in the AFV\'s Location, no IFT attack', () => {
  it('a lone AFV: the DR is the To Kill DR alone; on doubles nothing cowers (A7.9; Q&A [Crowe] to A22); its Sniper DR and the FG\'s breakdown stand', () => {
    const { engine, state } = game({ pieces: [sq(), pz()], dice: [1, 3, 3] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.noIft')).toEqual([{ thrower: 'r', target: 'yM6', vehicle: 'pz' }]);
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ dr: [3, 3], cowered: false });
    expect(ev(r, 'asl.cower.marked')).toEqual([]);
    expect(ev(r, 'sk3.toKill')[0]).toMatchObject({ result: 'kill' });
    expect(r.state.pieces['r']!.tags['fire']).toBe('prep');
  });

  it('a unit beside it: the IFT attack is made and cowers on doubles as any', () => {
    const { engine, state } = game({ pieces: [sq(), pz(), ge()], dice: [1, 3, 3] });
    const r = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' });
    expect(ev(r, 'asl.mol.noIft')).toEqual([]);
    expect(ev(r, 'sk1.fire.attack')[0]).toMatchObject({ cowered: true });
  });

  it('judged on what every seat sees: a "?" beside the AFV, a 4-6-7 or a Dummy, reads the same to the Russian (A12.1 footnote 18)', () => {
    const make = (beside: PieceSpec[]) => {
      const g = makeEngine({
        terrain: { yM6: { terrain: 'woods' } } as never,
        pieces: [sq(), pz(), { id: 'q', def: CZ_DEF_ID, side: 'ge', hex: 'yM6' }, ...beside],
        scenario: { ...RU_VS_GE, firstSide: 'ru', ssr: [MOL_SSR()] as never },
        modules: [...ASL, ...aslConcealmentModules],
        startPhase: 'PFPh',
        counters: { [CZ_DEF_ID]: CZ_DEF } as never,
        dice: [1, 5, 6, ...Array(40).fill(4)],
      });
      return { ...g, r: fire(g.engine, g.state, { units: ['r'], mol: 'r', vsVehicle: 'pz' }) };
    };
    const a = make([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'yM6', tags: { concealed: true } }]);
    const b = make([{ id: 'q2', def: CZ_DEF_ID, side: 'ge', hex: 'yM6' }]);
    for (const x of [a, b]) expect(ev(x.r, 'asl.mol.noIft')).toEqual([]);
    const head = (x: typeof a) => JSON.stringify((JSON.parse(seatStream(x.engine, x.state, x.r.events as never, 'ru')) as { type: string; payload: Record<string, unknown> }[]).filter((e) => e.type === 'sk1.fire.attack').map((e) => [e.payload['fp'], e.payload['fpExplain'], e.payload['cowered']]));
    expect(head(a)).toBe(head(b));
  });
});

describe('A22.612 with A7.9: a hidden unit beside an AFV every seat sees alone takes the normal IFT attack, cowering on doubles', () => {
  // Two 4-4-7 in yM7 (16 FP at Point Blank Range), one throwing a MOL at the PzKpfw IVF2 in yM6; a hidden German 4-6-7 there,
  // or none. The firer does not see the hidden unit: it is attacked as Area Fire (half FP), as any hidden unit is.
  const make = (hidden: boolean, dice = [1, 2, 2]) => {
    const g = game({ pieces: [sq(), sq('r2'), pz(), ...(hidden ? [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'yM6', tags: { hip: true } } as PieceSpec] : [])], dice, modules: [...ASL, hiddenUnitsModule] });
    return { ...g, r: fire(g.engine, g.state, { units: ['r', 'r2'], mol: 'r', vsVehicle: 'pz' }) };
  };
  const resultOf = (r: { events: { type: string; payload: unknown }[] }) => ev(r, 'sk1.fire.result').find((p) => p['unit'] === 'g');
  /** The IFT result on `column` for final DR `final`, by the engine's own table. */
  const ift = (x: ReturnType<typeof make>, column: number, final: number) => JSON.parse(JSON.stringify(statics(x.engine.env(x.state)).tables.ift(column, final)));

  it('on doubles the hidden unit\'s attack cowers: 16 FP one column down to 12, halved as Area Fire to the 6 column (not 8 uncowered, nor 4 from a lone AFV\'s halving)', () => {
    const x = make(true, [1, 2, 2]);
    expect(ev(x.r, 'asl.mol.noIft')).toEqual([{ thrower: 'r', target: 'yM6', vehicle: 'pz' }]);
    // DR 4, +1 for the AFV's cover beside it.
    expect(resultOf(x.r)).toMatchObject({ finalDr: 5, result: ift(x, 6, 5) });
    expect(ift(x, 6, 5)).not.toEqual(ift(x, 8, 5));
    expect(ift(x, 6, 5)).not.toEqual(ift(x, 4, 5));
  });

  it('without doubles: the full 16 FP, halved as Area Fire to the 8 column (not the 4 column of a lone AFV\'s halving)', () => {
    const x = make(true, [1, 2, 1]);
    expect(resultOf(x.r)).toMatchObject({ finalDr: 4, result: ift(x, 8, 4) });
    expect(ift(x, 8, 4)).not.toEqual(ift(x, 4, 4));
  });

  it('every seat sees the same as with no unit there: the attack, no Cowering marks, the firer\'s markers and the To Kill (A12.13 EX)', () => {
    const a = make(true);
    const b = make(false);
    const shown = (x: typeof a, seat: string | null) =>
      // Up to and including the attack itself: a check the hidden unit then takes is rolled as for any attack on a hidden unit.
      JSON.stringify((JSON.parse(seatStream(x.engine, x.state, x.r.events as never, seat)) as { type: string; payload: Record<string, unknown> }[]).filter((e) => ['sk1.fire.attack', 'asl.mol.noIft', 'asl.cower.marked', 'sk3.toKill', 'dice.rolled'].includes(e.type)).slice(0, 4));
    for (const seat of ['ru', null]) expect(shown(a, seat)).toBe(shown(b, seat));
    expect(ev(a.r, 'sk1.fire.attack')[0]).toMatchObject({ dr: [2, 2], cowered: false });
    expect(ev(a.r, 'asl.cower.marked')).toEqual([]);
    expect(ev(a.r, 'sk3.toKill')).toEqual(ev(b.r, 'sk3.toKill'));
    for (const id of ['r', 'r2']) expect(a.r.state.pieces[id]!.tags).toEqual(b.r.state.pieces[id]!.tags);
    expect(a.r.state.hexMarkers['yM6']?.['residualFp']).toBe(b.r.state.hexMarkers['yM6']?.['residualFp']);
  });

  it('across turns: the German Player Turn begins with no fire marks left on the thrower, who may be attacked and fire again', () => {
    const { engine, r } = make(true);
    let s = r.state;
    for (let i = 0; i < 300 && !(s.attacker === 'ru' && s.phase === 'PFPh' && s.turn === 2); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal[0]!;
      s = act(engine, s, a).state;
    }
    expect([s.attacker, s.phase, s.turn]).toEqual(['ru', 'PFPh', 2]);
    expect(['fire', 'firedSw', MOL_USED].filter((t) => s.pieces['r']!.tags[t] !== undefined)).toEqual([]);
  });
});

describe('A22.612 in Defensive First Fire: the moving AFV, Residual FP from the Small Arms attack (Q&A to A22.612 Q3, Q4)', () => {
  /** Russian MPh: the BU T-34 drives from yM5 into yM4; a German 4-6-7 with MOL in yM3 attacks it. */
  const dff = (dice: number[], more: PieceSpec[] = []) => {
    const { engine, state } = makeEngine({
      pieces: [{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yM5', tags: { vca: 0, ca: 0 } }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'yM3' }, ...more],
      scenario: { ...RU_VS_GE, firstSide: 'ru', ssr: [MOL_SSR('ge')] as never },
      modules: ASL,
      startPhase: 'MPh',
      dice: [...dice, ...Array(40).fill(4)],
    });
    let s = act(engine, state, { type: 'vmove.start', vehicle: 't34' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.step', to: 'yM4' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    return { engine, s };
  };

  it('offered against the moving AFV; -2 to its TK# as a moving vehicle; the Residual FP halved as no other unit was attacked', () => {
    const { engine, s } = dff([1, 6, 5]);
    expect(JSON.stringify(engine.legalActions(s, 'ge'))).toContain('"vsVehicle":"t34"');
    const r = act(engine, s, { type: 'defFire', decl: { units: ['g'], sw: [], target: 'yM4', mol: 'g', vsVehicle: 't34' } });
    expect(JSON.stringify(ev(r, 'sk3.toKill')[0]!['explain'])).toContain('-2 moving vehicle');
    // 4 × 2 = 8, halved to 4 (no non-armored unit): half the 4 column, 2.
    expect(r.state.hexMarkers['yM4']?.['residualFp']).toBe(2);
    expect(ev(r, 'sk3.collateral')).toEqual([]);
  });
});

describe('what the player is offered: a lone MOL-capable leader beside a moving AFV is a possible Defensive First Firer', () => {
  const run = (ssr: unknown[]) => {
    const { engine, state } = makeEngine({
      pieces: [{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yM5', tags: { vca: 0, ca: 0 } }, { id: 'l', def: 'ge.L81', side: 'ge', hex: 'yM3' }],
      scenario: { ...RU_VS_GE, firstSide: 'ru', ssr: ssr as never },
      modules: ASL,
      startPhase: 'MPh',
      dice: Array(40).fill(4),
    });
    let s = act(engine, state, { type: 'vmove.start', vehicle: 't34' }).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.step', to: 'yM4' }).state;
    return { engine, s };
  };

  it('with the special rule the German is asked, and offered the leader\'s MOL at the T-34 alone (dr ≤ 1); without it, not asked', () => {
    const a = run([MOL_SSR('ge')]);
    expect(a.engine.currentDecision(a.s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    const offers = a.engine.legalActions(a.s, 'ge').filter((x) => x.type === 'defFire').map((x) => JSON.stringify(x['decl']));
    expect(offers).toContain(JSON.stringify({ units: [], sw: [], target: 'yM4', mol: 'l', vsVehicle: 't34' }));
    // Not at the hex alone: a SMC can never pass against a non-AFV target.
    expect(offers).not.toContain(JSON.stringify({ units: [], sw: [], target: 'yM4', mol: 'l' }));
    const b = run([]);
    expect(b.engine.currentDecision(b.s)?.kind).not.toBe('firstFire');
  });
});

describe('the SW the MOL Check uses: no PF check or ordnance SW after it that phase, nor a MOL Check after them (A22.611, A7.353)', () => {
  const pfGame = (dice: number[], more: PieceSpec[] = []) =>
    makeEngine({
      scenario: {
        id: 't',
        name: 't',
        board: 'y',
        turns: 5,
        firstSide: 'ge',
        date: '10 October 1944',
        month: 10,
        sides: [
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
        ],
        forces: [
          { id: 'ge', group: 'G', side: 'ge', units: [{ def: 'ge.467', count: 2 }], setup: { kind: 'area', description: '', hexes: [] } },
          { id: 'ru', group: 'R', side: 'ru', units: [{ def: 'ru.T34M43', count: 1 }], setup: { kind: 'area', description: '', hexes: [] } },
        ],
        ssr: [MOL_SSR('ge')],
      } as never,
      modules: [...SK, panzerfaustModule, ...aslCoreModules],
      startPhase: 'PFPh',
      dice: [...dice, ...Array(40).fill(4)],
      pieces: [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'yK5' }, { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yK6', tags: { vca: 0, ca: 0 } }, ...more],
    });
  const pfWhy = (engine: Engine, s: GameState) => engine.validate(s, { type: 'fire.pf', pf: { unit: 'g', target: 'yK6', targetType: 'VTT' }, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never);

  it('a PF check after a MOL Check refused; a MOL Check after a PF check refused', () => {
    const { engine, state } = pfGame([1, 6, 5]);
    expect(pfWhy(engine, state)).toBeNull();
    const r = act(engine, state, { type: 'fire', decl: { units: ['g'], sw: [], target: 'yK6', mol: 'g', vsVehicle: 't34' } });
    expect(pfWhy(engine, r.state)).toBe('g made a MOL Check this phase and may use no other SW (ASLRB A22.611, A7.353)');
    const p = pfGame([5]);
    const after = act(p.engine, p.state, { type: 'fire.pf', pf: { unit: 'g', target: 'yK6', targetType: 'VTT' } } as never);
    expect(p.engine.env(after.state).query('fire.illegal', { decl: { units: ['g'], sw: [], target: 'yK6', mol: 'g', vsVehicle: 't34' }, mode: 'prep', side: 'ge' }, null)).toBe('g has used a SW this phase: a MOL Check is a SW use (ASLRB A22.611, A7.353)');
  });

  it('an ordnance SW (a LATW) after a MOL Check refused, and the MOL Check after its shot', () => {
    const baz = { id: 'baz', def: 'ge.BAZ43', side: 'ge', heldBy: 'g' };
    const { engine, state } = pfGame([1, 6, 5], [baz]);
    const r = act(engine, state, { type: 'fire', decl: { units: ['g'], sw: [], target: 'yK6', mol: 'g', vsVehicle: 't34' } });
    expect(engine.env(r.state).query('ordnance.illegal', { shot: { weapon: 'baz', target: 'yK6', targetType: 'VTT' }, mode: 'prep', side: 'ge' }, null)).toBe('g made a MOL Check this phase and may use no other SW (ASLRB A22.611, A7.353)');
    // Removed on its X# (DR 12): the use counts all the same.
    const b = pfGame([6, 6], [baz]);
    const shot = act(b.engine, b.state, { type: 'fire.ordnance', shot: { weapon: 'baz', target: 'yK6', targetType: 'VTT' } } as never);
    expect(b.engine.env(shot.state).query('fire.illegal', { decl: { units: ['g'], sw: [], target: 'yK6', mol: 'g', vsVehicle: 't34' }, mode: 'prep', side: 'ge' }, null)).toBe('g has used a SW this phase: a MOL Check is a SW use (ASLRB A22.611, A7.353)');
    const c = pfGame([5, 4, 6, 6], [baz]);
    const kept = act(c.engine, c.state, { type: 'fire.ordnance', shot: { weapon: 'baz', target: 'yK6', targetType: 'VTT' } } as never);
    expect(kept.state.pieces['baz']!.loc.kind).toBe('held');
    expect(c.engine.env(kept.state).query('fire.illegal', { decl: { units: ['g'], sw: [], target: 'yK6', mol: 'g', vsVehicle: 't34' }, mode: 'prep', side: 'ge' }, null)).toBe('g has used a SW this phase: a MOL Check is a SW use (ASLRB A22.611, A7.353)');
  });
});

describe('the MOL at an AFV offered (simpleDeclarations, legal())', () => {
  it('a variant per visible AFV with each thrower; none in the Starter Kit', () => {
    const { engine, state } = game({ pieces: [sq(), { id: 'h', def: 'ru.247', side: 'ru', hex: 'yM7' }, pz(), ge()] });
    const decls = simpleDeclarations(engine.env(state), 'ru', ['yM6'], 'prep').filter((d) => d.vsVehicle === 'pz').map((d) => JSON.stringify(d));
    expect(decls).toContain(JSON.stringify({ units: ['h', 'r'], sw: [], target: 'yM6', mol: 'r', vsVehicle: 'pz' }));
    expect(decls).toContain(JSON.stringify({ units: [], sw: [], target: 'yM6', mol: 'h', vsVehicle: 'pz' }));
    expect(JSON.stringify(engine.legalActions(state, 'ru'))).toContain('"vsVehicle":"pz"');
    const sk = game({ pieces: [sq(), pz()], modules: SK });
    expect(JSON.stringify(sk.engine.legalActions(sk.state, 'ru'))).not.toContain('"vsVehicle"');
  });
});

describe('across turns: a MOL thrower at an AFV moves and fires next Player Turn; the wreck stays', () => {
  it('kills the PzKpfw in the PFPh; at the next Russian PFPh the squad is unmarked and may throw again', () => {
    const { engine, state } = game({ pieces: [sq(), pz(), ge('yM5')], dice: [1, 3, 2, ...Array(400).fill(5)] });
    let s = fire(engine, state, { units: ['r'], mol: 'r', vsVehicle: 'pz' }).state;
    expect(s.pieces['pz']!.tags['wreck']).toBe(true);
    const step = () => {
      const d = engine.currentDecision(s)!;
      const options = engine.legalActions(s, d.owner);
      s = engine.submit(s, options.find((x) => x.type === 'endPhase') ?? options.find((x) => x.type === 'defPass') ?? options.find((x) => x.type === 'move.end') ?? options[0]!).state;
    };
    while (!((s.attacker as string) === 'ge' && s.phase === 'PFPh')) step();
    expect(s.pieces['r']!.tags[MOL_USED]).toBeUndefined();
    while (!(s.attacker === 'ru' && s.phase === 'PFPh')) step();
    expect(s.pieces['r']!.tags['fire']).toBeUndefined();
    expect(s.pieces['r']!.tags['firedSw']).toBeUndefined();
    expect(s.pieces['pz']!.tags['wreck']).toBe(true);
    expect(illegal(engine, s, { units: ['r'], mol: 'r', target: 'yM5' })).not.toMatch(/SW|fired/);
  });
});

describe('C11.51: no Gunshield against a FG made only of units outside the CA and/or using the MOL', () => {
  it('the thrower alone (its own FP and the MOL): NA; with another squad through the CA: +2 as built', async () => {
    const { gunshieldDrm } = await import('../../src/sk2/guns');
    const { buildAttack } = await import('../../src/sk1/fire');
    const at = (ca: number) =>
      game({ pieces: [sq(), sq('r2'), { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'yM6' }, { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca } }] });
    // The hexspine that puts yM7 in the Gun's Covered Arc: the one where an ordinary attack takes the Gunshield.
    const plain = { units: ['r'], sw: [], target: 'yM6' };
    const ca = [0, 1, 2, 3, 4, 5].find((c) => {
      const g = at(c);
      const env = g.engine.env(g.state);
      return gunshieldDrm(env, 'c1', buildAttack(env, plain, 'prep', 'ru')) === 2;
    })!;
    expect(ca).toBeDefined();
    const g = at(ca);
    const env = g.engine.env(g.state);
    expect(gunshieldDrm(env, 'c1', buildAttack(env, { ...plain, mol: 'r' }, 'prep', 'ru'))).toBe(0);
    expect(gunshieldDrm(env, 'c1', buildAttack(env, { units: ['r', 'r2'], sw: [], target: 'yM6', mol: 'r' }, 'prep', 'ru'))).toBe(2);
  });
});
