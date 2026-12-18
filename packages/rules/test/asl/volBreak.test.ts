import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { VB_FAILURE_TO_ROUT, VB_MELEE, VB_NO_ENEMY, VB_SURRENDER, VOL_BREAK_DECISION, aslCoreModules, piecesModule, redactState, turnModule, volBreakIllegal, type CounterDef, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Voluntary Break (ASLRB A10.41, A10.532, A10.62). Board u is Open Ground but for the stone building uJ4 and the woods
 * uJ1; the Russians are the ATTACKER, so their rout step comes first.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const RU_GE: Partial<ScenarioDef> = { firstSide: 'ru', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 1 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 1 }] };
const TERRAIN: Record<string, HexTerrainSpec> = { uJ4: { terrain: 'building-stone' }, uJ1: { terrain: 'woods' } };
const COUNTERS: Record<string, CounterDef> = {
  'ru.L80': { id: 'ru.L80', nationality: 'ru', kind: 'leader', morale: 8, brokenMorale: 8, leadership: 0, selfRally: true } as CounterDef,
};

function game(pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string; scenario?: Partial<ScenarioDef>; hexMarkers?: Record<string, Record<string, unknown>>; terrain?: Record<string, HexTerrainSpec> } = {}) {
  return makeEngine({ board: 'u', terrain: { ...TERRAIN, ...opts.terrain }, scenario: opts.scenario ?? RU_GE, modules: ASL, startPhase: opts.startPhase ?? 'RtPh', pieces, counters: COUNTERS, ...(opts.dice ? { dice: opts.dice } : {}), ...(opts.hexMarkers ? { hexMarkers: opts.hexMarkers } : {}) });
}
const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);
const breakers = (engine: Engine, s: GameState, side = 'ru') => engine.legalActions(s, side).filter((a) => a.type === 'rout.volBreak').map((a) => a['unit'] as string).sort();
const why = (engine: Engine, s: GameState, unit: string) => volBreakIllegal(engine.env(s), unit);

