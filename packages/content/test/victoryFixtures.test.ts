import { describe, expect, it } from 'vitest';
import { seedRng, type Action, type Engine, type GameState, type LoggedEvent, type PieceId } from '@asl/engine';
import { CAPTURED_FROM, ESCORT_EVENT, FIRED_LIGHT, FIRED_LIGHT_WHY, heroChoice, casualties, cvpLedger, exitVpAtEnd, controlState, escortTargets, exitRows, exitVp, exitedPieces, firerLos, friendlyEdges, heldCvp, infantryCount, isCaptured, type Casualty, type ScenarioDef } from '@asl/rules';
import { ASL_TESTBED_VICTORY_SCENARIO, fixtureActions, newGame } from '../src';

/*
 * T27 Full ASL Test Bed: Victory and capture (ASLRB A26.211-A26.222, A20.5) and its fixtures, built as the app builds them,
 * on board u: each position has the units, LOS and Locations its flow needs, and the values the ledger books.
 */
type Bed = { engine: Engine; s: GameState };
const SC = ASL_TESTBED_VICTORY_SCENARIO;
const build = (sc: ScenarioDef, id: string, reseed?: string): Bed => {
  const g = newGame(sc, 'fixture-test');
  let s = g.state;
  for (const a of fixtureActions(g.engine, s, id)) s = g.engine.submit(s, a).state;
  if (reseed) s = { ...s, rng: seedRng(reseed) };
  return { engine: g.engine, s };
};
const unit = (s: GameState, side: string, def: string, n = 1) => {
  const key = (id: string) => id.split('.').map((x) => (/^\d+$/.test(x) ? x.padStart(4, '0') : x)).join('.');
  return Object.values(s.pieces).filter((p) => p.side === side && p.defId === def).sort((a, b) => (key(a.id) < key(b.id) ? -1 : 1))[n - 1]!.id;
};
const hexOf = (s: GameState, id: PieceId) => (s.pieces[id]!.loc as { hex?: string }).hex;
function act(b: Bed, a: Record<string, unknown>): LoggedEvent[] {
  const d = b.engine.currentDecision(b.s)!;
  const full = { side: d.owner, decisionId: d.id, ...a } as Action;
  const why = b.engine.validate(b.s, full);
  if (why) throw new Error(`${a['type']}: ${why}`);
  const t = b.engine.submit(b.s, full);
  b.s = t.state;
  return t.events as LoggedEvent[];
}
const validate = (b: Bed, a: Record<string, unknown>) => {
  const d = b.engine.currentDecision(b.s)!;
  return b.engine.validate(b.s, { side: d.owner, decisionId: d.id, ...a } as Action);
};
const env = (b: Bed) => b.engine.env(b.s);
const vp = (b: Bed, id: PieceId) => env(b).query('vp.casualty', { unit: id }, 0);
const rows = (events: LoggedEvent[]) => events.filter((e) => e.type === 'sk1.casualty').map((e) => e.payload as Casualty);

