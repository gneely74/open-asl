import { cubeEquals, type Action, type HexId, type PieceId, type QueryEnv, type RuleModule } from '@asl/engine';
import { noteOriginalDr } from '../common/dice';
import { acrossSide, mod6, sideToward } from '../common/hexCorners';
import { statics, vehiclesInHex } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { PHASE_DECISION } from '../common/turn';
import { moveInternals, moveState } from '../sk1/movement';
import { isBroken, isMalf, isPinned } from '../sk1/status';
import { inPlay } from '../sk1/terrain';
import { arcNeighbours } from '../sk2/arc';
import { T2 } from '../sk2/status';
import {
  T3,
  crewCanAct,
  hasSTUN,
  hasStunPlus1,
  inMotion,
  isBogged,
  isCe,
  isMobile,
  isMovingTarget,
  isRecalled,
  isShocked,
  isStunned,
  isWreck,
  moverDef,
  moverVca,
  vehicle,
  vehicleMgs,
} from '../sk3/status';
import { movingVehicle, vehicleEntryCost } from '../sk3/vehicleMove';
import { applyVehicleEffect, haltMover } from '../sk3/vehicleStatus';
import { prcOf, towedBy } from './prc';
import { noWindHex, type WindForce } from './wind';

/*
 * Full ASL Vehicle Combat & Movement Extras
 * (ASLRB D.8, D2.2–D2.24, D3.7, D5.341, D6.23–D6.24, D6.61–D6.63, D7.3, D10.3 / B25.2 / A24.61).
 *
 * - D.8 Collateral Attacks: Specific (D.8A: CE DRM only) vs General (D.8B: normal range/Hindrance/TEM/CE DRM)
 *   attacks against Vulnerable PRC and CE crews. Destroyed vehicles suffer no Collateral Attack; Shocked/Stunned
 *   crews/Passengers are exempt (Riders remain Vulnerable with 0 CE DRM).
 * - D2.2–D2.24 Reverse Movement: Entering one of the two rear Target Facing hexes (opposite VCA) at 4x (tracked),
 *   3x (truck), or 2x (armored car) entry MP cost (or `revMultiplier` override). Motorcycles and vehicles towing
 *   Guns may not Reverse. Switching between forward and Reverse movement in the same MPh costs 1 MP to stop + 1 MP
 *   to start (D2.23).
 * - D5.341 / D3.7 Recall Triggers: Detects Recall conditions (already Recalled / STUN, 1MT AFV Stunned, or MA
 *   permanently disabled with no functioning vehicular MGs).
 * - D6.24 Automatic Rider MC Bail Out: Any AFV Rider that fails a MC, is pinned, or is broken must Bail Out.
 * - D6.63 Firing from Halftracks / Carriers: BU armored halftrack/carrier Passengers cannot fire (D6.61–D6.62);
 *   CE Passengers fire at full FP while stationary (no Mounted Fire halving) and halved FP when moving/in Motion;
 *   truck Passengers halve for Mounted Fire (quartered moving); Riders halve for Mounted Fire (quartered moving).
 * - D7.3 Ramming: A mobile, actively moving armored AFV in its MPh may ram an enemy non-wreck vehicle in the same
 *   hex (`vmove.ram`), comparing Target Size and Front Hull AF to determine Immobilization / Wreck outcomes.
 * - D10.3 / B25.2 / A24.61 Burning Wreck Smoke Drift: In a Mild Breeze, a Burning Wreck (+2 Smoke Hindrance DRM)
 *   drifts Dispersed Smoke 2 hexes directly downwind (none in No Wind, Heavy Winds, or Interior Building hexes).
 */

export const VEHICLE_COMBAT_EXTRAS_EXT = 'asl.vehicleCombatExtras';

export type ReverseMoveAction = Action & {
  type: 'vmove.reverse';
  to: HexId;
};

export type RamAction = Action & {
  type: 'vmove.ram';
  target: PieceId;
};

export interface CollateralAttackEvent {
  vehicle: PieceId;
  targetUnit: PieceId;
  kind: 'specific' | 'general';
  drm: number;
}

