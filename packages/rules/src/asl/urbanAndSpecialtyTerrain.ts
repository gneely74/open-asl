import type { HexId, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { sideToward } from '../common/hexCorners';
import { hexOfLoc, parseLoc, type LocId } from '../common/location';
import { statics } from '../common/pieces';
import { hasFeature } from '../sk1/terrain';
import { moverDef } from '../sk3/status';
import { isFactoryHex } from './factories';
import { rubbleAt } from './rubble';

/*
 * Full ASL Urban & Specialty Terrain (ASLRB B23.71/B23.74, B24.11, B27.56, B31, B34–B37).
 *
 * - Rowhouses (B23.71, B23.711): Thick black bar blocks direct movement and LOS between adjacent
 *   rowhouse hexes unless breached (or both hexes are completely rubbled). Ground-level Infantry
 *   may still move between adjacent rowhouse hexes via vertex bypass (+1 MF in the hex exited,
 *   plus 2 MF to enter the adjacent building).
 * - Cellars (B23.41, O6): Sub-ground building Location (`:cellar` or `:-1`) with +3 stone / +2
 *   wooden building TEM and LOS restricted to adjacent hexes or same-building Locations.
 * - HE/OBA Rubble & Shellhole Creation (B24.11, B2.1): Pure threshold checks for HE rubble
 *   eligibility (70mm+ KIA with +1 stone drm) and shellhole creation (150mm+ on KIA, 100mm+ on
 *   Original 2), plus `asl.terrain.shellholeCreated` event tracking.
 * - Anti-Tank Ditch (B27.56): Impassable to all vehicles unless bridged; Infantry pay +2 MF + COT
 *   to enter/exit and receive +2 Trench TEM while inside.
 * - Specialty Terrain (B31 Village, B34 Towers, B35 Light Woods, B36 Prepared Fire Zone,
 *   B37 Debris): Unified descriptor query `'terrain.specialtyInfo'`, `'terrain.atDitch'`, and
 *   `'terrain.pfzDrm'`.
 */

export const URBAN_SPECIALTY_EXT = 'asl.urbanSpecialty';

/** Extra MF required for Infantry ground-level Rowhouse vertex bypass (ASLRB B23.71). */
export const ROWHOUSE_BYPASS_EXTRA_MF = 1;

/** Trench TEM for Infantry occupying an Anti-Tank Ditch (ASLRB B27.52, B27.56). */
export const AT_DITCH_INFANTRY_TEM = 2;

/** Extra MF to enter/exit an Anti-Tank Ditch counter (ASLRB B27.56). */
export const AT_DITCH_EXTRA_MF = 2;

export type SpecialtyTerrainKind = 'village' | 'tower' | 'light-woods' | 'pfz' | 'debris';

export interface SpecialtyTerrainInfo {
  kind: SpecialtyTerrainKind;
  tem: number;
  hindrance: number;
  mfCost: number;
  mpCost: number;
  bogCheck: boolean;
  height?: number;
  pfzDrm?: number;
  bogDrm?: number;
}

export interface UrbanSpecialtyState {
  shellholes: HexId[];
  breachedHexsides: string[];
  atDitches: HexId[];
  bridgedAtDitches: HexId[];
  pfzOwners: Record<HexId, SideId>;
  debrisHexes: HexId[];
}

export interface ShellholeCreatedEvent {
  hex: HexId;
  caliber?: number;
  originalDr?: number;
  source?: 'he' | 'oba' | 'bomb' | 'ssr';
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Specialty terrain descriptor for B31 Village, B34 Tower, B35 Light Woods, B36 PFZ, or B37 Debris. */
    'terrain.specialtyInfo': { ctx: { hex: HexId }; value: SpecialtyTerrainInfo | null };
    /** Whether `hex` contains an Anti-Tank Ditch (ASLRB B27.56). */
    'terrain.atDitch': { ctx: { hex: HexId }; value: boolean };
    /** Prepared Fire Zone DRM (-1 for the owning defender firing into a PFZ hex, else 0; ASLRB B36). */
    'terrain.pfzDrm': { ctx: { hex: HexId; firingSide: SideId }; value: number };
  }
}

