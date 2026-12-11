import { describe, expect, it } from 'vitest';
import type { Action, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  heightOf,
  moveState,
  piecesModule,
  sideToward,
  statics,
  turnModule,
  type FireAttackCtx,
  type HexTerrainSpec,
} from '../../src';
import {
  CREST_EXT,
  crestCaOf,
  crestClaimIllegal,
  crestDropIllegal,
  crestProtects,
  crestState,
  inCrest,
  isDepression,
  isGully,
  isStream,
} from '../../src/asl/depressions';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL_DEP: RuleModule[] = [...SK, ...aslCoreModules];

const testTagModule: RuleModule = {
  id: 'test.dep-tag',
  install(r) {
    r.action<Action & { id: string; tags: Record<string, unknown> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> });
      },
    });
  },
};

function makeDepGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uP5: { terrain: 'gully' },
      uP6: { terrain: 'gully' },
      uQ5: { terrain: 'open' },
      uO5: { terrain: 'open' },
      uP4: { terrain: 'woods' },
      uQ6: { terrain: 'stream-shallow' },
      uR5: { terrain: 'stream-deep' },
    },
    scenario: GE_VS_BR,
    modules: ASL_DEP,
    extra: [testTagModule],
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

function fireDrmFor(
  env: ReturnType<ReturnType<typeof makeDepGame>['engine']['env']>,
  firer: string,
  targetUnit: string,
  targetHex: string,
): number {
  const firerPiece = env.state.pieces[firer]!;
  const firerHex = firerPiece.loc.kind === 'hex' ? firerPiece.loc.hex : targetHex;
  const attack: FireAttackCtx = {
    mode: 'prep',
    side: firerPiece.side,
    target: targetHex,
    parts: [{ firer, piece: firer, kind: 'inherent', hex: firerHex, range: 6, dist: statics(env).map.distance(firerHex, targetHex) }],
    targets: [targetUnit],
    hindrance: 0,
  };
  return env.query('fire.drm', { attack }, 0) + env.query('fire.unitDrm', { attack, unit: targetUnit }, 0);
}

describe('ASLRB B19 & B20: Depression detection & elevation', () => {
  it('identifies gullies and all stream variants as Depressions', () => {
    const { engine, state } = makeDepGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' }], {
      terrain: {
        uP5: { terrain: 'gully' },
        uP6: { terrain: 'stream' },
        uQ5: { terrain: 'stream-dry' },
        uQ6: { terrain: 'stream-shallow' },
        uR5: { terrain: 'stream-deep' },
        uO5: { terrain: 'open' },
      },
    });
    const env = engine.env(state);

    expect(isGully(env, 'uP5')).toBe(true);
    expect(isStream(env, 'uP5')).toBe(false);
    expect(isDepression(env, 'uP5')).toBe(true);

    for (const h of ['uP6', 'uQ5', 'uQ6', 'uR5']) {
      expect(isGully(env, h)).toBe(false);
      expect(isStream(env, h)).toBe(true);
      expect(isDepression(env, h)).toBe(true);
    }

    expect(isDepression(env, 'uO5')).toBe(false);
  });

  it('gives elevation - 1 when IN Depression and base elevation when in Crest status', () => {
    const { engine, state } = makeDepGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uP6' },
      ],
      {
        terrain: {
          uP5: { terrain: 'gully', elevation: 0 },
          uP6: { terrain: 'stream-shallow', elevation: 2 },
        },
        startPhase: 'APh',
      },
    );

    const env0 = engine.env(state);
    expect(heightOf(env0, 'uP5')).toBe(-1);
    expect(heightOf(env0, 'uP6')).toBe(1);

    // Claim Crest in uP5 and uP6 -> height rises to base elevation (0 and 2).
    const s1 = act(engine, state, { type: 'crest.claim', unit: 'g1', ca: 0 }).state;
    const s2 = act(engine, s1, { type: 'crest.claim', unit: 'g2', ca: 0 }).state;
    const env2 = engine.env(s2);

    expect(inCrest(env2, 'g1')).toBe(true);
    expect(heightOf(env2, 'uP5')).toBe(0);
    expect(heightOf(env2, 'uP6')).toBe(2);
  });
});

