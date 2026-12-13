import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, QueryEnv, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import type { FireAttackCtx } from '../../src/sk1/fire';
import { T } from '../../src/sk1/status';
import {
  CAVALRY_EXT,
  GALLOP_TAG,
  MOUNTED_TAG,
  cavalryCcDrm,
  cavalryDismountIllegal,
  cavalryFireDrm,
  cavalryGallopIllegal,
  cavalryMfAllowance,
  cavalryMountIllegal,
  cavalryState,
  isGalloping,
  isMounted,
  type CavalryDismountedEvent,
  type CavalryGallopEvent,
  type CavalryHorseCheckEvent,
  type CavalryMountedEvent,
} from '../../src/asl/cavalry';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const GE_RU: Partial<ScenarioDef> = {
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

function envOf(engine: Engine, state: GameState): QueryEnv {
  return {
    state,
    statics: engine.statics,
    query: (q, c, base) => engine.query(state, q, c, base).value,
    explain: (q, c, base) => engine.query(state, q, c, base),
  };
}

function check(engine: Engine, state: GameState, action: Record<string, unknown>) {
  const d = engine.currentDecision(state)!;
  return engine.validate(state, { side: d.owner, decisionId: d.id, ...action } as never);
}

function makeAttack(overrides: Partial<FireAttackCtx> = {}): FireAttackCtx {
  return {
    mode: 'prep',
    side: 'ru',
    target: 'uN8',
    parts: [{ piece: 'r1', firer: 'r1', kind: 'inherent', hex: 'uN5', range: 4, dist: 3 }],
    targets: ['g1'],
    hindrance: 0,
    ...overrides,
  };
}

function setup(opts: {
  pieces?: PieceSpec[];
  phase?: string;
  dice?: number[];
} = {}) {
  return makeEngine({
    board: 'u',
    scenario: GE_RU,
    modules: ASL,
    startPhase: opts.phase ?? 'MPh',
    dice: opts.dice ?? [],
    pieces: opts.pieces ?? [
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true } },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
    ],
  });
}

