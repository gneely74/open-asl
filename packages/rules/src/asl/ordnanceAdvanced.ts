import { cubeDistance, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule } from '@asl/engine';
import { hexOf, statics } from '../common/pieces';
import { hexOfLoc, locOf } from '../common/location';
import type { AmmoKind } from '../common/statics';
import { hasLos } from '../sk1/known';
import { fireMarker, gun, gunHeldBy, isGoodOrder, isMalf, isPinned, mmc } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { inCoveredArc } from '../sk2/arc';
import { isSmokeAmmo } from '../sk2/ammo';
import { T2, coveredArc, gunManner, isMgOrdnance, ordnanceOf } from '../sk2/status';
import { isImmobile, isWreck, tcaOf, vehicle } from '../sk3/status';
import type { TkAmmo } from '../sk3/toKill';
import { ammoDepleted } from './specialAmmo';

/*
 * Full ASL Advanced Ordnance (ASLRB C3.7, C5.64, C5.7, C7.35, C8.4, C11.5):
 *
 * - **C3.7 Critical Hits (CH):** Original TH DR 2 on VTT/ITT (when Final TH# > 2; otherwise subsequent
 *   dr 1), or Final TH DR < half Final TH# on ITT; ATT requires Original DR 2 and subsequent dr 1 on
 *   the target when lowest possible DR equals TH# / Improbable Hit. C3.71–C3.74 resolve CH effects:
 *   doubled full HE FP + reversed positive TEM vs Infantry, automatic destruction vs a Gun, doubled
 *   Basic TK# with hull/turret hit location vs AFV, and possible rubble for heavy ordnance.
 * - **C5.64 OVR Prevention:** A non-vehicular Gun in LOS of an enemy AFV declaring OVR may fire an
 *   OVR Prevention shot (even if it has already fired, unless marked "No Fire" or "No IF" after firing;
 *   restricted by CA lock if already fired from woods/building/rubble).
 * - **C5.7 Deliberate Immobilization:** Case G (+5 TH DRM) at range <= 6 hexes (C5.71) by non-LATW,
 *   non-Mortar, non-MG ordnance whose Basic TK# exceeds the target AFV's lowest hull AF; hull hit
 *   automatically immobilizes without a TK Table roll.
 * - **C7.35 Dud:** Any Original TK DR of 12 (regardless of ammunition or Target Type) is a Dud with
 *   no effect.
 * - **C8.4 Canister:** Range 1–2 hexes within the Gun's Covered Arc, resolved directly on the IFT
 *   with printed Canister FP (no TH roll required), affecting a 3-hex cluster/cone sharing a common
 *   vertex (C8.4, C8.41).
 * - **C11.5 Gunshield:** +2 TEM (+1 vs Indirect Fire per C11.4; 0 vs FT/MOL) for a Good Order crew
 *   manning an unlimbered Gun with a gunshield against fire originating outside the Gun's hex and
 *   within its Covered Arc.
 */

export const ORDNANCE_ADVANCED_EXT = 'asl.ordnanceAdvanced';

/** Maximum range in hexes for Deliberate Immobilization (ASLRB C5.71). */
export const DELIBERATE_IMMOB_MAX_RANGE = 6;

/** Case G To Hit DRM for Deliberate Immobilization (ASLRB C5.7). */
export const DELIBERATE_IMMOB_TH_DRM = 5;

export type CriticalHitTargetKind = 'infantry' | 'afv' | 'gun' | 'terrain';

export interface CriticalHitEffect {
  targetKind: CriticalHitTargetKind;
  /** Base HE IFT Firepower for the Gun caliber. */
  baseFp: number;
  /** Doubled full HE FP for non-AFV targets (ASLRB C3.71); 0 for AFV TK resolution. */
  doubledFp: number;
  /** Reversed positive TEM (negative TEM such as Air Burst stays negative per C3.71; 0 for AFV). */
  reversedTem: number;
  /** Doubled Basic TK# for AFV targets (ASLRB C3.72); 0 for non-AFV. */
  doubledTk: number;
  /** Whether hull/turret hit location determination applies (true for AFV targets). */
  hitLocationApplies: boolean;
  /** Whether the CH automatically destroys a Gun and its manning Infantry (ASLRB C3.71, C11.4). */
  autoDestroyGun: boolean;
  /** Whether the ordnance caliber/FP is sufficient for possible rubble on a KIA (ASLRB B24.11, C3.73). */
  possibleRubble: boolean;
}

