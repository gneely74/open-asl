import { ANY_DECISION, SUSPENDED, type Action, type Piece, type PieceId, type QueryEnv, type RuleModule, type SideId } from '@asl/engine';
import { defOf, isVehicleDef, otherSide } from '../common/pieces';
import { locKey, type LocId } from '../common/location';
import { UNKNOWN_DEF_ID } from '../common/statics';
import { isVisibleTo, type ViewMemo } from '../sk1/known';
import { isGoodOrder, mmc, setTags, smc, stackOrder } from '../sk1/status';
import { moveState } from '../sk1/movement';
import { isHidden } from '../sk2/status';
import { isConcealed } from '../sk4/status';
import { FIRE_EXT } from './fire';
import { FORT_EXT } from './fortifications';
import { RUBBLE_EXT, TB_EXT } from './rubble';
import { WIND_EXT } from './wind';

/*
 * Right of Inspection (ASLRB A12.16, with A2.9).
 *
 * "If a stack is not concealed after play begins (2.9), the opposing player may inspect its contents—unless the stack is
 * out of the LOS of all of his Good Order ground units, in which case he may only demand verification of action(s)
 * taken." A2.9: "No enemy stack (i.e., all units/SW/Guns/entrenchment-counters in a given Location) may be inspected
 * prior to the start of play."
 *
 * Inspection is a view matter. A stack the viewer may not inspect still stands on the board and its units stay Known
 * (they are not concealed): the rules keep counting them for rout, DM and Interdiction (`piece.visibleTo`, `piece.knownTo`
 * are untouched). Only the view changes: the viewer sees the top counter with its own markers and the weapons it
 * possesses (A4.43 puts a SW on top of its possessor), and one `uninspected` stand-in for the counters beneath, which
 * carries their number (the stack's height) and `known: true`. A "verification" is whatever outcome or refusal the rules
 * produce from those units: Known units are not secret, only unshown.
 *
 * - The LOS is any LOS: no range limit, and a Hindrance does not prevent it (a +6 total blocks LOS itself, A6.7).
 * - The viewer's own concealed and hidden units count: he knows where they are. A Dummy is not a unit and never Good
 *   Order (A12.11; Q&A [K33-ARE] to A12.11 & E1.55), so it never sees for him.
 * - The public view of a stack is its enemy's view, never more.
 * - The top counter is the owner's to choose ("Put on top", `stack.top`); the engine's stack order is the default.
 * - The units taking an action (the moving stack, the router and his escort) are shown while they act: the enemy may
 *   demand "verification of action(s) taken", and the rules that judge the action name them.
 */

/**
 * On an eliminated piece: whether its enemy was told which counter it was as it was eliminated (A12.16), fixed then so a
 * later step never takes it back from him nor tells him later. Set on elimination, cleared with its other tags when the
 * piece is eliminated again. Lasting.
 */
export const ELIM_SHOWN = 'elimShown';
const ELIM_SHOWN_EVENT = 'asl.inspection.eliminatedShown';

/** A unit its owner put on top of its stack (A12.16): the highest number in a stack is its top counter. Lasting. */
export const ON_TOP = 'onTop';
/** The stand-in tag that marks the counters of a stack the viewer may not inspect (A12.16). */
export const UNINSPECTED = 'uninspected';
export type StackTopAction = Action & { type: 'stack.top'; unit: PieceId };

/** `ext` slices that hold counters which change LOS during play (Blazes and their wind, rubble, Trailbreaks, pillboxes, roadblocks). */
const LOS_EXT = [FIRE_EXT, WIND_EXT, RUBBLE_EXT, TB_EXT, FORT_EXT];

/** The most LOS answers a memo keeps. */
const LOS_MEMO_MAX = 50_000;

/** Traces and memo hits since the process began: for measuring the cost of inspection (the concealment brief, section 9). */
export const inspectionCounters = { traces: 0, memoHits: 0 };

const isGroundUnit = (env: QueryEnv, p: Piece) => !!mmc(env, p) || !!smc(env, p) || (isVehicleDef(defOf(env, p)) && p.tags['wreck'] !== true);
const isWreck = (env: QueryEnv, p: Piece) => isVehicleDef(defOf(env, p)) && p.tags['wreck'] === true;

