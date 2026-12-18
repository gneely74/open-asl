import type { Catalog } from '..';

/** The English text of the super spectator (src/superSpectator). */
export const superSpectator = {
  /** The browser tab's title of the commentator's pop-out controls window. */
  'superSpectator.ssControlsWindow.documentTitle': 'Commentary controls · Open ASL',
  'superSpectator.ssControlsWindow.title': 'Commentary controls',
  'superSpectator.ssControlsWindow.waiting':
    "Waiting for the commentator's board of this match. Keep it open in another window of this browser.",

  'superSpectator.ssSettings.title': 'Commentary',
  'superSpectator.ssSettings.mode': 'Super spectator mode',
  'superSpectator.ssSettings.help':
    "The commentators' board for this match: the whole game, hidden units included when you choose, any step of it, with pings and drawings only the other commentators see. The players never see the room.",

  /**
   * After the banner's position, past a separator: how many actions the game has gone on since the
   * step shown.
   */
  'superSpectator.ssBanner.gameOn': {
    one: 'the game is {count} action on',
    other: 'the game is {count} actions on',
  },
  'superSpectator.ssBanner.virtual': 'VIRTUAL BOARD · NOT LIVE',
  'superSpectator.ssBanner.rewound': 'REWOUND · NOT LIVE',
  'superSpectator.ssBanner.replay': 'REPLAY',
  'superSpectator.ssBanner.delayed': 'DELAYED · NOT LIVE',
  'superSpectator.ssBanner.live': 'LIVE',
  'superSpectator.ssBanner.final': 'FINAL POSITION',

  /** `error`: the rules engine's own message. */
  'superSpectator.fullView.foldError':
    'The served full view does not fold under the current rules: {error}',
  /** Why the full view is held back; it fills `{why}` in the messages below. */
  'superSpectator.fullView.whyHidden': 'hidden units in play, A12.1 fn 18',
  'superSpectator.fullView.whyConcealment': 'concealment in play, A12.1 fn 18',
  'superSpectator.fullView.heldBack': 'Full view held back ({why})',
  'superSpectator.fullView.endOfSetup': 'Full view: end of setup ({why})',
  /** `side`: the side whose Player Turn it was; `turn`: its number. */
  'superSpectator.fullView.endOfTurn': 'Full view: end of {side} Player Turn {turn} ({why})',
  /** `seq`: the number of the last action the commentators may see. */
  'superSpectator.fullView.heldToAction': 'Full view held back to action {seq} ({why})',

  /** `step`: the number of the action that could not be read. */
  'superSpectator.useFullView.stepUnread': "The full view's step {step} could not be read",
  'superSpectator.useFullView.noFullView': 'This match has no full view yet.',

  'superSpectator.checks.modePrep': 'Prep Fire',
  'superSpectator.checks.modeFirst': 'Defensive First Fire',
  'superSpectator.checks.modeSubsequentFirst': 'Subsequent First Fire',
  'superSpectator.checks.modeFpf': 'Final Protective Fire',
  'superSpectator.checks.modeFinal': 'Final Fire',
  'superSpectator.checks.modeAdvancing': 'Advancing Fire',
  /** Why a piece in a firing hex cannot take part in the shot checked. */
  'superSpectator.checks.outBroken': 'broken',
  'superSpectator.checks.outMalfunctioned': 'malfunctioned',
  'superSpectator.checks.outHolderBroken': 'its holder is broken',
  'superSpectator.checks.outOwnTable': 'fires on its own table',
  'superSpectator.checks.outPinned': 'pinned: may not direct',
  /** A vehicle's main gun, listed as a firer: `vehicle` is the vehicle's name. */
  'superSpectator.checks.mainArmament': '{vehicle} main armament',
  /** The reason a LOS is blocked, when the rules give none. */
  'superSpectator.checks.blocked': 'blocked',
  /** `hex`: the firing hex; `reason`: what blocks the LOS. */
  'superSpectator.checks.noLosFrom': 'No LOS from {hex}: {reason}',
  /** A firer left out of the shot checked, and why. */
  'superSpectator.checks.firerOut': '{unit}: {reason}',
  /** Why an ordnance weapon has no LOS: it is not on the map. */
  'superSpectator.checks.notOnMap': 'not on the map',
  'superSpectator.checks.noToHit': 'No To Hit number at this range or target',

  'superSpectator.ssCheckCard.lineOfSight': 'Line of sight',
  'superSpectator.ssCheckCard.clearHindrance': 'Clear · +{hindrance} hindrance',
  'superSpectator.ssCheckCard.clear': 'Clear',
  'superSpectator.ssCheckCard.blocked': 'Blocked',
  /** The shot check card's heading: the target hex. */
  'superSpectator.ssCheckCard.at': 'At {hex}',
  'superSpectator.ssCheckCard.fp': 'FP',
  'superSpectator.ssCheckCard.column': 'Column',
  'superSpectator.ssCheckCard.drm': 'DRM',
  'superSpectator.ssCheckCard.ptcOrBetter': 'PTC or better',
  /** Column heads of the odds per target unit. */
  'superSpectator.ssCheckCard.break': 'Break',
  'superSpectator.ssCheckCard.pin': 'Pin',
  'superSpectator.ssCheckCard.reduce': 'Reduce',
  'superSpectator.ssCheckCard.elim': 'Elim',
  /** `reason`: what the rules would say to this shot in play. */
  'superSpectator.ssCheckCard.inPlayNow': 'In play now: {reason}',
  'superSpectator.ssCheckCard.infantryTarget': 'Infantry Target',
  'superSpectator.ssCheckCard.areaTarget': 'Area Target',
  'superSpectator.ssCheckCard.vehicleTarget': 'Vehicle Target',
  /** The ordnance check card's heading: the weapon and the target hex. */
  'superSpectator.ssCheckCard.weaponAt': '{weapon} at {hex}',
  'superSpectator.ssCheckCard.toHit': 'To Hit',
  'superSpectator.ssCheckCard.hit': 'Hit',
  'superSpectator.ssCheckCard.critical': 'Critical',
  'superSpectator.ssCheckCard.noLos': 'No LOS: {reason}',
  /** Column heads: the vehicle's facing hit. */
  'superSpectator.ssCheckCard.front': 'Front',
  'superSpectator.ssCheckCard.side': 'Side',
  'superSpectator.ssCheckCard.rear': 'Rear',
  /** A row of the kill chances; `tk` is the To Kill number, in small type ("TK 11"). */
  'superSpectator.ssCheckCard.killHull': 'Kill if hit, hull {tk}',
  'superSpectator.ssCheckCard.killTurret': 'Kill if hit, turret {tk}',
  'superSpectator.ssCheckCard.tk': 'TK {tk}',

  'superSpectator.ssControls.toolLook': 'Look',
  'superSpectator.ssControls.toolPing': 'Ping',
  'superSpectator.ssControls.toolDraw': 'Draw',
  'superSpectator.ssControls.toolLos': 'LOS',
  'superSpectator.ssControls.toolShot': 'Shot',
  'superSpectator.ssControls.toolMove': 'Move',
  'superSpectator.ssControls.hintLook': 'Click a hex to inspect its stack; drag to pan.',
  'superSpectator.ssControls.hintPing':
    'Click a hex to ping it for the other commentators (Ctrl+click pings with any tool).',
  'superSpectator.ssControls.hintDraw': 'Drag on the map to draw in your colour.',
  'superSpectator.ssControls.hintLos': 'Click the hex to look from, then the hex to look at.',
  'superSpectator.ssControls.hintShot':
    'Click the firing hex (Shift+click adds more), then the target hex, empty or not.',
  'superSpectator.ssControls.hintMove':
    'Drag a stack to another hex (Shift+drag takes its top counter alone), or click a hex to list its counters and move or remove each. Only the commentators see it.',
  'superSpectator.ssControls.label': 'Commentator controls',
  'superSpectator.ssControls.kicker': 'Commentary',
  'superSpectator.ssControls.popOutTitle':
    'Open these controls in their own window, so the stream shows the board alone',
  'superSpectator.ssControls.popOut': 'Pop out ⧉',
  'superSpectator.ssControls.board': 'Board',
  /** `count`: the counters moved or removed; `base`: the step the virtual board was made from. */
  'superSpectator.ssControls.virtual': {
    one: 'Virtual board: {count} change to step {base}',
    other: 'Virtual board: {count} changes to step {base}',
  },
  /**
   * After the virtual board's line, past a separator: how many actions the game has gone on since.
   */
  'superSpectator.ssControls.gameOn': {
    one: 'the game is {count} action on',
    other: 'the game is {count} actions on',
  },
  'superSpectator.ssControls.snapBackLive': '⟲ Snap back to live',
  'superSpectator.ssControls.snapBackGame': '⟲ Snap back to the game',
  'superSpectator.ssControls.realGame':
    'The real game. Move or remove counters with the Move tool to make a virtual board.',
  'superSpectator.ssControls.realGameHeld':
    'The real game, held back (not live). Move or remove counters with the Move tool to make a virtual board.',
  'superSpectator.ssControls.realGameLive':
    'The real game, live. Move or remove counters with the Move tool to make a virtual board.',
  'superSpectator.ssControls.position': 'Position',
  'superSpectator.ssControls.stepOf': 'Step {step} of {last}',
  'superSpectator.ssControls.start': 'Start',
  'superSpectator.ssControls.prevTurn': 'Previous Player Turn',
  'superSpectator.ssControls.stepBack': 'Step back',
  'superSpectator.ssControls.stepForward': 'Step forward',
  'superSpectator.ssControls.nextTurn': 'Next Player Turn',
  /** Tooltips of the button that follows the game. */
  'superSpectator.ssControls.followLatestTitle':
    'Follow the full view as it is released (held back while "?" or hidden units are in play)',
  'superSpectator.ssControls.followLiveTitle': 'Follow the game as it is played',
  'superSpectator.ssControls.followEndTitle': 'The end of the game',
  'superSpectator.ssControls.followLatest': '● Follow the latest',
  'superSpectator.ssControls.backToLive': '● Back to live',
  'superSpectator.ssControls.toTheEnd': 'To the end',
  'superSpectator.ssControls.autoplay': 'Autoplay',
  'superSpectator.ssControls.pause': 'Pause',
  'superSpectator.ssControls.play': 'Play',
  /** Tooltips of the Play button. */
  'superSpectator.ssControls.playHeldTitle': 'Snap back to play the game',
  'superSpectator.ssControls.playLiveTitle': 'Already following the game live',
  'superSpectator.ssControls.playTitle': "Play every commentator's board on together (Space)",
  /** Who drives the autoplay: `name` is a commentator's display name. */
  'superSpectator.ssControls.playedByYou': 'Played by you',
  'superSpectator.ssControls.playedBy': 'Played by {name}',
  'superSpectator.ssControls.playedByGone': 'Played by a commentator who left',
  'superSpectator.ssControls.snapBackToMove': 'Snap back to move through the game again.',
  'superSpectator.ssControls.hiddenInfo': 'Hidden information',
  /** `side`: the side's name (German, Russian). */
  'superSpectator.ssControls.showHidden': 'Show {side} hidden units',
  'superSpectator.ssControls.tools': 'Tools',
  'superSpectator.ssControls.mapTool': 'Map tool',
  'superSpectator.ssControls.lineWidth': 'Line width',
  /** A pen width button's accessible name: `width` is in pixels. */
  'superSpectator.ssControls.lineWidthOf': 'Line width {width}',
  'superSpectator.ssControls.eraseAll': 'Erase all drawings',
  'superSpectator.ssControls.move': 'Move',
  /** With the Move tool, once counters are picked up: `count` is how many. */
  'superSpectator.ssControls.putDown': {
    one: 'Click the hex to put it down in.',
    other: 'Click the hex to put the {count} down in.',
  },
  'superSpectator.ssControls.cancel': 'Cancel',
  'superSpectator.ssControls.listCounters': 'Click a hex to list its counters.',
  'superSpectator.ssControls.nothingIn': 'Nothing in {hex}.',
  'superSpectator.ssControls.moveStack': 'Move stack…',
  'superSpectator.ssControls.removeStack': 'Remove stack (Del)',
  'superSpectator.ssControls.movePiece': 'Move…',
  'superSpectator.ssControls.removePiece': 'Remove',
  'superSpectator.ssControls.lineOfSight': 'Line of sight',
  'superSpectator.ssControls.losFrom': 'From {hex}: pick the hex to look at',
  'superSpectator.ssControls.clear': 'Clear (Esc)',
  'superSpectator.ssControls.dangerMap': 'Danger map',
  /** `side`: the side's name; the button shows the fire its units are under. */
  'superSpectator.ssControls.dangerTo': 'Danger to {side}',
  'superSpectator.ssControls.dangerFire': 'Danger map fire',
  'superSpectator.ssControls.prepDefensive': 'Prep / Defensive Fire',
  'superSpectator.ssControls.advancing': 'Advancing Fire',
  'superSpectator.ssControls.dangerShows': 'Danger map shows',
  'superSpectator.ssControls.breakChance': 'Break chance',
  'superSpectator.ssControls.rawFp': 'Raw FP',
  'superSpectator.ssControls.includeSw': 'Include Support Weapons',
  'superSpectator.ssControls.workingOut': 'Working out… {percent}%',
  'superSpectator.ssControls.dangerHint':
    'One side at a time: the FP its enemy can put on each hex, over the board.',
  'superSpectator.ssControls.view': 'View',
  'superSpectator.ssControls.hideUnits': 'Hide units',
  'superSpectator.ssControls.hideMarkers': 'Hide markers',
  'superSpectator.ssControls.shot': 'Shot',
  /** `firers`: the firing hexes, joined with " + ". */
  'superSpectator.ssControls.pickTarget': '{firers} → pick the target hex',
  'superSpectator.ssControls.fireMode': 'Fire mode',
  'superSpectator.ssControls.areaFire': 'Area Fire (at concealed units: ½ FP)',
  'superSpectator.ssControls.targetMoving': 'Target moving',
  'superSpectator.ssControls.targetStill': 'Target still',
  'superSpectator.ssControls.assault': 'Assault Movement',
  'superSpectator.ssControls.toHitCheck': 'To Hit check',
  'superSpectator.ssControls.iftAttack': 'IFT attack',
  /** `weapon`: the ordnance weapon checked on the To Hit Table. */
  'superSpectator.ssControls.toHit': 'To Hit: {weapon}',
  /** A leader in the firing hex, who may direct the fire. */
  'superSpectator.ssControls.directs': 'Directs: {unit}',

  'superSpectator.ssBoard.checkingPass': 'Checking your press pass…',
  'superSpectator.ssBoard.commentatorsOnly': 'Commentators only',
  'superSpectator.ssBoard.commentatorsOnlyText': 'This board is for invited commentators.',
  'superSpectator.ssBoard.unpacking': 'Unpacking the map…',
  'superSpectator.ssBoard.matchUnavailable': 'Match unavailable',
  'superSpectator.ssBoard.matchUnavailableText': 'No such match, or its scenario is unknown here.',
  'superSpectator.ssBoard.youPlay': 'You play in this match',
  'superSpectator.ssBoard.youPlayText': "Commentary is closed to the match's own players.",
  'superSpectator.ssBoard.recordingUnavailable': 'Recording unavailable',
  'superSpectator.ssBoard.readingRecording': 'Reading the recording…',
  'superSpectator.ssBoard.diceUnread': "This match's dice could not be read.",
  'superSpectator.ssBoard.readingFullView': 'Reading the full view…',
  'superSpectator.ssBoard.fullViewUnavailable': 'Full view unavailable',
  'superSpectator.ssBoard.fullViewUnread': "This match's full view could not be read.",
  'superSpectator.ssBoard.backToLobby': 'Back to the lobby',
  /** The name the other commentators see for one with no display name. */
  'superSpectator.ssBoard.defaultName': 'Commentator',
  'superSpectator.ssBoard.setup': 'Setup',
  /**
   * Where the step shown stands: `side` and `phase` are the rules' names ("Turn 2 · German Movement
   * Phase").
   */
  'superSpectator.ssBoard.where': 'Turn {turn} · {side} {phase}',
  /** The refusal of any move made on the commentators' board. */
  'superSpectator.ssBoard.watchOnly': 'Commentators watch; the players play',
  /** The danger map legend's title: `side` is the side under fire. */
  'superSpectator.ssBoard.dangerTo': 'Danger to {side} units',
  /** `side`: the firing side. */
  'superSpectator.ssBoard.fpReach': '{side} FP that can reach each hex',
  'superSpectator.ssBoard.breakChance':
    'Chance a Good Order {side} squad (Morale {morale}) there is broken or worse: TEM, hindrance and leaders counted',
  'superSpectator.ssBoard.prepFire': 'Prep Fire',
  'superSpectator.ssBoard.firstFire': 'Defensive First Fire',
  'superSpectator.ssBoard.advancingFire': 'Advancing Fire',
  /** `mode`: one of the fire modes above. */
  'superSpectator.ssBoard.swIncluded': '{mode}, SW included',
  'superSpectator.ssBoard.unitsOnly': '{mode}, units only',
  /** After the legend's line, past a separator, while the map is being worked out. */
  'superSpectator.ssBoard.workingOut': 'working out {percent}%',
  /**
   * The danger map's readout of the hex under the pointer: `sources` lists the firing hexes, joined
   * with commas.
   */
  'superSpectator.ssBoard.hoverFp': '{hex}: {fp} FP from {sources}',
  'superSpectator.ssBoard.hoverChance': '{hex}: {chance} from {sources}',
  /** One firing hex in the readout: its FP, DRM ("+1") and chance of breaking the squad. */
  'superSpectator.ssBoard.hoverSource': '{hex} {fp} FP {drm} ({chance})',
  'superSpectator.ssBoard.hoverNone': '{hex}: no fire reaches it',
} as const satisfies Catalog;
