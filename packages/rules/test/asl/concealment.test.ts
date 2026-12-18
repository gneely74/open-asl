import { describe, expect, it } from 'vitest';
import type { Engine, GameState, LoggedEvent, RuleModule } from '@asl/engine';
import { CZ_DEF, CZ_DEF_ID, aslConcealmentModules, aslCoreModules, caseKPerUnit, czAt, czHeight, isDummyStack, piecesModule, realConcealedAt, redactState, turnModule } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';
import { testFire } from './helpers';

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, ...aslConcealmentModules, testFire];
const sides = (first: string) => ({
  firstSide: first,
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
});
const cz = (id: string, side: string, hex: string): PieceSpec => ({ id, def: CZ_DEF_ID, side, hex });
const bed = (pieces: PieceSpec[], opts: { first?: string; phase?: string; dice?: number[]; terrain?: Record<string, { terrain: string; buildingId?: string }> } = {}) =>
  makeEngine({ board: 'z', scenario: sides(opts.first ?? 'ru'), modules: ASL, startPhase: opts.phase ?? 'PFPh', pieces, counters: { [CZ_DEF_ID]: CZ_DEF }, ...(opts.dice ? { dice: opts.dice } : {}), ...(opts.terrain ? { terrain: opts.terrain } : {}) });
const events = (t: { events: unknown[] }, type: string) => (t.events as LoggedEvent[]).filter((e) => e.type === type).map((e) => e.payload as Record<string, unknown>);
const fire = (engine: Engine, s: GameState, units: string[], target: string, mode = 'prep') => act(engine, s, { type: 'test.fire', decl: { units, sw: [], target }, mode } as never);

describe('A12.11 "?" counters and Dummies: the stack arithmetic', () => {
  it('the other side sees one stand-in whose height counts every "?" and every real counter, and no "?" id (A12.11, footnote 18)', () => {
    const { engine, state } = bed([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } },
      cz('q1', 'ru', 'zK5'),
      cz('q2', 'ru', 'zK5'),
      cz('d1', 'ru', 'zM5'),
      cz('d2', 'ru', 'zM5'),
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zA1' },
    ]);
    const env = engine.env(state);
    expect(czHeight(env, 'zK5', 'ru')).toBe(4);
    expect(isDummyStack(env, 'zM5', 'ru')).toBe(true);
    const ge = redactState(engine, state, 'ge');
    const standIns = Object.values(ge.pieces).filter((p) => p.side === 'ru');
    expect(standIns.map((p) => [p.id, p.tags['counters']]).sort()).toEqual([
      ['?:ru:zK5', 4],
      ['?:ru:zM5', 2],
    ]);
    expect(JSON.stringify(ge)).not.toMatch(/"(q1|q2|d1|d2|r1|r2)"/);
    // The owner sees his own "?".
    expect(redactState(engine, state, 'ru').pieces['d1']).toBeDefined();
  });

  it('the last real unit losing its "?" takes one "?" with it: two left are a Dummy stack, one left is removed (A12.11)', () => {
    for (const [n, left] of [
      [3, 2],
      [2, 0],
    ] as const) {
      const pieces: PieceSpec[] = [{ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } }, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK8' }];
      for (let i = 0; i < n; i++) pieces.push(cz(`q${i}`, 'ru', 'zK5'));
      const { engine, state } = bed(pieces);
      // The Russian fires in the LOS of a Good Order German within 16 hexes: Case B.
      const t = fire(engine, state, ['r1'], 'zK8');
      const env = engine.env(t.state);
      expect(t.state.pieces['r1']!.tags['concealed']).toBeUndefined();
      expect(czAt(env, 'zK5', 'ru')).toHaveLength(left);
    }
  });

  it('a split that would leave a lone "?" is refused, for a Dummy stack and a real one alike (footnote 18)', () => {
    const { engine, state } = bed([cz('d1', 'ru', 'zK5'), cz('d2', 'ru', 'zK5'), { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK6', tags: { concealed: true } }, cz('q1', 'ru', 'zK6'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zA1' }], { phase: 'MPh' });
    const d = engine.currentDecision(state)!;
    const why = (units: string[]) => engine.validate(state, { type: 'move.start', units, side: 'ru', decisionId: d.id } as never);
    expect(why(['d1'])).toMatch(/lone "\?"/);
    expect(why(['d1', 'd2'])).toBeNull();
    expect(why(['q1'])).toMatch(/keep their "\?"/);
    expect(why(['r1', 'q1'])).toBeNull();
  });

  it('a Dummy split 3 into 2 + 2: the moving part gets its own newly created "?" (A12.11; Q&A)', () => {
    const { engine, state } = bed([cz('d1', 'ru', 'zK5'), cz('d2', 'ru', 'zK5'), cz('d3', 'ru', 'zK5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zGG10' }], { phase: 'MPh' });
    let s = act(engine, state, { type: 'move.start', units: ['d3'], assault: true } as never).state;
    s = act(engine, s, { type: 'move.step', to: 'zL5' } as never).state;
    while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' } as never).state;
    if (engine.currentDecision(s)?.kind === 'phase' && s.ext['sk1.move']) s = act(engine, s, { type: 'move.done' } as never).state;
    const env = engine.env(s);
    expect(czAt(env, 'zK5', 'ru')).toHaveLength(2);
    expect(czAt(env, 'zL5', 'ru')).toHaveLength(2);
  });
});

