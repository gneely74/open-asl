import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, Scalar, SideId } from '@asl/engine';
import { hasLeftMap, byId, defOf, hexOf, isFixedWeapon, isVehicleDef, otherSide, personnelAt, statics, swHeldBy, unpossessedSwAt } from '../common/pieces';
import { AP, type PaatcFn } from './advance';
import { isVisibleTo, knownEnemyAt, knownEnemyUnits, visibleEnemyAt } from './known';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { FP, areaFireColumn, attackFp, buildAttack, directorsOf, firerLos, discloseDrm, iftColumn, simpleDeclarations, withoutSecrets, type FireAttackCtx, type FireDeclaration, type FireMode, type ResolveFireFn, type ApplyResultFn, weaponRange } from './fire';
import { P as MP, type FlushFn, type UnitFn } from './morale';
import {
  T,
  drmNotes,
  fireMarker,
  shownFireMarker,
  isBroken,
  isCx,
  isDismantled,
  isGoodOrder,
  isMalf,
  isPinned,
  mmc,
  pieceOf,
  setTags,
  smc,
  squadEquivalents,
  gun,
  sw,
  wounds,
  restack,
  actionIllegal,
  ppOf,
  dcUserXPenalty,
} from './status';
import { MOVE, firstFireTargets, moveLoc, moveState } from './moveState';
import { LEVEL_CHANGE_MF, adjacentFor, adjacentLocs, hexOfLoc, isGroundLoc, levelOfLoc, locKey, locOf, locationAt, parseLoc, type LocId, type SubLoc } from '../common/location';
import { inPlay, isOrchardRoad, isRoadHex, isWoodsRoad, smokeDrm, smokeGrenades, smokeIn, terrainOf } from './terrain';
import { drNeeded, noteOriginalDr } from '../common/dice';

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Whether a leader may give an MMC moving with him the leader MF bonus (SK1 3.3: any leader; ASLRB A4.12 adds the same nationality). */
    'move.leaderBonusFrom': { ctx: { leader: PieceId; unit: PieceId }; value: boolean };
    /**
     * MF allowance for a unit at the start of its move. `doubleTime`: this unit Double Times; `dtUnits`: when only part of the
     * stack does, which units (a leader lends his IPC as his own Double Time leaves it, SK1 3.3, 4.0).
     */
    'unit.mf': { ctx: { unit: PieceId; stack: PieceId[]; doubleTime: boolean; dtUnits?: PieceId[]; czLeader?: true }; value: number };
    /** Reason the stack cannot begin moving, or null. */
    /** `charge`: a full ASL berserk charge's chosen target (ASLRB A15.43); never set in the Starter Kit. */
    /** `doubleTime`: some unit Double Times; `dtUnits`: which, when not all of them (SK1 3.3: each unit announces it). */
    'move.cannotStart': { ctx: { units: PieceId[]; doubleTime: boolean; dtUnits?: PieceId[]; assault: boolean; manhandle?: PieceId; charge?: LocId }; value: string | null };
    /**
     * The `move.start` actions `legal()` offers, as each module would have them: full ASL adds a berserk stack's charge starts
     * (ASLRB A15.43). The Starter Kit leaves the list as built.
     */
    'move.startList': { ctx: Record<string, never>; value: MoveStartOption[] };
    /** Why `stopping` may not stop where the moving stack stands while the rest go on, beyond the base rules, or null (full ASL: a berserk charge, ASLRB A15.43). */
    'move.stopIllegal': { ctx: { ms: MoveState; stopping: PieceId[] }; value: string | null };
    /**
     * Whether the moving stack could still spend MF where it stands (Smoke, Recovery, a DC, full ASL a Breach): asked of
     * an Assault Movement stack that has entered its one hex, which is finished there when it has nothing left to do.
     */
    'move.moreToDo': { ctx: Record<string, never>; value: boolean };
    /**
     * The MF/MP a step of the moving stack into Location `to` costs (`declared`: extra MP a vehicle announces, SK4
     * 3.3.2). `to` is a hex id at ground level; full ASL steps may name an upper building level ('uK4:1').
     */
    'move.stepCost': { ctx: { ms: MoveState; to: LocId; declared?: number; woods?: boolean; bypass?: HexId[]; beneath?: boolean; noTb?: boolean; mines?: MineEntry }; value: number };
    /** Full ASL: further `move.step` forms into `to` (a step that goes straight beneath an entrenchment, ASLRB B27.4); none in the Starter Kit. */
    'move.stepVariants': { ctx: { ms: MoveState; to: LocId }; value: { type: 'move.step'; to: LocId; beneath?: true; noTb?: true; mines?: MineEntry; hexsides?: [number, number]; ovr?: OvrNtc }[] };
    /** Fields a rules module adds to a stack's state as it starts moving (full ASL: its entrenchment position); `{}` in the Starter Kit. */
    'move.startState': { ctx: { units: PieceId[] }; value: Partial<MoveState> };
    /** Full ASL: why a unit may not Recover a weapon (ASLRB B27.13: not across a foxhole's rim); null in the Starter Kit. */
    'recover.illegal': { ctx: { unit: PieceId; sw: PieceId }; value: string | null };
    /**
     * Whether `unit`'s side cannot see the unpossessed weapon `sw` it would Recover, so Recovery is refused as for a weapon that
     * is not there (full ASL: an enemy Gun left hidden by its crew, ASLRB A12.34, A12.1). Never in the Starter Kit.
     */
    'recover.unseen': { ctx: { unit: PieceId; sw: PieceId }; value: boolean };
    /** Full ASL: why `from` may not Transfer `sw` to `to` (ASLRB B26.4: not from on top of Wire to beneath it); null in the Starter Kit. */
    'transfer.illegal': { ctx: { sw: PieceId; from: PieceId; to: PieceId }; value: string | null };
    /**
     * Whether a Smoke grenade attempt by the moving stack into `target` places SMOKE in an ADJACENT Location (two MF) rather
     * than its own (one MF; ASLRB A24.1, SK1 3.3): the default is any hex but its own. Full ASL: from inside a pillbox its
     * own hex is the ADJACENT Location outside it (B30.34: a pillbox never holds SMOKE).
     */
    'move.smokeAdjacent': { ctx: { ms: MoveState; target: HexId }; value: boolean };
    /** Why the moving stack may not attempt Smoke grenades into `target` beyond the base rules, or null (full ASL: B30.2 from a pillbox). */
    'move.smokeIllegal': { ctx: { ms: MoveState; target: HexId }; value: string | null };
    /** Why a moving stack may not step into Location `to` beyond the base rules, or null (PTO: a Gun manhandled into bamboo). */
    'move.stepIllegal': { ctx: { ms: MoveState; to: LocId; beneath?: boolean; mines?: MineEntry; hexsides?: [number, number] }; value: string | null };
    /**
     * Infantry stacking limit in a hex for a side: squad equivalents and SMC (SK4 2.0: three and four; PTO Dense jungle and
     * bamboo two squad equivalents, SK4 8.2.1).
     */
    /**
     * `note`: why the limit is what it is, where a rule sets it (a Cave holds one squad-equivalent), for refusals.
     * `capacity`: the limit is a capacity no unit may ever exceed (a pillbox, ASLRB B30.111, A5.6; a card's footbridge or
     * Cave), not a limit that full ASL lets be exceeded with penalties (A5.1).
     */
    'stack.limit': { ctx: { hex: HexId; side: SideId }; value: StackLimit };
    /**
     * The stacking limit that refuses an entry in play (a move, advance or rout step) into Location `hex`: `limit`, the
     * Location's stacking limit, in the Starter Kit (SK4 3.3: units "may not move into a hex that would violate stacking
     * limits at any time during the move"); null where none refuses one. Full ASL lets the limits be exceeded with
     * penalties (ASLRB A5.1) except where they are a capacity. Setup always keeps the limit (A2.9).
     */
    'stack.cap': { ctx: { hex: LocId; side: SideId; limit: StackLimit; offboard?: boolean }; value: StackLimit | null };
    /** Why a moving vehicle may not step into `to`, or null (SK3; the Infantry checks do not apply to it). */
    'vehicle.stepIllegal': { ctx: { ms: MoveState; to: HexId; declared?: number }; value: string | null };
    /** Whether the defender has any legal, plausible Defensive First Fire shot at the moving stack (so it is asked); `hex` is its Location. */
    'move.firstFireAvailable': { ctx: { hex: LocId; units: PieceId[]; side: SideId }; value: boolean };
    /**
     * Whether the Residual FP attack on the moving stack's latest expenditure waits (false: made at once, SK1 3.3.1). Full
     * ASL's Human Wave holds it for the Impulse's end (Q&A [K33] to A12.33, D14.3 & E1.16).
     */
    'move.residualHeld': { ctx: { ms: MoveState }; value: boolean };
    /**
     * Whether the defender's hidden units count toward `move.firstFireAvailable` (the Starter Kit: yes, as it always has).
     * Full ASL asks on a public condition for them instead (a Location where the card lets that side hide units), so the
     * offer's pause never tells that a hidden unit able to fire is there.
     */
    'move.firstFireCountsHidden': { ctx: Record<string, never>; value: boolean };
    /**
     * Why the moving stack may not step from its hex into the offboard hex `to`, leaving the map. The scenario's exit
     * rules answer (they own where and when a side may exit); with none, a stack never leaves the map.
     */
    'move.exitIllegal': { ctx: { ms: MoveState; to: HexId }; value: string | null };
    /** Why the moving stack may not end its move now (a Recalled AFV that can still head for its edge, SK4 7.10), or null. */
    'move.endIllegal': { ctx: { ms: MoveState }; value: string | null };
    /** Full ASL: why `placer` may not Place a DC (ASLRB B26.45: not from on top of Wire); null in the Starter Kit. */
    'dc.placeIllegal': { ctx: { placer: PieceId; target: LocId }; value: string | null };
    /**
     * Whether `vehicle` is in Bypass in Location `loc` (ASLRB A23.61: a DC may be Placed, for one MF, or Thrown at "a vehicle
     * in Bypass in the same Location as the Placing/Throwing unit"; its Target Facing the rear, D3.2, and its Position DR
     * -2, C7.346). False in the Starter Kit (SK4 4.3: "an adjacent target") and while no vehicle may be in Bypass.
     */
    'dc.bypassSameLocation': { ctx: { vehicle: PieceId; loc: LocId }; value: boolean };
    /**
     * The units in `target` that a DC becoming operably Placed there now attacks as Area Fire for their concealment (SK4
     * 8.3.2 "units that were concealed at the time the DC was operably placed"; ASLRB A23.1, A12.13; Q&A to A23.1: a target
     * that lost its "?" to Defensive First Fire on the placer before then is attacked at full FP). None without concealment.
     */
    'dc.concealedTargets': { ctx: { dc: PieceId; placer: PieceId; target: LocId }; value: PieceId[] };
    /** Smoke Exponent of a unit (0 when it has none); SSRs may raise it. */
    'unit.smoke': { ctx: { unit: PieceId }; value: number };
    /**
     * Full ASL Bypass (ASLRB A4.3): the `move.step` actions that put the moving stack in Bypass of an obstacle hex, or take
     * it further round the one it is bypassing. The Starter Kit has no Bypass: none.
     */
    'move.bypassSteps': { ctx: { ms: MoveState }; value: { type: 'move.step'; to: LocId; bypass: HexId[] }[] };
    /**
     * Why a step is refused for Bypass reasons (ASLRB A4.3, A4.31, A4.32): a `bypass` step, or any step of a stack that is
     * in Bypass (only the obstacle of its hex or a hex at its corner may be entered from there). Null when it is not.
     */
    'move.bypassIllegal': { ctx: { ms: MoveState; to: LocId; bypass?: HexId[] }; value: string | null };
    /** Whether the stack in Bypass must still leave it (ASLRB A4.32): it may stop there only when stranded. */
    'move.bypassMustLeave': { ctx: { ms: MoveState }; value: boolean };
    /**
     * Whether a MF spent within the stack's Location may use a unit's last MF under Assault Movement, voiding it (ASLRB
     * A4.61 EXC). The Starter Kit forbids it (SK1 3.3: the move "does not take all of the unit's MF"): false.
     */
    'move.assaultInPlaceAllMf': { ctx: Record<string, never>; value: boolean };
    /**
     * Full ASL: units stranded where they stand (a Smoke grenade dr of 6, A24.1; a leader bonus lost, A4.12) stay targets
     * of the stack's Defensive First Fire in that Location, as broken or pinned units do (`stopped`; in Bypass, A4.33), and
     * a whole stack stranded still draws the DEFENDER's fire at that expenditure. False in the Starter Kit.
     */
    'move.strandedStay': { ctx: Record<string, never>; value: boolean };
    /**
     * Full ASL Minimum Move (ASLRB A4.134): whether `unit` of the moving stack may enter `to` although the step's `cost`
     * exceeds the MF it has left. The Starter Kit has no Minimum Move (SK1 3.3: "up to the limit of their Movement Factor
     * (MF) allotment"): false.
     */
    'move.minimumMoveAllowed': { ctx: { ms: MoveState; to: LocId; unit: PieceId; cost: number }; value: boolean };
    /**
     * Full ASL: whether the moving stack may enter Location `to` although it holds a Known enemy unit (ASLRB A4.14 EXC:
     * Infantry OVR, A4.15). The Starter Kit never lets Infantry into an enemy hex in the MPh (SK1 3.3): false.
     */
    'move.enemyEntryAllowed': { ctx: { ms: MoveState; to: LocId }; value: boolean };
    /**
     * Whether `move.start`'s legal list also offers each start with Double Time and with Assault Movement (full ASL, so that
     * every option a player has is reachable). False in the Starter Kit, whose list stays the plain starts.
     */
    'move.startOptionsListed': { ctx: Record<string, never>; value: boolean };
  }
}

/** State of the stack currently moving (ext slice). */
import { recoverDrm } from './rally';

/**
 * Roll labels that name a unit's need once that unit is shown to the viewer as "?", each kept to the part before its need:
 * a grenade attempt (its Smoke exponent), a MOL Check (its drm: a HS, crew or SMC, CX) and a Motion attempt (the MP the
 * mover spent in its LOS) would each tell what lies under the "?" (ASLRB A12.1 footnote 18, A12.16, A22.611, D2.401).
 */
const UNSEEN_NEED = [
  /^((?:Smoke|WP) grenades by \? into \S+) \(dr ≤ -?\d+\)$/,
  /^(MOL Check \?(?: \(Kindling\))?): dr ≤ -?\d+$/,
  /^(Motion attempt by \?) \(needs ≤ -?\d+\)$/,
];
export interface MoveState {
  /**
   * Full ASL: the vehicle type a 5/8" Dummy stack moves as (ASLRB A12.11; Q&A [K33] to A9.8 & A12.11): its owner's, never
   * in another side's view. Never set in the Starter Kit.
   */
  czAs?: string;
  /**
   * Full ASL: the stack is units declaring a Hazardous Movement task where they stand (Flame Clearance in the MPh, ASLRB
   * B24.72, A4.62): the DEFENDER's First Fire at them takes the -2 and neither FFNAM nor FFMO. Never set in the Starter Kit.
   */
  hazardous?: true;
  /** A Gun being manhandled by the stack (SK2, SK4 6.5): which, and whether the last push ended its movement. */
  manhandle?: { gun: PieceId; mustStop: boolean };
  /** Movement ended where it stands (bounced off a hidden Gun's hex, SK4 6.4): no more steps. */
  halted?: boolean;
  /**
   * Movement declared over where it stands (SK1 3.3.1): the defender is getting a last chance to fire
   * at the stack there before another unit moves; `halted` then finishes it.
   */
  ending?: boolean;
  /** The hex the stack was in before its last step (for crest and Covered Arc questions). */
  from?: HexId | null;
  units: PieceId[];
  /**
   * Units of the stack broken or pinned by Defensive First Fire in the current Location: they move no further
   * but may be fired on again there by other Defensive First Fire, until another unit moves (SK1 3.3.1, ASLRB
   * A8.14). `firstFireTargets` joins them to `units`; a step to a new Location leaves them behind.
   */
  stopped?: PieceId[];
  /** The units the move started with: the stack as it set out (units it loses on the way do not make it a new stack). */
  started?: PieceId[];
  /**
   * The move's number, set when it starts (the `seq` of the event that starts it, unique in the game): the stack's identity
   * as a Defensive First Fire target (`expenditureKey`). A number, not the movers' ids, so that a view the movers are
   * hidden from (a "?" stack, SK4 8.3) names the same target and still holds no trace of what is under the "?". A
   * module that rebuilds one target's state more than once names it itself (a Banzai hex's First Fire window, SK4 8.1.8.6).
   */
  stack?: number | string;
  hex: HexId | null;
  /**
   * The building level the stack is at in `hex` (ASLRB A2.8); absent at ground level, never 0. `moveLoc` gives
   * the stack's Location, which First Fire targets and the MF/fire bookkeeping below are kept for.
   */
  level?: number;
  /** The sub-Location the stack is in (a cave, S70 SSR 2; ASLRB G11); absent elsewhere. */
  sub?: SubLoc;
  /** Full ASL: the stack is beneath the foxhole or trench of its hex (ASLRB B27.4, B27.13); absent on top of one or where there is none. */
  ent?: true;
  /** Full ASL: the stack's latest expenditure took it from beneath one trench to a connecting one (ASLRB B27.54: no FFNAM/FFMO, Snap Shot or Interdiction). */
  trenchMove?: true;
  /** Full ASL: the stack's latest expenditure entered its hex through a Trail Break at the reduced cost (ASLRB B13.4212: -1 to Defensive First Fire). */
  tb?: true;
  /** Full ASL: the step being made declines a Trail Break's reduced cost (ASLRB B13.4212); never kept in the state. */
  noTb?: true;
  /**
   * Full ASL: how the stack's latest step entered a minefield hex (ASLRB B28.61, B24.74): along a Trail Break at twice the
   * cost, or with all its MF to clear it (a partial TB across `mineSides[0]`, the TB's two hexsides chosen). Gone with the
   * next step.
   */
  mineEntry?: MineEntry;
  mineSides?: [number, number];
  /** Full ASL: the minefield TB the stack entered its present hex along (ASLRB B28.61): it leaves free of attack only along it. Gone with the next step. */
  mineTbIn?: [number, number];
  /**
   * Full ASL: units of the stack whose Wire Exit dr used all their MF while Assault Moving (ASLRB B26.4, A4.61): no longer
   * using Assault Movement, so subject to FFNAM in that Location while the rest go on Assault Moving. Never set in the
   * Starter Kit; a step to a new Location leaves them behind with `stopped`.
   */
  assaultVoided?: PieceId[];
  /** While still offboard: the virtual offboard hex the stack is in. */
  off?: HexId | null;
  allowance: Record<PieceId, number>;
  spent: Record<PieceId, number>;
  /** The whole stack Double Times (SK1 3.3). */
  doubleTime: boolean;
  /** Only these units of the stack Double Time, announced as the move began (SK1 3.3: "at the beginning of that unit's MPh"). */
  dtUnits?: PieceId[];
  assault: boolean;
  hexesEntered: number;
  /** Every hexside crossed so far was a road hexside. */
  roadOnly: boolean;
  /** Entered the current hex along a road (Woods-Road TEM rule). */
  viaRoad: boolean;
  /** MF expended in the current Location (a level change starts a new one, ASLRB A8.12). */
  mfHere: number;
  /** Defender piece → First Fire attacks made against this stack in this location. */
  firedHere: Record<PieceId, number>;
  /**
   * Defender piece → First Fire attacks at the stack's latest expenditure (`at`: the `trail` length then): unused shots lapse
   * (`move.shotLimit`), so a later expenditure starts the count afresh.
   */
  firedNow?: { at: number; by: Record<PieceId, number> };
  /** Best (lowest) Residual FP DRM already suffered in this location; null if none. */
  residualDrmHere: number | null;
  /** Some unit of the stack has attempted Smoke this MPh (kept for the frozen computer opponents). */
  smokeTried: boolean;
  /** The units that have attempted Smoke: "No unit may attempt to place Smoke grenades more than once per MPh" (SK1 3.3). */
  smokeTriedBy?: PieceId[];
  /** Units that started with a leader (2 MF bonus) — lose it if the leader leaves. */
  leaderBonus: PieceId[];
  /**
   * Pending DC placement awaiting survival of Defensive First Fire (`vehicle`: predesignated against that AFV, SK4 4.3);
   * `target` is a LocId. `breach`: a full ASL Breach attempt (ASLRB B23.9221) against the hexside of `target` toward that
   * hex, the placer's own; never set in the Starter Kit.
   */
  dcPending?: { dc: PieceId; placer: PieceId; target: LocId; vehicle?: PieceId; breach?: HexId };
  /**
   * Full ASL: a DC being Set (ASLRB A23.7; `asl/dcSet.ts`): the setter, the leader assisting it, and the DC. The setter's dr
   * is made when the Defensive First Fire on its expenditure is over. Never set in the Starter Kit.
   */
  setPending?: { dc: PieceId; setter: PieceId; leader?: PieceId };
  /**
   * A DC placed from the stack's Location this move, still undone if its placer is broken, pinned or eliminated by fire
   * there before the stack moves on or its move ends (ASLRB A23.3). Dropped when the stack enters another Location.
   */
  dcPlacedHere?: { dc: PieceId; placer: PieceId };
  /** Every MF/MP expenditure this move, by the map hex it was made in (SK3: "MP spent in the firer's LOS"). */
  trail?: { hex: HexId; mp: number }[];
  /** A vehicle on the move (SK3 3.3.2): its start/stop state; `allowance`/`spent` are MP. */
  vehicle?: VehicleMoveState;
  /**
   * Full ASL: the stack is in Bypass of the obstacle in `hex` (ASLRB A4.3; `asl/bypass.ts`): the hexsides it has gone along
   * there this MPh (`sides`, 0–5 as in `hexCorners.ts`), the corner it has reached (`at`) and the hex's Bypass cost for one
   * or two hexsides (`base`, doubled from the third, A4.31). Never set in the Starter Kit.
   */
  bypass?: BypassPos;
  /** Units broken or pinned while in Bypass (ASLRB A4.32, A4.33): the hexsides they had gone along when they stopped. */
  stoppedBypass?: Record<PieceId, number[]>;
  /**
   * What `move.start` changed before any MF was spent, so the choice of stack can be taken back (`move.cancel`):
   * the MF each unit started with (an entering force may start with some spent) and the tags the start set
   * (Double Time's CX, the leaders restacked onto the moving MMC), as they were before. Gone with the move.
   */
  cancel?: { spent: Record<PieceId, number>; tags: Record<PieceId, Record<string, Scalar>> };
  /** Full ASL: units that entered their hex by Minimum Move (ASLRB A4.134), pinned and CX once the stack's move is over. Never set in the Starter Kit. */
  minimum?: PieceId[];
  /** Full ASL: units that declared Double Time after spending MF (ASLRB A4.5 EXC: one MF more, CX). Never set in the Starter Kit. */
  lateDt?: PieceId[];
  /**
   * Full ASL: the stack's declared Dash (ASLRB A4.63): from `from` across the road Location `road` to `to`. `void`: its
   * benefits have ceased (stuck in the road, A4.63). Never set in the Starter Kit.
   */
  dash?: { from: HexId; road: HexId; to: HexId; void?: true };
  /** Full ASL: the step being made is an Infantry OVR whose NTC this choice takes (ASLRB A4.15); never kept in the state. */
  ovrNtc?: OvrNtc;
  /**
   * Full ASL: an Infantry OVR in progress (ASLRB A4.15–A4.152): the Location entered, the lone SMC there, the units that
   * entered (`units`) and where it stands (`evade`: the SMC's choice to come; `fire`: First Fire, then CC). Never set in
   * the Starter Kit.
   */
  ovr?: { loc: LocId; smc: PieceId; units: PieceId[]; phase: 'evade' | 'fire' | 'cc' };
  /**
   * Full ASL: the stack is berserk units charging (ASLRB A15.43, A15.431): the Known enemy Location(s) it charges, several
   * only while equidistant ones are still undecided, and the one the owner picked among them (`picked`; until he picks, the
   * route he takes decides). Never set in the Starter Kit.
   */
  charge?: { targets: LocId[]; picked?: LocId };
}

