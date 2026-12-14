import type { HexId, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { hexOfLoc } from '../common/location';
import { statics } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { hasFeature, isRoadHex } from '../sk1/terrain';
import { moverDef } from '../sk3/status';

/*
 * Full ASL Chapter F Desert Terrain (ASLRB F1–F10, F12–F13).
 *
 * - F1 Desert Open Ground: Base desert hex (0 TEM, 1 MF, 1 MP).
 * - F2 Scrub: Concealment Terrain for Infantry/Dummy/entrenchments/Emplaced Guns (F2.3);
 *   0 TEM, 0 Hindrance, 1 MF, 2 MP (tracked).
 * - F3 Hammada: Rocky desert terrain (+1 TEM descriptor, -1 HE/OBA/DC TEM vs unarmored per F3.4),
 *   2 MF, 2 MP (tracked), Hammada Immobilization / flat-tire check for non-fully-tracked vehicles (F3.31).
 * - F4 Deir: Depression (-1 level), +1 TEM across Lip Hexsides (F4.5), 1 MF, 1 MP.
 * - F5 Wadi: Gully-like desert Depression (-1 level), +1 TEM, 2 MF, 4 MP / bog check, Crest eligible (F5.4).
 * - F6 Hillock: Plateau half-level (+0.5) or Summit (+1.0, F6.6) elevation, Crest/Hull Down eligible,
 *   plateau LOS & blind hex geometry (F6.2, F6.4).
 * - F7 Sand: 1.5 MF (1 MF in Wet/Mud EC), double base MP (2 MP), Sand Bog DR for vehicles with
 *   ground-pressure, tracked/wheeled, and truck DRMs (F7.3, F7.31).
 * - F8 Sangar: Stone-wall entrenchment (+2 TEM, +3 vs OBA/Bombardment), 1 squad-equivalent capacity
 *   (no entrenched beneath), Concealment Terrain (F8.3–F8.4).
 * - F9 Track: Lowers MF/MP entry cost by 1 (min 1) without granting road movement rate;
 *   eliminates Sand Bog and Hammada Immobilization DR (F9.1–F9.2).
 * - F10 Hillside Walls & Hedges (B9.6): Higher-elevation target behind a Hillside Wall (+2 TEM)
 *   or Hedge (+1 TEM) claims TEM; lower-elevation targets never receive Hillside Wall/Hedge TEM.
 * - F12–F13 Desert Overlays & Alternate Terrain: Cactus Patch (B14.7 / F13.4: +1 TEM, +1 Hindrance,
 *   3 MF/MP, Bog) and Palm/Olive Grove (B14.8 / F13.5: +1 TEM, +1 Hindrance, 2 MF/MP, Concealment).
 */

export const DESERT_TERRAIN_EXT = 'asl.desertTerrain';

/** Sangar capacity limit in squad-equivalents (ASLRB F8.3: 1S foxhole equivalent). */
export const SANGAR_MAX_SQUAD_EQUIV = 1;

/** Stone wall TEM for a Sangar entrenchment (ASLRB F8). */
export const SANGAR_TEM = 2;

/** OBA / Bombardment TEM for a Sangar entrenchment (ASLRB F8.4). */
export const SANGAR_OBA_TEM = 3;

export type DesertTerrainKind =
  | 'desertOpen'
  | 'scrub'
  | 'hammada'
  | 'deir'
  | 'wadi'
  | 'hillock'
  | 'sand'
  | 'sangar'
  | 'track'
  | 'cactus'
  | 'palmGrove';

export interface DesertTerrainInfo {
  kind: DesertTerrainKind;
  tem: number;
  hindrance: number;
  mfCost: number;
  mpCost: number;
  bogCheck: boolean;
  elevationOffset: number;
  concealmentTerrain: boolean;
  /** True when a Hillock hex is a +1 level Hillock Summit (ASLRB F6.6). */
  summit?: boolean;
  /** True when units/vehicles may claim Crest status (ASLRB F5.4, F6). */
  crestEligible?: boolean;
  /** True when vehicles may claim Hull Down status on the plateau (ASLRB F6.5). */
  hullDownEligible?: boolean;
  /** MF/MP cost reduction granted by a Track (min 1; ASLRB F9.1). */
  trackReduction?: number;
  /** Cumulative HE/OBA/DC TEM vs unarmored targets in Hammada (ASLRB F3.4). */
  heTem?: number;
  /** OBA / Bombardment TEM for a Sangar (ASLRB F8.4). */
  obaTem?: number;
}

export interface DesertTerrainState {
  /** Hexes containing a Sangar counter (ASLRB F8). */
  sangars: HexId[];
  /** Hexes containing an SSR Track (ASLRB F9). */
  tracks: HexId[];
  /** Hexes designated as +1 level Hillock Summits (ASLRB F6.6). */
  hillockSummits: HexId[];
  /** Desert overlays or SSR alternate terrain overrides keyed by hex (ASLRB F12–F13). */
  overlays: Record<HexId, DesertTerrainKind>;
  /** True when Environmental Conditions are Wet or Mud (reduces Sand MF/MP and gives -1 Sand Bog DRM; F7.3, F7.31). */
  wetOrMud?: boolean;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL Chapter F desert terrain descriptor for `hex` (ASLRB F1–F10, F12–F13). */
    'desert.terrainInfo': { ctx: { hex: HexId }; value: DesertTerrainInfo | null };
  }
}

