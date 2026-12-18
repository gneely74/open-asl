import type { Ctx, GameEvent, Piece, PieceId, QueryEnv, RuleModule, SideId } from '@asl/engine';
import { byId, otherSide, statics, swHeldBy } from '../common/pieces';
import { cornerHexes, cornerOffset, sideHex } from '../common/hexCorners';
import { adjacentLocs, hexOfLoc, levelOfLoc, locOf, parseLoc, type LocId } from '../common/location';
import { hexPixel } from '../common/map';
import { FP, attackFp, couldInflictNmc, type ApplyResultFn, type FireAttackCtx } from '../sk1/fire';
import { moveLoc } from '../sk1/moveState';
import { inMelee, isBroken, mmc, pieceOf, setTags, smc } from '../sk1/status';
import { isHidden } from '../sk2/status';
import { isCe, isImmobile, isWreck, vehicle } from '../sk3/status';
import { isConcealed } from '../sk4/status';
import { blazeAt } from './fire';
import { isPillboxLoc } from './fortifications';
import { isBerserk, isHeroLike } from './heatOfBattle';

/**
 * Encirclement (ASLRB A7.7, A7.71, A7.72; B30.32, A10.532).
 *
 * By fire (A7.7, A7.71): Infantry (or the Vulnerable PRC of an Immobile vehicle) "fired upon consecutively during the same
 * PFPh, DFPh (not MPh), or AFPh by two or more non-Aerial units using their inherent-FP/SW/ordnance/vehicular-armament at
 * ≤ Normal Range" is Encircled when the firers' LOS enter its Location "a) through opposite hexspines; b) with exactly three
 * target-hex vertices between them in both clockwise and counter clockwise directions; or c) through any three
 * non-contiguous hexsides", or from the Locations directly above and below it. Readings:
 * - Geometry: each LOS enters through a hexside (its middle) or along a hexspine (its vertex); the Location is Encircled when
 *   no open arc wider than 180° is left between the entries. That gives (a), (b) and (c) exactly, every A7.7 diagram (a
 *   hexspine never counts as both its hexsides: "Not Encircled", upper-left vertex and bottom hexside) and the EX (U2's
 *   hexspine with both the S4-T3 and T4-T3 hexsides). A vertical LOF pairs only with the other vertical one; TPBF from inside
 *   the Location enters through nothing. A FG's every firing Location counts (A7.71).
 * - "Consecutively": any attack the same side makes at another target ends the chain; a Spraying Fire attack is an attack on
 *   each of its Locations (Q&A [K33] to A7.55 & A9.52), so it continues the chain of both.
 * - Valid fire: "ordnance weapons must secure a hit on the target, and other firers must exert enough FP (taking the
 *   possibility of Cowering into account) to possibly inflict at least a NMC result on the target". Only the firers within
 *   Normal Range (ordnance and IFE: 16 hexes or less, A10.532) count, their FP alone (Q&A [VFTT 18 Sep 1998]); the test is per
 *   unit, and one unit must be within reach of every attack whose direction counts for it (Q&A [K33]: two units each NMC-able
 *   from one side only are not Encircled). An attack that is not valid fire adds nothing but does not end the chain.
 * - It is judged after the attack's To Hit and before its results, so the morale drop "to both the attack that sealed its
 *   Encirclement and any other attacks made against that Location" applies to the sealing attack too.
 * - "/Melee": units of either side in Melee in the Location are Encircled with it. Never a pillbox or its contents (B30.32).
 * - Hidden units (A12.3: "Hidden Status is considered the equal of concealment") are Encircled like any other; the record is
 *   shown to the encircling side only while a unit it can see is affected, or once the drop has changed a check's result.
 *
 * Upper levels (A7.72): a unit on an upper building level "that cannot trace a path free of an unbroken, armed, unconcealed
 * enemy unit/Blaze to ground level through ... Locations it could legally traverse" is Encircled at once, in any phase (Q&A
 * [K33] to A7.7 & A7.72), and freed "the instant such a path can be traced". The path runs through the building's own
 * ADJACENT Locations (its floors and stairwells, B23.25, B23.422) down to a free ground-level Location. Recomputed after every
 * piece event, as Control is. Scaling (B23.424) is not built.
 *
 * Effects (A7.7; A10.532; C5 case L): one morale level lower against attacks on the Location (not Rally, PAATC, NTC or a
 * Leader Loss check, official Q&A [An96]; nor the firer's own FPF NMC); +1 to the IFT DR of any attack with an Encircled firer
 * (not Residual FP or a Fire Lane; a Placed DC's when its placer was Encircled), lowering the Residual FP left (A8.26), +1 To
 * Hit for ordnance; the MF/MP cost of the first Location entered from it doubled "after all modification" in any phase (an
 * advance costing more than the unit's MF pins it and makes it CX, official Q&A [J1] to A7.7, A4.134); no Interdiction. The
 * counter stays until every unit it affects has left, even for a moment, or is eliminated; a unit of that side entering it
 * is Encircled at once. Encircled twice: no further penalty.
 * An Encircled broken unit with no Fanatic status surrenders in the RtPh (A20.21, `asl/surrender.ts`).
 * Berserk and heroic units (a hero or a heroic leader, A15.2, A15.21) are never Encircled: the drop reaches "every
 * non-berserk, non-heroic enemy/Melee Personnel unit", the counter stays "until they all leave the Location ..., become
 * berserk/heroic, are eliminated, or are captured" (A7.7), and A7.72 applies "to any non-heroic/non-berserk unit". So such a
 * unit adds nothing to the units a seal needs, keeps no counter alive by staying, and takes none of the effects.
 * Not built: the Japanese exception (G1.62), cellars, Scaling.
 */

