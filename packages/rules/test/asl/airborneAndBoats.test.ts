import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  AIRBORNE_BOATS_EXT,
  airborneBoatsState,
  aslAirborneBoatsModule,
  boatBeachIllegal,
  boatCapacity,
  boatLoadIllegal,
  boatPassengers,
  boatSwampedByDr,
  boatUnloadIllegal,
  gliderCrashOutcome,
  gliderLandIllegal,
  gliderLandingDrift,
  isBoatBeached,
  paradropDriftHexes,
  paradropIllegal,
  paradropLandingOutcome,
  type BoatEvent,
  type GliderLandEvent,
  type ParadropEvent,
} from '../../src/asl/airborneAndBoats';
import { WIND_EXT } from '../../src/asl/wind';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeAirborneBoatsGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
    hexMarkers?: Record<string, Record<string, unknown>>;
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uP4: { terrain: 'open' },
      uP5: { terrain: 'river' },
      uP6: { terrain: 'river' },
      uQ4: { terrain: 'open' },
      uQ5: { terrain: 'woods' },
      uQ6: { terrain: 'building-stone' },
      uR4: { terrain: 'open' },
      uR5: { terrain: 'open' },
      uR6: { terrain: 'marsh' },
      uS4: { terrain: 'open' },
      uS5: { terrain: 'open' },
    },
    scenario: GE_VS_BR,
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
    ...(opts.hexMarkers ? { hexMarkers: opts.hexMarkers } : {}),
  });
}

