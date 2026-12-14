import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { acrossSide, mod6 } from '../common/hexCorners';
import { byId, defOf, hexOf, isVehicleDef, statics, swHeldBy } from '../common/pieces';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { P as MP, type CasualtyFn, type UnitFn } from '../sk1/morale';
import { isBroken, isGoodOrder, isPinned, mmc, pieceOf, ppOf, setTags, smc, sw } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { isWaterObstacle } from './bridges';
import { windOf, type WindForce } from './wind';

/*
 * Full ASL Boats, Gliders, and Paratroop Landings (ASLRB E5, E8–E9).
 *
 * - E5 Boats: Assault Boats (15 PP: 1 squad + 1 SMC + 5 PP, 4 MP), Small Boats (10 PP, 2 MP),
 *   and Rafts (7 PP, 2 MP). Good Order Personnel load/unload during MPh/APh while the boat is
 *   on land or Beached (E5.21–E5.23, E5.32); boats in Water Obstacles beach along shore hexsides
 *   and risk swamping/sinking under fire (E5.5–E5.53).
 * - E8 Gliders: Gliders approach along the wind direction, roll a Landing colored dr to determine
 *   overshoot/drift (E8.22), then make a Crash dr modified by landing terrain (E8.23–E8.24):
 *   Final dr ≤ 6 is safe, 7 is Damaged (Passenger CR/NMC per E8.41), ≥ 8 or Water/Blaze is eliminated.
 * - E9 Paratroop Landings: Paratroop sticks drift by Random Location dr plus wind force adjustment
 *   (E9.2: +0 No Wind, +2 Mild Breeze, +4 Heavy Winds) and resolve landing hazards on touchdown
 *   (E9.4–E9.42: Water/Blaze eliminates, Woods/Building/Marsh/Crag/Stream triggers NMC vs ML 7,
 *   Open Ground triggers NTC vs ML 7, with +1/+2 wind modifiers).
 */

export const AIRBORNE_BOATS_EXT = 'asl.airborneBoats';

export type BoatKind = 'assaultBoat' | 'smallBoat' | 'raft';

export interface BoatCapacity {
  kind: BoatKind;
  /** Total Portage Point capacity (ASLRB E5.1, D6.1). */
  pp: number;
  /** Maximum squad-equivalents (1 squad = 10 PP). */
  maxSquads: number;
  /** Free SMC allowance on the boat (ASLRB E5.1, E5.123). */
  maxSmc: number;
  /** Extra SW PP available alongside a full load (Assault Boat: 5 PP). */
  extraSwPp: number;
  /** Water movement allowance in MP (ASLRB E5.11–E5.12). */
  mp: number;
}

export interface BoatEvent {
  kind: 'loaded' | 'unloaded' | 'beached' | 'unbeached';
  boat: PieceId;
  unit?: PieceId;
  hex: HexId | null;
  beached?: boolean;
}

export type GliderOutcomeKind = 'safe' | 'damaged' | 'eliminated';

export interface GliderCrashResult {
  outcome: GliderOutcomeKind;
  baseDr: number;
  terrainDrm: number;
  finalDr: number;
  passengerNmc: boolean;
  passengerCr: boolean;
  eliminated: boolean;
  reason: string;
}

export interface GliderLandEvent {
  glider: PieceId;
  targetHex: HexId;
  landingHex: HexId;
  driftDr: number;
  driftHexes: number;
  driftDir: number;
  crashDr: number;
  crashDrm: number;
  finalCrashDr: number;
  outcome: GliderOutcomeKind;
  passengerNmc: boolean;
  passengerCr: boolean;
  eliminated: boolean;
}

export type ParadropOutcomeKind = 'safe' | 'pinned' | 'broken' | 'cr' | 'eliminated';

export interface ParadropLandingResult {
  outcome: ParadropOutcomeKind;
  baseDr: number;
  windMod: number;
  finalDr: number;
  hazardousTerrain: boolean;
  eliminated: boolean;
  reason: string;
}

export interface ParadropEvent {
  unit: PieceId;
  targetHex: HexId;
  landingHex: HexId;
  driftDr: number;
  driftHexes: number;
  windForce: WindForce;
  landingDr: number;
  outcome: ParadropOutcomeKind;
  hazardousTerrain: boolean;
}

export interface AirborneBoatsState {
  /** Passengers currently aboard a boat (`unitId -> boatId`). */
  aboard: Record<PieceId, PieceId>;
  /** Boats currently in Beached status (`boatId -> true`; ASLRB E5.23). */
  beached: Record<PieceId, boolean>;
  /** Boat load/unload/beach event log. */
  boatEvents: BoatEvent[];
  /** Glider landing log (ASLRB E8.2–E8.4). */
  gliderLandings: GliderLandEvent[];
  /** Paratroop drop log (ASLRB E9.2–E9.4). */
  paradrops: ParadropEvent[];
}

export type BoatLoadAction = Action & {
  type: 'boat.load';
  unit: PieceId;
  boat: PieceId;
};

