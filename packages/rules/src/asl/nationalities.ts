import { Layer, type Ctx, type GameEvent, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { defOf, isVehicleDef, otherSide, statics } from '../common/pieces';
import { T, isBroken, isCx, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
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
import { isUnarmedDef } from './prisoners';
import { LAX, isLax, isStealthy } from './stealth';

/**
 * Chapter A Nationality & Unit-Class rules (ASLRB A25.01, A25.1, A25.11, A25.111, A25.12, A25.13,
 * A25.211, A25.212, A25.31, A25.42, A25.43, A25.44, A25.63, A25.64, A25.9).
 *
 * Table-driven nationality traits layered onto the existing ASL queries and procedures:
 * - A25.01 Assault Engineers: +1 Smoke exponent for SSR-designated AE squads (printed `.ae`/`.sae`
 *   counters already include their enhanced Smoke exponent), elite FT/DC usage (no non-elite X#
 *   penalty), special capabilities lost on ELR Replacement.
 * - A25.12 German Combat Engineers (8-3-8/3-3-8): ELR 5 regardless of scenario ELR; not
 *   automatically Assault Engineers unless `.ae`/`.sae` or designated by SSR.
 * - A25.11 German SS: +1 broken-side Morale for non-crew MMC not already printed on `.s`/`.sae`
 *   counters; 6-5-8 Assault Fire in 1944–45; no RtPh surrender or Disruption when opposing
 *   Russians (HoB Surrender becomes Berserk); elite FT/DC usage.
 * - A25.111 Late War SS: non-8-3-8/3-3-8 SS MMC are not underscored (subject to ELR substitution),
 *   follow Late War SS Battle Hardening progression, and lose SS status if ELR-replaced by a
 *   Conscript.
 * - A25.13 Volksgrenadier: Assault Fire for Volksgrenadier squads; Battle Hardening yields Fanatic.
 * - A25.211 Russian SMG Squads: prior to 1941 without 6-2-8/5-2-7 in the Russian OB, 4-2-6/2-2-6
 *   Battle Harden to 4-4-7/2-3-7 instead of 5-2-7/2-2-7.
 * - A25.212 Russian Early War Doctrine (SSR): -1 CC DRM against Russian 4-2-6/2-2-6, non-cumulative
 *   with the -1 capture attempt DRM.
 * - A25.31 US Paratroops (7-4-7) & A25.42 British Airborne (6-4-8) & A25.44 ANZAC: ELR 5 for
 *   7-4-7 / 6-4-8; Stealthy (-1 Ambush dr) when unbroken, unpinned, non-CX, and not Lax/Inexperienced.
 * - A25.43 Gurkha: Stealthy (unless Green/Inexperienced), -1 CC DRM (vs non-vehicle/PRC when not all
 *   Gurkhas are pinned/Unarmed), no RtPh surrender or Disruption, immune to HoB Surrender (Berserk).
 * - A25.63 / A25.64 Italian: non-elite Italians are always Lax (+1 Ambush dr); capture & escape
 *   rules live in `asl/capture.ts` and `asl/escape.ts`.
 * - A25.9 Allied Minors: broken Morale of minor country squads is 1 less than unbroken Morale
 *   (unless Greek/Yugoslavian vs an all-Italian OB or Polish Eagle); Polish/Belgian elite & 1st-Line
 *   squads gain Assault Fire when designated via SSR.
 */

export const NAT_TAG = {
  assaultEngineer: 'assaultEngineer',
  ss: 'ss',
  lateWarSs: 'lateWarSs',
  volksgrenadier: 'volksgrenadier',
  gurkha: 'gurkha',
  airborne: 'airborne',
  anzac: 'anzac',
} as const;

export const NAT_SSR = {
  assaultEngineer: ['assault-engineer', 'assaultEngineer'],
  ss: ['ss'],
  lateWarSs: ['late-war-ss', 'lateWarSs'],
  volksgrenadier: ['volksgrenadier'],
  earlyWarDoctrine: ['early-war-doctrine', 'earlyWarDoctrine'],
  airborne: ['airborne'],
  anzac: ['anzac'],
  gurkha: ['gurkha'],
  alliedMinor: ['allied-minor', 'alliedMinor'],
} as const;

export interface NationalitySsrParams {
  side?: SideId;
  defs?: string[];
  subtype?: 'greek' | 'yugoslavian' | 'polish' | 'belgian';
  assaultFire?: boolean;
  rule?: string;
}

const ELR_FIVE_PREFIXES = ['ge.838', 'ge.338h', 'am.747', 'am.337h', 'br.648', 'br.338h'] as const;
const AIRBORNE_PREFIXES = ['am.747', 'am.337h', 'br.648', 'br.338h', 'br.458para', 'br.248parah'] as const;
const RUSSIAN_SMG_PREFIXES = ['ru.628', 'ru.527'] as const;
const EARLY_WAR_CC_TARGETS: ReadonlySet<string> = new Set(['ru.426', 'ru.226h', 'ru.226']);

const PRE_1941_RU_BH: Record<string, string> = {
  'ru.426': 'ru.447',
  'ru.226h': 'ru.237h',
  'ru.226': 'ru.237h',
};

const LATE_WAR_SS_BH: Record<string, readonly string[]> = {
  'ge.447.s': ['ge.468.s', 'ge.548.s'],
  'ge.237h.s': ['ge.248h.s', 'ge.238h.s'],
  'ge.548.s': ['ge.658.s'],
  'ge.238h.s': ['ge.348h.s'],
  'ge.658.s': ['fanatic'],
  'ge.348h.s': ['fanatic'],
  'ge.838.s': ['fanatic'],
  'ge.338h.s': ['fanatic'],
};

const PRINTED_AE_RE = /\.(ae|sae)$/;
const PRINTED_SS_RE = /^ge\..*\.(s|sae)$/;

const ssrEntries = (env: QueryEnv, modules: readonly string[]): NationalitySsrParams[] =>
  statics(env)
    .scenario.ssr.filter((s) => modules.includes(s.module))
    .map((s) => (s.params ?? {}) as unknown as NationalitySsrParams);

const ssrMatches = (env: QueryEnv, modules: readonly string[], side: SideId, defId: string): boolean =>
  ssrEntries(env, modules).some((q) => (!q.side || q.side === side) && (!q.defs || q.defs.includes(defId)));

const enemySideOf = (env: QueryEnv, side: SideId): SideId | undefined =>
  env.state.sides.length >= 2 ? otherSide(env.state, side) : undefined;

const enemyIsNationality = (env: QueryEnv, side: SideId, nat: string): boolean => {
  const enemy = enemySideOf(env, side);
  if (!enemy) return false;
  const setup = statics(env).scenario.sides.find((s) => s.side === enemy);
  if (!setup) return false;
  return setup.nationality === nat || !!setup.nationalities?.includes(nat);
};

const enemyIsAllItalian = (env: QueryEnv, side: SideId): boolean => {
  const enemy = enemySideOf(env, side);
  if (!enemy) return false;
  const setup = statics(env).scenario.sides.find((s) => s.side === enemy);
  if (!setup) return false;
  const nats = setup.nationalities ?? [setup.nationality];
  return nats.length > 0 && nats.every((n) => n === 'it');
};

/** Four-digit scenario year (e.g. 1940, 1944), or null if the scenario has no parseable date. */
export function nationalityYear(env: QueryEnv): number | null {
  const m = /\b(19\d\d)\b/.exec(statics(env).scenario.date ?? '');
  return m ? Number(m[1]) : null;
}

/** A25.12: German 8-3-8 / 3-3-8 Combat Engineers (ELR 5 regardless of scenario ELR). */
export const isCombatEngineer = (_env: QueryEnv, p: Piece): boolean =>
  p.defId.startsWith('ge.838') || p.defId.startsWith('ge.338h');

/** A25.01: Assault Engineers (printed `.ae`/`.sae` counter, tag, or SSR; lost on ELR Replacement). */
export function isAssaultEngineer(env: QueryEnv, p: Piece): boolean {
  if (p.tags[NAT_TAG.assaultEngineer] === false) return false;
  if (PRINTED_AE_RE.test(p.defId) || p.tags[NAT_TAG.assaultEngineer] === true) return true;
  return ssrMatches(env, NAT_SSR.assaultEngineer, p.side, p.defId);
}

/** A25.11: German SS unit (`.s`/`.sae` counter, `ss` tag, or SS / Late War SS SSR; lost if replaced by Conscript). */
export function isSs(env: QueryEnv, p: Piece): boolean {
  if (defOf(env, p).nationality !== 'ge') return false;
  if (p.tags[NAT_TAG.ss] === false) return false;
  if (PRINTED_SS_RE.test(p.defId) || p.tags[NAT_TAG.ss] === true) return true;
  return ssrMatches(env, [...NAT_SSR.ss, ...NAT_SSR.lateWarSs], p.side, p.defId);
}

/** A25.111: Late War SS unit (SS under the `late-war-ss` / `lateWarSs` SSR or `lateWarSs` tag). */
export function isLateWarSs(env: QueryEnv, p: Piece): boolean {
  if (!isSs(env, p)) return false;
  return p.tags[NAT_TAG.lateWarSs] === true || ssrMatches(env, NAT_SSR.lateWarSs, p.side, p.defId);
}

/** A25.13: Volksgrenadier MMC (5-3-7, tag, or `volksgrenadier` SSR). */
export function isVolksgrenadier(env: QueryEnv, p: Piece): boolean {
  if (defOf(env, p).nationality !== 'ge') return false;
  if (p.defId === 'ge.537' || p.defId === 'ge.237h.vg' || p.tags[NAT_TAG.volksgrenadier] === true) return true;
  return ssrMatches(env, NAT_SSR.volksgrenadier, p.side, p.defId);
}

/** A25.43: Gurkha unit (`gurkha` tag or SSR). */
export function isGurkha(env: QueryEnv, p: Piece): boolean {
  if (p.tags[NAT_TAG.gurkha] === true) return true;
  return ssrMatches(env, NAT_SSR.gurkha, p.side, p.defId);
}

/** A25.31 / A25.42: US Paratroops (7-4-7/3-3-7) or British Airborne (6-4-8/3-3-8/4-5-8para), or `airborne` tag/SSR. */
export function isAirborne(env: QueryEnv, p: Piece): boolean {
  if (AIRBORNE_PREFIXES.some((pre) => p.defId.startsWith(pre))) return true;
  if (p.tags[NAT_TAG.airborne] === true) return true;
  return ssrMatches(env, NAT_SSR.airborne, p.side, p.defId);
}

/** A25.44: ANZAC unit (`anzac` tag or SSR). */
export function isAnzac(env: QueryEnv, p: Piece): boolean {
  if (p.tags[NAT_TAG.anzac] === true) return true;
  return ssrMatches(env, NAT_SSR.anzac, p.side, p.defId);
}

/** A25.6: Italian unit (`nationality === 'it'`). */
export const isItalian = (env: QueryEnv, p: Piece): boolean => defOf(env, p).nationality === 'it';

/** A25.64: Non-elite Italian MMC (always Lax; SMC are elite per A1.11). */
export function isNonEliteItalian(env: QueryEnv, p: Piece): boolean {
  if (!isItalian(env, p)) return false;
  const m = mmc(env, p);
  return !!m && m.quality !== 'E';
}

/** A25.9: Allied Minor unit (`nationality === 'al'`). */
export const isAlliedMinor = (env: QueryEnv, p: Piece): boolean => defOf(env, p).nationality === 'al';

/** A25.212: Russian Early War Doctrine SSR active in this scenario. */
export const earlyWarDoctrineActive = (env: QueryEnv): boolean =>
  ssrEntries(env, NAT_SSR.earlyWarDoctrine).length > 0;

/** A25.211: Scenario is prior to 1941 and the Russian OB contains no 6-2-8 or 5-2-7 squads. */
export function isPre1941WithoutSmg(env: QueryEnv): boolean {
  const year = nationalityYear(env);
  if (year === null || year >= 1941) return false;
  const hasSmgDef = (defId: string) => RUSSIAN_SMG_PREFIXES.some((pre) => defId.startsWith(pre));
  if (Object.values(env.state.pieces).some((p) => hasSmgDef(p.defId))) return false;
  for (const f of statics(env).scenario.forces) {
    for (const u of f.units) {
      if (u.count > 0 && hasSmgDef(u.def)) return false;
    }
  }
  return true;
}

/** Whether `p` is treated as Elite for FT/DC non-unqualified usage (A25.01 Assault Engineers, A25.11/A25.111 SS). */
function isEliteForSw(env: QueryEnv, p: Piece): boolean {
  const m = mmc(env, p);
  if (!m) return false;
  if (isAssaultEngineer(env, p)) return true;
  if (isSs(env, p) && m.quality !== 'C') return true;
  return false;
}

/** Whether `p` gains nationality Stealthy for Ambush (-1 dr): Airborne, ANZAC, or Gurkha, unbroken, unpinned, non-CX, non-Lax. */
function isNationalityStealthy(env: QueryEnv, p: Piece): boolean {
  if (!(isAirborne(env, p) || isAnzac(env, p) || isGurkha(env, p))) return false;
  if (isBroken(p) || isPinned(p) || isCx(p) || isLax(env, p)) return false;
  const m = mmc(env, p);
  if (m && (m.quality === 'G' || m.quality === 'C')) return false;
  return true;
}

/** Whether `p` is exempt from Disruption and RtPh/HoB Surrender by nationality (A25.11 SS vs Russians, A25.43 Gurkha). */
function nationalitySurrenderExempt(env: QueryEnv, p: Piece): string | null {
  if (isGurkha(env, p)) return 'Gurkha: never surrenders (ASLRB A25.43, A20.21)';
  if (isSs(env, p) && enemyIsNationality(env, p.side, 'ru')) return 'SS facing Russians: never surrender (ASLRB A25.11, A20.21)';
  return null;
}

/**
 * Nationality-specific Battle Hardening override (A25.13, A25.211, A25.111), or null to use the
 * counter's default `battleHardening` in `asl/heatOfBattle.ts`.
 */
export function battleHardeningOverride(env: QueryEnv, p: Piece): string | null {
  const m = mmc(env, p);
  if (!m) return null;
  // A25.13: A Volksgrenadier MMC that Battle Hardens becomes Fanatic.
  if (isVolksgrenadier(env, p)) return 'fanatic';
  // A25.211: Prior to 1941 without 6-2-8/5-2-7 in Russian OB, 4-2-6/2-2-6 Battle Harden to 4-4-7/2-3-7.
  const ruTarget = PRE_1941_RU_BH[p.defId];
  if (ruTarget && isPre1941WithoutSmg(env) && statics(env).counters[ruTarget]) return ruTarget;
  // A25.111: Late War SS Battle Hardening reverse progression.
  if (isLateWarSs(env, p)) {
    const candidates = LATE_WAR_SS_BH[p.defId];
    if (candidates) {
      for (const c of candidates) {
        if (c === 'fanatic' || statics(env).counters[c]) return c;
      }
    }
  }
  return null;
}

/** Apply an overridden Battle Hardening result with the same suspend/event/hook contract as `asl/heatOfBattle.ts`. */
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

/** Allied Minor SSR options matching a piece (A25.9). */
function alliedMinorSsrFor(env: QueryEnv, p: Piece): NationalitySsrParams | undefined {
  if (!isAlliedMinor(env, p)) return undefined;
  return ssrEntries(env, NAT_SSR.alliedMinor).find((q) => (!q.side || q.side === p.side) && (!q.defs || q.defs.includes(p.defId)));
}

/** Whether an Allied Minor squad keeps its unbroken Morale on its broken side (A25.9 EXC: Greek/Yugoslavian vs all-Italian OB, Polish Eagle). */
function alliedMinorBrokenMoraleExempt(env: QueryEnv, p: Piece): boolean {
  const ssr = alliedMinorSsrFor(env, p);
  if (!ssr) return false;
  if ((ssr.subtype === 'greek' || ssr.subtype === 'yugoslavian') && enemyIsAllItalian(env, p.side)) return true;
  const m = mmc(env, p);
  if (ssr.subtype === 'polish' && m && (m.quality === 'E' || m.quality === '1')) return true;
  return false;
}

export const aslNationalitiesModule: RuleModule = {
  id: 'asl.nationalities',
  ref: 'ASLRB A25.01, A25.1, A25.11, A25.111, A25.12, A25.13, A25.211, A25.212, A25.31, A25.42, A25.43, A25.44, A25.63, A25.64, A25.9',
  summary:
    'Chapter A Nationality & Unit-Class rules: Assault/Combat Engineers, SS & Late War SS, Volksgrenadier, Russian SMG/Early War Doctrine, Airborne/ANZAC/Gurkha, Italian Lax, and Allied Minors.',
  requires: ['sk1.status', 'sk1.morale', 'sk1.fire', 'sk1.movement', 'sk1.cc', 'asl.stealth', 'asl.disruption', 'asl.surrender', 'asl.heatOfBattle', 'asl.cc'],
  install(r) {
    // ---------------------------------------------------------------- A25.01 / A25.64: piece creation & replacement lifecycle
    r.replace<{ piece: Piece }>({
      id: 'asl.nat.created',
      event: 'piece.created',
      when(env, ev) {
        const p = ev.payload.piece;
        const addAe = p.tags[NAT_TAG.assaultEngineer] === undefined && ssrMatches(env, NAT_SSR.assaultEngineer, p.side, p.defId);
        const addLax = p.tags[LAX] !== true && isNonEliteItalian(env, p);
        return addAe || addLax;
      },
      replace(env, ev) {
        const p = ev.payload.piece;
        const extra: Record<string, boolean> = {};
        if (p.tags[NAT_TAG.assaultEngineer] === undefined && ssrMatches(env, NAT_SSR.assaultEngineer, p.side, p.defId)) extra[NAT_TAG.assaultEngineer] = true;
        if (p.tags[LAX] !== true && isNonEliteItalian(env, p)) extra[LAX] = true;
        return [{ ...ev, payload: { ...ev.payload, piece: { ...p, tags: { ...p.tags, ...extra } } } } as GameEvent];
      },
    });

    // A25.01: Assault Engineer loses special capabilities on ELR Replacement.
    // A25.111: SS MMC replaced by a Conscript is no longer SS.
    // A25.64: Italian replaced to/from non-elite updates Lax tag.
    r.replace<{ id: PieceId; defId: string; from: string; reason: string }>({
      id: 'asl.nat.replaced',
      event: 'piece.replaced',
      when(env, ev) {
        const p = env.state.pieces[ev.payload.id];
        if (!p) return false;
        const nextDef = statics(env).counters[ev.payload.defId];
        const loseAe = ev.payload.reason === 'elr' && isAssaultEngineer(env, p);
        const loseSs = ev.payload.reason === 'elr' && isSs(env, p) && nextDef?.kind !== 'leader' && (nextDef as { quality?: string } | undefined)?.quality === 'C';
        const nextNonEliteIt = nextDef?.nationality === 'it' && (nextDef.kind === 'squad' || nextDef.kind === 'hs') && nextDef.quality !== 'E';
        const flipItLax = nextDef?.nationality === 'it' && (nextNonEliteIt ? p.tags[LAX] !== true : p.tags[LAX] === true && isNonEliteItalian(env, p));
        return loseAe || loseSs || flipItLax;
      },
      replace(env, ev) {
        const p = env.state.pieces[ev.payload.id]!;
        const nextDef = statics(env).counters[ev.payload.defId];
        const tags: Record<string, boolean | null> = {};
        if (ev.payload.reason === 'elr' && isAssaultEngineer(env, p)) tags[NAT_TAG.assaultEngineer] = false;
        if (ev.payload.reason === 'elr' && isSs(env, p) && nextDef?.kind !== 'leader' && (nextDef as { quality?: string } | undefined)?.quality === 'C') tags[NAT_TAG.ss] = false;
        if (nextDef?.nationality === 'it') {
          const nextNonEliteIt = (nextDef.kind === 'squad' || nextDef.kind === 'hs') && nextDef.quality !== 'E';
          if (nextNonEliteIt && p.tags[LAX] !== true) tags[LAX] = true;
          else if (!nextNonEliteIt && p.tags[LAX] === true && isNonEliteItalian(env, p)) tags[LAX] = null;
        }
        return [ev, { type: 'piece.tagged', payload: { id: ev.payload.id, tags } } as GameEvent];
      },
    });

    // ---------------------------------------------------------------- A25.01: Assault Engineer Smoke +1 & FT/DC elite usage
    r.contribute({
      id: 'asl.nat.ae.smoke',
      query: 'unit.smoke',
      ref: 'ASLRB A25.01',
      layer: Layer.Add,
      label: '+1 Assault Engineer Smoke (A25.01)',
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        // Printed `.ae`/`.sae` counters already include their enhanced Smoke Placement Exponent.
        return !!m && m.kind === 'squad' && !PRINTED_AE_RE.test(p.defId) && isAssaultEngineer(env, p);
      },
      apply: (v) => v + 1,
    });

    r.suppress<'sw.breakdown'>({
      id: 'asl.nat.ft.elite-sw',
      query: 'sw.breakdown',
      target: 'asl.ft.x-non-elite',
      ref: 'ASLRB A25.01, A25.11',
      when: ({ user }, env) => !!user && !!env.state.pieces[user] && isEliteForSw(env, pieceOf(env, user)),
    });
    r.suppress<'fire.breakdown'>({
      id: 'asl.nat.ft.elite-fire',
      query: 'fire.breakdown',
      target: 'sk1.breakdown.ft-non-elite',
      ref: 'ASLRB A25.01, A25.11',
      when: ({ attack, sw: id }, env) => {
        const part = attack.parts.find((pt) => pt.piece === id);
        return !!part && !!env.state.pieces[part.firer] && isEliteForSw(env, pieceOf(env, part.firer));
      },
    });
    r.contribute({
      id: 'asl.nat.dc.elite',
      query: 'dc.userXPenalty',
      ref: 'ASLRB A25.01, A25.11',
      layer: Layer.Clamp,
      when: ({ user }, env) => !!env.state.pieces[user] && isEliteForSw(env, pieceOf(env, user)),
      apply: () => 0,
    });

    // ---------------------------------------------------------------- A25.12 / A25.31 / A25.42 / A25.111: ELR
    r.contribute({
      id: 'asl.nat.elr5',
      query: 'unit.elr',
      ref: 'ASLRB A25.12, A25.31, A25.42',
      layer: Layer.Base,
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && ELR_FIVE_PREFIXES.some((pre) => p.defId.startsWith(pre));
      },
      apply: () => 5,
    });

    // A25.111: Late War SS non-8-3-8/3-3-8 MMC are never considered underscored.
    r.contribute({
      id: 'asl.nat.lateWarSs.notUnderlined',
      query: 'unit.elrExempt',
      ref: 'ASLRB A25.111',
      layer: Layer.Clamp,
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        if (!p || !isLateWarSs(env, p)) return false;
        const m = mmc(env, p);
        return !!m && m.kind !== 'crew' && !isCombatEngineer(env, p);
      },
      apply: () => false,
    });

    // ---------------------------------------------------------------- A25.11 / A25.9: Broken-side Morale
    // A25.11: SS squads/HS without printed `.s`/`.sae` broken morale receive +1 broken Morale (never crews/SMC).
    r.contribute({
      id: 'asl.nat.ss.brokenMorale',
      query: 'unit.morale',
      ref: 'ASLRB A25.11',
      layer: Layer.Add,
      label: '+1 SS broken Morale (A25.11)',
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        return isBroken(p) && !!m && m.kind !== 'crew' && !PRINTED_SS_RE.test(p.defId) && isSs(env, p);
      },
      apply: (v) => v + 1,
    });

    // A25.9: Allied Minor squads have broken Morale 1 less than unbroken Morale (unless Greek/Yugoslavian vs all-Italian OB or Polish Eagle).
    r.contribute({
      id: 'asl.nat.alliedMinor.brokenMorale',
      query: 'unit.morale',
      ref: 'ASLRB A25.9',
      layer: Layer.Add,
      label: '-1 Allied Minor broken Morale (A25.9)',
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        return (
          isBroken(p) &&
          !!m &&
          m.kind === 'squad' &&
          isAlliedMinor(env, p) &&
          m.brokenMorale >= m.morale &&
          !alliedMinorBrokenMoraleExempt(env, p)
        );
      },
      apply: (v) => v - 1,
    });

    // ---------------------------------------------------------------- A25.11 / A25.13 / A25.9: Assault Fire
    r.contribute({
      id: 'asl.nat.assaultFire',
      query: 'unit.assaultFire',
      ref: 'ASLRB A25.11, A25.13, A25.9',
      layer: 10,
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        if (!m || m.kind !== 'squad') return false;
        // A25.11: SS 6-5-8 squads gain Assault Fire in 1944–45.
        if (p.defId === 'ge.658.s') {
          const year = nationalityYear(env);
          if (year !== null && year >= 1944) return true;
        }
        // A25.13: Volksgrenadier squads have Assault Fire.
        if (isVolksgrenadier(env, p)) return true;
        // A25.9: Polish / Belgian elite & 1st-Line squads assigned Assault Fire via SSR.
        const alSsr = alliedMinorSsrFor(env, p);
        if (alSsr && (alSsr.assaultFire || alSsr.subtype === 'polish' || alSsr.subtype === 'belgian') && (m.quality === 'E' || m.quality === '1')) {
          return true;
        }
        return false;
      },
      apply: () => true,
    });

    // ---------------------------------------------------------------- A25.11 / A25.43: Surrender & Disruption exemptions
    r.contribute({
      id: 'asl.nat.hob.surrenderExempt',
      query: 'hob.surrenderExempt',
      ref: 'ASLRB A25.11, A25.43',
      apply: (v, { unit }, env) => v ?? nationalitySurrenderExempt(env, pieceOf(env, unit)),
    });

    r.contribute({
      id: 'asl.nat.rout.noSurrender',
      query: 'rout.surrenderTo',
      ref: 'ASLRB A25.11, A25.43',
      layer: Layer.Clamp,
      when: ({ unit }, env) => !!env.state.pieces[unit] && !!nationalitySurrenderExempt(env, pieceOf(env, unit)),
      apply: () => null,
    });

    // A25.11 (SS vs Russians) & A25.43 (Gurkhas): never become Disrupted.
    r.replace<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.nat.noDisruption',
      event: 'piece.tagged',
      when(env, ev) {
        if (ev.payload.tags[DISRUPTED] !== true) return false;
        const p = env.state.pieces[ev.payload.id];
        return !!p && !!nationalitySurrenderExempt(env, p);
      },
      replace(_env, ev) {
        const rest = { ...ev.payload.tags };
        delete rest[DISRUPTED];
        return Object.keys(rest).length ? [{ ...ev, payload: { ...ev.payload, tags: rest } } as GameEvent] : [];
      },
    });

    // ---------------------------------------------------------------- A25.13 / A25.211 / A25.111: Battle Hardening overrides
    r.procedure<HobEffectFn>(HOB_EFFECT, (next) => (ctx, unit, result, ev) => {
      if (result === 'harden') {
        const p = ctx.state.pieces[unit];
        const override = p ? battleHardeningOverride(ctx, p) : null;
        if (override) {
          applyBattleHardenOverride(ctx, unit, override);
          return;
        }
      }
      next!(ctx, unit, result, ev);
    });

    // ---------------------------------------------------------------- A25.31 / A25.42 / A25.43 / A25.44 / A25.64: Ambush Stealthy & Lax
    r.contribute({
      id: 'asl.nat.ambush.stealthy',
      query: 'cc.ambushDrm',
      layer: 0,
      ref: 'ASLRB A11.17, A25.31, A25.42, A25.43, A25.44',
      label: '-1 Stealthy (nationality)',
      when: ({ units }, env) =>
        !units.some((u) => isStealthy(env, pieceOf(env, u))) &&
        units.some((u) => isNationalityStealthy(env, pieceOf(env, u))),
      apply: (v) => v - 1,
    });

    r.contribute({
      id: 'asl.nat.ambush.italianLax',
      query: 'cc.ambushDrm',
      layer: 0,
      ref: 'ASLRB A11.18, A25.64',
      label: '+1 Lax (Italian, A25.64)',
      when: ({ units }, env) =>
        !units.some((u) => isLax(env, pieceOf(env, u))) &&
        units.some((u) => isNonEliteItalian(env, pieceOf(env, u))),
      apply: (v) => v + 1,
    });

    // ---------------------------------------------------------------- A25.212 / A25.43: CC DRMs
    // A25.212: Early War Doctrine — -1 CC DRM vs Russian 4-2-6/2-2-6, non-cumulative with capture -1.
    r.contribute({
      id: 'asl.nat.cc.earlyWarDoctrine',
      query: 'cc.targetDrm',
      ref: 'ASLRB A25.212',
      label: '-1 Early War Doctrine vs Russian Conscript (A25.212)',
      when: ({ target, capture }, env) =>
        !capture &&
        earlyWarDoctrineActive(env) &&
        EARLY_WAR_CC_TARGETS.has(pieceOf(env, target).defId),
      apply: (v) => v - 1,
    });

    // A25.43: Gurkha -1 CC DRM vs non-vehicle targets unless every participating Gurkha Infantry unit is pinned/Unarmed.
    r.contribute({
      id: 'asl.nat.cc.gurkha',
      query: 'cc.drm',
      ref: 'ASLRB A25.43',
      label: '-1 Gurkha CC (A25.43)',
      when({ attackers, targets }, env) {
        if (targets.some((t) => isVehicleDef(defOf(env, pieceOf(env, t))))) return false;
        const gurkhas = attackers
          .map((a) => pieceOf(env, a))
          .filter((p) => (!!mmc(env, p) || !!smc(env, p)) && isGurkha(env, p));
        if (!gurkhas.length) return false;
        return gurkhas.some((p) => !isPinned(p) && !isUnarmedDef(env, p));
      },
      apply: (v) => v - 1,
    });
  },
};
