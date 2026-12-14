import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  DESERT_TERRAIN_EXT,
  SANGAR_MAX_SQUAD_EQUIV,
  SANGAR_OBA_TEM,
  SANGAR_TEM,
  aslDesertTerrainModule,
  desertTerrainInfo,
  desertTerrainState,
  desertVehicleStepIllegal,
  hasSangar,
  hasTrack,
  hillockLosBlocks,
  hillsideWallTem,
  sandBogCheckDrm,
  sangarCapacityIllegal,
  type DesertTerrainState,
} from '../../src/asl/desertTerrain';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeDesertGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    desertExt?: Partial<DesertTerrainState>;
  } = {},
) {
  const game = makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      // F1 Desert Open Ground
      uJ3: { terrain: 'open', features: ['desert-open'] },
      // F2 Scrub
      uK4: { terrain: 'open', features: ['scrub'] },
      // F3 Hammada
      uK5: { terrain: 'open', features: ['hammada'] },
      // F4 Deir (depression -1, +1 TEM)
      uL4: { terrain: 'open', features: ['deir'] },
      // F5 Wadi (depression -1, crest) & Wadi Cliff
      uL5: { terrain: 'open', features: ['wadi'] },
      uL6: { terrain: 'open', features: ['wadi', 'wadi-cliff'] },
      // F6 Hillock (+0.5) and Hillock Summit (+1)
      uM4: { terrain: 'open', features: ['hillock'] },
      uM5: { terrain: 'open', features: ['hillock', 'hillock:summit'] },
      // High ground (Level 2) for Hillock Summit blind-hex tests
      uK3: { terrain: 'open', elevation: 2 },
      // F7 Sand & Sand + Track
      uN4: { terrain: 'open', features: ['sand'] },
      uN5: { terrain: 'open', features: ['sand', 'track'] },
      // F8 Sangar
      uO4: { terrain: 'open', features: ['sangar'] },
      // F9 Track
      uO5: { terrain: 'open', features: ['track'] },
      // F12–F13 Cactus & Palm Grove
      uP4: { terrain: 'open', features: ['cactus'] },
      uP5: { terrain: 'open', features: ['palm-grove'] },
    },
    scenario: GE_VS_BR,
    modules: ASL,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    dice: [],
  });

  if (opts.desertExt) {
    return {
      ...game,
      state: {
        ...game.state,
        ext: {
          ...game.state.ext,
          [DESERT_TERRAIN_EXT]: {
            sangars: [],
            tracks: [],
            hillockSummits: [],
            overlays: {},
            ...opts.desertExt,
          },
        },
      },
    };
  }

  return game;
}

describe('ASLRB F1–F5: Desert Open Ground, Scrub, Hammada, Deir, and Wadi properties', () => {
  it('returns accurate terrain descriptors, hex.tem contributions, and wadi-cliff vehicle step legality', () => {
    const { engine, state } = makeDesertGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    // Non-desert open hex returns null
    expect(desertTerrainInfo(env, 'uA1')).toBeNull();

    // F1 Desert Open Ground
    const open = env.query('desert.terrainInfo', { hex: 'uJ3' }, null);
    expect(open).toMatchObject({
      kind: 'desertOpen',
      tem: 0,
      hindrance: 0,
      mfCost: 1,
      mpCost: 1,
      bogCheck: false,
      elevationOffset: 0,
      concealmentTerrain: false,
    });

    // F2 Scrub: Concealment Terrain, 0 TEM, 1 MF, 2 MP, no bog
    const scrub = desertTerrainInfo(env, 'uK4');
    expect(scrub).toMatchObject({
      kind: 'scrub',
      tem: 0,
      hindrance: 0,
      mfCost: 1,
      mpCost: 2,
      bogCheck: false,
      elevationOffset: 0,
      concealmentTerrain: true,
    });

    // F3 Hammada: +1 TEM, 2 MF, 2 MP, bog/flat tire check, -1 HE TEM
    const hammada = desertTerrainInfo(env, 'uK5');
    expect(hammada).toMatchObject({
      kind: 'hammada',
      tem: 1,
      heTem: -1,
      hindrance: 0,
      mfCost: 2,
      mpCost: 2,
      bogCheck: true,
      elevationOffset: 0,
      concealmentTerrain: false,
    });
    expect(env.query('hex.tem', { hex: 'uK5' }, 0)).toBe(1);

    // F4 Deir: depression (-1 level), +1 TEM
    const deir = desertTerrainInfo(env, 'uL4');
    expect(deir).toMatchObject({
      kind: 'deir',
      tem: 1,
      elevationOffset: -1,
      mfCost: 1,
      mpCost: 1,
      bogCheck: false,
    });
    expect(env.query('hex.tem', { hex: 'uL4' }, 0)).toBe(1);

    // F5 Wadi: depression (-1 level), +1 TEM, 2 MF, 4 MP, bog check, Crest eligible
    const wadi = desertTerrainInfo(env, 'uL5');
    expect(wadi).toMatchObject({
      kind: 'wadi',
      tem: 1,
      elevationOffset: -1,
      mfCost: 2,
      mpCost: 4,
      bogCheck: true,
      crestEligible: true,
    });
    expect(env.query('hex.tem', { hex: 'uL5' }, 0)).toBe(1);

    // Wadi Cliff blocks vehicular entry
    expect(desertVehicleStepIllegal(env, 'uL5')).toBeNull();
    expect(desertVehicleStepIllegal(env, 'uL6')).toMatch(/wadi cliff/i);
  });
});

