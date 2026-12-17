import type { Action, Ctx, Cube, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { adjacentLocs, hexOfLoc, locId, locOf, parseLoc, type LocId } from '../common/location';
import { hexPixel } from '../common/map';
import { byId, defOf, hexOf, isVehicleDef, otherSide, personnelAt, statics, swHeldBy } from '../common/pieces';
import { UNKNOWN_DEF_ID } from '../common/statics';
import { PHASE_DECISION } from '../common/turn';
import { impulseEnd, impulseEnter, impulseReAsk, impulseSwitchWindow, impulseUnitMove, impulseWindowAsked, impulseWindowsPending, type ImpulseDriver, type ImpulseState } from '../common/impulse';
import { firerLos } from '../sk1/fire';
import { isVisibleTo, knownEnemyAt } from '../sk1/known';
import { P as MP, type CheckUnitFn, type UnitFn } from '../sk1/morale';
import { FIRST_FIRE, MOVE_BEFORE_FIRST_FIRE, moveInternals, ppCarried, type MoveHoldFn, type MoveState } from '../sk1/movement';
import { moveLoc, moveState } from '../sk1/moveState';
import { T, actionIllegal, inMelee, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc, wounds } from '../sk1/status';
import { concealmentActive, dropConcealment } from '../sk4/concealment';
import { isWreck } from '../sk3/status';
import { isHidden } from '../sk2/status';
import { hiddenGunsAt, hiddenUnitsAt, revealHex } from '../sk2/hip';
import { isCz } from './concealment';
import { isDisrupted } from './disruption';
import { fireLaneAttackAt } from './fireLanes';
import { entrenchmentKnownTo, entrenchmentMf, entrenchmentMove, isEntrenched } from './entrenchments';
import { HW_RANGE_TAG, HW_TAG, isHwActive, isHwUnit } from './hwStatus';
import { ovrTarget } from './infantryOvr';
import { mandatoryTpbfDue } from './tpbf';
import { isTi } from './labor';
import { heldMineEntry } from './mines';
import { guardOf, isUnarmedDef } from './prisoners';
import { onWire, wireExit, wireKnownTo } from './wire';

/*
 * The Human Wave (ASLRB A25.23–A25.234, D14.3–D14.32; the A25.23 EX; footnote 32).
 *
 * Declaration (A25.23; `hw.declare`): "The ATTACKER may declare a HW attack during his MPh by selecting ≥ 1 participating
 * MMC (and an average of at least two MMC per hex) from each hex of a chain of three or more adjacent contiguous hexes, as
 * well as ≥ 1 leader from any of these hexes. All the participating units must be in a contiguous chain of ADJACENT
 * Locations, must be in Good Order, free to move, and cannot have started their MPh yet. No unit in the HW chain can be a
 * Guard, PRC, or ADJACENT-to/in-the-same-hex-as an enemy unit. At least one unit in the HW chain must have a LOS to an
 * enemy unit (the 'target') within eight hexes". Russians only (Chinese, Cavalry Wave and Banzai on this rule: deferred, no
 * such counters or chapters). The MMC and the leader are Infantry (Q&A [An95w; An96] to A25.23); a HS or crew counts as one
 * MMC (A1.1). "Free to move": not pinned, TI, in Melee or over its IPC (A25.232: none carries more than its IPC; it may drop
 * a SW first). An "enemy unit" is every enemy counter on the map the ATTACKER sees, a "?" stack real or Dummy included (Q&A
 * [Gen25.2; An91; An95w; An96] to A25.23: a "?" may be the target); a hidden unit is not on the map (A12.3). The LOS is
 * checked when the declaration is made (Q&A [K33] to A25.23 & G1.5: a target found out of LOS may be changed).
 * HW Units "lose any concealment" at once.
 *
 * Direction (A25.231): "one Hex Grain or alternate Hex Grain that includes the target enemy unit and that is as close as
 * possible to a HW Unit that has LOS to, and is within eight hexes of, the target". A Hex Grain is a line of hexes through
 * the target along a hexside direction; an alternate Hex Grain zigzags through it along a hexspine direction, alternating
 * the two hexsides beside that spine (the A25.23 EX's "P1-P2-O3-O4" and "P1-O2-O3-N3" are the two through O3 along the same
 * spine). The grains of least range to such a unit, each oriented "towards, and beyond, the target" from the unit(s) that
 * fix that range, are the candidates (`hwGrains`): the ATTACKER picks one. The EX's forward and side hexsides follow: a
 * Hex Grain gives the hex in the HW Direction and the two beside it as forward hexes; an alternate one the two hexes along
 * its two hexsides as forward hexes and the next one round on each side as side hexes (A25.2311's drawing).
 *
 * Movement (A25.232, D14.31): 8 MF never increased (a wounded SMC 3), no Assault Move, Dash, Search, SMOKE, Column or
 * Double Time: HW Units move only by Impulse (`hw.step`), never as a stack of their own, so every other movement action is
 * refused them while the HW lasts (`move.cannotStart`). Each Impulse each HW Unit "must (if possible) do exactly one of"
 * (`hwOptions`): move to a Forward Location; to a Side Location containing an enemy unit; up or down in a building toward
 * the Ground Level and/or an enemy unit in that hex; beneath Wire (its own Exit dr, Q&A [Gen26.5; An91; An95w; An96] to
 * B26.4); above an Entrenchment counter; below one holding an enemy unit, or below one when lacking the MF to enter a new
 * Location. Forward and Side Locations are the Locations of those hexes ADJACENT to the unit's (A.8). The cost of an
 * Impulse is the most MF any unit spent; no unit spends MF it does not have (D14.31). A unit with one option takes it (the
 * interface makes the move, `hwChoice` names it), one with none spends its Impulses where it stands (A25.2322) and says why.
 * - Range (A25.2321): a unit entering a hex farther from the HW (alternate) Hex Grain than the one it left is marked
 *   (`hwRange`) and may not enter a hex farther again until a later Impulse takes it closer; the marker goes then, or as
 *   the MPh ends. Range is counted to the closest hex of the grain.
 * - No re-entry (A25.2322): never a Location left in a prior Impulse that MPh, nor one ADJACENT to such a Location (the EX:
 *   the 2-3-7 that left O2 may not enter O3).
 * - Enemy units (A25.233): "If a Forward Location enterable by a HW Unit is devoid of armed, friendly units and contains an
 *   armed, Known, non-Disrupted enemy unit, the HW Unit must move to that Location, or to another enterable Location that
 *   contains either a Known enemy unit or a pillbox occupied by such a unit": its options shrink to those (`forced`). Read
 *   live, so once any HW Unit enters such a Location the others are freed of it that Impulse (the EX's two 2-3-7). HW Units
 *   may enter enemy Locations (A4.14), a concealed one with no Detection (A12.15 EXC). "If a Location entered contains one
 *   enemy SMC only, Infantry OVR is automatic without a NTC and with normal MF cost, and the SMC cannot move to another
 *   Location" (`ovr.berserk`, `asl/infantryOvr.ts`). Disrupted and Unarmed enemy units there are dealt with as an entry into
 *   their Location always is (A19.12, A20.54): their surrender comes with the entry, in the Impulse.
 * - D14.32: First Fire only at the end of each Impulse, every Impulse's movers one stack: the step's own Defensive First Fire,
 *   mandatory TPBF, Residual FP (and a Fire Lane's) and a minefield's entry attack are held (`stepping`) and made at the
 *   Impulse's end, Location by Location, the DEFENDER free to take them in any order (`hw.window`), each Location charged the
 *   Impulse's MF (the EX: "because the Russian Impulse used two MF" the MMG may fire again). There, in A8.312's order: the
 *   minefield (Q&A [K33] to A12.33, D14.3 & E1.16), the Residual FP, the Fire Lanes (A9.222), the automatic OVR, the
 *   mandatory TPBF at every MMC that entered that Impulse "simultaneously" (the A25.23 EX; A8.312), then First Fire. A minefield
 *   left is attacked at once (the Q&A). A Fire Lane laid at one Location attacks "all other elements of that Impulse in its
 *   Location(s)", a DR each (A9.222; Q&A [K33]), the Locations whose window has passed too.
 * - Ending (A25.234): a unit stops being a HW Unit when eliminated, broken, out of MF at an Impulse's end, at an Impulse's
 *   start in a Location (or pillbox hex) with an armed Known enemy unit, or a Guard. The HW ends when none is left or none
 *   can act; the rest of the MPh goes on. A former HW Unit may use Advancing Fire and Advance, but not out of a Location
 *   holding a Known enemy unit while that CC lasts.
 * - Exemptions (A25.23): while a HW Unit, no Heat of Battle (`hobExempt`), PAATC or pin result [EXC: Minimum Move, a wounded
 *   SMC]: a PTC is not taken, and no LLTC (A10.2 EXC; the EX: "They need not take a LLTC"). For the rest of the Player Turn
 *   +1 Morale unless broken (with a Commissar's +1 too, never above 10, A.18) and Lax (A11.18).
 * - A leader using Impulse Movement affects only participants in his current Location (D14.3): leadership is per Location.
 * Not here: Panji, Crest status and collapsing huts (no such terrain), entering a pillbox (B30.4), Armored Assault (D9.31,
 * D14.33), a Banzai or Cavalry Wave on this rule (G1.5, A13.62), Chinese Human Wave (G18.5).
 */

export const HUMAN_WAVE = 'asl.humanWave';
export const HW_MF = 8;
export const HW_MF_WOUNDED = 3;
export const HW_TARGET_RANGE = 8;
export { HW_TAG, HW_RANGE_TAG, isHwActive, isHwUnit };

/** A HW Unit's one action of an Impulse (A25.232). */
export type HwOptionKind = 'forward' | 'side' | 'updown' | 'wire' | 'above' | 'below';
export interface HwOption {
  kind: HwOptionKind;
  /** The Location entered (its own for Wire and Entrenchment actions). */
  to: LocId;
  /** Its MF (a Wire Exit's is its dr: 1 shown). */
  cost: number;
  /** The Location holds an armed, Known enemy unit (A25.233). */
  enemy?: boolean;
  /** Entering it marks the unit with a Range counter (A25.2321). */
  range?: true;
}
/** What a HW Unit may do this Impulse: its options, whether A25.233 forced them, and why it has none. */
export interface HwChoice {
  options: HwOption[];
  forced: boolean;
  /** The one option left (the interface takes it, with a log line). */
  only: HwOption | null;
  /** Why it has none (it stays, A25.2322). */
  why: string | null;
  /** Forward and Side Locations it may not enter, each with its reason (for greying them on the map). */
  refused: Record<LocId, string>;
}

export interface HumanWaveState extends ImpulseState {
  leader: PieceId;
  target: LocId;
  grain: string;
  /** Names its First Fire windows: the Player Turn and the leader (he leads one Human Wave a MPh). */
  wave: string;
  /** This Impulse's entries into a new Location: unit → the hex it came from. */
  entered: Record<PieceId, HexId>;
  /** Units that had no option at their last Impulse (told once). */
  stays: PieceId[];
}

export type HumanWaveAction =
  | (Action & { type: 'hw.declare'; leader: PieceId; units: PieceId[]; target: LocId; grain: string })
  | (Action & { type: 'hw.step'; unit: PieceId; to: LocId; kind: HwOptionKind })
  | (Action & { type: 'hw.drop'; unit: PieceId; sw: PieceId })
  | (Action & { type: 'hw.window'; loc: LocId });

export const humanWaveState = (env: QueryEnv) => env.state.ext[HUMAN_WAVE] as HumanWaveState | undefined;
const map = (env: QueryEnv) => statics(env).map;
const setState = (ctx: Ctx, st: HumanWaveState | null) => ctx.emit('asl.humanWave.state', { state: st });

// ---------------------------------------------------------------- geometry: Hex Grains (A25.231, A25.2311)

/** The six hexside directions in clockwise order (N, NE, SE, S, SW, NW), as `cubeNeighbors` lists them. */
const DIRS: Cube[] = [
  { q: 0, r: -1, s: 1 },
  { q: 1, r: -1, s: 0 },
  { q: 1, r: 0, s: -1 },
  { q: 0, r: 1, s: -1 },
  { q: -1, r: 1, s: 0 },
  { q: -1, r: 0, s: 1 },
];
const mod6 = (k: number) => ((k % 6) + 6) % 6;
const add = (a: Cube, b: Cube, n = 1): Cube => ({ q: a.q + n * b.q, r: a.r + n * b.r, s: a.s + n * b.s });
const cubeDist = (a: Cube, b: Cube) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));

