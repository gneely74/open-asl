import type { Action, Cube, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { adjacentLoc, adjacentLocs, hexOfLoc, levelOfLoc, locOf, parseLoc, type LocId } from '../common/location';
import { byId, defOf, hexOf, isVehicleDef, otherSide, personnelAt, statics, swHeldBy, unitsAt, unitsInHex } from '../common/pieces';
import { PHASE_DECISION, askPhaseOwner } from '../common/turn';
import { hasLos, isKnownTo, isVisibleTo, knownEnemyAt } from '../sk1/known';
import { P as MP, type AfterOriginalTwoFn, type UnitFn } from '../sk1/morale';
import { FIRST_FIRE, MOVE_BEFORE_FIRST_FIRE, MOVE_ENTER, moveInternals, ppCarried, rofChoices, stackLimit, type MoveEnterFn, type MoveHoldFn, type MoveState } from '../sk1/movement';
import { moveState } from '../sk1/moveState';
import { T, actionIllegal, isBroken, isGoodOrder, isPinned, mmc, pieceOf, setTags, smc, squadEquivalents, wounds } from '../sk1/status';
import { concealmentActive, dropConcealment } from '../sk4/concealment';
import { isDisrupted } from './disruption';
import { isLeaderUnit } from './heatOfBattle';
import { isArmedPersonnel, isUnarmedDef, prisonersOf } from './prisoners';
import { isLax } from './stealth';

/*
 * Human Wave (ASLRB A25.23–A25.234).
 *
 * A Russian ATTACKER declares a Human Wave in the MPh with a contiguous chain of ≥ 3 adjacent Locations (hexes)
 * containing Good Order, unmoved, unpinned Russian Infantry (≥ 1 MMC per hex, average ≥ 2 MMC per hex, ≥ 1 leader,
 * none carrying > IPC, no Guards, none in or ADJACENT to an enemy hex) aimed at a target hex holding a Known enemy
 * unit within 8 hexes and in LOS of at least one unit in the chain.
 *
 * Participating units drop concealment, carry the `hw` tag for the remainder of the Player Turn (+1 morale when
 * unbroken, Lax for Ambush), receive 8 MF (3 MF for a wounded SMC), are immune to Pin (except wounded SMC Minimum
 * Move) and exempt from Heat of Battle while in the active Human Wave, and move by Impulses: each remaining unit
 * steps one Location per Impulse (or holds if unable to enter a valid new Location), then Impulse-end Defensive
 * First Fire windows open per Human Wave Location using the maximum MF spent in that Impulse.
 */

export const HUMAN_WAVE = 'asl.humanWave';
export const HW_TAG = 'hw';
export const HW_MF = 8;
export const HW_MF_WOUNDED_SMC = 3;
export const HW_RANGE = 8;
export const HW_MIN_HEXES = 3;

export type GrainAxis = 'q' | 'r' | 's';

export interface HumanWaveState {
  side: SideId;
  target: HexId;
  /** The chosen Human Wave hex-grain axis and unit forward direction vector (A25.231). */
  grainAxis: GrainAxis;
  forwardVec: Cube;
  /** Units still in the active Human Wave, in id order. */
  units: PieceId[];
  allowance: Record<PieceId, number>;
  spent: Record<PieceId, number>;
  /** Locations each unit left in prior Impulses (A25.2322: cannot re-enter or enter ADJACENT to any of these). */
  left: Record<PieceId, LocId[]>;
  /** Units currently marked with a Range counter (A25.2321). */
  rangeMarked: PieceId[];
  impulse: number;
  /** Units that have stepped or held this Impulse, and each unit's MF at the Impulse's start. */
  moved: PieceId[];
  startSpent: Record<PieceId, number>;
  /** A step in progress: its Defensive First Fire waits for the Impulse's end. */
  stepping?: boolean;
  /** Impulse-end Defensive First Fire windows still to open, one per Human Wave Location. */
  dff?: LocId[];
  /** This Impulse's First Fire at each Location whose window the DEFENDER left for another one. */
  dffFired?: Record<LocId, Record<PieceId, number>>;
  /** Wave sequence number (for stable Mandatory Fire Group stack keys). */
  wave?: number;
}

export type HwAction =
  | (Action & { type: 'hw.declare'; target: HexId; units: PieceId[] })
  | (Action & { type: 'hw.step'; unit: PieceId; to: LocId })
  | (Action & { type: 'hw.hold'; unit: PieceId })
  | (Action & { type: 'hw.window'; hex: HexId });

export const hwState = (env: QueryEnv): HumanWaveState | undefined => env.state.ext[HUMAN_WAVE] as HumanWaveState | undefined;
export const isHwUnit = (p: Piece): boolean => p.tags[HW_TAG] === true;

const map = (env: QueryEnv) => statics(env).map;
const isRussianInfantry = (env: QueryEnv, p: Piece): boolean =>
  defOf(env, p).nationality === 'ru' && !!(mmc(env, p) || smc(env, p)) && !isUnarmedDef(env, p);
const isGuard = (env: QueryEnv, p: Piece): boolean => p.tags['guard'] === true || prisonersOf(env, p.id).length > 0;
const visibleEnemyInHex = (env: QueryEnv, hex: HexId, side: SideId): Piece[] =>
  unitsInHex(env, hex, otherSide(env.state, side)).filter((e) => isVisibleTo(env, e, side));
const knownEnemyInHex = (env: QueryEnv, hex: HexId, side: SideId): Piece[] =>
  unitsInHex(env, hex, otherSide(env.state, side)).filter((e) => isKnownTo(env, e, side));

const isArmedEnemy = (env: QueryEnv, p: Piece): boolean =>
  (isVehicleDef(defOf(env, p)) && p.tags['wreck'] !== true) || isArmedPersonnel(env, p);

const hasArmedKnownEnemy = (env: QueryEnv, loc: LocId, side: SideId): boolean =>
  knownEnemyAt(env, loc, side).some((e) => isArmedEnemy(env, e));

const hasArmedKnownNonDisruptedEnemy = (env: QueryEnv, loc: LocId, side: SideId): boolean =>
  knownEnemyAt(env, loc, side).some((e) => isArmedEnemy(env, e) && !isDisrupted(e));

const hasArmedFriendly = (env: QueryEnv, loc: LocId, side: SideId): boolean =>
  unitsAt(env, loc, side).some((f) => isArmedEnemy(env, f));

const GRAIN_DIRS: readonly { vec: Cube; axis: GrainAxis }[] = [
  { vec: { q: 0, r: -1, s: 1 }, axis: 'q' },
  { vec: { q: 0, r: 1, s: -1 }, axis: 'q' },
  { vec: { q: -1, r: 0, s: 1 }, axis: 'r' },
  { vec: { q: 1, r: 0, s: -1 }, axis: 'r' },
  { vec: { q: 1, r: -1, s: 0 }, axis: 's' },
  { vec: { q: -1, r: 1, s: 0 }, axis: 's' },
];

/** Pick the hex-grain axis and forward direction vector from the HW starting hexes toward `target` (A25.231). */
function computeHwDirection(env: QueryEnv, startHexes: HexId[], target: HexId): { grainAxis: GrainAxis; forwardVec: Cube } {
  const m = map(env);
  const tCube = m.hex(target)!.cube;
  let sumQ = 0;
  let sumR = 0;
  let sumS = 0;
  let count = 0;
  for (const h of startHexes) {
    const c = m.hex(h)?.cube;
    if (!c) continue;
    sumQ += c.q;
    sumR += c.r;
    sumS += c.s;
    count++;
  }
  const dq = tCube.q - sumQ / Math.max(1, count);
  const dr = tCube.r - sumR / Math.max(1, count);
  const ds = tCube.s - sumS / Math.max(1, count);
  let best = GRAIN_DIRS[0]!;
  let bestScore = -Infinity;
  for (const d of GRAIN_DIRS) {
    const score = d.vec.q * dq + d.vec.r * dr + d.vec.s * ds;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return { grainAxis: best.axis, forwardVec: best.vec };
}

/** Perpendicular hex distance of `hex` from the Human Wave hex-grain through `st.target` (A25.2321). */
function grainDist(env: QueryEnv, st: HumanWaveState, hex: HexId): number {
  const m = map(env);
  const a = m.hex(hex)?.cube;
  const t = m.hex(st.target)?.cube;
  if (!a || !t) return 0;
  return Math.abs(a[st.grainAxis] - t[st.grainAxis]);
}

/** Dot product of the cube step from `fromHex` to `toHex` with `st.forwardVec`: 2 straight forward, 1 forward-flank, -1 side, -2 rear. */
function stepDot(env: QueryEnv, st: HumanWaveState, fromHex: HexId, toHex: HexId): number {
  const m = map(env);
  const a = m.hex(fromHex)?.cube;
  const b = m.hex(toHex)?.cube;
  if (!a || !b) return -2;
  return (b.q - a.q) * st.forwardVec.q + (b.r - a.r) * st.forwardVec.r + (b.s - a.s) * st.forwardVec.s;
}

/** Whether `to` is a Forward Location from `from` for the Human Wave (A25.231 / A25.2311). */
function isForwardLoc(env: QueryEnv, st: HumanWaveState, from: LocId, to: LocId): boolean {
  const fromHex = hexOfLoc(from);
  const toHex = hexOfLoc(to);
  if (fromHex === toHex) return false;
  const m = map(env);
  if (m.distance(toHex, st.target) < m.distance(fromHex, st.target)) return true;
  return stepDot(env, st, fromHex, toHex) > 0;
}

/** Whether `to` is a Side Location from `from` (neither Forward nor directly Rear). */
function isSideLoc(env: QueryEnv, st: HumanWaveState, from: LocId, to: LocId): boolean {
  const fromHex = hexOfLoc(from);
  const toHex = hexOfLoc(to);
  if (fromHex === toHex || isForwardLoc(env, st, from, to)) return false;
  return stepDot(env, st, fromHex, to) === -1;
}

/** Whether a same-hex level change from `from` to `to` moves toward ground level or an enemy in the same hex (A25.2311). */
function isValidLevelChange(env: QueryEnv, st: HumanWaveState, from: LocId, to: LocId): boolean {
  const hex = hexOfLoc(from);
  if (hex !== hexOfLoc(to) || from === to) return false;
  const fromLv = levelOfLoc(from);
  const toLv = levelOfLoc(to);
  if (Math.abs(toLv) < Math.abs(fromLv)) return true;
  const enemies = visibleEnemyInHex(env, hex, st.side);
  return enemies.some((e) => {
    const eLoc = locOf(env.state, e);
    if (!eLoc) return false;
    if (eLoc === to) return true;
    const eLv = levelOfLoc(eLoc);
    return Math.abs(toLv - eLv) < Math.abs(fromLv - eLv);
  });
}

/** Whether a set of hexes forms one contiguous chain of adjacent hexes. */
function chainedHexes(env: QueryEnv, hexes: HexId[]): boolean {
  if (hexes.length <= 1) return true;
  const set = new Set(hexes);
  const seen = new Set<HexId>([hexes[0]!]);
  const queue = [hexes[0]!];
  while (queue.length) {
    const h = queue.shift()!;
    for (const n of map(env).neighbors(h)) {
      if (set.has(n) && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen.size === hexes.length;
}

/** Why one unit may not participate in a Human Wave declaration, or null (ASLRB A25.23). */
function hwUnitIllegal(env: QueryEnv, side: SideId, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  if (!p || p.side !== side) return 'Only your own units may participate in a Human Wave';
  if (!isRussianInfantry(env, p)) return `${p.id} is not Russian Infantry (ASLRB A25.23)`;
  if (p.loc.kind !== 'hex') return `${p.id} is not on the map`;
  if (!isGoodOrder(env, p) || isPinned(p)) return `${p.id} must be in Good Order and unpinned (ASLRB A25.23)`;
  if (p.tags[T.moved] !== undefined || p.tags[HW_TAG] !== undefined) return `${p.id} has already moved this MPh (ASLRB A25.23)`;
  const halted = actionIllegal(env, [p.id]);
  if (halted) return halted;
  if (isGuard(env, p)) return `${p.id} is a Guard and may not participate in a Human Wave (ASLRB A25.23)`;
  if (ppCarried(env, p.id) > env.query('unit.ipc', { unit: p.id }, 0))
    return `${p.id} carries more than its IPC (ASLRB A25.23)`;
  return null;
}

/** Why a Human Wave may not be declared with `units` aimed at `target`, or null (ASLRB A25.23). */
export function hwDeclareIllegal(
  env: QueryEnv,
  side: SideId,
  target: HexId,
  units: PieceId[],
  opts: { skipLos?: boolean } = {},
): string | null {
  if (env.state.phase !== 'MPh') return 'A Human Wave is declared in the Movement Phase (ASLRB A25.23)';
  if (env.state.attacker !== side) return 'Only the ATTACKER may declare a Human Wave (ASLRB A25.23)';
  if (hwState(env)) return 'A Human Wave is already under way';
  if (moveState(env)) return 'Finish moving the current stack first';
  if (!units.length) return 'Select units to declare a Human Wave (ASLRB A25.23)';
  if (new Set(units).size !== units.length) return 'Duplicate unit in Human Wave declaration';
  if (!map(env).hex(target)) return 'No such target hex';

  const ps: Piece[] = [];
  for (const u of units) {
    const why = hwUnitIllegal(env, side, u);
    if (why) return why;
    ps.push(env.state.pieces[u]!);
  }

  const byHex = new Map<HexId, Piece[]>();
  for (const p of ps) {
    const h = hexOf(env.state, p)!;
    byHex.set(h, [...(byHex.get(h) ?? []), p]);
  }
  const hexes = [...byHex.keys()].sort();
  if (hexes.length < HW_MIN_HEXES)
    return `A Human Wave requires at least ${HW_MIN_HEXES} contiguous adjacent hexes (ASLRB A25.23)`;
  if (!chainedHexes(env, hexes))
    return 'Human Wave hexes must form a contiguous chain of adjacent Locations (ASLRB A25.23)';

  let totalMmc = 0;
  let leaders = 0;
  for (const h of hexes) {
    const group = byHex.get(h)!;
    const hexMmc = group.filter((p) => !!mmc(env, p)).length;
    if (hexMmc < 1) return `Hex ${h} must contain at least one participating MMC (ASLRB A25.23)`;
    totalMmc += hexMmc;
    leaders += group.filter((p) => isLeaderUnit(env, p)).length;
  }
  if (totalMmc < 2 * hexes.length)
    return `Human Wave requires an average of at least 2 MMC per hex (${totalMmc} MMC across ${hexes.length} hexes; ASLRB A25.23)`;
  if (leaders < 1) return 'A Human Wave requires at least one participating leader (ASLRB A25.23)';

  const m = map(env);
  for (const h of hexes) {
    if (visibleEnemyInHex(env, h, side).length > 0)
      return `Hex ${h} contains an enemy unit (ASLRB A25.23)`;
    const adjEnemy = m.neighbors(h).find((nb) => visibleEnemyInHex(env, nb, side).length > 0);
    if (adjEnemy)
      return `Hex ${h} is ADJACENT to an enemy unit in ${adjEnemy} (ASLRB A25.23)`;
  }

  const targetEnemies = knownEnemyInHex(env, target, side);
  if (targetEnemies.length === 0) return 'Target hex must contain a Known enemy unit (ASLRB A25.23)';
  const near = ps.filter((p) => m.distance(hexOf(env.state, p)!, target) <= HW_RANGE);
  if (near.length === 0) return `No Human Wave unit is within ${HW_RANGE} hexes of target ${target} (ASLRB A25.23)`;
  if (opts.skipLos) return null;
  const inLos = near.some((p) => {
    const fromLoc = locOf(env.state, p)!;
    return targetEnemies.some((e) => {
      const eLoc = locOf(env.state, e);
      return !!eLoc && hasLos(env, fromLoc, eLoc);
    });
  });
  if (!inLos) return `No Human Wave unit within ${HW_RANGE} hexes has LOS to a Known enemy unit in ${target} (ASLRB A25.23)`;
  return null;
}

/** A one-unit MoveState for a Human Wave unit standing in `loc`: the movement machinery's view of its step. */
function unitMove(env: QueryEnv, st: HumanWaveState, unit: PieceId, loc: LocId | null, patch: Partial<MoveState> = {}): MoveState {
  const parsed = loc ? parseLoc(loc) : null;
  return {
    units: [unit],
    started: [unit],
    hex: parsed?.hex ?? null,
    ...(parsed?.level ? { level: parsed.level } : {}),
    ...(parsed?.sub ? { sub: parsed.sub } : {}),
    off: null,
    allowance: { [unit]: st.allowance[unit] ?? 0 },
    spent: { [unit]: st.spent[unit] ?? 0 },
    doubleTime: false,
    assault: false,
    hexesEntered: loc ? (st.left[unit]?.length ?? 0) : 0,
    roadOnly: false,
    viaRoad: false,
    mfHere: 0,
    firedHere: {},
    residualDrmHere: null,
    smokeTried: true,
    leaderBonus: [],
    from: null,
    ...patch,
  };
}

/** Step cost from `ms` to `to`, honoring full ASL `move.stepCost` contributions. */
function hwStepCost(env: QueryEnv, ms: MoveState, to: LocId): number {
  return env.query('move.stepCost', { ms, to }, moveInternals.stepCost(env, ms, to));
}

/** Base legality of a Human Wave step (all rules except A25.233 mandatory enemy entry). */
function hwStepBaseIllegal(env: QueryEnv, unit: PieceId, to: LocId): string | null {
  const st = hwState(env);
  const p = env.state.pieces[unit];
  if (!st || !p || !st.units.includes(unit)) return `${unit} is not in an active Human Wave`;
  if (st.dff) return 'The DEFENDER is firing at the Human Wave';
  if (st.moved.includes(unit)) return `${unit} has already acted this Impulse`;
  if (p.loc.kind !== 'hex') return `${unit} is not on the map`;
  const from = locOf(env.state, p)!;
  if (!adjacentLocs(env, from).includes(to))
    return `${to} is not ADJACENT to ${from}: a Human Wave unit moves one Location per Impulse (ASLRB A25.232)`;

  const left = (st.allowance[unit] ?? 0) - (st.spent[unit] ?? 0);
  if (left <= 0) return `${unit} has no MF left`;

  // A25.2322: may not enter a Location left in a prior Impulse or ADJACENT to one left in a prior Impulse.
  const leftLocs = st.left[unit] ?? [];
  const barred = leftLocs.find((prev) => prev === to || adjacentLoc(env, to, prev));
  if (barred)
    return `${unit} may not enter ${to}: ${barred === to ? 'left' : `ADJACENT to ${barred}, left`} in a prior Impulse (ASLRB A25.2322)`;

  // A25.231 / A25.2311: Forward Location, Side Location with enemy unit, or same-hex level change toward ground/enemy.
  const sameHex = hexOfLoc(from) === hexOfLoc(to);
  if (sameHex) {
    if (!isValidLevelChange(env, st, from, to))
      return `${to} is not toward ground level or an enemy in the same hex (ASLRB A25.2311)`;
  } else {
    const forward = isForwardLoc(env, st, from, to);
    const sideWithEnemy = isSideLoc(env, st, from, to) && unitsAt(env, to, otherSide(env.state, st.side)).length > 0;
    if (!forward && !sideWithEnemy)
      return `${to} is not a Forward Location or enemy-occupied Side Location (ASLRB A25.231)`;

    // A25.2321: Range counter bars increasing distance to the HW grain again until it decreases.
    if (st.rangeMarked.includes(unit) && grainDist(env, st, hexOfLoc(to)) > grainDist(env, st, hexOfLoc(from)))
      return `${unit} is marked with a Range counter and may not increase distance to the Human Wave grain (ASLRB A25.2321)`;
  }

  const ms = unitMove(env, st, unit, from);
  const illegal = env.query('move.stepIllegal', { ms, to }, null);
  if (illegal) return illegal;
  const cost = hwStepCost(env, ms, to);
  if (!Number.isFinite(cost) || cost > left)
    return `${to} costs ${cost} MF and ${unit} has ${left} left (ASLRB A25.232)`;

  // Stacking (own side only).
  const own = personnelAt(env, to, st.side);
  const all = [...own.filter((q) => q.id !== unit), p];
  const limit = stackLimit(env, hexOfLoc(to), st.side);
  if (squadEquivalents(env, all) > limit.se || all.filter((q) => smc(env, q)).length > limit.smc)
    return `${to} would be overstacked`;

  return null;
}

/** Why `unit` may not step into `to` in the current Human Wave Impulse, or null (ASLRB A25.231–A25.233). */
export function hwStepIllegal(env: QueryEnv, unit: PieceId, to: LocId): string | null {
  const base = hwStepBaseIllegal(env, unit, to);
  if (base) return base;
  const st = hwState(env)!;
  const p = pieceOf(env, unit);
  const from = locOf(env.state, p)!;
  // A25.233: if an enterable Forward Location is devoid of armed friendly units and holds an armed, Known,
  // non-Disrupted enemy unit, the HW unit must enter it (or another enterable enemy-occupied Location).
  if (unitsAt(env, to, otherSide(env.state, st.side)).length === 0) {
    const mustEnter = adjacentLocs(env, from).find(
      (cand) =>
        isForwardLoc(env, st, from, cand) &&
        !hwStepBaseIllegal(env, unit, cand) &&
        !hasArmedFriendly(env, cand, st.side) &&
        hasArmedKnownNonDisruptedEnemy(env, cand, st.side),
    );
    if (mustEnter)
      return `${unit} must enter enemy-occupied Forward Location ${mustEnter} (ASLRB A25.233)`;
  }
  return null;
}

/** Legal destination Locations for `unit` in the current Human Wave Impulse. */
export function hwCandidates(env: QueryEnv, unit: PieceId): LocId[] {
  const p = env.state.pieces[unit];
  if (!p || p.loc.kind !== 'hex') return [];
  const from = locOf(env.state, p)!;
  return adjacentLocs(env, from).filter((to) => !hwStepIllegal(env, unit, to));
}

/** Why `unit` may not hold in place this Impulse, or null. */
function hwHoldIllegal(env: QueryEnv, unit: PieceId): string | null {
  const st = hwState(env);
  if (!st || !st.units.includes(unit)) return `${unit} is not in an active Human Wave`;
  if (st.dff) return 'The DEFENDER is firing at the Human Wave';
  if (st.moved.includes(unit)) return `${unit} has already acted this Impulse`;
  if (hwCandidates(env, unit).length > 0)
    return `${unit} has a legal Human Wave step and may not hold (ASLRB A25.232)`;
  return null;
}

/** The Human Wave Locations whose Impulse-end First Fire window is still to come, while one is open. */
export function hwWindowsPending(env: QueryEnv): LocId[] {
  const st = hwState(env);
  const ms = moveState(env);
  if (!st?.dff || !ms?.halted || !ms.hex) return [];
  const curLoc = locOfMove(ms);
  return st.dff.filter((loc) => loc !== curLoc && st.units.some((u) => locOf(env.state, pieceOf(env, u)) === loc));
}

function locOfMove(ms: MoveState): LocId | null {
  if (!ms.hex) return null;
  if (ms.sub) return `${ms.hex}:${ms.sub}`;
  if (ms.level) return `${ms.hex}:${ms.level}`;
  return ms.hex;
}

function windowIllegal(env: QueryEnv, hex: HexId): string | null {
  const st = hwState(env);
  if (!st?.dff) return 'No Human Wave Impulse is over';
  const ms = moveState(env);
  if (ms?.hex === hex) return 'That Human Wave hex is already being fired at';
  const match = hwWindowsPending(env).find((loc) => loc === hex || hexOfLoc(loc) === hex);
  if (!match) return 'No Human Wave unit there is still to be fired at this Impulse';
  return null;
}

/** Legal Human Wave declarations offered by `legal()` (connected eligible chains of ≥ 3 hexes). */
function legalDeclarations(env: QueryEnv): Omit<HwAction & { type: 'hw.declare' }, 'side' | 'decisionId'>[] {
  if (env.state.phase !== 'MPh' || hwState(env) || moveState(env)) return [];
  const side = env.state.attacker;
  const eligible = Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && !hwUnitIllegal(env, side, p.id))
    .sort(byId);
  if (eligible.length < HW_MIN_HEXES * 2) return [];

  const m = map(env);
  const byHex = new Map<HexId, Piece[]>();
  for (const p of eligible) {
    const h = hexOf(env.state, p)!;
    if (visibleEnemyInHex(env, h, side).length > 0) continue;
    if (m.neighbors(h).some((nb) => visibleEnemyInHex(env, nb, side).length > 0)) continue;
    byHex.set(h, [...(byHex.get(h) ?? []), p]);
  }
  const validHexes = [...byHex.keys()].filter((h) => byHex.get(h)!.some((p) => !!mmc(env, p))).sort();
  if (validHexes.length < HW_MIN_HEXES) return [];

  // Connected components of eligible hexes.
  const visited = new Set<HexId>();
  const components: HexId[][] = [];
  const validSet = new Set(validHexes);
  for (const h of validHexes) {
    if (visited.has(h)) continue;
    const comp: HexId[] = [];
    const queue = [h];
    visited.add(h);
    while (queue.length) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nb of m.neighbors(cur)) {
        if (validSet.has(nb) && !visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    if (comp.length >= HW_MIN_HEXES) components.push(comp.sort());
  }
  if (!components.length) return [];

  const targets = [
    ...new Set(
      Object.values(env.state.pieces)
        .filter((p) => p.side !== side && p.loc.kind === 'hex' && isKnownTo(env, p, side))
        .map((p) => hexOf(env.state, p)!),
    ),
  ].sort();

  const out: Omit<HwAction & { type: 'hw.declare' }, 'side' | 'decisionId'>[] = [];
  for (const comp of components) {
    const units = comp.flatMap((h) => byHex.get(h)!.map((p) => p.id)).sort();
    for (const target of targets) {
      if (!hwDeclareIllegal(env, side, target, units)) out.push({ type: 'hw.declare', target, units });
    }
  }
  return out;
}

const setState = (ctx: Ctx, st: HumanWaveState | null) => ctx.emit('asl.hw.state', { state: st });

export const aslHumanWaveModule: RuleModule = {
  id: HUMAN_WAVE,
  ref: 'A25.23',
  summary: 'Russian Human Wave (ASLRB A25.23–A25.234): Impulse movement, hex-grain direction, Range counter, mandatory enemy entry, +1 morale, Lax, pin & HoB immunity.',
  requires: ['sk1.movement', 'sk1.fire', 'sk1.morale', 'asl.heatOfBattle', 'asl.disruption', 'asl.prisoners', 'asl.stealth'],
  install(r) {
    r.event<{ state: HumanWaveState | null }>({
      type: 'asl.hw.state',
      apply(d, p) {
        if (p.state) d.ext[HUMAN_WAVE] = p.state;
        else delete d.ext[HUMAN_WAVE];
      },
    });
    r.event<{ side: SideId; target: HexId; units: PieceId[]; grainAxis: GrainAxis }>({ type: 'asl.hw.declared', apply() {} });
    r.event<{ unit: PieceId; from: LocId; to: LocId; impulse: number; cost: number }>({ type: 'asl.hw.step', apply() {} });
    r.event<{ unit: PieceId; impulse: number }>({ type: 'asl.hw.hold', apply() {} });
    r.event<{ impulse: number; mf: number; units: PieceId[] }>({ type: 'asl.hw.impulse', apply() {} });
    r.event<{ unit: PieceId; why: string }>({ type: 'asl.hw.out', apply() {} });
    r.event<{ side: SideId }>({ type: 'asl.hw.ended', apply() {} });
    r.redact({ id: 'asl.hw.redact', ext: HUMAN_WAVE, redactExt: (v) => v });

    // ---------------------------------------------------------------- while a Human Wave is active
    r.contribute({
      id: 'asl.hw.no-other-move',
      query: 'move.cannotStart',
      ref: 'ASLRB A25.23',
      when: (_c, env) => !!hwState(env),
      apply: () => 'A Human Wave is under way: finish it first (ASLRB A25.23)',
    });
    r.contribute({
      id: 'asl.hw.no-end',
      query: 'phase.endBlocked',
      ref: 'ASLRB A25.23',
      when: (_c, env) => !!hwState(env) && env.state.phase === 'MPh',
      apply: () => 'A Human Wave is under way (ASLRB A25.23)',
    });
    // Allow Human Wave units to enter enemy-occupied Locations (A25.233).
    r.contribute({
      id: 'asl.hw.enemy-entry',
      query: 'move.enemyEntryAllowed',
      ref: 'ASLRB A25.233',
      when: ({ ms }, env) => {
        const st = hwState(env);
        return !!st && (!!st.stepping || (ms.units.length > 0 && ms.units.every((u) => st.units.includes(u))));
      },
      apply: () => true,
    });
    // A step's own Defensive First Fire (and mandatory TPBF / Infantry OVR interrupts) waits for the Impulse to end.
    // Layer 1000 runs above asl.cz.dffOffer / asl.hip.dffOffer (layer 900) so concealed/HIP units cannot open mid-step DFF.
    r.contribute({
      id: 'asl.hw.hold-dff',
      query: 'move.firstFireAvailable',
      layer: 1000,
      when: (_c, env) => !!hwState(env)?.stepping,
      apply: () => false,
    });
    r.procedure<MoveHoldFn>(MOVE_BEFORE_FIRST_FIRE, (next) => (ctx) => {
      if (hwState(ctx)?.stepping) return false;
      return next?.(ctx) ?? false;
    });

    // +1 Morale for the Player Turn when unbroken (A25.23).
    r.contribute({
      id: 'asl.hw.morale',
      query: 'unit.morale',
      ref: 'ASLRB A25.23',
      label: '+1 Human Wave',
      when: ({ unit }, env) => {
        const p = env.state.pieces[unit];
        return !!p && p.tags[HW_TAG] === true && !isBroken(p);
      },
      apply: (v) => v + 1,
    });

    // Lax for Ambush during the Player Turn (A25.23, A11.18), without double-counting with other Lax sources.
    r.contribute({
      id: 'asl.hw.ambush',
      query: 'cc.ambushDrm',
      ref: 'ASLRB A25.23, A11.18',
      label: '+1 Lax (Human Wave)',
      when: ({ units }, env) => {
        const ps = units.map((u) => pieceOf(env, u));
        return ps.some((p) => p.tags[HW_TAG] === true) && !ps.some((p) => isLax(env, p));
      },
      apply: (v) => v + 1,
    });

    // Pin immunity while in active Human Wave (except wounded SMC Minimum Move pin) (A25.23).
    r.procedure<UnitFn>(MP.pin, (next) => (ctx, unit, reason) => {
      const st = hwState(ctx);
      if (st && st.units.includes(unit)) {
        const p = ctx.state.pieces[unit];
        const woundedMinMove = !!p && !!smc(ctx, p) && wounds(p) > 0 && !!reason && /minimum/i.test(reason);
        if (!woundedMinMove) return;
      }
      next!(ctx, unit, reason);
    });

    // Heat of Battle exemption while in active Human Wave (A15.1, A25.23).
    r.procedure<AfterOriginalTwoFn>(MP.afterOriginalTwo, (next) => (ctx, unit, info) => {
      const st = hwState(ctx);
      if (st && st.units.includes(unit)) return;
      next?.(ctx, unit, info);
    });

    // Remove the `hw` tag (and any lingering state) at the end of the Player Turn (end of CCPh).
    r.on<{ phase: string }>({
      id: 'asl.hw.cleanup',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'CCPh') return;
        for (const p of Object.values(ctx.state.pieces).sort(byId)) {
          if (p.tags[HW_TAG] !== undefined) setTags(ctx, p.id, { [HW_TAG]: null });
        }
        if (hwState(ctx)) setState(ctx, null);
      },
    });

    // ---------------------------------------------------------------- actions
    r.action<HwAction & { type: 'hw.declare' }>({
      type: 'hw.declare',
      decisionKinds: [PHASE_DECISION],
      legal: (env) => legalDeclarations(env),
      validate: (env, a) => hwDeclareIllegal(env, a.side, a.target, a.units),
      resolve(ctx, a) {
        const units = [...a.units].sort();
        const startHexes = [...new Set(units.map((u) => hexOf(ctx.state, pieceOf(ctx, u))!))].sort();
        const { grainAxis, forwardVec } = computeHwDirection(ctx, startHexes, a.target);
        const allowance: Record<PieceId, number> = {};
        for (const u of units) {
          const p = pieceOf(ctx, u);
          allowance[u] = smc(ctx, p) && wounds(p) > 0 ? HW_MF_WOUNDED_SMC : HW_MF;
          setTags(ctx, u, { [HW_TAG]: true });
        }
        if (concealmentActive(ctx)) dropConcealment(ctx, units, 'hw');
        else {
          for (const u of units) {
            if (ctx.state.pieces[u]?.tags['concealed'] !== undefined) setTags(ctx, u, { concealed: null });
          }
        }
        ctx.emit('asl.hw.declared', { side: a.side, target: a.target, units, grainAxis });
        setState(ctx, {
          side: a.side,
          target: a.target,
          grainAxis,
          forwardVec,
          units,
          allowance,
          spent: Object.fromEntries(units.map((u) => [u, 0])),
          left: {},
          rangeMarked: [],
          impulse: 0,
          moved: [],
          startSpent: {},
          wave: ctx.state.seq,
        });
        startImpulse(ctx);
      },
    });

    r.action<HwAction & { type: 'hw.step' }>({
      type: 'hw.step',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const st = hwState(env);
        if (!st || st.dff || st.stepping) return [];
        return st.units.flatMap((unit) => hwCandidates(env, unit).map((to) => ({ type: 'hw.step' as const, unit, to })));
      },
      validate: (env, a) => hwStepIllegal(env, a.unit, a.to),
      resolve(ctx, a) {
        stepUnit(ctx, a.unit, a.to);
      },
    });

    r.action<HwAction & { type: 'hw.hold' }>({
      type: 'hw.hold',
      decisionKinds: [PHASE_DECISION],
      legal(env) {
        const st = hwState(env);
        if (!st || st.dff || st.stepping) return [];
        return st.units.filter((u) => !hwHoldIllegal(env, u)).map((unit) => ({ type: 'hw.hold' as const, unit }));
      },
      validate: (env, a) => hwHoldIllegal(env, a.unit),
      resolve(ctx, a) {
        const st = hwState(ctx)!;
        ctx.emit('asl.hw.hold', { unit: a.unit, impulse: st.impulse });
        setState(ctx, { ...st, moved: [...st.moved, a.unit] });
        afterUnitAction(ctx);
      },
    });

    r.action<HwAction & { type: 'hw.window' }>({
      type: 'hw.window',
      decisionKinds: [FIRST_FIRE],
      legal: () => [],
      validate: (env, a) => windowIllegal(env, a.hex),
      resolve(ctx, a) {
        const st = hwState(ctx)!;
        const ms = moveState(ctx)!;
        const curLoc = locOfMove(ms)!;
        const nextLoc = hwWindowsPending(ctx).find((loc) => loc === a.hex || hexOfLoc(loc) === a.hex)!;
        if (rofChoices(ctx).length) ctx.emit('sk1.rofChoice', { choices: null });
        setState(ctx, {
          ...st,
          dff: [nextLoc, curLoc, ...st.dff!.filter((l) => l !== nextLoc)],
          dffFired: { ...st.dffFired, [curLoc]: { ...ms.firedHere } },
        });
        ctx.popDecision();
        nextWindow(ctx);
      },
    });

    // Advance from one Impulse-end First Fire window to the next when the movement machinery asks the mover again.
    r.on<{ decision: { kind: string; id: string } }>({
      id: 'asl.hw.next-window',
      event: 'decision.pushed',
      handler(ctx, ev) {
        const st = hwState(ctx);
        if (!st?.dff || ev.payload.decision.kind !== PHASE_DECISION || ctx.state.phase !== 'MPh') return;
        ctx.popDecision(ev.payload.decision.id);
        nextWindow(ctx);
      },
    });
  },
};

/** Mark CC on `loc` if friendly and enemy units share it outside Melee/CC. */
function markCcIfShared(ctx: Ctx, loc: LocId, side: SideId) {
  if (ctx.state.hexMarkers[loc]?.['melee'] || ctx.state.hexMarkers[loc]?.['cc']) return;
  if (unitsAt(ctx, loc, side).length > 0 && unitsAt(ctx, loc, otherSide(ctx.state, side)).length > 0) {
    ctx.emit('hex.marker', { hex: loc, key: 'cc', value: true });
  }
}

/** One unit's step: rides `MOVE_ENTER` so terrain costs, Residual FP, Bog, mines, HIP and "?" bounces all apply. */
function stepUnit(ctx: Ctx, unit: PieceId, to: LocId) {
  const st = hwState(ctx)!;
  const p = pieceOf(ctx, unit);
  const from = locOf(ctx.state, p)!;
  const ms = unitMove(ctx, st, unit, from);
  const cost = hwStepCost(ctx, ms, to);

  // Update A25.2321 Range counter tracking.
  let rangeMarked = st.rangeMarked;
  if (hexOfLoc(from) !== hexOfLoc(to)) {
    const g0 = grainDist(ctx, st, hexOfLoc(from));
    const g1 = grainDist(ctx, st, hexOfLoc(to));
    if (g1 > g0 && !rangeMarked.includes(unit)) rangeMarked = [...rangeMarked, unit].sort();
    else if (g1 < g0 && rangeMarked.includes(unit)) rangeMarked = rangeMarked.filter((u) => u !== unit);
  }

  setState(ctx, {
    ...st,
    stepping: true,
    moved: [...st.moved, unit],
    left: { ...st.left, [unit]: [...(st.left[unit] ?? []), from] },
    rangeMarked,
  });
  ctx.emit('sk1.move.state', { state: ms });
  ctx.emit('asl.hw.step', { unit, from, to, impulse: st.impulse, cost });
  ctx.proc<MoveEnterFn>(MOVE_ENTER)(ctx, ms, to, cost);

  const after = moveState(ctx);
  const spent = after?.spent[unit] ?? (st.spent[unit] ?? 0) + cost;
  const cur = hwState(ctx)!;
  setState(ctx, { ...cur, stepping: false, spent: { ...cur.spent, [unit]: spent } });
  if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });

  const now = ctx.state.pieces[unit];
  if (now && now.loc.kind === 'hex') {
    const nowLoc = locOf(ctx.state, now)!;
    markCcIfShared(ctx, nowLoc, cur.side);
  }
  afterUnitAction(ctx);
}

