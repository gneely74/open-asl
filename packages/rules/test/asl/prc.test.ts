import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, QueryEnv, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import {
  LIMBERED_TAG,
  PRC_EXT,
  prcAboard,
  prcLoadIllegal,
  prcOf,
  prcState,
  prcTowIllegal,
  prcUnhookIllegal,
  prcUnloadIllegal,
  towedBy,
  vehicleTransportCapacity,
  type PrcBailedOutEvent,
  type PrcLoadedEvent,
  type PrcTowedEvent,
  type PrcUnhookedEvent,
  type PrcUnloadedEvent,
} from '../../src/asl/prc';
import { TABLES, act, makeEngine } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const EXTRA_COUNTERS: Record<string, CounterDef> = {
  'ge.251': {
    id: 'ge.251',
    nationality: 'ge',
    name: 'SPW 251/1 Halftrack',
    kind: 'vehicle',
    tracked: true,
    mp: 16,
    groundPressure: 'normal',
    openTopped: true,
    af: { hull: { front: 1, side: 1, rear: 0 }, turret: { front: 0, side: 0, rear: 0 } },
    turret: 'NT',
    targetSize: 'normal',
    mg: { aamg: 4 },
    ceDrm: 2,
    crewMorale: 8,
    cvp: 0,
    ...({ pp: 12, towing: true } as Record<string, unknown>),
  },
  'ge.127c': {
    id: 'ge.127c',
    nationality: 'ge',
    kind: 'crew',
    quality: 'E',
    fp: 1,
    range: 2,
    morale: 7,
    brokenMorale: 7,
    selfRally: true,
    assaultFire: false,
    elrExempt: true,
  },
};