const EMPTY_STATE: DesertTerrainState = {
  sangars: [],
  tracks: [],
  hillockSummits: [],
  overlays: {},
};

/** Read the current Chapter F Desert Terrain extension state. */
export function desertTerrainState(env: QueryEnv): DesertTerrainState {
  const raw = env.state.ext[DESERT_TERRAIN_EXT] as Partial<DesertTerrainState> | undefined;
  if (!raw) return EMPTY_STATE;
  return {
    sangars: raw.sangars ?? [],
    tracks: raw.tracks ?? [],
    hillockSummits: raw.hillockSummits ?? [],
    overlays: raw.overlays ?? {},
    ...(raw.wetOrMud !== undefined ? { wetOrMud: raw.wetOrMud } : {}),
  };
}

/** True if `hex` carries an SSR Track (ASLRB F9). */
export function hasTrack(env: QueryEnv, hex: HexId): boolean {
  const hId = hexOfLoc(hex);
  const st = desertTerrainState(env);
  if (st.tracks.includes(hId) || st.overlays[hId] === 'track') return true;
  const h = statics(env).map.hex(hId);
  return h?.terrain === 'track' || hasFeature(env, hId, 'track');
}

/** True if `hex` contains a Sangar (ASLRB F8). */
export function hasSangar(env: QueryEnv, hex: HexId): boolean {
  const hId = hexOfLoc(hex);
  const st = desertTerrainState(env);
  if (st.sangars.includes(hId) || st.overlays[hId] === 'sangar') return true;
  const h = statics(env).map.hex(hId);
  return h?.terrain === 'sangar' || hasFeature(env, hId, 'sangar');
}

/** True if `hex` is a Hillock Summit (+1 level; ASLRB F6.6). */
function isHillockSummit(env: QueryEnv, hId: HexId): boolean {
  const st = desertTerrainState(env);
  if (st.hillockSummits.includes(hId)) return true;
  const h = statics(env).map.hex(hId);
  if (!h) return false;
  return (
    h.terrain === 'hillock-summit' ||
    h.features.includes('hillock:summit') ||
    h.features.includes('hillock-summit') ||
    h.features.includes('summit')
  );
}

