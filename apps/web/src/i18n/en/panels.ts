import type { Catalog } from '..';

/** The English text of the panels (src/panels, but the rules charts). */
export const panels = {
  /** The group of Rate of Fire choices shown on the map, by its accessible name. */
  'panels.rofChoice.group': 'Rate of Fire kept',
  /** `weapon` is the weapon's name, in bold. */
  'panels.rofChoice.kept': '{weapon} kept ROF',
  'panels.rofChoice.fireAgain': 'Fire again',
  /** Tooltip of "Fire again": `weapon` is the weapon's name, `hex` the target hex. */
  'panels.rofChoice.fireAgainTitle':
    'Line the {weapon} up for another shot at {hex} (it keeps its ROF)',
  /** The decline button: `residual` is the Residual FP it would leave. */
  'panels.rofChoice.leave': 'Leave {residual} Residual FP instead',
  /** The decline button for a spray that leaves Residual FP in its second Location only (`hex`). */
  'panels.rofChoice.leaveIn': 'Leave {residual} Residual FP in {hex} instead',
  /** The decline button for a spray that leaves Residual FP in both Locations. */
  'panels.rofChoice.leaveBoth':
    'Leave {residual} Residual FP in {hex} and {alsoResidual} in {alsoHex} instead',
  /** Tooltip of the decline button: `weapon` is the weapon's name, `hex` the target hex. */
  'panels.rofChoice.declineTitle':
    'Give up the Rate of Fire: the {weapon} is marked as having fired and {residual} Residual FP is left in {hex} (SK1 3.3.1)',
  /** Tooltip of the decline button, for a spray that leaves Residual FP in both Locations. */
  'panels.rofChoice.declineTitleBoth':
    'Give up the Rate of Fire: the {weapon} is marked as having fired and {residual} Residual FP in {hex} and {alsoResidual} in {alsoHex} is left (SK1 3.3.1; ASLRB A8.24)',
  /** Tooltip of the decline button, for a spray that leaves Residual FP in its second Location only (`hex`). */
  'panels.rofChoice.declineTitleIn':
    'Give up the Rate of Fire: the {weapon} is marked as having fired and {residual} Residual FP in {hex} is left (SK1 3.3.1; ASLRB A8.24)',
  /** Tooltip of the decline button, for a spray that leaves no Residual FP in its second Location. */
  'panels.rofChoice.declineTitleSpray':
    'Give up the Rate of Fire: the {weapon} is marked as having fired and {residual} Residual FP is left (SK1 3.3.1; ASLRB A8.24)',
  'panels.rofChoice.keep': 'Keep ROF',
  'panels.rofChoice.keepTitle':
    'Keep the Rate of Fire: the weapon stays unmarked and may fire again this phase (P)',

  /** The heading of the Connection Location box (S70 SSR 2), followed by `secret`. */
  'panels.connectionBox.title': 'Connection Location',
  'panels.connectionBox.secret': '(secret)',
  'panels.connectionBox.empty':
    'Empty. Units enter it from a Cave as their sole action in the MPh, RtPh or APh.',
  'panels.connectionBox.select': 'Select',
  'panels.connectionBox.selectTitle':
    'Show these units in the stack card, to tick the ones that act',
  /** Under the buttons, an action offered but refused now: `action` is the button's text, `reason` why. */
  'panels.connectionBox.refused': '{action}: {reason}',

  /** A game length button: `turns` is the length (6.5, 8…). */
  'panels.gameLengthPicker.turns': '{turns} turns',
  /** Beside a game length: `boards` are the boards in play, `remove` the counters it takes out of the OB. */
  'panels.gameLengthPicker.boardsRemove': 'Boards: {boards} · Remove: {remove}',
  'panels.gameLengthPicker.boardsRemoveNothing': 'Boards: {boards} · Remove: nothing',
  'panels.gameLengthPicker.record': 'Record game length',
  'panels.gameLengthPicker.choose': 'Choose the game length',
  'panels.gameLengthPicker.recordHint':
    'Lock in the game length (secret until the German setup is done)',

  /** Accessible name of the closed-eye picture of a stack that may not be inspected. */
  'panels.uninspectedCard.closedEye': 'not inspectable',
  /** A counter last seen with a weapon it held: `unit` and `weapon` are counter names ("4-6-7 with LMG"). */
  'panels.uninspectedCard.with': '{unit} with {weapon}',
  'panels.uninspectedCard.broken': '{name} (broken)',
  'panels.uninspectedCard.beneath': {
    one: '{count} counter beneath the top one',
    other: '{count} counters beneath the top one',
  },
  /** `when` is the turn and phase ("Turn 2, German MPh"); the list of counters follows the colon. */
  'panels.uninspectedCard.seenShown': 'Last seen when shown, {when}:',
  'panels.uninspectedCard.seenInspected': 'Last seen inspected, {when}:',
  'panels.uninspectedCard.neverSeen': 'Last seen: never shown to you',

  /** Two identical counters told apart: `n` is the counter's rank among them. */
  'panels.setupWeaponAssignments.nth': '{name} #{n}',
  'panels.setupWeaponAssignments.title': 'Weapon assignments',
  'panels.setupWeaponAssignments.hint':
    'Choose a carrier for each weapon, or return it to the tray. Place the carrier first; the weapon moves with it.',
  'panels.setupWeaponAssignments.carrierFor': 'Carrier for {weapon}',
  'panels.setupWeaponAssignments.inTray': 'In tray',
  'panels.setupWeaponAssignments.placeFirst': 'Place this unit first',

  'panels.shortcuts.title': 'Controls',
  'panels.shortcuts.kicker': 'Shortcuts',
  'panels.shortcuts.keyboard': 'Keyboard',
  'panels.shortcuts.mouse': 'Mouse',
  'panels.shortcuts.touch': 'Touch',
  'panels.shortcuts.help': 'This list',
  'panels.shortcuts.pass': 'Pass a Defensive First Fire opportunity',
  'panels.shortcuts.terrain': 'Hold to hide the counters and see the terrain',
  'panels.shortcuts.markers':
    'Hold to take the markers off the counters (Motion, CE, fire, Smoke…) and read the counters underneath',
  'panels.shortcuts.diceLog': 'Dice log: the last rolls',
  'panels.shortcuts.briefing': 'Mission briefing',
  'panels.shortcuts.charts': 'Charts: IFT, Close Combat, To Hit, terrain, sequence of play',
  'panels.shortcuts.turnLeft': 'Turn the map a quarter turn counterclockwise',
  'panels.shortcuts.turnRight': 'Turn the map a quarter turn clockwise',
  'panels.shortcuts.hull':
    'Moving vehicle: turn the hull a hexspine counterclockwise / clockwise (1 MP each; free after a Motion attempt)',
  'panels.shortcuts.turret':
    'Moving vehicle: point the turret a hexspine counterclockwise / clockwise (free)',
  'panels.shortcuts.delay': 'Moving vehicle, stopped: Delay 1 MP (the side panel takes any number)',
  'panels.shortcuts.back': 'Back up a level on the action wheel, or close it; close any dialog',
  /** Key caps and pointer gestures, printed in the left column of the controls card. */
  'panels.shortcuts.keyEsc': 'Esc',
  'panels.shortcuts.keyShift': 'Shift',
  'panels.shortcuts.keyCtrl': 'Ctrl',
  'panels.shortcuts.rightClick': 'Right-click',
  'panels.shortcuts.pressHold': 'Press and hold',
  'panels.shortcuts.click': 'Click',
  'panels.shortcuts.drag': 'Drag',
  'panels.shortcuts.scroll': 'Scroll',
  'panels.shortcuts.tap': 'Tap',
  'panels.shortcuts.pinch': 'Pinch',
  'panels.shortcuts.wheel':
    'Open the action wheel: every order lives there (on a Mac trackpad, click with two fingers)',
  'panels.shortcuts.wheelHold':
    'Open the action wheel on that hex: hold the button still on it, for a trackpad without a secondary click',
  'panels.shortcuts.select':
    'Select your stack, or pick a target or destination hex; a moving vehicle turns its hull toward a neighbouring hex it cannot enter',
  'panels.shortcuts.addStack': 'Add a stack to the selection (fire groups)',
  'panels.shortcuts.ping':
    'Ping a hex: a pulse in your colour, with a chime, that your opponent sees too (⌘ on a Mac)',
  'panels.shortcuts.pan': 'Pan the map; in setup, carry a counter to a hex',
  'panels.shortcuts.zoom': 'Zoom the map around the pointer',
  'panels.shortcuts.wheelHoldTouch': 'Open the action wheel on that hex',
  'panels.shortcuts.selectTouch': 'Select your stack, or pick a target or destination hex',
  'panels.shortcuts.zoomTouch': 'Zoom the map',
  'panels.shortcuts.hint':
    'End phase, Confirm setup and Pass also sit in the top bar when they apply. The › at the top of the orders panel folds it away to give the map more room.',

  'panels.entryGroupsPicker.everyGroup': 'Click an edge hex for every group you bring',
  'panels.entryGroupsPicker.tickFirst': 'Tick a group first, then click the edge hex it enters at',
  'panels.entryGroupsPicker.edgeOnly': 'The entry hex must be a hex along a board edge',
  /**
   * `turn` and `laterTurn` are the two entry turns; `options` lists the legal splits ("3 + 0, 2 + 2"); `now` is the
   * split ticked so far, in bold ("2 + 1").
   */
  'panels.entryGroupsPicker.howTo':
    'Tick each group you bring, set its turn, and click the edge hex it enters at (it may enter there or beside it). Turn {turn} + Turn {laterTurn}: {options}. Now {now}. Nobody else sees the choice until a group sets up to enter.',
  'panels.entryGroupsPicker.turn': 'Turn {turn}',
  'panels.entryGroupsPicker.pickTitle': "The next click on an edge hex records this group's entry",
  /** A group's recorded entry hex, on its button. */
  'panels.entryGroupsPicker.at': 'at {hex}',
  'panels.entryGroupsPicker.clickEdge': 'click an edge hex…',
  'panels.entryGroupsPicker.pick': 'pick hex',
  'panels.entryGroupsPicker.record': 'Record entries',
  'panels.entryGroupsPicker.recordHint': 'Lock in the groups, their turns and hexes (secret)',

  /** "Hex" messages are for a card whose choices are single edge hexes, "stretch" ones for stretches of edge. */
  'panels.entryStretchPicker.chooseHex': 'Choose the hex of the edge to enter by',
  'panels.entryStretchPicker.chooseStretch': 'Choose the stretch of the edge to enter by',
  /** One entering force: `group` is its name, `entry` the card's words on where it enters. */
  'panels.entryStretchPicker.force': '{group}: {entry}',
  /** The name of an entering force the card does not name. */
  'panels.entryStretchPicker.reinforcements': 'Reinforcements',
  /** `forces` lists the entering forces with where they enter, joined by " · ". */
  'panels.entryStretchPicker.everyUnitHex': '{forces}. Every unit enters through the hex you pick.',
  'panels.entryStretchPicker.everyUnitStretch':
    '{forces}. Every unit enters through the stretch you pick.',
  'panels.entryStretchPicker.recordHex': 'Record entry hex',
  'panels.entryStretchPicker.recordStretch': 'Record entry stretch',
  'panels.entryStretchPicker.recordHexHint': 'Lock in the hex of the edge your force enters by',
  'panels.entryStretchPicker.recordStretchHint':
    'Lock in the stretch of the edge your force enters by',

  'panels.entryTurnsPicker.turn': 'Turn {turn}',
  'panels.entryTurnsPicker.record': 'Record entry turns',
  'panels.entryTurnsPicker.recordHint': 'Lock in which group enters on which turn (secret)',

  /** On a tray tile: the squads of foxhole capacity left ("sq": squads). */
  'panels.fortTray.squads': '{n} sq',
  /** On a tray tile: the minefield factors left ("f": factors). */
  'panels.fortTray.factors': '{n} f',
  /** On a tray tile: the Known minefield factors left ("Kn": Known). */
  'panels.fortTray.knownCount': 'Kn {n}',
  /** Tile tooltips: `left` is what the pool has left, `total` what the special rule gives. */
  'panels.fortTray.foxholes':
    'Foxholes: {left} of {total} squads of capacity left (ASLRB B27.1); the size is chosen on the placed counter',
  'panels.fortTray.trenches': 'Trench counters: {left} of {total} left (ASLRB B27.51)',
  'panels.fortTray.ditch': 'A-T Ditch counters: {left} of {total} left (ASLRB B27.56)',
  'panels.fortTray.wire': 'Wire: {left} of {total} left (ASLRB B26.1)',
  'panels.fortTray.apMines':
    'A-P minefield factors: {left} of {total} left, 6, 8 or 12 per hex, recorded (ASLRB B28.1); the strength is chosen on the placed counter',
  /** As `apMines`, when the factors may also be exchanged for A-T mines. */
  'panels.fortTray.apMinesOrAt':
    'A-P minefield factors: {left} of {total} left, 6, 8 or 12 per hex, recorded (ASLRB B28.1); or A-T mines, three factors each (B28.5); the strength is chosen on the placed counter',
  'panels.fortTray.known':
    'Known minefield factors: {left} of {total} left, on the board with the strength down (ASLRB B28.45)',
  'panels.fortTray.dummies':
    'Dummy Minefield counters: {left} left (ASLRB B28.47); looks like a Known minefield to the enemy',
  /** As `dummies`, when the Dummies come free with the Known minefield factors. */
  'panels.fortTray.dummiesFree':
    'Dummy Minefield counters: {left} left (ASLRB B28.47), one for every 24 Known minefield factors set up; looks like a Known minefield to the enemy',
  'panels.fortTray.roadblocks':
    'Roadblocks: {left} of {total} left; in a road hex, across a road hexside chosen on the map (ASLRB B29.1)',
  /** `pillbox` is the pillbox's factors ("1+3+5"). */
  'panels.fortTray.pillbox':
    'Pillbox {pillbox}: {left} left; in Open Ground, brush, orchard, grain or woods, its Covered Arc chosen on the map (ASLRB B30.1)',
  'panels.fortTray.title': 'Fortifications',
  /** Beside the heading: `rule` is the special rule that gives the fortifications, `placed` how many are down. */
  'panels.fortTray.placedCount': '({rule} · {placed} placed)',
  /** The rule named when the scenario does not say which one gives the fortifications (Special Scenario Rule). */
  'panels.fortTray.ssr': 'SSR',
  'panels.fortTray.help':
    'Click a tile, then a green hex. Hidden or open: right-click the hex (a minefield is always recorded, a Known or Dummy one always on the board). A roadblock asks for its road hexside, a pillbox for its Covered Arc, on the map. Units go beneath or inside a counter from the hex wheel once they are down. Unused counters are forfeited on Confirm.',
  'panels.fortTray.belt': 'Known belt',
  'panels.fortTray.beltTitle':
    'Two arrowed Known counters along a Hex Grain (or Alternate Hex Grain): every hex between them, inclusive, is a Known minefield whose mines (or none) you record (ASLRB B28.46)',
  'panels.fortTray.beltFirst': 'Click the first hex of the belt.',
  'panels.fortTray.beltFrom':
    'From {hex}: click the other end (same Hex Grain or Alternate Hex Grain).',
  /** `from` and `to` are the belt's end hexes; the Left and Right buttons follow. */
  'panels.fortTray.zigzag':
    '{from}–{to} is on an Alternate Hex Grain: which zigzag (ASLRB A9.221)?',
  'panels.fortTray.left': 'Left',
  'panels.fortTray.right': 'Right',
  'panels.fortTray.placed': 'Placed',
  /** Tags after a placed counter: part of a Known belt; a roadblock's hexside, a pillbox's arc still to set. */
  'panels.fortTray.inBelt': 'belt',
  'panels.fortTray.hexsideMissing': 'hexside?',
  'panels.fortTray.arcMissing': 'arc?',
  /** Tooltip of a foxhole size button ("2S"). */
  'panels.fortTray.foxholeSize': {
    one: '{count}S: room for {count} squad',
    other: '{count}S: room for {count} squads',
  },
  /** `belt` is the belt's name. */
  'panels.fortTray.beltMinesTitle':
    "On the Known belt {belt}: record this hex's A-P mines, or none (ASLRB B28.46)",
  'panels.fortTray.noMines': 'none',
  'panels.fortTray.noMinesTitle': 'No mines in this hex of the belt',
  'panels.fortTray.knownApTitle': '{n} Known A-P factors',
  'panels.fortTray.apTitle': '{n} A-P factors',
  'panels.fortTray.atTitle': {
    one: '{count} A-T factor (three A-P factors each, ASLRB B28.5)',
    other: '{count} A-T factors (three A-P factors each, ASLRB B28.5)',
  },
  /** A button choosing a minefield's A-T factors. */
  'panels.fortTray.atButton': 'AT{n}',
  'panels.fortTray.recordedTitle':
    'A minefield is recorded, never on the board until it attacks (ASLRB B28.1)',
  'panels.fortTray.knownTitle':
    'A Known or Dummy minefield is placed on the board (ASLRB B28.45, B28.47)',
  'panels.fortTray.hiddenTitle':
    'Right-click the hex to set up hidden or in the open (ASLRB A12.33)',
  /** How a placed counter is set up. */
  'panels.fortTray.recorded': 'recorded',
  'panels.fortTray.hidden': 'hidden',
  'panels.fortTray.open': 'open',
  'panels.fortTray.takeBack': 'Take back',

  'panels.gunComposer.firing': 'Firing',
  /** After the Gun's name: `unit` is the unit manning it (a Light Mortar is possessed). */
  'panels.gunComposer.mannedBy': 'manned by {unit}',
  'panels.gunComposer.possessedBy': 'possessed by {unit}',
  'panels.gunComposer.targetType': 'Target type',
  'panels.gunComposer.intensive': 'Intensive Fire',
  'panels.gunComposer.ammunition': 'Ammunition',
  /** After the ammunition's name: `n` is its Depletion Number (SK4 6.2). */
  'panels.gunComposer.depletion':
    'depletion {n}: the Gun has it on an original TH DR below {n}, this shot only on {n}, never above',
  'panels.gunComposer.target': 'Target',
  /** The To Hit number, in bold (— when there is none). */
  'panels.gunComposer.th': 'TH {th}',
  /** After the To Hit number: it is read on the red To Hit numbers. */
  'panels.gunComposer.red': '(red)',
  /** `drm` is signed ("+2", "-1"). */
  'panels.gunComposer.drm': 'DRM {drm}',
  'panels.gunComposer.hitsOn': 'hits on a DR ≤ {n}',
  'panels.gunComposer.hitsOnCh2': 'hits on a DR ≤ {n}, Critical Hit on an original 2',
  'panels.gunComposer.hitsOnCh': 'hits on a DR ≤ {n}, Critical Hit ≤ {ch}',
  /** `fp` is the attack's FP, in bold ("6 FP"). */
  'panels.gunComposer.iftFp': 'A hit attacks on the IFT with {fp}',
  'panels.gunComposer.fp': '{n} FP',
  'panels.gunComposer.chFp': 'a Critical Hit with {n} FP',
  'panels.gunComposer.turns': {
    one: 'The Gun turns {count} hexspine to bear first',
    other: 'The Gun turns {count} hexspines to bear first',
  },
  'panels.gunComposer.caseK':
    'The units beneath the "?" are hit only on a DR ≤ {n}: Case K +2 (ASLRB A12.13, C6.2)',
  'panels.gunComposer.concealed':
    'A concealed target: what is beneath the "?" shows only when a hit is resolved (ASLRB C3.31, A12.2)',
  'panels.gunComposer.noVehicle': 'No enemy vehicle there to aim at',
  /** After the target vehicle's name: `tk` is the To Kill number. */
  'panels.gunComposer.toKill': 'To Kill {tk} (rear +1, Critical Hit ×2) less the Armor Factor hit',
  'panels.gunComposer.toKillNone': 'To Kill —',
  /** The target vehicle's Armor Factors. */
  'panels.gunComposer.hullAf': 'Hull AF front {front} · side {side} · rear {rear}',
  'panels.gunComposer.hullTurretAf':
    'Hull AF front {front} · side {side} · rear {rear} · Turret AF front {turretFront} · side {turretSide} · rear {turretRear}',
  /** The Final TK number against each Armor Factor. */
  'panels.gunComposer.finalTk':
    'Final TK vs hull front {front} / side {side}: a TK DR below kills, equal Immobilizes (hull) or Shocks (turret)',
  'panels.gunComposer.finalTkTurret':
    'Final TK vs hull front {front} / side {side} · turret front {turretFront} / side {turretSide}: a TK DR below kills, equal Immobilizes (hull) or Shocks (turret)',
  /** The last of the To Hit DRM items, joined by " · ". */
  'panels.gunComposer.losChecked': 'LOS and hindrances are checked when you fire',
  'panels.gunComposer.fireAt': 'Fire at {target}',
  /**
   * How to fire: `action` is the action wheel's "Fire at this hex", in bold. The unbalanced parenthesis is as shown
   * today.
   */
  'panels.gunComposer.hintAtt':
    'Click the target hex (any hex: the Area Target Type needs no enemy there), then Fire, or right-click it: {action}).',
  'panels.gunComposer.hintVtt':
    'Click the hex of the enemy vehicle to fire (or right-click it: {action}).',
  'panels.gunComposer.hint': 'Click the enemy hex to fire (or right-click it: {action}).',
  /** The action wheel's entry, quoted in the hints. */
  'panels.gunComposer.fireAtHex': 'Fire at this hex',
  'panels.gunComposer.infantryOnly': 'Only Infantry in a building, or a Gun, may be targeted.',
  'panels.gunComposer.coveredArc':
    'A target outside the Covered Arc turns the Gun first, at a To Hit cost.',
  'panels.gunComposer.coveredArcIfe':
    'A target outside the Covered Arc turns the Gun first, at a DRM on the IFT.',
  'panels.gunComposer.cancel': 'Cancel',
  'panels.gunComposer.directedBy': 'Directed by',
  'panels.gunComposer.noLeader': 'no leader',
  'panels.gunComposer.directorTitle':
    'His leadership DRM modifies the To Hit DR; he directs no other fire this phase',

  /** The map preview's north arrow ("N" for north), drawn on the picture. */
  'panels.mapPreview.north': 'N',
  'panels.mapPreview.label': 'Map preview',

  /** `unit` is a counter's name, `group` the scatter group it must stay in. */
  'panels.scatterPlanner.belongsTo': '{unit} belongs to {group}',
  'panels.scatterPlanner.pickHex': 'Pick a hex on the map',
  'panels.scatterPlanner.differentHex': 'Each group needs a different rendezvous hex',
  /** A counter's tooltip: `kind` is MMC, SMC or SW. */
  'panels.scatterPlanner.counterTitle':
    '{unit} ({kind}): click, then click a stack to move it there',
  /** As `counterTitle`, for a counter of a pool force. */
  'panels.scatterPlanner.counterTitleEither':
    '{unit} ({kind}, may join either group): click, then click a stack to move it there',
  /**
   * `newStack` and `confirm` are the "new stack" and "Confirm plan" buttons, in bold; `mmc`, `smc`, `sw` the most of
   * each a stack may hold; `groups` the groups the dice place first, joined by " and ".
   */
  'panels.scatterPlanner.howTo':
    'Click a counter, then a stack (or {newStack}) to move it: at most {mmc} MMC, {smc} SMC and {sw} SW to a stack. Then click the map for each group’s rendezvous hex and {confirm} in the top bar. The dice then place {groups}.',
  'panels.scatterPlanner.newStack': 'new stack',
  'panels.scatterPlanner.addStack': '+ new stack',
  'panels.scatterPlanner.confirm': 'Confirm plan',
  'panels.scatterPlanner.confirmHint':
    'Lock in the stacks and rendezvous hexes; the dice place the first group',
  /** After a group's name: `hex` is its rendezvous hex, in bold, or "not picked". */
  'panels.scatterPlanner.rendezvous': 'rendezvous {hex}',
  'panels.scatterPlanner.notPicked': 'not picked',
  /** After a later group's rendezvous: `side` is the other side's name. */
  'panels.scatterPlanner.laterSide': '(secret; lands after the {side} choices)',
  'panels.scatterPlanner.laterOther': '(secret; lands after the other choices)',
  'panels.scatterPlanner.pickTitle': "The next map click sets this group's rendezvous hex",
  'panels.scatterPlanner.clickMap': 'click the map…',
  'panels.scatterPlanner.pickOnMap': 'pick on map',
  'panels.scatterPlanner.moveHere': 'Move the chosen counter into this stack',
  /** `group` is the group's name, in bold; `action` the top bar's "Roll for …" button, in bold. */
  'panels.scatterPlanner.rollHint':
    'Roll for each stack of {group} around its rendezvous hex: {action} in the top bar.',
  'panels.scatterPlanner.rollFor': 'Roll for {group}',

  /** A counter's name, for one that begins the scenario malfunctioned. */
  'panels.setupTray.malfunctioned': '{name} (malfunctioned)',
  /** A counter's tooltip in the other player's tray, not placed yet. */
  'panels.setupTray.notPlaced': '{name} — not placed yet',
  /** A placed counter's tooltip in the other player's tray: `hex` is where it is. */
  'panels.setupTray.inHex': '{name} — in {hex}',
  /** As `inHex`, with `note`, more about the counter (which unit carries a weapon). */
  'panels.setupTray.inHexNote': '{name} — in {hex} {note}',
  'panels.setupTray.inHexMove':
    '{name} — in {hex}; drag to move, or click the hex label to take back',
  'panels.setupTray.inHexNoteMove':
    '{name} — in {hex} {note}; drag to move, or click the hex label to take back',
  'panels.setupTray.takeBack': 'Take back',
  /** Beside the tray's heading. */
  'panels.setupTray.placedCount': '({placed}/{total} placed)',
  'panels.setupTray.allPlaced': 'All placed',
  'panels.setupTray.allPlacedDrag': 'All placed — drag a counter here to take it back',
  'panels.setupTray.placed': 'Placed',

  'panels.stackInspector.title': 'Stack',
  'panels.stackInspector.noHex': 'Hover or click a hex.',
  /** Status tags on a counter's row in the stack card. */
  'panels.stackInspector.statusBroken': 'Broken',
  'panels.stackInspector.statusDm': 'DM',
  'panels.stackInspector.statusDisrupted': 'Disrupted (A19.12)',
  'panels.stackInspector.statusFanatic': 'Fanatic (A10.8)',
  'panels.stackInspector.statusPinned': 'Pinned',
  'panels.stackInspector.statusCx': 'CX',
  'panels.stackInspector.statusWounded': 'Wounded',
  'panels.stackInspector.statusRelieved': 'Relieved of command (pinned for the rest of the game)',
  'panels.stackInspector.statusMalf': 'Malfunctioned',
  'panels.stackInspector.statusIntensive': 'Intensive Fire',
  'panels.stackInspector.statusEmplaced': 'Emplaced',
  'panels.stackInspector.statusHip': 'Hidden (HIP)',
  'panels.stackInspector.statusConcealed': 'Concealed (SK4 8.3)',
  'panels.stackInspector.statusBanzai': 'Banzai Charge (SK4 8.1.8.6)',
  'panels.stackInspector.statusHumanWave': 'Human Wave (A25.23)',
  'panels.stackInspector.statusHwRange': 'HW Range counter (A25.2321)',
  'panels.stackInspector.statusCaLocked': 'Turned (cannot move)',
  'panels.stackInspector.statusHazardous': 'Hazardous Movement',
  /** Temporarily Immobilized. */
  'panels.stackInspector.statusTi': 'TI',
  'panels.stackInspector.statusWa': 'Wall Advantage',
  'panels.stackInspector.statusManhandled': 'Manhandled',
  'panels.stackInspector.statusRphAction': 'Acted this RPh',
  'panels.stackInspector.statusCe': 'CE',
  'panels.stackInspector.statusMotion': 'In Motion',
  'panels.stackInspector.statusBog': 'Bogged',
  'panels.stackInspector.statusImmob': 'Immobilized',
  'panels.stackInspector.statusDugIn': 'Dug in',
  'panels.stackInspector.statusShock': 'Shocked',
  'panels.stackInspector.statusStun': 'Stunned',
  'panels.stackInspector.statusRecall': 'Recalled',
  'panels.stackInspector.statusWreck': 'Wreck',
  'panels.stackInspector.statusBff': 'Bounding First Fire',
  'panels.stackInspector.statusLowAmmo': 'Low Ammo',
  'panels.stackInspector.statusMaDisabled': 'MA disabled',
  'panels.stackInspector.statusStalled': 'Stalled',
  /** Status tags that say more than the status: what a unit did this RPh, a Mired vehicle, an Unconfirmed Kill. */
  'panels.stackInspector.rallied': 'Rallied units this RPh',
  'panels.stackInspector.transferred': 'Transferred a SW this RPh',
  'panels.stackInspector.deployed': 'Deploy attempted this RPh',
  'panels.stackInspector.recombined': 'Recombination this RPh',
  'panels.stackInspector.mired': 'Mired',
  'panels.stackInspector.unconfirmedKill': 'Unconfirmed Kill',
  /** Fire marker tags. */
  'panels.stackInspector.prepFire': 'Prep Fire',
  'panels.stackInspector.advancingFire': 'Advancing Fire',
  'panels.stackInspector.firstFire': 'First Fire',
  'panels.stackInspector.finalFire': 'Final Fire',
  'panels.stackInspector.opportunityFire': 'Opportunity Fire',
  /** Hexspine directions (north-east, east…), as a Covered Arc's: "CA NE". */
  'panels.stackInspector.spineNe': 'NE',
  'panels.stackInspector.spineE': 'E',
  'panels.stackInspector.spineSe': 'SE',
  'panels.stackInspector.spineSw': 'SW',
  'panels.stackInspector.spineW': 'W',
  'panels.stackInspector.spineNw': 'NW',
  /** A side's own "?" counters in a hex: `n` is how many, `count` the concealed units beneath them. */
  'panels.stackInspector.ownCzOver': {
    one: '"?" ×{n} over {count} concealed unit (ASLRB A12.11)',
    other: '"?" ×{n} over {count} concealed units (ASLRB A12.11)',
  },
  /** As `ownCzOver`, with `dummies`, how many of the "?" are Dummies ("1 Dummy", "2 Dummies"). */
  'panels.stackInspector.ownCzDummiesOver': {
    one: '"?" ×{n} ({dummies}) over {count} concealed unit (ASLRB A12.11)',
    other: '"?" ×{n} ({dummies}) over {count} concealed units (ASLRB A12.11)',
  },
  /** A side's own "?" counters with no unit beneath: `dummies` says how many are Dummies ("2 Dummies"). */
  'panels.stackInspector.ownCzDummyStack': '"?" ×{n} ({dummies}): a Dummy stack (ASLRB A12.11)',
  'panels.stackInspector.ownCzEmpty': '"?" ×{n}: a Dummy stack (ASLRB A12.11)',
  'panels.stackInspector.dummies': { one: '{count} Dummy', other: '{count} Dummies' },
  /** A weapon's Rate of Fire, after its FP and range ("ROF2"). */
  'panels.stackInspector.rof': 'ROF{n}',
  'panels.stackInspector.noRof': 'no ROF',
  /** A weapon's lowered Breakdown number ("B11"). */
  'panels.stackInspector.breakdown': 'B{n}',
  /** Tooltip of a lowered ROF or B#: `unit` holds the weapon, `reasons` lists why, joined by "; ". */
  'panels.stackInspector.loweredFor': 'Lowered for {unit}: {reasons}',
  'panels.stackInspector.loweredWeapon': 'Lowered for this weapon: {reasons}',
  'panels.stackInspector.carried': 'Carried: goes with the unit holding it',
  'panels.stackInspector.showFront': 'Show the front of the counter',
  'panels.stackInspector.showBack': 'Show the back of the counter',
  /** A weapon's Portage Points ("2PP"). */
  'panels.stackInspector.pp': '{n}PP',
  'panels.stackInspector.disassembled': 'disassembled',
  /** A vehicle's Movement Points. */
  'panels.stackInspector.mp': '{n} MP',
  /** A vehicle's hull Armor Factors, front and side. */
  'panels.stackInspector.af': 'AF {front}/{side}',
  /** Vehicular and turret Covered Arcs: `dir` is a hexspine direction ("NE"). */
  'panels.stackInspector.vca': 'VCA {dir}',
  'panels.stackInspector.tca': 'TCA {dir}',
  /** A Gun's or vehicle's Acquisition: `level` is the acquisition level, shown negative ("(-1)"). */
  'panels.stackInspector.acquiredHex': 'has acquired {hex} (-{level})',
  /** `gun` is the Gun's identity letter or number, when there are several of a kind. */
  'panels.stackInspector.gun': 'Gun {gun}',
  'panels.stackInspector.ife': 'IFE {n}',
  /** A Gun's Covered Arc: `dir` is a hexspine direction ("NE"). */
  'panels.stackInspector.ca': 'CA {dir}',
  /** A unit in a foxhole or trench: `name` is the entrenchment's ("foxhole"). */
  'panels.stackInspector.beneath': 'beneath the {name} (+2 TEM)',
  'panels.stackInspector.onTop': 'on top of the {name}',
  'panels.stackInspector.room': { one: 'room for {count} squad', other: 'room for {count} squads' },
  'panels.stackInspector.full': 'full for this side',
  /** `labor` is the Labor the unit has put into an entrenchment. */
  'panels.stackInspector.labor': 'Labor {labor}',
  'panels.stackInspector.concealedFull': 'Concealed (ASLRB A12)',
  'panels.stackInspector.preparedTitle':
    'In its prepared position: +TEM against fire until it leaves this hex, never regained (SSR)',
  /** `ammo` lists the ammunition types used up, joined by ", " ("HEAT, APCR"). */
  'panels.stackInspector.outOf': 'Out of {ammo}',
  'panels.stackInspector.haltedTitle':
    'Halted by a once-per-game dr: no action this Game Turn but routing or Close Combat',
  /** `rule` names the card rule that halted the unit. */
  'panels.stackInspector.halted': 'Halted ({rule})',
  'panels.stackInspector.swFired': 'SW fired',
  'panels.stackInspector.swFiredTitle': 'Its SW has fired; its own FP may still fire this phase',
  /** `nation` is the side's nationality. */
  'panels.stackInspector.sniper': '{nation} Sniper counter',
  /** `san` is the side's Sniper Activation Number. */
  'panels.stackInspector.san': 'SAN {san} · not a unit (ASLRB A14.01)',
  'panels.stackInspector.sniperPinnedTitle':
    'Pinned: it forfeits every further attack and repositioning this Player Turn (ASLRB A14.31)',
  'panels.stackInspector.offboard': 'offboard',
  'panels.stackInspector.hexLevel': 'level {level}',
  'panels.stackInspector.caveHex': 'Cave hex',
  'panels.stackInspector.multiStory': 'Multi-Story Building',
  'panels.stackInspector.twoStory': 'Two Story House',
  /** A fortified building Location: `level` is the building level. */
  'panels.stackInspector.fortifiedLevel': 'Fortified level {level} (+1 TEM)',
  'panels.stackInspector.fortifiedGround': 'Fortified ground (+1 TEM)',
  /** `hexes` lists the hexes the Breaches face, joined by ", "; `count` is how many. */
  'panels.stackInspector.breached': {
    one: 'Breached: {hexes} side',
    other: 'Breached: {hexes} sides',
  },
  /** A Gun's Acquisition counter in the hex: `level` is its level, `gun` the Gun's identity. */
  'panels.stackInspector.acquired': 'Acquired -{level} by Gun {gun}',
  'panels.stackInspector.acquiredArea': 'Acquired -{level} by Gun {gun} (Area)',
  /** `drm` is the Smoke's total DRM in the hex. */
  'panels.stackInspector.smokeAll': 'Smoke +{drm} in all (at most +3)',
  'panels.stackInspector.closeCombat': 'Close Combat',
  'panels.stackInspector.melee': 'Melee',
  /** A Residual FP counter in the hex. */
  'panels.stackInspector.residual': 'Residual {fp} FP',
  'panels.stackInspector.ownCzTitle':
    'Your own concealment: the enemy sees one stand-in of this height and nothing beneath it',
  'panels.stackInspector.uninspectedTitle':
    'Right of Inspection (ASLRB A12.16): its units are Known, not shown',
  'panels.stackInspector.standInTitleFull':
    'A concealed enemy stack may not be inspected (ASLRB A12.11): fire at it as Area Fire, or move in and find out (A12.15)',
  'panels.stackInspector.standInTitle':
    'A concealed enemy stack may not be inspected (SK4 8.3.2): fire at it as Area Fire, or move in and find out',
  /** `nation` is the side's nationality. */
  'panels.stackInspector.concealedStack': '{nation} concealed stack',
  'panels.stackInspector.countersHigh': {
    one: '{count} counter high, "?" included',
    other: '{count} counters high, "?" included',
  },
  'panels.stackInspector.notKnown': 'not a Known unit, cannot be inspected (ASLRB A12.11)',
  'panels.stackInspector.oneOver': {
    one: 'one "?" over {count} counter',
    other: 'one "?" over {count} counters',
  },
  'panels.stackInspector.cannotInspect': 'cannot be inspected (SK4 8.3.2)',
  'panels.stackInspector.empty': 'Empty',
  /** Headings of a building's or cave hex's Locations. */
  'panels.stackInspector.caveLocation': 'Cave Location (+2 TEM)',
  'panels.stackInspector.level': 'Level {level}',
  'panels.stackInspector.hill': 'Hill (level {level})',
  'panels.stackInspector.groundLevel': 'Ground level',

  /** What a Victory Condition counts, when the card does not name it: "the FP … with a LOS to the hexes". */
  'panels.casualtyLedger.hexes': 'hexes',
  /** As `hexes`: "Good Order infantry area: …". */
  'panels.casualtyLedger.area': 'area',
  /** As `hexes`: "2 of 4 areas clear". */
  'panels.casualtyLedger.areas': 'areas',
  /** The ledger's title, after what its sections show. */
  'panels.casualtyLedger.titleIntegrity': 'Battlefield Integrity',
  'panels.casualtyLedger.titleClear': 'Objectives and losses',
  'panels.casualtyLedger.titleMmc': 'MMC lost',
  'panels.casualtyLedger.titleAfv': 'AFV losses',
  'panels.casualtyLedger.titleFp': 'Firepower on the objective',
  'panels.casualtyLedger.titleVp': 'Victory points',
  'panels.casualtyLedger.titleCvp': 'Casualty victory points',
  'panels.casualtyLedger.kicker': 'Ledger',
  /** A side's Integrity Base Losses (`count`), and the Case A DRM of its next check (`next`). */
  'panels.casualtyLedger.integrityLosses': {
    one: '{count} Integrity Base Loss: the next check +{next} (A16.2 Case A)',
    other: '{count} Integrity Base Losses: the next check +{next} (A16.2 Case A)',
  },
  'panels.casualtyLedger.integrityNoLoss':
    'no Integrity Base Loss yet: the next check +{next} (A16.2 Case A)',
  /** A squad's casualty: `unit` is the squad's name. */
  'panels.casualtyLedger.reducedHs': '{unit} Casualty Reduced to a half-squad',
  /** When and why a casualty fell: `phase` is the phase's abbreviation, `reason` what eliminated it. */
  'panels.casualtyLedger.whenWhy': 'Turn {turn} {phase} · {reason}',
  /** When a casualty fell: `phase` is the phase's abbreviation. */
  'panels.casualtyLedger.when': 'Turn {turn} {phase}',
  /** A unit that left the map by an exit edge. */
  'panels.casualtyLedger.exited': 'exited',
  /** A side's total, in bold (`points`), then its unit. */
  'panels.casualtyLedger.vp': '{points} VP',
  'panels.casualtyLedger.cvp': '{points} CVP',
  'panels.casualtyLedger.fp': '{points} FP',
  'panels.casualtyLedger.afv': '{points} AFV',
  'panels.casualtyLedger.mmcLost': '{points} MMC lost',
  /** The goal beside a total: `goal` is a number, or "?" while a roll has still to set it. */
  'panels.casualtyLedger.winsAt': 'wins at {goal}',
  'panels.casualtyLedger.winsAtEnd': 'wins at game end with {goal}',
  /** `side` is the other side's name, `goal` the CVP that denies its win. */
  'panels.casualtyLedger.deniesAt': 'denies the {side} win at {goal}',
  'panels.casualtyLedger.exitedHelp': 'Victory points exited off the map by the {side} side.',
  'panels.casualtyLedger.noExit': 'Nothing has exited yet.',
  /** `other` is the other side's MMC lost. */
  'panels.casualtyLedger.mmcUnder': "must stay under the other side's {other}",
  'panels.casualtyLedger.mmcHelp':
    '{side} squads, half-squads and crews eliminated (a Casualty Reduction to a half-squad is not an MMC lost).',
  'panels.casualtyLedger.noMmcLost': 'No MMC lost yet.',
  /** A VP source of the card: `vp` is what each one is worth; the hexes or units follow. */
  'panels.casualtyLedger.vpEach': '{vp} VP each',
  /** `label` names the area the card counts ("on/east-of hexrow xK"). */
  'panels.casualtyLedger.areaHelp':
    'Good Order infantry {label}: a squad or crew 2 VP, a half-squad 1, a leader 1 plus 1 for each minus modifier.',
  'panels.casualtyLedger.noAreaUnit': 'No Good Order unit is there.',
  'panels.casualtyLedger.inHex': 'in {hex}',
  /** `label` names the hexes the card counts; `goal` is the FP that wins. */
  'panels.casualtyLedger.fpPending':
    'Judged at game end: the FP of the Good Order units with a LOS to the {label}, each with the best attack it could make on one of them, against {goal}. No LOS is checked before then (ASLRB A6.11).',
  'panels.casualtyLedger.fpHelp':
    'Good Order units with a LOS to the {label}, each with the best attack it could make on one of them.',
  'panels.casualtyLedger.noFpUnit': 'No unit sees the {label}.',
  /** The hex a unit's best attack would target. */
  'panels.casualtyLedger.vsHex': 'vs {hex}',
  /** `clear` (in bold) of `total` areas are clear; `label` names them ("hills"). */
  'panels.casualtyLedger.areasClear': '{clear} of {total} {label} clear',
  'panels.casualtyLedger.areasNeed': 'needs {need} at game end',
  /** `side` is the enemy side's name. */
  'panels.casualtyLedger.areaClear': 'no Good Order {side} unit',
  /** `holders` lists the enemy units in the area, joined by ", ". */
  'panels.casualtyLedger.areaHeld': 'held by {holders}',
  'panels.casualtyLedger.unitIn': '{unit} in {hex}',
  /** `lost` is the squad equivalents lost (1½), in bold. */
  'panels.casualtyLedger.seLost': '{lost} squad equivalents lost',
  /** `side` is the enemy side's name, `theirs` its squad equivalents lost. */
  'panels.casualtyLedger.seFewer': 'must be fewer than the {side}’s {theirs}',
  'panels.casualtyLedger.seHelp':
    'A squad counts 1, a half-squad or crew ½; a squad Casualty Reduced has lost ½. Leaders and weapons do not count.',
  'panels.casualtyLedger.noSquadLost': 'No squad lost yet.',
  /** `lost` is the side's own AFV lost. */
  'panels.casualtyLedger.afvAgainst': 'against {lost} lost · wins with more',
  /** `enemy` and `side` are the sides' names. */
  'panels.casualtyLedger.afvHelp': '{enemy} AFV eliminated by the {side} side.',
  'panels.casualtyLedger.afvHelpExits':
    '{enemy} AFV eliminated by the {side} side, and {side} AFV exited (each counts as an eliminated enemy AFV).',
  'panels.casualtyLedger.noLosses': 'No losses yet.',
  'panels.casualtyLedger.cvpHelp': '{enemy} losses, scored by the {side} side.',
  'panels.casualtyLedger.noCasualties': 'No casualties yet.',
  'panels.casualtyLedger.integrityTitle': '{side} Battlefield Integrity',
  /** `tally` (in bold) is the side's Casualty Tally, `base` its Integrity Base. */
  'panels.casualtyLedger.bpvOf': '{tally} of {base} BPV',
  'panels.casualtyLedger.integrityHelp':
    'The BPV of the {side} MMC lost (A16.11: a Reduction the squad less its HS, a prisoner once; Deployment, Unit Substitution and rejected or massacred prisoners never). When the tally reaches the Integrity Base it is subtracted and the side checks (A16.1, A16.2); reinforcements raise the base by 10% of their BPV (A16.12).',
  'panels.casualtyLedger.reducedToHs': '{unit} Reduced to a HS',
  'panels.casualtyLedger.captured': '{unit} captured',
  'panels.casualtyLedger.capturedPending': '{unit} captured (until its CC ends, A20.221)',
  /** A loss's BPV added to the tally; in brackets while a capture is pending. */
  'panels.casualtyLedger.bpv': '+{bpv} BPV',
  'panels.casualtyLedger.bpvPending': '({bpv}) BPV',

  'panels.briefing.january': 'January',
  'panels.briefing.february': 'February',
  'panels.briefing.march': 'March',
  'panels.briefing.april': 'April',
  'panels.briefing.may': 'May',
  'panels.briefing.june': 'June',
  'panels.briefing.july': 'July',
  'panels.briefing.august': 'August',
  'panels.briefing.september': 'September',
  'panels.briefing.october': 'October',
  'panels.briefing.november': 'November',
  'panels.briefing.december': 'December',
  /** Map edges, as in "the north edge", "north or east". */
  'panels.briefing.edgeNorth': 'north',
  'panels.briefing.edgeEast': 'east',
  'panels.briefing.edgeSouth': 'south',
  'panels.briefing.edgeWest': 'west',
  /** Entry along all four edges, as in "any edge". */
  'panels.briefing.edgeAny': 'any',
  /** The month's effect on the map, after "August conditions · ". */
  'panels.briefing.grainInSeason': 'grain in season: Hindrance, 1½ MF',
  'panels.briefing.grainInSeasonSsr': 'grain in season (SSR): Hindrance, 1½ MF',
  'panels.briefing.grainOpenGround': 'grain is Open Ground',
  'panels.briefing.grainOpenGroundSsr': 'grain is Open Ground (SSR)',

  /**
   * A victory condition: `side` is the side's people ("Americans"), `condition` one of the `vc…` clauses below
   * ("they control all of P5, P6").
   */
  'panels.briefing.winAtGameEnd': 'The {side} win at game end if {condition}.',
  'panels.briefing.winImmediately': 'The {side} win immediately if {condition}.',
  'panels.briefing.winEndOfTurn': 'The {side} win at the end of Game Turn {turn} if {condition}.',
  /** `phase` names the phase ("RPh"). */
  'panels.briefing.winEndOfPhase':
    'The {side} win at the end of any of their {phase} if {condition}.',
  /** Clauses joined: `a` and `b` are clauses. "Compound" joins set apart parts that hold "and" or "or" themselves. */
  'panels.briefing.vcAnd': '{a}, and {b}',
  'panels.briefing.vcAndCompound': '{a}; and {b}',
  'panels.briefing.vcAndPart': '{a} and {b}',
  'panels.briefing.vcOr': '{a}, or {b}',
  'panels.briefing.vcOrCompound': '{a}; or if {b}',
  'panels.briefing.vcOrPart': '{a} or {b}',
  /** A long list of hexes, counted. */
  'panels.briefing.vcHexCount': '{n} hexes',
  /**
   * `units` is one of the `vc…Enemy…` phrases; `place` the hexes ("P5, P6"), after `vcBuildingsIn` when only
   * buildings count.
   */
  'panels.briefing.vcNoneRemain': 'no {units} remain in {place}',
  'panels.briefing.vcNoMoreThanRemain': 'no more than {n} {units} remain in {place}',
  'panels.briefing.vcEnemyUnits': 'enemy units',
  'panels.briefing.vcEnemyMmc': 'enemy MMC',
  'panels.briefing.vcUnbrokenEnemyUnits': 'unbroken enemy units',
  'panels.briefing.vcUnbrokenEnemyMmc': 'unbroken enemy MMC',
  'panels.briefing.vcGoodOrderEnemyUnits': 'Good Order enemy units',
  'panels.briefing.vcGoodOrderEnemyMmc': 'Good Order enemy MMC',
  /** Before the hexes of a condition that counts only buildings. */
  'panels.briefing.vcBuildingsIn': 'buildings {place}',
  /** Hexes named by the card's label: `n` hexes, `label` ("building hexes numbered ≥ 8"). */
  'panels.briefing.vcTheLabel': 'the {n} {label}',
  /** `place` is the hexes or buildings ("P5, P6", "the buildings at P1 (O3/P1/P2)", "9 buildings"). */
  'panels.briefing.vcControlAll': 'they control all of {place}',
  'panels.briefing.vcControlAtLeast': 'they control at least {n} of {place}',
  /** `label` names the buildings, `side` the other side. */
  'panels.briefing.vcControlMore': 'they control more of the {n} {label} than {side} does',
  /** The buildings of a condition the card does not name. */
  'panels.briefing.vcBuildings': 'buildings',
  'panels.briefing.vcBuildingCount': '{n} buildings',
  /** `buildings` lists them, each by a hex ("P1 (O3/P1/P2)"). */
  'panels.briefing.vcBuildingsAt': 'the buildings at {buildings}',
  /** Added after a control clause. */
  'panels.briefing.vcPerEnemyExit': '({n} more for every enemy MMC that exits the map)',
  /** `edge` is an edge's name ("north"). */
  'panels.briefing.vcExitVp': 'they exit {vp} VP off the {edge} edge',
  /** `hexes` lists the exit hexes ("uI10 and/or uQ10"). */
  'panels.briefing.vcExitVpFrom': 'they exit {vp} VP off the {edge} edge from {hexes}',
  'panels.briefing.vcExitVpBetween':
    'they exit {vp} VP off the {edge} edge between {from} and {to}',
  /** Two exit hexes, either or both. */
  'panels.briefing.vcAndOr': '{a} and/or {b}',
  /** Notes added after an exit clause, each in brackets. */
  'panels.briefing.vcInfantryAlso': '(Infantry also from {hexes})',
  'panels.briefing.vcAfvVpAtLeast': '(at least {vp} VP from AFV)',
  'panels.briefing.vcAfvWorth': '(an AFV is worth {vp} VP)',
  'panels.briefing.vcAfvWorthMa': '(an AFV is worth {ma} VP with a functioning MA, {noMa} without)',
  /** `vehicle` is a vehicle's name; these are listed together in brackets. */
  'panels.briefing.vcVehicleWorth': 'each {vehicle} is worth {vp} VP',
  'panels.briefing.vcVehicleWorthMa':
    'each {vehicle} is worth {ma} ({noMa} with its MA malfunctioned) VP',
  /** `troops` is `vcSquads` or `vcHalfSquad`, `leaders` is `vcLeaders`. */
  'panels.briefing.vcExitForce': 'they exit {troops} and {leaders}',
  /** `count` squads, `hs` the same in half-squads. */
  'panels.briefing.vcSquads': {
    one: '{count} squad (or {hs} half-squads)',
    other: '{count} squads (or {hs} half-squads)',
  },
  'panels.briefing.vcHalfSquad': '{n} half-squad',
  'panels.briefing.vcLeaders': { one: '{count} leader', other: '{count} leaders' },
  'panels.briefing.vcPerEnemyHsExit': '({n} more half-squad for every enemy half-squad that exits)',
  /** A CVP goal a chart roll set: `chart` names the chart, `dr` the roll, `rule` the special rule. */
  'panels.briefing.vcAmassRolled': 'they amass {vp} VP ({chart} dr {dr}, {rule})',
  /** A CVP goal a chart roll will set after setup, between `min` and `max`. */
  'panels.briefing.vcAmassChart':
    'they amass the VP {chart} gives ({min}–{max}, rolled after setup, {rule})',
  /** A chart the card does not name, in a victory condition. */
  'panels.briefing.theChart': 'the chart',
  'panels.briefing.vcEliminateCvp': 'they eliminate {cvp} CVP',
  'panels.briefing.vcCvpBelow': 'they have lost ≤ {cvp} CVP',
  /** `groups` lists the groups' names. */
  'panels.briefing.vcForcesInBuilding': 'they have a unit of each of {groups} in the same building',
  /** `side` is the other side's people ("Germans"). */
  'panels.briefing.vcFewerMmcLost': 'they have lost fewer MMC than the {side}',
  /** `side` is the side whose Guns these are ("German"); `guns` lists them. */
  'panels.briefing.vcGunsEliminated': 'every {side} Gun is eliminated',
  'panels.briefing.vcGunsEliminatedOrCaptured': 'every {side} Gun is eliminated or captured',
  'panels.briefing.vcGunsListEliminated': 'every {side} Gun ({guns}) is eliminated',
  'panels.briefing.vcGunsListEliminatedOrCaptured':
    'every {side} Gun ({guns}) is eliminated or captured',
  'panels.briefing.vcOccupyGunHexes':
    'they alone occupy every hex holding a non-captured {side} Gun',
  'panels.briefing.vcAfvLead': 'they have eliminated more AFV than they have lost',
  'panels.briefing.vcAfvLeadExits':
    'they have eliminated more AFV than they have lost (each of their AFV exited off the {edge} edge counts as an eliminated enemy AFV)',
  /** `place` is the card's label for the hexes, or `vcInHexes`. */
  'panels.briefing.vcSquadEquivalentsIn':
    'they have at least {n} unbroken squad equivalents {place}',
  'panels.briefing.vcInHexes': 'in {hexes}',
  'panels.briefing.vcAfvSe': '(each mobile AFV with a functioning MA counts {n})',
  'panels.briefing.vcMobileAfv':
    'at least {n} of their AFV are still mobile (neither eliminated nor immobile)',
  /** `n` hexes named by `label` ("railroad hexes"); notes in brackets may follow (`vcMortarFp`, `vcNoAreaFire`…). */
  'panels.briefing.vcLosFirepower':
    'their Good Order units with a LOS to any of the {n} {label} can together apply at least {fp} FP against them',
  'panels.briefing.vcLosFirepowerNoSmoke':
    'their Good Order units with a LOS (disregarding Smoke) to any of the {n} {label} can together apply at least {fp} FP against them',
  /** The hexes of a condition the card does not name. */
  'panels.briefing.vcHexes': 'hexes',
  'panels.briefing.vcMortarFp': 'a mortar counts {fp} FP',
  'panels.briefing.vcBazookaFp': 'a bazooka within {range} hexes {fp} FP',
  'panels.briefing.vcNoAreaFire': 'no Area Fire or Long Range Fire',
  'panels.briefing.vcPbf': 'adjacent fire doubled',
  'panels.briefing.vcTpbf': 'same hex fire tripled',
  /** `sources` lists where the VP come from (`vcVpForEach`, or the card's words), joined by ", ". */
  'panels.briefing.vcVpTallyAtEnd': 'they have at least {vp} VP at game end ({sources})',
  'panels.briefing.vcVpTallyAnyTime': 'they have at least {vp} VP at any time ({sources})',
  'panels.briefing.vcVpForEach': '{vp} VP for each {label}',
  'panels.briefing.vcVpForEachAtEnd': '{vp} VP for each {label} at game end',
  /** `place` is the card's label for the hexes ("on/east-of hexrow xK"), or `vcInHexes`. */
  'panels.briefing.vcGoodOrderVp':
    'they have at least {vp} VP of Good Order infantry {place} (a squad or crew 2 VP, a half-squad 1, a leader 1 plus 1 for each minus modifier)',
  'panels.briefing.vcGoodOrderVpLeaders':
    'they have at least {vp} VP of Good Order infantry {place}, at least {leaders} of them a leader (a squad or crew 2 VP, a half-squad 1, a leader 1 plus 1 for each minus modifier)',
  /** `side` is the enemy side's name; `label` names the areas ("hills of board v"), `areas` lists them. */
  'panels.briefing.vcClearAreas':
    'no Good Order {side} unit is on at least {n} of the {total} {label} ({areas})',
  'panels.briefing.vcClearAreasMmc':
    'no Good Order {side} MMC is on at least {n} of the {total} {label} ({areas})',
  'panels.briefing.vcClearAreasUnbroken':
    'no unbroken {side} unit is on at least {n} of the {total} {label} ({areas})',
  'panels.briefing.vcClearAreasUnbrokenMmc':
    'no unbroken {side} MMC is on at least {n} of the {total} {label} ({areas})',
  /** The areas of a condition the card does not name. */
  'panels.briefing.vcAreas': 'areas',
  'panels.briefing.vcFewerLosses':
    'they have lost fewer squads or squad equivalents than the {side} (a half-squad or crew counts as half a squad; a squad Casualty Reduced has lost half)',
  'panels.briefing.vcSpecial': 'special victory conditions apply',

  /** A column heading of the reinforcement charts: the die roll. */
  'panels.briefing.dr': 'dr',
  'panels.briefing.vp': 'VP',
  'panels.briefing.turn': 'Turn {turn}',
  /** A range of die rolls in a chart ("1 to 3"). */
  'panels.briefing.drRange': '{from} to {to}',
  /** `unit` is the counter the chart gives, `side` its nationality. */
  'panels.briefing.variableCaption':
    '{unit} received that turn; rolled by the engine before the {side} Rally Phase and shown in the log.',
  /** `chart` names the chart, `side` the nationality that sets up before it is rolled. */
  'panels.briefing.forceChartCaption':
    '{chart}: rolled by the engine once the {side} side has set up, and shown in the log.',
  /** A chart the card does not name, as a caption. */
  'panels.briefing.chart': 'Chart',
  'panels.briefing.vpRaised': 'VP values raised by {n} (balance).',
  'panels.briefing.vpReduced': 'VP values reduced by {n} (balance).',
  /** A special rule the card does not name (Special Scenario Rule). */
  'panels.briefing.ssr': 'SSR',
  /** A force's setup: `hexes` lists the hexes. */
  'panels.briefing.setUpIn': 'Set up in {hexes}',
  'panels.briefing.appears': 'Appears on Turn {turn} in {hexes}',
  /**
   * A force's entry: `edge` is the edges' names ("north", "north or east"); `enterAt`, `enterBetween`, `spent…` may
   * follow.
   */
  'panels.briefing.enterEdge': 'Enter on Turn {turn} along the {edge} edge',
  'panels.briefing.enterAnyEdge': 'Enter on Turn {turn} along any edge',
  'panels.briefing.enterAt': 'at {hexes}',
  'panels.briefing.enterBetween': 'between {from} and {to}',
  'panels.briefing.spentHalfMp': 'having already expended half their MP',
  'panels.briefing.spentMp': 'having already expended {n} MP',
  'panels.briefing.spentMf': 'having already expended {n} MF',
  /** The dateline that leads the history's first paragraph ("STALINGRAD, 1942: "). */
  'panels.briefing.lead': '{lead}: ',
  /** The map legend: `side` is a side's name. */
  'panels.briefing.legendSide': '{side} setup / entry edge',
  'panels.briefing.legendObjectives': 'objectives',
  'panels.briefing.mapKicker': 'Scenario map',
  /** `boards` lists the boards and the parts in play. */
  'panels.briefing.boards': { one: 'Board {boards}', other: 'Boards {boards}' },
  'panels.briefing.zoomControls': 'Map zoom controls',
  'panels.briefing.zoomOut': 'Zoom out',
  'panels.briefing.zoomIn': 'Zoom in',
  /** Fit the whole map in the window. */
  'panels.briefing.fit': 'Fit',
  'panels.briefing.closeMap': 'Close map',
  'panels.briefing.closeEsc': 'Close (Esc)',
  'panels.briefing.mapStage': 'Scrollable scenario map',
  'panels.briefing.mapHelp':
    'Wheel or pinch to zoom · drag to pan · scrollbars available when enlarged',
  /** The part of a board in play, after its letter. */
  'panels.briefing.hexrows': 'hexrows {from}–{to}',
  'panels.briefing.hexesNumbered': 'hexes numbered {from}–{to}',
  'panels.briefing.scenario': 'Scenario {code}',
  'panels.briefing.design': 'Scenario design: {designer}',
  'panels.briefing.comingSoon': 'Coming soon',
  /** What a scenario not yet playable still needs, joined by "; ". */
  'panels.briefing.needs': 'needs {needs}',
  /** `turns` is the game length, in bold ("6½"). */
  'panels.briefing.turns': '{turns} turns',
  'panels.briefing.viewMap': 'View map',
  'panels.briefing.openMap': 'Click to open the full map',
  /** `month` is the scenario's month, in bold. */
  'panels.briefing.conditions': '{month} conditions',
  /** `side` is a side's name (in bold in the header). */
  'panels.briefing.setsUpFirst': '{side} sets up first',
  'panels.briefing.movesFirst': '{side} moves first',
  'panels.briefing.photoAlt': '{name}: period photograph',
  'panels.briefing.victoryConditions': 'Victory conditions',
  'panels.briefing.enforced': 'As enforced by the engine:',
  'panels.briefing.turnRecord': 'Turn record',
  /** Tooltip of the last turn when it is a half turn. */
  'panels.briefing.halfTurn': 'Turn {turn} is a half turn: only the side moving first plays it',
  /** Tooltip of a turn: `sides` lists the sides receiving reinforcements. */
  'panels.briefing.reinforcements': 'Reinforcements: {sides}',
  'panels.briefing.sideReinforcements': '{side} reinforcements',
  /** A provisional force's entry roll on a turn: `force` is the force's name. */
  'panels.briefing.enterOnDr': '{force}: enter on a dr ≤ {dr}',
  /** The last box of the turn record. */
  'panels.briefing.end': 'END',
  'panels.briefing.orderOfBattle': '{side} order of battle',
  /** Experience Level Rating. */
  'panels.briefing.elr': 'ELR {elr}',
  'panels.briefing.sanTitle': 'Sniper Activation Number (ASLRB A14.1)',
  'panels.briefing.san': 'SAN {san}',
  /** The counters a side fields. */
  'panels.briefing.counters': '{n} counters',
  /** A force's setup instruction, before its counters. */
  'panels.briefing.forceRule': '{rule}:',
  /** `rule` names a special rule, `chart` the chart it rolls on. */
  'panels.briefing.ruleChart': '{rule}: {chart}',
  /** A chart the card does not name, in a tooltip. */
  'panels.briefing.chartLower': 'chart',
  'panels.briefing.counterNotes': 'Counter notes',
  'panels.briefing.specialRules': 'Special rules',
  'panels.briefing.none': 'None.',
  'panels.briefing.notEnforced': '(applied by the players; not enforced)',
  'panels.briefing.balance': 'Balance',
  'panels.briefing.balanceHelp':
    'Either provision may be switched on when a game is set up; neither is on by default.',
  /** A balance provision: `side` is the side's name, in bold; `text` the card's words. */
  'panels.briefing.balanceItem': '{side}: {text}',
  'panels.briefing.notAvailable': '(not available yet: {why})',
  'panels.briefing.optional': 'Optional',
  'panels.briefing.inEffect': 'In effect',
  'panels.briefing.notUsed': 'Not used',
  'panels.briefing.aftermath': 'Aftermath',
  'panels.briefing.dialog': 'Mission briefing',
  'panels.briefing.closeBriefing': 'Close briefing',
  'panels.briefing.closeBriefingTitle': 'Close (B or Esc)',
  'panels.briefing.victory': 'Victory',

  'panels.closeCombat.title': 'Close Combat',
  /** `hex` is the hex where the Close Combat takes place. */
  'panels.closeCombat.kicker': 'Close Combat · {hex}',
  /** The heading of the overlay, by step: `side` is a side's name. */
  'panels.closeCombat.announces': '{side} announces Withdrawals',
  'panels.closeCombat.announcesSolo': '{side} announces Withdrawals and solo attacks',
  /** `dr` is the Original dr of the Infiltration. */
  'panels.closeCombat.infiltration': 'Infiltration: Original {dr}',
  'panels.closeCombat.withdraws': '{side} withdraws',
  'panels.closeCombat.arranges': '{side} arranges leaders',
  'panels.closeCombat.ambushQuestion': 'Ambush?',
  'panels.closeCombat.declares': '{side} declares attacks',
  'panels.closeCombat.declaresOne': '{side} declares an attack',
  'panels.closeCombat.escapeTitle': '{side}: prisoners may try to escape (A20.55)',
  'panels.closeCombat.escapeAttackTitle': '{side}: the escapers attack first (A20.55, A11.33)',
  'panels.closeCombat.captureChoiceTitle': '{side} gives up one unit to the capture (A20.22)',
  'panels.closeCombat.guardChoiceTitle': '{side} chooses the Guard (A20.5)',
  'panels.closeCombat.melee': 'Melee',
  'panels.closeCombat.resolved': 'Close Combat resolved',
  'panels.closeCombat.rolling': 'Rolling the dice',
  /** Shown with "…" after it while the other player decides. */
  'panels.closeCombat.waitingFor': 'Waiting for {side}',
  'panels.closeCombat.toDecide': '{side} to decide',
  /** A side's ambush die roll; its drm follows. */
  'panels.closeCombat.ambushDr': 'dr {dr}',
  'panels.closeCombat.ambushBy': 'Ambush · {side}',
  'panels.closeCombat.noAmbush': 'No ambush',
  'panels.closeCombat.ambushHint': 'Each side rolls one die; three less than the other ambushes.',
  /** A unit's column heading. */
  'panels.closeCombat.attacker': 'Attacker',
  'panels.closeCombat.defender': 'Defender',
  /** A side's column with no unit left to show. */
  'panels.closeCombat.allCommitted': 'all committed',
  'panels.closeCombat.noUnits': 'no units',
  /** Tooltip of a unit that may not withdraw: `unit` is its name, `why` the reason. */
  'panels.closeCombat.unitWhy': '{unit}: {why}',
  /** Tags under a unit's counter. */
  'panels.closeCombat.withdrewTo': 'withdrew to {hex}',
  'panels.closeCombat.captured': 'captured',
  'panels.closeCombat.mustWithdraw': 'must withdraw',
  'panels.closeCombat.withdrawing': 'withdrawing',
  'panels.closeCombat.attacksAlone': 'attacks alone',
  'panels.closeCombat.onlyAmbusherWithdraws':
    'Only the ambushing Infantry may decline the CC by withdrawing, before it is resolved (ASLRB A11.41)',
  'panels.closeCombat.mayNotWithdraw': 'That unit may not withdraw now',
  'panels.closeCombat.dragAttackers': 'drag your attackers here',
  'panels.closeCombat.dragTargets': 'drag the enemy to attack here',
  'panels.closeCombat.newGroup': '+ drop a unit here for another attack',
  /** The Capture button of an attack group (full ASL). */
  'panels.closeCombat.capture': 'Capture',
  'panels.closeCombat.captureOn': 'Capture: on',
  'panels.closeCombat.captureTitle':
    "A capture attempt (ASLRB A20.22): +1 per target, -1 vs Inexperienced; below the Kill Number captured, on it one unit (a squad: one HS) of the defender's choice",
  'panels.closeCombat.dragFirst': 'Drag attackers and targets in first',
  /** The capture DRM against one target, `unit` its name. */
  'panels.closeCombat.capturePlusOne': '+1 {unit}',
  'panels.closeCombat.captureVsInexperienced': '-1 vs Inexperienced (A19.35) {unit}',
  'panels.closeCombat.captureVsItalians': 'none vs non-elite Italians (A25.63) {unit}',
  /** The Dice Roll of an attack; its DRM and total follow. */
  'panels.closeCombat.dr': 'DR {dr}',
  /** After the DR of an attack on a vehicle: `next` is `kill` + 1. */
  'panels.closeCombat.eliminateImmobilize': 'eliminate ≤ {kill}, immobilize {next}',
  'panels.closeCombat.killNumber': 'kill # {kill}',
  /** `labels` says why the Kill Number is not the usual one ("H-t-H"). */
  'panels.closeCombat.killNumberLabels': '{labels} kill # {kill}',
  /** The result of an attack. */
  'panels.closeCombat.eliminated': 'Eliminated',
  'panels.closeCombat.casualtyReduction': 'Casualty Reduction',
  'panels.closeCombat.noEffect': 'No effect',
  'panels.closeCombat.immobilized': 'Immobilized',
  /** Notes on a result card: `leader` and `unit` are counter names. */
  'panels.closeCombat.fieldPromotion': 'Field promotion: {leader}',
  'panels.closeCombat.fieldPromotionFails': 'Field promotion fails',
  'panels.closeCombat.joinsDefence': '{unit} joins the defence',
  /** The heading of a side's Withdraw zone (full ASL). */
  'panels.closeCombat.withdrawZone': '{side} · Withdraw',
  'panels.closeCombat.withdrawZonePick': '{side} · Withdraw: click a unit, then its Location',
  /** After a lock symbol. */
  'panels.closeCombat.mustWithdrawLocked': 'must Withdraw (A11.16)',
  'panels.closeCombat.withdrawHint':
    'drag a unit here to Withdraw from Melee (A11.2): -2 to every attack on it, +1 per unit covering',
  'panels.closeCombat.ambushWithdrawHint':
    'Ambush Withdrawal (A11.41): drag a unit here to decline the CC; its Location is chosen on the map',
  'panels.closeCombat.soloZone': 'Attacks alone (A11.14)',
  /** While a withdrawal is placed on the map: `unit` is the unit's name, in bold. */
  'panels.closeCombat.chooseWithdrawal':
    'Choose where {unit} withdraws: click a lit Location on the map (a building level by its handle).',
  'panels.closeCombat.chooseReturn':
    'Choose where {unit} returns: click a lit Location on the map (a building level by its handle).',
  'panels.closeCombat.back': 'Back to the Close Combat',
  'panels.closeCombat.escapeHint':
    'Escape: drag a prisoner here to try (its NTC is rolled at once, A20.55)',
  'panels.closeCombat.escapeHintMelee':
    'Escape: drag a prisoner here to try (in Melee: no NTC, A20.55)',
  'panels.closeCombat.captureChoiceHint':
    'Capture at the Kill Number: click the unit you give up (a squad gives up one HS; ASLRB A20.22).',
  'panels.closeCombat.guardChoiceHint':
    'Prisoners taken: click the capturing unit that guards them (ASLRB A20.5). The one with most room guards them until you choose.',
  /** Alt text of the Hand-to-Hand counter. */
  'panels.closeCombat.hthAlt': 'H-t-H',
  'panels.closeCombat.hth':
    'Hand-to-Hand (ASLRB J2.31): every attack here uses the red Kill Numbers while this Melee lasts; an armed, unpinned Gurkha attacking Infantry has -1 (A25.43).',
  'panels.closeCombat.arrangeHint':
    'Drag a leader onto one of your squads: he attacks and defends with the unit he is stacked on (SK1 3.8).',
  'panels.closeCombat.close': 'Close',
  'panels.closeCombat.leadersArranged': 'Leaders arranged',
  'panels.closeCombat.announcementDone': 'Announcement done',
  'panels.closeCombat.stayAndFight': 'Stay and fight',
  'panels.closeCombat.restStay': 'The rest stay',
  'panels.closeCombat.noMoreTries': 'No more tries',
  'panels.closeCombat.noEscapeAttack': 'No escape attack',
  'panels.closeCombat.attack': 'Attack',
  'panels.closeCombat.everyoneIn': 'Everyone in',
  'panels.closeCombat.lockIn': 'Lock in attacks',
  'panels.closeCombat.pass': 'Pass',
  'panels.closeCombat.noAttack': 'No attack',
  /** Between the two sides of an attack not yet ready. */
  'panels.closeCombat.vs': 'vs',
  /** The attacking and defending FP. */
  'panels.closeCombat.fpVs': '{attack} vs {defense}',
  /** An attack on a vehicle: the attackers' Close Combat Value. */
  'panels.closeCombat.ccv': 'CCV {ccv}',
  /** `drm` is signed ("+1"); its reasons may follow in brackets. */
  'panels.closeCombat.drm': 'DRM {drm}',
  'panels.closeCombat.ccvKill': 'final DR < {ccv} eliminates, = {ccv} immobilizes',
  'panels.closeCombat.kill': 'final DR < {kill} eliminates, = {kill} Casualty Reduction',
  /** `notes` says why the Kill Number is not the usual one. */
  'panels.closeCombat.killNotes':
    '{notes}: final DR < {kill} eliminates, = {kill} Casualty Reduction',
} as const satisfies Catalog;
