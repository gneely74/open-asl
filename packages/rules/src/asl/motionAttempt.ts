import type { Action, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, hexOf, swHeldBy } from '../common/pieces';
import { moveInternals, moveState } from '../sk1/movement';
import { fireMarker, pieceOf, setTags } from '../sk1/status';
import { SPINES } from '../sk2/arc';
import { T2 } from '../sk2/status';
import { T3, inMotion, isBogged, isShocked, isStunned, isWreck, tcaOf, vcaOf, vehicle } from '../sk3/status';
import { prcOf } from './prc';

/*
 * DEFENDER Motion Attempts during the enemy MPh (ASLRB D2.401).
 *
 * During the enemy MPh, a mobile DEFENDER vehicle that is not in Motion, has not fired this Player Turn,
 * has not already attempted Motion this MPh, and has LOS to the moving enemy unit may make a Motion Attempt
 * during a Defensive First Fire window. It rolls 1d6: if dr <= min(6, 1 + mpInLos) (where mpInLos is the
 * MF/MP expended by the moving unit in the AFV's LOS during its current MPh), the vehicle is placed in Motion
 * (and marked as a moving target) and may freely change its VCA (rotating its TCA with the hull).
 */

export const MOTION_ATTEMPT_EXT = 'asl.motionAttempt';

export interface MotionAttemptState {
  tried: PieceId[];
}

export type MotionAttemptAction = Action & {
  type: 'vmove.motionAttempt';
  vehicle: PieceId;
  vca?: number;
};

export interface MotionAttemptResultEvent {
  vehicle: PieceId;
  dr: number;
  needed: number;
  passed: boolean;
  vca: number;
}

/** Per-MPh Motion Attempt tracking state (vehicles that have already attempted Motion this MPh). */
export function motionAttemptState(env: QueryEnv): MotionAttemptState {
  return (env.state.ext[MOTION_ATTEMPT_EXT] as MotionAttemptState | undefined) ?? { tried: [] };
}

/**
 * Maximum 1d6 dr needed for `vehicleId` to succeed at a Motion Attempt (ASLRB D2.401):
 * `min(6, 1 + mpInLos)`, where `mpInLos` is the MF/MP expended in LOS of the attempting AFV
 * during the moving unit's current MPh (with optional `mpInLos` override).
 */
export function motionAttemptNeeded(env: QueryEnv, vehicleId: PieceId, mpInLos?: number): number {
  let mp: number;
  if (mpInLos !== undefined) {
    mp = mpInLos;
  } else {
    const p = env.state.pieces[vehicleId];
    const at = p ? hexOf(env.state, p) : null;
    const ms = moveState(env);
    if (!ms || !at) {
      mp = 0;
    } else if (ms.trail && ms.trail.length > 0) {
      mp = ms.trail
        .filter((t) => env.query('los.trace', { from: at, to: t.hex }, { clear: true, hindrance: 0, parts: [] }).clear)
        .reduce((sum, t) => sum + t.mp, 0);
    } else {
      mp = ms.spent[ms.units[0]!] ?? ms.mfHere ?? 0;
    }
  }
  return Math.min(6, 1 + Math.max(0, Math.floor(mp)));
}

function checkMotionAttempt(env: QueryEnv, vehicleId: PieceId, side: SideId, requireDecision: boolean): string | null {
  if (env.state.phase !== 'MPh') return 'Motion Attempts are only allowed during the enemy MPh (ASLRB D2.401)';
  if (side === env.state.attacker) return 'Only the DEFENDER may attempt Motion during the enemy MPh (ASLRB D2.401)';
  if (requireDecision) {
    const top = env.state.decisions[env.state.decisions.length - 1];
    if (top?.kind !== 'firstFire') return 'Motion Attempts are only allowed during a Defensive First Fire window (ASLRB D2.401)';
  }
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return 'Not a vehicle';
  if (p.side !== side) return 'Not your vehicle';
  if (isWreck(p)) return 'A wreck may not attempt Motion (ASLRB D2.401)';
  if (inMotion(p)) return 'Vehicle is already in Motion (ASLRB D2.401)';
  if (p.tags[T3.immob]) return 'An Immobilized vehicle may not attempt Motion (ASLRB D2.401)';
  if (isBogged(p)) return 'A Bogged vehicle may not attempt Motion (ASLRB D2.401)';
  if (isShocked(p)) return 'A Shocked vehicle may not attempt Motion (ASLRB D2.401)';
  if (isStunned(p)) return 'A Stunned vehicle may not attempt Motion (ASLRB D2.401)';
  const never = env.query('vehicle.cannotAttemptMotion', { vehicle: vehicleId }, null);
  if (never) return never;
  if (fireMarker(p) || p.tags[T2.intensive] || swHeldBy(env.state, vehicleId).some((w) => fireMarker(w))) {
    return 'A vehicle that has fired this Player Turn may not attempt Motion (ASLRB D2.401)';
  }
  if (motionAttemptState(env).tried.includes(vehicleId)) {
    return 'Vehicle has already attempted Motion this MPh (ASLRB D2.401)';
  }
  const ms = moveState(env);
  if (!ms?.hex) return 'No enemy unit is currently moving (ASLRB D2.401)';
  const at = hexOf(env.state, p);
  if (!at || !env.query('los.trace', { from: at, to: ms.hex }, { clear: true, hindrance: 0, parts: [] }).clear) {
    return 'Moving unit is not in LOS of the attempting vehicle (ASLRB D2.401)';
  }
  return null;
}

/**
 * Why `vehicleId` of `side` may not make a Motion Attempt now, or null if legal (ASLRB D2.401).
 */
