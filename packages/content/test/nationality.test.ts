import { describe, expect, it } from 'vitest';
import type { GameState } from '@asl/engine';
import { isSsUnit, type CounterDef, type MmcDef, type ScenarioDef } from '@asl/rules';
import { AE_BPV, ALL_SCENARIOS, ASSETS, COUNTERS, LATE_WAR_SS_CHAINS, POLISH_COUNTERS, SS_CLASS, engineFor, newGame, scenarioById, staticsFor } from '../src';

/*
 * The German and Russian counters of the full ASL set (ASLRB A25.01, A25.11, A25.111, A25.13): the Assault Engineers, the
 * SS, the Volksgrenadiers, and the Late War SS SSR's progression; the `smoke-exponent` SSR against an Assault Engineer. The
 * Allied Minor counters (A25.9): the Polish counters with the eagle and the plain broken sides.
 */

const bed = scenarioById('asl-testbed')!;
const full = (ssr: ScenarioDef['ssr'] = []): Record<string, CounterDef> => staticsFor({ ...bed, ssr }).counters;
const mmc = (all: Record<string, CounterDef>, id: string) => all[id] as MmcDef;

describe('A25.13: the Volksgrenadiers', () => {
  it('the VASL 5-3-7 and 2-3-7 with the square "2": 2nd Line, the chart\'s BPV, Replaced by the German Conscripts, Fanatic on Battle Hardening', () => {
    const all = full();
    expect(all['ge.537']).toMatchObject({ kind: 'squad', quality: '2', fp: 5, range: 3, morale: 7, brokenMorale: 7, assaultFire: true, sprayingFire: true, smoke: 1, bpv: 9, reducesTo: 'ge.237h.vg', elrReplacement: 'ge.436', battleHardening: 'fanatic' });
    expect(all['ge.237h.vg']).toMatchObject({ kind: 'hs', quality: '2', fp: 2, range: 3, morale: 7, brokenMorale: 6, bpv: 3, elrReplacement: 'ge.236h', battleHardening: 'fanatic' });
    expect(ASSETS.counters['ge.537']).toEqual({ front: 'counters/ge537S.webp', back: 'counters/ges7b.webp' });
    expect(ASSETS.counters['ge.237h.vg']).toEqual({ front: 'counters/ge237H2.webp', back: 'counters/geh6b.webp' });
  });

  it('neither Heat of Battle nor ELR Replacement makes a non-Volksgrenadier into one', () => {
    const all = full();
    const vg = new Set(['ge.537', 'ge.237h.vg']);
    for (const d of Object.values(all) as MmcDef[]) {
      if (vg.has(d.id)) continue;
      expect(vg.has(d.battleHardening ?? ''), d.id).toBe(false);
      expect(vg.has(d.elrReplacement ?? ''), d.id).toBe(false);
    }
  });
});

describe('A25.01: the Assault Engineers', () => {
  it('every AE counter is elite with the chart\'s BPV and becomes Fanatic, keeping its counter, on Battle Hardening', () => {
    const all = full();
    for (const [id, bpv] of Object.entries(AE_BPV)) expect(all[id], id).toMatchObject({ quality: 'E', bpv, battleHardening: 'fanatic' });
    expect(Object.keys(all).filter((id) => /\.s?ae$/.test(id)).sort()).toEqual(Object.keys(AE_BPV).sort());
  });

  it('Replaced by a lower quality unit it loses its status (a plain counter); an underscored AE squad splits into its own AE HS (A1.23)', () => {
    const all = full();
    expect(mmc(all, 'ru.628.ae').elrReplacement).toBe('ru.527');
    expect(mmc(all, 'ru.328h.ae').elrReplacement).toBe('ru.227h');
    expect(mmc(all, 'ge.548.ae').elrReplacement).toBe('ge.447');
    expect(mmc(all, 'it.447.ae').elrReplacement).toBe('it.346');
    expect(mmc(all, 'al.458.ae').elrReplacement).toBe('al.457');
    expect(mmc(all, 'ge.838.ae')).toMatchObject({ elrExempt: true, reducesTo: 'ge.338h.ae' });
    expect(mmc(all, 'ge.838.ae').elrReplacement).toBeUndefined();
    expect(mmc(all, 'am.747.ae')).toMatchObject({ elrExempt: true, reducesTo: 'am.337h.ae' });
  });

  it('the smoke-exponent SSR raises a plain 7-4-7 but never the AE 7-4-7\'s printed 5; a lowering stands', () => {
    const template = newGame(bed, 'nationality').state;
    const exponent = (add: number) => {
      const engine = engineFor({ ...bed, ssr: [{ module: 'smoke-exponent', params: { def: ['am.747', 'am.747.ae'], add } }] });
      const state: GameState = {
        ...template,
        pieces: {
          ae: { id: 'ae', defId: 'am.747.ae', side: template.attacker, loc: { kind: 'hex', hex: 'uB2' }, tags: {} },
          p: { id: 'p', defId: 'am.747', side: template.attacker, loc: { kind: 'hex', hex: 'uB3' }, tags: {} },
        },
      } as GameState;
      const env = engine.env(state);
      return ['ae', 'p'].map((unit) => env.query('unit.smoke', { unit }, 0));
    };
    expect(exponent(1)).toEqual([5, 4]);
    expect(exponent(-1)).toEqual([4, 2]);
  });
});