describe('ASLRB F6: Hillock elevation (+0.5 / +1 Summit) and plateau LOS', () => {
  it('computes half-level vs summit elevation offsets and evaluates plateau LOS and blind hexes', () => {
    const { engine, state } = makeDesertGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uM4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ], {
      terrain: {
        // Line of hexes along column M: uM1 (L0) - uM2 (L0) - uM3 (Hillock +0.5) - uM4 (L0) - uM5 (L0)
        uM3: { terrain: 'open', features: ['hillock'] },
        // Adjacent Hillock Summit (+1) at uN3, with Level 2 high ground at uN1
        uN1: { terrain: 'open', elevation: 2 },
        uN3: { terrain: 'open', features: ['hillock', 'hillock:summit'] },
        // Another Hillock at uO3 and a Deir (-1) at uO5
        uO2: { terrain: 'open', features: ['hillock'] },
        uO3: { terrain: 'open', features: ['hillock'] },
        uO5: { terrain: 'open', features: ['deir'] },
      },
    });
    const env = engine.env(state);

    // Non-Summit Hillock: +0.5 elevation, Crest & Hull Down eligible
    expect(desertTerrainInfo(env, 'uM3')).toMatchObject({
      kind: 'hillock',
      elevationOffset: 0.5,
      summit: false,
      crestEligible: true,
      hullDownEligible: true,
    });

    // Hillock Summit: +1 elevation
    expect(desertTerrainInfo(env, 'uN3')).toMatchObject({
      kind: 'hillock',
      elevationOffset: 1,
      summit: true,
    });

    // F6.44: Two Level 0 hexes neither adjacent to the Hillock are blocked
    expect(hillockLosBlocks(env, 'uM1', 'uM5', 'uM3')).toBe(true);

    // F6.44: A Level 0 unit adjacent to a non-Summit Hillock can see past it to Level 0
    expect(hillockLosBlocks(env, 'uM2', 'uM5', 'uM3')).toBe(false);

    // F6.41: A unit ON a Hillock is never blocked by its own Hillock
    expect(hillockLosBlocks(env, 'uM3', 'uM5', 'uM3')).toBe(false);

    // F6.43: Unit on Hillock (+0.5) at uO2 looking over Hillock uO3 (+0.5) to Deir uO5 (-1) is blocked
    // (>= 1 full level below intervening hillock topmost height)
    expect(hillockLosBlocks(env, 'uO2', 'uO5', 'uO3')).toBe(true);

    // F6.6 / A6.4: Level 2 viewer at uN1 looking over Level 1 Summit uN3 -> uN4 (dist 1) is a Blind Hex,
    // while uN5 (dist 2) is clear
    expect(hillockLosBlocks(env, 'uN1', 'uN4', 'uN3')).toBe(true);
    expect(hillockLosBlocks(env, 'uN1', 'uN5', 'uN3')).toBe(false);
  });
});

