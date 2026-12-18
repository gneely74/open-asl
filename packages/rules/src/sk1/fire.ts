import type { Ctx, HexId, Piece, PieceId, QueryEnv, QueryResult, RuleModule, SideId } from '@asl/engine';
import { isMmcDef, byId, defOf, hexOf, isVehicleDef, otherSide, personnelAt, statics, swHeldBy, unitsAt, vehiclesAt } from '../common/pieces';
import type { IftResult, Mount, SwDef } from '../common/statics';
import { adjacentLocs, hexOfLoc, locExists, locOf, type LocId } from '../common/location';
import { P as MP, casualtyMc, eliminate, type AfterOriginalTwoFn, type CasualtyFn, type CheckGroupFn, type CheckOutcome, type CheckUnitFn, type FailMcFn, type FlushFn, type RandomSelectFn, type UnitFn } from './morale';
import {
  T,
  drmNotes,
  type DrmNote,
  fireMarker,
  shownFireMarker,
  firedMarker,
  finalFireMarker,
  hasDm,
  inMelee,
  inherentOf,
  isBroken,
  isCx,
  isGoodOrder,
  wounds,
  isMalf,
  isPinned,
  mmc,
  pieceOf,
  setTags,
  smc,
  sw,
  vehicleIfe,
  weapon,
  actionIllegal,
} from './status';
import { expenditureKey, moveState } from './moveState';
import { isFireTargetFor, isVisibleTo, redactUnitLists } from './known';
import { splitHindrance, targetHexHindrance, terrainOf, type LosPoint, type LosTrace, type TargetHindrance } from './terrain';
import { drNeeded, noteOriginalDr } from '../common/dice';

/** `bounding`: Bounding First Fire by a vehicle in its own MPh (SK4 3.3.2.2). */
export type FireMode = 'prep' | 'first' | 'subsequentFirst' | 'fpf' | 'final' | 'advancing' | 'bounding';

/** One firing component: a unit's inherent FP, a SW (or a Gun's IFE) it fires, or an ordnance hit (SK2). */
export interface FirePart {
  piece: PieceId;
  /** The unit doing the firing (the piece itself for inherent FP; the possessor for SW). */
  firer: PieceId;
  /**
   * `mol`: full ASL, a Molotov Cocktail thrown by `piece` (its thrower, also `firer`; ASLRB A22.611). A MOL has no counter
   * (A22.61): its 4 FP are added to the attack after every other FP modification and are never modified (`attackFp`). It is
   * a SW use of the thrower's (markers, `firedSw`), never a SW that breaks down. Never in the Starter Kit.
   */
  kind: 'inherent' | 'sw' | 'ordnance' | 'mol';
  /** The firer's hex (its Location, which LOS is traced from, is `locOf` the firer: `partLoc`). */
  hex: HexId;
  range: number;
  /** Hex distance to the target's hex. */
  dist: number;
}

/** Context shared by fire queries. */
export interface FireAttackCtx {
  mode: FireMode;
  side: SideId;
  /** The target Location (ASLRB A2.8; the hex id at ground level). */
  target: LocId;
  parts: FirePart[];
  /**
   * Leaders directing the attack: one in every firing hex (SK1 3.2). The worst leadership DRM
   * among them applies and the attack cannot cower.
   */
  directors?: PieceId[];
  /** Units that will be affected. */
  targets: PieceId[];
  /**
   * Defensive First Fire vs moving units: details of the movement (`hazardous`: manhandling a Gun,
   * SK4 6.5; `from`: the hex the stack entered the target hex from, for the Crest Line exception;
   * `pinned`: every target was pinned by earlier Defensive First Fire here, so no FFNAM/FFMO, SK1 3.3.1).
   */
  moving?: { assault: boolean; viaRoadIntoWoodsRoad: boolean; viaRoadIntoOrchardRoad?: boolean; hazardous?: boolean; from?: HexId | null; vehicle?: boolean; pinned?: boolean; /** Full ASL: a move between connecting trenches (ASLRB B27.54), never subject to FFNAM or FFMO. */ noFfnamFfmo?: boolean };
  /**
   * Worst LOS hindrance among firers, the target hex's own Smoke included: all of it negates FFMO (SK1 3.3.1; ASLRB
   * A24.2: "FFMO does not apply to any target shrouded by SMOKE").
   */
  hindrance: number;
  /**
   * The part of `hindrance` in the target hex itself (its Smoke): applied as its own DRM, and not a condition outside the
   * target hex for Residual FP (SK1 3.3.1, ASLRB A8.26). See `targetHexHindrance`.
   */
  targetHindrance?: TargetHindrance;
  /**
   * A preview before the attack is declared: nothing that needs the LOS is worked out (ASLRB A6.11, SK4 3.2.1). The
   * Hindrance is 0 and a unit that came along a Woods-Road/Orchard-Road is taken as out on the road.
   */
  losBlind?: boolean;
  /** Residual FP attack (no FG, no cowering). */
  residual?: boolean;
  /** An ordnance hit being resolved on the IFT (SK4 3.2.4): the Target Type, whether it was a Critical Hit, and the column. */
  ordnance?: {
    targetType: 'ITT' | 'ATT';
    ch: boolean;
    column: number;
    /** The To Hit dice [white, colored] (SK3 7.11: hull/turret location of an Area Target Type hit on an AFV). */
    thDice?: [number, number];
    /** The ammunition the hit used (SK4 6.2); HE when absent. */
    ammo?: 'HE' | 'AP' | 'HEAT' | 'APCR' | 'APDS';
    /** A Mortar's hit on a woods hex: Air Burst, -1 instead of the woods TEM (SK4 1.1.1). */
    airBurst?: boolean;
    /** Indirect Fire: a mortar or OBA (ASLRB C.1), which attacks every level of a building hex (B23.32). */
    indirect?: boolean;
  };
  /** A Gun that changed its Covered Arc for this shot (SK4 3.2.4 case 8). */
  caChange?: { weapon: PieceId; spines: number; mount: Mount };
  /** The turret hexspine a vehicle's MG/IFE attack turns to first (`FireDeclaration.tca`). */
  tca?: number;
  /** The hull hexspine a vehicle's bow-mounted MG/IFE attack turns to first (`FireDeclaration.vca`). */
  vca?: number;
  /** Full ASL: a Snap Shot at the hexside the moving stack crossed (`FireDeclaration.snap`, ASLRB A8.15). */
  snap?: [HexId, HexId];
  /**
   * Full ASL: one of the two attacks of a Spraying Fire declaration (`FireDeclaration.spray`, ASLRB A9.5, A7.34): `locs` the
   * two target Locations in declared order. `residualOnly`: the Location without the moving unit in the MPh, where the
   * attack only leaves Residual FP (A9.52). Never set in the Starter Kit.
   */
  spray?: { locs: [LocId, LocId]; residualOnly?: true };
  /**
   * Resolved against targets it may attack only as Area Fire (concealed units, SK4 8.3.2; ASLRB A12.13): every firer's FP
   * is halved before Assault Fire's +1, which comes "after all modification" (SK1 3.5; ASLRB A7.36).
   */
  vsConcealed?: boolean;
  /**
   * Resolved against unbroken Infantry that a SW MG attacks beyond 16 hexes: "halved as Area Fire vs unbroken Infantry"
   * (SK1/SK4 4.1; ASLRB A9.4 "treat those Infantry as concealed"), so the whole attack is Area Fire against them, as against
   * concealed units (`mgLongTargets`).
   */
  vsMgLong?: boolean;
  /** The second SMC firing each SMC-held MG with its holder (`FireDeclaration.mgHelpers`; SK1/SK4 4.1). */
  mgHelpers?: Record<PieceId, PieceId>;
  /** Full ASL: the unit whose Molotov Cocktail is in the attack (`FireDeclaration.mol`, its MOL Check passed; ASLRB A22.611). */
  mol?: PieceId;
  /**
   * Full ASL: the AFV a MOL attack predesignates (`FireDeclaration.vsVehicle` with `mol`; ASLRB A22.612). The attack is then the
   * "normal IFT attack (using only the Small Arms FP) vs all other non-armored units in the AFV's Location": the MOL's 4 FP are
   * not in it and the AFV is not among its targets (its To Kill DR and the Specific Collateral Attack on its PRC are made on
   * the same DR, `asl/molotovAfv.ts`). Never set in the Starter Kit.
   */
  molVsAfv?: PieceId;
  /**
   * Full ASL: a minefield attack (ASLRB B28.3: "no TEM (including FFMO/FFNAM) or FP modifier to a minefield attack"), so no
   * unit's own DRM applies to it either; never set in the Starter Kit, which has no minefields.
   */
  mine?: true;
  /**
   * The DC whose explosion this attack is (SK1 4.3; ASLRB A23.1): its targets concealed when it was operably Placed are
   * attacked as Area Fire, whatever their concealment now (`dc.concealedTargets`).
   */
  dc?: PieceId;
  /**
   * Full ASL: one of the two attacks of a Thrown DC (`FireDeclaration.dcThrow`; ASLRB A23.6): `loc` the target Location's
   * (+2) or the Thrower's Location's (+3); `afph` the +1 of a DC Thrown in the AFPh other than as Opportunity Fire (A23.62).
   * Its 30 FP are never modified but for concealment (A23.1), and no Hindrance or leadership DRM applies (A23.1, A23.6).
   * Never set in the Starter Kit, which throws no DC.
   */
  dcThrown?: {
    dc: PieceId;
    thrower: PieceId;
    loc: 'target' | 'thrower';
    afph: boolean;
    /** At an AFV, a Final Position DR of 12 or more: the other units attacked as Area Fire, half the 30 FP (C7.346). */
    area?: true;
    /** That attack's own DR, the +2 (and the AFPh's +1) having gone to the Position DR instead (A23.6 EXC). */
    position?: true;
  };
  /**
   * Full ASL: the detonation of a Set DC (ASLRB A23.7, A23.71): its 36 FP (18 as Area Fire against concealed units) at -3
   * with no TEM of any kind, made in the DC's own Location; `detonator` the unit whose NTC detonated it (no firer of the
   * attack: no CX, leadership or Hindrance DRM). Never set in the Starter Kit, which Sets no DC.
   */
  dcSet?: { dc: PieceId; detonator: PieceId };
}

export interface FireDeclaration {
  /** Units firing their inherent FP. */
  units: PieceId[];
  /** SW fired (each must be possessed by a firing-capable unit). */
  sw: PieceId[];
  /** The target Location: a hex id at ground level, 'uK4:1' for level 1 (ASLRB A2.8, A7.212). */
  target: LocId;
  /** Directing leaders, one per firing hex (SK1 3.2). */
  directors?: PieceId[];
  /** @deprecated Older declarations named a single director; `directorsOf` reads both forms. */
  director?: PieceId;
  /** A Gun firing its IFE after turning: the hexspine changes made for this shot (SK2). */
  caChange?: { weapon: PieceId; spines: number; mount: Mount };
  /** A vehicle's MG/IFE attack turning the turret to this hexspine first (SK4 3.2.4 case 8 on the IFT; sk3.vehicleMg). */
  tca?: number;
  /** A vehicle's bow-mounted MG/IFE attack turning the hull to this hexspine first (SK4 7.8, NT case 8; sk3.vehicleMg). */
  vca?: number;
  /**
   * A Flamethrower predesignating an AFV in the target hex (SK4 4.2): the attack is a To Kill roll on the vehicle, not IFT fire.
   * Full ASL: a MOL attack too, its one DR the AFV's To Kill DR and the IFT attack on the rest of the Location (ASLRB A22.612).
   */
  vsVehicle?: PieceId;
  /**
   * Full ASL, fire at a stack in Bypass (ASLRB A4.34): the corner each firing hex traces its LOS to, named by the two other
   * hexes that meet there, keyed by the firing hex; a firing hex not listed traces to the hex centre (read here as
   * "each firing hex chooses its own LOS target"). Chosen after the fire is declared, before any LOS check
   * (A6.11). Never set in the Starter Kit.
   */
  at?: Record<HexId, [HexId, HexId]>;
  /**
   * Full ASL, a Snap Shot (ASLRB A8.15): the hexside the moving stack crossed in entering the target hex, named by the
   * hex entered and the hex it came from (A2.2 order). Every firing Location traces its LOS to the whole hexside (both
   * corners) instead of the hex centre; the attack is Area Fire with no FFNAM/FFMO and no TEM of the hex entered, and
   * leaves no Residual FP (A8.223). Never set in the Starter Kit.
   */
  snap?: [HexId, HexId];
  /**
   * Full ASL, Spraying Fire (ASLRB A9.5, A7.34): the second target Location, `target` being the first. One Original DR
   * resolves an attack on each, each with its own FP, TEM, Hindrance and results; breakdown, ROF, cowering and the fire
   * markers once. In the MPh `target` holds the moving unit (A9.52). Refused in the Starter Kit (`fire.sprayIllegal`).
   */
  spray?: LocId;
  /**
   * A second SMC firing a SMC's MG with him, by MG: "two SMC stacked together may fire any one MG at full FP" (SK1/SK4 4.1;
   * ASLRB A9.12); without one a lone SMC fires it as Area Fire. The helper uses a SW (SK1 4.0): he loses his leadership for
   * the phase.
   */
  mgHelpers?: Record<PieceId, PieceId>;
  /**
   * Full ASL: the Covered Arc a MMG/HMG in woods, rubble or a building takes for the rest of the phase, by weapon (ASLRB A9.21):
   * a hexspine, or 'up'/'down' along a stairwell of its own hex; the arc centred nearest the target when absent. Never set in
   * the Starter Kit.
   */
  mgCa?: Record<PieceId, number | 'up' | 'down'>;
  /**
   * Full ASL: the MGs whose Defensive First Fire attack lays a Fire Lane (ASLRB A9.22), declared with the attack. Refused in the
   * Starter Kit (`fire.laneIllegal`).
   */
  fireLane?: PieceId[];
  /**
   * Full ASL: the unit making a MOL Check for this PBF/TPBF attack (ASLRB A22.611): a squad also adds its own FP (it is in
   * `units`); a HS, crew or SMC attacks with the MOL alone. On a passed check the attack gains the MOL's 4 FP. Refused in
   * the Starter Kit (`fire.molIllegal`), which has no MOL.
   */
  mol?: PieceId;
  /**
   * Full ASL: the unit Throwing the DC in `sw` (ASLRB A23.6), the declaration's only weapon (`units` empty, A23.1: no
   * combining). It attacks the target Location (+2) and then the Thrower's Location (+3), each with its own DR; with
   * `vsVehicle`, the AFV through a Position DR instead (A23.5, C7.346). Refused in the Starter Kit (`fire.dcThrowIllegal`),
   * where a DC is only Placed (SK1/SK4 4.3).
   */
  dcThrow?: PieceId;
}

/** The FP a Molotov Cocktail adds to an attack, after every other modification and never itself modified (ASLRB A22.611). */
export const MOL_FP = 4;

const NO_LOS_DATA: LosTrace = { clear: true, hindrance: 0, parts: [] };
/**
 * The LOS of one firing Location to the target of a declaration. The Starter Kit traces it to the target Location's centre;
 * in full ASL a stack in Bypass is traced to the point the firing hex chose (`FireDeclaration.at`), with the A4.34 rule
 * for the centre (`'fire.los'`, `asl/bypass.ts`).
 */
export const firerLos = (env: QueryEnv, from: LocId, decl: Pick<FireDeclaration, 'target' | 'at' | 'snap'>): LosTrace =>
  env.query('fire.los', { from, decl }, env.query('los.trace', { from, to: decl.target }, NO_LOS_DATA));

/** Why a FT attack at Long Range is no attack after all (ASLRB A22.32), as the log and the toast give it. */
export const FT_LONG_OBSTRUCTED = 'an obstructed LOS: a FT cannot attack at Long Range through it (ASLRB A22.32)';

/**
 * Whether a LOS traced from `from` for a FT attack at Long Range is obstructed: "a FT ... cannot attack at Long Range if the
 * LOS is obstructed" (ASLRB A22.32; SK4 4.2 is silent). Not a blocked LOS (that forbids any attack, A6.1), but one that is
 * not clear: a LOS Hindrance in a hex between the firer's and the target's (A6.7: terrain, Smoke, a vehicle or wreck). A LOS
 * that grazes an obstacle depiction is clear (A6.1: an obstacle obstructs only "visible on both sides of the thread"), and
 * the Hindrances of the firer's and the target's own hexes lie on no line of fire between them. The trace is the one the
 * attack is resolved with, which leaves out a hidden or concealed AFV's Hindrance (ASLRB D9.4), so a secret never voids
 * it. Like any LOS it is checked only once the attack is declared (A6.11; SK1 3.2), and the FT has then fired for all
 * purposes: its DR is still made for its X#.
 */
export function ftLongRangeObstructed(env: QueryEnv, from: LocId, decl: Pick<FireDeclaration, 'target' | 'at' | 'snap'>, los: LosTrace = firerLos(env, from, decl)): boolean {
  if (!los.clear) return false;
  const ends = new Set([hexOfLoc(from), hexOfLoc(decl.target)]);
  return los.parts.some((p) => p.drm > 0 && !ends.has(p.hex));
}

/** The directing leaders of a declaration (accepts the old single-director form). */
export const directorsOf = (decl: Pick<FireDeclaration, 'directors' | 'director'>): PieceId[] =>
  decl.directors ?? (decl.director ? [decl.director] : []);

/** Whether `piece` fires as an Opportunity Firer (full ASL, ASLRB A7.25; never in the Starter Kit). */
export const opportunityFirer = (env: QueryEnv, piece: PieceId): boolean => env.query('fire.opportunity', { piece }, false);
/**
 * The marker an AFPh shot leaves on `piece`: Advancing Fire, but Prep Fire for an Opportunity Firer ("Once a unit
 * Opportunity Fires and exhausts its Multiple ROF, flip its Bounding Fire marker over to the Prep Fire side", ASLRB A7.25).
 */
export const afphMarker = (env: QueryEnv, piece: PieceId): 'prep' | 'adv' => (opportunityFirer(env, piece) ? 'prep' : 'adv');

