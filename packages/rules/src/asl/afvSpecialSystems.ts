import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOf, isVehicleDef, defOf, swHeldBy } from '../common/pieces';
import { PHASE_DECISION } from '../common/turn';
import { CC_HEX } from '../sk1/closeCombat';
import { fireMarker, pieceOf, setTags } from '../sk1/status';
import { smoke58Counters, smoke58Markers } from '../sk1/terrain';
import type { ShotCtx } from '../sk2/ordnance';
import { radiolessOf } from '../sk3/radioless';
import {
  T3,
  crewCanAct,
  hasSTUN,
  hasStunPlus1,
  inMotion,
  isCe,
  isMobile,
  isRecalled,
  isShocked,
  isStunned,
  isWreck,
  smokeDispenser,
  vehicle,
  vehicleOfPart,
} from '../sk3/status';
import { inPlatoon } from './platoonMove';

/*
 * Full ASL AFV Special Systems (ASLRB D1.322 / D1.5, D3.4, D9.5, D11.1–D11.2, D13.34 / D13.5 & A11.622, D14.23):
 *
 * - **D1.322 / D1.5 One-Man Turret (1MT):** +1 To Hit DRM when Buttoned Up or firing MA + MG; 1MT AFVs
 *   cannot fire MA/CMG while CE and are automatically Recalled if Stunned.
 * - **D3.4 Armor Leaders:** -1 / -2 / -3 leadership modifier (or +1 for D3.45 Inexperienced Crews) aboard
 *   an AFV, applied to MA TH/IFT, OVR, CC, HD Maneuver, and Bog Removal; lost if stunned/shocked/recalled
 *   or if the crew abandons the vehicle.
 * - **D9.5 Armored Cupola:** Immobile ground-mounted turret with 360° TCA, always BU (no CE/CS#), no
 *   leadership/SMC, always Small Target Size (+1), Hit Location NA (turret-only / no hull hit), no wreck,
 *   never concealed, and +2 TEM vs Indirect Fire.
 * - **D11.1 Gyrostabilizers (G):** Per eASLRB v3.15 D11.11 & C5.3/C5.35, a stopped Stabilized Gun using
 *   Bounding (First) Fire uses Case B + 1 (+3 instead of +4, reducing Case C/C1/C2 by 1); while Non-Stopped
 *   or in Motion (Case C4) it adds +1 to its stabilized Case C/C1/C2 DRM and does NOT double the lower TH dr.
 *   BU/CE does not disable the gyrostabilizer (Case I BU +1 applies separately).
 * - **D11.2 Schürzen (Sz):** Side armor skirts on eligible German AFVs (hull sides + turret sides/rear on
 *   turreted AFVs; hull & superstructure sides only on non-turreted AFVs). Provides +2 AF bonus vs HEAT/SCW/ATR/PIAT
 *   on protected facings (and per verbatim D11.23 doubles the lower dr of HEAT/SCW To Kill DR).
 * - **D13.34 / D13.5 & A11.622 Nahverteidigungswaffe (sN):** German AFV close-defense mortar/dispenser.
 *   Requires BU crew; fires either dispersed white smoke in own hex (D13.34, +1 BU usage DRM) or HE
 *   close-defense attack against unarmored units in own hex (A11.622, 16 FP IFT, no usage DRM, no TEM/SMOKE).
 * - **D14.23 Radioless Solo-Movement TC:** A mobile onboard radioless AFV moving alone (outside Platoon
 *   Movement, and not Recalled per D14.22) must pass a Normal Task Check (NTC) at the start of its MPh to move.
 */

export const AFV_SPECIAL_EXT = 'asl.afvSpecialSystems';

/** Tag keys read on vehicle pieces for AFV Special Systems configuration. */
export const AFV_SPECIAL_TAG = {
  armorLeader: 'armorLeader',
  armorLeaderMorale: 'armorLeaderMorale',
  gyro: 'gyro',
  schuerzen: 'schuerzen',
  schuerzenLost: 'schuerzenLost',
  armoredCupola: 'armoredCupola',
  oneManTurret: 'oneManTurret',
  firingMaAndMg: 'firingMaAndMg',
  sN: 'sN',
  radioless: 'radioless',
  abandoned: 'abandoned',
} as const;

