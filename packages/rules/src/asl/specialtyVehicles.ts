import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { locOf } from '../common/location';
import { byId, defOf, hexOf, isVehicleDef, personnelInHex, statics } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { inMelee, isBroken, isCx, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { isWoodsRoad, terrainOf } from '../sk1/terrain';
import { crewCanAct, isWreck, moverDef } from '../sk3/status';
import { isWaterObstacle } from './bridges';

/*
 * Full ASL Specialty Vehicles (ASLRB D12, D15–D17).
 *
 * - D12 Horse-Drawn Transport: Wagons (and Sledges in Snow, D12.5) are unarmored vehicles that
 *   expend MF rather than MP (no start/stop cost, 1 MF per VCA hexspine), leave no wreck when
 *   destroyed, cannot use Reverse movement or ESB, may tow Guns (two combined wagons have T2 and
 *   Large Target Size, D12.2–D12.3), and may declare a Gallop for +1/2 MF at CX with a Wreck
 *   Check dr (6 = eliminated, D12.4).
 * - D15 Motorcycles & Bicycles: Good Order Personnel may mount/dismount motorcycles or bicycles
 *   during their MPh (`cycle.mount` / `cycle.dismount`). Motorcycles have a 16 MP allotment;
 *   bicycles use Infantry MF with a +2 road MF bonus (D15.81). Mounted cycle riders cannot fire
 *   on the IFT (D15.6) and suffer a -1 IFT/To Hit DRM while mounted (D15.5).
 * - D16 DD Tanks & Amphibians: Amphibious vehicles enter Water Obstacle / River hexes at 1
 *   amphibious MP without bogging (D16.21) and present a Very Small (+2 TH) HD target in water
 *   (D16.3). DD tanks are amphibious only while their flotation screens are erect (`ddScreen`,
 *   toggled via `amphibian.ddScreen`, D16.1–D16.11), cannot fire their MA/MG or enter woods/
 *   building/rubble/brush/orchard while screens are erect (D16.12), and risk swamping on high DR.
 * - D17 Aerosans: Propeller-driven ski sledges that can only move when Ground Snow or Deep Snow
 *   is in effect (D17.2), pay no extra snow MP, are exempt from Bog (D17.24), cannot use Reverse
 *   or Bypass movement (D17.21), and are limited to 1-hexspine VCA changes (D17.25).
 */

export const SPECIALTY_VEHICLES_EXT = 'asl.specialtyVehicles';
export const CYCLE_TAG = 'cycle';
export const DD_SCREEN_TAG = 'ddScreen';

export const MOTORCYCLE_MP = 16;
export const BICYCLE_ROAD_MF_BONUS = 2;

export type CycleKind = 'motorcycle' | 'bicycle';

export type CycleMountAction = Action & {
  type: 'cycle.mount';
  unit: PieceId;
  kind: CycleKind;
};

export type CycleDismountAction = Action & {
  type: 'cycle.dismount';
  unit: PieceId;
};

export type DdScreenAction = Action & {
  type: 'amphibian.ddScreen';
  vehicle: PieceId;
  up: boolean;
};

export interface CycleMountedEvent {
  unit: PieceId;
  kind: CycleKind;
  hex: HexId;
}

export interface CycleDismountedEvent {
  unit: PieceId;
  kind: CycleKind;
  hex: HexId;
}

export interface DdScreenEvent {
  vehicle: PieceId;
  up: boolean;
  hex: HexId;
}

export interface SpecialtyVehiclesState {
  /** Unmounted / abandoned cycles available per hex by kind (ASLRB D15). */
  dismountedCycles: Record<HexId, Partial<Record<CycleKind, number>>>;
  /** Recorded DD tank screen state transitions by vehicle id (ASLRB D16.11). */
  ddScreens: Record<PieceId, boolean>;
}

export interface HorseDrawnRulesSummary {
  isHorseDrawn: boolean;
  isSledge: boolean;
  usesMf: boolean;
  canReverse: boolean;
  canEsb: boolean;
  leavesWreck: boolean;
  unarmored: boolean;
  canTow: boolean;
  towingNumber: number;
  targetSize: 'normal' | 'large';
  canGallop: boolean;
  gallopWreckCheckDr: number;
  horsePanicApplicable: boolean;
  snowMpPenaltyExempt: boolean;
}

export interface AerosanTerrainRulesSummary {
  isAerosan: boolean;
  canMove: boolean;
  mpCost: number;
  wreckCheckRequired: boolean;
  bogExempt: boolean;
  canReverse: boolean;
  canBypass: boolean;
  maxVcaHexspines: number;
  snowMpPenaltyExempt: boolean;
  reason: string | null;
}

type SpecialtyVehicleDef = VehicleDef & {
  specialty?: 'horseDrawn' | 'amphibian' | 'ddTank' | 'aerosan';
  horseDrawn?: boolean;
  wagon?: boolean;
  sledge?: boolean;
  amphibious?: boolean;
  ddTank?: boolean;
  aerosan?: boolean;
};

const EMPTY_STATE: SpecialtyVehiclesState = {
  dismountedCycles: {},
  ddScreens: {},
};

const VALID_CYCLE_KINDS = new Set<string>(['motorcycle', 'bicycle']);

const WATER_TERRAINS = new Set([
  'water',
  'water_obstacle',
  'water-obstacle',
  'river',
  'deep_water',
  'deep-water',
  'pond',
  'ocean',
  'stream-flooded',
]);

const DD_SCREEN_PROHIBITED_TERRAINS = new Set([
  'building',
  'stone_building',
  'wooden_building',
  'rubble',
  'stone_rubble',
  'wooden_rubble',
  'woods',
  'brush',
  'orchard',
  'jungle',
  'jungle-light',
  'bamboo',
]);

const AEROSAN_PROHIBITED_TERRAINS = new Set([
  'gully',
  'stream',
  'stream-dry',
  'stream-shallow',
  'stream-deep',
  'stream-flooded',
  'woods',
  'building',
  'stone_building',
  'wooden_building',
  'rubble',
  'stone_rubble',
  'wooden_rubble',
  'marsh',
  'water',
  'water_obstacle',
  'water-obstacle',
  'river',
  'pond',
  'ocean',
  'crag',
  'cliff',
]);

function isPersonnelUnit(env: QueryEnv, p: Piece): boolean {
  return !isVehicleDef(defOf(env, p)) && (!!mmc(env, p) || !!smc(env, p));
}

function vehicleDefOf(env: QueryEnv, vehicleId: PieceId): { p: Piece; d: SpecialtyVehicleDef } | null {
  const p = env.state.pieces[vehicleId];
  if (!p) return null;
  const d = moverDef(env, p) as SpecialtyVehicleDef | null;
  if (!d) return null;
  return { p, d };
}

function isWaterHex(env: QueryEnv, hex: HexId): boolean {
  if (isWaterObstacle(env, hex)) return true;
  const mapHex = statics(env).map.hex(hex);
  if (!mapHex) return false;
  if (WATER_TERRAINS.has(mapHex.terrain)) return true;
  const t = terrainOf(env, hex);
  return WATER_TERRAINS.has(t.id);
}

/** Current Specialty Vehicles state from `state.ext[SPECIALTY_VEHICLES_EXT]`. */
export function specialtyVehiclesState(env: QueryEnv): SpecialtyVehiclesState {
  return (env.state.ext[SPECIALTY_VEHICLES_EXT] as SpecialtyVehiclesState | undefined) ?? EMPTY_STATE;
}

// ---------------------------------------------------------------------------
// ASLRB D12 — Horse-Drawn Transport
// ---------------------------------------------------------------------------

/** True if `vehicleId` is Horse-Drawn Transport (Wagon or Sledge; ASLRB D12.1, D12.5). */
export function isHorseDrawn(env: QueryEnv, vehicleId: PieceId): boolean {
  const found = vehicleDefOf(env, vehicleId);
  if (!found) return false;
  const { p, d } = found;
  return (
    d.horseDrawn === true ||
    d.wagon === true ||
    d.sledge === true ||
    d.specialty === 'horseDrawn' ||
    p.tags['horseDrawn'] === true ||
    p.tags['wagon'] === true ||
    p.tags['sledge'] === true
  );
}

/**
 * Rules summary for Horse-Drawn Transport (ASLRB D12.1–D12.5):
 * MF expenditure, Gun towing/limber, horse team panic/casualties, Gallop Wreck Check,
 * and prohibition on Reverse movement and ESB.
 */
export function horseDrawnRules(env: QueryEnv, vehicleId: PieceId): HorseDrawnRulesSummary {
  const hd = isHorseDrawn(env, vehicleId);
  if (!hd) {
    return {
      isHorseDrawn: false,
      isSledge: false,
      usesMf: false,
      canReverse: true,
      canEsb: true,
      leavesWreck: true,
      unarmored: false,
      canTow: false,
      towingNumber: 0,
      targetSize: 'normal',
      canGallop: false,
      gallopWreckCheckDr: 0,
      horsePanicApplicable: false,
      snowMpPenaltyExempt: false,
    };
  }
  const { p, d } = vehicleDefOf(env, vehicleId)!;
  const isSledge = d.sledge === true || p.tags['sledge'] === true;
  const combined = p.tags['combinedWagons'] === true;
  return {
    isHorseDrawn: true,
    isSledge,
    usesMf: true,
    canReverse: false,
    canEsb: false,
    leavesWreck: false,
    unarmored: true,
    canTow: true,
    towingNumber: combined || isSledge ? 2 : 1,
    targetSize: combined ? 'large' : 'normal',
    canGallop: !isCx(p) && !isWreck(p),
    gallopWreckCheckDr: 6,
    horsePanicApplicable: true,
    snowMpPenaltyExempt: isSledge,
  };
}

// ---------------------------------------------------------------------------
// ASLRB D15 — Motorcycles & Bicycles
// ---------------------------------------------------------------------------

/** Returns `'motorcycle'` or `'bicycle'` if `p` is mounted on a cycle, else `null` (ASLRB D15). */
export function cycleKindOf(p: Piece): CycleKind | null {
  const raw = p.tags[CYCLE_TAG];
  return raw === 'motorcycle' || raw === 'bicycle' ? raw : null;
}

/**
 * Road MF bonus for a cycle kind (ASLRB D15.1, D15.81):
 * - `'bicycle'`: +2 MF bonus on road (halved road MF / road bonus).
 * - `'motorcycle'`: 0 (motorcycles use a 16 MP vehicular allotment rather than an Infantry road MF bonus).
 */
export function cycleRoadMfBonus(kind: CycleKind): number {
  return kind === 'bicycle' ? BICYCLE_ROAD_MF_BONUS : 0;
}

/**
 * IFT / To Hit DRM when firing at a mounted cycle rider (ASLRB D15.5, D15.8):
 * -1 while mounted on a motorcycle or bicycle, 0 otherwise.
 */
export function cycleFireDrm(p: Piece): number {
  return cycleKindOf(p) ? -1 : 0;
}

/** Why `unitId` of `side` may not mount a cycle of `kind` now, or `null` if legal (ASLRB D15). */
export function cycleMountIllegal(env: QueryEnv, unitId: PieceId, kind: CycleKind, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Mounting a cycle is only allowed during the owner's MPh (ASLRB D15)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may mount a cycle during their MPh (ASLRB D15)';
  }
  if (!VALID_CYCLE_KINDS.has(kind)) {
    return 'Invalid cycle kind: must be motorcycle or bicycle (ASLRB D15)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may mount a cycle (ASLRB D15)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB D15)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB D15)';
  if (cycleKindOf(u) !== null) return 'Unit is already mounted on a cycle (ASLRB D15)';
  if (isBroken(u)) return 'A broken unit cannot mount a cycle (ASLRB D15)';
  if (isPinned(u)) return 'A pinned unit cannot mount a cycle (ASLRB D15)';
  if (inMelee(env, locOf(env.state, u))) return 'A unit in Melee cannot mount a cycle (ASLRB D15)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Personnel may mount a cycle (ASLRB D15)';
  return null;
}

/** Why `unitId` of `side` may not dismount from its cycle now, or `null` if legal (ASLRB D15). */
export function cycleDismountIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Dismounting a cycle is only allowed during the owner's MPh (ASLRB D15)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may dismount a cycle during their MPh (ASLRB D15)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may dismount a cycle (ASLRB D15)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB D15)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB D15)';
  if (cycleKindOf(u) === null) return 'Unit is not mounted on a cycle (ASLRB D15)';
  if (isBroken(u)) return 'A broken unit cannot voluntarily dismount (ASLRB D15.53)';
  if (isPinned(u)) return 'A pinned unit cannot dismount a cycle (ASLRB D15)';
  if (inMelee(env, locOf(env.state, u))) return 'A unit in Melee cannot dismount a cycle (ASLRB D15)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Personnel may dismount a cycle (ASLRB D15)';
  return null;
}