describe('ASLRB B19.4 & B20.4: Depression movement MF costs', () => {
  it('charges 2 MF entering gully/dry stream, 3 MF shallow stream, 4 MF deep stream', () => {
    const { engine, state } = makeDepGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uO5' }], {
      terrain: {
        uO5: { terrain: 'open' },
        uP5: { terrain: 'gully' },
        uP6: { terrain: 'stream-dry' },
        uQ5: { terrain: 'stream-shallow' },
        uQ6: { terrain: 'stream-deep' },
        uO6: { terrain: 'stream' },
      },
    });
    const env = engine.env(state);

    expect(env.query('move.cost', { unit: 'g1', from: 'uO5', to: 'uP5', viaRoad: false }, 1)).toBe(2);
    expect(env.query('move.cost', { unit: 'g1', from: 'uO5', to: 'uP6', viaRoad: false }, 1)).toBe(2);
    expect(env.query('move.cost', { unit: 'g1', from: 'uO5', to: 'uQ5', viaRoad: false }, 1)).toBe(3);
    expect(env.query('move.cost', { unit: 'g1', from: 'uO5', to: 'uO6', viaRoad: false }, 1)).toBe(3);
    expect(env.query('move.cost', { unit: 'g1', from: 'uO5', to: 'uQ6', viaRoad: false }, 1)).toBe(4);
  });

  it('moves along contiguous Depression for 2 MF without elevation penalty, and exits to higher ground for COT + 1 (not doubled)', () => {
    const { engine, state } = makeDepGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' }], {
      terrain: {
        uP5: { terrain: 'gully', elevation: 0 },
        uP6: { terrain: 'gully', elevation: 1 },
        uQ5: { terrain: 'open', elevation: 0 },
        uP4: { terrain: 'woods', elevation: 0 },
        uO5: { terrain: 'woods', elevation: 1 },
      },
    });
    const env = engine.env(state);

    // Along contiguous Depression (even when elevation steps up): 2 MF, no elevation doubling.
    expect(env.query('move.cost', { unit: 'g1', from: 'uP5', to: 'uP6', viaRoad: false }, 1)).toBe(2);

    // Exiting gully to level 0 open ground (COT 1): COT + 1 = 2 MF.
    expect(env.query('move.cost', { unit: 'g1', from: 'uP5', to: 'uQ5', viaRoad: false }, 1)).toBe(2);

    // Exiting gully to level 0 woods (COT 2): COT + 1 = 3 MF (not doubled to 4).
    expect(env.query('move.cost', { unit: 'g1', from: 'uP5', to: 'uP4', viaRoad: false }, 1)).toBe(3);

    // Exiting gully to level 1 woods (COT 2): COT + 1 = 3 MF (not doubled to 4).
    expect(env.query('move.cost', { unit: 'g1', from: 'uP5', to: 'uO5', viaRoad: false }, 1)).toBe(3);
  });
});

describe('ASLRB B19.2 & B20.92: Depression and Crest TEM', () => {
  it('gives +1 TEM IN Depression vs non-Depression fire and 0 TEM vs fire from along the Depression', () => {
    const { engine, state } = makeDepGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'bNonDep', def: 'br.457', side: 'br', hex: 'uQ5' },
        { id: 'bAlong', def: 'br.457', side: 'br', hex: 'uP6' },
      ],
      { startPhase: 'PFPh' },
    );
    const env = engine.env(state);

    expect(fireDrmFor(env, 'bNonDep', 'g1', 'uP5')).toBe(1);
    expect(fireDrmFor(env, 'bAlong', 'g1', 'uP5')).toBe(0);
  });

  it('gives +2 TEM in Crest status across protected frontal hexsides and 0 TEM from rear', () => {
    const { engine, state } = makeDepGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'bFront', def: 'br.457', side: 'br', hex: 'uQ5' },
        { id: 'bRear', def: 'br.457', side: 'br', hex: 'uO5' },
      ],
      {
        terrain: {
          uP5: { terrain: 'gully' },
          uQ5: { terrain: 'open' },
          uO5: { terrain: 'open' },
        },
        startPhase: 'APh',
      },
    );

    const map = statics(engine.env(state)).map;
    const frontSide = sideToward(map, 'uP5', 'uQ5')!;
    const s1 = act(engine, state, { type: 'crest.claim', unit: 'g1', ca: frontSide }).state;
    const env1 = engine.env(s1);

    expect(crestCaOf(env1, 'g1')).toBe(frontSide);
    expect(crestProtects(env1, 'g1', 'uQ5')).toBe(true);
    expect(crestProtects(env1, 'g1', 'uO5')).toBe(false);

    expect(fireDrmFor(env1, 'bFront', 'g1', 'uP5')).toBe(2);
    expect(fireDrmFor(env1, 'bRear', 'g1', 'uP5')).toBe(0);
  });
});

