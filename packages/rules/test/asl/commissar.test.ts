import { describe, expect, it } from 'vitest';
import type { Action, Ctx, GameEvent, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  commissarModule,
  piecesModule,
  turnModule,
  type CounterDef,
  type HexTerrainSpec,
  type ScenarioDef,
} from '../../src';
import { goBerserk } from '../../src/asl/berserk';
import { sk1CoreModules } from '../../src/sk1';
import { P as MP, eliminate, type FlushFn, type UnitFn } from '../../src/sk1/morale';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

const RU_VS_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
  ssr: [
    {
      module: 'commissar',
      params: { side: 'ru', leaders: { 'ru.L61': { morale: 9, leadership: 0 } }, rule: 'A25.22' },
      text: 'Commissar (9-0)',
    },
  ],
};

const COUNTERS: Record<string, CounterDef> = {
  'ru.L102': {
    id: 'ru.L102',
    nationality: 'ru',
    kind: 'leader',
    morale: 10,
    brokenMorale: 10,
    leadership: -2,
    selfRally: true,
  } as CounterDef,
};

const TERRAIN: Record<string, HexTerrainSpec> = {
  uJ3: { terrain: 'building-stone' },
  uK5: { terrain: 'building-stone' },
};

const testOps: RuleModule = {
  id: 'test.commissarOps',
  install(r) {
    r.action<Action & { unit: string }>({
      type: 'test.kill',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        eliminate(ctx, a.unit, 'test');
        ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      },
    });
    r.action<Action & { unit: string }>({
      type: 'test.break',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        ctx.proc<UnitFn>(MP.breakUnit)(ctx, a.unit, 'test');
        ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      },
    });
    r.action<Action & { unit: string }>({
      type: 'test.berserk',
      decisionKinds: ['phase'],
      resolve(ctx: Ctx, a) {
        goBerserk(ctx, a.unit, 'test');
      },
    });
  },
};

