import type { PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOfLoc, locationsOf, locOf, parseLoc, type LocId } from '../common/location';
import { defOf, isVehicleDef, statics, swHeldBy } from '../common/pieces';
import { firedAt, isRofShot, type FireDeclaration, type FireMode } from '../sk1/fire';
import { fireTargets } from '../sk1/firePhases';
import { finalFireMarker, gun, mmc, pieceOf, sw, vehicleIfe } from '../sk1/status';
import { vehicleMgOf } from '../sk3/vehicleMg';

/*
 * Spraying Fire (ASLRB A9.5, A9.51, A9.52, A7.34, A8.24; C2.29; B30.34, A8.22). Full ASL only: the Starter Kit ignores the
 * Range underline (SK1 1.2.2 "ignore underline", SK4 1.2.2 "underline NA") and a unit attacks one target (SK1 3.2, SK4
 * 3.2.2), so `fire.sprayIllegal` refuses every spray there.
 * - Who sprays: a squad whose counter's Range is underlined (A1.22, A7.34 "those squads"; `MmcDef.sprayingFire`), with its
 *   inherent FP at most three hexes (A7.34); any Infantry MG (A9.5); a vehicle's MG only when it is the MA ("not vehicular
 *   MG except for MA", A9.5: the Mark VIB's CMG); IFE (C2.29), which forms no multi-unit FG and so sprays alone. Never a HS,
 *   crew or SMC, a FT, DC or ATR, nor ordnance (the IFT FP Modifiers chart, notes a-c).
 * - A FG sprays only if every member can and all trace to the same two points (A9.52): one declaration, so the same two.
 * - The two Locations: in the firer's LOS (judged at resolution, A6.11; "Any Location not in the MG's LOS is unaffected"),
 *   not the firer's own (A7.212; Index "TPBF [Spraying Fire NA]"), sharing a hexside whatever their levels, or two building
 *   levels of one hex "within one level of the other" (A9.5: the level limit is written for two Locations of one hex), or a
 *   pillbox and the other Location of its hex (B30.34 "[EXC: Spraying Fire; Canister]", A8.22 third bullet; B30.34 is the
 *   higher rule case, Introduction p. ii).
 * - "always Area Fire" (A9.5): ×½ on each part, cumulative with every other halving (A7.23 "each additional applicable use"),
 *   before Assault Fire's +1, which applies "to pinned-firers/Spraying-Fire in the AFPh" (A7.36) within Normal Range only.
 * - Each Location is its own attack with its own range, PBF and Long Range (the A7.34 and A9.5 EX), TEM, Hindrance and DRM,
 *   results and Residual FP; one Original DR for both (A9.5); breakdown, ROF, cowering and the markers once
 *   (`resolveFire`). A leader's DRM applies to both (A7.53; Q&A [Probst]); KIA and K/# act in each Location separately
 *   (A7.301, A7.302; Q&A [Cole]).
 * - The MPh (A9.52): one Location holds the moving unit (`target`, Q&A [Gen26.5]); in the other no unit is attacked, its FP is
 *   halved again, and it only leaves Residual FP (A8.24 "even where no enemy unit is present"). Subsequent First Fire and FPF
 *   obey their range limits at both Locations (A8.3, A8.31 bind "any target"; `firstFireIllegal`).
 * - Final Fire (the DFPh, A8.4): a unit marked First Fire sprays only if both hexes are adjacent to it (A9.52).
 * - No Snap Shot sprays: a Snap Shot is traced to one hexside (A8.15), a spray to "two target points" (A9.52).
 * - Mandatory Fire Group (A7.55; Q&A [K33] to A7.55 & A9.52): a spray is an attack on each of its Locations, whichever fires
 *   first; the fire log keys both.
 * - Vehicles (A9.51): no effect on an AFV, its CE crew attacked as by Small Arms (the IFT's vehicle rules).
 * A MMG/HMG's Field of Fire with a spray is `asl/fieldOfFire.ts`'s (A9.21), a Fire Lane laid by a spraying MG
 * `asl/fireLanes.ts`'s (A9.22; Q&A [K33] to A8.15, A9.22 & A9.5). Not here: Bore Sighting (C6.44), Encirclement (A7.7), descending paratroops, Cavalry, huts and caves (not in play).
 */

