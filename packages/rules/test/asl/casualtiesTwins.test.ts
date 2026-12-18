import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameState, RuleModule, SideId } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, casualties, piecesModule, redactState, turnModule } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { makeEngine, type PieceSpec } from '../fixtures';

/*
 * The casualty ledger in a view (ASLRB A12.16): a squad Casualty Reduced beneath the top counter of a stack the viewer may
 * not inspect stays beneath it as a half-squad; the ledger's row may give its CVP but not which squad it was. Twins differ
 * only in that squad (a 4-4-7 or a 4-5-8, reduced to the same 2-4-7 beneath the same 9-1).
 */
const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules];
/** Records a Casualty Reduction as the morale rules would (`sk1.casualtyReduced` books the ledger row). */
const testReduce: RuleModule = {
  id: 'test.reduce',
  install(r) {
    r.action<Action & { unit: string; from: string; to: string }>({
      type: 'test.reduce',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        ctx.emit('piece.replaced', { id: a.unit, defId: a.to });
        ctx.emit('sk1.casualtyReduced', { unit: a.unit, from: a.from, to: a.to, reason: 'test' });
      },
    });
    // An elimination as a Commissar's, a failed rally's or an attack's would make it (`sk1.casualties.eliminated` books it).
    r.action<Action & { unit: string }>({
      type: 'test.eliminate',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        ctx.emit('piece.eliminated', { id: a.unit, reason: 'test' });
      },
    });
    // An elimination out of a concealed stack whose survivor then loses its "?" in the same action (a Sniper's kill and
    // the Leader Loss MC that follows), or a tag later cleared (the end of the Player Turn clears `lastHex`).
    r.action<Action & { unit: string; then: string; tags: Record<string, null> }>({
      type: 'test.eliminateThen',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        if (a.unit) ctx.emit('piece.eliminated', { id: a.unit, reason: 'test' });
        ctx.emit('piece.tagged', { id: a.then, tags: a.tags });
      },
    });
  },
};
const TOP: PieceSpec = { id: 'L1', def: 'ru.L91', side: 'ru', hex: 'zK5', tags: { onTop: 1 } };
const bed = (squad: string, germanHex: string) =>
  makeEngine({
    board: 'z',
    scenario: { firstSide: 'ge', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] },
    modules: [...ASL, testReduce],
    startPhase: 'PFPh',
    counters: { [CZ_DEF_ID]: CZ_DEF },
    terrain: { zK4: { terrain: 'woods' } },
    pieces: [TOP, { id: 'r1', def: squad, side: 'ru', hex: 'zK5' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: germanHex }],
    seed: 'twins',
  });
const view = (engine: Engine, s: GameState, viewer: SideId | null) => {
  const v = redactState(engine, s, viewer);
  const pieces = Object.fromEntries(Object.keys(v.pieces).sort().map((k) => [k, v.pieces[k]]));
  return JSON.stringify({ ...v, seq: 0, pieces });
};
const reduce = (engine: Engine, s: GameState, from: string, to: string) => {
  const d = engine.currentDecision(s)!;
  return engine.submit(s, { type: 'test.reduce', unit: 'r1', from, to, side: d.owner, decisionId: d.id } as Action);
};

const eliminate = (engine: Engine, s: GameState) => {
  const d = engine.currentDecision(s)!;
  return engine.submit(s, { type: 'test.eliminate', unit: 'r1', side: d.owner, decisionId: d.id } as Action);
};
const stream = (e: Engine, s: GameState, t: { events: unknown[] }, viewer: SideId | null) => JSON.stringify(e.redactTransition(viewer, (x) => redactState(e, x, viewer), s, t.events as never).map((ev) => ({ type: ev.type, payload: ev.payload })));

