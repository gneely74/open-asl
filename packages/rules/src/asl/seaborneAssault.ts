import {
  Layer,
  type Action,
  type Ctx,
  type HexId,
  type Piece,
  type PieceId,
  type QueryEnv,
  type RuleModule,
  type SideId,
} from '@asl/engine';
import { hexOfLoc, isGroundLoc } from '../common/location';
import { byId, defOf, hexOf, isVehicleDef, statics } from '../common/pieces';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { phaseOwner } from '../sk1/firePhases';
import { isGoodOrder, mmc, pieceOf, setTags, smc } from '../sk1/status';

/*
 * Full ASL Chapter G Landing Craft, Beaches & Seaborne Assaults (ASLRB G12–G14).
 *
 * - G12 Landing Craft: LCVP, LCM, LVT, and LCA amphibious assault craft.
 *   - G12.4 / G12.41 Ramp: Lowered/raised during the MPh (`lc.ramp`). Passengers cannot unload
 *     while the ramp is up, and lose armored front protection while the ramp is down.
 *   - G12.6 Beaching & Unbeaching (`lc.beach`): Landing Craft beach in Shallow Ocean or Beach
 *     hexes and may unbeach in the MPh (subject to Heavy Surf unbeaching DR per G13.442).
 *   - G13.441 Swamping: Surf-level swamping check (`lcSwampingCheck`) for craft in Ocean hexes.
 * - G13 Beaches: Zone classification (`deepOcean`, `shallowOcean`, `softSand`, `hardSand`,
 *   `hinterland`), wading MF, fire DRM, Sand Bog (G13.32), Hinterland +1 elevation, Sea Wall
 *   +2 TEM (G13.48), and Tetrahedra beach obstacles (G14.51).
 * - G14 Seaborne Assaults:
 *   - G14.2 Wading: Wading Infantry expend 2 MF in Shallow Ocean and cannot fire while wading.
 *   - G14.6 Naval OBA (NOBA): High-caliber 127mm–200mm+ naval gunfire directed by a Shore Fire
 *     Control Party (SFCP) with no radio malfunction (`navalOba.fire`).
 */

export const SEABORNE_ASSAULT_EXT = 'asl.seaborneAssault';
export const RAMP_DOWN_TAG = 'rampDown';
export const BEACHED_TAG = 'beached';

export type LandingCraftKind = 'lcvp' | 'lcm' | 'lvt' | 'lca';
export type BeachZone = 'deepOcean' | 'shallowOcean' | 'softSand' | 'hardSand' | 'hinterland';
export type SurfLevel = 'none' | 'mild' | 'moderate' | 'heavy';

export interface SwampingResult {
  dr: number;
  surfLevel: SurfLevel;
  swamped: boolean;
  sunkInDeepOcean: boolean;
  fastAgroundInShallowOcean: boolean;
  reason: string;
}

export interface BeachTerrainInfo {
  zone: BeachZone;
  /** Whether wading Infantry can enter this zone (Deep Ocean is impassable). */
  wadingAllowed: boolean;
  /** Infantry MF entry cost (Infinity for Deep Ocean, 2 for Shallow Ocean / Soft Sand, 1 for Hard Sand / Hinterland). */
  infantryMf: number;
  /** Extra MF over Open Ground (Soft Sand: +1 MF). */
  extraMf: number;
  /** Base IFT DRM vs Wading Infantry (-1 in Shallow Ocean; -2 when moving/exposed). */
  wadingFireDrm: number;
  /** Exposed/moving IFT DRM vs Wading Infantry (-2 in Shallow Ocean). */
  wadingMovingFireDrm: number;
  /** Whether vehicles are subject to Sand Bog in this zone (Soft Sand: true; G13.32). */
  vehicleBog: boolean;
  /** Elevation delta relative to Beach level (Ocean: -1, Sand: 0, Hinterland: +1). */
  elevationDelta: number;
  /** Base zone TEM (0; Sea Wall hexside grants +2 TEM). */
  tem: number;
  /** TEM granted by a Sea Wall hexside when present (G13.48). */
  seaWallTem: number;
  /** Whether Tetrahedra beach obstacles (G14.51) may occupy this zone. */
  allowsTetrahedra: boolean;
}