declare module '@asl/engine' {
  interface QueryCatalog {
    /**
     * Full ASL: `piece` (a unit, or a SW or Gun it possesses) was designated an Opportunity Firer this Player Turn (ASLRB
     * A7.25): in the AFPh it fires "without the penalty of AFPh Fire", keeps Multiple ROF and may use Intensive Fire, and
     * once it has fired its marker is Prep Fire. False in the Starter Kit, which has no Opportunity Fire.
     */
    'fire.opportunity': { ctx: { piece: PieceId }; value: boolean };
    /**
     * Why SMC `helper` may not fire Gun `weapon` (its IFE) with the SMC possessing it, named in `FireDeclaration.mgHelpers`,
     * or null. The default is the MG rule's answer (SK1 4.1), which no Gun meets in the Starter Kit (only a MMC possesses
     * one). Full ASL answers for a crew-served Gun a SMC possesses, whose IFE two SMC fire as a non-qualified MMC (ASLRB
     * A21.13, C2.29).
     */
    'fire.gunHelperIllegal': { ctx: { weapon: PieceId; helper: PieceId; mode: FireMode; side: SideId }; value: string | null };
    /**
     * Whether a Final Fire counter ends a weapon's Multiple ROF (`rofEndedByFinal`), by fire mode. In the Starter Kit a
     * multiple-ROF weapon fires again "until the ROF is exceeded by the colored die roll or the Weapon or its manning
     * Infantry is marked with a Final Fire counter (e.g., uses Subsequent First Fire)" (SK4 1.2.4.1): true for Defensive
     * First Fire (SFF, FPF), false in the DFPh, where every shot places a Final Fire counter and Multiple ROF works as in
     * the PFPh (SK1 1.2.4; ASLRB A8.41, A9.2). False in full ASL, whose Multiple ROF follows A8.41 and A9.2.
     */
    'fire.finalEndsRof': { ctx: { mode: FireMode }; value: boolean };
    /**
     * Extra IFT columns of Residual FP an attack leaves (SK4 1.1.1 Air Bursts: a Mortar's fire into woods; SK4 8.2.1: a DC or
     * Ordnance HE attack that took the bamboo -1 TEM). `attack` for IFT fire; `ordnance` for a Gun's hit.
     */
    'fire.residualBonus': { ctx: { target: LocId; attack?: FireAttackCtx; ordnance?: { ammo: string; airBurst: boolean } }; value: number };
    /** FP of one part of an attack after all modifiers (fractions kept). */
    'fire.partFp': { ctx: { attack: FireAttackCtx; part: FirePart }; value: number };
    /** How the log names a part's Long Range halving: Area Fire in the Starter Kit; full ASL names a FT's its own (ASLRB A22.1). */
    'fire.longRangeLabel': { ctx: { part: FirePart }; value: string };
    /** The targets of this attack it may affect only as Area Fire (concealed units, SK4 8.3.2), resolved apart with `vsConcealed`. */
    'fire.areaTargets': { ctx: { attack: FireAttackCtx }; value: PieceId[] };
    /**
     * The Area Fire targets an attack's report names (`sk1.fire.attack`'s `area`): by default `targets`, its area targets.
     * Full ASL tells it on what every viewer may know, so a "?" stack's report reads alike whatever is beneath it and a
     * hidden unit is never named (ASLRB A12.13 EX: "the owner ... must make these calculations mentally").
     */
    'fire.areaShown': { ctx: { attack: FireAttackCtx; targets: PieceId[] }; value: PieceId[] };
    /**
     * Whether an unbroken, unconcealed Infantry `unit` is attacked at full FP by a SW MG beyond 16 hexes all the same. False in
     * the Starter Kit (SK1/SK4 4.1 "vs unbroken Infantry"); full ASL adds berserk and overstacked units (A9.4) and the contents
     * of a pillbox (B30.7).
     */
    'fire.mgLongFull': { ctx: { attack: FireAttackCtx; unit: PieceId }; value: boolean };
    /** Full ASL: why the declaration's Fire Lanes may not be laid (ASLRB A9.22), or null; refused in the Starter Kit. */
    'fire.laneIllegal': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId }; value: string | null };
    /** Full ASL: the declaration again with a Fire Lane from each MG that may lay one (ASLRB A9.22), for `legal()`; none in the Starter Kit. */
    'fire.laneOptions': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId }; value: FireDeclaration[] };
    /** The targets of an attack its firers can see; all of them in the Starter Kit (full ASL: units beneath an entrenchment behind a wall, ASLRB B9.21). */
    'fire.targetsSeen': { ctx: { attack: FireAttackCtx }; value: PieceId[] };
    /**
     * The Locations an Indirect Fire hit on Location `target` attacks, each with the same IFT DR (mortars and OBA;
     * ASLRB C.1, B23.32). The Starter Kit's hexes have one Location: the target alone.
     */
    'fire.indirectLocations': { ctx: { target: LocId }; value: LocId[] };
    /** The Locations an Area Target Type hit on `target`, fired from `from`, attacks (the target's alone by default). */
    'fire.areaLocations': { ctx: { target: LocId; from: LocId }; value: LocId[] };
    /** DRM applying to the whole attack. */
    'fire.drm': { ctx: { attack: FireAttackCtx }; value: number };
    /** Additional DRM vs one specific target unit (e.g. FT possession). */
    'fire.unitDrm': { ctx: { attack: FireAttackCtx; unit: PieceId }; value: number };
    /** Whether no IFT result of this attack can affect `unit` (a Buttoned Up AFV, SK4 3.2.3, 7.7); false by default. */
    'fire.immune': { ctx: { attack: FireAttackCtx; unit: PieceId }; value: boolean };
    /**
     * The `fire.drm` contributions caused by conditions outside the target Location, each positive one of which lowers the
     * Residual FP left by one IFT column (SK1 3.3.1; ASLRB A8.26). Full ASL adds the firer on Wire (B26.31) and hexside TEM.
     */
    'fire.residualOutside': { ctx: { attack: FireAttackCtx }; value: string[] };
    /** Column shift when the attack cowers (0 = cannot cower). */
    'fire.cowerShift': { ctx: { attack: FireAttackCtx }; value: number };
    /**
     * Whether the candidate declarations (`simpleDeclarations`) leave `unit`'s own FP out while `held` of its SW fire on the IFT
     * in the attack: the default is the Starter Kit's verdict (a HS or crew firing a SW, a squad firing two, SK1 4.0). Full
     * ASL: a hero who uses a SW in the phase forfeits his inherent FP (ASLRB A15.23).
     */
    'fire.swForfeitsOwnFp': { ctx: { unit: PieceId; held: number; mode: FireMode }; value: boolean };
    /**
     * Why a FPF declaration may not stand for `holder`, a unit using FPF in it ("must use all its FP and useable MG", SK1
     * 3.3.1): the default fires its usable MG/IFE up to its capability, and its own FP where they leave it any (ASLRB A8.31,
     * A7.353; `fpfCapabilityIllegal`).
     */
    'fire.fpfIllegal': { ctx: { decl: FireDeclaration; holder: PieceId; side: SideId }; value: string | null };
    /** Whether a squad has Assault Fire capability (its counter's underlined FP; SSRs may grant it). */
    'unit.assaultFire': { ctx: { unit: PieceId }; value: boolean };
    /** Effective breakdown number for a SW used in this attack (null = cannot break down). */
    'fire.breakdown': { ctx: { attack: FireAttackCtx; sw: PieceId }; value: number | null };
    /** Whether a unit may fire into its own Location at the enemy there: Infantry only at a vehicle (SK4 3.2.2.1), unless a rule opens it (SK4 8.1.8.7). */
    'fire.ownHexAllowed': { ctx: { firer: PieceId; target: LocId }; value: boolean };
    /**
     * Full ASL: whether `side` may fire at Location `target` whatever is there, for it cannot rule out that it holds an enemy
     * Location it has not been shown (a hidden pillbox, ASLRB B30.7 and the Q&A to A7 and B30). False in the Starter Kit.
     */
    'fire.unseenTarget': { ctx: { target: LocId; side: SideId }; value: boolean };
    /**
     * Full ASL: the Location an attack declared at `target` by `side` is really made at. A unit seen on the ground of a hex
     * may in fact be inside a pillbox the firer has not been shown (ASLRB A12.33: entering one costs nothing while it stays
     * hidden); fire at it claims the pillbox's TEM. The declared Location in the Starter Kit.
     */
    'fire.targetAs': { ctx: { target: LocId; side: SideId }; value: LocId };
    /**
     * More candidate declarations for `simpleDeclarations`: weapons among `sw` whose Covered Arc misses `target` but that
     * may turn to fire (a vehicle's turret or bow MG, SK4 3.2.4, 7.8), each with its turn. None in the Starter Kit's SK1 rules.
     */
    'fire.turnVariants': { ctx: { sw: PieceId[]; target: LocId; mode: FireMode; side: SideId }; value: FireDeclaration[] };
    /**
     * Whether a FT attack at `target` may predesignate `piece` as the vehicle it attacks (SK4 4.2: an enemy vehicle, not a
     * wreck, in the target Location). Full ASL also names what the firer cannot see: a 5/8" "?" (Q&A to A22.34: "a
     * concealed AFV" may be predesignated) and a possible hidden vehicle (Q&A to A22.34).
     */
    'fire.vsVehicleTarget': { ctx: { piece: PieceId; target: LocId; side: SideId }; value: boolean };
    /**
     * Whether a declaration may predesignate a vehicle (`FireDeclaration.vsVehicle`): a Flamethrower alone (SK4 4.2). Full
     * ASL also a MOL attack, with its Fire Group (ASLRB A22.612).
     */
    'fire.predesignates': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId }; value: boolean };
    /** What a FT attack at `target` may predesignate there (`fire.vsVehicleTarget`), as offered: the enemy vehicles `side` sees. */
    'fire.ftVehicleTargets': { ctx: { target: LocId; side: SideId }; value: PieceId[] };
    /**
     * Candidate declarations of `side` beyond those `simpleDeclarations` makes at the Locations its fire may target: none in
     * the Starter Kit; full ASL's FT at a possible hidden vehicle (Q&A to A22.34), offered at every Location where the enemy
     * may still hold one.
     */
    'fire.extraDeclarations': { ctx: { side: SideId; mode: FireMode }; value: FireDeclaration[] };
    /** Reason a declaration is illegal, or null. Contributions return the first problem found. */
    'fire.illegal': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId; moving?: PieceId[] }; value: string | null };
    /** The LOS of a firing Location to a declaration's target (see `firerLos`); the default is the centre-to-centre trace. */
    'fire.los': { ctx: { from: LocId; decl: Pick<FireDeclaration, 'target' | 'at' | 'snap'> }; value: LosTrace };
    /**
     * Full ASL: the hexside a Snap Shot at the moving stack in `target` may be traced to (ASLRB A8.15: the one it crossed in
     * entering that hex, while that entry is its latest MF expenditure), or null. Never one in the Starter Kit.
     */
    'fire.snapSide': { ctx: { target: LocId }; value: [HexId, HexId] | null };
    /**
     * Why a Spraying Fire declaration (`FireDeclaration.spray`) may not be made, or null. The Starter Kit has no Spraying Fire
     * (SK1/SK4 1.2.2: the Range underline is ignored; SK1 3.2: no unit attacks two targets); full ASL answers it
     * (`asl/sprayingFire.ts`).
     */
    'fire.sprayIllegal': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId; moving?: PieceId[] }; value: string | null };
    /**
     * Why a declaration with a MOL Check (`FireDeclaration.mol`) may not be made, or null. The Starter Kit has no MOL (neither
     * SK rulebook has one; ASLRB A22.61: only by special rule); full ASL answers it (`asl/molotov.ts`).
     */
    'fire.molIllegal': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId; moving?: PieceId[] }; value: string | null };
    /**
     * Why a Thrown DC declaration (`FireDeclaration.dcThrow`) may not be made, or null: the whole of its legality, as it is
     * no ordinary attack (ASLRB A23.6, A23.61, A23.62, A23.63). The Starter Kit only Places a DC (SK1/SK4 4.3); full ASL
     * answers it (`asl/dcThrown.ts`).
     */
    'fire.dcThrowIllegal': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId; moving?: PieceId[] }; value: string | null };
    /**
     * Candidate MOL declarations for `simpleDeclarations` made from `base` (a stack's ordinary attack at a target) by the units
     * of `stack`: unchecked, the caller validates each. None in the Starter Kit; full ASL a MOL Check by each unit that may
     * make one, with the stack's FG and, for a HS, crew or SMC, alone (`asl/molotov.ts`).
     */
    'fire.molVariants': { ctx: { base: FireDeclaration; stack: PieceId[]; mode: FireMode; side: SideId; moving?: PieceId[] }; value: FireDeclaration[] };
    /**
     * More candidate declarations for `simpleDeclarations` by the units of `stack` at `target` (unchecked: the caller validates
     * each). None in the Starter Kit; full ASL a DC Thrown by each unit of the stack possessing one, at the Location and at
     * each AFV there its side sees (ASLRB A23.6, A23.5; `asl/dcThrown.ts`), so a DC holder with no FP of its own is a
     * possible firer too.
     */
    'fire.stackDeclarations': { ctx: { stack: PieceId[]; target: LocId; mode: FireMode; side: SideId; moving?: PieceId[] }; value: FireDeclaration[] };
    /**
     * Candidate Spraying Fire declarations made from `decl` (an ordinary one listed as legal), for the lists of legal actions
     * (unchecked: the caller validates each). None in the Starter Kit; full ASL a bounded set (`asl/sprayingFire.ts`).
     */
    'fire.sprayOptions': { ctx: { decl: FireDeclaration; mode: FireMode; side: SideId; moving?: PieceId[] }; value: FireDeclaration[] };
    /** Whether a unit may use Spraying Fire (full ASL, ASLRB A1.22, A7.34: a squad whose counter's Range is underlined). */
    'unit.sprayingFire': { ctx: { unit: PieceId }; value: boolean };
    /** Whether a Defensive First Fire attack leaves Residual FP (not a Snap Shot, ASLRB A8.223). */
    'fire.leavesResidual': { ctx: { attack: FireAttackCtx }; value: boolean };
    /**
     * Full ASL: whether `side` may fire into its own Location `target` at the enemy units there, which are not in Melee
     * (ASLRB A7.21 TPBF, A8.4, A12.151). The Starter Kit allows it only at a vehicle (`fire.ownHexAllowed`).
     */
    'fire.ownLocation': { ctx: { target: LocId; side: SideId; firer?: PieceId }; value: boolean };
    /**
     * Whether weapon `sw` held by `holder` (itself when unpossessed) "moved" for the AFPh limits: no MMG, HMG, mortar or Gun
     * that moved fires in the AFPh (SK1 3.5, SK4 3.5; ASLRB A4.41). The Starter Kit: the weapon or its holder moved this
     * MPh. Full ASL counts only MF spent while the weapon was possessed, so one Recovered where it lay may fire (A4.41).
     */
    'fire.weaponMovedForAfph': { ctx: { sw: PieceId; holder: PieceId }; value: boolean };
    /**
     * Full ASL: the points other than the centre a firer may trace its LOS to in a target Location (ASLRB A4.34: the corners
     * of the hexsides a stack in Bypass went along there), as `FireDeclaration.at` values. None in the Starter Kit.
     */
    'fire.targetPoints': { ctx: { target: LocId }; value: [HexId, HexId][] };
    /**
     * Full ASL: the second point a firer may trace to in a target the moving stack entered at the road rate (ASLRB A4.132
     * b: where the hexside crossed meets the road), or null. None in the Starter Kit.
     */
    'fire.roadPoint': { ctx: { target: LocId }; value: LosPoint | null };
  }
}

export const FP = {
  /** (ctx, decl, mode, opts) => FireOutcome */
  resolve: 'sk1.fire.resolve',
  /** (ctx, attack, column, finalDr per unit) => void */
  applyResult: 'sk1.fire.applyResult',
  /** (ctx, info: AttackResolvedInfo) => void, after an attack on a Location has resolved; a no-op by default. */
  attackResolved: 'sk1.fire.attackResolved',
  /**
   * (ctx, info: BeforeApplyInfo) => boolean, before an ordnance or DC attack's IFT result is applied to the occupants of
   * a Location: true when a rule has already settled the Location (full ASL: the building collapsed into rubble on the
   * Original DR, ASLRB B24.11), so the IFT result is not applied. False by default.
   */
  beforeApply: 'sk1.fire.beforeApply',
  /**
   * (ctx, attack) => PieceId[] | null, once an attack has cowered: the units it marks (each with all its SW), or null for
   * the Starter Kit's reading, where every MMC firer is marked with all its SW (ASLRB A7.9) and every SW of the attack loses its ROF (SK1 3.2, 3.3.1).
   * Full ASL picks them by Random Selection among the firers Cowering can affect (ASLRB A7.9).
   */
  cowerMarked: 'sk1.fire.cowerMarked',
  /**
   * (ctx, users) => PieceId[], on an Original 12 of a FPF attack: the users who suffer the Casualty MC, every one by default
   * (SK1 3.2.1). Full ASL picks one by Random Selection when two or more are involved (ASLRB A8.31).
   */
  fpfCasualty: 'sk1.fire.fpfCasualty',
  /**
   * (ctx, info: FireResolvedInfo) => void, once a fire declaration is resolved (results applied, SW broken down, firers
   * marked), before the Leader Loss checks it caused. Nothing in the Starter Kit; full ASL: Ammunition Shortage (ASLRB
   * A19.131).
   */
  fireResolved: 'sk1.fire.resolved',
  /**
   * (ctx, attack, column, dieTotal, full) => QueryResult<number>, once the IFT DR is rolled and before the secret part of the
   * DRM is disclosed (`discloseDrm`): the attack's full DRM as it is to be disclosed. The Starter Kit returns it unchanged;
   * full ASL settles a concealed AFV's secret Hindrance there (ASLRB D9.4: "the owner must show that it is not a Dummy stack").
   */
  secretDecided: 'sk1.fire.secretDecided',
  /**
   * (ctx, attack, full, forces) => QueryResult<number>, before the IFT DR, where `forces(full)` says the secret part decides
   * whether a broken target becomes DM and so is applied in full whatever the DR: the full DRM as it is to be used. The
   * Starter Kit returns it unchanged.
   */
  secretForced: 'sk1.fire.secretForced',
  /**
   * (ctx, attack, dice) => PieceId[], once the IFT DR is rolled: the firers whose FP (with every part of theirs) the DR voids
   * before the attack is resolved, on the same DR. None by default; full ASL: a MOL thrower on an Original coloured dr 6
   * (ASLRB A22.6111: "both the FP of that unit and the MOL it contributed are voided").
   */
  voided: 'sk1.fire.voided',
} as const;
export type FireVoidedFn = (ctx: Ctx, attack: FireAttackCtx, dice: [number, number]) => PieceId[];
export type FireSecretForcedFn = (ctx: Ctx, attack: FireAttackCtx, full: QueryResult<number>, forces: (r: QueryResult<number>) => boolean) => QueryResult<number>;
export type FireSecretDecidedFn = (ctx: Ctx, attack: FireAttackCtx, column: number | null, dieTotal: number, full: QueryResult<number>) => QueryResult<number>;

/**
 * A fire declaration just resolved (`FP.fireResolved`): every part declared, the mode and the Original DR; null when no DR
 * was made, the attack able to yield no game result other than a SAN (full ASL, ASLRB A14.1).
 */
export interface FireResolvedInfo {
  attack: FireAttackCtx;
  mode: FireMode;
  dr: [number, number] | null;
}
export type FireResolvedFn = (ctx: Ctx, info: FireResolvedInfo) => void;

/** The FPF users an Original 12 Casualty-Reduces (`FP.fpfCasualty`). */
export type FpfCasualtyFn = (ctx: Ctx, users: PieceId[]) => PieceId[];

/** The units a cowering attack marks (`FP.cowerMarked`); null: every MMC firer with all its SW (the Starter Kit). */
export type CowerMarkedFn = (ctx: Ctx, attack: FireAttackCtx) => PieceId[] | null;

/**
 * An attack on a Location, once resolved (its results applied), for rules that look at the attack as a whole: S70's caves
 * ("Any HE, DC or FT KIA eliminates the Cave"). `by`: the weapon that counts (a FT taking part, a DC, HE ordnance);
 * `result`: the attack's IFT result before each unit's own DRM (null when nothing was rolled on the IFT); `malfunctioned`:
 * that weapon broke down or the DC did not detonate. The base procedure does nothing and emits nothing, so calling it
 * leaves recordings unchanged.
 */
export interface AttackResolvedInfo {
  target: LocId;
  by: 'dc' | 'ft' | 'he' | 'other';
  result: IftResult['kind'] | null;
  malfunctioned: boolean;
  /** The firing hex and side of a single-weapon attack (ordnance), for rules that look at its line of fire. */
  from?: HexId;
  side?: SideId;
  /** The IFT result of the Original DR (no DRM) on the column fired, for rules keyed to an Original K or KIA (ASLRB B25.12, B25.13). */
  originalResult?: IftResult['kind'] | null;
  originalDr?: number;
  /** A HEAT round, or a Collateral Attack (ASLRB B25.13 excludes both from Terrain Fires in their own way). */
  heat?: boolean;
  collateral?: boolean;
  /** The rubble check already took the Location (ASLRB B24.6: no Flame from an attack that made rubble). */
  rubbled?: boolean;
  /**
   * A DC's attack (`by: 'dc'`): how the DC was used and which Location this attack is on. Full ASL tells a Thrown DC's two
   * attacks apart from a Placed DC's (ASLRB A23.6: the target Location, then the Thrower's): only a Placed one removes Wire
   * (B26.51) or a roadblock (B29.5), and a Thrown one makes a Flame or rubble only in its target Location (A23.41 and its
   * Q&A). A Set DC's detonation (A23.7, A23.71) judges Wire, a roadblock and a pillbox on its Final KIA, in its own
   * procedure, so the Placed DC's hooks leave it alone. Absent is a Placed DC's attack on its target Location.
   */
  dc?: { form: 'placed' | 'thrown' | 'set'; loc: 'target' | 'thrower' };
  /**
   * An Indirect Fire attack (a mortar's hit, ASLRB C.1) and the IFT column it was resolved on: such an attack's Final KIA may
   * also destroy unpossessed weapons in the target Location (A9.74). Absent for any other attack.
   */
  indirect?: { column: number };
}
export type AttackResolvedFn = (ctx: Ctx, info: AttackResolvedInfo) => void;

/** An ordnance or DC attack about to apply its IFT result: what a rule needs to judge the Location first (ASLRB B24.11). */
export interface BeforeApplyInfo {
  target: LocId;
  by: 'dc' | 'he' | 'other';
  /** The IFT column the attack is resolved on (after Area Fire reductions, B24.11) and its Original DR. */
  column: number;
  originalDr: number;
  caliber?: number;
  heat?: boolean;
  side?: SideId;
  from?: HexId;
  /**
   * Every Location one Original DR attacks, when it attacks more than one (Indirect Fire at each level of a building hex,
   * B23.32): full ASL picks the one building level the rubble dr is made for by Random Selection (B24.11).
   */
  group?: LocId[];
}
export type BeforeApplyFn = (ctx: Ctx, info: BeforeApplyInfo) => boolean;

export interface FireOutcome {
  column: number | null;
  /** The Original DR; null when none was made (full ASL: an attack that could yield no game result but a SAN, ASLRB A14.1). */
  dr: [number, number] | null;
  cowered: boolean;
  results: Record<PieceId, IftResult>;
  rofKept: PieceId[];
  malfunctioned: PieceId[];
  residualFp: number;
  /**
   * Defensive First Fire / SFF / FPF only: the Residual FP the attack would leave if the listed weapons
   * (among those that kept ROF) chose not to retain it (SK1 3.3.1 "chooses to retain ROF"), the rest
   * keeping theirs. One entry per non-empty subset of `rofKept`, so the choice can be made weapon by weapon.
   */
  rofResidual?: { sws: PieceId[]; residual: number; /** Full ASL Spraying Fire: what the same choice leaves in its second Location (ASLRB A8.24). */ also?: { hex: LocId; residual: number } }[];
}

export type ResolveFireFn = (
  ctx: Ctx,
  decl: FireDeclaration,
  mode: FireMode,
  opts?: { moving?: PieceId[]; movingInfo?: FireAttackCtx['moving'] },
) => FireOutcome;

const FIRE_LOG = 'sk1.fireLog';
interface FireLog {
  /**
   * "firer Location>target Location[@stack#expenditure]" pairs fired this phase (`pairKey`), with the units involved: against a
   * moving stack once per attack each made on that expenditure.
   */
  pairs: Record<string, PieceId[]>;
  /**
   * Leader → what he directed this Player Turn: each unit firing its own FP and each weapon, by its own id (defensive reuse
   * rule). A squad's inherent FP and its MG are different attacks for this: a leader who directed only the MG may not later
   * direct the squad's own FP (Q&A to A7.53: "only if all the units/SW involved are the same ones he had directed").
   */
  directed: Record<PieceId, PieceId[]>;
}

const fireLog = (env: QueryEnv): FireLog =>
  (env.state.ext[FIRE_LOG] as FireLog | undefined) ?? { pairs: {}, directed: {} };

/**
 * Fire log key of a firing Location and its target Location (the hexes in the Starter Kit); a moving target is
 * the stack on one expenditure (`expenditureKey`).
 */
const pairKey = (loc: LocId, target: LocId, expenditure?: string) => `${loc}>${target}${expenditure ? `@${expenditure}` : ''}`;
/**
 * The target of a declaration for the Mandatory Fire Group rule: its Location, or (full ASL) the hexside a Snap Shot is
 * traced to, a different aiming point, so Snap Shots combine only with Snap Shots (ASLRB A7.55, A8.15).
 */
const fgTarget = (decl: Pick<FireDeclaration, 'target' | 'snap'>): string => (decl.snap ? `${decl.target}|snap` : decl.target);
/** The pieces that have attacked `target` from `loc` this phase on the IFT (a moving target: on this MF/MP expenditure). */
export const firedAt = (env: QueryEnv, loc: LocId, target: LocId, moving: boolean): PieceId[] => [
  ...new Set(fireLog(env).pairs[pairKey(loc, target, moving ? expenditureKey(env) : undefined)] ?? []),
];
/** A vehicle's own IFT armament, its MA's IFE or a vehicular MG: these form Fire Groups only with each other (SK4 7.8). */
const vehicleArmament = (env: QueryEnv, id: PieceId): boolean => {
  const p = env.state.pieces[id];
  return !!p && ((p.loc.kind === 'hex' && !!vehicleIfe(env, p)) || !!sw(env, p)?.fixed);
};
const firerLoc = (env: QueryEnv, id: PieceId): LocId => locOf(env.state, pieceOf(env, id))!;
/**
 * The Location a fire part is fired from, which its LOS is traced from (ASLRB A6.1: the firer's own Location, its height
 * included; a SW's or Gun's is its possessor's). The hex itself in the Starter Kit.
 */
export const partLoc = (env: QueryEnv, part: FirePart): LocId => firerLoc(env, part.firer);

/**
 * The units an attack by `side` on Location `loc` affects: "Fire attacks ordinarily affect all units in the target hex"
 * (SK1 3.2). In a Melee, every unit of both sides held in it and the enemy's vehicles ("all friendly and enemy units in
 * the hex must be attacked", SK1 3.8). Otherwise the enemy's units, and the firer's own Infantry still there, as the
 * broken units of both sides left when a Melee ends ("Remove the Melee counter as soon as no unbroken unit remains",
 * SK1 3.8) [EXC: fire from inside the Location (`fromInside`, TPBF: ASLRB A7.21 "vs units in the same Location") attacks
 * only the enemy there].
 */
export function fireTargetsAt(env: QueryEnv, loc: LocId, side: SideId, fromInside = false): Piece[] {
  const enemy = otherSide(env.state, side);
  if (inMelee(env, loc)) return [...personnelAt(env, loc), ...vehiclesAt(env, loc, enemy, true)];
  return [...unitsAt(env, loc, enemy), ...(fromInside ? [] : personnelAt(env, loc, side))];
}
/** Whether a unit fired its own (inherent) FP in this phase: the fire log names it, as it names each SW it fires. */
export const firedOwnFpThisPhase = (env: QueryEnv, unit: PieceId): boolean => Object.values(fireLog(env).pairs).some((ids) => ids.includes(unit));

/** Whether any unit or weapon of `side` has made an IFT attack this phase (the fire log names each piece that fired; a SW is its holder's). */
export const sideFiredThisPhase = (env: QueryEnv, side: SideId): boolean =>
  Object.values(fireLog(env).pairs).some((ids) => ids.some((id) => firingSideOf(env, id) === side));

