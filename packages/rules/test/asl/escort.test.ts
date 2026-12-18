import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { askPhaseOwner } from '../../src/common/turn';
import { ESCORT_EVENT, aslCoreModules, capture, casualties, casualtyVp, escortTargets, exitRows, exitVp, exitedPieces, friendlyEdges, hasUnitsInPlay, heldCvp, piecesModule, statics, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Prisoners leaving the map with their Guard (ASLRB A26.23, A20.53, A26.221): exit rows of the captor at the prisoners'
 * normal VP, doubled at the end; the escort off a Friendly Board Edge (the Guard not eliminated, its prisoners still
 * captured); the Friendly Board Edge "through which no enemy units have entered". Board u is Open Ground: the Germans set
 * up on/between hexrows S and GG (their Friendly Board Edge is the east edge), the Russians on/between C and P; the
 * Germans exit VP off the west edge.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const testModule: RuleModule = {
  id: 'test.escort',
  install(r) {
    const again = (ctx: Ctx, d: { id: string; owner: string }) => {
      ctx.popDecision(d.id);
      askPhaseOwner(ctx, d.owner);
    };
    r.action<Action & { unit: string; guard: string }>({ type: 'test.capture', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (capture(ctx, a.unit, a.guard, 'cc'), again(ctx, d)) });
    r.action<Action & { id: string; hex: string }>({ type: 'test.move', decisionKinds: ['phase'], resolve: (ctx: Ctx, a, d) => (ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex } }), again(ctx, d)) });
  },
};
const cols = (from: string, to: string) => {
  const all = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG'];
  return all.slice(all.indexOf(from), all.indexOf(to) + 1).flatMap((c) => Array.from({ length: 11 }, (_, i) => `u${c}${i}`));
};
const SCENARIO: Partial<ScenarioDef> = {
  firstSide: 'ge',
  turns: 2,
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
  forces: [
    { id: 'ru', side: 'ru', units: [], setup: { kind: 'area', description: 'C-P', hexes: cols('C', 'P') } },
    { id: 'ge', side: 'ge', units: [], setup: { kind: 'area', description: 'S-GG', hexes: cols('S', 'GG') } },
  ],
  victory: [{ kind: 'exitVp', side: 'ge', edge: 'W', vp: 12 }],
};
const COUNTERS: Record<string, CounterDef> = {
  'ru.228c': { id: 'ru.228c', nationality: 'ru', kind: 'crew', quality: 'E', fp: 2, range: 2, morale: 8, brokenMorale: 8, selfRally: true, assaultFire: false, elrExempt: true } as CounterDef,
};

function game(pieces: PieceSpec[], opts: { phase?: string; modules?: RuleModule[]; scenario?: Partial<ScenarioDef> } = {}) {
  return makeEngine({ board: 'u', scenario: { ...SCENARIO, ...opts.scenario }, modules: opts.modules ?? ASL, extra: [testModule], startPhase: opts.phase ?? 'MPh', pieces, counters: COUNTERS, dice: Array(200).fill(3) }) as { engine: Engine; state: GameState };
}
const decision = (engine: Engine, s: GameState) => engine.currentDecision(s)!;
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => engine.validate(s, { side: decision(engine, s).owner, decisionId: decision(engine, s).id, ...a } as Action);
const legalOf = (engine: Engine, s: GameState) => engine.legalActions(s, decision(engine, s).owner);
/** A German Guard `g` at `hex` holding a captured Russian crew `c` and squad `s` (captured in place, A20.5). */
function guarded(hex: string, more: PieceSpec[] = [], opts: Parameters<typeof game>[1] = {}) {
  const { engine, state } = game([{ id: 'g', def: 'ge.467', side: 'ge', hex }, { id: 'c', def: 'ru.228c', side: 'ru', hex }, { id: 's', def: 'ru.447', side: 'ru', hex }, ...more], opts);
  let s = act(engine, state, { type: 'test.capture', unit: 'c', guard: 'g' }).state;
  s = act(engine, s, { type: 'test.capture', unit: 's', guard: 'g' }).state;
  return { engine, s };
}
/** Plays on, ending phases and declining every choice, until `until` holds or the game ends. */
function playTo(engine: Engine, s0: GameState, until: (s: GameState) => boolean) {
  let s = s0;
  const events: GameEvent[] = [];
  for (let i = 0; i < 600 && !until(s) && !s.result; i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const a = legal.find((x) => x.type === 'defPass') ?? legal.find((x) => x.type === 'move.end') ?? legal.find((x) => x.type === 'endPhase') ?? legal.find((x) => x.type === 'rally.done') ?? legal.find((x) => x.type !== 'escort.off')!;
    const r = act(engine, s, a);
    events.push(...r.events);
    s = r.state;
  }
  return { s, events };
}
const exitedRows = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.exited').map((e) => e.payload as { unit: string; side: string; vp: number; prisoner?: true; double?: true });

