import { stackCap } from './movement';
import type { Action, Ctx, Decision, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, hexOf, otherSide, personnelAt, statics, swHeldBy } from '../common/pieces';
import { LEVEL_CHANGE_MF, adjacentLocs, hexOfLoc, isGroundLoc, levelOfLoc, locOf, locationAt, locationsOf, parseLoc, type LocId } from '../common/location';
import { PHASE_DECISION, PHASE_DONE, askPhaseOwner, type PhaseDoneFn } from '../common/turn';
import { hasLos, knownEnemyAt, knownEnemyUnits } from './known';
import { P as MP, eliminate, type AfterOriginalTwoFn, type CasualtyFn, type CheckOutcome, type FlushFn } from './morale';
import {
  T,
  hasDm,
  inMelee,
  isBroken,
  isCx,
  isGoodOrder,
  isPinned,
  mmc,
  pieceOf,
  setTags,
  smc,
  sw,
  wounds,
  gun,
  restack,
  squadEquivalents,
  ppOf,
} from './status';
import { isWoodsRoad, terrainOf } from './terrain';
import { hexName, hexNamer, pieceLabel } from '../labels';

declare module '@asl/engine' {
  interface QueryCatalog {
    /** Rout MF for a broken unit. */
    'rout.mf': { ctx: { unit: PieceId }; value: number };
    /**
     * Full ASL: the MF a leader routing with a broken unit has (ASLRB A10.711 "must remain with the broken unit", with
     * A4.42's portage), which the rout of the two may not exceed; null for his own rout MF (`rout.mf`: three when
     * wounded, SK1 3.6).
     */
    'rout.escortMf': { ctx: { leader: PieceId }; value: number | null };
    /** Full ASL: why this leader may not rout with a broken unit for a reason of his own (ASLRB A4.42 portage), or null. */
    'rout.escortIllegal': { ctx: { leader: PieceId }; value: string | null };
    /** Why a rout step from `from` into `to` is refused by another rule pack (S70's caves), or null. */
    'rout.stepIllegal': { ctx: { unit: PieceId; from: LocId; to: LocId }; value: string | null };
    /** Can this enemy unit interdict a router entering `hex` (from `from`, when known)? */
    'rout.canInterdict': { ctx: { interdictor: PieceId; hex: HexId; from?: HexId }; value: boolean };
    /** The unit need not rout for being in Open Ground (SK4 3.6 "unemplaced": an emplaced Gun's crew is exempt). */
    'rout.exemptOpenGround': { ctx: { unit: PieceId }; value: boolean };
    /**
     * Whether an Open Ground hex is not Open Ground for Interdiction to a unit of `side`: a positive TEM there negates FFMO,
     * so no Interdictor could apply it (SK4 7.4 wreck/friendly AFV cover; ASLRB Index "Open Ground", A10.531).
     */
    'rout.openGroundCovered': { ctx: { side: SideId; hex: HexId }; value: boolean };
    /** Full ASL: a rout step into `to` that goes straight beneath its entrenchment (ASLRB B27.41): the step's whole cost, a refusal, or null where there is none. */
    'rout.beneath': { ctx: { unit: PieceId; from: HexId; to: LocId }; value: { cost: number } | string | null };
    /**
     * Full ASL: MF counted, for finding the nearest shelter only, to leave `hex` on the way (`start`: the unit's own hex,
     * from where it stands): Wire's exit as one MF (ASLRB A10.531; Q&A to A10.51/B26). 0 in the Starter Kit.
     */
    'rout.planLeaveMf': { ctx: { unit: PieceId; hex: HexId; start: boolean }; value: number };
    /** Full ASL: MF a routing unit pays on top of a step's cost to leave the entrenchment it stands beneath (ASLRB B27.41); 0 in the Starter Kit. */
    'rout.exitCost': { ctx: { unit: PieceId; from: HexId; to: HexId; /** The Location entered (full ASL: a pillbox). */ toLoc?: LocId }; value: number };
    /**
     * Full ASL: why a routing unit may not yet step out of the Location it stands in (ASLRB B26.41: on top of Wire it must
     * first make its Wire Exit dr), or null. Null in the Starter Kit.
     */
    'rout.stepFirst': { ctx: { unit: PieceId }; value: string | null };
    /**
     * Full ASL: whether a routing unit still has a rout expenditure open within its Location (ASLRB B26.41: the Wire Exit
     * dr), so its rout is not over, nor impossible, for want of a step. False in the Starter Kit.
     */
    'rout.inPlace': { ctx: { unit: PieceId }; value: boolean };
    /** Full ASL: MF a routing unit pays to take the stairs to Location `to` of its hex (ASLRB B23.4: one; A24.7 one more into a SMOKE Location). */
    'rout.stairsMf': { ctx: { unit: PieceId; to: LocId }; value: number };
    /**
     * Full ASL: hexes a rout need not move through (ASLRB B28.413, A10.51: a known minefield), so that the nearest shelters
     * round them are legal destinations as well as those through them. None in the Starter Kit.
     */
    'rout.avoid': { ctx: { unit: PieceId }; value: HexId[] };
    /**
     * Whether rout node `a` is beside (the same as, or ADJACENT to) the Known enemy at node `b`, for the rout rules: the
     * same or a neighbouring hex by default; full ASL a pillbox only through its Covered Arc and to its own hex (B30.2).
     */
    'rout.enemyNear': { ctx: { a: LocId; b: LocId }; value: boolean };
    /** The rout node a Known enemy unit at Location `loc` stands at: its hex by default; full ASL a pillbox is its own (B30.2). */
    'rout.enemyNode': { ctx: { loc: LocId }; value: LocId };
    /** Full ASL: a broken unit here is never forced to rout (ASLRB B30.5: inside a pillbox); false in the Starter Kit. */
    'rout.notForced': { ctx: { unit: PieceId }; value: boolean };
    /**
     * Full ASL: a rout may end at node `node` beside a Known enemy (ASLRB B30.5 over A10.5: inside a pillbox, Q&A [K33-ML] to
     * A10.5 and B30.5); false in the Starter Kit.
     */
    'rout.mayEndBeside': { ctx: { node: LocId }; value: boolean };
    /** Full ASL: nodes a rout may step to from `node` besides its ADJACENT ones (B30.41: straight into a pillbox of the next hex, or out of one into the next hex); none in the Starter Kit. */
    'rout.extraNeighbours': { ctx: { node: LocId; unit?: PieceId }; value: LocId[] };
    /** The MF to a shelter node that counts for "nearest" (full ASL A10.531: not a Fortification's entry cost); the MF spent by default. */
    'rout.nearestCost': { ctx: { unit: PieceId; node: LocId; cost: number }; value: number };
    /**
     * Full ASL: MF a routing unit pays on top of the terrain to enter Location `to` (ASLRB A5.11: an overstacked Location),
     * counted toward the nearest shelter too (Q&A to A5.11 and A10.51). 0 in the Starter Kit.
     */
    'rout.enterMf': { ctx: { unit: PieceId; to: LocId }; value: number };
    /** Full ASL: what a rout step from `from` costs, as a factor of its terrain and entry MF (ASLRB A7.7: double out of an Encircled Location); 1 in the Starter Kit. */
    'rout.stepFactor': { ctx: { unit: PieceId; from: LocId }; value: number };
    /** Full ASL: why this unit may not rout by Low Crawl (ASLRB A19.12: a Disrupted unit), or null; null in the Starter Kit. */
    'rout.lowCrawlIllegal': { ctx: { unit: PieceId }; value: string | null };
    /**
     * The Known enemy unit that makes Location `loc` Open Ground a broken `unit` may not remain in, or null for none; undefined
     * leaves it to the Starter Kit's test (SK1 3.6: where "a hypothetical unit routing through that hex would be subject to
     * Interdiction"). Full ASL: any Known enemy that could apply FFMO there within its LOS and Normal Range (ASLRB A10.5, A10.531).
     */
    'rout.openGroundBy': { ctx: { unit: PieceId; loc: LocId }; value: PieceId | null | undefined };
    /** Whether this unbroken Known enemy unit forces a rout from beside it (SK1 3.6: any; full ASL A10.5: one "both unbroken and armed"). */
    'rout.forcesAdjacent': { ctx: { enemy: PieceId }; value: boolean };
    /** Whether a router may not close on this Known enemy unit in its LOS (SK1 3.6: any; full ASL A10.51: an armed one). */
    'rout.directs': { ctx: { enemy: PieceId }; value: boolean };
    /**
     * Full ASL: why a rout step from `from` into `to` is refused for moving ADJACENT to a Known enemy unit the router has seen
     * (`seen`: the rout nodes of the enemy units in its LOS so far; ASLRB A10.51 "may never move ADJACENT to a Known enemy
     * unit, unless in doing so it is leaving that enemy unit's Location"), or null. Null in the Starter Kit.
     */
    'rout.newAdjacencyIllegal': { ctx: { unit: PieceId; from: LocId; to: LocId; seen: ReadonlySet<LocId> }; value: string | null };
    /**
     * Full ASL: the routing unit designates its destination at the start of its rout and must attempt to reach it (ASLRB
     * A10.51); false in the Starter Kit (SK1 3.6 has no designation: any of the nearest shelters may be made for).
     */
    'rout.designates': { ctx: { unit: PieceId }; value: boolean };
    /**
     * How a Low Crawl must head "toward" the nearest shelter: 'shortest', onto a shortest path to it (the Starter Kit), or
     * 'nearer', into a Location fewer MF from the designated destination than the start (full ASL A10.52; Q&A to A10.52: not
     * necessarily the shortest path).
     */
    'rout.crawlToward': { ctx: { unit: PieceId }; value: 'shortest' | 'nearer' };
    /** The enemy unit a broken unit that must rout surrenders to instead (ASLRB A20.21), or null; null until Prisoners are in play. */
    'rout.surrenderTo': { ctx: { unit: PieceId }; value: PieceId | null };
  }
}

export type RoutAction =
  /**
   * One hex of a rout. The first step may bring Good Order leaders along and may be a Low Crawl (the whole rout).
   * `woods`: into a Woods-Road hex along the road, but into its woods (woods MF, not out on the road; SK1 1.1.1).
   * `to` is the Location entered: a hex id at ground level; in full ASL it may be the level above or below in the
   * unit's own hex (the stairs) or the same floor of an adjacent hex of its building (see `stairStepCheck`).
   */
  | (Action & { type: 'rout.step'; unit: PieceId; to: LocId; lowCrawl?: boolean; leaders?: PieceId[]; woods?: boolean; beneath?: true })
  /** Full ASL: designate the rout's destination (ASLRB A10.51), before its first step or after a re-figure. */
  | (Action & { type: 'rout.designate'; unit: PieceId; to: LocId })
  /** End the rout in a hex it may end in (a legal shelter) rather than going on into another shelter hex. */
  | (Action & { type: 'rout.stop'; unit: PieceId })
  /** A whole rout at once, kept for recordings made before routs were stepped hex by hex. */
  | (Action & { type: 'rout'; unit: PieceId; path: HexId[]; lowCrawl?: boolean; leaders?: PieceId[] })
  | (Action & { type: 'rout.stay'; unit: PieceId });

const ROUT = 'sk1.rout';
interface RoutState {
  side: SideId;
  /** Units that must rout this RtPh (eliminated at the end of their side's step if they don't). */
  mustRout: PieceId[];
  done: PieceId[];
  /** Leaders who have routed along with a broken unit this RtPh: they stay with it (SK1 3.6). */
  escorted?: PieceId[];
  /** The rout under way, stepped hex by hex. */
  active?: ActiveRout;
  /** Full ASL: the destination a unit not yet routing has designated (ASLRB A10.51); its first step begins the rout. */
  designated?: { unit: PieceId; to: LocId };
}

/** A rout in progress: the unit walks one hex per `rout.step`, Interdiction falling as it goes. */
export interface ActiveRout {
  unit: PieceId;
  /** Leaders who chose to go along at the start (SK1 3.6). */
  leaders: PieceId[];
  /** Those of them still walking with the unit (a failed Interdiction MC kills them). */
  escort: PieceId[];
  /** The Location it set out from (a hex id in the Starter Kit). */
  start: LocId;
  /** Locations entered so far. */
  path: LocId[];
  spent: number;
  /** Rout nodes of the enemy units in the LOS of any Location the unit has stood in: it may not close on them (SK1 3.6). */
  seen: LocId[];
  /**
   * The nearest legal building/woods Locations, fixed when the rout began; any Location when none is reachable. Full ASL:
   * only the designated one, once designated (ASLRB A10.51).
   */
  destinations: LocId[];
  /** Whether a building or woods hex was reachable at all. */
  sheltered: boolean;
  /** The unit has reached shelter outside its starting building (`arrives`): it may only go on into further shelter hexes. */
  reached: boolean;
  /** Full ASL: the designated destination (ASLRB A10.51); absent in the Starter Kit and while none is designated. */
  dest?: LocId;
  /** Full ASL: the Locations on a shortest path in MF from where the destination was designated to it (A10.51's entrenchment EXC). */
  way?: LocId[];
  /** Full ASL: the Location a new destination was re-figured from, whose building may then be ignored too (ASLRB A10.51). */
  refigured?: LocId;
  /**
   * Full ASL: the last step went beneath the entrenchment of the Location entered where it could otherwise have been
   * interdicted, on its shortest path to the destination (ASLRB A10.51, B27.41): the rout may end there.
   */
  diverted?: true;
}
const routState = (env: QueryEnv) => env.state.ext[ROUT] as RoutState | undefined;

/** Unbroken, unpinned enemy units capable of interdicting (SK1 3.6). */
function interdictors(env: QueryEnv, side: SideId, hex: HexId, from?: HexId): Piece[] {
  return knownEnemyUnits(env, side).filter((e) => env.query('rout.canInterdict', { interdictor: e.id, hex, ...(from ? { from } : {}) }, false));
}

/**
 * Would a broken unit of `side` entering `hex` (from `from`) be subject to Interdiction? `onRoad`: it
 * enters a Woods-Road hex along the road, and is out in the open there (SK1 1.1.1 Woods-Road) to an
 * enemy whose LOS does not cross a green woods symbol in the hex.
 */
export function interdicted(env: QueryEnv, side: SideId, hex: HexId, from?: HexId, onRoad = false): Piece[] {
  const open = env.query('hex.openGround', { hex }, false);
  if (!open && !onRoad) return [];
  if (env.query('rout.openGroundCovered', { side, hex }, false)) return [];
  return interdictors(env, side, hex, from).filter((e) => {
    // From the interdictor's Location (its height in full ASL). FFMO must hypothetically apply: no Hindrance.
    const eh = locOf(env.state, e)!;
    const los = env.query('los.trace', { from: eh, to: hex }, { clear: true, hindrance: 0, parts: [] });
    return los.clear && los.hindrance === 0 && (open || !los.woods?.includes(hex));
  });
}

/** May a rout step from `from` into `to` choose between the road and the woods of a Woods-Road hex (SK1 1.1.1)? */
const woodsRoadStep = (env: QueryEnv, from: HexId, to: LocId) => !to.includes(':') && !from.includes(':') && !statics(env).map.isHidden?.(from) && !statics(env).map.isHidden?.(to) && isWoodsRoad(env, to) && (statics(env).map.roadHexside?.(from, to) ?? false);

