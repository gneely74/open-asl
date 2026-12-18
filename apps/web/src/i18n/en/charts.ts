import type { Catalog } from '..';

/**
 * The English text of the rules charts (src/panels/Charts.tsx and src/panels/chartData.ts).
 *
 * Game terms and notation (MMC, DRM, FFMO, TH#, ROF…) and rule numbers (SK1 3.2, ASLRB A25.43)
 * are written as the rules print them. A bulleted line that opens on a bold lead takes it as
 * `{lead}`: the message whose key ends in `Lead`, or, where there is none, a number.
 */
export const charts = {
  'charts.binder.title': 'Charts',
  /** The page title of the charts' own window. */
  'charts.binder.windowTitle': 'Charts · Open ASL',
  'charts.binder.kicker': 'Quick reference',
  'charts.binder.sections': 'Chart sections',
  /** A section tab's tooltip: its name, and the digit key that opens it. */
  'charts.binder.tabTitle': '{section} ({n})',
  /** Key hint: `{first}`–`{last}` are digit keys, `{back}` `{forward}` arrow keys, as key caps. */
  'charts.binder.hintTurn': '{first}–{last} {back} {forward} turn the page',
  /** Key hint in the charts' own window: `{esc}` is the Esc key cap. */
  'charts.binder.hintCloseWindow': '{esc} close the window',
  /** Key hint in the dialog: `{c}` and `{esc}` are the C and Esc key caps. */
  'charts.binder.hintClose': '{c} {esc} close',
  /** The Escape key, as its key cap reads. */
  'charts.binder.escKey': 'Esc',
  'charts.binder.popOut': 'Pop out',
  'charts.binder.popOutTitle':
    'Open the charts in a window of their own, to keep beside the game or on a second screen',
  'charts.binder.close': 'Close',
  'charts.binder.closeWindow': 'Close the window',

  'charts.section.fire': 'Infantry Fire',
  /** Under a section's name in the rail: what the section holds. */
  'charts.section.fireBlurb': 'IFT, DRM, FP',
  'charts.section.cc': 'Close Combat',
  'charts.section.ccBlurb': 'Kill #, Hand-to-Hand, Ambush',
  'charts.section.morale': 'Morale & Rally',
  'charts.section.moraleBlurb': 'MC, Rally, Wounds, Leaders',
  'charts.section.move': 'Movement & Rout',
  'charts.section.moveBlurb': 'MF, PP, Rout',
  'charts.section.terrain': 'Terrain',
  'charts.section.terrainBlurb': 'TEM, MF, LOS',
  'charts.section.guns': 'Guns',
  'charts.section.gunsBlurb': 'To Hit, LATW, TH DRM, Manhandling',
  'charts.section.vehicles': 'Vehicles',
  'charts.section.vehiclesBlurb': 'To Kill, AFV Destruction, Bog, MP',
  'charts.section.afv': 'AFV Counter',
  'charts.section.afvBlurb': 'Reading a vehicle counter',
  'charts.section.sequence': 'Sequence of Play',
  'charts.section.sequenceBlurb': 'Phase by phase',

  /** Not Allowed, in a table cell. */
  'charts.common.notAllowed': 'NA',
  'charts.common.notes': 'Notes',
  'charts.common.nationality': 'Nationality',
  /** A column heading: the Gun of each row. */
  'charts.common.gun': 'Gun',
  /** A column heading: the IFT column a hit attacks on. */
  'charts.common.fpColumn': 'FP column',

  // ------------------------------------------------------------------------------ Infantry Fire

  'charts.fire.iftTitle': 'Infantry Fire Table',
  /** The IFT's corner headings, each before an arrow: HE row, FP columns, DR rows. */
  'charts.fire.iftHe': 'HE',
  'charts.fire.iftFp': 'FP',
  'charts.fire.iftDr': 'DR',
  'charts.fire.diceTitle': 'Dice to watch',

  'charts.iftResult.kia':
    '# targets (random) eliminated; the rest break, or take Casualty Reduction if already broken.',
  'charts.iftResult.k':
    'One target (random) takes Casualty Reduction; every other target takes a Morale Check at +#.',
  'charts.iftResult.mc': 'Every target takes a Morale Check, adding # to the DR.',
  'charts.iftResult.nmc': 'Every target takes an unmodified Morale Check.',
  'charts.iftResult.ptc': 'Every unbroken, unpinned target rolls against its Morale or is Pinned.',
  'charts.iftResult.none': 'No effect (broken targets in the hex may still gain DM).',

  'charts.iftDrm.title': 'IFT DRM',
  'charts.iftDrm.leader': 'Leader directing the fire',
  'charts.iftDrm.leaderNote': 'One unit or Fire Group per Player Turn; never with a FT',
  'charts.iftDrm.tem': 'Terrain of the target hex',
  'charts.iftDrm.hindrance': 'Per Hindrance hex between firer and target',
  'charts.iftDrm.hindranceNote': 'Orchard, grain, brush; not the firer’s or target’s own hex',
  'charts.iftDrm.smoke': 'Per Smoke hex in or along the LOS',
  'charts.iftDrm.smokeNote': '+3 firing out of a Smoke hex',
  'charts.iftDrm.ffmo': 'FFMO: moving target in Open Ground',
  'charts.iftDrm.ffmoNote': 'Cancelled by any Hindrance',
  'charts.iftDrm.ffnam': 'FFNAM: moving target not Assault Moving',
  'charts.iftDrm.cx': 'Firer or directing leader is CX',
  'charts.iftDrm.flamethrower': 'Target carries a Flamethrower (each)',
  'charts.iftDrm.manhandling': 'Target is manhandling a Gun',
  'charts.iftDrm.manhandlingNote': 'Hazardous Movement: no FFMO/FFNAM as well',
  'charts.iftDrm.heightAdvantage': 'Height Advantage: fired on from below',
  'charts.iftDrm.heightAdvantageNote': 'Only with no other positive TEM; not vs mortars',
  'charts.iftDrm.emplaced': 'Emplaced Gun and its crew',
  'charts.iftDrm.gunshield': 'Gunshield: crew fired on through its Covered Arc',
  'charts.iftDrm.gunshieldNote': '+1 vs mortars; none vs FT',
  'charts.iftDrm.losBlocked': 'Hindrance + Smoke totalling +6 blocks the LOS',
  'charts.iftDrm.ffmoPhases': 'FFMO/FFNAM: Defensive First Fire and Residual FP only',
  'charts.iftDrm.ftNoTem': 'FT ignores leadership and TEM',

  'charts.fpMods.title': 'FP modifiers',
  'charts.fpMods.pointBlank': 'Point Blank Fire: target adjacent',
  'charts.fpMods.longRange': 'Long range: beyond normal range, up to double',
  'charts.fpMods.advancingFire': 'Firing in the AFPh',
  'charts.fpMods.pinned': 'Pinned firer',
  'charts.fpMods.subsequentFirst': 'Subsequent First Fire',
  'charts.fpMods.finalFire': 'Final Fire by a First Fire unit (adjacent only)',
  'charts.fpMods.loneSmc': 'Lone SMC firing a MG',
  'charts.fpMods.longMg': 'SW MG beyond 16 hexes (a leader must direct it) vs unbroken Infantry',
  'charts.fpMods.concealed': 'Target concealed, or a hidden Gun',
  'charts.fpMods.assaultFire': 'Assault Fire: underlined-FP unit in the AFPh',
  'charts.fpMods.assaultFireNote': 'Added last, to its own FP; not beyond normal range',
  /** The value column, "col" for an IFT column: a shift of one column to the left. */
  'charts.fpMods.coweringShift': '−1 col',
  'charts.fpMods.cowering': 'Cowering: original doubles, no leader directing',
  /** The value column: a shift of two IFT columns to the left. */
  'charts.fpMods.coweringInexperiencedShift': '−2 col',
  'charts.fpMods.coweringInexperienced': 'Cowering with an Inexperienced MMC in the attack',
  /** The value column: an IFT column. */
  'charts.fpMods.columnValue': 'col',
  'charts.fpMods.column': 'Fire on the highest column not above the total FP',
  'charts.fpMods.halvings': 'Halvings keep their fractions and all stack',
  /** The value column: half the IFT column fired on. */
  'charts.fpMods.residualValue': '½ col',
  'charts.fpMods.residual': 'Residual FP: half the column fired on, max 12',
  'charts.fpMods.residualNote': 'One column less per positive DRM from outside the hex',
  'charts.fpMods.fpf': 'Final Protective Fire: SFF and PBF together',
  'charts.fpMods.fpfNote': 'Then the firers take an NMC on the same DR',

  'charts.fireDice.cowerLead': 'Doubles',
  'charts.fireDice.cower': '{lead} on MMC fire with no leader directing: the attack cowers.',
  /** `{lead}` is the number 12. */
  'charts.fireDice.mc12':
    '{lead} on a Morale Check: Casualty Reduction as well as breaking (eliminated if already broken).',
  /** `{lead}` is the number 12. */
  'charts.fireDice.rally12': '{lead} on a Rally DR: Casualty Reduction.',
  /** `{lead}` is the number 2. */
  'charts.fireDice.newLeader':
    '{lead} on a first MMC self-rally or any MMC CC DR: roll for a new leader.',
  'charts.fireDice.exactPassLead': 'Exact pass',
  'charts.fireDice.exactPass': '{lead} of a Morale Check (DR = Morale): the unit is Pinned.',
  'charts.fireDice.elrLead': '> ELR',
  'charts.fireDice.elr':
    '{lead} failing an MC by more than ELR: the unit is replaced by a lesser one.',
  'charts.fireDice.rofLead': 'ROF',
  'charts.fireDice.rof':
    '{lead} coloured die ≤ ROF: the weapon may fire again, in the PFPh and DFPh alike; in the MPh until it or its manning unit is marked Final Fire (SFF, FPF).',
  'charts.fireDice.breakdownLead': 'B#',
  'charts.fireDice.breakdown':
    '{lead} original DR ≥ B# (12 if none printed): the weapon malfunctions. −2 in SFF or Final Fire after First Fire.',
  'charts.fireDice.removalLead': 'X#',
  'charts.fireDice.removal':
    '{lead} FT removed after an original DR ≥ 10; DC used up after it attacks.',
  'charts.fireDice.molLead': 'MOL',
  'charts.fireDice.mol':
    "{lead} full ASL, by special rule only: any Personnel unit, PBF/TPBF only; a MOL Check dr ≤ 3 first (+1 HS or crew, +2 SMC, +1 CX, +1 vs a non-AFV), then +4 FP after all modification. On the attack's coloured dr a 1 sets a Flame in the target Location, a 6 breaks the thrower and voids his FP and the MOL (a Flame in his).",
  'charts.fireDice.thrownDcLead': 'Thrown DC',
  'charts.fireDice.thrownDc':
    '{lead} full ASL: by an unpinned Good Order (or berserk) unit into an ADJACENT Location in its LOS, never up a level or into its own Location, in the PFPh, DFF, DFPh or AFPh (never SFF/FPF, never by a unit marked First Fire). 30 FP +2 at the target, then its own Location attacked at +3 (+1 each in the AFPh unless Opportunity Fire); an Original DR ≥ X# on the first malfunctions, no attack; vs a predesignated AFV a Position DR +2.',
  'charts.fireDice.setDcLead': 'Set DC',
  'charts.fireDice.setDc':
    '{lead} full ASL: Set with all MF as Hazardous Movement and a dr ≤ US# (leader drm); detonated from a subsequent Player Turn by its unit 2–6 hexes away in LOS on a NTC: 36+ column (16 vs concealed) at -3, no TEM; DR + 1 per enemy unit there ≥ X# malfunctions; a Final KIA rubbles the building Location; 12 Residual FP in DFF. Removed by Clearance; never Recovered.',
  'charts.fireDice.dcPositionLead': 'DC Position',
  'charts.fireDice.dcPosition':
    '{lead} full ASL vs an AFV: ≤ 5 its Aerial AF, 6–8 its AF (TK 16, +1 rear), 9–11 a new DR vs its Vulnerable crew, ≥ 12 Area Fire vs the other unarmored units. DRM +2 Thrown, +2 Non-Stopped/Motion/concealed, +1 hull front, +1 CE, +1 CX, +1 Thrown in the AFPh, -1 hull rear, -2 Immobile, -2 OT, -1/-2 from higher (Case B).',
  'charts.fireDice.ftLead': 'FT',
  'charts.fireDice.ft':
    '{lead} full ASL: no Long Range attack through an obstructed LOS; none at a target more than two levels higher or lower, half FP at exactly two; one FT or DC per unit per Player Turn.',
  'charts.fireDice.wpNmcLead': 'WP NMC',
  'charts.fireDice.wpNmc':
    '{lead} full ASL: every unit in the WP Location, friend or foe, takes a NMC (not a non-CE Closed-Topped AFV; ordnance WP fired as First Fire at a moving stack: the moving units only), leadership and CE as for any MC, its TEM subtracted; a WP grenade\'s NMC with a coloured 6, or ordnance WP on a Critical Hit or Air Burst, adds the TEM instead. A unit it breaks takes DM; "?" is lost in a Good Order enemy LOS.',
  'charts.fireDice.wpFireLead': 'WP Fire',
  'charts.fireDice.wpFire':
    '{lead} full ASL, EC Dry or Very Dry: at the end of his MPh the placer makes a Flame DR for each of his WP Locations in Burnable Terrain: no EC DRM, -1 unless EC are Very Dry, -2 in a building.',
  'charts.fireDice.repairLead': 'Repair',
  'charts.fireDice.repair': '{lead} dr ≤ repair #; dr 6 destroys it.',
  'charts.fireDice.inexperiencedLead': 'Inexperienced',
  'charts.fireDice.inexperienced':
    '{lead} or captured: SW B#/X# lowered (−1 / −2), captured ROF −1.',

  // ------------------------------------------------------------------------------ Close Combat

  'charts.cc.cctTitle': 'Close Combat Table',
  'charts.cc.hthTitle': 'Hand-to-Hand CC Table',
  'charts.cc.odds': 'Odds',
  'charts.cc.kill': 'Kill #',

  'charts.ccResolution.belowLead': 'Below',
  'charts.ccResolution.below': '{lead} the Kill #: every attacked unit is eliminated.',
  'charts.ccResolution.equalLead': 'Equal to',
  'charts.ccResolution.equal':
    '{lead} the Kill #: one attacked unit (random) takes Casualty Reduction.',
  'charts.ccResolution.aboveLead': 'Above',
  'charts.ccResolution.above': '{lead} the Kill #: no effect.',
  'charts.ccResolution.odds':
    'Odds are attacker FP to defender FP; an SMC counts 1. No TEM, no SW, no PBF.',
  'charts.ccResolution.simultaneous':
    'Simultaneous unless there is an Ambush: the ATTACKER declares, the DEFENDER declares, then all attacks resolve.',
  'charts.ccResolution.once':
    'No unit attacks, or is attacked, more than once a CCPh. Unbroken units of both sides left in the hex: Melee.',

  'charts.hth.japaneseLead': 'Japanese',
  'charts.hth.japanese':
    '{lead} Infantry the ATTACKER in a CC/Melee, or ambushing: that CC becomes (and stays) Hand-to-Hand.',
  'charts.hth.revertsLead': 'Reverts',
  'charts.hth.reverts':
    '{lead} to the normal chart when every Japanese unit in it was ambushed and/or is pinned.',
  'charts.hth.drmLead': '−1 DRM',
  'charts.hth.drm':
    '{lead} to each Japanese Hand-to-Hand attack vs Infantry, unless every Japanese Infantry unit in it is pinned.',
  'charts.hth.noAfv':
    'Never by or vs an AFV. A Reduced-Strength Japanese unit keeps its Full-Strength CCV (its Close Combat Value vs an AFV).',
  'charts.hth.results':
    'Results read as on the Close Combat Table: below the Kill # eliminates, equal is Casualty Reduction.',

  'charts.hthGurkha.gurkhasLead': 'Gurkhas',
  'charts.hthGurkha.gurkhas':
    '{lead} full ASL: when unbroken Gurkha Infantry are the ATTACKER in a CC/Melee, or Ambush, the Gurkha player may make it Hand-to-Hand (the wheel entry "Hand-to-Hand (Gurkha)"), unless every Gurkha in it was Ambushed, is pinned or is withdrawing. It stays Hand-to-Hand for both sides while the Melee lasts.',
  'charts.hthGurkha.drmLead': '−1 DRM',
  'charts.hthGurkha.drm':
    '{lead} full ASL: to each Gurkha Hand-to-Hand attack vs Infantry, unless every Gurkha in it is pinned or Unarmed. Never by or vs a vehicle or a pillbox occupant: they use the normal Kill Numbers.',

  'charts.ccDrm.title': 'CC DRM',
  'charts.ccDrm.leader': 'Leader adding to his MMC’s attack (not when alone)',
  'charts.ccDrm.broken': 'Attacking broken units',
  'charts.ccDrm.brokenNote': 'Broken units only defend',
  'charts.ccDrm.cxAttacker': 'Attacker is CX',
  'charts.ccDrm.cxTarget': 'Attacking a CX unit',
  'charts.ccDrm.ambusher': 'Ambusher attacking',
  'charts.ccDrm.ambushed': 'Attacking an ambusher',
  'charts.ccDrm.pinned': 'Pinned unit’s FP',

  'charts.ambush.title': 'Ambush',
  'charts.ambush.foot':
    'Checked when Advancing into CC in woods or a building (any terrain if a side is concealed). Each side rolls a dr; one at least 3 lower ambushes, and resolves its attacks first.',
  'charts.ambush.cx': 'CX',
  'charts.ambush.pinned': 'Pinned',
  'charts.ambush.inexperienced': 'Inexperienced',
  'charts.ambush.leader': 'One leader (if not alone)',
  'charts.ambush.concealed': 'Concealed',

  // ------------------------------------------------------------------------------ Morale & Rally

  'charts.morale.commissarTitle': 'Commissar (full ASL)',
  'charts.morale.leaderCreationTitle': 'Leader Creation',
  /** A column heading of the Leader Creation table: the final dr rolled. */
  'charts.morale.finalDr': 'Final dr',
  /** A column heading of the Leader Creation table: the leader created. */
  'charts.morale.leader': 'Leader',
  /** The Leader Creation table: no leader is created. */
  'charts.morale.noLeader': 'None',

  'charts.mc.title': 'Morale Check',
  'charts.mc.pass': 'Pass: roll at or under current Morale',
  /** The value column: the Morale Check is failed. */
  'charts.mc.fail': 'fail',
  'charts.mc.break': 'Break: flip, mark DM; Pin and CX removed',
  'charts.mc.breakNote': 'Broken unit failing: Casualty Reduction instead',
  'charts.mc.leader': 'Leader’s modifier for others, if he passed unpinned',
  'charts.mc.leaderNote': 'Best leader checks first; never applies to himself',
  'charts.mc.llmc': 'Leader killed: lower-Morale units take an NMC',
  'charts.mc.lltc': 'Leader broken: lower-Morale units take a PTC',
  'charts.mc.pinnedGroup': 'Pinned',
  'charts.mc.pinned': 'FP halved, no movement, no ROF, no leadership',
  'charts.mc.pinnedNote': 'Removed at the end of the CCPh',

  'charts.rally.title': 'Rally',
  'charts.rally.foot':
    'One attempt per unit per Player Turn. Boxed-Morale units may self-rally, and the ATTACKER may try with one other MMC; no self-rally beside a Good Order leader (ASL A10.63).',
  'charts.rally.leader': 'Rallying leader',
  'charts.rally.cover': 'In woods or a building',
  'charts.rally.dm': 'Under Desperation Morale (DM)',
  'charts.rally.selfRally': 'Self-rally (a leader can’t use his own modifier)',
  'charts.rally.dmRemoved': 'DM removed at end of RPh unless next to a Known Enemy',

  'charts.commissar.setupLead': 'Setup',
  'charts.commissar.setup':
    '{lead} in a scenario dated 10/42 or earlier, one 8-0 may become a 9-0 Commissar and one 8-1 a 10-0 Commissar, never more Commissars than other leaders; an 8+1 only by OB.',
  'charts.commissar.checksLead': 'Checks',
  'charts.commissar.checks':
    '{lead} he takes a MC first in his Location; never a LLMC/LLTC himself; his loss gives one to every unit there, whatever its Morale.',
  /** `{lead}` is the number +1. */
  'charts.commissar.morale':
    '{lead} Morale to every other friendly Infantry unit in his Location while he is unpinned and unbroken (not a Commissar or Morale 10 unit); no other leader’s DRM to their MC, TC or Rally.',
  'charts.commissar.rallyLead': 'Rally',
  'charts.commissar.rally':
    '{lead} he must try to rally every broken unit in his Location (his RPh action, rolled at the end of the RPh if not taken), with no DM; one that fails is Replaced by the next lower unit, else Reduced or eliminated. Broken, he must Self-Rally.',
  'charts.commissar.berserkLead': 'Berserk',
  'charts.commissar.berserk':
    '{lead} every friendly Infantry unit in his Location goes berserk with him (not those immune to Heat of Battle). Never Replaced or Disrupted.',

  /** A sub-heading: the drm of the Leader Creation dr. */
  'charts.leaderDrm.group': 'drm',
  'charts.leaderDrm.majors': 'American, British or German',
  'charts.leaderDrm.minors': 'Russian or Italian',
  'charts.leaderDrm.odds': 'Per CC odds column below 1-1',
  'charts.leaderDrm.morale': 'Creating unit’s Morale ≤ 6',
  'charts.leaderDrm.broken': 'Creating unit was broken',

  'charts.wounds.title': 'Wounds',
  'charts.wounds.foot':
    'Wounded: 3 MF, no portage, no Double Time, Morale and leadership one worse.',
  'charts.wounds.wounded': 'Wounded: place a Wound counter',
  'charts.wounds.eliminated': 'Eliminated',
  'charts.wounds.already': 'Already wounded',

  // ------------------------------------------------------------------------------ Movement & Rout

  'charts.move.humanWaveTitle': 'Human Wave (full ASL)',
  'charts.move.mfPpTitle': 'MF by Portage',
  /** A column heading of the MF by Portage table: the Portage Points carried. */
  'charts.move.ppCarried': 'PP carried',
  'charts.move.movingTitle': 'Moving',
  'charts.move.routingTitle': 'Routing',

  /** Column headings of MF by Portage: an MMC alone or with a leader, CX or not. */
  'charts.mfPp.alone': 'Alone',
  'charts.mfPp.aloneCx': 'Alone CX',
  'charts.mfPp.withLeader': 'With leader',
  'charts.mfPp.cxLeader': 'CX + leader',
  'charts.mfPp.foot':
    'An MMC carries 3 PP free (2 when CX) and spends 1 MF per PP over that. A leader moving with it adds his 1 PP (none when he is CX too). CX + leader assumes both are CX. Inexperienced MMC: 1 MF less. SMC: 6 MF (8 CX), 1 PP free, 2 PP at most.',

  'charts.movement.mmcLead': '4 MF',
  'charts.movement.mmc': '{lead} MMC; 6 MF SMC (3 wounded); 3 MF Inexperienced MMC.',
  'charts.movement.leaderBonusLead': '+2 MF',
  'charts.movement.leaderBonus':
    '{lead} MMC starting and ending with a leader, moving as one stack.',
  'charts.movement.doubleTimeLead': 'Double Time',
  'charts.movement.doubleTime': '{lead} +2 MF, declared at the start; the unit becomes CX.',
  'charts.movement.roadLead': 'Road',
  'charts.movement.road': '{lead} +1 MF if every hexside crossed this phase is a road.',
  'charts.movement.assaultMoveLead': 'Assault Move',
  'charts.movement.assaultMove': '{lead} one hex only, not all MF: no FFNAM.',
  'charts.movement.smokeLead': 'Smoke',
  'charts.movement.smoke':
    '{lead} +1 MF to enter. Grenades: 1 MF own hex, 2 adjacent; dr ≤ exponent.',
  'charts.movement.grenadesLead': 'Grenades',
  'charts.movement.grenades':
    '{lead} full ASL: into a Location: 1 MF its own, 2 MF any other; up a stairwell or one Crest Line only on a subsequent dr 1–3 (else its own Location); never two levels up, never from an upper level into another hex; not into the three upwind hexes in a Mild Breeze; in Heavy Winds only inside a building.',
  'charts.movement.wpGrenadesLead': 'WP grenades',
  'charts.movement.wpGrenades':
    '{lead} full ASL: U.S. squads, British from 1944; announced before the dr, exponent one less (0: none); a ½" +1 WP counter four levels high; one SMOKE attempt of either kind per unit per MPh.',
  'charts.movement.driftLead': 'Drift',
  'charts.movement.drift':
    '{lead} full ASL, Mild Breeze: each original ⅝" SMOKE counter or Blaze drifts as many gray counters downwind as its DRM (gray WP +1 for WP), at the first RPh and each AFPh; gone with its source or a wind change, the furthest off as its source disperses.',
  'charts.movement.stackingLead': 'Stacking',
  'charts.movement.stacking': '{lead} 3 squads (or equivalent) plus 4 SMC per side per hex.',
  'charts.movement.advanceLead': 'Advance',
  'charts.movement.advance':
    '{lead} one hex in the APh, into enemy hexes too; becomes CX if it takes all MF.',

  'charts.humanWave.declareLead': 'Declare',
  'charts.humanWave.declare':
    '{lead} in the MPh, from a leader’s wheel: ≥ 1 MMC from each hex of a chain of ≥ 3 adjacent hexes (an average of 2 MMC a hex) and a leader, Good Order, unmoved, none beside an enemy unit; one of them sees the target within 8 hexes.',
  'charts.humanWave.grainLead': 'Grain',
  'charts.humanWave.grain':
    '{lead} the Hex Grain (or alternate) through the target closest to such a unit, chosen on the map; its HW Direction counter points the way.',
  'charts.humanWave.impulseLead': 'Impulse',
  'charts.humanWave.impulse':
    '{lead} 8 MF; each unit does one thing an Impulse: a Forward Location, a Side Location with an enemy unit, up/down, Wire or an entrenchment; it must enter a Forward Location with a Known enemy unit. No re-entry of a Location left, or one next to it.',
  'charts.humanWave.rangeLead': 'Range',
  'charts.humanWave.range':
    '{lead} a unit that moved away from the grain carries a HW Range counter and may not move farther from it.',
  'charts.humanWave.fireLead': 'Fire',
  'charts.humanWave.fire':
    '{lead} the defender fires only at each Impulse’s end, Location by Location in any order; mandatory TPBF at units that entered his Location.',
  'charts.humanWave.statusLead': 'Status',
  'charts.humanWave.status':
    '{lead} no pins, PAATC, Heat of Battle or LLTC while a HW Unit; +1 Morale (unless broken) and Lax for the Player Turn.',

  'charts.rout.who':
    'Only units under DM rout. A broken unit must rout if adjacent to a Known Enemy, or in Open Ground where it could be Interdicted.',
  'charts.rout.mfLead': '6 MF',
  'charts.rout.mf': '{lead} (3 wounded SMC), never more.',
  'charts.rout.shelter':
    'Head for the nearest woods or building within 6 MF and stop there; one no farther from the enemy may be ignored.',
  'charts.rout.never':
    'Never closer to a Known Enemy in LOS, and never adjacent again to one it is already next to.',
  'charts.rout.lowCrawlLead': 'Low Crawl',
  'charts.rout.lowCrawl': '{lead} one hex for all MF; cannot be Interdicted.',
  'charts.rout.cannot':
    'A unit that must rout and cannot is eliminated. SW over portage is dropped first.',
  'charts.rout.interdictionLead': 'Interdiction',
  'charts.rout.interdiction':
    '{lead} routing into Open Ground in LOS and normal range of a Good Order enemy: NMC; failure is Casualty Reduction.',

  // ------------------------------------------------------------------------------ Terrain

  'charts.terrain.tecTitle': 'Terrain Effects',
  /** Column headings of the Terrain Effects table. */
  'charts.terrain.terrain': 'Terrain',
  'charts.terrain.mf': 'MF',
  'charts.terrain.tem': 'TEM',
  'charts.terrain.los': 'LOS',
  /** The LOS column: the terrain is a Hindrance, +1 to the DR. */
  'charts.terrain.losHindrance': '+1 Hindrance',
  /** The LOS column: the terrain blocks the LOS. */
  'charts.terrain.losObstacle': 'Obstacle',

  'charts.terrainNotes.open': 'FFMO and Interdiction apply.',
  'charts.terrainNotes.woods': 'Rout and rally shelter. Mortars: Air Burst −1 instead of +1.',
  'charts.terrainNotes.orchard': 'Inherent: hexsides count. No FFMO.',
  'charts.terrainNotes.grain': 'June–September only; Open Ground otherwise. No FFMO.',
  'charts.terrainNotes.brush': 'No FFMO.',
  'charts.terrainNotes.buildingStone': 'Rout and rally shelter. No mortar fire from inside.',
  'charts.terrainNotes.buildingWood': 'Rout and rally shelter.',
  'charts.terrainNotes.jungle':
    'Stacking limit two squad equivalents (plus SMC) unless the hex also holds a road or building.',

  'charts.terrainExtra.road': 'Road',
  'charts.terrainExtra.roadNotes': 'Open Ground. +1 MF road bonus.',
  'charts.terrainExtra.woodsRoad': 'Woods-Road',
  'charts.terrainExtra.woodsRoadNotes': 'On the road: road rate, no woods TEM, FFMO possible.',
  'charts.terrainExtra.orchardRoad': 'Orchard-Road',
  /** The LOS column of Orchard-Road: a Hindrance (not along the road). */
  'charts.terrainExtra.orchardRoadLos': 'Hindrance',
  'charts.terrainExtra.orchardRoadNotes':
    'A LOS along the road is not hindered. On the road: FFMO possible; the orchard instead forfeits the road bonus.',
  'charts.terrainExtra.hill': 'Hill (uphill)',
  'charts.terrainExtra.hillNotes':
    'Crossing a Crest Line upward doubles the cost. Bare hill is Open Ground.',
  'charts.terrainExtra.smoke': 'Smoke',
  'charts.terrainExtra.smokeNotes': 'Inherent Hindrance.',

  'charts.hills.title': 'Hills',
  'charts.hills.heightAdvantage': 'Height Advantage: fired on from a lower level',
  'charts.hills.heightAdvantageNote':
    'Only with no other positive TEM; not vs mortars. Negates FFMO and Interdiction.',
  'charts.hills.blocks': 'A hill blocks LOS for any unit not on it',
  'charts.hills.seeOver': 'Two hill units see over ground-level terrain',
  'charts.hills.obstacle': 'A one-level obstacle on a hill counts as two',
  'charts.hills.lookingDown': 'Looking down: leave through a Crest Line, cross no other',

  'charts.los.title': 'Line of Sight',
  'charts.los.traced': 'Traced centre dot to centre dot',
  'charts.los.ownHexes': 'Firer’s and target’s own hexes never block',
  'charts.los.blocked': 'Hindrances totalling +6 block the LOS',
  'charts.los.rally': 'Woods or building: rally DRM',

  // ------------------------------------------------------------------------------ Guns

  'charts.guns.toHitTitle': 'To Hit Chart',
  /** Under the FP column heading: Infantry Target Type / Area Target Type / Critical Hit. */
  'charts.guns.fpColumnSub': 'ITT / ATT / CH',
  'charts.guns.ittBand': 'Infantry Target · TH# (CH#)',
  'charts.guns.attBand': 'Area Target · TH#',
  /** Under an Area Target TH#: ranges the Gun may not fire at, `{ranges}` ("0–1, 3"). */
  'charts.guns.naRanges': 'NA {ranges}',
  'charts.guns.firingTitle': 'Firing a Gun',

  'charts.latw.title': 'LATW To Hit',
  'charts.latw.latw': 'LATW',
  'charts.latw.thByRange': 'TH# by range',
  /** Under the FP column heading: the target it applies to. */
  'charts.latw.fpColumnSub': 'Infantry in a building',
  'charts.latw.removal': 'Removal',
  'charts.latw.heatTk': 'HEAT TK',
  'charts.latw.backblast': 'Backblast',
  /** The Removal column of the Panzerfaust: it is used up after one shot. */
  'charts.latw.oneShot': 'one shot',
  /** The Backblast column of the PIAT: it has none. */
  'charts.latw.backblastNone': 'none',
  /** The Backblast column: +2 To Hit, or an attack on the 1 FP column. */
  'charts.latw.backblastEffect': '+2 or 1 FP',

  'charts.thKey.hitLead': 'Hit',
  'charts.thKey.hit':
    '{lead} when the final TH DR is ≤ the TH#. Critical Hit on ITT when it is ≤ the bracketed CH#; on ATT on an original 2.',
  'charts.thKey.redLead': 'Red',
  'charts.thKey.red':
    '{lead} numbers (after the slash) are used for Area Target Type, captured or non-qualified use, and Russian, Italian and pre-1944 American Guns.',
  'charts.thKey.fpColumnLead': 'FP column',
  'charts.thKey.fpColumn':
    '{lead} is the IFT column of a hit: Infantry Target / Area Target / Critical Hit.',

  'charts.latwKey.ownTableLead': 'Own table',
  'charts.latwKey.ownTable':
    '{lead} a LATW rolls on the To Hit Table on the back of its counter, not the Gun chart. At Infantry only when they can claim building TEM (or at a Gun), on the FP column shown, doubled on a Critical Hit (an original 2).',
  'charts.latwKey.vehicleLead': 'Vehicle',
  'charts.latwKey.vehicle':
    '{lead} the same TH#, then HEAT To Kill less the Armor Factor struck; range does not change it.',
  'charts.latwKey.removalLead': 'X#',
  'charts.latwKey.removal': '{lead} a BAZ or PSK is removed on an original TH DR ≥ its X#.',
  'charts.latwKey.piatLead': 'PIAT',
  'charts.latwKey.piat':
    '{lead} B10 instead of an X#: repaired on a dr of 1–2, removed on a 6. Full effect for one SMC; never at a unit one level lower in an adjacent hex.',
  'charts.latwKey.pfLead': 'PF',
  'charts.latwKey.pf':
    '{lead} TH 10, less 2 per hex; range 1 before June 1944, 2 through 1944, 3 from 1945. One shot after a PF check; an original 12 TH DR also Casualty-Reduces the firer.',
  'charts.latwKey.backblastLead': 'Backblast',
  'charts.latwKey.backblast':
    '{lead} a BAZ, PSK or PF fired from inside a building takes +2 To Hit, or fires without it and attacks everyone in its hex on the 1 FP column (colored dr, no TEM). A PIAT has none.',

  'charts.thDrm.title': 'To Hit DRM',
  'charts.thDrm.firer': 'Firer',
  'charts.thDrm.afph': 'Firing in the AFPh (Gun that did not move)',
  'charts.thDrm.pinned': 'Pinned crew',
  'charts.thDrm.nonQualified': 'Non-qualified use (fired by a squad or HS)',
  'charts.thDrm.captured': 'Captured Gun',
  'charts.thDrm.cx': 'CX firer',
  'charts.thDrm.intensive': 'Intensive Fire',
  'charts.thDrm.coveredArc': 'Covered Arc change, first shot after it',
  'charts.thDrm.coveredArcNote':
    'Per hexspine: 360° mount +1 each; others +3, then +1 each. ×2 in woods or a building.',
  'charts.thDrm.latw':
    'LATW (Bazooka): avoiding Backblast in a building; firing in the AFPh (each)',
  'charts.thDrm.target': 'Target',
  'charts.thDrm.tem': 'Target terrain (Infantry Target Type only)',
  'charts.thDrm.hindrances': 'Hindrances',
  'charts.thDrm.ffmo': 'FFMO, FFNAM (each)',
  'charts.thDrm.acquired': 'Acquired target (not for a LATW)',
  'charts.thDrm.hazardous': 'Target in Hazardous Movement',
  'charts.thDrm.size': 'Large target −1, small target +1',
  'charts.thDrm.concealed':
    'Concealed, hidden, or firing at an empty hex (Smoke/WP: concealed only)',

  'charts.manhandling.title': 'Gun Manhandling',
  'charts.manhandling.foot':
    'DR below M#: enter and carry on. Equal: enter and stop. Above: no movement. Double MF cost, no Assault Move, no road bonus; the Gun loses Emplacement.',
  'charts.manhandling.tem': 'TEM of the hex entered',
  'charts.manhandling.mf': 'MF spent to enter it',
  'charts.manhandling.crew': 'Per extra crew or HS helping',
  'charts.manhandling.squad': 'Per extra squad helping (−4 at most)',
  'charts.manhandling.road': 'Crossing a road hexside',

  'charts.gunProcess.infantryTargetLead': 'Infantry Target',
  'charts.gunProcess.infantryTarget':
    '{lead} HE: TEM goes on the To Hit DR; a hit attacks the hex on the ITT column.',
  'charts.gunProcess.areaTargetLead': 'Area Target',
  'charts.gunProcess.areaTarget':
    '{lead} red TH#, no TEM on the To Hit DR (it goes on the IFT), FP halved; not at range 0.',
  'charts.gunProcess.criticalHitLead': 'Critical Hit',
  'charts.gunProcess.criticalHit':
    '{lead} HE FP doubled; positive TEM becomes negative. Kills a Gun outright.',
  'charts.gunProcess.rofLead': 'ROF',
  'charts.gunProcess.rof':
    '{lead} lost on SFF, AFPh fire, a pinned crew, or non-mortar Area Target fire.',
  'charts.gunProcess.intensiveLead': 'Intensive Fire',
  'charts.gunProcess.intensive':
    '{lead} one more shot after ROF is lost: +2 TH, B# −2. Not in the AFPh.',
  'charts.gunProcess.malfunctionLead': 'Malfunction',
  'charts.gunProcess.malfunction':
    '{lead} original TH DR ≥ B# (12 if none). Repair dr 1; dr 6 removes it.',
  'charts.gunProcess.gunHitLead': 'Gun hit',
  'charts.gunProcess.gunHit':
    '{lead} KIA: Gun and crew destroyed. K: Gun malfunctions, crew reduced. Else a Near Miss (gunshield applies).',
  'charts.gunProcess.emplacedLead': 'Emplaced',
  'charts.gunProcess.emplaced': '{lead} a Gun that has not moved: +2 TEM and may set up hidden.',

  // ------------------------------------------------------------------------------ Vehicles

  'charts.vehicles.vttTitle': 'Vehicle Target Type · To Hit',
  'charts.vehicles.vttBand': 'Vehicle Target · TH# (Critical Hit on an original 2)',
  'charts.vehicles.tkTitle': 'AP To Kill',
  'charts.vehicles.tkBand': 'TK# (APCR / APDS)',
  /** An AP To Kill row of one nationality: `{gun}` ("76L", "ATR"), `{nation}` its nationality. */
  'charts.vehicles.tkRow': '{gun} ({nation})',
  /** The Polish nationality, for the Polish Anti-Tank Rifle's row. */
  'charts.vehicles.polish': 'Polish',

  'charts.vehicleThDrm.title': 'To Hit DRM, vehicles',
  'charts.vehicleThDrm.firing': 'Firing vehicle',
  'charts.vehicleThDrm.buttonedUp': 'Buttoned Up',
  'charts.vehicleThDrm.stunned': 'Stunned crew (+1 marker)',
  'charts.vehicleThDrm.bounding':
    "Bounding First Fire, turret: more than 3 / 2½–3 / ≤ 2 MP spent in the target's LOS",
  'charts.vehicleThDrm.boundingNote':
    'Non-turreted +5/+6/+7. Fire in the AFPh after moving, and fire in Motion, use the first column.',
  'charts.vehicleThDrm.motion': 'Non-Stopped or Motion firer: the lower die is doubled',
  'charts.vehicleThDrm.motionNote':
    'Plus +2 at 1 hex, +1 at 2 hexes on the Infantry Target Type. No acquisition.',
  'charts.vehicleThDrm.coveredArc': 'Covered Arc change, first shot after it',
  'charts.vehicleThDrm.coveredArcNote':
    'Per hexspine: T +1 each; ST, RST, 1MT +2 then +1; NT +3 then +1. Never for Bounding First Fire.',
  'charts.vehicleThDrm.target': 'Vehicle target',
  'charts.vehicleThDrm.size': 'Target size: Large −1, Very Large −2, Small +1, Very Small +2',
  'charts.vehicleThDrm.moving': "Target in Motion, or moved more than 3 MP in the firer's LOS",
  'charts.vehicleThDrm.movedLittle': "Target moved ≤ 3 / ≤ 1 MP in the firer's LOS",
  'charts.vehicleThDrm.stopped': 'Stopped vehicle at 1 / 2 hexes',
  'charts.vehicleThDrm.stoppedNote':
    'Not from a Non-Stopped or Motion firer, not on the Area Target Type, not for a LATW other than an ATR.',
  'charts.vehicleThDrm.crewExposed': 'Crew Exposed vehicle attacked on the IFT (crew only)',
  'charts.vehicleThDrm.sharing':
    'Infantry sharing a hex with a friendly AFV or wreck, when no other positive TEM applies',

  'charts.afvDestruction.title': 'AFV Destruction Table',
  'charts.afvDestruction.foot':
    'Final TK# = TK# (+1 vs the rear) × 2 on a Critical Hit, minus the AF of the aspect hit. Hull or turret: colored die < white die hits the turret. An original 12 is a dud.',
  'charts.afvDestruction.eliminated': 'Eliminated: the vehicle burns as a wreck',
  'charts.afvDestruction.equal': 'Hull hit: Immobilized. Turret hit: Shock',
  'charts.afvDestruction.equalNote': 'A MG hit equal to its TK# Stuns the crew instead.',
  'charts.afvDestruction.plusOne':
    'HE: Immobilized (hull) or Shock (turret). AP, APCR, HEAT: Possible Shock, a NTC on the crew morale',
  'charts.afvDestruction.crewGroup': 'Crew Exposed crew, same DR on the IFT',
  'charts.afvDestruction.stun':
    'STUN: Buttoned Up for the rest of the game and Recalled; +1 to its fire thereafter',
  /** The value column: the crew failed its Morale Check. */
  'charts.afvDestruction.mcFailed': 'MC failed',
  'charts.afvDestruction.stunned':
    'Stun: Buttoned Up, no move or fire this Player Turn, then +1 to its fire',
  /** The value column: the crew failed its Pin Task Check. */
  'charts.afvDestruction.ptcFailed': 'PTC failed',
  'charts.afvDestruction.buttonedUp': 'Buttoned Up for the rest of the Player Turn',

  'charts.vehicleCc.title': 'Close Combat with vehicles',
  'charts.vehicleCc.foot':
    "Attacks are declared one at a time (non-vehicular player first). An MMC advancing into an enemy AFV's hex, placing a DC on one or Reaction Firing at one first passes a PAATC: DR ≤ morale (leader DRM; +1 Inexperienced, non-elite Italian, Allied or Axis Minor), a failure pins it.",
  'charts.vehicleCc.infantryGroup': 'Infantry vs a vehicle: DR < CCV destroys, = CCV Immobilizes',
  'charts.vehicleCc.ccv':
    'CCV of a squad / crew / half-squad / SMC; +1 when a SMC joins an MMC (at most two units, one a SMC)',
  'charts.vehicleCc.areaFire':
    'CCV per Area Fire reason (pinned); CC Reaction Fire by a unit that already fired',
  'charts.vehicleCc.crewExposed': 'vs Crew Exposed AFV',
  'charts.vehicleCc.motion': 'vs Motion or Non-Stopped vehicle',
  'charts.vehicleCc.immobile': 'vs immobile AFV; vs a vehicle without a usable MG (a BMG counts)',
  'charts.vehicleCc.openTopped': 'vs Open-Topped AFV',
  'charts.vehicleCc.leadership': 'Leadership (a SMC attacking with the MMC); ambush ∓1',
  'charts.vehicleCc.third':
    'An original 2 that could not succeed rolls a third die: 1-2 destroyed, 3 Immobilized; an original 12 is a Casualty Reduction for the attacker',
  'charts.vehicleCc.vehicleGroup': 'A vehicle vs Infantry: MG/IFE FP at odds against their CCV',
  'charts.vehicleCc.mgFp':
    'CMG (turreted), AAMG when CE, RMG, turreted IFE ≤ 15mm; ½ in Motion; nothing when Shocked or Stunned',
  'charts.vehicleCc.stunned': 'Stunned crew (+1 marker)',
  'charts.vehicleCc.meleeGroup': 'Melee',
  'charts.vehicleCc.melee':
    'A vehicle is never held in Melee; it holds enemy Infantry unless in Motion, and fires only into its hex while it stays. AFVs never attack each other in CC.',

  'charts.bog.title': 'Bog Check',
  'charts.bog.foot':
    'DR + DRM ≥ 12 bogs the vehicle: it stops at once. To free itself at the start of a later move: colored × white MP spent, 1–4 freed, 5 Mired, 6 Immobilized.',
  'charts.bog.pressure': 'Normal / high ground pressure (none for low)',
  'charts.bog.notTracked': 'Not fully tracked',
  'charts.bog.woods': 'Woods or wooden building entered at half MP',
  'charts.bog.stone': 'Stone building entered at half MP',
  'charts.bog.elevation': 'Gaining elevation into woods',

  'charts.vehicleMp.title': 'Vehicle MP costs',
  'charts.vehicleMp.foot':
    'A vehicle may always move one hex by spending every MP. 1 MP to start, 1 to stop; 1 MP per hexspine of hull turn (2 and a Bog Check in woods or a building); turning the turret costs no MP, the first shot after it takes the Covered Arc DRM.',
  'charts.vehicleMp.open': 'Open Ground, orchard, grain (Armored Car 3, grain 4)',
  'charts.vehicleMp.brush': 'Brush (Armored Car 4)',
  /** The value column for woods: half the MP, or all of them. */
  'charts.vehicleMp.woodsCost': '½ / all',
  'charts.vehicleMp.woods':
    'Woods: half its MP with a Bog Check, or every MP left (Armored Car: all)',
  'charts.vehicleMp.building': 'Building: fully tracked and Buttoned Up only, with a Bog Check',
  'charts.vehicleMp.road': 'Road hexside, Crew Exposed / Buttoned Up',
  'charts.vehicleMp.crest': 'Up a crest line (+2 by road)',
  'charts.vehicleMp.crowded':
    'Per other vehicle or wreck in the hex (+2 by road; doubled in woods); +1 for Smoke',

  'charts.tkKey.apLead': 'AP',
  'charts.tkKey.ap':
    '{lead} the black number; APCR or APDS in brackets. The Russian 76L has its own row; a MG MA uses the MG row at any range.',
  'charts.tkKey.heLead': 'HE',
  'charts.tkKey.he':
    '{lead} by caliber: 20+ 3, 30+ 4, 40+ 5, 50+ 6, 70+ 7, 80+ 8, 100+ 10, 120+ 12, 150+ 16. A Flamethrower 8 (a DR equal to its Final TK# also destroys the AFV, ASLRB C7.5; one that does not attacks a CE crew, SK4 7.12), a DC 16 (placed against an AFV).',
  'charts.tkKey.molLead': 'MOL',
  'charts.tkKey.mol':
    "{lead} full ASL: 6, +2 Open-Topped or +1 CE, −2 vs a moving AFV, +1 vs its rear (always from its own hex), +1 (OT +2) from higher. The attack's own DR is the To Kill DR: below the Final TK# a burning wreck, equal eliminated; otherwise its Vulnerable crew takes the Small Arms FP + 4 on the same DR.",
  'charts.tkKey.heatLead': 'HEAT',
  'charts.tkKey.heat':
    '{lead} by caliber, range not counted: 37 26, 75–76 13, 95 16, 105 15, 122 17; a LATW carries its own (BAZ43 13, BAZ44/45 16, PIAT 15, PSK 26, PF 31).',
  'charts.tkKey.areaTargetLead': 'Area Target hit',
  'charts.tkKey.areaTarget':
    '{lead} on the IFT at half the FP column, −1 DRM against a vehicle whose every AF is ≤ 4 and +1 when every AF is ≥ 8; KIA kills, a K result or the one above it Shocks (turret) or Immobilizes (hull).',

  // ------------------------------------------------------------------------------ AFV counter

  'charts.afv.anatomyTitle': 'Anatomy of an AFV counter',
  'charts.afv.diagram': 'A vehicle counter, its areas numbered as the keys below',
  'charts.afv.mgArcs': 'Vehicle MG directions',
  /** Area 8 of the vehicle counter: the line around the depiction, which gives the turret type. */
  'charts.afv.turretTraverse': 'Turret traverse',
  'charts.afv.turretTraverseExample': 'The line around the depiction: thin circle, Fast Traverse',
  'charts.afv.foot':
    'Anything the front does not show (Special Ammo, smoke dispensers, Crew Survival) is on the back of the counter or in the Vehicle Notes.',

  'charts.afvKey.identifierTitle': 'Vehicle identifier',
  'charts.afvKey.identifierExample': 'Identifier, low ground pressure',
  'charts.afvKey.pressureNormal': 'Normal ground pressure',
  'charts.afvKey.pressureLow': 'Low ground pressure',
  'charts.afvKey.pressureHigh': 'High ground pressure',

  'charts.afvKey.movementTitle': 'Movement',
  'charts.afvKey.movementExample': '13 MP, Fully Tracked',
  'charts.afvKey.tracked': 'Fully Tracked',
  'charts.afvKey.halfTrack': 'Half-Track',
  'charts.afvKey.truck': 'Truck',
  'charts.afvKey.armoredCar': 'Armored Car',
  'charts.afvKey.airSledge': 'Air sledge',
  'charts.afvKey.mp': 'Vehicle Movement Points (MP)',
  'charts.afvKey.breakdown': 'Mechanical Breakdown (SK: Mechanical Reliability DR on each start)',
  'charts.afvKey.amphibious': 'Amphibious MP',

  'charts.afvKey.armorTitle': 'Armor Factors',
  'charts.afvKey.armorExample': 'Front AF 8, large target · Side/Rear AF 4, superior turret AF',
  'charts.afvKey.af': 'Armor Factor (AF)',
  'charts.afvKey.larger': '−1 To Hit DRM, per occurrence (larger target)',
  'charts.afvKey.smaller': '+1 To Hit DRM, per occurrence (smaller target)',
  'charts.afvKey.inferior': 'Inferior turret: next AF down the ladder',
  'charts.afvKey.superior': 'Superior turret: next AF up the ladder',
  'charts.afvKey.unarmored': 'Unarmored',
  'charts.afvKey.ladder': 'AF ladder: 0, 1, 2, 3, 4, 6, 8, 11, 14, 18, 26',

  'charts.afvKey.breakdownTitle': 'MA breakdown',
  'charts.afvKey.breakdownExample': 'MA breaks down on a TH DR of 11+',
  'charts.afvKey.breakdownNumber': 'MA Breakdown number; none printed means B12',
  'charts.afvKey.lowAmmo': 'Low Ammo penalty',

  'charts.afvKey.rofTitle': 'MA Rate of Fire',
  'charts.afvKey.rofExample': 'MA ROF of 1',
  'charts.afvKey.rof': 'MA ROF',
  'charts.afvKey.multipleHits': 'MA capable of Multiple Hits',

  'charts.afvKey.maTitle': 'Main Armament',
  'charts.afvKey.maExample': '75mm main gun with 20 IFE',
  'charts.afvKey.size': 'MA size in mm',
  'charts.afvKey.heOnly': 'HE ammo only',
  'charts.afvKey.apOnly': 'AP ammo only',
  'charts.afvKey.lowVelocity': 'Low muzzle velocity',
  'charts.afvKey.highVelocity': 'High muzzle velocity',
  'charts.afvKey.veryHighVelocity': 'Very high muzzle velocity',
  'charts.afvKey.ife': 'Infantry Firepower Equivalent',
  'charts.afvKey.specialAmmo':
    'Check the back of the counter for Special Ammo and its Depletion Numbers.',

  'charts.afvKey.mgTitle': 'Machine guns',
  'charts.afvKey.mgExample': '2 FP BMG and 4 FP AAMG, no CMG',
  /** The MG positions, in the order the counter prints their FP: bow, coaxial, anti-aircraft. */
  'charts.afvKey.mgPositions': 'BMG / CMG / AAMG',
  'charts.afvKey.rearMg': 'Rear-facing MG',
  'charts.afvKey.mgFp': 'FP factor in that position',
  'charts.afvKey.noMg': 'No MG in that position',
  'charts.afvKey.fixedBmg': 'Fixed-mount BMG',
  'charts.afvKey.bmg': '(Rear) bow MG: 8 hex range',
  'charts.afvKey.cmg': '(Rear) coaxial MG: 12 hex range',
  'charts.afvKey.aamg': 'Anti-aircraft MG: 8 hex range',
  'charts.afvKey.noRof': 'No ROF unless the MG is the MA.',
  'charts.afvKey.mgBreakdown': 'B12 DR; repair on a dr of 1, an original 6 disables it.',
  'charts.afvKey.aamgCe': 'AAMG fires only while CE.',
  'charts.afvKey.noAamg': '#/# means no AAMG.',

  'charts.turret.nt': 'Non-Turreted',
  'charts.turret.ntText': 'No symbol: the MA is bow-mounted and fires through the VCA.',
  'charts.turret.t': 'Fast Traverse (T)',
  'charts.turret.tText': 'Thin white circle.',
  'charts.turret.st': 'Slow Traverse (ST)',
  'charts.turret.stText': 'Thin white square.',
  'charts.turret.rst': 'Restricted Slow Traverse (RST)',
  'charts.turret.rstText': 'Thick white square. Treated as ST; cannot fire MA or CMG while CE.',
  'charts.turret.oneMan': 'One-Man Turret (1MT)',
  'charts.turret.oneManText':
    'Thick white square without corners. Treated as RST; can fire neither MA nor CMG while CE; one Stun Recalls it.',

  'charts.afvRead.title': 'Read a counter',
  /** Where the rule numbers go on the other charts: where the readings come from. */
  'charts.afvRead.source': "from the game's counter data",
  /** The list of the nationality's vehicles to pick from. */
  'charts.afvRead.vehicle': 'Vehicle',
  'charts.afvRead.groundPressure': 'Ground pressure',
  'charts.afvRead.pressureLow': 'Low',
  'charts.afvRead.pressureNormal': 'Normal',
  'charts.afvRead.pressureHigh': 'High',
  /** `{id}` is the letter or number printed on the counter. */
  'charts.afvRead.identifier': 'identifier {id}',
  'charts.afvRead.movement': 'Movement',
  'charts.afvRead.mpTracked': '{mp} MP, Fully Tracked',
  'charts.afvRead.mpArmoredCar': '{mp} MP, Armored Car',
  'charts.afvRead.redMp': 'red MP: Mechanical Reliability DR on each start',
  /** `{text}` is the movement read so far: a Mechanical Reliability DR of 11 stalls it. */
  'charts.afvRead.stalls': '{text} (stalls on 11)',
  'charts.afvRead.armor': 'Armor',
  'charts.afvRead.hull': 'Hull {front} front, {side} side/rear',
  'charts.afvRead.turretSuperior': 'turret {front}/{side} (superior)',
  'charts.afvRead.turretInferior': 'turret {front}/{side} (inferior)',
  'charts.afvRead.sizeVeryLarge': 'Very Large target (−2 To Hit)',
  'charts.afvRead.sizeLarge': 'Large target (−1 To Hit)',
  'charts.afvRead.sizeNormal': 'Average target',
  'charts.afvRead.sizeSmall': 'Small target (+1 To Hit)',
  'charts.afvRead.sizeVerySmall': 'Very Small target (+2 To Hit)',
  'charts.afvRead.openTopped': 'Open-Topped',
  'charts.afvRead.maBreakdown': 'MA breakdown',
  'charts.afvRead.b12NonePrinted': 'B12 (none printed)',
  'charts.afvRead.lowAmmo': 'circled: Low Ammo',
  'charts.afvRead.maRof': 'MA ROF',
  /** The MA ROF row: the MA has no ROF. */
  'charts.afvRead.rofNone': 'None',
  'charts.afvRead.mainArmament': 'Main Armament',
  /** The Main Armament row: the vehicle has none. */
  'charts.afvRead.maNone': 'None',
  /** `{mg}` is the MG that serves as the MA: BMG or CMG. */
  'charts.afvRead.mgIsMa': 'Its {mg} is the MA',
  /** `{gun}` is the MA as printed, with its type ("75L AT"). */
  'charts.afvRead.highVelocity': '{gun}, high velocity',
  'charts.afvRead.veryHighVelocity': '{gun}, very high velocity',
  'charts.afvRead.lowVelocity': '{gun}, low velocity',
  'charts.afvRead.heAndAp': 'HE and AP',
  'charts.afvRead.heOnly': 'HE only',
  'charts.afvRead.apOnly': 'AP only',
  'charts.afvRead.noHeOrAp': 'no HE or AP',
  /** Infantry Firepower Equivalent: `{ife}` is its FP. */
  'charts.afvRead.ife': 'IFE {ife}',
  'charts.afvRead.noIntensive': 'no Intensive Fire',
  /** One Special Ammo: `{ammo}` its kind (HE, APCR, Smoke…), `{steps}` its Depletion Numbers. */
  'charts.afvRead.specialAmmo': '{ammo} {steps}',
  /** A Depletion Number from a date: `{date}` is month/year or year, two digits ("6/44", "45"). */
  'charts.afvRead.ammoFrom': '{n} from {date}',
  /** Special Ammo for one theater of war only: `{theater}` is ETO or PTO. */
  'charts.afvRead.ammoTheater': '{steps} ({theater} only)',
  'charts.afvRead.ammoHe': 'HE',
  'charts.afvRead.ammoAp': 'AP',
  'charts.afvRead.ammoHeat': 'HEAT',
  'charts.afvRead.ammoApcr': 'APCR',
  'charts.afvRead.ammoApds': 'APDS',
  'charts.afvRead.ammoSmoke': 'Smoke',
  'charts.afvRead.ammoWp': 'WP',
  'charts.afvRead.machineGuns': 'Machine guns',
  'charts.afvRead.bmgFixed': 'Fixed-mount BMG',
  'charts.afvRead.rearMg': 'rear MG {fp}',
  /** `{clock}` is where the rear MG sits, as an hour on a clock with the MA at 12:00. */
  'charts.afvRead.rearMgClock': 'rear MG {fp} ({clock}:00 from MA)',
  'charts.afvRead.turret': 'Turret',
  'charts.afvRead.smokeDispensers': 'Smoke dispensers',
  'charts.afvRead.vehicleNote': 'Vehicle Note',
  /** Crew Survival number (full ASL). */
  'charts.afvRead.crewSurvival': 'Crew Survival {cs}',

  // ------------------------------------------------------------------------------ Sequence of Play

  'charts.sequence.rally': 'Rally Phase',
  'charts.sequence.prepFire': 'Prep Fire',
  'charts.sequence.movement': 'Movement',
  'charts.sequence.defensiveFire': 'Defensive Fire',
  'charts.sequence.advancingFire': 'Advancing Fire',
  'charts.sequence.rout': 'Rout',
  'charts.sequence.advance': 'Advance',
  'charts.sequence.closeCombat': 'Close Combat',
  'charts.sequence.turnRecord': 'Turn Record',
  /** In the column of phase abbreviations (RPh, PFPh…): the end of the turn. */
  'charts.sequence.turnAbbr': 'Turn',
  /** Who acts in a phase. */
  'charts.sequence.whoBothAttackerFirst': 'Both, ATTACKER first',
  'charts.sequence.whoAttacker': 'ATTACKER',
  'charts.sequence.whoAttackerMoves': 'ATTACKER moves',
  'charts.sequence.whoDefender': 'DEFENDER',
  'charts.sequence.whoAttackerFirst': 'ATTACKER first',
  'charts.sequence.whoBoth': 'Both',
  'charts.sequence.rallyReinforcements': 'Reinforcements set up offboard.',
  'charts.sequence.rallyRecover':
    'Recover SW (dr < 6), repair malfunctioned ones, transfer SW within a stack.',
  'charts.sequence.rallySelf':
    'Self-rally, then leaders rally. DM removed where no Known Enemy is adjacent.',
  'charts.sequence.prepFireMark': 'Fire and mark Prep Fire: those units cannot move this turn.',
  'charts.sequence.prepFireGuns':
    'Guns fire on the To Hit chart; ordnance Smoke first. Owner’s Smoke dispersed or removed.',
  'charts.sequence.movementStacks':
    'Move one stack at a time; Smoke grenades and SW recovery along the way.',
  'charts.sequence.movementDefender':
    'DEFENDER may Defensive First Fire, then Subsequent First Fire, then Final Protective Fire.',
  'charts.sequence.movementResidual':
    'Residual FP attacks anything entering. Grenade Smoke removed at the end.',
  'charts.sequence.defensiveFinal':
    'Final Fire: any unit not yet fired; First Fire units only at adjacent hexes, half FP.',
  'charts.sequence.defensiveCounters':
    'No FFMO or FFNAM. First and Final Fire counters removed at the end.',
  'charts.sequence.advancingHalf':
    'Units that did not Prep Fire fire at half FP; Assault Fire applies.',
  'charts.sequence.advancingMoved':
    'Moved MMG/HMG, Guns and mortars cannot fire. Ordnance +2 TH, no ROF.',
  'charts.sequence.advancingCounters': 'Prep Fire counters removed.',
  'charts.sequence.routSteps':
    'Mark DM on units that must rout; broken units rout, risking Interdiction.',
  'charts.sequence.advanceSteps':
    'Transfer SW, then move one hex, into enemy hexes as well. CX if it takes all MF. Guns stay put.',
  'charts.sequence.closeCombatSteps':
    'Ambush, declare, resolve; Melee where both sides remain. Pins removed at the end.',
  'charts.sequence.turnRecordSteps':
    'Sides swap ATTACKER and DEFENDER; the turn marker moves on after the second player turn.',

  'charts.victoryPoints.title': 'Victory Points (full ASL)',
  'charts.victoryPoints.infantryLead': 'Infantry',
  'charts.victoryPoints.infantry': '{lead} a squad or crew two, a HS one, a leader one plus one per negative leadership modifier; a Reduction one.',
  'charts.victoryPoints.gunsLead': 'Guns',
  'charts.victoryPoints.guns': '{lead} a non-vehicular Gun two, dismantled too.',
  'charts.victoryPoints.vehiclesLead': 'Vehicles',
  'charts.victoryPoints.vehicles': '{lead} one, plus one for a MA neither malfunctioned nor disabled, plus one per five of its strongest AF (FRU), plus two for its inherent crew.',
  'charts.victoryPoints.prisonersLead': 'Prisoners',
  'charts.victoryPoints.prisoners': '{lead} their normal CVP to the captor while held; lost if they escape or are freed; double at the end if still under guard. An abandoned prisoner keeps its CVP but is not doubled.',
  'charts.victoryPoints.capturedGunLead': 'Captured Gun',
  'charts.victoryPoints.capturedGun': '{lead} Recovered by the enemy: two CVP to the captor at once, lost if its owner Recovers it, double at the end; destroyed while captured, the captor keeps the normal two.',
  'charts.victoryPoints.exitLead': 'Exit',
  'charts.victoryPoints.exit': '{lead} prisoners leaving through the exit area with their Guard are the captor’s Exit VP, double at the end. A Guard on its Friendly Board Edge may escort them off: no VP, still captured.',
} as const satisfies Catalog;
