import type { Action, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, defOf, hexOf, isVehicleDef, personnelInHex, vehiclesInHex } from '../common/pieces';
import { hexOfLoc, isGroundLoc, locOf, type LocId } from '../common/location';
import { PHASE_DECISION } from '../common/turn';
import { partLoc } from '../sk1/fire';
import { moveState } from '../sk1/moveState';
import { T, fireMarker, inMelee, isBroken, isGoodOrder, mmc, pieceOf, smc, sw } from '../sk1/status';
import { terrainOf } from '../sk1/terrain';
import { heightOf } from '../sk2/elevation';
import { isMobile, isMovingTarget, isWreck, vehicle } from '../sk3/status';
import { isEntrenched } from './entrenchments';
import { WRECK_BURNING_TAG } from './mgVehicles';

/*
 * Full ASL Armored Assault (ASLRB D9.31) and +1 AFV/Wreck TEM (ASLRB D9.3).
 *
 * - D9.3 AFV/Wreck TEM: Infantry in a hex containing a non-burning AFV or wreck may claim +1 TEM
 *   when no higher positive TEM applies (Open Ground / non-building / non-woods / non-entrenched),
 *   and not against Indirect Fire (mortar/OBA), Air Bursts, or fire from a higher elevation.
 *   A burning wreck never provides TEM.
 * - D9.31 Armored Assault: During its MPh, the ATTACKER may declare Armored Assault with a mobile
 *   friendly AFV and Good Order unmoved friendly Infantry starting in the same hex. While moving
 *   in Armored Assault with the accompanying AFV, FFMO is negated (suppressed) and the AFV provides
 *   +1 TEM to the accompanying Infantry even as a Moving Target.
 */

export const ARMORED_ASSAULT_EXT = 'asl.armoredAssault';

export type ArmoredAssaultStartAction = Action & {
  type: 'armoredAssault.start';
  vehicle: PieceId;
  units: PieceId[];
};

export type ArmoredAssaultEndAction = Action & {
  type: 'armoredAssault.end';
};

export interface ArmoredAssaultState {
  active: { vehicle: PieceId; units: PieceId[]; side: SideId } | null;
}

export interface ArmoredAssaultStartedEvent {
  vehicle: PieceId;
  units: PieceId[];
  side: SideId;
}

export interface ArmoredAssaultEndedEvent {
  reason: string;
}

/** Current Armored Assault tracking state for the MPh. */
export function armoredAssaultState(env: QueryEnv): ArmoredAssaultState {
  return (env.state.ext[ARMORED_ASSAULT_EXT] as ArmoredAssaultState | undefined) ?? { active: null };
}

/** True if `unitId` is currently moving in Armored Assault with an AFV (ASLRB D9.31). */
export function inArmoredAssault(env: QueryEnv, unitId: PieceId): boolean {
  const aa = armoredAssaultState(env).active;
  return !!aa && aa.units.includes(unitId);
}

const isBurningWreck = (p: Piece): boolean => p.tags[WRECK_BURNING_TAG] === true;
const isInfantryPiece = (env: QueryEnv, p: Piece): boolean =>
  !isVehicleDef(defOf(env, p)) && (!!mmc(env, p) || !!smc(env, p));
const isFt = (env: QueryEnv, id: PieceId): boolean => {
  const p = env.state.pieces[id];
  return !!p && sw(env, p)?.type === 'FT';
};

const NON_AFV_TEM_TERRAINS = new Set([
  'woods',
  'building-wood',
  'building-stone',
  'wooden_building',
  'stone_building',
  'factory',
  'rubble',
  'rubble-wood',
  'rubble-stone',
  'wooden_rubble',
  'stone_rubble',
]);

