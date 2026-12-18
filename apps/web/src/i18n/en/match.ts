import type { Catalog } from '..';

/** The English text of matches (src/match). */
export const match = {
  /** Why an online match ended without a result, for an older match that does not record how. */
  'match.abandoned.abandoned': 'Abandoned.',
  /** The player who ended a match, when their name is not known: used as `name` below. */
  'match.abandoned.aPlayer': 'A player',
  'match.abandoned.closedYou':
    'You closed the match: its recording no longer plays under the current rules. It has no result.',
  /** `name` is the player who ended the match. */
  'match.abandoned.closed':
    '{name} closed the match: its recording no longer plays under the current rules. It has no result.',
  'match.abandoned.concededYou':
    'You conceded before the match reached its halfway point, so it was abandoned: no winner, no rating change, no battle record and no after action report.',
  'match.abandoned.conceded':
    '{name} conceded before the match reached its halfway point, so it was abandoned: no winner, no rating change, no battle record and no after action report.',
  'match.abandoned.claimedYou':
    'You claimed the win on a lapsed clock before the match reached its halfway point, so it was abandoned: no winner, no rating change, no battle record and no after action report.',
  'match.abandoned.claimed':
    '{name} claimed the win on a lapsed clock before the match reached its halfway point, so it was abandoned: no winner, no rating change, no battle record and no after action report.',

  /** Development builds only: `id` is the fixture's id. */
  'match.useDevFixture.begun': 'Dev fixture "{id}" not loaded: the game has already begun.',

  /** `status` is the HTTP status of the failed download. */
  'match.recordingRuntime.loadFailed': "Could not load this game's rules ({status})",
  /** `id` is the rules file's SHA-256 digest. */
  'match.recordingRuntime.integrity': 'Runtime integrity check failed: {id}',

  /** The bar under an online board: whose move it is, then the clock after " · ". */
  'match.matchBar.yourMove': 'Your move',
  'match.matchBar.waitingFor': 'Waiting for {name}',
  'match.matchBar.timeUp': "Time's up",
  /** Seconds left in a window's fixed wait. */
  'match.matchBar.seconds': '{n}s',
  'match.matchBar.outOfTime': 'out of time',

  'match.publicReplay.reading': 'Reading the recording…',
  'match.publicReplay.unavailable': 'Replay unavailable',
  'match.publicReplay.private': 'This match is private or no longer exists.',
  'match.publicReplay.readingPosition': 'Reading the position…',
  /** Why a spectator's order is refused. */
  'match.publicReplay.watching': 'You are watching this match',
  'match.publicReplay.live': 'Live · what both players can see',

  /** Why an order is refused on a hotseat board that fell behind its recording. */
  'match.usePersistedGame.locked': 'This board is out of step with the saved game.',

  /** `reason` is the rules engine's error. */
  'match.replayTimeline.noReplay':
    'The recorded game does not replay under the current rules: {reason}',
  'match.replayTimeline.noReconstruct': 'Could not reconstruct the recorded game: {reason}',

  /** A match's result: `side` is the winning side's name. */
  'match.waitingRoom.victory': '{side} victory',
  'match.waitingRoom.draw': 'Draw',
  'match.waitingRoom.withdrawn': 'The open seat was withdrawn.',
  /** The page's heading: `match` is the word below, set apart. */
  'match.waitingRoom.headWaiting': 'WAITING {match}',
  'match.waitingRoom.headOnline': 'ONLINE {match}',
  'match.waitingRoom.headMatch': 'MATCH',
  'match.waitingRoom.lobby': '← Lobby',
  'match.waitingRoom.table': 'Table',
  /** Between the side names of a seat whose side is drawn by lot: "Russian or German". */
  'match.waitingRoom.or': ' or ',
  'match.waitingRoom.byLot': 'Sides drawn by lot when the opponent arrives',
  'match.waitingRoom.openSeat': 'open seat · waiting for an opponent',
  'match.waitingRoom.waiting': 'Waiting for an opponent',
  /** `clock` is the pace's name (in bold), `blurb` its description. */
  'match.waitingRoom.clock':
    'Clock: {clock} · {blurb}. The board opens for both players the moment someone takes the empty seat. You can go back to the lobby; the seat stays posted.',
  'match.waitingRoom.over': 'Match over',
  'match.waitingRoom.aar': 'After action report',
  'match.waitingRoom.withdraw': 'Withdraw the open seat',
  'match.waitingRoom.briefing': 'Mission briefing',

  'match.useUndoRequest.kicker': 'Undo',
  'match.useUndoRequest.askTitle': 'Ask to undo?',
  'match.useUndoRequest.askText': 'Ask your opponent to undo the last action?',
  'match.useUndoRequest.cancel': 'Cancel',
  'match.useUndoRequest.ask': 'Ask',
  'match.useUndoRequest.waitingTitle': 'Waiting for opponent to decide',
  /** `name` is the opponent's. */
  'match.useUndoRequest.waitingText':
    '{name} is deciding whether to allow the undo. You can cancel the request and carry on with your turn.',
  'match.useUndoRequest.cancelRequest': 'Cancel request',
  'match.useUndoRequest.allowedText':
    '{name} allowed the undo. Your last action has been taken back.',
  'match.useUndoRequest.refusedText':
    '{name} refused the undo. The action stands, and cannot be asked about again until another action is played.',
  'match.useUndoRequest.movedOn':
    'The game moved on before your opponent answered. The action stands.',
  'match.useUndoRequest.allowedTitle': 'Undo allowed',
  'match.useUndoRequest.refusedTitle': 'Undo refused',
  'match.useUndoRequest.ok': 'OK',
  'match.useUndoRequest.allowTitle': 'Allow {name} to undo their last action?',
  'match.useUndoRequest.allowText':
    'The action is taken back and {name} plays on from before it. The dice stay as they were: playing it again gives the same rolls.',
  'match.useUndoRequest.refuse': 'Refuse',
  'match.useUndoRequest.allow': 'Allow',

  /** Why an order is refused while watching a replay. */
  'match.replayBoard.readOnly': 'Replay is read-only',
  'match.replayBoard.setup': 'Setup',
  /** Where the replay stands: `side` is the phase's side, `phase` the phase's name. */
  'match.replayBoard.where': 'Turn {turn} · {side} {phase}',
  'match.replayBoard.live': 'Live recording',
  /** The replay controls' accessible name. */
  'match.replayBoard.toolbar': 'Replay',
  'match.replayBoard.step': 'Step {step} of {last}',
  'match.replayBoard.olderRules': 'the rest of the recording needs older rules',
  /** Tooltips of the replay buttons, with their keyboard shortcut, and the buttons' names. */
  'match.replayBoard.startTip': 'Start (Home)',
  'match.replayBoard.start': 'Start',
  'match.replayBoard.prevTurnTip': 'Previous Player Turn (Shift+←)',
  'match.replayBoard.prevTurn': 'Previous Player Turn',
  'match.replayBoard.backTip': 'Step back (←)',
  'match.replayBoard.back': 'Step back',
  'match.replayBoard.pauseTip': 'Pause (Space)',
  'match.replayBoard.playTip': 'Play (Space)',
  'match.replayBoard.pause': 'Pause',
  'match.replayBoard.play': 'Play',
  'match.replayBoard.forwardTip': 'Step forward (→)',
  'match.replayBoard.forward': 'Step forward',
  'match.replayBoard.nextTurnTip': 'Next Player Turn (Shift+→)',
  'match.replayBoard.nextTurn': 'Next Player Turn',
  'match.replayBoard.endTip': 'End (End)',
  'match.replayBoard.end': 'End',
  'match.replayBoard.speed': 'Autoplay speed',
  'match.replayBoard.position': 'Replay position',
  /** Tooltip of a Game Turn's mark on the replay timeline: `side` is the side whose turn begins. */
  'match.replayBoard.turnTip': 'Turn {turn} · {side}',

  'match.matchRoute.noSuchMatch': 'No such match.',
  /** `id` is the scenario's id. */
  'match.matchRoute.unknownScenario': 'Unknown scenario {id}.',
  'match.matchRoute.unpacking': 'Unpacking the map…',
  'match.matchRoute.unavailable': 'Match unavailable',
  'match.matchRoute.noComputer': 'No computer opponent',
  'match.matchRoute.noComputerText': 'This build of Open ASL has no computer opponent.',
  'match.matchRoute.notYours': 'Not your table',
  /** `computer` is the computer opponent's name. */
  'match.matchRoute.notYoursComputer':
    "Games against {computer} are played on their owner's screen.",
  'match.matchRoute.notYoursHotseat': "Hotseat games are played on their owner's screen.",
  'match.matchRoute.backToLobby': 'Back to the lobby',
  'match.matchRoute.privateNote':
    'This was a private game. Public games get a shareable report with casualties, dice luck and highlights.',
  /** On the victory screen: `reason` is the server's refusal, without its final full stop. */
  'match.matchRoute.notRecorded': 'The result was not recorded: {reason}.',
  /** After `notRecorded`: `support` is where players reach the site's team (a Discord server). */
  'match.matchRoute.tellUs': 'Tell us on {support} and we can restore it.',
  'match.matchRoute.siteCanRestore': 'The people who run this site can restore it.',
  'match.matchRoute.olderRules': 'Recorded under older rules',
  'match.matchRoute.eitherCanEnd':
    'Either player can end it. It counts for nothing: no result, no rating change.',
  'match.matchRoute.endMatch': 'End this match',
  'match.matchRoute.savedUnavailable': 'Saved game unavailable',
  /** After the replay error. */
  'match.matchRoute.preserved': 'Your recording is preserved. Reload to try again.',
  /** After the replay error. */
  'match.matchRoute.oldRules':
    'This game was saved by an earlier version of the rules and cannot be resumed.',
  /** Development builds only. */
  'match.matchRoute.devFixture': 'Dev fixture: {error}',
  'match.matchRoute.notSaved': 'Not saved: {error}',
  'match.matchRoute.resultNotRecorded': 'Result not recorded: {error}',
  /** Under the disabled Concede button of a campaign battle: from when it may be conceded. */
  'match.matchRoute.concedeFromSecondHalf': 'from the second half of Turn {turn}',
  'match.matchRoute.concedeFromTurn': 'from Turn {turn}',
  'match.matchRoute.backToCampaign': 'Back to the campaign',
  /** `side` is the player's side (in bold), `computerSide` the computer's side, in brackets. */
  'match.matchRoute.vsComputer': '{side} vs {computer} {computerSide}',
  'match.matchRoute.thinking': '{computer} is thinking…',
  /** `move` is the computer's last move: its side's name and what it did. */
  'match.matchRoute.yourMoveLast': 'Your move · last: {move}',
  'match.matchRoute.speedTip': "How fast {computer}'s moves are played out",
  'match.matchRoute.slow': 'Slow',
  'match.matchRoute.normal': 'Normal',
  'match.matchRoute.fast': 'Fast',
  'match.matchRoute.campaignConcedeTip':
    'Campaign battles cannot be conceded before half their Player Turns have been played',
  'match.matchRoute.concede': 'Concede',
  'match.matchRoute.concedeGame': 'Concede the game?',
  'match.matchRoute.surrender': 'Surrender',
  /** `lost` is the sentence below, in bold. */
  'match.matchRoute.campaignConcede':
    '{lost} It cannot be fought again: the campaign moves on to the next battle, it scores nothing, and the enemy will have its balance provision in the next battle unless you buy it off. It still counts as a battle fought toward the wreaths and the campaign ribbon.',
  'match.matchRoute.lostForGood': 'This battle will be lost for good.',
  'match.matchRoute.computerConcede':
    'The game ends here and cannot be resumed. A game against {computer} is not scored, so nothing is recorded either way.',
  'match.matchRoute.keepFighting': 'Keep fighting',
  'match.matchRoute.stalledTitle': '{computer} could not start',
  'match.matchRoute.siteUpdated': 'Site updated',
  'match.matchRoute.stalledText':
    'Open ASL was updated since this page was loaded, and this page can no longer start {computer}. Reload the page to pick up the game where you left it.',
  'match.matchRoute.reload': 'Reload the page',
  'match.matchRoute.outOfStep': 'Out of step',
  'match.matchRoute.updatedTitle': 'Game update ready',
  'match.matchRoute.updatedText':
    'The game rules were updated while this board was open. Continue from your saved position with the updated rules. The last unsaved move will need to be played again.',
  'match.matchRoute.failedTitle': 'Move could not be saved',
  'match.matchRoute.failedText':
    'The last move could not be saved. Your saved game is still available. Reopen it to continue; there is no need to abandon it.',
  'match.matchRoute.movedTitle': 'Played elsewhere',
  'match.matchRoute.movedText':
    'This game has been played on another screen since this one was opened. This board no longer matches the saved game, and anything done here since then was not saved.',
  'match.matchRoute.endedTitle': 'Ended elsewhere',
  'match.matchRoute.endedText':
    'This game was ended on another screen. This board no longer matches the saved game.',
  'match.matchRoute.continue': 'Continue saved game',
  'match.matchRoute.pickUp': 'Pick up the game',
  'match.matchRoute.seeEnd': 'See how it ended',
  /** The opponent, when their name is not known. */
  'match.matchRoute.yourOpponent': 'Your opponent',
  'match.matchRoute.scored': 'Scored',
  /** `delta` is the rating change. */
  'match.matchRoute.scoredElo': 'Scored · ±{delta} Elo',
  'match.matchRoute.scoring': 'Scoring…',
  'match.matchRoute.sending': 'Sending your orders…',
  'match.matchRoute.tableChat': 'Table chat',
  /** `side` is the player's side (in bold), `opponent` the opponent's name. */
  'match.matchRoute.vsOpponent': '{side} vs {opponent}',
  'match.matchRoute.watching': 'Watching',
  'match.matchRoute.passTip': 'Their first-fire window has lapsed: pass it for them and play on',
  'match.matchRoute.pass': 'Pass for them',
  'match.matchRoute.claimTip': 'Their clock has run out: you may claim the match as a forfeit win',
  'match.matchRoute.claim': 'Claim the win',
  /** `error` is the server's reason. */
  'match.matchRoute.refused': 'Order refused: {error}',
  'match.matchRoute.claimTitle': 'Claim the win?',
  'match.matchRoute.outOfTime': 'Out of time',
  'match.matchRoute.ranOut': '{name} has run out of time.',
  'match.matchRoute.claimScores': 'Claiming scores the match as a forfeit win for {side}.',
  'match.matchRoute.claimAbandons':
    'The match has not reached its halfway point, so claiming now abandons it: no winner, no rating change, no battle record and no after action report.',
  'match.matchRoute.claimWait':
    'Nothing happens unless you claim: you can keep waiting as long as you like.',
  'match.matchRoute.keepWaiting': 'Keep waiting',
  'match.matchRoute.concedeMatch': 'Concede the match?',
  'match.matchRoute.concedeAbandons':
    'The match has not reached its halfway point, so conceding now abandons it: no winner, no rating change, no battle record and no after action report, for either player.',
  /** `side` is the opponent's side. */
  'match.matchRoute.concedeFriendly':
    'The match is scored as a friendly win for {side}. You still earn participation XP, but ratings and ranked records do not change.',
  'match.matchRoute.concedeRanked':
    'The match is scored as a ranked win for {side}. Your rating and record take the loss.',
} as const satisfies Catalog;
