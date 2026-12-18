import { describe, expect, it } from 'vitest';
import type { Action, Ctx, GameEvent, RuleModule } from '@asl/engine';
import { aslCoreModules, capture, casualtyVp, achieved, free, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { GAME_SETTLE_END, type GameSettleEndFn } from '../../src/common/turn';
import { P as MP, currentElr, type FailMcFn } from '../../src/sk1/morale';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { UNDERLINED_ELR_MODULE, prisonerCvp } from '../../src/asl/accounting';
import { RU_VS_GE, act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

const COUNTERS: Record<string, CounterDef> = {
  'ge.658.s': { id: 'ge.658.s', nationality: 'ge', kind: 'squad', quality: 'E', fp: 6, range: 5, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'ge.348h.s' } as CounterDef,
  'ge.348h.s': { id: 'ge.348h.s', nationality: 'ge', kind: 'hs', quality: 'E', fp: 3, range: 4, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: true, elrExempt: true } as CounterDef,
  'br.648': { id: 'br.648', nationality: 'br', kind: 'squad', quality: 'E', fp: 6, range: 4, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: true, elrExempt: true, reducesTo: 'br.338h' } as CounterDef,
  'br.338h': { id: 'br.338h', nationality: 'br', kind: 'hs', quality: 'E', fp: 3, range: 3, morale: 8, brokenMorale: 8, selfRally: false, assaultFire: true, elrExempt: true } as CounterDef,
  'br.457': { id: 'br.457', nationality: 'br', kind: 'squad', quality: '1', fp: 4, range: 5, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false } as CounterDef,
  'br.447': { id: 'br.447', nationality: 'br', kind: 'squad', quality: '2', fp: 4, range: 4, morale: 7, brokenMorale: 7, selfRally: false, assaultFire: false, elrExempt: false } as CounterDef,
};

const testModule: RuleModule = {
  id: 'test.accounting',
  install(r) {
    r.action<Action & { unit: string; by: number }>({
      type: 'test.failMc',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx, a) => ctx.proc<FailMcFn>(MP.failMc)(ctx, a.unit, a.by, 'test MC'),
    });
    r.action<Action & { unit: string; guard: string }>({
      type: 'test.capture',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx, a) => capture(ctx, a.unit, a.guard, 'surrender'),
    });
    r.action<Action & { unit: string; at: string }>({
      type: 'test.escape',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx, a) => free(ctx, a.unit, a.at, 'escaped'),
    });
    r.action<Action & { unit: string }>({
      type: 'test.kill',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx, a) => ctx.emit('piece.eliminated', { id: a.unit, reason: 'test' }),
    });
    r.action<Action>({
      type: 'test.settleEnd',
      decisionKinds: ['phase'],
      resolve: (ctx: Ctx) => ctx.proc<GameSettleEndFn>(GAME_SETTLE_END)(ctx),
    });
  },
};

const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);

function game(pieces: PieceSpec[], opts: { scenario?: Partial<ScenarioDef>; startPhase?: string } = {}) {
  return makeEngine({
    board: 'u',
    scenario: { ...RU_VS_GE, ...opts.scenario },
    modules: ASL,
    extra: [testModule],
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    counters: COUNTERS,
  });
}