/** Build the `DesertTerrainInfo` descriptor for a known `DesertTerrainKind` in `hId`. */
function buildInfo(env: QueryEnv, hId: HexId, kind: DesertTerrainKind): DesertTerrainInfo {
  const st = desertTerrainState(env);
  const onTrack = hasTrack(env, hId);
  const wetOrMud = Boolean(st.wetOrMud);

  switch (kind) {
    case 'sangar':
      return {
        kind: 'sangar',
        tem: SANGAR_TEM,
        obaTem: SANGAR_OBA_TEM,
        hindrance: 0,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        elevationOffset: 0,
        concealmentTerrain: true,
      };
    case 'hammada':
      return {
        kind: 'hammada',
        tem: 1,
        heTem: -1,
        hindrance: 0,
        mfCost: onTrack ? 1 : 2,
        mpCost: onTrack ? 1 : 2,
        bogCheck: !onTrack && !isRoadHex(env, hId),
        elevationOffset: 0,
        concealmentTerrain: false,
      };
    case 'deir':
      return {
        kind: 'deir',
        tem: 1,
        hindrance: 0,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        elevationOffset: -1,
        concealmentTerrain: false,
      };
    case 'wadi':
      return {
        kind: 'wadi',
        tem: 1,
        hindrance: 0,
        mfCost: onTrack ? 1 : 2,
        mpCost: onTrack ? 3 : 4,
        bogCheck: !onTrack && !isRoadHex(env, hId),
        elevationOffset: -1,
        concealmentTerrain: false,
        crestEligible: true,
      };
    case 'hillock': {
      const summit = isHillockSummit(env, hId);
      return {
        kind: 'hillock',
        tem: 0,
        hindrance: 0,
        mfCost: 1,
        mpCost: onTrack ? 1 : 2,
        bogCheck: false,
        elevationOffset: summit ? 1 : 0.5,
        concealmentTerrain: false,
        summit,
        crestEligible: true,
        hullDownEligible: true,
      };
    }
    case 'sand': {
      const baseMf = wetOrMud ? 1 : 1.5;
      const baseMp = wetOrMud ? 1 : 2;
      return {
        kind: 'sand',
        tem: 0,
        hindrance: 0,
        mfCost: onTrack ? 1 : baseMf,
        mpCost: onTrack ? 1 : baseMp,
        bogCheck: !onTrack && !isRoadHex(env, hId),
        elevationOffset: 0,
        concealmentTerrain: false,
      };
    }
    case 'scrub':
      return {
        kind: 'scrub',
        tem: 0,
        hindrance: 0,
        mfCost: 1,
        mpCost: onTrack ? 1 : 2,
        bogCheck: false,
        elevationOffset: 0,
        concealmentTerrain: true,
      };
    case 'track':
      return {
        kind: 'track',
        tem: 0,
        hindrance: 0,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        elevationOffset: 0,
        concealmentTerrain: false,
        trackReduction: 1,
      };
    case 'cactus':
      return {
        kind: 'cactus',
        tem: 1,
        hindrance: 1,
        mfCost: 3,
        mpCost: 3,
        bogCheck: true,
        elevationOffset: 0,
        concealmentTerrain: true,
      };
    case 'palmGrove':
      return {
        kind: 'palmGrove',
        tem: 1,
        hindrance: 1,
        mfCost: 2,
        mpCost: 2,
        bogCheck: false,
        elevationOffset: 0,
        concealmentTerrain: true,
      };
    case 'desertOpen':
      return {
        kind: 'desertOpen',
        tem: 0,
        hindrance: 0,
        mfCost: 1,
        mpCost: 1,
        bogCheck: false,
        elevationOffset: 0,
        concealmentTerrain: false,
      };
  }
}

/**
 * Resolve the Chapter F desert terrain descriptor for `hex` (ASLRB F1–F10, F12–F13),
 * or `null` when `hex` is not a desert terrain hex.
 */
