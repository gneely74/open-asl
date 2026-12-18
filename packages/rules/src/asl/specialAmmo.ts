import type { Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOfLoc, locOf } from '../common/location';
import type { AmmoKind } from '../common/statics';
import { setTags } from '../sk1/status';
import { ammoOut } from '../sk2/ammo';
import { OP, type ResolveHitFn } from '../sk2/ordnance';
import type { TkWeaponAmmo } from '../sk3/toKill';
import { blazeAt, placeBlaze, type FireSource } from './fire';
import { WRECK_BURNING_EVENT, WRECK_BURNING_TAG } from './mgVehicles';
import { placeWp, type WpMarker } from './wp';

/*
 * Full ASL Special Ammunition & Full To-Kill rules (ASLRB C7.6, C8, D5.6).
 *
 * - **C8.1–C8.3, C8.9 Special Ammunition Depletion:** Per-weapon depletion tracking in
 *   `state.ext[SPECIAL_AMMO_EXT]` (`Record<PieceId, SpecialAmmoType[]>`). On an Original To Hit DR:
 *   - `< Depletion#`: shot fires with that Special Ammunition and retains it.
 *   - `=== Depletion#`: shot fires with that Special Ammunition, then marks it depleted.
 *   - `> Depletion#`: weapon had no such ammunition (does not fire) and marks it depleted.
 * - **C8.4 Canister:** Direct IFT attack within range 1–2 hexes in the Gun's Covered Arc (no To Hit
 *   DR required; ignores concealment/hindrances for normal LOS; ineffective vs armored targets).
 *   Canister FP IFT Equivalency Table (C8.4): ≤ 45mm (37mm) = 12 FP, 46–75mm (75mm) = 20 FP,
 *   ≥ 76mm (105mm) = 24 FP; halved as Area Fire in the adjacent hex along LOS (quartered if along a
 *   hexside, C8.41). Cannot rubble a building, set a Fire, or clear Wire (C8.42).
 * - **C8.6 WP Ordnance:** On a WP ordnance hit, places WP Smoke via `asl/wp.ts` (`placeWp`),
 *   fresh `+2` in the PFPh or Dispersed `+1` in other phases, triggering WP NMC (A24.31) and WP
 *   Flame check (A24.32).
 * - **C7.6 Burning Wrecks & D5.6 Crew Survival:** When an AFV is destroyed with Final TK DR ≤ half
 *   of Final TK# (with optional D5.7 Brew Up `-1` DRM for red CS#), or by FT/MOL with DR < Final
 *   TK#, marks the wreck as Burning (`burning: true`) and places a Blaze counter in its hex via
 *   `asl/fire.ts` (B25.14; +3 Smoke Hindrance per B25.2). On a non-Burning Wreck kill (not in CC),
 *   `crewSurvivalDr` checks Final DR ≤ CS# (+1 DRM if Shocked/Stunned/broken; D5.6).
 */

export const SPECIAL_AMMO_EXT = 'asl.specialAmmo';

export type SpecialAmmoType = 'APCR' | 'APDS' | 'HEAT' | 'WP' | 'SMOKE' | 'CANISTER';

export type SpecialAmmoRecord = Record<PieceId, SpecialAmmoType[]>;

const SPECIAL_AMMO_SET = new Set<string>(['APCR', 'APDS', 'HEAT', 'WP', 'SMOKE', 'CANISTER']);

export interface AmmoDepletionResult {
  weapon: PieceId;
  ammo: SpecialAmmoType;
  originalDr: number;
  depletionNumber: number;
  /** Whether the weapon actually fires this shot (false when DR > Depletion# or already depleted). */
  fired: boolean;
  /** Whether this ammo type is now depleted for the remainder of the scenario. */
  depleted: boolean;
  outcome: 'kept' | 'last' | 'never';
}

export interface CanisterEligibleOpts {
  /** Whether the target hex lies within the Gun's Covered Arc (default true). */
  inCa?: boolean;
  /** Whether the target is an armored target (C8.4: Canister is ineffective vs armored targets). */
  armoredTarget?: boolean;
  /** Whether Canister is already depleted for this weapon. */
  depleted?: boolean;
}

