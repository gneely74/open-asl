import { describe, expect, it } from 'vitest';
import { cubeEquals, type Action, type RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  moveState,
  piecesModule,
  statics,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import {
  OVR_EXT,
  ovrDrm,
  ovrFp,
  ovrIllegal,
  ovrMpCost,
  ovrState,
} from '../../src/asl/overrun';
import { sk1CoreModules } from '../../src/sk1';
import { T, fireMarker, isBroken } from '../../src/sk1/status';
import { sk2CoreModules } from '../../src/sk2';
import { arcNeighbours } from '../../src/sk2/arc';
import { sk3CoreModules } from '../../src/sk3';
import { T3, vehicleMgs } from '../../src/sk3/status';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const testHelperModule: RuleModule = {
  id: 'test.ovr-helper',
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

function makeOvrGame(
  pieces: PieceSpec[],
  opts: {
    terrain?: Record<string, HexTerrainSpec>;
    hexMarkers?: Record<string, Record<string, unknown>>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {
      uP5: { terrain: 'open' },
      uQ5: { terrain: 'open' },
      uO5: { terrain: 'brush' },
      uP6: { terrain: 'building-wood', buildingId: 'B1' },
      uQ6: { terrain: 'woods' },
      uR5: { terrain: 'open' },
    },
    hexMarkers: opts.hexMarkers,
    scenario: GE_VS_BR,
    modules: ASL,
    extra: [testHelperModule],
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    dice: opts.dice ?? [],
  });
}

function passFirstFire(
  engine: ReturnType<typeof makeOvrGame>['engine'],
  state: ReturnType<typeof makeOvrGame>['state'],
) {
  let s = state;
  while (s.decisions[s.decisions.length - 1]?.kind === 'firstFire') {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
}

function vcaToward(
  env: ReturnType<ReturnType<typeof makeOvrGame>['engine']['env']>,
  fromHex: string,
  toHex: string,
): number {
  const map = statics(env).map;
  const fromCube = map.hex(fromHex)!.cube;
  const toCube = map.hex(toHex)!.cube;
  for (let s = 0; s < 6; s++) {
    if (arcNeighbours(fromCube, s).some((c) => cubeEquals(c, toCube))) return s;
  }
  throw new Error(`No VCA spine from ${fromHex} to ${toHex}`);
}

describe('ASLRB D7.1, D7.11–D7.15: Vehicular Overrun (OVR)', () => {
  it('computes ovrMpCost as terrain entry MP + 1/4 printed MP FRU (ASLRB D7.11)', () => {
    const { engine, state } = makeOvrGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // 14 MP -> ceil(14/4) = 4
      { id: 't34', def: 'ru.T34M43', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // 16 MP -> ceil(16/4) = 4
      { id: 'stug', def: 'ge.stgiiigl', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // 13 MP -> ceil(13/4) = 4
    ]);
    const env = engine.env(state);

    // Open ground (1 MP entry) + 4 MP OVR = 5 MP
    expect(ovrMpCost(env, 'pz4', 'uQ5')).toBe(5);
    expect(ovrMpCost(env, 't34', 'uQ5')).toBe(5);
    expect(ovrMpCost(env, 'stug', 'uQ5')).toBe(5);

    // Brush (2 MP entry for tracked) + 4 MP OVR = 6 MP
    expect(ovrMpCost(env, 'pz4', 'uO5')).toBe(6);

    // With SMOKE in uQ5 (+1 MP entry) -> 2 + 4 = 6 MP
    const { engine: smokeEng, state: smokeState } = makeOvrGame(
      [{ id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } }],
      { hexMarkers: { uQ5: { smoke: 2 } } },
    );
    expect(ovrMpCost(smokeEng.env(smokeState), 'pz4', 'uQ5')).toBe(6);
  });

  it('computes ovrFp with working BMG/CMG/CE AAMG vs malfunctioned MGs, unarmored base, and concealed targets (ASLRB D7.11)', () => {
    const { engine, state } = makeOvrGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // armored 4 + BMG 3 + CMG 5 = 12
      { id: 'stug', def: 'ge.stgiiigl', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // armored 4 + CMG 4 (+ AAMG 1 if CE)
      { id: 'truck', def: 'ge.truck', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // unarmored 2 + no MGs = 2
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);

    const env0 = engine.env(state);
    expect(ovrFp(env0, 'pz4', 'uQ5')).toBe(12);
    // StuG IIIG (L) BU: 4 + CMG 4 = 8 (AAMG excluded while BU)
    expect(ovrFp(env0, 'stug', 'uQ5')).toBe(8);
    // Unarmored truck: 2 FP base
    expect(ovrFp(env0, 'truck', 'uQ5')).toBe(2);

    // StuG IIIG (L) CE: 4 + CMG 4 + AAMG 1 = 9
    const sCe = act(engine, state, { type: 'test.tag', id: 'stug', tags: { [T3.ce]: true } }).state;
    expect(ovrFp(engine.env(sCe), 'stug', 'uQ5')).toBe(9);

    // Malfunction PzIV's CMG (5 FP): 4 + BMG 3 = 7
    const pzMgs = vehicleMgs(engine.env(sCe), 'pz4');
    expect(pzMgs.cmg).toBeDefined();
    const sMalf = act(engine, sCe, { type: 'test.tag', id: pzMgs.cmg!.id, tags: { [T.malf]: true } }).state;
    expect(ovrFp(engine.env(sMalf), 'pz4', 'uQ5')).toBe(7);

    // Concealed enemy in uQ5 halves OVR FP (ASLRB D7.11 / A12.13): 7 / 2 = 3.5
    const sConc = act(engine, sMalf, { type: 'test.tag', id: 'b1', tags: { concealed: true } }).state;
    expect(ovrFp(engine.env(sConc), 'pz4', 'uQ5')).toBe(3.5);
  });

  it('computes ovrDrm for TEM, armored open-ground -1, BU +1, Red MP +1, and Stun +1 (ASLRB D7.15)', () => {
    const { engine, state } = makeOvrGame([
      { id: 'pz4', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0, [T3.ce]: true } }, // black MP, CE
      { id: 'tiger', def: 'ge.pzvie', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // red MP (+1), BU (+1)
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const env = engine.env(state);

    // CE armored vehicle into open ground (TEM 0): -1
    expect(ovrDrm(env, 'pz4', 'uQ5')).toBe(-1);
    // BU + Red MP armored vehicle into open ground: -1 (armored OG) + 1 (BU) + 1 (red MP) = +1
    expect(ovrDrm(env, 'tiger', 'uQ5')).toBe(1);

    // Stun +1 adds +1 DRM
    const sStun = act(engine, state, { type: 'test.tag', id: 'pz4', tags: { [T3.stun]: 'plus1' } }).state;
    expect(ovrDrm(engine.env(sStun), 'pz4', 'uQ5')).toBe(0);
  });

  it('executes a legal OVR, expends entry + 1/4 MP, resolves IFT breaking/eliminating target Infantry, marks MGs fired, and offers First Fire', () => {
    // Low IFT roll (1, 1 = 2) on 12 FP column with -1 DRM -> Final 1 = 3KIA (eliminates b1!)
    // Also place b2 in uR5 so DEFENDER gets a First Fire window after OVR resolves.
    const { engine, state } = makeOvrGame(
      [
        { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0, [T3.ce]: true } },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
        { id: 'b2', def: 'br.457', side: 'br', hex: 'uR5' },
      ],
      { dice: [1, 1] },
    );

    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);
    expect(ovrIllegal(engine.env(s1), 'v1', 'uQ5')).toBeNull();

    const res = act(engine, s1, { type: 'vmove.ovr', to: 'uQ5' });
    const s2 = res.state;
    const env2 = engine.env(s2);

    // Vehicle moved into uQ5 and spent 1 (start) + 5 (1 entry + 4 OVR) = 6 MP
    expect(s2.pieces['v1']!.loc).toEqual({ kind: 'hex', hex: 'uQ5' });
    expect(moveState(env2)!.spent['v1']).toBe(6);

    // Event emitted and OVR state recorded
    const ovrEv = res.events.find((e) => e.type === 'asl.ovr.attack');
    expect(ovrEv).toBeDefined();
    expect((ovrEv!.payload as { fp: number; drm: number; mpCost: number }).fp).toBe(12);
    expect((ovrEv!.payload as { fp: number; drm: number; mpCost: number }).drm).toBe(-1);
    expect((ovrEv!.payload as { fp: number; drm: number; mpCost: number }).mpCost).toBe(5);

    expect(s2.ext[OVR_EXT]).toBeDefined();
    expect(ovrState(env2).attacks).toHaveLength(1);
    expect(ovrState(env2).attacks[0]!.hex).toBe('uQ5');
    expect(ovrState(env2).pending).toBeUndefined();

    // Target Infantry b1 eliminated by 3KIA on 12 FP column
    expect(s2.pieces['b1']!.loc.kind).toBe('eliminated');

    // Vehicle's BMG and CMG marked fired (BFF)
    const mgs = vehicleMgs(env2, 'v1');
    expect(fireMarker(mgs.bmg!)).toBe('bff');
    expect(fireMarker(mgs.cmg!)).toBe('bff');

    // DEFENDER First Fire / Reaction Fire window offered (b2 in uR5 can fire at CE v1 in uQ5)
    expect(s2.decisions[s2.decisions.length - 1]?.kind).toBe('firstFire');
  });

  it('breaks surviving target Infantry on a failed Morale Check during OVR', () => {
    // 12 FP column, CE armored into OG (-1 DRM):
    // Roll [3, 4] = 7 - 1 = 6 -> 1MC on 12 FP column; then b1 MC roll [6, 5] = 11 + 1 = 12 > 7 morale -> breaks!
    const { engine, state } = makeOvrGame(
      [
        { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0, [T3.ce]: true } },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
      ],
      { dice: [3, 4, 6, 5] },
    );
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);

    const res = act(engine, s1, { type: 'vmove.ovr', to: 'uQ5' });
    const b1 = res.state.pieces['b1']!;
    expect(b1.loc.kind === 'eliminated' || isBroken(b1)).toBe(true);
  });

  it('refuses OVR when the vehicle has insufficient MP for entry + 1/4 printed MP (ASLRB D7.11)', () => {
    const { engine, state } = makeOvrGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } }, // 14 MP; OVR into uQ5 costs 5 MP
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    // Start (1) + stop (1) + delay (8) + restart (1) = 11 MP spent -> 3 MP left < 5 MP OVR cost
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);
    const s2 = passFirstFire(engine, act(engine, s1, { type: 'vmove.stop' }).state);
    const s3 = passFirstFire(engine, act(engine, s2, { type: 'vmove.delay', mp: 8 }).state);
    const s4 = passFirstFire(engine, act(engine, s3, { type: 'vmove.start', vehicle: 'v1' }).state);

    expect(ovrIllegal(engine.env(s4), 'v1', 'uQ5')).toMatch(/costs 5 MP \(3 MP left\)/i);
  });

  it('refuses OVR into an empty hex, friendly-only hex, or prohibited building/woods terrain (ASLRB D7.1)', () => {
    const { engine, state } = makeOvrGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uO5' }, // friendly-only hex
      { id: 'bBldg', def: 'br.457', side: 'br', hex: 'uP6' }, // enemy in building
    ]);
    const spineEmpty = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const spineFriendly = vcaToward(engine.env(state), 'uP5', 'uO5');
    const spineBldg = vcaToward(engine.env(state), 'uP5', 'uP6');

    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spineEmpty } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);

    // Empty hex uQ5 refused
    expect(ovrIllegal(engine.env(s1), 'v1', 'uQ5')).toMatch(/no enemy Infantry/i);

    // Friendly-only hex uO5 refused
    const sFriendly = act(engine, s1, { type: 'test.tag', id: 'v1', tags: { vca: spineFriendly } }).state;
    expect(ovrIllegal(engine.env(sFriendly), 'v1', 'uO5')).toMatch(/no enemy Infantry/i);

    // Building hex uP6 refused
    const sBldg = act(engine, s1, { type: 'test.tag', id: 'v1', tags: { vca: spineBldg } }).state;
    expect(ovrIllegal(engine.env(sBldg), 'v1', 'uP6')).toMatch(/building/i);
  });

  it('refuses OVR for non-moving, stopped, immobilized, bogged, or stunned vehicles (ASLRB D7.1)', () => {
    const { engine, state } = makeOvrGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'b1', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;

    // Non-moving vehicle refused
    expect(ovrIllegal(engine.env(s0), 'v1', 'uQ5')).toMatch(/actively moving/i);

    // Immobilized vehicle refused
    const sImmob = act(engine, s0, { type: 'test.tag', id: 'v1', tags: { [T3.immob]: true } }).state;
    expect(ovrIllegal(engine.env(sImmob), 'v1', 'uQ5')).toMatch(/Immobilized/i);

    // Bogged vehicle refused
    const sBog = act(engine, s0, { type: 'test.tag', id: 'v1', tags: { [T3.bog]: 'bogged' } }).state;
    expect(ovrIllegal(engine.env(sBog), 'v1', 'uQ5')).toMatch(/Bogged/i);

    // Stunned vehicle refused
    const sStun = act(engine, s0, { type: 'test.tag', id: 'v1', tags: { [T3.stun]: 'fresh' } }).state;
    expect(ovrIllegal(engine.env(sStun), 'v1', 'uQ5')).toMatch(/Stunned/i);

    // Stopped moving vehicle refused
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);
    const sStop = passFirstFire(engine, act(engine, s1, { type: 'vmove.stop' }).state);
    expect(ovrIllegal(engine.env(sStop), 'v1', 'uQ5')).toMatch(/stopped/i);
  });
});