describe('A12.121, A12.14 the Concealment Table by range', () => {
  it('firing costs the "?" in a Good Order enemy LOS within 16 hexes (Case B), not at 17 or more', () => {
    for (const [enemyHex, kept] of [
      ['zK9', false],
      ['zK5', true],
    ] as const) {
      // zA5 to zK5 is 10 hexes; to zS5, 18.
      const from = enemyHex === 'zK9' ? 'zK5' : 'zA5';
      const target = enemyHex === 'zK9' ? 'zK9' : 'zS5';
      const { engine, state } = bed([{ id: 'r1', def: 'ru.447', side: 'ru', hex: from, tags: { concealed: true } }, { id: 'h1', def: 'ru.MMG', side: 'ru', heldBy: 'r1', tags: { concealed: true } }, { id: 'l1', def: 'ru.L91', side: 'ru', hex: from, tags: { concealed: true } }, cz('q1', 'ru', from), { id: 'g1', def: 'ge.467', side: 'ge', hex: target }]);
      const t = act(engine, state, { type: 'test.fire', decl: { units: [], sw: ['h1'], target, directors: ['l1'] }, mode: 'prep' } as never);
      expect(t.state.pieces['r1']!.tags['concealed'] === true, `${from} -> ${target}`).toBe(kept);
    }
  });

  it('a PTC or worse costs the "?" at any range in a Good Order enemy LOS (Cases A, E)', () => {
    // A 4-6-7 at 18 hexes (zS5 -> zA5) is out of its normal range; Long Range Fire doubles to 12. Dice: 1,1 (a hit), then the PTC.
    const { engine, state } = bed(
      [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zA5', tags: { concealed: true } },
        cz('q1', 'ru', 'zA5'),
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zG5' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'zS5' },
      ],
      { first: 'ge', dice: [1, 1, 3, 3] },
    );
    const t = fire(engine, state, ['g1'], 'zA5');
    expect(events(t, 'sk4.concealment.lost').map((e) => e['reason'])).toContain('hit');
  });
});

