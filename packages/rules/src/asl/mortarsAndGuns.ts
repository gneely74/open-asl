import type { HexId, Piece, PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { defOf, hexOf, isPersonnelDef, statics } from '../common/pieces';
import { hexOfLoc, isGroundLoc, locOf, type LocId } from '../common/location';
import type { FireAttackCtx } from '../sk1/fire';
import { hasLos } from '../sk1/known';
import { gun, gunHeldBy, isGoodOrder, isPinned, mmc, pieceOf, setTags } from '../sk1/status';
import { hasFeature, terrainOf } from '../sk1/terrain';
import { inCoveredArc } from '../sk2/arc';
import { heightOf } from '../sk2/elevation';
import { gunshieldDrm } from '../sk2/guns';
import { backblastFrom, type ShotCtx } from '../sk2/ordnance';
import { T2, coveredArc, gunManner, isEmplaced, ordnanceOf, shotWeaponOf } from '../sk2/status';
import { isFactoryHex } from './factories';
import { burnable } from './fire';
import { isPillboxLoc } from './fortifications';
import { isRoofLoc } from './rooftops';
import { isRubbled } from './rubble';
import { isSewerLoc } from './sewers';

/*
 * Full ASL Mortars, Guns & LATW (ASLRB C9, C11, C13).
 *
 * - C9 / B13.3 Air Bursts: Indirect Fire (Mortars) hitting a woods hex (outside a pillbox) receives a -1 TEM
 *   instead of the +1 woods TEM, cumulative with entrenchments/emplacements (B13.3 EX: +2 foxhole -1 Air Burst = +1).
 * - C9.3 / C9.31 Mortar Spotters: A Good Order friendly Personnel unit in the same or an adjacent hex to a mortar
 *   with LOS to the target can Spot for the mortar (+2 To Hit DRM, Multiple ROF reduced by 1; pinned Spotter
 *   applies Case D +2 and removes Multiple ROF).
 * - C11.2 / C11.3 Emplacement: An unlimbered Gun with `tags.emplaced === true` in non-paved, non-building,
 *   non-bridge, non-rooftop, non-bamboo terrain manned by a crew receives +2 TEM (not cumulative with other
 *   positive TEM; permanently lost if the Gun moves or is manhandled).
 * - C11.4 / C11.5 Gunshields: Frontal Direct Fire (through CA, not from same hex, not FT/MOL-only) against a
 *   Good Order crew manning an unlimbered Gun with a gunshield receives +2 TEM (+1 vs Indirect Fire per C11.4),
 *   never cumulative with Emplacement or higher positive terrain TEM (except on ITT IFT DR where terrain TEM
 *   applied to the To Hit DR).
 * - C13.8 / C13.81 LATW Backblast: Firing a BAZ/PSK/PF from restrictive terrain (building, rubble, pillbox, sewer;
 *   exempt: Factory and rooftop) triggers Backblast: ground-level building/rubble offers a choice of +2 Case C3 TH DRM
 *   (unpinned only) or Desperation (1 FP IFT attack on firing Location using colored dr, no drm); pillbox, sewer, and
 *   upper-level building/rubble mandate Desperation. Also bars firing at a target >= 2 levels higher in an adjacent
 *   hex or directly above in the same hex, and flags burnable Locations for Flame check eligibility.
 */

export const MTR_TAGS = {
  /** PieceId of the designated Spotter (ASLRB C9.3) stored on a mortar piece. */
  spotter: 'spotter',
} as const;

export interface BackblastConsequence {
  /** 'choice' (ground-level building/rubble), 'desperation' (pillbox/sewer/upper-level), or null (no backblast). */
  mode: 'choice' | 'desperation' | null;
  /** Case C3 To Hit DRM (+2 when avoiding Desperation in 'choice' terrain; 0 otherwise). */
  thDrm: number;
  /** Desperation IFT FP column on firing Location occupants (1 FP per C13.81 when Desperation applies; 0 otherwise). */
  iftFp: number;
  /** Whether the firing Location is burnable terrain eligible for a Flame check. */
  flameCheck: boolean;
  /** Whether the firing Location is enclosed / restrictive terrain for Backblast. */
  enclosed: boolean;
}

const isBuildingHex = (env: QueryEnv, hex: HexId): boolean =>
  !!statics(env).map.hex(hex)?.buildingId || terrainOf(env, hex).id.startsWith('building');

const isPtoHut = (env: QueryEnv, hex: HexId): boolean => !!terrainOf(env, hex).building;

const isBackblastWeapon = (env: QueryEnv, p: Piece): boolean => {
  const def = ordnanceOf(env, p);
  return !!def?.latw && def.type !== 'PIAT';
};

const isLimbered = (g: Piece): boolean => g.tags['limbered'] === true || g.tags['hookedUp'] === true;

/** Resolve a Gun and its manning unit from either the Gun PieceId or its manning unit's PieceId. */
function resolveGunAndManner(env: QueryEnv, gunOrUnitId: PieceId): { gunPiece: Piece | null; manner: Piece | null } {
  const p = env.state.pieces[gunOrUnitId];
  if (!p) return { gunPiece: null, manner: null };
  if (gun(env, p)) return { gunPiece: p, manner: gunManner(env, p) };
  const held = gunHeldBy(env, p.id);
  return { gunPiece: held ?? null, manner: p };
}

// ---------------------------------------------------------------- C9 / B13.3: Air Bursts

/**
 * Whether an attack triggers Air Bursts (ASLRB B13.3, C9.3): Indirect Fire (e.g. a Mortar)
 * targeting a woods (or jungle) hex outside a pillbox Location.
 */
export function isAirBurst(env: QueryEnv, attack: FireAttackCtx): boolean {
  if (isPillboxLoc(attack.target)) return false;
  const indirect =
    !!attack.ordnance?.indirect ||
    !!attack.ordnance?.airBurst ||
    attack.parts.some((part) => {
      const pc = env.state.pieces[part.piece];
      return !!pc && ordnanceOf(env, pc)?.type === 'MTR';
    });
  if (!indirect) return false;
  return !!terrainOf(env, hexOfLoc(attack.target)).airBursts;
}

/** Air Burst TEM modifier (ASLRB B13.3, C9.3): -1 in woods/air-burst terrain, 0 otherwise. */
export function airBurstDrm(env: QueryEnv, attack: FireAttackCtx): number {
  return isAirBurst(env, attack) ? -1 : 0;
}

// ---------------------------------------------------------------- C9.3 / C9.31: Mortar Spotting

/**
 * Whether `spotterId` is eligible to Spot for `mortarId` (ASLRB C9.3):
 * - `mortarId` is a mortar (Gun or Light Mortar SW) on the board.
 * - `spotterId` is a Good Order friendly Personnel unit (leader, squad, HS, crew) not manning that mortar.
 * - `spotterId` is in the same or an adjacent hex to the mortar (regardless of level difference or LOS between them).
 */
export function canSpotForMortar(env: QueryEnv, spotterId: PieceId, mortarId: PieceId): boolean {
  const spotter = env.state.pieces[spotterId];
  const mortar = env.state.pieces[mortarId];
  if (!spotter || !mortar) return false;
  if (spotter.loc.kind === 'eliminated' || mortar.loc.kind === 'eliminated') return false;
  const def = shotWeaponOf(env, mortar);
  if (!def || def.type !== 'MTR') return false;
  if (spotter.side !== mortar.side) return false;
  if (!isPersonnelDef(defOf(env, spotter))) return false;
  if (!isGoodOrder(env, spotter)) return false;
  // The unit manning/possessing the mortar observes directly rather than acting as a separate Spotter.
  if (mortar.loc.kind === 'held' && mortar.loc.by === spotter.id) return false;
  const spotterHex = hexOf(env.state, spotter);
  const mortarHex = hexOf(env.state, mortar);
  if (!spotterHex || !mortarHex) return false;
  return statics(env).map.distance(spotterHex, mortarHex) <= 1;
}

/**
 * Why `spotterId` cannot spot `target` for `mortarId`, or null when legal (ASLRB C9.3).
 * Verifies Spotter eligibility, Spotter LOS to `target`, and mortar min/max range.
 */
export function spotterTargetIllegal(env: QueryEnv, spotterId: PieceId, mortarId: PieceId, target: LocId): string | null {
  const spotter = env.state.pieces[spotterId];
  const mortar = env.state.pieces[mortarId];
  if (!mortar || shotWeaponOf(env, mortar)?.type !== 'MTR') return 'Spotting is only allowed for mortars (ASLRB C9.3)';
  if (!spotter || spotter.loc.kind === 'eliminated') return 'Spotter does not exist';
  if (spotter.side !== mortar.side) return 'Spotter must be a friendly unit (ASLRB C9.3)';
  if (!isPersonnelDef(defOf(env, spotter))) return 'Spotter must be a Personnel unit (ASLRB C9.3)';
  if (!isGoodOrder(env, spotter)) return 'Spotter must be in Good Order (ASLRB C9.3)';
  if (mortar.loc.kind === 'held' && mortar.loc.by === spotter.id) return 'The mortar crew observes directly and is not a separate Spotter (ASLRB C9.3)';
  const spotterHex = hexOf(env.state, spotter);
  const mortarHex = hexOf(env.state, mortar);
  if (!spotterHex || !mortarHex) return 'Spotter and mortar must be on the board';
  const map = statics(env).map;
  if (map.distance(spotterHex, mortarHex) > 1) return 'Spotter must be in the same or an adjacent hex to the mortar (ASLRB C9.3)';
  const spotterLoc = locOf(env.state, spotter) ?? spotterHex;
  if (!hasLos(env, spotterLoc, target)) return 'Spotter has no LOS to the target (ASLRB C9.3)';
  const def = shotWeaponOf(env, mortar)!;
  const range = map.distance(mortarHex, hexOfLoc(target));
  if (def.minRange !== undefined && range < def.minRange) return 'Target is inside mortar minimum range (ASLRB C9.4)';
  if (def.maxRange !== undefined && range > def.maxRange) return 'Target is beyond mortar maximum range (ASLRB C9.4)';
  return null;
}

/** Resolve an active Spotter for an ordnance ShotCtx (from `shot.spotter` or mortar `tags.spotter`), or null. */
function shotSpotter(env: QueryEnv, sc: ShotCtx): Piece | null {
  if (sc.def.type !== 'MTR') return null;
  const fromShot = (sc.shot as { spotter?: PieceId }).spotter;
  const fromTag = pieceOf(env, sc.weapon).tags[MTR_TAGS.spotter] as PieceId | undefined;
  const id = fromShot ?? fromTag;
  if (!id) return null;
  const p = env.state.pieces[id];
  return p && canSpotForMortar(env, id, sc.weapon) ? p : null;
}

// ---------------------------------------------------------------- C11.2 / C11.3 / C11.5: Emplacement & Gunshield

/**
 * Emplacement TEM for an emplaced Gun or its manning crew (ASLRB C11.2, C11.3).
 * Returns +2 when `tags.emplaced === true`, the Gun is unlimbered, manned by a crew (or queried directly
 * on an emplaced Gun not manned by a non-crew), and sits in eligible non-paved, non-building, non-bridge,
 * non-rooftop, non-bamboo terrain. Returns 0 otherwise.
 */
export function emplacementTem(env: QueryEnv, gunOrUnitId: PieceId): number {
  const { gunPiece, manner } = resolveGunAndManner(env, gunOrUnitId);
  if (!gunPiece || !isEmplaced(gunPiece) || isLimbered(gunPiece)) return 0;
  // C11.2: "does not receive the +2 TEM while manned by a squad" (must be crew-manned if manned).
  if (manner && mmc(env, manner)?.kind !== 'crew') return 0;
  const loc = locOf(env.state, gunPiece);
  const hex = hexOf(env.state, gunPiece);
  if (!loc || !hex) return 0;
  if (hasFeature(env, hex, 'road:paved')) return 0;
  if (isBuildingHex(env, hex)) return 0;
  if (isRoofLoc(loc)) return 0;
  const terr = terrainOf(env, hex).id;
  if (terr === 'bamboo' || terr === 'bridge' || hasFeature(env, hex, 'bridge')) return 0;
  return 2;
}

/**
 * Whether a Gun's Gunshield protects its Good Order manning crew from an attack (ASLRB C11.5).
 * Requires: unlimbered Gun with `gunshield: true`, manned by a Good Order crew not in Hazardous Movement,
 * attack originating outside the Gun's own hex and within the Gun's Covered Arc, and not FT/MOL-only.
 */
export function gunshieldApplies(env: QueryEnv, gunOrUnitId: PieceId, fromHexOrAttack: HexId | FireAttackCtx): boolean {
  const { gunPiece, manner } = resolveGunAndManner(env, gunOrUnitId);
  if (!gunPiece || !gun(env, gunPiece)?.gunshield || isLimbered(gunPiece) || gunPiece.tags[T2.hazardous]) return false;
  if (!manner || mmc(env, manner)?.kind !== 'crew' || !isGoodOrder(env, manner) || manner.tags[T2.hazardous]) return false;
  const gunHex = hexOf(env.state, gunPiece);
  if (!gunHex) return false;
  const map = statics(env).map;
  const gunCube = map.hex(gunHex)?.cube;
  if (!gunCube) return false;
  const ca = coveredArc(gunPiece);

  if (typeof fromHexOrAttack === 'string') {
    const fromHex = hexOfLoc(fromHexOrAttack);
    if (fromHex === gunHex) return false;
    const fromCube = map.hex(fromHex)?.cube;
    return !!fromCube && inCoveredArc(gunCube, ca, fromCube);
  }

  const attack = fromHexOrAttack;
  if (attack.parts.length === 0) return false;
  const throughCa = attack.parts.every((part) => {
    if (part.hex === gunHex) return false;
    const cube = map.hex(part.hex)?.cube;
    return !!cube && inCoveredArc(gunCube, ca, cube);
  });
  if (!throughCa) return false;
  // ASLRB C11.5 / A22.2: FT and MOL-only attacks ignore Gunshield.
  if (
    attack.parts.some(
      (part) => part.kind === 'sw' && defOf(env, pieceOf(env, part.piece)).kind === 'sw' && (defOf(env, pieceOf(env, part.piece)) as { type?: string }).type === 'FT',
    )
  ) {
    return false;
  }
  if (attack.mol !== undefined && attack.parts.every((part) => part.firer === attack.mol)) return false;
  return true;
}

/**
 * Gunshield TEM for a Gun or its manning crew (ASLRB C11.4, C11.5):
 * - +2 for frontal Direct Fire (+1 for Indirect Fire per C11.4) when `gunshieldApplies` is true.
 * - Never cumulative with Emplacement or higher/equal positive terrain TEM (returns 0 if already receiving >= shield TEM),
 *   except on an ITT hit's IFT DR where terrain/emplacement TEM applied to the To Hit DR.
 */
export function gunshieldTem(env: QueryEnv, gunOrUnitId: PieceId, fromHexOrAttack: HexId | FireAttackCtx): number {
  if (!gunshieldApplies(env, gunOrUnitId, fromHexOrAttack)) return 0;
  const indirect = typeof fromHexOrAttack !== 'string' && (!!fromHexOrAttack.ordnance?.indirect || !!fromHexOrAttack.ordnance?.airBurst);
  const shield = indirect ? 1 : 2;
  if (typeof fromHexOrAttack !== 'string' && fromHexOrAttack.ordnance?.targetType === 'ITT') return shield;
  if (emplacementTem(env, gunOrUnitId) >= shield) return 0;
  const { gunPiece } = resolveGunAndManner(env, gunOrUnitId);
  const hex = gunPiece ? hexOf(env.state, gunPiece) : null;
  const hexTem = hex ? env.query('hex.tem', { hex }, 0) : 0;
  if (hexTem >= shield) return 0;
  return shield;
}

// ---------------------------------------------------------------- C13.8 / C13.81: Full LATW Backblast

/** Classify a firing Location's Full ASL Backblast mode (ASLRB C13.8). */
function fullBackblastMode(env: QueryEnv, loc: LocId): 'choice' | 'desperation' | null {
  // C13.8: [EXC: Factory and rooftop]
  if (isRoofLoc(loc) || isFactoryHex(env, loc)) return null;
  // C13.8: Pillbox and sewer always require Desperation (no +2 Case C3 option).
  if (isPillboxLoc(loc) || isSewerLoc(loc)) return 'desperation';
  const hex = hexOfLoc(loc);
  // C13.8: Ground-level rubble allows Case C3 choice; upper-level rubble requires Desperation.
  if (isRubbled(env, loc)) return isGroundLoc(loc) ? 'choice' : 'desperation';
  // C13.8: Ground floor of a non-Factory building (not PTO hut) allows Case C3 choice; upper floors require Desperation.
  if (isBuildingHex(env, hex) && !isPtoHut(env, hex)) return isGroundLoc(loc) ? 'choice' : 'desperation';
  return null;
}

/**
 * Why firing a Backblast LATW (`BAZ`, `PSK`, `PF`) from its current Location at `target` is illegal
 * under ASLRB C13.8, or null when legal.
 */
export function backblastIllegal(
  env: QueryEnv,
  weaponId: PieceId,
  target: LocId,
  opts: { desperation?: boolean } = {},
): string | null {
  const w = env.state.pieces[weaponId];
  if (!w || !isBackblastWeapon(env, w)) return null;
  const from = locOf(env.state, w);
  if (!from) return null;
  const fromHex = hexOfLoc(from);
  const targetHex = hexOfLoc(target);
  const map = statics(env).map;
  const dist = map.distance(fromHex, targetHex);
  const deltaH = heightOf(env, target) - heightOf(env, from);

  // C13.8: "These weapons also may not fire at a target two or more levels higher in an adjacent hex, or directly above them in the same hex."
  if (dist === 0 && deltaH > 0) return 'A Backblast weapon may not fire at a target directly above it in the same hex (ASLRB C13.8)';
  if (dist === 1 && deltaH >= 2) return 'A Backblast weapon may not fire at a target two or more levels higher in an adjacent hex (ASLRB C13.8)';

  const mode = backblastFrom(env, from);
  if (mode === 'desperation' && opts.desperation === false) {
    return 'Firing from this restrictive Location requires the Desperation Backblast penalty (ASLRB C13.8, C13.81)';
  }
  const holder = w.loc.kind === 'held' ? env.state.pieces[w.loc.by] : undefined;
  if (mode === 'choice' && holder && isPinned(holder) && opts.desperation === false) {
    return 'A pinned firer cannot take the +2 Case C3 DRM to avoid Backblast (ASLRB C13.8)';
  }
  return null;
}

/**
 * Full ASL LATW Backblast consequence (ASLRB C13.8, C13.81) for a weapon PieceId or firing Location.
 * - In `'choice'` terrain (ground-level building/rubble): non-Desperation (unpinned) applies +2 Case C3 TH DRM (`thDrm: 2, iftFp: 0`);
 *   Desperation (or pinned firer) applies a 1 FP IFT attack on the firing Location (`thDrm: 0, iftFp: 1`).
 * - In `'desperation'` terrain (pillbox, sewer, upper building/rubble): mandatory 1 FP IFT attack (`thDrm: 0, iftFp: 1`).
 * - Flags `flameCheck: true` when the firing Location is burnable terrain.
 */
export function backblastConsequence(
  env: QueryEnv,
  locOrWeaponId: LocId | PieceId,
  opts: { desperation?: boolean; pinned?: boolean } = {},
): BackblastConsequence {
  const piece = env.state.pieces[locOrWeaponId];
  let loc: LocId | null;
  let pinned = opts.pinned ?? false;
  if (piece) {
    if (!isBackblastWeapon(env, piece)) {
      return { mode: null, thDrm: 0, iftFp: 0, flameCheck: false, enclosed: false };
    }
    loc = locOf(env.state, piece);
    if (opts.pinned === undefined && piece.loc.kind === 'held') {
      const holder = env.state.pieces[piece.loc.by];
      if (holder) pinned = isPinned(holder);
    }
  } else {
    loc = locOrWeaponId;
  }

  if (!loc) return { mode: null, thDrm: 0, iftFp: 0, flameCheck: false, enclosed: false };
  const mode = backblastFrom(env, loc);
  if (!mode) return { mode: null, thDrm: 0, iftFp: 0, flameCheck: false, enclosed: false };

  const flameCheck = burnable(env, loc);
  if (mode === 'desperation' || opts.desperation === true || pinned) {
    return { mode, thDrm: 0, iftFp: 1, flameCheck, enclosed: true };
  }
  return { mode, thDrm: 2, iftFp: 0, flameCheck, enclosed: true };
}

// ---------------------------------------------------------------- RuleModule

export const aslMortarsAndGunsModule: RuleModule = {
  id: 'asl.mortarsAndGuns',
  ref: 'ASLRB C9, C11, C13',
  summary: 'Full ASL Mortars (Air Bursts & Spotters), Gunshields & Emplacement, and LATW Backblast.',
  requires: [
    'common.pieces',
    'sk1.terrain',
    'sk1.fire',
    'sk2.guns',
    'sk2.ordnance',
    'sk2.elevation',
    'asl.locations',
    'asl.rubble',
    'asl.pillboxes',
    'asl.rooftops',
    'asl.factories',
    'asl.sewers',
    'asl.fire',
  ],
  install(r) {
    // ---------------------------------------------------------------- C9 / B13.3 Air Bursts
    r.contribute({
      id: 'asl.mortars.airBurst',
      query: 'ordnance.airBurst',
      ref: 'ASLRB B13.3, B30.3, C9.3',
      layer: 500,
      apply: (v, sc, env) => {
        if (isPillboxLoc(sc.target)) return false;
        return v || (sc.def.type === 'MTR' && !!terrainOf(env, hexOfLoc(sc.target)).airBursts);
      },
    });
    // When an indirect attack targets woods without `attack.ordnance.airBurst` already set by sk2.ordnance,
    // suppress the +1 woods TEM and apply -1 Air Burst (without double-counting sk2.drm.air-burst).
    r.suppress<'fire.drm'>({
      id: 'asl.mortars.suppress.airBurst-tem',
      query: 'fire.drm',
      target: 'sk1.drm.tem',
      ref: 'ASLRB B13.3, C9.3',
      when: ({ attack }, env) => isAirBurst(env, attack) && !attack.ordnance?.airBurst,
    });
    r.contribute({
      id: 'asl.mortars.drm.airBurst',
      query: 'fire.drm',
      ref: 'ASLRB B13.3, C9.3',
      label: '-1 Air Burst (woods)',
      when: ({ attack }, env) => isAirBurst(env, attack) && !attack.ordnance?.airBurst,
      apply: (v, { attack }, env) => v + airBurstDrm(env, attack),
    });

    // ---------------------------------------------------------------- C9.3 / C9.31 Mortar Spotting
    r.contribute({
      id: 'asl.mortars.spotter.illegal',
      query: 'ordnance.illegal',
      ref: 'ASLRB C9.3',
      apply(v, { shot }, env) {
        if (v) return v;
        const w = env.state.pieces[shot.weapon];
        if (!w || shotWeaponOf(env, w)?.type !== 'MTR') return null;
        const spotterId = (shot as { spotter?: PieceId }).spotter ?? (w.tags[MTR_TAGS.spotter] as PieceId | undefined);
        if (!spotterId) return null;
        return spotterTargetIllegal(env, spotterId, shot.weapon, shot.target);
      },
    });
    r.contribute({
      id: 'asl.mortars.th.spottedFire',
      query: 'ordnance.thDrm',
      ref: 'ASLRB C9.31',
      label: '+2 Spotted Fire',
      when: (sc, env) => shotSpotter(env, sc) !== null,
      apply: (v) => v + 2,
    });
    r.contribute({
      id: 'asl.mortars.th.pinnedSpotter',
      query: 'ordnance.thDrm',
      ref: 'ASLRB C9.3, C5.4',
      label: '+2 Pinned Spotter',
      when: (sc, env) => {
        const sp = shotSpotter(env, sc);
        return !!sp && isPinned(sp) && !isPinned(pieceOf(env, sc.firer));
      },
      apply: (v) => v + 2,
    });
    r.contribute({
      id: 'asl.mortars.rof.spottedFire',
      query: 'ordnance.rof',
      ref: 'ASLRB C9.31, C5.4',
      apply(v, sc, env) {
        const sp = shotSpotter(env, sc);
        if (!sp) return v;
        if (isPinned(sp)) return 0;
        return Math.max(0, v - 1);
      },
    });

    // ---------------------------------------------------------------- C11.2 / C11.3 Emplacement & C11.4 / C11.5 Gunshield
    r.suppress<'fire.unitDrm'>({
      id: 'asl.guns.suppress.emplacement',
      query: 'fire.unitDrm',
      target: 'sk2.drm.emplacement',
      ref: 'ASLRB C11.2, C11.3',
      when: ({ unit }, env) => emplacementTem(env, unit) === 0,
    });
    r.suppress<'fire.unitDrm'>({
      id: 'asl.guns.suppress.gunshield',
      query: 'fire.unitDrm',
      target: 'sk2.drm.gunshield',
      ref: 'ASLRB C11.5',
      when: ({ unit, attack }, env) => !gunshieldApplies(env, unit, attack),
    });
    // C11.4: Gunshield modifiers are lowered by one to +1 vs all forms of Indirect Fire.
    r.contribute({
      id: 'asl.guns.drm.gunshieldIndirect',
      query: 'fire.unitDrm',
      ref: 'ASLRB C11.4',
      label: '-1 Gunshield vs Indirect Fire',
      when: ({ unit, attack }, env) => !!attack.ordnance?.indirect && gunshieldDrm(env, unit, attack) > 1,
      apply: (v) => v - 1,
    });
    // C11.3: Moving a Gun permanently removes its Emplaced status.
    r.on<{ id: PieceId; loc: { kind: string; hex?: HexId } }>({
      id: 'asl.guns.emplacementLost',
      event: 'piece.moved',
      handler(ctx, ev) {
        if (ctx.state.phase === 'setup') return;
        const p = ctx.state.pieces[ev.payload.id];
        if (!p || !gun(ctx, p) || !isEmplaced(p)) return;
        setTags(ctx, p.id, { [T2.emplaced]: null });
      },
    });

    // ---------------------------------------------------------------- C13.8 / C13.81 Full LATW Backblast
    r.contribute({
      id: 'asl.latw.backblastAt',
      query: 'ordnance.backblastAt',
      ref: 'ASLRB C13.8',
      layer: 500,
      apply: (_v, { loc }, env) => fullBackblastMode(env, loc),
    });
    r.contribute({
      id: 'asl.latw.backblastIllegal',
      query: 'ordnance.illegal',
      ref: 'ASLRB C13.8',
      apply: (v, { shot }, env) => v ?? backblastIllegal(env, shot.weapon, shot.target, { desperation: shot.backblast }),
    });
  },
};
