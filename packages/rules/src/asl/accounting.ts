import { Layer, type Piece, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { defOf, isMmcDef, statics } from '../common/pieces';
import type { MmcDef } from '../common/statics';
import { P as MP, currentElr, printedElr, type FailMcFn, type UnitFn } from '../sk1/morale';
import { mmc, pieceOf } from '../sk1/status';
import { allPrisoners, guardOf, heldCvp, normalCvp } from './prisoners';

/**
 * Chapter A accounting rules (ASLRB A19.132, A26.222):
 *
 * - A19.132: Underlined-morale MMC are exempt from an OB's ELR ≤ 4 (retaining ELR 5 per A1.23) unless an SSR
 *   specifically assigns an ELR ≤ 4 to them (`underlined-elr` SSR), in which case they suffer Unit Replacement
 *   normally regardless of the severity of the quality drop (e.g. German 6-5-8 → 4-4-7, British 6-4-8 → 4-4-7).
 * - A26.222 / A20.1: Every enemy unit that surrendered or was captured and is still held as a prisoner under guard
 *   counts double its normal Casualty VP (`2 * normalCvp`) toward its side's Casualty VP (`casualtyVp`); if it
 *   escapes, is freed, or is eliminated, the double-capture bonus immediately ceases.
 */

export const UNDERLINED_ELR_MODULE = 'underlined-elr';

/** SSR parameters for A19.132: explicitly assigning an ELR ≤ 4 to underlined-morale MMC. */
export interface UnderlinedElrParams {
  side?: SideId;
  nationality?: string;
  defs?: string[];
  /** SSR-assigned ELR (A19.132 applies when `elr <= 4`). */
  elr: number;
  /** Optional explicit counter replacement map (`defId -> replacement defId`). */
  replacements?: Record<string, string>;
  rule?: string;
}

const QUALITY_RANK: Record<string, number> = { E: 4, '1': 3, '2': 2, G: 1, C: 0 };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isUnarmedMmc(m: MmcDef): boolean {
  return 'unarmed' in m && m.unarmed === true;
}

function hasUnderlinedTraitSsr(env: QueryEnv, defId: string): boolean {
  for (const s of statics(env).scenario.ssr) {
    if (s.module !== 'unit-traits' || !isRecord(s.params)) continue;
    const defs = s.params['defs'];
    if (!isRecord(defs)) continue;
    const entry = defs[defId];
    if (isRecord(entry) && entry['elrExempt'] === true) return true;
  }
  return false;
}

function parseUnderlinedElrParams(raw: unknown): UnderlinedElrParams | null {
  if (!isRecord(raw) || typeof raw['elr'] !== 'number') return null;
  const side = typeof raw['side'] === 'string' ? raw['side'] : undefined;
  const nationality = typeof raw['nationality'] === 'string' ? raw['nationality'] : undefined;
  const defs = Array.isArray(raw['defs']) && raw['defs'].every((x): x is string => typeof x === 'string') ? raw['defs'] : undefined;
  const rule = typeof raw['rule'] === 'string' ? raw['rule'] : undefined;
  let replacements: Record<string, string> | undefined;
  if (isRecord(raw['replacements'])) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw['replacements'])) {
      if (typeof v === 'string') out[k] = v;
    }
    replacements = out;
  }
  return { elr: raw['elr'], ...(side ? { side } : {}), ...(nationality ? { nationality } : {}), ...(defs ? { defs } : {}), ...(replacements ? { replacements } : {}), ...(rule ? { rule } : {}) };
}

/** Whether `p` is an underlined-morale MMC (printed or via `unit-traits` SSR), excluding crews and Unarmed counters. */
export function isUnderlinedMmc(env: QueryEnv, p: Piece): boolean {
  const m = mmc(env, p);
  if (!m || m.kind === 'crew' || isUnarmedMmc(m)) return false;
  return m.elrExempt || hasUnderlinedTraitSsr(env, p.defId);
}

/**
 * If an A19.132 SSR specifically assigns an ELR ≤ 4 to this underlined-morale MMC, returns that ELR and any explicit
 * replacement counter; otherwise null.
 */
export function ssrUnderlinedElr(env: QueryEnv, p: Piece): { elr: number; replacement?: string } | null {
  if (!isUnderlinedMmc(env, p)) return null;
  const nat = defOf(env, p).nationality;
  for (const s of statics(env).scenario.ssr) {
    if (s.module !== UNDERLINED_ELR_MODULE) continue;
    const params = parseUnderlinedElrParams(s.params);
    if (!params || params.elr > 4) continue;
    if (params.side !== undefined && params.side !== p.side) continue;
    if (params.nationality !== undefined && params.nationality !== nat) continue;
    if (params.defs !== undefined && !params.defs.includes(p.defId)) continue;
    const replacement = params.replacements?.[p.defId];
    return { elr: params.elr, ...(replacement ? { replacement } : {}) };
  }
  return null;
}

/**
 * Normal lower-quality MMC replacement per ASLRB A19.13 / A19.132 when an underlined counter lacks a printed
 * `elrReplacement`: same nationality & size, strictly lower Class, no Strength Factor increases and at least one
 * decreases (e.g. German 6-5-8 → 4-4-7, British 6-4-8 → 4-4-7).
 */