export type RamVehicleOutcome = 'none' | 'immobilized' | 'wreck';

export interface RamEvent {
  attacker: PieceId;
  target: PieceId;
  hex: HexId;
  dr: [number, number];
  drm: number;
  final: number;
  attackerOutcome: RamVehicleOutcome;
  targetOutcome: RamVehicleOutcome;
}

export interface ReverseMoveEvent {
  vehicle: PieceId;
  from: HexId;
  to: HexId;
  mpCost: number;
  multiplier: number;
  directionSwitchMp: number;
}

export interface VehicleCombatExtrasState {
  /** Vehicles currently executing Reverse Movement this MPh (ASLRB D2.23). */
  reversing: Record<PieceId, boolean>;
  /** Vehicles that have already performed a Ram attack this MPh (ASLRB D7.3). */
  rammed: PieceId[];
}

export interface PassengerFireModifiers {
  canFire: boolean;
  reason?: string;
  fpMultiplier: number;
  drm: number;
}

export interface RamResolutionResult {
  dr: [number, number];
  drm: number;
  final: number;
  attackerOutcome: RamVehicleOutcome;
  targetOutcome: RamVehicleOutcome;
}

type ExtVehicleDef = VehicleDef & {
  revMultiplier?: number;
  motorcycle?: boolean;
  halftrack?: boolean;
  carrier?: boolean;
};

const EMPTY_STATE: VehicleCombatExtrasState = {
  reversing: {},
  rammed: [],
};

const HALFTRACK_OR_CARRIER_RE = /\b(halftrack|half-track|ht|carrier|bren|universal|m3a1|251|250|spw)\b/i;

const TARGET_SIZE_RANK: Record<VehicleDef['targetSize'], number> = {
  verySmall: -2,
  small: -1,
  normal: 0,
  large: 1,
  veryLarge: 2,
};

/** Current Vehicle Combat Extras per-MPh state. */
export function vehicleCombatExtrasState(env: QueryEnv): VehicleCombatExtrasState {
  return (env.state.ext[VEHICLE_COMBAT_EXTRAS_EXT] as VehicleCombatExtrasState | undefined) ?? EMPTY_STATE;
}

function isHalftrackOrCarrier(d: VehicleDef): boolean {
  const ext = d as ExtVehicleDef;
  if (ext.halftrack === true || ext.carrier === true) return true;
  return !d.unarmored && HALFTRACK_OR_CARRIER_RE.test(d.name);
}

/** Reverse Movement MP multiplier for `d` (ASLRB D2.21): 4x tracked, 3x truck, 2x armored car, or counter override. */
export function reverseMoveMultiplier(d: VehicleDef): number {
  const ext = d as ExtVehicleDef;
  if (typeof ext.revMultiplier === 'number' && ext.revMultiplier > 0) return ext.revMultiplier;
  if (d.tracked) return 4;
  if (d.unarmored) return 3;
  return 2;
}

/** Extra MP needed to switch from forward movement to Reverse Movement in the same MPh (ASLRB D2.23: 1 stop + 1 start). */
function reverseDirectionSwitchMp(env: QueryEnv, vehicleId: PieceId): number {
  const ms = moveState(env);
  if (!ms?.vehicle || ms.units[0] !== vehicleId) return 0;
  if (ms.hexesEntered <= 0 || ms.vehicle.stopped) return 0;
  return vehicleCombatExtrasState(env).reversing[vehicleId] ? 0 : 2;
}

/**
 * Total MP cost for `vehicleId` to enter `toHex` via Reverse Movement (ASLRB D2.21, D2.23):
 * normal terrain entry cost multiplied by Reverse multiplier (4x tracked, 3x truck, 2x armored car),
 * plus 2 MP (1 stop + 1 start) if switching from forward to Reverse movement during the same MPh.
 */
