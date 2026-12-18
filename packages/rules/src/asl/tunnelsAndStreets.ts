import { cubeEquals, type Action, type Ctx, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { acrossSide, sideToward } from '../common/hexCorners';
import { hexOfLoc, isGroundLoc, locOf, locationAt, parseLoc, type LocId } from '../common/location';
import { byId, defOf, isVehicleDef, otherSide, personnelAt, statics, vehiclesInHex } from '../common/pieces';
import { PHASE_DECISION } from '../common/turn';
import { AP, type AdvanceAction, type AdvanceEnterFn } from '../sk1/advance';
import { eliminate } from '../sk1/morale';
import { MOVE_ENTERED, moveInternals, moveLoc, moveState, ppCarried, type MoveEnteredFn, type MoveState } from '../sk1/movement';
import { riverParams } from '../sk1/river';
import { SETUP_DECISION } from '../sk1/scenario';
import { gunHeldBy, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc, T } from '../sk1/status';
import { smokeIn, terrainOf } from '../sk1/terrain';
import { arcNeighbours } from '../sk2/arc';
import { isBogged, isCe, isImmobile, isWreck, moverDef, moverVca, vehicle } from '../sk3/status';
import { T4 } from '../sk4/status';
import { isEncircled } from './encirclement';
import { blazeAt } from './fire';
import { pillboxAt, pillboxLoc } from './fortifications';
import { stackingEquivalents } from './overstacking';
import { isBuildingLoc, isRubbled } from './rubble';
import { STREET_FROM, streetFromOf } from './streetFighting';

/*
 * Full ASL Tunnels (ASLRB B8.6–B8.61) and Narrow Streets (ASLRB B31).
 *
 * - Tunnels (B8.6, B8.61):
 *   Secretly recorded during setup (`tunnel.record`) between two separate ground-level building, pillbox, brush, or
 *   woods entrance Locations ≤ 3 hexes apart, at the same base elevation, with a shortest path not passing beneath any
 *   hex of different base elevation or any Water Obstacle hex.
 *   During the MPh (`tunnel.enter`), unmoved Good Order Infantry of the owning side (within IPC, no Guns, no
 *   overstacking) enter at one entrance at the cost of all MF and are placed in underground transit at the opposite
 *   entrance (`<dest>:tunnel`), immune to all fire and LOS.
 *   During the subsequent APh (`tunnel.emerge`), units in a tunnel MUST advance out concealed at the opposite entrance
 *   (even if enemy-occupied or Fortified; eliminated instead if the opposite entrance is an enemy-occupied pillbox;
 *   pinned + CX if the Location left was Encircled).
 *
 * - Narrow Streets (B31):
 *   A hexside marked with `'narrow-street'` (via `map.hexside(a, b)`, `features: ['narrow-street:<nb>']` or
 *   `'narrow-street'` on both adjacent hexes, or `hex.hexsides[dir] === 'narrow-street'`).
 *   Vehicles may move along a Narrow Street (Bypass-like hexside movement) at road rate (0.5 MP CE / 1 MP BU, +1 for
 *   SMOKE in either hex, no building Bog Check), blocked by Rubble, Blaze, or another vehicle/wreck/bogged vehicle on
 *   that Narrow Street (B31.126). Flanking buildings grant +1 TEM and negate FFMO (`narrowStreetFireDrm`). Infantry
 *   attacking a vehicle on a Narrow Street from ground level of a flanking building qualify for Street Fighting (-1 CC
 *   DRM, B31.132 / A11.8).
 */

export const TUNNEL_EXT = 'asl.tunnels';
export const NARROW_STREET_TAG = 'narrowStreet';

export interface TunnelRecord {
  id: string;
  a: HexId;
  b: HexId;
  side: SideId;
  revealed?: boolean;
}

export interface TunnelTransitRecord {
  tunnelId: string;
  units: PieceId[];
  side: SideId;
  fromHex: HexId;
  toHex: HexId;
  fromEncircled: boolean;
}

export interface TunnelState {
  tunnels: TunnelRecord[];
  transit: Record<LocId, TunnelTransitRecord>;
}

export type TunnelRecordAction = Action & { type: 'tunnel.record'; a: HexId; b: HexId; side: SideId };
export type TunnelEnterAction = Action & { type: 'tunnel.enter'; units: PieceId[]; to?: HexId; tunnelId?: string };
export type TunnelEmergeAction = Action & { type: 'tunnel.emerge'; units: PieceId[] };

const EMPTY_STATE: TunnelState = { tunnels: [], transit: {} };
const WATER_TERRAINS = new Set(['water', 'river', 'canal', 'pond', 'lake', 'ocean', 'flooded']);
const MAX_TUNNEL_RANGE = 3;

type HexWithHexsides = { hexsides?: Record<number, string> };

/** Current tunnel state from `state.ext[TUNNEL_EXT]`. */
export const tunnelState = (env: QueryEnv): TunnelState =>
  (env.state.ext[TUNNEL_EXT] as TunnelState | undefined) ?? EMPTY_STATE;

/** The underground Tunnel Location id at a hex (`<hex>:tunnel`, ASLRB B8.61). */
export const tunnelLoc = (hex: HexId): LocId => `${hex}:tunnel`;

/** Whether `loc` is an underground Tunnel Location (`<hex>:tunnel`). */
export const isTunnelLoc = (loc: LocId): boolean => loc.endsWith(':tunnel');

const isInfantry = (env: QueryEnv, p: Piece): boolean => !!mmc(env, p) || !!smc(env, p);

const isRubbledHex = (env: QueryEnv, hex: HexId): boolean =>
  isRubbled(env, hex) || terrainOf(env, hex).id.startsWith('rubble');

const isWaterObstacle = (env: QueryEnv, hex: HexId): boolean => {
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  if (WATER_TERRAINS.has(h.terrain)) return true;
  if (statics(env).terrain[h.terrain] && WATER_TERRAINS.has(terrainOf(env, hex).id)) return true;
  return riverParams(env).some((r) => r.hexes.includes(hex));
};

/** Whether `hex` is a legal ground-level tunnel entrance terrain (building, pillbox, brush, or woods; ASLRB B8.6). */
function isValidTunnelEntrance(env: QueryEnv, hex: HexId): boolean {
  const map = statics(env).map;
  if (!map.hex(hex) || isWaterObstacle(env, hex)) return false;
  if (pillboxAt(env, hex)) return true;
  if (isRubbledHex(env, hex)) return false;
  if (isBuildingLoc(env, hex)) return true;
  const tid = terrainOf(env, hex).id;
  return tid.startsWith('building') || tid === 'brush' || tid === 'woods';
}

/**
 * Whether there exists a shortest path (length = `map.distance(a, b)`) from `a` to `b` whose hexes all share
 * `elevation` and contain no Water Obstacle (ASLRB B8.6).
 */
function hasClearTunnelPath(env: QueryEnv, a: HexId, b: HexId, elevation: number): boolean {
  const map = statics(env).map;
  const targetDist = map.distance(a, b);
  if (targetDist <= 1) return true;

  const visited = new Set<HexId>([a]);
  const queue: { hex: HexId; d: number }[] = [{ hex: a, d: 0 }];
  while (queue.length > 0) {
    const { hex, d } = queue.shift()!;
    if (d >= targetDist) continue;
    for (const n of map.neighbors(hex)) {
      const rem = map.distance(n, b);
      // Only follow shortest-path hexes (`d + 1 + rem === targetDist`).
      if (d + 1 + rem !== targetDist) continue;
      const nh = map.hex(n);
      if (!nh) continue;
      if ((nh.elevation ?? 0) !== elevation) continue;
      if (isWaterObstacle(env, n)) continue;
      if (n === b) return true;
      if (!visited.has(n)) {
        visited.add(n);
        queue.push({ hex: n, d: d + 1 });
      }
    }
  }
  return false;
}

/** Why `side` may not record a tunnel between `a` and `b` now (ASLRB B8.6), or null. */
export function recordTunnelIllegal(env: QueryEnv, a: HexId, b: HexId, side: SideId): string | null {
  if (env.state.phase !== 'setup') return 'Tunnels must be secretly recorded during setup (ASLRB B8.6)';
  const map = statics(env).map;
  const ha = map.hex(a);
  const hb = map.hex(b);
  if (!ha) return `${a} is not on the map`;
  if (!hb) return `${b} is not on the map`;
  if (a === b) return 'Tunnel entrances must be in separate Locations (ASLRB B8.6)';
  if (map.distance(a, b) > MAX_TUNNEL_RANGE) return `Tunnel entrances must be within ${MAX_TUNNEL_RANGE} hexes of each other (ASLRB B8.6)`;
  if (!isValidTunnelEntrance(env, a)) return `${a} is not a valid ground-level building, pillbox, brush, or woods tunnel entrance (ASLRB B8.6)`;
  if (!isValidTunnelEntrance(env, b)) return `${b} is not a valid ground-level building, pillbox, brush, or woods tunnel entrance (ASLRB B8.6)`;
  const elevA = ha.elevation ?? 0;
  const elevB = hb.elevation ?? 0;
  if (elevA !== elevB) return 'Tunnel entrances must be at the same base elevation (ASLRB B8.6)';
  if (!hasClearTunnelPath(env, a, b, elevA)) {
    return 'A tunnel may not pass beneath a hex of different base elevation or a Water Obstacle (ASLRB B8.6)';
  }
  const dup = tunnelState(env).tunnels.some(
    (t) => t.side === side && ((t.a === a && t.b === b) || (t.a === b && t.b === a)),
  );
  if (dup) return `A tunnel between ${a} and ${b} is already recorded for ${side}`;
  return null;
}

/** Find a recorded tunnel owned by `side` with an entrance at `fromHex` (and optional opposite entrance `to`). */
function findTunnelFrom(env: QueryEnv, side: SideId, fromHex: HexId, to?: HexId, tunnelId?: string): { tunnel: TunnelRecord; destHex: HexId } | null {
  const candidates = tunnelState(env).tunnels.filter((t) => {
    if (t.side !== side) return false;
    if (tunnelId && t.id !== tunnelId) return false;
    if (t.a === fromHex) return !to || t.b === to;
    if (t.b === fromHex) return !to || t.a === to;
    return false;
  });
  const tunnel = candidates[0];
  if (!tunnel) return null;
  const destHex = tunnel.a === fromHex ? tunnel.b : tunnel.a;
  return { tunnel, destHex };
}

/** Whether `units` of `side` fit into the tunnel without overstacking (ASLRB B8.61, A5.1: ≤ 3 SE + ≤ 4 SMC). */
function tunnelStackFits(env: QueryEnv, destHex: HexId, side: SideId, units: PieceId[]): boolean {
  const existing = personnelAt(env, tunnelLoc(destHex), side);
  const incoming = units.map((u) => env.state.pieces[u]).filter((p): p is Piece => !!p);
  const byPiece = new Map<PieceId, Piece>();
  for (const p of [...existing, ...incoming]) byPiece.set(p.id, p);
  const combined = [...byPiece.values()];
  const smcs = combined.filter((p) => !!smc(env, p)).length;
  return smcs <= 4 && stackingEquivalents(env, combined) <= 3;
}

/** Why `units` of `side` may not enter a tunnel now (ASLRB B8.61), or null. */
export function tunnelEnterIllegal(env: QueryEnv, units: PieceId[], side: SideId, to?: HexId, tunnelId?: string): string | null {
  if (env.state.phase !== 'MPh') return 'Tunnel movement may only be declared during the MPh (ASLRB B8.61)';
  if (side !== env.state.attacker) return 'Only the ATTACKER may enter a tunnel during the MPh (ASLRB B8.61)';
  if (moveState(env)) return 'Finish the current stack movement before entering a tunnel (ASLRB B8.61)';
  if (units.length === 0) return 'Select at least one Infantry unit to enter the tunnel';

  const unique = [...new Set(units)];
  if (unique.length !== units.length) return 'Duplicate unit in tunnel stack';

  let fromLoc: LocId | null = null;
  for (const id of unique) {
    const p = env.state.pieces[id];
    if (!p || p.loc.kind !== 'hex') return `${id} is not on the map`;
    if (p.side !== side) return `${id} does not belong to ${side}`;
    if (!isInfantry(env, p)) return 'Only Infantry may enter a tunnel (ASLRB B8.61)';
    if (!isGoodOrder(env, p)) return `${id} is not in Good Order (ASLRB B8.61)`;
    if (p.tags[T.moved] || p.tags[T.fire] || p.tags[T.firedSw]) {
      return `${id} has already moved or fired this turn (ASLRB B8.61)`;
    }
    if (gunHeldBy(env, id)) return 'No Gun may enter a tunnel (ASLRB B8.61)';
    const ipc = env.query('unit.ipc', { unit: id }, 0);
    if (ppCarried(env, id) > ipc) return `${id} is portaging more than its IPC (ASLRB B8.61)`;
    const loc = locOf(env.state, p)!;
    if (fromLoc === null) fromLoc = loc;
    else if (loc !== fromLoc) return 'All units entering a tunnel together must start in the same Location (ASLRB B8.61)';
  }

  const parsed = parseLoc(fromLoc!);
  if (parsed.level !== 0 || (parsed.sub && parsed.sub !== 'pb')) {
    return 'Units must be in a ground-level or pillbox tunnel entrance Location to enter a tunnel (ASLRB B8.6, B8.61)';
  }

  const fromHex = hexOfLoc(fromLoc!);
  const found = findTunnelFrom(env, side, fromHex, to, tunnelId);
  if (!found) return `No recorded friendly tunnel entrance in ${fromHex} (ASLRB B8.6, B8.61)`;

  if (!tunnelStackFits(env, found.destHex, side, unique)) {
    return 'A tunnel may never be overstacked (ASLRB B8.61)';
  }

  return null;
}

/** Why `units` of `side` may not emerge from a tunnel in the APh (ASLRB B8.61), or null. */
export function tunnelEmergeIllegal(env: QueryEnv, units: PieceId[], side: SideId): string | null {
  if (env.state.phase !== 'APh') return 'Units may only emerge from a tunnel during the APh (ASLRB B8.61)';
  if (side !== env.state.attacker) return 'Only the ATTACKER may emerge from a tunnel during the APh (ASLRB B8.61)';
  if (units.length === 0) return 'Select at least one unit to emerge from the tunnel';

  const unique = [...new Set(units)];
  if (unique.length !== units.length) return 'Duplicate unit in emerging tunnel stack';

  let loc: LocId | null = null;
  for (const id of unique) {
    const p = env.state.pieces[id];
    if (!p || p.loc.kind !== 'hex') return `${id} is not on the map`;
    if (p.side !== side) return `${id} does not belong to ${side}`;
    if (!isInfantry(env, p)) return `${id} must be Infantry to emerge from a tunnel (ASLRB B8.61)`;
    if (p.tags[T.advancedInto]) return `${id} has already advanced this APh`;
    const at = locOf(env.state, p);
    if (!at || !isTunnelLoc(at)) return `${id} is not in a tunnel`;
    if (loc === null) loc = at;
    else if (at !== loc) return 'All emerging units must be in the same tunnel Location';
  }

  return null;
}

function setTunnelState(ctx: Ctx, next: TunnelState) {
  ctx.emit('asl.tunnel.state', { state: next });
}

function pruneUnitsFromTunnel(ctx: Ctx, ids: PieceId[]) {
  const st = tunnelState(ctx);
  let changed = false;
  const transit: Record<LocId, TunnelTransitRecord> = { ...st.transit };
  for (const [loc, rec] of Object.entries(transit)) {
    const kept = rec.units.filter((u) => !ids.includes(u));
    if (kept.length !== rec.units.length) {
      changed = true;
      if (kept.length === 0) delete transit[loc];
      else transit[loc] = { ...rec, units: kept };
    }
  }
  if (changed) setTunnelState(ctx, { ...st, transit });
}

// ================================================================================================
// Narrow Streets (ASLRB B31)
// ================================================================================================

function encodeNarrowStreetTag(pair: [HexId, HexId]): string {
  return `${pair[0]}|${pair[1]}`;
}

function parseNarrowStreetTag(raw: unknown): [HexId, HexId] | null {
  if (typeof raw !== 'string') return null;
  const idx = raw.indexOf('|');
  if (idx <= 0 || idx >= raw.length - 1) return null;
  return [raw.slice(0, idx), raw.slice(idx + 1)];
}

/**
 * True if the hexside between `a` and `b` is a Narrow Street (ASLRB B31.1).
 * Recognizes all three map representations symmetrically:
 * - `map.hexside(a, b)` containing `{ kind: 'narrow-street' }`
 * - `hex.features` containing `'narrow-street:<neighborHex>'` (or `'narrow-street'` on both adjacent hexes)
 * - `hex.hexsides[dir] === 'narrow-street'` (where `dir = sideToward(map, a, b)`)
 */
export function isNarrowStreet(env: QueryEnv, a: HexId | null | undefined, b: HexId | null | undefined): boolean {
  if (!a || !b || a === b) return false;
  const map = statics(env).map;
  const ha = map.hex(a);
  const hb = map.hex(b);
  if (!ha || !hb || map.distance(a, b) !== 1) return false;
  if (map.hexside?.(a, b)?.some((h) => (h.kind as string) === 'narrow-street')) return true;
  if (map.hexside?.(b, a)?.some((h) => (h.kind as string) === 'narrow-street')) return true;
  if (ha.features.includes(`narrow-street:${b}`)) return true;
  if (hb.features.includes(`narrow-street:${a}`)) return true;
  if (ha.features.includes('narrow-street') && hb.features.includes('narrow-street')) return true;
  const sideAB = sideToward(map, a, b);
  if (sideAB !== null && (ha as HexWithHexsides).hexsides?.[sideAB] === 'narrow-street') return true;
  const sideBA = sideToward(map, b, a);
  if (sideBA !== null && (hb as HexWithHexsides).hexsides?.[sideBA] === 'narrow-street') return true;
  return false;
}

/** All adjacent hexes sharing a Narrow Street hexside with `hex`. */
export function narrowStreetNeighbors(env: QueryEnv, hex: HexId): HexId[] {
  const map = statics(env).map;
  if (!map.hex(hex)) return [];
  return map.neighbors(hex).filter((n) => isNarrowStreet(env, hex, n)).sort();
}

/**
 * Identify the Narrow Street hexside `[ha, hb]` used by a step from `from` to `to`, or null if none.
 * Matches both direct steps across/along `(from, to)` and Bypass-style entry from a vertex hex `from`
 * adjacent to both `to` and a Narrow Street neighbor `nb` of `to`.
 */
export function narrowStreetForStep(env: QueryEnv, from: HexId | null | undefined, to: HexId): [HexId, HexId] | null {
  if (!from) return null;
  const map = statics(env).map;
  if (isNarrowStreet(env, from, to)) return [from, to];
  for (const nb of narrowStreetNeighbors(env, to)) {
    if (map.distance(from, nb) === 1) return [to, nb];
  }
  return null;
}

/**
 * Whether Narrow Street hexside `(a, b)` is blocked by Rubble, Blaze, or a wreck/bogged/other vehicle
 * (ASLRB B31.126). Returns the block reason, or null if clear.
 */
export function narrowStreetBlocked(env: QueryEnv, a: HexId, b: HexId, excludeVehicle?: PieceId): string | null {
  for (const h of [a, b]) {
    if (isRubbledHex(env, h)) return `Narrow Street (${a}-${b}) is blocked by Rubble in ${h} (ASLRB B31.126)`;
    if (blazeAt(env, h)) return `Narrow Street (${a}-${b}) is blocked by a Blaze in ${h} (ASLRB B31.126)`;
    for (const v of vehiclesInHex(env, h)) {
      if (v.id === excludeVehicle) continue;
      if (isWreck(v)) return `Narrow Street (${a}-${b}) is blocked by a wreck in ${h} (ASLRB B31.126)`;
      if (isBogged(v) || isImmobile(v)) return `Narrow Street (${a}-${b}) is blocked by a bogged/immobile vehicle in ${h} (ASLRB B31.126)`;
      const ns = parseNarrowStreetTag(v.tags[NARROW_STREET_TAG]);
      if (ns && ((ns[0] === a && ns[1] === b) || (ns[0] === b && ns[1] === a))) {
        return `Narrow Street (${a}-${b}) is blocked by another vehicle on the street (ASLRB B31.126)`;
      }
    }
  }
  return null;
}

const isFlankingBuilding = (env: QueryEnv, hex: HexId): boolean =>
  !isRubbledHex(env, hex) && (isBuildingLoc(env, hex) || terrainOf(env, hex).id.startsWith('building'));

/** Resolve the active Narrow Street pair `[ha, hb]` for a unit or target Location, if any. */
function narrowStreetPairAt(env: QueryEnv, target: LocId): [HexId, HexId] | null {
  if (!isGroundLoc(target)) return null;
  const hex = hexOfLoc(target);
  const map = statics(env).map;

  // 1. Active moving stack in Bypass along a Narrow Street hexside
  const ms = moveState(env);
  if (ms && ms.hex === hex && ms.bypass) {
    for (const k of ms.bypass.sides) {
      const nb = acrossSide(map, hex, k);
      if (nb && isNarrowStreet(env, hex, nb)) return [hex, nb];
    }
  }

  // 2. Unit at `target` explicitly tagged on a Narrow Street (e.g. vehicle moving/stopped on Narrow Street)
  for (const p of Object.values(env.state.pieces)) {
    if (p.loc.kind !== 'hex' || locOf(env.state, p) !== target) continue;
    const ns = parseNarrowStreetTag(p.tags[NARROW_STREET_TAG]);
    if (ns && isNarrowStreet(env, ns[0], ns[1])) return ns;
  }

  // 3. Hex itself has a Narrow Street hexside
  const nbs = narrowStreetNeighbors(env, hex);
  if (nbs.length > 0) {
    const withBldg = nbs.find((nb) => isFlankingBuilding(env, hex) || isFlankingBuilding(env, nb));
    return [hex, withBldg ?? nbs[0]!];
  }

  return null;
}

/**
 * Flanking building TEM DRM for fire against a target on a Narrow Street (ASLRB B31.12 / B31.13).
 * Returns `+1` when the target is on a Narrow Street flanked by at least one building hex, else `0`.
 */
export function narrowStreetFireDrm(env: QueryEnv, target: LocId): number {
  const pair = narrowStreetPairAt(env, target);
  if (!pair) return 0;
  return isFlankingBuilding(env, pair[0]) || isFlankingBuilding(env, pair[1]) ? 1 : 0;
}

/** Whether `target` currently has a unit actively positioned on a Narrow Street (vehicle tag or Infantry in Narrow Street Bypass). */
function targetOnNarrowStreet(env: QueryEnv, target: LocId): [HexId, HexId] | null {
  if (!isGroundLoc(target)) return null;
  const hex = hexOfLoc(target);
  const map = statics(env).map;

  const ms = moveState(env);
  if (ms && ms.hex === hex) {
    if (ms.bypass) {
      for (const k of ms.bypass.sides) {
        const nb = acrossSide(map, hex, k);
        if (nb && isNarrowStreet(env, hex, nb)) return [hex, nb];
      }
    }
    if (ms.vehicle) {
      const ns = narrowStreetForStep(env, ms.from, hex);
      if (ns) return ns;
    }
  }

  for (const p of Object.values(env.state.pieces)) {
    if (p.loc.kind !== 'hex' || locOf(env.state, p) !== target) continue;
    const ns = parseNarrowStreetTag(p.tags[NARROW_STREET_TAG]);
    if (ns && isNarrowStreet(env, ns[0], ns[1])) return ns;
  }

  return null;
}

/** Narrow Street road-rate MP cost for a vehicle (ASLRB B31.11: road rate +1 for SMOKE in either hex). */
function narrowStreetVehicleCost(env: QueryEnv, p: Piece, ha: HexId, hb: HexId): number {
  const base = isCe(p) ? 0.5 : 1;
  const smoke = smokeIn(env, ha) || smokeIn(env, hb) ? 1 : 0;
  return base + smoke;
}

/**
 * Whether Infantry `attackerId` qualifies for Street Fighting (`-1` CC DRM) against vehicle `vehicleId`
 * on a Narrow Street (ASLRB B31.132, A11.8): the vehicle is on a Narrow Street hexside `[ha, hb]`
 * and the attacker occupies (or advanced from) the ground level of a building in `ha` or `hb`.
 */
export function narrowStreetFightingEligible(env: QueryEnv, attackerId: PieceId, vehicleId: PieceId): boolean {
  const att = env.state.pieces[attackerId];
  const veh = env.state.pieces[vehicleId];
  if (!att || !veh || att.side === veh.side) return false;
  if (!isInfantry(env, att) || !vehicle(env, veh) || isWreck(veh)) return false;
  const vLoc = locOf(env.state, veh);
  if (!vLoc || !isGroundLoc(vLoc)) return false;
  const vHex = hexOfLoc(vLoc);

  const nsTag = parseNarrowStreetTag(veh.tags[NARROW_STREET_TAG]);
  const pairs: [HexId, HexId][] = nsTag && isNarrowStreet(env, nsTag[0], nsTag[1])
    ? [nsTag]
    : narrowStreetNeighbors(env, vHex).map((nb) => [vHex, nb] as [HexId, HexId]);
  if (pairs.length === 0) return false;

  const from = streetFromOf(att) ?? locOf(env.state, att);
  if (!from || !isGroundLoc(from)) return false;
  const fromHex = hexOfLoc(from);
  return pairs.some(([ha, hb]) => (fromHex === ha || fromHex === hb) && isFlankingBuilding(env, fromHex));
}

// ================================================================================================
// Rule Module
// ================================================================================================

export const aslTunnelsAndStreetsModule: RuleModule = {
  id: 'asl.tunnelsAndStreets',
  ref: 'ASLRB B8.6, B31',
  summary: 'Full ASL Tunnels (secret setup recording, underground MPh transit immune to fire/LOS, mandatory concealed APh emergence) and Narrow Streets (hexside VBM at road rate, +1 flanking building TEM, rubble/blaze/wreck blocking, Street Fighting CC).',
  requires: ['asl.locations', 'asl.rubble', 'asl.fire', 'asl.encirclement', 'asl.overstacking', 'asl.fortifications', 'asl.street', 'asl.bypass', 'sk1.movement', 'sk1.fire', 'sk1.morale', 'sk1.advance', 'sk1.cc'],
  install(r) {
    // ---------------------------------------------------------------- Tunnel Events
    r.event<{ state: TunnelState }>({
      type: 'asl.tunnel.state',
      apply(d, p) {
        d.ext[TUNNEL_EXT] = p.state;
      },
    });
    r.event<{ id: string; a: HexId; b: HexId; side: SideId }>({ type: 'asl.tunnel.recorded', apply() {} });
    r.event<{ tunnelId: string; units: PieceId[]; from: HexId; to: HexId; fromEncircled: boolean }>({ type: 'asl.tunnel.entered', apply() {} });
    r.event<{ units: PieceId[]; hex: HexId; fromEncircled: boolean; eliminated: boolean }>({ type: 'asl.tunnel.emerged', apply() {} });

    // ---------------------------------------------------------------- Tunnel Locations, Height, Adjacency, LOS, Immunity (B8.6)
    r.contribute({
      id: 'asl.tunnels.locations',
      query: 'hex.locations',
      ref: 'ASLRB B8.6, B8.61',
      apply(v, { hex }, env) {
        const tLoc = tunnelLoc(hex);
        const st = tunnelState(env);
        const active = !!st.transit[tLoc] || st.tunnels.some((t) => t.a === hex || t.b === hex);
        if (!active) return v;
        return v.includes(tLoc) ? v : [...v, tLoc];
      },
    });

    r.contribute({
      id: 'asl.tunnels.height',
      query: 'loc.height',
      ref: 'ASLRB B8.6',
      apply(v, { loc }, env) {
        if (!isTunnelLoc(loc)) return v;
        return (statics(env).map.hex(hexOfLoc(loc))?.elevation ?? 0) - 1;
      },
    });

    r.contribute({
      id: 'asl.tunnels.adjacent',
      query: 'loc.adjacent',
      ref: 'ASLRB B8.6',
      layer: 50,
      apply(v, { loc }) {
        return isTunnelLoc(loc) ? [] : v;
      },
    });

    r.contribute({
      id: 'asl.tunnels.los',
      query: 'los.trace',
      ref: 'ASLRB B8.6',
      layer: 900,
      apply(v, { from, to }) {
        if (!isTunnelLoc(from) && !isTunnelLoc(to)) return v;
        if (from === to) return { ...v, clear: true, hindrance: 0, parts: [] };
        return { ...v, clear: false, hindrance: 0, parts: [], blockedBy: 'No LOS to or from a tunnel (ASLRB B8.6)' };
      },
    });

    r.contribute({
      id: 'asl.tunnels.fire-illegal',
      query: 'fire.illegal',
      ref: 'ASLRB B8.6',
      apply(v, { decl }, env) {
        if (v) return v;
        if (isTunnelLoc(decl.target)) return 'A unit in a tunnel is never subject to any form of attack (ASLRB B8.6)';
        for (const id of [...decl.units, ...decl.sw]) {
          const p = env.state.pieces[id];
          if (!p) continue;
          const loc = locOf(env.state, p);
          if (loc && isTunnelLoc(loc)) return 'A unit in a tunnel has no LOS and cannot fire (ASLRB B8.6)';
        }
        return null;
      },
    });

    r.contribute({
      id: 'asl.tunnels.ordnance-illegal',
      query: 'ordnance.illegal',
      ref: 'ASLRB B8.6',
      apply(v, { shot }, env) {
        if (v) return v;
        if (isTunnelLoc(shot.target)) return 'A unit in a tunnel is never subject to any form of attack (ASLRB B8.6)';
        const w = env.state.pieces[shot.weapon];
        const from = w ? locOf(env.state, w) : null;
        if (from && isTunnelLoc(from)) return 'Ordnance cannot fire from a tunnel (ASLRB B8.6)';
        return null;
      },
    });

    r.contribute({
      id: 'asl.tunnels.move-step-illegal',
      query: 'move.stepIllegal',
      ref: 'ASLRB B8.61',
      apply(v, { ms, to }) {
        if (v) return v;
        const from = moveLoc(ms);
        if (isTunnelLoc(to) || (from && isTunnelLoc(from))) {
          return 'Use tunnel.enter / tunnel.emerge to move through a tunnel (ASLRB B8.61)';
        }
        return null;
      },
    });

    r.contribute({
      id: 'asl.tunnels.advance-illegal',
      query: 'advance.illegal',
      ref: 'ASLRB B8.61',
      apply(v, { units, to }, env) {
        if (v) return v;
        const from = units[0] ? locOf(env.state, pieceOf(env, units[0])) : null;
        if (isTunnelLoc(to) || (from && isTunnelLoc(from))) {
          return 'Use tunnel.emerge to emerge from a tunnel during the APh (ASLRB B8.61)';
        }
        return null;
      },
    });

    r.contribute({
      id: 'asl.tunnels.rout-illegal',
      query: 'rout.stepIllegal',
      ref: 'ASLRB B8.62',
      apply: (v, { to }) => (v ? v : isTunnelLoc(to) ? 'Use tunnel movement to enter a tunnel (ASLRB B8.6)' : null),
    });

    // B8.61: Units in a tunnel MUST emerge during the subsequent APh.
    r.contribute({
      id: 'asl.tunnels.aph-must-emerge',
      query: 'phase.endBlocked',
      ref: 'ASLRB B8.61',
      apply(v, _c, env) {
        if (v || env.state.phase !== 'APh') return v;
        const st = tunnelState(env);
        for (const [loc, rec] of Object.entries(st.transit)) {
          if (rec.side !== env.state.attacker) continue;
          const live = personnelAt(env, loc, rec.side);
          if (live.length > 0) return `Units in tunnel at ${hexOfLoc(loc)} must emerge during the APh (ASLRB B8.61)`;
        }
        return null;
      },
    });

    r.on<{ id: PieceId }>({
      id: 'asl.tunnels.prune-eliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        pruneUnitsFromTunnel(ctx, [ev.payload.id]);
      },
    });

    // ---------------------------------------------------------------- Tunnel Actions
    r.action<TunnelRecordAction>({
      type: 'tunnel.record',
      decisionKinds: [SETUP_DECISION, PHASE_DECISION],
      validate: (env, a) => recordTunnelIllegal(env, a.a, a.b, a.side),
      resolve(ctx, a) {
        const st = tunnelState(ctx);
        const id = `tunnel:${st.tunnels.length + 1}`;
        const rec: TunnelRecord = { id, a: a.a, b: a.b, side: a.side };
        setTunnelState(ctx, { ...st, tunnels: [...st.tunnels, rec] });
        ctx.emit('asl.tunnel.recorded', { id, a: a.a, b: a.b, side: a.side });
      },
    });

    r.action<TunnelEnterAction>({
      type: 'tunnel.enter',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => tunnelEnterIllegal(env, a.units, a.side, a.to, a.tunnelId),
      resolve(ctx, a) {
        const sorted = [...a.units].sort();
        const first = pieceOf(ctx, sorted[0]!);
        const fromLoc = locOf(ctx.state, first)!;
        const fromHex = hexOfLoc(fromLoc);
        const found = findTunnelFrom(ctx, a.side, fromHex, a.to, a.tunnelId)!;
        const destHex = found.destHex;
        const toLoc = tunnelLoc(destHex);
        const fromEncircled = sorted.some((id) => isEncircled(ctx, id));

        for (const id of sorted) {
          ctx.emit('piece.moved', { id, loc: locationAt(toLoc) });
          setTags(ctx, id, { [T.moved]: true, tunnelConcealed: true });
        }

        const prev = tunnelState(ctx);
        const existing = prev.transit[toLoc];
        const mergedUnits = existing ? [...new Set([...existing.units, ...sorted])].sort() : sorted;
        const transit: Record<LocId, TunnelTransitRecord> = {
          ...prev.transit,
          [toLoc]: {
            tunnelId: found.tunnel.id,
            units: mergedUnits,
            side: a.side,
            fromHex,
            toHex: destHex,
            fromEncircled: fromEncircled || !!existing?.fromEncircled,
          },
        };
        const tunnels = prev.tunnels.map((t) => (t.id === found.tunnel.id ? { ...t, revealed: true } : t));
        setTunnelState(ctx, { tunnels, transit });
        ctx.emit('asl.tunnel.entered', { tunnelId: found.tunnel.id, units: sorted, from: fromHex, to: destHex, fromEncircled });
      },
    });

    r.action<TunnelEmergeAction>({
      type: 'tunnel.emerge',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        const side = d.owner;
        if (env.state.phase !== 'APh' || side !== env.state.attacker) return [];
        const out: { type: 'tunnel.emerge'; units: PieceId[] }[] = [];
        for (const [loc, rec] of Object.entries(tunnelState(env).transit).sort()) {
          if (rec.side !== side) continue;
          const live = personnelAt(env, loc, side).filter((p) => !p.tags[T.advancedInto]).sort(byId).map((p) => p.id);
          if (live.length && !tunnelEmergeIllegal(env, live, side)) out.push({ type: 'tunnel.emerge', units: live });
        }
        return out;
      },
      validate: (env, a) => tunnelEmergeIllegal(env, a.units, a.side),
      resolve(ctx, a) {
        const sorted = [...a.units].sort();
        const fromLoc = locOf(ctx.state, pieceOf(ctx, sorted[0]!))!;
        const destHex = hexOfLoc(fromLoc);
        const rec = tunnelState(ctx).transit[fromLoc];
        const fromEncircled = !!rec?.fromEncircled;
        const enemy = otherSide(ctx.state, a.side);
        const pb = pillboxAt(ctx, destHex);
        const enemyInPb = !!pb && personnelAt(ctx, pillboxLoc(destHex), enemy).length > 0;

        if (enemyInPb) {
          for (const id of sorted) {
            eliminate(ctx, id, 'emerged from tunnel into an enemy-occupied pillbox (ASLRB B8.61)');
          }
          pruneUnitsFromTunnel(ctx, sorted);
          ctx.emit('asl.tunnel.emerged', { units: sorted, hex: destHex, fromEncircled, eliminated: true });
          return;
        }

        // Emerge into the pillbox Location if the entrance is a pillbox in non-building/woods/brush terrain, else ground level.
        const destLoc =
          pb && !isBuildingLoc(ctx, destHex) && !['woods', 'brush'].includes(terrainOf(ctx, destHex).id)
            ? pillboxLoc(destHex)
            : destHex;

        for (const id of sorted) {
          ctx.emit('piece.moved', { id, loc: locationAt(destLoc) });
          setTags(ctx, id, {
            tunnelConcealed: null,
            [T4.concealed]: true,
            [T.advancedInto]: destLoc,
            ...(fromEncircled ? { [T.pinned]: true, [T.pinnedThisTurn]: true, [T.cx]: true } : {}),
          });
        }
        pruneUnitsFromTunnel(ctx, sorted);
        ctx.emit('asl.tunnel.emerged', { units: sorted, hex: destHex, fromEncircled, eliminated: false });
      },
    });

    // ---------------------------------------------------------------- Narrow Streets: Vehicle & Infantry Movement (B31.11, B31.126)
    r.contribute({
      id: 'asl.narrowStreet.vehicle.cost',
      query: 'move.stepCost',
      layer: 20,
      ref: 'ASLRB B31.11',
      when: ({ ms, to }, env) => !!ms.vehicle && narrowStreetForStep(env, ms.hex ?? ms.off ?? null, hexOfLoc(to)) !== null,
      apply(_v, { ms, to }, env) {
        const p = pieceOf(env, ms.units[0]!);
        const [ha, hb] = narrowStreetForStep(env, ms.hex ?? ms.off ?? null, hexOfLoc(to))!;
        return narrowStreetVehicleCost(env, p, ha, hb);
      },
    });

    r.contribute({
      id: 'asl.narrowStreet.vehicle.illegal',
      query: 'vehicle.stepIllegal',
      layer: 20,
      ref: 'ASLRB B31.11, B31.126',
      apply(v, { ms, to }, env) {
        const from = ms.hex ?? ms.off ?? null;
        const ns = narrowStreetForStep(env, from, to);
        if (!ns) return v;
        const p = pieceOf(env, ms.units[0]!);
        const blocked = narrowStreetBlocked(env, ns[0], ns[1], p.id);
        if (blocked) return blocked;
        if (!v) return null;

        // Re-evaluate vehicle step legality for Narrow Street Bypass (allows CE AFV / Armored Car along a building's Narrow Street).
        const vm = ms.vehicle;
        if (!vm?.started) return v;
        if (isBogged(p)) return v;
        const map = statics(env).map;
        const fromHex = from ? hexOfLoc(from) : null;
        const toHexId = hexOfLoc(to);
        const atHex = fromHex ? (map.hex(fromHex) ?? map.offboardHex(fromHex)) : null;
        const toHex = map.hex(toHexId);
        if (atHex && toHex) {
          const front = arcNeighbours(atHex.cube, moverVca(env, p));
          if (!front.some((c) => cubeEquals(c, toHex.cube))) return v;
        }
        const d = moverDef(env, p);
        if (!d) return v;
        const cost = narrowStreetVehicleCost(env, p, ns[0], ns[1]);
        const left = moveInternals.remaining(ms, p.id);
        if (cost > left) return `Entering Narrow Street costs ${cost} MP (${left} left)`;
        return null;
      },
    });

    r.contribute({
      id: 'asl.narrowStreet.vehicle.no-bog',
      query: 'vehicle.bogIn',
      layer: 20,
      ref: 'ASLRB B31.11',
      when: ({ hex }, env) => {
        const ms = moveState(env);
        return !!ms?.vehicle && narrowStreetForStep(env, ms.from, hex) !== null;
      },
      apply: () => false,
    });

    r.procedure<MoveEnteredFn>(MOVE_ENTERED, (next) => (ctx, ms) => {
      next?.(ctx, ms);
      if (!ms.vehicle || !ms.hex) return;
      const p = pieceOf(ctx, ms.units[0]!);
      const ns = narrowStreetForStep(ctx, ms.from, hexOfLoc(ms.hex));
      if (ns) setTags(ctx, p.id, { [NARROW_STREET_TAG]: encodeNarrowStreetTag(ns) });
      else if (p.tags[NARROW_STREET_TAG]) setTags(ctx, p.id, { [NARROW_STREET_TAG]: null });
    });

    r.contribute({
      id: 'asl.narrowStreet.bypass-blocked',
      query: 'move.bypassIllegal',
      layer: 20,
      ref: 'ASLRB B31.126',
      apply(v, { to, bypass }, env) {
        if (v || !bypass) return v;
        const hex = hexOfLoc(to);
        for (const nb of bypass) {
          if (isNarrowStreet(env, hex, nb)) {
            const blocked = narrowStreetBlocked(env, hex, nb);
            if (blocked) return blocked;
          }
        }
        return null;
      },
    });

    // ---------------------------------------------------------------- Narrow Streets: Fire TEM & FFMO (B31.12, B31.13)
    r.suppress<'fire.drm'>({
      id: 'asl.narrowStreet.no-bypass-ffmo',
      query: 'fire.drm',
      target: 'asl.bypass.ffmo',
      ref: 'ASLRB B31.12',
      when: ({ attack }, env) => {
        const ns = targetOnNarrowStreet(env, attack.target);
        return !!ns && (isFlankingBuilding(env, ns[0]) || isFlankingBuilding(env, ns[1]));
      },
    });

    r.contribute({
      id: 'asl.narrowStreet.fire-tem',
      query: 'fire.drm',
      ref: 'ASLRB B31.12, B31.13',
      label: '+1 Narrow Street flanking building TEM',
      when: ({ attack }, env) => {
        if (attack.residual || attack.ordnance?.indirect) return false;
        const ns = targetOnNarrowStreet(env, attack.target);
        return !!ns && (isFlankingBuilding(env, ns[0]) || isFlankingBuilding(env, ns[1]));
      },
      apply: (v) => v + 1,
    });

    // ---------------------------------------------------------------- Narrow Streets: Street Fighting CC (B31.132, A11.8)
    r.procedure<AdvanceEnterFn>(AP.enter, (next) => (ctx, a: AdvanceAction) => {
      const from = new Map(a.units.map((u) => [u, ctx.state.pieces[u] ? locOf(ctx.state, pieceOf(ctx, u)) : null]));
      next?.(ctx, a);
      if (!isGroundLoc(a.to)) return;
      const toHex = hexOfLoc(a.to);
      const enemy = otherSide(ctx.state, a.side);
      const enemyVehs = vehiclesInHex(ctx, toHex).filter((v) => v.side === enemy && !isWreck(v));
      if (enemyVehs.length === 0) return;

      for (const u of [...a.units].sort()) {
        const f = from.get(u);
        const p = ctx.state.pieces[u];
        if (!f || !p || locOf(ctx.state, p) !== a.to || !isGroundLoc(f)) continue;
        if (streetFromOf(p)) continue; // Already marked by aslStreetFightingModule
        const fHex = hexOfLoc(f);
        if (!isFlankingBuilding(ctx, fHex)) continue;
        const qualifies = enemyVehs.some((veh) => {
          const ns = parseNarrowStreetTag(veh.tags[NARROW_STREET_TAG]);
          if (ns && isNarrowStreet(ctx, ns[0], ns[1])) return fHex === ns[0] || fHex === ns[1];
          return isNarrowStreet(ctx, fHex, toHex);
        });
        if (qualifies) setTags(ctx, u, { [STREET_FROM]: f });
      }
    });

    r.contribute({
      id: 'asl.narrowStreet.cc-street-fighting',
      query: 'cc.drm',
      ref: 'ASLRB B31.132, A11.8',
      label: '-1 Street Fighting (Narrow Street)',
      when: ({ attackers, targets }, env) =>
        targets.length === 1 &&
        !!env.state.pieces[targets[0]!] &&
        isVehicleDef(defOf(env, pieceOf(env, targets[0]!))) &&
        attackers.some((u) => !streetFromOf(env.state.pieces[u]) && narrowStreetFightingEligible(env, u, targets[0]!)),
      apply: (v) => v - 1,
    });
  },
};