/**
 * A HW (alternate) Hex Grain, by id: `g<k>` the Hex Grain whose HW Direction is hexside direction k (0 N, 1 NE, 2 SE, 3 S,
 * 4 SW, 5 NW); `a<k><p>` the alternate Hex Grain along the hexspine between directions k and k+1, its hexes alternating
 * steps k and k+1, the step after the target being k (p = 0) or k+1 (p = 1).
 */
export interface HwGrain {
  id: string;
  alternate: boolean;
  k: number;
  phase: 0 | 1;
}
export function parseGrain(id: string): HwGrain | null {
  const m = /^(g)([0-5])$|^(a)([0-5])([01])$/.exec(id);
  if (!m) return null;
  if (m[1]) return { id, alternate: false, k: Number(m[2]), phase: 0 };
  return { id, alternate: true, k: Number(m[4]), phase: Number(m[5]) as 0 | 1 };
}
const ALL_GRAINS: HwGrain[] = [...[0, 1, 2, 3, 4, 5].map((k) => parseGrain(`g${k}`)!), ...[0, 1, 2, 3, 4, 5].flatMap((k) => [parseGrain(`a${k}0`)!, parseGrain(`a${k}1`)!])];

/** The step along a grain, and (alternate) the offset of its second line of hexes. */
function grainLines(g: HwGrain): { step: Cube; offsets: Cube[] } {
  if (!g.alternate) return { step: DIRS[g.k]!, offsets: [{ q: 0, r: 0, s: 0 }] };
  const a = DIRS[g.k]!;
  const b = DIRS[mod6(g.k + 1)]!;
  return { step: add(a, b), offsets: [{ q: 0, r: 0, s: 0 }, g.phase === 0 ? a : b] };
}

/** The range from `c` to the closest hex of the grain through `t` (A25.2321). Each line's range is convex along it. */
function grainRangeCube(t: Cube, g: HwGrain, c: Cube): number {
  const { step, offsets } = grainLines(g);
  let best = Infinity;
  for (const o of offsets) {
    const base = add(t, o);
    const f = (n: number) => cubeDist(add(base, step, n), c);
    let n = 0;
    let v = f(0);
    for (const dir of [1, -1]) {
      while (f(n + dir) < v) {
        n += dir;
        v = f(n);
      }
    }
    best = Math.min(best, v);
  }
  return best;
}

const cubeOf = (env: QueryEnv, hex: HexId): Cube | null => map(env).hex(hex)?.cube ?? null;
/** The map's hexes by cube (the map has no lookup of its own). */
const BY_CUBE = new WeakMap<object, Map<string, HexId>>();
function atCube(env: QueryEnv, c: Cube): HexId | undefined {
  const m = map(env);
  let idx = BY_CUBE.get(m);
  if (!idx) {
    idx = new Map();
    for (const h of m.hexes()) idx.set(`${h.cube.q},${h.cube.r}`, h.id);
    BY_CUBE.set(m, idx);
  }
  return idx.get(`${c.q},${c.r}`);
}

/** The range from `hex` to the HW (alternate) Hex Grain `grain` through the target's hex. */
export function hwGrainRange(env: QueryEnv, target: LocId, grain: string, hex: HexId): number {
  const g = parseGrain(grain);
  const t = cubeOf(env, hexOfLoc(target));
  const c = cubeOf(env, hex);
  return g && t && c ? grainRangeCube(t, g, c) : Infinity;
}

/** The map hexes of a grain through the target's hex, in the HW Direction (for drawing the HW Direction counters). */
export function hwGrainHexes(env: QueryEnv, target: LocId, grain: string): HexId[] {
  const g = parseGrain(grain);
  const t = cubeOf(env, hexOfLoc(target));
  if (!g || !t) return [];
  const { step, offsets } = grainLines(g);
  const out: HexId[] = [];
  for (let n = -60; n <= 60; n++)
    for (const o of offsets) {
      const h = atCube(env, add(add(t, o), step, n));
      if (h && !out.includes(h)) out.push(h);
    }
  return out;
}

/** The forward and side hexes of a HW Unit in `hex` (A25.2311; the A25.23 EX). */
export function hwForwardSide(env: QueryEnv, grain: string, hex: HexId): { forward: HexId[]; side: HexId[] } {
  const g = parseGrain(grain);
  const c = cubeOf(env, hex);
  if (!g || !c) return { forward: [], side: [] };
  const at = (k: number) => atCube(env, add(c, DIRS[mod6(k)]!));
  const ids = (ks: number[]) => ks.map(at).filter((h): h is HexId => !!h);
  return g.alternate ? { forward: ids([g.k, g.k + 1]), side: ids([g.k - 1, g.k + 2]) } : { forward: ids([g.k - 1, g.k, g.k + 1]), side: [] };
}