export function a19132Replacement(env: QueryEnv, p: Piece): string | null {
  const m = mmc(env, p);
  if (!m || m.kind === 'crew' || isUnarmedMmc(m)) return null;
  if (m.elrReplacement) return m.elrReplacement;
  const myRank = QUALITY_RANK[m.quality] ?? 0;
  const candidates: MmcDef[] = [];
  for (const d of Object.values(statics(env).counters)) {
    if (!isMmcDef(d) || d.id === m.id) continue;
    if (d.nationality !== m.nationality || d.kind !== m.kind) continue;
    if (isUnarmedMmc(d) || d.noBrokenSide) continue;
    if ((QUALITY_RANK[d.quality] ?? -1) >= myRank) continue;
    if (d.fp > m.fp || d.range > m.range || d.morale > m.morale) continue;
    if (d.fp === m.fp && d.range === m.range && d.morale === m.morale) continue;
    candidates.push(d);
  }
  candidates.sort(
    (a, b) =>
      (QUALITY_RANK[b.quality] ?? 0) - (QUALITY_RANK[a.quality] ?? 0) ||
      b.morale - a.morale ||
      b.fp - a.fp ||
      b.range - a.range ||
      (a.id < b.id ? -1 : 1),
  );
  return candidates[0]?.id ?? null;
}

/** Whether `p` is a prisoner of `side` currently held under an enemy Guard on the map. */
function isHeldPrisonerOf(env: QueryEnv, p: Piece, side: SideId): boolean {
  if (p.side !== side) return false;
  const g = guardOf(env, p);
  return !!g && g.loc.kind === 'hex' && g.side !== p.side;
}

/**
 * Total Casualty VP for all units of `side` currently held as prisoners under enemy guard (ASLRB A26.222, A20.1):
 * double each prisoner's normal CVP (`2 * normalCvp`). Returns 0 for freed, escaped, or eliminated units.
 */
export function prisonerCvp(env: QueryEnv, side: SideId): number {
  let total = 0;
  for (const p of allPrisoners(env)) {
    if (!isHeldPrisonerOf(env, p, side)) continue;
    total += 2 * normalCvp(env, p);
  }
  return total;
}

export const aslAccountingModule: RuleModule = {
  id: 'asl.accounting',
  ref: 'ASLRB A19.132, A26.222',
  summary: 'Underlined-morale ELR ≤ 4 exemption/SSR override (A19.132) and double CVP for prisoners under guard (A26.222).',
  requires: ['sk1.morale', 'sk1.scenario', 'asl.disruption', 'asl.prisoners'],
  install(r) {
    // A19.132: Underlined-morale MMC are exempt from an OB's ELR ≤ 4 unless an SSR explicitly assigns an ELR ≤ 4.
    r.contribute({
      id: 'asl.accounting.elrExempt',
      query: 'unit.elrExempt',
      ref: 'ASLRB A19.132',
      layer: 20,
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && isUnderlinedMmc(env, p);
      },
      apply(v, { unit }, env) {
        const p = pieceOf(env, unit);
        const override = ssrUnderlinedElr(env, p);
        if (override) {
          // Only lift the underlined-morale exemption; preserve independent exemptions such as Berserk (A15.42).
          return p.tags['berserk'] === true ? v : false;
        }
        return printedElr(env, p) <= 4 ? true : v;
      },
    });

    // A19.132: When an SSR assigns an ELR ≤ 4 to underlined-morale MMC, apply that ELR as the base (before Massacre/BI).
    r.contribute({
      id: 'asl.accounting.underlinedElr',
      query: 'unit.elr',
      ref: 'ASLRB A19.132',
      layer: Layer.Base,
      priority: 10,
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && ssrUnderlinedElr(env, p) !== null;
      },
      apply(v, { unit }, env) {
        const override = ssrUnderlinedElr(env, pieceOf(env, unit));
        return override ? override.elr : v;
      },
    });

    // A19.132: Underlined-morale MMC with an SSR-assigned ELR ≤ 4 suffer normal Unit Replacement (not A19.13 split).
    r.procedure<FailMcFn>(MP.failMc, (next) => (ctx, unit, failedBy, reason) => {
      const p = ctx.state.pieces[unit];
      if (p) {
        const override = ssrUnderlinedElr(ctx, p);
        if (override && !ctx.query('unit.elrExempt', { unit }, false)) {
          const elr = currentElr(ctx, p);
          if (failedBy > elr) {
            const to = override.replacement ?? a19132Replacement(ctx, p);
            if (to) {
              ctx.proc<UnitFn>(MP.breakUnit)(ctx, unit);
              ctx.emit('piece.replaced', { id: unit, defId: to, from: p.defId, reason: 'elr' });
              ctx.emit('sk1.elr', { unit, from: p.defId, to, failedBy, elr });
              return;
            }
          }
        }
      }
      next!(ctx, unit, failedBy, reason);
    });

    // A26.222 / A20.1: Prisoners currently under guard count double their normal CVP toward their side's Casualty VP.
    // Subtract any captured CVP already recorded in the ledger (e.g. 1x at capture, or 2x after GAME_SETTLE_END).
    r.contribute({
      id: 'asl.accounting.prisonerCvp',
      query: 'vp.casualtyExtra',
      ref: 'ASLRB A26.222, A20.1',
      layer: Layer.Add,
      apply(v, { side }, env) {
        let extra = 0;
        for (const p of allPrisoners(env)) {
          if (!isHeldPrisonerOf(env, p, side)) continue;
          const target = 2 * normalCvp(env, p);
          const already = heldCvp(env, p.id);
          if (target > already) extra += target - already;
        }
        return v + extra;
      },
    });
  },
};
