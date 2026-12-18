import type { Action, Ctx, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import {
  byId,
  defOf,
  hexOf,
  isFixedWeapon,
  isGunDef,
  isSwDef,
  isVehicleDef,
  isWeaponDef,
  otherSide,
  personnelAt,
  unpossessedWeaponsAt,
  vehiclesAt,
} from '../common/pieces';
import { locOf } from '../common/location';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { CC_HEX } from '../sk1/closeCombat';
import { isHidden } from '../sk2/status';
import { capturedUseExempt } from '../sk1/forceRules';
import {
  T,
  isBroken,
  isGoodOrder,
  isPinned,
  mmc,
  pieceOf,
  setTags,
  sideNationalities,
  smc,
} from '../sk1/status';
import { isWreck, vehicle } from '../sk3/status';
import { ABANDONED_TAG, isAbandoned } from './crewSurvival';

/*
 * Full ASL Captured Equipment (ASLRB A21.1–A21.2).
 *
 * - A21.1 Possession: Any enemy SW/Gun (other than a fixed vehicular MG) may be possessed and used by its
 *   new owner via Recovery, subject to captured-use penalties.
 * - A21.11 Malfunction: A captured Gun/SW (or vehicle) has its B#/X# decreased by 2 (allied/non-qualified
 *   cross-nationality use on a mixed force incurs a 1-point penalty when not captured).
 * - A21.12 Performance: Captured weapons reduce Multiple ROF by 1; captured ordnance uses Red TH#s and adds
 *   a +2 To Hit DRM (Case H).
 * - A21.13 Non-Qualified Use: Crew-served ordnance operated by a non-qualified MMC suffers +2 TH DRM and
 *   breakdown penalties (doubled for non-qualified enemy MMC).
 * - A21.2 / A21.22 Captured Vehicles: An Abandoned enemy AFV may be captured in the CCPh when uncontested
 *   by enemy Personnel; a captured AFV suffers Red MP penalties (D2.51) and captured weapon penalties.
 */

export const CAPTURED_EXT = 'asl.capturedEquipment';
export const CAPTURED_TAG = 'captured';

export type CaptureEquipmentAction = Action & {
  type: 'equipment.capture';
  unit: PieceId;
  target: PieceId;
};

export interface EquipmentCapturedEvent {
  unit: PieceId;
  target: PieceId;
  side: SideId;
  originalNationality: string;
}

export interface CapturedEquipmentRecord {
  target: PieceId;
  originalNationality: string;
  capturedBy: SideId;
  capturedByUnit: PieceId;
  temporaryCrew?: 'crew' | 'hs' | 'smc' | 'driver';
}

export interface CapturedEquipmentState {
  captured: Record<PieceId, CapturedEquipmentRecord>;
}

function capturedState(env: QueryEnv): CapturedEquipmentState {
  return (env.state.ext[CAPTURED_EXT] as CapturedEquipmentState | undefined) ?? { captured: {} };
}

/**
 * Whether `pieceId` is captured enemy equipment (SW, Gun, or Vehicle) when used or held by `possessorSide`
 * (defaulting to the piece's current holder's side, or the piece's own side).
 *
 * Respects allied/axis mixed-force co-belligerents listed in `sideNationalities(env, side)` and SSR
 * `capturedUseExempt` waivers (ASLRB A21.11).
 */
export function isCapturedEquipment(env: QueryEnv, pieceId: PieceId, possessorSide?: SideId): boolean {
  const p = env.state.pieces[pieceId];
  if (!p) return false;
  const d = defOf(env, p);
  if (!isWeaponDef(d) && !isVehicleDef(d)) return false;

  const holder = p.loc.kind === 'held' ? env.state.pieces[p.loc.by] : undefined;
  const side = possessorSide ?? holder?.side ?? p.side;

  if (capturedUseExempt(env, pieceId, holder?.id)) return false;

  const friendlyNats = sideNationalities(env, side);
  if (friendlyNats.includes(d.nationality)) return false;

  return true;
}

/**
 * Whether `weaponId` is an allied/axis cross-nationality weapon on a mixed-nationality side (not captured,
 * because the side fields that nationality, but its current possessor has a different counter nationality).
 */
function isAlliedCrossNationality(env: QueryEnv, weaponId: PieceId, firerSide: SideId): boolean {
  const w = env.state.pieces[weaponId];
  if (!w || w.loc.kind !== 'held') return false;
  const holder = env.state.pieces[w.loc.by];
  if (!holder || holder.side !== firerSide) return false;
  const wd = defOf(env, w);
  const hd = defOf(env, holder);
  return sideNationalities(env, firerSide).includes(wd.nationality) && hd.nationality !== wd.nationality;
}

/**
 * Breakdown number (B#/X#) penalty for `weaponId` fired by `firerSide` (ASLRB A21.11–A21.12):
 * - `2`: captured SW, Gun, or Vehicle MA (B#/X# decreased by 2).
 * - `1`: allied cross-nationality use on a mixed force, or non-qualified friendly Gun use.
 * - `0`: same-nationality qualified use or SSR `capturedUseExempt`.
 */
export function capturedBreakdownPenalty(env: QueryEnv, weaponId: PieceId, firerSide: SideId): number {
  const w = env.state.pieces[weaponId];
  if (!w) return 0;
  const d = defOf(env, w);
  if (!isWeaponDef(d) && !isVehicleDef(d)) return 0;

  const holder = w.loc.kind === 'held' ? env.state.pieces[w.loc.by] : undefined;
  if (capturedUseExempt(env, weaponId, holder?.id)) return 0;

  if (isCapturedEquipment(env, weaponId, firerSide)) return 2;

  if (isAlliedCrossNationality(env, weaponId, firerSide)) return 1;

  if (isGunDef(d) && holder && mmc(env, holder)?.kind !== 'crew') return 1;

  return 0;
}

/** Whether a weapon/vehicle piece fires as ordnance (Gun, Vehicle MA, or SW Mortar/LATW). */
function isOrdnanceEquipment(env: QueryEnv, weaponId: PieceId): boolean {
  const w = env.state.pieces[weaponId];
  if (!w) return false;
  const d = defOf(env, w);
  if (isGunDef(d)) return true;
  if (isVehicleDef(d)) return !!d.ma;
  if (isSwDef(d)) return !!d.ordnance || !!d.latw || d.type === 'MTR' || d.type === 'BAZ' || d.type === 'PSK' || d.type === 'PIAT';
  return false;
}

/**
 * To Hit DRM for captured or non-qualified ordnance (Gun, ordnance SW, or AFV MA) per ASLRB A21.11–A21.13:
 * - `+2` for captured ordnance (Case H, A21.12) or non-qualified Gun use (A21.13).
 * - `+4` for a captured AFV manned by an Infantry HS temporary crew (A21.22 doubled penalty).
 * - `0` for non-ordnance SW, same-nationality qualified use, or SSR `capturedUseExempt`.
 */
export function capturedOrdnanceThDrm(env: QueryEnv, weaponId: PieceId, firerSide: SideId): number {
  const w = env.state.pieces[weaponId];
  if (!w || !isOrdnanceEquipment(env, weaponId)) return 0;

  const holder = w.loc.kind === 'held' ? env.state.pieces[w.loc.by] : undefined;
  if (capturedUseExempt(env, weaponId, holder?.id)) return 0;

  if (isCapturedEquipment(env, weaponId, firerSide)) {
    const rec = capturedState(env).captured[weaponId];
    if (isVehicleDef(defOf(env, w)) && rec?.temporaryCrew === 'hs') return 4;
    return 2;
  }

  const d = defOf(env, w);
  if (isGunDef(d) && holder && mmc(env, holder)?.kind !== 'crew') return 2;

  return 0;
}

/**
 * Whether `vehicleId` suffers the Red MP penalty as a captured AFV (ASLRB A21.22, D2.51).
 */
export function capturedAfvRedMp(env: QueryEnv, vehicleId: PieceId): boolean {
  const v = env.state.pieces[vehicleId];
  if (!v || !vehicle(env, v)) return false;
  return isCapturedEquipment(env, vehicleId);
}

/**
 * Why `unitId` of `side` may not capture `targetId` now, or null if legal (ASLRB A21.1, A21.2).
 *
 * Covers claiming an unpossessed enemy SW/Gun (in RPh or MPh per A21.1 / A4.44) or an uncontested
 * Abandoned enemy AFV (in CCPh per A21.2) in the same Location.
 */
export function captureEquipmentIllegal(
  env: QueryEnv,
  unitId: PieceId,
  targetId: PieceId,
  side: SideId,
): string | null {
  const u = env.state.pieces[unitId];
  if (!u) return 'No such unit';
  if (u.side !== side) return 'Not your unit';
  if (!mmc(env, u) && !smc(env, u)) return 'Only Infantry may capture equipment (ASLRB A21.1)';
  if (u.loc.kind !== 'hex') return 'Unit is not on the map';
  if (isBroken(u)) return 'A broken unit cannot capture equipment (ASLRB A21.1)';
  if (isPinned(u)) return 'A pinned unit cannot capture equipment (ASLRB A21.1)';
  if (!isGoodOrder(env, u)) return 'Only a Good Order unit may capture equipment (ASLRB A21.1)';

  const t = env.state.pieces[targetId];
  if (!t || (isHidden(t) && t.side !== side) || t.tags['dcSet'] === true || t.tags['dcSetHidden'] === true) return 'No such target equipment';
  const td = defOf(env, t);
  if (!isWeaponDef(td) && !isVehicleDef(td)) {
    return 'Target is not capturable equipment (ASLRB A21.1–A21.2)';
  }
  if (isFixedWeapon(env, t)) {
    return 'A fixed vehicular weapon cannot be captured separately (ASLRB A21.1)';
  }
  if (t.loc.kind !== 'hex') {
    return 'Target equipment is already possessed or not on the map (ASLRB A21.1)';
  }

  const uLoc = locOf(env.state, u);
  const tLoc = locOf(env.state, t);
  if (!uLoc || !tLoc || uLoc !== tLoc || hexOf(env.state, u) !== hexOf(env.state, t)) {
    return 'Unit must be in the same Location as the equipment to capture it (ASLRB A21.1)';
  }

  // Must be enemy equipment (not already same-nationality friendly equipment).
  if (t.side === side && sideNationalities(env, side).includes(td.nationality)) {
    return 'Equipment already belongs to your nationality (use Recovery or Re-crewing)';
  }

  // Cannot automatically capture in a Location containing enemy Personnel (A21.1 / A4.44 / A21.2).
  if (personnelAt(env, uLoc, otherSide(env.state, side)).length > 0) {
    return 'Cannot capture equipment while enemy Personnel occupy the same Location (ASLRB A21.1–A21.2)';
  }

  if (isVehicleDef(td)) {
    if (env.state.phase !== 'CCPh') {
      return 'An Abandoned enemy vehicle can only be captured during the CCPh (ASLRB A21.2)';
    }
    if (isWreck(t)) return 'A wreck cannot be captured (ASLRB A21.2)';
    if (!isAbandoned(t)) return 'An AFV can only be captured if Abandoned (ASLRB A21.2)';
  } else {
    if (env.state.phase !== 'RPh' && env.state.phase !== 'MPh') {
      return 'Unpossessed enemy SW/Guns can only be captured during the RPh or MPh (ASLRB A21.1, A4.44)';
    }
    if (isGunDef(td) && !mmc(env, u) && !env.query('gun.smcMans', { gun: t.id, unit: u.id }, false)) {
      return 'Only a MMC may capture a Gun (ASLRB A21.13)';
    }
  }

  return null;
}

export const aslCapturedEquipmentModule: RuleModule = {
  id: 'asl.capturedEquipment',
  ref: 'ASLRB A21.1–A21.2',
  summary: 'Full ASL Captured Equipment: captured SW/Gun/AFV detection, B# & TH DRM penalties, Red MP, and equipment capture.',
  requires: ['common.pieces', 'sk1.status', 'sk2.ordnance', 'sk3.vehicleFire', 'asl.crewSurvival'],
  install(r) {
    r.event<EquipmentCapturedEvent>({
      type: 'asl.equipment.captured',
      apply(d, payload) {
        const piece = d.pieces[payload.target];
        if (piece) piece.side = payload.side;
        const cur = (d.ext[CAPTURED_EXT] as CapturedEquipmentState | undefined) ?? { captured: {} };
        const prev = cur.captured[payload.target];
        d.ext[CAPTURED_EXT] = {
          captured: {
            ...cur.captured,
            [payload.target]: {
              target: payload.target,
              originalNationality: payload.originalNationality,
              capturedBy: payload.side,
              capturedByUnit: payload.unit,
              ...(prev?.temporaryCrew ? { temporaryCrew: prev.temporaryCrew } : {}),
            },
          },
        };
      },
    });

    r.event<{ target: PieceId; temporaryCrew: 'crew' | 'hs' | 'smc' | 'driver' }>({
      type: 'asl.capturedEquipment.temporaryCrew',
      apply(d, payload) {
        const cur = (d.ext[CAPTURED_EXT] as CapturedEquipmentState | undefined) ?? { captured: {} };
        const existing = cur.captured[payload.target];
        if (!existing) return;
        d.ext[CAPTURED_EXT] = {
          captured: {
            ...cur.captured,
            [payload.target]: { ...existing, temporaryCrew: payload.temporaryCrew },
          },
        };
      },
    });

    // Replace SK1's captured breakdown penalty with Full ASL A21.11–A21.12 breakdown penalty so there is
    // no double-penalizing and allied cross-nationality use is handled consistently.
    r.suppress<'sw.breakdown'>({
      id: 'asl.capturedEquipment.breakdown.replaces-sk1',
      query: 'sw.breakdown',
      target: 'sk1.sw.breakdown.captured',
      ref: 'ASLRB A21.11',
      when: ({ sw: id, user }, env) => {
        const p = env.state.pieces[id];
        if (!p) return false;
        const side = user ? env.state.pieces[user]?.side ?? p.side : p.side;
        return isCapturedEquipment(env, id, side);
      },
    });

    r.contribute({
      id: 'asl.capturedEquipment.breakdown',
      query: 'sw.breakdown',
      ref: 'ASLRB A21.11–A21.12',
      label: ({ sw: id, user }, env) => {
        const p = env.state.pieces[id];
        const side = user ? env.state.pieces[user]?.side ?? p?.side ?? '' : p?.side ?? '';
        const pen = capturedBreakdownPenalty(env, id, side);
        return pen >= 2 ? `-${pen} captured equipment (ASLRB A21.11)` : `-${pen} allied cross-nationality (ASLRB A21.11)`;
      },
      when: ({ sw: id, user }, env) => {
        const p = env.state.pieces[id];
        if (!p) return false;
        const side = user ? env.state.pieces[user]?.side ?? p.side : p.side;
        // Non-qualified friendly Gun breakdown is already applied by sk2.sw.breakdown.nonQualified (-2).
        return isCapturedEquipment(env, id, side) || isAlliedCrossNationality(env, id, side);
      },
      apply: (v, { sw: id, user }, env) => {
        if (v === null) return v;
        const p = pieceOf(env, id);
        const side = user ? env.state.pieces[user]?.side ?? p.side : p.side;
        return v - capturedBreakdownPenalty(env, id, side);
      },
    });

    // Replace SK2's captured TH DRM with Full ASL A21.12 / A21.22 Case H TH DRM.
    r.suppress<'ordnance.thDrm'>({
      id: 'asl.capturedEquipment.thDrm.replaces-sk2',
      query: 'ordnance.thDrm',
      target: 'sk2.th.captured',
      ref: 'ASLRB A21.12',
      when: (sc, env) => isCapturedEquipment(env, sc.weapon, sc.side),
    });

    r.contribute({
      id: 'asl.capturedEquipment.thDrm',
      query: 'ordnance.thDrm',
      ref: 'ASLRB A21.12',
      label: (sc, env) => {
        const drm = capturedOrdnanceThDrm(env, sc.weapon, sc.side);
        return drm === 2 ? '+2 captured use' : `+${drm} captured ordnance (ASLRB A21.22)`;
      },
      when: (sc, env) => isCapturedEquipment(env, sc.weapon, sc.side) && capturedOrdnanceThDrm(env, sc.weapon, sc.side) > 0,
      apply: (v, sc, env) => v + capturedOrdnanceThDrm(env, sc.weapon, sc.side),
    });

    // Captured ordnance always uses Red To Hit numbers (ASLRB A21.12).
    r.contribute({
      id: 'asl.capturedEquipment.redTh',
      query: 'ordnance.redTh',
      ref: 'ASLRB A21.12',
      when: (sc, env) => isCapturedEquipment(env, sc.weapon, sc.side),
      apply: () => true,
    });

    // Captured AFV manned by an Infantry HS halves its MP allotment (ASLRB A21.22).
    r.contribute({
      id: 'asl.capturedEquipment.afvTempCrewMp',
      query: 'unit.mf',
      ref: 'ASLRB A21.22',
      label: 'half MP (captured AFV temporary HS crew, ASLRB A21.22)',
      layer: 150,
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        if (!p || !vehicle(env, p)) return false;
        return capturedAfvRedMp(env, unit) && capturedState(env).captured[unit]?.temporaryCrew === 'hs';
      },
      apply: (v) => Math.floor(v / 2),
    });

    r.action<CaptureEquipmentAction>({
      type: 'equipment.capture',
      decisionKinds: [PHASE_DECISION, CC_HEX],
      legal(env, d) {
        const side = d.owner;
        const out: { type: 'equipment.capture'; unit: PieceId; target: PieceId }[] = [];
        const units = Object.values(env.state.pieces)
          .filter((p) => p.side === side && p.loc.kind === 'hex' && (!!mmc(env, p) || !!smc(env, p)))
          .sort(byId);
        for (const u of units) {
          const loc = locOf(env.state, u);
          if (!loc) continue;
          const candidates = [
            ...unpossessedWeaponsAt(env, loc),
            ...vehiclesAt(env, loc, undefined, true),
          ].sort(byId);
          for (const t of candidates) {
            if (!captureEquipmentIllegal(env, u.id, t.id, side)) {
              out.push({ type: 'equipment.capture', unit: u.id, target: t.id });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        return captureEquipmentIllegal(env, a.unit, a.target, a.side);
      },
      resolve(ctx: Ctx, a) {
        const u = pieceOf(ctx, a.unit);
        const t = pieceOf(ctx, a.target);
        const td = defOf(ctx, t);
        const originalNationality = td.nationality;

        if (isVehicleDef(td)) {
          const ud = mmc(ctx, u);
          const tempCrew: 'crew' | 'hs' | 'smc' = ud?.kind === 'crew' ? 'crew' : ud ? 'hs' : 'smc';

          // Per A21.22: remove capturing crew/HS/SMC; if a squad, remove it (or split if HS def exists).
          ctx.emit('piece.eliminated', {
            id: a.unit,
            reason: `crewed captured ${a.target} (ASLRB A21.22)`,
          });
          setTags(ctx, a.target, {
            [ABANDONED_TAG]: null,
            [CAPTURED_TAG]: true,
          });
          ctx.emit('asl.equipment.captured', {
            unit: a.unit,
            target: a.target,
            side: a.side,
            originalNationality,
          });
          ctx.emit('asl.capturedEquipment.temporaryCrew', {
            target: a.target,
            temporaryCrew: tempCrew,
          });
        } else {
          ctx.emit('piece.moved', { id: a.target, loc: { kind: 'held', by: a.unit } });
          if (t.side !== a.side) {
            ctx.emit('sk1.sw.owner', { id: a.target, side: a.side });
          }
          const isCapturedNow = !sideNationalities(ctx, a.side).includes(originalNationality);
          setTags(ctx, a.target, {
            [T.recoveredPhase]: true,
            ...(isCapturedNow ? { [CAPTURED_TAG]: true } : { [CAPTURED_TAG]: null }),
          });
          ctx.emit('asl.equipment.captured', {
            unit: a.unit,
            target: a.target,
            side: a.side,
            originalNationality,
          });
        }

        const owner = ctx.state.decisions[ctx.state.decisions.length - 1]?.owner ?? ctx.state.attacker;
        ctx.popDecision();
        askPhaseOwner(ctx, owner);
      },
    });
  },
};