/** Where a stack in Bypass is (see `MoveState.bypass`). */
export interface BypassPos {
  hex: HexId;
  sides: number[];
  at: number;
  base: number;
}

/** The vehicle part of a move (SK4 3.3.2), kept by the SK3 vehicle movement module. */
export interface VehicleMoveState {
  /** Paid its start MP (or began in Motion): may enter hexes and change its VCA. */
  started: boolean;
  /** Stopped (paid the stop MP, or never started): may Delay; must start again to move. */
  stopped: boolean;
  /** MP expenditures since the turret was last pointed: one TCA change per expenditure (3.3.2). */
  sinceTurret: number;
  /**
   * The turret has been pointed since the last MP expenditure. The one change that expenditure earns may
   * be any number of hexspines (3.3.2 "freely"), so further turns before the next expenditure only refine
   * where it was announced to point.
   */
  turretTurned?: boolean;
  /** Entered a woods hex at all its MP: the stop MP is free (SK4 1.1.1). */
  freeStop?: boolean;
  /** MP paid to start this MPh (the start MP, or the MP spent freeing itself from Bog): the only MP an all-MP entry may follow (ASLRB D2.7). */
  startMp?: number;
  /** Bounding First Fire this MPh: the hex the first MA shot was fired from, and MP spent since the last shot (another is needed to fire again). */
  bffFrom?: HexId;
  sinceBff?: number;
  /** The MA itself has fired Bounding First Fire this MPh (its MGs firing alone set only `bffFrom`); whether it kept ROF is the vehicle's `bffRof` tag. */
  maBff?: boolean;
  /** Tried its smoke dispenser this MPh. */
  smokeTried?: boolean;
  /** Ending the move: when the defender has had its say, the stack is finished (`halted` does the rest). */
  ending?: boolean;
  /** Changed its VCA this move: the one-hex minimum move at all its MP is no longer available (3.3.2). */
  turned?: boolean;
  /** The map hex it began its MPh in (null offboard): a firer that saw it there gives no Restricted/Limited Aim (ASLRB C6.15). */
  origin?: HexId | null;
}

export { firstFireTargets, moveLoc, moveState } from './moveState';
/** Full ASL: a step into a minefield along its Trail Break (ASLRB B28.61) or with all MF to clear it (B24.74). */
export type MineEntry = 'tb' | 'clear';
/** Full ASL Infantry OVR (ASLRB A4.15): the leader takes the NTC for every MMC with him, or each MMC its own. */
export type OvrNtc = 'leader' | 'each';

export const FIRST_FIRE = 'firstFire';
/**
 * The defender's choice, once the moving stack is gone or nothing can fire at it any more, between keeping a
 * weapon's ROF and leaving its Residual FP (SK1 3.3.1). While the stack can still be fired on, the same choice
 * is offered inside the First Fire decision itself.
 */
export const ROF_RESIDUAL = 'rofResidual';

/**
 * A Defensive First Fire attack whose ROF-keeping weapons have yet to choose between the ROF and the
 * Residual FP they would leave by giving it up (SK1 3.3.1: "a SW that ... chooses to retain ROF leaves no
 * Residual FP"; SK4 3.3.5 the same for a Gun). Passing keeps the ROF; firing the weapon again uses it.
 */
export interface RofChoice {
  /** The attack's target Location (field name kept), where the Residual FP would go. */
  hex: LocId;
  /** The attack's weapons that kept ROF and have not chosen yet. */
  pending: PieceId[];
  /** Those of the attack that already gave their ROF up. */
  declined: PieceId[];
  /** Residual FP the attack leaves when these weapons (sorted ids, comma-joined) decline, the rest keeping ROF. */
  table: Record<string, number>;
  /** Full ASL Spraying Fire: the same for its second Location (ASLRB A8.24: Residual FP in each Location attacked). */
  also?: { hex: LocId; table: Record<string, number> };
}
const ROF_CHOICE = 'sk1.rofChoice';
export const rofChoices = (env: QueryEnv) => (env.state.ext[ROF_CHOICE] as RofChoice[] | undefined) ?? [];
const existingResidual = (env: QueryEnv, hex: HexId) => (env.state.hexMarkers[hex]?.['residualFp'] as number | undefined) ?? 0;
/** The Residual FP `sw` would add to its hex by giving up its ROF now (0 when the hex already holds as much). */
export function rofDeclineResidual(env: QueryEnv, sw: PieceId): { hex: HexId; residual: number; also?: { hex: LocId; residual: number } } | null {
  const c = rofChoices(env).find((x) => x.pending.includes(sw));
  if (!c) return null;
  const key = [...c.declined, sw].sort().join(',');
  const residual = c.table[key] ?? 0;
  const also = c.also ? { hex: c.also.hex, residual: (c.also.table[key] ?? 0) > existingResidual(env, c.also.hex) ? c.also.table[key]! : 0 } : undefined;
  return { hex: c.hex, residual: residual > existingResidual(env, c.hex) ? residual : 0, ...(also ? { also } : {}) };
}
/** The Residual FP giving up ROF would add anywhere (a Spraying Fire attack's two Locations, ASLRB A8.24). */
const declineAdds = (r: { residual: number; also?: { residual: number } } | null) => (r?.residual ?? 0) > 0 || (r?.also?.residual ?? 0) > 0;

/**
 * After a Defensive First Fire attack: the weapons that fired have used any ROF they were still deciding on,
 * and those that kept ROF this time get the choice (`rofResidual` from the resolver; nothing when the attack
 * could leave no Residual FP anyway).
 */
export function recordRofChoice(ctx: Ctx, hex: HexId, fired: PieceId[], rofResidual: { sws: PieceId[]; residual: number; also?: { hex: LocId; residual: number } }[] | undefined) {
  const before = rofChoices(ctx);
  const choices = before.map((c) => ({ ...c, pending: c.pending.filter((id) => !fired.includes(id)) })).filter((c) => c.pending.length > 0);
  const pending = [...new Set(rofResidual?.flatMap((r) => r.sws) ?? [])].sort();
  const alsoHex = rofResidual?.find((r) => r.also)?.also?.hex;
  if (pending.length && rofResidual!.some((r) => r.residual > existingResidual(ctx, hex) || (!!r.also && r.also.residual > existingResidual(ctx, r.also.hex)))) {
    choices.push({
      hex,
      pending,
      declined: [],
      table: Object.fromEntries(rofResidual!.map((r) => [[...r.sws].sort().join(','), r.residual])),
      ...(alsoHex ? { also: { hex: alsoHex, table: Object.fromEntries(rofResidual!.map((r) => [[...r.sws].sort().join(','), r.also?.residual ?? 0])) } } : {}),
    });
  }
  if (choices.length || before.length) ctx.emit('sk1.rofChoice', { choices: choices.length ? choices : null });
}

/**
 * A `move.start`: the units, Double Time or Assault Movement, the Gun manhandled; full ASL's berserk charge also names the
 * equidistant Known enemy Location it charges (`charge`; ASLRB A15.43).
 */
export type MoveStartOption = {
  type: 'move.start';
  units: PieceId[];
  doubleTime?: boolean;
  /** With `doubleTime`: only these units Double Time, the rest of the stack moving with its own MF (SK1 3.3). */
  dtUnits?: PieceId[];
  assault?: boolean;
  manhandle?: PieceId;
  charge?: LocId;
  /** Full ASL: a Dummy stack claims a leader's bonus, moving "as if it contains a real unit" (ASLRB A12.11). */
  czLeader?: true;
};

export type MoveAction =
  | (Action & MoveStartOption)
  /**
   * `to`: the Location entered, a hex id at ground level. In full ASL it may be another level of the stack's own hex
   * (up or down the stairs, ASLRB B23.4) or the same level of an adjacent hex of its building (B23.25).
   * `woods`: into a Woods-Road hex along the road, but into its woods (woods MF and TEM, no road bonus; SK1 1.1.1).
   * `bypass` (full ASL): in Bypass of the obstacle hex `to` along the hexsides it shares with these hexes, in order
   * (ASLRB A2.2 "R3-R4": `to` first); `to` the hex already bypassed goes further round it.
   */
  | (Action & { type: 'move.step'; to: LocId; declared?: number; woods?: boolean; bypass?: HexId[]; beneath?: true; noTb?: true; /** Full ASL: into a minefield along its TB, or to clear it (ASLRB B28.61, B24.74). */ mines?: MineEntry; hexsides?: [number, number]; /** Full ASL Infantry OVR: who takes the NTC (ASLRB A4.15). */ ovr?: OvrNtc; /** The units of the moving stack that make the step; the rest wait to move separately (SK1 3.3). */ units?: PieceId[] })
  | (Action & { type: 'move.stopUnits'; units: PieceId[] })
  | (Action & { type: 'move.split'; units: PieceId[] })
  | (Action & { type: 'move.end' })
  /** Takes back the choice of the stack now moving, while it has spent no MF (see `cancelRefusal`). */
  | (Action & { type: 'move.cancel' })
  /**
   * Smoke grenades: `unit` throws into `target`, or every unit of `throws` into its own target, all for the one
   * "simultaneous" MF expenditure of the stack (ASLRB A4.2), before any placement dr is rolled.
   */
  | (Action & { type: 'move.smoke'; target?: HexId; unit?: PieceId; throws?: SmokeThrow[] })
  | (Action & { type: 'move.recover'; unit: PieceId; sw: PieceId })
  | (Action & { type: 'move.drop'; sw: PieceId })
  /** `target`: the ADJACENT Location the DC is placed in (a hex id at ground level). */
  | (Action & { type: 'move.placeDc'; dc: PieceId; target: LocId; vehicle?: PieceId });

/** One unit's Smoke grenade attempt and the hex it is thrown into (its own or an adjacent one, SK1 3.3). */
export interface SmokeThrow {
  unit: PieceId;
  target: HexId;
}

/** The throws of a `move.smoke` action, in the order rolled. */
export const smokeThrows = (a: { unit?: PieceId; target?: HexId; throws?: SmokeThrow[] }): SmokeThrow[] =>
  a.throws ?? (a.unit && a.target ? [{ unit: a.unit, target: a.target }] : []);

const MMC_BASE_MF = 4;
const SMC_BASE_MF = 6;

/** SW tag: a unit already tried to recover it this MPh (prefix + unit id); cleared at the end of the MPh. */
const RECOVER_TRIED = 'recoverTried_';
/** SW tag: carried into a hex this MPh (SK1 4.0: portaged at most once per MPh); cleared at the end of the MPh. */
const PORTAGED = 'portaged';

const isLeader = (env: QueryEnv, id: PieceId) => !!smc(env, pieceOf(env, id));
/** A leader whose presence earns `unit` the leader MF bonus (SK1 3.3, ASLRB A4.12). */
const bonusLeader = (env: QueryEnv, leader: PieceId, unit: PieceId) => isLeader(env, leader) && env.query('move.leaderBonusFrom', { leader, unit }, true);

/** PP carried by a unit. */
export const ppCarried = (env: QueryEnv, unit: PieceId) =>
  swHeldBy(env.state, unit).reduce((a, s) => a + ppOf(env, s), 0);

/** A unit's IPC for this move: CX already, or becoming CX by Double Time, takes one off (SK1 3.3). */
const moveIpc = (env: QueryEnv, unit: PieceId, doubleTime: boolean) => Math.max(0, env.query('unit.ipc', { unit }, 0) - (doubleTime && !isCx(pieceOf(env, unit)) ? 1 : 0));

/**
 * Effective IPC including the IPC a leader lends one MMC in a combined stack: "one Good Order SMC may add its IPC to
 * that of one Good Order MMC" (SK1 4.0). What he lends is his own IPC for the move: none while CX (by Double Time
 * too, SK1 3.3) or wounded.
 */
function ipcFor(env: QueryEnv, unit: PieceId, stack: PieceId[], doubleTime: boolean, dtUnits?: PieceId[]): number {
  // Each unit's own Double Time: the whole stack's, or its own when only some Double Time.
  const dt = (id: PieceId) => (dtUnits ? dtUnits.includes(id) : doubleTime);
  const base = moveIpc(env, unit, doubleTime);
  if (isLeader(env, unit)) return base;
  // The MMC carrying the most excess PP borrows the best lender's IPC.
  const lent = Math.max(0, ...stack.filter((id) => isLeader(env, id) && isGoodOrder(env, pieceOf(env, id)) && ppCarried(env, id) === 0).map((id) => moveIpc(env, id, dt(id))));
  if (lent === 0) return base;
  const mmcs = stack
    .filter((id) => mmc(env, pieceOf(env, id)))
    .sort((a, b) => ppCarried(env, b) - moveIpc(env, b, dt(b)) - (ppCarried(env, a) - moveIpc(env, a, dt(a))) || (a < b ? -1 : 1));
  return mmcs[0] === unit ? base + lent : base;
}

/** Whether `unit` of the moving stack Double Times: the whole stack does, or it alone announced it (SK1 3.3). */
export const doubleTiming = (ms: Pick<MoveState, 'doubleTime' | 'dtUnits'>, unit: PieceId): boolean => ms.doubleTime || !!ms.dtUnits?.includes(unit);

/** The `unit.mf` query context for `unit` of the moving stack, its own Double Time included. */
export const mfCtx = (ms: Pick<MoveState, 'doubleTime' | 'dtUnits'>, unit: PieceId, stack: PieceId[]) => ({
  unit,
  stack,
  doubleTime: doubleTiming(ms, unit),
  ...(ms.dtUnits ? { dtUnits: ms.dtUnits } : {}),
});

