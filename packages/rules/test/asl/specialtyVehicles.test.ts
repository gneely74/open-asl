import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, QueryEnv, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import type { FireAttackCtx } from '../../src/sk1/fire';
import { T } from '../../src/sk1/status';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import {
  BICYCLE_ROAD_MF_BONUS,
  CYCLE_TAG,
  DD_SCREEN_TAG,
  MOTORCYCLE_MP,
  aerosanTerrainRules,
  amphibiousSwampedByDr,
  amphibiousWaterMp,
  aslSpecialtyVehiclesModule,
  cycleDismountIllegal,
  cycleFireDrm,
  cycleKindOf,
  cycleMountIllegal,
  cycleRoadMfBonus,
  ddScreenIllegal,
  horseDrawnRules,
  isAerosan,
  isAmphibious,
  isDdScreenUp,
  isDdTank,
  isHorseDrawn,
  specialtyVehiclesState,
  type CycleDismountedEvent,
  type CycleMountedEvent,
  type DdScreenEvent,
} from '../../src/asl/specialtyVehicles';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const TEST_HEXES = {
  uM5: { terrain: 'open' },
  uN5: { terrain: 'water' },
  uO5: { terrain: 'woods' },
  uP5: { terrain: 'orchard' },
  uQ5: { terrain: 'ice' },
};

function envOf(engine: Engine, state: GameState): QueryEnv {
  return {
    state,
    statics: engine.statics,
    query: (q, c, base) => engine.query(state, q, c, base).value,
    explain: (q, c, base) => engine.query(state, q, c, base),
  };
}

function check(engine: Engine, state: GameState, action: Record<string, unknown>) {
  const d = engine.currentDecision(state)!;
  return engine.validate(state, { side: d.owner, decisionId: d.id, ...action } as never);
}

function makeAttack(overrides: Partial<FireAttackCtx> = {}): FireAttackCtx {
  return {
    mode: 'prep',
    side: 'ge',
    target: 'uM5',
    parts: [{ piece: 'g1', firer: 'g1', kind: 'inherent', hex: 'uM3', range: 4, dist: 2 }],
    targets: ['r1'],
    hindrance: 0,
    ...overrides,
  };
}

function setup(opts: { pieces?: PieceSpec[]; phase?: string } = {}) {
  return makeEngine({
    board: 'u',
    terrain: TEST_HEXES,
    scenario: RU_GE,
    modules: ASL,
    startPhase: opts.phase ?? 'MPh',
    pieces: opts.pieces ?? [
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uM5' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
    ],
  });
}