export type BoatUnloadAction = Action & {
  type: 'boat.unload';
  unit: PieceId;
};

export type BoatBeachAction = Action & {
  type: 'boat.beach';
  boat: PieceId;
  beached: boolean;
};

export type GliderLandAction = Action & {
  type: 'glider.land';
  glider: PieceId;
  targetHex: HexId;
};

export type ParadropAction = Action & {
  type: 'paradrop.drop';
  unit: PieceId;
  targetHex: HexId;
};

const EMPTY_STATE: AirborneBoatsState = {
  aboard: {},
  beached: {},
  boatEvents: [],
  gliderLandings: [],
  paradrops: [],
};

const BOAT_CAPACITIES: Record<BoatKind, BoatCapacity> = {
  assaultBoat: { kind: 'assaultBoat', pp: 15, maxSquads: 1, maxSmc: 1, extraSwPp: 5, mp: 4 },
  smallBoat: { kind: 'smallBoat', pp: 10, maxSquads: 1, maxSmc: 1, extraSwPp: 0, mp: 2 },
  raft: { kind: 'raft', pp: 7, maxSquads: 0.5, maxSmc: 1, extraSwPp: 2, mp: 2 },
};

const GLIDER_CRASH_PLUS3 = new Set([
  'woods',
  'woods-road',
  'building',
  'building-wood',
  'building-stone',
  'rubble',
  'rubble-wood',
  'rubble-stone',
  'bridge',
  'crag',
  'cliff',
  'jungle',
  'bamboo',
  'stream-woods',
  'stream-bridge',
]);

const GLIDER_CRASH_PLUS2 = new Set([
  'orchard',
  'orchard-road',
  'wall',
  'bocage',
  'graveyard',
  'gully',
  'depression',
  'debris',
  'roadblock',
  'stream-orchard',
]);

const GLIDER_CRASH_PLUS1 = new Set([
  'marsh',
  'shellholes',
  'trench',
  'hedge',
  'brush',
  'vineyard',
  'stream-shallow',
  'stream-dry',
  'stream-brush',
]);

const PARADROP_HAZARD_TERRAINS = new Set([
  'woods',
  'woods-road',
  'building',
  'building-wood',
  'building-stone',
  'crag',
  'marsh',
  'stream-shallow',
  'stream-woods',
  'jungle',
  'bamboo',
  'swamp',
  'vineyard',
  'rubble',
  'rubble-wood',
  'rubble-stone',
]);

const PARADROP_LETHAL_TERRAINS = new Set(['stream-deep', 'stream-flooded']);

/** Current Boats/Gliders/Paratroops extension state from `state.ext[AIRBORNE_BOATS_EXT]`. */
export function airborneBoatsState(env: QueryEnv): AirborneBoatsState {
  return (env.state.ext[AIRBORNE_BOATS_EXT] as AirborneBoatsState | undefined) ?? EMPTY_STATE;
}

/** Determine the `BoatKind` of a piece, or null if it is not a boat. */
export function boatKindOf(env: QueryEnv, p: Piece): BoatKind | null {
  const explicit = p.tags['boatKind'] ?? p.tags['boat'];
  if (explicit === 'assaultBoat' || explicit === 'smallBoat' || explicit === 'raft') {
    return explicit;
  }
  if (explicit === true) return 'assaultBoat';
  const d = defOf(env, p);
  if (isVehicleDef(d)) {
    const name = d.name.toLowerCase();
    if (name.includes('assault boat')) return 'assaultBoat';
    if (name.includes('small boat')) return 'smallBoat';
    if (name.includes('raft')) return 'raft';
    if (name.includes('boat')) return 'assaultBoat';
  }
  return null;
}

/** True if `p` is a glider piece (ASLRB E8.1). */
export function isGliderPiece(env: QueryEnv, p: Piece): boolean {
  if (p.tags['glider'] === true) return true;
  const d = defOf(env, p);
  if (isVehicleDef(d)) {
    return /\b(glider|dfs\s*230|waco|horsa)\b/i.test(d.name);
  }
  return false;
}

/** True if boat `boatId` is currently Beached (ASLRB E5.23). */
export function isBoatBeached(env: QueryEnv, boatId: PieceId): boolean {
  const st = airborneBoatsState(env);
  if (boatId in st.beached) return !!st.beached[boatId];
  const p = env.state.pieces[boatId];
  return p?.tags['beached'] === true;
}

/** Sorted list of PieceIds currently aboard `boatId`. */
export function boatPassengers(env: QueryEnv, boatId: PieceId): PieceId[] {
  const { aboard } = airborneBoatsState(env);
  return Object.entries(aboard)
    .filter(([uid, bid]) => bid === boatId && env.state.pieces[uid]?.loc.kind !== 'eliminated')
    .map(([uid]) => uid)
    .sort();
}

/**
 * Capacity characteristics for a boat type (ASLRB E5.1–E5.12).
 * Assault Boat: 1 squad (10 PP) + 1 SMC + 5 PP = 15 PP, 4 MP.
 */
export function boatCapacity(kind: BoatKind): BoatCapacity {
  return BOAT_CAPACITIES[kind];
}

