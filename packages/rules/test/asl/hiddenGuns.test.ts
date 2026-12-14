import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameState, LoggedEvent, RuleModule } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, UNKNOWN_DEF_ID, nearestSpine, statics, aslConcealmentModules, aslCoreModules, czAt, hiddenUnitsModule, piecesModule, redactState, turnModule, type FortPlacement, type HexTerrainSpec, type SetupAction, fortCounters } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';
import { seatStream, seatView } from './helpers';

/*
 * A12.34 Hidden Guns, in full ASL. An Emplaced Gun and its crew [EXC: a crew possessing a non-inherent SW, Q&A [J1]] may set up
 * hidden in Concealment Terrain even in enemy LOS; out of it only when set up out of the LOS of all enemy ground units, and then
 * placed beneath a "?" as soon as a Good Order enemy ground unit has a LOS to it at any range. Its shot: Case G, except that it
 * retains HIP when no Good Order enemy ground unit has a LOS to it as it fires, and is "considered not to have fired" when its
 * Special Ammunition's Depletion Number is exceeded (C8.9; Q&A [K33] to A12.34 & C8.9: it stays HIP).
 *
 * Board z is Open Ground but for the woods set here. The German 75L AT Gun (Smoke s7) and its crew are in zK5; a broken British
 * squad in zK7 is the target (broken, so no watcher); zK5 to zK9 is 4 hexes, to zCC5 18.
 */
const moveModule: RuleModule = {
  id: 'test.hiddenGuns',
  install(r) {
    // A British unit arriving somewhere (its move, as the hidden Gun sweep sees any piece move).
    r.action<Action & { id: string; hex: string }>({
      type: 'test.arrive',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx, a) => ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex } }),
    });
    // A hidden pillbox of `fortSide` placed outright, the crew moved inside it (and, with its Gun `g`, hidden again).
    r.action<Action & { fortSide: string; counter: FortPlacement; crew: string }>({
      type: 'test.pillbox',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        ctx.emit('piece.moved', { id: a.crew, loc: { kind: 'hex', hex: a.counter.hex, sub: 'pb' } });
        for (const id of [a.crew, 'g']) ctx.emit('piece.tagged', { id, tags: { hip: true } });
        ctx.emit('asl.fort.placed', { side: a.fortSide, counters: [{ ...a.counter, id: `${a.fortSide}.fort1`, side: a.fortSide }] });
      },
    });
  },
};
const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules, hiddenUnitsModule, moveModule];
const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules];
const scenario = {
  ...GE_VS_BR,
  forces: [{ id: 'ge', side: 'ge', units: [], setup: { kind: 'area', description: 'test', hexes: ['zK5'] } }],
  ssr: [{ module: 'hidden-units', params: { side: 'ge', quota: 1 }, text: 'HIP' }],
};
const woods = (...hexes: string[]): Record<string, HexTerrainSpec> => Object.fromEntries(hexes.map((h) => [h, { terrain: 'woods' }]));
const gunAt = (hex: string, opts: { hip?: boolean; concealed?: boolean; def?: string; ca?: number } = {}): PieceSpec[] => {
  const tags = { ...(opts.hip !== false ? { hip: true } : {}), ...(opts.concealed ? { concealed: true } : {}) };
  return [
    { id: 'c1', def: 'ge.228c', side: 'ge', hex, tags },
    { id: 'g', def: opts.def ?? 'ge.AT75Lsa', side: 'ge', heldBy: 'c1', tags: { ca: opts.ca ?? 3, emplaced: true, ...tags } },
    ...(opts.concealed ? [{ id: 'q1', def: CZ_DEF_ID, side: 'ge', hex }] : []),
  ];
};
const target: PieceSpec = { id: 'b1', def: 'br.457', side: 'br', hex: 'zK7', tags: { broken: true } };
const bed = (pieces0: PieceSpec[], opts: { terrain?: Record<string, HexTerrainSpec>; dice?: number[]; modules?: RuleModule[]; phase?: string } = {}) => {
  const make = (pieces: PieceSpec[], dice?: number[]) =>
    makeEngine({ board: 'z', scenario: scenario as never, modules: opts.modules ?? ASL, startPhase: opts.phase ?? 'PFPh', counters: { [CZ_DEF_ID]: CZ_DEF }, terrain: opts.terrain ?? {}, pieces, ...(dice ? { dice } : {}) });
  // The Gun's Covered Arc faces the target in zK7.
  const probe = make(pieces0);
  const map = statics(probe.engine.env(probe.state)).map;
  const ca = nearestSpine(map.hex('zK5')!.cube, 0, map.hex('zK7')!.cube) ?? 0;
  return make(pieces0.map((p) => (p.id === 'g' ? { ...p, tags: { ...p.tags, ca } } : p)), opts.dice);
};
const types = (t: { events: unknown[] }, type: string) => (t.events as LoggedEvent[]).filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);
const isHid = (s: GameState, id: string) => s.pieces[id]!.tags['hip'] === true;
const concealed = (s: GameState, id: string) => s.pieces[id]!.tags['concealed'] === true;
const shoot = (engine: Engine, s: GameState, shot: Record<string, unknown>) => act(engine, s, { type: 'fire.ordnance', shot: { weapon: 'g', target: 'zK7', targetType: 'ITT', ...shot } } as never);
const allowed = (engine: Engine, s: GameState, hex: string) => engine.env(s).query('hip.allowed', { gun: 'g', hex }, false);
const setupWhy = (engine: Engine, s: GameState, placements: Record<string, string>, extra: Partial<SetupAction> = {}) =>
  engine.env(s).query('setup.illegal', { side: 'ge', todo: Object.keys(placements), action: { type: 'setup.place', side: 'ge', decisionId: 'd', placements, guns: { g: { ca: 3, hip: true } }, ...extra } as SetupAction }, null);

