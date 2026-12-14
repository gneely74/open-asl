import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, hexOf, isVehicleDef, statics } from '../common/pieces';
import type { HexsideObstacle } from '../common/statics';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { isWreck } from '../sk3/status';
import { CAVE_GONE, cavesParams } from '../sk4/caves';
import { removeFortification, roadblocks, wireAt } from './fortifications';
import { roadblockObstacles } from './roadblocks';

/*
 * Full ASL Chapter G Cave Complexes & Bulldozers (ASLRB G11, G15).
 *
 * - G11 Full Cave Complexes:
 *   - Caves provide +2 TEM to attacks entering through their Covered Arc (CA), are immune /
 *     impassable to attacks outside their CA (returning `null`), and receive no TEM against
 *     FT/DC attacks (full effect).
 *   - Caves belonging to the same Cave Complex are connected by hidden subterranean tunnels
 *     (G11.8): Good Order Infantry of the cave-owning side may move between connected caves
 *     during their MPh or APh via `cave.moveComplex` (G11.82), emerging concealed (G11.75).
 * - G15 Bulldozers & Armored Bulldozers:
 *   - Unarmored bulldozers (G15.11), armored bulldozers (G15.12), and tankdozers (G15.13).
 *   - The dozer blade grants a front hull AF bonus (+2 for unarmored bulldozers, +4 for armored
 *     bulldozers / tankdozers) and HD-like front protection against front hull hits (G15.2).
 *   - Mobile, non-TI bulldozers may attempt MPh clearance (`dozer.clear`) of Wire, Panjis,
 *     Roadblocks, Walls, or Rubble Trail Breaks with a Clearance DR modified by -5 (G15.2,
 *     G15.4, B24.7; Final DR <= 2 clears the obstacle / establishes a Trail Break).
 */

export const CAVES_DOZERS_EXT = 'asl.cavesAndDozers';

export type DozerObstacle = 'rubble' | 'wire' | 'roadblock' | 'panji' | 'wall';

export interface CaveComplexRecord {
  /** Unique identifier for this Cave Complex (ASLRB G11.2, G11.8). */
  id: string;
  /** Cave hexes connected to this Cave Complex via hidden subterranean tunnels. */
  caves: HexId[];
  /** Side that owns and may use this Cave Complex (optional; unrestricted when omitted). */
  side?: SideId;
  /** Optional per-cave Covered Arc hexes (ASLRB G11.12). */
  ca?: Record<HexId, HexId[]>;
}

export interface CaveComplexMoveEvent {
  unit: PieceId;
  fromCave: HexId;
  toCave: HexId;
  complexId: string | null;
  phase: string;
  concealed: boolean;
}

export interface DozerClearEvent {
  vehicle: PieceId;
  targetHex: HexId;
  obstacle: DozerObstacle;
  roll: number;
  drm: number;
  finalDr: number;
  cleared: boolean;
  reason: string;
}

export interface CavesDozersState {
  /** Cave Complexes in play (ASLRB G11.2, G11.8). */
  complexes: CaveComplexRecord[];
  /** Recorded Cave Complex subterranean tunnel movements. */
  complexMoves: CaveComplexMoveEvent[];
  /** Recorded Bulldozer obstacle clearance attempts (ASLRB G15.2, G15.4). */
  clearances: DozerClearEvent[];
}

export type CaveComplexMoveAction = Action & {
  type: 'cave.moveComplex';
  unit: PieceId;
  fromCave: HexId;
  toCave: HexId;
};

export type DozerClearAction = Action & {
  type: 'dozer.clear';
  vehicle: PieceId;
  targetHex: HexId;
  obstacle: DozerObstacle;
};

const EMPTY_STATE: CavesDozersState = {
  complexes: [],
  complexMoves: [],
  clearances: [],
};

const DOZER_CLEAR_DRM = -5;
const DOZER_CLEAR_THRESHOLD = 2;

/** Current Cave Complexes & Bulldozers extension state from `state.ext[CAVES_DOZERS_EXT]`. */
export function cavesDozersState(env: QueryEnv): CavesDozersState {
  return (env.state.ext[CAVES_DOZERS_EXT] as CavesDozersState | undefined) ?? EMPTY_STATE;
}

function isCaveEliminated(env: QueryEnv, hex: HexId): boolean {
  return env.state.hexMarkers[hex]?.[CAVE_GONE] === true;
}