function isPersonnelUnit(env: QueryEnv, p: Piece): boolean {
  return !isVehicleDef(defOf(env, p)) && (!!mmc(env, p) || !!smc(env, p));
}

function unitSwExcessPp(env: QueryEnv, unitId: PieceId, ipc: number): number {
  const swPp = swHeldBy(env.state, unitId)
    .filter((w) => !!sw(env, w))
    .reduce((sum, w) => sum + ppOf(env, w), 0);
  return Math.max(0, swPp - ipc);
}

/** Total PP of all units aboard `boatId` plus an optional candidate `adding` (ASLRB E5.1, E5.123, D6.1). */
function totalBoatPp(env: QueryEnv, boatId: PieceId, cap: BoatCapacity, adding?: PieceId): number {
  const units = [...boatPassengers(env, boatId)];
  if (adding && !units.includes(adding)) units.push(adding);
  let mmcPp = 0;
  let smcCount = 0;
  let smcExcessSw = 0;
  for (const id of units) {
    const p = env.state.pieces[id];
    if (!p) continue;
    const m = mmc(env, p);
    if (m) {
      const base = m.kind === 'squad' ? 10 : 5;
      const ipc = m.kind === 'squad' ? 3 : 2;
      mmcPp += base + unitSwExcessPp(env, id, ipc);
    } else if (smc(env, p)) {
      smcCount += 1;
      smcExcessSw += unitSwExcessPp(env, id, 1);
    }
  }
  const excessSmc = Math.max(0, smcCount - cap.maxSmc);
  return mmcPp + excessSmc + smcExcessSw;
}

/**
 * Why `unitId` of `side` may not load onto `boatId`, or null if legal (ASLRB E5.1, E5.21–E5.23, E5.54).
 */
export function boatLoadIllegal(
  env: QueryEnv,
  unitId: PieceId,
  boatId: PieceId,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') {
    return "Loading onto a boat is only allowed during the owner's MPh or APh (ASLRB E5.21, E5.22)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may load onto a boat during their MPh/APh (ASLRB E5.21)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may load onto a boat (ASLRB E5.1)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB E5.21)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map (ASLRB E5.21)';
  if (airborneBoatsState(env).aboard[unitId]) {
    return 'Unit is already aboard a boat (ASLRB E5.21)';
  }
  if (isBroken(u) || u.tags['berserk'] === true) {
    return 'A broken or berserk unit may not enter a boat (ASLRB E5.54)';
  }
  if (isPinned(u)) return 'A pinned unit may not load onto a boat (ASLRB E5.21)';
  if (!isGoodOrder(env, u)) return 'Only Good Order Personnel may load onto a boat (ASLRB E5.21)';

  const b = env.state.pieces[boatId];
  if (!b || b.loc.kind !== 'hex') return 'Boat is not on the map (ASLRB E5.21)';
  const kind = boatKindOf(env, b);
  if (!kind) return 'Target piece is not a boat (ASLRB E5.1)';
  if (b.side !== side) return 'Cannot load onto an enemy boat (ASLRB E5.21)';
  if (b.tags['wreck'] === true || b.tags['sunk'] === true) {
    return 'Cannot load onto a sunk or destroyed boat (ASLRB E5.53)';
  }

  const unitHex = hexOf(env.state, u)!;
  const boatHex = hexOf(env.state, b)!;
  const beached = isBoatBeached(env, boatId);
  const inWater = isWaterObstacle(env, boatHex);
  if (inWater && !beached) {
    return 'Boat in a Water Obstacle must be Beached to load Passengers (ASLRB E5.23)';
  }

  const map = statics(env).map;
  const sameHex = unitHex === boatHex;
  const adjacent = map.neighbors(boatHex).includes(unitHex);
  if (!sameHex && !(beached && adjacent)) {
    return 'Unit must be in the boat hex or adjacent to a Beached boat to load (ASLRB E5.21, E5.23)';
  }

  const cap = boatCapacity(kind);
  const nextPp = totalBoatPp(env, boatId, cap, unitId);
  if (nextPp > cap.pp) {
    return `Loading exceeds ${kind} capacity of ${cap.pp} PP (ASLRB E5.1)`;
  }
  return null;
}

/**
 * Why `unitId` of `side` may not unload from its boat, or null if legal (ASLRB E5.23, E5.32).
 */
export function boatUnloadIllegal(env: QueryEnv, unitId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') {
    return "Unloading from a boat is only allowed during the owner's MPh or APh (ASLRB E5.32)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may unload from a boat during their MPh/APh (ASLRB E5.32)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) return 'Only Personnel units may unload from a boat (ASLRB E5.32)';
  if (u.side !== side) return 'Not your unit (ASLRB E5.32)';
  const boatId = airborneBoatsState(env).aboard[unitId];
  if (!boatId) return 'Unit is not aboard a boat (ASLRB E5.32)';
  const b = env.state.pieces[boatId];
  if (!b || b.loc.kind !== 'hex') return 'Carrying boat is not on the map (ASLRB E5.32)';
  if (b.tags['wreck'] === true || b.tags['sunk'] === true) {
    return 'Cannot unload normally from a sunk boat (ASLRB E5.53)';
  }
  const boatHex = hexOf(env.state, b)!;
  if (isWaterObstacle(env, boatHex) && !isBoatBeached(env, boatId)) {
    return 'Boat must be Beached before Passengers may unload (ASLRB E5.23, E5.32)';
  }
  if (isBroken(u)) return 'A broken unit cannot voluntarily unload (ASLRB E5.54)';
  if (isPinned(u)) return 'A pinned unit cannot unload from a boat (ASLRB E5.32)';
  return null;
}