export function desertTerrainInfo(env: QueryEnv, hex: HexId): DesertTerrainInfo | null {
  const hId = hexOfLoc(hex);
  const st = desertTerrainState(env);

  // 1. Dynamic / SSR overlay override (F12–F13)
  const overlayKind = st.overlays[hId];
  if (overlayKind) return buildInfo(env, hId, overlayKind);

  // 2. Sangar counter / feature (F8)
  if (hasSangar(env, hId)) return buildInfo(env, hId, 'sangar');

  const h = statics(env).map.hex(hId);
  if (!h) {
    if (st.tracks.includes(hId)) return buildInfo(env, hId, 'track');
    return null;
  }

  const t = h.terrain;

  // 3. Primary desert terrain types (F2–F7, F12–F13)
  if (t === 'hammada' || hasFeature(env, hId, 'hammada')) return buildInfo(env, hId, 'hammada');
  if (t === 'deir' || hasFeature(env, hId, 'deir')) return buildInfo(env, hId, 'deir');
  if (t === 'wadi' || hasFeature(env, hId, 'wadi')) return buildInfo(env, hId, 'wadi');
  if (
    t === 'hillock' ||
    t === 'hillock-summit' ||
    hasFeature(env, hId, 'hillock') ||
    hasFeature(env, hId, 'hillock-summit') ||
    st.hillockSummits.includes(hId)
  ) {
    return buildInfo(env, hId, 'hillock');
  }
  if (t === 'sand' || hasFeature(env, hId, 'sand')) return buildInfo(env, hId, 'sand');
  if (t === 'scrub' || hasFeature(env, hId, 'scrub')) return buildInfo(env, hId, 'scrub');
  if (
    t === 'cactus' ||
    t === 'cactus-patch' ||
    hasFeature(env, hId, 'cactus') ||
    hasFeature(env, hId, 'cactus-patch')
  ) {
    return buildInfo(env, hId, 'cactus');
  }
  if (
    t === 'palmGrove' ||
    t === 'palm-grove' ||
    t === 'olive-grove' ||
    hasFeature(env, hId, 'palmGrove') ||
    hasFeature(env, hId, 'palm-grove') ||
    hasFeature(env, hId, 'olive-grove')
  ) {
    return buildInfo(env, hId, 'palmGrove');
  }

  // 4. Track (F9)
  if (hasTrack(env, hId)) return buildInfo(env, hId, 'track');

  // 5. Desert Open Ground (F1)
  if (t === 'desertOpen' || t === 'desert-open' || hasFeature(env, hId, 'desertOpen') || hasFeature(env, hId, 'desert-open')) {
    return buildInfo(env, hId, 'desertOpen');
  }

  return null;
}

// ---------------------------------------------------------------------------
// F6.2 / F6.4 — Hillock Plateau LOS & Blind Hexes
// ---------------------------------------------------------------------------

/** Effective ground elevation of `hex`, accounting for Hillock (+0.5/+1) and Deir/Wadi (-1). */
function effectiveElevation(env: QueryEnv, hex: HexId): number {
  const hId = hexOfLoc(hex);
  const base = statics(env).map.hex(hId)?.elevation ?? 0;
  const info = desertTerrainInfo(env, hId);
  return base + (info?.elevationOffset ?? 0);
}

/**
 * Determine whether an intervening Hillock hex (`hillockHex`) blocks LOS between `fromHex` and `toHex`
 * (ASLRB F6.2, F6.4, F6.6).
 *
 * - A unit ON a hillock (`fromHex === hillockHex` or `toHex === hillockHex`) is never blocked by its own hillock.
 * - Both endpoints at >= the hillock's topmost height see over it (F6.41–F6.42).
 * - Per F6.43, a unit must be strictly higher than the hillock's topmost height to see past it to an elevation
 *   >= 1 full level below the hillock's topmost height (e.g. a Level 1 Hillock Summit blocking LOS to Level 0,
 *   or a Level 0.5 Hillock blocking LOS to a Level -1 Deir/Wadi).
 * - Per F6.44, two lower-level units on opposite sides of a non-Summit hillock have LOS past it only if at least
 *   one is adjacent to the hillock (and neither is >= 1 full level below its topmost height); otherwise blocked.
 * - For a full-level Hillock Summit (+1) viewed from strictly higher ground, standard ASL Blind Hex geometry
 *   blocks targets immediately behind the Summit within the blind hex range.
 */
