import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOfLoc, isGroundLoc, locOf, parseLoc, type LocId } from '../common/location';
import { defOf, hexOf, isPersonnelDef, isVehicleDef, statics } from '../common/pieces';
import { PHASE_DECISION } from '../common/turn';
import { CC_ARRANGE, CC_DECLARE, CC_HEX } from '../sk1/closeCombat';
import { hasLos } from '../sk1/known';
import { T, isBroken, isCx, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { hasFeature, terrainOf } from '../sk1/terrain';
import { heightOf } from '../sk2/elevation';
import { isWreck, vehicle } from '../sk3/status';
import { isFactoryHex } from './factories';
import { burnable } from './fire';
import { isPillboxLoc } from './fortifications';
import { nationalityYear } from './nationalities';
import { isRoofLoc } from './rooftops';
import { isRubbled } from './rubble';
import { isSewerLoc } from './sewers';

/*
 * Full ASL Recoilless Rifles & LATW (ASLRB C12, C13.5–C13.81):
 * - C12 Recoilless Rifles (RCL): Firing a RCL in the LOS of a Good Order enemy ground unit
 *   always forfeits concealment (C12.22), creates a rear-hexside backblast zone (C12.3), inflicts
 *   TI / 1 FP IFT attack on unarmored friendly/Melee units in the backblast zone (C12.31), and
 *   triggers a Kindling Flame check in Burnable Terrain on an Original 11 TH DR (C12.4).
 * - C13.5 Molotov Projector (MOL-P): Crewed 2PP Russian LATW SW (range 1–2); no backblast, not
 *   a SCW, may fire from buildings/pillboxes/rooftops; elevation diff may not exceed range (C13.51);
 *   Basic TK# 6 vs AFV (C13.54), Kill# 9 vs unarmored vehicle (C13.55), 4-FP HE vs Infantry/Gun
 *   (C13.56), Flame check on hit (C13.57), Dispersed Smoke on hit (C13.58), B11 / X12 with Flame
 *   in firing Location (C13.59).
 * - C13.6 PIAT: No backblast (C13.6 EXC), max range 3, cannot fire WP; cannot fire at a target
 *   one or more levels lower in the same or an adjacent hex (C13.61); SMC fires at full effect
 *   with no penalty, though self-leadership does not apply (C13.62); B10 / R1-2 / X6 (C13.63).
 * - C13.7 Anti-Tank Magnetic Mine (ATMM): Inherent in German Infantry during or after 1944
 *   against an enemy vehicle (EXC: wagon or motorcycle) in the same hex during CC / CC Reaction
 *   Fire. ATMM Check dr (1d6; +1 HS/Crew, +2 SMC, +1 CX, +1 vs non-armored vehicle; leadership
 *   and heroism NA per C13.71): Final <= 3 grants -3 CC DRM (C13.7; malfunctions on Original
 *   CC DR 12 per C13.74); Final 4–5 means no ATMM; Original 6 pins the unit (even if berserk)
 *   with -1 CCV.
 * - C13.8 Backblast & C13.81 Desperation: PF/PFk, BAZ, PSK, and RCL (not PIAT, ATR, or MOL-P)
 *   cannot fire from building (EXC: Factory, rooftop), rubble, pillbox, cave, sewer, or vehicle
 *   without Desperation (1 FP IFT attack on firing Location using colored dr, no drm) — except
 *   unpinned units in ground-level building/rubble may avoid Desperation by applying +2 Case C3
 *   TH DRM (or Opportunity Fire).
 */

export const LATW_RCL_EXT = 'asl.latwRcl';

/** First year ATMM is inherent to German Infantry (ASLRB C13.7: "during or after 1944"). */
export const ATMM_MIN_YEAR = 1944;

/** CC DRM granted by a successful ATMM placement (ASLRB C13.7). */
export const ATMM_CC_DRM = -3;

/** Original CC DR on which a placed ATMM malfunctions (ASLRB C13.74). */
export const ATMM_MALF_DR = 12;

/** Maximum range of a PIAT in hexes (ASLRB C13.6). */
export const PIAT_MAX_RANGE = 3;

/** Range bounds of a Russian MOL-Projector in hexes (ASLRB C13.5). */
export const MOL_P_MIN_RANGE = 1;
export const MOL_P_MAX_RANGE = 2;

export type LatwRclWeaponKind = 'BAZ' | 'PSK' | 'PF' | 'PFk' | 'RCL' | 'PIAT' | 'ATR' | 'MOL-P' | (string & {});

export interface BackblastResult {
  /** Whether this weapon kind produces backblast at all (BAZ, PSK, PF/PFk, RCL; NOT PIAT, ATR, or MOL-P). */
  hasBackblast: boolean;
  /** Whether the firing Location is restrictive terrain where C13.8 backblast rules apply. */
  required: boolean;
  /** Backblast IFT FP column when Desperation / backblast attack applies (1 FP per C13.81 / C12.31; 0 otherwise). */
  fp: number;
  /** Case C3 To Hit DRM (+2 when avoiding Desperation in ground-level building/rubble per C13.8; 0 otherwise). */
  thDrm: number;
  /** Whether Desperation (C13.81) applies (mandatory in pillbox/sewer/cave/upper-level/vehicle, or predesignated). */
  desperation: boolean;
  /** Whether non-Desperation fire with +2 Case C3 TH DRM is allowed from this Location (C13.8 EXC). */
  canAvoidWithCaseC3: boolean;
  /** Whether the firing Location is Burnable Terrain eligible for a Flame check (C12.4 / C13.8). */
  flameCheck: boolean;
}

export type AtmmAction = Action & {
  type: 'latw.atmm';
  unit: PieceId;
  vehicle: PieceId;
};

export interface AtmmEvent {
  unit: PieceId;
  vehicle: PieceId;
  side: SideId;
  /** Original 1d6 ATMM Check dr. */
  dr: number;
  /** Total ATMM Check drm (+1 HS/Crew, +2 SMC, +1 CX, +1 vs non-armored vehicle; leadership/heroism NA). */
  drm: number;
  /** Final modified ATMM Check dr (`dr + drm`). */
  final: number;
  /** Human-readable drm notes. */
  notes: string[];
  /** Outcome per C13.7: 'placed' (final <= 3), 'none' (final 4–5), or 'pinned' (Original 6, even if berserk). */
  outcome: 'placed' | 'none' | 'pinned';
  /** CC DRM granted to the unit's CC attack (-3 if placed, 0 otherwise; ASLRB C13.7). */
  ccDrm: number;
}

export interface LatwBackblastEvent {
  weapon?: PieceId;
  weaponKind: LatwRclWeaponKind;
  loc: LocId;
  desperation: boolean;
  fp: number;
  thDrm: number;
  flameCheck: boolean;
}

export interface RclConcealmentResult {
  /** True when firing the RCL forfeits concealment (C12.22: any Good Order enemy ground unit has LOS). */
  losesConcealment: boolean;
  /** RCL always creates a rear-hexside backblast zone (C12.3). */
  createsBackblastZone: boolean;
  /** Original 11 TH DR triggers a Kindling Flame check in Burnable Terrain in the backblast zone (C12.4). */
  flameCheckOnOriginal11: boolean;
  /** Units (the RCL and its manning unit, if any) that lose concealment. */
  affectedUnits: PieceId[];
  /** Good Order enemy ground units with LOS to the RCL. */
  spottedBy: PieceId[];
}

export interface PiatRulesResult {
  canFire: boolean;
  reason: string | null;
  /** PIAT has no backblast (ASLRB C13.6 EXC). */
  hasBackblast: false;
  maxRange: number;
  range: number;
  /** Target height minus firer height (negative when target is lower). */
  elevationDiff: number;
  isSmcFirer: boolean;
  /** Per ASLRB C13.62, a SMC fires a PIAT at full effect with no penalty (0 DRM). */
  smcPenaltyDrm: 0;
  /** Leadership DRM does not apply to a firing SMC itself unless a separate non-firing leader directs (C13.62). */
  selfLeadershipApplies: boolean;
  /** Breakdown number (B10), repair dr (1–2), removal on 6 (ASLRB C13.63). */
  breakdownNumber: 10;
  canFireWp: false;
}

export interface MolotovProjectorCheckResult {
  canFire: boolean;
  reason: string | null;
  range: number;
  minRange: number;
  maxRange: number;
  elevationDiff: number;
  /** MOL-Projector is not a SCW and has no backblast (ASLRB C13.51). */
  hasBackblast: false;
  /** Basic TK# vs AFV (C7.34 / C13.54). */
  afvBasicTk: 6;
  /** Kill# vs unarmored vehicle on IFT Vehicle Line (C13.55). */
  unarmoredKillNumber: 9;
  /** HE FP vs Infantry/Gun (C13.56; doubled to 8 FP on CH). */
  infantryHeFp: 4;
  /** Hit places white Dispersed Smoke (C13.58). */
  placesDispersedSmoke: true;
  /** Hit triggers Burnable Terrain Flame check using colored TH dr (C13.57). */
  flameCheckOnHit: true;
  /** Malfunctions on Original TH DR 11 (C13.59). */
  malfDr: 11;
  /** Eliminated on Original TH DR 12 with Flame in firing Location if Burnable (C13.59). */
  elimFlameDr: 12;
}

export interface AtmmModifier {
  /** CC attack DRM when ATMM is placed (-3 per ASLRB C13.7). */
  readonly ccDrm: number;
  /** Original CC DR that malfunctions the ATMM (12 per ASLRB C13.74). */
  readonly malfOriginalDr: number;
  /** CCV reduction if the ATMM Check dr is an Original 6 (pinning the unit per C13.7 / A11.5). */
  readonly pinCcvPenalty: number;
}

export interface LatwRclState {
  /** Active ATMM placements in the current phase (`unitId -> { vehicle, ccDrm }`). */
  atmmPlaced: Record<PieceId, { vehicle: PieceId; ccDrm: number }>;
  /** Units that have already attempted an ATMM Check in the current phase. */
  atmmAttempted: PieceId[];
  /** Recorded backblast events. */
  backblastLog: LatwBackblastEvent[];
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Evaluate C13.8 / C13.81 Backblast consequences for a weapon kind at a firing Location. */
    'latw.backblast': {
      ctx: { loc: LocId | HexId; weaponKind: LatwRclWeaponKind; desperation?: boolean; pinned?: boolean };
      value: BackblastResult;
    };
  }
}