function isActiveCaveHex(env: QueryEnv, hex: HexId): boolean {
  if (isCaveEliminated(env, hex)) return false;
  if (cavesDozersState(env).complexes.some((c) => c.caves.includes(hex))) return true;
  if (env.state.hexMarkers[hex]?.['cave'] === true) return true;
  if (cavesParams(env)?.caves.includes(hex)) return true;
  return terrainOf(env, hex).id === 'cave';
}

function findConnectingComplex(
  env: QueryEnv,
  fromCave: HexId,
  toCave: HexId,
): CaveComplexRecord | null {
  for (const complex of cavesDozersState(env).complexes) {
    if (complex.caves.includes(fromCave) && complex.caves.includes(toCave)) {
      return complex;
    }
  }
  return null;
}

function isInfantryPiece(env: QueryEnv, p: Piece): boolean {
  return !isVehicleDef(defOf(env, p)) && (!!mmc(env, p) || !!smc(env, p));
}

/**
 * Cave TEM for an attack targeting `caveHex` (ASLRB G11.6):
 * - Outside the cave's Covered Arc (`throughCa === false`): returns `null` (immune / impassable).
 * - Through the cave's Covered Arc (`throughCa === true`): returns `+2` TEM, or `0` for FT/DC
 *   attacks (which receive full effect with no cave TEM).
 * - Non-cave or eliminated cave hexes return `0`.
 */
export function caveTem(
  env: QueryEnv,
  caveHex: HexId,
  throughCa: boolean,
  opts?: { ftOrDc?: boolean },
): number | null {
  if (!isActiveCaveHex(env, caveHex)) return 0;
  if (!throughCa) return null;
  if (opts?.ftOrDc) return 0;
  return 2;
}

/**
 * True if `fromCave` and `toCave` are distinct, standing caves connected by hidden subterranean
 * tunnels within the same Cave Complex (ASLRB G11.8).
 */
export function caveComplexConnected(env: QueryEnv, fromCave: HexId, toCave: HexId): boolean {
  if (fromCave === toCave) return false;
  if (isCaveEliminated(env, fromCave) || isCaveEliminated(env, toCave)) return false;
  if (findConnectingComplex(env, fromCave, toCave) !== null) return true;
  const q = cavesParams(env);
  return !!q && q.caves.includes(fromCave) && q.caves.includes(toCave);
}

/**
 * Why `unitId` of `side` may not move from `fromCave` to `toCave` via a Cave Complex tunnel,
 * or `null` if legal (ASLRB G11.7, G11.73, G11.82).
 */
export function caveComplexMoveIllegal(
  env: QueryEnv,
  unitId: PieceId,
  fromCave: HexId,
  toCave: HexId,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') {
    return "Cave Complex movement is only allowed during the owner's MPh or APh (ASLRB G11.82)";
  }
  if (side !== env.state.attacker) {
    return 'Only the phasing ATTACKER may move through a Cave Complex during their MPh/APh (ASLRB G11.82)';
  }
  const u = env.state.pieces[unitId];
  if (!u || u.loc.kind === 'eliminated') return 'Unit is not in play (ASLRB G11.82)';
  if (!isInfantryPiece(env, u)) {
    return 'Only Infantry may move through a Cave Complex (ASLRB G11.7)';
  }
  if (u.side !== side) return 'Not your unit (ASLRB G11.82)';
  if (isBroken(u)) return 'A broken unit may not move through a Cave Complex (ASLRB G11.73)';
  if (isPinned(u)) return 'A pinned unit may not move through a Cave Complex (ASLRB G11.82)';
  if (!isGoodOrder(env, u)) {
    return 'Only Good Order Infantry may move through a Cave Complex (ASLRB G11.82)';
  }
  if (u.loc.kind !== 'hex' || hexOf(env.state, u) !== fromCave) {
    return `Unit is not in source cave hex ${fromCave} (ASLRB G11.82)`;
  }
  if (fromCave === toCave) {
    return 'Destination cave must differ from source cave (ASLRB G11.82)';
  }
  if (isCaveEliminated(env, fromCave) || isCaveEliminated(env, toCave)) {
    return 'Cannot move to or from an eliminated cave (ASLRB G11.8)';
  }
  if (!caveComplexConnected(env, fromCave, toCave)) {
    return `Caves ${fromCave} and ${toCave} are not connected in the same Cave Complex (ASLRB G11.8)`;
  }
  const complex = findConnectingComplex(env, fromCave, toCave);
  const ownerSide = complex?.side ?? cavesParams(env)?.side;
  if (ownerSide && u.side !== ownerSide) {
    return 'Only the cave-owning side may use this Cave Complex (ASLRB G11.7)';
  }
  return null;
}