export const movementModule: RuleModule = {
  id: 'sk1.movement',
  ref: 'SK1 3.3, 3.3.1, 4.0',
  summary: 'Movement Phase: stacks, leader bonus, Double Time, Assault Movement, road bonus, portage, Smoke, SW recovery, DC placement and Defensive First Fire.',
  requires: ['sk1.fire', 'sk1.terrain', 'common.turn'],
  install(r) {
    /** A Smoke grenade attempt (SK1 3.3): the dr and whether Smoke went down (Concealment: an attempt costs the "?"). */
    r.event<{ unit: PieceId; target: HexId; dr: number; placed: boolean }>({ type: 'sk1.move.smoke', apply() {} });
    /** A DC placement attempt (SK1 4.3), before any PAATC: the attempt itself costs a concealed placer its "?". */
    r.event<{ dc: PieceId; placer: PieceId; target: LocId }>({ type: 'sk1.move.dcAttempt', apply() {} });
    r.event<{ state: MoveState | null }>({
      type: 'sk1.move.state',
      apply(d, p) {
        // A new move (a state that carries no `stack` yet) is numbered by the event that starts it; every later state of
        // the move is derived from the one before and keeps its number.
        if (p.state) d.ext[MOVE] = p.state.stack === undefined ? { ...p.state, stack: d.seq } : p.state;
        else delete d.ext[MOVE];
      },
    });
    r.event<{ choices: RofChoice[] | null }>({
      type: 'sk1.rofChoice',
      apply(d, p) {
        if (p.choices) d.ext[ROF_CHOICE] = p.choices;
        else delete d.ext[ROF_CHOICE];
      },
    });
    /** A weapon gave up the ROF it had kept and left its attack's Residual FP (SK1 3.3.1). */
    r.event<{ sw: PieceId; hex: HexId; residual: number }>({ type: 'sk1.fire.rofDeclined', apply() {} });

    r.procedure<(c: Ctx, gun: PieceId, units: PieceId[]) => void>(MANHANDLE_STARTED, () => () => {});
    r.procedure<MoveStartedFn>(MOVE_STARTED, () => () => {});
    r.procedure<MoveEnterFn>(MOVE_ENTER, () => (ctx, ms, to, cost, woods, extra) => enterHex(ctx, ms, to, cost, woods, extra));
    r.procedure<MoveEnteredFn>(MOVE_ENTERED, () => () => {});
    r.procedure<MoveFinishFn>(MOVE_FINISH, () => (ctx) => finishStackBase(ctx));
    r.event<{ stacks: MoveState[] }>({
      type: 'sk1.move.waiting',
      apply(d, p) {
        if (p.stacks.length) d.ext[WAITING_MOVERS] = p.stacks;
        else delete d.ext[WAITING_MOVERS];
      },
    });
    r.redact({
      id: 'sk1.move.waiting.private',
      ext: WAITING_MOVERS,
      redactExt: (slice, viewer, env) => viewer === env.state.attacker ? slice : undefined,
    });
    // A roll by a unit the viewer may not see: its id is already shown as "?" (the engine's view of a roll), and the dr it
    // needs goes too, since a unit's Smoke exponent, MOL Check drm or a mover's MP name what it is (SK1 3.3; ASLRB A24.1,
    // A24.3, A22.611, A12.1 footnote 18). One redactor serves every roll label (the engine keeps one per event type).
    r.redact({
      id: 'sk1.move.smoke.unseenThrower',
      events: ['dice.rolled'],
      redactEvent: (ev) => {
        const p = ev.payload as { label: string };
        for (const re of UNSEEN_NEED) {
          const m = re.exec(p.label);
          if (m) return { ...ev, payload: { ...p, label: m[1]! } };
        }
        return ev;
      },
    });
    r.procedure<MoveLeftInBypassFn>(MOVE_LEFT_IN_BYPASS, () => () => {});
    r.procedure<MoveSpentFn>(MOVE_SPENT, () => () => {});
    r.procedure<MoveHoldFn>(MOVE_BEFORE_FIRST_FIRE, () => () => false);
    r.procedure<MoveHoldFn>(MOVE_BEFORE_RESUME, () => () => false);
    r.procedure<MoveHoldFn>(MOVE_AFTER_DEFENSIVE_FIRE, () => () => false);
    r.contribute({ id: 'sk1.move.stepCost.base', query: 'move.stepCost', layer: 0, apply: (_v, { ms, to, woods, noTb }, env) => stepCost(env, ms, to, woods, !!noTb) });

    // ---------------------------------------------------------------- Smoke Exponent
    r.contribute({
      id: 'sk1.smoke.base',
      query: 'unit.smoke',
      layer: 0,
      apply: (_v, { unit }, env) => mmc(env, pieceOf(env, unit))?.smoke ?? 0,
    });

    // ---------------------------------------------------------------- MF allowance
    r.contribute({
      id: 'sk1.mf.base',
      query: 'unit.mf',
      layer: 0,
      apply(_v, { unit }, env) {
        const p = pieceOf(env, unit);
        if (smc(env, p)) return wounds(p) > 0 ? 3 : SMC_BASE_MF;
        return env.query('unit.inexperienced', { unit }, false) ? 3 : MMC_BASE_MF;
      },
    });
    r.contribute({
      id: 'sk1.mf.leader-bonus',
      query: 'unit.mf',
      ref: 'SK1 3.3',
      label: '+2 MF moving with a leader',
      // A wounded leader still gives the bonus (ASLRB A17.2; SK1 3.3 is silent), though his own 3 MF bound the stack.
      when: ({ unit, stack }, env) => !!mmc(env, pieceOf(env, unit)) && stack.some((id) => bonusLeader(env, id, unit) && isGoodOrder(env, pieceOf(env, id))),
      // A Green MMC with a leader isn't Inexperienced, so its base is 4 → 6.
      apply: (v, { unit, stack }, env) => {
        const greenWithLeader = mmc(env, pieceOf(env, unit))?.quality === 'G';
        void stack;
        return (greenWithLeader ? Math.max(v, MMC_BASE_MF) : v) + 2;
      },
    });
    r.contribute({
      id: 'sk1.mf.wounded-leader-cap',
      query: 'unit.mf',
      layer: 150,
      when: ({ unit }, env) => !!smc(env, pieceOf(env, unit)) && wounds(pieceOf(env, unit)) > 0,
      apply: () => 3,
    });
    r.contribute({
      id: 'sk1.mf.double-time',
      query: 'unit.mf',
      layer: 160,
      ref: 'SK1 3.3',
      label: '+2 MF Double Time',
      when: ({ doubleTime }) => doubleTime,
      apply: (v) => v + 2,
    });
    r.contribute({
      id: 'sk1.mf.portage',
      query: 'unit.mf',
      layer: 170,
      ref: 'SK1 4.0',
      label: '-1 MF per PP over IPC',
      apply(v, { unit, stack, doubleTime, dtUnits }, env) {
        return v - Math.max(0, ppCarried(env, unit) - ipcFor(env, unit, stack, doubleTime, dtUnits));
      },
    });

    // What the moving stack may still spend MF on in place (the move.smoke, move.recover and move.placeDc checks).
    r.contribute({
      id: 'sk1.move.more-to-do',
      query: 'move.moreToDo',
      layer: 0,
      apply(v, _ctx, env) {
        if (v) return v;
        const ms = moveState(env);
        if (!ms?.hex) return false;
        const loc = moveLoc(ms)!;
        const canSpend = (u: PieceId, cost: number) => remaining(env, ms, u) >= cost && !inPlaceIllegal(env, ms, cost);
        const smoke = ms.units.some((u) => !ms.smokeTriedBy?.includes(u) && env.query('unit.smoke', { unit: u }, 0) > 0 && canSpend(u, 1));
        const loose = ms.bypass ? [] : unpossessedSwAt(env, loc).filter((w) => !w.tags[PORTAGED]);
        // Only a weapon some unit may try to Recover (full ASL: never a Set DC, ASLRB A23.72, nor one hidden from the mover).
        const recover = loose.some((w) => ms.units.some((u) => !w.tags[RECOVER_TRIED + u] && canSpend(u, 1) && !env.query('recover.unseen', { unit: u, sw: w.id }, false) && !env.query('recover.illegal', { unit: u, sw: w.id }, null)));
        const dc =
          !ms.dcPending &&
          ms.units.some((u) =>
            Object.values(env.state.pieces).some(
              (w) =>
                w.loc.kind === 'held' &&
                w.loc.by === u &&
                sw(env, w)?.type === 'DC' &&
                !ftDcUsedIllegal(env, u) &&
                adjacentLocs(env, loc).some((t) => canSpend(u, env.query('move.cost', { unit: u, from: ms.hex!, to: hexOfLoc(t), viaRoad: false, ...(isGroundLoc(t) ? {} : { loc: t }) }, 0))),
            ),
          );
        return smoke || recover || dc;
      },
    });

    r.contribute({
      id: 'sk1.move.can-start',
      query: 'move.cannotStart',
      layer: 0,
      apply(v, { units, doubleTime, dtUnits, assault }, env) {
        if (v) return v;
        if (units.length === 0) return 'Select units to move';
        if (dtUnits && (!doubleTime || dtUnits.length === 0 || new Set(dtUnits).size !== dtUnits.length || dtUnits.some((u) => !units.includes(u)))) return 'Choose which of the moving units Double Time';
        // An order naming a piece the side cannot have (none, or one its view never held) is refused like any other's.
        for (const id of units) if (!env.state.pieces[id]) return `${id} is not yours`;
        const halted = actionIllegal(env, units);
        if (halted) return halted;
        const where = (id: PieceId) => {
          const l = pieceOf(env, id).loc;
          return l.kind === 'hex' ? locKey(l) : l.kind === 'offboard' ? `off:${l.hex ?? id}` : id;
        };
        // One Location (ASLRB A2.8; the hex in the Starter Kit).
        if (new Set(units.map(where)).size > 1) return 'Units moving together must start in the same hex';
        for (const id of units) {
          const p = env.state.pieces[id];
          if (!p || p.side !== env.state.attacker) return `${id} is not yours`;
          if (!mmc(env, p) && !smc(env, p) && !env.query('move.movable', { piece: id }, false)) return `${id} is not Infantry`;
          if (p.loc.kind !== 'hex' && p.loc.kind !== 'offboard') return `${id} cannot move`;
          if (isBroken(p)) return `${id} is broken`;
          if (isPinned(p)) return `${id} is pinned`;
          // In Melee (a full ASL berserk unit, not in Good Order, still moves: it must charge, ASLRB A15.43).
          if (!isGoodOrder(env, p) && p.tags['berserk'] !== true) return `${id} is in Melee`;
          if (p.tags[T.moved]) return `${id} has already moved this phase`;
          if (p.loc.kind === 'offboard' && (p.tags['entryTurn'] as number | undefined ?? 0) > env.state.turn) return `${id} enters on turn ${p.tags['entryTurn']}`;
          if (p.loc.kind === 'offboard' && (p.loc.edge === 'setup' || hasLeftMap(p))) return `${id} cannot move`;
          if (p.loc.kind === 'offboard' && !p.loc.hex) return `${id} has not been set up offboard`;
          // An Opportunity Firer may not move in the MPh (ASLRB A7.25, A4.1).
          if (fireMarker(p) === 'opp') return `${id} is designated Opportunity Fire: it may not move (ASLRB A7.25)`;
          if (fireMarker(p) || p.tags[T.firedSw]) return `${id} fired in the PFPh`;
          // No Double Time while wounded or CX, nor in the MPh that took the CX counter off (SK1 3.3: the
          // counter "does not affect that unit during that MPh other than prohibiting its use of Double Time").
          const dt = doubleTime && (!dtUnits || dtUnits.includes(id));
          if (dt && wounds(p) > 0) return `${id} cannot Double Time: it is wounded (SK1 3.3)`;
          if (dt && isCx(p)) return `${id} cannot Double Time: it is already CX (SK1 3.3)`;
          if (dt && p.tags['cxPrev'] !== undefined) return `${id} cannot Double Time: it was CX when this MPh began, which bars Double Time this MPh (SK1 3.3)`;
          if (smc(env, p) && ppCarried(env, id) > 2) return `${id}: a SMC may never carry more than 2 PP`;
        }
        if (doubleTime && assault) return 'Assault Movement and Double Time are exclusive';
        return null;
      },
    });

    // ---------------------------------------------------------------- MPh flow
    r.on<{ phase: string }>({
      id: 'sk1.movement.start',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        // CX is removed at the start of the unit's next MPh (SK1 3.3).
        for (const p of Object.values(ctx.state.pieces).filter((x) => x.side === ctx.state.attacker && isCx(x)).sort(byId)) {
          setTags(ctx, p.id, { [T.cx]: null, cxPrev: true });
        }
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });
    r.on<{ phase: string }>({
      id: 'sk1.movement.end',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (moveState(ctx)) finishStack(ctx);
        // Ending the entire phase also finishes every separated subgroup, including its portaged weapons.
        while (waitingMovers(ctx).length) {
          const [next, ...rest] = waitingMovers(ctx);
          ctx.emit('sk1.move.waiting', { stacks: rest });
          ctx.emit('sk1.move.state', { state: next! });
          finishStack(ctx);
        }
        for (const [hex, m] of Object.entries(ctx.state.hexMarkers).sort()) {
          if (m['smoke'] !== undefined) ctx.emit('hex.marker', { hex, key: 'smoke', value: null });
          if (m['residualFp'] !== undefined) ctx.emit('hex.marker', { hex, key: 'residualFp', value: null });
        }
        for (const p of Object.values(ctx.state.pieces).filter((x) => x.tags['cxPrev'] !== undefined).sort(byId)) {
          setTags(ctx, p.id, { cxPrev: null });
        }
        // Per-MPh SW bookkeeping: failed recovery attempts and the once-per-MPh portage limit.
        for (const p of Object.values(ctx.state.pieces).sort(byId)) {
          const keys = Object.keys(p.tags).filter((k) => k === PORTAGED || k.startsWith(RECOVER_TRIED));
          if (keys.length) setTags(ctx, p.id, Object.fromEntries(keys.map((k) => [k, null])));
        }
        // Offboard units due to enter this turn that did not enter are eliminated (unless they may still enter in the APh).
      },
    });

    r.action<MoveAction & { type: 'move.start' }>({
      type: 'move.start',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        if (env.state.phase !== 'MPh' || moveState(env)) return [];
        const out: Omit<MoveAction & { type: 'move.start' }, 'side' | 'decisionId'>[] = [];
        // A unit that may not start on its own may still start by manhandling something it holds
        // (a Quick Set Up Gun, SK4 6.5): the sk2 module's `move.cannotStart` says which.
        const manhandleFor = (p: Piece): PieceId | null => {
          for (const sw of swHeldBy(env.state, p.id))
            if (!env.query('move.cannotStart', { units: [p.id], doubleTime: false, assault: false, manhandle: sw.id }, null)) return sw.id;
          return null;
        };
        const byHex = new Map<string, { p: Piece; manhandle: PieceId | null }[]>();
        for (const p of Object.values(env.state.pieces).sort(byId)) {
          if (p.side !== env.state.attacker || !(mmc(env, p) || smc(env, p))) continue;
          let manhandle: PieceId | null = null;
          if (env.query('move.cannotStart', { units: [p.id], doubleTime: false, assault: false }, null)) {
            manhandle = manhandleFor(p);
            if (!manhandle) continue;
          }
          // Full ASL: units beneath an entrenchment and units on top of it are separate stacks (ASLRB B27.4, A4.12); the
          // Starter Kit has no positions, so its stacks are as before.
          const k = p.loc.kind === 'hex' ? `${locKey(p.loc)}${p.loc.pos?.ent ? '|beneath' : ''}` : `off:${(p.loc.kind === 'offboard' && p.loc.hex) || p.id}`;
          byHex.set(k, [...(byHex.get(k) ?? []), { p, manhandle }]);
        }
        // Full ASL: each start also with Double Time or Assault Movement where the rules allow it (ASLRB A4.5, A4.61).
        const options = env.query('move.startOptionsListed', {}, false);
        const push = (a: { type: 'move.start'; units: PieceId[]; manhandle?: PieceId }) => {
          out.push(a);
          if (!options) return;
          for (const doubleTime of [true, false]) {
            if (!env.query('move.cannotStart', { units: a.units, doubleTime, assault: !doubleTime, ...(a.manhandle ? { manhandle: a.manhandle } : {}) }, null)) out.push({ ...a, ...(doubleTime ? { doubleTime: true } : { assault: true }) });
          }
        };
        for (const ps of byHex.values()) {
          for (const { p, manhandle } of ps) push({ type: 'move.start', units: [p.id], ...(manhandle ? { manhandle } : {}) });
          if (ps.length > 1) {
            // The whole stack: pushing the one Gun among them (a stack cannot push two).
            const guns = [...new Set(ps.map((x) => x.manhandle).filter((g): g is PieceId => !!g))];
            const units = ps.map((x) => x.p.id);
            // Only a stack the rules let start together (the list offers nothing that validation refuses).
            if (guns.length === 0) {
              if (!env.query('move.cannotStart', { units, doubleTime: false, assault: false }, null)) push({ type: 'move.start', units });
            }
            else if (guns.length === 1 && !env.query('move.cannotStart', { units, doubleTime: false, assault: false, manhandle: guns[0]! }, null)) push({ type: 'move.start', units, manhandle: guns[0]! });
          }
        }
        return env.query('move.startList', {}, out as MoveStartOption[]);
      },
      validate: (env, a) =>
        env.state.phase !== 'MPh'
          ? 'Not the Movement Phase'
          : moveState(env)
            ? 'Finish moving the current stack first'
            : env.query('move.cannotStart', { units: a.units, doubleTime: !!a.doubleTime, ...(a.dtUnits ? { dtUnits: a.dtUnits } : {}), assault: !!a.assault, ...(a.manhandle ? { manhandle: a.manhandle } : {}), ...(a.charge ? { charge: a.charge } : {}) }, null),
      resolve(ctx, a) {
        const units = [...a.units].sort();
        const before = ctx.state.pieces;
        // Each unit announces its own Double Time (SK1 3.3): the whole stack, or only the units named.
        const dtUnits = a.doubleTime && a.dtUnits && units.some((u) => !a.dtUnits!.includes(u)) ? [...a.dtUnits].sort() : undefined;
        const dt = { doubleTime: !!a.doubleTime && !dtUnits, ...(dtUnits ? { dtUnits } : {}) };
        const allowance: Record<PieceId, number> = {};
        for (const id of units) {
          allowance[id] = ctx.query('unit.mf', { ...mfCtx(dt, id, units), ...(a.czLeader ? { czLeader: true as const } : {}) }, 0);
        }
        const leaderBonus = units.filter((id) => mmc(ctx, pieceOf(ctx, id)) && units.some((l) => bonusLeader(ctx, l, id)));
        for (const id of units) if (doubleTiming(dt, id)) setTags(ctx, id, { [T.cx]: true });
        restack(ctx, units);
        const tagsBefore = changedTagsSince(before, ctx.state.pieces);
        // A force that enters "having already expended" MF starts its entry move with them spent.
        const spent = Object.fromEntries(
          units.map((u) => {
            const p = pieceOf(ctx, u);
            // Only a number of MF counts: "half" is a vehicle's MP (sk3 entrySpent), never an Infantry unit's MF.
            const mf = p.tags['entryMfSpent'];
            return [u, p.loc.kind === 'offboard' && typeof mf === 'number' ? mf : 0];
          }),
        );
        const first = pieceOf(ctx, units[0]!);
        ctx.emit('sk1.move.state', {
          state: {
            units,
            hex: first.loc.kind === 'hex' ? first.loc.hex : null,
            ...(first.loc.kind === 'hex' && first.loc.level ? { level: first.loc.level } : {}),
            ...(first.loc.kind === 'hex' && first.loc.sub ? { sub: first.loc.sub as SubLoc } : {}),
            off: first.loc.kind === 'offboard' ? (first.loc.hex ?? null) : null,
            allowance,
                spent,
            started: units,
            ...dt,
            assault: !!a.assault,
            hexesEntered: 0,
            // No road bonus where a rule treats roads as Open Ground (SSR).
            roadOnly: ctx.query('move.roadRate', {}, true),
            viaRoad: false,
            mfHere: 0,
            firedHere: {},
            residualDrmHere: null,
            smokeTried: false,
            leaderBonus,
            from: null,
            ...ctx.query('move.startState', { units }, {}),
            // Manhandling a Gun: no road bonus (SK4 6.5); the push steps are the sk2 module's.
            ...(a.manhandle ? { manhandle: { gun: a.manhandle, mustStop: false }, roadOnly: false } : {}),
            cancel: { spent, tags: tagsBefore },
          } satisfies MoveState,
        });
        if (a.manhandle) ctx.proc<(c: Ctx, gun: PieceId, units: PieceId[]) => void>(MANHANDLE_STARTED)(ctx, a.manhandle, units);
        ctx.proc<MoveStartedFn>(MOVE_STARTED)(ctx, a);
        reAskMover(ctx);
      },
    });

    r.action<MoveAction & { type: 'move.step' }>({
      type: 'move.step',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const ms = moveState(env);
        if (!ms || env.state.phase !== 'MPh') return [];
        // The ADJACENT Locations (ASLRB A.8): the neighbouring hexes in the Starter Kit; in full ASL also the other
        // levels of a building hex (B23.4) and, from an upper level, only its own floor of the building (B23.25).
        // From the map also the offboard hexes beyond the edge (exiting, where the scenario allows it).
        const cands = ms.hex ? [...adjacentLocs(env, moveLoc(ms)!), ...exitTargets(env, ms)] : offboardTargets(env, ms);
        // Full ASL Bypass: the stack in Bypass may also enter the obstacle of its hex (ASLRB A4.3).
        if (ms.bypass) cands.push(ms.bypass.hex);
        return [
          ...cands.flatMap((to) => [
            ...(stepRefusal(env, ms, to) ? [] : [{ type: 'move.step', to }]),
            ...(woodsRoadChoice(env, ms, to) && !stepRefusal(env, ms, to, undefined, true) ? [{ type: 'move.step', to, woods: true }] : []),
            // Full ASL: the step straight beneath the entrenchment of the hex (ASLRB B27.4), where a module offers it.
            ...env.query('move.stepVariants', { ms, to }, []).filter((v) => !stepRefusal(env, ms, v.to, undefined, false, undefined, v.beneath, v.noTb, v.mines, v.hexsides)),
          ]),
          ...(ms.hex && !ms.vehicle ? env.query('move.bypassSteps', { ms }, []) : []),
        ];
      },
      validate(env, a) {
        let ms = moveState(env);
        if (!ms) return 'No stack is moving';
        const stopping = a.units ? ms.units.filter((u) => !a.units!.includes(u)) : [];
        if (a.units && (!a.units.length || !a.units.every((u) => ms!.units.includes(u)))) return 'Units are not part of the moving stack';
        if (stopping.length) {
          const why = stopRefusal(env, ms, stopping);
          if (why) return why;
          ms = stackAfterStop(env, ms, stopping);
          if (!ms.units.length) return 'None of them has MF left to go on';
        }
        return stepRefusal(env, ms, a.to, a.declared, !!a.woods, a.bypass, a.beneath, a.noTb, a.mines, a.hexsides);
      },
      resolve(ctx, a) {
        // A split stack finishes moving separately, before any other stack starts (SK1 3.3, ASLRB A4.2).
        const stopping = a.units ? moveState(ctx)!.units.filter((u) => !a.units!.includes(u)) : [];
        if (stopping.length) splitUnits(ctx, moveState(ctx)!, stopping);
        const ms = moveState(ctx)!;
        const cost = ctx.query('move.stepCost', { ms, to: a.to, ...(a.declared !== undefined ? { declared: a.declared } : {}), ...(a.woods ? { woods: true } : {}), ...(a.bypass ? { bypass: a.bypass } : {}), ...(a.beneath ? { beneath: true } : {}), ...(a.noTb ? { noTb: true } : {}), ...(a.mines ? { mines: a.mines } : {}) }, 1);
        // Full ASL Bypass (`asl/bypass.ts`): into Bypass, further round, or into the obstacle of the hex bypassed.
        if (a.bypass || (ms.bypass && hexOfLoc(a.to) === ms.bypass.hex)) {
          ctx.proc<MoveBypassFn>(MOVE_BYPASS)(ctx, ms, a.to, a.bypass, cost);
          return;
        }
        // From the map into an offboard hex: the whole stack exits.
        if (ms.hex && isGroundLoc(a.to) && statics(ctx).map.offboardHex(a.to)) {
          ctx.proc<MoveExitFn>(MOVE_EXIT)(ctx, ms, a.to, cost);
          return;
        }
        if (isGroundLoc(a.to) && statics(ctx).map.offboardHex(a.to)) {
          // Sideways along the edge while still offboard: Open Ground cost (or the hex's own terrain where an
          // SSR says off-board terrain exists), no Defensive First Fire.
          for (const id of ms.units) {
            const l = pieceOf(ctx, id).loc;
            ctx.emit('piece.moved', { id, loc: { kind: 'offboard', edge: l.kind === 'offboard' ? l.edge : undefined, hex: a.to } });
          }
          ctx.emit('sk1.move.state', {
            state: { ...ms, off: a.to, spent: Object.fromEntries(ms.units.map((u) => [u, (ms.spent[u] ?? 0) + cost])), roadOnly: false, mfHere: cost },
          });
          reAskMover(ctx);
          return;
        }
        ctx.proc<MoveEnterFn>(MOVE_ENTER)(ctx, ms, a.to, cost, !!a.woods, a.beneath || a.noTb || a.mines || a.ovr ? { ...(a.beneath ? { ent: true as const } : {}), ...(a.noTb ? { noTb: true as const } : {}), ...(a.mines ? { mineEntry: a.mines, ...(a.hexsides ? { mineSides: a.hexsides } : {}) } : {}), ...(a.ovr ? { ovrNtc: a.ovr } : {}) } : undefined);
      },
    });

    // Splitting preserves the waiting units' MF; explicitly stopping them ends their movement.
    r.action<MoveAction & { type: 'move.split' }>({
      type: 'move.split',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        const ms = moveState(env);
        if (!ms) return 'No stack is moving';
        if (ms.vehicle || ms.manhandle) return 'This stack cannot split';
        if (a.units.length >= ms.units.length) return 'Choose fewer than all the moving units';
        return stopRefusal(env, ms, a.units);
      },
      resolve(ctx, a) {
        splitUnits(ctx, moveState(ctx)!, a.units);
        reAskMover(ctx);
      },
    });

    r.action<MoveAction & { type: 'move.stopUnits' }>({
      type: 'move.stopUnits',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const ms = moveState(env);
        if (!ms || env.state.phase !== 'MPh' || ms.units.length < 2 || ms.dcPending || mustLeaveBypass(env, ms)) return [];
        return ms.units.map((u) => ({ type: 'move.stopUnits', units: [u] })).filter((a) => !stopRefusal(env, ms, a.units));
      },
      validate(env, a) {
        const ms = moveState(env);
        return ms ? stopRefusal(env, ms, a.units) : 'No stack is moving';
      },
      resolve(ctx, a) {
        if (stopUnits(ctx, moveState(ctx)!, a.units)) reAskMover(ctx);
      },
    });

    r.action<MoveAction & { type: 'move.end' }>({
      type: 'move.end',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => (moveState(env) && !mustLeaveBypass(env, moveState(env)!) && !env.query('move.endIllegal', { ms: moveState(env)! }, null) ? [{ type: 'move.end' }] : []),
      validate: (env) => (!moveState(env) ? 'No stack is moving' : mustLeaveBypass(env, moveState(env)!) ? BYPASS_NO_STOP : env.query('move.endIllegal', { ms: moveState(env)! }, null)),
      resolve(ctx) {
        endStack(ctx);
      },
    });

    // Choosing a stack to move is not yet movement: a unit moves by expending MF (ASLRB A4.1, A4.11; SK1 3.3), so
    // until it has spent any the choice may be taken back and the units are free to move later this MPh. Not in
    // `legal()`: it undoes a choice rather than making a move, so the computer opponent never needs it.
    r.action<MoveAction & { type: 'move.cancel' }>({
      type: 'move.cancel',
      decisionKinds: [PHASE_DECISION],
      validate: (env) => cancelRefusal(env),
      resolve(ctx) {
        const ms = moveState(ctx)!;
        for (const [id, tags] of Object.entries(ms.cancel!.tags).sort(([a], [b]) => (a < b ? -1 : 1))) setTags(ctx, id as PieceId, tags);
        ctx.emit('sk1.move.state', { state: null });
        reAskMover(ctx);
      },
    });

    r.action<MoveAction & { type: 'move.smoke' }>({
      type: 'move.smoke',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        const ms = moveState(env);
        if (!ms || !ms.hex) return 'No stack is moving on the map';
        const throws = smokeThrows(a);
        if (throws.length === 0) return 'No Smoke grenade attempt declared';
        if (new Set(throws.map((t) => t.unit)).size !== throws.length) return 'A unit may attempt Smoke only once per MPh';
        // Units moving as a stack spend each MF together, and "need not spend MF for the same purpose": every attempt
        // declared at once is one expenditure of the costliest of them (ASLRB A4.2; SK1 3.3 is silent on stacks).
        const cost = smokeCost(env, ms, throws);
        for (const t of throws) {
          if (!ms.units.includes(t.unit)) return 'Unit is not moving';
          if (!env.query('unit.smoke', { unit: t.unit }, 0)) return 'Unit has no Smoke exponent';
          if (ms.smokeTriedBy?.includes(t.unit)) return 'This unit has already attempted Smoke this MPh';
          if (t.target !== ms.hex && !statics(env).map.neighbors(ms.hex).includes(t.target)) return 'Smoke target must be own or adjacent hex';
          const why = env.query('move.smokeIllegal', { ms, target: t.target }, null);
          if (why) return why;
          // One MF to place Smoke in its own hex, two MF in an adjacent hex (SK1 3.3).
          const left = remaining(env, ms, t.unit);
          if (left < cost) return `Not enough MF: Smoke into ${t.target} costs ${cost} MF (1 MF in its own hex, 2 MF next to it) and ${t.unit} has ${left} left`;
        }
        return inPlaceIllegal(env, ms, cost);
      },
      resolve(ctx, a) {
        const ms = moveState(ctx)!;
        const throws = smokeThrows(a);
        const sixes: PieceId[] = [];
        // Every attempt is rolled and placed before the defender may fire at the expenditure (ASLRB A8.1).
        for (const t of throws) {
          const exponent = ctx.query('unit.smoke', { unit: t.unit }, 0);
          const cx = isCx(pieceOf(ctx, t.unit)) ? 1 : 0;
          // The label names the hex and the dr that places Smoke there (the exponent, -1 if CX), for the log.
          const dr = ctx.roll(`Smoke grenades by ${t.unit} into ${t.target} (dr ≤ ${exponent - cx})`, 1).total;
          const final = dr + cx;
          if (ctx.query('events.optional', {}, false)) ctx.emit('sk1.move.smoke', { unit: t.unit, target: t.target, dr, placed: final <= exponent });
          // Each success is another counter in the hex (ASLRB A24.2: no limit on the number placed).
          if (final <= exponent) ctx.emit('hex.marker', { hex: t.target, key: 'smoke', value: smokeGrenades(ctx.state.hexMarkers[t.target]) + 1 });
          if (dr === 6) sixes.push(t.unit);
        }
        spendInPlace(ctx, ms, smokeCost(ctx, ms, throws), { smokeTried: true, smokeTriedBy: [...(ms.smokeTriedBy ?? []), ...throws.map((t) => t.unit)] });
        // A placement dr of 6 ends that unit's MPh where it stands (SK1 3.3); the rest of the stack may go on.
        if (sixes.length && ctx.query('move.strandedStay', {}, false)) {
          // Full ASL: stranded there, still a target of First Fire at that expenditure and, in Bypass, in the open part of
          // the hex for the rest of its MPh (A24.1, A4.33).
          for (const u of sixes) setTags(ctx, u, { [T.moved]: true });
          strand(ctx, sixes);
        } else if (sixes.length) {
          for (const u of sixes) setTags(ctx, u, { [T.moved]: true });
          const after = moveState(ctx)!;
          const rest = after.units.filter((u) => !sixes.includes(u));
          if (rest.length === 0) {
            finishStack(ctx);
            reAskMover(ctx);
            return;
          }
          ctx.emit('sk1.move.state', { state: { ...after, units: rest } });
        }
        afterMfExpenditure(ctx);
      },
    });

    r.action<MoveAction & { type: 'move.recover' }>({
      type: 'move.recover',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        const ms = moveState(env);
        if (!ms || !ms.hex) return 'No stack is moving on the map';
        if (!ms.units.includes(a.unit)) return 'Unit is not moving';
        // ASLRB A4.44: Recovery only by a non-Bypassing unit.
        if (ms.bypass) return 'A unit in Bypass may not Recover a SW (ASLRB A4.44)';
        if (!unpossessedSwAt(env, moveLoc(ms)!).some((s) => s.id === a.sw) || env.query('recover.unseen', { unit: a.unit, sw: a.sw }, false)) return 'No such unpossessed SW here';
        const s = pieceOf(env, a.sw);
        if (s.tags[RECOVER_TRIED + a.unit]) return 'Already attempted';
        if (s.tags[PORTAGED]) return 'No SW can be portaged more than once per MPh';
        const u = pieceOf(env, a.unit);
        if (gun(env, s) && !isDismantled(s) && !mmc(env, u) && !env.query('gun.smcMans', { gun: s.id, unit: u.id }, false)) return 'Only a MMC may possess a Gun';
        if (smc(env, u) && ppCarried(env, a.unit) + ppOf(env, s) > 2) return 'A SMC may never carry more than 2 PP';
        if (remaining(env, ms, a.unit) < 1) return 'Not enough MF';
        const why = env.query('recover.illegal', { unit: a.unit, sw: a.sw }, null);
        if (why) return why;
        return inPlaceIllegal(env, ms, 1);
      },
      resolve(ctx, a) {
        const ms = moveState(ctx)!;
        const dr = ctx.roll(`Recover ${a.sw}`, 1).total + recoverDrm(ctx, a.unit);
        setTags(ctx, a.sw, { [RECOVER_TRIED + a.unit]: true });
        if (dr < 6) {
          ctx.emit('piece.moved', { id: a.sw, loc: { kind: 'held', by: a.unit } });
          if (pieceOf(ctx, a.sw).side !== ctx.state.attacker) ctx.emit('sk1.sw.owner', { id: a.sw, side: ctx.state.attacker });
          // PP now carried beyond the IPC cost one MF each of the MPh's allowance, the MF already spent included (SK4 4.0
          // "loses one MF for each PP carried in excess"; ASLRB A4.42 EX: "has only three MF left to expend in the MPh").
          // A unit that expends no further MF carries nothing (A4.44): it simply has none left to expend.
          const mf = ctx.query('unit.mf', mfCtx(ms, a.unit, ms.units), 0);
          if (mf < (ms.allowance[a.unit] ?? 0)) ctx.emit('sk1.move.state', { state: { ...ms, allowance: { ...ms.allowance, [a.unit]: mf } } });
        }
        // The MF is the Recovery's own: the weapon was not yet possessed while it was spent (ASLRB A4.41, A4.44).
        spendInPlace(ctx, moveState(ctx)!, 1, {}, [a.sw]);
        afterMfExpenditure(ctx);
      },
    });

    // SK1 4.0: an unbroken unit may drop a SW at no MF cost during its MPh (while moving) or APh.
    r.action<MoveAction & { type: 'move.drop' }>({
      type: 'move.drop',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        const s = env.state.pieces[a.sw];
        if (!s || s.loc.kind !== 'held') return 'Not a carried SW';
        if (isFixedWeapon(env, s)) return 'A vehicular MG is part of its vehicle';
        // The APh, and the MPh before the unit moves: "An unbroken unit may drop possession of a Weapon at no MF cost during
        // its MPh or APh"; dropped "at the start of an allowed phase prior to expending MF", the Weapon was never possessed
        // that phase (SK4 4.0). This is how a unit holding a Gun it cannot move (no QSU) gets free to move.
        const ms = moveState(env);
        if (env.state.phase === 'APh' || (env.state.phase === 'MPh' && !ms)) {
          const holder = pieceOf(env, s.loc.by);
          if (holder.side !== env.state.attacker || holder.loc.kind !== 'hex') return 'Not your unit on the map';
          if (isBroken(holder)) return 'A broken unit cannot drop a SW';
          if (env.state.phase === 'MPh' && holder.tags[T.moved]) return 'That unit has already moved this phase';
          return null;
        }
        if (!ms || !ms.units.includes(s.loc.by)) return 'Not carried by the moving stack';
        return null;
      },
      resolve(ctx, a) {
        const holder = (pieceOf(ctx, a.sw).loc as { by: PieceId }).by;
        // Full ASL: the weapon stays in its holder's position within the Location (beneath a foxhole, on or beneath Wire;
        // ASLRB B27.13, B26.4). Never set in the Starter Kit.
        const hp = pieceOf(ctx, holder).loc;
        const pos = hp.kind === 'hex' && hp.pos ? { pos: hp.pos } : {};
        if (ctx.state.phase === 'APh' || !moveState(ctx)) {
          ctx.emit('piece.moved', { id: a.sw, loc: { ...locationAt(locOf(ctx.state, pieceOf(ctx, holder))!), ...pos } });
          ctx.popDecision();
          askPhaseOwner(ctx, ctx.state.attacker);
          return;
        }
        const ms = moveState(ctx)!;
        ctx.emit('piece.moved', { id: a.sw, loc: ms.hex ? { ...locationAt(moveLoc(ms)!), ...pos } : { kind: 'eliminated' } });
        // Dropping before expending MF means the SW wasn't portaged: recompute allowance.
        if ((ms.spent[holder] ?? 0) === 0) {
          ctx.emit('sk1.move.state', {
            state: { ...ms, allowance: { ...ms.allowance, [holder]: ctx.query('unit.mf', mfCtx(ms, holder, ms.units), 0) } },
          });
        }
        reAskMover(ctx);
      },
    });

    r.action<MoveAction & { type: 'move.placeDc' }>({
      type: 'move.placeDc',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        const ms = moveState(env);
        if (!ms || !ms.hex) return 'No stack is moving on the map';
        const dc = env.state.pieces[a.dc];
        if (!dc || dc.loc.kind !== 'held' || !ms.units.includes(dc.loc.by) || sw(env, dc)?.type !== 'DC') return 'No DC carried by the moving stack';
        // ADJACENT for DC Placement (ASLRB A23.3; in full ASL a pillbox from any adjacent hex and its own, B30.2, B30.31), or
        // full ASL's enemy vehicle in Bypass of the placer's own Location, for one MF (A23.61).
        const sameLoc = placeSameLocation(env, moveLoc(ms)!, a);
        if (!sameLoc && !adjacentFor(env, moveLoc(ms)!, a.target, 'dc')) return 'DC target must be adjacent';
        const cost = sameLoc ? 1 : env.query('move.cost', { unit: dc.loc.by, from: ms.hex, to: hexOfLoc(a.target), viaRoad: false, ...(isGroundLoc(a.target) ? {} : { loc: a.target }) }, 0);
        if (remaining(env, ms, dc.loc.by) < cost) return 'Not enough MF to place the DC';
        if (ms.dcPending) return 'A DC placement is already in progress';
        const ftDcWhy = ftDcUsedIllegal(env, dc.loc.by);
        if (ftDcWhy) return ftDcWhy;
        const placeWhy = env.query('dc.placeIllegal', { placer: dc.loc.by, target: a.target }, null);
        if (placeWhy) return placeWhy;
        const inPlace = inPlaceIllegal(env, ms, cost);
        if (inPlace) return inPlace;
        if (a.vehicle) {
          const v = env.state.pieces[a.vehicle];
          // Only an AFV the placing side can see is named (SK4 4.3 "predesignated"): one hidden from it is refused as an id
          // that names nothing, so the refusal tells no secret.
          if (!v || v.side === a.side || locOf(env.state, v) !== a.target || !isVehicleDef(defOf(env, v)) || v.tags['wreck'] === true || !isVisibleTo(env, v, a.side)) return 'The predesignated AFV is not in the target hex';
        }
        return null;
      },
      resolve(ctx, a) {
        const ms = moveState(ctx)!;
        const placer = (pieceOf(ctx, a.dc).loc as { by: PieceId }).by;
        if (ctx.query('events.optional', {}, false)) ctx.emit('sk1.move.dcAttempt', { dc: a.dc, placer, target: a.target });
        // The attempt uses the DC: the placer's one FT/DC of the Player Turn (ASLRB A22.3).
        setTags(ctx, placer, { [T.ftDcUsed]: a.dc });
        // Against an AFV an MMC first passes a PAATC (SK4 4.3); a failure pins it and the DC stays in hand. Pinned, it
        // "may not move/advance farther during that Player Turn" (ASLRB A7.8): it leaves the moving stack.
        if (a.vehicle && mmc(ctx, pieceOf(ctx, placer)) && !ctx.proc<PaatcFn>(AP.paatc)(ctx, placer, a.vehicle, 'dc')) {
          pruneMovers(ctx);
          reAskMover(ctx);
          return;
        }
        const cost = placeSameLocation(ctx, moveLoc(ms)!, a) ? 1 : ctx.query('move.cost', { unit: placer, from: ms.hex, to: hexOfLoc(a.target), viaRoad: false, ...(isGroundLoc(a.target) ? {} : { loc: a.target }) }, 0);
        spendInPlace(ctx, ms, cost, { dcPending: { dc: a.dc, placer, target: a.target, ...(a.vehicle ? { vehicle: a.vehicle } : {}) } });
        afterMfExpenditure(ctx);
      },
    });

    r.event<{ id: PieceId; side: SideId }>({
      type: 'sk1.sw.owner',
      apply(d, p) {
        d.pieces[p.id]!.side = p.side;
      },
    });

    // ---------------------------------------------------------------- Defensive First Fire
    r.action<Action & { decl: FireDeclaration }>({
      type: 'defFire',
      decisionKinds: [FIRST_FIRE],
      legal(env) {
        const ms = moveState(env);
        if (!ms || !ms.hex) return [];
        const side = otherSide(env.state, env.state.attacker);
        const out: { type: string; decl: FireDeclaration }[] = [];
        const seen = new Set<string>();
        // Full ASL: each also as a Snap Shot at the hexside the stack crossed (ASLRB A8.15).
        const snap = env.query('fire.snapSide', { target: moveLoc(ms)! }, null);
        for (const mode of ['first', 'subsequentFirst', 'fpf'] as FireMode[]) {
          for (const plain of simpleDeclarations(env, side, [moveLoc(ms)!], mode, firstFireTargets(env, ms))) {
            // A SW that cannot make a Snap Shot (an ATR, ...) stays out of the Snap Shot, its holder still firing.
            const snapSw = snap ? plain.sw.filter((id) => !firstFireIllegal(env, ms, { units: [], sw: [id], target: plain.target, snap }, side)) : [];
            const snaps = snap ? [{ ...plain, snap }, ...(snapSw.length < plain.sw.length ? [{ ...plain, sw: snapSw, snap }] : [])] : [];
            // Full ASL Spraying Fire at the moving stack's Location and another (ASLRB A9.52); none in the Starter Kit.
            const sprays = env.query('fire.sprayOptions', { decl: plain, mode, side, moving: firstFireTargets(env, ms) }, [] as FireDeclaration[]);
            // Full ASL Fire Lanes declared with the attack, a spray's too (ASLRB A9.22; Q&A to A9.5); none in the Starter Kit.
            const lanes = [plain, ...snaps, ...sprays].flatMap((decl) => env.query('fire.laneOptions', { decl, mode, side }, [] as FireDeclaration[]));
            for (const decl of [plain, ...snaps, ...sprays, ...lanes]) {
              if (decl.units.length + decl.sw.length === 0 && decl.mol === undefined) continue;
              const key = JSON.stringify(decl);
              if (seen.has(key) || firstFireIllegal(env, ms, decl, side)) continue;
              seen.add(key);
              out.push({ type: 'defFire', decl });
            }
          }
        }
        return out;
      },
      validate(env, a) {
        const ms = moveState(env);
        if (!ms || !ms.hex) return 'Nothing is moving';
        // Full ASL: a stack seen on the ground may be inside a pillbox the firer has not been shown (`fire.targetAs`).
        const target = env.query('fire.targetAs', { target: a.decl.target, side: a.side }, a.decl.target);
        const decl = target === a.decl.target ? a.decl : { ...a.decl, target };
        const view = firstFireView(env, ms, decl.target);
        if (!view) return 'Defensive First Fire must target the moving stack';
        return firstFireIllegal(env, view, decl, a.side);
      },
      resolve(ctx, a0) {
        const ms = moveState(ctx)!;
        const target = ctx.query('fire.targetAs', { target: a0.decl.target, side: a0.side }, a0.decl.target);
        const a = target === a0.decl.target ? a0 : { ...a0, decl: { ...a0.decl, target } };
        const view = firstFireView(ctx, ms, a.decl.target) ?? ms;
        const mode = firstFireMode(ctx, a.decl);
        const targets = firstFireTargets(ctx, view);
        const out = ctx.proc<ResolveFireFn>(FP.resolve)(ctx, a.decl, mode, {
          moving: targets,
          movingInfo: movingInfo(ctx, view),
        });
        recordRofChoice(ctx, a.decl.target, a.decl.sw, out.rofResidual);
        finishDefensiveFire(ctx, [...a.decl.units, ...a.decl.sw, ...directorsOf(a.decl)]);
      },
    });
    r.contribute({
      id: 'sk1.move.firstFire.available',
      query: 'move.firstFireAvailable',
      layer: 0,
      apply(v, { hex, units, side }, env) {
        if (v) return v;
        const moving = moveState(env);
        if (!moving) return false;
        // Units left in Bypass of another hex are judged by that Location's counts (ASLRB A4.32, A4.33).
        const ms = firstFireView(env, moving, hex) ?? moving;
        const hiddenToo = env.query('move.firstFireCountsHidden', {}, true);
        const hidden = (id: PieceId) => env.state.pieces[id]?.tags['hip'] === true;
        return (['first', 'subsequentFirst', 'fpf'] as FireMode[]).some((mode) =>
          simpleDeclarations(env, side, [hex], mode, units).some((d) => {
            if (!hiddenToo && [...d.units, ...d.sw, ...(d.directors ?? []), ...(d.dcThrow !== undefined ? [d.dcThrow] : [])].some(hidden)) return false;
            if (firstFireIllegal(env, ms, d, side)) return false;
            // The hexside of a Snap Shot (full ASL, A8.15) counts only if this declaration, or its units with no SW, may make one.
            const snap = env.query('fire.snapSide', { target: d.target }, null);
            const snapOk = !!snap && (!firstFireIllegal(env, ms, { ...d, snap }, side) || (d.units.length > 0 && !firstFireIllegal(env, ms, { ...d, sw: [], snap }, side)));
            return plausibleLos(env, d, snapOk);
          }),
        );
      },
    });

    // Passing keeps any ROF still being decided on (the weapon stays unmarked, no Residual FP).
    r.action<Action>({
      type: 'defPass',
      decisionKinds: [FIRST_FIRE, ROF_RESIDUAL],
      legal: () => [{ type: 'defPass' }],
      resolve(ctx) {
        if (rofChoices(ctx).length) ctx.emit('sk1.rofChoice', { choices: null });
        ctx.popDecision();
        completeDcPlacement(ctx);
        reAskMover(ctx);
      },
    });

    // ---------------------------------------------------------------- ROF or Residual FP
    // A weapon that kept ROF in Defensive First Fire may give it up to leave the attack's Residual FP
    // instead (SK1 3.3.1, SK4 3.3.5): it is marked as it would have been, the counter goes down, and the
    // defender goes on deciding (other firers, or passing).
    r.action<Action & { type: 'defRofDecline'; sw: PieceId }>({
      type: 'defRofDecline',
      decisionKinds: [FIRST_FIRE, ROF_RESIDUAL],
      legal(env) {
        return rofChoices(env)
          .flatMap((c) => c.pending)
          .filter((sw) => declineAdds(rofDeclineResidual(env, sw)))
          .sort()
          .map((sw) => ({ type: 'defRofDecline' as const, sw }));
      },
      validate(env, a) {
        const p = env.state.pieces[a.sw];
        if (!p || p.side !== a.side) return `${a.sw} is not yours`;
        const r = rofDeclineResidual(env, a.sw);
        if (!r) return `${a.sw} has no ROF to give up`;
        if (!declineAdds(r)) return `${r.hex} already holds as much Residual FP as ${a.sw} would leave`;
        return null;
      },
      resolve(ctx, a) {
        const { hex, residual, also } = rofDeclineResidual(ctx, a.sw)!;
        const choices = rofChoices(ctx)
          .map((c) => (c.pending.includes(a.sw) ? { ...c, pending: c.pending.filter((id) => id !== a.sw), declined: [...c.declined, a.sw].sort() } : c))
          .filter((c) => c.pending.length > 0);
        ctx.emit('sk1.rofChoice', { choices: choices.length ? choices : null });
        if (residual > 0 || !also) {
          ctx.emit('hex.marker', { hex, key: 'residualFp', value: residual });
          ctx.emit('sk1.fire.rofDeclined', { sw: a.sw, hex, residual });
        }
        // Full ASL Spraying Fire: its second Location too (ASLRB A8.24).
        if (also && also.residual > 0) {
          ctx.emit('hex.marker', { hex: also.hex, key: 'residualFp', value: also.residual });
          ctx.emit('sk1.fire.rofDeclined', { sw: a.sw, hex: also.hex, residual: also.residual });
        }
        // Marked as the attack would have marked it (`markFirers`): the marker it earned, or Final Fire
        // for a weapon that was already marked and fired again.
        const p = pieceOf(ctx, a.sw);
        const earned = p.tags[T.rofFired] as string | undefined;
        if (earned !== undefined) setTags(ctx, a.sw, { [T.rofFired]: null, ...(fireMarker(p) ? {} : { [T.fire]: earned }) });
        else if (fireMarker(p) === 'first') setTags(ctx, a.sw, { [T.fire]: 'final' });
        // With nothing left to decide and nothing left to shoot at, the mover gets its turn back.
        const top = ctx.state.decisions[ctx.state.decisions.length - 1];
        if (top?.kind === ROF_RESIDUAL && choices.length === 0) {
          ctx.popDecision();
          completeDcPlacement(ctx);
          reAskMover(ctx);
        }
      },
    });

    // Standing orders: by default an unanswered First Fire opportunity is passed on timeout.
    for (const decisionKind of [FIRST_FIRE, ROF_RESIDUAL]) {
      r.autoResolver({
        id: `sk1.${decisionKind}.timeout-pass`,
        decisionKind,
        resolve: (env, d, reason) => {
          const orders = (env.state.ext['sk1.orders'] as Record<SideId, string> | undefined)?.[d.owner] ?? 'ask';
          if (reason === 'timeout' || orders === 'pass') return { type: 'defPass' };
          return null;
        },
      });
    }
    r.event<{ side: SideId; orders: 'ask' | 'pass' }>({
      type: 'sk1.orders',
      apply(d, p) {
        const o = (d.ext['sk1.orders'] as Record<string, string> | undefined) ?? {};
        o[p.side] = p.orders;
        d.ext['sk1.orders'] = o;
      },
    });
  },
};