export function hillockLosBlocks(
  env: QueryEnv,
  fromHex: HexId,
  toHex: HexId,
  hillockHex: HexId,
): boolean {
  const from = hexOfLoc(fromHex);
  const to = hexOfLoc(toHex);
  const hillock = hexOfLoc(hillockHex);

  if (from === to || from === hillock || to === hillock) return false;

  const map = statics(env).map;
  const hillockInfo = desertTerrainInfo(env, hillock);
  const hillockBase = map.hex(hillock)?.elevation ?? 0;
  const hillockOffset = hillockInfo?.kind === 'hillock' ? hillockInfo.elevationOffset : 0.5;
  const hillockHeight = hillockBase + hillockOffset;

  const fromHeight = effectiveElevation(env, from);
  const toHeight = effectiveElevation(env, to);

  // Both at or above the hillock's topmost height -> LOS is clear over it (F6.41–F6.42)
  if (fromHeight >= hillockHeight && toHeight >= hillockHeight) return false;

  const higher = Math.max(fromHeight, toHeight);
  const lower = Math.min(fromHeight, toHeight);

  // F6.43: Must be strictly higher than the hillock's topmost height to see past it to an elevation
  // >= 1 full level below that hillock's topmost height.
  if (hillockHeight - lower >= 1 && higher <= hillockHeight) return true;

  // Both endpoints strictly below the hillock's topmost height (F6.44)
  if (fromHeight < hillockHeight && toHeight < hillockHeight) {
    const distFrom = map.distance(from, hillock);
    const distTo = map.distance(to, hillock);
    // Neither endpoint is adjacent to the hillock -> blocked
    if (distFrom > 1 && distTo > 1) return true;
    // Adjacent unit at half-level below non-summit hillock can see past it (F6.44)
    return false;
  }

  // One endpoint strictly higher than the hillock, one strictly lower:
  // Non-summit half-level hillock (+0.5): F6.42 grants LOS over it with no blind hexes.
  if (hillockOffset < 1) return false;

  // Full-level Hillock Summit (+1): compute plateau blind hexes behind the summit (A6.4 / F6.6).
  const higherHex = fromHeight > toHeight ? from : to;
  const lowerHex = fromHeight > toHeight ? to : from;
  const dToHigher = map.distance(hillock, higherHex);
  const dToLower = map.distance(hillock, lowerHex);
  const levelsAbove = Math.floor(higher - hillockHeight);
  const blindHexes = Math.max(0, 1 + Math.floor(dToHigher / 5) - Math.max(0, levelsAbove - 1));
  return dToLower <= blindHexes;
}

// ---------------------------------------------------------------------------
// F7.31 — Sand Bog Check DRM
// ---------------------------------------------------------------------------

/** True if `hex` is a Sand hex (ASLRB F7). */
export function isSandHex(env: QueryEnv, hex: HexId): boolean {
  return desertTerrainInfo(env, hex)?.kind === 'sand';
}

/** True if `hex` is adjacent (Accessible) to at least one Sand hex. */
function isAccessibleToSand(env: QueryEnv, hex: HexId): boolean {
  const hId = hexOfLoc(hex);
  const map = statics(env).map;
  return map.neighbors(hId).some((nb) => isSandHex(env, nb));
}

/**
 * Compute the cumulative Sand Bog Check DRM for `vehicleId` in `hex` (ASLRB F7.31).
 *
 * Cumulative DRMs:
 * - `+2` High Ground Pressure, `+1` Normal Ground Pressure, `0` Low Ground Pressure
 * - `+1` Not fully-tracked (wheeled / armored car / halftrack / truck)
 * - `+1` Unarmored non-British truck (weighing >= 4 tons per F7.31)
 * - `-1` Open Ground hex Accessible to a Sand hex (when not itself a Sand hex)
 * - `-1` Wet or Mud EC (F7.31)
 *
 * Returns `0` if `vehicleId` is not a vehicle or if `hex` is on a Track or road (no Sand Bog DR required, F9.2).
 */
