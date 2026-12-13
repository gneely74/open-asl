import { Layer, type Piece, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { byId, defOf, isGunDef, isPersonnelDef, isVehicleDef, otherSide, statics } from '../common/pieces';
import type { CounterDef, VehicleDef } from '../common/statics';
import { casualties } from '../sk1/scenario';
import { T, isBroken, isCaptured, sideNationalities } from '../sk1/status';
import { T3, isRecalled, isWreck } from '../sk3/status';
import { isAbandoned } from './crewSurvival';
import { WAS_DEF, guardOf, isPrisoner } from './prisoners';

/**
 * Full ASL Victory Conditions & Full CVP/EVP Accounting (ASLRB A26.21–A26.3):
 *
 * - A26.211 (Infantry & PRC): Squad = 2 VP, Half-Squad = 1 VP, Crew = 2 VP, Leader = 1 + |negative leadership DRM|
 *   (0 or positive leadership DRM = 1 VP; wounded leader still worth full printed VP). Inherent Crew = 2 VP (A26.213).
 *   Heroes are worth 0 CVP (1 VP only for Seaborne Evacuation exit VP per G14.42).
 * - A26.212 (Vehicles & Equipment): Non-vehicular Gun (even dismantled) = 2 VP. Vehicle = 1 VP base +
 *   1 VP per multiple of 5 AF (FRU; 0 AF on an AFV = 1 VP) based on single strongest AF + 1 VP if MA is not
 *   malfunctioned/disabled + 2 VP for inherent crew if present (not unarmored and not abandoned).
 *   If `VehicleDef.cvp > 0` is explicitly printed, that printed VP is used.
 * - A26.221–A26.222 (CVP & Capture): Eliminated enemy units/equipment grant normal CVP; captured personnel
 *   (prisoners under guard) and captured vehicles/Guns count double their normal CVP (A26.222). If a captured
 *   unit/equipment is later eliminated, it reverts to normal elimination CVP.
 * - A26.23 / A26.3 (Exit VP): Unbroken friendly personnel, non-Recalled friendly vehicles (+ inherent crew),
 *   and Guns exited offboard score their current VP value; exited prisoners / captured equipment score double.
 */

export const VICTORY_ACCOUNTING_EXT = 'asl.victoryAccounting';

/** Inherent crew VP value per ASLRB A26.211 / A26.213. */
const INHERENT_CREW_VP = 2;

export interface CvpBreakdown {
  side: SideId;
  /** CVP from eliminated personnel (squads, HS, crews, leaders) and squad Casualty Reductions (A26.221). */
  eliminatedPersonnel: number;
  /** CVP from prisoners of `side` held under enemy guard, doubled per A26.222. */
  prisoners: number;
  /** CVP from destroyed/wrecked vehicles of `side` (omitting inherent crew if abandoned) (A26.212, A26.221). */
  vehicles: number;
  /** CVP from eliminated non-vehicular Guns of `side` (2 VP each per A26.212, A26.221). */
  guns: number;
  /** CVP from captured enemy-held vehicles and Guns of `side`, doubled per A26.222. */
  capturedEquipment: number;
  /** Total CVP lost by `side`. */
  total: number;
}

export interface EvpBreakdown {
  side: SideId;
  /** Exit VP from unbroken friendly personnel (A26.23). */
  personnel: number;
  /** Exit VP from non-Recalled friendly vehicles including inherent crew when present (A26.23, A26.212). */
  vehicles: number;
  /** Exit VP from exited friendly non-vehicular Guns (A26.23, A26.212). */
  guns: number;
  /** Exit VP from exited prisoners and captured equipment, doubled per A26.23 / A26.222. */
  prisoners: number;
  /** Total EVP scored by `side`. */
  total: number;
}

export interface VictoryLedgerSide {
  side: SideId;
  /** Full CVP breakdown lost by this side. */
  cvpLost: CvpBreakdown;
  /** Total CVP inflicted by this side on opposing side(s). */
  cvpInflicted: number;
  /** Full EVP breakdown scored by this side. */
  evpScored: EvpBreakdown;
}

export interface VictoryLedger {
  sides: Record<SideId, VictoryLedgerSide>;
}

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Full ASL Casualty VP breakdown lost by `side` (ASLRB A26.22). */
    'victory.cvpLost': { ctx: { side: SideId }; value: CvpBreakdown };
    /** Full ASL Exit VP breakdown scored by `side` (ASLRB A26.23 / A26.3). */
    'victory.evpScored': { ctx: { side: SideId }; value: EvpBreakdown };
    /** Full per-side CVP and EVP victory ledger (ASLRB A26.22–A26.3). */
    'victory.ledger': { ctx: Record<string, never>; value: VictoryLedger };
  }
}