export interface CanisterEvent {
  gun: PieceId;
  targetHex: HexId;
  coneHexes: HexId[];
  fp: number;
  dr?: [number, number];
}

export interface OrdnanceAdvancedState {
  canisterShots: CanisterEvent[];
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Gunshield TEM for a Gun against fire from `firerHex` (ASLRB C11.5). */
    'ordnance.gunshieldTem': {
      ctx: { gun: PieceId; firerHex: HexId; indirect?: boolean; flame?: boolean };
      value: number;
    };
    /** Why a Deliberate Immobilization attempt is illegal, or null if eligible (ASLRB C5.7). */
    'ordnance.deliberateImmobIllegal': {
      ctx: { gun: PieceId; target: PieceId; range: number; ammo?: AmmoKind };
      value: string | null;
    };
    /** Why an OVR Prevention shot is illegal, or null if eligible (ASLRB C5.64). */
    'ordnance.ovrPreventionIllegal': {
      ctx: { gun: PieceId; vehicle: PieceId };
      value: string | null;
    };
    /** Why a Canister shot is illegal, or null if eligible (ASLRB C8.4). */
    'ordnance.canisterIllegal': {
      ctx: { gun: PieceId; targetHex: HexId; range: number };
      value: string | null;
    };
  }
}

const CA_LOCKED_TERRAINS = new Set(['woods', 'jungle', 'jungle-light', 'bamboo', 'rubble', 'rubble-wooden', 'rubble-stone']);

const isLimbered = (g: Piece): boolean => g.tags['limbered'] === true || g.tags['hookedUp'] === true;

const isBuildingOrRubbleOrWoods = (env: QueryEnv, hex: HexId): boolean => {
  const mapHex = statics(env).map.hex(hex);
  if (mapHex?.buildingId) return true;
  const terr = terrainOf(env, hex).id;
  return terr.startsWith('building') || CA_LOCKED_TERRAINS.has(terr);
};

/** Resolve a Gun and its manning unit from either the Gun PieceId or its manning unit's PieceId. */
function resolveGunAndManner(env: QueryEnv, gunOrUnitId: PieceId): { gunPiece: Piece | null; manner: Piece | null } {
  const p = env.state.pieces[gunOrUnitId];
  if (!p) return { gunPiece: null, manner: null };
  if (gun(env, p)) return { gunPiece: p, manner: gunManner(env, p) };
  const held = gunHeldBy(env, p.id);
  return { gunPiece: held ?? null, manner: p };
}

/** Standard ASL HE IFT Firepower Equivalency by Gun caliber in mm (ASLRB C3 / A7.3). */
function heFpForCaliber(caliber: number): number {
  if (caliber <= 0) return 0;
  if (caliber <= 25) return 1;
  if (caliber <= 36) return 2;
  if (caliber <= 49) return 4;
  if (caliber <= 59) return 6;
  if (caliber <= 69) return 8;
  if (caliber <= 82) return 12;
  if (caliber <= 100) return 16;
  if (caliber <= 107) return 20;
  if (caliber <= 128) return 24;
  if (caliber <= 155) return 30;
  return 36;
}

// ---------------------------------------------------------------- C3.7 Critical Hits

/**
 * Determine whether a To Hit DR produces a Critical Hit (ASLRB C3.7):
 * - On Area Target Type (`isAreaTarget = true`): requires Original DR 2 and subsequent dr 1 on the target.
 * - On VTT / ITT (`isAreaTarget = false`): Original DR 2 (requiring subsequent dr 1 if Final TH# <= 2),
 *   or DR < half of Final TH# (`originalDr * 2 < finalThNumber`).
 */
export function isCriticalHit(
  originalDr: number,
  finalThNumber: number,
  isAreaTarget: boolean,
  subsequentDr?: number,
): boolean {
  if (originalDr < 2 || originalDr > 12) return false;
  if (isAreaTarget) {
    return originalDr === 2 && subsequentDr === 1;
  }
  if (originalDr === 2) {
    if (finalThNumber <= 2) return subsequentDr === 1;
    return true;
  }
  return originalDr * 2 < finalThNumber;
}

