// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act as reactAct, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { LoggedEvent } from '@asl/engine';
import { ASL_TESTBED_CONCEALMENT_VEHICLES_SCENARIO, fixtureActions, newGame } from '@asl/content';
import { concealEntryHint, concealEntryLabel, cz58SetupEntries, type CzDraft } from '../src/game/cz58Entries';
import { comeOutEntries } from '../src/game/hipEntries';
import { describeEvents } from '../src/game/describe';
import { shotAmmo } from '../src/game/ordnance';
import { StackInspector } from '../src/panels/StackInspector';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/*
 * Full ASL concealment as the player reads it: labels cite the eASLRB (A12), a vehicle's "?" loss reads as the vehicle row
 * has it, a greyed entry gives a reason, and an OB "?" taken 5/8" over Infantry is faced like any other 5/8" "?" (A12.2).
 */
function bed(fixture: string) {
  const g = newGame(ASL_TESTBED_CONCEALMENT_VEHICLES_SCENARIO, `text-${fixture}`);
  let s = g.state;
  for (const a of fixtureActions(g.engine, s, fixture)) s = g.engine.submit(s, a).state;
  return { engine: g.engine, s };
}
function text(el: ReturnType<typeof createElement>): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  reactAct(() => root.render(el));
  const out = host.textContent ?? '';
  reactAct(() => root.unmount());
  return out;
}