const BACKBLAST_WEAPONS = new Set(['BAZ', 'PSK', 'PF', 'PFK', 'RCL']);

const EMPTY_STATE: LatwRclState = {
  atmmPlaced: {},
  atmmAttempted: [],
  backblastLog: [],
};

const byId = (a: Piece, b: Piece) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Read the current `asl.latwRcl` extension state. */
export function latwRclState(env: QueryEnv): LatwRclState {
  const raw = env.state.ext[LATW_RCL_EXT] as Partial<LatwRclState> | undefined;
  if (!raw) return EMPTY_STATE;
  return {
    atmmPlaced: raw.atmmPlaced ?? {},
    atmmAttempted: raw.atmmAttempted ?? [],
    backblastLog: raw.backblastLog ?? [],
  };
}

// ---------------------------------------------------------------------------
// C13.8 / C13.81 — Backblast & Desperation
// ---------------------------------------------------------------------------

/**
 * Whether `weaponKind` produces Backblast (ASLRB C12.3, C13.8):
 * - `true` for BAZ, PSK, PF/PFk, and RCL.
 * - `false` for PIAT (C13.6 EXC), ATR (C13.2), and MOL-Projector (C13.51).
 */
export function hasBackblast(weaponKind: LatwRclWeaponKind): boolean {
  return BACKBLAST_WEAPONS.has(weaponKind.trim().toUpperCase());
}

