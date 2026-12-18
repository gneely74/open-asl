import type { Catalog } from '..';

/** The English text of the lobby (src/lobby and src/lobby-v2). */
export const lobby = {
  /** A player's rank, rating and record (wins–losses–draws), under their name in a list. */
  'lobby.userPicker.record': '{rank} · {elo} Elo · {wins}–{losses}–{draws}',
  /** After a player's record, for one who takes no challenges. */
  'lobby.userPicker.notAvailable': 'not available',
  /** The presence dot's accessible name. */
  'lobby.userPicker.inLobby': 'In the Lobby',
  'lobby.userPicker.inLobbyNotAvailable': 'In the Lobby, not available',
  'lobby.userPicker.placeholder': "Type a player's name",
  'lobby.userPicker.find': 'Find a player',
  'lobby.userPicker.here': 'In the Lobby now',
  'lobby.userPicker.everyoneElse': 'Everyone else',
  'lobby.userPicker.allPlayers': 'All players',
  'lobby.userPicker.typeStart': 'Type the start of a name to find anyone else.',
  'lobby.userPicker.typeMore': 'Type more of the name to narrow the list.',
  'lobby.userPicker.noOne': 'No one by that name.',

  /** A match's result: `side` is the winning side's name. */
  'lobby.matchList.victory': '{side} victory',
  'lobby.matchList.draw': 'Draw',
  'lobby.matchList.openSeat': 'Open seat · waiting for an opponent',
  'lobby.matchList.abandoned': 'Abandoned',
  'lobby.matchList.withdrawn': 'Withdrawn',
  'lobby.matchList.outdated': 'Recorded under older rules · cannot be resumed',
  'lobby.matchList.settingUp': 'Setting up',
  /** Where a match stands: `phase` is the phase's name, `side` the attacking side's. */
  'lobby.matchList.turn': 'Turn {turn} · {phase} · {side} attacking',
  /** In a match's status line, after where it stands. */
  'lobby.matchList.waitingFor': 'waiting for {name}',
  'lobby.matchList.outOfTime': 'out of time',
  /** The time left on a match's clock: `time` is a duration ("3h 20m"). */
  'lobby.matchList.timeLeft': '{time} left',
  'lobby.matchList.hotseat': 'Hotseat',
  'lobby.matchList.online': 'Online',
  'lobby.matchList.yourMove': 'Your move',
  /** Between two players or two sides: "Able vs Baker". */
  'lobby.matchList.vs': 'vs',
  /** An empty seat, where a player's name would be. */
  'lobby.matchList.open': 'open',
  'lobby.matchList.sidesByLot': '(sides drawn by lot)',
  'lobby.matchList.resume': 'Resume',
  /** Button: open an online match. */
  'lobby.matchList.openMatch': 'Open',
  'lobby.matchList.finishFirst': 'Finish your current match first',
  'lobby.matchList.join': 'Join',
  'lobby.matchList.view': 'View',
  'lobby.matchList.abandon': 'Abandon',
  'lobby.matchList.endMatchTip':
    'The rules changed since this match was recorded; it cannot be resumed. Ending it counts for nothing.',
  'lobby.matchList.endMatch': 'End match',
  'lobby.matchList.withdraw': 'Withdraw',
  'lobby.matchList.abandonTitle': 'Abandon this game?',
  'lobby.matchList.endTitle': 'End this match?',
  'lobby.matchList.abandonText': 'It cannot be resumed.',
  'lobby.matchList.endText':
    'It was recorded under older rules and cannot be resumed. Nobody wins or loses.',
  'lobby.matchList.keepIt': 'Keep it',
  'lobby.matchList.cancel': 'Cancel',

  'lobby.lobbyChatDock.title': 'Lobby chat',
  /** On the chat bar: how many players are in the Lobby. */
  'lobby.lobbyChatDock.here': '{n} here',
  /** The roster's tab in the chat dock: `n` is how many players are in the Lobby. */
  'lobby.lobbyChatDock.whoIsHere': "Who's here · {n}",

  /** Tooltip of a scenario's name: clicking it opens its card. */
  'lobby.scenarioLink.open': 'Open the scenario card',

  'lobby.newsPage.pinned': 'Pinned',
  'lobby.newsPage.empty': 'Field reports and announcements will appear here.',

  'lobby.rulesetGate.eyebrow': 'Choose your field manual',
  'lobby.rulesetGate.title': 'How do you want to play?',
  'lobby.rulesetGate.intro':
    'Your choice filters every scenario, opponent, table, and result in the Lobby. You can change it at any time.',
  'lobby.rulesetGate.comingSoon': 'Coming soon',
  'lobby.rulesetGate.inDevelopment': 'In development',
  'lobby.rulesetGate.available': 'Available now',

  /** Tooltip on a player who takes no challenges. */
  'lobby.availability.notAvailableTip':
    'Not available for challenges right now. You can still chat with them.',
  /** Tooltip of the player's own availability switch, while it is off. */
  'lobby.availability.offTip':
    'Not available: no one can send you a challenge. You still show in the Lobby and can chat. Click to take challenges again.',
  'lobby.availability.onTip':
    'Available: other players can challenge you. Click to stop challenges while you stay in the Lobby.',
  'lobby.availability.off': 'Not available',
  'lobby.availability.on': 'Available',

  /** An announcement's status in the admin list. */
  'lobby.adminAnnouncements.tagDraft': 'draft',
  'lobby.adminAnnouncements.tagScheduled': 'scheduled',
  'lobby.adminAnnouncements.tagPublished': 'published',
  'lobby.adminAnnouncements.tagArchived': 'archived',
  /** A pinned announcement's status in the admin list: `status` is one of the above. */
  'lobby.adminAnnouncements.tagPinned': '{status} · pinned',
  'lobby.adminAnnouncements.checking': 'Checking clearance…',
  'lobby.adminAnnouncements.restricted': 'Restricted',
  'lobby.adminAnnouncements.adminOnly': 'Administrator access required.',
  'lobby.adminAnnouncements.eyebrow': 'Communications',
  'lobby.adminAnnouncements.title': 'Announcements',
  'lobby.adminAnnouncements.intro': 'Draft, schedule, pin, and publish Lobby news.',
  'lobby.adminAnnouncements.new': 'New announcement',
  'lobby.adminAnnouncements.edit': 'Edit',
  'lobby.adminAnnouncements.newsDesk': 'News desk',
  'lobby.adminAnnouncements.editTitle': 'Edit announcement',
  /** The announcement's title field. */
  'lobby.adminAnnouncements.titleField': 'Title',
  'lobby.adminAnnouncements.summary': 'Summary',
  'lobby.adminAnnouncements.body': 'Body',
  'lobby.adminAnnouncements.bodyHelp': 'Plain text with paragraph breaks; HTML is never rendered.',
  'lobby.adminAnnouncements.image': 'Hero image',
  /** Alternative text of the uploaded image. */
  'lobby.adminAnnouncements.preview': 'Preview',
  'lobby.adminAnnouncements.video': 'YouTube or Vimeo URL',
  'lobby.adminAnnouncements.status': 'Status',
  'lobby.adminAnnouncements.draft': 'Draft',
  'lobby.adminAnnouncements.scheduled': 'Scheduled',
  'lobby.adminAnnouncements.published': 'Published',
  'lobby.adminAnnouncements.archived': 'Archived',
  'lobby.adminAnnouncements.publishAt': 'Publication time',
  'lobby.adminAnnouncements.pin': 'Pin to top',
  'lobby.adminAnnouncements.cancel': 'Cancel',
  'lobby.adminAnnouncements.save': 'Save',

  'lobby.lobbyIdleGuard.kicker': 'Idle timeout',
  'lobby.lobbyIdleGuard.title': 'Still in the Lobby?',
  'lobby.lobbyIdleGuard.text':
    'You have been inactive for 28 minutes. Your Lobby seat will close in two minutes so the online roster stays accurate.',
  'lobby.lobbyIdleGuard.keep': 'Keep me in',
  'lobby.lobbyIdleGuard.signOut': 'Sign out now',

  'lobby.lobbyShell.home': 'Home',
  'lobby.lobbyShell.scenarios': 'Scenarios',
  'lobby.lobbyShell.games': 'Games',
  'lobby.lobbyShell.chat': 'Chat',
  /** The accessible name of the brand link to the Lobby's home. */
  'lobby.lobbyShell.brand': 'Open ASL Lobby',
  /** Under the brand, and the main navigation's accessible name. */
  'lobby.lobbyShell.lobby': 'Lobby',
  'lobby.lobbyShell.settings': 'Settings',
  'lobby.lobbyShell.signOut': 'Sign out',
  'lobby.lobbyShell.ruleset': 'Ruleset',
  'lobby.lobbyShell.inDevelopment': 'In development',
  /** Link: choose another ruleset. */
  'lobby.lobbyShell.change': 'Change',

  /** The roster is not shown: `reason` is a database error, or one of the two reasons below. */
  'lobby.lobbyUsers.unavailable':
    'Presence is unavailable right now ({reason}); the roster cannot be shown.',
  'lobby.lobbyUsers.noAnswer': 'no answer from the presence server',
  'lobby.lobbyUsers.readFailed': 'read failed',
  'lobby.lobbyUsers.title': 'In the Lobby',
  /** How many players are in the Lobby. */
  'lobby.lobbyUsers.online': '{n} online',
  /** The presence dot's accessible name. */
  'lobby.lobbyUsers.dotOnline': 'Online',
  'lobby.lobbyUsers.dotNotAvailable': 'Online, not available',
  /** A player's rank and rating. */
  'lobby.lobbyUsers.rating': '{rank} · {elo} Elo',
  /** A muted player's rank and rating, in the roster. */
  'lobby.lobbyUsers.rankMuted': '{rank} · {elo} · muted',
  'lobby.lobbyUsers.you': 'You',
  'lobby.lobbyUsers.unmuteTip': 'Show their chat messages again',
  'lobby.lobbyUsers.muteTip': 'Hide their chat messages',
  'lobby.lobbyUsers.unmute': 'Unmute',
  'lobby.lobbyUsers.mute': 'Mute',
  'lobby.lobbyUsers.challenge': 'Challenge',
  'lobby.lobbyUsers.quiet': 'The Lobby is quiet.',
  'lobby.lobbyUsers.checking': 'Checking who is here…',

  /** Text of the "VS" seal between the two nations' emblems on the atlas pins. */
  'lobby.matchupBadge.vs': 'VS',

  'lobby.lobbyHome.welcome': 'Welcome back, {name}.',
  /** The player's rank, rating and ranked record (wins–losses–draws). */
  'lobby.lobbyHome.record': '{rank} · {elo} Elo · {wins}–{losses}–{draws} ranked',
  'lobby.lobbyHome.explore': 'Explore scenarios',
  'lobby.lobbyHome.findGame': 'Find a game',
  'lobby.lobbyHome.yourGames': 'Your games',
  /** How many of the player's games wait on their move. */
  'lobby.lobbyHome.awaiting': '{n} awaiting your move',
  /** How many of the player's games are in progress. */
  'lobby.lobbyHome.inProgress': '{n} in progress',
  'lobby.lobbyHome.gamesDesk': 'Games desk',
  'lobby.lobbyHome.noGames': 'No games in progress.',
  'lobby.lobbyHome.pickScenario': 'Pick a scenario',
  'lobby.lobbyHome.joinTable': 'Join an open table',
  'lobby.lobbyHome.loading': 'Loading…',
  'lobby.lobbyHome.showAll': 'Show all {n} games',
  'lobby.lobbyHome.liveTables': 'Live tables',
  'lobby.lobbyHome.live': '● Live',
  'lobby.lobbyHome.browseAll': 'Browse all',
  'lobby.lobbyHome.noLive': 'No public games are under way. Post one from the games desk.',
  /** The players in the Lobby beyond those listed. */
  'lobby.lobbyHome.more': '+{n} more',
  'lobby.lobbyHome.openChat': 'Open lobby chat',

  /** Before the scenario's name, at the top of the deploy desk. */
  'lobby.gamesHub.challenge': 'Challenge',
  'lobby.gamesHub.deploy': 'Deploy',
  /** A scenario's length, among its place and year. */
  'lobby.gamesHub.turns': '{n} turns',
  'lobby.gamesHub.readBriefing': 'Read briefing',
  'lobby.gamesHub.changeScenario': 'Change scenario',
  'lobby.gamesHub.pickForChallenge':
    'Pick the scenario you want to fight on the atlas. You come straight back here to send the challenge.',
  'lobby.gamesHub.startGame': 'Start a game',
  'lobby.gamesHub.unplayable':
    'That scenario cannot be deployed from this lobby. Choose another on the atlas.',
  'lobby.gamesHub.choose':
    'Choose a scenario on the atlas, then play it hotseat or against another player.',
  /** `computer` is the computer opponent's name. */
  'lobby.gamesHub.chooseWithComputer':
    'Choose a scenario on the atlas, then play it hotseat, against {computer}, or against another player.',
  'lobby.gamesHub.openAtlas': 'Open the atlas',
  'lobby.gamesHub.liveTitle': 'Live public tables',
  'lobby.gamesHub.livePage': 'Page {page} · up to 25 at a time',
  'lobby.gamesHub.liveLoading': 'Loading live tables…',
  'lobby.gamesHub.liveEmpty': 'No public games are in progress.',
  'lobby.gamesHub.previous': 'Previous 25',
  'lobby.gamesHub.next': 'Next 25',
  'lobby.gamesHub.recentTitle': 'Recent results',
  'lobby.gamesHub.recentTools': 'Public games · latest first',
  /** A recent result: the names of the players (or sides). */
  'lobby.gamesHub.beat': '{winner} beat {loser}',
  'lobby.gamesHub.drew': '{a} and {b} drew',
  /** How a match ended, when no reason is recorded. */
  'lobby.gamesHub.finished': 'finished',
  /** Link to a match's after action report. */
  'lobby.gamesHub.aar': 'AAR',

  /** What the optional rule Battlefield Integrity does, after its name and rule reference. */
  'lobby.deployPanel.battlefieldIntegrity':
    "the card brackets a side's starting MMC BPV: losses of 10% make it check, and a Final DR ≥ 12 lowers its ELR. On as the card prints it; untick to leave it out. The opponent sees it on the table before joining.",
  'lobby.deployPanel.youPlay': 'You play',
  /** Side choice: drawn by lot. */
  'lobby.deployPanel.random': 'Random',
  'lobby.deployPanel.gameType': 'Game type',
  'lobby.deployPanel.ranked': 'Ranked',
  'lobby.deployPanel.friendly': 'Friendly',
  'lobby.deployPanel.visibility': 'Visibility',
  'lobby.deployPanel.public': 'Public',
  'lobby.deployPanel.private': 'Private',
  'lobby.deployPanel.rankedNote':
    'Ranked games are public, count for Elo, and feed the scenario record.',
  'lobby.deployPanel.privateNote':
    'Private friendly games award experience but cannot be watched or counted.',
  'lobby.deployPanel.publicNote': 'Public friendly games award experience without touching Elo.',
  'lobby.deployPanel.randomNote': 'Sides are drawn by lot when the opponent arrives.',
  /** `side` is the side's emblem and name. */
  'lobby.deployPanel.opponentTakes': 'Your opponent takes the {side}.',
  'lobby.deployPanel.balance': 'Balance',
  /** After a balance provision that cannot be chosen yet: `reason` says why. */
  'lobby.deployPanel.notYet': '(not available yet: {reason})',
  'lobby.deployPanel.optionalRules': 'Optional rules',
  'lobby.deployPanel.challengeName': 'Challenge {name}',
  'lobby.deployPanel.finding': 'Finding the player…',
  /** `open` is the link "Open it" below, to the player's match. */
  'lobby.deployPanel.seatedChallenge':
    'You are already seated in an online match. {open} and finish or leave it before challenging anyone.',
  'lobby.deployPanel.seatedStart':
    'You are already seated in an online match. {open} and finish or leave it before starting another.',
  'lobby.deployPanel.openIt': 'Open it',
  'lobby.deployPanel.targetNotAvailable':
    '{name} is not available for challenges right now. You can still chat with them in the Lobby.',
  /** `name` is the challenged player's, `home` the link "Back to Home" below. */
  'lobby.deployPanel.sentChallenge':
    'Challenge sent to {name}. They get a pop-up wherever they are in the Lobby; you will be taken to the table when they accept. Cancel it from the strip above. {home}',
  'lobby.deployPanel.backHome': 'Back to Home',
  'lobby.deployPanel.sending': 'Sending…',
  'lobby.deployPanel.send': 'Send challenge',
  'lobby.deployPanel.sendTo': 'Send challenge to {name}',
  'lobby.deployPanel.anotherWay': 'Play it another way',
  'lobby.deployPanel.playNow': 'Play now',
  'lobby.deployPanel.hotseat': 'Hotseat',
  'lobby.deployPanel.hotseatText':
    'Both sides at this screen. The game is saved as you play and can be resumed from Home. Hotseat games always get an after action report; only you see them on your record.',
  'lobby.deployPanel.opening': 'Opening the table…',
  'lobby.deployPanel.startHotseat': 'Start hotseat game ▶',
  /** `side` and `otherSide` are side names, `computer` the computer opponent's name. */
  'lobby.deployPanel.computerText':
    'You command the {side}; {computer} takes the {otherSide}. Same rules and dice. No rating or experience; a win counts toward the {computer} decorations.',
  'lobby.deployPanel.computerCannot':
    '{computer} cannot play this scenario yet: it plays the infantry-only scenarios so far.',
  'lobby.deployPanel.computerPublic':
    'Public games against {computer} get an after action report and show on your service record.',
  'lobby.deployPanel.computerPrivate':
    'A private game against {computer} gets no report and stays off your record.',
  'lobby.deployPanel.startComputer': 'Start vs {computer} ▶',
  'lobby.deployPanel.anotherPlayer': 'Another player',
  'lobby.deployPanel.personText':
    'Challenge someone directly, open a seat for whoever is free, or post times and schedule a session.',
  'lobby.deployPanel.chooseBelow': 'Choose below ▼',
  'lobby.deployPanel.playPerson': 'Play a person ▶',
  'lobby.deployPanel.devFixtures': 'Dev fixtures',
  'lobby.deployPanel.devOnly': 'development build only',
  'lobby.deployPanel.devText':
    'A hotseat game that starts at a set position, built from legal actions and recorded like any other.',
  'lobby.deployPanel.challengePlayer': 'Challenge a player',
  'lobby.deployPanel.challengeText':
    'They get a pop-up wherever they are in the Lobby. Accepting opens the board for you both.',
  'lobby.deployPanel.sent':
    'Challenge sent to {name}. You will be taken to the table when they accept; cancel it from the strip above.',
  'lobby.deployPanel.someoneElse': 'Someone else…',
  'lobby.deployPanel.choosePlayer': 'Choose a player…',
  'lobby.deployPanel.openSeat': 'Open a seat',
  'lobby.deployPanel.openSeatPrivate':
    'A private game cannot be found from the Lobby, so there is no seat to open. Challenge a player or post times instead, or make the game public.',
  'lobby.deployPanel.openSeatText':
    'Post a public table right now. The first free player to join sits down and the game begins.',
  'lobby.deployPanel.schedule': 'Schedule a session',
  'lobby.deployPanel.scheduleText':
    'Offer the times you can play; an opponent picks a start and you both get a reminder.',
  'lobby.deployPanel.hideForm': 'Hide the form',
  'lobby.deployPanel.postAvailability': 'Post availability…',

  /** A game's type and visibility, in a line or inside the sentence `posting`. */
  'lobby.gameListings.ranked': 'ranked',
  'lobby.gameListings.friendly': 'friendly',
  'lobby.gameListings.public': 'public',
  'lobby.gameListings.private': 'private',
  'lobby.gameListings.boardTitle': 'Open game posts',
  'lobby.gameListings.page': 'Page {page}',
  'lobby.gameListings.pageMore': 'Page {page} · more available',
  'lobby.gameListings.scenario': 'Scenario',
  /** Beside the scenario filter, when the search matches too many scenarios. */
  'lobby.gameListings.firstMatches': 'first {shown} of {total} matches',
  'lobby.gameListings.scenarioPlaceholder': 'Number or title',
  /** The game type filter. */
  'lobby.gameListings.type': 'Type',
  'lobby.gameListings.anyType': 'Ranked or friendly',
  'lobby.gameListings.timeZone': 'Time zone',
  /** Toggle beside "Time zone": any time zone, or the player's own. */
  'lobby.gameListings.zoneAny': 'any',
  'lobby.gameListings.zoneMine': 'mine',
  'lobby.gameListings.anyZone': 'Any time zone',
  'lobby.gameListings.from': 'Starting from',
  'lobby.gameListings.until': 'Until',
  'lobby.gameListings.clearFilters': 'Clear filters',
  'lobby.gameListings.noMatch': 'No open posts match these filters.',
  'lobby.gameListings.empty':
    'No open posts. Choose a scenario and post your availability to put one on the board.',
  'lobby.gameListings.previous': 'Previous {n}',
  'lobby.gameListings.next': 'Next {n}',
  'lobby.gameListings.schedule': 'Your schedule',
  'lobby.gameListings.nothingScheduled': 'Nothing scheduled.',
  'lobby.gameListings.opensTip': 'The table opens 15 minutes before the start',
  /** `time` is a duration ("3h 20m"). */
  'lobby.gameListings.opensIn': 'Opens in {time}',
  'lobby.gameListings.openTable': 'Open table',
  'lobby.gameListings.tableClosed': 'Table closed · start time passed',
  /** A scheduled session: `date` is its start, `name` the other player's. */
  'lobby.gameListings.scheduledWith': '{date} · with {name}',
  'lobby.gameListings.posted': 'Posted · waiting for an opponent to pick a time',
  'lobby.gameListings.remove': 'Remove',
  'lobby.gameListings.cancelTitle': 'Cancel this session?',
  /** `date` is the session's start ("Monday, Dec 14, 6:00 PM"). */
  'lobby.gameListings.expecting': '{name} is expecting you {date}.',
  'lobby.gameListings.cancelHost':
    'Cancelling takes the game off both your schedules and your post comes down.',
  'lobby.gameListings.cancelGuest':
    "Cancelling takes it off both your schedules; {name}'s post goes back on the board for someone else.",
  'lobby.gameListings.cancelSession': 'Cancel session',
  /** Inside the sentence `posting`, for `sides`. */
  'lobby.gameListings.randomSides': 'random sides',
  /** Inside the sentence `posting`, for `sides`: `side` is the side's emblem and name. */
  'lobby.gameListings.youPlay': 'you play the {side}',
  /**
   * `scenario` is the scenario's name, `competition` and `visibility` the words above ("ranked",
   * "public"), `sides` "random sides" or "you play the …".
   */
  'lobby.gameListings.posting':
    'Posting {scenario} as a {competition} {visibility} game, {sides}. Each block is a range of times you are willing to start; an opponent picks one, and the table opens 15 minutes before it.',
  'lobby.gameListings.length': 'Expected length',
  /** A session's expected length, in the list of choices. */
  'lobby.gameListings.hours': '{hours} hours',
  'lobby.gameListings.hoursSuggested': '{hours} hours · suggested',
  'lobby.gameListings.yourZone': 'Your time zone',
  'lobby.gameListings.times': 'Times you can start',
  'lobby.gameListings.earliest': 'Earliest start',
  'lobby.gameListings.latest': 'Latest start',
  'lobby.gameListings.removeBlock': 'Remove block',
  'lobby.gameListings.addBlock': '+ Add another time block',
  'lobby.gameListings.post': 'Post game',
  /** Why a start time cannot be taken (tooltip, and lowercased after `noFreeStart`). */
  'lobby.gameListings.youBusy': 'You already have a game then',
  'lobby.gameListings.hostBusy': '{name} already has a game then',
  /** After the scenario's sides: `side` is the host's side, emblem and name. */
  'lobby.gameListings.hostPlays': 'host plays {side}',
  'lobby.gameListings.sidesByLot': 'sides by lot',
  /** `zone` is the host's time zone ("Europe/Paris"). */
  'lobby.gameListings.about': 'About {hours} hours · host in {zone}',
  'lobby.gameListings.ownWindow': 'Opponents pick a start time in this window.',
  'lobby.gameListings.passed': 'This window has passed.',
  /** `reason` is one of the two reasons above, lowercased. */
  'lobby.gameListings.noFreeStart': 'No free start in this window: {reason}.',
  /** Tooltip of a start time: when the session would start and end. */
  'lobby.gameListings.slotTip': '{start} to {end}',
  'lobby.gameListings.yourPost': 'Your post',
  /** `day` is a date ("Mon, Dec 14"), `time` a time of day. */
  'lobby.gameListings.scheduleAt': 'Schedule {day}, {time}',
  'lobby.gameListings.pickStart': 'Pick a start time',
  'lobby.gameListings.playsUntil': 'Plays until about {time} your time.',

  'lobby.scenarioExplorer.january': 'January',
  'lobby.scenarioExplorer.february': 'February',
  'lobby.scenarioExplorer.march': 'March',
  'lobby.scenarioExplorer.april': 'April',
  'lobby.scenarioExplorer.may': 'May',
  'lobby.scenarioExplorer.june': 'June',
  'lobby.scenarioExplorer.july': 'July',
  'lobby.scenarioExplorer.august': 'August',
  'lobby.scenarioExplorer.september': 'September',
  'lobby.scenarioExplorer.october': 'October',
  'lobby.scenarioExplorer.november': 'November',
  'lobby.scenarioExplorer.december': 'December',
  /** The map's credits (HTML): each placeholder is a link holding the name of the source. */
  'lobby.scenarioExplorer.attribution': '{openFreeMap} © {openMapTiles} Data from {openStreetMap}',
  'lobby.scenarioExplorer.title': 'Scenario atlas',
  'lobby.scenarioExplorer.search': 'Title, place, vehicle, gun…',
  'lobby.scenarioExplorer.region': 'Region',
  'lobby.scenarioExplorer.allRegions': 'All regions',
  'lobby.scenarioExplorer.allied': 'Allied nation',
  'lobby.scenarioExplorer.anyAllied': 'Any Allied nation',
  'lobby.scenarioExplorer.axis': 'Axis nation',
  'lobby.scenarioExplorer.anyAxis': 'Any Axis nation',
  /** The game product a scenario comes from. */
  'lobby.scenarioExplorer.product': 'Product',
  'lobby.scenarioExplorer.allProducts': 'All products',
  'lobby.scenarioExplorer.month': 'Month',
  'lobby.scenarioExplorer.anyMonth': 'Any month',
  'lobby.scenarioExplorer.years': 'Years',
  'lobby.scenarioExplorer.fromYear': 'From year',
  /** First choice of the "from year" list. */
  'lobby.scenarioExplorer.from': 'From',
  'lobby.scenarioExplorer.toYear': 'To year',
  /** First choice of the "to year" list. */
  'lobby.scenarioExplorer.to': 'To',
  'lobby.scenarioExplorer.playable': 'Playable now',
  /** `computer` is the computer opponent's name. */
  'lobby.scenarioExplorer.botTip': 'Scenarios {computer} can play',
  'lobby.scenarioExplorer.botPlays': '{computer} can play',
  'lobby.scenarioExplorer.hint': 'Click a pin on the map, or a scenario below, to open its card.',
  /** How many scenarios the filters leave: `n` is the number, in bold. */
  'lobby.scenarioExplorer.count': '{n} scenarios',
  'lobby.scenarioExplorer.clear': 'Clear',
  'lobby.scenarioExplorer.results': 'Scenario results',
  'lobby.scenarioExplorer.globe': 'Interactive scenario globe',
  'lobby.scenarioExplorer.briefing': 'Complete scenario briefing',
  'lobby.scenarioExplorer.atLocation': '{n} scenarios at this location',
  'lobby.scenarioExplorer.challengeWith': 'Challenge with this scenario',
  'lobby.scenarioExplorer.choose': 'Choose this scenario',
  'lobby.scenarioExplorer.close': 'Close scenario',
  'lobby.scenarioExplorer.closeTip': 'Close (Esc)',
  'lobby.scenarioExplorer.record': 'Community record',
  'lobby.scenarioExplorer.publicPlays': 'Public plays',
  'lobby.scenarioExplorer.rankedResults': 'Ranked results',
  'lobby.scenarioExplorer.balance': 'Perceived balance',
  /** How many more ranked results the scenario needs before its balance is shown. */
  'lobby.scenarioExplorer.needed': '{n} more ranked results needed',
  'lobby.scenarioExplorer.awaiting': 'Awaiting play',
  /** A side's wins in the scenario's community record: `side` is its name, in bold. */
  'lobby.scenarioExplorer.wins': '{side} {n} wins',
  'lobby.scenarioExplorer.unavailable': 'This scenario briefing is not available yet.',
} as const satisfies Catalog;
