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
  VBM_EXT,
  inVbm,
  vbmFreezeActive,
  vbmHexes,
  vbmIllegal,
  vbmMpCost,
  vbmState,
  vbmTargetSelectionIllegal,
} from '../../src/asl/vbm';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { arcNeighbours } from '../../src/sk2/arc';
import { sk3CoreModules } from '../../src/sk3';
import { vcaOf } from '../../src/sk3/status';
import { GE_VS_BR, act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const testHelperModule: RuleModule = {
  id: 'test.vbm-helper',
  install(r) {
    r.action<Action & { id: string; tags: Record<string, unknown> }>({
      type: 'test.tag',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.tagged', { id: a.id, tags: a.tags as Record<string, never> });
      },
    });
    r.action<Action & { id: string }>({
      type: 'test.eliminate',
      decisionKinds: ['phase', 'firstFire'],
      resolve(ctx, a) {
        ctx.emit('piece.eliminated', { id: a.id, reason: 'test' });
      },
    });
  },
};

function makeVbmGame(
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
      uQ5: { terrain: 'woods' },
      uP6: { terrain: 'building-wood', buildingId: 'B1' },
      uO5: { terrain: 'open' },
      uR5: { terrain: 'open' },
      uQ6: { terrain: 'open' },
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

/** Pass any pending defender Defensive First Fire decision so the moving side can continue. */
function passFirstFire(
  engine: ReturnType<typeof makeVbmGame>['engine'],
  state: ReturnType<typeof makeVbmGame>['state'],
) {
  let s = state;
  while (s.decisions[s.decisions.length - 1]?.kind === 'firstFire') {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
}

/** Find a VCA spine from `fromHex` whose Covered Arc includes `toHex`. */
function vcaToward(
  env: ReturnType<ReturnType<typeof makeVbmGame>['engine']['env']>,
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

describe('ASLRB D2.3: Vehicular Bypass Movement (VBM)', () => {
  it('executes legal VBM along a woods hexside for 2 MP, sets VCA, and tracks inVbm without Bog Check', () => {
    const { engine, state } = makeVbmGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
    ]);
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;

    // Start vehicle (1 MP spent)
    const s1 = act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state;
    expect(moveState(engine.env(s1))!.spent['v1']).toBe(1);
    expect(vbmIllegal(engine.env(s1), 'v1', 'uQ5', spine)).toBeNull();

    // Perform VBM into woods hex uQ5 (costs 2 MP -> total 3 MP spent)
    const targetCa = (spine + 1) % 6;
    const res = act(engine, s1, { type: 'vmove.vbm', to: 'uQ5', ca: targetCa });
    const s2 = res.state;
    const env2 = engine.env(s2);

    expect(inVbm(env2, 'v1')).toBe(true);
    expect(vbmHexes(env2, 'uQ5')).toEqual(['v1']);
    expect(vbmState(env2)['v1']?.hex).toBe('uQ5');
    expect(vbmState(env2)['v1']?.ca).toBe(targetCa);
    expect(vcaOf(s2.pieces['v1']!)).toBe(targetCa);
    expect(moveState(env2)!.spent['v1']).toBe(3); // 1 start + 2 VBM
    expect(s2.pieces['v1']!.loc).toEqual({ kind: 'hex', hex: 'uQ5' });
    // Normal woods VBM should NOT trigger a Bog Check
    expect(res.events.some((e) => e.type === 'sk3.vehicle.bog')).toBe(false);
  });

  it('executes legal VBM along a building hexside and adds +1 MP for SMOKE', () => {
    const { engine, state } = makeVbmGame(
      [{ id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } }],
      {
        hexMarkers: { uP6: { smoke: 2 } },
      },
    );
    const spine = vcaToward(engine.env(state), 'uP5', 'uP6');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    const s1 = act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state;

    expect(vbmMpCost(engine.env(s1), s1.pieces['v1']!, 'uP5', 'uP6')).toBe(3); // 2 MP base + 1 SMOKE

    const s2 = act(engine, s1, { type: 'vmove.vbm', to: 'uP6', ca: spine }).state;
    const env2 = engine.env(s2);

    expect(inVbm(env2, 'v1')).toBe(true);
    expect(vbmHexes(env2, 'uP6')).toEqual(['v1']);
    expect(moveState(env2)!.spent['v1']).toBe(4); // 1 start + 3 VBM
  });

  it('refuses VBM in open ground, for non-moving vehicles, out of VCA, with enemy AFV, or with insufficient MP', () => {
    const { engine, state } = makeVbmGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'eAfv', def: 'ru.T34M43', side: 'br', hex: 'uP6', tags: { vca: 0 } },
    ]);
    const spineWoods = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const spineOpen = vcaToward(engine.env(state), 'uP5', 'uO5');
    const spineBldg = vcaToward(engine.env(state), 'uP5', 'uP6');

    // Non-moving vehicle refused
    expect(vbmIllegal(engine.env(state), 'v1', 'uQ5', spineWoods)).toMatch(/actively moving/i);

    // Start v1 facing open ground uO5
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spineOpen } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);

    // Open ground refused
    expect(vbmIllegal(engine.env(s1), 'v1', 'uO5', spineOpen)).toMatch(/woods or building/i);

    // Target hex outside current VCA refused
    expect(vbmIllegal(engine.env(s1), 'v1', 'uQ5', spineWoods)).toMatch(/Vehicle Covered Arc/i);

    // Enemy AFV in building hex refused
    const sBldg = act(engine, s1, { type: 'test.tag', id: 'v1', tags: { vca: spineBldg } }).state;
    expect(vbmIllegal(engine.env(sBldg), 'v1', 'uP6', spineBldg)).toMatch(/enemy AFV/i);

    // Insufficient MP refused (PzKw IVF2 has 14 MP: 1 start + 1 stop + 10 delay + 1 restart = 13 spent -> 1 MP left < 2 MP VBM cost)
    const sWoods = act(engine, s1, { type: 'test.tag', id: 'v1', tags: { vca: spineWoods } }).state;
    const sStop = passFirstFire(engine, act(engine, sWoods, { type: 'vmove.stop' }).state);
    const sDelayed = passFirstFire(engine, act(engine, sStop, { type: 'vmove.delay', mp: 10 }).state);
    const sRestart = passFirstFire(engine, act(engine, sDelayed, { type: 'vmove.start', vehicle: 'v1' }).state);
    expect(vbmIllegal(engine.env(sRestart), 'v1', 'uQ5', spineWoods)).toMatch(/costs 2 MP/i);
  });

  it('triggers a Bog Check on narrow/woods-edge VBM (ASLRB D2.32)', () => {
    const { engine, state } = makeVbmGame(
      [{ id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } }],
      {
        terrain: {
          uP5: { terrain: 'open' },
          uQ5: { terrain: 'woods', features: ['woods-edge'] },
        },
        // High roll (6, 6 = 12 + DRM >= 12) forces Bog
        dice: [6, 6],
      },
    );
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    const s1 = act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state;

    const res = act(engine, s1, { type: 'vmove.vbm', to: 'uQ5', ca: spine });
    expect(res.events.some((e) => e.type === 'sk3.vehicle.bog')).toBe(true);
    expect(res.state.pieces['v1']!.tags['bog']).toBe('bogged');
  });
});

