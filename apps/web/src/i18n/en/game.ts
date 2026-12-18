import type { Catalog } from '..';

/** The English text of the game's prompts and descriptions (src/game). */
export const game = {
  /** Reinforcements panel: where a unit that appears on map hexes comes; `hexes` is a comma-separated list of hexes. */
  'game.appear.appearsOn': 'appears on {hexes}',

  /** Why a broken unit may not rout yet; `who` names the routing unit(s), `where` is one of the goOn/endFirst texts. */
  'game.routWait.stillRoutingIn':
    'The {who} in {hex} is still routing: {where} before another unit may rout',
  'game.routWait.stillRouting': 'The {who} is still routing: {where} before another unit may rout',
  /** Fragment of stillRouting; `hexes` is a list of hexes joined by " or ". */
  'game.routWait.goOnInto': 'it must go on into {hexes} (ROUT END)',
  /** Fragment of stillRouting. */
  'game.routWait.endFirst': 'its rout must end first',
  /** Fragment of stillRouting. */
  'game.routWait.goOnAway': 'it must go on away from the enemy',

  'game.setupReserve.noCarrier':
    'Place each support weapon, or leave a unit in reserve that can carry it.',

  'game.fieldOfFireDialog.title': 'Choose Field of Fire',
  'game.fieldOfFireDialog.kicker': 'Before rolling · A9.21',
  'game.fieldOfFireDialog.intro':
    'The target lies in more than one Covered Arc. Choose the arc each weapon will keep for later shots this phase.',
  'game.fieldOfFireDialog.weaponIn': '{weapon} in {hex}',
  /** A Covered Arc to pick; `hexes` is the arc's boundary hexes joined by " and ". */
  'game.fieldOfFireDialog.arc': 'Arc through {hexes} (including both boundary hexrows)',
  'game.fieldOfFireDialog.fire': 'Fire',
  'game.fieldOfFireDialog.cancel': 'Cancel shot',

  /** Game-over reasons; `side` is a side's name in the plural (the Germans). */
  'game.gameOver.concede': 'The {side} concede',
  'game.gameOver.noUnitsLeft': 'The {side} have no units left',
  'game.gameOver.nothingLeft': 'Nothing left on the map can change the result',
  'game.gameOver.endedAfterTurn': 'The game ended after Turn {turn}',
  /** `phase` is the phase's full name. */
  'game.gameOver.suddenDeath': 'Won immediately in Turn {turn} {phase}',

  'game.hipEntries.comeOut': 'Come out beneath a "?"',
  'game.hipEntries.comeOutGround': 'Come out beneath a "?" (ground)',
  /** `level` is the building level the hidden units are on. */
  'game.hipEntries.comeOutLevel': 'Come out beneath a "?" ({level})',
  'game.hipEntries.hint':
    'Free, and no activity: your hidden units here are placed beneath a "?", showing nothing more; the "?" stays until a cause of the Concealment Table costs it (ASLRB A12.31, A12.14)',
  'game.hipEntries.windowFirst':
    'Answer the open "?" window first: its choices bring your hidden units out where they apply (ASLRB A12.32)',

  /** Shot preview line: a target's own DRM; `modifiers` is a comma-separated list of the rules' modifiers, `drm` signed. */
  'game.targetDrm.ownDrm': '{unit}: {modifiers} (DRM {drm} vs it)',
  /** Shot preview: the DRM's range across the targets, e.g. "-1 to +0". */
  'game.targetDrm.range': '{lo} to {hi}',

  'game.smoke.driftingWp': 'Drifting WP (+1)',
  'game.smoke.dispersedWp': 'Dispersed WP (+1)',
  'game.smoke.wp': 'WP (+2)',
  'game.smoke.driftingFromCounter': 'Drifting Smoke from a SMOKE counter (+2)',
  'game.smoke.driftingFromBlaze': 'Drifting Smoke from a Blaze (+2)',
  'game.smoke.dispersedSmoke': 'Dispersed Smoke (+2)',
  'game.smoke.smoke': 'Smoke (+3)',
  'game.smoke.smokeGrenade': 'Smoke grenade (+2)',
  'game.smoke.smokeGrenadeOnLevel': 'Smoke grenade (+2) on level {level}',
  'game.smoke.wpGrenade': 'WP grenade (+1, four levels)',
  'game.smoke.wpGrenadeOnLevel': 'WP grenade (+1, four levels) on level {level}',

  /** Wheel entry; `what` is the turn it names ("turn turret", "Turn 57mm ATG"). */
  'game.vehicleEntries.withoutFiring': '{what} without firing (ends its fire)…',
  /** Wheel entry inside the turn group; `what` is the part turned ("Hull", "Turret"). */
  'game.vehicleEntries.endsItsFire': '{what} (ends its fire)…',
  /** `after` says what follows for the vehicle ("it fires no more this phase"). */
  /** Why a smoke dispenser is not offered in a fire phase (a greyed entry's tooltip). */
  'game.vehicleEntries.smokeDispenserMphOnly':
    "Only in the Movement Phase (SK4 7.5): in your own as the AFV moves (1 MP), or in the enemy's after a move in its LOS, as Defensive First Fire; never once the AFV has fired that Player Turn",
  'game.vehicleEntries.turnHint':
    'Turn without MP at the end of the phase, instead of firing (SK4 3.3.2); {after}',
  /** Appended to a turn entry's hint; `entry` is the label of the weapon's Fire entry. */
  'game.vehicleEntries.turnAndFire':
    'To turn and fire, choose "{entry}" and click the target outside the arc: the shot turns it first (+To Hit DRM for the change, SK4 3.2.4).',

  /** Tag on a pillbox counter for a router: a ROUT END, with the MF of going in. */
  'game.pillboxRout.chipEnd': 'ROUT END +{mf} MF',
  /** Tag on a pillbox counter for a router: the MF of going in. */
  'game.pillboxRout.chipMf': '+{mf} MF',
  /** Tag on a pillbox counter a router may not enter. */
  'game.pillboxRout.chipBarred': 'ROUT BARRED',
  'game.pillboxRout.farEnd': 'Pillbox: a ROUT END, +{mf} MF to go in (ASLRB B30.5, B30.41)',
  /** `why` is the rules' reason. */
  'game.pillboxRout.barred': 'Pillbox barred: {why}',
  'game.pillboxRout.nearEnd': 'Pillbox: a ROUT END: +{mf} MF (ASLRB B30.5, B30.41)',
  'game.pillboxRout.nearEndOneExpenditure':
    'Pillbox: a ROUT END: +{mf} MF, entered with the hex as one expenditure: no Interdiction here (ASLRB B30.5, B30.41)',
  'game.pillboxRout.near': 'Pillbox: +{mf} MF (ASLRB B30.5, B30.41)',
  'game.pillboxRout.nearOneExpenditure':
    'Pillbox: +{mf} MF, entered with the hex as one expenditure: no Interdiction here (ASLRB B30.5, B30.41)',

  /** Wheel entry: Spraying Fire at the target and a second Location. */
  'game.sprayingFire.label': 'Spray {target} and {spray}',
  /** Wheel entry: as label, with `who`, what the viewer sees in the second Location. */
  'game.sprayingFire.labelWho': 'Spray {target} and {spray}: {who}',
  'game.sprayingFire.hint':
    'One Original DR attacks both Locations: each at half FP (always Area Fire), with its own range, TEM and Hindrance; breakdown, ROF and the fire markers once (ASLRB A9.5, A7.34)',
  'game.sprayingFire.none': 'No Location next to the target may be sprayed with it (ASLRB A9.5)',
  /** Game log, after an attack's line. */
  'game.sprayingFire.log': '(Spraying Fire at {first} and {second})',

  'game.dmChoice.keep': 'Keep DM',
  'game.dmChoice.keepOverstacked': 'Keep DM (overstacked, A10.62)',
  'game.dmChoice.keepHint':
    "Its DM comes off at the end of the Rally Phase. Keep it so the unit may still rout in this turn's Rout Phase (its next rally is then at +4)",
  'game.dmChoice.remove': 'Remove DM',
  'game.dmChoice.removeOverstacked': 'Remove DM (overstacked: it may keep it, A10.62)',
  'game.dmChoice.removeOverstackedHint':
    "Overstacked in woods or a building, it may keep its DM there (ASLRB A10.62): it keeps it unless you remove it. With DM it may rout in this turn's Rout Phase, but its next rally attempt is at +4. Removed, it comes off at the end of the Rally Phase",
  'game.dmChoice.removeHint':
    "It keeps its DM unless you remove it (SK1 3.1 g): with DM it may rout in this turn's Rout Phase, but its next rally attempt is at +4. Removed, it comes off at the end of the Rally Phase",

  /** Tooltip on a die drawn in the game log; `value` is the die's value. */
  'game.logText.coloredDie': 'colored die: {value}',
  'game.logText.coloredDieKeepsRof': 'colored die: {value}: keeps ROF',
  'game.logText.whiteDie': 'white die: {value}',
  'game.logText.whiteDieKeepsRof': 'white die: {value}: keeps ROF',
  /** Why a die in the log is ringed in green. */
  'game.logText.keepsRof': 'keeps ROF',

  'game.cz58Move.movesAs': 'Moves as …',
  'game.cz58Move.noType': 'No vehicle type to move as',
  /** Wheel entry for a Dummy stack; `type` is a vehicle's name, `mp` its MP allowance. */
  'game.cz58Move.movesAsType': 'Moves as a {type} · {mp} MP',
  'game.cz58Move.movesAsHint':
    'The Dummy stack drives as a {type}: its MP, terrain costs and Covered Arc; the enemy sees the MP it spends, never the type (ASLRB A12.11, A12.16). Then click a green hex ahead, or turn first',
  /** Moving stack's badge, when only what it spent is known. */
  'game.cz58Move.mpSpent': 'MP spent {spent}',
  'game.cz58Move.mfSpent': 'MF spent {spent}',
  /** Moving stack's badge: what is left of the allowance. */
  'game.cz58Move.mpLeft': 'MP {left}/{allowance}',
  'game.cz58Move.mfLeft': 'MF {left}/{allowance}',
  /** Moving stack's badge when its units have different MF left; `left` is the list, joined by " · ". */
  'game.cz58Move.mfEach': 'MF {left}',

  'game.gurkha.hth': 'Hand-to-Hand (Gurkha)',
  'game.gurkha.hthHint':
    'Make this Close Combat Hand-to-Hand for as long as its Melee lasts: the red Kill Numbers for both sides, -1 to each attack by an armed, unpinned Gurkha vs Infantry; never by or vs a vehicle or pillbox occupant (ASLRB A25.43, J2.31)',
  /** Hover card lines. */
  'game.gurkha.card':
    'Gurkha: Commando (ELR 5), Stealthy unless Lax; Hand-to-Hand CC at his option; never Disrupted or surrenders in the RtPh (ASLRB A25.43)',
  'game.gurkha.cardGreen':
    'Gurkha: Stealthy unless Lax; Hand-to-Hand CC at his option; never Disrupted or surrenders in the RtPh (ASLRB A25.43)',
  'game.gurkha.anzacGreen': 'ANZAC: Green, so not Stealthy (ASLRB A25.44)',
  'game.gurkha.anzac': 'ANZAC: Stealthy while in Good Order (ASLRB A25.44)',
  'game.gurkha.italian':
    'Non-elite Italian: always Lax; capturing it has no +1, and as a prisoner it never escapes (ASLRB A25.63, A25.64)',
  'game.gurkha.vsItalians': 'Facing an all-Italian OB: broken Morale +1 (ASLRB A25.9)',
  'game.gurkha.vsItaliansMorale':
    'Facing an all-Italian OB: broken Morale {morale}, one above the printed {printed} (ASLRB A25.9)',

  /** Warning on Infantry Move entries; `afv` is a vehicle's name, `others` how many more AFV wait. */
  'game.nationality.ewdInOthers':
    'Early War Doctrine: once Infantry moves, the {afv} in {hex} and {others} other AFV may not move this MPh; move AFV first (ASLRB A25.212)',
  'game.nationality.ewdIn':
    'Early War Doctrine: once Infantry moves, the {afv} in {hex} may not move this MPh; move AFV first (ASLRB A25.212)',
  'game.nationality.ewdOthers':
    'Early War Doctrine: once Infantry moves, the {afv} and {others} other AFV may not move this MPh; move AFV first (ASLRB A25.212)',
  'game.nationality.ewd':
    'Early War Doctrine: once Infantry moves, the {afv} may not move this MPh; move AFV first (ASLRB A25.212)',
  'game.nationality.ssVsRussians':
    'SS facing Russians: only broken, never Disrupted; never surrenders (ASLRB A25.11)',
  'game.nationality.ssAssaultFire': 'Assault Fire: SS in 1944-45 (ASLRB A25.11)',
  'game.nationality.lateWarSs':
    'Late War SS: not underscored, Replaced on an ELR failure (ASLRB A25.111)',
  'game.nationality.assaultEngineer':
    'Assault Engineer: elite; its SMOKE exponent may not be increased (ASLRB A25.01)',
  'game.nationality.volksgrenadier': 'Volksgrenadier: Fanatic on Battle Hardening (ASLRB A25.13)',
  /** `formation` is the elite formation's name, from the scenario. */
  'game.nationality.formation': '{formation}: Depletion Numbers +1 (ASLRB A25.11, A25.2)',
  'game.nationality.eliteFormation': 'Elite formation: Depletion Numbers +1 (ASLRB A25.11, A25.2)',
  /** Hover card: a unit's own ELR (`own`) against its side's (`side`). */
  'game.nationality.elrOwn': "ELR {own}, its own: the side's is {side}",
  /** As elrOwn; `refs` are rule references joined by ", ". */
  'game.nationality.elrOwnRefs': "ELR {own}, its own: the side's is {side} (ASLRB {refs})",

  /** PFPh wheel entry; `unit` is a unit's name. */
  'game.opportunityFire.unit': 'Opportunity Fire (A7.25): {unit}',
  /** As unit, for two units of one name in a hex: the `nth` of `count`. */
  'game.opportunityFire.unitNth': 'Opportunity Fire (A7.25): {unit} ({nth} of {count})',
  'game.opportunityFire.all': 'Opportunity Fire (A7.25): all here that may',
  'game.opportunityFire.hint':
    'Place it under the Bounding Fire counter with its weapons: no Prep Fire and no movement now; in the AFPh it fires at full FP, keeps Multiple ROF and may use Intensive Fire (ASLRB A7.25)',
  /** As hint; `weapons` names the unit's weapons, joined by ", ". */
  'game.opportunityFire.hintWeapons':
    'Place it under the Bounding Fire counter with its weapons: no Prep Fire and no movement now; in the AFPh it fires at full FP, keeps Multiple ROF and may use Intensive Fire (ASLRB A7.25). With it: {weapons}',
  /** Game log; `units` names the units and weapons ("4-6-7 and MMG"). */
  'game.opportunityFire.designated':
    '{units} designated Opportunity Fire: no Prep Fire or movement; full FP in the AFPh (ASLRB A7.25)',

  /** HUD tooltip, first line; `side` is the side's name, `count` its Previous Integrity Base Losses. */
  'game.integrity.tipTally': {
    one: '{side} Battlefield Integrity (ASLRB A16): Casualty Tally {tally} BPV of an Integrity Base of {base}; {count} Previous Integrity Base Loss.',
    other:
      '{side} Battlefield Integrity (ASLRB A16): Casualty Tally {tally} BPV of an Integrity Base of {base}; {count} Previous Integrity Base Losses.',
  },
  'game.integrity.tipCheck':
    'When the tally reaches the base the {side} side checks at once; a Final DR ≥ 12 lowers its ELR by one (A16.2, A16.21).',
  /** `cases` are the rules' cases joined by ", ", `net` their signed total DRM. */
  'game.integrity.tipNext': 'The next check: {cases} (net {net}).',
  /** `groups` is a list of lostGroup / lostUnderlined items, joined by ", ". */
  'game.integrity.tipLost':
    'ELR lost to Integrity Checks: {groups}; one level back on a regain Final DR ≤ 2 (A16.3).',
  /** `group` is a side's name or a nationality, `lost` the ELR levels lost, `elr` the ELR now. */
  'game.integrity.lostGroup': '{group} {lost} (now {elr})',
  'game.integrity.lostUnderlined': 'underlined Morale {lost} (now {elr})',
  /** HUD cell: the tally over the base, and the number of losses. */
  'game.integrity.cellLosses': {
    one: '{tally}/{base} · {count} loss',
    other: '{tally}/{base} · {count} losses',
  },
  'game.integrity.reinforcements':
    'Your reinforcements have arrived: you may attempt once this Player Turn to regain ELR (A16.3).',
  'game.integrity.reinforcementsRaise':
    'Your reinforcements have arrived, raising the Integrity Base by {added} to {base} (A16.12): you may attempt once this Player Turn to regain ELR (A16.3).',
  'game.integrity.hardened':
    'A leader of yours has just Battle Hardened: you may attempt at once to regain ELR (A16.3).',
  /** `dr` is the highest DR that succeeds, `elr` the ELR now, `next` the ELR regained, `losses` the DRM cleared. */
  'game.integrity.success':
    'A Final DR ≤ 2 (a DR of {dr} or less) regains one level, ELR {elr} → {next}, and clears the +{losses} Integrity Base Loss DRM.',
  'game.integrity.successNoLoss':
    'No ELR lost: a success (Final DR ≤ 2, a DR of {dr} or less) only clears the +{losses} Integrity Base Loss DRM (A16.3).',
  'game.integrity.regainTitle': 'Attempt to regain ELR?',
  /** `cases` are the rules' cases joined by ", ". */
  'game.integrity.drm': 'DRM (only the negative ones apply): {cases}.',
  'game.integrity.drmNone': 'DRM: none (only negative DRM apply).',
  'game.integrity.once': 'The chance cannot be kept for later (A16.3).',

  /** Badge items on a rout destination's hex: its ground level, or a building level, with the MF of getting there. */
  'game.routDesignation.groundMf': '{mf} MF',
  'game.routDesignation.levelMf': 'level {level} · {mf} MF',
  /** Badge on a rout destination's hex; `parts` are groundMf / levelMf items joined by " / ". */
  'game.routDesignation.badge': 'rout end · {parts}',
  'game.routDesignation.toward': 'Rout toward {to} · {mf} MF (A10.51)',
  'game.routDesignation.towardHint':
    'Designate {to} as its destination: it must attempt to reach it this Rout Phase (ASLRB A10.51)',
  'game.routDesignation.towardRefused': 'Rout toward {to} (A10.51)',
  /** Rout preview; `via` lists the hexes on the way, joined by ", ". */
  'game.routDesignation.previewVia':
    'Rout toward {to}: {mf} MF via {via}; no Interdiction on the way. Click to designate it (ASLRB A10.51).',
  /** Rout preview; `via` and `hexes` (where Interdiction could fall) are lists of hexes joined by ", ". */
  'game.routDesignation.previewViaInterdiction':
    'Rout toward {to}: {mf} MF via {via}; Interdiction could fall in {hexes}. Click to designate it (ASLRB A10.51).',
  'game.routDesignation.previewInterdiction':
    'Rout toward {to}: {mf} MF; Interdiction could fall in {hexes}. Click to designate it (ASLRB A10.51).',
  'game.routDesignation.preview':
    'Rout toward {to}: {mf} MF; no Interdiction on the way. Click to designate it (ASLRB A10.51).',

  /** RPh wheel entry; `squad` and `hs` are counters' numbers ("4-6-7", "2-4-7"). */
  'game.deployEntries.deploy': 'Deploy {squad}',
  'game.deployEntries.deployInto': 'Deploy {squad} into two {hs}',
  /** As deploy, with the one leader who may direct it; `director` is a director text. */
  'game.deployEntries.deployBy': 'Deploy {squad} ({director})',
  'game.deployEntries.deployIntoBy': 'Deploy {squad} into two {hs} ({director})',
  /** Fragment: the leader directing a Deployment, his signed leadership DRM, and the NTC to pass. */
  'game.deployEntries.director': '{leader} ({drm}): NTC ≤ {ntc}',
  'game.deployEntries.directorKeepFirst':
    '{leader} ({drm}): NTC ≤ {ntc} · this counter keeps the Set DC detonation',
  'game.deployEntries.directorKeepSecond':
    '{leader} ({drm}): NTC ≤ {ntc} · the new HS keeps the Set DC detonation',
  /** A Deploy option; `director` is a director text. */
  'game.deployEntries.directedBy': 'Directed by {director}',
  'game.deployEntries.hint':
    'NTC: DR {drm} ≤ Morale {morale}. Pass or fail, the squad and the {leader} take no other action this RPh (ASLRB A1.31)',
  'game.deployEntries.hintKeepFirst':
    'NTC: DR {drm} ≤ Morale {morale}. Pass or fail, the squad and the {leader} take no other action this RPh (ASLRB A1.31); it detonates a Set DC, and the HS on this counter keeps that ability, the other none (Q&A to ASLRB A23.7)',
  'game.deployEntries.hintKeepSecond':
    'NTC: DR {drm} ≤ Morale {morale}. Pass or fail, the squad and the {leader} take no other action this RPh (ASLRB A1.31); it detonates a Set DC, and the new HS keeps that ability, the other none (Q&A to ASLRB A23.7)',
  'game.deployEntries.pickLeader': 'Pick the leader who directs the NTC (ASLRB A1.31)',
  'game.deployEntries.notNow': 'Not now',
  /** RPh wheel entry; `a` and `b` are two HS, `squad` the squad they form. */
  'game.deployEntries.recombine': 'Recombine {a} + {b}',
  'game.deployEntries.recombineInto': 'Recombine {a} + {b} into a {squad}',
  'game.deployEntries.recombinePermits': 'Recombine {a} + {b} ({leader} permits)',
  'game.deployEntries.recombineIntoPermits':
    'Recombine {a} + {b} into a {squad} ({leader} permits)',
  'game.deployEntries.permits': '{leader} permits',
  'game.deployEntries.recombineHint':
    'Their sole action this RPh; the {leader} may do nothing else this RPh but permit other Recombinations here (ASLRB A1.32). No casualty.',

  'game.ftTarget.concealed': 'Flamethrower at the 5/8" "?" (an AFV, if one is there)',
  'game.ftTarget.concealedHint':
    'Predesignate the concealed AFV that may be beneath: a To Kill DR with +2 Case K. A vehicle there loses its "?" and takes it; a Dummy stack is removed; anything else is unharmed and the FT spent (Q&A to A22.34; ASLRB C7.344)',
  'game.ftTarget.hidden': 'Flamethrower at a hidden vehicle (if any)',
  'game.ftTarget.hiddenHint':
    'Uses the FT; if no vehicle is hidden there the attack is spent. A To Kill DR with +2 Case K is made either way; a hidden vehicle is revealed only if affected (Q&A to A22.34; ASLRB C7.344)',
  /** Modifiers to a FT's To Kill number, listed in afvHintFinalMods. */
  'game.ftTarget.longRange': '½ at Long Range',
  'game.ftTarget.ce': '+1 CE',
  'game.ftTarget.openTopped': '+2 Open-Topped',
  /** Note on a TK# against an AFV in the FT's own hex. */
  'game.ftTarget.ownHexRear': 'from its own hex a rear hit, ASLRB D3.2',
  /** `tk` is the FT's basic To Kill number. */
  'game.ftTarget.afvHint':
    'Predesignate the AFV: TK {tk}. A To Kill DR on the HE & Flame table, armor ignored; DRM +2 concealed, each Hindrance, +2 moving (ASLRB C7.344, C.8); at or below the Final TK# it is destroyed (C7.5), otherwise a CE crew takes a Collateral Attack (A22.34)',
  /** `final` is the Final TK# by facing, `tk` the basic To Kill number. */
  'game.ftTarget.afvHintFinal':
    'Predesignate the AFV: {final} (TK {tk}, +1 vs the rear; ASLRB C7.344, C7.21). A To Kill DR on the HE & Flame table, armor ignored; DRM +2 concealed, each Hindrance, +2 moving (ASLRB C7.344, C.8); at or below the Final TK# it is destroyed (C7.5), otherwise a CE crew takes a Collateral Attack (A22.34)',
  /** As afvHintFinal; `mods` are the TK's modifiers joined by ", ". */
  'game.ftTarget.afvHintFinalMods':
    'Predesignate the AFV: {final} (TK {tk}, {mods}, +1 vs the rear; ASLRB C7.344, C7.21). A To Kill DR on the HE & Flame table, armor ignored; DRM +2 concealed, each Hindrance, +2 moving (ASLRB C7.344, C.8); at or below the Final TK# it is destroyed (C7.5), otherwise a CE crew takes a Collateral Attack (A22.34)',

  /** A Location's name: its hex and its building level. */
  'game.overstacking.hexLevel': '{hex} level {level}',
  /** Board badge on an overstacked Location; `n` is the DRM to its attacks. */
  'game.overstacking.badge': 'OVERSTACKED +{n}',
  'game.overstacking.badgeLevel': 'OVERSTACKED +{n} level {level}',
  'game.overstacking.squadEquivalents': {
    one: '{count} squad-equivalent',
    other: '{count} squad-equivalents',
  },
  'game.overstacking.vehicles': { one: '{count} vehicle', other: '{count} vehicles' },
  /**
   * Badge tooltips; `where` is a Location's name, `personnel` and `vehicles` the squadEquivalents / vehicles texts,
   * `n` the DRM to attacks from it, `drm` the DRM to attacks on its Personnel.
   */
  'game.overstacking.hintPersonnel':
    '{where} is overstacked by {personnel}: +{n} to every attack from it (A5.12), -{drm} to attacks on its Personnel (A5.131; in the MPh only on the moving units, A5.13)',
  'game.overstacking.hintVehicles':
    '{where} is overstacked by {vehicles}: +{n} to every attack from it (A5.12); a Vehicle Target Type shot that just misses may hit another vehicle there (A5.132)',
  'game.overstacking.hintBoth':
    '{where} is overstacked by {personnel} and {vehicles}: +{n} to every attack from it (A5.12), -{drm} to attacks on its Personnel (A5.131; in the MPh only on the moving units, A5.13); a Vehicle Target Type shot that just misses may hit another vehicle there (A5.132)',
  /** Step badge: its cost and the extra for overstacking. */
  'game.overstacking.stepMp': '{cost} MP (+{mf} overstacked, A5.11)',
  'game.overstacking.stepMf': '{cost} MF (+{mf} overstacked, A5.11)',
  'game.overstacking.overstacks':
    'Overstacks {hex} by {n}: +{n} to its attacks, -{n} to attacks on it (A5.12, A5.131)',
  'game.overstacking.enterMp': '{hex} is overstacked by Personnel: +{mf} MP to enter (A5.11)',
  'game.overstacking.enterMf': '{hex} is overstacked by Personnel: +{mf} MF to enter (A5.11)',
  /** Advance note; `cost` is its MF, `extra` the MF for overstacking. */
  'game.overstacking.advance': '{cost} MF (+{extra} overstacked, A5.11)',
  /** Advance note; `who` names the units that become CX, joined by ", ". */
  'game.overstacking.advanceCx': {
    one: '{cost} MF: the {who} becomes CX (A4.72)',
    other: '{cost} MF: the {who} become CX (A4.72)',
  },
  'game.overstacking.advanceCxExtra': {
    one: '{cost} MF (+{extra} overstacked, A5.11): the {who} becomes CX (A4.72)',
    other: '{cost} MF (+{extra} overstacked, A5.11): the {who} become CX (A4.72)',
  },
  /** Game log after a Vehicle Target Type miss; `by` is how much it missed by, `dr` the overstack dr. */
  'game.overstacking.strayHit':
    'Missed the {target} by {by} (< {vehicles} vehicles in the hex): overstack dr {dr} < {vehicles} hits the {hit} (A5.132)',
  'game.overstacking.strayMiss':
    'Missed the {target} by {by} (< {vehicles} vehicles in the hex): overstack dr {dr}, no other vehicle hit (A5.132)',

  /** Map mark on a berserk charge's possible target. */
  'game.charge.target': 'charge target',
  'game.charge.targetLevel': 'charge target · level {level}',
  'game.charge.hover':
    'Charge this target (A15.43): {hex}. Click to charge it; only the steps toward it are then lit.',
  'game.charge.hoverLevel':
    'Charge this target (A15.43): {hex} level {level}. Click to charge it; only the steps toward it are then lit.',
  /** Wheel entry; `kept` names the SW kept, joined by ", ". */
  'game.charge.keep': 'Keep {kept}',
  'game.charge.keepNone': 'Keep no SW',
  /** `who` is the berserk unit, `kept` and `abandoned` name SW, joined by ", ". */
  'game.charge.keepHint':
    'The {who} charges with {kept}: no 1-PP SW beyond its IPC (ASLRB A15.431)',
  'game.charge.keepHintAbandons':
    'The {who} charges with {kept} and abandons {abandoned} in its Location: no 1-PP SW beyond its IPC (ASLRB A15.431)',
  'game.charge.keepNoneHint':
    'The {who} charges with no SW: no 1-PP SW beyond its IPC (ASLRB A15.431)',
  'game.charge.keepNoneHintAbandons':
    'The {who} charges with no SW and abandons {abandoned} in its Location: no 1-PP SW beyond its IPC (ASLRB A15.431)',
  'game.charge.keepMark': 'which SW does it keep? · wheel',
  'game.charge.harden': 'Battle Harden instead of charging (A15.45, A15.44)',
  /** `units` names the berserk units, joined by ", "; `count` is how many. */
  'game.charge.hardenHint': {
    one: 'No route to any Known enemy unit in its LOS: {units} is no longer berserk and Battle Hardens instead (ASLRB A15.45, A15.44)',
    other:
      'No route to any Known enemy unit in its LOS: {units} are no longer berserk and Battle Harden instead (ASLRB A15.45, A15.44)',
  },

  /** Counter notes: what a counter's printed values mean, shown as a list (hover card, briefing). */
  'game.counterNotes.elite': 'Elite',
  'game.counterNotes.firstLine': 'First Line',
  'game.counterNotes.secondLine': 'Second Line',
  'game.counterNotes.green': 'Green',
  'game.counterNotes.conscript': 'Conscript',
  /** Special Ammunition kinds, in specialAmmo. */
  'game.counterNotes.ammoHe': 'limited HE',
  'game.counterNotes.ammoAp': 'limited AP',
  'game.counterNotes.ammoHeat': 'HEAT',
  'game.counterNotes.ammoApcr': 'APCR',
  'game.counterNotes.ammoApds': 'APDS',
  'game.counterNotes.ammoSmoke': 'Smoke',
  'game.counterNotes.ammoWp': 'WP',
  /** Months, abbreviated, in depletionFromMonth. */
  'game.counterNotes.jan': 'Jan',
  'game.counterNotes.feb': 'Feb',
  'game.counterNotes.mar': 'Mar',
  'game.counterNotes.apr': 'Apr',
  'game.counterNotes.may': 'May',
  'game.counterNotes.jun': 'Jun',
  'game.counterNotes.jul': 'Jul',
  'game.counterNotes.aug': 'Aug',
  'game.counterNotes.sep': 'Sep',
  'game.counterNotes.oct': 'Oct',
  'game.counterNotes.nov': 'Nov',
  'game.counterNotes.dec': 'Dec',
  /** A Depletion Number in force from a date, in specialAmmo's `steps`. */
  'game.counterNotes.depletionFrom': '{n} from {year}',
  'game.counterNotes.depletionFromMonth': '{n} from {month} {year}',
  /** `ammo` is an ammunition kind, `steps` its Depletion Numbers by date, joined by ", ". */
  'game.counterNotes.specialAmmo': '{ammo}, depletion {steps}',
  'game.counterNotes.specialAmmoPto': '{ammo}, depletion {steps} (Pacific only)',
  'game.counterNotes.specialAmmoEto': '{ammo}, depletion {steps} (Europe)',
  /** A LATW's To Hit numbers by range ("11/9/8/7/4"), and its longest range. */
  'game.counterNotes.latwToHit': 'TH {th} at range 0–{max}',
  'game.counterNotes.repairOne': 'repair on a dr of 1',
  'game.counterNotes.repair': 'repair on a dr of ≤ {repair}',
  'game.counterNotes.lightMortar': '{caliber}mm Light Mortar',
  'game.counterNotes.lightMortarBarrel': '{caliber}mm ({barrel}) Light Mortar',
  'game.counterNotes.rangeSpan': 'range {min}–{max}',
  'game.counterNotes.range': 'range {range}',
  'game.counterNotes.pp': '{pp} PP',
  'game.counterNotes.fp': '{fp} FP',
  'game.counterNotes.rof': 'ROF {rof}',
  'game.counterNotes.kneeMortarHe': 'HE at 1–2 hexes: ROF 1, no Air Burst',
  'game.counterNotes.kneeMortarWp': 'WP only at 1–5 hexes: ROF 1, Dispersed, no Air Burst',
  'game.counterNotes.kneeMortarSmoke': 'Smoke only at 3–10 hexes',
  'game.counterNotes.breakdown': 'breakdown B{b}',
  'game.counterNotes.breakdownLowAmmo': 'breakdown B{b} (circled: Low Ammo)',
  'game.counterNotes.removedOnRepair6': 'removed on a repair dr of 6',
  /** `table` lists the To Hit numbers by range ("0:11 1:9"). */
  'game.counterNotes.latwTable': '{type} To Hit Table {table}',
  'game.counterNotes.latwInfantry': 'a hit on Infantry in a building on the {fp} FP column',
  'game.counterNotes.latwX': 'X{x}: removed on an original TH DR ≥ {x}',
  'game.counterNotes.heatToKill': 'HEAT To Kill {tk}',
  'game.counterNotes.noBackblast': 'No Backblast: fires from inside a building with no penalty',
  'game.counterNotes.backblast':
    'Backblast from inside a building: +2 To Hit or a 1 FP attack on the hex',
  'game.counterNotes.swX': 'X{x}: removed when it malfunctions',
  /** A Gun: its caliber, its barrel length, its type (AT, INF, ART…). */
  'game.counterNotes.gun': '{caliber}mm {type} Gun',
  'game.counterNotes.gunBarrel': '{caliber}mm ({barrel}) {type} Gun',
  'game.counterNotes.gunIfe': 'IFE {ife} FP (fires on the IFT like a MG)',
  'game.counterNotes.noHe': 'no HE (AP only)',
  'game.counterNotes.noAp': 'no AP',
  'game.counterNotes.noIntensive': 'no Intensive Fire',
  'game.counterNotes.manhandling': 'M{m} manhandling',
  'game.counterNotes.mount360': '360° mount',
  'game.counterNotes.nonTurreted': 'non-turreted',
  'game.counterNotes.qsu': 'Quick Set Up',
  'game.counterNotes.limbered': 'cannot move (limbered)',
  'game.counterNotes.gunSmall': 'small target',
  'game.counterNotes.gunLarge': 'large target',
  'game.counterNotes.gunshield': 'gunshield',
  'game.counterNotes.unknown':
    'a concealed enemy stack: its counters cannot be inspected (SK4 8.3.2)',
  'game.counterNotes.morale': 'morale {morale}',
  /** `drm` is the leader's signed leadership modifier. */
  'game.counterNotes.leadership': '{drm} leadership DRM',
  'game.counterNotes.selfRallies': 'self-rallies',
  'game.counterNotes.brokenMorale': 'broken morale {morale}',
  /** `unit` is the counter it is replaced by. */
  'game.counterNotes.elrReplacement': 'ELR replacement {unit}',
  'game.counterNotes.moraleBroken': 'morale {morale} ({broken} broken)',
  'game.counterNotes.assaultFire': 'Assault Fire (underlined FP)',
  'game.counterNotes.smokeExponent': 'Smoke exponent {smoke}',
  'game.counterNotes.selfRalliesBoxed': 'self-rallies (boxed morale)',
  'game.counterNotes.elrExempt': 'not subject to ELR replacement (underlined morale)',
  'game.counterNotes.reducesTo': 'reduces to {unit}',
  'game.counterNotes.turretFast': 'Fast Turret',
  'game.counterNotes.turretSlow': 'Slow Turret',
  'game.counterNotes.turretRestricted': 'Restricted Slow Turret',
  'game.counterNotes.turretOneMan': 'One Man Turret',
  'game.counterNotes.turretNone': 'non-turreted (bow-mounted MA)',
  'game.counterNotes.sizeVeryLarge': 'very large target (-2 To Hit)',
  'game.counterNotes.sizeLarge': 'large target (-1 To Hit)',
  'game.counterNotes.sizeSmall': 'small target (+1 To Hit)',
  'game.counterNotes.sizeVerySmall': 'very small target (+2 To Hit)',
  'game.counterNotes.groundPressureLow': 'low ground pressure',
  'game.counterNotes.groundPressureHigh': 'high ground pressure',
  'game.counterNotes.tracked': 'Fully Tracked AFV',
  'game.counterNotes.armoredCar': 'Armored Car',
  'game.counterNotes.mp': '{mp} MP',
  'game.counterNotes.mpRed': '{mp} MP (red: Mechanical Reliability DR on each start)',
  'game.counterNotes.mpRedStall':
    '{mp} MP (red: Mechanical Reliability DR on each start, stalls on 11)',
  'game.counterNotes.armor': 'armor front {front} / side {side} / rear {rear}',
  'game.counterNotes.armorTurret':
    'armor front {front} / side {side} / rear {rear} (turret {turretFront} / {turretSide} / {turretRear})',
  /** `gun` is the Main Armament's caliber and barrel ("75L"). */
  'game.counterNotes.mainArmament': '{gun} Main Armament',
  'game.counterNotes.mainArmamentRof': '{gun} Main Armament, ROF {rof}',
  'game.counterNotes.ife': 'IFE {ife} FP',
  /** A vehicle's machine guns and their FP, listed in machineGuns. */
  'game.counterNotes.bmg': 'BMG {fp}',
  'game.counterNotes.bmgFixed': 'BMG {fp} (fixed mount)',
  'game.counterNotes.cmg': 'CMG {fp}',
  'game.counterNotes.aamg': 'AAMG {fp}',
  'game.counterNotes.rmg': 'RMG {fp}',
  /** `clock` is the RMG's direction as a clock hour from the MA. */
  'game.counterNotes.rmgClock': 'RMG {fp} ({clock}:00 from MA)',
  /** `mgs` lists the machine guns, joined by ", ". */
  'game.counterNotes.machineGuns': 'machine guns {mgs}',
  /** `dispenser` is the dispenser's printed name ("sD6"). */
  'game.counterNotes.smokeDispenser': '{dispenser} smoke dispenser',
  'game.counterNotes.openTopped': 'Open-Topped',
  'game.counterNotes.crewMorale': 'crew morale {morale}',
  'game.counterNotes.ce': 'CE +{drm} DRM',

  'game.ccWithdrawal.forced': 'Broken in Melee: must attempt to Withdraw (ASLRB A11.16)',
  /** Close Combat overlay: what a withdrawer keeps; `sw` names the SW, joined by ", ". */
  'game.ccWithdrawal.keeps': 'keeps {sw}',
  'game.ccWithdrawal.keepsNone': 'keeps no SW',
  /** Banner; `dr` is the Original DR, `side` a side's name, `units` the units that may withdraw, joined by ", ". */
  'game.ccWithdrawal.infiltration':
    'Original {dr}: Infiltration (A11.22). {side} may withdraw {units} at once, before any other attack: drag one into the Withdraw zone, then click its Location on the map; or stay.',
  /** Banner; `parts` are the must/mustBroken/ambusher/street fragments, joined by "; ". */
  'game.ccWithdrawal.endOfCc': 'End of the Close Combat: {parts}.',
  /** Fragment of endOfCc; `units` names units, joined by ", ". */
  'game.ccWithdrawal.must':
    '{units} must withdraw now (A11.2): click it in the Withdraw zone, then its Location on the map',
  /** Fragment of endOfCc. */
  'game.ccWithdrawal.mustBroken':
    '{units} must withdraw now (A11.16): click it in the Withdraw zone, then its Location on the map',
  /** Fragment of endOfCc. */
  'game.ccWithdrawal.ambusher': 'the ambusher may withdraw before Melee (A11.41): {units}',
  /** Fragment of endOfCc. */
  'game.ccWithdrawal.street':
    'Street Fighters may return to the Location they came from (A11.8): {units}',
  /** Map mark items on a Location to withdraw into (it becomes CX), joined by " / ". */
  'game.ccWithdrawal.cx': 'CX',
  'game.ccWithdrawal.level': 'level {level}',
  'game.ccWithdrawal.levelCx': 'level {level} CX',
  /** Map mark on a Location to withdraw into; `parts` are cx/level items, joined by " / ". */
  'game.ccWithdrawal.markWithdraw': 'withdraw',
  'game.ccWithdrawal.markWithdrawParts': 'withdraw · {parts}',
  'game.ccWithdrawal.markReturn': 'return',
  'game.ccWithdrawal.markReturnParts': 'return · {parts}',
  /** Pointer over a Location to withdraw into; `who` is the unit, `to` the Location, `why` a why… fragment. */
  'game.ccWithdrawal.hoverWithdraw': 'Withdraw {who} here, {to}: {why}. Click to withdraw.',
  'game.ccWithdrawal.hoverWithdrawCx':
    'Withdraw {who} here, {to} (it becomes CX, A4.72): {why}. Click to withdraw.',
  'game.ccWithdrawal.hoverReturn':
    'Return {who} here, {to}: back to the Location it came from (ASLRB A11.8). Click to return.',
  'game.ccWithdrawal.hoverReturnCx':
    'Return {who} here, {to} (it becomes CX, A4.72): back to the Location it came from (ASLRB A11.8). Click to return.',
  /** Fragments of hoverWithdraw: the kind of withdrawal. */
  'game.ccWithdrawal.whyInfiltration': 'Infiltration (ASLRB A11.22)',
  'game.ccWithdrawal.whyAmbush': 'Ambush Withdrawal (ASLRB A11.41)',
  'game.ccWithdrawal.whyMelee': 'Withdrawal from Melee (ASLRB A11.2, A11.21)',

  /** Setup wheel entry; `was` is the leader's numbers ("8-0"), `now` the Commissar's ("9-0"). */
  'game.commissar.makeAgain': 'Make {was} again',
  'game.commissar.makeAgainHint':
    'Keeps the {was} leader: the {now} Commissar exchange is taken back (ASLRB A25.22)',
  'game.commissar.make': 'Make {now} Commissar',
  'game.commissar.makeHint':
    "The {was} becomes a {now} Commissar when you confirm the setup: first to check, +1 Morale to the Infantry with him, no other leader's DRM there, rallies them with no DM and Replacement on failure (ASLRB A25.22-A25.222)",
  /** `name` is the Commissar's numbers ("9-0"). */
  'game.commissar.selfRally': 'Self-Rally {name} (must)',
  'game.commissar.selfRallyHint':
    'A broken Commissar must always try to Self-Rally, even with another leader: rolled for at the end of your RPh if not taken (ASLRB A25.221); no DM immunity or Replacement for his own roll',
  'game.commissar.rallyAll': 'Rally all (Commissar {name})',
  /** `count` is the number of broken units in his Location. */
  'game.commissar.rallyAllHint': {
    one: 'Must: rolled for at the end of your RPh if not taken. {count} broken unit here, each its own DR, no DM; one failing is Replaced by the next lower unit, else Reduced or eliminated (ASLRB A25.222)',
    other:
      'Must: rolled for at the end of your RPh if not taken. {count} broken units here, each its own DR, no DM; one failing is Replaced by the next lower unit, else Reduced or eliminated (ASLRB A25.222)',
  },
  'game.commissar.dutySelfRally':
    '{name} (Commissar) must Self-Rally: rolled for as your RPh ends if not taken (ASLRB A25.221)',
  'game.commissar.dutyRallyAll': {
    one: '{name} (Commissar) must rally {count} broken unit of his Location ("Rally all"): rolled for as your RPh ends if not taken, no DM (ASLRB A25.222)',
    other:
      '{name} (Commissar) must rally {count} broken units of his Location ("Rally all"): rolled for as your RPh ends if not taken, no DM (ASLRB A25.222)',
  },
  'game.commissar.card':
    'Commissar: checks first; no Leader Loss check for him, his loss checks all here; +1 Morale to the Infantry with him; no other leader’s DRM to morale here; must rally them (ASLRB A25.221, A25.222)',
  'game.commissar.cardMorale': 'Morale {morale} (+1 Commissar: {name} in this Location)',

  /** Wheel entries of a moving stack. */
  'game.grenades.smoke': 'Smoke…',
  'game.grenades.wp': 'WP…',
  /** `unit` throws next; `need` is the dr that places the grenade. */
  'game.grenades.smokeBy': 'Smoke… · {unit} dr ≤ {need}',
  'game.grenades.wpBy': 'WP… · {unit} dr ≤ {need}',
  'game.grenades.allPlanned':
    'Every unit that may throw has a throw planned: THROW on the map rolls them',
  'game.grenades.triedEvery': 'Smoke already attempted by every unit this MPh',
  'game.grenades.triedThis': 'Smoke already attempted by this unit this MPh',
  /** A grenade entry's hint when throws are already planned; `hint` is the entry's own hint. */
  'game.grenades.adding': 'Adds a throw to the {count} planned: {hint}',
  /** The thrower, in the hints below (`who`). */
  'game.grenades.throwsSmoke': '{unit} throws (Smoke exponent {exponent})',
  'game.grenades.throwsWp': '{unit} throws (WP exponent {exponent})',
  'game.grenades.grenades': 'Grenades',
  /** Starter Kit hint; `who` is a throwsSmoke text or "Grenades". */
  'game.grenades.skHint':
    '{who}: 1 MF into this hex or 2 MF next to it, spent by the whole moving stack, which may then be fired on. Then click an amber hex',
  'game.grenades.skHintMore':
    '{who}: 1 MF into this hex or 2 MF next to it, spent by the whole moving stack, which may then be fired on. Then click an amber hex; other units may throw for the same MF (ASLRB A4.2)',
  'game.grenades.smokeHint':
    "{who}: 1 MF into the stack's own Location, 2 MF into any other of this hex or the next, spent by the whole moving stack, which may then be fired on; a +2 SMOKE counter, two levels high (ASLRB A24.1, A24.4). Then click an amber hex",
  'game.grenades.smokeHintMore':
    "{who}: 1 MF into the stack's own Location, 2 MF into any other of this hex or the next, spent by the whole moving stack, which may then be fired on; a +2 SMOKE counter, two levels high (ASLRB A24.1, A24.4). Then click an amber hex; other units may throw for the same MF (ASLRB A4.2)",
  'game.grenades.wpHint':
    "{who}: 1 MF into the stack's own Location, 2 MF into any other of this hex or the next, spent by the whole moving stack, which may then be fired on; a +1 WP counter, four levels high; every unit in that Location, friend or foe, takes a NMC with its TEM as a negative DRM (ASLRB A24.3, A24.31). Then click an amber hex",
  'game.grenades.wpHintMore':
    "{who}: 1 MF into the stack's own Location, 2 MF into any other of this hex or the next, spent by the whole moving stack, which may then be fired on; a +1 WP counter, four levels high; every unit in that Location, friend or foe, takes a NMC with its TEM as a negative DRM (ASLRB A24.3, A24.31). Then click an amber hex; other units may throw for the same MF (ASLRB A4.2)",
  /** A declared throw on the map: the unit, the Location, the dr that places it. */
  'game.grenades.throwSmoke': '{unit} → {loc} Smoke dr ≤ {need}',
  'game.grenades.throwWp': '{unit} → {loc} WP dr ≤ {need}',

  /** When a stack was last seen; `side` is the side whose Player Turn it was, `phase` the phase's short name. */
  'game.lastSeen.when': 'Turn {turn}, {side} {phase}',
  /** The stack card's line for a stack this seat may not inspect. */
  'game.lastSeen.uninspected':
    'Out of the LOS of your Good Order ground units: not inspectable (A12.16)',

  'game.cz58Entries.stackHere':
    'A ⅝" Dummy stack takes no other "?" and no unit beneath it in its Location: this hex has a "?" stack already (ASLRB A12.11)',
  /** `total` is the number of "?" the OB gives. */
  'game.cz58Entries.notEnough':
    'Not enough "?" left: the OB gives {total}, and a Dummy stack needs two (A12.1 footnote 18)',
  /** Setup wheel entry; `left` of `total` "?" are left. */
  'game.cz58Entries.addVehicle':
    'Add a ⅝" Dummy stack (2 "?") as a vehicle ({left} of {total} "?" left)',
  'game.cz58Entries.addGun':
    'Add a ⅝" Dummy stack (2 "?") as an Emplaced Gun ({left} of {total} "?" left)',
  'game.cz58Entries.addVehicleHint':
    'Two 5/8" "?" with nothing beneath, claiming to be a vehicle: it reads to the enemy as a concealed vehicle would: a 5/8" "?" with a Covered Arc (ASLRB A12.11, A12.2); the claim is never shown',
  'game.cz58Entries.addGunHint':
    'Two 5/8" "?" with nothing beneath, claiming to be an Emplaced Gun: it reads to the enemy as a concealed Emplaced Gun would, without Emplacement TEM: a 5/8" "?" with a Covered Arc (ASLRB A12.11, A12.2); the claim is never shown',
  'game.cz58Entries.face': '⅝" Dummy stack: face toward…',
  /** `arc` names the Covered Arc's hexspine. */
  'game.cz58Entries.faceHint':
    'Covered Arc: {arc} · pick a hexspine on the map (Q&A to ASLRB A2.9, A12.3 & C3.2)',
  'game.cz58Entries.claimVehicle': '⅝" Dummy stack: claim to be a vehicle instead',
  'game.cz58Entries.claimGun': '⅝" Dummy stack: claim to be an Emplaced Gun instead',
  'game.cz58Entries.claimVehicleHint':
    'It claims to be an Emplaced Gun now; it reads to the enemy as a concealed vehicle would: a 5/8" "?" with a Covered Arc (ASLRB A12.11, A12.2). Only you know the claim',
  'game.cz58Entries.claimGunHint':
    'It claims to be a vehicle now; it reads to the enemy as a concealed Emplaced Gun would, without Emplacement TEM: a 5/8" "?" with a Covered Arc (ASLRB A12.11, A12.2). Only you know the claim',
  'game.cz58Entries.more': 'Add a ⅝" "?" to the Dummy stack ({left} of {total} "?" left)',
  'game.cz58Entries.noneLeft': 'No "?" left: the OB gives {total}',
  'game.cz58Entries.moreHint':
    'A taller stack: the enemy sees its height, never what is beneath (ASLRB A12.11)',
  'game.cz58Entries.less': 'Take a ⅝" "?" back',
  'game.cz58Entries.lessBoth': 'A lone "?" may not stand alone: both go back (A12.1 footnote 18)',
  'game.cz58Entries.lessOne': 'One "?" back to the tray',
  'game.cz58Entries.makeSmall': 'Make this "?" ½"',
  'game.cz58Entries.makeBig': 'Make this "?" ⅝"',
  'game.cz58Entries.bigByItself':
    'This "?" is ⅝" by itself: the stack holds a Gun or a vehicle, whose Covered Arc it shows (ASLRB A12.2)',
  'game.cz58Entries.backToSmall': 'Back to a ½" "?"',
  'game.cz58Entries.makeBigHint':
    'An OB "?" may be a ⅝" counter instead (ASLRB A12.2): the enemy sees a ⅝" "?" with a Covered Arc, as over a Gun or a vehicle; face it on the map',
  'game.cz58Entries.bigFace': '⅝" "?": face toward…',
  'game.cz58Entries.bigFaceHint':
    'Covered Arc: {arc} · pick a hexspine on the map; a ⅝" "?" shows one whatever is beneath (ASLRB A12.2; Q&A to A2.9, A12.3 & C3.2)',
  /** Hexspine directions, abbreviated, in the "?" notes below. */
  'game.cz58Entries.ne': 'NE',
  'game.cz58Entries.e': 'E',
  'game.cz58Entries.se': 'SE',
  'game.cz58Entries.sw': 'SW',
  'game.cz58Entries.w': 'W',
  'game.cz58Entries.nw': 'NW',
  /** Note on a 5/8" "?" stack; `arc` is a hexspine direction. */
  'game.cz58Entries.bigArc': '⅝", Covered Arc {arc}',
  /** The owner's note on his own 5/8" Dummy stack; `arc` is a hexspine direction. */
  'game.cz58Entries.ownVehicle':
    '⅝" Dummy stack claiming to be a vehicle, Covered Arc {arc} (only you know the claim)',
  'game.cz58Entries.ownGun':
    '⅝" Dummy stack claiming to be an Emplaced Gun, Covered Arc {arc} (only you know the claim)',
  'game.cz58Entries.concealNone': 'Conceal (none left)',
  'game.cz58Entries.conceal': 'Conceal ({left} of {total} "?" left)',
  'game.cz58Entries.noneToPlace': 'No "?" to place: this side\'s OB gives none (ASLRB A12.12)',
  'game.cz58Entries.skNoneToPlace': 'No "?" counters: this side\'s OB gives none',
  'game.cz58Entries.noneLeftRule': 'No "?" left: the OB gives {total} (ASLRB A12.12)',
  'game.cz58Entries.skNoneLeft': 'No "?" counters left: the OB gives {total}',
  'game.cz58Entries.skNotTerrain':
    'Not Concealment Terrain (SK4 8.3): an OB "?" counter may only be placed in jungle, palm trees, kunai, bamboo, huts or buildings',
  'game.cz58Entries.skCovers':
    'One concealment counter covers this whole stack; units no enemy can see are concealed anyway once both sides have set up',
  'game.cz58Entries.notTerrain':
    'Not terrain listed in red on the Terrain Chart: no OB "?" may be placed there (ASLRB A12.12); for a vehicle a woods-road or orchard-road hex counts (A12.2)',
  'game.cz58Entries.coversVehicle':
    'One OB "?" covers this whole stack: a ⅝" "?" with the vehicle\'s VCA, its BU/CE status and TCA its own secret (ASLRB A12.12, A12.2)',
  'game.cz58Entries.covers': 'One OB "?" covers this whole stack (ASLRB A12.12)',

  'game.searchEntries.search': 'Search… · 1 MF',
  /** `drm` is the signed drm, `parts` its causes joined by ", ", `n` the Accessible hexes, `own` the stack's hex. */
  'game.searchEntries.searchHint':
    'drm {drm} ({parts}). The Final dr is the number of the {n} Accessible hexes you choose NOT to search; {own} itself is always searched. The move ends here and the stack is TI until the Player Turn ends (ASLRB A12.152)',
  'game.searchEntries.searchHintNoDrm':
    'drm none. The Final dr is the number of the {n} Accessible hexes you choose NOT to search; {own} itself is always searched. The move ends here and the stack is TI until the Player Turn ends (ASLRB A12.152)',
  /** Map handle that confirms a Search. */
  'game.searchEntries.confirm': { one: '✓ Search {count} hex', other: '✓ Search {count} hexes' },
  'game.searchEntries.leaveOutTitle':
    'Search dr {dr} · leave out {leaveOut} · chosen {chosen}/{leaveOut}',
  /** `ranges` lists each hex not Controlled with its range, joined by ", ". */
  'game.searchEntries.mopUpHintOpen':
    'Not Controlled: {ranges} (each within 2 hexes). The unit becomes TI (no fire, move or advance this Player Turn); hidden units in the building are placed beneath "?", Dummies removed; secured if no "?" is left: Control of every Location, broken units surrender (ASLRB A12.153)',
  'game.searchEntries.mopUpHintControlled':
    'Every ground Location is Controlled. The unit becomes TI (no fire, move or advance this Player Turn); hidden units in the building are placed beneath "?", Dummies removed; secured if no "?" is left: Control of every Location, broken units surrender (ASLRB A12.153)',
  'game.searchEntries.mopUpWith': 'Mop Up with…',
  /** `why` is the rules' reason, `base` a mopUpHint text. */
  'game.searchEntries.mopUpWithHint':
    '{why}. Add other MMC in the building on the map until every ground Location you do not Control is within two hexes of one of them. {base}',
  /** `building` names a building by its first and last hexes. */
  'game.searchEntries.mopUp': 'Mop Up {building} · TI',
  'game.searchEntries.noUnit': 'No unit chosen',
  /** `unit` is the surrendering unit's counter id. */
  'game.searchEntries.guard':
    'Make this unit the Guard of the surrendering {unit} (ASLRB A12.153 "units of the ATTACKER\'s choice inside that building", A20.5)',
  'game.searchEntries.guardFirst':
    'Most Guard room left. Make this unit the Guard of the surrendering {unit} (ASLRB A12.153 "units of the ATTACKER\'s choice inside that building", A20.5)',
  'game.searchEntries.guardUnknown':
    'Make this unit the Guard of the surrendering unit (ASLRB A12.153 "units of the ATTACKER\'s choice inside that building", A20.5)',
  'game.searchEntries.guardFirstUnknown':
    'Most Guard room left. Make this unit the Guard of the surrendering unit (ASLRB A12.153 "units of the ATTACKER\'s choice inside that building", A20.5)',
  /** Chips on a searched hex, in capitals. */
  'game.searchEntries.nothingFound': 'NOTHING FOUND',
  /** `units` names the units shown, joined by ", ". */
  'game.searchEntries.shown': '{units} SHOWN',
  'game.searchEntries.dummiesRemoved': 'DUMMIES REMOVED',
  'game.searchEntries.minefield': 'MINEFIELD',
  'game.searchEntries.dummyMinefield': 'DUMMY MINEFIELD',
  'game.searchEntries.fortified': 'FORTIFIED',
  'game.searchEntries.secured': 'SECURED',
  'game.searchEntries.notSecured': 'NOT SECURED: A "?" REMAINS',
  'game.searchEntries.hiddenPlaced': 'HIDDEN UNITS BENEATH "?"',

  'game.locationTasks.blaze': 'A Blaze cannot be extinguished (ASLRB B25.7)',
  'game.locationTasks.flameBeforeMove': 'A Flame is fought before any stack moves (ASLRB B24.72)',
  'game.locationTasks.flameNeedsMmc':
    'Needs an unpinned Good Order MMC here that has not moved or fired this Player Turn (ASLRB B24.72)',
  /** Wheel entry; `where` is " (level 1)" for an upper level Location, else empty. */
  'game.locationTasks.fightFire': 'Fight the fire…{where}',
  'game.locationTasks.fightFireHint':
    'One Clearance DR for every unit joining: ≤ 2 puts the Flame out, 3–6 Hampers it this Player Turn; the units are TI (ASLRB B24.72)',
  'game.locationTasks.minesBeforeMove':
    'Minefield Clearance is declared before any stack moves (or by entering it with all MF: click the hex while moving) (ASLRB B24.74)',
  'game.locationTasks.minesOwnMph': 'Minefields are cleared in your own MPh (ASLRB B24.74)',
  'game.locationTasks.rubbleOwnMph': 'Rubble is cleared in your own MPh (ASLRB B24.71)',
  'game.locationTasks.clearanceBeforeMove':
    'Clearance is declared before any stack moves (ASLRB B24.73, B24.76)',
  'game.locationTasks.notYourPhase': 'Not your Clearance phase',
  'game.locationTasks.clearanceNeedsMmc':
    'Needs an unpinned Good Order MMC here that has not moved or fired this Player Turn (ASLRB B24.7)',
  'game.locationTasks.clearWire': 'Clear the Wire…',
  'game.locationTasks.clearRubble': 'Clear the rubble (Trail Break)…',
  'game.locationTasks.clearMines': 'Clear the minefield (Trail Break)…',
  /** `where` is " (level 1)" for an upper level Location, else empty. */
  'game.locationTasks.clearSetDc': 'Clear the Set DC{where}…',
  /** `hexsides` names the roadblock's hexside by its two hexes ("K5–K6"). */
  'game.locationTasks.removeRoadblock': 'Remove the roadblock ({hexsides})…',
  /** `loc` names the Location. */
  'game.locationTasks.setDcHint':
    'Set DC Clearance in {loc}: unpinned Good Order Infantry here that has not moved or fired this Player Turn; Final DR ≤ 2 at the end of the CCPh removes it (-1 per hero taking part); every unit ticked is TI for the Player Turn (A4.8); either side may clear a Set DC it knows of (ASLRB B24.75, A23.72)',
  'game.locationTasks.minesHint':
    'No MF, so no First Fire; TI; Final DR ≤ 2 at the end of the CCPh places a Trail Break across two hexsides you choose; an Original 12 (11–12 Inexperienced) Casualty Reduces the clearers (ASLRB B24.74)',
  'game.locationTasks.rubbleHint':
    'Spends all MF in the hex as Hazardous Movement (-2 to attacks on them, no FFMO/FFNAM); Final DR ≤ 2 at the end of the CCPh places a Trail Break across two hexsides you choose (ASLRB B24.71)',
  /** `rule` is the Clearance's rule reference ("B24.73"). */
  'game.locationTasks.clearanceHint':
    'Final DR ≤ 2 at the end of the CCPh; every unit ticked is TI for the Player Turn (A4.8) (ASLRB {rule})',
  'game.locationTasks.roadblockHint':
    'Final DR ≤ 2 at the end of the CCPh; every unit ticked is TI for the Player Turn (A4.8); Hazardous Movement: -2 to attacks on them, no FFMO/FFNAM (A4.62) (ASLRB {rule})',

  /** Ending the RPh with Commissar rallies owed; `count` broken Commissars. */
  'game.endPhaseGuard.commissarSelfRally': {
    one: '{count} broken Commissar must Self-Rally (ASLRB A25.221). It is not optional: ending the Rally Phase rolls for him now.',
    other:
      '{count} broken Commissars must Self-Rally (ASLRB A25.221). It is not optional: ending the Rally Phase rolls for them now.',
  },
  'game.endPhaseGuard.commissarRallyAll': {
    one: 'A Commissar must rally {count} broken unit of his Location ("Rally all", ASLRB A25.222). It is not optional: ending the Rally Phase rolls for it now, with no DM; one that fails is Replaced, Reduced or eliminated.',
    other:
      'A Commissar must rally {count} broken units of his Location ("Rally all", ASLRB A25.222). It is not optional: ending the Rally Phase rolls for them now, with no DM; one that fails is Replaced, Reduced or eliminated.',
  },
  'game.endPhaseGuard.notRallied': {
    one: '{count} broken unit has not attempted to rally this turn. A rally attempt is optional (SK1 3.1), but a unit that stays broken cannot fire, move or advance and must rout away from the enemy.',
    other:
      '{count} broken units have not attempted to rally this turn. A rally attempt is optional (SK1 3.1), but a unit that stays broken cannot fire, move or advance and must rout away from the enemy.',
  },
  'game.endPhaseGuard.keepDm': {
    one: "{count} broken unit keeps its DM counter. Out of woods and buildings a broken unit may keep DM (SK1 3.1 g), so it may still rout in this turn's Rout Phase, but its next rally attempt is at +4. To take it off, right-click the unit's hex and choose \"Remove DM\" (also on the unit's own menu in the stack).",
    other:
      '{count} broken units keep their DM counter. Out of woods and buildings a broken unit may keep DM (SK1 3.1 g), so it may still rout in this turn\'s Rout Phase, but its next rally attempt is at +4. To take it off, right-click the hex of any of them and choose "Remove DM" (also on the unit\'s own menu in the stack).',
  },
  'game.endPhaseGuard.endRphRoll': 'End the Rally Phase and roll for them?',
  'game.endPhaseGuard.endRph': 'End the Rally Phase anyway?',
  'game.endPhaseGuard.commissarTitle': 'A Commissar must rally',
  'game.endPhaseGuard.rallyDmTitle': 'Broken units could still rally, and some keep DM',
  'game.endPhaseGuard.rallyTitle': 'Broken units could still rally',
  'game.endPhaseGuard.dmTitle': {
    one: 'Broken unit keeps its DM',
    other: 'Broken units keep their DM',
  },
  'game.endPhaseGuard.offBoardMph': {
    one: '{count} reinforcement is still off board. It can still enter in the Advance Phase, but only one hex deep, and any unit that has not entered by the end of this turn is eliminated (SK1 3.3).',
    other:
      '{count} reinforcements are still off board. They can still enter in the Advance Phase, but only one hex deep, and any unit that has not entered by the end of this turn is eliminated (SK1 3.3).',
  },
  'game.endPhaseGuard.notMoved': {
    one: '{count} unit on the map has not moved.',
    other: '{count} units on the map have not moved.',
  },
  'game.endPhaseGuard.motion': {
    one: '{count} vehicle in Motion must spend MP this phase, if only to stop (SK4 3.3.2).',
    other: '{count} vehicles in Motion must spend MP this phase, if only to stop (SK4 3.3.2).',
  },
  'game.endPhaseGuard.endMph': 'End the Movement Phase anyway?',
  'game.endPhaseGuard.notEnteredTitle': 'Reinforcements have not entered',
  'game.endPhaseGuard.notMovedTitle': 'Units have not moved',
  'game.endPhaseGuard.oppTitle': 'Opportunity Firers have not fired',
  'game.endPhaseGuard.oppNotFired': {
    one: '{count} unit or weapon designated for Opportunity Fire has not fired. They lose the chance: every Bounding Fire counter comes off at the end of the AFPh (ASLRB A3.5, A7.25).',
    other:
      '{count} units or weapons designated for Opportunity Fire have not fired. They lose the chance: every Bounding Fire counter comes off at the end of the AFPh (ASLRB A3.5, A7.25).',
  },
  'game.endPhaseGuard.endAfph': 'End the Advancing Fire Phase anyway?',
  'game.endPhaseGuard.eliminatedTitle': 'Reinforcements will be eliminated',
  'game.endPhaseGuard.offBoardAph': {
    one: '{count} reinforcement is still off board. This is the last phase in which it can enter: a unit that has not entered by the end of the Advance Phase of its turn of entry is eliminated (SK1 3.3).',
    other:
      '{count} reinforcements are still off board. This is the last phase in which they can enter: a unit that has not entered by the end of the Advance Phase of its turn of entry is eliminated (SK1 3.3).',
  },
  'game.endPhaseGuard.endAphLose': 'End the Advance Phase and lose them?',
  'game.endPhaseGuard.noAdvanceTitle': 'No unit has advanced',
  'game.endPhaseGuard.couldAdvance': {
    one: '{count} unit could still advance one hex (SK1 3.7), and none has advanced this phase. Advancing is optional, but it is the only way into Close Combat this turn.',
    other:
      '{count} units could still advance one hex (SK1 3.7), and none has advanced this phase. Advancing is optional, but it is the only way into Close Combat this turn.',
  },
  'game.endPhaseGuard.endAphNoAdvance': 'End the Advance Phase without advancing?',

  /** Why an order is refused or a game cannot load; `error` is the underlying error's message. */
  'game.session.restoreFailed': 'Could not restore the saved game: {error}',
  'game.session.replayFailed': 'The recorded game does not replay under the current rules: {error}',
  'game.session.noDecision': 'No decision pending',
  'game.session.engineError': 'Engine error: {error}',
  'game.session.watching': 'You are watching this match',
  'game.session.over': 'The game is over',
  'game.session.waiting': 'Waiting for the other player',
  'game.session.loading': 'The position is still loading',
  'game.session.noView': 'This match has no view for you.',

  /** Game log: a modifier chip when there is none. */
  'game.logEntries.noModifiers': 'no modifiers',
  /** Game log, expanded entry: the label of a row, by the kind of line it holds. */
  'game.logEntries.rowAfter': 'After',
  'game.logEntries.rowCheck': 'Check',
  'game.logEntries.rowMove': 'Move',
  'game.logEntries.rowThen': 'Then',
  'game.logEntries.rowCc': 'CC',
  'game.logEntries.rowEnd': 'End',
  'game.logEntries.rowNotes': 'Notes',
  /** Tooltip on an expanded log entry's title. */
  'game.logEntries.collapse': 'Collapse',
  /** Game log: a phase's heading. */
  'game.logEntries.turn': 'Turn {turn}',
  /** Tooltips on a log entry. */
  'game.logEntries.showModifiersLos': 'Show every modifier, and the LOS on the map',
  'game.logEntries.showModifiers': 'Show every modifier',
  'game.logEntries.hideLos': 'Hide the LOS',
  'game.logEntries.showShotLos': "Show this shot's LOS on the map",
  'game.logEntries.showInterdictionLos': 'Show the Interdiction LOS on the map',

  'game.fireSelection.leaderFinal': 'A leader marked Final Fire cannot use a SW (SK1 4.0)',
  'game.fireSelection.offboardNoFire':
    'Units offboard may not fire: they may do nothing but move, in the MPh, until they enter the map (SK4 3.3)',
  'game.fireSelection.notAdjacent':
    'Not next to the fire group: each firing hex must be adjacent to another with a squad, HS or crew in it (SK1 3.2). Add a stack in between first',

  /** A hero counter as the wheel names it; `numbers` are its FP, range and morale ("1-4-9"). */
  'game.heatOfBattle.hero': 'hero {numbers}',
  'game.heatOfBattle.woundedHero': 'wounded hero {numbers}',
  'game.heatOfBattle.hardenFanatic': 'Battle Harden: Fanatic (A15.3, A10.8)',
  /** `from` and `to` are counters ("8-1 → 9-1"). */
  'game.heatOfBattle.harden': 'Battle Harden: {from} → {to} (A15.3)',
  'game.heatOfBattle.fanaticHint':
    'It becomes Fanatic (Morale +1, ASLRB A10.8) and, if broken or pinned, rallies; no loftier status by another Battle Hardening (A15.3)',
  'game.heatOfBattle.exchanged':
    'It is exchanged for an unbroken, unpinned {to} of the same size, keeping its fire and move status (A15.3)',
  'game.heatOfBattle.exchangedLeader':
    'It is exchanged for an unbroken, unpinned {to}, keeping its fire and move status (A15.3)',
  'game.heatOfBattle.refuse': 'Refuse Battle Hardening (A15.3)',
  'game.heatOfBattle.refuseHint':
    'Battle Hardening can be refused: the unit stays as it is (ASLRB A15.3)',
  'game.heatOfBattle.hardenMark': 'Battle Harden? · wheel',
  /** `leader` is the leader's numbers ("8-1"), `drm` his signed leadership DRM. */
  'game.heatOfBattle.directed': 'Directed by the heroic {leader}: {drm} (A7.531)',
  'game.heatOfBattle.directedHint':
    'His leadership DRM directs the Fire Group in his Location; then his heroic -1 does not apply (ASLRB A15.21, A7.531)',
  'game.heatOfBattle.heroic': 'Heroic {leader}: -1 (A15.24)',
  'game.heatOfBattle.heroicHint':
    'He fires his inherent FP in the attack and gives it -1 for the hero, wherever the Fire Group is; no leadership DRM then (ASLRB A15.21, A15.24)',
  /** Wheel entry; `carrier` is a MMC, `wounded` the wounded leader. */
  'game.heatOfBattle.carried': 'Be carried by the {carrier} (5 PP, A17.2)',
  'game.heatOfBattle.carriedWho': '{wounded}: be carried by the {carrier} (5 PP, A17.2)',
  'game.heatOfBattle.carriedHint':
    'The {carrier} carries him for five PP: they move as one stack on its MF, its portage five PP more (a MF less for each PP over its IPC); his 2 MF leader bonus still applies (ASLRB A17.2, A4.42)',
  'game.heatOfBattle.berserkLine':
    'Berserk: Morale 10, 8 MF; charges at the start of its MPh (A15.4)',
  'game.heatOfBattle.heroLine': 'Hero: -1 to any attack he is part of (A15.24)',
  'game.heatOfBattle.heroicLine':
    'Hero: -1 to any attack he is part of (A15.24); he directs with his leadership or fires with his heroic DRM, never both (A15.21)',
  'game.heatOfBattle.carriedLine': 'carried by the {carrier} (A17.2)',
  /** `wounded` names the wounded men carried, joined by ", ". */
  'game.heatOfBattle.carryingLine': 'carrying the wounded {wounded}: 5 PP (A17.2)',
  'game.heatOfBattle.leadership': 'Leadership {leader} (A15.21)',
  'game.heatOfBattle.chipHeroicHint':
    'His heroic -1 applies to this attack instead of his leadership DRM (ASLRB A15.21, A15.24). Click for his leadership instead',
  'game.heatOfBattle.chipLeadershipHint':
    'His leadership DRM applies to this attack. Click to use his heroic -1 instead: a heroic leader may not combine the two (ASLRB A15.21, A15.24)',

  /** A unit that may receive a surrender; `used` of `capacity` US# of Guard capacity; `units` names them, joined by ", ". */
  'game.prisoners.takes':
    '{guard}: Takes {units} prisoner; Guard capacity {used} of {capacity} US# (A20.51)',
  'game.prisoners.noRoom':
    '{guard}: No room for any of them; Guard capacity {used} of {capacity} US# (A20.51)',
  /** `text` is a takes text. */
  'game.prisoners.clickAccept': '{text}. Click to accept the surrender (A20.21).',
  /** Stands for the enemy side's name when the scenario gives none. */
  'game.prisoners.enemy': 'enemy',
  'game.prisoners.refuse': 'Refuse: No Quarter (A20.3)',
  /** `enemy` is the enemy side's name. */
  'game.prisoners.refuseHint':
    'The stack is eliminated, and {enemy} units will never surrender to you again by the RtPh method, even if Disrupted (A20.3)',
  'game.prisoners.free': 'Free as Unarmed: {unit}',
  'game.prisoners.freeHint':
    'No Guard has room for it: it is freed as an Unarmed unit in its Location (A20.21, A20.51)',
  /** Wheel entry; `room` is the Guard's room left, in US#. */
  'game.prisoners.guard': 'Guard: {guard} · room {room} US#',
  'game.prisoners.guardAsNow': 'Guard: {guard} (as now) · room {room} US#',
  'game.prisoners.guardHint':
    "{guard} guards {units}: the captor's choice among the units able to (ASLRB A20.5)",
  'game.prisoners.rearm': 'Rearm as {as}',
  'game.prisoners.rearmAsNow': 'Rearm as {as} (as now)',
  'game.prisoners.rearmHint':
    "A Green or Conscript squad/HS of its size and nationality, the owner's choice (ASLRB A20.551)",
  /** `prisoners` names them, joined by ", ". */
  'game.prisoners.transfer': 'Transfer {prisoners} to {to}',
  'game.prisoners.transferHint':
    'Above another unit in the Location, as a SW is (A20.5, A4.431); it costs neither unit its RPh/APh action',
  'game.prisoners.abandon': 'Abandon {prisoners}',
  'game.prisoners.abandonHint':
    'Still a prisoner while an enemy unit is in its Location, still protected by No Quarter and Massacre (A20.5, A20.53)',
  'game.prisoners.combine': 'Combine two prisoner HS into an Unarmed squad',
  'game.prisoners.automatic': 'Automatic (A20.51)',
  'game.prisoners.split': 'Split {squad} into two HS',
  'game.prisoners.deploy': 'Deploy {guard} (Guard: automatic)',
  'game.prisoners.deployHint':
    'An unbroken Guard squad Deploys into HS at any time, no NTC (A20.5); the prisoners stay above the first HS while it has room',
  'game.prisoners.massacre': 'Massacre prisoners (A20.4) by {unit}: {prisoners}',
  'game.prisoners.massacreHint':
    '{unit} eliminates them as its SW use; {enemy} ELR +1, No Quarter against you (A20.4, A20.3)',
  'game.prisoners.massacreTitle': 'Massacre prisoners?',
  'game.prisoners.massacreEliminates':
    '{unit} eliminates {prisoners} (ASLRB A20.4), as its SW use this phase.',
  'game.prisoners.massacreElr':
    "Every {enemy} unit's ELR rises by one for the rest of the scenario (at most 6).",
  'game.prisoners.massacreNoQuarter':
    'No Quarter: {enemy} units will never surrender to you by the RtPh method, even if Disrupted (A20.3).',
  /** `side` is the prisoner's side's name. */
  'game.prisoners.guarded': '{side} prisoner, guarded by {guard} (A20.5)',
  'game.prisoners.abandoned': '{side} prisoner, abandoned (A20.53)',
  'game.prisoners.unarmed':
    'Unarmed: (1) in CC only; Inexperienced; never broken, a failed MC is Casualty Reduction (A20.5, A20.54, A19.3)',
  'game.prisoners.was': 'Was a {unit}',
  'game.prisoners.escaping': 'Escaping this CCPh (A20.55)',
  /** A Guard's line; `us` is its prisoners' US#, `capacity` its own US# times five. */
  'game.prisoners.guardLine': 'Guard of {prisoners}: {us} of {capacity} US# (A20.51)',
  'game.prisoners.guardLineOver':
    'Guard of {prisoners}: {us} of {capacity} US# (A20.51); over its own US#: CC only, no SW (A20.52)',
  /** HUD badge tooltip; `side` invoked No Quarter, `enemy` is the other side. */
  'game.prisoners.noQuarter':
    '{side}: No Quarter (ASLRB A20.3): {enemy} units never surrender to them by the RtPh method',
  'game.prisoners.noQuarterMassacre':
    '{side}: No Quarter (ASLRB A20.3): {enemy} units never surrender to them by the RtPh method; after a Massacre, {enemy} ELR +1 (A20.4)',
  'game.prisoners.chooseGuardMark': 'choose the Guard · wheel',
  'game.prisoners.rearmMark': 'rearm as · wheel',

  /** A thrower's MOL Check need (A22.611); `notes` are its drm, joined by ", ". */
  'game.molotov.need': 'MOL Check dr ≤ {need}',
  'game.molotov.needNotes': 'MOL Check dr ≤ {need} ({notes})',
  'game.molotov.roleWithOwnFp': 'his own FP fires with it',
  'game.molotov.roleOwnFpLeftOut': 'the MOL alone, his own FP left out (ASLRB A7.353)',
  'game.molotov.roleAlone': 'the MOL alone (ASLRB A22.611)',
  /** `need` is a need text, `role` one of the role texts. */
  'game.molotov.throws':
    '{name} throws: {need}; passed, +4 FP after all modification (ASLRB A22.611); {role}; a coloured dr 1 sets a Flame in the target Location, a coloured 6 breaks the thrower, voids his FP and the MOL and sets a Flame in his own (ASLRB A22.6111)',
  'game.molotov.throwsAfv':
    "{name} throws: {need}; passed, the attack's DR is the MOL To Kill DR (ASLRB A22.612); {role}; a coloured dr 1 sets a Flame in the target Location, a coloured 6 breaks the thrower, voids his FP and the MOL and sets a Flame in his own (ASLRB A22.6111)",
  /** A Target Facing, as the To Kill lines name it. */
  'game.molotov.front': 'front',
  'game.molotov.side': 'side',
  'game.molotov.rear': 'rear',
  /** `why` says why a shot from the AFV's own hex hits the rear. */
  'game.molotov.tkSameHex': 'Final TK# {tk} ({why})',
  'game.molotov.tkFacing': 'Final TK# {tk} vs its {facing} Target Facing from this hex',
  'game.molotov.tkFacings':
    'Final TK# {tk} vs its {hullFacing} (hull) or {turretFacing} (turret) Target Facing from this hex',
  'game.molotov.tkHullTurret':
    'Final TK# {hull} on a hull hit (its {hullFacing} Target Facing), {turret} on a turret hit (its {turretFacing}); hull or turret from the DR (ASLRB C3.9)',
  'game.molotov.ownHexRear': 'from its own hex a rear hit, ASLRB A22.612',
  'game.molotov.noThrower':
    'No unit of the Fire Group can throw a MOL: a MOL is an inherent SW of a Personnel unit (ASLRB A22.61)',
  /** `why` is the engine's refusal. */
  'game.molotov.unitWhy': '{unit}: {why}',
  /** `throwers` lists each thrower's need, joined by ", ". */
  'game.molotov.chooseThrower':
    'Choose the thrower on the map: {throwers} (ASLRB A22.611); a coloured dr 1 sets a Flame in the target Location, a coloured 6 breaks the thrower, voids his FP and the MOL and sets a Flame in his own (ASLRB A22.6111)',
  'game.molotov.throwerNeed': '{unit} dr ≤ {need}',
  'game.molotov.fire': 'Fire with a MOL',
  /** `entries` names the wheel entries to use, each quoted, joined by " or ". */
  'game.molotov.onlyAfvs':
    'Only AFVs are seen there: a MOL attacks an AFV by predesignating it, {entries} (ASLRB A22.612); the IFT attack of "Fire with a MOL" is against non-armored units (A22.611)',
  'game.molotov.molAt': 'MOL at {vehicle}',
  'game.molotov.molAtConcealed': 'MOL at the 5/8" "?" (an AFV, if one is there)',
  'game.molotov.concealedHint':
    'Predesignate the concealed AFV that may be beneath: the attack\'s DR is a MOL To Kill DR on TK {tk} (+2 Open-Topped or +1 CE, -2 moving, +1 vs its rear Target Facing, +1 from higher; ASLRB A22.612, C7.21, C7.22); a vehicle there loses its "?"; a Dummy stack is removed.',
  'game.molotov.afvHint': 'MOL To Kill on TK {tk} (ASLRB A22.612).',
  /** `final` is a Final TK# text, `mods` its modifiers, joined by ", ". */
  'game.molotov.afvHintFinal':
    "{final}: TK {tk}; the attack's DR below it makes a burning wreck, equal eliminates (ASLRB A22.612, C7.5); otherwise its Vulnerable crew takes the Small Arms FP + 4 on the same DR, and the rest of the Location the Small Arms FP.",
  'game.molotov.afvHintFinalMods':
    "{final}: TK {tk}, {mods}; the attack's DR below it makes a burning wreck, equal eliminates (ASLRB A22.612, C7.5); otherwise its Vulnerable crew takes the Small Arms FP + 4 on the same DR, and the rest of the Location the Small Arms FP.",
  /** Map handle of a thrower. */
  'game.molotov.tagNoMol': '{unit} · NO MOL',
  'game.molotov.tagNeed': '{unit} · dr ≤ {need}',
  'game.molotov.cardPrisoner': 'MOL (inherent SW): a prisoner has none (ASLRB A20.5)',
  'game.molotov.cardUnarmed': 'MOL (inherent SW): an Unarmed unit has none (ASLRB A20.551)',
  'game.molotov.cardBroken':
    'MOL (inherent SW): none while broken: only a Good Order unit uses one (ASLRB A22.61)',
  'game.molotov.cardMelee': 'MOL (inherent SW): none in Close Combat (ASLRB A22.61)',
  'game.molotov.cardPinned': 'MOL (inherent SW): none while pinned (ASLRB A7.8)',
  'game.molotov.cardNeed': 'dr ≤ {need}',
  'game.molotov.cardCannotPass': 'cannot pass',
  /** Stack card line; `inf` and `afv` are needs ("dr ≤ 2" or "cannot pass"), `fp` the signed FP bonus. */
  'game.molotov.card':
    'MOL (inherent SW): MOL Check {inf} vs a non-AFV, {afv} vs an AFV ({fp} FP in a PBF/TPBF attack, ASLRB A22.6, A22.611)',
  'game.molotov.cardUsed':
    'MOL (inherent SW): MOL Check {inf} vs a non-AFV, {afv} vs an AFV ({fp} FP in a PBF/TPBF attack, ASLRB A22.6, A22.611); made its MOL Check this phase: no other SW (ASLRB A22.611)',
  'game.molotov.cardDff':
    'MOL (inherent SW): MOL Check {inf} vs a non-AFV, {afv} vs an AFV ({fp} FP in a PBF/TPBF attack, ASLRB A22.6, A22.611); checked in Defensive First Fire: no MOL in Final Fire (ASLRB A22.611)',
  'game.molotov.cardUsedDff':
    'MOL (inherent SW): MOL Check {inf} vs a non-AFV, {afv} vs an AFV ({fp} FP in a PBF/TPBF attack, ASLRB A22.6, A22.611); made its MOL Check this phase: no other SW (ASLRB A22.611); checked in Defensive First Fire: no MOL in Final Fire (ASLRB A22.611)',
  /** Toast detail of a flame attack on an AFV; `mods` are the TK modifiers, joined by ", ". */
  'game.molotov.detailMol': 'MOL TK {tk}',
  'game.molotov.detailMolMods': 'MOL TK {tk} {mods}',
  'game.molotov.detailFt': 'Flamethrower TK {tk}',
  'game.molotov.detailFtMods': 'Flamethrower TK {tk} {mods}',
  /** `weapon` is a detail text above; `drm` the signed DRM with its reasons in brackets. */
  'game.molotov.detailMolFinal':
    '{weapon} = Final TK {final} · destroys at or below {final}: below a burning wreck, equal eliminated (ASLRB A22.612, C7.5)',
  'game.molotov.detailMolFinalDrm':
    '{weapon} = Final TK {final} · DRM {drm} · destroys at or below {final}: below a burning wreck, equal eliminated (ASLRB A22.612, C7.5)',
  'game.molotov.detailFtFinal':
    '{weapon} = Final TK {final} · destroys at or below {final} (ASLRB C7.5)',
  'game.molotov.detailFtFinalDrm':
    '{weapon} = Final TK {final} · DRM {drm} · destroys at or below {final} (ASLRB C7.5)',
  /** Kindle composer, after a row's "with a MOL" tick; `chance` is the chance of the Kindling DR. */
  'game.molotov.kindle': 'Check dr ≤ {check}, then DR ≥ {kindle} · {chance}',

  /** A window's title, as its owner reads it (the prompt, the log). */
  'game.czWindowsModel.ownerStrip':
    'An enemy "?" acted where your concealed or hidden unit sees it',
  'game.czWindowsModel.ownerDeny': 'The enemy may gain "?" now',
  'game.czWindowsModel.ownerChecks': 'Your "?" stack is attacked out of every enemy Good Order LOS',
  'game.czWindowsModel.ownerPaatc':
    'An enemy vehicle enters the Location of your "?" or hidden units',
  'game.czWindowsModel.ownerWa': 'An enemy claims Wall Advantage against your "?" stack',
  'game.czWindowsModel.ownerInterdict':
    'Enemy units rout in the LOS of your "?" stacks or of where you may hide units',
  'game.czWindowsModel.ownerSearchCasualty':
    'The enemy Searched or Mopped Up: you may make a Search Casualty dr',
  'game.czWindowsModel.ownerForceOut':
    'Your concealed or hidden units may see an enemy hidden Gun or concealed vehicle out of Concealment Terrain, or a hidden vehicle along a road',
  'game.czWindowsModel.ownerSniperForfeit':
    'Your Sniper dr is effective: attack, or forfeit it to reposition the Sniper counter',
  'game.czWindowsModel.ownerSniperReveal':
    'An enemy Sniper chooses among equidistant hexes by their TEM: you may reveal hidden Fortifications there',
  'game.czWindowsModel.ownerSniperCheck':
    'The enemy Sniper attack is resolved: your eligible units here may make a Sniper Check (they become TI)',
  /** The same, as the side waiting on the window reads it. */
  'game.czWindowsModel.waitingStrip': 'The enemy may unmask a "?" or hidden unit seeing this',
  'game.czWindowsModel.waitingDeny': 'The enemy may give up hidden units to deny your "?" gain',
  'game.czWindowsModel.waitingChecks': 'The enemy declares the checks of the "?" stack attacked',
  'game.czWindowsModel.waitingPaatc': 'The enemy may reveal units here or take a PAATC',
  'game.czWindowsModel.waitingWa': 'The enemy "?" stack: show a unit or forfeit Wall Advantage',
  'game.czWindowsModel.waitingInterdict':
    'The enemy "?" stacks or hidden units may unmask to Interdict or force a re-route',
  'game.czWindowsModel.waitingSearchCasualty': 'The enemy may make a Search Casualty dr',
  'game.czWindowsModel.waitingForceOut':
    'The enemy may unmask a "?" or hidden unit to force your hidden or concealed units out',
  'game.czWindowsModel.waitingSniperForfeit':
    'The enemy Sniper dr is effective: the enemy attacks, or forfeits it to reposition his Sniper counter',
  'game.czWindowsModel.waitingSniperReveal':
    'Your Sniper compares the TEM of equidistant hexes: the enemy may reveal hidden Fortifications there',
  'game.czWindowsModel.waitingSniperCheck':
    'Your Sniper attack is resolved: the enemy may make a Sniper Check against your Sniper',
  /** A Sniper window's title, as a spectator reads it; `owner` is the window owner's side, `enemy` the other side. */
  'game.czWindowsModel.spectatorSniperForfeit':
    'The {owner} Sniper dr is effective: the {owner} side attacks, or forfeits it to reposition its Sniper counter',
  'game.czWindowsModel.spectatorSniperReveal':
    'The {enemy} Sniper compares the TEM of equidistant hexes: the {owner} side may reveal hidden Fortifications there',
  'game.czWindowsModel.spectatorSniperCheck':
    'The {enemy} Sniper attack is resolved: the {owner} side may make a Sniper Check against it',
  'game.czWindowsModel.spectatorChoice': 'The {owner} side\'s choice about "?"',
  'game.czWindowsModel.waitingChoice': 'A fixed wait for a choice about "?"',
  'game.czWindowsModel.ownerChoice': 'A choice about your "?"',
  /** Match bar during a window's fixed wait; `side` is its owner's side, by name. */
  'game.czWindowsModel.barSideSniper': "A fixed wait for the {side} side's Sniper choice",
  'game.czWindowsModel.barSide': 'A fixed wait for the {side} side\'s choice about "?"',
  'game.czWindowsModel.barMineSniper': 'A fixed wait for your Sniper choice',
  'game.czWindowsModel.barOtherSniper': "A fixed wait for the other side's Sniper choice",
  /** Labels of the window's handles on the map, in capitals. */
  'game.czWindowsModel.yes': 'YES',
  'game.czWindowsModel.no': 'NO',
  'game.czWindowsModel.checksTag': { one: '{count} CHECK', other: '{count} CHECKS' },
  'game.czWindowsModel.checksHint': {
    one: 'Roll {count} Morale Level 7 check; a Dummy stack goes on the first failure or Pin (A12.14); a real stack rolls for its units',
    other:
      'Roll {count} Morale Level 7 checks; a Dummy stack goes on the first failure or Pin (A12.14); a real stack rolls for its units',
  },
  'game.czWindowsModel.stripYes':
    'Unmask momentarily: your unit is shown, keeps its "?", and the enemy "?" comes off (A12.14)',
  'game.czWindowsModel.stripNo': 'Keep your "?": the enemy keeps his',
  'game.czWindowsModel.paatcYes':
    'Reveal the stack and the hidden units here rather than take the PAATC (A12.41); nothing happens where nothing would take it',
  'game.czWindowsModel.paatcNo':
    'Take the combined PAATC (a Dummy stack at Morale Level 7); hidden units that pass stay hidden (A12.41, A12.3); nothing is rolled where nothing would take it',
  'game.czWindowsModel.waYes': 'Show a non-Dummy unit momentarily and keep Wall Advantage (B9.324)',
  'game.czWindowsModel.waNo': 'Forfeit Wall Advantage (B9.324)',
  'game.czWindowsModel.forceOutYes':
    'Unmask momentarily: a unit of yours that sees an enemy hidden Gun out of Concealment Terrain, a concealed vehicle or unemplaced Gun out of it or in Motion, or a hidden vehicle along a woods-road or orchard-road, is shown (it keeps its "?"; a hidden one goes beneath a "?") and the enemy comes out (A12.14, A12.34, A12.2, A12.3)',
  'game.czWindowsModel.forceOutNo': 'Keep your "?" and hidden units as they are',
  'game.czWindowsModel.attackTag': 'ATTACK',
  'game.czWindowsModel.attackHint': 'Use the effective dr: the Sniper attacks (A14.2, A14.3)',
  'game.czWindowsModel.forfeitTag': 'FORFEIT · MOVE THE SNIPER',
  'game.czWindowsModel.forfeitHint':
    'Forfeit this attack and reposition the Sniper counter, within the same placement requirements (A14.2)',
  'game.czWindowsModel.searchCasualtyYes':
    'Roll the Search Casualty dr: a Final dr ≤ 1 Casualty Reduces a searching unit (A12.154); nothing is rolled where nothing entitles it',
  'game.czWindowsModel.searchCasualtyNo': 'Make no Casualty dr',
  'game.czWindowsModel.stayHiddenTag': 'STAY HIDDEN',
  'game.czWindowsModel.denyTag': 'DENY',
  'game.czWindowsModel.stayHiddenHint': 'Stay hidden after all',
  'game.czWindowsModel.denyHint': 'Give up HIP beneath a "?" to deny the enemy "?" gain (A12.32)',
  'game.czWindowsModel.denyNoneTag': 'ALL STAY HIDDEN',
  'game.czWindowsModel.denyNoneHint':
    'Every hidden unit stays hidden; the enemy may gain "?" (A12.32)',
  'game.czWindowsModel.fortifiedBuilding': 'Fortified Building Location',
  'game.czWindowsModel.keepHiddenTag': 'KEEP HIDDEN',
  'game.czWindowsModel.revealTag': 'REVEAL',
  /** `what` is a Fortification's kind. */
  'game.czWindowsModel.keepHiddenHint': 'Keep the {what} hidden after all',
  'game.czWindowsModel.revealHint':
    "Reveal the {what}: its TEM then counts in the Sniper's comparison (A14.21, A12.33)",
  'game.czWindowsModel.revealNoneTag': 'KEEP ALL HIDDEN',
  'game.czWindowsModel.revealNoneHint':
    'Reveal nothing: the comparison uses what the enemy sees (A14.21)',
  'game.czWindowsModel.leaveOutTag': 'LEAVE OUT',
  'game.czWindowsModel.joinCheckTag': 'JOIN CHECK',
  'game.czWindowsModel.leaveOutHint': '{unit} makes no Sniper Check after all',
  'game.czWindowsModel.joinCheckHint':
    '{unit} joins the Sniper Check and becomes TI (A14.4, A4.8); a "?" is lost in a Good Order enemy LOS (A12.141)',
  /** `drm` is the signed DRM of the combined Sniper Check. */
  'game.czWindowsModel.checkGoTag': 'SNIPER CHECK · DRM {drm}',
  'game.czWindowsModel.checkGoHint':
    'One combined DR: a Final DR ≤ 2 eliminates the enemy Sniper, a 3 pins it; every unit taking part becomes TI (A14.4)',
  /** `why` lists the DRM's reasons, joined by ", ". */
  'game.czWindowsModel.checkGoHintWhy':
    'One combined DR ({why}): a Final DR ≤ 2 eliminates the enemy Sniper, a 3 pins it; every unit taking part becomes TI (A14.4)',
  'game.czWindowsModel.noCheckTag': 'NO CHECK',
  'game.czWindowsModel.noCheckHint': 'Make no Sniper Check: no unit becomes TI (A14.4)',
  'game.czWindowsModel.keepTag': 'KEEP "?"',
  'game.czWindowsModel.unmaskTag': 'UNMASK',
  'game.czWindowsModel.keepHint': 'Keep this "?"',
  'game.czWindowsModel.interdictStackHint':
    'Forfeit this "?" to Interdict or force a re-route (A10.533)',
  'game.czWindowsModel.interdictUnitHint':
    'Give up HIP and become Known to Interdict or force a re-route (A12.32, A10.533)',
  'game.czWindowsModel.keepAllTag': 'KEEP ALL',
  'game.czWindowsModel.keepAllHint':
    'Keep every "?" and leave every hidden unit hidden: no Interdiction or re-route from them (A10.533)',
  /** Standing orders on the wheel; each hint says whether the order is on or off. */
  'game.czWindowsModel.orderStrip': 'Unmask to strip "?"',
  'game.czWindowsModel.stackStripOn':
    'On: when an enemy "?" this stack sees within 16 hexes acts, a real unit here is shown momentarily (it keeps its "?") so the enemy\'s comes off (A12.14)',
  'game.czWindowsModel.stackStripOff':
    'Off: when an enemy "?" this stack sees within 16 hexes acts, a real unit here is shown momentarily (it keeps its "?") so the enemy\'s comes off (A12.14)',
  'game.czWindowsModel.rollsAs': { one: 'Rolls as {count} unit', other: 'Rolls as {count} units' },
  /** `next` is the number a click sets. */
  'game.czWindowsModel.rollsAsHint': {
    one: 'Attacked out of every enemy LOS, this Dummy stack declares {count} Morale Level 7 check (A12.14); click for {next}',
    other:
      'Attacked out of every enemy LOS, this Dummy stack declares {count} Morale Level 7 checks (A12.14); click for {next}',
  },
  'game.czWindowsModel.orderPaatc': 'Reveal rather than PAATC',
  'game.czWindowsModel.stackPaatcOn':
    'On: an enemy vehicle entering here finds the stack revealed (A12.41)',
  'game.czWindowsModel.stackPaatcOff':
    'Off: an enemy vehicle entering here makes the stack take the combined PAATC (a Dummy stack at Morale Level 7) (A12.41)',
  'game.czWindowsModel.orderWa': 'Show to keep WA',
  'game.czWindowsModel.stackWaOn':
    'On: an enemy claiming Wall Advantage against this stack is shown a non-Dummy unit and refused (B9.324)',
  'game.czWindowsModel.stackWaOff':
    'Off: an enemy claiming Wall Advantage against this stack is given it (B9.324)',
  'game.czWindowsModel.orderForceOut': 'Unmask to force out',
  'game.czWindowsModel.stackForceOutOn':
    'On: at the start of each RPh a real unit here that sees an enemy hidden Gun out of Concealment Terrain, or a concealed vehicle out of it or in Motion, is shown momentarily (it keeps its "?") and forces it out (A12.14, A12.34, A12.2)',
  'game.czWindowsModel.stackForceOutOff':
    'Off: at the start of each RPh a real unit here that sees an enemy hidden Gun out of Concealment Terrain, or a concealed vehicle out of it or in Motion, stays masked (A12.14, A12.34, A12.2)',
  'game.czWindowsModel.orderInterdict': 'Unmask to Interdict',
  'game.czWindowsModel.stackInterdictOn':
    'On: in the enemy\'s rout step, and as each enemy rout in its LOS ends, this stack gives up its "?" to Interdict and force re-routes (A10.533)',
  'game.czWindowsModel.stackInterdictOff':
    'Off: in the enemy\'s rout step, and as each enemy rout in its LOS ends, this stack keeps its "?" (A10.533)',
  'game.czWindowsModel.hiddenStripOn':
    'On: this hidden unit goes beneath a "?" and is shown momentarily when an enemy "?" it sees acts (A12.14; Q&A to A12.31 & A12.32)',
  'game.czWindowsModel.hiddenStripOff':
    'Off: this hidden unit stays hidden when an enemy "?" it sees acts (A12.14; Q&A to A12.31 & A12.32)',
  'game.czWindowsModel.hiddenForceOutOn':
    'On: at the start of each RPh this hidden unit goes beneath a "?", is shown momentarily and forces out an enemy hidden Gun out of Concealment Terrain, or a concealed vehicle out of it or in Motion, that it sees (A12.14, A12.34)',
  'game.czWindowsModel.hiddenForceOutOff':
    'Off: at the start of each RPh this hidden unit stays hidden from an enemy hidden Gun out of Concealment Terrain, or a concealed vehicle out of it or in Motion, that it sees (A12.14, A12.34)',
  'game.czWindowsModel.hiddenInterdictOn':
    "On: in the enemy's rout step, and as each enemy rout in its LOS ends, this hidden unit gives up HIP and becomes Known to Interdict and force re-routes (A12.32, A10.533)",
  'game.czWindowsModel.hiddenInterdictOff':
    "Off: in the enemy's rout step, and as each enemy rout in its LOS ends, this hidden unit stays hidden (A12.32, A10.533)",
  'game.czWindowsModel.orderDeny': 'Reveal to deny "?" gain',
  'game.czWindowsModel.hiddenDenyOn':
    'On: at the end of the enemy\'s Player Turn this hidden unit gives up HIP beneath a "?" to deny the enemy "?" gain (A12.32)',
  'game.czWindowsModel.hiddenDenyOff':
    "Off: at the end of the enemy's Player Turn this hidden unit stays hidden (A12.32)",
  'game.czWindowsModel.hiddenPaatcOn':
    'On: an enemy vehicle entering here finds this hidden unit revealed (A12.41, A12.3)',
  'game.czWindowsModel.hiddenPaatcOff':
    'Off: an enemy vehicle entering here makes this hidden unit take the combined PAATC; passed, it stays hidden (A12.41, A12.3)',
  /** A hidden unit's standing order on the wheel; `unit` is its name. */
  'game.czWindowsModel.unitOrder': '{unit}: {order}',

  /** What an original To Hit DR can cost a LATW: `x` is its X#, `b` its B#. */
  'game.ordnance.removedOnX': 'X{x}: removed on an original TH DR ≥ {x}',
  'game.ordnance.oneShot': 'one shot',
  'game.ordnance.malfunctionsOnB': 'B{b}: malfunctions on an original TH DR ≥ {b}',
  /** Compass points, naming the way a hexspine points away from the map. */
  'game.ordnance.n': 'N',
  'game.ordnance.ne': 'NE',
  'game.ordnance.se': 'SE',
  'game.ordnance.s': 'S',
  'game.ordnance.sw': 'SW',
  'game.ordnance.nw': 'NW',
  /** A hexspine named by its number, when its Gun's hex is unknown. */
  'game.ordnance.spine': 'spine {spine}',
  /** `direction` is a compass point. */
  'game.ordnance.awayFromMap': '{direction}-ish (away from the map)',
  /** Stands for a hex off the map in a Covered Arc's name ("N5 / off"). */
  'game.ordnance.off': 'off',
  /** `shot` is a shot's label, `leader` a leader's name. */
  'game.ordnance.directedBy': '{shot} · directed by {leader}',
  /** `hint` is the shot's own hint. */
  'game.ordnance.directedHint':
    "{hint}; the {leader}'s leadership DRM modifies the To Hit DR, and he directs no other fire this phase",
  /** Target Types, as the shot labels name them. */
  'game.ordnance.infantry': 'Infantry',
  'game.ordnance.area': 'Area',
  'game.ordnance.ife': 'IFE',
  'game.ordnance.vehicle': 'Vehicle',
  /** A shot's label; `type` is a Target Type, `ammo` the ammunition, `depletion` its Depletion Number. */
  'game.ordnance.shotLabel': '{type} · {ammo}',
  'game.ordnance.shotLabelDepletion': '{type} · {ammo} (depl. {depletion})',
  'game.ordnance.noVehicle': 'No enemy vehicle in sight to aim at',
  /** `toHit` is the LATW's To Hit text, `critical` its FP doubled, `removal` what an original DR can cost it. */
  'game.ordnance.latwEffect':
    '{toHit}; a hit on Infantry in a building attacks on the {fp} column ({critical} on a Critical Hit, an original 2); {removal}',
  /** `type` is the LATW's type (BAZ, PSK, PIAT ...). */
  'game.ordnance.heatTable': 'HEAT · {type} To Hit Table',
  'game.ordnance.heatNoBackblast': 'HEAT · +2 To Hit (no Backblast)',
  'game.ordnance.heatBackblast': 'HEAT · take the Backblast',
  /** `effect` is the shot's effect. */
  'game.ordnance.buildingDrm': 'Firing from a building: +2 To Hit DRM; {effect}',
  'game.ordnance.buildingBackblast':
    'Firing from a building: everyone in this hex takes a 1 FP attack on the colored dr, no TEM; {effect}',
  'game.ordnance.latwVehicleEffect':
    '{toHit}; aim at one enemy vehicle: a hit rolls To Kill (HEAT TK {tk}) less the Armor Factor struck; Critical Hit on an original 2',
  'game.ordnance.vehicleHeat': 'Vehicle · HEAT',
  'game.ordnance.vehicleHeatNoBackblast': 'Vehicle · HEAT · +2 To Hit (no Backblast)',
  'game.ordnance.vehicleHeatBackblast': 'Vehicle · HEAT · take the Backblast',
  'game.ordnance.placesWpAll':
    'places WP (+2, Dispersed +1); every unit in the Location, friendly ones too, takes a NMC (not a buttoned-up CT AFV)',
  'game.ordnance.placesWpHit': 'places WP (+2, Dispersed +1); units hit take a NMC',
  'game.ordnance.placesSmoke': 'places Smoke (+3 in the PFPh, Dispersed +2 in the DFPh)',
  /** `column` is the IFT column. */
  'game.ordnance.hitColumn': 'a hit attacks on the {column} column',
  'game.ordnance.hitColumnNoRof': 'a hit attacks on the {column} column; no ROF',
  'game.ordnance.ittHint': 'Infantry Target Type: TEM on the To Hit DR',
  'game.ordnance.attSmokeHint': 'Area Target Type: red To Hit numbers',
  'game.ordnance.attHint': 'Area Target Type: red To Hit numbers, TEM on the IFT',
  /** `type` says what the Target Type does, `effect` what the shot does. */
  'game.ordnance.gunHint': '{type}; {effect}',
  'game.ordnance.gunHintDepletion':
    '{type}; {effect}; Depletion Number {depletion}: the Gun has it on an original TH DR below {depletion}, this shot only on {depletion}, never above (and then has not fired)',
  /** `range` is the MG's normal range; `tk1` and `tk6` its To Kill numbers at 1 and 6 hexes. */
  'game.ordnance.mgVehicleHint':
    "Aim at one enemy AFV on the All MG To Hit row, within the MG's normal range ({range} hexes) and without halved FP (SK4 4.1): a hit rolls To Kill (TK {tk1} at 1 hex, {tk6} at 6) less the Armor Factor struck; no Critical Hit",
  'game.ordnance.vehicleHint':
    'Aim at one enemy vehicle: a hit rolls To Kill ({ammo} TK {tk1} at 1 hex, {tk6} at 6, {tk12} at 12) less the Armor Factor struck; Critical Hit on an original 2',
  'game.ordnance.ifeLabel': 'IFE ({fp} FP)',
  'game.ordnance.ifeHint': 'On the IFT like a machine gun: no To Hit roll, ROF one lower',

  /** The HUD's SAN tooltip; `san`, `now` and `printed` are Sniper Activation Numbers (`printed` the card's). */
  'game.sniper.sanNone':
    'Sniper Activation Number: the Starter Kit has no snipers, so there is none to roll against',
  'game.sniper.san': 'Sniper Activation Number {san} (ASLRB A14.1)',
  'game.sniper.sanBelow2':
    'Sniper Activation Number {san}: below 2, so this side has no Sniper (ASLRB A14.01, A14.1)',
  'game.sniper.sanRemoved':
    'Sniper Activation Number {now} ({printed} on the card): its Sniper was eliminated until the SAN fell below 2, so the counter is removed and this side makes no further Sniper attacks (ASLRB A14.1, A14.4)',
  'game.sniper.sanActive':
    'Sniper Activation Number {san}: a TH, MC, TC, IFT or Entrenching Original DR equal to it, made by the other side in a fire phase or the MPh, calls for a Sniper attack (ASLRB A14.1)',
  'game.sniper.sanActiveReduced':
    'Sniper Activation Number {now}; {printed} on the card, now {now} (ASLRB A14.4): a TH, MC, TC, IFT or Entrenching Original DR equal to it, made by the other side in a fire phase or the MPh, calls for a Sniper attack (ASLRB A14.1)',
  /** What the other seat reads while a side places its Sniper; `side` is that side's name. */
  'game.sniper.otherRepositions':
    '{side} forfeited an effective Sniper dr and is repositioning the Sniper counter, in an unoccupied hex within six hexes of as many enemy-occupied hexes as it can, up to six (ASLRB A14.2).',
  'game.sniper.otherPlaces':
    '{side} is placing the Sniper counter, in an unoccupied hex within six hexes of as many enemy-occupied hexes as it can, up to six. It appears on the map once placed (ASLRB A14.2).',
  /** Where the Sniper may go (A14.2); `count` is the number of enemy-occupied hexes it must be within six hexes of. */
  'game.sniper.ruleAny': 'any unoccupied hex, as no enemy unit is on the map',
  'game.sniper.rule': {
    one: 'an unoccupied hex within six hexes of {count} enemy-occupied hex',
    other: 'an unoccupied hex within six hexes of {count} enemy-occupied hexes',
  },
  'game.sniper.ruleMost': {
    one: 'an unoccupied hex within six hexes of {count} enemy-occupied hex, the most any hex has',
    other:
      'an unoccupied hex within six hexes of {count} enemy-occupied hexes, the most any hex has',
  },
  'game.sniper.moveConfirm': {
    one: 'Move the Sniper counter to {hex}: within six hexes of {count} enemy-occupied hex (ASLRB A14.2)',
    other:
      'Move the Sniper counter to {hex}: within six hexes of {count} enemy-occupied hexes (ASLRB A14.2)',
  },
  'game.sniper.placeConfirm': {
    one: 'Place the Sniper counter in {hex}: within six hexes of {count} enemy-occupied hex (ASLRB A14.2)',
    other:
      'Place the Sniper counter in {hex}: within six hexes of {count} enemy-occupied hexes (ASLRB A14.2)',
  },
  /** `rule` says where the Sniper may go. */
  'game.sniper.moveNote':
    'Your effective Sniper dr is forfeited: move your Sniper counter to a green hex, {rule} (ASLRB A14.2). Pick one, then press ✓ MOVE SNIPER.',
  'game.sniper.placeNote':
    'Place your Sniper counter in a green hex, {rule} (ASLRB A14.2). Pick one, then press ✓ PLACE SNIPER.',
  /** Sniper targets by their public token; `n` numbers a concealed or unseen unit ("1/2"). */
  'game.sniper.czStack': 'the "?" stack',
  'game.sniper.randomSelection': 'Random Selection',
  'game.sniper.concealedUnit': 'concealed unit {n}',
  'game.sniper.unseenUnit': 'unseen unit {n}',
  /** `side` is the side's name ("the German Sniper"). */
  'game.sniper.sideSniper': 'the {side} Sniper',
  'game.sniper.enemySniper': 'the enemy Sniper',
  /** A Location; `name` is the part of its id that names it (a cellar, a roof ...). */
  'game.sniper.locLevel': '{hex} level {level}',
  'game.sniper.locNamed': '{hex} ({name})',
  'game.sniper.locGround': '{hex} ground level',
  /** What the Sniper player chooses; `hexes` lists the tied hexes, joined by ", ". */
  'game.sniper.whatHex':
    'the hex to attack among {hexes}, equidistant with the lowest TEM (ASLRB A14.21)',
  'game.sniper.whatLocation': 'the Location to attack in {hex} (ASLRB A14.2)',
  'game.sniper.whatPick':
    'the enemy Sniper or a CE crew as the target, or Random Selection, in {location} (ASLRB A14.2)',
  'game.sniper.whatTied':
    'which tied target takes the Sniper dr; each other gets a new Sniper dr (ASLRB A14.2)',
  /** `what` is one of the choices above. */
  'game.sniper.otherChooses': 'The {side} Sniper chooses {what}.',
  'game.sniper.attackTag': 'ATTACK',
  'game.sniper.attacksHex':
    'The Sniper attacks {hex}: equidistant, with the lowest TEM (ASLRB A14.21)',
  'game.sniper.chooseHex': 'Choose {what}: click a green hex, or its ◎ ATTACK handle.',
  'game.sniper.levelTag': 'LEVEL {level}',
  'game.sniper.groundTag': 'GROUND',
  'game.sniper.attack': 'Attack {target} (ASLRB A14.2)',
  'game.sniper.randomTag': 'RANDOM SELECTION',
  'game.sniper.randomHint':
    'A dr for each eligible target in the Location; the highest is attacked, all who tie are (ASLRB A.9, A14.2)',
  'game.sniper.tiedTakes':
    '{target} takes the Sniper dr; the others each take a new one (ASLRB A14.2)',
  'game.sniper.choose': 'Choose {what}.',
  /** Standing orders on the Sniper counter's wheel; each hint says whether the order is on or off. */
  'game.sniper.forfeitOrder': 'Forfeit an effective dr to reposition',
  'game.sniper.forfeitPinned':
    'Pinned: this Sniper forfeits every further attack and repositioning this Player Turn (ASLRB A14.31); the order applies again once it is unpinned',
  'game.sniper.forfeitOn':
    'On. Standing order for the forfeit window when it is not put to you ("Ask each time" puts it to you). On: an effective Sniper dr (1 or 2) is forfeited and the counter repositioned. Off: an effective Sniper dr attacks (ASLRB A14.2)',
  'game.sniper.forfeitOff':
    'Off. Standing order for the forfeit window when it is not put to you ("Ask each time" puts it to you). On: an effective Sniper dr (1 or 2) is forfeited and the counter repositioned. Off: an effective Sniper dr attacks (ASLRB A14.2)',
  'game.sniper.revealOrder': 'Reveal Fortifications for its Alternate Target',
  'game.sniper.revealNone':
    'You hold no hidden Fortification (entrenchment, pillbox or Fortified Building Location) whose TEM a reveal could add (ASLRB A14.21, A12.33)',
  'game.sniper.revealOn':
    'On. Standing order for the reveal window when it is not put to you. On: when this Sniper compares equidistant hexes, every hidden Fortification of yours among them is revealed and its TEM counts. Off: your hidden Fortifications stay hidden; the comparison uses what the enemy sees (ASLRB A14.21, A12.33)',
  'game.sniper.revealOff':
    'Off. Standing order for the reveal window when it is not put to you. On: when this Sniper compares equidistant hexes, every hidden Fortification of yours among them is revealed and its TEM counts. Off: your hidden Fortifications stay hidden; the comparison uses what the enemy sees (ASLRB A14.21, A12.33)',
  'game.sniper.checkOrder': 'Sniper Check with every eligible unit',
  'game.sniper.checkOn':
    'On. Standing order for a Sniper Check left unanswered: the Check is put to you after each effective attack of this Sniper. On: every eligible unit in the target Location makes it (each becomes TI). Off: no Check is made (ASLRB A14.4)',
  'game.sniper.checkOff':
    'Off. Standing order for a Sniper Check left unanswered: the Check is put to you after each effective attack of this Sniper. On: every eligible unit in the target Location makes it (each becomes TI). Off: no Check is made (ASLRB A14.4)',

  /** The terms of a Thrown DC's Position DRM, signed. */
  'game.demolition.drmMotion': '+2 Motion',
  'game.demolition.drmCx': '+1 CX thrower',
  'game.demolition.drmCe': '+1 CE',
  'game.demolition.drmHullFront': '+1 hull front',
  'game.demolition.drmRearOwnHex': '-1 rear (from its own hex)',
  'game.demolition.drmHullRear': '-1 hull rear',
  'game.demolition.drmImmobile': '-2 Immobile',
  'game.demolition.pillboxIn': 'the pillbox in {hex}',
  'game.demolition.hexLevel': '{hex} level {level}',
  'game.demolition.ownSpared':
    'his own Location, two or more levels above, is not attacked (ASLRB A23.6 EXC)',
  'game.demolition.ownAttacked':
    'then his own Location {location} is attacked too, +3, every unit there (ASLRB A23.6)',
  'game.demolition.ownAttackedAfph':
    'then his own Location {location} is attacked too, +3 +1, every unit there (ASLRB A23.6)',
  /** `x` is the DC's X#; `own` says whether the thrower's own Location is attacked. */
  'game.demolition.throws':
    '{name} throws it (X# {x}: an Original DR ≥ {x} on the first attack malfunctions, no attack; ASLRB A23.4): {own}; 30 FP, no leadership or Hindrance (A23.1); a SW use, his one FT/DC of the Player Turn (A22.3)',
  /** `why` is the engine's refusal. */
  'game.demolition.unitWhy': '{unit}: {why}',
  /** `position` is a thrower's Position DRM with its terms. */
  'game.demolition.throwerX': '{unit} X# {x}',
  'game.demolition.throwerXPosition': '{unit} X# {x}, Position DR {position}',
  /** `throwers` lists them, joined by "; ". */
  'game.demolition.chooseThrower': 'Choose the thrower on the map: {throwers}.',
  'game.demolition.thenOwn':
    "Then the thrower's own Location is attacked too, +3, every unit there, unless it is two or more levels above (ASLRB A23.6)",
  'game.demolition.thenOwnAfph':
    "Then the thrower's own Location is attacked too, +3 +1, every unit there, unless it is two or more levels above (ASLRB A23.6)",
  'game.demolition.throw': 'Throw DC',
  'game.demolition.plainLead':
    'The 30 FP column at {location}, +2 and its TEM, every enemy unit there; an AFV there is not harmed unless predesignated (Q&A to A23.6).',
  'game.demolition.plainLeadAfph':
    'The 30 FP column at {location}, +2 +1 (AFPh, ASLRB A23.62) and its TEM, every enemy unit there; an AFV there is not harmed unless predesignated (Q&A to A23.6).',
  'game.demolition.plainLeadMoving':
    'The 30 FP column at {location}, +2 and its TEM, every enemy unit there that is moving (A8.1); an AFV there is not harmed unless predesignated (Q&A to A23.6).',
  'game.demolition.plainLeadAfphMoving':
    'The 30 FP column at {location}, +2 +1 (AFPh, ASLRB A23.62) and its TEM, every enemy unit there that is moving (A8.1); an AFV there is not harmed unless predesignated (Q&A to A23.6).',
  'game.demolition.throwAt': 'Throw DC at {vehicle}',
  'game.demolition.afvLead':
    'Predesignate the AFV: a Position DR {position}: ≤ 5 its Aerial AF, 6–8 its AF, then a To Kill DR on TK {tk} (+1 rear); 9–11 a new DR vs its Vulnerable crew; ≥ 12 Area Fire vs the other unarmored units there (ASLRB A23.5, C7.346).',
  'game.demolition.afvLeadEach':
    "Predesignate the AFV: a Position DR (each thrower's own, on his handle): ≤ 5 its Aerial AF, 6–8 its AF, then a To Kill DR on TK {tk} (+1 rear); 9–11 a new DR vs its Vulnerable crew; ≥ 12 Area Fire vs the other unarmored units there (ASLRB A23.5, C7.346).",
  /** Map handles of the throwers; `drm` is the signed Position DRM. */
  'game.demolition.tagNoThrow': '{unit} · NO THROW',
  'game.demolition.tagX': '{unit} · X# {x}',
  'game.demolition.tagXPosition': '{unit} · X# {x} · Position {drm}',
  'game.demolition.positionDr': 'Position DR {position} (ASLRB A23.5, C7.346).',
  /** What Setting a DC costs and gives, after each enabled hint's first sentence. */
  'game.demolition.setWords1':
    'It spends all of its MF in this Location, as Hazardous Movement (-2 to attacks on it, no FFMO/FFNAM), never Assault Movement; after the Defensive First Fire on it, a dr ≤ its US# (squad 3, HS or crew 2, SMC 1) Sets it, unless it is broken or pinned by then.',
  'game.demolition.setWords2':
    'It may be detonated from a subsequent Player Turn, by this unit alone, 2–6 hexes away in LOS (ASLRB A23.7, A4.62, A1.6)',
  'game.demolition.setsDc': '{unit} Sets the DC (dr ≤ {need}).',
  'game.demolition.setterNeed': '{unit} dr ≤ {need}',
  /** `setters` lists each setter's need, joined by ", ". */
  'game.demolition.chooseSetters': 'Choose on the map: the setter ({setters}).',
  'game.demolition.chooseSettersLeader':
    'Choose on the map: the setter ({setters}), then whether a leader assists (he spends all his MF with it; his modifier helps the dr).',
  'game.demolition.chooseSetterLeader':
    'Choose on the map: {unit} (dr ≤ {need}), then whether a leader assists (he spends all his MF with it; his modifier helps the dr).',
  'game.demolition.set': 'Set DC (all MF, Hazardous Movement)',
  'game.demolition.tagNo': '{unit} · NO',
  'game.demolition.tagNeed': '{unit} · dr ≤ {need}',
  'game.demolition.setterHint': '{unit} Sets the DC: dr ≤ {need} (its US#).',
  /** `drm` is the leader's signed modifier. */
  'game.demolition.tagAssists': '{unit} assists ({drm}): dr ≤ {need}',
  'game.demolition.assistHint':
    '{leader} assists: his {drm} modifies the dr, so {setter} Sets it on a dr ≤ {need}; he spends all his MF there too, as Hazardous Movement, and is no detonator (ASLRB A23.7, A10.7; Q&A to A23.7)',
  'game.demolition.tagNoLeader': 'no leader: dr ≤ {need}',
  'game.demolition.setsAlone': '{unit} Sets it alone: dr ≤ {need} (its US#)',
  /** Wheel entry; the Location (if needed) and the detonator follow it. */
  'game.demolition.detonate': 'Detonate Set DC',
  'game.demolition.detonatorNtc': '{unit}: NTC {need}',
  'game.demolition.ntc': 'a NTC',
  'game.demolition.ntcMorale': 'a NTC, DR ≤ {need} (Morale {morale})',
  /** `drm` is the leader's signed modifier. */
  'game.demolition.ntcMoraleLeader': 'a NTC, DR ≤ {need} (Morale {morale}, {drm} leadership)',
  /** Stands for the detonator's name when it is not known. */
  'game.demolition.itsDetonator': 'Its detonator',
  /** `who` is the detonator, `ntc` the NTC he takes. */
  'game.demolition.detonatorTakes':
    '{who} takes {ntc}; pass or fail it is his SW use and his one FT/DC of the Player Turn.',
  /** `x` is the Set DC's X#. */
  'game.demolition.detonatePassed':
    'Passed, the Set DC attacks the enemy units in {location} on the 36+ column (16 vs concealed) at -3, no TEM; DR + 1 per enemy unit there ≥ {x} malfunctions; a Final KIA rubbles a building Location; it leaves 12 Residual FP in Defensive First Fire (ASLRB A23.7, A23.71; Q&A to A23.7)',
  /** The stack card's Set DC line is made of these clauses, joined by "; ". */
  'game.demolition.cardBase':
    '36 FP on the IFT at -3, no TEM (16 column vs concealed); never Recovered; removed by Set DC Clearance (ASLRB A23.71, A23.72, B24.75)',
  'game.demolition.cardEnemy':
    'Set DC of the enemy: detonated by a unit of theirs 2–6 hexes away in LOS on a NTC',
  'game.demolition.cardHidden':
    'hidden from the enemy until Searched or detonated (ASLRB A23.72, A12.152)',
  'game.demolition.cardChoose':
    'Set DC: record which HS keeps its detonation (right-click its hex) (Q&A to ASLRB A23.7)',
  'game.demolition.cardGone':
    'Set DC: no unit may detonate it, its detonator is gone and the ability is never transferred (Q&A to ASLRB A23.7)',
  /** `count` is the detonator's range in hexes, `need` his NTC need. */
  'game.demolition.cardDetonator': {
    one: 'Set DC (ASLRB A23.7): detonator {unit} in {hex}, {count} hex away',
    other: 'Set DC (ASLRB A23.7): detonator {unit} in {hex}, {count} hexes away',
  },
  'game.demolition.cardDetonatorNtc': {
    one: 'Set DC (ASLRB A23.7): detonator {unit} in {hex}, {count} hex away, NTC ≤ {need}',
    other: 'Set DC (ASLRB A23.7): detonator {unit} in {hex}, {count} hexes away, NTC ≤ {need}',
  },
  /** `x` is the Set DC's X#, `turn` the Turn it was Set on. */
  'game.demolition.cardMalfunctionsTurn':
    'malfunctions on DR + 1 per enemy unit here ≥ {x} · Set on Turn {turn}',
  'game.demolition.cardMalfunctionsBefore':
    'malfunctions on DR + 1 per enemy unit here ≥ {x} · Set before play',

  'game.mgRules.noLanesSk': 'No Fire Lanes in the Starter Kit (ASLRB A9.22)',
  'game.mgRules.laneBox': 'Fire Lane ({mg})',
  'game.mgRules.laneHint':
    'Declared with this attack; after the dice, place it along a Hex Grain (or Alternate Hex Grain) through the target, in or beyond it (ASLRB A9.22)',
  'game.mgRules.fire': 'Fire',
  /** The Fire button when the attack lays Fire Lanes; `base` is its plain label, `mgs` the MGs, joined by ", ". */
  'game.mgRules.fireLays': {
    one: '{base} ({mgs} lays a Fire Lane)',
    other: '{base} ({mgs} each lay a Fire Lane)',
  },
  'game.mgRules.directing': '{leader} is directing this attack',
  'game.mgRules.helps':
    '{helper} helps fire the {mg}: full FP; he loses his leadership this phase (A9.12)',
  'game.mgRules.helpsHint':
    'Two SMC stacked together fire one MG at full FP; alone a SMC fires it as Area Fire (ASLRB A9.12; SK1 4.1)',
  'game.mgRules.fireLane': 'Fire + Fire Lane ({mg})',
  'game.mgRules.fireLaneWith': 'Fire + Fire Lane ({mg}) with {helper}',
  /** `holder` is the SMC holding the MG, `helper` the SMC helping him. */
  'game.mgRules.fireWith': 'Fire the {mg} with {helper} (full FP)',
  'game.mgRules.fireWithBoth': 'Fire the {mg} with {holder} and {helper} (full FP)',
  'game.mgRules.hexGrain': 'Hex Grain',
  'game.mgRules.altLeft': 'Alternate Hex Grain, left',
  'game.mgRules.altRight': 'Alternate Hex Grain, right',
  /** A Fire Lane placement; `grain` is one of the grains above. */
  'game.mgRules.placement': '{grain} to {hex}',
  /** A lane's chip on a hex it exerts FP in ("FL A 4"). */
  'game.mgRules.chip': 'FL {id} {fp}',
  'game.mgRules.pill': 'Fire Lane {id}: {fp} FP',
  /** `drm` lists the Hard Hindrances' DRM ("+1 orchard"), joined by ", ". */
  'game.mgRules.pillDrm': 'Fire Lane {id}: {fp} FP, {drm}',
  /** `hex` is the MG's hex. */
  'game.mgRules.peekFp':
    "Fire Lane {id}: {fp} FP from the {mg} in {hex}; attacks after the hex's Residual FP (A9.222)",
  'game.mgRules.peekFpCounter':
    "Fire Lane {id}: {fp} FP from the {mg} in {hex}; attacks after the hex's Residual FP; its counter lies here (A9.222)",
  'game.mgRules.peekNone':
    "Fire Lane {id}: no FP here (out of the {mg}'s LOS or Normal Range) (A9.22)",
  'game.mgRules.peekNoneCounter':
    "Fire Lane {id}: no FP here (out of the {mg}'s LOS or Normal Range); its counter lies here (A9.22)",
  'game.mgRules.laneAt': 'Fire Lane {id}: {fp} FP (A9.22)',
  /** `from` and `to` are the hexes of the hexside crossed. */
  'game.mgRules.snap': 'Fire Lane {id}: Snap Shot at {from}-{to} ({fp} FP, not halved)',
  'game.mgRules.snapHint':
    'At the hexside crossed along its line of fire: no TEM, FFNAM or FFMO of the hex entered; its FP not halved (ASLRB A9.221)',
  'game.mgRules.inHex': 'Fire Lane {id}: in {location} ({fp} FP)',
  'game.mgRules.inHexHint':
    "The lane's attack in the Location entered, with its TEM, FFNAM and FFMO; taken if you pass (ASLRB A9.221, A9.222)",
  'game.mgRules.arcUp': 'Field of Fire: up the stairwell only (A9.21)',
  'game.mgRules.arcDown': 'Field of Fire: down the stairwell only (A9.21)',
  'game.mgRules.arcFixed': 'Field of Fire: Covered Arc fixed this phase (A9.21)',
  'game.mgRules.assemble': 'Assemble {name} (A9.8)',
  'game.mgRules.dismantle': 'Dismantle {name} (A9.8)',
  'game.mgRules.assembleHint':
    'Put it back together: a use of the SW with all its ROF this phase (ASLRB A9.8)',
  'game.mgRules.dismantleHint':
    'Half its PP (a 76-82mm mortar a five PP SW); it cannot fire until reassembled, but a German MMG/HMG fires as a LMG; a use of the SW this phase (ASLRB A9.8)',
  'game.mgRules.malfunction': 'Malfunction {name} (A9.73)',
  'game.mgRules.malfunctionHint':
    'Instead of firing it: flipped to its malfunctioned side, repaired as any other (ASLRB A9.73)',

  'game.humanWave.open': 'Human Wave…',
  'game.humanWave.openHint':
    'Draw up a Human Wave on the map: click your hexes to tick their units, then the enemy hex it goes for, then a HW Direction counter (ASLRB A25.23, A25.231)',
  'game.humanWave.noneNow': 'No Human Wave can be declared now (ASLRB A25.23)',
  'game.humanWave.pickTarget': 'Click the enemy hex the Human Wave goes for (ASLRB A25.23)',
  'game.humanWave.pickGrain':
    'Pick a Hex Grain: click one of the HW Direction counters on the map (ASLRB A25.231)',
  /** `mmc` is the number of MMC ticked, `count` the number of hexes they stand in. */
  'game.humanWave.declare': {
    one: 'Declare Human Wave ({mmc} MMC, {count} hex)',
    other: 'Declare Human Wave ({mmc} MMC, {count} hexes)',
  },
  /** `hex` is the enemy hex it goes for. */
  'game.humanWave.declareHint':
    'Toward {hex}: every unit ticked moves by Impulse along the HW Direction with 8 MF, +1 Morale and Lax for the Player Turn, exempt from pins, PAATC and Heat of Battle (ASLRB A25.23-A25.234)',
  'game.humanWave.mustEnter':
    '{unit} must enter a Location holding a Known enemy unit (ASLRB A25.233)',
  'game.humanWave.mayNotEnter':
    '{unit} may not enter {hex} this Impulse: only its Forward Locations, or a Side Location holding an enemy unit (ASLRB A25.2311)',
  /** What a HW Unit's option does; the hex it goes to (if any) follows it. */
  'game.humanWave.forwardTo': 'Forward to',
  'game.humanWave.sideTo': 'Side to',
  'game.humanWave.upDownTo': 'Up/down to',
  'game.humanWave.beneathWire': 'Beneath the Wire',
  'game.humanWave.outOfEntrenchment': 'Out of the entrenchment',
  'game.humanWave.beneathEntrenchment': 'Beneath the entrenchment',
  /** A HW Unit's option on its wheel; `option` is one of the above with its hex, `cost` its MF. */
  'game.humanWave.optionWire': '{unit}: {option} (Exit dr)',
  'game.humanWave.optionWireOnly': '{unit}: {option} (Exit dr) (its only option)',
  'game.humanWave.optionCost': '{unit}: {option} · {cost} MF',
  'game.humanWave.optionCostOnly': '{unit}: {option} · {cost} MF (its only option)',
  'game.humanWave.forcedHint': 'Forced toward the Known enemy unit (ASLRB A25.233)',
  'game.humanWave.wireHint':
    'Its own Wire Exit dr: the MF it costs is the Impulse’s if the most (ASLRB B26.4, A25.232)',
  'game.humanWave.optionHint': 'Its one action this Impulse (ASLRB A25.232)',
  'game.humanWave.stays': '{unit}: stays this Impulse',
  'game.humanWave.drop': '{unit}: drop {sw}',
  'game.humanWave.dropHint': 'Dropping a SW costs no MF: allowed during any Impulse (ASLRB D14.31)',
  'game.humanWave.fireHere': 'Fire at this Human Wave Location now',
  'game.humanWave.turnTo':
    'Turn to {hex} first; the Location you leave comes up again after it (ASLRB D14.32)',
  'game.humanWave.inTurnHint':
    '{hex} comes up in turn: a Location you have already left or come back to is not left again (ASLRB D14.32)',
  'game.humanWave.inTurn': '{hex} comes up in turn (ASLRB D14.32)',
  'game.humanWave.impulseOverTitle': 'Human Wave Impulse {impulse} over: Defensive First Fire?',
  'game.humanWave.panelTitle': 'Human Wave — Impulse {impulse}',
  /** `hex` is the enemy hex the Human Wave goes for. */
  'game.humanWave.panelText1':
    'Their Human Wave toward {hex}: each HW Unit does one thing an Impulse.',
  'game.humanWave.panelText2':
    "At each Impulse's end you may fire at the HW Units at each Location they stand in, one Location at a time (ASLRB A25.23, D14.32).",
  /** `at` names the Location whose window opens. */
  'game.humanWave.callout': 'Human Wave Impulse {impulse} over · First Fire at {at}',
  'game.humanWave.cardActive':
    'Human Wave: 8 MF by Impulse, Morale +1, Lax; no pin, PAATC or Heat of Battle (ASLRB A25.23)',
  'game.humanWave.cardTurn':
    'Human Wave this Player Turn: Morale +1 unless broken, Lax (ASLRB A25.23)',
  'game.humanWave.cardRange':
    'Range counter: may not enter a hex farther from the HW Hex Grain (ASLRB A25.2321)',

  /** `units` names the units making a Minimum Move, joined by ", "; `count` is their number. */
  'game.movementEntries.minimumMove': {
    one: 'Minimum Move into {hex} ({cost} MF): the {units} ends pinned and CX (A4.134)',
    other: 'Minimum Move into {hex} ({cost} MF): the {units} end pinned and CX (A4.134)',
  },
  'game.movementEntries.notEnoughMf': 'Not enough MF: double cost {cost} (A4.15)',
  /** The NTC of an overrun; `drm` is signed, `terms` its terms, joined by ", ". */
  'game.movementEntries.ntc': 'NTC',
  'game.movementEntries.ntcDrm': 'NTC {drm}',
  'game.movementEntries.ntcDrmTerms': 'NTC {drm} {terms}',
  /** `smc` is the SMC overrun, `ntc` one of the NTC texts above. */
  'game.movementEntries.overrun': 'Overrun the {smc} ({ntc}; {cost} MF)',
  /** `title` is the overrun's label. */
  'game.movementEntries.overrunLeader': '{title}: leader takes the NTC (exempts all)',
  'game.movementEntries.overrunLeaderHint':
    'One NTC by the leader for every MMC with him; if he fails none of them may move or act again this phase (A4.15, A10.1)',
  'game.movementEntries.overrunEach': '{title}: each squad takes its own NTC',
  'game.movementEntries.overrunEachHint':
    "Each MMC its own NTC, with the leader's DRM; those that fail stop where they are for the rest of the phase (A4.15, A10.7)",
  'game.movementEntries.overrunHint':
    'A NTC first; on a pass the entry at double cost; the SMC may slip away, then CC at once if he stays (A4.15, A4.151, A4.152)',
  'game.movementEntries.doubleTime': 'Double Time now (+1 MF, CX)',
  'game.movementEntries.doubleTimeUnit': 'Double Time now: {unit} (+1 MF, CX)',
  'game.movementEntries.dashing': 'Dashing to {hex}',
  'game.movementEntries.dashingRule': 'Dashing to {hex} (A4.63)',
  'game.movementEntries.dash': 'Dash…',
  'game.movementEntries.dashHint':
    'Across the road to a hex on its far side: choose the end hex (two-hex cost shown). Non-ordnance First Fire at the stack in the road is Area Fire, ordnance +2 (Case J), for each firer to which both ends are non-Open Ground (A4.63)',
  'game.movementEntries.dashNone': 'No end hex across the road from here (A4.63)',
  /** A Dash end hex's badge; `cost` is its MF, or their range ("3–4"); `roads` the number of road hexes leading to it. */
  'game.movementEntries.dashBadge': 'Dash {cost} MF',
  'game.movementEntries.dashBadgeRoads': 'Dash {cost} MF · {roads} roads',
  'game.movementEntries.openGround':
    '{hex} is Open Ground: Dash benefits apply only against units that cannot see it (A4.63, A10.531)',
  /** A Dash route's badge; `hex` is the road hex crossed. */
  'game.movementEntries.via': 'via {hex} · {cost} MF',
  'game.movementEntries.stays': 'The {smc} stays and fights',
  'game.movementEntries.slips': 'The {smc} slips away (the ATTACKER picks the hex)',
  /** A leader who must fire with one of several SW; `sw` lists them, joined by " or ". */
  'game.movementEntries.with': '{leader} with {sw}',
  /** `required` lists the units and SW that must fire, joined by ", ". */
  'game.movementEntries.tpbf':
    'Mandatory TPBF (A8.312): {required} must attack the units that entered {hex} at once; no other First Fire until it is made',

  /** Ammunition names for the log (SK4 6.2). */
  'game.describe.ammoHe': 'HE',
  'game.describe.ammoAp': 'AP',
  'game.describe.ammoHeat': 'HEAT',
  'game.describe.ammoApcr': 'APCR',
  'game.describe.ammoApds': 'APDS',
  'game.describe.ammoSmoke': 'Smoke',
  'game.describe.ammoWp': 'WP',
  /** What a Clearance clears (B24.7). */
  'game.describe.clearWire': 'Wire',
  'game.describe.clearRubble': 'rubble',
  'game.describe.clearRoadblock': 'roadblock',
  'game.describe.clearMines': 'minefield',
  'game.describe.clearSetDc': 'Set DC',
  'game.describe.noEffect': 'no effect',
  /** Why a SW did not keep its Rate of Fire (SK1 1.2.4, 3.2). */
  'game.describe.rofCowered':
    'the attack cowered (original doubles, no leader directing) and its unit is marked',
  'game.describe.rofPinned': "a pinned unit's SW cannot retain ROF",
  'game.describe.rofFpf': 'Final Protective Fire never retains ROF',
  'game.describe.rofAfph': 'no Rate of Fire in the Advancing Fire Phase',
  'game.describe.rofFinal':
    'it or its manning unit is marked Final Fire by Subsequent First Fire or FPF, so it may not fire again (SK4 1.2.4.1)',
  'game.describe.rofFirstFired':
    'it was marked First Fire, so its Final Fire is one more shot, without ROF (ASLRB A8.41)',
  /** Why a Gun did not keep its ROF. */
  'game.describe.gunRofIntensive': 'Intensive Fire never retains ROF',
  'game.describe.gunRofMalfunction': 'the Gun malfunctioned',
  'game.describe.gunRofPinned': "a pinned crew's Gun cannot retain ROF",
  'game.describe.gunRofArea':
    "fire on the Area Target Type uses up all of a Gun's ROF (it may still Intensive Fire)",
  /** A wound's cause when a Sniper attack made it; `rule` is the Sniper rule ("A14.3"). */
  'game.describe.sniperAttackCause': 'Sniper attack, {rule}, A17.11',
  /** A roll's toast label; `cause` is the wound's cause. */
  'game.describe.woundSeverity': 'Wound severity ({cause})',
  /** A Sniper attack's roll, by its rule ("A14.3"). */
  'game.describe.sniperAttackRule': 'Sniper attack ({rule})',
  /** What the log calls each kind of fire attack. */
  'game.describe.modePrep': 'Prep Fire',
  'game.describe.modeFirst': 'Defensive First Fire',
  'game.describe.modeSubsequentFirst': 'Subsequent First Fire',
  'game.describe.modeFpf': 'FPF',
  'game.describe.modeFinal': 'Final Fire',
  'game.describe.modeAdvancing': 'Advancing Fire',
  'game.describe.modeBounding': 'Bounding Fire',
  'game.describe.fire': 'Fire',
  /** What the log calls each Heat of Battle result (ASLRB A15.1's table). */
  'game.describe.hobHero': 'hero',
  'game.describe.hobHarden': 'Battle Hardening',
  'game.describe.hobBerserk': 'berserk',
  'game.describe.hobSurrender': 'Surrender',
  /** The hexsides of the hex grid, as the wind and falling rubble name them. */
  'game.describe.hexsideSe': 'south-east',
  'game.describe.hexsideS': 'south',
  'game.describe.hexsideSw': 'south-west',
  'game.describe.hexsideNw': 'north-west',
  'game.describe.hexsideN': 'north',
  'game.describe.hexsideNe': 'north-east',
  /** A check's outcome in words. */
  'game.describe.stepReduced': 'Step Reduced',
  'game.describe.wounded': 'wounded',
  /** An FP modifier applied to several units of a Fire Group; `label` is the modifier ("+3 Assault Fire"). */
  'game.describe.forUnits': { one: '{label} ({count} unit)', other: '{label} ({count} units)' },
  /** A Location: its hex and its level. */
  'game.describe.hexLevel': '{hex} level {level}',

  /** A Sniper's target as the log names it, by its public token (ASLRB A14.2, A14.23); `side` is the enemy side's name. */
  'game.describe.sniperTargetSide': 'the {side} Sniper',
  'game.describe.sniperTargetEnemy': 'the enemy Sniper',
  'game.describe.sniperTargetStack': 'the "?" stack',
  /** `n` is the unit's number in the concealed stack. */
  'game.describe.sniperTargetConcealed': 'concealed unit {n}',
  /** `n` is the unit's number among the units out of sight. */
  'game.describe.sniperTargetUnseen': 'unseen unit {n}',
  /** The IFT column an attack used (SK1 3.2, 5.4); `column` is a number, or "—". */
  'game.describe.strengthColumn': '{column} column',
  'game.describe.strengthCowered': '{from} column, cowers to the {column} column',
  /** An Inexperienced unit that made a cowering attack shift two columns. */
  'game.describe.strengthConscript': '{unit} Conscript',
  'game.describe.strengthGreen': '{unit} Green, no Good Order leader with it',
  /** How far a cowering attack shifted, as `{cower}` in the two messages below; `units` lists the Inexperienced units, joined by ", ". */
  'game.describe.strengthCowerOne': 'cowers one column',
  'game.describe.strengthCowerTwo': 'cowers two columns',
  'game.describe.strengthCowerMany': 'cowers {shift} columns',
  'game.describe.strengthCowerTwoWhy': 'cowers two columns (Inexperienced: {units})',
  'game.describe.strengthCowerManyWhy': 'cowers {shift} columns (Inexperienced: {units})',
  /** `from` is the column before the shift; `cower` one of the texts above. */
  'game.describe.strengthCowerBelow':
    '{from} column, {cower}, below the {lowest} column: no effect',
  'game.describe.strengthCowerTo': '{from} column, {cower} to the {column} column',
  'game.describe.fortifiedSecretNote': '+1 Fortified Building (kept secret: it changed no result)',
  /** A phase's heading in the log; `side` is the side's name, `phase` the phase's ("Prep Fire Phase"). */
  'game.describe.phaseTurn': 'Turn {turn} — {side} {phase}',

  /** Pillboxes, fortifications and Clearance (ASLRB B24.7) in the log. `reason` is the rules engine's. */
  'game.describe.pbEliminated': 'Pillbox in {hex} eliminated, with all its contents: {reason}',
  'game.describe.fortRemovedMines': 'minefield in {hex} removed: {reason}',
  'game.describe.fortRemovedDummyMines': 'Dummy minefield in {hex} removed: {reason}',
  /** `kind` is the fortification's id from the rules engine. */
  'game.describe.fortRemoved': '{kind} in {hex} removed: {reason}',
  /** The units at a Clearance with the leader directing them; the lines below take it as their `units`. */
  'game.describe.clearanceDirected': '{units} (directed by {director})',
  /** `units` lists the units at work, joined by ", "; `what` is what they clear (Wire, rubble…), `rule` its rule. */
  'game.describe.clearanceStart':
    '{units} start clearing the {what} in {loc}: TI, DR at the end of the CCPh (ASLRB {rule})',
  'game.describe.clearanceStartHazardous':
    '{units} start clearing the {what} in {loc}: TI, DR at the end of the CCPh, Hazardous Movement (ASLRB {rule})',
  'game.describe.clearanceJoin':
    '{units} join the work on the {what} in {loc}: TI, DR at the end of the CCPh (ASLRB {rule})',
  'game.describe.clearanceJoinHazardous':
    '{units} join the work on the {what} in {loc}: TI, DR at the end of the CCPh, Hazardous Movement (ASLRB {rule})',
  'game.describe.clearanceNoDr':
    'no Clearance DR for the {what} in {hex}: no MMC still at it (ASLRB B24.7)',
  /** `dice` is the DR with its DRM; `result` one of the four results below. */
  'game.describe.clearanceDr':
    'Clearance DR for the {what} in {hex}: {dice} ≤ 2? {result} (ASLRB {rule}, B24.8)',
  'game.describe.clearanceDrCasualty':
    'Clearance DR for the {what} in {hex}: {dice} ≤ 2? {result}; an Original 12: Casualty Reduction to the clearers (ASLRB {rule}, B24.8)',
  'game.describe.clearanceYesTb': 'yes: a Trail Break',
  'game.describe.clearanceYesRemoved': 'yes: removed',
  'game.describe.clearanceNo': 'no',
  'game.describe.clearanceNoLabor': 'no; Labor {labor}',
  /** Trail Breaks (ASLRB B24.71, B28.61). */
  'game.describe.tbCleared':
    'every hexside of {hex} is crossed by a Trail Break: the rubble and the TB are removed (ASLRB B24.71)',
  'game.describe.tbMinefield':
    'a Trail Break through the minefield in {hex}: entry across its hexsides at twice the MF/MP free of attack, out across them free (ASLRB B28.61)',
  'game.describe.tbMinefieldGone': 'the Trail Breaks in {hex} are gone (ASLRB B24.74, B13.4211)',
  'game.describe.tbRubble':
    'a Trail Break through the rubble in {hex}: entry across its hexsides at the pre-rubble cost (ASLRB B24.71)',
  'game.describe.tbRubbleGone':
    'the Trail Breaks in {hex} are gone under falling rubble (ASLRB B24.121)',
  /** HE against a roadblock (ASLRB B29.5); `toHit` is one of the next two, `where` the roadblock's hexside ("K5–K6"). */
  'game.describe.roadblockTheHit': 'the hit',
  'game.describe.roadblockToHit': 'To Hit vs the roadblock: Final {final} vs {needed}',
  'game.describe.roadblockMissed': 'roadblock {where}: {toHit}, missed (ASLRB B29.5)',
  'game.describe.roadblockNoDr':
    'roadblock {where}: {toHit}, no IFT DR: no KIA possible on the {column} column (ASLRB A14.1) (ASLRB B29.5)',
  /** `dr` is the IFT DR, with " +2" for indirect fire. */
  'game.describe.roadblockKia':
    'roadblock {where}: {toHit}, IFT DR {dr}: KIA, removed (ASLRB B29.5)',
  'game.describe.roadblockNoKia': 'roadblock {where}: {toHit}, IFT DR {dr}: no KIA (ASLRB B29.5)',
  /** `sw` lists the SW left, joined by ", ". */
  'game.describe.wireDrop': '{unit} leaves {sw} on top of the Wire to get beneath it (ASLRB B26.4)',
  /** `capacity` is the foxhole's new size in squads (the "S" follows it). */
  'game.describe.fortGrown': 'the foxhole grows to {capacity}S (ASLRB B27.12)',
  /** Kindling (ASLRB B25.11); `dr` is the DR, `target` the number to pass. */
  'game.describe.fireNtcPassed': '{unit} Kindling NTC: DR {dr} vs {target}: passed (ASLRB B25.11)',
  'game.describe.fireNtcFailed':
    '{unit} Kindling NTC: DR {dr} vs {target}: failed, no attempt (ASLRB B25.11)',
  /** A Kindle attempt; `dice` is the DR with its DRM and their notes, `needed` the Kindle number. */
  'game.describe.kindle': '{unit} tries to Kindle {hex}: DR {dice} vs Kindle # {needed}: no fire',
  'game.describe.kindleFlame':
    '{unit} tries to Kindle {hex}: DR {dice} vs Kindle # {needed}: a Flame',
  'game.describe.kindleDirected':
    '{unit} (directed by {director}) tries to Kindle {hex}: DR {dice} vs Kindle # {needed}: no fire',
  'game.describe.kindleDirectedFlame':
    '{unit} (directed by {director}) tries to Kindle {hex}: DR {dice} vs Kindle # {needed}: a Flame',

  /** asl.sniper.result: a Sniper attack's effect on its target (ASLRB A14.3); a trailing "(rule)" is merged with A14.3. */
  'game.describe.sniperEffectEliminated': 'eliminated',
  'game.describe.sniperEffectWounded': 'wounded (A17.1)',
  'game.describe.sniperEffectBroken': 'broken, DM (A10.62)',
  'game.describe.sniperEffectReduced': 'Casualty Reduced',
  'game.describe.sniperEffectPinned': 'pinned',
  'game.describe.sniperEffectStun': 'its CE crew Stunned (D5.34)',
  'game.describe.sniperEffectStunRecall': 'its CE crew STUNned and Recalled (D5.34)',
  'game.describe.sniperEffectNone': 'no further effect',
  'game.describe.sniperEffectDummy': 'a Dummy stack, eliminated',
  'game.describe.sniperEffectDummies': 'Dummies, eliminated',
  'game.describe.sniperEffectUnseen': 'no visible effect: it keeps its "?" (A12.121)',
  /** The owner's own view of an attack on a unit the enemy does not see; `effect` is one of the above. */
  'game.describe.sniperEffectOwnUnseen':
    '{effect}; it keeps its "?", the enemy sees no effect (A12.121)',
  /** An effect with its rules: `rules` is the effect's own rule, cited with A14.3 ("wounded (A14.3, A17.1)"). */
  'game.describe.sniperEffectCited': '{effect} (A14.3, {rules})',
  'game.describe.sniperEffectRule': '{effect} (A14.3)',
  /** `side` is the Sniper's side, `target` the unit or stack hit, `result` one of the effects above with its rules. */
  'game.describe.sniperAttackResult':
    '{side} Sniper attack (dr {dr}) on {target} in {location}: {result}',
  /** asl.sniper.check (ASLRB A14.4); `dr` is the DR, with its signed DRM and the Final DR when the Sniper side sees them ("7 + 1 = 8"), `result` one of the next two or "no effect". */
  'game.describe.sniperCheck': '{side} Sniper Check in {location}: DR {dr}: {result} (A14.4)',
  /** `units` lists the participants, joined by ", ". */
  'game.describe.sniperCheckBy':
    '{side} Sniper Check in {location} by {units} (now TI): DR {dr}: {result} (A14.4)',
  'game.describe.sniperCheckEliminated': 'the Sniper is eliminated',
  'game.describe.sniperCheckPinned': 'the Sniper is pinned',
  /** `side` is the pinned Sniper's side, `by` the side whose Sniper Check or Sniper pinned it. */
  'game.describe.sniperPinnedByCheck':
    '{side} Sniper pinned by the {by} Sniper Check (A14.4): no further attack or repositioning this Player Turn',
  'game.describe.sniperPinnedByAttack':
    '{side} Sniper pinned by the {by} Sniper (A14.31): no further attack or repositioning this Player Turn',
  'game.describe.sniperUnpinned': '{side} Sniper is no longer pinned (A14.31)',
  /** `total` is the SAN roll's total. */
  'game.describe.sniperPinnedForfeit':
    'SAN {total}: the {side} Sniper is pinned and forfeits the attack (A14.31)',
  /** `san` is the side's SAN after the elimination. */
  'game.describe.sniperEliminatedByCheck':
    '{side} Sniper eliminated by the {by} Sniper Check: SAN now {san} (A14.4)',
  'game.describe.sniperEliminatedByCheckRemoved':
    '{side} Sniper eliminated by the {by} Sniper Check: SAN now {san}, the counter is removed: no further Sniper attacks (A14.4, A14.1)',
  'game.describe.sniperEliminatedByAttack':
    '{side} Sniper eliminated by the {by} Sniper: SAN now {san} (A14.4)',
  'game.describe.sniperEliminatedByAttackRemoved':
    '{side} Sniper eliminated by the {by} Sniper: SAN now {san}, the counter is removed: no further Sniper attacks (A14.4, A14.1)',
  'game.describe.sniperDropped':
    'SAN {total}: the {side} Sniper counter is removed, so the attack called for is not made (A14.1)',

  /** A Fire Group unit's FP: its base FP, then its modified FP; `why` lists the modifiers, joined by ", ". */
  'game.describe.attackFpPart': '{unit}: {base} → {fp} FP',
  'game.describe.attackFpPartWhy': '{unit}: {base} → {fp} FP ({why})',
  /** An attack's Area Fire on its concealed targets (SK4 8.3.2), after its main figures; `column` is the IFT column. */
  'game.describe.attackAreaConcealed': {
    one: 'vs the concealed unit, Area Fire: {fp} FP → {column} column',
    other: 'vs the concealed units, Area Fire: {fp} FP → {column} column',
  },
  'game.describe.attackAreaConcealedNoColumn': {
    one: 'vs the concealed unit, Area Fire: {fp} FP → no column',
    other: 'vs the concealed units, Area Fire: {fp} FP → no column',
  },
  /** A SW MG's Area Fire at Infantry beyond 16 hexes (SK1/SK4 4.1; ASLRB A9.4). */
  'game.describe.attackAreaMgLong':
    'vs Infantry beyond 16 hexes, Area Fire: {fp} FP → {column} column',
  'game.describe.attackAreaMgLongNoColumn':
    'vs Infantry beyond 16 hexes, Area Fire: {fp} FP → no column',
  /** An attack's detail line, its parts joined by " · "; `mods` lists the modifiers. */
  'game.describe.attackDetailFp': 'FP: {mods}',
  'game.describe.attackDetailAreaFp': 'Area Fire FP: {mods}',
  'game.describe.attackDetailDrm': 'DRM: {mods}',
  /** The row labels of an expanded log entry. */
  'game.describe.rowStrength': 'Strength',
  'game.describe.rowAreaFire': 'Area Fire',
  'game.describe.rowRoll': 'Roll',
  /** The DRM every target of the attack shares. */
  'game.describe.rowDrmAll': 'DRM, all',
  'game.describe.rowDirected': 'Directed',
  'game.describe.rowMol': 'MOL',
  'game.describe.rowResult': 'Result',
  /** An attack's FP and the IFT column it came to (`strength`: "8 column", or how it cowered). */
  'game.describe.rowStrengthValue': '{fp} FP → {strength}',
  /** `dr` is a two-dice roll, colored die first ("5+3=8"). */
  'game.describe.rowDr': 'DR {dr}',
  /** No DRM on the attack. */
  'game.describe.rowDrmNone': 'none',
  'game.describe.rowAreaConcealed': {
    one: 'vs the concealed unit: {fp} FP → {column} column',
    other: 'vs the concealed units: {fp} FP → {column} column',
  },
  'game.describe.rowAreaConcealedNoColumn': {
    one: 'vs the concealed unit: {fp} FP → no column',
    other: 'vs the concealed units: {fp} FP → no column',
  },
  'game.describe.rowAreaMgLong':
    'vs Infantry beyond 16 hexes (SK1 4.1; ASLRB A9.4): {fp} FP → {column} column',
  'game.describe.rowAreaMgLongNoColumn':
    'vs Infantry beyond 16 hexes (SK1 4.1; ASLRB A9.4): {fp} FP → no column',
  /** A Set DC's detonation (ASLRB A23.71); `where` is its Location. */
  'game.describe.setDcTitle': 'Set DC → {where}',
  /**
   * `strength` is the IFT column ("8 column", or how it cowered); `area` is empty, or "; " and the Area Fire text
   * above; `dr` a two-dice roll ("5+3=8"); `drm` signed ("+1").
   */
  'game.describe.setDcText':
    'Set DC detonates in {where}: {fp} FP → {strength}{area}, DR {dr}, DRM {drm} (no TEM; ASLRB A23.71)',
  /** A Thrown DC's attack (ASLRB A23.6), on its target's Location or on the Thrower's own. */
  'game.describe.thrownDcTitle': '{thrower} → {hex} · Thrown DC',
  'game.describe.thrownDcTitleOwn': "{thrower} → the Thrower's Location {hex} · Thrown DC",
  /** As `setDcText`. */
  'game.describe.thrownDcText':
    'Thrown DC ({thrower}) on {hex}: {fp} FP → {strength}{area}, DR {dr}, DRM {drm}',
  'game.describe.thrownDcTextOwn':
    "Thrown DC ({thrower}) on the Thrower's Location {hex}: {fp} FP → {strength}{area}, DR {dr}, DRM {drm}",
  /** A shot's heading: the firers (joined by ", "), the target hex, and the kind of fire (`mode` or the texts below). */
  'game.describe.attackTitle': '{firers} → {hex} · {kind}',
  /** An attack by the Residual FP left in a hex, with no firer. */
  'game.describe.residualFp': 'Residual FP',
  /** `mode` is the kind of fire ("Prep Fire"). */
  'game.describe.attackWithMol': '{mode} with a MOL',
  /** `kind` is the kind of fire, with a MOL or not. */
  'game.describe.attackSnapShot': '{kind} (Snap Shot)',
  'game.describe.attackSpraying': '{kind} (Spraying Fire)',
  /** `hexes` are the two hexes of the hexside aimed at, joined by "-". */
  'game.describe.attackSnapShotAt': '{kind} (Snap Shot at {hexes})',
  /** A MOL thrown at an AFV alone in its Location (ASLRB A22.612). */
  'game.describe.molThrowsAt': '{unit} throws it at {target}',
  'game.describe.molRollToKill': 'DR {dr}: the MOL To Kill DR',
  'game.describe.molText':
    '{mode} with a MOL at {target} in {hex}: DR {dr}, the To Kill DR; no IFT attack, no other non-armored unit in its Location (ASLRB A22.612)',
  'game.describe.molThrows': '{unit} throws it: +4 FP after all modification (ASLRB A22.611)',
  'game.describe.rowFiredBy': 'Fired by',
  /** A Gun's IFE fired by two SMC (ASLRB A21.13): `first` and `second` are the two. */
  'game.describe.firedByPair': '{first} and {second} as a non-qualified MMC (ASLRB A21.13): B# -2, ROF one less',
  /** The kind of fire, then the two SMC firing a Gun's IFE as a non-qualified MMC. */
  'game.describe.attackPair': '{mode} ({first} and {second} as a non-qualified MMC, A21.13)',
  /**
   * A fire attack's line; `kind` is the kind of fire, with a MOL, a Snap Shot or Spraying Fire said after it; the rest as
   * in `setDcText`.
   */
  'game.describe.attackText': '{kind} on {hex}: {fp} FP → {strength}{area}, DR {dr}, DRM {drm}',

  /** Fire set by an attack; `dice` is the DR with its DRM and their notes, `needed` the Kindle number. */
  'game.describe.attackFlameWp':
    'WP Flame DR in {loc}: {dice} vs Kindle # {needed}: no fire (ASLRB A24.32)',
  'game.describe.attackFlameWpFlame':
    'WP Flame DR in {loc}: {dice} vs Kindle # {needed}: a Flame (ASLRB A24.32)',
  /** `source` is the attack's id from the rules engine, in capitals ("FT", "HE"). */
  'game.describe.attackFlame':
    '{source} fire in {hex}: Flame DR {dice} vs Kindle # {needed}: no fire (ASLRB B25.12, B25.13)',
  'game.describe.attackFlameFlame':
    '{source} fire in {hex}: Flame DR {dice} vs Kindle # {needed}: a Flame (ASLRB B25.12, B25.13)',
  /** A new Flame; `from` is the Location it spread from. */
  'game.describe.fireFlame': 'A Flame in {loc}',
  'game.describe.fireFlameFrom': 'A Flame in {loc} from {from}',
  'game.describe.fireFlameScenario': 'A Flame in {loc} (scenario)',
  'game.describe.fireFlameFromScenario': 'A Flame in {loc} from {from} (scenario)',
  'game.describe.fireBlaze':
    'BLAZE in {loc} — no entry; its units must leave by the end of the next RtPh; +3 smoke (ASLRB B25.2, B25.4)',
  'game.describe.fireBlazeRubble':
    'BLAZE in {loc}: burning rubble — no entry; its units must leave by the end of the next RtPh; +3 smoke (ASLRB B25.2, B25.4)',
  'game.describe.fireBlazeScenario':
    'BLAZE in {loc} (scenario) — no entry; its units must leave by the end of the next RtPh; +3 smoke (ASLRB B25.2, B25.4)',
  /** Smoke drifting downwind (ASLRB A24.61); `drm` is the Dispersed counter's DRM, `hexes` lists the hexes, joined by ", ". */
  'game.describe.smokeDriftCounter':
    'Smoke drifts downwind from the SMOKE counter in {loc}: Dispersed Smoke (+{drm}) in {hexes} (ASLRB A24.61)',
  'game.describe.smokeDriftBlaze':
    'Smoke drifts downwind from the Blaze in {loc}: Dispersed Smoke (+{drm}) in {hexes} (ASLRB A24.61)',
  'game.describe.smokeDriftWpCounter':
    'WP drifts downwind from the SMOKE counter in {loc}: Dispersed WP (+{drm}) in {hexes} (ASLRB A24.61)',
  'game.describe.smokeDriftWpBlaze':
    'WP drifts downwind from the Blaze in {loc}: Dispersed WP (+{drm}) in {hexes} (ASLRB A24.61)',
  /** A drift removed; `why` is one of the three reasons below (or the rules engine's). */
  'game.describe.driftGoneCounter':
    'The drift from the SMOKE counter in {loc} in {hexes} is removed: {why} (ASLRB A24.61)',
  'game.describe.driftGoneBlaze':
    'The drift from the Blaze in {loc} in {hexes} is removed: {why} (ASLRB A24.61)',
  'game.describe.driftGoneSource': 'its source is gone',
  'game.describe.driftGoneWind': 'the wind has changed',
  'game.describe.driftGoneDispersed': 'its source is Dispersed: the furthest drifting counter goes',
  'game.describe.flameGoneOut': 'The Flame in {loc} is put out',
  'game.describe.flameGoneRubble': 'The Flame in {loc} is smothered by the rubble',
  'game.describe.flameGone': 'The Flame in {loc} goes out',
  /** The Blaze DR (ASLRB B25.151); `dice` is the DR with its DRM and their notes, `needed` the Spread number. */
  'game.describe.blazeCheckBlaze':
    'Blaze DR for the Flame in {loc}: {dice} vs Spread # {needed}: a Blaze (ASLRB B25.151)',
  'game.describe.blazeCheckOut':
    'Blaze DR for the Flame in {loc}: {dice} vs Spread # {needed}: the Flame goes out (ASLRB B25.151)',
  'game.describe.blazeCheckFlame':
    'Blaze DR for the Flame in {loc}: {dice} vs Spread # {needed}: still a Flame (ASLRB B25.151)',
  /** Spreading Fire (ASLRB B25.6, B25.63, B25.651). */
  'game.describe.spreadGust':
    'Gusts: the Blaze in {from} spreads downwind to {to}: a Flame (ASLRB B25.651)',
  'game.describe.spreadGustFar':
    'Gusts: the Blaze in {from} spreads two hexes downwind to {to}: a Flame (ASLRB B25.651)',
  'game.describe.spreadHeavy':
    'Heavy Winds: the Blaze in {from} spreads downwind to {to}: a Flame (ASLRB B25.63)',
  'game.describe.spread':
    'Spreading Fire from {from} to {to}: DR {dice} vs Spread # {needed}: no spread (ASLRB B25.6)',
  'game.describe.spreadFlame':
    'Spreading Fire from {from} to {to}: DR {dice} vs Spread # {needed}: a Flame (ASLRB B25.6)',
  /** `candidates` and `chosen` list hexes, joined by ", "; `count` is the number chosen. */
  'game.describe.gustSelect': {
    one: 'Gusts: Random Selection among {candidates}: {chosen} spreads two hexes (ASLRB B25.651)',
    other: 'Gusts: Random Selection among {candidates}: {chosen} spread two hexes (ASLRB B25.651)',
  },
  /** `units` lists the units, joined by ", ". */
  'game.describe.fireEliminated': '{units} eliminated in the Blaze in {loc} (ASLRB B25.4)',
  'game.describe.fireEscapeBreak':
    '{unit} breaks voluntarily to rout out of the Blaze (ASLRB B25.4)',
  'game.describe.fireEscapeMove': '{unit} moves out of the Blaze to {hex} (ASLRB B25.4)',
  'game.describe.fireEscapeMoveInterdicted':
    '{unit} moves out of the Blaze to {hex}, subject to Interdiction (ASLRB B25.4)',
  'game.describe.fireEscapeStay': '{unit} stays in the Blaze (ASLRB B25.4)',
  /** Fighting a Flame (ASLRB B24.72); `units` lists the units, joined by ", ", `dice` is the DR with its DRM and their notes. */
  'game.describe.extinguishOut':
    '{units} fight the Flame in {loc} (TI): Clearance DR {dice}: the Flame is out (ASLRB B24.72)',
  'game.describe.extinguishHampered':
    '{units} fight the Flame in {loc} (TI): Clearance DR {dice}: Hampered: no Blaze this Player Turn (ASLRB B24.72)',
  'game.describe.extinguishNoEffect':
    '{units} fight the Flame in {loc} (TI): Clearance DR {dice}: no effect (ASLRB B24.72)',
  'game.describe.extinguishLabor':
    '{units} fight the Flame in {loc} (TI): Clearance DR {dice}: no effect; Labor {labor} next time (ASLRB B24.72)',
  /** Rubble (ASLRB B24.11); `kia` is the IFT result's number, as in "2KIA". */
  'game.describe.rubbleCheckCollapses':
    'Rubble dr for {loc}: {dr} vs the {kia}KIA: the building collapses (ASLRB B24.11)',
  'game.describe.rubbleCheckStands':
    'Rubble dr for {loc}: {dr} vs the {kia}KIA: it stands (ASLRB B24.11)',
  /** `drm` is the stone building's DRM. */
  'game.describe.rubbleCheckStoneCollapses':
    'Rubble dr for {loc}: {dr} +{drm} stone vs the {kia}KIA: the building collapses (ASLRB B24.11)',
  'game.describe.rubbleCheckStoneStands':
    'Rubble dr for {loc}: {dr} +{drm} stone vs the {kia}KIA: it stands (ASLRB B24.11)',
  /** `dr` is the dr, with its DRM after it. */
  'game.describe.rubbleWholeDown':
    'Whole-hex collapse dr for {hex}: {dr}: the whole hex comes down (ASLRB B24.11)',
  'game.describe.rubbleWholeStands':
    'Whole-hex collapse dr for {hex}: {dr}: the lower levels stand (ASLRB B24.11)',
  /** A rubbled hex; `where` is the hex, or the next message; `kind` the rubble's id from the rules engine ("stone"); `note` one of the notes below. */
  'game.describe.rubbleFromLevel': '{hex} from level {level} up',
  'game.describe.rubble': '{where} is {kind} rubble {note}',
  'game.describe.rubbleBurning': '{where} is {kind} rubble, burning {note}',
  'game.describe.rubbleByCollapse': '(the burning building collapsed, ASLRB B25.66)',
  'game.describe.rubbleByFalling': '(falling rubble, ASLRB B24.121)',
  'game.describe.rubbleBySsr': '(scenario)',
  /** Falling rubble (ASLRB B24.12). The log draws "colored N" and "white N" as dice: `colored` is that die (with its DRM after it), `white` the other; `hexside` names a hexside ("south-east"). */
  'game.describe.rubbleFallsInto':
    'Falling rubble DR from {hex}: colored {colored}, white {white}: it falls across the {hexside} hexside into {to} (ASLRB B24.12)',
  'game.describe.rubbleFallsOff':
    'Falling rubble DR from {hex}: colored {colored}, white {white}: it falls across the {hexside} hexside off the map (ASLRB B24.12)',
  'game.describe.rubbleStays':
    'Falling rubble DR from {hex}: colored {colored}, white {white}: it stays (ASLRB B24.12)',
  /** `units` lists the units and weapons, joined by ", ". */
  'game.describe.rubbleCrushed':
    '{units} crushed by the falling rubble of {hex} (ASLRB B24.11, B24.121)',
  'game.describe.rubbleBuried': '{units} buried in the rubble of {hex} (ASLRB B24.11, B24.121)',
  /** `chosen` and `candidates` list Locations, joined by ", ". */
  'game.describe.rubbleCollapse':
    'Collapse: {chosen} (Random Selection among {candidates}) (ASLRB B25.66)',

  /** Full ASL Fire Lanes (ASLRB A9.22-A9.223): the grain a Fire Lane runs along. */
  'game.describe.fireLaneHexGrain': 'the Hex Grain',
  'game.describe.fireLaneAltGrainLeft': 'the left Alternate Hex Grain',
  'game.describe.fireLaneAltGrainRight': 'the right Alternate Hex Grain',
  /** The Residual FP a Fire Lane leaves in one hex. */
  'game.describe.fireLaneFpIn': '{fp} FP in {hex}',
  /** `lane` is its id, `mg` the MG, `grain` one of the grains above, `locations` the FP by hex (joined by ", "). */
  'game.describe.fireLanePlaced':
    'Fire Lane {lane} ({mg}) placed along {grain} to {end}: {locations} (A9.22)',
  /** `gaps` lists the hexes of its path left out, joined by ", ". */
  'game.describe.fireLanePlacedGaps':
    'Fire Lane {lane} ({mg}) placed along {grain} to {end}: {locations}; {gaps} out of its LOS or range (A9.22)',
  /** `reason` is the rules' own explanation. */
  'game.describe.fireLaneCancelled': 'Fire Lane {lane} cancelled: {reason} (A9.223)',
  'game.describe.fireLaneNone': 'No Fire Lane from the {mg}: {reason}',
  'game.describe.fireLaneMalfunction':
    'Fire Lane {lane} malfunctions the {mg} (Original DR {dr}, A9.223)',
  /** Support Weapons deliberately malfunctioned, destroyed, dismantled or assembled (ASLRB A9.73, A9.8). */
  'game.describe.swMalfunctioned': '{unit} deliberately malfunctions the {sw} (A9.73)',
  'game.describe.swDestroyed': '{unit} destroys the {sw} (A9.73)',
  'game.describe.swDestroyedMa': '{unit} destroys its Main Armament (A9.73)',
  'game.describe.dmDismantled': '{unit} dismantles the {sw} (A9.8)',
  'game.describe.dmReassembled': '{unit} reassembles the {sw} (A9.8)',
  'game.describe.wreckBurning':
    '{vehicle} burns: To Kill DR {dr} is at most half the Final Kill Number {finalTk} (A9.61)',
  /** `rule` is the SSR that allows it. */
  'game.describe.swAssembled': '{rule}: {unit} assembles the {sw}',
  /** A card's once-per-game dr (S64 SSR 2, 3): what it does on a success. `turn` is the Game Turn. */
  'game.describe.onceDrNmcConcealment':
    'each Good Order MMC not stacked with a Good Order leader takes a NMC',
  'game.describe.onceDrHalted':
    '{leader} and every unit stacked with him are halted for Game Turn {turn}: no action but routing or Close Combat',
  'game.describe.onceDrHaltedIn':
    '{leader} in {hex} and every unit stacked with him are halted for Game Turn {turn}: no action but routing or Close Combat',
  'game.describe.onceDrHaltedLeader':
    'the leader and every unit stacked with him are halted for Game Turn {turn}: no action but routing or Close Combat',
  'game.describe.onceDrSpent': 'no effect; the dr is spent',
  /** `outcome` is one of the four above. */
  'game.describe.onceDr': '{rule}: dr {dr} (needs < {turn}) — {outcome}',
  /** The NMC a once-per-game dr calls for; `dr` is the roll, `final` its total with the DRM, `morale` the unit's. */
  'game.describe.onceDrNmcLosesConcealment':
    'NMC {unit}: DR {dr} → {final} vs {morale} — failed: loses its concealment',
  'game.describe.onceDrNmcFailed': 'NMC {unit}: DR {dr} → {final} vs {morale} — failed (no effect)',
  'game.describe.onceDrNmcPassed': 'NMC {unit}: DR {dr} → {final} vs {morale} — passed',
  /** `units` lists the units that rally, joined by ", "; `count` is their number. */
  'game.describe.onceDrRallied': {
    one: '{rule}: {units} rallies automatically beside {leader}',
    other: '{rule}: {units} rally automatically beside {leader}',
  },
  /** A named leader relieved of command (LMA5 SSR 4): `leader` is his name, `replacement` his successor's. */
  'game.describe.leaderReliefCheck':
    '{rule}: {leader} ({unit}) failed his Morale Check and is relieved: Pinned for the rest of the game; {replacement} enters on Turn {turn}',
  'game.describe.leaderReliefMc':
    '{rule}: {leader} ({unit}) failed a MC and is relieved: Pinned for the rest of the game; {replacement} enters on Turn {turn}',
  /** The map edges reinforcements enter along ("along the north edge"). */
  'game.describe.edgeNorth': 'north',
  'game.describe.edgeEast': 'east',
  'game.describe.edgeSouth': 'south',
  'game.describe.edgeWest': 'west',
  /** Reinforcements whose turn the first fire attack sets (SSR): what they are called when their card gives no name. */
  'game.describe.entryAfterFireReinforcements': 'reinforcements',
  /** `firer` is the side whose first fire attack it was, `group` the force's name, `edge` one of the edges above. */
  'game.describe.entryAfterFire':
    '{rule}: first {firer} fire attack (Turn {firedOn}): the {side} {group} enter on Turn {turn}',
  'game.describe.entryAfterFireEdge':
    '{rule}: first {firer} fire attack (Turn {firedOn}): the {side} {group} enter on Turn {turn} along the {edge} edge',
  /** The same when the rule does not say whose attack it is. */
  'game.describe.entryAfterFireTheir':
    '{rule}: first their fire attack (Turn {firedOn}): the {side} {group} enter on Turn {turn}',
  'game.describe.entryAfterFireTheirEdge':
    '{rule}: first their fire attack (Turn {firedOn}): the {side} {group} enter on Turn {turn} along the {edge} edge',
  /** `units` and `hexes` are lists joined by ", ". */
  'game.describe.reinforcementAppears': '{side} reinforcement appears: {units} in {hexes}',
  /** `count` is the number of units that cannot appear. */
  'game.describe.reinforcementDelayed': {
    one: '{side} reinforcement cannot appear: no hex for it to set up in; due on Turn {turn}',
    other: '{side} reinforcements cannot appear: no hex for them to set up in; due on Turn {turn}',
  },
  /** Units kept back in reserve; `edges` lists map edges, joined by " or "; `label` is the card's name for them. */
  'game.describe.reserveKept': {
    one: '{side} kept {count} unit back: they enter on Turn {turn} along the {edges} edge',
    other: '{side} kept {count} units back: they enter on Turn {turn} along the {edges} edge',
  },
  'game.describe.reserveKeptLabel': {
    one: '{side} kept {count} unit back ({label}): they enter on Turn {turn} along the {edges} edge',
    other:
      '{side} kept {count} units back ({label}): they enter on Turn {turn} along the {edges} edge',
  },
  /** The Weather DR; `sky` is the weather that begins or ends ("Rain"). */
  'game.describe.weatherBegins': 'Weather DR {dr}: {sky} begins',
  'game.describe.weatherEnds': 'Weather DR {dr}: {sky} ends',
  'game.describe.weatherNoChange': 'Weather DR {dr}: no change',
  'game.describe.weatherNow': 'Weather now: {weather}',

  /**
   * A shot with no LOS (A6.11); `kind` is the kind of fire, as in `attackText`; `from` the hexes fired from, joined by
   * ", "; `why` one of the next two texts; `units` the firers, joined by ", "; `dr` a two-dice roll ("5+3=8").
   */
  'game.describe.noLosText': '{kind} on {hex} from {from}: {why} — {units} fired for nothing',
  'game.describe.noLosTextDr':
    '{kind} on {hex} from {from}: {why} — {units} fired for nothing (DR {dr} for breakdown and ROF)',
  'game.describe.noLosTextDrCowers':
    '{kind} on {hex} from {from}: {why} — {units} fired for nothing (DR {dr} for breakdown and ROF, cowers)',
  'game.describe.noLosObstructed':
    'LOS obstructed: a FT cannot attack at Long Range through it (ASLRB A22.32)',
  /** `blockers` names what blocked the LOS, joined by "; ". */
  'game.describe.noLosBlocked': 'no LOS ({blockers})',
  /** An attack resolved without a DR (ASLRB A14.1); `kind` as in `attackText`, `drm` signed ("+1"). */
  'game.describe.noDrText':
    '{kind} on {hex}: {fp} FP → {column} column, DRM {drm}: no DR made, as even its best roll could have no result there (ASLRB A14.1)',
  'game.describe.noDrTextNoColumn':
    '{kind} on {hex}: {fp} FP → no column, DRM {drm}: no DR made, as even its best roll could have no result there (ASLRB A14.1)',
  /** An attack's result on a concealed unit the viewer cannot see, its "?" (SK4 8.3); `result` is the IFT result. */
  'game.describe.resultConcealed': '? (concealed): {result} (final DR {dr})',
  'game.describe.resultCritical': '{unit}: eliminated with its Gun (Critical Hit)',
  /** An attack's result on a unit; `result` is the IFT result ("1MC", "no effect"); `own` the unit's own DRM notes. */
  'game.describe.resultLine': '{unit}: {result} (final DR {dr})',
  'game.describe.resultLineOwn': '{unit}: {result} (final DR {dr}: {own})',
  'game.describe.resultLineNoCheck':
    '{unit}: {result} (final DR {dr}) — no effect: already pinned or broken (a PTC affects only unbroken, unpinned units)',
  'game.describe.resultLineOwnNoCheck':
    '{unit}: {result} (final DR {dr}: {own}) — no effect: already pinned or broken (a PTC affects only unbroken, unpinned units)',
  'game.describe.resultRow': '{unit}: final DR {dr}',
  'game.describe.resultRowNoCheck': 'no effect (already pinned or broken)',
  /** `units` lists the units, joined by ", ". */
  'game.describe.dmPlaced': '{units}: placed under DM (the attack could inflict a NMC)',
  /** A SW's Rate of Fire (SK1 1.2.4); `dr` is the colored die, `rof` the SW's ROF. */
  'game.describe.rofKept': '{sw} keeps ROF (colored dr {dr} ≤ {rof}): it may fire again this phase',
  'game.describe.rofLostExceeded': '{sw} loses ROF: colored dr {dr} > {rof}',
  /** `why` is one of the reasons above (`rofCowered`…). */
  'game.describe.rofLost': '{sw} loses ROF: {why}',
  /** How a Residual FP counter's size was found (SK4 3.3.5, ASLRB A8.26), its parts joined by ", ". */
  'game.describe.residualHalf': 'half the {column} column: {half}',
  'game.describe.residualOutside': {
    one: '−{count} column for +{count} DRM from outside the hex',
    other: '−{count} columns for +{count} DRM from outside the hex',
  },
  'game.describe.residualAirBurst': {
    one: '+{count} column (Air Burst)',
    other: '+{count} columns (Air Burst)',
  },
  'game.describe.residualLeft': 'Residual FP {fp} left in {hex}',
  /** `why` is how its size was found, as above. */
  'game.describe.residualLeftWhy': 'Residual FP {fp} left in {hex} ({why})',
  'game.describe.rofDeclined': '{sw} gives up its ROF: {fp} Residual FP left in {hex}',

  /** A vehicle's new status; `by` is what caused it, as the engine says it. */
  'game.describe.vehicleStatusImmobilized': '{vehicle} is Immobilized ({by})',
  'game.describe.vehicleStatusShocked': '{vehicle} is Shocked ({by})',
  'game.describe.vehicleStatusStunned': '{vehicle} is Stunned ({by})',
  'game.describe.vehicleStatusStun': '{vehicle} is STUNNED and Recalled ({by})',
  'game.describe.vehicleStatusBu': '{vehicle} Buttons Up ({by})',
  /** `status` is the engine's id of a status the log does not name. */
  'game.describe.vehicleStatusOther': '{vehicle} {status} ({by})',
  /** A vehicle crew's check; `check` is its kind ("MC", "NTC"), `morale` the crew's morale, with its signed modifier if any ("7, +1"). */
  'game.describe.vehicleCheckPasses': '{vehicle} crew {check} (morale {morale}): DR {dr} → passes',
  'game.describe.vehicleCheckFails': '{vehicle} crew {check} (morale {morale}): DR {dr} → fails',
  /** `result` is the IFT result in its chart form ("1MC", "K/2") or "no effect". */
  'game.describe.collateralAttack':
    'Collateral Attack on the crew of {target}: {column} column, DR {dr} +{drm} CE → {result}',
  /** A hit on an AFV by fire on the Area Target Type; `location` is "hull" or "turret", as the engine names it. */
  'game.describe.areaHitKill': '{vehicle} takes an Area Target Type {location} hit: destroyed',
  'game.describe.areaHitShock': '{vehicle} takes an Area Target Type {location} hit: Shock',
  'game.describe.areaHitImmobilized':
    '{vehicle} takes an Area Target Type {location} hit: Immobilized',
  'game.describe.areaHitNone':
    '{vehicle} takes an Area Target Type {location} hit: no effect on the AFV',
  /** `reason` is why the AFV is spared, as the engine says it. */
  'game.describe.areaHitSpared': '{vehicle} takes an Area Target Type {location} hit: {reason}',
  'game.describe.hdHullHitTrench':
    'hull hit on {target}: no effect, it is Hull Down beneath the trench (ASLRB B27.52, D4.2)',
  'game.describe.hdHullHitRoadblock':
    'hull hit on {target}: no effect, it is Hull Down behind the roadblock (ASLRB B9.36, D4.2)',
  'game.describe.hdChosenTem':
    '{vehicle}: the in-hex TEM is taken instead of Hull Down for this shot (ASLRB B9.36, D4.2)',
  'game.describe.hdChosenHullDown': '{vehicle}: Hull Down for this shot (ASLRB B9.36, D4.2)',
  /** `units` names the units, joined by ", ". */
  'game.describe.manhandleTi':
    '{units} TI for the rest of the Player Turn: the pushing has ended (ASLRB C10.3, A4.8)',
  'game.describe.vehicleRecuperationShockRecovers':
    '{vehicle} Shock recuperation dr {dr}: recovers',
  'game.describe.vehicleRecuperationShockUk':
    '{vehicle} Shock recuperation dr {dr}: flips to Unconfirmed Kill',
  'game.describe.vehicleRecuperationShockWreck': '{vehicle} Shock recuperation dr {dr}: is a wreck',
  'game.describe.vehicleRecuperationUkRecovers':
    '{vehicle} Unconfirmed Kill recuperation dr {dr}: recovers',
  'game.describe.vehicleRecuperationUkUk':
    '{vehicle} Unconfirmed Kill recuperation dr {dr}: flips to Unconfirmed Kill',
  'game.describe.vehicleRecuperationUkWreck':
    '{vehicle} Unconfirmed Kill recuperation dr {dr}: is a wreck',
  /** `dispenser` is the smoke weapon and its number as the engine gives them ("sD7"); `dr` the DR with its DRM ("3+2=5 +1"). */
  'game.describe.vehicleSmokePlaced':
    '{vehicle} {dispenser} smoke: DR {dr} → Dispersed Smoke in {hex}',
  'game.describe.vehicleSmokeNone': '{vehicle} {dispenser} smoke: DR {dr} → no smoke',
  'game.describe.vehicleMotionAttemptSucceeds':
    '{vehicle} Motion attempt: dr {dr} vs {mp} MP in its LOS → in Motion',
  'game.describe.vehicleMotionAttemptFails':
    '{vehicle} Motion attempt: dr {dr} vs {mp} MP in its LOS → fails',
  /** A vehicle's move, step by step (SK3). */
  'game.describe.vehicleMoveBegin': '{vehicle} begins its move stopped, without starting',
  'game.describe.vehicleMoveOnInMotion': '{vehicle} moves on in Motion (no start MP)',
  'game.describe.vehicleMoveStart': '{vehicle} starts ({mp} MP)',
  'game.describe.vehicleMoveRestart': '{vehicle} starts again (1 MP)',
  'game.describe.vehicleMoveStop': '{vehicle} stops',
  'game.describe.vehicleMoveStopMp': '{vehicle} stops (1 MP)',
  'game.describe.vehicleMoveDelay': '{vehicle} delays {mp} MP',
  /** `count` is the number of hexspines turned. */
  'game.describe.vehicleMoveTurn': {
    one: '{vehicle} turns its hull {count} hexspine ({mp} MP)',
    other: '{vehicle} turns its hull {count} hexspines ({mp} MP)',
  },
  'game.describe.vehicleMoveTurret': '{vehicle} points its turret',
  'game.describe.vehicleMoveEndInMotion': '{vehicle} ends its move in Motion',
  'game.describe.vehicleMoveEnd': '{vehicle} ends its move',
  'game.describe.vehicleMotionTurnHull': {
    one: '{vehicle} turns its hull {count} hexspine in Motion (free)',
    other: '{vehicle} turns its hull {count} hexspines in Motion (free)',
  },
  'game.describe.vehicleMotionTurnTurret': '{vehicle} points its turret (in Motion)',
  'game.describe.vehicleReliabilityRuns': '{vehicle} Mechanical Reliability DR {dr}: runs',
  /** `wasted` is the MP the stall wastes. */
  'game.describe.vehicleReliabilityStalls':
    '{vehicle} Mechanical Reliability DR {dr}: stalls, {wasted} MP wasted (Russian Vehicle Note M)',
  'game.describe.vehicleReliabilityBreaksDown':
    '{vehicle} Mechanical Reliability DR {dr}: breaks down: Immobilized',

  /** Scenario rules' rolls (SSR). `rule` is the scenario rule ("SSR 3"), `side` a side's name. The log draws "dr N" as a die: keep "dr" with the number right after it. */
  /** `n` and `what` are the number and the counter that enter. */
  'game.describe.ssrReinforcements':
    '{rule}: {side} reinforcement dr {dr} → {n}× {what} enter this turn',
  /** `chart` names the chart used. */
  'game.describe.ssrReinforcementsChart': 'Chart for Turn {turn}: {chart}',
  /** `group` is a force of the scenario card. */
  'game.describe.ssrEntryOrderTurn': '{group} enters on Turn {turn}',
  /** `turns` lists the lines above, joined by "; ". */
  'game.describe.ssrEntryOrderDr': '{rule}: {side} order of entry dr {dr} → {turns}',
  /** `count` counters `from` become `to` counters. */
  'game.describe.ssrEntryLosses': {
    one: '{rule}: {group} losses dr {dr} → {count}× {from} becomes {to}',
    other: '{rule}: {group} losses dr {dr} → {count}× {from} become {to}',
  },
  /** `chart` is the scenario's chart; `units` lists what it gave ("2× 4-6-7"), joined by ", ". */
  'game.describe.ssrForceChart': '{rule}: {side} {chart} dr {dr} → {units}',
  'game.describe.ssrForceChartVp': '{rule}: {side} {chart} dr {dr} → {units}; {vp} VP to win',
  /** A scatter plan (SSR); `group` names a group of the plan. */
  'game.describe.ssrScatterSecret': '{group} secretly',
  'game.describe.ssrScatterAt': '{group} at {hex}',
  'game.describe.ssrScatterStacks': {
    one: '{group} {count} stack',
    other: '{group} {count} stacks',
  },
  /** `groups` lists the two lines above, joined by "; "; `stacks` the stacks of each group, joined by ", ". */
  'game.describe.ssrScatter': '{rule}: {side} rendezvous hexes picked: {groups} ({stacks})',
  /** The directions of a scatter roll. */
  'game.describe.ssrScatterNorth': 'north',
  'game.describe.ssrScatterNortheast': 'northeast',
  'game.describe.ssrScatterSoutheast': 'southeast',
  'game.describe.ssrScatterSouth': 'south',
  'game.describe.ssrScatterSouthwest': 'southwest',
  'game.describe.ssrScatterNorthwest': 'northwest',
  /** A stack landing; `label` names its group, `units` lists them; `direction` is one of the directions above. The log draws "colored N" and "white N" as dice. */
  'game.describe.ssrScatterLanded':
    '{rule}: {label} stack ({units}) — colored {colored} ({direction}), white {white} → {hex}',
  'game.describe.ssrScatterLandedOff':
    '{rule}: {label} stack ({units}) — colored {colored} ({direction}), white {white} → {hex} (off the map: on the nearest edge hex, pinned and CX)',
  /** `length` is the number of turns chosen ("8.5"). */
  'game.describe.ssrLengthSecret': '{rule}: {side} game length (secret): {length} turns',
  'game.describe.ssrLengthRecorded': '{rule}: {side} secretly recorded the game length',
  /** A force the scenario card gives no name, in a list of the forces that enter. */
  'game.describe.ssrEntryStretchReinforcements': 'the reinforcements',
  /** `forces` lists the forces, joined by ", "; `label` names the entry area; `from` and `to` are the stretch's end hexes. */
  'game.describe.ssrEntryStretch': '{side} entry stretch: {forces} enter {label} ({from}–{to})',
  'game.describe.ssrEntryHex': '{side} entry hex: {forces} enter {label}',
  /** `boards` lists the boards in play; `units` the units removed, joined by ", ". */
  'game.describe.ssrLengthRevealed':
    '{rule}: the game is {length} turns long — boards in play: {boards}',
  'game.describe.ssrLengthRevealedRemoved':
    '{rule}: the game is {length} turns long — boards in play: {boards} · removed from the {side} OB: {units}',
  /** `units` lists what the table gave ("2 × 4-6-7"), joined by ", ". */
  'game.describe.ssrReinforcementTable': '{rule}: {side} Reinforcement Table dr {dr} → {units}',
  'game.describe.ssrReinforcementTableNothing':
    '{rule}: {side} Reinforcement Table dr {dr} → nothing',
  /** `group` is a force of the scenario card. */
  'game.describe.ssrEntryGroupsPick': '{group} on Turn {turn} at {hex}',
  /** `picks` lists the lines above, joined by "; ". */
  'game.describe.ssrEntryGroupsSecret': '{rule}: {side} entry groups (secret): {picks}',
  'game.describe.ssrEntryGroupsPicked':
    '{rule}: {side} secretly picked their entry groups, turns and hexes',
  /** A leader's 1PTC; `dr` is the DR, `drm` its signed DRM. */
  'game.describe.ssrLeaderPtcPinned':
    '{rule}: 1PTC {unit}: DR {dr} {drm} → {final} vs {morale} — pinned for this Player Turn',
  'game.describe.ssrLeaderPtcPassed':
    '{rule}: 1PTC {unit}: DR {dr} {drm} → {final} vs {morale} — passed',

  /** Fortifications placed at setup (SSR): a foxhole dug in play (ASLRB B27.11). */
  'game.describe.fortFoxholeDug': '{side} dig a foxhole 1S in {hex} (ASLRB B27.11)',
  /** A fortification counter as the log lists it; `kind` is its name ("Foxhole"). */
  'game.describe.fortCounter': '{kind} {hex}',
  'game.describe.fortHidden': '{kind} {hex} (hidden)',
  'game.describe.fortRecorded': '{kind} {hex} (recorded)',
  /** The owner's view; `counters` lists the counters, joined by ", ". */
  'game.describe.fortPlacedOwn': '{side} placed: {counters} (SSR)',
  /** The other side's view: `count` counters in all, `counters` those it may see, `secret` the number it may not. */
  'game.describe.fortPlaced': {
    one: '{side} placed {count} fortification counter (SSR)',
    other: '{side} placed {count} fortification counters (SSR)',
  },
  'game.describe.fortPlacedShown': {
    one: '{side} placed {count} fortification counter (SSR): {counters}',
    other: '{side} placed {count} fortification counters (SSR): {counters}',
  },
  'game.describe.fortPlacedSecret': {
    one: '{side} placed {count} fortification counter (SSR): {secret} hidden or recorded',
    other: '{side} placed {count} fortification counters (SSR): {secret} hidden or recorded',
  },
  'game.describe.fortPlacedShownSecret': {
    one: '{side} placed {count} fortification counter (SSR): {counters}; {secret} hidden or recorded',
    other:
      '{side} placed {count} fortification counters (SSR): {counters}; {secret} hidden or recorded',
  },
  /** Full ASL: an attack or SMOKE from within a pillbox makes its contents Known (ASLRB B30.7). */
  'game.describe.pillboxKnownSmoke':
    'Pillbox in {hex}: SMOKE placed from within makes its contents Known to the enemy within 16 hexes with a LOS to it (ASLRB B30.7)',
  'game.describe.pillboxKnownAttack':
    'Pillbox in {hex}: an attack made from within makes its contents Known to the enemy within 16 hexes with a LOS to it (ASLRB B30.7)',
  /** What revealed a hidden fortification ("revealed by …"). */
  'game.describe.fortRevealedByLos': 'a Good Order enemy unit in LOS',
  'game.describe.fortRevealedByTem': 'its TEM being claimed',
  'game.describe.fortRevealedByConcealment': 'a unit in it losing concealment',
  'game.describe.fortRevealedByEntry': 'a unit entering it',
  'game.describe.fortRevealedByAttempt': 'an enemy move it bars',
  'game.describe.fortRevealedByAttack': 'its attack',
  'game.describe.fortRevealedBySearch': 'a Search',
  'game.describe.fortRevealedByGrown':
    'a new foxhole dug there replacing its counter (ASLRB B27.12)',
  'game.describe.fortRevealedByRout':
    'a routing unit going beneath it, out of reach of Interdiction (ASLRB B27.41)',
  'game.describe.fortRevealedBySniper':
    "its owner, for an enemy Sniper's Alternate Target (ASLRB A14.21)",
  'game.describe.fortRevealedByStrengthHidden':
    'a minefield attack whose result had to be verified: its strength is shown (ASLRB B28.41)',
  'game.describe.fortRevealedByStrength': 'its strength being shown (ASLRB B28.41, B28.53)',
  'game.describe.fortRevealedByMineAttack':
    'its attack on a unit entering or leaving: a Known Minefield counter, strength down (ASLRB B28.1, B28.48)',
  'game.describe.fortRevealedByDummyFound':
    'a unit entering it: an unmined hex of the belt, marked with a Dummy (ASLRB B28.47)',
  /** `kind` is the fortification's name, `how` one of the causes above. */
  'game.describe.fortRevealed': '{kind} in {hex} revealed by {how} (ASLRB A12.33)',
  /** A Secret dr for Dummy minefield counters (ASLRB B28.47); `count` is the number of extra Dummy counters. */
  'game.describe.fortDummiesExtra': {
    one: '{side}: Dummy Minefield Secret dr {dr} — {count} more Dummy counter (ASLRB B28.47)',
    other: '{side}: Dummy Minefield Secret dr {dr} — {count} more Dummy counters (ASLRB B28.47)',
  },
  'game.describe.fortDummiesNone':
    '{side}: Dummy Minefield Secret dr {dr} — none extra (ASLRB B28.47)',
  /** A Fortified Building revealed; `location` is its hex (and level). */
  'game.describe.fortifiedLocation': '{location} is a Fortified Building Location',
  'game.describe.fortifiedBuilding': 'Building {hex} is fortified',
  /** `what` is one of the two above; `hex` the hex fired on or entered. */
  'game.describe.fortifiedRevealedSniper':
    "{what} (+1 TEM): revealed by its owner for an enemy Sniper's Alternate Target (ASLRB A14.21)",
  'game.describe.fortifiedRevealedFire': '{what} (+1 TEM): revealed by fire on {hex}',
  'game.describe.fortifiedRevealedAttempt':
    '{what} (+1 TEM): revealed by a unit trying to enter {hex}',
  'game.describe.fortifiedRevealedEntry': '{what} (+1 TEM): revealed by a unit entering {hex}',

  /**
   * A Morale Check's line; `check` is its kind ("NMC", "LLMC"), `dr` the roll ("5+3=8"), `final` the final DR,
   * `vs` the Morale it was against, `outcome` what came of it; `mod` the leader's DRM it reverses ("+1").
   */
  'game.describe.checkFpf':
    'FPF NMC on firer {unit}: Original DR {dr} → {final} vs {vs} — {outcome}',
  'game.describe.checkLine': '{check} {unit}: DR {dr} → {final} vs {vs} — {outcome}',
  'game.describe.checkLineReversed':
    '{check} {unit}: DR {dr} {mod} reversed leadership → {final} vs {vs} — {outcome}',
  /** The check's row in the expanded entry: its label, then its value; `reason` is why it was taken. */
  'game.describe.checkRowFpf': 'FPF NMC',
  'game.describe.checkRowFpfValue': '{unit}: Original DR {dr} → {final} vs {vs}',
  'game.describe.checkRowValue': '{unit}: DR {dr} → {final} vs {vs}',
  'game.describe.checkRowReason': '{unit} ({reason}): DR {dr} → {final} vs {vs}',
  'game.describe.checkRowReasonReversed':
    '{unit} ({reason}): DR {dr} {mod} reversed leadership → {final} vs {vs}',
  /** Whether a routing unit drew Interdiction (SK1 3.6), as `why` in the next two messages. */
  'game.describe.routInterdiction': 'Interdiction',
  /** `units` lists the interdicting units, joined by ", ". */
  'game.describe.routInterdictionBy': 'Interdiction by {units}',
  'game.describe.routNoInterdictionLowCrawl': 'no Interdiction (Low Crawl)',
  'game.describe.routNoInterdictionNotOpen': 'no Interdiction (not Open Ground)',
  'game.describe.routNoInterdictionEntrenched':
    'no Interdiction (beneath the entrenchment, ASLRB B27.41)',
  'game.describe.routNoInterdictionNoEnemy': 'no Interdiction (no enemy able to interdict)',
  'game.describe.routStep': 'Rout: {unit} to {hex} · {why}',
  'game.describe.routLowCrawl': 'Low Crawl: {unit} to {hex} · {why}',
  /** A rout's destination re-figured on entering a hex (ASLRB A10.51); `unit` is the Known enemy unit. */
  'game.describe.routRefigured': 'Destination re-figured from {hex} (ASLRB A10.51)',
  'game.describe.routRefiguredAdjacent':
    'Destination re-figured from {hex}: {hex} is ADJACENT to the {unit} (ASLRB A10.51)',
  'game.describe.routRefiguredInView':
    'Destination re-figured from {hex}: the {unit} came into view (ASLRB A10.51)',
  /** A Gun or SW changing hands, or dropped. */
  'game.describe.swManned': '{weapon} now manned by {unit}',
  'game.describe.swCarried': '{weapon} now carried by {unit}',
  'game.describe.swLeft': '{weapon} left in {hex}',
  /** Why a "?" counter came off (A12.11), as `why` in `czRemoved`. */
  'game.describe.czLost': 'it went with the last unit beneath it',
  'game.describe.czLone': 'a "?" may not stand alone (A12.1 footnote 18)',
  'game.describe.czCombined': 'two concealed stacks combined (A12.11)',
  'game.describe.czDetected': 'a Dummy found by Detection (A12.15)',
  'game.describe.czMoved': 'a Dummy moved in the open of a Good Order enemy (A12.11)',
  'game.describe.czOpen': 'a Dummy in Open Ground in enemy LOS (A12.11)',
  'game.describe.czAttacked': 'a Dummy stack attacked (A12.14)',
  'game.describe.czChecks': 'a Dummy stack failed its Morale Level 7 check (A12.14)',
  'game.describe.czShown': 'a Dummy stack could not show a real unit (A12.15)',
  'game.describe.czRemoved': 'A "?" removed ({why})',
  /** `reason` is the rules' reason, with its citation ("failed to rally under a Commissar, ASLRB A25.222"). */
  'game.describe.pieceEliminated': '{unit} eliminated ({reason})',
  /** An Acquired Target counter coming off (SK4 6.10, 6.11; ASLRB C6.5). */
  'game.describe.acqLost': '{unit} loses its Acquired Target counter',
  'game.describe.acqLostOwnFp':
    '{unit} loses its Acquired Target counter (its possessor fired its own FP, SK4 6.10)',
  /** A SW breaking down; `weapon` is the SW, or the type of a vehicle's MG ("CMG"). */
  'game.describe.swMalfunctions': '{weapon} malfunctions',
  'game.describe.swMalfunctionsFixed': "{vehicle}'s {weapon} malfunctions",
  /** A vehicle's weapon in its repair line: its Main Armament, or its MG. */
  'game.describe.repairMa': 'MA',
  'game.describe.repairMg': 'MG',
  /** A vehicle's repair dr (SK4 7.8); `weapon` is the weapon repaired ("MA", "CMG"), `dr` the roll. */
  'game.describe.repairRepaired': "{vehicle}'s {weapon} is repaired (repair dr {dr})",
  'game.describe.repairDisabled': "{vehicle}'s {weapon} is disabled for good (repair dr {dr})",
  'game.describe.repairRecalled':
    "{vehicle}'s {weapon} is disabled for good (Recalled) (repair dr {dr})",
  'game.describe.repairNone': "{vehicle}'s {weapon} stays malfunctioned (repair dr {dr})",
  /** `result` is the rules' own id of a result this list does not name. */
  'game.describe.repairOther': "{vehicle}'s {weapon} {result} (repair dr {dr})",

  /** A new CC's Ambush drs (SK1 3.8); `rolls` lists each side's dr with its drm, joined by ", ". */
  'game.describe.ccAmbushBy': 'Ambush dr in {hex}: {rolls} → {side} ambush',
  'game.describe.ccAmbushNone': 'Ambush dr in {hex}: {rolls} → no ambush',
  'game.describe.ccNoAttack': 'CC in {location} ({side}): no attack declared',
  /** A DRM that applies to one target of a CC attack only (ASLRB A4.8 EX): `drm` is signed. */
  'game.describe.ccTargetDrm': '{drm} vs {unit}',
  /**
   * A CC attack: `odds` ("1:1"), `dr` the roll with its DRM and those for some targets only, `kill` the kill number, `result`
   * the rules' result. `attack` and `defense` sum the strengths ("4-6-7 4 + 8-1 1 = 5"); `chart` names the chart behind the
   * kill number when it is not the Close Combat Chart ("Hand-to-Hand").
   */
  'game.describe.ccAttack': 'CC in {location} ({side}): {odds}, DR {dr} vs kill {kill} — {result}',
  'game.describe.ccAttackChart':
    'CC in {location} ({side}): {odds}, DR {dr} vs {chart} kill {kill} — {result}',
  'game.describe.ccAttackStrength':
    'CC in {location} ({side}): {attack} vs {defense} → {odds}, DR {dr} vs kill {kill} — {result}',
  'game.describe.ccAttackStrengthChart':
    'CC in {location} ({side}): {attack} vs {defense} → {odds}, DR {dr} vs {chart} kill {kill} — {result}',
  /** Random Selection (ASLRB A.9): a round of drs after the first; `rolls` lists each unit with its dr. */
  'game.describe.randomSelectionTie': 'tie, re-roll: {rolls}',
  'game.describe.randomSelectionNext': 'next: {rolls}',
  /** `what` is what the selection is for, `rounds` its rounds joined by " · ", `picked` the units selected. */
  'game.describe.randomSelection': '{what}, Random Selection (highest dr): {rounds}',
  'game.describe.randomSelectionPicked':
    '{what}, Random Selection (highest dr): {rounds} → {picked}',
  /** Interdiction (SK1 3.6): its outcome. */
  'game.describe.interdictionEliminated': 'eliminated',
  'game.describe.interdictionCasualty': 'Casualty Reduction',
  'game.describe.interdictionPinned': 'pinned: the rout ends here',
  'game.describe.interdictionPassed': 'passed',
  /** `dr` is the NMC's DR, `morale` the unit's broken morale, `outcome` one of the four above. */
  'game.describe.interdiction': 'Interdiction: {unit} — NMC, DR {dr} → {outcome}',
  'game.describe.interdictionMorale':
    'Interdiction: {unit} — NMC, DR {dr} vs broken morale {morale} → {outcome}',
  'game.describe.interdictionEntering':
    'Interdiction: {unit} entering {hex} — NMC, DR {dr} → {outcome}',
  'game.describe.interdictionEnteringMorale':
    'Interdiction: {unit} entering {hex} — NMC, DR {dr} vs broken morale {morale} → {outcome}',
  /** A force's entry dr; `need` is what it needs ("< 3", "≤ 2"). */
  'game.describe.entryDrEnters': '{force}: entry dr {dr} (needs {need}) → enters this turn',
  'game.describe.entryDrNotEnters':
    '{force}: entry dr {dr} (needs {need}) → does not enter this turn',
  /** Smoke and WP grenades (ASLRB A24.1, A24.3); `location` is where they go, `need` the dr they need. */
  'game.describe.grenadesSmokeUnseen':
    'Smoke grenades by a unit out of sight into {location}: dr {dr}',
  'game.describe.grenadesWpUnseen': 'WP grenades by a unit out of sight into {location}: dr {dr}',
  'game.describe.grenadesSmokePlaced':
    'Smoke grenades by {unit} into {location}: dr {dr} (needs ≤ {need}) → Smoke placed',
  'game.describe.grenadesSmokeNone':
    'Smoke grenades by {unit} into {location}: dr {dr} (needs ≤ {need}) → no Smoke',
  'game.describe.grenadesWpPlaced':
    'WP grenades by {unit} into {location}: dr {dr} (needs ≤ {need}) → WP placed (+1)',
  'game.describe.grenadesWpNone':
    'WP grenades by {unit} into {location}: dr {dr} (needs ≤ {need}) → no WP',
  /** A grenade thrown up a stairwell or a Crest Line (ASLRB A24.1): where it goes. */
  'game.describe.grenadeUpSmoke':
    'Subsequent dr {dr} (1–3 to place it up): the Smoke goes into {location} (ASLRB A24.1)',
  'game.describe.grenadeBackSmoke':
    'Subsequent dr {dr} (1–3 to place it up): the Smoke goes into its own Location, {location} (ASLRB A24.1)',
  'game.describe.grenadeUpWp':
    'Subsequent dr {dr} (1–3 to place it up): the WP goes into {location} (ASLRB A24.1)',
  'game.describe.grenadeBackWp':
    'Subsequent dr {dr} (1–3 to place it up): the WP goes into its own Location, {location} (ASLRB A24.1)',
  /** A wound's severity dr (A17.11); `cause` is the attack that caused it. */
  'game.describe.woundSeverityDr': 'Wound severity dr {dr} ({cause})',
  /** The same for a Sniper attack: `cause` is "Sniper attack, A14.3, A17.11". */
  'game.describe.woundSeveritySniper': 'Wound severity dr {dr} (a {cause})',
  /** Another roll (Smoke, Recovery, Repair, Ambush…); `label` is the rules' own label of the roll, `dice` the dr joined by ", ". */
  'game.describe.rollDr': '{label}: DR {dr}',
  'game.describe.rollDrSmall': '{label}: dr {dice}',
  /** `reason` is the rules' own reason the game ended. */
  'game.describe.gameOverWin': 'Game over — {side} win ({reason})',
  'game.describe.gameOverDraw': 'Game over — draw ({reason})',

  /** A counter exchanged for another; `unit` is the old counter, `counter` the new one's name ("4-4-7"). */
  'game.describe.replacedCommissarSub': '{unit} is made a {counter} (A25.22)',
  'game.describe.replacedCommissarCr':
    'Failed to rally under the Commissar, Casualty Reduction (A25.222): {unit} becomes {counter}',
  'game.describe.replacedBecomes': '{unit} becomes {counter}',
  'game.describe.replacedCr': 'Casualty Reduction: {unit} becomes {counter}',
  'game.describe.replacedCommissar':
    'Failed to rally under the Commissar (A25.222): {unit} becomes {counter}',
  'game.describe.replacedRally':
    'Failed to rally under a Japanese leader (SK4 8.1.7): {unit} becomes {counter}',
  /** A squad split into two half-squads at setup; `rule` is the SSR that says so. */
  'game.describe.deployedAsTwo': '{squad} deployed as two {hs}',
  'game.describe.deployedAsTwoRule': '{rule}: {squad} deployed as two {hs}',
  /** `failedBy` is how much the MC was failed by, `elr` the side's ELR. */
  'game.describe.elrReplaced': 'ELR: {unit} becomes {counter} (failed by {failedBy}, ELR {elr})',
  /** Leader Creation (SK1 3.2.1); `dr` is the roll, `leader` the leader created, `why` the rules' reason. */
  'game.describe.leaderCreated': 'Leader Creation for {unit}: dr {dr} — {leader} created',
  'game.describe.leaderNotCreatedWhy': 'Leader Creation for {unit}: dr {dr} — no leader: {why}',
  'game.describe.leaderNotCreated': 'Leader Creation for {unit}: dr {dr} — no leader',
  /** Fortified buildings at setup (SSR); `side` is the side's name, `locations` the Locations, joined by ", ". */
  'game.describe.fortifiedLocations': '{side} fortified {locations} (SSR)',
  'game.describe.fortifiedLocationsSecret': {
    one: '{side} secretly designated {count} Fortified Building Location (SSR)',
    other: '{side} secretly designated {count} Fortified Building Locations (SSR)',
  },
  /** `buildings` lists the buildings, each by its hexes joined by "/", joined by ", ". */
  'game.describe.fortifiedBuildings': '{side} fortified building {buildings} (SSR)',
  'game.describe.fortifiedBuildingsSecret': {
    one: '{side} secretly designated {count} fortified building (SSR)',
    other: '{side} secretly designated {count} fortified buildings (SSR)',
  },
  /** `wire` lists the hexes with Wire, `units` the units, joined by ", ". */
  'game.describe.wireBypassRefused':
    'Wire in {wire}: {units} cannot bypass {hex} (ASLRB B26.44); nothing is spent and the move goes on',
  'game.describe.wireVehicleRefused':
    '{vehicle} finds Wire in {hex}: nothing is spent, and entering it costs its Wire MP and a Bog Check (ASLRB B26.43)',
  /** A vehicle stopped by an entrenchment in the hex it would enter. */
  'game.describe.entVehicleDitch':
    '{vehicle} finds an A-T Ditch: no vehicle may enter it (ASLRB B27.56) in {hex}; nothing is spent',
  'game.describe.entVehicleFoxhole':
    '{vehicle} finds a foxhole: entering its hex costs an Armored Car 2 MP more (ASLRB B27.43) in {hex}; nothing is spent',
  'game.describe.entVehicleTrench':
    '{vehicle} finds a trench: no wheeled vehicle or halftrack may enter its hex (ASLRB B27.55) in {hex}; nothing is spent',
  /** A move refused at a Fortified Building Location; `where` is the Location, `units` the units, joined by ", ". */
  'game.describe.fortifiedGunRefused':
    '{units} cannot push the Gun into {where}: a Fortified Building Location (ASLRB B23.93); the MF are spent where they stand and the move is over',
  'game.describe.fortifiedAdvanceRefused':
    '{where} is a Fortified Building Location held by an unpinned Good Order squad: {units} stays put and loses its advance (ASLRB B23.922)',
  'game.describe.fortifiedMoveRefused':
    '{where} is a Fortified Building Location held by an unpinned Good Order squad: {units} stops short, the MF spent where it stands, and its move is over (ASLRB B23.922)',
  /** A Breach (ASLRB B23.9221); `hexside` is the hexside by its two hexes ("B5/B6"). */
  'game.describe.breachDeclared':
    '{unit} places a DC against the {hexside} hexside to Breach it (1 MF, ASLRB B23.9221)',
  'game.describe.breachDud':
    'Breach attempt on the {hexside} hexside: the DC fails to detonate (DR {dr})',
  /** `dr` is the DR, with its DRM when any ("5+3=8 +1"); `result` the IFT result ("1KIA", "no effect"). */
  'game.describe.breachBreached':
    'Breach attempt on the {hexside} hexside: DR {dr} — {result}: the hexside is Breached',
  'game.describe.breachUnfortified':
    'Breach attempt on the {hexside} hexside: DR {dr} — {result}: no Breach: {hex} is not a Fortified Building Location, and the DC attacks only as Area Fire (ASLRB B23.9221)',
  'game.describe.breachHolds':
    'Breach attempt on the {hexside} hexside: DR {dr} — {result}: the wall holds',
  'game.describe.breachOpen':
    'Breach: the {hexside} hexside is open: Infantry may enter through it (ASLRB B23.9221)',
  /** Breached by a HE KIA (ASLRB B23.911). */
  'game.describe.breachOpenHe':
    'Breach: the {hexside} hexside is open (a HE KIA): Infantry may enter through it (ASLRB B23.9221)',
  'game.describe.breachOpenLevel':
    'Breach: the {hexside} hexside at level {level} is open: Infantry may enter through it (ASLRB B23.9221)',
  'game.describe.breachOpenLevelHe':
    'Breach: the {hexside} hexside at level {level} is open (a HE KIA): Infantry may enter through it (ASLRB B23.9221)',

  /** Rout (ASLRB A10.5). */
  'game.describe.routDesignates': 'Rout: {unit} designates {hex} as its destination (ASLRB A10.51)',
  'game.describe.routReopened':
    'Rout: {unit} may not end its rout in {hex} beside an enemy unit made Known there: it must rout on with the MF it has left (ASLRB A10.533, A12.32, A10.51)',
  /** Voluntary Break (A10.41); `by` is the enemy unit that allows it. */
  'game.describe.volBreakRange':
    '{unit} breaks voluntarily (A10.41): in the LOS and Normal Range of {by}; DM, it may rout',
  'game.describe.volBreakAdjacent':
    '{unit} breaks voluntarily (A10.41): ADJACENT to {by}; DM, it may rout',
  /** The "?" that permitted a Voluntary Break, named by its hex as every seat sees it. */
  'game.describe.volBreakByCz': 'a "?" in {hex}',
  /** `locs` lists the hexes of the "?" stacks, joined by ", ". */
  'game.describe.volBreakRefused':
    '{unit} may not break voluntarily: the "?" ADJACENT in {locs} held no unit, only Dummies, and a Dummy permits no Voluntary Break (ASLRB A10.41, A12.11); it stays as it was',
  /** `failedBy` is how much the MC was failed by. */
  'game.describe.disrupted':
    '{unit} Disrupted (failed by {failedBy}, ELR {elr}; no lower unit to Replace it, A19.12): no Self-Rally, surrenders to an ADJACENT Good Order enemy',
  /** `side` is a side's name (plural verb: "the British make"). */
  'game.describe.gurkhaHandToHand':
    "{side} make the Close Combat in {hex} Hand-to-Hand (Gurkhas, A25.43): red Kill Numbers for both sides while the Melee lasts; -1 to an armed, unpinned Gurkha's attack on Infantry (J2.31)",
  /** `why` is the rules engine's reason. */
  'game.describe.notDisrupted': '{unit} only broken (failed by {failedBy}, ELR {elr}): {why}',
  /** Why units surrender (ASLRB A20.21); the `why` of the next message. */
  'game.describe.surrenderRout':
    'it could not rout away without Interdiction or Low Crawl (A20.21)',
  'game.describe.surrenderDisrupted':
    'Disrupted, it surrenders despite any rout path (A19.12, A20.21)',
  'game.describe.surrenderEncircled':
    'Encircled, it surrenders despite any rout path (A7.7, A20.21)',
  'game.describe.surrenderDisruptedSame':
    'Disrupted, in a Location with a Good Order enemy (A19.12)',
  'game.describe.surrenderFailure': 'its rout failed beside the enemy (A10.5, A20.21)',
  'game.describe.surrenderHeatOfBattle':
    'Heat of Battle Surrender, as if in the same Location (A15.5, A20.21)',
  /** `units` lists the units, joined by ", "; `count` is their number. */
  'game.describe.surrender': {
    one: '{units} in {hex} surrenders: {why}',
    other: '{units} in {hex} surrender: {why}',
  },
  /** Heat of Battle (ASLRB A15). A result barred; `result` is a Heat of Battle result ("hero"), `why` the rules engine's reason. */
  'game.describe.hobBarred': 'no {result}: {why}',
  /** `source` is the check that rolled the Original 2 ("MC"); `dr` the DR with its DRM notes; `results` lists the results, joined by ", "; `rules` lists rule references. */
  'game.describe.hobOriginal2':
    'Original 2 on the {source} of {unit}: Heat of Battle DR {dr} = {final}: {results} ({rules})',
  /** `from` and `to` are Heat of Battle results; `why` is the rules engine's reason. */
  'game.describe.hobOriginal2Treated':
    'Original 2 on the {source} of {unit}: Heat of Battle DR {dr} = {final}: {results} ({from} treated as {to}: {why}) ({rules})',
  /** A row of the log's detail table: its label, then its value. */
  'game.describe.hobRow': 'Heat of Battle',
  'game.describe.hobRowValue': '{unit}: DR {dr} → {final}',
  /** Battle Hardening (A15.3); `to` is the counter it becomes. */
  'game.describe.hobHardensFanatic': '{unit} Battle Hardens: Fanatic (A15.3, A10.8)',
  'game.describe.hobHardensTo': '{unit} Battle Hardens to a {to} (A15.3)',
  'game.describe.hobRefusesFanatic': '{unit} refuses Battle Hardening to Fanatic (A15.3)',
  'game.describe.hobRefusesTo': '{unit} refuses Battle Hardening to a {to} (A15.3)',
  /** Battlefield Integrity (ASLRB A16); `unit` is the unit lost, or "a unit" (next message) when it is hidden. */
  'game.describe.integrityLossReduced':
    '{side} Casualty Tally +{bpv} BPV ({unit} Reduced to a HS): {tally} of an Integrity Base of {base} (A16.1, A16.11)',
  'game.describe.integrityLossCaptured':
    '{side} Casualty Tally +{bpv} BPV ({unit} captured): {tally} of an Integrity Base of {base} (A16.1, A16.11)',
  'game.describe.integrityLossEliminated':
    '{side} Casualty Tally +{bpv} BPV ({unit} eliminated): {tally} of an Integrity Base of {base} (A16.1, A16.11)',
  'game.describe.integrityAUnit': 'a unit',
  /** An Integrity Check's result; further lowered ELRs may follow it (", underlined Morale 4 → 3"). */
  'game.describe.integrityElr': 'ELR {from} → {to}',
  'game.describe.integrityElrLowered': 'ELR lowered',
  'game.describe.integrityAlreadyZero': 'ELR lowered (already 0, A16.21)',
  'game.describe.integrityUnderlined': 'underlined Morale',
  'game.describe.integrityNoLoss': 'no ELR loss',
  /** `dr` is the DR, `cases` its DRM cases, `result` one of the results above. */
  'game.describe.integrityCheck':
    '{side} Integrity Check: DR {dr} {cases} = {final}: {result} (A16.2)',
  'game.describe.integrityCheckLowered':
    '{side} Integrity Check: DR {dr} {cases} = {final}: {result} (A16.2, A16.21)',
  /** A row of the log's detail table: its label, then its value. */
  'game.describe.integrityRow': 'Integrity Check',
  'game.describe.integrityRowValue': '{side}: DR {dr} → {final}',
  'game.describe.integrityBase':
    '{side} reinforcements: {bpv} MMC BPV received; the Integrity Base +{added} to {base} (A16.12)',
  'game.describe.integrityBaseArmor':
    '{side} reinforcements: {bpv} MMC BPV and armor received; the Integrity Base +{added} to {base} (A16.12)',
  /** Regaining ELR (A16.3). */
  'game.describe.regainDeclinesHardening':
    "{side} declines to attempt to regain ELR after a leader's Battle Hardening (A16.3)",
  'game.describe.regainDeclinesReinforcements':
    '{side} declines to attempt to regain ELR on receiving reinforcements (A16.3)',
  /** `dr` is the DR with its DRM cases; `result` one of the results below. */
  'game.describe.regainAttemptHardening':
    "{side} attempt to regain ELR after a leader's Battle Hardening: DR {dr} = {final}: {result} (A16.3)",
  'game.describe.regainAttemptReinforcements':
    '{side} attempt to regain ELR on receiving reinforcements: DR {dr} = {final}: {result} (A16.3)',
  'game.describe.regainElrCleared':
    'ELR {from} → {to}; the +{cleared} Integrity Base Loss DRM cleared',
  'game.describe.regainNoElrLost': 'no ELR lost',
  'game.describe.regainNoElrLostCleared':
    'no ELR lost; the +{cleared} Integrity Base Loss DRM cleared',
  'game.describe.regainFails': 'fails',
  /** A row of the log's detail table: its label, then its value. */
  'game.describe.regainRow': 'Regain ELR',
  'game.describe.regainRowValue': '{side}: DR {dr} → {final} (≤ 2)',
  /** Heroes (A15.2); `why` is the rules engine's reason. */
  'game.describe.hobHeroCreated':
    'Heat of Battle: {unit} creates a hero (1-4-9) in its Location (A15.21)',
  'game.describe.hobNoHero': 'Heat of Battle: no hero for {unit} (A15.21)',
  'game.describe.hobNoHeroWhy': 'Heat of Battle: no hero for {unit}: {why} (A15.21)',
  'game.describe.hobHeroic':
    'Heat of Battle: {unit} becomes heroic: rallied, Morale 9 or his own, -1 to any attack he is part of (A15.21, A15.24)',
  /** `receivers` lists the enemy units, joined by " or ". */
  'game.describe.hobSurrenders':
    'Heat of Battle: {unit} is broken and Disrupted and surrenders to {receivers} (A15.5, A19.12)',
  'game.describe.hobSurrenderNoOne':
    'Heat of Battle: {unit} is broken and Disrupted; no ADJACENT Good Order armed enemy to surrender to (A15.5, A19.12)',
  /** Berserk (A15.4); `why` is the cause, as the rules engine names it. */
  'game.describe.berserk':
    '{unit} goes berserk: Morale 10, 8 MF; it charges the nearest Known enemy (A15.4, A15.43)',
  'game.describe.berserkWhy':
    '{unit} goes berserk ({why}): Morale 10, 8 MF; it charges the nearest Known enemy (A15.4, A15.43)',
  /** `dr` is the DR with its DRM. */
  'game.describe.berserkTcPasses':
    '{leader} is berserk: {unit} takes a Berserk TC: DR {dr} = {final} vs {morale}: passes, berserk with him (A15.41)',
  'game.describe.berserkTcFails':
    '{leader} is berserk: {unit} takes a Berserk TC: DR {dr} = {final} vs {morale}: fails, stays as it is (A15.41)',
  'game.describe.berserkEnded': '{unit} is no longer berserk (A15.46)',
  'game.describe.berserkEndedWhy': '{unit} is no longer berserk: {why} (A15.46)',
  /** The berserk charge's target, the `to` of the messages below; `locs` lists Locations, joined by " and ". */
  'game.describe.chargeToEquidistant':
    'the nearest Known enemy, equidistant in {locs}: the owner picks one',
  'game.describe.chargeToNearest': 'the nearest Known enemy in {loc}',
  /** `units` lists the charging units, joined by ", "; `count` is their number. */
  'game.describe.chargePicked': {
    one: 'Berserk: {units} charges {target}, picked among the equidistant targets (A15.43)',
    other: 'Berserk: {units} charge {target}, picked among the equidistant targets (A15.43)',
  },
  'game.describe.chargeRetarget': {
    one: 'Berserk: {units} now charges {to}, closer than before (A15.431)',
    other: 'Berserk: {units} now charge {to}, closer than before (A15.431)',
  },
  'game.describe.charge': {
    one: 'Berserk: {units} charges {to} (A15.43)',
    other: 'Berserk: {units} charge {to} (A15.43)',
  },
  'game.describe.chargeMoving': {
    one: 'Berserk: {units} charges {to}, berserk while moving (A15.43)',
    other: 'Berserk: {units} charge {to}, berserk while moving (A15.43)',
  },
  /** `sw` is the weapon's name; `why` the rules engine's reason. */
  'game.describe.chargeDropped': '{unit} drops the {sw}: {why}',
  'game.describe.chargeDroppedRule': '{unit} drops the {sw} (A15.431)',
  /** `sw` lists the weapons kept, joined by ", ". */
  'game.describe.chargeKept': '{unit} keeps the {sw} for its charge (A15.431)',
  'game.describe.chargeKeptNone': '{unit} keeps no SW for its charge (A15.431)',

  /** A MOL Check; `roll` is the dr, with its signed DRM and the final dr when modified ("2 +1 = 3"). */
  'game.describe.molCheckNone':
    '{unit} MOL Check: dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → no MOL',
  'game.describe.molCheckNoAttack':
    '{unit} MOL Check: dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → no MOL and no attack: a HS, crew or SMC that fails may not attack at all (ASLRB A22.611)',
  'game.describe.molCheckAfvNone':
    "{unit} MOL Check: dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → no MOL: the attack, less the MOL's 4 FP, is made on every non-armored unit in the Location (ASLRB A22.612)",
  'game.describe.molCheckFp':
    '{unit} MOL Check: dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → MOL: +4 FP',
  'game.describe.molCheckAfv':
    "{unit} MOL Check: dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → MOL: the attack's DR is its To Kill DR vs the AFV (ASLRB A22.612)",
  'game.describe.molCheckKindlingNone':
    '{unit} MOL Check (Kindling): dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → no MOL: the attempt goes on with no DRM (ASLRB A22.613)',
  'game.describe.molCheckKindling':
    '{unit} MOL Check (Kindling): dr {roll} (final 1-3 has a MOL, ASLRB A22.611) → MOL: +2 to its Kindling DR (ASLRB A22.613)',
  /** A Thrown DC; `drm` is its DRM ("+2", or "+2 +1 (AFPh)"), `ownDrm` that of the attack on the thrower's own Location ("+3", "+3 +1"). */
  'game.describe.dcThrow':
    '{thrower} Throws a DC at {hex} ({mode}; X# {x}): {drm}; then its own Location {from}, {ownDrm} (ASLRB A23.6)',
  /** `reason` is why the thrower's own Location is not attacked, as the engine says it. */
  'game.describe.dcThrowSpared':
    '{thrower} Throws a DC at {hex} ({mode}; X# {x}): {drm}; its own Location is not attacked: {reason} (ASLRB A23.6)',
  'game.describe.dcThrowVehicle':
    '{thrower} Throws a DC at {hex} at {vehicle} ({mode}; X# {x}): the Position DR {drm}; then its own Location {from}, {ownDrm} (ASLRB A23.6)',
  'game.describe.dcThrowVehicleSpared':
    '{thrower} Throws a DC at {hex} at {vehicle} ({mode}; X# {x}): the Position DR {drm}; its own Location is not attacked: {reason} (ASLRB A23.6)',
  'game.describe.dcMalfunction':
    'The Thrown DC malfunctions: DR {dr} ≥ X# {x}; it is removed without detonating, and nothing is attacked (ASLRB A23.4)',
  'game.describe.dcMalfunctionToKill':
    'The Thrown DC malfunctions: To Kill DR {dr} ≥ X# {x}; it is removed without detonating, and nothing is attacked (ASLRB A23.4)',
  'game.describe.dcSet':
    '{setter} Sets a DC in {loc}: all of its MF ({mf}) as Hazardous Movement (ASLRB A23.7, A4.62)',
  'game.describe.dcSetAssisted':
    '{setter} Sets a DC in {loc}, {leader} assisting: all of its MF ({mf}) as Hazardous Movement (ASLRB A23.7, A4.62)',
  /** `why` is the setter's state, as the engine says it. */
  'game.describe.dcSetDrWhy': '{unit} was {why} before its dr: the DC is not Set (ASLRB A23.7)',
  'game.describe.dcSetDrUnrolledSet': 'Set DC dr: the DC is Set (ASLRB A23.7)',
  'game.describe.dcSetDrUnrolledNotSet': 'Set DC dr: the DC is not Set (ASLRB A23.7)',
  'game.describe.dcSetDrSet': 'Set DC dr {dr} vs US# {us}: the DC is Set (ASLRB A23.7)',
  'game.describe.dcSetDrNotSet':
    'Set DC dr {dr} vs US# {us}: the DC is not Set; it stays with its unit (ASLRB A23.7)',
  /** `drm` is the assisting leader's signed modifier. */
  'game.describe.dcSetDrLeaderSet':
    'Set DC dr {dr} {drm} ({leader}) vs US# {us}: the DC is Set (ASLRB A23.7)',
  'game.describe.dcSetDrLeaderNotSet':
    'Set DC dr {dr} {drm} ({leader}) vs US# {us}: the DC is not Set; it stays with its unit (ASLRB A23.7)',
  'game.describe.dcSetPlaced': 'Set DC in {loc}: Set (ASLRB A23.7)',
  'game.describe.dcSetPlacedSsr': 'Set DC in {loc}: Set before play (ASLRB A23.7)',
  'game.describe.dcSetPlacedHidden': 'Set DC in {loc}: Set before play, hidden (ASLRB A23.7)',
  'game.describe.dcSetPlacedDetonator': 'Set DC in {loc}: Set; detonator {detonator} (ASLRB A23.7)',
  'game.describe.dcSetPlacedSsrDetonator':
    'Set DC in {loc}: Set before play; detonator {detonator} (ASLRB A23.7)',
  'game.describe.dcSetPlacedHiddenDetonator':
    'Set DC in {loc}: Set before play, hidden; detonator {detonator} (ASLRB A23.7)',
  /** `reason` is why it is removed, as the engine says it. */
  'game.describe.dcSetRemoved': 'Set DC in {loc} removed: {reason} (ASLRB A23.72)',
  'game.describe.dcSetRevealedSearch':
    'A hidden Set DC in {loc} is revealed (Searching; ASLRB A23.72)',
  'game.describe.dcSetRevealedDetonation':
    'A hidden Set DC in {loc} is revealed (its detonation; ASLRB A23.72)',
  /** A Set DC detonated; `who` is the detonator, with its Location in parentheses, or the message below; `dr` the DR with its signed DRM. */
  'game.describe.dcDetonatePassed':
    '{who} detonates the Set DC in {loc} ({mode}): NTC DR {dr} — passed: it detonates (ASLRB A23.7)',
  'game.describe.dcDetonateFailed':
    '{who} detonates the Set DC in {loc} ({mode}): NTC DR {dr} — failed: no detonation; the attempt was its use of a SW (ASLRB A23.7)',
  'game.describe.dcDetonateVsPassed':
    '{who} detonates the Set DC in {loc} ({mode}): NTC DR {dr} vs {morale} — passed: it detonates (ASLRB A23.7)',
  'game.describe.dcDetonateVsFailed':
    '{who} detonates the Set DC in {loc} ({mode}): NTC DR {dr} vs {morale} — failed: no detonation; the attempt was its use of a SW (ASLRB A23.7)',
  /** The detonator when the log does not name it, as the subject of the messages above. */
  'game.describe.dcDetonateItsDetonator': 'its detonator',
  'game.describe.dcSetMalfunction':
    'The Set DC malfunctions: DR {dr} ≥ X# {x}; it is removed without detonating (ASLRB A23.7)',
  /** `count` is the number of enemy Infantry units there, added to the DR. */
  'game.describe.dcSetMalfunctionEnemies': {
    one: 'The Set DC malfunctions: DR {dr} +{count} (enemy Infantry unit there) ≥ X# {x}; it is removed without detonating (ASLRB A23.7)',
    other:
      'The Set DC malfunctions: DR {dr} +{count} (enemy Infantry units there) ≥ X# {x}; it is removed without detonating (ASLRB A23.7)',
  },
  /** `result` is the IFT result in its chart form ("1KIA"). */
  'game.describe.dcSetDestroyed':
    'Random SW Destruction of the Set DC in {loc}: dr {dr} on the {column} column: {result}, eliminated (ASLRB A9.74, A23.72)',
  'game.describe.dcSetSurvives':
    'Random SW Destruction of the Set DC in {loc}: dr {dr} on the {column} column: it survives (ASLRB A9.74, A23.72)',
  /** `units` are the HS, joined by " or ". */
  'game.describe.dcDetonatorChoose':
    'Set DC detonator Deployed: record which HS keeps the ability, {units} (Q&A to ASLRB A23.7)',
  'game.describe.dcDetonatorRecorded': 'Set DC detonator recorded: {unit} (Q&A to ASLRB A23.7)',
  'game.describe.dcDetonatorNone':
    'The Set DC has no detonator any more: the ability is never transferred (Q&A to ASLRB A23.7)',
  'game.describe.molTkNegated':
    "MOL coloured dr 6: {thrower}'s To Kill attempt is negated, and no Collateral Attack (ASLRB A22.612)",
  /** The MOL's colored dr; `what` is what it did, one of the three messages below. */
  'game.describe.molColoured': 'MOL coloured dr {colored}: {what} (ASLRB A22.6111)',
  'game.describe.molColouredFlame':
    'MOL coloured dr {colored}: {what}; a Flame in {loc} (ASLRB A22.6111)',
  /** `white` is the white dr, with its DRM and the final dr when modified ("4 -1 = 3"); `why` the DRM's causes, joined by ", ". */
  'game.describe.molColouredNoFlame':
    'MOL coloured dr {colored}: {what}; no Flame in {loc} (white dr {white}) (ASLRB A22.6111)',
  'game.describe.molColouredNoFlameWhy':
    'MOL coloured dr {colored}: {what}; no Flame in {loc} (white dr {white}: {why}) (ASLRB A22.6111)',
  'game.describe.molColouredVoidedBreaks': "{thrower}'s FP and the MOL voided, {thrower} breaks",
  'game.describe.molColouredVoidedBerserk':
    "{thrower}'s FP and the MOL voided (berserk: unaffected)",
  'game.describe.molColouredAlight': 'the MOL sets the target alight',
  /** A Panzerfaust check; `roll` is the dr, with its signed DRM and the final dr when modified ("2 +1 = 3"). */
  'game.describe.pfCheckFires':
    '{unit} Panzerfaust check: dr {roll} (final 1-3 finds a PF) → has a PF and fires it',
  'game.describe.pfCheckNone': '{unit} Panzerfaust check: dr {roll} (final 1-3 finds a PF) → no PF',
  'game.describe.pfCheckPinned':
    '{unit} Panzerfaust check: dr {roll} (final 1-3 finds a PF) → no PF, pinned (original 6)',
  'game.describe.pfCheckBroken':
    '{unit} Panzerfaust check: dr {roll} (final 1-3 finds a PF) → no PF, broken (original 6 while pinned)',

  /** Row labels of an expanded ordnance shot. */
  'game.describe.rowTarget': 'Target',
  'game.describe.rowToHit': 'To Hit',
  'game.describe.rowDrm': 'DRM',
  /** An ordnance shot's outcome (SK2); `ammo` is the ammunition it lacked. */
  'game.describe.shotNoAmmo': 'no {ammo}',
  'game.describe.shotCriticalHit': 'CRITICAL HIT',
  'game.describe.shotHit': 'HIT',
  'game.describe.shotMiss': 'miss',
  /** A hit with a "?" in the hex (Case K): `result` is one of the outcomes above, `th` the "?"'s To Hit number. */
  'game.describe.shotCaseKHit':
    '{result}; the "?" there on TH {th} (Case K, ASLRB A12.13): hit too',
  'game.describe.shotCaseKNotHit':
    '{result}; the "?" there on TH {th} (Case K, ASLRB A12.13): not hit',
  /**
   * An ordnance shot: `type` is the Target Type and the ammunition ("ITT, Smoke"), `th` the To Hit number ("red": a red TH#),
   * `dr` the dice ("5+3=8"), `drm` the signed DRM, `final` the final DR, `result` its outcome.
   */
  /** The weapon of a shot, with who fired it where it is not its own crew; `firer` and `helper` are the units. */
  'game.describe.shotFiredByPair': '{weapon} (fired by {firer} and {helper} as a non-qualified MMC, A21.13)',
  'game.describe.shotFiredAsLightMortar': '{weapon} (fired by {firer} alone as a light mortar: no Multiple ROF, C9.2)',
  'game.describe.shotFiredByHero': '{weapon} (fired by {firer} as a hero, as if captured and fired by an enemy crew, A15.23)',
  'game.describe.shot':
    '{weapon} at {target} ({type}, range {range}): TH {th}, DR {dr} {drm} → {final}: {result}',
  'game.describe.shotRed':
    '{weapon} at {target} ({type}, range {range}): TH {th} (red), DR {dr} {drm} → {final}: {result}',
  'game.describe.shotIntensive':
    'Intensive Fire: {weapon} at {target} ({type}, range {range}): TH {th}, DR {dr} {drm} → {final}: {result}',
  'game.describe.shotIntensiveRed':
    'Intensive Fire: {weapon} at {target} ({type}, range {range}): TH {th} (red), DR {dr} {drm} → {final}: {result}',
  /** `notes` lists the To Hit DRM, joined by ", ". */
  'game.describe.shotThDrm': 'TH DRM: {notes}',
  /** The title of an expanded ordnance shot. */
  'game.describe.shotTitle': '{weapon} → {target} · To Hit',
  'game.describe.shotTitleIntensive': '{weapon} → {target} · Intensive Fire',
  'game.describe.shotRowTarget': '{type}, range {range}',
  'game.describe.shotRowTh': 'TH {th}',
  'game.describe.shotRowThRed': 'TH {th} (red)',
  'game.describe.shotRowResult': 'final DR {final} vs TH {th}',
  /** Ammunition depletion (SK4 6.2): `ammo` is the ammunition, `n` the Depletion Number, `dr` the original To Hit DR. */
  'game.describe.depletionKept':
    '{ammo} depletion {n}, original DR {dr}: the Gun has {ammo} and may try for it again',
  'game.describe.depletionLast':
    '{ammo} depletion {n}, original DR {dr}: the Gun has {ammo} for this shot only and is now out of it',
  'game.describe.depletionNever':
    '{ammo} depletion {n}, original DR {dr}: the Gun never had {ammo} and has not fired',
  'game.describe.depletionMalf':
    '{ammo} depletion {n}, original DR {dr}: the Gun malfunctions and is out of {ammo}',
  /** `result` is the rules' own name for the outcome. */
  'game.describe.depletionOther': '{ammo} depletion {n}, original DR {dr}: {result}',
  /** Smoke or WP placed by a Gun; `hindrance` is the counter's Hindrance. */
  'game.describe.smokePlaced': 'Smoke placed in {hex} (+{hindrance} Hindrance)',
  'game.describe.smokePlacedDispersed': 'Dispersed Smoke placed in {hex} (+{hindrance} Hindrance)',
  'game.describe.smokePlacedWp': 'WP placed in {hex} (+{hindrance} Hindrance)',
  'game.describe.smokePlacedWpDispersed': 'Dispersed WP placed in {hex} (+{hindrance} Hindrance)',
  /** Full ASL: every unit in a WP Location takes a NMC (ASLRB A24.31); `units` lists them, joined by ", ". */
  'game.describe.wpNmc': 'WP in {location}: {units} take a NMC, TEM subtracted (ASLRB A24.31)',
  'game.describe.wpNmcCh':
    'WP in {location}: {units} take a NMC, TEM subtracted: Critical Hit, TEM added (ASLRB A24.31)',
  'game.describe.wpNmcAirBurst':
    'WP in {location}: {units} take a NMC, TEM subtracted: Air Burst, TEM added (ASLRB A24.31)',
  'game.describe.wpNmcGrenade':
    'WP in {location}: {units} take a NMC, TEM subtracted (a colored 6: Critical Hit, TEM added) (ASLRB A24.31)',
  'game.describe.wpNmcNone': 'WP in {location}: no unit takes a NMC (ASLRB A24.31)',
  /** A WP hit; `mod` is the NMC's signed modifier. */
  'game.describe.wpHit': 'WP hit: {units} take a NMC',
  'game.describe.wpHitAirBurst': 'WP hit: {units} take a NMC ({mod}, Air Burst)',
  'game.describe.wpHitCh': 'WP hit: {units} take a NMC ({mod}, Critical Hit: TEM added)',
  'game.describe.wpHitTem': 'WP hit: {units} take a NMC ({mod}: TEM subtracted)',
  /** A shot with no LOS: `target` is the hex (with the ammunition, in brackets, when one was chosen), `blockedBy` what blocks it. */
  'game.describe.noLosNoAmmo':
    '{weapon} at {target}: no LOS ({blockedBy}) — and no ammo: it has not fired',
  'game.describe.noLosFired':
    '{weapon} at {target}: no LOS ({blockedBy}) — the Gun has fired for nothing',
  /** `dr` is the To Hit DR, which still counts for breakdown, depletion and ROF. */
  'game.describe.noLosFiredDr':
    '{weapon} at {target}: no LOS ({blockedBy}) — the Gun has fired for nothing (TH DR {dr} for breakdown, depletion and ROF)',
  /** A Gun's Rate of Fire (SK4 1.2.4.1): `colored` is the colored dr, `rof` the Gun's ROF, `why` why it lost it. */
  'game.describe.gunRofKept':
    '{weapon} keeps ROF (colored dr {colored} ≤ {rof}): it may fire again this phase',
  'game.describe.gunRofLostExceeded': '{weapon} loses ROF: colored dr {colored} > {rof}',
  'game.describe.gunRofLost': '{weapon} loses ROF',
  'game.describe.gunRofLostWhy': '{weapon} loses ROF: {why}',
  /** A Defensive First Fire hit by a Gun that used Intensive Fire or malfunctioned leaves no Residual FP (SK4 3.3.5). */
  'game.describe.gunRofLostNoResidualIntensive':
    '{weapon} loses ROF: {why}; no Residual FP (Intensive Fire leaves none)',
  'game.describe.gunRofLostNoResidualMalfunction':
    '{weapon} loses ROF: {why}; no Residual FP (a malfunctioned Weapon leaves none)',
  /** Acquired Target (SK4 6.10): `level` is the counter's value (1 or 2), `units` the units acquired, joined by ", ". */
  'game.describe.acquiredHex':
    '{weapon} acquires hex {hex}: -{level} Acquired Target counter placed',
  'game.describe.acquiredHexFlipped':
    '{weapon} acquires hex {hex}: -{level} Acquired Target counter placed (flipped)',
  'game.describe.acquiredUnits':
    '{weapon} acquires {units} in {hex}: -{level} Acquired Target counter placed',
  'game.describe.acquiredUnitsFlipped':
    '{weapon} acquires {units} in {hex}: -{level} Acquired Target counter placed (flipped)',
  'game.describe.acquiredKept':
    '{weapon} keeps its Acquired Target counter on {hex} (the acquired units split up)',
  'game.describe.acquiredKeptUnits':
    '{weapon} keeps its Acquired Target counter on {units} in {hex} (the acquired units split up)',
  /** A Gun's malfunction; `dr` is the original To Hit DR. */
  'game.describe.gunRemoved': '{gun} is permanently removed (original DR {dr})',
  'game.describe.gunMalfunctions': '{gun} malfunctions (original DR {dr})',

  /** The Environmental Conditions (ASLRB B25.5), as `ec` in the next messages. */
  'game.describe.ecSnow': 'Snow',
  'game.describe.ecMud': 'Mud',
  'game.describe.ecWet': 'Wet',
  'game.describe.ecMoist': 'Moist',
  'game.describe.ecModerate': 'Moderate',
  'game.describe.ecDry': 'Dry',
  'game.describe.ecVeryDry': 'Very Dry',
  /** `drm` is the EC's DRM, signed ("+1"); `dr` the EC dr; `month` the month's drm, signed. */
  'game.describe.ecScenario': 'Environmental Conditions: {ec} ({drm} DRM) (scenario)',
  'game.describe.ecRolled': 'Environmental Conditions: {ec} ({drm} DRM) — dr {dr} (ASLRB B25.5)',
  'game.describe.ecRolledMonth':
    'Environmental Conditions: {ec} ({drm} DRM) — dr {dr} {month} for the month (ASLRB B25.5)',
  /** The Wind Force (ASLRB B25.63), as `force` in the next messages. */
  'game.describe.windNone': 'No Wind',
  'game.describe.windBreeze': 'Mild Breeze',
  'game.describe.windHeavy': 'Heavy Winds',
  /** `hexside` names the hexside the wind blows toward ("north-east"); `why` is one of the texts below. */
  'game.describe.wind': 'Wind: {force}',
  'game.describe.windToward': 'Wind: {force} toward the {hexside} hexside',
  'game.describe.windWhy': 'Wind: {force} ({why})',
  'game.describe.windTowardWhy': 'Wind: {force} toward the {hexside} hexside ({why})',
  /** How the wind was set, as `why` above: `dr` is the Wind Force or Wind Change dr, `dirDr` the direction dr. */
  'game.describe.windForceDr': 'Wind Force dr {dr}; ASLRB B25.63',
  'game.describe.windForceDrDir': 'Wind Force dr {dr}, direction dr {dirDr}; ASLRB B25.63',
  /** The wind as the scenario card states it. */
  'game.describe.windScenario': 'scenario',
  'game.describe.windChangeDr': 'Wind Change dr {dr}; ASLRB B25.65',
  'game.describe.windChangeDrDir': 'Wind Change dr {dr}, direction dr {dirDr}; ASLRB B25.65',
  /** The Wind Change DR (ASLRB B25.65); `dr` is a two-dice roll ("5+3=8"). */
  'game.describe.windGusts':
    'Wind Change DR {dr}: GUSTS this Player Turn — every Blaze spreads downwind, one of them two hexes, Smoke disperses, a burning building may collapse (ASLRB B25.651, B25.66)',
  'game.describe.windGustsToward':
    'Wind Change DR {dr}: GUSTS this Player Turn toward the {hexside} hexside — every Blaze spreads downwind, one of them two hexes, Smoke disperses, a burning building may collapse (ASLRB B25.651, B25.66)',
  'game.describe.windChanges': 'Wind Change DR {dr}: the wind changes (ASLRB B25.65)',
  'game.describe.windNoChange': 'Wind Change DR {dr}: no change',
  'game.describe.windSmokeCleared':
    'Heavy Winds: every Smoke counter is removed (ASLRB A24.6, B25.63)',
  /** `phase` is the phase the Gusts came in ("RPh"). */
  'game.describe.windSmokeGusted':
    'Gusts ({phase}): Dispersed Smoke removed, the rest flipped to Dispersed (ASLRB A24.62)',
  /** An attempt to entrench (ASLRB B27.11); `unit` is the unit, or the next message. */
  'game.describe.entrenchDirected': '{unit} (directed by {director})',
  /** `dr` is the DR, with its DRM and their notes when any ("5+3=8 +1 (…)"); `capacity` the foxhole's size. */
  'game.describe.entrenchYes':
    '{unit} tries to entrench in {hex}: DR {dr} ≤ 5? yes: a foxhole {capacity}S, beneath it; TI for the Player Turn (ASLRB B27.11, A4.8)',
  'game.describe.entrenchNo':
    '{unit} tries to entrench in {hex}: DR {dr} ≤ 5? no; TI for the Player Turn (ASLRB B27.11, A4.8)',
  /** `labor` is the Labor the next attempt will have. */
  'game.describe.entrenchNoLabor':
    '{unit} tries to entrench in {hex}: DR {dr} ≤ 5? no; Labor {labor} next time; TI for the Player Turn (ASLRB B27.11, A4.8)',
  /** `units` lists the units, joined by ", "; `final` is the To Hit DR, `extra` the entrenchment's TEM, `th` the To Hit number. */
  'game.describe.entrenchThMissed':
    '{units} beneath the entrenchment not hit: To Hit DR {final} +{extra} entrenchment TEM > {th} (ASLRB C3.32, B27.3)',
  /** A move beneath or out of an entrenchment; `how` is one of the next three texts, or a rule reference ("(ASLRB B27.4)"). */
  'game.describe.entrenchBeneath': '{units} go beneath the entrenchment in {hex} {how}',
  'game.describe.entrenchOut': '{units} climb out of the entrenchment in {hex} {how}',
  'game.describe.entrenchMoveMf': '({mf} MF) (ASLRB B27.4)',
  'game.describe.entrenchMoveHidden': '(no MF: hidden) (ASLRB B27.4)',
  'game.describe.entrenchMoveRout': '(+{mf} MF, no Interdiction there) (ASLRB B27.41)',
  /** Getting out of Wire (ASLRB B26.4); `units` lists the units, joined by ", ". */
  'game.describe.wireExitFree':
    '{units} get beneath their hidden Wire in {hex} (no MF, no dr: ASLRB A12.33)',
  /** A unit's Wire Exit dr; `dr` is the roll, `mf` the MF it costs or the MF the unit had left, `phase` the phase ("MPh"). */
  'game.describe.wireExitBeneath':
    '{unit} Wire Exit dr in {hex}: {dr}, beneath the Wire ({mf} MF) (ASLRB B26.4)',
  'game.describe.wireExitBeneathRout':
    '{unit} Wire Exit dr in {hex}: {dr}, beneath the Wire ({mf} rout MF) (ASLRB B26.41)',
  'game.describe.wireExitHung':
    '{unit} Wire Exit dr in {hex}: {dr}, more than its {mf} MF left: hung up on top for this {phase} (ASLRB B26.4)',
  'game.describe.wireExitHungRout':
    '{unit} Wire Exit dr in {hex}: {dr}, more than its {mf} MF left: hung up on top for this {phase} (ASLRB B26.41)',
  /** How the units met the minefield, as `way` in the next two messages. */
  'game.describe.minesLeaving': 'leaving',
  'game.describe.minesRouting': 'routing in',
  'game.describe.minesAdvancing': 'advancing in',
  'game.describe.minesOnEntry': 'on entry',
  /** A minefield attack (ASLRB B28.41); `units` lists the units, joined by ", "; `result` is the IFT result ("1MC"). */
  'game.describe.minesAttack':
    'Minefield in {hex} attacks {units} {way}: DR {dr}, {result} — no DRM (ASLRB B28.41, B28.3)',
  'game.describe.minesAttackFactors':
    'Minefield in {hex} ({factors} A-P factors) attacks {units} {way}: DR {dr}, {result} — no DRM (ASLRB B28.41, B28.3)',
  /** A minefield and a vehicle (ASLRB B28.42-B28.52). */
  'game.describe.minesApNoDr':
    'Minefield in {hex}: no DR vs {vehicle}: its A-P factors can make no KIA, no effect on an AFV (ASLRB B28.42, A14.1)',
  'game.describe.minesApImmobilized':
    'Minefield in {hex} attacks {vehicle}: DR {dr}, a KIA: Immobilized (ASLRB B28.42)',
  'game.describe.minesApImmobilizedFactors':
    'Minefield in {hex} ({factors} A-P factors) attacks {vehicle}: DR {dr}, a KIA: Immobilized (ASLRB B28.42)',
  'game.describe.minesApNoKia':
    'Minefield in {hex} attacks {vehicle}: DR {dr}, no KIA: no effect on an AFV (ASLRB B28.42)',
  'game.describe.minesApNoKiaFactors':
    'Minefield in {hex} ({factors} A-P factors) attacks {vehicle}: DR {dr}, no KIA: no effect on an AFV (ASLRB B28.42)',
  /** `dr` is the A-T mine dr. */
  'game.describe.minesAtDrAttack':
    'A-T mine dr for {vehicle} in {hex}: {dr} ≤ {factors} A-T factors: an attack (ASLRB B28.51)',
  'game.describe.minesAtDrNoAttack':
    'A-T mine dr for {vehicle} in {hex}: {dr}: no attack (ASLRB B28.51)',
  /** What an A-T mine attack did, as `outcome` in the next two messages. */
  'game.describe.minesAtImmobilized': 'Immobilized',
  'game.describe.minesAtBurningWreck': 'a Burning Wreck',
  'game.describe.minesAtEliminated': 'eliminated',
  /** `drm` is the Aerial AF's DRM. */
  'game.describe.minesAtAttack':
    'A-T mine attack on {vehicle}: DR {dr} on the 36+ column: {outcome} (ASLRB B28.52)',
  'game.describe.minesAtAttackAerial':
    'A-T mine attack on {vehicle}: DR {dr} +{drm} Aerial AF on the 36+ column: {outcome} (ASLRB B28.52)',
  /** `units` lists the units, joined by ", ". */
  'game.describe.minesClearEntry':
    '{units} enter the minefield in {hex} with all their MF to clear it: no attack, a partial Trail Break, TI (ASLRB B24.74)',
  'game.describe.minesRoutEnded':
    '{unit}, Reduced by the minefield, ends its rout there (ASLRB B28.413)',
  'game.describe.minesRemoval':
    '{units} spend 1 MF to remove the A-T mines in {hex}: gone at the end of the MPh unless pinned or broken (ASLRB B28.53)',
  /** A Booby Trap (ASLRB B28.9); `check` is the check's kind ("NMC"), `victims` the units hit, joined by ", ". */
  'game.describe.boobyTrap':
    "Booby Trap (Level {level}): {unit}'s Original {check} DR {dr} — Casualty Reduction to {victims} (ASLRB B28.9)",
  'game.describe.boobyTrapNobody':
    "Booby Trap (Level {level}): {unit}'s Original {check} DR {dr} — Casualty Reduction to nobody (no Personnel there) (ASLRB B28.9)",
  'game.describe.boobyTrapPtc': '{unit} takes the PTC for Booby Traps only: DR {dr} (ASLRB B28.9)',

  /** A wounded SMC carried (A17.2); `by` is the unit carrying him. */
  'game.describe.woundCarry':
    '{by} carries the wounded {unit}: 5 PP, they move as one stack (A17.2)',
  /** Prisoners (ASLRB A20); `units` lists units, joined by ", ". */
  'game.describe.surrenderRefused':
    'Surrender refused: {units} eliminated in {hex}; No Quarter (A20.3)',
  'game.describe.surrenderFreed':
    '{unit} freed as Unarmed in {hex}: no Guard has room for it (A20.21, A20.51)',
  /** A unit whose surrender is already logged, now held by its Guard; `hex` is the Guard's Location. */
  'game.describe.prisonersBecomes':
    '{unit} becomes the prisoner of {guard} in {hex}: a prisoner above its Guard (A20.5, A20.21)',
  'game.describe.prisonersBecomesMopUp':
    '{unit} becomes the prisoner of {guard} in {hex}: a prisoner above its Guard (A20.5, Mopping Up, A12.153, A20.23)',
  'game.describe.prisonersSurrenders':
    '{unit} surrenders to {guard} in {hex}: a prisoner above its Guard (A20.5, A20.21)',
  'game.describe.prisonersSurrendersMopUp':
    '{unit} surrenders to {guard} in {hex}: a prisoner above its Guard (A20.5, Mopping Up, A12.153, A20.23)',
  'game.describe.prisonersCaptured':
    '{unit} is captured by {guard} in {hex}: a prisoner above its Guard (A20.5, A20.22)',
  'game.describe.prisonersCapturedMopUp':
    '{unit} is captured by {guard} in {hex}: a prisoner above its Guard (A20.5, Mopping Up, A12.153, A20.23)',
  /** A prisoner freed; `why` is one of the reasons below. */
  'game.describe.prisonersFreed': '{unit} in {hex}: {why}',
  'game.describe.prisonersFreedNoEnemy':
    'freed: no enemy unit left in its Location, no longer a prisoner (A20.5)',
  'game.describe.prisonersFreedAbandoned':
    'abandoned: still a prisoner while an enemy unit is there (A20.53)',
  'game.describe.prisonersFreedExcess': 'more than its Guard can hold: free (A20.5, A20.51)',
  'game.describe.prisonersFreedEscaped': 'escaped (A20.55)',
  'game.describe.prisonersFreedVoid': 'free (A20.221)',
  'game.describe.prisonersGuard': '{units} now guarded by {guard} (A20.5)',
  'game.describe.prisonersGuardTransfer': '{units} now guarded by {guard} (transferred, A20.5)',
  'game.describe.prisonersGuardSuccession':
    '{units} now guarded by {guard} (its Guard gone, A20.5)',
  /** `to` is the counter it becomes; `why` the rules engine's reason. */
  'game.describe.prisonersRearmed': 'Unarmed {unit} rearmed as a {to}: {why}',
  'game.describe.prisonersNoQuarterSsr':
    'No Quarter: the {side} side has declared No Quarter (SSR); its enemy will never surrender to them by the RtPh method (A20.3)',
  'game.describe.prisonersNoQuarter':
    'No Quarter: the {side} side has invoked No Quarter; its enemy will never surrender to them by the RtPh method (A20.3)',
  'game.describe.prisonersMassacre':
    "Massacre: {units} eliminated (A20.4); every enemy unit's ELR +1, No Quarter",
  'game.describe.prisonersMassacreBy':
    "Massacre by {by}: {units} eliminated (A20.4); every enemy unit's ELR +1, No Quarter",
  'game.describe.prisonersMassacreAbandoned':
    "Massacre: {units} eliminated (A20.4, A20.53: an abandoned prisoner killed by its captors); every enemy unit's ELR +1, No Quarter",
  'game.describe.prisonersMassacreByAbandoned':
    "Massacre by {by}: {units} eliminated (A20.4, A20.53: an abandoned prisoner killed by its captors); every enemy unit's ELR +1, No Quarter",
  /** `dr` is the DR ("3+4"); `to` the counter it becomes. */
  'game.describe.prisonersScrounge':
    'Scrounging in {hex}: DR {dr}, {unit} rearmed as a {to} (A20.552)',
  'game.describe.prisonersScroungeNothing': 'Scrounging in {hex}: DR {dr}, nothing found (A20.552)',
  'game.describe.prisonersFireKia':
    "Prisoner {unit}: KIA on its Guard's Location, Casualty Reduction (A20.54)",
  /** `why` is the check its Guard takes ("MC"), from the rules engine; `dr` the DR with its DRM. */
  'game.describe.prisonersFireFails':
    'Prisoner {unit}: {why} as its Guard, DR {dr} vs {morale}: fails, Casualty Reduction (never broken, A20.54)',
  'game.describe.prisonersFirePasses':
    'Prisoner {unit}: {why} as its Guard, DR {dr} vs {morale}: passes',
  /** `dr` is the DR with its DRM. */
  'game.describe.escapeNtcPasses':
    'Escape NTC: {unit} DR {dr} vs {morale}: passes, it may attack its Guard (A20.55)',
  'game.describe.escapeNtcFails':
    'Escape NTC: {unit} DR {dr} vs {morale}: fails, it stays a prisoner (A20.55)',
  'game.describe.escapeNoNtc': 'Escape: {unit} attacks out of Melee with no NTC (A20.55)',
  'game.describe.captureVoid':
    'Capture void: its captor was eliminated in the same CC; {unit} is as it was (A20.221)',
  'game.describe.captureChosen':
    'The defender gives up {unit} to the capture at the Kill Number (A20.22)',
  /** A squad split by ELR (A19.13); `to` is the HS counter. */
  'game.describe.elrSplit':
    'ELR: {unit} failed by {failedBy} > ELR {elr} (underscored Morale, A1.23): two broken {to} (A19.13)',
  /** Ammunition Shortage (A19.131); `to` is the counter that replaces the unit. */
  'game.describe.ammoShortageBroken': '{unit} broken (no lower quality)',
  'game.describe.ammoShortageTwo': '{unit} Replaced by two {to}',
  'game.describe.ammoShortageOne': '{unit} Replaced by a {to}',
  /** `results` lists the results above, joined by "; "; `among` the units, joined by ", ". */
  'game.describe.ammoShortage': 'Original 12 under Ammunition Shortage (A19.131): {results}',
  'game.describe.ammoShortageRandom':
    'Original 12 under Ammunition Shortage (A19.131): Random Selection among {among} → {results}',
  /** Cowering (A7.9); `units` lists the units marked, joined by " and ", `sw` their weapons, joined by ", ". */
  'game.describe.cowerMarked': 'Cowers (A7.9): {units} marked',
  'game.describe.cowerMarkedSw': 'Cowers (A7.9): {units} marked with {sw}',
  'game.describe.cowerMarkedRandom':
    'Cowers (A7.9): Random Selection among {among} → {units} marked',
  'game.describe.cowerMarkedRandomSw':
    'Cowers (A7.9): Random Selection among {among} → {units} marked with {sw}',
  /** Encirclement (A7.7). */
  'game.describe.encircledUpper':
    '{loc} Encircled (upper level, A7.72): no path down free of armed enemy units and Blazes',
  /** Where the encircling fire comes from; each is followed by the units firing. */
  'game.describe.encircledFromAbove': 'from above',
  'game.describe.encircledFromBelow': 'from below',
  /** `hexspine` is two hexes ("K5-L5"). */
  'game.describe.encircledHexspine': 'along the {hexspine} hexspine',
  'game.describe.encircledHexside': 'through the {from}-{to} hexside',
  /** `fire` lists the fire directions above with their units, joined by ", ". */
  'game.describe.encircled':
    '{loc} Encircled (A7.7): fire {fire} — Morale one lower against attacks, +1 to its fire, double MF to leave',
  /** `reason` is the rules engine's. */
  'game.describe.encircleEnded': '{loc} no longer Encircled: {reason}',
  'game.describe.encircleEndedUpper': '{loc} no longer Encircled (upper level): {reason}',
  'game.describe.encircleShown': '{loc} is Encircled (A7.7): the Morale drop decided a check there',
  /** Snipers (ASLRB A14). The log draws "dr N" as a die: keep "dr" with the number right after it. */
  'game.describe.sniperPlaced': '{side} Sniper counter placed in {hex} (SAN {san}, A14.2)',
  /** `total` is the DR that equalled the SAN. */
  'game.describe.sniperActivated': 'SAN {total}: a {side} Sniper attack is called for (A14.1)',
  'game.describe.sniperDrEffective': '{side} Sniper dr {dr}: effective (A14.2)',
  'game.describe.sniperDrNoEffect': '{side} Sniper dr {dr}: no effect (A14.2)',
  'game.describe.sniperForfeit': '{side} Sniper forfeits the dr {dr} attack to reposition (A14.2)',
  /** `rule` is a rule reference ("A14.21"). */
  'game.describe.sniperRepositioned':
    '{side} Sniper counter repositioned from {from} to {to} ({rule})',
  'game.describe.sniperMovedOn':
    '{side} Sniper counter moved on to the closest hex with a target from {from} to {to} ({rule})',
  'game.describe.sniperMoved': '{side} Sniper counter moved from {from} to {to} ({rule})',
  /** The Random Location DR (A14.2, C1.31): `coloured` is the coloured die (the hexside), `count` the white die (the distance in hexes). */
  'game.describe.sniperLocated': {
    one: '{side} Sniper Random Location DR {coloured} (coloured: hexside {hexside}) + {count} (white: {count} hex) from {from} → {to} (A14.2, C1.31)',
    other:
      '{side} Sniper Random Location DR {coloured} (coloured: hexside {hexside}) + {count} (white: {count} hexes) from {from} → {to} (A14.2, C1.31)',
  },
  'game.describe.sniperLocatedOff': {
    one: '{side} Sniper Random Location DR {coloured} (coloured: hexside {hexside}) + {count} (white: {count} hex) from {from} → off the map: no target there (A14.2, C1.31)',
    other:
      '{side} Sniper Random Location DR {coloured} (coloured: hexside {hexside}) + {count} (white: {count} hexes) from {from} → off the map: no target there (A14.2, C1.31)',
  },
  'game.describe.sniperNoEligible':
    'The "?" stack in {loc} holds no eligible Sniper target (A14.22, A14.23)',
  /** `hexes` lists Locations with their DRM ("K5 +1"), joined by ", "; `lowest` the lowest, joined by " or ". */
  'game.describe.sniperCompared':
    'Equidistant hexes, lowest in-hex TEM/SMOKE DRM: {hexes} → {lowest} (A14.21)',
  'game.describe.sniperDummy':
    'The "?" stack in {loc} holds no unit: a Dummy stack, eliminated (A14.23)',
  'game.describe.sniperEligible': {
    one: 'The "?" stack in {loc} holds {count} eligible target (A14.23)',
    other: 'The "?" stack in {loc} holds {count} eligible targets (A14.23)',
  },
  /** `rolls` lists each target with its dr, joined by ", "; `chosen` the targets chosen, joined by " and ". */
  'game.describe.sniperSelection': 'Random Selection: {rolls} → {chosen} (A.9, A14.2)',
  /** `targets` lists the targets, joined by ", then ". */
  'game.describe.sniperAttacks': '{side} Sniper attacks {targets} in {loc} (A14.2)',
  'game.describe.sniperAttacksMany':
    '{side} Sniper attacks {targets} in {loc} (the others each with a new Sniper dr) (A14.2)',
  'game.describe.sniperTieEffective': 'New Sniper dr {dr} vs {target}: effective (A14.2)',
  'game.describe.sniperTieNoEffect': 'New Sniper dr {dr} vs {target}: no effect (A14.2)',
  'game.describe.sniperNoTarget': '{side} Sniper finds no eligible target on the map (A14.21)',

  /** SK3 To Kill: `location` and `facing` are the hit's ("hull", "side"), as the rules name them. */
  'game.describe.toKillNoNumber':
    '{weapon} hits {target} ({location} {facing}): {ammo} has no To Kill number',
  /** Full ASL: a MOL's To Kill DR is the attack's IFT DR (ASLRB A22.612); `tk` is the Final TK#, `notes` its terms. */
  'game.describe.molToKillEliminated':
    "MOL To Kill {target} ({location} {facing}), thrown by {thrower}: TK {tk} ({notes}), the attack's DR {dr} → eliminated (DR = Final TK#, ASLRB C7.5)",
  'game.describe.molToKillBurning':
    "MOL To Kill {target} ({location} {facing}), thrown by {thrower}: TK {tk} ({notes}), the attack's DR {dr} → a burning wreck (ASLRB C7.6)",
  'game.describe.molToKillNoEffect':
    "MOL To Kill {target} ({location} {facing}), thrown by {thrower}: TK {tk} ({notes}), the attack's DR {dr} → no effect",
  /** The outcomes of a To Kill DR. */
  'game.describe.toKillEliminatedFinalTk': 'eliminated (DR = Final TK#, ASLRB C7.5)',
  'game.describe.toKillBurns': 'burns',
  'game.describe.toKillDestroyed': 'destroyed',
  'game.describe.toKillImmobilized': 'Immobilized',
  'game.describe.toKillShock': 'Shock',
  'game.describe.toKillStunRecall': 'STUN',
  'game.describe.toKillStun': 'Stun',
  'game.describe.toKillPossibleShocked': 'Possible Shock (Shocked)',
  'game.describe.toKillPossibleHolds': 'Possible Shock (crew holds)',
  'game.describe.toKillDud': 'dud',
  /**
   * A Flamethrower's To Kill DR (ASLRB C7.344, SK4 4.2): `tk` is the Final TK#, `notes` its terms; `drm` the signed DRM, `final`
   * the DR with it, `drmNotes` its terms; `result` one of the outcomes above.
   */
  'game.describe.ftToKill': 'Flamethrower To Kill {target}: TK {tk} ({notes}), DR {dr} → {result}',
  'game.describe.ftToKillAspect':
    'Flamethrower To Kill {target} ({location} {facing}): TK {tk} ({notes}), DR {dr} → {result}',
  'game.describe.ftToKillDrm':
    'Flamethrower To Kill {target}: TK {tk} ({notes}), DR {dr} {drm} = {final} ({drmNotes}) → {result}',
  'game.describe.ftToKillAspectDrm':
    'Flamethrower To Kill {target} ({location} {facing}): TK {tk} ({notes}), DR {dr} {drm} = {final} ({drmNotes}) → {result}',
  /** An ordnance To Kill DR: `af` is the Armor Factor, `tk` the modified TK#, `final` the Final TK#, `result` an outcome above. */
  'game.describe.toKill':
    'To Kill {target}: {location} {facing} AF {af}, {ammo} TK {tk} − {af} = {final}, DR {dr} → {result}',
  'game.describe.toKillCh':
    'To Kill {target}: {location} {facing} AF {af}, {ammo} CH ×2 TK {tk} − {af} = {final}, DR {dr} → {result}',
  /** `by` is what destroyed it, as the rules say it. */
  'game.describe.vehicleWrecked': '{vehicle} is destroyed ({by})',
  /** Why a unit takes a PAATC against a vehicle. */
  'game.describe.paatcAdvance': 'to advance in',
  'game.describe.paatcDc': 'to place the DC',
  'game.describe.paatcReaction': 'CC Reaction Fire',
  /** `reason` is one of the three above, `dr` the roll with its DRM. */
  'game.describe.paatcPasses':
    '{unit} PAATC vs {vehicle} ({reason}; morale {morale}): DR {dr} → passes',
  'game.describe.paatcFails':
    '{unit} PAATC vs {vehicle} ({reason}; morale {morale}): DR {dr} → fails: pinned',
  /** CC against a vehicle (SK3): its outcome. */
  'game.describe.ccVehicleDestroyed': 'DESTROYED',
  'game.describe.ccVehicleImmobilized': 'Immobilized',
  'game.describe.ccVehicleCasualty': 'original 12: Casualty Reduction for the attacker',
  /** `attackers` are joined by " + ", `ccv` is the vehicle's CCV, `dr` the roll with its DRM, `third` the third die. */
  'game.describe.ccVehicle': 'CC: {attackers} vs {vehicle}: CCV {ccv}, DR {dr} → {result}',
  'game.describe.ccVehicleThird':
    'CC: {attackers} vs {vehicle}: CCV {ccv}, DR {dr}, third die {third} → {result}',
  'game.describe.ccVehicleReaction':
    'CC Reaction Fire: {attackers} vs {vehicle}: CCV {ccv}, DR {dr} → {result}',
  'game.describe.ccVehicleReactionThird':
    'CC Reaction Fire: {attackers} vs {vehicle}: CCV {ccv}, DR {dr}, third die {third} → {result}',
  /** Full ASL Close Combat announcements (ASLRB A11.2, A11.14, A11.16, A11.21). */
  'game.describe.ccWithdrawForced': '{unit} is broken and must Withdraw from Melee (A11.16)',
  'game.describe.ccWithdrawAttempt': '{unit} will attempt to Withdraw from Melee (A11.2)',
  'game.describe.ccAttacksAlone': '{unit} attacks alone (A11.14)',
  'game.describe.ccDropped':
    'dropped in the Location to stay within the IPC: {units} (A11.21, A4.43)',
  /** `parts` lists the announcements above, joined by "; ". */
  'game.describe.ccAnnounces': 'CC in {location}, {side} announces: {parts}',
  /** `dr` is the Original DR. */
  'game.describe.ccInfiltration':
    'Original {dr}: Infiltration (A11.22) in {hex}: {side} may withdraw {units} at once',
  /** Why units withdrew from a CC (ASLRB A11.2, A11.16, A11.22, A11.41, A11.8). */
  'game.describe.ccWithdrawalAnnounced': 'Withdrawal from Melee (A11.2)',
  'game.describe.ccWithdrawalBroken': 'Withdrawal from Melee, broken (A11.16)',
  'game.describe.ccWithdrawalInfiltration': 'Infiltration (A11.22)',
  'game.describe.ccWithdrawalAmbush': 'Ambush Withdrawal (A11.41)',
  'game.describe.ccWithdrawalStreet': 'back from Street Fighting (A11.8)',
  'game.describe.ccWithdrawal': 'Withdrawal',
  /** `units` lists the units that withdrew, `to` the hex, `why` one of the reasons above. */
  'game.describe.ccWithdrew': '{units} withdrew to {to}: {why}',
  'game.describe.ccReturned': '{units} returned to {to}: {why}',
  'game.describe.ccWithdrewHidden':
    '{units} withdrew into {to}, where a hidden enemy unit was: eliminated (A11.21)',
  /** `revealed` lists the hidden units placed on the map. */
  'game.describe.ccWithdrewHiddenRevealed':
    '{units} withdrew into {to}, where a hidden enemy unit was: eliminated (A11.21); {revealed} placed on the map',
  'game.describe.ccWithdrewMines':
    "{units}: the minefield's exit attack stops the withdrawal to {to} (B28.412)",
  /** `text` is one of the withdrawals above, `units` the units left behind. */
  'game.describe.ccLeftBehind': '{text} (left behind: {units})',
  'game.describe.ccFailureToRout':
    '{units} in {hex}: broken, could not Withdraw from Melee: eliminated for Failure to Rout (A11.16)',
  /** A SW's fate with its unit eliminated in CC (A11.13): `colored` is the colored dr, `dr` the dr checked against `kill`. */
  'game.describe.ccSwLost':
    '{sw} eliminated with {unit} (colored dr {colored}, dr {dr} ≤ Kill {kill}; A11.13)',
  'game.describe.ccSwSurvives':
    '{sw} survives with {unit} (colored dr {colored}, dr {dr} > Kill {kill}; A11.13)',
  /** Street Fighting (A11.8): `road` is the vehicle's hex, `from` the hex the unit comes from. */
  'game.describe.streetFightStays':
    '{unit} Street Fights {vehicle} in {road} from {from} (CC Reaction Fire, A11.8): on the Wire there it stays',
  'game.describe.streetFightBack':
    '{unit} Street Fights {vehicle} in {road} from {from} (CC Reaction Fire, A11.8), and goes back',
  /** A DC's placement against a vehicle: `dr` is the roll with its DRM, `final` the final DR, `result` one of the next four. */
  'game.describe.dcPlacementThrown':
    'Thrown DC Position DR vs {vehicle} (ASLRB C7.346): DR {dr} = {final} → {result}',
  'game.describe.dcPlacement': 'DC placement vs {vehicle}: DR {dr} = {final} → {result}',
  /** `af` is the vehicle's Aerial AF. */
  'game.describe.dcPlacementAerial':
    'Optimally Positioned: against the Aerial AF {af} (TK 16, ASLRB C7.346)',
  'game.describe.dcPlacementArmor': 'against the armor (TK 16)',
  'game.describe.dcPlacementCrew': 'a full-strength attack on the CE crew only',
  'game.describe.dcPlacementArea':
    'Area Fire on the other units in the Location: the AFV is spared',

  /** A radioless AFV's DR to leave its hex; `rule` is the scenario's rule that calls for it. */
  'game.describe.radiolessMayLeave':
    '{vehicle} radioless: DR {dr} vs ≤ {need} → may leave its hex this MPh',
  'game.describe.radiolessMayNotLeave':
    '{vehicle} radioless: DR {dr} vs ≤ {need} → may not leave its hex this MPh',
  'game.describe.radiolessRuleMayLeave':
    '{vehicle} radioless ({rule}): DR {dr} vs ≤ {need} → may leave its hex this MPh',
  'game.describe.radiolessRuleMayNotLeave':
    '{vehicle} radioless ({rule}): DR {dr} vs ≤ {need} → may not leave its hex this MPh',
  /** A scenario's Immobilization DR for a vehicle entering a hex; `rule` is the scenario's rule. */
  'game.describe.immobilizationImmobilized':
    '{vehicle} enters {hex}: DR {dr} vs ≥ {atLeast} → Immobilized',
  'game.describe.immobilizationCarriesOn':
    '{vehicle} enters {hex}: DR {dr} vs ≥ {atLeast} → carries on',
  'game.describe.immobilizationRuleImmobilized':
    '{vehicle} enters {hex} ({rule}): DR {dr} vs ≥ {atLeast} → Immobilized',
  'game.describe.immobilizationRuleCarriesOn':
    '{vehicle} enters {hex} ({rule}): DR {dr} vs ≥ {atLeast} → carries on',
  /** A scenario's Sniper attack; `rule` is the scenario's rule, `effect` the result as the engine says it. */
  'game.describe.ssrSniperHit': 'Sniper attack on {hex}: dr {dr} → {target}: {effect}',
  'game.describe.ssrSniperNoEffect': 'Sniper attack on {hex}: dr {dr} → no effect',
  'game.describe.ssrSniperRuleHit': 'Sniper attack ({rule}) on {hex}: dr {dr} → {target}: {effect}',
  'game.describe.ssrSniperRuleNoEffect': 'Sniper attack ({rule}) on {hex}: dr {dr} → no effect',
  /** A scenario's offboard artillery; `label` is its name and `rule` its rule, as the scenario gives them; `left` the fire missions it has left. */
  'game.describe.obaContact':
    '{label} ({rule}): {observer} calls a fire mission on {hex}: dr {dr} vs ≤ {need} → contact, it lands at the start of the AFPh ({left} left)',
  'game.describe.obaNoContact':
    '{label} ({rule}): {observer} calls a fire mission on {hex}: dr {dr} vs ≤ {need} → no contact',
  'game.describe.obaNoLos':
    "{label} ({rule}): {observer} calls a fire mission on {hex} but has no LOS to it: no contact, this phase's attempt is spent",
  /** Where the fire mission lands; `dr` is the dr with its signed DRM, `directionDr` the direction dr, `toward` the direction ("north-east"), `count` the hexes it drifts. */
  'game.describe.obaLandedOnTarget':
    '{label} ({rule}) lands: dr {dr} → on target in {target}; every unit in it and the six hexes around is attacked',
  'game.describe.obaLandedOnTargetDirection':
    '{label} ({rule}) lands: dr {dr}, direction dr {directionDr} → on target in {target}; every unit in it and the six hexes around is attacked',
  'game.describe.obaLandedScatter': {
    one: '{label} ({rule}) lands: dr {dr} → {count} hex {toward} of {target}, in {landing}; every unit in it and the six hexes around is attacked',
    other:
      '{label} ({rule}) lands: dr {dr} → {count} hexes {toward} of {target}, in {landing}; every unit in it and the six hexes around is attacked',
  },
  'game.describe.obaLandedScatterDirection': {
    one: '{label} ({rule}) lands: dr {dr}, direction dr {directionDr} → {count} hex {toward} of {target}, in {landing}; every unit in it and the six hexes around is attacked',
    other:
      '{label} ({rule}) lands: dr {dr}, direction dr {directionDr} → {count} hexes {toward} of {target}, in {landing}; every unit in it and the six hexes around is attacked',
  },
  'game.describe.obaLandedOffMap': {
    one: '{label} ({rule}) lands: dr {dr} → {count} hex {toward} of {target}, off the map; every unit in it and the six hexes around is attacked',
    other:
      '{label} ({rule}) lands: dr {dr} → {count} hexes {toward} of {target}, off the map; every unit in it and the six hexes around is attacked',
  },
  'game.describe.obaLandedOffMapDirection': {
    one: '{label} ({rule}) lands: dr {dr}, direction dr {directionDr} → {count} hex {toward} of {target}, off the map; every unit in it and the six hexes around is attacked',
    other:
      '{label} ({rule}) lands: dr {dr}, direction dr {directionDr} → {count} hexes {toward} of {target}, off the map; every unit in it and the six hexes around is attacked',
  },
  /** A scenario's Stuka attack; `rule` is the scenario's rule. The AFV it attacks follow it, each after a " · ". */
  'game.describe.stukaAttack': 'Stuka attack on {hex}: To Hit DR {dr}',
  'game.describe.stukaAttackInfantry': 'Stuka attack on {hex}: To Hit DR {dr} → hits the Infantry',
  'game.describe.stukaAttackRule': 'Stuka attack ({rule}) on {hex}: To Hit DR {dr}',
  'game.describe.stukaAttackRuleInfantry':
    'Stuka attack ({rule}) on {hex}: To Hit DR {dr} → hits the Infantry',
  /** An AFV the Stuka attacks; `final` is the attack's Final DR on it, `tk` the To Kill number, `result` the result as the engine says it. */
  'game.describe.stukaAfv': '{vehicle} (Final {final}): {result}',
  'game.describe.stukaAfvToKill': '{vehicle} (Final {final}, To Kill {dr} vs {tk}): {result}',
  /** A secret SW revealed; `holder` is the unit, or the message below when the log may not name it. */
  'game.describe.secretSwRevealed': '{holder} revealed to possess {weapon}',
  'game.describe.secretSwFired': '{holder} revealed to possess {weapon} (fires it)',
  'game.describe.secretSwBroken': '{holder} revealed to possess {weapon} (is broken)',
  'game.describe.secretSwFound':
    '{holder} revealed to possess {weapon} (is found by an enemy unit)',
  'game.describe.secretSwUnpossessed': '{holder} revealed to possess {weapon} (no longer holds it)',
  'game.describe.secretSwHolderUnknown': 'A unit',
  'game.describe.digInHullHit': 'hull hit on the dug-in {target}: a miss',
  /** `rule` is the scenario's rule. */
  'game.describe.digInHullHitRule': 'hull hit on the dug-in {target} ({rule}): a miss',
  /** `dr` is the DR with its signed DRM ("3+2=5 +1"). */
  'game.describe.vehicleBogCheckBogged': '{vehicle} Bog Check in {hex}: DR {dr} → bogged',
  'game.describe.vehicleBogCheckPasses': '{vehicle} Bog Check in {hex}: DR {dr} → passes',
  'game.describe.vehicleUnbogFreed':
    '{vehicle} Bog removal: colored {colored} × white {white} → freed ({mp} MP to start)',
  'game.describe.vehicleUnbogMired':
    '{vehicle} Bog removal: colored {colored} × white {white} → Mired',
  'game.describe.vehicleUnbogImmobilized':
    '{vehicle} Bog removal: colored {colored} × white {white} → Immobilized',
  'game.describe.vehicleCeExposed': '{vehicle} goes Crew Exposed',
  'game.describe.vehicleCeButtonsUp': '{vehicle} Buttons Up',
  /** A Gun's Covered Arc change; `count` is the number of hexspines. */
  'game.describe.gunCaToFire': {
    one: '{gun} turns {count} hexspine to fire',
    other: '{gun} turns {count} hexspines to fire',
  },
  'game.describe.gunCaNoAmmo': {
    one: '{gun} turns {count} hexspine back: no ammo, so it never turned',
    other: '{gun} turns {count} hexspines back: no ammo, so it never turned',
  },
  'game.describe.gunCaPushed': {
    one: '{gun} turns {count} hexspine as it is pushed',
    other: '{gun} turns {count} hexspines as it is pushed',
  },
  'game.describe.gunCaEndOfPhase': {
    one: '{gun} turns {count} hexspine (end of the fire phase: it cannot move this Player Turn)',
    other: '{gun} turns {count} hexspines (end of the fire phase: it cannot move this Player Turn)',
  },
  /** A vehicle turned at the end of the fire phase; `parts` is what turns, one of the three messages below. */
  'game.describe.vehicleFaced':
    '{vehicle} turns {parts} without MP (end of the fire phase: it fires no more this phase)',
  'game.describe.vehicleFacedNoMove':
    '{vehicle} turns {parts} without MP (end of the fire phase: it fires no more this phase and does not move this Player Turn)',
  'game.describe.vehicleFacedHull': 'its hull',
  'game.describe.vehicleFacedTurret': 'its turret',
  'game.describe.vehicleFacedHullAndTurret': 'its hull and its turret',
  'game.describe.gunCaptured': '{gun} captured by {by}',
  /** `reason` is why, as the engine says it. */
  'game.describe.gunDestroyed': '{gun} destroyed ({reason})',
  /** `dr` is the DR with its signed DRM, `m` the Manhandling Number. */
  'game.describe.gunManhandleMoved': '{gun} manhandled toward {hex}: DR {dr} vs M{m} — moved on',
  'game.describe.gunManhandleStopped':
    '{gun} manhandled toward {hex}: DR {dr} vs M{m} — moved and stopped',
  'game.describe.gunManhandleNotMoved':
    '{gun} manhandled toward {hex}: DR {dr} vs M{m} — did not move',
  /** A prisoner that exited with its Guard, counted again at the end (ASLRB A26.23). */
  'game.describe.exitedPrisonerDouble': '{unit}, exited as a prisoner, counts again at the end ({vp} VP, A26.23)',
  'game.describe.exitedPrisoner':
    '{unit} leaves the map as a prisoner of {guard} ({vp} Exit VP to its captor, double at the end, A26.23)',
  'game.describe.exited': '{unit} exits the map',
  'game.describe.exitedVp': '{unit} exits the map ({vp} VP)',
  /** A US Marine squad's NTC to deploy (SK4 8.4); `dr` is the DR with its signed DRM, `halves` the half-squads' counter. */
  'game.describe.usmcDeployPassed':
    'NTC {unit} to deploy: DR {dr} vs {morale} — passed: two {halves}',
  'game.describe.usmcDeployPassedHalfSquads':
    'NTC {unit} to deploy: DR {dr} vs {morale} — passed: two half-squads',
  'game.describe.usmcDeployFailed': 'NTC {unit} to deploy: DR {dr} vs {morale} — failed (SK4 8.4)',
  /** A squad's NTC to deploy under a leader (ASLRB A1.31); `dr` is the DR with its signed DRM, `halves` the half-squads' counter or "half-squads", `squad` the squad's counter or "the squad" (the two messages below). */
  'game.describe.deployPassed':
    '{unit} deploys under {leader}: NTC {dr} vs {morale} — passed: two {halves} (ASLRB A1.31)',
  'game.describe.deployFailed':
    '{unit} deploys under {leader}: NTC {dr} vs {morale} — failed: {squad} and {leader} take no other action this RPh (ASLRB A1.31)',
  'game.describe.deployOffboardPassed':
    '{unit} (offboard) deploys under {leader}: NTC {dr} vs {morale} — passed: two {halves} (ASLRB A1.31)',
  'game.describe.deployOffboardFailed':
    '{unit} (offboard) deploys under {leader}: NTC {dr} vs {morale} — failed: {squad} and {leader} take no other action this RPh (ASLRB A1.31)',
  'game.describe.deployHalfSquads': 'half-squads',
  'game.describe.deployTheSquad': 'the squad',

  /** `units` names the units, joined by ", "; `count` is their number. */
  'game.describe.moveMinimum': {
    one: '{units} makes a Minimum Move into {hex} ({cost} MF): pinned and CX once the First Fire at it is over (ASLRB A4.134)',
    other:
      '{units} make a Minimum Move into {hex} ({cost} MF): pinned and CX once the First Fire at it is over (ASLRB A4.134)',
  },
  /** `units` names the units, joined by ", ". */
  'game.describe.moveDoubleTime': '{units}: Double Time (+1 MF): CX (ASLRB A4.5)',
  /** `units` names the units, joined by ", "; `count` is their number; `road` is the road hex crossed. */
  'game.describe.moveDash': {
    one: '{units} Dashes from {from} across {road} to {to} (ASLRB A4.63)',
    other: '{units} Dash from {from} across {road} to {to} (ASLRB A4.63)',
  },
  /** An overrun's NTC; `dr` is the DR with its signed DRM. */
  'game.describe.ovrNtcPasses': 'OVR NTC {unit}: {dr} vs {morale} — passes (ASLRB A4.15)',
  'game.describe.ovrNtcFails':
    'OVR NTC {unit}: {dr} vs {morale} — fails: no more movement or action this phase (ASLRB A10.1) (ASLRB A4.15)',
  'game.describe.ovrNtcLeaderPasses':
    'OVR NTC {unit} (for his stack): {dr} vs {morale} — passes (ASLRB A4.15)',
  'game.describe.ovrNtcLeaderFails':
    'OVR NTC {unit} (for his stack): {dr} vs {morale} — fails: no more movement or action this phase (ASLRB A10.1) (ASLRB A4.15)',
  'game.describe.ovrAnswerStays': '{smc} stays to fight the overrun (ASLRB A4.151)',
  'game.describe.ovrAnswerSlips': '{smc} slips away from the overrun (ASLRB A4.151)',
  'game.describe.ovrSlipped': '{smc} slips away to {hex}, free of fire (ASLRB A4.151)',
  /** `units` names the units and SW that must fire, joined by ", ". */
  'game.describe.tpbfMandatory': 'Mandatory TPBF in {hex}: {units} (ASLRB A8.312)',
  /** `units` names the units that may move on, joined by ", ". */
  'game.describe.ovrCcEliminatedGoOn':
    'CC in the MPh in {hex}: {smc} is eliminated; {units} may move on with the MF left (ASLRB A4.152)',
  'game.describe.ovrCcEliminated':
    'CC in the MPh in {hex}: {smc} is eliminated; nobody moves on (ASLRB A4.152)',
  'game.describe.ovrCcMelee':
    'CC in the MPh in {hex}: {smc} survives: Melee, CC again in the CCPh (ASLRB A4.152)',
  'game.describe.ovrCcSurvives': 'CC in the MPh in {hex}: {smc} survives (ASLRB A4.152)',
  /** `halves` is the half-squads' counter, `squad` the squad they make. */
  'game.describe.recombined':
    'two {halves} recombine into {squad} under {leader}: no casualty (ASLRB A1.32)',
  'game.describe.recombinedHalfSquads':
    'two half-squads recombine into {squad} under {leader}: no casualty (ASLRB A1.32)',
  'game.describe.usmcRecombined': '{squad}: two half-squads recombine under {leader} (SK4 8.4.1)',
  'game.describe.banzaiDeclaredVehicle':
    'Banzai! {leader} charges alone at {vehicle} in {hex} with its DC (SSR 2: in its hex after Defensive First Fire, a CC attack at CCV 5, -3)',
  /** `units` names the units the leader leads, joined by ", ". */
  'game.describe.banzaiDeclared':
    'Banzai! {leader} leads {units} at {hex} (SK4 8.1.8.6: 8 MF, +1 morale, one hex per Impulse)',
  'game.describe.banzaiStep': '{unit} charges {from} → {to} ({cost} MF, Impulse {impulse})',
  'game.describe.banzaiImpulseOver':
    'Impulse {impulse} over: every Banzai unit is charged {mf} MF; the defender may fire at each Banzai hex',
  /** `units` names the units, joined by ", ". */
  'game.describe.banzaiImpulse':
    'Banzai Impulse {impulse}: {units} each move one hex, then the defender may fire (SK4 8.1.8.6)',
  /** `why` is why, as the engine says it. */
  'game.describe.banzaiOut': '{unit} leaves the Banzai Charge: {why}',
  /** `firers` names the units that must fire, joined by ", ". */
  'game.describe.banzaiTpbf':
    '{firers} must fire Triple Point Blank at {unit} entering {hex} (SK4 8.1.8.7)',
  'game.describe.banzaiEnded': 'The Banzai Charge is over',
  /** `units` names the units the leader leads, `hexes` the hexes they start from, both joined by ", ". */
  'game.describe.humanWaveDeclared':
    'Human Wave! {leader} leads {units} from {hexes} at {hex} (ASLRB A25.23: 8 MF, +1 Morale, Lax, one Location per Impulse)',
  /** `units` names the units, joined by ", ". */
  'game.describe.humanWaveImpulse':
    'Human Wave Impulse {impulse}: {units} each act once, then the defender may fire at each Location (ASLRB D14.31, D14.32)',
  'game.describe.humanWaveImpulseOver':
    'Impulse {impulse} over: every HW Unit is charged {mf} MF (ASLRB D14.31)',
  /** A HW Unit's action this Impulse. */
  'game.describe.humanWaveStepWire':
    '{unit} tries to get beneath the Wire in {to} (Impulse {impulse})',
  'game.describe.humanWaveStepWireOnly':
    '{unit} tries to get beneath the Wire in {to} (Impulse {impulse}, its only option)',
  'game.describe.humanWaveStepAbove':
    '{unit} climbs out of the entrenchment in {to} (Impulse {impulse})',
  'game.describe.humanWaveStepAboveOnly':
    '{unit} climbs out of the entrenchment in {to} (Impulse {impulse}, its only option)',
  'game.describe.humanWaveStepBelow':
    '{unit} goes beneath the entrenchment in {to} (Impulse {impulse})',
  'game.describe.humanWaveStepBelowOnly':
    '{unit} goes beneath the entrenchment in {to} (Impulse {impulse}, its only option)',
  'game.describe.humanWaveStepSurge': '{unit} surges {from} → {to} ({cost} MF, Impulse {impulse})',
  'game.describe.humanWaveStepSurgeOnly':
    '{unit} surges {from} → {to} ({cost} MF, Impulse {impulse}, its only option)',
  'game.describe.humanWaveStepSurgeForced':
    '{unit} surges {from} → {to} ({cost} MF, Impulse {impulse}, forced toward the enemy (ASLRB A25.233))',
  'game.describe.humanWaveStepSurgeOnlyForced':
    '{unit} surges {from} → {to} ({cost} MF, Impulse {impulse}, its only option, forced toward the enemy (ASLRB A25.233))',
  /** `why` is why, as the engine says it. */
  'game.describe.humanWaveStays': '{unit} stays where it is (ASLRB A25.2322): {why}',
  'game.describe.humanWaveOut': '{unit} is no longer a HW Unit: {why} (ASLRB A25.234)',
  'game.describe.humanWaveMinimumMove':
    '{unit}, wounded, spent its last MF as a Minimum Move: pinned and CX (ASLRB A25.232, A4.134)',
  'game.describe.humanWavePtcExempt':
    '{unit} takes no PTC: a HW Unit is exempt from pin results (ASLRB A25.23)',
  'game.describe.humanWaveEnded': 'The Human Wave is over: {why}',
  /** `to` is the counter the unit becomes. */
  'game.describe.jaStepReduced': 'Step Reduction (SK4 8.1.2): {unit} becomes {to}',
  'game.describe.jaStepReducedBroken': 'Step Reduction (SK4 8.1.2): {unit} becomes {to}, broken',
  'game.describe.jaLeaderPtc': 'PTC {unit}: a Japanese leader takes no PTC (SK4 8.1.7)',
  'game.describe.jaLeaderDies': '{unit} dies of his wound instead of breaking (SK4 8.1.7)',
  'game.describe.jaLeaderWounded': '{unit} is wounded instead of breaking (SK4 8.1.7)',
  'game.describe.jaHandToHand':
    'Hand-to-Hand Close Combat in {hex} (SK4 8.1.8.4): kill numbers two higher, -1 for each Japanese attack',

  /** Why units gained a "?" (SK4 8.3, ASLRB A12): the end of the concealed lines. */
  'game.describe.concealedWhySetup': 'an OB concealment counter',
  'game.describe.concealedWhySetupUnseen': 'no enemy unit can see it',
  'game.describe.concealedWhyReinforcement': 'entering reinforcements set up concealed',
  'game.describe.concealedWhyEndOfTurn':
    "out of every unbroken enemy's LOS in Concealment Terrain at the end of the Player Turn",
  'game.describe.concealedWhyHip': 'a hidden unit placed on the board concealed',
  'game.describe.concealedWhyHipAct':
    'a hidden unit placed on the board beneath a "?" to act (ASLRB A12.31, A12.14)',
  'game.describe.concealedWhyComeOut': 'a hidden unit came out beneath a "?" (ASLRB A12.31)',
  /** `units` names the units, joined by ", "; `why` is one of the concealedWhy texts, or the engine's reason. */
  'game.describe.concealed': '{units} concealed: {why}',
  'game.describe.concealedIn': '{units} concealed in {hex}: {why}',
  /** What the enemy reads of a "?" placed over units it may not know; `side` is the side's name (German). */
  'game.describe.concealmentCounter': 'A {side} concealment counter',
  'game.describe.concealmentCounterIn': 'A {side} concealment counter in {hex}',
  /** Why units lost their "?" (SK4 8.3, ASLRB A12): the end of the concealmentLost lines. */
  'game.describe.concealLostWhyCcReaction':
    "attacked by CC Reaction Fire in a Good Order enemy's LOS (ASLRB A12.141, D7.21)",
  'game.describe.concealLostWhySniper':
    "attacked by a Sniper dr in a Good Order enemy's LOS (ASLRB A12.121, Case A/E; A14.3)",
  'game.describe.concealLostWhyDetected': 'revealed by Detection (ASLRB A12.15)',
  'game.describe.concealLostWhySetupUnseen': 'set up out of sight',
  'game.describe.concealLostWhyEndOfTurn': 'out of sight at the end of its Player Turn',
  'game.describe.concealLostWhyFire': 'fired in the LOS of a Good Order enemy',
  'game.describe.concealLostWhyHit': 'an attack had a result on it',
  'game.describe.concealLostWhySmoke': 'attempted Smoke',
  'game.describe.concealLostWhyDc': 'attempted a DC placement',
  'game.describe.concealLostWhyDcThrow':
    "threw a DC in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyDcSet':
    "Set a DC in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyMoved': 'moved without Assault Movement in enemy LOS',
  'game.describe.concealLostWhyOpen': 'in Open Ground in enemy LOS',
  'game.describe.concealLostWhyEntered': 'an enemy unit tried to enter its hex',
  'game.describe.concealLostWhyEntering':
    'tried to enter a hex holding a concealed or hidden enemy (SK4 8.3.2, ASLRB A12.15)',
  'game.describe.concealLostWhyCa': "changed its Gun's or vehicle's Covered Arc",
  'game.describe.concealLostWhyTransfer': 'took a weapon',
  'game.describe.concealLostWhyDeploy': 'deployed',
  'game.describe.concealLostWhyRecombine': 'recombined',
  'game.describe.concealLostWhyLeadership': 'used its leadership modifier',
  'game.describe.concealLostWhyBroken': 'broke',
  'game.describe.concealLostWhyWounded': 'was wounded',
  'game.describe.concealLostWhyReduced': 'suffered Casualty Reduction (ASLRB A12.14)',
  'game.describe.concealLostWhyVoluntary': 'dropped it',
  'game.describe.concealLostWhyCc': 'engaged in Close Combat',
  'game.describe.concealLostWhyMelee': 'ended the CCPh with an unbroken enemy in its hex',
  'game.describe.concealLostWhySearched':
    'in a Location successfully Searched (ASLRB A12.152, Case A/F)',
  'game.describe.concealLostWhySearch':
    "Searched in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyMopUp':
    "declared Mopping Up in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyBerserk':
    "went berserk in a Good Order enemy's LOS (ASLRB A12.14, Case A/E)",
  'game.describe.concealLostWhyOverstacked':
    "overstacked in a Good Order enemy's LOS (ASLRB A12.14, Case A/E)",
  'game.describe.concealLostWhyCaptured': 'captured (ASLRB A12.121, Case A)',
  'game.describe.concealLostWhyIfe':
    "its Gun used IFE in a Good Order enemy's LOS (ASLRB A12.121, Case G)",
  'game.describe.concealLostWhyRange0':
    "its Gun fired at a range of zero in a Good Order enemy's LOS (ASLRB A12.121, Case G)",
  'game.describe.concealLostWhyOpportunity':
    "designated an Opportunity Firer in a Good Order enemy's LOS (ASLRB A12.14)",
  'game.describe.concealLostWhyTc':
    "took a Task Check in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyLltc':
    "took a Leader Loss check in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyEntrench':
    "attempted to entrench in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyKindle':
    "attempted to set a Fire in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyPf':
    "took a PF check in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyMol':
    "took a MOL Check in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhyClearance':
    "made a Clearance attempt in a Good Order enemy's LOS (ASLRB A12.141, Case C)",
  'game.describe.concealLostWhySniperCheck':
    "made a Sniper Check in a Good Order enemy's LOS (ASLRB A12.141, Case C; A14.4)",
  'game.describe.concealLostWhyCaseH':
    "out of Concealment Terrain in a Good Order enemy's LOS (ASLRB A12.2, Case H)",
  'game.describe.concealLostWhyMotion':
    "in Motion in a Good Order enemy's LOS (ASLRB A12.2, Case B)",
  'game.describe.concealLostWhyVehicleHit':
    "a vehicle hit by ordnance in a Good Order enemy's LOS (ASLRB A12.2, Case A)",
  'game.describe.concealLostWhyImmobilized':
    "Immobilized by A-T mines in a Good Order enemy's LOS (ASLRB A12.2, Case A)",
  'game.describe.concealLostWhySmokeDispenser':
    "fired its Smoke Dispenser in a Good Order enemy's LOS (ASLRB A12.2, Case B)",
  'game.describe.concealLostWhyWpNmc':
    "took a WP NMC in a Good Order enemy's LOS (ASLRB A24.31, A12.14, Case A/E)",
  'game.describe.concealLostWhyWreck': 'wrecked: a wreck has no crew (ASLRB A12.1)',
  'game.describe.concealLostWhyPushed':
    "pushed its Gun in a Good Order enemy's LOS (ASLRB A12.121, Case A)",
  /** A vehicle's "?" lost for MP spent in a Good Order enemy's LOS (full ASL). */
  'game.describe.concealLostWhyVehicleMoved':
    "spent MP in a Good Order enemy's LOS (ASLRB A12.2, Case B)",
  /** `units` names the units, joined by ", "; `why` is one of the concealLostWhy texts, or the engine's reason. */
  'game.describe.concealmentLost': 'Concealment lost: {units} ({why})',
  'game.describe.concealmentLostIn': 'Concealment lost: {units} in {hex} ({why})',
  /** Why a Dummy "?" was removed (ASLRB A12.11): the end of the dummyRemoved lines. */
  'game.describe.dummyWhySearched': 'in a Location successfully Searched (ASLRB A12.152, Case A/F)',
  'game.describe.dummyWhyMoppedUp': 'in a building Mopped Up (ASLRB A12.153, Case A/F)',
  'game.describe.dummyWhyDetected': 'nothing real there to reveal (ASLRB A12.15)',
  'game.describe.dummyWhyDetection': 'the moving "?" could show no real unit (ASLRB A12.15)',
  'game.describe.dummyWhyAttacked':
    "a PTC or worse in a Good Order enemy's LOS (ASLRB A12.14, Case A)",
  'game.describe.dummyWhyChecks': 'failed a Morale Level 7 check (ASLRB A12.14)',
  'game.describe.dummyWhyWp': "a WP NMC in a Good Order enemy's LOS (ASLRB A24.31, A12.14, Case A)",
  'game.describe.dummyWhyBypass': 'an enemy unit ended its MPh in Bypass there (ASLRB A12.151)',
  'game.describe.dummyWhyMines': 'it could show no real unit to the minefield (ASLRB A12.11)',
  'game.describe.dummyWhyOpen': "moved into Open Ground in a Good Order enemy's LOS (ASLRB A12.11)",
  'game.describe.dummyWhyMoved': "Non-Assault Movement in a Good Order enemy's LOS (ASLRB A12.11)",
  'game.describe.dummyWhyNotEntered': 'it did not enter by the end of the APh (ASLRB A12.11)',
  'game.describe.dummyWhyVoluntary': 'its owner removed it (ASLRB A12.14)',
  'game.describe.dummyWhyPaatc': 'failed its PAATC (ASLRB A12.41)',
  'game.describe.dummyWhyCc': 'Dummies are removed before CC designation (ASLRB A11.19)',
  'game.describe.dummyWhyVehicleMoved':
    "spent MP, as the vehicle it claims, in a Good Order enemy's LOS (ASLRB A12.11, A12.2, Case B)",
  'game.describe.dummyWhyCaseH':
    "claiming a vehicle, out of Concealment Terrain in a Good Order enemy's LOS (ASLRB A12.11, A12.2, Case H)",
  'game.describe.dummyWhyMotion':
    "claiming a vehicle in Motion, in a Good Order enemy's LOS (ASLRB A12.11, A12.2, Case B)",
  'game.describe.dummyWhyStrip': 'a concealed enemy unit was shown to force it (ASLRB A12.14)',
  'game.describe.dummyWhyHit': 'a 5/8" Dummy stack hit by ordnance (Q&A to ASLRB A12.11 & D4.2)',
  'game.describe.dummyWhyHindrance':
    'its AFV Hindrance would have changed an attack, and it could show no AFV (ASLRB D9.4)',
  /** A Dummy removal; `n` is the number of Dummy "?" removed, `why` one of the dummyWhy texts or the engine's reason. */
  'game.describe.dummyWhyVolBreak':
    'an enemy unit ADJACENT declared a Voluntary Break on its account, and it held no unit (ASLRB A10.41, A12.11)',
  'game.describe.dummyRemovedBeneath':
    '{hex}: {n} Dummy "?" beneath the "?" over real units removed: {why}',
  'game.describe.dummyRemovedBeneathThe':
    '{hex}: the Dummy "?" beneath the "?" over real units removed: {why}',
  'game.describe.dummyRemovedCount': {
    one: '{hex}: {count} Dummy "?" removed: {why}',
    other: '{hex}: {count} Dummy "?" (a Dummy stack) removed: {why}',
  },
  'game.describe.dummyRemovedStack': '{hex}: Dummy "?" (a Dummy stack) removed: {why}',
  /** A FT attacking what it cannot see; `ft` names the FT. */
  'game.describe.ftUnseenHidden':
    '{ft} attacks any hidden vehicle in {hex}: a To Kill DR whether or not one is there (+2 Case K; ASLRB A22.34, C7.344)',
  'game.describe.ftUnseenCz':
    '{ft} predesignates the 5/8" "?" in {hex} as an AFV (+2 Case K; ASLRB A22.34, C7.344)',
  'game.describe.czNoVehicle':
    'The hit on the 5/8" "?" in {hex} strikes no vehicle: none is there (ASLRB C3.31)',
  /** Why a "?" showed one of its units (ASLRB A12.15): the end of the czShownKeeps line. */
  'game.describe.czShownWhyStrip': 'to strip an enemy "?" (ASLRB A12.14)',
  'game.describe.czShownWhyWa': 'to keep Wall Advantage (ASLRB B9.324)',
  'game.describe.czShownWhyMines': 'to a minefield it enters (ASLRB A12.11)',
  'game.describe.czShownWhyCc': 'its Strength Factor in Close Combat (ASLRB A11.19)',
  'game.describe.czShownWhyForceOut':
    'to force an enemy hidden Gun or concealed vehicle out (ASLRB A12.14, A12.34, A12.2)',
  'game.describe.czShownWhyPaatc':
    "a vehicle entering a concealed enemy's Location, before the PAATC it calls for (ASLRB A12.41, A12.15)",
  'game.describe.czShownWhyHindrance':
    'its AFV Hindrance changes an attack: no Dummy stack (ASLRB D9.4)',
  'game.describe.czShownWhyDemanded': 'a non-Dummy unit demanded, ASLRB A12.15',
  /** `unit` is the counter shown (4-4-7); `why` one of the czShownWhy texts, or the engine's reason. */
  'game.describe.czShownKeeps': 'A "?" in {hex} shows a {unit} and keeps its "?" ({why})',
  /** Who Searched, when the searchers are concealed from the reader (ASLRB A12.152); `side` is the side's name (German). */
  'game.describe.searchCzStack': 'A {side} "?" stack',
  /** A Search; `who` names the units (joined by ", ") or is searchCzStack; `drm` is the signed drm with its parts in parentheses. */
  'game.describe.searchEvery':
    '{who} in {hex} Searches (1 MF): Search dr {dr}, drm {drm}, Final {final}: every Accessible hex searched; TI until the Player Turn ends (ASLRB A12.152)',
  'game.describe.searchOwn':
    '{who} in {hex} Searches (1 MF): Search dr {dr}, drm {drm}, Final {final}: only its own hex searched; TI until the Player Turn ends (ASLRB A12.152)',
  'game.describe.searchLeftOut': {
    one: '{who} in {hex} Searches (1 MF): Search dr {dr}, drm {drm}, Final {final}: {count} hex left out; TI until the Player Turn ends (ASLRB A12.152)',
    other:
      '{who} in {hex} Searches (1 MF): Search dr {dr}, drm {drm}, Final {final}: {count} hexes left out; TI until the Player Turn ends (ASLRB A12.152)',
  },
  /** The hexes a Search covered; `searched` and `left` are hexes joined by spaces. */
  'game.describe.searchHexes': 'Searched: {searched} (ASLRB A12.152)',
  'game.describe.searchHexesLeftOut': 'Searched: {searched}; left out: {left} (ASLRB A12.152)',
  /** What a Search or Mopping Up found, one item each, the items joined by "; " in searchFound and mopUpResult. */
  'game.describe.dummiesRemoved': '{n} Dummy "?" removed',
  'game.describe.searchFoundHidden':
    'a hidden {unit} placed beneath a "?" and revealed (A12.31, Case A/F)',
  'game.describe.searchFoundHiddenLevel':
    'a hidden {unit} on level {level} placed beneath a "?" and revealed (A12.31, Case A/F)',
  /** A unit in the searchFoundLose list, above ground level. */
  'game.describe.searchFoundUnitLevel': '{unit} (level {level})',
  /** `units` names the units that lose their "?", joined by ", "; `count` is their number. */
  'game.describe.searchFoundLose': {
    one: '{units} loses "?" (Case A/F)',
    other: '{units} lose "?" (Case A/F)',
  },
  'game.describe.searchFoundMines': 'a minefield: its presence, strength unknown (B28.48)',
  'game.describe.searchFoundDummyMines': 'a Dummy minefield, removed (B28.47)',
  /** `fort` is the kind of Fortification, as the rules name it. */
  'game.describe.searchFoundFort': 'a hidden {fort} revealed (A12.33)',
  'game.describe.searchFoundFortifiedLevel': 'level {level} is a Fortified Location (B23.911)',
  'game.describe.searchFoundFortifiedGround': 'the ground level is a Fortified Location (B23.911)',
  'game.describe.searchFoundSetDc': 'a hidden Set DC revealed (A23.72)',
  'game.describe.searchFoundSetDcLevel': 'a hidden Set DC on level {level} revealed (A23.72)',
  /** What a Search found in a hex; `found` is the items above, joined by "; ". */
  'game.describe.searchFound': '{hex}: {found}',
  'game.describe.searchFoundNothing': '{hex}: nothing found',
  /** The result of a Search or Mopping Up Casualty dr (the {result} below); `victims` names the units, joined by ", ". */
  'game.describe.searchCasualtyReduction': 'Casualty Reduction to {victims}',
  /** `side` is the side's name (German); `drm` is the signed drm with its parts in parentheses; `result` is searchCasualtyReduction or "no effect". */
  'game.describe.searchCasualty':
    '{side} Search Casualty dr {dr}, drm {drm}, Final {final}: {result} (ASLRB A12.154)',
  'game.describe.searchCasualtyUndecided':
    '{side} Search Casualty dr {dr} (its drm not shown: it did not decide): {result} (ASLRB A12.154)',
  'game.describe.mopUpCasualty':
    '{side} Mopping Up Casualty dr {dr}, drm {drm}, Final {final}: {result} (ASLRB A12.154)',
  'game.describe.mopUpCasualtyUndecided':
    '{side} Mopping Up Casualty dr {dr} (its drm not shown: it did not decide): {result} (ASLRB A12.154)',
  /** `units` names the units, joined by ", "; `count` is their number; `building` is its hex, or its first and last hexes joined by "–". */
  'game.describe.mopUp': {
    one: '{units} Mops Up {building}: TI until the Player Turn ends (ASLRB A12.153)',
    other: '{units} Mop Up {building}: TI until the Player Turn ends (ASLRB A12.153)',
  },
  /** What Mopping Up did, one item each, the items joined by "; " in mopUpResult; `hexes` is joined by ", ". */
  'game.describe.mopUpPlaced': 'hidden units placed beneath a "?" in {hexes}',
  'game.describe.mopUpSecured': 'secured: {side} Control of the building and all its Locations',
  'game.describe.mopUpFortified': '{hex} is a Fortified Location (B23.911)',
  'game.describe.mopUpSurrender': {
    one: '{count} broken unit surrenders',
    other: '{count} broken units surrender',
  },
  'game.describe.mopUpNotSecured': 'not secured: a concealed unit remains',
  /** `results` is the items above, joined by "; ". */
  'game.describe.mopUpResult': '{results} (ASLRB A12.153)',
  'game.describe.mopUpNoGuard':
    '{unit} cannot surrender: no unit in the building has room to guard it (ASLRB A20.51)',
  'game.describe.czOvr':
    'Detection revealed only {smc} in {hex}: the ATTACKER attempts an Infantry OVR, and any other real unit there must be revealed (ASLRB A12.15, A4.15)',
  /** Units that tried to enter a hex holding only concealed enemies; `units` names them, joined by ", ". */
  'game.describe.bounceDetected':
    '{units} forced back from {hex} by Detection: it loses its "?" and ends its MPh where it stands, the MF spent there (ASLRB A12.15)',
  'game.describe.bounceConcealed':
    '{units} stopped short of {hex}: it held only a concealed stack (SK4 8.3.2), the MF are spent where they stand',
  /** Why a hut collapsed (SK4): the {why} of hutCollapsed; `afv` names the AFV. */
  'game.describe.hutWhyKia': 'a KIA result inside it',
  'game.describe.hutWhyAfvEntered': '{afv} drove in',
  'game.describe.hutWhyAfvLeft': '{afv} drove out',
  'game.describe.hutWhyAfvTurned': '{afv} turned inside it',
  'game.describe.hutCollapsed': 'The hut in {hex} collapses ({why}): no TEM from now on',
  /** The PTC of a unit in a collapsing hut; these lines are joined by "; ". */
  'game.describe.hutPtcPinned': '{unit} PTC vs 8: DR {dr} → pinned',
  'game.describe.hutPtcPasses': '{unit} PTC vs 8: DR {dr} → passes',
  /** `units` names the units, joined by ", ". */
  'game.describe.bambooEntered':
    '{units} into the bamboo of {hex}: all MF spent (+1 for Defensive First Fire); CX and pinned once the fire is over',
  /** Why a hidden unit was revealed (SK2, ASLRB A12.3): the end of the hipRevealed line. */
  'game.describe.hipWhyFire': 'it fired',
  'game.describe.hipWhyCa': 'it changed its Covered Arc',
  'game.describe.hipWhyMoved': 'it moved',
  'game.describe.hipWhySeen': 'a Good Order enemy within 16 hexes has a LOS to it in Open Ground',
  'game.describe.hipWhyEntered': 'an enemy unit tried to enter its hex',
  'game.describe.hipWhyHit': 'an attack affected it',
  'game.describe.hipWhyAdvanced': 'an enemy unit advanced into its hex',
  'game.describe.hipWhyManhandle': 'it was manhandled',
  'game.describe.hipWhyBerserk':
    "it went berserk in a Good Order enemy's LOS (ASLRB A12.14, A12.3)",
  'game.describe.hipWhyOverstacked':
    "it is overstacked in a Good Order enemy's LOS (ASLRB A12.14, A12.3)",
  'game.describe.hipWhyVoluntary':
    'revealed rather than take the PAATC an enemy vehicle entering its Location calls for (ASLRB A12.41, A12.3)',
  'game.describe.hipWhyPaatc':
    'failed the PAATC an enemy vehicle entering its Location calls for, and is pinned (ASLRB A12.41, A12.3)',
  'game.describe.hipWhySearch': 'found by a Search (ASLRB A12.152)',
  'game.describe.hipWhyWpNmc': 'WP was placed in its Location (ASLRB A24.31, A12.3)',
  'game.describe.hipWhyCaseH':
    "on the road out of Concealment Terrain in a Good Order enemy's LOS (ASLRB A12.2, A12.3, Case H)",
  /** Full ASL: a hidden unit seen out of Concealment Terrain goes beneath a "?"; the enemy reads hipCzPlaced, its owner hipBeneathCz. */
  'game.describe.hipCzPlaced':
    'A "?" is placed in {hex}: a hidden unit there out of Concealment Terrain is in a Good Order enemy ground unit\'s LOS (ASLRB A12.34)',
  'game.describe.hipBeneathCz':
    'Hidden {unit} in {hex} goes beneath a "?": out of Concealment Terrain, it is in a Good Order enemy ground unit\'s LOS (ASLRB A12.34)',
  /** `why` is one of the hipWhy texts, or the engine's reason. */
  'game.describe.hipRevealed': 'Hidden {unit} revealed in {hex}: {why}',
} as const satisfies Catalog;