function setup(
  pieces: PieceSpec[],
  opts: { dice?: number[]; startPhase?: string; board?: string; terrain?: Record<string, HexTerrainSpec> } = {},
) {
  return makeEngine({
    board: opts.board ?? 'u',
    terrain: opts.terrain ?? TERRAIN,
    scenario: RU_VS_GE,
    modules: ASL,
    extra: [commissarModule, testOps],
    counters: COUNTERS,
    startPhase: opts.startPhase ?? 'DFPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

type Check = { unit: string; kind: string; reason: string; dr: number; drm?: number; final: number; target: number; outcome: string; leader?: string | null };
const checks = (events: GameEvent[]) => events.filter((e) => e.type === 'sk1.check').map((e) => e.payload as Check);
const fireAtJ3 = { type: 'fire', decl: { units: ['g1'], sw: [], target: 'uJ3' } };

describe('Full ASL Commissar (ASLRB A25.221, A25.223)', () => {
  it('a 9-0 Commissar takes an IFT MC before a 10-2 leader in the same hex', () => {
    // German 4-6-7 in uK5 fires at uJ3 (stone building +3 TEM): DR 1+1 = 2 +3 = 5 on 4 col -> NMC.
    const { engine, state } = setup(
      [
        { id: 'c', def: 'ru.L61', side: 'ru', hex: 'uJ3' },
        { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uJ3' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
      ],
      { dice: [1, 1, 3, 3, 3, 3, 3, 3], startPhase: 'DFPh' },
    );
    const t = act(engine, state, fireAtJ3);
    const cs = checks(t.events);
    expect(cs.map((x) => x.unit)).toEqual(['c', 'l', 'r1']);
    expect(cs[0]).toMatchObject({ unit: 'c', target: 9, outcome: 'passed' });
    expect(cs[1]).toMatchObject({ unit: 'l', target: 10, outcome: 'passed' });
  });

  it('a 9-0 Commissar is exempt from LLMC and LLTC when a 10-2 leader is eliminated or breaks', () => {
    const pieces: PieceSpec[] = [
      { id: 'c', def: 'ru.L61', side: 'ru', hex: 'uJ3' },
      { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uJ3' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
    ];

    // Elimination -> LLMC for r1 only; Commissar is exempt despite 9 < 10.
    const elim = setup(pieces, { dice: [2, 2], startPhase: 'PFPh' });
    const tElim = act(elim.engine, elim.state, { type: 'test.kill', unit: 'l' });
    expect(checks(tElim.events).map((x) => [x.unit, x.reason])).toEqual([['r1', 'LLMC']]);

    // Break -> LLTC for r1 only; Commissar is exempt despite 9 < 10.
    const brk = setup(pieces, { dice: [2, 2], startPhase: 'PFPh' });
    const tBrk = act(brk.engine, brk.state, { type: 'test.break', unit: 'l' });
    expect(checks(tBrk.events).map((x) => [x.unit, x.reason])).toEqual([['r1', 'LLTC']]);
  });

  it('when a 9-0 Commissar is eliminated or breaks, a 10-2 leader in the same hex must take LLMC/LLTC', () => {
    const pieces: PieceSpec[] = [
      { id: 'c', def: 'ru.L61', side: 'ru', hex: 'uJ3' },
      { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
    ];

    // Elimination of 9-0 Commissar -> 10-2 takes LLMC even though 10 > 9.
    const elim = setup(pieces, { dice: [3, 3], startPhase: 'PFPh' });
    const tElim = act(elim.engine, elim.state, { type: 'test.kill', unit: 'c' });
    expect(checks(tElim.events)).toMatchObject([{ unit: 'l', kind: 'MC', reason: 'LLMC', target: 10, outcome: 'passed' }]);

    // Breaking of 9-0 Commissar -> 10-2 takes LLTC even though 10 > 9.
    const brk = setup(pieces, { dice: [3, 3], startPhase: 'PFPh' });
    const tBrk = act(brk.engine, brk.state, { type: 'test.break', unit: 'c' });
    expect(checks(tBrk.events)).toMatchObject([{ unit: 'l', kind: 'PTC', reason: 'LLTC', target: 10, outcome: 'passed' }]);
  });

  it('an unpinned, unbroken Commissar blocks a 10-2 leader’s -2 DRM on MC and Rally (while granting +1 morale and no +4 DM)', () => {
    // MC: g1 fires -> NMC (DR 1+1 +3 = 5). c passes (3+3=6), l passes (3+3=6), r1 rolls 4+4=8.
    // Without l's -2 DRM, r1's final is 8 against raised morale 8 (pinned on exact IFT MC, drm 0).
    const mc = setup(
      [
        { id: 'c', def: 'ru.L61', side: 'ru', hex: 'uJ3' },
        { id: 'l', def: 'ru.L102', side: 'ru', hex: 'uJ3' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uJ3' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
      ],
      { dice: [1, 1, 3, 3, 3, 3, 4, 4], startPhase: 'DFPh' },
    );
    const tMc = act(mc.engine, mc.state, fireAtJ3);
    const r1Check = checks(tMc.events).find((x) => x.unit === 'r1')!;
    expect(r1Check).toMatchObject({ unit: 'r1', kind: 'MC', dr: 8, drm: 0, final: 8, target: 8, outcome: 'pinned' });

    // A Commissar never receives another leader's DRM on morale activities even when pinned.
    const pinnedEnv = mc.engine.env({
      ...mc.state,
      pieces: { ...mc.state.pieces, c: { ...mc.state.pieces['c']!, tags: { pinned: true } } },
    });
    expect(pinnedEnv.query('unit.leadership', { unit: 'l', for: 'c', morale: true }, -2)).toBe(0);
    // When the Commissar is pinned, the 10-2's DRM is no longer blocked for other units.
    expect(pinnedEnv.query('unit.leadership', { unit: 'l', for: 'r1', morale: true }, -2)).toBe(-2);

    // Rally: r1 is broken + DM in open ground with c and l. l attempts to rally r1; -2 DRM is blocked,
    // +4 DM is suppressed, and morale is raised 7 -> 8. DR 4+4 = 8 rallies with drm 0.
    const rally = setup(
      [
        { id: 'c', def: 'ru.L61', side: 'ru', hex: 'yN5' },
        { id: 'l', def: 'ru.L102', side: 'ru', hex: 'yN5' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yN5', tags: { broken: true, dm: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP9' },
      ],
      // First two dice [3, 4] are Full ASL's RPh Wind Change DR (no change); next [4, 4] is the rally DR.
      { board: 'y', terrain: {}, dice: [3, 4, 4, 4], startPhase: 'RPh' },
    );
    const tRally = act(rally.engine, rally.state, { type: 'rally.rally', leader: 'l', unit: 'r1' });
    const rallyCheck = checks(tRally.events).find((x) => x.unit === 'r1')!;
    expect(rallyCheck).toMatchObject({ unit: 'r1', kind: 'rally', dr: 8, drm: 0, final: 8, target: 8, outcome: 'rallied' });
    expect(tRally.state.pieces['r1']!.tags['broken']).toBeUndefined();
  });

  it('a broken Commissar cannot be rallied by a 10-2 leader and automatically attempts Self-Rally at the end of its RPh', () => {
    const { engine, state } = setup(
      [
        { id: 'c', def: 'ru.L61', side: 'ru', hex: 'yN5', tags: { broken: true } },
        { id: 'l', def: 'ru.L102', side: 'ru', hex: 'yN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP9' },
      ],
      // First two dice [3, 4] are Full ASL's RPh Wind Change DR (no change); next [3, 3] is the Self-Rally DR.
      { board: 'y', terrain: {}, dice: [3, 4, 3, 3], startPhase: 'RPh' },
    );

    const legal = engine.legalActions(state, 'ru');
    expect(legal.some((a) => a.type === 'rally.rally' && a.leader === 'l' && a.unit === 'c')).toBe(false);
    expect(legal.some((a) => a.type === 'rally.selfRally' && a.unit === 'c')).toBe(true);

    // Ending RPh without manually self-rallying triggers automatic Self-Rally (+1 DRM, target 9).
    const t = act(engine, state, { type: 'endPhase' });
    const cs = checks(t.events);
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({
      unit: 'c',
      kind: 'rally',
      reason: 'self-rally',
      leader: null,
      dr: 6,
      drm: 1,
      final: 7,
      target: 9,
      outcome: 'rallied',
    });
    expect(t.state.pieces['c']!.tags['broken']).toBeUndefined();
  });

  it('when a Commissar goes berserk (A25.223), eligible friendly Infantry in the same Location automatically go berserk too', () => {
    const { engine, state } = setup(
      [
        { id: 'c', def: 'ru.L61', side: 'ru', hex: 'yN5' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yN5' },
        { id: 'l', def: 'ru.L102', side: 'ru', hex: 'yN5' },
        { id: 'rBroken', def: 'ru.447', side: 'ru', hex: 'yN5', tags: { broken: true } },
        { id: 'rHw', def: 'ru.447', side: 'ru', hex: 'yN5', tags: { hw: true } },
        { id: 'rOtherHex', def: 'ru.447', side: 'ru', hex: 'yN6' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
      ],
      { board: 'y', terrain: {}, startPhase: 'PFPh' },
    );

    const t = act(engine, state, { type: 'test.berserk', unit: 'c' });
    expect(t.state.pieces['c']!.tags['berserk']).toBe(true);
    expect(t.state.pieces['r1']!.tags['berserk']).toBe(true);
    expect(t.state.pieces['l']!.tags['berserk']).toBe(true);
    expect(t.state.pieces['rBroken']!.tags['berserk']).toBeUndefined();
    expect(t.state.pieces['rHw']!.tags['berserk']).toBeUndefined();
    expect(t.state.pieces['rOtherHex']!.tags['berserk']).toBeUndefined();

    const berserkEvents = t.events
      .filter((e) => e.type === 'asl.berserk')
      .map((e) => e.payload as { unit: string; why: string });
    expect(berserkEvents.map((e) => e.unit)).toEqual(['c', 'l', 'r1']);
    expect(berserkEvents[1]!.why).toContain('A25.223');
    expect(berserkEvents[2]!.why).toContain('A25.223');
  });
});
