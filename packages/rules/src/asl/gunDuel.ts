import type { Action, HexId, Piece, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { byId, defOf, hexOf, isPersonnelDef, statics } from '../common/pieces';
import { locOf } from '../common/location';
import { hasLos } from '../sk1/known';
import { FIRST_FIRE, moveState } from '../sk1/movement';
import {
  fireMarker,
  isBroken,
  isCaptured,
  isCx,
  isGoodOrder,
  isMalf,
  isPinned,
  mmc,
  pieceOf,
  smc,
} from '../sk1/status';
import { isWoodsRoad } from '../sk1/terrain';
import { caChangeDrm, inCoveredArc, nearestSpine, spineChange } from '../sk2/arc';
import { woodsBuildingOrRubble } from '../sk2/ordnance';
import { coveredArc, ordnanceOf } from '../sk2/status';
import { T3, hasStunPlus1, inMotion, isCe, isShocked, isStunned, isWreck, vehicle } from '../sk3/status';
import { mpInLosOf } from '../sk3/vehicleFire';

/*
 * Full ASL Gun Duels (ASLRB C2.2401, D3.3).
 *
 * When a moving ATTACKER unit declares Bounding First Fire (or another attack during its MPh) and an
 * eligible DEFENDER unit/vehicle/Gun in LOS declares Defensive First Fire at it simultaneously, a Gun
 * Duel resolves who fires first. Each side sums its applicable Firer-Based To Hit / IFT DRMs:
 *   - Case A: Covered Arc change DRM (doubled in woods/building/rubble, except a vehicle on a Woods-Road)
 *   - Case C / C1 / C2: Bounding First Fire / Motion Firer DRM (Case A is NA when Case C applies)
 *   - Case I: +1 Buttoned Up (BU)
 *   - Stun +1
 *   - Gun / crew modifiers: Non-Qualified Use (+2), Captured Use (+2)
 *   - Infantry / crew modifiers: CX (+1), Pinned (+2), applicable Leadership DRM
 *
 * The unit with the lower total Firer-Based DRM fires first; a tie resolves as simultaneous fire.
 */

export const GUN_DUEL_EXT = 'asl.gunDuel';

export type GunDuelWinner = 'attacker' | 'defender' | 'simultaneous';

export interface GunDuelRecord {
  attacker: PieceId;
  defender: PieceId;
  attackerDrm: number;
  defenderDrm: number;
  winner: GunDuelWinner;
  turn: number;
  phase: string;
}

export interface GunDuelState {
  history: GunDuelRecord[];
  last?: GunDuelRecord;
}

export type GunDuelDeclareAction = Action & {
  type: 'gunDuel.declare';
  attacker: PieceId;
  defender: PieceId;
  attackerCaChange?: number;
  defenderCaChange?: number;
  attackerLeader?: PieceId;
  defenderLeader?: PieceId;
};

export interface GunDuelDrmOpts {
  /** Number of hexspines the firer must turn its Covered Arc (Case A). */
  caChange?: number;
  /** Whether the firer is using Bounding First Fire / Motion fire (Case C). Defaults to inferred from state. */
  isMovingBff?: boolean;
  /** Optional friendly directing leader in the firer's Location. */
  leaderId?: PieceId;
  /** Optional target hex used to compute MP spent in the target's LOS for Case C1/C2. */
  targetHex?: HexId;
}

/** Per-MPh Gun Duel tracking state stored in `state.ext[GUN_DUEL_EXT]`. */
export function gunDuelState(env: QueryEnv): GunDuelState {
  return (env.state.ext[GUN_DUEL_EXT] as GunDuelState | undefined) ?? { history: [] };
}

/**
 * Resolves a Gun Duel by comparing total Firer-Based DRMs (ASLRB C2.2401):
 * the lowest total Firer-Based DRM fires first; ties are `'simultaneous'`.
 */
export function resolveGunDuel(attackerDrm: number, defenderDrm: number): GunDuelWinner {
  if (attackerDrm < defenderDrm) return 'attacker';
  if (defenderDrm < attackerDrm) return 'defender';
  return 'simultaneous';
}

/**
 * Computes the minimum hexspine CA change needed for `p` (vehicle or non-light Gun) to cover `targetHex`,
 * or 0 if already in Covered Arc or if `p` has no Covered Arc.
 */
function neededCaChange(env: QueryEnv, p: Piece, targetHex: HexId | null): number {
  if (!targetHex) return 0;
  const v = vehicle(env, p);
  const g = v ? null : ordnanceOf(env, p);
  if (!v && (!g || g.light)) return 0;
  const fromHex = hexOf(env.state, p);
  if (!fromHex || fromHex === targetHex) return 0;
  const map = statics(env).map;
  const fromCube = map.hex(fromHex)?.cube;
  const toCube = map.hex(targetHex)?.cube;
  if (!fromCube || !toCube) return 0;
  const cur = coveredArc(p);
  if (inCoveredArc(fromCube, cur, toCube)) return 0;
  const near = nearestSpine(fromCube, cur, toCube);
  return near === null ? 0 : spineChange(cur, near);
}

/**
 * Computes the ASLRB C2.2401 Firer-Based DRM for `pieceId` in a Gun Duel:
 * - Vehicles: Case C/C1/C2 (BFF/Motion), or Case A (CA change, doubled in woods/building/rubble except Woods-Road),
 *   plus Case I (+1 BU) and Stun (+1).
 * - Guns / Ordnance SW: Case A (CA change, doubled in woods/building/rubble), Non-Qualified (+2), Captured (+2),
 *   manning unit Pinned (+2) / CX (+1), and applicable SW Leadership DRM.
 * - Infantry: CX (+1), Pinned (+2), and applicable Leadership DRM.
 */
export function gunDuelFirerDrm(env: QueryEnv, pieceId: PieceId, opts: GunDuelDrmOpts = {}): number {
  const p = pieceOf(env, pieceId);
  const hex = hexOf(env.state, p);
  const caSpines = Math.max(0, Math.floor(opts.caChange ?? 0));
  const leader = opts.leaderId ? env.state.pieces[opts.leaderId] : undefined;

  const v = vehicle(env, p);
  if (v) {
    let drm = 0;
    const ms = moveState(env);
    const isMovingVehicle = !!ms?.vehicle && ms.units[0] === p.id;
    const isBff = opts.isMovingBff ?? (isMovingVehicle || inMotion(p));

    if (isBff || inMotion(p)) {
      // Case C / C1 / C2: Bounding First Fire / Motion fire DRM (Case A is NA when Case C applies, ASLRB C5.1, C5.3).
      const nt = v.turret === 'NT' ? 1 : 0;
      let mp: number;
      if (isMovingVehicle && !inMotion(p)) {
        mp = opts.targetHex
          ? mpInLosOf(env, p, opts.targetHex)
          : (ms.trail ?? []).reduce((sum, t) => sum + t.mp, 0);
      } else {
        // Motion firer (not currently moving) or explicit BFF outside an active move: base Case C (+4 / +5 NT).
        mp = 99;
      }
      drm += (mp > 3 ? 4 : mp >= 2.5 ? 5 : 6) + nt;
    } else if (caSpines > 0) {
      // Case A: CA change DRM, doubled in woods/building/rubble (except a vehicle on a Woods-Road, ASLRB C5.11).
      const doubled = !!hex && woodsBuildingOrRubble(env, hex) && !isWoodsRoad(env, hex);
      drm += caChangeDrm(v.turret, caSpines) * (doubled ? 2 : 1);
    }

    // Case I (SK4 case 13): +1 Buttoned Up.
    if (!isCe(p)) drm += 1;

    // Stun +1 (SK4 case 15).
    if (hasStunPlus1(p)) drm += 1;

    return drm;
  }

  const g = ordnanceOf(env, p);
  if (g) {
    let drm = 0;
    const manner = p.loc.kind === 'held' ? env.state.pieces[p.loc.by] : undefined;

    // Case A: CA change DRM for non-light Guns (doubled in woods/building/rubble, ASLRB C5.11).
    if (!g.light && caSpines > 0) {
      const doubled = !!hex && woodsBuildingOrRubble(env, hex);
      drm += caChangeDrm(g.mount, caSpines) * (doubled ? 2 : 1);
    }

    // Non-Qualified Use (+2) and Captured Use (+2) (SK4 cases 3–4).
    const nonQualified = !g.light && (!manner || mmc(env, manner)?.kind !== 'crew');
    if (nonQualified) drm += 2;
    if (isCaptured(env, p)) drm += 2;

    // Manning unit Pinned (+2) and CX (+1).
    if (manner && isPinned(manner)) drm += 2;
    if ((manner && isCx(manner)) || (leader && isCx(leader))) drm += 1;

    // Leadership DRM applies to SW ordnance (Light Mortar / LATW) or when a special rule allows it (ASLRB A7.531).
    if (
      leader &&
      smc(env, leader) &&
      leader.side === p.side &&
      isGoodOrder(env, leader) &&
      !isPinned(leader) &&
      (g.light || g.latw || env.query('ordnance.leaderDirects', { weapon: p.id, leader: leader.id }, false))
    ) {
      drm += env.query('unit.leadership', { unit: leader.id, for: manner?.id ?? p.id }, smc(env, leader)?.leadership ?? 0);
    }

    return drm;
  }

  // Infantry / Personnel firer.
  let drm = 0;
  if (isCx(p) || (leader && isCx(leader))) drm += 1;
  if (isPinned(p)) drm += 2;
  if (
    leader &&
    smc(env, leader) &&
    leader.side === p.side &&
    isGoodOrder(env, leader) &&
    !isPinned(leader) &&
    leader.id !== p.id
  ) {
    drm += env.query('unit.leadership', { unit: leader.id, for: p.id }, smc(env, leader)?.leadership ?? 0);
  }
  return drm;
}

/**
 * Why a Gun Duel between moving `attackerId` and `defenderId` is illegal right now, or null if legal (ASLRB C2.2401).
 */
export function gunDuelIllegal(env: QueryEnv, attackerId: PieceId, defenderId: PieceId): string | null {
  if (env.state.phase !== 'MPh') {
    return 'Gun Duels may only be declared during the MPh (ASLRB C2.2401)';
  }
  const top = env.state.decisions[env.state.decisions.length - 1];
  if (top?.kind !== FIRST_FIRE) {
    return 'Gun Duels may only be declared during a Defensive First Fire window (ASLRB C2.2401)';
  }

  const ms = moveState(env);
  if (!ms || !ms.hex) {
    return 'No unit is currently moving (ASLRB C2.2401)';
  }

  const attacker = env.state.pieces[attackerId];
  if (!attacker || attacker.loc.kind === 'eliminated') {
    return 'Attacker unit is not on the map (ASLRB C2.2401)';
  }
  if (attacker.side !== env.state.attacker) {
    return 'Attacker must belong to the moving ATTACKER side (ASLRB C2.2401)';
  }
  if (!ms.units.includes(attackerId)) {
    return 'Attacker must be the currently moving unit declaring Bounding First Fire or an attack (ASLRB C2.2401)';
  }

  const attackerVeh = vehicle(env, attacker);
  if (attackerVeh) {
    if (isWreck(attacker)) return 'A wreck cannot participate in a Gun Duel (ASLRB C2.2401)';
    if (isShocked(attacker)) return 'A Shocked vehicle cannot participate in a Gun Duel (ASLRB C2.2401)';
    if (isStunned(attacker)) return 'A Stunned vehicle cannot participate in a Gun Duel (ASLRB C2.2401)';
    if (attacker.tags[T3.maDisabled] || isMalf(attacker)) {
      return 'A vehicle with a malfunctioned or disabled Main Armament cannot participate in a Gun Duel (ASLRB C2.2401)';
    }
  } else if (isPersonnelDef(defOf(env, attacker))) {
    if (isBroken(attacker) || !isGoodOrder(env, attacker)) {
      return 'Attacker must be in Good Order to participate in a Gun Duel (ASLRB C2.2401)';
    }
  }

  const defender = env.state.pieces[defenderId];
  if (!defender || defender.loc.kind === 'eliminated') {
    return 'Defender unit is not on the map (ASLRB C2.2401)';
  }
  if (defender.side === attacker.side) {
    return 'Defender must be an enemy unit (ASLRB C2.2401)';
  }

  const defenderVeh = vehicle(env, defender);
  const defenderGun = defenderVeh ? null : ordnanceOf(env, defender);
  if (defenderVeh) {
    if (isWreck(defender)) return 'A wreck cannot declare a Gun Duel (ASLRB C2.2401)';
    if (isShocked(defender)) return 'A Shocked vehicle cannot declare a Gun Duel (ASLRB C2.2401)';
    if (isStunned(defender)) return 'A Stunned vehicle cannot declare a Gun Duel (ASLRB C2.2401)';
    if (defender.tags[T3.maDisabled] || isMalf(defender)) {
      return 'A vehicle with a malfunctioned or disabled Main Armament cannot declare a Gun Duel (ASLRB C2.2401)';
    }
    if (fireMarker(defender) === 'final') {
      return 'A vehicle marked Final Fire cannot declare a Gun Duel (ASLRB C2.2401)';
    }
  } else if (defenderGun) {
    if (isMalf(defender)) return 'A malfunctioned Gun cannot declare a Gun Duel (ASLRB C2.2401)';
    if (defender.loc.kind !== 'held') return 'An unmanned Gun cannot declare a Gun Duel (ASLRB C2.2401)';
    const manner = env.state.pieces[defender.loc.by];
    if (!manner || isBroken(manner) || !isGoodOrder(env, manner)) {
      return 'The Gun\'s manning unit must be in Good Order to declare a Gun Duel (ASLRB C2.2401)';
    }
    if (fireMarker(defender) === 'final') {
      return 'A Gun marked Final Fire cannot declare a Gun Duel (ASLRB C2.2401)';
    }
  } else if (isPersonnelDef(defOf(env, defender))) {
    if (isBroken(defender) || !isGoodOrder(env, defender)) {
      return 'Defender must be in Good Order to declare a Gun Duel (ASLRB C2.2401)';
    }
    if (fireMarker(defender) === 'final') {
      return 'A unit marked Final Fire cannot declare a Gun Duel (ASLRB C2.2401)';
    }
  } else {
    return 'Defender must be a unit, vehicle, or Gun capable of First Fire (ASLRB C2.2401)';
  }

  const attackerLoc = locOf(env.state, attacker);
  const defenderLoc = locOf(env.state, defender);
  if (!attackerLoc || !defenderLoc) {
    return 'Both Gun Duel participants must be on the map (ASLRB C2.2401)';
  }
  if (!hasLos(env, defenderLoc, attackerLoc)) {
    return 'Defender has no clear LOS to the moving attacker (ASLRB C2.2401)';
  }

  return null;
}

export const aslGunDuelModule: RuleModule = {
  id: 'asl.gunDuel',
  ref: 'ASLRB C2.2401, D3.3',
  summary: 'Full ASL Gun Duels: Firer-Based DRM comparison to determine who fires first during the MPh.',
  requires: ['sk1.movement', 'sk2.ordnance', 'sk3.vehicleFire'],
  install(r) {
    r.event<GunDuelRecord>({
      type: 'asl.gunDuel.resolved',
      apply(d, payload) {
        const cur = (d.ext[GUN_DUEL_EXT] as GunDuelState | undefined) ?? { history: [] };
        d.ext[GUN_DUEL_EXT] = {
          history: [...cur.history, payload],
          last: payload,
        };
      },
    });
    r.event<Record<string, never>>({
      type: 'asl.gunDuel.reset',
      apply(d) {
        delete d.ext[GUN_DUEL_EXT];
      },
    });

    r.action<GunDuelDeclareAction>({
      type: 'gunDuel.declare',
      decisionKinds: [FIRST_FIRE],
      legal(env) {
        const ms = moveState(env);
        if (!ms || !ms.hex) return [];
        const defSide = env.state.sides.find((s) => s !== env.state.attacker);
        if (!defSide) return [];
        const defenders = Object.values(env.state.pieces)
          .filter((p) => p.side === defSide && p.loc.kind !== 'eliminated')
          .sort(byId);
        const out: { type: 'gunDuel.declare'; attacker: PieceId; defender: PieceId }[] = [];
        for (const attackerId of [...ms.units].sort()) {
          for (const d of defenders) {
            if (!gunDuelIllegal(env, attackerId, d.id)) {
              out.push({ type: 'gunDuel.declare', attacker: attackerId, defender: d.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        const err = gunDuelIllegal(env, a.attacker, a.defender);
        if (err) return err;
        if (a.attackerCaChange !== undefined && (!Number.isInteger(a.attackerCaChange) || a.attackerCaChange < 0 || a.attackerCaChange > 3)) {
          return 'Attacker Covered Arc change must be 0-3 hexspines';
        }
        if (a.defenderCaChange !== undefined && (!Number.isInteger(a.defenderCaChange) || a.defenderCaChange < 0 || a.defenderCaChange > 3)) {
          return 'Defender Covered Arc change must be 0-3 hexspines';
        }
        return null;
      },
      resolve(ctx, a) {
        const attacker = pieceOf(ctx, a.attacker);
        const defender = pieceOf(ctx, a.defender);
        const attackerHex = hexOf(ctx.state, attacker);
        const defenderHex = hexOf(ctx.state, defender);

        const attackerCaChange = a.attackerCaChange ?? neededCaChange(ctx, attacker, defenderHex);
        const defenderCaChange = a.defenderCaChange ?? neededCaChange(ctx, defender, attackerHex);

        const attackerDrm = gunDuelFirerDrm(ctx, a.attacker, {
          caChange: attackerCaChange,
          ...(defenderHex ? { targetHex: defenderHex } : {}),
          ...(a.attackerLeader ? { leaderId: a.attackerLeader } : {}),
        });
        const defenderDrm = gunDuelFirerDrm(ctx, a.defender, {
          caChange: defenderCaChange,
          ...(attackerHex ? { targetHex: attackerHex } : {}),
          ...(a.defenderLeader ? { leaderId: a.defenderLeader } : {}),
        });
        const winner = resolveGunDuel(attackerDrm, defenderDrm);

        const record: GunDuelRecord = {
          attacker: a.attacker,
          defender: a.defender,
          attackerDrm,
          defenderDrm,
          winner,
          turn: ctx.state.turn,
          phase: ctx.state.phase,
        };
        ctx.emit('asl.gunDuel.resolved', record);
      },
    });

    r.on<{ phase: string }>({
      id: 'asl.gunDuel.mphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (ctx.state.ext[GUN_DUEL_EXT]) ctx.emit('asl.gunDuel.reset', {});
      },
    });
  },
};
