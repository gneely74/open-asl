import type { PieceId, QueryEnv, RuleModule } from '@asl/engine';
import { hexOf, otherSide, statics } from '../common/pieces';
import { hexOfLoc, locExists } from '../common/location';
import type { DrNeededFire } from '../common/dice';
import type { IftResult } from '../common/statics';
import { isKnownTo, isVisibleTo } from '../sk1/known';
import { areaFireColumn, attackFp, iftColumn, mgLongTargets, opportunityFirer, outsideDrm, residualFpLeft, rofEndedByFinal, withoutSecrets, type FireAttackCtx } from '../sk1/fire';
import { gun, isBroken, isPinned, mmc, pieceOf } from '../sk1/status';
import { isHidden } from '../sk2/status';
import { ammoShortage } from './ammoShortage';
import { czShownAt, hiddenSpotAmong } from './concealment';
import { burnable } from './fire';
import { isPillboxLoc } from './fortifications';
import { pillboxKnownToSide } from './pillboxes';
import { isBuildingLoc } from './rubble';
import { isHwActive } from './hwStatus';

/*
 * A DR that can yield no game result other than a SAN is not made (ASLRB A14.1: "Any such DR that can yield no game result
 * other than a SAN is not made [EXC: the DR required for an attack negated by blocked LOS (6.11) is made]").
 *
 * "Such DR" are the TH, MC, TC, non-OBA IFT and Entrenching DRs of A14.1. Site by site:
 * - A MC, TC or Entrenching DR always has a result (passed or failed; a MC's Original 2 and 12, A15.1, A10.31), and a PTC is
 *   never rolled for a unit it cannot affect (a broken or pinned one): those DRs are always made.
 * - A TH DR may always malfunction the Gun (every Gun has an inherent B# of 12, C2.28), and a SW's Breakdown possibility is
 *   a game result (Q&A [K33] to A14.1): always made.
 * - A DC's IFT DR may always be a dud (its X#, A23.7): always made. So is a Fire Lane's, which can malfunction its MG (A9.223),
 *   and a minefield's A-P attack on Infantry (no DRM, B28.3: every column gives a MC on a 2).
 * - The IFT DR of a fire attack, of Residual FP, and of an ordnance hit is made only where something could come of it
 *   (`fireDrYields`); a roadblock's own IFT DR and a minefield's A-P DR against a vehicle only where a KIA is possible.
 *
 * What counts as a game result: any IFT result a unit in the Location would act on (a PTC on a unit not broken or pinned, a
 * MC or worse on any unit; a PTC on one "not required to take a PTC" is none, Q&A [K33] to A14.1); a weapon's Breakdown
 * (K33, same Q&A) or kept ROF; an Ammunition Shortage Original 12 (A19.131); the FPF NMC (A8.31); a Cowering DR's smaller
 * Residual FP (A8.2, A7.9); and an ordnance hit's Original KIA on the terrain (Rubble, B24.11; Flame, B25.13; a pillbox,
 * B30.92; Q&A [K33] to C3.71 & C11.4: "No IFT DR if there is nothing else to affect. If there is something else to affect
 * (i.e., terrain), make another DR"). A fire marker is none (Q&A [K33] to A14.1).
 *
 * Judged on what the firer's side may know, so that whether the DR is made never tells of a hidden unit, a concealed unit's
 * identity, a Dummy, or a secret TEM: the firer "may roll on the IFT regardless of whether or not there is an apparent unit"
 * (Q&A [Torkelson] to A14.1), and a theoretical HIP unit "where a result would occur" makes the DR one to make "if that is
 * possible" (Q&A [K33] to A14.1). So
 * - a visible, Known unit the firer may inspect is judged as it is, its secret modifiers (an unrevealed fortified building,
 *   a hidden entrenchment beneath it) left out;
 * - a unit it cannot identify (beneath a "?", beneath an uninspected stack's top) or cannot see but could be there (the
 *   Location is one where the side may still hold a hidden unit, A12.3; a pillbox it has not been shown, B30.7) counts as a
 *   Good Order unit at its best for the firer: the Location's TEM, the attack's public DRM, Area Fire as against a "?", and
 *   -1 as a FT possessor (A22.4, the Q&A's own example of a theoretical HIP unit with a FT).
 * The best Final DR is an Original 2 (doubles: it cowers where the attack can, A7.9) or a 3 on the full column.
 */