/**
 * Why `boatId` of `side` may not change Beached status to `beached`, or null if legal (ASLRB E5.23).
 */
export function boatBeachIllegal(
  env: QueryEnv,
  boatId: PieceId,
  beached: boolean,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') {
    return "Beaching or un-Beaching a boat is only allowed during the owner's MPh or APh (ASLRB E5.23)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may Beach or un-Beach a boat during their MPh/APh (ASLRB E5.23)';
  }
  const b = env.state.pieces[boatId];
  if (!b || b.loc.kind !== 'hex') return 'Boat is not on the map (ASLRB E5.23)';
  if (!boatKindOf(env, b)) return 'Target piece is not a boat (ASLRB E5.1)';
  if (b.side !== side) return 'Not your boat (ASLRB E5.23)';
  if (b.tags['wreck'] === true || b.tags['sunk'] === true) {
    return 'A sunk boat cannot be Beached or un-Beached (ASLRB E5.53)';
  }
  const currentlyBeached = isBoatBeached(env, boatId);
  if (beached && currentlyBeached) return 'Boat is already Beached (ASLRB E5.23)';
  if (!beached && !currentlyBeached) return 'Boat is not currently Beached (ASLRB E5.23)';

  const hex = hexOf(env.state, b)!;
  if (beached) {
    if (!isWaterObstacle(env, hex)) {
      return 'A boat can only Beach from a Water Obstacle hex (ASLRB E5.23)';
    }
    const hasLandNeighbor = statics(env)
      .map.neighbors(hex)
      .some((nb) => !isWaterObstacle(env, nb));
    if (!hasLandNeighbor) {
      return 'Boat must be adjacent to a land hexside to Beach (ASLRB E5.23)';
    }
  }
  return null;
}

/**
 * Whether a boat is swamped/sunk by an attack dr (ASLRB E5.5, E5.52–E5.53).
 * Normal fire swamps on dr ≤ 2; heavy/ordnance fire swamps on dr ≤ 4.
 */
export function boatSwampedByDr(dr: number, isHeavyFire = false): boolean {
  const threshold = isHeavyFire ? 4 : 2;
  return dr <= threshold;
}

/**
 * Glider landing overshoot/drift from its Landing colored dr and wind direction (ASLRB E8.22).
 * Final colored dr ≤ 1 lands on the Intended Landing Hex (0 drift); each pip > 1 drifts 1 hex.
 */
export function gliderLandingDrift(dr: number, windDir: number): { hexes: number; dir: number } {
  return {
    hexes: Math.max(0, dr - 1),
    dir: mod6(windDir),
  };
}

function gliderTerrainCrashDrm(env: QueryEnv, hex: HexId): number {
  const t = terrainOf(env, hex).id;
  if (t.startsWith('building') || t.startsWith('rubble') || GLIDER_CRASH_PLUS3.has(t)) return 3;
  if (t === 'swamp') return 4;
  if (GLIDER_CRASH_PLUS2.has(t)) return 2;
  if (GLIDER_CRASH_PLUS1.has(t)) return 1;
  return 0;
}

/**
 * Evaluate Glider Crash dr outcome upon landing in `landingHex` (ASLRB E8.23–E8.24, E8.41).
 * - Water Obstacle or Blaze: eliminated with all contents (E8.232).
 * - Final Crash dr ≤ 6: safe landing.
 * - Final Crash dr === 7: Damaged (Passenger CR + NMC per E8.41).
 * - Final Crash dr ≥ 8: eliminated (replaced by unarmed truck wreck per E8.24).
 */
