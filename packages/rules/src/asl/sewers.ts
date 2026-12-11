import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, isVehicleDef, otherSide, personnelAt, statics, vehiclesAt } from '../common/pieces';
import { hexOfLoc, isGroundLoc, locId, locOf, locationAt, parseLoc, type LocId } from '../common/location';
import { noteOriginalDr } from '../common/dice';
import { PHASE_DECISION } from '../common/turn';
import { gunHeldBy, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc, sw, T } from '../sk1/status';
import { moveLoc, moveState, ppCarried } from '../sk1/movement';
import { eliminate } from '../sk1/morale';
import { hasLos } from '../sk1/known';
import { terrainOf } from '../sk1/terrain';
import { riverParams } from '../sk1/river';
import { blazeAt } from './fire';
import { isRubbled } from './rubble';
import { isEncircled } from './encirclement';
import { fortifiedEntryBarred } from './fortified';
import { stackingEquivalents } from './overstacking';
import { BERSERK } from './heatOfBattle';

/*
 * Sewer Movement (ASLRB B8.1–B8.5; full ASL only, enabled by scenario SSR `module: 'sewers'`).
 *
 * - B8.1 Manholes: a paved-road intersection with ≥ 3 road hexsides, Board 1's printed black-circle manhole `1AA5`, or any
 *   hex listed in `params.manholes`. Each Manhole hex holds a subterranean Sewer Location (`<hex>:sewer`, B8.2) one level
 *   below ground, adjacent only to adjacent Manhole hexes' Sewer Locations (and vertically to its Manhole Location when
 *   `discovered` this turn for fire/LOS).
 * - B8.2 / A5.6 Stacking: a Sewer Location holds at most one squad-equivalent plus up to 4 SMC and can never be overstacked.
 * - B8.4–B8.41 Sewer Movement: during the ATTACKER's MPh (with no move active), unmoved Good Order Infantry (within IPC, no
 *   Guns) may enter from a usable Manhole Location (if their side is granted Sewer Movement by SSR or accompanied by a Good
 *   Order leader who passes a 4TC) or move from a Sewer Location to a new Sewer Location ≤ 3 hexes away (not enemy-occupied,
 *   not rubbled, not through a Water Obstacle). A 1d6 Movement dr (+1 if currently `lost`): ≤ 5 moves the stack to `to:sewer`
 *   (all MF, marked `moved` and `sewerConcealed`, `lost = false`) and rolls Emergence; ≥ 6 marks the stack `lost` and lets
 *   the DEFENDER place it via `sewer.placeLost` before rolling Emergence (+1 lost DRM).
 * - B8.42 Sewer Emergence Chart: cumulative DRMs (-1 friendly in Manhole; -1 unoccupied building or non-building out of enemy
 *   LOS; +1 lost; +1 per enemy Good Order MMC in Manhole; +1 enemy non-dummy in adjacent Sewer). ≤ 4 `emerge` (may advance
 *   out via `sewer.emerge` in APh unless blocked by an enemy Fortified Building; pinned & CX if `fromEncircled`), 5–6 `stay`,
 *   ≥ 7 `discovered` (cannot emerge; DEFENDER may fire down in DFPh with PBF, -2 Hazardous Movement, 0 TEM; sewer units may
 *   fire back up in AFPh).
 * - B8.3 / B8.43–B8.45: no vehicles or ordnance fire into sewers; no Melee in a sewer; any unit that breaks or goes berserk
 *   in a Sewer Location is immediately eliminated; rubble/blaze on a Manhole hex makes it unusable (no entry/exit or Emergence
 *   dr, B8.5).
 */

export const SEWERS_MODULE = 'sewers';
export const SEWER_EXT = 'asl.sewers';
export const SEWER_LOST_DECISION = 'sewer.placeLost';

export interface SewersParams {
  /** Sides granted Sewer Movement by SSR (other sides need a leader to pass a 4TC, B8.4). */
  sides?: SideId[];
  /** Explicit manhole hexes in addition to paved-road 3+ way intersections (e.g. Board 1 black-circle hexes). */
  manholes?: HexId[];
  /** Scenario rule label (e.g. 'SSR 3'). */
  rule?: string;
}

export type EmergenceResult = 'emerge' | 'stay' | 'discovered';

export interface SewerStackRecord {
  units: PieceId[];
  side: SideId;
  hex: HexId;
  lost: boolean;
  emergence: EmergenceResult | null;
  fromEncircled?: boolean;
  movedThisMph?: boolean;
}

export interface PendingLostSewer {
  units: PieceId[];
  side: SideId;
  fromHex: HexId;
  fromSewer: boolean;
  fromEncircled: boolean;
  destinations: HexId[];
}

export interface SewerState {
  stacks: Record<LocId, SewerStackRecord>;
  pendingLost?: PendingLostSewer;
}

export type SewerEnterAction = Action & { type: 'sewer.enter'; units: PieceId[]; to?: HexId };
export type SewerPlaceLostAction = Action & { type: 'sewer.placeLost'; to: HexId };
export type SewerEmergeAction = Action & { type: 'sewer.emerge'; units: PieceId[] };

const EMPTY_STATE: SewerState = { stacks: {} };
const BOARD1_MANHOLES = new Set<HexId>(['1AA5']);
const WATER_TERRAINS = new Set(['water', 'river', 'canal', 'pond', 'lake', 'ocean', 'flooded']);

