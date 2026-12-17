import { Layer, type Action, type Ctx, type GameEvent, type HexId, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { byId, defOf, isVehicleDef, otherSide, personnelAt, statics, vehiclesAt } from '../common/pieces';
import type { MinorNation, MmcDef, VehicleDef } from '../common/statics';
import { CC_DECLARE, ccStateOf } from '../sk1/closeCombat';
import { isKnownTo } from '../sk1/known';
import { T, isBroken, isPinned, mmc, sideNationalities, sideSetup, smc } from '../sk1/status';
import { scenarioDate } from '../sk2/ammo';
import { inPillbox } from './pillboxes';
import { hexOfLoc } from '../common/location';

/**
 * German and Russian Nationality Distinctions (ASLRB A25.01, A25.1–A25.13, A25.2–A25.212).
 *
 * - A25.01 Assault Engineers: the counters with a DC symbol (`.ae`, `.sae`) are elite (the full ASL counter set gives them
 *   Class E); "The enhanced Smoke capability ... is already reflected in the printed Smoke Placement Exponent, which may
 *   not be increased further": `unit.smoke` is capped at the printed exponent (a lowering stands). "If an Assault Engineer
 *   is Replaced by a lower quality unit, it loses all special capabilities": its Replacement is a plain counter (content);
 *   an underscored AE squad failing beyond its ELR becomes its two AE HS (A1.23), which is no Replacement by a lower quality
 *   unit (Q&A [K33] to A19.13 & H1.22).
 * - A25.11 SS: every SS MMC counter (`isSsUnit`: the `.s` and `.sae` counters, not a Late War SS Conscript, A25.111) "will
 *   not surrender to Russians via the RtPh method" (`asl/surrender.ts`), does "not become Disrupted while opposing Russians"
 *   (`unit.disruptionExempt`: only broken, A19.12), "may perform Massacre" (`asl/guards.ts`). "SS 6-5-8 squads are entitled
 *   to Assault Fire capabilities in any scenario during 1944-45", and so are the 4-6-8 and 4-4-7 with printed SS insignia
 *   (Q&A [K33] to A25.11): from a dateline in 1944; an undated scenario gives none. The SS 5-4-8 and 8-3-8 print theirs.
 * - A25.11, A25.2: "Any weapon/AFV identified in a scenario Order of Battle as belonging to a SS [Guards] formation has its
 *   Depletion Numbers increased by one due to being Elite (C8.2)": the `elite-formation` SSR names the side and counters.
 * - A25.111 Late War SS, by the `late-war-ss` SSR: the progression, the reverse Battle Hardening, the Elite Class and the
 *   never-underscored Morale are counter data the scenario's counter set carries (content `lateWarSsCounters`); "Any SS
 *   MMC Replaced by a Conscript MMC is considered Inexperienced (19.3) for all purposes and is no longer considered SS":
 *   a SS Conscript (Class C) is Inexperienced as any Conscript and `isSsUnit` is false for it.
 * - A25.12 Combat Engineers (ELR 5 by the underscore, A1.23) and A25.13 Volksgrenadiers (counter data) need no code here.
 * - A25.211 Russian SMG squads: "Prior to 1941, Russian Conscript squads/HS (4-2-6/2-2-6) Battle Harden to 4-4-7/2-3-7
 *   instead of to 5-2-7/2-2-7, unless there are 6-2-8/5-2-7 in the Russian OB" (`unit.hardenTo`; the OB is every force of
 *   the side, reinforcements included).
 * - A25.212 Russian Early War Doctrine, by the `early-war-doctrine` SSR: "All CC attacks against Russian 4-2-6s/2-2-6s are
 *   subject to a -1 DRM that is not cumulative with the -1 DRM for a capture attempt (20.22)" (a per-target DRM; a capture
 *   attempt on these Conscripts already has the -1 vs Inexperienced, A19.35, so it takes no second one); "In each friendly
 *   MPh, any Russian AFV that wishes to move must do so before any friendly non-Berserk Infantry unit moves [EXC: if
 *   (un)loading]": once such Infantry has moved, an unmoved AFV of the side may not start (`vehicle.cannotStart`). No
 *   Infantry rides or is carried in full ASL play yet, so the (un)loading EXC has nothing to except.
 * Not here: Armored Assault (D9.31, not built, so A25.212's ban has nothing to refuse); Russian OBA and aircraft (Chapters C
 * and E); the Deploy EXC of A21.22 (vehicle capture).
 *
 * British, Italian and Allied Minor Nationality Distinctions (ASLRB A25.43, A25.44, A25.64, A25.9):
 * - A25.43 Gurkhas, by the `gurkha` SSR (side and counter types; the units carry the `gurkha` tag for the game, through
 *   Replacement): "Whenever >= one unbroken Gurkha Infantry unit is the ATTACKER in CC/Melee or Ambushes the enemy in CC, that
 *   CC/Melee may become Hand-To-Hand (J2.31) at the option of the Gurkha player unless every such Gurkha unit participating in
 *   it was Ambushed in that phase and/or is withdrawing/pinned": a real choice, the `cc.handToHand` action on the Gurkha
 *   side's CC declaration in the Location, after the Ambush dr and before the first attack there (`gurkhaHthIllegal` gives
 *   each refusal). "However, Hand-To-Hand CC can never be used by/vs any vehicle/PRC/pillbox-occupant(s)": an attack by or
 *   on one uses the normal Kill Numbers (J2.31: "Any vehicle/PRC in the same Location can attack/defend in the same CC but
 *   uses the black Kill Numbers"), and the option is refused when every enemy the Gurkhas could fight there is one, or every
 *   Gurkha is in a pillbox. Once taken it "affects all units of both sides as long as that Melee exists in that Location"
 *   (J2.31): the `hth` marker stays with the Melee and goes with it. "Each Gurkha Hand-To-Hand CC attack receives an extra -1
 *   DRM unless every Gurkha Infantry unit participating in that attack is pinned/Unarmed" (the CCT: "by armed, unpinned
 *   Gurkha ... vs Infantry/Cavalry in HtH CC"). "Gurkhas are Commandos (H1.24) unless Green": ELR 5 (H1.24; "their Morale
 *   Factor is considered underlined for purposes of ELR failure only if actually underlined on the counter", so a Gurkha
 *   failing by more than 5 is Replaced as A19.13 says). Gurkhas are "always considered Stealthy unless Lax" (A11.17;
 *   `asl/stealth.ts`); Scaling (B23.424) waits for cliffs. "Gurkhas will not surrender via the RtPh method (20.21) or become
 *   Disrupted" (`asl/surrender.ts`, `unit.disruptionExempt`).
 * - A25.44 ANZAC, by the `anzac` SSR: "Good Order ANZAC (Australian and New Zealand) forces are Stealthy unless Green"
 *   (`asl/stealth.ts`; narrower than A11.17's "unless Lax": a Green ANZAC with a leader is neither Lax nor Stealthy).
 * - A25.64 Italians: "Non-elite Italian units are always Lax (11.18)": Italian MMC whose Class is not elite
 *   (`isItalianNonElite`, read by `isLax`); leaders are elite (A1.11). A25.63's capture DRM and no-escape are
 *   `asl/capture.ts` and `asl/escape.ts`.
 * - A25.9 Allied Minors: the broken side one less than unbroken is the counters' (content); "[EXC: Greek or Yugoslavian forces
 *   opposing an all-Italian OB have the broken Morale Level of their MMC increased by one]": a broken Allied Minor MMC of a
 *   side whose `minorNation` is Greek or Yugoslav, when every counter of the enemy OB is Italian. The Polish counters print
 *   their own broken Morale and Assault Fire (content); "Polish and Belgian elite and 1st Line squads should generally be
 *   assigned Assault Fire (7.36) via a SSR": the `assault-fire` SSR.
 */

export const LATE_WAR_SS_MODULE = 'late-war-ss';
export const EARLY_WAR_DOCTRINE_MODULE = 'early-war-doctrine';
export const ELITE_FORMATION_MODULE = 'elite-formation';

/** `late-war-ss` / `early-war-doctrine`: the side the SSR designates (the German / Russian OB). */
export interface NationalitySsrParams {
  side: SideId;
}
/** `elite-formation`: the side's weapons and AFV (by counter type) of a SS or Guards formation (A25.11, A25.2). */
export interface EliteFormationParams {
  side: SideId;
  defs: string[];
  /** The formation as the OB names it, for the log and the hover card ("1st SS Panzer Division"). */
  formation?: string;
}

/** A SS MMC counter: the `.s` counters and the SS Assault Engineers `.sae` (A25.11, A25.12), but not a SS Conscript (A25.111). */
export function isSsUnit(env: QueryEnv, p: Piece): boolean {
  if (!/^ge\..*\.(s|sae)$/.test(p.defId)) return false;
  const m = mmc(env, p);
  return !!m && m.quality !== 'C';
}

/** Whether a side fields Russians (its nationalities include them). */
export const isRussianSide = (env: QueryEnv, side: SideId): boolean => sideNationalities(env, side).includes('ru');

/** Whether `p` is opposed by Russians: its enemy side fields them (A25.11 "while opposing Russians"). */
export const opposesRussians = (env: QueryEnv, p: Piece): boolean => isRussianSide(env, otherSide(env.state, p.side));

/** An Assault Engineer counter (A25.01: the DC symbol). */
export const isAssaultEngineer = (p: Piece): boolean => /\.s?ae$/.test(p.defId);

/** A Volksgrenadier counter (A25.13: the square "2"). */
export const isVolksgrenadier = (p: Piece): boolean => p.defId === 'ge.537' || p.defId.endsWith('.vg');

/** The squads with printed SS insignia that gain Assault Fire in 1944–45 (A25.11; Q&A [K33]). */
const SS_ASSAULT_FIRE = new Set(['ge.658.s', 'ge.468.s', 'ge.447.s']);
/** Whether `p` has A25.11's Assault Fire now: a 6-5-8, 4-6-8 or 4-4-7 SS squad, the dateline in 1944 or later. */
export function ssAssaultFire(env: QueryEnv, p: Piece): boolean {
  const year = scenarioDate(env).year;
  return SS_ASSAULT_FIRE.has(p.defId) && year !== undefined && year >= 1944;
}

const ssrsOf = <P>(env: QueryEnv, module: string): P[] => statics(env).scenario.ssr.filter((s) => s.module === module).map((s) => s.params as unknown as P);

/** Whether a SSR invokes Late War SS (A25.111). */
export const lateWarSs = (env: QueryEnv): boolean => ssrsOf<NationalitySsrParams>(env, LATE_WAR_SS_MODULE).length > 0;

/** Whether a SSR invokes Early War Doctrine for `side` (A25.212). */
export const earlyWarDoctrine = (env: QueryEnv, side: SideId): boolean => ssrsOf<NationalitySsrParams>(env, EARLY_WAR_DOCTRINE_MODULE).some((q) => q.side === side);

/** The Russian Conscripts Early War Doctrine's CC DRM is against (A25.212). */
const EWD_TARGETS = new Set(['ru.426', 'ru.226h']);

/** The elite formation an SSR puts `p` in (A25.11, A25.2), or null. */
export function eliteFormationOf(env: QueryEnv, p: Piece): EliteFormationParams | null {
  return ssrsOf<EliteFormationParams>(env, ELITE_FORMATION_MODULE).find((q) => q.side === p.side && q.defs.includes(p.defId)) ?? null;
}

/** Friendly non-berserk Infantry of `side` that has moved this MPh (A25.212). */
export function infantryMoved(env: QueryEnv, side: SideId): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.tags[T.moved] === true && p.tags['berserk'] !== true && (!!mmc(env, p) || !!smc(env, p)))
    .sort(byId);
}

