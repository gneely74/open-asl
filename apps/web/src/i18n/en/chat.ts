import type { Catalog } from '..';

/** The English text of the chat (src/chat). */
export const chat = {
  'chat.chatPanel.lobbyTitle': 'Lobby chat',
  /** Beside the chat's title: `n` is how many of the latest messages are kept. */
  'chat.chatPanel.live': 'Live · latest {n}',
  'chat.chatPanel.quiet': 'Quiet',
  /** Tooltip of a message author's name. */
  'chat.chatPanel.profileTip': 'Open service record in a new tab',
  'chat.chatPanel.challenge': 'Challenge',
  'chat.chatPanel.mute': 'Mute',
  'chat.chatPanel.report': 'Report',
  'chat.chatPanel.empty': 'No messages yet. Say hello.',
  /** Inside `mutedNote` and `mutedNoteHidden`, for `players`. */
  'chat.chatPanel.playersMuted': { one: '{count} player muted', other: '{count} players muted' },
  /** Inside `mutedNoteHidden`, for `hidden`: messages of muted players not shown. */
  'chat.chatPanel.messagesHidden': {
    one: '{count} message hidden',
    other: '{count} messages hidden',
  },
  /** `players` is "3 players muted", `unmuteAll` the button "unmute everyone" below. */
  'chat.chatPanel.mutedNote': '{players}. Unmute from the roster, or {unmuteAll}.',
  /** As `mutedNote`, with `hidden`: "2 messages hidden". */
  'chat.chatPanel.mutedNoteHidden': '{players} · {hidden}. Unmute from the roster, or {unmuteAll}.',
  'chat.chatPanel.unmuteAll': 'unmute everyone',
  'chat.chatPanel.messageLobby': 'Message the Lobby…',
  'chat.chatPanel.messageTable': 'Message the table…',
  'chat.chatPanel.messageLabel': 'Chat message',
  'chat.chatPanel.send': 'Send',

  /** Tooltips of the chat dock's bar: `title` is the chat's name ("Lobby chat"). */
  'chat.chatDock.collapse': 'Collapse {title}',
  'chat.chatDock.open': 'Open {title}',
  /** On the collapsed chat bar: messages arrived since the player last looked. */
  'chat.chatDock.unread': '{n} new',
  /** The chat's tab, beside another pane (the roster). */
  'chat.chatDock.chat': 'Chat',
} as const satisfies Catalog;