/**
 * Compute Critical Hit resolution effects per ASLRB C3.71–C3.74:
 * - Infantry / non-armored: doubled full HE FP + reversed positive TEM (negative TEM stays negative).
 * - Gun: doubled full HE FP + reversed positive TEM + automatic destruction of Gun and manning Infantry (C11.4).
 * - AFV: doubled Basic TK# + hull/turret hit location determination (no TEM reversal).
 * - Terrain / heavy ordnance: flags possible rubble for >= 150mm or >= 30 FP attacks (B24.11, C3.73).
 */
export function criticalHitEffect(
  caliber: number,
  targetKind: CriticalHitTargetKind,
  tem: number,
  baseTk: number,
): CriticalHitEffect {
  const baseFp = heFpForCaliber(caliber);
  const isAfv = targetKind === 'afv';
  const doubledFp = isAfv ? 0 : baseFp * 2;
  const reversedTem = isAfv ? 0 : tem > 0 ? -tem : tem;
  const doubledTk = isAfv ? Math.max(0, baseTk) * 2 : 0;
  const possibleRubble = caliber >= 150 || doubledFp >= 30;

  return {
    targetKind,
    baseFp,
    doubledFp,
    reversedTem,
    doubledTk,
    hitLocationApplies: isAfv,
    autoDestroyGun: targetKind === 'gun',
    possibleRubble,
  };
}

// ---------------------------------------------------------------- C5.7 Deliberate Immobilization

/** Case G To Hit DRM for a Deliberate Immobilization attempt (+5 per ASLRB C5.7). */
export function deliberateImmobThDrm(): number {
  return DELIBERATE_IMMOB_TH_DRM;
}

/**
 * Why a Deliberate Immobilization attempt is illegal, or null if eligible (ASLRB C5.7, C5.71):
 * - Must be direct-fire ordnance (no LATW, Mortar, or MG/IFE).
 * - Range <= 6 hexes (C5.71).
 * - Target must be an enemy AFV that is not a wreck and not already immobilized.
 * - Ammunition cannot be Smoke/WP, and its Basic TK# must exceed the target's lowest hull AF.
 */
export function deliberateImmobIllegal(
  env: QueryEnv,
  gunId: PieceId,
  targetVehicleId: PieceId,
  range: number,
  ammo?: AmmoKind,
): string | null {
  const g = env.state.pieces[gunId];
  if (!g || g.loc.kind === 'eliminated') return 'Firing weapon does not exist';
  if (isMalf(g)) return 'Malfunctioned weapon cannot attempt Deliberate Immobilization';
  const def = ordnanceOf(env, g);
  if (!def) return 'Deliberate Immobilization can only be attempted by ordnance (ASLRB C5.71)';
  if (def.latw) return 'LATW cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (def.type === 'MTR') return 'Indirect Fire (Mortar) cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (def.type === 'MG' || isMgOrdnance(def)) return 'A MG cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (ammo && isSmokeAmmo(ammo)) return 'Smoke/WP cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (range < 0 || range > DELIBERATE_IMMOB_MAX_RANGE) {
    return `Deliberate Immobilization is limited to range <= ${DELIBERATE_IMMOB_MAX_RANGE} hexes (ASLRB C5.71)`;
  }

  const tv = env.state.pieces[targetVehicleId];
  if (!tv || tv.loc.kind === 'eliminated') return 'Target vehicle does not exist';
  if (tv.side === g.side) return 'Cannot attempt Deliberate Immobilization against a friendly vehicle';
  const vd = vehicle(env, tv);
  if (!vd) return 'Deliberate Immobilization requires an enemy AFV target (ASLRB C5.71)';
  if (isWreck(tv)) return 'Cannot attempt Deliberate Immobilization against a wreck (ASLRB C5.71)';
  if (isImmobile(tv)) return 'Cannot attempt Deliberate Immobilization against an already immobilized vehicle (ASLRB C5.71)';

  const checkAmmo: TkAmmo = (ammo as TkAmmo | undefined) ?? (def.ammo.ap ? 'AP' : 'HE');
  const tk = statics(env).tables.toKill(def, checkAmmo, range);
  const lowestHullAf = Math.min(vd.af.hull.front, vd.af.hull.side, vd.af.hull.rear);
  if (tk === null || tk <= lowestHullAf) {
    return `Deliberate Immobilization requires Basic TK# (${tk ?? 'none'}) > lowest hull AF (${lowestHullAf}) (ASLRB C5.71)`;
  }

  return null;
}