export type SchuerzenAspect =
  | 'front'
  | 'side'
  | 'rear'
  | 'hull-front'
  | 'hull-side'
  | 'hull-rear'
  | 'turret-front'
  | 'turret-side'
  | 'turret-rear';

export interface ArmoredCupolaRules {
  immobile: true;
  turret360: true;
  turretOnly: true;
  hitLocationNa: true;
  targetSizeDrm: 1;
  alwaysBu: true;
  noLeadership: true;
  noWreck: true;
  noConcealment: true;
  indirectTem: 2;
}

export type VehicleSnMode = 'he' | 'smoke';

export type VehicleSnAction = Action & {
  type: 'vehicle.sN';
  vehicle: PieceId;
  mode: VehicleSnMode;
};

export interface VehicleSnEvent {
  vehicle: PieceId;
  side: SideId;
  hex: HexId;
  mode: VehicleSnMode;
  dr: [number, number];
  drm: number;
  usageNumber: number;
  fired: boolean;
  fp: number;
  targets: PieceId[];
}

export interface AfvSpecialSystemsState {
  sNUsed: Record<PieceId, boolean>;
  sNShots: VehicleSnEvent[];
}

const EMPTY_STATE: AfvSpecialSystemsState = { sNUsed: {}, sNShots: [] };

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Armor Leader leadership DRM aboard `vehicle` (ASLRB D3.4). */
    'afv.armorLeader': { ctx: { vehicle: PieceId }; value: number };
    /** Whether `vehicle` has an active Gyrostabilizer (ASLRB D11.1). */
    'afv.hasGyro': { ctx: { vehicle: PieceId }; value: boolean };
    /** Schürzen AF bonus for `vehicle` on `aspect` vs `ammoKind` (ASLRB D11.2). */
    'afv.schuerzenAfBonus': { ctx: { vehicle: PieceId; aspect: SchuerzenAspect; ammoKind: string }; value: number };
    /** Armored Cupola rules for `vehicle`, or null if not an Armored Cupola (ASLRB D9.5). */
    'afv.armoredCupola': { ctx: { vehicle: PieceId }; value: ArmoredCupolaRules | null };
    /** One-Man Turret To Hit DRM for `vehicle` (ASLRB D1.322 / D1.5). */
    'afv.oneManTurretThDrm': { ctx: { vehicle: PieceId }; value: number };
    /** Why `vehicle` may not fire its Nahverteidigungswaffe, or null if legal (ASLRB D13.34 / D13.5, A11.622). */
    'afv.sNIllegal': { ctx: { vehicle: PieceId; side: SideId; mode?: VehicleSnMode }; value: string | null };
    /** Whether radioless `vehicle` requires a solo-movement NTC (ASLRB D14.23). */
    'afv.radiolessSoloTcRequired': { ctx: { vehicle: PieceId }; value: boolean };
    /** Target number needed for a radioless solo-movement NTC, or null if not required (ASLRB D14.23). */
    'afv.radiolessSoloTcNeeded': { ctx: { vehicle: PieceId }; value: number | null };
  }
}

/** Read the AFV Special Systems extension state. */
export const afvSpecialState = (env: QueryEnv): AfvSpecialSystemsState =>
  (env.state.ext[AFV_SPECIAL_EXT] as AfvSpecialSystemsState | undefined) ?? EMPTY_STATE;

function firerVehicleOf(sc: ShotCtx, env: QueryEnv): Piece | null {
  const byWeapon = env.state.pieces[sc.shot.weapon];
  return byWeapon ? vehicleOfPart(env, byWeapon) : null;
}

// ---------------------------------------------------------------- D9.5 Armored Cupola

const ARMORED_CUPOLA_RULES: ArmoredCupolaRules = {
  immobile: true,
  turret360: true,
  turretOnly: true,
  hitLocationNa: true,
  targetSizeDrm: 1,
  alwaysBu: true,
  noLeadership: true,
  noWreck: true,
  noConcealment: true,
  indirectTem: 2,
};

