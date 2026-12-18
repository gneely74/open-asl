import { Container, Graphics, Text } from 'pixi.js';
import type { HexId } from '@asl/engine';
import type { LaneGrain } from '@asl/rules';

/*
 * Fire Lanes on the board (ASLRB A9.22, A9.221): a translucent ribbon from the MG's hexside (an Alternate Hex Grain's from
 * the hexspine it runs along) to the lane counter, the FP it exerts in each Location as a chip on the ribbon ("4" in the
 * ADJACENT hex, A7.371 EX), the hexes of the grain where it exerts nothing (out of the MG's LOS or Normal Range) hatched, and
 * the counter at its end: VASL's Fire Lane Residual FP counter, turned so "the arrow points back along the Fire Lane Hex Grain
 * to the firing MG" (A9.22), with the ID letter of its MG. Shown to both sides. In the `fireLane` step every grain the
 * counter may go along is drawn faint, with a ring on each hex it may go in; the placement under the pointer or chosen is
 * drawn in full, in amber. Where two or more lanes cross the Location a moving stack entered, those its owner may pick next
 * are lit in amber too (A9.222).
 */

/** A lane as the board draws it: placed (`preview` unset) or the placement hovered in the `fireLane` step. */
export interface LaneDrawing {
  id: string;
  /** The MG's hex, the grain, the hexes from the MG (not included) to the counter, the counter's hex. */
  from: HexId;
  grain: LaneGrain;
  path: HexId[];
  end: HexId;
  /** The FP it exerts in each hex where it exerts any, and the path's hexes where it exerts none. */
  chips: { hex: HexId; fp: number }[];
  gaps: HexId[];
  /** The FP printed on the counter: the IFT column one left of the MG's FP (A9.22). */
  fp: number;
  preview?: boolean;
  /** A placed lane lit for its owner to pick (the order of lanes crossing a Location, A9.222): drawn in amber, as a preview. */
  lit?: boolean;
  /** A grain the counter may be placed along (the `fireLane` step): drawn faint to the end of `path`, `placements` ringed. */
  faint?: boolean;
  placements?: HexId[];
}

export interface Pt {
  x: number;
  y: number;
}

export interface LaneGeometry {
  /** The ribbon's centre line, from the MG's hexside (or hexspine) to the counter's hex centre, and its width. */
  start: Pt;
  stop: Pt;
  width: number;
  /** Unit vector from the MG along the lane. */
  dir: Pt;
  chips: (Pt & { hex: HexId; text: string })[];
  gaps: (Pt & { hex: HexId; r: number })[];
  /**
   * Where the counter goes; `back`, the direction back to the MG (radians, clockwise from up on screen); `turn`, the rotation
   * that points the counter art's arrow (printed pointing right) at the MG.
   */
  counter: Pt & { back: number; turn: number };
  /** The rings of the hexes the counter may be placed in (a faint grain). */
  rings: (Pt & { hex: HexId })[];
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: Pt) => Math.hypot(a.x, a.y);

/**
 * Where a lane's ribbon, chips, gaps and counter go, in the coordinates `at` gives hex centres in (view pixels).
 * A Hex Grain runs through the hex centres; an Alternate Hex Grain runs along hexsides, through the hexspines of every second
 * hex (A9.221), so its ribbon is set off to the side named, over the hexes it attacks. Null when a hex is not on the map.
 */
