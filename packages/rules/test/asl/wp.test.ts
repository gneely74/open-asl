import { describe, expect, it } from 'vitest';
import type { Action, GameState, HexId, PieceId, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  flamesAt,
  hasDm,
  isBroken,
  moveState,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { PHASE_DECISION } from '../../src/common/turn';
import {
  WP_EXT,
  canThrowWpGrenade,
  placeWp,
  wpAt,
  wpGrenadeIllegal,
  wpMarkers,
  type PlaceWpOpts,
} from '../../src/asl/wp';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const MAP: Record<string, HexTerrainSpec> = {
  uD5: { terrain: 'open' },
  uD6: { terrain: 'open' },
  uD7: { terrain: 'open' },
  uD8: { terrain: 'open' },
  uE6: { terrain: 'building-wood', buildingId: 'u-B1' },
  uC6: { terrain: 'woods' },
};

/** Test-only action wrapper to call `placeWp` inside an engine transaction. */
const testPlaceWpModule: RuleModule = {
  id: 'test.wp.place',
  requires: ['asl.wp'],
  install(r) {
    r.action<Action & { type: 'test.placeWp'; hex: HexId; opts?: PlaceWpOpts }>({
      type: 'test.placeWp',
      decisionKinds: [PHASE_DECISION],
      validate: () => null,
      resolve(ctx, a) {
        placeWp(ctx, a.hex, a.opts);
      },
    });
  },
};

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules, testPlaceWpModule];