export interface CanisterFpOpts {
  /** C8.41: units in the adjacent hex along the LOS take Area Fire (halved, no PBF doubling). */
  adjacentAlongLos?: boolean;
  /** C8.41: LOS in the adjacent hex traced exactly along a hexside affects both adjacent hexes at quartered FP. */
  alongHexside?: boolean;
  /** C8.4: units in the other two Locations out of LOS solely due to SMOKE/LV Hindrances or NVR take halved FP. */
  outOfLosBySmokeOrNvr?: boolean;
  /** C8.4: units that are out of LOS by SMOKE/NVR AND concealed/HIP are halved again. */
  concealed?: boolean;
}

export interface WpOrdnanceHitOpts {
  level?: number;
  /** Override dispersal; by default fresh (`+2`) in PFPh and Dispersed (`+1`) in other phases (C8.6). */
  dispersed?: boolean;
  side?: SideId;
  noNmc?: boolean;
  noFlame?: boolean;
}

export interface BurningWreckOpts {
  /** Ammunition or weapon type causing the kill (FT/MOL burn automatically on DR < Final TK#; C7.6). */
  ammo?: TkWeaponAmmo | SpecialAmmoType;
  /** Burning Wreck DRM (e.g. `-1` for red CS# Brew Up per ASLRB D5.7). */
  burningWreckDrm?: number;
  /** Weapon that caused the kill (for event logging). */
  weapon?: PieceId;
  /** Skip placing a Blaze counter in the vehicle's hex. */
  noBlaze?: boolean;
}

export interface BurningWreckResult {
  vehicle: PieceId;
  burning: boolean;
  effectiveDr: number;
  threshold: number;
  blazePlaced: boolean;
}

export interface CrewSurvivalOpts {
  /** Burning Wreck: Crew Survival is NA (ASLRB C7.6, D5.6). */
  burningWreck?: boolean;
  /** Eliminated in Close Combat: Crew Survival is NA (ASLRB D5.6). */
  eliminatedInCc?: boolean;
  /** Crew was broken, Shocked, or Stunned at elimination: +1 DRM to CS DR (ASLRB D5.6). */
  shockedOrStunned?: boolean;
  /** Any additional DRM to the CS DR. */
  drm?: number;
}

export interface CrewSurvivalResult {
  eligible: boolean;
  survived: boolean;
  originalDr: number;
  drm: number;
  finalDr: number;
  csNumber: number;
  reason?: string;
}

// ---------------------------------------------------------------- C8.1–C8.3, C8.9 Special Ammo Depletion

/** All Special Ammunition types currently depleted for `weapon`. */
export function depletedAmmoOf(env: QueryEnv, weapon: PieceId): SpecialAmmoType[] {
  const rec = env.state.ext[SPECIAL_AMMO_EXT] as SpecialAmmoRecord | undefined;
  return rec?.[weapon] ?? [];
}

/** Whether `ammo` is depleted for `weapon` (checks both `state.ext[SPECIAL_AMMO_EXT]` and SK2 `ammoOut`). */
export function ammoDepleted(env: QueryEnv, weapon: PieceId, ammo: SpecialAmmoType): boolean {
  if (depletedAmmoOf(env, weapon).includes(ammo)) return true;
  if (ammo !== 'CANISTER') {
    const piece = env.state.pieces[weapon];
    if (piece && ammoOut(piece).includes(ammo)) return true;
  }
  return false;
}

/**
 * Evaluate Special Ammunition Depletion for a To Hit Original DR (ASLRB C8.1, C8.9):
 * - `originalDr < depletionNumber`: fires and retains ammo (`outcome: 'kept'`).
 * - `originalDr === depletionNumber`: fires and marks ammo depleted (`outcome: 'last'`).
 * - `originalDr > depletionNumber`: no ammo — does not fire and marks ammo depleted (`outcome: 'never'`).
 */