export function laneGeometry(lane: LaneDrawing, at: (hex: HexId) => Pt | null, crowded: (hex: HexId) => boolean = () => false): LaneGeometry | null {
  const mg = at(lane.from);
  const end = at(lane.end);
  const first = lane.path[0] ? at(lane.path[0]) : null;
  if (!mg || !end || !first) return null;
  const span = sub(end, mg);
  const d = len(span);
  const step = len(sub(first, mg));
  if (d < 1 || step < 1) return null;
  const dir = { x: span.x / d, y: span.y / d };
  // Hexside (half a hex step) on a Hex Grain; the hexspine's corner (one hex radius, step / √3) on an Alternate one.
  const lead = lane.grain === 'hex' ? step / 2 : step / Math.sqrt(3);
  // An Alternate Hex Grain's side: toward the first hex of its zigzag (off the line), a quarter step.
  const toFirst = sub(first, mg);
  const across = toFirst.x * -dir.y + toFirst.y * dir.x;
  const side = lane.grain === 'hex' || Math.abs(across) < 1 ? 0 : Math.sign(across) * step * 0.22;
  const perp = { x: -dir.y * side, y: dir.x * side };
  const start = { x: mg.x + dir.x * lead + perp.x, y: mg.y + dir.y * lead + perp.y };
  const stop = { x: end.x + perp.x, y: end.y + perp.y };
  // Each chip sits a fifth of a hex before the hex centre, toward the MG (`crowded`: further, at the hex's edge): inside its
  // hex, off the counters' middle. On a Hex
  // Grain that is on the ribbon; on an Alternate one a hex beside the hexspine line keeps its chip in its own hex, drawn a
  // little toward the line. The counter's own hex needs none when the counter says the same FP.
  const onLine = (p: Pt): Pt => {
    if (lane.grain !== 'hex') {
      const t = (p.x - mg.x) * dir.x + (p.y - mg.y) * dir.y;
      const foot = { x: mg.x + dir.x * t, y: mg.y + dir.y * t };
      return { x: p.x + (foot.x - p.x) * 0.3, y: p.y + (foot.y - p.y) * 0.3 };
    }
    const t = (p.x - mg.x) * dir.x + (p.y - mg.y) * dir.y;
    return { x: mg.x + dir.x * t, y: mg.y + dir.y * t };
  };
  const chips = lane.chips.flatMap((c) => {
    const p = at(c.hex);
    if (!p || (c.hex === lane.end && c.fp === lane.fp)) return [];
    const o = onLine(p);
    // A hex with counters in it (a unit, a Residual FP counter): the chip goes back to the hex's edge, clear of them.
    const back = crowded(c.hex) ? 0.44 : 0.2;
    return [{ hex: c.hex, text: String(c.fp), x: o.x - dir.x * step * back, y: o.y - dir.y * step * back }];
  });
  const gaps = lane.gaps.flatMap((hex) => {
    const p = at(hex);
    return p ? [{ hex, x: p.x, y: p.y, r: step * 0.44 }] : [];
  });
  return { start, stop, width: step * (lane.grain === 'hex' ? 0.5 : 0.42), dir, chips, gaps, counter: { x: end.x, y: end.y, back: Math.atan2(-dir.x, dir.y), turn: Math.atan2(-dir.y, -dir.x) }, rings: (lane.placements ?? []).flatMap((hex) => {
    const p = at(hex);
    return p ? [{ hex, x: p.x, y: p.y }] : [];
  }) };
}

/**
 * The VASL Fire Lane counter's marker art for a lane (tools/vasl-import): its FP layer (1, 2, 4 or 6: the FP column left of
 * the MG's, A9.22) and the arrow of a Hex Grain or an Alternate Hex Grain (`A`). Null for an FP the module has no layer for
 * (none for a SW MG of at most 8 FP); the board then shows the Residual FP counter of that FP.
 */
export function laneCounterMarker(lane: Pick<LaneDrawing, 'fp' | 'grain'>): string | null {
  if (![1, 2, 4, 6].includes(lane.fp)) return null;
  return `FireLane${lane.fp}${lane.grain === 'hex' ? '' : 'A'}`;
}

/** The Residual FP counters' green: a lane attacks as Residual FP (A9.222). */
export const LANE_INK = 0x4f8f1c;
const LANE_FILL = 0x7fd03a;
const LANE_EDGE = 0x24480c;
const PREVIEW_FILL = 0xffc23d;
const PREVIEW_EDGE = 0x5a3c00;

/** Parallel hatch lines across a circle of radius `r` (a gap: no FP there). */
function hatch(g: Graphics, x: number, y: number, r: number) {
  const gap = r / 3;
  for (let o = -r + gap / 2; o < r; o += gap) {
    const h = Math.sqrt(r * r - o * o);
    // Lines at 45°: offset `o` across, half-length `h` along.
    const cx = x + o * Math.SQRT1_2;
    const cy = y - o * Math.SQRT1_2;
    g.moveTo(cx - h * Math.SQRT1_2, cy - h * Math.SQRT1_2).lineTo(cx + h * Math.SQRT1_2, cy + h * Math.SQRT1_2);
  }
}

