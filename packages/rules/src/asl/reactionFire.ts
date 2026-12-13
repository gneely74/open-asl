import type { Action, Ctx, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { noteOriginalDr } from '../common/dice';
import { locOf } from '../common/location';
import { byId, hexOf, otherSide, personnelAt, statics, swHeldBy } from '../common/pieces';
import type { IftResult, SwDef, VehicleDef } from '../common/statics';
import { iftColumn } from '../sk1/fire';
import { P as MP } from '../sk1/morale';
import { FIRST_FIRE, finishDefensiveFire, moveState, shotsLeft, type MoveState } from '../sk1/movement';
import {
  T,
  fireMarker,
  goodOrderLeadersAt,
  inMelee,
  isBroken,
  isPinned,
  mmc,
  pieceOf,
  setTags,
  smc,
  sw,
} from '../sk1/status';
import { T2 } from '../sk2/status';
import { hitLocation } from '../sk3/facing';
import { FT_TK } from '../sk3/infantryVsAfv';
import { PAATC_PASSED, paatcDrm } from '../sk3/paatc';
import { T3, isCe, isWreck, vehicle } from '../sk3/status';
import { attackCcv, nonStopped, resolveVsVehicle } from '../sk3/vehicleCc';
import { applyVehicleEffect, crewTakesResult } from '../sk3/vehicleStatus';

/*
 * Full ASL Reaction Fire (ASLRB D7.21 CC Reaction Fire, D7.22 Non-CC Reaction Fire):
 *
 * - D7.21 (CC Reaction Fire): During the enemy MPh, Good Order unbroken unpinned DEFENDER Infantry in the
 *   same Location as a moving enemy AFV (during a Defensive First Fire window) may make a CC Reaction Fire
 *   attack against that AFV, once per MP expenditure and never if already marked Final Fire. Non-immune
 *   MMCs must first pass a PAATC (2d6 <= morale; pinned on failure, ending the attempt). On success, a CC
 *   attack vs the AFV is resolved using CCV and standard CC vs AFV DRMs (<= CCV - 1 wrecks the AFV;
 *   === CCV immobilizes it), marking the attacking units First Fire (or Final Fire if already First Fire).
 *
 * - D7.22 (Non-CC Reaction Fire): During the enemy MPh, Good Order unbroken unpinned DEFENDER Infantry in
 *   the same Location as a moving enemy vehicle may make a Non-CC Reaction Fire attack with inherent Small
 *   Arms (TPBF), MG (TPBF), LATW, or FT, even if already marked First Fire (as SFF/FPF-style Reaction Fire,
 *   marking them Final Fire). Small Arms/MG require a vulnerable target (CE crew, Open-Topped, or unarmored
 *   vehicle); LATW/FT may attack any AFV.
 */

export const REACTION_FIRE_EXT = 'asl.reactionFire';

export type CcReactionOutcome = 'wreck' | 'immobilized' | 'casualtyReduction' | 'none' | 'paatcFailed';
export type NonCcReactionOutcome = 'wreck' | 'immobilized' | 'STUN' | 'stun' | 'bu' | 'miss' | 'bounce' | 'malf' | string;

export interface ReactionFireRecord {
  kind: 'cc' | 'nonCc';
  units: PieceId[];
  vehicle: PieceId;
  trailAt: number;
  outcome: string;
}

export interface ReactionFireState {
  /** Last trail index at which each unit attempted CC Reaction Fire this MPh. */
  ccThisExp: Record<PieceId, number>;
  /** Last trail index at which each unit attempted Non-CC Reaction Fire this MPh. */
  nonCcThisExp: Record<PieceId, number>;
  /** Reaction Fire attacks resolved during the current MPh. */
  attacks: ReactionFireRecord[];
}

export type CcReactionFireAction = Action & {
  type: 'reactionFire.cc';
  units: PieceId[];
  vehicle: PieceId;
};

export type NonCcReactionFireAction = Action & {
  type: 'reactionFire.nonCc';
  unit: PieceId;
  vehicle: PieceId;
  weapon?: PieceId;
};

export interface CcReactionFireEvent {
  units: PieceId[];
  vehicle: PieceId;
  paatcDr?: number;
  paatcPassed: boolean;
  ccDr?: number;
  ccv: number;
  drm: number;
  outcome: CcReactionOutcome;
}

export interface NonCcReactionFireEvent {
  unit: PieceId;
  vehicle: PieceId;
  weapon?: PieceId;
  fp: number;
  dr: number;
  drm: number;
  outcome: NonCcReactionOutcome;
}

const EMPTY_STATE: ReactionFireState = { ccThisExp: {}, nonCcThisExp: {}, attacks: [] };

const LATW_TYPES = new Set<SwDef['type']>(['BAZ', 'PSK', 'PIAT', 'PF', 'ATR']);
const MG_TYPES = new Set<SwDef['type']>(['LMG', 'MMG', 'HMG']);
const TARGET_SIZE_DRM: Record<VehicleDef['targetSize'], number> = {
  veryLarge: -2,
  large: -1,
  normal: 0,
  small: 1,
  verySmall: 2,
};

/** Current MPh Reaction Fire tracking state (`state.ext[REACTION_FIRE_EXT]`). */
export function reactionFireState(env: QueryEnv): ReactionFireState {
  return (env.state.ext[REACTION_FIRE_EXT] as ReactionFireState | undefined) ?? EMPTY_STATE;
}

/** Whether `p` is exempt from taking a PAATC against `vehicleId` (ASLRB A11.6, D7.21). */
function isPaatcImmune(env: QueryEnv, p: Piece, vehicleId: PieceId): boolean {
  if (!mmc(env, p)) return true; // Leaders and Heroes never take PAATC
  if (p.tags[PAATC_PASSED + vehicleId] === true) return true;
  if (p.tags['fanatic'] === true || p.tags['berserk'] === true || p.tags['heroic'] === true) return true;
  return env.query('paatc.exempt', { unit: p.id }, false);
}

/** Roll a PAATC for `unit` against `vehicleId`, mirroring `sk3/paatc.ts` while returning the 2d6 total. */
function rollPaatc(ctx: Ctx, unit: PieceId, vehicleId: PieceId): { passed: boolean; dr?: number } {
  const p = pieceOf(ctx, unit);
  if (isPaatcImmune(ctx, p, vehicleId)) return { passed: true };
  const m = mmc(ctx, p)!;
  const morale = ctx.query('unit.morale', { unit }, m.morale);
  const { drm, explain } = paatcDrm(ctx, unit);
  const roll = ctx.roll(`PAATC ${unit} vs ${vehicleId}`);
  noteOriginalDr(ctx, roll, 'TC', p.side, unit);
  const passed = roll.total + drm <= morale;
  ctx.emit('sk3.paatc', {
    unit,
    vehicle: vehicleId,
    reason: 'reactionFire',
    dr: roll.dice as [number, number],
    drm,
    explain,
    morale,
    passed,
  });
  if (passed) setTags(ctx, unit, { [PAATC_PASSED + vehicleId]: true });
  else ctx.proc<(c: Ctx, id: PieceId) => void>(MP.pin)(ctx, unit);
  return { passed, dr: roll.total };
}

function checkCcReactionFire(
  env: QueryEnv,
  units: PieceId[],
  vehicleId: PieceId,
  side: SideId,
  requireDecision: boolean,
): string | null {
  if (env.state.phase !== 'MPh') {
    return 'CC Reaction Fire is only allowed during the enemy MPh (ASLRB D7.21)';
  }
  if (side === env.state.attacker) {
    return 'Only the DEFENDER may make CC Reaction Fire during the enemy MPh (ASLRB D7.21)';
  }
  if (requireDecision) {
    const top = env.state.decisions[env.state.decisions.length - 1];
    if (top?.kind !== FIRST_FIRE) {
      return 'CC Reaction Fire is only allowed during a Defensive First Fire window (ASLRB D7.21)';
    }
  }
  const ms = moveState(env);
  if (!ms?.vehicle || !ms.hex) {
    return 'No enemy vehicle is currently moving (ASLRB D7.21)';
  }
  if (ms.units[0] !== vehicleId) {
    return 'Target vehicle is not the currently moving AFV (ASLRB D7.21)';
  }
  const v = env.state.pieces[vehicleId];
  if (!v || !vehicle(env, v) || isWreck(v)) {
    return 'Target must be a non-wreck enemy AFV (ASLRB D7.21)';
  }
  if (v.side === side) {
    return 'Cannot make CC Reaction Fire against a friendly AFV (ASLRB D7.21)';
  }
  if (!units.length) {
    return 'At least one DEFENDER Infantry unit is required for CC Reaction Fire (ASLRB D7.21)';
  }
  if (new Set(units).size !== units.length) {
    return 'Duplicate unit in CC Reaction Fire attack (ASLRB D7.21)';
  }
  if (units.length > 2) {
    return 'At most two units (one MMC and one SMC) may combine in CC Reaction Fire (ASLRB D7.21, A11.5)';
  }

  const st = reactionFireState(env);
  const trailAt = ms.trail?.length ?? 0;
  const pieces: Piece[] = [];

  for (const id of units) {
    const p = env.state.pieces[id];
    if (!p || p.side !== side) {
      return 'Only friendly DEFENDER Infantry may make CC Reaction Fire (ASLRB D7.21)';
    }
    if (!mmc(env, p) && !smc(env, p)) {
      return 'Only Infantry may make CC Reaction Fire (ASLRB D7.21)';
    }
    if (locOf(env.state, p) !== ms.hex) {
      return 'CC Reaction Fire requires the Infantry to be in the same hex as the moving AFV (ASLRB D7.21)';
    }
    if (isBroken(p)) {
      return 'Broken Infantry may not make CC Reaction Fire (ASLRB D7.21)';
    }
    if (isPinned(p)) {
      return 'Pinned Infantry may not make CC Reaction Fire (ASLRB D7.21)';
    }
    if (inMelee(env, locOf(env.state, p))) {
      return 'Infantry locked in Melee may not make CC Reaction Fire (ASLRB D7.21)';
    }
    const marker = fireMarker(p);
    if (marker === 'final') {
      return 'A unit marked Final Fire may not make CC Reaction Fire (ASLRB D7.21)';
    }
    if (marker === 'prep' || marker === 'adv' || marker === 'bff') {
      return 'A unit that has already fired this Player Turn may not make CC Reaction Fire (ASLRB D7.21)';
    }
    if (st.ccThisExp[id] === trailAt) {
      return 'Unit has already made CC Reaction Fire against this MP expenditure (ASLRB D7.21)';
    }
    if (shotsLeft(env, ms, id) <= 0) {
      return 'Unit has no shots remaining for the MP expended in this hex (ASLRB D7.21)';
    }
    pieces.push(p);
  }

  if (pieces.length === 2) {
    const hasMmc = pieces.some((p) => !!mmc(env, p));
    const hasSmc = pieces.some((p) => !!smc(env, p));
    if (!hasMmc || !hasSmc) {
      return 'Two units may combine in CC Reaction Fire only as one MMC with one SMC (ASLRB D7.21, A11.5)';
    }
  }

  return null;
}

/**
 * Why `units` of `side` may not make a CC Reaction Fire attack against `vehicleId` now, or null if legal (ASLRB D7.21).
 */
export function ccReactionFireIllegal(
  env: QueryEnv,
  units: PieceId[],
  vehicleId: PieceId,
  side: SideId,
): string | null {
  return checkCcReactionFire(env, units, vehicleId, side, true);
}

function checkNonCcReactionFire(
  env: QueryEnv,
  unitId: PieceId,
  vehicleId: PieceId,
  side: SideId,
  weaponId: PieceId | undefined,
  requireDecision: boolean,
): string | null {
  if (env.state.phase !== 'MPh') {
    return 'Non-CC Reaction Fire is only allowed during the enemy MPh (ASLRB D7.22)';
  }
  if (side === env.state.attacker) {
    return 'Only the DEFENDER may make Non-CC Reaction Fire during the enemy MPh (ASLRB D7.22)';
  }
  if (requireDecision) {
    const top = env.state.decisions[env.state.decisions.length - 1];
    if (top?.kind !== FIRST_FIRE) {
      return 'Non-CC Reaction Fire is only allowed during a Defensive First Fire window (ASLRB D7.22)';
    }
  }
  const ms = moveState(env);
  if (!ms?.vehicle || !ms.hex) {
    return 'No enemy vehicle is currently moving (ASLRB D7.22)';
  }
  if (ms.units[0] !== vehicleId) {
    return 'Target vehicle is not the currently moving vehicle (ASLRB D7.22)';
  }
  const v = env.state.pieces[vehicleId];
  const vd = v ? vehicle(env, v) : null;
  if (!v || !vd || isWreck(v)) {
    return 'Target must be a non-wreck enemy vehicle (ASLRB D7.22)';
  }
  if (v.side === side) {
    return 'Cannot make Non-CC Reaction Fire against a friendly vehicle (ASLRB D7.22)';
  }
  const p = env.state.pieces[unitId];
  if (!p || p.side !== side) {
    return 'Only friendly DEFENDER Infantry may make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  const m = mmc(env, p);
  const s = smc(env, p);
  if (!m && !s) {
    return 'Only Infantry may make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  if (locOf(env.state, p) !== ms.hex) {
    return 'Non-CC Reaction Fire requires the Infantry to be in the same hex as the moving vehicle (ASLRB D7.22)';
  }
  if (isBroken(p)) {
    return 'Broken Infantry may not make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  if (isPinned(p)) {
    return 'Pinned Infantry may not make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  if (inMelee(env, locOf(env.state, p))) {
    return 'Infantry locked in Melee may not make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  const marker = fireMarker(p);
  if (marker === 'final') {
    return 'A unit marked Final Fire may not make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  if (marker === 'prep' || marker === 'adv' || marker === 'bff') {
    return 'A unit that has already fired this Player Turn may not make Non-CC Reaction Fire (ASLRB D7.22)';
  }
  const st = reactionFireState(env);
  const trailAt = ms.trail?.length ?? 0;
  if (st.nonCcThisExp[unitId] === trailAt) {
    return 'Unit has already made Non-CC Reaction Fire against this MP expenditure (ASLRB D7.22)';
  }
  if (shotsLeft(env, ms, unitId) <= 0) {
    return 'Unit has no shots remaining for the MP expended in this hex (ASLRB D7.22)';
  }

  const vulnerableToSmallArms = isCe(v) || !!vd.openTopped || !!vd.unarmored;

  if (weaponId !== undefined) {
    const w = env.state.pieces[weaponId];
    if (!w || w.loc.kind !== 'held' || w.loc.by !== unitId) {
      return 'Weapon must be possessed by the firing unit (ASLRB D7.22)';
    }
    const wd = sw(env, w);
    if (!wd) {
      return 'Weapon must be a Support Weapon (ASLRB D7.22)';
    }
    if (w.tags[T.malf]) {
      return 'A malfunctioned weapon may not make Non-CC Reaction Fire (ASLRB D7.22)';
    }
    if (w.tags[T.dismantled]) {
      return 'A dismantled weapon may not make Non-CC Reaction Fire (ASLRB D7.22)';
    }
    const wm = fireMarker(w);
    if (wm === 'final' || wm === 'prep' || wm === 'adv' || wm === 'bff') {
      return 'Weapon has already exhausted its fire this Player Turn (ASLRB D7.22)';
    }
    if (!LATW_TYPES.has(wd.type) && !MG_TYPES.has(wd.type) && wd.type !== 'FT') {
      return `Weapon type ${wd.type} may not be used for in-hex Non-CC Reaction Fire (ASLRB D7.22)`;
    }
    if (MG_TYPES.has(wd.type) && !vulnerableToSmallArms) {
      return 'MG Non-CC Reaction Fire requires a Crew Exposed, Open-Topped, or unarmored target vehicle (ASLRB D7.22)';
    }
  } else {
    const inherentFp = m?.fp ?? s?.hero?.fp ?? 0;
    if (inherentFp <= 0) {
      return 'Unit has no inherent FP for Small Arms Non-CC Reaction Fire (ASLRB D7.22)';
    }
    if (!vulnerableToSmallArms) {
      return 'Small Arms Non-CC Reaction Fire requires a Crew Exposed, Open-Topped, or unarmored target vehicle (ASLRB D7.22)';
    }
  }

  return null;
}

/**
 * Why `unitId` of `side` may not make a Non-CC Reaction Fire attack against `vehicleId` now, or null if legal (ASLRB D7.22).
 */
export function nonCcReactionFireIllegal(
  env: QueryEnv,
  unitId: PieceId,
  vehicleId: PieceId,
  side: SideId,
  weaponId?: PieceId,
): string | null {
  return checkNonCcReactionFire(env, unitId, vehicleId, side, weaponId, true);
}

/** Mark firing unit (and optional SW) First Fire if unmarked, or Final Fire if already First Fire. */
function markReactionFirer(ctx: Ctx, unitId: PieceId, weaponId?: PieceId) {
  const p = ctx.state.pieces[unitId];
  if (!p || p.loc.kind !== 'hex') return;
  const nextMarker = fireMarker(p) === 'first' ? 'final' : 'first';
  setTags(ctx, unitId, { [T.fire]: nextMarker, ...(weaponId ? { [T.firedSw]: true } : {}) });
  if (weaponId && ctx.state.pieces[weaponId]?.loc.kind === 'held') {
    setTags(ctx, weaponId, { [T.fire]: nextMarker });
  }
}

export const aslReactionFireModule: RuleModule = {
  id: 'asl.reactionFire',
  ref: 'ASLRB D7.21, D7.22',
  summary: 'Full ASL CC Reaction Fire (D7.21) and Non-CC Reaction Fire (D7.22) during the enemy MPh.',
  requires: ['sk1.movement', 'sk1.fire', 'sk3.cc', 'sk3.paatc', 'sk3.vehicleMove', 'sk3.vehicleStatus'],
  install(r) {
    r.event<CcReactionFireEvent>({
      type: 'asl.reactionFire.cc',
      apply(d, payload) {
        const cur = (d.ext[REACTION_FIRE_EXT] as ReactionFireState | undefined) ?? EMPTY_STATE;
        const ms = d.ext['sk1.move'] as MoveState | undefined;
        const trailAt = ms?.trail?.length ?? 0;
        const ccThisExp = { ...cur.ccThisExp };
        for (const u of payload.units) ccThisExp[u] = trailAt;
        d.ext[REACTION_FIRE_EXT] = {
          ccThisExp,
          nonCcThisExp: cur.nonCcThisExp,
          attacks: [
            ...cur.attacks,
            { kind: 'cc', units: payload.units, vehicle: payload.vehicle, trailAt, outcome: payload.outcome },
          ],
        } satisfies ReactionFireState;
      },
    });

    r.event<NonCcReactionFireEvent>({
      type: 'asl.reactionFire.nonCc',
      apply(d, payload) {
        const cur = (d.ext[REACTION_FIRE_EXT] as ReactionFireState | undefined) ?? EMPTY_STATE;
        const ms = d.ext['sk1.move'] as MoveState | undefined;
        const trailAt = ms?.trail?.length ?? 0;
        d.ext[REACTION_FIRE_EXT] = {
          ccThisExp: cur.ccThisExp,
          nonCcThisExp: { ...cur.nonCcThisExp, [payload.unit]: trailAt },
          attacks: [
            ...cur.attacks,
            { kind: 'nonCc', units: [payload.unit], vehicle: payload.vehicle, trailAt, outcome: payload.outcome },
          ],
        } satisfies ReactionFireState;
      },
    });

    r.event<Record<string, never>>({
      type: 'asl.reactionFire.reset',
      apply(d) {
        delete d.ext[REACTION_FIRE_EXT];
      },
    });

    // Keep the Defensive First Fire window open when any DEFENDER unit in the moving AFV's hex has legal Reaction Fire.
    r.contribute({
      id: 'asl.reactionFire.firstFireAvailable',
      query: 'move.firstFireAvailable',
      ref: 'ASLRB D7.21, D7.22',
      apply(v, { hex, side }, env) {
        if (v) return v;
        const ms = moveState(env);
        if (!ms?.vehicle || !ms.hex) return false;
        const vehicleId = ms.units[0]!;
        const hiddenToo = env.query('move.firstFireCountsHidden', {}, true);
        return personnelAt(env, hex, side).some((p) => {
          if (!hiddenToo && p.tags[T2.hip] === true) return false;
          if (!checkCcReactionFire(env, [p.id], vehicleId, side, false)) return true;
          if (!checkNonCcReactionFire(env, p.id, vehicleId, side, undefined, false)) return true;
          return swHeldBy(env.state, p.id).some(
            (w) => !checkNonCcReactionFire(env, p.id, vehicleId, side, w.id, false),
          );
        });
      },
    });

    // ---------------------------------------------------------------- CC Reaction Fire (ASLRB D7.21)
    r.action<CcReactionFireAction>({
      type: 'reactionFire.cc',
      decisionKinds: [FIRST_FIRE],
      legal(env) {
        const ms = moveState(env);
        if (!ms?.vehicle || !ms.hex) return [];
        const vehicleId = ms.units[0]!;
        const side = otherSide(env.state, env.state.attacker);
        const candidates = personnelAt(env, ms.hex, side)
          .filter((p) => !ccReactionFireIllegal(env, [p.id], vehicleId, side))
          .sort(byId);
        const actions: { type: 'reactionFire.cc'; units: PieceId[]; vehicle: PieceId }[] = candidates.map((p) => ({
          type: 'reactionFire.cc',
          units: [p.id],
          vehicle: vehicleId,
        }));
        const mmcs = candidates.filter((p) => !!mmc(env, p));
        const smcs = candidates.filter((p) => !!smc(env, p));
        for (const m of mmcs) {
          for (const s of smcs) {
            const pair = [m.id, s.id];
            if (!ccReactionFireIllegal(env, pair, vehicleId, side)) {
              actions.push({ type: 'reactionFire.cc', units: pair, vehicle: vehicleId });
            }
          }
        }
        return actions;
      },
      validate: (env, a) => ccReactionFireIllegal(env, a.units, a.vehicle, a.side),
      resolve(ctx, a) {
        const v = pieceOf(ctx, a.vehicle);
        const hex = hexOf(ctx.state, v)!;

        // Pre-compute CCV and DRM for reporting in `asl.reactionFire.cc`.
        const alreadyFired = a.units.some((id) => {
          const u = pieceOf(ctx, id);
          return !!fireMarker(u) || !!u.tags[T.firedSw] || swHeldBy(ctx.state, id).some((w) => !!fireMarker(w));
        });
        const { ccv: baseCcv } = attackCcv(ctx, a.units);
        const ccv = baseCcv - (alreadyFired ? 1 : 0);
        const drm = ctx.explain('cc.drm', { hex, attackers: a.units, targets: [a.vehicle], side: a.side }, 0).value;

        // Roll PAATC for any non-immune MMC in `a.units` (ASLRB D7.21, A11.6).
        let paatcDr: number | undefined;
        let paatcPassed = true;
        for (const id of a.units) {
          const res = rollPaatc(ctx, id, a.vehicle);
          if (res.dr !== undefined) paatcDr = res.dr;
          if (!res.passed) {
            paatcPassed = false;
            break;
          }
        }

        if (!paatcPassed) {
          ctx.emit('asl.reactionFire.cc', {
            units: a.units,
            vehicle: a.vehicle,
            ...(paatcDr !== undefined ? { paatcDr } : {}),
            paatcPassed: false,
            ccv,
            drm,
            outcome: 'paatcFailed',
          } satisfies CcReactionFireEvent);
          finishDefensiveFire(ctx, []);
          return;
        }

        const { dr, result } = resolveVsVehicle(ctx, a.side, a.units, a.vehicle, {
          reaction: true,
          alreadyFired,
        });
        const outcome: CcReactionOutcome = result === 'eliminated' ? 'wreck' : result;

        for (const id of a.units) markReactionFirer(ctx, id);

        ctx.emit('asl.reactionFire.cc', {
          units: a.units,
          vehicle: a.vehicle,
          ...(paatcDr !== undefined ? { paatcDr } : {}),
          paatcPassed: true,
          ccDr: dr,
          ccv,
          drm,
          outcome,
        } satisfies CcReactionFireEvent);

        finishDefensiveFire(ctx, a.units);
      },
    });

    // ---------------------------------------------------------------- Non-CC Reaction Fire (ASLRB D7.22)
    r.action<NonCcReactionFireAction>({
      type: 'reactionFire.nonCc',
      decisionKinds: [FIRST_FIRE],
      legal(env) {
        const ms = moveState(env);
        if (!ms?.vehicle || !ms.hex) return [];
        const vehicleId = ms.units[0]!;
        const side = otherSide(env.state, env.state.attacker);
        const actions: { type: 'reactionFire.nonCc'; unit: PieceId; vehicle: PieceId; weapon?: PieceId }[] = [];
        for (const p of personnelAt(env, ms.hex, side).sort(byId)) {
          if (!nonCcReactionFireIllegal(env, p.id, vehicleId, side)) {
            actions.push({ type: 'reactionFire.nonCc', unit: p.id, vehicle: vehicleId });
          }
          for (const w of swHeldBy(env.state, p.id).sort(byId)) {
            if (!nonCcReactionFireIllegal(env, p.id, vehicleId, side, w.id)) {
              actions.push({ type: 'reactionFire.nonCc', unit: p.id, vehicle: vehicleId, weapon: w.id });
            }
          }
        }
        return actions;
      },
      validate: (env, a) => nonCcReactionFireIllegal(env, a.unit, a.vehicle, a.side, a.weapon),
      resolve(ctx, a) {
        const p = pieceOf(ctx, a.unit);
        const v = pieceOf(ctx, a.vehicle);
        const vd = vehicle(ctx, v)!;
        const wasCe = isCe(v);
        const isSubsequent = fireMarker(p) === 'first';
        const weapon = a.weapon ? pieceOf(ctx, a.weapon) : undefined;
        const wd = weapon ? sw(ctx, weapon)! : undefined;

        let fp = 0;
        let dr = 0;
        let drm = 0;
        let outcome: NonCcReactionOutcome = 'none';

        if (wd && wd.type === 'FT') {
          // Flamethrower vs AFV in same hex (ASLRB D7.22, A22.34).
          fp = wd.fp;
          const tk = FT_TK + (wasCe ? 1 : 0) + (vd.openTopped ? 2 : 0);
          const roll = ctx.roll(`Non-CC Reaction Fire FT ${weapon!.id} vs ${a.vehicle} (TK ${tk})`);
          dr = roll.total;
          const x = wd.x ?? 10;
          if (dr !== 12 && dr <= tk) {
            applyVehicleEffect(ctx, a.vehicle, 'wreck', `Non-CC Reaction Fire FT (TK ${tk}, DR ${dr})`);
            outcome = 'wreck';
          } else if (wasCe) {
            const col = iftColumn(ctx, wd.fp);
            const res: IftResult = col === null ? { kind: 'none' } : statics(ctx).tables.ift(col, dr + vd.ceDrm);
            crewTakesResult(ctx, a.vehicle, res, 'Non-CC Reaction Fire FT Collateral');
            outcome = postCrewOutcome(ctx, a.vehicle, wasCe, res);
          }
          markReactionFirer(ctx, a.unit, a.weapon);
          if (dr >= x) ctx.emit('piece.eliminated', { id: weapon!.id, reason: 'FT removed (X#)' });
        } else if (wd && LATW_TYPES.has(wd.type)) {
          // LATW in-hex To Hit + To Kill (rear aspect per D3.2).
          fp = wd.fp;
          const basicTh = wd.latw?.th[0] ?? 10;
          drm =
            (nonStopped(ctx, v) ? 2 : 0) +
            TARGET_SIZE_DRM[vd.targetSize] +
            (isSubsequent ? 1 : 0);
          const thRoll = ctx.roll(`Non-CC Reaction Fire ${weapon!.id} TH vs ${a.vehicle} (TH ${basicTh})`);
          dr = thRoll.total;
          const bNum = wd.b ?? 12;
          if (dr >= bNum) {
            setTags(ctx, weapon!.id, { [T.malf]: true });
            outcome = 'malf';
          } else if (dr + drm <= basicTh) {
            const [white, colored] = thRoll.dice as [number, number];
            const loc = hitLocation(white, colored);
            const af = loc === 'turret' ? vd.af.turret.rear : vd.af.hull.rear;
            const baseTk = wd.latw?.tk ?? 5;
            const rearBonus = wd.type === 'ATR' ? 1 : 0;
            const finalTk = baseTk + rearBonus - af;
            const tkRoll = ctx.roll(`Non-CC Reaction Fire ${weapon!.id} TK vs ${a.vehicle} (${loc} rear, TK ${finalTk})`);
            if (tkRoll.total !== 12 && tkRoll.total < finalTk) {
              applyVehicleEffect(ctx, a.vehicle, 'wreck', `Non-CC Reaction Fire ${wd.type} (TK ${finalTk}, DR ${tkRoll.total})`);
              outcome = 'wreck';
            } else if (tkRoll.total !== 12 && tkRoll.total === finalTk) {
              applyVehicleEffect(ctx, a.vehicle, 'immobilized', `Non-CC Reaction Fire ${wd.type} (TK ${finalTk}, DR ${tkRoll.total})`);
              outcome = 'immobilized';
            } else {
              outcome = 'bounce';
            }
          } else {
            outcome = 'miss';
          }
          markReactionFirer(ctx, a.unit, a.weapon);
        } else {
          // Inherent Small Arms or MG TPBF vs CE crew / OT AFV / unarmored vehicle (ASLRB D7.22, A7.211).
          const m = mmc(ctx, p);
          const s = smc(ctx, p);
          const baseFp = wd ? wd.fp : (m?.fp ?? s?.hero?.fp ?? 0);
          fp = baseFp * 3 * (isSubsequent ? 0.5 : 1);
          const col = iftColumn(ctx, fp);
          const loc = locOf(ctx.state, p)!;
          const leaders = goodOrderLeadersAt(ctx, loc, a.side);
          const leaderDrm = leaders.length
            ? Math.min(0, ...leaders.map((l) => ctx.query('unit.leadership', { unit: l.id, for: a.unit }, smc(ctx, l)!.leadership)))
            : 0;
          const targetDrm = vd.unarmored ? 0 : vd.ceDrm;
          drm = targetDrm + leaderDrm;
          const roll = ctx.roll(`Non-CC Reaction Fire ${a.unit} vs ${a.vehicle} (${col ?? 0} FP, DRM ${drm})`);
          noteOriginalDr(ctx, roll, 'IFT', a.side, a.unit);
          dr = roll.total;
          const res: IftResult = col === null ? { kind: 'none' } : statics(ctx).tables.ift(col, dr + drm);
          if (vd.unarmored && (res.kind === 'KIA' || res.kind === 'K')) {
            applyVehicleEffect(ctx, a.vehicle, 'wreck', `Non-CC Reaction Fire (${res.kind})`);
            outcome = 'wreck';
          } else {
            crewTakesResult(ctx, a.vehicle, res, 'Non-CC Reaction Fire', !!vd.openTopped || !!vd.unarmored);
            outcome = postCrewOutcome(ctx, a.vehicle, wasCe, res);
          }
          markReactionFirer(ctx, a.unit, a.weapon);
        }

        ctx.emit('asl.reactionFire.nonCc', {
          unit: a.unit,
          vehicle: a.vehicle,
          ...(a.weapon ? { weapon: a.weapon } : {}),
          fp,
          dr,
          drm,
          outcome,
        } satisfies NonCcReactionFireEvent);

        finishDefensiveFire(ctx, [a.unit]);
      },
    });

    // Clear MPh Reaction Fire tracking when the Movement Phase ends.
    r.on<{ phase: string }>({
      id: 'asl.reactionFire.mphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (ctx.state.ext[REACTION_FIRE_EXT]) ctx.emit('asl.reactionFire.reset', {});
      },
    });
  },
};

function postCrewOutcome(ctx: Ctx, vehicleId: PieceId, wasCe: boolean, res: IftResult): NonCcReactionOutcome {
  const after = pieceOf(ctx, vehicleId);
  if (isWreck(after)) return 'wreck';
  if (after.tags[T3.stunRecall]) return 'STUN';
  if (after.tags[T3.stun] === 'fresh') return 'stun';
  if (wasCe && !isCe(after)) return 'bu';
  return res.kind === 'none' ? 'none' : res.kind;
}
