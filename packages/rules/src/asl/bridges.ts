import { Layer, type Ctx, type HexId, type QueryEnv, type RuleModule } from '@asl/engine';
import { statics } from '../common/pieces';
import { hexOfLoc, isGroundLoc, locId, locKey, locOf, parseLoc, type LocId } from '../common/location';
import { moveLoc } from '../sk1/movement';
import { eliminate } from '../sk1/morale';
import { pieceOf } from '../sk1/status';
import { isRoadHex, isWoodsRoad, terrainOf } from '../sk1/terrain';
import { riverParams } from '../sk1/river';

/*
 * Full ASL Bridges & Water Obstacles (ASLRB B6, B21).
 *
 * - B6.1–B6.2 Bridges: a hex with feature `'bridge:stone'`, `'bridge:wood'`, or `'bridge:pontoon'` (or `'bridge'`,
 *   defaulting to stone) exposes a separate `<hex>:bridge` SubLoc at the road's elevation (`hex.elevation`) above
 *   the Depression/Water Obstacle beneath it. Entry/exit is only across road-adjacent neighbors (B6.4); direct movement
 *   and LOS between `<hex>:bridge` and `<hex>` beneath it are barred (B6.2, B6.33).
 * - B6.3 Bridge TEM & FFMO: stone bridges provide `+1` TEM and negate `-1` FFMO; wooden and pontoon bridges provide
 *   `0` TEM and count as Open Ground (subject to FFMO when unhindered).
 * - B6.331 Bridge Destruction: `destroyBridge(ctx, hex)` marks the bridge destroyed in `state.ext[BRIDGE_EXT]`,
 *   eliminates all units/equipment on `<hex>:bridge`, and removes `<hex>:bridge` from usable movement.
 * - B21 Water Obstacles & Fords: a hex with terrain `'water'` (or river/canal/pond/lake/ocean/flooded) is impassable
 *   to vehicles and normal Infantry unless crossing via an intact `:bridge` SubLoc, a ford (`feature: 'ford'` or
 *   `'ford:shallow'`), or swimming when allowed by SSR (B21.4). Fords cost Infantry 4 MF (3 MF shallow), have `+0` TEM,
 *   and incur `-2` Hazardous Movement DRM (B20.9, B21.41).
 */

export const BRIDGE_EXT = 'asl.bridges';

export type BridgeKind = 'stone' | 'wood' | 'pontoon';

export interface BridgeState {
  destroyed: HexId[];
}

const EMPTY_STATE: BridgeState = { destroyed: [] };
const WATER_TERRAINS = new Set(['water', 'river', 'canal', 'pond', 'lake', 'ocean', 'flooded']);

/** The Bridge Location id of a hex (`<hex>:bridge`, ASLRB B6.1). */
export const bridgeLoc = (hex: HexId): LocId => locId(hex, 0, 'bridge');

/** Whether `loc` is a Bridge Location (`<hex>:bridge`, ASLRB B6.1). */
export const isBridgeLoc = (loc: LocId): boolean => parseLoc(loc).sub === 'bridge';

/** Current bridge state from `state.ext[BRIDGE_EXT]`. */
export const bridgeState = (env: QueryEnv): BridgeState =>
  (env.state.ext[BRIDGE_EXT] as BridgeState | undefined) ?? EMPTY_STATE;

/** Whether the bridge in `hex` has been destroyed (ASLRB B6.331). */
export const isBridgeDestroyed = (env: QueryEnv, hex: HexId): boolean =>
  bridgeState(env).destroyed.includes(hex);

/** The construction type of a printed/placed bridge in `hex`, or null if none (ASLRB B6.1). */
export function bridgeKind(env: QueryEnv, hex: HexId): BridgeKind | null {
  const features = statics(env).map.hex(hex)?.features;
  if (!features) return null;
  if (features.includes('bridge:stone')) return 'stone';
  if (features.includes('bridge:wood')) return 'wood';
  if (features.includes('bridge:pontoon')) return 'pontoon';
  if (features.includes('bridge')) return 'stone';
  return null;
}

