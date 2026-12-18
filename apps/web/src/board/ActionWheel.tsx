import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { playSfx } from '../audio/engine';
import { t } from '../i18n';

/**
 * An entry on the action wheel: either something to do, or a category that opens a nested ring.
 * Categories can nest arbitrarily deep, so phases with many options stay readable.
 */
export type WheelItem =
  | { kind: 'action'; label: string; icon?: string; hint?: string; disabled?: boolean; active?: boolean; /** The wheel stays open (back at its top ring) after this: a choice that changes what it offers. */ stay?: boolean; /** Counter art shown on the tile (a SW's VASL counter): image URLs with their names. */ images?: { src: string; alt: string }[]; onSelect(): void }
  | { kind: 'group'; label: string; icon?: string; hint?: string; children: WheelItem[] };

export const action = (label: string, onSelect: () => void, extra: Partial<Omit<Extract<WheelItem, { kind: 'action' }>, 'kind' | 'label' | 'onSelect'>> = {}): WheelItem => ({
  kind: 'action',
  label,
  onSelect,
  ...extra,
});
export const group = (label: string, children: WheelItem[], extra: { icon?: string; hint?: string } = {}): WheelItem => ({ kind: 'group', label, children, ...extra });

interface Props {
  /** Where the wheel is centred, in board-pane pixels. */
  at: { x: number; y: number };
  /** Shown in the hub at the top level (the hex). */
  title: string;
  items: WheelItem[];
  onClose(): void;
  /** Said when there is nothing to offer here: what the player can do instead. */
  emptyHint?: string;
}

/**
 * While a wheel is up, a press anywhere but on the wheel itself only closes it: the map, the counters, the stack card,
 * the HUD and the side panel all ignore it, so the click that dismisses the wheel never also gives an order. Listened
 * for on the window in the capture phase, ahead of the map canvas's own pointer handlers and React's.
 *
 * Only a press that begins while the wheel is up is held back: the finger whose long press opened the wheel still
 * lifts on the map, which needs that release to end its press. A context menu the map has already swallowed (a touch
 * screen's own long-press menu) leaves the wheel open. A dialog (a Modal) over the wheel still takes its clicks.
 * `inside` is the wheel's own element.
 */
const SHIELDED = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchend'] as const;
export function useClickShield(inside: { current: HTMLElement | null }, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    /** A press outside the wheel has begun since it opened: the rest of that press is held back too. */
    let pressing = false;
    const shield = (e: Event) => {
      const t = e.target instanceof Node ? e.target : null;
      if (t && inside.current?.contains(t)) return;
      if (t instanceof Element && t.closest('[role="dialog"], .set-backdrop')) return;
      const starts = e.type === 'pointerdown' || e.type === 'mousedown' || e.type === 'touchstart';
      if (starts) pressing = true;
      else if (e.type === 'contextmenu') {
        if (e.defaultPrevented) return;
      } else if (!pressing) return;
      // Not on a touch: cancelling it would also cancel the click that closes the wheel.
      if (e.cancelable && !e.type.startsWith('touch')) e.preventDefault();
      e.stopPropagation();
      // The press ends with its click (or, for the right button, its context menu): the wheel goes then, so no part
      // of the same press reaches what lies under it.
      if (e.type === 'click' || e.type === 'contextmenu') {
        pressing = false;
        close.current();
      }
    };
    for (const type of SHIELDED) window.addEventListener(type, shield, { capture: true, passive: false });
    return () => {
      for (const type of SHIELDED) window.removeEventListener(type, shield, { capture: true });
    };
  }, [inside]);
}

/** How long the "nothing to do" note stays up on its own. */
const EMPTY_MS = 2600;

const RADIUS = 92;
/** More than this many entries on one ring gets a second, wider ring. */
const PER_RING = 8;
/** Clearance kept between the wheel and the edge of what can be seen. */
const EDGE = 8;
/** Half the hub's footprint, its dark halo included. */
const HUB = 44;
/** An entry's footprint before it is measured (`.aw-item`: 92 px wide, 40 px tall on one line). */
const TILE = { w: 92, h: 40 };
/** Space kept between two entries. */
const GAP = 4;