// ---------------------------------------------------------------------------
// ASLRB D16 — DD Tanks & Amphibians
// ---------------------------------------------------------------------------

/** True if `vehicleId` is a DD Tank (ASLRB D16.1). */
export function isDdTank(env: QueryEnv, vehicleId: PieceId): boolean {
  const found = vehicleDefOf(env, vehicleId);
  if (!found) return false;
  const { p, d } = found;
  return d.ddTank === true || d.specialty === 'ddTank' || p.tags['ddTank'] === true;
}

/** True if a DD Tank's flotation screens are currently erect (`tags.ddScreen === true`; ASLRB D16.1). */
export function isDdScreenUp(p: Piece): boolean {
  return p.tags[DD_SCREEN_TAG] === true;
}

/**
 * True if `vehicleId` is currently amphibious (ASLRB D16.1–D16.2):
 * - A non-DD amphibian (`amphibious: true`) is always amphibious.
 * - A DD tank is amphibious ONLY while its flotation screens are erect (`tags.ddScreen === true`, D16.1).
 */
export function isAmphibious(env: QueryEnv, vehicleId: PieceId): boolean {
  const found = vehicleDefOf(env, vehicleId);
  if (!found) return false;
  const { p, d } = found;
  if (isDdTank(env, vehicleId)) {
    return isDdScreenUp(p);
  }
  return d.amphibious === true || d.specialty === 'amphibian' || p.tags['amphibious'] === true;
}