/**
 * ASLRB D9.3: Returns `+1` if a friendly/enemy non-burning AFV or wreck in `targetHex` provides
 * +1 TEM to Infantry in `targetUnits`, or `0` otherwise.
 *
 * Denied against Indirect Fire (mortar/OBA), Air Bursts, fire from an upper level / higher
 * elevation, when the target hex already provides positive TEM (> 0) or is a building/woods,
 * or when all target Infantry are entrenched.
 */
export function afvTemAvailable(
  env: QueryEnv,
  targetHex: LocId,
  targetUnits: PieceId[],
  opts?: { isIndirect?: boolean; isAirBurst?: boolean; fromUpperLevel?: boolean },
): number {
  if (opts?.isIndirect || opts?.isAirBurst || opts?.fromUpperLevel) return 0;
  if (!isGroundLoc(targetHex)) return 0;

  const infantryTargets = targetUnits
    .map((id) => env.state.pieces[id])
    .filter((p): p is Piece => !!p && isInfantryPiece(env, p));
  if (infantryTargets.length === 0) return 0;
  if (infantryTargets.every(isEntrenched)) return 0;

  const baseTem = env.query('hex.tem', { hex: targetHex }, 0);
  if (baseTem > 0) return 0;

  const terrain = terrainOf(env, targetHex);
  if (NON_AFV_TEM_TERRAINS.has(terrain.id) || terrain.id.includes('building')) return 0;

  const hex = hexOfLoc(targetHex);
  const aa = armoredAssaultState(env).active;
  const candidates = vehiclesInHex(env, hex);

  for (const v of candidates) {
    if (vehicle(env, v)?.unarmored) continue;
    if (isBurningWreck(v)) continue;
    if (!env.query('vehicle.isTerrain', { vehicle: v.id }, true)) continue;
    if (!env.query('vehicle.givesCover', { vehicle: v.id }, true)) continue;
    if (isWreck(v)) return 1;
    // Live AFV: provides cover if stopped (not a Moving Target), or if currently accompanying these
    // Infantry in Armored Assault (D9.31).
    if (!isMovingTarget(v)) return 1;
    if (aa && aa.vehicle === v.id && infantryTargets.some((u) => aa.units.includes(u.id))) return 1;
  }

  return 0;
}

/**
 * Why `side` may not declare Armored Assault with `vehicleId` and `units` now, or null if legal
 * (ASLRB D9.31).
 */
