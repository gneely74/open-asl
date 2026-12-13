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
import { acrossSide } from '../common/hexCorners';
import { hexOfLoc, isGroundLoc, locationAt } from '../common/location';
import { byId, defOf, hexOf, isVehicleDef, statics, swHeldBy } from '../common/pieces';
import type { VehicleDef } from '../common/statics';
import { PHASE_DECISION } from '../common/turn';
import { riverParams } from '../sk1/river';
import { T, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { heightAdvantage } from '../sk2/elevation';
import { bridgeKind, hasBridge, hasFord, isBridgeDestroyed, isShallowFord, isWaterObstacle, swimmingAllowed } from './bridges';
import { isGully } from './depressions';

/*
 * Full ASL Water Obstacles (ASLRB B20.4, B21, B33).
 *
 * - B20.4 Streams: Dry (2 MF, treated as gully), Shallow (3 MF, default), Deep (4 MF, CX), Flooded (level +1,
 *   treated as flooded pond/water obstacle, impassable to non-amphibious vehicles).
 * - B20.46 / B20.82 Bog & Fords: Vehicles transiting shallow/deep streams are subject to Bog unless using a ford;
 *   fords in a stream reduce effective depth by one step (B20.81) and eliminate Bog (B20.82).
 * - B21 Rivers, Fords, Current & Swimming:
 *   - River current strength (`none | slow | moderate | heavy`, B21.121) drives downstream drift during APh.
 *   - Swimming (`water.swim`): unbroken Good Order Infantry in or adjacent to a water hex may declare swimming,
 *     dropping all possessed SW (B21.42) and receiving a -2 IFT DRM with no TEM while swimming (B21.44).
 * - B6.4 / B21 Pontoon Bridges: 5/8" pontoon bridges are One-Lane vehicular bridges with unlimited weight capacity;
 *   1/2" foot bridges allow Infantry only (1 squad-equivalent stacking); wooden bridges check collapse above 10 tons
 *   with +1 DRM per 5-ton increment (B6.42).
 * - B33 Stream-Hex Terrain: stream-woods, stream-brush, stream-orchard, and stream-bridge combinations add
 *   cumulative entry MF across non-stream hexsides (B33.11), modified Crest entry MF (B33.12), and supplemental
 *   TEM / Air Burst rules (B33.13).
 */

export const WATER_OBSTACLES_EXT = 'asl.waterObstacles';
export const SWIMMING_TAG = 'swimming';

export type StreamDepth = 'dry' | 'shallow' | 'deep' | 'flooded';
export type CurrentStrength = 'none' | 'slow' | 'moderate' | 'heavy';

export interface SwimSwamEvent {
  unit: PieceId;
  hex: HexId;
  droppedSw: PieceId[];
}

export interface SwimDriftEvent {
  unit: PieceId;
  from: HexId;
  to: HexId;
  current: CurrentStrength;
}

export interface WaterObstaclesState {
  /** Scenario current strength override for rivers (ASLRB B21.121). */
  current?: CurrentStrength;
  /** Downstream hexside direction (0–5) for river current drift (ASLRB B21.121). */
  currentDir?: number;
  /** Scenario-wide stream depth override (ASLRB B20.4). */
  streamDepth?: StreamDepth;
  /** Per-hex stream depth overrides. */
  streamDepthByHex: Record<HexId, StreamDepth>;
  /** Units that have declared swimming. */
  swimmers: PieceId[];
  /** Recorded downstream drift events (ASLRB B21.121). */
  drifts: SwimDriftEvent[];
  /** Current tested bridge weight limits in tons by hex (ASLRB B6.42). */
  bridgeWeightLimits: Record<HexId, number>;
}

export type SwimStartAction = Action & {
  type: 'water.swim';
  unit: PieceId;
};

export interface PontoonBridgeCapacity {
  kind: 'pontoon' | 'foot' | 'underwater' | 'wood' | 'stone' | 'none';
  vehiclesAllowed: boolean;
  oneLane: boolean;
  /** Maximum weight in tons before a Bridge Collapse DR is required (`Infinity` = unlimited, `0` = no vehicles). */
  maxWeightTons: number;
  /** Stacking limit in squad-equivalents (`1` for a 1/2" foot bridge per B6.44, `null` otherwise). */
  stackingSeLimit: number | null;
  /** Whether a vehicle/load of `weightTons` triggers a Bridge Collapse DR (ASLRB B6.42). */
  collapseCheckRequired: (weightTons: number) => boolean;
  /** Bridge Collapse DR modifier (+1 per 5-ton increment or fraction over current limit, ASLRB B6.42). */
  collapseDrm: (weightTons: number) => number;
}

export interface StreamHexTerrainModifiers {
  isStreamHex: boolean;
  supplemental: 'woods' | 'brush' | 'orchard' | 'bridge' | null;
  /** Extra MF added when entering across a non-stream hexside (ASLRB B33.11). */
  nonStreamEntryExtraMf: number;
  /** MF cost to claim Crest along a non-stream hexside (ASLRB B33.12). */
  crestEntryMf: number;
  /** Supplemental TEM when LOS does not lie within the stream depiction (ASLRB B33.13). */
  tem: number;
  /** Whether Air Burst TEM applies to units IN the stream-woods hex (ASLRB B33.13). */
  airBurstApplies: boolean;
  /** Whether supplemental terrain rises from Crest level (ASLRB B33.1). */
  risesFromCrestLevel: boolean;
}

const EMPTY_STATE: WaterObstaclesState = {
  streamDepthByHex: {},
  swimmers: [],
  drifts: [],
  bridgeWeightLimits: {},
};

const VALID_DEPTHS = new Set<string>(['dry', 'shallow', 'deep', 'flooded']);
const VALID_CURRENTS = new Set<string>(['none', 'slow', 'moderate', 'heavy']);

const EXTRA_STREAM_TERRAINS = new Set([
  'stream-flooded',
  'stream-woods',
  'stream-brush',
  'stream-orchard',
  'stream-bridge',
]);

const ALL_STREAM_TERRAINS = new Set([
  'stream',
  'stream-dry',
  'stream-shallow',
  'stream-deep',
  ...EXTRA_STREAM_TERRAINS,
]);

type AmphibiousVehicleDef = VehicleDef & { amphibious?: boolean };

function rawHex(env: QueryEnv, hex: HexId) {
  const map = statics(env).map;
  return map.hex(hex) ?? map.offboardHex(hex);
}

function isAmphibiousVehicle(env: QueryEnv, p: Piece): boolean {
  const def = defOf(env, p);
  if (!isVehicleDef(def)) return false;
  return (def as AmphibiousVehicleDef).amphibious === true || p.tags['amphibious'] === true;
}

function isStreamTerrainOrFeature(env: QueryEnv, hex: HexId): boolean {
  const h = rawHex(env, hex);
  if (!h) return false;
  if (ALL_STREAM_TERRAINS.has(h.terrain)) return true;
  return h.features.some((f) => f === 'stream' || f.startsWith('stream:'));
}

function ssrStreamDepth(env: QueryEnv): StreamDepth | undefined {
  for (const s of statics(env).scenario.ssr) {
    const d = (s.params as Record<string, unknown> | undefined)?.streamDepth;
    if (typeof d === 'string' && VALID_DEPTHS.has(d)) return d as StreamDepth;
  }
  return undefined;
}

function ssrSwimmingExplicitlyDisabled(env: QueryEnv): boolean {
  return statics(env).scenario.ssr.some(
    (s) => (s.params as Record<string, unknown> | undefined)?.swimming === false,
  );
}

/** Current water obstacles extension state (`state.ext[WATER_OBSTACLES_EXT]`). */
export function waterState(env: QueryEnv): WaterObstaclesState {
  const raw = env.state.ext[WATER_OBSTACLES_EXT] as Partial<WaterObstaclesState> | undefined;
  if (!raw) return EMPTY_STATE;
  return {
    current: raw.current,
    currentDir: raw.currentDir,
    streamDepth: raw.streamDepth,
    streamDepthByHex: raw.streamDepthByHex ?? EMPTY_STATE.streamDepthByHex,
    swimmers: raw.swimmers ?? EMPTY_STATE.swimmers,
    drifts: raw.drifts ?? EMPTY_STATE.drifts,
    bridgeWeightLimits: raw.bridgeWeightLimits ?? EMPTY_STATE.bridgeWeightLimits,
  };
}

/**
 * Stream depth at `hex` (ASLRB B20.4), or `null` if `hex` is not a stream hex.
 * Precedence: per-hex state override -> hex terrain/feature -> state/SSR depth -> `'shallow'` default.
 */
export function streamDepthAt(env: QueryEnv, hex: HexId): StreamDepth | null {
  const st = waterState(env);
  if (st.streamDepthByHex[hex]) return st.streamDepthByHex[hex];
  if (!isStreamTerrainOrFeature(env, hex)) return null;

  const h = rawHex(env, hex);
  if (h) {
    if (h.terrain === 'stream-dry' || h.features.includes('stream:dry')) return 'dry';
    if (h.terrain === 'stream-shallow' || h.features.includes('stream:shallow')) return 'shallow';
    if (h.terrain === 'stream-deep' || h.features.includes('stream:deep')) return 'deep';
    if (h.terrain === 'stream-flooded' || h.features.includes('stream:flooded')) return 'flooded';
  }
  return st.streamDepth ?? ssrStreamDepth(env) ?? 'shallow';
}

/** Whether `hex` is a river hex (ASLRB B21.12). */
export function isRiverHex(env: QueryEnv, hex: HexId): boolean {
  const h = rawHex(env, hex);
  if (!h) return false;
  if (h.terrain === 'river' || h.features.includes('river')) return true;
  return riverParams(env).some((r) => r.hexes.includes(hex));
}

/** Whether `hex` contains a ford (ASLRB B20.8, B21.41). */
export function isFordHex(env: QueryEnv, hex: HexId): boolean {
  const h = rawHex(env, hex);
  if (!h) return false;
  return h.terrain === 'ford' || hasFord(env, hex);
}

/** Whether `hex` has an intact pontoon or foot bridge (ASLRB B6.41, B6.44, B6.45). */
export function isPontoonBridge(env: QueryEnv, hex: HexId): boolean {
  if (isBridgeDestroyed(env, hex)) return false;
  const features = rawHex(env, hex)?.features;
  if (!features) return false;
  return (
    features.includes('bridge:pontoon') ||
    features.includes('bridge:foot') ||
    features.includes('bridge:pontoon:foot') ||
    features.includes('bridge:pontoon:underwater') ||
    bridgeKind(env, hex) === 'pontoon'
  );
}

/** Prevailing river current strength (ASLRB B21.121). */
export function riverCurrent(env: QueryEnv): CurrentStrength {
  const st = waterState(env);
  if (st.current && VALID_CURRENTS.has(st.current)) return st.current;
  for (const s of statics(env).scenario.ssr) {
    const params = s.params as Record<string, unknown> | undefined;
    const c = params?.current ?? params?.riverCurrent;
    if (typeof c === 'string' && VALID_CURRENTS.has(c)) return c as CurrentStrength;
  }
  return 'none';
}

/** Whether `hex` contains swimmable water (river, water obstacle, deep or flooded stream). */
function isSwimmableWaterHex(env: QueryEnv, hex: HexId): boolean {
  if (isRiverHex(env, hex) || isWaterObstacle(env, hex)) return true;
  const depth = streamDepthAt(env, hex);
  return depth === 'deep' || depth === 'flooded';
}

function shallowerDepth(depth: StreamDepth): StreamDepth {
  if (depth === 'flooded') return 'deep';
  if (depth === 'deep') return 'shallow';
  return 'dry';
}

/**
 * B33 stream-hex supplemental terrain modifiers (ASLRB B33.1–B33.13).
 * Covers stream-woods, stream-brush, stream-orchard, and stream-bridge combinations.
 */
export function streamHexTerrainModifiers(env: QueryEnv, hex: HexId): StreamHexTerrainModifiers {
  const isStreamHex = streamDepthAt(env, hex) !== null;
  if (!isStreamHex) {
    return {
      isStreamHex: false,
      supplemental: null,
      nonStreamEntryExtraMf: 0,
      crestEntryMf: 2,
      tem: 0,
      airBurstApplies: false,
      risesFromCrestLevel: false,
    };
  }

  const h = rawHex(env, hex);
  const t = h?.terrain ?? '';
  const f = h?.features ?? [];

  if (t === 'stream-woods' || f.includes('woods')) {
    return {
      isStreamHex: true,
      supplemental: 'woods',
      nonStreamEntryExtraMf: 2,
      crestEntryMf: 3,
      tem: 1,
      airBurstApplies: true,
      risesFromCrestLevel: true,
    };
  }
  if (t === 'stream-brush' || f.includes('brush')) {
    return {
      isStreamHex: true,
      supplemental: 'brush',
      nonStreamEntryExtraMf: 2,
      crestEntryMf: 3,
      tem: 0,
      airBurstApplies: false,
      risesFromCrestLevel: true,
    };
  }
  if (t === 'stream-orchard' || f.includes('orchard')) {
    return {
      isStreamHex: true,
      supplemental: 'orchard',
      nonStreamEntryExtraMf: 1,
      crestEntryMf: 2,
      tem: 0,
      airBurstApplies: false,
      risesFromCrestLevel: true,
    };
  }
  if (t === 'stream-bridge' || hasBridge(env, hex)) {
    const kind = bridgeKind(env, hex);
    return {
      isStreamHex: true,
      supplemental: 'bridge',
      nonStreamEntryExtraMf: 0,
      crestEntryMf: 2,
      tem: kind === 'stone' ? 1 : 0,
      airBurstApplies: false,
      risesFromCrestLevel: false,
    };
  }

  return {
    isStreamHex: true,
    supplemental: null,
    nonStreamEntryExtraMf: 0,
    crestEntryMf: 2,
    tem: 0,
    airBurstApplies: false,
    risesFromCrestLevel: false,
  };
}

/**
 * MF (Infantry) or MP (Vehicle) cost to enter `hex` from `fromHex` under ASLRB B20.4, B20.81, B21.4, B33.11.
 * Returns `Infinity` for impassable water (e.g. flooded stream or deep river for non-amphibious vehicles).
 */
export function waterEntryMf(
  env: QueryEnv,
  hex: HexId,
  fromHex: HexId | null,
  isVehicle: boolean,
): number {
  // Stream hexes (ASLRB B20.4, B20.46, B20.81, B33.11)
  const rawDepth = streamDepthAt(env, hex);
  if (rawDepth !== null) {
    // B20.81: A ford in a stream hex treats the depth as one classification shallower.
    const depth = isFordHex(env, hex) ? shallowerDepth(rawDepth) : rawDepth;
    const alongDepression =
      fromHex !== null && (streamDepthAt(env, fromHex) !== null || isGully(env, fromHex));

    if (isVehicle) {
      if (depth === 'flooded') return Infinity;
      // B20.46 / B19.4: Vehicles transit non-flooded streams as gullies (2 MP along stream, 4 MP across bank).
      return alongDepression ? 2 : 4;
    }

    if (depth === 'flooded') {
      // B20.44: Flooded stream is treated as a flooded pond / Water Obstacle.
      return swimmingAllowed(env) ? 4 : Infinity;
    }

    const baseMf = depth === 'dry' ? 2 : depth === 'shallow' ? 3 : 4;
    // B33.11: Entering stream-woods/brush/orchard across a non-stream hexside adds supplemental terrain MF.
    const extraMf = alongDepression ? 0 : streamHexTerrainModifiers(env, hex).nonStreamEntryExtraMf;
    return baseMf + extraMf;
  }

  // Water Obstacles: rivers, canals, ponds, lakes, flooded hexes (ASLRB B21.4, B6.41)
  if (isRiverHex(env, hex) || isWaterObstacle(env, hex)) {
    if (isPontoonBridge(env, hex)) {
      const cap = pontoonBridgeCapacity(env, hex);
      if (isVehicle && !cap.vehiclesAllowed) return Infinity;
      return cap.kind === 'underwater' ? 2 : 1;
    }

    if (isFordHex(env, hex)) {
      // B21.41: Only Infantry/Cavalry may ford a river; non-amphibious vehicles cannot ford deep Water Obstacles.
      if (isVehicle) return Infinity;
      return isShallowFord(env, hex) ? 3 : 4;
    }

    if (isVehicle) return Infinity;
    return swimmingAllowed(env) ? 4 : Infinity;
  }

  // Non-water hex: fall back to standard terrain cost.
  return terrainOf(env, hex).mf;
}

/**
 * Whether `vehicleId` must take a Bog Check when transiting `hex` (ASLRB B20.46, B20.82).
 * - Shallow and deep streams require a Bog Check for non-amphibious vehicles.
 * - Dry streams (gullies) do not incur water bog.
 * - Flooded streams and deep Water Obstacles are impassable (no Bog Check; cannot enter).
 * - Fords in a stream eliminate the Bog Check (ASLRB B20.82).
 */
export function waterBogRequired(env: QueryEnv, hex: HexId, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || !isVehicleDef(defOf(env, p))) return false;
  if (isAmphibiousVehicle(env, p)) return false;

  const depth = streamDepthAt(env, hex);
  if (depth === null) return false;
  if (depth === 'dry' || depth === 'flooded') return false;
  // B20.82: Movement from/in a ford hex does not require a Bog DR.
  if (isFordHex(env, hex)) return false;
  return true;
}