/**
 * One hex of a rout, as the log tells it: whether it was a Low Crawl, and whether it was open to Interdiction
 * ('checked', by the enemy units listed), or not because it was a Low Crawl, not Open Ground (nor a road routed
 * along), or no enemy could interdict it ('none').
 */
export interface RoutStep {
  unit: PieceId;
  to: HexId;
  lowCrawl: boolean;
  interdiction: 'checked' | 'lowCrawl' | 'notOpen' | 'none' | 'entrenched';
  by?: PieceId[];
  /** Where each interdicting unit stood (its Location), in the order of `by`: the log draws the LOS it interdicted along. */
  byFrom?: LocId[];
  /** Full ASL: the Location entered, when it is not the hex itself (a building level up or down the stairs; ASLRB A10.51). */
  loc?: LocId;
  /**
   * Full ASL: the destination was re-figured on entering (ASLRB A10.51): the Known enemy unit that came into view and
   * prevented the old one, or that the old one turned out to be ADJACENT to.
   */
  refigured?: { from: LocId; enemy: PieceId | null; old?: LocId };
}

/** A destination designated (full ASL, ASLRB A10.51), for the log. */
export interface RoutDesignation {
  unit: PieceId;
  to: LocId;
}

/** Why a broken unit must rout. */
export type RoutReason = { kind: 'adjacent' | 'openGround'; enemy: PieceId; hex: HexId };

/**
 * Must this broken unit rout (SK1 3.6)? Yes when it is adjacent to an unbroken Known Enemy Unit,
 * or in Open Ground where "a hypothetical unit routing through that hex would be subject to
 * Interdiction" (SK1 3.6 and its summary): in the Normal Range and unhindered LOS of a Good Order,
 * unpinned enemy able to fire on it with at least 1 FP, not CX or otherwise halved. A hindered LOS,
 * or an enemy that could not interdict, does not force it out. Full ASL A10.5 is broader: ADJACENT per Location to an
 * unbroken *armed* Known enemy (`rout.forcesAdjacent`), and Open Ground to any Known enemy that could apply FFMO there
 * within its LOS and Normal Range (`rout.openGroundBy`).
 */
export function routRequirement(env: QueryEnv, unit: Piece): RoutReason | null {
  const node = nodeOf(env, unit);
  if (!node || !isBroken(unit) || inMelee(env, locOf(env.state, unit))) return null;
  if (env.query('rout.notForced', { unit: unit.id }, false)) return null;
  const enemies = knownEnemyUnits(env, unit.side)
    .filter((e) => !isBroken(e) && env.query('rout.forcesAdjacent', { enemy: e.id }, true))
    .sort(byId);
  for (const e of enemies) {
    const eh = enemyNode(env, e);
    if (enemyNear(env, node, eh, eh === node || nodeDistance(env, eh, node) === 1) && hasLos(env, node, eh)) return { kind: 'adjacent', enemy: e.id, hex: hexOfLoc(eh) };
  }
  // A building level above the ground is never Open Ground (full ASL; the Starter Kit has none).
  if (levelOfLoc(node) > 0 || !env.query('hex.openGround', { hex: node }, false)) return null;
  if (env.query('rout.exemptOpenGround', { unit: unit.id }, false)) return null;
  const by = env.query('rout.openGroundBy', { unit: unit.id, loc: node }, undefined);
  const e = by === undefined ? interdicted(env, unit.side, node).sort(byId)[0] : by ? pieceOf(env, by) : undefined;
  return e ? { kind: 'openGround', enemy: e.id, hex: hexOf(env.state, e)! } : null;
}

export const mustRout = (env: QueryEnv, unit: Piece): boolean => routRequirement(env, unit) !== null;

/** The broken units of the side now routing, with whether each must rout and whether it is dealt with. */
export function pendingRouts(env: QueryEnv): { unit: PieceId; must: boolean; reason: RoutReason | null; done: boolean; cannot: RoutBar | null }[] {
  const st = routState(env);
  if (!st || env.state.phase !== 'RtPh') return [];
  return Object.values(env.state.pieces)
    .filter((p) => p.side === st.side && p.loc.kind === 'hex' && isBroken(p))
    .sort(byId)
    .map((p) => ({ unit: p.id, must: st.mustRout.includes(p.id), reason: st.mustRout.includes(p.id) ? routRequirement(env, p) : null, done: st.done.includes(p.id), cannot: routBarred(env, p) }));
}

/** Why a broken unit may not rout at all this RtPh: not under DM, or in Melee. */
export type RoutBar = 'noDm' | 'melee';
export const ROUT_BAR_TEXT: Record<RoutBar, string> = { noDm: 'Only broken units under DM may rout', melee: 'A unit in Melee cannot rout' };

/**
 * Why a broken unit may not rout at all this RtPh, or null: only a unit under DM routs (SK1 3.6; every unit that must
 * rout is marked DM as the phase begins), and none in Melee.
 */
function routBarred(env: QueryEnv, u: Piece): RoutBar | null {
  if (!hasDm(u)) return 'noDm';
  const start = locOf(env.state, u);
  if (!start || inMelee(env, start)) return 'melee';
  return null;
}

/** Units that must rout and have not yet (and are still on the map). */
const mustRoutPending = (env: QueryEnv): PieceId[] => {
  const st = routState(env);
  if (!st) return [];
  return st.mustRout.filter((id) => !st.done.includes(id) && env.state.pieces[id]?.loc.kind === 'hex');
};

/**
 * Units that must rout and still can: one left with no legal rout (another router filled the only
 * shelter it could reach, SK1 3.6 stacking) does not hold up the phase; ending it eliminates the unit
 * for failure to rout.
 */
const blockingRouts = (env: QueryEnv): PieceId[] => {
  const st = routState(env);
  return st ? mustRoutPending(env).filter((id) => routOptionsLeft(env, st, id)) : [];
};

/** A rout under way that can still go on or stop (one that can do neither ends in failure to rout). */
const activeRoutBlocks = (env: QueryEnv): boolean => {
  const st = routState(env);
  const act = st?.active;
  if (!st || !act) return false;
  return routOptionsLeft(env, st, act.unit) || canStop(env, activeView(env, act));
};

const isShelter = (env: QueryEnv, node: LocId) => !!terrainOf(env, node).routShelter;

/**
 * Where a rout stands, as a node of its path: its Location (ASLRB A10.51: rout is by Location). In the Starter Kit every
 * node is a hex id, a hex having one Location; full ASL adds the building levels (B23.25) and Fortification Locations.
 */
const nodeOf = (env: QueryEnv, p: Piece): LocId | null => locOf(env.state, p);
/** A node that is not simply a map hex: a sub-Location or a hidden hex (they go by `'loc.adjacent'` alone). */
const special = (env: QueryEnv, node: LocId) => !!parseLoc(node).sub || !!statics(env).map.isHidden?.(hexOfLoc(node));
/** A node that is a hex at ground level, the Starter Kit's only kind (its neighbours are the map's). */
const plainHex = (env: QueryEnv, node: LocId) => isGroundLoc(node) && !statics(env).map.isHidden?.(node);
/**
 * Whether any hex of the map has a sub-Location (a cave) or a building level, judged once per game (`statics`): a rout
 * planner visits hundreds of hexes, and a Starter Kit map never has one, so it need not ask each hex's Locations. A
 * sub-Location only ever goes away (a cave eliminated), so "may have" stays true.
 */
const extraLocMaps = new WeakMap<object, { sub: boolean; levels: boolean }>();
const mayHaveExtraLocs = (env: QueryEnv): { sub: boolean; levels: boolean } => {
  const key = env.statics as object;
  let v = extraLocMaps.get(key);
  if (v === undefined) {
    v = { sub: false, levels: false };
    for (const h of statics(env).map.hexes()) {
      for (const l of locationsOf(env, h.id)) {
        if (parseLoc(l).sub) v.sub = true;
        else if (levelOfLoc(l) > 0) v.levels = true;
      }
    }
    extraLocMaps.set(key, v);
  }
  return v;
};
/**
 * The nodes a rout may step to next: the neighbouring hexes, plus any ground-level sub-Location ADJACENT (a cave), and in
 * full ASL the stairs of the hex (ASLRB B23.4) and, from a building level, the same floor of its building's ADJACENT hexes
 * (B23.25: never out to another hex's ground).
 */
function routNeighbours(env: QueryEnv, node: LocId): LocId[] {
  if (levelOfLoc(node) > 0) return adjacentLocs(env, node).filter((n) => !parseLoc(n).sub);
  if (special(env, node)) return [...adjacentLocs(env, node).filter((n) => !levelOfLoc(n)), ...env.query('rout.extraNeighbours', { node }, [])];
  const extra = mayHaveExtraLocs(env);
  if (!extra.sub && !extra.levels) return statics(env).map.neighbors(node);
  const near = extra.sub || extra.levels ? adjacentLocs(env, node) : [];
  return [
    ...statics(env).map.neighbors(node),
    ...(extra.sub ? near.filter((n) => parseLoc(n).sub && !levelOfLoc(n)) : []),
    ...(extra.levels ? near.filter((n) => hexOfLoc(n) === node && levelOfLoc(n) > 0 && !parseLoc(n).sub) : []),
    ...(extra.sub ? env.query('rout.extraNeighbours', { node }, []) : []),
  ];
}
const nodeDistance = (env: QueryEnv, a: LocId, b: LocId) => statics(env).map.distance(hexOfLoc(a), hexOfLoc(b));
/** Whether node `a` is beside the Known enemy at node `b` by the rout rules: `dflt` (the hexes), unless a rule says otherwise (full ASL: ADJACENT per Location, A.8). */
const enemyNear = (env: QueryEnv, a: LocId, b: LocId, dflt: boolean) => env.query('rout.enemyNear', { a, b }, dflt);
/** The rout node of a Known enemy unit: its hex, unless a rule makes its Location one of its own (full ASL: a building level, a pillbox). */
const enemyNode = (env: QueryEnv, e: Piece): LocId => env.query('rout.enemyNode', { loc: locOf(env.state, e)! }, hexOf(env.state, e)!);

/**
 * LOS between two rout nodes, kept per state: the planner asks the same pairs for every node it visits, and in full ASL a
 * building level traces its own heights.
 */
const losMemo = new WeakMap<object, Map<string, boolean>>();
function routLos(env: QueryEnv, a: LocId, b: LocId): boolean {
  let m = losMemo.get(env.state);
  if (!m) losMemo.set(env.state, (m = new Map()));
  const k = `${a}>${b}`;
  let v = m.get(k);
  if (v === undefined) m.set(k, (v = hasLos(env, a, b)));
  return v;
}

/** The rout nodes Known enemy units stand at (their hexes in the Starter Kit; full ASL a pillbox is its own node). */
const enemyHexes = (env: QueryEnv, side: SideId) =>
  [...new Set(knownEnemyUnits(env, side).map((e) => enemyNode(env, e)))].sort();

/** Rout nodes of Known enemy units in LOS of the given node; full ASL only those a router may not close on (armed, `rout.directs`). */
const knownEnemyHexes = (env: QueryEnv, side: SideId, node: LocId) => enemyHexes(env, side).filter((eh) => routLos(env, node, eh));

/**
 * Is `node` another Location of the building the rout started in? Such a Location is the nearest building Location and a
 * legal end to the rout, but the unit "may always rout out of a building in which it begins its RtPh"
 * (SK1 3.6; ASLRB A10.51 EXC: it "need not consider" that hex as its closest, "even if it must cross Open
 * Ground or another building hex of the same building"), so passing through one never pins the rout to shelter.
 */
function inStartBuilding(env: QueryEnv, start: LocId, node: LocId): boolean {
  const map = statics(env).map;
  if (special(env, start) || special(env, node)) return false;
  const b = map.hex(hexOfLoc(start))?.buildingId;
  return !!b && map.hex(hexOfLoc(node))?.buildingId === b;
}

/** Enemy rout nodes, kept per state and side: the planner asks for them at every step it weighs. */
const enemyNodesMemo = new WeakMap<object, Map<SideId, { all: LocId[]; directing: Set<LocId> }>>();
function enemyNodes(env: QueryEnv, side: SideId): { all: LocId[]; directing: Set<LocId> } {
  let m = enemyNodesMemo.get(env.state);
  if (!m) enemyNodesMemo.set(env.state, (m = new Map()));
  let v = m.get(side);
  if (!v) {
    const known = knownEnemyUnits(env, side);
    const all = [...new Set(known.map((e) => enemyNode(env, e)))].sort();
    // Full ASL: only an armed Known enemy unit bars routing toward it (ASLRB A10.51); any in the Starter Kit (SK1 3.6).
    const directing = new Set(known.filter((e) => env.query('rout.directs', { enemy: e.id }, true)).map((e) => enemyNode(env, e)));
    m.set(side, (v = { all, directing }));
  }
  return v;
}

/** A shelter hex a rout may not end in: beside an enemy unit (SK1 3.6 "not adjacent to an enemy unit"). */
const enemyAdjacent = (env: QueryEnv, side: SideId, node: LocId) => !env.query('rout.mayEndBeside', { node }, false) && enemyNodes(env, side).all.some((eh) => enemyNear(env, node, eh, nodeDistance(env, eh, node) <= 1));

/**
 * Would a rout ending in `node` be eliminated there? A broken unit "may not end a RtPh adjacent to or in the same location
 * as a unbroken Known Enemy Unit" (SK1 3.6; full ASL A10.5 one "both unbroken and armed", ADJACENT per A.8), so such a
 * Location is never a place to rout to, by Low Crawl or with no building or woods in reach ("any hex consistent with the
 * above restrictions").
 */
function endsBesideEnemy(env: QueryEnv, side: SideId, node: LocId): boolean {
  return !!enemyEndedBeside(env, side, node);
}

/** The unbroken Known Enemy Unit a rout ending in `node` would be eliminated beside (see `endsBesideEnemy`), if any. */
function enemyEndedBeside(env: QueryEnv, side: SideId, node: LocId): Piece | undefined {
  if (env.query('rout.mayEndBeside', { node }, false)) return undefined;
  return knownEnemyUnits(env, side).find((e) => {
    const eh = enemyNode(env, e);
    return !isBroken(e) && env.query('rout.forcesAdjacent', { enemy: e.id }, true) && enemyNear(env, node, eh, eh === node || nodeDistance(env, eh, node) === 1) && routLos(env, node, eh);
  });
}

/**
 * The enemy unit a legal rout step of `unit` into `to` would strand it beside: after the step the rout cannot go on (no MF
 * left for any further step, say), and it ends adjacent to or in the same location as an unbroken Known Enemy
 * Unit, so the unit is eliminated for failure to rout (SK1 3.6). Null when the step is refused or leaves the rout a way on.
 * The step stays legal: this lets the player be told before taking it.
 */
export function routStepStrands(env: QueryEnv, unit: PieceId, to: LocId, o: { leaders?: PieceId[]; woods?: boolean } = {}): Piece | null {
  const st = routState(env);
  if (!st || env.state.phase !== 'RtPh') return null;
  const act = st.active;
  if (act && act.unit !== unit) return null;
  const v = act ? activeView(env, act) : freshView(env, unit, o.leaders ?? []);
  if (v.undesignated || stepCheck(env, v, to, false, !!o.woods)) return null;
  const next = afterStep(env, v, to, routStepCost(env, unit, v.at, to, !!o.woods));
  // Stopping there is no way out: a stop beside the enemy is the same failure to rout.
  if (routNeighbours(env, next.at).some((n) => !stepCheck(env, next, n, false))) return null;
  return enemyEndedBeside(env, v.side, next.at) ?? null;
}