describe('ASLRB B20.9: Crest claim, drop, move-out, and break', () => {
  it('claims Crest in MPh for 2 MF, drops Crest in MPh for 1 MF, and validates illegal requests', () => {
    const { engine, state } = makeDepGame(
      [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' },
        { id: 'gOpen', def: 'ge.467', side: 'ge', hex: 'uQ5' },
      ],
      { startPhase: 'MPh' },
    );

    // Illegal outside Depression or invalid CA.
    expect(crestClaimIllegal(engine.env(state), 'gOpen', 0)).toBeTruthy();
    expect(crestClaimIllegal(engine.env(state), 'g1', 6)).toBeTruthy();
    expect(crestDropIllegal(engine.env(state), 'g1')).toBeTruthy();

    // Start moving g1 in gully uP5 (4 MF allowance), claim Crest (2 MF -> 2 spent), then drop Crest (1 MF -> 3 spent).
    const s1 = act(engine, state, { type: 'move.start', units: ['g1'] }).state;
    const s2 = act(engine, s1, { type: 'crest.claim', unit: 'g1', ca: 2 }).state;
    expect(inCrest(engine.env(s2), 'g1')).toBe(true);
    expect(crestState(engine.env(s2))).toEqual({ g1: { ca: 2 } });
    expect(s2.ext[CREST_EXT]).toEqual({ g1: { ca: 2 } });
    expect(moveState(engine.env(s2))!.spent['g1']).toBe(2);

    const s3 = act(engine, s2, { type: 'crest.drop', unit: 'g1' }).state;
    expect(inCrest(engine.env(s3), 'g1')).toBe(false);
    expect(s3.ext[CREST_EXT]).toBeUndefined();
    expect(moveState(engine.env(s3))!.spent['g1']).toBe(3);
  });

  it('loses Crest status when moving out of the Depression hex', () => {
    const { engine, state } = makeDepGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' }], {
      terrain: {
        uP5: { terrain: 'gully' },
        uQ5: { terrain: 'open' },
      },
      startPhase: 'MPh',
    });

    const s1 = act(engine, state, { type: 'move.start', units: ['g1'] }).state;
    const s2 = act(engine, s1, { type: 'crest.claim', unit: 'g1', ca: 0 }).state;
    expect(inCrest(engine.env(s2), 'g1')).toBe(true);

    const s3 = act(engine, s2, { type: 'move.step', to: 'uQ5' }).state;
    expect(inCrest(engine.env(s3), 'g1')).toBe(false);
    expect(s3.ext[CREST_EXT]).toBeUndefined();
  });

  it('loses Crest status immediately when breaking (B20.95)', () => {
    const { engine, state } = makeDepGame([{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uP5' }], {
      startPhase: 'APh',
    });

    const s1 = act(engine, state, { type: 'crest.claim', unit: 'g1', ca: 1 }).state;
    expect(inCrest(engine.env(s1), 'g1')).toBe(true);
    expect(heightOf(engine.env(s1), 'uP5')).toBe(0);

    const s2 = act(engine, s1, { type: 'test.tag', id: 'g1', tags: { broken: true } }).state;
    expect(inCrest(engine.env(s2), 'g1')).toBe(false);
    expect(s2.ext[CREST_EXT]).toBeUndefined();
    expect(heightOf(engine.env(s2), 'uP5')).toBe(-1);
  });
});
