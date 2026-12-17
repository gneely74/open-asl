import type { Action, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { COMMISSAR_SUBSTITUTES, commissarDue, commissarSubIllegal, humanize, isCommissarCounter, pieceLabel, presidingCommissar } from '@asl/rules';

/*
 * The full ASL Commissar on the wheel and the hover card (ASLRB A25.22–A25.224).
 * - Setup (A25.22): each Russian 8-0 and 8-1 the side places has "Make 9-0 Commissar" / "Make 10-0 Commissar", greyed with
 *   the engine's reason; taken, the same entry reads "Make 8-0 again" until the setup is confirmed, when the counters are
 *   exchanged (`commissars` on the setup action).
 * - Rally Phase (A25.221, A25.222): "Rally all (Commissar)" with its "must" hint while broken units are in his Location
 *   (rolled for at the end of the side's RPh if not taken); his other RPh entries are greyed by the engine with the reason
 *   (COMMISSAR_MUST_RALLY). A broken Commissar's one entry is "Self-Rally (must)".
 */

export interface CommissarEntry {
  label: string;
  hint: string;
  /** The action it sends (null: a draft toggle, or greyed). */
  action: Action | null;
  disabled: string | null;
}

const short = (env: QueryEnv, p: Piece | undefined) => (p ? pieceLabel(env, p).replace(/^\S+ /, '').replace(/ leader$/, '') : '?');
const plain = (env: QueryEnv, m: string | null): string | null => (m ? humanize(env, m) : null);

/**
 * The setup entry of each 8-0 and 8-1 among `pieces` (A25.22): make him a Commissar, greyed with the engine's reason, or
 * (chosen) make him an 8-0 / 8-1 again. `chosen` is the setup's draft of leaders made Commissars.
 */
export function commissarSetupEntries(env: QueryEnv, side: SideId, pieces: Piece[], chosen: PieceId[]): (CommissarEntry & { unit: PieceId; on: boolean })[] {
  return pieces
    .filter((p) => p.side === side && COMMISSAR_SUBSTITUTES[p.defId] !== undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((p) => {
      const on = chosen.includes(p.id);
      const to = COMMISSAR_SUBSTITUTES[p.defId]!;
      const was = p.defId === 'ru.L80' ? '8-0' : '8-1';
      const now = to === 'ru.L90c' ? '9-0' : '10-0';
      if (on)
        return { unit: p.id, on, label: `Make ${was} again`, hint: `Keeps the ${was} leader: the ${now} Commissar exchange is taken back (ASLRB A25.22)`, action: null, disabled: null };
      const why = plain(env, commissarSubIllegal(env, side, p.id, [...chosen, p.id]));
      return {
        unit: p.id,
        on,
        label: `Make ${now} Commissar`,
        hint:
          why ??
          `The ${was} becomes a ${now} Commissar when you confirm the setup: first to check, +1 Morale to the Infantry with him, no other leader's DRM there, rallies them with no DM and Replacement on failure (ASLRB A25.22-A25.222)`,
        action: null,
        disabled: why,
      };
    });
}

/**
 * A Commissar's RPh entries in his hex (A25.221, A25.222): "Self-Rally (must)" when broken, else "Rally all (Commissar)"
 * while broken units of his Location wait for him; each from `legal`, else greyed with `check`'s reason.
 */
export function commissarRallyEntries(env: QueryEnv, side: SideId, unitsHere: Piece[], legal: Action[], check: (a: Record<string, unknown>) => string | null): CommissarEntry[] {
  const out: CommissarEntry[] = [];
  for (const c of unitsHere.filter((p) => p.side === side && isCommissarCounter(env, p)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const name = short(env, c);
    if (c.tags['broken'] === true) {
      if (c.tags['rallyTried'] === true) continue;
      const a = legal.find((x) => x.type === 'rally.selfRally' && x['unit'] === c.id) ?? null;
      const why = a ? null : plain(env, check({ type: 'rally.selfRally', unit: c.id }));
      out.push({
        label: `Self-Rally ${name} (must)`,
        hint: why ?? 'A broken Commissar must always try to Self-Rally, even with another leader: rolled for at the end of your RPh if not taken (ASLRB A25.221); no DM immunity or Replacement for his own roll',
        action: a,
        disabled: why,
      });
      continue;
    }
    const due = commissarDue(env, c.id);
    if (!due.length) continue;
    const a = legal.find((x) => x.type === 'commissar.rallyAll' && x['leader'] === c.id) ?? null;
    const why = a ? null : plain(env, check({ type: 'commissar.rallyAll', leader: c.id }));
    out.push({
      label: `Rally all (Commissar ${name})`,
      hint:
        why ??
        `Must: rolled for at the end of your RPh if not taken. ${due.length} broken unit${due.length === 1 ? '' : 's'} here, each its own DR, no DM; one failing is Replaced by the next lower unit, else Reduced or eliminated (ASLRB A25.222)`,
      action: a,
      disabled: why,
    });
  }
  return out;
}

/**
 * The rallies the RPh owes for `side` (A25.221, A25.222): each broken Commissar's Self-Rally not yet tried, and each Good
 * Order Commissar's broken units still to be rallied. Untaken, they are rolled for as the side ends its RPh: never optional.
 */
export function commissarDuties(env: QueryEnv, side: SideId): { selfRally: PieceId[]; rallyAll: { leader: PieceId; units: PieceId[] }[] } {
  const selfRally: PieceId[] = [];
  const rallyAll: { leader: PieceId; units: PieceId[] }[] = [];
  if (env.state.phase !== 'RPh') return { selfRally, rallyAll };
  for (const c of Object.values(env.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && isCommissarCounter(env, p)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (c.tags['broken'] === true) {
      if (c.tags['rallyTried'] !== true) selfRally.push(c.id);
      continue;
    }
    const units = commissarDue(env, c.id);
    if (units.length) rallyAll.push({ leader: c.id, units });
  }
  return { selfRally, rallyAll };
}

/** Whether `unit`'s rally is one a Commissar of `side` owes (his own Self-Rally, or a unit of his Location). */
export const commissarOwes = (env: QueryEnv, side: SideId, unit: PieceId): boolean => {
  const d = commissarDuties(env, side);
  return d.selfRally.includes(unit) || d.rallyAll.some((r) => r.units.includes(unit));
};

/** The panel's line for a Commissar's duty (A25.221, A25.222). */
export const commissarDutyLines = (env: QueryEnv, side: SideId): string[] => {
  const d = commissarDuties(env, side);
  return [
    ...d.selfRally.map((c) => `${short(env, env.state.pieces[c])} (Commissar) must Self-Rally: rolled for as your RPh ends if not taken (ASLRB A25.221)`),
    ...d.rallyAll.map(
      (r) =>
        `${short(env, env.state.pieces[r.leader])} (Commissar) must rally ${r.units.length} broken unit${r.units.length === 1 ? '' : 's'} of his Location ("Rally all"): rolled for as your RPh ends if not taken, no DM (ASLRB A25.222)`,
    ),
  ];
};

/** Whether a generic "rallies all" entry belongs to a Commissar (his own entry replaces it). */
export const isCommissarRallyAll = (env: QueryEnv, a: Action): boolean => a.type === 'rally.rallyAll' && isCommissarCounter(env, env.state.pieces[a['leader'] as string]);

/** Hover-card lines (A25.221): a Commissar's own powers; a unit with him, its Morale with his +1. */
export function commissarCardLines(env: QueryEnv, p: Piece): { label: string }[] {
  if (p.loc.kind !== 'hex') return [];
  if (isCommissarCounter(env, p as Piece | undefined))
    return [{ label: 'Commissar: checks first; no Leader Loss check for him, his loss checks all here; +1 Morale to the Infantry with him; no other leader’s DRM to morale here; must rally them (ASLRB A25.221, A25.222)' }];
  const c = presidingCommissar(env, p);
  if (!c) return [];
  const morale = env.query('unit.morale', { unit: p.id }, 0);
  // His +1 applies (not to a Commissar, a Morale 10 unit, or beside a card's Commissar already giving it).
  if (!env.explain('unit.morale', { unit: p.id }, 0).trace.some((t) => t.id === 'asl.commissar.morale' && t.before !== t.after)) return [];
  return [{ label: `Morale ${morale} (+1 Commissar: ${short(env, c)} in this Location)` }];
}