/** The MF of a rout up or down the stairs of its hex to `to` (full ASL, ASLRB B23.4; the Starter Kit has no levels). */
const stairsMf = (env: QueryEnv, unit: PieceId, to: LocId): number => env.query('rout.stairsMf', { unit, to }, LEVEL_CHANGE_MF);

function routStepCost(env: QueryEnv, unit: PieceId, from: LocId, to: LocId, woods = false): number {
  // Full ASL: the stairs within a hex (ASLRB B23.4: one MF, more into SMOKE, out of an Encircled Location, overstacked).
  if (hexOfLoc(from) === hexOfLoc(to) && levelOfLoc(from) !== levelOfLoc(to) && !parseLoc(from).sub && !parseLoc(to).sub) return stairsMf(env, unit, to);
  return (
    ((plainHex(env, from) && plainHex(env, to)
      ? env.query('move.cost', { unit, from, to, viaRoad: !woods && (statics(env).map.roadHexside?.(from, to) ?? false) }, 1)
      : env.query('move.cost', { unit, from: hexOfLoc(from), to: hexOfLoc(to), viaRoad: false, ...(parseLoc(to).sub ? { loc: to } : {}) }, 1)) +
      env.query('rout.enterMf', { unit, to }, 0)) *
    env.query('rout.stepFactor', { unit, from }, 1)
  );
}

/**
 * A step's cost: beneath the entrenchment of the hex entered (full ASL, ASLRB B27.41: the module's whole cost, or its
 * refusal), else the terrain's, plus what leaving the entrenchment the unit stands beneath costs (B27.41: combined with
 * the next hex in the RtPh). Neither in-hex cost counts toward the nearest shelter (A10.5), so `planRout` never sees them.
 */
function beneathOrStepCost(env: QueryEnv, unit: PieceId, from: LocId, toLoc: LocId, woods: boolean, beneath: boolean): number | string {
  if (beneath) {
    const b = env.query('rout.beneath', { unit, from, to: toLoc }, null);
    if (b === null) return 'No entrenchment to rout beneath there';
    if (typeof b === 'string') return b;
    return b.cost;
  }
  return routStepCost(env, unit, from, toLoc, woods) + env.query('rout.exitCost', { unit, from, to: hexOfLoc(toLoc), toLoc }, 0);
}

/** Is a single rout step legal given enemies already seen during this rout? */
function stepIllegal(env: QueryEnv, side: SideId, from: LocId, toLoc: LocId, seen: ReadonlySet<LocId>, unit: PieceId): string | null {
  const map = statics(env).map;
  const to = hexOfLoc(toLoc);
  // The imaginary off-board hex beyond an edge hex (ASLRB A2.6) is drawn but is not on the map: "The mapboard cannot
  // be left during the RtPh."
  if (!map.hex(to)) return 'The mapboard cannot be left during the RtPh (ASLRB A2.6)';
  if (plainHex(env, from) && plainHex(env, toLoc) ? !map.neighbors(from).includes(to) : !routNeighbours(env, from).includes(toLoc)) return 'Rout must move to adjacent hexes';
  const caves = env.query('rout.stepIllegal', { unit, from, to: toLoc }, null);
  if (caves) return caves;
  // A Location holding only a concealed enemy stack may be *attempted* (SK4 8.3.4: the "?" comes off and the rout ends there).
  if (knownEnemyAt(env, toLoc, side).length > 0) return 'Cannot rout into an enemy-occupied hex';
  // SK1 3.6: a routing unit ignores any building or woods hex "it cannot enter due to stacking limits"
  // (three squad-equivalents and four SMC per side, SK1 2.0; per Location, ASLRB A5.1). Full ASL routs there "even if
  // overstacked" (A10.51): only a capacity refuses it (`stackCap`).
  const limit = stackCap(env, plainHex(env, toLoc) ? to : toLoc, side);
  if (limit) {
    const here = personnelAt(env, toLoc, side).filter((p) => p.id !== unit);
    const all = [...here, pieceOf(env, unit)];
    if (squadEquivalents(env, all) > limit.se) return `Stacking limit: ${limit.se} squad-equivalents${limit.note ? ` (${limit.note})` : ''}`;
    if (all.filter((p) => smc(env, p)).length > limit.smc) return `Stacking limit: ${limit.smc} SMC`;
  }
  const { all, directing } = enemyNodes(env, side);
  for (const eh of all) {
    if (!directing.has(eh)) continue;
    const watching = seen.has(eh) || routLos(env, from, eh);
    if (watching && nodeDistance(env, to, eh) < nodeDistance(env, from, eh)) return `Cannot rout toward the enemy in ${hexName(env, hexOfLoc(eh))} (SK1 3.6: no step that shortens the range to a Known enemy unit in its LOS, even a broken one)`;
    if (enemyNear(env, from, eh, nodeDistance(env, from, eh) === 1) && enemyNear(env, toLoc, eh, nodeDistance(env, to, eh) === 1)) return `Cannot rout from one hex adjacent to ${hexName(env, hexOfLoc(eh))} to another`;
  }
  return env.query('rout.newAdjacencyIllegal', { unit, from, to: toLoc, seen }, null);
}

interface RoutPlan {
  /** Where the plan was made from. */
  from: LocId;
  cost: Map<LocId, number>;
  /** For each node, the nodes it is reached from on a shortest path. */
  prev: Map<LocId, LocId[]>;
  /**
   * The Locations the rout must make for: the nearest shelters (or any reachable Location when none is). One beside an
   * enemy unit is made for all the same, but is no place to stop (see `refigure`).
   */
  destinations: Set<LocId>;
  /** Locations on a shortest path toward a destination (for Low Crawl). */
  onTheWay: Set<LocId>;
  /** Whether any building or woods Location can be reached this RtPh. */
  sheltered: boolean;
  /** Full ASL: destinations reached only through a hex the rout need not move through (`rout.avoid`, a known minefield). */
  viaAvoided?: Set<LocId>;
}

/** Plans kept per state and unit: the step, `legal()`, `validate`, the board and Voluntary Break all ask for the same ones. */
const planMemo = new WeakMap<object, Map<PieceId, RoutPlan>>();

/**
 * Plan where a rout must go (SK1 3.6): "the nearest (in MF) building or woods hex within 6 MF", reached by steps the
 * rout restrictions allow (full ASL A10.51: the nearest building or woods Location). A shelter beside an enemy unit the
 * router cannot see is still the one it must make for: the restrictions on the way there count only enemy units in its
 * LOS ("Otherwise a routing unit may move towards an enemy unit"), and it is ignorable only when no farther from a Known
 * Enemy Unit, one in its LOS (SK1 glossary). Arriving there, it may not stop ("the nearest legal woods or building hex
 * not adjacent to an enemy unit") and goes on (see `refigure`). A shelter beside an enemy it can see is never reachable:
 * the step would shorten the range to it, or move from beside it to beside it again.
 * A shelter no farther from a Known Enemy Unit than the start, or another Location of the building the unit
 * starts in, may be ignored in favour of the next nearest; any reachable Location when no shelter is within
 * 6 MF. Path-dependent LOS is approximated by the starting Location's view. Once there the unit may go on
 * into adjacent shelter hexes (see `canStop`).
 */
export function planRout(env: QueryEnv, unitId: PieceId): RoutPlan {
  let m = planMemo.get(env.state);
  if (!m) planMemo.set(env.state, (m = new Map()));
  let plan = m.get(unitId);
  if (!plan) m.set(unitId, (plan = planRoutNow(env, unitId)));
  return plan;
}

function planRoutNow(env: QueryEnv, unitId: PieceId): RoutPlan {
  // Full ASL: a router need not move through a known minefield and may take a longer route to a shelter instead (ASLRB
  // B28.413), but may rout into, out of or within one at its option (A10.51): the shelters nearest without those hexes
  // and the shelters nearest through them are both legal destinations. The Starter Kit avoids nothing.
  const avoid = env.query('rout.avoid', { unit: unitId }, []);
  const plan = planRoutAvoiding(env, unitId, new Set());
  if (!avoid.length) return plan;
  const round = planRoutAvoiding(env, unitId, new Set(avoid));
  const cost = new Map(plan.cost);
  for (const [h, c] of round.cost) if (!cost.has(h) || c < cost.get(h)!) cost.set(h, c);
  const prev = new Map(plan.prev);
  for (const [h, p] of round.prev) prev.set(h, [...new Set([...(prev.get(h) ?? []), ...p])]);
  return {
    from: plan.from,
    cost,
    prev,
    destinations: new Set([...plan.destinations, ...round.destinations]),
    onTheWay: new Set([...plan.onTheWay, ...round.onTheWay]),
    sheltered: plan.sheltered || round.sheltered,
    viaAvoided: new Set([...plan.destinations].filter((h) => !round.destinations.has(h))),
  };
}

function planRoutAvoiding(env: QueryEnv, unitId: PieceId, avoid: Set<HexId>): RoutPlan {
  const unit = pieceOf(env, unitId);
  const start = nodeOf(env, unit)!;
  const side = unit.side;
  return planShelters(env, unitId, {
    start,
    from: start,
    spent: 0,
    mf: env.query('rout.mf', { unit: unitId }, 6),
    seen: new Set(knownEnemyHexes(env, side, start)),
    avoid,
    besideOk: true,
  });
}

/**
 * The nearest shelters from `from`, with `spent` MF already gone. `besideOk`: a shelter beside an enemy unit counts
 * (the Location the rout must make for at the start); otherwise only "legal woods or building hex[es] not adjacent to an
 * enemy unit" do (the rout going on from such a hex). Ignoring is judged from the rout's `start` (SK1 3.6; ASLRB A10.51
 * "than its starting hex", the Comprehensive Rout Example's "as their original hex"); `alsoIgnore`: full ASL, a new
 * destination re-figured from there may ignore that Location's building too (Q&A to A10.51).
 */
function planShelters(env: QueryEnv, unitId: PieceId, o: { start: LocId; from: LocId; spent: number; mf: number; seen: Set<LocId>; avoid: Set<HexId>; besideOk: boolean; alsoIgnore?: LocId }): RoutPlan {
  const { start, from, mf, seen, avoid } = o;
  const side = pieceOf(env, unitId).side;
  const cost = new Map<LocId, number>([[from, o.spent]]);
  const prev = new Map<LocId, LocId[]>();
  const queue: LocId[] = [from];
  while (queue.length) {
    queue.sort((a, b) => cost.get(a)! - cost.get(b)! || (a < b ? -1 : 1));
    const h = queue.shift()!;
    const c = cost.get(h)!;
    for (const n of routNeighbours(env, h).sort()) {
      if (avoid.has(hexOfLoc(n))) continue;
      if (stepIllegal(env, side, h, n, seen, unitId)) continue;
      const nc = c + routStepCost(env, unitId, h, n) + (levelOfLoc(h) ? 0 : env.query('rout.planLeaveMf', { unit: unitId, hex: h, start: h === start && h === from }, 0));
      if (nc > mf) continue;
      const old = cost.get(n);
      if (old === undefined || nc < old) {
        cost.set(n, nc);
        prev.set(n, [h]);
        queue.push(n);
      } else if (nc === old) {
        prev.get(n)!.push(h);
      }
    }
  }
  const shelters = [...cost.keys()].filter((h) => h !== from && h !== start && isShelter(env, h) && (o.besideOk || !enemyAdjacent(env, side, h)));
  // "No further away from a Known Enemy Unit than its starting hex" (SK1 3.6): from any one of them. A shelter must be
  // made for only when it takes the unit farther from them all (ASLRB A10.51 examples: "no farther away from a Known
  // enemy unit than its present position"; "farther away from all KEUs").
  const ignorable = (h: LocId) =>
    inStartBuilding(env, start, h) || (o.alsoIgnore !== undefined && inStartBuilding(env, o.alsoIgnore, h)) || seen.size === 0 || [...seen].some((e) => nodeDistance(env, h, e) <= nodeDistance(env, start, e));
  const destinations = new Set<LocId>();
  if (shelters.length === 0) {
    for (const h of cost.keys()) if (h !== from && h !== start && !endsBesideEnemy(env, side, h)) destinations.add(h);
  } else {
    // "Nearest" by the MF that count for it (full ASL A10.531: not a Fortification's entry cost).
    const near = (h: LocId) => env.query('rout.nearestCost', { unit: unitId, node: h, cost: cost.get(h)! }, cost.get(h)!);
    const sorted = [...shelters].sort((a, b) => near(a) - near(b));
    for (const h of sorted) {
      // Legal if every strictly nearer shelter could be ignored.
      const nearer = sorted.filter((s) => near(s) < near(h));
      if (nearer.every(ignorable)) destinations.add(h);
    }
  }
  const onTheWay = new Set<LocId>();
  const walk = (h: LocId) => {
    if (onTheWay.has(h) || h === from) return;
    onTheWay.add(h);
    for (const p of prev.get(h) ?? []) walk(p);
  };
  for (const d of destinations) walk(d);
  return { from, cost, prev, destinations, onTheWay, sheltered: shelters.length > 0 };
}

/** The Locations on a shortest path in MF from where `plan` was made to `dest` (`dest` included). */
function wayTo(plan: Pick<RoutPlan, 'from' | 'prev'>, dest: LocId): Set<LocId> {
  const way = new Set<LocId>();
  const walk = (h: LocId) => {
    if (way.has(h) || h === plan.from) return;
    way.add(h);
    for (const p of plan.prev.get(h) ?? []) walk(p);
  };
  walk(dest);
  return way;
}

/** Where a rout stands, for judging its next step: fresh from the unit's Location, or as far as it has gone. */
interface RoutView {
  unit: PieceId;
  side: SideId;
  mf: number;
  start: LocId;
  at: LocId;
  spent: number;
  seen: Set<LocId>;
  reached: boolean;
  /**
   * The Starter Kit: the rout has come to a destination hex of its starting building and gone on only through hexes of that
   * building since (`insideAfter`): each is "another building ... hex" it may stop in, yet the unit may still rout out of
   * the building, so (unlike `reached`) this does not bind it to shelter.
   */
  inside?: boolean;
  /** The plan; `cost` (MF from the start) only before the first step. */
  plan: Pick<RoutPlan, 'destinations' | 'onTheWay' | 'sheltered'> & Partial<Pick<RoutPlan, 'cost'>>;
  /** Full ASL: the rout designates its destination (ASLRB A10.51). */
  designates?: boolean;
  /** Full ASL: the destination designated (or the only legal one); `plan.destinations` is then just it. */
  dest?: LocId;
  /** Full ASL: a destination must be designated before the next step (more than one is legal). */
  undesignated?: boolean;
  /** Full ASL: the Locations on a shortest path to `dest` from where it was designated (A10.51's entrenchment EXC). */
  way?: Set<LocId>;
  /** Full ASL: the rout has left `way`. */
  offWay?: boolean;
  /** Full ASL: the last step went beneath an entrenchment where Interdiction could otherwise have fallen. */
  diverted?: boolean;
  /** Full ASL: where the destination was last re-figured from (its building may be ignored, Q&A to A10.51). */
  refigured?: LocId;
  /** Full ASL: the Locations the rout has stood in (A10.51: having reached shelter it goes on only into *another* one). */
  visited?: Set<LocId>;
}

