import { describe, expect, it } from 'vitest';
import type { Action, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, controlState, piecesModule, turnModule, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Control by armed units (ASLRB A26.11-A26.14, Index "Armed"). Board z, with the two-hex stone building K5 (K5, K6) and,
 * where stated, K5 a Two Story House (an upper level, A26.13). `test.put` sets a unit down in a hex as a move would, and
 * Control follows the units' positions.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };

const putModule: RuleModule = {
  id: 'test.put',
  install(r) {
    r.action<Action & { id: string; hex: string; level?: number }>({
      type: 'test.put',
      decisionKinds: ['phase'],
      resolve(ctx, a) {
        ctx.emit('piece.moved', { id: a.id, loc: { kind: 'hex', hex: a.hex, ...(a.level ? { level: a.level } : {}) } });
      },
    });
  },
};

const K5: Record<string, HexTerrainSpec> = { zK5: { terrain: 'building-stone', buildingId: 'K5' }, zK6: { terrain: 'building-stone', buildingId: 'K5' } };
const HOUSE: Record<string, HexTerrainSpec> = {
  zK5: { terrain: 'building-stone', buildingId: 'K5', building: { upper: 1, stairwell: 'inherent' }, obstacleHeight: 1.5 },
  zK6: { terrain: 'building-stone', buildingId: 'K5', building: { upper: 1, stairwell: 'inherent' }, obstacleHeight: 1.5 },
};

function game(pieces: PieceSpec[], opts: { asl?: boolean; terrain?: Record<string, HexTerrainSpec>; ext?: Record<string, unknown> } = {}) {
  const g = makeEngine({ board: 'z', scenario: GE_RU, modules: opts.asl === false ? SK : ASL, extra: [putModule], startPhase: 'APh', terrain: opts.terrain ?? K5, pieces });
  return opts.ext ? { ...g, state: { ...g.state, ext: { ...g.state.ext, ...opts.ext } } as GameState } : g;
}
type G = ReturnType<typeof game>;
const put = ({ engine }: G, s: GameState, id: string, hex: string, level?: number) => act(engine, s, { type: 'test.put', id, hex, ...(level ? { level } : {}) }).state;
const ctl = ({ engine }: G, s: GameState) => controlState(engine.env(s));
const ge = (id: string, hex: string, def = 'ge.467', tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def, side: 'ge', hex, tags });
const ru = (id: string, hex: string, def = 'ru.447', tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def, side: 'ru', hex, tags });
const pz = (id = 'pz', hex = 'zM5'): PieceSpec[] => [{ id, def: 'ge.pzivf2', side: 'ge', hex, tags: { vca: 0, ca: 0 } }, { id: `${id}c`, def: 'ge.pzivf2.cmg', side: 'ge', heldBy: id }];
const t34 = (id = 't', hex = 'zM5'): PieceSpec[] => [{ id, def: 'ru.T34M41', side: 'ru', hex, tags: { vca: 0, ca: 0 } }];

