import { describe, expect, it } from 'vitest';
import type { Action, RuleModule, Scalar } from '@asl/engine';
import {
  aslCoreModules,
  locationAt,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  MTR_TAGS,
  airBurstDrm,
  backblastConsequence,
  backblastIllegal,
  canSpotForMortar,
  emplacementTem,
  gunshieldApplies,
  gunshieldTem,
  isAirBurst,
  spotterTargetIllegal,
} from '../../src/asl/mortarsAndGuns';
import { ROOFTOPS_MODULE, rooftopsSsrModule } from '../../src/asl/rooftops';
import { FORT_EXT, pillboxLoc, type FortState } from '../../src/asl/fortifications';
import { buildAttack, type FireAttackCtx } from '../../src/sk1/fire';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { shotContext } from '../../src/sk2/ordnance';
import { T2 } from '../../src/sk2/status';
import { T, setTags } from '../../src/sk1/status';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const MODULES: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
  rooftopsSsrModule,
];

const testHelpers: RuleModule = {
  id: 'test.mortarsAndGuns-helpers',
  install(r) {
    r.action<Action & { unit: string; loc: string }>({
      type: 'test.move',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.moved', { id: a.unit, loc: locationAt(a.loc) });
      },
    });
    r.action<Action & { unit: string; tags: Record<string, Scalar> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        setTags(ctx, a.unit, a.tags);
      },
    });
  },
};

/*
 * Board u test layout:
 * - uM5: open ground (mortar / firer base)
 * - uM6: open ground (adjacent to uM5 — spotter hex)
 * - uM8: open ground (3 hexes from uM5)
 * - uP5: woods (air burst target; 3 hexes from uM5)
 * - uO5: woods (blocking LOS between uM5 and uQ5 if needed, and emplacement in woods)
 * - uQ5: open ground (target behind uO5 woods)
 * - uK5: 2-story stone building (upper: 1, stairwell: printed)
 * - uK6: 3-story stone building (upper: 2, elevation: 0 -> level 2 is +2 above uK5 ground)
 * - uL5: paved road hex
 * - uN5: open ground (Gun hex, facing spine 0 toward uN4/north or spine 3 toward uN6/south)
 * - uN3: open ground (in front of uN5 when CA = 0)
 * - uN7: open ground (behind uN5 when CA = 0)
 * - uJ5: factory building hex
 */
const TERRAIN: Record<string, HexTerrainSpec> = {
  uM5: { terrain: 'open', elevation: 0 },
  uM6: { terrain: 'open', elevation: 0 },
  uM8: { terrain: 'open', elevation: 0 },
  uN5: { terrain: 'open', elevation: 0 },
  uN3: { terrain: 'open', elevation: 0 },
  uN7: { terrain: 'open', elevation: 0 },
  uO5: { terrain: 'woods', elevation: 0 },
  uP5: { terrain: 'woods', elevation: 0 },
  uQ5: { terrain: 'open', elevation: 0 },
  uK5: { terrain: 'building-stone', buildingId: 'B1', building: { upper: 1, stairwell: 'printed' } },
  uK6: { terrain: 'building-stone', buildingId: 'B2', building: { upper: 2, stairwell: 'printed' } },
  uL5: { terrain: 'open', features: ['road:paved'] },
  uJ5: { terrain: 'building-stone', buildingId: 'F1', features: ['factory'], building: { upper: 1, stairwell: 'printed' } },
};

function makeGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    ssr?: { module: string; params?: Record<string, unknown> }[];
    startPhase?: string;
    forts?: FortState;
  } = {},
) {
  const g = makeEngine({
    board: 'u',
    terrain: { ...TERRAIN, ...opts.terrain },
    scenario: {
      ...GE_VS_BR,
      ssr: opts.ssr ?? [{ module: ROOFTOPS_MODULE }],
    },
    modules: MODULES,
    extra: [testHelpers],
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
  });
  const state = opts.forts
    ? { ...g.state, ext: { ...g.state.ext, [FORT_EXT]: opts.forts } }
    : g.state;
  return { ...g, state };
}