/** An AFV (a vehicle with Armor Factors, D1.1). */
const isAfv = (env: QueryEnv, p: Piece) => {
  const d = defOf(env, p);
  return isVehicleDef(d) && !(d as VehicleDef).unarmored;
};

export const EWD_AFV_FIRST = 'Early War Doctrine: an AFV moves before any Infantry, and Infantry has moved this MPh (ASLRB A25.212)';

/** Why Early War Doctrine bars `vehicle` from starting now (A25.212), or null. */
export function ewdAfvIllegal(env: QueryEnv, vehicle: PieceId): string | null {
  const v = env.state.pieces[vehicle];
  if (!v || env.state.phase !== 'MPh' || !earlyWarDoctrine(env, v.side) || !isAfv(env, v) || v.tags[T.moved]) return null;
  return infantryMoved(env, v.side).length ? EWD_AFV_FIRST : null;
}

/**
 * The AFV of `side` that may still move this MPh but would lose it once Infantry moves (A25.212): empty unless Early War
 * Doctrine applies, it is the side's MPh, no Infantry has moved yet, and an AFV could start now. Read by the Infantry Move
 * entries' hint.
 */
export function ewdAfvsWaiting(env: QueryEnv, side: SideId): Piece[] {
  if (env.state.phase !== 'MPh' || env.state.attacker !== side || !earlyWarDoctrine(env, side) || infantryMoved(env, side).length) return [];
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && (p.loc.kind === 'hex' || p.loc.kind === 'offboard') && isAfv(env, p) && p.tags['wreck'] !== true && !p.tags[T.moved] && !env.query('vehicle.cannotStart', { vehicle: p.id }, null))
    .sort(byId);
}