/** True if `vehicleId` is an Armored Cupola (ASLRB D9.5). */
export function isArmoredCupola(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return false;
  return p.tags[AFV_SPECIAL_TAG.armoredCupola] === true;
}

/**
 * Returns the Armored Cupola rule profile for `vehicleId` (ASLRB D9.5–D9.53), or `null` if it is
 * not an Armored Cupola: immobile, 360° turret, turret-only / no hull hit, always Small (+1),
 * always BU, no leadership, no wreck, no concealment, and +2 TEM vs Indirect Fire.
 */
export function armoredCupolaRules(env: QueryEnv, vehicleId: PieceId): ArmoredCupolaRules | null {
  return isArmoredCupola(env, vehicleId) ? { ...ARMORED_CUPOLA_RULES } : null;
}

// ---------------------------------------------------------------- D3.4 Armor Leaders

/**
 * Leadership modifier (-1, -2, -3; or +1 for D3.45 Inexperienced Crew) of an Armor Leader aboard
 * `vehicleId` (ASLRB D3.4). Applies to MA TH/IFT, OVR, CC, HD Maneuver, and Bog Removal.
 *
 * Returns `0` if the piece is not a live AFV, is an Armored Cupola (D9.51), is Abandoned (D3.43),
 * or is Shocked, Stunned/STUN, or Recalled. Being BU does not void an Armor Leader's modifier (D3.44).
 */
export function armorLeaderModifier(env: QueryEnv, vehicleId: PieceId): number {
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return 0;
  if (isWreck(p) || p.tags[AFV_SPECIAL_TAG.abandoned] === true) return 0;
  if (isArmoredCupola(env, vehicleId)) return 0;
  if (isShocked(p) || isStunned(p) || hasStunPlus1(p) || hasSTUN(p) || isRecalled(p)) return 0;

  const raw = p.tags[AFV_SPECIAL_TAG.armorLeader];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  if (raw < -3) return -3;
  if (raw > 1) return 1;
  return Math.trunc(raw);
}

// ---------------------------------------------------------------- D11.1 Gyrostabilizers

/** True if `vehicleId` is a live AFV equipped with a Gyrostabilizer (ASLRB D11.1). */
export function hasGyrostabilizer(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p) || isWreck(p)) return false;
  return p.tags[AFV_SPECIAL_TAG.gyro] === true;
}

/**
 * Bounding (First) Fire / Motion Fire To Hit DRM for a Stabilized Gun (ASLRB D11.11, C5.3, C5.35).
 *
 * Per eASLRB v3.15 D11.11 & C5.3:
 * - A **stopped** Stabilized Gun uses "Case B + 1" (+3 instead of +4 for T/ST), reducing the
 *   unstabilized Case C/C1/C2 DRM by 1 (`Math.max(0, baseCaseCDrm - 1)`).
 * - A **non-stopped / Motion** Stabilized Gun (Case C4, C5.35) adds +1 to its stabilized Case C/C1/C2
 *   DRM (so `Math.max(0, baseCaseCDrm - 1) + 1`, equal to `baseCaseCDrm` for `baseCaseCDrm >= 1`) and
 *   avoids doubling the lower TH dr.
 * - BU/CE (`isCe`) does not disable the gyrostabilizer per D11.11 (Case I BU +1 applies separately).
 */
export function gyroBoundingFireDrm(baseCaseCDrm: number, isStopped: boolean, _isCe = true): number {
  const stabilized = Math.max(0, baseCaseCDrm - 1);
  return isStopped ? stabilized : stabilized + 1;
}

// ---------------------------------------------------------------- D11.2 Schürzen

const SCHUERZEN_AMMO = new Set(['HEAT', 'SCW', 'BAZ', 'PSK', 'PF', 'PIAT', 'ATR']);
const SCHUERZEN_HEAT_ONLY = new Set(['HEAT', 'SCW', 'BAZ', 'PSK', 'PF', 'PIAT']);