/** Whether `loc` is a Cave Location (feature `'cave'` or sub-location `:cave`). */
function isCaveLoc(env: QueryEnv, loc: LocId | HexId): boolean {
  const hex = hexOfLoc(loc);
  return (parseLoc(loc).sub as string | undefined) === 'cave' || hasFeature(env, hex, 'cave');
}

/** Whether `hex` is a non-Factory building hex (excluding PTO huts). */
function isEnclosedBuildingHex(env: QueryEnv, hex: HexId): boolean {
  const h = hexOfLoc(hex);
  if (isFactoryHex(env, h)) return false;
  const t = terrainOf(env, h);
  if (t.building) return false; // PTO hut exempt from Backblast
  return !!statics(env).map.hex(h)?.buildingId || t.id.startsWith('building');
}

/** Whether `hex` is a rubble hex (inherent or rubbled building). */
function isRubbleHex(env: QueryEnv, hex: HexId): boolean {
  return isRubbled(env, hex) || terrainOf(env, hex).id.startsWith('rubble');
}

/**
 * Classify a firing Location for C13.8 Backblast:
 * - `'desperation'`: Pillbox, Sewer, Cave, or upper-level Building/Rubble (Desperation mandatory).
 * - `'choice'`: Ground-level Building or ground-level Rubble (unpinned firer may take +2 Case C3 TH DRM or Desperation).
 * - `null`: Open Ground, Woods, Factory, Rooftop, or other non-restrictive terrain.
 */
