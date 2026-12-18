import { describe, expect, it } from 'vitest';
import type { Action, GameState, LoggedEvent } from '@asl/engine';
import { encirclementState, fortifiedState, isEncircled, knownEnemiesFrom, statics } from '@asl/rules';
import { ASL_SCENARIOS, FixtureBuilder, fixtureActions, fixturesFor, newGame, scenarioById } from '../src';
import { turnBoundaryCheck } from './randomPlayChecks';

/*
 * The Heat of Battle test bed (T13) and its fixtures (ASLRB A15.1, A15.21, A15.23, A15.24, A15.3, A15.4, A15.43, A15.432,
 * A15.5, A17.2, B23.922), built as the app builds them. The fire fixtures stop on what the dice give, so each is built from
 * the first seed whose dice reach it.
 */

const build = (id: string, seed = 'fixture-test') => {
  const g = newGame(scenarioById('asl-testbed-hob')!, seed);
  let s = g.state;
  const events: LoggedEvent[] = [];
  for (const a of fixtureActions(g.engine, s, id)) {
    const t = g.engine.submit(s, a);
    s = t.state;
    events.push(...t.events);
  }
  return { engine: g.engine, s, events };
};
type Built = ReturnType<typeof build>;
/** The fixture built from the first seed (hob-1, hob-2, ...) whose dice bring it to where `done` holds. */
const reaching = (id: string, done: (b: Built) => boolean, tries = 200) => {
  for (let n = 1; n <= tries; n++) {
    const b = build(id, `hob-${n}`);
    if (done(b)) return b;
  }
  throw new Error(`${id}: no seed of ${tries} reached it`);
};
const unit = (s: GameState, side: string, def: string, n = 1) =>
  Object.values(s.pieces)
    .filter((p) => p.side === side && p.defId === def)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[n - 1]!.id;
const hexOf = (s: GameState, id: string) => (s.pieces[id]!.loc as { hex: string }).hex;
const decide = (b: Built, a: Record<string, unknown>) => {
  const d = b.engine.currentDecision(b.s)!;
  return b.engine.submit(b.s, { ...a, side: d.owner, decisionId: d.id } as Action);
};
const fireOk = (b: Built, decl: Record<string, unknown>) =>
  b.engine.validate(b.s, {
    type: 'fire',
    decl,
    side: 'ge',
    decisionId: b.engine.currentDecision(b.s)!.id,
  } as Action);

describe('T13 Heat of Battle test bed', () => {
  it('is T1 with touching setup areas, a 4-2-6 and a 9-1 more for the Russians, an 8-1, a hero, an SS 6-5-8 and a 4-3-6 more for the Germans', () => {
    const t13 = scenarioById('asl-testbed-hob')!;
    expect(ASL_SCENARIOS).toContain(t13);
    expect(t13).toMatchObject({
      number: 'T13',
      ruleset: 'full-asl',
      victory: [{ kind: 'eliminateCvp', side: 'ge', cvp: 12 }],
    });
    const units = (side: string) =>
      t13.forces.find((f) => f.side === side)!.units.map((u) => `${u.def}x${u.count}`);
    expect(units('ru')).toEqual(expect.arrayContaining(['ru.426x1', 'ru.L91x1']));
    expect(units('ge')).toEqual(
      expect.arrayContaining(['ge.L81x1', 'ge.herox1', 'ge.658.sx1', 'ge.436x1']),
    );
    expect(t13.ssr.map((r) => r.module)).toEqual([
      'fortified-buildings',
      'fanatic',
      'heroic',
      'set-up-berserk',
      'set-up-berserk',
      'set-up-wounded',
    ]);
    expect(fixturesFor('asl-testbed-hob').map((f) => f.id)).toEqual([
      'hob-fire',
      'hob-harden',
      'hob-berserk-charge',
      'hob-berserk-ovr',
      'hob-berserk-fortified',
      'encircled-berserk',
      'hob-hero',
      'hob-heroic',
      'hob-carry',
      'hob-surrender',
      'sniper-check-pin',
      'sniper-check-kill',
      'sniper-pinned',
    ]);
  });
});

