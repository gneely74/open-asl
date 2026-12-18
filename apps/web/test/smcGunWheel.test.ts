import { beforeAll, describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { ASL_TESTBED_VICTORY_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { ordnanceWeaponIllegal } from '@asl/rules';
import { caChangeFor, fireEntryLabel, gunShotDirectors, gunShotHints, ifePreview, smcGunWays, smcWayShots } from '../src/game/ordnance';
import { turnAndFireHint } from '../src/game/vehicleEntries';
import { describeEvents } from '../src/game/describe';
import { slow } from '../../../testing/slow';

/*
 * A SMC possessing a crew-served weapon in the app (ASLRB A21.13, A4.43, C9.2): the Gun's wheel entries and their reasons,
 * the light mortar's Covered Arc, and the log line of the shot. The T24 smc-gun position: the Russian 9-1 holds a captured
 * German 50L AT Gun at S6 with the 8-1 beside him; the lone 7-0 at O6 holds the 82mm Mortar.
 */
let engine: Engine;
let state: GameState;
beforeAll(() => {
  const g = newGame(ASL_TESTBED_VICTORY_SCENARIO, 'fixture-test');
  engine = g.engine;
  state = g.state;
  for (const a of fixtureActions(g.engine, g.state, 'smc-gun')) state = g.engine.submit(state, a).state;
}, slow(120_000));
const id = (side: string, def: string) => Object.values(state.pieces).find((p) => p.side === side && p.defId === def)!.id;
const ways = (s: GameState, gun: string) => {
  const env = engine.env(s);
  return smcGunWays(env, gun, 'prep', 'ru', ordnanceWeaponIllegal(env, gun, 'prep', 'ru')).map(({ kind, label, helpers, disabled }) => ({ kind, label, helpers, disabled }));
};
const moveTo = (s: GameState, unit: string, hex: string): GameState => ({ ...s, pieces: { ...s.pieces, [unit]: { ...s.pieces[unit]!, loc: { kind: 'hex', hex } } } });
const tag = (s: GameState, unit: string, tags: Record<string, unknown>): GameState => ({ ...s, pieces: { ...s.pieces, [unit]: { ...s.pieces[unit]!, tags: { ...s.pieces[unit]!.tags, ...tags } } } });

describe('the wheel on a SMC\'s Gun (A21.13)', () => {
  it('the turn-without-firing hint points to the entry that fires it: the pair\'s, the light mortar\'s', () => {
    const env = engine.env(state);
    const label = (w: string) => fireEntryLabel(env, w, 'prep', 'ru', ordnanceWeaponIllegal(env, w, 'prep', 'ru'));
    expect(label(id('ru', 'ge.AT50L'))).toBe('Fire (9-1 + 8-1, Non-Qualified)');
    expect(turnAndFireHint(label(id('ru', 'ge.AT50L')))).toMatch(/choose "Fire \(9-1 \+ 8-1, Non-Qualified\)"/);
    expect(label(id('ru', 'ru.MTR82s'))).toBe('Fire (as a light mortar: no Multiple ROF)');
    // With no live way (the 8-1 broken) there is no entry to point to.
    const broken = tag(state, id('ru', 'ru.L81'), { broken: true });
    expect(fireEntryLabel(engine.env(broken), id('ru', 'ge.AT50L'), 'prep', 'ru', ordnanceWeaponIllegal(engine.env(broken), id('ru', 'ge.AT50L'), 'prep', 'ru'))).toBeNull();
  });

  it('two SMC: "Fire (9-1 + 8-1, Non-Qualified)", live; the 8-1 is the one helper', () => {
    expect(ways(state, id('ru', 'ge.AT50L'))).toEqual([{ kind: 'pair', label: 'Fire (9-1 + 8-1, Non-Qualified)', helpers: [id('ru', 'ru.L81')], disabled: false }]);
  });

  it('the 8-1 broken: the entry is greyed with the engine\'s reason', () => {
    const s = tag(state, id('ru', 'ru.L81'), { broken: true });
    const env = engine.env(s);
    const gun = id('ru', 'ge.AT50L');
    const w = smcGunWays(env, gun, 'prep', 'ru', ordnanceWeaponIllegal(env, gun, 'prep', 'ru'));
    expect(w).toEqual([expect.objectContaining({ kind: 'pair', label: 'Fire (9-1 + …, Non-Qualified)', disabled: true, helpers: [], hint: expect.stringMatching(/lone SMC fires a crew-served weapon only if heroic.*8-1.*not in Good Order/) })]);
  });

  it('three SMC: the second is picked on the map ("9-1 + …")', () => {
    const s = moveTo(state, id('ru', 'ru.L70'), 'uS6');
    expect(ways(s, id('ru', 'ge.AT50L'))).toEqual([{ kind: 'pair', label: 'Fire (9-1 + …, Non-Qualified)', helpers: [id('ru', 'ru.L81'), id('ru', 'ru.L70')].sort(), disabled: false }]);
  });

  it('the lone 7-0 with the 82mm Mortar: "Fire (as a light mortar: no Multiple ROF)", and no Covered Arc to turn (C9.2)', () => {
    const mtr = id('ru', 'ru.MTR82s');
    expect(ways(state, mtr)).toEqual([{ kind: 'light', label: 'Fire (as a light mortar: no Multiple ROF)', helpers: [], disabled: false }]);
    const env = engine.env(state);
    for (const hex of ['uU7', 'uK6', 'uO1', 'uO10']) expect(caChangeFor(env, mtr, hex)).toBeNull();
  });

  it('a hero with the 82mm Mortar has both ways: as a light mortar, or as a hero (A15.23, A21.13); each greyed with the engine\'s reason', () => {
    const mtr = id('ru', 'ru.MTR82s');
    const s = tag(state, id('ru', 'ru.L70'), { heroic: true });
    expect(ways(s, mtr)).toEqual([
      { kind: 'light', label: 'Fire (as a light mortar: no Multiple ROF)', helpers: [], disabled: false },
      { kind: 'hero', label: 'Fire (as a hero: Non-Qualified, ROF less one)', helpers: [], disabled: false },
    ]);
    const env = engine.env(s);
    const w = smcGunWays(env, mtr, 'prep', 'ru', 'The Gun has malfunctioned');
    expect(w.map((x) => [x.kind, x.disabled, x.hint])).toEqual([['light', true, 'The Gun has malfunctioned'], ['hero', true, 'The Gun has malfunctioned']]);
  });

  it('a hero\'s Mortar fired as a light mortar this Player Turn is a SW: the hero way is greyed with the reason, which the "Intensive Fire" entry shows (C5.6, A21.13, C9.2)', () => {
    const mtr = id('ru', 'ru.MTR82s');
    const s = tag(tag(state, id('ru', 'ru.L70'), { heroic: true }), mtr, { fire: 'prep', firedLight: true });
    const env = engine.env(s);
    const w = smcGunWays(env, mtr, 'prep', 'ru', ordnanceWeaponIllegal(env, mtr, 'prep', 'ru'));
    expect(w.find((x) => x.kind === 'hero')).toMatchObject({ disabled: true, hint: expect.stringMatching(/light mortar it is a SW.*no Intensive Fire.*\(ASLRB C5\.6, A21\.13, C9\.2\)/) });
    // Before that shot the hero way is live.
    const before = tag(state, id('ru', 'ru.L70'), { heroic: true });
    expect(ways(before, mtr).find((x) => x.kind === 'hero')!.disabled).toBe(false);
  });

  it('after a two-SMC shot the same pair fires again: its kept ROF, or Intensive Fire (A21.13)', () => {
    const gun = id('ru', 'ge.AT50L');
    const s = tag(tag(state, id('ru', 'ru.L81'), { mgHelped: true, firedSw: true, gunHelped: gun }), id('ru', 'ru.L91'), { firedSw: true });
    expect(ways(s, gun)).toEqual([{ kind: 'pair', label: 'Fire (9-1 + 8-1, Non-Qualified)', helpers: [id('ru', 'ru.L81')], disabled: false }]);
    // Helping with another weapon would not do.
    const other = tag(s, id('ru', 'ru.L81'), { gunHelped: 'another' });
    expect(ways(other, gun)[0]).toMatchObject({ kind: 'pair', disabled: true, helpers: [] });
  });

  it('a crew holds the Mortar again: no SMC entries; nor for a MMC\'s Gun', () => {
    const crew = Object.values(state.pieces).find((p) => p.side === 'ru' && p.defId === 'ru.228c')!.id;
    const mtr = id('ru', 'ru.MTR82s');
    const s = { ...state, pieces: { ...state.pieces, [mtr]: { ...state.pieces[mtr]!, loc: { kind: 'held' as const, by: crew } } } };
    expect(ways(s, mtr)).toEqual([]);
  });
});

describe('the "Directed by" picker of a SMC\'s shot (A7.531, A21.13, C9.2)', () => {
  it('a two-SMC shot or a hero\'s: every leader greyed with the engine\'s reason; the light mortar may be directed', () => {
    const mtr = id('ru', 'ru.MTR82s');
    // The 9-1 and 8-1 join the 7-0 at O6: the Mortar fired by him and the 8-1, or by him alone.
    const s = moveTo(moveTo(state, id('ru', 'ru.L91'), 'uO6'), id('ru', 'ru.L81'), 'uO6');
    const env = engine.env(s);
    const pair = gunShotDirectors(env, 'uO6', { gun: mtr, targetType: 'ATT', helpers: [id('ru', 'ru.L81')] }, 'prep', 'ru');
    expect(pair.length).toBe(3);
    expect(pair.every((l) => /takes no leadership DRM.*A7\.531, A21\.13/.test(l.why ?? ''))).toBe(true);
    const light = gunShotDirectors(env, 'uO6', { gun: mtr, targetType: 'ATT' }, 'prep', 'ru');
    expect(light.find((l) => l.id === id('ru', 'ru.L91'))!.why).toBeNull();
    const hero = gunShotDirectors(engine.env(tag(s, id('ru', 'ru.L70'), { heroic: true })), 'uO6', { gun: mtr, targetType: 'ATT', asHero: true }, 'prep', 'ru');
    expect(hero.find((l) => l.id === id('ru', 'ru.L91'))!.why).toMatch(/no leader directs a Gun \(ASLRB A7\.531, A15\.23\)/);
  });
});

describe('the log line of a SMC\'s shot (A21.13, C9.2)', () => {
  const line = (payload: Record<string, unknown>) => describeEvents(engine.env(state), [{ seq: 1, type: 'sk2.ordnance.shot', payload }] as never, null)[0]!.text;
  const base = { mode: 'prep', target: 'uU7', targetType: 'ITT', range: 2, th: 8, red: false, ch: 4, dr: [3, 4], drm: 4, explain: [], outcome: 'hit', intensive: false, caChange: 0, targets: [], ammo: 'HE' };
  it('names both SMC of a two-SMC shot, and the lone SMC of a light-mortar shot', () => {
    expect(line({ ...base, weapon: id('ru', 'ge.AT50L'), firer: id('ru', 'ru.L91'), helper: id('ru', 'ru.L81') })).toMatch(/\(fired by Russian 9-1 leader.* and Russian 8-1 leader.* as a non-qualified MMC, A21\.13\) at U7/);
    expect(line({ ...base, weapon: id('ru', 'ru.MTR82s'), firer: id('ru', 'ru.L70'), targetType: 'ATT', asLightMortar: true })).toMatch(/\(fired by Russian 7-0 leader.* alone as a light mortar: no Multiple ROF, C9\.2\) at U7/);
    expect(line({ ...base, weapon: id('ru', 'ru.MTR82s'), firer: id('ru', 'ru.L70'), targetType: 'ATT', asHero: true })).toMatch(/\(fired by Russian 7-0 leader.* as a hero, as if captured and fired by an enemy crew, A15\.23\) at U7/);
  });
});

describe('follow-up lines only for something lost (SK4 6.10, A21.13, C9.2)', () => {
  const texts = (evs: { type: string; payload: Record<string, unknown> }[], from = 1) => describeEvents(engine.env(state), evs.map((e, i) => ({ seq: from + i, ...e })) as never, null).map((l) => l.text);
  const clear = (w: string) => ({ type: 'piece.tagged', payload: { id: w, tags: { acq: null, acqHex: null, acqUnits: null, acqLevel: null } } });
  const set = (w: string) => ({ type: 'piece.tagged', payload: { id: w, tags: { acq: 'ITT', acqHex: 'uU7', acqUnits: '', acqLevel: 1 } } });
  it('a recorded clearing is a loss, whenever the log is read from (the engine records one only for a weapon that held a counter)', () => {
    const gun = id('ru', 'ge.AT50L');
    expect(texts([set(gun), clear(gun)]).filter((t) => /loses its Acquired Target counter/.test(t))).toHaveLength(1);
    expect(texts([clear(gun)]).filter((t) => /loses its Acquired Target counter/.test(t))).toHaveLength(1);
    expect(texts([clear(gun)], 50).filter((t) => /loses its Acquired Target counter/.test(t))).toHaveLength(1);
  });
  it('no "loses ROF" for a weapon with no Multiple ROF to lose (a light-mortar shot); the line for one that had it', () => {
    const mtr = id('ru', 'ru.MTR82s');
    expect(texts([{ type: 'sk2.ordnance.rof', payload: { weapon: mtr, colored: 4, rof: 0, kept: false, why: 'exceeded' } }])).toEqual([]);
    expect(texts([{ type: 'sk2.ordnance.rof', payload: { weapon: mtr, colored: 4, rof: 3, kept: false, why: 'exceeded' } }])).toEqual([expect.stringMatching(/loses ROF: colored dr 4 > 3/)]);
  });
});

describe('the pair\'s IFE on the wheel and in the log (A21.13, C2.29)', () => {
  // The T24 smc-ife position: the German 8-0 holds the 20L AA Gun (IFE 4) at U7 with the second 8-0 beside him.
  let s: GameState;
  beforeAll(() => {
    const g = newGame(ASL_TESTBED_VICTORY_SCENARIO, 'fixture-test');
    s = g.state;
    for (const a of fixtureActions(g.engine, g.state, 'smc-ife')) s = g.engine.submit(s, a).state;
  }, slow(120_000));
  const gid = (def: string, n = 1) => Object.values(s.pieces).filter((p) => p.side === 'ge' && p.defId === def).map((p) => p.id).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[n - 1]!;

  it('the pair\'s entry lists the IFE beside the To Hit shots, enabled; never as Intensive Fire', () => {
    const env = engine.env(s);
    const gun = gid('ge.AA20L4');
    const ws = smcGunWays(env, gun, 'prep', 'ge', ordnanceWeaponIllegal(env, gun, 'prep', 'ge'));
    const pair = ws.find((w) => w.kind === 'pair')!;
    expect(pair).toMatchObject({ disabled: false, helpers: [gid('ge.L80', 2)] });
    expect(pair.hint).toMatch(/IFE on the IFT too, B# -2 and ROF one less \(C2\.29\)/);
    const ife = smcWayShots(env, gun, pair, 'prep', false).find((o) => o.type === 'IFE');
    expect(ife).toMatchObject({ available: true, label: 'IFE (4 FP)' });
    expect(smcWayShots(env, gun, pair, 'prep', true).some((o) => o.type === 'IFE')).toBe(false);
  });

  it('"Preview shot" for the IFE shows the attack the resolution makes: FP, column and DRM, the Covered Arc change among the DRM (C2.29, C5.11)', () => {
    const env = engine.env(s);
    const gun = gid('ge.AA20L4');
    const ca = caChangeFor(env, gun, 'uP6', gid('ge.L80', 2));
    const shot = { weapon: gun, target: 'uP6', targetType: 'IFE' as const, ...(ca !== null ? { ca } : {}), helper: gid('ge.L80', 2) };
    const p = ifePreview(env, shot, 'prep', 'ge');
    expect(p.illegal).toBeNull();
    expect(p.fp).toBeGreaterThan(0);
    expect(p.column).not.toBeNull();
    expect(ca).not.toBeNull();
    expect(p.parts.join(' · ')).toMatch(/Covered Arc/);
    // Fired, the engine's attack has the same FP, column and DRM (the LOS adds no Hindrance here).
    const d = engine.currentDecision(s)!;
    const r = engine.submit(s, { type: 'fire.ordnance', shot, side: d.owner, decisionId: d.id } as never);
    const attack = r.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { fp: number; column: number; drm: number };
    expect([p.fp, p.column, p.drm]).toEqual([attack.fp, attack.column, attack.drm]);
  });

  it('the IFE\'s "Preview shot" and "Turn the Gun and fire" hints speak of the IFT, not To Hit (C2.29)', () => {
    expect(gunShotHints('IFE', false).preview).toBe('Show FP, column and DRM in the panel first');
    expect(gunShotHints('IFE', true).fire).toMatch(/turns first \(a DRM on the IFT\)/);
    expect(gunShotHints('IFE', false).fire).not.toMatch(/To Hit DRM|Roll To Hit/);
    expect(gunShotHints('ITT', true)).toEqual({ fire: 'The target is outside the Covered Arc: the Gun turns first (To Hit DRM)', preview: 'Show the To Hit number and DRM in the panel first' });
  });

  it('the log line of the IFE attack names both SMC', () => {
    const [l1, l2] = [gid('ge.L80', 1), gid('ge.L80', 2)];
    const ev = { seq: 1, type: 'sk1.fire.attack', payload: { attack: { mode: 'prep', target: 'uP6', parts: [gid('ge.AA20L4')], smcPair: [l1, l2] }, from: ['uU7'], fp: 4, column: 4, dr: [3, 4], drm: 0, cowered: false, explain: [] } };
    const lines = describeEvents(engine.env(s), [ev] as never, null);
    expect(lines[0]!.text).toMatch(/^Prep Fire \(German 8-0 leader.* and German 8-0 leader.* as a non-qualified MMC, A21\.13\) on P6/);
    expect(lines[0]!.rows?.find((r) => r.k === 'Fired by')?.v).toMatch(/as a non-qualified MMC \(ASLRB A21\.13\)/);
  });
});