function backblastTerrainMode(env: QueryEnv, firerLoc: LocId | HexId): 'choice' | 'desperation' | null {
  if (isPillboxLoc(firerLoc) || isSewerLoc(firerLoc) || isCaveLoc(env, firerLoc)) return 'desperation';
  if (isRoofLoc(firerLoc)) return null;
  const hex = hexOfLoc(firerLoc);
  if (isRubbleHex(env, hex) || isEnclosedBuildingHex(env, hex)) {
    return isGroundLoc(firerLoc) ? 'choice' : 'desperation';
  }
  return null;
}

/**
 * Whether firing `weaponKind` from `firerHex` triggers C13.8 Backblast restrictions:
 * `true` in Building (EXC: Factory, Rooftop), Pillbox, Rubble, Sewer, or Cave enclosed Locations
 * when `hasBackblast(weaponKind)` is true.
 */
export function backblastRequired(env: QueryEnv, firerHex: LocId | HexId, weaponKind: LatwRclWeaponKind): boolean {
  if (!hasBackblast(weaponKind)) return false;
  return backblastTerrainMode(env, firerHex) !== null;
}

/**
 * Backblast IFT Firepower column for `weaponKind` (ASLRB C13.81, C12.31):
 * - Returns `0` for weapons without backblast (PIAT, ATR, MOL-P) or when avoiding Desperation
 *   via Case C3 (+2 TH DRM) (`isDesperation === false`).
 * - Returns `1` (1 FP column on the IFT using only the colored dr of the To Hit DR, no drm)
 *   when Desperation (C13.81) or RCL backblast attack (C12.31) applies.
 */
export function backblastAttackFp(weaponKind: LatwRclWeaponKind, isDesperation = true): number {
  if (!hasBackblast(weaponKind) || !isDesperation) return 0;
  return 1;
}

/** Evaluate full C13.8 / C13.81 Backblast consequences for a weapon kind at a firing Location. */
export function evaluateBackblast(
  env: QueryEnv,
  firerLoc: LocId | HexId,
  weaponKind: LatwRclWeaponKind,
  opts: { desperation?: boolean; pinned?: boolean } = {},
): BackblastResult {
  const bb = hasBackblast(weaponKind);
  if (!bb) {
    return {
      hasBackblast: false,
      required: false,
      fp: 0,
      thDrm: 0,
      desperation: false,
      canAvoidWithCaseC3: false,
      flameCheck: false,
    };
  }

  const mode = backblastTerrainMode(env, firerLoc);
  if (!mode) {
    return {
      hasBackblast: true,
      required: false,
      fp: 0,
      thDrm: 0,
      desperation: false,
      canAvoidWithCaseC3: false,
      flameCheck: false,
    };
  }

  const flameCheck = burnable(env, firerLoc);
  const pinned = opts.pinned === true;
  const canAvoidWithCaseC3 = mode === 'choice' && !pinned;
  const desperation = !canAvoidWithCaseC3 || opts.desperation === true;

  return {
    hasBackblast: true,
    required: true,
    fp: backblastAttackFp(weaponKind, desperation),
    thDrm: desperation ? 0 : 2,
    desperation,
    canAvoidWithCaseC3,
    flameCheck,
  };
}

// ---------------------------------------------------------------------------
// C12 — Recoilless Rifles (RCL) Concealment Loss & Backblast Zone
// ---------------------------------------------------------------------------

/**
 * Evaluate C12.22 concealment loss and C12.3/C12.4 backblast zone effects when a RCL fires:
 * - C12.22: A RCL (and the unit firing it) can never retain concealment when it fires in the LOS
 *   of any Good Order enemy ground unit, regardless of range or terrain.
 * - C12.3: Creates a backblast zone in the firing hex and rear hex(es) behind the LOF.
 * - C12.4: An Original 11 TH DR triggers a Kindling Flame check in Burnable Terrain in that zone.
 */
export function rclConcealmentLoss(env: QueryEnv, rclId: PieceId): RclConcealmentResult {
  const rcl = env.state.pieces[rclId];
  if (!rcl || rcl.loc.kind === 'eliminated' || rcl.loc.kind === 'offboard') {
    return {
      losesConcealment: false,
      createsBackblastZone: true,
      flameCheckOnOriginal11: true,
      affectedUnits: [],
      spottedBy: [],
    };
  }

  const rclLoc = locOf(env.state, rcl);
  const affectedUnits: PieceId[] = [rcl.id];
  if (rcl.loc.kind === 'held' && env.state.pieces[rcl.loc.by]) {
    affectedUnits.push(rcl.loc.by);
  }

  const spottedBy: PieceId[] = [];
  if (rclLoc) {
    for (const p of Object.values(env.state.pieces).sort(byId)) {
      if (p.side === rcl.side) continue;
      if (p.loc.kind === 'eliminated' || p.loc.kind === 'offboard') continue;
      const d = defOf(env, p);
      if (!isPersonnelDef(d) && !isVehicleDef(d)) continue;
      if (isVehicleDef(d) && isWreck(p)) continue;
      if (!isGoodOrder(env, p)) continue;
      const pLoc = locOf(env.state, p);
      if (pLoc && hasLos(env, pLoc, rclLoc)) {
        spottedBy.push(p.id);
      }
    }
  }

  return {
    losesConcealment: spottedBy.length > 0,
    createsBackblastZone: true,
    flameCheckOnOriginal11: true,
    affectedUnits,
    spottedBy,
  };
}

