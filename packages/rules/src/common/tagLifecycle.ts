import type { GameState } from '@asl/engine';

/**
 * How long each piece tag lives. Every tag a rules module sets must be listed here (the random self-play tests fail on
 * an unlisted one), so whoever adds a tag decides when it comes off:
 * - `playerTurn`: it belongs to one Player Turn (a fire marker, "moved", "used its smoke dispenser"). It must be gone
 *   when the next Player Turn's Rally Phase begins: the self-play tests check every turn boundary.
 * - `lasting`: it may stay across Player Turns (broken, CX until the next MPh, a Covered Arc, a wreck, scenario data).
 *   Tags keyed by a turn or phase string (`ceChanged`, `radioTurn`) are lasting: the key expires them.
 * A Bounding First Fire marker that nothing cleared froze vehicles for the rest of a game;
 * this list and its check exist so that cannot happen again unnoticed.
 */
export const TAG_LIFECYCLE: Record<string, 'playerTurn' | 'lasting'> = {
  // SK1 (sk1/status T)
  broken: 'lasting',
  pinned: 'playerTurn',
  cx: 'lasting',
  cxPrev: 'playerTurn',
  dm: 'lasting',
  wounds: 'lasting',
  fire: 'playerTurn',
  malf: 'lasting',
  firedSw: 'playerTurn',
  firedSwAs: 'playerTurn',
  /** The SW a unit fired this Player Turn (SK1 4.0, ASLRB A7.351); off with `firedSw`. */
  swUsed: 'playerTurn',
  mgHelped: 'playerTurn',
  /** Full ASL (asl/swSelfDestruction): weapons a unit deliberately malfunctioned this fire phase (ASLRB A9.73); off as the phase ends. */
  swMalfed: 'playerTurn',
  /** Full ASL (asl/dismantled): a dismantled weapon (ASLRB A9.8); off when reassembled. */
  dismantled: 'lasting',
  /** Full ASL (asl/disruption): Disrupted (ASLRB A19.12), with `broken`; off when rallied, or when the unit surrenders or dies. */
  disrupted: 'lasting',
  /** Full ASL (asl/fanatic): Fanatic by SSR (ASLRB A10.8), for the rest of the game. */
  fanatic: 'lasting',
  /** Full ASL (asl/heroes): a leader made heroic by Heat of Battle (ASLRB A15.21), for the rest of the game. */
  heroic: 'lasting',
  /** Full ASL (asl/heroes): a hero used a SW this phase, so his inherent FP is forfeit in it (ASLRB A15.23); off as the phase ends. */
  heroSw: 'playerTurn',
  /** Full ASL (asl/heroes): the Game Turn a hero fired this Gun > 82mm, once per Game Turn (ASLRB A15.23); keyed by the turn. */
  heroGun: 'lasting',
  /** Full ASL (asl/smcGuns): the crew-served Gun a second SMC fired with its SMC possessor this phase, which he may fire again with him (ASLRB A21.13); off as the phase ends. */
  gunHelped: 'playerTurn',
  /** Full ASL (asl/smcGuns): a mortar a lone SMC fired as a light mortar, a SW: no Intensive Fire or shot as a hero (ASLRB C5.6, A21.13, C9.2); off as a phase ends once its fire counter is off. */
  firedLight: 'playerTurn',
  /** Full ASL (asl/humanWave): a Human Wave participant ('active' a HW Unit, 'ended' no longer one; ASLRB A25.23, A25.234); its +1 Morale and Lax last the Player Turn, off as its CCPh ends. */
  humanWave: 'playerTurn',
  /** Full ASL (asl/humanWave): the Range counter (ASLRB A25.2321); off when the unit takes its range to the HW Hex Grain back down, or as the MPh ends. */
  hwRange: 'playerTurn',
  /** Full ASL (asl/berserk): berserk (ASLRB A15.4); off when it returns to normal (A15.46, A15.431, A20.4). */
  berserk: 'lasting',
  /** Full ASL (asl/charge): a berserk unit's charge this MPh (ASLRB A15.43, A15.431); set as its MPh starts or it goes berserk moving, off as the MPh ends. */
  charging: 'playerTurn',
  /** Full ASL (asl/wounds): the MMC carrying this wounded man (ASLRB A17.2); off as the MPh ends or the pair parts. */
  carriedBy: 'playerTurn',
  /** Full ASL (asl/stealth): Stealthy by SSR (ASLRB A11.17), for the rest of the game. */
  stealthy: 'lasting',
  /** Full ASL (asl/stealth): Lax by SSR (ASLRB A11.18), for the rest of the game. */
  lax: 'lasting',
  /** Full ASL (asl/nationality): a Gurkha unit by SSR (ASLRB A25.43), for the rest of the game, through Replacement. */
  gurkha: 'lasting',
  /** Full ASL (asl/nationality): an ANZAC unit by SSR (ASLRB A25.44), for the rest of the game, through Replacement. */
  anzac: 'lasting',
  /** Full ASL (asl/streetFighting): the Location a Street Fighter advanced from (ASLRB A11.8); off when it returns, or as the CCPh ends. */
  streetFrom: 'playerTurn',
  /** Full ASL (asl/fieldOfFire): a MMG/HMG's fixed Covered Arc for the phase, to the DFPh's end with a pinned operator (ASLRB A9.21). */
  mgCa: 'playerTurn',
  ownFpForfeit: 'playerTurn',
  /** The FT or DC a unit used this Player Turn (ASLRB A22.3); off as the CCPh ends. */
  ftDcUsed: 'playerTurn',
  /** Full ASL (asl/molotov): a unit made a MOL Check this phase, so it uses no other SW in it (ASLRB A22.611); off as the phase ends. */
  molUsed: 'playerTurn',
  /** Full ASL (asl/molotov): a unit made a MOL Check in Defensive First Fire, so none in Final Fire (ASLRB A22.611); off as the DFPh ends. */
  molDff: 'playerTurn',
  rofFired: 'playerTurn',
  swDestroyed: 'playerTurn',
  moved: 'playerTurn',
  pinnedThisTurn: 'playerTurn',
  // A leader relieved of command by SSR (LMA5 SSR 4): Pinned for the rest of the game.
  relieved: 'lasting',
  rallyTried: 'playerTurn',
  rphAction: 'playerTurn',
  dmRemove: 'playerTurn',
  repairTried: 'playerTurn',
  recoveredPhase: 'lasting',
  advancedInto: 'playerTurn',
  advanced: 'playerTurn',
  stackedOn: 'lasting',
  portaged: 'playerTurn',
  lastHex: 'playerTurn',
  /** Full ASL: the entrenchment an eliminated unit stood beneath, for the weapons it drops (ASLRB B27.13). */
  lastEnt: 'playerTurn',
  lastWire: 'playerTurn',
  /** Full ASL: whether the enemy was told which counter an eliminated unit was (ASLRB A12.16). */
  elimShown: 'lasting',
  /** Full ASL: Wall Advantage claimed, with the Location it was claimed in (ASLRB B9.32; lost on leaving it, B9.41). */
  wa: 'lasting',
  secretSw: 'lasting',
  prepared: 'lasting',
  // Scenario setup and entry
  force: 'lasting',
  entryTurn: 'lasting',
  entryEdge: 'lasting',
  entryFrom: 'lasting',
  entryRoll: 'lasting',
  entryHexes: 'lasting',
  entryMfSpent: 'lasting',
  /** The map hexes a reinforcement appears on (its card): set at creation, cleared when it is set up on one (ASLRB A2.51). */
  appearHexes: 'lasting',
  // SK2 (sk2/status T2)
  ca: 'lasting',
  emplaced: 'lasting',
  hip: 'lasting',
  hipCrew: 'lasting',
  /** The phase key of a unit's last Panzerfaust check (SK4 4.4.2): compared on use, so it may stay. */
  pfTried: 'lasting',
  acq: 'lasting',
  acqHex: 'lasting',
  acqUnits: 'lasting',
  acqLevel: 'lasting',
  ammoOut: 'lasting',
  intensive: 'playerTurn',
  caLocked: 'playerTurn',
  caTurned: 'playerTurn',
  // S66 SSR 2: a weapon that entered disassembled (off once assembled), and the fire phase it was assembled in.
  disassembled: 'lasting',
  assembledIn: 'playerTurn',
  manhandled: 'playerTurn',
  hazardous: 'playerTurn',
  /** Full ASL: a weapon possessed while its holder spent MF this MPh (ASLRB A4.41): may not fire in the AFPh. */
  mfHeld: 'playerTurn',
  /** Full ASL: designated an Opportunity Firer this Player Turn (ASLRB A7.25), with the SW and Guns it held; off at the AFPh end (A3.5). */
  oppFirer: 'playerTurn',
  /** Full ASL: failed its Infantry OVR NTC (ASLRB A4.15, A10.1): no more movement or action that phase; cleared at the MPh end. */
  ovrFailed: 'playerTurn',
  firedNonSmoke: 'playerTurn',
  // SK3 (sk3/status T3)
  vca: 'lasting',
  ce: 'lasting',
  motion: 'lasting',
  movingTarget: 'lasting',
  bog: 'lasting',
  immob: 'lasting',
  dugIn: 'lasting',
  shock: 'lasting',
  stun: 'lasting',
  stunRecall: 'lasting',
  recall: 'lasting',
  wreck: 'lasting',
  /** Full ASL (asl/mgVehicles): a wreck a MG's To Kill DR at most half the Final Kill Number left burning (ASLRB A9.61). */
  burning: 'lasting',
  // A Placed DC's record (SK4 4.3; sk1/movement): set on placement, kept on the counter until its AFPh attack uses it up.
  dcPlaced: 'lasting',
  dcPlacer: 'lasting',
  dcCx: 'lasting',
  /** Full ASL (asl/encirclement): the DC's placer was Encircled when he placed it (ASLRB A7.7); gone with the DC. */
  dcEnc: 'lasting',
  dcX: 'lasting',
  dcVehicle: 'lasting',
  dcFrom: 'lasting',
  dcVca: 'lasting',
  /** Full ASL (asl/dcSet): a Set DC, its Set side up (ASLRB A23.7); with its record until the DC is gone (detonated, cleared, destroyed). */
  dcSet: 'lasting',
  /** Full ASL (asl/dcSet): a hidden Set DC not yet revealed (ASLRB A23.72), seen by its owner only; off with its reveal. */
  dcSetHidden: 'lasting',
  ceChanged: 'lasting',
  smokeUsed: 'playerTurn',
  maDisabled: 'lasting',
  lowAmmo: 'lasting',
  bff: 'playerTurn',
  bffRof: 'playerTurn',
  mgDisabled: 'lasting',
  stalled: 'playerTurn',
  mpTrail: 'playerTurn',
  motionTried: 'playerTurn',
  radioOk: 'lasting',
  radioTurn: 'lasting',
  tcaTurnPhase: 'playerTurn',
  maFiredPhase: 'playerTurn',
  rmgFiredPhase: 'playerTurn',
  tcaTurnSpines: 'playerTurn',
  tcaTurnPaid: 'playerTurn',
  vcaTurnPhase: 'playerTurn',
  vcaTurnSpines: 'playerTurn',
  vcaTurnPaid: 'playerTurn',
  // SK4 (sk4/status T4)
  concealed: 'lasting',
  /** Full ASL (asl/concealment): a 5/8" Dummy stack's claim, vehicle or Emplaced Gun (ASLRB A12.11), on its "?" pieces from setup; gone with them. */
  czClaim: 'lasting',
  /** Full ASL (asl/concealment): the Covered Arc a 5/8" Dummy stack was placed with (Q&A to A2.9, A12.3 & C3.2), on its "?" pieces; gone with them. */
  czCa: 'lasting',
  /** Full ASL (asl/inspection): the unit its owner put on top of its stack (ASLRB A12.16); the stack's highest number is its top counter. */
  onTop: 'lasting',
  dcVsConcealed: 'playerTurn',
  // Full ASL (asl/fortified): a Placed DC declared as a Breach attempt, gone with the DC in the AFPh.
  dcBreach: 'playerTurn',
  // Full ASL (asl/pillboxes): where the placer of a DC Placed against a pillbox stood (ASLRB B30.31), gone with the DC in the AFPh.
  pbDcFrom: 'playerTurn',
  // Full ASL (asl/fire): Task Indicator for the Player Turn (ASLRB B24.7: Flame clearance; no fire, movement or advance).
  ti: 'playerTurn',
  // Full ASL (asl/fire): the Location and the Flames a unit has fought there this Player Turn (ASLRB B24.72); off at the CCPh end.
  flameClear: 'playerTurn',
  // Full ASL (asl/fire): Labor Status (ASLRB B24.8): { task, drm } until the Task is achieved or the unit leaves the Location.
  labor: 'lasting',
  hipFired: 'playerTurn',
  banzai: 'playerTurn',
  recombined: 'lasting',
  deployedFrom: 'lasting',
  /** Full ASL (asl/deploy): the setup group a squad deployed at setup counts against (ASLRB A2.9's 10%); setup data. */
  deployedAt: 'lasting',
  /** Full ASL (asl/prisoners): a prisoner (ASLRB A20.5); off when it escapes, is freed, rearms or is eliminated. */
  prisoner: 'lasting',
  /** Full ASL (asl/prisoners): the counter an Unarmed unit was (ASLRB A20.5, A20.551); off when it rearms. */
  wasDef: 'lasting',
  /**
   * Full ASL (asl/victory): the side a Gun was captured from (ASLRB A26.222); set by the enemy Recovery that changes its
   * side, off when its owner Recovers it back or it is eliminated.
   */
  capturedFrom: 'lasting',
  /** Full ASL (asl/prisoners): the side that abandoned this prisoner (ASLRB A20.53); off when it rearms. */
  abandonedBy: 'lasting',
  /** Full ASL (asl/guards): a prisoner in the act of escape (ASLRB A20.4, A20.55); off as the CCPh ends. */
  escaping: 'playerTurn',
  /** Full ASL (asl/guards): an Unarmed unit that spent all its MF this MPh (ASLRB A20.552); off as the MPh ends. */
  scroungeReady: 'playerTurn',
  /** Full ASL (asl/escape): a prisoner set in its Guard's Location to try to escape (ASLRB A20.55); off as the CCPh ends. */
  escapeFrom: 'playerTurn',
};