describe('ASLRB F7: Sand movement costs and wheeled vs tracked Sand Bog DRM', () => {
  it('enforces Sand 1.5 MF / 2 MP / bogCheck and distinguishes tracked, wheeled, and truck Bog DRMs', () => {
    const { engine, state } = makeDesertGame([
      { id: 't_low', def: 'ru.T34M41', side: 'ge', hex: 'uN3' },    // tracked, low GP
      { id: 't_norm', def: 'ge.pzivf2', side: 'ge', hex: 'uN3' },   // tracked, normal GP
      { id: 'ac', def: 'ge.psw2341', side: 'ge', hex: 'uN3' },      // wheeled armored car, normal GP
      { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uN3' },       // wheeled unarmored non-British truck
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    // Sand hex properties (dry EC)
    const sand = desertTerrainInfo(env, 'uN4');
    expect(sand).toMatchObject({
      kind: 'sand',
      tem: 0,
      hindrance: 0,
      mfCost: 1.5,
      mpCost: 2,
      bogCheck: true,
    });

    // F7.31 Bog DRMs inside Sand hex uN4:
    // Low-GP tracked tank: 0
    expect(sandBogCheckDrm(env, 't_low', 'uN4')).toBe(0);
    // Normal-GP tracked tank: +1
    expect(sandBogCheckDrm(env, 't_norm', 'uN4')).toBe(1);
    // Wheeled armored car (normal GP + not fully-tracked): +2
    expect(sandBogCheckDrm(env, 'ac', 'uN4')).toBe(2);
    // Non-British unarmored truck (normal GP + not fully-tracked + truck): +3
    expect(sandBogCheckDrm(env, 'trk', 'uN4')).toBe(3);

    // Track in Sand hex uN5 eliminates Sand Bog DR and reduces cost to 1
    expect(sandBogCheckDrm(env, 'ac', 'uN5')).toBe(0);
    expect(desertTerrainInfo(env, 'uN5')).toMatchObject({
      kind: 'sand',
      mfCost: 1,
      mpCost: 1,
      bogCheck: false,
    });

    // Open Ground hex uN3 Accessible to Sand uN4 gets -1 DRM (e.g. wheeled AC: +2 - 1 = +1)
    expect(sandBogCheckDrm(env, 'ac', 'uN3')).toBe(1);

    // Wet / Mud EC reduces Sand MF/MP and gives -1 Sand Bog DRM
    const wetGame = makeDesertGame(
      [
        { id: 'ac', def: 'ge.psw2341', side: 'ge', hex: 'uN3' },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
      ],
      { desertExt: { wetOrMud: true } },
    );
    const wetEnv = wetGame.engine.env(wetGame.state);
    expect(desertTerrainState(wetEnv).wetOrMud).toBe(true);
    expect(desertTerrainInfo(wetEnv, 'uN4')).toMatchObject({ mfCost: 1, mpCost: 1, bogCheck: true });
    expect(sandBogCheckDrm(wetEnv, 'ac', 'uN4')).toBe(1); // +1 normal GP +1 wheeled -1 Wet/Mud
  });
});

describe('ASLRB F8: Sangar +2 TEM and 1 squad-equivalent capacity', () => {
  it('applies +2 Sangar TEM (+3 OBA) and enforces 1 squad-equivalent capacity limit', () => {
    const { engine, state } = makeDesertGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uO4' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    expect(hasSangar(env, 'uO4')).toBe(true);
    expect(hasSangar(env, 'uA1')).toBe(false);

    const sangar = desertTerrainInfo(env, 'uO4');
    expect(sangar).toMatchObject({
      kind: 'sangar',
      tem: SANGAR_TEM,
      obaTem: SANGAR_OBA_TEM,
      concealmentTerrain: true,
      bogCheck: false,
    });
    expect(env.query('hex.tem', { hex: 'uO4' }, 0)).toBe(2);

    // Capacity: <= 1 squad-equivalent legal, > 1 illegal
    expect(SANGAR_MAX_SQUAD_EQUIV).toBe(1);
    expect(sangarCapacityIllegal(env, 'uO4', 0.5)).toBeNull();
    expect(sangarCapacityIllegal(env, 'uO4', 1)).toBeNull();
    expect(sangarCapacityIllegal(env, 'uO4', 1.5)).toMatch(/capacity/i);
    expect(sangarCapacityIllegal(env, 'uO4', 2)).toMatch(/capacity/i);

    // Non-sangar hex imposes no sangar capacity limit
    expect(sangarCapacityIllegal(env, 'uA1', 3)).toBeNull();
  });
});

describe('ASLRB F9–F10: Tracks and Hillside Walls / Hedges', () => {
  it('models Track cost reduction without road rate and Hillside Wall/Hedge elevation TEM', () => {
    const { engine, state } = makeDesertGame([
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uO5' },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
    ]);
    const env = engine.env(state);

    // F9 Track
    expect(hasTrack(env, 'uO5')).toBe(true);
    expect(desertTerrainInfo(env, 'uO5')).toMatchObject({
      kind: 'track',
      tem: 0,
      mfCost: 1,
      mpCost: 1,
      bogCheck: false,
      trackReduction: 1,
    });

    // F10 / B9.6 Hillside Wall & Hedge TEM:
    // Higher target behind Hillside Wall gets +2 TEM
    expect(hillsideWallTem(env, 0, 1, true)).toBe(2);
    // Same-level target behind Wall gets +2 TEM
    expect(hillsideWallTem(env, 1, 1, true)).toBe(2);
    // Lower target NEVER receives Hillside Wall TEM (0)
    expect(hillsideWallTem(env, 1, 0, true)).toBe(0);
    // No wall/hedge present -> 0
    expect(hillsideWallTem(env, 0, 1, false)).toBe(0);
    // Higher target behind Hillside Hedge gets +1 TEM; lower target gets 0
    expect(hillsideWallTem(env, 0, 1, false, true)).toBe(1);
    expect(hillsideWallTem(env, 1, 0, false, true)).toBe(0);
  });
});

describe('ASLRB F12–F13: Cactus Patch, Palm Grove alternate terrain, and dynamic overlays', () => {
  it('returns Cactus Patch and Palm Grove descriptors, TEM, and honors extension overlays', () => {
    const { engine, state } = makeDesertGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP4' },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uY1' },
      ],
      {
        desertExt: {
          overlays: { uQ4: 'palmGrove', uQ5: 'sangar' },
        },
      },
    );
    const env = engine.env(state);

    // F13.4 / B14.7 Cactus Patch: +1 TEM, +1 hindrance, 3 MF/MP, bog check, concealment
    expect(desertTerrainInfo(env, 'uP4')).toMatchObject({
      kind: 'cactus',
      tem: 1,
      hindrance: 1,
      mfCost: 3,
      mpCost: 3,
      bogCheck: true,
      concealmentTerrain: true,
    });
    expect(env.query('hex.tem', { hex: 'uP4' }, 0)).toBe(1);

    // F13.5 / B14.8 Palm / Olive Grove: +1 TEM, +1 hindrance, 2 MF/MP, concealment
    expect(desertTerrainInfo(env, 'uP5')).toMatchObject({
      kind: 'palmGrove',
      tem: 1,
      hindrance: 1,
      mfCost: 2,
      mpCost: 2,
      bogCheck: false,
      concealmentTerrain: true,
    });
    expect(env.query('hex.tem', { hex: 'uP5' }, 0)).toBe(1);

    // Dynamic desert overlay via DESERT_TERRAIN_EXT
    expect(desertTerrainInfo(env, 'uQ4')?.kind).toBe('palmGrove');
    expect(env.query('hex.tem', { hex: 'uQ4' }, 0)).toBe(1);
    expect(desertTerrainInfo(env, 'uQ5')?.kind).toBe('sangar');
    expect(env.query('hex.tem', { hex: 'uQ5' }, 0)).toBe(2);
  });
});