const designates = (env: QueryEnv, unit: PieceId) => env.query('rout.designates', { unit }, false);

/**
 * The MF of a rout: the unit's, or less when an escorting leader has fewer of his own. A wounded SMC has three MF in the
 * RtPh (SK1 3.6 "All broken units, except wounded SMC, have 6 MF"; ASLRB A17.2 "even ... during the RtPh"), and a leader
 * routing with a broken unit "must remain with the unit throughout the RtPh" (SK1 3.6), so the two rout on three MF.
 */
function stackMf(env: QueryEnv, unitId: PieceId, escort: PieceId[]): number {
  const own = env.query('rout.mf', { unit: unitId }, 6);
  return Math.min(own, ...escort.map((l) => env.query('rout.escortMf', { leader: l }, null) ?? env.query('rout.mf', { unit: l }, 6)));
}

/** The view narrowed to one destination (full ASL: the one designated). */
const narrowTo = (v: RoutView, dest: LocId, way?: Set<LocId>): RoutView => ({ ...v, dest, undesignated: false, plan: { ...v.plan, destinations: new Set([dest]) }, ...(way ? { way } : {}) });

/**
 * Full ASL: the destinations the rout may designate from this view (ASLRB A10.51): those of the plan it can still reach,
 * by legal steps, this RtPh. Kept per state and unit.
 */
const designationMemo = new WeakMap<object, Map<string, LocId[]>>();
function designationOptions(env: QueryEnv, v: RoutView): LocId[] {
  let m = designationMemo.get(env.state);
  if (!m) designationMemo.set(env.state, (m = new Map()));
  const key = `${v.unit}@${v.at}:${v.spent}:${v.mf}:${[...v.plan.destinations].sort().join(',')}`;
  let out = m.get(key);
  if (!out) {
    out = [...v.plan.destinations].sort().filter((d) => reachableEnds(env, narrowTo(v, d), true).size > 0);
    m.set(key, out);
  }
  return out;
}

/**
 * Full ASL: settle the view's designation (ASLRB A10.51): the destination designated, or the only legal one; with more
 * than one legal and none designated, the rout waits for its designation (`undesignated`). With no building or woods in
 * reach there is nothing to designate: it may end in any Location the restrictions allow.
 */
function settleDesignation(env: QueryEnv, v: RoutView, designated: LocId | undefined, way: (dest: LocId) => Set<LocId>): RoutView {
  if (!v.designates || !v.plan.sheltered) return v;
  if (designated) return narrowTo(v, designated, way(designated));
  const opts = designationOptions(env, v);
  if (opts.length === 1) return narrowTo(v, opts[0]!, way(opts[0]!));
  return { ...v, undesignated: opts.length > 1 };
}

/** `settle`: full ASL, narrow the plan to the destination designated or the only legal one (false: keep them all open). */
function freshView(env: QueryEnv, unitId: PieceId, leaders: PieceId[] = [], settle = true): RoutView {
  const u = pieceOf(env, unitId);
  const start = nodeOf(env, u)!;
  const plan = planRout(env, unitId);
  const v: RoutView = { unit: unitId, side: u.side, mf: stackMf(env, unitId, leaders), start, at: start, spent: 0, seen: new Set(), reached: false, plan };
  if (!designates(env, unitId)) return v;
  if (!settle) return { ...v, designates: true };
  const st = routState(env);
  const chosen = st?.designated?.unit === unitId ? st.designated.to : undefined;
  return settleDesignation(env, { ...v, designates: true }, chosen, (d) => wayTo(plan, d));
}

function activeView(env: QueryEnv, act: ActiveRout): RoutView {
  const u = pieceOf(env, act.unit);
  const v: RoutView = {
    unit: act.unit,
    side: u.side,
    mf: stackMf(env, act.unit, act.escort),
    start: act.start,
    at: nodeOf(env, u)!,
    spent: act.spent,
    seen: new Set(act.seen),
    reached: act.reached,
    plan: { destinations: new Set(act.destinations), onTheWay: new Set(), sheltered: act.sheltered },
  };
  if (!designates(env, act.unit)) {
    let inside = false;
    let from = act.start;
    for (const to of act.path) {
      inside = insideAfter(env, { ...v, inside }, from, to);
      from = to;
    }
    return inside ? { ...v, inside } : v;
  }
  const full: RoutView = {
    ...v,
    designates: true,
    visited: new Set([act.start, ...act.path]),
    ...(act.refigured ? { refigured: act.refigured } : {}),
    ...(act.diverted ? { diverted: true } : {}),
    ...(act.way ? { way: new Set(act.way), offWay: act.path.some((p) => !act.way!.includes(p)) } : {}),
  };
  if (act.dest) return { ...full, dest: act.dest };
  return settleDesignation(env, full, undefined, (d) => wayTo(refigurePlan(env, act, full), d));
}

/** The view after stepping into `to` (no legality check). `diverted`: beneath an entrenchment where it could be interdicted. */
function afterStep(env: QueryEnv, v: RoutView, toLoc: LocId, cost: number, diverted = false): RoutView {
  const next: RoutView = {
    ...v,
    at: toLoc,
    spent: v.spent + cost,
    seen: new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]),
    reached: v.reached || arrives(env, v, v.at, toLoc),
    inside: insideAfter(env, v, v.at, toLoc),
    ...(v.designates ? { diverted, visited: new Set([...(v.visited ?? [v.at]), toLoc]), ...(v.way ? { offWay: !!v.offWay || !v.way.has(toLoc) } : {}) } : {}),
  };
  if (mustGoOn(env, next)) return refigure(env, next);
  return refigureForSighting(env, next) ?? next;
}

/** Has the rout come to the shelter it had to make for, only to find it beside an enemy unit (SK1 3.6)? */
/**
 * The rout has entered the building or woods hex it had to make for, and that hex is beside an enemy unit: it goes on
 * (SK1 3.6 "the nearest legal woods or building hex not adjacent to an enemy unit"). Only when a building or woods was in
 * reach: with none, "a broken unit may rout to any hex consistent with the above restrictions", and those bar ending
 * beside an unbroken Known enemy unit only, so a hex beside a broken one is a legal end (`endsBesideEnemy`).
 */
const mustGoOn = (env: QueryEnv, v: RoutView): boolean => v.plan.sheltered && !v.reached && v.at !== v.start && v.plan.destinations.has(v.at) && enemyAdjacent(env, v.side, v.at);

/**
 * Full ASL: the step brought a Known enemy unit into the router's view that prevents it reaching its designated
 * destination this RtPh: "a new destination is re-figured from that point" (ASLRB A10.51). Null when it does not.
 */
function refigureForSighting(env: QueryEnv, v: RoutView): RoutView | null {
  if (!v.designates || !v.dest || v.reached || v.at === v.dest) return null;
  if (!knownEnemyHexes(env, v.side, v.at).some((e) => !v.seen.has(e))) return null;
  if (reachableEnds(env, v, true).size > 0 || reachableEnds(env, v, true, false).size === 0) return null;
  return refigure(env, v);
}

/**
 * The rout has entered the building or woods hex it had to make for, and it is beside an enemy unit (one out of the
 * router's LOS when it set out): it may not stop there, and goes on with the MF left to "the nearest legal woods or
 * building hex not adjacent to an enemy unit", or, with none in reach, any hex the restrictions allow (SK1 3.6). Full
 * ASL: the same when a newly-Known enemy unit prevents reaching the designated destination; the new one is designated
 * again, and the building the unit now stands in may be ignored (ASLRB A10.51; Q&A to A10.51).
 */
function refigure(env: QueryEnv, v: RoutView): RoutView {
  const seen = new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]);
  const plan = planShelters(env, v.unit, { start: v.start, from: v.at, spent: v.spent, mf: v.mf, seen, avoid: new Set(), besideOk: false, ...(v.designates ? { alsoIgnore: v.at } : {}) });
  const next: RoutView = { ...v, seen, plan: { destinations: plan.destinations, onTheWay: plan.onTheWay, sheltered: plan.sheltered } };
  if (!v.designates) return next;
  const { dest: _d, way: _w, offWay: _o, undesignated: _u, ...rest } = next;
  void _d, _w, _o, _u;
  // Within the search, every re-figured destination stays open (the player designates one when the rout gets there).
  return { ...rest, refigured: v.at, undesignated: plan.sheltered && plan.destinations.size > 1, ...(plan.sheltered && plan.destinations.size === 1 ? { dest: [...plan.destinations][0]!, way: wayTo(plan, [...plan.destinations][0]!) } : {}) };
}

/**
 * Does the step from `from` into `to` bring the rout to shelter, after which it may go on only into further building or
 * woods Locations (`canStop`)? Entering one of its destinations outside the starting building does. So does (in the
 * Starter Kit) leaving another hex of the starting building (not beside an enemy) for a building or woods hex of
 * something else: that hex was a legal end the unit was free not to ignore (SK1 3.6 "may ignore any building hex that is
 * part of a building it is already in"), and from it the unit "can immediately enter another building or woods hex". A
 * step from the starting building into Open Ground leaves the rout free to head for its destinations. Full ASL: only its
 * designated destination (ASLRB A10.51 "must attempt to reach it").
 */
function arrives(env: QueryEnv, v: RoutView, from: LocId, to: LocId): boolean {
  if (!v.plan.sheltered || inStartBuilding(env, v.start, to)) return false;
  if (v.plan.destinations.has(to)) return !enemyAdjacent(env, v.side, to);
  if (v.designates) return false;
  return from !== v.start && inStartBuilding(env, v.start, from) && !enemyAdjacent(env, v.side, from) && isShelter(env, to);
}

/**
 * Is the rout, after stepping from `from` into `to`, still within its starting building having come there through one of
 * its destination hexes (`RoutView.inside`)? "Upon reaching the nearest legal woods or building hex not adjacent to an
 * enemy unit, a routing unit must stop ... unless the unit can immediately enter another building or woods hex" (SK1
 * 3.6): another building hex, even of the same building. So a unit that reached the nearest hex of its own building may
 * go on through that building and stop in any hex of it not adjacent to an enemy unit, while it "may always rout out of a
 * building in which it begins its RtPh". The Starter Kit only; full ASL designates its destination (ASLRB A10.51).
 */
function insideAfter(env: QueryEnv, v: RoutView, from: LocId, to: LocId): boolean {
  if (v.designates || !v.plan.sheltered || !inStartBuilding(env, v.start, to) || !isShelter(env, to)) return false;
  if (v.inside) return true;
  return from !== v.start && inStartBuilding(env, v.start, from) && v.plan.destinations.has(from) && !enemyAdjacent(env, v.side, from);
}

/**
 * May the rout end here? In one of its destinations, or (having reached one) in a further building or
 * woods hex not beside an enemy: "must stop ... unless the unit can immediately enter another building
 * or woods hex" (SK1 3.6). Full ASL also beneath an entrenchment entered on the shortest path to the destination to avoid
 * Interdiction, "even if it can no longer reach that woods/building hex in a single RtPh" (ASLRB A10.51).
 */
function canStop(env: QueryEnv, v: RoutView): boolean {
  if (v.at === v.start) return false;
  if (v.plan.destinations.has(v.at)) return !mustGoOn(env, v);
  if (v.diverted && v.way?.has(v.at) && !v.offWay && !endsBesideEnemy(env, v.side, v.at)) return true;
  if (v.inside && isShelter(env, v.at) && !enemyAdjacent(env, v.side, v.at)) return true;
  return v.reached && isShelter(env, v.at) && !enemyAdjacent(env, v.side, v.at);
}

/** Could the rout still end legally somewhere from here with the MF left? */
const finishReachable = (env: QueryEnv, v: RoutView): boolean => reachableEnds(env, v, true).size > 0;

/**
 * Whether a rout of `unit` setting out from where it stands now could end legally this RtPh (full ASL, ASLRB A10.41: a unit
 * may break voluntarily only if that will not get it eliminated for Failure to Rout). Pinned or not, as it would be once
 * broken. Full ASL: to any destination it could designate.
 */
export const routFinishable = (env: QueryEnv, unit: PieceId): boolean => finishReachable(env, freshView(env, unit, [], false));

/**
 * Whether a rout of `unit` from where it stands now could end legally this RtPh without entering a Location where it would
 * be subject to Interdiction, and without Low Crawl: for A20.21's surrender test ("cannot rout away ... without being
 * subject to Interdiction"), which Prisoners will ask.
 */
export const routFinishableUninterdicted = (env: QueryEnv, unit: PieceId): boolean => reachableEnds(env, freshView(env, unit, [], false), true, true, true).size > 0;

/**
 * The Locations the rout can still end in from where it stands, by legal steps with the MF left (`first`: stop at
 * the first found). The destinations fixed at the start may have closed: a step that brings a Known enemy unit
 * into view bars routing toward it, and ASLRB A10.51 then has the destination "re-figured from that point". `look`: count
 * the Known enemy units in LOS of where it stands (false: only those seen before it got there). `safe`: only through
 * Locations where it could not be interdicted.
 */
function reachableEnds(env: QueryEnv, v: RoutView, first = false, look = true, safe = false): Set<LocId> {
  const ends = new Set<LocId>();
  if (canStop(env, v)) {
    ends.add(v.at);
    if (first) return ends;
  }
  const seen = look ? new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]) : v.seen;
  const key = (h: LocId, reached: boolean, inside: boolean) => `${h}:${reached ? 1 : 0}${inside ? 1 : 0}`;
  const best = new Map<string, number>([[key(v.at, v.reached, !!v.inside), v.spent]]);
  const queue: { h: LocId; reached: boolean; inside: boolean; c: number }[] = [{ h: v.at, reached: v.reached, inside: !!v.inside, c: v.spent }];
  while (queue.length) {
    queue.sort((a, b) => a.c - b.c || (a.h < b.h ? -1 : 1));
    const { h, reached, inside, c } = queue.shift()!;
    for (const n of routNeighbours(env, h).sort()) {
      if (reached && !isShelter(env, n)) continue;
      if (stepIllegal(env, v.side, h, n, seen, v.unit)) continue;
      if (safe && levelOfLoc(n) === 0 && interdicted(env, v.side, n, h).length > 0) continue;
      const nc = c + routStepCost(env, v.unit, h, n);
      if (nc > v.mf) continue;
      const nr = reached || arrives(env, v, h, n);
      const ni = insideAfter(env, { ...v, inside }, h, n);
      // The shelter it had to make for is beside an enemy unit: from there the rout goes on, re-figured.
      const there: RoutView = { ...v, at: n, spent: nc, seen, reached: nr, inside: ni, ...(v.designates ? { diverted: false, ...(v.way ? { offWay: true } : {}) } : {}) };
      if (mustGoOn(env, there)) {
        const r = refigure(env, there);
        for (const e of reachableEnds(env, r.undesignated ? { ...r, undesignated: false } : r, first, true, safe)) ends.add(e);
        if (first && ends.size) return ends;
        continue;
      }
      if (canStop(env, there)) {
        ends.add(n);
        if (first) return ends;
      }
      const k = key(n, nr, ni);
      if (best.has(k) && best.get(k)! <= nc) continue;
      best.set(k, nc);
      queue.push({ h: n, reached: nr, inside: ni, c: nc });
    }
  }
  return ends;
}

/**
 * Where the rout under way can still end (the board's ROUT END Locations), or null when none is under way or it
 * had no building or woods in reach (then it may end anywhere away from the enemy, SK1 3.6).
 */
