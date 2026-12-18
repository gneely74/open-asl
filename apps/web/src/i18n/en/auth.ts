import type { Catalog } from '..';

/** The English text of signing in (src/auth). */
export const auth = {
  /** The splash shown while the sign-in state is being checked. */
  'auth.requireMember.checking': 'Checking papers…',
} as const satisfies Catalog;