/** The piece standing in the Location a piece is in: itself, or the unit holding or guarding it. */
function rootOf(env: QueryEnv, p: Piece): Piece {
  let cur = p;
  for (let k = 0; k < 8 && (cur.loc.kind === 'held' || cur.loc.kind === 'guarded'); k++) {
    const by = env.state.pieces[cur.loc.by];
    if (!by) break;
    cur = by;
  }
  return cur;
}

/**
 * The answers that hold for one position: kept while the pieces, hex markers, `ext` and phase are the same objects (a
 * transition's dice and decision events change none of them, so their states share one scratch).
 */
function scratchOf(env: QueryEnv, memo: ViewMemo | undefined): Map<string, unknown> {
  if (!memo) return new Map();
  if (memo.state === env.state && memo.scratch) return memo.scratch;
  const key = `${objectId(env.state.pieces)},${objectId(env.state.hexMarkers)},${objectId(env.state.ext)},${env.state.phase}`;
  if (memo.scratch && memo.scratch.get('key') === key) {
    memo.state = env.state;
    return memo.scratch;
  }
  memo.state = env.state;
  memo.scratch = new Map<string, unknown>([['key', key]]);
  return memo.scratch;
}

function cached<T>(scratch: Map<string, unknown>, key: string, make: () => T): T {
  if (scratch.has(key)) return scratch.get(key) as T;
  const v = make();
  scratch.set(key, v);
  return v;
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;
/** A number per object: state slices are never changed in place, so a slice that changed is a new object. */
function objectId(o: unknown): number {
  if (!o || typeof o !== 'object') return 0;
  let id = objectIds.get(o);
  if (id === undefined) objectIds.set(o, (id = nextObjectId++));
  return id;
}

/** What the LOS between two Locations depends on that can change in play: Smoke and other hex markers, the LOS `ext` slices, vehicles and wrecks. */
function losFingerprint(env: QueryEnv): string {
  const vehicles: string[] = [];
  for (const p of Object.values(env.state.pieces)) if (p.loc.kind === 'hex' && isVehicleDef(defOf(env, p))) vehicles.push(`${locKey(p.loc)}${p.tags['wreck'] === true ? 'w' : ''}`);
  return [objectId(env.state.hexMarkers), ...LOS_EXT.map((k) => objectId(env.state.ext[k])), vehicles.sort().join(';')].join(',');
}

function losMemo(env: QueryEnv, memo: ViewMemo | undefined, scratch: Map<string, unknown>, from: LocId, to: LocId): boolean {
  if (from === to) return true;
  const key = memo?.los ? `${from}>${to}#${cached(scratch, 'fp', () => losFingerprint(env))}` : null;
  if (key && memo!.los!.has(key)) {
    inspectionCounters.memoHits++;
    return memo!.los!.get(key)!;
  }
  inspectionCounters.traces++;
  const clear = env.query('los.trace', { from, to }, { clear: true, hindrance: 0, parts: [] }).clear;
  if (key) {
    // A memo kept between actions (the server's position cache) is bounded.
    if (memo!.los!.size >= LOS_MEMO_MAX) memo!.los!.clear();
    memo!.los!.set(key, clear);
  }
  return clear;
}

/** The Locations of `side`'s Good Order ground units on the map, its concealed and hidden ones included (A12.16). */
function watcherLocs(env: QueryEnv, side: SideId): LocId[] {
  const out = new Set<LocId>();
  for (const p of Object.values(env.state.pieces)) if (p.side === side && p.loc.kind === 'hex' && isGroundUnit(env, p) && isGoodOrder(env, p)) out.add(locKey(p.loc));
  return [...out].sort();
}

/**
 * Whether `side` has a ground unit in a Location marked for CC or Melee. Held in Melee, it is not in Good Order (A.7), yet "a
 * unit in CC must reveal its Strength Factor prior to both sides' declaration of CC attacks in that Location" (A11.19): the
 * units it fights are shown to it, so that it can name each one it attacks.
 */
function inCcThere(env: QueryEnv, side: SideId, loc: LocId): boolean {
  const m = env.state.hexMarkers[loc];
  if (m?.['cc'] !== true && m?.['melee'] !== true) return false;
  return Object.values(env.state.pieces).some((p) => p.side === side && p.loc.kind === 'hex' && locKey(p.loc) === loc && isGroundUnit(env, p));
}

/**
 * Whether `side` may inspect what stands in a Location after play begins: one of its Good Order ground units has a LOS to
 * it, or one of its units is in CC or Melee there (A11.19).
 */
export function inspectsLocation(env: QueryEnv, side: SideId, loc: LocId, memo?: ViewMemo): boolean {
  if (env.state.phase === 'setup') return false;
  const scratch = scratchOf(env, memo);
  return cached(scratch, `insp:${side}:${loc}`, () => inCcThere(env, side, loc) || cached(scratch, `watchers:${side}`, () => watcherLocs(env, side)).some((from) => losMemo(env, memo, scratch, from, loc)));
}

/** Each stack's counters that `viewer` sees, keyed `owner|Location` (see `stackMembers`). */
function stackIndex(env: QueryEnv, viewer: SideId | null, scratch: Map<string, unknown>, memo?: ViewMemo): Map<string, Piece[]> {
  return cached(scratch, `members:${viewer}`, () => {
    const out = new Map<string, Piece[]>();
    // `hiddenFrom` has just asked `piece.visibleTo` of every piece in this state: its answer, when it is at hand.
    const inv = memo?.invisible && memo.invisible.state === env.state && memo.invisible.viewer === viewer ? memo.invisible.ids : null;
    const isVisible = (p: Piece) => (inv ? !inv.has(p.id) : isVisibleTo(env, p, viewer));
    for (const p of Object.values(env.state.pieces)) {
      if (p.defId === UNKNOWN_DEF_ID || isWreck(env, p)) continue;
      const root = rootOf(env, p);
      if (root.loc.kind !== 'hex') continue;
      // What a hidden or concealed unit holds is no part of the stack the viewer sees, nor of its height.
      if (!isVisible(p) || (root !== p && !isVisible(root))) continue;
      const key = `${root.side}|${locKey(root.loc)}`;
      out.set(key, [...(out.get(key) ?? []), p]);
    }
    return out;
  });
}

/**
 * The counters of `owner`'s stack in a Location that `viewer` sees (not under a "?", not hidden): its units, the weapons
 * and prisoners they hold, unpossessed weapons; wrecks are terrain and no part of it.
 */
export function stackMembers(env: QueryEnv, owner: SideId, loc: LocId, viewer: SideId | null, memo?: ViewMemo): Piece[] {
  return stackIndex(env, viewer, scratchOf(env, memo), memo).get(`${owner}|${loc}`) ?? [];
}

/** The top counter of a stack: the unit its owner last put on top, else the engine's stack order (a vehicle beneath the Infantry, a leader on his MMC). */
export function topOf(env: QueryEnv, members: Piece[]): Piece | null {
  const roots = members.filter((p) => p.loc.kind === 'hex');
  const units = roots.filter((p) => isGroundUnit(env, p));
  if (!units.length) return roots.sort((a, b) => (a.id < b.id ? -1 : 1))[0] ?? null;
  const chosen = units.filter((p) => typeof p.tags[ON_TOP] === 'number').sort((a, b) => (b.tags[ON_TOP] as number) - (a.tags[ON_TOP] as number) || (a.id < b.id ? -1 : 1))[0];
  if (chosen) return chosen;
  const vehicles = units.filter((p) => isVehicleDef(defOf(env, p))).sort((a, b) => (a.id < b.id ? -1 : 1));
  const order = [...vehicles, ...stackOrder(env, units.filter((p) => !isVehicleDef(defOf(env, p))))];
  return order[order.length - 1] ?? null;
}

interface StackView {
  /** The counters `viewer` is shown: all of them when he may inspect, else the top counter and what it holds. */
  shown: Set<PieceId>;
  standIn: Piece | null;
}

/** The most stacks the cross-state memo keeps. */
const STACK_MEMO_MAX = 20_000;

/**
 * How a stack looks to `viewer` (null: the public, who sees what the stack's enemy sees). Kept across states while what it
 * depends on stands: its counters (where they are, the top counter chosen, which of them act), the watching side's Good
 * Order ground Locations and what can change a LOS (`losFingerprint`). So only the stacks a transition changed, or whose
 * LOS it can have changed, are judged again.
 */
function stackView(env: QueryEnv, owner: SideId, loc: LocId, viewer: SideId | null, memo: ViewMemo | undefined): StackView {
  const scratch = scratchOf(env, memo);
  return cached(scratch, `stack:${viewer}:${owner}:${loc}`, () => {
    const members = stackMembers(env, owner, loc, viewer, memo);
    const watcher = viewer ?? otherSide(env.state, owner);
    if (!memo || !watcher || watcher === owner || env.state.phase === 'setup') return judgeStack(env, owner, loc, viewer, memo, members, scratch);
    const act = acting(env, scratch);
    const sig = [
      cached(scratch, `watchers:${watcher}`, () => watcherLocs(env, watcher)).join(','),
      inCcThere(env, watcher, loc) ? 'cc' : '',
      cached(scratch, 'fp', () => losFingerprint(env)),
      // A position within the Location (beneath an entrenchment or Wire) counts too: the stand-in stands where the top counter does.
      members.map((p) => `${p.id}@${p.loc.kind === 'hex' ? `${locKey(p.loc)}${p.loc.pos ? JSON.stringify(p.loc.pos) : ''}` : p.loc.kind === 'held' || p.loc.kind === 'guarded' ? p.loc.by : p.loc.kind}${typeof p.tags[ON_TOP] === 'number' ? `^${p.tags[ON_TOP]}` : ''}${p.tags['stackedOn'] ? `/${String(p.tags['stackedOn'])}` : ''}${act.has(p.id) ? '!' : ''}`).join(','),
    ].join('|');
    const key = `${viewer}:${owner}:${loc}`;
    const stacks = (memo.stacks ??= new Map());
    const hit = stacks.get(key);
    if (hit && hit.sig === sig) return hit.view as StackView;
    const view = judgeStack(env, owner, loc, viewer, memo, members, scratch);
    if (stacks.size >= STACK_MEMO_MAX) stacks.clear();
    stacks.set(key, { sig, view });
    return view;
  });
}

function judgeStack(env: QueryEnv, owner: SideId, loc: LocId, viewer: SideId | null, memo: ViewMemo | undefined, members: Piece[], scratch: Map<string, unknown>): StackView {
  {
    const all = { shown: new Set(members.map((p) => p.id)), standIn: null };
    const watcher = viewer ?? otherSide(env.state, owner);
    if (!watcher || watcher === owner || inspectsLocation(env, watcher, loc, memo)) return all;
    const top = topOf(env, members);
    if (!top) return all;
    const act = acting(env, scratch);
    const shownRoots = new Set([top.id, ...members.filter((p) => act.has(p.id)).map((p) => p.id)]);
    const shown = new Set(members.filter((p) => shownRoots.has(p.id) || [...shownRoots].some((r) => heldUnder(env, p, r))).map((p) => p.id));
    if (shown.size === members.length) return all;
    const standIn: Piece = { id: `?u:${owner}:${loc}`, defId: UNKNOWN_DEF_ID, side: owner, loc: top.loc, tags: { [UNINSPECTED]: true, known: true, counters: members.length - shown.size } };
    return { shown, standIn };
  }
}

/** Whether `p` is held or guarded, directly or through another piece, by `holder`. */
function heldUnder(env: QueryEnv, p: Piece, holder: PieceId): boolean {
  let cur = p;
  for (let k = 0; k < 8 && (cur.loc.kind === 'held' || cur.loc.kind === 'guarded'); k++) {
    if (cur.loc.by === holder) return true;
    const by = env.state.pieces[cur.loc.by];
    if (!by) return false;
    cur = by;
  }
  return false;
}

/**
 * The units taking an action now: the moving stack (`sk1.move`) and the router with the leaders routing along
 * (`sk1.rout`). Their stack is verified as it acts ("verification of action(s) taken", A12.16), so the enemy sees them.
 */
function acting(env: QueryEnv, scratch: Map<string, unknown>): Set<PieceId> {
  return cached(scratch, 'acting', () => {
    const out = new Set<PieceId>(moveState(env)?.units ?? []);
    const rout = env.state.ext['sk1.rout'] as { active?: { unit: PieceId; escort?: PieceId[]; leaders?: PieceId[] }; designated?: { unit: PieceId } } | undefined;
    for (const id of [rout?.active?.unit, ...(rout?.active?.escort ?? []), ...(rout?.active?.leaders ?? []), rout?.designated?.unit]) if (id) out.add(id);
    return out;
  });
}

/**
 * Whether `viewer` may read which counter an eliminated enemy piece was (A12.16): it left a stack in the Location it was
 * eliminated in (its `lastHex`), and that stack he may not inspect, its counters beneath the top one unshown. Out of the
 * LOS of all his Good Order ground units he may "only demand verification of action(s) taken": the casualty's CVP, not
 * its counter. A unit that leaves no unit of its side there that the viewer sees was its own top counter (or, concealed,
 * lost its "?" as it was eliminated, A12.14) and is named as before; so is a piece eliminated off the map, or while held
 * or guarded, which keeps no Location.
 *
 * The answer is the one given when it was eliminated (`ELIM_SHOWN`): what the enemy was told then he keeps, and what he was
 * not told no later LOS to that Location tells him, nor the end of the Player Turn, which clears `lastHex`.
 */
function eliminatedShownTo(env: QueryEnv, piece: Piece, viewer: SideId | null, memo?: ViewMemo): boolean {
  if (piece.side === viewer) return true;
  const fixed = piece.tags[ELIM_SHOWN];
  if (typeof fixed === 'boolean') return fixed;
  return eliminatedShownNow(env, piece, viewer, memo);
}

/** `eliminatedShownTo` as the position now stands, before it is fixed on the piece. */
function eliminatedShownNow(env: QueryEnv, piece: Piece, viewer: SideId | null, memo?: ViewMemo): boolean {
  const at = piece.tags['lastHex'] as LocId | undefined;
  if (!at || piece.side === viewer) return true;
  const watcher = viewer ?? otherSide(env.state, piece.side);
  if (!watcher || watcher === piece.side || inspectsLocation(env, watcher, at, memo)) return true;
  const scratch = scratchOf(env, memo);
  const stackLeft = cached(scratch, `left:${viewer}:${piece.side}:${at}`, () =>
    Object.values(env.state.pieces).some((q) => q.side === piece.side && q.loc.kind === 'hex' && locKey(q.loc) === at && isGroundUnit(env, q) && isVisibleTo(env, q, viewer)),
  );
  return !stackLeft;
}

/** Whether `viewer` may inspect a piece (A12.16, A2.9): his own always; an enemy's when its stack is in his LOS after play begins, or when it is the top counter. */
export function isInspectableBy(env: QueryEnv, piece: Piece, viewer: SideId | null, memo?: ViewMemo): boolean {
  if (piece.defId === UNKNOWN_DEF_ID) return true;
  if (piece.loc.kind === 'eliminated') return eliminatedShownTo(env, piece, viewer, memo);
  const root = rootOf(env, piece);
  if (root.side === viewer || root.loc.kind !== 'hex' || isWreck(env, root)) return true;
  return stackView(env, root.side, locKey(root.loc), viewer, memo).shown.has(piece.id);
}

/** The stack a unit of `side` stands in, as its enemy would see it, and why a "Put on top" is refused (null: allowed). */
export function stackTopIllegal(env: QueryEnv, side: SideId, unit: PieceId): string | null {
  const p = env.state.pieces[unit];
  // A piece that does not exist reads like the other side's, so an order cannot probe for one.
  if (!p || p.side !== side) return 'Not one of your units';
  if (p.loc.kind !== 'hex' || !isGroundUnit(env, p)) return 'Only a unit on the map can be put on top of its stack';
  if (isHidden(p)) return 'A hidden unit is not on the map for the enemy: there is no stack to put it on top of (ASLRB A12.3)';
  if (isConcealed(p)) return 'A concealed unit is beneath its "?": the "?" is the top counter (ASLRB A12.1)';
  const members = stackMembers(env, side, locKey(p.loc), otherSide(env.state, side));
  if (members.filter((m) => m.loc.kind === 'hex').length < 2) return 'Alone in its Location: it is already the top counter (ASLRB A12.16)';
  if (topOf(env, members)?.id === unit) return 'Already the top counter of its stack (ASLRB A12.16)';
  return null;
}

export const aslInspectionModule: RuleModule = {
  id: 'asl.inspection',
  ref: 'ASLRB A12.16, A2.9',
  summary: 'Right of Inspection: an unconcealed stack out of the LOS of every Good Order enemy ground unit, or any stack before play, shows its enemy only its top counter and its height.',
  install(r) {
    // Which counter an eliminated unit was is told to its enemy, or not, as it is eliminated (A12.16): fixed on the piece.
    r.on<{ id: PieceId }>({
      id: 'asl.inspection.eliminated',
      event: 'piece.eliminated',
      handler(ctx, ev) {
        const p = ctx.state.pieces[ev.payload.id];
        // Units only: a Dummy is no unit (A12.11), and a weapon is named with the unit that held it or the Location it lay in.
        if (!p || p.loc.kind !== 'eliminated' || p.defId === UNKNOWN_DEF_ID || !p.tags['lastHex'] || !isGroundUnit(ctx, p)) return;
        const enemy = otherSide(ctx.state, p.side);
        if (!enemy) return;
        // An event of its own, not a `piece.tagged`: a record, not a status change for the sweeps that follow those.
        ctx.emit(ELIM_SHOWN_EVENT, { id: p.id, shown: eliminatedShownNow(ctx, p, enemy) });
      },
    });
    r.event<{ id: PieceId; shown: boolean }>({
      type: ELIM_SHOWN_EVENT,
      apply(d, e) {
        const p = d.pieces[e.id];
        if (p) p.tags[ELIM_SHOWN] = e.shown;
      },
    });
    r.contribute({
      id: 'asl.inspection.inspectable',
      query: 'piece.inspectableBy',
      ref: 'ASLRB A12.16, A2.9',
      apply(v, { piece, viewer, memo }, env) {
        const p = env.state.pieces[piece];
        return v && p ? isInspectableBy(env, p, viewer, memo) : v;
      },
    });
    // The same, for every piece of a position at once (`hiddenFrom`): stack by stack, each enemy stack's counters not shown.
    r.contribute({
      id: 'asl.inspection.uninspected',
      query: 'view.uninspected',
      ref: 'ASLRB A12.16, A2.9',
      apply(v, { viewer, memo }, env) {
        const out = new Set<PieceId>(v);
        for (const [key, members] of stackIndex(env, viewer, scratchOf(env, memo), memo)) {
          const cut = key.indexOf('|');
          const owner = key.slice(0, cut);
          if (owner === viewer) continue;
          const view = stackView(env, owner, key.slice(cut + 1), viewer, memo);
          if (view.shown.size === members.length) continue;
          for (const p of members) if (!view.shown.has(p.id)) out.add(p.id);
        }
        // An eliminated enemy piece whose Location the viewer may not inspect: neither it nor its id is shown.
        for (const p of Object.values(env.state.pieces)) if (p.loc.kind === 'eliminated' && p.side !== viewer && p.defId !== UNKNOWN_DEF_ID && !eliminatedShownTo(env, p, viewer, memo)) out.add(p.id);
        return out;
      },
    });
    // The counters beneath the top one: one stand-in per stack, its height and nothing more (A12.16).
    r.contribute({
      id: 'asl.inspection.standIn',
      query: 'piece.standIn',
      layer: 950,
      apply(v, { piece, viewer, memo }, env) {
        const p = env.state.pieces[piece];
        if (v || !p || !isVisibleTo(env, p, viewer)) return v;
        const root = rootOf(env, p);
        if (root.side === viewer || root.loc.kind !== 'hex') return v;
        const view = stackView(env, root.side, locKey(root.loc), viewer, memo);
        return view.shown.has(p.id) ? v : view.standIn;
      },
    });

    // "Put on top": the owner orders his stack (A12.16 with A12.11 and A4.43), a free action in any decision he holds. It
    // is never listed among the legal actions, so random play and the computer opponent do not spend turns on it.
    r.action<StackTopAction>({
      type: 'stack.top',
      decisionKinds: [ANY_DECISION],
      validate(env, a, d) {
        if (d.data?.[SUSPENDED]) return 'Answer the question first';
        return stackTopIllegal(env, a.side, a.unit);
      },
      resolve(ctx, a) {
        const p = ctx.state.pieces[a.unit]!;
        const loc = locKey(p.loc as never);
        const top = Math.max(0, ...stackMembers(ctx, a.side, loc, otherSide(ctx.state, a.side)).map((m) => (typeof m.tags[ON_TOP] === 'number' ? (m.tags[ON_TOP] as number) : 0)));
        setTags(ctx, a.unit, { [ON_TOP]: top + 1 });
      },
    });
  },
};