// ---------------------------------------------------------------------------
// C13.6 — PIAT Rules
// ---------------------------------------------------------------------------

/**
 * Evaluate PIAT firing rules (ASLRB C13.6, C13.61, C13.62, C13.63):
 * - No backblast (C13.6 EXC), max range 3 hexes, cannot fire WP.
 * - C13.61: Cannot fire at a target one or more levels lower in the same or an adjacent hex.
 * - C13.62: A SMC may fire a PIAT at full effect with no penalty (0 DRM), though no leadership
 *   modifier applies unless a separate non-firing leader directs the attack.
 * - C13.63: Breakdown number B10 (repaired on 1–2, removed on 6).
 */
export function piatRules(env: QueryEnv, firerId: PieceId, targetHex: LocId | HexId): PiatRulesResult {
  const firer = env.state.pieces[firerId];
  const isSmcFirer = !!firer && !!smc(env, firer);
  const base = {
    hasBackblast: false as const,
    maxRange: PIAT_MAX_RANGE,
    isSmcFirer,
    smcPenaltyDrm: 0 as const,
    selfLeadershipApplies: !isSmcFirer,
    breakdownNumber: 10 as const,
    canFireWp: false as const,
  };

  if (!firer || firer.loc.kind === 'eliminated' || firer.loc.kind === 'offboard') {
    return { ...base, canFire: false, reason: 'Firer is not on the board', range: 0, elevationDiff: 0 };
  }

  const firerLoc = locOf(env.state, firer);
  if (!firerLoc) {
    return { ...base, canFire: false, reason: 'Firer has no board Location', range: 0, elevationDiff: 0 };
  }

  const range = statics(env).map.distance(hexOfLoc(firerLoc), hexOfLoc(targetHex));
  const elevationDiff = heightOf(env, targetHex) - heightOf(env, firerLoc);

  if (range > PIAT_MAX_RANGE) {
    return {
      ...base,
      canFire: false,
      reason: `Target at range ${range} exceeds PIAT maximum range of ${PIAT_MAX_RANGE} hexes (ASLRB C13.6)`,
      range,
      elevationDiff,
    };
  }

  // C13.61: "A PIAT cannot be fired at a target one or more levels lower in the same or an adjacent hex."
  if (range <= 1 && elevationDiff < 0) {
    return {
      ...base,
      canFire: false,
      reason: 'A PIAT cannot fire at a target one or more levels lower in the same or an adjacent hex (ASLRB C13.61)',
      range,
      elevationDiff,
    };
  }

  return {
    ...base,
    canFire: true,
    reason: null,
    range,
    elevationDiff,
  };
}

// ---------------------------------------------------------------------------
// C13.5 — Molotov Projector (MOL-P)
// ---------------------------------------------------------------------------

/**
 * Evaluate Molotov Projector firing eligibility and combat parameters (ASLRB C13.5–C13.59):
 * - Range 1–2 hexes; no backblast (may fire from buildings/pillboxes/rooftops).
 * - C13.51: May not fire at a target at a different elevation if |elevation difference| > range.
 * - C13.54–C13.59: Basic TK# 6 vs AFV, Kill# 9 vs unarmored vehicle, 4-FP HE vs Infantry/Gun,
 *   Burnable Terrain Flame check + Dispersed Smoke on hit, B11 malfunction, X12 elimination + Flame.
 */
