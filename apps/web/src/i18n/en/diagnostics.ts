import type { Catalog } from '..';

/** The English text of error reports and diagnostics (src/diagnostics). */
export const diagnostics = {
  /** Shown when a game needs the new version of the site and it could not be fetched. */
  'diagnostics.gameRecovery.updateFailed':
    'The game update could not be loaded. Check your connection and try opening this game again.',
} as const satisfies Catalog;