/** After a step or hold: ask for the next unit's action, or end the Impulse if no unit with legal steps remains. */
function afterUnitAction(ctx: Ctx) {
  const st = hwState(ctx);
  if (!st) return;
  const pending = st.units.filter((u) => !st.moved.includes(u) && hwCandidates(ctx, u).length > 0);
  if (pending.length === 0) endImpulse(ctx);
  else reAsk(ctx);
}

function reAsk(ctx: Ctx) {
  const top = ctx.state.decisions[ctx.state.decisions.length - 1];
  if (top?.kind === PHASE_DECISION) ctx.popDecision(top.id);
  if (!ctx.state.result) askPhaseOwner(ctx, ctx.state.attacker);
}

/** Prune units that left the Human Wave (A25.234), then open the next Impulse or end the Human Wave. */
function startImpulse(ctx: Ctx) {
  const st = hwState(ctx);
  if (!st) return;
  const allowance = { ...st.allowance };
  for (const u of st.units) {
    const p = ctx.state.pieces[u];
    if (p && smc(ctx, p) && wounds(p) > 0 && (allowance[u] ?? 0) > HW_MF_WOUNDED_SMC) {
      allowance[u] = HW_MF_WOUNDED_SMC;
    }
  }

  const keep: PieceId[] = [];
  for (const u of st.units) {
    const p = ctx.state.pieces[u];
    const loc = p && p.loc.kind === 'hex' ? locOf(ctx.state, p) : null;
    const outOfMf = (st.spent[u] ?? 0) >= (allowance[u] ?? 0);
    const inEnemyLoc = !!loc && hasArmedKnownEnemy(ctx, loc, st.side);
    const why = !p || !loc
      ? 'eliminated'
      : isBroken(p)
        ? 'broken'
        : outOfMf
          ? smc(ctx, p) && wounds(p) > 0
            ? `out of MF (wounded: ${HW_MF_WOUNDED_SMC} MF)`
            : 'out of MF'
          : inEnemyLoc
            ? 'in a Location with an armed Known enemy unit'
            : null;
    if (why) {
      ctx.emit('asl.hw.out', { unit: u, why });
      if (p && loc) {
        setTags(ctx, u, { [T.moved]: true });
        if (inEnemyLoc) markCcIfShared(ctx, loc, st.side);
      }
      continue;
    }
    keep.push(u);
  }

  const next: HumanWaveState = {
    ...st,
    allowance,
    units: keep,
    impulse: st.impulse + 1,
    moved: [],
    startSpent: Object.fromEntries(keep.map((u) => [u, st.spent[u] ?? 0])),
    dff: undefined,
    dffFired: undefined,
    stepping: false,
  };
  setState(ctx, next);

  // A25.234: when no HW unit can enter a new Location, the Human Wave ends and the MPh resumes.
  const anyCanMove = keep.some((u) => hwCandidates(ctx, u).length > 0);
  if (!anyCanMove) {
    endWave(ctx);
    return;
  }

  ctx.emit('asl.hw.impulse', { impulse: next.impulse, mf: 0, units: keep });
  reAsk(ctx);
}