export const ENC_EXT = 'asl.encirclement';
export const ENC_CHAIN_EXT = 'asl.encircleChain';
export const ENCIRCLED_EVENT = 'asl.encircled';
export const ENCIRCLE_ENDED_EVENT = 'asl.encircle.ended';
export const ENCIRCLE_SHOWN_EVENT = 'asl.encircle.shown';

/** An Encircled Location: the side whose units it affects; `shown`: the drop changed a result while they were unseen. */
export interface EncircledLoc {
  side: SideId;
  shown?: true;
}
export interface EncirclementState {
  /** By fire (A7.7), per Location. */
  fire: Record<LocId, EncircledLoc>;
  /** Upper levels (A7.72), per Location: the side whose units there have no path down. */
  upper: Record<LocId, SideId>;
}

/** One entry of a LOS into the target Location: a direction in twelfths of a turn (even: a vertex, odd: a hexside), or vertical. */
export type EntryDir = number | 'above' | 'below';
export interface ChainEntry {
  dirs: EntryDir[];
  /** The units in the Location the attack could NMC (an ordnance hit: those it hit). */
  units: PieceId[];
  /** The firers within Normal Range. */
  by: PieceId[];
}
export interface EncircleChain {
  phase: string;
  side: SideId;
  targets: Record<LocId, ChainEntry[]>;
}

export interface EncircledEvent {
  loc: LocId;
  side: SideId;
  kind: 'fire' | 'upper';
  /** By fire: each entry that counted, named by the hex across its hexside, the two hexes at its vertex, or 'above'/'below'. */
  entries?: { via: string; by: PieceId[] }[];
  /** No unit the encircling side can see is affected: shown to that side only once it is. */
  unseen?: true;
}
export interface EncircleEndedEvent {
  loc: LocId;
  side: SideId;
  kind: 'fire' | 'upper';
  reason: string;
}

const EMPTY: EncirclementState = { fire: {}, upper: {} };
export const encirclementState = (env: QueryEnv): EncirclementState => (env.state.ext[ENC_EXT] as EncirclementState | undefined) ?? EMPTY;
export const encircleChain = (env: QueryEnv): EncircleChain | undefined => env.state.ext[ENC_CHAIN_EXT] as EncircleChain | undefined;

const FIRE_PHASES = new Set(['PFPh', 'DFPh', 'AFPh']);
const CHAIN_MODES = new Set(['prep', 'final', 'advancing']);

const isPersonnel = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p);
/** The Vulnerable PRC of an Immobile vehicle (A7.7): a CE crew of an immobilized or bogged vehicle, not a wreck. */
const prcEncirclable = (env: QueryEnv, p: Piece) => !!vehicle(env, p) && isCe(p) && isImmobile(p) && !isWreck(p);

/** Personnel an Encirclement can reach: not berserk, not heroic (A7.7 "every non-berserk, non-heroic ... Personnel unit"; A7.72). */
const encirclablePersonnel = (env: QueryEnv, p: Piece) => isPersonnel(env, p) && !isBerserk(p) && !isHeroLike(env, p);