type HexWithHexsides = { hexsides?: Record<number, string> };

const EMPTY_STATE: UrbanSpecialtyState = {
  shellholes: [],
  breachedHexsides: [],
  atDitches: [],
  bridgedAtDitches: [],
  pfzOwners: {},
  debrisHexes: [],
};

/** Read the current Urban & Specialty Terrain extension state. */
export function urbanSpecialtyState(env: QueryEnv): UrbanSpecialtyState {
  const raw = env.state.ext[URBAN_SPECIALTY_EXT] as Partial<UrbanSpecialtyState> | undefined;
  if (!raw) return EMPTY_STATE;
  return {
    shellholes: raw.shellholes ?? [],
    breachedHexsides: raw.breachedHexsides ?? [],
    atDitches: raw.atDitches ?? [],
    bridgedAtDitches: raw.bridgedAtDitches ?? [],
    pfzOwners: raw.pfzOwners ?? {},
    debrisHexes: raw.debrisHexes ?? [],
  };
}

/** Canonical key for an undirected hexside between `a` and `b`. */
export const hexsidePairKey = (a: HexId, b: HexId): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

// ---------------------------------------------------------------------------
// B23.71 / B23.74 — Rowhouses & Black-Bar Bypass / Breach
// ---------------------------------------------------------------------------

/**
 * True if the hexside between `fromHex` and `toHex` has an intact Rowhouse black bar (ASLRB B23.71).
 * Recognizes `map.hexside`, `hex.features` (`'rowhouse:<neighbor>'`), and `hex.hexsides[dir] === 'rowhouse'`.
 * Per B23.71, the black bar ceases to exist only when both hexes forming the hexside are completely rubbled.
 */
export function hasRowhouseBar(env: QueryEnv, fromHex: HexId, toHex: HexId): boolean {
  if (fromHex === toHex) return false;
  const map = statics(env).map;
  if (rubbleAt(env, fromHex)?.from === 0 && rubbleAt(env, toHex)?.from === 0) return false;

  if (map.hexside?.(fromHex, toHex)?.some((h) => h.kind === 'rowhouse')) return true;
  if (map.hexside?.(toHex, fromHex)?.some((h) => h.kind === 'rowhouse')) return true;

  const ha = map.hex(fromHex);
  const hb = map.hex(toHex);
  if (ha?.features.includes(`rowhouse:${toHex}`)) return true;
  if (hb?.features.includes(`rowhouse:${fromHex}`)) return true;

  const sideAB = sideToward(map, fromHex, toHex);
  if (sideAB !== null && (ha as HexWithHexsides | undefined)?.hexsides?.[sideAB] === 'rowhouse') return true;
  const sideBA = sideToward(map, toHex, fromHex);
  if (sideBA !== null && (hb as HexWithHexsides | undefined)?.hexsides?.[sideBA] === 'rowhouse') return true;

  return false;
}

/**
 * Check whether direct movement between adjacent Rowhouse hexes `fromHex` and `toHex` is illegal
 * due to a Rowhouse black bar (ASLRB B23.71, B23.711, B23.74).
 *
 * Returns `null` when allowed (no black bar, or hexside is breached); otherwise returns the reason
 * string explaining that direct movement is blocked unless breached or using ground-level vertex
 * bypass (+1 MF).
 */
export function rowhouseBypassIllegal(
  env: QueryEnv,
  fromHex: HexId,
  toHex: HexId,
  isBreached = false,
): string | null {
  if (!hasRowhouseBar(env, fromHex, toHex)) return null;
  if (isBreached) return null;
  if (urbanSpecialtyState(env).breachedHexsides.includes(hexsidePairKey(fromHex, toHex))) return null;
  return 'Rowhouse black bar blocks direct movement between adjacent rowhouse hexes unless breached; ground-level Infantry must use vertex bypass (+1 MF) (ASLRB B23.71, B23.74)';
}