// ---------------------------------------------------------------- who and what

const isRussian = (env: QueryEnv, p: Piece) => defOf(env, p).nationality === 'ru';
const isLeaderPiece = (env: QueryEnv, p: Piece) => smc(env, p)?.kind === 'leader';
const isGuard = (env: QueryEnv, unit: PieceId) => Object.values(env.state.pieces).some((p) => p.loc.kind === 'guarded' && guardOf(env, p)?.id === unit);
const armed = (env: QueryEnv, p: Piece) => !isUnarmedDef(env, p);

/**
 * The enemy counters of `side`'s opponent in a Location that `side` sees: units and "?" stacks, real or Dummy (A25.23). In
 * a seat's own view a "?" stack, or a stack it may not inspect (A12.16), is one stand-in counter: it counts as the stack does.
 */
function enemySeenAt(env: QueryEnv, loc: LocId, side: SideId): Piece[] {
  const enemy = otherSide(env.state, side);
  return Object.values(env.state.pieces).filter(
    // A "?" counter is on the map for both sides (its identity is not, A12.1); a hidden one is not (A12.3).
    (p) =>
      p.side === enemy &&
      p.loc.kind === 'hex' &&
      locOf(env.state, p) === loc &&
      (((isCz(p) || p.defId === UNKNOWN_DEF_ID) && !isHidden(p)) || ((!!mmc(env, p) || !!smc(env, p) || (isVehicleDef(defOf(env, p)) && !isWreck(p))) && isVisibleTo(env, p, side))),
  );
}
const enemySeenInHex = (env: QueryEnv, hex: HexId, side: SideId) => Object.values(env.state.pieces).some((p) => p.loc.kind === 'hex' && p.loc.hex === hex && enemySeenAt(env, locOf(env.state, p)!, side).length > 0);
/** Every Location an enemy counter is seen in. */
function enemyLocations(env: QueryEnv, side: SideId): LocId[] {
  const enemy = otherSide(env.state, side);
  const out = new Set<LocId>();
  for (const p of Object.values(env.state.pieces)) if (p.side === enemy && p.loc.kind === 'hex') {
    const loc = locOf(env.state, p)!;
    if (!out.has(loc) && enemySeenAt(env, loc, side).length) out.add(loc);
  }
  return [...out].sort();
}
/** The Locations of `hex` a Human Wave of `side` may take as its target: those holding an enemy counter it sees (A25.23). */
export const hwTargetsIn = (env: QueryEnv, side: SideId, hex: HexId): LocId[] => enemyLocations(env, side).filter((l) => hexOfLoc(l) === hex);
/** Armed, Known, non-Disrupted enemy units in a Location (A25.233). */
const knownArmedEnemy = (env: QueryEnv, loc: LocId, side: SideId) => knownEnemyAt(env, loc, side).filter((p) => armed(env, p) && !isDisrupted(p));
/** The Location's armed friendly units (A25.233 "devoid of armed, friendly units"). */
const armedFriends = (env: QueryEnv, loc: LocId, side: SideId) => personnelAt(env, loc, side).filter((p) => armed(env, p));

/** Why a unit may not take part in a Human Wave now, or null (A25.23, A25.232). */
export function hwUnitIllegal(env: QueryEnv, side: SideId, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.side !== side) return 'Only your own units take part';
  if (!isRussian(env, p)) return `${p.id} is not Russian: only Russians make a Human Wave (ASLRB A25.23)`;
  if (!mmc(env, p) && !isLeaderPiece(env, p)) return `${p.id} is neither a MMC nor a leader (ASLRB A25.23)`;
  if (p.loc.kind !== 'hex') return `${p.id} is not on the map (a PRC may not take part, ASLRB A25.23)`;
  if (!isGoodOrder(env, p)) return `${p.id} is not in Good Order (ASLRB A25.23)`;
  if (isPinned(p) || isTi(p) || inMelee(env, locOf(env.state, p))) return `${p.id} is not free to move (ASLRB A25.23)`;
  if (p.tags[T.moved] !== undefined || isHwUnit(p)) return `${p.id} has already started its MPh (ASLRB A25.23)`;
  const halted = actionIllegal(env, [p.id]);
  if (halted) return halted;
  if (isGuard(env, p.id)) return `${p.id} is a Guard (ASLRB A25.23)`;
  const loc = locOf(env.state, p)!;
  if (enemySeenInHex(env, p.loc.hex, side)) return `An enemy unit is in the same hex as ${p.id} (ASLRB A25.23)`;
  const adj = adjacentLocs(env, loc).find((l) => enemySeenAt(env, l, side).length > 0);
  if (adj) return `An enemy unit is ADJACENT to ${p.id} (in ${adj}) (ASLRB A25.23)`;
  if (ppCarried(env, p.id) > env.query('unit.ipc', { unit: p.id }, 0)) return `${p.id} carries more than its IPC: drop a SW first (ASLRB A25.232)`;
  return null;
}

/** Whether the Locations of `units` form one contiguous chain of ADJACENT Locations (A25.23). */
function chainedLocs(env: QueryEnv, locs: LocId[]): boolean {
  if (locs.length <= 1) return true;
  const seen = new Set<LocId>([locs[0]!]);
  const queue = [locs[0]!];
  while (queue.length) {
    const l = queue.shift()!;
    for (const n of adjacentLocs(env, l)) if (locs.includes(n) && !seen.has(n)) (seen.add(n), queue.push(n));
  }
  return seen.size === locs.length;
}

/** The units of the chain with a LOS to the target within eight hexes (A25.23, A25.231). */
function sighting(env: QueryEnv, units: Piece[], target: LocId): Piece[] {
  return units.filter((p) => map(env).distance(p.loc.kind === 'hex' ? p.loc.hex : '', hexOfLoc(target)) <= HW_TARGET_RANGE && firerLos(env, locOf(env.state, p)!, { target }).clear);
}

/**
 * The HW (alternate) Hex Grains the ATTACKER may choose (A25.231): through the target's hex, of least range to a unit of
 * the chain that sees the target within eight hexes, each oriented toward and beyond the target from such a unit at that
 * range (both ways for one level with the target across the grain).
 */
export function hwGrains(env: QueryEnv, units: PieceId[], target: LocId): string[] {
  const t = cubeOf(env, hexOfLoc(target));
  if (!t) return [];
  const seers = sighting(env, units.map((u) => env.state.pieces[u]).filter((p): p is Piece => !!p && p.loc.kind === 'hex'), target);
  if (!seers.length) return [];
  const cubes = seers.map((p) => cubeOf(env, (p.loc as { hex: HexId }).hex)!);
  const ranges = ALL_GRAINS.map((g) => Math.min(...cubes.map((c) => grainRangeCube(t, g, c))));
  const best = Math.min(...ranges);
  const tp = hexPixel(t);
  return ALL_GRAINS.filter((g, i) => {
    if (ranges[i] !== best) return false;
    const { step } = grainLines(g);
    const sp = hexPixel(add(t, step));
    const fx = sp.x - tp.x;
    const fy = sp.y - tp.y;
    // Toward and beyond the target: the unit fixing the range lies behind it along the grain.
    return cubes.some((c) => {
      if (grainRangeCube(t, g, c) !== best) return false;
      const up = hexPixel(c);
      return (up.x - tp.x) * fx + (up.y - tp.y) * fy <= 1e-6;
    });
  }).map((g) => g.id);
}

export interface HwDeclaration {
  leader: PieceId;
  units: PieceId[];
  target: LocId;
  grain: string;
}

/**
 * Why a Human Wave may not be declared so, or null (A25.23, A25.231). `grain` may be left out ('') to check all but the
 * grain (an interface drawing one up); `skipLos` leaves out the LOS, checked when it is declared (Q&A [K33] to A25.23 & G1.5).
 */