// --------------------------------------------------------------------------------------

/**
 * The MF a unit of the moving stack needs to leave the map from `hex` (SK4 3.x: "as if the offboard hex
 * were Open Ground"; the offboard hex's own terrain where an SSR says off-board terrain exists), through
 * the cheapest offboard hex beside it, and the MF it has for that (the road bonus along a road hexside).
 */
export function exitMf(env: QueryEnv, ms: MoveState, unit: PieceId, hex: HexId): { cost: number; left: number } {
  const map = statics(env).map;
  let best: { cost: number; left: number } | null = null;
  for (const o of map.offboard('N,E,S,W')) {
    if (!map.offboardNeighbors(o.id).onboard.includes(hex)) continue;
    const viaRoad = map.roadHexside?.(hex, o.id) ?? false;
    const cost = env.query('move.cost', { unit, from: hex, to: o.id, viaRoad }, 1);
    const left = remaining(env, ms, unit) + (ms.roadOnly && viaRoad ? 1 : 0);
    if (!best || left - cost > best.left - best.cost) best = { cost, left };
  }
  return best ?? { cost: 1, left: remaining(env, ms, unit) };
}

/** MF left for spending other than a move step (Smoke, SW recovery, DC placement): the road bonus only pays for road steps. */
export function remaining(_env: QueryEnv, ms: MoveState, unit: PieceId) {
  return (ms.allowance[unit] ?? 0) - (ms.spent[unit] ?? 0);
}