export interface NavalObaModuleConfig {
  id: string;
  side: SideId;
  /** Naval gun caliber in mm (127mm–200mm+; G14.6). */
  caliber: number;
  /** Optional Shore Fire Control Party (SFCP) observer piece id (G14.61). */
  sfcpId?: PieceId;
}

export interface SeaborneSsrParams {
  surfLevel?: SurfLevel;
  beachZones?: Record<HexId, BeachZone>;
  navalObaModules?: NavalObaModuleConfig[];
}

export interface LcRampEvent {
  craft: PieceId;
  down: boolean;
  hex: HexId | null;
  frontArmorLost: boolean;
  passengersCanUnload: boolean;
}

export interface LcBeachedEvent {
  craft: PieceId;
  beached: boolean;
  hex: HexId | null;
  zone: BeachZone | null;
  unbeachDr?: number;
  unbeachFailed?: boolean;
}

export interface NavalObaFiredEvent {
  moduleId: string;
  side: SideId;
  caliber: number;
  fp: number;
  targetHex: HexId;
  blastHexes: HexId[];
  sfcpId?: PieceId;
  radioMalfunctionImmune: true;
}

export interface SeaborneState {
  /** Landing Craft with bow ramp lowered (`craftId -> true`; ASLRB G12.41). */
  rampDown: Record<PieceId, boolean>;
  /** Landing Craft currently Beached (`craftId -> true`; ASLRB G12.6). */
  beached: Record<PieceId, boolean>;
  /** Scenario surf level (ASLRB G13.44). */
  surfLevel: SurfLevel;
  /** Per-hex beach zone overrides. */
  beachZones: Record<HexId, BeachZone>;
  /** Configured Naval OBA modules keyed by module id (ASLRB G14.6). */
  navalObaModules: Record<string, NavalObaModuleConfig>;
  /** Phase stamp of the last fire action per Naval OBA module. */
  navalObaFiredStamp: Record<string, string>;
  /** Recorded Landing Craft ramp events. */
  rampEvents: LcRampEvent[];
  /** Recorded Landing Craft beaching/unbeaching events. */
  beachEvents: LcBeachedEvent[];
  /** Recorded Naval OBA fire events. */
  navalObaEvents: NavalObaFiredEvent[];
}

export type LcRampAction = Action & {
  type: 'lc.ramp';
  craft: PieceId;
  down: boolean;
};

export type LcBeachAction = Action & {
  type: 'lc.beach';
  craft: PieceId;
  beached: boolean;
};

export type NavalObaFireAction = Action & {
  type: 'navalOba.fire';
  moduleId: string;
  targetHex: HexId;
};

const EMPTY_STATE: SeaborneState = {
  rampDown: {},
  beached: {},
  surfLevel: 'none',
  beachZones: {},
  navalObaModules: {},
  navalObaFiredStamp: {},
  rampEvents: [],
  beachEvents: [],
  navalObaEvents: [],
};

const LC_KINDS = new Set<string>(['lcvp', 'lcm', 'lvt', 'lca']);

const BEACH_TERRAIN_TO_ZONE: Record<string, BeachZone> = {
  'deep-ocean': 'deepOcean',
  'ocean-deep': 'deepOcean',
  deepOcean: 'deepOcean',
  'shallow-ocean': 'shallowOcean',
  'ocean-shallow': 'shallowOcean',
  shallowOcean: 'shallowOcean',
  'soft-sand': 'softSand',
  'beach-soft': 'softSand',
  softSand: 'softSand',
  sand: 'softSand',
  'hard-sand': 'hardSand',
  'beach-hard': 'hardSand',
  hardSand: 'hardSand',
  beach: 'hardSand',
  hinterland: 'hinterland',
};

const EXTRA_BEACH_TERRAINS = new Set<string>(Object.keys(BEACH_TERRAIN_TO_ZONE));