/** The side a piece fires for: a held weapon's holder's (a captured SW fires for its captor). */
export const firingSideOf = (env: QueryEnv, id: PieceId): SideId | undefined => {
  const p = env.state.pieces[id];
  return p?.loc.kind === 'held' ? (env.state.pieces[p.loc.by]?.side ?? p.side) : p?.side;
};

/** The SW a unit holds that have already fired this phase, in IFT attacks before this one (the fire log is per phase). */
export const swFiredEarlier = (env: QueryEnv, holder: PieceId, now: PieceId[]): number => {
  const fired = new Set(Object.values(fireLog(env).pairs).flat());
  return swHeldBy(env.state, holder).filter((s) => fired.has(s.id) && !now.includes(s.id)).length;
};

/**
 * The SW a unit holds, other than `now`, that it has fired this Player Turn: in an IFT attack this phase (the fire log), or
 * in any attack or To Hit shot (a mortar, a LATW) of the Player Turn, as `swUsed` records. A squad "may fire two SW ... but
 * forfeits its own FP for the current and any remaining fire phases in that Player Turn" (SK1 4.0; ASLRB A7.351 "a squad
 * using two SW/Gun loses its inherent FP until the CCPh"): a SW fired in the MPh and another in the DFPh are two SW used
 * (Q&A to A7.351 & C13.31; to A7.352 & A8.4, a HS that fired its PSK in the MPh may not fire a PF in the DFPh). A SW only
 * marked, as a unit firing again flips all its SW to Final Fire (SK1 3.3.1), has not been used.
 */
/** The SW ids a unit's `swUsed` tag lists (a comma-separated string, as tags are scalars). */
const swUsedBy = (p: Piece | undefined): PieceId[] => (typeof p?.tags[T.swUsed] === 'string' && p.tags[T.swUsed] ? String(p.tags[T.swUsed]).split(',') : []);

export const swUsedEarlier = (env: QueryEnv, holder: PieceId, now: PieceId[]): number => {
  const fired = new Set([...Object.values(fireLog(env).pairs).flat(), ...swUsedBy(env.state.pieces[holder])]);
  return swHeldBy(env.state, holder).filter((s) => !now.includes(s.id) && fired.has(s.id)).length;
};

/**
 * Why a leader cannot direct fire now, whatever the target (SK1 3.2, 4.0), or null if he can:
 * he must be Good Order and unpinned, not have used a SW this phase, and not have directed
 * already this Player Turn (defensive fire may repeat the same firers). Without `firers` the
 * repeat check is skipped, for callers that do not know the group yet.
 */
/** A SW firing again on the ROF it kept (SK1 1.2.4): the weapons alone, every one of them under its kept ROF. */
export const isRofShot = (env: QueryEnv, decl: Pick<FireDeclaration, 'units' | 'sw'>) =>
  decl.units.length === 0 && decl.sw.length > 0 && decl.sw.every((id) => env.state.pieces[id]?.tags[T.rofFired] !== undefined);

/**
 * May this leader direct an attack now? Once per phase, except that he may use his leadership again "to direct ROF
 * and/or Defensive Fire attacks" (SK1 1.2.1, ASLRB A10.7 "Multiple ROF"): a SW's ROF shot (`rofShot`), or SFF/FPF/Final
 * Fire by some or all of the same units and weapons he directed before (Q&A to A7.53). `firers` are the attack's parts:
 * the units firing their own FP and the weapons fired (`decl.units` and `decl.sw`), not the weapons' holders.
 */
export function directorIllegal(env: QueryEnv, leader: PieceId, mode: FireMode, firers?: PieceId[], rofShot = false): string | null {
  const l = env.state.pieces[leader];
  if (!l) return 'No such leader';
  if (isBroken(l) || isPinned(l) || !isGoodOrder(env, l)) return 'Director must be Good Order and unpinned';
  // SK1 4.0: a SMC who uses a SW loses his leadership DRM for that fire phase.
  if (l.tags[T.firedSw]) return 'A leader who used a SW this phase cannot direct fire';
  const prior = fireLog(env).directed[leader];
  const defensiveReuse = mode === 'subsequentFirst' || mode === 'fpf' || mode === 'final';
  if (prior && !rofShot && !(defensiveReuse && (!firers || firers.every((f) => prior.includes(f))))) {
    return 'That leader has already directed an attack this Player Turn';
  }
  return null;
}

export const isSw = (env: QueryEnv, id: PieceId) => !!sw(env, pieceOf(env, id));

/**
 * Is this piece firing again after First Fire (SFF, FPF, or Final Fire under a
 * First Fire marker)? Markers are per piece: a squad marked First Fire does not
 * mark its unfired MG until it uses Subsequent First Fire (which flips both).
 */
export function firingAgain(env: QueryEnv, attack: FireAttackCtx, piece: PieceId): boolean {
  if (attack.mode === 'prep' || attack.mode === 'advancing' || attack.residual) return false;
  // A crew's or HS's weapon in Final Fire is halved with its holder (SK4 3.3.3, `finalFireMarker`). A unit whose weapon
  // use forfeited its own FP wears that use's First Fire (`shownFireMarker`): its own FP now is fire again (Q&A to A7.353 &
  // A8.31: a HS that used its LMG in First Fire "can use its LMG or its inherent FP in Subsequent First Fire").
  const pc = pieceOf(env, piece);
  const m = (attack.mode === 'final' ? finalFireMarker(env, pc) : fireMarker(pc)) ?? shownFireMarker(pc);
  return m === 'first' || m === 'final';
}

/** IFT column for a total FP (rightmost column not exceeding it), null if below the first. */
export function iftColumn(env: QueryEnv, fp: number, shift = 0): number | null {
  const cols = statics(env).tables.iftColumns;
  let idx = -1;
  for (let i = 0; i < cols.length; i++) if (cols[i]! <= fp) idx = i;
  idx -= shift;
  return idx < 0 ? null : cols[idx]!;
}

const severity = (r: IftResult) =>
  r.kind === 'KIA' ? 5 : r.kind === 'K' ? 4 : r.kind === 'NMC' || r.kind === 'MC' ? 3 : r.kind === 'PTC' ? 1 : 0;

/** The Inexperienced MMC among an attack's firers (SK1 5.4: they cower two columns), as an event field when any. */
function cowerInexperienced(env: QueryEnv, attack: FireAttackCtx): { inexperienced?: PieceId[] } {
  const ids = [...new Set(attack.parts.map((p) => p.firer))].filter((id) => mmc(env, pieceOf(env, id)) && env.query('unit.inexperienced', { unit: id }, false));
  return ids.length ? { inexperienced: ids } : {};
}

/**
 * Whether an attack of `fp` at `drm` could inflict at least a NMC, Cowering taken into account (SK1 3.2.1): the best DR is
 * snake eyes, which cowers `cowerShift` columns (0 when a leader directs it or the firers never cower), or a 3 on the full
 * column. Neither is always the worse: an Inexperienced firer's two-column cower, or a cower off the 1 column, can leave
 * the 3 as the only roll that reaches a NMC. It decides whether a broken target goes under DM; the computer opponent
 * asks the same before it fires for DM.
 */
export function couldInflictNmc(env: QueryEnv, fp: number, drm: number, cowerShift: number): boolean {
  const nmcAt = (col: number | null, dr: number) => col !== null && severity(statics(env).tables.ift(col, dr)) >= 3;
  return cowerShift > 0 ? nmcAt(iftColumn(env, fp, cowerShift), 2 + drm) || nmcAt(iftColumn(env, fp), 3 + drm) : nmcAt(iftColumn(env, fp), 2 + drm);
}

/**
 * An explained DRM without its secret contributions (`Contribution.secret`, e.g. an unrevealed
 * fortified building's +1): the DRM the players are shown while the secret part changes nothing.
 */
export function withoutSecrets(res: QueryResult<number>): QueryResult<number> {
  let value = res.value;
  for (const t of res.trace) if (t.secret && !t.suppressedBy) value -= (t.after as number) - (t.before as number);
  return { value, trace: res.trace.filter((t) => !t.secret) };
}

/** What the IFT gives each target at a final DR, each unit's own DRM included (no side effects). */
function iftResults(env: QueryEnv, attack: FireAttackCtx, column: number, baseFinal: number): Record<PieceId, IftResult> {
  const out: Record<PieceId, IftResult> = {};
  for (const u of attack.targets) {
    if (env.state.pieces[u]?.loc.kind === 'eliminated') continue;
    out[u] = statics(env).tables.ift(column, baseFinal + env.query('fire.unitDrm', { attack, unit: u }, 0));
  }
  return out;
}

/**
 * The DRM an attack is resolved and reported with. A secret modifier is applied in full only when
 * it makes a difference: some target would get another IFT result with it than without (or
 * `forced`, for a difference found earlier, such as whether a broken target becomes DM). Otherwise
 * the attack is resolved with the visible DRM, which by construction gives the same results, and
 * nothing in the event tells of the secret.
 */
export function discloseDrm(env: QueryEnv, attack: FireAttackCtx, column: number | null, dieTotal: number, full: QueryResult<number>, forced = false): QueryResult<number> {
  const shown = withoutSecrets(full);
  if (shown.value === full.value) return full;
  if (forced) return full;
  if (column === null) return shown;
  const a = iftResults(env, attack, column, dieTotal + full.value);
  const b = iftResults(env, attack, column, dieTotal + shown.value);
  const differs = Object.keys(a).some((u) => a[u]!.kind !== b[u]!.kind || (a[u]!.n ?? 0) !== (b[u]!.n ?? 0));
  return differs ? full : shown;
}

/** Build the parts/targets for a declaration (no legality checks). */
/**
 * SK1 1.1.1 Woods-Road (ASLRB B13.31): a moving unit that entered its Woods-Road hex along the road is out
 * on the road, with no woods TEM and subject to FFMO, against a firer whose LOS does not cross a green woods
 * symbol in that hex. A Fire Group from several hexes is judged by the LOS kindest to the target (as for
 * Hindrances, the worst among firers): any firer seeing it through the woods leaves it the woods TEM.
 */
export function onWoodsRoad(env: QueryEnv, moving: FireAttackCtx['moving'], firerLocs: LocId[], target: LocId, blind = false): boolean {
  if (!moving?.viaRoadIntoWoodsRoad) return false;
  // A preview before the attack is declared may not trace the LOS (ASLRB A6.11): it takes the unit as out on the road.
  if (blind) return true;
  return !firerLocs.some((h) => !roadPoints(env, target).some((toAt) => !env.query('los.trace', { from: h, to: target, ...(toAt ? { toAt } : {}) }, NO_LOS_DATA).woods?.includes(hexOfLoc(target))));
}

/**
 * The points of a target a firer may trace to against a unit that entered it at the road rate: the centre and, in full
 * ASL, where the hexside crossed meets the road (ASLRB A4.132 b; `'fire.roadPoint'`). The Starter Kit has the centre only.
 */
const roadPoints = (env: QueryEnv, target: LocId): (LosPoint | undefined)[] => {
  const pt = env.query('fire.roadPoint', { target }, null);
  return pt ? [undefined, pt] : [undefined];
};

/**
 * SK4 1.1.1 Orchard-Road (ASLRB B14.6): a moving unit that entered its Orchard-Road hex along the road is subject to
 * FFMO against a firer whose LOS stays on the road in that hex (and, the orchard hindering nowhere else, has no
 * Hindrance). A Fire Group is judged by the LOS kindest to the target, as on a Woods-Road.
 */
export function onOrchardRoad(env: QueryEnv, moving: FireAttackCtx['moving'], firerLocs: LocId[], target: LocId, blind = false): boolean {
  if (!moving?.viaRoadIntoOrchardRoad) return false;
  if (blind) return true;
  return !firerLocs.some((h) => !roadPoints(env, target).some((toAt) => !env.query('los.trace', { from: h, to: target, ...(toAt ? { toAt } : {}) }, NO_LOS_DATA).orchard?.includes(hexOfLoc(target))));
}

/** Out on a road through other terrain, as Open Ground for FFMO: a Woods-Road or an Orchard-Road (SK1/SK4 1.1.1). */
export const onRoadInTheOpen = (env: QueryEnv, moving: FireAttackCtx['moving'], firerLocs: LocId[], target: LocId, blind = false): boolean =>
  onWoodsRoad(env, moving, firerLocs, target, blind) || onOrchardRoad(env, moving, firerLocs, target, blind);

const attackFirerLocs = (env: QueryEnv, attack: FireAttackCtx) => [...new Set(attack.parts.map((p) => partLoc(env, p)))];
const attackOnWoodsRoad = (env: QueryEnv, attack: FireAttackCtx) => onWoodsRoad(env, attack.moving, attackFirerLocs(env, attack), attack.target, !!attack.losBlind);

/** FFNAM (SK1 3.3.1): Defensive First Fire at Infantry not using Assault Movement (nor all pinned there already). */
export const ffnamApplies = (attack: FireAttackCtx) => !!attack.moving && !attack.moving.assault && !attack.moving.vehicle && !attack.moving.pinned && !attack.moving.noFfnamFfmo;
/** FFMO (SK1 3.3.1): the same at a target in Open Ground, or on the road through a Woods-Road or Orchard-Road hex (SK1/SK4 1.1.1). */
export const ffmoApplies = (env: QueryEnv, attack: FireAttackCtx) =>
  !!attack.moving &&
  !attack.moving.vehicle &&
  !attack.moving.pinned &&
  !attack.moving.noFfnamFfmo &&
  attack.hindrance === 0 &&
  (env.query('hex.openGround', { hex: attack.target }, false) || onRoadInTheOpen(env, attack.moving, attackFirerLocs(env, attack), attack.target, !!attack.losBlind));
export function buildAttack(
  env: QueryEnv,
  decl: FireDeclaration,
  mode: FireMode,
  side: SideId,
  moving?: PieceId[],
  movingInfo?: FireAttackCtx['moving'],
): FireAttackCtx {
  const map = statics(env).map;
  const parts: FirePart[] = [];
  const targetHex = hexOfLoc(decl.target);
  for (const id of [...decl.units].sort()) {
    const p = pieceOf(env, id);
    const hex = hexOf(env.state, p)!;
    const d = inherentOf(env, p);
    parts.push({ piece: id, firer: id, kind: 'inherent', hex, range: d?.range ?? 0, dist: map.distance(hex, targetHex) });
  }
  for (const id of [...decl.sw].sort()) {
    const s = pieceOf(env, id);
    const holder = s.loc.kind === 'held' ? s.loc.by : id;
    const hex = hexOf(env.state, s)!;
    parts.push({ piece: id, firer: holder, kind: 'sw', hex, range: weaponRange(env, id), dist: map.distance(hex, targetHex) });
  }
  // Full ASL: the MOL thrown by `decl.mol` (ASLRB A22.611), a part of its own beside the thrower's inherent FP.
  if (decl.mol !== undefined) {
    const hex = hexOf(env.state, pieceOf(env, decl.mol))!;
    parts.push({ piece: decl.mol, firer: decl.mol, kind: 'mol', hex, range: 1, dist: map.distance(hex, targetHex) });
  }
  // Everyone in the target Location (`fireTargetsAt`). Another Location of the same hex is not attacked (ASLRB A2.8).
  // A mover wrecked on its way is no longer a unit: the rest of the moving stack is the target.
  const fromInside = parts.some((p) => partLoc(env, p) === decl.target);
  // A MOL attack predesignating an AFV attacks it with its To Kill DR, not on the IFT (full ASL, ASLRB A22.612).
  const molVsAfv = decl.mol !== undefined ? decl.vsVehicle : undefined;
  const targets = (moving?.filter((id) => env.state.pieces[id]?.tags['wreck'] !== true) ?? fireTargetsAt(env, decl.target, side, fromInside).map((p) => p.id)).filter((id) => id !== molVsAfv);
  // The worst Hindrance among the firing Locations, and how much of it is the target hex's own Smoke (SK1 3.3.1: the
  // target hex's part does not lower Residual FP). On a tie the larger target-hex share is kept, the firer's best case.
  let hindrance = 0;
  let targetHindrance: TargetHindrance | undefined;
  for (const from of new Set(parts.map((p) => partLoc(env, p)))) {
    const los = firerLos(env, from, decl);
    const here = targetHexHindrance(los, targetHex);
    if (los.hindrance > hindrance || (los.hindrance === hindrance && (here?.drm ?? 0) > (targetHindrance?.drm ?? 0))) {
      hindrance = los.hindrance;
      targetHindrance = here;
    }
  }
  const attack: FireAttackCtx = {
    mode,
    side,
    target: decl.target,
    parts,
    ...(directorsOf(decl).length ? { directors: directorsOf(decl) } : {}),
    targets: [...targets].sort(),
    ...(movingInfo ? { moving: movingInfo } : {}),
    hindrance,
    ...(targetHindrance ? { targetHindrance } : {}),
    ...(decl.caChange ? { caChange: decl.caChange } : {}),
    ...(decl.tca !== undefined ? { tca: decl.tca } : {}),
    ...(decl.vca !== undefined ? { vca: decl.vca } : {}),
    ...(decl.snap ? { snap: decl.snap } : {}),
    ...(decl.mgHelpers && Object.keys(decl.mgHelpers).length ? { mgHelpers: decl.mgHelpers } : {}),
    ...(decl.mol !== undefined ? { mol: decl.mol } : {}),
    ...(molVsAfv !== undefined ? { molVsAfv } : {}),
  };
  const seen = env.query('fire.targetsSeen', { attack }, attack.targets);
  return seen.length === attack.targets.length ? attack : { ...attack, targets: seen };
}

/** FP a weapon fires on the IFT: a SW's printed FP, a Gun's (or a vehicle MA's) Infantry Firepower Equivalent (SK4 6.8). */
export function weaponFp(env: QueryEnv, id: PieceId): number {
  const d = weapon(env, pieceOf(env, id));
  if (!d) return vehicleIfe(env, pieceOf(env, id))?.ife ?? 0;
  return d.kind === 'gun' ? (d.ife ?? 0) : d.fp;
}
/** Normal range of a weapon on the IFT: a SW's printed range; IFE has a normal range of 16 hexes (SK4 6.8). */
export function weaponRange(env: QueryEnv, id: PieceId): number {
  const d = weapon(env, pieceOf(env, id));
  if (!d) return vehicleIfe(env, pieceOf(env, id)) ? 16 : 0;
  return d.kind === 'gun' ? 16 : d.range;
}

// The MOL's 4 FP are not in the IFT attack of a MOL attack predesignating an AFV (full ASL, ASLRB A22.612: "using only the
// Small Arms FP"); its part stays in the attack for the thrower's markers and the coloured dr.
const firerFpParts = (a: FireAttackCtx) => a.parts.filter((p) => p.kind !== 'ordnance' && !(p.kind === 'mol' && a.molVsAfv !== undefined));

// An SMC has no inherent FP of its own (SK1 1.2.2): a leader among the firers adds nothing but his direction. A full ASL
// hero has his counter's (`inherentOf`).
const partBaseFp = (env: QueryEnv, part: FirePart) =>
  part.kind === 'mol' ? MOL_FP : part.kind === 'inherent' ? (inherentOf(env, pieceOf(env, part.piece))?.fp ?? 0) : weaponFp(env, part.piece);

/** A MOL's part is never modified: "always added after any modification of FP ... not subject to modification" (ASLRB A22.611). */
const partFp = (env: QueryEnv, a: FireAttackCtx, part: FirePart): QueryResult<number> =>
  part.kind === 'mol' ? { value: MOL_FP, trace: [{ id: 'asl.mol.fp', label: `+${MOL_FP} MOL, after all modification (ASLRB A22.611)` }] } as QueryResult<number> : env.explain('fire.partFp', { attack: a, part }, partBaseFp(env, part));

export const attackFp = (env: QueryEnv, a: FireAttackCtx, exclude: PieceId[] = []) =>
  firerFpParts(a)
    .filter((p) => !exclude.includes(p.piece))
    .reduce((sum, part) => sum + (part.kind === 'mol' ? MOL_FP : env.query('fire.partFp', { attack: a, part }, partBaseFp(env, part))), 0);

/**
 * The IFT column an attack resolved at `column` comes to against the targets it may attack only as Area Fire (`vsConcealed`):
 * its FP worked out again with the Area Fire halving, any column shift it took (cowering) kept. Null below the first column.
 */
export function areaFireColumn(env: QueryEnv, attack: FireAttackCtx, column: number, flag: 'vsConcealed' | 'vsMgLong' = 'vsConcealed'): number | null {
  // Residual FP has no firing parts to recalculate: halve the counter's column (SK4 8.3.2).
  // Full ASL excludes residual from concealment Area Fire before calling this (A12.13 EXC).
  if (attack.residual) return iftColumn(env, column / 2);
  const cols = statics(env).tables.iftColumns;
  const base = iftColumn(env, attackFp(env, attack));
  const shift = base === null ? 0 : Math.max(0, cols.indexOf(base) - cols.indexOf(column));
  return iftColumn(env, attackFp(env, { ...attack, [flag]: true }), shift);
}

/** What changed the firers' FP (½ Advancing Fire, +1 Assault Fire, x2 Point Blank Fire ...), one note per kind, for the log. */
export function fpNotes(env: QueryEnv, a: FireAttackCtx): DrmNote[] {
  const out: DrmNote[] = [];
  for (const part of firerFpParts(a)) {
    for (const n of partNotes(env, a, part, partFp(env, a, part))) {
      if (!out.some((o) => o.id === n.id && o.label === n.label)) out.push(n);
    }
  }
  return out;
}

/**
 * A part's FP notes: its modifiers, and, for an Opportunity Firer in the AFPh, why it is not halved (full ASL, ASLRB A7.24,
 * A7.25: the line the halving would have taken). Never in the Starter Kit, which has no Opportunity Fire.
 */
function partNotes(env: QueryEnv, a: FireAttackCtx, part: FirePart, res: QueryResult<number>): DrmNote[] {
  const notes = drmNotes(res);
  if (a.mode !== 'advancing' || !opportunityFirer(env, part.piece) || (part.kind === 'sw' && (isFt(env, part.piece) || isDc(env, part.piece)))) return notes;
  return [{ id: 'asl.opp.fullFp', label: 'Opportunity Fire: full FP (A7.25)' }, ...notes];
}

/** One firing part's share of an attack's FP: its printed FP, the FP it adds, and the modifiers it took. */
export interface FpPart {
  piece: PieceId;
  base: number;
  fp: number;
  explain: DrmNote[];
}

/** Each part's FP and what changed it (½ long range, +1 Assault Fire ...), for the log of a Fire Group. */
export function fpBreakdown(env: QueryEnv, a: FireAttackCtx): FpPart[] {
  return firerFpParts(a).map((part) => {
    const base = partBaseFp(env, part);
    const res = partFp(env, a, part);
    return { piece: part.piece, base, fp: res.value, explain: partNotes(env, a, part, res) };
  });
}

/** The `fpParts` of a Fire Group's attack event: only with two or more parts adding FP (a leader among the firers adds none). */
function fgBreakdown(env: QueryEnv, a: FireAttackCtx): { fpParts?: FpPart[] } {
  const parts = fpBreakdown(env, a).filter((p) => p.base !== 0 || p.fp !== 0);
  return parts.length > 1 ? { fpParts: parts } : {};
}

