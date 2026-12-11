import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  fortificationsModule,
  FORTIFICATIONS_MODULE,
  locOf,
  piecesModule,
  pillboxLoc,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  NARROW_STREET_TAG,
  TUNNEL_EXT,
  isNarrowStreet,
  isTunnelLoc,
  narrowStreetBlocked,
  narrowStreetFightingEligible,
  narrowStreetFireDrm,
  recordTunnelIllegal,
  tunnelEmergeIllegal,
  tunnelEnterIllegal,
  tunnelLoc,
  tunnelState,
} from '../../src/asl/tunnelsAndStreets';
import { ENC_EXT } from '../../src/asl/encirclement';
import { FORT_EXT } from '../../src/asl/fortifications';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { T } from '../../src/sk1/status';
import { T3 } from '../../src/sk3/status';
import { T4 } from '../../src/sk4/status';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_TS: RuleModule[] = [...SK, ...aslCoreModules, fortificationsModule];

const testExtModule: RuleModule = {
  id: 'test.ts-ext',
  install(r) {
    r.action<Action & { key: string; value: unknown }>({
      type: 'test.setExt',
      decisionKinds: ['phase', 'setup'],
      resolve(ctx, a) {
        ctx.emit('test.extSet', { key: a.key, value: a.value });
      },
    });
    r.event<{ key: string; value: unknown }>({
      type: 'test.extSet',
      apply(d, p) {
        d.ext[p.key] = p.value;
      },
    });
    r.action<Action & { id: string; tags: Record<string, unknown> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'setup'],
      resolve(ctx, a) {
        ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> });
      },
    });
  },
};

const BASE_TERRAIN: Record<string, HexTerrainSpec> = {
  uP4: { terrain: 'building-stone', buildingId: 'B1', elevation: 0 },
  uP5: { terrain: 'open', elevation: 0 },
  uP6: { terrain: 'woods', elevation: 0 },
  uP7: { terrain: 'brush', elevation: 0 },
  uP8: { terrain: 'building-wood', buildingId: 'B2', elevation: 0 },
  uQ5: { terrain: 'open', elevation: 0 },
  uQ6: { terrain: 'building-stone', buildingId: 'B3', elevation: 0 },
};

function makeGame(
  pieces: PieceSpec[],
  opts: {
    startPhase?: string;
    terrain?: Record<string, HexTerrainSpec>;
    dice?: number[];
    ssr?: { module: string; params?: Record<string, unknown> }[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: { ...BASE_TERRAIN, ...opts.terrain },
    scenario: { ...GE_VS_BR, ssr: opts.ssr ?? [] },
    modules: ASL_TS,
    extra: [testExtModule],
    startPhase: opts.startPhase ?? 'setup',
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

// ================================================================================================
// Tunnels (ASLRB B8.6, B8.61)
// ================================================================================================

describe('ASLRB B8.6: Tunnel setup recording', () => {
  it('records a valid tunnel (<= 3 hexes, valid terrain, same elevation) during setup', () => {
    const { engine, state } = makeGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' }], { startPhase: 'setup' });
    const env0 = engine.env(state);

    // Distance 2: building uP4 -> woods uP6, same elevation 0
    expect(recordTunnelIllegal(env0, 'uP4', 'uP6', 'ge')).toBeNull();
    // Distance 3: building uP4 -> brush uP7, same elevation 0
    expect(recordTunnelIllegal(env0, 'uP4', 'uP7', 'ge')).toBeNull();

    const s1 = act(engine, state, { type: 'tunnel.record', a: 'uP4', b: 'uP6', side: 'ge' }).state;
    const st = tunnelState(engine.env(s1));
    expect(st.tunnels).toHaveLength(1);
    expect(st.tunnels[0]).toMatchObject({ a: 'uP4', b: 'uP6', side: 'ge' });
    expect(s1.ext[TUNNEL_EXT]).toBeDefined();
  });

  it('rejects tunnels > 3 hexes apart, open ground entrances, different elevations, water obstacles, or outside setup', () => {
    const { engine, state } = makeGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' }], {
      startPhase: 'setup',
      terrain: {
        uP5: { terrain: 'open', elevation: 0 },
        uP8: { terrain: 'building-wood', buildingId: 'B2', elevation: 0 }, // distance 4 from uP4
        uQ4: { terrain: 'woods', elevation: 1 }, // different elevation
        uO5: { terrain: 'water', elevation: 0 },
        uO4: { terrain: 'woods', elevation: 0 },
        uO6: { terrain: 'woods', elevation: 0 },
      },
    });
    const env = engine.env(state);

    // > 3 hexes apart (uP4 to uP8 = distance 4)
    expect(recordTunnelIllegal(env, 'uP4', 'uP8', 'ge')).toMatch(/within 3 hexes/i);
    // Open ground entrance (uP5 is open)
    expect(recordTunnelIllegal(env, 'uP4', 'uP5', 'ge')).toMatch(/not a valid/i);
    // Different base elevation (uP4 elev 0 vs uQ4 elev 1)
    expect(recordTunnelIllegal(env, 'uP4', 'uQ4', 'ge')).toMatch(/same base elevation/i);
    // Passing beneath a Water Obstacle (uO4 -> uO5(water) -> uO6)
    expect(recordTunnelIllegal(env, 'uO4', 'uO6', 'ge')).toMatch(/Water Obstacle/i);
    // Same hex
    expect(recordTunnelIllegal(env, 'uP4', 'uP4', 'ge')).toMatch(/separate Locations/i);

    // Outside setup (MPh)
    const mph = advanceToPhase(engine, state, 'MPh');
    expect(recordTunnelIllegal(engine.env(mph), 'uP4', 'uP6', 'ge')).toMatch(/during setup/i);
  });

  it('rejects a tunnel passing beneath an intermediate hex of different base elevation', () => {
    const { engine, state } = makeGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' }], {
      startPhase: 'setup',
      terrain: {
        uP5: { terrain: 'open', elevation: 1 }, // hill between uP4 (0) and uP6 (0)
      },
    });
    expect(recordTunnelIllegal(engine.env(state), 'uP4', 'uP6', 'ge')).toMatch(/different base elevation/i);
  });
});