export function sandBogCheckDrm(env: QueryEnv, vehicleId: PieceId, hex: HexId): number {
  const hId = hexOfLoc(hex);
  if (hasTrack(env, hId) || isRoadHex(env, hId)) return 0;

  const p = env.state.pieces[vehicleId];
  const d: VehicleDef | null = p ? moverDef(env, p) : null;
  if (!d) return 0;

  const inSand = isSandHex(env, hId);
  const adjSand = !inSand && isAccessibleToSand(env, hId);
  if (!inSand && !adjSand) return 0;

  let drm = 0;

  // Ground pressure DRM (F7.31)
  if (d.groundPressure === 'high') drm += 2;
  else if (d.groundPressure === 'normal') drm += 1;

  // Not fully-tracked (wheeled, armored car, halftrack, truck)
  if (!d.tracked) drm += 1;

  // Non-British-built unarmored truck >= 4 tons (F7.31)
  if (d.unarmored && d.nationality !== 'br') drm += 1;

  // Open Ground Accessible to Sand (-1)
  if (adjSand) drm -= 1;

  // Wet or Mud EC (-1)
  if (desertTerrainState(env).wetOrMud) drm -= 1;

  return drm;
}

// ---------------------------------------------------------------------------
// F8.3 — Sangar Capacity
// ---------------------------------------------------------------------------

/**
 * Check whether placing/occupying `unitCount` squad-equivalents in a Sangar at `hex` exceeds its
 * 1 squad-equivalent capacity (ASLRB F8.3).
 *
 * Returns `null` when legal (or when `hex` does not contain a Sangar); otherwise returns a reason string.
 */