describe('ASLRB B13.3, C9.3: Mortar Air Bursts in woods', () => {
  it('applies -1 TEM instead of +1 woods TEM for mortar Indirect Fire into woods', () => {
    const { engine, state } = makeGame([
      { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'uM5' },
      { id: 'mtr', def: 'am.MTR81s', side: 'ge', heldBy: 'c1', tags: { ca: 0 } },
      { id: 't1', def: 'br.457', side: 'br', hex: 'uP5' },
    ]);
    const env = engine.env(state);

    // Ordnance Air Burst query returns true for mortar into woods
    const sc = shotContext(env, { weapon: 'mtr', target: 'uP5', targetType: 'ATT' }, 'prep', 'ge');
    expect(env.query('ordnance.airBurst', sc, false)).toBe(true);

    // FireAttackCtx with indirect mortar fire (even if airBurst wasn't pre-tagged)
    const indirectAttack: FireAttackCtx = {
      mode: 'prep',
      side: 'ge',
      target: 'uP5',
      parts: [{ piece: 'mtr', firer: 'c1', kind: 'ordnance', hex: 'uM5', range: 24, dist: 3 }],
      targets: ['t1'],
      hindrance: 0,
      ordnance: { targetType: 'ATT', ch: false, column: 8, thDice: [3, 3], indirect: true },
    };
    expect(isAirBurst(env, indirectAttack)).toBe(true);
    expect(airBurstDrm(env, indirectAttack)).toBe(-1);
    // fire.drm suppresses +1 woods TEM and contributes -1 Air Burst
    expect(env.query('fire.drm', { attack: indirectAttack }, 0)).toBe(-1);

    // When airBurst is already tagged by sk2.ordnance, does not double-count -1
    const preTagged: FireAttackCtx = {
      ...indirectAttack,
      ordnance: { ...indirectAttack.ordnance!, airBurst: true },
    };
    expect(env.query('fire.drm', { attack: preTagged }, 0)).toBe(-1);
  });

  it('does not apply Air Bursts to Direct Fire into woods, nor to a pillbox Location in woods', () => {
    const { engine, state } = makeGame(
      [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uM5' },
        { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'uM6' },
        { id: 'mtr', def: 'am.MTR81s', side: 'ge', heldBy: 'c1', tags: { ca: 0 } },
        { id: 't1', def: 'br.457', side: 'br', hex: 'uP5' },
      ],
      {
        forts: {
          counters: [
            {
              id: 'pb1',
              kind: 'pillbox',
              hex: 'uP5',
              side: 'br',
              hidden: false,
              ca: 0,
              pillbox: { capacity: 1, ca: 3, nca: 5 },
            },
          ],
        },
      },
    );
    const env = engine.env(state);

    // Small arms Direct Fire into woods gets +1 woods TEM, no Air Burst
    const directAttack = buildAttack(env, { units: ['sq'], sw: [], target: 'uP5' }, 'prep', 'ge');
    expect(isAirBurst(env, directAttack)).toBe(false);
    expect(airBurstDrm(env, directAttack)).toBe(0);
    expect(env.query('fire.drm', { attack: directAttack }, 0)).toBe(1);

    // Mortar Indirect Fire into a pillbox Location in woods gets no Air Burst (B30.3)
    const pbTarget = pillboxLoc('uP5');
    const pbSc = shotContext(env, { weapon: 'mtr', target: pbTarget, targetType: 'ATT' }, 'prep', 'ge');
    expect(env.query('ordnance.airBurst', pbSc, false)).toBe(false);
    const pbAttack: FireAttackCtx = {
      mode: 'prep',
      side: 'ge',
      target: pbTarget,
      parts: [{ piece: 'mtr', firer: 'c1', kind: 'ordnance', hex: 'uM6', range: 24, dist: 3 }],
      targets: ['t1'],
      hindrance: 0,
      ordnance: { targetType: 'ATT', ch: false, column: 8, thDice: [3, 3], indirect: true },
    };
    expect(isAirBurst(env, pbAttack)).toBe(false);
    expect(airBurstDrm(env, pbAttack)).toBe(0);
  });
});