/** A tag's lifecycle; per-weapon variants such as `repairTried_ma` take their stem's. Undefined when unlisted. */
export function tagLifecycle(key: string): 'playerTurn' | 'lasting' | undefined {
  return TAG_LIFECYCLE[key] ?? TAG_LIFECYCLE[key.split('_')[0]!];
}

/** Tags on pieces still in play that no lifecycle lists: each must be added to `TAG_LIFECYCLE`. */
export function unlistedTags(state: GameState): string[] {
  const out = new Set<string>();
  for (const p of Object.values(state.pieces)) for (const k of Object.keys(p.tags)) if (!tagLifecycle(k)) out.add(k);
  return [...out].sort();
}

/** Player Turn tags still on pieces in play: "<piece> <tag>=<value>", empty when the turn has been cleaned up. */
export function playerTurnLeftovers(state: GameState): string[] {
  const out: string[] = [];
  for (const p of Object.values(state.pieces)) {
    if (p.loc.kind === 'eliminated') continue;
    for (const [k, v] of Object.entries(p.tags)) {
      // A relieved leader's Pin lasts the rest of the game (LMA5 SSR 4), not the Player Turn.
      if (k === 'pinned' && p.tags['relieved'] !== undefined) continue;
      if (tagLifecycle(k) === 'playerTurn') out.push(`${p.id} ${k}=${JSON.stringify(v)}`);
    }
  }
  return out.sort();
}
