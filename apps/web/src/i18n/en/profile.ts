import type { Catalog } from '..';

/** The English text of the player's profile (src/profile). */
export const profile = {
  'profile.profileRedirect.finding': 'Finding that service record…',

  /** Changing one's own display name. */
  'profile.editName.length': '2 to 32 characters.',
  'profile.editName.label': 'Display name',
  'profile.editName.save': 'Save',
  'profile.editName.cancel': 'Cancel',

  /** Uploading a profile picture. */
  'profile.avatarUpload.type': 'PNG, JPEG or WebP only.',
  'profile.avatarUpload.size': 'Keep it under 2 MB.',
  'profile.avatarUpload.uploading': 'Uploading…',
  'profile.avatarUpload.upload': 'Upload a picture',
  'profile.avatarUpload.useGravatar': 'Use Gravatar',
  'profile.avatarUpload.hint': 'No picture? Your Gravatar for this email is shown.',

  /** Before a game, over the decorations a win would move forward. `side` is e.g. "Germans". */
  'profile.decorationHints.title': 'A win as the {side} counts toward',
  /** What a win does to a decoration, under its name. */
  'profile.decorationHints.nextClass': 'the next class',
  'profile.decorationHints.anotherStar': 'another star',
  'profile.decorationHints.earns': 'earns it',
  'profile.decorationHints.fewer': 'Fewer',
  /** A button that shows the rest of the list; `n` is how many more. */
  'profile.decorationHints.more': '{n} more',

  /** The decorations on a service record. */
  'profile.decorations.supreme': 'Supreme decorations',
  'profile.decorations.rack': 'Ribbon rack',
  /** `computer` is the computer opponent's name. */
  'profile.decorations.none':
    'No decorations yet. They are earned in ranked matches against other players and in games against {computer}.',
  /** `earned` is shown in bold. */
  'profile.decorations.count': '{earned} of {total} decorations earned',
  'profile.decorations.all': 'All decorations',
  /** Above a decoration's name in its dialog; `nation` is the nation that awards it. */
  'profile.decorations.kicker': '{nation} · Decoration',
  'profile.decorations.kickerBeta': '{nation} · Beta decoration',
  /** `level` is e.g. "2nd Class" or "3 awards"; `date` the date it was last awarded. */
  'profile.decorations.levelLast': '{level} · last on {date}',
  'profile.decorations.firstAwarded': 'First awarded {date}',
  'profile.decorations.details': 'Progress and details',
  /** `link` is a link whose text is profile.decorations.seeEach. */
  'profile.decorations.firstResult':
    'Your first counted result starts the count toward every decoration. {link}.',
  'profile.decorations.seeEach': 'See what each one asks',
  'profile.decorations.closest': 'Closest to coming next',
  /** A decoration already held, whose next level is near. */
  'profile.decorations.nextStar': '{name} · next star',

  /** In place of the date a decoration was awarded, when the date is not known yet. */
  'profile.shared.recently': 'recently',
  /** A campaign medal's level: each star after the first award. */
  'profile.shared.battleStars': { one: '{count} battle star', other: '{count} battle stars' },
  /** A decoration's level: how many times it was awarded. */
  'profile.shared.awards': '{level} awards',

  /** The page of every decoration. Filters, and which games a decoration counts. */
  'profile.decorationsPage.all': 'All',
  'profile.decorationsPage.earned': 'Earned',
  'profile.decorationsPage.notYet': 'Not yet',
  'profile.decorationsPage.againstPlayers': 'Against players',
  /** `computer` is the computer opponent's name. */
  'profile.decorationsPage.againstComputer': 'Against {computer}',
  'profile.decorationsPage.beta': 'Beta',
  'profile.decorationsPage.reading': 'Reading service record…',
  'profile.decorationsPage.noPlayer': 'No such player',
  'profile.decorationsPage.home': 'Return home',
  /** A link back to a player's profile; `name` is their nickname. */
  'profile.decorationsPage.back': '← {name}’s service record',
  'profile.decorationsPage.title': 'Ribbons & medals',
  'profile.decorationsPage.countOwn':
    '{earned} of {total} decorations earned. Each counts ranked matches against players or games against {computer}, from the day decorations began; open one to see the scenarios still to win.',
  /** On another player's record; `name` is their nickname. */
  'profile.decorationsPage.countOther':
    '{earned} of {total} decorations earned. Only {name} sees the scenario-by-scenario detail.',
  /** The accessible name of the filter tabs. */
  'profile.decorationsPage.show': 'Show',
  'profile.decorationsPage.progress': 'Progress',
  'profile.decorationsPage.awarded': 'Awarded {date}',
  /** `level` is e.g. "2nd Class" or "3 awards". */
  'profile.decorationsPage.awardedLevel': 'Awarded {date} · {level}',
  'profile.decorationsPage.allDecorations': '← All decorations',
  /** `last` is the date of the latest level. */
  'profile.decorationsPage.awardedLevelLast': 'Awarded {date} · {level}, last on {last}',
  'profile.decorationsPage.notEarned': 'Not yet earned.',
  'profile.decorationsPage.towardClass': 'Toward the next class',
  'profile.decorationsPage.towardStar': 'Toward the next star',
  'profile.decorationsPage.complete': 'Complete: nothing further to earn.',
  'profile.decorationsPage.onlyNameSees': 'Only {name} sees which scenarios count toward this.',
  'profile.decorationsPage.wins': 'Wins',
  /** `run` is the scenarios of the run, joined with " · ". */
  'profile.decorationsPage.currentRun':
    'Current run: {run}. A loss or a draw ends it; a win in a scenario already in the run starts it again from that win.',
  'profile.decorationsPage.currentRunNone':
    'Current run: none. A loss or a draw ends it; a win in a scenario already in the run starts it again from that win.',
  /** `wins` is the scenarios won by sudden death, joined with " · ". */
  'profile.decorationsPage.suddenDeath':
    "A sudden-death win is one the scenario's victory conditions end before the last turn. Won so far by sudden death: {wins}.",
  'profile.decorationsPage.suddenDeathNone':
    "A sudden-death win is one the scenario's victory conditions end before the last turn. Won so far by sudden death: none.",
  'profile.decorationsPage.goodConduct':
    'Every ranked match counts unless you concede before half its turns or run out of time; either starts the count again. An opponent who quits early or runs out of time leaves your count where it was.',
  'profile.decorationsPage.scenarios': 'Scenarios',
  'profile.decorationsPage.doneComputer':
    '{done} of {total} done. Wins over {computer} as the side shown.',
  'profile.decorationsPage.donePlayers':
    '{done} of {total} done. Wins against players as the side shown.',
  /** Tabs of the scenario checklist; `n` is how many scenarios each shows. */
  'profile.decorationsPage.todoCount': 'To do ({n})',
  'profile.decorationsPage.doneCount': 'Done ({n})',
  'profile.decorationsPage.theatre': 'Theatre',
  'profile.decorationsPage.everyTheatre': 'Every theatre',
  /** A checklist row's mark, for screen readers. */
  'profile.decorationsPage.rowDone': 'Done',
  'profile.decorationsPage.rowTodo': 'To do',
  'profile.decorationsPage.winCount': { one: '{count} win', other: '{count} wins' },
  'profile.decorationsPage.playComputer': 'Play {computer}',
  'profile.decorationsPage.findGame': 'Find a game',
  'profile.decorationsPage.allDone': 'Every scenario done.',
  'profile.decorationsPage.nothing': 'Nothing here yet.',

  /** A player's public profile, their service record. */
  'profile.publicProfile.reading': 'Reading service record…',
  'profile.publicProfile.noPlayer': 'No such player',
  'profile.publicProfile.home': 'Return home',
  'profile.publicProfile.eyebrow': 'Player service record',
  'profile.publicProfile.noNotes': 'No field notes yet.',
  /** `code` is the language's code in capitals, e.g. "EN". */
  'profile.publicProfile.language': 'Language {code}',
  'profile.publicProfile.edit': 'Edit profile',
  'profile.publicProfile.decorations': 'Decorations',
  'profile.publicProfile.ribbons': 'Ribbons & medals',
  'profile.publicProfile.battleLog': 'Battle log',
  'profile.publicProfile.battleHistory': 'Public battle history',
  'profile.publicProfile.onlyYou': 'Only you see this',
  'profile.publicProfile.hotseatGames': 'Hotseat games',
  /** Under "OPEN ASL" in the page's header. */
  'profile.publicProfile.frameTitle': 'Service record',
  'profile.publicProfile.enterLobby': 'Enter Lobby',
  'profile.publicProfile.rank': 'Rank',
  /** The rank progress bar, for screen readers; `rank` is the next rank's title. */
  'profile.publicProfile.progressTo': 'Progress to {rank}',
  'profile.publicProfile.topRank': 'Top rank',
  /** `remaining` is the XP still needed for `rank`, the next rank's title. */
  'profile.publicProfile.xpNext': '{xp} XP · {remaining} to {rank}',
  'profile.publicProfile.xpTop': '{xp} XP · highest rank',
  'profile.publicProfile.rating': 'Rating',
  'profile.publicProfile.rankedElo': 'Ranked Elo',
  'profile.publicProfile.record': 'Record',
  'profile.publicProfile.recordHelp': 'Wins · losses · draws',
  'profile.publicProfile.played': 'Played',
  'profile.publicProfile.rankedMatches': 'Ranked matches',
  'profile.publicProfile.linkCopied': 'Link copied',
  'profile.publicProfile.share': 'Share profile',
  'profile.publicProfile.editorEyebrow': 'Public profile',
  'profile.publicProfile.editorTitle': 'Edit service record',
  'profile.publicProfile.picture': 'Profile picture',
  'profile.publicProfile.nickname': 'Nickname',
  'profile.publicProfile.nicknameHelp': 'Unique · letters, numbers, underscores and hyphens',
  'profile.publicProfile.description': 'Description',
  'profile.publicProfile.location': 'City or region',
  'profile.publicProfile.preferredLanguage': 'Preferred language',
  'profile.publicProfile.cancel': 'Cancel',
  'profile.publicProfile.save': 'Save profile',
  /** Paging buttons of the battle log; `n` is how many games a page holds. */
  'profile.publicProfile.previous': 'Previous {n}',
  'profile.publicProfile.page': 'Page {n}',
  'profile.publicProfile.next': 'Next {n}',
  'profile.publicProfile.readingBattles': 'Reading the battle log…',
  'profile.publicProfile.noBattles': 'No public battles yet.',
  /** Under a battle's scenario: `side` is the player's side, `opponent` the opponent's nickname. */
  'profile.publicProfile.asSide': 'as the {side}',
  'profile.publicProfile.asSideVs': 'as the {side} · vs {opponent}',
  'profile.publicProfile.asSideFriendly': 'as the {side} · Friendly',
  'profile.publicProfile.asSideVsFriendly': 'as the {side} · vs {opponent} · Friendly',
  'profile.publicProfile.victory': 'Victory',
  'profile.publicProfile.defeat': 'Defeat',
  'profile.publicProfile.draw': 'Draw',
  /** A link to a game's after action report. */
  'profile.publicProfile.aar': 'AAR',
  'profile.publicProfile.replay': 'Replay',
  'profile.publicProfile.readingHotseat': 'Reading your hotseat games…',
  'profile.publicProfile.noHotseat': 'No finished hotseat games yet.',
  /** `note` is profile.publicProfile.onlyYouNote, set apart. */
  'profile.publicProfile.hotseatBoth': 'Both sides · Hotseat {note}',
  'profile.publicProfile.onlyYouNote': 'only you see this',
  /** `side` is the winning side's name. */
  'profile.publicProfile.sideVictory': '{side} victory',
} as const satisfies Catalog;