/** The IFT result's grade: a PTC 1, a MC or NMC 3, a K/# 4, a KIA 5 (as `couldInflictNmc` grades them). */
const grade = (r: IftResult) => (r.kind === 'KIA' ? 5 : r.kind === 'K' ? 4 : r.kind === 'NMC' || r.kind === 'MC' ? 3 : r.kind === 'PTC' ? 1 : 0);
/** The modifier counted for a unit the firer cannot see or identify: a FT possessor's (A22.4). */
const UNSEEN_UNIT_DRM = -1;

/**
 * What the firer's side may know of an attack's targets: the units it sees, may identify and inspect (`units`, its own
 * among them), and whether a unit it cannot see or identify may be among them (`unseen`). An attack on a moving stack
 * reaches only the stack (A8.1), so a Location's possible hidden units count only for an attack on the Location.
 */
export function publicTargets(env: QueryEnv, attack: FireAttackCtx): { units: PieceId[]; unseen: boolean } {
  const side = attack.side;
  const enemy = otherSide(env.state, side);
  // Worked out once, and only where an enemy unit it sees is there to inspect (the query reads the whole board).
  let uninspected: ReadonlySet<PieceId> | undefined;
  const inspectable = (id: PieceId) => !(uninspected ??= env.query('view.uninspected', { viewer: side }, new Set<PieceId>())).has(id);
  let unseen = false;
  const units: PieceId[] = [];
  for (const id of attack.targets) {
    const p = env.state.pieces[id];
    if (!p || p.loc.kind !== 'hex') continue;
    if (p.side === side || (isVisibleTo(env, p, side) && isKnownTo(env, p, side) && inspectable(id))) units.push(id);
    // A unit under a "?" or beneath a stack top it may not inspect: there, but not to be told apart. A hidden unit is not
    // counted here, only through the Location's public possibility below, so its presence decides nothing.
    else if (!isHidden(p)) unseen = true;
  }
  if (!attack.moving && enemy) {
    const loc = attack.target;
    if (!locExists(env, loc) || czShownAt(env, loc, enemy).length > 0 || hiddenSpotAmong(env, enemy, [loc])) unseen = true;
    else if (isPillboxLoc(loc) && !pillboxKnownToSide(env, hexOfLoc(loc), side)) unseen = true;
  }
  return { units: units.sort(), unseen };
}

/** Whether a SW of the declaration could keep its ROF: none of the reasons that lose it whatever the DR (SK1 1.2.4, A7.25, A9.2). */
function rofPossible(env: QueryEnv, whole: FireAttackCtx, mode: DrNeededFire['mode']): boolean {
  return whole.parts.some((p) => {
    if (p.kind === 'inherent' || env.query('sw.rof', { sw: p.piece, user: p.firer }, 0) <= 0) return false;
    if (mode === 'fpf' || (mode === 'advancing' && !opportunityFirer(env, p.piece))) return false;
    return !isPinned(pieceOf(env, p.firer)) && !rofEndedByFinal(env, whole, mode, p);
  });
}