/** The road bonus has been earned: at least one hex entered, every hexside crossed a road hexside. */
export const roadBonusEarned = (ms: MoveState) => ms.roadOnly && ms.hexesEntered > 0;
/** The stack is on the move by Assault Movement (SK1 3.3): Defensive First Fire at it gets no FFNAM (3.3.1). */
export const assaultMoving = (ms: MoveState) => ms.assault && !ms.vehicle && ms.units.length > 0;

function entryHexes(env: QueryEnv, ms: MoveState): HexId[] {
  // A concealed stack coming on (SK4 8.3) is a "?" in the other side's redacted view: nothing of its to list there.
  const p = env.state.pieces[ms.units[0]!];
  return p ? entryHexesOf(env, p) : [];
}

/** The map hexes an entering piece may come onto the board by: its edge's hexes, cut to the card's ("on or west of J10") where it names them. */
export function entryHexesOf(env: QueryEnv, p: Piece): HexId[] {
  const edge = (p.loc.kind === 'offboard' && p.loc.edge) || (p.tags['entryEdge'] as string | undefined);
  if (!edge) return [];
  const allowed = p.tags['entryHexes'] as string | undefined;
  // A corner hex lies on two edges: listed once.
  const hexes = [...new Set(edge.split(',').flatMap((e) => statics(env).map.edge(e)))];
  return allowed ? hexes.filter((h) => allowed.split(',').includes(h)) : hexes;
}

const EDGE_WORD: Record<string, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };

/**
 * Why an offboard stack may not come onto the map at `to`. A card that names the entry hexes ("along the north
 * edge on or west of J10") leaves the road hex just beyond them looking like the obvious way in, so the refusal
 * quotes the card rather than saying "designated edge" to a stack already sitting on that edge.
 */
function entryRefusal(env: QueryEnv, ms: MoveState, to: HexId): string {
  const map = statics(env).map;
  if (!map.hex(to)) return ms.off ? 'Must move to an adjacent hex' : 'Must enter from the designated edge';
  const p = pieceOf(env, ms.units[0]!);
  const entry = entryHexesOf(env, p);
  if (entry.includes(to)) return `${to} is not next to the stack's offboard position: move along the edge first`;
  return notEntryHex(env, p, to);
}

/** Why map hex `to` is not one of the hexes an entering piece may come on by, in the words of its card where it has them. */
export function notEntryHex(env: QueryEnv, p: Piece, to: HexId): string {
  const force = statics(env).scenario.forces[p.tags['force'] as number];
  // A tactical reserve enters by its SSR's edges, not the force's ("enter on Turn 1 ... along the north edge").
  const reserve = p.tags['reserve'] as string | undefined;
  const rule = force?.setup.kind === 'enter' && !reserve ? force.setup.description : undefined;
  const edge = (p.loc.kind === 'offboard' && p.loc.edge) || (p.tags['entryEdge'] as string | undefined) || '';
  const by = rule
    ? rule.charAt(0).toLowerCase() + rule.slice(1)
    : `it enters along the ${edge.split(',').map((e) => EDGE_WORD[e] ?? e).join(' or ')} edge${reserve ? ` (${reserve})` : ''}`;
  // A recorded entry hex and the edge hexes beside it are few enough to name; a longer stretch reads better in the card's words.
  const allowed = (p.tags['entryHexes'] as string | undefined)?.split(',') ?? [];
  const named = allowed.length > 0 && allowed.length <= 4 ? ` (${allowed.join(', ')})` : '';
  return `${to} is not one of this group's entry hexes${named}: ${by}`;
}

/** From an offboard hex: the entry hexes beside it, or another offboard hex along the same edge. */
function offboardTargets(env: QueryEnv, ms: MoveState): HexId[] {
  if (!ms.off) return entryHexes(env, ms);
  const n = statics(env).map.offboardNeighbors(ms.off);
  const entry = entryHexes(env, ms);
  return [...n.onboard.filter((h) => entry.includes(h)), ...n.offboard];
}

/** Whether a step crosses a road hexside (roads extend offboard, SK1 3.3). */
function roadSideTo(env: QueryEnv, ms: MoveState, to: LocId): boolean {
  // Stairs and upper floors are no road (full ASL; a Starter Kit step is always ground to ground).
  if (!isGroundLoc(to) || ms.level || ms.sub) return false;
  const map = statics(env).map;
  if (ms.hex) return map.roadHexside?.(ms.hex, to) ?? false;
  if (ms.off) return map.roadHexside?.(ms.off, to) ?? false;
  // Offboard with no particular offboard hex: on a road only if the road leaves the map beside `to`.
  const p = pieceOf(env, ms.units[0]!);
  const edge = (p.loc.kind === 'offboard' && p.loc.edge) || (p.tags['entryEdge'] as string | undefined);
  if (!edge) return false;
  return map.offboard(edge).some((o) => map.offboardNeighbors(o.id).onboard.includes(to) && (map.roadHexside?.(o.id, to) ?? false));
}

/**
 * May this step into a Woods-Road or Orchard-Road hex choose between the road and the other terrain? Infantry entering
 * it across a road hexside pay the road rate and are out on the road, or "may always choose to utilize the woods
 * movement rate and receive resultant TEM benefits" (SK1 1.1.1 Woods-Road). A vehicle is always on the road (B13.31).
 * In an Orchard-Road hex both cost one MF; claiming the orchard's non-Open Ground forfeits the road bonus (SK4 1.1.1
 * Roads and Orchard-Road, ASLRB B3.43, B14.6). The `woods` flag of `move.step` makes that choice in either hex.
 */
export function woodsRoadChoice(env: QueryEnv, ms: MoveState, to: LocId): boolean {
  return !ms.vehicle && isGroundLoc(to) && !statics(env).map.offboardHex(to) && (isWoodsRoad(env, to) || isOrchardRoad(env, to)) && roadSideTo(env, ms, to);
}

function stepCost(env: QueryEnv, ms: MoveState, to: LocId, woods = false, noTb = false) {
  const map = statics(env).map;
  const toHex = hexOfLoc(to);
  // Off the map from an exit hex: the offboard hex's cost, at the road rate along a road leaving the map (SK4 3.x).
  if (map.offboardHex(toHex) && ms.hex && !ms.off) {
    const viaRoad = map.roadHexside?.(ms.hex, toHex) ?? false;
    return Math.max(...ms.units.map((u) => env.query('move.cost', { unit: u, from: ms.hex, to: toHex, viaRoad }, 1)));
  }
  // Offboard: Open Ground (SK4 3.x), unless the map gives the hex its printed terrain (SSR); no road there.
  if (map.offboardHex(toHex)) return Math.max(...ms.units.map((u) => env.query('move.cost', { unit: u, from: ms.off ?? null, to: toHex, viaRoad: false }, 1)));
  // Up or down a level within a building hex: one MF, in a printed or inherent stairwell (ASLRB B23.4). Full ASL only:
  // a Starter Kit step always enters another hex.
  if (toHex === ms.hex) return LEVEL_CHANGE_MF;
  // Along an upper floor the costs are the ground level's (B23.421), so a building hex costs its usual MF.
  const roadSide = roadSideTo(env, ms, to) && !woods;
  const loc = isGroundLoc(to) ? {} : { loc: to };
  const off = ms.hex ? undefined : offboardFrom(env, ms, toHex);
  return Math.max(...ms.units.map((u) => env.query('move.cost', { unit: u, from: ms.hex, to: toHex, viaRoad: roadSide, ...loc, ...(off ? { off } : {}), ...(noTb ? { noTb: true } : {}) }, 1)));
}

/**
 * The offboard hex a step onto the map at `to` comes from: the stack's own, or, with no particular offboard hex, one of
 * its entry edge beside `to` that a path runs into (paths extend offboard as roads do, SK1 3.3, SK4 8.2.1).
 */
function offboardFrom(env: QueryEnv, ms: MoveState, to: HexId): HexId | undefined {
  if (ms.off) return ms.off;
  if (!ms.units.length) return undefined;
  const map = statics(env).map;
  const p = pieceOf(env, ms.units[0]!);
  const edge = (p.loc.kind === 'offboard' && p.loc.edge) || (p.tags['entryEdge'] as string | undefined);
  if (!edge) return undefined;
  return map.offboard(edge).find((o) => map.offboardNeighbors(o.id).onboard.includes(to) && (map.pathHexside?.(o.id, to) ?? false))?.id;
}

const BYPASS_NO_STOP = 'Infantry may not end its move in Bypass (ASLRB A4.32): enter the obstacle, or step into a hex at the corner';
/** Full ASL: a stack in Bypass that could still leave it may not end its move or leave units there (ASLRB A4.32). */
const mustLeaveBypass = (env: QueryEnv, ms: MoveState) => !!ms.bypass && ms.units.length > 0 && !ms.halted && env.query('move.bypassMustLeave', { ms }, true);

/** Why a `move.step` is refused: the Bypass rules first where they apply (full ASL), then the ordinary ones. */
function stepRefusal(env: QueryEnv, ms: MoveState, to: LocId, declared?: number, woods = false, bypass?: HexId[], beneath?: true, noTb?: true, mines?: MineEntry, hexsides?: [number, number]): string | null {
  if (bypass || ms.bypass) {
    const why = env.query('move.bypassIllegal', { ms, to, ...(bypass ? { bypass } : {}) }, bypass ? 'There is no Bypass in the Starter Kit rules' : null);
    if (why) return why;
    if (bypass || (ms.bypass && hexOfLoc(to) === ms.bypass.hex)) return null;
  }
  if ((mines || hexsides) && (ms.vehicle ? mines === 'clear' || !!hexsides : false)) return 'Only Infantry clear a minefield (ASLRB B24.74)';
  return stepIllegal(env, ms, to, false, declared, woods, beneath, noTb, mines, hexsides);
}

function stepIllegal(env: QueryEnv, ms: MoveState, to: LocId, pushing = false, declared?: number, woods = false, beneath?: true, noTb?: true, mines?: MineEntry, hexsides?: [number, number]): string | null {
  const map = statics(env).map;
  const toHex = hexOfLoc(to);
  const offTo = map.offboardHex(toHex);
  if (!map.hex(toHex) && !offTo) return 'No such hex';
  // A Gun moves only by manhandling (SK4 4.0, 6.5), declared as the move starts: a unit that picks one up on the way
  // may keep it where it stands or drop it, but goes no further with it.
  // A dismantled mortar is portaged as a SW (full ASL, ASLRB A9.8, C9.2).
  const gunHolder = !pushing && !ms.manhandle && !ms.vehicle ? ms.units.find((u) => swHeldBy(env.state, u).some((w) => gun(env, w) && !isDismantled(w))) : undefined;
  if (gunHolder) return `${gunHolder} possesses a Gun, which moves only by manhandling (SK4 6.5): drop it to go on`;
  if (ms.hex) {
    // Stepping off the map is exiting it: the scenario's exit rules decide, for the whole stack (they check the MF too).
    if (offTo) return ms.halted ? 'The stack has ended its movement' : env.query('move.exitIllegal', { ms, to: toHex }, 'Units may not leave the map');
    // ADJACENT Locations only (ASLRB A.8): the neighbouring hexes in the Starter Kit (one Location each). In full ASL
    // an upper building level is left only by the stairs or along the same floor of the building (B23.25, B23.422).
    if (!adjacentLocs(env, moveLoc(ms)!).includes(to)) {
      if (ms.level) return 'From an upper level a stack may only take the stairs or move along the same floor of its building (ASLRB B23.25)';
      return toHex === ms.hex ? 'That Location is not ADJACENT (ASLRB A.8)' : 'Must move to an adjacent hex';
    }
  } else if (!isGroundLoc(to) || !offboardTargets(env, ms).includes(to)) {
    return entryRefusal(env, ms, toHex);
  }
  if (ms.halted) return 'The stack has ended its movement';
  if (!offTo && !inPlay(env, toHex)) return 'That hex is not in play';
  // A vehicle (SK3) has rules of its own: its Vehicle Covered Arc, MP costs, Bog, one vehicle per hex.
  if (woods && !woodsRoadChoice(env, ms, to)) return 'Only Infantry entering a Woods-Road (or Orchard-Road) hex along the road choose its woods (or orchard)';
  if (ms.vehicle && !isGroundLoc(to)) return parseLoc(to).sub === 'cave' ? 'A vehicle may not enter a Cave' : parseLoc(to).sub === 'pb' ? 'No vehicle may occupy a pillbox (ASLRB B30.111)' : 'A vehicle may never occupy an upper building level (ASLRB B23.4)';
  if (ms.vehicle) return env.query('vehicle.stepIllegal', { ms, to: toHex, ...(declared !== undefined ? { declared } : {}) }, null) ?? (mines ? env.query('move.stepIllegal', { ms, to, mines }, mines ? 'No minefield Trail Break in the Starter Kit' : null) : null);
  if (ms.dcPending) return 'Finish the DC placement first';
  if (ms.manhandle && !isGroundLoc(to)) return parseLoc(to).sub === 'cave' ? 'A Gun may not enter a Cave' : parseLoc(to).sub === 'pb' ? 'No Gun may enter or leave a pillbox during play (ASLRB B30.45)' : 'A Gun may not occupy an upper building level (ASLRB B23.423)';
  if (ms.manhandle && !pushing) return 'The stack is manhandling a Gun: push it (double MF, manhandling DR)';
  // Per Location (ASLRB A4.14): in full ASL an enemy on another level of the hex does not bar this one. A Location
  // holding only a concealed enemy stack may be *attempted* (SK4 8.3.2: both "?" come off and the mover stops short).
  if (knownEnemyAt(env, to, env.state.attacker).length > 0 && !env.query('move.enemyEntryAllowed', { ms, to }, false)) return isGroundLoc(to) && !ms.level ? (ms.sub === 'pb' && hexOfLoc(to) === ms.hex ? 'An enemy unit is in the hex outside the pillbox: a unit inside may only advance out (ASLRB B30.6)' : 'Cannot enter an enemy-occupied hex in the MPh') : parseLoc(to).sub === 'pb' ? 'Enemy Infantry hold the pillbox: no unit may enter it (ASLRB B30.44)' : 'Cannot enter an enemy-occupied Location in the MPh (ASLRB A4.14)';
  if (ms.assault && ms.hexesEntered >= 1) return 'Assault Movement is limited to one hex';
  const extra = env.query('move.stepIllegal', { ms, to, ...(beneath ? { beneath: true } : {}), ...(mines ? { mines } : {}), ...(hexsides ? { hexsides } : {}) }, mines || hexsides ? 'No minefields in the Starter Kit' : null);
  if (extra) return extra;
  // The step's cost with every module's addition (full ASL: the extra MF of a step straight beneath an entrenchment).
  const cost = env.query('move.stepCost', { ms, to, ...(woods ? { woods: true } : {}), ...(beneath ? { beneath: true } : {}), ...(noTb ? { noTb: true } : {}), ...(mines ? { mines } : {}) }, stepCost(env, ms, to, woods, !!noTb));
  // Road bonus is only usable if this step keeps the move on road hexsides (taking the woods of a Woods-Road
  // hex claims its protective benefits and gives up the bonus, SK1 3.3), and never for a step into Smoke:
  // the bonus is forfeited by a unit that "has to pay the extra movement costs for entering Smoke" (SK1 1.1.1).
  const bonusStep = !offTo && roadSideTo(env, ms, to) && !woods && !smokeIn(env, toHex);
  for (const u of ms.units) {
    const left = (ms.allowance[u] ?? 0) + (ms.roadOnly && bonusStep ? 1 : 0) - (ms.spent[u] ?? 0);
    // Must have the MF (SK1 3.3); full ASL's Minimum Move may enter one hex regardless (ASLRB A4.134).
    if (cost > left && !env.query('move.minimumMoveAllowed', { ms, to, unit: u, cost }, false)) return `${u} lacks the MF (${left}) to enter (${cost})`;
  }
  const assaultAll = assaultAllMf(ms, cost);
  if (assaultAll) return assaultAll;
  // Stacking: three squad-equivalents and four SMC per side, per Location (ASLRB A5.1; "a hex", SK4 2.0, where
  // a hex is one Location), "at any time during the move" (SK4 3.3) and so offboard as well: A2.51 has offboard units
  // move "normally" over real hexes, which are Open Ground (no terrain lowers the limit). Full ASL lets the limits be
  // exceeded with penalties (ASLRB A5.1), except a capacity (`stackCap`).
  const here = (offTo ? offboardOccupants(env, to, env.state.attacker) : personnelAt(env, to, env.state.attacker)).filter((p) => !ms.units.includes(p.id));
  const all = [...here, ...ms.units.map((u) => pieceOf(env, u))];
  const se = squadEquivalents(env, all);
  const smcs = all.filter((p) => smc(env, p)).length;
  const limit = offTo ? stackCap(env, to, env.state.attacker, true) : stackCap(env, to, env.state.attacker);
  if (!limit) return null;
  if (se > limit.se) return `Stacking limit: ${limit.se} squad-equivalents${limit.note ? ` (${limit.note})` : ''}`;
  if (smcs > limit.smc) return `Stacking limit: ${limit.smc} SMC${limit.note ? ` (${limit.note})` : ''}`;
  return null;
}

