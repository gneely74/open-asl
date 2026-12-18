import type { Catalog } from '..';

/** The English text of the board (src/board). */
export const board = {
  /** {title} is the wheel's title, e.g. the phase. */
  'board.actionWheel.nothingIn': 'Nothing to do in {title}',
  /** Under the hub when a nested ring is open, after "◂". */
  'board.actionWheel.back': 'back',
  'board.actionWheel.nothingToDo': 'nothing to do',
  'board.actionWheel.options': {
    one: '{count} option',
    other: '{count} options',
  },
  'board.actionWheel.backTitle': 'Back',
  'board.actionWheel.close': 'Close',
  'board.actionWheel.notPossible': '{action}: not possible now',

  /** The Collapsed Hut chit; the line break splits it in two lines. */
  'board.boardView.hutFallen': 'HUT\nFALLEN',
  /** Hidden Initial Placement: the tag on a counter hidden from the enemy. */
  'board.boardView.hip': 'HIP',
  /** A pillbox's tag when units are in it. */
  'board.boardView.occupied': 'OCCUPIED',
  /** Vehicle tabs: Crew Exposed. */
  'board.boardView.tabCe': 'CE',
  /** Buttoned Up. */
  'board.boardView.tabBu': 'BU',
  /** Bogged. */
  'board.boardView.tabBog': 'BOG',
  'board.boardView.tabMired': 'MIRED',
  /** Immobilized. */
  'board.boardView.tabImm': 'IMM',
  'board.boardView.tabShock': 'SHOCK',
  /** Unconfirmed Kill. */
  'board.boardView.tabUk': 'UK',
  'board.boardView.tabRecall': 'RECALL',
  'board.boardView.tabLowAmmo': 'LOW AMMO',
  /** Main Armament out of action. */
  'board.boardView.tabMa': 'MA',
  /** Fortified upper level only. */
  'board.boardView.fortifiedUpper': 'F·1',
  /** Fortified ground and upper levels. */
  'board.boardView.fortifiedBoth': 'F·G+1',
  /** Facing handle labels: the vehicle's hull, its turret. */
  'board.boardView.hull': 'HULL',
  'board.boardView.turret': 'TURRET',
  /** Text badges on a counter, about 4 characters at most: Intensive Fire. */
  'board.boardView.badgeIf': 'IF',
  /** Captured. */
  'board.boardView.badgeCapt': 'CAPT',
  /** Hazardous Movement. */
  'board.boardView.badgeHaz': 'HAZ',
  /** Still in its prepared position. */
  'board.boardView.badgeDug': 'DUG',
  /** On the road. */
  'board.boardView.badgeRoad': 'ROAD',
  /** Assault Movement. */
  'board.boardView.badgeAm': 'AM',
  /** Bypass. */
  'board.boardView.badgeByp': 'BYP',
  /** Snap Shot. */
  'board.boardView.badgeSnap': 'SNAP',
  /** Smoke tried. */
  'board.boardView.badgeSmk': 'SMK',
  /** Wall Advantage. */
  'board.boardView.badgeWa': 'WA',
  /** Clearing a Location. */
  'board.boardView.badgeTask': 'TASK',
  'board.boardView.finder': 'The map is off screen: click to bring it back',
  'board.boardView.artMissing': 'Map art did not load.',
  'board.boardView.reload': 'Reload',

  /** Compass abbreviations of a vehicle's facing (its spine direction). */
  'board.stackPeek.spineNe': 'NE',
  'board.stackPeek.spineE': 'E',
  'board.stackPeek.spineSe': 'SE',
  'board.stackPeek.spineSw': 'SW',
  'board.stackPeek.spineW': 'W',
  'board.stackPeek.spineNw': 'NW',
  'board.stackPeek.prepFire': 'Prep Fire',
  'board.stackPeek.advancingFire': 'Advancing Fire',
  'board.stackPeek.firstFire': 'First Fire',
  'board.stackPeek.finalFire': 'Final Fire',
  'board.stackPeek.boundingFirstFire': 'Bounding First Fire',
  'board.stackPeek.laborFlame':
    'Labor {drm} on the next attempt at the Flame in {hex} (ASLRB B24.8)',
  'board.stackPeek.laborEntrench':
    'Labor {drm} on the next attempt at entrenching in {hex} (ASLRB B24.8)',
  'board.stackPeek.laborManhandle':
    'Labor {drm} on the next attempt at pushing the Gun out of {hex} (ASLRB B24.8)',
  'board.stackPeek.laborAt': 'Labor {drm} on the next attempt at {hex} (ASLRB B24.8)',
  'board.stackPeek.wreck': 'wreck',
  'board.stackPeek.broken': 'broken',
  /** DM: Desperation Morale. */
  'board.stackPeek.dmRemove': 'DM (comes off at the end of the Rally Phase)',
  'board.stackPeek.dm': 'DM',
  'board.stackPeek.pinned': 'pinned',
  'board.stackPeek.disrupted':
    'Disrupted: no Self-Rally; surrenders to an ADJACENT Good Order enemy (ASLRB A19.12)',
  'board.stackPeek.fanatic': 'Fanatic: Morale +1 ({morale}), no Cowering or PAATC (ASLRB A10.8)',
  /** Counter Exhaustion. */
  'board.stackPeek.cx': 'CX',
  'board.stackPeek.malfunctioned': 'malfunctioned',
  /** A weapon and the fire counter it wears, e.g. "MA First Fire", "BMG Final Fire". */
  'board.stackPeek.weaponFire': '{weapon} {fire}',
  /** Main Armament. */
  'board.stackPeek.ma': 'MA',
  'board.stackPeek.swFired': 'SW fired; own FP may still fire',
  'board.stackPeek.opportunityFire':
    'Opportunity Fire: no Prep Fire or movement; fires in the AFPh at full FP (ASLRB A7.25)',
  'board.stackPeek.wounded': 'wounded',
  'board.stackPeek.ti': 'TI: no fire, movement or advance this Player Turn; CC +1/-1 (ASLRB A4.8)',
  'board.stackPeek.ftDcUsed':
    'used its FT/DC this Player Turn: no other FT or DC until the next (ASLRB A22.3)',
  'board.stackPeek.wallAdvantage':
    'Wall Advantage: the wall TEM vs fire across its hexside, no in-hex TEM; denies it to the enemy across (ASLRB B9.31, B9.321)',
  /** {entrenchment} is the entrenchment's name, e.g. "trench". */
  'board.stackPeek.vehicleBeneath':
    'beneath the {entrenchment}: Hull Down to Direct Fire ordnance (only a turret hit counts), no Start MP, VCA change or Motion; the trench +2 vs Indirect Fire (ASLRB B27.52, D4.2)',
  'board.stackPeek.trench': 'trench',
  'board.stackPeek.beneath': 'beneath the {entrenchment}: +2 TEM, no FFMO (ASLRB B27.3)',
  'board.stackPeek.onTop': 'on top of the {entrenchment}: the hex TEM (ASLRB B27.1)',
  'board.stackPeek.halted': 'Halted ({why}): no action this Game Turn but routing or Close Combat',
  'board.stackPeek.moved': 'moved',
  'board.stackPeek.advanced': 'advanced',
  'board.stackPeek.intensiveFire': 'Intensive Fire',
  'board.stackPeek.acquired': 'has acquired {hex} (-{level})',
  'board.stackPeek.emplaced': 'emplaced',
  /** {ammo}: the ammunition types, joined by ", ". */
  'board.stackPeek.outOf': 'out of {ammo}',
  'board.stackPeek.hip': 'hidden (HIP): the enemy cannot see it',
  'board.stackPeek.concealed': 'concealed',
  'board.stackPeek.banzaiCharge': 'Banzai Charge',
  'board.stackPeek.banzaiCharged': 'Banzai (charged)',
  'board.stackPeek.lax':
    'Lax: +1 to its Ambush dr, Concealment Growth and Search drs (ASLRB A11.18)',
  'board.stackPeek.caLocked': 'turned (cannot move)',
  'board.stackPeek.hazardous': 'hazardous movement',
  'board.stackPeek.manhandled': 'manhandled',
  'board.stackPeek.preparedPosition': 'dug in (+TEM)',
  'board.stackPeek.inMotion': 'in Motion',
  'board.stackPeek.movingTarget': 'moving target',
  'board.stackPeek.bogged': 'bogged',
  'board.stackPeek.mired': 'mired',
  'board.stackPeek.immobilized': 'immobilized',
  'board.stackPeek.dugIn': 'dug in',
  'board.stackPeek.shocked': 'Shocked',
  'board.stackPeek.unconfirmedKill': 'Unconfirmed Kill',
  'board.stackPeek.recalled': 'Recalled',
  'board.stackPeek.lowAmmo': 'Low Ammo',
  'board.stackPeek.weaponDisabled': '{weapon} disabled',
  'board.stackPeek.weaponMalfunctioned': '{weapon} malfunctioned',
  'board.stackPeek.stalled': 'stalled',
  'board.stackPeek.ceTitle': 'Crew Exposed: the crew is out of its hatches',
  'board.stackPeek.buTitle': 'Buttoned Up: hatches closed',
  /** Crew Exposed. */
  'board.stackPeek.ce': 'CE',
  /** Buttoned Up. */
  'board.stackPeek.bu': 'BU',
  'board.stackPeek.crewExposed': 'Crew Exposed',
  'board.stackPeek.buttonedUp': 'Buttoned Up',
  'board.stackPeek.turretFast': 'Fast Turret',
  'board.stackPeek.turretSlow': 'Slow Turret',
  'board.stackPeek.turretRestricted': 'Restricted Slow Turret',
  'board.stackPeek.turretOneMan': 'One Man Turret',
  'board.stackPeek.turretNone': 'non-turreted',
  'board.stackPeek.sizeVeryLarge': 'Very Large (−2 To Hit)',
  'board.stackPeek.sizeLarge': 'Large (−1 To Hit)',
  'board.stackPeek.sizeAverage': 'Average',
  'board.stackPeek.sizeSmall': 'Small (+1 To Hit)',
  'board.stackPeek.sizeVerySmall': 'Very Small (+2 To Hit)',
  /** MP left to the moving vehicle. */
  'board.stackPeek.mpLeft': '{left} of {allowance} left',
  /** Row names of a vehicle's card; each row's parts are joined by " · ". */
  'board.stackPeek.rowMove': 'Move',
  'board.stackPeek.mp': '{mp} MP',
  'board.stackPeek.mpRed': '{mp} MP (red: Mech. Reliability)',
  'board.stackPeek.fullyTracked': 'Fully Tracked',
  'board.stackPeek.armoredCar': 'Armored Car',
  /** Ground Pressure; {gp} is "high" or "low". */
  'board.stackPeek.groundPressure': '{gp} GP',
  'board.stackPeek.rowArmor': 'Armor',
  'board.stackPeek.armorHull': 'hull {front} front / {side} side',
  'board.stackPeek.armorTurret': 'turret {front} / {side}',
  'board.stackPeek.openTopped': 'Open-Topped',
  'board.stackPeek.rowMa': 'MA',
  'board.stackPeek.none': 'none',
  /** The vehicle's Main Armament is its MG, e.g. "its BMG". */
  'board.stackPeek.maIsMg': 'its {mg}',
  /** Rate of Fire. */
  'board.stackPeek.rof': 'ROF {rof}',
  'board.stackPeek.depletion': '{ammo} (depletion {numbers})',
  /** Breakdown number. */
  'board.stackPeek.breakdown': 'B{b}',
  'board.stackPeek.breakdownLowAmmo': 'B{b} (Low Ammo)',
  /** Infantry Fire Equivalent. */
  'board.stackPeek.ife': 'IFE {ife}',
  'board.stackPeek.rowTurret': 'Turret',
  'board.stackPeek.mgState': '{mg} ({state})',
  'board.stackPeek.disabled': 'disabled',
  /** Bow MG and its FP. */
  'board.stackPeek.bmg': 'BMG {fp}',
  'board.stackPeek.bmgFixed': 'BMG {fp} (fixed)',
  /** Coaxial MG. */
  'board.stackPeek.cmg': 'CMG {fp}',
  /** Anti-Aircraft MG. */
  'board.stackPeek.aamg': 'AAMG {fp}',
  /** Rear MG. */
  'board.stackPeek.rmg': 'RMG {fp}',
  'board.stackPeek.rmgClock': 'RMG {fp} ({clock}:00 from MA)',
  'board.stackPeek.rowMgs': 'MGs',
  'board.stackPeek.rowTarget': 'Target',
  'board.stackPeek.rowCrew': 'Crew',
  'board.stackPeek.crewMorale': 'morale {morale}',
  'board.stackPeek.ceDrm': 'CE +{drm} DRM',
  /** {dispensers}: the smoke dispensers, joined by ", ". */
  'board.stackPeek.smokeDispensers': '{dispensers} smoke',
  'board.stackPeek.dirtRoad': 'dirt road',
  'board.stackPeek.pavedRoad': 'paved road',
  'board.stackPeek.road': 'road',
  'board.stackPeek.woodsRoad': 'woods road',
  'board.stackPeek.orchardRoad': 'orchard road',
  'board.stackPeek.path': 'path (1 MF into jungle)',
  /** {tem} is signed, e.g. "+1". */
  'board.stackPeek.tem': '{tem} TEM',
  'board.stackPeek.level': 'level {level}',
  'board.stackPeek.rubbleGround': '3 MF · ½-level obstacle (rubble, ASLRB B24)',
  'board.stackPeek.rubbleLevel': 'level {level} rubble (ASLRB B24.2)',
  /** A Blaze or Flames in an upper Location of the hex. */
  'board.stackPeek.atLevel': '{what} (level {level})',
  'board.stackPeek.blaze': 'Blaze',
  'board.stackPeek.blazeLine':
    '{blaze}: smoke +3 up to {height} · cannot be entered · units inside must leave by the end of the next RtPh (ASLRB B25.2, B25.4)',
  'board.stackPeek.smokeNoLevel': 'no level (Heavy Winds)',
  'board.stackPeek.smokeLevels': '{n} levels',
  'board.stackPeek.flames': {
    one: 'Flame',
    other: 'Flames ({count})',
  },
  'board.stackPeek.hampered': 'Hampered this Player Turn',
  /** {flames}: "Flame" or "Flames (n)", with its level and "Hampered this Player Turn" when so. */
  'board.stackPeek.flameLine':
    '{flames}: a Blaze on a DR ≥ {spread} at the end of each AFPh, out on ≤ 2; extinguish on a Clearance DR ≤ 2 (ASLRB B25.151, B24.72)',
  'board.stackPeek.stoneWall':
    'a stone wall across {a}–{b}: Half-Level LOS obstacle, +2 TEM in either hex (Wall Advantage), Infantry +1 MF to cross, no vehicles (ASLRB B29.2–B29.4)',
  'board.stackPeek.stoneWallExtends':
    'a stone wall across {a}–{b}: Half-Level LOS obstacle, +2 TEM in either hex (Wall Advantage), Infantry +1 MF to cross, no vehicles; extends into {hexes} (ASLRB B29.2–B29.4)',
  'board.stackPeek.foxholeRoom': {
    one: 'room for {count} squad and four SMC (ASLRB B27.12)',
    other: 'room for {count} squads and four SMC (ASLRB B27.12)',
  },
  'board.stackPeek.trenchRoom': 'room for three squads (ASLRB B27.51)',
  'board.stackPeek.pillboxRoom': {
    one: '{count} squad, +{ca} in its arc, +{nca} outside (ASLRB B30.11)',
    other: '{count} squads, +{ca} in its arc, +{nca} outside (ASLRB B30.11)',
  },
  'board.stackPeek.strengthUnknown': 'strength unknown',
  'board.stackPeek.recorded': 'recorded (ASLRB B28.1)',
  'board.stackPeek.hidden': 'hidden (ASLRB A12.33)',
  'board.stackPeek.revealed': 'revealed',
  'board.stackPeek.bunker': 'a bunker: moves to and from its trench as if a trench (ASLRB B30.8)',
  'board.stackPeek.occupied': 'occupied: contents not inspectable (ASLRB B30.7)',
  'board.stackPeek.contentsKnown': 'contents Known: an attack was made from within (ASLRB B30.7)',
  'board.stackPeek.pillboxControl':
    'Pillbox: Controlled by {side}; hex Control needs the pillbox (ASLRB A26.132)',
  'board.stackPeek.acquiredBy': 'Acquired -{level} by Gun {gun} ({unit})',
  'board.stackPeek.acquiredByArea': 'Acquired -{level} by Gun {gun} ({unit}), Area',
  'board.stackPeek.smokeInAll': '{smoke}: +{drm} in all, at most +3',
  'board.stackPeek.hthCc': 'Hand-to-Hand Close Combat: red Kill Numbers (ASLRB J2.31)',
  'board.stackPeek.closeCombat': 'Close Combat',
  'board.stackPeek.hthMelee': 'Hand-to-Hand Melee: red Kill Numbers (ASLRB J2.31)',
  'board.stackPeek.melee': 'Melee',
  'board.stackPeek.residualFp': 'Residual {fp} FP',
  /** The owner's own "?" counters: {n} of them. */
  'board.stackPeek.cz': '"?" ×{n}',
  'board.stackPeek.czDummies': {
    one: '"?" ×{n} ({count} Dummy)',
    other: '"?" ×{n} ({count} Dummies)',
  },
  'board.stackPeek.czOver': {
    one: '{cz}: over {count} concealed unit (A12.11)',
    other: '{cz}: over {count} concealed units (A12.11)',
  },
  'board.stackPeek.czDummyStack': '{cz}: a Dummy stack (A12.11)',
  'board.stackPeek.concealedHigh': {
    one: 'concealed part of stack: {count} counter high, "?" included, only counters beneath "?" cannot be inspected (A12.11)',
    other:
      'concealed part of stack: {count} counters high, "?" included, only counters beneath "?" cannot be inspected (A12.11)',
  },
  'board.stackPeek.concealedQ':
    'concealed part of stack: a "?", only counters beneath "?" cannot be inspected (A12.11)',
  'board.stackPeek.concealedOver': {
    one: 'concealed part of stack: one "?" over {count} counter, only counters beneath "?" cannot be inspected (SK4 8.3.2)',
    other:
      'concealed part of stack: one "?" over {count} counters, only counters beneath "?" cannot be inspected (SK4 8.3.2)',
  },
  'board.stackPeek.concealedOne':
    'concealed part of stack: one "?", only counters beneath "?" cannot be inspected (SK4 8.3.2)',
  'board.stackPeek.faces': 'faces {hull}',
  'board.stackPeek.facesTurret': 'faces {hull} · turret {turret}',
  'board.stackPeek.inAtDitch': 'in the A-T Ditch',
  'board.stackPeek.inThe': 'in the {entrenchment}',
  'board.stackPeek.onWire': 'on top of the Wire',
  'board.stackPeek.beneathWire': 'beneath the Wire',
  'board.stackPeek.minefieldLeaving': 'survived a minefield attack leaving {hex}',
  'board.stackPeek.minefieldEntering': 'survived a minefield attack entering {hex}',
  /** A Gun and its identity letter. */
  'board.stackPeek.gun': 'Gun {ident}',
  'board.stackPeek.deselectTitle': 'Deselect · right-click for actions',
  'board.stackPeek.selectTitle': 'Select · right-click for actions',
  'board.stackPeek.detailsTitle': 'Right-click for details',
  'board.stackPeek.close': 'Close the stack card',
  'board.stackPeek.closeTitle': 'Close (Esc)',
  'board.stackPeek.counters': {
    one: '{count} counter',
    other: '{count} counters',
  },
  /** FL: Fire Lane. */
  'board.stackPeek.fireLane': 'FL {id}',
  'board.stackPeek.pillbox': 'Pillbox',
  'board.stackPeek.outsidePillbox': 'Outside the pillbox',
  'board.stackPeek.levelHead': 'Level {level}',
  'board.stackPeek.groundLevel': 'Ground level',
  'board.stackPeek.hintSelect': 'click a chit to select · right-click it for actions',
  'board.stackPeek.hintEsc': 'Esc closes',
} as const satisfies Catalog;