/** Resolves the effective counter definition for `p`, honoring `WAS_DEF` for Unarmed/prisoner counters (A20.5). */
function effectiveDef(env: QueryEnv, p: Piece): CounterDef | undefined {
  const was = p.tags[WAS_DEF];
  if (typeof was === 'string') {
    const orig = statics(env).counters[was];
    if (orig) return orig;
  }
  return defOf(env, p);
}

/** Strongest printed Armor Factor across all hull and turret facings of an AFV (ASLRB A26.212). */
function strongestAf(d: VehicleDef): number {
  return Math.max(
    d.af.hull.front,
    d.af.hull.side,
    d.af.hull.rear,
    d.af.turret.front,
    d.af.turret.side,
    d.af.turret.rear,
  );
}

/** Whether a vehicle currently has a functioning Main Armament (not malfunctioned or permanently disabled). */
function hasFunctioningMa(d: VehicleDef, p: Piece): boolean {
  if (!d.ma && !d.maMg) return false;
  return p.tags[T.malf] !== true && p.tags[T3.maDisabled] !== true;
}

/** Whether a vehicle currently has an inherent crew aboard (not unarmored, not abandoned, and crew did not survive separately). */
function hasInherentCrew(d: VehicleDef, p: Piece): boolean {
  if (d.unarmored) return false;
  if (isAbandoned(p)) return false;
  if (p.tags['crewSurvived'] === true) return false;
  return true;
}

/**
 * Normal VP / CVP value of a single piece per ASLRB A26.211–A26.213:
 * - Squad = 2, Half-Squad = 1, Crew = 2
 * - Leader (SMC) = 1 + |negative leadership DRM| (0 or positive DRM = 1; wounded keeps full printed VP; Hero = 0)
 * - Non-vehicular Gun = 2
 * - Vehicle = printed `cvp` if > 0; otherwise 1 base + AF VP (ceil(strongestAF / 5), min 1 if armored) +
 *   1 for functioning MA + 2 for inherent crew (if present / not abandoned / not unarmored)
 */
export function unitCvpValue(env: QueryEnv, p: Piece): number {
  const d = effectiveDef(env, p);
  if (!d) return 0;

  switch (d.kind) {
    case 'squad':
      return 2;
    case 'hs':
      return 1;
    case 'crew':
      return 2;
    case 'leader':
      if (d.hero) return 0;
      return 1 + Math.max(0, -d.leadership);
    case 'gun':
      return 2;
    case 'vehicle': {
      if (d.cvp > 0) return d.cvp;
      let vp = 1;
      if (!d.unarmored) {
        const af = strongestAf(d);
        vp += af <= 0 ? 1 : Math.ceil(af / 5);
      }
      if (hasFunctioningMa(d, p)) vp += 1;
      if (hasInherentCrew(d, p)) vp += INHERENT_CREW_VP;
      return vp;
    }
    default:
      return 0;
  }
}

/**
 * Prisoner / captured unit CVP value per ASLRB A26.222: double the unit's normal CVP value.
 */
export function prisonerCvpValue(env: QueryEnv, p: Piece): number {
  return 2 * unitCvpValue(env, p);
}

