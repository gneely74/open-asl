import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { CAPTURED_FROM, aslCoreModules, casualties, cvpLedger, heldCvp, inCoveredArc, nearestSpine, piecesModule, shotContext, statics, turnModule, type OrdnanceShot, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine } from '../fixtures';

/*
 * A captured Gun across Player Turns (ASLRB A26.222, A21.11, A21.12, A4.44): the Russians fire the German Gun they hold with
 * the captured penalties; they leave it, the German crew Recovers it in its MPh (the capture's CVP lost at once, the mark
 * off), and in the next Player Turn it fires for the Germans with no penalty; every fire mark comes off as Player Turns
 * end, and the units move and fire on.
 */

const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }], forces: [] };
const MODULES = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

/** Plays on, passing and ending phases, until `until` holds. */
function playTo(engine: Engine, s0: GameState, until: (s: GameState) => boolean): GameState {
  let s = s0;
  for (let i = 0; i < 400 && !until(s) && !s.result; i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal[0]!;
    s = act(engine, s, a).state;
  }
  return s;
}
const settle = (engine: Engine, s0: GameState) => {
  let s = s0;
  while (engine.currentDecision(s)!.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
  return s;
};
const MARKS = ['fire', 'firedSw', 'firedSwAs', 'swUsed', 'rofFired', 'intensive', 'moved'];
const marks = (s: GameState, ids: string[]) => ids.flatMap((id) => MARKS.filter((m) => s.pieces[id]?.tags[m] !== undefined).map((m) => `${id}.${m}`));
const labels = (engine: Engine, s: GameState, shot: OrdnanceShot, mode: 'prep' | 'final', side: string) =>
  engine.env(s).explain('ordnance.thDrm', shotContext(engine.env(s), shot, mode, side), 0).trace.filter((t) => !t.suppressedBy && t.before !== t.after).map((t) => t.label ?? t.id);

describe('A26.222 across turns: a captured Gun fired by its captor, Recovered by its owner, and fired by him', () => {
  it('fires for the Russians with the captured penalties; the German crew Recovers it; next Player Turn it fires for the Germans with none, the mark gone', () => {
    // The Russian crew holds the German 75L AT Gun in J6, its Covered Arc toward the Germans in J2 (a 4-6-7) and J3 (a crew).
    const probe = makeEngine({ board: 'u', scenario: RU_GE, modules: MODULES, startPhase: 'PFPh', pieces: [], dice: [] }) as { engine: Engine; state: GameState };
    const map = statics(probe.engine.env(probe.state)).map;
    const ca = inCoveredArc(map.hex('uJ6')!.cube, 0, map.hex('uJ2')!.cube) ? 0 : nearestSpine(map.hex('uJ6')!.cube, 0, map.hex('uJ2')!.cube)!;
    // To Hit DR 3+4: a miss with the captured +2, under the lowered B#, ROF lost; then 3s.
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: MODULES,
      startPhase: 'PFPh',
      pieces: [
        { id: 'rc', def: 'ru.228c', side: 'ru', hex: 'uJ6' },
        { id: 'gun', def: 'ge.AT75L', side: 'ru', heldBy: 'rc', tags: { [CAPTURED_FROM]: 'ge', ca } },
        { id: 'gs', def: 'ge.467', side: 'ge', hex: 'uJ2' },
        { id: 'gc', def: 'ge.228c', side: 'ge', hex: 'uJ3' },
      ],
      counters: { 'ru.228c': { id: 'ru.228c', nationality: 'ru', kind: 'crew', quality: 'E', fp: 2, range: 2, morale: 8, brokenMorale: 8, selfRally: true, assaultFire: false, elrExempt: true } as never },
      dice: [3, 4, ...Array(200).fill(3)],
    }) as { engine: Engine; state: GameState };
    const ru: OrdnanceShot = { weapon: 'gun', target: 'uJ2', targetType: 'ITT' };
    // The capture's two CVP are the Russians' (booked as the Germans' loss) while they hold it.
    let s = { ...state, ext: { ...state.ext, 'sk1.casualties': [{ unit: 'gun', side: 'ge', kind: 'captured', defId: 'ge.AT75L', vp: 2, turn: 1, phase: 'RPh', reason: 'captured (ASLRB A26.222)' }] } } as GameState;
    expect(labels(engine, s, ru, 'prep', 'ru')).toContain('+2 captured use');
    expect(shotContext(engine.env(s), ru, 'prep', 'ru').captured).toBe(true);
    s = act(engine, s, { type: 'fire.ordnance', shot: ru }).state;
    expect(s.pieces['gun']!.tags['fire']).toBe('prep');
    // The German Player Turn: the marks of the Russian fire are gone; the Gun still captured.
    s = playTo(engine, s, (x) => x.phase === 'MPh' && x.attacker === 'ge');
    expect(marks(s, ['rc', 'gun'])).toEqual([]);
    expect(s.pieces['gun']!.tags[CAPTURED_FROM]).toBe('ge');
    // The next Russian MPh: the crew leaves the Gun in J6 (A4.43) and moves off to J8.
    s = playTo(engine, s, (x) => x.phase === 'MPh' && x.attacker === 'ru' && x.turn === 2);
    s = act(engine, s, { type: 'move.drop', sw: 'gun' }).state;
    s = act(engine, s, { type: 'move.start', units: ['rc'] }).state;
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'uJ7' }).state);
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'uJ8' }).state);
    s = settle(engine, act(engine, s, { type: 'move.end' }).state);
    expect(s.pieces['gun']!.loc).toEqual({ kind: 'hex', hex: 'uJ6' });
    // The German MPh: the German crew walks into J6 and Recovers it (A4.44).
    s = playTo(engine, s, (x) => x.phase === 'MPh' && x.attacker === 'ge' && x.turn === 2);
    expect(s.pieces['gun']!.tags[CAPTURED_FROM]).toBe('ge');
    s = act(engine, s, { type: 'move.start', units: ['gc'] }).state;
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'uJ4' }).state);
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'uJ5' }).state);
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'uJ6' }).state);
    s = settle(engine, act(engine, s, { type: 'move.recover', unit: 'gc', sw: 'gun' }).state);
    expect(s.pieces['gun']).toMatchObject({ side: 'ge', loc: { kind: 'held', by: 'gc' } });
    expect(s.pieces['gun']!.tags[CAPTURED_FROM]).toBeUndefined();
    expect(heldCvp(engine.env(s), 'gun')).toBe(0);
    expect(casualties(engine.env(s), 'ge').map((c) => [c.kind, c.vp])).toEqual([['captured', 2], ['released', -2]]);
    // The ledger shows the capture struck through, recovered by its owner; nothing to double at the end.
    const l = cvpLedger(engine.env(s), 'ge');
    expect(l.released.map((r) => [r.of?.unit, r.row.reason])).toEqual([['gun', 'recovered by its owner (ASLRB A26.222)']]);
    expect(l.atEnd).toBe(0);
    s = settle(engine, act(engine, s, { type: 'move.end' }).state);
    // The Russian Player Turn 3: the German crew fires its own Gun in the DFPh, no captured or non-qualified penalty.
    s = playTo(engine, s, (x) => x.phase === 'DFPh' && x.attacker === 'ru' && x.turn === 3);
    expect([s.turn, s.phase, s.result ?? null]).toEqual([3, 'DFPh', null]);
    expect(marks(s, ['gc', 'gun'])).toEqual([]);
    const map2 = statics(engine.env(s)).map;
    const ge: OrdnanceShot = { weapon: 'gun', target: 'uJ8', targetType: 'ITT', ...(inCoveredArc(map2.hex('uJ6')!.cube, Number(s.pieces['gun']!.tags['ca']), map2.hex('uJ8')!.cube) ? {} : { ca: nearestSpine(map2.hex('uJ6')!.cube, Number(s.pieces['gun']!.tags['ca']), map2.hex('uJ8')!.cube)! }) };
    const sc = shotContext(engine.env(s), ge, 'final', 'ge');
    expect([sc.captured, sc.nonQualified]).toEqual([false, false]);
    expect(labels(engine, s, ge, 'final', 'ge').some((l) => /captured|Non-Qualified/.test(l))).toBe(false);
    const d = engine.currentDecision(s)!;
    expect(engine.validate(s, { side: d.owner, decisionId: d.id, type: 'fire.ordnance', shot: ge } as never)).toBeNull();
    s = act(engine, s, { type: 'fire.ordnance', shot: ge }).state;
    // The next German Player Turn: the Gun's fire mark is gone and it is the Germans' own.
    s = playTo(engine, s, (x) => x.phase === 'PFPh' && x.attacker === 'ge' && x.turn === 3);
    expect(marks(s, ['gc', 'gun'])).toEqual([]);
    expect(s.pieces['gun']!.side).toBe('ge');
    expect(s.pieces['gun']!.tags[CAPTURED_FROM]).toBeUndefined();
  });
});