/** Whether `p`, in Location `loc`, is affected by an Encirclement of `side` units there (A7.7 "enemy/Melee"). */
function affectedBy(env: QueryEnv, p: Piece, loc: LocId, side: SideId): boolean {
  if (p.loc.kind !== 'hex' || locOf(env.state, p) !== loc) return false;
  if (isPersonnel(env, p)) return encirclablePersonnel(env, p) && (p.side === side || inMelee(env, loc));
  return p.side === side && prcEncirclable(env, p);
}

/** The units an Encirclement of Location `loc` would affect for `side`. */
function encirclableAt(env: QueryEnv, loc: LocId, side: SideId): Piece[] {
  if (isPillboxLoc(loc)) return [];
  return Object.values(env.state.pieces)
    .filter((p) => affectedBy(env, p, loc, side))
    .sort(byId);
}

/** Whether unit `id` is Encircled now (A7.7 by fire, A7.72 upper level). */
export function isEncircled(env: QueryEnv, id: PieceId): boolean {
  const p = env.state.pieces[id];
  if (!p || p.loc.kind !== 'hex') return false;
  const loc = locOf(env.state, p)!;
  const st = encirclementState(env);
  const f = st.fire[loc];
  if (f && affectedBy(env, p, loc, f.side)) return true;
  return st.upper[loc] === p.side && encirclablePersonnel(env, p);
}

/** Whether a stack of `side` leaving Location `loc` pays double for its first Location (A7.7). */
export const encircledLoc = (env: QueryEnv, loc: LocId, side: SideId): boolean => {
  const st = encirclementState(env);
  return st.fire[loc]?.side === side || (!!st.fire[loc] && inMelee(env, loc)) || st.upper[loc] === side;
};

// ------------------------------------------------------------------------------------------------ geometry

/**
 * Where a LOS from `from` enters Location `to`: along a hexspine (an even twelfth: vertex `k` at 2k) or through a hexside (an
 * odd twelfth: hexside `k` at 2k + 1), measured clockwise from the east vertex; 'above'/'below' from the Location directly
 * over or under it; null from inside it or from another level of its hex.
 */
export function entryDir(env: QueryEnv, from: LocId, to: LocId): EntryDir | null {
  const map = statics(env).map;
  const fh = hexOfLoc(from);
  const th = hexOfLoc(to);
  if (fh === th) {
    const d = levelOfLoc(from) - levelOfLoc(to);
    return parseLoc(from).sub || parseLoc(to).sub ? null : d === 1 ? 'above' : d === -1 ? 'below' : null;
  }
  const a = map.hex(th);
  const b = map.hex(fh) ?? map.offboardHex(fh);
  if (!a || !b) return null;
  const c = hexPixel(a.cube);
  const f = hexPixel(b.cube);
  const theta = Math.atan2(f.y - c.y, f.x - c.x);
  const norm = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const t = norm(theta);
  const corner = (k: number) => norm(Math.atan2(cornerOffset(k).y, cornerOffset(k).x));
  for (let k = 0; k < 6; k++) if (Math.abs(t - corner(k)) < 1e-6 || Math.abs(t - corner(k)) > 2 * Math.PI - 1e-6) return 2 * k;
  for (let k = 0; k < 6; k++) {
    const lo = corner(k);
    const hi = corner(k + 1);
    const inside = lo < hi ? t > lo && t < hi : t > lo || t < hi;
    if (inside) return 2 * k + 1;
  }
  return null;
}

/** The name of an entry for the log: the hex across a hexside, the two hexes at a hexspine's vertex, or above/below. */
export function entryName(env: QueryEnv, to: LocId, dir: EntryDir): string {
  if (dir === 'above' || dir === 'below') return dir;
  const map = statics(env).map;
  const hex = hexOfLoc(to);
  if (dir % 2 === 1) return sideHex(map, hex, (dir - 1) / 2) ?? `hexside ${(dir - 1) / 2}`;
  return cornerHexes(map, hex, dir / 2).join('-') || `vertex ${dir / 2}`;
}

/** No open arc wider than 180° between the entries, or both vertical ones (A7.7 a, b, c and the vertical clause). */
export function encircles(dirs: EntryDir[]): boolean {
  if (dirs.includes('above') && dirs.includes('below')) return true;
  const flat = [...new Set(dirs.filter((d): d is number => typeof d === 'number'))].sort((x, y) => x - y);
  if (flat.length < 2) return false;
  let widest = 0;
  for (let i = 0; i < flat.length; i++) {
    const next = i + 1 < flat.length ? flat[i + 1]! : flat[0]! + 12;
    widest = Math.max(widest, next - flat[i]!);
  }
  return widest <= 6;
}

// ------------------------------------------------------------------------------------------------ the chain