export function activeRoutEnds(env: QueryEnv): Set<LocId> | null {
  const act = activeRout(env);
  if (!act?.sheltered || !env.state.pieces[act.unit]) return null;
  const v = activeView(env, act);
  return reachableEnds(env, v.undesignated ? { ...v, undesignated: false } : v);
}

/**
 * Full ASL: the MF from `from` to `dest` by legal rout steps, with the Known enemy units the rout has seen (ASLRB A10.52's
 * "towards": a Low Crawl ends nearer its destination in MF); Infinity beyond the rout's MF.
 */
function mfToward(env: QueryEnv, v: RoutView, from: LocId, dest: LocId): number {
  if (from === dest) return 0;
  const seen = new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]);
  const cost = new Map<LocId, number>([[from, 0]]);
  const queue: LocId[] = [from];
  while (queue.length) {
    queue.sort((a, b) => cost.get(a)! - cost.get(b)! || (a < b ? -1 : 1));
    const h = queue.shift()!;
    if (h === dest) return cost.get(h)!;
    for (const n of routNeighbours(env, h).sort()) {
      if (stepIllegal(env, v.side, h, n, seen, v.unit)) continue;
      const nc = cost.get(h)! + routStepCost(env, v.unit, h, n);
      if (nc > v.mf) continue;
      if (!cost.has(n) || nc < cost.get(n)!) {
        cost.set(n, nc);
        queue.push(n);
      }
    }
  }
  return Infinity;
}

export const DESIGNATE_FIRST = 'Designate the destination first (ASLRB A10.51: at the start of its rout a routing unit must designate its destination)';

/** Why the rout may not step into `to` next (null when it may). */
function stepCheck(env: QueryEnv, v: RoutView, toLoc: LocId, lowCrawl: boolean, woods = false, beneath = false): string | null {
  // A pinned broken unit cannot rout (SK4 8.2.1: a hut collapsing pins even a broken unit, "unable to rout").
  if (isPinned(pieceOf(env, v.unit))) return 'A pinned unit cannot rout';
  // Full ASL: from where it stands the unit may first have to get free (ASLRB B26.41: off the Wire).
  if (v.at === nodeOf(env, pieceOf(env, v.unit))) {
    const first = env.query('rout.stepFirst', { unit: v.unit }, null);
    if (first) return first;
  }
  if (v.undesignated) return DESIGNATE_FIRST;
  const seen = new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]);
  const err = stepIllegal(env, v.side, v.at, toLoc, seen, v.unit);
  if (err) return err;
  if (woods && (lowCrawl || !woodsRoadStep(env, v.at, toLoc))) return 'Only a Woods-Road hex entered along the road offers its woods';
  if (lowCrawl) {
    if (v.spent > 0) return v.designates ? 'Low Crawl is a rout of exactly one Location (ASLRB A10.52)' : 'Low Crawl is a rout of exactly one hex';
    const noCrawl = env.query('rout.lowCrawlIllegal', { unit: v.unit }, null);
    if (noCrawl) return noCrawl;
    if (v.dest && env.query('rout.crawlToward', { unit: v.unit }, 'shortest') === 'nearer') {
      // ASLRB A10.52 "rout must still be towards the nearest woods/building Location": nearer it in MF, by any legal step
      // (Q&A to A10.52: not necessarily on the shortest path).
      if (toLoc !== v.dest && !(mfToward(env, v, toLoc, v.dest) < mfToward(env, v, v.at, v.dest))) return `Low Crawl must end nearer in MF to its destination, ${hexName(env, v.dest)} (ASLRB A10.52)`;
    } else if (!v.plan.onTheWay.has(toLoc) && !v.plan.destinations.has(toLoc)) return headingRefusal(env, v, toLoc, 'Low Crawl must head toward the nearest building or woods');
    // Low Crawl ends the rout in the hex entered (SK1 3.6 "it still may not be adjacent to an unbroken Known Enemy Unit").
    if (endsBesideEnemy(env, v.side, toLoc)) return 'Low Crawl may not end beside an unbroken Known enemy unit';
    return null;
  }
  const cost = beneathOrStepCost(env, v.unit, v.at, toLoc, woods, beneath);
  if (typeof cost === 'string') return cost;
  if (v.spent + cost > v.mf) return `Not enough MF (${v.mf}) for that rout path`;
  if (v.reached && !isShelter(env, toLoc)) return `Rout must stop in ${v.at}`;
  if (v.reached && v.visited?.has(toLoc)) return `Having reached shelter, a rout goes on only into another building or woods Location (ASLRB A10.51), not back into ${hexName(env, toLoc)}`;
  const diverted = beneath && !!v.way && levelOfLoc(toLoc) === 0 && interdicted(env, v.side, toLoc, v.at).length > 0;
  if (!finishReachable(env, afterStep(env, v, toLoc, cost, diverted))) {
    if (!v.plan.sheltered) return 'With no building or woods in reach, the rout must end in a hex not beside an unbroken Known enemy unit (SK1 3.6)';
    return headingRefusal(env, v, toLoc, v.dest ? `Rout must head for its designated destination, ${hexName(env, v.dest)} (ASLRB A10.51)` : 'Rout must head for the nearest legal building or woods hex');
  }
  return null;
}

/**
 * A refusal for a step that does not lead to the rout's nearest building or woods, saying why when the cause is a Known
 * enemy unit the step would bring into view: from there, entering the shelter would shorten the range to it, which SK1
 * 3.6 forbids "even if it is broken" (without it a Low Crawl is refused with no reason given). Otherwise it
 * names the shelter and the first step that does lead there.
 */
function headingRefusal(env: QueryEnv, v: RoutView, to: LocId, base: string): string {
  const dests = [...v.plan.destinations].filter((d) => d !== v.at).sort();
  if (dests.length === 0) return base;
  const names = dests.map(hexNamer(env)).join(' or ');
  const seen = new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]);
  const firstSteps = routNeighbours(env, v.at).filter((n) => v.plan.onTheWay.has(n) || v.plan.destinations.has(n)).sort();
  const via = firstSteps.length && !firstSteps.some((h) => dests.includes(h)) ? `; the way there is through ${firstSteps.map(hexNamer(env)).join(' or ')}` : '';
  // A shelter next door can be farther in MF than one two hexes off (a building uphill: COT doubled, SK4 1.1.1), and
  // "nearest" is in MF (SK1 3.6): give both costs, or the refusal reads as wrong.
  const cost = v.plan.cost;
  const toMf = cost?.get(to);
  const destMf = Math.min(...dests.map((d) => cost?.get(d) ?? Infinity));
  if (toMf !== undefined && destMf < toMf && isShelter(env, to) && !enemyAdjacent(env, v.side, to)) {
    return `${base} (${names}): ${hexName(env, to)} is a building or woods hex too, but ${toMf} MF away against ${destMf} for ${names} (SK1 3.6: nearest in MF)${via}`;
  }
  for (const e of knownEnemyUnits(env, v.side).sort(byId)) {
    const eh = enemyNode(env, e);
    if (seen.has(eh) || !routLos(env, to, eh)) continue;
    if (!dests.some((d) => nodeDistance(env, d, eh) < nodeDistance(env, to, eh))) continue;
    return `${base}: from ${hexName(env, to)} the ${pieceLabel(env, e)} in ${hexName(env, hexOfLoc(eh))} would be in its LOS, and ${names} is closer to it (SK1 3.6: no rout toward a Known enemy unit in its LOS, even a broken one)${via}`;
  }
  return `${base} (${names})${via}`;
}

/**
 * A refusal to end the rout where it stands, naming where it may still end; in a building or woods hex, saying that
 * this one is not it: the rout ends in the nearest building or woods hex in MF not adjacent to an enemy unit, unless
 * that one is no farther from a Known enemy unit than the start (SK1 3.6).
 */
function stopRefusal(env: QueryEnv, v: RoutView, base: string): string {
  const reachable = [...reachableEnds(env, v)].filter((h) => h !== v.at).sort();
  if (reachable.length === 0) return base;
  // The shelters it set out for, while it can still reach them; past them it may go on into the next (see `canStop`).
  const planned = reachable.filter((h) => v.plan.destinations.has(h));
  const ends = planned.length ? planned : reachable;
  const here = isShelter(env, v.at)
    ? `; ${hexName(env, v.at)} is not it (SK1 3.6: the nearest in MF and not adjacent to an enemy unit, unless that one is no farther from a Known enemy unit than the start)`
    : '';
  return `${base} (${ends.map(hexNamer(env)).join(' or ')})${here}`;
}

/** A legal destination to designate, with the MF to it from where the rout stands (full ASL, ASLRB A10.51). */
export interface RoutDestination {
  to: LocId;
  mf: number;
}

/**
 * Full ASL: the destinations `unit` may designate now (ASLRB A10.51), with their MF from where it stands; empty when it
 * need not (one legal destination, none designated yet, is taken without asking; none at all with no shelter in reach),
 * or has designated already, or is not the unit whose rout comes next.
 */
export function routDesignations(env: QueryEnv, unit: PieceId): RoutDestination[] {
  const st = routState(env);
  if (!st || env.state.phase !== 'RtPh' || !designates(env, unit)) return [];
  const act = st.active;
  let v: RoutView;
  if (act) {
    if (act.unit !== unit) return [];
    v = activeView(env, act);
  } else {
    if (st.designated || startIllegal(env, st, { unit, side: env.state.pieces[unit]?.side ?? '' })) return [];
    v = freshView(env, unit);
  }
  if (!v.undesignated) return [];
  const opts = designationOptions(env, v);
  const cost = act ? refigurePlan(env, act, v).cost : planRout(env, unit).cost;
  return opts.map((to) => ({ to, mf: (cost.get(to) ?? 0) - v.spent }));
}

/** The plan a re-figured rout designates from: from where it stands, its MF spent (ASLRB A10.51 "from that point"). */
function refigurePlan(env: QueryEnv, act: ActiveRout, v: RoutView): RoutPlan {
  return planShelters(env, act.unit, { start: act.start, from: v.at, spent: v.spent, mf: v.mf, seen: new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]), avoid: new Set(), besideOk: false, ...(act.refigured ? { alsoIgnore: act.refigured } : {}) });
}

/**
 * Full ASL: why `unit` may not designate `to` as its destination now (ASLRB A10.51), or null. The reasons say which rule
 * shuts a building or woods Location out: not the nearest in MF, a rout toward a Known enemy unit in its LOS, no legal way
 * there this RtPh.
 */
export function designateIllegal(env: QueryEnv, unit: PieceId, to: LocId): string | null {
  const st = routState(env);
  if (!st || env.state.phase !== 'RtPh') return 'Not the Rout Phase';
  if (!designates(env, unit)) return 'Destinations are not designated in this game (SK1 3.6)';
  const p = env.state.pieces[unit];
  if (!p) return 'No such unit';
  if (st.active && st.active.unit !== unit) return `${st.active.unit} has not finished routing`;
  if (st.active?.dest || st.designated?.unit === unit) return 'Its destination is designated already (ASLRB A10.51: it must attempt to reach it)';
  if (st.designated) return `${st.designated.unit} has designated its destination: its rout comes first`;
  if (!st.active) {
    const err = startIllegal(env, st, { unit, side: p.side });
    if (err) return err;
  }
  const opts = routDesignations(env, unit);
  if (opts.some((o) => o.to === to)) return null;
  if (opts.length === 0) return 'There is no destination to designate: it goes to the one building or woods Location it can, or (none in reach) to any Location the rout restrictions allow (ASLRB A10.51)';
  return destinationRefusal(env, unit, to, opts);
}

/** Why a Location is not among the legal destinations `opts`, in the words of A10.51. */
function destinationRefusal(env: QueryEnv, unit: PieceId, to: LocId, opts: RoutDestination[]): string {
  const act = routState(env)?.active;
  const v = act?.unit === unit ? activeView(env, act) : freshView(env, unit);
  const names = opts.map((o) => hexName(env, o.to)).join(' or ');
  if (!isShelter(env, to)) return `Not a building or woods Location (ASLRB A10.51: the destination is the nearest building or woods Location; ${names})`;
  const plan = act?.unit === unit ? refigurePlan(env, act, v) : planRout(env, unit);
  const mf = plan.cost.get(to);
  if (mf !== undefined) {
    const there = mf - v.spent;
    if (plan.destinations.has(to)) return `No legal way to ${hexName(env, to)} this RtPh (ASLRB A10.51)`;
    if (enemyAdjacent(env, v.side, to) && !plan.destinations.has(to)) return `${hexName(env, to)} is ADJACENT to a Known enemy unit (ASLRB A10.5)`;
    const nearer = opts.filter((o) => o.mf < there);
    const shown = nearer.length ? nearer : opts;
    return `${there} MF away against ${shown.map((o) => `${o.mf} MF for ${hexName(env, o.to)}`).join(', ')} (ASLRB A10.51: nearest in MF)`;
  }
  const seen = new Set([...v.seen, ...knownEnemyHexes(env, v.side, v.at)]);
  const { directing } = enemyNodes(env, v.side);
  for (const e of knownEnemyUnits(env, v.side).sort(byId)) {
    const eh = enemyNode(env, e);
    if (!directing.has(eh) || !seen.has(eh)) continue;
    if (nodeDistance(env, to, eh) < nodeDistance(env, v.at, eh)) return `Toward the Known ${pieceLabel(env, e)} in ${hexName(env, hexOfLoc(eh))} (ASLRB A10.51: no rout that decreases the range to a Known armed enemy unit in its LOS)`;
  }
  return `Not reachable by legal rout steps within ${v.mf} MF this RtPh (ASLRB A10.51)`;
}

/**
 * Full ASL: the way a rout of `unit` would take to destination `to` (ASLRB A10.51), for the board's preview: a shortest
 * legal path in MF from where it stands, its MF, and the Locations on it where Interdiction could fall (A10.53: Open
 * Ground in the LOS and Normal Range of an enemy able to fire). Null when `to` is not reachable.
 */
export function routPreview(env: QueryEnv, unit: PieceId, to: LocId): { path: LocId[]; mf: number; interdiction: LocId[] } | null {
  const act = routState(env)?.active;
  const p = env.state.pieces[unit];
  if (!p) return null;
  const v = act?.unit === unit ? activeView(env, act) : freshView(env, unit, [], false);
  const plan = act?.unit === unit ? refigurePlan(env, act, v) : planRout(env, unit);
  const c = plan.cost.get(to);
  if (c === undefined) return null;
  const path: LocId[] = [to];
  for (let h = to; h !== plan.from; ) {
    const prev = [...(plan.prev.get(h) ?? [])].sort()[0];
    if (!prev) return null;
    path.unshift(prev);
    h = prev;
  }
  const interdiction = path.slice(1).filter((l, i) => levelOfLoc(l) === 0 && interdicted(env, p.side, l, path[i]).length > 0);
  return { path, mf: c - v.spent, interdiction };
}