describe('A25.11: the SS', () => {
  it('every SS counter has its Class and BPV from the chart; the early-war 4-6-8 is imported with its 2-4-8 HS', () => {
    const all = full();
    for (const [id, [quality, bpv]] of Object.entries(SS_CLASS)) expect(all[id], id).toMatchObject({ quality, bpv });
    expect(all['ge.468.s']).toMatchObject({ fp: 4, range: 6, morale: 8, brokenMorale: 9, elrExempt: true, reducesTo: 'ge.248h.s', battleHardening: 'fanatic' });
    expect(ASSETS.counters['ge.468.s']).toEqual({ front: 'counters/ge468Ss.webp', back: 'counters/ges9b.webp' });
  });

  it('without the Late War SS SSR the counters stand on their own (Q&A to A25.11): underscored, no Replacement', () => {
    const all = full();
    for (const id of ['ge.658.s', 'ge.548.s', 'ge.447.s', 'ge.348h.s']) expect(all[id], id).toMatchObject({ elrExempt: true });
    expect(mmc(all, 'ge.548.s').elrReplacement).toBeUndefined();
  });
});

describe('A25.111: Late War SS by SSR', () => {
  const lw = () => full([{ module: 'late-war-ss', params: { side: 'ge' } }]);

  it('the progression: 6-5-8 → 5-4-8 → 4-4-7 → 4-3-6, 4-6-8 → 4-4-7, the HS likewise; the 8-3-8/3-3-8 untouched', () => {
    const all = lw();
    const chain = (id: string): string[] => [id, ...(mmc(all, id).elrReplacement ? chain(mmc(all, id).elrReplacement!) : [])];
    expect(chain('ge.658.s')).toEqual(['ge.658.s', 'ge.548.s', 'ge.447.s', 'ge.436.s']);
    expect(chain('ge.468.s')).toEqual(['ge.468.s', 'ge.447.s', 'ge.436.s']);
    expect(chain('ge.348h.s')).toEqual(['ge.348h.s', 'ge.238h.s', 'ge.237h.s', 'ge.236h.s']);
    expect(chain('ge.248h.s')).toEqual(['ge.248h.s', 'ge.237h.s', 'ge.236h.s']);
    expect(chain('ge.548.sae')).toEqual(['ge.548.sae', 'ge.447.s', 'ge.436.s']);
    expect(all['ge.838.s']).toMatchObject({ elrExempt: true, battleHardening: 'fanatic' });
    expect(mmc(all, 'ge.838.s').elrReplacement).toBeUndefined();
  });

  it('never underscored (so A19.13 Replaces them), elite, and Battle Hardening runs the reverse, 4-4-7 to 4-6-8', () => {
    const all = lw();
    for (const id of Object.keys(LATE_WAR_SS_CHAINS)) expect(mmc(all, id).elrExempt, id).toBe(false);
    expect(['ge.548.s', 'ge.447.s', 'ge.238h.s', 'ge.237h.s'].map((id) => mmc(all, id).quality)).toEqual(['E', 'E', 'E', 'E']);
    expect(Object.fromEntries(['ge.548.s', 'ge.447.s', 'ge.658.s', 'ge.468.s', 'ge.238h.s', 'ge.237h.s', 'ge.348h.s', 'ge.248h.s'].map((id) => [id, mmc(all, id).battleHardening]))).toEqual({
      'ge.548.s': 'ge.658.s',
      'ge.447.s': 'ge.468.s',
      'ge.658.s': 'fanatic',
      'ge.468.s': 'fanatic',
      'ge.238h.s': 'ge.348h.s',
      'ge.237h.s': 'ge.248h.s',
      'ge.348h.s': 'fanatic',
      'ge.248h.s': 'fanatic',
    });
  });

  it('a SS MMC Replaced by a Conscript is Inexperienced and no longer SS: it Battle Hardens as a German Conscript', () => {
    const all = lw();
    expect(all['ge.436.s']).toMatchObject({ quality: 'C', battleHardening: 'ge.447' });
    expect(all['ge.236h.s']).toMatchObject({ quality: 'C', battleHardening: 'ge.237h' });
    const template = newGame(bed, 'nationality').state;
    const engine = engineFor({ ...bed, ssr: [{ module: 'late-war-ss', params: { side: 'ge' } }] });
    const state = { ...template, pieces: { c: { id: 'c', defId: 'ge.436.s', side: 'ge', loc: { kind: 'hex', hex: 'uB2' }, tags: {} }, s: { id: 's', defId: 'ge.447.s', side: 'ge', loc: { kind: 'hex', hex: 'uB3' }, tags: {} } } } as GameState;
    const env = engine.env(state);
    expect(isSsUnit(env, state.pieces['c']!)).toBe(false);
    expect(isSsUnit(env, state.pieces['s']!)).toBe(true);
    expect(env.query('unit.inexperienced', { unit: 'c' }, false)).toBe(true);
  });

  it('the Starter Kit counter sets have none of it', () => {
    const sk = staticsFor(ALL_SCENARIOS.find((s) => s.ruleset !== 'full-asl' && s.id.startsWith('sk'))!).counters;
    expect(Object.keys(sk).some((id) => /\.(s|sae|ae|vg)$/.test(id) || id === 'ge.537')).toBe(false);
  });
});