describe('ASLRB A19.132: underlined-morale MMC with ELR <= 4', () => {
  const mixedOb: Partial<ScenarioDef> = {
    firstSide: 'ge',
    sides: [
      { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
      { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    ],
  };

  it('without an SSR, underlined-morale MMC are exempt from OB ELR <= 4 while non-underlined MMC replace normally', () => {
    const { engine, state } = game(
      [
        { id: 'ss', def: 'ge.658.s', side: 'ge', hex: 'uJ4' },
        { id: 'reg', def: 'ge.467', side: 'ge', hex: 'uJ5' },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ8' },
      ],
      { scenario: mixedOb },
    );
    const env = engine.env(state);
    expect(env.query('unit.elrExempt', { unit: 'ss' }, true)).toBe(true);
    expect(currentElr(env, state.pieces['ss']!)).toBe(5);
    expect(env.query('unit.elrExempt', { unit: 'reg' }, false)).toBe(false);
    expect(currentElr(env, state.pieces['reg']!)).toBe(3);

    // Failing by 4 (> OB ELR 3, <= 5): underlined 6-5-8 only breaks; non-underlined 4-6-7 replaces to 4-4-7.
    const t1 = act(engine, state, { type: 'test.failMc', unit: 'ss', by: 4 });
    expect(t1.state.pieces['ss']).toMatchObject({ defId: 'ge.658.s', tags: { broken: true } });
    expect(ev(t1.events, 'sk1.elr')).toEqual([]);
    expect(ev(t1.events, 'asl.elr.split')).toEqual([]);

    const t2 = act(engine, t1.state, { type: 'test.failMc', unit: 'reg', by: 4 });
    expect(t2.state.pieces['reg']).toMatchObject({ defId: 'ge.447', tags: { broken: true } });
    expect(ev<{ from: string; to: string; elr: number }>(t2.events, 'sk1.elr')).toMatchObject([{ from: 'ge.467', to: 'ge.447', elr: 3 }]);
  });

  it('with an A19.132 SSR assigning ELR <= 4, underlined MMC suffer normal Unit Replacement (German 6-5-8 -> 4-4-7, British 6-4-8 -> 4-4-7)', () => {
    const scenario: Partial<ScenarioDef> = {
      firstSide: 'ge',
      sides: [
        { side: 'ge', name: 'German', nationality: 'ge', elr: 4 },
        { side: 'br', name: 'British', nationality: 'br', elr: 4 },
      ],
      ssr: [
        { module: UNDERLINED_ELR_MODULE, params: { side: 'ge', elr: 3 }, text: 'German underlined MMC have ELR 3 (A19.132).' },
        { module: UNDERLINED_ELR_MODULE, params: { side: 'br', elr: 3 }, text: 'British underlined MMC have ELR 3 (A19.132).' },
      ],
    };
    const { engine, state } = game(
      [
        { id: 'ss', def: 'ge.658.s', side: 'ge', hex: 'uJ4' },
        { id: 'ss2', def: 'ge.658.s', side: 'ge', hex: 'uJ5' },
        { id: 'para', def: 'br.648', side: 'br', hex: 'uJ8' },
      ],
      { scenario },
    );
    const env = engine.env(state);
    expect(env.query('unit.elrExempt', { unit: 'ss' }, true)).toBe(false);
    expect(currentElr(env, state.pieces['ss']!)).toBe(3);
    expect(currentElr(env, state.pieces['para']!)).toBe(3);

    // Failing by 3 (== SSR ELR 3): breaks only, no replacement.
    const passElr = act(engine, state, { type: 'test.failMc', unit: 'ss2', by: 3 });
    expect(passElr.state.pieces['ss2']).toMatchObject({ defId: 'ge.658.s', tags: { broken: true } });
    expect(ev(passElr.events, 'sk1.elr')).toEqual([]);

    // Failing by 4 (> SSR ELR 3): normal Unit Replacement (6-5-8 -> 4-4-7, 6-4-8 -> 4-4-7), NOT split into two HS.
    const geRep = act(engine, passElr.state, { type: 'test.failMc', unit: 'ss', by: 4 });
    expect(geRep.state.pieces['ss']).toMatchObject({ defId: 'ge.447', tags: { broken: true } });
    expect(ev(geRep.events, 'asl.elr.split')).toEqual([]);
    expect(ev<{ from: string; to: string; elr: number }>(geRep.events, 'sk1.elr')).toMatchObject([{ from: 'ge.658.s', to: 'ge.447', elr: 3 }]);

    const brRep = act(engine, geRep.state, { type: 'test.failMc', unit: 'para', by: 4 });
    expect(brRep.state.pieces['para']).toMatchObject({ defId: 'br.447', tags: { broken: true } });
    expect(ev<{ from: string; to: string; elr: number }>(brRep.events, 'sk1.elr')).toMatchObject([{ from: 'br.648', to: 'br.447', elr: 3 }]);
  });

  it('preserves independent ELR exemptions (e.g. Berserk) even under an A19.132 SSR', () => {
    const scenario: Partial<ScenarioDef> = {
      ...mixedOb,
      ssr: [{ module: UNDERLINED_ELR_MODULE, params: { side: 'ge', elr: 2 }, text: 'German underlined MMC have ELR 2.' }],
    };
    const { engine, state } = game(
      [
        { id: 'ss', def: 'ge.658.s', side: 'ge', hex: 'uJ4', tags: { berserk: true } },
        { id: 'r', def: 'ru.447', side: 'ru', hex: 'uJ8' },
      ],
      { scenario },
    );
    expect(engine.env(state).query('unit.elrExempt', { unit: 'ss' }, true)).toBe(true);
  });
});

describe('ASLRB A26.222: Capture CVP (normal VP during play, double VP at scenario end)', () => {
  it('counts a captured squad as 2 CVP and HS as 1 CVP during play in casualtyVp, while prisonerCvp gives scenario-end double value', () => {
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ5' },
      { id: 'sq', def: 'ru.447', side: 'ru', hex: 'uJ4', tags: { broken: true } },
      { id: 'hs', def: 'ru.247', side: 'ru', hex: 'uJ4', tags: { broken: true } },
    ]);

    expect(prisonerCvp(engine.env(state), 'ru')).toBe(0);
    expect(casualtyVp(engine.env(state), 'ru')).toBe(0);

    // Capture the squad (normal 2 CVP during play; doubled = 4 CVP at scenario end).
    const s1 = act(engine, state, { type: 'test.capture', unit: 'sq', guard: 'g' }).state;
    const env1 = engine.env(s1);
    expect(prisonerCvp(env1, 'ru')).toBe(4);
    expect(casualtyVp(env1, 'ru')).toBe(2);
    expect(achieved(env1, { kind: 'eliminateCvp', side: 'ge', cvp: 2 })).toBe(true);
    expect(achieved(env1, { kind: 'eliminateCvp', side: 'ge', cvp: 3 })).toBe(false);
    expect(achieved(env1, { kind: 'cvpBelow', side: 'ru', cvp: 2 })).toBe(false);
    expect(achieved(env1, { kind: 'cvpBelow', side: 'ru', cvp: 3 })).toBe(true);

    // Capture the HS (normal 1 CVP during play -> total = 3 CVP; doubled = 6 CVP at scenario end).
    const s2 = act(engine, s1, { type: 'test.capture', unit: 'hs', guard: 'g' }).state;
    const env2 = engine.env(s2);
    expect(prisonerCvp(env2, 'ru')).toBe(6);
    expect(casualtyVp(env2, 'ru')).toBe(3);
    expect(achieved(env2, { kind: 'eliminateCvp', side: 'ge', cvp: 3 })).toBe(true);
    expect(achieved(env2, { kind: 'cvpBelow', side: 'ru', cvp: 3 })).toBe(false);
  });

  it('releases CVP if the prisoner escapes or is eliminated, and doubles captured CVP at scenario end', () => {
    const { engine, state } = game([
      { id: 'g', def: 'ge.467', side: 'ge', hex: 'uJ5' },
      { id: 'sq', def: 'ru.447', side: 'ru', hex: 'uJ4', tags: { broken: true } },
      { id: 'hs', def: 'ru.247', side: 'ru', hex: 'uJ4', tags: { broken: true } },
    ]);

    const s1 = act(engine, state, { type: 'test.capture', unit: 'sq', guard: 'g' }).state;
    const s2 = act(engine, s1, { type: 'test.capture', unit: 'hs', guard: 'g' }).state;
    expect(casualtyVp(engine.env(s2), 'ru')).toBe(3);

    // Squad escapes -> loses its capture CVP; only the HS (1 CVP during play, 2 CVP scenario-end) remains under guard.
    const sEsc = act(engine, s2, { type: 'test.escape', unit: 'sq', at: 'uJ5' }).state;
    expect(prisonerCvp(engine.env(sEsc), 'ru')).toBe(2);
    expect(casualtyVp(engine.env(sEsc), 'ru')).toBe(1);

    // HS is eliminated -> stops counting as captured and instead counts normal elimination CVP (1 CVP).
    const sElim = act(engine, sEsc, { type: 'test.kill', unit: 'hs' }).state;
    expect(prisonerCvp(engine.env(sElim), 'ru')).toBe(0);
    expect(casualtyVp(engine.env(sElim), 'ru')).toBe(1);

    // Scenario end settle on a guarded squad: doubles to 4 CVP (not 6 or 8).
    const sEnd = act(engine, s1, { type: 'test.settleEnd' }).state;
    expect(prisonerCvp(engine.env(sEnd), 'ru')).toBe(4);
    expect(casualtyVp(engine.env(sEnd), 'ru')).toBe(4);
  });
});
