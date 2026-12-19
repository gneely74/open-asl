import type { Catalog } from '..';

/** The English text of the after-action report (src/aar). */
export const aar = {
  'aar.aarPage.reading': 'Reading the after action report…',
  /** Under "OPEN ASL" in the page's header, and above the title when there is no report. */
  'aar.aarPage.title': 'After action report',
  'aar.aarPage.enterLobby': 'Enter Lobby',
  'aar.aarPage.signIn': 'Sign in',
  /** While the server prepares the report, or after it failed to. */
  'aar.aarPage.jobFailed':
    'Your game result is saved. The report could not be prepared after several attempts; support can retry it. Your recording is preserved.',
  'aar.aarPage.jobRetrying':
    'Your game result is saved. Report generation hit a problem and will retry automatically.',
  'aar.aarPage.jobRunning': 'Preparing your after action report… your game result is saved.',
  'aar.aarPage.preparing': 'Preparing the report… a long game takes a minute or two.',
  'aar.aarPage.missingTitle': 'No report for this game',
  /** `computer` is the computer opponent's name. */
  'aar.aarPage.missingBody':
    'Private games do not get an after action report. Public games, games against {computer} and hotseat games get a shareable report with casualties, dice luck and highlights.',

  /** The kind of game, in the report's heading and beside a player who gained no Elo. */
  'aar.aarPage.kindRanked': 'Ranked',
  'aar.aarPage.kindHotseat': 'Hotseat',
  /** `computer` is the computer opponent's name. */
  'aar.aarPage.kindComputer': 'vs {computer}',
  'aar.aarPage.friendly': 'Friendly',
  /** `kind` is one of the kinds above; `date` the day the game was played. */
  'aar.aarPage.eyebrow': 'After action report · {kind}',
  'aar.aarPage.eyebrowDate': 'After action report · {kind} · {date}',
  /** The scenario's length. */
  'aar.aarPage.turns': '{turns} turns',
  'aar.aarPage.playedHours': 'Played in {hours} h {minutes} min',
  'aar.aarPage.playedMinutes': 'Played in {minutes} min',
  'aar.aarPage.signInToReplay': 'Sign in to replay',
  'aar.aarPage.replay': '▶ Replay the match',
  'aar.aarPage.needsAccount': 'Replaying needs a free Open ASL account.',
  'aar.aarPage.victory': 'Victory',
  'aar.aarPage.draw': 'Draw',
  /** In place of the winner's name in a draw. */
  'aar.aarPage.stalemate': 'Stalemate',
  /** How the game ended: `reason` is the server's, `phase` the phase's name. */
  'aar.aarPage.ended': '{reason} · Turn {turn}, {phase}',
  /** Between the two players. */
  'aar.aarPage.vs': 'VS',

  'aar.aarPage.howWon': 'How it was won',
  'aar.aarPage.vcPrinted': 'Victory conditions as printed',
  'aar.aarPage.vc': 'Victory conditions',
  /** An objective, with the side holding it at the end; `since` is when they took it, e.g. "T3". */
  'aar.aarPage.held': '{label} · {side}',
  'aar.aarPage.heldSince': '{label} · {side} since {since}',
  /** A victory condition, met or not, with the count it needed. */
  'aar.aarPage.met': 'Met · {have}/{need}',
  'aar.aarPage.notMet': 'Not met · {have}/{need}',
  'aar.aarPage.buildingControl': 'Building control',
  'aar.aarPage.hexControl': 'Hex control',
  'aar.aarPage.controlHelp': 'Who held each objective at the end of every turn',
  /** A turn, as a column heading and in the casualty and highlight lists: "T3". */
  'aar.aarPage.turnShort': 'T{turn}',
  'aar.aarPage.changedHands': '▣ changed hands that turn',
  /** A cell's tooltip in the control grid: the objective, the turn and who held it. */
  'aar.aarPage.controlCell': '{label} · end of Turn {turn} · {holder}',
  'aar.aarPage.controlCellNobody': '{label} · end of Turn {turn} · nobody',
  'aar.aarPage.perPlayerTurn': 'Per player turn',

  'aar.aarPage.courseTitle': 'The course of the battle',
  'aar.aarPage.courseHelp':
    'Squad-equivalents on the board at the end of each player turn · half-squads count ½ · leaders not counted',
  'aar.aarPage.lossLegend': 'a loss in that player turn',
  'aar.aarPage.diceTitle': 'Dice distribution',
  'aar.aarPage.diceHelp': "Share of each side's DRs by result, against the 2d6 curve",
  'aar.aarPage.expected2d6': 'Expected 2d6',
  'aar.aarPage.luckTitle': 'Luck swing',
  'aar.aarPage.luckHelp': 'Running total of (7 − DR) across the match · above zero is lucky',
  /** Legend of the marks on the luck chart: a roll of an original 2, or 12. */
  'aar.aarPage.original2': 'original 2',
  'aar.aarPage.original12': 'original 12',
  'aar.aarPage.fireTitle': 'Fire effectiveness',
  /** `shares`: each side's attacks with an effect (aar.aarPage.fireShare), joined with " · ". */
  'aar.aarPage.fireHelp':
    'Attacks per player turn · an effect is an enemy unit pinned, broken, reduced or eliminated, or a vehicle hurt · {shares}',
  /** A side's attacks with an effect, out of all its attacks: "Germans 18 of 62 (29%)". */
  'aar.aarPage.fireShare': '{side} {effect} of {total} ({percent}%)',
  'aar.aarPage.fireShareNone': '{side} none',
  'aar.aarPage.withEffect': 'with effect',
  'aar.aarPage.noEffect': 'no effect',
  'aar.aarPage.diceLuckTitle': 'Dice luck',
  'aar.aarPage.diceLuckHelp': 'What the dice did for each side',
  'aar.aarPage.casualtiesTitle': 'Casualties',
  'aar.aarPage.casualtiesHelp':
    'Every loss, in the order it happened · CVP as the Casualty Victory Point table counts them',
  'aar.aarPage.highlightsTitle': 'Highlights',
  'aar.aarPage.highlightsHelp': 'Moments worth telling the story around',
  'aar.aarPage.footAccount': 'Replaying needs an Open ASL account · the report itself is public',
  'aar.aarPage.generated': 'Generated by Open ASL',
  /** `host` is the site's host name. */
  'aar.aarPage.generatedAt': 'Generated by Open ASL · {host}',

  /** The dice tiles of each side. Under the average DR: how far from 7 it is, over how many DRs. */
  'aar.aarPage.averageDr': 'Average DR',
  'aar.aarPage.avgUnder': '{diff} under 7.00 · {drs} DRs',
  'aar.aarPage.avgOver': '{diff} over 7.00 · {drs} DRs',
  'aar.aarPage.avgExact': 'exactly 7.00 · {drs} DRs',
  'aar.aarPage.noDrs': 'no DRs',
  'aar.aarPage.original2s': 'Original 2s',
  'aar.aarPage.original12s': 'Original 12s',
  /** How many original 2s (or 12s) the number of DRs makes likely. */
  'aar.aarPage.expected': 'expected {n}',
  'aar.aarPage.moraleChecks': 'Morale checks',
  'aar.aarPage.passed': 'passed',
  'aar.aarPage.rallies': 'Rallies',
  'aar.aarPage.made': 'made',
  'aar.aarPage.elrFailures': 'ELR failures',
  'aar.aarPage.unitsReplaced': 'units replaced',
  'aar.aarPage.heatOfBattle': 'Heat of Battle',
  'aar.aarPage.leadersCreated': 'leaders created',
  'aar.aarPage.bestStreak': 'Best streak',
  'aar.aarPage.streakHelp': 'checks passed in a row',
  'aar.aarPage.rateOfFire': 'Rate of Fire',
  'aar.aarPage.rofKept': 'kept on {percent}% of shots',
  'aar.aarPage.noRof': 'no ROF weapon fired',
  'aar.aarPage.rofStreak': 'ROF streak',
  'aar.aarPage.rofStreakHelp': 'kept in a row',
  /** The average single-die roll; `dr` is aar.aarPage.drNotation, kept in lower case. */
  'aar.aarPage.averageSmallDr': 'Average {dr}',
  /** A single die roll, in ASL notation. */
  'aar.aarPage.drNotation': 'dr',
  'aar.aarPage.drVs': 'vs 3.50 · {n} single-die rolls',
  'aar.aarPage.noSmallDrs': 'no drs',
  /** The table of DRs by what they were rolled for. */
  'aar.aarPage.rolledFor': 'Rolled for',
  'aar.aarPage.drs': 'DRs',
  'aar.aarPage.average': 'Average',
  'aar.aarPage.rollIft': 'IFT attacks',
  'aar.aarPage.rollTh': 'To Hit',
  'aar.aarPage.rollTk': 'To Kill',
  'aar.aarPage.rollMc': 'Morale Checks',
  'aar.aarPage.rollTc': 'Task Checks (PTC, PAATC…)',
  'aar.aarPage.rollRally': 'Rallies',
  'aar.aarPage.rollCc': 'Close Combat',
  'aar.aarPage.rollOther': 'Other',

  /** A side's casualties. */
  'aar.aarPage.casualtyCounts': '{eliminated} eliminated · {reduced} reduced',
  'aar.aarPage.colWhen': 'When',
  'aar.aarPage.colUnit': 'Unit',
  'aar.aarPage.colWhere': 'Where',
  'aar.aarPage.colHow': 'How',
  'aar.aarPage.colCvp': 'CVP',
  'aar.aarPage.noLosses': 'No losses.',
  /** When a loss happened: the turn and the phase, e.g. "T3 Prep Fire". */
  'aar.aarPage.when': 'T{turn} {phase}',
  /** The casualty table's total; `side` is the side's name. */
  'aar.aarPage.sideLosses': '{side} losses',
  'aar.aarPage.linkCopied': 'Link copied',
  'aar.aarPage.share': 'Share',

  /** The report's charts: accessible names, axis labels and tooltips. */
  'aar.charts.strengthLabel': 'Squad equivalents on board per player turn, both sides',
  'aar.charts.playerTurn': 'player turn',
  'aar.charts.strengthTip': '{side}: {n} squad-equivalents',
  'aar.charts.diceLabel': 'Histogram of dice results 2 to 12 by side',
  /** `result` is a DR from 2 to 12. */
  'aar.charts.diceTipTitle': '{side} · DR {result}',
  'aar.charts.diceTipCount': '{n} of {drs} DRs ({percent}%)',
  'aar.charts.diceTipExpected': 'expected {percent}%',
  'aar.charts.diceResult': 'dice result',
  'aar.charts.fireLabel': 'Fire attacks per player turn with and without effect, by side',
  'aar.charts.fireTip': {
    one: '{count} attack: {effect} with effect, {none} without',
    other: '{count} attacks: {effect} with effect, {none} without',
  },
  'aar.charts.luckLabel': 'Cumulative luck by player turn, both sides',
  'aar.charts.lucky': 'lucky ↑',
  'aar.charts.unlucky': 'unlucky ↓',
  /** A mark on the luck chart: an original 2 or 12. */
  'aar.charts.luckMark': 'original {n}',
  /** `value` is signed, e.g. "+4". */
  'aar.charts.luckTip': '{side}: {value} pips vs average',
  /** `label` is what the race counts, e.g. "CVP inflicted". */
  'aar.charts.raceLabel': '{label} per player turn, both sides',
  /** A side's goal line: the count it needs to win. */
  'aar.charts.raceGoal': '{side} needs {goal}',
} as const satisfies Catalog;