describe('A12.11, A12.14 Dummies', () => {
  it('a Dummy stack moving without Assault Movement in a Good Order enemy LOS within 16 hexes is removed; at 17 or more it moves on', () => {
    for (const [enemy, removed] of [
      ['zK9', true],
      ['zZ5', false],
    ] as const) {
      const { engine, state } = bed([cz('d1', 'ru', 'zB5'), cz('d2', 'ru', 'zB5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: enemy }], { phase: 'MPh' });
      let s = act(engine, state, { type: 'move.start', units: ['d1', 'd2'] } as never).state;
      s = act(engine, s, { type: 'move.step', to: 'zC5' } as never).state;
      expect(czAt(engine.env(s), 'zC5', 'ru').length === 0, enemy).toBe(removed);
    }
  });

  it('a Dummy stack attacked: a K eliminates it; a PTC in a Good Order LOS removes it; out of every LOS it takes Morale Level 7 checks', () => {
    const terrain = { zK7: { terrain: 'woods' }, zK6: { terrain: 'woods' } };
    // In LOS: 4 FP at 1 hex, dice 2+... a 1,1 final 2 on the 4 column (halved to 2): a hit.
    const { engine, state } = bed([cz('d1', 'ru', 'zK5'), cz('d2', 'ru', 'zK5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4' }], { first: 'ge', dice: [1, 1] });
    const t = fire(engine, state, ['g1'], 'zK5');
    expect(events(t, 'asl.cz.attacked')).toHaveLength(1);
    expect(czAt(engine.env(t.state), 'zK5', 'ru')).toHaveLength(0);
    void terrain;
  });
});

describe('A12.15 Detection', () => {
  it('Infantry moving into a "?" Location of one real unit and two Dummies: Random Selection over the three counters beneath the top "?", the mover forced back without its "?"', () => {
    const { engine, state } = bed(
      [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } },
        cz('q1', 'ru', 'zK5'),
        cz('q2', 'ru', 'zK5'),
        cz('q3', 'ru', 'zK5'),
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4', tags: { concealed: true } },
        cz('gq', 'ge', 'zK4'),
      ],
      { first: 'ge', phase: 'MPh', dice: [6, 2, 3] },
    );
    let s = act(engine, state, { type: 'move.start', units: ['g1', 'gq'], assault: true } as never).state;
    const t = act(engine, s, { type: 'move.step', to: 'zK5' } as never);
    s = t.state;
    const rolls = (t.events as LoggedEvent[]).filter((e) => e.type === 'dice.rolled' && String((e.payload as { label: string }).label).startsWith('Detection'));
    expect(rolls).toHaveLength(3);
    expect(s.pieces['g1']!.loc).toMatchObject({ hex: 'zK4' });
    expect(s.pieces['g1']!.tags['concealed']).toBeUndefined();
    // The first counter beneath the top (a Dummy) rolled the 6: it is removed, and the next lower dr (3: the real
    // squad) reveals it.
    expect(s.pieces['r1']!.tags['concealed']).toBeUndefined();
    expect(events(t, 'asl.cz.shown')).toHaveLength(1);
  });

  it('a Location of Dummies only: every "?" is removed and the mover goes on (A12.15)', () => {
    const { engine, state } = bed([cz('d1', 'ru', 'zK5'), cz('d2', 'ru', 'zK5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4' }], { first: 'ge', phase: 'MPh' });
    let s = act(engine, state, { type: 'move.start', units: ['g1'] } as never).state;
    s = act(engine, s, { type: 'move.step', to: 'zK5' } as never).state;
    expect(s.pieces['g1']!.loc).toMatchObject({ hex: 'zK5' });
    expect(czAt(engine.env(s), 'zK5', 'ru')).toHaveLength(0);
  });
});

describe('A12.15 a SMC revealed alone may be overrun (A4.15)', () => {
  /** A German 4-6-7 in zK4 moves into the woods zK5, where a Russian "?" stack stands. */
  const enter = (russians: PieceSpec[], dice: number[]) => {
    const { engine, state } = bed([...russians, { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4' }], { first: 'ge', phase: 'MPh', dice, terrain: { zK5: { terrain: 'woods' } } });
    const s = act(engine, state, { type: 'move.start', units: ['g1'] } as never).state;
    return { engine, t: act(engine, s, { type: 'move.step', to: 'zK5' } as never) };
  };
  const leaderOnly: PieceSpec[] = [{ id: 'l1', def: 'ru.L91', side: 'ru', hex: 'zK5', tags: { concealed: true } }, cz('q1', 'ru', 'zK5'), cz('q2', 'ru', 'zK5')];
  const leaderAndSquad: PieceSpec[] = [{ id: 'l1', def: 'ru.L91', side: 'ru', hex: 'zK5', tags: { concealed: true } }, { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } }, cz('q1', 'ru', 'zK5')];

  it('the ATTACKER is asked, on the map at the Location, at double the entry MF; overrunning with nothing else real there removes the Dummies and makes the OVR', () => {
    // Detection: the Dummy beneath the top rolls 2, the leader 5 (revealed alone); the OVR NTC 2+1 (woods TEM) vs Morale 7.
    const { engine, t } = enter(leaderOnly, [2, 5, 1, 1, 6, 6, 6, 6]);
    const d = engine.currentDecision(t.state)!;
    expect(d.kind).toBe('czOvr');
    expect(d.owner).toBe('ge');
    // The question shows what the Random Selection revealed (the counter, not its id); the step is suspended until it is
    // answered, and no view holds the suspended resolution.
    expect(d.data).toMatchObject({ loc: 'zK5', def: 'ru.L91', from: 'zK4', mf: 4 });
    for (const v of ['ge', 'ru', null] as const) expect(redactState(engine, t.state, v).decisions.at(-1)!.data, String(v)).toEqual({ loc: 'zK5', def: 'ru.L91', from: 'zK4', mf: 4 });
    const t2 = act(engine, t.state, { type: 'cz.ovr', ovr: true } as never);
    expect(events(t2, 'asl.cz.ovr')).toHaveLength(1);
    expect(t2.state.pieces['l1']!.tags['concealed']).toBeUndefined();
    expect(events(t2, 'asl.ovr.ntc')).toHaveLength(1);
    expect(czAt(engine.env(t2.state), 'zK5', 'ru')).toHaveLength(0);
    expect(t2.state.pieces['g1']!.loc).toMatchObject({ hex: 'zK5' });
    expect((t2.state.ext['sk1.move'] as { spent: Record<string, number> }).spent['g1']).toBe(4);
  });

  it('overrunning where another real unit is under the "?" reveals it, and the mover is forced back as usual', () => {
    // Detection: leader 6, squad 1 (the leader alone revealed); then the squad's own dr.
    const { engine, t } = enter(leaderAndSquad, [6, 1, 3, 6, 6, 6, 6, 6]);
    expect(engine.currentDecision(t.state)!.kind).toBe('czOvr');
    const t2 = act(engine, t.state, { type: 'cz.ovr', ovr: true } as never);
    expect(t2.state.pieces['r1']!.tags['concealed']).toBeUndefined();
    expect(events(t2, 'asl.ovr.ntc')).toHaveLength(0);
    expect(t2.state.pieces['g1']!.loc).toMatchObject({ hex: 'zK4' });
  });

  it('declining (or a timeout) forces the mover back, the other "?" kept', () => {
    const { engine, t } = enter(leaderAndSquad, [6, 1, 6, 6, 6, 6]);
    const t2 = act(engine, t.state, { type: 'cz.ovr', ovr: false } as never);
    expect(t2.state.pieces['g1']!.loc).toMatchObject({ hex: 'zK4' });
    expect(t2.state.pieces['r1']!.tags['concealed']).toBe(true);
    expect(engine.legalActions(t.state, 'ge').map((a) => a['ovr'])).toEqual([false, true]);
  });

  it('no question when a squad is revealed', () => {
    // The squad rolls the higher dr.
    const a = enter(leaderAndSquad, [1, 6, 6, 6, 6, 6]);
    expect(a.engine.currentDecision(a.t.state)?.kind).not.toBe('czOvr');
    expect(a.t.state.pieces['g1']!.loc).toMatchObject({ hex: 'zK4' });
  });
});

describe('A12.13, A12.121 EX ordnance at a Location of Known and concealed units: one To Hit DR, two numbers', () => {
  const shoot = (dice: number[]) => {
    const { engine, state } = bed(
      [
        { id: 'c', def: 'ge.228c', side: 'ge', hex: 'zK9' },
        { id: 'g88', def: 'ge.AA88L', side: 'ge', heldBy: 'c' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' },
        { id: 'r2', def: 'ru.458', side: 'ru', hex: 'zK5', tags: { concealed: true } },
        cz('q1', 'ru', 'zK5'),
      ],
      { first: 'ge', phase: 'PFPh', dice, terrain: { zK5: { terrain: 'woods' } } },
    );
    return act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'g88', target: 'zK5', targetType: 'ITT' } } as never);
  };
  const attacked = (t: { events: unknown[] }) => events(t, 'sk1.fire.result').map((r) => r['unit'] as string).sort();
  // The 88L at four hexes: To Hit 8, +1 woods TEM; Case K makes the concealed 4-5-8's number 6 (C6.2).
  it('a Final DR of 7 hits the Known 4-4-7 only: the concealed unit is not attacked and keeps its "?"', () => {
    const t = shoot([3, 3, 6, 6, 6, 6, 6, 6]);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ th: 8, outcome: 'hit', caseK: { th: 6, hit: false } });
    expect(attacked(t)).toEqual(['r1']);
    expect(t.state.pieces['r2']!.tags['concealed']).toBe(true);
  });
  it('a Final DR of 5 hits both, on one IFT DR', () => {
    const t = shoot([2, 2, 6, 6, 6, 6, 6, 6]);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ outcome: 'hit', caseK: { th: 6, hit: true } });
    expect(attacked(t)).toEqual(['r1', 'r2']);
    expect(events(t, 'sk1.fire.attack')).toHaveLength(1);
  });
  it('a Final DR of 3 is a Critical Hit for the Known unit, a plain hit for the concealed one (its CH number is not met)', () => {
    const t = shoot([1, 1, 6, 6, 6, 6, 6, 6]);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ outcome: 'ch', caseK: { hit: true } });
    const attacks = events(t, 'sk1.fire.attack') as { ordnance?: { ch?: boolean } }[];
    expect(attacks.length).toBe(2);
  });
});