/** Whether `hex` currently has an intact bridge (ASLRB B6.1, B6.331). */
export const hasBridge = (env: QueryEnv, hex: HexId): boolean =>
  bridgeKind(env, hex) !== null && !isBridgeDestroyed(env, hex);

/** Whether `hex` has a ford feature (`'ford'` or `'ford:shallow'`, ASLRB B20.9, B21.41). */
export const hasFord = (env: QueryEnv, hex: HexId): boolean =>
  statics(env).map.hex(hex)?.features.some((f) => f === 'ford' || f.startsWith('ford:')) ?? false;

/** Whether `hex` has a shallow ford (`'ford:shallow'`, 3 MF instead of 4 MF). */
export const isShallowFord = (env: QueryEnv, hex: HexId): boolean =>
  statics(env).map.hex(hex)?.features.includes('ford:shallow') ?? false;

/** Whether the scenario SSR enables swimming across Water Obstacles (ASLRB B21.4, E6). */
export const swimmingAllowed = (env: QueryEnv): boolean =>
  statics(env).scenario.ssr.some(
    (s) => s.module === 'swimming' || (s.params as Record<string, unknown> | undefined)?.swimming === true,
  );

/** Whether `hex` is a Water Obstacle (Pond/River/Canal/Lake/Ocean/Flooded, ASLRB B21.1). */
export function isWaterObstacle(env: QueryEnv, hex: HexId): boolean {
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  if (WATER_TERRAINS.has(h.terrain)) return true;
  if (statics(env).terrain[h.terrain] && WATER_TERRAINS.has(terrainOf(env, hex).id)) return true;
  return riverParams(env).some((r) => r.hexes.includes(hex));
}

/**
 * Neighbors connected to the bridge in `hex` across road hexsides (ASLRB B6.4).
 * Falls back to adjacent road/bridge hexes when explicit `roadHexside` pairs are not defined.
 */
function bridgeRoadNeighbors(env: QueryEnv, hex: HexId): HexId[] {
  const map = statics(env).map;
  const neighbors = map.neighbors(hex);
  const byRoadSide = neighbors.filter((n) => map.roadHexside?.(hex, n) ?? false);
  if (byRoadSide.length > 0) return byRoadSide;
  return neighbors.filter((n) => isRoadHex(env, n) || isWoodsRoad(env, n) || hasBridge(env, n));
}

/**
 * Destroy the bridge in `hex` (ASLRB B6.33, B6.331):
 * marks it destroyed in `state.ext[BRIDGE_EXT]`, eliminates all units/equipment on `<hex>:bridge`,
 * and removes `<hex>:bridge` from usable movement.
 */
export function destroyBridge(ctx: Ctx, hex: HexId, reason = 'bridge destroyed (ASLRB B6.331)'): void {
  if (isBridgeDestroyed(ctx, hex)) return;
  const bLoc = bridgeLoc(hex);
  const victims = Object.values(ctx.state.pieces)
    .filter((p) => p.loc.kind === 'hex' && locKey(p.loc) === bLoc)
    .map((p) => p.id)
    .sort();
  ctx.emit('asl.bridge.destroyed', { hex, reason });
  for (const id of victims) {
    if (ctx.state.pieces[id]?.loc.kind === 'hex') eliminate(ctx, id, reason);
  }
}

/**
 * Why entering `to` violates Water Obstacle / bridge rules, or null if permitted (ASLRB B6.331, B21.4, B21.41).
 */
export function waterEntryIllegal(
  env: QueryEnv,
  to: LocId,
  opts?: { vehicle?: boolean; from?: LocId | null; phase?: string },
): string | null {
  const toHex = hexOfLoc(to);
  if (isBridgeLoc(to)) {
    if (!hasBridge(env, toHex)) return `Bridge in ${toHex} is destroyed or does not exist (ASLRB B6.331)`;
    return null;
  }
  if (!isWaterObstacle(env, toHex)) return null;
  if (opts?.vehicle) {
    return `Vehicles may not enter a Water Obstacle hex without an intact bridge (ASLRB B21.4)`;
  }
  if (hasFord(env, toHex)) {
    if (opts?.phase === 'APh') return `A Water Obstacle cannot be entered via fording during the APh (ASLRB B21.41)`;
    return null;
  }
  if (swimmingAllowed(env)) return null;
  return `Infantry may not enter a Water Obstacle hex without a bridge, ford, or swimming SSR (ASLRB B21.4)`;
}