/** Read the scenario's `sewers` SSR parameters, or null when Sewer Movement is not in play. */
export const sewersParams = (env: QueryEnv): SewersParams | null => {
  const s = statics(env).scenario.ssr.find((r) => r.module === SEWERS_MODULE);
  return s ? ((s.params as unknown as SewersParams | undefined) ?? {}) : null;
};

/** Current sewer state from `state.ext[SEWER_EXT]`. */
export const sewerState = (env: QueryEnv): SewerState => (env.state.ext[SEWER_EXT] as SewerState | undefined) ?? EMPTY_STATE;

/** The Sewer Location id of a hex (`<hex>:sewer`). */
export const sewerLoc = (hex: HexId): LocId => locId(hex, 0, 'sewer');

/** Whether `loc` is a Sewer Location (ASLRB B8.2). */
export const isSewerLoc = (loc: LocId): boolean => parseLoc(loc).sub === 'sewer';

const isRubbledHex = (env: QueryEnv, hex: HexId): boolean => isRubbled(env, hex) || terrainOf(env, hex).id.startsWith('rubble');

const isWaterObstacle = (env: QueryEnv, hex: HexId): boolean => {
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  if (WATER_TERRAINS.has(h.terrain) || WATER_TERRAINS.has(terrainOf(env, hex).id)) return true;
  return riverParams(env).some((r) => r.hexes.includes(hex));
};

/**
 * Whether `hex` has a Manhole (ASLRB B8.1): requires the `sewers` SSR, and either an explicit entry in
 * `params.manholes`, a paved-road hex with ≥ 3 road-connected neighbours, or Board 1's canonical `1AA5`.
 */
export function isManholeHex(env: QueryEnv, hex: HexId): boolean {
  const params = sewersParams(env);
  if (!params) return false;
  const map = statics(env).map;
  const h = map.hex(hex);
  if (!h) return false;
  if (params.manholes?.includes(hex) || BOARD1_MANHOLES.has(hex)) return true;
  if (h.features.includes('road:paved')) {
    const roadNeighbors = map.neighbors(hex).filter((n) => map.roadHexside?.(hex, n));
    if (roadNeighbors.length >= 3) return true;
  }
  return false;
}

/** Whether `hex`'s Manhole is usable for entry, exit, or Emergence dr (ASLRB B8.1, B8.5: not rubbled or ablaze). */
export function manholeUsable(env: QueryEnv, hex: HexId): boolean {
  return isManholeHex(env, hex) && !isRubbledHex(env, hex) && !blazeAt(env, hex);
}

const isInfantry = (env: QueryEnv, p: Piece): boolean => !!mmc(env, p) || !!smc(env, p);
const isLeader = (env: QueryEnv, p: Piece): boolean => defOf(env, p).kind === 'leader';

/** Whether adding `units` of `side` to `sewerLoc(dest)` respects the B8.2 / A5.6 stacking limit (≤ 1 SE + ≤ 4 SMC). */
function sewerStackFits(env: QueryEnv, dest: HexId, side: SideId, units: PieceId[]): boolean {
  const existing = personnelAt(env, sewerLoc(dest), side);
  const incoming = units.map((u) => env.state.pieces[u]).filter((p): p is Piece => !!p);
  const byPiece = new Map<PieceId, Piece>();
  for (const p of [...existing, ...incoming]) byPiece.set(p.id, p);
  const combined = [...byPiece.values()];
  const smcs = combined.filter((p) => !!smc(env, p)).length;
  return smcs <= 4 && stackingEquivalents(env, combined) <= 1;
}

/**
 * Legal destination Manhole hexes reachable by Sewer Movement from `fromHex` (ASLRB B8.41):
 * - within 3 hexes without passing through a Water Obstacle
 * - if `fromSewer`, must be a new hex (`h !== fromHex`)
 * - not enemy-occupied in its Sewer Location, not rubbled, and within B8.2 stacking capacity.
 */
export function sewerDestinations(env: QueryEnv, fromHex: HexId, side: SideId, fromSewer: boolean, units: PieceId[] = []): HexId[] {
  if (!sewersParams(env)) return [];
  const map = statics(env).map;
  if (!map.hex(fromHex)) return [];
  const enemy = otherSide(env.state, side);

  // BFS up to distance 3 avoiding Water Obstacles.
  const dist = new Map<HexId, number>([[fromHex, 0]]);
  const queue: HexId[] = [fromHex];
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= 3) continue;
    for (const n of map.neighbors(cur)) {
      if (dist.has(n) || isWaterObstacle(env, n)) continue;
      dist.set(n, d + 1);
      queue.push(n);
    }
  }

  const out: HexId[] = [];
  for (const h of dist.keys()) {
    if (fromSewer && h === fromHex) continue;
    if (!isManholeHex(env, h)) continue;
    if (isRubbledHex(env, h)) continue;
    if (personnelAt(env, sewerLoc(h), enemy).length > 0) continue;
    if (units.length && !sewerStackFits(env, h, side, units)) continue;
    out.push(h);
  }
  return out.sort();
}

/**
 * Cumulative DRMs for the Sewer Emergence Chart (ASLRB B8.42).
 * Results: ≤ 4 `'emerge'`, 5–6 `'stay'`, ≥ 7 `'discovered'`.
 */
