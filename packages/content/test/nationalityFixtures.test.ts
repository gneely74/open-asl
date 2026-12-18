import { describe, expect, it } from 'vitest';
import { seedRng, type Action, type Engine, type GameState, type LoggedEvent, type PieceId } from '@asl/engine';
import {
  EWD_AFV_FIRST,
  GURKHA_HTH,
  HTH_MARKER,
  allItalianOb,
  captureDrm,
  commissarCandidates,
  commissarDateOk,
  commissarSubIllegal,
  currentElr,
  earlyWarDoctrine,
  eliteFormationOf,
  ewdAfvIllegal,
  ewdAfvsWaiting,
  firerLos,
  gurkhaHthIllegal,
  humanWaveState,
  hwCandidates,
  hwDeclareIllegal,
  isCommissarCounter,
  isGurkha,
  isLax,
  isAnzac,
  isSsUnit,
  isStealthy,
  isVolksgrenadier,
  redactState,
  snapSide,
  snapWhyNot,
  moveLoc,
  moveState,
  minorNationOf,
  minorVsItalians,
  statics,
  type ScenarioDef,
} from '@asl/rules';
import { ASL_TESTBED_COMMONWEALTH_SCENARIO, ASL_TESTBED_LATE_WAR_SCENARIO, ASL_TESTBED_RUSSIANS_SCENARIO, fixtureActions, fixturesFor, newGame } from '../src';
import { slow } from '../../../testing/slow';
import { turnBoundaryCheck } from './randomPlayChecks';

/*
 * T24 Russians, T25 British and Italians and T26 Late War (ASLRB A25) and their fixtures, built as the app builds them, on board
 * u: each position has the units, LOS and adjacency its flow needs and offers what the fixture is about. The Commissar's rally
 * and a Human Wave are played on into the next Player Turn, every boundary checked for leftover tags and records.
 */
type Bed = { engine: Engine; s: GameState };
const build = (sc: ScenarioDef, id: string, reseed?: string): Bed => {
  const g = newGame(sc, 'fixture-test');
  let s = g.state;
  for (const a of fixtureActions(g.engine, s, id)) s = g.engine.submit(s, a).state;
  if (reseed) s = { ...s, rng: seedRng(reseed) };
  return { engine: g.engine, s };
};
/** The `n`th piece of `def` on `side` in battle order. */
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
const legal = (b: Bed) => b.engine.legalActions(b.s, b.engine.currentDecision(b.s)!.owner);
const env = (b: Bed) => b.engine.env(b.s);
const sees = (b: Bed, from: string, to: string) => firerLos(env(b), from, { target: to }).clear;
const PASSES = ['endPhase', 'defPass', 'defRofDecline', 'move.end', 'cc.arranged', 'cc.announced', 'cc.stay', 'rout.volBreakDone', 'escape.done', 'wa.done', 'sniper.place', 'hob.harden'];
/** Pass every decision until `phase` of `attacker`'s Player Turn `turn` begins; a mandatory TPBF is fired. */
function until(b: Bed, phase: string, turn: number, attacker: string, check?: (s: GameState, e: LoggedEvent[]) => void) {
  for (let i = 0; i < 3000 && !b.s.result && !(b.s.phase === phase && b.s.turn === turn && b.s.attacker === attacker); i++) {
    const d = b.engine.currentDecision(b.s)!;
    const options = b.engine.legalActions(b.s, d.owner);
    const pass = PASSES.map((t) => options.find((o) => o.type === t)).find(Boolean);
    const a =
      (d.kind === 'mandatoryTpbf' ? options.find((o) => o.type === 'tpbf.fire') : undefined) ??
      pass ??
      (d.kind === 'asl.cz.window' ? { type: 'cz.window', choice: (d.data as { fallback: unknown }).fallback } : undefined) ??
      options.find((o) => o.type === 'rout.designate' || o.type === 'rout.step' || o.type === 'hw.step' || o.type === 'cc.declare') ??
      options[0]!;
    const { side: _s, decisionId: _d, ...rest } = a as Action;
    check?.(b.s, act(b, rest));
  }
  expect([b.s.phase, b.s.turn, b.s.attacker]).toEqual([phase, turn, attacker]);
}