/** True if `vehicleId` currently has intact Schürzen armor skirts (ASLRB D11.2–D11.22). */
export function hasSchuerzen(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return false;
  if (p.tags[AFV_SPECIAL_TAG.schuerzenLost] === true) return false;
  return p.tags[AFV_SPECIAL_TAG.schuerzen] === true;
}

/**
 * Whether `vehicleId`'s Schürzen protect the given hit `aspect` (ASLRB D11.2):
 * - Turreted AFV: hull sides, turret sides, and turret rear.
 * - Non-turreted AFV (`NT`): hull sides and superstructure sides only (not rear).
 */
export function schuerzenProtects(env: QueryEnv, vehicleId: PieceId, aspect: SchuerzenAspect): boolean {
  if (!hasSchuerzen(env, vehicleId)) return false;
  const p = env.state.pieces[vehicleId]!;
  const d = vehicle(env, p)!;
  const isTurreted = d.turret !== 'NT';

  switch (aspect) {
    case 'side':
    case 'hull-side':
    case 'turret-side':
      return true;
    case 'rear':
    case 'turret-rear':
      return isTurreted;
    case 'front':
    case 'hull-front':
    case 'turret-front':
    case 'hull-rear':
      return false;
  }
}

/**
 * Schürzen effective Armor Factor bonus (+2) against HEAT/SCW/ATR/PIAT hits on protected side
 * hull/turret (and turret rear for turreted AFVs) facings (ASLRB D11.2).
 */
export function schuerzenAfBonus(
  env: QueryEnv,
  vehicleId: PieceId,
  aspect: SchuerzenAspect,
  ammoKind: string,
): number {
  if (!schuerzenProtects(env, vehicleId, aspect)) return 0;
  return SCHUERZEN_AMMO.has(ammoKind.toUpperCase()) ? 2 : 0;
}

/**
 * Verbatim ASLRB D11.23 effect: whether a HEAT/SCW hit on a Schürzen-protected Target Facing
 * doubles the lower dr of the resulting To Kill DR.
 */
export function schuerzenDoublesLowerTkDr(
  env: QueryEnv,
  vehicleId: PieceId,
  aspect: SchuerzenAspect,
  ammoKind: string,
): boolean {
  if (!schuerzenProtects(env, vehicleId, aspect)) return false;
  return SCHUERZEN_HEAT_ONLY.has(ammoKind.toUpperCase());
}

// ---------------------------------------------------------------- D1.322 / D1.5 One-Man Turret

/** True if `vehicleId` has a One-Man Turret (ASLRB D1.322 / D1.5). */
export function isOneManTurret(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p) return false;
  const d = vehicle(env, p);
  if (!d) return false;
  return d.turret === '1MT' || p.tags[AFV_SPECIAL_TAG.oneManTurret] === true;
}

/**
 * One-Man Turret To Hit DRM (+1) when Buttoned Up or firing MA + MG in the same phase
 * (ASLRB D1.322 / D1.5).
 */
export function oneManTurretThDrm(env: QueryEnv, vehicleId: PieceId): number {
  const p = env.state.pieces[vehicleId];
  if (!p || isWreck(p) || !isOneManTurret(env, vehicleId)) return 0;
  const bu = !isCe(p);
  const mgFired =
    p.tags[AFV_SPECIAL_TAG.firingMaAndMg] === true ||
    swHeldBy(env.state, vehicleId).some((w) => fireMarker(w) !== undefined);
  return bu || mgFired ? 1 : 0;
}

// ---------------------------------------------------------------- D13.34 / D13.5 & A11.622 Nahverteidigungswaffe (sN)

/** Usage Number for `vehicleId`'s Nahverteidigungswaffe (sN), or null if not equipped. */
export function sNUsageNumber(env: QueryEnv, vehicleId: PieceId): number | null {
  const p = env.state.pieces[vehicleId];
  if (!p) return null;
  const d = vehicle(env, p);
  if (!d) return null;
  const tagNum = p.tags[AFV_SPECIAL_TAG.sN];
  if (typeof tagNum === 'number' && Number.isFinite(tagNum) && tagNum > 0) return tagNum;
  const disp = smokeDispenser(env, d);
  return disp?.kind === 'sN' ? disp.n : null;
}