describe('ASLRB E5: Boats — capacity, loading, unloading, beaching & swamping', () => {
  it('enforces Assault Boat capacity (1 squad + 1 SMC + 5 PP) and supports load/unload lifecycle', () => {
    const cap = boatCapacity('assaultBoat');
    expect(cap).toEqual({
      kind: 'assaultBoat',
      pp: 15,
      maxSquads: 1,
      maxSmc: 1,
      extraSwPp: 5,
      mp: 4,
    });
    expect(boatCapacity('smallBoat').pp).toBe(10);
    expect(boatCapacity('raft').pp).toBe(7);

    const { engine, state: s0 } = makeAirborneBoatsGame([
      { id: 'b1', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { boatKind: 'assaultBoat' } },
      { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP4' },
      { id: 'ldr1', def: 'ge.L91', side: 'ge', hex: 'uP4' },
      { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'uP4' },
    ]);

    // Load 1st squad (10 PP)
    const r1 = act(engine, s0, { type: 'boat.load', unit: 'sq1', boat: 'b1' });
    expect(r1.events.some((e) => e.type === 'asl.boat.loaded')).toBe(true);
    expect(boatPassengers(engine.env(r1.state), 'b1')).toEqual(['sq1']);

    // Load 1 SMC (free within maxSmc: 1)
    const r2 = act(engine, r1.state, { type: 'boat.load', unit: 'ldr1', boat: 'b1' });
    expect(boatPassengers(engine.env(r2.state), 'b1')).toEqual(['ldr1', 'sq1']);

    // Attempting to load a 2nd squad (10 + 10 = 20 PP > 15 PP) is illegal
    expect(boatLoadIllegal(engine.env(r2.state), 'sq2', 'b1', 'ge')).toMatch(/capacity/i);

    // Unload squad from boat
    const r3 = act(engine, r2.state, { type: 'boat.unload', unit: 'sq1' });
    expect(r3.events.some((e) => e.type === 'asl.boat.unloaded')).toBe(true);
    expect(boatPassengers(engine.env(r3.state), 'b1')).toEqual(['ldr1']);
    const st = airborneBoatsState(engine.env(r3.state));
    expect(st.boatEvents).toHaveLength(3);
    expect((st.boatEvents[2] as BoatEvent).kind).toBe('unloaded');
  });

  it('requires beaching in Water Obstacles to load/unload, supports beach/unbeach, and evaluates swamping dr', () => {
    const { engine, state: s0 } = makeAirborneBoatsGame([
      { id: 'b1', def: 'ge.truck', side: 'ge', hex: 'uP5', tags: { boatKind: 'assaultBoat' } }, // in river adjacent to uP4 (open)
      { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP4' }, // on shore
    ]);

    // Un-beached boat in river cannot load Passengers
    expect(boatLoadIllegal(engine.env(s0), 'sq1', 'b1', 'ge')).toMatch(/Beached/i);

    // Beach the boat along the shore hexside
    const r1 = act(engine, s0, { type: 'boat.beach', boat: 'b1', beached: true });
    expect(isBoatBeached(engine.env(r1.state), 'b1')).toBe(true);
    expect(r1.events.some((e) => e.type === 'asl.boat.beached')).toBe(true);

    // Now shore unit can load into the Beached boat
    const r2 = act(engine, r1.state, { type: 'boat.load', unit: 'sq1', boat: 'b1' });
    expect(boatPassengers(engine.env(r2.state), 'b1')).toEqual(['sq1']);
    expect(r2.state.pieces['sq1']!.loc).toEqual({ kind: 'hex', hex: 'uP5' });

    // Un-beach the boat into the river
    const r3 = act(engine, r2.state, { type: 'boat.beach', boat: 'b1', beached: false });
    expect(isBoatBeached(engine.env(r3.state), 'b1')).toBe(false);

    // Cannot unload while un-beached in a Water Obstacle
    expect(boatUnloadIllegal(engine.env(r3.state), 'sq1', 'ge')).toMatch(/Beached/i);

    // Swamping dr helper (E5.5, E5.53): normal fire <= 2, heavy fire <= 4
    expect(boatSwampedByDr(1, false)).toBe(true);
    expect(boatSwampedByDr(2, false)).toBe(true);
    expect(boatSwampedByDr(3, false)).toBe(false);
    expect(boatSwampedByDr(4, true)).toBe(true);
    expect(boatSwampedByDr(5, true)).toBe(false);
  });
});

describe('ASLRB E8: Gliders — landing drift & crash outcomes', () => {
  it('computes glider landing drift and resolves a safe Open Ground landing via glider.land', () => {
    expect(gliderLandingDrift(1, 0)).toEqual({ hexes: 0, dir: 0 });
    expect(gliderLandingDrift(3, 7)).toEqual({ hexes: 2, dir: 1 });

    // Forced dice: drift dr = 1 (0 hexes drift, lands on uR4 open), crash dr = 3 (3 + 0 = 3 <= 6 -> safe)
    const { engine, state: s0 } = makeAirborneBoatsGame(
      [{ id: 'gl1', def: 'ge.truck', side: 'ge', tags: { glider: true } }],
      { dice: [1, 3] },
    );

    const res = act(engine, s0, { type: 'glider.land', glider: 'gl1', targetHex: 'uR4' });
    expect(res.state.pieces['gl1']!.loc).toEqual({ kind: 'hex', hex: 'uR4' });
    expect(res.state.pieces['gl1']!.tags['gliderLanded']).toBe(true);
    expect(res.state.pieces['gl1']!.tags['wreck']).toBeUndefined();

    const st = airborneBoatsState(engine.env(res.state));
    expect(st.gliderLandings).toHaveLength(1);
    const ev: GliderLandEvent = st.gliderLandings[0]!;
    expect(ev.landingHex).toBe('uR4');
    expect(ev.outcome).toBe('safe');
    expect(ev.passengerNmc).toBe(false);
    expect(ev.passengerCr).toBe(false);
    expect(ev.eliminated).toBe(false);
  });

  it('triggers Damaged (CR/NMC) and Eliminated crash outcomes in Woods and Water Obstacles', () => {
    const { engine, state: s0 } = makeAirborneBoatsGame(
      [
        { id: 'gl1', def: 'ge.truck', side: 'ge', tags: { glider: true } },
        { id: 'gl2', def: 'ge.truck', side: 'ge', tags: { glider: true } },
      ],
      // gl1: drift dr = 1 (lands on uQ5 woods), crash dr = 4 (+3 woods = 7 -> damaged CR/NMC)
      // gl2: drift dr = 1 (lands on uQ5 woods), crash dr = 5 (+3 woods = 8 -> eliminated)
      { dice: [1, 4, 1, 5] },
    );
    const env0 = engine.env(s0);

    // Pure helper checks across Open Ground, Woods, Building, and Water
    expect(gliderCrashOutcome(env0, 'uR4', 5).outcome).toBe('safe');
    expect(gliderCrashOutcome(env0, 'uQ5', 4)).toMatchObject({
      outcome: 'damaged',
      terrainDrm: 3,
      finalDr: 7,
      passengerNmc: true,
      passengerCr: true,
      eliminated: false,
    });
    expect(gliderCrashOutcome(env0, 'uQ6', 5)).toMatchObject({
      outcome: 'eliminated',
      terrainDrm: 3,
      finalDr: 8,
      eliminated: true,
    });
    expect(gliderCrashOutcome(env0, 'uP5', 1).outcome).toBe('eliminated');

    // Execute glider.land in Woods -> Damaged
    const r1 = act(engine, s0, { type: 'glider.land', glider: 'gl1', targetHex: 'uQ5' });
    expect(r1.state.pieces['gl1']!.tags['gliderDamaged']).toBe(true);
    expect(airborneBoatsState(engine.env(r1.state)).gliderLandings[0]!.outcome).toBe('damaged');

    // Execute glider.land in Woods -> Eliminated (wreck)
    const r2 = act(engine, r1.state, { type: 'glider.land', glider: 'gl2', targetHex: 'uQ5' });
    expect(r2.state.pieces['gl2']!.tags['wreck']).toBe(true);
    expect(airborneBoatsState(engine.env(r2.state)).gliderLandings[1]!.outcome).toBe('eliminated');
  });
});

describe('ASLRB E9: Paratroop Landings — wind drift & terrain hazards', () => {
  it('computes wind-adjusted drift hexes and resolves safe Open Ground paradrop', () => {
    expect(paradropDriftHexes('none', 1)).toBe(0);
    expect(paradropDriftHexes('none', 4)).toBe(2);
    expect(paradropDriftHexes('breeze', 4)).toBe(4);
    expect(paradropDriftHexes('heavy', 4)).toBe(6);

    // Forced dice: drift dr = 1 (0 hexes in No Wind -> lands on uR4 open), landing DR = 2+3 = 5 (safe)
    const { engine, state: s0 } = makeAirborneBoatsGame(
      [{ id: 'p1', def: 'ge.467', side: 'ge', tags: { paratroop: true } }],
      { dice: [1, 2, 3] },
    );

    const res = act(engine, s0, { type: 'paradrop.drop', unit: 'p1', targetHex: 'uR4' });
    expect(res.state.pieces['p1']!.loc).toEqual({ kind: 'hex', hex: 'uR4' });
    expect(res.state.pieces['p1']!.tags['paradropLanded']).toBe(true);
    expect(res.state.pieces['p1']!.tags['broken']).toBeUndefined();
    expect(res.state.pieces['p1']!.tags['pinned']).toBeUndefined();

    const st = airborneBoatsState(engine.env(res.state));
    expect(st.paradrops).toHaveLength(1);
    const ev: ParadropEvent = st.paradrops[0]!;
    expect(ev.outcome).toBe('safe');
    expect(ev.hazardousTerrain).toBe(false);
    expect(ev.landingHex).toBe('uR4');
  });

  it('applies Woods/Building/Water landing hazards (pinned, broken, CR, eliminated) and wind modifiers', () => {
    const { engine, state: s0 } = makeAirborneBoatsGame(
      [
        { id: 'p1', def: 'ge.467', side: 'ge', tags: { paratroop: true } },
        { id: 'p2', def: 'ge.467', side: 'ge', tags: { paratroop: true } },
        { id: 'p3', def: 'ge.467', side: 'ge', tags: { paratroop: true } },
      ],
      // p1: drift dr = 1 (uQ5 woods), landing DR = 4+5 = 9 -> broken
      // p2: drift dr = 1 (uQ6 building), landing DR = 6+6 = 12 -> CR (reduces to 247 HS) + broken
      // p3: drift dr = 1 (uP5 river), landing DR = 1+1 = 2 -> eliminated in Water Obstacle
      { dice: [1, 4, 5, 1, 6, 6, 1, 1, 1] },
    );
    const env0 = engine.env(s0);

    // Pure helper checks
    expect(paradropLandingOutcome(env0, 'uQ5', 7).outcome).toBe('pinned');
    expect(paradropLandingOutcome(env0, 'uQ5', 9).outcome).toBe('broken');
    expect(paradropLandingOutcome(env0, 'uQ6', 11).outcome).toBe('cr');
    expect(paradropLandingOutcome(env0, 'uP5', 2).outcome).toBe('eliminated');

    // Mild Breeze adds +1 to landing DR (E9.42)
    const breezyState = {
      ...s0,
      ext: { ...s0.ext, [WIND_EXT]: { force: 'breeze' as const, dir: 0 } },
    };
    expect(paradropLandingOutcome(engine.env(breezyState), 'uQ5', 7)).toMatchObject({
      outcome: 'broken',
      windMod: 1,
      finalDr: 8,
    });

    // Execute p1 into Woods -> broken
    const r1 = act(engine, s0, { type: 'paradrop.drop', unit: 'p1', targetHex: 'uQ5' });
    expect(r1.state.pieces['p1']!.tags['broken']).toBe(true);

    // Execute p2 into Building with DR 12 -> CR (reduced from ge.467 to ge.247) and broken
    const r2 = act(engine, r1.state, { type: 'paradrop.drop', unit: 'p2', targetHex: 'uQ6' });
    expect(r2.state.pieces['p2']!.defId).toBe('ge.247');
    expect(r2.state.pieces['p2']!.tags['broken']).toBe(true);

    // Execute p3 into River -> eliminated
    const r3 = act(engine, r2.state, { type: 'paradrop.drop', unit: 'p3', targetHex: 'uP5' });
    expect(r3.state.pieces['p3']!.loc).toEqual({ kind: 'eliminated' });
    expect(airborneBoatsState(engine.env(r3.state)).paradrops.map((e) => e.outcome)).toEqual([
      'broken',
      'cr',
      'eliminated',
    ]);
  });
});

describe('ASLRB E5, E8–E9: Illegal action refusals', () => {
  it('refuses invalid boat, glider, and paradrop actions with descriptive reasons', () => {
    const { engine, state: s0 } = makeAirborneBoatsGame(
      [
        { id: 'b1', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { boatKind: 'assaultBoat' } },
        { id: 'brokenSq', def: 'ge.467', side: 'ge', hex: 'uP4', tags: { broken: true } },
        { id: 'groundSq', def: 'ge.467', side: 'ge', hex: 'uR4' },
        { id: 'notGlider', def: 'ge.pzivf2', side: 'ge', hex: 'uR4' },
        { id: 'glLanded', def: 'ge.truck', side: 'ge', hex: 'uR4', tags: { glider: true, gliderLanded: true } },
      ],
      { startPhase: 'MPh' },
    );
    const env = engine.env(s0);

    // Broken unit cannot load onto boat (E5.54)
    expect(boatLoadIllegal(env, 'brokenSq', 'b1', 'ge')).toMatch(/broken/i);
    // Wrong side cannot load
    expect(boatLoadIllegal(env, 'groundSq', 'b1', 'br')).toMatch(/ATTACKER/i);
    // Unit not aboard cannot unload
    expect(boatUnloadIllegal(env, 'groundSq', 'ge')).toMatch(/not aboard/i);
    // Boat on land (non-water hex) cannot beach (E5.23)
    expect(boatBeachIllegal(env, 'b1', true, 'ge')).toMatch(/Water Obstacle/i);
    // Non-beached boat cannot un-beach
    expect(boatBeachIllegal(env, 'b1', false, 'ge')).toMatch(/not currently Beached/i);
    // Non-glider cannot glider.land
    expect(gliderLandIllegal(env, 'notGlider', 'uR4', 'ge')).toMatch(/not a glider/i);
    // Already landed glider cannot land again
    expect(gliderLandIllegal(env, 'glLanded', 'uR4', 'ge')).toMatch(/already landed/i);
    // Onboard non-paratroop infantry cannot paradrop
    expect(paradropIllegal(env, 'groundSq', 'uR4', 'ge')).toMatch(/not an aerial/i);

    // Wrong phase (PFPh) refuses glider.land, paradrop.drop, and boat.load
    const { engine: pfEng, state: pfState } = makeAirborneBoatsGame(
      [
        { id: 'b1', def: 'ge.truck', side: 'ge', hex: 'uP4', tags: { boatKind: 'assaultBoat' } },
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'gl1', def: 'ge.truck', side: 'ge', tags: { glider: true } },
        { id: 'p1', def: 'ge.467', side: 'ge', tags: { paratroop: true } },
      ],
      { startPhase: 'PFPh' },
    );
    const pfEnv = pfEng.env(pfState);
    expect(boatLoadIllegal(pfEnv, 'sq1', 'b1', 'ge')).toMatch(/MPh or APh/i);
    expect(gliderLandIllegal(pfEnv, 'gl1', 'uR4', 'ge')).toMatch(/MPh/i);
    expect(paradropIllegal(pfEnv, 'p1', 'uR4', 'ge')).toMatch(/MPh/i);

    // Verify extension key constant
    expect(AIRBORNE_BOATS_EXT).toBe('asl.airborneBoats');
  });
});