describe('T24 Full ASL Test Bed: Russians (ASLRB A25.11, A25.2-A25.234)', () => {
  const SC = ASL_TESTBED_RUSSIANS_SCENARIO;
  const units = (side: string) => SC.forces.filter((f) => f.side === side).flatMap((f) => f.units.flatMap((u) => Array.from({ length: u.count }, () => u.def)));

  it('is dated September 1942 (A25.22\'s window) with five Russian leaders, the 8+1 Commissar, a T-34 under Early War Doctrine, and SS among the Germans', () => {
    const g = newGame(SC, 'x');
    const e = g.engine.env(g.state);
    expect(commissarDateOk(e)).toBe(true);
    expect(earlyWarDoctrine(e, 'ru')).toBe(true);
    expect(units('ru').filter((d) => /^ru\.L/.test(d)).sort()).toEqual(['ru.L80', 'ru.L80', 'ru.L81', 'ru.L8p1c', 'ru.L91']);
    expect(units('ru')).toEqual(expect.arrayContaining(['ru.T34M41', 'ru.426', 'ru.226h', 'ru.228c']));
    expect(units('ge')).toEqual(expect.arrayContaining(['ge.658.s', 'ge.348h.s', 'ge.838', 'ge.L80']));
    expect(SC.sides.map((s) => [s.side, s.elr])).toEqual([['ge', 2], ['ru', 2]]);
  });

  it('commissar-substitution: each 8-0 and the 8-1 may be made a Commissar alone; with one made, the second 8-0 and a third Commissar are refused (A25.22, A25.224)', () => {
    const b = build(SC, 'commissar-substitution');
    expect(b.engine.currentDecision(b.s)).toMatchObject({ kind: 'setup', owner: 'ru' });
    const e = env(b);
    const [l80a, l80b, l81, l8p1] = [unit(b.s, 'ru', 'ru.L80', 1), unit(b.s, 'ru', 'ru.L80', 2), unit(b.s, 'ru', 'ru.L81'), unit(b.s, 'ru', 'ru.L8p1c')];
    expect(commissarCandidates(e, 'ru')).toEqual([l80a, l80b, l81].sort());
    expect(commissarSubIllegal(e, 'ru', l80b, [l80a])).toMatch(/already made a Commissar/);
    expect(commissarSubIllegal(e, 'ru', l81, [l80a])).toMatch(/more Commissars than other leaders/);
    expect(commissarSubIllegal(e, 'ru', l8p1, [])).toMatch(/Already a Commissar/);
    const dflt = legal(b).find((a) => a.type === 'setup.place')!;
    const { side: _s, decisionId: _d, ...base } = dflt;
    expect(validate(b, { ...base, commissars: [l80a, l81] })).toMatch(/more Commissars/);
    const ev = act(b, { ...base, noCz: Object.keys(base['placements'] as object).sort(), commissars: [l81] });
    expect(ev.filter((x) => x.type === 'piece.replaced').map((x) => x.payload)).toEqual([expect.objectContaining({ id: l81, defId: 'ru.L100c', reason: 'commissar-sub' })]);
    expect(isCommissarCounter(env(b), b.s.pieces[l81])).toBe(true);
  });

  it('commissar-rally: the German seat sees the same rolls and events whatever the counters beneath the DD4 stack\'s top counter carry; only the top counter (the broken 8-0) is named, as A12.16 shows it (A25.222, A12.16)', () => {
    // Twins: the broken 4-4-7 beneath the top counter with or without its DM counter. The Commissar's rally ignores DM
    // (A25.222), so every outcome is the same; only what the German may not inspect differs.
    const run = (twin: boolean, path: 'commissar.rallyAll' | 'endPhase') => {
      const b = build(SC, 'commissar-rally', 'cr-twin');
      if (twin) {
        const id = unit(b.s, 'ru', 'ru.447', 7);
        const { dm: _dm, ...tags } = b.s.pieces[id]!.tags;
        b.s = { ...b.s, pieces: { ...b.s.pieces, [id]: { ...b.s.pieces[id]!, tags } } };
      }
      const top = Object.values(redactState(b.engine, b.s, 'ge').pieces).filter((p) => (p.loc as { hex?: string }).hex === 'uDD4');
      const out: string[] = [JSON.stringify(top.map((p) => [p.id, p.defId, p.tags]))];
      for (let i = 0; i < 12 && b.s.phase === 'RPh'; i++) {
        const d = b.engine.currentDecision(b.s)!;
        const options = b.engine.legalActions(b.s, d.owner);
        const a = (i === 0 ? options.find((o) => o.type === path) : undefined) ?? options.find((o) => o.type === 'endPhase') ?? options[0]!;
        const before = b.s;
        const t = b.engine.submit(b.s, a);
        b.s = t.state;
        for (const ev of b.engine.redactTransition('ge', (x) => redactState(b.engine, x, 'ge'), before, t.events as LoggedEvent[])) {
          if (ev.type === 'dice.rolled') {
            const label = (ev.payload as { label: string }).label;
            out.push(`roll ${label}`);
            // A piece a roll names is one the German sees: the top counter, never one beneath it.
            for (const id of label.match(/\bru\.[\w.]+/g) ?? []) expect(id in redactState(b.engine, before, 'ge').pieces || id in redactState(b.engine, b.s, 'ge').pieces, `${label} names a piece the German does not see`).toBe(true);
          } else out.push(`${ev.type} ${JSON.stringify(ev.payload).replace(/"d\d+"/g, '"d"')}`);
        }
      }
      return out;
    };
    for (const path of ['commissar.rallyAll', 'endPhase'] as const) {
      const a = run(false, path);
      expect(a.filter((x) => x.startsWith('roll Rally ru.'))).toEqual(expect.arrayContaining([expect.stringContaining('ru.L80.2')]));
      expect(a.filter((x) => x.startsWith('roll Rally ru.') && !/L80\.2|L8p1c/.test(x))).toEqual([]);
      expect(run(true, path)).toEqual(a);
    }
  });

  it('commissar-rally: a unit his Rally all eliminates beneath the DD4 top counter, out of every German LOS, is named to neither the German nor a spectator: no counter in the ledger, no eliminated piece, no event; its CVP are kept (A25.222, A12.16)', () => {
    let eliminated = 0;
    for (const seed of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8']) {
      const b = build(SC, 'commissar-rally', seed);
      const before = b.s;
      const com = unit(b.s, 'ru', 'ru.L90c');
      const t = b.engine.submit(b.s, { type: 'commissar.rallyAll', leader: com, side: 'ru', decisionId: b.engine.currentDecision(b.s)!.id } as Action);
      const gone = t.events.filter((e) => e.type === 'piece.eliminated').map((e) => (e.payload as { id: PieceId }).id).filter((id) => t.state.pieces[id]?.tags['lastHex'] === 'uDD4');
      if (!gone.length) continue;
      eliminated += gone.length;
      for (const viewer of ['ge', null] as const) {
        const v = redactState(b.engine, t.state, viewer);
        for (const id of gone) expect(v.pieces[id], `${viewer}: ${id}`).toBeUndefined();
        const rows = (v.ext['sk1.casualties'] ?? []) as { kind: string; defId: string; vp: number; unit?: string }[];
        const full = (t.state.ext['sk1.casualties'] ?? []) as { kind: string; vp: number }[];
        expect(rows.map((r) => r.vp)).toEqual(full.map((r) => r.vp));
        for (const r of rows.filter((x) => x.kind === 'eliminated')) expect(r).toMatchObject({ defId: '?' });
        const evs = JSON.stringify(b.engine.redactTransition(viewer, (x) => redactState(b.engine, x, viewer), before, t.events as LoggedEvent[]));
        // A unit beneath the top counter is named nowhere; the top counter (the broken 8-0, shown, A12.16) its rally DR names.
        const shownBefore = redactState(b.engine, before, viewer).pieces;
        for (const id of gone.filter((x) => !(x in shownBefore))) expect(evs, `${viewer}: ${id}`).not.toContain(id);
      }
    }
    expect(eliminated, 'some Commissar rally eliminated a unit').toBeGreaterThan(0);
  });

  it('commissar-rally: his Rally all first, the 9-1 refused, no DM; a failure is Replaced, Reduced or eliminated; the broken 8+1 must Self-Rally (A25.221, A25.222)', () => {
    let replaced = 0;
    for (const seed of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']) {
      const b = build(SC, 'commissar-rally', seed);
      expect([b.s.phase, b.s.attacker]).toEqual(['RPh', 'ru']);
      const com = unit(b.s, 'ru', 'ru.L90c');
      const broken = Object.values(b.s.pieces).filter((p) => p.side === 'ru' && hexOf(b.s, p.id) === 'uDD4' && p.tags['broken'] === true).map((p) => p.defId).sort();
      expect(broken).toEqual(['ru.226h', 'ru.228c', 'ru.426', 'ru.447', 'ru.L80']);
      expect(b.s.pieces[com]!.tags['broken']).toBeUndefined();
      const nine1 = unit(b.s, 'ru', 'ru.L91');
      expect(validate(b, { type: 'rally.rally', leader: nine1, unit: unit(b.s, 'ru', 'ru.447', 7) })).toBeTruthy();
      expect(legal(b).some((a) => a.type === 'commissar.rallyAll' && a['leader'] === com)).toBe(true);
      // The broken 8+1 Commissar in EE4: his Self-Rally is listed; nobody rallies him.
      const c81 = unit(b.s, 'ru', 'ru.L8p1c');
      expect(b.s.pieces[c81]!.tags['broken']).toBe(true);
      expect(legal(b).some((a) => a.type === 'rally.selfRally' && a['unit'] === c81)).toBe(true);
      const ev = act(b, { type: 'commissar.rallyAll', leader: com });
      expect(ev.some((x) => x.type === 'sk1.rally.dm' || JSON.stringify(x.payload).includes('+4 DM'))).toBe(false);
      for (const x of ev.filter((y) => y.type === 'piece.replaced' && (y.payload as { reason?: string }).reason === 'commissar')) {
        const p = x.payload as { from: string; defId: string };
        replaced++;
        expect([['ru.447', 'ru.426'], ['ru.426', 'ru.226h'], ['ru.L80', 'ru.L70']]).toContainEqual([p.from, p.defId]);
      }
      // Untaken, the 8+1's Self-Rally is rolled for as the Russian side ends its RPh (A25.221).
      const end = act(b, { type: 'endPhase' });
      expect(JSON.stringify(end)).toContain(c81);
    }
    expect(replaced, 'some Commissar rally failed into a Replacement').toBeGreaterThan(0);
  });

  it('commissar-mc: the German MMG sees T7; the Commissar raises each 4-4-7 there to Morale 8', () => {
    const b = build(SC, 'commissar-mc');
    expect([b.s.phase, b.s.attacker]).toEqual(['PFPh', 'ge']);
    expect(sees(b, 'uP7', 'uT7')).toBe(true);
    expect(b.engine.env(b.s).query('unit.morale', { unit: unit(b.s, 'ru', 'ru.447', 3) }, 0)).toBe(8);
    expect(b.engine.env(b.s).query('unit.morale', { unit: unit(b.s, 'ru', 'ru.L91') }, 0)).toBe(10);
  });

  it('hw-declare: a chain of eight MMC in four hexes may declare a Human Wave at the "?" in O8; two hexes are refused (A25.23)', () => {
    const b = build(SC, 'hw-declare');
    const e = env(b);
    const c = hwCandidates(e, 'ru').filter((x) => x.target === 'uO8');
    expect(c.length).toBeGreaterThan(0);
    expect(c[0]!.units).toHaveLength(10);
    expect(['uU6', 'uU7', 'uU8', 'uU9'].some((h) => sees(b, h, 'uO8'))).toBe(true);
    const two = c[0]!.units.filter((u) => ['uU7', 'uU8'].includes(hexOf(b.s, u)!));
    expect(hwDeclareIllegal(e, 'ru', { ...c[0]!, units: two, grain: '' })).toMatch(/three or more hexes/);
    const thin = c[0]!.units.filter((u) => hexOf(b.s, u) !== 'uU9' || u === unit(b.s, 'ru', 'ru.426', 2));
    expect(hwDeclareIllegal(e, 'ru', { ...c[0]!, units: thin, grain: '' })).toMatch(/average of at least two MMC/);
    expect(validate(b, { type: 'hw.declare', ...c[0]! })).toBeNull();
  });

  it(
    'hw-impulses: forced entry into Q7 and its mandatory TPBF at the Impulse\'s end; the wave ends, and the next Player Turn has no Human Wave tag or record (A25.233, A8.312)',
    () => {
      let forced = 0;
      let tpbf = 0;
      for (const seed of ['h1', 'h2', 'h3']) {
        const b = build(SC, 'hw-impulses', seed);
        expect(humanWaveState(env(b))?.target).toBe('uQ7');
        const check = turnBoundaryCheck(`T21 hw-impulses ${seed}`);
        until(b, 'RPh', 1, 'ge', (s, ev) => {
          check(s, ev);
          for (const x of ev) if (x.type === 'asl.humanWave.step' && (x.payload as { forced?: boolean }).forced) forced++;
          if (b.engine.currentDecision(s)?.kind === 'mandatoryTpbf') tpbf++;
        });
        check(b.s, []);
        expect(Object.values(b.s.pieces).filter((p) => p.tags['humanWave'] !== undefined || p.tags['hwRange'] !== undefined)).toEqual([]);
        expect(b.s.ext['asl.humanWave']).toBeUndefined();
      }
      expect(forced, 'a HW unit was forced into an enemy Location').toBeGreaterThan(0);
      expect(tpbf, 'a mandatory TPBF came at an Impulse end').toBeGreaterThan(0);
    },
    slow(120_000),
  );

  it(
    'hw-impulses: a step\'s own First Fire is held to the Impulse\'s end (D14.32), so no First Fire question is left behind once the wave and the MPh are over',
    () => {
      for (const seed of ['h1', 'h2']) {
        const b = build(SC, 'hw-impulses', seed);
        let windows = 0;
        for (let i = 0; i < 2000 && b.s.phase === 'MPh'; i++) {
          const d = b.engine.currentDecision(b.s)!;
          // One First Fire question at most, and one under another decision only while it is an Impulse-end window with a
          // question of its own on top (a surrender at the TPBF, say): none is left under the mover's.
          const ff = b.s.decisions.filter((x) => x.kind === 'firstFire');
          expect(ff.length, `${seed} step ${i}: ${ff.length} First Fire questions stacked`).toBeLessThanOrEqual(1);
          if (ff.length && d.kind !== 'firstFire') {
            expect(d.kind, `${seed} step ${i}: First Fire left under the mover's decision`).not.toBe('phase');
            expect(humanWaveState(env(b))?.dff, `${seed} step ${i}: First Fire left under ${d.kind}`).toBeDefined();
          }
          if (d.kind === 'firstFire') {
            windows++;
            expect(humanWaveState(env(b))?.dff, `${seed} step ${i}: a First Fire window outside an Impulse's end`).toBeDefined();
          }
          const options = b.engine.legalActions(b.s, d.owner);
          const a = options.find((o) => o.type === 'hw.step') ?? options.find((o) => o.type === 'tpbf.fire') ?? options.find((o) => o.type === 'defPass') ?? options.find((o) => o.type === 'move.end') ?? options.find((o) => o.type === 'endPhase') ?? options[0]!;
          const { side: _s, decisionId: _d, ...rest } = a as Action;
          act(b, rest);
        }
        expect(b.s.phase).not.toBe('MPh');
        expect(windows, 'an Impulse-end window was offered').toBeGreaterThan(0);
        expect(b.s.decisions.filter((x) => x.kind === 'firstFire')).toEqual([]);
      }
    },
    slow(60_000),
  );

  it('hw-impulses: in the CCPh the German held in Melee at Q7 sees every Russian unit there, and may name the 4-4-7 he attacks (A11.19, A12.16)', () => {
    const b = build(SC, 'hw-impulses', 'h1');
    let checked = 0;
    for (let i = 0; i < 3000 && !(b.s.phase === 'RPh' && b.s.turn === 1 && b.s.attacker === 'ge'); i++) {
      const d = b.engine.currentDecision(b.s)!;
      if (d.kind === 'ccDeclare' && d.owner === 'ge' && d.data?.['hex'] === 'uQ7') {
        const view = redactState(b.engine, b.s, 'ge');
        const full = Object.values(b.s.pieces).filter((p) => p.side === 'ru' && (p.loc as { hex?: string }).hex === 'uQ7').map((p) => p.id).sort();
        const seen = Object.values(view.pieces).filter((p) => p.side === 'ru' && (p.loc as { hex?: string }).hex === 'uQ7').map((p) => p.id).sort();
        expect(seen).toEqual(full);
        checked++;
      }
      const options = b.engine.legalActions(b.s, d.owner);
      const a = (d.kind === 'mandatoryTpbf' ? options.find((o) => o.type === 'tpbf.fire') : undefined) ?? options.find((o) => o.type === 'hw.step') ?? PASSES.map((t) => options.find((o) => o.type === t)).find(Boolean) ?? options.find((o) => o.type === 'cc.declare') ?? options[0]!;
      const { side: _s, decisionId: _d, ...rest } = a as Action;
      act(b, rest);
    }
    expect(checked, 'the German declared CC at Q7').toBeGreaterThan(0);
  }, slow(60_000));

  it('hw-impulses: at an Impulse\'s end a Snap Shot is traced to the hexside the HW Units of a Location all crossed; where they came through different hexsides or did not leave the hex, the HW reason (A8.15, D14.32)', () => {
    let one = 0;
    let mixed = 0;
    for (const seed of ['h1', 'h2', 'h3']) {
      const b = build(SC, 'hw-impulses', seed);
      for (let i = 0; i < 2000 && b.s.phase === 'MPh'; i++) {
        const d = b.engine.currentDecision(b.s)!;
        const st = humanWaveState(env(b));
        const ms = moveState(env(b));
        if (d.kind === 'firstFire' && st?.dff && ms?.hex) {
          const froms = new Set(ms.units.map((u) => st.entered[u]));
          const why = snapWhyNot(env(b), moveLoc(ms)!);
          if (froms.size === 1 && !froms.has(undefined) && !froms.has(ms.hex)) {
            expect(snapSide(env(b), moveLoc(ms)!)).toEqual([ms.hex, [...froms][0]]);
            expect(why).toBeNull();
            // The engine takes the German 4-6-7's Snap Shot there on the hexside's terms (whatever its LOS or range says).
            const ge467 = unit(b.s, 'ge', 'ge.467');
            const v = validate(b, { type: 'fire', decl: { units: [ge467], sw: [], target: moveLoc(ms)!, snap: snapSide(env(b), moveLoc(ms)!) } });
            expect(v ?? '').not.toMatch(/No Snap Shot|traced to the hexside/);
            one++;
          } else {
            expect(why).toMatch(/Human Wave/);
            mixed++;
          }
        }
        const options = b.engine.legalActions(b.s, d.owner);
        const a = options.find((o) => o.type === 'hw.step') ?? options.find((o) => o.type === 'tpbf.fire') ?? options.find((o) => o.type === 'defPass') ?? options.find((o) => o.type === 'move.end') ?? options.find((o) => o.type === 'endPhase') ?? options[0]!;
        const { side: _s, decisionId: _d, ...rest } = a as Action;
        act(b, rest);
      }
    }
    expect(one, 'a window whose units all crossed one hexside').toBeGreaterThan(0);
    expect(mixed, 'a window whose units did not').toBeGreaterThan(0);
  }, slow(60_000));

  it('ewd-afv: the T-34 may move first; once a Russian squad has moved, its Move is refused with the reason (A25.212)', () => {
    const b = build(SC, 'ewd-afv');
    const tank = unit(b.s, 'ru', 'ru.T34M41');
    expect(ewdAfvsWaiting(env(b), 'ru').map((p) => p.id)).toEqual([tank]);
    expect(validate(b, { type: 'vmove.start', vehicle: tank })).toBeNull();
    act(b, { type: 'move.start', units: [unit(b.s, 'ru', 'ru.447', 1)] });
    const to = statics(env(b)).map.neighbors('uW6').find((h) => h !== 'uW7')!;
    act(b, { type: 'move.step', to });
    for (let i = 0; i < 20 && b.engine.currentDecision(b.s)?.owner === 'ge'; i++) act(b, { type: 'defPass' });
    if (legal(b).some((a) => a.type === 'move.end')) act(b, { type: 'move.end' });
    for (let i = 0; i < 20 && b.engine.currentDecision(b.s)?.owner === 'ge'; i++) act(b, { type: 'defPass' });
    expect(ewdAfvIllegal(env(b), tank)).toBe(EWD_AFV_FIRST);
    expect(validate(b, { type: 'vmove.start', vehicle: tank })).toMatch(/Early War Doctrine/);
  });

  it('ss-vs-russians: the SS are exempt from Disruption facing Russians, a plain 4-6-7 is not; no SS Assault Fire in 1942 (A25.11)', () => {
    const b = build(SC, 'ss-vs-russians');
    const e = env(b);
    expect(sees(b, 'uT8', 'uQ8')).toBe(true);
    for (const id of [unit(b.s, 'ge', 'ge.658.s'), unit(b.s, 'ge', 'ge.348h.s')]) {
      expect(isSsUnit(e, b.s.pieces[id]!)).toBe(true);
      expect(e.query('unit.disruptionExempt', { unit: id }, null)).toMatch(/SS opposed by Russians/);
    }
    expect(e.query('unit.disruptionExempt', { unit: unit(b.s, 'ge', 'ge.467') }, null)).toBeNull();
    expect(e.query('unit.assaultFire', { unit: unit(b.s, 'ge', 'ge.658.s') }, false)).toBe(false);
  });
});