export function gliderCrashOutcome(
  env: QueryEnv,
  landingHex: HexId,
  dr: number,
): GliderCrashResult {
  const hasBlaze = env.state.hexMarkers[landingHex]?.['blaze'] === true;
  if (isWaterObstacle(env, landingHex) || hasBlaze) {
    return {
      outcome: 'eliminated',
      baseDr: dr,
      terrainDrm: 0,
      finalDr: dr,
      passengerNmc: false,
      passengerCr: false,
      eliminated: true,
      reason: hasBlaze
        ? 'Glider landed in a Blaze and is eliminated with all contents (ASLRB E8.232)'
        : 'Glider landed in a Water Obstacle and is eliminated with all contents (ASLRB E8.232)',
    };
  }
  const terrainDrm = gliderTerrainCrashDrm(env, landingHex);
  const finalDr = dr + terrainDrm;
  if (finalDr <= 6) {
    return {
      outcome: 'safe',
      baseDr: dr,
      terrainDrm,
      finalDr,
      passengerNmc: false,
      passengerCr: false,
      eliminated: false,
      reason: `Safe glider landing (Final Crash dr ${finalDr} ≤ 6; ASLRB E8.23)`,
    };
  }
  if (finalDr === 7) {
    return {
      outcome: 'damaged',
      baseDr: dr,
      terrainDrm,
      finalDr,
      passengerNmc: true,
      passengerCr: true,
      eliminated: false,
      reason: `Glider crash Damaged (Final Crash dr 7): Passengers suffer CR and NMC (ASLRB E8.24, E8.41)`,
    };
  }
  return {
    outcome: 'eliminated',
    baseDr: dr,
    terrainDrm,
    finalDr,
    passengerNmc: false,
    passengerCr: false,
    eliminated: true,
    reason: `Glider crash Eliminated (Final Crash dr ${finalDr} ≥ 8; ASLRB E8.24)`,
  };
}

/**
 * Why `gliderId` of `side` may not land at `targetHex` now, or null if legal (ASLRB E8.2).
 */
export function gliderLandIllegal(
  env: QueryEnv,
  gliderId: PieceId,
  targetHex: HexId,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Glider landings are only allowed during the ATTACKER's MPh (ASLRB E8.2)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may land gliders during their MPh (ASLRB E8.2)';
  }
  const g = env.state.pieces[gliderId];
  if (!g || g.loc.kind === 'eliminated') return 'Glider is not in play (ASLRB E8.2)';
  if (!isGliderPiece(env, g)) return 'Piece is not a glider (ASLRB E8.1)';
  if (g.side !== side) return 'Not your glider (ASLRB E8.2)';
  if (g.tags['wreck'] === true) return 'A wrecked glider cannot land (ASLRB E8.24)';
  if (g.tags['gliderLanded'] === true) return 'Glider has already landed (ASLRB E8.23)';
  if (!statics(env).map.hex(targetHex)) return `Invalid target hex "${targetHex}" (ASLRB E8.2)`;
  return null;
}

/**
 * Paratroop drift distance in hexes from Random Location white dr and wind force (ASLRB E9.2).
 * Base drift = floor(dr / 2); wind adds +0 (No Wind), +2 (Mild Breeze), +4 (Heavy Winds).
 */
export function paradropDriftHexes(windForce: WindForce, dr: number): number {
  const baseDrift = Math.max(0, Math.floor(dr / 2));
  const windAdd = windForce === 'heavy' ? 4 : windForce === 'breeze' ? 2 : 0;
  return baseDrift + windAdd;
}

function isParadropHazardTerrain(env: QueryEnv, hex: HexId): boolean {
  const t = terrainOf(env, hex).id;
  return t.startsWith('building') || t.startsWith('rubble') || PARADROP_HAZARD_TERRAINS.has(t);
}

/**
 * Evaluate Paratroop landing hazard outcome in `landingHex` for landing DR `dr` (ASLRB E9.4, E9.42).
 * - Water Obstacle, Blaze, or Deep/Flooded Stream: eliminated (E9.4).
 * - Hazardous terrain (Woods, Building, Crag, Marsh, Shallow Stream, etc.): NMC vs ML 7 with wind mod
 *   (+1 Mild Breeze, +2 Heavy Winds/Gusts): ≤ 6 safe, 7 pinned, 8–10 broken, ≥ 11 CR.
 * - Open/clear terrain: NTC vs ML 7 with wind mod: ≤ 7 safe, 8–10 pinned, ≥ 11 broken.
 */