const BEACH_TERRAIN_INFO: Record<BeachZone, BeachTerrainInfo> = {
  deepOcean: {
    zone: 'deepOcean',
    wadingAllowed: false,
    infantryMf: Infinity,
    extraMf: Infinity,
    wadingFireDrm: 0,
    wadingMovingFireDrm: 0,
    vehicleBog: false,
    elevationDelta: -1,
    tem: 0,
    seaWallTem: 0,
    allowsTetrahedra: false,
  },
  shallowOcean: {
    zone: 'shallowOcean',
    wadingAllowed: true,
    infantryMf: 2,
    extraMf: 1,
    wadingFireDrm: -1,
    wadingMovingFireDrm: -2,
    vehicleBog: false,
    elevationDelta: -1,
    tem: 0,
    seaWallTem: 0,
    allowsTetrahedra: true,
  },
  softSand: {
    zone: 'softSand',
    wadingAllowed: false,
    infantryMf: 2,
    extraMf: 1,
    wadingFireDrm: 0,
    wadingMovingFireDrm: 0,
    vehicleBog: true,
    elevationDelta: 0,
    tem: 0,
    seaWallTem: 2,
    allowsTetrahedra: true,
  },
  hardSand: {
    zone: 'hardSand',
    wadingAllowed: false,
    infantryMf: 1,
    extraMf: 0,
    wadingFireDrm: 0,
    wadingMovingFireDrm: 0,
    vehicleBog: false,
    elevationDelta: 0,
    tem: 0,
    seaWallTem: 2,
    allowsTetrahedra: true,
  },
  hinterland: {
    zone: 'hinterland',
    wadingAllowed: false,
    infantryMf: 1,
    extraMf: 0,
    wadingFireDrm: 0,
    wadingMovingFireDrm: 0,
    vehicleBog: false,
    elevationDelta: 1,
    tem: 0,
    seaWallTem: 2,
    allowsTetrahedra: false,
  },
};

const phaseStamp = (env: QueryEnv): string => `${env.state.turn}:${env.state.attacker}:${env.state.phase}`;

function ssrSeaborneParams(env: QueryEnv): SeaborneSsrParams {
  const merged: SeaborneSsrParams = {};
  const modules: NavalObaModuleConfig[] = [];
  const zones: Record<HexId, BeachZone> = {};
  for (const s of statics(env).scenario.ssr) {
    if ((s.module !== 'seaborneAssault' && s.module !== SEABORNE_ASSAULT_EXT) || !s.params) continue;
    const p = s.params as unknown as SeaborneSsrParams;
    if (p.surfLevel) merged.surfLevel = p.surfLevel;
    if (p.beachZones) Object.assign(zones, p.beachZones);
    if (Array.isArray(p.navalObaModules)) modules.push(...p.navalObaModules);
  }
  if (Object.keys(zones).length > 0) merged.beachZones = zones;
  if (modules.length > 0) merged.navalObaModules = modules;
  return merged;
}

/** Current Seaborne Assault extension state from `state.ext[SEABORNE_ASSAULT_EXT]` merged with SSR config. */
export function seaborneState(env: QueryEnv): SeaborneState {
  const stored = env.state.ext[SEABORNE_ASSAULT_EXT] as SeaborneState | undefined;
  const ssr = ssrSeaborneParams(env);
  const ssrModules: Record<string, NavalObaModuleConfig> = {};
  for (const m of ssr.navalObaModules ?? []) {
    ssrModules[m.id] = m;
  }
  if (!stored) {
    return {
      ...EMPTY_STATE,
      surfLevel: ssr.surfLevel ?? EMPTY_STATE.surfLevel,
      beachZones: { ...(ssr.beachZones ?? {}) },
      navalObaModules: ssrModules,
    };
  }
  return {
    ...stored,
    surfLevel: stored.surfLevel !== 'none' ? stored.surfLevel : (ssr.surfLevel ?? stored.surfLevel),
    beachZones: { ...(ssr.beachZones ?? {}), ...stored.beachZones },
    navalObaModules: { ...ssrModules, ...stored.navalObaModules },
  };
}

// ---------------------------------------------------------------------------
// G12: Landing Craft
// ---------------------------------------------------------------------------

/** Determine the `LandingCraftKind` of `p`, or null if `p` is not a Landing Craft (ASLRB G12.1). */
export function landingCraftKindOf(env: QueryEnv, p: Piece): LandingCraftKind | null {
  const explicit = p.tags['lcKind'] ?? p.tags['landingCraft'];
  if (typeof explicit === 'string' && LC_KINDS.has(explicit)) {
    return explicit as LandingCraftKind;
  }
  if (explicit === true) return 'lcvp';
  const d = defOf(env, p);
  if (isVehicleDef(d)) {
    const name = d.name.toLowerCase();
    if (name.includes('lcvp')) return 'lcvp';
    if (name.includes('lcm')) return 'lcm';
    if (name.includes('lvt')) return 'lvt';
    if (name.includes('lca')) return 'lca';
    if (name.includes('landing craft')) return 'lcvp';
  }
  return null;
}

