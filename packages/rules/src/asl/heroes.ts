import type { Ctx, PieceId, RuleModule } from '@asl/engine';
import { freshId } from './freshId';
import { Layer } from '@asl/engine';
import { defOf, statics } from '../common/pieces';
import type { SmcDef } from '../common/statics';
import { FP, firedOwnFpThisPhase, type FireAttackCtx, type FireDeclaration, type FireResolvedFn } from '../sk1/fire';
import { OP, type OrdnanceFireFn } from '../sk2/ordnance';
import { coveredArc } from '../sk2/status';
import { swHeldBy } from '../common/pieces';
import { locOf } from '../common/location';
import { P as MP, eliminate, type CasualtyFn, type FailMcFn, type UnitFn } from '../sk1/morale';
import { moveState } from '../sk1/moveState';
import { doubleTiming, type MoveState } from '../sk1/movement';
import { T, gun, isBroken, mmc, pieceOf, setTags, smc, sw, wounds } from '../sk1/status';
import { FANATIC, isFanatic } from './fanatic';
import { DISRUPTED } from './disruption';
import { HEROIC, HOB_EFFECT, isHeroDef, isHeroLike, isHeroic, type HobEffectFn, type HobEvent } from './heatOfBattle';
import { ccLeadership } from '../sk1/closeCombat';

/**
 * Heroes (ASLRB A15.2, A15.21, A15.23, A15.24, A17.1).
 *
 * - Creation (A15.21): a Final Heat of Battle DR ≤ 6. A MMC creates a hero of its nationality (SS a German one, A25.11) in
 *   its Location, "not affected in any way"; the hero "shares the MMC's fire/movement status at the time of creation" (its
 *   fire marker, TI, CX: Q&A to A4.5 & A15.21; moving with it, with the SMC's MF less those the MMC spent), not its pin
 *   (Q&A to A15.2), Fanatic when the MMC already was (A10.8; not when the same DR's Battle Hardening makes it so, Q&A to
 *   A15.21 & A18.2), placed as a created leader is (`rally.createdLeaderAt`: none where he would overstack a pillbox, Q&A
 *   to A5.5). A leader "becomes heroic", "automatically rallies and retains his leadership modifier and all leader
 *   capabilities (as well as any higher morale rating; a 10-2 or 10-3 leader would be considered a 1-4-10 hero; 1-3-9 if
 *   wounded)", marked with the generic Hero counter (the `heroic` tag).
 * - A15.2: a hero never breaks (A1.4: no broken side); failing a MC he is wounded (the counter flipped to 1-3-8, A17.1) with
 *   a Wound Severity dr; a wounded hero failing one is eliminated (Q&A to A15.2 & A17.11); an Original 12 wounds him with +1
 *   to the dr "as if already wounded" (A10.31), and a wounded hero is eliminated by it (Q&A to A7.302, A10.31, A15.2 &
 *   A17.); no Cowering, no pins [EXC: Minimum Move, Wounds, PF checks]; "A hero's current printed Morale Level is never
 *   lowered by any cause"; no Heat of Battle (A15.1), ELR Replacement (A19.11) or Disruption.
 * - A hero is no leader: no leadership, no direction (Q&A to A7.531 & A15.24), no rally of others, no Leader Loss check when
 *   he is eliminated (A15.21: only "should a heroic leader be eliminated, he can still be the cause of a LLMC"), not the
 *   leader that keeps a Green unit from being Inexperienced (A19.3). He is Stealthy (A11.17), a FG link even alone (A7.5),
 *   worth no CVP (A26.211: "only for exit VP purposes in a Seaborne Evacuation").
 * - His DRM (A15.24): -1 to the IFT/CC DR of any FG he is part of while firing at Normal Range, not contingent on the
 *   Location, cumulative with leadership and other heroes; NA for FT/DC (A22.2) and Fire Lanes (A9.22). A heroic leader
 *   "may not combine his heroic DRM with his leadership DRM": he directs, or he fires.
 * - Weapons (A15.23, Support Weapons Chart note D): a MG at full FP with +1 to the DR, negated by the heroic -1.
 * - A15.23 "A hero forfeits his own inherent FP during any phase in which he uses a SW": his SW use of the phase (an IFT
 *   attack, helping fire a MG, an ordnance shot, a PF check) is the `heroSw` tag, off as the phase ends; his inherent FP of
 *   the phase is in the fire log (`firedOwnFpThisPhase`). A Gun he fires "as if ... fired by an enemy crew" forfeits it
 *   as a crew's weapon does (A7.35).
 * - A15.23 Guns: he mans a Gun that needs a crew "as if it were captured and being fired by an enemy crew (21.11 & 21.12),
 *   but his heroic DRM does not apply": the Non-Qualified Use penalties (A21.13: red TH#, +2 To Hit, ROF -1, B# -2), and
 *   doubled for a Gun captured from the enemy (Q&A [K33] to A15.23 & A21.11). A Gun > 82mm "may fire only once per Game
 *   Turn and only during the MPh/DFPh" (the `heroGun` tag on the Gun holds the Game Turn it fired). "A hero cannot change
 *   the CA of a NT weapon [EXC: if its M# (C2.27) is ≥ 9]".
 */