/**
 * Why `side` may not fire `vehicleId`'s Nahverteidigungswaffe (sN), or null if legal
 * (ASLRB D13.34 / D13.5, A11.622).
 */
export function nahverteidigungswaffeIllegal(
  env: QueryEnv,
  vehicleId: PieceId,
  side: SideId,
  mode?: VehicleSnMode,
): string | null {
  const p = env.state.pieces[vehicleId];
  const d = p && vehicle(env, p);
  if (!p || !d) return `${vehicleId} is not a vehicle (ASLRB D13.34)`;
  if (p.side !== side) return `${vehicleId} is not a friendly vehicle (ASLRB D13.34)`;
  if (isWreck(p) || !crewCanAct(p)) return `${vehicleId} crew cannot operate the sN now (ASLRB D13.34)`;
  if (sNUsageNumber(env, vehicleId) === null) return `${vehicleId} is not equipped with a Nahverteidigungswaffe (ASLRB D13.34)`;
  if (isCe(p)) return 'An AFV must be Buttoned Up to fire its Nahverteidigungswaffe (ASLRB D13.34, A11.622)';
  if (p.tags[T3.smokeUsed] === true || afvSpecialState(env).sNUsed[vehicleId]) {
    return `${vehicleId} has already used its smoke dispenser / sN this Player Turn (ASLRB D13.3)`;
  }
  const at = hexOf(env.state, p);
  if (!at) return `${vehicleId} is not on the map (ASLRB D13.34)`;

  if (mode === 'he') {
    const enemyInHex = Object.values(env.state.pieces).some(
      (other) => other.id !== vehicleId && other.side !== side && hexOf(env.state, other) === at && !isVehicleDef(defOf(env, other)),
    );
    if (!enemyInHex) {
      return 'Nahverteidigungswaffe HE requires enemy unarmored units in the AFV’s own hex (ASLRB A11.622)';
    }
  }
  return null;
}

// ---------------------------------------------------------------- D14.23 Radioless Solo-Movement TC

/** True if `vehicleId` is a radioless AFV (ASLRB D14.1). */
export function isRadiolessAfv(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return false;
  return p.tags[AFV_SPECIAL_TAG.radioless] === true || radiolessOf(env, p.defId) !== null;
}

/**
 * True if `vehicleId` is an onboard mobile radioless AFV that must pass a solo-movement Normal Task
 * Check (NTC) to move without Platoon Movement (ASLRB D14.23).
 *
 * Returns `false` if the vehicle is not radioless, is immobile/wreck/off-map, is Recalled (treated
 * as radio-equipped per D14.22), or is currently participating in Platoon Movement (D14.2).
 */
export function radiolessSoloTcRequired(env: QueryEnv, vehicleId: PieceId): boolean {
  const p = env.state.pieces[vehicleId];
  if (!p || !vehicle(env, p)) return false;
  if (p.loc.kind !== 'hex') return false;
  if (!isMobile(p)) return false;
  if (isRecalled(p)) return false;
  if (!isRadiolessAfv(env, vehicleId)) return false;
  if (inPlatoon(env, vehicleId)) return false;
  return true;
}

/**
 * Target number (inherent crew morale, or Armor Leader morale per D3.42) needed for `vehicleId` to
 * pass its radioless solo-movement NTC (ASLRB D14.23), or `null` if no solo TC is required.
 */
export function radiolessSoloTcNeeded(env: QueryEnv, vehicleId: PieceId): number | null {
  if (!radiolessSoloTcRequired(env, vehicleId)) return null;
  const p = env.state.pieces[vehicleId]!;
  const d = vehicle(env, p)!;
  const alMorale = p.tags[AFV_SPECIAL_TAG.armorLeaderMorale];
  if (typeof alMorale === 'number' && Number.isFinite(alMorale) && armorLeaderModifier(env, vehicleId) !== 0) {
    return Math.trunc(alMorale);
  }
  return d.crewMorale;
}

// ---------------------------------------------------------------- RuleModule

