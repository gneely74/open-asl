import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type HexTerrainSpec } from '../../src';
import {
  BEACHED_TAG,
  RAMP_DOWN_TAG,
  SEABORNE_ASSAULT_EXT,
  aslSeaborneAssaultModule,
  beachTerrainInfo,
  beachZoneAt,
  canFireWhileWading,
  hasSeaWall,
  hasTetrahedra,
  isBeached,
  isLandingCraft,
  isRampDown,
  isWadingInfantry,
  landingCraftKindOf,
  lcBeachIllegal,
  lcPassengersCanUnload,
  lcPassengersFrontArmored,
  lcRampIllegal,
  lcSwampingCheck,
  navalObaFp,
  navalObaIllegal,
  seaborneState,
  wadingMfCost,
  type LcBeachedEvent,
  type LcRampEvent,
  type NavalObaFiredEvent,
  type SeaborneSsrParams,
} from '../../src/asl/seaborneAssault';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const DEFAULT_BEACH_TERRAIN: Record<string, HexTerrainSpec> = {
  uP3: { terrain: 'deep-ocean' },
  uP4: { terrain: 'shallow-ocean', features: ['tetrahedra'] },
  uP5: { terrain: 'hard-sand' },
  uP6: { terrain: 'soft-sand', features: ['seawall'] },
  uP7: { terrain: 'hinterland' },
  uQ4: { terrain: 'shallow-ocean' },
  uQ5: { terrain: 'hard-sand' },
  uQ6: { terrain: 'soft-sand' },
  uQ7: { terrain: 'hinterland' },
};

function makeSeaborneGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
    ssrParams?: SeaborneSsrParams;
  } = {},
) {
  const ssr = opts.ssrParams
    ? [{ module: SEABORNE_ASSAULT_EXT, params: opts.ssrParams as unknown as Record<string, unknown> }]
    : undefined;
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? DEFAULT_BEACH_TERRAIN,
    scenario: { ...GE_VS_BR, ...(ssr ? { ssr } : {}) },
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

describe('ASLRB G12–G14: Landing Craft, Beaches & Seaborne Assaults', () => {
  it('toggles Landing Craft ramp (lc.ramp) and enforces passenger unloading and front armor protection (G12.4)', () => {
    const { engine, state: s0 } = makeSeaborneGame([
      {
        id: 'lc1',
        def: 'ge.truck',
        side: 'ge',
        hex: 'uP4',
        tags: { lcKind: 'lcvp', [BEACHED_TAG]: true },
      },
    ]);

    const env0 = engine.env(s0);
    expect(isLandingCraft(env0, 'lc1')).toBe(true);
    expect(landingCraftKindOf(env0, env0.state.pieces['lc1']!)).toBe('lcvp');
    expect(isBeached(env0.state.pieces['lc1']!)).toBe(true);
    expect(isRampDown(env0.state.pieces['lc1']!)).toBe(false);
    // Ramp up: passengers cannot unload, retain front armor protection
    expect(lcPassengersCanUnload(env0.state.pieces['lc1']!)).toBe(false);
    expect(lcPassengersFrontArmored(env0.state.pieces['lc1']!)).toBe(true);

    // Lower ramp in MPh
    const t1 = act(engine, s0, { type: 'lc.ramp', side: 'ge', craft: 'lc1', down: true });
    const rampEv = t1.events.find((e) => e.type === 'asl.lc.ramp')?.payload as LcRampEvent | undefined;
    expect(rampEv).toEqual({
      craft: 'lc1',
      down: true,
      hex: 'uP4',
      frontArmorLost: true,
      passengersCanUnload: true,
    });

    const env1 = engine.env(t1.state);
    const lcAfterDrop = env1.state.pieces['lc1']!;
    expect(lcAfterDrop.tags[RAMP_DOWN_TAG]).toBe(true);
    expect(isRampDown(lcAfterDrop)).toBe(true);
    expect(lcPassengersCanUnload(lcAfterDrop)).toBe(true);
    expect(lcPassengersFrontArmored(lcAfterDrop)).toBe(false);
    expect(seaborneState(env1).rampDown['lc1']).toBe(true);

    // Raise ramp in MPh: restores front armor protection, blocks unloading
    const t2 = act(engine, t1.state, { type: 'lc.ramp', side: 'ge', craft: 'lc1', down: false });
    const env2 = engine.env(t2.state);
    const lcAfterRaise = env2.state.pieces['lc1']!;
    expect(isRampDown(lcAfterRaise)).toBe(false);
    expect(lcPassengersCanUnload(lcAfterRaise)).toBe(false);
    expect(lcPassengersFrontArmored(lcAfterRaise)).toBe(true);
    expect(seaborneState(env2).rampDown['lc1']).toBeUndefined();
    expect(seaborneState(env2).rampEvents).toHaveLength(2);
  });

  it('handles Landing Craft beaching, unbeaching (lc.beach), and surf swamping checks (G12.6, G13.441)', () => {
    const { engine, state: s0 } = makeSeaborneGame([
      { id: 'lc1', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { lcKind: 'lcm' } },
    ]);

    expect(isBeached(s0.pieces['lc1']!)).toBe(false);

    // Beach in Shallow Ocean hex uP4
    const t1 = act(engine, s0, { type: 'lc.beach', side: 'ge', craft: 'lc1', beached: true });
    const beachedEv = t1.events.find((e) => e.type === 'asl.lc.beached')?.payload as LcBeachedEvent | undefined;
    expect(beachedEv).toEqual({
      craft: 'lc1',
      beached: true,
      hex: 'uP4',
      zone: 'shallowOcean',
    });
    expect(isBeached(t1.state.pieces['lc1']!)).toBe(true);
    expect(seaborneState(engine.env(t1.state)).beached['lc1']).toBe(true);

    // Drop ramp while beached, then unbeach -> ramp automatically raises (G12.41)
    const t2 = act(engine, t1.state, { type: 'lc.ramp', side: 'ge', craft: 'lc1', down: true });
    expect(isRampDown(t2.state.pieces['lc1']!)).toBe(true);

    const t3 = act(engine, t2.state, { type: 'lc.beach', side: 'ge', craft: 'lc1', beached: false });
    const unbeachEv = t3.events.find((e) => e.type === 'asl.lc.beached')?.payload as LcBeachedEvent | undefined;
    expect(unbeachEv?.beached).toBe(false);
    expect(isBeached(t3.state.pieces['lc1']!)).toBe(false);
    expect(isRampDown(t3.state.pieces['lc1']!)).toBe(false);

    // Heavy surf unbeaching DR: DR >= 9 fails unbeaching, DR <= 8 succeeds
    const { engine: heavyEng, state: hs0 } = makeSeaborneGame(
      [{ id: 'lc2', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { lcKind: 'lca', [BEACHED_TAG]: true } }],
      { ssrParams: { surfLevel: 'heavy' }, dice: [5, 5, 3, 4] },
    );
    const ht1 = act(heavyEng, hs0, { type: 'lc.beach', side: 'ge', craft: 'lc2', beached: false });
    const failPayload = ht1.events.find((e) => e.type === 'asl.lc.beached')?.payload as LcBeachedEvent;
    expect(failPayload.unbeachDr).toBe(10);
    expect(failPayload.unbeachFailed).toBe(true);
    expect(isBeached(ht1.state.pieces['lc2']!)).toBe(true);

    const ht2 = act(heavyEng, ht1.state, { type: 'lc.beach', side: 'ge', craft: 'lc2', beached: false });
    const okPayload = ht2.events.find((e) => e.type === 'asl.lc.beached')?.payload as LcBeachedEvent;
    expect(okPayload.unbeachDr).toBe(7);
    expect(okPayload.unbeachFailed).toBe(false);
    expect(isBeached(ht2.state.pieces['lc2']!)).toBe(false);

    // Swamping checks across surf levels
    expect(lcSwampingCheck(12, 'none').swamped).toBe(false);
    expect(lcSwampingCheck(11, 'mild').swamped).toBe(false);
    expect(lcSwampingCheck(12, 'mild').swamped).toBe(true);
    expect(lcSwampingCheck(11, 'moderate').swamped).toBe(true);
    expect(lcSwampingCheck(9, 'heavy').swamped).toBe(false);
    const swampedHeavy = lcSwampingCheck(12, 'heavy');
    expect(swampedHeavy.swamped).toBe(true);
    expect(swampedHeavy.sunkInDeepOcean).toBe(true);
    expect(swampedHeavy.fastAgroundInShallowOcean).toBe(true);
  });

  it('classifies Beach zones and reports terrain info, Sea Wall +2 TEM, and Tetrahedra obstacles (G13)', () => {
    const { engine, state } = makeSeaborneGame([
      { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    expect(beachZoneAt(env, 'uP3')).toBe('deepOcean');
    expect(beachZoneAt(env, 'uP4')).toBe('shallowOcean');
    expect(beachZoneAt(env, 'uP5')).toBe('hardSand');
    expect(beachZoneAt(env, 'uP6')).toBe('softSand');
    expect(beachZoneAt(env, 'uP7')).toBe('hinterland');

    const deep = beachTerrainInfo('deepOcean');
    expect(deep.wadingAllowed).toBe(false);
    expect(deep.infantryMf).toBe(Infinity);

    const shallow = beachTerrainInfo('shallowOcean');
    expect(shallow.wadingAllowed).toBe(true);
    expect(shallow.infantryMf).toBe(2);
    expect(shallow.wadingFireDrm).toBe(-1);
    expect(shallow.wadingMovingFireDrm).toBe(-2);
    expect(shallow.allowsTetrahedra).toBe(true);

    const soft = beachTerrainInfo('softSand');
    expect(soft.extraMf).toBe(1);
    expect(soft.infantryMf).toBe(2);
    expect(soft.vehicleBog).toBe(true);

    const hard = beachTerrainInfo('hardSand');
    expect(hard.infantryMf).toBe(1);
    expect(hard.vehicleBog).toBe(false);

    const hinter = beachTerrainInfo('hinterland');
    expect(hinter.elevationDelta).toBe(1);
    expect(hinter.seaWallTem).toBe(2);

    // Sea Wall (+2 TEM) and Tetrahedra features on map
    expect(hasSeaWall(env, 'uP6')).toBe(true);
    expect(hasSeaWall(env, 'uP5')).toBe(false);
    expect(env.query('hex.tem', { hex: 'uP6' }, 0)).toBe(2);
    expect(hasTetrahedra(env, 'uP4')).toBe(true);
    expect(hasTetrahedra(env, 'uP5')).toBe(false);
  });

  it('enforces Wading MF costs and firing restrictions in Shallow Ocean (G14.2)', () => {
    const { engine, state } = makeSeaborneGame([
      { id: 'wader', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'beachedSq', def: 'ge.467', side: 'ge', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    expect(wadingMfCost(env, 'uP3')).toBe(Infinity);
    expect(wadingMfCost(env, 'uP4')).toBe(2);
    expect(wadingMfCost(env, 'uP5')).toBe(1);
    expect(wadingMfCost(env, 'uP6')).toBe(2);
    expect(wadingMfCost(env, 'uP7')).toBe(1);

    // move.cost query reflects wading / beach MF costs
    expect(env.query('move.cost', { unit: 'wader', from: 'uP4', to: 'uP3', viaRoad: false }, 1)).toBe(Infinity);
    expect(env.query('move.cost', { unit: 'beachedSq', from: 'uP5', to: 'uP4', viaRoad: false }, 1)).toBe(2);
    expect(env.query('move.cost', { unit: 'beachedSq', from: 'uP5', to: 'uP6', viaRoad: false }, 1)).toBe(2);

    // Wading infantry in Shallow Ocean cannot fire; infantry on Hard Sand can fire
    expect(isWadingInfantry(env, 'wader')).toBe(true);
    expect(canFireWhileWading(env, 'wader')).toBe(false);
    expect(isWadingInfantry(env, 'beachedSq')).toBe(false);
    expect(canFireWhileWading(env, 'beachedSq')).toBe(true);
  });

  it('resolves Naval OBA fire (navalOba.fire) with high-caliber FP, SFCP observer, and no radio malfunction (G14.6)', () => {
    expect(navalObaFp(127)).toBe(24);
    expect(navalObaFp(152)).toBe(30);
    expect(navalObaFp(203)).toBe(36);

    const { engine, state: s0 } = makeSeaborneGame(
      [
        { id: 'sfcp', def: 'ge.228c', side: 'ge', hex: 'uP5' },
        { id: 'def1', def: 'br.457', side: 'br', hex: 'uP7' },
      ],
      {
        startPhase: 'PFPh',
        ssrParams: {
          navalObaModules: [{ id: 'dd-127', side: 'ge', caliber: 127, sfcpId: 'sfcp' }],
        },
      },
    );

    expect(navalObaIllegal(engine.env(s0), 'dd-127', 'uP7', 'ge')).toBeNull();

    const t1 = act(engine, s0, {
      type: 'navalOba.fire',
      side: 'ge',
      moduleId: 'dd-127',
      targetHex: 'uP7',
    });
    const fired = t1.events.find((e) => e.type === 'asl.navalOba.fired')?.payload as NavalObaFiredEvent | undefined;
    expect(fired).toBeDefined();
    expect(fired?.caliber).toBe(127);
    expect(fired?.fp).toBe(24);
    expect(fired?.targetHex).toBe('uP7');
    expect(fired?.sfcpId).toBe('sfcp');
    expect(fired?.radioMalfunctionImmune).toBe(true);
    expect(fired?.blastHexes).toContain('uP7');
    expect(seaborneState(engine.env(t1.state)).navalObaEvents).toHaveLength(1);

    // Cannot fire the same Naval OBA module twice in the same phase
    expect(navalObaIllegal(engine.env(t1.state), 'dd-127', 'uQ7', 'ge')).toMatch(/already fired/i);
  });

  it('rejects illegal Landing Craft ramp, beaching, and Naval OBA actions', () => {
    const { engine, state } = makeSeaborneGame(
      [
        { id: 'lcDeep', def: 'ge.truck', side: 'ge', hex: 'uP3', tags: { lcKind: 'lvt' } },
        {
          id: 'lcImmob',
          def: 'ge.truck',
          side: 'ge',
          hex: 'uP4',
          tags: { lcKind: 'lcvp', [BEACHED_TAG]: true, immobilized: true },
        },
        { id: 'inf1', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'sfcpBroken', def: 'ge.228c', side: 'ge', hex: 'uP5', tags: { broken: true } },
      ],
      {
        startPhase: 'MPh',
        ssrParams: {
          navalObaModules: [{ id: 'ca-203', side: 'ge', caliber: 203, sfcpId: 'sfcpBroken' }],
        },
      },
    );
    const env = engine.env(state);

    // Cannot lower ramp when not Beached
    expect(lcRampIllegal(env, 'lcDeep', true, 'ge')).toMatch(/Beached/i);
    // Non-LC cannot operate ramp
    expect(lcRampIllegal(env, 'inf1', true, 'ge')).toMatch(/not a Landing Craft/i);
    // Non-attacker cannot operate ramp
    expect(lcRampIllegal(env, 'lcImmob', true, 'br')).toMatch(/ATTACKER/i);

    // Cannot beach in Deep Ocean
    expect(lcBeachIllegal(env, 'lcDeep', true, 'ge')).toMatch(/Shallow Ocean or Beach/i);
    // Cannot unbeach while immobilized
    expect(lcBeachIllegal(env, 'lcImmob', false, 'ge')).toMatch(/immobilized/i);
    // Naval OBA illegal in MPh
    expect(navalObaIllegal(env, 'ca-203', 'uP7', 'ge')).toMatch(/PFPh or DFPh/i);

    // Naval OBA illegal in PFPh when SFCP is broken
    const { engine: pfEng, state: pfState } = makeSeaborneGame(
      [{ id: 'sfcpBroken', def: 'ge.228c', side: 'ge', hex: 'uP5', tags: { broken: true } }],
      {
        startPhase: 'PFPh',
        ssrParams: {
          navalObaModules: [{ id: 'ca-203', side: 'ge', caliber: 203, sfcpId: 'sfcpBroken' }],
        },
      },
    );
    expect(navalObaIllegal(pfEng.env(pfState), 'ca-203', 'uP7', 'ge')).toMatch(/Good Order/i);
    // Unknown module refused
    expect(navalObaIllegal(pfEng.env(pfState), 'unknown-mod', 'uP7', 'ge')).toMatch(/Unknown Naval OBA/i);
  });
});