export function paradropLandingOutcome(
  env: QueryEnv,
  landingHex: HexId,
  dr: number,
): ParadropLandingResult {
  const t = terrainOf(env, landingHex).id;
  const hasBlaze = env.state.hexMarkers[landingHex]?.['blaze'] === true;
  if (isWaterObstacle(env, landingHex) || hasBlaze || PARADROP_LETHAL_TERRAINS.has(t)) {
    return {
      outcome: 'eliminated',
      baseDr: dr,
      windMod: 0,
      finalDr: dr,
      hazardousTerrain: true,
      eliminated: true,
      reason: 'Paratroops landing in a Water Obstacle, Blaze, or Deep/Flooded Stream are eliminated (ASLRB E9.4)',
    };
  }
  const wind = windOf(env);
  const windMod = wind.force === 'heavy' || wind.gusts ? 2 : wind.force === 'breeze' ? 1 : 0;
  const finalDr = dr + windMod;
  const hazardousTerrain = isParadropHazardTerrain(env, landingHex);

  if (hazardousTerrain) {
    if (finalDr <= 6) {
      return {
        outcome: 'safe',
        baseDr: dr,
        windMod,
        finalDr,
        hazardousTerrain,
        eliminated: false,
        reason: `Passed hazardous-terrain landing NMC (Final DR ${finalDr} ≤ 6; ASLRB E9.42)`,
      };
    }
    if (finalDr === 7) {
      return {
        outcome: 'pinned',
        baseDr: dr,
        windMod,
        finalDr,
        hazardousTerrain,
        eliminated: false,
        reason: `Borderline hazardous-terrain landing (Final DR 7): unit pinned (ASLRB E9.42)`,
      };
    }
    if (finalDr <= 10) {
      return {
        outcome: 'broken',
        baseDr: dr,
        windMod,
        finalDr,
        hazardousTerrain,
        eliminated: false,
        reason: `Failed hazardous-terrain landing NMC (Final DR ${finalDr} > 7): unit broken (ASLRB E9.42)`,
      };
    }
    return {
      outcome: 'cr',
      baseDr: dr,
      windMod,
      finalDr,
      hazardousTerrain,
      eliminated: false,
      reason: `Severe hazardous-terrain landing injury (Final DR ${finalDr} ≥ 11): Casualty Reduction (ASLRB E9.42)`,
    };
  }

  if (finalDr <= 7) {
    return {
      outcome: 'safe',
      baseDr: dr,
      windMod,
      finalDr,
      hazardousTerrain,
      eliminated: false,
      reason: `Safe paratroop landing (Final DR ${finalDr} ≤ 7; ASLRB E9.42)`,
    };
  }
  if (finalDr <= 10) {
    return {
      outcome: 'pinned',
      baseDr: dr,
      windMod,
      finalDr,
      hazardousTerrain,
      eliminated: false,
      reason: `Failed landing NTC (Final DR ${finalDr} > 7): unit pinned/scattered (ASLRB E9.42)`,
    };
  }
  return {
    outcome: 'broken',
    baseDr: dr,
    windMod,
    finalDr,
    hazardousTerrain,
    eliminated: false,
    reason: `Bad landing DR (${finalDr} ≥ 11): unit broken (ASLRB E9.42)`,
  };
}

/**
 * Why `unitId` of `side` may not conduct a paradrop onto `targetHex` now, or null if legal (ASLRB E9.1–E9.2).
 */
export function paradropIllegal(
  env: QueryEnv,
  unitId: PieceId,
  targetHex: HexId,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Paratroop drops are only allowed during the ATTACKER's MPh (ASLRB E9.2)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may conduct paratroop drops during their MPh (ASLRB E9.2)';
  }
  const u = env.state.pieces[unitId];
  if (!u || !isPersonnelUnit(env, u)) {
    return 'Only Personnel units may perform a paratroop drop (ASLRB E9.11)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB E9.2)';
  if (u.loc.kind === 'eliminated') return 'Eliminated unit cannot paradrop (ASLRB E9.2)';
  if (u.tags['paradropLanded'] === true) return 'Unit has already completed its paradrop (ASLRB E9.4)';
  const eligible =
    u.loc.kind === 'offboard' || u.tags['paratroop'] === true || u.tags['aerial'] === true;
  if (!eligible) {
    return 'Unit is not an aerial/offboard paratroop stick (ASLRB E9.1)';
  }
  if (!statics(env).map.hex(targetHex)) return `Invalid drop target hex "${targetHex}" (ASLRB E9.12)`;
  return null;
}

/** Step up to `steps` hexes from `startHex` along hexside direction `dir`, clamping to the last on-map hex. */
function stepHexes(env: QueryEnv, startHex: HexId, dir: number, steps: number): HexId {
  const map = statics(env).map;
  let cur = startHex;
  const k = mod6(dir);
  for (let i = 0; i < steps; i++) {
    const next = acrossSide(map, cur, k);
    if (!next || !map.hex(next)) break;
    cur = next;
  }
  return cur;
}

