import { describe, expect, it } from 'vitest';
import type { GameState, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { AMMO_OUT, ammoOut } from '../../src/sk2/ammo';
import { T3 } from '../../src/sk3/status';
import { SPECIAL_AMMO_EXT, ammoDepleted } from '../../src/asl/specialAmmo';
import {
  AMMO_VEHICLE_TAG,
  CONVOY_TAG,
  LOGISTICS_BARRAGE_EXT,
  ammoResupplyIllegal,
  ammoVehicleExplosionFp,
  aslLogisticsBarrageModule,
  barrageCreepIllegal,
  barrageFireIllegal,
  barrageLineHexes,
  convoyBreakIllegal,
  isAmmoVehicle,
  isConvoyVehicle,
  logisticsBarrageState,
  type AmmoResuppliedEvent,
  type BarrageCreptEvent,
  type BarrageFiredEvent,
  type LogisticsBarrageState,
} from '../../src/asl/logisticsAndBarrage';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const MAP: Record<string, HexTerrainSpec> = {
  // 5x5 grid around F4–F8 and neighboring columns D–H
  uD4: { terrain: 'open' },
  uD5: { terrain: 'open' },
  uD6: { terrain: 'open' },
  uD7: { terrain: 'open' },
  uD8: { terrain: 'open' },
  uE4: { terrain: 'open' },
  uE5: { terrain: 'open' },
  uE6: { terrain: 'woods' },
  uE7: { terrain: 'open' },
  uE8: { terrain: 'open' },
  uF1: { terrain: 'open' },
  uF4: { terrain: 'open' },
  uF5: { terrain: 'woods' },
  uF6: { terrain: 'open' },
  uF7: { terrain: 'open' },
  uF8: { terrain: 'open' },
  uG4: { terrain: 'open' },
  uG5: { terrain: 'open' },
  uG6: { terrain: 'open' },
  uG7: { terrain: 'open' },
  uG8: { terrain: 'open' },
  uH4: { terrain: 'open' },
  uH5: { terrain: 'open' },
  uH6: { terrain: 'open' },
  uH7: { terrain: 'open' },
  uH8: { terrain: 'open' },
};

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeScenario() {
  return {
    firstSide: 'ge',
    date: '10 July 1944',
    month: 7,
    sides: [
      { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
      { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    ],
    ssr: [],
  };
}

function makeGame(
  pieces: PieceSpec[],
  opts: {
    startPhase?: string;
    dice?: number[];
    ext?: Partial<LogisticsBarrageState>;
  } = {},
) {
  const { engine, state: s0 } = makeEngine({
    board: 'u',
    terrain: MAP,
    scenario: makeScenario(),
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
  const state: GameState = opts.ext
    ? {
        ...s0,
        ext: {
          ...s0.ext,
          [LOGISTICS_BARRAGE_EXT]: {
            ammoVehicles: [],
            depletedAmmoVehicles: [],
            convoyVehicles: [],
            convoyFiredUpon: [],
            convoyBroken: [],
            barrages: {},
            ...opts.ext,
          } satisfies LogisticsBarrageState,
        },
      }
    : s0;
  return { engine, state };
}

describe('Full ASL Ammo Vehicles, Convoys & Barrage / Creeping Barrage (ASLRB E10–E12)', () => {
  it('Ammo Vehicle resupplies adjacent vehicle: clears Low Ammo & restores Special Ammo depletion, and reports 24/12 FP explosion (E10.3, E10.31, E10.5)', () => {
    const { engine, state: s0 } = makeGame(
      [
        { id: 'ammoTruck', def: 'ge.truck', side: 'ge', hex: 'uF5', tags: { [AMMO_VEHICLE_TAG]: true } },
        { id: 'tank', def: 'ge.pzivf2', side: 'ge', hex: 'uF6', tags: { [T3.lowAmmo]: true, [AMMO_OUT]: 'APCR,SMOKE' } },
      ],
      { startPhase: 'PFPh' },
    );

    // Also seed ASL specialAmmo extension depletion
    const seeded: GameState = {
      ...s0,
      ext: {
        ...s0.ext,
        [SPECIAL_AMMO_EXT]: { tank: ['APCR'] },
      },
    };

    expect(isAmmoVehicle(engine.env(seeded), 'ammoTruck')).toBe(true);
    expect(isAmmoVehicle(engine.env(seeded), 'tank')).toBe(false);
    expect(ammoResupplyIllegal(engine.env(seeded), 'ammoTruck', 'tank', 'ge')).toBeNull();
    expect(ammoDepleted(engine.env(seeded), 'tank', 'APCR')).toBe(true);

    // Explosion FP per E10.5 (detonated Goliath: 24 FP in-hex, 12 FP adjacent)
    expect(ammoVehicleExplosionFp()).toEqual({ inHex: 24, adjacent: 12 });

    const res = act(engine, seeded, { type: 'ammoVehicle.resupply', vehicle: 'ammoTruck', target: 'tank' });
    const ev = res.events.find((e) => e.type === 'asl.ammoVehicle.resupplied')?.payload as
      | AmmoResuppliedEvent
      | undefined;
    expect(ev).toBeDefined();
    expect(ev?.vehicle).toBe('ammoTruck');
    expect(ev?.target).toBe('tank');
    expect(ev?.clearedLowAmmo).toBe(true);
    expect(ev?.restoredSpecialAmmo).toEqual(expect.arrayContaining(['APCR', 'SMOKE']));

    const updatedTank = res.state.pieces['tank']!;
    expect(updatedTank.tags[T3.lowAmmo]).toBeUndefined();
    expect(ammoOut(updatedTank)).toEqual([]);
    expect(ammoDepleted(engine.env(res.state), 'tank', 'APCR')).toBe(false);

    // Resupplying again when no longer Low Ammo or depleted is refused
    expect(ammoResupplyIllegal(engine.env(res.state), 'ammoTruck', 'tank', 'ge')).not.toBeNull();
  });

  it('Ammo Vehicle resupply refuses non-adjacent target, non-ammo vehicle, and wrong side (E10.2–E10.3)', () => {
    const { engine, state } = makeGame(
      [
        { id: 'ammoTruck', def: 'ge.truck', side: 'ge', hex: 'uD4', tags: { [AMMO_VEHICLE_TAG]: true } },
        { id: 'plainTruck', def: 'ge.truck', side: 'ge', hex: 'uF5' },
        { id: 'farTank', def: 'ge.pzivf2', side: 'ge', hex: 'uF6', tags: { [T3.lowAmmo]: true } },
        { id: 'enemyTank', def: 'ru.T34M43', side: 'ru', hex: 'uD5', tags: { [T3.lowAmmo]: true } },
      ],
      { startPhase: 'PFPh' },
    );

    // Non-adjacent
    expect(ammoResupplyIllegal(engine.env(state), 'ammoTruck', 'farTank', 'ge')).toContain('adjacent');
    // Not an Ammo Vehicle
    expect(ammoResupplyIllegal(engine.env(state), 'plainTruck', 'farTank', 'ge')).toContain('Ammo Vehicle');
    // Enemy target
    expect(ammoResupplyIllegal(engine.env(state), 'ammoTruck', 'enemyTank', 'ge')).toContain('other side');
    // Wrong side invoking
    expect(ammoResupplyIllegal(engine.env(state), 'ammoTruck', 'farTank', 'ru')).toContain('other side');
  });

  it('Convoy vehicle cannot break convoy until fired upon or Known enemy sighted within LOS (E11.2, E11.251)', () => {
    // Enemy at uF4 is blocked from uF6 by woods at uF5
    const { engine, state: blockedState } = makeGame(
      [
        { id: 'convoy1', def: 'ge.truck', side: 'ge', hex: 'uF6', tags: { [CONVOY_TAG]: true } },
        { id: 'enemyBlocked', def: 'ru.447', side: 'ru', hex: 'uF4' },
      ],
      { startPhase: 'MPh' },
    );

    expect(isConvoyVehicle(engine.env(blockedState), 'convoy1')).toBe(true);
    expect(convoyBreakIllegal(engine.env(blockedState), 'convoy1')).toContain('cannot break convoy');

    // Once fired upon, convoy vehicle may break convoy
    const firedUponState: GameState = {
      ...blockedState,
      ext: {
        ...blockedState.ext,
        [LOGISTICS_BARRAGE_EXT]: {
          ...logisticsBarrageState(engine.env(blockedState)),
          convoyFiredUpon: ['convoy1'],
        },
      },
    };
    expect(convoyBreakIllegal(engine.env(firedUponState), 'convoy1')).toBeNull();

    // With clear LOS to a Known enemy ground unit, convoy vehicle may break convoy
    const { engine: eng2, state: losState } = makeGame(
      [
        { id: 'convoy2', def: 'ge.truck', side: 'ge', hex: 'uF5' },
        { id: 'enemyVisible', def: 'ru.447', side: 'ru', hex: 'uH5' },
      ],
      {
        startPhase: 'MPh',
        ext: { convoyVehicles: ['convoy2'] },
      },
    );
    expect(isConvoyVehicle(eng2.env(losState), 'convoy2')).toBe(true);
    expect(convoyBreakIllegal(eng2.env(losState), 'convoy2')).toBeNull();
  });

  it('Barrage generates pre-plotted line hexes and fires automatic IFT attacks with no observer/radio required (E12.2–E12.6)', () => {
    const { engine, state } = makeGame(
      [
        // No friendly observer or radio on board!
        { id: 'ru1', def: 'ru.447', side: 'ru', hex: 'uF5' },
        { id: 'ru2', def: 'ru.447', side: 'ru', hex: 'uF7' },
      ],
      {
        startPhase: 'PFPh',
        // Low IFT DRs (2,1 = 3 on 16 FP -> KIA/K; 1,2 = 3 on 16 FP)
        dice: [2, 1, 1, 2, 1, 1, 1, 1],
        ext: {
          barrages: {
            b1: {
              id: 'b1',
              side: 'ge',
              anchorHex: 'uF4',
              lineDir: 4, // South down column F
              length: 5,
              fp: 16, // 100+mm Barrage = 16 FP (E12.5)
            },
          },
        },
      },
    );

    const line = barrageLineHexes(engine.env(state), 'uF4', 4, 5);
    expect(line).toEqual(['uF4', 'uF5', 'uF6', 'uF7', 'uF8']);
    expect(barrageFireIllegal(engine.env(state), 'b1', 'ge')).toBeNull();

    const res = act(engine, state, { type: 'barrage.fire', barrageId: 'b1' });
    const firedEv = res.events.find((e) => e.type === 'asl.barrage.fired')?.payload as
      | BarrageFiredEvent
      | undefined;
    expect(firedEv).toBeDefined();
    expect(firedEv?.barrageId).toBe('b1');
    expect(firedEv?.hexes).toEqual(['uF4', 'uF5', 'uF6', 'uF7', 'uF8']);
    expect(firedEv?.attackedHexes).toEqual(['uF5', 'uF7']);
    expect(firedEv?.fp).toBe(16);
    expect(firedEv?.column).toBe(16);

    // IFT fire attacks were emitted for both occupied hexes
    const fireAttacks = res.events.filter((e) => e.type === 'sk1.fire.attack');
    expect(fireAttacks.length).toBe(2);

    // Cannot fire the same barrage a second time in the same phase
    expect(barrageFireIllegal(engine.env(res.state), 'b1', 'ge')).toContain('already fired');
  });

  it('Creeping Barrage advances 1 hex per turn in its declared direction and fires along the new line (E12.7)', () => {
    const { engine, state } = makeGame(
      [{ id: 'ruTarget', def: 'ru.447', side: 'ru', hex: 'uG6' }],
      {
        startPhase: 'PFPh',
        dice: [3, 3, 4, 4],
        ext: {
          barrages: {
            cb1: {
              id: 'cb1',
              side: 'ge',
              anchorHex: 'uF4',
              lineDir: 4, // South along column F
              length: 5,
              fp: 12,
              creeping: true,
              creepDir: 2, // NE / East-ish step into column G
              liftTurn: 4,
            },
          },
        },
      },
    );

    expect(barrageCreepIllegal(engine.env(state), 'cb1', 2, 'ge')).toBeNull();

    const creepRes = act(engine, state, { type: 'barrage.creep', barrageId: 'cb1', dir: 2 });
    const creptEv = creepRes.events.find((e) => e.type === 'asl.barrage.crept')?.payload as
      | BarrageCreptEvent
      | undefined;
    expect(creptEv).toBeDefined();
    expect(creptEv?.fromAnchorHex).toBe('uF4');
    expect(creptEv?.toAnchorHex).toBe('uG4');
    expect(creptEv?.hexes).toEqual(['uG4', 'uG5', 'uG6', 'uG7', 'uG8']);
    expect(logisticsBarrageState(engine.env(creepRes.state)).barrages['cb1']?.anchorHex).toBe('uG4');

    // Cannot creep a second time in the same turn
    expect(barrageCreepIllegal(engine.env(creepRes.state), 'cb1', 2, 'ge')).toContain('already crept');

    // Firing after creep hits the enemy in uG6
    const fireRes = act(engine, creepRes.state, { type: 'barrage.fire', barrageId: 'cb1' });
    const firedEv = fireRes.events.find((e) => e.type === 'asl.barrage.fired')?.payload as
      | BarrageFiredEvent
      | undefined;
    expect(firedEv?.anchorHex).toBe('uG4');
    expect(firedEv?.attackedHexes).toEqual(['uG6']);
  });

  it('Barrage and Creeping Barrage enforce illegal refusals (non-creeping, wrong direction, lifted, wrong phase, off-map)', () => {
    const { engine, state } = makeGame([], {
      startPhase: 'PFPh',
      ext: {
        barrages: {
          staticB: {
            id: 'staticB',
            side: 'ge',
            anchorHex: 'uF4',
            lineDir: 4,
            length: 5,
            fp: 12,
            creeping: false,
          },
          creepB: {
            id: 'creepB',
            side: 'ge',
            anchorHex: 'uA5',
            lineDir: 4,
            length: 5,
            fp: 16,
            creeping: true,
            creepDir: 6, // Off-map west from western edge uA5
          },
          liftedB: {
            id: 'liftedB',
            side: 'ge',
            anchorHex: 'uF4',
            lineDir: 4,
            length: 5,
            fp: 12,
            creeping: true,
            creepDir: 2,
            liftTurn: 1, // Lifts on Turn 1
          },
        },
      },
    });

    // Non-creeping barrage cannot creep
    expect(barrageCreepIllegal(engine.env(state), 'staticB', 2, 'ge')).toContain('Only a Creeping Barrage');
    // Wrong declared direction
    expect(barrageCreepIllegal(engine.env(state), 'creepB', 5, 'ge')).toContain('declared direction');
    // Off-map creep from western edge uA5
    expect(barrageCreepIllegal(engine.env(state), 'creepB', 6, 'ge')).toContain('off the map');
    // Lifted barrage cannot fire or creep
    expect(barrageFireIllegal(engine.env(state), 'liftedB', 'ge')).toContain('lifted');
    expect(barrageCreepIllegal(engine.env(state), 'liftedB', 2, 'ge')).toContain('lifted');
    // Wrong side cannot fire
    expect(barrageFireIllegal(engine.env(state), 'staticB', 'ru')).toContain('PFPh or DFPh');

    // Wrong phase (MPh) refuses both fire and creep
    const { engine: engMph, state: mphState } = makeGame([], {
      startPhase: 'MPh',
      ext: {
        barrages: {
          cb: {
            id: 'cb',
            side: 'ge',
            anchorHex: 'uF4',
            lineDir: 4,
            length: 5,
            fp: 12,
            creeping: true,
            creepDir: 2,
          },
        },
      },
    });
    expect(barrageFireIllegal(engMph.env(mphState), 'cb', 'ge')).toContain('PFPh or DFPh');
    expect(barrageCreepIllegal(engMph.env(mphState), 'cb', 2, 'ge')).toContain('PFPh or DFPh');
  });
});