/** True if `craftId` refers to an active Landing Craft piece (ASLRB G12.1). */
export function isLandingCraft(env: QueryEnv, craftId: PieceId): boolean {
  const p = env.state.pieces[craftId];
  if (!p || p.loc.kind === 'eliminated') return false;
  return landingCraftKindOf(env, p) !== null;
}

/** True if the Landing Craft's bow ramp is currently lowered (ASLRB G12.41). */
export function isRampDown(p: Piece): boolean {
  return p.tags[RAMP_DOWN_TAG] === true;
}

/** True if the Landing Craft is currently Beached (ASLRB G12.6). */
export function isBeached(p: Piece): boolean {
  return p.tags[BEACHED_TAG] === true;
}

/** True if Passengers aboard `p` may currently unload (Beached with ramp lowered; ASLRB G12.4, G12.41). */
export function lcPassengersCanUnload(p: Piece): boolean {
  return isBeached(p) && isRampDown(p);
}

/** True if Passengers aboard `p` retain front armored protection (ramp raised; ASLRB G12.123, G12.41). */
export function lcPassengersFrontArmored(p: Piece): boolean {
  return !isRampDown(p);
}

/**
 * Why `craftId` of `side` may not set its bow ramp to `down`, or null if legal (ASLRB G12.4, G12.41).
 * - Allowed only during the owner's MPh.
 * - Craft must be an active, non-wreck Landing Craft on the map.
 * - Lowering the ramp requires the Landing Craft to be Beached.
 */
export function lcRampIllegal(
  env: QueryEnv,
  craftId: PieceId,
  down: boolean,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Landing Craft ramp may only be raised or lowered during the owner's MPh (ASLRB G12.41)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may raise or lower a Landing Craft ramp during MPh (ASLRB G12.41)';
  }
  const p = env.state.pieces[craftId];
  if (!p || p.loc.kind !== 'hex') {
    return 'Landing Craft is not on the map (ASLRB G12.41)';
  }
  if (!isLandingCraft(env, craftId)) {
    return 'Target piece is not a Landing Craft (ASLRB G12.1)';
  }
  if (p.side !== side) {
    return 'Not your Landing Craft (ASLRB G12.41)';
  }
  if (p.tags['wreck'] === true || p.tags['sunk'] === true) {
    return 'A wrecked or sunk Landing Craft cannot operate its ramp (ASLRB G12.69)';
  }
  const currentlyDown = isRampDown(p);
  if (down && currentlyDown) {
    return 'Landing Craft ramp is already down (ASLRB G12.41)';
  }
  if (!down && !currentlyDown) {
    return 'Landing Craft ramp is already up (ASLRB G12.41)';
  }
  if (down && !isBeached(p)) {
    return 'Landing Craft must be Beached before lowering its ramp (ASLRB G12.41)';
  }
  return null;
}

/**
 * Why `craftId` of `side` may not change Beached status to `beached`, or null if legal (ASLRB G12.6).
 * - Allowed only during the owner's MPh.
 * - Beaching requires the Landing Craft to be in a Shallow Ocean or Beach (Hard/Soft Sand) hex.
 * - Unbeaching is disallowed if the craft is immobilized or Fast Aground.
 */