describe('T27 Full ASL Test Bed: Victory and capture (ASLRB A26.211-A26.23)', () => {
  const units = (side: string) => SC.forces.filter((f) => f.side === side).flatMap((f) => f.units.flatMap((u) => Array.from({ length: u.count }, () => u.def)));

  it('each side has an AFV, an AT Gun and a mortar with their crews and a further leader; the Germans win on Exit VP off the west edge with their CVP losses under 15', () => {
    expect(SC.ruleset).toBe('full-asl');
    expect(units('ge')).toEqual(expect.arrayContaining(['ge.pzivf2', 'ge.228c', 'ge.228c', 'ge.L80', 'ge.L80']));
    expect(units('ru')).toEqual(expect.arrayContaining(['ru.T34M41', 'ru.228c', 'ru.228c', 'ru.L81']));
    expect(SC.forces.flatMap((f) => f.units.flatMap((u) => u.withSw ?? []))).toEqual(expect.arrayContaining(['ge.AT50L', 'ge.MTR81s', 'ge.AA20L4', 'ru.AT45L', 'ru.MTR82s']));
    expect(SC.victory).toEqual([{ kind: 'all', side: 'ge', of: [{ kind: 'exitVp', side: 'ge', edge: 'W', vp: 12 }, { kind: 'cvpBelow', side: 'ge', cvp: 15 }] }]);
  });

  it('gun-capture: the Russian 4-4-7 alone with the German Gun Recovers it: captured, 2 CVP to the Russians at once (A26.222)', () => {
    const b0 = build(SC, 'gun-capture');
    expect([b0.s.phase, b0.s.turn, b0.s.attacker]).toEqual(['RPh', 2, 'ru']);
    const gun = unit(b0.s, 'ge', 'ge.AT50L');
    const sq = unit(b0.s, 'ru', 'ru.447', 3);
    expect(b0.s.pieces[gun]!.loc).toEqual({ kind: 'hex', hex: 'uS6' });
    expect(hexOf(b0.s, sq)).toBe('uS6');
    expect(Object.values(b0.s.pieces).filter((p) => p.side === 'ge' && p.loc.kind === 'hex' && p.loc.hex === 'uS6' && p.id !== gun)).toEqual([]);
    expect(validate(b0, { type: 'rally.recover', unit: sq, sw: gun })).toBeNull();
    // A Recovery dr below 6 takes it (A4.44): the first seed that gives one.
    for (let i = 0; i < 20; i++) {
      const b = build(SC, 'gun-capture', `gun-capture-${i}`);
      const ev = act(b, { type: 'rally.recover', unit: sq, sw: gun });
      if (b.s.pieces[gun]!.loc.kind !== 'held') continue;
      expect(b.s.pieces[gun]).toMatchObject({ side: 'ru', tags: { [CAPTURED_FROM]: 'ge' } });
      expect(rows(ev)).toEqual([expect.objectContaining({ unit: gun, side: 'ge', kind: 'captured', vp: 2 })]);
      expect(heldCvp(env(b), gun)).toBe(2);
      // The Russians fire it as a captured Gun (A21.11).
      expect(isCaptured(env(b), b.s.pieces[gun]!)).toBe(true);
      return;
    }
    throw new Error('no seed Recovered the Gun');
  });

  it('hero-mortar: the heroic 9-2 alone with the 81mm Mortar fires it as a light mortar or as a hero (A15.23, A21.13, C9.2)', () => {
    const b = build(SC, 'hero-mortar');
    expect([b.s.phase, b.s.attacker, b.s.turn]).toEqual(['PFPh', 'ge', 2]);
    const hero = unit(b.s, 'ge', 'ge.L92');
    const mtr = unit(b.s, 'ge', 'ge.MTR81s');
    expect(b.s.pieces[hero]!.tags['heroic']).toBe(true);
    expect(b.s.pieces[mtr]!.loc).toEqual({ kind: 'held', by: hero });
    expect(Object.values(b.s.pieces).filter((p) => p.side === 'ge' && p.loc.kind === 'hex' && p.loc.hex === 'uV6').map((p) => p.id)).toEqual([hero]);
    expect(heroChoice(env(b), mtr)).toBe(true);
    const target = 'uP6';
    expect(validate(b, { type: 'fire.ordnance', shot: { weapon: mtr, target, targetType: 'ATT' } })).toBeNull();
    const ok = (ca?: number) => validate(b, { type: 'fire.ordnance', shot: { weapon: mtr, target, targetType: 'ATT', asHero: true, ...(ca === undefined ? {} : { ca }) } }) === null;
    expect(ok() || [0, 1, 2, 3, 4, 5].some(ok)).toBe(true);
  });

  it('hero-mortar: fired as a light mortar it is a SW for that Player Turn: no Intensive Fire and no shot as a hero; the next German Player Turn it fires either way again (C5.6, A15.23, A21.13, C9.2)', () => {
    // A seed whose light-mortar shot neither breaks the Mortar down nor removes it.
    let b: Bed | null = null;
    for (let i = 0; i < 20 && !b; i++) {
      const t = build(SC, 'hero-mortar', `hero-mortar-light-${i}`);
      const mtr = unit(t.s, 'ge', 'ge.MTR81s');
      act(t, { type: 'fire.ordnance', shot: { weapon: mtr, target: 'uP6', targetType: 'ATT' } });
      if (t.s.pieces[mtr]!.loc.kind === 'held' && !t.s.pieces[mtr]!.tags['malf']) b = t;
    }
    if (!b) throw new Error('no seed kept the Mortar in play');
    const mtr = unit(b.s, 'ge', 'ge.MTR81s');
    const hero = unit(b.s, 'ge', 'ge.L92');
    expect(b.s.pieces[mtr]!.tags).toMatchObject({ fire: 'prep', [FIRED_LIGHT]: true });
    const shot = (extra: Record<string, unknown>) => validate(b!, { type: 'fire.ordnance', shot: { weapon: mtr, target: 'uP6', targetType: 'ATT', ...extra } });
    // C5.6: "Intensive Fire is available only to Guns (not SW)", in either way; nor is it fired again as a Gun by the hero.
    expect(shot({ asHero: true, intensive: true })).toBe(FIRED_LIGHT_WHY);
    expect(shot({ asHero: true })).toBe(FIRED_LIGHT_WHY);
    expect(shot({ intensive: true })).toMatch(/light mortar is a SW: no Intensive Fire/);
    expect(FIRED_LIGHT_WHY).toMatch(/ASLRB C5\.6, A21\.13, C9\.2/);
    // Nor in the legal list the computer opponent draws from.
    const legal = b.engine.legalActions(b.s, 'ge').filter((a) => a.type === 'fire.ordnance' && (a['shot'] as { weapon: string }).weapon === mtr);
    expect(legal).toEqual([]);
    // Across turns: its mark is gone when the Russian Player Turn begins, and in the German Turn 3 Prep Fire Phase the hero
    // fires it either way again.
    const pass = () => {
      const d = b!.engine.currentDecision(b!.s)!;
      const l = b!.engine.legalActions(b!.s, d.owner);
      const a = l.find((x) => x.type === 'defPass') ?? l.find((x) => x.type === 'move.end') ?? l.find((x) => x.type === 'endPhase') ?? l.find((x) => x.type === 'cc.declare' && !(x['attacks'] as unknown[] | undefined)?.length) ?? l[0]!;
      const { side: _s, decisionId: _d, ...rest } = a;
      act(b!, rest);
    };
    for (let i = 0; i < 400 && b.s.attacker === 'ge' && !b.s.result; i++) pass();
    expect([b.s.attacker, b.s.phase]).toEqual(['ru', 'RPh']);
    expect(b.s.pieces[mtr]!.tags[FIRED_LIGHT]).toBeUndefined();
    expect(b.s.pieces[mtr]!.tags['fire']).toBeUndefined();
    for (let i = 0; i < 400 && !(b.s.attacker === 'ge' && b.s.phase === 'PFPh') && !b.s.result; i++) pass();
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([3, 'ge', 'PFPh']);
    expect(b.s.pieces[mtr]!.loc).toEqual({ kind: 'held', by: hero });
    expect(shot({})).toBeNull();
    const asHero = (ca?: number) => shot({ asHero: true, ...(ca === undefined ? {} : { ca }) }) === null;
    expect(asHero() || [0, 1, 2, 3, 4, 5].some(asHero)).toBe(true);
  });

  it('smc-gun-again: the 9-1 and 8-1 kept their Mortar\'s ROF: the same pair may fire it again (A21.13, A9.2)', () => {
    const b = build(SC, 'smc-gun-again');
    expect([b.s.phase, b.s.attacker]).toEqual(['PFPh', 'ru']);
    const mtr = unit(b.s, 'ru', 'ru.MTR82s');
    const l9 = unit(b.s, 'ru', 'ru.L91');
    const l8 = unit(b.s, 'ru', 'ru.L81');
    expect(b.s.pieces[mtr]!.loc).toEqual({ kind: 'held', by: l9 });
    // It has fired, with ROF kept: no fire counter on it, and the 8-1 marked as the pair's helper for this Mortar.
    expect(b.s.pieces[mtr]!.tags['fire']).toBeUndefined();
    expect(b.s.pieces[l8]!.tags['gunHelped']).toBe(mtr);
    const again = (ca?: number) => validate(b, { type: 'fire.ordnance', shot: { weapon: mtr, target: 'uU7', targetType: 'ATT', helper: l8, ...(ca === undefined ? {} : { ca }) } }) === null;
    expect(again() || [0, 1, 2, 3, 4, 5].some(again)).toBe(true);
  });

  it('smc-gun: the 9-1 holds the captured Gun; with the 8-1 it fires as a non-qualified MMC, alone it may not; the lone 7-0 fires the 82mm Mortar as a light mortar (A4.43, A21.13, C9.2)', () => {
    const b = build(SC, 'smc-gun');
    expect([b.s.phase, b.s.attacker]).toEqual(['PFPh', 'ru']);
    const gun = unit(b.s, 'ru', 'ge.AT50L');
    const l9 = unit(b.s, 'ru', 'ru.L91');
    const l8 = unit(b.s, 'ru', 'ru.L81');
    const l7 = unit(b.s, 'ru', 'ru.L70');
    const mtr = unit(b.s, 'ru', 'ru.MTR82s');
    const target = unit(b.s, 'ge', 'ge.467', 3);
    expect(b.s.pieces[gun]).toMatchObject({ loc: { kind: 'held', by: l9 }, side: 'ru', tags: { [CAPTURED_FROM]: 'ge' } });
    expect([hexOf(b.s, l9), hexOf(b.s, l8), hexOf(b.s, target)]).toEqual(['uS6', 'uS6', 'uU7']);
    expect(b.s.pieces[mtr]!.loc).toEqual({ kind: 'held', by: l7 });
    expect(hexOf(b.s, l7)).toBe('uO6');
    expect(Object.values(b.s.pieces).filter((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.loc.hex === 'uO6' && p.id !== l7)).toEqual([]);
    // The Gun faces the Russians: two SMC turn it to the 4-6-7 as they fire (a CA change, its +TH DRM).
    const ca = [0, 1, 2, 3, 4, 5].find((c) => validate(b, { type: 'fire.ordnance', shot: { weapon: gun, target: 'uU7', targetType: 'ITT', ca: c, helper: l8 } }) === null);
    expect(ca).toBeDefined();
    const shot = { weapon: gun, target: 'uU7', targetType: 'ITT', ca };
    // Two SMC: legal; alone the 9-1 is refused, naming the 8-1 as the way (A21.13).
    expect(validate(b, { type: 'fire.ordnance', shot: { ...shot, helper: l8 } })).toBeNull();
    expect(validate(b, { type: 'fire.ordnance', shot })).toMatch(/two or more SMC fire a crew-served weapon as a non-qualified MMC \(ASLRB A21\.13\)/);
    // The lone 7-0 fires the 82mm Mortar as a light mortar: no Covered Arc to change, no Multiple ROF (C9.2).
    const mShot = { weapon: mtr, target: 'uU7', targetType: 'ATT' };
    expect(validate(b, { type: 'fire.ordnance', shot: mShot })).toBeNull();
    expect(env(b).query('ordnance.asLightMortar', { weapon: mtr }, false)).toBe(true);
  });

  it('smc-ife: the two 8-0s fire the 20L AA Gun\'s IFE as a non-qualified MMC: B# -2, ROF one less on top of the IFE\'s, no +2, no director; both have used a SW (A21.13, C2.29)', () => {
    const b = build(SC, 'smc-ife');
    expect([b.s.phase, b.s.attacker, b.s.turn]).toEqual(['PFPh', 'ge', 2]);
    const gun = unit(b.s, 'ge', 'ge.AA20L4');
    const l1 = unit(b.s, 'ge', 'ge.L80', 1);
    const l2 = unit(b.s, 'ge', 'ge.L80', 2);
    const target = unit(b.s, 'ru', 'ru.447', 3);
    expect(b.s.pieces[gun]!.loc).toEqual({ kind: 'held', by: l1 });
    expect([hexOf(b.s, l1), hexOf(b.s, l2), hexOf(b.s, target)]).toEqual(['uU7', 'uU7', 'uP6']);
    expect(Object.values(b.s.pieces).filter((p) => p.side === 'ge' && p.loc.kind === 'hex' && p.loc.hex === 'uU7' && p.id !== l1 && p.id !== l2)).toEqual([]);
    // The Gun faces the Russians' edge: the two SMC turn it as they fire (the IFE pays Case A as an IFT DRM, C2.29).
    const ca = [0, 1, 2, 3, 4, 5].find((c) => validate(b, { type: 'fire.ordnance', shot: { weapon: gun, target: 'uP6', targetType: 'IFE', ca: c, helper: l2 } }) === null);
    expect(ca).toBeDefined();
    const shot = (extra: Record<string, unknown> = {}) => ({ type: 'fire.ordnance', shot: { weapon: gun, target: 'uP6', targetType: 'IFE', ca, ...extra } });
    expect(validate(b, shot())).toMatch(/Name the second SMC/);
    expect(validate(b, shot({ helper: l2 }))).toBeNull();
    expect(b.engine.legalActions(b.s, 'ge').some((a) => a.type === 'fire.ordnance' && (a as unknown as { shot: { targetType: string; helper?: string } }).shot.targetType === 'IFE' && (a as unknown as { shot: { helper?: string } }).shot.helper === l2)).toBe(true);
    // B11 printed, less two.
    expect(env(b).query('sw.breakdown', { sw: gun, user: l1 }, null)).toBe(9);
    expect(env(b).query('sw.rof', { sw: gun, user: l1 }, 0)).toBe(1);
    const events = act(b, shot({ helper: l2 }));
    const attack = events.find((e) => e.type === 'sk1.fire.attack')!.payload as { fp: number; explain: { label: string }[]; attack: { smcPair?: string[] } };
    expect(attack.attack.smcPair).toEqual([l1, l2]);
    expect(attack.explain.map((n) => n.label)).not.toContain('+2 Non-Qualified Use');
    expect(b.s.pieces[l2]!.tags).toMatchObject({ firedSw: true, mgHelped: true, gunHelped: gun });
    act(b, { type: 'endPhase' });
    expect(b.s.pieces[l2]!.tags['gunHelped']).toBeUndefined();
  });

  it('vehicle-cvp: the PzKpfw IVF2 in the 45L AT Gun\'s LOS is worth 6, the T-34 M41 7; the Gun itself 2', () => {
    const b = build(SC, 'vehicle-cvp');
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['PFPh', 1, 'ru']);
    const pz = unit(b.s, 'ge', 'ge.pzivf2');
    const crew = unit(b.s, 'ru', 'ru.228c', 1);
    const gun = unit(b.s, 'ru', 'ru.AT45L');
    expect(hexOf(b.s, pz)).toBe('uR6');
    expect(hexOf(b.s, crew)).toBe('uO6');
    expect(b.s.pieces[gun]!.loc).toEqual({ kind: 'held', by: crew });
    expect(firerLos(env(b), 'uO6', { target: 'uR6' }).clear).toBe(true);
    expect([vp(b, pz), vp(b, unit(b.s, 'ru', 'ru.T34M41')), vp(b, gun)]).toEqual([6, 7, 2]);
  });

  it('crew-cvp: the crew set up in P1 is a prisoner worth 2 by side record; the other crew in the MMG\'s range is worth 2 (A26.211, A20.5)', () => {
    const b = build(SC, 'crew-cvp');
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['PFPh', 1, 'ge']);
    const pc = unit(b.s, 'ru', 'x.unarmedh');
    const guard = unit(b.s, 'ge', 'ge.467', 1);
    expect(b.s.pieces[pc]).toMatchObject({ loc: { kind: 'guarded', by: guard }, tags: { wasDef: 'ru.228c' } });
    expect(hexOf(b.s, guard)).toBe('uS1');
    expect(casualties(env(b), 'ru').map((c) => [c.kind, c.defId, c.vp]).sort()).toEqual([['captured', 'ru.228c', 2], ['captured', 'ru.447', 2]]);
    expect(vp(b, pc)).toBe(2);
    const crew = unit(b.s, 'ru', 'ru.228c', 1);
    expect(hexOf(b.s, crew)).toBe('uP6');
    expect(vp(b, crew)).toBe(2);
    expect(firerLos(env(b), 'uS6', { target: 'uP6' }).clear).toBe(true);
  });
  it('prisoner-exit: the Guard on A1 exits with its two prisoners: 2 + 2 + 2 Exit VP to the Germans; at the end the prisoners\' rows double (A26.23)', () => {
    const b = build(SC, 'prisoner-exit');
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['MPh', 5, 'ge']);
    const guard = unit(b.s, 'ge', 'ge.467', 1);
    expect(hexOf(b.s, guard)).toBe('uA1');
    const prisoners = Object.values(b.s.pieces).filter((p) => p.loc.kind === 'guarded' && p.loc.by === guard).map((p) => [p.defId, p.tags['wasDef']]);
    expect(prisoners.sort()).toEqual([['x.unarmed', 'ru.447'], ['x.unarmedh', 'ru.228c']]);
    act(b, { type: 'move.start', units: [guard] });
    const ev = act(b, { type: 'move.exit', unit: guard });
    expect(ev.filter((e) => e.type === 'sk1.exited').map((e) => [(e.payload as { side: string }).side, (e.payload as { vp: number }).vp, !!(e.payload as { prisoner?: true }).prisoner])).toEqual([['ge', 2, false], ['ge', 2, true], ['ge', 2, true]]);
    expect(exitVp(env(b), 'ge')).toBe(6);
    // What the end would add now (the HUD's "(+4 at end)"): the two prisoners' rows (A26.23).
    expect(exitVpAtEnd(env(b), 'ge')).toBe(4);
    // A count of exited units sees the Guard alone; the prisoners are no Russian exits.
    expect(infantryCount(env(b), exitedPieces(env(b), 'ge'))).toEqual({ hs: 2, smc: 0 });
    expect(exitedPieces(env(b), 'ru')).toEqual([]);
    // Play on to the end: the prisoners' rows double, and their capture with them.
    for (let i = 0; i < 400 && !b.s.result; i++) {
      const d = b.engine.currentDecision(b.s)!;
      const legal = b.engine.legalActions(b.s, d.owner);
      const pass = legal.find((a) => a.type === 'defPass') ?? legal.find((a) => a.type === 'move.end') ?? legal.find((a) => a.type === 'endPhase') ?? legal.find((a) => a.type === 'cc.declare' && !(a['attacks'] as unknown[] | undefined)?.length) ?? legal[0]!;
      const { side: _s, decisionId: _d, ...rest } = pass;
      act(b, rest);
    }
    expect(b.s.result).not.toBeNull();
    expect(exitRows(env(b), 'ge').filter((r) => r.double).map((r) => r.vp)).toEqual([2, 2]);
    expect(exitVp(env(b), 'ge')).toBe(10);
    expect(exitVpAtEnd(env(b), 'ge')).toBe(0);
  });

  it('escort-off: the Guard at GG10 escorts its prisoners off the east edge; the S1 Guard on the north edge and the 4-4-7 without prisoners are refused with the reason (A20.53)', () => {
    const b = build(SC, 'escort-off');
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['MPh', 1, 'ge']);
    expect(friendlyEdges(env(b), 'ge')).toEqual(['E']);
    const guard = unit(b.s, 'ge', 'ge.467', 2);
    const north = unit(b.s, 'ge', 'ge.467', 1);
    const none = unit(b.s, 'ge', 'ge.447', 1);
    expect([hexOf(b.s, guard), hexOf(b.s, north), hexOf(b.s, none)]).toEqual(['uGG10', 'uS1', 'uGG7']);
    const held = Object.values(b.s.pieces).filter((p) => p.loc.kind === 'guarded' && p.loc.by === guard).map((p) => p.id).sort();
    expect(held.length).toBe(2);
    expect(validate(b, { type: 'escort.off', unit: guard })).toBe('Only a moving Guard leaves the map: start its move first (ASLRB A2.6, A20.53)');
    act(b, { type: 'move.start', units: [north] });
    expect(validate(b, { type: 'escort.off', unit: north })).toBe('Only from a hex of your Friendly Board Edge: east (ASLRB A20.53)');
    act(b, { type: 'move.end' });
    act(b, { type: 'move.start', units: [none] });
    expect(validate(b, { type: 'escort.off', unit: none })).toBe('Only a Guard escorting prisoners may leave by a Friendly Board Edge (ASLRB A20.53)');
    expect(validate(b, { type: 'move.step', to: escortTargets(env(b), 'ge', 'uGG7')[0]! })).toBe('Only a Guard escorting prisoners may leave by a Friendly Board Edge (ASLRB A20.53)');
    act(b, { type: 'move.end' });
    act(b, { type: 'move.start', units: [guard] });
    const ev = act(b, { type: 'escort.off', unit: guard });
    expect(ev.filter((e) => e.type === ESCORT_EVENT).map((e) => e.payload)).toEqual([{ units: [guard], side: 'ge', edge: 'E', prisoners: held }]);
    expect(ev.filter((e) => e.type === 'sk1.casualty' || e.type === 'sk1.exited')).toEqual([]);
    expect(b.s.pieces[guard]!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
    // Across turns: the rest of the German Player Turn and the Russian one, then the German Turn 2 MPh: the other units
    // move as before; the Guard stays gone, its prisoners captured; at the end their capture doubles (A20.1).
    const pass = () => {
      const d = b.engine.currentDecision(b.s)!;
      const legal = b.engine.legalActions(b.s, d.owner);
      const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'cc.declare' && !(x['attacks'] as unknown[] | undefined)?.length) ?? legal.find((x) => x.type !== 'escort.off')!;
      const { side: _s, decisionId: _d, ...rest } = a;
      act(b, rest);
    };
    for (let i = 0; i < 400 && !(b.s.turn === 2 && b.s.attacker === 'ge' && b.s.phase === 'MPh'); i++) pass();
    expect(b.s.pieces[guard]!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
    for (const p of held) expect(b.s.pieces[p]!.loc).toEqual({ kind: 'guarded', by: guard });
    act(b, { type: 'move.start', units: [none] });
    act(b, { type: 'move.step', to: 'uFF7' });
    expect(hexOf(b.s, none)).toBe('uFF7');
    act(b, { type: 'move.end' });
    for (let i = 0; i < 2000 && !b.s.result; i++) pass();
    expect(b.s.result).not.toBeNull();
    for (const p of held) expect(heldCvp(env(b), p)).toBeGreaterThan(0);
    expect(casualties(env(b), 'ru').filter((c) => held.includes(c.unit) && c.reason.includes('A20.1')).length).toBe(2);
  });
  it('game-end: ending the last phase doubles the prisoners still under guard and the captured Gun, not the abandoned prisoner, which keeps its capture\'s CVP; the hidden squad and the Dummy stack change nothing', () => {
    const b = build(SC, 'game-end');
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['APh', 5, 'ru']);
    const freed = Object.values(b.s.pieces).find((p) => p.tags['abandonedBy'] === 'ge')!.id;
    // Abandoned beside its former Guard (A20.53): still a prisoner (A20.5), no Melee, its capture's CVP still the Germans'.
    expect(b.s.pieces[freed]).toMatchObject({ loc: { kind: 'hex', hex: 'uGG10' }, tags: { prisoner: true } });
    expect(hexOf(b.s, unit(b.s, 'ge', 'ge.467', 2))).toBe('uGG10');
    expect(b.s.hexMarkers['uGG10']?.['melee']).toBeUndefined();
    expect(heldCvp(env(b), freed)).toBe(2);
    const hidden = Object.values(b.s.pieces).find((p) => p.tags['hip'])!;
    expect(hidden.defId).toBe('ru.426');
    expect(b.s.pieces[freed]!.loc.kind).toBe('hex');
    const guarded = Object.values(b.s.pieces).filter((p) => p.loc.kind === 'guarded').map((p) => p.id).sort();
    expect(guarded.length).toBe(3);
    const gun = Object.values(b.s.pieces).find((p) => p.defId === 'ge.AT50L')!;
    expect(gun).toMatchObject({ side: 'ru', tags: { [CAPTURED_FROM]: 'ge' } });
    const before = { ru: casualties(env(b), 'ru').length, ge: casualties(env(b), 'ge').length };
    // The ledger's groups as play stands: what the end would add is the guarded prisoners' and the Gun's, not the abandoned one's.
    const lr = cvpLedger(env(b), 'ru');
    expect(lr.captured.filter((c) => c.abandoned).map((c) => c.row.unit)).toEqual([freed]);
    expect(lr.atEnd).toBe(guarded.reduce((n, id) => n + heldCvp(env(b), id), 0));
    expect(cvpLedger(env(b), 'ge').atEnd).toBe(2);
    const ev = act(b, { type: 'endPhase' });
    expect(b.s.result).toMatchObject({ winner: 'ru' });
    const doubled = ev.filter((e) => e.type === 'sk1.casualty').map((e) => e.payload as Casualty);
    expect(doubled.filter((c) => c.reason.includes('A20.1')).map((c) => c.unit).sort()).toEqual(guarded);
    expect(doubled.filter((c) => c.reason.includes('A26.222')).map((c) => c.unit)).toEqual([gun.id]);
    expect(doubled.map((c) => c.unit)).not.toContain(freed);
    expect(doubled.map((c) => c.unit)).not.toContain(hidden.id);
    expect(casualties(env(b), 'ru').length).toBe(before.ru + 3);
    expect(casualties(env(b), 'ge').length).toBe(before.ge + 1);
    expect(doubled.every((c) => c.double === 'end')).toBe(true);
    expect([cvpLedger(env(b), 'ru').atEnd, cvpLedger(env(b), 'ge').atEnd]).toEqual([0, 0]);
    expect(cvpLedger(env(b), 'ru').doubled.map((c) => c.unit).sort()).toEqual(guarded);
    // Still hidden at the end: nothing about it was counted or shown.
    expect(b.s.pieces[hidden.id]!.tags['hip']).toBe(true);
  });
});

