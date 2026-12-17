import { describe, expect, it } from 'vitest';
import type { CounterDef, MmcDef, SmcDef } from '@asl/rules';
import { ALL_SCENARIOS, ASSETS, aslExtraCounters, sk3Counters, staticsFor } from '../src';

/*
 * The full ASL counter set's Heat of Battle additions: heroes (ASLRB A15.2), the 10-3 leaders, the SS as elite (A25.11),
 * and the Battle Hardening exchange of every Personnel counter (A15.3), re-derived here from the rule's sentence.
 */
const counters = (): Record<string, CounterDef> => staticsFor(ALL_SCENARIOS.find((s) => s.id === 'asl-testbed')!).counters;

const isVg = (id: string) => id === 'ge.537' || id.endsWith('.vg');

/** Class order, lowest first (ASLRB A1.25: Conscript, Green, 2nd Line, 1st Line, Elite). */
const CLASS = ['C', 'G', '2', '1', 'E'];

/**
 * A15.3: "exchanging it for an unbroken, unpinned unit of the same size but the next higher quality. ... none of the numbers
 * of its Strength Factor can decrease and, if given a choice between two different unit types of the next higher class,
 * must use the one which gains the least"; "An already elite MMC ... also becomes Fanatic". The next higher Class is the
 * lowest Class above the unit's that the nationality has a counter of the same size in, among those that lose nothing
 * (A25.2: "A 4-2-6 squad Battle Hardens to a 5-2-7"; footnote 31B: a German 4-3-6 to a 4-4-7).
 */
function derive(all: Record<string, CounterDef>, d: MmcDef): string {
  // A25.13: "A Volksgrenadier MMC that Battle Hardens becomes Fanatic".
  if (d.quality === 'E' || isVg(d.id)) return 'fanatic';
  // Never into an Assault Engineer, a SS counter (the A15.3 EX: a German 2-4-7 to a 2-4-8, not the SS 3-4-8) or a
  // Volksgrenadier (A25.13: "Neither Heat of Battle nor ELR Replacement can transform a non-Volksgrenadier MMC into a
  // Volksgrenadier MMC").
  // A Polish counter (A25.9: the eagle) hardens into a Polish one, any other never does.
  const polish = (id: string) => id.endsWith('.po');
  const same = Object.values(all).filter((x): x is MmcDef => (x.kind === 'squad' || x.kind === 'hs') && x.kind === d.kind && x.nationality === d.nationality && !x.unarmed && !/\.(s?ae|s)$/.test(x.id) && !isVg(x.id) && polish(x.id) === polish(d.id));
  const ok = same.filter((x) => CLASS.indexOf(x.quality) > CLASS.indexOf(d.quality) && x.fp >= d.fp && x.range >= d.range && x.morale >= d.morale);
  const next = Math.min(...ok.map((x) => CLASS.indexOf(x.quality)));
  const gain = (x: MmcDef) => x.fp - d.fp + (x.range - d.range) + (x.morale - d.morale);
  const best = ok.filter((x) => CLASS.indexOf(x.quality) === next).sort((a, b) => gain(a) - gain(b) || (a.id < b.id ? -1 : 1));
  if (best.length > 1) expect(gain(best[0]!), `${d.id}: two least gains`).toBeLessThan(gain(best[1]!));
  return best[0]!.id;
}

