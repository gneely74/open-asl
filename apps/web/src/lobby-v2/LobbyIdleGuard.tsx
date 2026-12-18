import { useCallback, useEffect, useRef, useState } from 'react';
import { signOut } from '../auth/AuthProvider';
import { Modal } from '../ui/Modal';
import { ACTIVITY_CHANNEL } from './presenceRules';
import { t } from '../i18n';

const IDLE_LIMIT_MS = 30 * 60_000;
const WARNING_MS = 28 * 60_000;

/**
 * Releases idle Lobby seats while leaving active match pages entirely alone. Signing out ends the session in every tab of
 * the browser, so another tab of the app open on a match keeps it armed (`Presence` says so on `ACTIVITY_CHANNEL`): a Lobby
 * tab left open beside a match never signs the player out of it.
 */
export function LobbyIdleGuard() {
  const [warning, setWarning] = useState(false);
  const warningRef = useRef(false);
  const warningTimer = useRef<number | undefined>(undefined);
  const signOutTimer = useRef<number | undefined>(undefined);

  const clearTimers = useCallback(() => {
    window.clearTimeout(warningTimer.current);
    window.clearTimeout(signOutTimer.current);
  }, []);

  const arm = useCallback(() => {
    clearTimers();
    warningRef.current = false;
    setWarning(false);
    warningTimer.current = window.setTimeout(() => {
      warningRef.current = true;
      setWarning(true);
    }, WARNING_MS);
    signOutTimer.current = window.setTimeout(() => void signOut(), IDLE_LIMIT_MS);
  }, [clearTimers]);

  useEffect(() => {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(ACTIVITY_CHANNEL);
    const activity = () => {
      if (warningRef.current) return;
      arm();
      channel?.postMessage('active');
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((event) => window.addEventListener(event, activity, { passive: true }));
    if (channel) channel.onmessage = () => arm();
    arm();
    return () => {
      clearTimers();
      events.forEach((event) => window.removeEventListener(event, activity));
      channel?.close();
    };
  }, [arm, clearTimers]);

  if (!warning) return null;
  const keep = () => {
    arm();
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(ACTIVITY_CHANNEL);
      channel.postMessage('active');
      channel.close();
    }
  };
  return <Modal kicker={t('lobby.lobbyIdleGuard.kicker')} title={t('lobby.lobbyIdleGuard.title')}>
    <div className="idle-warning">
      <p>{t('lobby.lobbyIdleGuard.text')}</p>
      <div className="buttons">
        <button className="primary" autoFocus onClick={keep}>{t('lobby.lobbyIdleGuard.keep')}</button>
        <button className="ghost" onClick={() => void signOut()}>{t('lobby.lobbyIdleGuard.signOut')}</button>
      </div>
    </div>
  </Modal>;
}
