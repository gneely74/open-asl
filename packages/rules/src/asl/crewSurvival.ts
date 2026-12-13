import type { Action, Ctx, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, hexOf, personnelInHex, statics } from '../common/pieces';
import { locOf } from '../common/location';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { moveState } from '../sk1/movement';
import { T, inMelee, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, sw } from '../sk1/status';
import { T3, inMotion, isImmobile, isShocked, isStunned, isWreck, vehicle } from '../sk3/status';
import { applyVehicleEffect } from '../sk3/vehicleStatus';
import { freshId } from './freshId';

/*
 * Full ASL Crew Survival (D5.6), Voluntary Abandonment (D5.4), Re-crewing (D5.42), and Scuttling (D5.43).
 *
 * - Crew Survival (D5.6): When a non-abandoned vehicle is eliminated and becomes a wreck, its inherent crew
 *   rolls 2d6 + DRM <= CS# (default 5 if not printed on the counter; +1 if Burning Wreck, +1 if eliminated by
 *   FT/DC/CH, -1 if Open-Topped). On survival, an unbroken vehicular crew counter is placed in the wreck's hex.
 * - Voluntary Abandonment (D5.4): During the owner's MPh or APh, a stopped, non-wreck, non-abandoned vehicle
 *   with an active (not Stunned/Shocked) inherent crew may be abandoned, marking the vehicle abandoned and
 *   spawning its inherent vehicular crew in the same hex.
 * - Re-crewing (D5.42): During the owner's MPh or APh, a Good Order, unpinned vehicular/qualified crew in the
 *   same hex as a friendly abandoned non-wreck vehicle may re-crew it, removing the crew counter and clearing
 *   the abandoned marker.
 * - Scuttling (D5.43): During the owner's MPh, an abandoned or Immobilized friendly vehicle with a Good Order
 *   friendly MMC in the same hex (or its active inherent crew abandoning it) may be scuttled: roll 1d6, and on
 *   dr <= 4 the vehicle is destroyed and becomes a wreck.
 */

export const CREW_SURVIVAL_EXT = 'asl.crewSurvival';
export const ABANDONED_TAG = 'abandoned';

export type AbandonAfvAction = Action & {
  type: 'vehicle.abandon';
  vehicle: PieceId;
  scrounge?: boolean;
};

export type RecrewAfvAction = Action & {
  type: 'vehicle.recrew';
  crew: PieceId;
  vehicle: PieceId;
};

export type ScuttleAfvAction = Action & {
  type: 'vehicle.scuttle';
  vehicle: PieceId;
};

export interface CrewSurvivalRollEvent {
  vehicle: PieceId;
  dr: [number, number];
  drm: number;
  final: number;
  cs: number;
  survived: boolean;
  crewId?: PieceId;
}

export interface VehicleAbandonedEvent {
  vehicle: PieceId;
  crewId: PieceId;
  scrounge?: boolean;
}

export interface VehicleRecrewedEvent {
  vehicle: PieceId;
  crewId: PieceId;
}

export interface VehicleScuttledEvent {
  vehicle: PieceId;
  dr: number;
  destroyed: boolean;
}

export interface CrewSurvivalState {
  /** Vehicles that have already rolled Crew Survival (prevents duplicate rolls). */
  rolled: PieceId[];
  /** Vehicles whose killing blow was a Critical Hit, FT, or DC (ASLRB D5.6 +1 CS DRM). */
  ftDcCh: PieceId[];
}

export interface CrewSurvivalCalc {
  cs: number;
  drm: number;
}

function crewSurvivalState(env: QueryEnv): CrewSurvivalState {
  return (env.state.ext[CREW_SURVIVAL_EXT] as CrewSurvivalState | undefined) ?? { rolled: [], ftDcCh: [] };
}

/** Whether a vehicle is currently marked Abandoned (ASLRB D5.4). */
export const isAbandoned = (p: Piece): boolean => p.tags[ABANDONED_TAG] === true;