/**
 * Movement Point cost for `vehicleId` entering `hex` with respect to Water Obstacles (ASLRB D16.21):
 * - Returns `1` (1 amphibious MP, no Bog) for an amphibious vehicle entering a Water Obstacle / River hex.
 * - Returns `Infinity` for a non-amphibious vehicle (or DD tank with screens dropped) entering a Water Obstacle.
 * - Returns `0` for non-water land hexes.
 */
export function amphibiousWaterMp(env: QueryEnv, vehicleId: PieceId, hex: HexId): number {
  if (!isWaterHex(env, hex)) return 0;
  return isAmphibious(env, vehicleId) ? 1 : Infinity;
}

/**
 * Swamping check for DD tanks / amphibians in Water Obstacles (ASLRB D16):
 * High Original DR (12 in calm water, >= 11 in rough water) swamps/sinks the vehicle.
 */
export function amphibiousSwampedByDr(dr: number, roughWater = false): boolean {
  return dr >= (roughWater ? 11 : 12);
}

/** Why `vehicleId` of `side` may not toggle its DD flotation screen to `up` now, or `null` if legal (ASLRB D16.11). */
export function ddScreenIllegal(env: QueryEnv, vehicleId: PieceId, up: boolean, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Raising or dropping DD flotation screens is only allowed during the owner's MPh (ASLRB D16.11)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may toggle DD flotation screens during their MPh (ASLRB D16.11)';
  }
  const found = vehicleDefOf(env, vehicleId);
  if (!found || !isDdTank(env, vehicleId)) {
    return 'Only a DD tank has flotation screens (ASLRB D16.1)';
  }
  const { p } = found;
  if (p.side !== side) return 'Not your vehicle (ASLRB D16.11)';
  if (p.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB D16.11)';
  if (isWreck(p)) return 'A wreck cannot toggle DD flotation screens (ASLRB D16.11)';
  if (!crewCanAct(p)) return 'A Shocked or Stunned crew cannot toggle DD flotation screens (ASLRB D16.11)';
  if (isDdScreenUp(p) === up) {
    return up
      ? 'DD flotation screens are already erect (ASLRB D16.11)'
      : 'DD flotation screens are already dropped (ASLRB D16.11)';
  }
  const hex = hexOf(env.state, p)!;
  if (isWaterHex(env, hex)) {
    return up
      ? 'DD flotation screens cannot be raised while in a Water Obstacle (ASLRB D16.11)'
      : 'DD flotation screens may only be dropped on a land hex, not in a Water Obstacle (ASLRB D16.11)';
  }
  return null;
}