/** Impulse complete: charge all active HW units the Impulse's max MF and open Impulse-end DFF windows per Location. */
function endImpulse(ctx: Ctx) {
  const st = hwState(ctx)!;
  const max = Math.max(0, ...st.units.map((u) => (st.spent[u] ?? 0) - (st.startSpent[u] ?? 0)));
  const spent = { ...st.spent };
  for (const u of st.units) spent[u] = (st.startSpent[u] ?? spent[u] ?? 0) + max;
  const locs = [
    ...new Set(
      st.units
        .map((u) => {
          const p = ctx.state.pieces[u];
          return p && p.loc.kind === 'hex' ? locOf(ctx.state, p) : null;
        })
        .filter((l): l is LocId => !!l),
    ),
  ].sort();
  ctx.emit('asl.hw.impulse', { impulse: st.impulse, mf: max, units: st.units });
  setState(ctx, { ...st, spent, dff: locs });
  nextWindow(ctx);
}

/** The halted MoveState for a Human Wave Location's Impulse-end Defensive First Fire window. */
export function hwWindowState(env: QueryEnv, loc: LocId): MoveState | null {
  const st = hwState(env);
  if (!st) return null;
  const units = st.units.filter((u) => {
    const p = env.state.pieces[u];
    return !!p && p.loc.kind === 'hex' && locOf(env.state, p) === loc;
  });
  if (units.length === 0) return null;
  const max = Math.max(1, ...units.map((u) => (st.spent[u] ?? 0) - (st.startSpent[u] ?? 0)));
  return {
    ...unitMove(env, st, units[0]!, loc),
    units,
    started: units,
    allowance: Object.fromEntries(units.map((u) => [u, st.allowance[u] ?? 0])),
    spent: Object.fromEntries(units.map((u) => [u, st.spent[u] ?? 0])),
    ...(st.dffFired?.[loc] ? { firedHere: st.dffFired[loc] } : {}),
    mfHere: max,
    hexesEntered: 1,
    halted: true,
    ending: true,
    stack: `hw${st.wave ?? 0}.${st.impulse}.${loc}`,
  };
}

/** Open the First Fire window for the next Human Wave Location, or start the next Impulse. */
function nextWindow(ctx: Ctx) {
  const st = hwState(ctx);
  if (!st?.dff) return;
  const [loc, ...rest] = st.dff;
  if (!loc) {
    setState(ctx, { ...st, dff: undefined, dffFired: undefined });
    startImpulse(ctx);
    return;
  }
  setState(ctx, { ...st, dff: rest });
  const ms = hwWindowState(ctx, loc);
  if (!ms) {
    nextWindow(ctx);
    return;
  }
  ctx.emit('sk1.move.state', { state: ms });
  moveInternals.offerFirstFire(ctx);
}

/** End the Human Wave: mark remaining active units moved, clear HumanWaveState, and resume the MPh. */
function endWave(ctx: Ctx) {
  const st = hwState(ctx);
  if (!st) return;
  for (const u of st.units) {
    const p = ctx.state.pieces[u];
    if (p && p.loc.kind === 'hex') setTags(ctx, u, { [T.moved]: true });
  }
  ctx.emit('asl.hw.ended', { side: st.side });
  setState(ctx, null);
  if (moveState(ctx)) ctx.emit('sk1.move.state', { state: null });
  reAsk(ctx);
}