describe('Armed units gain and deny Control (A26.11, Index "Armed")', () => {
  it('a freed Unarmed squad takes neither hex nor building; the same squad possessing a SW does', () => {
    const g = game([ge('x', 'zM3', 'x.unarmed'), ru('r', 'zO3')]);
    const s = put(g, g.state, 'x', 'zK5');
    expect(ctl(g, s).hexes['zK5']).toBeUndefined();
    expect(ctl(g, s).buildings['K5']).toBeUndefined();
    const g2 = game([ge('x', 'zM3', 'x.unarmed'), { id: 'w', def: 'ge.LMG', side: 'ge', heldBy: 'x' }, ru('r', 'zO3')]);
    const s2 = put(g2, g2.state, 'x', 'zK5');
    expect(ctl(g2, s2).hexes['zK5']).toBe('ge');
    expect(ctl(g2, s2).buildings['K5']).toBe('ge');
  });

  it('an Unarmed enemy squad does not keep a Good Order MMC from taking its hex and building; a broken armed one does', () => {
    const g = game([ge('g', 'zM3'), ru('x', 'zK5', 'x.unarmed')]);
    const s = put(g, g.state, 'g', 'zK5');
    expect(ctl(g, s).hexes['zK5']).toBe('ge');
    expect(ctl(g, s).buildings['K5']).toBe('ge');
    const g2 = game([ge('g', 'zM3'), ru('r', 'zK6', 'ru.447', { broken: true, dm: true })]);
    const s2 = put(g2, g2.state, 'g', 'zK5');
    expect(ctl(g2, s2).hexes['zK5']).toBe('ge');
    expect(ctl(g2, s2).buildings['K5']).not.toBe('ge');
  });

  it('an enemy AFV in the hex keeps Infantry from its hex, and from the building it is in (A26.11); in the Starter Kit as well', () => {
    for (const asl of [true, false]) {
      const g = game([ge('g', 'zM3'), ...t34('t', 'zK6'), ru('r', 'zO3')], { asl });
      let s = put(g, g.state, 'g', 'zK6');
      expect(ctl(g, s).hexes['zK6']).not.toBe('ge');
      s = put(g, s, 'g', 'zK5');
      expect(ctl(g, s).hexes['zK5']).toBe('ge');
      expect(ctl(g, s).buildings['K5']).not.toBe('ge');
    }
  });

  it('a wrecked vehicle denies nothing', () => {
    const g = game([ge('g', 'zM3'), { id: 't', def: 'ru.T34M41', side: 'ru', hex: 'zK6', tags: { wreck: true } }, ru('r', 'zO3')]);
    const s = put(g, g.state, 'g', 'zK6');
    expect(ctl(g, s).hexes['zK6']).toBe('ge');
    expect(ctl(g, s).buildings['K5']).toBe('ge');
  });
});

describe('An AFV Controls the Location it occupies (A26.12)', () => {
  it('blocked by a broken enemy squad in full ASL (armed); the Starter Kit asks only for no Good Order enemy (SK4 Definitions)', () => {
    const g = game([...t34('t', 'zM3'), ge('b', 'zM5', 'ge.467', { broken: true, dm: true }), ge('g', 'zQ3')]);
    const s = put(g, g.state, 't', 'zM5');
    expect(ctl(g, s).hexes['zM5']).not.toBe('ru');
    const k = game([...t34('t', 'zM3'), ge('b', 'zM5', 'ge.467', { broken: true, dm: true }), ge('g', 'zQ3')], { asl: false });
    const s2 = put(k, k.state, 't', 'zM5');
    expect(ctl(k, s2).hexes['zM5']).toBe('ru');
  });

  it('an Unarmed enemy squad does not block it', () => {
    const g = game([...t34('t', 'zM3'), ge('x', 'zM5', 'x.unarmed'), ge('g', 'zQ3')]);
    const s = put(g, g.state, 't', 'zM5');
    expect(ctl(g, s).hexes['zM5']).toBe('ru');
  });

  it('holds the hex only where its Location is the hex\'s only one: not in a Two Story House in full ASL; the Starter Kit has no upper Location', () => {
    const g = game([...pz('pz', 'zM5'), ru('r', 'zO3')], { terrain: HOUSE });
    const s = put(g, g.state, 'pz', 'zK5');
    expect(ctl(g, s).hexes['zK5']).toBeUndefined();
    // A single-Location hex: taken, and back as it was once the AFV leaves.
    const s2 = put(g, s, 'pz', 'zM6');
    expect(ctl(g, s2).hexes['zM6']).toBe('ge');
    expect(ctl(g, put(g, s2, 'pz', 'zM5')).hexes['zM6']).toBeUndefined();
    const k = game([...pz('pz', 'zM5'), ru('r', 'zO3')], { terrain: HOUSE, asl: false });
    expect(ctl(k, put(k, k.state, 'pz', 'zK5')).hexes['zK5']).toBe('ge');
  });
});