/** Leadership DRM of the directing leaders: that of the lowest quality one (SK1 3.2), or null if undirected. */
export function directionDrm(env: QueryEnv, a: FireAttackCtx): number | null {
  // The FG gets the least favourable DRM a director gives any of its firing units.
  const drms = (a.directors ?? []).flatMap((id) => {
    const l = pieceOf(env, id);
    const d = smc(env, l);
    return d ? a.parts.map((p) => env.query('unit.leadership', { unit: l.id, for: p.firer }, d.leadership)) : [];
  });
  return drms.length ? Math.max(...drms) : null;
}

const isFt = (env: QueryEnv, id: PieceId) => sw(env, pieceOf(env, id))?.type === 'FT';
export const isDc = (env: QueryEnv, id: PieceId) => sw(env, pieceOf(env, id))?.type === 'DC';

/**
 * Fire Group contiguity (a leader alone cannot be a link): each firing Location ADJACENT to another (SK1 3.2 "adjacent
 * hexes"; ASLRB A7.5 "a Location ADJACENT to another participating unit"). In the Starter Kit a hex is one Location
 * and 'loc.adjacent' its neighbours, so this is the hex rule; in full ASL a level-1 unit and a ground unit next door
 * are not ADJACENT (B23.25) and cannot combine. `firers` are the firing units (a SW counts as its holder).
 */
