import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import {
  EWD_AFV_FIRST,
  aslCoreModules,
  ewdAfvsWaiting,
  hardenTo,
  isSsUnit,
  piecesModule,
  ssAssaultFire,
  surrenderExempt,
  turnModule,
  type CounterDef,
  type ScenarioDef,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { COUNTERS as FIXTURE, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * German and Russian Nationality Distinctions (ASLRB A25.01, A25.11, A25.2, A25.211, A25.212): the SS test, SS Assault Fire
 * from 1944, no Disruption for SS opposed by Russians, elite formations' Depletion Numbers, the Assault Engineer's SMOKE
 * exponent, the Russian SMG squads' Battle Hardening and Early War Doctrine. Board u is Open Ground.
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const sides = (ge: string, enemy: string, elr = 1): Partial<ScenarioDef> => ({
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Enemy', nationality: enemy, elr },
    { side: 'ge', name: 'German', nationality: ge, elr },
  ],
});
const mmc = (id: string, fp: number, range: number, morale: number, extra: Record<string, unknown> = {}) =>
  ({ id, nationality: id.slice(0, 2), kind: /h[.]|h$/.test(id.split('.')[1]!) ? 'hs' : 'squad', quality: 'E', fp, range, morale, brokenMorale: morale + 1, selfRally: false, assaultFire: false, elrExempt: true, ...extra }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  'ge.658.s': mmc('ge.658.s', 6, 5, 8, { sprayingFire: true, smoke: 2, reducesTo: 'ge.348h.s' }),
  'ge.348h.s': mmc('ge.348h.s', 3, 4, 8),
  'ge.468.s': mmc('ge.468.s', 4, 6, 8, { reducesTo: 'ge.248h.s' }),
  'ge.447.s': mmc('ge.447.s', 4, 4, 7, { reducesTo: 'ge.237h.s' }),
  'ge.237h.s': mmc('ge.237h.s', 2, 3, 7),
  'ge.548.s': mmc('ge.548.s', 5, 4, 8, { assaultFire: true }),
  'ge.838.sae': mmc('ge.838.sae', 8, 3, 8, { assaultFire: true, smoke: 5 }),
  'ge.436.s': mmc('ge.436.s', 4, 3, 6, { quality: 'C' }),
  'ge.838.ae': mmc('ge.838.ae', 8, 3, 8, { assaultFire: true, smoke: 5 }),
  'ge.838': mmc('ge.838', 8, 3, 8, { assaultFire: true, smoke: 3 }),
  'ru.426': { ...FIXTURE['ru.426']!, battleHardening: 'ru.527' } as CounterDef,
  'ru.226h': { ...FIXTURE['ru.226']!, id: 'ru.226h', battleHardening: 'ru.227h' } as CounterDef,
  'ru.227h': { ...FIXTURE['ru.226']!, id: 'ru.227h', quality: '1', morale: 7 } as CounterDef,
  'ru.237h': { ...FIXTURE['ru.237']!, id: 'ru.237h' } as CounterDef,
  'ru.628': { ...FIXTURE['ru.527']!, id: 'ru.628', quality: 'E', fp: 6, morale: 8 } as CounterDef,
};

function game(pieces: PieceSpec[], opts: { dice?: number[]; startPhase?: string; scenario?: Partial<ScenarioDef>; extra?: RuleModule[] } = {}) {
  return makeEngine({ board: 'u', scenario: opts.scenario ?? sides('ge', 'ru'), modules: ASL, startPhase: opts.startPhase ?? 'PFPh', pieces, counters: COUNTERS, ...(opts.dice ? { dice: opts.dice } : {}), ...(opts.extra ? { extra: opts.extra } : {}) });
}
const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);
const check = (engine: Engine, s: GameState, a: Record<string, unknown>) => {
  const d = engine.currentDecision(s)!;
  return engine.validate(s, { side: d.owner, decisionId: d.id, ...a } as Action);
};