export function checkAmmoDepletion(
  ctx: Ctx,
  weapon: PieceId,
  ammo: SpecialAmmoType,
  originalDr: number,
  depletionNumber: number,
): AmmoDepletionResult {
  if (ammoDepleted(ctx, weapon, ammo)) {
    const res: AmmoDepletionResult = {
      weapon,
      ammo,
      originalDr,
      depletionNumber,
      fired: false,
      depleted: true,
      outcome: 'never',
    };
    ctx.emit('asl.specialAmmo.depletion', res);
    return res;
  }

  let fired: boolean;
  let depleted: boolean;
  let outcome: 'kept' | 'last' | 'never';

  if (originalDr < depletionNumber) {
    fired = true;
    depleted = false;
    outcome = 'kept';
  } else if (originalDr === depletionNumber) {
    fired = true;
    depleted = true;
    outcome = 'last';
  } else {
    fired = false;
    depleted = true;
    outcome = 'never';
  }

  if (depleted) {
    ctx.emit('asl.specialAmmo.depleted', { weapon, ammo });
  }
  const res: AmmoDepletionResult = { weapon, ammo, originalDr, depletionNumber, fired, depleted, outcome };
  ctx.emit('asl.specialAmmo.depletion', res);
  return res;
}

// ---------------------------------------------------------------- C8.4 Canister

/**
 * Whether a Canister shot is eligible at `range` (ASLRB C8.4, C8.41):
 * range 1–2 hexes (no effect in firer's own hex), within the Gun's CA, not depleted, and not vs an
 * armored target (vulnerable PRC may still be attacked).
 */
export function canisterEligible(range: number, opts: CanisterEligibleOpts = {}): boolean {
  if (range < 1 || range > 2) return false;
  if (opts.inCa === false) return false;
  if (opts.armoredTarget === true) return false;
  if (opts.depleted === true) return false;
  return true;
}

/**
 * Canister IFT Firepower by Gun caliber (ASLRB C8.4 Canister FP IFT Equivalency Table & C8.41):
 * - ≤ 45mm (37mm): 12 FP
 * - 46–75mm (75mm): 20 FP
 * - ≥ 76mm (105mm+): 24 FP
 * No To Hit DR is required and concealment/hindrances are ignored for normal LOS (C8.4).
 * Adjacent-hex LOS attacks are halved as Area Fire (quartered along a hexside, C8.41).
 */
export function canisterFp(caliber: number, opts: CanisterFpOpts = {}): number {
  if (caliber <= 0) return 0;
  let fp = caliber <= 45 ? 12 : caliber <= 75 ? 20 : 24;
  if (opts.alongHexside) {
    fp = fp / 4;
  } else if (opts.adjacentAlongLos) {
    fp = fp / 2;
  }
  if (opts.outOfLosBySmokeOrNvr) {
    fp = fp / 2;
    if (opts.concealed) fp = fp / 2;
  }
  return fp;
}

// ---------------------------------------------------------------- C8.6 WP Ordnance Hit

/**
 * Resolve a WP ordnance hit in `hex` (ASLRB C8.6, A24.31, A24.32):
 * places WP Smoke via `asl/wp.ts` (`placeWp`) — fresh `+2` in the PFPh or Dispersed `+1` in other
 * phases — triggering WP NMC on Infantry in the Location and WP Flame check in burnable terrain.
 */
export function resolveWpOrdnanceHit(ctx: Ctx, hex: HexId, opts: WpOrdnanceHitOpts = {}): WpMarker {
  const level = opts.level ?? 0;
  const dispersed = opts.dispersed ?? ctx.state.phase !== 'PFPh';
  const marker = placeWp(ctx, hex, {
    level,
    dispersed,
    side: opts.side ?? ctx.state.attacker,
    ...(opts.noNmc ? { noNmc: true } : {}),
    ...(opts.noFlame ? { noFlame: true } : {}),
  });
  ctx.emit('asl.specialAmmo.wpHit', { hex, level, dispersed });
  return marker;
}

// ---------------------------------------------------------------- C7.6 Burning Wrecks & D5.6 Crew Survival

/** Whether a vehicle piece is marked as a Burning Wreck (ASLRB C7.6, B25.14). */
export function isBurningWreck(env: QueryEnv, vehicleId: PieceId): boolean;
export function isBurningWreck(piece: Piece): boolean;
export function isBurningWreck(envOrPiece: QueryEnv | Piece, vehicleId?: PieceId): boolean {
  const p = vehicleId !== undefined ? (envOrPiece as QueryEnv).state.pieces[vehicleId] : (envOrPiece as Piece);
  return p?.tags[WRECK_BURNING_TAG] === true;
}