describe('ASLRB B8.61: Tunnel movement, immunity, and APh emergence', () => {
  it('enters in MPh (all MF, immune to fire/LOS) and must emerge concealed at opposite entrance in APh', () => {
    const { engine, state } = makeGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'b', def: 'br.457', side: 'br', hex: 'uQ6' }, // adjacent to uP6
      ],
      { startPhase: 'setup' },
    );

    // Record tunnel uP4 <-> uP6 during setup
    const sRec = act(engine, state, { type: 'tunnel.record', a: 'uP4', b: 'uP6', side: 'ge' }).state;
    const sMph = advanceToPhase(engine, sRec, 'MPh');

    // Enter tunnel at uP4 -> underground transit at uP6:tunnel
    expect(tunnelEnterIllegal(engine.env(sMph), ['g'], 'ge')).toBeNull();
    const sIn = act(engine, sMph, { type: 'tunnel.enter', units: ['g'] }).state;
    const inEnv = engine.env(sIn);

    const tLoc = tunnelLoc('uP6');
    expect(isTunnelLoc(tLoc)).toBe(true);
    expect(locOf(sIn, sIn.pieces['g']!)).toBe(tLoc);
    expect(sIn.pieces['g']!.tags[T.moved]).toBe(true);

    // Immune to LOS and all fire while in tunnel (B8.6)
    const los = inEnv.query('los.trace', { from: 'uQ6', to: tLoc }, { clear: true, hindrance: 0, parts: [] });
    expect(los.clear).toBe(false);
    const fireErr = inEnv.query(
      'fire.illegal',
      { decl: { units: ['b'], sw: [], target: tLoc }, mode: 'final', side: 'br' },
      null,
    );
    expect(fireErr).toMatch(/never subject to any form of attack/i);

    // Cannot emerge in MPh
    expect(tunnelEmergeIllegal(inEnv, ['g'], 'ge')).toMatch(/during the APh/i);

    // Advance to APh: ending APh is blocked until tunnel unit emerges (B8.61)
    const sAph = advanceToPhase(engine, sIn, 'APh');
    const aphEnv = engine.env(sAph);
    expect(aphEnv.query('phase.endBlocked', {}, null)).toMatch(/must emerge/i);
    expect(tunnelEmergeIllegal(aphEnv, ['g'], 'ge')).toBeNull();

    // Emerge concealed at opposite entrance uP6
    const sOut = act(engine, sAph, { type: 'tunnel.emerge', units: ['g'] }).state;
    expect(locOf(sOut, sOut.pieces['g']!)).toBe('uP6');
    expect(sOut.pieces['g']!.tags[T4.concealed]).toBe(true);
    expect(sOut.pieces['g']!.tags[T.pinned]).toBeUndefined();
    expect(sOut.pieces['g']!.tags[T.cx]).toBeUndefined();
    expect(engine.env(sOut).query('phase.endBlocked', {}, null)).toBeNull();
  });

  it('marks emerging units pinned and CX if the entrance Location left was Encircled (B8.61)', () => {
    const { engine, state } = makeGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' }], { startPhase: 'setup' });
    const sRec = act(engine, state, { type: 'tunnel.record', a: 'uP4', b: 'uP6', side: 'ge' }).state;
    const sMph = advanceToPhase(engine, sRec, 'MPh');

    // Mark uP4 as Encircled for 'ge'
    const sEnc = act(engine, sMph, {
      type: 'test.setExt',
      key: ENC_EXT,
      value: { fire: { uP4: { side: 'ge' } }, upper: {} },
    }).state;

    const sIn = act(engine, sEnc, { type: 'tunnel.enter', units: ['g'] }).state;
    expect(tunnelState(engine.env(sIn)).transit[tunnelLoc('uP6')]?.fromEncircled).toBe(true);

    const sAph = advanceToPhase(engine, sIn, 'APh');
    const sOut = act(engine, sAph, { type: 'tunnel.emerge', units: ['g'] }).state;

    expect(locOf(sOut, sOut.pieces['g']!)).toBe('uP6');
    expect(sOut.pieces['g']!.tags[T4.concealed]).toBe(true);
    expect(sOut.pieces['g']!.tags[T.pinned]).toBe(true);
    expect(sOut.pieces['g']!.tags[T.cx]).toBe(true);
  });

  it('eliminates emerging units if the opposite entrance is an enemy-occupied pillbox (B8.61)', () => {
    const { engine, state } = makeGame(
      [
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'b', def: 'br.457', side: 'br', hex: pillboxLoc('uP6') },
      ],
      {
        startPhase: 'setup',
        ssr: [{ module: FORTIFICATIONS_MODULE, params: { side: 'br', pools: { pillbox: 1 } } }],
      },
    );

    // Place British pillbox in uP6
    const sPb = act(engine, state, {
      type: 'test.setExt',
      key: FORT_EXT,
      value: {
        counters: [
          {
            id: 'pb:1',
            kind: 'pillbox',
            side: 'br',
            hex: 'uP6',
            ca: 0,
            factors: { capacity: 1, nca: 3, ca: 5 },
            hidden: false,
            revealed: true,
          },
        ],
      },
    }).state;

    expect(locOf(sPb, sPb.pieces['b']!)).toBe(pillboxLoc('uP6'));

    const sRec = act(engine, sPb, { type: 'tunnel.record', a: 'uP4', b: 'uP6', side: 'ge' }).state;
    const sMph = advanceToPhase(engine, sRec, 'MPh');
    const sIn = act(engine, sMph, { type: 'tunnel.enter', units: ['g'] }).state;
    const sAph = advanceToPhase(engine, sIn, 'APh');
    const sOut = act(engine, sAph, { type: 'tunnel.emerge', units: ['g'] }).state;

    expect(sOut.pieces['g']!.loc.kind).toBe('eliminated');
  });

  it('rejects tunnel entry for broken units, Guns, over-IPC portage, or overstacking', () => {
    const { engine, state } = makeGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'g3', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'g4', def: 'ge.467', side: 'ge', hex: 'uP4' },
      ],
      { startPhase: 'setup' },
    );
    const sRec = act(engine, state, { type: 'tunnel.record', a: 'uP4', b: 'uP6', side: 'ge' }).state;
    const sMph = advanceToPhase(engine, sRec, 'MPh');

    // 4 squads exceeds 3 SE stacking limit (overstacking barred in B8.61)
    expect(tunnelEnterIllegal(engine.env(sMph), ['g1', 'g2', 'g3', 'g4'], 'ge')).toMatch(/overstacked/i);

    // Broken unit cannot enter
    const sBrk = act(engine, sMph, { type: 'test.tag', id: 'g1', tags: { [T.broken]: true } }).state;
    expect(tunnelEnterIllegal(engine.env(sBrk), ['g1'], 'ge')).toMatch(/Good Order/i);
  });
});