/** A stacking limit: squad-equivalents and SMC per side (see the `'stack.limit'` query). */
export interface StackLimit {
  se: number;
  smc: number;
  note?: string;
  capacity?: boolean;
}

/** The Infantry stacking limit of a hex for a side (SK4 2.0; PTO terrain may lower it). */
export const stackLimit = (env: QueryEnv, hex: HexId, side: SideId): StackLimit => env.query('stack.limit', { hex, side }, OPEN_STACK_LIMIT);

/**
 * The stacking limit that refuses an entry in play into Location `hex` (`offboard`: an offboard hex, Open Ground), or
 * null where none does (see the `'stack.cap'` query).
 */
export function stackCap(env: QueryEnv, hex: LocId, side: SideId, offboard = false): StackLimit | null {
  const limit = offboard ? OPEN_STACK_LIMIT : stackLimit(env, hex, side);
  return env.query('stack.cap', { hex, side, limit, ...(offboard ? { offboard: true } : {}) }, limit);
}

/** The Infantry stacking limit with no terrain to lower it, as offboard (SK4 2.0, 3.3; ASLRB A5.1). */
export const OPEN_STACK_LIMIT: StackLimit = { se: 3, smc: 4 };

/** The side's Personnel waiting in an offboard hex (`except` left out). */
export const offboardOccupants = (env: QueryEnv, hex: HexId, side: SideId, except: Iterable<PieceId> = []): Piece[] => {
  const skip = new Set(except);
  return Object.values(env.state.pieces).filter((p) => p.side === side && p.loc.kind === 'offboard' && p.loc.hex === hex && !skip.has(p.id) && !!(mmc(env, p) || smc(env, p)));
};

/**
 * Assault Movement is a move of one hex that "does not take all of the unit's MF" (SK1 3.3; ASLRB A4.61): no step and
 * nothing spent in place (Smoke grenades, Recovery, a DC) may bring a unit of the stack to its whole allowance.
 */
export function assaultAllMf(ms: MoveState, cost: number): string | null {
  if (!ms.assault) return null;
  return ms.units.some((u) => (ms.spent[u] ?? 0) + cost >= (ms.allowance[u] ?? 0)) ? 'Assault Movement may not use all MF (SK1 3.3)' : null;
}

/**
 * Why `cost` MF spent in place (Smoke grenades, a Recovery, a DC, into or out of an entrenchment) is refused, or null.
 * - Assault Movement: in the Starter Kit nothing spent may take a unit's whole allowance (SK1 3.3); in full ASL a MF
 *   spent within the Location may, and voids Assault Movement for the rest of the MPh (ASLRB A4.61 EXC; `spendInPlace`).
 * - Bypass: the expenditure may not leave a stack that could have left Bypass unable to (ASLRB A4.32 "may not
 *   voluntarily end its move using Bypass"): spending its last MF in place there would end it in Bypass.
 */
export function inPlaceIllegal(env: QueryEnv, ms: MoveState, cost: number): string | null {
  if (!env.query('move.assaultInPlaceAllMf', {}, false)) {
    const all = assaultAllMf(ms, cost);
    if (all) return all;
  }
  if (mustLeaveBypass(env, ms) && !mustLeaveBypass(env, afterInPlace(env, ms, cost))) return BYPASS_NO_STOP_IN_PLACE;
  return null;
}

const BYPASS_NO_STOP_IN_PLACE = 'With the MF left the stack could not end its move outside Bypass: Infantry may not end its move in Bypass (ASLRB A4.32)';

/** Assault Movement is voided by a MF spent within the Location that uses a unit's last MF (full ASL, ASLRB A4.61 EXC). */
const voidsAssault = (env: QueryEnv, ms: MoveState, cost: number) =>
  ms.assault && ms.units.some((u) => (ms.spent[u] ?? 0) + cost >= (ms.allowance[u] ?? 0)) && env.query('move.assaultInPlaceAllMf', {}, false);

/** The moving stack after `cost` MF spent in place (the MF only; `spendInPlace` emits it). */
function afterInPlace(env: QueryEnv, ms: MoveState, cost: number): MoveState {
  return { ...ms, spent: Object.fromEntries(ms.units.map((u) => [u, (ms.spent[u] ?? 0) + cost])), ...(voidsAssault(env, ms, cost) ? { assault: false } : {}) };
}

/** SK1 3.3, ASLRB A24.1: one MF to place Smoke in the stack's own hex (Location), two in an adjacent (ADJACENT) one. */
function smokeCost(env: QueryEnv, ms: MoveState, throws: SmokeThrow[]): number {
  return throws.some((t) => env.query('move.smokeAdjacent', { ms, target: t.target }, t.target !== ms.hex)) ? 2 : 1;
}

export function spendInPlace(ctx: Ctx, ms: MoveState, cost: number, patch: Partial<MoveState>, exempt: PieceId[] = []) {
  if (cost > 0) ctx.proc<MoveSpentFn>(MOVE_SPENT)(ctx, ms.units, exempt);
  // A new expenditure: the trench-to-trench mark of the last one (full ASL, ASLRB B27.54) is over.
  const { trenchMove: _trench, tb: _tb, mineEntry: _mineEntry, mineSides: _mineSides, ...base } = ms;
  void _trench;
  void _tb;
  void _mineEntry;
  void _mineSides;
  ctx.emit('sk1.move.state', {
    state: {
      ...base,
      ...(voidsAssault(ctx, ms, cost) ? { assault: false } : {}),
      ...patch,
      spent: Object.fromEntries(ms.units.map((u) => [u, (ms.spent[u] ?? 0) + cost])),
      mfHere: ms.mfHere + cost,
      ...(ms.hex && cost > 0 ? { trail: [...(ms.trail ?? []), { hex: ms.hex, mp: cost }] } : {}),
    },
  });
}

export function movingInfo(env: QueryEnv, ms: MoveState): NonNullable<FireAttackCtx['moving']> {
  // Units broken here by Defensive First Fire are still subject to FFNAM/FFMO, and no longer using Assault
  // Movement; units pinned here are not subject to them while pinned (SK1 3.3.1). The DRM is the attack's, so
  // it goes by the targets as a whole: Assault Movement while any target is still moving, none if all are pinned.
  const targets = firstFireTargets(env, ms).map((u) => pieceOf(env, u));
  const assault = ms.assault && (ms.units.length > 0 || targets.some((p) => !isBroken(p)));
  const pinned = !!ms.stopped?.length && targets.length > 0 && targets.every((p) => isPinned(p) && !isBroken(p));
  return { assault, viaRoadIntoWoodsRoad: ms.viaRoad && !!ms.hex && isWoodsRoad(env, ms.hex), ...(ms.viaRoad && ms.hex && isOrchardRoad(env, ms.hex) ? { viaRoadIntoOrchardRoad: true } : {}), ...(ms.trenchMove ? { noFfnamFfmo: true } : {}), ...(ms.manhandle || ms.hazardous ? { hazardous: true } : {}), ...(ms.vehicle ? { vehicle: true } : {}), ...(pinned ? { pinned: true } : {}), from: ms.from ?? null };
}

/** Procedure run when a stack starts manhandling a Gun: (ctx, gun, units). Registered by the SK2 manhandling module. */
export const MANHANDLE_STARTED = 'sk1.move.manhandleStarted';
/** (ctx, start) => void: after a stack has started its move (full ASL: a berserk charge drops its SW, ASLRB A15.431); nothing in the Starter Kit. */
export const MOVE_STARTED = 'sk1.move.started';
export type MoveStartedFn = (ctx: Ctx, start: MoveStartOption) => void;

/**
 * Procedure that moves a stack into a map Location it has paid for: (ctx, moveState, to, cost). `to` is a LocId (the hex
 * id at ground level; vehicles stay at ground level). SK2's HIP wraps it.
 */
export const MOVE_ENTER = 'sk1.move.enter';
export type MoveEnterFn = (ctx: Ctx, ms: MoveState, to: LocId, cost: number, woods?: boolean, extra?: Partial<MoveState>) => void;
/**
 * Procedure for a full ASL Bypass step (`asl/bypass.ts`): (ctx, moveState, to, bypass hexsides or none, cost). With
 * `bypass` it puts the stack in Bypass of `to` or takes it further round; without, the stack in Bypass enters the
 * obstacle of its hex. Not registered in the Starter Kit, which never offers such a step.
 */
export const MOVE_BYPASS = 'sk1.move.bypass';
export type MoveBypassFn = (ctx: Ctx, ms: MoveState, to: LocId, bypass: HexId[] | undefined, cost: number) => void;
/** Procedure run once the stack stands in its new hex, before Defensive First Fire is offered: (ctx, moveState after the step). SK3's Bog Check wraps it. */
export const MOVE_ENTERED = 'sk1.move.entered';
export type MoveEnteredFn = (ctx: Ctx, ms: MoveState) => void;
/** Procedure for a stack stepping off the map into offboard hex `to` at `cost` MF: (ctx, ms, to, cost). The scenario's exit rules provide it. */
export const MOVE_EXIT = 'sk1.move.exit';
export type MoveExitFn = (ctx: Ctx, ms: MoveState, to: HexId, cost: number) => void;

/** The offboard hexes beyond the moving stack's hex (the hexes a step off the map would enter). */
export function exitTargets(env: QueryEnv, ms: Pick<MoveState, 'hex' | 'off'>): HexId[] {
  if (!ms.hex || ms.off) return [];
  const map = statics(env).map;
  const hex = ms.hex;
  return map
    .offboard('N,E,S,W')
    .filter((o) => map.offboardNeighbors(o.id).onboard.includes(hex))
    .map((o) => o.id);
}

/**
 * Procedure run as the moving stack spends MF/MP (a step, or an expenditure in place): (ctx, units spending, weapons not
 * yet possessed while it was spent: the one a Recovery took). A no-op unless a module records it (full ASL: which
 * weapons moved, ASLRB A4.41).
 */
export const MOVE_SPENT = 'sk1.move.spent';
export type MoveSpentFn = (ctx: Ctx, units: PieceId[], exempt: PieceId[]) => void;

/**
 * Procedures that may hold the move up for a decision of their own, returning true when they did: before the First Fire
 * at an expenditure (after its Residual FP attack), and before the mover gets the decision back. False in the Starter Kit.
 */
export const MOVE_BEFORE_FIRST_FIRE = 'sk1.move.beforeFirstFire';
export const MOVE_BEFORE_RESUME = 'sk1.move.beforeResume';
/** After a Defensive First Fire attack, before the next opportunity is offered: true when a module holds the flow (`resumeFirstFire`). */
export const MOVE_AFTER_DEFENSIVE_FIRE = 'sk1.move.afterDefensiveFire';
export type MoveHoldFn = (ctx: Ctx) => boolean;

/** Procedure that finishes the moving stack (its units have moved): (ctx). SK3 wraps it for a vehicle's Motion. */
export const MOVE_FINISH = 'sk1.move.finish';
export type MoveFinishFn = (ctx: Ctx) => void;

/**
 * Procedure run as the moving stack leaves its hex with units of it left there broken, pinned or stranded in Bypass: their
 * MPh ends as the others move on ("a broken unit's MPh ends as soon as another unit moves", ASLRB A7.83; A8.1), so they are
 * no longer First Fire targets and are in the obstacle from then on (A4.32, A4.33): (ctx, the stack before the step, those
 * units). Full ASL only: the Starter Kit has no Bypass.
 */
export const MOVE_LEFT_IN_BYPASS = 'sk1.move.leftInBypass';
export type MoveLeftInBypassFn = (ctx: Ctx, ms: MoveState, units: PieceId[]) => void;

/** The units of `stoppedBypass` still on the map in the stack's hex (ASLRB A4.32, A4.33). */
const stoppedInBypass = (env: QueryEnv, ms: MoveState): PieceId[] =>
  !ms.hex || !ms.stoppedBypass ? [] : Object.keys(ms.stoppedBypass).filter((u) => env.state.pieces[u]?.loc.kind === 'hex' && hexOfLoc(locOf(env.state, env.state.pieces[u]!)!) === ms.hex).sort();

/**
 * The moving stack as First Fire at `target` sees it: the stack itself in its own Location, null elsewhere. Units it left
 * behind broken or pinned are no longer targets once it moves on (ASLRB A8.1, A7.83).
 */
export function firstFireView(_env: QueryEnv, ms: MoveState, target: LocId): MoveState | null {
  return ms.hex && moveLoc(ms) === target ? ms : null;
}

/** The Locations Defensive First Fire may target now: the moving stack's. */
export function firstFireLocations(_env: QueryEnv, ms: MoveState): LocId[] {
  return ms.hex ? [moveLoc(ms)!] : [];
}

/** The First Fire targets in `target`: the moving stack's (`firstFireTargets`), or units left in Bypass there. */
export const firstFireTargetsAt = (env: QueryEnv, ms: MoveState, target: LocId): PieceId[] => {
  const v = firstFireView(env, ms, target);
  return v ? firstFireTargets(env, v) : [];
};

function enterHex(ctx: Ctx, ms: MoveState, toLoc: LocId, cost: number, woods = false, extra?: Partial<MoveState>) {
  const to = hexOfLoc(toLoc);
  const level = levelOfLoc(toLoc);
  const sub = parseLoc(toLoc).sub;
  // Into the woods of a Woods-Road hex: off the road from here on, as far as the road bonus goes (SK1 3.3).
  const roadSide = roadSideTo(ctx, ms, toLoc) && !woods;
  const viaRoad = roadSide && (isRoadHex(ctx, to) || isWoodsRoad(ctx, to));
  // Entering Smoke forfeits the road bonus for the MPh (SK1 1.1.1), though the unit is still on the road
  // for the Woods-Road TEM rule.
  const bonusStep = roadSide && !smokeIn(ctx, to);
  for (const id of ms.units) {
    ctx.emit('piece.moved', { id, loc: locationAt(toLoc) });
    // SK1 4.0: no SW can be portaged more than once per MPh.
    for (const s of swHeldBy(ctx.state, id).sort(byId)) if (!s.tags[PORTAGED]) setTags(ctx, s.id, { [PORTAGED]: true });
  }
  ctx.proc<MoveSpentFn>(MOVE_SPENT)(ctx, ms.units, []);
  // Full ASL: units left broken, pinned or stranded in Bypass end their MPh as the others move on (ASLRB A7.83, A4.32, A4.33).
  const leftInBypass = stoppedInBypass(ctx, ms);
  if (leftInBypass.length) ctx.proc<MoveLeftInBypassFn>(MOVE_LEFT_IN_BYPASS)(ctx, ms, leftInBypass);
  // A new Location: its MF and First Fire counts start afresh (ASLRB A8.12). `level` only above ground, never 0.
  // Units stopped in the old one stay behind: their MPh ends as the others move on (SK1 3.3.1).
  // A Bypass (full ASL) ends with its hex: the stack is out of it, or (`extra`) in Bypass of the next.
  const { level: _was, sub: _in, stopped: _left, bypass: _round, stoppedBypass: _strand, ent: _ent, trenchMove: _trench, tb: _tb, noTb: _noTb, assaultVoided: _voided, mineEntry: _mineEntry, mineSides: _mineSides, mineTbIn: _mineTbIn, dcPlacedHere: _placed, ...rest } = ms;
  const next: MoveState = {
    ...rest,
    from: ms.hex,
    hex: to,
    off: null,
    spent: Object.fromEntries(ms.units.map((u) => [u, (ms.spent[u] ?? 0) + cost])),
    hexesEntered: ms.hexesEntered + 1,
    roadOnly: ms.roadOnly && bonusStep,
    viaRoad,
    mfHere: cost,
    firedHere: {},
    residualDrmHere: null,
    trail: [...(ms.trail ?? []), { hex: to, mp: cost }],
    ...(level ? { level } : {}),
    ...(sub ? { sub } : {}),
    ...extra,
  };
  // A step's request (decline a Trail Break) is never kept in the state.
  delete next.noTb;
  ctx.emit('sk1.move.state', { state: next });
  ctx.proc<MoveEnteredFn>(MOVE_ENTERED)(ctx, next);
  afterMfExpenditure(ctx);
}

/** Pieces of the movement machinery the SK2 manhandling module drives directly. */
export const moveInternals = {
  stepCost: (env: QueryEnv, ms: MoveState, to: HexId) => stepCost(env, ms, to),
  stepIllegal: (env: QueryEnv, ms: MoveState, to: HexId) => stepIllegal(env, ms, to, true),
  afterMfExpenditure: (ctx: Ctx) => afterMfExpenditure(ctx),
  finishStack: (ctx: Ctx) => finishStack(ctx),
  endStack: (ctx: Ctx) => endStack(ctx),
  reAskMover: (ctx: Ctx) => reAskMover(ctx),
  spendInPlace: (ctx: Ctx, ms: MoveState, cost: number, patch: Partial<MoveState>) => spendInPlace(ctx, ms, cost, patch),
  roadSideTo: (env: QueryEnv, ms: MoveState, to: HexId) => roadSideTo(env, ms, to),
  offerFirstFire: (ctx: Ctx) => offerFirstFire(ctx),
  offboardTargets: (env: QueryEnv, ms: MoveState) => offboardTargets(env, ms),
  entryHexes: (env: QueryEnv, ms: MoveState) => entryHexes(env, ms),
  remaining: (ms: MoveState, unit: PieceId) => (ms.allowance[unit] ?? 0) - (ms.spent[unit] ?? 0),
  pruneMovers: (ctx: Ctx) => pruneMovers(ctx),
  /** Why the moving stack may not step into `to` (every rule `move.step` checks), or null. */
  stepRefusal: (env: QueryEnv, ms: MoveState, to: LocId, woods = false) => stepRefusal(env, ms, to, undefined, woods),
  enter: (ctx: Ctx, ms: MoveState, to: LocId, cost: number, extra?: Partial<MoveState>) => ctx.proc<MoveEnterFn>(MOVE_ENTER)(ctx, ms, to, cost, false, extra),
};

/**
 * Full ASL: `units` are stranded where they stand (A24.1). They join `stopped` (and, in Bypass, `stoppedBypass`, A4.33); with
 * nobody left to move on, the stack is halted there, the DEFENDER still to have his say on the expenditure.
 */
function strand(ctx: Ctx, units: PieceId[]) {
  const ms = moveState(ctx)!;
  const rest = ms.units.filter((u) => !units.includes(u));
  const stopped = [...new Set([...(ms.stopped ?? []), ...units])];
  const stoppedBypass = ms.bypass ? { ...ms.stoppedBypass, ...Object.fromEntries(units.filter((u) => !ms.stoppedBypass?.[u]).map((u) => [u, [...ms.bypass!.sides]])) } : undefined;
  const next: MoveState = { ...ms, units: rest, stopped, ...(stoppedBypass ? { stoppedBypass } : {}), ...(rest.length ? {} : { halted: true, ending: true, dcPending: undefined }) };
  ctx.emit('sk1.move.state', { state: next });
}

