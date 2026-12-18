import type { Engine, GameState, LoggedEvent, Piece, PieceId, SideId } from '@asl/engine';
import { UNINSPECTED, UNKNOWN_DEF_ID, locKey } from '@asl/rules';
import { t, type MessageKey } from '../i18n';

/*
 * The "last seen" list of an enemy stack this seat may not inspect (full ASL A12.16): what the seat was last shown of it,
 * by inspection or by a momentary showing (`asl.cz.shown`), dated by turn and phase. It is built only from the seat's own
 * views (its snapshots, and the events of its own steps), so it holds nothing the seat was not shown; folding the seat's
 * steps again from the start rebuilds it after a reload.
 */

/** One counter as the seat saw it. */
export interface SeenCounter {
  defId: string;
  /** Held by the unit listed before it (a SW, a Gun, a prisoner). */
  held?: true;
  broken?: true;
}

/** What the seat last saw of a stack, and when. */
export interface SeenEntry {
  how: 'inspected' | 'shown';
  turn: number;
  phase: string;
  /** The side whose Player Turn it was. */
  attacker: SideId;
  counters: SeenCounter[];
}

/** An enemy counter as the seat last saw it: the log names it so once it is out of sight. */
export interface SeenPiece {
  defId: string;
  side: SideId;
}

/**
 * What a seat has seen of the enemy: each inspected stack under every counter in it, each showing under its Location,
 * and each enemy counter it was shown (`pieces`, a top counter of a stack it may not inspect included).
 */
export interface LastSeenBook {
  byPiece: Record<PieceId, SeenEntry>;
  byLoc: Record<string, SeenEntry>;
  pieces: Record<PieceId, SeenPiece>;
}

export const emptyBook = (): LastSeenBook => ({ byPiece: {}, byLoc: {}, pieces: {} });

const isStandIn = (p: Piece) => p.defId === UNKNOWN_DEF_ID;
export const isUninspectedStandIn = (p: Piece | undefined): boolean => !!p && isStandIn(p) && p.tags[UNINSPECTED] === true;

/**
 * The blank counters beneath an enemy stand-in, as the pile and the stack card show them: the stack's height shows, not
 * what is in it. The Starter Kit's "?" sits on the `counters` it hides (SK4 8.3.2); in full ASL a concealed stand-in's
 * count is the stack's whole height, the "?" itself included (ASLRB A12.11), so one fewer lies beneath it; an uninspected
 * stack's stand-in is only the counters beneath its top one (A12.16).
 */
export const blanksBeneath = (p: Piece, fullAsl: boolean): number =>
  isStandIn(p) && typeof p.tags['counters'] === 'number' ? Math.max(0, (p.tags['counters'] as number) - (fullAsl && p.tags['concealed'] === true && !isUninspectedStandIn(p) ? 1 : 0)) : 0;

/** The piece standing in the Location a piece is in: itself, or the unit holding or guarding it. */
function rootOf(view: GameState, p: Piece): Piece {
  let cur = p;
  for (let k = 0; k < 8 && (cur.loc.kind === 'held' || cur.loc.kind === 'guarded'); k++) {
    const by = view.pieces[cur.loc.by];
    if (!by) break;
    cur = by;
  }
  return cur;
}

/**
 * The book after one more view of the seat's: every enemy stack shown whole (no `uninspected` stand-in, no "?") is noted
 * under each of its counters; each `asl.cz.shown` among `events` (the step that led to this view) under its Location.
 */