describe('A26.23: prisoners exited with their Guard', () => {
  it('a Guard exiting through the exit area takes its prisoners: each is the captor\'s Exit VP at its normal value (a captured crew two); they stay its prisoners off the map', () => {
    const { engine, s: s0 } = guarded('uA5', [{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uX5' }]);
    expect(casualtyVp(engine.env(s0), 'ru')).toBe(4);
    let s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    const t = act(engine, s, { type: 'move.exit', unit: 'g' });
    s = t.state;
    expect(exitedRows(t.events)).toEqual([
      { unit: 'g', side: 'ge', vp: 2 },
      { unit: 'c', side: 'ge', vp: 2, prisoner: true, guard: 'g' },
      { unit: 's', side: 'ge', vp: 2, prisoner: true, guard: 'g' },
    ]);
    expect(exitVp(engine.env(s), 'ge')).toBe(6);
    expect(exitVp(engine.env(s), 'ru')).toBe(0);
    // The prisoners keep their place above the Guard: not their own side's exits, still captured (A26.222).
    expect(s.pieces['c']!.loc).toEqual({ kind: 'guarded', by: 'g' });
    expect(exitedPieces(engine.env(s), 'ru')).toEqual([]);
    expect(exitedPieces(engine.env(s), 'ge').map((p) => p.id)).toEqual(['g']);
    expect(heldCvp(engine.env(s), 'c')).toBe(2);
    // Nothing settles them on the map again, whatever happens there; the Guard actions do not reach them.
    expect(check(engine, s, { type: 'prisoners.abandon', units: ['c'] })).not.toBeNull();
  });

  it('a step off the map takes them too; at the end of the scenario their exit rows double, and so does their capture (A26.23, A26.222, A20.1)', () => {
    const { engine, s: s0 } = guarded('uA5', [{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uX5' }], { scenario: { turns: 1 } });
    let s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    const off = legalOf(engine, s).find((a) => a.type === 'move.step' && !statics(engine.env(s)).map.hex(a['to'] as string));
    expect(off).toBeDefined();
    s = act(engine, s, { type: 'move.step', to: off!['to'] }).state;
    expect(exitVp(engine.env(s), 'ge')).toBe(6);
    const { s: end, events } = playTo(engine, s, () => false);
    expect(end.result).not.toBeNull();
    expect(exitedRows(events)).toEqual([
      { unit: 'c', side: 'ge', vp: 2, prisoner: true, guard: 'g', double: true },
      { unit: 's', side: 'ge', vp: 2, prisoner: true, guard: 'g', double: true },
    ]);
    expect(exitVp(engine.env(end), 'ge')).toBe(10);
    expect(casualties(engine.env(end), 'ru').filter((c) => c.kind === 'captured').map((c) => [c.unit, c.vp])).toEqual([['c', 2], ['s', 2], ['c', 2], ['s', 2]]);
    expect(exitRows(engine.env(end), 'ge').filter((r) => r.double).length).toBe(2);
  });
});

describe('A20.53: escorting prisoners off a Friendly Board Edge', () => {
  it('the Germans\' Friendly Board Edge is the east edge: their setup area alone touches it', () => {
    const { engine, s } = guarded('uGG5');
    expect(friendlyEdges(engine.env(s), 'ge')).toEqual(['E']);
    expect(friendlyEdges(engine.env(s), 'ru')).toEqual(['W']);
  });

  it('a moving Guard on an east edge hex escorts its prisoners off: not eliminated, no CVP and no Exit VP; the prisoners stay captured', () => {
    const { engine, s: s0 } = guarded('uGG5', [{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uX5' }]);
    let s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    expect(legalOf(engine, s).filter((a) => a.type === 'escort.off')).toEqual([expect.objectContaining({ type: 'escort.off', unit: 'g' })]);
    const t = act(engine, s, { type: 'escort.off', unit: 'g' });
    s = t.state;
    expect(t.events.filter((e) => e.type === ESCORT_EVENT).map((e) => e.payload)).toEqual([{ units: ['g'], side: 'ge', edge: 'E', prisoners: ['c', 's'] }]);
    expect(s.pieces['g']!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
    expect(s.pieces['c']!.loc).toEqual({ kind: 'guarded', by: 'g' });
    expect(t.events.filter((e) => e.type === 'sk1.casualty' || e.type === 'sk1.exited' || e.type === 'piece.eliminated')).toEqual([]);
    expect(exitVp(engine.env(s), 'ge')).toBe(0);
    expect(casualtyVp(engine.env(s), 'ge')).toBe(0);
    expect(heldCvp(engine.env(s), 's')).toBe(2);
    // Gone like an exited unit: the side's other unit is what it has left in play.
    expect(exitedPieces(engine.env(s), 'ge')).toEqual([]);
    expect(hasUnitsInPlay(engine.env(s), 'ge')).toBe(true);
    expect(decision(engine, s).kind).toBe('phase');
  });

  it('a step into the offboard hex beyond the edge escorts as the entry does; the hexes beyond the edge are its step targets', () => {
    const { engine, s: s0 } = guarded('uGG5');
    const s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    const beyond = escortTargets(engine.env(s), 'ge', 'uGG5');
    expect(beyond.length).toBeGreaterThan(0);
    const steps = legalOf(engine, s).filter((a) => a.type === 'move.step' && beyond.includes(a['to'] as string));
    expect(steps.length).toBe(beyond.length);
    const t = act(engine, s, steps[0]!);
    expect(t.events.filter((e) => e.type === ESCORT_EVENT).map((e) => (e.payload as { units: string[] }).units)).toEqual([['g']]);
    expect(t.events.filter((e) => e.type === 'sk1.exited')).toEqual([]);
    expect(t.state.pieces['g']!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
  });

  it('refused with the reason: on a north edge hex, for a unit without prisoners, before its move, with the MF spent, outside the MPh and APh', () => {
    const north = guarded('uS1', [{ id: 'n', def: 'ge.467', side: 'ge', hex: 'uGG6' }]);
    let s = act(north.engine, north.s, { type: 'move.start', units: ['g'] }).state;
    expect(check(north.engine, s, { type: 'escort.off', unit: 'g' })).toBe('Only from a hex of your Friendly Board Edge: east (ASLRB A20.53)');
    s = act(north.engine, s, { type: 'move.end' }).state;
    s = act(north.engine, s, { type: 'move.start', units: ['n'] }).state;
    expect(check(north.engine, s, { type: 'escort.off', unit: 'n' })).toBe('Only a Guard escorting prisoners may leave by a Friendly Board Edge (ASLRB A20.53)');
    // Off the map beyond the east edge without prisoners: the exit rules' own refusal stands.
    const step = escortTargets(north.engine.env(s), 'ge', 'uGG6')[0]!;
    expect(check(north.engine, s, { type: 'move.step', to: step })).toBe('Only a Guard escorting prisoners may leave by a Friendly Board Edge (ASLRB A20.53)');

    const east = guarded('uGG5');
    expect(check(east.engine, east.s, { type: 'escort.off', unit: 'g' })).toBe('Only a moving Guard leaves the map: start its move first (ASLRB A2.6, A20.53)');
    let m = act(east.engine, east.s, { type: 'move.start', units: ['g'] }).state;
    m = act(east.engine, m, { type: 'move.step', to: 'uGG4' }).state;
    m = act(east.engine, m, { type: 'move.step', to: 'uGG5' }).state;
    m = act(east.engine, m, { type: 'move.step', to: 'uGG6' }).state;
    m = act(east.engine, m, { type: 'move.step', to: 'uGG7' }).state;
    expect(check(east.engine, m, { type: 'escort.off', unit: 'g' })).toBe('Leaving the map costs 1 MF (0 left)');

    const fire = guarded('uGG5', [], { phase: 'PFPh' });
    expect(check(fire.engine, fire.s, { type: 'escort.off', unit: 'g' })).toBe('Guards escort their prisoners off in the MPh or APh (ASLRB A20.53)');
  });

  it('a stack with a unit that guards nothing cannot step off the friendly edge: only Guards escort', () => {
    const { engine, s: s0 } = guarded('uGG5', [{ id: 'n', def: 'ge.467', side: 'ge', hex: 'uGG5' }]);
    const s = act(engine, s0, { type: 'move.start', units: ['g', 'n'] }).state;
    const to = escortTargets(engine.env(s), 'ge', 'uGG5')[0]!;
    expect(check(engine, s, { type: 'move.step', to })).toBe('Only a Guard escorting prisoners may leave by a Friendly Board Edge (ASLRB A20.53)');
    // The Guard alone may still go: its entry, the rest of the stack moving on.
    const t = act(engine, s, { type: 'escort.off', unit: 'g' });
    expect(t.state.pieces['g']!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
    expect((t.state.ext['sk1.move'] as { units: string[] } | undefined)?.units).toEqual(['n']);
  });

  it('on a hex of its exit area the Guard exits for VP instead, its prisoners with it (A26.23)', () => {
    // The Germans exit off the east edge in this game: the edge is both.
    const { engine, s: s0 } = guarded('uGG5', [{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uX5' }], { scenario: { victory: [{ kind: 'exitVp', side: 'ge', edge: 'E', vp: 12 }] } });
    const s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    expect(check(engine, s, { type: 'escort.off', unit: 'g' })).toBe('This hex is on your exit area: leave the map here to exit for VP, the prisoners with their Guard (ASLRB A26.23)');
    const to = escortTargets(engine.env(s), 'ge', 'uGG5')[0]!;
    const t = act(engine, s, { type: 'move.step', to });
    expect(t.events.filter((e) => e.type === ESCORT_EVENT)).toEqual([]);
    expect(exitVp(engine.env(t.state), 'ge')).toBe(6);
  });

  it('in the APh: the escort entry or an advance off the edge; the Guard has advanced', () => {
    const a = guarded('uGG5', [], { phase: 'APh' });
    expect(legalOf(a.engine, a.s).filter((x) => x.type === 'escort.off')).toEqual([expect.objectContaining({ unit: 'g' })]);
    const t = act(a.engine, a.s, { type: 'escort.off', unit: 'g' });
    expect(t.state.pieces['g']).toMatchObject({ loc: { kind: 'offboard', edge: 'escorted' }, tags: { advanced: true } });
    const b = guarded('uGG5', [], { phase: 'APh' });
    const to = escortTargets(b.engine.env(b.s), 'ge', 'uGG5')[0]!;
    const u = act(b.engine, b.s, { type: 'advance', units: ['g'], to });
    expect(u.events.filter((e) => e.type === ESCORT_EVENT).map((e) => (e.payload as { units: string[] }).units)).toEqual([['g']]);
    expect(u.events.filter((e) => e.type === 'sk1.exited')).toEqual([]);
  });

  it('across turns: the escort in the MPh, then the rest of the Player Turn and the next; the other German unit moves and the escorted Guard never comes back; its prisoners double at the end', () => {
    const { engine, s: s0 } = guarded('uGG5', [{ id: 'h', def: 'ge.467', side: 'ge', hex: 'uX5' }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uK5' }]);
    let s = act(engine, s0, { type: 'move.start', units: ['g'] }).state;
    s = act(engine, s, { type: 'escort.off', unit: 'g' }).state;
    // The other German unit moves on in the same MPh.
    s = act(engine, s, { type: 'move.start', units: ['h'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uW5' }).state;
    s = act(engine, s, { type: 'move.end' }).state;
    // Into the Russian Player Turn and back to the German one.
    ({ s } = playTo(engine, s, (x) => x.turn === 2 && x.attacker === 'ge' && x.phase === 'MPh'));
    expect(s.pieces['g']!.loc).toEqual({ kind: 'offboard', edge: 'escorted' });
    expect(Object.keys(s.pieces['g']!.tags).filter((k) => k !== 'lastHex')).toEqual([]);
    expect(s.pieces['c']!.loc).toEqual({ kind: 'guarded', by: 'g' });
    expect(legalOf(engine, s).some((a) => a.type === 'move.start' && (a['units'] as string[]).includes('g'))).toBe(false);
    expect(check(engine, s, { type: 'move.start', units: ['h'] })).toBeNull();
    s = act(engine, s, { type: 'move.start', units: ['h'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uV5' }).state;
    expect((s.pieces['h']!.loc as { hex: string }).hex).toBe('uV5');
    const { s: end, events } = playTo(engine, s, () => false);
    expect(end.result).not.toBeNull();
    expect(events.filter((e) => e.type === 'sk1.casualty').map((e) => e.payload as { unit: string; kind: string; vp: number })).toEqual(
      expect.arrayContaining([expect.objectContaining({ unit: 'c', kind: 'captured', vp: 2 }), expect.objectContaining({ unit: 's', kind: 'captured', vp: 2 })]),
    );
    expect(heldCvp(engine.env(end), 'c')).toBe(4);
  });
});

describe('A20.53: "through which no enemy units have entered"', () => {
  it('a Russian unit entering by the east edge takes it from the Germans for the rest of the game; the Starter Kit keeps the setup reading', () => {
    const pieces: PieceSpec[] = [{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uX5' }, { id: 'e', def: 'ru.447', side: 'ru', tags: { entryEdge: 'E', entryTurn: 1 } }];
    for (const [modules, after] of [[ASL, []], [SK, ['E']]] as const) {
      const { engine, state } = game(pieces, { modules, phase: 'PFPh' });
      expect(friendlyEdges(engine.env(state), 'ge')).toEqual(['E']);
      const s = act(engine, state, { type: 'test.move', id: 'e', hex: 'uGG5' }).state;
      expect(friendlyEdges(engine.env(s), 'ge')).toEqual(after);
      // Its entering is history: eliminated later, the edge stays taken.
      expect(friendlyEdges(engine.env(s), 'ru')).toEqual(['W']);
    }
  });
});
