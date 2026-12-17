import { describe, expect, it } from 'vitest';
import { buildMap } from '../src';

/*
 * Grain hinders in "every grain hex between the target and the firer in which the LOS crosses the grain depiction"
 * (SK1 1.1.1). Art spilling a few pixels over a hexside into a hex of other terrain counts for the hex it belongs to,
 * but a grain hex's own field along its hexside with another grain hex is its own: it hinders once there, never in both
 * hexes (ASLRB B.6: a LOS along the hexside of two Hindrance hexes passes through only one).
 */

const y = buildMap([{ board: 'y', x: 0, y: 0 }]);
const hexes = (r: { crossed: { hex: string }[] }) => r.crossed.map((c) => c.hex).sort();

describe('grain along a hexside between two grain hexes', () => {
  it('W6 to AA5 on board y crosses the open ground of Y5 and enters the field only in Z5: one Hindrance', () => {
    expect(hexes(y.los('yW6', 'yAA5'))).toEqual(['yZ5']);
    expect(hexes(y.losAt({ hex: 'yW6', height: 0 }, { hex: 'yAA5', height: 0 }))).toEqual(['yZ5']);
    expect(hexes(y.los('yAA5', 'yW6'))).toEqual(['yZ5']);
  });
});