describe('control-armed (A26.11, A26.12, A20.54)', () => {
  it('the freed Unarmed squad alone in GG10 takes nothing; the AFV holds Q7 until an armed Russian squad advances in, which takes nothing either', () => {
    const b = build(SC, 'control-armed', 'control-armed');
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['APh', 1, 'ru']);
    const freed = unit(b.s, 'ru', 'x.unarmed');
    expect(hexOf(b.s, freed)).toBe('uGG10');
    expect(b.s.pieces[freed]!.tags['prisoner']).toBeUndefined();
    expect(Object.values(b.s.pieces).filter((p) => p.side === 'ge' && hexOf(b.s, p.id) === 'uGG10')).toEqual([]);
    const ctl = () => controlState(env(b));
    expect(ctl().hexes['uGG10']).toBe('ge');
    const pz = unit(b.s, 'ge', 'ge.pzivf2');
    expect(hexOf(b.s, pz)).toBe('uQ7');
    expect(ctl().hexes['uQ7']).toBe('ge');
    const sq = unit(b.s, 'ru', 'ru.447', 1);
    act(b, { type: 'advance', units: [sq], to: 'uQ7' });
    for (let i = 0; i < 10 && b.engine.currentDecision(b.s)?.owner !== 'ru'; i++) act(b, b.engine.legalActions(b.s, b.engine.currentDecision(b.s)!.owner)[0]!);
    expect(hexOf(b.s, sq)).toBe('uQ7');
    // The CC counter holds Q7's Control until the CC Phase is over; neither side attacks.
    expect(ctl().hexes['uQ7']).toBe('ge');
    for (let i = 0; i < 40 && !(b.s.phase === 'RPh' && b.s.attacker === 'ge'); i++) {
      const d = b.engine.currentDecision(b.s)!;
      const l = b.engine.legalActions(b.s, d.owner);
      act(b, l.find((x) => x.type === 'cc.declare' && !(x['attacks'] as unknown[]).length) ?? l.find((x) => x.type === 'endPhase') ?? l.find((x) => x.type === 'rout.volBreakDone') ?? l[0]!);
    }
    expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual(['RPh', 2, 'ge']);
    expect(hexOf(b.s, sq)).toBe('uQ7');
    expect(hexOf(b.s, pz)).toBe('uQ7');
    expect(ctl().hexes['uQ7']).toBeUndefined();
    expect(ctl().buildings['u-B29']).toBe('ru');
  });
});