describe('Full ASL Specialty Vehicles (ASLRB D12, D15–D17)', () => {
  it('evaluates Horse-Drawn Transport rules for wagons, combined wagons, sledges, and normal AFVs (ASLRB D12)', () => {
    const { engine, state } = setup({
      phase: 'PFPh',
      pieces: [
        { id: 'w1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0, horseDrawn: true } },
        {
          id: 'w2',
          def: 'ru.T34M43',
          side: 'ru',
          hex: 'uM5',
          tags: { vca: 0, ca: 0, wagon: true, combinedWagons: true, [T.cx]: true },
        },
        { id: 'sl1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0, sledge: true } },
        { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
      ],
    });
    const env = envOf(engine, state);

    expect(isHorseDrawn(env, 'w1')).toBe(true);
    expect(isHorseDrawn(env, 'w2')).toBe(true);
    expect(isHorseDrawn(env, 'sl1')).toBe(true);
    expect(isHorseDrawn(env, 't1')).toBe(false);

    const rWagon = horseDrawnRules(env, 'w1');
    expect(rWagon.isHorseDrawn).toBe(true);
    expect(rWagon.usesMf).toBe(true);
    expect(rWagon.canReverse).toBe(false);
    expect(rWagon.canEsb).toBe(false);
    expect(rWagon.leavesWreck).toBe(false);
    expect(rWagon.unarmored).toBe(true);
    expect(rWagon.canTow).toBe(true);
    expect(rWagon.towingNumber).toBe(1);
    expect(rWagon.targetSize).toBe('normal');
    expect(rWagon.canGallop).toBe(true);
    expect(rWagon.gallopWreckCheckDr).toBe(6);
    expect(rWagon.horsePanicApplicable).toBe(true);
    expect(rWagon.snowMpPenaltyExempt).toBe(false);

    const rCombined = horseDrawnRules(env, 'w2');
    expect(rCombined.towingNumber).toBe(2);
    expect(rCombined.targetSize).toBe('large');
    expect(rCombined.canGallop).toBe(false);

    const rSledge = horseDrawnRules(env, 'sl1');
    expect(rSledge.isSledge).toBe(true);
    expect(rSledge.towingNumber).toBe(2);
    expect(rSledge.snowMpPenaltyExempt).toBe(true);

    const rTank = horseDrawnRules(env, 't1');
    expect(rTank.isHorseDrawn).toBe(false);
    expect(rTank.canReverse).toBe(true);
    expect(rTank.canEsb).toBe(true);
  });

  it('supports Motorcycle and Bicycle mount/dismount lifecycle and tracks dismounted cycles (ASLRB D15)', () => {
    const { engine, state } = setup({
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uM5' },
        { id: 'rBroken', def: 'ru.447', side: 'ru', hex: 'uM5', tags: { [T.broken]: true } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
      ],
    });

    expect(cycleKindOf(state.pieces['r1']!)).toBeNull();
    expect(cycleMountIllegal(envOf(engine, state), 'rBroken', 'motorcycle', 'ru')).toMatch(/broken/i);
    expect(cycleDismountIllegal(envOf(engine, state), 'r1', 'ru')).toMatch(/not mounted/i);

    // Mount motorcycle.
    const mntRes = act(engine, state, { type: 'cycle.mount', unit: 'r1', kind: 'motorcycle' });
    const mntEv = mntRes.events.find((e: GameEvent) => e.type === 'asl.cycle.mounted')?.payload as CycleMountedEvent;
    expect(mntEv).toEqual({ unit: 'r1', kind: 'motorcycle', hex: 'uM5' });
    expect(cycleKindOf(mntRes.state.pieces['r1']!)).toBe('motorcycle');
    expect(mntRes.state.pieces['r1']!.tags[CYCLE_TAG]).toBe('motorcycle');
    expect(cycleMountIllegal(envOf(engine, mntRes.state), 'r1', 'bicycle', 'ru')).toMatch(/already mounted/i);

    // Dismount leaves an unmounted motorcycle in uM5.
    const disRes = act(engine, mntRes.state, { type: 'cycle.dismount', unit: 'r1' });
    const disEv = disRes.events.find((e: GameEvent) => e.type === 'asl.cycle.dismounted')
      ?.payload as CycleDismountedEvent;
    expect(disEv).toEqual({ unit: 'r1', kind: 'motorcycle', hex: 'uM5' });
    expect(cycleKindOf(disRes.state.pieces['r1']!)).toBeNull();
    expect(specialtyVehiclesState(envOf(engine, disRes.state)).dismountedCycles['uM5']?.motorcycle).toBe(1);

    // Remount picks up the dismounted motorcycle and clears the hex count.
    const reMnt = act(engine, disRes.state, { type: 'cycle.mount', unit: 'r1', kind: 'motorcycle' });
    expect(cycleKindOf(reMnt.state.pieces['r1']!)).toBe('motorcycle');
    expect(specialtyVehiclesState(envOf(engine, reMnt.state)).dismountedCycles['uM5']).toBeUndefined();
  });

  it('applies Motorcycle 16 MP, Bicycle +2 road MF bonus, no-fire lock, and -1 mounted fire DRM (ASLRB D15)', () => {
    const { engine, state } = setup({
      phase: 'PFPh',
      pieces: [
        { id: 'rMoto', def: 'ru.447', side: 'ru', hex: 'uM5', tags: { [CYCLE_TAG]: 'motorcycle' } },
        { id: 'rBike', def: 'ru.447', side: 'ru', hex: 'uM5', tags: { [CYCLE_TAG]: 'bicycle' } },
        { id: 'rFoot', def: 'ru.447', side: 'ru', hex: 'uM5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
      ],
    });

    expect(cycleRoadMfBonus('bicycle')).toBe(BICYCLE_ROAD_MF_BONUS);
    expect(cycleRoadMfBonus('motorcycle')).toBe(0);

    // MF/MP allowances via unit.mf query.
    expect(engine.query(state, 'unit.mf', { unit: 'rMoto', stack: ['rMoto'], doubleTime: false }, 0).value).toBe(
      MOTORCYCLE_MP,
    );
    expect(engine.query(state, 'unit.mf', { unit: 'rBike', stack: ['rBike'], doubleTime: false }, 0).value).toBe(6);
    expect(engine.query(state, 'unit.mf', { unit: 'rFoot', stack: ['rFoot'], doubleTime: false }, 0).value).toBe(4);

    // Mounted cycle riders cannot fire on the IFT (D15.6).
    const motoFireIllegal = engine.query(
      state,
      'fire.illegal',
      { decl: { units: ['rMoto'], sw: [], target: 'uM3' }, mode: 'prep', side: 'ru' },
      null,
    ).value;
    expect(motoFireIllegal).toMatch(/cycle riders may not fire/i);

    const bikeFireIllegal = engine.query(
      state,
      'fire.illegal',
      { decl: { units: ['rBike'], sw: [], target: 'uM3' }, mode: 'prep', side: 'ru' },
      null,
    ).value;
    expect(bikeFireIllegal).toMatch(/cycle riders may not fire/i);

    // -1 IFT DRM when fired upon while mounted (D15.5).
    expect(cycleFireDrm(state.pieces['rMoto']!)).toBe(-1);
    expect(cycleFireDrm(state.pieces['rBike']!)).toBe(-1);
    expect(cycleFireDrm(state.pieces['rFoot']!)).toBe(0);

    const motoDrm = engine.query(
      state,
      'fire.unitDrm',
      { attack: makeAttack({ targets: ['rMoto'] }), unit: 'rMoto' },
      0,
    ).value;
    const footDrm = engine.query(
      state,
      'fire.unitDrm',
      { attack: makeAttack({ targets: ['rFoot'] }), unit: 'rFoot' },
      0,
    ).value;
    expect(motoDrm - footDrm).toBe(-1);
  });

  it('allows amphibious vehicles to enter Water Obstacle hexes at 1 MP and evaluates swamping DR (ASLRB D16)', () => {
    const { engine, state } = setup({
      pieces: [
        { id: 'amp1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0, amphibious: true } },
        { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
      ],
    });
    const env = envOf(engine, state);

    expect(isAmphibious(env, 'amp1')).toBe(true);
    expect(isDdTank(env, 'amp1')).toBe(false);
    expect(isAmphibious(env, 't1')).toBe(false);

    // Water obstacle hex uN5: 1 amphibious MP for amphibian, Infinity for standard tank.
    expect(amphibiousWaterMp(env, 'amp1', 'uN5')).toBe(1);
    expect(amphibiousWaterMp(env, 't1', 'uN5')).toBe(Infinity);
    // Land hex uM5: 0 water MP.
    expect(amphibiousWaterMp(env, 'amp1', 'uM5')).toBe(0);

    // Swamping check on high DR (12 in calm water, >= 11 in rough water).
    expect(amphibiousSwampedByDr(11, false)).toBe(false);
    expect(amphibiousSwampedByDr(12, false)).toBe(true);
    expect(amphibiousSwampedByDr(10, true)).toBe(false);
    expect(amphibiousSwampedByDr(11, true)).toBe(true);
  });

  it('toggles DD Tank flotation screens via amphibian.ddScreen and locks MA fire while erect (ASLRB D16.1–D16.12)', () => {
    const { engine, state } = setup({
      pieces: [
        {
          id: 'dd1',
          def: 'ru.T34M43',
          side: 'ru',
          hex: 'uM5',
          tags: { vca: 0, ca: 0, ddTank: true, [DD_SCREEN_TAG]: true },
        },
        {
          id: 'ddWater',
          def: 'ru.T34M43',
          side: 'ru',
          hex: 'uN5',
          tags: { vca: 0, ca: 0, ddTank: true, [DD_SCREEN_TAG]: true },
        },
        { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
      ],
    });
    const env0 = envOf(engine, state);

    // With screen erect: amphibious, enters water at 1 MP, MA fire is locked.
    expect(isDdTank(env0, 'dd1')).toBe(true);
    expect(isDdScreenUp(state.pieces['dd1']!)).toBe(true);
    expect(isAmphibious(env0, 'dd1')).toBe(true);
    expect(amphibiousWaterMp(env0, 'dd1', 'uN5')).toBe(1);

    const maBlocked = engine.query(
      state,
      'ordnance.maIllegal',
      { shot: { weapon: 'dd1', target: 'uM3', ammo: 'HE', targetType: 'ITT' }, mode: 'prep', side: 'ru' },
      null,
    ).value;
    expect(maBlocked).toMatch(/flotation screens are erect/i);

    // Cannot drop screen while in a Water Obstacle (uN5) or on a non-DD tank.
    expect(ddScreenIllegal(env0, 'ddWater', false, 'ru')).toMatch(/land hex/i);
    expect(ddScreenIllegal(env0, 't1', false, 'ru')).toMatch(/only a dd tank/i);
    expect(check(engine, state, { type: 'amphibian.ddScreen', vehicle: 'dd1', up: true })).toMatch(/already erect/i);

    // Drop screen on land hex uM5 via amphibian.ddScreen.
    const dropRes = act(engine, state, { type: 'amphibian.ddScreen', vehicle: 'dd1', up: false });
    const ev = dropRes.events.find((e: GameEvent) => e.type === 'asl.amphibian.ddScreen')?.payload as DdScreenEvent;
    expect(ev).toEqual({ vehicle: 'dd1', up: false, hex: 'uM5' });
    expect(isDdScreenUp(dropRes.state.pieces['dd1']!)).toBe(false);
    expect(isAmphibious(envOf(engine, dropRes.state), 'dd1')).toBe(false);
    expect(amphibiousWaterMp(envOf(engine, dropRes.state), 'dd1', 'uN5')).toBe(Infinity);
    expect(specialtyVehiclesState(envOf(engine, dropRes.state)).ddScreens['dd1']).toBe(false);

    // Once screens are dropped, DD screen MA lock is lifted.
    const maAfter = engine.query(
      dropRes.state,
      'ordnance.maIllegal',
      { shot: { weapon: 'dd1', target: 'uM3', ammo: 'HE', targetType: 'ITT' }, mode: 'prep', side: 'ru' },
      null,
    ).value;
    expect(maAfter).toBeNull();
  });

  it('enforces Aerosan snow-only movement, terrain costs, Wreck Checks, and no Reverse/Bog (ASLRB D17)', () => {
    const { engine, state } = setup({
      pieces: [
        { id: 'ae1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0, aerosan: true } },
        { id: 't1', def: 'ru.T34M43', side: 'ru', hex: 'uM5', tags: { vca: 0, ca: 0 } },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM3' },
      ],
    });
    const env = envOf(engine, state);

    expect(isAerosan(env, 'ae1')).toBe(true);
    expect(isAerosan(env, 't1')).toBe(false);

    // Without snow: cannot move anywhere (D17.2).
    const noSnow = aerosanTerrainRules(env, 'ae1', 'uM5', false);
    expect(noSnow.isAerosan).toBe(true);
    expect(noSnow.canMove).toBe(false);
    expect(noSnow.mpCost).toBe(Infinity);
    expect(noSnow.canReverse).toBe(false);
    expect(noSnow.reason).toMatch(/snow/i);

    // With snow: Open Ground (uM5) and Ice (uQ5) cost 1 MP, no Wreck Check, Bog & Snow penalty exempt.
    const openSnow = aerosanTerrainRules(env, 'ae1', 'uM5', true);
    expect(openSnow.canMove).toBe(true);
    expect(openSnow.mpCost).toBe(1);
    expect(openSnow.wreckCheckRequired).toBe(false);
    expect(openSnow.bogExempt).toBe(true);
    expect(openSnow.canReverse).toBe(false);
    expect(openSnow.canBypass).toBe(false);
    expect(openSnow.maxVcaHexspines).toBe(1);
    expect(openSnow.snowMpPenaltyExempt).toBe(true);

    const iceSnow = aerosanTerrainRules(env, 'ae1', 'uQ5', true);
    expect(iceSnow.canMove).toBe(true);
    expect(iceSnow.mpCost).toBe(1);

    // Orchard (uP5) in snow: 3 MP + Wreck Check (D17.22).
    const orchardSnow = aerosanTerrainRules(env, 'ae1', 'uP5', true);
    expect(orchardSnow.canMove).toBe(true);
    expect(orchardSnow.mpCost).toBe(3);
    expect(orchardSnow.wreckCheckRequired).toBe(true);

    // Woods (uO5) in snow: prohibited (D17.2, D17.21).
    const woodsSnow = aerosanTerrainRules(env, 'ae1', 'uO5', true);
    expect(woodsSnow.canMove).toBe(false);
    expect(woodsSnow.mpCost).toBe(Infinity);
    expect(woodsSnow.reason).toMatch(/cannot enter/i);
  });
});