export function armoredAssaultIllegal(
  env: QueryEnv,
  vehicleId: PieceId,
  units: PieceId[],
  side: SideId,
): string | null {
  if (env.state.phase !== 'MPh') {
    return 'Armored Assault may only be declared during the MPh (ASLRB D9.31)';
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may declare Armored Assault during their MPh (ASLRB D9.31)';
  }
  if (armoredAssaultState(env).active) {
    return 'An Armored Assault is already in progress (ASLRB D9.31)';
  }
  if (moveState(env)) {
    return 'Cannot declare Armored Assault while a stack is already moving (ASLRB D9.31)';
  }
  if (!units.length) {
    return 'Armored Assault requires at least one Infantry unit (ASLRB D9.31)';
  }

  const vp = env.state.pieces[vehicleId];
  const vDef = vp ? vehicle(env, vp) : null;
  if (!vp || !vDef || vDef.unarmored) {
    return 'Armored Assault requires an AFV (ASLRB D9.31)';
  }
  if (vp.side !== side) {
    return 'Armored Assault requires a friendly AFV (ASLRB D9.31)';
  }
  if (isWreck(vp)) {
    return 'A wreck cannot conduct Armored Assault (ASLRB D9.31)';
  }
  if (!isMobile(vp)) {
    return 'AFV must be mobile (not Immobilized, Bogged, Shocked, or Stunned) for Armored Assault (ASLRB D9.31)';
  }
  if (vp.tags[T.moved]) {
    return 'AFV has already moved this MPh (ASLRB D9.31)';
  }
  if (fireMarker(vp) === 'prep') {
    return 'AFV marked with Prep Fire cannot conduct Armored Assault (ASLRB D9.31)';
  }
  const vHex = hexOf(env.state, vp);
  if (!vHex) {
    return 'AFV must be on the map to conduct Armored Assault (ASLRB D9.31)';
  }
  const vLoc = locOf(env.state, vp);
  if (vLoc && inMelee(env, vLoc)) {
    return 'Units in Melee cannot conduct Armored Assault (ASLRB D9.31)';
  }

  const seen = new Set<PieceId>();
  for (const uid of units) {
    if (seen.has(uid)) {
      return 'Duplicate unit in Armored Assault declaration (ASLRB D9.31)';
    }
    seen.add(uid);
    const p = env.state.pieces[uid];
    if (!p || !isInfantryPiece(env, p)) {
      return 'Armored Assault units must be Infantry (ASLRB D9.31)';
    }
    if (p.side !== side) {
      return 'Armored Assault units must be friendly Infantry (ASLRB D9.31)';
    }
    if (isBroken(p)) {
      return 'Broken Infantry cannot conduct Armored Assault (ASLRB D9.31)';
    }
    if (!isGoodOrder(env, p)) {
      return 'Armored Assault Infantry must be in Good Order (ASLRB D9.31)';
    }
    if (p.tags[T.moved]) {
      return 'Infantry that has already moved cannot conduct Armored Assault (ASLRB D9.31)';
    }
    if (fireMarker(p) === 'prep') {
      return 'Infantry marked with Prep Fire cannot conduct Armored Assault (ASLRB D9.31)';
    }
    const uHex = hexOf(env.state, p);
    if (!uHex || uHex !== vHex) {
      return 'All Armored Assault units must start in the same hex as the AFV (ASLRB D9.31)';
    }
    const uLoc = locOf(env.state, p);
    if (uLoc && inMelee(env, uLoc)) {
      return 'Infantry in Melee cannot conduct Armored Assault (ASLRB D9.31)';
    }
  }

  return null;
}