/** Shelter Locations near `unit` that it may not designate, each with its reason (full ASL, ASLRB A10.51): the wheel greys them. */
export function refusedDestinations(env: QueryEnv, unit: PieceId, limit = 6): { to: LocId; why: string }[] {
  const opts = routDesignations(env, unit);
  if (!opts.length) return [];
  const act = routState(env)?.active;
  const p = pieceOf(env, unit);
  const at = nodeOf(env, p)!;
  const plan = act?.unit === unit ? refigurePlan(env, act, activeView(env, act)) : planRout(env, unit);
  const map = statics(env).map;
  const near = [...map.hexes()]
    .filter((h) => map.distance(h.id, hexOfLoc(at)) <= 3)
    .flatMap((h) => locationsOf(env, h.id).filter((l) => !parseLoc(l).sub))
    .filter((l) => l !== at && isShelter(env, l) && !opts.some((o) => o.to === l) && knownEnemyAt(env, l, p.side).length === 0);
  const rank = (l: LocId) => plan.cost.get(l) ?? 100 + nodeDistance(env, at, l);
  return near
    .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
    .slice(0, limit)
    .map((to) => ({ to, why: destinationRefusal(env, unit, to, opts) }));
}

/** Leaders stacked with a broken unit who may elect to rout along with it (SK1 3.6). */
export function routEscorts(env: QueryEnv, unit: PieceId): PieceId[] {
  const st = routState(env);
  const u = env.state.pieces[unit];
  // A leader stacked with it: in its Location (ASLRB A2.8).
  const loc = u && locOf(env.state, u);
  if (!st || !u || !loc) return [];
  return Object.values(env.state.pieces)
    .filter((p) => p.side === u.side && p.id !== unit && !!smc(env, p) && locOf(env.state, p) === loc && !isBroken(p) && !isPinned(p) && !st.escorted?.includes(p.id))
    .filter((p) => env.query('rout.escortIllegal', { leader: p.id }, null) === null)
    .sort(byId)
    .map((p) => p.id);
}

/** The rout under way, if any. */
export const activeRout = (env: QueryEnv): ActiveRout | undefined => routState(env)?.active;

/** MF a routing unit has left (its whole allotment before it starts, with these `leaders` routing along). */
export function routMfLeft(env: QueryEnv, unit: PieceId, leaders: PieceId[] = []): number {
  const act = activeRout(env);
  return act?.unit === unit ? stackMf(env, unit, act.escort) - act.spent : stackMf(env, unit, leaders);
}

/** Why `unit` may not begin a rout now (with these leaders), or null. */
function startIllegal(env: QueryEnv, st: RoutState, a: { unit: PieceId; side: SideId; leaders?: PieceId[] }): string | null {
  const u = env.state.pieces[a.unit];
  if (!u || u.side !== st.side || u.side !== a.side) return 'Not your unit to rout';
  if (st.active) return st.active.unit === a.unit ? 'The unit is already routing' : `${st.active.unit} has not finished routing`;
  if (st.designated && st.designated.unit !== a.unit) return `${st.designated.unit} has designated its destination: its rout comes first`;
  if (st.done.includes(a.unit)) return 'Unit already routed';
  if (!isBroken(u)) return 'Only broken units under DM may rout';
  const barred = routBarred(env, u);
  if (barred) return ROUT_BAR_TEXT[barred];
  const start = locOf(env.state, u)!;
  // SK1 3.6: an unpinned, unbroken leader already stacked with the unit (in its Location) may rout with it, once.
  for (const l of a.leaders ?? []) {
    const lp = env.state.pieces[l];
    if (!lp || !smc(env, lp) || lp.side !== a.side || locOf(env.state, lp) !== start || isBroken(lp) || isPinned(lp)) {
      return `${l} cannot rout with the unit`;
    }
    if (st.escorted?.includes(l)) return `${l} has already routed with a unit this phase`;
    const own = env.query('rout.escortIllegal', { leader: l }, null);
    if (own) return own;
  }
  if (new Set(a.leaders ?? []).size !== (a.leaders ?? []).length) return 'A leader is listed twice';
  return null;
}

function stepActionIllegal(env: QueryEnv, a: RoutAction & { type: 'rout.step' }): string | null {
  if (env.state.phase !== 'RtPh') return 'Not the Rout Phase';
  const st = routState(env);
  if (!st) return 'Not the Rout Phase';
  const act = st.active;
  if (act?.unit === a.unit) {
    if (a.lowCrawl) return designates(env, a.unit) ? 'Low Crawl is a rout of exactly one Location (ASLRB A10.52)' : 'Low Crawl is a rout of exactly one hex';
    if (a.leaders?.length) return 'Leaders join a rout at its first hex';
    const u = env.state.pieces[a.unit];
    if (!u || u.side !== a.side) return 'Not your unit to rout';
    return stepCheck(env, activeView(env, act), a.to, false, !!a.woods, !!a.beneath);
  }
  const err = startIllegal(env, st, a);
  if (err) return err;
  return stepCheck(env, freshView(env, a.unit, a.leaders ?? []), a.to, !!a.lowCrawl, !!a.woods, !!a.beneath);
}

/** Legal next steps for a unit: fresh (normal and Low Crawl) or continuing its rout. */
function stepOptions(env: QueryEnv, st: RoutState, unitId: PieceId): Omit<RoutAction & { type: 'rout.step' }, 'side' | 'decisionId'>[] {
  const out: Omit<RoutAction & { type: 'rout.step' }, 'side' | 'decisionId'>[] = [];
  const act = st.active;
  if (act && act.unit !== unitId) return out;
  if (!act && st.designated && st.designated.unit !== unitId) return out;
  const v = act ? activeView(env, act) : freshView(env, unitId);
  // Full ASL: no step until the destination is designated (ASLRB A10.51; `rout.designate`).
  if (v.undesignated) return out;
  // The neighbouring Locations: the next hexes, and (full ASL) the stairs of the hex and, from an upper level, the same
  // floor of the ADJACENT hexes of its building (ASLRB B23.25).
  for (const n of routNeighbours(env, v.at).sort()) {
    if (!stepCheck(env, v, n, false)) out.push({ type: 'rout.step', unit: unitId, to: n });
    if (woodsRoadStep(env, v.at, n) && !stepCheck(env, v, n, false, true)) out.push({ type: 'rout.step', unit: unitId, to: n, woods: true });
    if (!act && !stepCheck(env, v, n, true)) out.push({ type: 'rout.step', unit: unitId, to: n, lowCrawl: true });
    // Full ASL: straight beneath the entrenchment of the hex entered (ASLRB B27.41), where a module offers it.
    if (env.query('rout.beneath', { unit: unitId, from: v.at, to: n }, null) !== null && !stepCheck(env, v, n, false, false, true)) out.push({ type: 'rout.step', unit: unitId, to: n, beneath: true });
  }
  return out;
}

/** Whether the unit still has something to do in its rout: a step, or (full ASL) a destination to designate. */
const routOptionsLeft = (env: QueryEnv, st: RoutState, unitId: PieceId): boolean => stepOptions(env, st, unitId).length > 0 || routDesignations(env, unitId).length > 0;

/** Validate a whole-path rout (older recordings): the steps in turn, then a legal end. */
function routIllegal(env: QueryEnv, a: RoutAction & { type: 'rout' }): string | null {
  if (env.state.phase !== 'RtPh') return 'Not the Rout Phase';
  const st = routState(env);
  if (!st) return 'Not the Rout Phase';
  const err = startIllegal(env, st, a);
  if (err) return err;
  if (a.path.length === 0) return 'Empty rout path';
  if (a.lowCrawl && a.path.length !== 1) return 'Low Crawl is a rout of exactly one hex';
  let v = freshView(env, a.unit);
  for (const h of a.path) {
    const e = stepCheck(env, v, h, !!a.lowCrawl);
    if (e) return e;
    v = afterStep(env, v, h, a.lowCrawl ? v.mf : routStepCost(env, a.unit, v.at, h));
  }
  if (!a.lowCrawl && !canStop(env, v)) return stopRefusal(env, v, 'Rout must end in the nearest legal building or woods hex');
  return null;
}

export const routModule: RuleModule = {
  id: 'sk1.rout',
  ref: 'SK1 3.6',
  summary: 'Rout Phase: mandatory rout, nearest building/woods, Low Crawl, Interdiction, failure to rout.',
  requires: ['sk1.morale', 'sk1.terrain', 'common.turn'],
  install(r) {
    r.procedure<RoutStartSideFn>(ROUT_START_SIDE, () => (ctx, side) => startSide(ctx, side));
    r.procedure<RoutEnterFn>(ROUT_ENTER, () => () => true);
    r.procedure<RoutEnteredFn>(ROUT_ENTERED, () => () => {});
    r.procedure<RoutEndingFn>(ROUT_ENDING, () => () => false);
    r.procedure<RoutEndHereFn>(ROUT_END_HERE, () => (ctx, unit) => {
      const act = routState(ctx)?.active;
      if (act?.unit !== unit) return;
      finishRout(ctx, act, ctx.state.pieces[unit]?.loc.kind === 'hex');
      reAsk(ctx);
    });
    r.procedure<RoutFailureFn>(ROUT_FAILURE, () => (ctx, unit, reason) => eliminate(ctx, unit, reason));
    r.event<{ state: RoutState | null; step?: RoutStep; designated?: RoutDesignation; reopened?: RoutReopened }>({
      type: 'sk1.rout.state',
      apply(d, p) {
        if (p.state) d.ext[ROUT] = p.state;
        else delete d.ext[ROUT];
      },
    });

    r.contribute({
      id: 'sk1.rout.mf',
      query: 'rout.mf',
      layer: 0,
      apply: (_v, { unit }, env) => {
        const p = pieceOf(env, unit);
        return smc(env, p) && wounds(p) > 0 ? 3 : 6;
      },
    });
    r.contribute({
      id: 'sk1.rout.interdictor',
      query: 'rout.canInterdict',
      layer: 0,
      apply(_v, { interdictor, hex }, env) {
        const e = pieceOf(env, interdictor);
        const eh = hexOf(env.state, e);
        if (!eh || isBroken(e) || isPinned(e) || !isGoodOrder(env, e) || isCx(e)) return false;
        const dist = statics(env).map.distance(eh, hex);
        const m = mmc(env, e);
        // Any FP within normal range, with no halving or positive DRM, "even if they have exhausted all other fire
        // options for that Player Turn" (SK1 3.6): a crew or HS that fired a weapon still interdicts with its own FP.
        if (m && m.fp >= 1 && m.range >= dist) return true;
        // SW only: Guns interdict by their own rule (sk2.guns).
        const sws = swHeldBy(env.state, e.id).filter((s) => !s.tags[T.malf] && !!sw(env, s) && sw(env, s)?.type !== 'DC');
        if (!m) {
          // A lone SMC firing a MG is Area Fire → cannot interdict.
          return sws.some((s) => sw(env, s)!.type === 'FT' && sw(env, s)!.range >= dist);
        }
        return sws.some((s) => sw(env, s)!.range >= dist);
      },
    });

    // The phase cannot be ended while a unit that must rout has not been dealt with, or one is mid-rout.
    r.contribute({
      id: 'sk1.rout.end-blocked',
      query: 'phase.endBlocked',
      when: (_c, env) => env.state.phase === 'RtPh',
      apply: (value, _c, env) => {
        // Each legality search can traverse the rout graph. Compute it once and
        // preserve any earlier restriction when no rout blocks the phase.
        if (activeRoutBlocks(env)) return `${routState(env)!.active!.unit} has not finished routing`;
        // Named (the interface turns ids into "unit in hex"), so a player sees which units hold the phase up.
        const units = blockingRouts(env);
        return units.length ? `${units.length} unit${units.length === 1 ? '' : 's'} must rout first: ${units.join(', ')}` : value;
      },
    });

    r.on<{ phase: string }>({
      id: 'sk1.rout.start',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'RtPh') return;
        ctx.proc<RoutStartSideFn>(ROUT_START_SIDE)(ctx, ctx.state.attacker);
        if (ctx.state.decisions.length > 0) return;
        finishSide(ctx);
        ctx.proc<RoutStartSideFn>(ROUT_START_SIDE)(ctx, otherSide(ctx.state, ctx.state.attacker));
        if (ctx.state.decisions.length > 0) return;
        finishSide(ctx);
        ctx.emit('sk1.rout.state', { state: null });
      },
    });

    r.procedure<PhaseDoneFn>(PHASE_DONE, (next) => (ctx, decision: Decision) => {
      if (ctx.state.phase !== 'RtPh') return next!(ctx, decision);
      finishSide(ctx);
      if (decision.owner === ctx.state.attacker) {
        ctx.proc<RoutStartSideFn>(ROUT_START_SIDE)(ctx, otherSide(ctx.state, ctx.state.attacker));
        if (ctx.state.decisions.length > 0) return;
        finishSide(ctx);
      }
      ctx.emit('sk1.rout.state', { state: null });
      next!(ctx, decision);
    });

    r.action<RoutAction & { type: 'rout.step' }>({
      type: 'rout.step',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const st = routState(env);
        if (!st || env.state.phase !== 'RtPh') return [];
        return eligibleRouters(env, st).flatMap((u) => stepOptions(env, st, u.id));
      },
      validate: (env, a) => stepActionIllegal(env, a),
      resolve(ctx, a) {
        const st = routState(ctx)!;
        let act = st.active?.unit === a.unit ? st.active : beginRout(ctx, a.unit, a.leaders ?? []);
        act = recordDesignation(ctx, act);
        const v = activeView(ctx, act);
        const costOrWhy = a.lowCrawl ? v.mf : beneathOrStepCost(ctx, a.unit, v.at, a.to, !!a.woods, !!a.beneath);
        const cost = typeof costOrWhy === 'string' ? 0 : costOrWhy;
        const diverted = !!a.beneath && !!act.way && levelOfLoc(a.to) === 0 && interdicted(ctx, v.side, a.to, v.at).length > 0;
        const stairs = hexOfLoc(a.to) === hexOfLoc(v.at) && levelOfLoc(a.to) !== levelOfLoc(v.at);
        const r = enterHex(ctx, act, a.to, cost, !!a.lowCrawl, true, !stairs && !a.woods && woodsRoadStep(ctx, v.at, hexOfLoc(a.to)), !!a.beneath, diverted);
        act = r.act;
        let over = r.over;
        if (!over) {
          // Nowhere further to go: the rout ends here of its own accord.
          const after = activeView(ctx, act);
          const open = ctx.query('rout.inPlace', { unit: a.unit }, false);
          if (!open && (!routOptionsLeft(ctx, routState(ctx)!, a.unit) || (!canStop(ctx, after) && !finishReachable(ctx, after.undesignated ? { ...after, undesignated: false } : after)))) over = true;
        }
        if (over) finishRout(ctx, act, r.alive);
        reAsk(ctx);
      },
    });

    // Full ASL: the destination designated at the start of the rout, or after a re-figure (ASLRB A10.51).
    r.action<RoutAction & { type: 'rout.designate' }>({
      type: 'rout.designate',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const st = routState(env);
        if (!st || env.state.phase !== 'RtPh') return [];
        const units = st.active ? [st.active.unit] : st.designated ? [] : eligibleRouters(env, st).map((u) => u.id);
        return units.flatMap((unit) => routDesignations(env, unit).map((d) => ({ type: 'rout.designate' as const, unit, to: d.to })));
      },
      validate(env, a) {
        if (env.state.pieces[a.unit]?.side !== a.side) return 'Not your unit to rout';
        return designateIllegal(env, a.unit, a.to);
      },
      resolve(ctx, a) {
        const st = routState(ctx)!;
        const designated: RoutDesignation = { unit: a.unit, to: a.to };
        if (st.active) {
          const act = st.active;
          const v = activeView(ctx, act);
          const way = wayTo(refigurePlan(ctx, act, v), a.to);
          ctx.emit('sk1.rout.state', { state: { ...st, active: { ...act, dest: a.to, destinations: [a.to], way: [...way].sort() } }, designated });
        } else {
          ctx.emit('sk1.rout.state', { state: { ...st, designated }, designated });
        }
        reAsk(ctx);
      },
    });

    r.action<RoutAction & { type: 'rout.stop' }>({
      type: 'rout.stop',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const act = routState(env)?.active;
        return act && env.state.phase === 'RtPh' && canStop(env, activeView(env, act)) ? [{ type: 'rout.stop', unit: act.unit }] : [];
      },
      validate(env, a) {
        if (env.state.phase !== 'RtPh') return 'Not the Rout Phase';
        const act = routState(env)?.active;
        if (!act || act.unit !== a.unit) return 'The unit is not routing';
        if (env.state.pieces[a.unit]?.side !== a.side) return 'Not your unit to rout';
        const v = activeView(env, act);
        if (!canStop(env, v)) return stopRefusal(env, v, 'Rout must go on to the nearest legal building or woods hex');
        return null;
      },
      resolve(ctx, a) {
        finishRout(ctx, routState(ctx)!.active!, ctx.state.pieces[a.unit]?.loc.kind === 'hex');
        reAsk(ctx);
      },
    });

    // The whole-path form stays accepted so that games recorded before hex-by-hex routing replay.
    r.action<RoutAction & { type: 'rout' }>({
      type: 'rout',
      decisionKinds: [PHASE_DECISION],
      legal: () => [],
      validate: (env, a) => routIllegal(env, a),
      resolve(ctx, a) {
        executeRout(ctx, a);
        reAsk(ctx);
      },
    });

    r.action<RoutAction & { type: 'rout.stay' }>({
      type: 'rout.stay',
      decisionKinds: [PHASE_DECISION],
      validate(env, a) {
        const st = routState(env);
        if (!st || env.state.phase !== 'RtPh') return 'Not the Rout Phase';
        if (st.active) return `${st.active.unit} has not finished routing`;
        if (st.designated?.unit === a.unit) return 'It has designated its destination: it must attempt to reach it (ASLRB A10.51)';
        if (st.mustRout.includes(a.unit)) return 'This unit must rout (or be eliminated)';
        return null;
      },
      resolve(ctx, a) {
        const st = routState(ctx)!;
        ctx.emit('sk1.rout.state', { state: { ...st, done: [...st.done, a.unit] } });
        reAsk(ctx);
      },
    });
  },
};

