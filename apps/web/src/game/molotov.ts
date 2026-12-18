import type { HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import { FT_CONCEALED_VEHICLE, MOL_TK, defOf, facingOf, inMelee, isBroken, isPinned, isPrisoner, isUnarmedDef, ftVehicleTargets, hexOfLoc, inMotion, isMovingTarget, isVehicleDef, locOf, molCapable, molCheckDrm, molThrowerChoices, molTk, statics, tcaOf, vcaOf, vehicle, type Facing, type FireDeclaration, type FireMode, type MolThrowerChoice } from '@asl/rules';
import { t, type MessageKey } from '../i18n';

/*
 * The Molotov Cocktail on the wheel and the map (ASLRB A22.611, A22.612): one "Fire with a MOL" entry on the target hex's
 * wheel and one "MOL at <AFV>" per AFV the side may predesignate there (the 5/8" "?" among them). When one unit of the Fire
 * Group's Locations can throw, the entry throws with it; when several can, handles on their counters let the player choose,
 * each with its MOL Check need, and one that cannot throw is greyed with the engine's reason.
 */

/** One thrower as the player is offered it: the engine's choice, its refusal as the screen words it, and its MOL Check drm. */
export interface MolThrower extends MolThrowerChoice {
  hex: HexId;
  notes: string[];
  /** Whether the unit has FP of its own (a leader has none): a HS, crew or SMC throwing leaves it out (A7.353). */
  ownFp: boolean;
}

/** A MOL wheel entry: its label, the AFV it predesignates (if any), the throwers, and whether it fires, asks, or is greyed. */
export interface MolEntry {
  label: string;
  vsVehicle?: PieceId;
  throwers: MolThrower[];
  /** The throwers that may throw: one fires at once, several put handles on the map. */
  live: MolThrower[];
  disabled: boolean;
  hint: string;
}

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** "dr ≤ 2 (+1 vs non-AFV)": a thrower's MOL Check need (A22.611). */
export function molNeedText(th: Pick<MolThrower, 'need' | 'notes'>): string {
  return th.notes.length ? t('game.molotov.needNotes', { need: th.need, notes: th.notes.join(', ') }) : t('game.molotov.need', { need: th.need });
}

/** The handle's and the wheel's words for one thrower that may throw (each says once what throwing costs and gains, A22.6111). */
export function throwerHint(th: MolThrower, name: string, vsAfv: boolean): string {
  const role = th.decl.units.includes(th.unit) ? t('game.molotov.roleWithOwnFp') : th.ownFp ? t('game.molotov.roleOwnFpLeftOut') : t('game.molotov.roleAlone');
  return t(vsAfv ? 'game.molotov.throwsAfv' : 'game.molotov.throws', { name, need: molNeedText(th), role });
}

/** A Target Facing's name. */
const FACING = { front: 'game.molotov.front', side: 'game.molotov.side', rear: 'game.molotov.rear' } as const satisfies Record<Facing, MessageKey>;

/**
 * The Target Facing a shot from `fromHex` meets on the AFV `v`, for a hull hit and for a turret hit (C3.9: the DR decides which;
 * the facing is the firer's hex against the VCA or TCA, C5.1), as the engine reads it (`aspectHit`); from its own hex the rear.
 */
export function facingsFrom(env: QueryEnv, v: PieceId, fromHex: HexId): { hull: Facing; turret: Facing; sameHex: boolean } {
  const p = env.state.pieces[v]!;
  const at = hexOfLoc(locOf(env.state, p) ?? '');
  if (at === fromHex) return { hull: 'rear', turret: 'rear', sameHex: true };
  const map = statics(env).map;
  const d = vehicle(env, p)!;
  const cube = (h: HexId) => map.hex(h)!.cube;
  return { hull: facingOf(cube(at), vcaOf(p), cube(fromHex), d.af.hull), turret: facingOf(cube(at), tcaOf(env, p), cube(fromHex), d.af.turret), sameHex: false };
}

/** "Final TK# 7 vs its front Target Facing", or the hull and turret numbers when they differ (C3.9: the DR decides which is hit). */
export function tkForFacings(tk: (facing: Facing) => number, f: { hull: Facing; turret: Facing; sameHex: boolean }, sameHexWhy: string): string {
  if (f.sameHex) return t('game.molotov.tkSameHex', { tk: tk('rear'), why: sameHexWhy });
  const hull = tk(f.hull);
  const turret = tk(f.turret);
  const facings = { hullFacing: t(FACING[f.hull]), turretFacing: t(FACING[f.turret]) };
  if (hull === turret) return f.hull === f.turret ? t('game.molotov.tkFacing', { tk: hull, facing: facings.hullFacing }) : t('game.molotov.tkFacings', { tk: hull, ...facings });
  return t('game.molotov.tkHullTurret', { hull, turret, ...facings });
}

/**
 * The Final TK# of a MOL thrown from `from` at the AFV `v` (C7.34, A22.612, C7.21, C7.22): against the Target Facing the
 * thrower's hex meets (the hull's or the turret's, by the DR, C3.9); from the AFV's own hex always the rear (A22.612).
 */
export function molTkShown(env: QueryEnv, v: PieceId, from: string, moving: boolean): { text: string; tk: number; sameHex: boolean; explain: string[] } {
  const f = facingsFrom(env, v, hexOfLoc(from));
  const at = (facing: Facing) => molTk(env, v, from, 'hull', facing, moving);
  const text = tkForFacings((facing) => at(facing).tk, f, t('game.molotov.ownHexRear'));
  // The modifiers of the hull hit's number (the rear's +1 among them when that is the facing met).
  const explain = at(f.hull).explain.slice(1).map((x) => x.label);
  return { text, tk: at(f.hull).tk, sameHex: f.sameHex, explain };
}

/**
 * The MOL entries for the declared Fire Group `base` at its target (A22.611, A22.612): "Fire with a MOL", and "MOL at <AFV>" for
 * each AFV there the side sees and may predesignate and for the 5/8" "?" (Q&A [K33] to A22.34). `refusal` is the engine's verdict
 * on a declaration as the screen words it (the Defensive First Fire limits included); `name` a unit's short name. `env` is the
 * firing side's view. None when the side has no MOL (A22.61).
 */
export function molEntries(
  env: QueryEnv,
  base: FireDeclaration,
  mode: FireMode,
  side: SideId,
  refusal: (d: FireDeclaration) => string | null,
  name: (id: PieceId) => string,
  opts: { moving?: PieceId[]; selected?: PieceId[] } = {},
): MolEntry[] {
  if (!molCapable(env, side)) return [];
  const { mol: _m, vsVehicle: _v, ...plain } = base;
  const throwersFor = (decl: FireDeclaration): MolThrower[] =>
    molThrowerChoices(env, decl, mode, side, opts.moving, opts.selected).map((c) => {
      const p = env.state.pieces[c.unit]!;
      const why = refusal(c.decl);
      const d = defOf(env, p) as { fp?: number; hero?: { fp: number } };
      return { ...c, why, hex: hexOfLoc(locOf(env.state, p)!), notes: molCheckDrm(env, c.unit, !!decl.vsVehicle).notes, ownFp: (d.fp ?? d.hero?.fp ?? 0) > 0 };
    });
  /** The AFV's sentence (if any) before the thrower's. */
  const after = (first: string, then: string) => (first ? `${first} ${then}` : then);
  const entry = (label: string, decl: FireDeclaration, afvHint: (th: MolThrower | undefined) => string): MolEntry => {
    const throwers = throwersFor(decl);
    const live = throwers.filter((th) => !th.why);
    const vsAfv = !!decl.vsVehicle;
    let hint: string;
    if (!throwers.length) hint = t('game.molotov.noThrower');
    else if (!live.length) {
      const reasons = [...new Set(throwers.map((th) => th.why!))];
      hint = reasons.length === 1 ? reasons[0]! : throwers.map((th) => t('game.molotov.unitWhy', { unit: name(th.unit), why: th.why! })).join(' · ');
    } else if (live.length === 1) hint = after(afvHint(live[0]), throwerHint(live[0]!, name(live[0]!.unit), vsAfv));
    else hint = after(afvHint(live[0]), t('game.molotov.chooseThrower', { throwers: live.map((th) => t('game.molotov.throwerNeed', { unit: name(th.unit), need: th.need })).join(', ') }));
    return { label, ...(decl.vsVehicle ? { vsVehicle: decl.vsVehicle } : {}), throwers, live, disabled: live.length === 0, hint };
  };
  const out: MolEntry[] = [entry(t('game.molotov.fire'), plain, () => '')];
  // At a Location where the side sees only AFVs (no "?", no Personnel, no unarmored vehicle) the IFT form harms nothing a
  // MOL may hit there: against an AFV the MOL is thrown by predesignating it (A22.612). Judged on the side's view alone.
  const shown = Object.values(env.state.pieces).filter((p) => p.side !== side && p.loc.kind === 'hex' && locOf(env.state, p) === plain.target && p.tags['wreck'] !== true);
  const armored = (p: (typeof shown)[number]) => isVehicleDef(defOf(env, p)) && !vehicle(env, p)?.unarmored;
  const unit = (p: (typeof shown)[number]) => ['squad', 'hs', 'crew', 'leader', 'unknown'].includes(defOf(env, p).kind) || isVehicleDef(defOf(env, p));
  if (shown.some(armored) && !shown.some((p) => unit(p) && !armored(p))) {
    const only = out[0]!;
    out[0] = { ...only, live: [], disabled: true, hint: t('game.molotov.onlyAfvs', { entries: shown.filter(armored).map((p) => `"${t('game.molotov.molAt', { vehicle: name(p.id) })}"`).join(' or ') }) };
  }
  // The AFVs it may predesignate there (A22.612): one it sees (not unarmored, A7.308), or the 5/8" "?" (Q&A [K33] to A22.34).
  for (const v of ftVehicleTargets(env, plain.target, side)) {
    const p = env.state.pieces[v];
    if (v === FT_CONCEALED_VEHICLE) {
      out.push(
        entry(t('game.molotov.molAtConcealed'), { ...plain, vsVehicle: v }, () => t('game.molotov.concealedHint', { tk: MOL_TK })),
      );
      continue;
    }
    if (!p || !isVehicleDef(defOf(env, p)) || vehicle(env, p)?.unarmored || p.tags['wreck'] === true) continue;
    const moving = !!opts.moving?.includes(v) || inMotion(p) || isMovingTarget(p);
    out.push(
      entry(t('game.molotov.molAt', { vehicle: name(v) }), { ...plain, vsVehicle: v }, (th) => {
        const from = th ? locOf(env.state, env.state.pieces[th.unit]!) : null;
        if (!from) return t('game.molotov.afvHint', { tk: MOL_TK });
        const k = molTkShown(env, v, from, moving);
        return k.explain.length ? t('game.molotov.afvHintFinalMods', { final: k.text, tk: MOL_TK, mods: k.explain.join(', ') }) : t('game.molotov.afvHintFinal', { final: k.text, tk: MOL_TK });
      }),
    );
  }
  return out;
}

/** A thrower's handle on the map: at its counter, its need on the tag, greyed with the engine's reason when it cannot throw. */
export interface MolHandle {
  id: string;
  unit: PieceId;
  hex: HexId;
  angle: number;
  /** From the hex centre, in hex heights: inside the thrower's own hex, never over a neighbour or the target. */
  dist: number;
  tag: string;
  disabled: boolean;
  hint: string;
  decl: FireDeclaration;
}

/** How far from its hex's centre a thrower's handle sits: within the hex whichever way the map is turned (its inradius is ≥ 0.43). */
export const MOL_HANDLE_DIST = 0.4;

/**
 * The handles of `entry`'s throwers, each inside its own hex below the counters' middle (as a Sniper's own-hex choice sits),
 * several in one hex fanned across its lower half so they do not cover each other.
 */
export function molHandles(entry: MolEntry, name: (id: PieceId) => string): MolHandle[] {
  const perHex = new Map<HexId, number>();
  const counts = new Map<HexId, number>();
  for (const th of entry.throwers) counts.set(th.hex, (counts.get(th.hex) ?? 0) + 1);
  return entry.throwers.map((th) => {
    const k = perHex.get(th.hex) ?? 0;
    perHex.set(th.hex, k + 1);
    const n = counts.get(th.hex)!;
    const angle = n > 1 ? 120 + (120 * k) / (n - 1) : 180;
    return {
      id: `mol-${th.unit}`,
      unit: th.unit,
      hex: th.hex,
      angle,
      dist: MOL_HANDLE_DIST,
      tag: th.why ? t('game.molotov.tagNoMol', { unit: name(th.unit) }) : t('game.molotov.tagNeed', { unit: name(th.unit), need: th.need }),
      disabled: !!th.why,
      hint: th.why ?? throwerHint(th, name(th.unit), !!entry.vsVehicle),
      decl: th.decl,
    };
  });
}

/** The MOL Check drm shown beside a "MOL" line of the stack card (A22.611): its need against a non-AFV and an AFV. */
export function molCardLine(env: QueryEnv, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.loc.kind !== 'hex' || !molCapable(env, p.side)) return null;
  const d = defOf(env, p);
  if (!['squad', 'hs', 'crew', 'leader', 'hero'].includes(d.kind)) return null;
  // A unit that cannot make a MOL Check at all just now shows why, not a need it cannot use (A22.61, A22.611).
  const none = isPrisoner(p)
    ? 'game.molotov.cardPrisoner'
    : isUnarmedDef(env, p)
      ? 'game.molotov.cardUnarmed'
      : isBroken(p) && p.tags['berserk'] !== true
        ? 'game.molotov.cardBroken'
        : inMelee(env, locOf(env.state, p))
          ? 'game.molotov.cardMelee'
          : isPinned(p)
            ? 'game.molotov.cardPinned'
            : null;
  if (none) return t(none);
  const vsInf = 3 - molCheckDrm(env, unit, false).drm;
  const vsAfv = 3 - molCheckDrm(env, unit, true).drm;
  const used = p.tags['molUsed'] === true;
  const dff = p.tags['molDff'] === true;
  const need = (n: number) => (n >= 1 ? t('game.molotov.cardNeed', { need: n }) : t('game.molotov.cardCannotPass'));
  const needs = { inf: need(vsInf), afv: need(vsAfv), fp: sign(4) };
  return t(used ? (dff ? 'game.molotov.cardUsedDff' : 'game.molotov.cardUsed') : dff ? 'game.molotov.cardDff' : 'game.molotov.card', needs);
}