// ---------------------------------------------------------------------------
// B23.41 / O6 — Cellars
// ---------------------------------------------------------------------------

/** Whether `loc` designates a building Cellar Location (`:cellar` or level `-1`). */
export function isCellarLoc(loc: LocId): boolean {
  const parsed = parseLoc(loc);
  return (parsed.sub as string | undefined) === 'cellar' || parsed.level === -1;
}

/**
 * Building Cellar TEM for `hex` (ASLRB B23.41 / O6):
 * - `+3` for a stone building cellar;
 * - `+2` for a wooden building cellar;
 * - `0` for non-buildings or Factories (which have no cellars per B23.742).
 */
export function cellarTem(env: QueryEnv, hex: HexId | LocId): number {
  const hId = hexOfLoc(hex);
  const h = statics(env).map.hex(hId);
  if (!h || isFactoryHex(env, hId)) return 0;
  if (h.terrain === 'building-stone' || h.terrain === 'rubble-stone') return 3;
  if (h.terrain === 'building-wood' || h.terrain === 'rubble-wood') return 2;
  return 0;
}

/**
 * Whether LOS is permitted between `fromLoc` and `toLoc` when either endpoint is a Cellar Location:
 * Cellars only have LOS to adjacent hexes or Locations in the same building.
 */
export function cellarLosAllowed(env: QueryEnv, fromLoc: LocId, toLoc: LocId): boolean {
  if (!isCellarLoc(fromLoc) && !isCellarLoc(toLoc)) return true;
  const fromHex = hexOfLoc(fromLoc);
  const toHex = hexOfLoc(toLoc);
  if (fromHex === toHex) return true;
  const map = statics(env).map;
  if (map.distance(fromHex, toHex) <= 1) return true;
  const bFrom = map.hex(fromHex)?.buildingId;
  const bTo = map.hex(toHex)?.buildingId;
  return !!bFrom && bFrom === bTo;
}

// ---------------------------------------------------------------------------
// B24.11 / B2.1 — HE & OBA Rubble and Shellhole Creation
// ---------------------------------------------------------------------------

/**
 * Approximate KIA# for an HE attack by caliber and Original IFT DR (ASLRB B24.11):
 * - `< 70mm`: 0 (HE < 70mm cannot rubble a building).
 * - `70–99mm` (12–16 FP): DR 2 → 2KIA, DR 3 → 1KIA.
 * - `100–149mm` (20–24 FP): DR 2 → 3KIA, DR 3 → 2KIA, DR 4 → 1KIA.
 * - `>= 150mm` (30–36 FP): DR 2 → 4KIA, DR 3 → 3KIA, DR 4 → 2KIA, DR 5 → 1KIA.
 */
function heKiaNumber(caliber: number, originalDr: number): number {
  if (caliber < 70 || originalDr < 2) return 0;
  if (caliber >= 150) {
    if (originalDr === 2) return 4;
    if (originalDr === 3) return 3;
    if (originalDr === 4) return 2;
    if (originalDr === 5) return 1;
    return 0;
  }
  if (caliber >= 100) {
    if (originalDr === 2) return 3;
    if (originalDr === 3) return 2;
    if (originalDr === 4) return 1;
    return 0;
  }
  if (originalDr === 2) return 2;
  if (originalDr === 3) return 1;
  return 0;
}

/**
 * Whether an HE/OBA attack of `caliber` mm with `originalDr` against a stone (`isStone = true`)
 * or wooden (`isStone = false`) building triggers a viable B24.11 Rubble Creation Check.
 *
 * Because stone buildings add a +1 drm to the subsequent rubble dr (min dr = 1, so min modified
 * dr = 2), a stone building requires at least a 2KIA result, whereas a wooden building can rubble
 * on any 1KIA or better.
 */