/** Whether direct movement between a bridge and the Location beneath it is attempted (ASLRB B6.33, B6.4). */
function bridgeVerticalIllegal(from: LocId | null | undefined, to: LocId): string | null {
  if (!from) return null;
  if (hexOfLoc(from) === hexOfLoc(to) && (isBridgeLoc(from) || isBridgeLoc(to))) {
    return 'Cannot move directly between a bridge and the Location beneath it (ASLRB B6.33, B6.4)';
  }
  return null;
}

/** Whether entering or exiting a bridge Location crosses a non-road hexside (ASLRB B6.4). */
function bridgeHexsideIllegal(env: QueryEnv, from: LocId | null | undefined, to: LocId): string | null {
  if (isBridgeLoc(to)) {
    const toHex = hexOfLoc(to);
    if (!hasBridge(env, toHex)) return `Bridge in ${toHex} is destroyed or does not exist (ASLRB B6.331)`;
    if (from && !bridgeRoadNeighbors(env, toHex).includes(hexOfLoc(from))) {
      return `Entrance of bridge ${toHex} must cross a road hexside (ASLRB B6.4)`;
    }
  }
  if (from && isBridgeLoc(from)) {
    const fromHex = hexOfLoc(from);
    if (!bridgeRoadNeighbors(env, fromHex).includes(hexOfLoc(to))) {
      return `Exit from bridge ${fromHex} must cross a road hexside (ASLRB B6.4)`;
    }
  }
  return null;
}

const isFordTarget = (env: QueryEnv, target: LocId): boolean =>
  isGroundLoc(target) && isWaterObstacle(env, target) && hasFord(env, target);