/** Units still able to move: drop broken/pinned/eliminated units from the moving stack. */
function pruneMovers(ctx: Ctx) {
  const current = moveState(ctx);
  if (!current) return;
  let ms: MoveState = current;
  const alive = ms.units.filter((u) => {
    const p = ctx.state.pieces[u];
    return p && p.loc.kind !== 'eliminated';
  });
  const movers = alive.filter((u) => {
    const p = pieceOf(ctx, u);
    return !isBroken(p) && !isPinned(p);
  });
  for (const u of alive.filter((x) => !movers.includes(x))) setTags(ctx, u, { [T.moved]: true });
  // A SMC wounded on the way "is reduced to three MF ... and cannot Double Time" (SK1 3.3): his allowance
  // drops to a wounded SMC's at once, and he is finished if he has already spent more than that, and also pinned
  // (ASLRB A17.2; SK1 is silent).
  const capped = { ...ms.allowance };
  const walking = movers.filter((u) => {
    const p = pieceOf(ctx, u);
    if (!smc(ctx, p) || wounds(p) === 0) return true;
    const cap = ctx.query('unit.mf', { unit: u, stack: movers, doubleTime: false }, 0);
    if (cap < (capped[u] ?? 0)) capped[u] = cap;
    // One who has just spent his last MF stays in the stack at 0 MF, a target in that Location like any unit that
    // used up its MF there (SK1 3.3.1), until his move is ended.
    if ((ms.spent[u] ?? 0) <= capped[u]!) return true;
    if ((ms.spent[u] ?? 0) > cap) ctx.proc<UnitFn>(MP.pin)(ctx, u, 'wound');
    setTags(ctx, u, { [T.moved]: true });
    for (const sw of swHeldBy(ctx.state, u)) setTags(ctx, sw.id, { [T.moved]: true });
    return false;
  });
  if (ms.dcPlacedHere && !placerStands(ctx, ms.dcPlacedHere.placer)) {
    undoDcPlacement(ctx, ms);
    ms = { ...ms, dcPlacedHere: undefined };
  }
  // A leader pinned, broken, killed or stopped by a wound on the way takes the leader bonus with him.
  const { units: going, allowance } = withoutLeaderBonus(ctx, ms, walking, capped);
  // A broken/pinned DC placer cancels the placement (SK1 4.3, ASLRB A23.3). One that has only run out of MF (its
  // leader's bonus lost after the MF for the placement was spent) still places it.
  const dcPending = ms.dcPending && movers.includes(ms.dcPending.placer) ? ms.dcPending : undefined;
  // Units broken or pinned by Defensive First Fire move no further, but "can be fired upon again in [their]
  // current location by other Defensive First Fire attacks" (SK1 3.3.1, ASLRB A8.14) until another unit moves.
  // Full ASL: units stranded by the loss of the leader bonus stay targets there too (A4.33; `move.strandedStay`).
  // A placer stopped that way stays one, as the placement is made at that expenditure.
  const stranded = ctx.query('move.strandedStay', {}, false) ? walking.filter((u) => !going.includes(u)) : [];
  const placerStays = dcPending && !going.includes(dcPending.placer) ? [dcPending.placer] : [];
  const halt = [...alive.filter((u) => !movers.includes(u)), ...stranded, ...placerStays];
  const stopped = [...(ms.stopped ?? []), ...halt].filter((u, i, all) => all.indexOf(u) === i && ctx.state.pieces[u]?.loc.kind === 'hex');
  // Full ASL: a unit broken or pinned in Bypass stays in the open part of the hex for the rest of its MPh, open to fire
  // traced to the hexsides it went along (ASLRB A4.32, A4.33).
  const stoppedBypass = ms.bypass
    ? { ...ms.stoppedBypass, ...Object.fromEntries(halt.filter((u) => !ms.stoppedBypass?.[u]).map((u) => [u, [...ms.bypass!.sides]])) }
    : undefined;
  if (going.length === 0) {
    // Nobody left to move on: the move ends here once the defender has had his follow-up shots (`halted`).
    const halted = ms.hex && stopped.length ? { ...ms, units: [], allowance, stopped, ...(stoppedBypass ? { stoppedBypass } : {}), halted: true, ending: true, dcPending } : null;
    ctx.emit('sk1.move.state', { state: halted });
    return;
  }
  ctx.emit('sk1.move.state', { state: { ...ms, units: going, allowance, ...(stopped.length ? { stopped } : {}), ...(stoppedBypass ? { stoppedBypass } : {}), ...(dcPending ? { dcPending } : { dcPending: undefined }) } });
}

/**
 * The units going on from a moving stack. MMC that no longer have a leader with them lose the
 * leader bonus: it needs them to begin and end the MPh with him, moving in a combined stack (SK1
 * 3.3, ASLRB A4.12). Each falls back to its own allowance, and stops if it has already spent more than that. One that
 * has spent exactly that stays in the stack at 0 MF: the expenditure that used its last MF was made in the defender's
 * LOS, so the defender may still halt it there and fire (SK1 3.3.1: "Any time a unit or stack expends MF in the LOS of a
 * Good Order DEFENDER unit"), and its move ends when the attacker ends it, as for any stack out of MF. Full ASL strands
 * it there instead (`move.strandedStay`, A4.33), which keeps it a target in the same way.
 */
function withoutLeaderBonus(ctx: Ctx, ms: MoveState, units: PieceId[], allowance: Record<PieceId, number> = { ...ms.allowance }): { units: PieceId[]; allowance: Record<PieceId, number> } {
  const split = leaderBonusSplit(ctx, ms, units, allowance);
  for (const u of split.stopped) {
    setTags(ctx, u, { [T.moved]: true });
    for (const s of swHeldBy(ctx.state, u)) setTags(ctx, s.id, { [T.moved]: true });
  }
  return { units: split.units, allowance: split.allowance };
}

/** Why `stopping` may not stop where the moving stack stands while the rest go on (SK1 3.3). */
function stopRefusal(env: QueryEnv, ms: MoveState, stopping: PieceId[]): string | null {
  if (ms.dcPending) return 'Finish the DC placement first';
  if (mustLeaveBypass(env, ms)) return BYPASS_NO_STOP;
  if (stopping.length === 0) return 'Choose the units that stop here';
  if (!stopping.every((u) => ms.units.includes(u))) return 'Units are not part of the moving stack';
  return env.query('move.stopIllegal', { ms, stopping }, null);
}

/** The stack going on once `stopping` have stopped (SK1 3.3), with nothing set. */
function stackAfterStop(env: QueryEnv, ms: MoveState, stopping: PieceId[]): MoveState {
  const { units, allowance } = leaderBonusSplit(env, ms, ms.units.filter((u) => !stopping.includes(u)));
  return { ...ms, units, allowance };
}

const WAITING_MOVERS = 'sk1.move.waiting';
const waitingMovers = (env: QueryEnv): MoveState[] => (env.state.ext[WAITING_MOVERS] as MoveState[] | undefined) ?? [];

/** A separated subgroup waits for the active subgroup to finish, retaining its expenditure history (A4.2). */
function splitUnits(ctx: Ctx, ms: MoveState, waiting: PieceId[]) {
  const held = leaderBonusSplit(ctx, ms, waiting);
  const going = withoutLeaderBonus(ctx, ms, ms.units.filter((u) => !waiting.includes(u)));
  // A subgroup cannot cancel back to the original stack, recover its leader bonus, or start with fresh MF.
  const deferred: MoveState = {
    ...ms, units: held.units, allowance: held.allowance, cancel: undefined,
    stopped: undefined, stoppedBypass: undefined,
  };
  for (const u of held.stopped) {
    setTags(ctx, u, { [T.moved]: true });
    for (const s of swHeldBy(ctx.state, u)) setTags(ctx, s.id, { [T.moved]: true });
  }
  if (deferred.units.length) ctx.emit('sk1.move.waiting', { stacks: [deferred, ...waitingMovers(ctx)] });
  ctx.emit('sk1.move.state', { state: { ...ms, ...going, cancel: undefined } });
  if (!going.units.length) endStack(ctx);
}

/** Resume only after the preceding subgroup and its last Defensive First Fire window have finished. */
function resumeWaitingMovers(ctx: Ctx) {
  while (!moveState(ctx) && waitingMovers(ctx).length) {
    const [next, ...rest] = waitingMovers(ctx);
    ctx.emit('sk1.move.waiting', { stacks: rest });
    // Earlier expenditures already had their firing windows. A new subgroup gets its own expenditure identity,
    // so two branches taking their second step are not mistaken for the same target by the Mandatory FG rule.
    ctx.emit('sk1.move.state', { state: { ...next!, stack: undefined, mfHere: 0, firedHere: {}, firedNow: undefined } });
    pruneMovers(ctx);
    if (moveState(ctx)?.halted) finishStack(ctx);
  }
}

/**
 * `stopping` end their move where the stack stands, with what they hold (SK1 3.3: a moving stack may break up during
 * the MPh); the rest go on. Whether any do: with none left the stack's move is over.
 */
function stopUnits(ctx: Ctx, ms: MoveState, stopping: PieceId[]): boolean {
  for (const u of stopping) {
    setTags(ctx, u, { [T.moved]: true });
    for (const s of swHeldBy(ctx.state, u)) setTags(ctx, s.id, { [T.moved]: true });
  }
  const { units: remaining, allowance } = withoutLeaderBonus(ctx, ms, ms.units.filter((u) => !stopping.includes(u)));
  if (remaining.length === 0) {
    endStack(ctx);
    return false;
  }
  ctx.emit('sk1.move.state', { state: { ...ms, units: remaining, allowance } });
  return true;
}

/** `withoutLeaderBonus` with nothing set: the units going on, their allowances, and those that stop for want of MF. */
function leaderBonusSplit(env: QueryEnv, ms: MoveState, units: PieceId[], allowance: Record<PieceId, number> = { ...ms.allowance }): { units: PieceId[]; allowance: Record<PieceId, number>; stopped: PieceId[] } {
  const lacking = units.filter((x) => ms.leaderBonus.includes(x) && !units.some((l) => bonusLeader(env, l, x)));
  if (units.some((u) => isLeader(env, u)) && !lacking.length) return { units, allowance, stopped: [] };
  const strands = lacking.length > 0 && env.query('move.strandedStay', {}, false);
  const stopped: PieceId[] = [];
  for (const u of lacking) {
    allowance[u] = env.query('unit.mf', mfCtx(ms, u, [u]), 0);
    const spent = ms.spent[u] ?? 0;
    if (spent > allowance[u]! || (strands && spent === allowance[u]!)) stopped.push(u);
  }
  return { units: units.filter((u) => !stopped.includes(u)), allowance, stopped };
}

function finishStack(ctx: Ctx) {
  if (!moveState(ctx)) return;
  ctx.proc<MoveFinishFn>(MOVE_FINISH)(ctx);
}

function finishStackBase(ctx: Ctx) {
  const ms = moveState(ctx);
  if (!ms) return;
  for (const u of ms.units) {
    const p = ctx.state.pieces[u];
    if (!p || p.loc.kind === 'eliminated') continue;
    setTags(ctx, u, { [T.moved]: true });
    for (const s of swHeldBy(ctx.state, u)) setTags(ctx, s.id, { [T.moved]: true });
  }
  ctx.emit('sk1.move.state', { state: null });
}

/**
 * The stack's movement is declared over where it stands. The defender gets a last chance to fire at it
 * there before another unit moves (SK1 3.3.1: the attacker "must give the DEFENDER ample opportunity to
 * declare his fire before moving on, and must declare the end of that unit's movement before moving
 * another unit"; ASLRB A8.1). Only the MF spent in that hex count (`firedHere` against `mfHere`), so a
 * stack that spent nothing there, or is still offboard, draws no fire and is simply finished.
 */
/**
 * Whether the stack could still have moved on: some unit has MF/MP left, or the road bonus is in hand.
 * The on-map MF/MP pill shows the defender the same figures.
 */
function movementLeft(ms: MoveState): boolean {
  return ms.units.some((u) => (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0) > 0) || (!ms.vehicle && roadBonusEarned(ms));
}

/**
 * The stack's move is declared over where it stands. When it stops with movement left, the defender gets a
 * last First Fire chance there first (SK1 3.3.1: the attacker "must declare the end of that unit's movement
 * before moving another unit", so a unit that halts early is still a legitimate target). A stack that used
 * its last MF/MP was already offered after that expenditure, and the defender could see it had none left, so
 * asking again would only repeat the same question.
 */
function endStack(ctx: Ctx) {
  const ms = moveState(ctx);
  if (!ms) return;
  if (!ms.hex || ms.mfHere <= 0 || ms.halted || !movementLeft(ms)) {
    finishStack(ctx);
    reAskMover(ctx);
    return;
  }
  ctx.emit('sk1.move.state', { state: { ...ms, ending: true, halted: true } });
  offerFirstFire(ctx);
}

/** The tags of `after`'s pieces that differ from `before`, with the values they had there (null: absent). */
function changedTagsSince(before: Record<PieceId, Piece>, after: Record<PieceId, Piece>): Record<PieceId, Record<string, Scalar>> {
  const out: Record<PieceId, Record<string, Scalar>> = {};
  for (const [id, p] of Object.entries(after)) {
    const was = before[id as PieceId]?.tags ?? {};
    if (p.tags === was) continue;
    const changed: Record<string, Scalar> = {};
    for (const k of new Set([...Object.keys(was), ...Object.keys(p.tags)])) if (was[k] !== p.tags[k]) changed[k] = was[k] ?? null;
    if (Object.keys(changed).length) out[id as PieceId] = changed;
  }
  return out;
}

/**
 * Why the stack now moving may not be taken back (`move.cancel`), or null. Once any MF is spent (a step, Smoke, a
 * recovery, a DC) the move is under way and ends only with `move.end`. Not either once anything else has happened
 * to it: a unit stopped or pinned, a Gun manhandled (its first push marks the crew and reveals it, SK4 6.5) or a
 * vehicle started.
 */
export function cancelRefusal(env: QueryEnv): string | null {
  const ms = moveState(env);
  if (!ms) return 'No stack is moving';
  const c = ms.cancel;
  // A vehicle taken up without starting (`vmove.begin`) goes back until it spends a MP, fires or tries its smoke.
  if (c && ms.vehicle && !ms.vehicle.started && !ms.vehicle.bffFrom && !ms.vehicle.smokeTried && !ms.vehicle.ending && !ms.halted)
    return ms.units.some((u) => (ms.spent[u] ?? 0) !== (c.spent[u] ?? 0)) ? 'MP have been spent: the move can only be ended' : null;
  if (!c || ms.vehicle || ms.manhandle || ms.bypass || ms.dcPending || ms.halted || ms.ending) return 'This move can no longer be cancelled';
  const spentAny = ms.units.some((u) => (ms.spent[u] ?? 0) !== (c.spent[u] ?? 0)) || ms.hexesEntered > 0 || ms.mfHere > 0 || (ms.trail?.length ?? 0) > 0;
  if (spentAny) return 'MF have been spent: the move can only be ended';
  if (ms.units.length !== (ms.started ?? ms.units).length || ms.stopped?.length || ms.smokeTriedBy?.length) return 'This move can no longer be cancelled';
  if (ms.units.some((u) => isPinned(pieceOf(env, u)) || isBroken(pieceOf(env, u)))) return 'This move can no longer be cancelled';
  return null;
}

function reAskMover(ctx: Ctx) {
  // A module may hold the mover back for something that follows the First Fire (full ASL: CC in the MPh after an
  // Infantry OVR, ASLRB A4.152); it gives the mover the decision back itself.
  if (ctx.proc<MoveHoldFn>(MOVE_BEFORE_RESUME)(ctx)) return;
  // A stack whose movement ended where it stands (bounced off a hidden Gun, a vehicle ending its move) is done once the defender has had its say.
  const cur = moveState(ctx);
  if (cur?.halted || cur?.vehicle?.ending) finishStack(ctx);
  // An Assault Movement stack may move only one hex (SK1 3.3; ASLRB A4.61): once in it, with nothing left to spend MF on
  // there, its move is over. The defender has had its say on that expenditure, so it is finished without the end-of-move
  // First Fire chance (which exists for a stack that might still have moved on). With options left it ends as any other.
  // A stack in Bypass (full ASL) still has the obstacle of that hex to enter in the same Location (ASLRB A4.32, A4.61).
  else if (cur && cur.assault && !cur.vehicle && !cur.bypass && cur.hexesEntered >= 1 && !cur.dcPending && !ctx.query('move.moreToDo', {}, false)) finishStack(ctx);
  resumeWaitingMovers(ctx);
  const top = ctx.state.decisions[ctx.state.decisions.length - 1];
  if (top?.kind === 'phase') ctx.popDecision(top.id);
  if (!ctx.state.result) askPhaseOwner(ctx, ctx.state.attacker);
}

/** After any MF expenditure: Residual FP attack, then offer Defensive First Fire. */
export function afterMfExpenditure(ctx: Ctx) {
  residualAttack(ctx);
  pruneMovers(ctx);
  if (!moveState(ctx)) {
    reAskMover(ctx);
    return;
  }
  // A module may put a decision first (full ASL: the SMC's answer to an Infantry OVR, mandatory TPBF); it carries on with
  // the First Fire itself once that is settled.
  if (ctx.proc<MoveHoldFn>(MOVE_BEFORE_FIRST_FIRE)(ctx)) return;
  offerFirstFire(ctx);
}

function residualAttack(ctx: Ctx) {
  const ms = moveState(ctx);
  if (!ms || !ms.hex) return;
  if (ctx.query('move.residualHeld', { ms }, false)) return;
  // Residual FP lies in a Location (ASLRB A8.2): the stack's own.
  const here = moveLoc(ms)!;
  const fp = ctx.state.hexMarkers[here]?.['residualFp'] as number | undefined;
  if (!fp) return;
  // Build a pseudo-attack: no firers, just TEM/Smoke + FFNAM/FFMO.
  const attack: FireAttackCtx = {
    mode: 'first',
    side: otherSide(ctx.state, ctx.state.attacker),
    target: here,
    parts: [],
    targets: ms.units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex'),
    moving: movingInfo(ctx, ms),
    // "The TEM/Smoke of the target location ... apply as a DRM" (SK1 3.3.1): the Smoke of the hex itself, named as such.
    hindrance: smokeDrm(ctx, ms.hex),
    ...(smokeDrm(ctx, ms.hex) > 0 ? { targetHindrance: { drm: smokeDrm(ctx, ms.hex), names: ['Smoke'] } } : {}),
    residual: true,
  };
  // Nothing to attack: no DR is made when every unit entering is one no IFT result can affect (a Buttoned Up AFV, SK4
  // 3.2.3, 7.7). Later MF spent here (going CE, say) is judged again.
  if (attack.targets.every((unit) => ctx.query('fire.immune', { attack, unit }, false))) return;
  const fullDrm = ctx.explain('fire.drm', { attack }, 0);
  // Once per location, unless later MF expenditure makes the DRM worse for the mover.
  if (ms.residualDrmHere !== null && fullDrm.value >= ms.residualDrmHere) return;
  ctx.emit('sk1.move.state', { state: { ...ms, residualDrmHere: fullDrm.value } });
  const column = iftColumn(ctx, fp);
  // Full ASL: no DR where, on what the side that left it may know, it can yield no game result but a SAN (ASLRB A14.1).
  if (column !== null && !drNeeded(ctx, { kind: 'IFT', by: attack.side, target: here, fire: { mode: 'first', attacks: [{ attack, column }] } })) {
    const shown = withoutSecrets(fullDrm);
    ctx.emit('sk1.fire.noDr', {
      attack: { mode: 'first', target: here, parts: [] },
      from: [],
      fp,
      column,
      drm: shown.value,
      explain: [{ id: 'sk1.residual', label: `Residual FP ${fp} (${terrainOf(ctx, ms.hex).name})` }, ...drmNotes(shown)],
    });
    return;
  }
  const roll = ctx.roll(`Residual FP ${fp} in ${ms.hex}`);
  // Residual FP attacks for the side that left it (ASLRB A8.2, A14.1).
  noteOriginalDr(ctx, roll, 'IFT', attack.side);
  // A secret DRM (a fortified building the mover's own side holds) is told of only when it matters.
  const drmRes = discloseDrm(ctx, attack, column, roll.total, fullDrm);
  const drm = drmRes.value;
  const areaTargets = column === null ? [] : ctx.query('fire.areaTargets', { attack }, []);
  ctx.emit('sk1.fire.attack', {
    attack: { mode: 'first', target: here, parts: [] },
    fp,
    column,
    ...(areaTargets.length ? {
      area: {
        targets: areaTargets,
        fp: fp / 2,
        column: areaFireColumn(ctx, attack, column!),
        fpExplain: [{ id: 'sk4.fp.vs-concealed', label: '½ Area Fire (concealed target)' }],
      },
    } : {}),
    dr: roll.dice as [number, number],
    drm,
    cowered: false,
    // Every DRM is named (TEM, Smoke, FFNAM, FFMO: SK1 3.3.1), as for any fire attack.
    explain: [{ id: 'sk1.residual', label: `Residual FP ${fp} (${terrainOf(ctx, ms.hex).name})` }, ...drmNotes(drmRes)],
  });
  if (column !== null) ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, roll.total + drm, {});
  ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
}

/**
 * How many more times unit/weapon `id` may attack the moving stack now (SK1 3.3.1; ASLRB A8.1, A8.3, A8.14, A9.2): no more
 * times in its Location than the MF/MP spent there, and at the latest expenditure no more times than that expenditure's MF/MP:
 * fire "must be resolved before the moving unit or stack ... expends another MF" (SK1 3.3.1; Q&A to A8.1, A8.14 & C6.17:
 * after 2, 3 and 1 MP unfired upon, a ROF weapon fires "1 time (based on single MP expended in the last action)"; the same
 * for Infantry). Both counts round down, with a minimum of one: a unit may attack again in the same location only "if it
 * expended at least 2 MF in that hex", never "more times than the number of MF expended in that location" (SK1 3.3.1), so
 * 1½ MF in grain allow one attack per firer and ½ MF on a road still one; full ASL alike ("FRD, but a minimum of once per
 * hex", A8.3).
 */
export function shotsLeft(_env: QueryEnv, ms: MoveState, id: PieceId): number {
  const fired = ms.firedHere[id] ?? 0;
  const count = (mf: number) => Math.max(1, Math.floor(mf));
  const at = ms.trail?.length ?? 0;
  const last = ms.trail?.[at - 1];
  const now = ms.firedNow && ms.firedNow.at === at ? (ms.firedNow.by[id] ?? 0) : 0;
  const expenditure = last && last.hex === ms.hex ? last.mp : ms.mfHere;
  return Math.min(count(expenditure) - now, count(ms.mfHere) - fired);
}

/** Why `id` may not attack the moving stack again now (`shotsLeft`), or null. */
export function shotRefusal(env: QueryEnv, ms: MoveState, id: PieceId): string | null {
  if (shotsLeft(env, ms, id) > 0) return null;
  if (shotsLeft(env, { ...ms, firedNow: undefined }, id) > 0) return `${id} has fired on this expenditure's MF already (SK1 3.3.1; ASLRB A8.3, A8.14)`;
  return `${id} cannot fire again at this location`;
}