export function emergenceDrm(env: QueryEnv, hex: HexId, side: SideId, lost: boolean): { drm: number; explain: string[] } {
  const enemy = otherSide(env.state, side);
  const map = statics(env).map;
  let drm = 0;
  const explain: string[] = [];

  // -1 friendly unit(s) in Manhole Location
  const friendlyAbove = personnelAt(env, hex, side).length > 0 || vehiclesAt(env, hex, side, true).length > 0;
  if (friendlyAbove) {
    drm -= 1;
    explain.push('-1 friendly unit(s) in Manhole Location');
  }

  // -1 Manhole is in a building unoccupied by enemy, OR non-building out of enemy LOS
  const isBuilding = terrainOf(env, hex).id.startsWith('building') && !isRubbledHex(env, hex);
  if (isBuilding) {
    const enemyAbove = personnelAt(env, hex, enemy).length > 0 || vehiclesAt(env, hex, enemy, true).length > 0;
    if (!enemyAbove) {
      drm -= 1;
      explain.push('-1 Manhole in building unoccupied by enemy');
    }
  } else {
    const seenByEnemyUnit = Object.values(env.state.pieces).some((p) => {
      if (p.side !== enemy || p.loc.kind !== 'hex') return false;
      if (!isInfantry(env, p) && !isVehicleDef(defOf(env, p))) return false;
      if (isBroken(p)) return false;
      const loc = locOf(env.state, p);
      if (!loc || isSewerLoc(loc)) return false;
      return hasLos(env, loc, hex);
    });
    if (!seenByEnemyUnit) {
      drm -= 1;
      explain.push('-1 non-building Manhole out of enemy LOS');
    }
  }

  // +1 sewer stack is currently lost
  if (lost) {
    drm += 1;
    explain.push('+1 sewer stack is lost');
  }

  // +1 per enemy Good Order MMC in Manhole Location
  const enemyGoMmc = personnelAt(env, hex, enemy).filter((p) => !!mmc(env, p) && isGoodOrder(env, p)).length;
  if (enemyGoMmc > 0) {
    drm += enemyGoMmc;
    explain.push(`+${enemyGoMmc} enemy Good Order MMC in Manhole Location`);
  }

  // +1 enemy non-dummy unit(s) in adjacent Sewer Location
  const enemyAdjSewer = map
    .neighbors(hex)
    .some((n) => isManholeHex(env, n) && personnelAt(env, sewerLoc(n), enemy).some((p) => p.tags['dummy'] !== true));
  if (enemyAdjSewer) {
    drm += 1;
    explain.push('+1 enemy unit(s) in adjacent Sewer Location');
  }

  return { drm, explain };
}

/** Classify a Final Sewer Emergence dr (ASLRB B8.42). */
export function emergenceOutcome(finalDr: number): EmergenceResult {
  if (finalDr <= 4) return 'emerge';
  if (finalDr <= 6) return 'stay';
  return 'discovered';
}

/** Why `units` of `side` may not perform `sewer.enter` (to `to`) now (ASLRB B8.4, B8.41), or null. */
export function sewerEnterIllegal(env: QueryEnv, units: PieceId[], side: SideId, to?: HexId): string | null {
  const params = sewersParams(env);
  if (!params) return 'Sewer Movement is not in effect for this scenario (ASLRB B8.4)';
  if (env.state.phase !== 'MPh') return 'Sewer Movement may only be declared during the MPh (ASLRB B8.4)';
  if (side !== env.state.attacker) return 'Only the ATTACKER may conduct Sewer Movement (ASLRB B8.4)';
  if (moveState(env)) return 'Finish the current stack movement before entering a sewer (ASLRB B8.4)';
  if (sewerState(env).pendingLost) return 'A lost sewer stack is awaiting DEFENDER placement (ASLRB B8.41)';
  if (units.length === 0) return 'Select at least one Infantry unit for Sewer Movement';

  const unique = [...new Set(units)];
  if (unique.length !== units.length) return 'Duplicate unit in sewer stack';

  let fromLoc: LocId | null = null;
  for (const id of unique) {
    const p = env.state.pieces[id];
    if (!p || p.loc.kind !== 'hex') return `${id} is not on the map`;
    if (p.side !== side) return `${id} does not belong to ${side}`;
    if (!isInfantry(env, p)) return 'Only Infantry may use Sewer Movement (ASLRB B8.4)';
    if (!isGoodOrder(env, p)) return `${id} is not in Good Order (ASLRB B8.4)`;
    if (p.tags[T.moved] || p.tags[T.fire] || p.tags[T.firedSw]) return `${id} has already moved or fired this turn (ASLRB B8.4)`;
    if (gunHeldBy(env, id)) return 'No Gun may enter a Sewer (ASLRB B8.4)';
    const ipc = env.query('unit.ipc', { unit: id }, 0);
    if (ppCarried(env, id) > ipc) return `${id} is portaging more than its IPC (ASLRB B8.4)`;
    const loc = locOf(env.state, p)!;
    if (fromLoc === null) fromLoc = loc;
    else if (loc !== fromLoc) return 'All units using Sewer Movement together must start in the same Location (ASLRB B8.41)';
  }

  const fromHex = hexOfLoc(fromLoc!);
  const fromSewer = isSewerLoc(fromLoc!);

  if (!fromSewer) {
    if (!isGroundLoc(fromLoc!)) return 'Units must be at ground level in a Manhole Location to enter a Sewer (ASLRB B8.4)';
    if (!manholeUsable(env, fromHex)) return `${fromHex} does not have a usable Manhole (ASLRB B8.1, B8.5)`;
    const granted = !!params.sides?.includes(side);
    const hasLeader = unique.some((id) => isLeader(env, pieceOf(env, id)));
    if (!granted && !hasLeader) return 'Side lacks Sewer Movement SSR grant and has no Good Order leader to take a 4TC (ASLRB B8.4)';
    const dests = sewerDestinations(env, fromHex, side, false, unique);
    if (!to) return 'Choose a destination Sewer Location (ASLRB B8.41)';
    if (!dests.includes(to)) return `${to} is not a legal Sewer Movement destination from ${fromHex} (ASLRB B8.41)`;
    return null;
  }

  // Starting from a Sewer Location (B8.41): must move to a new Sewer Location ≤ 3 hexes away; if none exists, eliminated.
  const dests = sewerDestinations(env, fromHex, side, true, unique);
  if (dests.length === 0) return to ? `${to} is not a legal Sewer Movement destination (ASLRB B8.41)` : null;
  if (!to) return 'Choose a new destination Sewer Location ≤ 3 hexes away (ASLRB B8.41)';
  if (!dests.includes(to)) return `${to} is not a legal Sewer Movement destination from ${fromHex} (ASLRB B8.41)`;
  return null;
}