/** Squad Spraying Fire "is limited to a maximum range of three hexes" (A7.34). */
export const SQUAD_SPRAY_RANGE = 3;

const holderOf = (env: QueryEnv, id: PieceId) => {
  const p = pieceOf(env, id);
  return p.loc.kind === 'held' ? pieceOf(env, p.loc.by) : p;
};

/** Why weapon `id` may not use Spraying Fire, or null. */
export function weaponSprayIllegal(env: QueryEnv, id: PieceId): string | null {
  const p = pieceOf(env, id);
  if (vehicleIfe(env, p)) return null;
  const mg = vehicleMgOf(env, id);
  if (mg) {
    const v = env.state.pieces[mg.vehicle];
    const d = v ? defOf(env, v) : null;
    const isMa = !!d && isVehicleDef(d) && d.maMg?.mg === mg.kind;
    return isMa ? null : `A vehicle's ${mg.kind.toUpperCase()} cannot use Spraying Fire: only a MG that is the MA may (ASLRB A9.5)`;
  }
  const g = gun(env, p);
  if (g) return g.ife ? null : 'Ordnance cannot use Spraying Fire (ASLRB A9.5; IFT FP Modifiers note a)';
  const type = sw(env, p)?.type;
  if (type === 'LMG' || type === 'MMG' || type === 'HMG') return null;
  if (type === 'FT') return 'A FT cannot use Spraying Fire (IFT FP Modifiers note b)';
  if (type === 'DC') return 'A DC cannot use Spraying Fire (IFT FP Modifiers note c)';
  return `Only MGs, IFE and squads with an underlined Range may use Spraying Fire: not the ${type ?? 'weapon'} (ASLRB A9.5, A7.34)`;
}

/** Why unit `id` may not spray its inherent FP, or null (A7.34: squads with an underlined Range). */
export function unitSprayIllegal(env: QueryEnv, id: PieceId): string | null {
  const d = mmc(env, pieceOf(env, id));
  if (!d) return `${id} has no inherent FP to spray`;
  if (d.kind !== 'squad') return `A ${d.kind === 'hs' ? 'half-squad' : 'crew'} never uses Spraying Fire: it is limited to squads (ASLRB A7.34)`;
  if (!env.query('unit.sprayingFire', { unit: id }, false)) {
    // Its MG may still spray (A9.5), so a squad holding one is pointed to it; one with none is simply refused.
    const mg = swHeldBy(env.state, id).some((w) => ['LMG', 'MMG', 'HMG'].includes(sw(env, w)?.type ?? ''));
    return `${id} cannot use Spraying Fire (no underlined Range, ASLRB A1.22, A7.34)${mg ? ': fire its MG alone' : ''}`;
  }
  return null;
}

const isBuildingHex = (env: QueryEnv, hex: string) => !!statics(env).map.hex(hex)?.buildingId;

/** Why two Locations may not be the two targets of one spray, or null (A9.5; B30.34). */
export function sprayPairIllegal(env: QueryEnv, a: LocId, b: LocId): string | null {
  if (a === b) return 'Spraying Fire needs two different Locations (ASLRB A9.5)';
  const map = statics(env).map;
  const ha = hexOfLoc(a);
  const hb = hexOfLoc(b);
  if (ha !== hb) return map.distance(ha, hb) === 1 ? null : 'The two Locations must share a common hexside (ASLRB A9.5)';
  const pa = parseLoc(a);
  const pb = parseLoc(b);
  // A pillbox and the other Location of its hex (B30.34 "[EXC: Spraying Fire; Canister]").
  if ((pa.sub === 'pb' && !pb.sub && pb.level === 0) || (pb.sub === 'pb' && !pa.sub && pa.level === 0)) return null;
  if (pa.sub || pb.sub) return 'Two Locations of one hex: only building levels, or a pillbox and its hex (ASLRB A9.5, B30.34)';
  if (!isBuildingHex(env, ha)) return 'Two Locations of one hex must be building levels (ASLRB A9.5)';
  return Math.abs(pa.level - pb.level) === 1 ? null : 'Two levels of one hex must be within one level of each other (ASLRB A9.5)';
}