export function molotovProjectorCheck(
  env: QueryEnv,
  weaponId: PieceId,
  targetHex: LocId | HexId,
): MolotovProjectorCheckResult {
  const weapon = env.state.pieces[weaponId];
  const base = {
    minRange: MOL_P_MIN_RANGE,
    maxRange: MOL_P_MAX_RANGE,
    hasBackblast: false as const,
    afvBasicTk: 6 as const,
    unarmoredKillNumber: 9 as const,
    infantryHeFp: 4 as const,
    placesDispersedSmoke: true as const,
    flameCheckOnHit: true as const,
    malfDr: 11 as const,
    elimFlameDr: 12 as const,
  };

  if (!weapon || weapon.loc.kind === 'eliminated' || weapon.loc.kind === 'offboard') {
    return { ...base, canFire: false, reason: 'MOL-Projector is not on the board', range: 0, elevationDiff: 0 };
  }

  if (weapon.tags[T.malf] === true) {
    return { ...base, canFire: false, reason: 'MOL-Projector is malfunctioned (ASLRB C13.59)', range: 0, elevationDiff: 0 };
  }

  const fromLoc = locOf(env.state, weapon);
  if (!fromLoc) {
    return { ...base, canFire: false, reason: 'MOL-Projector has no board Location', range: 0, elevationDiff: 0 };
  }

  const range = statics(env).map.distance(hexOfLoc(fromLoc), hexOfLoc(targetHex));
  const elevationDiff = heightOf(env, targetHex) - heightOf(env, fromLoc);

  if (range < MOL_P_MIN_RANGE || range > MOL_P_MAX_RANGE) {
    return {
      ...base,
      canFire: false,
      reason: `MOL-Projector range must be ${MOL_P_MIN_RANGE}–${MOL_P_MAX_RANGE} hexes (got ${range}; ASLRB C13.5)`,
      range,
      elevationDiff,
    };
  }

  // C13.51: "may not fire at a target that lies at a different elevation than the firer if the elevation difference between them exceeds the range"
  if (Math.abs(elevationDiff) > range) {
    return {
      ...base,
      canFire: false,
      reason: `MOL-Projector elevation difference (${Math.abs(elevationDiff)}) exceeds range (${range}) (ASLRB C13.51)`,
      range,
      elevationDiff,
    };
  }

  return {
    ...base,
    canFire: true,
    reason: null,
    range,
    elevationDiff,
  };
}

// ---------------------------------------------------------------------------
// C13.7 — Anti-Tank Magnetic Mine (ATMM)
// ---------------------------------------------------------------------------

/** Whether a vehicle is a wagon or motorcycle (excluded from ATMM attacks per ASLRB C13.7). */
function isWagonOrMotorcycle(env: QueryEnv, v: Piece): boolean {
  const id = v.defId.toLowerCase();
  const name = (vehicle(env, v)?.name ?? '').toLowerCase();
  return (
    v.tags['wagon'] === true ||
    v.tags['motorcycle'] === true ||
    id.includes('wagon') ||
    id.includes('motorcycle') ||
    name.includes('wagon') ||
    name.includes('motorcycle')
  );
}

/**
 * Compute ATMM Check dr modifiers (ASLRB C13.7, C13.71):
 * - +1 for Half-Squad or Crew
 * - +2 for SMC
 * - +1 if CX
 * - +1 vs non-armored vehicle
 * Leadership and heroism never modify the ATMM Check dr (C13.71).
 */
export function atmmCheckDrm(env: QueryEnv, unitId: PieceId, vehicleId: PieceId): { drm: number; notes: string[] } {
  const u = pieceOf(env, unitId);
  const v = pieceOf(env, vehicleId);
  const vd = vehicle(env, v);
  const notes: string[] = [];
  let drm = 0;

  const m = mmc(env, u);
  if (m && (m.kind === 'hs' || m.kind === 'crew')) {
    drm += 1;
    notes.push(`+1 ${m.kind === 'hs' ? 'half-squad' : 'crew'}`);
  } else if (smc(env, u)) {
    drm += 2;
    notes.push('+2 SMC');
  }

  if (isCx(u)) {
    drm += 1;
    notes.push('+1 CX');
  }

  if (vd?.unarmored) {
    drm += 1;
    notes.push('+1 vs non-armored vehicle');
  }

  return { drm, notes };
}

/**
 * Why `unitId` may not declare an ATMM attack against `vehicleId` for `side`, or `null` when legal (ASLRB C13.7):
 * - Only during CCPh (CC) or MPh (CC Reaction Fire).
 * - German Infantry only, during or after 1944 (`year >= 1944` when scenario date is set).
 * - Unbroken and unpinned (`berserk` is eligible per C13.7).
 * - Target must be an enemy non-wreck vehicle (EXC: wagon or motorcycle) in the same hex.
 * - At most one ATMM Check per unit per phase.
 */