export function lcBeachIllegal(
  env: QueryEnv,
  craftId: PieceId,
  beached: boolean,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Landing Craft may only Beach or un-Beach during the owner's MPh (ASLRB G12.6)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may Beach or un-Beach a Landing Craft during MPh (ASLRB G12.6)';
  }
  const p = env.state.pieces[craftId];
  if (!p || p.loc.kind !== 'hex') {
    return 'Landing Craft is not on the map (ASLRB G12.6)';
  }
  if (!isLandingCraft(env, craftId)) {
    return 'Target piece is not a Landing Craft (ASLRB G12.1)';
  }
  if (p.side !== side) {
    return 'Not your Landing Craft (ASLRB G12.6)';
  }
  if (p.tags['wreck'] === true || p.tags['sunk'] === true) {
    return 'A wrecked or sunk Landing Craft cannot Beach or un-Beach (ASLRB G12.69)';
  }
  const currentlyBeached = isBeached(p);
  if (beached && currentlyBeached) {
    return 'Landing Craft is already Beached (ASLRB G12.6)';
  }
  if (!beached && !currentlyBeached) {
    return 'Landing Craft is not currently Beached (ASLRB G12.6)';
  }
  const hex = hexOf(env.state, p)!;
  const zone = beachZoneAt(env, hex);
  if (beached) {
    if (zone !== 'shallowOcean' && zone !== 'hardSand' && zone !== 'softSand') {
      return 'Landing Craft can only Beach in a Shallow Ocean or Beach hex (ASLRB G12.6, G13.4)';
    }
  } else {
    if (p.tags['immobilized'] === true || p.tags['fastAground'] === true) {
      return 'An immobilized or Fast Aground Landing Craft cannot un-Beach (ASLRB G12.211, G12.6)';
    }
  }
  return null;
}

/**
 * Evaluate a Landing Craft Swamping DR against the current surf level (ASLRB G13.441).
 * - `none`: no swamping possible.
 * - `mild`: swamps on DR ≥ 12.
 * - `moderate`: swamps on DR ≥ 11.
 * - `heavy`: swamps on DR ≥ 10 (Original 12 in Heavy Surf always swamps: sinks in Deep Ocean, Fast Aground in Shallow Ocean).
 */
export function lcSwampingCheck(dr: number, surfLevel: SurfLevel): SwampingResult {
  const threshold =
    surfLevel === 'none'
      ? Infinity
      : surfLevel === 'mild'
        ? 12
        : surfLevel === 'moderate'
          ? 11
          : 10;
  const swamped = dr >= threshold;
  return {
    dr,
    surfLevel,
    swamped,
    sunkInDeepOcean: swamped,
    fastAgroundInShallowOcean: swamped,
    reason: swamped
      ? `Swamped in ${surfLevel} surf (DR ${dr} ≥ ${threshold}; ASLRB G13.441)`
      : `Cleared ${surfLevel} surf swamping check (DR ${dr}; ASLRB G13.441)`,
  };
}

// ---------------------------------------------------------------------------
// G13: Beaches
// ---------------------------------------------------------------------------

/** Classify `hex` into a Chapter G BeachZone, or null if it is not a beach/ocean/hinterland hex (ASLRB G13.2–G13.4). */
export function beachZoneAt(env: QueryEnv, hex: HexId): BeachZone | null {
  const override = seaborneState(env).beachZones[hex];
  if (override) return override;
  const spec = statics(env).map.hex(hex);
  if (!spec) return null;
  const byTerrain = BEACH_TERRAIN_TO_ZONE[spec.terrain];
  if (byTerrain) return byTerrain;
  for (const f of spec.features ?? []) {
    if (f.startsWith('zone:')) {
      const z = f.slice(5);
      if (z in BEACH_TERRAIN_INFO) return z as BeachZone;
    }
    const byFeature = BEACH_TERRAIN_TO_ZONE[f];
    if (byFeature) return byFeature;
  }
  return null;
}

/** True if `hex` has a Sea Wall feature granting +2 TEM (ASLRB G13.48 / B9). */
export function hasSeaWall(env: QueryEnv, hex: HexId): boolean {
  const features = statics(env).map.hex(hexOfLoc(hex))?.features ?? [];
  return features.some((f) => f === 'seawall' || f === 'sea-wall' || f.startsWith('seawall:'));
}

/** True if `hex` contains Tetrahedra beach obstacles (ASLRB G14.51). */
export function hasTetrahedra(env: QueryEnv, hex: HexId): boolean {
  const h = hexOfLoc(hex);
  const features = statics(env).map.hex(h)?.features ?? [];
  if (features.some((f) => f === 'tetrahedra' || f === 'tetrahedron')) return true;
  return env.state.hexMarkers[h]?.['tetrahedra'] === true;
}

/** Pure terrain rules summary for a BeachZone (ASLRB G13.2–G13.4, G14.51). */
export function beachTerrainInfo(zone: BeachZone): BeachTerrainInfo {
  return BEACH_TERRAIN_INFO[zone];
}