describe('A25.11: the SS test', () => {
  it('every SS counter is SS, the SS Assault Engineers included; a SS Conscript (A25.111) and a plain counter are not', () => {
    const { engine, state } = game([
      { id: 's', def: 'ge.658.s', side: 'ge', hex: 'uB2' },
      { id: 'ae', def: 'ge.838.sae', side: 'ge', hex: 'uB3' },
      { id: 'c', def: 'ge.436.s', side: 'ge', hex: 'uB4' },
      { id: 'p', def: 'ge.838', side: 'ge', hex: 'uB5' },
    ]);
    const env = engine.env(state);
    expect(['s', 'ae', 'c', 'p'].map((id) => isSsUnit(env, state.pieces[id]!))).toEqual([true, true, false, false]);
  });

  it('a SS Assault Engineer never surrenders to Russians by the RtPh method (A20.21); a SS Conscript may', () => {
    const { engine, state } = game([
      { id: 'ae', def: 'ge.838.sae', side: 'ge', hex: 'uB3' },
      { id: 'c', def: 'ge.436.s', side: 'ge', hex: 'uB4' },
    ]);
    const env = engine.env(state);
    expect(surrenderExempt(env, state.pieces['ae']!, 'ru')).toMatch(/SS facing Russians/);
    expect(surrenderExempt(env, state.pieces['c']!, 'ru')).toBeNull();
  });
});

describe('A25.11: SS Assault Fire in 1944-45', () => {
  const af = (date: string | undefined, def: string) => {
    const { engine, state } = game([{ id: 's', def, side: 'ge', hex: 'uB2' }], { scenario: { ...sides('ge', 'ru'), ...(date ? { date } : {}) } });
    const env = engine.env(state);
    return [env.query('unit.assaultFire', { unit: 's' }, false), ssAssaultFire(env, state.pieces['s']!)];
  };

  it('a 6-5-8 has it from a 1944 dateline, not in 1943 nor in an undated scenario', () => {
    expect(af('12 June 1944', 'ge.658.s')).toEqual([true, true]);
    expect(af('3 January 1945', 'ge.658.s')).toEqual([true, true]);
    expect(af('July 1943', 'ge.658.s')).toEqual([false, false]);
    expect(af(undefined, 'ge.658.s')).toEqual([false, false]);
  });

  it('the 4-6-8 and 4-4-7 with printed SS insignia too (Q&A to A25.11); the SS 5-4-8 prints its own in any year', () => {
    expect(af('1944', 'ge.468.s')).toEqual([true, true]);
    expect(af('1944', 'ge.447.s')).toEqual([true, true]);
    expect(af('1942', 'ge.548.s')[0]).toBe(true);
  });

  it('the +1 Assault Fire applies to the SS 6-5-8\'s Advancing Fire in 1944', () => {
    const { engine, state } = game([{ id: 's', def: 'ge.658.s', side: 'ge', hex: 'uJ6' }], { scenario: { ...sides('ge', 'ru'), firstSide: 'ge', date: '1944' }, startPhase: 'AFPh' });
    const env = engine.env(state);
    const trace = env.explain('unit.assaultFire', { unit: 's' }, false).trace.filter((t) => t.before !== t.after);
    expect(trace.map((t) => t.id)).toContain('asl.nationality.ssAssaultFire');
  });
});