/** The ribbon and the gaps' hatching, drawn under the counters; a faint grain, its ribbon and the rings of its placements. */
export function drawLaneRibbon(g: Graphics, lane: LaneDrawing, geo: LaneGeometry) {
  if (lane.faint) return drawGrainHint(g, geo);
  const amber = lane.preview || lane.lit;
  const fill = amber ? PREVIEW_FILL : LANE_FILL;
  const edge = amber ? PREVIEW_EDGE : LANE_EDGE;
  const { start, stop, width, dir } = geo;
  const nx = -dir.y * (width / 2);
  const ny = dir.x * (width / 2);
  const quad = [start.x + nx, start.y + ny, stop.x + nx, stop.y + ny, stop.x - nx, stop.y - ny, start.x - nx, start.y - ny];
  g.poly(quad).fill({ color: fill, alpha: amber ? 0.38 : 0.3 });
  // Its edges over a dark halo, so the ribbon reads on any terrain.
  for (const [w, c, a] of [[3.5, 0x111111, 0.35], [1.6, edge, 0.9]] as const) {
    g.moveTo(start.x + nx, start.y + ny).lineTo(stop.x + nx, stop.y + ny);
    g.moveTo(start.x - nx, start.y - ny).lineTo(stop.x - nx, stop.y - ny);
    g.moveTo(start.x + nx, start.y + ny).lineTo(start.x - nx, start.y - ny);
    g.stroke({ color: c, width: w, alpha: a, cap: 'round' });
  }
  for (const gp of geo.gaps) {
    g.circle(gp.x, gp.y, gp.r).fill({ color: 0x111111, alpha: 0.18 });
    hatch(g, gp.x, gp.y, gp.r);
    g.stroke({ color: 0x111111, width: 2.4, alpha: 0.55 });
    hatch(g, gp.x, gp.y, gp.r);
    g.stroke({ color: amber ? PREVIEW_FILL : 0xf3f0e4, width: 1, alpha: 0.85 });
  }
}

/** The FP chips: a round token on the ribbon in each hex where the lane exerts FP, drawn over the counters. */
export function laneChips(lane: LaneDrawing, geo: LaneGeometry, resolution = 3): Container {
  const c = new Container();
  c.label = `lane-chips:${lane.id}`;
  for (const ch of geo.chips) {
    const r = 8.5;
    const g = new Graphics();
    g.circle(ch.x + 0.8, ch.y + 1.5, r).fill({ color: 0x000000, alpha: 0.45 });
    const amber = lane.preview || lane.lit;
    g.circle(ch.x, ch.y, r).fill({ color: 0xffffff }).stroke({ color: amber ? 0xd79a00 : LANE_INK, width: 2 });
    const t = new Text({ text: ch.text, resolution, style: { fontFamily: 'Arial, Helvetica, sans-serif', fontWeight: '900', fontSize: 11, fill: amber ? 0x7a5300 : LANE_INK } });
    t.anchor.set(0.5);
    t.position.set(ch.x, ch.y + 0.5);
    c.addChild(g, t);
  }
  return c;
}

/** A grain the counter may go along: a faint band with dashed edges, and a ring on each hex it may be placed in (A9.22). */
function drawGrainHint(g: Graphics, geo: LaneGeometry) {
  const { start, stop, width, dir } = geo;
  const nx = -dir.y * (width / 2);
  const ny = dir.x * (width / 2);
  g.poly([start.x + nx, start.y + ny, stop.x + nx, stop.y + ny, stop.x - nx, stop.y - ny, start.x - nx, start.y - ny]).fill({ color: PREVIEW_FILL, alpha: 0.2 });
  const len = Math.hypot(stop.x - start.x, stop.y - start.y);
  for (const [w, c, a] of [[3, 0x111111, 0.35], [1.5, PREVIEW_FILL, 0.95]] as const) {
    for (const side of [1, -1]) {
      for (let d = 0; d < len; d += 10) {
        const e = Math.min(len, d + 6);
        g.moveTo(start.x + side * nx + dir.x * d, start.y + side * ny + dir.y * d).lineTo(start.x + side * nx + dir.x * e, start.y + side * ny + dir.y * e);
      }
    }
    g.stroke({ color: c, width: w, alpha: a });
  }
  for (const r of geo.rings) g.circle(r.x, r.y, 6).stroke({ color: 0x111111, width: 3, alpha: 0.45 }).circle(r.x, r.y, 6).stroke({ color: PREVIEW_FILL, width: 1.6, alpha: 0.9 });
}