// ---------------------------------------------------------------------------
// G14: Seaborne Assaults — Wading & Naval OBA
// ---------------------------------------------------------------------------

/**
 * Infantry wading/beach MF cost to enter `hex` (ASLRB G13.3, G13.42, G14.2).
 * - Deep Ocean: `Infinity` (impassable to wading).
 * - Shallow Ocean: `2` MF (wading).
 * - Soft Sand: `2` MF (+1 MF over Open Ground).
 * - Hard Sand / Hinterland / non-beach: `1` MF.
 */
export function wadingMfCost(env: QueryEnv, hex: HexId): number {
  const zone = beachZoneAt(env, hex);
  if (!zone) return 1;
  return beachTerrainInfo(zone).infantryMf;
}

/** True if `unitId` is Infantry/Personnel currently Wading in Shallow Ocean (ASLRB G13.42, G14.2). */
export function isWadingInfantry(env: QueryEnv, unitId: PieceId): boolean {
  const p = env.state.pieces[unitId];
  if (!p || p.loc.kind !== 'hex') return false;
  if (!mmc(env, p) && !smc(env, p)) return false;
  return beachZoneAt(env, p.loc.hex) === 'shallowOcean';
}

/** True if `unitId` is allowed to fire; Wading Infantry in Shallow Ocean cannot fire (ASLRB G14.2). */
export function canFireWhileWading(env: QueryEnv, unitId: PieceId): boolean {
  return !isWadingInfantry(env, unitId);
}

/**
 * Naval OBA IFT Firepower by gun caliber in mm (ASLRB G14.6, C1.22).
 * High-caliber naval batteries (127mm–200mm+):
 * - ≥ 200mm: 36 FP
 * - 150–199mm: 30 FP
 * - 127–149mm: 24 FP
 * - 120–126mm: 20 FP
 * - 100–119mm: 16 FP
 * - < 100mm: 12 FP
 */
export function navalObaFp(caliber: number): number {
  if (caliber >= 200) return 36;
  if (caliber >= 150) return 30;
  if (caliber >= 127) return 24;
  if (caliber >= 120) return 20;
  if (caliber >= 100) return 16;
  return 12;
}

/**
 * Why Naval OBA module `moduleId` of `side` may not fire on `targetHex`, or null if legal (ASLRB G14.6).
 * - Allowed only during the owning side's PFPh or DFPh.
 * - Module must be configured for `side` and not have already fired this phase.
 * - If a Shore Fire Control Party (SFCP) is assigned, it must be on-map and in Good Order.
 * - Naval OBA is immune to normal radio malfunction (G14.6).
 */
export function navalObaIllegal(
  env: QueryEnv,
  moduleId: string,
  targetHex: HexId,
  side: SideId,
): string | null {
  if ((env.state.phase !== 'PFPh' && env.state.phase !== 'DFPh') || phaseOwner(env) !== side) {
    return "Naval OBA may only fire during the owning side's PFPh or DFPh (ASLRB G14.6)";
  }
  const st = seaborneState(env);
  const cfg = st.navalObaModules[moduleId];
  if (!cfg) {
    return `Unknown Naval OBA module "${moduleId}" (ASLRB G14.6)`;
  }
  if (cfg.side !== side) {
    return 'Naval OBA module does not belong to this side (ASLRB G14.6)';
  }
  if (st.navalObaFiredStamp[moduleId] === phaseStamp(env)) {
    return 'Naval OBA module has already fired this phase (ASLRB G14.6)';
  }
  if (!statics(env).map.hex(targetHex)) {
    return `Target hex "${targetHex}" is not on the map (ASLRB G14.6)`;
  }
  if (cfg.sfcpId) {
    const sfcp = env.state.pieces[cfg.sfcpId];
    if (!sfcp || sfcp.loc.kind !== 'hex') {
      return 'Shore Fire Control Party (SFCP) is not on the map (ASLRB G14.61)';
    }
    if (sfcp.side !== side) {
      return 'Shore Fire Control Party (SFCP) does not belong to this side (ASLRB G14.61)';
    }
    if (!isGoodOrder(env, sfcp)) {
      return 'Shore Fire Control Party (SFCP) must be in Good Order to direct Naval OBA (ASLRB G14.61)';
    }
  }
  return null;
}