describe('A25.9: the Allied Minor counters', () => {
  it('the Polish counters with the eagle: broken Morale +1 and Assault Fire printed, the chart\'s BPV, their own chains and hardening', () => {
    const all = full();
    expect(all['al.458.po']).toMatchObject({ kind: 'squad', quality: 'E', fp: 4, range: 5, morale: 8, brokenMorale: 8, assaultFire: true, smoke: 1, bpv: 13, reducesTo: 'al.248h.po', elrReplacement: 'al.457.po', battleHardening: 'fanatic' });
    expect(all['al.457.po']).toMatchObject({ kind: 'squad', quality: '1', fp: 4, range: 5, morale: 7, brokenMorale: 7, assaultFire: true, bpv: 8, reducesTo: 'al.237h.po', elrReplacement: 'al.437', battleHardening: 'al.458.po' });
    expect(all['al.248h.po']).toMatchObject({ kind: 'hs', quality: 'E', morale: 8, brokenMorale: 7, bpv: 6, elrReplacement: 'al.237h.po', battleHardening: 'fanatic' });
    expect(all['al.237h.po']).toMatchObject({ kind: 'hs', quality: '1', morale: 7, brokenMorale: 6, bpv: 3, elrReplacement: 'al.227h', battleHardening: 'al.248h.po' });
    expect(all['al.228c.po']).toMatchObject({ kind: 'crew', morale: 8, brokenMorale: 8, bpv: 8 });
    // One more than the plain Allied Minor counter's broken side.
    expect(mmc(all, 'al.458.po').brokenMorale).toBe(mmc(all, 'al.458').brokenMorale + 1);
    expect(mmc(all, 'al.457.po').brokenMorale).toBe(mmc(all, 'al.457').brokenMorale + 1);
    for (const id of Object.keys(POLISH_COUNTERS)) expect(ASSETS.counters[id]?.front, id).toMatch(/_po\.webp$/);
    // No plain counter Battle Hardens or is Replaced into a Polish one.
    for (const d of Object.values(all) as MmcDef[]) if (!d.id.endsWith('.po')) expect([d.battleHardening, d.elrReplacement].some((x) => x?.endsWith('.po')), d.id).toBe(false);
  });

  it('the plain Allied Minor broken side is one less than unbroken for squads and crews, two less for half-squads, as the chart prints it, in both counter sets', () => {
    const all = full();
    expect(Object.fromEntries(['al.458', 'al.457', 'al.437'].map((id) => [id, [mmc(all, id).morale, mmc(all, id).brokenMorale]]))).toEqual({ 'al.458': [8, 7], 'al.457': [7, 6], 'al.437': [7, 6] });
    expect(Object.fromEntries(['al.248h', 'al.237h', 'al.227h', 'al.248h.ae', 'al.228c', 'al.127c'].map((id) => [id, mmc(all, id).brokenMorale]))).toEqual({ 'al.248h': 6, 'al.237h': 5, 'al.227h': 5, 'al.248h.ae': 6, 'al.228c': 7, 'al.127c': 6 });
    // The Polish eagle's +1 on the counter (A25.9) over the plain half-squad.
    expect(mmc(all, 'al.248h.po').brokenMorale).toBe(mmc(all, 'al.248h').brokenMorale + 1);
    const sk = staticsFor(ALL_SCENARIOS.find((s) => s.ruleset !== 'full-asl' && s.id.startsWith('sk'))!).counters;
    expect((sk['al.458'] as MmcDef | undefined)?.brokenMorale ?? 7).toBe(7);
    expect((sk['al.248h'] as MmcDef | undefined)?.brokenMorale ?? 6).toBe(6);
    expect(Object.keys(sk).some((id) => id.endsWith('.po'))).toBe(false);
  });
});
