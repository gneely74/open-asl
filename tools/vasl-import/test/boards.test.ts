import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GEO } from '@asl/rules';
import { decodeRaster } from '../../../packages/content/src/los';
import { CODES, deriveBoard, hexCenter, terrainIdFor, type LosGrid } from '../src/boards';
import { LOS_1 } from '../../../packages/content/src/generated/los-1';
import { LOS_M } from '../../../packages/content/src/generated/los-m';
import { LOS_N } from '../../../packages/content/src/generated/los-n';
import { LOS_O } from '../../../packages/content/src/generated/los-o';
import { LOS_T } from '../../../packages/content/src/generated/los-t';
import { LOS_U } from '../../../packages/content/src/generated/los-u';
import { LOS_V } from '../../../packages/content/src/generated/los-v';
import { LOS_W } from '../../../packages/content/src/generated/los-w';
import { LOS_X } from '../../../packages/content/src/generated/los-x';
import { LOS_Y } from '../../../packages/content/src/generated/los-y';
import { LOS_Z } from '../../../packages/content/src/generated/los-z';

const { width: W, height: H } = GEO.px;

function blankGrid(): LosGrid {
  return {
    widthHexes: GEO.columns,
    heightHexes: GEO.rows,
    w: W,
    h: H,
    terrain: new Uint8Array(W * H),
    elevation: new Int8Array(W * H),
    hasHills: false,
  };
}

function paintCircle(grid: LosGrid, col: number, n: number, radius: number, code: number) {
  const { x: cx, y: cy } = hexCenter(col, n);
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) grid.terrain[y * grid.w + x] = code;
    }
  }
}