describe('the setup wheel in full ASL (A12.12, A12.2)', () => {
  it('"Conceal" cites the eASLRB, a vehicle\'s woods-road or orchard-road included; the Starter Kit keeps its text', () => {
    expect(concealEntryHint(true, { terrainOk: false, left: 3, all: false, total: 8, vehicle: true })).toMatch(/terrain listed in red.*A12\.12.*woods-road or orchard-road.*A12\.2/);
    expect(concealEntryHint(true, { terrainOk: true, left: 0, all: false, total: 8, vehicle: false })).toBe('No "?" left: the OB gives 8 (ASLRB A12.12)');
    expect(concealEntryHint(true, { terrainOk: true, left: 2, all: false, total: 8, vehicle: true })).toMatch(/⅝" "\?" with the vehicle's VCA/);
    for (const o of [{ terrainOk: false, left: 1 }, { terrainOk: true, left: 0 }, { terrainOk: true, left: 1 }]) expect(concealEntryHint(false, { ...o, all: false, total: 2, vehicle: false })).not.toMatch(/ASLRB/);
    expect(concealEntryHint(false, { terrainOk: false, left: 1, all: false, total: 2, vehicle: false })).toMatch(/SK4 8\.3/);
  });

  it('"Conceal" with no OB "?" left says so first, wherever the stack is; a side whose OB gives none is told that (A12.12; SK4 8.3)', () => {
    expect(concealEntryLabel(0, 0)).toBe('Conceal (none left)');
    expect(concealEntryLabel(-1, 4)).toBe('Conceal (none left)');
    expect(concealEntryLabel(2, 4)).toBe('Conceal (2 of 4 "?" left)');
    expect(concealEntryHint(true, { terrainOk: false, left: 0, all: false, total: 0, vehicle: false })).toBe('No "?" to place: this side\'s OB gives none (ASLRB A12.12)');
    expect(concealEntryHint(true, { terrainOk: false, left: 0, all: false, total: 8, vehicle: false })).toBe('No "?" left: the OB gives 8 (ASLRB A12.12)');
    expect(concealEntryHint(false, { terrainOk: false, left: 0, all: false, total: 0, vehicle: false })).toBe('No "?" counters: this side\'s OB gives none');
  });

  it('"Make this "?" ⅝"" over Infantry alone adds a facing entry and starts the draft with a Covered Arc; over a Gun or vehicle it is greyed', () => {
    const { engine, s } = bed('cz58-setup');
    const env = engine.env(s);
    const draft: CzDraft = { dummies: {}, dummies58: {}, big: [] };
    const here = { left: 6, total: 8, concealedHere: 1, holdsGun: false, defaultCa: 2 };
    const big = cz58SetupEntries(env, 'ru', 'uK5', here, draft).find((e) => e.key === 'cz58.big')!;
    expect(big.disabled).toBe(false);
    const next = big.next as CzDraft;
    expect(next.big).toEqual(['uK5']);
    expect(next.bigCa).toEqual({ uK5: 2 });
    const after = cz58SetupEntries(env, 'ru', 'uK5', here, next);
    expect(after.find((e) => e.key === 'cz58.bigFace')).toMatchObject({ next: 'face', disabled: false });
    const off = after.find((e) => e.key === 'cz58.big')!.next as CzDraft;
    expect([off.big, off.bigCa]).toEqual([[], {}]);
    const gun = cz58SetupEntries(env, 'ru', 'uK5', { ...here, holdsGun: true }, draft).find((e) => e.key === 'cz58.big')!;
    expect(gun).toMatchObject({ disabled: true, hint: expect.stringMatching(/Gun or a vehicle.*A12\.2/) });
  });
});

describe('concealment in the panel and the log (A12)', () => {
  it('the stack card\'s "Concealed" tag cites A12 in full ASL', () => {
    const { engine, s } = bed('cz58-move');
    const env = engine.env(s);
    const t34 = Object.values(s.pieces).find((p) => p.defId === 'ru.T34M41')!;
    const shown = text(createElement(StackInspector, { env, hex: 'uL10', selected: new Set(), onToggle: () => {}, actingSide: 'ru' }));
    expect(t34.tags['concealed']).toBe(true);
    expect(shown).toMatch(/Concealed \(ASLRB A12\)/);
    expect(shown).not.toMatch(/SK4 8\.3/);
  });

  it('a vehicle\'s "?" lost for moving reads as the vehicle row has it (MP spent in a Good Order LOS, Case B); Infantry keeps its words', () => {
    const { engine, s } = bed('cz58-move');
    const env = engine.env(s);
    const t34 = Object.values(s.pieces).find((p) => p.defId === 'ru.T34M41')!.id;
    const sq = Object.values(s.pieces).find((p) => p.defId === 'ru.447')!.id;
    const ev = (units: string[]): LoggedEvent => ({ type: 'sk4.concealment.lost', payload: { units, hex: 'uL10', reason: 'moved' }, seq: 1 }) as LoggedEvent;
    expect(describeEvents(env, [ev([t34])], 'ru').map((l) => l.text).join(' ')).toMatch(/spent MP in a Good Order enemy's LOS \(ASLRB A12\.2, Case B\)/);
    expect(describeEvents(env, [ev([sq])], 'ru').map((l) => l.text).join(' ')).toMatch(/moved without Assault Movement/);
    const cc: LoggedEvent = { type: 'sk4.concealment.lost', payload: { units: [sq], hex: 'uL10', reason: 'ccReaction' }, seq: 1 } as LoggedEvent;
    expect(describeEvents(env, [cc], 'ru').map((l) => l.text).join(' ')).toMatch(/CC Reaction Fire.*A12\.141, D7\.21/);
  });
});

describe('greyed entries say why', () => {
  it('"Come out beneath a "?"" while a "?" window is open reads the window, not the engine\'s raw refusal', () => {
    const { engine, s } = bed('hip-acts');
    const env = engine.env(s);
    const here = Object.values(s.pieces).filter((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.loc.hex === 'uJ0');
    const e = comeOutEntries(env, 'ru', here, () => '"hip.comeOut" cannot answer a "asl.cz.window" decision');
    expect(e[0]).toMatchObject({ disabled: true, hint: expect.stringMatching(/Answer the open "\?" window first.*A12\.32/) });
    expect(e[0]!.hint).not.toMatch(/cannot answer/);
  });
});

describe('the ammunition a Gun shot announces', () => {
  it('AP on the Vehicle Target Type where the weapon has it, as the engine fires it; HE otherwise', () => {
    const { engine, s } = bed('cz58-fire');
    const env = engine.env(s);
    const pz = Object.values(s.pieces).find((p) => p.defId === 'ge.pzivf2')!.id;
    expect(shotAmmo(env, pz, 'VTT')).toBe('AP');
    expect(shotAmmo(env, pz, 'ITT')).toBe('HE');
    expect(shotAmmo(env, pz, 'VTT', 'HE')).toBe('HE');
  });
});