export function fireGroupContiguous(env: QueryEnv, firers: Iterable<PieceId>): boolean {
  const pieces = [...firers].map((id) => {
    const p = pieceOf(env, id);
    return p.loc.kind === 'held' ? pieceOf(env, p.loc.by) : p;
  });
  const locs = pieces.map((p) => locOf(env.state, p));
  // A firer with no Location on the map (waiting offboard, SK4 3.3) is next to no hex of the group.
  if (locs.some((l) => !l)) return false;
  const groupLocs = [...new Set(locs as LocId[])];
  if (groupLocs.length <= 1) return true;
  // A leader alone is no link (ASLRB A7.5) "unless he is Heroic or firing a SW": a full ASL hero, who has inherent FP.
  const linkLocs = new Set(pieces.filter((p) => inherentOf(env, p)).map((p) => locOf(env.state, p)!));
  const seen = new Set<LocId>([groupLocs[0]!]);
  const stack = [groupLocs[0]!];
  while (stack.length) {
    const h = stack.pop()!;
    for (const n of adjacentLocs(env, h)) {
      if (groupLocs.includes(n) && !seen.has(n) && (linkLocs.has(n) || linkLocs.has(h))) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen.size === groupLocs.length;
}
/** An Anti-Tank Rifle on the IFT (SK4 4.4.4): 1 FP, no long range, no Residual FP. */
const isAtr = (env: QueryEnv, id: PieceId) => sw(env, pieceOf(env, id))?.type === 'ATR';
/** A machine gun, or a Gun firing its IFE "as if the weapon were a MG" (SK4 6.8). */
const isMg = (env: QueryEnv, id: PieceId) => {
  const d = weapon(env, pieceOf(env, id));
  if (!d) return !!vehicleIfe(env, pieceOf(env, id));
  if (d.kind === 'gun') return true;
  // Infantry MGs and a vehicle's BMG/CMG/AAMG/RMG (SK3) alike.
  return d.type === 'LMG' || d.type === 'MMG' || d.type === 'HMG' || d.type === 'BMG' || d.type === 'CMG' || d.type === 'AAMG' || d.type === 'RMG';
};

/**
 * A SW MG (SK4 4.1 "SW MG"): a LMG, MMG or HMG counter possessed by Infantry; never a vehicle's MG (its `fixed` mount), a
 * Gun's IFE or a squad's inherent LMG.
 */
export const isSwMg = (env: QueryEnv, id: PieceId): boolean => {
  const p = env.state.pieces[id];
  const d = p ? weapon(env, p) : undefined;
  return !!p && p.loc.kind === 'held' && d?.kind === 'sw' && !d.fixed && (d.type === 'LMG' || d.type === 'MMG' || d.type === 'HMG');
};

/** Beyond this range a SW MG fires only when a leader directs it (SK1/SK4 4.1; ASLRB A9.4). */
export const MG_DIRECTION_RANGE = 16;

/**
 * The targets a SW MG part of `attack` beyond 16 hexes attacks as Area Fire: "halved as Area Fire vs unbroken Infantry (in
 * addition to the effects of firing at long range)" (SK1/SK4 4.1; ASLRB A9.4 "treat those Infantry as concealed unless they
 * are broken/berserk/overstacked"). A unit already attacked as Area Fire for its concealment is not halved twice (A9.4: it is
 * concealed either way). None for Residual FP, ordnance, or an attack without such a MG.
 */
export function mgLongTargets(env: QueryEnv, attack: FireAttackCtx): PieceId[] {
  if (attack.residual || attack.ordnance || attack.vsConcealed || attack.vsMgLong || attack.mine) return [];
  if (!attack.parts.some((p) => p.kind === 'sw' && p.dist > MG_DIRECTION_RANGE && isSwMg(env, p.piece))) return [];
  const concealed = new Set(env.query('fire.areaTargets', { attack }, [] as PieceId[]));
  return attack.targets.filter((u) => {
    const p = env.state.pieces[u];
    return !!p && !concealed.has(u) && (!!mmc(env, p) || !!smc(env, p)) && !isBroken(p) && !env.query('fire.mgLongFull', { attack, unit: u }, false);
  });
}

export const fireModule: RuleModule = {
  id: 'sk1.fire',
  ref: 'SK1 3.2, 3.2.1, 3.3.1, 3.4, 3.5, 4.0-4.2',
  summary: 'Fire attacks: FP modifiers, DRMs, cowering, IFT results, ROF, breakdown, Residual FP and FPF.',
  requires: ['sk1.status', 'sk1.terrain', 'sk1.morale'],
  install(r) {
    r.event<{ log: FireLog | null }>({
      type: 'sk1.fireLog',
      apply(d, p) {
        if (p.log) d.ext[FIRE_LOG] = p.log;
        else delete d.ext[FIRE_LOG];
      },
    });
    r.event<{
      attack: { mode: FireMode; target: HexId; parts: PieceId[]; directors?: PieceId[] };
      /** The hexes fired from (so the LOS can be shown again later, whoever has moved since). */
      from?: HexId[];
      fp: number;
      column: number | null;
      dr: [number, number];
      drm: number;
      cowered: boolean;
      /** When it cowered: the columns shifted (SK1 3.2), and the Inexperienced MMC firers behind a two-column shift (5.4). */
      /** A Fire Group's FP unit by unit: each part's printed FP, what it fires at, and what changed it (SK1 3.2, 3.5). */
      fpParts?: FpPart[];
      cowerShift?: number;
      inexperienced?: PieceId[];
      explain: { label?: string; id: string }[];
    }>({ type: 'sk1.fire.attack', apply() {} });
    /** A declared attack (or part of one) whose LOS turned out blocked: the firers have still fired. */
    r.event<{
      attack: { mode: FireMode; target: HexId; parts: PieceId[]; directors?: PieceId[] };
      from: HexId[];
      blockedBy: string[];
      /** When nothing in the attack had LOS, the DR still made for breakdown and ROF (ASLRB A6.11). */
      dr?: [number, number];
      cowered?: boolean;
      /** The LOS exists but is obstructed, so a FT made no Long Range attack along it (ASLRB A22.32). */
      obstructed?: true;
    }>({ type: 'sk1.fire.noLos', apply() {} });
    /**
     * An attack whose DR was not made, since on what the firer may know it could yield no game result other than a SAN
     * (full ASL, ASLRB A14.1): the firers have fired (markers, Residual FP), and nothing in the Location was affected. Its
     * FP, column and DRM are those the firer is shown.
     */
    r.event<{
      attack: { mode: FireMode; target: HexId; parts: PieceId[]; directors?: PieceId[] };
      from: HexId[];
      fp: number;
      column: number | null;
      drm: number;
      explain: { label?: string; id: string }[];
    }>({ type: 'sk1.fire.noDr', apply() {} });
    // `drm` and `explain`: the unit's own modifiers to the attack's final DR (e.g. -1 vs a FT possessor).
    // `critical`: a Critical Hit destroyed this Gun crew outright (SK4 6.1), whatever the IFT DR.
    r.event<{ unit: PieceId; result: IftResult; finalDr: number; drm?: number; explain?: DrmNote[]; critical?: boolean }>({ type: 'sk1.fire.result', apply() {} });
    /** Broken targets placed under DM because the attack could have inflicted a NMC (SK1 3.2.1), whatever it rolled. */
    r.event<{ units: PieceId[] }>({ type: 'sk1.fire.dm', apply() {} });
    // An attack on a "?" names the units under it (its Area Fire targets): the firer sees the attack, the "?" in their place.
    r.redact({ id: 'sk1.fire.redact', events: ['sk1.fire.attack', 'sk1.fire.noDr', 'sk1.fire.dm'], redactEvent: redactUnitLists });
    /**
     * Rate of Fire outcome for every SW with a ROF in the attack (SK1 1.2.4): kept when the colored dr
     * is within the ROF, otherwise lost and the reason why. A SW that kept ROF stays unmarked and may fire again.
     */
    r.event<{ colored: number; kept: { sw: PieceId; rof: number }[]; lost: { sw: PieceId; rof: number; why: RofLoss }[] }>({
      type: 'sk1.fire.rof',
      apply() {},
    });

    // ---------------------------------------------------------------- FP modifiers
    r.contribute({
      id: 'sk1.fp.pbf',
      query: 'fire.partFp',
      layer: 200,
      ref: 'SK1 3.2',
      label: 'x2 Point Blank Fire',
      when: ({ part, attack }, env) =>
        part.dist === 1 && !(part.kind === 'sw' && (isFt(env, part.piece) || isDc(env, part.piece))) && !attack.residual,
      apply: (v) => v * 2,
    });
    r.contribute({
      id: 'sk1.fp.long-range',
      query: 'fire.partFp',
      layer: 200,
      ref: 'SK1 3.2',
      label: ({ part }, env) => env.query('fire.longRangeLabel', { part }, '½ long range (Area Fire)'),
      when: ({ part }) => part.dist > part.range,
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'sk1.fp.pinned',
      query: 'fire.partFp',
      layer: 200,
      ref: 'SK1 3.2.1',
      label: '½ pinned',
      // A MG fired by two SMC is fired by both: either pinned halves it (SK1 3.2.1 with 4.1).
      when: ({ part, attack }, env) => isPinned(pieceOf(env, part.firer)) || (part.kind === 'sw' && !!attack.mgHelpers?.[part.piece] && isPinned(pieceOf(env, attack.mgHelpers[part.piece]!))),
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'sk1.fp.advancing',
      query: 'fire.partFp',
      layer: 200,
      ref: 'SK1 3.5',
      label: '½ Advancing Fire',
      // Not for an Opportunity Firer (ASLRB A7.24, A7.25, A3.5), judged weapon by weapon in a Fire Group (A7.24 "the ... FP
      // of an attacking unit").
      when: ({ part, attack }, env) => attack.mode === 'advancing' && !(part.kind === 'sw' && (isFt(env, part.piece) || isDc(env, part.piece))) && !opportunityFirer(env, part.piece),
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'sk1.fp.subsequent',
      query: 'fire.partFp',
      layer: 200,
      ref: 'SK1 3.3.1, 3.4',
      label: ({ attack }) => (attack.mode === 'fpf' ? '½ FPF' : attack.mode === 'subsequentFirst' ? '½ Subsequent First Fire' : '½ Final Fire after First Fire'),
      when: ({ attack, part }, env) => firingAgain(env, attack, part.piece),
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'sk1.fp.smc-mg-area',
      query: 'fire.partFp',
      layer: 200,
      ref: 'SK1 4.1',
      label: '½ lone SMC firing MG',
      // Two SMC stacked together fire one MG at full FP: the second one named as its helper, who fires it too.
      when: ({ part, attack }, env) => part.kind === 'sw' && isMg(env, part.piece) && !!smc(env, pieceOf(env, part.firer)) && !attack.mgHelpers?.[part.piece],
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'sk1.fp.mg-long-area',
      query: 'fire.partFp',
      layer: 250,
      ref: 'SK1 4.1; ASLRB A9.4',
      label: '½ Area Fire (MG beyond 16 hexes vs Infantry)',
      when: ({ attack }) => !!attack.vsMgLong,
      apply: (v) => v / 2,
    });
    r.contribute({
      id: 'sk1.fp.assault-fire',
      query: 'fire.partFp',
      layer: 300,
      ref: 'SK1 3.5',
      label: '+1 Assault Fire',
      when: ({ part, attack }, env) =>
        attack.mode === 'advancing' &&
        part.kind === 'inherent' &&
        part.dist <= part.range &&
        // "The Assault Fire bonus is not applicable to Opportunity Fire" (ASLRB A7.36).
        !opportunityFirer(env, part.piece) &&
        mmc(env, pieceOf(env, part.piece))?.kind === 'squad' &&
        env.query('unit.assaultFire', { unit: part.piece }, false),
      apply: (v) => Math.ceil(v + 1),
    });
    r.contribute({
      id: 'sk1.assault-fire.counter',
      query: 'unit.assaultFire',
      layer: 0,
      apply: (_v, { unit }, env) => !!mmc(env, pieceOf(env, unit))?.assaultFire,
    });

    // ---------------------------------------------------------------- DRMs
    r.contribute({
      id: 'sk1.drm.tem',
      query: 'fire.drm',
      ref: 'SK1 1.1.1',
      label: ({ attack }, env) => {
        // A rule that changes the hex's own TEM is named with it: a Light jungle hex an SSR gives Dense jungle TEM reads
        // "+2 TEM (Light Jungle; Dense Jungle TEM (SSR))", not "+2 TEM (Light Jungle)". Hidden modifiers stay out.
        const { value, trace } = env.explain('hex.tem', { hex: attack.target }, 0);
        const why = trace.filter((t) => t.label && !t.secret && !t.suppressedBy && t.before !== t.after).map((t) => t.label);
        return `+${value} TEM (${[terrainOf(env, attack.target).name, ...why].join('; ')})`;
      },
      when: ({ attack }, env) => !attack.parts.some((p) => p.kind === 'sw' && isFt(env, p.piece)),
      apply: (v, { attack }, env) => v + env.query('hex.tem', { hex: attack.target }, 0),
    });
    // The LOS Hindrance outside the target hex (intervening hexes, and the firer's own Smoke) and the target hex's own
    // Smoke are two DRMs: only the first is a condition outside the target hex that lowers Residual FP (SK1 3.3.1,
    // ASLRB A8.26). Together they are the whole Hindrance DRM (SK1 3.2, 3.3).
    r.contribute({
      id: 'sk1.drm.hindrance',
      query: 'fire.drm',
      ref: 'SK1 3.2',
      label: ({ attack }) => `+${splitHindrance(attack.hindrance, attack.targetHindrance).outside} LOS Hindrance`,
      when: ({ attack }) => splitHindrance(attack.hindrance, attack.targetHindrance).outside > 0,
      apply: (v, { attack }) => v + splitHindrance(attack.hindrance, attack.targetHindrance).outside,
    });
    r.contribute({
      id: 'sk1.drm.target-smoke',
      query: 'fire.drm',
      ref: 'SK1 3.3',
      label: ({ attack }) => `+${splitHindrance(attack.hindrance, attack.targetHindrance).target} ${attack.targetHindrance?.names.join(', ') ?? 'Smoke'} (target hex)`,
      when: ({ attack }) => splitHindrance(attack.hindrance, attack.targetHindrance).target > 0,
      apply: (v, { attack }) => v + splitHindrance(attack.hindrance, attack.targetHindrance).target,
    });
    r.contribute({
      id: 'sk1.drm.leadership',
      query: 'fire.drm',
      ref: 'SK1 3.2',
      label: ({ attack }, env) => `${directionDrm(env, attack)! > 0 ? '+' : ''}${directionDrm(env, attack)} leadership`,
      when: ({ attack }, env) => directionDrm(env, attack) !== null && !attack.parts.some((p) => p.kind === 'sw' && isFt(env, p.piece)),
      apply: (v, { attack }, env) => v + directionDrm(env, attack)!,
    });
    r.contribute({
      id: 'sk1.drm.cx',
      query: 'fire.drm',
      ref: 'SK1 3.3',
      label: '+1 CX firer',
      when: ({ attack }, env) =>
        attack.parts.some((p) => isCx(pieceOf(env, p.firer))) || !!attack.directors?.some((d) => isCx(pieceOf(env, d))),
      apply: (v) => v + 1,
    });
    r.contribute({
      id: 'sk1.drm.ffnam',
      query: 'fire.drm',
      ref: 'SK1 3.3.1',
      label: '-1 FFNAM',
      when: ({ attack }) => ffnamApplies(attack),
      apply: (v) => v - 1,
    });
    r.contribute({
      id: 'sk1.drm.ffmo',
      query: 'fire.drm',
      ref: 'SK1 3.3.1',
      label: '-1 FFMO',
      when: ({ attack }, env) => ffmoApplies(env, attack),
      apply: (v) => v - 1,
    });
    // A target pinned by earlier Defensive First Fire there "is not subject to any further FFNAM or FFMO while
    // pinned" (SK1 3.3.1, ASLRB A7.83), though the rest of the stack still is: it gets back what the attack took.
    r.contribute({
      id: 'sk1.drm.pinned-mover',
      query: 'fire.unitDrm',
      ref: 'SK1 3.3.1',
      label: 'pinned: no FFNAM/FFMO',
      when: ({ attack, unit }, env) => !!attack.moving && isPinned(pieceOf(env, unit)) && !isBroken(pieceOf(env, unit)),
      apply: (v, { attack }, env) => v + Number(ffnamApplies(attack)) + Number(ffmoApplies(env, attack)),
    });
    // "A unit using Assault Movement which breaks is no longer using Assault Movement and is subject to the -1 FFNAM DRM for
    // the remainder of its MPh" (SK1 3.3.1; SK4 3.3.3; ASLRB A4.61, A8.14): while a stackmate still Assault Moves the attack
    // takes no FFNAM, so the broken unit takes it on its own (as a unit whose Wire Exit dr voided it, `asl/wire.ts`).
    r.contribute({
      id: 'sk1.drm.broken-assault',
      query: 'fire.unitDrm',
      ref: 'SK1 3.3.1, SK4 3.3.3',
      label: '-1 FFNAM (broken: no longer Assault Moving)',
      when: ({ attack, unit }, env) =>
        !!attack.moving &&
        attack.moving.assault &&
        !attack.moving.vehicle &&
        !attack.moving.pinned &&
        !attack.moving.noFfnamFfmo &&
        !attack.moving.hazardous &&
        isBroken(pieceOf(env, unit)) &&
        !moveState(env)?.assaultVoided?.includes(unit),
      apply: (v) => v - 1,
    });
    r.contribute({
      id: 'sk1.drm.woods-road',
      query: 'fire.drm',
      ref: 'SK1 1.1.1',
      label: 'no Woods TEM: moving along Woods-Road',
      when: ({ attack }, env) => attackOnWoodsRoad(env, attack),
      apply: (v, { attack }, env) => v - env.query('hex.tem', { hex: attack.target }, 0),
    });
    r.contribute({
      id: 'sk1.drm.vs-ft',
      query: 'fire.unitDrm',
      ref: 'SK1 4.2',
      label: '-1 vs FT possessor',
      apply: (v, { unit }, env) =>
        v - swHeldBy(env.state, unit).filter((s) => sw(env, s)?.type === 'FT').length,
    });

    // ---------------------------------------------------------------- cowering & breakdown
    r.contribute({
      id: 'sk1.cower.base',
      query: 'fire.cowerShift',
      layer: 0,
      ref: 'SK1 3.2',
      apply(_v, { attack }, env) {
        if (attack.residual || attack.directors?.length) return 0;
        const mmcFiring = attack.parts.filter((p) => mmc(env, pieceOf(env, p.firer)));
        if (mmcFiring.length === 0) return 0;
        const inexp = mmcFiring.some((p) => env.query('unit.inexperienced', { unit: p.firer }, false));
        return inexp ? 2 : 1;
      },
    });
    r.contribute({
      id: 'sk1.breakdown.base',
      query: 'fire.breakdown',
      layer: 0,
      apply(_v, { sw: id, attack }, env) {
        const part = attack.parts.find((p) => p.piece === id)!;
        return env.query('sw.breakdown', { sw: id, user: part.firer }, null);
      },
    });
    r.contribute({
      id: 'sk1.breakdown.subsequent',
      query: 'fire.breakdown',
      ref: 'SK1 3.3.1, 4.1',
      label: 'B# -2 firing again after First Fire',
      when: ({ attack, sw: id }, env) => isMg(env, id) && firingAgain(env, attack, id),
      apply: (v) => (v === null ? v : v - 2),
    });
    r.contribute({
      id: 'sk1.breakdown.ft-non-elite',
      query: 'fire.breakdown',
      ref: 'SK1 4.2, 4.3',
      label: 'X# -2 non-elite user',
      when: ({ attack, sw: id }, env) => {
        if (!(isFt(env, id) || isDc(env, id))) return false;
        const part = attack.parts.find((p) => p.piece === id)!;
        const m = mmc(env, pieceOf(env, part.firer));
        return !!m && m.quality !== 'E';
      },
      apply: (v) => (v === null ? v : v - 2),
    });

    // ---------------------------------------------------------------- legality
    r.contribute({
      id: 'sk1.fire.legal.basic',
      query: 'fire.illegal',
      layer: 0,
      apply: (v, { decl, mode, side, moving }, env) => v ?? basicIllegal(env, decl, mode, side, !!moving, moving),
    });
    // A unit that may take no action (`unit.actionIllegal`) neither fires, nor fires its SW, nor directs.
    r.contribute({
      id: 'sk1.fire.legal.action',
      query: 'fire.illegal',
      layer: 0,
      apply: (v, { decl }, env) =>
        v ??
        actionIllegal(env, [
          ...decl.units,
          ...decl.sw.map((id) => env.state.pieces[id]?.loc).flatMap((l) => (l?.kind === 'held' ? [l.by] : [])),
          ...directorsOf(decl),
        ]),
    });

    // ---------------------------------------------------------------- resolution
    r.procedure<ResolveFireFn>(FP.resolve, () => (ctx, decl, mode, opts) => resolveFire(ctx, decl, mode, opts));

    // Fire log is per phase.
    r.on<{ phase: string }>({
      id: 'sk1.fire.clear-log',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (!ctx.state.ext[FIRE_LOG]) return;
        const log = fireLog(ctx);
        // Same-hex FG pairs reset every phase; leader direction lasts the Player Turn.
        const keep = ev.payload.phase !== 'CCPh' && Object.keys(log.directed).length > 0;
        ctx.emit('sk1.fireLog', { log: keep ? { pairs: {}, directed: log.directed } : null });
      },
    });
  },
};

// --------------------------------------------------------------------------------------

/**
 * Why a leader may not use a SW now because he has directed fire, or null (SK1 4.0: "A SMC may use one SW, but he loses
 * any leadership DRM he may have otherwise exerted during that fire phase"; ASLRB A9.12 the same for "a SW-MG/any-other-SW").
 * A DRM already applied to a roll cannot be taken back, so within one phase a leader who has directed may not then use a
 * SW, as one who has used a SW may not direct (`directorIllegal`). Directing marks the leader with that phase's Fire
 * counter (ASLRB A7.531); his own SW never marks him until the PFPh ends (SK1 3.2.2), so his marker tells it:
 * - PFPh, MPh (Defensive First Fire, SFF, FPF), AFPh: any marker on him was earned by directing in this phase, or (a Prep
 *   Fire marker in the AFPh) in the PFPh, after which only units that did not fire in the PFPh may fire (SK1 3.5, ASLRB A3.5).
 * - DFPh: a First Fire marker comes from the MPh, a different phase, so this rule does not bar his SW; it fires under his
 *   marker instead (Final Fire at an adjacent hex only, SK4 3.3.3, `finalFireMarker`), and directing Final Fire marks him
 *   Final Fire, which bars it there.
 */
export function leaderSwBar(env: QueryEnv, holder: Piece, mode: FireMode): string | null {
  if (!smc(env, holder) || mode === 'final') return null;
  const m = fireMarker(holder);
  // An Opportunity Firer's Bounding Fire counter is no fire of his yet (ASLRB A7.25).
  if (!m || m === 'opp') return null;
  // Full ASL: a SMC with inherent FP (a hero, ASLRB A15.2) may wear the marker for his own fire, not for directing; the hero
  // rules judge his SW use (A15.23). No Starter Kit SMC has inherent FP.
  if (inherentOf(env, holder)) {
    if (mode === 'advancing' && m === 'prep') return 'A unit marked Prep Fire fires no more in the AFPh (SK1 3.5)';
    if (firedOwnFpThisPhase(env, holder.id)) return null;
  }
  if (mode === 'advancing' && m === 'prep') return 'A leader marked Prep Fire (he directed in the PFPh) cannot fire a SW in the AFPh (SK1 3.5)';
  return 'A leader who directed fire this phase cannot use a SW in it (SK1 4.0)';
}

/**
 * Why SMC `helper` may not fire `mg` together with the SMC holding it, or null: "two SMC stacked together may fire any one MG
 * at full FP" (SK1/SK4 4.1; ASLRB A9.12). The MG is held by a SMC; the helper is another friendly SMC of its Location, not
 * broken, who has used no SW this phase (SK1 4.0 "A SMC may use one SW") and has not directed in it (`leaderSwBar`).
 */
export function mgHelperIllegal(env: QueryEnv, mg: PieceId, helper: PieceId, mode: FireMode, side: SideId): string | null {
  const g = env.state.pieces[mg];
  const h = env.state.pieces[helper];
  if (!g || g.loc.kind !== 'held' || !isMg(env, mg)) return `${mg} is not a MG anyone holds`;
  const holder = pieceOf(env, g.loc.by);
  if (!smc(env, holder)) return `${mg} is not held by a SMC: only a SMC's MG is fired by two SMC (SK1 4.1)`;
  if (!h || h.side !== side || !smc(env, h) || h.id === holder.id) return `${helper} is not another friendly SMC`;
  if (locOf(env.state, h) !== locOf(env.state, holder)) return `${helper} is not stacked with ${holder.id} (SK1 4.1)`;
  if (isBroken(h) || !isGoodOrder(env, h)) return `${helper} is not in Good Order`;
  if (h.tags[T.mgHelped] || h.tags[T.swDestroyed] !== undefined || swHeldBy(env.state, h.id).some((w) => firedMarker(w) || w.tags[T.rofFired] !== undefined)) return `${helper} has already used a SW this phase (SK1 4.0)`;
  const bar = leaderSwBar(env, h, mode);
  if (bar) return bar;
  return null;
}

/** Why a SW with a ROF did not keep it this attack. */
export type RofLoss = 'exceeded' | 'cowered' | 'pinned' | 'fpf' | 'afph' | 'final' | 'firstFired';

/**
 * The pieces a defensive attack flips to Final Fire because they fire again (SK1 3.3.1, 3.4; ASLRB A8.3, A8.4): a unit
 * firing again flips "with all its SW, whether or not they all fired". In Subsequent First Fire and FPF a part fires again
 * if its firer or its weapon is already marked; in the DFPh only the piece firing is judged (SK1 3.4 "units/MG ... marked
 * with a First Fire counter may also fire again"), so a holder marked First Fire whose unmarked MG alone fires (one that
 * maintained ROF in the MPh) has not fired again, and a unit already marked Final there has nothing to flip.
 */
export function refiring(env: QueryEnv, attack: FireAttackCtx, mode: FireMode): Set<PieceId> {
  const flipped = new Set<PieceId>();
  if (mode !== 'subsequentFirst' && mode !== 'fpf' && mode !== 'final') return flipped;
  // `shownFireMarker`: a HS whose weapon use forfeited its own FP wears that First Fire (see `firingAgain`).
  const marker = (id: PieceId) => (env.state.pieces[id] ? shownFireMarker(env.state.pieces[id]!) : undefined);
  const flips = (id: PieceId) => (mode === 'final' ? marker(id) === 'first' : marker(id) === 'first' || marker(id) === 'final');
  for (const p of attack.parts) {
    const again = mode === 'final' ? flips(p.kind === 'inherent' ? p.firer : p.piece) : flips(p.firer) || flips(p.piece);
    if (!again) continue;
    flipped.add(p.firer);
    for (const s of swHeldBy(env.state, p.firer)) flipped.add(s.id);
  }
  return flipped;
}

/**
 * Whether a multiple-ROF weapon's ROF ends with this attack because it, or the Infantry manning it, wears a Final Fire
 * counter once the attack's firers are marked: SK4 1.2.4.1 "until ... the Weapon or its manning Infantry is marked with a
 * Final Fire counter (e.g., uses Subsequent First Fire)". This applies to Defensive First Fire (SFF, FPF). In the DFPh,
 * where every shot places a Final Fire counter, an unmarked MG keeps Multiple ROF as it does in the PFPh, even as its
 * squad's counter changes (`fire.finalEndsRof` false there; SK1 1.2.4; ASLRB A8.41, A9.2), and so in full ASL throughout.
 * A weapon itself marked First Fire, though, flips to Final Fire on its one DFPh shot and keeps no ROF (A8.41), in both
 * games. Shared with `markFirers` so the ROF reported and the counters placed agree.
 */
export function rofEndedByFinal(env: QueryEnv, attack: FireAttackCtx, mode: FireMode, part: FirePart, flipped = refiring(env, attack, mode)): boolean {
  if (part.kind === 'inherent') return false;
  // A weapon itself marked First Fire flips to Final Fire on its DFPh shot and keeps no ROF (ASLRB A8.41), in either game.
  if (mode === 'final' && env.state.pieces[part.piece] !== undefined && fireMarker(env.state.pieces[part.piece]!) === 'first') return true;
  if (!env.query('fire.finalEndsRof', { mode }, mode !== 'final')) return false;
  const final = (id: PieceId) => flipped.has(id) || (env.state.pieces[id] !== undefined && fireMarker(env.state.pieces[id]!) === 'final');
  return final(part.piece) || final(part.firer);
}

/**
 * Why a Location may not be fired at because only the firer's own units are there, or null. "A unit/weapon may purposely
 * attack a friendly unit(s) only if specifically allowed to by the rules governing a particular circumstance (e.g.,
 * Prisoners, Melee, OBA, Area Target Type vs enemy units)" (ASLRB A7.4; the Starter Kit is silent and only lets fire into a
 * Melee hex, SK1 3.8): so a Location holding a friendly unit is a target only while it also holds an enemy unit the firing
 * side may fire at (a "?" stack counts, a hidden unit does not, and an unpossessed enemy weapon is no unit).
 */
export function friendlyOnlyTarget(env: QueryEnv, target: LocId, side: SideId): string | null {
  if (!locExists(env, target)) return null;
  if (unitsAt(env, target, side).length === 0) return null;
  if (unitsAt(env, target, otherSide(env.state, side)).some((p) => isFireTargetFor(env, p, side))) return null;
  return 'Only your own units are there: a unit may not fire on friendly units (ASLRB A7.4)';
}

function basicIllegal(env: QueryEnv, decl: FireDeclaration, mode: FireMode, side: SideId, moving = false, movingUnits?: PieceId[]): string | null {
  const map = statics(env).map;
  // A Thrown DC is judged whole by its own rules (full ASL, ASLRB A23.6); the Starter Kit has none.
  if (decl.dcThrow !== undefined) return env.query('fire.dcThrowIllegal', { decl, mode, side, ...(movingUnits ? { moving: movingUnits } : {}) }, 'No Thrown DC in the Starter Kit: a DC is only Placed (SK1/SK4 4.3)');
  if (decl.mol !== undefined) {
    const why = env.query('fire.molIllegal', { decl, mode, side, ...(movingUnits ? { moving: movingUnits } : {}) }, 'No Molotov Cocktails in the Starter Kit (ASLRB A22.61: by special rule only)');
    if (why) return why;
  }
  if (decl.units.length + decl.sw.length === 0 && decl.mol === undefined) return 'No firers';
  // A Location the firer cannot rule out may be fired at though it may not be there (full ASL: a possible hidden pillbox,
  // ASLRB B30.7 and its Q&A); never in the Starter Kit.
  if (!locExists(env, decl.target) && !env.query('fire.unseenTarget', { target: decl.target, side }, false)) return 'Unknown target hex';
  if (decl.fireLane?.length) {
    const why = env.query('fire.laneIllegal', { decl, mode, side }, 'No Fire Lanes in the Starter Kit (ASLRB A9.22)');
    if (why) return why;
  }
  if (decl.spray !== undefined) {
    const why = env.query('fire.sprayIllegal', { decl, mode, side, ...(movingUnits ? { moving: movingUnits } : {}) }, 'No Spraying Fire in the Starter Kit: a unit attacks one target (SK1 3.2; the Range underline is ignored, SK1 1.2.2)');
    if (why) return why;
  }
  // A Snap Shot only where a rule offers one (full ASL, ASLRB A8.15): the hexside the moving stack just crossed.
  if (decl.snap) {
    const side = env.query('fire.snapSide', { target: decl.target }, null);
    if (!side) return 'No Snap Shot here: the moving stack has crossed no hexside into this hex on its latest MF (ASLRB A8.15)';
    if ([...side].sort().join('|') !== [...decl.snap].sort().join('|')) return 'A Snap Shot is traced to the hexside the stack crossed (ASLRB A8.15)';
  }
  const targetHex = hexOfLoc(decl.target);
  const firers = new Set<PieceId>();
  for (const id of decl.units) {
    const p = env.state.pieces[id];
    if (!p || p.side !== side) return `${id} is not yours`;
    if (!inherentOf(env, p)) return `${id} has no inherent FP to fire`;
    // SK1 4.0: the forfeit does not apply to SFF, FPF, or Final Fire vs an adjacent hex.
    if (p.tags[T.ownFpForfeit]) {
      const at = hexOf(env.state, p);
      const adjacent = !!at && statics(env).map.distance(at, targetHex) === 1;
      if (!(mode === 'subsequentFirst' || mode === 'fpf' || (mode === 'final' && adjacent))) {
        return `${id} forfeited its own FP this Player Turn`;
      }
    }
    firers.add(id);
  }
  const swByHolder = new Map<PieceId, PieceId[]>();
  for (const id of decl.sw) {
    const s = env.state.pieces[id];
    // A vehicle firing its MA's IFE is its own firer (SK4 6.8).
    if (s && s.loc.kind === 'hex' && vehicleIfe(env, s)) {
      if (s.side !== side) return `${id} is not yours`;
      if (isMalf(s) || s.tags['maDisabled']) return `${id}: its MA is ${isMalf(s) ? 'malfunctioned' : 'disabled'}`;
      firers.add(id);
      continue;
    }
    if (!s || s.loc.kind !== 'held') return `${id} is not possessed`;
    if (s.side !== side) return `${id} is not yours`;
    if (isMalf(s)) return `${id} is malfunctioned`;
    const holder = s.loc.by;
    swByHolder.set(holder, [...(swByHolder.get(holder) ?? []), id]);
    firers.add(holder);
  }
  for (const [holder, list] of swByHolder) {
    const h = pieceOf(env, holder);
    const m = mmc(env, h);
    // SW the unit already voluntarily destroyed this phase count as SW uses (SK1 4.0), and so do other SW it used
    // earlier this Player Turn (`swUsedEarlier`): the limit is not per attack (a HS may not fire its HMG and its LMG in
    // separate attacks), and a squad that fired a mortar in the MPh and a MG in the DFPh has used two SW.
    const at = hexOf(env.state, h);
    const adjacent = !!at && statics(env).map.distance(at, targetHex) === 1;
    const exempt = mode === 'subsequentFirst' || mode === 'fpf' || (mode === 'final' && adjacent);
    const other = ((h.tags[T.swDestroyed] as number | undefined) ?? 0) + (h.tags[T.mgHelped] ? 1 : 0);
    const destroyed = other + swUsedEarlier(env, holder, list);
    // SFF, FPF and Final Fire vs an adjacent hex keep the unit's own FP whatever it used before (SK1 4.0, ASLRB A7.353):
    // only the SW used in this phase's attacks can, with this one, negate it "in the normal manner".
    const usedNow = exempt ? other + swFiredEarlier(env, holder, list) : destroyed;
    if (smc(env, h) && list.length + destroyed > 1) return 'A SMC may use only one SW per phase';
    if ((m?.kind === 'hs' || m?.kind === 'crew') && list.length + destroyed > 1) return `A ${m.kind === 'hs' ? 'half-squad' : 'crew'} may fire only one weapon per phase`;
    if (m?.kind === 'squad' && list.length + destroyed > 2) return 'A squad may use at most two SW per phase';
    if (list.filter((id) => isFt(env, id)).length > 1) return 'A unit may not use two FT';
    // "A unit may only use one FT/DC in a Player Turn" (ASLRB A22.3; Q&A to A22.3: a FT and a DC, no; SK silent). It counts
    // weapons: the FT it used may fire again (Defensive First Fire, then Final Fire at an adjacent hex, A8.4).
    const usedFtDc = h.tags[T.ftDcUsed] as PieceId | undefined;
    const otherFt = usedFtDc !== undefined ? list.find((id) => isFt(env, id) && id !== usedFtDc) : undefined;
    if (otherFt) return `${holder} already used ${usedFtDc} this Player Turn: a unit may use only one FT/DC in a Player Turn (ASLRB A22.3)`;
    if (list.some((id) => isDc(env, id))) return 'DC attack in the AFPh only via DC placement';
    // The forfeit's exception for SFF, FPF and Final Fire vs an adjacent hex (SK1 4.0) gives back the unit's own FP for
    // those attacks whatever it fired before, but not within an attack that uses its full SW capability: "use of full
    // SW/Gun capability during such attacks can negate inherent FP in the normal manner" (ASLRB A7.353). A HS that used
    // its LMG in First Fire "can use its LMG or its inherent FP in Subsequent First Fire" (official Q&A to A7.353 & A8.31).
    if (m?.kind === 'squad' && list.length + usedNow >= 2 && decl.units.includes(holder)) {
      return list.length < 2 ? 'A squad firing two SW forfeits its own FP: it has fired another SW this Player Turn (SK1 4.0)' : 'A squad firing two SW forfeits its own FP';
    }
    if ((m?.kind === 'hs' || m?.kind === 'crew') && decl.units.includes(holder)) return `A ${m.kind === 'hs' ? 'half-squad' : 'crew'} firing a weapon forfeits its own FP`;
    // The same forfeit the other way round: a unit that already used its own FP (its fire marker; a SW firing
    // alone leaves none on its holder) may no longer pay for the SW with it, but for SFF, FPF or Final Fire vs an
    // adjacent hex as above. A squad may still fire one SW in a separate attack (SK1 3.2).
    if (firedMarker(h) && !decl.units.includes(holder) && (m?.kind === 'hs' || m?.kind === 'crew' || (m?.kind === 'squad' && list.length + destroyed >= 2))) {
      if (!exempt) {
        return m.kind === 'squad' ? 'A squad that fired its own FP may not then fire two SW' : `A ${m.kind === 'hs' ? 'half-squad' : 'crew'} that fired its own FP may not then fire a weapon`;
      }
    }
    if (isPinned(h) && list.some((id) => isFt(env, id))) return 'A pinned unit cannot fire a FT';
    if (smc(env, h) && directorsOf(decl).includes(holder)) return 'A leader using a SW cannot direct fire';
    const bar = leaderSwBar(env, h, mode);
    if (bar) return bar;
  }
  for (const [mg, helper] of Object.entries(decl.mgHelpers ?? {})) {
    if (!decl.sw.includes(mg)) return `${mg} is not fired in this attack, so ${helper} cannot help fire it`;
    // A Gun's IFE fired by two SMC (full ASL) is judged by the rules that let them fire it.
    const asMg = mgHelperIllegal(env, mg, helper, mode, side);
    const why = weapon(env, pieceOf(env, mg))?.kind === 'gun' ? env.query('fire.gunHelperIllegal', { weapon: mg, helper, mode, side }, asMg) : asMg;
    if (why) return why;
    if (directorsOf(decl).includes(helper)) return `${helper} fires the MG with its holder and so cannot direct (SK1 4.0; ASLRB A9.12)`;
    if (swByHolder.has(helper)) return `${helper} may use only one SW this phase (SK1 4.0)`;
  }
  if (new Set(Object.values(decl.mgHelpers ?? {})).size < Object.keys(decl.mgHelpers ?? {}).length) return 'A SMC may help fire only one MG (SK1 4.0)';
  const hasFt = decl.sw.some((id) => isFt(env, id));
  if (hasFt && decl.sw.length + decl.units.length > 1) {
    return 'A FT may not combine with any other attack';
  }
  // SK4 3.3.3 is silent: "Only Small Arms [EXC: MOL], MG, and IFE can be used as Subsequent First Fire", FPF
  // being one of its options (ASLRB A8.3, A8.31). A FT marked First Fire may still Final Fire at an adjacent hex (A8.4).
  if (hasFt && (mode === 'subsequentFirst' || mode === 'fpf')) return 'A FT cannot use Subsequent First Fire or FPF';

  // A MOL thrower outside `units` (a HS, crew or SMC: ASLRB A22.611) is a firer of the attack all the same.
  if (decl.mol !== undefined && env.state.pieces[decl.mol]) firers.add(decl.mol);
  for (const id of firers) {
    const p = pieceOf(env, id);
    const loc = locOf(env.state, p);
    // Units waiting offboard to enter "may not perform any action while offboard except move during the MPh" (SK4 3.3).
    if (!loc) return p.loc.kind === 'offboard' ? `${id} is offboard: units offboard may only move, in the MPh, so it fires once on the map (SK4 3.3)` : `${id} is not on the map`;
    // A vehicle is never held in Melee: in a Melee hex it may still fire, at that hex only (SK4 3.8).
    const vehicleFirer = isVehicleDef(defOf(env, p));
    if (isBroken(p)) return `${id} is not in Good Order`;
    if (inMelee(env, loc) && !(vehicleFirer && decl.target === loc)) return vehicleFirer ? `${id} may only fire at units in its own Melee hex` : `${id} is in Melee`;
  }
  if (decl.vsVehicle) {
    const v = env.state.pieces[decl.vsVehicle];
    // Only a vehicle the firing side can see is named by id (SK4 4.2 "predesignated"; a hidden or concealed vehicle is no
    // Known unit, SK4 glossary). One it cannot see is refused as an id that names nothing, so the refusal tells no secret.
    const named = !!v && v.side !== side && locOf(env.state, v) === decl.target && isVehicleDef(defOf(env, v)) && v.tags['wreck'] !== true && isVisibleTo(env, v, side);
    if (!env.query('fire.vsVehicleTarget', { piece: decl.vsVehicle, target: decl.target, side }, named)) return 'The predesignated vehicle is not in the target hex';
    if (!env.query('fire.predesignates', { decl, mode, side }, decl.units.length === 0 && decl.sw.length === 1 && isFt(env, decl.sw[0]!))) return 'Only a Flamethrower attack may predesignate a vehicle';
  }
  // Fire marker eligibility per mode.
  const pieces = [...decl.units, ...decl.sw];
  for (const id of pieces) {
    // In Final Fire a crew's or HS's weapon, and a Gun, fire under the holder's First/Final Fire marker too (SK4 3.3.3).
    // In Subsequent First Fire and FPF a HS or crew that used its weapon wears that use's marker (`shownFireMarker`), as
    // `firstFireMode` reads it: its own FP fires under it, FPF only at an adjacent hex (SK1 3.3.1, 4.0; ASLRB A8.31).
    const own = fireMarker(pieceOf(env, id));
    const m =
      mode === 'final'
        ? finalFireMarker(env, pieceOf(env, id))
        : (mode === 'subsequentFirst' || mode === 'fpf') && decl.units.includes(id)
          ? (own ?? shownFireMarker(pieceOf(env, id)))
          : own;
    switch (mode) {
      case 'prep':
        if (m === 'opp') return `${id} is designated for Opportunity Fire: it fires in the AFPh, not the PFPh (ASLRB A7.25)`;
        if (m) return `${id} has already fired this Player Turn`;
        break;
      case 'advancing':
        // An Opportunity Firer fires in the AFPh under its Bounding Fire counter (ASLRB A7.25).
        if (m && m !== 'opp') return `${id} has already fired this Player Turn`;
        break;
      case 'first':
        if (m) return `${id} is already marked ${m === 'first' ? 'First' : 'Final'} Fire`;
        break;
      // A Defensive First Fire group may mix units firing for the first time with units firing
      // again: SK1 3.3.1 defines Subsequent First Fire and FPF per unit ("a unit thus using SFF has
      // its FP halved"), and the Fire Group rules (3.2) ask only for adjacency and LOS. Each firer
      // is judged by its own marker; the group's mode is the strictest among them.
      case 'subsequentFirst':
        if (m && m !== 'first') return `${id} is already marked ${m === 'final' ? 'Final' : m} Fire`;
        break;
      case 'fpf':
        if (m === 'prep') return `${id} cannot fire`;
        // FPF is against ADJACENT or same-hex units (ASLRB A8.31): the firer's own Location where full ASL allows fire into it.
        if (m === 'final' && statics(env).map.distance(hexOf(env.state, pieceOf(env, id))!, targetHex) !== 1 && !(locOf(env.state, pieceOf(env, id)) === decl.target && env.query('fire.ownLocation', { target: decl.target, side }, false))) {
          return 'Final Protective Fire is only possible against an adjacent hex';
        }
        break;
      case 'final': {
        if (m === 'final') return `${id} is marked Final Fire`;
        if (m === 'first') {
          const at = hexOf(env.state, pieceOf(env, id));
          // "only at units in an adjacent (or same) hex" (ASLRB A8.4): the same Location where full ASL allows the fire.
          const own = locOf(env.state, pieceOf(env, id)) === decl.target && env.query('fire.ownLocation', { target: decl.target, side }, false);
          if (!own && (!at || statics(env).map.distance(at, targetHex) !== 1)) {
            return `${id} is marked First Fire and may only fire at an adjacent hex`;
          }
        }
        break;
      }
    }
  }
  if (mode === 'advancing') {
    for (const id of decl.sw) {
      const d = weapon(env, pieceOf(env, id));
      const at = pieceOf(env, id).loc;
      const holder = at.kind === 'held' ? pieceOf(env, at.by) : pieceOf(env, id);
      const heavy = d?.kind === 'gun' || d?.type === 'MMG' || d?.type === 'HMG';
      if (heavy && env.query('fire.weaponMovedForAfph', { sw: id, holder: holder.id }, !!(holder.tags[T.moved] || pieceOf(env, id).tags[T.moved]))) {
        return `${id}: a ${d?.kind === 'gun' ? 'Gun' : 'MMG/HMG'} that moved cannot fire in the AFPh`;
      }
    }
  }
  // Range. The LOS is deliberately not checked here: a player declares fire first and the
  // thread is only checked when the shot is resolved (SK1 3.2); a blocked LOS wastes the shot.
  // Fire into the firer's own Location: Infantry only at an enemy vehicle there (SK4 3.2.2.1 Triple Point Blank
  // Fire); a vehicle at any enemy unit sharing its hex (it is never held in Melee, SK4 3.8). Another Location of
  // the same hex (full ASL: the level above or below) is a target like any other, if ADJACENT (ASLRB A.8).
  const ownHexIllegal = (piece: Piece, firer: Piece): string | null => {
    const loc = locOf(env.state, piece)!;
    if (loc !== decl.target) return adjacentLocs(env, loc).includes(decl.target) ? null : 'Cannot fire into another Location of its hex that is not ADJACENT';
    // Full ASL: at any enemy unit there not in Melee (`fire.ownLocation`; ASLRB A7.21, A8.4, A12.151).
    const base =
      vehiclesAt(env, loc, otherSide(env.state, side), true).length > 0 ||
      (isVehicleDef(defOf(env, firer)) && unitsAt(env, loc, otherSide(env.state, side)).length > 0) ||
      env.query('fire.ownLocation', { target: loc, side, firer: firer.id }, false);
    // A rule pack may open own-hex fire further (SK4 8.1.8.7: Banzai units in the AFPh).
    const ok = env.query('fire.ownHexAllowed', { firer: firer.id, target: decl.target }, base) && unitsAt(env, loc, otherSide(env.state, side)).length > 0;
    return ok ? null : 'Cannot fire into own hex outside Melee rules';
  };
  for (const id of decl.units) {
    const p = pieceOf(env, id);
    const dist = map.distance(hexOf(env.state, p)!, targetHex);
    if (dist > inherentOf(env, p)!.range * 2) return `${id} is out of range`;
    if (dist === 0) {
      const why = ownHexIllegal(p, p);
      if (why) return why;
    }
  }
  for (const id of decl.sw) {
    const s = pieceOf(env, id);
    const holder = s.loc.kind === 'held' ? pieceOf(env, s.loc.by) : s;
    const dist = map.distance(hexOf(env.state, s)!, targetHex);
    if (dist === 0) {
      const why = ownHexIllegal(s, holder);
      if (why) return why;
    }
    // IFE and an ATR have no long range fire (SK4 6.8, 4.4.4).
    if (dist > weaponRange(env, id) * (weapon(env, s)?.kind === 'gun' || vehicleIfe(env, s) || isAtr(env, id) ? 1 : 2)) return `${id} is out of range`;
  }
  // After the range and own-Location checks, whose reasons are the more telling for those shots.
  const ownOnly = friendlyOnlyTarget(env, decl.target, side);
  if (ownOnly) return ownOnly;
  if (!fireGroupContiguous(env, firers)) return 'Fire Group units must be in contiguous hexes';
  // Leader direction (SK1 3.2): a multi-hex FG may only be directed if a directing leader is
  // present in every firing hex; the worst of their leadership DRMs applies (see directionDrm).
  // A leader directs the units of his own Location (ASLRB A2.8: one Location per hex in the Starter Kit).
  const locs = [...new Set([...firers].map((id) => firerLoc(env, id)))];
  const directors = directorsOf(decl);
  if (directors.length) {
    if (hasFt) return 'Leadership never modifies FT attacks';
    const covered = new Map<LocId, PieceId>();
    for (const id of directors) {
      const l = env.state.pieces[id];
      if (!l || !smc(env, l) || l.side !== side) return 'Director must be a friendly leader';
      const why = directorIllegal(env, id, mode, [...decl.units, ...decl.sw], isRofShot(env, decl));
      if (why) return why;
      const at = locOf(env.state, l);
      if (!at || !locs.includes(at)) return 'Director must be in a firing hex';
      if (covered.has(at)) return `Only one leader may direct the fire from ${at}`;
      covered.set(at, id);
    }
    const uncovered = locs.filter((h) => !covered.has(h));
    if (uncovered.length) return `A directed multi-hex Fire Group needs a directing leader in every hex (none in ${uncovered.join(', ')})`;
  }
  // "SW MG fire is limited to a 16 hex maximum range unless directed by a leader" (SK1/SK4 4.1; ASLRB A9.4): a leader in
  // the MG's Location directing the attack. A CMG and IFE need none (A9.4 EXC; SK4 4.1 "SW MG").
  const sprayHex = decl.spray !== undefined ? hexOfLoc(decl.spray) : undefined;
  for (const id of decl.sw) {
    if (!isSwMg(env, id)) continue;
    const at = hexOf(env.state, pieceOf(env, id))!;
    const far = Math.max(map.distance(at, targetHex), sprayHex ? map.distance(at, sprayHex) : 0);
    if (far > MG_DIRECTION_RANGE && !directors.some((d) => firerLoc(env, d) === firerLoc(env, id))) {
      return `${id}: MG fire beyond 16 hexes needs a leader directing it (SK1 4.1; ASLRB A9.4)`;
    }
  }
  // Same-hex units attacking the same target must do so as one FG (SK1 1.2.4, ASLRB A7.55). A moving stack
  // is a target only on one MF expenditure: another stack entering the hex later, or the same stack spending
  // more MF there, may be attacked separately (`pairKey`). A FT attacks alone and is exempt (SK1 3.2: "unless
  // using FT"), so its shot leaves the hex's FG against that target to the other units.
  const log = fireLog(env);
  const exp = moving ? expenditureKey(env) : undefined;
  for (const hex of locs) {
    // A vehicle's IFE and MGs never join the other units in their hex, so their attacks bind only each other (sk3.vehicleMg),
    // whichever fired first (SK4 7.8: they form Fire Groups only with each other).
    if ([...decl.units, ...decl.sw].filter((id) => firerLoc(env, id) === hex).every((id) => vehicleArmament(env, id))) continue;
    // "A SMC may attack alone with a MOL without combining into a FG" (ASLRB A22.611): his Location binds no Fire Group.
    if (decl.mol !== undefined && smcMolAlone(env, decl, hex)) continue;
    const used =log.pairs[pairKey(hex, fgTarget(decl), exp)]?.filter((id) => !(env.state.pieces[id] && isFt(env, id)) && !vehicleArmament(env, id));
    if (used?.length === 0) continue;
    if (used && exp && !hasFt) {
      // Defensive First Fire, Subsequent First Fire and FPF alike: MF spent at once (two to enter a building) are one
      // expenditure, so a unit may fire on it again only as often as MF were spent (`firedHere`), and only with the units
      // of its Location that fired with it each time before. A unit that sat out an attack from its Location on this
      // expenditure may not attack it separately afterwards (A7.55: "they may not attack separately"; Perry Sez A7.55:
      // after one unit fires on the first MF, two units of that Location may not form a FG on the second).
      const times = (id: PieceId) => used.filter((u) => u === id).length;
      const most = Math.max(...used.map(times));
      // Only this Location's units: those of another hex of a multi-hex FG answer to their own Location's record.
      const late = [...decl.units, ...decl.sw, ...(decl.mol !== undefined && !decl.units.includes(decl.mol) ? [decl.mol] : [])].filter((id) => firerLoc(env, id) === hex && !(env.state.pieces[id] && isFt(env, id)) && !vehicleArmament(env, id) && times(id) < most);
      if (late.length) return `Units in ${hex} already fired at this stack on this MF expenditure without ${late.join(', ')} (must form one Fire Group)`;
      continue;
    }
    if (used && mode !== 'subsequentFirst' && mode !== 'fpf' && !hasFt) {
      // Only a subsequent ROF attack is exempt (SK4 3.2.2): a SW of the hex that did not fire with it is not one.
      if (!isRofShot(env, decl)) {
        return exp
          ? `Units in ${hex} already fired at this stack on this MF expenditure (must form one Fire Group)`
          : `Units in ${hex} already attacked ${decl.target} this phase (must form one Fire Group)`;
      }
    }
  }
  return null;
}

/**
 * The attacks a declaration makes: one on its target Location; in full ASL a Spraying Fire declaration makes one on each of
 * its two Locations (ASLRB A9.5), the second in the MPh only leaving Residual FP (A9.52: no moving unit there, so no unit is
 * attacked). Each is built as an attack of its own: its own range, PBF and Long Range per part, TEM and Hindrance.
 */
export function buildAttacks(
  env: QueryEnv,
  decl: FireDeclaration,
  mode: FireMode,
  side: SideId,
  moving?: PieceId[],
  movingInfo?: FireAttackCtx['moving'],
): FireAttackCtx[] {
  const first = buildAttack(env, decl, mode, side, moving, movingInfo);
  if (decl.spray === undefined) return [first];
  const locs: [LocId, LocId] = [decl.target, decl.spray];
  // The second Location: no Bypass point or Snap Shot hexside (they belong to the moving stack's Location).
  const { at: _at, snap: _snap, spray: _spray, ...rest } = decl;
  const second = buildAttack(env, { ...rest, target: decl.spray }, mode, side, moving ? [] : undefined);
  return [
    { ...first, spray: { locs } },
    { ...second, spray: { locs, ...(moving ? { residualOnly: true as const } : {}) } },
  ];
}

/** The declaration as aimed at one of its attacks' Locations (a Spraying Fire declaration's second Location: its own aim). */
const declAt = (decl: FireDeclaration, attack: FireAttackCtx): FireDeclaration => {
  if (attack.target === decl.target) return decl;
  const { at: _at, snap: _snap, ...rest } = decl;
  return { ...rest, target: attack.target };
};

function resolveFire(
  ctx: Ctx,
  decl: FireDeclaration,
  mode: FireMode,
  opts: { moving?: PieceId[]; movingInfo?: FireAttackCtx['moving'] } = {},
): FireOutcome {
  const built = buildAttacks(ctx, decl, mode, ctx.state.pieces[decl.units[0] ?? decl.sw[0] ?? decl.mol!]!.side, opts.moving, opts.movingInfo);
  // Breakdown, ROF, cowering and the markers are the declaration's, once: every part of it, with or without LOS.
  const whole = built[0]!;
  // The attack event's description of the attack (a Spraying Fire attack names both Locations).
  const attackOf = (a: FireAttackCtx, parts: FirePart[], directors?: PieceId[]) => ({
    mode,
    target: a.target,
    parts: parts.filter((p) => p.kind !== 'mol').map((p) => p.piece),
    ...(parts.some((p) => p.kind === 'mol') ? { mol: a.mol } : {}),
    ...(directors?.length ? { directors } : {}),
    ...(a.target === decl.target && decl.at ? { at: decl.at } : {}),
    ...(a.target === decl.target && decl.snap ? { snap: decl.snap } : {}),
    ...(a.spray ? { spray: a.spray.locs } : {}),
    // Full ASL: a Gun's IFE fired by two SMC, its possessor and the second SMC, for the log (ASLRB A21.13).
    ...(() => {
      const g = parts.find((p) => p.kind === 'sw' && a.mgHelpers?.[p.piece] !== undefined && weapon(ctx, pieceOf(ctx, p.piece))?.kind === 'gun');
      return g ? { smcPair: [g.firer, a.mgHelpers![g.piece]!] } : {};
    })(),
  });

  // Now the thread is checked, Location by Location. Firers without LOS have still fired "for all purposes" (SK1 3.2): no
  // attack comes from them, but the DR is still made for their breakdown and ROF (ASLRB A6.11), so they stay in `whole`; the
  // rest of the declaration goes ahead. A Location none of them sees is unaffected (Spraying Fire, ASLRB A9.5).
  const sightedAttacks: FireAttackCtx[] = [];
  const blindEvents: { a: FireAttackCtx; blind: FirePart[]; blindDirectors: PieceId[]; blocked: Map<LocId, string> }[] = [];
  for (const attack of built) {
    // Traced from each firing Location (its height included), the hex itself in the Starter Kit.
    const blocked = new Map<LocId, string>();
    for (const from of new Set(attack.parts.map((p) => partLoc(ctx, p)))) {
      const los = firerLos(ctx, from, declAt(decl, attack));
      if (!los.clear) blocked.set(from, los.blockedBy ?? 'blocked');
      // A FT at Long Range through an obstructed LOS makes no attack, and has fired all the same (ASLRB A22.32, A6.11).
      else if (attack.parts.some((p) => partLoc(ctx, p) === from && p.kind === 'sw' && isFt(ctx, p.piece) && p.dist > p.range) && ftLongRangeObstructed(ctx, from, declAt(decl, attack), los)) {
        blocked.set(from, FT_LONG_OBSTRUCTED);
      }
    }
    if (!blocked.size) {
      sightedAttacks.push(attack);
      continue;
    }
    const blind = attack.parts.filter((p) => blocked.has(partLoc(ctx, p)));
    const sighted = attack.parts.filter((p) => !blocked.has(partLoc(ctx, p)));
    // A directing leader in a blind hex has fired for nothing with it; those in sighted hexes
    // still direct the smaller FG (it keeps a leader in each of its hexes).
    const blindDirectors = (attack.directors ?? []).filter((d) => blocked.has(locOf(ctx.state, pieceOf(ctx, d))!));
    const sightedDirectors = (attack.directors ?? []).filter((d) => !blindDirectors.includes(d));
    blindEvents.push({ a: attack, blind, blindDirectors, blocked });
    if (sighted.length) sightedAttacks.push({ ...attack, parts: sighted, ...(sightedDirectors.length ? { directors: sightedDirectors } : { directors: undefined }) });
  }
  const noLosEvent = (e: (typeof blindEvents)[number], extra: { dr?: [number, number]; cowered?: boolean } = {}) =>
    ctx.emit('sk1.fire.noLos', {
      attack: attackOf(e.a, e.blind, e.blindDirectors),
      from: [...e.blocked.keys()].sort(),
      blockedBy: [...e.blocked.values()],
      ...([...e.blocked.values()].every((b) => b === FT_LONG_OBSTRUCTED) ? { obstructed: true } : {}),
      ...extra,
    });
  if (sightedAttacks.length === 0) {
    // Nothing can be attacked, but the DR is made: breakdown, ROF and cowering (for the markers).
    const cowerShift = ctx.query('fire.cowerShift', { attack: whole }, 0);
    const roll = ctx.roll(`Fire attack on ${decl.target}${decl.spray !== undefined ? ` and ${decl.spray}` : ''} (no LOS)`);
    // Made though it can attack nothing (ASLRB A14.1 EXC, A6.11): an IFT DR like any other.
    noteOriginalDr(ctx, roll, 'IFT', whole.side);
    const [white, colored] = roll.dice as [number, number];
    const cowered = white === colored && cowerShift > 0;
    blindEvents.forEach((e, i) => noLosEvent(e, i === 0 ? { dr: [white, colored], cowered } : {}));
    const cowerers = cowered ? ctx.proc<CowerMarkedFn>(FP.cowerMarked)(ctx, whole) : null;
    const { malfunctioned, removed, rofKept } = breakdownAndRof(ctx, whole, mode, roll.total, colored, cowered, cowerers);
    applyBreakdown(ctx, malfunctioned, removed);
    const fpfUsers = fpfUsersOf(ctx, whole, mode);
    markFirers(ctx, whole, mode, cowered, rofKept, cowerers);
    fpfChecks(ctx, whole, fpfUsers, roll.total);
    ctx.proc<FireResolvedFn>(FP.fireResolved)(ctx, { attack: whole, mode, dr: [white, colored] });
    ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
    return { column: null, dr: [white, colored], cowered, results: {}, rofKept, malfunctioned, residualFp: 0 };
  }
  for (const e of blindEvents) noLosEvent(e);

  // Cowering is the attack's, once (ASLRB A7.9): judged on every part and director that fires at a Location it sees.
  const cowerOn: FireAttackCtx =
    sightedAttacks.length === 1
      ? sightedAttacks[0]!
      : (() => {
          const parts = [...new Map(sightedAttacks.flatMap((a) => a.parts).map((p) => [`${p.kind}:${p.piece}`, p])).values()];
          const directors = [...new Set(sightedAttacks.flatMap((a) => a.directors ?? []))];
          return { ...sightedAttacks[0]!, parts, ...(directors.length ? { directors } : { directors: undefined }) };
        })();
  const cowerShift = ctx.query('fire.cowerShift', { attack: cowerOn }, 0);

  // Each Location's FP and DRM. The full DRM applies; a secret part of it (an unrevealed fortified building) is only told
  // of, and only then shown in the event, when it makes a difference (`discloseDrm`).
  const per = sightedAttacks.map((attack) => {
    const fp = attackFp(ctx, attack);
    let secretMatters = false;
    // A broken target not under DM becomes DM if the attack could possibly inflict a NMC, Cowering included (SK1 3.2.1).
    const couldNmc = (drm: number) => couldInflictNmc(ctx, fp, drm, cowerShift);
    const dmCandidates = attack.targets.filter((u) => isBroken(pieceOf(ctx, u)) && !hasDm(pieceOf(ctx, u)));
    // Where the secret part decides the DM, it is applied in full whatever the DR (`secretMatters`): a rule settles first
    // what that would apply (full ASL: a Dummy stack's claimed AFV Hindrance, ASLRB D9.4).
    const fullDrm = ctx.proc<FireSecretForcedFn>(FP.secretForced)(ctx, attack, ctx.explain('fire.drm', { attack }, 0), (r) => dmCandidates.length > 0 && couldNmc(r.value) !== couldNmc(withoutSecrets(r).value));
    const desperate = couldNmc(fullDrm.value) ? dmCandidates : [];
    for (const u of desperate) setTags(ctx, u, { [T.dm]: true });
    if (dmCandidates.length > 0 && couldNmc(fullDrm.value) !== couldNmc(withoutSecrets(fullDrm).value)) secretMatters = true;
    return { attack, fp, fullDrm, secretMatters, desperate };
  });

  // Full ASL: "Any such DR that can yield no game result other than a SAN is not made" (ASLRB A14.1), judged on what the
  // firer's side may know (`dr.needed`). The attack is still made: its firers have fired, it leaves its Residual FP, and the
  // DR-free effects (DM above) stand. Never in the Starter Kit, which has no Sniper.
  if (!drNeeded(ctx, { kind: 'IFT', by: whole.side, target: decl.target, fire: { mode, attacks: sightedAttacks.map((attack) => ({ attack })), whole } })) {
    const shown = per.map(({ attack, fp, fullDrm, desperate }) => {
      const drmRes = withoutSecrets(fullDrm);
      const column = iftColumn(ctx, fp);
      ctx.emit('sk1.fire.noDr', {
        attack: attackOf(attack, attack.parts, attack.directors),
        from: [...new Set(attack.parts.map((p) => partLoc(ctx, p)))].sort(),
        fp,
        column,
        drm: drmRes.value,
        explain: drmNotes(drmRes),
      });
      if (desperate.length) ctx.emit('sk1.fire.dm', { units: desperate });
      return { attack, column, drmRes };
    });
    const { residualFp } = leaveResidual(ctx, decl, mode, shown, [], [], 0);
    markFirers(ctx, whole, mode, false, [], null);
    ctx.proc<FireResolvedFn>(FP.fireResolved)(ctx, { attack: whole, mode, dr: null });
    recordFireLog(ctx, decl, opts, sightedAttacks);
    const head = shown.find((r) => r.attack.target === decl.target);
    return { column: head?.column ?? null, dr: null, cowered: false, results: {}, rofKept: [], malfunctioned: [], residualFp };
  }

  // One Original DR for every Location (ASLRB A9.5: "both attacks use the same Original IFT resolution DR").
  const roll = ctx.roll(`${mode === 'fpf' ? 'FPF attack' : 'Fire attack'} on ${decl.target}${decl.spray !== undefined ? ` and ${decl.spray}` : ''}`);
  noteOriginalDr(ctx, roll, 'IFT', whole.side);
  const [white, colored] = roll.dice as [number, number];
  const cowered = white === colored && cowerShift > 0;
  // FP the DR itself voids (full ASL: a MOL thrower's on a coloured 6, ASLRB A22.6111): the attack goes on without it, on the
  // same DR. Nothing in the Starter Kit.
  const voided = ctx.proc<FireVoidedFn>(FP.voided)(ctx, whole, [white, colored]);
  if (voided.length) {
    for (const x of per) {
      x.attack = { ...x.attack, parts: x.attack.parts.filter((p) => !voided.includes(p.firer)) };
      x.fp = attackFp(ctx, x.attack);
    }
  }
  const resolved = per.map(({ attack, fp, fullDrm, secretMatters, desperate }) => {
    const column = iftColumn(ctx, fp, cowered ? cowerShift : 0);
    const decided = ctx.proc<FireSecretDecidedFn>(FP.secretDecided)(ctx, attack, column, roll.total, fullDrm);
    const drmRes = discloseDrm(ctx, attack, column, roll.total, decided, secretMatters);
    const drm = drmRes.value;
    // Targets it may attack only as Area Fire (concealed units) are resolved apart at a lower FP: said with the attack.
    const areaFound = column === null ? [] : ctx.query('fire.areaTargets', { attack }, [] as PieceId[]);
    const areaTargets = column === null ? [] : ctx.query('fire.areaShown', { attack, targets: areaFound }, areaFound);
    const vsArea = { ...attack, vsConcealed: true };
    const longTargets = column === null ? [] : mgLongTargets(ctx, attack);
    const vsLong = { ...attack, vsMgLong: true };
    ctx.emit('sk1.fire.attack', {
      attack: attackOf(attack, attack.parts, attack.directors),
      from: [...new Set(attack.parts.map((p) => partLoc(ctx, p)))].sort(),
      fp,
      fpExplain: fpNotes(ctx, attack),
      ...fgBreakdown(ctx, attack),
      ...(areaTargets.length ? { area: { targets: areaTargets, fp: attackFp(ctx, vsArea), column: areaFireColumn(ctx, attack, column!), fpExplain: fpNotes(ctx, vsArea) } } : {}),
      ...(longTargets.length ? { mgLong: { targets: longTargets, fp: attackFp(ctx, vsLong), column: areaFireColumn(ctx, attack, column!, 'vsMgLong'), fpExplain: fpNotes(ctx, vsLong) } } : {}),
      column,
      dr: [white, colored],
      drm,
      cowered,
      // How far it cowered, and the Inexperienced firers that made it two columns (SK1 3.2, 5.4), for the log.
      ...(cowered ? { cowerShift, ...cowerInexperienced(ctx, attack) } : {}),
      explain: drmNotes(drmRes),
    });
    if (desperate.length) ctx.emit('sk1.fire.dm', { units: desperate });
    return { attack, column, drmRes, drm };
  });

  // The units a cowering attack marks (full ASL: Random Selection, ASLRB A7.9), then breakdown and ROF (checked against the
  // original DR), for every firer that declared the attack, the ones without LOS included.
  const cowerers = cowered ? ctx.proc<CowerMarkedFn>(FP.cowerMarked)(ctx, cowerOn) : null;
  const { malfunctioned, removed, rofKept } = breakdownAndRof(ctx, whole, mode, roll.total, colored, cowered, cowerers);

  const { residualFp, rofResidual } = leaveResidual(ctx, decl, mode, resolved, [...malfunctioned, ...removed], rofKept, cowered ? cowerShift : 0);

  // Results, Location by Location.
  const results: Record<PieceId, IftResult> = {};
  for (const { attack, column, drm } of resolved) {
    if (column !== null) ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, roll.total + drm, results);
  }

  // Post-attack SW effects.
  applyBreakdown(ctx, malfunctioned, removed);
  for (const { attack, column, drm } of resolved) {
    const ft = attack.parts.find((p) => p.kind === 'sw' && isFt(ctx, p.piece))?.piece;
    ctx.proc<AttackResolvedFn>(FP.attackResolved)(ctx, {
      target: attack.target,
      by: ft ? 'ft' : 'other',
      result: column === null ? null : statics(ctx).tables.ift(column, roll.total + drm).kind,
      malfunctioned: !!ft && (malfunctioned.includes(ft) || removed.includes(ft)),
      originalResult: column === null ? null : statics(ctx).tables.ift(column, roll.total).kind,
      originalDr: roll.total,
      side: attack.side,
    });
  }

  const fpfUsers = fpfUsersOf(ctx, whole, mode);

  // Fire markers (the firers without LOS too).
  markFirers(ctx, whole, mode, cowered, rofKept, cowerers);
  fpfChecks(ctx, whole, fpfUsers, roll.total);
  ctx.proc<FireResolvedFn>(FP.fireResolved)(ctx, { attack: whole, mode, dr: [white, colored] });

  ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);

  recordFireLog(ctx, decl, opts, resolved.map((r) => r.attack));

  const head = resolved.find((r) => r.attack.target === decl.target);
  return { column: head?.column ?? null, dr: [white, colored], cowered, results, rofKept, malfunctioned, residualFp, ...(rofResidual ? { rofResidual } : {}) };
}

