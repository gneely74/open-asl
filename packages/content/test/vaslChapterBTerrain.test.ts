import { describe, expect, it } from 'vitest';
import { GEO, HexGridMap } from '@asl/rules';
import { pixelTracers, type BoardRaster } from '../src/los';

const { width: W, height: H, hexWidth, hexHeight } = GEO.px;

function hexCenter(col: number, n: number): { x: number; y: number } {
  const x = Math.min(hexWidth * col, W - 1);
  const y = col % 2 === 0 ? hexHeight * n - hexHeight / 2 : hexHeight * n;
  return { x, y };
}

function paintCircle(terrain: Uint8Array, col: number, n: number, radius: number, code: number) {
  const { x: cx, y: cy } = hexCenter(col, n);
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) terrain[y * W + x] = code;
    }
  }
}

describe('LOS raster classifier for Full ASL Chapter B terrain codes', () => {
  const terrain = new Uint8Array(W * H);
  // Line along row 5: C5 (col 2) -> G5 (col 6) passes through E5 (col 4).
  const traceCode = (code: number) => {
    terrain.fill(0);
    paintCircle(terrain, 4, 5, 18, code);
    const raster: BoardRaster = { board: '20', w: W, h: H, terrain };
    const map = new HexGridMap({ boards: [{ board: '20', x: 0, y: 0 }], terrain: {}, losEffect: () => 'none' });
    const { los } = pixelTracers([{ raster, x: 0, y: 0 }]);
    return los(map.hex('20C5')!, map.hex('20G5')!, map);
  };

  it('blocks LOS on factory, rowhouse wall, pine woods, and rubble codes', () => {
    const obstacles = [
      44, // Stone Building, 4 Level
      45, // Stone Factory Wall, 1.5 Level
      46, // Stone Factory Wall, 2.5 Level
      47, // Stone Factory, 1.5 Level
      48, // Stone Factory, 2.5 Level
      54, // Wooden Building, 4 Level
      55, // Wooden Factory Wall, 1.5 Level
      57, // Wooden Factory, 1.5 Level
      62, // Pine Woods
      77, // Rowhouse Wall, 1 Level
      90, // Stone Rubble
      91, // Wooden Rubble
      198, // Wooden Factory, 1 Level
    ];
    for (const code of obstacles) {
      expect(traceCode(code).clear, `code ${code} should block`).toBe(false);
    }
  });

  it('hinders same-level LOS on marsh (14), crag (26), and graveyard (28)', () => {
    const marsh = traceCode(14);
    expect(marsh.clear).toBe(true);
    expect(marsh.crossed).toEqual([{ hex: '20E5', terrain: 'marsh' }]);

    const crag = traceCode(26);
    expect(crag.clear).toBe(true);
    expect(crag.crossed).toEqual([{ hex: '20E5', terrain: 'crag' }]);

    const graveyard = traceCode(28);
    expect(graveyard.clear).toBe(true);
    expect(graveyard.crossed).toEqual([{ hex: '20E5', terrain: 'graveyard' }]);
  });

  it('leaves water, stream, gully, shellholes, and hexside codes clear in raster LOS', () => {
    const clearCodes = [
      8, // Water
      13, // Canal
      15, // Shellholes
      30, // Gully
      32, // Shallow Stream
      72, // Wall (hexside handled outside raster)
      73, // Hedge (hexside handled outside raster)
      75, // Cliff
    ];
    for (const code of clearCodes) {
      const res = traceCode(code);
      expect(res.clear, `code ${code} should be clear`).toBe(true);
      expect(res.crossed, `code ${code} should not hinder`).toEqual([]);
    }
  });
});
