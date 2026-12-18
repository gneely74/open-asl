import type { Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { OP, type OrdnanceFireFn } from '../sk2/ordnance';
import { personnelAt } from '../common/pieces';
import { locOf } from '../common/location';
import type { GunDef } from '../common/statics';
import { firedOwnFpThisPhase, leaderSwBar, type FireMode } from '../sk1/fire';
import { T, fireMarker, firedMarker, gun, isBroken, isGoodOrder, isPinned, setTags, smc } from '../sk1/status';
import { swHeldBy } from '../common/pieces';
import { isHeroLike } from './heatOfBattle';

/**
 * SMC and crew-served weapons (ASLRB A21.13, A4.43, C9.2, C10.111):
 *
 * - A4.43: "All SW/Gun counters belong to the first Personnel unit stacked beneath them": a SMC may Recover, take in transfer
 *   and possess a Gun (`'gun.smcMans'`, which the Recovery and transfer checks ask). A lone enemy SMC Recovering a Gun so
 *   captures it (A26.222, `asl/victory.ts`). The Starter Kit keeps "Only a MMC may possess a Gun" (SK4 1.2.6).
 * - A21.13: "Two or more SMC may fire a crew-served weapon as a non-qualified MMC": the SMC possessing it names a second
 *   unbroken SMC of his Location (`OrdnanceShot.helper`) who has used no SW and directed no fire this phase; the shot takes the
 *   Non-Qualified Use penalties of A21.11-.12 (red TH#, +2 To Hit, B# -2, ROF -1), doubled for a Gun captured from the enemy
 *   ("Non-qualified enemy MMC may use these special weapons by doubling these penalties"). Both SMC have used a SW this phase
 *   (the helper as one who helps fire a MG: `mgHelped`, `firedSw`). Neither's leadership modifies the shot: a leader never
 *   directs a Gun (A7.531), and each is part of the firing unit. A pinned second SMC brings the pinned firer's +2 (C5 Case
 *   2), as a pinned possessor does.
 * - A21.13 with C2.29: the pair fires the Gun's IFE too. C2.29 sets no crew condition on IFE; the shot is one attack on the
 *   IFT (no multi-unit Fire Group, no Cowering, no leader directs it), the second SMC named on the attack as the one helping
 *   fire a SMC's MG is (`FireDeclaration.mgHelpers`, `'fire.gunHelperIllegal'`), and so using a SW. The penalties that reach
 *   an IFT shot apply: B# lowered by two, Multiple ROF one less on top of the IFE's own one ("cumulative with all other ROF
 *   reductions"). A21.12's +2 is "to all To Hit attempts": IFE has none, so it is not added to the IFT DR (for any
 *   non-qualified user of IFE, a MMC too).
 * - A21.13: "a lone SMC may fire a crew-served weapon only if heroic (15.23)": the hero rules (`asl/heroes.ts`) fire it; any
 *   other lone SMC is refused with that reason.
 * - A21.13 EXC: "a lone SMC may fire a mortar ≤ 82mm as if it were a light mortar; C9.2". Reading: "as if it were a light
 *   mortar" brings C9.2's light mortar rules: "As a SW, a light mortar has no CA and thus does not have to suffer To Hit DRM
 *   for fire outside its CA", "with ... normal leadership To Hit modification", and "Should a lone SMC fire a light mortar, it
 *   loses its Multiple ROF". So no Non-Qualified Use penalty, no Covered Arc, a leader of his Location may direct it, ROF 0.
 *   A mortar captured from the enemy keeps the captured penalties (A21.11-.12 read the weapon). A lone SMC is one firing it
 *   without a second SMC: with one named the mortar is fired as a crew-served weapon by two SMC. A hero firing such a mortar
 *   alone fires it this way too (the EXC names any lone SMC, and it spares him the Non-Qualified Use penalties).
 * - A heroic lone SMC with a mortar ≤ 82mm has both ways (A15.23 and the A21.13 EXC): as a hero, a crew-served weapon "as
 *   if ... captured and being fired by an enemy crew" (Non-Qualified Use penalties, its Covered Arc, Multiple ROF less one,
 *   no leader directs it), or as a light mortar; the shot names the hero way (`OrdnanceShot.asHero`, `'ordnance.heroChoice'`).
 * - A shot that keeps its ROF, or is followed by Intensive Fire, is fired again by the same two SMC: the second SMC has used
 *   one SW this phase, this Gun (SK1 4.0), and fires it again (`gunHelped`: the Gun he helped fire, off as the phase ends).
 *   The kept ROF is the Gun's less the Non-Qualified Use penalty (A21.11).
 * - C5.6: "Intensive Fire is available only to Guns (not SW)". A mortar a lone SMC fired as a light mortar was fired as a SW
 *   (A21.13 EXC, C9.2), so for as long as the fire counter of that shot stands it is not fired again as a Gun: the hero's way
 *   (`asHero`), Intensive Fire or not, is refused. The weapon carries `firedLight` (`FIRED_LIGHT`) from that shot until it no
 *   longer bears a fire counter (looked at as each phase ends).
 * - C10.111: "it takes five SMC to equal a crew" to push a Gun: a SMC possessing a Gun does not push it alone (the
 *   manhandling rules' "A Gun is manhandled by a MMC"); pushing by five SMC is not built.
 */

export const SMC_LONE = 'A lone SMC fires a crew-served weapon only if heroic (ASLRB A21.13)';
export const SMC_NAME_HELPER = 'Name the second SMC who fires it with him: two or more SMC fire a crew-served weapon as a non-qualified MMC (ASLRB A21.13)';

/** A Gun that needs a crew to fire with full effect (A21.13 "crew-served"): not a Light Mortar or LATW, not a vehicle's weapon. */
export function crewServedGun(env: QueryEnv, p: Piece | undefined): GunDef | null {
  const d = p ? gun(env, p) : null;
  return d && !d.light && !d.vehicle && !d.maMg && !d.latw ? d : null;
}

/** A21.13 EXC: a mortar ≤ 82mm, which a lone SMC may fire as if it were a light mortar. */
export const smallMortar = (d: GunDef): boolean => d.type === 'MTR' && d.caliber <= 82;

/** The SMC possessing crew-served Gun `weapon`, if a SMC does. */
export function smcGunHolder(env: QueryEnv, weapon: PieceId): Piece | undefined {
  const g = env.state.pieces[weapon];
  if (!g || g.loc.kind !== 'held' || !crewServedGun(env, g)) return undefined;
  const h = env.state.pieces[g.loc.by];
  return h && smc(env, h) ? h : undefined;
}

/**
 * Whether the SMC possessing `weapon` fires it as if it were a light mortar: a mortar ≤ 82mm, no second SMC named, and not
 * fired by a hero as a hero (`asHero`, A15.23).
 */
export function asLightMortar(env: QueryEnv, weapon: PieceId, helper?: PieceId, asHero?: boolean): boolean {
  if (helper !== undefined || asHero || !smcGunHolder(env, weapon)) return false;
  return smallMortar(gun(env, env.state.pieces[weapon]!)!);
}

/** Whether the SMC possessing `weapon` may fire it as a hero instead of as a light mortar: a heroic SMC, a mortar ≤ 82mm (A15.23). */
export function heroChoice(env: QueryEnv, weapon: PieceId): boolean {
  const holder = smcGunHolder(env, weapon);
  return !!holder && isHeroLike(env, holder) && smallMortar(gun(env, env.state.pieces[weapon]!)!);
}

/** A mortar fired by a lone SMC as a light mortar, a SW (A21.13 EXC, C9.2), while that shot's fire counter stands. */
export const FIRED_LIGHT = 'firedLight';

export const FIRED_LIGHT_WHY = 'Fired as a light mortar it is a SW, not a Gun: no Intensive Fire, and no shot as a hero, until its fire counter comes off (ASLRB C5.6, A21.13, C9.2)';

/** Why the hero possessing mortar `weapon` may not fire it as a hero now (A15.23, C5.6), or null. */
export function heroWayIllegal(env: QueryEnv, weapon: PieceId): string | null {
  return env.state.pieces[weapon]?.tags[FIRED_LIGHT] === true ? FIRED_LIGHT_WHY : null;
}

/** The crew-served Gun a second SMC fired with its possessor this phase (A21.13); off as the phase ends. */
export const GUN_HELPED = 'gunHelped';

/**
 * Why SMC `helper` may not fire crew-served Gun `weapon` with the SMC possessing it (A21.13), or null: another friendly SMC of
 * the same Location, in Good Order, who has used no SW and directed no fire this phase (SK1 4.0; A7.531, A9.12), and, a hero,
 * has not fired his own inherent FP in it (A15.23).
 */
export function smcGunHelperIllegal(env: QueryEnv, weapon: PieceId, helper: PieceId, mode: FireMode, side: SideId): string | null {
  const holder = smcGunHolder(env, weapon);
  if (!holder) return 'Only a crew-served weapon possessed by a SMC is fired by two SMC (ASLRB A21.13)';
  const h = env.state.pieces[helper];
  if (!h || h.side !== side || !smc(env, h) || h.id === holder.id) return `${helper} is not another friendly SMC`;
  if (locOf(env.state, h) !== locOf(env.state, holder)) return `${helper} is not in the Location of ${holder.id} (ASLRB A21.13)`;
  if (isBroken(h) || !isGoodOrder(env, h)) return `${helper} is not in Good Order`;
  // The one SW he used this phase may be this Gun, fired with its possessor: he fires it again (its kept ROF, Intensive Fire).
  const same = h.tags[GUN_HELPED] === weapon;
  if ((!same && (h.tags[T.mgHelped] || h.tags[T.firedSw] === true)) || h.tags[T.swDestroyed] !== undefined || swHeldBy(env.state, h.id).some((w) => firedMarker(w) || w.tags[T.rofFired] !== undefined))
    return `${helper} has already used a SW this phase (SK1 4.0)`;
  if (isHeroLike(env, h) && firedOwnFpThisPhase(env, h.id)) return `${helper} fired his own inherent FP this phase (ASLRB A15.23)`;
  return leaderSwBar(env, h, mode);
}

/** The SMC who may fire `weapon` with its SMC possessor now (A21.13), in id order. */
export function smcGunHelpers(env: QueryEnv, weapon: PieceId, mode: FireMode, side: SideId): PieceId[] {
  const holder = smcGunHolder(env, weapon);
  const loc = holder ? locOf(env.state, holder) : undefined;
  if (!holder || !loc) return [];
  return personnelAt(env, loc, side)
    .filter((p) => p.id !== holder.id && smc(env, p) && !smcGunHelperIllegal(env, weapon, p.id, mode, side))
    .map((p) => p.id)
    .sort();
}

/** The other SMC of the possessor's Location, eligible or not (for the reason a lone SMC is refused). */
function otherSmc(env: QueryEnv, holder: Piece, side: SideId): PieceId[] {
  const loc = locOf(env.state, holder);
  return loc ? personnelAt(env, loc, side).filter((p) => p.id !== holder.id && smc(env, p)).map((p) => p.id).sort() : [];
}

/**
 * Why the SMC possessing crew-served Gun `weapon` may not fire it at all in `mode` (A21.13), or null: a hero may (A15.23), a
 * mortar ≤ 82mm may be fired alone as a light mortar, and any other Gun needs a second SMC who may fire it with him.
 */
export function smcGunWeaponIllegal(env: QueryEnv, weapon: PieceId, mode: FireMode, side: SideId): string | null {
  const holder = smcGunHolder(env, weapon);
  if (!holder) return null;
  if (isHeroLike(env, holder) || smallMortar(gun(env, env.state.pieces[weapon]!)!)) return null;
  if (smcGunHelpers(env, weapon, mode, side).length) return null;
  const others = otherSmc(env, holder, side);
  const why = others.length ? smcGunHelperIllegal(env, weapon, others[0]!, mode, side) : null;
  return why ? `${SMC_LONE}; ${why}` : SMC_LONE;
}

/** Why a shot by the SMC possessing crew-served Gun `shot.weapon` is illegal under A21.13, or null. */
export function smcGunShotIllegal(env: QueryEnv, shot: { weapon: PieceId; helper?: PieceId; director?: PieceId; targetType: string; asHero?: true }, mode: FireMode, side: SideId): string | null {
  const holder = smcGunHolder(env, shot.weapon);
  if (!holder) return null;
  if (shot.asHero) {
    const fired = heroWayIllegal(env, shot.weapon);
    if (fired) return fired;
    if (shot.helper !== undefined) return 'Fired by two SMC it is fired as a non-qualified MMC, not by a hero alone (ASLRB A21.13)';
    if (shot.director !== undefined) return 'A hero fires it as a crew would: no leader directs a Gun (ASLRB A7.531, A15.23)';
  }
  if (shot.helper !== undefined) {
    const why = smcGunHelperIllegal(env, shot.weapon, shot.helper, mode, side);
    if (why) return why;
    if (shot.director !== undefined) return 'A crew-served weapon fired by two SMC takes no leadership DRM: a leader never directs a Gun, and both SMC are its firers (ASLRB A7.531, A21.13)';
    return null;
  }
  if (isHeroLike(env, holder) || smallMortar(gun(env, env.state.pieces[shot.weapon]!)!)) return null;
  return smcGunHelpers(env, shot.weapon, mode, side).length ? SMC_NAME_HELPER : smcGunWeaponIllegal(env, shot.weapon, mode, side);
}

export const aslSmcGunsModule: RuleModule = {
  id: 'asl.smcGuns',
  ref: 'ASLRB A21.13, A4.43, C9.2',
  summary: 'SMC and crew-served weapons: a SMC possesses and Recovers a Gun; two SMC fire one as a non-qualified MMC; a lone SMC only if heroic, or a mortar ≤ 82mm as a light mortar with no Multiple ROF.',
  install(r) {
    // A4.43: any Personnel unit possesses a Gun; whether he may fire it is A21.13's question, below.
    r.contribute({ id: 'asl.smcGuns.possess', query: 'gun.smcMans', ref: 'ASLRB A4.43', apply: (v, { gun: g, unit }, env) => v || (!!env.state.pieces[unit] && !!smc(env, env.state.pieces[unit]!) && !!crewServedGun(env, env.state.pieces[g])) });
    r.contribute({ id: 'asl.smcGuns.twoSmc', query: 'ordnance.twoSmc', ref: 'ASLRB A21.13', apply: (v, { weapon }, env) => v || !!smcGunHolder(env, weapon) });
    r.contribute({ id: 'asl.smcGuns.asLight', query: 'ordnance.asLightMortar', ref: 'ASLRB A21.13, C9.2', apply: (v, { weapon, helper, asHero }, env) => v || asLightMortar(env, weapon, helper, asHero) });
    // C2.29 sets no crew condition on IFE: the second SMC fires it with the possessor on the IFT, named on the attack as one
    // who helps fire a SMC's MG is, and so uses a SW (A21.13; SK1 4.0).
    r.contribute({ id: 'asl.smcGuns.ifeHelper', query: 'fire.gunHelperIllegal', ref: 'ASLRB A21.13, C2.29', apply: (v, { weapon, helper, mode, side }, env) => (smcGunHolder(env, weapon) ? smcGunHelperIllegal(env, weapon, helper, mode, side) : v) });
    // A21.12's +2 is "to all To Hit attempts (Case H)"; IFE "is used directly on the IFT in lieu of using the normal TH
    // procedure" (C2.29), so it has no DR to apply to: a non-qualified IFE shot takes the B# and ROF penalties only.
    r.suppress<'fire.drm'>({ id: 'asl.smcGuns.noIfeToHitPenalty', query: 'fire.drm', target: 'sk2.drm.ife-non-qualified', ref: 'ASLRB A21.12, C2.29' });
    r.contribute({ id: 'asl.smcGuns.heroChoice', query: 'ordnance.heroChoice', ref: 'ASLRB A15.23, A21.13', apply: (v, { weapon }, env) => v || heroChoice(env, weapon) });
    // The second SMC may fire the same Gun again with its possessor this phase (a kept ROF, Intensive Fire; SK1 4.0).
    r.procedure<OrdnanceFireFn>(OP.fire, (next) => (ctx, shot, mode, opts) => {
      const pair = shot.helper !== undefined && !!smcGunHolder(ctx, shot.weapon);
      const light = asLightMortar(ctx, shot.weapon, shot.helper, shot.asHero);
      const out = next!(ctx, shot, mode, opts);
      // C5.6: fired as a SW, it has no Gun's Intensive Fire while this shot's fire counter stands.
      if (light && ctx.state.pieces[shot.weapon] && ctx.state.pieces[shot.weapon]!.tags[FIRED_LIGHT] !== true) setTags(ctx, shot.weapon, { [FIRED_LIGHT]: true });
      if (pair && ctx.state.pieces[shot.helper!] && ctx.state.pieces[shot.helper!]!.tags[GUN_HELPED] !== shot.weapon) setTags(ctx, shot.helper!, { [GUN_HELPED]: shot.weapon });
      return out;
    });
    r.on<{ phase: string }>({
      id: 'asl.smcGuns.helpedPhaseEnd',
      event: 'turn.phaseEnded',
      handler(ctx) {
        for (const p of Object.values(ctx.state.pieces).sort((a, b) => (a.id < b.id ? -1 : 1))) if (p.tags[GUN_HELPED] !== undefined) setTags(ctx, p.id, { [GUN_HELPED]: null });
      },
    });
    // The light-mortar shot's mark comes off with its fire counter (Prep Fire at the AFPh's end, First/Final Fire at the DFPh's).
    r.on<{ phase: string }>({
      id: 'asl.smcGuns.firedLightClear',
      event: 'turn.phaseEnded',
      handler(ctx) {
        for (const p of Object.values(ctx.state.pieces).sort((a, b) => (a.id < b.id ? -1 : 1))) if (p.tags[FIRED_LIGHT] !== undefined && !fireMarker(p)) setTags(ctx, p.id, { [FIRED_LIGHT]: null });
      },
    });
    // C9.2: a light mortar is fired "with ... normal leadership To Hit modification" (never by the leader firing it).
    r.contribute({ id: 'asl.smcGuns.leaderDirects', query: 'ordnance.leaderDirects', ref: 'ASLRB A21.13, C9.2', apply: (v, { weapon }, env) => v || asLightMortar(env, weapon) });
    r.contribute({ id: 'asl.smcGuns.weaponIllegal', query: 'ordnance.weaponIllegal', ref: 'ASLRB A21.13', apply: (v, { weapon, mode, side }, env) => v ?? smcGunWeaponIllegal(env, weapon, mode, side) });
    // Who may fire the Gun is asked before anything about the shot, so a lone SMC hears A21.13's reason first.
    r.contribute({ id: 'asl.smcGuns.illegal', query: 'ordnance.illegal', ref: 'ASLRB A21.13', apply: (v, { shot, mode, side }, env) => (env.state.pieces[shot.weapon]?.side === side ? smcGunShotIllegal(env, shot, mode, side) : null) ?? v });
    // A Gun's Covered Arc is turned outside a shot by those who may fire it (SK4 3.2.4): two SMC, or a hero, never a lone SMC.
    r.contribute({
      id: 'asl.smcGuns.ca',
      query: 'gun.canChangeCa',
      ref: 'ASLRB A21.13',
      apply(v, { gun: g }, env) {
        if (v) return v;
        const holder = smcGunHolder(env, g);
        if (!holder || isHeroLike(env, holder)) return null;
        return otherSmc(env, holder, holder.side).some((o) => { const p = env.state.pieces[o]!; return isGoodOrder(env, p) && !isPinned(p); }) ? null : SMC_LONE;
      },
    });
    // C5 Case 2: the second SMC is one of the firers; pinned, he brings the pinned firer's +2 (once, beside a pinned possessor).
    r.contribute({
      id: 'asl.smcGuns.pinnedHelper',
      query: 'ordnance.thDrm',
      ref: 'ASLRB A21.13, C5 Case 2',
      label: '+2 pinned firer (the second SMC)',
      when: (sc, env) => sc.shot.helper !== undefined && !!env.state.pieces[sc.shot.helper] && isPinned(env.state.pieces[sc.shot.helper]!) && !isPinned(env.state.pieces[sc.firer]!) && !!smcGunHolder(env, sc.weapon),
      apply: (v) => v + 2,
    });
  },
};