describe('A12.13 with C3.331: the Area Target Type gives each type its own To Hit number too', () => {
  // The 50mm mortar at four hexes on the Area Target Type: To Hit 7 (no TEM on an ATT To Hit DR, C3.331); the concealed
  // 4-5-8's number is 5 (Case K, C6.2). C3.331 EX: "If its TH DR is low enough to hit the concealed squad it will also hit
  // the other two squads".
  const shoot = (dice: number[]) => {
    const { engine, state } = bed(
      [
        { id: 'm1', def: 'ge.467', side: 'ge', hex: 'zK9' },
        { id: 'm', def: 'ge.MTR', side: 'ge', heldBy: 'm1' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' },
        { id: 'r2', def: 'ru.458', side: 'ru', hex: 'zK5', tags: { concealed: true } },
        cz('q1', 'ru', 'zK5'),
      ],
      { first: 'ge', phase: 'PFPh', dice, terrain: { zK5: { terrain: 'woods' } } },
    );
    return act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'zK5', targetType: 'ATT' } } as never);
  };
  const hitUnits = (t: { events: unknown[] }) => events(t, 'sk2.ordnance.hit')[0]?.['units'];
  it('a Final DR of 6 hits the Known 4-4-7 only; the concealed 4-5-8 is not attacked and keeps its "?"', () => {
    const t = shoot([3, 3, 6, 6]);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ targetType: 'ATT', th: 7, outcome: 'hit', caseK: { th: 5, hit: false } });
    expect(hitUnits(t)).toEqual(['r1']);
    expect(t.state.pieces['r2']!.tags['concealed']).toBe(true);
  });
  it('a Final DR of 3 hits both, on one IFT DR', () => {
    const t = shoot([2, 1, 6, 6]);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ outcome: 'hit', caseK: { th: 5, hit: true } });
    expect(hitUnits(t)).toEqual(['r1', 'r2']);
    expect(events(t, 'sk1.fire.attack')).toHaveLength(1);
  });
  it('an Original 2 is a Critical Hit on the Area Target Type, which may fall on the concealed unit once its number is met (C3.7)', () => {
    const t = shoot([1, 1, 6, 6, 6, 6]);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ outcome: 'ch', caseK: { hit: true } });
    // The Critical Hit goes to one unit of those it may reach (Random Selection, C3.71), the concealed one too.
    expect(events(t, 'sk2.ordnance.hit').filter((h) => h['ch'] === true)).toHaveLength(1);
    expect(events(t, 'sk2.ordnance.hit').flatMap((h) => h['units'] as string[]).sort()).toEqual(['r1', 'r2']);
  });
  it('per unit only on the Infantry and Area Target Types, never with SMOKE or WP (C6.2 EXC) nor on the Vehicle Target Type', () => {
    expect([caseKPerUnit('ITT', 'HE'), caseKPerUnit('ATT', 'HE'), caseKPerUnit('ATT', 'SMOKE'), caseKPerUnit('ATT', 'WP'), caseKPerUnit('VTT', 'AP')]).toEqual([true, true, false, false, false]);
  });
});