// ---------------------------------------------------------------- C5.64 OVR Prevention

/**
 * Why a Gun cannot declare OVR Prevention against `movingVehicleId`, or null if eligible (ASLRB C5.64, C5.641):
 * - Must be a non-vehicular Gun (unlimbered, not malfunctioned, not marked "No Fire").
 * - Must be manned by a Good Order, unpinned unit.
 * - If the Gun has already fired, a "No IF" Gun cannot use OVR Prevention (C5.64 EXC), and a Gun
 *   in woods/building/rubble cannot change CA to cover an AFV approaching from outside its CA (C5.11).
 * - Target must be an enemy mobile (non-wreck, non-immobilized) vehicle in the Gun's LOS.
 */
export function ovrPreventionIllegal(env: QueryEnv, gunId: PieceId, movingVehicleId: PieceId): string | null {
  const g = env.state.pieces[gunId];
  if (!g || g.loc.kind === 'eliminated') return 'Gun does not exist';
  const gunDef = gun(env, g);
  if (!gunDef || gunDef.vehicle) return 'OVR Prevention is only available to non-vehicular Guns (ASLRB C5.64)';
  if (isLimbered(g)) return 'A limbered Gun cannot perform OVR Prevention (ASLRB C5.64)';
  if (isMalf(g)) return 'A malfunctioned Gun cannot perform OVR Prevention (ASLRB C5.64)';
  if (g.tags['noFire'] === true) return 'Gun is marked No Fire and cannot perform OVR Prevention (ASLRB C5.64)';

  const manner = gunManner(env, g);
  if (!manner || !isGoodOrder(env, manner) || isPinned(manner)) {
    return 'OVR Prevention requires a Good Order, unpinned manning unit (ASLRB C5.64)';
  }

  const alreadyFired = !!fireMarker(g) || g.tags[T2.intensive] === true;
  if (alreadyFired && gunDef.noIntensive) {
    return 'A Gun with No IF cannot perform OVR Prevention after firing (ASLRB C5.64, C5.63)';
  }

  const mv = env.state.pieces[movingVehicleId];
  if (!mv || mv.loc.kind === 'eliminated') return 'Target vehicle does not exist';
  if (mv.side === g.side) return 'Cannot declare OVR Prevention against a friendly vehicle';
  if (!vehicle(env, mv)) return 'OVR Prevention requires an enemy vehicle target (ASLRB C5.64)';
  if (isWreck(mv) || isImmobile(mv)) return 'Target vehicle is not mobile and cannot conduct an OVR (ASLRB C5.64)';

  const gLoc = locOf(env.state, g);
  const vLoc = locOf(env.state, mv);
  if (!gLoc || !vLoc) return 'Gun and vehicle must be on the board';
  if (!hasLos(env, gLoc, vLoc)) return 'Gun has no LOS to the approaching vehicle (ASLRB C5.64)';

  const gHex = hexOfLoc(gLoc);
  const vHex = hexOfLoc(vLoc);
  if (alreadyFired && gHex !== vHex && isBuildingOrRubbleOrWoods(env, gHex)) {
    const map = statics(env).map;
    const gCube = map.hex(gHex)?.cube;
    const vCube = map.hex(vHex)?.cube;
    if (gCube && vCube && !inCoveredArc(gCube, coveredArc(g), vCube)) {
      return 'Gun in woods/building/rubble has already fired and cannot change CA for OVR Prevention (ASLRB C5.64, C5.11)';
    }
  }

  return null;
}

// ---------------------------------------------------------------- C8.4 Canister

/**
 * Why a Canister shot from `gunId` toward `targetHex` at `range` is illegal, or null if eligible (ASLRB C8.4, C8.41):
 * - Weapon must be functioning direct-fire ordnance (not Mortar, LATW, or MG) with undepleted Canister.
 * - Range must be 1–2 hexes (no effect in firer's own hex; max range 2 hexes).
 * - Target hex must lie within the Gun's Covered Arc (TCA for turreted AFV).
 */