const GE_RU: Partial<ScenarioDef> = {
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

// MG To Kill override so an LMG deterministically wrecks a PzKpfw IVF2 (front hull AF 6 -> Final TK 5).
const MG_TK_TABLES = {
  toHit: ((def, tt, range) =>
    def.type === 'MG'
      ? tt === 'VTT' && range >= 1 && range <= 12
        ? { black: 10, ch: 0, red: 10, chRed: 0 }
        : null
      : TABLES.toHit(def, tt, range)) as typeof TABLES.toHit,
  toKill: ((def, ammo, range) =>
    def.type === 'MG' ? (ammo === 'AP' ? 11 : null) : TABLES.toKill(def, ammo, range)) as typeof TABLES.toKill,
};

function check(engine: Engine, state: GameState, action: Record<string, unknown>) {
  const d = engine.currentDecision(state)!;
  return engine.validate(state, { side: d.owner, decisionId: d.id, ...action } as never);
}

function envOf(engine: Engine, state: GameState): QueryEnv {
  return { state, statics: engine.statics, query: () => undefined as never, explain: () => undefined as never };
}

function passFirstFire(engine: Engine, state: GameState): GameState {
  let s = state;
  while (s.decisions[s.decisions.length - 1]?.kind === 'firstFire') {
    s = act(engine, s, { type: 'defPass' }).state;
  }
  return s;
}

describe('Full ASL PRC — Passengers, Riders, Bail Out, and Gun Towing (ASLRB D6.1–D6.8, C10)', () => {
  it('loads and unloads Riders (1 squad + SMC) on a non-OT armored AFV (D6.2, D6.4, D6.5)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uK5' },
      ],
    });

    const env0 = envOf(engine, state);
    expect(vehicleTransportCapacity(env0, 'pz', 'rider')).toBe(10);
    expect(vehicleTransportCapacity(env0, 'pz', 'passenger')).toBe(0);

    // Load squad as Rider.
    const res1 = act(engine, state, { type: 'prc.load', unit: 'sq', vehicle: 'pz', role: 'rider' });
    const loadEv1 = res1.events.find((e: GameEvent) => e.type === 'asl.prc.loaded')?.payload as PrcLoadedEvent;
    expect(loadEv1).toEqual({ unit: 'sq', vehicle: 'pz', role: 'rider' });
    expect(prcOf(envOf(engine, res1.state), 'sq')).toEqual({ vehicle: 'pz', role: 'rider' });
    expect(prcAboard(envOf(engine, res1.state), 'pz')).toEqual(['sq']);

    // Load leader as Rider alongside the squad (D6.2: 1 squad + SMC).
    const res2 = act(engine, res1.state, { type: 'prc.load', unit: 'ldr', vehicle: 'pz', role: 'rider' });
    expect(prcAboard(envOf(engine, res2.state), 'pz')).toEqual(['ldr', 'sq']);
    expect(prcOf(envOf(engine, res2.state), 'ldr')).toEqual({ vehicle: 'pz', role: 'rider' });

    // Unload squad while vehicle is Stopped.
    const res3 = act(engine, res2.state, { type: 'prc.unload', unit: 'sq' });
    const unloadEv = res3.events.find((e: GameEvent) => e.type === 'asl.prc.unloaded')?.payload as PrcUnloadedEvent;
    expect(unloadEv).toEqual({ unit: 'sq', vehicle: 'pz', role: 'rider' });
    expect(prcOf(envOf(engine, res3.state), 'sq')).toBeNull();
    expect(prcAboard(envOf(engine, res3.state), 'pz')).toEqual(['ldr']);
  });

  it('loads and unloads Passengers on a truck and halftrack, enforcing role vs vehicle type rules (D6.1, D6.2, D6.4)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: EXTRA_COUNTERS,
      startPhase: 'MPh',
      pieces: [
        { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uK5' },
        { id: 'ht', def: 'ge.251', side: 'ge', hex: 'uK5' },
        { id: 'otv', def: 'ge.otv', side: 'ge', hex: 'uK5' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uK5' },
      ],
    });

    const env0 = envOf(engine, state);
    expect(vehicleTransportCapacity(env0, 'trk', 'passenger')).toBe(10);
    expect(vehicleTransportCapacity(env0, 'trk', 'rider')).toBe(0);
    expect(vehicleTransportCapacity(env0, 'ht', 'passenger')).toBe(12);
    expect(vehicleTransportCapacity(env0, 'ht', 'rider')).toBe(0);
    expect(vehicleTransportCapacity(env0, 'otv', 'rider')).toBe(0);

    // Role mismatches refused with exact ASLRB reasons.
    expect(check(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'trk', role: 'rider' })).toMatch(/armored AFV.*D6\.2/);
    expect(check(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'otv', role: 'rider' })).toMatch(/Open-Topped.*D6\.2/);
    expect(check(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'pz', role: 'passenger' })).toMatch(/halftrack, truck, or transport.*D6\.1/);

    // Load squad onto truck (10 PP) and squad + leader onto halftrack (11 <= 12 PP).
    const r1 = act(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'trk', role: 'passenger' });
    const r2 = act(engine, r1.state, { type: 'prc.load', unit: 'sq2', vehicle: 'ht', role: 'passenger' });
    const r3 = act(engine, r2.state, { type: 'prc.load', unit: 'ldr', vehicle: 'ht', role: 'passenger' });
    expect(prcAboard(envOf(engine, r3.state), 'trk')).toEqual(['sq1']);
    expect(prcAboard(envOf(engine, r3.state), 'ht')).toEqual(['ldr', 'sq2']);

    // Unload from truck.
    const r4 = act(engine, r3.state, { type: 'prc.unload', unit: 'sq1' });
    expect(prcAboard(envOf(engine, r4.state), 'trk')).toEqual([]);
  });

  it('moves aboard PRC automatically when the carrying vehicle moves to a new hex', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      terrain: {
        uK5: { terrain: 'open' },
        uK4: { terrain: 'open' },
        uJ5: { terrain: 'open' },
        uL5: { terrain: 'open' },
      },
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { vca: 0 } },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uK5' },
      ],
    });

    let s = act(engine, state, { type: 'prc.load', unit: 'sq', vehicle: 'pz', role: 'rider' }).state;
    s = act(engine, s, { type: 'prc.load', unit: 'ldr', vehicle: 'pz', role: 'rider' }).state;

    // Start the AFV and move it one hex forward in its VCA.
    s = passFirstFire(engine, act(engine, s, { type: 'vmove.start', vehicle: 'pz' }).state);
    const stepAction = engine.legalActions(s, 'ge').find((a) => a.type === 'move.step') as
      | { type: 'move.step'; to: string }
      | undefined;
    expect(stepAction).toBeDefined();

    s = passFirstFire(engine, act(engine, s, stepAction!).state);
    const newHex = stepAction!.to;
    expect(s.pieces['pz']!.loc).toEqual({ kind: 'hex', hex: newHex });
    expect(s.pieces['sq']!.loc).toEqual({ kind: 'hex', hex: newHex });
    expect(s.pieces['ldr']!.loc).toEqual({ kind: 'hex', hex: newHex });
    expect(prcAboard(envOf(engine, s), 'pz')).toEqual(['ldr', 'sq']);
  });

  it('resolves voluntary Bail Out NMC (prc.bailOut): passing stays unbroken, failing breaks unit and removes from aboard (D6.24)', () => {
    // sq1 (morale 7) rolls 3+3=6 <= 7 -> passes; sq2 (morale 7) rolls 5+4=9 > 7 -> breaks!
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      dice: [3, 3, 5, 4],
      pieces: [
        { id: 'pz1', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
        { id: 'pz2', def: 'ge.pzivf2', side: 'ge', hex: 'uK6' },
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'uK6' },
      ],
    });

    let s = act(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'pz1', role: 'rider' }).state;
    s = act(engine, s, { type: 'prc.load', unit: 'sq2', vehicle: 'pz2', role: 'rider' }).state;

    const passRes = act(engine, s, { type: 'prc.bailOut', unit: 'sq1' });
    const passEv = passRes.events.find((e: GameEvent) => e.type === 'asl.prc.bailedOut')?.payload as PrcBailedOutEvent;
    expect(passEv).toEqual({ unit: 'sq1', vehicle: 'pz1', mcDr: [3, 3], broken: false });
    expect(passRes.state.pieces['sq1']!.tags['broken']).toBeUndefined();
    expect(prcOf(envOf(engine, passRes.state), 'sq1')).toBeNull();

    const failRes = act(engine, passRes.state, { type: 'prc.bailOut', unit: 'sq2' });
    const failEv = failRes.events.find((e: GameEvent) => e.type === 'asl.prc.bailedOut')?.payload as PrcBailedOutEvent;
    expect(failEv).toEqual({ unit: 'sq2', vehicle: 'pz2', mcDr: [5, 4], broken: true });
    expect(failRes.state.pieces['sq2']!.tags['broken']).toBe(true);
    expect(failRes.state.pieces['sq2']!.tags['dm']).toBe(true);
    expect(prcOf(envOf(engine, failRes.state), 'sq2')).toBeNull();
  });

  it('automatically forces all aboard PRC to Bail Out with NMC when carrying AFV becomes a wreck (D6.24)', () => {
    // Russian LMG fires VTT at German PzIVF2 carrying ldr (morale 9) + sq (morale 7).
    // Dice: TH [2, 3]=5 (hit); TK [1, 2]=3 (plain wreck); Crew Survival [3, 3]=6 (fails CS 5);
    // Forced Bail Out sorted by id -> ldr [4, 4]=8 <= 9 (passes), sq [5, 4]=9 > 7 (breaks).
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: EXTRA_COUNTERS,
      tables: MG_TK_TABLES,
      startPhase: 'PFPh',
      dice: [2, 3, 1, 2, 3, 3, 4, 4, 5, 4],
      pieces: [
        { id: 'ruSq', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'ruLmg', def: 'ru.LMG', side: 'ru', heldBy: 'ruSq' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK8', tags: { vca: 0, ca: 0 } },
        { id: 'ldr', def: 'ge.L91', side: 'ge', hex: 'uK8' },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK8' },
      ],
    });

    // Place ldr and sq aboard pz in PRC extension state.
    const withRiders: GameState = {
      ...state,
      ext: {
        ...state.ext,
        [PRC_EXT]: {
          aboard: {
            ldr: { vehicle: 'pz', role: 'rider' },
            sq: { vehicle: 'pz', role: 'rider' },
          },
          towed: {},
        },
      },
    };

    const res = act(engine, withRiders, {
      type: 'fire.ordnance',
      shot: { weapon: 'ruLmg', target: 'uK8', targetType: 'VTT' },
    });

    expect(res.state.pieces['pz']!.tags['wreck']).toBe(true);
    const bailEvents = res.events
      .filter((e: GameEvent) => e.type === 'asl.prc.bailedOut')
      .map((e: GameEvent) => e.payload as PrcBailedOutEvent);
    expect(bailEvents).toEqual([
      { unit: 'ldr', vehicle: 'pz', mcDr: [4, 4], broken: false },
      { unit: 'sq', vehicle: 'pz', mcDr: [5, 4], broken: true },
    ]);
    expect(res.state.pieces['ldr']!.tags['broken']).toBeUndefined();
    expect(res.state.pieces['sq']!.tags['broken']).toBe(true);
    expect(prcAboard(envOf(engine, res.state), 'pz')).toEqual([]);
    expect(prcState(envOf(engine, res.state)).aboard).toEqual({});
  });

  it('tows and unhooks a Gun (prc.tow / prc.unhook), marking limbered and moving the Gun with the vehicle (C10, D6.8)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      terrain: {
        uK5: { terrain: 'open' },
        uK4: { terrain: 'open' },
        uJ5: { terrain: 'open' },
        uL5: { terrain: 'open' },
      },
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uK5', tags: { vca: 0 } },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
        { id: 'gun1', def: 'ge.AT75L', side: 'ge', hex: 'uK5', tags: { emplaced: true } },
        { id: 'gun2', def: 'ge.AT75L', side: 'ge', hex: 'uK5' },
      ],
    });

    // Tank without towing capability cannot tow.
    expect(check(engine, state, { type: 'prc.tow', gun: 'gun1', vehicle: 'pz' })).toMatch(/towing capability.*C10\.1/);

    // Hook up gun1 to truck.
    const towRes = act(engine, state, { type: 'prc.tow', gun: 'gun1', vehicle: 'trk' });
    const towEv = towRes.events.find((e: GameEvent) => e.type === 'asl.prc.towed')?.payload as PrcTowedEvent;
    expect(towEv).toEqual({ gun: 'gun1', vehicle: 'trk' });
    expect(towRes.state.pieces['gun1']!.tags[LIMBERED_TAG]).toBe(true);
    expect(towRes.state.pieces['gun1']!.tags['emplaced']).toBeUndefined();
    expect(towedBy(envOf(engine, towRes.state), 'trk')).toBe('gun1');

    // Cannot tow a second Gun with the same vehicle.
    expect(check(engine, towRes.state, { type: 'prc.tow', gun: 'gun2', vehicle: 'trk' })).toMatch(/already towing.*C10\.1/);

    // Start the truck and move one hex; gun1 moves automatically with it.
    let s = passFirstFire(engine, act(engine, towRes.state, { type: 'vmove.start', vehicle: 'trk' }).state);
    // Cannot unhook while the truck is moving (not Stopped).
    expect(check(engine, s, { type: 'prc.unhook', gun: 'gun1' })).toMatch(/Stopped.*C10\.1/);

    const stepAction = engine.legalActions(s, 'ge').find((a) => a.type === 'move.step') as
      | { type: 'move.step'; to: string }
      | undefined;
    expect(stepAction).toBeDefined();
    s = passFirstFire(engine, act(engine, s, stepAction!).state);
    expect(s.pieces['trk']!.loc).toEqual({ kind: 'hex', hex: stepAction!.to });
    expect(s.pieces['gun1']!.loc).toEqual({ kind: 'hex', hex: stepAction!.to });

    // Stop the truck, then unhook gun1.
    s = passFirstFire(engine, act(engine, s, { type: 'vmove.stop' }).state);
    const unhookRes = act(engine, s, { type: 'prc.unhook', gun: 'gun1' });
    const unhookEv = unhookRes.events.find((e: GameEvent) => e.type === 'asl.prc.unhooked')?.payload as PrcUnhookedEvent;
    expect(unhookEv).toEqual({ gun: 'gun1', vehicle: 'trk' });
    expect(unhookRes.state.pieces['gun1']!.tags[LIMBERED_TAG]).toBeUndefined();
    expect(towedBy(envOf(engine, unhookRes.state), 'trk')).toBeNull();
  });

  it('refuses capacity overruns, non-stopped vehicles, broken/pinned/far units, and non-MPh actions (D6.2, D6.4, D6.5, C10.1)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [
        { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uK5' },
        { id: 'motionTrk', def: 'ge.truck', side: 'ge', hex: 'uK5', tags: { motion: true } },
        { id: 'wreckTrk', def: 'ge.truck', side: 'ge', hex: 'uK5', tags: { wreck: true } },
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'sq2', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'brkSq', def: 'ge.467', side: 'ge', hex: 'uK5', tags: { broken: true } },
        { id: 'pinSq', def: 'ge.467', side: 'ge', hex: 'uK5', tags: { pinned: true } },
        { id: 'farSq', def: 'ge.467', side: 'ge', hex: 'uK6' },
        { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uK5' },
      ],
    });

    // Non-stopped, wreck, broken, pinned, and different-hex refusals.
    expect(check(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'motionTrk', role: 'passenger' })).toMatch(/Stopped.*D6\.4/);
    expect(check(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'wreckTrk', role: 'passenger' })).toMatch(/wreck.*D6\.4/);
    expect(check(engine, state, { type: 'prc.load', unit: 'brkSq', vehicle: 'trk', role: 'passenger' })).toMatch(/broken.*D6\.4/);
    expect(check(engine, state, { type: 'prc.load', unit: 'pinSq', vehicle: 'trk', role: 'passenger' })).toMatch(/pinned.*D6\.4/);
    expect(check(engine, state, { type: 'prc.load', unit: 'farSq', vehicle: 'trk', role: 'passenger' })).toMatch(/same hex.*D6\.4/);
    expect(check(engine, state, { type: 'prc.tow', gun: 'gun', vehicle: 'motionTrk' })).toMatch(/Stopped.*C10\.1/);

    // Capacity check: 1st squad fills 10/10 PP on truck; 2nd squad refused.
    const r1 = act(engine, state, { type: 'prc.load', unit: 'sq1', vehicle: 'trk', role: 'passenger' });
    expect(check(engine, r1.state, { type: 'prc.load', unit: 'sq2', vehicle: 'trk', role: 'passenger' })).toMatch(/capacity.*D6\.1/);

    // Start moving the truck -> unload refused while non-stopped.
    const moving = passFirstFire(engine, act(engine, r1.state, { type: 'vmove.start', vehicle: 'trk' }).state);
    expect(check(engine, moving, { type: 'prc.unload', unit: 'sq1' })).toMatch(/Stopped.*D6\.5/);

    // Non-MPh phase (PFPh) refusals via exported helper functions.
    const pfph = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'PFPh',
      pieces: [
        { id: 'trk', def: 'ge.truck', side: 'ge', hex: 'uK5' },
        { id: 'sq1', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'gun', def: 'ge.AT75L', side: 'ge', hex: 'uK5' },
      ],
    });
    const pfphEnv = envOf(pfph.engine, pfph.state);
    expect(prcLoadIllegal(pfphEnv, 'sq1', 'trk', 'passenger', 'ge')).toMatch(/MPh.*D6\.4/);
    expect(prcUnloadIllegal(pfphEnv, 'sq1', 'ge')).toMatch(/MPh.*D6\.5/);
    expect(prcTowIllegal(pfphEnv, 'gun', 'trk', 'ge')).toMatch(/MPh.*C10\.1/);
    expect(prcUnhookIllegal(pfphEnv, 'gun', 'ge')).toMatch(/MPh.*C10\.1/);
  });
});