function setChain(ctx: Ctx, chain: EncircleChain | null) {
  ctx.emit('asl.encircle.chain', { chain });
}

/** An attack by `side` at `targets` (a spray names two): the chain of any other target ends (A7.7 "consecutively"). */
function chainAttack(ctx: Ctx, side: SideId, targets: LocId[]) {
  if (!FIRE_PHASES.has(ctx.state.phase)) return;
  const chain = encircleChain(ctx);
  if (!chain) return;
  if (chain.phase !== ctx.state.phase || chain.side !== side) return setChain(ctx, null);
  const kept = Object.fromEntries(Object.entries(chain.targets).filter(([loc]) => targets.includes(loc)));
  if (Object.keys(kept).length !== Object.keys(chain.targets).length) setChain(ctx, Object.keys(kept).length ? { ...chain, targets: kept } : null);
}

/** Adds a valid attack's entry to the chain of `loc` and seals the Encirclement when one unit is surrounded (A7.7). */
function addEntry(ctx: Ctx, side: SideId, loc: LocId, entry: ChainEntry) {
  const target = otherSide(ctx.state, side);
  if (encirclementState(ctx).fire[loc]) return;
  const prev = encircleChain(ctx);
  const chain: EncircleChain = prev && prev.phase === ctx.state.phase && prev.side === side ? prev : { phase: ctx.state.phase, side, targets: {} };
  const entries = [...(chain.targets[loc] ?? []), entry];
  setChain(ctx, { ...chain, targets: { ...chain.targets, [loc]: entries } });
  const units = encirclableAt(ctx, loc, target);
  const sealed = units.some((u) => encircles(entries.filter((e) => e.units.includes(u.id)).flatMap((e) => e.dirs)));
  if (!sealed) return;
  const named = entries.flatMap((e) => e.dirs.map((d) => ({ via: entryName(ctx, loc, d), by: e.by })));
  const merged = new Map<string, PieceId[]>();
  for (const n of named) merged.set(n.via, [...new Set([...(merged.get(n.via) ?? []), ...n.by])].sort());
  const unseen = !units.some((u) => seenBy(u));
  ctx.emit(ENCIRCLED_EVENT, { loc, side: target, kind: 'fire', entries: [...merged].map(([via, by]) => ({ via, by })), ...(unseen ? { unseen: true } : {}) } satisfies EncircledEvent);
}

/** A unit the other side sees on the map: neither hidden nor concealed. */
const seenBy = (p: Piece) => !isHidden(p) && !isConcealed(p);

/** The entry an IFT attack adds to the chain of its target (A7.7, A7.71), or null when it is no valid fire. */
function iftEntry(env: QueryEnv, attack: FireAttackCtx): ChainEntry | null {
  const parts = attack.parts.filter((p) => p.kind !== 'ordnance' && p.dist <= (pieceOf(env, p.piece).loc.kind === 'hex' && !mmc(env, pieceOf(env, p.piece)) ? Math.min(16, p.range) : p.range));
  if (!parts.length) return null;
  const sub: FireAttackCtx = { ...attack, parts };
  const fp = attackFp(env, sub);
  const cowerShift = env.query('fire.cowerShift', { attack: sub }, 0);
  const drm = env.query('fire.drm', { attack: sub }, 0);
  const area = new Set(env.query('fire.areaTargets', { attack: sub }, [] as PieceId[]));
  const units = encirclableAt(env, attack.target, otherSide(env.state, attack.side))
    .filter((u) => !env.query('fire.immune', { attack: sub, unit: u.id }, false))
    .filter((u) => couldInflictNmc(env, area.has(u.id) ? attackFp(env, { ...sub, vsConcealed: true }) : fp, drm + env.query('fire.unitDrm', { attack: sub, unit: u.id }, 0), cowerShift))
    .map((u) => u.id);
  if (!units.length) return null;
  const froms = [...new Set(parts.map((p) => locOf(env.state, pieceOf(env, p.firer))!))].sort();
  const dirs = [...new Set(froms.map((f) => entryDir(env, f, attack.target)).filter((d): d is EntryDir => d !== null))];
  return { dirs, units, by: [...new Set(parts.map((p) => p.firer))].sort() };
}

// ------------------------------------------------------------------------------------------------ upper levels

const armed = (env: QueryEnv, p: Piece): boolean => {
  const m = mmc(env, p);
  if (m) return (m.fp ?? 0) > 0 || swHeldBy(env.state, p.id).length > 0;
  return swHeldBy(env.state, p.id).length > 0;
};