export function canisterIllegal(env: QueryEnv, gunId: PieceId, targetHex: HexId, range: number): string | null {
  const g = env.state.pieces[gunId];
  if (!g || g.loc.kind === 'eliminated') return 'Firing weapon does not exist';
  if (isMalf(g)) return 'Malfunctioned weapon cannot fire Canister (ASLRB C8.4)';
  const def = ordnanceOf(env, g);
  if (!def || def.latw || def.type === 'MTR' || def.type === 'MG' || isMgOrdnance(def)) {
    return 'Weapon cannot fire Canister (ASLRB C8.4)';
  }
  if (ammoDepleted(env, gunId, 'CANISTER')) {
    return 'Canister ammunition is depleted (ASLRB C8.4, C8.9)';
  }
  if (range < 1 || range > 2) {
    return 'Canister is only allowed at range 1–2 hexes (ASLRB C8.4, C8.41)';
  }
  const gHex = hexOf(env.state, g);
  if (!gHex) return 'Firing weapon is not on the board';
  const map = statics(env).map;
  const gCube = map.hex(gHex)?.cube;
  const tCube = map.hex(hexOfLoc(targetHex))?.cube;
  if (!gCube || !tCube) return 'Target hex is not on the board';
  const ca = vehicle(env, g) ? tcaOf(env, g) : coveredArc(g);
  if (!inCoveredArc(gCube, ca, tCube)) {
    return 'Target hex is outside the Gun\'s Covered Arc (ASLRB C8.4)';
  }
  return null;
}

/**
 * Compute the 1–2 hex Canister target cone/cluster for a Gun at `gunHex` with Covered Arc `ca`
 * aiming at `targetHex` (ASLRB C8.4, C8.41).
 *
 * Returns the 3-hex cluster sharing the aimed vertex within the Gun's CA at distance 1–2
 * (or fewer hexes if clipped by the board edge), or `[]` if `targetHex` is out of CA or range.
 */
export function canisterConeHexes(env: QueryEnv, gunHex: HexId, ca: number, targetHex: HexId): HexId[] {
  const map = statics(env).map;
  const gHexId = hexOfLoc(gunHex);
  const tHexId = hexOfLoc(targetHex);
  const gCube = map.hex(gHexId)?.cube;
  const tCube = map.hex(tHexId)?.cube;
  if (!gCube || !tCube) return [];

  const targetDist = cubeDistance(gCube, tCube);
  if (targetDist < 1 || targetDist > 2) return [];
  if (!inCoveredArc(gCube, ca, tCube)) return [];

  const dist1: HexId[] = [];
  const dist2: HexId[] = [];
  for (const h of map.hexes()) {
    const d = cubeDistance(gCube, h.cube);
    if (d !== 1 && d !== 2) continue;
    if (!inCoveredArc(gCube, ca, h.cube)) continue;
    if (d === 1) dist1.push(h.id);
    else dist2.push(h.id);
  }

  const cone = new Set<HexId>([tHexId]);
  if (targetDist === 1) {
    for (const h2 of dist2) {
      if (map.distance(tHexId, h2) === 1) cone.add(h2);
    }
  } else {
    const adj1 = dist1.filter((h1) => map.distance(tHexId, h1) === 1);
    for (const h1 of adj1) cone.add(h1);
    if (adj1.length === 1) {
      // Edge hex at distance 2: include the shared-vertex center hex at distance 2.
      const anchor = adj1[0]!;
      for (const h2 of dist2) {
        if (h2 !== tHexId && map.distance(tHexId, h2) === 1 && map.distance(anchor, h2) === 1) {
          cone.add(h2);
        }
      }
    }
  }

  return [...cone].sort();
}

// ---------------------------------------------------------------- C11.5 Gunshield

/**
 * Gunshield TEM for a Gun manned by a Good Order crew against fire from `firerHex` (ASLRB C11.5, C11.4):
 * - +2 vs Small Arms / non-mortar Direct Fire IFT originating outside the Gun's hex within its CA.
 * - +1 vs Indirect Fire (C11.4) when `opts.indirect` is true.
 * - 0 if the Gun lacks a gunshield, is limbered/in Hazardous Movement, is unmanned or manned by a
 *   non-crew or non-Good Order unit, fire originates in the Gun's own hex or outside its CA, or
 *   `opts.flame` (FT/MOL-only) is true.
 */