export function hwDeclareIllegal(env: QueryEnv, side: SideId, a: HwDeclaration, opts: { skipLos?: boolean } = {}): string | null {
  if (env.state.phase !== 'MPh') return 'A Human Wave is declared in the Movement Phase (ASLRB A25.23)';
  if (env.state.attacker !== side) return 'Only the ATTACKER declares a Human Wave (ASLRB A25.23)';
  if (humanWaveState(env)) return 'A Human Wave is already under way';
  if (moveState(env)) return 'Finish moving the current stack first';
  const ps = a.units.map((u) => env.state.pieces[u]);
  if (ps.some((p) => !p) || new Set(a.units).size !== a.units.length) return 'Unknown or repeated units';
  for (const p of ps) {
    const why = hwUnitIllegal(env, side, p!.id);
    if (why) return why;
  }
  const l = env.state.pieces[a.leader];
  if (!l || !a.units.includes(a.leader) || !isLeaderPiece(env, l)) return 'A leader of the chain declares the Human Wave (ASLRB A25.23)';
  const units = ps as Piece[];
  const hexes = [...new Set(units.map((p) => (p.loc as { hex: HexId }).hex))].sort();
  if (hexes.length < 3) return `A Human Wave chain is three or more hexes; this one is ${hexes.length} (ASLRB A25.23)`;
  const empty = hexes.find((h) => !units.some((p) => (p.loc as { hex: HexId }).hex === h && !!mmc(env, p)));
  if (empty) return `Each hex of the chain has a participating MMC; ${empty} has none (ASLRB A25.23)`;
  const mmcs = units.filter((p) => !!mmc(env, p)).length;
  if (mmcs < 2 * hexes.length) return `${mmcs} MMC in ${hexes.length} hexes: an average of at least two MMC per hex is needed (ASLRB A25.23)`;
  if (!chainedLocs(env, [...new Set(units.map((p) => locOf(env.state, p)!))])) return 'The participating units must form one chain of ADJACENT Locations (ASLRB A25.23)';
  if (!map(env).hex(hexOfLoc(a.target)) || !enemySeenAt(env, a.target, side).length) return 'The target is a Location holding an enemy unit (ASLRB A25.23)';
  const near = units.filter((p) => map(env).distance((p.loc as { hex: HexId }).hex, hexOfLoc(a.target)) <= HW_TARGET_RANGE);
  if (!near.length) return `No unit of the chain is within ${HW_TARGET_RANGE} hexes of the target (ASLRB A25.23)`;
  if (opts.skipLos) return a.grain && !parseGrain(a.grain) ? 'No such Hex Grain' : null;
  if (!sighting(env, near, a.target).length) return `No unit of the chain has a LOS to the target within ${HW_TARGET_RANGE} hexes (ASLRB A25.23)`;
  if (!a.grain) return null;
  if (!hwGrains(env, a.units, a.target).includes(a.grain))
    return 'That is not a Hex Grain (or alternate Hex Grain) through the target as close as possible to a unit of the chain that sees it, oriented toward and beyond the target (ASLRB A25.231)';
  return null;
}

/**
 * The canonical declarations a side may make now (for `legal()` and the computer opponent): for each Russian leader able to
 * take part, the chain of every unit able to take part in the hexes connected to his (the first leader of a chain only),
 * toward each enemy Location in sight within eight hexes, with each grain.
 */