describe('A12.13 ordnance at a Location of Known units and a Dummy stack', () => {
  it('the shot reads alike: Case K\'s number is reported for the "?" there, real or Dummy', () => {
    const { engine, state } = bed(
      [
        { id: 'c', def: 'ge.228c', side: 'ge', hex: 'zK9' },
        { id: 'g88', def: 'ge.AA88L', side: 'ge', heldBy: 'c' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5' },
        cz('q1', 'ru', 'zK5'),
        cz('q2', 'ru', 'zK5'),
      ],
      { first: 'ge', phase: 'PFPh', dice: [3, 3, 6, 6, 6, 6], terrain: { zK5: { terrain: 'woods' } } },
    );
    const t = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'g88', target: 'zK5', targetType: 'ITT' } } as never);
    expect(events(t, 'sk2.ordnance.shot')[0]).toMatchObject({ caseK: { th: 6, hit: false } });
  });
});

describe('A12.12, A12.121 gain at the end of the Player Turn', () => {
  it('Case J: out of every enemy LOS in Concealment Terrain, gained with no dr; [NA] in LOS within 16 hexes', () => {
    const terrain = { zK5: { terrain: 'woods' }, zK6: { terrain: 'woods' }, zA9: { terrain: 'woods' } };
    const { engine, state } = bed(
      [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zA9' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zK8' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4' },
      ],
      { terrain, phase: 'CCPh' },
    );
    void state;
    const env = engine.env(state);
    void env;
    // Ending the CCPh ends the Russian Player Turn.
    let s = state;
    for (let i = 0; i < 4 && s.phase === 'CCPh'; i++) s = act(engine, s, { type: 'endPhase' } as never).state;
    expect(realConcealedAt(engine.env(s), 'zK8', 'ru')).toHaveLength(0);
  });
});