describe('ASLRB A7.212: VBM Freeze / Target Selection Limits', () => {
  it('blocks Infantry in the bypassed hex from firing outside the hex while allowing fire at the VBM AFV in-hex', () => {
    const { engine, state } = makeVbmGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'gOut', def: 'ge.467', side: 'ge', hex: 'uR5' },
      { id: 'bInf', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);

    // Before VBM: no freeze
    expect(vbmFreezeActive(engine.env(s1), 'uQ5', 'br')).toBe(false);
    expect(vbmTargetSelectionIllegal(engine.env(s1), 'bInf', 'uR5')).toBeNull();

    // German AFV enters uQ5 in VBM (British Infantry bInf is in uQ5)
    const s2 = act(engine, s1, { type: 'vmove.vbm', to: 'uQ5', ca: spine }).state;
    const env2 = engine.env(s2);

    expect(inVbm(env2, 'v1')).toBe(true);
    expect(vbmFreezeActive(env2, 'uQ5', 'br')).toBe(true);

    // Target Selection Limit blocks firing outside uQ5 (at gOut in uR5)
    expect(vbmTargetSelectionIllegal(env2, 'bInf', 'uR5')).toMatch(/A7\.212/);
    const outsideFire = env2.query(
      'fire.illegal',
      { decl: { units: ['bInf'], sw: [], target: 'uR5' }, mode: 'final', side: 'br' },
      null,
    );
    expect(outsideFire).toMatch(/A7\.212/);

    // Firing at the VBM AFV inside uQ5 is still allowed!
    expect(vbmTargetSelectionIllegal(env2, 'bInf', 'uQ5')).toBeNull();
    const inHexFire = env2.query(
      'fire.illegal',
      { decl: { units: ['bInf'], sw: [], target: 'uQ5' }, mode: 'final', side: 'br' },
      null,
    );
    expect(inHexFire).toBeNull();
  });

  it('does not freeze Infantry when the VBM vehicle is an unarmed, unarmored truck (A7.212 EXC)', () => {
    const { engine, state } = makeVbmGame([
      { id: 't1', def: 'ge.truck', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'gOut', def: 'ge.467', side: 'ge', hex: 'uR5' },
      { id: 'bInf', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 't1', tags: { vca: spine } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 't1' }).state);
    const s2 = act(engine, s1, { type: 'vmove.vbm', to: 'uQ5', ca: spine }).state;
    const env2 = engine.env(s2);

    expect(inVbm(env2, 't1')).toBe(true);
    expect(vbmFreezeActive(env2, 'uQ5', 'br')).toBe(false);
    expect(vbmTargetSelectionIllegal(env2, 'bInf', 'uR5')).toBeNull();
  });
});