export const aslAfvSpecialSystemsModule: RuleModule = {
  id: 'asl.afvSpecialSystems',
  ref: 'ASLRB D1.5, D3.4, D9.5, D11.1–D11.2, D13.5, D14.23',
  install(r) {
    // ---------------------------------------------------------------- Events
    r.event<VehicleSnEvent>({
      type: 'asl.vehicle.sN',
      apply(state, payload) {
        const cur = (state.ext[AFV_SPECIAL_EXT] as AfvSpecialSystemsState | undefined) ?? EMPTY_STATE;
        state.ext[AFV_SPECIAL_EXT] = {
          sNUsed: { ...cur.sNUsed, [payload.vehicle]: true },
          sNShots: [...cur.sNShots, payload],
        } satisfies AfvSpecialSystemsState;
      },
    });

    r.event<{ state: AfvSpecialSystemsState }>({
      type: 'asl.afvSpecialSystems.reset',
      apply(state, { state: next }) {
        state.ext[AFV_SPECIAL_EXT] = next;
      },
    });

    // Reset per-player-turn sN usage tracking at the end of CCPh / start of RPh.
    r.on<{ phase: string }>({
      id: 'asl.afvSpecialSystems.turn-reset',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'RPh') return;
        const cur = afvSpecialState(ctx);
        if (Object.keys(cur.sNUsed).length > 0) {
          ctx.emit('asl.afvSpecialSystems.reset', { state: { sNUsed: {}, sNShots: cur.sNShots } });
        }
      },
    });

    // ---------------------------------------------------------------- Queries
    r.contribute({
      id: 'asl.afv.armorLeader',
      query: 'afv.armorLeader',
      ref: 'ASLRB D3.4',
      apply: (_v, { vehicle: id }, env) => armorLeaderModifier(env, id),
    });

    r.contribute({
      id: 'asl.afv.hasGyro',
      query: 'afv.hasGyro',
      ref: 'ASLRB D11.1',
      apply: (_v, { vehicle: id }, env) => hasGyrostabilizer(env, id),
    });

    r.contribute({
      id: 'asl.afv.schuerzenAfBonus',
      query: 'afv.schuerzenAfBonus',
      ref: 'ASLRB D11.2',
      apply: (_v, { vehicle: id, aspect, ammoKind }, env) => schuerzenAfBonus(env, id, aspect, ammoKind),
    });

    r.contribute({
      id: 'asl.afv.armoredCupola',
      query: 'afv.armoredCupola',
      ref: 'ASLRB D9.5',
      apply: (_v, { vehicle: id }, env) => armoredCupolaRules(env, id),
    });

    r.contribute({
      id: 'asl.afv.oneManTurretThDrm',
      query: 'afv.oneManTurretThDrm',
      ref: 'ASLRB D1.5',
      apply: (_v, { vehicle: id }, env) => oneManTurretThDrm(env, id),
    });

    r.contribute({
      id: 'asl.afv.sNIllegal',
      query: 'afv.sNIllegal',
      ref: 'ASLRB D13.5',
      apply: (_v, { vehicle: id, side, mode }, env) => nahverteidigungswaffeIllegal(env, id, side, mode),
    });

    r.contribute({
      id: 'asl.afv.radiolessSoloTcRequired',
      query: 'afv.radiolessSoloTcRequired',
      ref: 'ASLRB D14.23',
      apply: (_v, { vehicle: id }, env) => radiolessSoloTcRequired(env, id),
    });

    r.contribute({
      id: 'asl.afv.radiolessSoloTcNeeded',
      query: 'afv.radiolessSoloTcNeeded',
      ref: 'ASLRB D14.23',
      apply: (_v, { vehicle: id }, env) => radiolessSoloTcNeeded(env, id),
    });

    // ---------------------------------------------------------------- Ordnance To Hit DRM contributions
    r.contribute({
      id: 'asl.afv.th.armorLeader',
      query: 'ordnance.thDrm',
      ref: 'ASLRB D3.4',
      label: (sc, env) => {
        const v = firerVehicleOf(sc, env)!;
        const mod = armorLeaderModifier(env, v.id);
        return `${mod > 0 ? '+' : ''}${mod} Armor Leader`;
      },
      when: (sc, env) => {
        const v = firerVehicleOf(sc, env);
        return !!v && armorLeaderModifier(env, v.id) !== 0;
      },
      apply: (val, sc, env) => val + armorLeaderModifier(env, firerVehicleOf(sc, env)!.id),
    });

    r.contribute({
      id: 'asl.afv.th.oneManTurret',
      query: 'ordnance.thDrm',
      ref: 'ASLRB D1.5',
      label: '+1 One-Man Turret',
      when: (sc, env) => {
        const v = firerVehicleOf(sc, env);
        return !!v && oneManTurretThDrm(env, v.id) > 0;
      },
      apply: (val, sc, env) => val + oneManTurretThDrm(env, firerVehicleOf(sc, env)!.id),
    });

    // D11.11 / C5.3: Stopped Stabilized Gun reduces Bounding (First) Fire Case C DRM by 1 (Case B + 1 instead of Case B + 2).
    r.contribute({
      id: 'asl.afv.th.gyroStopped',
      query: 'ordnance.thDrm',
      ref: 'ASLRB D11.11',
      label: '-1 Gyrostabilizer (stopped Bounding Fire)',
      when: (sc, env) => {
        const v = firerVehicleOf(sc, env);
        return !!v && hasGyrostabilizer(env, v.id) && (sc.mode === 'bounding' || sc.mode === 'advancing') && !inMotion(v);
      },
      apply: (val) => val - 1,
    });

    // D11.11 / C5.35: A Stabilized Gun firing while Non-Stopped/Motion does NOT double the lower TH dr.
    r.suppress<'ordnance.thExtra'>({
      id: 'asl.afv.th.gyroNoDoubleLowDie',
      query: 'ordnance.thExtra',
      target: 'sk3.th.extra.lower-die',
      ref: 'ASLRB D11.11, C5.35',
      when: ({ sc }, env) => {
        const v = firerVehicleOf(sc, env);
        return !!v && hasGyrostabilizer(env, v.id);
      },
    });

    // ---------------------------------------------------------------- Action: vehicle.sN
    r.action<VehicleSnAction>({
      type: 'vehicle.sN',
      decisionKinds: [PHASE_DECISION, 'firstFire', CC_HEX],
      legal: () => [],
      validate: (env, a) => nahverteidigungswaffeIllegal(env, a.vehicle, a.side, a.mode),
      resolve(ctx: Ctx, a) {
        const p = pieceOf(ctx, a.vehicle);
        const at = hexOf(ctx.state, p)!;
        const usageNumber = sNUsageNumber(ctx, a.vehicle)!;
        // D13.3: +1 BU DRM for smoke mode; A11.622 / D13.3 EXC: no usage DRM for HE in CC.
        const drm = a.mode === 'smoke' ? 1 : 0;
        const roll = ctx.roll(`sN (${a.mode.toUpperCase()}) by ${a.vehicle}`);
        const fired = roll.total + drm <= usageNumber;

        setTags(ctx, a.vehicle, { [T3.smokeUsed]: true });

        const targets: PieceId[] =
          a.mode === 'he'
            ? Object.values(ctx.state.pieces)
                .filter((other) => other.id !== a.vehicle && hexOf(ctx.state, other) === at && !isVehicleDef(defOf(ctx, other)))
                .map((other) => other.id)
                .sort()
            : [];

        if (a.mode === 'smoke' && fired) {
          const m = ctx.state.hexMarkers[at];
          for (const e of smoke58Markers(at, m, [...smoke58Counters(m), { kind: 'smoke', dispersed: true, side: p.side }])) {
            ctx.emit('hex.marker', e);
          }
          ctx.emit('sk2.smoke.placed', { hex: at, kind: 'smoke', dispersed: true, side: p.side });
        }

        ctx.emit('asl.vehicle.sN', {
          vehicle: a.vehicle,
          side: a.side,
          hex: at,
          mode: a.mode,
          dr: roll.dice as [number, number],
          drm,
          usageNumber,
          fired,
          fp: a.mode === 'he' ? 16 : 0,
          targets,
        } satisfies VehicleSnEvent);
      },
    });
  },
};