const AM_VS_GE = {
  firstSide: 'am',
  date: '10 July 1944',
  month: 7,
  sides: [
    { side: 'am', name: 'American', nationality: 'am', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const BR_VS_GE = (date = '10 July 1944') => ({
  firstSide: 'br',
  date,
  month: 7,
  sides: [
    { side: 'br', name: 'British', nationality: 'br', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
});

const GE_VS_RU = {
  firstSide: 'ge',
  date: '10 July 1944',
  month: 7,
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

const game = (
  pieces: PieceSpec[],
  opts: {
    scenario?: Record<string, unknown>;
    startPhase?: string;
    dice?: number[];
    hexMarkers?: Record<string, Record<string, unknown>>;
  } = {},
) =>
  makeEngine({
    board: 'u',
    terrain: MAP,
    scenario: opts.scenario ?? AM_VS_GE,
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
    ...(opts.hexMarkers ? { hexMarkers: opts.hexMarkers } : {}),
  });

/** Advance phases until reaching `targetPhase` (and optionally `targetAttacker`). */
function advanceTo(engine: ReturnType<typeof makeEngine>['engine'], state: GameState, targetPhase: string, targetAttacker?: string): GameState {
  let s = state;
  for (let i = 0; i < 60; i++) {
    if (s.phase === targetPhase && (!targetAttacker || s.attacker === targetAttacker)) return s;
    const dec = engine.currentDecision(s);
    if (!dec) break;
    const legal = engine.legalActions(s, dec.owner);
    const pick =
      legal.find((a) => a.type === 'defPass' || a.type === 'volBreak.done' || a.type === 'volBreak.pass' || a.type === 'endPhase') ??
      legal[0];
    if (!pick) break;
    s = engine.submit(s, pick).state;
  }
  return s;
}

describe('ASLRB A24.3 White Phosphorus: markers, LOS hindrance, dispersal, MF cost', () => {
  it('adds +2 LOS hindrance when fresh, disperses to +1 at next PFPh, and is removed on the following PFPh', () => {
    const { engine, state } = game(
      [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'uD5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uD8' },
      ],
      { startPhase: 'PFPh' },
    );

    // Baseline clear LOS with 0 hindrance.
    const beforeLos = engine.env(state).query('los.trace', { from: 'uD5', to: 'uD8' }, { clear: true, hindrance: 0, parts: [] });
    expect(beforeLos.clear).toBe(true);
    expect(beforeLos.hindrance).toBe(0);

    // Place fresh ⅝" WP in uD6 (between uD5 and uD8).
    let s = act(engine, state, { type: 'test.placeWp', hex: 'uD6', opts: { side: 'am' } }).state;
    expect(wpAt(engine.env(s), 'uD6')).toHaveLength(1);
    expect(wpAt(engine.env(s), 'uD6')[0]!.dispersed).toBe(false);
    expect((s.ext[WP_EXT] as unknown[]).length).toBe(1);

    // Fresh WP = +2 LOS hindrance.
    const freshLos = engine.env(s).query('los.trace', { from: 'uD5', to: 'uD8' }, { clear: true, hindrance: 0, parts: [] });
    expect(freshLos.clear).toBe(true);
    expect(freshLos.hindrance).toBe(2);

    // Entering uD6 costs +1 MF (Open Ground 1 + WP 1 = 2 MF).
    const cost = engine.env(s).query('move.cost', { unit: 'a1' as PieceId, from: 'uD5', to: 'uD6', viaRoad: false }, 1);
    expect(cost).toBe(2);

    // Advance to American's next PFPh (Turn 2): WP disperses to +1.
    s = advanceTo(engine, s, 'PFPh', 'ge');
    // Still fresh during German PFPh (placed by American).
    expect(wpAt(engine.env(s), 'uD6')[0]!.dispersed).toBe(false);

    s = advanceTo(engine, s, 'PFPh', 'am');
    expect(wpAt(engine.env(s), 'uD6')).toHaveLength(1);
    expect(wpAt(engine.env(s), 'uD6')[0]!.dispersed).toBe(true);
    const dispLos = engine.env(s).query('los.trace', { from: 'uD5', to: 'uD8' }, { clear: true, hindrance: 0, parts: [] });
    expect(dispLos.hindrance).toBe(1);

    // Advance to American's next PFPh (Turn 3): dispersed WP is removed.
    s = advanceTo(engine, s, 'PFPh', 'ge');
    s = advanceTo(engine, s, 'PFPh', 'am');
    expect(wpMarkers(engine.env(s))).toHaveLength(0);
    const afterLos = engine.env(s).query('los.trace', { from: 'uD5', to: 'uD8' }, { clear: true, hindrance: 0, parts: [] });
    expect(afterLos.hindrance).toBe(0);
  });

  it('does not double-count +1 MF if regular Smoke is already in the hex', () => {
    const { engine, state } = game([{ id: 'a1', def: 'am.747', side: 'am', hex: 'uD5' }], {
      hexMarkers: { uD6: { smoke: true } },
    });
    const s = act(engine, state, { type: 'test.placeWp', hex: 'uD6' }).state;
    const cost = engine.env(s).query('move.cost', { unit: 'a1' as PieceId, from: 'uD5', to: 'uD6', viaRoad: false }, 1);
    expect(cost).toBe(2);
  });
});

describe('ASLRB A24.31 WP NMC: positive TEM DRM, NO leadership DRM, DM on break', () => {
  it('triggers WP NMC with +2 wooden building TEM and NO leader DRM, breaking and marking units DM', () => {
    // Leader ge.L91 (-1 leadership, morale 9) + squad ge.467 (morale 7) in wooden building uE6 (+2 TEM).
    // WP NMC rolls (sorted by id: g1 then l1):
    // - g1 rolls 3+3 = 6; +2 TEM, NO -1 leader DRM => Final 8 > 7 => breaks and marked DM!
    // - l1 rolls 3+3 = 6; +2 TEM => Final 8 <= 9 => passes (not broken).
    // - Flame DR in uE6: 2+2 = 4 (-2 building = 2 < 8 => no flame).
    const { engine, state } = game(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uE6' },
        { id: 'l1', def: 'ge.L91', side: 'ge', hex: 'uE6' },
      ],
      { dice: [3, 3, 3, 3, 2, 2] },
    );

    const res = act(engine, state, { type: 'test.placeWp', hex: 'uE6' });
    const checks = res.events.filter((e) => e.type === 'sk1.check');
    expect(checks).toHaveLength(2);

    const g1Check = checks.find((e) => (e.payload as { unit: string }).unit === 'g1')!.payload as {
      dr: number;
      final: number;
      drm: number;
      reason: string;
      outcome: string;
    };
    expect(g1Check.reason).toBe('WP');
    expect(g1Check.dr).toBe(6);
    expect(g1Check.drm).toBe(2); // +2 wooden building TEM, NO -2 leader DRM
    expect(g1Check.final).toBe(8);
    expect(g1Check.outcome).toBe('broken');

    const g1 = res.state.pieces['g1']!;
    expect(isBroken(g1)).toBe(true);
    expect(hasDm(g1)).toBe(true);
  });

  it('triggers WP NMC when Infantry enters a Location containing WP', () => {
    // Place WP in uD6 first (no units there).
    // Then a1 (am.747, morale 7) starts moving from uD5 and steps into uD6 (Open Ground, TEM 0).
    // WP NMC roll: 5+4 = 9 > 7 => breaks and marked DM!
    const { engine, state } = game(
      [{ id: 'a1', def: 'am.747', side: 'am', hex: 'uD5' }],
      { dice: [5, 4] },
    );

    let s = act(engine, state, { type: 'test.placeWp', hex: 'uD6' }).state;
    s = act(engine, s, { type: 'move.start', units: ['a1'] }).state;
    const step = act(engine, s, { type: 'move.step', to: 'uD6' });

    const wpChecks = step.events.filter((e) => e.type === 'sk1.check' && (e.payload as { reason: string }).reason === 'WP');
    expect(wpChecks).toHaveLength(1);
    const a1 = step.state.pieces['a1']!;
    expect(isBroken(a1)).toBe(true);
    expect(hasDm(a1)).toBe(true);
  });
});

describe('ASLRB A24.32 WP Kindling / Flame', () => {
  it('triggers a source: "wp" flame check with -2 DRM in a wooden building and starts a Flame on a high DR', () => {
    // Wooden building uE6 has Kindle # 8. With -2 WP building DRM, DR 5+5 = 10 => Final 8 >= 8 => Flame!
    const { engine, state } = game([], { dice: [5, 5] });
    const res = act(engine, state, { type: 'test.placeWp', hex: 'uE6' });

    const flameEv = res.events.find((e) => e.type === 'asl.fire.attackFlame');
    expect(flameEv).toBeDefined();
    const payload = flameEv!.payload as { loc: string; source: string; drm: number; flame: boolean };
    expect(payload.loc).toBe('uE6');
    expect(payload.source).toBe('wp');
    expect(payload.drm).toBe(-2);
    expect(payload.flame).toBe(true);
    expect(flamesAt(engine.env(res.state), 'uE6')).toHaveLength(1);
  });
});

describe('ASLRB A24.3, A25.34, A25.46 Infantry WP Grenades (move.wp)', () => {
  it('allows US squad (am.747) to place ½" WP grenades in adjacent hex during MPh, triggering WP NMC & Flame, and removes grenade at end of Player Turn', () => {
    // am.747 has smoke: 2 => WP exponent = 1.
    // Dice:
    // - WP grenade placement dr: 1 (<= 1, success!)
    // - WP NMC for g1 (ge.467, morale 7) in wooden building uE6 (+2 TEM): 4+3 = 7 + 2 = 9 > 7 => broken + DM
    // - WP Flame DR in uE6 (-2 DRM, Kindle # 8): 5+5 = 10 - 2 = 8 >= 8 => Flame!
    const { engine, state } = game(
      [
        { id: 'a1', def: 'am.747', side: 'am', hex: 'uD6' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uE6' },
      ],
      { dice: [1, 4, 3, 5, 5] },
    );

    expect(canThrowWpGrenade(engine.env(state), state.pieces['a1']!)).toBe(true);

    let s = act(engine, state, { type: 'move.start', units: ['a1'] }).state;
    expect(wpGrenadeIllegal(engine.env(s), 'a1', 'uE6')).toBeNull();

    const res = act(engine, s, { type: 'move.wp', unit: 'a1', to: 'uE6' });
    s = res.state;

    // ½" WP grenade counter placed in uE6; spent 2 MF (adjacent hex).
    const markers = wpAt(engine.env(s), 'uE6');
    expect(markers).toHaveLength(1);
    expect(markers[0]!.grenade).toBe(true);
    expect(markers[0]!.dispersed).toBe(false);
    expect(moveState(engine.env(s))?.spent['a1']).toBe(2);

    // Enemy in uE6 took WP NMC and broke + DM; Flame started in wooden building.
    expect(isBroken(s.pieces['g1']!)).toBe(true);
    expect(hasDm(s.pieces['g1']!)).toBe(true);
    expect(flamesAt(engine.env(s), 'uE6')).toHaveLength(1);

    // Advance to next Player Turn: ½" WP grenade is removed.
    s = act(engine, s, { type: 'move.end' }).state;
    s = advanceTo(engine, s, 'PFPh', 'ge');
    expect(wpAt(engine.env(s), 'uE6')).toHaveLength(0);
  });

  it('allows British squad (br.457) to throw WP grenades in 1944+, but rejects pre-1944 (A25.46)', () => {
    const g1944 = game([{ id: 'b1', def: 'br.457', side: 'br', hex: 'uD6' }], {
      scenario: BR_VS_GE('10 July 1944'),
      dice: [1],
    });
    expect(canThrowWpGrenade(g1944.engine.env(g1944.state), g1944.state.pieces['b1']!)).toBe(true);
    const s1944 = act(g1944.engine, g1944.state, { type: 'move.start', units: ['b1'] }).state;
    expect(wpGrenadeIllegal(g1944.engine.env(s1944), 'b1', 'uD6')).toBeNull();
    // Own hex costs 1 MF.
    const thrown = act(g1944.engine, s1944, { type: 'move.wp', unit: 'b1', to: 'uD6' });
    expect(wpAt(g1944.engine.env(thrown.state), 'uD6')).toHaveLength(1);

    const g1942 = game([{ id: 'b1', def: 'br.457', side: 'br', hex: 'uD6' }], {
      scenario: BR_VS_GE('15 June 1942'),
    });
    expect(canThrowWpGrenade(g1942.engine.env(g1942.state), g1942.state.pieces['b1']!)).toBe(false);
    const s1942 = act(g1942.engine, g1942.state, { type: 'move.start', units: ['b1'] }).state;
    expect(wpGrenadeIllegal(g1942.engine.env(s1942), 'b1', 'uD6')).not.toBeNull();
  });

  it('rejects German and Russian squads from throwing WP grenades', () => {
    const gGe = game(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uD6' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uD8' },
      ],
      { scenario: GE_VS_RU },
    );
    expect(canThrowWpGrenade(gGe.engine.env(gGe.state), gGe.state.pieces['g1']!)).toBe(false);
    expect(canThrowWpGrenade(gGe.engine.env(gGe.state), gGe.state.pieces['r1']!)).toBe(false);

    const sGe = act(gGe.engine, gGe.state, { type: 'move.start', units: ['g1'] }).state;
    expect(wpGrenadeIllegal(gGe.engine.env(sGe), 'g1', 'uD6')).not.toBeNull();
  });
});