/** Whether `p` is currently swimming (ASLRB B21.4). */
export const isSwimming = (p: Piece): boolean => p.tags[SWIMMING_TAG] === true;

/**
 * Why `unitId` (belonging to `side`) may not declare swimming right now, or `null` if legal (ASLRB B21.4, B21.42).
 * Requires unbroken Good Order Infantry in or adjacent to a water hex during the owner's MPh.
 */
export function swimIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return 'Swimming may only be declared in the Movement Phase (ASLRB B21.4)';
  }
  if (side !== env.state.attacker) {
    return 'Not your phase';
  }
  if (ssrSwimmingExplicitlyDisabled(env)) {
    return 'Swimming is disallowed by SSR (ASLRB B21.4)';
  }
  const p = env.state.pieces[unitId];
  if (!p) return `Unknown unit ${unitId}`;
  if (p.side !== side) return `${unitId} is not yours`;
  if (!mmc(env, p) && !smc(env, p)) {
    return `${unitId} is not Infantry and may not swim (ASLRB B21.4)`;
  }
  if (isBroken(p) || !isGoodOrder(env, p)) {
    return `${unitId} must be unbroken Good Order Infantry to swim (ASLRB B21.4)`;
  }
  if (isPinned(p)) {
    return `Pinned unit ${unitId} may not declare swimming (ASLRB B21.4)`;
  }
  if (isSwimming(p)) {
    return `${unitId} is already swimming`;
  }
  const hex = hexOf(env.state, p);
  if (!hex) return `${unitId} is not on the map`;

  const inOrAdjWater =
    isSwimmableWaterHex(env, hex) ||
    statics(env).map.neighbors(hex).some((n) => isSwimmableWaterHex(env, n));
  if (!inOrAdjWater) {
    return `${unitId} must be in or adjacent to a water hex to swim (ASLRB B21.4)`;
  }
  return null;
}

