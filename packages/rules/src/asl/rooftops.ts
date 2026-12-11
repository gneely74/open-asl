import type { HexId, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { byId, statics } from '../common/pieces';
import { LEVEL_CHANGE_MF, hexOfLoc, locId, locKey, locOf, parseLoc, type LocId } from '../common/location';
import type { FireAttackCtx } from '../sk1/fire';
import { T, hasDm, isBroken, pieceOf, setTags } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { heightOf } from '../sk2/elevation';
import { dropConcealment } from '../sk4/concealment';
import { isRubbled } from './rubble';

/*
 * Full ASL Rooftops (ASLRB B23.8).
 *
 * - B23.8 Activation & Locations: Rooftops come into play only when SSR `rooftops` is active (`rooftopsActive`),
 *   on multi-story stone/wooden buildings (`hex.building.upper >= 1`, not rubbled per B23.86). Each eligible hex
 *   exposes `<hex>:roof` at elevation + upper + 0.5 (`roofHeight`), connected vertically to the top interior floor
 *   (`<hex>:<upper>`) only in stairwell hexes (`stairwell === 'printed' || stairwell === 'inherent'`), and
 *   horizontally to adjacent `<n>:roof` Locations of the same building at the same height.
 * - B23.81 TEM & Fire: Rooftops receive no building TEM; stone building rooftops receive +1 parapet TEM vs same- or
 *   lower-level fire (0 vs higher-level fire or Air Bursts), while wooden building rooftops have 0 TEM (Open Ground).
 * - B23.82 Concealment: Rooftop Locations are not Concealment Terrain outside setup (except Night/SSR), and units on
 *   a rooftop cannot gain Concealment.
 * - B23.83 / B23.85 Morale & Rally: No building rally bonus (-1) on a rooftop; any broken unit on a rooftop is
 *   automatically under DM.
 */

export const ROOFTOPS_MODULE = 'rooftops';

/** Whether the scenario SSR enables Rooftops (ASLRB B23.8). */
export const rooftopsActive = (env: QueryEnv): boolean =>
  statics(env).scenario.ssr.some((s) => s.module === ROOFTOPS_MODULE);

/** The Rooftop Location id of a hex (`<hex>:roof`, ASLRB B23.8). */
export const roofLoc = (hex: HexId): LocId => locId(hex, 0, 'roof');

/** Whether `loc` is a Rooftop Location (`<hex>:roof`, ASLRB B23.8). */
export const isRoofLoc = (loc: LocId): boolean => parseLoc(loc).sub === 'roof';

/** Whether `hex` currently has a playable Rooftop Location (ASLRB B23.8, B23.86). */
export function hasRooftop(env: QueryEnv, hex: HexId): boolean {
  if (!rooftopsActive(env)) return false;
  const h = statics(env).map.hex(hex);
  if (!h?.building || h.building.upper < 1) return false;
  return !isRubbled(env, hex);
}

/** Absolute LOS/Height Advantage level of a hex's rooftop: hex elevation + top floor + ½ level (ASLRB B23.8). */
export function roofHeight(env: QueryEnv, hex: HexId): number {
  const h = statics(env).map.hex(hex);
  return (h?.elevation ?? 0) + (h?.building?.upper ?? 1) + 0.5;
}

const hasStairwell = (env: QueryEnv, hex: HexId): boolean => {
  const sw = statics(env).map.hex(hex)?.building?.stairwell;
  return sw === 'printed' || sw === 'inherent';
};

const isStoneBuilding = (env: QueryEnv, hex: HexId): boolean => {
  const h = statics(env).map.hex(hex);
  if (!h) return false;
  return h.terrain === 'building-stone' || terrainOf(env, hex).id === 'building-stone';
};

const nightActive = (env: QueryEnv): boolean =>
  statics(env).scenario.ssr.some((s) => s.module === 'night' || (s.params as Record<string, unknown> | undefined)?.night === true);

function firedFromHigher(env: QueryEnv, attack: FireAttackCtx): boolean {
  if (attack.parts.length === 0) return false;
  const targetH = heightOf(env, attack.target);
  return attack.parts.every((p) => {
    const firer = env.state.pieces[p.firer];
    const from = firer ? locOf(env.state, firer) : null;
    return !!from && heightOf(env, from) > targetH;
  });
}

/** SSR marker module enabling Full ASL Rooftops (ASLRB B23.8). */
export const rooftopsSsrModule: RuleModule = {
  id: 'ssr.rooftops',
  ref: 'ASLRB B23.8',
  summary: 'Enables Full ASL Rooftops (ASLRB B23.8) by SSR.',
  install() {},
};

export const aslRooftopsModule: RuleModule = {
  id: 'asl.rooftops',
  ref: 'ASLRB B23.8',
  summary: 'Rooftop Locations (:roof), half-level height, stairwell adjacency, parapet TEM, no concealment gain, automatic DM.',
  requires: ['common.pieces', 'sk1.terrain', 'sk1.fire', 'sk1.rally', 'sk1.morale', 'sk2.elevation', 'asl.locations', 'asl.rubble'],
  install(r) {
    // ---------------------------------------------------------------- Locations, height & adjacency (B23.8)
    r.contribute({
      id: 'asl.rooftops.locations',
      query: 'hex.locations',
      ref: 'ASLRB B23.8',
      apply(v, { hex }, env) {
        if (!hasRooftop(env, hex)) return v;
        const loc = roofLoc(hex);
        return v.includes(loc) ? v : [...v, loc];
      },
    });

    r.contribute({
      id: 'asl.rooftops.height',
      query: 'loc.height',
      ref: 'ASLRB B23.8',
      apply(v, { loc }, env) {
        if (!isRoofLoc(loc)) return v;
        return roofHeight(env, hexOfLoc(loc));
      },
    });

    r.contribute({
      id: 'asl.rooftops.adjacent',
      query: 'loc.adjacent',
      ref: 'ASLRB B23.8',
      layer: 600,
      apply(v, { loc }, env) {
        const map = statics(env).map;
        if (isRoofLoc(loc)) {
          const hex = hexOfLoc(loc);
          if (!hasRooftop(env, hex)) return [];
          const h = map.hex(hex)!;
          const out: LocId[] = [];
          if (hasStairwell(env, hex)) {
            out.push(locId(hex, h.building!.upper));
          }
          const myHeight = roofHeight(env, hex);
          for (const n of map.neighbors(hex)) {
            if (!hasRooftop(env, n)) continue;
            const nh = map.hex(n);
            if (nh?.buildingId && h.buildingId && nh.buildingId === h.buildingId && roofHeight(env, n) === myHeight) {
              out.push(roofLoc(n));
            }
          }
          return out;
        }
        const parsed = parseLoc(loc);
        if (!parsed.sub) {
          const hex = parsed.hex;
          const h = map.hex(hex);
          if (h?.building && parsed.level === h.building.upper && hasRooftop(env, hex) && hasStairwell(env, hex)) {
            const rLoc = roofLoc(hex);
            return v.includes(rLoc) ? v : [...v, rLoc];
          }
        }
        return v;
      },
    });

    // ---------------------------------------------------------------- TEM, Open Ground & Fire (B23.81)
    r.contribute({
      id: 'asl.rooftops.tem',
      query: 'hex.tem',
      ref: 'ASLRB B23.81',
      layer: 900,
      apply(v, { hex }, env) {
        if (!isRoofLoc(hex)) return v;
        return isStoneBuilding(env, hexOfLoc(hex)) ? 1 : 0;
      },
    });

    r.contribute({
      id: 'asl.rooftops.open-ground',
      query: 'hex.openGround',
      ref: 'ASLRB B23.81',
      layer: 900,
      apply(v, { hex }, env) {
        if (!isRoofLoc(hex)) return v;
        return !isStoneBuilding(env, hexOfLoc(hex));
      },
    });

    // Stone rooftop +1 parapet TEM does not apply vs higher-level fire or Air Bursts (B23.81).
    r.suppress<'fire.drm'>({
      id: 'asl.rooftops.tem-higher-or-airburst',
      query: 'fire.drm',
      target: 'sk1.drm.tem',
      ref: 'ASLRB B23.81',
      label: 'no rooftop TEM vs higher fire / Air Burst',
      when: ({ attack }, env) => isRoofLoc(attack.target) && (!!attack.ordnance?.airBurst || firedFromHigher(env, attack)),
    });

    r.suppress<'ordnance.thDrm'>({
      id: 'asl.rooftops.th-tem-higher',
      query: 'ordnance.thDrm',
      target: 'sk2.th.tem',
      ref: 'ASLRB B23.81',
      label: 'no rooftop TEM vs higher fire',
      when: (sc, env) => isRoofLoc(sc.target) && heightOf(env, sc.loc ?? sc.hex) > heightOf(env, sc.target),
    });

    // Prevent Height Advantage from stacking on stone rooftops or giving +1 on wooden rooftops.
    r.suppress<'fire.unitDrm'>({
      id: 'asl.rooftops.no-height-advantage',
      query: 'fire.unitDrm',
      target: 'sk2.drm.height-advantage',
      ref: 'ASLRB B23.81',
      when: ({ attack }) => isRoofLoc(attack.target),
    });

    r.suppress<'ordnance.thDrm'>({
      id: 'asl.rooftops.th-no-height-advantage',
      query: 'ordnance.thDrm',
      target: 'sk2.th.heightAdvantage',
      ref: 'ASLRB B23.81',
      when: (sc) => isRoofLoc(sc.target),
    });

    // ---------------------------------------------------------------- Movement (B23.8)
    r.contribute({
      id: 'asl.rooftops.move-cost',
      query: 'move.cost',
      ref: 'ASLRB B23.8',
      layer: 50,
      apply(v, { from, to, loc }) {
        if (loc && isRoofLoc(loc) && from === to) return LEVEL_CHANGE_MF;
        return v;
      },
    });

    // ---------------------------------------------------------------- Concealment (B23.82)
    r.contribute({
      id: 'asl.rooftops.no-concealment-terrain',
      query: 'hex.concealmentTerrain',
      ref: 'ASLRB B23.82',
      layer: 900,
      apply(v, { hex }, env) {
        if (!isRoofLoc(hex)) return v;
        if (env.state.phase === 'setup' || nightActive(env)) return v;
        return false;
      },
    });

    r.on<{ units: PieceId[]; reason: string }>({
      id: 'asl.rooftops.no-concealment-gain',
      event: 'sk4.concealment.gained',
      handler(ctx, ev) {
        if (ev.payload.reason === 'setup' || nightActive(ctx)) return;
        const onRoof = ev.payload.units.filter((id) => {
          const p = ctx.state.pieces[id];
          const loc = p ? locOf(ctx.state, p) : null;
          return !!loc && isRoofLoc(loc);
        });
        if (onRoof.length > 0) dropConcealment(ctx, onRoof, 'rooftop');
      },
    });

    // ---------------------------------------------------------------- Rally & Automatic DM (B23.83, B23.85)
    r.suppress<'rally.drm'>({
      id: 'asl.rooftops.no-rally-cover',
      query: 'rally.drm',
      target: 'sk1.rally.cover',
      ref: 'ASLRB B23.83',
      label: 'no building rally bonus on rooftop',
      when: ({ unit }, env) => {
        const loc = locOf(env.state, pieceOf(env, unit));
        return !!loc && isRoofLoc(loc);
      },
    });

    r.contribute({
      id: 'asl.rooftops.dm-keep',
      query: 'rally.dmKeepIllegal',
      ref: 'ASLRB B23.83, B23.85',
      layer: 900,
      apply(v, { unit }, env) {
        const loc = locOf(env.state, pieceOf(env, unit));
        if (loc && isRoofLoc(loc)) return null;
        return v;
      },
    });

    // Any broken unit on a rooftop is automatically DM (B23.85).
    for (const event of ['piece.created', 'piece.moved', 'piece.tagged', 'turn.phaseStarted']) {
      r.on({
        id: `asl.rooftops.auto-dm.${event}`,
        event,
        handler(ctx) {
          for (const p of Object.values(ctx.state.pieces)
            .filter((x) => x.loc.kind === 'hex' && isRoofLoc(locKey(x.loc)) && isBroken(x) && !hasDm(x))
            .sort(byId)) {
            setTags(ctx, p.id, { [T.dm]: true });
          }
        },
      });
    }
  },
};
