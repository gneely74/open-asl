import type { PieceId } from '@asl/engine';

/**
 * The pieces a wheel order at a stack applies to: the ticked ones of the stack, else the whole stack (`own`).
 *
 * Full ASL: a "?" is never ticked or unticked; the ticked units decide (ASLRB A12.11). With all of the stack's units
 * ticked (or only its "?"), the whole stack goes with its "?". With some of them, those units alone: the engine decides
 * what becomes of the "?" (the movers take a new one, those left keep theirs).
 */
export function orderUnits(own: readonly PieceId[], selected: Iterable<PieceId>, isCzId: (id: PieceId) => boolean): PieceId[] {
  const ticked = [...selected].filter((id) => own.includes(id));
  const czOwn = own.filter(isCzId);
  if (!ticked.length) return [...own];
  if (!czOwn.length) return ticked;
  const tickedUnits = ticked.filter((id) => !czOwn.includes(id));
  return tickedUnits.length && tickedUnits.length < own.length - czOwn.length ? tickedUnits : [...own];
}
