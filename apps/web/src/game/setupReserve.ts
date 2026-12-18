import type { HexId, Piece, PieceId, QueryEnv } from '@asl/engine';
import { mmc, ppOf, reserveRuleFor, smc } from '@asl/rules';
import { t } from '../i18n';

/** Weapons left in the reserve tray must travel with reserve units, not their card's original carriers. */
export function reserveWeaponAssignments(env: QueryEnv, todo: Piece[], weapons: Piece[], placements: Record<PieceId, HexId>, assigned: Record<PieceId, PieceId>): { sw: Record<PieceId, PieceId>; error: string | null; weapons: number } {
  const sw = { ...assigned };
  const reserved = todo.filter((p) => !placements[p.id] && reserveRuleFor(env, p));
  const load = (id: PieceId) => Object.values(sw).filter((holder) => holder === id).length;
  for (const w of weapons) {
    if (sw[w.id]) continue;
    const original = w.loc.kind === 'held' ? env.state.pieces[w.loc.by] : undefined;
    if (!original || !reserveRuleFor(env, original)) continue;
    const candidates = reserved.filter((p) => p.tags['force'] === original.tags['force'] && (mmc(env, p) || smc(env, p)));
    // Prefer an MMC; a leader cannot portage a heavy weapon. Existing player assignments stay as chosen.
    const fits = (p: Piece) => !smc(env, p) || ppOf(env, w) + weapons.filter((s) => sw[s.id] === p.id).reduce((n, s) => n + ppOf(env, s), 0) <= 2;
    const carrier = candidates.filter(fits).sort((a, b) => Number(!!smc(env, a)) - Number(!!smc(env, b)) || Number(b.id === original.id) - Number(a.id === original.id) || load(a.id) - load(b.id) || a.id.localeCompare(b.id))[0];
    if (!carrier) return { sw, error: t('game.setupReserve.noCarrier'), weapons: 0 };
    sw[w.id] = carrier.id;
  }
  const reservedIds = new Set(reserved.map((p) => p.id));
  return { sw, error: null, weapons: weapons.filter((w) => reservedIds.has(sw[w.id] ?? (w.loc.kind === 'held' ? w.loc.by : ''))).length };
}