/** Why `units` of `side` may not emerge from a Sewer Location in the APh (ASLRB B8.42, B8.5, B23.922), or null. */
export function sewerEmergeIllegal(env: QueryEnv, units: PieceId[], side: SideId): string | null {
  if (!sewersParams(env)) return 'Sewer Movement is not in effect for this scenario (ASLRB B8.4)';
  if (env.state.phase !== 'APh') return 'Units may only emerge from a Sewer during the APh (ASLRB B8.42)';
  if (side !== env.state.attacker) return 'Only the ATTACKER may emerge from a Sewer during the APh (ASLRB B8.42)';
  if (units.length === 0) return 'Select at least one unit to emerge';

  let loc: LocId | null = null;
  for (const id of units) {
    const p = env.state.pieces[id];
    if (!p || p.loc.kind !== 'hex') return `${id} is not on the map`;
    if (p.side !== side) return `${id} does not belong to ${side}`;
    if (!isInfantry(env, p) || !isGoodOrder(env, p)) return `${id} must be Good Order Infantry to emerge (ASLRB B8.42)`;
    if (isPinned(p)) return `${id} is pinned and cannot emerge (ASLRB B8.42)`;
    if (p.tags[T.advancedInto]) return `${id} has already advanced this APh`;
    const at = locOf(env.state, p);
    if (!at || !isSewerLoc(at)) return `${id} is not in a Sewer Location`;
    if (loc === null) loc = at;
    else if (at !== loc) return 'All emerging units must be in the same Sewer Location';
  }

  const hex = hexOfLoc(loc!);
  if (!manholeUsable(env, hex)) return `Manhole in ${hex} is unusable (rubbled or ablaze, ASLRB B8.5)`;
  const rec = sewerState(env).stacks[loc!];
  if (!rec || rec.emergence !== 'emerge') return 'Sewer Emergence dr did not permit emerging this turn (ASLRB B8.42)';

  const fort = fortifiedEntryBarred(env, hex, side, [], false);
  if (fort) return fort;
  return null;
}

/** Whether vertical LOS/fire is open between `hex` and `sewerLoc(hex)` (discovered this turn, B8.2, B8.43). */
const isDiscoveredSewer = (env: QueryEnv, sewer: LocId): boolean => sewerState(env).stacks[sewer]?.emergence === 'discovered';

function setSewerState(ctx: Ctx, next: SewerState) {
  ctx.emit('asl.sewer.state', { state: next });
}

function pruneUnitsFromSewer(ctx: Ctx, ids: PieceId[]) {
  const st = sewerState(ctx);
  let changed = false;
  const stacks: Record<LocId, SewerStackRecord> = { ...st.stacks };
  for (const [loc, rec] of Object.entries(stacks)) {
    const kept = rec.units.filter((u) => !ids.includes(u));
    if (kept.length !== rec.units.length) {
      changed = true;
      if (kept.length === 0) delete stacks[loc];
      else stacks[loc] = { ...rec, units: kept };
    }
  }
  if (changed) setSewerState(ctx, { ...st, stacks });
}

function placeInSewerAndRollEmergence(
  ctx: Ctx,
  units: PieceId[],
  side: SideId,
  fromLoc: LocId,
  toHex: HexId,
  lost: boolean,
  fromEncircled: boolean,
) {
  const toLoc = sewerLoc(toHex);
  const sorted = [...units].sort();
  for (const id of sorted) {
    ctx.emit('piece.moved', { id, loc: locationAt(toLoc) });
    setTags(ctx, id, { [T.moved]: true, sewerConcealed: true });
  }

  let emergence: EmergenceResult | null = null;
  if (manholeUsable(ctx, toHex)) {
    const { drm, explain } = emergenceDrm(ctx, toHex, side, lost);
    const roll = ctx.roll(`Sewer Emergence dr in ${toHex}`, 1);
    const finalDr = roll.total + drm;
    emergence = emergenceOutcome(finalDr);
    ctx.emit('asl.sewer.emergence', { units: sorted, hex: toHex, dr: roll.total, drm, explain, final: finalDr, result: emergence });
  }

  const prev = sewerState(ctx);
  const stacks: Record<LocId, SewerStackRecord> = { ...prev.stacks };
  // Remove moving units from previous sewer stack record if they came from one.
  if (isSewerLoc(fromLoc) && stacks[fromLoc]) {
    const kept = stacks[fromLoc]!.units.filter((u) => !sorted.includes(u));
    if (kept.length === 0) delete stacks[fromLoc];
    else stacks[fromLoc] = { ...stacks[fromLoc]!, units: kept };
  }
  const existing = stacks[toLoc];
  const mergedUnits = existing ? [...new Set([...existing.units, ...sorted])].sort() : sorted;
  stacks[toLoc] = {
    units: mergedUnits,
    side,
    hex: toHex,
    lost,
    emergence,
    ...(fromEncircled || existing?.fromEncircled ? { fromEncircled: true } : {}),
    movedThisMph: true,
  };
  const next: SewerState = { stacks };
  setSewerState(ctx, next);
}