/** Whether a Russian 4-2-6/2-2-6 should Battle Harden as A25.211's SMG squads do: before 1941, no 6-2-8/5-2-7 in its OB. */
function smgHardening(env: QueryEnv, p: Piece): boolean {
  if (!EWD_TARGETS.has(p.defId)) return false;
  const year = scenarioDate(env).year;
  if (year === undefined || year >= 1941) return false;
  const ob = statics(env).scenario.forces.filter((f) => f.side === p.side).flatMap((f) => f.units.map((u) => u.def));
  return !ob.some((d) => /^ru\.(628|527)(\.ae)?$/.test(d));
}

export const GURKHA_MODULE = 'gurkha';
export const ANZAC_MODULE = 'anzac';
/** The piece tags the `gurkha` and `anzac` SSR put on their units (`lasting`). */
export const GURKHA = 'gurkha';
export const ANZAC = 'anzac';
/** `gurkha` / `anzac`: the side the SSR designates and, optionally, its counter types (every Personnel unit when absent). */
export interface TroopSsrParams {
  side: SideId;
  defs?: string[];
  rule?: string;
}

export const isGurkha = (p: Piece): boolean => p.tags[GURKHA] === true;
export const isAnzac = (p: Piece): boolean => p.tags[ANZAC] === true;
/** A Green MMC (A1.25 Class G). */
export const isGreen = (env: QueryEnv, p: Piece): boolean => mmc(env, p)?.quality === 'G';
/** An Italian MMC that is not elite (A25.61, A25.64); leaders are elite (A1.11). */
export const isItalianNonElite = (env: QueryEnv, p: Piece): boolean => {
  const m = mmc(env, p);
  return !!m && m.nationality === 'it' && m.quality !== 'E';
};
/** A Gurkha unit that is a Commando (A25.43 "unless Green"; H1.24): its ELR is 5. */
export const gurkhaCommando = (env: QueryEnv, p: Piece): boolean => isGurkha(p) && !!mmc(env, p) && mmc(env, p)!.kind !== 'crew' && !isGreen(env, p);

