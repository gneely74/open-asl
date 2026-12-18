import type { MatchDoc } from '@asl/platform';
import { t } from '../i18n';

/**
 * Why an online match ended without a result, for the players and spectators of its page. A concession or a win claimed
 * on a lapsed clock before half the scenario's player turns does not count (`reachedOfficialProgress`): no winner, no
 * rating change, nothing on the battle record and no after action report, which a player who stayed would otherwise take
 * for a lost game.
 */
export function abandonedText(match: Pick<MatchDoc, 'status' | 'ended' | 'seats'>, viewer: string | null): string {
  const ended = match.ended;
  if (match.status !== 'abandoned' || !ended) return t('match.abandoned.abandoned');
  const name = Object.values(match.seats).find((s) => s?.uid === ended.by)?.displayName ?? t('match.abandoned.aPlayer');
  const you = ended.by === viewer;
  if (ended.reason === 'ruleset') return you ? t('match.abandoned.closedYou') : t('match.abandoned.closed', { name });
  if (ended.reason === 'concession') return you ? t('match.abandoned.concededYou') : t('match.abandoned.conceded', { name });
  return you ? t('match.abandoned.claimedYou') : t('match.abandoned.claimed', { name });
}