/**
 * IFT fire DRM against `unitId` for swimming (ASLRB B21.44): -2 DRM, no TEM.
 */
export function swimmingFireDrm(env: QueryEnv, unitId: PieceId): number {
  const p = env.state.pieces[unitId];
  return p && isSwimming(p) ? -2 : 0;
}

/**
 * Pontoon and bridge weight/vehicle capacity and collapse check rules (ASLRB B6.41, B6.42, B6.44, B6.45).
 */
export function pontoonBridgeCapacity(env: QueryEnv, hex: HexId): PontoonBridgeCapacity {
  const none: PontoonBridgeCapacity = {
    kind: 'none',
    vehiclesAllowed: false,
    oneLane: false,
    maxWeightTons: 0,
    stackingSeLimit: null,
    collapseCheckRequired: () => false,
    collapseDrm: () => 0,
  };
  if (isBridgeDestroyed(env, hex)) return none;

  const features = rawHex(env, hex)?.features;
  if (!features) return none;

  const stateLimit = waterState(env).bridgeWeightLimits[hex];

  const makeCollapseFns = (limit: number) => ({
    collapseCheckRequired: (weightTons: number) => Number.isFinite(limit) && weightTons > limit,
    collapseDrm: (weightTons: number) =>
      !Number.isFinite(limit) || weightTons <= limit ? 0 : Math.ceil((weightTons - limit) / 5),
  });

  // B6.44: 1/2" foot bridge — Infantry only, 1 squad-equivalent stacking per hex.
  if (features.includes('bridge:foot') || features.includes('bridge:pontoon:foot')) {
    return {
      kind: 'foot',
      vehiclesAllowed: false,
      oneLane: false,
      maxWeightTons: 0,
      stackingSeLimit: 1,
      collapseCheckRequired: () => false,
      collapseDrm: () => 0,
    };
  }

  // B6.45: Underwater pontoon bridge — One-Lane vehicular, double road MP/MF.
  if (features.includes('bridge:pontoon:underwater')) {
    const limit = stateLimit ?? Infinity;
    return {
      kind: 'underwater',
      vehiclesAllowed: true,
      oneLane: true,
      maxWeightTons: limit,
      stackingSeLimit: null,
      ...makeCollapseFns(limit),
    };
  }

  // B6.41: 5/8" pontoon bridge — One-Lane vehicular bridge with unlimited weight capacity (unless limited by state/SSR).
  if (features.includes('bridge:pontoon')) {
    const limit = stateLimit ?? Infinity;
    return {
      kind: 'pontoon',
      vehiclesAllowed: true,
      oneLane: true,
      maxWeightTons: limit,
      stackingSeLimit: null,
      ...makeCollapseFns(limit),
    };
  }

  // B6.42: Wooden bridge — collapses on Final DR >= 12 when weight exceeds 10 tons (or highest sustained limit).
  if (features.includes('bridge:wood')) {
    const limit = stateLimit ?? 10;
    return {
      kind: 'wood',
      vehiclesAllowed: true,
      oneLane: false,
      maxWeightTons: limit,
      stackingSeLimit: null,
      ...makeCollapseFns(limit),
    };
  }

  if (features.includes('bridge:stone') || features.includes('bridge')) {
    return {
      kind: 'stone',
      vehiclesAllowed: true,
      oneLane: false,
      maxWeightTons: Infinity,
      stackingSeLimit: null,
      collapseCheckRequired: () => false,
      collapseDrm: () => 0,
    };
  }

  return none;
}