export const aslArmoredAssaultModule: RuleModule = {
  id: 'asl.armoredAssault',
  ref: 'ASLRB D9.3, D9.31',
  summary: 'Full ASL Armored Assault (D9.31) and +1 AFV/Wreck TEM (D9.3).',
  requires: ['sk1.movement', 'sk1.fire', 'sk3.wrecks'],
  install(r) {
    r.event<ArmoredAssaultStartedEvent>({
      type: 'asl.armoredAssault.started',
      apply(d, payload) {
        d.ext[ARMORED_ASSAULT_EXT] = {
          active: {
            vehicle: payload.vehicle,
            units: [...payload.units],
            side: payload.side,
          },
        } satisfies ArmoredAssaultState;
      },
    });

    r.event<ArmoredAssaultEndedEvent>({
      type: 'asl.armoredAssault.ended',
      apply(d) {
        delete d.ext[ARMORED_ASSAULT_EXT];
      },
    });

    // Clear active Armored Assault at the end of the MPh.
    r.on<{ phase: string }>({
      id: 'asl.armoredAssault.mphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (armoredAssaultState(ctx).active) {
          ctx.emit('asl.armoredAssault.ended', { reason: 'MPh ended' });
        }
      },
    });

    // Burning wrecks provide no cover/TEM (ASLRB D9.3).
    r.contribute({
      id: 'asl.armoredAssault.burningWreckNoCover',
      query: 'vehicle.givesCover',
      ref: 'ASLRB D9.3',
      label: 'burning wreck provides no TEM',
      when: ({ vehicle: vid }, env) => {
        const p = env.state.pieces[vid];
        return !!p && isBurningWreck(p);
      },
      apply: () => false,
    });

    // D9.31: Accompanying Infantry in Armored Assault receive +1 AFV TEM even while their
    // accompanying AFV is a Moving Target (sk3.drm.afv-cover already handles stopped AFVs/wrecks).
    r.contribute({
      id: 'asl.armoredAssault.afvTem',
      query: 'fire.unitDrm',
      layer: 20,
      ref: 'ASLRB D9.31',
      label: '+1 AFV TEM (Armored Assault, D9.31)',
      when: ({ attack, unit }, env) => {
        if (!inArmoredAssault(env, unit)) return false;
        if (attack.mine || attack.dcSet || attack.snap) return false;
        if (attack.ordnance?.targetType === 'ITT') return false;
        if (attack.parts.some((p) => p.kind === 'sw' && isFt(env, p.piece))) return false;
        const aa = armoredAssaultState(env).active;
        const v = aa ? env.state.pieces[aa.vehicle] : undefined;
        // Stopped AFVs are already covered by sk3.drm.afv-cover; only add when the AFV is a Moving Target.
        if (!v || !isMovingTarget(v)) return false;
        const targetHeight = heightOf(env, attack.target);
        const fromUpperLevel =
          attack.parts.length > 0 &&
          attack.parts.every((part) => heightOf(env, partLoc(env, part)) > targetHeight);
        return (
          afvTemAvailable(env, attack.target, [unit], {
            isIndirect: !!attack.ordnance?.indirect,
            isAirBurst: !!attack.ordnance?.airBurst,
            fromUpperLevel,
          }) > 0
        );
      },
      apply: (v) => v + 1,
    });

    // Suppress FFMO when moving Infantry are in Armored Assault with an accompanying AFV (ASLRB D9.31).
    r.suppress<'fire.drm'>({
      id: 'asl.armoredAssault.noFfmo',
      query: 'fire.drm',
      target: 'sk1.drm.ffmo',
      ref: 'ASLRB D9.31',
      label: 'no FFMO (Armored Assault, D9.31)',
      when: ({ attack }, env) => attack.targets.some((u) => inArmoredAssault(env, u)),
    });

    // Actions: armoredAssault.start and armoredAssault.end
    r.action<ArmoredAssaultStartAction>({
      type: 'armoredAssault.start',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        if (armoredAssaultState(env).active || moveState(env)) return [];
        const side = env.state.attacker;
        const out: Omit<ArmoredAssaultStartAction, 'side' | 'decisionId'>[] = [];
        const vehicles = Object.values(env.state.pieces)
          .filter((p) => p.side === side && !!vehicle(env, p) && isMobile(p) && !p.tags[T.moved])
          .sort(byId);
        for (const v of vehicles) {
          const vHex = hexOf(env.state, v);
          if (!vHex) continue;
          const inf = personnelInHex(env, vHex, side)
            .filter((u) => !armoredAssaultIllegal(env, v.id, [u.id], side))
            .map((u) => u.id);
          if (inf.length > 0 && !armoredAssaultIllegal(env, v.id, inf, side)) {
            out.push({ type: 'armoredAssault.start', vehicle: v.id, units: inf });
          }
        }
        return out;
      },
      validate(env, a) {
        return armoredAssaultIllegal(env, a.vehicle, a.units, a.side);
      },
      resolve(ctx, a) {
        ctx.emit('asl.armoredAssault.started', {
          vehicle: a.vehicle,
          units: [...a.units],
          side: a.side,
        });
      },
    });

    r.action<ArmoredAssaultEndAction>({
      type: 'armoredAssault.end',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh') return [];
        const aa = armoredAssaultState(env).active;
        if (!aa || aa.side !== env.state.attacker) return [];
        return [{ type: 'armoredAssault.end' }];
      },
      validate(env, a) {
        const aa = armoredAssaultState(env).active;
        if (!aa) return 'No Armored Assault is currently active (ASLRB D9.31)';
        if (aa.side !== a.side) return 'Only the active side may end Armored Assault (ASLRB D9.31)';
        return null;
      },
      resolve(ctx) {
        ctx.emit('asl.armoredAssault.ended', { reason: 'declared ended' });
      },
    });
  },
};
