import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent, SideId } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, hiddenUnitsModule, piecesModule, redactState, turnModule } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { makeEngine, type PieceSpec } from '../fixtures';

/*
 * The order of intersecting Fire Lanes (ASLRB A9.222: "in an order chosen by the firer") is a pause the moving side sees, so
 * it opens on public facts only: the lanes in place and their records (shown to both sides) and the moving stack. Twins with
 * a hidden German squad able to fire at the Location two lanes cross, and with that squad far off, give the Russian seat and
 * the public view the same steps, decisions and pauses through the lanes' laying, the order chosen and the attacks.
 *
 * Board u, Open Ground but the two hiding hexes: lane A from the MMG in K5 down column K, lane B from the LMG in N9 along
 * N9-M9-L8-K8-J7; the third Russian squad enters K8.
 */
const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules, hiddenUnitsModule];
const AREA = ['uI9', 'uGG1'];
const scenario = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
  forces: [{ id: 'ge', side: 'ge', units: [], setup: { kind: 'area', hexes: AREA } }],
  ssr: [{ module: 'hidden-units', params: { side: 'ge', notOpenGround: true, rule: 'SSR 1' }, text: 'SSR 1' }],
};
const WOODS = Object.fromEntries(AREA.map((h) => [h, { terrain: 'woods' }]));
const PIECES: PieceSpec[] = [
  { id: 'g', def: 'ge.467', side: 'ge', hex: 'uK5' },
  { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
  { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uN9' },
  { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'g2' },
  { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uK10' },
  { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uL9' },
  { id: 'r3', def: 'ru.447', side: 'ru', hex: 'uJ8' },
];
const bed = (hidden: string) =>
  makeEngine({ board: 'u', scenario: scenario as never, modules: ASL, startPhase: 'MPh', counters: { [CZ_DEF_ID]: CZ_DEF }, terrain: WOODS, pieces: [...PIECES, { id: 'h1', def: 'ge.467', side: 'ge', hex: hidden, tags: { hip: true } }], dice: Array(80).fill([6, 4]).flat(), seed: 'lane-order' });
const view = (engine: Engine, s: GameState, viewer: SideId | null) => {
  const v = redactState(engine, s, viewer);
  const pieces = Object.fromEntries(Object.keys(v.pieces).sort().map((k) => [k, v.pieces[k]]));
  const move = v.ext['sk1.move'] as Record<string, unknown> | undefined;
  return JSON.stringify({ ...v, seq: 0, pieces, ext: move ? { ...v.ext, 'sk1.move': { ...move, stack: 'm' } } : v.ext }, (k, x) => (k === 'id' && typeof x === 'string' && /^d\d+$/.test(x) ? 'd' : x));
};
const stream = (e: Engine, s: GameState, events: LoggedEvent[], viewer: SideId | null) =>
  JSON.stringify(e.redactTransition(viewer, (x) => redactState(e, x, viewer), s, events).map((ev) => ({ type: ev.type, payload: ev.type === 'view.patch' ? '…' : ev.payload })), (k, v) => ((k === 'id' && typeof v === 'string' && /^d\d+$/.test(v)) || k === 'stack' ? 'd' : v));

/** Each step for whichever seat the decision is asked of; a German First Fire offer not named is passed. */
const STEPS: Record<string, unknown>[] = [
  { type: 'move.start', units: ['r1'] },
  { type: 'move.step', to: 'uK9' },
  { type: 'defFire', decl: { units: [], sw: ['mmg'], target: 'uK9', fireLane: ['mmg'] } },
  { type: 'fireLane.place', mg: 'mmg', grain: 'hex', to: 'uK10' },
  { type: 'move.end' },
  { type: 'move.start', units: ['r2'] },
  { type: 'move.step', to: 'uL8' },
  { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'uL8', fireLane: ['lmg'] } },
  { type: 'fireLane.place', mg: 'lmg', grain: 'hex', to: 'uJ7' },
  { type: 'move.end' },
  { type: 'move.start', units: ['r3'] },
  { type: 'move.step', to: 'uK8' },
  { type: 'fireLane.next', lane: 'B' },
  { type: 'move.end' },
];

describe('the order of intersecting Fire Lanes reads alike whether a hidden unit could fire there (A9.222, A12.3)', () => {
  it('the Russian seat and the public view see the same steps, decisions and pauses', () => {
    const a = bed('uI9');
    const b = bed('uGG1');
    let sa = a.state;
    let sb = b.state;
    const kinds: string[] = [];
    const go = (step: Record<string, unknown>) => {
      const da = a.engine.currentDecision(sa)!;
      const db = b.engine.currentDecision(sb)!;
      expect(`${da.kind}:${da.owner}`).toBe(`${db.kind}:${db.owner}`);
      kinds.push(`${da.kind}:${da.owner}`);
      const ta = a.engine.submit(sa, { ...step, side: da.owner, decisionId: da.id } as Action);
      const tb = b.engine.submit(sb, { ...step, side: db.owner, decisionId: db.id } as Action);
      for (const v of ['ru', null] as const) expect(stream(a.engine, sa, ta.events as LoggedEvent[], v), `${JSON.stringify(step)} (${v})`).toBe(stream(b.engine, sb, tb.events as LoggedEvent[], v));
      sa = ta.state;
      sb = tb.state;
      for (const v of ['ru', null] as const) expect(view(a.engine, sa, v)).toBe(view(b.engine, sb, v));
    };
    for (const step of STEPS) {
      // Pass the German First Fire offers the script does not answer.
      for (let i = 0; i < 6 && a.engine.currentDecision(sa)!.kind === 'firstFire' && step.type !== 'defFire'; i++) go({ type: 'defPass' });
      go(step);
      // The hidden squad could fire at the stack in K8 in one twin, not in the other.
      if (step.type === 'fireLane.next') {
        const can = (e: Engine, x: GameState) => e.legalActions(x, 'ge').some((y) => y.type === 'defFire' && (y['decl'] as { units: string[] }).units.includes('h1'));
        expect([can(a.engine, sa), can(b.engine, sb)]).toEqual([true, false]);
      }
    }
    expect(kinds).toContain('fireLaneOrder:ge');
  });
});