export const aslBridgesModule: RuleModule = {
  id: 'asl.bridges',
  ref: 'ASLRB B6, B21',
  summary: 'Bridges (:bridge SubLoc, road elevation, TEM/FFMO, destruction) and Water Obstacles (impassable water, fords, Hazardous Movement).',
  requires: ['common.pieces', 'sk1.terrain', 'sk1.movement', 'sk1.fire', 'sk1.advance', 'sk1.rout', 'sk1.morale', 'asl.locations'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ hex: HexId; reason?: string }>({
      type: 'asl.bridge.destroyed',
      apply(d, p) {
        const cur = (d.ext[BRIDGE_EXT] as BridgeState | undefined) ?? EMPTY_STATE;
        if (cur.destroyed.includes(p.hex)) return;
        d.ext[BRIDGE_EXT] = { destroyed: [...cur.destroyed, p.hex].sort() };
      },
    });

    // ---------------------------------------------------------------- Terrain fallback for 'water' (B21.3)
    // Water Obstacles are Open Ground for TEM/LOS/Rout purposes (B21.3). If the terrain table lacks a 'water'
    // entry (e.g. SK4_TERRAIN), map unknown water terrain ids to 'open' so `terrainOf()` never throws.
    r.contribute({
      id: 'asl.bridges.water-terrain-fallback',
      query: 'hex.terrain',
      layer: 0,
      ref: 'ASLRB B21.3',
      apply(v, _ctx, env) {
        if (!statics(env).terrain[v] && WATER_TERRAINS.has(v)) return 'open';
        return v;
      },
    });

    // ---------------------------------------------------------------- Bridge Locations, height & adjacency (B6.1, B6.2, B6.4)
    r.contribute({
      id: 'asl.bridges.locations',
      query: 'hex.locations',
      ref: 'ASLRB B6.1',
      apply(v, { hex }, env) {
        if (!hasBridge(env, hex)) return v;
        const loc = bridgeLoc(hex);
        return v.includes(loc) ? v : [...v, loc];
      },
    });

    r.contribute({
      id: 'asl.bridges.height',
      query: 'loc.height',
      ref: 'ASLRB B6.2',
      apply(v, { loc }, env) {
        if (!isBridgeLoc(loc)) return v;
        return statics(env).map.hex(hexOfLoc(loc))?.elevation ?? 0;
      },
    });

    r.contribute({
      id: 'asl.bridges.adjacent',
      query: 'loc.adjacent',
      ref: 'ASLRB B6.1, B6.33, B6.4',
      layer: 50,
      apply(v, { loc }, env) {
        const map = statics(env).map;
        if (isBridgeLoc(loc)) {
          const hex = hexOfLoc(loc);
          if (!hasBridge(env, hex)) return [];
          // Connect to road-adjacent neighbors (or their :bridge SubLoc if also bridged); never to beneath-bridge `hex`.
          return bridgeRoadNeighbors(env, hex).map((n) => (hasBridge(env, n) ? bridgeLoc(n) : n));
        }
        if (isGroundLoc(loc)) {
          const out = [...v];
          for (const n of map.neighbors(loc)) {
            if (hasBridge(env, n) && bridgeRoadNeighbors(env, n).includes(loc)) {
              const bLoc = bridgeLoc(n);
              if (!out.includes(bLoc)) out.push(bLoc);
            }
          }
          return out;
        }
        return v;
      },
    });

    // ---------------------------------------------------------------- Bridge & Water TEM / Open Ground / FFMO (B6.3, B21.3, B21.41)
    r.contribute({
      id: 'asl.bridges.tem',
      query: 'hex.tem',
      ref: 'ASLRB B6.3, B21.3',
      layer: 900,
      apply(v, { hex }, env) {
        if (isBridgeLoc(hex)) {
          const kind = bridgeKind(env, hexOfLoc(hex));
          return kind === 'stone' ? 1 : 0;
        }
        if (isGroundLoc(hex) && isWaterObstacle(env, hex)) return 0;
        return v;
      },
    });

    r.contribute({
      id: 'asl.bridges.open-ground',
      query: 'hex.openGround',
      ref: 'ASLRB B6.3, B21.3',
      layer: 900,
      apply(v, { hex }, env) {
        if (isBridgeLoc(hex)) {
          const kind = bridgeKind(env, hexOfLoc(hex));
          return kind !== 'stone';
        }
        if (isGroundLoc(hex) && isWaterObstacle(env, hex)) return true;
        return v;
      },
    });

    // ---------------------------------------------------------------- Ford Hazardous Movement -2 DRM (B20.9, B21.41)
    r.contribute({
      id: 'asl.bridges.ford-hazardous-drm',
      query: 'fire.drm',
      ref: 'ASLRB B20.9, B21.41',
      label: '-2 Hazardous Movement (Ford)',
      when: ({ attack }, env) => isFordTarget(env, attack.target),
      apply: (v) => v - 2,
    });
    r.suppress<'fire.drm'>({
      id: 'asl.bridges.ford-no-ffnam',
      query: 'fire.drm',
      target: 'sk1.drm.ffnam',
      ref: 'ASLRB A4.62, B21.41',
      when: ({ attack }, env) => isFordTarget(env, attack.target),
    });
    r.suppress<'fire.drm'>({
      id: 'asl.bridges.ford-no-ffmo',
      query: 'fire.drm',
      target: 'sk1.drm.ffmo',
      ref: 'ASLRB A4.62, B21.41',
      when: ({ attack }, env) => isFordTarget(env, attack.target),
    });

    // ---------------------------------------------------------------- Bridge LOS (B6.2)
    r.contribute({
      id: 'asl.bridges.los',
      query: 'los.trace',
      ref: 'ASLRB B6.2',
      layer: 900,
      apply(v, { from, to }) {
        if (
          (isBridgeLoc(from) && to === hexOfLoc(from)) ||
          (isBridgeLoc(to) && from === hexOfLoc(to))
        ) {
          return {
            ...v,
            clear: false,
            hindrance: 0,
            parts: [],
            blockedBy: 'Bridge blocks LOS between units on and beneath it (ASLRB B6.2)',
          };
        }
        return v;
      },
    });

    // ---------------------------------------------------------------- Movement costs (B6.1, B20.9, B21.41)
    r.contribute({
      id: 'asl.bridges.move-cost',
      query: 'move.cost',
      ref: 'ASLRB B6.1, B20.9, B21.41',
      layer: Layer.Base + 5,
      apply(v, { from, to, loc }, env) {
        if (loc && isBridgeLoc(loc)) return hasBridge(env, hexOfLoc(loc)) ? 1 : Infinity;
        if (!loc && isWaterObstacle(env, to)) {
          if (hasFord(env, to)) return isShallowFord(env, to) ? 3 : 4;
          if (!swimmingAllowed(env)) return Infinity;
        }
        // Stepping off a bridge onto a road neighbor uses the road rate (1 MF).
        if (from && hasBridge(env, from) && bridgeRoadNeighbors(env, from).includes(to) && (isRoadHex(env, to) || isWoodsRoad(env, to))) {
          return 1;
        }
        return v;
      },
    });

    r.contribute({
      id: 'asl.bridges.vehicle-terrain-mp',
      query: 'vehicle.terrainMp',
      ref: 'ASLRB B6.1, B21.4',
      layer: Layer.Base + 5,
      apply(v, { hex }, env) {
        if (isWaterObstacle(env, hex) && !hasBridge(env, hex)) return Infinity;
        return v;
      },
    });

    // ---------------------------------------------------------------- Movement / Advance / Rout legality (B6.33, B6.4, B21.4)
    r.contribute({
      id: 'asl.bridges.move-step-illegal',
      query: 'move.stepIllegal',
      layer: 50,
      ref: 'ASLRB B6.33, B6.4, B21.4',
      apply(v, { ms, to }, env) {
        if (v) return v;
        const from = moveLoc(ms);
        const toHex = hexOfLoc(to);
        const skipPlainWater = !isBridgeLoc(to) && !ms.vehicle && terrainOf(env, to).mf === Infinity && !hasFord(env, toHex) && !swimmingAllowed(env);
        return (
          bridgeVerticalIllegal(from, to) ??
          bridgeHexsideIllegal(env, from, to) ??
          (skipPlainWater ? null : waterEntryIllegal(env, to, { vehicle: !!ms.vehicle, from, phase: env.state.phase }))
        );
      },
    });

    r.contribute({
      id: 'asl.bridges.vehicle-step-illegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B6.1, B6.331, B21.4',
      apply(v, { ms, to }, env) {
        if (v) return v;
        if (!isWaterObstacle(env, to)) return null;
        const fromHex = ms.hex ?? ms.off ?? null;
        if (hasBridge(env, to) && fromHex && bridgeRoadNeighbors(env, to).includes(fromHex)) return null;
        return waterEntryIllegal(env, to, { vehicle: true, from: fromHex, phase: env.state.phase });
      },
    });

    r.contribute({
      id: 'asl.bridges.advance-illegal',
      query: 'advance.illegal',
      ref: 'ASLRB B6.33, B6.4, B21.41',
      apply(v, { units, to }, env) {
        if (v) return v;
        const from = units[0] ? locOf(env.state, pieceOf(env, units[0])) : null;
        return (
          bridgeVerticalIllegal(from, to) ??
          bridgeHexsideIllegal(env, from, to) ??
          waterEntryIllegal(env, to, { vehicle: false, from, phase: 'APh' })
        );
      },
    });

    r.contribute({
      id: 'asl.bridges.rout-step-illegal',
      query: 'rout.stepIllegal',
      ref: 'ASLRB B6.33, B21.4',
      apply(v, { from, to }, env) {
        if (v) return v;
        return (
          bridgeVerticalIllegal(from, to) ??
          bridgeHexsideIllegal(env, from, to) ??
          waterEntryIllegal(env, to, { vehicle: false, from, phase: 'RtPh' })
        );
      },
    });
  },
};