/** The units of the side now routing that may still rout this RtPh (none outside it). */
export function routersNow(env: QueryEnv): Piece[] {
  const st = routState(env);
  return st && env.state.phase === 'RtPh' ? eligibleRouters(env, st).filter((p) => (!st.active || st.active.unit === p.id) && (!st.designated || st.designated.unit === p.id)) : [];
}

/** Whether `unit` must rout this RtPh (it is eliminated if it does not). */
export const mustRoutNow = (env: QueryEnv, unit: PieceId): boolean => !!routState(env)?.mustRout.includes(unit);

/**
 * Full ASL: a rout expenditure within the unit's Location (ASLRB B26.41: the Wire Exit dr). It begins the rout when none is
 * under way (the excess SW dropped, `leaders` restacked with it), spends `cost` of its rout MF and drops `leave` from its
 * escort. The rout ends here when `end` (a Low Crawl, a unit hung up on the Wire) or when the unit has nowhere left to go;
 * a unit whose rout ends so while it must still rout for `failure`'s reason is eliminated for Failure to Rout.
 */
export function routInPlace(ctx: Ctx, unit: PieceId, opts: { cost: number; end: boolean; leaders?: PieceId[]; leave?: PieceId[]; failure?: (env: QueryEnv) => string | null }) {
  const st = routState(ctx)!;
  let act = st.active?.unit === unit ? st.active : beginRout(ctx, unit, opts.leaders ?? []);
  act = { ...act, spent: act.spent + opts.cost, escort: act.escort.filter((l) => !opts.leave?.includes(l)) };
  ctx.emit('sk1.rout.state', { state: { ...routState(ctx)!, active: act } });
  let over = opts.end;
  if (!over) {
    const after = activeView(ctx, act);
    if (!routOptionsLeft(ctx, routState(ctx)!, unit) || (!canStop(ctx, after) && !finishReachable(ctx, after.undesignated ? { ...after, undesignated: false } : after))) over = true;
  }
  if (over) {
    const why = opts.failure?.(ctx) ?? null;
    if (!finishRout(ctx, act, true) && why && ctx.state.pieces[unit]?.loc.kind === 'hex') {
      failToRout(ctx, unit, why);
      ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
    }
    enlistBroken(ctx);
  }
  reAsk(ctx);
}

function eligibleRouters(env: QueryEnv, st: RoutState): Piece[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === st.side && p.loc.kind === 'hex' && isBroken(p) && hasDm(p) && !st.done.includes(p.id))
    .filter((p) => !inMelee(env, locOf(env.state, p)))
    .sort(byId);
}

function startSide(ctx: Ctx, side: SideId) {
  // Units that must rout are placed under DM.
  const must: PieceId[] = [];
  for (const p of Object.values(ctx.state.pieces).filter((x) => x.side === side && isBroken(x)).sort(byId)) {
    if (mustRout(ctx, p)) {
      must.push(p.id);
      if (!hasDm(p)) setTags(ctx, p.id, { [T.dm]: true });
    }
  }
  let st: RoutState = { side, mustRout: must, done: [] };
  ctx.emit('sk1.rout.state', { state: st });
  // A unit that must rout but has no legal rout at all is eliminated at once (failure to rout),
  // rather than leaving the player a step that cannot be completed.
  for (const id of must) {
    // An earlier failure to rout can take this unit with it (a Leader Loss check after the leader died).
    if (ctx.state.pieces[id]?.loc.kind !== 'hex') continue;
    if (!surrenders(ctx, id) && (routOptionsLeft(ctx, st, id) || ctx.query('rout.inPlace', { unit: id }, false))) continue;
    failToRout(ctx, id, surrenders(ctx, id) ? 'surrendered instead of routing (ASLRB A20.21)' : 'failure to rout: no legal rout path');
    ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
    st = { ...routState(ctx)!, done: [...routState(ctx)!.done, id] };
    ctx.emit('sk1.rout.state', { state: st });
    enlistBroken(ctx);
    st = routState(ctx)!;
  }
  if (eligibleRouters(ctx, st).length > 0) askPhaseOwner(ctx, side);
}

/**
 * Units of the side routing that broke during its RtPh (a Leader Loss MC after a leader was eliminated) and now stand
 * where a broken unit may not stay. SK1 3.6: "During the RtPh a broken unit not in Melee may not end a RtPh adjacent to
 * ... a unbroken Known Enemy Unit and may not remain in the same Open Ground location ... Such a unit is placed under a
 * DM counter and ... must rout away ... during that RtPh or be eliminated for failure to rout" (ASLRB A10.5 the same).
 */
function newlyBroken(ctx: Ctx, st: RoutState): Piece[] {
  return Object.values(ctx.state.pieces)
    .filter((p) => p.side === st.side && p.loc.kind === 'hex' && isBroken(p) && !st.mustRout.includes(p.id) && !st.done.includes(p.id))
    .filter((p) => mustRout(ctx, p))
    .sort(byId);
}

/**
 * Add the units broken during the step that must rout (`newlyBroken`) to those that must, under DM; one with no legal
 * rout at all is eliminated at once, as at the start of the step, and its own Leader Loss checks may break more.
 * Nothing is emitted when no unit broke, so recordings without such a break keep their decision ids.
 */
function enlistBroken(ctx: Ctx) {
  for (let st = routState(ctx); st; st = routState(ctx)) {
    const fresh = newlyBroken(ctx, st);
    if (fresh.length === 0) return;
    for (const p of fresh) if (!hasDm(p)) setTags(ctx, p.id, { [T.dm]: true });
    ctx.emit('sk1.rout.state', { state: { ...st, mustRout: [...st.mustRout, ...fresh.map((p) => p.id)] } });
    for (const { id } of fresh) {
      const now = routState(ctx)!;
      if (ctx.state.pieces[id]?.loc.kind !== 'hex' || now.done.includes(id)) continue;
      if (!surrenders(ctx, id) && (routOptionsLeft(ctx, now, id) || ctx.query('rout.inPlace', { unit: id }, false))) continue;
      failToRout(ctx, id, surrenders(ctx, id) ? 'surrendered instead of routing (ASLRB A20.21)' : 'failure to rout: no legal rout path');
      ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      ctx.emit('sk1.rout.state', { state: { ...routState(ctx)!, done: [...routState(ctx)!.done, id] } });
    }
  }
}

/**
 * Units that had to rout but didn't are eliminated for failure to rout; a unit their Leader Loss checks break where it
 * may not stay can no longer rout "during that RtPh" (SK1 3.6) and goes the same way.
 */
function finishSide(ctx: Ctx) {
  for (let st = routState(ctx); st; st = routState(ctx)) {
    const pending = st.mustRout.filter((id) => !st!.done.includes(id) && ctx.state.pieces[id]?.loc.kind === 'hex');
    for (const id of pending) failToRout(ctx, id, 'failure to rout');
    ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
    const after = routState(ctx)!;
    const fresh = newlyBroken(ctx, after);
    ctx.emit('sk1.rout.state', { state: { ...after, mustRout: [...after.mustRout, ...fresh.map((p) => p.id)], done: [...new Set([...after.done, ...after.mustRout])] } });
    if (fresh.length === 0) return;
  }
}

function reAsk(ctx: Ctx) {
  ctx.popDecision();
  const st = routState(ctx)!;
  if (eligibleRouters(ctx, st).length > 0) askPhaseOwner(ctx, st.side);
  else {
    // Nothing left to rout for this side: behave as if they ended their step.
    const decision: Decision = { id: 'auto', kind: PHASE_DECISION, owner: st.side, deadlineClass: 'turn' };
    ctx.proc<PhaseDoneFn>(PHASE_DONE)(ctx, decision);
  }
}

/** Procedure asked before a routing unit enters a hex: (ctx, unit, hex) → whether it may. SK2's HIP wraps it. */
/**
 * Procedure that begins a side's rout step (DM on those who must rout, the eliminations for no legal path, the first
 * decision): (ctx, side). Concealment (SK4 8.3.4) wraps it to first offer the other side its "?" drop.
 */
export const ROUT_START_SIDE = 'sk1.rout.startSide';
export type RoutStartSideFn = (ctx: Ctx, side: SideId) => void;
/**
 * Procedure run as a rout ends, before its end is judged (full ASL, ASLRB A10.533, A12.32): (ctx, unit) → whether an enemy
 * unit was made Known then, so that the unit may have to rout on (Q&A [K33] to A10.5 & A12.3). The Starter Kit answers false.
 */
export const ROUT_ENDING = 'sk1.rout.ending';
export type RoutEndingFn = (ctx: Ctx, unit: PieceId) => boolean;
/** A rout gone on after it had ended (full ASL; `ROUT_ENDING`): the unit and where it stood, for the log. */
export interface RoutReopened {
  unit: PieceId;
  loc: LocId;
}
/** Procedure that ends the rout under way of `unit` where it stands (full ASL, ASLRB B28.413); never called in the Starter Kit. */
export const ROUT_END_HERE = 'sk1.rout.endHere';
export type RoutEndHereFn = (ctx: Ctx, unit: PieceId) => void;
/** Full ASL: escorting leaders that stay behind before the next step (ASLRB B28.412: broken or pinned by a minefield's exit attack). */
export function dropRoutEscort(ctx: Ctx, leaders: PieceId[]) {
  const st = routState(ctx);
  if (!st?.active || !leaders.length) return;
  ctx.emit('sk1.rout.state', { state: { ...st, active: { ...st.active, escort: st.active.escort.filter((l) => !leaders.includes(l)) } } });
}
/**
 * Procedure for every Failure to Rout elimination (ASLRB A10.5 "eliminated for Failure to Rout [EXC: Surrender; 20.21]"):
 * (ctx, unit, reason). It eliminates the unit; Prisoners wrap it with A20.21's capture.
 */
export const ROUT_FAILURE = 'sk1.rout.failure';
export type RoutFailureFn = (ctx: Ctx, unit: PieceId, reason: string) => void;
const failToRout = (ctx: Ctx, unit: PieceId, reason: string) => ctx.proc<RoutFailureFn>(ROUT_FAILURE)(ctx, unit, reason);
/**
 * Whether a broken unit that must rout surrenders instead (ASLRB A20.21; `rout.surrenderTo`, null until Prisoners are in
 * play): it then goes the way of a Failure to Rout, through `ROUT_FAILURE`.
 */
const surrenders = (env: QueryEnv, unit: PieceId): boolean => env.query('rout.surrenderTo', { unit }, null) !== null;
export const ROUT_ENTER = 'sk1.rout.enter';
export type RoutEnterFn = (ctx: Ctx, unit: PieceId, hex: HexId) => boolean;
/** Procedure run once a routing unit and its escort stand in the Location entered: (ctx, units, loc, beneath its entrenchment). A no-op in the Starter Kit. */
export const ROUT_ENTERED = 'sk1.rout.entered';
export type RoutEnteredFn = (ctx: Ctx, units: PieceId[], loc: LocId, beneath: boolean) => void;

/**
 * Start a unit's rout: excess SW dropped, the escorting leaders restacked with it, its destinations fixed.
 * `record` writes the rout in progress to the state; a whole-path rout keeps it to itself so that the
 * events (and so the decision ids) of older recordings come out as they did.
 */
function beginRout(ctx: Ctx, unit: PieceId, leaders: PieceId[], record = true): ActiveRout {
  const st = routState(ctx)!;
  dropExcessSw(ctx, unit);
  restack(ctx, [unit, ...leaders]);
  const plan = planRout(ctx, unit);
  const act: ActiveRout = {
    unit,
    leaders,
    escort: [...leaders],
    start: nodeOf(ctx, pieceOf(ctx, unit))!,
    path: [],
    spent: 0,
    seen: [],
    destinations: [...plan.destinations].sort(),
    sheltered: plan.sheltered,
    reached: false,
  };
  // Full ASL: the destination designated before the first step (ASLRB A10.51) goes with the rout.
  const des = st.designated?.unit === unit ? st.designated.to : undefined;
  const { designated: _d, ...rest } = st;
  void _d;
  const begun: ActiveRout = des ? { ...act, dest: des, destinations: [des], way: [...wayTo(plan, des)].sort() } : act;
  if (record) ctx.emit('sk1.rout.state', { state: { ...rest, active: begun } });
  return begun;
}

/**
 * Full ASL: a rout about to step with no destination designated has exactly one legal destination (ASLRB A10.51): it is
 * the destination, recorded with no action of its own (a designation is asked for only where there is a choice).
 */
function recordDesignation(ctx: Ctx, act: ActiveRout): ActiveRout {
  if (act.dest || !act.sheltered || !designates(ctx, act.unit)) return act;
  const v = activeView(ctx, act);
  if (!v.dest) return act;
  const next: ActiveRout = { ...act, dest: v.dest, destinations: [v.dest], ...(v.way ? { way: [...v.way].sort() } : {}) };
  ctx.emit('sk1.rout.state', { state: { ...routState(ctx)!, active: next } });
  return next;
}