export const aslWaterObstaclesModule: RuleModule = {
  id: 'asl.waterObstacles',
  ref: 'ASLRB B20.4, B21, B33',
  summary:
    'Full ASL Water Obstacles: dry/shallow/deep/flooded streams, river current drift, fords, swimming declaration & -2 DRM, pontoon bridge capacity, and B33 stream-hex terrain combinations.',
  requires: ['common.pieces', 'sk1.terrain', 'sk1.movement', 'sk1.fire', 'asl.depressions', 'asl.bridges'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<SwimSwamEvent>({
      type: 'asl.water.swam',
      apply(d, payload) {
        const cur = (d.ext[WATER_OBSTACLES_EXT] as Partial<WaterObstaclesState> | undefined) ?? EMPTY_STATE;
        const prevSwimmers = cur.swimmers ?? [];
        const swimmers = prevSwimmers.includes(payload.unit)
          ? prevSwimmers
          : [...prevSwimmers, payload.unit];
        d.ext[WATER_OBSTACLES_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          swimmers,
        } satisfies WaterObstaclesState;
      },
    });

    r.event<SwimDriftEvent>({
      type: 'asl.water.drift',
      apply(d, payload) {
        const cur = (d.ext[WATER_OBSTACLES_EXT] as Partial<WaterObstaclesState> | undefined) ?? EMPTY_STATE;
        const prevDrifts = cur.drifts ?? [];
        d.ext[WATER_OBSTACLES_EXT] = {
          ...EMPTY_STATE,
          ...cur,
          drifts: [...prevDrifts, payload],
        } satisfies WaterObstaclesState;
      },
    });

    // ---------------------------------------------------------------- Terrain fallback
    // Map extended stream terrain ids (`stream-flooded`, `stream-woods`, `stream-brush`, `stream-orchard`,
    // `stream-bridge`) to `open` when absent from the base terrain table so `terrainOf()` never throws.
    r.contribute({
      id: 'asl.waterObstacles.fallbackTerrain',
      query: 'hex.terrain',
      layer: Layer.Base,
      when: ({ hex }, env) => {
        const raw = statics(env).map.hex(hex)?.terrain;
        return !!raw && EXTRA_STREAM_TERRAINS.has(raw) && !statics(env).terrain[raw];
      },
      apply: () => 'open',
    });

    // ---------------------------------------------------------------- B21.44: Swimming target DRM (-2, no TEM)
    // Suppress FFMO/FFNAM when all targets are swimming so -2 swimming DRM is not double-counted.
    r.suppress<'fire.drm'>({
      id: 'asl.waterObstacles.swimmingNoFfnam',
      query: 'fire.drm',
      target: 'sk1.drm.ffnam',
      ref: 'ASLRB B21.44',
      when: ({ attack }, env) =>
        attack.targets.length > 0 &&
        attack.targets.every((u) => {
          const p = env.state.pieces[u];
          return !!p && isSwimming(p);
        }),
    });

    r.suppress<'fire.drm'>({
      id: 'asl.waterObstacles.swimmingNoFfmo',
      query: 'fire.drm',
      target: 'sk1.drm.ffmo',
      ref: 'ASLRB B21.44',
      when: ({ attack }, env) =>
        attack.targets.length > 0 &&
        attack.targets.every((u) => {
          const p = env.state.pieces[u];
          return !!p && isSwimming(p);
        }),
    });

    r.contribute({
      id: 'asl.waterObstacles.swimmingFireDrm',
      query: 'fire.unitDrm',
      ref: 'ASLRB B21.44',
      label: '-2 DRM (Swimming, no TEM)',
      when: ({ attack, unit }, env) => !attack.mine && swimmingFireDrm(env, unit) !== 0,
      apply(v, { attack, unit }, env) {
        const tem = env.query('hex.tem', { hex: attack.target }, 0);
        // B21.44: Swimming targets receive -2 DRM and no positive TEM or Height Advantage.
        let drm = v + swimmingFireDrm(env, unit) - Math.max(0, tem);
        if (tem <= 0 && heightAdvantage(env, attack)) drm -= 1;
        return drm;
      },
    });

    // ---------------------------------------------------------------- B21.4: Swimming declaration action
    r.action<SwimStartAction>({
      type: 'water.swim',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const attacker = env.state.attacker;
        return Object.values(env.state.pieces)
          .filter((p) => p.side === attacker && p.loc.kind === 'hex')
          .sort(byId)
          .filter((p) => !swimIllegal(env, p.id, attacker))
          .map((p) => ({ type: 'water.swim' as const, unit: p.id }));
      },
      validate: (env, a) => swimIllegal(env, a.unit, a.side),
      resolve(ctx: Ctx, a) {
        const unit = pieceOf(ctx, a.unit);
        const hex = hexOf(ctx.state, unit)!;
        const held = swHeldBy(ctx.state, a.unit).sort(byId);
        const droppedSw: PieceId[] = [];
        // B21.42: Infantry entering/declaring swimming drop all possessed SW.
        for (const sw of held) {
          ctx.emit('piece.moved', { id: sw.id, loc: locationAt(hex) });
          droppedSw.push(sw.id);
        }
        setTags(ctx, a.unit, { [SWIMMING_TAG]: true });
        ctx.emit('asl.water.swam', {
          unit: a.unit,
          hex,
          droppedSw,
        } satisfies SwimSwamEvent);
      },
    });

    // ---------------------------------------------------------------- Clear swimming when leaving water
    r.on<{ id: PieceId; loc: { kind: string; hex?: HexId } }>({
      id: 'asl.waterObstacles.clearSwimmingOnLand',
      event: 'piece.moved',
      handler(ctx, ev) {
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !isSwimming(p)) return;
        if (ev.payload.loc.kind !== 'hex' || !ev.payload.loc.hex) {
          setTags(ctx, p.id, { [SWIMMING_TAG]: null });
          return;
        }
        if (!isSwimmableWaterHex(ctx, ev.payload.loc.hex)) {
          setTags(ctx, p.id, { [SWIMMING_TAG]: null });
        }
      },
    });

    // ---------------------------------------------------------------- B21.121: Current drift during APh
    r.on<{ phase: string }>({
      id: 'asl.waterObstacles.currentDriftAtAphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'APh') return;
        const cur = riverCurrent(ctx);
        if (cur !== 'moderate' && cur !== 'heavy') return;
        const dir = waterState(ctx).currentDir;
        if (dir === undefined) return;
        const map = statics(ctx).map;
        for (const p of Object.values(ctx.state.pieces).sort(byId)) {
          if (!isSwimming(p) || p.loc.kind !== 'hex') continue;
          if (cur === 'moderate' && p.side !== ctx.state.attacker) continue;
          const from = hexOfLoc(p.loc.hex);
          if (!isRiverHex(ctx, from)) continue;
          const to = acrossSide(map, from, dir);
          if (!to || !isRiverHex(ctx, to)) continue;
          ctx.emit('piece.moved', { id: p.id, loc: locationAt(to) });
          ctx.emit('asl.water.drift', {
            unit: p.id,
            from,
            to,
            current: cur,
          } satisfies SwimDriftEvent);
        }
      },
    });

    // ---------------------------------------------------------------- B33.11: Stream-hex entry cost adjustment
    r.contribute({
      id: 'asl.waterObstacles.streamHexEntryCost',
      query: 'move.cost',
      layer: Layer.Base + 10,
      ref: 'ASLRB B33.11',
      when: ({ from, to, loc }, env) => {
        if (!isGroundLoc(loc ?? to)) return false;
        const mods = streamHexTerrainModifiers(env, to);
        if (!mods.isStreamHex || mods.nonStreamEntryExtraMf === 0) return false;
        return !from || streamDepthAt(env, from) === null;
      },
      apply(v, { to }, env) {
        const depth = streamDepthAt(env, to);
        if (!depth || depth === 'flooded') return Infinity;
        const baseMf = depth === 'dry' ? 2 : depth === 'shallow' ? 3 : 4;
        return Math.max(v, baseMf) + streamHexTerrainModifiers(env, to).nonStreamEntryExtraMf;
      },
    });
  },
};