/** Whether units of `side` on upper Location `loc` can trace a path down free of armed enemy and Blazes (A7.72). */
export function pathDown(env: QueryEnv, loc: LocId, side: SideId): boolean {
  const map = statics(env).map;
  const building = map.hex(hexOfLoc(loc))?.buildingId;
  if (!building) return true;
  const enemy = otherSide(env.state, side);
  const blocked = (l: LocId) =>
    !!blazeAt(env, l) ||
    Object.values(env.state.pieces).some((q) => q.side === enemy && q.loc.kind === 'hex' && locOf(env.state, q) === l && isPersonnel(env, q) && !isBroken(q) && armed(env, q) && seenBy(q));
  const seen = new Set<LocId>([loc]);
  const queue: LocId[] = [loc];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of adjacentLocs(env, cur).sort()) {
      if (seen.has(n) || map.hex(hexOfLoc(n))?.buildingId !== building || parseLoc(n).sub) continue;
      seen.add(n);
      if (blocked(n)) continue;
      if (levelOfLoc(n) === 0) return true;
      queue.push(n);
    }
  }
  return false;
}

/** The upper-level Encirclements now (A7.72): every upper building Location holding Personnel of a side with no path down. */
function upperNow(env: QueryEnv): Record<LocId, SideId> {
  const out: Record<LocId, SideId> = {};
  const map = statics(env).map;
  const groups = new Map<string, { loc: LocId; side: SideId }>();
  for (const p of Object.values(env.state.pieces)) {
    if (p.loc.kind !== 'hex' || !p.loc.level || p.loc.sub || !encirclablePersonnel(env, p)) continue;
    const loc = locOf(env.state, p)!;
    if (!map.hex(p.loc.hex)?.buildingId) continue;
    groups.set(`${loc}|${p.side}`, { loc, side: p.side });
  }
  for (const { loc, side } of [...groups.values()].sort((a, b) => (a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : a.side < b.side ? -1 : 1))) {
    if (!pathDown(env, loc, side)) out[loc] = side;
  }
  return out;
}

/** After any piece or terrain change: end Encirclements no unit is left under, and follow the upper-level ones (A7.7, A7.72). */
function review(ctx: Ctx, cause?: GameEvent) {
  const st = encirclementState(ctx);
  for (const [loc, rec] of Object.entries(st.fire).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (encirclableAt(ctx, loc, rec.side).length) continue;
    const why = cause?.type === 'piece.eliminated' ? 'the last unit it affected was eliminated' : 'the units it affected have left';
    ctx.emit(ENCIRCLE_ENDED_EVENT, { loc, side: rec.side, kind: 'fire', reason: why } satisfies EncircleEndedEvent);
  }
  const now = upperNow(ctx);
  const before = encirclementState(ctx).upper;
  for (const [loc, side] of Object.entries(before).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (now[loc] === side) continue;
    const gone = !Object.values(ctx.state.pieces).some((p) => p.side === side && p.loc.kind === 'hex' && locOf(ctx.state, p) === loc && encirclablePersonnel(ctx, p));
    ctx.emit(ENCIRCLE_ENDED_EVENT, { loc, side, kind: 'upper', reason: gone ? 'the units have left' : 'a path down is open' } satisfies EncircleEndedEvent);
  }
  for (const [loc, side] of Object.entries(now).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (before[loc] === side) continue;
    const units = Object.values(ctx.state.pieces).filter((p) => p.side === side && p.loc.kind === 'hex' && locOf(ctx.state, p) === loc && encirclablePersonnel(ctx, p));
    ctx.emit(ENCIRCLED_EVENT, { loc, side, kind: 'upper', ...(units.some(seenBy) ? {} : { unseen: true }) } satisfies EncircledEvent);
  }
}

// ------------------------------------------------------------------------------------------------ the module

