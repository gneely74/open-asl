import { describe, expect, it } from 'vitest';
import { buildMap } from '../src';

/*
 * VASL's LOS raster is half the board art's resolution, so a building corner can come out a pixel short. Where the art
 * shows the LOS crossing roof on both sides of the line, the building blocks it (A6.1); a corrected raster pixel makes it so.
 */

const y = buildMap([{ board: 'y', x: 0, y: 0 }]);

describe('raster corrections', () => {
  it('board y: L7 to P4 crosses the south-east roof corner of the N5 stone building and is blocked, both ways', () => {
    expect(y.los('yL7', 'yP4')).toMatchObject({ clear: false });
    expect(y.los('yP4', 'yL7')).toMatchObject({ clear: false });
    expect(y.losAt({ hex: 'yL7', height: 0 }, { hex: 'yP4', height: 0 })).toMatchObject({ clear: false, obstacle: { hex: 'yN5' } });
    // The same line on to T1 is blocked there too.
    expect(y.los('yL7', 'yT1')).toMatchObject({ clear: false });
  });

});
