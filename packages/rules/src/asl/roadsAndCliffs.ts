import { Layer, type Action, type Ctx, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { byId, statics } from '../common/pieces';
import { hexOfLoc, isGroundLoc, locOf } from '../common/location';
import { PHASE_DECISION } from '../common/turn';
import { eliminate } from '../sk1/morale';
import { moveState } from '../sk1/movement';
import { T, fireMarker, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { isRoadHex, terrainOf } from '../sk1/terrain';
import { levelOf } from '../sk2/elevation';
import { hasCliffBetween } from './terrainPack';

/*
 * Full ASL Roads, Runways, Cliffs & Railroads (ASLRB B4–B5, B7, B11.4, B32).
 *
 * - B4 Sunken Roads: -1 level Depression hex; +1 Depression TEM when target is IN the Depression
 *   and fire is not traced along the road; 2 MF for Infantry entering across a non-road hexside;
 *   vehicles may not enter/leave except across a road hexside (B4.42).
 * - B5 Elevated Roads: +1 level obstacle/elevation above base hex level; +1 crest/embankment TEM
 *   against lower-level fire (B5.2–B5.3).
 * - B7 Runways: ground level, 0 TEM, Open Ground for Interdiction/FFMO (B7.3); road movement rate
 *   along runway hexsides, Open Ground across non-runway hexsides (B7.4).
 * - B11.4 Cliff Climbing: Good Order, unpinned, non-CX Infantry may attempt `cliff.climb` across an
 *   adjacent cliff hexside during the MPh at the cost of all MF (B11.43). Rolls a 2d6 Falling DR
 *   (B11.41): ≤ 9 succeeds (places unit on Climb counter / advances 1 level and completes climb when
 *   reaching destination level), 10–11 stalls (remains Climbing in place), ≥ 12 falls (eliminated).
 *   Climbing units suffer -2 Hazardous Movement DRM (B11.42) and are eliminated if broken (B11.42).
 * - B32 Railroads: Four types — GLRR (level 0), EmRR (+0.5 level Hillock/embankment, +1 TEM),
 *   SuRR (-1 level Depression, +1 TEM in Depression), ElRR (+1 level, +1 TEM). MF/MP entry costs
 *   and vehicle Bog Check (ElRR non-RR hexside) follow the B32.3 Railroad Movement Costs Chart.
 */

export const ROADS_CLIFFS_EXT = 'asl.roadsAndCliffs';
export const CLIMBING_TAG = 'climbing';

export type RailroadKind = 'glrr' | 'emrr' | 'surr' | 'elrr';

export interface RailroadEntryCost {
  kind: RailroadKind | null;
  cost: number;
  bogCheck: boolean;
  impassable: boolean;
}

export interface ClimbRecord {
  from: HexId;
  to: HexId;
  level: number;
  targetLevel: number;
}

export interface RoadsCliffsState {
  climbing: Record<PieceId, ClimbRecord>;
}

const EMPTY_STATE: RoadsCliffsState = { climbing: {} };

export type CliffClimbAction = Action & {
  type: 'cliff.climb';
  unit: PieceId;
  to: HexId;
};

export interface CliffClimbedEvent {
  unit: PieceId;
  from: HexId;
  to: HexId;
  dr: number;
  outcome: 'climbing' | 'climbed' | 'stalled' | 'fell';
  level?: number;
  targetLevel?: number;
  eliminated?: boolean;
}

const SPECIAL_ROAD_TERRAINS = new Set([
  'sunken-road',
  'sunken_road',
  'elevated-road',
  'elevated_road',
  'runway',
  'glrr',
  'emrr',
  'surr',
  'elrr',
]);

const hexData = (env: QueryEnv, hex: HexId) => {
  const map = statics(env).map;
  return map.hex(hex) ?? map.offboardHex(hex);
};

const hasAnyFeature = (env: QueryEnv, hex: HexId, names: readonly string[]): boolean => {
  const features = hexData(env, hex)?.features;
  if (!features || features.length === 0) return false;
  return features.some((f) => names.includes(f.toLowerCase()));
};

const rawTerrain = (env: QueryEnv, hex: HexId): string => (hexData(env, hex)?.terrain ?? '').toLowerCase();

/** Current roads/cliffs extension state from `state.ext[ROADS_CLIFFS_EXT]`. */
export const roadsCliffsState = (env: QueryEnv): RoadsCliffsState =>
  (env.state.ext[ROADS_CLIFFS_EXT] as RoadsCliffsState | undefined) ?? EMPTY_STATE;

/** Whether `hex` is a Sunken Road hex (ASLRB B4). */
export function isSunkenRoad(env: QueryEnv, hex: HexId): boolean {
  const t = rawTerrain(env, hex);
  if (t === 'sunken-road' || t === 'sunken_road') return true;
  return hasAnyFeature(env, hex, ['sunken-road', 'sunken_road', 'road:sunken']);
}

/** Whether `hex` is an Elevated Road hex (ASLRB B5). */
export function isElevatedRoad(env: QueryEnv, hex: HexId): boolean {
  const t = rawTerrain(env, hex);
  if (t === 'elevated-road' || t === 'elevated_road') return true;
  return hasAnyFeature(env, hex, ['elevated-road', 'elevated_road', 'road:elevated']);
}

/** Whether `hex` is a Runway hex (ASLRB B7). */
export function isRunway(env: QueryEnv, hex: HexId): boolean {
  if (rawTerrain(env, hex) === 'runway') return true;
  return hasAnyFeature(env, hex, ['runway', 'road:runway']);
}

/** The Railroad type in `hex` (`'glrr' | 'emrr' | 'surr' | 'elrr'`), or `null` if none (ASLRB B32.1). */
export function railroadKindAt(env: QueryEnv, hex: HexId): RailroadKind | null {
  const t = rawTerrain(env, hex);
  if (t === 'glrr' || t === 'emrr' || t === 'surr' || t === 'elrr') return t;
  const features = hexData(env, hex)?.features;
  if (!features) return null;
  for (const raw of features) {
    const f = raw.toLowerCase();
    if (f === 'glrr' || f === 'rr:glrr') return 'glrr';
    if (f === 'emrr' || f === 'rr:emrr') return 'emrr';
    if (f === 'surr' || f === 'rr:surr') return 'surr';
    if (f === 'elrr' || f === 'rr:elrr') return 'elrr';
  }
  if (features.some((f) => f.toLowerCase() === 'railroad' || f.toLowerCase() === 'rr')) return 'glrr';
  return null;
}

/**
 * Road/Railroad/Runway TEM in `hex` (ASLRB B4, B5, B7, B32):
 * - Sunken Road / SuRR: +1 Depression TEM when `targetInDepression` is true (default true), 0 when false (fire along road).
 * - Elevated Road / EmRR / ElRR: +1 crest/embankment TEM.
 * - Runway / GLRR / other: 0 TEM (Open Ground).
 */
export function roadTerrainTem(env: QueryEnv, hex: HexId, targetInDepression = true): number {
  if (isRunway(env, hex)) return 0;
  if (isSunkenRoad(env, hex)) return targetInDepression ? 1 : 0;
  if (isElevatedRoad(env, hex)) return 1;
  const rr = railroadKindAt(env, hex);
  if (rr === 'surr') return targetInDepression ? 1 : 0;
  if (rr === 'emrr' || rr === 'elrr') return 1;
  return 0;
}

/**
 * MF/MP entry cost and vehicle Bog Check requirement for entering a Railroad hex (ASLRB B32.3, B32.33).
 *
 * Per the B32.3 Railroad Movement Costs Chart (for base terrain COT):
 * - Along track (across a RR hexside): Infantry = 1 MF; Vehicle = 2 MP (no bog check).
 * - Across non-RR hexside:
 *   - GLRR: Infantry = COT (1), Vehicle = 1 + COT (2), no bog check.
 *   - EmRR: Infantry = 1 + COT (2), Vehicle = 2 + COT (3), bog check required for non-road crossing.
 *   - ElRR: Infantry = 2 * COT (2), Vehicle = 5 + COT (6), bog check required (B32.33).
 *   - SuRR: Infantry = 1 + COT (2), Vehicle = Infinity (impassable across non-RR hexside, B4.42/B32.11).
 */
export function railroadEntryCost(
  env: QueryEnv,
  hex: HexId,
  isVehicle: boolean,
  alongTrack: boolean,
): RailroadEntryCost {
  const kind = railroadKindAt(env, hex);
  const cot = statics(env).map.hex(hex) ? Math.max(1, terrainOf(env, hex).mf) : 1;
  if (!kind) {
    return { kind: null, cost: cot, bogCheck: false, impassable: false };
  }

  if (!isVehicle) {
    if (alongTrack) return { kind, cost: 1, bogCheck: false, impassable: false };
    switch (kind) {
      case 'glrr':
        return { kind, cost: cot, bogCheck: false, impassable: false };
      case 'emrr':
      case 'surr':
        return { kind, cost: cot + 1, bogCheck: false, impassable: false };
      case 'elrr':
        return { kind, cost: cot * 2, bogCheck: false, impassable: false };
    }
  }

  // Vehicle entry costs (B32.3)
  if (alongTrack) {
    return { kind, cost: 2, bogCheck: false, impassable: false };
  }
  switch (kind) {
    case 'glrr':
      return { kind, cost: 1 + cot, bogCheck: false, impassable: false };
    case 'emrr':
      return { kind, cost: 2 + cot, bogCheck: true, impassable: false };
    case 'elrr':
      return { kind, cost: 5 + cot, bogCheck: true, impassable: false };
    case 'surr':
      return { kind, cost: Infinity, bogCheck: false, impassable: true };
  }
}

/** Whether piece `p` is currently Climbing a cliff hexside (ASLRB B11.4). */
export const isClimbing = (p: Piece | undefined): boolean => Boolean(p?.tags[CLIMBING_TAG]);

/**
 * Why `unitId` may not attempt `cliff.climb` toward `toHex` right now, or `null` if legal (ASLRB B11.4, B11.42–B11.43).
 * Requires: MPh, active attacker side, Good Order unpinned Infantry, non-CX (unless already Climbing),
 * adjacent across a cliff hexside, and full MF allotment available (unmoved, did not Prep Fire).
 */
export function cliffClimbIllegal(
  env: QueryEnv,
  unitId: PieceId,
  toHex: HexId,
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') return 'Cliff Climbing may only be attempted during the MPh (ASLRB B11.432)';
  if (side !== env.state.attacker) return 'Not your phase';
  const p = env.state.pieces[unitId];
  if (!p) return `Unknown unit ${unitId}`;
  if (p.side !== side) return `${unitId} is not yours`;
  if (!mmc(env, p) && !smc(env, p)) return `Only Infantry may Climb a cliff hexside (ASLRB B11.4)`;
  if (!isGoodOrder(env, p) || isBroken(p) || isPinned(p)) {
    return `${unitId} must be Good Order and unpinned to Climb (ASLRB B11.4)`;
  }
  const alreadyClimbing = isClimbing(p);
  if (!alreadyClimbing && p.tags[T.cx]) {
    return `${unitId} cannot begin Climbing while CX (ASLRB B11.4)`;
  }
  const loc = locOf(env.state, p);
  if (!loc || !isGroundLoc(loc)) return `${unitId} is not on the map`;
  const fromHex = hexOfLoc(loc);
  const map = statics(env).map;
  if (!map.hex(toHex)) return `Unknown destination hex ${toHex}`;
  if (map.distance(fromHex, toHex) !== 1) return `${toHex} is not adjacent to ${fromHex} (ASLRB B11.4)`;
  if (!hasCliffBetween(env, fromHex, toHex)) return `No cliff hexside between ${fromHex} and ${toHex} (ASLRB B11.4)`;

  const ms = moveState(env);
  if (ms) {
    if (ms.vehicle) return 'Vehicles cannot Climb cliffs (ASLRB B11.4)';
    if (!ms.units.includes(unitId)) return `${unitId} is not in the active moving stack`;
    if ((ms.spent[unitId] ?? 0) > 0) return 'Climbing requires all of a unit\'s MF allotment (ASLRB B11.43)';
  } else {
    if (p.tags[T.moved]) return `${unitId} has already moved this phase (ASLRB B11.43)`;
    if (fireMarker(p) || p.tags[T.firedSw]) return `${unitId} fired in the PFPh and cannot Climb`;
  }

  return null;
}

/**
 * Hazardous Movement fire DRM for a Climbing unit (-2 while Climbing, 0 otherwise; ASLRB B11.42, A4.62).
 */
export function climbingFireDrm(env: QueryEnv, unitId: PieceId): number {
  return isClimbing(env.state.pieces[unitId]) ? -2 : 0;
}

const isAlongRailroad = (env: QueryEnv, from: HexId | null | undefined, to: HexId): boolean => {
  if (!from) return false;
  const map = statics(env).map;
  if (map.distance(from, to) !== 1) return false;
  return railroadKindAt(env, from) !== null && railroadKindAt(env, to) !== null;
};

const isViaRoadHexside = (env: QueryEnv, from: HexId | null | undefined, to: HexId): boolean => {
  if (!from) return false;
  const map = statics(env).map;
  if (map.roadHexside?.(from, to)) return true;
  return isRoadHex(env, from) && isRoadHex(env, to);
};

function clearClimbRecord(ctx: Ctx, unit: PieceId) {
  if (!(unit in roadsCliffsState(ctx).climbing)) return;
  ctx.emit('asl.roadsAndCliffs.clear', { unit });
}

export const aslRoadsAndCliffsModule: RuleModule = {
  id: 'asl.roadsAndCliffs',
  ref: 'ASLRB B4–B5, B7, B11.4, B32',
  summary:
    'Full ASL Sunken Roads (B4), Elevated Roads (B5), Runways (B7), Cliff Climbing (B11.4), and Railroads (B32: GLRR/EmRR/SuRR/ElRR).',
  requires: ['sk1.terrain', 'sk1.movement', 'sk1.fire', 'sk1.morale', 'sk2.elevation'],
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<CliffClimbedEvent>({
      type: 'asl.cliff.climbed',
      apply(d, p) {
        const cur = (d.ext[ROADS_CLIFFS_EXT] as RoadsCliffsState | undefined) ?? EMPTY_STATE;
        const nextClimbing = { ...cur.climbing };
        if (p.outcome === 'climbing' || p.outcome === 'stalled') {
          nextClimbing[p.unit] = {
            from: p.from,
            to: p.to,
            level: p.level ?? 0,
            targetLevel: p.targetLevel ?? 0,
          };
        } else {
          delete nextClimbing[p.unit];
        }
        if (Object.keys(nextClimbing).length > 0) {
          d.ext[ROADS_CLIFFS_EXT] = { climbing: nextClimbing };
        } else {
          delete d.ext[ROADS_CLIFFS_EXT];
        }
      },
    });

    r.event<{ unit: PieceId }>({
      type: 'asl.roadsAndCliffs.clear',
      apply(d, p) {
        const cur = d.ext[ROADS_CLIFFS_EXT] as RoadsCliffsState | undefined;
        if (!cur || !(p.unit in cur.climbing)) return;
        const nextClimbing = { ...cur.climbing };
        delete nextClimbing[p.unit];
        if (Object.keys(nextClimbing).length > 0) {
          d.ext[ROADS_CLIFFS_EXT] = { climbing: nextClimbing };
        } else {
          delete d.ext[ROADS_CLIFFS_EXT];
        }
      },
    });

    // ---------------------------------------------------------------- Fallback terrain
    r.contribute({
      id: 'asl.roadsAndCliffs.fallbackTerrain',
      query: 'hex.terrain',
      layer: Layer.Base,
      when: ({ hex }, env) => {
        const raw = statics(env).map.hex(hex)?.terrain?.toLowerCase();
        return !!raw && SPECIAL_ROAD_TERRAINS.has(raw) && !statics(env).terrain[raw];
      },
      apply: () => 'open',
    });

    // ---------------------------------------------------------------- Elevation (B4.2, B5.2, B32.1)
    r.contribute({
      id: 'asl.roadsAndCliffs.height',
      query: 'loc.height',
      ref: 'ASLRB B4.2, B5.2, B32.1',
      apply(v, { loc }, env) {
        if (!isGroundLoc(loc)) return v;
        const hex = hexOfLoc(loc);
        const base = levelOf(env, hex);
        if (isSunkenRoad(env, hex)) return base - 1;
        if (isElevatedRoad(env, hex)) return base + 1;
        const rr = railroadKindAt(env, hex);
        if (rr === 'surr') return base - 1;
        if (rr === 'emrr') return base + 0.5;
        if (rr === 'elrr') return base + 1;
        return v;
      },
    });

    // ---------------------------------------------------------------- Runway Open Ground (B7.3)
    r.contribute({
      id: 'asl.roadsAndCliffs.runwayOpenGround',
      query: 'hex.openGround',
      ref: 'ASLRB B7.3',
      when: ({ hex }, env) => isGroundLoc(hex) && isRunway(env, hexOfLoc(hex)),
      apply: () => true,
    });

    // ---------------------------------------------------------------- Movement costs (B4.41, B32.3)
    r.contribute({
      id: 'asl.roadsAndCliffs.sunkenRoadMf',
      query: 'move.cost',
      layer: Layer.Base + 5,
      ref: 'ASLRB B4.41',
      label: '2 MF entering Sunken Road across non-road hexside',
      when: ({ from, off, to, viaRoad }, env) =>
        isSunkenRoad(env, to) && !viaRoad && !isViaRoadHexside(env, from ?? off ?? null, to),
      apply: () => 2,
    });

    r.contribute({
      id: 'asl.roadsAndCliffs.railroadMf',
      query: 'move.cost',
      layer: Layer.Base + 5,
      ref: 'ASLRB B32.3',
      label: ({ to }, env) => `Railroad (${railroadKindAt(env, to)?.toUpperCase()})`,
      when: ({ to }, env) => railroadKindAt(env, to) !== null,
      apply: (_v, { from, off, to }, env) => {
        const along = isAlongRailroad(env, from ?? off ?? null, to);
        return railroadEntryCost(env, to, false, along).cost;
      },
    });

    // ---------------------------------------------------------------- Vehicle restrictions & Bog (B4.42, B32.3, B32.33)
    r.contribute({
      id: 'asl.roadsAndCliffs.sunkenVehicleIllegal',
      query: 'vehicle.stepIllegal',
      ref: 'ASLRB B4.42, B32.11',
      when: ({ ms, to }, env) => {
        const src = ms.hex ?? ms.off ?? null;
        if (isSunkenRoad(env, to) && !isViaRoadHexside(env, src, to)) return true;
        if (railroadKindAt(env, to) === 'surr' && !isAlongRailroad(env, src, to) && !isViaRoadHexside(env, src, to)) {
          return true;
        }
        return false;
      },
      apply: (v) => v ?? 'Vehicles may only enter a Sunken Road or SuRR across a road/RR hexside (ASLRB B4.42, B32.11)',
    });

    r.contribute({
      id: 'asl.roadsAndCliffs.railroadBog',
      query: 'vehicle.bogIn',
      ref: 'ASLRB B32.33',
      when: ({ hex, turn }, env) => {
        if (turn) return false;
        const rr = railroadKindAt(env, hex);
        if (rr !== 'emrr' && rr !== 'elrr') return false;
        const ms = moveState(env);
        if (!ms) return true;
        if (ms.viaRoad) return false;
        return !isAlongRailroad(env, ms.hex ?? ms.off ?? null, hex);
      },
      apply: () => true,
    });

    // ---------------------------------------------------------------- B11.4 Cliff Climbing Action
    r.action<CliffClimbAction>({
      type: 'cliff.climb',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const side = env.state.attacker;
        const map = statics(env).map;
        const ms = moveState(env);
        const unitIds = ms
          ? ms.units
          : Object.values(env.state.pieces)
              .filter((p) => p.side === side && p.loc.kind === 'hex')
              .sort(byId)
              .map((p) => p.id);
        const out: { type: 'cliff.climb'; unit: PieceId; to: HexId }[] = [];
        for (const unit of unitIds) {
          const p = env.state.pieces[unit];
          if (!p || p.loc.kind !== 'hex') continue;
          for (const nb of map.neighbors(p.loc.hex)) {
            if (!cliffClimbIllegal(env, unit, nb, side)) {
              out.push({ type: 'cliff.climb', unit, to: nb });
            }
          }
        }
        return out;
      },
      validate: (env, a) => cliffClimbIllegal(env, a.unit, a.to, a.side),
      resolve(ctx, a) {
        const p = pieceOf(ctx, a.unit);
        const fromHex = hexOfLoc(locOf(ctx.state, p)!);
        const existing = roadsCliffsState(ctx).climbing[a.unit];
        const startLevel = existing ? existing.level : levelOf(ctx, fromHex);
        const targetLevel = levelOf(ctx, a.to);

        const roll = ctx.roll(`Cliff Climbing Falling DR for ${a.unit} (${fromHex} → ${a.to})`);
        const dr = roll.total;

        // B11.41: Final DR ≥ 12 → unit (and possessed SW) falls and is eliminated.
        if (dr >= 12) {
          ctx.emit('asl.cliff.climbed', {
            unit: a.unit,
            from: fromHex,
            to: a.to,
            dr,
            outcome: 'fell',
            eliminated: true,
          });
          setTags(ctx, a.unit, { [CLIMBING_TAG]: null });
          eliminate(ctx, a.unit, 'Fell while Climbing cliff (ASLRB B11.41)');
          return;
        }

        // B11.41: Final DR 10–11 → stalled in place, still considered Climbing, all MF spent.
        if (dr >= 10) {
          setTags(ctx, a.unit, { [CLIMBING_TAG]: true, [T.moved]: true });
          ctx.emit('asl.cliff.climbed', {
            unit: a.unit,
            from: fromHex,
            to: a.to,
            dr,
            outcome: 'stalled',
            level: startLevel,
            targetLevel,
          });
          return;
        }

        // B11.41 / B11.43: Final DR ≤ 9 → ascends/descends one level toward destination.
        const stepDir = targetLevel > startLevel ? 1 : targetLevel < startLevel ? -1 : 0;
        const nextLevel = startLevel + stepDir;

        if (isClimbing(p) && nextLevel === targetLevel) {
          // Completing climb off the Climb counter into the destination hex (B11.432, B11.434 CX).
          ctx.emit('piece.moved', { id: a.unit, loc: { kind: 'hex', hex: a.to } });
          setTags(ctx, a.unit, { [CLIMBING_TAG]: null, [T.cx]: true, [T.moved]: true });
          ctx.emit('asl.cliff.climbed', {
            unit: a.unit,
            from: fromHex,
            to: a.to,
            dr,
            outcome: 'climbed',
            level: targetLevel,
            targetLevel,
          });
          return;
        }

        // Placed on / advancing along Climb counter on the cliff hexside (B11.43).
        setTags(ctx, a.unit, { [CLIMBING_TAG]: true, [T.moved]: true });
        ctx.emit('asl.cliff.climbed', {
          unit: a.unit,
          from: fromHex,
          to: a.to,
          dr,
          outcome: 'climbing',
          level: nextLevel,
          targetLevel,
        });
      },
    });

    // ---------------------------------------------------------------- B11.42 Climbing Fire DRM (-2 Hazardous Movement)
    r.contribute({
      id: 'asl.roadsAndCliffs.climbingHazardousDrm',
      query: 'fire.unitDrm',
      ref: 'ASLRB B11.42, A4.62',
      label: '-2 Hazardous Movement (Climbing, ASLRB B11.42)',
      when: ({ unit }, env) => isClimbing(env.state.pieces[unit]),
      apply: (v) => v - 2,
    });

    // ---------------------------------------------------------------- B11.42 Elimination if broken while Climbing
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.roadsAndCliffs.breakEliminatesClimber',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T.broken] !== true) return;
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !isClimbing(p) || p.loc.kind !== 'hex') return;
        clearClimbRecord(ctx, ev.payload.id);
        eliminate(ctx, ev.payload.id, 'Broken while Climbing cliff (ASLRB B11.42)');
      },
    });

    r.on<{ id: PieceId }>({
      id: 'asl.roadsAndCliffs.clearOnEliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        clearClimbRecord(ctx, ev.payload.id);
      },
    });
  },
};