export const HERO_CREATED_EVENT = 'asl.hob.hero';
export const HEROIC_EVENT = 'asl.hob.heroic';
export interface HeroCreatedEvent {
  hero: PieceId | null;
  from: PieceId;
  defId: string | null;
  why?: string;
}

/** The hero counter of a MMC's nationality (SS: German, A25.11). */
const heroDefOf = (ctx: Ctx, unit: PieceId): string | null => {
  const nat = defOf(ctx, pieceOf(ctx, unit)).nationality;
  const id = `${nat}.hero`;
  return statics(ctx).counters[id] ? id : null;
};

/** A15.21: hero creation by `unit` (a MMC creates one; a leader becomes heroic). */
export function createHero(ctx: Ctx, unit: PieceId, ev: HobEvent) {
  const p = pieceOf(ctx, unit);
  if (smc(ctx, p)) {
    // Rallied, unpinned (A7.8 "becomes-heroic"), never Disrupted: his hero side has no broken side (A1.4).
    setTags(ctx, unit, { [HEROIC]: true, [T.broken]: null, [T.dm]: null, [T.pinned]: null, [DISRUPTED]: null });
    ctx.emit(HEROIC_EVENT, { unit });
    return;
  }
  if (!mmc(ctx, p)) return;
  const defId = heroDefOf(ctx, unit);
  const at = defId ? ctx.query('rally.createdLeaderAt', { unit }, { loc: { ...p.loc } }) : null;
  if (!defId || !at || !('loc' in at)) {
    ctx.emit(HERO_CREATED_EVENT, { hero: null, from: unit, defId, ...(at && 'why' in at ? { why: at.why.replace('leader', 'hero') } : {}) } satisfies HeroCreatedEvent);
    return;
  }
  const id = freshId(ctx, `${unit}.H`);
  // Its fire/movement status: the fire marker, TI, CX, the moved and Bounding Fire marks; Fanatic only if already so
  // before this DR's Battle Hardening (applied after this).
  const keep = [T.fire, T.cx, T.moved, 'ti', 'bff', 'opp'];
  const tags = Object.fromEntries(keep.filter((k) => p.tags[k] !== undefined).map((k) => [k, p.tags[k]!]));
  if (isFanatic(p)) tags[FANATIC] = true;
  ctx.emit('piece.created', { piece: { id, defId, side: p.side, loc: at.loc, tags: { ...tags, [T.stackedOn]: unit } } });
  ctx.emit(HERO_CREATED_EVENT, { hero: id, from: unit, defId } satisfies HeroCreatedEvent);
  // Created while its MMC moves: he moves with it, the SMC's MF less what the MMC spent (Q&A to A4.5 & A15.21: 8 - 3 = 5).
  const ms = ctx.state.phase === 'MPh' ? moveState(ctx) : undefined;
  if (ms && ms.units.includes(unit)) {
    const full = ms as unknown as MoveState;
    const allowance = doubleTiming(full, unit) ? 8 : 6;
    ctx.emit('sk1.move.state', { state: { ...full, units: [...full.units, id], allowance: { ...full.allowance, [id]: allowance }, spent: { ...full.spent, [id]: full.spent[unit] ?? 0 } } });
  }
  void ev;
}