function fireSourceForAmmo(ammo?: TkWeaponAmmo | SpecialAmmoType): FireSource {
  if (ammo === 'FT') return 'ft';
  if (ammo === 'MOL') return 'mol';
  if (ammo === 'WP') return 'wp';
  if (ammo === 'DC') return 'dc';
  return 'he';
}

/**
 * Determine whether a destroyed AFV becomes a Burning Wreck (ASLRB C7.6, B25.14, D5.7):
 * - FT / MOL kills with `finalTkDr < finalTk` automatically become Burning Wrecks (C7.6).
 * - All other TK kills become Burning Wrecks when `(finalTkDr + burningWreckDrm) <= Math.floor(finalTk / 2)`
 *   (i.e. Final TK DR ≤ half of Final TK#, with optional `-1` D5.7 Brew Up DRM for red CS#).
 * When Burning, marks the wreck with `burning: true` and places a Blaze counter in its hex via
 * `asl/fire.ts` (`placeBlaze`), which also supplies the +3 Blaze Smoke LOS hindrance (B25.2).
 */
export function burningWreckRoll(
  ctx: Ctx,
  vehicleId: PieceId,
  finalTkDr: number,
  finalTk: number,
  opts: BurningWreckOpts = {},
): BurningWreckResult {
  const effectiveDr = finalTkDr + (opts.burningWreckDrm ?? 0);
  const autoFlame = opts.ammo === 'FT' || opts.ammo === 'MOL';
  const threshold = autoFlame ? finalTk - 1 : Math.floor(finalTk / 2);
  const burning = autoFlame ? finalTkDr < finalTk : effectiveDr * 2 <= finalTk;

  let blazePlaced = false;
  if (burning) {
    const p = ctx.state.pieces[vehicleId];
    if (p) {
      if (!isBurningWreck(p)) {
        setTags(ctx, vehicleId, { [WRECK_BURNING_TAG]: true });
        ctx.emit(WRECK_BURNING_EVENT, {
          vehicle: vehicleId,
          weapon: opts.weapon ?? vehicleId,
          dr: effectiveDr,
          finalTk,
        });
      }
      if (!opts.noBlaze) {
        const loc = locOf(ctx.state, p);
        if (loc && !blazeAt(ctx, loc)) {
          placeBlaze(ctx, loc, { kindledBy: null, source: fireSourceForAmmo(opts.ammo) });
          blazePlaced = true;
        }
      }
    }
  }

  return { vehicle: vehicleId, burning, effectiveDr, threshold, blazePlaced };
}

/**
 * Crew Survival check on a non-Burning Wreck vehicle elimination (ASLRB D5.6, C7.5):
 * - NA if the vehicle became a Burning Wreck or was eliminated in Close Combat.
 * - +1 DRM if the crew was broken, Shocked, or Stunned at elimination.
 * - Survives when `finalDr <= csNumber`.
 */
export function crewSurvivalDr(dr: number, csNumber: number, opts: CrewSurvivalOpts = {}): CrewSurvivalResult {
  if (opts.burningWreck) {
    return {
      eligible: false,
      survived: false,
      originalDr: dr,
      drm: 0,
      finalDr: dr,
      csNumber,
      reason: 'Burning Wreck: no Crew Survival (ASLRB C7.6, D5.6)',
    };
  }
  if (opts.eliminatedInCc) {
    return {
      eligible: false,
      survived: false,
      originalDr: dr,
      drm: 0,
      finalDr: dr,
      csNumber,
      reason: 'Eliminated in CC: no Crew Survival (ASLRB D5.6)',
    };
  }
  if (csNumber <= 0) {
    return {
      eligible: false,
      survived: false,
      originalDr: dr,
      drm: 0,
      finalDr: dr,
      csNumber,
      reason: 'No Crew Survival number (ASLRB D5.6)',
    };
  }
  const drm = (opts.shockedOrStunned ? 1 : 0) + (opts.drm ?? 0);
  const finalDr = dr + drm;
  return {
    eligible: true,
    survived: finalDr <= csNumber,
    originalDr: dr,
    drm,
    finalDr,
    csNumber,
  };
}

// ---------------------------------------------------------------- Rule Module