/** True if `vehicleId` is any type of bulldozer (unarmored, armored, or tankdozer; ASLRB G15.1). */
export function isBulldozer(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || p.loc.kind === 'eliminated') return false;
  const d = defOf(env, p);
  if (!isVehicleDef(d)) return false;
  if (
    p.tags['bulldozer'] === true ||
    p.tags['armoredBulldozer'] === true ||
    p.tags['tankdozer'] === true ||
    p.tags['dozer'] === true
  ) {
    return true;
  }
  return /\b(dozer|bulldozer|tankdozer)\b/i.test(d.name);
}

/** True if `vehicleId` is an Armored Bulldozer or Tankdozer (ASLRB G15.12–G15.13). */
export function isArmoredBulldozer(env: QueryEnv, vehicleId: PieceId): boolean {
  if (!isBulldozer(env, vehicleId)) return false;
  const p = env.state.pieces[vehicleId]!;
  if (p.tags['unarmored'] === true) return false;
  if (
    p.tags['armoredBulldozer'] === true ||
    p.tags['tankdozer'] === true ||
    p.tags['armored'] === true
  ) {
    return true;
  }
  const d = defOf(env, p);
  if (isVehicleDef(d)) {
    if (/\b(armored\s+(bull)?dozer|tankdozer|sherman\s+dozer)\b/i.test(d.name)) {
      return true;
    }
    if (!d.unarmored && d.af.hull.front > 0 && p.tags['bulldozer'] !== true) {
      return true;
    }
  }
  return false;
}

/**
 * Front hull Armor Factor bonus / HD-like protection provided by a bulldozer's blade (ASLRB G15.2):
 * - `+4` for an Armored Bulldozer or Tankdozer on a front hull hit.
 * - `+2` for an Unarmored Bulldozer on a front hull hit.
 * - `0` for non-front-hull hits, non-bulldozers, or wrecked/eliminated vehicles.
 */
export function dozerBladeAfBonus(
  env: QueryEnv,
  vehicleId: PieceId,
  frontHullHit: boolean,
): number {
  if (!frontHullHit) return 0;
  if (!isBulldozer(env, vehicleId)) return 0;
  const p = env.state.pieces[vehicleId]!;
  if (isWreck(p)) return 0;
  return isArmoredBulldozer(env, vehicleId) ? 4 : 2;
}

function hasWallAtHex(env: QueryEnv, hex: HexId): boolean {
  if (env.state.hexMarkers[hex]?.['wall'] === true) return true;
  if (terrainOf(env, hex).id === 'wall') return true;
  const hexsideObs: HexsideObstacle[] = env.query('los.hexsides', {}, []);
  return hexsideObs.some((o) => (o.a === hex || o.b === hex) && (o.kind === 'wall' || o.kind === 'hedge'));
}

function hasObstacleAtHex(env: QueryEnv, hex: HexId, obstacle: DozerObstacle): boolean {
  const markers = env.state.hexMarkers[hex];
  const terrainId = terrainOf(env, hex).id;
  switch (obstacle) {
    case 'rubble':
      return terrainId.startsWith('rubble') || markers?.['rubble'] === true;
    case 'wire':
      return wireAt(env, hex) !== null || markers?.['wire'] === true;
    case 'roadblock':
      return (
        roadblockObstacles(env).some((o) => o.a === hex || o.b === hex) ||
        markers?.['roadblock'] === true ||
        terrainId === 'roadblock'
      );
    case 'panji':
      return markers?.['panji'] === true || terrainId === 'panji';
    case 'wall':
      return hasWallAtHex(env, hex);
  }
}

/**
 * Why `vehicleId` of `side` may not attempt bulldozer clearance of `obstacle` at `targetHex`,
 * or `null` if legal (ASLRB G15.2, G15.4).
 */
