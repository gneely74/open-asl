import type { Catalog } from '..';

/** The English text of the shared interface pieces (src/ui). */
export const ui = {
  /** A part of the screen failed to draw. `what` is the caller's: "the app", "the top bar". */
  'ui.errorBoundary.failed': 'Something went wrong in {what}.',
  'ui.errorBoundary.reportHint':
    'If it happens again, please use Report a bug after reloading: the report includes this error.',
  'ui.errorBoundary.tryAgain': 'Try again',
  'ui.errorBoundary.reload': 'Reload',

  /** A dialog's close button (✕), for screen readers. */
  'ui.modal.close': 'Close',

  /** How long ago something happened, in lists and chat. */
  'ui.time.justNow': 'just now',
  /** `n` is a number of minutes. */
  'ui.time.minutesAgo': '{n} min ago',
  /** `n` is a number of hours. */
  'ui.time.hoursAgo': '{n} h ago',
  /** `n` is a number of days. */
  'ui.time.daysAgo': '{n} d ago',
} as const satisfies Catalog;