/** A hero's Morale Level: his counter's (9, 8 wounded), a heroic leader's at least 9 (8 wounded), never lowered (A15.2, A15.21). */
const heroFloor = (env: Parameters<typeof isHeroLike>[0], unit: PieceId): number | null => {
  const p = env.state.pieces[unit];
  if (!p || !isHeroLike(env, p)) return null;
  const printed = (defOf(env, p) as SmcDef).morale;
  const face = isHeroDef(env, p) ? printed : Math.max(9, printed);
  return wounds(p) > 0 ? face - 1 : face;
};

/** Whether a hero is part of a fire attack, and so gives it his -1 (A15.24): firing his inherent FP or a weapon in range. */
export function heroesInAttack(env: Parameters<typeof isHeroLike>[0], a: FireAttackCtx): PieceId[] {
  if (a.parts.some((p) => p.kind === 'sw' && ['FT', 'DC'].includes((defOf(env, pieceOf(env, p.piece)) as { type?: string }).type ?? ''))) return [];
  const out = new Set<PieceId>();
  for (const part of a.parts) {
    const f = env.state.pieces[part.firer];
    if (!f || !isHeroLike(env, f) || (a.directors ?? []).includes(f.id)) continue;
    if (part.kind === 'ordnance') continue;
    // A15.23: a Gun he fires (its IFE too) takes no heroic DRM.
    if (part.kind === 'sw' && env.state.pieces[part.piece] && gun(env, env.state.pieces[part.piece]!)) continue;
    if (part.dist <= part.range) out.add(f.id);
  }
  return [...out].sort();
}

/** The heroic DRM count of a CC attack: each hero, and each heroic leader the attack names (`heroic`). */
function ccHeroes(env: Parameters<typeof isHeroLike>[0], attackers: PieceId[], heroic?: PieceId[]): number {
  return attackers.filter((a) => {
    const p = env.state.pieces[a];
    return !!p && p.tags[T.pinned] !== true && (isHeroDef(env, p) || (isHeroic(p) && !!heroic?.includes(a)));
  }).length;
}

/** MG fired by a hero with no second SMC helping (A15.23, SW Chart note D: +1). */
function heroMgParts(env: Parameters<typeof isHeroLike>[0], a: FireAttackCtx): number {
  return a.parts.filter((p) => p.kind === 'sw' && ['LMG', 'MMG', 'HMG'].includes(sw(env, pieceOf(env, p.piece))?.type ?? '') && !!env.state.pieces[p.firer] && isHeroLike(env, env.state.pieces[p.firer]!) && !a.mgHelpers?.[p.piece]).length;
}

/** A15.23: the hero used a SW this phase (any weapon he fired, helped fire or took a PF check for); off as the phase ends. */
export const HERO_SW = 'heroSw';
/** A15.23: the Game Turn a hero fired this Gun > 82mm (once per Game Turn); keyed by the turn, so it expires by itself. */
export const HERO_GUN = 'heroGun';
const FORFEIT = 'A hero forfeits his own inherent FP during any phase in which he uses a SW (ASLRB A15.23)';
const SPENT = 'A hero who fired his own inherent FP this phase may not use a SW in it (ASLRB A15.23)';

const heroAt = (env: Parameters<typeof isHeroLike>[0], id: PieceId | undefined) => {
  const p = id ? env.state.pieces[id] : undefined;
  return p && isHeroLike(env, p) ? p : undefined;
};
/** The holder of a held weapon. */
const holderOf = (env: Parameters<typeof isHeroLike>[0], weapon: PieceId): PieceId | undefined => {
  const w = env.state.pieces[weapon];
  return w?.loc.kind === 'held' ? w.loc.by : undefined;
};

/** A15.23: why this IFT declaration both uses a hero's SW and fires his inherent FP in one phase, or null. */
function heroForfeitIllegal(env: Parameters<typeof isHeroLike>[0], decl: FireDeclaration): string | null {
  const swUsers = new Set<PieceId>([...decl.sw.map((w) => holderOf(env, w)).filter((h): h is PieceId => !!h), ...Object.values(decl.mgHelpers ?? {})]);
  for (const id of decl.units) {
    const h = heroAt(env, id);
    if (h && (swUsers.has(id) || h.tags[HERO_SW] === true)) return FORFEIT;
  }
  for (const id of swUsers) if (heroAt(env, id) && !decl.units.includes(id) && firedOwnFpThisPhase(env, id)) return SPENT;
  return null;
}