/**
 * The To Kill line of a Flamethrower's or a MOL's attack on an AFV (C7.34, C7.344): its Basic TK#, every modifier, the Final
 * TK#, the DRM of a FT's To Kill DR (full ASL: Case K, each Hindrance, a moving target), and what the DR does: at or below the
 * Final TK# the AFV is destroyed (C7.5; a MOL's below it a burning wreck, equal eliminated, A22.612).
 */
export function flameTkDetail(p: Record<string, unknown>): string {
  const labels = (xs: unknown) => ((xs as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter((x): x is string => !!x);
  const mol = p['ammo'] === 'MOL';
  const tk = p['finalTk'] as number;
  const mods = labels(p['explain']).slice(1);
  const drm = (p['drm'] as number | undefined) ?? 0;
  const drmx = labels(p['drmExplain']);
  const basic = String(p['tk']);
  const weapon = mods.length
    ? t(mol ? 'game.molotov.detailMolMods' : 'game.molotov.detailFtMods', { tk: basic, mods: mods.join(', ') })
    : t(mol ? 'game.molotov.detailMol' : 'game.molotov.detailFt', { tk: basic });
  if (!drm) return t(mol ? 'game.molotov.detailMolFinal' : 'game.molotov.detailFtFinal', { weapon, final: tk });
  const drmText = `${drm > 0 ? '+' : ''}${drm}${drmx.length ? ` (${drmx.join(', ')})` : ''}`;
  return t(mol ? 'game.molotov.detailMolFinalDrm' : 'game.molotov.detailFtFinalDrm', { weapon, final: tk, drm: drmText });
}

/**
 * What the Kindle composer shows after a row's "with a MOL" tick (A22.613): the check's need, then the Kindling DR it needs with
 * the +2 and its chance; or why that unit cannot. `kindleNeed` is the row's DR without the MOL.
 */
export function kindleMolNote(why: string | null, checkNeed: number, kindleNeed: number, chance: (need: number) => string): string {
  return why ? `(${why})` : `· ${t('game.molotov.kindle', { check: checkNeed, kindle: kindleNeed - 2, chance: chance(kindleNeed - 2) })}`;
}