export const aslSpecialAmmoModule: RuleModule = {
  id: 'asl.specialAmmo',
  ref: 'ASLRB C7.6, C8',
  summary: 'Full ASL Special Ammunition (C8: APCR/APDS/HEAT/WP/SMOKE/Canister depletion, Canister FP, WP ordnance hits) and Burning Wrecks / Crew Survival (C7.6, D5.6).',
  requires: ['sk2.ordnance', 'sk3.toKill', 'asl.fire', 'asl.wp', 'asl.mgVehicles'],
  install(r) {
    r.event<{ weapon: PieceId; ammo: SpecialAmmoType }>({
      type: 'asl.specialAmmo.depleted',
      apply(d, p) {
        const cur = (d.ext[SPECIAL_AMMO_EXT] as SpecialAmmoRecord | undefined) ?? {};
        const list = cur[p.weapon] ?? [];
        if (list.includes(p.ammo)) return;
        d.ext[SPECIAL_AMMO_EXT] = { ...cur, [p.weapon]: [...list, p.ammo] };
      },
    });
    r.event<AmmoDepletionResult>({ type: 'asl.specialAmmo.depletion', apply() {} });
    r.event<{ hex: HexId; level: number; dispersed: boolean }>({ type: 'asl.specialAmmo.wpHit', apply() {} });

    // Respect per-weapon depletion recorded in `state.ext[SPECIAL_AMMO_EXT]` when querying `ammo.denied`.
    r.contribute({
      id: 'asl.specialAmmo.denied',
      query: 'ammo.denied',
      ref: 'ASLRB C8.9',
      apply(v, { gun, kind }, env) {
        if (v) return v;
        if (SPECIAL_AMMO_SET.has(kind) && depletedAmmoOf(env, gun).includes(kind as SpecialAmmoType)) {
          return `Out of ${kind} (ASLRB C8.9)`;
        }
        return v;
      },
    });

    // Mirror SK2 ordnance Special Ammo depletion events into `state.ext[SPECIAL_AMMO_EXT]`.
    r.on<{ weapon: PieceId; ammo: AmmoKind; depletion: number; dr: number; result: 'kept' | 'last' | 'never' | 'malf' }>({
      id: 'asl.specialAmmo.mirrorDepletion',
      event: 'sk2.ordnance.ammo',
      handler(ctx, ev) {
        const { weapon, ammo, result } = ev.payload;
        if ((result === 'last' || result === 'never') && SPECIAL_AMMO_SET.has(ammo)) {
          const sa = ammo as SpecialAmmoType;
          if (!depletedAmmoOf(ctx, weapon).includes(sa)) {
            ctx.emit('asl.specialAmmo.depleted', { weapon, ammo: sa });
          }
        }
      },
    });

    // C8.6: WP ordnance hit on ATT routes through `resolveWpOrdnanceHit` (`asl/wp.ts` `placeWp`).
    r.procedure<ResolveHitFn>(OP.resolveHit, (next) => (ctx, sc, hit, targets, results) => {
      if (sc.ammo === 'WP' && hit.hit && sc.shot.targetType === 'ATT') {
        const dispersed = ctx.query('ordnance.smokeDispersed', sc, sc.mode !== 'prep');
        resolveWpOrdnanceHit(ctx, hexOfLoc(sc.target), { dispersed, side: sc.side });
        return [];
      }
      return next!(ctx, sc, hit, targets, results);
    });

    // C7.6: Burning Wreck determination on any To Kill `kill` result.
    r.on<{
      weapon: PieceId;
      target: PieceId;
      ammo: TkWeaponAmmo;
      result: string;
      dr: [number, number] | null;
      finalTk: number | null;
      drm?: number;
    }>({
      id: 'asl.specialAmmo.burningWreck',
      event: 'sk3.toKill',
      handler(ctx, ev) {
        const { weapon, target, ammo, result, dr, finalTk, drm } = ev.payload;
        if (result !== 'kill' || !dr || finalTk === null) return;
        const finalTkDr = dr[0] + dr[1] + (drm ?? 0);
        burningWreckRoll(ctx, target, finalTkDr, finalTk, { ammo, weapon, noBlaze: ammo === 'MOL' });
      },
    });
  },
};