describe('VASL board importer Chapter B terrain codes', () => {
  it('maps all Chapter B terrain codes in terrainIdFor without returning null', () => {
    expect(terrainIdFor(CODES.water)).toBe('water');
    expect(terrainIdFor(CODES.shallowWater)).toBe('water');
    expect(terrainIdFor(CODES.river)).toBe('water');
    expect(terrainIdFor(CODES.shallowRiver)).toBe('water');
    expect(terrainIdFor(CODES.canal)).toBe('water');

    expect(terrainIdFor(CODES.dryStream)).toBe('stream');
    expect(terrainIdFor(CODES.shallowStream)).toBe('stream');
    expect(terrainIdFor(CODES.deepStream)).toBe('stream');
    expect(terrainIdFor(CODES.floodedStream)).toBe('stream');

    expect(terrainIdFor(CODES.gully)).toBe('gully');
    expect(terrainIdFor(CODES.marsh)).toBe('marsh');
    expect(terrainIdFor(CODES.crag)).toBe('crag');
    expect(terrainIdFor(CODES.shellholes)).toBe('shellholes');
    expect(terrainIdFor(CODES.graveyard)).toBe('graveyard');
    expect(terrainIdFor(CODES.plowed)).toBe('plowed');
    expect(terrainIdFor(CODES.pineWoods)).toBe('woods');

    expect(terrainIdFor(CODES.stoneFactory1)).toBe('building-stone');
    expect(terrainIdFor(CODES.stoneFactory2)).toBe('building-stone');
    expect(terrainIdFor(CODES.stoneFactoryWall1)).toBe('building-stone');
    expect(terrainIdFor(CODES.woodFactory1)).toBe('building-wood');
    expect(terrainIdFor(CODES.woodFactoryWall2)).toBe('building-wood');
    expect(terrainIdFor(CODES.rowhouseWall2)).toBe('building-stone');

    expect(terrainIdFor(CODES.bridgeStoneSingle)).toBe('open');
    expect(terrainIdFor(CODES.bridgeWoodSingle)).toBe('open');
    expect(terrainIdFor(CODES.bridgeStone)).toBe('open');
    expect(terrainIdFor(CODES.bridgeWood)).toBe('open');
    expect(terrainIdFor(CODES.wall)).toBe('open');
    expect(terrainIdFor(CODES.hedge)).toBe('open');
    expect(terrainIdFor(CODES.bocage)).toBe('open');
    expect(terrainIdFor(CODES.cliff)).toBe('open');

    expect(terrainIdFor(255)).toBeNull();
  });

  it('derives Chapter B terrains, factories, bridges, and hexside codes with zero warnings', () => {
    const g = blankGrid();
    paintCircle(g, 2, 2, 26, CODES.water); // 20C2
    paintCircle(g, 2, 4, 26, CODES.canal); // 20C4
    paintCircle(g, 4, 2, 16, CODES.shallowStream); // 20E2
    paintCircle(g, 4, 4, 16, CODES.gully); // 20E4
    paintCircle(g, 6, 2, 26, CODES.marsh); // 20G2
    paintCircle(g, 6, 4, 26, CODES.crag); // 20G4
    paintCircle(g, 8, 2, 26, CODES.shellholes); // 20I2
    paintCircle(g, 8, 4, 26, CODES.graveyard); // 20I4
    paintCircle(g, 10, 2, 22, CODES.stoneFactory1); // 20K2
    paintCircle(g, 10, 4, 22, CODES.woodFactory2); // 20K4

    // Stone bridge over stream in M2
    paintCircle(g, 12, 2, 20, CODES.shallowStream);
    paintCircle(g, 12, 2, 8, CODES.bridgeStoneSingle);

    // Wooden bridge over gully in M4
    paintCircle(g, 12, 4, 20, CODES.gully);
    paintCircle(g, 12, 4, 8, CODES.bridgeWoodSingle);

    // Hexside codes on open ground hexes must not warn or corrupt hex terrain
    paintCircle(g, 14, 2, 6, CODES.wall); // 20O2
    paintCircle(g, 14, 4, 6, CODES.hedge); // 20O4
    paintCircle(g, 14, 6, 6, CODES.cliff); // 20O6

    const d = deriveBoard('20', g);
    expect(d.warnings).toEqual([]);

    expect(d.hexes['20C2']?.terrain).toBe('water');
    expect(d.hexes['20C4']?.terrain).toBe('water');
    expect(d.hexes['20E2']?.terrain).toBe('stream');
    expect(d.hexes['20E4']?.terrain).toBe('gully');
    expect(d.hexes['20G2']?.terrain).toBe('marsh');
    expect(d.hexes['20G4']?.terrain).toBe('crag');
    expect(d.hexes['20I2']?.terrain).toBe('shellholes');
    expect(d.hexes['20I4']?.terrain).toBe('graveyard');

    expect(d.hexes['20K2']?.terrain).toBe('building-stone');
    expect(d.hexes['20K2']?.features).toContain('factory');
    expect(d.hexes['20K2']?.buildingId).toBeDefined();

    expect(d.hexes['20K4']?.terrain).toBe('building-wood');
    expect(d.hexes['20K4']?.features).toContain('factory');
    expect(d.hexes['20K4']?.buildingId).toBeDefined();

    expect(d.hexes['20M2']?.terrain).toBe('stream');
    expect(d.hexes['20M2']?.features).toContain('bridge:stone');

    expect(d.hexes['20M4']?.terrain).toBe('gully');
    expect(d.hexes['20M4']?.features).toContain('bridge:wood');

    expect(d.hexes['20O2']?.terrain).toBe('open');
    expect(d.hexes['20O4']?.terrain).toBe('open');
    expect(d.hexes['20O6']?.terrain).toBe('open');
  });

  it('produces identical output to committed boards.json for all existing Starter Kit boards and board 1', () => {
    const committed = JSON.parse(readFileSync(join(import.meta.dirname, '../../../packages/content/src/generated/boards.json'), 'utf8')) as Record<
      string,
      { hexes: Record<string, unknown>; roadHexsides: [string, string][] }
    >;
    const rasters = {
      '1': LOS_1,
      m: LOS_M,
      n: LOS_N,
      o: LOS_O,
      t: LOS_T,
      u: LOS_U,
      v: LOS_V,
      w: LOS_W,
      x: LOS_X,
      y: LOS_Y,
      z: LOS_Z,
    };
    for (const [board, src] of Object.entries(rasters)) {
      const r = decodeRaster(board, src);
      const grid: LosGrid = {
        widthHexes: GEO.columns,
        heightHexes: GEO.rows,
        w: r.w,
        h: r.h,
        terrain: r.terrain,
        elevation: r.elevation ?? new Int8Array(r.w * r.h),
        hasHills: !!r.elevation,
      };
      const derived = deriveBoard(board, grid);
      expect(derived.warnings, `${board} warnings`).toEqual([]);
      expect(derived.hexes, `${board} hexes`).toEqual(committed[board]!.hexes);
      expect(derived.roadHexsides, `${board} roadHexsides`).toEqual(committed[board]!.roadHexsides);
    }
  });
});