export function reverseMoveMpCost(env: QueryEnv, vehicleId: PieceId, toHex: HexId): number {
  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return Infinity;
  const ms = moveState(env);
  const active = ms?.vehicle && ms.units[0] === vehicleId ? ms : null;
  const from = active ? (active.hex ?? active.off ?? null) : (p.loc.kind === 'hex' ? p.loc.hex : null);
  const viaRoad = active && from
    ? moveInternals.roadSideTo(env, active, toHex)
    : !!from && (statics(env).map.roadHexside?.(from, toHex) ?? false);
  const entryCost = vehicleEntryCost(env, p, from, toHex, { viaRoad });
  if (!Number.isFinite(entryCost)) return Infinity;
  return entryCost * reverseMoveMultiplier(d) + reverseDirectionSwitchMp(env, vehicleId);
}

/**
 * Why `vehicleId` may not enter `toHex` using Reverse Movement, or `null` if legal (ASLRB D2.2–D2.23).
 */
export function reverseMoveIllegal(env: QueryEnv, vehicleId: PieceId, toHex: HexId): string | null {
  if (env.state.phase !== 'MPh') return 'Reverse Movement is only allowed in the Movement Phase (ASLRB D2.2)';

  const p = env.state.pieces[vehicleId];
  const d = p && moverDef(env, p);
  if (!p || !d) return `${vehicleId} is not a vehicle (ASLRB D2.2)`;
  if (p.side !== env.state.attacker) return `${vehicleId} is not your vehicle (ASLRB D2.2)`;
  if (isWreck(p)) return 'A wreck cannot use Reverse Movement (ASLRB D2.2)';
  if (p.tags[T3.immob]) return 'An Immobilized vehicle cannot use Reverse Movement (ASLRB D2.2)';
  if (isBogged(p)) return 'A Bogged vehicle cannot use Reverse Movement (ASLRB D2.2)';
  if (!crewCanAct(p)) return 'A Shocked or Stunned vehicle cannot use Reverse Movement (ASLRB D2.2)';
  if (!isMobile(p)) return 'Only a mobile vehicle may use Reverse Movement (ASLRB D2.2)';
  if ((d as ExtVehicleDef).motorcycle) return 'Motorcycles may not use Reverse Movement (ASLRB D2.2)';
  if (towedBy(env, vehicleId) !== null) return 'A vehicle towing a Gun may not use Reverse Movement (ASLRB D2.2)';

  const ms = moveState(env);
  if (!ms?.vehicle || ms.units[0] !== vehicleId) {
    return 'The vehicle must be actively moving in its MPh to use Reverse Movement (ASLRB D2.23)';
  }
  if (ms.halted) return 'The vehicle has halted and cannot use Reverse Movement (ASLRB D2.23)';
  if (!ms.vehicle.started || ms.vehicle.stopped) {
    return 'A stopped vehicle must expend a Start MP before Reverse Movement (ASLRB D2.23)';
  }

  const map = statics(env).map;
  const dest = map.hex(toHex);
  if (!dest || !inPlay(env, toHex)) return `${toHex} is not an in-play map hex (ASLRB D2.22)`;

  const fromHex = ms.hex ?? ms.off ?? null;
  if (!fromHex) return 'The vehicle is not on the map';
  if (fromHex === toHex) return 'Reverse Movement must enter an adjacent rear hex (ASLRB D2.22)';
  if (sideToward(map, fromHex, toHex) === null) return `${toHex} is not adjacent to ${fromHex} (ASLRB D2.22)`;

  const fromMapHex = map.hex(fromHex) ?? map.offboardHex(fromHex);
  if (fromMapHex) {
    // D2.22: must enter one of the two hexes forming the rear vehicular Target Facing (opposite VCA).
    const rear = arcNeighbours(fromMapHex.cube, mod6(moverVca(env, p) + 3));
    if (!rear.some((c) => cubeEquals(c, dest.cube))) {
      return `${toHex} is not in the rear Target Facing of ${vehicleId} (ASLRB D2.22)`;
    }
  }

  const cost = reverseMoveMpCost(env, vehicleId, toHex);
  if (!Number.isFinite(cost)) return `${vehicleId} cannot enter ${toHex} in Reverse (ASLRB D2.21)`;

  const left = moveInternals.remaining(ms, vehicleId);
  if (cost > left) {
    return `Reverse Movement into ${toHex} costs ${cost} MP (${left} MP left) (ASLRB D2.21)`;
  }
  return null;
}