/** The Gun a hero mans as a crew would (A15.23, A21.13): one that needs a crew, not a SW-like Light Mortar or LATW. */
const heroGun = (env: Parameters<typeof isHeroLike>[0], weapon: PieceId) => {
  const w = env.state.pieces[weapon];
  const d = w ? gun(env, w) : null;
  return d && !d.light && !d.vehicle && !d.maMg && !d.latw ? d : null;
};

/** A15.23: why the hero holding `weapon` may not fire it at all now, whatever the target, or null. */
function heroWeaponIllegal(env: Parameters<typeof isHeroLike>[0], weapon: PieceId): string | null {
  const h = heroAt(env, holderOf(env, weapon));
  if (!h) return null;
  if (firedOwnFpThisPhase(env, h.id)) return SPENT;
  const d = heroGun(env, weapon);
  if (d && d.caliber > 82) {
    if (env.state.phase !== 'MPh' && env.state.phase !== 'DFPh') return 'A hero fires a Gun > 82mm only during the MPh or DFPh (ASLRB A15.23)';
    if (env.state.pieces[weapon]!.tags[HERO_GUN] === env.state.turn) return 'A hero fires a Gun > 82mm only once per Game Turn (ASLRB A15.23)';
  }
  return null;
}

/** A15.23: "A hero cannot change the CA of a NT weapon [EXC: if its M# (C2.27) is ≥ 9]". */
function heroCaIllegal(env: Parameters<typeof isHeroLike>[0], weapon: PieceId): string | null {
  const d = heroGun(env, weapon);
  if (!d || !heroAt(env, holderOf(env, weapon)) || d.mount !== 'NT' || d.m >= 9) return null;
  return 'A hero cannot change the Covered Arc of a NT Gun unless its M# is 9 or more (ASLRB A15.23)';
}

/** Records a hero's SW use of the phase (A15.23). */
function markHeroSw(ctx: Ctx, id: PieceId | undefined) {
  const h = heroAt(ctx, id);
  if (h && h.tags[HERO_SW] !== true) setTags(ctx, h.id, { [HERO_SW]: true });
}