describe('T25 Full ASL Test Bed: British and Italians (ASLRB A25.43, A25.44, A25.6-A25.64, A25.9)', () => {
  const SC = ASL_TESTBED_COMMONWEALTH_SCENARIO;

  it('fields Gurkha 4-5-7s, ANZAC 4-4-7s, a Green 4-3-6 and Greeks (minorNation greek) against an all-Italian OB', () => {
    const b = build(SC, 'greek-morale');
    const e = env(b);
    expect(minorNationOf(e, 'br')).toBe('greek');
    expect(allItalianOb(e, 'it')).toBe(true);
    const of = (def: string) => Object.values(b.s.pieces).filter((p) => p.defId === def);
    expect(of('br.457').every(isGurkha)).toBe(true);
    expect(of('br.447').every(isAnzac)).toBe(true);
    expect(of('br.436').some((p) => isGurkha(p) || isAnzac(p))).toBe(false);
  });

  it('gurkha-hth: Hand-to-Hand is offered in the CC declaration and, taken, marks the Location (A25.43, J2.31)', () => {
    const b = build(SC, 'gurkha-hth');
    expect(b.engine.currentDecision(b.s)?.kind).toBe('ccDeclare');
    expect(gurkhaHthIllegal(env(b), 'br', 'uQ4')).toBeNull();
    expect(legal(b).some((a) => a.type === 'cc.handToHand' && a['hex'] === 'uQ4')).toBe(true);
    act(b, { type: 'cc.handToHand', hex: 'uQ4' });
    expect(b.s.hexMarkers['uQ4']?.[HTH_MARKER]).toBe(GURKHA_HTH);
    expect(gurkhaHthIllegal(env(b), 'br', 'uQ4')).toMatch(/already Hand-to-Hand/);
  });

  it('italian-lax: the non-elite 3-4-6 is Lax (+1 to its Ambush dr), the elite 4-4-7 is not; the Green 4-3-6 with no leader is Lax and not Stealthy (A25.64, A11.18, A19.3, A19.36)', () => {
    const b = build(SC, 'italian-lax');
    const e = env(b);
    const [i346, i447] = [unit(b.s, 'it', 'it.346'), unit(b.s, 'it', 'it.447')];
    expect([isLax(e, b.s.pieces[i346]!), isLax(e, b.s.pieces[i447]!)]).toEqual([true, false]);
    expect(isLax(e, b.s.pieces[unit(b.s, 'it', 'it.L80')]!)).toBe(false);
    expect(e.query('cc.ambushDrm', { hex: 'uQ4', side: 'it', units: [i346] }, 0)).toBe(1);
    expect(e.query('cc.ambushDrm', { hex: 'uQ5', side: 'it', units: [i447] }, 0)).toBe(0);
    // The Green 4-3-6 has no leader with it: Inexperienced, so never Stealthy and itself Lax (A19.2, A19.3, A19.36).
    const g436 = b.s.pieces[unit(b.s, 'br', 'br.436')]!;
    expect(isStealthy(e, g436)).toBe(false);
    expect(isLax(e, g436)).toBe(true);
    expect(fixturesFor(SC.id).find((x) => x.id === 'italian-lax')!.description).toMatch(/itself Lax/);
  });

  it('italian-capture: no capture +1 against the non-elite 3-4-7, the usual +1 against the elite 4-4-7 (A25.63, A20.22)', () => {
    const b = build(SC, 'italian-capture');
    expect(b.engine.currentDecision(b.s)?.kind).toBe('ccDeclare');
    const e = env(b);
    expect(captureDrm(e, unit(b.s, 'it', 'it.347'))).toBe(0);
    expect(captureDrm(e, unit(b.s, 'it', 'it.447'))).toBe(1);
  });

  it('anzac-stealth: the ANZAC 4-4-7s are Stealthy (-1 to their Ambush dr) against the Lax 3-3-6 (A25.44, A11.17)', () => {
    const b = build(SC, 'anzac-stealth');
    const e = env(b);
    const anz = [unit(b.s, 'br', 'br.447', 1), unit(b.s, 'br', 'br.447', 2)];
    expect(anz.map((id) => isStealthy(e, b.s.pieces[id]!))).toEqual([true, true]);
    expect(e.query('cc.ambushDrm', { hex: 'uQ4', side: 'br', units: anz }, 0)).toBe(-1);
    expect(e.query('cc.ambushDrm', { hex: 'uQ4', side: 'it', units: [unit(b.s, 'it', 'it.336')] }, 0)).toBe(1);
  });

  it('greek-morale: the broken Greek squads\' Morale is one above the printed broken side; the 8-1 beside them does not rally them (A25.9, A10.6)', () => {
    const b = build(SC, 'greek-morale');
    const e = env(b);
    const [g458, g457] = [unit(b.s, 'br', 'al.458'), unit(b.s, 'br', 'al.457')];
    expect([b.s.pieces[g458]!.tags['broken'], b.s.pieces[g457]!.tags['broken']]).toEqual([true, true]);
    expect(minorVsItalians(e, b.s.pieces[g457]!)).toBe(true);
    expect([e.query('unit.morale', { unit: g458 }, 0), e.query('unit.morale', { unit: g457 }, 0)]).toEqual([8, 7]);
    // The Greek 8-1 is beside them in F3, not with them: no leader rally; a Self-Rally is theirs to try (A10.6, A10.63).
    const l81 = unit(b.s, 'br', 'al.L81');
    expect(hexOf(b.s, l81)).toBe('uF3');
    expect(legal(b).some((a) => a.type === 'rally.rally' && a['leader'] === l81)).toBe(false);
    expect(legal(b).some((a) => a.type === 'rally.selfRally' && (a['unit'] === g458 || a['unit'] === g457))).toBe(true);
  });
});

