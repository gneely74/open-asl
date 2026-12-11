import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import {
  adjacentLocs,
  aslCoreModules,
  locationsOf,
  locOf,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  SEWERS_MODULE,
  SEWER_LOST_DECISION,
  emergenceDrm,
  isManholeHex,
  isSewerLoc,
  manholeUsable,
  sewerDestinations,
  sewerEmergeIllegal,
  sewerEnterIllegal,
  sewerLoc,
  sewerState,
  sewersSsrModule,
  type SewersParams,
} from '../../src/asl/sewers';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * Sewer Movement (ASLRB B8.1–B8.5).
 *
 * Board u layout:
 * - uP5 is a 3-way paved road intersection (roads to uP4, uP6, uQ5) -> automatic Manhole hex (B8.1).
 * - uP7 is an explicit manhole via `params.manholes` (distance 2 from uP5).
 * - uQ5 is an explicit manhole adjacent to uP5 (distance 1).
 * - uP6 is a paved road with only 2 road hexsides (not a manhole).
 */

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_SEWERS: RuleModule[] = [...SK, ...aslCoreModules, sewersSsrModule];

const paved = { terrain: 'open', features: ['road:paved'] };
const GROUND: Record<string, HexTerrainSpec> = {
  uP4: paved,
  uP5: paved,
  uP6: paved,
  uQ5: paved,
  uP7: { terrain: 'building-stone' },
  uO5: { terrain: 'open' },
};
const ROADS: [string, string][] = [
  ['uP4', 'uP5'],
  ['uP5', 'uP6'],
  ['uP5', 'uQ5'],
];

const testTagModule: RuleModule = {
  id: 'test.sewer-tag',
  install(r) {
    r.action<Action & { id: string; tags: Record<string, unknown> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> });
      },
    });
  },
};

function makeSewerGame(
  pieces: PieceSpec[],
  opts: {
    ssr?: SewersParams | null;
    dice?: number[];
    startPhase?: string;
    terrain?: Record<string, HexTerrainSpec>;
    roadHexsides?: [string, string][];
  } = {},
) {
  const ssr = opts.ssr === null ? [] : [{ module: SEWERS_MODULE, params: (opts.ssr ?? { sides: ['ge'], manholes: ['uQ5', 'uP7'] }) as unknown as Record<string, unknown> }];
  return makeEngine({
    board: 'u',
    terrain: { ...GROUND, ...opts.terrain },
    roadHexsides: opts.roadHexsides ?? ROADS,
    scenario: { ...GE_VS_BR, ssr },
    modules: ASL_SEWERS,
    extra: [testTagModule],
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

const advanceToPhase = (engine: Engine, state0: GameState, targetPhase: string) => {
  let s = state0;
  for (let i = 0; i < 30 && s.phase !== targetPhase; i++) {
    const d = engine.currentDecision(s)!;
    if (d.kind === 'phase') s = act(engine, s, { type: 'endPhase' }).state;
    else {
      const done = engine.legalActions(s, d.owner).find((a) => a.type.endsWith('.done') || a.type.endsWith('Done') || a.type === 'defPass' || a.type === 'pass');
      if (!done) throw new Error(`Unexpected decision ${d.kind} while advancing to ${targetPhase}`);
      s = engine.submit(s, done).state;
    }
  }
  expect(s.phase).toBe(targetPhase);
  return s;
};

describe('ASLRB B8.1–B8.2: Manholes & Sewer Locations', () => {
  it('detects 3-way paved road intersections and explicit params.manholes, and adds :sewer to hex.locations only when SSR is active', () => {
    const { engine, state } = makeSewerGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }]);
    const env = engine.env(state);

    expect(isManholeHex(env, 'uP5')).toBe(true); // 3-way paved road intersection
    expect(isManholeHex(env, 'uP7')).toBe(true); // explicit params.manholes
    expect(isManholeHex(env, 'uQ5')).toBe(true); // explicit params.manholes
    expect(isManholeHex(env, 'uP6')).toBe(false); // only 1 road neighbor (uP5)
    expect(isManholeHex(env, 'uO5')).toBe(false);

    expect(locationsOf(env, 'uP5')).toContain('uP5:sewer');
    expect(locationsOf(env, 'uP7')).toContain('uP7:sewer');
    expect(locationsOf(env, 'uP6')).not.toContain('uP6:sewer');

    expect(isSewerLoc('uP5:sewer')).toBe(true);
    expect(isSewerLoc('uP5')).toBe(false);
    expect(env.query('loc.height', { loc: 'uP5:sewer' }, 0)).toBe(-1);
    expect(adjacentLocs(env, 'uP5:sewer')).toEqual(['uQ5:sewer']);

    // Without the sewers SSR, no manhole hexes or :sewer locations exist.
    const off = makeSewerGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }], { ssr: null });
    const envOff = off.engine.env(off.state);
    expect(isManholeHex(envOff, 'uP5')).toBe(false);
    expect(locationsOf(envOff, 'uP5')).not.toContain('uP5:sewer');
  });

  it('respects Water Obstacles and rubble when computing sewer destinations (B8.41, B8.5)', () => {
    const { engine, state } = makeSewerGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }], {
      terrain: { uP6: { terrain: 'flooded' }, uQ6: { terrain: 'flooded' }, uO6: { terrain: 'flooded' }, uP7: { terrain: 'rubble-stone' } },
      ssr: { sides: ['ge'], manholes: ['uQ5', 'uP7'] },
    });
    const env = engine.env(state);
    expect(manholeUsable(env, 'uP7')).toBe(false);
    expect(sewerDestinations(env, 'uP5', 'ge', false, ['g'])).toEqual(['uP5', 'uQ5']);
  });
});

