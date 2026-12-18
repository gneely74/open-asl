import { describe, expect, it } from 'vitest';
import { badgeSpot, clearTip, type PlaceBox } from '../src/board/tipPlacement';

/** A hint card 100 wide between y 80 and 120, beside a hovered dot at x 200. */
const hovered = { x: 200, y: 100, r: 10 };
const place = (dots: { x: number; y: number; r: number }[], left: boolean, min = -Infinity, max = Infinity) =>
  clearTip({ edge: left ? 185 : 215, left }, left ? 215 : 185, 100, 80, 120, dots, 5, min, max);

describe('a Bypass corner hint card keeps clear of the corner dots', () => {
  it('stays beside its own dot when nothing is in the way', () => {
    expect(place([hovered], true)).toEqual({ edge: 185, left: true });
    expect(place([hovered], false)).toEqual({ edge: 215, left: false });
  });

  it('never lies on its own dot', () => {
    expect(clearTip({ edge: 205, left: true }, 215, 100, 80, 120, [hovered], 5)).toEqual({ edge: 185, left: true });
  });

  it('moves further out past a dot it would cover, and past the next one that move would cover', () => {
    const a = { x: 150, y: 100, r: 10 };
    const b = { x: 70, y: 110, r: 10 };
    expect(place([hovered, a], true)).toEqual({ edge: 135, left: true });
    expect(place([hovered, a, b], true)).toEqual({ edge: 55, left: true });
    expect(place([hovered, { x: 250, y: 100, r: 10 }], false)).toEqual({ edge: 265, left: false });
  });

  it('ignores a dot above or below the card', () => {
    expect(place([hovered, { x: 150, y: 60, r: 10 }, { x: 150, y: 140, r: 10 }], true)).toEqual({ edge: 185, left: true });
  });

  it('goes to the other side when it fits, or above the dots when neither side fits', () => {
    const a = { x: 150, y: 100, r: 10 };
    expect(place([hovered, a], true, 40)).toEqual({ edge: 215, left: false });
    expect(place([hovered, a], true, 40, 300)).toEqual({ edge: 185, left: true, top: 45 });
  });
});


it('keeps a phone-sized card readable without covering a centred group of corners (#361)', () => {
  const dots = [
    { x: 232.5, y: 355, r: 14 }, { x: 213.75, y: 387.25, r: 14 },
    { x: 176.25, y: 387.25, r: 14 }, { x: 157.5, y: 355, r: 14 },
    { x: 176.25, y: 322.75, r: 14 }, { x: 213.75, y: 322.75, r: 14 },
  ];
  const width = 234, height = 93;
  const box = clearTip({ edge: 212.5, left: true }, 252.5, width, 286.5, 379.5, dots, 6, 4, 386, 200, 460);
  const x = box.left ? box.edge - width : box.edge;
  const y = box.top ?? 286.5;
  expect(x).toBeGreaterThanOrEqual(4);
  expect(x + width).toBeLessThanOrEqual(386);
  expect(y).toBeGreaterThanOrEqual(200);
  expect(y + height).toBeLessThanOrEqual(460);
  for (const d of dots) expect(d.x + d.r > x && d.x - d.r < x + width && d.y + d.r > y && d.y - d.r < y + height).toBe(false);
});

it('bounds the card when a very short pane has no space clear of every dot', () => {
  const box = clearTip({ edge: 35, left: true }, 65, 90, 0, 40, [{ x: 50, y: 20, r: 20 }], 5, 0, 100, 0, 40);
  expect(box).toEqual({ edge: 90, left: true, top: 0, crowded: true });
});

describe('a hex badge keeps clear of the handles about its hex and their tags', () => {
  // A hex 100 high centred at the origin; handles 75 out on the top arc, each a 28 box with a 60 × 14 tag beyond it.
  const handles = (angles: number[]): PlaceBox[] =>
    angles.flatMap((deg) => {
      const a = (deg * Math.PI) / 180;
      const x = Math.sin(a) * 75;
      const y = -Math.cos(a) * 75;
      const lx = x + Math.sin(a) * 50;
      const ly = y - Math.cos(a) * 25;
      return [{ x0: x - 14, y0: y - 14, x1: x + 14, y1: y + 14 }, { x0: lx - 30, y0: ly - 7, x1: lx + 30, y1: ly + 7 }];
    });
  const ABOVE = -63;
  const BELOW = 63;
  const covers = (y: number, boxes: PlaceBox[]) => boxes.some((b) => b.x1 > -90 && b.x0 < 90 && b.y1 > y - 10 && b.y0 < y + 10);

  it('above its hex when no handle is there', () => {
    expect(badgeSpot(0, 180, 20, [ABOVE, BELOW], 0, [], 3)).toBe(ABOVE);
    expect(badgeSpot(0, 180, 20, [ABOVE, BELOW], 0, handles([180]), 3)).toBe(ABOVE);
  });

  it('a window\'s three choices on the top arc (JOIN CHECK, JOIN CHECK, SNIPER CHECK): under the hex, none covered', () => {
    const boxes = handles([-60, 0, 60]);
    expect(covers(ABOVE, boxes)).toBe(true);
    const y = badgeSpot(0, 180, 20, [ABOVE, BELOW], 0, boxes, 3);
    expect(y).toBe(BELOW);
    expect(covers(y, boxes)).toBe(false);
  });

  it('two choices whose tags reach over the hex top (ATTACK, FORFEIT): their tags stay in view', () => {
    const boxes = handles([-60, 60]);
    expect(covers(badgeSpot(0, 180, 20, [ABOVE, BELOW], 0, boxes, 3), boxes)).toBe(false);
  });

  it('two pills on one hex (the moving stack\'s MF above, a Fire Lane order banner below, A9.222): neither covers the other, either order', () => {
    const box = (y: number, w: number): PlaceBox => ({ x0: -w / 2, y0: y - 10, x1: w / 2, y1: y + 10 });
    // The banner asks for the spot under the hex, the MF badge for the one above: each gets its own.
    const banner = badgeSpot(0, 300, 20, [BELOW, ABOVE], 0, [], 3);
    const mf = badgeSpot(0, 80, 20, [ABOVE, BELOW], 0, [box(banner, 300)], 3);
    expect([banner, mf]).toEqual([BELOW, ABOVE]);
    // Both asking for the same spot: the second steps to the other side.
    const first = badgeSpot(0, 80, 20, [ABOVE, BELOW], 0, [], 3);
    const second = badgeSpot(0, 300, 20, [ABOVE, BELOW], 0, [box(first, 80)], 3);
    expect(first).toBe(ABOVE);
    expect(covers(second, [box(first, 80)])).toBe(false);
  });

  it('handles all round: it steps out past them, on its side of the hex', () => {
    const boxes = handles([0, 60, 120, 180, 240, 300]);
    const up = badgeSpot(0, 180, 20, [ABOVE, BELOW], 0, boxes, 3);
    expect(up).toBeLessThan(ABOVE);
    expect(covers(up, boxes)).toBe(false);
    const down = badgeSpot(0, 180, 20, [BELOW, ABOVE], 0, boxes, 3);
    expect(down).toBeGreaterThan(BELOW);
    expect(covers(down, boxes)).toBe(false);
  });
});
