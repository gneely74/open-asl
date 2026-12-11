import { Layer, type Action, type Ctx, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { byId, personnelAt, statics } from '../common/pieces';
import { hexOfLoc, levelOfLoc, locId, type LocId } from '../common/location';
import { PHASE_DECISION } from '../common/turn';
import { P as MP, type CheckOutcome, type CheckUnitFn, type FlushFn } from '../sk1/morale';
import { MOVE_ENTERED, inPlaceIllegal, moveInternals, moveLoc, moveState, type MoveEnteredFn } from '../sk1/movement';
import { T, hasDm, isBroken, isCx, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { smokeIn, terrainOf, type LosTrace } from '../sk1/terrain';
import { scenarioDate } from '../sk2/ammo';
import { isEntrenched } from './entrenchments';
import { FIRE_PROC, burnable, type TryFlameFn } from './fire';
import { isPillboxLoc } from './fortifications';
import { ecState, windAt } from './wind';

/*
 * White Phosphorus (WP) in full ASL (ASLRB A24.3, A24.31, A24.32, A25.34, A25.46).
 *
 * - **WP Smoke Markers & Hindrance (A24.3):** fresh WP and ½" WP grenades give a +2 LOS Hindrance DRM
 *   (+1 when Dispersed; +1 extra when firing out of a WP hex, capped at +3 per hex / +4 firing out).
 *   Fresh ⅝" WP disperses at the start of the next PFPh (and is removed on the following PFPh);
 *   ½" WP grenades are removed at the end of the Player Turn. Entering a WP hex costs +1 MF (part of COT,
 *   A24.7) unless Smoke in that hex already added +1 MF.
 * - **WP NMC (A24.31):** placing WP in a Location, or Infantry moving into a Location containing WP,
 *   forces every non-immune Infantry unit there to take a Normal Morale Check (`reason: 'WP'`) with the
 *   Location's positive TEM (+1 if in a pillbox/entrenchment) as a DRM and NO leadership DRM. Units that
 *   fail are broken and marked DM (A10.62).
 * - **WP Kindling / Flame (A24.32):** placing WP in burnable terrain triggers a Flame DR via `asl/fire.ts`
 *   with `source: 'wp'` (-1 DRM unless Very Dry; -2 in a building).
 * - **Infantry WP Grenades (A24.3, A25.34, A25.46):** US (`am`) and British (`br`, 1944+) squads with a
 *   Smoke exponent ≥ 2 may attempt to place ½" WP grenades (`move.wp`) during the MPh (1 MF in own hex,
 *   2 MF in an adjacent hex; dr ≤ Smoke exponent − 1; on success places ½" WP, triggers WP NMC and WP Flame).
 */

export const WP_EXT = 'asl.wp';

export interface WpMarker {
  hex: HexId;
  level: number;
  dispersed: boolean;
  grenade?: boolean;
  side?: SideId;
}

export interface PlaceWpOpts {
  level?: number;
  dispersed?: boolean;
  grenade?: boolean;
  side?: SideId;
  noNmc?: boolean;
  noFlame?: boolean;
}

export interface WpNmcOpts {
  /** Restrict the NMC to these units (e.g. movers entering a WP Location). */
  units?: PieceId[];
}

export type WpAction = Action & { type: 'move.wp'; to: HexId; unit: PieceId };

/** All WP markers currently on the map. */
export const wpMarkers = (env: QueryEnv): WpMarker[] => (env.state.ext[WP_EXT] as WpMarker[] | undefined) ?? [];

/** WP markers in `hex` (at `level` if specified, otherwise at any level). */
export const wpAt = (env: QueryEnv, hex: HexId, level?: number): WpMarker[] =>
  wpMarkers(env).filter((m) => m.hex === hex && (level === undefined || m.level === level));

/** Total WP LOS Hindrance DRM of a hex (+2 fresh / grenade, +1 dispersed, capped at +3 per hex; A24.2, A24.3). */
export function wpDrm(env: QueryEnv, hex: HexId): number {
  const sum = wpAt(env, hex).reduce((n, m) => n + (m.dispersed ? 1 : 2), 0);
  return Math.min(3, sum);
}

/** WP grenade placement exponent for a unit: Smoke exponent − 1 (A24.3). */
function wpExponent(env: QueryEnv, piece: Piece): number {
  const m = mmc(env, piece);
  if (!m) return 0;
  const smoke = env.query('unit.smoke', { unit: piece.id }, m.smoke ?? 0);
  return Math.max(0, smoke - 1);
}

/**
 * Whether `piece` is eligible to attempt Infantry WP grenade placement (A24.3, A25.34, A25.46):
 * US (`am`) squads and British (`br`, 1944+ or undated scenarios) squads with a WP exponent ≥ 1 (Smoke exponent ≥ 2).
 */
export function canThrowWpGrenade(env: QueryEnv, piece: Piece): boolean {
  const m = mmc(env, piece);
  if (!m || m.kind !== 'squad') return false;
  if (wpExponent(env, piece) < 1) return false;
  if (m.nationality === 'am') return true;
  if (m.nationality === 'br') {
    const { year } = scenarioDate(env);
    return year === undefined || year >= 1944;
  }
  return false;
}

/** Why `unit` may not attempt to place WP grenades in `to` right now, or null if legal. */
export function wpGrenadeIllegal(env: QueryEnv, unit: PieceId, to: HexId): string | null {
  const ms = moveState(env);
  if (!ms || !ms.hex) return 'No stack is moving on the map';
  if (!ms.units.includes(unit)) return 'Unit is not moving';
  const p = env.state.pieces[unit];
  if (!p) return 'Unit not found';
  if (!canThrowWpGrenade(env, p)) return 'Unit cannot place WP grenades (ASLRB A24.3, A25.34, A25.46)';
  if (ms.smokeTriedBy?.includes(unit)) return 'This unit has already attempted Smoke this MPh';
  if (to !== ms.hex && !statics(env).map.neighbors(ms.hex).includes(to)) return 'WP target must be own or adjacent hex';
  const why = env.query('move.smokeIllegal', { ms, target: to }, null);
  if (why) return why;
  if (windAt(env, to).force === 'heavy') return 'Heavy Winds: no SMOKE may be placed (ASLRB A24.6)';
  const adjacent = env.query('move.smokeAdjacent', { ms, target: to }, to !== ms.hex);
  const cost = adjacent ? 2 : 1;
  const left = moveInternals.remaining(ms, unit);
  if (left < cost) {
    return `Not enough MF: WP grenades into ${to} cost ${cost} MF (1 MF in own hex, 2 MF adjacent) and ${unit} has ${left} left`;
  }
  return inPlaceIllegal(env, ms, cost);
}

/**
 * Run a WP Normal Morale Check (A24.31) on Infantry in `loc` (or on `opts.units` if specified):
 * - DRM = positive TEM of the Location (or +1 if in a pillbox/entrenchment).
 * - NO leadership DRM applies.
 * - Broken units are marked DM (A10.62).
 */
export function wpNmc(ctx: Ctx, loc: LocId, opts: WpNmcOpts = {}): Record<PieceId, CheckOutcome> {
  const targets = opts.units
    ? [...opts.units]
        .filter((id) => {
          const p = ctx.state.pieces[id];
          return !!p && p.loc.kind === 'hex' && (!!mmc(ctx, p) || !!smc(ctx, p));
        })
        .sort()
    : personnelAt(ctx, loc)
        .sort(byId)
        .map((p) => p.id);

  const outcomes: Record<PieceId, CheckOutcome> = {};
  const baseTem = Math.max(0, ctx.query('hex.tem', { hex: loc }, 0));

  for (const id of targets) {
    const p = ctx.state.pieces[id];
    if (!p || p.loc.kind === 'eliminated') continue;
    const fortTem = isPillboxLoc(loc) || isEntrenched(p) ? 1 : 0;
    const mod = Math.max(baseTem, fortTem);
    outcomes[id] = ctx.proc<CheckUnitFn>(MP.checkUnit)(ctx, id, {
      kind: 'MC',
      mod,
      leaderDrm: 0,
      reason: 'WP',
    });
    const after = ctx.state.pieces[id];
    if (after && after.loc.kind !== 'eliminated' && isBroken(after) && !hasDm(after)) {
      setTags(ctx, id, { [T.dm]: true });
    }
  }
  if (targets.length > 0) ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
  return outcomes;
}

/**
 * Place a WP marker in `hex` (at `opts.level ?? 0`), then trigger:
 * 1. WP NMC (A24.31) on all Infantry in that Location (unless `opts.noNmc`).
 * 2. WP Flame check (A24.32) via `asl/fire.ts` (`source: 'wp'`) if the Location is burnable (unless `opts.noFlame`).
 */
export function placeWp(ctx: Ctx, hex: HexId, opts: PlaceWpOpts = {}): WpMarker {
  const marker: WpMarker = {
    hex,
    level: opts.level ?? 0,
    dispersed: opts.dispersed ?? false,
    ...(opts.grenade ? { grenade: true } : {}),
    ...(opts.side ? { side: opts.side } : {}),
  };
  ctx.emit('asl.wp.placed', { marker });
  const loc: LocId = marker.level > 0 ? locId(hex, marker.level) : hex;
  if (!opts.noNmc) wpNmc(ctx, loc);
  if (!opts.noFlame && burnable(ctx, loc)) {
    const isBuilding = terrainOf(ctx, loc).id.startsWith('building');
    const veryDry = ecState(ctx)?.ec === 'veryDry';
    const drm = isBuilding ? -2 : veryDry ? 0 : -1;
    ctx.proc<TryFlameFn>(FIRE_PROC.tryFlame)(ctx, loc, { source: 'wp', drm });
  }
  return marker;
}

export const aslWpModule: RuleModule = {
  id: 'asl.wp',
  ref: 'ASLRB A24.3',
  summary: 'White Phosphorus (WP): WP smoke hindrance, dispersal, +1 MF entry cost, WP NMC, WP Kindling/Flame, and Infantry WP grenades (A24.3, A24.31, A24.32, A25.34, A25.46).',
  requires: ['sk1.terrain', 'sk1.movement', 'sk1.morale', 'asl.fire'],
  install(r) {
    r.event<{ marker: WpMarker }>({
      type: 'asl.wp.placed',
      apply(d, p) {
        const list = (d.ext[WP_EXT] as WpMarker[] | undefined) ?? [];
        d.ext[WP_EXT] = [...list, p.marker];
      },
    });
    r.event<{ markers: WpMarker[] }>({
      type: 'asl.wp.updated',
      apply(d, p) {
        if (p.markers.length > 0) d.ext[WP_EXT] = p.markers;
        else delete d.ext[WP_EXT];
      },
    });
    r.event<{ unit: PieceId; to: HexId; dr: number; placed: boolean }>({
      type: 'asl.wp.grenade',
      apply() {},
    });

    // ---------------------------------------------------------------- Dispersal & removal (A24.3)
    // Fresh ⅝" WP disperses at the start of the next PFPh; already-dispersed WP and grenades come off.
    r.on<{ phase: string; attacker: SideId }>({
      id: 'asl.wp.disperse',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'PFPh') return;
        const cur = wpMarkers(ctx);
        if (cur.length === 0) return;
        const next: WpMarker[] = [];
        let changed = false;
        for (const m of cur) {
          if (m.grenade) {
            changed = true;
            continue;
          }
          if (m.side && m.side !== ev.payload.attacker) {
            next.push(m);
            continue;
          }
          changed = true;
          if (!m.dispersed) next.push({ ...m, dispersed: true });
        }
        if (changed) ctx.emit('asl.wp.updated', { markers: next });
      },
    });

    // ½" WP grenades are removed at the end of the Player Turn.
    r.on({
      id: 'asl.wp.grenade-expire',
      event: 'turn.playerTurn',
      handler(ctx) {
        const cur = wpMarkers(ctx);
        if (!cur.some((m) => m.grenade)) return;
        ctx.emit('asl.wp.updated', { markers: cur.filter((m) => !m.grenade) });
      },
    });

    // ---------------------------------------------------------------- +1 MF entering WP (A24.7)
    r.contribute({
      id: 'asl.wp.move-cost',
      query: 'move.cost',
      layer: Layer.Base + 10,
      ref: 'ASLRB A24.7',
      label: '+1 MF entering WP',
      when: ({ to, noSmoke }, env) => !noSmoke && !smokeIn(env, to) && wpAt(env, to).length > 0,
      apply: (v) => v + 1,
    });

    // ---------------------------------------------------------------- LOS Hindrance (A24.3, A24.8)
    r.contribute({
      id: 'asl.los.wp',
      query: 'los.trace',
      layer: 200,
      ref: 'ASLRB A24.3, A24.8',
      apply(v, c, env): LosTrace {
        if (!v.clear || c.noSmoke) return v;
        if (wpMarkers(env).length === 0) return v;
        const [from, to] = [hexOfLoc(c.from), hexOfLoc(c.to)];
        const parts = [...v.parts];
        const already = (h: HexId) =>
          parts.filter((p) => p.hex === h && !p.terrain && /Smoke|Blaze|WP/.test(p.label)).reduce((a, p) => a + p.drm, 0);

        if (wpAt(env, from).length > 0) {
          const raw = wpDrm(env, from) + 1;
          const add = Math.min(raw, Math.max(0, 4 - already(from)));
          if (add > 0) parts.push({ label: `+${add} firing out of WP`, hex: from, drm: add });
        }

        const map = statics(env).map;
        const steps = map.lineSteps
          ? map.lineSteps(from, to)
          : map.los(from, to).crossed.filter((x) => x.hex !== from && x.hex !== to).map((x) => [x.hex]);
        const allSteps = c.noTargetSmoke || to === from ? steps : [...steps, [to]];
        for (const step of allSteps) {
          const h = step
            .filter((x) => wpAt(env, x).length > 0)
            .sort((x, y) => wpDrm(env, y) - wpDrm(env, x))[0];
          if (!h) continue;
          const raw = wpDrm(env, h);
          const add = Math.min(raw, Math.max(0, 3 - already(h)));
          if (add > 0) {
            const ms = wpAt(env, h);
            const label = ms.length === 1 && ms[0]!.dispersed ? 'Dispersed WP' : 'WP';
            parts.push({ label: `+${add} ${label}`, hex: h, drm: add });
          }
        }
        return parts.length === v.parts.length ? v : { ...v, parts, hindrance: parts.reduce((a, p) => a + p.drm, 0) };
      },
    });

    // ---------------------------------------------------------------- WP NMC on entry (A24.31)
    r.procedure<MoveEnteredFn>(MOVE_ENTERED, (next) => (ctx, ms) => {
      next?.(ctx, ms);
      const cur = moveState(ctx);
      if (!cur?.hex || cur.vehicle) return;
      const loc = moveLoc(cur);
      if (!loc) return;
      const hex = hexOfLoc(loc);
      const level = levelOfLoc(loc);
      if (wpAt(ctx, hex, level).length === 0) return;
      const movers = cur.units.filter((id) => {
        const p = ctx.state.pieces[id];
        return !!p && p.loc.kind === 'hex' && (!!mmc(ctx, p) || !!smc(ctx, p));
      });
      if (movers.length === 0) return;
      wpNmc(ctx, loc, { units: movers });
      moveInternals.pruneMovers(ctx);
    });

    // ---------------------------------------------------------------- Assault Movement in-place option
    r.contribute({
      id: 'asl.wp.more-to-do',
      query: 'move.moreToDo',
      apply(v, _ctx, env) {
        if (v) return v;
        const ms = moveState(env);
        if (!ms?.hex) return false;
        return ms.units.some((u) => !wpGrenadeIllegal(env, u, ms.hex!));
      },
    });

    // ---------------------------------------------------------------- Infantry WP Grenades (A24.3, A25.34, A25.46)
    r.action<WpAction>({
      type: 'move.wp',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        return wpGrenadeIllegal(env, a.unit, a.to);
      },
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const ms = moveState(env);
        if (!ms || !ms.hex) return [];
        const targets = [ms.hex, ...statics(env).map.neighbors(ms.hex)];
        const out: Omit<WpAction, 'side' | 'decisionId'>[] = [];
        for (const unit of ms.units) {
          for (const to of targets) {
            if (!wpGrenadeIllegal(env, unit, to)) out.push({ type: 'move.wp', unit, to });
          }
        }
        return out;
      },
      resolve(ctx, a) {
        const ms = moveState(ctx)!;
        const p = pieceOf(ctx, a.unit);
        const exp = wpExponent(ctx, p);
        const cx = isCx(p) ? 1 : 0;
        const dr = ctx.roll(`WP grenades by ${a.unit} into ${a.to} (dr ≤ ${exp - cx})`, 1).total;
        const placed = dr + cx <= exp;
        ctx.emit('asl.wp.grenade', { unit: a.unit, to: a.to, dr, placed });
        if (ctx.query('events.optional', {}, false)) {
          ctx.emit('sk1.move.smoke', { unit: a.unit, target: a.to, dr, placed });
        }
        const adjacent = ctx.query('move.smokeAdjacent', { ms, target: a.to }, a.to !== ms.hex);
        const cost = adjacent ? 2 : 1;
        const level = a.to === ms.hex ? (ms.level ?? 0) : 0;
        if (placed) {
          placeWp(ctx, a.to, { level, grenade: true, side: ctx.state.attacker });
        }
        moveInternals.spendInPlace(ctx, moveState(ctx) ?? ms, cost, {
          smokeTried: true,
          smokeTriedBy: [...(ms.smokeTriedBy ?? []), a.unit],
        });
        if (dr === 6) {
          setTags(ctx, a.unit, { [T.moved]: true });
          const after = moveState(ctx);
          if (after) {
            const rest = after.units.filter((u) => u !== a.unit);
            if (rest.length === 0) {
              moveInternals.finishStack(ctx);
              moveInternals.reAskMover(ctx);
              return;
            }
            ctx.emit('sk1.move.state', { state: { ...after, units: rest } });
          }
        }
        moveInternals.pruneMovers(ctx);
        if (moveState(ctx)) {
          moveInternals.afterMfExpenditure(ctx);
        } else {
          moveInternals.reAskMover(ctx);
        }
      },
    });
  },
};
