import { describe, expect, it } from 'vitest';
import { cubeEquals, type Action, type GameEvent, type RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  moveState,
  piecesModule,
  statics,
  turnModule,
  type CounterDef,
  type HexTerrainSpec,
} from '../../src';
import {
  VEHICLE_COMBAT_EXTRAS_EXT,
  aslVehicleCombatExtrasModule,
  burningWreckSmokeDriftHexes,
  collateralAttackDrm,
  passengerFireModifiers,
  ramIllegal,
  ramResolution,
  recallTriggered,
  reverseMoveIllegal,
  reverseMoveMpCost,
  riderMustBailOut,
  vehicleCombatExtrasState,
  type RamEvent,
  type ReverseMoveEvent,
} from '../../src/asl/vehicleCombatExtras';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { arcNeighbours } from '../../src/sk2/arc';
import { sk3CoreModules } from '../../src/sk3';
import { T3, isImmobile, isWreck, vehicleMgs } from '../../src/sk3/status';
import { acrossSide, mod6 } from '../../src/common/hexCorners';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const EXTRA_COUNTERS: Record<string, CounterDef> = {
  'ge.251': {
    id: 'ge.251',
    nationality: 'ge',
    name: 'SPW 251/1 Halftrack',
    kind: 'vehicle',
    tracked: true,
    mp: 16,
    groundPressure: 'normal',
    openTopped: true,
    af: { hull: { front: 1, side: 1, rear: 0 }, turret: { front: 0, side: 0, rear: 0 } },
    turret: 'NT',
    targetSize: 'normal',
    mg: { aamg: 4 },
    ceDrm: 2,
    crewMorale: 8,
    cvp: 0,
    ...({ pp: 12, towing: true, halftrack: true } as Record<string, unknown>),
  },
  'ge.truck': {
    id: 'ge.truck',
    nationality: 'ge',
    name: 'Opel Blitz Truck',
    kind: 'vehicle',
    tracked: false,
    unarmored: true,
    mp: 20,
    groundPressure: 'high',
    openTopped: false,
    af: { hull: { front: 0, side: 0, rear: 0 }, turret: { front: 0, side: 0, rear: 0 } },
    turret: 'NT',
    targetSize: 'normal',
    mg: {},
    ceDrm: 0,
    crewMorale: 7,
    cvp: 0,
    ...({ pp: 15, towing: true } as Record<string, unknown>),
  },
  'ge.ac': {
    id: 'ge.ac',
    nationality: 'ge',
    name: 'PSW 222 Armored Car',
    kind: 'vehicle',
    tracked: false,
    mp: 20,
    groundPressure: 'normal',
    openTopped: true,
    af: { hull: { front: 1, side: 0, rear: 0 }, turret: { front: 1, side: 0, rear: 0 } },
    turret: 'T',
    targetSize: 'small',
    mg: { cmg: 2 },
    ceDrm: 2,
    crewMorale: 8,
    cvp: 0,
  },
  'fr.1mt': {
    id: 'fr.1mt',
    nationality: 'ge',
    name: 'PzKpfw 35R (1MT)',
    kind: 'vehicle',
    tracked: true,
    mp: 10,
    groundPressure: 'normal',
    openTopped: false,
    af: { hull: { front: 4, side: 3, rear: 3 }, turret: { front: 4, side: 3, rear: 3 } },
    turret: '1MT',
    targetSize: 'small',
    mg: { cmg: 2 },
    ceDrm: 2,
    crewMorale: 8,
    cvp: 0,
  },
};

const testHelperModule: RuleModule = {
  id: 'test.vce-helper',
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

function makeGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uO5: { terrain: 'open' },
      uP5: { terrain: 'open' },
      uQ5: { terrain: 'open' },
      uR5: { terrain: 'open' },
      uP4: { terrain: 'open' },
      uP6: { terrain: 'open' },
      uQ4: { terrain: 'open' },
      uQ6: { terrain: 'open' },
      uO6: { terrain: 'open' },
    },
    scenario: GE_VS_BR,
    counters: EXTRA_COUNTERS,
    modules: ASL,
    extra: [testHelperModule],
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