export interface TileSize {
  w: number;
  h: number;
}

/**
 * Where each entry of a ring sits: the centre of its tile, relative to the wheel's centre. Entries spread evenly from
 * 12 o'clock; a crowded ring spills onto an outer one. A ring sits on an ellipse (entries are wider than tall), sized
 * at first from a one-line tile, then widened until no two tiles (as measured: a long label wraps into a taller one)
 * and no tile and the hub come within `GAP` of each other.
 */
export function ringLayout(sizes: TileSize[]): { x: number; y: number }[] {
  const n = sizes.length;
  const out: { x: number; y: number }[] = [];
  const rect = (i: number, c: { x: number; y: number }) => ({ x0: c.x - sizes[i]!.w / 2, y0: c.y - sizes[i]!.h / 2, x1: c.x + sizes[i]!.w / 2, y1: c.y + sizes[i]!.h / 2 });
  const clear = (a: ReturnType<typeof rect>, b: { x0: number; y0: number; x1: number; y1: number }) => a.x1 + GAP <= b.x0 || b.x1 + GAP <= a.x0 || a.y1 + GAP <= b.y0 || b.y1 + GAP <= a.y0;
  const hub = { x0: -HUB, y0: -HUB, x1: HUB, y1: HUB };
  for (let ring = 0; ring * PER_RING < n; ring++) {
    const first = ring * PER_RING;
    const inRing = Math.min(PER_RING, n - first);
    // Wide enough that the neighbours of the top entry clear its width, tall enough that a side entry's clear its height.
    const sin = Math.sin(Math.min((2 * Math.PI) / inRing, Math.PI / 2));
    let rx = Math.max(RADIUS, Math.round(108 / sin)) + ring * 84;
    let ry = Math.max(RADIUS, Math.round(64 / sin)) + ring * 64;
    const at = (ex: number, ey: number) =>
      Array.from({ length: inRing }, (_, j) => {
        const ang = (j / inRing) * 2 * Math.PI - Math.PI / 2 + (ring % 2 ? Math.PI / inRing : 0);
        return { x: Math.cos(ang) * ex, y: Math.sin(ang) * ey };
      });
    let spots = at(rx, ry);
    for (let k = 0; k < 40; k++) {
      const rects = spots.map((c, j) => rect(first + j, c));
      const placed = out.map((c, i) => rect(i, c));
      const ok = rects.every((r, j) => clear(r, hub) && placed.every((p) => clear(r, p)) && rects.every((q, m) => m === j || clear(r, q)));
      if (ok) break;
      rx *= 1.06;
      ry *= 1.06;
      spots = at(rx, ry);
    }
    out.push(...spots);
  }
  return out;
}

/**
 * Radial context menu. Click an action to run it (the wheel closes), click a category to open
 * its ring in place; the hub shows where you are and takes you back up a level. Escape or a
 * click anywhere else closes it, and that click does nothing else (see `useClickShield`).
 */
export function ActionWheel(props: Props) {
  // Nothing to offer: a short note where the player clicked, not an empty wheel.
  if (props.items.length === 0) return <EmptyWheel {...props} />;
  return <Wheel {...props} />;
}