describe('ASLRB B8.4–B8.42: Sewer Movement & Emergence', () => {
  it('enters a sewer on dr <= 5, rolls Emergence <= 4 -> emerge, and advances out in APh via sewer.emerge', () => {
    // Move dr = 3 (<= 5 -> not lost), Emergence dr = 2 (-1 non-building out of enemy LOS -> final 1 <= 4 -> emerge).
    const { engine, state } = makeSewerGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'b', def: 'br.457', side: 'br', hex: 'uA1' }, // far away, out of LOS? Wait: uA1 may have LOS on open board; put in uP7 building out of uP5? Use uP7 as destination (building unoccupied by enemy -> -1)!
      ],
      { dice: [3, 2] },
    );

    const r1 = act(engine, state, { type: 'sewer.enter', units: ['g'], to: 'uP7' });
    expect(locOf(r1.state, r1.state.pieces['g']!)).toBe('uP7:sewer');
    expect(r1.state.pieces['g']!.tags['moved']).toBe(true);
    expect(r1.state.pieces['g']!.tags['sewerConcealed']).toBe(true);
    expect(sewerState(engine.env(r1.state)).stacks['uP7:sewer']).toMatchObject({
      hex: 'uP7',
      lost: false,
      emergence: 'emerge',
    });

    // Cannot emerge before APh.
    expect(sewerEmergeIllegal(engine.env(r1.state), ['g'], 'ge')).toMatch(/APh/);

    // Advance to APh and emerge into ground level uP7.
    const aph = advanceToPhase(engine, r1.state, 'APh');
    expect(sewerEmergeIllegal(engine.env(aph), ['g'], 'ge')).toBeNull();
    const r2 = act(engine, aph, { type: 'sewer.emerge', units: ['g'] });
    expect(locOf(r2.state, r2.state.pieces['g']!)).toBe('uP7');
    expect(r2.state.pieces['g']!.tags['sewerConcealed']).toBeUndefined();
    expect(sewerState(engine.env(r2.state)).stacks['uP7:sewer']).toBeUndefined();
  });

  it('becomes lost on dr >= 6, lets DEFENDER place via sewer.placeLost, and applies +1 lost DRM on Emergence and next MPh movement dr', () => {
    // 1st MPh: Move dr = 6 (lost!), DEFENDER places in uQ5, Emergence dr = 4 (+1 lost, -1 out of LOS -> wait: br in uQ5 gives +1 MMC -> final 6 -> stay).
    // Next German MPh: Move dr = 5 (+1 lost = 6 -> lost again!).
    const { engine, state } = makeSewerGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'b', def: 'br.457', side: 'br', hex: 'uQ5' },
      ],
      { dice: [6, 4, 5] },
    );

    const r1 = act(engine, state, { type: 'sewer.enter', units: ['g'], to: 'uP7' });
    const d = engine.currentDecision(r1.state)!;
    expect(d.kind).toBe(SEWER_LOST_DECISION);
    expect(d.owner).toBe('br');

    // DEFENDER places lost German stack in uQ5:sewer (b is in uQ5 above: +1 enemy GO MMC, +1 lost, in LOS of b -> no -1 -> +2 DRM -> 4 + 2 = 6 -> stay).
    const r2 = act(engine, r1.state, { type: 'sewer.placeLost', to: 'uQ5' });
    expect(locOf(r2.state, r2.state.pieces['g']!)).toBe('uQ5:sewer');
    const st2 = sewerState(engine.env(r2.state));
    expect(st2.pendingLost).toBeUndefined();
    expect(st2.stacks['uQ5:sewer']).toMatchObject({ hex: 'uQ5', lost: true, emergence: 'stay' });

    const emEv = r2.events.find((e) => e.type === 'asl.sewer.emergence')?.payload as { dr: number; drm: number; final: number; result: string };
    expect(emEv).toMatchObject({ dr: 4, drm: 2, final: 6, result: 'stay' });

    // Advance around to German Turn 2 MPh.
    let s = r2.state;
    for (let i = 0; i < 40 && !(s.turn === 2 && s.attacker === 'ge' && s.phase === 'MPh'); i++) {
      s = act(engine, s, { type: 'endPhase' }).state;
    }
    expect({ turn: s.turn, attacker: s.attacker, phase: s.phase }).toEqual({ turn: 2, attacker: 'ge', phase: 'MPh' });

    // German stack is still lost -> rolling 5 + 1 = 6 makes them lost again!
    const r3 = act(engine, s, { type: 'sewer.enter', units: ['g'], to: 'uP7' });
    const mvEv = r3.events.find((e) => e.type === 'asl.sewer.moveDr')?.payload as { dr: number; drm: number; final: number; lost: boolean };
    expect(mvEv).toMatchObject({ dr: 5, drm: 1, final: 6, lost: true });
    expect(engine.currentDecision(r3.state)?.kind).toBe(SEWER_LOST_DECISION);
  });
});