function passFirstFire(
  engine: ReturnType<typeof makeGame>['engine'],
  state: ReturnType<typeof makeGame>['state'],
) {
  let s = state;
  while (s.decisions[s.decisions.length - 1]?.kind === 'firstFire') {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
}

function rearHexOf(
  env: ReturnType<ReturnType<typeof makeGame>['engine']['env']>,
  fromHex: string,
  vca: number,
): string {
  const map = statics(env).map;
  const fromCube = map.hex(fromHex)!.cube;
  const rearCubes = arcNeighbours(fromCube, mod6(vca + 3));
  const match = map.neighbors(fromHex).find((nb) => {
    const c = map.hex(nb)?.cube;
    return c && rearCubes.some((rc) => cubeEquals(rc, c));
  });
  if (!match) throw new Error(`No rear hex from ${fromHex} for VCA ${vca}`);
  return match;
}

function frontHexOf(
  env: ReturnType<ReturnType<typeof makeGame>['engine']['env']>,
  fromHex: string,
  vca: number,
): string {
  const map = statics(env).map;
  const fromCube = map.hex(fromHex)!.cube;
  const frontCubes = arcNeighbours(fromCube, vca);
  const match = map.neighbors(fromHex).find((nb) => {
    const c = map.hex(nb)?.cube;
    return c && frontCubes.some((fc) => cubeEquals(fc, c));
  });
  if (!match) throw new Error(`No front hex from ${fromHex} for VCA ${vca}`);
  return match;
}

describe('Full ASL Vehicle Combat & Movement Extras (D.8, D2.23, D5.341, D6.24, D6.63, D7.3, D10.3)', () => {
  it('enforces Reverse Movement legality, rear-facing hexes, multipliers, and vmove.reverse execution (ASLRB D2.2–D2.23)', () => {
    const { engine, state } = makeGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'ac', def: 'ge.ac', side: 'ge', hex: 'uO5', tags: { vca: 0 } },
      { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uQ5', tags: { vca: 0 } },
    ]);

    const env0 = engine.env(state);
    const rear = rearHexOf(env0, 'uP5', 0);
    const front = frontHexOf(env0, 'uP5', 0);

    // D2.21 multipliers: tracked 4x (1*4=4), armored car 2x (3*2=6), truck 3x (3*3=9) in Open Ground.
    expect(reverseMoveMpCost(env0, 'pz4', rear)).toBe(4);
    expect(reverseMoveMpCost(env0, 'ac', rearHexOf(env0, 'uO5', 0))).toBe(6);
    expect(reverseMoveMpCost(env0, 'trk', rearHexOf(env0, 'uQ5', 0))).toBe(9);

    // Must be actively moving to reverse.
    expect(reverseMoveIllegal(env0, 'pz4', rear)).toMatch(/actively moving/i);

    // Start pz4 moving (1 MP spent).
    let s = act(engine, state, { type: 'vmove.start', vehicle: 'pz4' }).state;
    s = passFirstFire(engine, s);

    // Front hex is illegal for Reverse Movement; rear hex is legal.
    expect(reverseMoveIllegal(engine.env(s), 'pz4', front)).toMatch(/rear Target Facing/i);
    expect(reverseMoveIllegal(engine.env(s), 'pz4', rear)).toBeNull();

    // Execute vmove.reverse into rear hex.
    const res = act(engine, s, { type: 'vmove.reverse', to: rear });
    s = passFirstFire(engine, res.state);

    const revEvent = res.events.find((e: GameEvent) => e.type === 'asl.vehicle.reversed');
    expect(revEvent).toBeDefined();
    const payload = revEvent!.payload as ReverseMoveEvent;
    expect(payload.vehicle).toBe('pz4');
    expect(payload.from).toBe('uP5');
    expect(payload.to).toBe(rear);
    expect(payload.mpCost).toBe(4);
    expect(payload.multiplier).toBe(4);
    expect(payload.directionSwitchMp).toBe(0);

    expect(s.pieces['pz4']!.loc).toEqual({ kind: 'hex', hex: rear });
    expect(vehicleCombatExtrasState(engine.env(s)).reversing['pz4']).toBe(true);
    expect(s.ext[VEHICLE_COMBAT_EXTRAS_EXT]).toBeDefined();
    expect(moveState(engine.env(s))?.spent['pz4']).toBe(5); // 1 start + 4 reverse
  });

  it('adds +2 MP direction-switch cost when switching from forward movement to Reverse in the same MPh (ASLRB D2.23)', () => {
    const { engine, state } = makeGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
    ]);

    const front = frontHexOf(engine.env(state), 'uP5', 0);

    let s = act(engine, state, { type: 'vmove.start', vehicle: 'pz4' }).state;
    s = passFirstFire(engine, s);
    s = act(engine, s, { type: 'move.step', to: front }).state;
    s = passFirstFire(engine, s);

    // Now at `front` after moving forward: reversing back to uP5 costs 4 (reverse entry) + 2 (stop+start) = 6 MP.
    expect(reverseMoveMpCost(engine.env(s), 'pz4', 'uP5')).toBe(6);
  });

  it('computes Collateral Attack DRM for CE crew vs BU crew vs Riders and exempts wrecks (ASLRB D.8, D6.23)', () => {
    const { engine, state } = makeGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0, [T3.ce]: true } },
      { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uP5' },
    ]);

    // Load sq1 as a Rider on pz4.
    let s = act(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'pz4', role: 'rider' }).state;

    // Specific Collateral Attack (D.8A): CE crew gets +2 AFV CE DRM; Rider gets 0.
    expect(collateralAttackDrm(engine.env(s), 'pz4', 'pz4', { kind: 'specific' })).toBe(2);
    expect(collateralAttackDrm(engine.env(s), 'sq1', 'pz4', { kind: 'specific' })).toBe(0);

    // General Collateral Attack (D.8B): adds hindrance + TEM normally; CE crew still gets +2, Rider gets 0 CE DRM.
    expect(collateralAttackDrm(engine.env(s), 'pz4', 'pz4', { kind: 'general', hindrance: 1, tem: 0 })).toBe(3);
    expect(collateralAttackDrm(engine.env(s), 'sq1', 'pz4', { kind: 'general', hindrance: 1, tem: 0 })).toBe(1);

    // Default 3-arg call: CE crew = +2, Rider = 0.
    expect(collateralAttackDrm(engine.env(s), 'pz4', 'pz4')).toBe(2);
    expect(collateralAttackDrm(engine.env(s), 'sq1', 'pz4')).toBe(0);

    // BU closed-top AFV crew is not Vulnerable (null), while Riders remain Vulnerable (0).
    s = act(engine, s, { type: 'test.tag', id: 'pz4', tags: { [T3.ce]: null } }).state;
    expect(collateralAttackDrm(engine.env(s), 'pz4', 'pz4')).toBeNull();
    expect(collateralAttackDrm(engine.env(s), 'sq1', 'pz4')).toBe(0);

    // Destroyed vehicle (wreck) incurs no Collateral Attack (null).
    s = act(engine, s, { type: 'test.tag', id: 'pz4', tags: { [T3.wreck]: true } }).state;
    expect(collateralAttackDrm(engine.env(s), 'pz4', 'pz4')).toBeNull();
    expect(collateralAttackDrm(engine.env(s), 'sq1', 'pz4')).toBeNull();
  });

  it('triggers automatic Rider Bail Out on failed MC or pin, but not for Passengers (ASLRB D6.23, D6.24)', () => {
    const { engine, state } = makeGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'ht', def: 'ge.251', side: 'ge', hex: 'uQ5', tags: { vca: 0, [T3.ce]: true } },
      { id: 'rider', def: 'ge.467', side: 'ge', hex: 'uP5' },
      { id: 'pass', def: 'ge.467', side: 'ge', hex: 'uQ5' },
    ]);

    let s = act(engine, state, { type: 'prc.load', unit: 'rider', vehicle: 'pz4', role: 'rider' }).state;
    s = act(engine, s, { type: 'prc.load', unit: 'pass', vehicle: 'ht', role: 'passenger' }).state;

    const env = engine.env(s);
    // Rider passing MC unpinned does not Bail Out.
    expect(riderMustBailOut(env, 'rider', false, false)).toBe(false);
    // Rider failing MC or pinned must Bail Out immediately.
    expect(riderMustBailOut(env, 'rider', true, false)).toBe(true);
    expect(riderMustBailOut(env, 'rider', false, true)).toBe(true);
    // Passenger does not automatically Bail Out under D6.24.
    expect(riderMustBailOut(env, 'pass', true, true)).toBe(false);
  });

  it('computes Halftrack/Carrier and Truck Passenger fire modifiers (ASLRB D6.61–D6.63, D6.1)', () => {
    const { engine, state } = makeGame([
      { id: 'ht', def: 'ge.251', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // BU initially
      { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uQ5', tags: { vca: 0 } },
      { id: 'sqHt', def: 'ge.467', side: 'ge', hex: 'uP5' },
      { id: 'sqTrk', def: 'ge.467', side: 'ge', hex: 'uQ5' },
    ]);

    let s = act(engine, state, { type: 'prc.load', unit: 'sqHt', vehicle: 'ht', role: 'passenger' }).state;
    s = act(engine, s, { type: 'prc.load', unit: 'sqTrk', vehicle: 'trk', role: 'passenger' }).state;

    // BU armored halftrack Passengers cannot fire (D6.61–D6.62).
    const buMod = passengerFireModifiers(engine.env(s), 'sqHt', 'ht');
    expect(buMod.canFire).toBe(false);
    expect(buMod.fpMultiplier).toBe(0);

    // CE stationary armored halftrack Passengers fire at full FP (no Mounted Fire halving; D6.63).
    s = act(engine, s, { type: 'test.tag', id: 'ht', tags: { [T3.ce]: true } }).state;
    const ceStatMod = passengerFireModifiers(engine.env(s), 'sqHt', 'ht');
    expect(ceStatMod.canFire).toBe(true);
    expect(ceStatMod.fpMultiplier).toBe(1);

    // CE moving/Motion armored halftrack Passengers are halved (D6.63).
    s = act(engine, s, { type: 'test.tag', id: 'ht', tags: { [T3.motion]: true } }).state;
    const ceMotMod = passengerFireModifiers(engine.env(s), 'sqHt', 'ht');
    expect(ceMotMod.canFire).toBe(true);
    expect(ceMotMod.fpMultiplier).toBe(0.5);

    // Unarmored truck Passengers are halved for Mounted Fire stationary, quartered in Motion (D6.1).
    expect(passengerFireModifiers(engine.env(s), 'sqTrk', 'trk').fpMultiplier).toBe(0.5);
    s = act(engine, s, { type: 'test.tag', id: 'trk', tags: { [T3.motion]: true } }).state;
    expect(passengerFireModifiers(engine.env(s), 'sqTrk', 'trk').fpMultiplier).toBe(0.25);
  });

  it('validates and resolves Ramming via vmove.ram and ramResolution (ASLRB D7.3)', () => {
    const { engine, state } = makeGame(
      [
        { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
        { id: 'enemy', def: 'ge.ac', side: 'br', hex: 'uP5', tags: { vca: 3 } },
      ],
      { dice: [2, 2] }, // DR 4 -> with size/AF advantage, wrecks target and immobilizes rammer
    );

    // Illegal before starting movement.
    expect(ramIllegal(engine.env(state), 'pz4', 'enemy')).toMatch(/actively moving/i);

    // Start moving in same hex.
    let s = act(engine, state, { type: 'vmove.start', vehicle: 'pz4' }).state;
    s = passFirstFire(engine, s);

    expect(ramIllegal(engine.env(s), 'pz4', 'enemy')).toBeNull();

    // Verify pure ramResolution math (pz4 normal/AF6 vs ac small/AF1 -> size -1, AF -1 -> DRM -2).
    const preview = ramResolution(engine.env(s), 'pz4', 'enemy', [2, 2]);
    expect(preview.drm).toBe(-2);
    expect(preview.final).toBe(2);
    expect(preview.targetOutcome).toBe('wreck');
    expect(preview.attackerOutcome).toBe('immobilized');

    // Execute vmove.ram action.
    const res = act(engine, s, { type: 'vmove.ram', target: 'enemy' });
    s = res.state;

    const ramEv = res.events.find((e: GameEvent) => e.type === 'asl.vehicle.rammed');
    expect(ramEv).toBeDefined();
    const payload = ramEv!.payload as RamEvent;
    expect(payload.attacker).toBe('pz4');
    expect(payload.target).toBe('enemy');
    expect(payload.targetOutcome).toBe('wreck');
    expect(payload.attackerOutcome).toBe('immobilized');

    expect(isWreck(s.pieces['enemy']!)).toBe(true);
    expect(isImmobile(s.pieces['pz4']!)).toBe(true);
  });

  it('detects Recall triggers for disabled MA without functioning MGs, STUN/Recall, and 1MT Stun (ASLRB D5.341, D3.7)', () => {
    const { engine, state } = makeGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'r35', def: 'fr.1mt', side: 'ge', hex: 'uQ5', tags: { vca: 0 } },
    ]);

    expect(recallTriggered(engine.env(state), 'pz4')).toBe(false);
    expect(recallTriggered(engine.env(state), 'r35')).toBe(false);

    // Disable MA on pz4 while MGs still function -> not yet Recalled.
    let s = act(engine, state, { type: 'test.tag', id: 'pz4', tags: { [T3.maDisabled]: true } }).state;
    expect(recallTriggered(engine.env(s), 'pz4')).toBe(false);

    // Disable all vehicular MGs on pz4 -> Recall triggered!
    const mgs = Object.values(vehicleMgs(engine.env(s), 'pz4'));
    for (const mg of mgs) {
      if (mg) s = act(engine, s, { type: 'test.tag', id: mg.id, tags: { [T3.mgDisabled]: true } }).state;
    }
    expect(recallTriggered(engine.env(s), 'pz4')).toBe(true);

    // 1MT AFV suffering a Stun triggers Recall immediately (D5.341).
    s = act(engine, s, { type: 'test.tag', id: 'r35', tags: { [T3.stun]: 'fresh' } }).state;
    expect(recallTriggered(engine.env(s), 'r35')).toBe(true);
  });

  it('computes Burning Wreck drifting Dispersed Smoke hexes downwind in Mild Breeze only (ASLRB D10.3, B25.2, A24.61)', () => {
    const { engine, state } = makeGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0, [T3.wreck]: true } },
    ]);
    const env = engine.env(state);
    const map = statics(env).map;
    const windDir = 0; // south-east hexside

    // No Wind & Heavy Winds produce no drifting smoke.
    expect(burningWreckSmokeDriftHexes(env, 'uP5', windDir, 'none')).toEqual([]);
    expect(burningWreckSmokeDriftHexes(env, 'uP5', windDir, 'heavy')).toEqual([]);

    // Mild Breeze drifts 2 hexes directly downwind (+2 Burning Wreck smoke hindrance).
    const step1 = acrossSide(map, 'uP5', windDir)!;
    const step2 = acrossSide(map, step1, windDir)!;
    expect(burningWreckSmokeDriftHexes(env, 'uP5', windDir, 'breeze')).toEqual([step1, step2]);
  });
});