export function heRubbleCreationCheck(caliber: number, originalDr: number, isStone: boolean): boolean {
  const kia = heKiaNumber(caliber, originalDr);
  if (kia <= 0) return false;
  const minModifiedDr = isStone ? 2 : 1;
  return minModifiedDr <= kia;
}

/**
 * Whether an HE/OBA attack of `caliber` mm with `originalDr` creates Shellholes (ASLRB B2.1, B24.11):
 * - `>= 150mm`: creates shellholes on any Original KIA result (`originalDr <= 5`);
 * - `100–149mm`: creates shellholes on an Original DR of `2`;
 * - `< 100mm`: never creates shellholes.
 */
export function heShellholeCreationCheck(caliber: number, originalDr: number): boolean {
  if (originalDr < 2) return false;
  if (caliber >= 150) return originalDr <= 5;
  if (caliber >= 100) return originalDr === 2;
  return false;
}

// ---------------------------------------------------------------------------
// B27.56 — Anti-Tank Ditch
// ---------------------------------------------------------------------------

/** Whether `hex` contains an Anti-Tank Ditch (ASLRB B27.56). */
export function isAtDitch(env: QueryEnv, hex: HexId): boolean {
  const hId = hexOfLoc(hex);
  const h = statics(env).map.hex(hId);
  if (h?.terrain === 'at-ditch') return true;
  if (hasFeature(env, hId, 'at-ditch')) return true;
  return urbanSpecialtyState(env).atDitches.includes(hId);
}

/** Whether an Anti-Tank Ditch in `hex` has been bridged/crossed for vehicular entry. */
export function isAtDitchBridged(env: QueryEnv, hex: HexId): boolean {
  const hId = hexOfLoc(hex);
  if (hasFeature(env, hId, 'at-ditch:bridged') || hasFeature(env, hId, 'bridge')) return true;
  return urbanSpecialtyState(env).bridgedAtDitches.includes(hId);
}

/**
 * Whether `vehicleId` is prohibited from entering `hex` due to an unbridged Anti-Tank Ditch
 * (ASLRB B27.56). Returns `null` if legal (not an AT Ditch, bridged, or non-vehicle), otherwise
 * returns the illegality reason string.
 */
export function atDitchEntryIllegal(env: QueryEnv, hex: HexId, vehicleId: PieceId): string | null {
  if (!isAtDitch(env, hex) || isAtDitchBridged(env, hex)) return null;
  const p = env.state.pieces[vehicleId];
  const d = p ? moverDef(env, p) : null;
  if (!d) return null;
  return 'No vehicle may enter an unbridged Anti-Tank Ditch (ASLRB B27.56)';
}

// ---------------------------------------------------------------------------
// B31, B34–B37 — Specialty Terrain Info & PFZ DRM
// ---------------------------------------------------------------------------

/** Return the owning defender side of a Prepared Fire Zone in `hex`, or `null` (ASLRB B36). */
export function pfzOwner(env: QueryEnv, hex: HexId): SideId | null {
  const hId = hexOfLoc(hex);
  const extOwner = urbanSpecialtyState(env).pfzOwners[hId];
  if (extOwner) return extOwner;
  const h = statics(env).map.hex(hId);
  if (!h) return null;
  for (const f of h.features) {
    if (f.startsWith('pfz:owner:')) return f.slice('pfz:owner:'.length);
    if (f.startsWith('pfz:') && f !== 'pfz:og' && f !== 'pfz:vineyard') return f.slice('pfz:'.length);
  }
  return null;
}

/** Prepared Fire Zone DRM: `-1` when `firingSide` is the owning defender of the PFZ in `hex`, else `0` (ASLRB B36). */
export function pfzDrm(env: QueryEnv, hex: HexId, firingSide: SideId): number {
  const owner = pfzOwner(env, hex);
  return owner !== null && owner === firingSide ? -1 : 0;
}

