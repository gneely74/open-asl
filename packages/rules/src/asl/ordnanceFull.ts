import type { Ctx, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { statics } from '../common/pieces';
import { hexOfLoc, locationsOf } from '../common/location';
import { hasLos, isKnownTo, knownEnemyAt } from '../sk1/known';
import { pieceOf, setTags } from '../sk1/status';
import { isSmokeAmmo } from '../sk2/ammo';
import { OP, shotContext, type OrdnanceShot, type ResolveHitFn, type ShotCtx } from '../sk2/ordnance';
import { ACQ_CLEAR, T2, acquisitionOf, isMgOrdnance, shotWeaponOf } from '../sk2/status';
import { hitLocation } from '../sk3/facing';
import { isImmobile, isWreck, vehicle } from '../sk3/status';
import type { TkAmmo } from '../sk3/toKill';
import { applyVehicleEffect } from '../sk3/vehicleStatus';
import { noteOriginalDr } from '../common/dice';
import { shotHullDown } from './hullDown';

/*
 * Full ASL Ordnance upgrades (ASLRB C3, C5.7, C6.5):
 * - C3.33 & C3.7: Area Target Type hits all in-LOS Locations/levels of the target hex at half FP (rounded down),
 *   with Critical Hit on Original TH DR 2 (doubling full HE FP without prior halving and reversing positive TEM).
 * - C5.7: Deliberate Immobilization (Case G, +5 TH DRM) on the Vehicle Target Type at range <= 6 hexes when the
 *   weapon's Basic TK# exceeds the target's lowest hull AF; Acquisition DRM does not apply (though Acquisition may
 *   still be gained); a hit is not resolved on a TK Table even on an Original 2, and a hull hit automatically
 *   immobilizes the AFV and triggers an Immobilization Crew TC (D5.5).
 * - C6.5: Full Acquisition rules — -1 / -2 progression, 5/8" Area Acquisition across all in-LOS Locations of a hex
 *   vs 1/2" Unit Acquisition on a single Location/moving unit, Bracketing transfers (C6.52, C6.57), and loss triggers.
 */

/** Extension key storing an active Deliberate Immobilization declaration for the next VTT shot (ASLRB C5.7). */
export const DELIB_IMMOB_EXT = 'asl.ordnance.delibImmob';

/** Maximum range in hexes for a Deliberate Immobilization attempt (ASLRB C5.71). */
export const DELIB_IMMOB_MAX_RANGE = 6;

/** Case G To Hit DRM for Deliberate Immobilization (ASLRB C5.7). */
export const DELIB_IMMOB_DRM = 5;

export interface DelibImmobState {
  weapon: PieceId;
  target?: PieceId;
}

/** Shot shape extended with an optional inline `delibImmob` declaration flag. */
export type FullOrdnanceShot = OrdnanceShot & { delibImmob?: boolean };

/** Whether a shot has declared Deliberate Immobilization (inline flag or `DELIB_IMMOB_EXT` state). */
export function isDelibImmobDeclared(env: QueryEnv, sc: ShotCtx): boolean {
  if ((sc.shot as FullOrdnanceShot).delibImmob === true) return true;
  const ext = env.state.ext[DELIB_IMMOB_EXT] as DelibImmobState | undefined;
  if (!ext || ext.weapon !== sc.weapon) return false;
  return ext.target === undefined || ext.target === sc.targetVehicle;
}

/**
 * Why a Deliberate Immobilization attempt is illegal for `sc`, or null if eligible (ASLRB C5.71):
 * - Vehicle Target Type only; no Indirect Fire (Mortar), MG, IFE, or Area Target Type.
 * - Ammunition must have a Basic TK# > the target AFV's lowest hull AF (no Smoke/WP).
 * - Range <= 6 hexes.
 * - Target AFV must not be a wreck, already immobilized/bogged, or Hull Down to the firer.
 */
export function delibImmobIllegal(env: QueryEnv, sc: ShotCtx): string | null {
  if (sc.shot.targetType !== 'VTT') return 'Deliberate Immobilization requires the Vehicle Target Type (ASLRB C5.71)';
  if (sc.def.type === 'MTR') return 'Indirect Fire (Mortar) cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (sc.def.type === 'MG' || isMgOrdnance(sc.def)) return 'A MG cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (isSmokeAmmo(sc.ammo)) return 'Smoke/WP cannot attempt Deliberate Immobilization (ASLRB C5.71)';
  if (sc.range > DELIB_IMMOB_MAX_RANGE) return `Deliberate Immobilization is limited to range <= ${DELIB_IMMOB_MAX_RANGE} hexes (ASLRB C5.71)`;
  const tvId = sc.targetVehicle;
  const tv = tvId ? env.state.pieces[tvId] : undefined;
  const vd = tv ? vehicle(env, tv) : null;
  if (!tv || !vd) return 'Deliberate Immobilization requires an enemy AFV target (ASLRB C5.71)';
  if (isWreck(tv)) return 'Cannot attempt Deliberate Immobilization against a wreck (ASLRB C5.71)';
  if (isImmobile(tv)) return 'Cannot attempt Deliberate Immobilization against an already immobilized vehicle (ASLRB C5.71)';
  if (shotHullDown(env, sc, tv.id)) return 'Cannot attempt Deliberate Immobilization against a Hull Down target (ASLRB C5.71)';
  const tk = statics(env).tables.toKill(sc.def, sc.ammo as TkAmmo, sc.range);
  const lowestHullAf = Math.min(vd.af.hull.front, vd.af.hull.side, vd.af.hull.rear);
  if (tk === null || tk <= lowestHullAf) {
    return `Deliberate Immobilization requires Basic TK# (${tk ?? 'none'}) > lowest hull AF (${lowestHullAf}) (ASLRB C5.71)`;
  }
  return null;
}

/** Whether `sc` is eligible for a Deliberate Immobilization attempt (ASLRB C5.71). */
export function isDeliberateImmobEligible(env: QueryEnv, sc: ShotCtx): boolean {
  return delibImmobIllegal(env, sc) === null;
}

/**
 * Case G To Hit DRM for Deliberate Immobilization (ASLRB C5.7): always +5 at all eligible ranges (<= 6 hexes).
 * (Point Blank Fire Case L is a separate TH DRM and does not reduce Case G.)
 */
export function delibImmobDrm(_range?: number): number {
  return DELIB_IMMOB_DRM;
}

/**
 * Effective IFT Firepower for an Area Target Type HE hit (ASLRB C3.33, C3.71, C3.53):
 * - Normal ATT hit: half FP, rounded down.
 * - Critical Hit (C3.71): full HE FP doubled, with no prior halving.
 * - `halvedTwice` (C3.53 marsh/fording): halved twice for a non-CH hit.
 */
export function areaTargetFp(fullFp: number, ch = false, halvedTwice = false): number {
  if (fullFp <= 0) return 0;
  if (ch) return fullFp * 2;
  const half = Math.floor(fullFp / 2);
  return halvedTwice ? Math.floor(half / 2) : half;
}

export interface AreaChInput {
  /** Original 2d6 To Hit DR. */
  originalDr: number;
  /** Net To Hit DRM applied to the shot. */
  drm: number;
  /** Modified To Hit Number for the shot. */
  modifiedTh: number;
  /** Target TEM (positive TEM reverses on CH per C3.71; negative TEM such as Air Burst stays negative). */
  tem?: number;
  /** Subsequent dr when required (lowest possible Final TH DR === modifiedTh, or Improbable Hit C3.6). */
  subsequentDr?: number;
  /** MG firing as ordnance has no CH (C3.7). */
  isMg?: boolean;
  /** Deliberate Immobilization has no CH (C5.72). */
  delibImmob?: boolean;
}

export interface AreaChResult {
  hit: boolean;
  ch: boolean;
  improbable: boolean;
  needsSubsequentDr: boolean;
  /** Effective TEM DRM on the IFT DR (positive TEM reversed to negative on CH per C3.71). */
  effectiveTemDrm: number;
}

/**
 * Evaluate an Area Target Type To Hit DR for Hit, Critical Hit (C3.7), Improbable Hit (C3.6),
 * and CH TEM reversal (C3.71).
 */
export function areaCriticalHit(input: AreaChInput): AreaChResult {
  const { originalDr, drm, modifiedTh, subsequentDr, isMg = false, delibImmob = false } = input;
  const tem = input.tem ?? 0;
  const finalDr = originalDr + drm;
  const lowestPossible = 2 + drm;
  const chAllowed = !isMg && !delibImmob;

  if (originalDr !== 2) {
    return {
      hit: finalDr <= modifiedTh,
      ch: false,
      improbable: false,
      needsSubsequentDr: false,
      effectiveTemDrm: tem,
    };
  }

  let hit: boolean;
  let ch: boolean;
  let improbable = false;
  let needsSubsequentDr = false;

  if (lowestPossible < modifiedTh) {
    // Original 2 hits with room to spare: automatic CH on ATT (C3.7).
    hit = true;
    ch = chAllowed;
  } else if (lowestPossible === modifiedTh) {
    // Only the lowest possible Final TH DR hits: CH requires subsequent dr === 1 (C3.7 EXC).
    hit = true;
    needsSubsequentDr = chAllowed && subsequentDr === undefined;
    ch = chAllowed && subsequentDr === 1;
  } else {
    // Lowest possible Final TH DR would miss: Improbable Hit (C3.6) — dr 1-3 hits, dr 1 is CH.
    improbable = true;
    needsSubsequentDr = subsequentDr === undefined;
    hit = subsequentDr !== undefined && subsequentDr >= 1 && subsequentDr <= 3;
    ch = chAllowed && subsequentDr === 1;
  }

  // C3.71: positive TEM reverses to negative on a CH; negative TEM (e.g. Air Burst -1) is not reversed.
  const effectiveTemDrm = ch && tem > 0 ? -tem : tem;
  return { hit, ch, improbable, needsSubsequentDr, effectiveTemDrm };
}

/** Acquisition counter type (C6.5): 1/2" Unit Acquisition vs 5/8" Area Acquisition. */
export type AcqKind = 'unit' | 'area';

/** Actions/events that may cause a Gun to lose Acquisition (ASLRB C6.5, C6.51, C6.56). */
export type AcqActionKind =
  | 'move'
  | 'changeCaNoFire'
  | 'fireOtherTarget'
  | 'fireSmoke'
  | 'fireIfe'
  | 'malfunction'
  | 'crewNotGoodOrder'
  | 'crewFiresInherentOrSw'
  | 'unlimberOrDismantle'
  | 'targetLeavesLos'
  | 'fireSameTarget'
  | 'changeCaToFireAcquired';

/**
 * Whether an action causes a Gun to lose its current Acquisition (ASLRB C6.5, C6.51, C6.55, C6.56).
 * - Moving loses Acquisition unless the vehicle has a Gyrostabilizer (C6.55).
 * - Changing CA without firing on the acquired target, firing at another target, firing Smoke/WP or IFE,
 *   malfunctioning, crew losing Good Order/possession, crew firing Inherent FP/SW, or (un)limbering/dismantling
 *   all lose Acquisition.
 * - For Unit (1/2") Acquisition, a target leaving LOS ends unit tracking (the counter stays in the last in-LOS
 *   Location per C6.51); for Area (5/8") Acquisition, the hex stays acquired.
 */
export function acqLostOnAction(
  action: AcqActionKind,
  opts: { kind?: AcqKind; gyrostabilizer?: boolean } = {},
): boolean {
  switch (action) {
    case 'move':
      return !opts.gyrostabilizer;
    case 'changeCaNoFire':
    case 'fireOtherTarget':
    case 'fireSmoke':
    case 'fireIfe':
    case 'malfunction':
    case 'crewNotGoodOrder':
    case 'crewFiresInherentOrSw':
    case 'unlimberOrDismantle':
      return true;
    case 'targetLeavesLos':
      return opts.kind !== 'area';
    case 'fireSameTarget':
    case 'changeCaToFireAcquired':
      return false;
  }
}

/**
 * Full ASL Acquisition To Hit DRM for `sc` (0, -1, or -2) per ASLRB C6.5, C6.51, C6.52, C6.521, C6.57, C5.71:
 * - Capped at -2.
 * - Cannot be used for Deliberate Immobilization attempts (C5.71).
 * - 5/8" Area Acquisition ('ATT') applies to all in-LOS Locations in the acquired hex (C6.521); it may transfer
 *   (Bracketing, C6.52) to ITT/VTT in the same hex EXCEPT by a Mortar or against a concealed target (C6.57).
 * - 1/2" Unit Acquisition ('ITT') applies only to the acquired Location (C6.51), or may transfer to ATT in the
 *   same hex (C6.52).
 */
export function fullAcqBonus(env: QueryEnv, sc: ShotCtx): number {
  if (isDelibImmobDeclared(env, sc)) return 0;
  const g = env.state.pieces[sc.weapon];
  if (!g) return 0;
  const acq = acquisitionOf(g);
  if (!acq) return 0;
  const level = Math.min(2, Math.max(0, acq.level));
  if (level === 0) return 0;

  const sameHex = hexOfLoc(acq.hex) === hexOfLoc(sc.target);
  if (!sameHex) return 0;

  if (acq.type === 'ATT') {
    if (sc.shot.targetType === 'ATT') return -level;
    // C6.52 EXC: a mortar cannot transfer Area Acquisition to another Target Type.
    if (sc.def.type === 'MTR') return 0;
    // C6.52 EXC / C6.57: Area Acquisition cannot be transferred to ITT/VTT vs a concealed target.
    if (sc.shot.targetType === 'VTT') {
      const tv = sc.targetVehicle ? env.state.pieces[sc.targetVehicle] : undefined;
      if (!tv || !isKnownTo(env, tv, sc.side)) return 0;
      return -level;
    }
    if (sc.shot.targetType === 'ITT') {
      if (knownEnemyAt(env, sc.target, sc.side).length === 0) return 0;
      return -level;
    }
    return 0;
  }

  // 1/2" Unit Acquisition ('ITT'): applies to the acquired Location, or transfers to ATT in the same hex (C6.52).
  if (sc.shot.targetType === 'ATT') return -level;
  return acq.hex === sc.target ? -level : 0;
}

export const aslOrdnanceFullModule: RuleModule = {
  id: 'asl.ordnanceFull',
  ref: 'ASLRB C3, C5.7, C6.5',
  summary: 'Full ASL ordnance upgrades: Area Target Type multi-location hits & CH (C3.33, C3.7), Deliberate Immobilization (C5.7), and Full Acquisition (C6.5).',
  requires: ['sk2.ordnance', 'sk3.toKill', 'asl.hullDown', 'asl.levels'],
  install(r) {
    r.event<{
      weapon: PieceId;
      target: PieceId;
      location: 'hull' | 'turret';
      immobilized: boolean;
      crewTc?: { dr: [number, number]; morale: number; passed: boolean };
    }>({ type: 'asl.ordnance.delibImmob', apply() {} });

    r.event<{ state: DelibImmobState | null }>({
      type: 'asl.ordnance.delibImmob.set',
      apply(s, e) {
        if (e.state) s.ext[DELIB_IMMOB_EXT] = e.state;
        else delete s.ext[DELIB_IMMOB_EXT];
      },
    });

    // C3.33: Area Target Type hits all in-LOS Locations/levels of the target hex.
    r.contribute({
      id: 'asl.ordnanceFull.areaLocations',
      query: 'fire.areaLocations',
      ref: 'ASLRB C3.33',
      apply(v, { target, from }, env) {
        const locs = locationsOf(env, hexOfLoc(target));
        if (locs.length < 2) return v;
        const out = [...v];
        for (const loc of locs) {
          if (!out.includes(loc) && hasLos(env, from, loc)) out.push(loc);
        }
        return out;
      },
    });

    // C5.71: Deliberate Immobilization legality.
    r.contribute({
      id: 'asl.ordnanceFull.delibImmob.illegal',
      query: 'ordnance.illegal',
      ref: 'ASLRB C5.71',
      apply(v, { shot, mode, side, moving }, env) {
        if (v) return v;
        const ext = env.state.ext[DELIB_IMMOB_EXT] as DelibImmobState | undefined;
        const declared = (shot as FullOrdnanceShot).delibImmob === true || (!!ext && ext.weapon === shot.weapon);
        if (!declared) return null;
        const g = env.state.pieces[shot.weapon];
        if (!g || !shotWeaponOf(env, g)) return null;
        const sc = shotContext(env, shot, mode, side, moving ? { moving } : {});
        return delibImmobIllegal(env, sc);
      },
    });

    // C5.7: Case G +5 TH DRM for Deliberate Immobilization.
    r.contribute({
      id: 'asl.th.delibImmob',
      query: 'ordnance.thDrm',
      ref: 'ASLRB C5.7',
      label: '+5 Deliberate Immobilization (Case G)',
      when: (sc, env) => isDelibImmobDeclared(env, sc),
      apply: (v, sc) => v + delibImmobDrm(sc.range),
    });

    // C6.5: Replace SK2's flat acquisition DRM with Full ASL acquisition DRM (handles Area multi-level, Bracketing,
    // C6.57 concealed restriction, and C5.71 Deliberate Immobilization exclusion).
    r.suppress<'ordnance.thDrm'>({
      id: 'asl.ordnanceFull.suppress.sk2Acq',
      query: 'ordnance.thDrm',
      target: 'sk2.th.acquired',
      ref: 'ASLRB C6.5',
    });
    r.contribute({
      id: 'asl.th.fullAcq',
      query: 'ordnance.thDrm',
      ref: 'ASLRB C6.5',
      label: (sc, env) => `${fullAcqBonus(env, sc)} Acquired Target (Case N)`,
      when: (sc, env) => fullAcqBonus(env, sc) < 0,
      apply: (v, sc, env) => v + fullAcqBonus(env, sc),
    });

    // C5.72: Deliberate Immobilization hit resolution (bypass TK Table; hull hit = automatic Immobilization + Crew TC).
    r.procedure<ResolveHitFn>(OP.resolveHit, (next) => (ctx: Ctx, sc, hit, targets, results) => {
      const declared = isDelibImmobDeclared(ctx, sc);
      const ext = ctx.state.ext[DELIB_IMMOB_EXT] as DelibImmobState | undefined;
      if (ext && ext.weapon === sc.weapon) {
        ctx.emit('asl.ordnance.delibImmob.set', { state: null });
      }
      if (!declared || sc.shot.targetType !== 'VTT') {
        return next!(ctx, sc, hit, targets, results);
      }
      if (!hit.hit || !sc.targetVehicle) return [];
      const target = sc.targetVehicle;
      const p = pieceOf(ctx, target);
      const vd = vehicle(ctx, p);
      if (!vd || isWreck(p)) return [];
      // C5.72: even an Original 2 (normally CH) uses normal hull/turret determination, not TK Table.
      const location = hitLocation(hit.dice[0], hit.dice[1]);
      if (location !== 'hull') {
        ctx.emit('asl.ordnance.delibImmob', { weapon: sc.weapon, target, location: 'turret', immobilized: false });
        return [];
      }
      applyVehicleEffect(ctx, target, 'immobilized', 'Deliberate Immobilization (C5.72)');
      // D5.5 Immobilization Task Check for the crew.
      const roll = ctx.roll(`Immobilization TC for crew of ${target}`);
      noteOriginalDr(ctx, roll, 'TC', p.side, target);
      const passed = roll.total <= vd.crewMorale;
      ctx.emit('asl.ordnance.delibImmob', {
        weapon: sc.weapon,
        target,
        location: 'hull',
        immobilized: true,
        crewTc: { dr: roll.dice as [number, number], morale: vd.crewMorale, passed },
      });
      return [];
    });

    // Clear one-shot DELIB_IMMOB_EXT if Special Ammo depletion ('never') aborted the shot before OP.resolveHit.
    r.on<{ weapon: PieceId; result: string }>({
      id: 'asl.ordnanceFull.delibImmob.clearNoAmmo',
      event: 'sk2.ordnance.ammo',
      handler(ctx, ev) {
        if (ev.payload.result !== 'never') return;
        const ext = ctx.state.ext[DELIB_IMMOB_EXT] as DelibImmobState | undefined;
        if (ext && ext.weapon === ev.payload.weapon) {
          ctx.emit('asl.ordnance.delibImmob.set', { state: null });
        }
      },
    });

    // C6.5: Changing CA without firing on the acquired target loses Acquisition.
    r.on<{ gun: PieceId; reason: string }>({
      id: 'asl.ordnanceFull.acq.caChange',
      event: 'sk2.gun.ca',
      handler(ctx, ev) {
        if (ev.payload.reason === 'fire' || ev.payload.reason === 'noAmmo' || ev.payload.reason === 'setup') return;
        const g = ctx.state.pieces[ev.payload.gun];
        if (g && g.tags[T2.acq] !== undefined) setTags(ctx, g.id, ACQ_CLEAR);
      },
    });

    // C6.5: Malfunctioning loses Acquisition.
    r.on<{ gun: PieceId }>({
      id: 'asl.ordnanceFull.acq.malf',
      event: 'sk2.gun.malf',
      handler(ctx, ev) {
        const g = ctx.state.pieces[ev.payload.gun];
        if (g && g.tags[T2.acq] !== undefined) setTags(ctx, g.id, ACQ_CLEAR);
      },
    });
  },
};