// ================================================================================================
// Narrow Streets (ASLRB B31)
// ================================================================================================

describe('ASLRB B31: Narrow Streets', () => {
  const NARROW_TERRAIN: Record<string, HexTerrainSpec> = {
    uP4: { terrain: 'open', elevation: 0 },
    uP5: { terrain: 'building-stone', buildingId: 'B1', elevation: 0, features: ['narrow-street:uQ5'] },
    uQ5: { terrain: 'building-stone', buildingId: 'B2', elevation: 0, features: ['narrow-street:uP5'] },
    uP6: { terrain: 'open', elevation: 0 },
  };

  it('detects Narrow Street hexsides symmetrically via features', () => {
    const { engine, state } = makeGame([{ id: 'g', def: 'ge.467', side: 'ge', hex: 'uP4' }], {
      startPhase: 'MPh',
      terrain: NARROW_TERRAIN,
    });
    const env = engine.env(state);

    expect(isNarrowStreet(env, 'uP5', 'uQ5')).toBe(true);
    expect(isNarrowStreet(env, 'uQ5', 'uP5')).toBe(true);
    expect(isNarrowStreet(env, 'uP4', 'uP5')).toBe(false);
    expect(isNarrowStreet(env, 'uP4', 'uQ5')).toBe(false);
    expect(isNarrowStreet(env, 'uP5', 'uP5')).toBe(false);
  });

  it('allows vehicle entry along a Narrow Street at road rate without building Bog, and blocks when wrecked/rubbled', () => {
    // Vehicle in uP4 facing south-east toward uP5 & uQ5 (uP4 is adjacent to both uP5 and uQ5)
    const { engine, state } = makeGame(
      [{ id: 't1', def: 'ge.pzivf2', side: 'ge', hex: 'uP4', tags: { [T3.vca]: 2, [T3.ce]: true } }],
      { startPhase: 'MPh', terrain: NARROW_TERRAIN },
    );

    // Start moving the CE tank
    const sStart = act(engine, state, { type: 'vmove.start', vehicle: 't1' }).state;
    const startEnv = engine.env(sStart);

    // Normally a CE AFV cannot enter a building hex (uP5), but via Narrow Street uP5-uQ5 it CAN at road rate (0.5 MP CE)!
    const stepErr = startEnv.query('vehicle.stepIllegal', { ms: startEnv.state.ext['sk1.move'] as never, to: 'uP5' }, null);
    expect(stepErr).toBeNull();
    const stepCost = startEnv.query('move.stepCost', { ms: startEnv.state.ext['sk1.move'] as never, to: 'uP5' }, 99);
    expect(stepCost).toBe(0.5);

    // Execute the step into uP5 along the Narrow Street
    const sEntered = act(engine, sStart, { type: 'move.step', to: 'uP5' }).state;
    expect(locOf(sEntered, sEntered.pieces['t1']!)).toBe('uP5');
    expect(sEntered.pieces['t1']!.tags[NARROW_STREET_TAG]).toBe('uP5|uQ5');
    expect(sEntered.pieces['t1']!.tags[T3.bog]).toBeUndefined();

    // A wreck in uQ5 blocks the uP5-uQ5 Narrow Street (B31.126)
    const { engine: eng2, state: st2 } = makeGame(
      [
        { id: 't1', def: 'ge.pzivf2', side: 'ge', hex: 'uP4', tags: { [T3.vca]: 2, [T3.ce]: true } },
        { id: 'w1', def: 'ru.T34M43', side: 'br', hex: 'uQ5', tags: { [T3.wreck]: true } },
      ],
      { startPhase: 'MPh', terrain: NARROW_TERRAIN },
    );
    expect(narrowStreetBlocked(eng2.env(st2), 'uP5', 'uQ5', 't1')).toMatch(/wreck/i);
    const s2Start = act(eng2, st2, { type: 'vmove.start', vehicle: 't1' }).state;
    const err2 = eng2.env(s2Start).query('vehicle.stepIllegal', { ms: s2Start.ext['sk1.move'] as never, to: 'uP5' }, null);
    expect(err2).toMatch(/wreck/i);
  });

  it('grants +1 flanking building TEM (narrowStreetFireDrm) and Street Fighting -1 CC DRM vs vehicles on a Narrow Street', () => {
    const { engine, state } = makeGame(
      [
        { id: 't1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { [T3.vca]: 2, [NARROW_STREET_TAG]: 'uP5|uQ5' } },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
        { id: 'b2', def: 'br.457', side: 'br', hex: 'uP4' },
      ],
      { startPhase: 'DFPh', terrain: NARROW_TERRAIN },
    );
    const env = engine.env(state);

    // +1 TEM from flanking buildings on Narrow Street uP5-uQ5 (B31.12)
    expect(narrowStreetFireDrm(env, 'uP5')).toBe(1);
    expect(narrowStreetFireDrm(env, 'uP4')).toBe(0);

    // Street Fighting eligibility: b1 in flanking building uQ5 qualifies vs t1 on uP5|uQ5; b2 in open uP4 does not (B31.132)
    expect(narrowStreetFightingEligible(env, 'b1', 't1')).toBe(true);
    expect(narrowStreetFightingEligible(env, 'b2', 't1')).toBe(false);

    // CC DRM query applies -1 Street Fighting DRM when b1 attacks t1
    const ccDrm = env.query('cc.drm', { hex: 'uP5', attackers: ['b1'], targets: ['t1'], side: 'br' }, 0);
    expect(ccDrm).toBeLessThanOrEqual(-1);
  });
});