export function hwCandidates(env: QueryEnv, side: SideId): HwDeclaration[] {
  if (env.state.phase !== 'MPh' || env.state.attacker !== side || humanWaveState(env) || moveState(env)) return [];
  const able = Object.values(env.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && isRussian(env, p) && (mmc(env, p) || isLeaderPiece(env, p)) && !hwUnitIllegal(env, side, p.id)).sort(byId);
  const leaders = able.filter((p) => isLeaderPiece(env, p));
  if (!leaders.length) return [];
  const byHex = new Map<HexId, Piece[]>();
  for (const p of able) byHex.set((p.loc as { hex: HexId }).hex, [...(byHex.get((p.loc as { hex: HexId }).hex) ?? []), p]);
  const out: HwDeclaration[] = [];
  const done = new Set<string>();
  const targets = enemyLocations(env, side);
  for (const l of leaders) {
    const start = (l.loc as { hex: HexId }).hex;
    const seen = new Set<HexId>([start]);
    const queue = [start];
    while (queue.length) {
      const h = queue.shift()!;
      for (const n of map(env).neighbors(h)) if (byHex.has(n) && !seen.has(n)) (seen.add(n), queue.push(n));
    }
    const units = [...seen].flatMap((h) => byHex.get(h)!).map((p) => p.id).sort();
    const key = units.join(',');
    if (done.has(key)) continue;
    done.add(key);
    for (const target of targets) {
      if (hwDeclareIllegal(env, side, { leader: l.id, units, target, grain: '' })) continue;
      for (const grain of hwGrains(env, units, target)) out.push({ leader: l.id, units, target, grain });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the Impulses

const locOfUnit = (env: QueryEnv, unit: PieceId): LocId | undefined => {
  const p = env.state.pieces[unit];
  return p && p.loc.kind === 'hex' ? locOf(env.state, p)! : undefined;
};

/** A one-unit MoveState for a HW Unit where it stands (its Location's level, beneath an entrenchment or not). */
function unitMove(env: QueryEnv, st: HumanWaveState, unit: PieceId, patch: Partial<MoveState> = {}): MoveState {
  const p = pieceOf(env, unit);
  const loc = locOf(env.state, p)!;
  const { level, sub } = parseLoc(loc);
  return impulseUnitMove(st, unit, hexOfLoc(loc), { ...(level ? { level } : {}), ...(sub ? { sub } : {}), ...(isEntrenched(p) ? { ent: true as const } : {}), ...patch });
}

const remainingMf = (st: HumanWaveState, unit: PieceId) => (st.allowance[unit] ?? 0) - (st.spent[unit] ?? 0);

/** Why a HW Unit may not enter `to` this Impulse (A25.2321, A25.2322, the movement rules), or null; `cost` its MF. */
function entryRefusal(env: QueryEnv, st: HumanWaveState, unit: PieceId, to: LocId): { why: string | null; cost: number } {
  const p = pieceOf(env, unit);
  const here = locOf(env.state, p)!;
  for (const was of st.left[unit] ?? []) {
    if (was === to) return { why: `${unit} left ${to} earlier this MPh (ASLRB A25.2322)`, cost: 0 };
    if (adjacentLocs(env, was).includes(to)) return { why: `${to} is ADJACENT to ${was}, which ${unit} left earlier this MPh (ASLRB A25.2322)`, cost: 0 };
  }
  if (p.tags[HW_RANGE_TAG] === true && hexOfLoc(to) !== hexOfLoc(here) && hwGrainRange(env, st.target, st.grain, hexOfLoc(to)) > hwGrainRange(env, st.target, st.grain, hexOfLoc(here)))
    return { why: `${unit} is marked with a Range counter: it may not enter a hex farther from the HW Hex Grain (ASLRB A25.2321)`, cost: 0 };
  const ms = unitMove(env, st, unit);
  const refusal = moveInternals.stepRefusal(env, ms, to);
  if (refusal) return { why: refusal, cost: 0 };
  const cost = env.query('move.stepCost', { ms, to }, 1);
  if (cost > remainingMf(st, unit)) return { why: `${to} costs ${cost} MF and ${unit} has ${remainingMf(st, unit)} left (ASLRB A25.232, D14.31)`, cost };
  return { why: null, cost };
}

/** The options of a HW Unit this Impulse with what forces them (A25.232, A25.233), or why it has none. */
export function hwChoice(env: QueryEnv, unit: PieceId): HwChoice {
  const none = (why: string): HwChoice => ({ options: [], forced: false, only: null, why, refused: {} });
  const st = humanWaveState(env);
  const p = env.state.pieces[unit];
  if (!st || !p || !st.units.includes(unit)) return none(`${unit} is not a HW Unit`);
  if (st.moved.includes(unit)) return none(`${unit} has acted this Impulse`);
  if (p.loc.kind !== 'hex') return none(`${unit} is not on the map`);
  const side = st.side;
  const here = locOf(env.state, p)!;
  const hex = p.loc.hex;
  const left = remainingMf(st, unit);
  if (left <= 0) return none(`${unit} has no MF left`);
  // On top of Wire, the only way on is beneath it (B26.4): its own Exit dr.
  if (onWire(p) && wireKnownTo(env, hex, side)) return { options: [{ kind: 'wire', to: here, cost: 1 }], forced: false, only: { kind: 'wire', to: here, cost: 1 }, why: null, refused: {} };
  const ent = entrenchmentKnownTo(env, hex, side);
  // Beneath an entrenchment: out of it first (an Impulse's one MF expenditure, D14.31 EX "exiting a Foxhole").
  if (isEntrenched(p)) {
    const mf = entrenchmentMf(env, hex, side);
    if (mf > left) return none(`${unit} lacks the ${mf} MF to leave the entrenchment (ASLRB B27.4)`);
    const o: HwOption = { kind: 'above', to: here, cost: mf };
    return { options: [o], forced: false, only: o, why: null, refused: {} };
  }
  const { forward, side: sideHexes } = hwForwardSide(env, st.grain, hex);
  const rangeHere = hwGrainRange(env, st.target, st.grain, hex);
  const enemyHere = (l: LocId) => enemySeenAt(env, l, side).length > 0;
  const options: HwOption[] = [];
  const refused: Record<LocId, string> = {};
  for (const to of adjacentLocs(env, here).sort()) {
    const toHex = hexOfLoc(to);
    let kind: HwOptionKind | null = null;
    if (forward.includes(toHex)) kind = 'forward';
    else if (sideHexes.includes(toHex) && enemyHere(to)) kind = 'side';
    else if (toHex === hex) {
      // Up or down "while moving closer to the Ground Level and/or an enemy unit in that hex".
      const lv = parseLoc(to).level;
      const now = parseLoc(here).level;
      const enemyLevels = env.query('hex.locations', { hex }, [hex]).filter((l) => enemySeenAt(env, l, side).length > 0).map((l) => parseLoc(l).level);
      if (Math.abs(lv) < Math.abs(now) || enemyLevels.some((e) => Math.abs(lv - e) < Math.abs(now - e))) kind = 'updown';
    }
    if (!kind) continue;
    const r = entryRefusal(env, st, unit, to);
    if (r.why) {
      refused[to] = r.why;
      continue;
    }
    const range = toHex !== hex && hwGrainRange(env, st.target, st.grain, toHex) > rangeHere;
    options.push({ kind, to, cost: r.cost, ...(knownArmedEnemy(env, to, side).length ? { enemy: true } : {}), ...(range ? { range: true as const } : {}) });
  }
  // Below an Entrenchment holding an enemy unit, or when lacking the MF to enter a new Location (A25.232).
  if (ent && parseLoc(here).level === 0 && !parseLoc(here).sub) {
    const mf = entrenchmentMf(env, hex, side);
    const enemyBeneath = Object.values(env.state.pieces).some((q) => q.side !== side && q.loc.kind === 'hex' && locOf(env.state, q) === here && isEntrenched(q) && isVisibleTo(env, q, side));
    if (mf <= left && (enemyBeneath || (options.length === 0 && Object.values(refused).some((r) => / MF and /.test(r))))) options.push({ kind: 'below', to: here, cost: mf });
  }
  // A25.233: a Forward Location devoid of armed friendly units with an armed, Known, non-Disrupted enemy unit must be
  // entered, or another enterable Location with a Known enemy unit.
  const must = options.some((o) => o.kind === 'forward' && knownArmedEnemy(env, o.to, side).length > 0 && armedFriends(env, o.to, side).length === 0);
  const kept = must ? options.filter((o) => (o.kind === 'forward' || o.kind === 'side' || o.kind === 'updown') && knownEnemyAt(env, o.to, side).length > 0) : options;
  const reasons = Object.values(refused);
  if (!kept.length) {
    const why = reasons.length ? `no Forward Location it may enter: ${[...new Set(reasons)].join('; ')}` : 'no Forward Location to enter (ASLRB A25.2311, A25.2322)';
    return { options: [], forced: false, only: null, why: `${unit} stays in ${here}: ${why}`, refused };
  }
  return { options: kept, forced: must, only: kept.length === 1 ? kept[0]! : null, why: null, refused };
}

export const hwOptions = (env: QueryEnv, unit: PieceId): HwOption[] => hwChoice(env, unit).options;

/** Why a HW Unit may not take that action now, or null. */
export function hwStepIllegal(env: QueryEnv, a: { unit: PieceId; to: LocId; kind: HwOptionKind }): string | null {
  const st = humanWaveState(env);
  if (!st) return 'No Human Wave is under way';
  if (st.dff) return 'The DEFENDER is firing at the end of the Impulse';
  if (st.stepping) return 'A step is being made';
  const c = hwChoice(env, a.unit);
  if (c.options.some((o) => o.to === a.to && o.kind === a.kind)) return null;
  if (c.refused[a.to]) return c.refused[a.to]!;
  if (c.why) return c.why;
  if (c.forced) return `${a.unit} must enter a Location holding a Known enemy unit: ${c.options.map((o) => o.to).join(', ')} (ASLRB A25.233)`;
  return `${a.unit} may not do that this Impulse: ${c.options.map((o) => `${o.kind} ${o.to}`).join(', ')} (ASLRB A25.232)`;
}

/** The HW Units still to act this Impulse. */
export function hwPending(env: QueryEnv): PieceId[] {
  const st = humanWaveState(env);
  if (!st || st.dff || st.stepping) return [];
  return st.units.filter((u) => !st.moved.includes(u) && hwOptions(env, u).length > 0);
}

/** The HW Locations whose Impulse-end First Fire window is still to come, while one is open (D14.32). */
export function hwWindowsPending(env: QueryEnv): LocId[] {
  return impulseWindowsPending(env, DRIVER, (ms) => moveLoc(ms) ?? undefined);
}

/**
 * A HW Location whose Impulse-end window opens with a mandatory TPBF (A8.312): HW MMC entered it this Impulse and a
 * DEFENDER unit there is obliged to fire. A window the DEFENDER has already left has had its TPBF.
 */
export function hwTpbfDue(env: QueryEnv, loc: LocId): boolean {
  const st = humanWaveState(env);
  if (!st || st.dffFired?.[loc]) return false;
  const ms = hwWindowState(env, loc);
  return !!ms && mandatoryTpbfDue(env, ms);
}

/**
 * A HW Location where a mandatory TPBF could be due by what the ATTACKER sees (A8.312, A12.1): a HW Unit entered it this
 * Impulse, a HW MMC is there, and a DEFENDER counter is on the map there, a "?" real or Dummy included (a hidden unit is
 * not, A12.3). Every Location `hwTpbfDue` names is one of these.
 */
export function hwTpbfPossible(env: QueryEnv, loc: LocId): boolean {
  const st = humanWaveState(env);
  if (!st || st.dffFired?.[loc]) return false;
  const here = st.units.filter((u) => locOfUnit(env, u) === loc);
  if (!here.some((u) => st.entered[u] !== undefined) || !here.some((u) => !!mmc(env, pieceOf(env, u)))) return false;
  const enemy = otherSide(env.state, st.side);
  return Object.values(env.state.pieces).some(
    (p) => p.side === enemy && p.loc.kind === 'hex' && locOf(env.state, p) === loc && !isHidden(p) && (isCz(p) || p.defId === UNKNOWN_DEF_ID || !!mmc(env, p) || !!smc(env, p)),
  );
}

/** Why the DEFENDER may not turn to `loc`'s Impulse-end window now (D14.32, A8.312), or null. */
export function hwWindowIllegal(env: QueryEnv, loc: LocId): string | null {
  if (!humanWaveState(env)?.dff) return 'No Human Wave Impulse is over';
  const ms = moveState(env);
  if (ms && moveLoc(ms) === loc) return 'That Location is the one being fired at';
  const pending = hwWindowsPending(env);
  if (!pending.includes(loc)) return 'No HW Unit there is still to be fired at this Impulse';
  // A mandatory TPBF is "immediately" after the entry: before any attack at the Impulse's units in another Location
  // (A8.312; Q&A [An93b; An96]).
  const tpbf = hwTpbfDue(env, loc) ? undefined : pending.find((l) => hwTpbfDue(env, l));
  if (tpbf) return `The mandatory TPBF at ${tpbf} comes first: it is made before any attack at the Impulse's units in another Location (ASLRB A8.312)`;
  return null;
}
const windowIllegal = hwWindowIllegal;

/**
 * The halted stack a HW Location's Impulse-end First Fire window shows the DEFENDER (D14.31, D14.32): its HW Units, each
 * charged the Impulse's MF; those that entered it that Impulse its entry (mandatory TPBF, A8.312; the automatic OVR of a
 * lone SMC, A25.233), with what already fired there if the DEFENDER left its window for another.
 */
export function hwWindowState(env: QueryEnv, loc: LocId): MoveState | null {
  const st = humanWaveState(env);
  if (!st) return null;
  const units = st.units.filter((u) => locOfUnit(env, u) === loc);
  if (!units.length) return null;
  const mf = Math.max(1, ...st.units.filter((u) => env.state.pieces[u]?.loc.kind === 'hex').map((u) => (st.spent[u] ?? 0) - (st.startSpent[u] ?? 0)));
  const hex = hexOfLoc(loc);
  const entrants = units.filter((u) => st.entered[u] !== undefined);
  const lone = entrants.some((u) => !!mmc(env, pieceOf(env, u))) ? ovrTarget(env, loc) : null;
  const ms = impulseUnitMove(st, units[0]!, hex);
  const { level, sub } = parseLoc(loc);
  return {
    ...ms,
    ...(level ? { level } : {}),
    ...(sub ? { sub } : {}),
    units,
    started: units,
    allowance: Object.fromEntries(units.map((u) => [u, st.allowance[u] ?? 0])),
    spent: Object.fromEntries(units.map((u) => [u, st.spent[u] ?? 0])),
    ...(st.dffFired?.[loc] ? { firedHere: st.dffFired[loc] } : {}),
    mfHere: mf,
    hexesEntered: 1,
    halted: true,
    ending: true,
    ...(entrants.length ? { trail: [{ hex, mp: mf }] } : {}),
    ...(lone ? { ovr: { loc, smc: lone.id, units: [...entrants].sort(), phase: 'evade' as const } } : {}),
    stack: `hw${st.wave}.${st.impulse}.${loc}`,
  };
}

/**
 * At an Impulse's end, the hex the HW Units of a window's stack all came from, when every one of them entered its Location
 * this Impulse across one hexside: a Snap Shot is traced to that hexside (A8.15; D14.32 only holds First Fire to the
 * Impulse's end). Null when they came through different hexsides or did not leave their hex.
 */
export function hwWindowFrom(env: QueryEnv, units: PieceId[], hex: HexId): HexId | null {
  const st = humanWaveState(env);
  if (!st?.dff || !units.length) return null;
  const froms = new Set(units.map((u) => st.entered[u]));
  const from = froms.size === 1 ? [...froms][0] : undefined;
  return from && from !== hex ? from : null;
}

/** The Human Wave on the shared Impulse machinery (`common/impulse.ts`): its windows are per Location. */
const DRIVER: ImpulseDriver<HumanWaveState> = {
  get: (env) => humanWaveState(env),
  set: (ctx, st) => setState(ctx, st),
  where: (env, unit) => locOfUnit(env, unit),
  windowState: (env, loc) => hwWindowState(env, loc),
  // In A8.312's order: the minefield entered, then (the movement machinery's own) Residual FP, the Fire Lanes, the OVR,
  // the mandatory TPBF and First Fire.
  openWindow(ctx) {
    const st = humanWaveState(ctx)!;
    const ms = moveState(ctx)!;
    const loc = moveLoc(ms)!;
    // What hid in the Location entered is revealed now (A12.15; Q&A [K33] to A12.33, D14.3 & E1.16).
    if (ms.units.some((u) => st.entered[u] !== undefined)) {
      const hidden = [...hiddenGunsAt(ctx, hexOfLoc(loc), st.side), ...hiddenUnitsAt(ctx, hexOfLoc(loc), st.side)].filter((p) => locOf(ctx.state, p) === loc);
      if (hidden.length) revealHex(ctx, hexOfLoc(loc), st.side, 'entered', loc);
    }
    if (loc === hexOfLoc(loc)) heldMineEntry(ctx, hexOfLoc(loc), ms.units.filter((u) => st.entered[u] !== undefined).map((u) => ({ unit: u, from: st.entered[u]! })));
    if (!moveState(ctx)) {
      moveInternals.reAskMover(ctx);
      return;
    }
    moveInternals.afterMfExpenditure(ctx);
  },
  impulseEnded: (ctx, st, mf) => ctx.emit('asl.humanWave.impulseEnded', { impulse: st.impulse, mf, units: st.units }),
  next: (ctx) => startImpulse(ctx),
};

/** Prune the HW (A25.234), then open the next Impulse, or end the HW. */
function startImpulse(ctx: Ctx) {
  const st = humanWaveState(ctx);
  if (!st) return;
  const allowance = { ...st.allowance };
  const spent = { ...st.spent };
  for (const u of st.units) {
    const p = ctx.state.pieces[u];
    if (!p || p.loc.kind !== 'hex' || !smc(ctx, p) || wounds(p) === 0) continue;
    // A wounded SMC has 3 MF (A17.2) without restricting the others; one that had enough for its action but not the
    // Impulse's MF spent the rest of its MF on it as a Minimum Move: pinned and CX (A25.232, A4.134).
    if ((allowance[u] ?? 0) > HW_MF_WOUNDED) allowance[u] = HW_MF_WOUNDED;
    if ((spent[u] ?? 0) > allowance[u]!) {
      if (st.moved.includes(u) && (st.startSpent[u] ?? 0) < allowance[u]!) {
        setTags(ctx, u, { [T.pinned]: true, [T.pinnedThisTurn]: true, [T.cx]: true });
        ctx.emit('asl.humanWave.minimumMove', { unit: u });
      }
      spent[u] = allowance[u]!;
    }
  }
  const keep: PieceId[] = [];
  for (const u of st.units) {
    const p = ctx.state.pieces[u];
    const loc = p && p.loc.kind === 'hex' ? locOf(ctx.state, p)! : null;
    const pbEnemy = loc && knownArmedPillbox(ctx, hexOfLoc(loc), st.side);
    const why = !p || !loc
      ? 'eliminated'
      : isBroken(p)
        ? 'broken'
        : (spent[u] ?? 0) >= (allowance[u] ?? 0)
          ? 'out of MF'
          : isPinned(p)
            ? 'pinned'
            : knownEnemyAt(ctx, loc, st.side).some((e) => armed(ctx, e)) || pbEnemy
              ? 'in a Location with an armed, Known enemy unit'
              : isGuard(ctx, u)
                ? 'a Guard'
                : null;
    if (why) {
      ctx.emit('asl.humanWave.out', { unit: u, why });
      if (p && p.loc.kind === 'hex') setTags(ctx, u, { [HW_TAG]: 'ended', [T.moved]: true });
      continue;
    }
    keep.push(u);
  }
  const next: HumanWaveState = { ...st, allowance, spent, units: keep, impulse: st.impulse + 1, moved: [], startSpent: Object.fromEntries(keep.map((u) => [u, spent[u] ?? 0])), dff: undefined, stepping: false, entered: {} };
  setState(ctx, next);
  const choices = keep.map((u) => [u, hwChoice(ctx, u)] as const);
  if (!choices.some(([, c]) => c.options.length > 0)) {
    endWave(ctx, keep.length ? 'no HW Unit can enter a new Location' : 'no HW Unit is left');
    return;
  }
  // A unit with no option spends this Impulse where it is (A25.2322).
  const stuck = choices.filter(([, c]) => c.options.length === 0);
  for (const [u, c] of stuck) if (!st.stays.includes(u)) ctx.emit('asl.humanWave.stays', { unit: u, why: c.why ?? '' });
  setState(ctx, { ...next, moved: stuck.map(([u]) => u), stays: stuck.map(([u]) => u) });
  ctx.emit('asl.humanWave.impulse', { impulse: next.impulse, units: keep });
  impulseReAsk(ctx);
}

/** An armed, Known enemy unit in a pillbox of the hex (A25.234 "or in a hex with a pillbox"). */
const knownArmedPillbox = (env: QueryEnv, hex: HexId, side: SideId) => knownEnemyAt(env, locId(hex, 0, 'pb'), side).some((e) => armed(env, e));

/** After a unit's action: the next unit, or the Impulse is over. */
function afterUnitAction(ctx: Ctx) {
  const st = humanWaveState(ctx);
  if (!st) return;
  const pending = st.units.filter((u) => !st.moved.includes(u) && hwOptions(ctx, u).length > 0);
  if (pending.length) {
    impulseReAsk(ctx);
    return;
  }
  // Units whose options went with the others' moves spend this Impulse where they are.
  const late = st.units.filter((u) => !st.moved.includes(u));
  if (late.length) setState(ctx, { ...st, moved: [...st.moved, ...late] });
  const places = [...new Set(st.units.map((u) => locOfUnit(ctx, u)).filter((l): l is LocId => !!l))].sort();
  // A mandatory TPBF comes "immediately", before any attack at the Impulse's units in another Location (A8.312; Q&A
  // [An93b; An96]): those Locations' windows open first. The rest follow in any order the DEFENDER picks (D14.32).
  // Whether a TPBF is due rests on what the "?" hides (A12.1), so every Location where one could be due by what the
  // ATTACKER sees comes before the others: a Dummy's Location opens where a real unit's would, and only the TPBF shows
  // which it was.
  const rank = (l: LocId) => (hwTpbfDue(ctx, l) ? 0 : hwTpbfPossible(ctx, l) ? 1 : 2);
  const ranks = new Map(places.map((l) => [l, rank(l)] as const));
  impulseEnd(ctx, DRIVER, [0, 1, 2].flatMap((r) => places.filter((l) => ranks.get(l) === r)));
}

function endWave(ctx: Ctx, why: string) {
  const st = humanWaveState(ctx);
  if (!st) return;
  for (const u of st.units) {
    const p = ctx.state.pieces[u];
    if (p && p.loc.kind === 'hex') setTags(ctx, u, { [HW_TAG]: 'ended', [T.moved]: true });
  }
  ctx.emit('asl.humanWave.ended', { side: st.side, why });
  setState(ctx, null);
  if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });
  impulseReAsk(ctx);
}

/** One unit's action of the Impulse. */
function act(ctx: Ctx, a: { unit: PieceId; to: LocId; kind: HwOptionKind }) {
  const st = humanWaveState(ctx)!;
  const c = hwChoice(ctx, a.unit);
  const opt = c.options.find((o) => o.to === a.to && o.kind === a.kind)!;
  const p = pieceOf(ctx, a.unit);
  const from = locOf(ctx.state, p)!;
  const fromHex = hexOfLoc(from);
  const announce = () => ctx.emit('asl.humanWave.step', { unit: a.unit, from, to: a.to, kind: a.kind, impulse: st.impulse, cost: opt.cost, ...(c.only ? { only: true } : {}), ...(c.forced ? { forced: true } : {}) });
  if (a.kind === 'wire' || a.kind === 'above' || a.kind === 'below') {
    // In place: its Wire Exit dr (B26.4) or its entrenchment MF (B27.4), on the movement machinery, First Fire held.
    setState(ctx, { ...st, stepping: true, moved: [...st.moved, a.unit] });
    ctx.emit('sk1.move.state', { state: unitMove(ctx, st, a.unit, { hexesEntered: Math.max(1, st.left[a.unit]?.length ?? 0) }) });
    announce();
    if (a.kind === 'wire') wireExit(ctx);
    else entrenchmentMove(ctx, a.kind === 'below');
    const after = moveState(ctx);
    const cur = humanWaveState(ctx)!;
    setState(ctx, { ...cur, stepping: false, spent: { ...cur.spent, [a.unit]: after?.spent[a.unit] ?? (cur.spent[a.unit] ?? 0) + opt.cost } });
  } else {
    const before = hwGrainRange(ctx, st.target, st.grain, fromHex);
    impulseEnter(ctx, DRIVER, a.unit, from, unitMove(ctx, st, a.unit), a.to, opt.cost, announce);
    const now = ctx.state.pieces[a.unit];
    if (now && now.loc.kind === 'hex' && locOf(ctx.state, now) === a.to) {
      const cur = humanWaveState(ctx)!;
      setState(ctx, { ...cur, entered: { ...cur.entered, [a.unit]: fromHex } });
      // The Range counter (A25.2321): on when the range to the grain grows, off when it shrinks.
      const after = hwGrainRange(ctx, st.target, st.grain, now.loc.hex);
      if (after > before && now.tags[HW_RANGE_TAG] === undefined) setTags(ctx, a.unit, { [HW_RANGE_TAG]: true });
      else if (after < before && now.tags[HW_RANGE_TAG] !== undefined) setTags(ctx, a.unit, { [HW_RANGE_TAG]: null });
    }
  }
  if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });
  afterUnitAction(ctx);
}

