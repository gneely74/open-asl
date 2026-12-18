// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act as reactAct, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Engine, GameState, SideId } from '@asl/engine';
import { ASL_TESTBED_VICTORY_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { casualties, redactState, type Casualty } from '@asl/rules';
import { CasualtyLedger, sideTally } from '../src/panels/CasualtyLedger';
import { TallyChip, tallyTitle } from '../src/hud/Hud';
import { victoryLines } from '../src/game/victory';
import { slow } from '../../../testing/slow';

/*
 * Victory and capture in the app (ASLRB A26.22, A26.222, A26.23, A20.1, A20.53): the HUD chip's "(+n at end)" and its
 * tooltip, the ledger's groups (Eliminated, Captured, Released struck through, Doubled at game end), the prisoners' exit
 * rows, and the hover lines. Every figure and row reads the same in both seats and for a spectator: the ledger is public
 * (A26.22), and nothing in it may depend on what a seat cannot see.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SC = ASL_TESTBED_VICTORY_SCENARIO;
/** The test bed's card read as two CVP caps, so both sides' losses show as CVP tallies (the Russian ones its prisoners). */
const CVP: typeof SC = { ...SC, victory: [{ kind: 'cvpBelow', side: 'ge', cvp: 15 }, { kind: 'cvpBelow', side: 'ru', cvp: 40 }] };
const name = (s: SideId) => SC.sides.find((x) => x.side === s)!.name;
const build = (id: string) => {
  const g = newGame(SC, 'fixture-test');
  let s = g.state;
  for (const a of fixtureActions(g.engine, s, id)) s = g.engine.submit(s, a).state;
  return { engine: g.engine, s };
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;
function mount(el: ReactElement): HTMLElement {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  reactAct(() => root!.render(el));
  return document.body;
}
afterEach(() => {
  reactAct(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});
const ledgerText = (engine: Engine, s: GameState, first: SideId, sc = SC) => {
  const body = mount(createElement(CasualtyLedger, { env: engine.env(s), scenario: sc, first, sideName: name, onClose: () => {} }));
  const text = body.querySelector('.ledger')?.textContent ?? '';
  const struck = [...body.querySelectorAll('.ledger-row.struck')].map((e) => e.textContent);
  reactAct(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  return { text, struck };
};
const chip = (engine: Engine, s: GameState, side: SideId, sc = SC) => {
  const t = sideTally(engine.env(s), sc, side)!;
  const body = mount(createElement(TallyChip, { t, side: name(side), onClick: () => {} }));
  const text = body.querySelector('button.cvp')?.textContent ?? '';
  reactAct(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  return { text, title: tallyTitle(t, name(side)) };
};

let gameEnd: { engine: Engine; s: GameState };
let exit: { engine: Engine; s: GameState };
beforeAll(() => {
  gameEnd = build('game-end');
  exit = build('prisoner-exit');
}, slow(240_000));

describe('the CVP chip and its ledger (A26.222, A20.1, A20.53)', () => {
  it('"CVP n (+m at end)": the tooltip says what doubles, and that the abandoned prisoner does not', () => {
    const { engine, s } = gameEnd;
    // The German Gun the Russians hold: theirs to score, doubled at the end.
    const gun = sideTally(engine.env(s), CVP, 'ru')!;
    expect(gun).toMatchObject({ kind: 'cvp', atEnd: 2 });
    expect(chip(engine, s, 'ru', CVP).text).toContain('(+2 at end)');
    // The Russian prisoners the Germans hold, one of them abandoned.
    const t = sideTally(engine.env(s), CVP, 'ge')!;
    expect(t).toMatchObject({ kind: 'cvp', abandoned: 1 });
    const atEnd = (t as { atEnd?: number }).atEnd!;
    expect(atEnd).toBeGreaterThan(0);
    const c = chip(engine, s, 'ge', CVP);
    expect(c.text).toContain(`(+${atEnd} at end)`);
    expect(c.title).toContain(`${atEnd} CVP of prisoners and captured Guns double at the end of the scenario (ASLRB A26.222, A20.1)`);
    expect(c.title).toContain('an abandoned prisoner keeps its CVP but is not doubled: no longer under guard (ASLRB A20.1, A20.53)');
  }, slow(60_000));

  it('the ledger groups its rows: Captured (doubled at game end), the abandoned prisoner noted; after the end the Doubled rows, and no suffix', () => {
    const { engine, s } = gameEnd;
    const before = ledgerText(engine, s, 'ge', CVP);
    expect(before.text).toContain('Captured (doubled at game end)');
    expect(before.text).toContain('abandoned: keeps its CVP, not doubled at the end (ASLRB A20.1, A20.53)');
    expect(before.text).not.toContain('Doubled at game end');
    expect(before.text).not.toMatch(/\+-/);
    const d = engine.currentDecision(s)!;
    const after = engine.submit(s, { side: d.owner, decisionId: d.id, type: 'endPhase' } as never).state;
    expect(after.result).not.toBeNull();
    const l = ledgerText(engine, after, 'ge', CVP);
    expect(l.text).toContain('Doubled at game end');
    expect(l.text).toContain('still under guard at the end of the scenario: double (ASLRB A20.1)');
    expect(chip(engine, after, 'ge', CVP).text).not.toMatch(/at end/);
    expect(chip(engine, after, 'ru', CVP).text).not.toMatch(/at end/);
  }, slow(60_000));

  it('a release: the capture struck through with the release\'s reason, never "+-2"', () => {
    const { engine, s } = gameEnd;
    const p = casualties(engine.env(s), 'ru').find((c) => c.kind === 'captured')!;
    const release: Casualty = { ...p, kind: 'released', vp: -p.vp, turn: 5, phase: 'CCPh', reason: 'escaped (ASLRB A20.55)' };
    const loose: Casualty = { ...p, unit: 'nobody', kind: 'released', vp: -2, reason: 'freed (ASLRB A20.221)' };
    const rows = [...((s.ext['sk1.casualties'] as Casualty[]) ?? []), release, loose];
    const l = ledgerText(engine, { ...s, ext: { ...s.ext, 'sk1.casualties': rows } }, 'ge', CVP);
    expect(l.text).toContain('Released');
    expect(l.struck).toHaveLength(1);
    expect(l.struck[0]).toContain('escaped (ASLRB A20.55)');
    expect(l.text).toContain('−2');
    expect(l.text).not.toMatch(/\+-/);
  }, slow(60_000));
});

describe('the Exit VP chip and its prisoners\' rows (A26.23)', () => {
  it('after the Guard exits with two prisoners: "VP 6 (+4 at end)", a row per prisoner under its Guard', () => {
    const { engine, s: s0 } = exit;
    let s = s0;
    const guard = Object.values(s.pieces).filter((p) => p.side === 'ge' && p.defId === 'ge.467' && p.loc.kind === 'hex' && p.loc.hex === 'uA1')[0]!.id;
    for (const a of [{ type: 'move.start', units: [guard] }, { type: 'move.exit', unit: guard }]) {
      const d = engine.currentDecision(s)!;
      s = engine.submit(s, { side: d.owner, decisionId: d.id, ...a } as never).state;
    }
    const c = chip(engine, s, 'ge');
    expect(c.text).toMatch(/VP 6.*\(\+4 at end\)/);
    expect(c.title).toContain('4 Exit VP of prisoners who left the map with their Guard count again at the end of the scenario (ASLRB A26.23)');
    const l = ledgerText(engine, s, 'ge');
    expect(l.text.match(/prisoner, exited with [^:(]*: double at game end \(A26\.23\)/g)?.length, l.text).toBe(2);
    // Named as the log names them: nationality, the Unarmed counter, the unit each was (A20.5).
    expect(l.text).toContain('Russian Unarmed squad (was 4-4-7)');
    expect(l.text).toContain('Russian Unarmed HS (was 2-2-8 crew)');
  }, slow(60_000));
});

describe('every seat and a spectator read the same chip and ledger (hidden information)', () => {
  it('the game-end position (a HIP squad, a Dummy stack): the truth, the Russian, the German and the spectator views agree', () => {
    const { engine, s } = gameEnd;
    const read = (st: GameState) => ({
      ru: sideTally(engine.env(st), CVP, 'ru'),
      ge: sideTally(engine.env(st), CVP, 'ge'),
      ruChip: chip(engine, st, 'ru', CVP),
      geChip: chip(engine, st, 'ge', CVP),
      ledger: ledgerText(engine, st, 'ru', CVP).text,
    });
    const truth = read(s);
    for (const viewer of ['ru', 'ge', null] as const) expect(read(redactState(engine, s, viewer)), String(viewer)).toEqual(truth);
  }, slow(60_000));
});

describe('the hover lines (A26.212, A26.222, A20.1)', () => {
  it('a guarded prisoner doubles at the end; the abandoned one does not; the captured Gun names its captor', () => {
    const { engine, s } = gameEnd;
    const env = engine.env(s);
    const guarded = Object.values(s.pieces).find((p) => p.loc.kind === 'guarded')!;
    expect(victoryLines(env, guarded).join(' ')).toMatch(/prisoner: 2 CVP to the German side, double at the end if still guarded \(A26\.222, A20\.1\)/);
    const freed = Object.values(s.pieces).find((p) => p.tags['abandonedBy'] === 'ge')!;
    expect(victoryLines(env, freed).join(' ')).toMatch(/prisoner, abandoned: 2 CVP to the German side, not doubled at the end/);
    const gun = Object.values(s.pieces).find((p) => p.defId === 'ge.AT50L')!;
    expect(victoryLines(env, gun).join(' ')).toMatch(/captured from the German side: 2 CVP to the Russian side while held, double at the end; lost if the German side Recovers it/);
    const pz = Object.values(s.pieces).find((p) => p.defId === 'ge.pzivf2');
    if (pz && !pz.tags['wreck']) expect(victoryLines(env, pz)).toEqual(['worth 6 VP: 1 + MA 1 + AF 2 + crew 2 (A26.212, A26.213)']);
  }, slow(60_000));
});