export const aslHeroesModule: RuleModule = {
  id: 'asl.heroes',
  ref: 'ASLRB A15.2, A15.21, A15.23, A15.24, A17.1',
  summary: 'Heroes and heroic leaders: creation, never broken, wounds, Morale, Stealth, the heroic -1 DRM.',
  requires: ['asl.heatOfBattle', 'sk1.morale', 'sk1.fire'],
  install(r) {
    r.event<HeroCreatedEvent>({ type: HERO_CREATED_EVENT, apply() {} });
    r.event<{ unit: PieceId }>({ type: HEROIC_EVENT, apply() {} });
    r.procedure<HobEffectFn>(HOB_EFFECT, (next) => (ctx, unit, result, ev) => {
      if (result === 'hero') return createHero(ctx, unit, ev);
      next!(ctx, unit, result, ev);
    });
    // A15.2, A15.21: never lowered; a heroic leader is at least the hero's 9.
    r.contribute({ id: 'asl.hero.morale', query: 'unit.morale', ref: 'ASLRB A15.2, A15.21', layer: Layer.Clamp - 10, apply: (v, { unit }, env) => Math.max(v, heroFloor(env, unit) ?? v) });
    // A hero has no leadership; a wound lowers a leader's "(not his heroic DRM)" (A17.3).
    r.contribute({ id: 'asl.hero.leadership', query: 'unit.leadership', ref: 'ASLRB A15.2', layer: Layer.Clamp, when: ({ unit }, env) => !!env.state.pieces[unit] && isHeroDef(env, env.state.pieces[unit]!), apply: () => 0 });
    // Failing a MC: wounded, and a wounded hero eliminated (A15.2, Q&A to A15.2 & A17.11).
    r.procedure<FailMcFn>(MP.failMc, (next) => (ctx, unit, failedBy, reason) => {
      const p = pieceOf(ctx, unit);
      if (!isHeroLike(ctx, p)) return next!(ctx, unit, failedBy, reason);
      if (wounds(p) > 0) return eliminate(ctx, unit, `${reason}: a wounded hero fails a MC (ASLRB A15.2)`);
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, `${reason}: the hero is wounded (ASLRB A15.2)`);
    });
    // Never broken (A1.4): a Casualty MC's break does nothing; its Casualty Reduction wounds him with +1 "as if already
    // wounded" (A10.31), and eliminates a wounded one (Q&A to A7.302, A10.31, A15.2 & A17.).
    r.procedure<UnitFn>(MP.breakUnit, (next) => (ctx, unit, reason) => {
      if (!isHeroLike(ctx, pieceOf(ctx, unit))) return next!(ctx, unit, reason);
      // A Casualty MC's own Casualty Reduction follows; anything else that would break him (a KIA's other targets) is
      // Casualty Reduction instead (A7.301: units "which cannot be broken (e.g., berserk/heroic ...) suffer Casualty
      // Reduction instead").
      if (reason !== 'casualtyMc') ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, 'a hero cannot be broken: Casualty Reduction (ASLRB A7.301)');
    });
    r.procedure<CasualtyFn>(MP.casualtyReduce, (next) => (ctx, unit, reason) => {
      const p = pieceOf(ctx, unit);
      if (!isHeroLike(ctx, p)) return next!(ctx, unit, reason);
      if (wounds(p) > 0) {
        eliminate(ctx, unit, `${reason}: a wounded hero (ASLRB A15.2)`);
        return 'eliminated';
      }
      if (!/original 12/.test(reason)) return next!(ctx, unit, reason);
      const dr = ctx.roll(`${reason}: wound severity`, 1).total + 1;
      if (dr >= 5) {
        eliminate(ctx, unit, `${reason}: wound severity`);
        return 'eliminated';
      }
      setTags(ctx, unit, { [T.wounds]: 1 });
      return 'wounded';
    });
    // No pins (A15.2) but by a wound (A17.2); Minimum Move and PF checks set the pin themselves.
    r.procedure<UnitFn>(MP.pin, (next) => (ctx, unit, reason) => {
      if (isHeroLike(ctx, pieceOf(ctx, unit)) && reason !== 'wound') return;
      next!(ctx, unit, reason);
    });
    r.contribute({ id: 'asl.hero.elr', query: 'unit.elrExempt', ref: 'ASLRB A19.11', apply: (v, { unit }, env) => v || (!!env.state.pieces[unit] && isHeroLike(env, env.state.pieces[unit]!)) });
    // A hero is no leader: his loss causes no Leader Loss check (a heroic leader's does, A15.21).
    r.contribute({ id: 'asl.hero.noLlmc', query: 'leaderLoss.only', ref: 'ASLRB A15.21', apply: (v, { unit }, env) => (env.state.pieces[unit] && isHeroDef(env, env.state.pieces[unit]!) ? [] : v) });
    r.contribute({
      id: 'asl.hero.rally',
      query: 'rally.byLeaderIllegal',
      ref: 'ASLRB A15.2',
      apply: (v, { leader }, env) => v ?? (env.state.pieces[leader] && isHeroDef(env, env.state.pieces[leader]!) ? 'A hero is not a leader: he rallies no one (ASLRB A15.2)' : null),
    });
    // A19.3: a Green MMC is Inexperienced unless stacked with a Good Order leader; a hero is not one.
    r.contribute({
      id: 'asl.hero.inexperienced',
      query: 'unit.inexperienced',
      ref: 'ASLRB A19.3, A15.2',
      apply(v, { unit }, env) {
        const p = env.state.pieces[unit];
        const d = p && mmc(env, p);
        if (v || !d || d.quality !== 'G' || p!.loc.kind !== 'hex') return v;
        const here = Object.values(env.state.pieces).filter((x) => x.side === p!.side && x.loc.kind === 'hex' && locOf(env.state, x) === locOf(env.state, p!) && !!smc(env, x) && !isBroken(x));
        return here.length > 0 && here.every((x) => isHeroDef(env, x));
      },
    });
    r.contribute({ id: 'asl.hero.cvp', query: 'vp.casualty', ref: 'ASLRB A26.211', layer: Layer.Clamp, apply: (v, { unit }, env) => (env.state.pieces[unit] && isHeroDef(env, env.state.pieces[unit]!) ? 0 : v) });
    // A15.24: -1 on the IFT DR of any attack a hero is part of (one per hero), at Normal Range, not for FT/DC.
    r.contribute({
      id: 'asl.hero.fireDrm',
      query: 'fire.drm',
      ref: 'ASLRB A15.24',
      label: '-1 heroic',
      when: ({ attack }, env) => heroesInAttack(env, attack).length > 0,
      apply: (v, { attack }, env) => v - heroesInAttack(env, attack).length,
    });
    // A hero is no leader: he directs no FG (Q&A to A7.531 & A15.24); a heroic leader "may not combine his heroic DRM with
    // his leadership DRM" (A15.21): he directs it, or he fires in it.
    r.contribute({
      id: 'asl.hero.direction',
      query: 'fire.illegal',
      ref: 'ASLRB A15.21, A15.24',
      apply(v, { decl }, env) {
        if (v) return v;
        const directors = [...(decl.directors ?? []), ...(decl.director ? [decl.director] : [])];
        for (const id of directors) {
          const p = env.state.pieces[id];
          if (p && isHeroDef(env, p)) return 'A hero is not a leader: he directs no fire (ASLRB A15.2)';
          if (p && decl.units.includes(id)) return 'A heroic leader may not combine his heroic DRM with his leadership DRM (ASLRB A15.21)';
        }
        return null;
      },
    });
    // A15.24, the CC Comprehensive Example ("-1 DRM (Heroic)"), A11.5: -1 on the CC DR for each hero attacking; a heroic
    // leader's only when the attack names him as using it, and then his leadership no longer counts (A15.21).
    r.contribute({
      id: 'asl.hero.ccDrm',
      query: 'cc.drm',
      ref: 'ASLRB A15.24, A11.5',
      label: '-1 heroic',
      when: ({ attackers, heroic }, env) => ccHeroes(env, attackers, heroic) > 0,
      apply: (v, { attackers, heroic }, env) => v - ccHeroes(env, attackers, heroic),
    });
    r.suppress<'cc.drm'>({ id: 'asl.hero.ccNoLeadership', query: 'cc.drm', target: 'sk1.cc.leader', ref: 'ASLRB A15.21', when: ({ heroic }) => !!heroic?.length });
    r.contribute({
      id: 'asl.hero.ccLeadership',
      query: 'cc.drm',
      ref: 'ASLRB A15.21',
      label: 'leadership',
      when: ({ heroic }) => !!heroic?.length,
      apply: (v, { attackers, heroic }, env) => v + ccLeadership(env, attackers.filter((a) => !heroic!.includes(a)).map((a) => pieceOf(env, a)).filter((p) => p.tags[T.pinned] !== true)),
    });
    r.contribute({
      id: 'asl.hero.ccHeroicIllegal',
      query: 'cc.attackIllegal',
      ref: 'ASLRB A15.21',
      apply: (v, { attack }, env) => v ?? ((attack.heroic ?? []).some((a) => !attack.attackers.includes(a) || !env.state.pieces[a] || !isHeroic(env.state.pieces[a]!)) ? 'Only a heroic leader attacking may use his heroic DRM (ASLRB A15.21)' : null),
    });
    // Each heroic leader attacking may be named as using his heroic DRM: a variant of each attack for the player (A15.21).
    r.contribute({
      id: 'asl.hero.ccOptions',
      query: 'cc.options',
      ref: 'ASLRB A15.21',
      apply: (v, _c, env) => [...v, ...v.filter((at) => !at.heroic).flatMap((at) => {
        const hl = at.attackers.filter((a) => env.state.pieces[a] && isHeroic(env.state.pieces[a]!));
        return hl.length ? [{ ...at, heroic: hl }] : [];
      })],
    });
    // A15.23, SW Chart note D: a hero fires a MG at full FP, adding +1 (which his -1 negates); a second SMC helping fires it
    // at full effect without (note C).
    r.suppress<'fire.partFp'>({ id: 'asl.hero.mgFullFp', query: 'fire.partFp', target: 'sk1.fp.smc-mg-area', ref: 'ASLRB A15.23', when: ({ part }, env) => !!env.state.pieces[part.firer] && isHeroLike(env, env.state.pieces[part.firer]!) });
    r.contribute({
      id: 'asl.hero.mgPlusOne',
      query: 'fire.drm',
      ref: 'ASLRB A15.23',
      label: '+1 hero firing a MG',
      when: ({ attack }, env) => heroMgParts(env, attack) > 0,
      apply: (v, { attack }, env) => v + heroMgParts(env, attack),
    });

    // A15.23: his inherent FP or a SW in a phase, never both.
    r.contribute({ id: 'asl.hero.swForfeit', query: 'fire.illegal', ref: 'ASLRB A15.23', apply: (v, { decl }, env) => v ?? heroForfeitIllegal(env, decl) });
    r.contribute({
      id: 'asl.hero.swForfeitOffered',
      query: 'fire.swForfeitsOwnFp',
      ref: 'ASLRB A15.23',
      apply: (v, { unit, held }, env) => v || (!!heroAt(env, unit) && (held > 0 || heroAt(env, unit)!.tags[HERO_SW] === true)),
    });
    r.procedure<FireResolvedFn>(FP.fireResolved, (next) => (ctx, info) => {
      next?.(ctx, info);
      for (const part of info.attack.parts) if (part.kind !== 'inherent') markHeroSw(ctx, part.firer);
      for (const helper of Object.values(info.attack.mgHelpers ?? {})) markHeroSw(ctx, helper);
    });
    r.procedure<OrdnanceFireFn>(OP.fire, (next) => (ctx, shot, mode, opts) => {
      const holder = holderOf(ctx, shot.weapon);
      const big = !!heroAt(ctx, holder) && (heroGun(ctx, shot.weapon)?.caliber ?? 0) > 82;
      const out = next!(ctx, shot, mode, opts);
      markHeroSw(ctx, holder);
      if (big && ctx.state.pieces[shot.weapon]) setTags(ctx, shot.weapon, { [HERO_GUN]: ctx.state.turn });
      return out;
    });
    // "Each PF check constitutes the use of a SW" (SK4 4.4.2), whether or not it yields a shot.
    r.on<{ unit: PieceId }>({ id: 'asl.hero.pfCheck', event: 'sk3.pf.check', handler: (ctx, ev) => markHeroSw(ctx, ev.payload.unit) });
    // "A MOL Check counts as use of a SW" (ASLRB A22.611), whether or not it passes.
    r.on<{ unit: PieceId }>({ id: 'asl.hero.molCheck', event: 'asl.mol.check', handler: (ctx, ev) => markHeroSw(ctx, ev.payload.unit) });
    r.on<{ phase: string }>({
      id: 'asl.hero.swPhaseEnd',
      event: 'turn.phaseEnded',
      handler(ctx) {
        for (const p of Object.values(ctx.state.pieces).sort((a, b) => (a.id < b.id ? -1 : 1))) if (p.tags[HERO_SW] !== undefined) setTags(ctx, p.id, { [HERO_SW]: null });
      },
    });

    // A15.23 Guns: a hero mans one as a crew would (possession, fire, CA), with its limits.
    r.contribute({ id: 'asl.hero.gunMans', query: 'gun.smcMans', ref: 'ASLRB A15.23, A21.13', apply: (v, { gun: g, unit }, env) => v || (!!heroAt(env, unit) && !!heroGun(env, g)) });
    r.contribute({ id: 'asl.hero.weaponIllegal', query: 'ordnance.weaponIllegal', ref: 'ASLRB A15.23', apply: (v, { weapon }, env) => v ?? heroWeaponIllegal(env, weapon) });
    r.contribute({
      id: 'asl.hero.ordnanceIllegal',
      query: 'ordnance.illegal',
      ref: 'ASLRB A15.23',
      apply(v, { shot }, env) {
        if (v) return v;
        const why = heroWeaponIllegal(env, shot.weapon);
        if (why) return why;
        const w = env.state.pieces[shot.weapon];
        return shot.ca !== undefined && w && shot.ca !== coveredArc(w) ? heroCaIllegal(env, shot.weapon) : null;
      },
    });
    r.contribute({ id: 'asl.hero.gunCa', query: 'gun.canChangeCa', ref: 'ASLRB A15.23', apply: (v, { gun: g }, env) => v ?? heroCaIllegal(env, g) });
  },
};