/** The HW Units of a moving stack (the one-unit move of a step), every one of them a HW Unit. */
const hwStack = (env: QueryEnv, ms: MoveState) => ms.units.length > 0 && ms.units.every((u) => isHwActive(env.state.pieces[u]));

/** Locations of HW Units of this Impulse a newly laid Fire Lane reaches whose windows have passed (A9.222). */
function laneLateLocations(env: QueryEnv, locs: LocId[]): LocId[] {
  const st = humanWaveState(env);
  const ms = moveState(env);
  if (!st?.dff || !ms) return [];
  const here = moveLoc(ms);
  return locs.filter((l) => l !== here && !st.dff!.includes(l) && st.units.some((u) => locOfUnit(env, u) === l));
}

export const aslHumanWaveModule: RuleModule = {
  id: HUMAN_WAVE,
  ref: 'ASLRB A25.23–A25.234, D14.3–D14.32',
  summary: 'The Russian Human Wave: a declared chain moves by Impulses along a Hex Grain, First Fire and TPBF at each Impulse’s end; exempt from pins, PAATC and Heat of Battle, +1 Morale and Lax for the Player Turn.',
  requires: ['sk1.movement', 'sk1.fire', 'asl.tpbf', 'asl.infantryOvr', 'asl.mines', 'asl.wire', 'asl.entrenchments', 'asl.fireLanes'],
  install(r) {
    r.event<{ state: HumanWaveState | null }>({
      type: 'asl.humanWave.state',
      apply(d, p) {
        if (p.state) d.ext[HUMAN_WAVE] = p.state;
        else delete d.ext[HUMAN_WAVE];
      },
    });
    r.event<{ side: SideId; leader: PieceId; units: PieceId[]; target: LocId; grain: string; hexes: HexId[] }>({ type: 'asl.humanWave.declared', apply() {} });
    r.event<{ impulse: number; units: PieceId[] }>({ type: 'asl.humanWave.impulse', apply() {} });
    r.event<{ impulse: number; mf: number; units: PieceId[] }>({ type: 'asl.humanWave.impulseEnded', apply() {} });
    r.event<{ unit: PieceId; from: LocId; to: LocId; kind: HwOptionKind; impulse: number; cost: number; only?: true; forced?: true }>({ type: 'asl.humanWave.step', apply() {} });
    r.event<{ unit: PieceId; why: string }>({ type: 'asl.humanWave.stays', apply() {} });
    r.event<{ unit: PieceId; why: string }>({ type: 'asl.humanWave.out', apply() {} });
    r.event<{ unit: PieceId }>({ type: 'asl.humanWave.minimumMove', apply() {} });
    r.event<{ unit: PieceId; reason: string }>({ type: 'asl.humanWave.ptcExempt', apply() {} });
    r.event<{ side: SideId; why: string }>({ type: 'asl.humanWave.ended', apply() {} });

    // ---------------------------------------------------------------- while a Human Wave is under way
    r.contribute({ id: 'asl.humanWave.no-other-move', query: 'move.cannotStart', ref: 'ASLRB A25.232', apply: (v, _c, env) => v ?? (humanWaveState(env) ? 'A Human Wave is under way: its units move by Impulse; finish it first (ASLRB A25.232)' : null) });
    r.contribute({ id: 'asl.humanWave.no-end', query: 'phase.endBlocked', when: (_c, env) => !!humanWaveState(env) && env.state.phase === 'MPh', apply: (v) => v ?? 'A Human Wave is under way (ASLRB A25.23)' });
    // D14.32: a step's own First Fire, mandatory TPBF, Residual FP and minefield entry wait for the Impulse's end.
    // After every other contribution, those at the Clamp layer included: a "?" stack's or a Set DC's public offer
    // (A12.1 footnote 18) is held to the Impulse's end too.
    r.contribute({ id: 'asl.humanWave.hold-dff', query: 'move.firstFireAvailable', layer: 1000, when: (_c, env) => !!humanWaveState(env)?.stepping, apply: () => false });
    r.contribute({ id: 'asl.humanWave.hold-residual', query: 'move.residualHeld', ref: 'ASLRB D14.32', apply: (v, _c, env) => v || !!humanWaveState(env)?.stepping });
    r.contribute({ id: 'asl.humanWave.hold-mines', query: 'mines.entryHeld', ref: 'ASLRB D14.32', apply: (v, _c, env) => v || !!humanWaveState(env)?.stepping });
    // A12.15 EXC: a HW Unit enters a Location holding hidden enemy units; they are revealed at the Impulse's end.
    r.contribute({ id: 'asl.humanWave.hold-hip', query: 'hip.entryHeld', ref: 'ASLRB A12.15, D14.32', apply: (v, { ms }, env) => v || (!!humanWaveState(env)?.stepping && !ms.vehicle && hwStack(env, ms)) });
    r.procedure<MoveHoldFn>(MOVE_BEFORE_FIRST_FIRE, (next) => (ctx) => (humanWaveState(ctx)?.stepping ? false : next!(ctx)));
    // A25.232: HW Units enter enemy Locations (A4.14; not a pillbox held against them, B30.44); a lone SMC is overrun at
    // once, with no NTC, no doubled MF and no slip-away (A25.233).
    r.contribute({
      id: 'asl.humanWave.enemyEntry',
      query: 'move.enemyEntryAllowed',
      ref: 'ASLRB A4.14, A25.232',
      apply: (v, { ms, to }, env) => v || (!ms.vehicle && hwStack(env, ms) && parseLoc(to).sub !== 'pb'),
    });
    r.contribute({ id: 'asl.humanWave.ovr', query: 'ovr.berserk', ref: 'ASLRB A25.233', apply: (v, { ms }, env) => v || hwStack(env, ms) });

    // ---------------------------------------------------------------- the HW Units' status (A25.23)
    r.contribute({
      id: 'asl.humanWave.morale',
      query: 'unit.morale',
      ref: 'ASLRB A25.23',
      label: '+1 Human Wave',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return isHwUnit(p) && !isBroken(p!);
      },
      apply: (v) => v + 1,
    });
    r.contribute({ id: 'asl.humanWave.paatc', query: 'paatc.exempt', ref: 'ASLRB A25.23', apply: (v, { unit }, env) => v || isHwActive(env.state.pieces[unit]) });
    r.contribute({ id: 'asl.humanWave.noLltc', query: 'leaderLoss.exempt', ref: 'ASLRB A10.2, A25.23', apply: (v, { unit, kind }, env) => v || (kind === 'LLTC' && isHwActive(env.state.pieces[unit])) });
    // No pin results [EXC: Minimum Move, a wounded SMC (A17.2)]; a PTC is not taken at all (the EX: "a PTC which is
    // ineffective vs a Human Wave").
    r.procedure<UnitFn>(MP.pin, (next) => (ctx, unit, reason) => {
      if (isHwActive(ctx.state.pieces[unit]) && reason !== 'wound') return;
      next!(ctx, unit, reason);
    });
    r.procedure<CheckUnitFn>(MP.checkUnit, (next) => (ctx, unit, opts) => {
      const p = ctx.state.pieces[unit];
      if (opts.kind !== 'PTC' || !isHwActive(p) || isBroken(p!)) return next!(ctx, unit, opts);
      ctx.emit('asl.humanWave.ptcExempt', { unit, reason: opts.reason });
      return 'passed';
    });
    // A25.234: out of a Location with a Known enemy unit (its CC/Melee) a former HW Unit may not advance.
    r.contribute({
      id: 'asl.humanWave.no-advance',
      query: 'advance.illegal',
      ref: 'ASLRB A25.234',
      apply: (v, { units, side }, env) => {
        if (v) return v;
        const held = units.find((u) => {
          const p = env.state.pieces[u];
          if (!isHwUnit(p) || p!.loc.kind !== 'hex') return false;
          return knownEnemyAt(env, locOf(env.state, p!)!, side).length > 0;
        });
        return held ? `${held} entered its Location in a Human Wave: held in that CC, it may not advance out (ASLRB A25.234)` : null;
      },
    });
    // The Range counters come off as the MPh ends; the HW tag (+1 Morale, Lax) as the Player Turn's CCPh ends.
    r.on<{ phase: string }>({
      id: 'asl.humanWave.cleanup',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase === 'MPh') {
          if (humanWaveState(ctx)) setState(ctx, null);
          for (const p of Object.values(ctx.state.pieces).sort(byId)) {
            if (p.tags[HW_RANGE_TAG] !== undefined) setTags(ctx, p.id, { [HW_RANGE_TAG]: null });
            if (p.tags[HW_TAG] === 'active') setTags(ctx, p.id, { [HW_TAG]: 'ended' });
          }
        }
        if (ev.payload.phase === 'CCPh') for (const p of Object.values(ctx.state.pieces).sort(byId)) if (p.tags[HW_TAG] !== undefined) setTags(ctx, p.id, { [HW_TAG]: null });
      },
    });

    // ---------------------------------------------------------------- actions
    r.action<HumanWaveAction & { type: 'hw.declare' }>({
      type: 'hw.declare',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => hwCandidates(env, env.state.attacker).map((d) => ({ type: 'hw.declare' as const, ...d })),
      validate: (env, a) => hwDeclareIllegal(env, a.side, a),
      resolve(ctx, a) {
        const units = [...a.units].sort();
        const allowance: Record<PieceId, number> = {};
        for (const u of units) {
          const p = pieceOf(ctx, u);
          allowance[u] = smc(ctx, p) && wounds(p) > 0 ? HW_MF_WOUNDED : HW_MF;
          setTags(ctx, u, { [HW_TAG]: 'active' });
        }
        // HW Units lose any concealment (A25.23).
        if (concealmentActive(ctx)) dropConcealment(ctx, units, 'humanWave');
        ctx.emit('asl.humanWave.declared', { side: a.side, leader: a.leader, units, target: a.target, grain: a.grain, hexes: [...new Set(units.map((u) => hexOf(ctx.state, pieceOf(ctx, u))!))].sort() });
        setState(ctx, {
          side: a.side,
          leader: a.leader,
          target: a.target,
          grain: a.grain,
          units,
          allowance,
          spent: Object.fromEntries(units.map((u) => [u, 0])),
          left: {},
          impulse: 0,
          moved: [],
          startSpent: {},
          wave: `${ctx.state.turn}.${a.leader}`,
          entered: {},
          stays: [],
        });
        startImpulse(ctx);
      },
    });
    r.action<HumanWaveAction & { type: 'hw.step' }>({
      type: 'hw.step',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const st = humanWaveState(env);
        if (!st || st.dff || st.stepping) return [];
        return st.units.filter((u) => !st.moved.includes(u)).flatMap((unit) => hwOptions(env, unit).map((o) => ({ type: 'hw.step' as const, unit, to: o.to, kind: o.kind })));
      },
      validate: (env, a) => hwStepIllegal(env, a),
      resolve: (ctx, a) => act(ctx, a),
    });
    // D14.31: actions that cost no MF, such as dropping a SW, "may be performed as normal during each Impulse".
    r.action<HumanWaveAction & { type: 'hw.drop' }>({
      type: 'hw.drop',
      decisionKinds: [PHASE_DECISION],
      // Every SW a HW Unit holds: a finite list, each drop taking one away.
      legal(env) {
        const st = humanWaveState(env);
        if (!st || st.dff || st.stepping) return [];
        return st.units.flatMap((unit) => swHeldBy(env.state, unit).sort(byId).map((w) => ({ type: 'hw.drop' as const, unit, sw: w.id })));
      },
      validate(env, a) {
        const st = humanWaveState(env);
        if (!st || st.dff || st.stepping) return 'No Human Wave Impulse is under way';
        if (!st.units.includes(a.unit)) return `${a.unit} is not a HW Unit`;
        if (!swHeldBy(env.state, a.unit).some((w) => w.id === a.sw)) return `${a.unit} does not hold ${a.sw}`;
        return null;
      },
      resolve(ctx, a) {
        const p = pieceOf(ctx, a.unit);
        const { pos: _pos, ...loc } = p.loc as Extract<Piece['loc'], { kind: 'hex' }>;
        void _pos;
        ctx.emit('piece.moved', { id: a.sw, loc });
        impulseReAsk(ctx);
      },
    });
    // At the Impulse's end the DEFENDER fires at the HW Locations in any order (D14.32), as at a Banzai Impulse's end.
    r.action<HumanWaveAction & { type: 'hw.window' }>({
      type: 'hw.window',
      decisionKinds: [FIRST_FIRE],
      // Listed only from a window not yet left and toward one not yet left (`dffFired` records each one left), so every
      // switch leaves one more window behind and a run of switches ends: any client, random play included, may take them.
      legal(env) {
        const st = humanWaveState(env);
        const ms = moveState(env);
        if (!st?.dff || !ms) return [];
        const here = moveLoc(ms);
        if (!here || st.dffFired?.[here]) return [];
        return hwWindowsPending(env)
          .filter((loc) => !st.dffFired?.[loc] && !windowIllegal(env, loc))
          .map((loc) => ({ type: 'hw.window' as const, loc }));
      },
      validate: (env, a) => windowIllegal(env, a.loc),
      resolve: (ctx, a) => impulseSwitchWindow(ctx, DRIVER, a.loc, moveLoc(moveState(ctx)!)!),
    });
    r.on<{ decision: { kind: string; id: string } }>({
      id: 'asl.humanWave.next-window',
      event: 'decision.pushed',
      handler: (ctx, ev) => void impulseWindowAsked(ctx, DRIVER, ev.payload.decision),
    });
    // A9.222: a Fire Lane laid at a HW Location attacks the Impulse's other elements in its Locations, those whose window
    // has passed included (the ones still to come are attacked as their window opens), a DR each.
    r.on<{ lane: { id: string; locs: { loc: LocId }[] } }>({
      id: 'asl.humanWave.lane',
      event: 'asl.fireLane.placed',
      handler(ctx, ev) {
        const late = laneLateLocations(ctx, ev.payload.lane.locs.map((l) => l.loc));
        if (!late.length) return;
        const cur = moveState(ctx)!;
        for (const loc of late) {
          const w = hwWindowState(ctx, loc);
          if (!w) continue;
          ctx.emit('sk1.move.state', { state: w });
          fireLaneAttackAt(ctx, ev.payload.lane.id, loc, w.units);
        }
        ctx.emit('sk1.move.state', { state: cur });
      },
    });
  },
};