describe('Locations above ground and rubble (A26.13, A26.14)', () => {
  it('the A26.11 example: entering the ground level takes the building, hex and Location; upstairs next door the Location only; a broken armed enemy upstairs keeps the building', () => {
    const g = game([ru('r', 'zM3'), ge('g', 'zQ3'), ge('o', 'zO1')], { terrain: HOUSE });
    // German-held building: the Russian enters K5's ground level, then its upper level, then K6's upper level.
    let s = put(g, g.state, 'g', 'zK5');
    s = put(g, s, 'g', 'zQ3');
    expect(ctl(g, s).buildings['K5']).toBe('ge');
    s = put(g, s, 'r', 'zK5');
    expect(ctl(g, s)).toMatchObject({ hexes: { zK5: 'ru' }, buildings: { K5: 'ru' } });
    s = put(g, s, 'r', 'zK5', 1);
    expect(ctl(g, s).locations?.['zK5:1']).toBe('ru');
    s = put(g, s, 'r', 'zK6', 1);
    expect(ctl(g, s).locations?.['zK6:1']).toBe('ru');
    // The ground Location and hex of K6 are not taken from upstairs (A26.13).
    expect(ctl(g, s).hexes['zK6']).not.toBe('ru');
    // Broken upstairs, the Russian is still an armed enemy unit: a German entering K6's ground level takes the hex
    // but not the building, nor the Russian's Location.
    const b = game([ru('r', 'zK6', 'ru.447', { broken: true, dm: true }), ge('g', 'zQ3')], { terrain: HOUSE });
    let t = put(b, b.state, 'r', 'zK6', 1);
    t = put(b, t, 'g', 'zK6');
    expect(ctl(b, t).buildings['K5']).not.toBe('ge');
    expect(ctl(b, t).hexes['zK6']).not.toBe('ge');
  });

  it('a hex rubbled from the ground is out of its building: units there neither take nor keep it (Q&A to A26.14 & B24.1)', () => {
    const rubbled = { 'asl.rubble': { zK6: { from: 0, kind: 'stone' } } };
    const g = game([ge('g', 'zM3'), ru('r', 'zK6')], { ext: rubbled });
    const s = put(g, g.state, 'g', 'zK5');
    expect(ctl(g, s).buildings['K5']).toBe('ge');
    const g2 = game([ge('g', 'zM3'), ru('r', 'zO3')], { ext: rubbled });
    const s2 = put(g2, g2.state, 'g', 'zK6');
    expect(ctl(g2, s2).hexes['zK6']).toBe('ge');
    expect(ctl(g2, s2).buildings['K5']).toBeUndefined();
  });
});

