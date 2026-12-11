import type { HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  HW_TAG,
  actionIllegal,
  defOf,
  hexOfLoc,
  humanize,
  hwCandidates,
  isUnarmedDef,
  levelOfLoc,
  mmc,
  pieceLabel,
  ppCarried,
  prisonersOf,
  smc,
  swHeldBy,
  type LocId,
} from '@asl/rules';

/** A Human Wave being drawn up (ASLRB A25.23): the units ticked so far and the target hex once clicked. */
export interface HwDraft {
  units: PieceId[];
  target: HexId | null;
}

/** A unit the Human Wave composer lists: its label with held weapons, its hex, and why it may not join (null: eligible). */
export interface HwCandidate {
  id: PieceId;
  hex: HexId;
  label: string;
  why: string | null;
}

/**
 * The side's Good Order, unpinned, unmoved Russian Infantry that could join a Human Wave (ASLRB A25.23), in id order.
 * Units that are still ineligible (Guards, carrying > IPC, or halted by SSR) are included with `why` so they show greyed.
 */
export function hwDeclarationCandidates(env: QueryEnv, side: SideId): HwCandidate[] {
  return Object.values(env.state.pieces)
    .filter(
      (p) =>
        p.side === side &&
        p.loc.kind === 'hex' &&
        defOf(env, p).nationality === 'ru' &&
        !!(mmc(env, p) || smc(env, p)) &&
        !isUnarmedDef(env, p),
    )
    .filter(
      (p) =>
        p.tags['broken'] !== true &&
        p.tags['pinned'] !== true &&
        p.tags['moved'] === undefined &&
        p.tags[HW_TAG] === undefined,
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((p) => {
      const held = swHeldBy(env.state, p.id).map((w) => pieceLabel(env, w).replace(/^\S+ /, ''));
      const halted = actionIllegal(env, [p.id]);
      const guard = p.tags['guard'] === true || prisonersOf(env, p.id).length > 0;
      const overIpc = ppCarried(env, p.id) > env.query('unit.ipc', { unit: p.id }, 0);
      const rawWhy = halted
        ?? (guard ? `${p.id} is a Guard and may not participate in a Human Wave (ASLRB A25.23)` : null)
        ?? (overIpc ? `${p.id} carries more than its IPC (ASLRB A25.23)` : null);
      return {
        id: p.id,
        hex: (p.loc as { hex: HexId }).hex,
        label: [pieceLabel(env, p), ...held].join(' · '),
        why: rawWhy ? humanize(env, rawWhy) : null,
      };
    });
}

/**
 * A click on one of the side's own hexes while a Human Wave is being composed: ticks every eligible Russian Infantry
 * unit there, or unticks them all when all are already ticked. Returns an error when none in that hex are eligible.
 */
export function toggleHwHex(
  env: QueryEnv,
  side: SideId,
  draft: HwDraft,
  hex: HexId,
): { draft: HwDraft } | { error: string } | null {
  const here = hwDeclarationCandidates(env, side).filter((c) => c.hex === hex);
  if (here.length === 0) return null;
  const free = here.filter((c) => c.why === null).map((c) => c.id);
  if (free.length === 0) return { error: here[0]!.why! };
  const all = free.every((id) => draft.units.includes(id));
  const units = all
    ? draft.units.filter((u) => !free.includes(u))
    : [...draft.units, ...free.filter((id) => !draft.units.includes(id))];
  return { draft: { ...draft, units } };
}

/** Pick the legal destination Location in `hex` for a stepping Human Wave unit (preferring ground / lowest level). */
export function pickHwStepLoc(env: QueryEnv, unit: PieceId, hex: HexId): LocId | null {
  const matches = hwCandidates(env, unit).filter((loc) => hexOfLoc(loc) === hex);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0]!;
  if (matches.includes(hex)) return hex;
  return [...matches].sort((a, b) => Math.abs(levelOfLoc(a)) - Math.abs(levelOfLoc(b)))[0]!;
}