export function dozerClearIllegal(
  env: QueryEnv,
  vehicleId: PieceId,
  targetHex: HexId,
  obstacle: DozerObstacle,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return "Bulldozer clearance is only allowed during the ATTACKER's MPh (ASLRB G15.4)";
  }
  if (side !== env.state.attacker) {
    return 'Only the phasing ATTACKER may perform bulldozer clearance during their MPh (ASLRB G15.4)';
  }
  const v = env.state.pieces[vehicleId];
  if (!v || v.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB G15.4)';
  if (!isBulldozer(env, vehicleId)) return 'Only a bulldozer may perform dozer clearance (ASLRB G15.2)';
  if (v.side !== side) return 'Not your bulldozer (ASLRB G15.4)';
  if (isWreck(v)) return 'A wrecked bulldozer cannot perform clearance (ASLRB G15.2)';
  if (v.tags['immob'] === true || v.tags['immobilized'] === true) {
    return 'An immobilized bulldozer cannot perform clearance (ASLRB G15.2)';
  }
  if (v.tags['bog'] === true || v.tags['bogged'] === true) {
    return 'A bogged bulldozer cannot perform clearance (ASLRB G15.2)';
  }
  if (
    v.tags['abandoned'] === true ||
    v.tags['stun'] === true ||
    v.tags['stunned'] === true ||
    v.tags['shock'] === true
  ) {
    return 'Bulldozer crew cannot perform clearance while abandoned, stunned, or shocked (ASLRB G15.2)';
  }
  if (v.tags['ti'] === true) {
    return 'A TI bulldozer cannot declare another clearance attempt (ASLRB G15.2)';
  }
  if (
    v.tags['tankdozer'] === true &&
    (v.tags['prepFired'] === true || v.tags['fired'] === true)
  ) {
    return 'A tankdozer may not doze during a Player Turn in which it has fired (ASLRB G15.13)';
  }
  const map = statics(env).map;
  if (!map.hex(targetHex)) return `Invalid target hex "${targetHex}" (ASLRB G15.4)`;
  const vHex = hexOf(env.state, v)!;
  if (vHex !== targetHex && !map.neighbors(vHex).includes(targetHex)) {
    return `Bulldozer in ${vHex} must be in or adjacent to ${targetHex} to clear ${obstacle} (ASLRB G15.4)`;
  }
  if (!hasObstacleAtHex(env, targetHex, obstacle)) {
    return `No ${obstacle} obstacle present at ${targetHex} (ASLRB G15.4)`;
  }
  return null;
}

function applyObstacleCleared(ctx: Ctx, targetHex: HexId, obstacle: DozerObstacle): void {
  switch (obstacle) {
    case 'rubble':
      ctx.emit('hex.marker', { hex: targetHex, key: 'trailBreak', value: true });
      break;
    case 'wire': {
      const w = wireAt(ctx, targetHex);
      if (w) removeFortification(ctx, w.id, 'Cleared by bulldozer (ASLRB G15.23)');
      if (ctx.state.hexMarkers[targetHex]?.['wire'] === true) {
        ctx.emit('hex.marker', { hex: targetHex, key: 'wire', value: null });
      }
      break;
    }
    case 'roadblock': {
      const rbObs = roadblockObstacles(ctx).find((o) => o.a === targetHex || o.b === targetHex);
      if (rbObs) {
        const fort = roadblocks(ctx).find((r) => r.id === rbObs.id);
        if (fort) removeFortification(ctx, fort.id, 'Cleared by bulldozer (ASLRB G15.2)');
      }
      if (ctx.state.hexMarkers[targetHex]?.['roadblock'] === true) {
        ctx.emit('hex.marker', { hex: targetHex, key: 'roadblock', value: null });
      }
      break;
    }
    case 'panji':
      ctx.emit('hex.marker', { hex: targetHex, key: 'panji', value: null });
      ctx.emit('hex.marker', { hex: targetHex, key: 'panjiCleared', value: true });
      break;
    case 'wall':
      if (ctx.state.hexMarkers[targetHex]?.['wall'] === true) {
        ctx.emit('hex.marker', { hex: targetHex, key: 'wall', value: null });
      }
      ctx.emit('hex.marker', { hex: targetHex, key: 'wallBreached', value: true });
      break;
  }
}