describe('Control kept through what follows the entry', () => {
  // Board u, the single-hex wooden building R3; the German squad steps from Q4 into it under a Snap Shot from R5.
  const snap = (dice: number[]) =>
    makeEngine({
      board: 'u',
      terrain: { uR3: { terrain: 'building-wood' } },
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      dice,
      pieces: [ge('g', 'uQ4'), ru('r1', 'uR5'), ru('r2', 'uR5'), ru('r3', 'uR5')],
    });
  const enterUnderSnap = (dice: number[]) => {
    const { engine, state } = snap(dice);
    let s = act(engine, state, { type: 'move.start', units: ['g'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uR3' }).state;
    expect(controlState(engine.env(s)).hexes['uR3']).toBe('ge');
    s = act(engine, s, { type: 'defFire', decl: { units: ['r1', 'r2', 'r3'], sw: [], target: 'uR3', snap: ['uR3', 'uQ4'] } }).state;
    return { engine, s };
  };

  it('a mover broken by a Snap Shot keeps the Control it gained on entering (A8.15, A26.11; Q&A to A8.15 & A26.11)', () => {
    // 12 FP halved to 6: DR 5 is a 2MC, failed on 12.
    const { engine, s } = enterUnderSnap([2, 3, 6, 6]);
    expect(s.pieces['g']!.tags['broken']).toBe(true);
    expect(controlState(engine.env(s)).hexes['uR3']).toBe('ge');
  });

  it('a mover eliminated by a Snap Shot keeps it too (Q&A to A8.15 & A26.11: a KIA makes no difference)', () => {
    // DR 2 on the 6 column: KIA.
    const { engine, s } = enterUnderSnap([1, 1, 6, 6, 6, 6]);
    expect(s.pieces['g']!.loc.kind).toBe('eliminated');
    expect(controlState(engine.env(s)).hexes['uR3']).toBe('ge');
  });

  it('an Infiltration DR that eliminates every enemy unit, then Withdrawal: the CC Location is the withdrawer\'s (A11.2; Q&A to A11.2 & A26.11)', () => {
    const { engine, state } = makeEngine({ board: 'u', scenario: GE_RU, modules: ASL, startPhase: 'APh', dice: [1, 1, 6, 4, 4, 4, 4], pieces: [ge('g', 'uO6'), ru('r', 'uO5')] });
    expect(controlState(engine.env(state)).hexes['uO5']).toBe('ru');
    let s = act(engine, state, { type: 'advance', units: ['g'], to: 'uO5' }).state;
    s = act(engine, s, { type: 'endPhase' }).state;
    for (let i = 0; i < 10 && ['ccAnnounce', 'ccArrange', 'ccHex'].includes(engine.currentDecision(s)?.kind ?? ''); i++) {
      const legal = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = act(engine, s, legal.find((a) => a.type === 'cc.announced' || a.type === 'cc.arranged' || a.type === 'cc.chooseHex')!).state;
    }
    s = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['g'], targets: ['r'] }] }).state;
    s = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['r'], targets: ['g'] }] }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'ccWithdraw', data: { reason: 'infiltration' } });
    expect(s.pieces['r']!.loc.kind).toBe('eliminated');
    s = act(engine, s, { type: 'cc.withdraw', unit: 'g', to: 'uO6' }).state;
    expect(s.pieces['g']!.loc).toEqual({ kind: 'hex', hex: 'uO6' });
    expect(controlState(engine.env(s)).hexes['uO5']).toBe('ge');
    // And so it stays once the CC is over and its counter is off.
    for (let i = 0; i < 10 && s.phase === 'CCPh'; i++) {
      const legal = engine.legalActions(s, engine.currentDecision(s)!.owner);
      s = act(engine, s, legal.find((a) => a.type === 'endPhase') ?? legal[0]!).state;
    }
    expect(s.phase).not.toBe('CCPh');
    expect(controlState(engine.env(s)).hexes['uO5']).toBe('ge');
  });
});