describe('ASLRB D2.3: Clearing VBM status', () => {
  it('clears VBM status and VBM Freeze when the vehicle leaves the bypassed hex', () => {
    const { engine, state } = makeVbmGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'bInf', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const spineIn = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const spineOut = vcaToward(engine.env(state), 'uQ5', 'uR5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spineIn } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);

    // Enter uQ5 in VBM with VCA already pointed toward uR5
    let s2 = act(engine, s1, { type: 'vmove.vbm', to: 'uQ5', ca: spineOut }).state;
    expect(inVbm(engine.env(s2), 'v1')).toBe(true);
    expect(vbmFreezeActive(engine.env(s2), 'uQ5', 'br')).toBe(true);

    // Pass defender First Fire if offered
    s2 = passFirstFire(engine, s2);

    // Move out of uQ5 into open ground uR5
    const s3 = act(engine, s2, { type: 'move.step', to: 'uR5' }).state;
    const env3 = engine.env(s3);

    expect(inVbm(env3, 'v1')).toBe(false);
    expect(vbmHexes(env3, 'uQ5')).toEqual([]);
    expect(s3.ext[VBM_EXT]).toBeUndefined();
    expect(vbmFreezeActive(env3, 'uQ5', 'br')).toBe(false);
  });

  it('clears VBM status and lifts VBM Freeze when the vehicle becomes a wreck or is eliminated', () => {
    const { engine, state } = makeVbmGame([
      { id: 'v1', def: 'ge.pzivf2', side: 'ge', hex: 'uP5', tags: { vca: 0 } },
      { id: 'bInf', def: 'br.457', side: 'br', hex: 'uQ5' },
    ]);
    const spine = vcaToward(engine.env(state), 'uP5', 'uQ5');
    const s0 = act(engine, state, { type: 'test.tag', id: 'v1', tags: { vca: spine } }).state;
    const s1 = passFirstFire(engine, act(engine, s0, { type: 'vmove.start', vehicle: 'v1' }).state);
    const s2 = act(engine, s1, { type: 'vmove.vbm', to: 'uQ5', ca: spine }).state;
    expect(inVbm(engine.env(s2), 'v1')).toBe(true);
    expect(vbmFreezeActive(engine.env(s2), 'uQ5', 'br')).toBe(true);

    // Becoming a wreck clears VBM and lifts Freeze
    const sWreck = act(engine, s2, { type: 'test.tag', id: 'v1', tags: { wreck: true } }).state;
    expect(inVbm(engine.env(sWreck), 'v1')).toBe(false);
    expect(sWreck.ext[VBM_EXT]).toBeUndefined();
    expect(vbmFreezeActive(engine.env(sWreck), 'uQ5', 'br')).toBe(false);
    expect(vbmTargetSelectionIllegal(engine.env(sWreck), 'bInf', 'uR5')).toBeNull();

    // Eliminating a vehicle in VBM also clears VBM
    const sElim = act(engine, s2, { type: 'test.eliminate', id: 'v1' }).state;
    expect(inVbm(engine.env(sElim), 'v1')).toBe(false);
    expect(sElim.ext[VBM_EXT]).toBeUndefined();
    expect(vbmFreezeActive(engine.env(sElim), 'uQ5', 'br')).toBe(false);
  });
});