/** The value of the `hth` Location marker a Gurkha Hand-to-Hand CC sets (the Japanese one, SK4 8.1.8.4, is `true`). */
export const GURKHA_HTH = 'gurkha';
export const HTH_MARKER = 'hth';
export const GURKHA_HTH_EVENT = 'asl.gurkha.handToHand';
export interface GurkhaHthEvent {
  hex: HexId;
  side: SideId;
}

/** Whether a Gurkha Hand-to-Hand CC is in force in a Location (A25.43, J2.31): taken, and its Melee not over. */
export const gurkhaHth = (env: QueryEnv, hex: HexId): boolean => env.state.hexMarkers[hex]?.[HTH_MARKER] === GURKHA_HTH;

const isInfantry = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);
const isUnarmed = (env: QueryEnv, p: Piece) => !!(mmc(env, p) as { unarmed?: true } | undefined)?.unarmed;
const withdrawing = (env: QueryEnv, p: Piece) => env.query('cc.withdrawing', { unit: p.id }, false);
/** By or against a vehicle or a pillbox occupant: never Hand-to-Hand (A25.43, J2.31). */
const hthBarredFor = (env: QueryEnv, p: Piece) => isVehicleDef(defOf(env, p)) || inPillbox(env, p);

/**
 * Why `side` may not make the CC in `hex` Hand-to-Hand now (A25.43, J2.31), or null. Read from what the side can see: its own
 * units, the Ambush result, and the enemy units Known to it (a concealed enemy may still be Infantry).
 */
