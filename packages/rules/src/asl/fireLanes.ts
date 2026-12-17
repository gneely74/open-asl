import type { Action, Ctx, HexId, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { hexOfLoc, locationsOf, locOf, type LocId } from '../common/location';
import { acrossSide, mod6 } from '../common/hexCorners';
import { defOf, isVehicleDef, statics } from '../common/pieces';
import { FP, iftColumn, isSwMg, weaponFp, weaponRange, type ApplyResultFn, type FireAttackCtx, type FireDeclaration, type FireMode, type ResolveFireFn } from '../sk1/fire';
import { P as MP, type FlushFn } from '../sk1/morale';
import { FIRST_FIRE, MOVE_AFTER_DEFENSIVE_FIRE, MOVE_BEFORE_FIRST_FIRE, MOVE_BEFORE_RESUME, movingInfo, pruneAfterAttack, resumeFirstFire, type MoveHoldFn } from '../sk1/movement';
import { firstFireTargets, moveLoc, moveState } from '../sk1/moveState';
import { drmNotes, fireMarker, isBroken, isGoodOrder, isMalf, isPinned, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { isCe } from '../sk3/status';
import { heightOf } from '../sk2/elevation';
import { noteOriginalDr } from '../common/dice';

/*
 * Fire Lanes (ASLRB A9.22, A9.221, A9.222, A9.223; the A9.22 FIRE LANES chart; A7.55, A7.81, A7.9, A8.21, A8.221, A4.63).
 * Full ASL only: no Starter Kit rulebook has them (`fire.laneIllegal` refuses every declaration there).
 * - Declaration (A9.22; official Q&A [An91]: "cannot await the outcome"): with a Defensive First Fire attack on a moving unit
 *   (`FireDeclaration.fireLane`, one lane per MG, never a Fire Lane FG), by a Good Order SW MG not marked First/Final Fire, not
 *   malfunctioned, "manned by unpinned Infantry" (a lone SMC is not fully manned; two SMC are, Q&A [Hadady]), at a same-level
 *   (B.5) target within its Normal Range, never TPBF, with a Hex Grain (or Alternate Hex Grain, A9.221) through the MG's hex and
 *   the target hex. Also as a Snap Shot (the grain through the hex entered; Q&A [K33] to A8.15 & A9.22). The MG fires with no
 *   ROF and is marked First Fire whatever its colored dr. No lane if that attack cowered, its LOS was blocked (Q&A [K33] to A6.11
 *   & A9.22) or the MG malfunctioned (A9.223).
 * - Placement (A9.22, A9.221) after the attack's result (the `fireLane` decision of its owner): a hex along that grain in or
 *   beyond the target hex; on an Alternate Hex Grain the side named (left/right) and the counter "in a hex with a hexspine that
 *   points directly back to the MG". It exerts FP in that hex's same-level Location and in every one between it and the MG,
 *   within the MG's Normal Range and in the LOS of its manning Infantry to the hex centre dot (Soft Hindrances never block it):
 *   "the FP column to the left of the FP column normally used by that MG's FP", doubled in the ADJACENT hex (A7.371 EX: a 7 FP
 *   HMG lays 4 FP). The counter may lie beyond Normal Range or a blocked hex, exerting nothing there (Q&A [K33]).
 * - Attack (A9.222): as Residual FP, after the Location's normal Residual FP, the lanes in order of their letters, before
 *   First Fire; each unit once per Location unless it later becomes more vulnerable (A8.2); "traced from its source": the Hard
 *   Hindrances between the MG and the Location are DRM, the Soft ones (brush, grain, SMOKE ...) are not; no CX, leader or hero
 *   DRM; never reduced by DRM (A8.26); no Cowering, no TPBF; not halved vs Dashing units (A4.63); "need not be made if [it]
 *   could cause no effect". An Original DR ≥ the MG's B# malfunctions it (A9.223, A8.221 EXC).
 * - Alternate Hex Grain Snap Shot (A9.221): a unit crossing a hexside along the lane's LOF to enter or leave a Location where it
 *   exerts FP may be attacked there as a Snap Shot (no TEM, FFNAM or FFMO of the hex entered; its FP not halved), offered in the
 *   DEFENDER's First Fire decision against the in-hex attack (taken when he passes); NA if the lane already attacked that unit
 *   in the Location it leaves; after it no in-hex attack by that lane unless the unit spends more MF there.
 * - Cancellation (A9.223, the chart): when the MG malfunctions or is eliminated, its manning Infantry is broken, pinned or
 *   eliminated or no longer holds it, an enemy unit enters its Location (an armored vehicle with no Vulnerable PRC excepted,
 *   A9.223 EXC), or the MPh ends; never voluntarily. Meanwhile the MG fires no more and its crew uses no Subsequent First Fire
 *   or FPF (official Q&A [An97] to A9.223: a squad that fired only the MG may still First Fire its own FP).
 * - Pillboxes (B30.34; A8.22): a lane exerts its FP in the non-pillbox Location of a pillbox hex only.
 * - Impulse movement (A9.222; Q&A [K33]): a lane laid during a Human Wave Impulse's end also attacks that Impulse's other
 *   Locations in its path whose First Fire window has passed (`asl/humanWave.ts`); those still to come meet it as they open.
 * Not here: a lane from a spray (Q&A [K33] to A8.15, A9.22 & A9.5), Continuous Slopes, Bypass targets at a hexside out of LOS of the
 * centre, intersecting lanes resolved in an order of the firer's choice (letter order here), night, Bore Sighting, Ammunition
 * Shortage, Impulse movement of vehicles (Armored Assault, D14.33), CC Reaction Fire (no vehicle Overrun), the CE DRM of the facing toward the MG (D5.3).
 */

export const FIRE_LANE_EXT = 'asl.fireLanes';
export const FIRE_LANE_DECISION = 'fireLane';
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** Soft Hindrances (A9.222 and the Index's "Fire Lane 'Soft' Hindrance"): never a DRM to a lane; SMOKE too (no terrain). */
const SOFT = /brush|grain|marsh|kunai|paddy|vineyard|hut|dust/;

export type LaneGrain = 'hex' | 'alt-left' | 'alt-right';
export interface LaneLoc {
  loc: LocId;
  fp: number;
}
export interface FireLane {
  id: string;
  side: SideId;
  mg: PieceId;
  /** The manning Infantry: its holder, and a second SMC firing it with him (A9.12). */
  crew: PieceId[];
  from: LocId;
  grain: LaneGrain;
  end: HexId;
  /** The grain's hexes from the MG (not included) to the counter. */
  path: HexId[];
  fp: number;
  /** The Locations where it exerts FP; the path's other hexes are gaps. */
  locs: LaneLoc[];
  /** An Alternate Hex Grain's hexsides along its LOF (A9.221): the two hexes flanking each. */
  lof: [HexId, HexId][];
  /** "<Location>|<unit>": the DRM it last attacked that unit there at (A8.2). */
  hit: Record<string, number>;
}
export interface PendingLane {
  mg: PieceId;
  side: SideId;
  target: LocId;
  crew: PieceId[];
}
export interface SnapOffer {
  lane: string;
  /** The lane Location whose FP the Snap Shot uses; the hexside crossed (hex entered first). */
  loc: LocId;
  hexside: [HexId, HexId];
  units: PieceId[];
  /** The lane Location the unit entered, where the in-hex attack is the alternative; null when it left the lane. */
  inHex: LocId | null;
}
export interface LaneState {
  lanes: FireLane[];
  declared?: PieceId[];
  pending?: PendingLane[];
  offers?: SnapOffer[];
}
export type FireLanePlaceAction = Action & { type: 'fireLane.place'; mg: PieceId; grain: LaneGrain; to: HexId };
export type FireLaneSnapAction = Action & { type: 'fireLane.snap' | 'fireLane.inHex'; lane: string };

export const laneState = (env: QueryEnv): LaneState => (env.state.ext[FIRE_LANE_EXT] as LaneState | undefined) ?? { lanes: [] };
export const fireLanes = (env: QueryEnv): FireLane[] => laneState(env).lanes;
const setState = (ctx: Ctx, state: LaneState) => ctx.emit('asl.fireLane.state', { state });

/** The grain's hexes from `from` (not included) to the map edge: a Hex Grain along hexside `k`, or an Alternate Hex Grain's zigzag. */
function walk(env: QueryEnv, from: HexId, grain: LaneGrain, k: number): HexId[] {
  const map = statics(env).map;
  const sides = grain === 'hex' ? [k] : grain === 'alt-left' ? [k, k + 1] : [k + 1, k];
  const out: HexId[] = [];
  let at: HexId | undefined = from;
  for (let i = 0; at && i < 80; i++) {
    at = acrossSide(map, at, mod6(sides[i % sides.length]!));
    if (at && map.hex(at)) out.push(at);
    else at = undefined;
  }
  return out;
}

/** Every grain through the MG's hex and the target hex, with the hexes the counter may go in (A9.22, A9.221). */
export function laneGrains(env: QueryEnv, mgHex: HexId, targetHex: HexId): { grain: LaneGrain; k: number; path: HexId[]; placements: HexId[] }[] {
  const out: { grain: LaneGrain; k: number; path: HexId[]; placements: HexId[] }[] = [];
  for (const grain of ['hex', 'alt-left', 'alt-right'] as LaneGrain[]) {
    for (let k = 0; k < 6; k++) {
      const path = walk(env, mgHex, grain, k);
      const at = path.indexOf(targetHex);
      if (at < 0) continue;
      // An Alternate Hex Grain's counter goes in a hex whose hexspine points back to the MG: every second hex of the zigzag.
      const placements = path.filter((_h, i) => i >= at && (grain === 'hex' || (i + 1) % 2 === 0));
      if (placements.length) out.push({ grain, k, path, placements });
    }
  }
  return out;
}

const holderOf = (env: QueryEnv, mg: PieceId): Piece | null => {
  const w = env.state.pieces[mg];
  return w && w.loc.kind === 'held' ? (env.state.pieces[w.loc.by] ?? null) : null;
};

/** Why `mg` may not lay a Fire Lane with `decl`, or null (A9.22; the chart's "Not allowed if"). */
export function mgLaneIllegal(env: QueryEnv, decl: FireDeclaration, mg: PieceId, mode: FireMode): string | null {
  if (env.state.phase !== 'MPh' || !moveState(env)) return 'A Fire Lane is declared only with Defensive First Fire at a moving unit (ASLRB A9.22)';
  if (mode !== 'first') return 'A Fire Lane comes only with an original Defensive First Fire attack, never Subsequent First Fire or FPF (ASLRB A9.22)';
  if (decl.spray !== undefined) return 'A Fire Lane from Spraying Fire is not built here';
  if (!decl.sw.includes(mg) || !isSwMg(env, mg)) return `${mg}: only a SW MG firing in the attack lays a Fire Lane (ASLRB A9.22)`;
  const w = pieceOf(env, mg);
  if (isMalf(w)) return `${mg} is malfunctioned (ASLRB A9.22)`;
  const m = fireMarker(w);
  if (m === 'first' || m === 'final') return `${mg} is already marked ${m === 'first' ? 'First' : 'Final'} Fire (ASLRB A9.22)`;
  const holder = holderOf(env, mg);
  if (!holder) return `${mg} is not manned`;
  if (isBroken(holder) || !isGoodOrder(env, holder) || isPinned(holder)) return `${mg}: its manning Infantry must be Good Order and unpinned (ASLRB A9.22, A7.81)`;
  if (smc(env, holder)) {
    const helper = decl.mgHelpers?.[mg];
    if (!helper) return `${mg}: a lone SMC does not fully man a MG (ASLRB A9.22)`;
    if (isPinned(pieceOf(env, helper))) return `${mg}: its manning Infantry must be unpinned (ASLRB A9.22, A7.81)`;
  } else if (!mmc(env, holder)) return `${mg} is not manned by Infantry`;
  const from = locOf(env.state, w)!;
  const map = statics(env).map;
  const dist = map.distance(hexOfLoc(from), hexOfLoc(decl.target));
  if (dist === 0) return 'No Fire Lane at TPBF (ASLRB A9.22)';
  if (dist > weaponRange(env, mg)) return `Beyond ${mg}'s Normal Range (${weaponRange(env, mg)}) (ASLRB A9.22)`;
  if (heightOf(env, from) !== heightOf(env, decl.target)) return 'A Fire Lane needs a target at the MG\'s own level (ASLRB A9.22, B.5)';
  if (!laneGrains(env, hexOfLoc(from), hexOfLoc(decl.target)).length) return 'No Hex Grain or Alternate Hex Grain runs through the MG\'s hex and the target hex (ASLRB A9.22, A9.221)';
  return null;
}

/** Why the declaration's lanes may not be laid, or null. */
export function laneIllegal(env: QueryEnv, decl: FireDeclaration, mode: FireMode): string | null {
  const mgs = decl.fireLane ?? [];
  if (new Set(mgs).size < mgs.length) return 'Each MG lays its own Fire Lane (ASLRB A9.22)';
  if (laneState(env).lanes.length + mgs.length > LETTERS.length) return 'No Fire Lane counter left';
  for (const mg of mgs) {
    const why = mgLaneIllegal(env, decl, mg, mode);
    if (why) return why;
  }
  return null;
}

/** The lane a MG would lay with `grain` to counter hex `to`: its Locations and FP (A9.22, A9.221). */
export function computeLane(env: QueryEnv, p: PendingLane, grain: LaneGrain, to: HexId): Omit<FireLane, 'id'> | null {
  const w = env.state.pieces[p.mg];
  const holder = holderOf(env, p.mg);
  if (!w || !holder) return null;
  const from = locOf(env.state, w)!;
  const mgHex = hexOfLoc(from);
  const g = laneGrains(env, mgHex, hexOfLoc(p.target)).find((x) => x.grain === grain && x.placements.includes(to));
  if (!g) return null;
  const path = g.path.slice(0, g.path.indexOf(to) + 1);
  const map = statics(env).map;
  const range = weaponRange(env, p.mg);
  const height = heightOf(env, from);
  const crewLoc = locOf(env.state, holder)!;
  const col = iftColumn(env, weaponFp(env, p.mg), 1) ?? 0;
  const locs: LaneLoc[] = [];
  for (const hex of path) {
    const dist = map.distance(mgHex, hex);
    if (dist > range) continue;
    // Its same-level Location; never a pillbox (B30.34, A8.22).
    const loc = locationsOf(env, hex).find((l) => !l.endsWith(':pb') && heightOf(env, l) === height);
    if (!loc) continue;
    const los = env.query('los.trace', { from: crewLoc, to: loc }, { clear: true, hindrance: 0, parts: [] });
    if (!los.clear) continue;
    if (col > 0) locs.push({ loc, fp: dist === 1 ? col * 2 : col });
  }
  let lof: [HexId, HexId][] = [];
  if (grain !== 'hex') {
    const other = walk(env, mgHex, grain === 'alt-left' ? 'alt-right' : 'alt-left', g.k);
    lof = path.flatMap((h, i): [HexId, HexId][] => ((i + 1) % 2 === 1 && other[i] && other[i] !== h ? [[h, other[i]!]] : []));
  }
  return { side: p.side, mg: p.mg, crew: p.crew, from, grain, end: to, path, fp: col, locs, lof, hit: {} };
}

/** The placements open to the next pending lane, for `legal()`. */
export function lanePlacements(env: QueryEnv): { mg: PieceId; grain: LaneGrain; to: HexId }[] {
  const p = laneState(env).pending?.[0];
  if (!p) return [];
  const w = env.state.pieces[p.mg];
  if (!w) return [];
  const from = hexOfLoc(locOf(env.state, w)!);
  const out: { mg: PieceId; grain: LaneGrain; to: HexId }[] = [];
  const seen = new Set<string>();
  for (const g of laneGrains(env, from, hexOfLoc(p.target))) {
    for (const to of g.placements) {
      const key = `${g.grain}|${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ mg: p.mg, grain: g.grain, to });
    }
  }
  return out;
}

/** The Hard Hindrances between the lane's MG and `loc`, each with its DRM (A9.222: Soft Hindrances and SMOKE are no DRM to it). */
export function laneHindrances(env: QueryEnv, lane: Pick<FireLane, 'from'>, loc: LocId): { terrain: string; drm: number }[] {
  const los = env.query('los.trace', { from: lane.from, to: loc }, { clear: true, hindrance: 0, parts: [] });
  return los.parts.filter((p) => !!p.terrain && !SOFT.test(p.terrain) && p.drm > 0).map((p) => ({ terrain: p.terrain!, drm: p.drm }));
}

/** The lane Hard Hindrance DRM between the MG and `loc` (A9.222). */
function hardHindrance(env: QueryEnv, lane: FireLane, loc: LocId): number {
  return laneHindrances(env, lane, loc).reduce((s, p) => s + p.drm, 0);
}

/** Attack `units` in `loc` with a lane (A9.222), or as its Snap Shot at `snap` (A9.221). */
function laneAttack(ctx: Ctx, laneId: string, loc: LocId, units: PieceId[], snap?: [HexId, HexId]) {
  const ms = moveState(ctx);
  const st = laneState(ctx);
  const lane = st.lanes.find((l) => l.id === laneId);
  const at = lane?.locs.find((l) => l.loc === loc);
  if (!lane || !at || !ms) return;
  const attack: FireAttackCtx = {
    mode: 'first',
    side: lane.side,
    target: loc,
    parts: [],
    targets: units.filter((u) => ctx.state.pieces[u]?.loc.kind === 'hex'),
    moving: movingInfo(ctx, ms),
    hindrance: hardHindrance(ctx, lane, loc),
    residual: true,
    ...(snap ? { snap } : {}),
  };
  if (attack.targets.length === 0 || attack.targets.every((unit) => ctx.query('fire.immune', { attack, unit }, false))) return;
  const drmRes = ctx.explain('fire.drm', { attack }, 0);
  const drm = drmRes.value;
  if (!snap && attack.targets.every((u) => lane.hit[`${loc}|${u}`] !== undefined && lane.hit[`${loc}|${u}`]! <= drm)) return;
  const roll = ctx.roll(`Fire Lane ${lane.id} ${at.fp} FP in ${loc}${snap ? ' (Snap Shot)' : ''}`);
  // The Fire Lane's owner makes its Residual FP attack (ASLRB A9.22, A14.1).
  noteOriginalDr(ctx, roll, 'IFT', lane.side);
  const column = iftColumn(ctx, at.fp);
  ctx.emit('sk1.fire.attack', {
    attack: { mode: 'first', target: loc, parts: [], ...(snap ? { snap } : {}) },
    from: [lane.from],
    fp: at.fp,
    column,
    dr: roll.dice as [number, number],
    drm,
    cowered: false,
    explain: [{ id: 'asl.fireLane', label: `Fire Lane ${lane.id} (${lane.mg}) ${at.fp} FP${snap ? ', Snap Shot at the hexside, not halved (A9.221)' : ''}` }, ...drmNotes(drmRes)],
  });
  const hit = { ...lane.hit };
  // After a Snap Shot it is not attacked again in the Location entered unless it spends more MF there (A9.221): the in-hex
  // attack is recorded as made.
  const entered = ms ? moveLoc(ms) : null;
  for (const u of attack.targets) {
    hit[`${loc}|${u}`] = drm;
    if (snap && entered && lane.locs.some((l) => l.loc === entered)) hit[`${entered}|${u}`] = -99;
  }
  setState(ctx, { ...laneState(ctx), lanes: laneState(ctx).lanes.map((l) => (l.id === lane.id ? { ...l, hit } : l)) });
  if (column !== null) ctx.proc<ApplyResultFn>(FP.applyResult)(ctx, attack, column, roll.total + drm, {});
  // "The MG malfunctions whenever its Fire Lane Residual FP attack DR is also an Original Malfunction DR" (A9.223).
  const holder = holderOf(ctx, lane.mg);
  const b = ctx.query('sw.breakdown', { sw: lane.mg, ...(holder ? { user: holder.id } : {}) }, 12) ?? 12;
  if (roll.total >= b && ctx.state.pieces[lane.mg] && !isMalf(pieceOf(ctx, lane.mg))) {
    ctx.emit('asl.fireLane.malfunction', { lane: lane.id, mg: lane.mg, dr: roll.total });
    setTags(ctx, lane.mg, { malf: true });
  }
  ctx.proc<FlushFn>(MP.flushLeaderLoss)(ctx);
}

/** A lane's Residual FP attack on `units` in `loc`, the moving stack there (a Human Wave Location's, A9.222). */
export const fireLaneAttackAt = (ctx: Ctx, laneId: string, loc: LocId, units: PieceId[]) => laneAttack(ctx, laneId, loc, units);

/** Cancel every lane that no longer stands (A9.223). */
function checkLanes(ctx: Ctx) {
  const st = laneState(ctx);
  if (!st.lanes.length) return;
  const keep: FireLane[] = [];
  for (const l of st.lanes) {
    const w = ctx.state.pieces[l.mg];
    const holder = holderOf(ctx, l.mg);
    let why: string | null = null;
    /** The unit the cause names, for the log to name it. */
    let unit: PieceId | null = null;
    if (!w || w.loc.kind === 'eliminated') why = 'the MG was eliminated';
    else if (isMalf(w)) why = 'the MG malfunctioned';
    else if (!holder || !l.crew.includes(holder.id)) why = 'the MG is no longer manned';
    else {
      for (const c of l.crew) {
        const p = ctx.state.pieces[c];
        if (!p || p.loc.kind === 'eliminated') why = `${c} was eliminated`;
        else if (isBroken(p)) why = `${c} broke`;
        else if (isPinned(p)) why = `${c} was pinned`;
        if (why) {
          unit = c;
          break;
        }
      }
      if (!why) {
        // An enemy unit entering its Location: a TPBF situation (A8.312), except an armored vehicle with no Vulnerable PRC.
        const at = locOf(ctx.state, w);
        const enemy = Object.values(ctx.state.pieces).find((p) => p.side !== l.side && p.loc.kind === 'hex' && locOf(ctx.state, p) === at && !(isVehicleDef(defOf(ctx, p)) && !isCe(p)));
        if (enemy) {
          why = `${enemy.id} entered its Location`;
          unit = enemy.id;
        }
      }
    }
    if (why) ctx.emit('asl.fireLane.cancelled', { lane: l.id, mg: l.mg, reason: why, ...(unit ? { unit } : {}) });
    else keep.push(l);
  }
  if (keep.length !== st.lanes.length) setState(ctx, { ...st, lanes: keep, ...(st.offers ? { offers: st.offers.filter((o) => keep.some((l) => l.id === o.lane)) } : {}) });
}

/** The Snap Shot offers of the stack's latest step across an Alternate Hex Grain lane's LOF (A9.221). */
function snapOffers(env: QueryEnv, units: PieceId[]): SnapOffer[] {
  const ms = moveState(env);
  if (!ms?.hex) return [];
  const here = moveLoc(ms)!;
  const side = env.query('fire.snapSide', { target: here }, null);
  if (!side) return [];
  const [entered, left] = side;
  const out: SnapOffer[] = [];
  for (const l of laneState(env).lanes) {
    if (l.side === env.state.attacker || l.grain === 'hex') continue;
    if (!l.lof.some(([a, b]) => (a === entered && b === left) || (a === left && b === entered))) continue;
    const inLoc = l.locs.find((x) => hexOfLoc(x.loc) === entered && x.loc === here);
    const outLoc = l.locs.find((x) => hexOfLoc(x.loc) === left);
    const fpLoc = inLoc ?? outLoc;
    if (!fpLoc) continue;
    // NA if this lane already attacked the unit in the Location it is leaving.
    const fresh = units.filter((u) => !(outLoc && l.hit[`${outLoc.loc}|${u}`] !== undefined));
    if (!fresh.length) continue;
    out.push({ lane: l.id, loc: fpLoc.loc, hexside: [entered, left], units: fresh, inHex: inLoc ? here : null });
  }
  return out;
}

/** Resolve an offer: its Snap Shot, or (`inHex`) the attack in the Location entered. */
function settleOffer(ctx: Ctx, o: SnapOffer, snap: boolean) {
  const st = laneState(ctx);
  setState(ctx, { ...st, offers: (st.offers ?? []).filter((x) => x !== o && x.lane !== o.lane) });
  if (snap) laneAttack(ctx, o.lane, o.loc, o.units, o.hexside);
  else if (o.inHex) laneAttack(ctx, o.lane, o.inHex, o.units);
}

export const aslFireLanesModule: RuleModule = {
  id: 'asl.fireLanes',
  ref: 'ASLRB A9.22, A9.221, A9.222, A9.223',
  summary: 'Fire Lanes: declared with a MG\'s Defensive First Fire, placed after its result, Residual FP along a grain until cancelled.',
  requires: ['sk1.fire', 'sk1.movement'],
  install(r) {
    r.event<{ state: LaneState }>({
      type: 'asl.fireLane.state',
      apply(d, p) {
        const s = p.state;
        if (!s.lanes.length && !s.declared?.length && !s.pending?.length && !s.offers?.length) delete d.ext[FIRE_LANE_EXT];
        else d.ext[FIRE_LANE_EXT] = s;
      },
    });
    r.event<{ lane: FireLane }>({ type: 'asl.fireLane.placed', apply() {} });
    r.event<{ lane: string; mg: PieceId; reason: string; unit?: PieceId }>({ type: 'asl.fireLane.cancelled', apply() {} });
    r.event<{ mg: PieceId; reason: string }>({ type: 'asl.fireLane.none', apply() {} });
    r.event<{ lane: string; mg: PieceId; dr: number }>({ type: 'asl.fireLane.malfunction', apply() {} });

    r.contribute({ id: 'asl.fireLane.illegal', query: 'fire.laneIllegal', ref: 'ASLRB A9.22', apply: (_v, { decl, mode }, env) => laneIllegal(env, decl, mode) });
    r.contribute({
      id: 'asl.fireLane.options',
      query: 'fire.laneOptions',
      ref: 'ASLRB A9.22',
      apply: (v, { decl, mode }, env) => {
        if (mode !== 'first' || decl.fireLane) return v;
        const out = [...v];
        for (const mg of decl.sw) if (isSwMg(env, mg) && !laneIllegal(env, { ...decl, fireLane: [mg] }, mode)) out.push({ ...decl, fireLane: [mg] });
        return out;
      },
    });
    // While a lane stands its MG fires no more and its crew uses no SFF/FPF (A9.22, A9.223; Q&A [An97]); a Snap Shot offer is
    // settled before any other Defensive First Fire.
    r.contribute({
      id: 'asl.fireLane.restrictions',
      query: 'fire.illegal',
      layer: 50,
      ref: 'ASLRB A9.22, A9.223',
      apply: (v, { decl, mode }, env) => {
        if (v) return v;
        const st = laneState(env);
        if (!st.lanes.length) return null;
        for (const l of st.lanes) {
          if (decl.sw.includes(l.mg)) return `${l.mg} has laid Fire Lane ${l.id}: it fires no more until the DFPh unless the lane is cancelled (ASLRB A9.22)`;
          if (mode === 'subsequentFirst' || mode === 'fpf') {
            const firers = [...decl.units, ...decl.sw.map((s) => holderOf(env, s)?.id).filter((x): x is PieceId => !!x)];
            const crew = firers.find((f) => l.crew.includes(f));
            if (crew) return `${crew} mans Fire Lane ${l.id}: no Subsequent First Fire or FPF until it is cancelled (ASLRB A9.22, A9.223)`;
          }
        }
        if (st.offers?.length && env.state.phase === 'MPh') return `Settle Fire Lane ${st.offers[0]!.lane} first: its Snap Shot or the attack in the hex (ASLRB A9.221)`;
        return null;
      },
    });
    // A MG declaring a lane keeps no ROF: it is marked First Fire whatever its colored dr (A9.22).
    r.contribute({ id: 'asl.fireLane.noRof', query: 'sw.rof', ref: 'ASLRB A9.22', apply: (v, { sw }, env) => (laneState(env).declared?.includes(sw) ? 0 : v) });
    r.contribute({ id: 'asl.fireLane.offered', query: 'move.firstFireAvailable', ref: 'ASLRB A9.221', apply: (v, _c, env) => v || !!laneState(env).offers?.length });

    r.procedure<ResolveFireFn>(FP.resolve, (next) => (ctx, decl, mode, opts) => {
      if (!decl.fireLane?.length) return next!(ctx, decl, mode, opts);
      const mgs = [...decl.fireLane];
      setState(ctx, { ...laneState(ctx), declared: mgs });
      const out = next!(ctx, decl, mode, opts);
      const st = laneState(ctx);
      const pending = [...(st.pending ?? [])];
      for (const mg of mgs) {
        const w = ctx.state.pieces[mg];
        const holder = holderOf(ctx, mg);
        const why = out.cowered
          ? 'the attack cowered'
          : out.column === null
            ? 'the attack was not resolved (no LOS)'
            : !w || w.loc.kind === 'eliminated' || isMalf(w) || out.malfunctioned.includes(mg)
              ? 'the MG malfunctioned'
              : !holder || isBroken(holder) || isPinned(holder)
                ? 'its manning Infantry is no longer unpinned and Good Order'
                : null;
        if (why) ctx.emit('asl.fireLane.none', { mg, reason: `${why} (ASLRB A9.22, A9.223)` });
        else pending.push({ mg, side: w!.side, target: decl.target, crew: [holder!.id, ...(decl.mgHelpers?.[mg] ? [decl.mgHelpers[mg]!] : [])] });
      }
      const { declared: _d, ...rest } = st;
      setState(ctx, { ...rest, ...(pending.length ? { pending } : { pending: undefined }) });
      return out;
    });
    // After the attack's result: the DEFENDER places each lane before the next opportunity is offered (A9.22).
    r.procedure<MoveHoldFn>(MOVE_AFTER_DEFENSIVE_FIRE, (next) => (ctx) => {
      const p = laneState(ctx).pending?.[0];
      if (!p) return next!(ctx);
      ctx.pushDecision({ kind: FIRE_LANE_DECISION, owner: p.side, deadlineClass: 'interrupt', data: { mg: p.mg, target: p.target } });
      return true;
    });
    r.action<FireLanePlaceAction>({
      type: 'fireLane.place',
      decisionKinds: [FIRE_LANE_DECISION],
      legal: (env) => lanePlacements(env).map((x) => ({ type: 'fireLane.place' as const, ...x })),
      validate(env, a) {
        const p = laneState(env).pending?.[0];
        if (!p || p.mg !== a.mg) return 'No Fire Lane of that MG to place';
        if (!lanePlacements(env).some((x) => x.grain === a.grain && x.to === a.to)) return `${a.to} is not along a ${a.grain === 'hex' ? 'Hex Grain' : 'Alternate Hex Grain'} through the MG's hex and its target, in or beyond the target hex (ASLRB A9.22, A9.221)`;
        return null;
      },
      resolve(ctx, a) {
        const st = laneState(ctx);
        const p = st.pending![0]!;
        const used = new Set(st.lanes.map((l) => l.id));
        const id = LETTERS.find((x) => !used.has(x))!;
        const body = computeLane(ctx, p, a.grain, a.to);
        const rest = st.pending!.slice(1);
        if (body) {
          const lane: FireLane = { id, ...body };
          setState(ctx, { ...st, lanes: [...st.lanes, lane], pending: rest.length ? rest : undefined });
          ctx.emit('asl.fireLane.placed', { lane });
        } else setState(ctx, { ...st, pending: rest.length ? rest : undefined });
        ctx.popDecision();
        if (rest.length) ctx.pushDecision({ kind: FIRE_LANE_DECISION, owner: rest[0]!.side, deadlineClass: 'interrupt', data: { mg: rest[0]!.mg, target: rest[0]!.target } });
        else resumeFirstFire(ctx);
      },
    });

    // The lanes attack after the Location's normal Residual FP and before First Fire (A9.222); a crossing of an Alternate
    // Hex Grain's LOF is offered as a Snap Shot first (A9.221).
    r.procedure<MoveHoldFn>(MOVE_BEFORE_FIRST_FIRE, (next) => (ctx) => {
      checkLanes(ctx);
      const ms = moveState(ctx);
      if (!ms?.hex || !laneState(ctx).lanes.length) return next!(ctx);
      const here = moveLoc(ms)!;
      const units = firstFireTargets(ctx, ms);
      const offers = snapOffers(ctx, units);
      for (const l of [...laneState(ctx).lanes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (l.side === ctx.state.attacker || offers.some((o) => o.lane === l.id)) continue;
        if (!l.locs.some((x) => x.loc === here)) continue;
        laneAttack(ctx, l.id, here, units);
        checkLanes(ctx);
        if (!pruneAfterAttack(ctx)) {
          resumeFirstFire(ctx);
          return true;
        }
      }
      if (offers.length) setState(ctx, { ...laneState(ctx), offers });
      return next!(ctx);
    });
    for (const type of ['fireLane.snap', 'fireLane.inHex'] as const) {
      r.action<FireLaneSnapAction>({
        type,
        decisionKinds: [FIRST_FIRE],
        legal: (env) => (laneState(env).offers ?? []).filter((o) => type === 'fireLane.snap' || o.inHex).map((o) => ({ type, lane: o.lane })),
        validate: (env, a) => ((laneState(env).offers ?? []).some((o) => o.lane === a.lane && (type === 'fireLane.snap' || o.inHex)) ? null : 'No such Fire Lane choice now'),
        resolve(ctx, a) {
          const o = laneState(ctx).offers!.find((x) => x.lane === a.lane)!;
          settleOffer(ctx, o, type === 'fireLane.snap');
          checkLanes(ctx);
          ctx.popDecision();
          resumeFirstFire(ctx);
        },
      });
    }
    // Passed over: the in-hex attack (A9.221 "the normal in-hex attack").
    r.procedure<MoveHoldFn>(MOVE_BEFORE_RESUME, (next) => (ctx) => {
      const offers = laneState(ctx).offers ?? [];
      if (offers.length) {
        for (const o of offers) settleOffer(ctx, o, false);
        checkLanes(ctx);
        pruneAfterAttack(ctx);
      }
      return next!(ctx);
    });

    // Cancellation as things happen (A9.223), and at the end of the MPh.
    for (const event of ['piece.tagged', 'piece.eliminated', 'piece.moved']) {
      r.on({ id: `asl.fireLane.check.${event}`, event, handler: (ctx) => checkLanes(ctx) });
    }
    r.on<{ phase: string }>({
      id: 'asl.fireLane.mphEnd',
      event: 'turn.phaseEnded',
      handler(ctx, ev) {
        if (ev.payload.phase !== 'MPh') return;
        const st = laneState(ctx);
        if (!st.lanes.length && !st.pending?.length && !st.offers?.length) return;
        for (const l of st.lanes) ctx.emit('asl.fireLane.cancelled', { lane: l.id, mg: l.mg, reason: 'the MPh ended' });
        setState(ctx, { lanes: [] });
      },
    });
  },
};