describe('Across turns: an AFV holding a hex, then leaving it (A26.12, A26.11)', () => {
  // Board z, open ground. The PzKpfw IVF2 sits in M5, a Russian 4-4-7 enters it beside the AFV, the AFV drives off in the
  // next German MPh, and the Russian squad is left holding the hex; every unit then moves and fires as usual.
  const PASS = ['defPass', 'move.end', 'vmove.end', 'rout.volBreakDone', 'endPhase'];
  const passOne = (engine: G['engine'], s: GameState) => {
    const d = engine.currentDecision(s)!;
    const l = engine.legalActions(s, d.owner);
    const a = PASS.map((t) => l.find((x) => x.type === t)).find(Boolean) ?? l.find((x) => x.type === 'cc.declare' && (x['attacks'] as unknown[]).length === 0) ?? l.find((x) => x.type === 'cz.window') ?? l[0]!;
    return act(engine, s, a).state;
  };
  const until = (engine: G['engine'], s0: GameState, phase: string, turn: number, attacker: string) => {
    let s = s0;
    for (let i = 0; i < 300 && !(s.phase === phase && s.turn === turn && s.attacker === attacker && engine.currentDecision(s)?.kind === 'phase'); i++) s = passOne(engine, s);
    expect([s.phase, s.turn, s.attacker]).toEqual([phase, turn, attacker]);
    return s;
  };
  const check = (engine: G['engine'], s: GameState, a: Record<string, unknown>) => engine.validate(s, { side: engine.currentDecision(s)!.owner, decisionId: engine.currentDecision(s)!.id, ...a } as never);
  /** The other side passes its chances until the mover's side is asked again. */
  const settle = (engine: G['engine'], s0: GameState, side: string) => {
    let s = s0;
    for (let i = 0; i < 20 && engine.currentDecision(s) && engine.currentDecision(s)!.owner !== side; i++) s = passOne(engine, s);
    return s;
  };

  it('the Russian squad beside the AFV takes nothing; once the AFV drives off it holds the hex, and all three move and fire in the next turns', () => {
    const { engine, state } = makeEngine({ board: 'z', scenario: GE_RU, modules: ASL, startPhase: 'MPh', pieces: [...pz('pz', 'zM5'), ru('r', 'zM3'), ge('g', 'zQ5')], dice: new Array(600).fill(3) });
    const env = (s: GameState) => controlState(engine.env(s));
    expect(env(state).hexes['zM5']).toBe('ge');
    // Every DR is 6. Russian Turn 1: the 4-4-7 walks up to M4 and advances into the AFV's hex (passing its PAATC, A11.6); neither side attacks in the CCPh. The armed
    // AFV denies the squad the hex, and the squad blocks the AFV: the hex is back to nobody's.
    let s = until(engine, state, 'MPh', 1, 'ru');
    s = act(engine, s, { type: 'move.start', units: ['r'] }).state;
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'zM4' }).state, 'ru');
    s = until(engine, s, 'APh', 1, 'ru');
    s = act(engine, s, { type: 'advance', units: ['r'], to: 'zM5' }).state;
    expect(s.pieces['r']!.loc).toMatchObject({ kind: 'hex', hex: 'zM5' });
    s = until(engine, s, 'RPh', 2, 'ge');
    expect(env(s).hexes['zM5']).toBeUndefined();
    // German Turn 2: the AFV may still move, and drives off to M6; the Russian squad is left alone and takes the hex.
    s = until(engine, s, 'MPh', 2, 'ge');
    expect(env(s).hexes['zM5']).toBeUndefined();
    s = settle(engine, act(engine, s, { type: 'vmove.start', vehicle: 'pz' }).state, 'ge');
    for (let v = 0; v < 6 && check(engine, s, { type: 'move.step', to: 'zM6' }); v++) if (!check(engine, s, { type: 'vmove.turn', vca: v })) s = settle(engine, act(engine, s, { type: 'vmove.turn', vca: v }).state, 'ge');
    s = settle(engine, act(engine, s, { type: 'move.step', to: 'zM6' }).state, 'ge');
    expect(s.pieces['pz']!.loc).toMatchObject({ kind: 'hex', hex: 'zM6' });
    expect(env(s).hexes['zM5']).toBe('ru');
    expect(env(s).hexes['zM6']).toBe('ge');
    // Russian Turn 2: the squad fires and moves as any; the German squad may fire on it in its own next turn.
    s = until(engine, s, 'PFPh', 2, 'ru');
    expect(check(engine, s, { type: 'fire', decl: { units: ['r'], sw: [], target: 'zQ5' } })).toBeNull();
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.phase).toBe('MPh');
    expect(check(engine, s, { type: 'move.start', units: ['r'] })).toBeNull();
    s = until(engine, s, 'PFPh', 3, 'ge');
    expect(check(engine, s, { type: 'fire', decl: { units: ['g'], sw: [], target: 'zM5' } })).toBeNull();
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(check(engine, s, { type: 'vmove.start', vehicle: 'pz' })).toBeNull();
    expect(env(s).hexes['zM5']).toBe('ru');
  });
});