export function noteView(book: LastSeenBook, view: GameState, viewer: SideId | null, events: readonly LoggedEvent[] = []): LastSeenBook {
  const at = { turn: view.turn, phase: view.phase, attacker: view.attacker };
  const stacks = new Map<string, Piece[]>();
  const partial = new Set<string>();
  let pieces = book.pieces;
  for (const p of Object.values(view.pieces)) {
    if (p.side !== viewer && !isStandIn(p) && (pieces[p.id]?.defId !== p.defId || pieces[p.id]?.side !== p.side)) {
      if (pieces === book.pieces) pieces = { ...book.pieces };
      pieces[p.id] = { defId: p.defId, side: p.side };
    }
    const root = rootOf(view, p);
    if (root.side === viewer || root.loc.kind !== 'hex') continue;
    const key = `${root.side}:${locKey(root.loc)}`;
    if (isStandIn(p)) {
      if (isUninspectedStandIn(p)) partial.add(key);
      continue;
    }
    stacks.set(key, [...(stacks.get(key) ?? []), p]);
  }
  let byPiece = book.byPiece;
  for (const [key, pieces] of stacks) {
    if (partial.has(key)) continue;
    const roots = pieces.filter((p) => p.loc.kind === 'hex').sort((a, b) => (a.id < b.id ? -1 : 1));
    const counters: SeenCounter[] = roots.flatMap((r) => [
      { defId: r.defId, ...(r.tags['broken'] === true ? { broken: true as const } : {}) },
      ...pieces.filter((p) => p !== r && rootOf(view, p).id === r.id).map((p) => ({ defId: p.defId, held: true as const })),
    ]);
    const entry: SeenEntry = { how: 'inspected', ...at, counters };
    if (byPiece === book.byPiece) byPiece = { ...book.byPiece };
    for (const p of pieces) byPiece[p.id] = entry;
  }
  const next = byPiece === book.byPiece && pieces === book.pieces ? book : { ...book, byPiece, pieces };
  return noteShown(next, at, events, viewer);
}

/** The book after the momentary showings (`asl.cz.shown`) among `events` made to `viewer` (the stack's enemy), dated `at`. */
export function noteShown(book: LastSeenBook, at: { turn: number; phase: string; attacker: SideId }, events: readonly LoggedEvent[], viewer: SideId | null): LastSeenBook {
  let byLoc = book.byLoc;
  for (const ev of events) {
    if (ev.type !== 'asl.cz.shown') continue;
    const s = ev.payload as { loc: string; side: SideId; def: string };
    if (s.side === viewer) continue;
    const key = `${s.side}:${s.loc}`;
    if (byLoc === book.byLoc) byLoc = { ...book.byLoc };
    const prev = byLoc[key];
    // Several showings in one step add up; a later step starts afresh.
    const same = prev && prev.how === 'shown' && prev.turn === at.turn && prev.phase === at.phase && prev.attacker === at.attacker;
    byLoc[key] = { how: 'shown', ...at, counters: [...(same ? prev.counters : []), { defId: s.def }] };
  }
  return byLoc === book.byLoc ? book : { ...book, byLoc };
}

/** What the seat last saw of the stack an `uninspected` stand-in stands for: by its top counter, else by its Location. */
export function lastSeenOf(book: LastSeenBook | undefined, view: GameState, standIn: Piece): SeenEntry | null {
  if (!book || standIn.loc.kind !== 'hex') return null;
  const loc = locKey(standIn.loc);
  const top = Object.values(view.pieces).find((p) => !isStandIn(p) && p.side === standIn.side && p.loc.kind === 'hex' && locKey(p.loc) === loc);
  const byTop = top ? book.byPiece[top.id] : undefined;
  const byLoc = book.byLoc[`${standIn.side}:${loc}`];
  if (byTop && byLoc) return byLoc.turn > byTop.turn ? byLoc : byTop;
  return byTop ?? byLoc ?? null;
}

/**
 * The book rebuilt from a seat's own steps (an online view's `views/{viewer}/steps`, in order), folded from the empty
 * position each view starts from: the same book the seat built while it played, so a reload loses nothing. A step that
 * no longer folds (an undo's leftover) ends the rebuild there.
 */
export function rebuildBook(engine: Engine, empty: GameState, steps: readonly { seq: number; events: LoggedEvent[] }[], viewer: SideId | null, upTo: number): LastSeenBook {
  let book = emptyBook();
  let view = empty;
  for (const step of [...steps].sort((a, b) => a.seq - b.seq)) {
    if (step.seq > upTo) break;
    try {
      view = engine.applyEvents(view, step.events);
    } catch {
      break;
    }
    book = noteView(book, view, viewer, step.events);
  }
  return book;
}

/** "Turn 2, German MPh": when an entry was seen. */
export function seenWhen(e: SeenEntry, sideName: (side: SideId) => string): string {
  return t('game.lastSeen.when', { turn: e.turn, side: sideName(e.attacker), phase: e.phase });
}

/** The stack card's line for a stack this seat may not inspect (A12.16). */
export const UNINSPECTED_TEXT = 'game.lastSeen.uninspected' as const satisfies MessageKey;