export const aslAirborneBoatsModule: RuleModule = {
  id: 'asl.airborneBoats',
  ref: 'ASLRB E5, E8–E9',
  summary:
    'Full ASL Boats (load, unload, beaching, swamping), Gliders (landing drift and crash table), and Paratroop Landings (wind drift and landing hazards).',
  requires: ['common.pieces', 'sk1.status', 'sk1.terrain', 'sk1.morale'],
  install(r) {
    r.event<BoatEvent>({
      type: 'asl.boat.loaded',
      apply(d, payload) {
        const cur = (d.ext[AIRBORNE_BOATS_EXT] as AirborneBoatsState | undefined) ?? EMPTY_STATE;
        const nextAboard = { ...cur.aboard };
        if (payload.unit) nextAboard[payload.unit] = payload.boat;
        d.ext[AIRBORNE_BOATS_EXT] = {
          ...cur,
          aboard: nextAboard,
          boatEvents: [...cur.boatEvents, payload],
        } satisfies AirborneBoatsState;
      },
    });

    r.event<BoatEvent>({
      type: 'asl.boat.unloaded',
      apply(d, payload) {
        const cur = (d.ext[AIRBORNE_BOATS_EXT] as AirborneBoatsState | undefined) ?? EMPTY_STATE;
        const nextAboard = { ...cur.aboard };
        if (payload.unit) delete nextAboard[payload.unit];
        d.ext[AIRBORNE_BOATS_EXT] = {
          ...cur,
          aboard: nextAboard,
          boatEvents: [...cur.boatEvents, payload],
        } satisfies AirborneBoatsState;
      },
    });

    r.event<BoatEvent>({
      type: 'asl.boat.beached',
      apply(d, payload) {
        const cur = (d.ext[AIRBORNE_BOATS_EXT] as AirborneBoatsState | undefined) ?? EMPTY_STATE;
        const nextBeached = { ...cur.beached };
        if (payload.beached) {
          nextBeached[payload.boat] = true;
        } else {
          delete nextBeached[payload.boat];
        }
        d.ext[AIRBORNE_BOATS_EXT] = {
          ...cur,
          beached: nextBeached,
          boatEvents: [...cur.boatEvents, payload],
        } satisfies AirborneBoatsState;
      },
    });

    r.event<GliderLandEvent>({
      type: 'asl.glider.landed',
      apply(d, payload) {
        const cur = (d.ext[AIRBORNE_BOATS_EXT] as AirborneBoatsState | undefined) ?? EMPTY_STATE;
        d.ext[AIRBORNE_BOATS_EXT] = {
          ...cur,
          gliderLandings: [...cur.gliderLandings, payload],
        } satisfies AirborneBoatsState;
      },
    });

    r.event<ParadropEvent>({
      type: 'asl.paradrop.landed',
      apply(d, payload) {
        const cur = (d.ext[AIRBORNE_BOATS_EXT] as AirborneBoatsState | undefined) ?? EMPTY_STATE;
        d.ext[AIRBORNE_BOATS_EXT] = {
          ...cur,
          paradrops: [...cur.paradrops, payload],
        } satisfies AirborneBoatsState;
      },
    });

    // Keep boat Passengers co-located when their carrying boat moves (ASLRB E5.3).
    r.on<{ id: PieceId; loc: Piece['loc'] }>({
      id: 'asl.airborneBoats.followBoatMove',
      event: 'piece.moved',
      handler(ctx, ev) {
        if (ev.payload.loc.kind !== 'hex') return;
        const passengers = boatPassengers(ctx, ev.payload.id);
        for (const pid of passengers) {
          const p = ctx.state.pieces[pid];
          if (p && hexOf(ctx.state, p) !== ev.payload.loc.hex) {
            ctx.emit('piece.moved', { id: pid, loc: ev.payload.loc });
          }
        }
      },
    });

    // Action: boat.load
    r.action<BoatLoadAction>({
      type: 'boat.load',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if ((env.state.phase !== 'MPh' && env.state.phase !== 'APh') || d.owner !== env.state.attacker) {
          return [];
        }
        const pieces = Object.values(env.state.pieces).sort(byId);
        const boats = pieces.filter((p) => p.side === d.owner && p.loc.kind === 'hex' && boatKindOf(env, p) !== null);
        if (boats.length === 0) return [];
        const out: { type: 'boat.load'; unit: PieceId; boat: PieceId }[] = [];
        for (const u of pieces) {
          if (u.side !== d.owner || u.loc.kind !== 'hex' || !isPersonnelUnit(env, u)) continue;
          for (const b of boats) {
            if (!boatLoadIllegal(env, u.id, b.id, d.owner)) {
              out.push({ type: 'boat.load', unit: u.id, boat: b.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return boatLoadIllegal(env, a.unit, a.boat, a.side);
      },
      resolve(ctx, a) {
        const boat = pieceOf(ctx, a.boat);
        const unit = pieceOf(ctx, a.unit);
        const boatHex = hexOf(ctx.state, boat)!;
        if (hexOf(ctx.state, unit) !== boatHex) {
          ctx.emit('piece.moved', { id: a.unit, loc: boat.loc });
        }
        setTags(ctx, a.unit, { aboardBoat: a.boat });
        ctx.emit('asl.boat.loaded', {
          kind: 'loaded',
          boat: a.boat,
          unit: a.unit,
          hex: boatHex,
        } satisfies BoatEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: boat.unload
    r.action<BoatUnloadAction>({
      type: 'boat.unload',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if ((env.state.phase !== 'MPh' && env.state.phase !== 'APh') || d.owner !== env.state.attacker) {
          return [];
        }
        const { aboard } = airborneBoatsState(env);
        const out: { type: 'boat.unload'; unit: PieceId }[] = [];
        for (const unitId of Object.keys(aboard).sort()) {
          if (!boatUnloadIllegal(env, unitId, d.owner)) {
            out.push({ type: 'boat.unload', unit: unitId });
          }
        }
        return out;
      },
      validate(env, a) {
        return boatUnloadIllegal(env, a.unit, a.side);
      },
      resolve(ctx, a) {
        const boatId = airborneBoatsState(ctx).aboard[a.unit]!;
        const boat = pieceOf(ctx, boatId);
        const hex = hexOf(ctx.state, boat);
        setTags(ctx, a.unit, { aboardBoat: null });
        ctx.emit('asl.boat.unloaded', {
          kind: 'unloaded',
          boat: boatId,
          unit: a.unit,
          hex,
        } satisfies BoatEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: boat.beach
    r.action<BoatBeachAction>({
      type: 'boat.beach',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if ((env.state.phase !== 'MPh' && env.state.phase !== 'APh') || d.owner !== env.state.attacker) {
          return [];
        }
        const out: { type: 'boat.beach'; boat: PieceId; beached: boolean }[] = [];
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== d.owner || boatKindOf(env, p) === null) continue;
          for (const beached of [true, false]) {
            if (!boatBeachIllegal(env, p.id, beached, d.owner)) {
              out.push({ type: 'boat.beach', boat: p.id, beached });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return boatBeachIllegal(env, a.boat, a.beached, a.side);
      },
      resolve(ctx, a) {
        const boat = pieceOf(ctx, a.boat);
        const hex = hexOf(ctx.state, boat);
        setTags(ctx, a.boat, { beached: a.beached ? true : null });
        ctx.emit('asl.boat.beached', {
          kind: a.beached ? 'beached' : 'unbeached',
          boat: a.boat,
          hex,
          beached: a.beached,
        } satisfies BoatEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: glider.land
    r.action<GliderLandAction>({
      type: 'glider.land',
      decisionKinds: [PHASE_DECISION],
      legal() {
        // Glider landing targets are open-ended map hexes; validated explicitly via validate().
        return [];
      },
      validate(env, a) {
        return gliderLandIllegal(env, a.glider, a.targetHex, a.side);
      },
      resolve(ctx, a) {
        const wind = windOf(ctx);
        const windDir = wind.dir ?? 0;
        const driftDr = ctx.roll('Glider Landing colored dr', 1).total;
        const drift = gliderLandingDrift(driftDr, windDir);
        const landingHex = stepHexes(ctx, a.targetHex, drift.dir, drift.hexes);

        ctx.emit('piece.moved', { id: a.glider, loc: { kind: 'hex', hex: landingHex } });

        const crashDr = ctx.roll('Glider Crash dr', 1).total;
        const result = gliderCrashOutcome(ctx, landingHex, crashDr);

        if (result.eliminated) {
          setTags(ctx, a.glider, { gliderLanded: true, wreck: true });
        } else if (result.outcome === 'damaged') {
          setTags(ctx, a.glider, { gliderLanded: true, gliderDamaged: true });
        } else {
          setTags(ctx, a.glider, { gliderLanded: true });
        }

        ctx.emit('asl.glider.landed', {
          glider: a.glider,
          targetHex: a.targetHex,
          landingHex,
          driftDr,
          driftHexes: drift.hexes,
          driftDir: drift.dir,
          crashDr,
          crashDrm: result.terrainDrm,
          finalCrashDr: result.finalDr,
          outcome: result.outcome,
          passengerNmc: result.passengerNmc,
          passengerCr: result.passengerCr,
          eliminated: result.eliminated,
        } satisfies GliderLandEvent);

        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: paradrop.drop
    r.action<ParadropAction>({
      type: 'paradrop.drop',
      decisionKinds: [PHASE_DECISION],
      legal() {
        // Paratroop drop targets are open-ended map hexes; validated explicitly via validate().
        return [];
      },
      validate(env, a) {
        return paradropIllegal(env, a.unit, a.targetHex, a.side);
      },
      resolve(ctx, a) {
        const wind = windOf(ctx);
        const windDir = wind.dir ?? 0;
        const driftDr = ctx.roll('Paratroop Drift dr', 1).total;
        const driftHexes = paradropDriftHexes(wind.force, driftDr);
        const landingHex = stepHexes(ctx, a.targetHex, windDir, driftHexes);

        ctx.emit('piece.moved', { id: a.unit, loc: { kind: 'hex', hex: landingHex } });
        setTags(ctx, a.unit, { paradropLanded: true, aerial: null });

        const landingDr = ctx.roll('Paratroop Landing DR').total;
        const result = paradropLandingOutcome(ctx, landingHex, landingDr);

        if (result.outcome === 'eliminated') {
          ctx.emit('piece.moved', { id: a.unit, loc: { kind: 'eliminated' } });
        } else if (result.outcome === 'cr') {
          ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, a.unit, result.reason);
          const remaining = ctx.state.pieces[a.unit];
          if (remaining && remaining.loc.kind !== 'eliminated' && !isBroken(remaining)) {
            ctx.proc<UnitFn>(MP.breakUnit)(ctx, a.unit, result.reason);
          }
        } else if (result.outcome === 'broken') {
          ctx.proc<UnitFn>(MP.breakUnit)(ctx, a.unit, result.reason);
        } else if (result.outcome === 'pinned') {
          ctx.proc<UnitFn>(MP.pin)(ctx, a.unit);
        }

        ctx.emit('asl.paradrop.landed', {
          unit: a.unit,
          targetHex: a.targetHex,
          landingHex,
          driftDr,
          driftHexes,
          windForce: wind.force,
          landingDr,
          outcome: result.outcome,
          hazardousTerrain: result.hazardousTerrain,
        } satisfies ParadropEvent);

        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });
  },
};