export function gurkhaHthIllegal(env: QueryEnv, side: SideId, hex: HexId): string | null {
  const st = ccStateOf(env);
  if (!st || st.hex !== hex) return 'No Close Combat being declared in this Location';
  if (env.state.hexMarkers[hex]?.[HTH_MARKER]) return 'This Close Combat is already Hand-to-Hand (ASLRB J2.31)';
  const gurkhas = personnelAt(env, hex, side).filter((p) => isGurkha(p) && isInfantry(env, p) && !isBroken(p) && !isUnarmed(env, p));
  if (!gurkhas.length) return 'No unbroken Gurkha Infantry unit in this Close Combat (ASLRB A25.43)';
  if (env.state.attacker !== side && st.ambusher !== side) return 'Only when a Gurkha unit is the ATTACKER in the CC/Melee, or Ambushes the enemy (ASLRB A25.43, J2.31)';
  if (st.ambusher && st.ambusher !== side) return 'Every Gurkha unit here was Ambushed this phase (ASLRB A25.43, J2.31)';
  if (Object.values(st.declared ?? {}).some((d) => (d ?? []).length > 0) || (st.attacked ?? []).length > 0) return 'Hand-to-Hand is chosen before the first CC attack in the Location (ASLRB A25.43)';
  const able = gurkhas.filter((p) => !isPinned(p) && !withdrawing(env, p));
  if (!able.length) return 'Every Gurkha unit here is pinned or withdrawing (ASLRB A25.43)';
  if (able.every((p) => inPillbox(env, p))) return 'Never by a pillbox occupant (ASLRB A25.43, J2.31)';
  const enemy = otherSide(env.state, side);
  const foes = [...personnelAt(env, hex, enemy), ...vehiclesAt(env, hex, enemy, true)];
  // A "?" in the hex may be Infantry (a Dummy or a real unit): never refused for what it might hide.
  const unknown = Object.values(env.state.pieces).some((p) => p.side === enemy && p.loc.kind === 'hex' && p.loc.hex === hexOfLoc(hex) && defOf(env, p).kind === 'unknown');
  if (!unknown && foes.length && foes.every((p) => isKnownTo(env, p, side) && hthBarredFor(env, p))) return 'Never vs a vehicle or a pillbox occupant (ASLRB A25.43, J2.31)';
  return null;
}

/** Whether a CC attack in a Gurkha Hand-to-Hand Location uses the Hand-to-Hand Kill Numbers (no vehicle or pillbox occupant in it). */
const hthAttack = (env: QueryEnv, hex: HexId, attackers: PieceId[], targets: PieceId[]): boolean =>
  gurkhaHth(env, hex) && [...attackers, ...targets].every((id) => !!env.state.pieces[id] && !hthBarredFor(env, env.state.pieces[id]!));

/** The minor nation a side's Allied Minor forces belong to (`SideSetup.minorNation`), if any. */
export const minorNationOf = (env: QueryEnv, side: SideId): MinorNation | undefined => sideSetup(env, side).minorNation;

/** Whether every counter of `side`'s OB is Italian (A25.9 "an all-Italian OB"), reinforcements included. */
export function allItalianOb(env: QueryEnv, side: SideId): boolean {
  const counters = statics(env).counters;
  const nats = statics(env)
    .scenario.forces.filter((f) => f.side === side)
    .flatMap((f) => f.units.flatMap((u) => [u.def, ...(u.withSw ?? [])]))
    .map((d) => counters[d]?.nationality)
    .filter((n): n is string => !!n && n !== 'x');
  return nats.length > 0 ? nats.every((n) => n === 'it') : sideNationalities(env, side).every((n) => n === 'it');
}

/** Whether a broken Allied Minor MMC has A25.9's +1: Greek or Yugoslav, opposing an all-Italian OB. */
export function minorVsItalians(env: QueryEnv, p: Piece): boolean {
  const m = mmc(env, p);
  if (!m || m.nationality !== 'al') return false;
  const nation = minorNationOf(env, p.side);
  return (nation === 'greek' || nation === 'yugoslav') && allItalianOb(env, otherSide(env.state, p.side));
}

const troopParams = (env: QueryEnv, module: string): TroopSsrParams[] => ssrsOf<TroopSsrParams>(env, module).filter((q) => !!q);