/**
 * Residual FP (Defensive First Fire / SFF / FPF only), in each Location attacked (ASLRB A8.24: "in each of the affected
 * Locations when using Spraying Fire—even where no enemy unit is present"). A weapon that kept ROF leaves none unless its
 * owner chooses not to retain the ROF (SK1 3.3.1): the amount it would leave is reported for that choice. `dropped`: the
 * weapons that broke down; `shift`: the columns a cowering DR shifted.
 */
export function leaveResidual(
  ctx: Ctx,
  decl: FireDeclaration,
  mode: FireMode,
  resolved: { attack: FireAttackCtx; column: number | null; drmRes: QueryResult<number> }[],
  dropped: PieceId[],
  rofKept: PieceId[],
  shift: number,
): { residualFp: number; rofResidual?: FireOutcome['rofResidual'] } {
  let residualFp = 0;
  const choosers = new Set<PieceId>();
  const leftBy: { target: LocId; left: (keeping: PieceId[]) => number }[] = [];
  for (const { attack, column, drmRes } of resolved) {
    if (!((mode === 'first' || mode === 'subsequentFirst' || mode === 'fpf') && column !== null && ctx.query('fire.leavesResidual', { attack }, true))) continue;
    // An ATR leaves no Residual FP (SK4 4.4.4).
    const atrs = attack.parts.filter((p) => p.kind === 'sw' && isAtr(ctx, p.piece)).map((p) => p.piece);
    // `sk1.drm.hindrance` is the Hindrance outside the target hex only; the target hex's own Smoke (`sk1.drm.target-smoke`)
    // leaves the Residual FP alone (SK1 3.3.1, ASLRB A8.26).
    const outside = outsideDrm(drmRes, ctx.query('fire.residualOutside', { attack }, ['sk1.drm.hindrance', 'sk1.drm.cx', 'sk1.drm.leadership']));
    const bonus = ctx.query('fire.residualBonus', { target: attack.target, attack }, 0);
    // "Half ... of the highest IFT FP column used for that attack" (SK4 3.3.5; ASLRB A8.2). Where every target was attacked
    // only as Area Fire (concealed, SK4 8.3.2; a MG beyond 16 hexes, SK1 4.1), the halved column is the highest used: a
    // 16 FP attack on a concealed squad resolves on the 8 column and leaves 4 Residual FP, not 8.
    // Full ASL: the "?" counters among the targets are attacked as Area Fire with them (`fire.areaShown`; ASLRB A12.13).
    const areaFound = ctx.query('fire.areaTargets', { attack }, [] as PieceId[]);
    const area = new Set([...areaFound, ...ctx.query('fire.areaShown', { attack, targets: areaFound }, areaFound)]);
    const long = new Set(mgLongTargets(ctx, attack));
    const fullUsed = !attack.targets.length || attack.targets.some((u) => !area.has(u) && !long.has(u));
    const columnFor = (keeping: PieceId[]) => {
      const col = (a: FireAttackCtx) => iftColumn(ctx, attackFp(ctx, a, [...dropped, ...keeping, ...atrs]), shift);
      if (fullUsed) return col(attack);
      const used = [...(area.size ? [col({ ...attack, vsConcealed: true })] : []), ...(long.size ? [col({ ...attack, vsMgLong: true })] : [])].filter((c): c is number => c !== null);
      return used.length ? Math.max(...used) : null;
    };
    const left = (keeping: PieceId[]) => {
      const col = columnFor(keeping);
      return col === null ? 0 : residualFpLeft(ctx, col, outside, bonus);
    };
    const here = left(rofKept);
    if (attack.target === decl.target) residualFp = here;
    const existing = (ctx.state.hexMarkers[attack.target]?.['residualFp'] as number | undefined) ?? 0;
    if (here > existing) ctx.emit('hex.marker', { hex: attack.target, key: 'residualFp', value: here, residual: { column: columnFor(rofKept)!, outside, bonus } });
    for (const id of rofKept) if (!atrs.includes(id)) choosers.add(id);
    leftBy.push({ target: attack.target, left });
  }
  let rofResidual: FireOutcome['rofResidual'];
  if (choosers.size) {
    const first = leftBy.find((l) => l.target === decl.target);
    const second = leftBy.find((l) => l.target !== decl.target);
    rofResidual = subsets([...choosers]).map((sws) => {
      const keeping = rofKept.filter((id) => !sws.includes(id));
      return { sws, residual: first ? first.left(keeping) : 0, ...(second ? { also: { hex: second.target, residual: second.left(keeping) } } : {}) };
    });
  }
  return { residualFp, ...(rofResidual ? { rofResidual } : {}) };
}