/** Whether a Gun or vehicle piece is currently captured by the opponent. */
function isEquipmentCaptured(env: QueryEnv, p: Piece): boolean {
  return p.tags['captured'] === true || isCaptured(env, p);
}

/** Original owning side of a piece (resolving nationality when a Gun/vehicle changed sides upon capture). */
function originalSideOf(env: QueryEnv, p: Piece): SideId {
  const tagged = p.tags['originalSide'];
  if (typeof tagged === 'string') return tagged;
  if (isCaptured(env, p)) {
    const nat = defOf(env, p).nationality;
    const match = env.state.sides.find((s) => sideNationalities(env, s).includes(nat));
    if (match) return match;
    return otherSide(env.state, p.side);
  }
  return p.side;
}

/** Whether a piece has exited the mapboard. */
function isExited(p: Piece): boolean {
  return p.loc.kind === 'offboard' && p.loc.edge === 'exited';
}

/**
 * Computes the full Casualty VP breakdown lost by `side` per ASLRB A26.22–A26.222:
 * - Eliminated personnel (plus squad Casualty Reductions recorded in the casualty ledger)
 * - Prisoners held under enemy guard (doubled per A26.222)
 * - Destroyed/wrecked vehicles (excluding inherent crew if abandoned prior to destruction)
 * - Eliminated non-vehicular Guns (2 VP each)
 * - Captured vehicles and Guns held by the enemy (doubled per A26.222)
 */
export function sideCvpLost(env: QueryEnv, side: SideId): CvpBreakdown {
  let eliminatedPersonnel = 0;
  let prisoners = 0;
  let vehicles = 0;
  let guns = 0;
  let capturedEquipment = 0;

  // Include squad Casualty Reductions (1 CVP per reduction) for squads reduced to HS on the map.
  for (const row of casualties(env, side)) {
    if (row.kind === 'reduced') {
      eliminatedPersonnel += row.vp;
    }
  }

  const pieces = Object.values(env.state.pieces).sort(byId);
  for (const p of pieces) {
    const d = effectiveDef(env, p);
    if (!d) continue;

    if (isPersonnelDef(d)) {
      if (p.side !== side) continue;
      if (p.loc.kind === 'eliminated') {
        eliminatedPersonnel += unitCvpValue(env, p);
      } else if (isPrisoner(p)) {
        const g = guardOf(env, p);
        if (!g || g.side !== p.side) {
          prisoners += prisonerCvpValue(env, p);
        }
      }
      continue;
    }

    if (isVehicleDef(d)) {
      if (originalSideOf(env, p) !== side) continue;
      if (isWreck(p) || p.loc.kind === 'eliminated') {
        vehicles += unitCvpValue(env, p);
      } else if (isEquipmentCaptured(env, p)) {
        capturedEquipment += 2 * unitCvpValue(env, p);
      }
      continue;
    }

    if (isGunDef(d)) {
      if (originalSideOf(env, p) !== side) continue;
      if (p.loc.kind === 'eliminated') {
        guns += unitCvpValue(env, p);
      } else if (isEquipmentCaptured(env, p)) {
        capturedEquipment += 2 * unitCvpValue(env, p);
      }
    }
  }

  const total = eliminatedPersonnel + prisoners + vehicles + guns + capturedEquipment;
  return { side, eliminatedPersonnel, prisoners, vehicles, guns, capturedEquipment, total };
}

/**
 * Computes the full Exit VP breakdown scored by `side` per ASLRB A26.23 / A26.3:
 * - Unbroken friendly personnel exited offboard
 * - Non-Recalled friendly vehicles exited offboard (including inherent crew if present)
 * - Friendly Guns exited offboard
 * - Exited prisoners (escorted by an exited Guard of `side`, or enemy prisoners exited offboard) and
 *   exited captured equipment, worth double normal VP per A26.23 / A26.222
 */
