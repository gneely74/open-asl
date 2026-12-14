import { describe, expect, it } from 'vitest';
import type { Engine, GameState, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, statics, turnModule, type FireAttackCtx, type HexTerrainSpec } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import {
  CLOAKED_TAG,
  GUNFLASH_TAG,
  NIGHT_EXT,
  NO_MOVE_TAG,
  aslNightModule,
  cloakingMfBonus,
  freedomOfMovementActive,
  hasGunflash,
  hasNoMove,
  isCloaked,
  isIlluminated,
  isNightScenario,
  nightCloakIllegal,
  nightDecloakIllegal,
  nightLosAllowed,
  nightLvDrm,
  nightState,
  nvrOf,
  starshellIllegal,
  strayCheckNeeded,
  strayDirectionFromDr,
  type NightState,
} from '../../src/asl/night';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

const DEFAULT_PIECES: PieceSpec[] = [
  { id: 'gL', def: 'ge.L91', side: 'ge', hex: 'uK4' },
  { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK5' },
  { id: 'rL', def: 'ru.L92', side: 'ru', hex: 'uP5' },
  { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uP6', tags: { [NO_MOVE_TAG]: true } },
];

function nightGame(
  opts: {
    nvr?: number;
    night?: boolean;
    dice?: number[];
    startPhase?: string;
    pieces?: PieceSpec[];
    terrain?: Record<string, HexTerrainSpec>;
    hexMarkers?: Record<string, Record<string, unknown>>;
    extraSsrParams?: Record<string, unknown>;
  } = {},
) {
  const isNight = opts.night ?? true;
  return makeEngine({
    board: 'u',
    terrain: opts.terrain ?? {},
    scenario: {
      firstSide: 'ge',
      sides: [
        { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
      ],
      ec: 'moderate',
      month: 8,
      turns: 6,
      ssr: isNight
        ? [{ module: 'night', params: { nvr: opts.nvr ?? 3, attacker: 'ge', defender: 'ru', ...opts.extraSsrParams } }]
        : [],
    },
    modules: ASL,
    pieces: opts.pieces ?? DEFAULT_PIECES,
    ...(opts.dice ? { dice: opts.dice } : {}),
    ...(opts.startPhase ? { startPhase: opts.startPhase } : {}),
    ...(opts.hexMarkers ? { hexMarkers: opts.hexMarkers } : {}),
  });
}

function until(engine: Engine, state: GameState, phase: string, opts: { turn?: number; attacker?: string } = {}): GameState {
  let s = state;
  for (let guard = 0; guard < 300; guard++) {
    if (s.result) throw new Error(`game over before ${phase}`);
    if (
      s.phase === phase &&
      (opts.turn === undefined || s.turn === opts.turn) &&
      (opts.attacker === undefined || s.attacker === opts.attacker)
    ) {
      return s;
    }
    const d = engine.currentDecision(s)!;
    const legal = engine.legalActions(s, d.owner);
    const pick =
      ['defPass', 'blaze.stay', 'rout.stay', 'endPhase'].map((t) => legal.find((a) => a.type === t)).find(Boolean) ??
      legal.find((a) => /(pass|done|skip|decline|stay|end)/i.test(a.type));
    if (!pick) throw new Error(`cannot pass ${d.kind} in ${s.phase}`);
    s = engine.submit(s, pick).state;
  }
  throw new Error(`never reached ${phase}`);
}

describe('ASL Night Rules (ASLRB E1)', () => {
  it('initializes Night state, Base NVR (0–6), and night queries', () => {
    const { engine, state } = nightGame({ nvr: 3 });
    const env = engine.env(state);
    expect(isNightScenario(env)).toBe(true);
    expect(nvrOf(env)).toBe(3);
    expect(env.query('night.nvr', {}, 0)).toBe(3);
    expect(env.query('night.state', {}, nightState(env)).active).toBe(true);

    // Clamps NVR > 6 down to 6
    const high = nightGame({ nvr: 9 });
    expect(nvrOf(high.engine.env(high.state))).toBe(6);

    // Non-night scenario
    const day = nightGame({ night: false });
    expect(isNightScenario(day.engine.env(day.state))).toBe(false);
    expect(nvrOf(day.engine.env(day.state))).toBe(0);
    expect(nightLosAllowed(day.engine.env(day.state), 'uK4', 'uP6')).toBe(true);
  });

  it('enforces NVR for Night LOS while allowing Illuminated targets and Gunflashes beyond NVR (E1.1, E1.8, E1.9)', () => {
    const { engine, state } = nightGame({
      nvr: 2,
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uK4' },
        { id: 'rNear', def: 'ru.447', side: 'ru', hex: 'uM4' },
        { id: 'rFar', def: 'ru.447', side: 'ru', hex: 'uP4' },
        { id: 'rFlash', def: 'ru.447', side: 'ru', hex: 'uP6', tags: { [GUNFLASH_TAG]: true } },
      ],
    });
    const env = engine.env(state);
    const map = statics(env).map;
    expect(map.distance('uK4', 'uM4')).toBeLessThanOrEqual(2);
    expect(map.distance('uK4', 'uP4')).toBeGreaterThan(2);

    // Within NVR -> allowed; beyond NVR -> blocked
    expect(nightLosAllowed(env, 'uK4', 'uM4')).toBe(true);
    expect(nightLosAllowed(env, 'uK4', 'uP4')).toBe(false);

    // Gunflash beyond NVR -> allowed
    expect(hasGunflash(state.pieces['rFlash']!)).toBe(true);
    expect(hasGunflash(state.pieces['rFar']!)).toBe(false);
    expect(nightLosAllowed(env, 'uK4', 'uP6')).toBe(true);

    // Illuminated beyond NVR -> allowed
    const litState: GameState = {
      ...state,
      ext: {
        ...state.ext,
        [NIGHT_EXT]: {
          ...nightState(env),
          illuminations: [{ hex: 'uP4', radius: 3, kind: 'starshell', side: 'ge' }],
        } satisfies NightState,
      },
    };
    expect(isIlluminated(engine.env(litState), 'uP4')).toBe(true);
    expect(nightLosAllowed(engine.env(litState), 'uK4', 'uP4')).toBe(true);
  });

  it('applies +1 Night LV DRM to non-illuminated targets and removes it when illuminated (E1.7)', () => {
    const { engine, state } = nightGame({ nvr: 4, startPhase: 'PFPh' });
    const env = engine.env(state);

    expect(nightLvDrm(env, 'uP6')).toBe(1);

    const attack: FireAttackCtx = {
      mode: 'prep',
      side: 'ge',
      target: 'uP6',
      parts: [{ piece: 'g1', firer: 'g1', kind: 'inherent', hex: 'uK5', range: 5, dist: 5 }],
      targets: ['r1'],
      hindrance: 0,
    };
    const darkExplanation = env.explain('fire.drm', { attack }, 0);
    expect(darkExplanation.trace.some((s) => s.id === 'asl.night.lv' && !s.suppressedBy)).toBe(true);

    // Illuminate uP6 via Starshell
    const litState: GameState = {
      ...state,
      ext: {
        ...state.ext,
        [NIGHT_EXT]: {
          ...nightState(env),
          illuminations: [{ hex: 'uP6', radius: 3, kind: 'starshell', side: 'ge' }],
        } satisfies NightState,
      },
    };
    const litEnv = engine.env(litState);
    expect(nightLvDrm(litEnv, 'uP6')).toBe(0);
    const litExplanation = litEnv.explain('fire.drm', { attack }, 0);
    expect(litExplanation.trace.some((s) => s.id === 'asl.night.lv' && !s.suppressedBy)).toBe(false);
    expect(darkExplanation.value).toBe(litExplanation.value + 1);
  });

  it('resolves Starshell usage dr, nationality +1 drm, and 3-hex illumination radius (E1.92–E1.923)', () => {
    // German leader (threshold ≤ 4, drm 0): dr 3 succeeds and illuminates 3-hex radius
    const { engine, state } = nightGame({ nvr: 2, startPhase: 'PFPh', dice: [3] });
    const res = act(engine, state, { type: 'night.starshell', unit: 'gL', hex: 'uN4' });
    const ev = res.events.find((e) => e.type === 'asl.night.starshell');
    expect(ev).toBeDefined();
    expect(ev!.payload).toMatchObject({ unit: 'gL', targetHex: 'uN4', finalHex: 'uN4', usageDr: 3, success: true, radius: 3 });

    const env = engine.env(res.state);
    expect(isIlluminated(env, 'uN4')).toBe(true);
    expect(env.query('night.illuminated', { hex: 'uN4' }, false)).toBe(true);
    expect(isIlluminated(env, 'uQ4')).toBe(true); // dist 3 from uN4
    expect(isIlluminated(env, 'uR4')).toBe(false); // dist 4 from uN4

    // One Starshell attempt per hex per phase
    expect(starshellIllegal(env, 'gL', 'uN4', 'ge')).toMatch(/already been made/);

    // Russian leader (+1 drm): dr 4 -> 4 + 1 = 5 > 4 fails in DFPh
    const ruGame = nightGame({ nvr: 2, startPhase: 'DFPh', dice: [4] });
    const ruRes = act(ruGame.engine, ruGame.state, { type: 'night.starshell', unit: 'rL', hex: 'uN5' });
    const ruEv = ruRes.events.find((e) => e.type === 'asl.night.starshell');
    expect(ruEv!.payload).toMatchObject({ unit: 'rL', usageDr: 4, usageDrm: 1, success: false, finalHex: null });
    expect(isIlluminated(ruGame.engine.env(ruRes.state), 'uN5')).toBe(false);
  });

  it('handles Cloaking and Decloaking actions with +1 MF bonus for Attacker Infantry only (E1.4–E1.41)', () => {
    const { engine, state } = nightGame({ nvr: 3, startPhase: 'MPh' });
    const baseEnv = engine.env(state);

    // Base squad MF is 4
    expect(isCloaked(state.pieces['g1']!)).toBe(false);
    expect(cloakingMfBonus(baseEnv, state.pieces['g1']!)).toBe(0);
    expect(baseEnv.query('unit.mf', { unit: 'g1', stack: ['g1'], doubleTime: false }, 0)).toBe(4);

    // Scenario Defender cannot cloak
    expect(nightCloakIllegal(baseEnv, 'r1', 'ru')).toMatch(/Scenario Attacker/);
    expect(nightDecloakIllegal(baseEnv, 'g1', 'ge')).toMatch(/not Cloaked/);

    // Attacker Infantry cloaks -> +1 MF (5 MF total)
    const cloaked = act(engine, state, { type: 'night.cloak', unit: 'g1' });
    expect(cloaked.events.some((e) => e.type === 'asl.night.cloaked')).toBe(true);
    expect(cloaked.state.pieces['g1']!.tags[CLOAKED_TAG]).toBe(true);
    const cloakedEnv = engine.env(cloaked.state);
    expect(isCloaked(cloaked.state.pieces['g1']!)).toBe(true);
    expect(cloakingMfBonus(cloakedEnv, cloaked.state.pieces['g1']!)).toBe(1);
    expect(cloakedEnv.query('unit.mf', { unit: 'g1', stack: ['g1'], doubleTime: false }, 0)).toBe(5);

    // Decloak restores base 4 MF
    const decloaked = act(engine, cloaked.state, { type: 'night.decloak', unit: 'g1' });
    expect(decloaked.events.some((e) => e.type === 'asl.night.decloaked')).toBe(true);
    expect(isCloaked(decloaked.state.pieces['g1']!)).toBe(false);
    expect(engine.env(decloaked.state).query('unit.mf', { unit: 'g1', stack: ['g1'], doubleTime: false }, 0)).toBe(4);
  });

  it('tracks No Move counters and Freedom of Movement for the Scenario Defender (E1.21)', () => {
    const { engine, state } = nightGame({ nvr: 3 });
    const env = engine.env(state);

    expect(hasNoMove(state.pieces['r1']!)).toBe(true);
    expect(hasNoMove(state.pieces['g1']!)).toBe(false);
    expect(freedomOfMovementActive(env, 'ge')).toBe(true);
    expect(freedomOfMovementActive(env, 'ru')).toBe(false);

    const freedState: GameState = {
      ...state,
      ext: {
        ...state.ext,
        [NIGHT_EXT]: {
          ...nightState(env),
          freedomOfMovement: { ge: true, ru: true },
        } satisfies NightState,
      },
    };
    expect(freedomOfMovementActive(engine.env(freedState), 'ru')).toBe(true);
  });

  it('determines Straying checks and Random Direction from dr (E1.53–E1.531)', () => {
    const { engine, state } = nightGame({
      nvr: 3,
      terrain: {
        uL5: { terrain: 'open' },
        uL6: { terrain: 'open', features: ['road'] },
      },
      pieces: [
        { id: 'gSolo', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'gLed', def: 'ge.467', side: 'ge', hex: 'uK4' },
        { id: 'gL', def: 'ge.L91', side: 'ge', hex: 'uK4' },
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'uP6' },
      ],
    });
    const env = engine.env(state);

    // Lone squad moving into non-road, non-illuminated hex -> stray check needed
    expect(strayCheckNeeded(env, 'gSolo', 'uL5')).toBe(true);
    // Moving into a road hex -> exempt
    expect(strayCheckNeeded(env, 'gSolo', 'uL6')).toBe(false);
    // Stacked with Good Order friendly leader -> exempt
    expect(strayCheckNeeded(env, 'gLed', 'uL5')).toBe(false);
    // Moving into an illuminated hex -> exempt
    const litState: GameState = {
      ...state,
      ext: {
        ...state.ext,
        [NIGHT_EXT]: {
          ...nightState(env),
          illuminations: [{ hex: 'uL5', radius: 3, kind: 'starshell', side: 'ge' }],
        } satisfies NightState,
      },
    };
    expect(strayCheckNeeded(engine.env(litState), 'gSolo', 'uL5')).toBe(false);

    // Random Direction dr 1–6 maps to 6 distinct valid hexside directions (0–5)
    const dirs = [1, 2, 3, 4, 5, 6].map(strayDirectionFromDr);
    expect(new Set(dirs).size).toBe(6);
    for (const d of dirs) {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(5);
    }
  });

  it('clears Starshell illumination at the end of the CCPh (E1.923)', () => {
    const { engine, state } = nightGame({ nvr: 2, startPhase: 'PFPh', dice: [1, 3, 4, 3, 4, 3, 4] });
    const lit = act(engine, state, { type: 'night.starshell', unit: 'gL', hex: 'uN4' }).state;
    expect(isIlluminated(engine.env(lit), 'uN4')).toBe(true);

    // Advance past CCPh into the Russian PFPh of Turn 1
    const nextTurn = until(engine, lit, 'PFPh', { turn: 1, attacker: 'ru' });
    expect(isIlluminated(engine.env(nextTurn), 'uN4')).toBe(false);
  });
});