describe('ASLRB C9.3, C9.31: Mortar Spotting eligibility, LOS, +2 TH DRM & ROF reduction', () => {
  it('validates Spotter eligibility (same/adjacent hex, Good Order friendly Personnel, not mortar crew)', () => {
    const { engine, state } = makeGame([
      { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'uM5' },
      { id: 'mtr', def: 'am.MTR81s', side: 'ge', heldBy: 'c1', tags: { ca: 0 } },
      { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uM6' }, // adjacent Good Order leader
      { id: 'sqSame', def: 'ge.467', side: 'ge', hex: 'uM5' }, // same hex Good Order squad
      { id: 'sqFar', def: 'ge.467', side: 'ge', hex: 'uM8' }, // 3 hexes away
      { id: 'sqBrok', def: 'ge.467', side: 'ge', hex: 'uM6', tags: { [T.broken]: true } }, // broken
      { id: 'enemy', def: 'br.457', side: 'br', hex: 'uM6' }, // enemy
    ]);
    const env = engine.env(state);

    expect(canSpotForMortar(env, 'ldr', 'mtr')).toBe(true);
    expect(canSpotForMortar(env, 'sqSame', 'mtr')).toBe(true);
    expect(canSpotForMortar(env, 'c1', 'mtr')).toBe(false); // crew itself
    expect(canSpotForMortar(env, 'sqFar', 'mtr')).toBe(false); // too far
    expect(canSpotForMortar(env, 'sqBrok', 'mtr')).toBe(false); // broken
    expect(canSpotForMortar(env, 'enemy', 'mtr')).toBe(false); // enemy
  });

  it('checks Spotter LOS and range via spotterTargetIllegal, and applies +2 TH DRM & -1 ROF on Spotted Fire', () => {
    const { engine, state } = makeGame([
      { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'uM5' },
      { id: 'mtr', def: 'ge.MTR', side: 'ge', heldBy: 'c1' },
      { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uM6' },
      { id: 't1', def: 'br.457', side: 'br', hex: 'uM8' },
    ]);

    // Baseline unspotted shot
    const envUnspotted = engine.env(state);
    expect(spotterTargetIllegal(envUnspotted, 'ldr', 'mtr', 'uM8')).toBeNull();
    // Inside minimum range (ge.MTR minRange = 2; uM6 is dist 1 from uM5)
    expect(spotterTargetIllegal(envUnspotted, 'ldr', 'mtr', 'uM6')).toMatch(/minimum range/i);
    // Blocked LOS: uM5 -> uQ5 is blocked by uO5 & uP5 woods; test from uM5 to uQ5 via sqSame
    expect(spotterTargetIllegal(envUnspotted, 'ldr', 'mtr', 'uQ5')).not.toBeNull();

    const baseSc = shotContext(envUnspotted, { weapon: 'mtr', target: 'uM8', targetType: 'ATT' }, 'prep', 'ge');
    const baseDrm = envUnspotted.query('ordnance.thDrm', baseSc, 0);
    const baseRof = envUnspotted.query('ordnance.rof', baseSc, 0);
    expect(baseRof).toBe(3);

    // Tag mortar with Spotter 'ldr'
    const tagged = act(engine, state, { type: 'test.tag', unit: 'mtr', tags: { [MTR_TAGS.spotter]: 'ldr' } }).state;
    const envSpotted = engine.env(tagged);
    const spottedSc = shotContext(envSpotted, { weapon: 'mtr', target: 'uM8', targetType: 'ATT' }, 'prep', 'ge');
    expect(envSpotted.query('ordnance.thDrm', spottedSc, 0)).toBe(baseDrm + 2);
    expect(envSpotted.query('ordnance.rof', spottedSc, 0)).toBe(baseRof - 1);

    // Pinned Spotter adds Case D (+2) and removes Multiple ROF
    const pinned = act(engine, tagged, { type: 'test.tag', unit: 'ldr', tags: { [T.pinned]: true } }).state;
    const envPinned = engine.env(pinned);
    const pinnedSc = shotContext(envPinned, { weapon: 'mtr', target: 'uM8', targetType: 'ATT' }, 'prep', 'ge');
    expect(envPinned.query('ordnance.thDrm', pinnedSc, 0)).toBe(baseDrm + 4);
    expect(envPinned.query('ordnance.rof', pinnedSc, 0)).toBe(0);
  });
});

describe('ASLRB C11.2, C11.3, C11.4, C11.5: Gunshield & Emplacement', () => {
  it('applies +2 frontal Gunshield TEM vs 0 rear TEM and +1 vs Indirect Fire', () => {
    const { engine, state } = makeGame([
      { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'uN5' },
      // Unemplaced AT gun with gunshield facing spine 0 (north toward uN3)
      { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 0 } },
      { id: 'frontFirer', def: 'br.457', side: 'br', hex: 'uN3' },
      { id: 'rearFirer', def: 'br.457', side: 'br', hex: 'uN7' },
    ]);
    const env = engine.env(state);

    // Frontal Direct Fire (inside CA) -> +2 Gunshield TEM
    expect(gunshieldApplies(env, 'gun', 'uN3')).toBe(true);
    expect(gunshieldTem(env, 'gun', 'uN3')).toBe(2);
    const frontAttack = buildAttack(env, { units: ['frontFirer'], sw: [], target: 'uN5' }, 'prep', 'br');
    expect(gunshieldApplies(env, 'c1', frontAttack)).toBe(true);
    expect(gunshieldTem(env, 'c1', frontAttack)).toBe(2);
    expect(env.query('fire.unitDrm', { attack: frontAttack, unit: 'c1' }, 0)).toBe(2);

    // Rear Direct Fire (outside CA) -> 0 Gunshield TEM
    expect(gunshieldApplies(env, 'gun', 'uN7')).toBe(false);
    expect(gunshieldTem(env, 'gun', 'uN7')).toBe(0);
    const rearAttack = buildAttack(env, { units: ['rearFirer'], sw: [], target: 'uN5' }, 'prep', 'br');
    expect(gunshieldApplies(env, 'c1', rearAttack)).toBe(false);
    expect(gunshieldTem(env, 'c1', rearAttack)).toBe(0);
    expect(env.query('fire.unitDrm', { attack: rearAttack, unit: 'c1' }, 0)).toBe(0);

    // Indirect Fire through CA -> lowered by 1 to +1 Gunshield TEM (ASLRB C11.4)
    const indirectFront: FireAttackCtx = {
      ...frontAttack,
      ordnance: { targetType: 'ATT', ch: false, column: 8, thDice: [3, 3], indirect: true },
    };
    expect(gunshieldTem(env, 'c1', indirectFront)).toBe(1);
    expect(env.query('fire.unitDrm', { attack: indirectFront, unit: 'c1' }, 0)).toBe(1);
  });

  it('applies +2 Emplacement TEM (non-cumulative with Gunshield, replaces lower TEM, lost on move)', () => {
    const { engine, state } = makeGame([
      { id: 'c1', def: 'ge.228c', side: 'ge', hex: 'uN5' },
      { id: 'gun', def: 'ge.AT75L', side: 'ge', heldBy: 'c1', tags: { ca: 0, [T2.emplaced]: true } },
      { id: 'cRoad', def: 'ge.228c', side: 'ge', hex: 'uL5' },
      { id: 'gunRoad', def: 'ge.AT75L', side: 'ge', heldBy: 'cRoad', tags: { ca: 0, [T2.emplaced]: true } },
      { id: 'cBldg', def: 'ge.228c', side: 'ge', hex: 'uK5' },
      { id: 'gunBldg', def: 'ge.AT75L', side: 'ge', heldBy: 'cBldg', tags: { ca: 0, [T2.emplaced]: true } },
      { id: 'frontFirer', def: 'br.457', side: 'br', hex: 'uN3' },
    ]);
    const env = engine.env(state);

    // Emplaced in open ground -> +2 Emplacement TEM, Gunshield is not cumulative (0)
    expect(emplacementTem(env, 'gun')).toBe(2);
    expect(emplacementTem(env, 'c1')).toBe(2);
    expect(gunshieldTem(env, 'c1', 'uN3')).toBe(0);
    const frontAttack = buildAttack(env, { units: ['frontFirer'], sw: [], target: 'uN5' }, 'prep', 'br');
    expect(env.query('fire.unitDrm', { attack: frontAttack, unit: 'c1' }, 0)).toBe(2);

    // Never Emplaced on paved road or in building
    expect(emplacementTem(env, 'gunRoad')).toBe(0);
    expect(emplacementTem(env, 'gunBldg')).toBe(0);

    // Moving the Gun permanently clears Emplaced status (C11.3)
    const moved = act(engine, state, { type: 'test.move', unit: 'gun', loc: 'uM5' }).state;
    const envMoved = engine.env(moved);
    expect(moved.pieces['gun']!.tags[T2.emplaced]).toBeUndefined();
    expect(emplacementTem(envMoved, 'gun')).toBe(0);
  });
});

describe('ASLRB C13.8, C13.81: Full LATW Backblast', () => {
  it('triggers +2 Case C3 TH DRM or Desperation 1 FP IFT consequence and Flame check eligibility in a building', () => {
    const { engine, state } = makeGame([
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
      { id: 'baz', def: 'ge.BAZ43', side: 'ge', heldBy: 'sq' },
      { id: 'piat', def: 'br.PIAT', side: 'br', hex: 'uK5' },
      { id: 't1', def: 'br.457', side: 'br', hex: 'uL5' },
    ]);
    const env = engine.env(state);

    // Ground-level building: choice of +2 Case C3 TH DRM or Desperation 1 FP attack, burnable Location -> flameCheck: true
    expect(backblastConsequence(env, 'baz')).toEqual({
      mode: 'choice',
      thDrm: 2,
      iftFp: 0,
      flameCheck: true,
      enclosed: true,
    });
    expect(backblastConsequence(env, 'baz', { desperation: true })).toEqual({
      mode: 'choice',
      thDrm: 0,
      iftFp: 1,
      flameCheck: true,
      enclosed: true,
    });

    // Ordnance To Hit DRM applies +2 Case C3 when backblast is false (non-Desperation)
    const scChoice = shotContext(env, { weapon: 'baz', target: 'uL5', targetType: 'ITT', backblast: false }, 'prep', 'ge');
    const scDesp = shotContext(env, { weapon: 'baz', target: 'uL5', targetType: 'ITT', backblast: true }, 'prep', 'ge');
    expect(env.query('ordnance.thDrm', scChoice, 0) - env.query('ordnance.thDrm', scDesp, 0)).toBe(2);

    // PIAT has no Backblast
    expect(backblastConsequence(env, 'piat')).toEqual({
      mode: null,
      thDrm: 0,
      iftFp: 0,
      flameCheck: false,
      enclosed: false,
    });
  });

  it('enforces mandatory Desperation in upper levels/pillboxes, exempts rooftops/Factories, and bars +2-level adjacent shots', () => {
    const { engine, state } = makeGame(
      [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'baz', def: 'ge.BAZ43', side: 'ge', heldBy: 'sq' },
        { id: 'tHigh', def: 'br.457', side: 'br', hex: 'uK6' },
      ],
      {
        forts: {
          counters: [
            {
              id: 'pb1',
              kind: 'pillbox',
              hex: 'uM5',
              side: 'ge',
              hidden: false,
              ca: 0,
              pillbox: { capacity: 1, ca: 3, nca: 5 },
            },
          ],
        },
      },
    );
    const env = engine.env(state);

    // C13.8: cannot fire at target >= 2 levels higher in adjacent hex (uK5 ground = 0 -> uK6:2 = 2)
    expect(backblastIllegal(env, 'baz', 'uK6:2')).toMatch(/two or more levels higher/i);
    expect(backblastIllegal(env, 'baz', 'uK6:1')).toBeNull();
    // C13.8: cannot fire at target directly above in same hex (uK5 -> uK5:1)
    expect(backblastIllegal(env, 'baz', 'uK5:1')).toMatch(/directly above/i);

    // Upper floor of building and pillbox require Desperation
    expect(backblastConsequence(env, 'uK5:1')).toEqual({
      mode: 'desperation',
      thDrm: 0,
      iftFp: 1,
      flameCheck: true,
      enclosed: true,
    });
    expect(backblastConsequence(env, pillboxLoc('uM5'))).toEqual({
      mode: 'desperation',
      thDrm: 0,
      iftFp: 1,
      flameCheck: false,
      enclosed: true,
    });

    // Rooftop and Factory are exempt from Backblast (ASLRB C13.8)
    expect(backblastConsequence(env, 'uK5:roof')).toEqual({
      mode: null,
      thDrm: 0,
      iftFp: 0,
      flameCheck: false,
      enclosed: false,
    });
    expect(backblastConsequence(env, 'uJ5')).toEqual({
      mode: null,
      thDrm: 0,
      iftFp: 0,
      flameCheck: false,
      enclosed: false,
    });
  });
});
