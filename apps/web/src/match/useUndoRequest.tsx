import { useEffect, useState, type ReactNode } from 'react';
import type { MatchDoc } from '@asl/platform';
import { api, errorOf } from '../firebase';
import type { OnlineSession } from '../game/onlineSession';
import { Modal } from '../ui/Modal';
import { t } from '../i18n';

/**
 * Online undo: a player asks to take back their own last action and the opponent allows or
 * refuses it. A refusal stands until another action is played (or an allowed undo goes back to
 * the refused action). Returns what the board's Undo button needs and the dialogs to show.
 */
export function useUndoRequest(matchId: string, match: MatchDoc, session: OnlineSession, opponentName: string): { canUndo: boolean; askUndo(): void; dialogs: ReactNode } {
  const mySide = session.mySide;
  const undo = match.status === 'active' ? (match.undo ?? null) : null;
  const [asking, setAsking] = useState<'confirm' | 'busy' | null>(null);
  /** The id of this player's request whose answer this browser is waiting to show. */
  const [watching, setWatching] = useState<string | null>(null);
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A request still pending from before this board opened is followed like a fresh one.
  useEffect(() => {
    if (undo?.status === 'pending' && undo.side === mySide && watching === null) setWatching(undo.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undo?.id, undo?.status]);

  const refused = undo?.status === 'refused' && undo.side === mySide && undo.seq === match.actionCount;
  const canUndo =
    !!mySide &&
    match.status === 'active' &&
    !session.state.result &&
    !session.sending &&
    session.actionCount === match.actionCount &&
    session.lastSide === mySide &&
    undo?.status !== 'pending' &&
    !refused;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorOf(e).message);
      return false;
    }
  };

  const request = async () => {
    setAsking('busy');
    await run(async () => {
      const { id } = await api('requestUndo', { matchId, seq: match.actionCount });
      setWatching(id);
    });
    setAsking(null);
  };
  const cancel = () => {
    setWatching(null);
    void run(() => api('cancelUndo', { matchId }));
  };
  const answer = async (allow: boolean) => {
    if (!undo) return;
    setAnswering(true);
    await run(() => api('answerUndo', { matchId, id: undo.id, allow }));
    setAnswering(false);
  };

  const mine = watching !== null && undo?.id === watching ? undo : null;
  let dialog: ReactNode = null;
  if (asking) {
    dialog = (
      <Modal title={t('match.useUndoRequest.askTitle')} kicker={t('match.useUndoRequest.kicker')} onClose={asking === 'confirm' ? () => setAsking(null) : undefined}>
        <p>{t('match.useUndoRequest.askText')}</p>
        <div className="buttons">
          <button className="ghost" disabled={asking === 'busy'} onClick={() => setAsking(null)}>
            {t('match.useUndoRequest.cancel')}
          </button>
          <button className="primary" disabled={asking === 'busy'} onClick={request}>
            {t('match.useUndoRequest.ask')}
          </button>
        </div>
      </Modal>
    );
  } else if (watching !== null && mine?.status === 'pending') {
    dialog = (
      <Modal title={t('match.useUndoRequest.waitingTitle')} kicker={t('match.useUndoRequest.kicker')}>
        <p>{t('match.useUndoRequest.waitingText', { name: opponentName })}</p>
        <div className="buttons">
          <button className="ghost" onClick={cancel}>
            {t('match.useUndoRequest.cancelRequest')}
          </button>
        </div>
      </Modal>
    );
  } else if (watching !== null) {
    const text =
      mine?.status === 'allowed'
        ? t('match.useUndoRequest.allowedText', { name: opponentName })
        : mine?.status === 'refused'
          ? t('match.useUndoRequest.refusedText', { name: opponentName })
          : t('match.useUndoRequest.movedOn');
    dialog = (
      <Modal title={mine?.status === 'allowed' ? t('match.useUndoRequest.allowedTitle') : t('match.useUndoRequest.refusedTitle')} kicker={t('match.useUndoRequest.kicker')} onClose={() => setWatching(null)}>
        <p>{text}</p>
        <div className="buttons">
          <button className="primary" onClick={() => setWatching(null)}>
            {t('match.useUndoRequest.ok')}
          </button>
        </div>
      </Modal>
    );
  } else if (mySide && undo?.status === 'pending' && undo.side !== mySide) {
    dialog = (
      <Modal title={t('match.useUndoRequest.allowTitle', { name: opponentName })} kicker={t('match.useUndoRequest.kicker')}>
        <p>{t('match.useUndoRequest.allowText', { name: opponentName })}</p>
        <div className="buttons">
          <button className="ghost" disabled={answering} onClick={() => answer(false)}>
            {t('match.useUndoRequest.refuse')}
          </button>
          <button className="primary" disabled={answering} onClick={() => answer(true)}>
            {t('match.useUndoRequest.allow')}
          </button>
        </div>
      </Modal>
    );
  }

  return {
    canUndo,
    askUndo: () => setAsking('confirm'),
    dialogs: (
      <>
        {dialog}
        {error && <div className="save-warning">{error}</div>}
      </>
    ),
  };
}
