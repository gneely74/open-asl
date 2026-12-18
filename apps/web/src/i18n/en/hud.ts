import type { Catalog } from '..';

/** The English text of the heads-up display (src/hud). */
export const hud = {
  /** The compass rose's tooltip: `north` is where north points ("North is up"). */
  'hud.compassRose.title': '{north} · click to turn the map (shift-click the other way)',
  'hud.compassRose.label': 'Compass: {north}. Turn the map clockwise',
  /** The compass rose's letters: north, east, south, west. */
  'hud.compassRose.n': 'N',
  'hud.compassRose.e': 'E',
  'hud.compassRose.s': 'S',
  'hud.compassRose.w': 'W',

  'hud.mapDisplayMenu.units': 'Units',
  'hud.mapDisplayMenu.statusMarkers': 'Status markers',
  'hud.mapDisplayMenu.objectives': 'Victory objectives (VC)',
  'hud.mapDisplayMenu.controlMarkers': 'Control markers',
  'hud.mapDisplayMenu.title':
    'Show or hide units, status markers, victory objectives and control markers',
  'hud.mapDisplayMenu.markers': 'Markers',
  'hud.mapDisplayMenu.label': 'Map display',
  'hud.mapDisplayMenu.showOnMap': 'Show on map',
  'hud.mapDisplayMenu.hint': 'Hold T to peek at terrain; hold M to hide status markers.',

  /**
   * The hexsides round a Blaze, by compass point, in the Spreading Fire DRM ring ("SE +2 · S +1 ·
   * …").
   */
  'hud.weatherChip.ringSe': 'SE',
  'hud.weatherChip.ringS': 'S',
  'hud.weatherChip.ringSw': 'SW',
  'hud.weatherChip.ringNw': 'NW',
  'hud.weatherChip.ringN': 'N',
  'hud.weatherChip.ringNe': 'NE',
  /** The hexside the wind blows toward: it fills `{direction}` in `hud.weatherChip.windToward`. */
  'hud.weatherChip.southEast': 'south-east',
  'hud.weatherChip.south': 'south',
  'hud.weatherChip.southWest': 'south-west',
  'hud.weatherChip.northWest': 'north-west',
  'hud.weatherChip.north': 'north',
  'hud.weatherChip.northEast': 'north-east',
  /** `wind`: the rules' name of the wind force (Mild Breeze, Heavy Winds). */
  'hud.weatherChip.windToward': '{wind} toward the {direction} hexside',
  'hud.weatherChip.gustsLine':
    'Gusts this Player Turn: every Blaze spreads downwind, one of them two hexes (ASLRB B25.651)',
  /** `name`: the Environmental Conditions; `drm`: their DRM, signed ("+1"). */
  'hud.weatherChip.ecLine':
    'EC {name} ({drm} to Kindling and Spreading Fire DRs, not into a building)',
  /** `ring`: each hexside's DRM ("SE +2 · S +1 · …"). */
  'hud.weatherChip.ringLine': 'Spreading Fire DRM by hexside: {ring}',
  'hud.weatherChip.heavyLine':
    'Heavy Winds: no Smoke; a Blaze spreads outright into its three downwind hexes and never upwind (B25.63)',
  /** The weather chip's tooltip and accessible name: `weather` is the weather's description. */
  'hud.weatherChip.weather': 'Weather: {weather}',
  /** The weather chip's label: an abbreviation of "weather". */
  'hud.weatherChip.wx': 'WX',
  'hud.weatherChip.breeze': 'Breeze',
  'hud.weatherChip.heavy': 'Heavy',
  'hud.weatherChip.gusts': 'Gusts',
  'hud.weatherChip.ecTitle': 'Environmental Conditions: {name}',
  /** The Environmental Conditions' chip: `drm` is their DRM, signed ("EC +1"). */
  'hud.weatherChip.ec': 'EC {drm}',

  /** One group of areas a side must clear: `label` is the scenario's name for them. */
  'hud.hud.areasGroup': '{clear} of {total} {label} clear ({need} needed)',
  /** A side's tally tooltip: `groups` lists the groups of areas, joined with semicolons. */
  'hud.hud.areasTitle': '{groups} · click for the details',
  'hud.hud.areasTitleLost':
    '{groups}; squad equivalents lost: {side} {mine}, enemy {theirs} (must be fewer) · click for the details',
  /** Tally tooltips: `side` is the side's name (German, Russian). */
  'hud.hud.vpTitle':
    'Victory points the {side} side has exited · click for the units behind the total',
  'hud.hud.vpTitleArmor':
    'Victory points the {side} side has exited ({afv} of them by AFV; at least {goal} must be) · click for the units behind the total',
  'hud.hud.mmcTitle': 'MMC the {side} side has lost · click for the ledger',
  'hud.hud.mmcTitleWins':
    "MMC the {side} side has lost (it must have lost fewer than the other side's {other}) · click for the ledger",
  'hud.hud.cvpTitle':
    'Casualty victory points amassed by the {side} side · click for the chits behind the total',
  'hud.hud.pointsTitle':
    'Victory points of the {side} side (wins at game end with {goal}) · click for the sources',
  /** `label`: the scenario's name for the area. */
  'hud.hud.areaTitle':
    "VP of the {side} side's Good Order infantry {label} (wins at game end with {goal}) · click for the units",
  'hud.hud.fpPendingTitle':
    "Judged at game end: FP the {side} side's Good Order units seeing the {label} could fire at them, against {goal} (no LOS is checked before then)",
  'hud.hud.fpTitle':
    "FP the {side} side's Good Order units seeing the {label} could fire at them (wins at game end with {goal}) · click for the units",
  'hud.hud.afvTitle':
    '{eliminated} enemy AFV eliminated, against {lost} AFV lost · the {side} side wins with more · click for the ledger',
  'hud.hud.afvTitleExits':
    '{eliminated} enemy AFV eliminated + {exited} own AFV exited, against {lost} AFV lost · the {side} side wins with more · click for the ledger',
  /** Labels of a side's tally chip, each before its number. */
  'hud.hud.clear': 'Clear',
  'hud.hud.lost': 'Lost',
  /** After a tally's number: the number it is set against. */
  'hud.hud.vs': 'vs {n}',
  'hud.hud.mmcLost': 'MMC lost',
  'hud.hud.fp': 'FP',
  'hud.hud.vp': 'VP',
  'hud.hud.afv': 'AFV',
  'hud.hud.cvp': 'CVP',
  'hud.hud.ratingsTitle': 'Experience Level Rating and Sniper Activation Number of each side',
  /** `elr`: the side's ELR, then each other nationality's ("4, British 3"). */
  'hud.hud.elrTitle':
    '{side} ELR {elr}: fail a Morale Check by more than this and the unit is replaced by a lesser one',
  /** `now`: the ELRs in force, where they differ from the card's. */
  'hud.hud.elrTitleChanged':
    '{side} ELR {elr} on the card; now {now} (ASLRB A16.2, A20.4): fail a Morale Check by more than this and the unit is replaced by a lesser one',
  'hud.hud.elr': 'ELR',
  'hud.hud.san': 'SAN',
  /** A side with no SAN. */
  'hud.hud.na': 'N/A',
  'hud.hud.sniperPinnedTitle':
    '{side} Sniper pinned: it forfeits every further attack and repositioning this Player Turn (ASLRB A14.31)',
  'hud.hud.sniperPinned': 'PINNED',
  'hud.hud.noBi': '{side}: no Battlefield Integrity (ASLRB A16)',
  /** Battlefield Integrity. */
  'hud.hud.bi': 'BI',
  /** The compass rose's tooltip: where north points on screen. */
  'hud.hud.northUp': 'North is up',
  'hud.hud.northRight': 'North is to the right',
  'hud.hud.northDown': 'North is down',
  'hud.hud.northLeft': 'North is to the left',
  'hud.hud.northAngle': 'North is {degrees}° clockwise from up',
  'hud.hud.briefingTitle': 'Mission briefing (B)',
  'hud.hud.briefing': 'Briefing ▸',
  /** The turn track's label. */
  'hud.hud.turn': 'TURN',
  'hud.hud.turnNow': 'Turn {turn}: the {side} player turn',
  'hud.hud.halfTurn': 'Turn {turn} is a half turn: only the side moving first plays it',
  /** A side's role this Player Turn, under its name. */
  'hud.hud.attacking': 'attacking',
  'hud.hud.defending': 'defending',
  'hud.hud.playsSide': '{player} plays the {side} side',
  /** `label`: the kind of off-board artillery (80mm Battalion Mortar). */
  'hud.hud.obaTitle':
    '{label} fire missions the {side} side has left: {left} of {total} (a mission is used when contact is made)',
  'hud.hud.obaTitlePending':
    '{label} fire missions the {side} side has left: {left} of {total}; one is on its way and lands at the start of the AFPh (a mission is used when contact is made)',
  /** Off-board artillery. */
  'hud.hud.oba': 'OBA',
  'hud.hud.noQuarterAlt': 'No Quarter Declared',
  'hud.hud.noQuarter': 'NO QUARTER',
  'hud.hud.ammoTitle':
    'The {side} side suffers Ammunition Shortage (ASLRB A19.131): an Original 12 on the IFT with Inherent FP Replaces a firing MMC; SW B#/X# and Depletion Numbers are one lower; no Fire Lanes',
  /** The Ammunition Shortage badge: `short` is `hud.hud.short`, in bold. */
  'hud.hud.ammoShort': 'AMMO {short}',
  'hud.hud.short': 'SHORT',
  'hud.hud.pfTitle':
    'Panzerfaust shots the {side} side has left: {left} of {cap} this scenario (SK4 4.4.2; a shot is used when a PF check finds one)',
  /** Panzerfaust. */
  'hud.hud.pf': 'PF',
  'hud.hud.setup': 'SETUP',
  /** The phase strip's abbreviations of the phases. */
  'hud.hud.phaseRPh': 'RPh',
  'hud.hud.phasePFPh': 'PFPh',
  'hud.hud.phaseMPh': 'MPh',
  'hud.hud.phaseDFPh': 'DFPh',
  'hud.hud.phaseAFPh': 'AFPh',
  'hud.hud.phaseRtPh': 'RtPh',
  'hud.hud.phaseAPh': 'APh',
  'hud.hud.phaseCCPh': 'CCPh',
  /** The end-of-phase button's tooltip: `action` is the button's label. */
  'hud.hud.endPhaseTitle': '{action} (also on the right-click wheel)',
  'hud.hud.map': 'MAP',
  'hud.hud.rotateCcwTitle': 'Rotate map counterclockwise ([)',
  'hud.hud.rotateCcw': 'Rotate map counterclockwise',
  'hud.hud.rotateCwTitle': 'Rotate map clockwise (])',
  'hud.hud.rotateCw': 'Rotate map clockwise',
  /** The cinematics' label and levels. */
  'hud.hud.fx': 'FX',
  'hud.hud.fxFull': 'full',
  'hud.hud.fxFast': 'fast',
  'hud.hud.fxOff': 'off',
  'hud.hud.diceLogClose': 'Close the dice log (L)',
  'hud.hud.diceLogOpen': 'Dice log: the last rolls (L)',
  'hud.hud.diceLog': 'Dice log',
  'hud.hud.dice': 'Dice',
  'hud.hud.chartsTitle': 'Charts: IFT, To Hit, terrain and more (C)',
  'hud.hud.charts': 'Charts',
  'hud.hud.controlsTitle': 'Controls: keyboard and mouse (?)',
  'hud.hud.controls': 'Controls',
  'hud.hud.settings': 'Settings',
} as const satisfies Catalog;
