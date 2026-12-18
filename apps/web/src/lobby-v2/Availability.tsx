import { useState } from 'react';
import { api, errorOf } from '../firebase';
import { t, type MessageKey } from '../i18n';

/** Why a player who has set themselves not available offers no challenge: the key of the tooltip, shown with `t`. */
export const NOT_AVAILABLE = 'lobby.availability.notAvailableTip' as const satisfies MessageKey;

/**
 * The player's "not available" switch. While it is on, no one may send them a challenge (the server refuses one,
 * `sendInvite`); they still show in the Lobby and can chat. It stays on until they turn it off.
 */
export function AvailabilityToggle({ notAvailable }: { notAvailable: boolean }) {
  // The new state, shown at once while the server writes it (the profile snapshot then confirms it).
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const off = pending ?? notAvailable;
  const toggle = async () => {
    const next = !off;
    setPending(next);
    setError(null);
    try {
      await api('setAvailability', { notAvailable: next });
    } catch (e) {
      setError(errorOf(e).message);
    } finally {
      setPending(null);
    }
  };
  return (
    <button
      type="button"
      className={`availability-toggle ${off ? 'off' : 'on'}`}
      aria-pressed={off}
      disabled={pending !== null}
      onClick={() => void toggle()}
      title={error ?? (off ? t('lobby.availability.offTip') : t('lobby.availability.onTip'))}
    >
      <span className="dot" />
      <span className="label">{off ? t('lobby.availability.off') : t('lobby.availability.on')}</span>
    </button>
  );
}