/**
 * Returns the nationality's vehicular crew counter def ID for `vehicleId` (`<nat>.127c` or `<nat>.126c`
 * if present in `statics(env).counters`, falling back to any `crew` def of that nationality), or null.
 */
export function crewDefFor(env: QueryEnv, vehicleId: PieceId): string | null {
  const p = env.state.pieces[vehicleId];
  if (!p) return null;
  const d = vehicle(env, p);
  if (!d) return null;
  const nat = d.nationality;
  const counters = statics(env).counters;
  const v127 = `${nat}.127c`;
  if (counters[v127]?.kind === 'crew') return v127;
  const v126 = `${nat}.126c`;
  if (counters[v126]?.kind === 'crew') return v126;
  const fallback = Object.values(counters)
    .filter((c) => c.kind === 'crew' && c.nationality === nat)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
  return fallback ? fallback.id : null;
}

/**
 * Computes the Crew Survival Number and applicable CS DRM for `vehicleId` (ASLRB D5.6):
 * - Base CS#: `VehicleDef.cs` if present, otherwise `5`.
 * - `+1` DRM if Burning Wreck (`burning: true` tag).
 * - `+1` DRM if eliminated by FT, DC, or Critical Hit.
 * - `-1` DRM if Open-Topped (`VehicleDef.openTopped`).
 */
export function crewSurvivalNumber(env: QueryEnv, vehicleId: PieceId): CrewSurvivalCalc {
  const p = pieceOf(env, vehicleId);
  const d = vehicle(env, p);
  if (!d) throw new Error(`${vehicleId} is not a vehicle`);
  const cs = d.cs ?? 5;
  let drm = 0;
  if (p.tags['burning'] === true) drm += 1;
  if (p.tags['ftDcCh'] === true || crewSurvivalState(env).ftDcCh.includes(vehicleId)) drm += 1;
  if (d.openTopped) drm -= 1;
  return { cs, drm };
}

/**
 * Why `side` may not voluntarily abandon `vehicleId` now, or null if legal (ASLRB D5.4).
 */
export function abandonIllegal(env: QueryEnv, vehicleId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') {
    return "Voluntary Abandonment is only allowed during the owner's MPh or APh (ASLRB D5.4)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may voluntarily abandon a vehicle during their MPh/APh (ASLRB D5.4)';
  }
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return 'Not a vehicle';
  if (p.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB D5.4)';
  if (p.side !== side) return 'Not your vehicle (ASLRB D5.4)';
  if (isWreck(p)) return 'A wreck cannot be abandoned (ASLRB D5.4)';
  if (isAbandoned(p)) return 'Vehicle is already abandoned (ASLRB D5.4)';
  if (isStunned(p)) return 'A Stunned crew cannot voluntarily abandon its vehicle (ASLRB D5.4)';
  if (isShocked(p)) return 'A Shocked crew cannot voluntarily abandon its vehicle (ASLRB D5.4)';
  if (inMotion(p)) return 'A vehicle in Motion cannot be abandoned; it must be Stopped first (ASLRB D5.4)';
  const ms = moveState(env);
  if (ms?.vehicle && ms.units[0] === vehicleId && !ms.vehicle.stopped) {
    return 'Vehicle must be Stopped before its crew can abandon it (ASLRB D5.4)';
  }
  if (!crewDefFor(env, vehicleId)) {
    return 'Vehicle has no inherent crew counter available (ASLRB D5.4)';
  }
  return null;
}

/**
 * Why `crewId` of `side` may not re-crew `vehicleId` now, or null if legal (ASLRB D5.42).
 */