/**
 * One Location of a rout: the unit (and its escort) enters it and suffers Interdiction there if it is Open
 * Ground in the view of an enemy able to fire, unless Low Crawling. `over` when the rout ends here:
 * Low Crawl, a pin, the unit's loss, or a hex it turns out it cannot enter (SK2 HIP). `diverted` (full ASL): beneath an
 * entrenchment where Interdiction could have fallen, which may end the rout short of its destination (ASLRB A10.51).
 */
function enterHex(ctx: Ctx, act: ActiveRout, toLoc: LocId, cost: number, lowCrawl: boolean, record = true, onRoad = false, beneath = false, diverted = false): { act: ActiveRout; over: boolean; alive: boolean } {
  const side = pieceOf(ctx, act.unit).side;
  const from = nodeOf(ctx, pieceOf(ctx, act.unit))!;
  const to = toLoc;
  // A Location that turns out to hold a hidden enemy (SK2 HIP) ends the rout there.
  if (!ctx.proc<RoutEnterFn>(ROUT_ENTER)(ctx, act.unit, to)) return { act, over: true, alive: ctx.state.pieces[act.unit]?.loc.kind === 'hex' };
  // Full ASL: an escort a rule stopped before the step (ASLRB B28.412: broken or pinned by a minefield's exit attack) stays.
  const now = record ? routState(ctx)?.active : undefined;
  if (now?.unit === act.unit && now.escort.length !== act.escort.length) act = { ...act, escort: now.escort };
  for (const id of [act.unit, ...act.escort]) ctx.emit('piece.moved', { id, loc: locationAt(toLoc) });
  ctx.proc<RoutEnteredFn>(ROUT_ENTERED)(ctx, [act.unit, ...act.escort], toLoc, beneath);
  // Full ASL: a unit lost on entering (ASLRB B28.413: a minefield attack comes before Interdiction) routs no further.
  if (ctx.state.pieces[act.unit]?.loc.kind !== 'hex') {
    const gone: ActiveRout = { ...act, path: [...act.path, toLoc], spent: act.spent + cost, escort: act.escort.filter((l) => ctx.state.pieces[l]?.loc.kind === 'hex') };
    if (record) ctx.emit('sk1.rout.state', { state: { ...routState(ctx)!, active: gone } });
    return { act: gone, over: true, alive: false };
  }
  if (act.escort.some((l) => ctx.state.pieces[l]?.loc.kind !== 'hex')) act = { ...act, escort: act.escort.filter((l) => ctx.state.pieces[l]?.loc.kind === 'hex') };
  const { diverted: _wasDiverted, ...prior } = act;
  void _wasDiverted;
  let next: ActiveRout = {
    ...prior,
    path: [...act.path, toLoc],
    spent: act.spent + cost,
    seen: [...new Set([...act.seen, ...knownEnemyHexes(ctx, side, from)])].sort(),
    reached: act.reached || arrives(ctx, activeView(ctx, act), from, to),
    ...(diverted ? { diverted: true as const } : {}),
  };
  // Come to the shelter it had to make for, beside an enemy unit: it goes on, to a destination re-figured from here. Full
  // ASL: so too when a Known enemy unit now in view prevents reaching the designated destination (ASLRB A10.51).
  const view = activeView(ctx, next);
  let refigured: RoutStep['refigured'];
  const sighted = mustGoOn(ctx, view) ? null : refigureForSighting(ctx, view);
  if (mustGoOn(ctx, view) || sighted) {
    const r = sighted ?? refigure(ctx, view);
    const { dest: oldDest, way: _w, ...base } = next;
    void _w;
    next = {
      ...base,
      seen: [...r.seen].sort(),
      destinations: [...r.plan.destinations].sort(),
      sheltered: r.plan.sheltered,
      ...(r.designates ? { refigured: to } : {}),
      ...(r.designates && r.dest ? { dest: r.dest, destinations: [r.dest], ...(r.way ? { way: [...r.way].sort() } : {}) } : {}),
    };
    if (view.designates) refigured = { from: to, enemy: refigureCause(ctx, view, act.seen, !sighted), ...(oldDest ? { old: oldDest } : {}) };
  }
  let over = lowCrawl;
  let alive = true;
  // Why this step was, or was not, open to Interdiction, for the log (SK1 3.6: a Low Crawl is never interdicted;
  // Interdiction needs Open Ground, or a road the unit routs along, in a Good Order enemy's Normal Range and clear LOS).
  let step: RoutStep = { unit: act.unit, to: hexOfLoc(toLoc), lowCrawl, interdiction: 'lowCrawl', ...(toLoc !== hexOfLoc(toLoc) && !parseLoc(toLoc).sub ? { loc: toLoc } : {}), ...(refigured ? { refigured } : {}) };
  // Beneath the entrenchment of the hex entered (full ASL, ASLRB B27.41) the foxhole "nullifies any Interdiction in that hex".
  if (beneath) step = { ...step, interdiction: 'entrenched' };
  else if (!lowCrawl) {
    // A building level is never Open Ground (full ASL; the Starter Kit has none).
    const by = levelOfLoc(to) ? [] : interdicted(ctx, side, to, from, onRoad);
    const byIds = by.map((e) => e.id).sort();
    step = {
      ...step,
      interdiction: by.length ? 'checked' : !levelOfLoc(to) && (ctx.query('hex.openGround', { hex: to }, false) || onRoad) && !ctx.query('rout.openGroundCovered', { side, hex: to }, false) ? 'none' : 'notOpen',
      ...(by.length ? { by: byIds, byFrom: byIds.map((id) => locOf(ctx.state, pieceOf(ctx, id))!) } : {}),
    };
    if (by.length > 0) {
      const lead = next.escort.length
        ? Math.min(...next.escort.map((l) => ctx.query('unit.leadership', { unit: l, for: act.unit, morale: true }, smc(ctx, pieceOf(ctx, l))!.leadership)))
        : 0;
      const outcome = interdictionCheck(ctx, act.unit, lead);
      if (outcome === 'reduced' || outcome === 'eliminated' || outcome === 'broken') {
        // Leaders still walking with the unit: a failed Interdiction MC kills them (SK1 3.6) and the unit goes on alone.
        for (const l of next.escort) if (ctx.state.pieces[l]?.loc.kind === 'hex') eliminate(ctx, l, 'routing leader: interdiction MC failed');
        next = { ...next, escort: [] };
        if (outcome === 'eliminated') {
          alive = false;
          over = true;
        }
      }
      if (outcome === 'pinned') over = true;
      // Full ASL: a Heat of Battle result after the NMC's Original 2 can leave it unbroken (Battle Hardened, heroic,
      // berserk): its rout ends where it stands (Q&A to A10.5, A15. & B28.412). Never in the Starter Kit.
      if (ctx.state.pieces[act.unit]?.loc.kind === 'hex' && !isBroken(pieceOf(ctx, act.unit))) over = true;
    }
  }
  // The step rides on the state event: a new event would shift the decision ids of recorded games.
  if (record) ctx.emit('sk1.rout.state', { state: { ...routState(ctx)!, active: next }, step });
  return { act: next, over, alive };
}

/**
 * The Known enemy unit a re-figure is told by (full ASL, ASLRB A10.51): the one the destination turned out to be
 * ADJACENT to (`beside`), or the first come into view that was not in view before.
 */
function refigureCause(env: QueryEnv, v: RoutView, before: LocId[], beside: boolean): PieceId | null {
  const known = knownEnemyUnits(env, v.side).sort(byId);
  if (beside) return known.find((e) => !isBroken(e) && enemyNear(env, v.at, enemyNode(env, e), nodeDistance(env, enemyNode(env, e), v.at) <= 1))?.id ?? null;
  const was = new Set([...before, ...v.seen]);
  return known.find((e) => !was.has(enemyNode(env, e)) && routLos(env, v.at, enemyNode(env, e)))?.id ?? null;
}

/**
 * The rout is over: the unit is done, its leaders are spent as escorts, and ending beside the enemy is fatal. Full ASL: first
 * the enemy may make a concealed or hidden unit Known (`ROUT_ENDING`); a unit that now may not end there routs on if it can
 * (Q&A [K33] to A10.5 & A12.3), and true is returned with the rout under way again. `reopen` false: a whole-path rout of an
 * older recording, which keeps its rout to itself.
 */
function finishRout(ctx: Ctx, act: ActiveRout, alive: boolean, reopen = true): boolean {
  ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
  if (reopen && alive && ctx.state.pieces[act.unit]?.loc.kind === 'hex' && ctx.proc<RoutEndingFn>(ROUT_ENDING)(ctx, act.unit)) {
    const again = routOnAfterReveal(ctx, act);
    if (again) {
      ctx.emit('sk1.rout.state', { state: { ...routState(ctx)!, active: again }, reopened: { unit: act.unit, loc: nodeOf(ctx, pieceOf(ctx, act.unit))! } });
      return true;
    }
  }
  const st = routState(ctx)!;
  const { active: _active, ...rest } = st;
  void _active;
  ctx.emit('sk1.rout.state', { state: { ...rest, done: [...st.done, act.unit], escorted: [...(st.escorted ?? []), ...act.leaders] } });
  // A leader killed with the router (a failed Interdiction MC) can break others in his Location: they must rout too.
  enlistBroken(ctx);
  // Ending adjacent to an unbroken Known Enemy Unit = eliminated for failure to rout.
  const p = ctx.state.pieces[act.unit];
  if (alive && p && p.loc.kind === 'hex') {
    if (endsBesideEnemy(ctx, p.side, nodeOf(ctx, p)!)) {
      failToRout(ctx, act.unit, 'failure to rout (ended adjacent to enemy)');
      ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
      enlistBroken(ctx);
    }
  }
  return false;
}

/**
 * Full ASL: the rout that had ended, gone on again because an enemy unit made Known as it ended now stands ADJACENT to it
 * (Q&A [K33] to A10.5 & A12.3: "It must rout further if it can; otherwise, it must Surrender or be eliminated for Failure to
 * Rout"). It can when it is still broken and unpinned (A10.53: a pinned unit "may not rout further during that RtPh") and a
 * legal end is in reach with the MF it has left; its destination is re-figured from where it stands (A10.51 "If a newly-Known
 * enemy unit prevents this, a new destination is re-figured from that point"). Null: it cannot, or need not.
 */
function routOnAfterReveal(ctx: Ctx, act: ActiveRout): ActiveRout | null {
  const p = ctx.state.pieces[act.unit];
  if (!p || p.loc.kind !== 'hex' || !isBroken(p) || isPinned(p)) return null;
  const at = nodeOf(ctx, p)!;
  if (!endsBesideEnemy(ctx, p.side, at)) return null;
  const r = refigure(ctx, { ...activeView(ctx, act), reached: false });
  if (reachableEnds(ctx, r.undesignated ? { ...r, undesignated: false } : r, true).size === 0) return null;
  const { dest: _d, way: _w, diverted: _v, ...base } = act;
  void _d, _w, _v;
  return {
    ...base,
    reached: false,
    seen: [...r.seen].sort(),
    destinations: [...r.plan.destinations].sort(),
    sheltered: r.plan.sheltered,
    ...(r.designates ? { refigured: at } : {}),
    ...(r.designates && r.dest ? { dest: r.dest, destinations: [r.dest], ...(r.way ? { way: [...r.way].sort() } : {}) } : {}),
  };
}

/** A whole rout in one action (older recordings): the steps one after another, then the end. */
function executeRout(ctx: Ctx, a: RoutAction & { type: 'rout' }) {
  let act = beginRout(ctx, a.unit, a.leaders ?? [], false);
  let alive = true;
  for (const h of a.path) {
    const at = nodeOf(ctx, pieceOf(ctx, a.unit))!;
    const cost = a.lowCrawl ? ctx.query('rout.mf', { unit: a.unit }, 6) : routStepCost(ctx, a.unit, at, h);
    const r = enterHex(ctx, act, h, cost, !!a.lowCrawl, false);
    act = r.act;
    alive = r.alive;
    if (r.over) break;
  }
  finishRout(ctx, act, alive, false);
}

/** Interdiction NMC: failure means Casualty Reduction (not breaking again); pin stops the rout. */
/**
 * The Interdiction NMC. `unbroken`: a unit leaving a Blaze as if Withdrawing (full ASL B25.4), for which an Original 12 is
 * simply a failure (Casualty Reduction, A10.53), not the broken unit's elimination.
 */
export function interdictionCheck(ctx: Ctx, unit: PieceId, leaderDrm: number, unbroken = false): CheckOutcome {
  const wasBroken = isBroken(pieceOf(ctx, unit));
  let original = 0;
  const outcome = interdictionOne(ctx, unit, leaderDrm, unbroken, (dr) => (original = dr));
  // An Interdiction NMC is a MC: its Original 2 calls for a Heat of Battle DR (ASLRB A15.1).
  if (original === 2) ctx.proc<AfterOriginalTwoFn>(MP.afterOriginalTwo)(ctx, unit, { source: 'MC', reason: 'Interdiction', wasBroken });
  return outcome;
}

function interdictionOne(ctx: Ctx, unit: PieceId, leaderDrm: number, unbroken: boolean, rolled: (dr: number) => void): CheckOutcome {
  const morale = ctx.query('unit.morale', { unit }, 0);
  const roll = ctx.roll(`Interdiction NMC for ${unit}`);
  rolled(roll.total);
  const final = roll.total + leaderDrm;
  if (roll.total === 12 && !unbroken) {
    ctx.emit('piece.eliminated', { id: unit, reason: 'Interdiction: original 12 while broken' });
    return 'eliminated';
  }
  if (final > morale) {
    const r = ctx.proc<CasualtyFn>(MP.casualtyReduce)(ctx, unit, 'Interdiction');
    return r === 'eliminated' ? 'eliminated' : 'reduced';
  }
  // Passing by exactly the unit's morale is a Pin result: the unit is pinned and "may not rout further that RtPh"
  // (SK4 3.6; the hut rule speaks of "a pinned broken unit"). The Pin counter shows the player why it stopped.
  if (final === morale) {
    setTags(ctx, unit, { [T.pinned]: true, [T.pinnedThisTurn]: true });
    return 'pinned';
  }
  return 'passed';
}

/** A routing unit must drop SW in excess of its IPC (keeping as much PP as fits). */
function dropExcessSw(ctx: Ctx, unit: PieceId) {
  const p = pieceOf(ctx, unit);
  // Dropped where the unit is: in its Location (ASLRB A2.8), in its position there (full ASL: on or beneath Wire, B26.4).
  const here = { ...locationAt(locOf(ctx.state, p)!), ...(p.loc.kind === 'hex' && p.loc.pos ? { pos: p.loc.pos } : {}) };
  const ipc = ctx.query('unit.ipc', { unit }, 0);
  const sws = swHeldBy(ctx.state, unit).sort((a, b) => ppOf(ctx, b) - ppOf(ctx, a) || (a.id < b.id ? -1 : 1));
  let carried = 0;
  for (const s of sws) {
    // A Gun is always dropped before routing (SK4 3.6, 4.0).
    if (gun(ctx, s)) {
      ctx.emit('piece.moved', { id: s.id, loc: here });
      continue;
    }
    const pp = ppOf(ctx, s);
    if (carried + pp <= ipc) carried += pp;
    else ctx.emit('piece.moved', { id: s.id, loc: here });
  }
}