export function atmmIllegal(env: QueryEnv, unitId: PieceId, vehicleId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'CCPh' && env.state.phase !== 'MPh') {
    return 'ATMM may only be used during CC (CCPh) or CC Reaction Fire (MPh) (ASLRB C13.7)';
  }

  const year = nationalityYear(env);
  if (year !== null && year < ATMM_MIN_YEAR) {
    return `ATMM is only available to German Infantry in or after ${ATMM_MIN_YEAR} (scenario year ${year}; ASLRB C13.7)`;
  }

  const u = env.state.pieces[unitId];
  if (!u || u.loc.kind === 'eliminated' || u.loc.kind === 'offboard') {
    return 'Attacking unit is not on the board';
  }
  if (u.side !== side) return 'Attacking unit does not belong to the acting side';

  const ud = defOf(env, u);
  if (ud.nationality !== 'ge') {
    return 'Only German Infantry units have inherent ATMM (ASLRB C13.7)';
  }
  if (!mmc(env, u) && !smc(env, u)) {
    return 'Only Infantry units may use ATMM (ASLRB C13.7)';
  }
  if (isBroken(u)) return 'A broken unit may not use ATMM (ASLRB C13.7)';
  if (isPinned(u)) return 'A pinned unit may not use ATMM (ASLRB C13.7)';

  if (latwRclState(env).atmmAttempted.includes(unitId)) {
    return 'Unit has already made an ATMM Check in this phase (ASLRB C13.7)';
  }

  const v = env.state.pieces[vehicleId];
  if (!v || v.loc.kind === 'eliminated' || v.loc.kind === 'offboard') {
    return 'Target vehicle is not on the board';
  }
  if (v.side === side) return 'Cannot use ATMM against a friendly vehicle (ASLRB C13.7)';

  const vd = vehicle(env, v);
  if (!vd) return 'ATMM may only target a vehicle (ASLRB C13.7)';
  if (isWreck(v)) return 'Cannot use ATMM against a wreck (ASLRB C13.7)';
  if (isWagonOrMotorcycle(env, v)) {
    return 'ATMM may not be used against a wagon or motorcycle (ASLRB C13.7)';
  }

  const uHex = hexOf(env.state, u);
  const vHex = hexOf(env.state, v);
  if (!uHex || !vHex || uHex !== vHex) {
    return 'ATMM requires the attacking Infantry and target vehicle to be in the same hex (ASLRB C13.7)';
  }

  return null;
}

/**
 * Combat modifiers for a placed ATMM (ASLRB C13.7, C13.74):
 * - `-3` DRM to the unit's CC attack against the target vehicle (C13.7).
 * - Malfunctions (DRM NA) on an Original CC DR of 12 (C13.74).
 * - `-1` CCV penalty when an Original 6 ATMM Check dr pins the unit (C13.7 / A11.5).
 */
export function atmmModifier(): AtmmModifier {
  return {
    ccDrm: ATMM_CC_DRM,
    malfOriginalDr: ATMM_MALF_DR,
    pinCcvPenalty: -1,
  };
}

// ---------------------------------------------------------------------------
// RuleModule
// ---------------------------------------------------------------------------