/**
 * Collateral Attack DRM against `targetUnitId` (either the vehicle's inherent crew via `targetUnitId === vehicleId`,
 * or a Passenger/Rider aboard `vehicleId`), or `null` if the unit is not Vulnerable / exempt (ASLRB D.8, D.8A, D.8B, D5.31, D6.23, D6.61–D6.62).
 */
export function collateralAttackDrm(
  env: QueryEnv,
  targetUnitId: PieceId,
  vehicleId: PieceId,
  opts: { kind?: 'specific' | 'general'; hindrance?: number; tem?: number } = {},
): number | null {
  const v = env.state.pieces[vehicleId];
  const d = v && vehicle(env, v);
  if (!v || !d) return null;
  // D.8: No Collateral Attack occurs if the vehicle is destroyed outright.
  if (isWreck(v)) return null;

  const kind = opts.kind ?? 'general';
  const extraDrm = kind === 'general' ? (opts.hindrance ?? 0) + (opts.tem ?? 0) : 0;

  // Inherent vehicle crew (represented by the vehicle piece itself).
  if (targetUnitId === vehicleId) {
    if (isShocked(v) || isStunned(v)) return null;
    if (d.unarmored) return extraDrm;
    if (!isCe(v) && !d.openTopped) return null;
    return (d.ceDrm ?? 2) + extraDrm;
  }

  const prc = prcOf(env, targetUnitId);
  if (!prc || prc.vehicle !== vehicleId) return null;
  const u = env.state.pieces[targetUnitId];
  if (!u || u.loc.kind === 'eliminated') return null;

  // D6.23: Riders are always Vulnerable (even if vehicle crew is Shocked/Stunned) and receive 0 CE/TEM DRM.
  if (prc.role === 'rider') {
    return extraDrm;
  }

  // Passenger (D.8, D6.61–D6.62, D6.7).
  if (isShocked(v) || isStunned(v)) return null;
  if (d.unarmored) return extraDrm;
  // Armored halftrack / carrier Passengers are invulnerable when BU or broken (D6.61–D6.62).
  if (!isCe(v) || isBroken(u)) return null;
  return (d.ceDrm ?? 2) + extraDrm;
}

/**
 * Whether `unitId` is an AFV Rider that must immediately Bail Out (ASLRB D6.23, D6.24):
 * any Rider that fails a MC, is pinned, or is broken must Bail Out immediately.
 */
export function riderMustBailOut(env: QueryEnv, unitId: PieceId, mcFailed: boolean, pinned: boolean): boolean {
  const prc = prcOf(env, unitId);
  if (!prc || prc.role !== 'rider') return false;
  const u = env.state.pieces[unitId];
  if (!u || u.loc.kind === 'eliminated') return false;
  return mcFailed || pinned || isBroken(u) || isPinned(u);
}

/**
 * Firepower multiplier and DRM for PRC (`unitId`) firing from `vehicleId` (ASLRB D6.1, D6.22, D6.61–D6.63).
 * - Armored halftrack/carrier BU Passengers cannot fire (D6.61–D6.62).
 * - Armored halftrack/carrier CE Passengers are NOT halved for Mounted Fire when stationary (D6.63),
 *   and ARE halved (0.5) when the vehicle moves or is in Motion.
 * - Unarmored truck Passengers are halved for Mounted Fire (0.5), quartered (0.25) when moving/Motion (D6.1).
 * - Riders are halved for Mounted Fire (0.5), quartered (0.25) when moving/Motion (D6.22).
 */
