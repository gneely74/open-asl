import { t } from '../i18n';

/**
 * The banner over a commentator's board, big enough to read on a stream: whether the audience is watching the game as
 * it stands (LIVE), an earlier moment of it (REWOUND, or REPLAY once it has ended), or a position the commentators
 * have made up (VIRTUAL). The board pane's frame takes the same colour. `delay`: the full view is held back behind the
 * game while a "?" or a hidden unit is in play (A12.1 footnote 18), so following it is DELAYED, not LIVE, and every
 * status says how far it reaches.
 */
export function SsBanner({ status, live, where, behind, delay = null }: { status: 'live' | 'rewound' | 'virtual'; live: boolean; where: string; behind: number; delay?: { text: string; behind: number } | null }) {
  const held = delay ? <span className="ss-delay">{delay.text}{delay.behind > 0 ? ` · ${t('superSpectator.ssBanner.gameOn', { count: delay.behind })}` : ''}</span> : null;
  if (status === 'virtual')
    return (
      <div className="ss-banner virtual" role="status">
        <b>{t('superSpectator.ssBanner.virtual')}</b>
        <span>
          {where}
          {behind > 0 ? ` · ${t('superSpectator.ssBanner.gameOn', { count: behind })}` : ''}
        </span>
        {held}
      </div>
    );
  if (status === 'rewound')
    return (
      <div className="ss-banner rewound" role="status">
        <b>{live ? t('superSpectator.ssBanner.rewound') : t('superSpectator.ssBanner.replay')}</b>
        <span>{where}</span>
        {held}
      </div>
    );
  if (held && live)
    return (
      <div className="ss-banner delayed" role="status">
        <b>{t('superSpectator.ssBanner.delayed')}</b>
        <span>{where}</span>
        {held}
      </div>
    );
  return (
    <div className={`ss-banner ${live ? 'live' : 'final'}`} role="status">
      <b>{live ? <><i className="ss-dot" />{t('superSpectator.ssBanner.live')}</> : t('superSpectator.ssBanner.final')}</b>
      <span>{where}</span>
    </div>
  );
}