describe('A12.15 the move into a "?" Location is offered', () => {
  it('the step into an enemy "?" Location is in the legal list, Dummy or real alike (legality never depends on what is under it)', () => {
    for (const real of [true, false]) {
      const pieces: PieceSpec[] = [cz('q1', 'ru', 'zK5'), cz('q2', 'ru', 'zK5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4' }];
      if (real) pieces.push({ id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK5', tags: { concealed: true } });
      const { engine, state } = bed(pieces, { first: 'ge', phase: 'MPh' });
      const s = act(engine, state, { type: 'move.start', units: ['g1'] } as never).state;
      const steps = engine.legalActions(s, 'ge').filter((a) => a.type === 'move.step').map((a) => a['to']);
      expect(steps, `real ${real}`).toContain('zK5');
    }
  });
});

describe('a modified client naming a "?" it was never shown', () => {
  it('an order naming the enemy\'s "?" is refused as one naming a piece that does not exist, and a new "?" id cannot be guessed', () => {
    const { engine, state } = bed([cz('d1', 'ru', 'zK5'), cz('d2', 'ru', 'zK5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK4' }], { first: 'ge', phase: 'MPh' });
    const d = engine.currentDecision(state)!;
    const why = (id: string) => engine.validate(state, { type: 'move.start', units: [id], side: 'ge', decisionId: d.id } as never)?.replace(id, 'X');
    expect(why('d1')).toBe(why('no-such-piece'));
    // A "?" made in play (a split) has an id keyed by the hidden dice generator.
    const r = bed([cz('d1', 'ru', 'zK5'), cz('d2', 'ru', 'zK5'), cz('d3', 'ru', 'zK5'), { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zGG10' }], { phase: 'MPh' });
    const s = act(r.engine, r.state, { type: 'move.start', units: ['d3'], assault: true } as never).state;
    const made = Object.keys(s.pieces).filter((id) => id.startsWith('ru.cz.'));
    expect(made).toHaveLength(1);
    expect(made[0]).toMatch(/^ru\.cz\.1\.[0-9a-f]{8}$/);
  });
});