describe('T26 Full ASL Test Bed: Late War (ASLRB A25.01, A25.1-A25.13, A25.31, A25.9)', () => {
  const SC = ASL_TESTBED_LATE_WAR_SCENARIO;

  it('lw-ss-elr: the Late War SS progression, never underscored; the Volksgrenadiers Fanatic and Replaced by a 4-3-6; the Americans see O7 (A25.111, A25.13)', () => {
    const b = build(SC, 'lw-ss-elr');
    const e = env(b);
    const c = statics(e).counters as Record<string, { elrReplacement?: string; battleHardening?: string; elrExempt?: boolean }>;
    expect([c['ge.658.s']!.elrReplacement, c['ge.548.s']!.elrReplacement, c['ge.447.s']!.elrReplacement, c['ge.468.s']!.elrReplacement]).toEqual(['ge.548.s', 'ge.447.s', 'ge.436.s', 'ge.447.s']);
    expect([c['ge.548.s']!.battleHardening, c['ge.447.s']!.battleHardening, c['ge.658.s']!.battleHardening]).toEqual(['ge.658.s', 'ge.468.s', 'fanatic']);
    expect(c['ge.658.s']!.elrExempt).toBe(false);
    expect([c['ge.537']!.battleHardening, c['ge.537']!.elrReplacement]).toEqual(['fanatic', 'ge.436']);
    expect(isVolksgrenadier(b.s.pieces[unit(b.s, 'ge', 'ge.537')]!)).toBe(true);
    expect(sees(b, 'uR7', 'uO7')).toBe(true);
    expect(currentElr(e, b.s.pieces[unit(b.s, 'ge', 'ge.658.s')]!)).toBe(1);
  });

  it('ss-assault-fire: the SS 6-5-8, 4-6-8 and 4-4-7 have Assault Fire in 1945 (A25.11)', () => {
    const b = build(SC, 'ss-assault-fire');
    expect([b.s.phase, b.s.attacker]).toEqual(['AFPh', 'ge']);
    const e = env(b);
    for (const d of ['ge.658.s', 'ge.468.s', 'ge.447.s']) expect(e.query('unit.assaultFire', { unit: unit(b.s, 'ge', d) }, false), d).toBe(true);
    expect(sees(b, 'uO9', 'uQ9')).toBe(true);
  });

  it('ae-smoke: the Assault Engineer keeps its printed 5; the plain 7-4-7 is raised to 4 by special rule (A25.01)', () => {
    const b = build(SC, 'ae-smoke');
    const e = env(b);
    expect(e.query('unit.smoke', { unit: unit(b.s, 'am', 'am.747.ae') }, 0)).toBe(5);
    expect(e.query('unit.smoke', { unit: unit(b.s, 'am', 'am.747') }, 0)).toBe(4);
  });

  it('para-elr: a 7-4-7 has ELR 5 beside a 6-6-6 at the side\'s ELR 2; the Polish 4-5-8 prints its broken Morale and Assault Fire; the SS PzKpfw IVJ is of an elite formation (A25.31, A25.9, A25.11)', () => {
    const b = build(SC, 'para-elr');
    const e = env(b);
    expect([currentElr(e, b.s.pieces[unit(b.s, 'am', 'am.747')]!), currentElr(e, b.s.pieces[unit(b.s, 'am', 'am.666')]!)]).toEqual([5, 2]);
    expect(sees(b, 'uM9', 'uP9')).toBe(true);
    expect(minorNationOf(e, 'am')).toBe('polish');
    const pole = b.s.pieces[unit(b.s, 'am', 'al.458.po')]!;
    expect(statics(e).counters['al.458.po']).toMatchObject({ assaultFire: true, brokenMorale: 8 });
    expect(minorVsItalians(e, pole)).toBe(false);
    expect(eliteFormationOf(e, b.s.pieces[unit(b.s, 'ge', 'ge.pzivj')]!)?.formation).toBe('SS Panzer formation');
  });
});