function EmptyWheel({ at, title, onClose, emptyHint }: Props) {
  // Kept inside the visible part of the board, clear of its edges (and the strip along the bottom).
  const backdrop = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useClickShield(note, onClose);
  useLayoutEffect(() => {
    const bd = backdrop.current;
    const el = note.current;
    if (!bd || !el) return;
    const r = bd.getBoundingClientRect();
    const w = el.offsetWidth / 2 + EDGE;
    const h = el.offsetHeight / 2 + EDGE;
    const right = Math.min(r.right, window.innerWidth) - r.left;
    const bottom = Math.min(r.bottom, window.innerHeight) - r.top - 64;
    setPos({ x: Math.min(Math.max(at.x, w), right - w), y: Math.min(Math.max(at.y, h), bottom - h) });
  }, [at.x, at.y]);
  useEffect(() => {
    const t = setTimeout(onClose, EMPTY_MS);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  return (
    <div ref={backdrop} className="aw-backdrop">
      <div ref={note} className="aw-empty" style={{ left: pos.x, top: pos.y }} role="status">
        <b>{t('board.actionWheel.nothingIn', { title })}</b>
        {emptyHint && <span>{emptyHint}</span>}
      </div>
    </div>
  );
}

function Wheel({ at, title, items, onClose }: Props) {
  const [path, setPath] = useState<number[]>([]);
  /** The reason a greyed entry the player clicked cannot be chosen (shown under the wheel; touch screens have no tooltips). */
  const [why, setWhy] = useState<string | null>(null);
  // The ring being shown: walk the path down through the groups.
  const level = useMemo(() => {
    let list = items;
    const crumbs: string[] = [];
    for (const i of path) {
      const it = list[i];
      if (!it || it.kind !== 'group') break;
      crumbs.push(it.label);
      list = it.children;
    }
    return { list, crumbs };
  }, [items, path]);

  useEffect(() => {
    // Deferred a tick so a mount that is immediately undone (dev double-mount) stays silent.
    let opened = false;
    const t = setTimeout(() => {
      opened = true;
      playSfx('ui.open');
    }, 0);
    return () => {
      clearTimeout(t);
      if (opened) playSfx('ui.close');
    };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (path.length) setPath((p) => p.slice(0, -1));
        else onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [path.length, onClose]);

  // Opened near an edge, the wheel slides inward until every entry can be clicked, and a tether
  // marks the hex or counter it belongs to. Measured per ring: a nested one has its own size.
  const backdrop = useRef<HTMLDivElement>(null);
  const wheel = useRef<HTMLDivElement>(null);
  const [centre, setCentre] = useState(at);
  useClickShield(wheel, onClose);
  // The entries' rendered sizes (a long label wraps into a taller tile), measured before the ring is shown.
  const [sizes, setSizes] = useState<TileSize[]>([]);
  useLayoutEffect(() => {
    const w = wheel.current;
    if (!w) return;
    const got = [...w.querySelectorAll<HTMLElement>('.aw-item')].map((el) => (el.offsetWidth > 0 ? { w: el.offsetWidth, h: el.offsetHeight } : TILE));
    setSizes((old) => (old.length === got.length && old.every((o, i) => o.w === got[i]!.w && o.h === got[i]!.h) ? old : got));
  }, [level]);
  useLayoutEffect(() => {
    const bd = backdrop.current;
    const w = wheel.current;
    if (!bd || !w) return;
    let [x0, y0, x1, y1] = [-HUB, -HUB, HUB, HUB];
    for (const el of w.querySelectorAll<HTMLElement>('.aw-item')) {
      const x = Number(el.dataset.x) + el.offsetLeft;
      const y = Number(el.dataset.y) + el.offsetTop;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + el.offsetWidth);
      y1 = Math.max(y1, y + el.offsetHeight);
    }
    // The visible part of the pane, in its own pixels.
    const r = bd.getBoundingClientRect();
    const left = Math.max(r.left, 0) - r.left + EDGE;
    const right = Math.min(r.right, window.innerWidth) - r.left - EDGE;
    const top = Math.max(r.top, 0) - r.top + EDGE;
    // The match strip floats over the foot of the pane (`--strip-clear`, as the other overlays keep clear of it): an
    // entry under it could not be clicked.
    const strip = parseFloat(getComputedStyle(bd).getPropertyValue('--strip-clear')) || 0;
    const bottom = Math.min(r.bottom, window.innerHeight) - r.top - EDGE - strip;
    const fit = (c: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(c, lo), hi));
    setCentre({ x: fit(at.x, left - x0, right - x1), y: fit(at.y, top - y0, bottom - y1) });
  }, [at.x, at.y, level, sizes]);
  const moved = Math.hypot(centre.x - at.x, centre.y - at.y);

  const n = level.list.length;
  const tiles = level.list.map((_, i) => sizes[i] ?? TILE);
  const centres = ringLayout(tiles);
  /** The translation of entry `i` from the wheel's centre: its tile centred on its place in the ring (see `ringLayout`). */
  const place = (i: number) => ({ x: centres[i]!.x - tiles[i]!.w / 2 + TILE.w / 2, y: centres[i]!.y - tiles[i]!.h / 2 + TILE.h / 2 });
  // The note under the wheel clears its lowest entry (and the hub).
  const whyTop = Math.max(78, ...centres.map((c, i) => c.y + tiles[i]!.h / 2 + 10));
  const hubLabel = level.crumbs.length ? level.crumbs[level.crumbs.length - 1]! : title;
  const hubSub = level.crumbs.length ? `◂ ${t('board.actionWheel.back')}` : n === 0 ? t('board.actionWheel.nothingToDo') : t('board.actionWheel.options', { count: n });

  return (
    <div ref={backdrop} className="aw-backdrop">
      {moved > 1 && (
        <>
          <div
            className="aw-tether"
            style={{ left: at.x, top: at.y, width: moved, transform: `rotate(${Math.atan2(centre.y - at.y, centre.x - at.x)}rad)` }}
          />
          <div className="aw-anchor" style={{ left: at.x, top: at.y }} />
        </>
      )}
      <div ref={wheel} className="aw" style={{ left: centre.x, top: centre.y }} onClick={(e) => e.stopPropagation()}>
        <button
          className={`aw-hub ${level.crumbs.length ? 'back' : ''}`}
          onClick={() => (path.length ? setPath((p) => p.slice(0, -1)) : onClose())}
          title={path.length ? t('board.actionWheel.backTitle') : t('board.actionWheel.close')}
        >
          {/* A long label (a submenu's name, "Sniper orders…") wraps onto two smaller lines rather than being cut. */}
          <span className={`aw-hub-title${hubLabel.length > 8 ? ' long' : ''}`}>{hubLabel}</span>
          <span className="aw-hub-sub">{hubSub}</span>
        </button>
        {why && (
          <div className="aw-why" role="status" style={{ top: whyTop }}>
            {why}
          </div>
        )}
        {level.list.map((it, i) => {
          const { x, y } = place(i);
          const disabled = it.kind === 'action' && it.disabled;
          return (
            <button
              key={`${level.crumbs.join('/')}/${i}/${it.label}`}
              className={`aw-item ${it.kind} ${disabled ? 'disabled' : ''} ${it.kind === 'action' && it.active ? 'active' : ''}`}
              data-x={x}
              data-y={y}
              style={{ transform: `translate(${x}px, ${y}px)`, animationDelay: `${i * 22}ms` }}
              title={it.hint ?? it.label}
              aria-disabled={disabled || undefined}
              onPointerEnter={() => !disabled && playSfx('ui.tick')}
              onClick={() => {
                // A greyed entry is not chosen: clicking it says why it cannot be.
                if (disabled) {
                  setWhy(it.hint ?? t('board.actionWheel.notPossible', { action: it.label }));
                  return;
                }
                setWhy(null);
                if (it.kind === 'group') {
                  playSfx('ui.open');
                  setPath((p) => [...p, i]);
                } else {
                  playSfx('ui.select');
                  it.onSelect();
                  if (it.stay) setPath([]);
                  else onClose();
                }
              }}
            >
              {it.icon && <span className="aw-icon">{it.icon}</span>}
              {it.kind === 'action' && it.images?.length ? (
                <span className="aw-chits">
                  {it.images.map((im, k) => (
                    <img key={k} className="aw-chit" src={im.src} alt={im.alt} />
                  ))}
                </span>
              ) : null}
              <span className="aw-label">{it.label}</span>
              {it.kind === 'group' && <span className="aw-more">▸</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