describe('A12.34 setup: where an Emplaced Gun and its crew may set up hidden', () => {
  it('in Concealment Terrain always, even in the LOS of a Good Order enemy 4 hexes off', () => {
    const { engine, state } = bed([...gunAt('zK5', { hip: false }), { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9' }], { terrain: woods('zK5') });
    expect(allowed(engine, state, 'zK5')).toBe(true);
    expect(setupWhy(engine, state, { c1: 'zK5' })).toBeNull();
  });

  it('out of Concealment Terrain only out of the LOS of every enemy ground unit, broken ones and "?" stacks included', () => {
    const inLos = bed([...gunAt('zK5', { hip: false }), { ...target, hex: 'zK9' }]);
    expect(allowed(inLos.engine, inLos.state, 'zK5')).toBe(false);
    expect(setupWhy(inLos.engine, inLos.state, { c1: 'zK5' })).toMatch(/out of the LOS of every enemy ground unit \(A12\.34\)/);
    // A woods hex between them blocks the LOS: allowed.
    const blocked = bed([...gunAt('zK5', { hip: false }), { ...target, hex: 'zK9' }], { terrain: woods('zK7') });
    expect(allowed(blocked.engine, blocked.state, 'zK5')).toBe(true);
    // A Dummy stack ("?" with no unit) may as well hold a unit: its owner's opponent cannot tell, so it counts.
    const stack = bed([...gunAt('zK5', { hip: false }), { id: 'bq', def: CZ_DEF_ID, side: 'br', hex: 'zCC5' }, { id: 'bq2', def: CZ_DEF_ID, side: 'br', hex: 'zCC5' }]);
    expect(allowed(stack.engine, stack.state, 'zK5')).toBe(false);
    // The same answer from the Gun owner's own view (where the stack is a stand-in), so the setup screen greys it alike.
    expect(allowed(stack.engine, redactState(stack.engine, stack.state, 'ge'), 'zK5')).toBe(false);
  });

  it('a hidden enemy unit is not counted: the Gun\'s owner cannot know of it', () => {
    const { engine, state } = bed([...gunAt('zK5', { hip: false }), { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9', tags: { hip: true } }]);
    expect(allowed(engine, state, 'zK5')).toBe(true);
    expect(allowed(engine, redactState(engine, state, 'ge'), 'zK5')).toBe(true);
  });

  it('EXC: never with a crew possessing a non-inherent SW (Q&A [J1]), whether it holds one already or the setup hands it one', () => {
    const holding = bed([...gunAt('zK5', { hip: false }), { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'c1' }], { terrain: woods('zK5') });
    expect(allowed(holding.engine, holding.state, 'zK5')).toBe(false);
    expect(setupWhy(holding.engine, holding.state, { c1: 'zK5' })).toMatch(/a crew holding a support weapon may not set up hidden with its Gun \(A12\.34\)/);
    const handed = bed([...gunAt('zK5', { hip: false }), { id: 's1', def: 'ge.467', side: 'ge', hex: 'zK5' }, { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 's1' }], { terrain: woods('zK5') });
    expect(setupWhy(handed.engine, handed.state, { c1: 'zK5', s1: 'zK5' })).toBeNull();
    expect(setupWhy(handed.engine, handed.state, { c1: 'zK5', s1: 'zK5' }, { sw: { lmg: 'c1' } })).toMatch(/A12\.34/);
  });

  it('the Starter Kit is unchanged: SK4 6.4 lets it hide anywhere but a paved road, in LOS or not', () => {
    const { engine, state } = bed([...gunAt('zK5', { hip: false }), { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9' }], { modules: SK });
    expect(allowed(engine, state, 'zK5')).toBe(true);
  });
});

describe('A12.34: out of Concealment Terrain a hidden Gun is placed beneath a "?" as soon as a Good Order enemy ground unit has a LOS to it, at any range', () => {
  const run = (arrive: string, opts: { terrain?: Record<string, HexTerrainSpec>; broken?: boolean } = {}) => {
    // The British squad starts behind the woods of zL4/zL5/zL6 (no LOS) and arrives in `arrive`.
    const { engine, state } = bed([...gunAt('zK5'), { id: 'w1', def: 'br.457', side: 'br', hex: 'zM1', tags: opts.broken ? { broken: true } : {} }], { terrain: { ...woods('zL1', 'zL2', 'zM2'), ...opts.terrain } });
    expect(isHid(state, 'g')).toBe(true);
    return { engine, t: act(engine, state, { type: 'test.arrive', id: 'w1', hex: arrive } as never) };
  };

  it('at 18 hexes: crew and Gun come out beneath a "?" (no reveal at any range in the Starter Kit\'s 16-hex sense)', () => {
    const { engine, t } = run('zCC5');
    expect([isHid(t.state, 'c1'), isHid(t.state, 'g')]).toEqual([false, false]);
    expect([concealed(t.state, 'c1'), concealed(t.state, 'g')]).toEqual([true, true]);
    expect(czAt(engine.env(t.state), 'zK5', 'ge')).toHaveLength(1);
    expect(types(t, 'sk2.hip.revealed').map((p) => p['reason'])).toEqual(['seen']);
    // The British see a "?" there, not the Gun.
    const br = redactState(engine, t.state, 'br');
    expect(br.pieces['g']).toBeUndefined();
    expect(Object.values(br.pieces).some((p) => p.side === 'ge' && p.loc.kind === 'hex' && p.loc.hex === 'zK5')).toBe(true);
  });

  it('in Concealment Terrain it stays hidden even 2 hexes off; a broken unit never takes it out', () => {
    const inWoods = run('zK7', { terrain: woods('zK5') });
    expect(isHid(inWoods.t.state, 'g')).toBe(true);
    const broken = run('zCC5', { broken: true });
    expect(isHid(broken.t.state, 'g')).toBe(true);
  });
});

describe('A12.34 EXC: a hidden Gun\'s shot', () => {
  it('no Good Order enemy ground unit has a LOS to it as it fires: it retains HIP, crew and Gun (A12.2), whatever the colored dr', () => {
    const { engine, state } = bed([...gunAt('zK5'), target], { dice: Array(20).fill(6) });
    const t = shoot(engine, state, { ammo: 'HE' });
    expect(types(t, 'sk2.ordnance.shot')).toHaveLength(1);
    expect([isHid(t.state, 'c1'), isHid(t.state, 'g'), concealed(t.state, 'c1')]).toEqual([true, true, false]);
    expect(types(t, 'sk2.hip.revealed')).toEqual([]);
    expect(types(t, 'sk4.concealment.gained')).toEqual([]);
    expect(t.state.pieces['g']!.tags['hipFired']).toBeUndefined();
    // The British see the shot's dice and effect, never where it came from.
    const br = redactState(engine, t.state, 'br');
    expect(Object.values(br.pieces).some((p) => p.side === 'ge' && p.loc.kind === 'hex' && p.loc.hex === 'zK5')).toBe(false);
    const stream = JSON.stringify(engine.redactTransition('br', (x) => redactState(engine, x, 'br'), state, t.events as LoggedEvent[]));
    expect(stream).not.toMatch(/zK5|"c1"|"g"/);
  });

  it('from a hidden pillbox out of every Good Order LOS: the Gun keeps HIP and the pillbox stays hidden (A12.33: no unit therein lost its concealment)', () => {
    const { engine, state } = bed([...gunAt('zK5'), target], { dice: Array(20).fill(5) });
    const ca = state.pieces['g']!.tags['ca'] as number;
    const s = act(engine, state, { type: 'test.pillbox', fortSide: 'ge', crew: 'c1', counter: { kind: 'pillbox', hex: 'zK5', hidden: true, ca, pillbox: { capacity: 1, ca: 3, nca: 5 } } } as never).state;
    expect(fortCounters(engine.env(s))[0]!.revealed).toBeUndefined();
    const t = shoot(engine, s, { ammo: 'HE' });
    expect(types(t, 'sk2.ordnance.shot')).toHaveLength(1);
    expect(isHid(t.state, 'g')).toBe(true);
    expect(fortCounters(engine.env(t.state))[0]).toMatchObject({ hidden: true });
    expect(fortCounters(engine.env(t.state))[0]!.revealed).toBeUndefined();
  });

  it('in a Good Order enemy LOS within 16 hexes: placed beneath a "?", which a colored dr of 5 or more costs it (Case G)', () => {
    const low = bed([...gunAt('zK5'), target, { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9' }], { terrain: woods('zK5'), dice: [6, 4, ...Array(20).fill(6)] });
    const kept = shoot(low.engine, low.state, { ammo: 'HE' });
    expect([isHid(kept.state, 'g'), concealed(kept.state, 'g')]).toEqual([false, true]);
    const high = bed([...gunAt('zK5'), target, { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9' }], { terrain: woods('zK5'), dice: [4, 5, ...Array(20).fill(6)] });
    const lost = shoot(high.engine, high.state, { ammo: 'HE' });
    expect([isHid(lost.state, 'g'), concealed(lost.state, 'g')]).toEqual([false, false]);
  });

  it('C8.9: its Original TH DR above the Depletion Number, it has not fired and stays hidden; at or below it, it fired (beneath a "?")', () => {
    const pieces = [...gunAt('zK5'), target, { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9' }];
    // 5 + 6 = 11 > Smoke's 7 (and below the B# 12): no Smoke, not fired.
    const none = bed(pieces, { terrain: woods('zK5'), dice: [5, 6, ...Array(20).fill(6)] });
    const t1 = shoot(none.engine, none.state, { targetType: 'ATT', ammo: 'SMOKE' });
    expect(types(t1, 'sk2.ordnance.ammo')[0]).toMatchObject({ result: 'never' });
    expect([isHid(t1.state, 'c1'), isHid(t1.state, 'g')]).toEqual([true, true]);
    expect(types(t1, 'sk2.hip.revealed')).toEqual([]);
    // 3 + 2 = 5: it had the Smoke and fired; the colored 2 keeps the "?" it came out beneath.
    const had = bed(pieces, { terrain: woods('zK5'), dice: [3, 2, ...Array(20).fill(6)] });
    const t2 = shoot(had.engine, had.state, { targetType: 'ATT', ammo: 'SMOKE' });
    expect([isHid(t2.state, 'g'), concealed(t2.state, 'g')]).toEqual([false, true]);
  });

  it('C8.9 for a concealed Gun: a colored 6 that never had the ammunition costs it no "?"', () => {
    const { engine, state } = bed([...gunAt('zK5', { hip: false, concealed: true }), target, { id: 'w1', def: 'br.457', side: 'br', hex: 'zK9' }], { terrain: woods('zK5'), dice: [5, 6, ...Array(20).fill(6)] });
    const t = shoot(engine, state, { targetType: 'ATT', ammo: 'SMOKE' });
    expect(concealed(t.state, 'g')).toBe(true);
    expect(types(t, 'sk4.concealment.lost')).toEqual([]);
  });

  it('IFE: kept hidden out of every Good Order LOS; in such a LOS at 18 hexes it is revealed (A12.34 "always revealed", Case G)', () => {
    const ife = (watcher: PieceSpec[]) => {
      const { engine, state } = bed([...gunAt('zK5', { def: 'br.AA40L' }).map((p) => ({ ...p, side: 'ge' })), target, ...watcher], { dice: Array(20).fill(5) });
      return shoot(engine, state, { targetType: 'IFE' });
    };
    const out = ife([]);
    expect(types(out, 'sk1.fire.attack')).toHaveLength(1);
    expect([isHid(out.state, 'c1'), isHid(out.state, 'g')]).toEqual([true, true]);
    const seen = ife([{ id: 'w1', def: 'br.457', side: 'br', hex: 'zCC5' }]);
    expect([isHid(seen.state, 'g'), concealed(seen.state, 'g'), concealed(seen.state, 'c1')]).toEqual([false, false, false]);
    expect(types(seen, 'sk4.concealment.lost').map((p) => p['reason'])).toEqual(['ife']);
  });

  it('the Starter Kit is unchanged: SK4 6.4 reveals a Gun that fires, seen or not', () => {
    const { engine, state } = bed([...gunAt('zK5'), target], { modules: SK, dice: Array(20).fill(6) });
    const t = shoot(engine, state, { ammo: 'HE' });
    expect(isHid(t.state, 'g')).toBe(false);
    expect(types(t, 'sk2.hip.revealed').map((p) => p['reason'])).toEqual(['fire']);
  });

  it('the Starter Kit too: a Special Ammo DR above the Depletion Number has not fired (SK4 6.2), so the Gun keeps HIP, unseen', () => {
    // 5 + 6 = 11 > Smoke's 7: no Smoke, not fired; the British seat sees nothing of it.
    const { engine, state } = bed([...gunAt('zK5'), target], { modules: SK, dice: [5, 6, ...Array(20).fill(6)] });
    const t = shoot(engine, state, { targetType: 'ATT', ammo: 'SMOKE' });
    expect(types(t, 'sk2.ordnance.ammo')[0]).toMatchObject({ result: 'never' });
    expect([isHid(t.state, 'c1'), isHid(t.state, 'g')]).toEqual([true, true]);
    expect(types(t, 'sk2.hip.revealed')).toEqual([]);
    expect(JSON.stringify(seatStream(engine, state, t.events as LoggedEvent[], 'br'))).not.toMatch(/"(g|c1)"/);
    // Still unfired: the same Gun shoots HE at once, and that shot reveals it.
    const again = shoot(engine, t.state, { ammo: 'HE' });
    expect(isHid(again.state, 'g')).toBe(false);
    expect(types(again, 'sk2.hip.revealed').map((p) => p['reason'])).toEqual(['fire']);
  });

  it('the Starter Kit: a Special Ammo DR at or under the Depletion Number fired, and reveals the Gun', () => {
    const { engine, state } = bed([...gunAt('zK5'), target], { modules: SK, dice: [3, 2, ...Array(20).fill(6)] });
    const t = shoot(engine, state, { targetType: 'ATT', ammo: 'SMOKE' });
    expect(isHid(t.state, 'g')).toBe(false);
    expect(types(t, 'sk2.hip.revealed').map((p) => p['reason'])).toEqual(['fire']);
  });
});

describe('A12.34 across turns: a hidden Gun fires out of every Good Order LOS, keeps HIP, and fires again next turn', () => {
  function until(engine: Engine, s0: GameState, phase: string, attacker: string): GameState {
    let s = s0;
    for (let i = 0; i < 400; i++) {
      if (s.phase === phase && s.attacker === attacker) return s;
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const pick = ['defPass', 'move.end', 'rout.volBreakDone', 'czWindow.answer', 'endPhase'].map((t) => legal.find((a) => a.type === t)).find(Boolean) ?? legal.find((a) => a.type === 'cc.declare' && (a['attacks'] as unknown[]).length === 0) ?? legal[0]!;
      s = engine.submit(s, pick).state;
    }
    throw new Error(`never reached ${phase}`);
  }

  it('through the British Player Turn into the next German one: no record left, still hidden, and its next shot is judged afresh', () => {
    const { engine, state } = bed([...gunAt('zK5'), target], { dice: Array(400).fill(5) });
    let s = shoot(engine, state, { ammo: 'HE' }).state;
    expect(isHid(s, 'g')).toBe(true);
    s = until(engine, s, 'RPh', 'br');
    s = until(engine, s, 'PFPh', 'ge');
    // Only lasting tags: no shot record survives the turn (TAG_LIFECYCLE: hipFired and fire markers are playerTurn).
    expect(s.pieces['g']!.tags['hipFired']).toBeUndefined();
    expect(s.pieces['g']!.tags['fire']).toBeUndefined();
    expect(isHid(s, 'c1')).toBe(true);
    const t = shoot(engine, s, { ammo: 'HE' });
    expect(types(t, 'sk2.ordnance.shot')).toHaveLength(1);
    expect(isHid(t.state, 'g')).toBe(true);
  });
});

describe('Hidden information: the British seat and a spectator see nothing of a hidden Gun until it comes out (A12.3, A12.34)', () => {
  /** The British seat and a spectator, raw streams with every patch's contents. */
  const view = (engine: Engine, s: GameState) => ['br', null].map((v) => seatView(engine, s, v)).join('\n');
  const stream = (engine: Engine, s: GameState, events: LoggedEvent[]) => ['br', null].map((v) => seatStream(engine, s, events, v)).join('\n');
  const twin = (withGun: boolean, terrain: Record<string, HexTerrainSpec>) => {
    const { engine, state } = bed([...(withGun ? gunAt('zK5') : []), { id: 's9', def: 'ge.467', side: 'ge', hex: 'zA1' }, { id: 'w1', def: 'br.457', side: 'br', hex: 'zM1' }], { terrain: { ...woods('zL1', 'zL2', 'zM2'), ...terrain } });
    return { engine, state, t: act(engine, state, { type: 'test.arrive', id: 'w1', hex: 'zCC5' } as never) };
  };

  it('a hidden Gun in woods and no Gun at all: alike before, and alike as a British squad comes into its LOS (it stays hidden)', () => {
    const a = twin(true, woods('zK5'));
    const b = twin(false, woods('zK5'));
    expect(view(a.engine, a.state)).toBe(view(b.engine, b.state));
    expect(stream(a.engine, a.state, a.t.events as LoggedEvent[])).toBe(stream(b.engine, b.state, b.t.events as LoggedEvent[]));
    expect(view(a.engine, a.t.state)).toBe(view(b.engine, b.t.state));
  });

  it('out of Concealment Terrain the same arrival puts a "?" in zK5, and only a "?"', () => {
    const a = twin(true, {});
    const shown = redactState(a.engine, a.t.state, 'br');
    expect(Object.values(shown.pieces).filter((p) => p.side === 'ge' && p.loc.kind === 'hex' && p.loc.hex === 'zK5').map((p) => p.defId)).toEqual([UNKNOWN_DEF_ID]);
  });
});