/**
 * Log firing hexes for the same-hex FG rule and leader direction: a Spraying Fire attack is an attack on each of its
 * Locations (Q&A to A7.55 & A9.52). `sighted`: the attacks made on a Location some firer sees.
 */
function recordFireLog(ctx: Ctx, decl: FireDeclaration, opts: { moving?: PieceId[] }, sighted: FireAttackCtx[]) {
  const log = fireLog(ctx);
  const pairs = { ...log.pairs };
  const exp = opts.moving ? expenditureKey(ctx) : undefined;
  const sightedParts = sighted.flatMap((a) => a.parts);
  for (const target of [decl.target, ...(decl.spray !== undefined ? [decl.spray] : [])]) {
    const aim = fgTarget({ target, ...(target === decl.target && decl.snap ? { snap: decl.snap } : {}) });
    // Against a moving stack each attack adds its pieces again, so the log counts how often each fired on the expenditure.
    for (const p of new Map(sightedParts.filter((p) => !(p.kind === 'mol' && smc(ctx, pieceOf(ctx, p.piece)))).map((p) => [p.piece, p])).values()) {
      const k = pairKey(firerLoc(ctx, p.firer), aim, exp);
      pairs[k] = exp ? [...(pairs[k] ?? []), p.piece] : [...new Set([...(pairs[k] ?? []), p.piece])];
    }
  }
  const directed = { ...log.directed };
  for (const d of [...new Set(sighted.flatMap((a) => a.directors ?? []))]) directed[d] = [...new Set([...(directed[d] ?? []), ...sightedParts.map((p) => p.piece)])];
  ctx.emit('sk1.fireLog', { log: { pairs, directed } });
}

/** A SMC making a MOL Check with no other firer of the declaration in his Location (ASLRB A22.611: he "may attack alone"). */
function smcMolAlone(env: QueryEnv, decl: FireDeclaration, loc: LocId): boolean {
  const m = env.state.pieces[decl.mol!];
  if (!m || !smc(env, m) || firerLoc(env, m.id) !== loc) return false;
  return [...decl.units, ...decl.sw].every((id) => id === m.id || firerLoc(env, id) !== loc);
}

/** Every non-empty subset of `ids` (sorted within), smallest first. */
function subsets(ids: PieceId[]): PieceId[][] {
  const out: PieceId[][] = [];
  const sorted = [...ids].sort();
  for (let mask = 1; mask < 1 << sorted.length; mask++) out.push(sorted.filter((_, i) => mask & (1 << i)));
  return out.sort((a, b) => a.length - b.length);
}

/** An attack's breakdown and ROF, judged on its original DR (SK1 1.2.4, 3.2); emits the ROF event. */
function breakdownAndRof(ctx: Ctx, attack: FireAttackCtx, mode: FireMode, total: number, colored: number, cowered: boolean, cowerers: PieceId[] | null = null) {
  const malfunctioned: PieceId[] = [];
  const removed: PieceId[] = [];
  const swParts = attack.parts.filter((p) => p.kind !== 'inherent' && p.kind !== 'mol');
  const brokenDown = swParts.filter((p) => {
    const b = ctx.query('fire.breakdown', { attack, sw: p.piece }, null);
    return b !== null && total >= b;
  });
  if (brokenDown.length > 0) {
    const mgs = brokenDown.filter((p) => isMg(ctx, p.piece));
    const others = brokenDown.filter((p) => !isMg(ctx, p.piece));
    // One MG malfunctions (randomly selected if several; SK1 4.1). Full ASL may pick several on a tie (A9.71).
    if (mgs.length > 0) {
      const picks = mgs.length > 1 ? ctx.proc<RandomSelectFn>(MP.randomSelect)(ctx, mgs.map((p) => p.piece), 1, 'MG breakdown', { ties: true }) : [mgs[0]!.piece];
      for (const pick of picks) {
        // A B# lowered for this use (Sustained Fire, an Inexperienced user, captured) turns the printed B# into
        // an X#: an original DR ≥ it removes the MG (SK1 4.1 for Sustained Fire; ASLRB A.11 for every cause).
        // A vehicle's MA (no SW/Gun def) only malfunctions here; its Low Ammo disablement is the vehicle rules'.
        const w = weapon(ctx, pieceOf(ctx, pick));
        const printed = w?.b ?? 12;
        const used = ctx.query('fire.breakdown', { attack, sw: pick }, null);
        if (w && used !== null && used < printed && total >= printed) removed.push(pick);
        else malfunctioned.push(pick);
      }
    }
    // Other SW: an X# (FT, DC) removes it; a SW with a B# (an ATR's inherent 12, SK4 4.4.4 "normal breakdown and
    // repair rules") malfunctions, unless its B# was lowered for this use (A.11, as for a MG above).
    for (const p of others) {
      const w = weapon(ctx, pieceOf(ctx, p.piece));
      const printed = w?.b ?? (w?.type === 'ATR' ? 12 : undefined);
      if (printed === undefined) {
        removed.push(p.piece);
        continue;
      }
      const used = ctx.query('fire.breakdown', { attack, sw: p.piece }, null);
      if (used !== null && used < printed && total >= printed) removed.push(p.piece);
      else malfunctioned.push(p.piece);
    }
  }
  // ROF (SK1 1.2.4): the colored dr within the ROF keeps it. A cowering attack marks every firer
  // (SK1 3.2, and the 3.3.1 example: the MMG is marked unless it "neither malfunctions, cowers, nor
  // retains Rate of Fire"), a pinned unit's SW loses ROF (SK1 3.2.1), FPF never retains it, and a SW that it or its
  // manning Infantry ends a SFF or FPF attack marked Final Fire loses it (SK4 1.2.4.1, `rofEndedByFinal`). No SW keeps ROF in the AFPh
  // ("may fire again in that phase (except the AFPh)", SK4 1.2.4.1), but an Opportunity Firer's (ASLRB A7.25: "the only unit
  // that can use a Multiple ROF ... during the AFPh"). A weapon itself marked First Fire (it lost its ROF, or its holder's
  // Final Fire flipped it, during the MPh) fires once more in the DFPh, at an adjacent hex, without ROF: only one "not marked
  // with a First, Final, Intensive or No Fire counter (even though it may have fired during First Fire) is still entitled to
  // multiple attack possibilities during Final Fire" (ASLRB A8.41; SK4 1.2.4.1, its First Fire marker flipping to Final).
  const rofKept: PieceId[] = [];
  const rofLost: { sw: PieceId; rof: number; why: RofLoss }[] = [];
  const rofSeen: { sw: PieceId; rof: number }[] = [];
  const flipped = refiring(ctx, attack, mode);
  for (const p of swParts) {
    if (malfunctioned.includes(p.piece) || removed.includes(p.piece)) continue;
    const rof = ctx.query('sw.rof', { sw: p.piece, user: p.firer }, 0);
    if (rof <= 0) continue;
    const firer = pieceOf(ctx, p.firer);
    const usingFpf = mode === 'fpf' && (fireMarker(firer) === 'final' || fireMarker(pieceOf(ctx, p.piece)) === 'final');
    // Full ASL: only the SW of the units the cowering marks (ASLRB A7.9; a leader's SW is exempt, A9.12).
    const cowers = cowered && (!cowerers || cowerers.includes(p.firer));
    const firstMarked = mode === 'final' && fireMarker(pieceOf(ctx, p.piece)) === 'first';
    const why: RofLoss | null = mode === 'advancing' && !opportunityFirer(ctx, p.piece) ? 'afph' : colored > rof ? 'exceeded' : cowers ? 'cowered' : isPinned(firer) ? 'pinned' : usingFpf ? 'fpf' : firstMarked ? 'firstFired' : rofEndedByFinal(ctx, attack, mode, p, flipped) ? 'final' : null;
    if (why) rofLost.push({ sw: p.piece, rof, why });
    else {
      rofKept.push(p.piece);
      rofSeen.push({ sw: p.piece, rof });
    }
  }
  if (rofKept.length + rofLost.length > 0) ctx.emit('sk1.fire.rof', { colored, kept: rofSeen, lost: rofLost });

  return { malfunctioned, removed, rofKept };
}

/**
 * FPF: the original DR (modified only by leadership) is a NMC on "the units using FPF (including any
 * directing leader)" (SK1 3.3.1): those marked Final Fire before the shot, so read before marking.
 */
function fpfUsersOf(ctx: Ctx, attack: FireAttackCtx, mode: FireMode): PieceId[] {
  if (mode !== 'fpf') return [];
  return [...new Set([...attack.parts.filter((p) => fireMarker(pieceOf(ctx, p.firer)) === 'final' || fireMarker(pieceOf(ctx, p.piece)) === 'final').map((p) => p.firer), ...(attack.directors ?? [])])];
}

function fpfChecks(ctx: Ctx, attack: FireAttackCtx, users: PieceId[], total: number) {
  if (!users.length) return;
  const alive = users.filter((u) => ctx.state.pieces[u] && ctx.state.pieces[u]!.loc.kind !== 'eliminated').sort();
  // An Original 12 is a Casualty MC: for every user in the Starter Kit, for one picked by Random Selection in full ASL.
  const casualty = total === 12 ? new Set(ctx.proc<FpfCasualtyFn>(FP.fpfCasualty)(ctx, alive.filter((u) => !isBroken(pieceOf(ctx, u))))) : null;
  // The best leader checks first (SK1 3.2.1, as `checkGroup`: by leadership, then Morale), then the rest. A directing
  // leader who breaks, is pinned or wounded lends no DRM to those checking after him (EX: a 9-2 directing an 8-morale
  // squad's FPF on an Original DR of 10 breaks, and the squad then breaks too: 10 > 8).
  const isLeader = (u: PieceId) => !!smc(ctx, pieceOf(ctx, u));
  const leaderOrder = (a: PieceId, b: PieceId) => {
    const la = smc(ctx, pieceOf(ctx, a))!;
    const lb = smc(ctx, pieceOf(ctx, b))!;
    return la.leadership - lb.leadership || lb.morale - la.morale || (a < b ? -1 : 1);
  };
  const ordered = [...users.filter(isLeader).sort(leaderOrder), ...users.filter((u) => !isLeader(u)).sort()];
  const lending = new Set(attack.directors ?? []);
  for (const u of ordered) {
    const before = ctx.state.pieces[u];
    if (!before || before.loc.kind === 'eliminated') continue;
    // A leader never modifies his own DR (ASLRB A8.31 EX: the 8-1 is pinned on an Original DR of 8): another directing
    // leader's DRM, if any, applies to him.
    const directors = (attack.directors ?? []).filter((d) => d !== u && lending.has(d));
    const own = directors.length ? (directionDrm(ctx, { ...attack, directors }) ?? 0) : 0;
    const outcome = fpfCheck(ctx, u, total, own, casualty ? casualty.has(u) : true);
    if (lending.has(u) && !fpfLeaderLends(ctx, u, before, outcome)) lending.delete(u);
  }
}

function applyBreakdown(ctx: Ctx, malfunctioned: PieceId[], removed: PieceId[]) {
  for (const id of malfunctioned) setTags(ctx, id, { [T.malf]: true });
  for (const id of removed) ctx.emit('piece.eliminated', { id, reason: 'SW removed (breakdown)' });
}

/**
 * The Residual FP an attack leaves (SK1 3.3.1, ASLRB A8.2, A8.26): half the IFT column used (at most
 * 12, rounded down to an IFT column), then one column less for each point of positive DRM caused
 * solely outside the target hex (a +2 Hindrance costs two columns: "changed to a 2 Residual FP
 * counter for a +2 DRM" from 6). `bonusColumns` adds columns back (Air Bursts, SK4 1.1.1).
 */
export function residualFpLeft(env: QueryEnv, column: number, outsidePoints: number, bonusColumns = 0): number {
  const cols = statics(env).tables.iftColumns;
  const half = Math.min(12, Math.floor(column / 2));
  const at = cols.filter((c) => c <= half).length - 1 - outsidePoints;
  if (at < 0) return 0;
  if (bonusColumns < 0) return at + bonusColumns < 0 ? 0 : cols[at + bonusColumns]!;
  return bonusColumns > 0 ? cols[Math.min(cols.length - 1, at + bonusColumns)]! : cols[at]!;
}

/** Points of positive DRM from the listed (outside-the-target-hex) modifiers in a DRM trace. */
export const outsideDrm = (res: QueryResult<number>, ids: { has(id: string): boolean } | string[]): number =>
  res.trace
    .filter((t) => !t.suppressedBy && (Array.isArray(ids) ? ids.includes(t.id) : ids.has(t.id)))
    .reduce((n, t) => n + Math.max(0, (t.after as number) - (t.before as number)), 0);

/**
 * FPF self-check: uses the attack's original DR rather than rolling, modified only by `leadership` (SK1 3.3.1). It
 * is a NMC, so an original 12 is a Casualty MC like any other (SK1 3.2.1; ASLRB A10.31, ELR replacement first).
 */
export function fpfCheck(ctx: Ctx, unit: PieceId, original: number, leadership = 0, casualty = true): CheckOutcome {
  const wasBroken = isBroken(pieceOf(ctx, unit));
  const outcome = fpfCheckOne(ctx, unit, original, leadership, casualty);
  // The FPF NMC is a MC on the attack's own Original DR (ASLRB A8.31): an Original 2 is one for Heat of Battle (A15.1).
  if (original === 2) ctx.proc<AfterOriginalTwoFn>(MP.afterOriginalTwo)(ctx, unit, { source: 'MC', reason: 'FPF', wasBroken });
  return outcome;
}

function fpfCheckOne(ctx: Ctx, unit: PieceId, original: number, leadership: number, casualty: boolean): CheckOutcome {
  const p = pieceOf(ctx, unit);
  const morale = ctx.query('unit.morale', { unit }, 0);
  const final = original + leadership;
  const explain: DrmNote[] = leadership ? [{ id: 'mc.leader', label: `${leadership > 0 ? '+' : ''}${leadership} leadership` }] : [];
  const check = (outcome: CheckOutcome) => {
    ctx.emit('sk1.check', { unit, kind: 'MC', dr: original, final, target: morale, outcome, reason: 'FPF', drm: leadership, explain });
    return outcome;
  };
  if (original === 12 && !isBroken(p) && casualty) return casualtyMc(ctx, unit, final - morale, 'FPF', check);
  if (final > morale) {
    if (isBroken(p)) {
      check('broken');
      ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, 'FPF');
      return 'broken';
    }
    const d = defOf(ctx, p);
    const outcome = check(isMmcDef(d) && d.kind !== 'hs' && (d.stepTo !== undefined || d.fullOf !== undefined) ? 'stepReduced' : 'broken');
    ctx.proc<FailMcFn>(MP.failMc)(ctx, unit, final - morale, 'FPF');
    return outcome;
  }
  if (final === morale) {
    check('pinned');
    ctx.proc<UnitFn>(MP.pin)(ctx, unit);
    return 'pinned';
  }
  return check('passed');
}

/**
 * Whether a directing leader still lends his DRM to the FPF NMC of the units checking after him: he checks first (SK1
 * 3.2.1, "the best leader in a hex must check first") and, as in any MC (`checkGroup`), lends it only when he passes
 * unharmed in Good Order and unpinned.
 */
export const fpfLeaderLends = (ctx: Ctx, leader: PieceId, before: Piece, outcome: CheckOutcome): boolean => {
  const after = ctx.state.pieces[leader];
  return outcome === 'passed' && !isBroken(before) && !isPinned(before) && isGoodOrder(ctx, before) && !!after && wounds(after) === wounds(before);
};

export type ApplyResultFn = (
  ctx: Ctx,
  attack: FireAttackCtx,
  column: number,
  finalDr: number,
  out: Record<PieceId, IftResult>,
) => void;