/** Why a Spraying Fire declaration may not be made (beyond the rules every attack on each Location obeys), or null. */
export function sprayIllegal(env: QueryEnv, decl: FireDeclaration, mode: FireMode, side: SideId, moving?: PieceId[]): string | null {
  const spray = decl.spray!;
  if (decl.snap) return 'A Snap Shot cannot be Spraying Fire: it is traced to one hexside, a spray to two target points (ASLRB A8.15, A9.52)';
  if (decl.vsVehicle) return 'Spraying Fire is Area Fire: it predesignates no vehicle (ASLRB A9.51)';
  const pair = sprayPairIllegal(env, decl.target, spray);
  if (pair) return pair;
  const map = statics(env).map;
  const pieces = [...decl.units, ...decl.sw];
  for (const id of decl.units) {
    const why = unitSprayIllegal(env, id);
    if (why) return why;
  }
  for (const id of decl.sw) {
    const why = weaponSprayIllegal(env, id);
    if (why) return why;
  }
  // IFE "may not form/participate-in a multi-unit FG" (C2.29): a Gun's IFE sprays alone, its crew's own FP apart.
  if (decl.sw.some((id) => !!gun(env, pieceOf(env, id))) && pieces.length > 1) return 'IFE sprays alone: it forms no Fire Group (ASLRB C2.29)';
  for (const id of pieces) {
    const h = holderOf(env, id);
    const at = locOf(env.state, h);
    if (at === decl.target || at === spray) return 'Spraying Fire may not include the firer\'s own Location (ASLRB A9.5, A7.212)';
  }
  // A squad's inherent FP: at most three hexes to each Location (A7.34).
  for (const id of decl.units) {
    const at = locOf(env.state, pieceOf(env, id))!;
    for (const loc of [decl.target, spray]) {
      if (map.distance(hexOfLoc(at), hexOfLoc(loc)) > SQUAD_SPRAY_RANGE) return `Squad Spraying Fire is limited to three hexes: ${loc} is farther (ASLRB A7.34)`;
    }
  }
  // Final Fire under a First Fire marker: both attacked hexes adjacent to the firer (A9.52).
  if (mode === 'final') {
    for (const id of pieces) {
      if (finalFireMarker(env, pieceOf(env, id)) !== 'first') continue;
      const at = hexOfLoc(locOf(env.state, holderOf(env, id))!);
      if (![decl.target, spray].every((l) => map.distance(at, hexOfLoc(l)) === 1)) return 'A unit marked First Fire may spray in Final Fire only if both hexes are adjacent to it (ASLRB A9.52)';
    }
  }
  // Mandatory Fire Group (A7.55): a spray is an attack on each Location, in either order (Q&A [K33] to A7.55 & A9.52). The
  // rule for every attack refuses joining late units; here, a weapon's spray after its Location's units fired at either
  // Location this phase (a ROF shot apart, A9.2).
  if (!moving && mode !== 'subsequentFirst' && mode !== 'fpf' && decl.units.length === 0 && !isRofShot(env, decl)) {
    for (const id of decl.sw) {
      const at = locOf(env.state, holderOf(env, id))!;
      for (const loc of [decl.target, spray]) {
        const earlier = firedAt(env, at, loc, false).filter((x) => !pieces.includes(x) && !!mmc(env, pieceOf(env, x)));
        if (earlier.length) return `Units in ${at} already attacked ${loc} this phase: a spray there is one Fire Group with them (ASLRB A7.55, A9.52)`;
      }
    }
  }
  // Every rule for an attack on the second Location, as for the first (range, own-hex, markers, the Mandatory Fire Group). A
  // Fire Lane is the first Location's: its grain runs through the Location holding a target unit (Q&A [K33] to A9.5).
  const { spray: _s, at: _at, snap: _snap, fireLane: _lane, ...rest } = decl;
  return env.query('fire.illegal', { decl: { ...rest, target: spray }, mode, side, ...(moving ? { moving } : {}) }, null);
}

