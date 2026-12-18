import { describe, expect, it } from 'vitest';
import { VB_NO_ENEMY, volBreakIllegal, VOL_BREAK_DECISION } from '@asl/rules';
import { fixtureActions, fixturesFor, newGame, scenarioById } from '../src';
import { slow } from '../../../testing/slow';

/* The Morale test bed (T10) fixtures (ASLRB A10.41, A10.8, A19.12, A19.13, A19.131), built as the app builds them. */

const build = (id: string, seed = 'fixture-test') => {
  const g = newGame(scenarioById('asl-testbed-morale')!, seed);
  let s = g.state;
  for (const a of fixtureActions(g.engine, s, id)) s = g.engine.submit(s, a).state;
  return { engine: g.engine, s };
};
const unit = (s: ReturnType<typeof build>['s'], side: string, def: string, n = 1) => Object.values(s.pieces).filter((p) => p.side === side && p.defId === def).sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;

describe('T10 Morale fixtures', () => {
  it('lists them', () => {
    expect(fixturesFor('asl-testbed-morale').map((f) => f.id)).toEqual(['vol-break', 'disrupted', 'underscored', 'fanatic', 'ammo-shortage', 'ammo-lane', 'plus-one-leader']);
  });

  it('vol-break: the Russian Voluntary Break step offers the 4-4-7 in P5 and greys the 4-2-6 in C2 (A10.41)', () => {
    const { engine, s } = build('vol-break');
    expect(s.phase).toBe('RtPh');
    expect(engine.currentDecision(s)).toMatchObject({ kind: VOL_BREAK_DECISION, owner: 'ru' });
    const offered = engine.legalActions(s, 'ru').filter((a) => a.type === 'rout.volBreak').map((a) => a['unit']);
    expect(offered).toContain(unit(s, 'ru', 'ru.447', 3));
    expect(volBreakIllegal(engine.env(s), unit(s, 'ru', 'ru.426', 1))).toBe(VB_NO_ENEMY);
  }, slow(60_000));

  it('disrupted: a Russian unit is Disrupted in the RPh, and its Self-Rally is refused (A19.12)', () => {
    const { engine, s } = build('disrupted');
    expect(s.phase).toBe('RPh');
    const d = Object.values(s.pieces).filter((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.tags['disrupted'] === true);
    expect(d.length).toBeGreaterThan(0);
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'rally.selfRally' && d.some((p) => p.id === a['unit']))).toBe(false);
  }, slow(60_000));

  it('underscored, fanatic, ammo-shortage, ammo-lane: the positions', () => {
    const u = build('underscored');
    expect(u.s.phase).toBe('PFPh');
    expect(u.engine.env(u.s).query('fire.illegal', { decl: { units: [unit(u.s, 'ru', 'ru.458', 1)], sw: [], target: 'uS6' }, mode: 'prep', side: 'ru' }, null)).toBeNull();
    const fz = build('fanatic');
    const f1 = unit(fz.s, 'ru', 'ru.458', 1);
    expect(fz.s.pieces[f1]!.tags['fanatic']).toBe(true);
    expect(fz.engine.env(fz.s).query('unit.morale', { unit: f1 }, 0)).toBe(9);
    const a = build('ammo-shortage');
    const lmg = Object.values(a.s.pieces).find((p) => p.defId === 'ge.LMG')!.id;
    expect(a.s.phase).toBe('PFPh');
    expect(a.engine.env(a.s).query('sw.breakdown', { sw: lmg, user: unit(a.s, 'ge', 'ge.467', 3) }, null)).toBe(11);
    const l = build('ammo-lane');
    expect(l.s.phase).toBe('MPh');
  }, slow(120_000));

  it('plus-one-leader: the 6+1 who passed adds his +1 to the 4-4-7\'s check (A10.72)', () => {
    const { engine, s } = build('plus-one-leader');
    expect([s.turn, s.attacker, s.phase]).toEqual([1, 'ge', 'PFPh']);
    const l = unit(s, 'ru', 'ru.L61');
    const sq = unit(s, 'ru', 'ru.447', 3);
    expect([l, sq].map((id) => (s.pieces[id]!.loc as { hex: string }).hex)).toEqual(['uP5', 'uP5']);
    // IFT DR 1+2 at P5 (a MC result); the 6+1 rolls 1+2 and passes; the 4-4-7 rolls 2+2.
    engine.forceDice(1, 2, 1, 2, 2, 2);
    const d = engine.currentDecision(s)!;
    const t = engine.submit(s, { type: 'fire', decl: { units: [unit(s, 'ge', 'ge.467', 1), unit(s, 'ge', 'ge.467', 2)], sw: [], target: 'uP5' }, side: 'ge', decisionId: d.id } as never);
    const checks = t.events.filter((e) => e.type === 'sk1.check').map((e) => e.payload as { unit: string; outcome: string; dr: number; final: number; explain?: { label: string }[] });
    expect(checks.find((c) => c.unit === l)?.outcome).toBe('passed');
    const c = checks.find((x) => x.unit === sq)!;
    expect(c.explain?.map((x) => x.label)).toContain('+1 leader');
  }, slow(60_000));
});