/** Marker SSR module for Sewer Movement (`module: 'sewers'`); core rules live in `aslSewersModule`. */
export const sewersSsrModule: RuleModule = {
  id: 'ssr.sewers',
  ref: 'B8.4',
  summary: 'Enables Full ASL Sewer Movement (ASLRB B8.1–B8.5) for scenarios with the sewers SSR.',
  requires: ['asl.sewers'],
  install() {},
};

/** Full ASL Sewer Movement (ASLRB B8.1–B8.5): activates whenever the scenario has `module: 'sewers'` in its SSRs. */
export const aslSewersModule: RuleModule = {
  id: 'asl.sewers',
  ref: 'B8.4',
  summary: 'Manhole & Sewer Locations, Sewer Movement & Emergence Chart, underground LOS/fire, no Melee, and broken/berserk elimination (ASLRB B8.1–B8.5).',
  requires: ['asl.locations', 'asl.rubble', 'asl.fire', 'asl.fortified', 'asl.encirclement', 'asl.overstacking', 'sk1.movement', 'sk1.fire', 'sk1.morale', 'sk1.cc'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<{ state: SewerState }>({
      type: 'asl.sewer.state',
      apply(d, p) {
        d.ext[SEWER_EXT] = p.state;
      },
    });
    r.event<{ leader: PieceId; units: PieceId[]; hex: HexId; dr: number; passed: boolean }>({ type: 'asl.sewer.tc', apply() {} });
    r.event<{ units: PieceId[]; from: HexId; to: HexId; dr: number; drm: number; final: number; lost: boolean }>({ type: 'asl.sewer.moveDr', apply() {} });
    r.event<{ units: PieceId[]; hex: HexId; dr: number; drm: number; explain: string[]; final: number; result: EmergenceResult }>({ type: 'asl.sewer.emergence', apply() {} });
    r.event<{ units: PieceId[]; hex: HexId; fromEncircled: boolean }>({ type: 'asl.sewer.emerged', apply() {} });

    // ---------------------------------------------------------------- Locations, height, adjacency, stacking, terrain (B8.1, B8.2)
    r.contribute({
      id: 'asl.sewers.locations',
      query: 'hex.locations',
      ref: 'ASLRB B8.1, B8.2',
      apply(v, { hex }, env) {
        if (!sewersParams(env) || !isManholeHex(env, hex)) return v;
        const loc = sewerLoc(hex);
        return v.includes(loc) ? v : [...v, loc];
      },
    });

    r.contribute({
      id: 'asl.sewers.height',
      query: 'loc.height',
      ref: 'ASLRB B8.2',
      apply(v, { loc }, env) {
        if (!sewersParams(env) || !isSewerLoc(loc)) return v;
        return (statics(env).map.hex(hexOfLoc(loc))?.elevation ?? 0) - 1;
      },
    });

    r.contribute({
      id: 'asl.sewers.adjacent',
      query: 'loc.adjacent',
      ref: 'ASLRB B8.2',
      layer: 50,
      apply(v, { loc }, env) {
        if (!sewersParams(env)) return v;
        const map = statics(env).map;
        if (isSewerLoc(loc)) {
          const hex = hexOfLoc(loc);
          if (!isManholeHex(env, hex)) return [];
          const adj: LocId[] = map.neighbors(hex).filter((n) => isManholeHex(env, n)).map(sewerLoc);
          // B8.2 / B8.43: vertical fire/LOS between discovered Sewer Location and its Manhole Location.
          if (isDiscoveredSewer(env, loc)) adj.push(hex);
          return adj;
        }
        // Ground Manhole Location: include its discovered Sewer Location directly beneath so DFPh vertical fire is legal.
        if (isGroundLoc(loc) && isManholeHex(env, loc) && isDiscoveredSewer(env, sewerLoc(loc))) {
          const sLoc = sewerLoc(loc);
          return v.includes(sLoc) ? v : [...v, sLoc];
        }
        return v;
      },
    });

    r.contribute({
      id: 'asl.sewers.stacking',
      query: 'stack.limit',
      ref: 'ASLRB B8.2, A5.6',
      layer: 900,
      apply(v, { hex }, env) {
        if (!sewersParams(env) || !isSewerLoc(hex)) return v;
        return { ...v, se: 1, note: 'a Sewer Location holds one squad-equivalent plus up to 4 SMC (ASLRB B8.2, A5.6)', capacity: true };
      },
    });

    // B8.3: 0 TEM, not Open Ground (no FFMO).
    r.contribute({
      id: 'asl.sewers.tem',
      query: 'hex.tem',
      ref: 'ASLRB B8.3',
      layer: 900,
      apply: (v, { hex }, env) => (sewersParams(env) && isSewerLoc(hex) ? 0 : v),
    });

    r.contribute({
      id: 'asl.sewers.open-ground',
      query: 'hex.openGround',
      ref: 'ASLRB B8.3',
      layer: 900,
      apply: (v, { hex }, env) => (sewersParams(env) && isSewerLoc(hex) ? false : v),
    });

    // ---------------------------------------------------------------- Prevent non-sewer movement/advance/rout into/out of sewers
    r.contribute({
      id: 'asl.sewers.move-step-illegal',
      query: 'move.stepIllegal',
      ref: 'ASLRB B8.4',
      apply(v, { ms, to }, env) {
        if (v || !sewersParams(env)) return v;
        const from = moveLoc(ms);
        if (isSewerLoc(to) || (from && isSewerLoc(from))) return 'Use Sewer Movement (sewer.enter) to enter or move in a Sewer (ASLRB B8.4)';
        return null;
      },
    });

    r.contribute({
      id: 'asl.sewers.advance-illegal',
      query: 'advance.illegal',
      ref: 'ASLRB B8.42',
      apply(v, { units, to }, env) {
        if (v || !sewersParams(env)) return v;
        const from = units[0] ? locOf(env.state, pieceOf(env, units[0])) : null;
        if (isSewerLoc(to) || (from && isSewerLoc(from))) return 'Use sewer.emerge to emerge from a Sewer Location (ASLRB B8.42)';
        return null;
      },
    });

    r.contribute({
      id: 'asl.sewers.rout-illegal',
      query: 'rout.stepIllegal',
      ref: 'ASLRB B8.45',
      apply: (v, { to }, env) => (v || !sewersParams(env) ? v : isSewerLoc(to) ? 'Broken units may not rout into a Sewer Location (ASLRB B8.45)' : null),
    });

    // ---------------------------------------------------------------- LOS (B8.2)
    r.contribute({
      id: 'asl.sewers.los',
      query: 'los.trace',
      ref: 'ASLRB B8.2, B8.43',
      layer: 900,
      apply(v, { from, to }, env) {
        if (!sewersParams(env)) return v;
        const fromSewer = isSewerLoc(from);
        const toSewer = isSewerLoc(to);
        if (!fromSewer && !toSewer) return v;
        const blocked = (why: string) => ({ ...v, clear: false, hindrance: 0, parts: [], blockedBy: why });
        if (from === to) return { ...v, clear: true, hindrance: 0, parts: [] };
        const map = statics(env).map;
        if (fromSewer && toSewer) {
          const d = map.distance(hexOfLoc(from), hexOfLoc(to));
          return d === 1 && isManholeHex(env, hexOfLoc(from)) && isManholeHex(env, hexOfLoc(to))
            ? { ...v, clear: true, hindrance: 0, parts: [] }
            : blocked('No LOS between non-adjacent Sewer Locations (ASLRB B8.2)');
        }
        const [sewer, other] = fromSewer ? [from, to] : [to, from];
        if (other === hexOfLoc(sewer) && isDiscoveredSewer(env, sewer)) {
          return { ...v, clear: true, hindrance: 0, parts: [] };
        }
        return blocked('No LOS to or from a Sewer Location (ASLRB B8.2)');
      },
    });

    // ---------------------------------------------------------------- Fire (B8.3, B8.43)
    // Suppress asl.levels vertical PBF for sewer so we apply our own exact B8.3 PBF without doubling.
    r.suppress<'fire.partFp'>({
      id: 'asl.sewers.no-levels-pbf',
      query: 'fire.partFp',
      target: 'asl.levels.pbf-between-levels',
      ref: 'ASLRB B8.3',
      when: ({ part, attack }, env) => {
        if (!sewersParams(env)) return false;
        const from = locOf(env.state, pieceOf(env, part.firer));
        return isSewerLoc(attack.target) || (!!from && isSewerLoc(from));
      },
    });

    r.contribute({
      id: 'asl.sewers.pbf',
      query: 'fire.partFp',
      layer: 200,
      ref: 'ASLRB B8.3',
      label: 'x2 Point Blank Fire (Sewer, ASLRB B8.3)',
      when: ({ part, attack }, env) => {
        if (!sewersParams(env) || attack.residual || part.dist !== 0) return false;
        if (part.kind === 'sw' && ['FT', 'DC'].includes(sw(env, pieceOf(env, part.piece))?.type ?? '')) return false;
        const from = locOf(env.state, pieceOf(env, part.firer));
        return !!from && from !== attack.target && (isSewerLoc(attack.target) || isSewerLoc(from));
      },
      apply: (v) => v * 2,
    });

    // B8.3 / B8.43: -2 Hazardous Movement DRM on attacks against a Sewer unit.
    r.contribute({
      id: 'asl.sewers.hazardous-drm',
      query: 'fire.drm',
      ref: 'ASLRB B8.3, B8.43',
      label: '-2 Hazardous Movement (Sewer)',
      when: ({ attack }, env) => !!sewersParams(env) && isSewerLoc(attack.target),
      apply: (v) => v - 2,
    });

    // B8.3 / B8.43: vehicles cannot fire into a sewer; sewer units may attack Manhole above only in AFPh when discovered.
    r.contribute({
      id: 'asl.sewers.fire-illegal',
      query: 'fire.illegal',
      ref: 'ASLRB B8.3, B8.43',
      apply(v, { decl, mode }, env) {
        if (v || !sewersParams(env)) return v;
        const firerIds = [...decl.units, ...decl.sw];
        if (isSewerLoc(decl.target)) {
          for (const id of firerIds) {
            const p = env.state.pieces[id];
            if (!p) continue;
            const holder = p.loc.kind === 'held' ? env.state.pieces[p.loc.by] : p;
            if ((holder && isVehicleDef(defOf(env, holder))) || isVehicleDef(defOf(env, p))) {
              return 'Vehicles cannot fire into a Sewer Location (ASLRB B8.3)';
            }
          }
        }
        for (const id of firerIds) {
          const p = env.state.pieces[id];
          if (!p) continue;
          const loc = locOf(env.state, p);
          if (!loc || !isSewerLoc(loc)) continue;
          if (decl.target === hexOfLoc(loc)) {
            if (!isDiscoveredSewer(env, loc) || mode !== 'advancing') {
              return 'Sewer units may attack the Manhole Location only in the AFPh when discovered (ASLRB B8.43)';
            }
          }
        }
        return null;
      },
    });

    r.contribute({
      id: 'asl.sewers.ordnance-illegal',
      query: 'ordnance.illegal',
      ref: 'ASLRB B8.3',
      apply(v, { shot }, env) {
        if (v || !sewersParams(env)) return v;
        if (isSewerLoc(shot.target)) return 'Ordnance and vehicles cannot fire into a Sewer Location (ASLRB B8.3)';
        const weaponPiece = env.state.pieces[shot.weapon];
        const from = weaponPiece ? locOf(env.state, weaponPiece) : null;
        if (from && isSewerLoc(from)) return 'Ordnance cannot fire from a Sewer Location (ASLRB B8.3)';
        return null;
      },
    });

    // ---------------------------------------------------------------- No Melee (B8.44)
    r.contribute({
      id: 'asl.sewers.no-melee',
      query: 'cc.meleeHolds',
      layer: 900,
      ref: 'ASLRB B8.44',
      apply: (v, { hex }, env) => (sewersParams(env) && isSewerLoc(hex) ? false : v),
    });

    // ---------------------------------------------------------------- Broken / Berserk Elimination (B8.45)
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.sewers.broken-or-berserk',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (!sewersParams(ctx)) return;
        const { id, tags } = ev.payload;
        const broken = tags[T.broken] === true;
        const berserk = tags[BERSERK] === true;
        if (!broken && !berserk) return;
        const p = ctx.state.pieces[id];
        if (!p || p.loc.kind !== 'hex') return;
        const loc = locOf(ctx.state, p);
        if (!loc || !isSewerLoc(loc)) return;
        const why = berserk ? 'went berserk in a Sewer Location (ASLRB B8.45)' : 'broke in a Sewer Location (ASLRB B8.45)';
        eliminate(ctx, p.id, why);
        pruneUnitsFromSewer(ctx, [p.id]);
      },
    });

    r.on<{ id: PieceId }>({
      id: 'asl.sewers.prune-eliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        if (!sewersParams(ctx)) return;
        pruneUnitsFromSewer(ctx, [ev.payload.id]);
      },
    });

    // ---------------------------------------------------------------- Turn / Phase lifecycle
    r.on<{ phase: string }>({
      id: 'asl.sewers.phase-started',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (!sewersParams(ctx)) return;
        const { phase } = ev.payload;
        const st = sewerState(ctx);
        if (Object.keys(st.stacks).length === 0) return;
        if (phase === 'MPh') {
          const stacks: Record<LocId, SewerStackRecord> = {};
          for (const [loc, rec] of Object.entries(st.stacks)) {
            stacks[loc] = rec.side === ctx.state.attacker ? { ...rec, movedThisMph: false, emergence: null } : rec;
          }
          setSewerState(ctx, { ...st, stacks });
        } else if (phase === 'RPh') {
          // Clear previous Player Turn's emergence statuses at the start of the next Player Turn.
          const stacks: Record<LocId, SewerStackRecord> = {};
          for (const [loc, rec] of Object.entries(st.stacks)) {
            stacks[loc] = { ...rec, emergence: null };
          }
          setSewerState(ctx, { ...st, stacks });
        }
      },
    });

    // ---------------------------------------------------------------- Actions: sewer.enter, sewer.placeLost, sewer.emerge
    r.action<SewerEnterAction>({
      type: 'sewer.enter',
      decisionKinds: [PHASE_DECISION],
      validate: (env, a) => sewerEnterIllegal(env, a.units, a.side, a.to),
      resolve(ctx, a) {
        const params = sewersParams(ctx)!;
        const sorted = [...a.units].sort();
        const first = pieceOf(ctx, sorted[0]!);
        const fromLoc = locOf(ctx.state, first)!;
        const fromHex = hexOfLoc(fromLoc);
        const fromSewer = isSewerLoc(fromLoc);

        // If already in a sewer with no legal destinations, units are eliminated (B8.41).
        if (fromSewer && !a.to) {
          for (const id of sorted) eliminate(ctx, id, 'no legal Sewer Movement destination (ASLRB B8.41)');
          pruneUnitsFromSewer(ctx, sorted);
          return;
        }

        // B8.4: side without SSR grant must have a Good Order leader pass a 4TC before entering from a Manhole.
        if (!fromSewer && !params.sides?.includes(a.side)) {
          const leader = sorted.map((id) => pieceOf(ctx, id)).find((p) => isLeader(ctx, p))!;
          const roll = ctx.roll(`Sewer entry 4TC (${leader.id})`, 2);
          noteOriginalDr(ctx, roll, 'TC', a.side, leader.id);
          const passed = roll.total <= 4;
          ctx.emit('asl.sewer.tc', { leader: leader.id, units: sorted, hex: fromHex, dr: roll.total, passed });
          if (!passed) {
            // Failed 4TC: leader is pinned and stack cannot enter the sewer this MPh (B8.4).
            setTags(ctx, leader.id, { [T.pinned]: true, [T.pinnedThisTurn]: true });
            for (const id of sorted) setTags(ctx, id, { [T.moved]: true });
            return;
          }
        }

        const prevRec = fromSewer ? sewerState(ctx).stacks[fromLoc] : undefined;
        const wasLost = !!prevRec?.lost;
        const fromEncircled = prevRec?.fromEncircled ?? sorted.some((id) => isEncircled(ctx, id));

        // B8.41 Sewer Movement dr: 1d6 (+1 if currently lost).
        const drm = wasLost ? 1 : 0;
        const roll = ctx.roll(`Sewer Movement dr from ${fromHex}`, 1);
        const finalDr = roll.total + drm;
        const lost = finalDr >= 6;
        ctx.emit('asl.sewer.moveDr', { units: sorted, from: fromHex, to: a.to!, dr: roll.total, drm, final: finalDr, lost });

        if (!lost) {
          placeInSewerAndRollEmergence(ctx, sorted, a.side, fromLoc, a.to!, false, fromEncircled);
          return;
        }

        // Lost (final dr >= 6): DEFENDER places the stack in any legal destination ≤ 3 hexes away.
        const destinations = sewerDestinations(ctx, fromHex, a.side, fromSewer, sorted);
        if (destinations.length === 0) {
          for (const id of sorted) eliminate(ctx, id, 'lost in Sewer with no legal destination (ASLRB B8.41)');
          pruneUnitsFromSewer(ctx, sorted);
          return;
        }
        const pending: PendingLostSewer = { units: sorted, side: a.side, fromHex, fromSewer, fromEncircled, destinations };
        setSewerState(ctx, { ...sewerState(ctx), pendingLost: pending });
        ctx.pushDecision({
          kind: SEWER_LOST_DECISION,
          owner: otherSide(ctx.state, a.side),
          deadlineClass: 'interrupt',
          data: { units: sorted, side: a.side, fromHex, destinations },
        });
      },
    });

    r.action<SewerPlaceLostAction>({
      type: 'sewer.placeLost',
      decisionKinds: [SEWER_LOST_DECISION],
      legal(env) {
        const pending = sewerState(env).pendingLost;
        return pending ? pending.destinations.map((to) => ({ type: 'sewer.placeLost', to })) : [];
      },
      validate(env, a) {
        const pending = sewerState(env).pendingLost;
        if (!pending) return 'No lost sewer stack is awaiting placement';
        if (!pending.destinations.includes(a.to)) return `${a.to} is not a legal lost-sewer placement hex (ASLRB B8.41)`;
        return null;
      },
      resolve(ctx, a, d) {
        const pending = sewerState(ctx).pendingLost!;
        ctx.popDecision(d.id);
        const fromLoc = pending.fromSewer ? sewerLoc(pending.fromHex) : pending.fromHex;
        placeInSewerAndRollEmergence(ctx, pending.units, pending.side, fromLoc, a.to, true, pending.fromEncircled);
      },
    });

    r.action<SewerEmergeAction>({
      type: 'sewer.emerge',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        const side = d.owner;
        if (!sewersParams(env) || env.state.phase !== 'APh' || side !== env.state.attacker) return [];
        const out: { type: 'sewer.emerge'; units: PieceId[] }[] = [];
        for (const [loc, rec] of Object.entries(sewerState(env).stacks).sort()) {
          if (rec.side !== side || rec.emergence !== 'emerge') continue;
          const live = personnelAt(env, loc, side).filter((p) => isGoodOrder(env, p) && !isPinned(p) && !p.tags[T.advancedInto]).sort(byId).map((p) => p.id);
          if (live.length && !sewerEmergeIllegal(env, live, side)) out.push({ type: 'sewer.emerge', units: live });
        }
        return out;
      },
      validate: (env, a) => sewerEmergeIllegal(env, a.units, a.side),
      resolve(ctx, a) {
        const sorted = [...a.units].sort();
        const fromLoc = locOf(ctx.state, pieceOf(ctx, sorted[0]!))!;
        const hex = hexOfLoc(fromLoc);
        const rec = sewerState(ctx).stacks[fromLoc];
        const fromEncircled = !!rec?.fromEncircled;
        for (const id of sorted) {
          ctx.emit('piece.moved', { id, loc: locationAt(hex) });
          setTags(ctx, id, {
            sewerConcealed: null,
            [T.advancedInto]: hex,
            ...(fromEncircled ? { [T.pinned]: true, [T.pinnedThisTurn]: true, [T.cx]: true } : {}),
          });
        }
        pruneUnitsFromSewer(ctx, sorted);
        ctx.emit('asl.sewer.emerged', { units: sorted, hex, fromEncircled });
      },
    });
  },
};
