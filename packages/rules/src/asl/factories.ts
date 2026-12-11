import type { HexId, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { sideToward } from '../common/hexCorners';
import { hexOfLoc, isGroundLoc, locId, locOf, parseLoc, type LocId } from '../common/location';
import { obstacleEffect } from '../common/losHeights';
import { statics } from '../common/pieces';
import { hexName } from '../labels';
import type { FireAttackCtx } from '../sk1/fire';
import { moveState } from '../sk1/movement';
import { pieceOf, sw } from '../sk1/status';
import { hasFeature, terrainOf, type LosTrace } from '../sk1/terrain';
import { heightOf } from '../sk2/elevation';
import { moverDef } from '../sk3/status';

/*
 * Full ASL Factories & Interior Factory Walls (ASLRB B23.74, B23.741, B23.742).
 *
 * - B23.74 Factory Detection & Interior: A building hex with the `'factory'` feature has no upper
 *   interior levels (ground level only, unless a hex explicitly carries a rooftop feature), while
 *   blocking external LOS as a 1.5-level (1-story, no printed stairwell) or 2.5-level (2-story,
 *   printed stairwell) obstacle.
 * - B23.741 LOS & TEM: Direct Fire traced entirely within contiguous hexes of the same Factory
 *   (`buildingId`) receives +1 Factory TEM instead of normal building TEM (+3 stone / +2 wood).
 *   LOS traced entirely within the same Factory is not blocked by intervening Factory hexes, each
 *   of which instead adds a +1 Factory LOS Hindrance. Indirect Fire and fire entering from outside
 *   the Factory receive normal building TEM.
 * - B23.742 Movement & Vehicular Entry: Infantry move between contiguous hexes of the same Factory
 *   for 1 MF. Tracked AFVs may enter a Factory hex through a vehicular-sized entrance (any
 *   non-walled factory hexside or road hexside) by paying half MP + Bog Check, overriding
 *   `noAfvBuildings` restrictions where applicable.
 */

type HexWithHexsides = { hexsides?: Record<number, string> };

const WALLED_KINDS = new Set(['wall', 'rowhouse', 'factory-wall', 'cliff']);

/** Whether `loc` is a Factory hex (a building hex with the `'factory'` feature; ASLRB B23.74). */
export function isFactoryHex(env: QueryEnv, loc: HexId | LocId): boolean {
  const hex = hexOfLoc(loc);
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  const isBuilding = h.terrain.startsWith('building') || !!h.buildingId;
  return isBuilding && hasFeature(env, hex, 'factory');
}

/**
 * External LOS obstacle height of a Factory hex in levels (ASLRB B23.74):
 * - `2.5` for a 2-story Factory (printed stairwell, `upper >= 2`, `obstacleHeight >= 2.5`, or
 *   `'factory:2-story'` / `'factory:2.5'` feature);
 * - `1.5` for a 1-story Factory;
 * - `0` for a non-Factory hex.
 */
export function factoryObstacleHeight(env: QueryEnv, loc: HexId | LocId): number {
  const hex = hexOfLoc(loc);
  if (!isFactoryHex(env, hex)) return 0;
  const h = statics(env).map.hex(hex)!;
  if (
    h.building?.stairwell === 'printed' ||
    (h.building?.upper ?? 0) >= 2 ||
    (h.obstacleHeight !== undefined && h.obstacleHeight >= 2.5) ||
    hasFeature(env, hex, 'factory:2-story') ||
    hasFeature(env, hex, 'factory:2.5')
  ) {
    return 2.5;
  }
  return 1.5;
}

/** True when the hexside between `a` and `b` has a wall, rowhouse wall, factory wall, or cliff. */
function hasWalledHexside(env: QueryEnv, a: HexId, b: HexId): boolean {
  if (a === b) return false;
  const map = statics(env).map;
  if (map.hexside?.(a, b)?.some((h) => WALLED_KINDS.has(h.kind))) return true;
  if (map.hexside?.(b, a)?.some((h) => WALLED_KINDS.has(h.kind))) return true;
  const ha = map.hex(a);
  const hb = map.hex(b);
  for (const kind of WALLED_KINDS) {
    if (ha?.features.includes(`${kind}:${b}`)) return true;
    if (hb?.features.includes(`${kind}:${a}`)) return true;
  }
  const sideAB = sideToward(map, a, b);
  const kindAB = sideAB !== null ? (ha as HexWithHexsides | undefined)?.hexsides?.[sideAB] : undefined;
  if (kindAB && WALLED_KINDS.has(kindAB)) return true;
  const sideBA = sideToward(map, b, a);
  const kindBA = sideBA !== null ? (hb as HexWithHexsides | undefined)?.hexsides?.[sideBA] : undefined;
  if (kindBA && WALLED_KINDS.has(kindBA)) return true;
  return false;
}

/** Whether two adjacent hexes belong to the same Factory and are not separated by a walled hexside. */
function sameFactoryHexside(env: QueryEnv, a: HexId, b: HexId): boolean {
  if (a === b) return false;
  const map = statics(env).map;
  if (!isFactoryHex(env, a) || !isFactoryHex(env, b)) return false;
  const ba = map.hex(a)?.buildingId;
  if (!ba || ba !== map.hex(b)?.buildingId) return false;
  if (map.distance(a, b) !== 1) return false;
  return !hasWalledHexside(env, a, b);
}

/**
 * Whether a LOS / Direct Fire trace from `fromLoc` to `toLoc` is traced entirely within contiguous
 * hexes of the same Factory `buildingId` (ASLRB B23.741).
 */
function isWithinSameFactory(env: QueryEnv, fromLoc: LocId, toLoc: LocId): boolean {
  if (!isGroundLoc(fromLoc) || !isGroundLoc(toLoc)) return false;
  const fromHex = hexOfLoc(fromLoc);
  const toHex = hexOfLoc(toLoc);
  if (!isFactoryHex(env, fromHex) || !isFactoryHex(env, toHex)) return false;
  const map = statics(env).map;
  const bId = map.hex(toHex)?.buildingId;
  if (fromHex === toHex) return true;
  if (!bId || map.hex(fromHex)?.buildingId !== bId) return false;
  const dist = map.distance(fromHex, toHex);
  if (dist === 1) return !hasWalledHexside(env, fromHex, toHex);
  const steps = map.lineSteps?.(fromHex, toHex) ?? [];
  return steps.every((step) => step.length > 0 && step.every((h) => isFactoryHex(env, h) && map.hex(h)?.buildingId === bId));
}

/**
 * Effective Factory TEM for an attack from `fromLoc` to `toLoc` (ASLRB B23.741):
 * - `+1` for Direct Fire traced entirely within the same Factory (`buildingId`);
 * - normal building TEM (`+3` stone / `+2` wood) for Indirect Fire, fire entering from outside
 *   the Factory, fire from another building, or non-Factory hexes.
 */
export function factoryTem(env: QueryEnv, fromLoc: LocId, toLoc: LocId, opts?: { indirect?: boolean }): number {
  const normalTem = env.query('hex.tem', { hex: toLoc }, terrainOf(env, toLoc).tem);
  if (opts?.indirect || !isFactoryHex(env, toLoc)) return normalTem;
  if (isWithinSameFactory(env, fromLoc, toLoc)) return 1;
  return normalTem;
}

/**
 * Whether `vehicleId` may enter Factory hex `to` from `from` (ASLRB B23.742):
 * tracked AFVs may enter a Factory hex through a vehicular-sized entrance (any non-walled factory
 * hexside or road hexside) by paying half MP + Bog Check, overriding `noAfvBuildings` restrictions.
 */
export function factoryVehicleEntryAllowed(env: QueryEnv, vehicleId: PieceId, from: HexId | null, to: HexId): boolean {
  if (!isFactoryHex(env, to)) return false;
  const p = env.state.pieces[vehicleId];
  const d = p ? moverDef(env, p) : null;
  if (!d || !d.tracked || d.unarmored) return false;
  if (!from) return true;
  const map = statics(env).map;
  if (map.roadHexside?.(from, to)) return true;
  return !hasWalledHexside(env, from, to);
}

/** Whether `attack` is a Direct Fire attack traced entirely within the same Factory (B23.741). */
function isDirectFireWithinFactory(env: QueryEnv, attack: FireAttackCtx): boolean {
  if (attack.ordnance?.indirect || attack.ordnance?.targetType === 'ITT') return false;
  if (attack.snap || attack.mine || attack.dc || attack.dcSet || attack.dcThrown) return false;
  if (attack.parts.length === 0) return false;
  if (attack.parts.some((p) => p.kind === 'sw' && sw(env, pieceOf(env, p.piece))?.type === 'FT')) return false;
  if (!isGroundLoc(attack.target) || !isFactoryHex(env, attack.target)) return false;
  return attack.parts.every((p) => {
    const fromLoc = locOf(env.state, pieceOf(env, p.firer)) ?? p.hex;
    return isWithinSameFactory(env, fromLoc, attack.target);
  });
}

export const aslFactoriesModule: RuleModule = {
  id: 'asl.factories',
  ref: 'ASLRB B23.74',
  summary: 'Full ASL Factories: single ground-level interior (no upper floors), 1.5/2.5-level external LOS obstacle, +1 interior Factory TEM, 1 MF interior movement, and tracked AFV vehicular entry with Bog Check.',
  requires: ['asl.locations', 'sk1.terrain', 'sk1.fire', 'sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    // ---------------------------------------------------------------- B23.74: No upper interior levels
    // Factories have a single open ground-level interior (suppress `asl.locations.upper-levels`),
    // while optional rooftop sub-Locations remain permitted when a hex explicitly carries `'rooftop'`.
    r.suppress<'hex.locations'>({
      id: 'asl.factories.no-upper-levels',
      query: 'hex.locations',
      target: 'asl.locations.upper-levels',
      ref: 'ASLRB B23.74',
      when: ({ hex }, env) => isFactoryHex(env, hex),
    });

    r.contribute({
      id: 'asl.factories.strip-interior-levels',
      query: 'hex.locations',
      layer: 50,
      ref: 'ASLRB B23.74',
      when: ({ hex }, env) => isFactoryHex(env, hex),
      apply(v, { hex }, env) {
        const filtered = v.filter((loc) => parseLoc(loc).level === 0);
        if (hasFeature(env, hex, 'rooftop')) {
          const roof = locId(hex, 0, 'roof');
          if (!filtered.includes(roof)) filtered.push(roof);
        }
        return filtered.length ? filtered : [hex];
      },
    });

    // ---------------------------------------------------------------- B23.74 / B23.741: Factory LOS
    // Internal LOS traced entirely within the same Factory is not blocked by the Factory itself;
    // each intervening Factory hex instead adds a +1 Factory LOS Hindrance (B23.741).
    r.suppress<'los.trace'>({
      id: 'asl.factories.no-entry-hexside-block',
      query: 'los.trace',
      target: 'asl.levels.los-entry-hexside',
      ref: 'ASLRB B23.741',
      when: ({ from, to }, env) => isWithinSameFactory(env, from, to),
    });

    r.contribute({
      id: 'asl.factories.interior-los',
      query: 'los.trace',
      layer: 5,
      ref: 'ASLRB B23.741',
      when: ({ from, to }, env) => hexOfLoc(from) !== hexOfLoc(to) && isWithinSameFactory(env, from, to),
      apply(v, { from, to }, env): LosTrace {
        const map = statics(env).map;
        const steps = map.lineSteps?.(hexOfLoc(from), hexOfLoc(to)) ?? [];
        if (steps.length === 0) return v;
        const parts: LosTrace['parts'] = steps.map((step) => ({
          label: '+1 Factory hindrance',
          hex: step[0]!,
          drm: 1,
          terrain: 'factory',
        }));
        return {
          clear: true,
          hindrance: parts.length,
          parts,
          ...(v.hexsides ? { hexsides: v.hexsides } : {}),
        };
      },
    });

    // External LOS crossing a Factory hex sees it as a 1.5-level (1-story) or 2.5-level (2-story)
    // obstacle even when `MapHex.obstacleHeight` is omitted (B23.74).
    r.contribute({
      id: 'asl.factories.external-los-obstacle',
      query: 'los.trace',
      layer: 15,
      ref: 'ASLRB B23.74',
      when: ({ from, to }, env) => hexOfLoc(from) !== hexOfLoc(to) && !isWithinSameFactory(env, from, to),
      apply(v, { from, to }, env): LosTrace {
        if (!v.clear) return v;
        const map = statics(env).map;
        const lo = Math.min(heightOf(env, from), heightOf(env, to));
        const hi = Math.max(heightOf(env, from), heightOf(env, to));
        const steps = map.lineSteps?.(hexOfLoc(from), hexOfLoc(to)) ?? [];
        for (const step of steps) {
          if (step.length === 0 || !step.every((h) => isFactoryHex(env, h))) continue;
          const top = Math.min(...step.map((h) => (map.hex(h)?.elevation ?? 0) + factoryObstacleHeight(env, h)));
          if (obstacleEffect(top, lo, hi) === 'blocks') {
            return {
              ...v,
              clear: false,
              blockedBy: `Factory in ${hexName(env, step[0]!)} (ASLRB B23.74)`,
            };
          }
        }
        return v;
      },
    });

    // ---------------------------------------------------------------- B23.741: Factory interior +1 TEM
    r.suppress<'fire.drm'>({
      id: 'asl.factories.suppress-building-tem',
      query: 'fire.drm',
      target: 'sk1.drm.tem',
      ref: 'ASLRB B23.741',
      when: ({ attack }, env) => isDirectFireWithinFactory(env, attack),
    });

    r.contribute({
      id: 'asl.factories.interior-tem',
      query: 'fire.drm',
      ref: 'ASLRB B23.741',
      label: '+1 TEM (Factory interior)',
      when: ({ attack }, env) => isDirectFireWithinFactory(env, attack),
      apply: (v) => v + 1,
    });

    // ---------------------------------------------------------------- B23.742: Infantry interior 1 MF
    r.contribute({
      id: 'asl.factories.infantry-interior-mf',
      query: 'move.cost',
      layer: 1,
      ref: 'ASLRB B23.742',
      label: '1 MF (Factory interior)',
      when: ({ unit, from, to, loc }, env) =>
        !moverDef(env, pieceOf(env, unit)) &&
        !!from &&
        isGroundLoc(loc ?? to) &&
        sameFactoryHexside(env, from, to),
      apply: () => 1,
    });

    // ---------------------------------------------------------------- B23.742: Vehicular entry & Bog
    // Override `noAfvBuildings` SSR when a tracked AFV enters a Factory through a valid entrance.
    r.suppress<'vehicle.stepIllegal'>({
      id: 'asl.factories.override-no-afv-buildings',
      query: 'vehicle.stepIllegal',
      target: 'ssr.no-afv-buildings.step',
      ref: 'ASLRB B23.742',
      when: ({ ms, to }, env) => {
        const vid = ms.units[0];
        return !!vid && factoryVehicleEntryAllowed(env, vid, ms.hex ?? ms.off ?? null, to);
      },
    });

    // Block vehicular entry into a Factory hex across a walled hexside (unless crossing a road hexside).
    r.contribute({
      id: 'asl.factories.walled-hexside',
      query: 'vehicle.stepIllegal',
      layer: 15,
      ref: 'ASLRB B23.742',
      when: ({ ms, to }, env) => {
        const from = ms.hex ?? ms.off ?? null;
        if (!from || !isFactoryHex(env, to)) return false;
        if (statics(env).map.roadHexside?.(from, to)) return false;
        return hasWalledHexside(env, from, to);
      },
      apply: (v) => v ?? 'Cannot enter a Factory hex across a walled hexside (ASLRB B23.742)',
    });

    // Entering or changing VCA inside a Factory hex calls for a Bog Check (B23.742).
    r.contribute({
      id: 'asl.factories.bog-in',
      query: 'vehicle.bogIn',
      ref: 'ASLRB B23.742',
      when: ({ hex }, env) => isFactoryHex(env, hex),
      apply: () => true,
    });

    // Moving from one Factory hex to another of the same Factory uses the +1 Factory Bog DRM
    // instead of the exterior building half-MP Bog DRM (B23.742).
    const interiorVehicleMove = (env: QueryEnv, hex: HexId): boolean => {
      const ms = moveState(env);
      return !!ms?.vehicle && !!ms.from && sameFactoryHexside(env, ms.from, hex);
    };

    r.suppress<'vehicle.bogDrm'>({
      id: 'asl.factories.suppress-exterior-bog-drm',
      query: 'vehicle.bogDrm',
      target: 'sk3.bog.half-mp',
      ref: 'ASLRB B23.742',
      when: ({ hex }, env) => interiorVehicleMove(env, hex),
    });

    r.contribute({
      id: 'asl.factories.interior-bog-drm',
      query: 'vehicle.bogDrm',
      ref: 'ASLRB B23.742',
      label: '+1 Factory interior (B23.742)',
      when: ({ hex }, env) => interiorVehicleMove(env, hex),
      apply: (v) => v + 1,
    });
  },
};