function blastAreaHexes(env: QueryEnv, center: HexId): HexId[] {
  const map = statics(env).map;
  if (!map.hex(center)) return [];
  const out: HexId[] = [center];
  for (const nb of map.neighbors(center)) {
    if (map.hex(nb)) out.push(nb);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Module definition
// ---------------------------------------------------------------------------

export const aslSeaborneAssaultModule: RuleModule = {
  id: 'asl.seaborneAssault',
  ref: 'ASLRB G12–G14',
  summary:
    'Full ASL Landing Craft (ramp toggle, beaching/unbeaching, swamping), Beaches (Deep/Shallow Ocean, Soft/Hard Sand, Hinterland, Sea Wall, Tetrahedra), Wading, and Naval OBA.',
  requires: ['common.pieces', 'sk1.status', 'sk1.terrain'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<LcRampEvent>({
      type: 'asl.lc.ramp',
      apply(d, payload) {
        const cur = (d.ext[SEABORNE_ASSAULT_EXT] as SeaborneState | undefined) ?? EMPTY_STATE;
        const nextRamp = { ...cur.rampDown };
        if (payload.down) {
          nextRamp[payload.craft] = true;
        } else {
          delete nextRamp[payload.craft];
        }
        d.ext[SEABORNE_ASSAULT_EXT] = {
          ...cur,
          rampDown: nextRamp,
          rampEvents: [...cur.rampEvents, payload],
        } satisfies SeaborneState;
      },
    });

    r.event<LcBeachedEvent>({
      type: 'asl.lc.beached',
      apply(d, payload) {
        const cur = (d.ext[SEABORNE_ASSAULT_EXT] as SeaborneState | undefined) ?? EMPTY_STATE;
        const nextBeached = { ...cur.beached };
        const nextRamp = { ...cur.rampDown };
        if (payload.beached) {
          nextBeached[payload.craft] = true;
        } else {
          delete nextBeached[payload.craft];
          delete nextRamp[payload.craft];
        }
        d.ext[SEABORNE_ASSAULT_EXT] = {
          ...cur,
          beached: nextBeached,
          rampDown: nextRamp,
          beachEvents: [...cur.beachEvents, payload],
        } satisfies SeaborneState;
      },
    });

    r.event<NavalObaFiredEvent>({
      type: 'asl.navalOba.fired',
      apply(d, payload) {
        const cur = (d.ext[SEABORNE_ASSAULT_EXT] as SeaborneState | undefined) ?? EMPTY_STATE;
        const stamp = `${d.turn}:${d.attacker}:${d.phase}`;
        d.ext[SEABORNE_ASSAULT_EXT] = {
          ...cur,
          navalObaFiredStamp: {
            ...cur.navalObaFiredStamp,
            [payload.moduleId]: stamp,
          },
          navalObaEvents: [...cur.navalObaEvents, payload],
        } satisfies SeaborneState;
      },
    });

    // ---------------------------------------------------------------- Terrain fallback & modifiers
    r.contribute({
      id: 'asl.seaborneAssault.fallbackTerrain',
      query: 'hex.terrain',
      layer: Layer.Base,
      when: ({ hex }, env) => {
        const raw = statics(env).map.hex(hex)?.terrain;
        return !!raw && EXTRA_BEACH_TERRAINS.has(raw) && !statics(env).terrain[raw];
      },
      apply: () => 'open',
    });

    r.contribute({
      id: 'asl.seaborneAssault.seaWallTem',
      query: 'hex.tem',
      ref: 'ASLRB G13.48',
      label: '+2 TEM (Sea Wall)',
      when: ({ hex }, env) => isGroundLoc(hex) && hasSeaWall(env, hex),
      apply: (v) => v + 2,
    });

    r.contribute({
      id: 'asl.seaborneAssault.wadingMoveCost',
      query: 'move.cost',
      layer: Layer.Base + 10,
      ref: 'ASLRB G13.3, G14.2',
      when: ({ to, loc }, env) => isGroundLoc(loc ?? to) && beachZoneAt(env, to) !== null,
      apply: (v, { to }, env) => {
        const cost = wadingMfCost(env, to);
        return cost === Infinity ? Infinity : Math.max(v, cost);
      },
    });

    // ---------------------------------------------------------------- Action: lc.ramp (G12.41)
    r.action<LcRampAction>({
      type: 'lc.ramp',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'lc.ramp'; craft: PieceId; down: boolean }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== d.owner || !isLandingCraft(env, p.id)) continue;
          for (const down of [true, false]) {
            if (!lcRampIllegal(env, p.id, down, d.owner)) {
              out.push({ type: 'lc.ramp', craft: p.id, down });
            }
          }
        }
        return out;
      },
      validate: (env, a) => lcRampIllegal(env, a.craft, a.down, a.side),
      resolve(ctx: Ctx, a) {
        const craft = pieceOf(ctx, a.craft);
        const hex = hexOf(ctx.state, craft);
        setTags(ctx, a.craft, { [RAMP_DOWN_TAG]: a.down ? true : null });
        ctx.emit('asl.lc.ramp', {
          craft: a.craft,
          down: a.down,
          hex,
          frontArmorLost: a.down,
          passengersCanUnload: a.down && isBeached(craft),
        } satisfies LcRampEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // ---------------------------------------------------------------- Action: lc.beach (G12.6)
    r.action<LcBeachAction>({
      type: 'lc.beach',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        const out: { type: 'lc.beach'; craft: PieceId; beached: boolean }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== d.owner || !isLandingCraft(env, p.id)) continue;
          for (const beached of [true, false]) {
            if (!lcBeachIllegal(env, p.id, beached, d.owner)) {
              out.push({ type: 'lc.beach', craft: p.id, beached });
            }
          }
        }
        return out;
      },
      validate: (env, a) => lcBeachIllegal(env, a.craft, a.beached, a.side),
      resolve(ctx: Ctx, a) {
        const craft = pieceOf(ctx, a.craft);
        const hex = hexOf(ctx.state, craft);
        const zone = hex ? beachZoneAt(ctx, hex) : null;
        if (a.beached) {
          setTags(ctx, a.craft, { [BEACHED_TAG]: true });
          ctx.emit('asl.lc.beached', {
            craft: a.craft,
            beached: true,
            hex,
            zone,
          } satisfies LcBeachedEvent);
        } else {
          const surf = seaborneState(ctx).surfLevel;
          if (surf === 'heavy') {
            const dr = ctx.roll('Landing Craft Unbeaching DR').total;
            if (dr >= 9) {
              ctx.emit('asl.lc.beached', {
                craft: a.craft,
                beached: true,
                hex,
                zone,
                unbeachDr: dr,
                unbeachFailed: true,
              } satisfies LcBeachedEvent);
              ctx.popDecision();
              askPhaseOwner(ctx, a.side);
              return;
            }
            setTags(ctx, a.craft, { [BEACHED_TAG]: null, [RAMP_DOWN_TAG]: null });
            ctx.emit('asl.lc.beached', {
              craft: a.craft,
              beached: false,
              hex,
              zone,
              unbeachDr: dr,
              unbeachFailed: false,
            } satisfies LcBeachedEvent);
          } else {
            setTags(ctx, a.craft, { [BEACHED_TAG]: null, [RAMP_DOWN_TAG]: null });
            ctx.emit('asl.lc.beached', {
              craft: a.craft,
              beached: false,
              hex,
              zone,
            } satisfies LcBeachedEvent);
          }
        }
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // ---------------------------------------------------------------- Action: navalOba.fire (G14.6)
    r.action<NavalObaFireAction>({
      type: 'navalOba.fire',
      decisionKinds: [PHASE_DECISION],
      legal() {
        // Naval OBA targets are open-ended map hexes; validated explicitly via validate().
        return [];
      },
      validate: (env, a) => navalObaIllegal(env, a.moduleId, a.targetHex, a.side),
      resolve(ctx: Ctx, a) {
        const cfg = seaborneState(ctx).navalObaModules[a.moduleId]!;
        const fp = navalObaFp(cfg.caliber);
        const blastHexes = blastAreaHexes(ctx, a.targetHex);
        ctx.emit('asl.navalOba.fired', {
          moduleId: a.moduleId,
          side: a.side,
          caliber: cfg.caliber,
          fp,
          targetHex: a.targetHex,
          blastHexes,
          ...(cfg.sfcpId ? { sfcpId: cfg.sfcpId } : {}),
          radioMalfunctionImmune: true,
        } satisfies NavalObaFiredEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });
  },
};