/**
 * What a shot at the moving stack by `weapon` counts against (`shotsLeft`): the weapon, and the unit holding it unless that
 * is a squad. "The same unit or Weapon can never Defensive First Fire ... on a moving unit in the same location more times
 * than the number of MF expended" (SK1 3.3.1): a squad's SW is a Weapon of its own beside the squad's inherent FP, so on
 * one MF the squad may fire its SW and its own FP, in either order, or two SW (Q&A [K33] to A8.14: a squad "firing
 * TH/FT/PSK/PF/Gun" may fire that weapon and its inherent FP "on the same one point MF/MP expenditure", or two PFs: "Yes to
 * both"), as with its MG. A HS or crew firing its weapon is that unit firing (SK1 4.0: one Weapon or its own FP).
 */
export function weaponShotIds(env: QueryEnv, weapon: PieceId): PieceId[] {
  const at = pieceOf(env, weapon).loc;
  if (at.kind !== 'held') return [weapon];
  return mmc(env, pieceOf(env, at.by))?.kind === 'squad' ? [weapon] : [weapon, at.by];
}

/** Mode implied by the firers' markers (any Final → FPF, any First → SFF). */
export function firstFireMode(env: QueryEnv, decl: FireDeclaration): FireMode {
  // A HS or crew firing its weapon is that unit firing (SK1 4.0: it fires one Weapon or its own FP), so the weapon
  // fires again with the unit's marker: a HS marked First Fire firing its unfired LMG is using Subsequent First Fire,
  // where the SW-use forfeit is lifted (SK1 4.0; ASLRB A7.353 "regardless of how they were used during First Fire").
  // A squad's one SW costs it nothing (SK1 4.0): it keeps its own marker.
  const holderMark = (id: PieceId) => {
    const at = pieceOf(env, id).loc;
    if (at.kind !== 'held') return undefined;
    const kind = mmc(env, pieceOf(env, at.by))?.kind;
    return kind === 'hs' || kind === 'crew' ? fireMarker(pieceOf(env, at.by)) : undefined;
  };
  // A unit whose weapon use forfeited its own FP wears that use's First Fire (`shownFireMarker`): its own FP now is
  // Subsequent First Fire, where the forfeit is lifted (SK1 4.0; Q&A to A7.353 & A8.31: a HS that used its LMG in First
  // Fire "can use its LMG or its inherent FP in Subsequent First Fire").
  const marks = [...decl.units.map((id) => shownFireMarker(pieceOf(env, id))), ...decl.sw.flatMap((id) => [fireMarker(pieceOf(env, id)), holderMark(id)])];
  if (marks.includes('final')) return 'fpf';
  if (marks.includes('first')) return 'subsequentFirst';
  return 'first';
}

/** The SW a unit may fire in one phase: a squad two, any other unit one (SK1 4.0; ASLRB A7.351, A7.352, A9.12). */
const swCapability = (env: QueryEnv, holder: PieceId): number => (mmc(env, pieceOf(env, holder))?.kind === 'squad' ? 2 : 1);

/** An Infantry MG of a unit, or a Gun with IFE it mans (SK1 3.3.1 "useable MG"; ASLRB A8.31 "MG/IFE"). */
const isMgOrIfe = (env: QueryEnv, id: PieceId): boolean => {
  const p = pieceOf(env, id);
  if (['LMG', 'MMG', 'HMG'].includes(sw(env, p)?.type ?? '')) return true;
  return !!gun(env, p)?.ife;
};

/** The MG/IFE `holder` could fire at the moving stack now, alone, in `mode` (SK1 3.3.1 "useable"; ASLRB A8.31, A8.3). */
export function usableMgIfe(env: QueryEnv, holder: PieceId, target: FireDeclaration['target'], mode: FireMode, side: SideId): PieceId[] {
  const ms = moveState(env);
  const moving = ms ? firstFireTargets(env, ms) : undefined;
  return swHeldBy(env.state, holder)
    .filter((w) => isMgOrIfe(env, w.id) && !isMalf(w) && !w.tags['mgDisabled'] && (!ms || shotsLeft(env, ms, w.id) > 0))
    .filter((w) => !env.query('fire.illegal', { decl: { units: [], sw: [w.id], target }, mode, side, ...(moving ? { moving } : {}) }, null))
    .map((w) => w.id)
    .sort();
}

/** Whether `holder` could add its own FP to an attack at `target` now (SK1 3.3.1; ASLRB A8.3, A8.31). */
function ownFpUsable(env: QueryEnv, holder: PieceId, target: FireDeclaration['target'], mode: FireMode, side: SideId): boolean {
  const p = pieceOf(env, holder);
  if (!mmc(env, p) || isBroken(p)) return false;
  const ms = moveState(env);
  if (ms && shotsLeft(env, ms, holder) <= 0) return false;
  const moving = ms ? firstFireTargets(env, ms) : undefined;
  return !env.query('fire.illegal', { decl: { units: [holder], sw: [], target }, mode, side, ...(moving ? { moving } : {}) }, null);
}

/**
 * Why a FPF declaration does not fire all of `holder`'s FP and useable MG (SK1 3.3.1), or null. "All" is up to the unit's
 * capability, which the SW's use limits (SK1 4.0; ASLRB A8.31 "up to the unit's normal operation capabilities; 7.35-.353"):
 * a squad fires up to two of its usable MG/IFE, and its own FP beside one or none; a HS or crew fires its one and not its
 * own FP, "for FPF, it must use its LMG and cannot use its inherent FP" (official Q&A to A7.353 & A8.31). A crew manning
 * a Gun with IFE fires the IFE, alone (ASLRB C2.29); one whose Gun has none fires its own FP.
 */
export function fpfCapabilityIllegal(env: QueryEnv, decl: FireDeclaration, holder: PieceId, side: SideId): string | null {
  const usable = usableMgIfe(env, holder, decl.target, 'fpf', side);
  const fired = usable.filter((id) => decl.sw.includes(id));
  const need = Math.min(swCapability(env, holder), usable.length);
  const mine = swHeldBy(env.state, holder).map((w) => w.id).filter((id) => decl.sw.includes(id)).length;
  if (fired.length < need) {
    const left = usable.filter((id) => !decl.sw.includes(id));
    return need < usable.length
      ? `${holder} is using FPF: it must fire ${need} of its usable MG/IFE (${usable.join(', ')}) (SK1 3.3.1, 4.0; ASLRB A8.31, A7.353)`
      : `${holder} is using FPF: it must fire its usable MG/IFE (${left.join(', ')} missing) (SK1 3.3.1; ASLRB A8.31)`;
  }
  // Its own FP too when the weapons leave it any (a squad firing one SW; any unit firing none).
  const p = pieceOf(env, holder);
  const ownLeft = !!mmc(env, p) && (mmc(env, p)!.kind === 'squad' ? mine < 2 : mine === 0);
  if (ownLeft && !decl.units.includes(holder) && !smc(env, p) && ownFpUsable(env, holder, decl.target, 'fpf', side)) {
    return `${holder} is using FPF: it must fire all its FP${mine ? ' with its MG' : ''} (SK1 3.3.1; ASLRB A8.31)`;
  }
  return null;
}

export function firstFireIllegal(env: QueryEnv, ms: MoveState, decl: FireDeclaration, side: SideId): string | null {
  if (!ms.hex) return 'Moving units are offboard';
  const mode = firstFireMode(env, decl);
  const base = env.query('fire.illegal', { decl, mode, side, moving: firstFireTargets(env, ms) }, null);
  if (base) return base;
  const map = statics(env).map;
  const firers = [...decl.units, ...decl.sw];
  // A unit/SW may not fire on the moving stack in this location more times than MF expended here.
  for (const id of [...firers, ...directorsOf(decl)]) {
    const why = shotRefusal(env, ms, id);
    if (why) return why;
  }
  // "A unit using FPF must use all its FP and useable MG" (SK1 3.3.1): in one attack, never split into separate FPF attacks
  // on the same MF (SK1 4.1: a squad's own FP and its MG at the same target form a FG), and up to its capability
  // (`fpfCapabilityIllegal`). A unit is using FPF when it, or a SW of its own firing with it, is marked Final Fire, as for
  // the FPF NMC.
  if (mode === 'fpf') {
    const holders = new Set<PieceId>(decl.units);
    for (const id of decl.sw) {
      const at = pieceOf(env, id).loc;
      if (at.kind === 'held') holders.add(at.by);
    }
    for (const h of holders) {
      const unit = pieceOf(env, h);
      if (!mmc(env, unit) && !smc(env, unit)) continue;
      const own = swHeldBy(env.state, h);
      const using = fireMarker(unit) === 'final' || own.some((s) => decl.sw.includes(s.id) && fireMarker(s) === 'final');
      if (!using) continue;
      const why = env.query('fire.fpfIllegal', { decl, holder: h, side }, fpfCapabilityIllegal(env, decl, h, side));
      if (why) return why;
    }
  }
  // Units using Subsequent First Fire (marked First Fire, in a FPF group too) fire only within normal
  // range and no further than the closest Known Enemy Unit (SK1 3.3.1); units firing for the first
  // time alongside them are not so limited. Each firer is judged by the marker `firstFireMode` reads: a HS or crew
  // that used its weapon wears that use's First Fire (`shownFireMarker`), so its own FP now is Subsequent First Fire,
  // limited like any other (SK1 4.0, 3.3.1; Q&A to A7.353 & A8.31); a HS or crew's weapon fires under its holder's.
  if (mode === 'subsequentFirst' || mode === 'fpf') {
    const usingSff = (id: PieceId): boolean => {
      const p = pieceOf(env, id);
      if (decl.units.includes(id)) return shownFireMarker(p) === 'first';
      if (fireMarker(p) === 'first') return true;
      if (p.loc.kind !== 'held') return false;
      const kind = mmc(env, pieceOf(env, p.loc.by))?.kind;
      return (kind === 'hs' || kind === 'crew') && shownFireMarker(pieceOf(env, p.loc.by)) === 'first';
    };
    for (const id of firers) {
      const p = pieceOf(env, id);
      if (!usingSff(id)) continue;
      const at = hexOf(env.state, p)!;
      // LOS from and to Locations (heights in full ASL); range between their hexes.
      const from = locOf(env.state, p)!;
      const range = mmc(env, p)?.range ?? weaponRange(env, id);
      // Not at a range greater than the closest Known Enemy Unit: an unconcealed enemy unit in the firer's LOS
      // (SK4 glossary). A hidden Gun and crew (SK4 6.4) or a concealed stack (SK4 8.3) nearer than the target
      // is not one, so it does not bar the shot.
      const closest = Math.min(
        ...knownEnemyUnits(env, side)
          .map((x) => locOf(env.state, x)!)
          .filter((h) => env.query('los.trace', { from, to: h }, { clear: true, hindrance: 0, parts: [] }).clear)
          .map((h) => map.distance(at, hexOfLoc(h))),
      );
      // Full ASL Spraying Fire: both of its Locations (ASLRB A8.3 "any target"; A9.5 names each a "target Location").
      for (const hex of [ms.hex, ...(decl.spray !== undefined ? [hexOfLoc(decl.spray)] : [])]) {
        const dist = map.distance(at, hex);
        if (dist > range) return 'Subsequent First Fire is limited to normal range';
        if (dist > closest) return 'Subsequent First Fire must target the closest Known Enemy Unit';
      }
    }
  }
  return null;
}

/**
 * Whether every firer in a declaration has at least a plausible LOS to the target: clear, or
 * blocked only just (see LosResult.near). Shots are legal regardless; this only decides whether
 * the defender is interrupted at all, so movement is not halted for shots that are plainly blocked.
 */
function plausibleLos(env: QueryEnv, decl: FireDeclaration, snapOk: boolean): boolean {
  const locs = new Set([...decl.units, ...decl.sw].map((id) => locOf(env.state, pieceOf(env, id))!));
  for (const from of locs) {
    if (!plausibleFrom(env, from, decl.target, snapOk)) return false;
  }
  return true;
}

/**
 * A firing Location has a plausible LOS to a target: to its centre, or (full ASL, a stack in Bypass) to any corner the
 * firer may choose instead (ASLRB A4.34), or (`snapOk`: the weapons may make a Snap Shot) to the hexside the stack
 * crossed. Only whether to ask the defender at all: no LOS is told to him (A6.11).
 */
function plausibleFrom(env: QueryEnv, from: LocId, target: LocId, snapOk: boolean): boolean {
  const ok = (los: { clear: boolean; near?: boolean }) => los.clear || !!los.near;
  if (ok(firerLos(env, from, { target }))) return true;
  const hex = hexOfLoc(from);
  if (env.query('fire.targetPoints', { target }, []).some((pt) => ok(firerLos(env, from, { target, at: { [hex]: pt } })))) return true;
  // Full ASL: or to the whole hexside the stack crossed, for a Snap Shot (ASLRB A8.15), by weapons that may make one.
  const snap = snapOk ? env.query('fire.snapSide', { target }, null) : null;
  return !!snap && ok(firerLos(env, from, { target, snap }));
}

/**
 * After a Defensive First Fire shot: count it against the location for every firer, drop
 * movers it stopped, and give the defender the next opportunity (or the mover its turn back).
 */
export function finishDefensiveFire(ctx: Ctx, firers: PieceId[]) {
  const after = moveState(ctx);
  // Each firer once: a vehicle is both the weapon and the firer of its MA's shot, and one shot is one shot.
  firers = [...new Set(firers)];
  if (after) {
    const fired = { ...after.firedHere };
    for (const id of firers) fired[id] = (fired[id] ?? 0) + 1;
    // And at this expenditure: unused shots lapse with the next (`shotsLeft`).
    const at = after.trail?.length ?? 0;
    const by = { ...(after.firedNow && after.firedNow.at === at ? after.firedNow.by : {}) };
    for (const id of firers) by[id] = (by[id] ?? 0) + 1;
    ctx.emit('sk1.move.state', { state: { ...after, firedHere: fired, firedNow: { at, by } } });
  }
  ctx.popDecision();
  pruneMovers(ctx);
  // A module may put a decision of the DEFENDER's first (full ASL: placing a Fire Lane, ASLRB A9.22); it resumes with
  // `resumeFirstFire` once that is settled.
  if (ctx.proc<MoveHoldFn>(MOVE_AFTER_DEFENSIVE_FIRE)(ctx)) return;
  offerFirstFire(ctx);
}

/** Offer the DEFENDER the next Defensive First Fire opportunity, or give the mover back its decision (after a held step). */
export function resumeFirstFire(ctx: Ctx) {
  pruneMovers(ctx);
  if (!moveState(ctx)) {
    reAskMover(ctx);
    return;
  }
  offerFirstFire(ctx);
}

/** Drop the movers that may move no further (broken, pinned...) after an attack a module made itself; false when none remain. */
export function pruneAfterAttack(ctx: Ctx): boolean {
  pruneMovers(ctx);
  return !!moveState(ctx);
}

/** Whether every firer in a declaration has at least a plausible LOS to the target (see `plausibleLos`). */
export const plausibleShot = (env: QueryEnv, firerLocs: LocId[], target: LocId, snapOk = false) => firerLocs.every((from) => plausibleFrom(env, from, target, snapOk));

/** Push a First Fire opportunity to the defender if any legal, plausible shot exists. */
function offerFirstFire(ctx: Ctx) {
  const ms = moveState(ctx);
  const defender = otherSide(ctx.state, ctx.state.attacker);
  const any = !!ms?.hex && ctx.query('move.firstFireAvailable', { hex: moveLoc(ms)!, units: firstFireTargets(ctx, ms), side: defender }, false);
  if (!any) {
    // No shot to offer, but a weapon that kept ROF may still give it up for Residual FP (SK1 3.3.1).
    const choices = rofChoices(ctx);
    if (choices.length) {
      const top = ctx.state.decisions[ctx.state.decisions.length - 1];
      if (top?.kind === 'phase') ctx.popDecision(top.id);
      ctx.pushDecision({ kind: ROF_RESIDUAL, owner: defender, deadlineClass: 'interrupt', data: { hex: choices[0]!.hex, sws: choices.flatMap((c) => c.pending) } });
      return;
    }
    completeDcPlacement(ctx);
    reAskMover(ctx);
    return;
  }
  // Pop the mover's decision while the defender considers firing; it is re-pushed afterwards.
  const top = ctx.state.decisions[ctx.state.decisions.length - 1];
  if (top?.kind === 'phase') ctx.popDecision(top.id);
  // `ending`: the stack has declared its movement over there (its last chance to be fired on this MPh).
  ctx.pushDecision({ kind: FIRST_FIRE, owner: defender, deadlineClass: 'interrupt', data: { hex: moveLoc(ms!), units: firstFireTargets(ctx, ms!), ...(ms!.ending ? { ending: true } : {}) } });
}

/** A DC Placed at an enemy vehicle in Bypass of the placer's own Location (full ASL, ASLRB A23.61: "always one MF"). */
const placeSameLocation = (env: QueryEnv, at: LocId, a: { target: LocId; vehicle?: PieceId }): boolean =>
  a.target === at && a.vehicle !== undefined && env.query('dc.bypassSameLocation', { vehicle: a.vehicle, loc: at }, false);

/**
 * The tag on an operably Placed DC naming the units it attacks as Area Fire for their concealment, space-separated
 * (`dc.concealedTargets`; the SK4 chapter 8 tag `T4.dcVsConcealed`).
 */
export const DC_VS_CONCEALED = 'dcVsConcealed';

/** A DC whose placer survived all Defensive First Fire becomes operably placed (attacks in the AFPh). */
function completeDcPlacement(ctx: Ctx) {
  const ms = moveState(ctx);
  if (!ms?.dcPending) return;
  const { dc, placer, target, vehicle, breach } = ms.dcPending;
  const p = ctx.state.pieces[placer];
  if (p && p.loc.kind === 'hex' && !isBroken(p) && !isPinned(p)) {
    // X# for the AFPh attack, fixed now while the placer's status is known: the counter's X#
    // less Inexperienced/captured penalties (SK1 4.0, 5.4, 5.5) and 2 for a non-elite MMC (4.3; `dcUserXPenalty`).
    const base = ctx.query('sw.breakdown', { sw: dc, user: placer }, 12) ?? 12;
    const dcX = base - dcUserXPenalty(ctx, dc, placer);
    // Area Fire for concealment is judged now, as the DC becomes operably Placed, not at the attempt (SK4 8.3.2; ASLRB A23.1).
    const concealed = ctx.query('dc.concealedTargets', { dc, placer, target }, []);
    ctx.emit('piece.moved', { id: dc, loc: locationAt(target) });
    // Against an AFV the hexside it was placed through fixes the target facing, whatever the AFV does later (SK4 4.3).
    const v = vehicle ? ctx.state.pieces[vehicle] : undefined;
    setTags(ctx, dc, { dcPlaced: true, dcPlacer: placer, dcCx: isCx(p), dcX, ...(v ? { dcVehicle: vehicle, dcFrom: p.loc.hex, dcVca: (v.tags['vca'] as number | undefined) ?? 0 } : {}), ...(breach ? { dcBreach: breach } : {}), ...(concealed.length ? { [DC_VS_CONCEALED]: [...concealed].sort().join(' ') } : {}) });
  }
  ctx.emit('sk1.move.state', { state: { ...ms, dcPending: undefined, ...(p && pieceOf(ctx, dc).loc.kind === 'hex' ? { dcPlacedHere: { dc, placer } } : {}) } });
}

/**
 * The placer of a DC placed from here was broken, pinned or eliminated by fire in the Placement Hex before its move there
 * was over: the DC is not operably placed. It stays with the placer, or in its Location if the placer was eliminated
 * (ASLRB A23.3; SK1 4.3: the placer must survive "all resultant" First Fire).
 */
function undoDcPlacement(ctx: Ctx, ms: MoveState) {
  const { dc, placer } = ms.dcPlacedHere!;
  const p = ctx.state.pieces[placer];
  const d = ctx.state.pieces[dc];
  if (d && d.tags['dcPlaced'] === true) {
    ctx.emit('piece.moved', { id: dc, loc: p && p.loc.kind !== 'eliminated' ? { kind: 'held', by: placer } : locationAt(moveLoc(ms)!) });
    setTags(ctx, dc, { dcPlaced: null, dcPlacer: null, dcCx: null, dcX: null, dcVehicle: null, dcFrom: null, dcVca: null, dcBreach: null, ...(d.tags[DC_VS_CONCEALED] !== undefined ? { [DC_VS_CONCEALED]: null } : {}) });
  }
}

/**
 * Why `placer` may not attempt to Place a DC: it already used a FT or a DC this Player Turn. "A unit may only use one FT/DC
 * in a Player Turn" (ASLRB A22.3; Q&A to A22.3: the same squad may not use both a FT and a DC in one Player Turn; SK silent).
 */
export function ftDcUsedIllegal(env: QueryEnv, placer: PieceId): string | null {
  const used = env.state.pieces[placer]?.tags[T.ftDcUsed];
  return used === undefined ? null : `${placer} already used ${String(used)} this Player Turn: a unit may use only one FT/DC in a Player Turn (ASLRB A22.3)`;
}

const placerStands = (env: QueryEnv, id: PieceId) => {
  const p = env.state.pieces[id];
  return !!p && p.loc.kind !== 'eliminated' && !isBroken(p) && !isPinned(p);
};

export const _test = { attackFp, buildAttack };