export function sideEvpScored(env: QueryEnv, side: SideId): EvpBreakdown {
  let personnel = 0;
  let vehicles = 0;
  let guns = 0;
  let prisoners = 0;

  const pieces = Object.values(env.state.pieces).sort(byId);
  for (const p of pieces) {
    const d = effectiveDef(env, p);
    if (!d) continue;

    // Prisoners escorted offboard by an exited Guard of `side`, or enemy prisoners directly exited.
    if (isPersonnelDef(d) && p.side !== side && isPrisoner(p)) {
      const g = guardOf(env, p);
      const exitedWithGuard = !!g && g.side === side && isExited(g);
      const exitedDirectly = !g && isExited(p);
      if (exitedWithGuard || exitedDirectly) {
        prisoners += prisonerCvpValue(env, p);
      }
      continue;
    }

    if (p.side !== side || !isExited(p)) continue;

    if (isPersonnelDef(d)) {
      if (isPrisoner(p) || isBroken(p)) continue;
      personnel += unitCvpValue(env, p);
      continue;
    }

    if (isVehicleDef(d)) {
      if (isRecalled(p) || isWreck(p)) continue;
      if (isEquipmentCaptured(env, p)) {
        prisoners += 2 * unitCvpValue(env, p);
      } else {
        vehicles += unitCvpValue(env, p);
      }
      continue;
    }

    if (isGunDef(d)) {
      if (isEquipmentCaptured(env, p)) {
        prisoners += 2 * unitCvpValue(env, p);
      } else {
        guns += unitCvpValue(env, p);
      }
    }
  }

  const total = personnel + vehicles + guns + prisoners;
  return { side, personnel, vehicles, guns, prisoners, total };
}

/**
 * Computes the complete per-side CVP & EVP summary for the game (ASLRB A26.22–A26.3).
 */
export function victoryLedger(env: QueryEnv): VictoryLedger {
  const cvpBySide: Record<SideId, CvpBreakdown> = {};
  const evpBySide: Record<SideId, EvpBreakdown> = {};

  for (const side of env.state.sides) {
    cvpBySide[side] = sideCvpLost(env, side);
    evpBySide[side] = sideEvpScored(env, side);
  }

  const sides: Record<SideId, VictoryLedgerSide> = {};
  for (const side of env.state.sides) {
    let cvpInflicted = 0;
    for (const other of env.state.sides) {
      if (other !== side) cvpInflicted += cvpBySide[other]!.total;
    }
    sides[side] = {
      side,
      cvpLost: cvpBySide[side]!,
      cvpInflicted,
      evpScored: evpBySide[side]!,
    };
  }

  return { sides };
}

export const aslVictoryAccountingModule: RuleModule = {
  id: VICTORY_ACCOUNTING_EXT,
  ref: 'ASLRB A26.22–A26.3',
  summary: 'Full ASL Victory Conditions and CVP/EVP accounting (unit values, prisoners, vehicles, Guns, exit VP, and victory ledger).',
  requires: ['common.pieces', 'sk1.scenario', 'sk3.vehicles', 'asl.prisoners', 'asl.crewSurvival'],
  install(r) {
    r.contribute({
      id: 'asl.victoryAccounting.cvpLost',
      query: 'victory.cvpLost',
      ref: 'ASLRB A26.22',
      layer: Layer.Base,
      apply: (_v, { side }, env) => sideCvpLost(env, side),
    });

    r.contribute({
      id: 'asl.victoryAccounting.evpScored',
      query: 'victory.evpScored',
      ref: 'ASLRB A26.23, A26.3',
      layer: Layer.Base,
      apply: (_v, { side }, env) => sideEvpScored(env, side),
    });

    r.contribute({
      id: 'asl.victoryAccounting.ledger',
      query: 'victory.ledger',
      ref: 'ASLRB A26.22–A26.3',
      layer: Layer.Base,
      apply: (_v, _ctx, env) => victoryLedger(env),
    });
  },
};