describe('T13 Heat of Battle fixtures', () => {
  it('hob-fire: the German PFPh fire reaches an Original 2; its Heat of Battle DR, DRM and results follow the table (A15.1)', () => {
    const b = reaching('hob-fire', (x) => x.events.some((e) => e.type === 'asl.hob'));
    expect(b.s.phase).toBe('PFPh');
    const hob = b.events.filter((e) => e.type === 'asl.hob');
    expect(hob).toHaveLength(1);
    const ev = hob[0]!.payload as {
      unit: string;
      dr: number;
      drm: number;
      final: number;
      results: string[];
      explain: { label: string }[];
      treated?: { to: string };
    };
    expect(ev.final).toBe(ev.dr + ev.drm);
    // The DRM is the sum of its listed parts; every Russian takes +2.
    expect(ev.explain.reduce((n, x) => n + Number(x.label.split(' ')[0]), 0)).toBe(ev.drm);
    expect(ev.explain.map((x) => x.label)).toContain('+2 Russian');
    const table =
      ev.final >= 12
        ? ['surrender']
        : ev.final >= 9
          ? ['berserk']
          : [...(ev.final <= 6 ? ['hero'] : []), ...(ev.final >= 5 ? ['harden'] : [])];
    if (!ev.treated) expect(ev.results).toEqual(table);
  }, 120_000);

  it('hob-harden: the Russian owner is asked; accepted, the counter is exchanged; refused, nothing changes (A15.3)', () => {
    const b = reaching(
      'hob-harden',
      (x) => x.engine.currentDecision(x.s)?.kind === 'asl.hobHarden',
    );
    const d = b.engine.currentDecision(b.s)!;
    expect(d.owner).toBe('ru');
    const { unit: u, from, to } = d.data as { unit: string; from: string; to: string };
    expect(b.s.pieces[u]!.defId).toBe(from);
    const answers = b.engine
      .legalActions(b.s, 'ru')
      .filter((a) => a.type === 'hob.harden')
      .map((a) => a['accept']);
    expect(answers.sort()).toEqual([false, true]);
    const yes = decide(b, { type: 'hob.harden', accept: true });
    expect(yes.events.find((e) => e.type === 'asl.hob.hardened')?.payload).toMatchObject({
      unit: u,
      from,
      to,
      accepted: true,
    });
    if (to === 'fanatic') expect(yes.state.pieces[u]!.tags['fanatic']).toBe(true);
    else if (yes.state.pieces[u]) expect(yes.state.pieces[u]!.defId).not.toBe(from);
    const no = decide(b, { type: 'hob.harden', accept: false });
    expect(no.events.find((e) => e.type === 'asl.hob.hardened')?.payload).toMatchObject({
      unit: u,
      accepted: false,
    });
    expect(
      no.events.some(
        (e) => e.type === 'piece.replaced' && (e.payload as { reason?: string }).reason === 'bh',
      ),
    ).toBe(false);
  }, 120_000);

  it('hob-surrender: a Final DR ≥ 12 beside the Germans: broken, Disrupted, the German asked to take it (A15.5)', () => {
    const b = reaching(
      'hob-surrender',
      (x) => x.engine.currentDecision(x.s)?.kind === 'asl.surrender',
    );
    const d = b.engine.currentDecision(b.s)!;
    expect(d).toMatchObject({ kind: 'asl.surrender', owner: 'ge', data: { why: 'heatOfBattle' } });
    const r = (d.data as { units: string[] }).units[0]!;
    expect(b.s.pieces[r]!.tags).toMatchObject({ broken: true, disrupted: true });
    expect(
      b.events.some(
        (e) => e.type === 'asl.hob.surrender' && (e.payload as { unit: string }).unit === r,
      ),
    ).toBe(true);
    const types = new Set(b.engine.legalActions(b.s, 'ge').map((a) => a.type));
    expect(types.has('surrender.accept')).toBe(true);
    expect(types.has('surrender.refuse')).toBe(true);
  }, 300_000);

  // The berserk charge's own decisions are not asserted here; the position and the side to move are.
  it('hob-berserk-charge: the Russian MPh; the berserk 4-4-7 and 7-0 in O7, two Known Germans equidistant in LOS (A15.43)', () => {
    const b = build('hob-berserk-charge');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ru', 'MPh']);
    const sq = unit(b.s, 'ru', 'ru.447', 3);
    const l70 = unit(b.s, 'ru', 'ru.L70');
    for (const id of [sq, l70])
      expect(b.s.pieces[id]).toMatchObject({
        loc: { kind: 'hex', hex: 'uO7' },
        tags: { berserk: true },
      });
    const env = b.engine.env(b.s);
    const map = statics(env).map;
    const known = knownEnemiesFrom(env, 'ru', 'uO7').map((p) => hexOf(b.s, p.id));
    const near = Math.min(...known.map((h) => map.distance('uO7', h)));
    expect([...new Set(known.filter((h) => map.distance('uO7', h) === near))].sort()).toEqual([
      'uR5',
      'uR6',
    ]);
    const lmg = unit(b.s, 'ge', 'ge.LMG');
    expect(b.s.pieces[lmg]!.loc).toEqual({ kind: 'held', by: unit(b.s, 'ge', 'ge.467', 3) });
    expect(hexOf(b.s, unit(b.s, 'ge', 'ge.L81'))).toBe('uR6');
    expect(b.engine.currentDecision(b.s)?.owner).toBe('ru');
  }, 60_000);

  it('hob-berserk-ovr: the berserk 4-4-7 in O10, its nearest Known enemy the lone 8-0 in Q10 (A15.432)', () => {
    const b = build('hob-berserk-ovr');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ru', 'MPh']);
    const sq = unit(b.s, 'ru', 'ru.447', 2);
    expect(b.s.pieces[sq]).toMatchObject({
      loc: { kind: 'hex', hex: 'uO10' },
      tags: { berserk: true },
    });
    const env = b.engine.env(b.s);
    const map = statics(env).map;
    const known = knownEnemiesFrom(env, 'ru', 'uO10').sort(
      (x, y) => map.distance('uO10', hexOf(b.s, x.id)) - map.distance('uO10', hexOf(b.s, y.id)),
    );
    expect(known[0]!.defId).toBe('ge.L80');
    expect(hexOf(b.s, known[0]!.id)).toBe('uQ10');
    expect(
      Object.values(b.s.pieces)
        .filter((p) => p.loc.kind === 'hex' && p.loc.hex === 'uQ10')
        .map((p) => p.defId),
    ).toEqual(['ge.L80']);
  }, 60_000);

  it('hob-berserk-fortified: the German MPh; the berserk 4-4-7 in Q4 beside the Fanatic 4-5-8 in the fortified P3 (B23.922)', () => {
    const b = build('hob-berserk-fortified');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ge', 'MPh']);
    const env = b.engine.env(b.s);
    expect(fortifiedState(env)?.locations).toEqual(['uP2', 'uP3']);
    const g = unit(b.s, 'ge', 'ge.447', 1);
    expect(b.s.pieces[g]).toMatchObject({
      loc: { kind: 'hex', hex: 'uQ4' },
      tags: { berserk: true },
    });
    const r = unit(b.s, 'ru', 'ru.458', 2);
    expect(b.s.pieces[r]).toMatchObject({
      loc: { kind: 'hex', hex: 'uP3' },
      tags: { fanatic: true },
    });
    expect(knownEnemiesFrom(env, 'ge', 'uQ4').map((p) => p.id)).toContain(r);
    expect(b.engine.currentDecision(b.s)?.owner).toBe('ge');
  }, 60_000);

  it('encircled-berserk: P1 and P7 seal Q4; the Good Order 4-4-7 is Encircled into the next Player Turn, the berserk one never (A7.7)', () => {
    const b = build('encircled-berserk', 'hob-1');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ru', 'PFPh']);
    const mad = unit(b.s, 'ge', 'ge.447', 1);
    const sane = unit(b.s, 'ge', 'ge.447', 2);
    expect(b.s.pieces[mad]).toMatchObject({ loc: { kind: 'hex', hex: 'uQ4' }, tags: { berserk: true } });
    expect(b.s.pieces[sane]!.loc).toMatchObject({ kind: 'hex', hex: 'uQ4' });
    expect(b.s.pieces[sane]!.tags['berserk']).toBeUndefined();
    const f = new FixtureBuilder(b.engine, b.s);
    for (const n of [1, 2]) {
      f.act({ type: 'fire', decl: { units: [unit(f.state, 'ru', 'ru.447', n)], sw: [], target: 'uQ4' } });
      f.settle('ru');
    }
    expect(f.events.find((e) => e.type === 'asl.encircled')?.payload).toMatchObject({ loc: 'uQ4', side: 'ge', kind: 'fire' });
    let env = f.engine.env(f.state);
    expect(isEncircled(env, sane)).toBe(true);
    expect(isEncircled(env, mad)).toBe(false);
    expect(env.query('unit.morale', { unit: mad, check: 'IFT NMC' }, 7)).toBe(env.query('unit.morale', { unit: mad }, 7));
    // The German Player Turn: the counter stays while the Good Order squad does; its fire takes +1, the berserk squad's not.
    f.until('PFPh', { turn: 2, attacker: 'ge' });
    env = f.engine.env(f.state);
    expect(encirclementState(env).fire['uQ4']).toMatchObject({ side: 'ge' });
    const drm = (firer: string) =>
      env.explain('fire.drm', { attack: { mode: 'prep', side: 'ge', target: 'uP3', parts: [{ piece: firer, firer, kind: 'inherent', hex: 'uQ4', range: 4, dist: 1 }], targets: [], hindrance: 0 } }, 0);
    expect(drm(sane).trace.some((x) => x.id === 'asl.encircle.firer' && !x.suppressedBy)).toBe(true);
    expect(drm(mad).trace.some((x) => x.id === 'asl.encircle.firer' && !x.suppressedBy)).toBe(false);
  }, 60_000);

  it('hob-hero: the hero with the LMG in Q6 beside the 4-6-7 and the 8-1; a FG with him takes his -1, the 8-1 does not direct him (A15.23, A15.24)', () => {
    const b = build('hob-hero');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ge', 'PFPh']);
    const hero = unit(b.s, 'ge', 'ge.hero');
    const sq = unit(b.s, 'ge', 'ge.467', 1);
    const l81 = unit(b.s, 'ge', 'ge.L81');
    const lmg = unit(b.s, 'ge', 'ge.LMG');
    expect(hexOf(b.s, hero)).toBe('uQ6');
    expect(b.s.pieces[lmg]!.loc).toEqual({ kind: 'held', by: hero });
    expect([hexOf(b.s, sq), hexOf(b.s, l81)]).toEqual(['uR6', 'uR6']);
    expect(fireOk(b, { units: [], sw: [lmg], target: 'uP6' })).toBeNull();
    expect(fireOk(b, { units: [hero, sq], sw: [], target: 'uP6' })).toBeNull();
    // A hero is no leader: he directs nothing (A15.2); the 8-1 directs the 4-6-7, not a FG with the ADJACENT hero (A7.531).
    expect(fireOk(b, { units: [sq], sw: [], target: 'uP6', directors: [hero] })).not.toBeNull();
    expect(fireOk(b, { units: [sq], sw: [], target: 'uP6', directors: [l81] })).toBeNull();
    expect(
      fireOk(b, { units: [hero, sq], sw: [], target: 'uP6', directors: [l81] }),
    ).not.toBeNull();
  }, 60_000);

  it('hob-heroic: the heroic 9-2 with a 4-6-7 in R7: he directs, or fires with his heroic DRM, not both (A15.21)', () => {
    const b = build('hob-heroic');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ge', 'PFPh']);
    const l92 = unit(b.s, 'ge', 'ge.L92');
    const sq = unit(b.s, 'ge', 'ge.467', 2);
    expect(b.s.pieces[l92]).toMatchObject({
      loc: { kind: 'hex', hex: 'uR7' },
      tags: { heroic: true },
    });
    expect(hexOf(b.s, sq)).toBe('uR7');
    expect(fireOk(b, { units: [sq], sw: [], target: 'uP6', directors: [l92] })).toBeNull();
    // Directing and firing in the same FG would combine the two DRM.
    expect(fireOk(b, { units: [sq, l92], sw: [], target: 'uP6', directors: [l92] })).not.toBeNull();
  }, 60_000);

  it('hob-carry: the wounded 8-1 in U4 may be carried by either squad; the carry ends with the MPh and the next Player Turn begins clean (A17.2)', () => {
    const b = build('hob-carry');
    expect([b.s.turn, b.s.attacker, b.s.phase]).toEqual([1, 'ge', 'MPh']);
    const l81 = unit(b.s, 'ge', 'ge.L81');
    expect(b.s.pieces[l81]).toMatchObject({
      loc: { kind: 'hex', hex: 'uU4' },
      tags: { wounds: 1 },
    });
    const by = b.engine
      .legalActions(b.s, 'ge')
      .filter((a) => a.type === 'wound.carry' && a['unit'] === l81)
      .map((a) => a['by'])
      .sort();
    expect(by).toEqual([unit(b.s, 'ge', 'ge.447', 1), unit(b.s, 'ge', 'ge.467', 1)].sort());
    const carrier = unit(b.s, 'ge', 'ge.467', 1);
    let s = decide(b, { type: 'wound.carry', unit: l81, by: carrier }).state;
    expect(s.pieces[l81]!.tags['carriedBy']).toBe(carrier);
    // On to the Russian Player Turn, passing everything: the tag is gone, the boundary clean.
    const check = turnBoundaryCheck('hob-carry');
    for (let guard = 0; guard < 400 && !(s.attacker === 'ru' && s.phase === 'PFPh'); guard++) {
      const d = b.engine.currentDecision(s)!;
      const legal = b.engine.legalActions(s, d.owner);
      const a =
        legal.find((x) => x.type === 'endPhase') ??
        legal.find((x) =>
          ['defPass', 'move.end', 'rout.volBreakDone', 'cc.arranged', 'cc.announced'].includes(
            x.type,
          ),
        ) ??
        legal.find((x) => x.type === 'cc.declare') ??
        legal[0]!;
      const t = b.engine.submit(s, a);
      s = t.state;
      check(s, t.events);
      if (s.phase !== 'MPh') expect(s.pieces[l81]!.tags['carriedBy']).toBeUndefined();
    }
    expect([s.attacker, s.phase]).toEqual(['ru', 'PFPh']);
    expect(s.pieces[l81]!.tags['wounds']).toBe(1);
  }, 60_000);
});
