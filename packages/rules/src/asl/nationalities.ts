import { Layer, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { defOf, otherSide, statics } from '../common/pieces';
import { isBroken, isCx, isPinned, mmc, pieceOf } from '../sk1/status';
import {
  earlyWarDoctrine,
  isAnzac as isUpstreamAnzac,
  isAssaultEngineer as isUpstreamAe,
  isGurkha as isUpstreamGurkha,
  isItalianNonElite,
  isSsUnit,
  isVolksgrenadier as isUpstreamVg,
  lateWarSs,
} from './nationality';
import { isLax, isStealthy } from './stealth';

/**
 * Fork Chapter A Nationality & Unit-Class supplement (ASLRB A25.01, A25.1, A25.11, A25.111, A25.12, A25.13,
 * A25.211, A25.212, A25.31, A25.42, A25.43, A25.44, A25.64, A25.9).
 *
 * Reconciled with upstream `asl/nationality.ts` (`aslNationalityModule`), `asl/stealth.ts`,
 * `asl/disruption.ts`, and `asl/surrender.ts`:
 * - Upstream owns: SS Assault Fire (`ge.658.s`/`468.s`/`447.s` 1944-45), SS vs Russians no-Disruption &
 *   no-RtPh-Surrender, AE printed Smoke cap, Elite Formation C8.2, Russian pre-1941 SMG Battle Hardening,
 *   Early War Doctrine CC DRM & AFV-before-Infantry, Gurkha Hand-to-Hand CC / Commando ELR 5 / Stealthy /
 *   no-Disruption / no-RtPh-Surrender, ANZAC Stealthy, Italian non-elite Lax, and Greek/Yugoslav vs all-Italian
 *   broken Morale +1.
 * - This module supplies ONLY the non-overlapping capabilities & helper predicates consumed by
 *   `asl/nationalityExtras.ts`, `asl/latwAndRcl.ts`, `asl/ptoNationalities.ts`, and SSR unit tests:
 *   - SSR-designated Assault Engineers (`assault-engineer` SSR/tag): +1 Smoke exponent, ELR-replacement loss,
 *     and elite FT/DC usage (`asl.nat.ft.*`, `asl.nat.dc.elite`).
 *   - Combat Engineer / US Paratroop / British Airborne ELR 5 & Airborne Stealthy (-1 Ambush dr).
 *   - SSR-designated SS (`ss` tag/SSR on non-`.s` counters) broken Morale +1 and elite FT/DC usage.
 *   - Late War SS (`late-war-ss` SSR) non-underscored status and reverse Battle Hardening via `unit.hardenTo`.
 *   - SSR-designated Volksgrenadier (`volksgrenadier` tag/SSR) Assault Fire and Fanatic Battle Hardening.
 *   - Allied Minor SSR (`allied-minor` SSR) Assault Fire and non-`.po` broken Morale -1 fallback.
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

export interface ForkNationalitySsrParams {
  side?: SideId;
  defs?: string[];
  subtype?: 'greek' | 'yugoslavian' | 'polish' | 'belgian';
  assaultFire?: boolean;
  rule?: string;
}

const ELR_FIVE_PREFIXES = ['ge.838', 'ge.338h', 'am.747', 'am.337h', 'br.648', 'br.338h'] as const;
const AIRBORNE_PREFIXES = ['am.747', 'am.337h', 'br.648', 'br.338h', 'br.458para', 'br.248parah'] as const;
const RUSSIAN_SMG_PREFIXES = ['ru.628', 'ru.527'] as const;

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

const ssrEntries = (env: QueryEnv, modules: readonly string[]): ForkNationalitySsrParams[] =>
  statics(env)
    .scenario.ssr.filter((s) => modules.includes(s.module))
    .map((s) => (s.params ?? {}) as unknown as ForkNationalitySsrParams);

const ssrMatches = (env: QueryEnv, modules: readonly string[], side: SideId, defId: string): boolean =>
  ssrEntries(env, modules).some((q) => (!q.side || q.side === side) && (!q.defs || q.defs.includes(defId)));

const enemySideOf = (env: QueryEnv, side: SideId): SideId | undefined =>
  env.state.sides.length >= 2 ? otherSide(env.state, side) : undefined;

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
  if (isUpstreamAe(p) || p.tags[NAT_TAG.assaultEngineer] === true) return true;
  return ssrMatches(env, NAT_SSR.assaultEngineer, p.side, p.defId);
}

/** A25.11: German SS unit (`.s`/`.sae` counter, `ss` tag, or SS / Late War SS SSR; lost if replaced by Conscript). */
export function isSs(env: QueryEnv, p: Piece): boolean {
  if (defOf(env, p).nationality !== 'ge') return false;
  if (p.tags[NAT_TAG.ss] === false) return false;
  if (isSsUnit(env, p) || PRINTED_SS_RE.test(p.defId) || p.tags[NAT_TAG.ss] === true) return true;
  return ssrMatches(env, [...NAT_SSR.ss, ...NAT_SSR.lateWarSs], p.side, p.defId);
}

/** A25.111: Late War SS unit (SS under the `late-war-ss` / `lateWarSs` SSR or `lateWarSs` tag). */
export function isLateWarSs(env: QueryEnv, p: Piece): boolean {
  if (!isSs(env, p)) return false;
  return p.tags[NAT_TAG.lateWarSs] === true || ssrMatches(env, NAT_SSR.lateWarSs, p.side, p.defId) || lateWarSs(env);
}

/** A25.13: Volksgrenadier MMC (5-3-7, tag, or `volksgrenadier` SSR). */
export function isVolksgrenadier(env: QueryEnv, p: Piece): boolean {
  if (defOf(env, p).nationality !== 'ge') return false;
  if (isUpstreamVg(p) || p.tags[NAT_TAG.volksgrenadier] === true) return true;
  return ssrMatches(env, NAT_SSR.volksgrenadier, p.side, p.defId);
}

/** A25.43: Gurkha unit (`gurkha` tag or SSR). */
export function isGurkha(env: QueryEnv, p: Piece): boolean {
  if (isUpstreamGurkha(p)) return true;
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
  if (isUpstreamAnzac(p)) return true;
  return ssrMatches(env, NAT_SSR.anzac, p.side, p.defId);
}

/** A25.6: Italian unit (`nationality === 'it'`). */
export const isItalian = (env: QueryEnv, p: Piece): boolean => defOf(env, p).nationality === 'it';

/** A25.64: Non-elite Italian MMC (always Lax; SMC are elite per A1.11). */
export const isNonEliteItalian = (env: QueryEnv, p: Piece): boolean => isItalianNonElite(env, p);

/** A25.9: Allied Minor unit (`nationality === 'al'`). */
export const isAlliedMinor = (env: QueryEnv, p: Piece): boolean => defOf(env, p).nationality === 'al';

/** A25.212: Russian Early War Doctrine SSR active in this scenario. */
export const earlyWarDoctrineActive = (env: QueryEnv): boolean =>
  ssrEntries(env, NAT_SSR.earlyWarDoctrine).length > 0 || env.state.sides.some((s) => earlyWarDoctrine(env, s));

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

/** Whether `p` gains Airborne Stealthy for Ambush (-1 dr): US Paratroops / British Airborne, unbroken, unpinned, non-CX, non-Lax. */
function isAirborneStealthy(env: QueryEnv, p: Piece): boolean {
  if (!isAirborne(env, p)) return false;
  if (isBroken(p) || isPinned(p) || isCx(p) || isLax(env, p)) return false;
  const m = mmc(env, p);
  if (m && (m.quality === 'G' || m.quality === 'C')) return false;
  return true;
}

/**
 * Nationality-specific Battle Hardening override (A25.13, A25.211, A25.111), or null to use the
 * counter's default `battleHardening` in `asl/heatOfBattle.ts`.
 */
export function battleHardeningOverride(env: QueryEnv, p: Piece): string | null {
  const m = mmc(env, p);
  if (!m) return null;
  if (isVolksgrenadier(env, p)) return 'fanatic';
  const ruTarget = PRE_1941_RU_BH[p.defId];
  if (ruTarget && isPre1941WithoutSmg(env) && statics(env).counters[ruTarget]) return ruTarget;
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

/** Allied Minor SSR options matching a piece (A25.9). */
function alliedMinorSsrFor(env: QueryEnv, p: Piece): ForkNationalitySsrParams | undefined {
  if (!isAlliedMinor(env, p)) return undefined;
  return ssrEntries(env, NAT_SSR.alliedMinor).find((q) => (!q.side || q.side === p.side) && (!q.defs || q.defs.includes(p.defId)));
}

/** Whether an Allied Minor squad keeps its unbroken Morale on its broken side (A25.9 EXC: Greek/Yugoslavian vs all-Italian OB, Polish Eagle). */
function alliedMinorBrokenMoraleExempt(env: QueryEnv, p: Piece): boolean {
  if (p.defId.endsWith('.po')) return true;
  const ssr = alliedMinorSsrFor(env, p);
  if (!ssr) return false;
  if ((ssr.subtype === 'greek' || ssr.subtype === 'yugoslavian') && enemyIsAllItalian(env, p.side)) return true;
  const m = mmc(env, p);
  if (ssr.subtype === 'polish' && m && (m.quality === 'E' || m.quality === '1')) return true;
  return false;
}

export const aslNationalitiesModule: RuleModule = {
  id: 'asl.nationalities',
  ref: 'ASLRB A25.01, A25.1, A25.11, A25.111, A25.12, A25.13, A25.31, A25.42, A25.9',
  summary:
    'Supplement for SSR Assault Engineers, Combat Engineers/Airborne ELR 5 & Airborne Stealthy, SSR SS/Volksgrenadier/Allied Minor traits, and Late War SS hardening.',
  requires: ['sk1.status', 'sk1.morale', 'sk1.fire', 'sk1.cc', 'asl.stealth', 'asl.disruption', 'asl.heatOfBattle', 'asl.nationality'],
  install(r) {
    // A25.01: SSR Assault Engineer tag on creation; lost on ELR Replacement.
    r.replace<{ piece: Piece }>({
      id: 'asl.nat.created',
      event: 'piece.created',
      when(env, ev) {
        const p = ev.payload.piece;
        return p.tags[NAT_TAG.assaultEngineer] === undefined && ssrMatches(env, NAT_SSR.assaultEngineer, p.side, p.defId);
      },
      replace(_env, ev) {
        const p = ev.payload.piece;
        return [{ ...ev, payload: { ...ev.payload, piece: { ...p, tags: { ...p.tags, [NAT_TAG.assaultEngineer]: true } } } }];
      },
    });

    // A25.01: Assault Engineer loses special capabilities on ELR Replacement.
    // A25.111: SS MMC replaced by a Conscript is no longer SS.
    r.replace<{ id: PieceId; defId: string; from: string; reason: string }>({
      id: 'asl.nat.replaced',
      event: 'piece.replaced',
      when(env, ev) {
        const p = env.state.pieces[ev.payload.id];
        if (!p) return false;
        const nextDef = statics(env).counters[ev.payload.defId];
        const loseAe = ev.payload.reason === 'elr' && isAssaultEngineer(env, p);
        const loseSs = ev.payload.reason === 'elr' && isSs(env, p) && nextDef?.kind !== 'leader' && (nextDef as { quality?: string } | undefined)?.quality === 'C';
        return loseAe || loseSs;
      },
      replace(env, ev) {
        const p = env.state.pieces[ev.payload.id]!;
        const nextDef = statics(env).counters[ev.payload.defId];
        const tags: Record<string, boolean | null> = {};
        if (ev.payload.reason === 'elr' && isAssaultEngineer(env, p)) tags[NAT_TAG.assaultEngineer] = false;
        if (ev.payload.reason === 'elr' && isSs(env, p) && nextDef?.kind !== 'leader' && (nextDef as { quality?: string } | undefined)?.quality === 'C') tags[NAT_TAG.ss] = false;
        return [ev, { type: 'piece.tagged', payload: { id: ev.payload.id, tags } }];
      },
    });

    // A25.01: +1 Smoke only for SSR-designated non-`.ae`/`.sae` Assault Engineers (printed AE counters are capped by `asl.nationality.aeSmokeCap`).
    r.contribute({
      id: 'asl.nat.ae.smoke',
      query: 'unit.smoke',
      ref: 'ASLRB A25.01',
      layer: Layer.Add,
      label: '+1 Assault Engineer Smoke (A25.01)',
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        return !!m && m.kind === 'squad' && !PRINTED_AE_RE.test(p.defId) && isAssaultEngineer(env, p);
      },
      apply: (v) => v + 1,
    });

    // A25.01 / A25.11: Elite FT/DC usage for AE and SS (even when counter quality is '1' or granted by SSR).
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

    // A25.12 / A25.31 / A25.42: ELR 5 for German Combat Engineers, US Paratroops, British Airborne.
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

    // A25.9: Allied Minor squads fallback for test counters without printed lowered brokenMorale.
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

    // A25.13 / A25.9: SSR Volksgrenadier & Polish/Belgian Assault Fire (SS 1944-45 is handled by `asl.nationality.ssAssaultFire`).
    r.contribute({
      id: 'asl.nat.assaultFire',
      query: 'unit.assaultFire',
      ref: 'ASLRB A25.13, A25.9',
      layer: 10,
      when({ unit }, env) {
        const p = pieceOf(env, unit);
        const m = mmc(env, p);
        if (!m || m.kind !== 'squad') return false;
        if (isVolksgrenadier(env, p)) return true;
        const alSsr = alliedMinorSsrFor(env, p);
        return !!(alSsr && (alSsr.assaultFire || alSsr.subtype === 'polish' || alSsr.subtype === 'belgian') && (m.quality === 'E' || m.quality === '1'));
      },
      apply: () => true,
    });

    // A25.13 / A25.111: Volksgrenadier & Late War SS Battle Hardening overrides via `unit.hardenTo`.
    r.contribute({
      id: 'asl.nat.hardenTo',
      query: 'unit.hardenTo',
      ref: 'ASLRB A25.13, A25.111',
      apply: (v, { unit }, env) => {
        const p = env.state.pieces[unit];
        if (!p || !mmc(env, p)) return v;
        if (isVolksgrenadier(env, p)) return 'fanatic';
        if (isLateWarSs(env, p)) {
          const candidates = LATE_WAR_SS_BH[p.defId];
          if (candidates) {
            for (const c of candidates) {
              if (c === 'fanatic' || statics(env).counters[c]) return c;
            }
          }
        }
        return v;
      },
    });

    // A25.31 / A25.42: Airborne Stealthy (-1 Ambush dr) when unbroken, unpinned, non-CX, non-Lax (Gurkha/ANZAC live in `asl/stealth.ts`).
    r.contribute({
      id: 'asl.nat.ambush.stealthy',
      query: 'cc.ambushDrm',
      layer: 0,
      ref: 'ASLRB A11.17, A25.31, A25.42',
      label: '-1 Stealthy (Airborne)',
      when: ({ units }, env) =>
        !units.some((u) => isStealthy(env, pieceOf(env, u))) &&
        units.some((u) => isAirborneStealthy(env, pieceOf(env, u))),
      apply: (v) => v - 1,
    });
  },
};