describe('Full ASL Cavalry (ASLRB A13.1–A13.6)', () => {
  it('grants 12 MF mounted and 14 MF on Gallop declaration, clearing Gallop at end of MPh (A13.31, A13.36)', () => {
    const { engine, state } = setup();
    const env0 = envOf(engine, state);

    expect(isMounted(state.pieces['g1']!)).toBe(true);
    expect(isGalloping(state.pieces['g1']!)).toBe(false);
    expect(cavalryMfAllowance(env0, 'g1')).toBe(12);
    expect(engine.query(state, 'unit.mf', { unit: 'g1', stack: ['g1'], doubleTime: false }, 0).value).toBe(12);
    expect(cavalryMfAllowance(env0, 'r1')).toBe(0);

    // Declare Gallop in MPh.
    const res = act(engine, state, { type: 'cavalry.gallop', unit: 'g1' });
    const gallopEv = res.events.find((e: GameEvent) => e.type === 'asl.cavalry.gallop')?.payload as CavalryGallopEvent;
    expect(gallopEv).toEqual({ unit: 'g1', hex: 'uN8', mfAllowance: 14 });
    expect(isGalloping(res.state.pieces['g1']!)).toBe(true);
    expect(cavalryMfAllowance(envOf(engine, res.state), 'g1')).toBe(14);
    expect(engine.query(res.state, 'unit.mf', { unit: 'g1', stack: ['g1'], doubleTime: false }, 0).value).toBe(14);

    // End MPh: gallop tag clears while mounted status remains.
    const afterMph = act(engine, res.state, { type: 'endPhase' }).state;
    expect(afterMph.phase).toBe('DFPh');
    expect(isMounted(afterMph.pieces['g1']!)).toBe(true);
    expect(isGalloping(afterMph.pieces['g1']!)).toBe(false);
    expect(afterMph.pieces['g1']!.tags[GALLOP_TAG]).toBeUndefined();
  });

  it('supports full dismount and remount lifecycle, tracking dismounted horses by hex (A13.1, A13.31)', () => {
    const { engine, state } = setup({
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true, [GALLOP_TAG]: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });

    // Dismount clears mounted & gallop and leaves an unmounted horse in uN8.
    const disRes = act(engine, state, { type: 'cavalry.dismount', unit: 'g1' });
    const disEv = disRes.events.find((e: GameEvent) => e.type === 'asl.cavalry.dismounted')?.payload as CavalryDismountedEvent;
    expect(disEv).toEqual({ unit: 'g1', hex: 'uN8' });
    expect(isMounted(disRes.state.pieces['g1']!)).toBe(false);
    expect(isGalloping(disRes.state.pieces['g1']!)).toBe(false);
    expect(cavalryState(envOf(engine, disRes.state)).dismountedHorses['uN8']).toBe(1);
    expect(engine.query(disRes.state, 'unit.mf', { unit: 'g1', stack: ['g1'], doubleTime: false }, 0).value).toBe(4);

    // Remount picks up the horse in uN8, sets mounted: true, and clears dismounted horse count.
    const mntRes = act(engine, disRes.state, { type: 'cavalry.mount', unit: 'g1' });
    const mntEv = mntRes.events.find((e: GameEvent) => e.type === 'asl.cavalry.mounted')?.payload as CavalryMountedEvent;
    expect(mntEv).toEqual({ unit: 'g1', hex: 'uN8' });
    expect(isMounted(mntRes.state.pieces['g1']!)).toBe(true);
    expect(cavalryState(envOf(engine, mntRes.state)).dismountedHorses['uN8']).toBeUndefined();
    expect(cavalryMfAllowance(envOf(engine, mntRes.state), 'g1')).toBe(12);
  });

  it('refuses illegal mount, dismount, and gallop actions (broken, no horses, wrong phase, CX)', () => {
    // 1. Broken unit and no horses in hex during MPh.
    const { engine, state } = setup({
      pieces: [
        { id: 'gMountedBroken', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true, [T.broken]: true } },
        { id: 'gFoot', def: 'ge.467', side: 'ge', hex: 'uN8' },
        { id: 'gCx', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true, [T.cx]: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
      ],
    });
    const env = envOf(engine, state);

    expect(cavalryDismountIllegal(env, 'gMountedBroken', 'ge')).toMatch(/broken/i);
    expect(check(engine, state, { type: 'cavalry.dismount', unit: 'gMountedBroken' })).toMatch(/broken/i);

    expect(cavalryMountIllegal(env, 'gFoot', 'ge')).toMatch(/no unmounted horses/i);
    expect(check(engine, state, { type: 'cavalry.mount', unit: 'gFoot' })).toMatch(/no unmounted horses/i);

    // Set CX after MPh has started (since MPh start clears prior-turn CX counters per A4.51).
    const cxState: GameState = {
      ...state,
      pieces: {
        ...state.pieces,
        gCx: { ...state.pieces['gCx']!, tags: { ...state.pieces['gCx']!.tags, [T.cx]: true } },
      },
    };
    const cxEnv = envOf(engine, cxState);
    expect(cavalryGallopIllegal(cxEnv, 'gCx', 'ge')).toMatch(/CX/i);
    expect(check(engine, cxState, { type: 'cavalry.gallop', unit: 'gCx' })).toMatch(/CX/i);

    // 2. Wrong phase (PFPh).
    const pf = setup({ phase: 'PFPh' });
    const pfEnv = envOf(pf.engine, pf.state);
    expect(cavalryDismountIllegal(pfEnv, 'g1', 'ge')).toMatch(/MPh/i);
    expect(cavalryMountIllegal(pfEnv, 'g1', 'ge')).toMatch(/MPh/i);
    expect(cavalryGallopIllegal(pfEnv, 'g1', 'ge')).toMatch(/MPh/i);
  });

  it('applies -2 fire DRM vs mounted Cavalry and suppresses FFMO/FFNAM stacking (A13.5)', () => {
    const { engine, state } = setup();
    const env = envOf(engine, state);

    expect(cavalryFireDrm(env, 'g1')).toBe(-2);
    expect(cavalryFireDrm(env, 'r1')).toBe(0);

    // Stationary shot: -2 via fire.unitDrm.
    const staticAtk = makeAttack();
    expect(engine.query(state, 'fire.unitDrm', { attack: staticAtk, unit: 'g1' }, 0).value).toBe(-2);

    // Moving shot in Open Ground: FFMO & FFNAM suppressed so total Cavalry DRM stays -2 (not -4).
    const movingAtk = makeAttack({
      mode: 'first',
      moving: {
        assault: false,
        viaRoadIntoWoodsRoad: false,
      },
    });
    const baseDrm = engine.query(state, 'fire.drm', { attack: movingAtk }, 0).value;
    const unitDrm = engine.query(state, 'fire.unitDrm', { attack: movingAtk, unit: 'g1' }, 0).value;
    expect(baseDrm + unitDrm).toBe(-2);

    // Dismounted unit loses the -2 Cavalry fire DRM.
    const disState = act(engine, state, { type: 'cavalry.dismount', unit: 'g1' }).state;
    expect(cavalryFireDrm(envOf(engine, disState), 'g1')).toBe(0);
    expect(engine.query(disState, 'fire.unitDrm', { attack: staticAtk, unit: 'g1' }, 0).value).toBe(0);
  });

  it('applies -1 CC DRM against mounted Cavalry and +2 Ambush drm (A13.1, A11.11, A11.4)', () => {
    const { engine, state } = setup({
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true } },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN8' },
      ],
    });
    const env = envOf(engine, state);

    expect(cavalryCcDrm(env, 'g1')).toBe(-1);
    expect(cavalryCcDrm(env, 'r1')).toBe(0);

    const ccDrmVsMounted = engine.query(
      state,
      'cc.drm',
      { hex: 'uN8', attackers: ['r1'], targets: ['g1'], side: 'ru' },
      0,
    ).value;
    expect(ccDrmVsMounted).toBe(-1);

    const ambushDrmMounted = engine.query(
      state,
      'cc.ambushDrm',
      { hex: 'uN8', side: 'ge', units: ['g1'] },
      0,
    ).value;
    expect(ambushDrmMounted).toBe(2);

    // After dismounting, both CC DRM and Cavalry Ambush drm drop to 0.
    const disState = act(engine, state, { type: 'cavalry.dismount', unit: 'g1' }).state;
    expect(cavalryCcDrm(envOf(engine, disState), 'g1')).toBe(0);
    expect(
      engine.query(disState, 'cc.drm', { hex: 'uN8', attackers: ['r1'], targets: ['g1'], side: 'ru' }, 0).value,
    ).toBe(0);
    expect(
      engine.query(disState, 'cc.ambushDrm', { hex: 'uN8', side: 'ge', units: ['g1'] }, 0).value,
    ).toBe(0);
  });

  it('emits asl.cavalry.horseCheck (bolted) and removes horse when a mounted unit breaks under fire (A13.51)', () => {
    // Russian 4-4-7 fires at German mounted 4-6-7 in Open Ground (range 3 -> 4 FP, -2 Cavalry DRM).
    // IFT roll [4, 3] = 7 - 2 = 5 on 4 FP -> 1MC; German MC roll [5, 5] = 10 > 7 -> breaks!
    const pf = makeEngine({
      board: 'u',
      scenario: {
        firstSide: 'ru',
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
      },
      modules: ASL,
      startPhase: 'PFPh',
      dice: [4, 3, 5, 5],
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true } },
      ],
    });

    const fireRes = act(pf.engine, pf.state, {
      type: 'fire',
      decl: { units: ['r1'], sw: [], target: 'uN8' },
    });

    const checks = fireRes.events
      .filter((e: GameEvent) => e.type === 'asl.cavalry.horseCheck')
      .map((e: GameEvent) => e.payload as CavalryHorseCheckEvent);

    expect(checks.some((c) => c.unit === 'g1' && c.outcome === 'bolted')).toBe(true);
    expect(isMounted(fireRes.state.pieces['g1']!)).toBe(false);
    // Bolted horse is removed from play (not left as a remountable dismounted horse).
    expect(cavalryState(envOf(pf.engine, fireRes.state)).dismountedHorses['uN8']).toBeUndefined();
    expect((fireRes.state.ext[CAVALRY_EXT] as { horseChecks: CavalryHorseCheckEvent[] }).horseChecks.length).toBeGreaterThan(0);
  });

  it('emits asl.cavalry.horseCheck (survived) when mounted Cavalry passes an MC under fire (A13.511)', () => {
    // Russian 4-4-7 fires at German mounted 4-6-7 (4 FP, -2 Cavalry DRM).
    // IFT roll [4, 3] = 7 - 2 = 5 -> 1MC; German MC roll [2, 2] = 4 <= 7 -> passes!
    const pf = makeEngine({
      board: 'u',
      scenario: {
        firstSide: 'ru',
        sides: [
          { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
      },
      modules: ASL,
      startPhase: 'PFPh',
      dice: [4, 3, 2, 2],
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uN5' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uN8', tags: { [MOUNTED_TAG]: true } },
      ],
    });

    const fireRes = act(pf.engine, pf.state, {
      type: 'fire',
      decl: { units: ['r1'], sw: [], target: 'uN8' },
    });

    const checks = fireRes.events
      .filter((e: GameEvent) => e.type === 'asl.cavalry.horseCheck')
      .map((e: GameEvent) => e.payload as CavalryHorseCheckEvent);

    expect(checks).toHaveLength(1);
    expect(checks[0]!.unit).toBe('g1');
    expect(checks[0]!.outcome).toBe('survived');
    expect(isMounted(fireRes.state.pieces['g1']!)).toBe(true);
  });
});