/**
 * Return specialty terrain properties for `hex` (ASLRB B31 Village, B34 Tower, B35 Light Woods,
 * B36 Prepared Fire Zone, B37 Debris), or `null` if the hex is none of those specialty terrains.
 */
export function specialtyTerrainInfo(env: QueryEnv, hex: HexId): SpecialtyTerrainInfo | null {
  const hId = hexOfLoc(hex);
  const h = statics(env).map.hex(hId);
  if (!h) return null;

  // B37 Debris
  if (h.terrain === 'debris' || hasFeature(env, hId, 'debris') || urbanSpecialtyState(env).debrisHexes.includes(hId)) {
    return {
      kind: 'debris',
      tem: 1,
      hindrance: 1,
      mfCost: 2,
      mpCost: 4,
      bogCheck: true,
      bogDrm: 1,
    };
  }

  // B34 Tower (checked before Village so tower/steeple hexes report Tower metadata)
  if (h.terrain === 'tower' || hasFeature(env, hId, 'tower')) {
    const height = hasFeature(env, hId, 'tower:2') || (h.building?.upper ?? 0) >= 2 ? 2.5 : 1.5;
    return {
      kind: 'tower',
      tem: 0,
      hindrance: 0,
      mfCost: 2,
      mpCost: Infinity,
      bogCheck: true,
      height,
    };
  }

  // B35 Light Woods
  if (h.terrain === 'light-woods' || hasFeature(env, hId, 'light-woods')) {
    return {
      kind: 'light-woods',
      tem: 0,
      hindrance: 1,
      mfCost: 1.5,
      mpCost: 4,
      bogCheck: true,
      bogDrm: 1,
    };
  }

  // B36 Prepared Fire Zone (PFZ)
  const isPfz =
    h.terrain === 'pfz' ||
    hasFeature(env, hId, 'pfz') ||
    hasFeature(env, hId, 'pfz:og') ||
    hasFeature(env, hId, 'pfz:vineyard') ||
    pfzOwner(env, hId) !== null;
  if (isPfz) {
    const vineyard = hasFeature(env, hId, 'pfz:vineyard');
    return {
      kind: 'pfz',
      tem: 0,
      hindrance: vineyard ? 1 : 0,
      mfCost: vineyard ? 1.5 : 1,
      mpCost: 1,
      bogCheck: false,
      pfzDrm: -1,
    };
  }

  // B31 Village (Narrow Street, Steeple, Single-Hex Two-Story House)
  const isVillage =
    h.terrain === 'village' ||
    hasFeature(env, hId, 'village') ||
    hasFeature(env, hId, 'narrow-street') ||
    hasFeature(env, hId, 'steeple');
  if (isVillage) {
    const isStone = h.terrain === 'building-stone';
    const isSteeple = hasFeature(env, hId, 'steeple');
    return {
      kind: 'village',
      tem: isStone ? 3 : 2,
      hindrance: 0,
      mfCost: 2,
      mpCost: 1,
      bogCheck: false,
      height: isSteeple ? 2.5 : 1.5,
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// RuleModule: aslUrbanSpecialtyModule
// ---------------------------------------------------------------------------

export const aslUrbanSpecialtyModule: RuleModule = {
  id: 'asl.urbanSpecialty',
  ref: 'ASLRB B23.74, B24.11, B27.56, B31, B34–B37',
  summary:
    'Full ASL Urban & Specialty Terrain: Rowhouse black-bar bypass/breach, Cellars, HE/OBA Rubble & Shellhole creation, Anti-Tank Ditches, Village, Towers, Light Woods, Prepared Fire Zones, and Debris.',
  requires: ['sk1.terrain', 'sk1.fire', 'sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    // Event: shellhole created by HE/OBA/bomb (ASLRB B2.1, B24.11)
    r.event<ShellholeCreatedEvent>({
      type: 'asl.terrain.shellholeCreated',
      apply(d, p) {
        const cur = (d.ext[URBAN_SPECIALTY_EXT] as Partial<UrbanSpecialtyState> | undefined) ?? {};
        const prev = cur.shellholes ?? [];
        const shellholes = prev.includes(p.hex) ? prev : [...prev, p.hex];
        d.ext[URBAN_SPECIALTY_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          shellholes,
        };
      },
    });

    // Query: 'terrain.specialtyInfo'
    r.contribute({
      id: 'asl.urbanSpecialty.specialtyInfo',
      query: 'terrain.specialtyInfo',
      ref: 'ASLRB B31, B34–B37',
      apply: (_v, { hex }, env) => specialtyTerrainInfo(env, hex),
    });

    // Query: 'terrain.atDitch'
    r.contribute({
      id: 'asl.urbanSpecialty.atDitch',
      query: 'terrain.atDitch',
      ref: 'ASLRB B27.56',
      apply: (_v, { hex }, env) => isAtDitch(env, hex),
    });

    // Query: 'terrain.pfzDrm'
    r.contribute({
      id: 'asl.urbanSpecialty.pfzDrm',
      query: 'terrain.pfzDrm',
      ref: 'ASLRB B36',
      apply: (_v, { hex, firingSide }, env) => pfzDrm(env, hex, firingSide),
    });

    // B27.56: Block vehicles from entering an unbridged Anti-Tank Ditch
    r.contribute({
      id: 'asl.urbanSpecialty.atDitch.vehicleIllegal',
      query: 'vehicle.stepIllegal',
      layer: 10,
      ref: 'ASLRB B27.56',
      apply(v, { ms, to }, env) {
        if (v) return v;
        const vid = ms.units[0];
        return vid ? atDitchEntryIllegal(env, to, vid) : null;
      },
    });

    // B27.56: +2 TEM for Infantry inside an Anti-Tank Ditch (when greater than base TEM)
    r.contribute({
      id: 'asl.urbanSpecialty.atDitch.tem',
      query: 'hex.tem',
      layer: 5,
      ref: 'ASLRB B27.56',
      when: ({ hex }, env) => isAtDitch(env, hex),
      apply: (v) => Math.max(v, AT_DITCH_INFANTRY_TEM),
    });

    // B23.41 / O6: Cellar TEM (+3 stone / +2 wooden)
    r.contribute({
      id: 'asl.urbanSpecialty.cellar.tem',
      query: 'hex.tem',
      layer: 10,
      ref: 'ASLRB B23.41',
      when: ({ hex }) => isCellarLoc(hex),
      apply: (_v, { hex }, env) => cellarTem(env, hex),
    });

    // B36: Prepared Fire Zone -1 DRM for owning defender
    r.contribute({
      id: 'asl.urbanSpecialty.pfz.fireDrm',
      query: 'fire.drm',
      ref: 'ASLRB B36',
      label: '-1 Prepared Fire Zone (B36)',
      when: ({ attack }, env) => pfzDrm(env, hexOfLoc(attack.target), attack.side) < 0,
      apply: (v, { attack }, env) => v + pfzDrm(env, hexOfLoc(attack.target), attack.side),
    });

    // B2.1 / B24.11: Dynamic shellholes switch hex terrain to 'shellholes' if defined in terrain table
    r.contribute({
      id: 'asl.urbanSpecialty.shellhole.terrain',
      query: 'hex.terrain',
      layer: 5,
      ref: 'ASLRB B2.1, B24.11',
      when: ({ hex }, env) =>
        Boolean(statics(env).terrain['shellholes']) && urbanSpecialtyState(env).shellholes.includes(hexOfLoc(hex)),
      apply: () => 'shellholes',
    });
  },
};