export function recrewIllegal(env: QueryEnv, crewId: PieceId, vehicleId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh' && env.state.phase !== 'APh') {
    return "Re-crewing an abandoned vehicle is only allowed during the owner's MPh or APh (ASLRB D5.42)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may re-crew a vehicle during their MPh/APh (ASLRB D5.42)';
  }
  const c = env.state.pieces[crewId];
  if (!c) return 'No such crew';
  if (c.side !== side) return 'Not your crew (ASLRB D5.42)';
  const cd = mmc(env, c);
  if (!cd || cd.kind !== 'crew') return 'Only a qualified crew may re-crew an abandoned vehicle (ASLRB D5.42)';
  if (c.loc.kind !== 'hex') return 'Crew is not on the map (ASLRB D5.42)';
  if (isBroken(c)) return 'A broken crew cannot re-crew a vehicle (ASLRB D5.42)';
  if (isPinned(c)) return 'A pinned crew cannot re-crew a vehicle (ASLRB D5.42)';
  if (inMelee(env, locOf(env.state, c))) return 'A crew in Melee cannot re-crew a vehicle (ASLRB D5.42)';
  if (!isGoodOrder(env, c)) return 'Only a Good Order crew may re-crew a vehicle (ASLRB D5.42)';

  const v = env.state.pieces[vehicleId];
  if (!v || !vehicle(env, v)) return 'Not a vehicle';
  if (v.side !== side) return 'Cannot re-crew an enemy vehicle (ASLRB D5.42)';
  if (v.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB D5.42)';
  if (isWreck(v)) return 'A wreck cannot be re-crewed (ASLRB D5.42)';
  if (!isAbandoned(v)) return 'Vehicle is not abandoned (ASLRB D5.42)';
  if (hexOf(env.state, c) !== hexOf(env.state, v)) {
    return 'Crew must be in the same hex as the abandoned vehicle to re-crew it (ASLRB D5.42)';
  }
  return null;
}

/**
 * Why `side` may not scuttle `vehicleId` now, or null if legal (ASLRB D5.43).
 */
export function scuttleIllegal(env: QueryEnv, vehicleId: PieceId, side: SideId): string | null {
  if (env.state.phase !== 'MPh') {
    return "Scuttling a vehicle is only allowed during the owner's MPh (ASLRB D5.43)";
  }
  if (side !== env.state.attacker) {
    return 'Only the ATTACKER may scuttle a vehicle during their MPh (ASLRB D5.43)';
  }
  const v = env.state.pieces[vehicleId];
  if (!v || !vehicle(env, v)) return 'Not a vehicle';
  if (v.side !== side) return 'Not your vehicle (ASLRB D5.43)';
  if (v.loc.kind !== 'hex') return 'Vehicle is not on the map (ASLRB D5.43)';
  if (isWreck(v)) return 'Vehicle is already a wreck (ASLRB D5.43)';

  const abandoned = isAbandoned(v);
  const immobile = isImmobile(v);
  if (!abandoned && !immobile) {
    return 'Only an abandoned or Immobilized friendly vehicle may be scuttled (ASLRB D5.43)';
  }

  const hex = hexOf(env.state, v)!;
  const hasGoodOrderMmc = personnelInHex(env, hex, side).some(
    (p) => !!mmc(env, p) && isGoodOrder(env, p) && !isPinned(p),
  );

  if (abandoned) {
    if (!hasGoodOrderMmc) {
      return 'Scuttling an abandoned vehicle requires a Good Order friendly MMC in the same hex (ASLRB D5.43)';
    }
  } else if (!hasGoodOrderMmc && (isStunned(v) || isShocked(v) || inMotion(v))) {
    return 'Scuttling requires an active inherent crew or a Good Order friendly MMC in the same hex (ASLRB D5.43)';
  }

  return null;
}