export const aslLatwRclModule: RuleModule = {
  id: 'asl.latwRcl',
  ref: 'ASLRB C12, C13.5–C13.81',
  summary:
    'Full ASL Recoilless Rifles (C12) and LATW: MOL-Projector (C13.5), PIAT (C13.6), ATMM (C13.7), and Backblast / Desperation (C13.8–C13.81).',
  requires: [
    'common.pieces',
    'sk1.terrain',
    'sk1.cc',
    'sk2.elevation',
    'asl.locations',
    'asl.rubble',
    'asl.pillboxes',
    'asl.rooftops',
    'asl.factories',
    'asl.sewers',
    'asl.fire',
  ],
  install(r) {
    // ---------------------------------------------------------------- Query: latw.backblast
    r.contribute({
      id: 'asl.latwRcl.backblast',
      query: 'latw.backblast',
      ref: 'ASLRB C12.3, C13.8, C13.81',
      apply: (_v, { loc, weaponKind, desperation, pinned }, env) =>
        evaluateBackblast(env, loc, weaponKind, { desperation, pinned }),
    });

    // ---------------------------------------------------------------- CC DRM: placed ATMM (-3 per C13.7)
    r.contribute({
      id: 'asl.latwRcl.atmmCcDrm',
      query: 'cc.drm',
      ref: 'ASLRB C13.7',
      label: '-3 ATMM',
      when: ({ attackers, targets }, env) => {
        const placed = latwRclState(env).atmmPlaced;
        return attackers.some((a) => {
          const entry = placed[a];
          return !!entry && targets.includes(entry.vehicle);
        });
      },
      apply: (v) => v + ATMM_CC_DRM,
    });

    // ---------------------------------------------------------------- Event Reducers
    r.event<AtmmEvent>({
      type: 'asl.latw.atmm',
      apply(d, p) {
        const prev = (d.ext[LATW_RCL_EXT] as Partial<LatwRclState> | undefined) ?? {};
        const prevAttempted = prev.atmmAttempted ?? [];
        const atmmAttempted = prevAttempted.includes(p.unit) ? prevAttempted : [...prevAttempted, p.unit];
        const prevPlaced = prev.atmmPlaced ?? {};
        const atmmPlaced =
          p.outcome === 'placed' ? { ...prevPlaced, [p.unit]: { vehicle: p.vehicle, ccDrm: p.ccDrm } } : prevPlaced;
        d.ext[LATW_RCL_EXT] = {
          ...EMPTY_STATE,
          ...prev,
          atmmAttempted,
          atmmPlaced,
        };
      },
    });

    r.event<LatwBackblastEvent>({
      type: 'asl.latw.backblast',
      apply(d, p) {
        const prev = (d.ext[LATW_RCL_EXT] as Partial<LatwRclState> | undefined) ?? {};
        const prevLog = prev.backblastLog ?? [];
        d.ext[LATW_RCL_EXT] = {
          ...EMPTY_STATE,
          ...prev,
          backblastLog: [...prevLog, p],
        };
      },
    });

    r.event<Record<string, never>>({
      type: 'asl.latw.reset',
      apply(d) {
        const prev = (d.ext[LATW_RCL_EXT] as Partial<LatwRclState> | undefined) ?? {};
        d.ext[LATW_RCL_EXT] = {
          ...EMPTY_STATE,
          ...prev,
          atmmPlaced: {},
          atmmAttempted: [],
        };
      },
    });

    // Clear per-phase ATMM state when a phase ends.
    r.on<{ phase: string }>({
      id: 'asl.latwRcl.phaseEnd',
      event: 'turn.phaseEnded',
      handler(ctx) {
        const st = latwRclState(ctx);
        if (st.atmmAttempted.length > 0 || Object.keys(st.atmmPlaced).length > 0) {
          ctx.emit('asl.latw.reset', {});
        }
      },
    });

    // ---------------------------------------------------------------- Action: latw.atmm (ASLRB C13.7)
    r.action<AtmmAction>({
      type: 'latw.atmm',
      decisionKinds: [PHASE_DECISION, CC_HEX, CC_ARRANGE, CC_DECLARE],
      legal(env, d) {
        if (env.state.phase !== 'CCPh' && env.state.phase !== 'MPh') return [];
        const side = d.owner;
        const out: { type: 'latw.atmm'; unit: PieceId; vehicle: PieceId }[] = [];
        const pieces = Object.values(env.state.pieces).sort(byId);
        const units = pieces.filter((p) => p.side === side && (!!mmc(env, p) || !!smc(env, p)));
        const vehicles = pieces.filter((p) => p.side !== side && !!vehicle(env, p) && !isWreck(p));
        for (const u of units) {
          for (const v of vehicles) {
            if (!atmmIllegal(env, u.id, v.id, side)) {
              out.push({ type: 'latw.atmm', unit: u.id, vehicle: v.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return atmmIllegal(env, a.unit, a.vehicle, a.side);
      },
      resolve(ctx: Ctx, a) {
        const { drm, notes } = atmmCheckDrm(ctx, a.unit, a.vehicle);
        const roll = ctx.roll(`ATMM Check for ${a.unit} vs ${a.vehicle} (ASLRB C13.7)`, 1);
        const dr = roll.total;
        const final = dr + drm;

        let outcome: AtmmEvent['outcome'];
        let ccDrm = 0;

        if (dr === 6) {
          // C13.7: Original 6 pins the unit (even if berserk) and reduces CCV by 1.
          outcome = 'pinned';
          setTags(ctx, a.unit, { [T.pinned]: true });
        } else if (final <= 3) {
          outcome = 'placed';
          ccDrm = ATMM_CC_DRM;
        } else {
          outcome = 'none';
        }

        ctx.emit('asl.latw.atmm', {
          unit: a.unit,
          vehicle: a.vehicle,
          side: a.side,
          dr,
          drm,
          final,
          notes,
          outcome,
          ccDrm,
        } satisfies AtmmEvent);
      },
    });
  },
};