describe('ASLRB B8.3 / B8.43–B8.45: Discovery, Combat, Morale & Leader 4TC', () => {
  it('marks discovered on Emergence dr >= 7: cannot emerge in APh, DFPh from Manhole gets x2 PBF, -2 Hazardous Movement, 0 TEM, and sewer unit can fire back in AFPh', () => {
    // Move dr = 2 (ok -> uQ5:sewer), Emergence dr = 6 (+1 enemy GO MMC in uQ5 = 7 -> discovered!).
    // DFPh fire by b (4 FP x2 PBF = 8 FP, -2 Hazardous Movement, 0 TEM): DR [6, 5] = 11 - 2 = 9 (PTC on 8 FP); g passes PTC [1, 2].
    // AFPh fire by g (4 FP x2 PBF x1/2 AFPh = 4 FP): DR [5, 6] = 11 (non-doubles, no cowering).
    const { engine, state } = makeSewerGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'b', def: 'br.457', side: 'br', hex: 'uQ5' },
      ],
      { dice: [2, 6, 6, 5, 1, 2, 5, 6] },
    );

    const r1 = act(engine, state, { type: 'sewer.enter', units: ['g'], to: 'uQ5' });
    expect(sewerState(engine.env(r1.state)).stacks['uQ5:sewer']?.emergence).toBe('discovered');
    expect(emergenceDrm(engine.env(r1.state), 'uQ5', 'ge', false).drm).toBe(1);

    // DFPh: British in uQ5 fire down at German in uQ5:sewer.
    const dfph = advanceToPhase(engine, r1.state, 'DFPh');
    const fireDown = act(engine, dfph, { type: 'fire', decl: { units: ['b'], sw: [], target: sewerLoc('uQ5') } });
    const atkDown = fireDown.events.find((e) => e.type === 'sk1.fire.attack')?.payload as {
      fp: number;
      drm: number;
      explain: { label?: string }[];
    };
    expect(atkDown.fp).toBe(8); // 4 FP * 2 PBF
    expect(atkDown.drm).toBe(-2); // -2 Hazardous Movement, 0 TEM
    expect(atkDown.explain.some((x) => x.label?.includes('Hazardous Movement'))).toBe(true);

    // AFPh: German in uQ5:sewer fires back up at British in uQ5.
    const afph = advanceToPhase(engine, fireDown.state, 'AFPh');
    const fireUp = act(engine, afph, { type: 'fire', decl: { units: ['g'], sw: [], target: 'uQ5' } });
    const atkUp = fireUp.events.find((e) => e.type === 'sk1.fire.attack')?.payload as { fp: number };
    expect(atkUp.fp).toBe(4); // 4 FP * 2 PBF * 1/2 AFPh

    // APh: cannot emerge when discovered.
    const aph = advanceToPhase(engine, fireUp.state, 'APh');
    expect(sewerEmergeIllegal(engine.env(aph), ['g'], 'ge')).toMatch(/did not permit emerging/);
  });

  it('immediately eliminates any unit that breaks or goes berserk in a Sewer Location (B8.45) and forbids Melee (B8.44)', () => {
    const { engine, state } = makeSewerGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'b', def: 'br.457', side: 'br', hex: 'uA1' },
      ],
      { dice: [2, 2] },
    );

    const r1 = act(engine, state, { type: 'sewer.enter', units: ['g'], to: 'uP7' });
    expect(locOf(r1.state, r1.state.pieces['g']!)).toBe('uP7:sewer');
    expect(engine.env(r1.state).query('cc.meleeHolds', { hex: 'uP7:sewer' }, true)).toBe(false);

    // Breaking in a Sewer Location eliminates the unit immediately.
    const r2 = act(engine, r1.state, { type: 'test.tag', id: 'g', tags: { broken: true } });
    expect(r2.state.pieces['g']!.loc.kind).toBe('eliminated');
    expect(sewerState(engine.env(r2.state)).stacks['uP7:sewer']).toBeUndefined();
  });

  it('requires a Good Order leader to pass a 4TC when the side lacks the SSR grant (B8.4)', () => {
    // No sides granted in SSR: squad alone is illegal.
    const alone = makeSewerGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' }], {
      ssr: { sides: [], manholes: ['uQ5', 'uP7'] },
    });
    expect(sewerEnterIllegal(alone.engine.env(alone.state), ['g'], 'ge', 'uP7')).toMatch(/4TC/);

    // With leader: fail 4TC (DR 3 + 2 = 5 > 4) -> leader pinned, stack stays in uP5.
    const failTc = makeSewerGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'l', def: 'ge.L91', side: 'ge', hex: 'uP5' },
      ],
      { ssr: { sides: [], manholes: ['uQ5', 'uP7'] }, dice: [3, 2] },
    );
    const rf = act(failTc.engine, failTc.state, { type: 'sewer.enter', units: ['g', 'l'], to: 'uP7' });
    expect(locOf(rf.state, rf.state.pieces['g']!)).toBe('uP5');
    expect(rf.state.pieces['l']!.tags['pinned']).toBe(true);

    // With leader: pass 4TC (DR 1 + 2 = 3 <= 4), then Move dr = 3, Emergence dr = 2 -> enters uP7:sewer!
    const passTc = makeSewerGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'l', def: 'ge.L91', side: 'ge', hex: 'uP5' },
      ],
      { ssr: { sides: [], manholes: ['uQ5', 'uP7'] }, dice: [1, 2, 3, 2] },
    );
    const rp = act(passTc.engine, passTc.state, { type: 'sewer.enter', units: ['g', 'l'], to: 'uP7' });
    expect(locOf(rp.state, rp.state.pieces['g']!)).toBe('uP7:sewer');
    expect(locOf(rp.state, rp.state.pieces['l']!)).toBe('uP7:sewer');
  });
});