describe('A15.3 Battle Hardening over the full ASL counter set', () => {
  it('every armed squad and HS has the exchange the rule gives', () => {
    const all = counters();
    const sk3 = sk3Counters();
    const baseAndAsl = new Set([...Object.keys(sk3), ...Object.keys(aslExtraCounters(sk3))]);
    const mmcs = Object.values(all).filter((d): d is MmcDef => (d.kind === 'squad' || d.kind === 'hs') && !d.unarmed && baseAndAsl.has(d.id));
    expect(mmcs.length).toBeGreaterThan(50);
    for (const d of mmcs) expect(d.battleHardening, d.id).toBe(derive(all, d));
  });

  it('the rule\'s own cases: a German 2-4-7 HS to a 2-4-8, not the SS 3-4-8 (A15.3 EX); 4-2-6 to 5-2-7, 2-2-7 to 3-2-8 (A25.2); never a German 5-4-8', () => {
    const all = counters();
    expect((all['ge.247h'] as MmcDef).battleHardening).toBe('ge.248h');
    expect((all['ru.426'] as MmcDef).battleHardening).toBe('ru.527');
    expect((all['ru.227h'] as MmcDef).battleHardening).toBe('ru.328h');
    expect(Object.values(all).some((d) => (d as MmcDef).battleHardening === 'ge.548')).toBe(false);
    // The SS are elite Class troops (A25.11): Battle Hardened, they become Fanatic.
    expect(all['ge.658.s']).toMatchObject({ quality: 'E', battleHardening: 'fanatic' });
    expect(all['ge.348h.s']).toMatchObject({ quality: 'E', battleHardening: 'fanatic' });
  });

  it('leaders go one grade up: 6+1, 7-0, 8-0, 8-1, 9-1, 9-2, 10-2, 10-3, then Fanatic; the 10-3 is Replaced by a 10-2', () => {
    const all = counters();
    for (const n of ['ge', 'ru', 'am', 'br', 'it', 'al']) {
      const chain = ['L61', 'L70', 'L80', 'L81', 'L91', 'L92', 'L102', 'L103'];
      chain.forEach((l, i) => expect((all[`${n}.${l}`] as SmcDef).battleHardening, `${n}.${l}`).toBe(chain[i + 1] ? `${n}.${chain[i + 1]}` : 'fanatic'));
      expect(all[`${n}.L103`]).toMatchObject({ morale: 10, leadership: -3, elrReplacement: `${n}.L102` });
    }
  });

  it('the Starter Kit counter sets have none of it', () => {
    const sk = staticsFor(ALL_SCENARIOS.find((s) => s.ruleset !== 'full-asl' && s.id.startsWith('sk'))!).counters;
    expect(Object.values(sk).some((d) => (d as MmcDef).battleHardening !== undefined || (d as SmcDef).hero !== undefined)).toBe(false);
  });
});

describe('the hero counters (ASLRB A15.2, A17.1)', () => {
  it('each nationality has a 1-4-9 hero with no broken side and no leadership, its VASL Hero face and its wounded 1-3-8 back', () => {
    const all = counters();
    for (const n of ['ge', 'ru', 'am', 'br', 'it', 'al']) {
      expect(all[`${n}.hero`]).toMatchObject({ kind: 'leader', morale: 9, brokenMorale: 9, leadership: 0, hero: { fp: 1, range: 4 } });
      expect(ASSETS.counters[`${n}.hero`]).toEqual({ front: `counters/${n}Hero.webp`, back: `counters/${n}Herob.webp` });
    }
  });

  it('the Heroic marker, its wounded face, and the Berserk counter are imported (A15.21, A15.4)', () => {
    for (const m of ['Heroic', 'HeroicB', 'Berserk']) expect(ASSETS.markers[m], m).toBe(`markers/${m}.webp`);
  });
});

describe('A25.22, A25.224: the Commissar counters in the full ASL set', () => {
  it('the 10-0, 9-0 and 8+1 Commissars with their VASL art; not subject to Unit Substitution (A25.221): no Replacement, no Battle Hardening (A15.3)', () => {
    const all = counters();
    const c = ['ru.L100c', 'ru.L90c', 'ru.L8p1c'].map((id) => all[id] as SmcDef);
    expect(c.map((d) => [d.morale, d.leadership, d.commissar, d.elrReplacement])).toEqual([[10, 0, true, undefined], [9, 0, true, undefined], [8, 1, true, undefined]]);
    expect(c.map((d) => d.battleHardening)).toEqual([undefined, undefined, undefined]);
    for (const d of c) expect(ASSETS.counters[d.id]?.front, d.id).toBeTruthy();
    // No other counter is a Commissar.
    expect(Object.values(all).filter((d) => (d as SmcDef).commissar).map((d) => d.id).sort()).toEqual(['ru.L100c', 'ru.L8p1c', 'ru.L90c']);
  });
});
