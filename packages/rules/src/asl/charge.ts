import type { Action, Ctx, GameState, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { Layer } from '@asl/engine';
import { adjacentLocs, hexOfLoc, isGroundLoc, locId, locOf, parseLoc, type LocId } from '../common/location';
import { byId, otherSide, statics, swHeldBy } from '../common/pieces';
import { cornerHexes } from '../common/hexCorners';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { CCP, type CcApplyOutcomeFn } from '../sk1/closeCombat';
import { FP, type ResolveFireFn } from '../sk1/fire';
import { knownEnemiesFrom, knownEnemyAt } from '../sk1/known';
import { P as MP, eliminate, type FlushFn } from '../sk1/morale';
import { MOVE_BEFORE_RESUME, MOVE_BYPASS, MOVE_ENTER, MOVE_FINISH, MOVE_STARTED, mfCtx, moveInternals, type BypassPos, type MoveBypassFn, type MoveEnterFn, type MoveFinishFn, type MoveHoldFn, type MoveStartOption, type MoveStartedFn, type MoveState } from '../sk1/movement';
import { moveLoc, moveState } from '../sk1/moveState';
import { T, inMelee, mmc, pieceOf, ppOf, setTags, smc, sw, wounds } from '../sk1/status';
import { inPlay, terrainOf } from '../sk1/terrain';
import { BERSERK_ENDED_EVENT, BERSERK_STARTED, endBerserk } from './berserk';
import { blazeAt } from './fire';
import { fortifiedEntryBarred } from './fortified';
import { MASSACRE_EVENT, massacreConsequences, massacreTargets, type MassacreEvent } from './guards';
import { battleHarden, isBerserk } from './heatOfBattle';
import { plan as bypassPlan } from './bypass';
import { wireKnownTo } from './wire';

/** Why a berserk unit with no Known enemy to charge Battle Hardens instead (A15.45, A15.44); its question says so too. */
const NO_CHARGE_ROUTE = 'no route to any Known enemy unit in its LOS: Battle Hardening instead (ASLRB A15.45, A15.44)';

/**
 * The berserk charge (ASLRB A15.43, A15.431, A15.432, A15.45, A15.46, A20.4, A4.1, A4.14, B23.922, B30.44).
 *
 * - A15.43: "At the start of the MPh, each non-Melee berserk unit must charge the nearest (in hexes not MF) Known enemy unit
 *   in its LOS and must (if it has sufficient MF) enter its Location [EXC: pillbox (B30.4); Fortified Building (B23.922)]
 *   ... If equidistant, the ATTACKER may choose which of those hexes he will charge." Each such unit is tagged `charging`
 *   as its MPh starts; until those that can start have charged, no other unit of its side starts moving and the phase
 *   does not end ("Berserk units charge first"). The equidistant choice is the start's `charge` field or a `charge.target`
 *   on the map as it moves (`chargeTargets` lists them); until one is picked, the route he takes decides (a step keeps
 *   only the targets it is on a shortest route to). Prisoners are no target (A20.4: they are in no Location's units).
 * - "If multiple berserk units of the same side occupy the same Location they must move together as one combined stack
 *   unless they will require different MF expenditures to exit their Location (e.g., units inside and outside a foxhole
 *   in the same Location) or one is wounded and one is not"; A4.1: "one unit at a time unless berserk". A berserk stack
 *   charges alone.
 * - A15.431: "All berserk units have eight MF [EXC: Wounded still have only three MF (17.2)]—a total which can never be
 *   increased [EXC: road bonus (B3.4)...]": no Double Time, no leader bonus, no Assault Movement "even if its 'charge'
 *   consists of just one hex"; Dash allowed. "At the start of its MPh before charging, a berserk unit must abandon any SW
 *   which individually costs more than 1 PP or which in combination with other 1 PP SW is in excess of its IPC": dropped
 *   in its Location as the charge starts; for the 1-PP SW beyond its IPC its owner is asked which it keeps
 *   (`asl.berserkKeep`, before it moves; the clock keeps the highest FP).
 * - "The charging unit must take the shortest route (in MF) to the enemy unit ... (counting Wire as 1 MF for purposes of
 *   this calculation only)": a shortest-MF search over Locations with the move's own step costs (from each Location as a
 *   stack standing there would pay them; no road bonus), a Known Wire Location counted 1 MF, and Bypass positions with
 *   the Bypass rules' own costs (`asl/bypass.ts`); each step, a Bypass step too, must lie on one such route, the owner
 *   picking among equally short ones; the move may not end while a step on it is still payable and the target not reached.
 * - "If, in the act of charging ... the berserk unit moves into the LOS of a closer (in hexes) Known enemy unit, he charges
 *   that unit from that point instead"; one revealed in its own Location is the closest of all (it stays there). "Should
 *   the only Known enemy unit no longer be in his LOS in the interim, the berserk unit still charges toward the hex
 *   originally occupied by that unit": the target is remembered (`asl.berserk`, by unit) and charged toward, a Known enemy
 *   coming into LOS then taken whatever its range (Q&A to A15.431); at a later MPh the closest Known enemy in LOS, else
 *   that hex (Q&A to A15.431). "If it still sees no Known enemy unit, it ends its move after entering that Location, and
 *   the berserk status is removed at the end of that current phase" (A15.46 "or if at the end of a charge there is no
 *   Known enemy unit in its LOS"): checked as its MPh ends.
 * - A15.432: "must enter a Known enemy occupied Location during the MPh if it has sufficient MF" (A4.14 EXC); a lone SMC is
 *   overrun at once with no NTC, no doubled MF and no slip-away (`asl/infantryOvr.ts`, `ovr.berserk`); the mandatory TPBF/FPF
 *   of the DEFENDER is `asl/tpbf.ts`'s. B23.922: a Fortified Building Location held by an unpinned Good Order squad-
 *   equivalent is charged to the ADJACENT Location ("must remain in the adjacent hex attacking it"); B30.44: a pillbox
 *   holding enemy Infantry is charged to its hex ("must remain in the pillbox hex").
 * - A15.431 "nor may it move in the APh" (not Good Order, A.7: `sk1/advance.ts` refuses it).
 * - A15.431: "A unit which becomes berserk while still moving (i.e., not pinned or wounded) must use the remainder of its
 *   MPh to charge. The unit's MF allotment for the rest of that MPh is eight minus whatever MF it has already expended":
 *   it becomes the moving stack at once with eight MF; the rest of that stack may go on after the charge with the MF they
 *   have left (Q&A to A15.431 & D9.31), started again by themselves.
 * - A15.45: "A berserk unit will not charge through ... a Blaze; it will charge the next nearest Known enemy unit instead
 *   unless an alternate route to the nearest known enemy unit is still closer than the next nearest known enemy unit. If
 *   there is no other Known enemy unit, 15.44 applies": a target with no route is passed over; one reached only round a
 *   Blaze is compared, route against route in MF, with the next nearest; with no route to any Known enemy in its LOS the
 *   berserk status gives way to Battle Hardening (A15.44, `charge.harden`; its owner may refuse it, A15.3).
 * - A15.46: "loses its berserk status and returns to Good Order whenever it (or the group it attacks with) eliminates all
 *   (but at least one) Known enemy units in its Location with either TPBF (halved) or FT during the AFPh or CC" (not
 *   when the last one withdraws: Q&A to A15.46).
 * - A20.4: "Any berserk unit in the same Location with prisoners, whether guarding them or not, will at the start of that
 *   fire phase eliminate those prisoners (thereby losing their berserk status)": at the start of its DFPh or AFPh (it
 *   never fires in its PFPh, A15.432), as a Massacre (A20.4).
 */

export const CHARGING = 'charging';
/** Ext: unit → the Location it last charged (A15.431), while it is berserk. */
export const CHARGE_RECORD = 'asl.berserk';
export const CHARGE_RECORD_EVENT = 'asl.charge.record';
export const CHARGE_DROP_EVENT = 'asl.charge.dropped';
export const CHARGE_EVENT = 'asl.charge';

export interface ChargeEvent {
  units: PieceId[];
  targets: LocId[];
  /** 'start': at the start of its MPh; 'moving': it went berserk while moving; 'retarget': a closer (or a first seen) Known enemy; 'picked': the owner's pick among equidistant ones. */
  why: 'start' | 'moving' | 'retarget' | 'picked';
}
export interface ChargeDropEvent {
  unit: PieceId;
  sw: PieceId;
  why: string;
}

const records = (env: QueryEnv): Record<PieceId, LocId> => (env.state.ext[CHARGE_RECORD] as Record<PieceId, LocId> | undefined) ?? {};
const berserkOn = (env: QueryEnv, id: PieceId) => {
  const p = env.state.pieces[id];
  return !!p && p.loc.kind === 'hex' && isBerserk(p);
};
const sideOf = (env: QueryEnv, units: PieceId[]): SideId => pieceOf(env, units[0]!).side;
const hexDist = (env: QueryEnv, a: LocId, b: LocId) => statics(env).map.distance(hexOfLoc(a), hexOfLoc(b));

// ---------------------------------------------------------------------------------------------------- the route

/** A stack of `units` standing in `loc`, for the step costs of the route search. */
function standing(env: QueryEnv, units: PieceId[], loc: LocId, base?: MoveState): MoveState {
  const p = parseLoc(loc);
  const from: MoveState = base ?? {
    units,
    hex: p.hex,
    allowance: {},
    spent: {},
    doubleTime: false,
    assault: false,
    hexesEntered: 0,
    roadOnly: false,
    viaRoad: false,
    mfHere: 0,
    firedHere: {},
    residualDrmHere: null,
    smokeTried: false,
    leaderBonus: [],
  };
  const rest: MoveState = { ...from };
  for (const k of ['level', 'sub', 'ent', 'bypass', 'dash', 'ovr', 'stopped', 'charge', 'halted', 'ending', 'dcPending'] as const) delete rest[k];
  return { ...rest, units, hex: p.hex, off: null, ...(p.level ? { level: p.level } : {}), ...(p.sub ? { sub: p.sub } : {}), viaRoad: false, roadOnly: false, hexesEntered: 1, mfHere: 0 };
}

/**
 * The Locations a charge at `target` ends in (A15.43): the target itself, those ADJACENT to a Fortified Building Location
 * held against entry from them (B23.922), or the hex of a pillbox holding enemy Infantry (B30.44).
 */
export function chargeGoals(env: QueryEnv, side: SideId, target: LocId): LocId[] {
  if (parseLoc(target).sub === 'pb' && knownEnemyAt(env, target, side).some((p) => !!(mmc(env, p) || smc(env, p)))) return [locId(hexOfLoc(target))];
  const barred = adjacentLocs(env, target).filter((u) => !!fortifiedEntryBarred(env, target, side, [hexOfLoc(u)], true));
  return [target, ...barred].sort();
}

/**
 * The MF the search counts for the step from `from` into `to` (Infinity where the charge may not go). `loose`: as if the
 * terrain A15.45 names did not bar the way (a Blaze), for its "alternate route" comparison.
 */
function edgeCost(env: QueryEnv, units: PieceId[], side: SideId, from: LocId, to: LocId, target: LocId, goals: LocId[], base: MoveState | undefined, loose: boolean): number {
  const map = statics(env).map;
  const hex = hexOfLoc(to);
  if (!map.hex(hex) || map.offboardHex(hex) || !inPlay(env, hex)) return Infinity;
  // A15.45: "nor a Blaze" (B25.4: no entry).
  if (!loose && blazeAt(env, to)) return Infinity;
  // Entering a Known enemy's Location ends the charge there: only the target's.
  if (to !== target && knownEnemyAt(env, to, side).length) return Infinity;
  if (to === target && goals.length > 1 && !!fortifiedEntryBarred(env, target, side, [hexOfLoc(from)], true)) return Infinity;
  if (parseLoc(to).sub === 'pb' && knownEnemyAt(env, to, side).length) return Infinity;
  // "counting Wire as 1 MF for purposes of this calculation only" (A15.431).
  if (isGroundLoc(to) && wireKnownTo(env, hex, side)) return 1;
  const c = env.query('move.stepCost', { ms: standing(env, units, from, base), to }, 1);
  return Number.isFinite(c) && c >= 0 ? c : Infinity;
}

/** A position of the route search: a Location, or a Bypass position (A4.3) in the Location of the hex bypassed. */
interface RouteNode {
  key: string;
  loc: LocId;
  pos?: BypassPos;
}
const locNode = (loc: LocId): RouteNode => ({ key: `L:${loc}`, loc });
const bypassNode = (pos: BypassPos): RouteNode => ({ key: `B:${pos.hex}|${pos.at}|${[...pos.sides].sort().join('')}`, loc: pos.hex, pos });
/** The step that leads to a position: its `to` and, for a Bypass step, the hexes across the hexsides gone along. */
export const chargeStepKey = (to: LocId, via?: HexId[]) => `${to}|${(via ?? []).join(',')}`;
/** Where the moving stack stands for the search: in Bypass, or in its Location. */
const nodeOf = (ms: MoveState): RouteNode => (ms.bypass ? bypassNode(ms.bypass) : locNode(moveLoc(ms)!));
/** No charge route is searched beyond this many MF. */
const ROUTE_CAP = 60;

/** A stack of `units` at `node`, its MF unbounded: what the Bypass rules would let it do there. */
function moverAt(env: QueryEnv, units: PieceId[], node: RouteNode, base?: MoveState): MoveState {
  const s = standing(env, units, node.loc, base);
  return { ...s, allowance: Object.fromEntries(units.map((u) => [u, 99])), spent: Object.fromEntries(units.map((u) => [u, 0])), ...(node.pos ? { bypass: node.pos } : {}) };
}

/** The positions one step from `node`: ADJACENT Locations, and in full ASL Bypass of a hex next to it or further round (A4.3). */
function edgesFrom(env: QueryEnv, units: PieceId[], side: SideId, node: RouteNode, target: LocId, goals: LocId[], base: MoveState | undefined, loose: boolean): { to: RouteNode; cost: number; step: string }[] {
  const out: { to: RouteNode; cost: number; step: string }[] = [];
  const map = statics(env).map;
  const push = (to: RouteNode, cost: number, step: string) => {
    if (Number.isFinite(cost) && cost >= 0) out.push({ to, cost, step });
  };
  if (!node.pos) {
    for (const to of adjacentLocs(env, node.loc)) push(locNode(to), edgeCost(env, units, side, node.loc, to, target, goals, base, loose), chargeStepKey(to));
  } else {
    // From Bypass: into the obstacle (its whole cost, A4.3), or out into a hex at its corner (A4.31).
    const hex = node.pos.hex;
    const mover = moverAt(env, units, node, base);
    push(locNode(hex), env.query('move.stepCost', { ms: mover, to: hex }, terrainOf(env, hex).mf), chargeStepKey(hex));
    for (const x of cornerHexes(map, hex, node.pos.at)) if (map.hex(x)) push(locNode(x), edgeCost(env, units, side, hex, x, target, goals, base, loose), chargeStepKey(x));
  }
  if (isGroundLoc(node.loc)) {
    const mover = moverAt(env, units, node, base);
    for (const a of env.query('move.bypassSteps', { ms: mover }, [])) {
      const p = bypassPlan(env, mover, hexOfLoc(a.to), a.bypass);
      if (typeof p === 'string') continue;
      push(bypassNode(p.pos), p.cost, chargeStepKey(a.to, a.bypass));
    }
  }
  return out;
}

interface RouteSearch {
  /** The MF of the shortest route to the end of a charge at the target (Infinity: none). */
  best: number;
  /** The steps from the start that lie on some shortest route (`chargeStepKey`). */
  first: Set<string>;
}
const routeCache = new WeakMap<GameState, Map<string, RouteSearch>>();

/**
 * The shortest routes in MF (A15.431, "including the use of Bypass") from `start` to the end of a charge at `target`: a
 * Dijkstra over Locations and Bypass positions with the move's own costs, cached per state.
 */
function searchRoute(env: QueryEnv, units: PieceId[], start: RouteNode, target: LocId, base?: MoveState, loose = false): RouteSearch {
  const key = `${[...units].sort().join(',')}|${start.key}|${target}|${loose ? 'loose' : ''}`;
  let cache = routeCache.get(env.state);
  if (!cache) routeCache.set(env.state, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const side = sideOf(env, units);
  const goals = chargeGoals(env, side, target);
  const result = ((): RouteSearch => {
    if (!start.pos && goals.includes(start.loc)) return { best: 0, first: new Set() };
    const dist = new Map<string, number>([[start.key, 0]]);
    const nodes = new Map<string, RouteNode>([[start.key, start]]);
    const preds = new Map<string, { from: string; step: string }[]>();
    const open = new Set<string>([start.key]);
    const done = new Set<string>();
    let best = Infinity;
    const ends: string[] = [];
    while (open.size) {
      let v: string | null = null;
      for (const x of open) if (v === null || dist.get(x)! < dist.get(v)! || (dist.get(x) === dist.get(v) && x < v)) v = x;
      const d = dist.get(v!)!;
      if (d > best || d > ROUTE_CAP) break;
      open.delete(v!);
      done.add(v!);
      const node = nodes.get(v!)!;
      if (!node.pos && goals.includes(node.loc)) {
        best = d;
        ends.push(v!);
        continue;
      }
      for (const e of edgesFrom(env, units, side, node, target, goals, base, loose)) {
        const nd = d + e.cost;
        const cur = dist.get(e.to.key) ?? Infinity;
        if (nd < cur && !done.has(e.to.key)) {
          dist.set(e.to.key, nd);
          nodes.set(e.to.key, e.to);
          preds.set(e.to.key, [{ from: v!, step: e.step }]);
          open.add(e.to.key);
        } else if (nd === cur) preds.get(e.to.key)!.push({ from: v!, step: e.step });
      }
    }
    const first = new Set<string>();
    const seen = new Set<string>(ends);
    const stack = [...ends];
    while (stack.length) {
      for (const p of preds.get(stack.pop()!) ?? []) {
        if (p.from === start.key) first.add(p.step);
        if (!seen.has(p.from)) {
          seen.add(p.from);
          stack.push(p.from);
        }
      }
    }
    return { best, first };
  })();
  cache.set(key, result);
  return result;
}

// ---------------------------------------------------------------------------------------------------- the target

/** The Locations of the Known enemy units in `from`'s LOS, as `side` sees them. */
const seenEnemyLocs = (env: QueryEnv, side: SideId, from: LocId): LocId[] => [...new Set(knownEnemiesFrom(env, side, from).map((e) => locOf(env.state, e)!))].sort();

/**
 * The Location(s) a berserk stack in `from` (in Bypass there when `base` is) charges (A15.43, A15.431, A15.45): the nearest
 * (in hexes) Known enemy Location(s) in its LOS that a route reaches. A15.45: "it will charge the next nearest Known enemy
 * unit instead unless an alternate route to the nearest known enemy unit is still closer than the next nearest known enemy
 * unit": a nearest one reached only round a Blaze is charged when that route is shorter (in MF, as the route is measured,
 * A15.431) than the route to the next nearest, else the next nearest. With `prev`, the target(s) it is already charging,
 * kept unless a closer Known enemy is seen, or a first one while it charges a hex it no longer sees an enemy in.
 */
export function chargeTargetsAt(env: QueryEnv, units: PieceId[], from: LocId, prev?: LocId[], base?: MoveState): LocId[] {
  const side = sideOf(env, units);
  const start = base?.bypass ? bypassNode(base.bypass) : locNode(from);
  const seen = seenEnemyLocs(env, side, from);
  const byDist = new Map<number, LocId[]>();
  for (const l of seen) byDist.set(hexDist(env, from, l), [...(byDist.get(hexDist(env, from, l)) ?? []), l]);
  const mf = (t: LocId, loose = false) => searchRoute(env, units, start, t, base, loose).best;
  const groups = [...byDist.keys()].sort((a, b) => a - b).map((d) => byDist.get(d)!.filter((t) => Number.isFinite(mf(t))));
  const i = groups.findIndex((g) => g.length > 0);
  let cand: LocId[] = i < 0 ? [] : groups[i]!;
  if (i >= 0 && cand.every((t) => mf(t, true) < mf(t))) {
    const next = groups.slice(i + 1).find((g) => g.length > 0);
    if (next && Math.min(...cand.map((t) => mf(t))) >= Math.min(...next.map((t) => mf(t)))) cand = next;
  }
  if (!prev?.length) return cand;
  if (!cand.length) return prev;
  const prevSeen = prev.filter((t) => seen.includes(t));
  if (!prevSeen.length) return cand;
  const dPrev = Math.min(...prevSeen.map((t) => hexDist(env, from, t)));
  return hexDist(env, from, cand[0]!) < dPrev ? cand : prevSeen;
}

/** The target(s) of a charge starting now from `from` (a later MPh: the closest Known enemy in LOS, else the hex remembered). */
export function startTargets(env: QueryEnv, units: PieceId[], from: LocId): LocId[] {
  const now = chargeTargetsAt(env, units, from);
  if (now.length) return now;
  if (seenEnemyLocs(env, sideOf(env, units), from).length) return [];
  const rec = units.map((u) => records(env)[u]).find((x) => !!x);
  return rec ? [rec] : [];
}

/**
 * A15.45: "If there is no other Known enemy unit, 15.44 applies": Known enemy units in its LOS, but no route to any of
 * them (A15.44: "the result is changed to Battle Hardening").
 */
export const noChargeRoute = (env: QueryEnv, units: PieceId[], from: LocId): boolean =>
  seenEnemyLocs(env, sideOf(env, units), from).length > 0 && chargeTargetsAt(env, units, from).length === 0;

/** Whether a charge at `targets` from `from` is over: it is in (or, B23.922/B30.44, beside) the Location charged, not in Bypass. */
export const chargeReached = (env: QueryEnv, side: SideId, from: LocId, targets: LocId[], inBypass = false) => !inBypass && targets.some((t) => chargeGoals(env, side, t).includes(from));

/** The moving stack's charge, while some of it is still berserk: its units and current target(s). */
export function chargeOf(env: QueryEnv, ms: MoveState | null | undefined): { units: PieceId[]; from: LocId; targets: LocId[] } | null {
  if (!ms?.charge || ms.vehicle || !ms.hex) return null;
  const units = ms.units.filter((u) => berserkOn(env, u));
  if (!units.length) return null;
  const from = moveLoc(ms)!;
  return { units, from, targets: chargeTargetsAt(env, units, from, ms.charge.targets, ms) };
}

/** Why the step into `to` (by Bypass along `via`) is off the charge's route (A15.43, A15.431), or null. */
function routeRefusal(env: QueryEnv, ms: MoveState, to: LocId, via?: HexId[]): string | null {
  const c = chargeOf(env, ms);
  if (!c || !c.targets.length) return null;
  if (chargeReached(env, sideOf(env, c.units), c.from, c.targets, !!ms.bypass)) return `Berserk: it has reached ${c.targets.join(' or ')} and stays there (ASLRB A15.43)`;
  const key = chargeStepKey(to, via);
  if (c.targets.some((t) => searchRoute(env, c.units, nodeOf(ms), t, ms).first.has(key))) return null;
  return `Berserk: ${via ? `Bypass of ${hexOfLoc(to)} along ${via.join(', ')}` : to} is not on a shortest route in MF to ${c.targets.join(' or ')} (ASLRB A15.431)`;
}

/** The targets a step (into `to`, by Bypass along `via`) keeps: those it is on a shortest route to (all of them if none). */
function keptBy(env: QueryEnv, ms: MoveState, to: LocId, via?: HexId[]): MoveState['charge'] {
  const c = chargeOf(env, ms)!;
  const kept = c.targets.filter((t) => searchRoute(env, c.units, nodeOf(ms), t, ms).first.has(chargeStepKey(to, via)));
  return { ...ms.charge, targets: kept.length ? kept : c.targets };
}

/** Why the charging stack may not end its move yet (A15.431), or null. */
export function chargeEndIllegal(env: QueryEnv, ms: MoveState): string | null {
  const c = chargeOf(env, ms);
  if (!c || ms.halted || !c.targets.length) return null;
  if (chargeReached(env, sideOf(env, c.units), c.from, c.targets, !!ms.bypass)) return null;
  const map = statics(env).map;
  const plain = ms.bypass ? [ms.bypass.hex, ...cornerHexes(map, ms.bypass.hex, ms.bypass.at)] : adjacentLocs(env, c.from);
  const payable = plain.some((n) => !moveInternals.stepRefusal(env, ms, n)) || env.query('move.bypassSteps', { ms }, []).length > 0;
  return payable ? `Berserk: must charge on toward ${c.targets.join(' or ')} while it has the MF (ASLRB A15.431)` : null;
}

/**
 * The charge targets the owner may pick from now (A15.43 "If equidistant, the ATTACKER may choose which of those hexes he
 * will charge") and the one picked: of the moving charge, or else of the next berserk stack to charge. For the map.
 */
export function chargeTargets(env: QueryEnv): { units: PieceId[]; options: LocId[]; picked: LocId | null } | null {
  const ms = moveState(env);
  const c = chargeOf(env, ms);
  if (c) return { units: c.units, options: c.targets, picked: ms!.charge!.picked && c.targets.includes(ms!.charge!.picked) ? ms!.charge!.picked : null };
  const g = pendingCharge(env);
  if (!g) return null;
  return { units: g, options: startTargets(env, g, locOf(env.state, pieceOf(env, g[0]!))!), picked: null };
}

/** Why the owner may not pick `target` for the moving charge now (A15.43), or null. */
export function pickIllegal(env: QueryEnv, target: LocId): string | null {
  const ms = moveState(env);
  const c = chargeOf(env, ms);
  if (!c) return 'No berserk charge is moving';
  if (ms!.charge!.picked) return `It charges ${ms!.charge!.picked}, picked already (ASLRB A15.43)`;
  if (c.targets.length < 2) return 'There is no choice of target: one Known enemy Location is nearest (ASLRB A15.43)';
  return c.targets.includes(target) ? null : `${target} is not one of the nearest Known enemy Locations: ${c.targets.join(', ')} (ASLRB A15.43)`;
}

// ---------------------------------------------------------------------------------------------------- who charges

/** The berserk stacks of the ATTACKER still to charge this MPh: units tagged `charging`, by Location, foxhole and wound (A15.43). */
export function chargeGroups(env: QueryEnv): PieceId[][] {
  const by = new Map<string, PieceId[]>();
  for (const p of Object.values(env.state.pieces).sort(byId)) {
    if (p.side !== env.state.attacker || p.tags[CHARGING] !== true || p.loc.kind !== 'hex' || !isBerserk(p) || p.tags[T.moved]) continue;
    const k = `${locOf(env.state, p)}|${p.loc.pos?.ent ? 'beneath' : ''}|${wounds(p) ? 'wounded' : ''}`;
    by.set(k, [...(by.get(k) ?? []), p.id]);
  }
  return [...by.values()];
}
const groupOf = (env: QueryEnv, unit: PieceId) => chargeGroups(env).find((g) => g.includes(unit)) ?? null;
/** A berserk stack that has Known enemies in sight but no route to any: Battle Hardening instead (A15.45, A15.44). */
const hardenDue = (env: QueryEnv, units: PieceId[]) => noChargeRoute(env, units, locOf(env.state, pieceOf(env, units[0]!))!);

const pendingCache = new WeakMap<GameState, PieceId[] | null>();
/** A berserk stack that must charge (or Battle Harden instead) before anything else of its side moves, and can (A15.43), or null. */
export function pendingCharge(env: QueryEnv): PieceId[] | null {
  if (env.state.phase !== 'MPh' || moveState(env)) return null;
  if (pendingCache.has(env.state)) return pendingCache.get(env.state)!;
  const g = chargeGroups(env).find((units) => hardenDue(env, units) || !env.query('move.cannotStart', { units, doubleTime: false, assault: false }, null)) ?? null;
  pendingCache.set(env.state, g);
  return g;
}

/** Whether the side to move has a berserk charge to make or finish now (for a player or the computer opponent). */
export const chargeDue = (env: QueryEnv): boolean => !!pendingCharge(env) || !!chargeOf(env, moveState(env));

/** The 1-PP SW (PP 1) a unit holds, highest FP first: the default ones it keeps (A15.431). */
const onePp = (env: QueryEnv, unit: PieceId): Piece[] => swHeldBy(env.state, unit).filter((w) => ppOf(env, w) === 1).sort((a, b) => (sw(env, b)?.fp ?? 0) - (sw(env, a)?.fp ?? 0) || byId(a, b));
const ipc = (env: QueryEnv, unit: PieceId) => Math.max(0, env.query('unit.ipc', { unit }, 0));

/** The 1-PP SW a berserk unit keeps by default (the timeout and the computer opponent): the highest FP, within its IPC. */
export const defaultKeep = (env: QueryEnv, unit: PieceId): PieceId[] => onePp(env, unit).slice(0, ipc(env, unit)).map((w) => w.id).sort();

/** The choices of 1-PP SW `unit` may keep within its IPC (A15.431): every set of that many of them. */
export function keepChoices(env: QueryEnv, unit: PieceId): PieceId[][] {
  const ws = onePp(env, unit).map((w) => w.id).sort();
  const n = Math.min(ipc(env, unit), ws.length);
  const out: PieceId[][] = [];
  const pick = (i: number, cur: PieceId[]) => {
    if (cur.length === n) return void out.push(cur);
    for (let j = i; j < ws.length; j++) pick(j + 1, [...cur, ws[j]!]);
  };
  pick(0, []);
  return out;
}

/** Why `unit` may not keep `keep` of its 1-PP SW (A15.431), or null. */
export function keepIllegal(env: QueryEnv, unit: PieceId, keep: PieceId[]): string | null {
  const ws = onePp(env, unit).map((w) => w.id);
  for (const w of keep) if (!ws.includes(w)) return `${w} is not a 1-PP SW ${unit} holds: only those may be kept (ASLRB A15.431)`;
  if (new Set(keep).size !== keep.length) return 'Name each SW once';
  if (keep.length > ipc(env, unit)) return `${unit} may keep no more 1-PP SW than its IPC (${ipc(env, unit)}) (ASLRB A15.431)`;
  if (keep.length < Math.min(ipc(env, unit), ws.length)) return `${unit} must still carry those it can retain: ${Math.min(ipc(env, unit), ws.length)} (ASLRB A15.431)`;
  return null;
}

/** The units of a charge starting now that hold more 1-PP SW than their IPC: each is asked which to keep (A15.431). */
const keepAsked = (env: QueryEnv, units: PieceId[]) => [...units].sort().filter((u) => onePp(env, u).length > ipc(env, u));

/** The SW of more than 1 PP a unit abandons as its charge starts (A15.431). */
const heavySw = (env: QueryEnv, unit: PieceId) => swHeldBy(env.state, unit).filter((w) => ppOf(env, w) > 1).sort(byId);

const signature = (a: MoveStartOption) => JSON.stringify([[...a.units].sort(), a.doubleTime ?? false, a.assault ?? false, a.manhandle ?? null, a.charge ?? null]);

/** Decision kind: which 1-PP SW a berserk unit keeps within its IPC as its charge starts (A15.431). */
export const BERSERK_KEEP = 'asl.berserkKeep';
export type BerserkKeepAction = Action & { type: 'berserk.keep'; keep: PieceId[] };
/** The owner picks the target among equidistant ones (A15.43). */
export type ChargeTargetAction = Action & { type: 'charge.target'; target: LocId };
/** No route to any Known enemy in its LOS: Battle Hardening instead (A15.45, A15.44). */
export type ChargeHardenAction = Action & { type: 'charge.harden'; units: PieceId[] };
/** Ext: the units still to say which 1-PP SW they keep (A15.431), while a charge starts. */
const KEEP_EXT = 'asl.charge.keep';
const KEEP_EVENT = 'asl.charge.keepAsked';
const RESUME_EVENT = 'asl.charge.resume';
/** A berserk unit's choice of the 1-PP SW it keeps (A15.431). */
export interface ChargeKeptEvent {
  unit: PieceId;
  keep: PieceId[];
}
export const CHARGE_KEPT_EVENT = 'asl.charge.kept';
/**
 * Ext: the rest of a moving stack whose other units went berserk (A15.431): their MF spent, kept for when they go on after
 * the charge (Q&A to A15.431 & D9.31). Off when they start again, or as the MPh ends.
 */
const RESUME_EXT = 'asl.charge.resume';
interface Resume {
  units: PieceId[];
  loc: LocId;
  spent: Record<PieceId, number>;
  allowance: Record<PieceId, number>;
  doubleTime: boolean;
  /** The units that announced Double Time when only part of the stack did (SK1 3.3). */
  dtUnits?: PieceId[];
  assault: boolean;
  hexesEntered: number;
}
const keepPending = (env: QueryEnv): PieceId[] => (env.state.ext[KEEP_EXT] as PieceId[] | undefined) ?? [];
const resumeOf = (env: QueryEnv): Resume | null => (env.state.ext[RESUME_EXT] as Resume | undefined) ?? null;

// ---------------------------------------------------------------------------------------------------- module

export const aslChargeModule: RuleModule = {
  id: 'asl.charge',
  ref: 'ASLRB A15.43, A15.431, A15.432, A15.45, A15.46, A20.4',
  summary: 'The berserk charge: the nearest Known enemy in LOS, first, by the shortest MF route, 8 MF, SW abandoned, into its Location; back to normal.',
  requires: ['asl.berserk', 'sk1.movement', 'asl.infantryOvr', 'asl.tpbf', 'asl.guards'],
  install(r) {
    r.event<ChargeEvent>({ type: CHARGE_EVENT, apply() {} });
    r.event<ChargeDropEvent>({ type: CHARGE_DROP_EVENT, apply() {} });
    r.event<ChargeKeptEvent>({ type: CHARGE_KEPT_EVENT, apply() {} });
    r.event<{ units: PieceId[] }>({
      type: KEEP_EVENT,
      apply(d, p) {
        if (p.units.length) d.ext[KEEP_EXT] = p.units;
        else delete d.ext[KEEP_EXT];
      },
    });
    r.event<{ resume: Resume | null }>({
      type: RESUME_EVENT,
      apply(d, p) {
        if (p.resume?.units.length) d.ext[RESUME_EXT] = p.resume;
        else delete d.ext[RESUME_EXT];
      },
    });
    r.event<{ set: Record<PieceId, LocId | null> }>({
      type: CHARGE_RECORD_EVENT,
      apply(d, p) {
        const next = { ...((d.ext[CHARGE_RECORD] as Record<PieceId, LocId> | undefined) ?? {}) };
        for (const [u, t] of Object.entries(p.set)) {
          if (t) next[u] = t;
          else delete next[u];
        }
        if (Object.keys(next).length) d.ext[CHARGE_RECORD] = next;
        else delete d.ext[CHARGE_RECORD];
      },
    });
    const remember = (ctx: Ctx, units: PieceId[], targets: LocId[]) => {
      const t = targets[0];
      if (!t) return;
      const set = Object.fromEntries(units.filter((u) => records(ctx)[u] !== t).map((u) => [u, t]));
      if (Object.keys(set).length) ctx.emit(CHARGE_RECORD_EVENT, { set });
    };
    /** After a step: a closer Known enemy, or a first one seen, becomes the target (A15.431); the pick then lapses. */
    const retarget = (ctx: Ctx) => {
      const cur = moveState(ctx);
      const now = chargeOf(ctx, cur);
      if (!cur || !now) return;
      if (now.targets.join() !== cur.charge!.targets.join()) {
        ctx.emit('sk1.move.state', { state: { ...cur, charge: { targets: now.targets } } });
        ctx.emit(CHARGE_EVENT, { units: now.units, targets: now.targets, why: 'retarget' } satisfies ChargeEvent);
      }
      remember(ctx, now.units, now.targets);
    };
    const forget = (ctx: Ctx, units: PieceId[]) => {
      const set = Object.fromEntries(units.filter((u) => records(ctx)[u] !== undefined).map((u) => [u, null]));
      if (Object.keys(set).length) ctx.emit(CHARGE_RECORD_EVENT, { set });
    };

    // ---------------------------------------------------------------- 8 MF, never increased (A15.431, A17.2)
    r.contribute({
      id: 'asl.charge.mf',
      query: 'unit.mf',
      ref: 'ASLRB A15.431, A17.2',
      label: 'berserk: 8 MF (3 wounded)',
      layer: Layer.Clamp + 50,
      when: ({ unit }, env) => !!env.state.pieces[unit] && isBerserk(pieceOf(env, unit)),
      apply: (_v, { unit }, env) => (wounds(pieceOf(env, unit)) > 0 ? 3 : 8),
    });

    // ---------------------------------------------------------------- the start (A15.43)
    r.on<{ phase: string }>({
      id: 'asl.charge.mph-start',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        for (const p of Object.values(ctx.state.pieces).sort(byId)) {
          if (p.side !== ctx.state.attacker || p.loc.kind !== 'hex' || !isBerserk(p)) continue;
          const loc = locOf(ctx.state, p)!;
          if (inMelee(ctx, loc)) continue;
          const targets = startTargets(ctx, [p.id], loc);
          // No route to any Known enemy in sight: it is due to Battle Harden instead (A15.45, A15.44), first.
          if (!noChargeRoute(ctx, [p.id], loc) && (!targets.length || chargeReached(ctx, p.side, loc, targets))) continue;
          setTags(ctx, p.id, { [CHARGING]: true });
        }
      },
    });
    r.contribute({
      id: 'asl.charge.cannotStart',
      query: 'move.cannotStart',
      ref: 'ASLRB A15.43, A15.431, A4.1',
      apply(v, { units, doubleTime, assault, charge }, env) {
        if (v || env.state.phase !== 'MPh') return v;
        const ps = units.map((u) => env.state.pieces[u]).filter((p): p is Piece => !!p);
        const berserk = ps.filter(isBerserk);
        if (!berserk.length) {
          if (charge) return 'Only a berserk charge names the Location it charges (ASLRB A15.43)';
          return pendingCharge(env) ? 'Berserk units charge first (ASLRB A15.43)' : null;
        }
        if (berserk.length < ps.length) return 'A berserk stack charges alone (ASLRB A15.43, A4.1)';
        for (const p of berserk) {
          if (inMelee(env, locOf(env.state, p))) return `${p.id} is in Melee`;
          if (p.tags[CHARGING] !== true) return `${p.id} is berserk: it moves only to charge, at the start of its MPh (ASLRB A15.43)`;
        }
        const group = groupOf(env, units[0]!);
        if (!group || group.length !== units.length || !units.every((u) => group.includes(u)))
          return 'Berserk units of one Location charge together as one stack, unless one is wounded or beneath an entrenchment and the other not (ASLRB A15.43)';
        if (doubleTime) return 'A berserk unit\'s eight MF can never be increased: no Double Time (ASLRB A15.431)';
        if (assault) return 'A berserk unit never qualifies for Assault Movement (ASLRB A15.431)';
        if (hardenDue(env, units)) return 'No route to any Known enemy unit in its LOS: it Battle Hardens instead of charging (ASLRB A15.45, A15.44)';
        const targets = startTargets(env, units, locOf(env.state, berserk[0]!)!);
        if (!targets.length) return 'No Known enemy unit to charge (ASLRB A15.43)';
        if (charge && !targets.includes(charge)) return `${charge} is not ${targets.length > 1 ? 'one of the nearest' : 'the nearest'} Known enemy Location in its LOS: it charges ${targets.join(' or ')} (ASLRB A15.43)`;
        return null;
      },
    });
    r.contribute({
      id: 'asl.charge.startList',
      query: 'move.startList',
      ref: 'ASLRB A15.43, A15.431',
      apply(v, _c, env) {
        if (!pendingCharge(env)) return v;
        const out = [...v];
        const seen = new Set(out.map(signature));
        for (const g of chargeGroups(env)) {
          if (env.query('move.cannotStart', { units: g, doubleTime: false, assault: false }, null)) continue;
          const targets = startTargets(env, g, locOf(env.state, pieceOf(env, g[0]!))!);
          const charges: (LocId | undefined)[] = [undefined, ...(targets.length > 1 ? targets : [])];
          for (const charge of charges) {
            const a: MoveStartOption = { type: 'move.start', units: g, ...(charge ? { charge } : {}) };
            if (seen.has(signature(a)) || env.query('move.cannotStart', { units: g, doubleTime: false, assault: false, ...(charge ? { charge } : {}) }, null)) continue;
            seen.add(signature(a));
            out.push(a);
          }
        }
        return out;
      },
    });
    r.contribute({ id: 'asl.charge.vehicles-wait', query: 'vehicle.cannotStart', ref: 'ASLRB A15.43', apply: (v, _c, env) => v ?? (pendingCharge(env) ? 'Berserk units charge first (ASLRB A15.43)' : null) });
    r.contribute({
      id: 'asl.charge.phase-end',
      query: 'phase.endBlocked',
      ref: 'ASLRB A15.43, A15.431',
      apply(v, _c, env) {
        if (v || env.state.phase !== 'MPh') return v;
        if (pendingCharge(env)) return 'Berserk units charge first (ASLRB A15.43)';
        const ms = moveState(env);
        return ms ? chargeEndIllegal(env, ms) : null;
      },
    });
    // As the charge starts: SW abandoned, the target chosen and remembered (A15.43, A15.431).
    r.procedure<MoveStartedFn>(MOVE_STARTED, (next) => (ctx, a) => {
      next?.(ctx, a);
      // The rest of a stack that went berserk, on its way again: its record is used up.
      const r0 = resumeOf(ctx);
      if (r0 && a.units.some((u) => r0.units.includes(u))) {
        const left = r0.units.filter((u) => !a.units.includes(u));
        ctx.emit(RESUME_EVENT, { resume: left.length ? { ...r0, units: left } : null });
      }
      const ms = moveState(ctx);
      if (!ms || !a.units.length || !a.units.every((u) => berserkOn(ctx, u) && pieceOf(ctx, u).tags[CHARGING] === true)) return;
      for (const u of [...a.units].sort()) {
        const p = pieceOf(ctx, u);
        for (const w of heavySw(ctx, u)) {
          ctx.emit('piece.moved', { id: w.id, loc: { ...p.loc } });
          ctx.emit(CHARGE_DROP_EVENT, { unit: u, sw: w.id, why: `${ppOf(ctx, w)} PP: a berserk unit abandons any SW of more than 1 PP before charging (ASLRB A15.431)` } satisfies ChargeDropEvent);
        }
      }
      // The 1-PP SW beyond its IPC: its owner says which it keeps, before it moves (`asl.berserkKeep`).
      const asked = keepAsked(ctx, a.units);
      if (asked.length) ctx.emit(KEEP_EVENT, { units: asked });
      const all = startTargets(ctx, a.units, moveLoc(ms)!);
      const targets = a.charge ? [a.charge] : all;
      ctx.emit('sk1.move.state', { state: { ...moveState(ctx)!, charge: { targets, ...(a.charge ? { picked: a.charge } : {}) } } });
      ctx.emit(CHARGE_EVENT, { units: [...a.units].sort(), targets, why: 'start' } satisfies ChargeEvent);
      remember(ctx, a.units, targets);
    });

    // A15.431: which 1-PP SW a unit keeps within its IPC, asked of its owner as the charge starts, before it moves.
    r.procedure<MoveHoldFn>(MOVE_BEFORE_RESUME, (next) => (ctx) => {
      if (next?.(ctx)) return true;
      const unit = keepPending(ctx)[0];
      if (!unit || ctx.state.decisions.some((d) => d.kind === BERSERK_KEEP)) return false;
      const top = ctx.state.decisions[ctx.state.decisions.length - 1];
      if (top?.kind === PHASE_DECISION) ctx.popDecision(top.id);
      ctx.pushDecision({ kind: BERSERK_KEEP, owner: pieceOf(ctx, unit).side, deadlineClass: 'interrupt', data: { unit, sw: onePp(ctx, unit).map((w) => w.id), ipc: ipc(ctx, unit) } });
      return true;
    });
    const keepUnit = (env: QueryEnv) => keepPending(env)[0] ?? null;
    r.action<BerserkKeepAction>({
      type: 'berserk.keep',
      decisionKinds: [BERSERK_KEEP],
      legal: (env) => {
        const u = keepUnit(env);
        return u ? keepChoices(env, u).map((keep) => ({ type: 'berserk.keep' as const, keep })) : [];
      },
      validate: (env, a) => {
        const u = keepUnit(env);
        return !u ? 'No berserk unit is choosing its SW' : !Array.isArray(a.keep) ? 'Name the SW it keeps' : keepIllegal(env, u, a.keep);
      },
      resolve(ctx, a, d) {
        const u = keepUnit(ctx)!;
        const p = pieceOf(ctx, u);
        ctx.emit(CHARGE_KEPT_EVENT, { unit: u, keep: [...a.keep].sort() } satisfies ChargeKeptEvent);
        for (const w of onePp(ctx, u).filter((x) => !a.keep.includes(x.id)).sort(byId)) {
          ctx.emit('piece.moved', { id: w.id, loc: { ...p.loc } });
          ctx.emit(CHARGE_DROP_EVENT, { unit: u, sw: w.id, why: `1-PP SW in excess of its IPC (${ipc(ctx, u)}): abandoned before charging (ASLRB A15.431)` } satisfies ChargeDropEvent);
        }
        ctx.emit(KEEP_EVENT, { units: keepPending(ctx).slice(1) });
        ctx.popDecision(d.id);
        moveInternals.reAskMover(ctx);
      },
    });
    // The clock running out keeps the highest FP.
    r.autoResolver({
      id: 'asl.charge.keep-timeout',
      decisionKind: BERSERK_KEEP,
      resolve: (env, _d, reason) => {
        const u = keepUnit(env);
        return reason === 'timeout' && u ? { type: 'berserk.keep', keep: defaultKeep(env, u) } : null;
      },
    });

    // A15.43: "If equidistant, the ATTACKER may choose which of those hexes he will charge": picked on the map as it moves.
    r.action<ChargeTargetAction>({
      type: 'charge.target',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => {
        const t = chargeTargets(env);
        return t && moveState(env) && !t.picked && t.options.length > 1 && !moveState(env)!.charge?.picked ? t.options.map((target) => ({ type: 'charge.target' as const, target })) : [];
      },
      validate: (env, a) => pickIllegal(env, a.target),
      resolve(ctx, a) {
        const ms = moveState(ctx)!;
        const units = chargeOf(ctx, ms)!.units;
        ctx.emit('sk1.move.state', { state: { ...ms, charge: { targets: [a.target], picked: a.target } } });
        ctx.emit(CHARGE_EVENT, { units: [...units].sort(), targets: [a.target], why: 'picked' } satisfies ChargeEvent);
        remember(ctx, units, [a.target]);
        moveInternals.reAskMover(ctx);
      },
    });

    // A15.45, A15.44: Known enemy units in its LOS but no route to any: the berserk status becomes Battle Hardening.
    r.action<ChargeHardenAction>({
      type: 'charge.harden',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => {
        if (env.state.phase !== 'MPh' || moveState(env)) return [];
        return chargeGroups(env).filter((g) => hardenDue(env, g)).map((units) => ({ type: 'charge.harden' as const, units }));
      },
      validate: (env, a) => {
        if (env.state.phase !== 'MPh' || moveState(env)) return 'Only at the start of a berserk stack\'s charge';
        const g = Array.isArray(a.units) && a.units.length ? groupOf(env, a.units[0]!) : null;
        if (!g || g.length !== a.units.length || !a.units.every((u) => g.includes(u))) return 'Name a berserk stack due to charge';
        return hardenDue(env, g) ? null : 'It has a Known enemy unit to charge (ASLRB A15.43)';
      },
      resolve(ctx, a, d) {
        for (const u of [...a.units].sort()) {
          setTags(ctx, u, { [CHARGING]: null });
          endBerserk(ctx, u, NO_CHARGE_ROUTE);
          battleHarden(ctx, u, { kind: 'other', why: NO_CHARGE_ROUTE });
        }
        ctx.popDecision(d.id);
        askPhaseOwner(ctx, ctx.state.attacker);
      },
    });

    // ---------------------------------------------------------------- the route (A15.431)
    r.contribute({
      id: 'asl.charge.route',
      query: 'move.stepIllegal',
      ref: 'ASLRB A15.43, A15.431',
      apply: (v, { ms, to }, env) => v ?? routeRefusal(env, ms, to),
    });
    r.contribute({ id: 'asl.charge.end', query: 'move.endIllegal', ref: 'ASLRB A15.431', layer: 900, apply: (v, { ms }, env) => v ?? chargeEndIllegal(env, ms) });
    r.contribute({
      id: 'asl.charge.stop',
      query: 'move.stopIllegal',
      ref: 'ASLRB A15.43, A15.431',
      apply(v, { ms, stopping }, env) {
        if (v || !chargeOf(env, ms)) return v;
        const berserk = stopping.filter((u) => berserkOn(env, u));
        return berserk.length && chargeEndIllegal(env, { ...ms, units: berserk }) ? 'Berserk: the charging stack goes on together while it has the MF (ASLRB A15.43, A15.431)' : null;
      },
    });
    const noOther = 'Berserk: it must use its MF to charge (ASLRB A15.431)';
    // Bypass on the route too (A15.431 "including the use of Bypass"): the Bypass steps offered, and those refused.
    r.contribute({ id: 'asl.charge.bypass-steps', query: 'move.bypassSteps', ref: 'ASLRB A15.431', layer: 900, apply: (v, { ms }, env) => (chargeOf(env, ms) ? v.filter((a) => !routeRefusal(env, ms, a.to, a.bypass)) : v) });
    r.contribute({
      id: 'asl.charge.bypass',
      query: 'move.bypassIllegal',
      ref: 'ASLRB A15.431',
      apply: (v, { ms, to, bypass }, env) => v ?? (bypass || ms.bypass ? routeRefusal(env, ms, to, bypass) : null),
    });
    r.contribute({ id: 'asl.charge.no-smoke', query: 'move.smokeIllegal', ref: 'ASLRB A15.431', apply: (v, { ms }, env) => v ?? (chargeOf(env, ms) ? noOther : null) });
    r.contribute({ id: 'asl.charge.no-recover', query: 'recover.illegal', ref: 'ASLRB A15.431', apply: (v, _c, env) => v ?? (chargeOf(env, moveState(env)) ? noOther : null) });
    // "DC can only be Thrown—not Placed or Set" (A15.431).
    r.contribute({
      id: 'asl.charge.no-placed-dc',
      query: 'dc.placeIllegal',
      ref: 'ASLRB A15.431',
      apply: (v, { placer }, env) => v ?? (berserkOn(env, placer) ? 'A berserk unit\'s DC can only be Thrown, not Placed (ASLRB A15.431)' : null),
    });
    r.contribute({
      id: 'asl.charge.no-set-dc',
      query: 'dc.setIllegal',
      ref: 'ASLRB A15.431',
      apply: (v, { setter }, env) => v ?? (berserkOn(env, setter) ? 'A berserk unit\'s DC can only be Thrown, not Set (ASLRB A15.431)' : null),
    });
    // A4.14 EXC, A15.432: into the Known enemy's Location; never a Fortified one held against it (B23.922) or a pillbox
    // holding enemy Infantry (B30.44).
    r.contribute({
      id: 'asl.charge.enemyEntry',
      query: 'move.enemyEntryAllowed',
      ref: 'ASLRB A4.14, A15.432, B23.922, B30.44',
      apply(v, { ms, to }, env) {
        if (v || ms.vehicle || !ms.hex || !ms.units.length || !ms.units.every((u) => berserkOn(env, u))) return v;
        if (parseLoc(to).sub === 'pb') return false;
        return !fortifiedEntryBarred(env, to, sideOf(env, ms.units), [ms.hex], true);
      },
    });
    r.contribute({ id: 'asl.charge.ovr', query: 'ovr.berserk', ref: 'ASLRB A15.432', apply: (v, { ms }, env) => v || (ms.units.length > 0 && ms.units.every((u) => berserkOn(env, u))) });

    // Each step: the target(s) kept on the route taken; then a closer Known enemy, or a first one seen (A15.431).
    r.procedure<MoveEnterFn>(MOVE_ENTER, (next) => (ctx, ms, to, cost, woods, extra) => {
      if (!chargeOf(ctx, ms)) return next!(ctx, ms, to, cost, woods, extra);
      next!(ctx, ms, to, cost, woods, { ...extra, charge: keptBy(ctx, ms, to) });
      retarget(ctx);
    });
    r.procedure<MoveBypassFn>(MOVE_BYPASS, (next) => (ctx, ms, to, via, cost) => {
      if (!chargeOf(ctx, ms)) return next!(ctx, ms, to, via, cost);
      const narrowed: MoveState = { ...ms, charge: keptBy(ctx, ms, to, via) };
      ctx.emit('sk1.move.state', { state: narrowed });
      next!(ctx, narrowed, to, via, cost);
      retarget(ctx);
    });
    r.procedure<MoveFinishFn>(MOVE_FINISH, (next) => (ctx) => {
      const ms = moveState(ctx);
      const c = chargeOf(ctx, ms);
      const units = ms?.charge ? [...ms.units, ...(ms.stopped ?? [])].filter((u) => ctx.state.pieces[u]?.tags[CHARGING] === true) : [];
      if (c) remember(ctx, c.units, c.targets);
      next?.(ctx);
      for (const u of units.sort()) if (ctx.state.pieces[u]) setTags(ctx, u, { [CHARGING]: 'done' });
    });

    // A15.431: a unit going berserk while still moving charges at once, with eight MF less those spent; the rest of its stack
    // may go on after the charge (Q&A to A15.431 & D9.31), with the MF they have left.
    r.procedure<(c: Ctx, u: PieceId) => void>(BERSERK_STARTED, (next) => (ctx, unit) => {
      next?.(ctx, unit);
      const ms = moveState(ctx);
      if (ctx.state.phase !== 'MPh' || !ms || ms.vehicle || !ms.hex || !ms.units.includes(unit) || ms.charge) return;
      const p = pieceOf(ctx, unit);
      if (p.side !== ctx.state.attacker || wounds(p) > 0) return;
      const berserk = ms.units.filter((u) => berserkOn(ctx, u) && wounds(pieceOf(ctx, u)) === 0);
      const others = ms.units.filter((u) => !berserk.includes(u));
      const from = moveLoc(ms)!;
      // A15.45 "If there is no other Known enemy unit, 15.44 applies": Battle Hardening, its owner asked (A15.3).
      if (noChargeRoute(ctx, berserk, from)) {
        for (const u of berserk) {
          endBerserk(ctx, u, NO_CHARGE_ROUTE);
          battleHarden(ctx, u, { kind: 'other', why: NO_CHARGE_ROUTE });
        }
        return;
      }
      const targets = chargeTargetsAt(ctx, berserk, from, undefined, ms);
      const allowance = { ...ms.allowance, ...Object.fromEntries(berserk.map((u) => [u, ctx.query('unit.mf', { unit: u, stack: berserk, doubleTime: false }, 8)])) };
      if (others.length) {
        const resume: Resume = {
          units: [...others].sort(),
          loc: from,
          spent: Object.fromEntries(others.map((u) => [u, ms.spent[u] ?? 0])),
          allowance: Object.fromEntries(others.map((u) => [u, ms.allowance[u] ?? 0])),
          doubleTime: ms.doubleTime,
          ...(ms.dtUnits?.some((u) => others.includes(u)) ? { dtUnits: ms.dtUnits.filter((u) => others.includes(u)) } : {}),
          assault: ms.assault,
          hexesEntered: ms.hexesEntered,
        };
        ctx.emit(RESUME_EVENT, { resume });
      }
      const state: MoveState = {
        ...ms,
        units: berserk,
        allowance,
        assault: false,
        // The others stay targets in this Location until the charge leaves it (A8.14).
        ...(others.length ? { stopped: [...new Set([...(ms.stopped ?? []), ...others])] } : {}),
        ...(ms.dash ? { dash: { ...ms.dash, void: true as const } } : {}),
        charge: { targets },
      };
      ctx.emit('sk1.move.state', { state });
      for (const u of berserk) setTags(ctx, u, { [CHARGING]: true });
      ctx.emit(CHARGE_EVENT, { units: [...berserk].sort(), targets, why: 'moving' } satisfies ChargeEvent);
      remember(ctx, berserk, targets);
    });
    // The rest of that stack, started again after the charge: their MF spent so far, and no more than they had (a leader
    // gone berserk takes his bonus with him, A4.12).
    r.contribute({
      id: 'asl.charge.resume',
      query: 'move.startState',
      ref: 'ASLRB A15.431',
      apply(v, { units }, env): Partial<MoveState> {
        const r0 = resumeOf(env);
        if (!r0 || !units.length || !units.every((u) => r0.units.includes(u) && env.state.pieces[u] && locOf(env.state, pieceOf(env, u)) === r0.loc)) return v;
        const dt = { doubleTime: r0.doubleTime, ...(r0.dtUnits?.some((u) => units.includes(u)) ? { dtUnits: r0.dtUnits.filter((u) => units.includes(u)) } : {}) };
        const allowance = Object.fromEntries(units.map((u) => [u, Math.min(r0.allowance[u] ?? 0, env.query('unit.mf', mfCtx(dt, u, units), 0))]));
        return { ...v, spent: Object.fromEntries(units.map((u) => [u, r0.spent[u] ?? 0])), allowance, ...dt, assault: r0.assault, hexesEntered: r0.hexesEntered };
      },
    });
    r.contribute({
      id: 'asl.charge.resume-start',
      query: 'move.cannotStart',
      ref: 'ASLRB A15.431',
      apply(v, { units, doubleTime, assault }, env) {
        const r0 = resumeOf(env);
        if (v || !r0 || !units.some((u) => r0.units.includes(u))) return v;
        if (!units.every((u) => r0.units.includes(u))) return 'The rest of a stack whose units went berserk goes on by itself, with the MF it has left (ASLRB A15.431)';
        if (doubleTime || assault) return 'It goes on as it was moving (ASLRB A15.431)';
        return null;
      },
    });

    // ---------------------------------------------------------------- the end of the MPh (A15.431, A15.46)
    r.on<{ phase: string }>({
      id: 'asl.charge.mph-end',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        if (resumeOf(ctx)) ctx.emit(RESUME_EVENT, { resume: null });
        if (keepPending(ctx).length) ctx.emit(KEEP_EVENT, { units: [] });
        for (const p of Object.values(ctx.state.pieces).filter((x) => x.tags[CHARGING] !== undefined).sort(byId)) {
          setTags(ctx, p.id, { [CHARGING]: null });
          const loc = p.loc.kind === 'hex' ? locOf(ctx.state, p) : null;
          if (loc && isBerserk(p) && !knownEnemiesFrom(ctx, p.side, loc).length) endBerserk(ctx, p.id, 'no Known enemy unit in its LOS at the end of its charge (ASLRB A15.431, A15.46)');
        }
      },
    });

    // ---------------------------------------------------------------- back to normal (A15.46)
    const backToNormal = (ctx: Ctx, loc: LocId, side: SideId, before: Piece[], units: PieceId[], how: string) => {
      if (!before.length || !before.some((e) => ctx.state.pieces[e.id]?.loc.kind !== 'hex')) return;
      if (knownEnemyAt(ctx, loc, side).length) return;
      for (const u of [...new Set(units)].sort()) if (berserkOn(ctx, u)) endBerserk(ctx, u, `${how} eliminated every Known enemy unit in its Location (ASLRB A15.46)`);
    };
    r.procedure<ResolveFireFn>(FP.resolve, (next) => (ctx, decl, mode, opts) => {
      if (ctx.state.phase !== 'AFPh') return next!(ctx, decl, mode, opts);
      const holder = (id: PieceId) => {
        const at = ctx.state.pieces[id]?.loc;
        return at?.kind === 'held' ? at.by : id;
      };
      const firers = [...decl.units, ...decl.sw.map(holder)];
      const berserk = firers.filter((u) => berserkOn(ctx, u) && locOf(ctx.state, pieceOf(ctx, u)) === decl.target);
      if (!berserk.length) return next!(ctx, decl, mode, opts);
      const side = pieceOf(ctx, berserk[0]!).side;
      const before = knownEnemyAt(ctx, decl.target, side);
      const out = next!(ctx, decl, mode, opts);
      backToNormal(ctx, decl.target, side, before, berserk, 'its AFPh attack');
      return out;
    });
    // Each CC attack's result as it is applied (simultaneous or not).
    r.procedure<CcApplyOutcomeFn>(CCP.applyOutcome, (next) => (ctx, out) => {
      const berserk = out.plan.attackers.filter((u) => berserkOn(ctx, u));
      if (!berserk.length) return next!(ctx, out);
      const loc = locOf(ctx.state, pieceOf(ctx, berserk[0]!))!;
      const before = knownEnemyAt(ctx, loc, out.side);
      const result = next!(ctx, out);
      backToNormal(ctx, loc, out.side, before, berserk, 'its CC attack');
      return result;
    });

    // ---------------------------------------------------------------- prisoners (A20.4)
    r.on<{ phase: string }>({
      id: 'asl.charge.prisoners',
      event: 'turn.phaseStarted',
      handler(ctx, ev) {
        const phase = ev.payload.phase;
        if (phase !== 'DFPh' && phase !== 'AFPh') return;
        const side = phase === 'AFPh' ? ctx.state.attacker : otherSide(ctx.state, ctx.state.attacker);
        for (const p of Object.values(ctx.state.pieces).sort(byId)) {
          if (p.side !== side || p.loc.kind !== 'hex' || !isBerserk(p) || inMelee(ctx, locOf(ctx.state, p))) continue;
          const targets = massacreTargets(ctx, p.id).filter((t) => ctx.state.pieces[t]?.loc.kind !== 'eliminated');
          if (!targets.length) continue;
          ctx.emit(MASSACRE_EVENT, { side, by: p.id, units: targets, why: 'massacre' } satisfies MassacreEvent);
          for (const t of targets) if (ctx.state.pieces[t] && ctx.state.pieces[t]!.loc.kind !== 'eliminated') eliminate(ctx, t, 'eliminated by a berserk unit (ASLRB A20.4)');
          setTags(ctx, p.id, { [T.swDestroyed]: ((pieceOf(ctx, p.id).tags[T.swDestroyed] as number | undefined) ?? 0) + 1 });
          massacreConsequences(ctx, side);
          endBerserk(ctx, p.id, 'eliminated the prisoners in its Location (ASLRB A20.4)');
          ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
        }
      },
    });

    // ---------------------------------------------------------------- the record's lifecycle
    r.on<{ unit: PieceId }>({ id: 'asl.charge.forget-ended', event: BERSERK_ENDED_EVENT, handler: (ctx, ev) => forget(ctx, [ev.payload.unit]) });
    r.on<{ id: PieceId }>({ id: 'asl.charge.forget-eliminated', event: 'piece.eliminated', handler: (ctx, ev) => forget(ctx, [ev.payload.id]) });
    r.on<{ phase: string }>({
      id: 'asl.charge.forget-sweep',
      event: 'turn.phaseEnded',
      handler: (ctx) => forget(ctx, Object.keys(records(ctx)).filter((u) => !berserkOn(ctx, u))),
    });
  },
};
