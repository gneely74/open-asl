import { Layer, type Ctx, type GameEvent, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { defOf, statics } from '../common/pieces';
import { T, isBroken, isCx, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { cowerExempt } from './cowering';
import { DISRUPTED } from './disruption';
import { isFanatic } from './fanatic';
import {
  HARDENED_EVENT,
  HARDEN_DECISION,
  HOB_EFFECT,
  HOB_HARDENED,
  type HardenAction,
  type HardenQuestion,
  type HardenedEvent,
  type HardenedFn,
  type HobEffectFn,
} from './heatOfBattle';
import { isAirborne, isAnzac, isGurkha, isItalian as isItalianBase, isAlliedMinor as isAlliedMinorBase, nationalityYear } from './nationalities';
import { isLax, isStealthy } from './stealth';

/**
 * Full ASL Remaining Nationalities (ASLRB A25.24, A25.5–A25.8, A25.9).
 *
 * Complements `asl/nationalities.ts` without duplicating or conflicting with its hooks:
 * - A25.24 Partisans: Stealthy while in Good Order, ELR 5, never surrender by RtPh method,
 *   never Disrupted, HoB Surrender treated as Berserk (A15.1), neither elite (including SMC)
 *   nor Inexperienced for any purpose, isolated leadership (no leadership effect over
 *   non-Partisans and vice versa), red TH# for ordnance [EXC: ATR/MG].
 * - A25.5 French (incl. A25.53 Free French): Green 4-3-7 reservists (A25.51), vehicles use
 *   red TH# / other ordnance black TH# (A25.52), Free French squads gain Assault Fire in/after
 *   12/43 and WP placement beginning in 1944 (A25.53).
 * - A25.6 Italian (incl. A25.66 Eritrean): Elite 4-4-7/2-4-7/2-2-7 only, only elite squads may
 *   Deploy (A25.61), non-elite Lax (A25.64, handled in `asl/nationalities.ts`) and 1PAATC
 *   (A25.65), no +1 capture CC DRM vs non-elite & never escape (A25.63), HoB Surrender on
 *   Final DR >= 10 (A15.1), red TH# (A25.6); Eritrean exceptions (A25.66).
 * - A25.7 Finnish: Self-Rally capable during any RPh [EXC: Conscript 4-3-7/2-2-7] (A25.7;
 *   standard A10.63 +1 Self-Rally DRM still applies), immune to Cowering [EXC: Conscripts]
 *   (A25.7, A7.9), Stealthy if Elite/1st-Line (A25.7), ski-capable (A25.7, E4.2), no Field
 *   Promotion (A25.71, A18.2), 1st-Line MMC Battle Hardens to Fanatic (A25.72), 1st-Line
 *   elite FT/DC usage (A25.74), Sissi 8-3-8/3-3-8 (A25.73), red TH# (A25.79).
 * - A25.8 Axis Minors & A25.9 Allied Minors: broken Morale -1 for non-elite Axis Minor squads
 *   (with home-defense / Hungarian-vs-Romanian +1 exceptions), 1PAATC (A25.81/A25.91), no
 *   escape [EXC: own borders vs Russians] & non-elite HoB Surrender on >= 10 (A25.82).
 */

export const NATIONALITY_EXTRAS_EXT = 'asl.nationalityExtras';

export const NAT_EXTRA_TAG = {
  partisan: 'partisan',
  finnish: 'finnish',
  french: 'french',
  freeFrench: 'freeFrench',
  vichyFrench: 'vichyFrench',
  eritrean: 'eritrean',
  romanian: 'romanian',
  hungarian: 'hungarian',
} as const;

export const NAT_EXTRA_SSR = {
  partisan: ['partisan', 'partisans'],
  freeFrench: ['free-french', 'freeFrench'],
  eritrean: ['eritrean'],
  axisMinor: ['axis-minor', 'axisMinor'],
} as const;

export interface NationalityExtrasSsrParams {
  side?: SideId;
  defs?: string[];
  subtype?: 'romanian' | 'hungarian' | 'slovakian' | 'croatian' | 'bulgarian';
  homeDefense?: boolean;
  hungarianVsRomanian?: boolean;
  vsRussians?: boolean;
}

export interface PartisanCapabilities {
  /** A25.24: Stealthy while in Good Order (unbroken, unpinned, non-CX, non-Lax). */
  stealthy: boolean;
  /** A25.24: ELR 5 regardless of allied scenario ELR. */
  elr: 5;
  /** A25.24 / A15.1: Never surrenders by RtPh method; HoB Surrender becomes Berserk. */
  noRtPhSurrender: true;
  /** A25.24: Never becomes Disrupted. */
  noDisruption: true;
  /** A25.24: Considered neither elite (including SMC) nor Inexperienced for any purpose. */
  neverElite: true;
  neverInexperienced: true;
  /** A25.24: Partisan leaders have no leadership effect over non-Partisans (and vice versa). */
  isolatedLeadership: true;
  /** A25.242: Ordnance uses red To Hit Numbers [EXC: ATR/MG]. */
  redThNumbers: true;
  /** A15.1: +1 Heat of Battle DRM. */
  hobDrm: 1;
}

export interface FinnishCapabilities {
  /** A25.7: Self-Rally capable during any RPh [EXC: Conscript squads/HS (4-3-7/2-2-7)]. */
  selfRallyCapable: boolean;
  /** A10.63 / A25.7: Extra nationality DRM on Self-Rally (0; A10.63 +1 still applies). */
  selfRallyExtraDrm: 0;
  /** A25.7 / A7.9: Immune to Cowering results [EXC: Conscripts]. */
  cowerImmune: boolean;
  /** A25.7: Stealthy if Elite/1st-Line (or SMC) when Good Order, unpinned, non-CX, non-Lax. */
  stealthy: boolean;
  /** A25.7 / E4.2: All Finnish units are ski-capable. */
  skiCapable: true;
  /** A25.71 / A18.2: Finns are not eligible for Field Promotion. */
  noFieldPromotion: true;
  /** A25.71: Squads may Deploy without a leader (1TC) and Recombine without a leader. */
  leaderlessDeployAndRecombine: true;
  /** A25.72: Finnish 1st-Line MMC that Battle Hardens becomes Fanatic (A10.8). */
  firstLineBattleHardensToFanatic: boolean;
  /** A25.74: Finnish 1st-Line Personnel may use FT and DC as if Elite. */
  eliteFtDcUsage: boolean;
  /** A1.22 / A7.34: Spraying Fire capability (underlined Range on counter, e.g. 6-4-8, 8-3-8). */
  sprayingFire: boolean;
  /** A25.73: Sissi elite unit (8-3-8 squad / 3-3-8 HS). */
  sissi: boolean;
  /** A25.79: Ordnance uses red TH# [EXC: ATR/MG]. */
  redThNumbers: true;
  /** A15.1: -1 Heat of Battle DRM. */
  hobDrm: -1;
}

export interface ItalianCapabilities {
  /** A25.61: Only 4-4-7, 2-4-7, 2-2-7 (quality 'E') are elite MMC; SMC are elite per A1.11. */
  elite: boolean;
  /** A25.66: Eritrean troops treated as Italian with specific exceptions. */
  eritrean: boolean;
  /** A25.61: Only elite Italian squads may Deploy [EXC: A20.5, A21.22]. */
  mayDeploy: boolean;
  /** A25.64: Non-elite Italian units are always Lax [EXC: Eritrean, A25.66]. */
  lax: boolean;
  /** A25.65: Non-elite Italian troops must pass a 1PAATC (+1 DRM) [EXC: Eritrean, A25.66]. */
  paatcPenalty: 0 | 1;
  /** A25.63: +1 CC capture DRM does not apply vs non-elite Italian defenders. */
  noCaptureDrmPenalty: boolean;
  /** A25.63: Once captured, no Italian unit will attempt escape (A20.55). */
  neverEscapes: true;
  /** A15.1 / A15.4: Non-elite Italians surrender on Final HoB DR >= 10. */
  hobSurrenderOnTen: boolean;
  /** A25.6: Ordnance uses red TH# [EXC: ATR/MG]. */
  redThNumbers: true;
  /** A15.1: +3 Heat of Battle DRM. */
  hobDrm: 3;
}

export interface MinorNationalityCapabilities {
  nationality: 'fr' | 'al' | 'ax';
  /** A25.53: Free French force. */
  freeFrench: boolean;
  /** A25.53 / A25.9: Assault Fire granted by nationality/date (Free French >= 12/43; Polish/Belgian SSR). */
  assaultFire: boolean;
  /** A25.53: Free French squads may place WP beginning in 1944. */
  wpCapable: boolean;
  /** A25.8 / A25.9: Broken-side Morale delta for squads (-1 default minor penalty, +1 home defense/Hun-vs-Rom, 0 otherwise). */
  brokenMoraleAdjustment: -1 | 0 | 1;
  /** A25.81 / A25.91: +1 PAATC DRM (1PAATC) for non-elite Allied/Axis Minors [EXC: 1st-Line Romanian >= 7/43]. */
  paatcPenalty: 0 | 1;
  /** A25.82: Non-elite Axis Minors surrender on Final HoB DR >= 10 [EXC: Hungarian vs Romanian]. */
  hobSurrenderOnTen: boolean;
  /** A25.82: Axis Minors do not attempt escape [EXC: within own national borders vs Russians]. */
  neverEscapes: boolean;
  /** A25.52 / A25.83: Whether non-vehicle ordnance uses red TH# (French: black; Axis Minor: red). */
  ordnanceRedTh: boolean;
  /** A15.1: Nationality HoB DRM (+1 French, +2 Allied Minor, +3 Axis Minor). */
  hobDrm: 1 | 2 | 3;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const FINNISH_SISSI_PREFIXES = ['fi.838', 'fi.338h'] as const;
const FINNISH_SPRAYING_PREFIXES = ['fi.648', 'fi.548', 'fi.838'] as const;

const ssrEntries = (env: QueryEnv, modules: readonly string[]): NationalityExtrasSsrParams[] =>
  statics(env)
    .scenario.ssr.filter((s) => modules.includes(s.module))
    .map((s) => (s.params ?? {}) as unknown as NationalityExtrasSsrParams);

const ssrMatches = (env: QueryEnv, modules: readonly string[], side: SideId, defId: string): boolean =>
  ssrEntries(env, modules).some((q) => (!q.side || q.side === side) && (!q.defs || q.defs.includes(defId)));

/** Parse scenario year and month (1–12), or null if unparseable. */
function scenarioYearMonth(env: QueryEnv): { year: number; month: number | null } | null {
  const raw = statics(env).scenario.date ?? '';
  const year = nationalityYear(env);
  if (year === null) return null;
  const slash = /\b(\d{1,2})\/(19\d\d|\d\d)\b/.exec(raw);
  if (slash) {
    const m = Number(slash[1]);
    if (m >= 1 && m <= 12) return { year, month: m };
  }
  const lower = raw.toLowerCase();
  for (const [name, num] of Object.entries(MONTH_NAMES)) {
    if (new RegExp(`\\b${name}\\b`).test(lower)) return { year, month: num };
  }
  return { year, month: null };
}

/** True when scenario date is in/after the given (year, month). */
function isOnOrAfter(env: QueryEnv, targetYear: number, targetMonth: number): boolean {
  const ym = scenarioYearMonth(env);
  if (!ym) return false;
  if (ym.year > targetYear) return true;
  if (ym.year < targetYear) return false;
  return ym.month !== null && ym.month >= targetMonth;
}

// ---------------------------------------------------------------- Pure Nationality Predicates

/** A25.24: Partisan unit (`nationality === 'pa'`, `pa.` counter, `partisan` tag, or SSR). */
export function isPartisan(env: QueryEnv, p: Piece): boolean {
  const nat = defOf(env, p).nationality;
  if (nat === 'pa' || nat === 'partisan' || p.defId.startsWith('pa.')) return true;
  if (p.tags[NAT_EXTRA_TAG.partisan] === true) return true;
  return ssrMatches(env, NAT_EXTRA_SSR.partisan, p.side, p.defId);
}

/** A25.6: Italian unit (`nationality === 'it'`). */
export const isItalian = (env: QueryEnv, p: Piece): boolean => isItalianBase(env, p);

/** A25.66: Eritrean unit (treated as Italian except as stated in A25.66). */
export function isEritrean(env: QueryEnv, p: Piece): boolean {
  if (!isItalian(env, p)) return false;
  if (p.tags[NAT_EXTRA_TAG.eritrean] === true) return true;
  return ssrMatches(env, NAT_EXTRA_SSR.eritrean, p.side, p.defId);
}

/** A25.53: Free French unit (`service.armies[side] === 'free-french'`, `freeFrench` tag, or SSR). */
export function isFreeFrench(env: QueryEnv, p: Piece): boolean {
  if (p.tags[NAT_EXTRA_TAG.freeFrench] === true) return true;
  if (statics(env).scenario.service?.armies?.[p.side] === 'free-french') return true;
  return ssrMatches(env, NAT_EXTRA_SSR.freeFrench, p.side, p.defId);
}

/** A25.5: French unit (`nationality === 'fr'`, Free French, Vichy French, or `french` tag). */
export function isFrench(env: QueryEnv, p: Piece): boolean {
  const nat = defOf(env, p).nationality;
  if (nat === 'fr' || p.defId.startsWith('fr.')) return true;
  if (p.tags[NAT_EXTRA_TAG.french] === true || p.tags[NAT_EXTRA_TAG.vichyFrench] === true) return true;
  return isFreeFrench(env, p);
}

/** A25.9: Allied Minor unit (`nationality === 'al'`). */
export const isAlliedMinor = (env: QueryEnv, p: Piece): boolean => isAlliedMinorBase(env, p);

/** A25.8: Axis Minor unit (`nationality === 'ax'`). */
export const isAxisMinor = (env: QueryEnv, p: Piece): boolean => defOf(env, p).nationality === 'ax';

/** A25.7: Finnish unit (`nationality === 'fi'`, `fi.` counter, or `finnish` tag). */
export function isFinnish(env: QueryEnv, p: Piece): boolean {
  const nat = defOf(env, p).nationality;
  if (nat === 'fi' || p.defId.startsWith('fi.')) return true;
  return p.tags[NAT_EXTRA_TAG.finnish] === true;
}

// ---------------------------------------------------------------- Internal Helpers

/** A25.7: Whether a Finnish Personnel unit is a Conscript MMC (4-3-7/2-2-7), excluded from Self-Rally & Cower immunity. */
function isFinnishConscript(env: QueryEnv, p: Piece): boolean {
  if (!isFinnish(env, p)) return false;
  const m = mmc(env, p);
  return !!m && m.quality === 'C';
}

/** A25.7: Finnish Personnel [EXC: Conscripts] may attempt Self-Rally during any RPh. */
function isFinnishSelfRallyCapable(env: QueryEnv, p: Piece): boolean {
  if (!isFinnish(env, p)) return false;
  if (smc(env, p)) return true;
  const m = mmc(env, p);
  return !!m && m.quality !== 'C';
}

/** A25.7 / A7.9: Finnish Personnel [EXC: Conscripts] are immune to Cowering results. */
function isFinnishCowerImmune(env: QueryEnv, p: Piece): boolean {
  return isFinnishSelfRallyCapable(env, p);
}

/** A25.74: Finnish 1st-Line Personnel may use FT and DC as if Elite. */
function isFinnishFirstLine(env: QueryEnv, p: Piece): boolean {
  if (!isFinnish(env, p)) return false;
  const m = mmc(env, p);
  return !!m && m.quality === '1';
}

/** Axis Minor SSR entry matching `p` (A25.8). */
function axisMinorSsrFor(env: QueryEnv, p: Piece): NationalityExtrasSsrParams | undefined {
  if (!isAxisMinor(env, p)) return undefined;
  return ssrEntries(env, NAT_EXTRA_SSR.axisMinor).find((q) => (!q.side || q.side === p.side) && (!q.defs || q.defs.includes(p.defId)));
}

/** A25.8: Whether an Axis Minor unit gets +1 broken Morale (home defense SSR or Hungarian vs Romanian). */
function axisMinorBrokenMoraleBonus(env: QueryEnv, p: Piece): boolean {
  const ssr = axisMinorSsrFor(env, p);
  return !!ssr && (ssr.homeDefense === true || ssr.hungarianVsRomanian === true);
}

/** Apply an overridden Battle Hardening result with the same contract as `asl/heatOfBattle.ts`. */
function applyBattleHardenOverride(ctx: Ctx, unit: PieceId, to: string) {
  const p = pieceOf(ctx, unit);
  if (to === 'fanatic' && isFanatic(p) && !isBroken(p) && !isPinned(p)) return;
  const answer = (ctx.answer() ??
    ctx.suspend({
      kind: HARDEN_DECISION,
      owner: p.side,
      deadlineClass: 'interrupt',
      data: { unit, from: p.defId, to } satisfies HardenQuestion as unknown as Record<string, unknown>,
    })) as HardenAction;
  const accepted = answer.accept !== false;
  ctx.emit(HARDENED_EVENT, { unit, from: p.defId, to, accepted } satisfies HardenedEvent);
  if (!accepted) return;
  if (to !== 'fanatic') ctx.emit('piece.replaced', { id: unit, defId: to, from: p.defId, reason: 'bh' });
  setTags(ctx, unit, { [T.broken]: null, [T.dm]: null, [T.pinned]: null, [DISRUPTED]: null, ...(to === 'fanatic' ? { fanatic: true } : {}) });
  ctx.proc<HardenedFn>(HOB_HARDENED)(ctx, unit, to);
}

// ---------------------------------------------------------------- Pure Capability Helpers

/**
 * Extra nationality Self-Rally DRM adjustment (ASLRB A10.63, A25.7).
 *
 * Per eASLRB v3.15 A10.63, all units attempting Self-Rally incur the +1 Self-Rally DRM
 * (`sk1.rally.self`). Neither A25.24 (Partisans) nor A25.7 (Finns) waives that +1 DRM;
 * Finns instead gain universal Self-Rally capability (`unit.selfRally`, EXC: Conscripts).
 */
export function nationalitySelfRallyDrm(_env: QueryEnv, _p: Piece): number {
  return 0;
}

/**
 * Whether `p` is Stealthy by A25.24 (Partisans) or A25.7 (Finnish Elite/1st-Line).
 * Requires Good Order (unbroken, not in Melee), unpinned, non-CX, and non-Lax (A11.17).
 */
export function nationalityIsStealthy(env: QueryEnv, p: Piece): boolean {
  if (isBroken(p) || !isGoodOrder(env, p) || isPinned(p) || isCx(p) || isLax(env, p)) return false;
  // A25.24: Partisans are considered Stealthy while in Good Order.
  if (isPartisan(env, p)) return true;
  // A25.7: Finnish Personnel are Stealthy if Elite/1st-Line (SMC are Elite per A1.11).
  if (isFinnish(env, p)) {
    if (smc(env, p)) return true;
    const m = mmc(env, p);
    return !!m && (m.quality === 'E' || m.quality === '1');
  }
  return false;
}

/** ASLRB A25.24 Partisan capabilities for `p`, or null if `p` is not a Partisan. */
export function partisanCapabilities(env: QueryEnv, p: Piece): PartisanCapabilities | null {
  if (!isPartisan(env, p)) return null;
  return {
    stealthy: nationalityIsStealthy(env, p),
    elr: 5,
    noRtPhSurrender: true,
    noDisruption: true,
    neverElite: true,
    neverInexperienced: true,
    isolatedLeadership: true,
    redThNumbers: true,
    hobDrm: 1,
  };
}

/** ASLRB A25.7 Finnish capabilities for `p`, or null if `p` is not Finnish. */
export function finnishCapabilities(env: QueryEnv, p: Piece): FinnishCapabilities | null {
  if (!isFinnish(env, p)) return null;
  const m = mmc(env, p);
  const nonConscript = !isFinnishConscript(env, p);
  const firstLine = !!m && m.quality === '1';
  const sissi = FINNISH_SISSI_PREFIXES.some((pre) => p.defId.startsWith(pre));
  const sprayingFire = !!m && (!!m.sprayingFire || FINNISH_SPRAYING_PREFIXES.some((pre) => p.defId.startsWith(pre)));
  return {
    selfRallyCapable: nonConscript,
    selfRallyExtraDrm: 0,
    cowerImmune: nonConscript,
    stealthy: nationalityIsStealthy(env, p),
    skiCapable: true,
    noFieldPromotion: true,
    leaderlessDeployAndRecombine: true,
    firstLineBattleHardensToFanatic: firstLine,
    eliteFtDcUsage: firstLine || (!!m && m.quality === 'E') || !!smc(env, p),
    sprayingFire,
    sissi,
    redThNumbers: true,
    hobDrm: -1,
  };
}

/** ASLRB A25.6 Italian capabilities for `p`, or null if `p` is not Italian. */
export function italianCapabilities(env: QueryEnv, p: Piece): ItalianCapabilities | null {
  if (!isItalian(env, p)) return null;
  const m = mmc(env, p);
  const elite = !!smc(env, p) || m?.quality === 'E';
  const eritrean = isEritrean(env, p);
  return {
    elite,
    eritrean,
    mayDeploy: !!m && m.kind === 'squad' && elite,
    lax: !elite && !eritrean,
    paatcPenalty: !elite && !eritrean ? 1 : 0,
    noCaptureDrmPenalty: !elite,
    neverEscapes: true,
    hobSurrenderOnTen: !elite,
    redThNumbers: true,
    hobDrm: 3,
  };
}

/** ASLRB A25.5 (French), A25.8 (Axis Minor), and A25.9 (Allied Minor) capabilities for `p`, or null. */
export function minorNationalityCapabilities(env: QueryEnv, p: Piece): MinorNationalityCapabilities | null {
  const m = mmc(env, p);
  const elite = !!smc(env, p) || m?.quality === 'E';

  if (isFrench(env, p)) {
    const freeFrench = isFreeFrench(env, p);
    const year = nationalityYear(env);
    return {
      nationality: 'fr',
      freeFrench,
      assaultFire: freeFrench && !!m && m.kind === 'squad' && isOnOrAfter(env, 1943, 12),
      wpCapable: freeFrench && !!m && m.kind === 'squad' && year !== null && year >= 1944,
      brokenMoraleAdjustment: 0,
      paatcPenalty: 0,
      hobSurrenderOnTen: false,
      neverEscapes: false,
      ordnanceRedTh: false,
      hobDrm: 1,
    };
  }

  if (isAxisMinor(env, p)) {
    const ssr = axisMinorSsrFor(env, p);
    const homeBonus = axisMinorBrokenMoraleBonus(env, p);
    const romanian1stLineLate =
      (ssr?.subtype === 'romanian' || p.tags[NAT_EXTRA_TAG.romanian] === true) &&
      !!m &&
      m.quality === '1' &&
      isOnOrAfter(env, 1943, 7);
    const brokenMoraleAdjustment: -1 | 0 | 1 =
      !m || m.kind !== 'squad' ? 0 : homeBonus ? 1 : !elite ? -1 : 0;
    return {
      nationality: 'ax',
      freeFrench: false,
      assaultFire: !!m?.assaultFire,
      wpCapable: false,
      brokenMoraleAdjustment,
      paatcPenalty: !elite && !romanian1stLineLate ? 1 : 0,
      hobSurrenderOnTen: !elite && ssr?.hungarianVsRomanian !== true,
      neverEscapes: !(ssr?.homeDefense === true && ssr?.vsRussians === true),
      ordnanceRedTh: true,
      hobDrm: 3,
    };
  }

  if (isAlliedMinor(env, p)) {
    return {
      nationality: 'al',
      freeFrench: false,
      assaultFire: !!m?.assaultFire,
      wpCapable: false,
      brokenMoraleAdjustment: !!m && m.kind === 'squad' ? -1 : 0,
      paatcPenalty: !elite ? 1 : 0,
      hobSurrenderOnTen: false,
      neverEscapes: false,
      ordnanceRedTh: false,
      hobDrm: 2,
    };
  }

  return null;
}

// ---------------------------------------------------------------- Rule Module

export const aslNationalityExtrasModule: RuleModule = {
  id: NATIONALITY_EXTRAS_EXT,
  ref: 'ASLRB A25.24, A25.5–A25.8',
  summary:
    'Remaining Chapter A Nationalities: Partisans (A25.24), French/Free French (A25.5), Italian/Eritrean (A25.6), Finnish (A25.7), and Axis/Allied Minors (A25.8–A25.9).',
  requires: [
    'sk1.status',
    'sk1.morale',
    'sk1.rally',
    'sk1.fire',
    'sk1.cc',
    'asl.stealth',
    'asl.cowering',
    'asl.disruption',
    'asl.surrender',
    'asl.heatOfBattle',
    'asl.cc',
    'asl.nationalities',
  ],
  install(r) {
    // ---------------------------------------------------------------- A25.24 / A25.7: Ambush Stealthy (-1 dr)
    r.contribute({
      id: 'asl.natExtras.ambush.stealthy',
      query: 'cc.ambushDrm',
      layer: 0,
      ref: 'ASLRB A11.17, A25.24, A25.7',
      label: '-1 Stealthy (Partisan/Finnish)',
      when: ({ units }, env) =>
        !units.some((u) => isStealthy(env, pieceOf(env, u))) &&
        !units.some((u) => {
          const p = pieceOf(env, u);
          return isAirborne(env, p) || isAnzac(env, p) || isGurkha(env, p);
        }) &&
        units.some((u) => nationalityIsStealthy(env, pieceOf(env, u))),
      apply: (v) => v - 1,
    });

    // ---------------------------------------------------------------- A25.7: Finnish Self-Rally capability
    r.contribute({
      id: 'asl.natExtras.finnish.selfRally',
      query: 'unit.selfRally',
      ref: 'ASLRB A25.7, A10.6',
      layer: Layer.Clamp,
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && isFinnishSelfRallyCapable(env, p);
      },
      apply: () => true,
    });

    // ---------------------------------------------------------------- A25.7 / A7.9: Finnish Cowering immunity
    r.contribute({
      id: 'asl.natExtras.finnish.noCower',
      query: 'fire.cowerShift',
      layer: 901,
      ref: 'ASLRB A7.9, A25.7',
      label: 'Finnish non-Conscripts immune to Cowering (A25.7)',
      apply(v, { attack }, env) {
        if (v <= 0) return v;
        const firers = [...new Set(attack.parts.map((pt) => pt.firer))].filter((id) => !!env.state.pieces[id]);
        if (firers.length === 0) return v;
        const allImmune = firers.every((id) => cowerExempt(env, id) || isFinnishCowerImmune(env, pieceOf(env, id)));
        return allImmune ? 0 : v;
      },
    });

    // ---------------------------------------------------------------- A25.74: Finnish 1st-Line elite FT/DC usage
    r.suppress<'sw.breakdown'>({
      id: 'asl.natExtras.finnish.ft-elite-sw',
      query: 'sw.breakdown',
      target: 'asl.ft.x-non-elite',
      ref: 'ASLRB A25.74',
      when: ({ user }, env) => !!user && !!env.state.pieces[user] && isFinnishFirstLine(env, pieceOf(env, user)),
    });
    r.suppress<'fire.breakdown'>({
      id: 'asl.natExtras.finnish.ft-elite-fire',
      query: 'fire.breakdown',
      target: 'sk1.breakdown.ft-non-elite',
      ref: 'ASLRB A25.74',
      when: ({ attack, sw: id }, env) => {
        const part = attack.parts.find((pt) => pt.piece === id);
        return !!part && !!env.state.pieces[part.firer] && isFinnishFirstLine(env, pieceOf(env, part.firer));
      },
    });
    r.contribute({
      id: 'asl.natExtras.finnish.dc-elite',
      query: 'dc.userXPenalty',
      ref: 'ASLRB A25.74',
      layer: Layer.Clamp,
      when: ({ user }, env) => !!env.state.pieces[user] && isFinnishFirstLine(env, pieceOf(env, user)),
      apply: () => 0,
    });

    // ---------------------------------------------------------------- A25.72: Finnish 1st-Line Battle Hardening -> Fanatic
    r.procedure<HobEffectFn>(HOB_EFFECT, (next) => (ctx, unit, result, ev) => {
      if (result === 'harden') {
        const p = ctx.state.pieces[unit];
        if (p && isFinnishFirstLine(ctx, p)) {
          applyBattleHardenOverride(ctx, unit, 'fanatic');
          return;
        }
      }
      next!(ctx, unit, result, ev);
    });

    // ---------------------------------------------------------------- A25.24: Partisan ELR 5, Not Inexperienced, No Surrender/Disruption, Isolated Leadership
    r.contribute({
      id: 'asl.natExtras.partisan.elr5',
      query: 'unit.elr',
      ref: 'ASLRB A25.24',
      layer: Layer.Base,
      when: ({ unit }, env) => !!env.state.pieces[unit] && isPartisan(env, pieceOf(env, unit)),
      apply: () => 5,
    });

    r.contribute({
      id: 'asl.natExtras.partisan.notInexperienced',
      query: 'unit.inexperienced',
      ref: 'ASLRB A25.24',
      layer: Layer.Clamp,
      when: ({ unit }, env) => !!env.state.pieces[unit] && isPartisan(env, pieceOf(env, unit)),
      apply: () => false,
    });

    r.contribute({
      id: 'asl.natExtras.partisan.hobSurrenderExempt',
      query: 'hob.surrenderExempt',
      ref: 'ASLRB A25.24, A15.1',
      apply: (v, { unit }, env) => v ?? (isPartisan(env, pieceOf(env, unit)) ? 'Partisans: never surrender (ASLRB A25.24, A15.1)' : null),
    });

    r.contribute({
      id: 'asl.natExtras.partisan.routNoSurrender',
      query: 'rout.surrenderTo',
      ref: 'ASLRB A25.24, A20.21',
      layer: Layer.Clamp,
      when: ({ unit }, env) => !!env.state.pieces[unit] && isPartisan(env, pieceOf(env, unit)),
      apply: () => null,
    });

    r.replace<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.natExtras.partisan.noDisruption',
      event: 'piece.tagged',
      when(env, ev) {
        if (ev.payload.tags[DISRUPTED] !== true) return false;
        const p = env.state.pieces[ev.payload.id];
        return !!p && isPartisan(env, p);
      },
      replace(_env, ev) {
        const rest = { ...ev.payload.tags };
        delete rest[DISRUPTED];
        return Object.keys(rest).length ? [{ ...ev, payload: { ...ev.payload, tags: rest } } as GameEvent] : [];
      },
    });

    r.contribute({
      id: 'asl.natExtras.partisan.leadership',
      query: 'unit.leadership',
      ref: 'ASLRB A25.24',
      layer: Layer.Clamp,
      when({ unit, for: target }, env) {
        if (!target) return false;
        const leader = env.state.pieces[unit];
        const recipient = env.state.pieces[target];
        if (!leader || !recipient) return false;
        return isPartisan(env, leader) !== isPartisan(env, recipient);
      },
      apply: () => 0,
    });

    r.contribute({
      id: 'asl.natExtras.partisan.rallyByLeader',
      query: 'rally.byLeaderIllegal',
      ref: 'ASLRB A25.24',
      when({ leader, unit }, env) {
        const l = env.state.pieces[leader];
        const u = env.state.pieces[unit];
        if (!l || !u) return false;
        return isPartisan(env, l) !== isPartisan(env, u);
      },
      apply: (v) => v ?? 'Partisan leaders have no leadership effect over non-Partisan units and vice versa (ASLRB A25.24)',
    });

    // ---------------------------------------------------------------- A25.53: Free French Assault Fire (in/after 12/43)
    r.contribute({
      id: 'asl.natExtras.freeFrench.assaultFire',
      query: 'unit.assaultFire',
      ref: 'ASLRB A25.53',
      layer: 10,
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        return !!m && m.kind === 'squad' && isFreeFrench(env, p) && isOnOrAfter(env, 1943, 12);
      },
      apply: () => true,
    });

    // ---------------------------------------------------------------- A25.8: Axis Minor broken-side Morale
    r.contribute({
      id: 'asl.natExtras.axisMinor.brokenMorale',
      query: 'unit.morale',
      ref: 'ASLRB A25.8',
      layer: Layer.Add,
      label: '-1 Axis Minor broken Morale (A25.8)',
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        return (
          isBroken(p) &&
          !!m &&
          m.kind === 'squad' &&
          isAxisMinor(env, p) &&
          m.quality !== 'E' &&
          m.brokenMorale >= m.morale &&
          !axisMinorBrokenMoraleBonus(env, p)
        );
      },
      apply: (v) => v - 1,
    });

    r.contribute({
      id: 'asl.natExtras.axisMinor.homeDefenseBrokenMorale',
      query: 'unit.morale',
      ref: 'ASLRB A25.8',
      layer: Layer.Add,
      label: '+1 Axis Minor home defense broken Morale (A25.8)',
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        return isBroken(p) && !!m && isAxisMinor(env, p) && axisMinorBrokenMoraleBonus(env, p);
      },
      apply: (v) => v + 1,
    });
  },
};