export function sangarCapacityIllegal(env: QueryEnv, hex: HexId, unitCount: number): string | null {
  if (!hasSangar(env, hex)) return null;
  if (unitCount > SANGAR_MAX_SQUAD_EQUIV) {
    return `Sangar capacity exceeded (${unitCount} > ${SANGAR_MAX_SQUAD_EQUIV} squad-equivalent; ASLRB F8.3)`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// F10 / B9.6 — Hillside Walls & Hedges TEM
// ---------------------------------------------------------------------------

/**
 * Compute the Hillside Wall / Hedge TEM for Direct Fire across a Hillside wall/hedge hexside
 * (ASLRB F10, B9.6).
 *
 * - A Hillside wall/hedge sits on the higher hex's base elevation.
 * - A target at a lower elevation than the firer (`targetHeight < firerHeight`) never receives
 *   Hillside Wall/Hedge TEM (`0`).
 * - A target at the same or higher elevation (`targetHeight >= firerHeight`) receives `+2` for a
 *   stone wall (`hasWall = true`) or `+1` for a hedge (`isHedge = true`), or `0` if neither is present.
 */
export function hillsideWallTem(
  _env: QueryEnv,
  firerHeight: number,
  targetHeight: number,
  hasWall: boolean,
  isHedge = false,
): number {
  if (!hasWall && !isHedge) return 0;
  if (targetHeight < firerHeight) return 0;
  return hasWall ? 2 : 1;
}

// ---------------------------------------------------------------------------
// Vehicle Step Legality Helper (F5.3 Wadi Cliffs / Impassable Desert Obstacles)
// ---------------------------------------------------------------------------

/**
 * Check whether a vehicle step into `toHex` is illegal due to a Desert terrain restriction
 * (e.g. Wadi Cliff per ASLRB F5.3 / B11.2, or impassable cactus/cliff feature).
 */
export function desertVehicleStepIllegal(env: QueryEnv, toHex: HexId): string | null {
  const hId = hexOfLoc(toHex);
  if (hasFeature(env, hId, 'wadi-cliff') || hasFeature(env, hId, 'wadi:cliff')) {
    return 'Vehicles may not cross a Wadi Cliff hexside (ASLRB F5.3, B11.2)';
  }
  if (hasFeature(env, hId, 'desert-impassable')) {
    return 'Impassable desert terrain blocks vehicular entry (ASLRB F5 / F13)';
  }
  return null;
}

// ---------------------------------------------------------------------------
// RuleModule: aslDesertTerrainModule
// ---------------------------------------------------------------------------

export const aslDesertTerrainModule: RuleModule = {
  id: 'asl.desertTerrain',
  ref: 'ASLRB F1–F10, F12–F13',
  summary:
    'Full ASL Chapter F Desert Terrain: Desert Open Ground, Scrub, Hammada, Deirs, Wadis, Hillocks, Sand, Sangars, Tracks, Hillside Walls & Hedges, and Desert Overlays / Alternate Terrain.',
  requires: ['sk1.terrain', 'sk1.fire', 'sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    // Query: 'desert.terrainInfo'
    r.contribute({
      id: 'asl.desertTerrain.info',
      query: 'desert.terrainInfo',
      ref: 'ASLRB F1–F10, F12–F13',
      apply: (_v, { hex }, env) => desertTerrainInfo(env, hex),
    });

    // F3 / F4 / F5 / F8 / F13: Hex TEM contribution for Sangar (+2), Hammada (+1), Deir (+1), Wadi (+1), Cactus (+1), Palm Grove (+1)
    r.contribute({
      id: 'asl.desertTerrain.hexTem',
      query: 'hex.tem',
      layer: 5,
      ref: 'ASLRB F3, F4, F5, F8, F13',
      when: ({ hex }, env) => {
        const info = desertTerrainInfo(env, hexOfLoc(hex));
        return info !== null && info.tem > 0;
      },
      apply: (v, { hex }, env) => {
        const info = desertTerrainInfo(env, hexOfLoc(hex));
        return info ? Math.max(v, info.tem) : v;
      },
    });

    // F5.3: Block vehicular entry across Wadi Cliffs / impassable desert obstacles
    r.contribute({
      id: 'asl.desertTerrain.vehicleStepIllegal',
      query: 'vehicle.stepIllegal',
      layer: 10,
      ref: 'ASLRB F5.3, F13',
      apply(v, { to }, env) {
        if (v) return v;
        return desertVehicleStepIllegal(env, to);
      },
    });

    // F7.31: Additional Sand Bog Check DRMs (non-British unarmored truck +1, Wet/Mud EC -1)
    // Note: sk3.vehicleMove already contributes ground pressure (+1/+2) and not-fully-tracked (+1) to 'vehicle.bogDrm'.
    r.contribute({
      id: 'asl.desertTerrain.sandBog.truck',
      query: 'vehicle.bogDrm',
      ref: 'ASLRB F7.31',
      label: '+1 non-British truck in Sand (F7.31)',
      when: ({ vehicle: vid, hex }, env) => {
        if (!isSandHex(env, hex) || hasTrack(env, hex) || isRoadHex(env, hex)) return false;
        const p = env.state.pieces[vid];
        const d = p ? moverDef(env, p) : null;
        return Boolean(d?.unarmored && d.nationality !== 'br');
      },
      apply: (v) => v + 1,
    });

    r.contribute({
      id: 'asl.desertTerrain.sandBog.wetMud',
      query: 'vehicle.bogDrm',
      ref: 'ASLRB F7.31',
      label: '-1 Wet/Mud EC in Sand (F7.31)',
      when: ({ hex }, env) =>
        isSandHex(env, hex) &&
        !hasTrack(env, hex) &&
        !isRoadHex(env, hex) &&
        Boolean(desertTerrainState(env).wetOrMud),
      apply: (v) => v - 1,
    });
  },
};