export const aslCrewSurvivalModule: RuleModule = {
  id: 'asl.crewSurvival',
  ref: 'ASLRB D5.4–D5.6',
  summary: 'Full ASL Crew Survival rolls on AFV destruction, Voluntary Abandonment, Re-crewing, and Scuttling.',
  requires: ['common.pieces', 'sk1.status', 'sk3.vehicleStatus', 'asl.freshId'],
  install(r) {
    r.event<CrewSurvivalRollEvent>({
      type: 'asl.crewSurvival.roll',
      apply(d, payload) {
        const cur = (d.ext[CREW_SURVIVAL_EXT] as CrewSurvivalState | undefined) ?? { rolled: [], ftDcCh: [] };
        if (!cur.rolled.includes(payload.vehicle)) {
          d.ext[CREW_SURVIVAL_EXT] = { ...cur, rolled: [...cur.rolled, payload.vehicle] };
        }
      },
    });
    r.event<{ vehicle: PieceId }>({
      type: 'asl.crewSurvival.ftDcCh',
      apply(d, payload) {
        const cur = (d.ext[CREW_SURVIVAL_EXT] as CrewSurvivalState | undefined) ?? { rolled: [], ftDcCh: [] };
        if (!cur.ftDcCh.includes(payload.vehicle)) {
          d.ext[CREW_SURVIVAL_EXT] = { ...cur, ftDcCh: [...cur.ftDcCh, payload.vehicle] };
        }
      },
    });
    r.event<VehicleAbandonedEvent>({
      type: 'asl.vehicle.abandoned',
      apply() {},
    });
    r.event<VehicleRecrewedEvent>({
      type: 'asl.vehicle.recrewed',
      apply() {},
    });
    r.event<VehicleScuttledEvent>({
      type: 'asl.vehicle.scuttled',
      apply() {},
    });

    // Track FT/DC/CH kills from sk3.toKill so the automatic CS roll applies the +1 DRM (ASLRB D5.6).
    r.on<{ weapon: PieceId; target: PieceId; result: string; ch?: boolean }>({
      id: 'asl.crewSurvival.trackFtDcCh',
      event: 'sk3.toKill',
      handler(ctx, ev) {
        if (ev.payload.result !== 'kill') return;
        const w = ctx.state.pieces[ev.payload.weapon];
        const swDef = w ? sw(ctx, w) : null;
        const isFtOrDc = swDef?.type === 'FT' || swDef?.type === 'DC';
        if (ev.payload.ch || isFtOrDc) {
          ctx.emit('asl.crewSurvival.ftDcCh', { vehicle: ev.payload.target });
        }
      },
    });

    // Automatic Crew Survival roll when a non-abandoned vehicle newly becomes a wreck (ASLRB D5.6).
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.crewSurvival.onWreck',
      event: 'piece.tagged',
      handler(ctx, ev) {
        if (ev.payload.tags[T3.wreck] !== true) return;
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !vehicle(ctx, p) || p.loc.kind !== 'hex') return;
        if (isAbandoned(p)) return;
        if (crewSurvivalState(ctx).rolled.includes(p.id)) return;

        const { cs, drm } = crewSurvivalNumber(ctx, p.id);
        const roll = ctx.roll(`Crew Survival for ${p.id} (CS ${cs}, DRM ${drm >= 0 ? `+${drm}` : drm})`);
        const dr = roll.dice as [number, number];
        const final = roll.total + drm;
        const survived = final <= cs;

        let crewId: PieceId | undefined;
        if (survived) {
          const defId = crewDefFor(ctx, p.id);
          if (defId) {
            crewId = freshId(ctx, 'crew');
            ctx.emit('piece.created', {
              piece: {
                id: crewId,
                defId,
                side: p.side,
                loc: { ...p.loc },
                tags: ctx.state.phase === 'MPh' ? { [T.moved]: true } : {},
              },
            });
          }
        }

        ctx.emit('asl.crewSurvival.roll', {
          vehicle: p.id,
          dr,
          drm,
          final,
          cs,
          survived,
          ...(crewId ? { crewId } : {}),
        });
      },
    });

    r.action<AbandonAfvAction>({
      type: 'vehicle.abandon',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if ((env.state.phase !== 'MPh' && env.state.phase !== 'APh') || d.owner !== env.state.attacker) return [];
        return Object.values(env.state.pieces)
          .filter((p) => p.side === d.owner && !!vehicle(env, p) && !abandonIllegal(env, p.id, d.owner))
          .sort(byId)
          .map((p) => ({ type: 'vehicle.abandon' as const, vehicle: p.id }));
      },
      validate(env, a) {
        return abandonIllegal(env, a.vehicle, a.side);
      },
      resolve(ctx: Ctx, a) {
        const v = pieceOf(ctx, a.vehicle);
        const defId = crewDefFor(ctx, v.id)!;
        const crewId = freshId(ctx, 'crew');
        setTags(ctx, v.id, { [ABANDONED_TAG]: true, [T3.ce]: null, [T3.motion]: null });
        ctx.emit('piece.created', {
          piece: {
            id: crewId,
            defId,
            side: v.side,
            loc: { ...v.loc },
            tags: ctx.state.phase === 'MPh' ? { [T.moved]: true } : {},
          },
        });
        ctx.emit('asl.vehicle.abandoned', {
          vehicle: v.id,
          crewId,
          ...(a.scrounge ? { scrounge: true } : {}),
        });
        ctx.popDecision();
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });

    r.action<RecrewAfvAction>({
      type: 'vehicle.recrew',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if ((env.state.phase !== 'MPh' && env.state.phase !== 'APh') || d.owner !== env.state.attacker) return [];
        const vehicles = Object.values(env.state.pieces)
          .filter((p) => p.side === d.owner && !!vehicle(env, p) && isAbandoned(p) && !isWreck(p) && p.loc.kind === 'hex')
          .sort(byId);
        const out: { type: 'vehicle.recrew'; crew: PieceId; vehicle: PieceId }[] = [];
        for (const v of vehicles) {
          const hex = hexOf(env.state, v)!;
          for (const c of personnelInHex(env, hex, d.owner).sort(byId)) {
            if (!recrewIllegal(env, c.id, v.id, d.owner)) {
              out.push({ type: 'vehicle.recrew', crew: c.id, vehicle: v.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return recrewIllegal(env, a.crew, a.vehicle, a.side);
      },
      resolve(ctx: Ctx, a) {
        ctx.emit('piece.eliminated', { id: a.crew, reason: `re-crewed ${a.vehicle} (ASLRB D5.42)` });
        setTags(ctx, a.vehicle, { [ABANDONED_TAG]: null });
        ctx.emit('asl.vehicle.recrewed', { vehicle: a.vehicle, crewId: a.crew });
        ctx.popDecision();
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });

    r.action<ScuttleAfvAction>({
      type: 'vehicle.scuttle',
      decisionKinds: [PHASE_DECISION],
      legal(env, d) {
        if (env.state.phase !== 'MPh' || d.owner !== env.state.attacker) return [];
        return Object.values(env.state.pieces)
          .filter((p) => p.side === d.owner && !!vehicle(env, p) && !scuttleIllegal(env, p.id, d.owner))
          .sort(byId)
          .map((p) => ({ type: 'vehicle.scuttle' as const, vehicle: p.id }));
      },
      validate(env, a) {
        return scuttleIllegal(env, a.vehicle, a.side);
      },
      resolve(ctx: Ctx, a) {
        const dr = ctx.roll(`Scuttle attempt on ${a.vehicle} (needs <= 4)`, 1).dice[0]!;
        const destroyed = dr <= 4;
        if (destroyed) {
          const v = pieceOf(ctx, a.vehicle);
          // Mark abandoned before wrecking so voluntary scuttling does not trigger an automatic CS roll.
          if (!isAbandoned(v)) setTags(ctx, a.vehicle, { [ABANDONED_TAG]: true });
          applyVehicleEffect(ctx, a.vehicle, 'wreck', `scuttled (dr ${dr} <= 4; ASLRB D5.43)`);
        }
        ctx.emit('asl.vehicle.scuttled', { vehicle: a.vehicle, dr, destroyed });
        ctx.popDecision();
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });
  },
};