export function passengerFireModifiers(env: QueryEnv, unitId: PieceId, vehicleId: PieceId): PassengerFireModifiers {
  const u = env.state.pieces[unitId];
  const v = env.state.pieces[vehicleId];
  const d = v && vehicle(env, v);
  if (!u || !v || !d) {
    return { canFire: false, reason: 'Invalid unit or vehicle', fpMultiplier: 0, drm: 0 };
  }
  const prc = prcOf(env, unitId);
  if (!prc || prc.vehicle !== vehicleId) {
    return { canFire: false, reason: `${unitId} is not aboard ${vehicleId}`, fpMultiplier: 0, drm: 0 };
  }
  if (isWreck(v)) {
    return { canFire: false, reason: 'Cannot fire from a wreck', fpMultiplier: 0, drm: 0 };
  }
  if (isBroken(u)) {
    return { canFire: false, reason: 'Broken PRC cannot fire', fpMultiplier: 0, drm: 0 };
  }

  const ms = moveState(env);
  const activelyMoving = !!ms?.vehicle && ms.units[0] === vehicleId && ms.vehicle.started && !ms.vehicle.stopped;
  const movingOrMotion = activelyMoving || inMotion(v) || isMovingTarget(v);

  if (prc.role === 'rider') {
    return {
      canFire: true,
      fpMultiplier: movingOrMotion ? 0.25 : 0.5,
      drm: 0,
    };
  }

  // Passenger on armored halftrack or Carrier (D6.61–D6.63).
  if (!d.unarmored && (d.openTopped || isHalftrackOrCarrier(d))) {
    if (!isCe(v)) {
      return {
        canFire: false,
        reason: 'BU armored halftrack/carrier Passengers may not fire (ASLRB D6.61–D6.62)',
        fpMultiplier: 0,
        drm: 0,
      };
    }
    return {
      canFire: true,
      fpMultiplier: movingOrMotion ? 0.5 : 1,
      drm: 0,
    };
  }

  // Unarmored truck Passenger (D6.1, D6.7): halved for Mounted Fire, quartered if moving/Motion.
  return {
    canFire: true,
    fpMultiplier: movingOrMotion ? 0.25 : 0.5,
    drm: 0,
  };
}

/**
 * Why `attackerId` may not ram `targetId` now, or `null` if legal (ASLRB D7.3):
 * must be an actively moving mobile armored AFV in its MPh in the same hex as a non-wreck enemy vehicle.
 */
export function ramIllegal(env: QueryEnv, attackerId: PieceId, targetId: PieceId): string | null {
  if (env.state.phase !== 'MPh') return 'Ramming is only allowed in the Movement Phase (ASLRB D7.3)';
  if (attackerId === targetId) return 'A vehicle cannot ram itself (ASLRB D7.3)';

  const att = env.state.pieces[attackerId];
  const attDef = att && vehicle(env, att);
  if (!att || !attDef) return `${attackerId} is not a vehicle (ASLRB D7.3)`;
  if (att.side !== env.state.attacker) return `${attackerId} is not your vehicle (ASLRB D7.3)`;
  if (attDef.unarmored) return 'An unarmored vehicle cannot perform a Ram (ASLRB D7.3)';
  if (isWreck(att) || !isMobile(att) || !crewCanAct(att)) {
    return 'Only a mobile AFV with an active crew may perform a Ram (ASLRB D7.3)';
  }

  const ms = moveState(env);
  if (!ms?.vehicle || ms.units[0] !== attackerId) {
    return 'The ramming AFV must be actively moving in its MPh (ASLRB D7.3)';
  }
  if (ms.halted || !ms.vehicle.started || ms.vehicle.stopped) {
    return 'A stopped or halted AFV cannot perform a Ram (ASLRB D7.3)';
  }
  if (vehicleCombatExtrasState(env).rammed.includes(attackerId)) {
    return 'An AFV may attempt Ramming at most once per MPh (ASLRB D7.3)';
  }

  const tgt = env.state.pieces[targetId];
  const tgtDef = tgt && vehicle(env, tgt);
  if (!tgt || !tgtDef) return `${targetId} is not a vehicle (ASLRB D7.3)`;
  if (tgt.side === att.side) return 'Cannot ram a friendly vehicle (ASLRB D7.3)';
  if (isWreck(tgt)) return 'Cannot ram a wreck (ASLRB D7.3)';
  if (tgt.tags[T2.hip] === true) return 'Cannot ram a hidden vehicle (ASLRB D7.3)';

  const attHex = ms.hex ?? (att.loc.kind === 'hex' ? att.loc.hex : null);
  const tgtHex = tgt.loc.kind === 'hex' ? tgt.loc.hex : null;
  if (!attHex || !tgtHex || attHex !== tgtHex) {
    return 'Ramming requires the attacker and target vehicles to occupy the same hex (ASLRB D7.3)';
  }

  return null;
}