export function gunshieldTem(
  env: QueryEnv,
  gunId: PieceId,
  firerHex: HexId,
  opts: { indirect?: boolean; flame?: boolean } = {},
): number {
  if (opts.flame) return 0;
  const { gunPiece, manner } = resolveGunAndManner(env, gunId);
  if (!gunPiece || !gun(env, gunPiece)?.gunshield || isLimbered(gunPiece) || gunPiece.tags[T2.hazardous]) {
    return 0;
  }
  if (!manner || mmc(env, manner)?.kind !== 'crew' || !isGoodOrder(env, manner) || manner.tags[T2.hazardous]) {
    return 0;
  }
  const gunHex = hexOf(env.state, gunPiece);
  const fromHex = hexOfLoc(firerHex);
  if (!gunHex || fromHex === gunHex) return 0;

  const map = statics(env).map;
  const gunCube = map.hex(gunHex)?.cube;
  const fromCube = map.hex(fromHex)?.cube;
  if (!gunCube || !fromCube) return 0;
  if (!inCoveredArc(gunCube, coveredArc(gunPiece), fromCube)) return 0;

  return opts.indirect ? 1 : 2;
}

// ---------------------------------------------------------------- C7.35 Dud

/**
 * Whether an Original To Kill DR is a Dud with no effect (ASLRB C7.35):
 * any Original TK DR of 12 (regardless of ammunition or Target Type) is a Dud.
 */
export function isDudRoll(originalTkDr: number, _isHe = false): boolean {
  return originalTkDr === 12;
}

// ---------------------------------------------------------------- RuleModule

export const aslOrdnanceAdvancedModule: RuleModule = {
  id: 'asl.ordnanceAdvanced',
  ref: 'ASLRB C3.7, C5.64, C5.7, C7.35, C8.4, C11.5',
  summary:
    'Full ASL Advanced Ordnance: Critical Hits (C3.7), OVR Prevention (C5.64), Deliberate Immobilization (C5.7), Dud rolls (C7.35), Canister cone/legality (C8.4), and Gunshield TEM (C11.5).',
  requires: ['sk2.ordnance', 'sk2.guns', 'sk3.toKill'],
  install(r) {
    r.event<CanisterEvent>({
      type: 'asl.ordnance.canister',
      apply(d, p) {
        const cur = (d.ext[ORDNANCE_ADVANCED_EXT] as OrdnanceAdvancedState | undefined) ?? { canisterShots: [] };
        d.ext[ORDNANCE_ADVANCED_EXT] = {
          ...cur,
          canisterShots: [...cur.canisterShots, p],
        };
      },
    });

    r.contribute({
      id: 'asl.ordnanceAdvanced.gunshieldTem',
      query: 'ordnance.gunshieldTem',
      ref: 'ASLRB C11.5',
      apply: (_v, { gun: gunId, firerHex, indirect, flame }, env) =>
        gunshieldTem(env, gunId, firerHex, { ...(indirect !== undefined ? { indirect } : {}), ...(flame !== undefined ? { flame } : {}) }),
    });

    r.contribute({
      id: 'asl.ordnanceAdvanced.deliberateImmobIllegal',
      query: 'ordnance.deliberateImmobIllegal',
      ref: 'ASLRB C5.7',
      apply: (v, { gun: gunId, target, range, ammo }, env) =>
        v ?? deliberateImmobIllegal(env, gunId, target, range, ammo),
    });

    r.contribute({
      id: 'asl.ordnanceAdvanced.ovrPreventionIllegal',
      query: 'ordnance.ovrPreventionIllegal',
      ref: 'ASLRB C5.64',
      apply: (v, { gun: gunId, vehicle: vehicleId }, env) =>
        v ?? ovrPreventionIllegal(env, gunId, vehicleId),
    });

    r.contribute({
      id: 'asl.ordnanceAdvanced.canisterIllegal',
      query: 'ordnance.canisterIllegal',
      ref: 'ASLRB C8.4',
      apply: (v, { gun: gunId, targetHex, range }, env) =>
        v ?? canisterIllegal(env, gunId, targetHex, range),
    });
  },
};
