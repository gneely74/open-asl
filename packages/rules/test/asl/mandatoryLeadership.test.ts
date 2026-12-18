import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, lentLeadership, piecesModule, shotOdds, turnModule, type CounterDef, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Mandatory leadership (ASLRB A10.72): "A player cannot decline use of a non-zero (whether positive or negative) leadership
 * modifier in the same Location or moving stack when performing a MC/TC ... unless there is another leader present in the
 * Location or moving stack whose leadership modifier he can substitute." The Russians hold the stone building uJ3 (+3); two
 * German 4-6-7 in uK5 fire at it with 8 FP (the fixture IFT's 8 column: DR 5 +3 TEM is a NMC). The Starter Kit lends a
 * leader's DRM only when it helps (SK1 3.2.1).
 */
// The shot odds (`shotOdds`) are the computer opponent's and the fire panel's reading of the same checks.

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];
const GE_RU: Partial<ScenarioDef> = { firstSide: 'ge', sides: [{ side: 'ge', name: 'German', nationality: 'ge', elr: 3 }, { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 }] };
const COUNTERS: Record<string, CounterDef> = {
  'ru.L70': { id: 'ru.L70', nationality: 'ru', kind: 'leader', morale: 7, brokenMorale: 7, leadership: 0, selfRally: true } as CounterDef,
};
const TERRAIN: Record<string, HexTerrainSpec> = { uJ3: { terrain: 'building-stone' }, uK5: { terrain: 'building-stone' } };
const GERMANS: PieceSpec[] = [
  { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
  { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uK5' },
];
const plusOne: PieceSpec = { id: 'l', def: 'ru.L61', side: 'ru', hex: 'uJ3' };
const squad: PieceSpec = { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ3' };

function game(pieces: PieceSpec[], opts: { asl?: boolean; dice?: number[] } = {}) {
  return makeEngine({ board: 'u', terrain: TERRAIN, scenario: GE_RU, modules: opts.asl === false ? SK : ASL, startPhase: 'PFPh', pieces: [...GERMANS, ...pieces], counters: COUNTERS, ...(opts.dice ? { dice: opts.dice } : {}) });
}
type Check = { unit: string; reason: string; final: number; target: number; outcome: string; drm: number; explain?: { id: string; label: string }[] };
const checks = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.check').map((e) => e.payload as Check);
const volley = { type: 'fire', decl: { units: ['g1', 'g2'], sw: [], target: 'uJ3' } };

/** Ends phases (passing every interrupt) until `phase` of `attacker`'s Player Turn. */
function until(engine: Engine, s0: GameState, phase: string, attacker: string) {
  let s = s0;
  for (let i = 0; i < 300 && !(s.phase === phase && s.attacker === attacker); i++) {
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      legal.find((x) => x.type === 'defPass') ??
      legal.find((x) => x.type === 'move.end') ??
      legal.find((x) => x.type === 'endPhase') ??
      legal.find((x) => x.type === 'rally.done' || x.type === 'rout.pass' || x.type === 'advance.done') ??
      legal.find((x) => !x.type.startsWith('fire') && !x.type.startsWith('defFire') && !x.type.startsWith('move') && x.type !== 'advance' && !x.type.startsWith('advance.') && !x.type.startsWith('rally.')) ??
      legal[0]!;
    s = act(engine, s, pick).state;
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('A10.72 mandatory leadership in a MC', () => {
  // IFT DR 1+4 = 5 +3 = 8 on the 8 column: NMC. The 6+1 checks first (2+3 = 5 ≤ 6: passed), then the 4-4-7 (3+4 = 7).
  const dice = [1, 4, 2, 3, 3, 4];

  it('full ASL: the 6+1 who passed lends his +1 to the 4-4-7, whose 7 becomes 8 and breaks it', () => {
    const { engine, state } = game([plusOne, squad], { dice });
    const t = act(engine, state, volley);
    const [lc, sc] = [checks(t.events).find((c) => c.unit === 'l')!, checks(t.events).find((c) => c.unit === 'r')!];
    expect(lc).toMatchObject({ final: 5, outcome: 'passed' });
    expect(sc).toMatchObject({ final: 8, target: 7, outcome: 'broken' });
    expect(sc.explain?.map((x) => x.label)).toContain('+1 leader');
  });

  it('the Starter Kit lends only a DRM that helps: the same DR 7 is a pin, no +1 (SK1 3.2.1)', () => {
    const { engine, state } = game([plusOne, squad], { dice, asl: false });
    const t = act(engine, state, volley);
    expect(checks(t.events).find((c) => c.unit === 'r')).toMatchObject({ final: 7, target: 7, outcome: 'pinned' });
  });

  it('another leader present substitutes his modifier: beside a 7-0 the 4-4-7 checks with 0, not +1', () => {
    // The 7-0 checks first (higher Morale, A10.2): 2+3 passed; the 6+1 next with the 7-0's 0: 2+3; the 4-4-7: 3+4 = 7.
    const { engine, state } = game([plusOne, squad, { id: 'z', def: 'ru.L70', side: 'ru', hex: 'uJ3' }], { dice: [1, 4, 2, 3, 2, 3, 3, 4] });
    const t = act(engine, state, volley);
    expect(checks(t.events).find((c) => c.unit === 'r')).toMatchObject({ final: 7, target: 7, outcome: 'pinned' });
  });

  it('a leader who failed his own check lends nothing: the 4-4-7 checks with no DRM', () => {
    // The 6+1: 4+4 = 8 > 6, broken (and his LLTC follows). The 4-4-7: 3+4 = 7.
    const { engine, state } = game([plusOne, squad], { dice: [1, 4, 4, 4, 3, 4, 1, 1] });
    const t = act(engine, state, volley);
    expect(checks(t.events).find((c) => c.unit === 'r' && c.reason !== 'LLTC')).toMatchObject({ final: 7, outcome: 'pinned' });
  });

  it('the shot odds read the +1 as the check does (a squad with a 6+1 breaks more often in full ASL than in the Starter Kit)', () => {
    const odds = (asl: boolean) => {
      const { engine, state } = game([plusOne, squad], { asl });
      const env = engine.env(state);
      return shotOdds(env, { mode: 'prep', side: 'ge', target: 'uJ3', parts: [{ piece: 'g1', firer: 'g1', kind: 'inherent', hex: 'uK5', range: 6, dist: 2 }, { piece: 'g2', firer: 'g2', kind: 'inherent', hex: 'uK5', range: 6, dist: 2 }], targets: ['l', 'r'], hindrance: 0 });
    };
    const broke = (o: ReturnType<typeof odds>) => o.units['r']!.broken;
    expect(broke(odds(true))).toBeGreaterThan(broke(odds(false)));
  });

  it('across the Player Turns: nothing is spent; the 6+1 rallies the 4-4-7 with his +1, and lends it again in the next German Prep Fire', () => {
    const { engine, state } = game([plusOne, squad], { dice });
    let s = act(engine, state, volley).state;
    expect(s.pieces['r']!.tags['broken']).toBe(true);
    s = until(engine, s, 'RPh', 'ru');
    // 2+1 (an Original 2 would bring a Heat of Battle DR, A15.1): 3 +4 DM -1 building +1 leadership = 7 ≤ 7.
    engine.forceDice(2, 1);
    const t = act(engine, s, { type: 'rally.rally', leader: 'l', unit: 'r' });
    const rally = checks(t.events).find((c) => c.unit === 'r')!;
    expect(rally.outcome).toBe('rallied');
    // +4 DM, -1 building, +1 his leadership: a leader's own Rally attempt always applied it (A10.72 "or Rally attempt").
    expect(rally.explain?.map((x) => x.id)).toContain('sk1.rally.leader');
    expect(rally.drm).toBe(4);
    s = until(engine, t.state, 'PFPh', 'ge');
    expect(s.turn).toBe(2);
    expect(s.pieces['r']!.tags['broken']).toBeUndefined();
    engine.forceDice(...dice);
    const again = act(engine, s, volley);
    expect(checks(again.events).find((c) => c.unit === 'r')).toMatchObject({ final: 8, target: 7, outcome: 'broken' });
  });
});

describe('lentLeadership: the DRM a MC/TC takes from the leaders who may lend to it', () => {
  it('full ASL takes the best, a +1 too; the Starter Kit only a DRM that helps; none lends nothing', () => {
    const asl = game([]);
    const sk = game([], { asl: false });
    const [a, k] = [asl.engine.env(asl.state), sk.engine.env(sk.state)];
    expect([lentLeadership(a, [1]), lentLeadership(a, [1, 0]), lentLeadership(a, [1, -1]), lentLeadership(a, [])]).toEqual([1, 0, -1, 0]);
    expect([lentLeadership(k, [1]), lentLeadership(k, [1, 0]), lentLeadership(k, [1, -1]), lentLeadership(k, [])]).toEqual([0, 0, -1, 0]);
  });
});