export const aslEncirclementModule: RuleModule = {
  id: 'asl.encirclement',
  ref: 'ASLRB A7.7, A7.71, A7.72, A10.532, B30.32',
  summary: 'Encirclement by consecutive fire and on upper levels: morale -1 against attacks, +1 to its fire, double MF to leave, no Interdiction.',
  requires: ['sk1.fire', 'sk1.morale', 'sk1.movement', 'sk1.rout', 'sk1.advance'],
  install(r) {
    r.event<{ chain: EncircleChain | null }>({
      type: 'asl.encircle.chain',
      apply(d, p) {
        if (p.chain) d.ext[ENC_CHAIN_EXT] = p.chain;
        else delete d.ext[ENC_CHAIN_EXT];
      },
    });
    r.event<EncircledEvent>({
      type: ENCIRCLED_EVENT,
      apply(d, p) {
        const st = (d.ext[ENC_EXT] as EncirclementState | undefined) ?? EMPTY;
        d.ext[ENC_EXT] = p.kind === 'fire' ? { ...st, fire: { ...st.fire, [p.loc]: { side: p.side } } } : { ...st, upper: { ...st.upper, [p.loc]: p.side } };
      },
    });
    r.event<EncircleEndedEvent>({
      type: ENCIRCLE_ENDED_EVENT,
      apply(d, p) {
        const st = (d.ext[ENC_EXT] as EncirclementState | undefined) ?? EMPTY;
        if (p.kind === 'fire') {
          const { [p.loc]: _gone, ...fire } = st.fire;
          d.ext[ENC_EXT] = { ...st, fire };
        } else {
          const { [p.loc]: _gone, ...upper } = st.upper;
          d.ext[ENC_EXT] = { ...st, upper };
        }
        const now = d.ext[ENC_EXT] as EncirclementState;
        if (!Object.keys(now.fire).length && !Object.keys(now.upper).length) delete d.ext[ENC_EXT];
      },
    });
    r.event<{ loc: LocId }>({
      type: ENCIRCLE_SHOWN_EVENT,
      apply(d, p) {
        const st = d.ext[ENC_EXT] as EncirclementState | undefined;
        const rec = st?.fire[p.loc];
        if (st && rec) d.ext[ENC_EXT] = { ...st, fire: { ...st.fire, [p.loc]: { ...rec, shown: true } } };
      },
    });

    // The record: each side sees its own Encirclements; the other side those it can see a unit under (A12.3).
    r.redact({
      id: 'asl.encircle.redact',
      ext: ENC_EXT,
      redactExt(slice, viewer, env) {
        const st = slice as EncirclementState | undefined;
        if (!st) return st;
        const fire = Object.fromEntries(Object.entries(st.fire).filter(([loc, rec]) => viewer === rec.side || rec.shown || anySeen(env, loc, rec.side)));
        const upper = Object.fromEntries(Object.entries(st.upper).filter(([loc, side]) => viewer === side || anySeen(env, loc, side)));
        return { fire, upper };
      },
      events: [ENCIRCLED_EVENT, ENCIRCLE_ENDED_EVENT],
      redactEvent(ev, viewer) {
        const p = ev.payload as EncircledEvent | EncircleEndedEvent;
        if (viewer === p.side) return ev;
        if (ev.type === ENCIRCLED_EVENT) return (p as EncircledEvent).unseen ? null : ev;
        return ev;
      },
    });
    // The chain is nobody's to see (its units may be hidden): the rule needs no display of it (marker and log only).
    r.redact({ id: 'asl.encircle.chainRedact', ext: ENC_CHAIN_EXT, redactExt: () => undefined, events: ['asl.encircle.chain'], redactEvent: () => null });

    // ------------------------------------------------------------ the chain: every attack, and each valid one's entry
    r.on<{ attack: { mode: string; target: LocId; parts: PieceId[]; spray?: LocId[] }; explain?: { id: string }[] }>({
      id: 'asl.encircle.attack',
      event: 'sk1.fire.attack',
      handler(ctx, ev) {
        const a = ev.payload.attack;
        if (!CHAIN_MODES.has(a.mode) || ev.payload.explain?.some((x) => x.id === 'sk2.latw.backblast')) return;
        const first = a.parts.map((id) => ctx.state.pieces[id]).find((p) => p);
        if (first) chainAttack(ctx, first.side, a.spray ?? [a.target]);
      },
    });
    for (const event of ['sk1.fire.noLos', 'sk1.fire.noDr']) {
      r.on<{ attack: { mode: string; target: LocId; parts: PieceId[]; spray?: LocId[] } }>({
        id: event === 'sk1.fire.noLos' ? 'asl.encircle.noLos' : 'asl.encircle.noDr',
        event,
        handler(ctx, ev) {
          const a = ev.payload.attack;
          if (!CHAIN_MODES.has(a.mode)) return;
          const first = a.parts.map((id) => ctx.state.pieces[id]).find((p) => p);
          if (first) chainAttack(ctx, first.side, a.spray ?? [a.target]);
        },
      });
    }
    r.on<{ weapon: PieceId; firer: PieceId; mode: string; target: LocId; targetType: string; outcome: string; range: number; targets: PieceId[]; targetUnit?: PieceId }>({
      id: 'asl.encircle.ordnance',
      event: 'sk2.ordnance.shot',
      handler(ctx, ev) {
        const o = ev.payload;
        const g = ctx.state.pieces[o.weapon];
        if (!g || !CHAIN_MODES.has(o.mode) || !FIRE_PHASES.has(ctx.state.phase)) return;
        chainAttack(ctx, g.side, [o.target]);
        // "ordnance weapons must secure a hit on the target" at 16 hexes or less (A10.532); IFE goes by the IFT.
        if (o.targetType === 'IFE' || (o.outcome !== 'hit' && o.outcome !== 'ch') || o.range > 16 || isPillboxLoc(o.target)) return;
        const enemy = otherSide(ctx.state, g.side);
        const all = encirclableAt(ctx, o.target, enemy).map((u) => u.id);
        const hit = o.targetType === 'ATT' ? all : all.filter((u) => o.targets.includes(u) || o.targetUnit === u);
        if (!hit.length) return;
        const firer = ctx.state.pieces[o.firer];
        const from = firer ? locOf(ctx.state, firer) : null;
        const dir = from ? entryDir(ctx, from, o.target) : null;
        addEntry(ctx, g.side, o.target, { dirs: dir === null ? [] : [dir], units: hit, by: [o.firer] });
      },
    });
    r.on<{ weapon: PieceId; target: LocId; mode?: string }>({
      id: 'asl.encircle.ordnanceNoLos',
      event: 'sk2.ordnance.noLos',
      handler(ctx, ev) {
        const g = ctx.state.pieces[ev.payload.weapon];
        if (g && FIRE_PHASES.has(ctx.state.phase)) chainAttack(ctx, g.side, [ev.payload.target]);
      },
    });
    // An IFT attack's entry, judged before its results apply (A7.7: the drop reaches "the attack that sealed" it). A Set DC's
    // detonation is no unit's fire from a direction (A23.71: it explodes in its own Location): no entry.
    r.procedure<ApplyResultFn>(FP.applyResult, (next) => (ctx, attack, column, finalDr, out) => {
      if (FIRE_PHASES.has(ctx.state.phase) && CHAIN_MODES.has(attack.mode) && !attack.residual && !attack.mine && !attack.ordnance && !attack.dcSet && attack.parts.length && !isPillboxLoc(attack.target)) {
        const entry = iftEntry(ctx, attack);
        if (entry) addEntry(ctx, attack.side, attack.target, entry);
      }
      next!(ctx, attack, column, finalDr, out);
    });
    r.on<{ phase: string }>({
      id: 'asl.encircle.chainEnd',
      event: 'turn.phaseEnded',
      handler(ctx) {
        if (encircleChain(ctx)) setChain(ctx, null);
      },
    });

    // ------------------------------------------------------------ duration (A7.7) and upper levels (A7.72)
    for (const event of ['piece.created', 'piece.moved', 'piece.eliminated', 'piece.tagged', 'piece.replaced', 'hex.marker', 'asl.fire.blaze', 'asl.rubble']) {
      r.on({ id: `asl.encircle.review.${event}`, event, handler: (ctx, e) => review(ctx, e) });
    }
    // Shown to the encircling side once the drop changes a check's result on a unit it could not see (A12.3).
    r.on<{ unit: PieceId; final: number; target: number; reason: string; kind: string }>({
      id: 'asl.encircle.changed',
      event: 'sk1.check',
      handler(ctx, ev) {
        const { unit, final, target, reason } = ev.payload;
        if (reason === 'LLMC' || reason === 'LLTC' || reason === 'FPF') return;
        const p = ctx.state.pieces[unit];
        if (!p || p.loc.kind !== 'hex' || !isEncircled(ctx, unit)) return;
        const loc = locOf(ctx.state, p)!;
        const rec = encirclementState(ctx).fire[loc];
        if (!rec || rec.shown || anySeen(ctx, loc, rec.side)) return;
        if (final === target || final === target + 1) ctx.emit(ENCIRCLE_SHOWN_EVENT, { loc });
      },
    });

    // ------------------------------------------------------------ effects
    r.contribute({
      id: 'asl.encircle.morale',
      query: 'unit.morale',
      ref: 'ASLRB A7.7',
      layer: 900,
      label: '-1 Encircled',
      when: ({ unit, check }, env) => !!check && check !== 'LLMC' && check !== 'LLTC' && isEncircled(env, unit),
      apply: (v) => v - 1,
    });
    r.contribute({
      id: 'asl.encircle.firer',
      query: 'fire.drm',
      ref: 'ASLRB A7.7',
      label: '+1 Encircled firer',
      when: ({ attack }, env) => !attack.residual && !attack.mine && !attack.ordnance && attack.parts.some((p) => isEncircled(env, p.firer) || isEncircled(env, p.piece)),
      apply: (v) => v + 1,
    });
    r.contribute({
      id: 'asl.encircle.residual',
      query: 'fire.residualOutside',
      ref: 'ASLRB A8.26',
      apply: (v) => (v.includes('asl.encircle.firer') ? v : [...v, 'asl.encircle.firer']),
    });
    r.contribute({
      id: 'asl.encircle.toHit',
      query: 'ordnance.thDrm',
      ref: 'ASLRB A7.7; C5 case L',
      label: '+1 Encircled (Case L)',
      when: (sc, env) => isEncircled(env, sc.firer) || isEncircled(env, sc.shot.weapon),
      apply: (v) => v + 1,
    });
    r.contribute({
      id: 'asl.encircle.dc',
      query: 'dc.drm',
      ref: 'ASLRB A7.7',
      label: '+1 Encircled placer',
      when: ({ dc }, env) => dc !== undefined && env.state.pieces[dc]?.tags[DC_ENCIRCLED] === true,
      apply: (v) => v + 1,
    });
    // The placer's state when the DC is placed, as its CX is (`dcCx`).
    r.on<{ id: PieceId; tags: Record<string, unknown> }>({
      id: 'asl.encircle.dcPlaced',
      event: 'piece.tagged',
      handler(ctx, ev) {
        const placer = ev.payload.tags['dcPlacer'];
        if (ev.payload.tags['dcPlaced'] !== true || typeof placer !== 'string') return;
        if (isEncircled(ctx, placer)) setTags(ctx, ev.payload.id, { [DC_ENCIRCLED]: true });
      },
    });
    r.contribute({
      id: 'asl.encircle.step',
      query: 'move.stepCost',
      ref: 'ASLRB A7.7',
      layer: 999,
      apply(v, { ms, to }, env) {
        const from = ms.hex ? moveLoc(ms) : null;
        if (!from || from === to || !Number.isFinite(v) || ms.units.length === 0) return v;
        const side = pieceOf(env, ms.units[0]!).side;
        return encircledLoc(env, from, side) && ms.units.some((u) => isEncircled(env, u)) ? v * 2 : v;
      },
    });
    r.contribute({
      id: 'asl.encircle.advance',
      query: 'advance.cost',
      ref: 'ASLRB A7.7',
      layer: 999,
      apply: (v, { unit }, env) => (Number.isFinite(v) && v > 0 && isEncircled(env, unit) ? v * 2 : v),
    });
    r.contribute({
      id: 'asl.encircle.advancePin',
      query: 'advance.pins',
      ref: 'ASLRB A7.7; A4.134',
      apply: (v, { unit, cost, mf }, env) => v || (cost > mf && isEncircled(env, unit)),
    });
    r.contribute({
      id: 'asl.encircle.rout',
      query: 'rout.stepFactor',
      ref: 'ASLRB A7.7',
      apply: (v, { unit, from }, env) => {
        const p = env.state.pieces[unit];
        return p && locOf(env.state, p) === from && isEncircled(env, unit) ? v * 2 : v;
      },
    });
    r.contribute({
      id: 'asl.encircle.stairs',
      query: 'rout.stairsMf',
      ref: 'ASLRB A7.7',
      layer: 999,
      apply: (v, { unit }, env) => (isEncircled(env, unit) ? v * 2 : v),
    });
    r.contribute({
      id: 'asl.encircle.interdict',
      query: 'rout.canInterdict',
      ref: 'ASLRB A10.532',
      layer: 900,
      apply: (v, { interdictor }, env) => v && !isEncircled(env, interdictor),
    });
  },
};

/** A Placed DC whose placer was Encircled (A7.7 "All fire by an Encircled unit"): its attack takes the +1. */
export const DC_ENCIRCLED = 'dcEnc';

/** Whether a unit of `side` the other side can see is under the Encirclement of `loc`. */
function anySeen(env: QueryEnv, loc: LocId, side: SideId): boolean {
  return Object.values(env.state.pieces).some((p) => p.loc.kind === 'hex' && locOf(env.state, p) === loc && (p.side === side || inMelee(env, loc)) && seenBy(p) && (encirclablePersonnel(env, p) || prcEncirclable(env, p)));
}