// ---------------------------------------------------------------------------
// ASLRB D17 — Aerosans
// ---------------------------------------------------------------------------

/** True if `vehicleId` is an Aerosan (motorized ski sledge; ASLRB D17.1). */
export function isAerosan(env: QueryEnv, vehicleId: PieceId): boolean {
  const found = vehicleDefOf(env, vehicleId);
  if (!found) return false;
  const { p, d } = found;
  return d.aerosan === true || d.specialty === 'aerosan' || p.tags['aerosan'] === true;
}

/**
 * Terrain & movement rules for an Aerosan entering `hex` under `isSnow` (ASLRB D17.2–D17.25):
 * - Cannot move unless Ground Snow or Deep Snow is in effect (`isSnow === true`, D17.2).
 * - Prohibited from gullies, streams, woods (except woods-road), buildings, rubble, marsh, water (except ice).
 * - Pays 1 MP in Open Ground / Ice / Bridges / Runways / Railroads / Shellholes, 2 MP on woods-/brush-/orchard-road,
 *   3 MP in Orchard, with Wreck Check where required (D17.22).
 * - Exempt from Bog (D17.24) and Snow MP penalties, no Reverse or Bypass (D17.21), max 1-hexspine VCA change (D17.25).
 */
export function aerosanTerrainRules(
  env: QueryEnv,
  vehicleId: PieceId,
  hex: HexId,
  isSnow: boolean,
): AerosanTerrainRulesSummary {
  const aero = isAerosan(env, vehicleId);
  if (!aero) {
    return {
      isAerosan: false,
      canMove: true,
      mpCost: 1,
      wreckCheckRequired: false,
      bogExempt: false,
      canReverse: true,
      canBypass: true,
      maxVcaHexspines: 6,
      snowMpPenaltyExempt: false,
      reason: null,
    };
  }

  if (!isSnow) {
    return {
      isAerosan: true,
      canMove: false,
      mpCost: Infinity,
      wreckCheckRequired: false,
      bogExempt: true,
      canReverse: false,
      canBypass: false,
      maxVcaHexspines: 1,
      snowMpPenaltyExempt: true,
      reason: 'Aerosans can only move when Ground Snow or Deep Snow is in effect (ASLRB D17.2)',
    };
  }

  const mapHex = statics(env).map.hex(hex);
  const rawTerrain = mapHex?.terrain;
  const isIce = rawTerrain === 'ice' || (mapHex?.features?.includes('ice') ?? false);
  if (isIce) {
    return {
      isAerosan: true,
      canMove: true,
      mpCost: 1,
      wreckCheckRequired: false,
      bogExempt: true,
      canReverse: false,
      canBypass: false,
      maxVcaHexspines: 1,
      snowMpPenaltyExempt: true,
      reason: null,
    };
  }

  const t = terrainOf(env, hex);
  const effectiveRaw = rawTerrain ?? t.id;
  const woodsRoad = isWoodsRoad(env, hex);

  if (woodsRoad || effectiveRaw === 'brush-road' || effectiveRaw === 'orchard-road' || effectiveRaw === 'plowed-road') {
    return {
      isAerosan: true,
      canMove: true,
      mpCost: 2,
      wreckCheckRequired: true,
      bogExempt: true,
      canReverse: false,
      canBypass: false,
      maxVcaHexspines: 1,
      snowMpPenaltyExempt: true,
      reason: null,
    };
  }

  if (AEROSAN_PROHIBITED_TERRAINS.has(effectiveRaw) || AEROSAN_PROHIBITED_TERRAINS.has(t.id) || t.building) {
    return {
      isAerosan: true,
      canMove: false,
      mpCost: Infinity,
      wreckCheckRequired: false,
      bogExempt: true,
      canReverse: false,
      canBypass: false,
      maxVcaHexspines: 1,
      snowMpPenaltyExempt: true,
      reason: `Aerosan cannot enter ${t.name} (ASLRB D17.2, D17.21)`,
    };
  }

  if (effectiveRaw === 'orchard' || t.id === 'orchard') {
    return {
      isAerosan: true,
      canMove: true,
      mpCost: 3,
      wreckCheckRequired: true,
      bogExempt: true,
      canReverse: false,
      canBypass: false,
      maxVcaHexspines: 1,
      snowMpPenaltyExempt: true,
      reason: null,
    };
  }

  return {
    isAerosan: true,
    canMove: true,
    mpCost: 1,
    wreckCheckRequired: false,
    bogExempt: true,
    canReverse: false,
    canBypass: false,
    maxVcaHexspines: 1,
    snowMpPenaltyExempt: true,
    reason: null,
  };
}