/** Whether the IFT DR of one Location's attack could have a result there (see the module comment). */
function attackYields(env: QueryEnv, item: DrNeededFire['attacks'][number], f: DrNeededFire): boolean {
  const tables = statics(env).tables;
  const { units, unseen } = publicTargets(env, item.attack);
  const attack: FireAttackCtx = { ...item.attack, targets: units };
  const drmRes = withoutSecrets(env.explain('fire.drm', { attack }, 0));
  const drm = drmRes.value;
  // The columns and Original DRs to try: a fixed column on a 2; else the FP's column on a 2 (cowered where it can) and on a 3.
  const fixed = item.column !== undefined;
  const fp = fixed ? 0 : attackFp(env, attack);
  const full = fixed ? item.column! : iftColumn(env, fp);
  const shift = fixed ? 0 : env.query('fire.cowerShift', { attack }, 0);
  const tries: { col: number | null; dr: number }[] = shift > 0 ? [{ col: iftColumn(env, fp, shift), dr: 2 }, { col: full, dr: 3 }] : [{ col: full, dr: 2 }];

  // A Cowering DR leaves less Residual FP than another (A8.2, A7.9): the DR decides how much.
  if (shift > 0 && full !== null && (f.mode === 'first' || f.mode === 'subsequentFirst') && env.query('fire.leavesResidual', { attack }, true)) {
    const outside = outsideDrm(drmRes, env.query('fire.residualOutside', { attack }, ['sk1.drm.hindrance', 'sk1.drm.cx', 'sk1.drm.leadership']));
    const bonus = env.query('fire.residualBonus', { target: attack.target, attack }, 0);
    const cowered = iftColumn(env, fp, shift);
    if (residualFpLeft(env, full, outside, bonus) !== (cowered === null ? 0 : residualFpLeft(env, cowered, outside, bonus))) return true;
  }

  // An ordnance hit's HE: an Original KIA may rubble a building, kindle a Flame or eliminate a pillbox (B24.11, B25.13, B30.92).
  if (f.he && full !== null && tables.ift(full, 2).kind === 'KIA' && (isBuildingLoc(env, attack.target) || burnable(env, attack.target) || isPillboxLoc(attack.target))) return true;

  // An ordnance hit on a Gun it sees: a Critical Hit destroys it, a KIA too, a K malfunctions it (C3.7, C11.4; SK4 6.7).
  if (attack.ordnance) {
    const enemy = otherSide(env.state, attack.side);
    const guns = Object.values(env.state.pieces).filter((p) => p.side === enemy && !!gun(env, p) && hexOf(env.state, p) === hexOfLoc(attack.target) && isVisibleTo(env, p, attack.side));
    if (guns.length && (attack.ordnance.ch || tries.some((t) => t.col !== null && grade(tables.ift(t.col, t.dr + drm)) >= 4))) return true;
  }

  const long = new Set(fixed ? [] : mgLongTargets(env, attack));
  for (const u of units) {
    if (env.query('fire.immune', { attack, unit: u }, false)) continue;
    const p = pieceOf(env, u);
    // A PTC is no result on a unit exempt from pin results, a Human Wave Unit (ASLRB A25.23).
    const needed = isBroken(p) || isPinned(p) || isHwActive(p) ? 3 : 1;
    const own = withoutSecrets(env.explain('fire.unitDrm', { attack, unit: u }, 0)).value;
    for (const t of tries) {
      const col = t.col !== null && long.has(u) ? areaFireColumn(env, attack, t.col, 'vsMgLong') : t.col;
      if (col !== null && grade(tables.ift(col, t.dr + drm + own)) >= needed) return true;
    }
  }
  if (unseen) {
    for (const t of tries) {
      // Area Fire against a "?" (A12.13), but not for Residual FP (A12.13 EXC) nor an ordnance hit.
      const col = t.col === null ? null : fixed || attack.ordnance ? t.col : areaFireColumn(env, { ...attack, targets: [] }, t.col);
      if (col !== null && grade(tables.ift(col, t.dr + drm + UNSEEN_UNIT_DRM)) >= 1) return true;
    }
  }
  return false;
}

/** Whether an IFT attack's DR could yield a game result other than a SAN, on what its firer's side may know (A14.1). */
export function fireDrYields(env: QueryEnv, f: DrNeededFire): boolean {
  // The FPF NMC of the units using it is taken on the Original DR (A8.31).
  if (f.mode === 'fpf') return true;
  const whole = f.whole;
  if (whole) {
    // A MOL in the attack: an Original coloured dr 6 breaks its thrower and may place a Flame, a 1 may place one (A22.6111).
    if (whole.parts.some((p) => p.kind === 'mol')) return true;
    // A weapon's Breakdown possibility (Q&A [K33] to A14.1), or its ROF.
    if (whole.parts.some((p) => p.kind !== 'inherent' && p.kind !== 'mol' && env.query('fire.breakdown', { attack: whole, sw: p.piece }, null) !== null)) return true;
    if (rofPossible(env, whole, f.mode)) return true;
    // An Original 12 by a MMC using its Inherent FP under Ammunition Shortage (A19.131).
    if (ammoShortage(env, whole.side) && whole.parts.some((p) => p.kind === 'inherent' && !!mmc(env, pieceOf(env, p.firer)))) return true;
  }
  return f.attacks.some((a) => attackYields(env, a, f));
}

export const aslDrNeededModule: RuleModule = {
  id: 'asl.drNeeded',
  ref: 'ASLRB A14.1',
  summary: 'A TH, MC, TC, IFT or Entrenching DR that can yield no game result other than a SAN is not made, judged on the firer\'s public information.',
  requires: ['sk1.fire'],
  install(r) {
    r.contribute({
      id: 'asl.drNeeded',
      query: 'dr.needed',
      ref: 'ASLRB A14.1',
      apply(v, c, env) {
        if (!v) return v;
        if (c.fire) return fireDrYields(env, c.fire);
        return c.yields ?? v;
      },
    });
  },
};