describe('A25.11, A19.12: SS opposed by Russians are never Disrupted', () => {
  // A Russian 4-4-7 in uJ6 fires 4 FP at uJ4 (two hexes): attack DR 3 is a 2MC (fixture IFT).
  const fire = (enemy: string, def: string, dice: number[]) => {
    const { engine, state } = game([{ id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ6' }, { id: 's', def, side: 'ge', hex: 'uJ4' }], { dice, scenario: sides('ge', enemy) });
    return act(engine, state, { type: 'fire', decl: { units: ['r'], sw: [], target: 'uJ4' } });
  };

  it('a SS 2-3-7 HS failing a 2MC by 6 (underscored: ELR 5) is only broken, with the log\'s reason', () => {
    const t = fire('ru', 'ge.237h.s', [1, 2, 6, 5]);
    expect(t.state.pieces['s']!.tags).toMatchObject({ broken: true });
    expect(t.state.pieces['s']!.tags['disrupted']).toBeUndefined();
    expect(ev(t.events, 'asl.disrupted')).toEqual([]);
    expect(ev(t.events, 'asl.notDisrupted')).toEqual([{ unit: 's', failedBy: 6, elr: 5, why: 'SS opposed by Russians: only broken, never Disrupted (ASLRB A25.11, A19.12)' }]);
  });

  it('opposed by another nationality, the same failure Disrupts it', () => {
    const t = fire('am', 'ge.237h.s', [1, 2, 6, 5]);
    expect(t.state.pieces['s']!.tags).toMatchObject({ broken: true, disrupted: true });
    expect(ev(t.events, 'asl.notDisrupted')).toEqual([]);
  });

  it('a SS 4-4-7 still splits into its two broken HS (A1.23: no Disruption involved)', () => {
    const t = fire('ru', 'ge.447.s', [1, 2, 6, 5]);
    expect(t.state.pieces['s']).toMatchObject({ defId: 'ge.237h.s', tags: { broken: true } });
    expect(Object.values(t.state.pieces).filter((p) => p.defId === 'ge.237h.s')).toHaveLength(2);
  });
});

describe('A25.11, A25.2: an elite formation\'s Depletion Numbers are one higher (C8.2)', () => {
  it('the SSR\'s counters of its side only', () => {
    const scenario = { ...sides('ge', 'ru'), date: '1943', ssr: [{ module: 'elite-formation', params: { side: 'ge', defs: ['ge.AT75Lsa'], formation: '1st SS Panzer Division' } }] };
    const { engine, state } = game([{ id: 'a', def: 'ge.AT75Lsa', side: 'ge', hex: 'uB2' }, { id: 'b', def: 'ge.AT75Lsa', side: 'ru', hex: 'uB4' }], { scenario });
    const env = engine.env(state);
    const d = env.explain('ammo.depletion', { gun: 'a', kind: 'APCR' }, 4);
    expect(d.value).toBe(5);
    expect(d.trace.map((t) => t.label).filter(Boolean)).toContain('+1 1st SS Panzer Division (A25.11, A25.2)');
    expect(env.query('ammo.depletion', { gun: 'b', kind: 'APCR' }, 4)).toBe(4);
  });
});

describe('A25.01: an Assault Engineer\'s SMOKE exponent may not be increased further', () => {
  // A rule raising every SMOKE exponent by 2 (as a `smoke-exponent` SSR does), and one lowering it by 1.
  const raise = (add: number): RuleModule => ({ id: `test.smoke${add}`, install: (r) => r.contribute({ id: `test.smoke${add}.apply`, query: 'unit.smoke', layer: 10, apply: (v) => v + add }) });

  it('the AE keeps its printed 5; the plain 8-3-8 is raised to 5; a lowering stands for both', () => {
    const pieces: PieceSpec[] = [{ id: 'ae', def: 'ge.838.ae', side: 'ge', hex: 'uB2' }, { id: 'p', def: 'ge.838', side: 'ge', hex: 'uB3' }];
    const up = game(pieces, { extra: [raise(2)] });
    expect(['ae', 'p'].map((u) => up.engine.env(up.state).query('unit.smoke', { unit: u }, 0))).toEqual([5, 5]);
    const down = game(pieces, { extra: [raise(-1)] });
    expect(['ae', 'p'].map((u) => down.engine.env(down.state).query('unit.smoke', { unit: u }, 0))).toEqual([4, 2]);
  });
});

describe('A25.211: Russian SMG squads before 1941', () => {
  const harden = (date: string | undefined, ob: string[] = []) => {
    const scenario = { ...sides('ge', 'ru'), ...(date ? { date } : {}), forces: [{ side: 'ru', units: ['ru.426', ...ob].map((def) => ({ def, count: 1 })), setup: { kind: 'area', description: 'test', hexes: ['uB2'] } }] } as unknown as Partial<ScenarioDef>;
    const { engine, state } = game([{ id: 'c', def: 'ru.426', side: 'ru', hex: 'uB2' }, { id: 'h', def: 'ru.226h', side: 'ru', hex: 'uB3' }], { scenario });
    const env = engine.env(state);
    return [hardenTo(env, state.pieces['c']!), hardenTo(env, state.pieces['h']!)];
  };

  it('a 4-2-6 Battle Hardens to a 4-4-7 and a 2-2-6 to a 2-3-7 in 1940', () => {
    expect(harden('30 November 1939')).toEqual(['ru.447', 'ru.237h']);
    expect(harden('1940')).toEqual(['ru.447', 'ru.237h']);
  });

  it('but to a 5-2-7 / 2-2-7 with a 6-2-8 or 5-2-7 in the Russian OB, from 1941, or undated (A25.2)', () => {
    expect(harden('1940', ['ru.527'])).toEqual(['ru.527', 'ru.227h']);
    expect(harden('1940', ['ru.628'])).toEqual(['ru.527', 'ru.227h']);
    expect(harden('22 June 1941')).toEqual(['ru.527', 'ru.227h']);
    expect(harden(undefined)).toEqual(['ru.527', 'ru.227h']);
  });
});

describe('A25.212: Early War Doctrine (by SSR)', () => {
  const EWD = { ...sides('ge', 'ru'), ssr: [{ module: 'early-war-doctrine', params: { side: 'ru' } }] };

  it('CC vs a Russian 4-2-6 or 2-2-6 takes -1, not on top of a capture attempt\'s -1; never vs a 4-4-7; not without the SSR', () => {
    const pieces: PieceSpec[] = [
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ4' },
      { id: 'c', def: 'ru.426', side: 'ru', hex: 'uJ4' },
      { id: 'h', def: 'ru.226h', side: 'ru', hex: 'uJ4' },
      { id: 'q', def: 'ru.447', side: 'ru', hex: 'uJ4' },
    ];
    const labels = (scenario: Partial<ScenarioDef>, target: string, capture?: true) => {
      const { engine, state } = game(pieces, { scenario, startPhase: 'CCPh' });
      return engine
        .env(state)
        .explain('cc.targetDrm', { hex: 'uJ4', attackers: ['g'], targets: [target], side: 'ge', target, ...(capture ? { capture } : {}) }, 0)
        .trace.filter((t) => !t.suppressedBy && t.before !== t.after)
        .map((t) => t.label);
    };
    expect(labels(EWD, 'c')).toEqual(['-1 Early War Doctrine (A25.212)']);
    expect(labels(EWD, 'h')).toEqual(['-1 Early War Doctrine (A25.212)']);
    expect(labels(EWD, 'q')).toEqual([]);
    expect(labels(EWD, 'c', true)).toEqual(['-1 capture vs Inexperienced']);
    expect(labels(sides('ge', 'ru'), 'c')).toEqual([]);
  });

  const mph = (extra: PieceSpec[] = [], scenario: Partial<ScenarioDef> = EWD) =>
    game([{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uB5', tags: { vca: 0, ca: 0 } }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uB2' }, ...extra], { scenario, startPhase: 'MPh' });
  const moveInfantry = (engine: Engine, s: GameState, unit = 'r', to = 'uB1') => {
    s = act(engine, s, { type: 'move.start', units: [unit] }).state;
    s = act(engine, s, { type: 'move.step', to }).state;
    while (engine.currentDecision(s)?.kind !== 'phase' || engine.currentDecision(s)?.owner !== 'ru' || engine.legalActions(s, 'ru').some((a) => a.type === 'move.end')) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      s = act(engine, s, legal.find((a) => a.type === 'move.end') ?? legal.find((a) => a.type === 'defPass') ?? legal[0]!).state;
    }
    return s;
  };

  it('before any Infantry moves the AFV may start, and the Infantry\'s Move carries the warning; after, the AFV is refused with the reason', () => {
    const { engine, state } = mph();
    expect(check(engine, state, { type: 'vmove.start', vehicle: 't34' })).toBeNull();
    expect(ewdAfvsWaiting(engine.env(state), 'ru').map((p) => p.id)).toEqual(['t34']);
    const s = moveInfantry(engine, state);
    expect(s.pieces['r']!.tags['moved']).toBe(true);
    expect(check(engine, s, { type: 'vmove.start', vehicle: 't34' })).toBe(EWD_AFV_FIRST);
    expect(engine.legalActions(s, 'ru').some((a) => a.type === 'vmove.start')).toBe(false);
    expect(ewdAfvsWaiting(engine.env(s), 'ru')).toEqual([]);
    // Staying put is not moving: the AFV may still Delay or fire without starting.
    expect(check(engine, s, { type: 'vmove.begin', vehicle: 't34' })).toBeNull();
  });

  it('a berserk unit\'s move does not count; without the SSR nothing is refused', () => {
    const berserk = mph([{ id: 'b', def: 'ru.447', side: 'ru', hex: 'uB8', tags: { moved: true, berserk: true } }]);
    expect(check(berserk.engine, berserk.state, { type: 'vmove.start', vehicle: 't34' })).toBeNull();
    const plain = mph([], sides('ge', 'ru'));
    const s = moveInfantry(plain.engine, plain.state);
    expect(check(plain.engine, s, { type: 'vmove.start', vehicle: 't34' })).toBeNull();
    expect(ewdAfvsWaiting(plain.engine.env(plain.state), 'ru')).toEqual([]);
  });
});

/** Ends phases (passing every interrupt) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string) {
  let s = s0;
  for (let i = 0; i < 300 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'vmove.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.volBreakDone' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('move') && !x.type.startsWith('vmove') && !x.type.startsWith('advance.') && !x.type.startsWith('rout') && !x.type.startsWith('rally') && x.type !== 'defFire') ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('across the turn', () => {
  it('A25.212: the refused AFV may move first again in the next friendly MPh, and the Infantry moves after it', () => {
    const scenario = { ...sides('ge', 'ru'), turns: 3, ssr: [{ module: 'early-war-doctrine', params: { side: 'ru' } }] };
    const { engine, state } = game([{ id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uB5', tags: { vca: 0, ca: 0 } }, { id: 'r', def: 'ru.447', side: 'ru', hex: 'uB2' }, { id: 'g', def: 'ge.467', side: 'ge', hex: 'uY9' }], { scenario, startPhase: 'MPh' });
    let s = act(engine, state, { type: 'move.start', units: ['r'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'uB1' }).state;
    s = until(engine, s, 'PFPh', 'ru');
    s = until(engine, s, 'MPh', 'ru');
    expect(s.turn).toBe(2);
    expect(s.pieces['r']!.tags['moved']).toBeUndefined();
    expect(check(engine, s, { type: 'vmove.start', vehicle: 't34' })).toBeNull();
    expect(ewdAfvsWaiting(engine.env(s), 'ru').map((p) => p.id)).toEqual(['t34']);
    s = act(engine, s, { type: 'vmove.start', vehicle: 't34' }).state;
    s = act(engine, s, { type: 'vmove.stop' }).state;
    s = act(engine, s, { type: 'vmove.end' }).state;
    expect(s.pieces['t34']!.tags['moved']).toBe(true);
    while (engine.currentDecision(s)?.owner !== 'ru' || engine.currentDecision(s)?.kind !== 'phase') s = act(engine, s, engine.legalActions(s, engine.currentDecision(s)!.owner).find((a) => a.type === 'defPass') ?? engine.legalActions(s, engine.currentDecision(s)!.owner)[0]!).state;
    expect(check(engine, s, { type: 'move.start', units: ['r'] })).toBeNull();
  });

  it('A25.11: the SS HS only broken facing Russians is never Disrupted afterwards: no surrender in the RtPh beside the enemy, no Disrupted refusals', () => {
    const run = (enemy: string) => {
      const { engine, state } = game(
        [
          { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ6' },
          { id: 'a', def: 'ru.447', side: 'ru', hex: 'uJ5' },
          { id: 's', def: 'ge.237h.s', side: 'ge', hex: 'uJ4' },
        ],
        { dice: [1, 2, 6, 5], scenario: { ...sides('ge', enemy), turns: 3 } },
      );
      const s = act(engine, state, { type: 'fire', decl: { units: ['r'], sw: [], target: 'uJ4' } }).state;
      // The RtPh: a Disrupted unit ADJACENT to a Good Order armed enemy surrenders at its start (A19.12).
      return { engine, s: until(engine, s, 'APh', 'ru') };
    };
    const { engine, s } = run('ru');
    expect(s.pieces['s']).toMatchObject({ side: 'ge', defId: 'ge.237h.s' });
    expect(s.pieces['s']!.tags['disrupted']).toBeUndefined();
    expect(String(engine.env(s).query('rally.selfIllegal', { unit: 's' }, null))).not.toMatch(/Disrupted/);
    // The same unit Disrupted (opposed by Americans) surrenders.
    expect(run('am').s.pieces['s']?.defId).not.toBe('ge.237h.s');
  });
});