// ---------------------------------------------------------------------------
// Module Definition
// ---------------------------------------------------------------------------

export const aslSpecialtyVehiclesModule: RuleModule = {
  id: SPECIALTY_VEHICLES_EXT,
  ref: 'ASLRB D12, D15–D17',
  summary:
    'Full ASL Specialty Vehicles: Horse-Drawn Transport (D12), Motorcycles & Bicycles (D15), DD Tanks & Amphibians (D16), and Aerosans (D17).',
  requires: ['common.pieces', 'sk1.status', 'sk1.movement', 'sk1.fire', 'sk3.vehicles', 'sk3.vehicleFire'],
  install(r) {
    r.event<CycleMountedEvent>({
      type: 'asl.cycle.mounted',
      apply(d, payload) {
        const cur = (d.ext[SPECIALTY_VEHICLES_EXT] as SpecialtyVehiclesState | undefined) ?? EMPTY_STATE;
        const hexCounts = cur.dismountedCycles[payload.hex];
        const prevCount = hexCounts?.[payload.kind] ?? 0;
        if (prevCount <= 0) {
          d.ext[SPECIALTY_VEHICLES_EXT] = cur;
          return;
        }
        const nextHexCounts: Partial<Record<CycleKind, number>> = { ...hexCounts };
        if (prevCount <= 1) {
          delete nextHexCounts[payload.kind];
        } else {
          nextHexCounts[payload.kind] = prevCount - 1;
        }
        const nextByHex = { ...cur.dismountedCycles };
        if (Object.keys(nextHexCounts).length === 0) {
          delete nextByHex[payload.hex];
        } else {
          nextByHex[payload.hex] = nextHexCounts;
        }
        d.ext[SPECIALTY_VEHICLES_EXT] = {
          ...cur,
          dismountedCycles: nextByHex,
        } satisfies SpecialtyVehiclesState;
      },
    });

    r.event<CycleDismountedEvent>({
      type: 'asl.cycle.dismounted',
      apply(d, payload) {
        const cur = (d.ext[SPECIALTY_VEHICLES_EXT] as SpecialtyVehiclesState | undefined) ?? EMPTY_STATE;
        const hexCounts = cur.dismountedCycles[payload.hex] ?? {};
        const prevCount = hexCounts[payload.kind] ?? 0;
        d.ext[SPECIALTY_VEHICLES_EXT] = {
          ...cur,
          dismountedCycles: {
            ...cur.dismountedCycles,
            [payload.hex]: {
              ...hexCounts,
              [payload.kind]: prevCount + 1,
            },
          },
        } satisfies SpecialtyVehiclesState;
      },
    });

    r.event<DdScreenEvent>({
      type: 'asl.amphibian.ddScreen',
      apply(d, payload) {
        const cur = (d.ext[SPECIALTY_VEHICLES_EXT] as SpecialtyVehiclesState | undefined) ?? EMPTY_STATE;
        d.ext[SPECIALTY_VEHICLES_EXT] = {
          ...cur,
          ddScreens: {
            ...cur.ddScreens,
            [payload.vehicle]: payload.up,
          },
        } satisfies SpecialtyVehiclesState;
      },
    });

    // D15: Motorcycle 16 MP / Bicycle +2 MF road bonus on unit.mf query.
    r.contribute({
      id: 'asl.specialtyVehicles.motorcycleMf',
      query: 'unit.mf',
      layer: 155,
      ref: 'ASLRB D15.1',
      label: '16 MP (Motorcycle)',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && cycleKindOf(p) === 'motorcycle';
      },
      apply: () => MOTORCYCLE_MP,
    });

    r.contribute({
      id: 'asl.specialtyVehicles.bicycleMf',
      query: 'unit.mf',
      layer: 160,
      ref: 'ASLRB D15.81',
      label: '+2 MF (Bicycle road bonus)',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && cycleKindOf(p) === 'bicycle';
      },
      apply: (v) => v + BICYCLE_ROAD_MF_BONUS,
    });

    // D15.6 & D16.12: Mounted cycle riders cannot fire; DD tank with erect screens cannot fire vehicular MG.
    r.contribute({
      id: 'asl.specialtyVehicles.fireIllegal',
      query: 'fire.illegal',
      ref: 'ASLRB D15.6, D16.12',
      apply(v, { decl }, env) {
        if (v) return v;
        for (const uId of decl.units) {
          const p = env.state.pieces[uId];
          if (p && cycleKindOf(p) !== null) {
            return 'Mounted cycle riders may not fire (ASLRB D15.6)';
          }
        }
        for (const swId of decl.sw) {
          const sw = env.state.pieces[swId];
          if (!sw || sw.loc.kind !== 'held') continue;
          const holder = env.state.pieces[sw.loc.by];
          if (!holder) continue;
          if (cycleKindOf(holder) !== null) {
            return 'Mounted cycle riders may not fire SW (ASLRB D15.6)';
          }
          if (isDdTank(env, holder.id) && isDdScreenUp(holder)) {
            return 'A DD tank cannot fire while its flotation screens are erect (ASLRB D16.12)';
          }
        }
        return null;
      },
    });

    // D15.5: -1 IFT DRM vs mounted cycle riders.
    r.contribute({
      id: 'asl.specialtyVehicles.cycleFireDrm',
      query: 'fire.unitDrm',
      ref: 'ASLRB D15.5',
      label: '-1 vs mounted cycle rider',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && cycleFireDrm(p) !== 0;
      },
      apply: (v, { unit }, env) => v + cycleFireDrm(pieceOf(env, unit)),
    });

    // D15.5: -1 To Hit DRM vs mounted cycle riders.
    r.contribute({
      id: 'asl.specialtyVehicles.cycleThDrm',
      query: 'ordnance.thDrm',
      ref: 'ASLRB D15.5',
      label: '-1 vs mounted cycle rider',
      when: ({ target, moving, side }, env) => {
        if (moving && moving.length > 0) {
          return moving.some((id) => {
            const p = env.state.pieces[id];
            return !!p && cycleKindOf(p) !== null;
          });
        }
        return Object.values(env.state.pieces).some(
          (p) => p.side !== side && hexOf(env.state, p) === target && cycleKindOf(p) !== null,
        );
      },
      apply: (v) => v - 1,
    });

    // D16.12: DD tank with flotation screens erect cannot fire its Main Armament.
    r.contribute({
      id: 'asl.specialtyVehicles.ddScreenMaIllegal',
      query: 'ordnance.maIllegal',
      ref: 'ASLRB D16.12',
      apply(v, { shot }, env) {
        if (v) return v;
        const p = env.state.pieces[shot.weapon];
        if (!p) return null;
        if (isDdTank(env, p.id) && isDdScreenUp(p)) {
          return 'A DD tank cannot fire its Main Armament while its flotation screens are erect (ASLRB D16.12)';
        }
        return null;
      },
    });

    // D16.12: DD tank with flotation screens erect cannot enter woods/building/rubble/brush/orchard (except road hexsides).
    r.contribute({
      id: 'asl.specialtyVehicles.ddScreenStepIllegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB D16.12',
      apply(v, { ms, to }, env) {
        if (v) return v;
        const vehicleId = ms.units[0];
        const p = vehicleId ? env.state.pieces[vehicleId] : undefined;
        if (!p || !isDdTank(env, p.id) || !isDdScreenUp(p)) return null;
        if (isWoodsRoad(env, to)) return null;
        const t = terrainOf(env, to);
        const raw = statics(env).map.hex(to)?.terrain ?? t.id;
        if (DD_SCREEN_PROHIBITED_TERRAINS.has(raw) || DD_SCREEN_PROHIBITED_TERRAINS.has(t.id) || t.building) {
          return `A DD tank with erect flotation screens cannot enter ${t.name} (ASLRB D16.12)`;
        }
        return null;
      },
    });

    // Action: cycle.mount
    r.action<CycleMountAction>({
      type: 'cycle.mount',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const dismounted = specialtyVehiclesState(env).dismountedCycles;
        const out: { type: 'cycle.mount'; unit: PieceId; kind: CycleKind }[] = [];
        for (const hex of Object.keys(dismounted).sort()) {
          const counts = dismounted[hex];
          if (!counts) continue;
          for (const kind of ['motorcycle', 'bicycle'] as const) {
            if ((counts[kind] ?? 0) <= 0) continue;
            for (const u of personnelInHex(env, hex, d.owner).sort(byId)) {
              if (!cycleMountIllegal(env, u.id, kind, d.owner)) {
                out.push({ type: 'cycle.mount', unit: u.id, kind });
              }
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return cycleMountIllegal(env, a.unit, a.kind, a.side);
      },
      resolve(ctx: Ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, u)!;
        setTags(ctx, a.unit, { [CYCLE_TAG]: a.kind });
        ctx.emit('asl.cycle.mounted', { unit: a.unit, kind: a.kind, hex } satisfies CycleMountedEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: cycle.dismount
    r.action<CycleDismountAction>({
      type: 'cycle.dismount',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'cycle.dismount'; unit: PieceId }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side === d.owner && cycleKindOf(p) !== null && !cycleDismountIllegal(env, p.id, d.owner)) {
            out.push({ type: 'cycle.dismount', unit: p.id });
          }
        }
        return out;
      },
      validate(env, a) {
        return cycleDismountIllegal(env, a.unit, a.side);
      },
      resolve(ctx: Ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const kind = cycleKindOf(u)!;
        const hex = hexOf(ctx.state, u)!;
        setTags(ctx, a.unit, { [CYCLE_TAG]: null });
        ctx.emit('asl.cycle.dismounted', { unit: a.unit, kind, hex } satisfies CycleDismountedEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: amphibian.ddScreen
    r.action<DdScreenAction>({
      type: 'amphibian.ddScreen',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'amphibian.ddScreen'; vehicle: PieceId; up: boolean }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== d.owner || !isDdTank(env, p.id)) continue;
          const targetUp = !isDdScreenUp(p);
          if (!ddScreenIllegal(env, p.id, targetUp, d.owner)) {
            out.push({ type: 'amphibian.ddScreen', vehicle: p.id, up: targetUp });
          }
        }
        return out;
      },
      validate(env, a) {
        return ddScreenIllegal(env, a.vehicle, a.up, a.side);
      },
      resolve(ctx: Ctx, a) {
        const v = pieceOf(ctx, a.vehicle);
        const hex = hexOf(ctx.state, v)!;
        setTags(ctx, a.vehicle, { [DD_SCREEN_TAG]: a.up });
        ctx.emit('asl.amphibian.ddScreen', { vehicle: a.vehicle, up: a.up, hex } satisfies DdScreenEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });
  },
};