/** Ends phases (passing every interrupt, breaking no unit) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string) {
  let s = s0;
  for (let i = 0; i < 300 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.volBreakDone' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('move') && !x.type.startsWith('advance.') && !x.type.startsWith('rout') && !x.type.startsWith('rally') && x.type !== 'defFire') ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('A10.41: who may break voluntarily', () => {
  it('a pinned 4-4-7 in the LOS and Normal Range of a German 4-6-7 three hexes off may; one out of its Normal Range may not', () => {
    const { engine, state } = game([
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4', tags: { pinned: true } },
      { id: 'far', def: 'ru.447', side: 'ru', hex: 'uB4' },
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ7' },
    ]);
    expect(engine.currentDecision(state)).toMatchObject({ kind: VOL_BREAK_DECISION, owner: 'ru' });
    expect(breakers(engine, state)).toEqual(['r']);
    expect(why(engine, state, 'far')).toBe(VB_NO_ENEMY);
  });

  it('a leader without a SW has no range (A10.532): he does not permit it at two hexes; ADJACENT he does', () => {
    const two = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'gl', def: 'ge.L91', side: 'ge', hex: 'uJ6' }]);
    expect(why(two.engine, two.state, 'r')).toBe(VB_NO_ENEMY);
    // (The German leader himself may break: the 4-4-7 has him in its LOS and Normal Range.)
    expect(two.engine.currentDecision(two.state)).toMatchObject({ kind: VOL_BREAK_DECISION, owner: 'ge' });
    const adj = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'gl', def: 'ge.L91', side: 'ge', hex: 'uJ5' }]);
    expect(breakers(adj.engine, adj.state)).toEqual(['r']);
  });

  it('a hidden unit ADJACENT does not permit it: it affects an enemy\'s RtPh only once its owner sacrifices its hidden status (A12.32); once on the board it does', () => {
    const hidden = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ5', tags: { hip: true } }]);
    expect(breakers(hidden.engine, hidden.state)).toEqual([]);
    expect(why(hidden.engine, hidden.state, 'r')).toBe(VB_NO_ENEMY);
    expect(hidden.engine.currentDecision(hidden.state)?.kind).not.toBe(VOL_BREAK_DECISION);
    expect(hidden.state.pieces['g']!.tags['hip']).toBe(true);
    // A leader without a SW has no range (A10.532): only the ADJACENT clause permits it.
    const shown = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'g', def: 'ge.L91', side: 'ge', hex: 'uJ5' }]);
    expect(breakers(shown.engine, shown.state)).toEqual(['r']);
    const t = act(shown.engine, shown.state, { type: 'rout.volBreak', unit: 'r' });
    expect(ev(t.events, 'asl.volBreak')).toEqual([{ unit: 'r', by: 'g', clause: 'adjacent' }]);
  });

  it('not if, broken, it could reach no legal end to its rout (Failure to Rout, Q&A to A10.41); not in Melee (A11.16)', () => {
    const { engine } = game([]);
    const ring = (engine.statics as { map: { neighbors(h: string): string[] } }).map.neighbors('uJ4');
    const trapped = game([{ id: 'r', def: 'ru.247', side: 'ru', hex: 'uJ4' }, ...ring.map((h, i) => ({ id: `g${i}`, def: 'ge.467', side: 'ge', hex: h }))]);
    expect(why(trapped.engine, trapped.state, 'r')).toBe(VB_FAILURE_TO_ROUT);
    const melee = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ4' }], { hexMarkers: { uJ4: { melee: true } } });
    expect(why(melee.engine, melee.state, 'r')).toBe(VB_MELEE);
  });
});

describe('A10.41: the break', () => {
  it('no Voluntary Break into an immediate surrender (Q&A to A10.41 & A20.21)', () => {
    // In the open beside a German 4-6-7: broken, it could rout only across Open Ground in his LOS.
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uR8' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uR7' }]);
    expect(volBreakIllegal(engine.env(state), 'r')).toBe(VB_SURRENDER);
  });

  it('broken, DM, its Pin gone; no ELR or Disruption follows, even for a unit at the end of its chain', () => {
    const { engine, state } = game([{ id: 'r', def: 'ru.426', side: 'ru', hex: 'uJ4', tags: { pinned: true } }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ7' }]);
    const t = act(engine, state, { type: 'rout.volBreak', unit: 'r' });
    expect(t.state.pieces['r']!.tags).toMatchObject({ broken: true, dm: true });
    expect(t.state.pieces['r']!.tags['pinned']).toBeUndefined();
    expect(t.state.pieces['r']!.tags['disrupted']).toBeUndefined();
    expect(t.events.some((e) => e.type === 'sk1.check')).toBe(false);
    // The only one: the step ends and its routs begin, the broken unit among them.
    expect(engine.currentDecision(t.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
    expect(engine.legalActions(t.state, 'ru').some((a) => a.type === 'rout.step' && a['unit'] === 'r')).toBe(true);
  });

  it('a leader breaking voluntarily causes the LLTC (A10.2)', () => {
    const { engine, state } = game([{ id: 'l', def: 'ru.L91', side: 'ru', hex: 'uJ4' }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ7' }], { dice: [1, 1] });
    const t = act(engine, state, { type: 'rout.volBreak', unit: 'l' });
    expect(ev<{ unit: string; reason: string }>(t.events, 'sk1.check').map((c) => [c.unit, c.reason])).toEqual([['r', 'LLTC']]);
  });

  it('the Comprehensive Rout Example: the pinned HS breaks before any rout, the Disrupted squad surrenders, then the HS must rout', () => {
    const { engine, state } = game([
      { id: 'hs', def: 'ru.247', side: 'ru', hex: 'uJ4', tags: { pinned: true } },
      { id: 'd', def: 'ru.426', side: 'ru', hex: 'uK4', tags: { broken: true, dm: true, disrupted: true } },
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ5' },
      { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uK5' },
      // Woods in J3: broken, the HS could rout away without Interdiction, so it would not surrender (Q&A to A10.41 & A20.21).
    ], { terrain: { uJ3: { terrain: 'woods' } } });
    expect(engine.currentDecision(state)?.kind).toBe(VOL_BREAK_DECISION);
    // The Disrupted squad has not surrendered yet: the Voluntary Breaks come first.
    expect(state.pieces['d']!.loc.kind).toBe('hex');
    const t = act(engine, state, { type: 'rout.volBreak', unit: 'hs' });
    // Q2 "must Surrender to the 4-6-7 in R1 despite having a legal rout path": the German takes it (A20.21).
    expect(ev(t.events, 'asl.surrender').map((x) => (x as { units: string[] }).units)).toEqual([['d']]);
    expect(t.events.findIndex((e) => e.type === 'asl.volBreak')).toBeLessThan(t.events.findIndex((e) => e.type === 'asl.surrender'));
    expect(engine.currentDecision(t.state)).toMatchObject({ kind: 'asl.surrender', owner: 'ge' });
    const s = act(engine, t.state, { type: 'surrender.accept', to: 'g2', units: ['d'] }).state;
    expect(s.pieces['d']).toMatchObject({ defId: 'x.unarmed', loc: { kind: 'guarded', by: 'g2' } });
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'rout.step' && a['unit'] === 'hs')).toBe(true);
    expect(s.phase).toBe('RtPh');
  });

  it('the DEFENDER breaks at the start of its own rout step, after the ATTACKER’s routs (Q&A to A10.41)', () => {
    // The broken Russian 4-4-7 in the woods uJ1 may rout (DM) but need not; both 4-4-7 and the German may break voluntarily.
    const { engine, state } = game([
      { id: 'rb', def: 'ru.447', side: 'ru', hex: 'uJ1', tags: { broken: true, dm: true } },
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ4' },
      { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ8' },
    ]);
    expect(engine.currentDecision(state)).toMatchObject({ kind: VOL_BREAK_DECISION, owner: 'ru' });
    let s = act(engine, state, { type: 'rout.volBreakDone' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'phase', owner: 'ru' });
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: VOL_BREAK_DECISION, owner: 'ge' });
    expect(s.ext['asl.volBreak']).toEqual({ side: 'ge', done: false });
  });
});

describe('A10.41: the seat\'s own view answers as the full position does', () => {
  it('a hidden squad may break once the step is open (Q&A [K33] to A12.14 & A12.3): its owner\'s view and the full position agree, near the enemy and out of his range', () => {
    for (const g of ['uJ5', 'uJ7', 'uJ9']) {
      const { engine, state } = game([
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4', tags: { hip: true } },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'uK4' },
        { id: 'g', def: 'ge.467', side: 'ge', hex: g },
      ]);
      const d = engine.currentDecision(state)!;
      expect(d.kind).toBe(VOL_BREAK_DECISION);
      const view = redactState(engine, state, 'ru');
      for (const unit of ['r', 'r2']) {
        const a = { type: 'rout.volBreak', unit, side: 'ru', decisionId: d.id } as Action;
        expect(engine.validate(view, a), `${unit} vs ${g}`).toBe(engine.validate(state, a));
      }
    }
  });
});

describe('A10.41 across turns', () => {
  it('a 4-4-7 breaks voluntarily, routs to the woods, rallies the next RPh, then moves and fires; no Voluntary Break state is left', () => {
    // The 4-4-7 in the stone building uJ4, a German 4-6-7 three hexes off in uJ7; the woods uJ1. The 8-0 waits in the woods.
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ4' }, { id: 'l', def: 'ru.L80', side: 'ru', hex: 'uJ1' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ7' }], { dice: [3, 4, 1, 1, 1, 1] });
    let s = act(engine, state, { type: 'rout.volBreak', unit: 'r' }).state;
    for (const to of ['uJ3', 'uJ2', 'uJ1']) if (s.pieces['r']!.loc.kind === 'hex' && (s.pieces['r']!.loc as { hex: string }).hex !== 'uJ1') s = act(engine, s, { type: 'rout.step', unit: 'r', to }).state;
    expect(s.pieces['r']!.loc).toMatchObject({ kind: 'hex', hex: 'uJ1' });
    s = until(engine, s, 'RPh', 'ge');
    expect(s.ext['asl.volBreak']).toBeUndefined();
    s = until(engine, s, 'RPh', 'ru');
    // The Wind Change DR (3+4), then the 8-0 rallies it: 1+1 (+4 DM? its DM is gone by the end of the last RPh only, so +4).
    s = act(engine, s, { type: 'rally.rally', leader: 'l', unit: 'r' }).state;
    expect(s.pieces['r']!.tags['broken']).toBeUndefined();
    s = until(engine, s, 'MPh', 'ru');
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'move.start' && (a['units'] as string[]).includes('r'))).toBe(true);
  });
});
