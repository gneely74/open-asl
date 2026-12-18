import type { Piece, QueryEnv } from '@asl/engine';
import { CZ_CLAIM, dummyVehicleTypes, isCz, statics } from '@asl/rules';
import { t } from '../i18n';

/**
 * Full ASL: "Moves as …" on an own 5/8" Dummy stack's wheel in the MPh (ASLRB A12.11; Q&A [K33] to A9.8 & A12.11). The stack
 * claiming a vehicle moves as one vehicle type of its side's OB still in play, with that type's MP, costs and VCA; the
 * enemy reads the MP it spends, never the type. One entry per type, each greyed with the engine's reason; a stack claiming an
 * Emplaced Gun shows the one greyed entry that says why it does not move.
 */
export interface MovesAsEntry {
  label: string;
  hint: string;
  disabled: boolean;
  action: { type: 'cz.movesAs'; units: string[]; as: string };
}

export function movesAsEntries(env: QueryEnv, owner: string, stack: Piece[], check: (a: MovesAsEntry['action']) => string | null): MovesAsEntry[] {
  const cz = stack.filter((p) => isCz(p) && p.side === owner);
  if (!cz.length || cz.length !== stack.filter((p) => p.side === owner).length) return [];
  const claim = cz.find((p) => typeof p.tags[CZ_CLAIM] === 'string')?.tags[CZ_CLAIM];
  if (!claim) return [];
  const units = cz.map((p) => p.id).sort();
  const types = dummyVehicleTypes(env, owner);
  if (claim === 'gun' || !types.length) {
    const action = { type: 'cz.movesAs' as const, units, as: types[0] ?? '' };
    return [{ label: t('game.cz58Move.movesAs'), hint: check(action) ?? t('game.cz58Move.noType'), disabled: true, action }];
  }
  return types.map((as) => {
    const d = statics(env).counters[as] as { name?: string; mp?: number } | undefined;
    const action = { type: 'cz.movesAs' as const, units, as };
    const why = check(action);
    return {
      label: t('game.cz58Move.movesAsType', { type: d?.name ?? as, mp: d?.mp ?? '?' }),
      hint: why ?? t('game.cz58Move.movesAsHint', { type: d?.name ?? as }),
      disabled: !!why,
      action,
    };
  });
}

/**
 * The moving stack's badge: its MF/MP left of its allowance, or, where the viewer's view holds no allowance (another side's
 * concealed stack, a 5/8" "?" moving as a vehicle), only what it has spent, read from the trail of its expenditures (the
 * view names none of its units). "Players should simply not ask for verification of MF/MP expended by concealed moving
 * units" (ASLRB A12.16): the allowance would give away the vehicle type a Dummy claims (A12.11), so a real vehicle and a
 * Dummy read alike. Empty when there is nothing to show.
 */
export function moveBadgeText(ms: { units: readonly string[]; allowance: Record<string, number>; spent: Record<string, number>; vehicle?: unknown; trail?: readonly { mp: number }[] }, units: readonly string[]): string {
  const left = (u: string) => (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0);
  if (Object.keys(ms.allowance).length === 0) {
    const spent = Math.max(0, ...units.map((u) => ms.spent[u] ?? 0), (ms.trail ?? []).reduce((n, t) => n + t.mp, 0));
    return ms.vehicle ? t('game.cz58Move.mpSpent', { spent }) : t('game.cz58Move.mfSpent', { spent });
  }
  const first = units[0];
  if (first === undefined) return '';
  if (ms.vehicle) return t('game.cz58Move.mpLeft', { left: left(first), allowance: ms.allowance[first] ?? 0 });
  const alike = units.every((u) => left(u) === left(first) && ms.allowance[u] === ms.allowance[first]);
  return alike ? t('game.cz58Move.mfLeft', { left: left(first), allowance: ms.allowance[first] ?? 0 }) : t('game.cz58Move.mfEach', { left: units.map(left).join(' · ') });
}