/**
 * Deterministic Ram resolution comparing Target Size and Front Hull AF with a 2d6 DR (ASLRB D7.3).
 */
export function ramResolution(
  env: QueryEnv,
  attackerId: PieceId,
  targetId: PieceId,
  dr: [number, number],
): RamResolutionResult {
  const att = env.state.pieces[attackerId];
  const tgt = env.state.pieces[targetId];
  const attDef = att && vehicle(env, att);
  const tgtDef = tgt && vehicle(env, tgt);

  let drm = 0;
  if (attDef && tgtDef) {
    const attSize = TARGET_SIZE_RANK[attDef.targetSize] ?? 0;
    const tgtSize = TARGET_SIZE_RANK[tgtDef.targetSize] ?? 0;
    // Larger attacker vs smaller target gives a favorable (negative) DRM; smaller attacker gives positive DRM.
    drm += tgtSize - attSize;

    const attAf = attDef.unarmored ? 0 : attDef.af.hull.front;
    const tgtAf = tgtDef.unarmored ? 0 : tgtDef.af.hull.front;
    if (tgtDef.unarmored) drm -= 2;
    else if (attAf > tgtAf) drm -= 1;
    else if (attAf < tgtAf) drm += 1;
  }

  const final = dr[0] + dr[1] + drm;
  let attackerOutcome: RamVehicleOutcome = 'none';
  let targetOutcome: RamVehicleOutcome = 'none';

  if (final <= 4) {
    targetOutcome = 'wreck';
    attackerOutcome = 'immobilized';
  } else if (final <= 7) {
    targetOutcome = tgtDef?.unarmored ? 'wreck' : 'immobilized';
    attackerOutcome = 'immobilized';
  } else if (final <= 9) {
    targetOutcome = 'immobilized';
    attackerOutcome = 'none';
  } else {
    targetOutcome = 'none';
    attackerOutcome = 'immobilized';
  }

  return { dr, drm, final, attackerOutcome, targetOutcome };
}

function hasFunctioningVehicleMg(env: QueryEnv, vehicleId: PieceId): boolean {
  const mgs = vehicleMgs(env, vehicleId);
  for (const w of Object.values(mgs)) {
    if (!w) continue;
    if (!isMalf(w) && w.tags[T3.mgDisabled] !== true) return true;
  }
  return false;
}

/**
 * Whether `vehicleId` has triggered Recall (ASLRB D5.341, D5.342, D3.7):
 * - Already Recalled or under STUN/Recall counter (`T3.recall` / `T3.stunRecall`), OR
 * - 1MT AFV that suffers a Stun result, OR
 * - MA permanently disabled (`T3.maDisabled`) with no functioning vehicular MGs.
 */
export function recallTriggered(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  const d = p && vehicle(env, p);
  if (!p || !d || isWreck(p)) return false;

  if (isRecalled(p) || hasSTUN(p)) return true;
  if (d.turret === '1MT' && (isStunned(p) || hasStunPlus1(p))) return true;
  if (p.tags[T3.maDisabled] === true && !hasFunctioningVehicleMg(env, vehicleId)) return true;
  return false;
}

/**
 * Hexes downwind from a Burning Wreck in `hex` that receive drifting Dispersed Smoke (ASLRB D10.3, B25.2, A24.61).
 * A Burning Wreck produces +2 Smoke Hindrance DRM in its hex, so in a Mild Breeze (`windForce === 'breeze'`)
 * Dispersed Smoke drifts up to 2 hexes directly downwind along `windDir` (`sideToward` hexside index 0–5).
 * No drift occurs in No Wind (`'none'`), Heavy Winds (`'heavy'`), or to/from Interior Building hexes.
 */