/**
 * Spraying Fire declarations made from an ordinary declaration, for the lists of legal actions (unchecked): its firers that
 * may spray, at its target and each other Location that may pair with it and holds an enemy unit the side may fire at; in
 * the MPh at each Location next to the moving stack's, where the spray leaves Residual FP (A9.52, A8.24). A bounded set:
 * at most one per neighbouring Location.
 */
export function sprayOptions(env: QueryEnv, decl: FireDeclaration, side: SideId, moving?: PieceId[]): FireDeclaration[] {
  if (decl.spray !== undefined || decl.snap || decl.vsVehicle || decl.at) return [];
  const units = decl.units.filter((id) => !unitSprayIllegal(env, id));
  const sws = decl.sw.filter((id) => !weaponSprayIllegal(env, id));
  if (units.length + sws.length === 0) return [];
  const partners = sprayPartners(env, decl.target);
  const enemyAt = moving ? null : new Set(fireTargets(env, side));
  return partners.filter((l) => !enemyAt || enemyAt.has(l)).map((spray) => ({ ...decl, units, sw: sws, spray }));
}

/** The Locations a spray at `target` may pair with (A9.5, B30.34): those of its hex and the hexes sharing a hexside with it. */
export function sprayPartners(env: QueryEnv, target: LocId): LocId[] {
  const hex = hexOfLoc(target);
  return [hex, ...statics(env).map.neighbors(hex)]
    .flatMap((h) => locationsOf(env, h))
    .filter((l) => l !== target && !sprayPairIllegal(env, target, l))
    .sort();
}

export const aslSprayingFireModule: RuleModule = {
  id: 'asl.sprayingFire',
  ref: 'ASLRB A7.34, A8.24, A9.5, A9.51, A9.52, C2.29',
  summary: 'Spraying Fire: one Original DR resolved against two adjacent Locations, each as Area Fire with its own TEM and results.',
  requires: ['sk1.fire'],
  install(r) {
    r.contribute({ id: 'asl.spray.counter', query: 'unit.sprayingFire', layer: 0, ref: 'ASLRB A1.22, A7.34', apply: (v, { unit }, env) => v || !!mmc(env, pieceOf(env, unit))?.sprayingFire });
    r.contribute({ id: 'asl.spray.options', query: 'fire.sprayOptions', ref: 'ASLRB A9.5, A9.52', apply: (v, { decl, side, moving }, env) => [...v, ...sprayOptions(env, decl, side, moving)] });
    r.contribute({ id: 'asl.spray.legal', query: 'fire.sprayIllegal', ref: 'ASLRB A9.5, A9.52, A7.34', apply: (_v, { decl, mode, side, moving }, env) => sprayIllegal(env, decl, mode, side, moving) });
    r.contribute({
      id: 'asl.spray.area-fire',
      query: 'fire.partFp',
      layer: 200,
      ref: 'ASLRB A9.5, A7.34',
      label: '½ Spraying Fire (Area Fire)',
      when: ({ attack }) => !!attack.spray,
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'asl.spray.no-mover',
      query: 'fire.partFp',
      layer: 200,
      ref: 'ASLRB A9.52',
      label: '½ no moving unit here: Residual FP only',
      when: ({ attack }) => !!attack.spray?.residualOnly,
      apply: (v) => v / 2,
    });
  },
};