export const aslNationalityModule: RuleModule = {
  id: 'asl.nationality',
  ref: 'ASLRB A25.01, A25.11, A25.111, A25.13, A25.2, A25.211, A25.212, A25.43, A25.44, A25.64, A25.9',
  summary: 'German and Russian distinctions: SS, Late War SS, Assault Engineers, Volksgrenadiers, elite formations, Russian SMG squads and Early War Doctrine; Gurkhas (Hand-to-Hand, Commandos), ANZAC, Lax Italians, the Greek and Yugoslav broken Morale.',
  requires: ['sk1.fire', 'sk1.movement', 'sk1.cc', 'asl.disruption', 'asl.heatOfBattle'],
  install(r) {
    r.contribute({
      id: 'asl.nationality.ssAssaultFire',
      query: 'unit.assaultFire',
      layer: 10,
      ref: 'ASLRB A25.11',
      label: 'Assault Fire (SS, 1944-45)',
      when: ({ unit }, env) => !!env.state.pieces[unit] && ssAssaultFire(env, env.state.pieces[unit]!),
      apply: () => true,
    });
    r.contribute({
      id: 'asl.nationality.ssNotDisrupted',
      query: 'unit.disruptionExempt',
      ref: 'ASLRB A25.11, A19.12',
      apply: (v, { unit }, env) => {
        if (v) return v;
        const p = env.state.pieces[unit];
        return p && isSsUnit(env, p) && opposesRussians(env, p) ? 'SS opposed by Russians: only broken, never Disrupted (ASLRB A25.11, A19.12)' : null;
      },
    });
    // A25.01: an Assault Engineer's printed SMOKE exponent "may not be increased further".
    r.contribute({
      id: 'asl.nationality.aeSmokeCap',
      query: 'unit.smoke',
      layer: Layer.Clamp,
      ref: 'ASLRB A25.01',
      when: ({ unit }, env) => !!env.state.pieces[unit] && isAssaultEngineer(env.state.pieces[unit]!),
      apply: (v, { unit }, env) => Math.min(v, (mmc(env, env.state.pieces[unit]!) as MmcDef | undefined)?.smoke ?? 0),
    });
    r.contribute({
      id: 'asl.nationality.smgHardening',
      query: 'unit.hardenTo',
      ref: 'ASLRB A25.211',
      apply: (v, { unit }, env) => {
        const p = env.state.pieces[unit];
        if (!p || !smgHardening(env, p)) return v;
        return p.defId === 'ru.426' ? 'ru.447' : 'ru.237h';
      },
    });
    r.contribute({
      id: 'asl.nationality.eliteFormation',
      query: 'ammo.depletion',
      layer: Layer.Add,
      ref: 'ASLRB A25.11, A25.2, C8.2',
      label: ({ gun }, env) => `+1 ${eliteFormationOf(env, env.state.pieces[gun]!)?.formation ?? 'Elite formation'} (A25.11, A25.2)`,
      when: ({ gun }, env) => !!env.state.pieces[gun] && !!eliteFormationOf(env, env.state.pieces[gun]!),
      apply: (v) => v + 1,
    });
    // A25.212: -1 to every CC attack vs a Russian 4-2-6/2-2-6, not on top of a capture attempt's -1 (vs Inexperienced).
    r.contribute({
      id: 'asl.nationality.ewdCc',
      query: 'cc.targetDrm',
      ref: 'ASLRB A25.212',
      label: '-1 Early War Doctrine (A25.212)',
      when: ({ target, capture }, env) => {
        const t = env.state.pieces[target];
        return !!t && EWD_TARGETS.has(t.defId) && earlyWarDoctrine(env, t.side) && !(capture && env.query('unit.inexperienced', { unit: target }, false));
      },
      apply: (v) => v - 1,
    });
    r.contribute({ id: 'asl.nationality.ewdAfvFirst', query: 'vehicle.cannotStart', ref: 'ASLRB A25.212', apply: (v, { vehicle }, env) => v ?? ewdAfvIllegal(env, vehicle) });

    // ---------------------------------------------------------------- A25.43 Gurkhas, A25.44 ANZAC: the SSR's units
    for (const [tag, module] of [
      [GURKHA, GURKHA_MODULE],
      [ANZAC, ANZAC_MODULE],
    ] as const) {
      r.replace<{ piece: Piece }>({
        id: `asl.nationality.${tag}`,
        event: 'piece.created',
        when: (env, ev) => {
          const p = ev.payload.piece;
          if (p.tags[tag] === true) return false;
          const d = statics(env).counters[p.defId];
          if (!d || (d.kind !== 'squad' && d.kind !== 'hs' && d.kind !== 'crew' && d.kind !== 'leader')) return false;
          return troopParams(env, module).some((q) => q.side === p.side && (!q.defs || q.defs.includes(p.defId)));
        },
        replace: (_env, ev) => [{ ...ev, payload: { ...ev.payload, piece: { ...ev.payload.piece, tags: { ...ev.payload.piece.tags, [tag]: true } } } } as GameEvent],
      });
    }
    // H1.24: a Commando's ELR is 5 (A25.43: Gurkhas "unless Green").
    r.contribute({
      id: 'asl.nationality.gurkhaElr',
      query: 'unit.elr',
      ref: 'ASLRB A25.43, H1.24',
      layer: Layer.Base,
      apply: (v, { unit }, env) => (env.state.pieces[unit] && gurkhaCommando(env, env.state.pieces[unit]!) ? 5 : v),
    });
    r.contribute({
      id: 'asl.nationality.gurkhaNotDisrupted',
      query: 'unit.disruptionExempt',
      ref: 'ASLRB A25.43, A19.12',
      apply: (v, { unit }, env) => v ?? (env.state.pieces[unit] && isGurkha(env.state.pieces[unit]!) ? 'Gurkha: only broken, never Disrupted (ASLRB A25.43, A19.12)' : null),
    });

    // ---------------------------------------------------------------- A25.43 Hand-to-Hand at the Gurkha player's option
    r.event<GurkhaHthEvent>({ type: GURKHA_HTH_EVENT, apply() {} });
    r.action<Action & { hex: HexId }>({
      type: 'cc.handToHand',
      decisionKinds: [CC_DECLARE],
      legal(env, d) {
        const hex = ccStateOf(env)?.hex;
        return hex && !gurkhaHthIllegal(env, d.owner, hex) ? [{ type: 'cc.handToHand', hex }] : [];
      },
      validate: (env, a, d) => gurkhaHthIllegal(env, d.owner, a.hex),
      resolve(ctx, a, d) {
        ctx.emit('hex.marker', { hex: a.hex, key: HTH_MARKER, value: GURKHA_HTH });
        ctx.emit(GURKHA_HTH_EVENT, { hex: a.hex, side: d.owner } satisfies GurkhaHthEvent);
      },
    });
    r.contribute({
      id: 'asl.nationality.hthKill',
      query: 'cc.kill',
      ref: 'ASLRB A25.43, J2.31',
      label: 'Hand-to-Hand',
      when: ({ hex, attackers, targets }, env) => hthAttack(env, hex, attackers, targets),
      apply: (_v, { odds }, env) => statics(env).tables.ccKillHth(odds),
    });
    r.contribute({
      id: 'asl.nationality.gurkhaHthDrm',
      query: 'cc.drm',
      ref: 'ASLRB A25.43',
      label: '-1 Gurkha Hand-to-Hand (A25.43)',
      when: ({ hex, attackers, targets }, env) => {
        if (!hthAttack(env, hex, attackers, targets)) return false;
        const armed = attackers.map((a) => env.state.pieces[a]!).filter((p) => isGurkha(p) && isInfantry(env, p) && !isPinned(p) && !isUnarmed(env, p));
        return armed.length > 0 && targets.every((t) => isInfantry(env, env.state.pieces[t]!));
      },
      apply: (v) => v - 1,
    });
    // J2.31: Hand-to-Hand lasts "as long as that Melee exists in that Location": the marker goes once neither a CC nor a Melee
    // counter is left there (the Location's CC over without a Melee, or its Melee ended).
    const sweep = (ctx: Ctx) => {
      const current = ccStateOf(ctx)?.hex;
      for (const [hex, m] of Object.entries(ctx.state.hexMarkers).sort()) {
        if (m[HTH_MARKER] === GURKHA_HTH && hex !== current && !m['cc'] && !m['melee']) ctx.emit('hex.marker', { hex, key: HTH_MARKER, value: null });
      }
    };
    r.on<{ key: string }>({ id: 'asl.nationality.hthEnd', event: 'hex.marker', handler: (ctx, ev) => (ev.payload.key === 'cc' || ev.payload.key === 'melee' ? sweep(ctx) : undefined) });
    r.on({ id: 'asl.nationality.hthEndCc', event: 'sk1.cc.state', handler: (ctx) => sweep(ctx) });

    // ---------------------------------------------------------------- A25.9: Greek and Yugoslav forces vs an all-Italian OB
    r.contribute({
      id: 'asl.nationality.minorVsItalians',
      query: 'unit.morale',
      ref: 'ASLRB A25.9',
      label: '+1 broken vs an all-Italian OB (A25.9)',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && isBroken(p) && minorVsItalians(env, p);
      },
      apply: (v) => v + 1,
    });
  },
};