export function burningWreckSmokeDriftHexes(
  env: QueryEnv,
  hex: HexId,
  windDir: number,
  windForce: WindForce,
): HexId[] {
  if (windForce !== 'breeze') return [];
  const map = statics(env).map;
  if (!map.hex(hex) || noWindHex(env, hex)) return [];

  const dir = mod6(windDir);
  const out: HexId[] = [];
  let cur = hex;
  // B25.2 / A24.61: Burning Wreck produces +2 Smoke Hindrance -> 2 downwind Dispersed Smoke hexes.
  for (let i = 0; i < 2; i++) {
    const next = acrossSide(map, cur, dir);
    if (!next || !map.hex(next) || noWindHex(env, next)) break;
    out.push(next);
    cur = next;
  }
  return out;
}

export const aslVehicleCombatExtrasModule: RuleModule = {
  id: 'asl.vehicleCombatExtras',
  ref: 'ASLRB D.8, D2.23, D5.341, D6.24, D6.63, D7.3, D10.3',
  summary:
    'Full ASL Vehicle Combat & Movement Extras: Collateral Attacks (D.8), Reverse Movement (D2.23), Recall Triggers (D5.341), Rider Bail Out (D6.24), Halftrack/Carrier Passenger Fire (D6.63), Ramming (D7.3), and Burning Wreck Smoke Drift (D10.3).',
  requires: ['sk1.movement', 'sk3.vehicles', 'sk3.vehicleMove', 'asl.prc'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<ReverseMoveEvent>({
      type: 'asl.vehicle.reversed',
      apply(d, p) {
        const cur = (d.ext[VEHICLE_COMBAT_EXTRAS_EXT] as VehicleCombatExtrasState | undefined) ?? {
          reversing: {},
          rammed: [],
        };
        d.ext[VEHICLE_COMBAT_EXTRAS_EXT] = {
          ...cur,
          reversing: { ...cur.reversing, [p.vehicle]: true },
        };
      },
    });

    r.event<RamEvent>({
      type: 'asl.vehicle.rammed',
      apply(d, p) {
        const cur = (d.ext[VEHICLE_COMBAT_EXTRAS_EXT] as VehicleCombatExtrasState | undefined) ?? {
          reversing: {},
          rammed: [],
        };
        d.ext[VEHICLE_COMBAT_EXTRAS_EXT] = {
          ...cur,
          rammed: cur.rammed.includes(p.attacker) ? cur.rammed : [...cur.rammed, p.attacker],
        };
      },
    });

    r.event<CollateralAttackEvent>({
      type: 'asl.vehicle.collateral',
      apply() {},
    });

    r.event<{ phase: string }>({
      type: 'asl.vehicleCombatExtras.reset',
      apply(d) {
        delete d.ext[VEHICLE_COMBAT_EXTRAS_EXT];
      },
    });

    // Clear per-MPh tracking when leaving MPh.
    r.on<{ phase: string }>({
      id: 'asl.vehicleCombatExtras.resetOnMPhEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase === 'MPh' && ctx.state.ext[VEHICLE_COMBAT_EXTRAS_EXT]) {
          ctx.emit('asl.vehicleCombatExtras.reset', { phase: ev.payload.phase });
        }
      },
    });

    // ---------------------------------------------------------------- Keep moving vehicle active when Reverse or Ram is legal
    r.contribute({
      id: 'asl.vehicleCombatExtras.moreToDo',
      query: 'move.moreToDo',
      apply(v, _ctx, env) {
        if (v) return v;
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.vehicle.stopped || m.ms.halted) return false;
        const map = statics(env).map;
        const fromHex = m.ms.hex ?? m.ms.off ?? null;
        if (fromHex) {
          const cands = m.ms.hex ? map.neighbors(m.ms.hex) : moveInternals.offboardTargets(env, m.ms);
          if (cands.some((to) => reverseMoveIllegal(env, m.p.id, to) === null)) return true;
        }
        if (m.ms.hex) {
          const targets = vehiclesInHex(env, m.ms.hex).filter((t) => ramIllegal(env, m.p.id, t.id) === null);
          if (targets.length > 0) return true;
        }
        return false;
      },
    });

    // ---------------------------------------------------------------- D2.23: vmove.reverse action
    r.action<ReverseMoveAction>({
      type: 'vmove.reverse',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.vehicle.stopped || m.ms.halted) return [];
        const map = statics(env).map;
        const cands = m.ms.hex ? map.neighbors(m.ms.hex) : moveInternals.offboardTargets(env, m.ms);
        return cands
          .filter((to) => reverseMoveIllegal(env, m.p.id, to) === null)
          .sort()
          .map((to) => ({ type: 'vmove.reverse' as const, to }));
      },
      validate(env, a) {
        if (a.side !== env.state.attacker) return 'Not your phase';
        const m = movingVehicle(env);
        if (!m) return 'No vehicle is currently moving (ASLRB D2.23)';
        return reverseMoveIllegal(env, m.p.id, a.to);
      },
      resolve(ctx, a) {
        const m = movingVehicle(ctx)!;
        const p = m.p;
        const d = moverDef(ctx, p)!;
        const from = m.ms.hex ?? m.ms.off ?? '';
        const mpCost = reverseMoveMpCost(ctx, p.id, a.to);
        const multiplier = reverseMoveMultiplier(d);
        const directionSwitchMp = reverseDirectionSwitchMp(ctx, p.id);

        ctx.emit('asl.vehicle.reversed', {
          vehicle: p.id,
          from,
          to: a.to,
          mpCost,
          multiplier,
          directionSwitchMp,
        });

        moveInternals.enter(ctx, m.ms, a.to, mpCost);
      },
    });

    // ---------------------------------------------------------------- D7.3: vmove.ram action
    r.action<RamAction>({
      type: 'vmove.ram',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const m = movingVehicle(env);
        if (!m || !m.ms.vehicle.started || m.ms.vehicle.stopped || m.ms.halted || !m.ms.hex) return [];
        return vehiclesInHex(env, m.ms.hex)
          .filter((t) => ramIllegal(env, m.p.id, t.id) === null)
          .map((t) => ({ type: 'vmove.ram' as const, target: t.id }));
      },
      validate(env, a) {
        if (a.side !== env.state.attacker) return 'Not your phase';
        const m = movingVehicle(env);
        if (!m) return 'No vehicle is currently moving (ASLRB D7.3)';
        return ramIllegal(env, m.p.id, a.target);
      },
      resolve(ctx, a) {
        const m = movingVehicle(ctx)!;
        const p = m.p;
        const hex = m.ms.hex ?? (p.loc.kind === 'hex' ? p.loc.hex : '');
        const roll = ctx.roll(`Ram by ${p.id} against ${a.target} in ${hex}`);
        noteOriginalDr(ctx, roll, 'IFT', p.side);
        const dr = roll.dice as [number, number];
        const res = ramResolution(ctx, p.id, a.target, dr);

        ctx.emit('asl.vehicle.rammed', {
          attacker: p.id,
          target: a.target,
          hex,
          dr: res.dr,
          drm: res.drm,
          final: res.final,
          attackerOutcome: res.attackerOutcome,
          targetOutcome: res.targetOutcome,
        });

        if (res.targetOutcome === 'wreck') {
          applyVehicleEffect(ctx, a.target, 'wreck', `ram by ${p.id}`);
        } else if (res.targetOutcome === 'immobilized') {
          applyVehicleEffect(ctx, a.target, 'immobilized', `ram by ${p.id}`);
        }

        if (res.attackerOutcome === 'wreck') {
          applyVehicleEffect(ctx, p.id, 'wreck', `ram against ${a.target}`);
        } else if (res.attackerOutcome === 'immobilized') {
          applyVehicleEffect(ctx, p.id, 'immobilized', `ram against ${a.target}`);
        }

        haltMover(ctx, p.id);
      },
    });
  },
};