describe('the casualty ledger names no counter beneath a stack the viewer may not inspect (A12.16)', () => {
  for (const viewer of ['ge', null] as const) {
    it(`${viewer ?? 'public'} view: a squad reduced beneath the 9-1 out of every German LOS reads the same in both twins; its owner sees the counter`, () => {
      // zK1, behind the woods of zK4: no LOS to the Russian stack.
      const A = bed('ru.447', 'zK1');
      const B = bed('ru.458', 'zK1');
      const ta = reduce(A.engine, A.state, 'ru.447', 'ru.247');
      const tb = reduce(B.engine, B.state, 'ru.458', 'ru.247');
      expect(casualties(A.engine.env(ta.state))[0]).toMatchObject({ kind: 'reduced', defId: 'ru.447', vp: 1 });
      expect(view(A.engine, ta.state, viewer)).toBe(view(B.engine, tb.state, viewer));
      const rows = redactState(A.engine, ta.state, viewer).ext['sk1.casualties'] as { defId: string; vp: number }[];
      expect(rows).toEqual([expect.objectContaining({ defId: '?', vp: 1 })]);
      expect(stream(A.engine, A.state, ta, viewer)).toBe(stream(B.engine, B.state, tb, viewer));
      expect(stream(A.engine, A.state, ta, viewer)).not.toMatch(/ru\.4[45][78]/);
      // The owner's own view names it.
      expect((redactState(A.engine, ta.state, 'ru').ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('ru.447');
    });
  }
  it('a German unit with a LOS to the stack may inspect it, and reads the counter', () => {
    const A = bed('ru.447', 'zK6');
    const ta = reduce(A.engine, A.state, 'ru.447', 'ru.247');
    expect((redactState(A.engine, ta.state, 'ge').ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('ru.447');
  });
});

describe('a unit eliminated out of a stack the viewer may not inspect stays unnamed: its row and its piece (A12.16)', () => {
  for (const viewer of ['ge', null] as const) {
    it(`${viewer ?? 'public'} view: a squad eliminated beneath the 9-1 out of every German LOS reads the same in both twins, CVP included; its owner sees the counter`, () => {
      const A = bed('ru.447', 'zK1');
      const B = bed('ru.458', 'zK1');
      const ta = eliminate(A.engine, A.state);
      const tb = eliminate(B.engine, B.state);
      expect(casualties(A.engine.env(ta.state))[0]).toMatchObject({ kind: 'eliminated', defId: 'ru.447', vp: 2 });
      expect(view(A.engine, ta.state, viewer)).toBe(view(B.engine, tb.state, viewer));
      const v = redactState(A.engine, ta.state, viewer);
      // Neither the eliminated piece nor its id: the row keeps its side and CVP only.
      expect(v.pieces['r1']).toBeUndefined();
      expect(v.ext['sk1.casualties']).toEqual([expect.objectContaining({ side: 'ru', kind: 'eliminated', defId: '?', vp: 2 })]);
      expect((v.ext['sk1.casualties'] as { unit?: string }[])[0]!.unit).toBeUndefined();
      expect(JSON.stringify(v)).not.toMatch(/ru\.4[45][78]/);
      expect(stream(A.engine, A.state, ta, viewer)).toBe(stream(B.engine, B.state, tb, viewer));
      expect(stream(A.engine, A.state, ta, viewer)).not.toMatch(/ru\.4[45][78]/);
      // The owner's own view names it, and keeps the piece.
      const own = redactState(A.engine, ta.state, 'ru');
      expect((own.ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('ru.447');
      expect(own.pieces['r1']).toMatchObject({ defId: 'ru.447', loc: { kind: 'eliminated' } });
    });
  }
  it('a German unit with a LOS to the Location reads the counter and sees the eliminated piece', () => {
    const A = bed('ru.447', 'zK6');
    const ta = eliminate(A.engine, A.state);
    for (const viewer of ['ge', null] as const) {
      const v = redactState(A.engine, ta.state, viewer);
      expect((v.ext['sk1.casualties'] as { defId: string; unit: string }[])[0]).toMatchObject({ defId: 'ru.447', unit: 'r1' });
      expect(v.pieces['r1']).toMatchObject({ defId: 'ru.447', loc: { kind: 'eliminated' } });
    }
  });
  it('a unit alone in its Location, its own top counter, is named once eliminated out of LOS, as it was shown while it stood', () => {
    const { engine, state } = makeEngine({
      board: 'z',
      scenario: { firstSide: 'ge', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] },
      modules: [...ASL, testReduce],
      startPhase: 'PFPh',
      counters: { [CZ_DEF_ID]: CZ_DEF },
      terrain: { zK4: { terrain: 'woods' } },
      pieces: [{ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK1' }],
      seed: 'twins',
    });
    expect(redactState(engine, state, 'ge').pieces['r1']).toMatchObject({ defId: 'ru.447' });
    const t = eliminate(engine, state);
    for (const viewer of ['ge', null] as const) {
      const v = redactState(engine, t.state, viewer);
      expect(v.pieces['r1']).toMatchObject({ defId: 'ru.447', loc: { kind: 'eliminated' } });
      expect((v.ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('ru.447');
    }
  });
  it('the Starter Kit, which has no Right of Inspection, shows the eliminated counter as before', () => {
    const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
    const { engine, state } = makeEngine({
      board: 'z',
      scenario: { firstSide: 'ge', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] },
      modules: [...SK, testReduce],
      startPhase: 'PFPh',
      terrain: { zK4: { terrain: 'woods' } },
      pieces: [{ ...TOP, tags: {} }, { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK1' }],
      seed: 'twins',
    });
    const t = eliminate(engine, state);
    const v = redactState(engine, t.state, 'ge');
    expect((v.ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('ru.447');
    expect(v.pieces['r1']).toMatchObject({ defId: 'ru.447' });
  });
});

describe('which counter an eliminated unit was is told, or not, as it is eliminated, and stays so (A12.16, A12.14)', () => {
  const act = (engine: Engine, s: GameState, unit: string, then: string, tags: Record<string, null>) => {
    const d = engine.currentDecision(s)!;
    return engine.submit(s, { type: 'test.eliminateThen', unit, then, tags, side: d.owner, decisionId: d.id } as Action);
  };
  it('a unit eliminated out of a concealed stack is named, and stays named when its survivor loses its "?" in the same action', () => {
    const { engine, state } = makeEngine({
      board: 'z',
      scenario: { firstSide: 'ge', sides: [{ side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }, { side: 'ge', name: 'German', nationality: 'ge', elr: 3 }] },
      modules: [...ASL, testReduce],
      startPhase: 'PFPh',
      counters: { [CZ_DEF_ID]: CZ_DEF },
      terrain: { zK4: { terrain: 'woods' } },
      pieces: [
        { ...TOP, tags: { onTop: 1, concealed: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK1' },
      ],
      seed: 'twins',
    });
    const t = act(engine, state, 'r1', 'L1', { concealed: null });
    for (const viewer of ['ge', null] as const) {
      const v = redactState(engine, t.state, viewer);
      expect(v.pieces['r1']).toMatchObject({ defId: 'ru.447', loc: { kind: 'eliminated' } });
      expect((v.ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('ru.447');
      // Not shown and then taken back: the viewer receives the action event by event (its casualty among them), not
      // only its outcome in one patch.
      expect(JSON.parse(stream(engine, state, t, viewer)).map((e: { type: string }) => e.type)).toContain('sk1.casualty');
    }
  });
  it('a unit eliminated unnamed stays unnamed once its Location\'s record is cleared at the end of the Player Turn', () => {
    const A = bed('ru.447', 'zK1');
    const ta = eliminate(A.engine, A.state);
    const tb = act(A.engine, ta.state, '', 'r1', { lastHex: null });
    expect(tb.state.pieces['r1']!.tags['lastHex']).toBeUndefined();
    for (const viewer of ['ge', null] as const) {
      const v = redactState(A.engine, tb.state, viewer);
      expect(v.pieces['r1']).toBeUndefined();
      expect((v.ext['sk1.casualties'] as { defId: string }[])[0]!.defId).toBe('?');
    }
  });
});