export function markFirers(ctx: Ctx, attack: FireAttackCtx, mode: FireMode, cowered: boolean, rofKept: PieceId[], cowerers: PieceId[] | null = null) {
  // SK1 3.2.2 marks PFPh firers with Prep Fire; AFPh firers wear the Advancing Fire marker (as in full ASL /
  // VASL) so a unit cannot fire twice in the AFPh. Both come off at the end of the AFPh (SK1 3.5).
  // Defensive fire marks each piece by its own history: one firing again (marked First Fire, or
  // Final Fire for FPF) flips to Final Fire (SK1 3.3.1); one firing for the first time is marked
  // First Fire, Final Fire if the attack cowered.
  const again = (id: PieceId) => {
    const was = shownFireMarker(pieceOf(ctx, id));
    return was === 'first' || was === 'final';
  };
  const flipped = new Set<PieceId>();
  // Full ASL marks only the units the cowering selected, with all their SW (ASLRB A7.9); the Starter Kit every firer.
  const cowerSet = cowerers ? new Set([...cowerers, ...cowerers.flatMap((u) => swHeldBy(ctx.state, u).map((w) => w.id))]) : null;
  const cowers = (id: PieceId) => cowered && (!cowerSet || cowerSet.has(id));
  const markerFor = (id: PieceId) =>
    mode === 'prep' ? 'prep' : mode === 'advancing' ? afphMarker(ctx, id) : mode === 'bounding' ? 'bff' : mode === 'final' ? 'final' : again(id) || flipped.has(id) || cowers(id) ? 'final' : 'first';
  const pieces = new Set<PieceId>();
  for (const p of attack.parts) {
    if (p.kind !== 'inherent' && rofKept.includes(p.piece) && !cowerSet?.has(p.piece)) {
      // Unmarked while it may fire again; the phase's end marks it (sk1.firePhases.cleanup). (A weapon marked First Fire
      // keeps no ROF on its DFPh shot, ASLRB A8.41, so the Final Fire record here is for an unmarked one.)
      if (!firedMarker(pieceOf(ctx, p.piece)) || mode === 'final') setTags(ctx, p.piece, { [T.rofFired]: markerFor(p.piece) });
      continue;
    }
    pieces.add(p.piece);
  }
  // Holders that fired a weapon have "fired" for movement purposes but keep their own FP.
  // A FT fired is its holder's one FT/DC of the Player Turn (ASLRB A22.3), recorded with the SW use.
  for (const p of attack.parts) {
    if (p.kind === 'inherent') continue;
    const firer = ctx.state.pieces[p.firer];
    const firstSw = firer?.tags[T.firedSw] !== true;
    const ft = isFt(ctx, p.piece) && firer?.tags[T.ftDcUsed] !== p.piece;
    if (firstSw || ft) setTags(ctx, p.firer, { ...(firstSw ? { [T.firedSw]: true, [T.firedSwAs]: markerFor(p.firer) } : {}), ...(ft ? { [T.ftDcUsed]: p.piece } : {}) });
  }
  // A SMC who helped fire another's MG used a SW too (SK1 4.0; ASLRB A9.12 "either singly or in combination with another SMC").
  for (const helper of Object.values(attack.mgHelpers ?? {})) {
    if (ctx.state.pieces[helper]) setTags(ctx, helper, { [T.mgHelped]: true, ...(ctx.state.pieces[helper]!.tags[T.firedSw] !== true ? { [T.firedSw]: true, [T.firedSwAs]: markerFor(helper) } : {}) });
  }
  for (const d of attack.directors ?? []) pieces.add(d);
  // A cowering attack marks "the cowering unit" (SK1 3.2.1): the MMC whose attack it was, also when only its SW fired. SK is
  // silent on the SW it did not fire; full ASL marks the unit "as well as all of its SW regardless of whether it was using
  // its inherent FP" (ASLRB A7.9), so a squad that cowers on its own FP may not fire its SW afterwards in that phase.
  if (cowered && !cowerSet)
    for (const p of attack.parts) {
      const unit = p.kind === 'inherent' ? p.piece : p.firer;
      if (!ctx.state.pieces[unit] || !mmc(ctx, pieceOf(ctx, unit))) continue;
      pieces.add(unit);
      for (const w of swHeldBy(ctx.state, unit)) pieces.add(w.id);
    }
  // Full ASL: each selected unit "as well as all of its SW regardless of whether it was using its inherent FP" (ASLRB A7.9).
  if (cowered && cowerSet) for (const id of cowerSet) if (ctx.state.pieces[id]) pieces.add(id);
  // SFF / FPF / Final after First Fire: a unit firing again flips to Final Fire with all its SW,
  // "whether or not they all fired" (SK1 3.3.1); its fellows firing for the first time do not (`refiring`). In the Starter
  // Kit's SFF and FPF such a flip ends a SW's ROF (SK4 1.2.4.1, `rofEndedByFinal`), so none of them is in `rofKept`; in
  // the DFPh (and in full ASL) Final Fire places no counter on an unmarked MG that keeps Multiple ROF (SK1 1.2.4; ASLRB
  // A8.41, A9.2), so it stays unmarked and may fire again.
  for (const id of refiring(ctx, attack, mode)) {
    flipped.add(id);
    if (mode !== 'final' || !rofKept.includes(id)) pieces.add(id);
  }
  // Squads firing two SW (or HS firing one) forfeit own FP for the Player Turn, counting the SW used in earlier attacks
  // of the Player Turn (`swUsedEarlier`; SK1 4.0, ASLRB A7.351).
  const swCount = new Map<PieceId, PieceId[]>();
  for (const p of attack.parts) if (p.kind !== 'inherent') swCount.set(p.firer, [...(swCount.get(p.firer) ?? []), p.piece]);
  for (const [holder, now] of swCount) {
    const h = ctx.state.pieces[holder];
    if (!h) continue;
    const m = mmc(ctx, h);
    const n = now.length + ((h.tags[T.swDestroyed] as number | undefined) ?? 0) + swUsedEarlier(ctx, holder, now);
    const used = swUsedBy(h);
    if (now.some((id) => !used.includes(id))) setTags(ctx, holder, { [T.swUsed]: [...new Set([...used, ...now])].sort().join(',') });
    if ((m?.kind === 'squad' && n >= 2) || ((m?.kind === 'hs' || m?.kind === 'crew') && n >= 1)) setTags(ctx, holder, { [T.ownFpForfeit]: true });
  }
  // A leader "can direct the fire of a MG as many times as the MG can fire" (ASLRB A7.53): directing the Multiple ROF
  // shot of a MG he directed before (a First Fire attack, its MG unmarked) is not his firing again, so he stays First
  // Fire; he may not direct different firers (A7.53), so no other First Fire attack has a director already marked.
  const directors = new Set(attack.directors ?? []);
  for (const id of [...pieces].sort()) {
    const p = ctx.state.pieces[id];
    if (!p || p.loc.kind === 'eliminated') continue;
    const marker = directors.has(id) && mode === 'first' ? (cowers(id) ? 'final' : 'first') : markerFor(id);
    // Never downgrade a Final Fire marker.
    if (fireMarker(p) === 'final' && marker !== 'final') continue;
    setTags(ctx, id, { [T.fire]: marker });
  }
  // A weapon that kept ROF earlier this phase fires again only "until ... its manning Infantry is marked with a Final Fire
  // counter" (SK4 1.2.4.1): once its holder wears Final Fire through SFF or FPF, its ROF is over and it is marked Final
  // Fire with it (as the holder's flip marks all its SW, SK1 3.3.1). Not in the DFPh, nor in full ASL, where Final Fire
  // leaves an unmarked MG its Multiple ROF as in the PFPh (SK1 1.2.4; ASLRB A8.41, A9.2).
  if (mode === 'first' || mode === 'subsequentFirst' || mode === 'fpf' || mode === 'final') {
    if (!ctx.query('fire.finalEndsRof', { mode }, mode !== 'final')) return;
    for (const id of [...pieces].sort()) {
      const p = ctx.state.pieces[id];
      if (!p || p.loc.kind === 'eliminated' || fireMarker(p) !== 'final') continue;
      for (const w of swHeldBy(ctx.state, id)) if (w.tags[T.rofFired] !== undefined && !fireMarker(w)) setTags(ctx, w.id, { [T.rofFired]: null, [T.fire]: 'final' });
    }
  }
}

/** Default IFT result application (SK1 3.2.1). Registered as a procedure so packs can replace it. */
export const applyIftResult: ApplyResultFn = (ctx, attack, column, baseFinal, out) => {
  const tables = statics(ctx).tables;
  // Group targets by their unit-specific DRM so each group shares one final DR.
  const groups = new Map<number, PieceId[]>();
  const notes = new Map<PieceId, DrmNote[]>();
  for (const u of attack.targets) {
    if (ctx.state.pieces[u]?.loc.kind === 'eliminated') continue;
    // A minefield attack takes no DRM of the unit's own (full ASL, ASLRB B28.3).
    const d = attack.mine ? { value: 0, trace: [] } : ctx.explain('fire.unitDrm', { attack, unit: u }, 0);
    groups.set(d.value, [...(groups.get(d.value) ?? []), u]);
    notes.set(u, drmNotes(d));
  }
  // The best leader checks first (SK1 3.2.1), whichever result he got: the groups holding leaders go first, best leader
  // first, and a leader who passes lends his DRM to the units of the later groups too.
  const bestLeader = (units: PieceId[]) => Math.min(Infinity, ...units.map((u) => smc(ctx, pieceOf(ctx, u))?.leadership ?? Infinity));
  let lenders: PieceId[] = [];
  for (const [extra, units] of [...groups].sort((a, b) => bestLeader(a[1]) - bestLeader(b[1]) || a[0] - b[0])) {
    const finalDr = baseFinal + extra;
    const res = tables.ift(column, finalDr);
    for (const u of units) {
      out[u] = res;
      ctx.emit('sk1.fire.result', { unit: u, result: res, finalDr, ...(extra ? { drm: extra, explain: notes.get(u) ?? [] } : {}) });
    }
    const checked = applyOneResult(ctx, attack, column, res, units, lenders);
    lenders = [...lenders, ...units.filter((u) => checked[u] === 'passed' && smc(ctx, pieceOf(ctx, u)))];
  }
};

/** Applies one IFT result to `units`; returns the outcome of each check it made. */
function applyOneResult(ctx: Ctx, attack: FireAttackCtx, column: number, res: IftResult, units: PieceId[], lenders: PieceId[] = []): Record<PieceId, CheckOutcome> {
  const check = ctx.proc<CheckGroupFn>(MP.checkGroup);
  const random = ctx.proc<RandomSelectFn>(MP.randomSelect);
  const cr = ctx.proc<CasualtyFn>(MP.casualtyReduce);
  const brk = ctx.proc<UnitFn>(MP.breakUnit);
  const tables = statics(ctx).tables;
  switch (res.kind) {
    case 'none':
      return {};
    case 'PTC':
      return check(ctx, units, { kind: 'PTC', mod: 0, reason: 'IFT PTC', lenders });
    case 'NMC':
    case 'MC':
      return check(ctx, units, { kind: 'MC', mod: res.n ?? 0, reason: `IFT ${res.n ? `${res.n}MC` : 'NMC'}`, lenders });
    case 'K': {
      // One unit (SK1 3.2.1); in full ASL "at least one", every unit tied for the pick (ASLRB A7.302, A.9).
      const victims = random(ctx, units, 1, 'K result', { ties: true });
      // An SMC chosen for the Casualty Reduction is wounded and takes no MC; the MC is for "all
      // other target units (including any just reduced HS)" (SK1 3.2.1, ASLRB A7.302).
      const wounded = victims.filter((v) => !!smc(ctx, pieceOf(ctx, v)));
      for (const v of victims) cr(ctx, v, 'IFT K');
      const rest = units.filter((u) => ctx.state.pieces[u]?.loc.kind !== 'eliminated' && !wounded.includes(u));
      return check(ctx, rest, { kind: 'MC', mod: res.n ?? 0, reason: `IFT K/${res.n ?? 0}`, lenders });
    }
    case 'KIA': {
      // As many as the number (SK1 3.2.1); in full ASL "at least as many", ties for the last one too (ASLRB A7.301).
      const killed = random(ctx, units, res.n ?? 1, 'KIA result', { ties: true });
      for (const k of killed) {
        // Each SW possessed by a KIA'd unit: dr on the same IFT column. KIA destroys it; K malfunctions it, "or
        // eliminated if already malfunctioned or it has an X#" (ASLRB A9.74): a FT, DC or LATW cannot malfunction.
        for (const s of swHeldBy(ctx.state, k).sort(byId)) {
          const dr = ctx.roll(`SW ${s.id} survival`, 1).total;
          const r = tables.ift(column, dr);
          if (r.kind === 'KIA') ctx.emit('piece.eliminated', { id: s.id, reason: 'destroyed by KIA' });
          else if (r.kind === 'K' && (s.tags[T.malf] || (defOf(ctx, s) as SwDef).x !== undefined)) ctx.emit('piece.eliminated', { id: s.id, reason: 'destroyed by KIA (K)' });
          else if (r.kind === 'K') setTags(ctx, s.id, { [T.malf]: true });
        }
        eliminate(ctx, k, 'IFT KIA');
      }
      for (const u of units) {
        if (killed.includes(u) || ctx.state.pieces[u]?.loc.kind === 'eliminated') continue;
        if (isBroken(pieceOf(ctx, u))) cr(ctx, u, 'IFT KIA (already broken)');
        else brk(ctx, u);
      }
      return {};
    }
  }
}

export const fireResultModule: RuleModule = {
  id: 'sk1.fire.results',
  requires: ['sk1.fire'],
  install(r) {
    r.procedure<ApplyResultFn>(FP.applyResult, () => applyIftResult);
    // A SW MG beyond 16 hexes attacks unbroken Infantry as Area Fire (SK1/SK4 4.1; ASLRB A9.4): those targets are resolved
    // apart at the halved FP with the same DR, as concealed ones are (SK4 8.3.2).
    r.procedure<ApplyResultFn>(FP.applyResult, (next) => (ctx, attack, column, baseFinal, out) => {
      const long = mgLongTargets(ctx, attack);
      if (long.length === 0) return next?.(ctx, attack, column, baseFinal, out);
      const rest = attack.targets.filter((u) => !long.includes(u));
      if (rest.length) next?.(ctx, { ...attack, targets: rest }, column, baseFinal, out);
      const half = areaFireColumn(ctx, { ...attack, targets: long }, column, 'vsMgLong');
      if (half !== null) next?.(ctx, { ...attack, targets: long, vsMgLong: true }, half, baseFinal, out);
    });
    r.procedure<AttackResolvedFn>(FP.attackResolved, () => () => {});
    r.procedure<BeforeApplyFn>(FP.beforeApply, () => () => false);
    r.procedure<CowerMarkedFn>(FP.cowerMarked, () => () => null);
    r.procedure<FpfCasualtyFn>(FP.fpfCasualty, () => (_ctx, users) => users);
    r.procedure<FireResolvedFn>(FP.fireResolved, () => () => {});
    r.procedure<FireVoidedFn>(FP.voided, () => () => []);
    r.procedure<FireSecretDecidedFn>(FP.secretDecided, () => (_ctx, _attack, _column, _dieTotal, full) => full);
    r.procedure<FireSecretForcedFn>(FP.secretForced, () => (_ctx, _attack, full) => full);
  },
};

/** What a FT attack at `target` may predesignate there, as offered to `side`: the enemy vehicles it sees (`fire.ftVehicleTargets`; SK4 4.2). */
export const ftVehicleTargets = (env: QueryEnv, target: LocId, side: SideId): PieceId[] =>
  env.query('fire.ftVehicleTargets', { target, side }, vehiclesAt(env, target, otherSide(env.state, side), true).filter((v) => isVisibleTo(env, v, side)).map((v) => v.id));

/** Defensive helper: candidate fire declarations for AI/legal-move generation (one per firer stack & target Location). */
export function simpleDeclarations(env: QueryEnv, side: SideId, targets: LocId[], mode: FireMode, moving?: PieceId[]): FireDeclaration[] {
  const out: FireDeclaration[] = [];
  const mine = Object.values(env.state.pieces).filter(
    // Good Order units (a full ASL berserk unit too, which is not in Good Order but fires, ASLRB A15.432).
    (p) => p.side === side && p.loc.kind === 'hex' && (isGoodOrder(env, p) || p.tags['berserk'] === true),
  );
  // One stack per Location (the hex in the Starter Kit).
  const byHex = new Map<LocId, Piece[]>();
  for (const p of mine) {
    const h = locOf(env.state, p)!;
    byHex.set(h, [...(byHex.get(h) ?? []), p]);
  }
  // Which markers may still fire in this mode: a First Fire marker allows Subsequent First Fire, FPF
  // and Final Fire (vs an adjacent hex); a Final Fire marker only FPF; an Opportunity Firer's Bounding Fire counter the AFPh
  // (full ASL, ASLRB A7.25). Legality judges the rest.
  const eligible = (p: Piece) => {
    const m = fireMarker(p);
    return !m || (m === 'first' && (mode === 'subsequentFirst' || mode === 'fpf' || mode === 'final')) || (m === 'final' && mode === 'fpf') || (m === 'opp' && mode === 'advancing');
  };
  for (const [hex, ps] of [...byHex].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const units = ps.filter((p) => inherentOf(env, p) && eligible(p)).map((p) => p.id);
    const sws = ps.flatMap((p) => swHeldBy(env.state, p.id)).filter((s) => sw(env, s) && !isMalf(s) && eligible(s) && sw(env, s)?.type !== 'DC').map((s) => s.id);
    const leader = ps.find((p) => smc(env, p) && !smc(env, p)!.hero && !isPinned(p));
    for (const t of targets) {
      // Into the firers' own Location only at an enemy vehicle there (SK4 3.2.2.1); full ASL at any enemy not in Melee.
      if (t === hex && vehiclesAt(env, hex, otherSide(env.state, side), true).length === 0 && !env.query('fire.ownLocation', { target: t, side }, false)) continue;
      // Only the SWs that may fire on the IFT at this target: a BAZ, PSK or mortar fires on its own To Hit
      // Table and a short-ranged SW may be out of range, and either would make the whole stack's attack illegal.
      const swIllegal = (id: PieceId, directors?: PieceId[]) =>
        env.query('fire.illegal', { decl: { units: [], sw: [id], target: t, ...(directors ? { directors } : {}) }, mode, side, ...(moving ? { moving } : {}) }, null);
      const iftSw = sws.filter((id) => sw(env, pieceOf(env, id))?.type !== 'FT' && !swIllegal(id));
      // A SW MG beyond 16 hexes fires only directed by a leader (SK1/SK4 4.1; ASLRB A9.4): offered with his direction alone.
      const directedSw = leader ? sws.filter((id) => !iftSw.includes(id) && isSwMg(env, id) && !swIllegal(id, [leader.id])) : [];
      // A HS or crew firing a SW, or a squad firing two, forfeits its own FP (SK1 4.0): leave it out
      // rather than make the whole attack illegal (or a HS holding an LMG is
      // never offered Defensive First Fire).
      // In SFF and FPF too: the SW's full capability negates the own FP within that attack (ASLRB A7.353).
      const forfeits = (id: PieceId) => {
        const held = iftSw.filter((s) => { const l = pieceOf(env, s).loc; return l.kind === 'held' && l.by === id; }).length;
        const kind = mmc(env, pieceOf(env, id))?.kind;
        return env.query('fire.swForfeitsOwnFp', { unit: id, held, mode }, held > 0 && (kind === 'hs' || kind === 'crew' || (kind === 'squad' && held > 1)));
      };
      // Likewise a unit that cannot reach the target itself, a 5-2-7 six hexes from it, stays out while its LMG
      // fires (or enemies walk past an LMG in range that is never offered the shot).
      const reaches = (id: PieceId) => !env.query('fire.illegal', { decl: { units: [id], sw: [], target: t }, mode, side, ...(moving ? { moving } : {}) }, null);
      const base: FireDeclaration = { units: units.filter((id) => !forfeits(id) && (iftSw.length === 0 || reaches(id))), sw: iftSw, target: t };
      // Each FT fires alone (SK1 4.2), at the Location or predesignating an enemy vehicle there (SK4 4.2): a leader
      // holding one is the stack's only firer, and with no FT attack offered he was never asked to First Fire it.
      const fts = sws.filter((id) => sw(env, pieceOf(env, id))?.type === 'FT');
      const enemyVehicles = fts.length ? ftVehicleTargets(env, t, side) : [];
      const variants: FireDeclaration[] = fts.flatMap((ft) => [{ units: [], sw: [ft], target: t }, ...enemyVehicles.map((v) => ({ units: [], sw: [ft], target: t, vsVehicle: v }))]);
      variants.push(base);
      // Full ASL: the same attack with a MOL Check by a unit of the stack (ASLRB A22.611); none in the Starter Kit.
      variants.push(...env.query('fire.molVariants', { base, stack: ps.map((p) => p.id), mode, side, ...(moving ? { moving } : {}) }, [] as FireDeclaration[]));
      // Full ASL: a DC Thrown by a unit of the stack (ASLRB A23.6); none in the Starter Kit.
      variants.push(...env.query('fire.stackDeclarations', { stack: ps.map((p) => p.id), target: t, mode, side, ...(moving ? { moving } : {}) }, [] as FireDeclaration[]));
      // A director fires nothing of his own: a full ASL heroic leader directs or fires (ASLRB A15.21), never both.
      const directed = (d: FireDeclaration): FireDeclaration => ({ ...d, units: d.units.filter((id) => id !== leader!.id) });
      if (leader) variants.push(directed({ ...base, directors: [leader.id] }));
      // A SMC's MG fired with a second SMC of the Location, at full FP (SK1/SK4 4.1; ASLRB A9.12).
      for (const mg of iftSw) {
        const at = pieceOf(env, mg).loc;
        if (at.kind !== 'held' || !smc(env, pieceOf(env, at.by)) || !isMg(env, mg)) continue;
        const helper = ps.find((p) => p.id !== at.by && smc(env, p) && !mgHelperIllegal(env, mg, p.id, mode, side));
        if (!helper) continue;
        variants.push({ ...base, mgHelpers: { [mg]: helper.id } });
        if (base.units.length || base.sw.length > 1) variants.push({ units: [], sw: [mg], target: t, mgHelpers: { [mg]: helper.id } });
      }
      if (leader && directedSw.length) variants.push(directed({ ...base, sw: [...base.sw, ...directedSw], directors: [leader.id] }), { units: [], sw: directedSw, target: t, directors: [leader.id] });
      // A weapon whose arc misses the target that may turn to fire at it: offered with its turn (a vehicle's MGs).
      const missing = sws.filter((id) => !iftSw.includes(id));
      if (missing.length) variants.push(...env.query('fire.turnVariants', { sw: missing, target: t, mode, side }, []));
      // A squad with more usable MG than it may fire uses any two of them as SFF or FPF (ASLRB A8.3, A8.31, A7.353); and the
      // units whose SW would negate their own FP also fire it with as many SW as leave it (a squad one, others none): a HS
      // "can use its LMG or its inherent FP in Subsequent First Fire" (official Q&A to A7.353 & A8.31).
      if (mode === 'fpf' || mode === 'subsequentFirst') {
        const own = units.filter((id) => iftSw.length === 0 || reaches(id));
        if (own.some((id) => !base.units.includes(id))) {
          const keep = new Set<PieceId>();
          for (const id of iftSw) {
            const at = pieceOf(env, id).loc;
            const holder = at.kind === 'held' ? at.by : undefined;
            const kind = holder && own.includes(holder) ? mmc(env, pieceOf(env, holder))?.kind : undefined;
            if (!kind || (kind === 'squad' && ![...keep].some((k) => { const l = pieceOf(env, k).loc; return l.kind === 'held' && l.by === holder; }))) keep.add(id);
          }
          variants.push({ ...base, units: own, sw: iftSw.filter((id) => keep.has(id)) });
        }
        const byHolder = new Map<PieceId, PieceId[]>();
        for (const id of base.sw) {
          const at = pieceOf(env, id).loc;
          if (at.kind === 'held') byHolder.set(at.by, [...(byHolder.get(at.by) ?? []), id]);
        }
        for (const [, ws] of byHolder) {
          if (ws.length <= 2) continue;
          for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) variants.push({ ...base, sw: base.sw.filter((x) => !ws.includes(x) || x === ws[i] || x === ws[j]) });
        }
      }
      // A SW that kept ROF fires again on its own (SK1 1.2.4): its holder, having fired, may not join it anew.
      const rof = base.sw.filter((id) => pieceOf(env, id).tags[T.rofFired] !== undefined);
      if (rof.length && base.units.length) {
        variants.push({ units: [], sw: rof, target: t });
        if (leader) variants.push({ units: [], sw: rof, target: t, directors: [leader.id] });
      }
      for (const d of variants) {
        if (d.units.length + d.sw.length === 0 && d.mol === undefined) continue;
        if (!env.query('fire.illegal', { decl: d, mode, side, ...(moving ? { moving } : {}) }, null)) out.push(d);
      }
    }
  }
  return out;
}

export const swDefOf = (env: QueryEnv, p: Piece) => defOf(env, p) as SwDef;
