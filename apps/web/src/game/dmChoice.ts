import type { Piece, PieceId, QueryEnv } from '@asl/engine';
import { dmChoiceIllegal, hexOfLoc, locOf, overstackBy, terrainOf } from '@asl/rules';
import { t } from '../i18n';

/** The DM choice the Rally Phase offers on one broken unit: remove its DM, or keep it after all. */
export interface DmChoice {
  unit: PieceId;
  /** `remove` while it keeps DM; `keep` once its removal is chosen (the choice can be taken back). */
  kind: 'remove' | 'keep';
  /** Why the choice cannot be made (the rules decide the DM themselves), or null. */
  why: string | null;
  label: string;
  hint: string;
}

/**
 * The DM choices for `side`'s broken units under DM among `units` (SK1 3.1 g): "All DM counters are removed at the
 * end of the RPh unless the DM unit is adjacent to a Known Enemy Unit. A broken unit may opt to keep its DM status
 * unless in woods or building." The game keeps DM until the owner chooses "Remove DM" (only a unit under DM may rout,
 * SK1 3.6); where the rules leave no choice, the entry is shown disabled with the reason.
 */
export function dmChoices(env: QueryEnv, side: string, units: Piece[]): DmChoice[] {
  return units
    .filter((p) => p.side === side && p.tags['dm'] && p.tags['broken'])
    .map((p) =>
      p.tags['dmRemove']
        ? {
            unit: p.id,
            kind: 'keep' as const,
            why: null,
            label: overstackedShelter(env, p) ? t('game.dmChoice.keepOverstacked') : t('game.dmChoice.keep'),
            hint: t('game.dmChoice.keepHint'),
          }
        : (() => {
            const why = dmChoiceIllegal(env, side, p.id);
            return {
              unit: p.id,
              kind: 'remove' as const,
              why,
              label: !why && overstackedShelter(env, p) ? t('game.dmChoice.removeOverstacked') : t('game.dmChoice.remove'),
              hint:
                why ??
                (overstackedShelter(env, p)
                  ? t('game.dmChoice.removeOverstackedHint')
                  : t('game.dmChoice.removeHint')),
            };
          })(),
    );
}

/** Whether `p` is in woods or a building its side has overstacked (full ASL A10.62: it may then keep its DM there). */
function overstackedShelter(env: QueryEnv, p: Piece): boolean {
  const loc = p.loc.kind === 'hex' ? locOf(env.state, p) : null;
  return !!loc && !!terrainOf(env, hexOfLoc(loc)).routShelter && overstackBy(env, loc, p.side).personnel > 0;
}
