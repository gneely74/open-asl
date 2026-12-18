import { useEffect, useState } from 'react';
import { t } from '../i18n';

/**
 * The current time, re-read every `everyMs`; for countdowns. With `at` (a deadline, ms since the epoch) it is also re-read
 * at that very moment, so what turns at the deadline (a window's handles greyed, "Time's up") turns then, not on the
 * next tick.
 */
export function useNow(everyMs = 1000, at: number | null = null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  useEffect(() => {
    if (at === null) return;
    // A new deadline is counted from the time now, not from the last tick.
    setNow(Date.now());
    const wait = at - Date.now();
    if (wait < 0) return;
    // A timer may fire a moment early: the time read is never before the deadline it was set for.
    const id = setTimeout(() => setNow(Math.max(Date.now(), at)), wait);
    return () => clearTimeout(id);
  }, [at]);
  return now;
}

/** Firestore Timestamps from either SDK, or nothing yet (a pending server timestamp). */
export function toDate(t: unknown): Date | null {
  if (!t) return null;
  if (t instanceof Date) return t;
  const ts = t as { toDate?(): Date };
  return typeof ts.toDate === 'function' ? ts.toDate() : null;
}

/** "just now", "4 min ago", "2 h ago", "3 d ago". */
export function ago(at: unknown): string {
  const d = toDate(at);
  if (!d) return t('ui.time.justNow');
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 45) return t('ui.time.justNow');
  if (s < 3600) return t('ui.time.minutesAgo', { n: Math.round(s / 60) });
  if (s < 86400) return t('ui.time.hoursAgo', { n: Math.round(s / 3600) });
  return t('ui.time.daysAgo', { n: Math.round(s / 86400) });
}
