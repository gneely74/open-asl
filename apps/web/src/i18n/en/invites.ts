import type { Catalog } from '..';

/** The English text of invitations (src/invites). */
export const invites = {
  /** The side the challenger takes, inside `takes`. */
  'invites.inviteModal.sideAm': 'Americans',
  'invites.inviteModal.sideGe': 'Germans',
  'invites.inviteModal.sideRu': 'Russians',
  'invites.inviteModal.sideBr': 'British',
  'invites.inviteModal.sideAl': 'Allies',
  'invites.inviteModal.sideIt': 'Italians',
  'invites.inviteModal.kicker': 'Challenge received',
  /** `name` is the challenger's. */
  'invites.inviteModal.title': '{name} wants a fight',
  'invites.inviteModal.byLot': 'Sides are drawn by lot when you accept.',
  /** `name` is the challenger's, `side` one of the sides above ("Germans"). */
  'invites.inviteModal.takes': '{name} takes the {side}; you get the other side.',
  /** `sides` lists the sides the balance provisions favour. */
  'invites.inviteModal.balance': 'Balance in favour of {sides}.',
  /**
   * The game's terms: `competition` is "Ranked" or "Friendly" (in bold), `visibility` "public" or
   * "private", `clock` the pace's name (in bold), `blurb` its description.
   */
  'invites.inviteModal.terms':
    '{competition} · {visibility} · Clock: {clock} · {blurb}. Accepting opens the board for you both.',
  'invites.inviteModal.ranked': 'Ranked',
  'invites.inviteModal.friendly': 'Friendly',
  'invites.inviteModal.public': 'public',
  'invites.inviteModal.private': 'private',
  'invites.inviteModal.accept': 'Accept',
  'invites.inviteModal.decline': 'Decline',

  /** The challenger's rank, rating and record (wins–losses–draws). */
  'invites.senderCard.record': '{rank} · rating {elo} · {wins}–{losses}–{draws}',

  /** A challenge the player sent: `name` is the challenged player's, `scenario` the scenario. */
  'invites.outgoingInvites.sent': 'Challenge sent to {name} · {scenario} · waiting for an answer',
  'invites.outgoingInvites.cancel': 'Cancel',
} as const satisfies Catalog;