export function motionAttemptIllegal(env: QueryEnv, vehicleId: PieceId, side: SideId): string | null {
  return checkMotionAttempt(env, vehicleId, side, true);
}

export const aslMotionAttemptModule: RuleModule = {
  id: 'asl.motionAttempt',
  ref: 'ASLRB D2.401',
  summary: 'Full ASL DEFENDER Motion Attempts during the enemy MPh with free VCA change on success.',
  requires: ['sk1.movement', 'sk3.vehicleMove'],
  install(r) {
    r.event<{ vehicle: PieceId }>({
      type: 'asl.motionAttempt.tried',
      apply(d, payload) {
        const cur = (d.ext[MOTION_ATTEMPT_EXT] as MotionAttemptState | undefined) ?? { tried: [] };
        if (!cur.tried.includes(payload.vehicle)) {
          d.ext[MOTION_ATTEMPT_EXT] = { tried: [...cur.tried, payload.vehicle] };
        }
      },
    });
    r.event<Record<string, never>>({
      type: 'asl.motionAttempt.reset',
      apply(d) {
        delete d.ext[MOTION_ATTEMPT_EXT];
      },
    });
    r.event<MotionAttemptResultEvent>({
      type: 'asl.motionAttempt.result',
      apply() {},
    });

    r.contribute({
      id: 'asl.motionAttempt.firstFireAvailable',
      query: 'move.firstFireAvailable',
      ref: 'ASLRB D2.401',
      apply(v, { side }, env) {
        if (v) return v;
        const hiddenToo = env.query('move.firstFireCountsHidden', {}, true);
        return Object.values(env.state.pieces).some(
          (p) => p.side === side && !!vehicle(env, p) && (hiddenToo || p.tags[T2.hip] !== true) && !checkMotionAttempt(env, p.id, side, false),
        );
      },
    });

    r.action<MotionAttemptAction>({
      type: 'vmove.motionAttempt',
      decisionKinds: ['firstFire'],
      legal(env) {
        const side = env.state.sides.find((s) => s !== env.state.attacker);
        if (!side) return [];
        return Object.values(env.state.pieces)
          .filter((p) => p.side === side && !!vehicle(env, p) && !motionAttemptIllegal(env, p.id, side))
          .sort(byId)
          .map((p) => ({ type: 'vmove.motionAttempt' as const, vehicle: p.id }));
      },
      validate(env, a) {
        const err = motionAttemptIllegal(env, a.vehicle, a.side);
        if (err) return err;
        if (a.vca !== undefined && (!Number.isInteger(a.vca) || a.vca < 0 || a.vca >= SPINES)) {
          return 'A Vehicle Covered Arc is a hexspine 0-5';
        }
        return null;
      },
      resolve(ctx, a) {
        const p = pieceOf(ctx, a.vehicle);
        const needed = motionAttemptNeeded(ctx, a.vehicle);
        const dr = ctx.roll(`Motion Attempt by ${a.vehicle} (needs <= ${needed})`, 1).dice[0]!;
        const passed = dr <= needed;
        ctx.emit('asl.motionAttempt.tried', { vehicle: a.vehicle });
        let finalVca = vcaOf(p);
        if (passed) {
          const tags: Record<string, boolean | number> = {
            [T3.motion]: true,
            [T3.movingTarget]: true,
          };
          if (a.vca !== undefined) {
            const d = vehicle(ctx, p)!;
            const from = vcaOf(p);
            const delta = (((a.vca - from) % SPINES) + SPINES) % SPINES;
            const tca = d.turret === 'NT' ? a.vca : (tcaOf(ctx, p) + delta) % SPINES;
            tags[T3.vca] = a.vca;
            tags[T2.ca] = tca;
            finalVca = a.vca;
          }
          setTags(ctx, a.vehicle, tags);
        }
        ctx.emit('asl.motionAttempt.result', {
          vehicle: a.vehicle,
          dr,
          needed,
          passed,
          vca: finalVca,
        });
        ctx.popDecision();
        moveInternals.offerFirstFire(ctx);
      },
    });

    r.on<{ phase: string }>({
      id: 'asl.motionAttempt.mphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (ctx.state.ext[MOTION_ATTEMPT_EXT]) ctx.emit('asl.motionAttempt.reset', {});
      },
    });

    // ASLRB D2.4: "A vehicle (and its PRC) which starts its Player Turn in Motion may not Prep Fire
    // and must expend at least one MP (even if just to stop) during its MPh."
    // SK3 vehicleFire already blocks MA Prep Fire; this closes the gap for vehicular MGs and PRC.
    r.contribute({
      id: 'asl.motion.noPrepFire',
      query: 'fire.illegal',
      ref: 'ASLRB D2.4',
      apply(v, { decl, mode }, env) {
        if (v || mode !== 'prep') return v;
        for (const swId of decl.sw) {
          const sw = env.state.pieces[swId];
          if (sw?.loc.kind === 'held') {
            const holder = env.state.pieces[sw.loc.by];
            if (holder && vehicle(env, holder) && inMotion(holder)) {
              return 'A vehicle in Motion may not Prep Fire its MGs (ASLRB D2.4)';
            }
          }
        }
        for (const uId of decl.units) {
          const prc = prcOf(env, uId);
          if (prc) {
            const carrier = env.state.pieces[prc.vehicle];
            if (carrier && inMotion(carrier)) {
              return 'PRC aboard a vehicle in Motion may not Prep Fire (ASLRB D2.4)';
            }
          }
        }
        return null;
      },
    });
  },
};