export const aslCavesDozersModule: RuleModule = {
  id: 'asl.cavesAndDozers',
  ref: 'ASLRB G11, G15',
  summary:
    'Full ASL Chapter G Cave Complexes (CA TEM, hidden subterranean tunnel movement) and Bulldozers / Armored Bulldozers (blade front hull AF bonus and MPh obstacle clearance).',
  requires: ['common.pieces', 'sk1.status', 'sk1.terrain'],
  install(r) {
    r.event<CaveComplexMoveEvent>({
      type: 'asl.cave.complexMoved',
      apply(d, payload) {
        const cur = (d.ext[CAVES_DOZERS_EXT] as CavesDozersState | undefined) ?? EMPTY_STATE;
        d.ext[CAVES_DOZERS_EXT] = {
          ...cur,
          complexMoves: [...cur.complexMoves, payload],
        } satisfies CavesDozersState;
      },
    });

    r.event<DozerClearEvent>({
      type: 'asl.dozer.cleared',
      apply(d, payload) {
        const cur = (d.ext[CAVES_DOZERS_EXT] as CavesDozersState | undefined) ?? EMPTY_STATE;
        d.ext[CAVES_DOZERS_EXT] = {
          ...cur,
          clearances: [...cur.clearances, payload],
        } satisfies CavesDozersState;
      },
    });

    // Action: cave.moveComplex (ASLRB G11.82)
    r.action<CaveComplexMoveAction>({
      type: 'cave.moveComplex',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if ((env.state.phase !== 'MPh' && env.state.phase !== 'APh') || d.owner !== env.state.attacker) {
          return [];
        }
        const st = cavesDozersState(env);
        const allCaves = new Set<HexId>();
        for (const c of st.complexes) {
          for (const h of c.caves) allCaves.add(h);
        }
        for (const h of cavesParams(env)?.caves ?? []) allCaves.add(h);
        if (allCaves.size < 2) return [];

        const caveList = [...allCaves].sort();
        const out: { type: 'cave.moveComplex'; unit: PieceId; fromCave: HexId; toCave: HexId }[] = [];
        for (const u of Object.values(env.state.pieces).sort(byId)) {
          if (u.side !== d.owner || u.loc.kind !== 'hex' || !isInfantryPiece(env, u)) continue;
          const fromCave = hexOf(env.state, u)!;
          if (!allCaves.has(fromCave)) continue;
          for (const toCave of caveList) {
            if (toCave === fromCave) continue;
            if (!caveComplexMoveIllegal(env, u.id, fromCave, toCave, d.owner)) {
              out.push({ type: 'cave.moveComplex', unit: u.id, fromCave, toCave });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return caveComplexMoveIllegal(env, a.unit, a.fromCave, a.toCave, a.side);
      },
      resolve(ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const complex = findConnectingComplex(ctx, a.fromCave, a.toCave);
        const destLoc: Piece['loc'] =
          u.loc.kind === 'hex' && u.loc.sub
            ? { kind: 'hex', hex: a.toCave, sub: u.loc.sub }
            : { kind: 'hex', hex: a.toCave };
        ctx.emit('piece.moved', { id: a.unit, loc: destLoc });
        setTags(ctx, a.unit, { concealed: true });
        ctx.emit('asl.cave.complexMoved', {
          unit: a.unit,
          fromCave: a.fromCave,
          toCave: a.toCave,
          complexId: complex?.id ?? null,
          phase: ctx.state.phase,
          concealed: true,
        } satisfies CaveComplexMoveEvent);
        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });

    // Action: dozer.clear (ASLRB G15.2, G15.4)
    r.action<DozerClearAction>({
      type: 'dozer.clear',
      decisionKinds: [PHASE_DECISION],
      legal() {
        // Clearance target hexes and obstacles are validated explicitly via validate().
        return [];
      },
      validate(env, a) {
        return dozerClearIllegal(env, a.vehicle, a.targetHex, a.obstacle, a.side);
      },
      resolve(ctx, a) {
        const roll = ctx.roll(`Bulldozer Clearance DR (${a.obstacle})`).total;
        const drm = DOZER_CLEAR_DRM;
        const finalDr = roll + drm;
        const cleared = finalDr <= DOZER_CLEAR_THRESHOLD;

        if (cleared) {
          applyObstacleCleared(ctx, a.targetHex, a.obstacle);
        }
        setTags(ctx, a.vehicle, { ti: true, dozing: true });

        const reason = cleared
          ? `Bulldozer cleared ${a.obstacle} at ${a.targetHex} (DR ${roll}${drm} = ${finalDr} <= ${DOZER_CLEAR_THRESHOLD}; ASLRB G15.4)`
          : `Bulldozer failed to clear ${a.obstacle} at ${a.targetHex} (DR ${roll}${drm} = ${finalDr} > ${DOZER_CLEAR_THRESHOLD}; ASLRB G15.4)`;

        ctx.emit('asl.dozer.cleared', {
          vehicle: a.vehicle,
          targetHex: a.targetHex,
          obstacle: a.obstacle,
          roll,
          drm,
          finalDr,
          cleared,
          reason,
        } satisfies DozerClearEvent);

        ctx.popDecision();
        askPhaseOwner(ctx, a.side);
      },
    });
  },
};
