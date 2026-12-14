import { describe, expect, it } from 'vitest';
import type { RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
  type Weather,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { isPinned } from '../../src/sk1/status';
import {
  AIR_SUPPORT_EXT,
  SIGHTING_TC_BASE,
  aaFireIllegal,
  aaFireOutcome,
  airAttackFpAndDrm,
  airAttackIllegal,
  airSupportState,
  aslAirSupportModule,
  isMistakenAttack,
  sightingTcDrm,
  type AirAaFireEvent,
  type AirAttackEvent,
  type AirSupportSsrParams,
} from '../../src/asl/airSupport';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const MAP: Record<string, HexTerrainSpec> = {
  uF3: { terrain: 'open' },
  uF4: { terrain: 'open' },
  uF5: { terrain: 'woods' },
  uF6: { terrain: 'building-wood', buildingId: 'u-B1' },
  uF7: { terrain: 'orchard' },
  uF8: { terrain: 'open' },
  uG4: { terrain: 'open' },
  uG5: { terrain: 'open' },
  uG6: { terrain: 'open' },
  uG7: { terrain: 'open' },
};

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules];

function makeAirGame(
  airParams: AirSupportSsrParams,
  pieces: PieceSpec[],
  opts: {
    startPhase?: string;
    dice?: number[];
    weather?: Partial<Weather>;
    firstSide?: string;
  } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: MAP,
    scenario: {
      firstSide: opts.firstSide ?? 'ge',
      date: '10 July 1944',
      month: 7,
      ...(opts.weather ? { weather: { sky: 'clear', ground: 'normal', wind: { from: 'W', force: 'calm' }, ...opts.weather } } : {}),
      sides: [
        { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        { side: 'am', name: 'American', nationality: 'am', elr: 3 },
      ],
      ssr: [
        {
          module: AIR_SUPPORT_EXT,
          params: airParams as unknown as Record<string, unknown>,
        },
      ],
    },
    modules: ASL,
    startPhase: opts.startPhase ?? 'DFPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

describe('Full ASL Air Support (ASLRB E7)', () => {
  it('computes Sighting TC DRMs (E7.3) and triggers Mistaken Attack + Recall on Original DR 12 (E7.31–E7.32)', () => {
    const { engine, state } = makeAirGame(
      {
        aircraft: [{ id: 'fb1', side: 'am', kind: 'fb', bombs: 0, year: 1944 }],
      },
      [
        { id: 'ge1', def: 'ge.467', side: 'ge', hex: 'uF4' },
        { id: 'am1', def: 'am.666', side: 'am', hex: 'uF4' },
      ],
      // Sighting TC = 6+6 (12 -> Mistaken Attack + Recall), Attack DR = 5+5 (10 -> no effect on friendly)
      { startPhase: 'DFPh', dice: [6, 6, 5, 5] },
    );

    const env = engine.env(state);
    // Open ground: unconcealed stationary = -1; unconcealed moving = -2; concealed stationary = +2
    expect(sightingTcDrm(env, 'uF4', false, false)).toBe(-1);
    expect(sightingTcDrm(env, 'uF4', false, true)).toBe(-2);
    expect(sightingTcDrm(env, 'uF4', true, false)).toBe(2);
    // Cover terrain (woods, building, orchard): +1 cover, +2 concealed = +3
    expect(sightingTcDrm(env, 'uF5', false, false)).toBe(1);
    expect(sightingTcDrm(env, 'uF6', true, false)).toBe(3);
    expect(sightingTcDrm(env, 'uF7', false, true)).toBe(0);

    // Overcast adds +1 DRM
    const overcastGame = makeAirGame(
      { aircraft: [{ id: 'fb1', side: 'am', kind: 'fb', bombs: 0 }] },
      [],
      { startPhase: 'DFPh', weather: { sky: 'overcast' } },
    );
    expect(sightingTcDrm(overcastGame.engine.env(overcastGame.state), 'uF4', false, false)).toBe(0);
    expect(sightingTcDrm(overcastGame.engine.env(overcastGame.state), 'uF5', true, false)).toBe(4);

    // Mistaken Attack helper
    expect(SIGHTING_TC_BASE).toBe(7);
    expect(isMistakenAttack(11, true)).toBe(false);
    expect(isMistakenAttack(12, false)).toBe(true);
    expect(isMistakenAttack(12, true)).toBe(true);

    // Execute air.attack with Original 12 Sighting TC -> Mistaken Attack + Recall
    const res = act(engine, state, {
      type: 'air.attack',
      aircraftId: 'fb1',
      targetHex: 'uF4',
      attackKind: 'point',
    });
    const ev = res.events.find((e) => e.type === 'asl.air.attacked')?.payload as AirAttackEvent | undefined;
    expect(ev).toBeDefined();
    expect(ev?.sightingTotal).toBe(12);
    expect(ev?.mistakenAttack).toBe(true);
    expect(ev?.recalledBySighting).toBe(true);
    expect(ev?.sightingPassed).toBe(false);

    const st = engine.env(res.state).query('air.state', {}, airSupportState(engine.env(res.state)));
    expect(st.aircraft['fb1']?.recalled).toBe(true);
  });

  it('resolves Point Attack vs 4-hex Strafing Run profiles and hex grains (E7.401–E7.402)', () => {
    const fbPoint = airAttackFpAndDrm('fb', 'point', false);
    expect(fbPoint.fp).toBe(12);
    expect(fbPoint.maxHexes).toBe(1);
    expect(fbPoint.attacksOnTarget).toBe(2);
    expect(fbPoint.thRange).toBe('0-6');

    const fbStrafe = airAttackFpAndDrm('fb', 'strafing', false);
    expect(fbStrafe.fp).toBe(12);
    expect(fbStrafe.maxHexes).toBe(4);
    expect(fbStrafe.attacksOnTarget).toBe(1);
    expect(fbStrafe.thRange).toBe('7-12');

    // Run a 4-hex Strafing Run south along column F (uF4 -> uF5 -> uF6 -> uF7)
    const { engine, state } = makeAirGame(
      {
        aircraft: [{ id: 'fbStrafe', side: 'am', kind: 'fb', bombs: 0 }],
      },
      [
        { id: 'ge1', def: 'ge.467', side: 'ge', hex: 'uF4' },
        { id: 'ge2', def: 'ge.467', side: 'ge', hex: 'uF5' },
      ],
      // Sighting TC = 2+2 (4 <= 7 -> pass), Attack DR = 5+5 (10 -> no MC/KIA rolls needed)
      { startPhase: 'DFPh', dice: [2, 2, 5, 5] },
    );

    // hexGrainDir = 4 is South on board u (uF4 -> uF5 -> uF6 -> uF7)
    const res = act(engine, state, {
      type: 'air.attack',
      aircraftId: 'fbStrafe',
      targetHex: 'uF4',
      attackKind: 'strafing',
      hexGrainDir: 4,
    });
    const ev = res.events.find((e) => e.type === 'asl.air.attacked')?.payload as AirAttackEvent | undefined;
    expect(ev).toBeDefined();
    expect(ev?.sightingPassed).toBe(true);
    expect(ev?.fp).toBe(12);
    expect(ev?.attackHexes.length).toBe(4);
    expect(ev?.attackHexes[0]).toBe('uF4');
    expect(ev?.bombExpended).toBe(false);
  });

  it('expends bomb load on FB Bombing Run and prevents subsequent bomb drops (E7.42)', () => {
    const fbBombProfile = airAttackFpAndDrm('fbBomb', 'bomb', true);
    expect(fbBombProfile.fp).toBe(24);
    expect(fbBombProfile.tk).toBe(20);
    expect(fbBombProfile.usesBomb).toBe(true);
    expect(airAttackFpAndDrm('fbBomb', 'bomb', false).fp).toBe(0);

    const { engine, state } = makeAirGame(
      {
        aircraft: [{ id: 'fbB', side: 'am', kind: 'fbBomb', bombs: 1 }],
      },
      [{ id: 'ge1', def: 'ge.467', side: 'ge', hex: 'uF4' }],
      // Sighting TC = 2+3 (5 <= 7 -> pass), Bomb IFT DR = 6+6 (12 -> no effect)
      { startPhase: 'DFPh', dice: [2, 3, 6, 6] },
    );

    expect(airSupportState(engine.env(state)).aircraft['fbB']?.bombs).toBe(1);

    const res = act(engine, state, {
      type: 'air.attack',
      aircraftId: 'fbB',
      targetHex: 'uF4',
      attackKind: 'bomb',
    });
    const ev = res.events.find((e) => e.type === 'asl.air.attacked')?.payload as AirAttackEvent | undefined;
    expect(ev?.sightingPassed).toBe(true);
    expect(ev?.bombExpended).toBe(true);
    expect(ev?.fp).toBe(24);

    // Bomb count is now 0
    expect(airSupportState(engine.env(res.state)).aircraft['fbB']?.bombs).toBe(0);
    // Attempting another bomb attack (even ignoring turn stamp) is illegal
    const nextState = {
      ...res.state,
      ext: {
        ...res.state.ext,
        [AIR_SUPPORT_EXT]: {
          ...airSupportState(engine.env(res.state)),
          aircraft: {
            fbB: {
              ...airSupportState(engine.env(res.state)).aircraft['fbB']!,
              attackedTurnStamp: undefined,
            },
          },
        },
      },
    };
    expect(airAttackIllegal(engine.env(nextState), 'fbB', 'uF4', 'bomb', 'am')).toContain('no bombs');
  });

  it('resolves Stuka Point Attack siren auto-pin and Stuka dive-bombing (E7.403)', () => {
    const stukaPoint = airAttackFpAndDrm('stuka', 'point', true);
    expect(stukaPoint.fp).toBe(4);
    expect(stukaPoint.stukaPin).toBe(true);
    expect(stukaPoint.thRange).toBe('0-6');

    const stukaBomb = airAttackFpAndDrm('stuka', 'bomb', true);
    expect(stukaBomb.fp).toBe(36);
    expect(stukaBomb.tk).toBe(26);
    expect(stukaBomb.stukaPin).toBe(true);
    expect(stukaBomb.usesBomb).toBe(true);

    const { engine, state } = makeAirGame(
      {
        aircraft: [
          { id: 'ju87a', side: 'ge', kind: 'stuka', bombs: 1 },
          { id: 'ju87b', side: 'ge', kind: 'stuka', bombs: 1 },
        ],
      },
      [
        { id: 'am1', def: 'am.666', side: 'am', hex: 'uF4' },
        { id: 'am2', def: 'am.666', side: 'am', hex: 'uF5' },
      ],
      // First side is 'am', so 'ge' is DEFENDER in DFPh.
      // ju87a Point Attack (4 FP): Sighting TC 2+2 (pass), MG DR 6+5=11 (no IFT effect, but siren auto-pins!)
      // ju87b Bomb Attack (36 FP): Sighting TC 2+2 (pass), Bomb DR 6+6=12 (expends bomb load)
      { firstSide: 'am', startPhase: 'DFPh', dice: [2, 2, 6, 5, 2, 2, 6, 6] },
    );

    expect(isPinned(state.pieces['am1']!)).toBe(false);

    const resPoint = act(engine, state, {
      type: 'air.attack',
      aircraftId: 'ju87a',
      targetHex: 'uF4',
      attackKind: 'point',
    });
    const evPoint = resPoint.events.find((e) => e.type === 'asl.air.attacked')?.payload as AirAttackEvent | undefined;
    expect(evPoint?.sightingPassed).toBe(true);
    expect(evPoint?.stukaPin).toBe(true);
    expect(evPoint?.bombExpended).toBe(false);
    expect(evPoint?.fp).toBe(4);
    // Unbroken American squad in targetHex was automatically Pinned by the Stuka siren (E7.403)
    expect(isPinned(resPoint.state.pieces['am1']!)).toBe(true);

    const resBomb = act(engine, resPoint.state, {
      type: 'air.attack',
      aircraftId: 'ju87b',
      targetHex: 'uF5',
      attackKind: 'bomb',
    });
    const evBomb = resBomb.events.find((e) => e.type === 'asl.air.attacked')?.payload as AirAttackEvent | undefined;
    expect(evBomb?.sightingPassed).toBe(true);
    expect(evBomb?.stukaPin).toBe(true);
    expect(evBomb?.bombExpended).toBe(true);
    expect(evBomb?.fp).toBe(36);
    expect(airSupportState(engine.env(resBomb.state)).aircraft['ju87b']?.bombs).toBe(0);
  });

  it('resolves Light AA Fire Recall (PTC/MC) and Shot Down (KIA/K) outcomes (E7.5)', () => {
    // Pure outcome helper checks (8 FP column: <=5 shotDown, 6..9 recalled, 10+ noEffect)
    expect(aaFireOutcome(5, 8)).toBe('shotDown');
    expect(aaFireOutcome(7, 8)).toBe('recalled');
    expect(aaFireOutcome(10, 8)).toBe('noEffect');
    expect(aaFireOutcome(3, 4)).toBe('shotDown');
    expect(aaFireOutcome(6, 4)).toBe('recalled');
    expect(aaFireOutcome(8, 4)).toBe('noEffect');

    // Live Light AA fire in MPh: German ATTACKER fires PSW 234/1 (20L AA MA, IFE 6) at American FB -> Recall
    // and fires 40mm AA Gun (IFE 8, manned by crew) at second American FB -> Shot Down
    const { engine, state } = makeAirGame(
      {
        aircraft: [
          { id: 'fb1', side: 'am', kind: 'fb', bombs: 0 },
          { id: 'fb2', side: 'am', kind: 'fbBomb', bombs: 1 },
        ],
      },
      [
        { id: 'aaVeh', def: 'ge.psw2341', side: 'ge', hex: 'uF4' },
        { id: 'aaGun', def: 'br.AA40L', side: 'ge', hex: 'uG4' },
        { id: 'crew1', def: 'ge.228c', side: 'ge', hex: 'uG4' },
      ],
      // Shot 1 (IFE 6): DR 3+4 = 7 -> recalled; Shot 2 (IFE 8): DR 1+2 = 3 -> shotDown
      { firstSide: 'ge', startPhase: 'MPh', dice: [3, 4, 1, 2] },
    );

    const res1 = act(engine, state, {
      type: 'air.aaFire',
      firer: 'aaVeh',
      aircraftId: 'fb1',
    });
    const ev1 = res1.events.find((e) => e.type === 'asl.air.aaFired')?.payload as AirAaFireEvent | undefined;
    expect(ev1?.fp).toBe(6);
    expect(ev1?.finalDr).toBe(7);
    expect(ev1?.outcome).toBe('recalled');
    expect(ev1?.recalled).toBe(true);
    expect(ev1?.shotDown).toBe(false);
    expect(airSupportState(engine.env(res1.state)).aircraft['fb1']?.recalled).toBe(true);

    const res2 = act(engine, res1.state, {
      type: 'air.aaFire',
      firer: 'aaGun',
      aircraftId: 'fb2',
    });
    const ev2 = res2.events.find((e) => e.type === 'asl.air.aaFired')?.payload as AirAaFireEvent | undefined;
    expect(ev2?.fp).toBe(8);
    expect(ev2?.finalDr).toBe(3);
    expect(ev2?.outcome).toBe('shotDown');
    expect(ev2?.shotDown).toBe(true);
    expect(airSupportState(engine.env(res2.state)).aircraft['fb2']?.shotDown).toBe(true);
  });

  it('refuses illegal air attacks and illegal Light AA fire attempts (E7.2–E7.5)', () => {
    const { engine, state } = makeAirGame(
      {
        aircraft: [
          { id: 'fbNoBomb', side: 'am', kind: 'fb', bombs: 0 },
          { id: 'fbRecalled', side: 'am', kind: 'fb', bombs: 0, recalled: true },
          { id: 'fbDown', side: 'am', kind: 'fbBomb', bombs: 1, shotDown: true },
        ],
      },
      [
        { id: 'geSq', def: 'ge.467', side: 'ge', hex: 'uF4' },
        { id: 'aaVeh', def: 'ge.psw2341', side: 'ge', hex: 'uG4' },
      ],
      { firstSide: 'ge', startPhase: 'DFPh' },
    );

    const env = engine.env(state);
    // Air attack illegalities
    expect(airAttackIllegal(env, 'fbNoBomb', 'uF4', 'bomb', 'am')).toContain('no bombs');
    expect(airAttackIllegal(env, 'fbRecalled', 'uF4', 'point', 'am')).toContain('Recalled');
    expect(airAttackIllegal(env, 'fbDown', 'uF4', 'point', 'am')).toContain('shot down');
    expect(airAttackIllegal(env, 'fbNoBomb', 'uF4', 'point', 'ge')).toContain('opponent MPh');
    expect(airAttackIllegal(env, 'missingAc', 'uF4', 'point', 'am')).toContain('Unknown aircraft');

    // AA fire illegalities
    expect(aaFireIllegal(env, 'geSq', 'fbNoBomb', 'ge')).toContain('not a Light AA-capable');
    expect(aaFireIllegal(env, 'aaVeh', 'fbRecalled', 'ge')).toContain('Recalled');
    expect(aaFireIllegal(env, 'aaVeh', 'fbDown', 'ge')).toContain('shot down');
    expect(aaFireIllegal(env, 'aaVeh', 'fbNoBomb', 'am')).toContain('friendly aircraft');

    // Wrong phase (PFPh) blocks both air.attack and air.aaFire
    const pfphGame = makeAirGame(
      { aircraft: [{ id: 'fb1', side: 'am', kind: 'fb', bombs: 0 }] },
      [{ id: 'aaVeh', def: 'ge.psw2341', side: 'ge', hex: 'uG4' }],
      { firstSide: 'ge', startPhase: 'PFPh' },
    );
    const pfphEnv = pfphGame.engine.env(pfphGame.state);
    expect(airAttackIllegal(pfphEnv, 'fb1', 'uF4', 'point', 'am')).toContain('MPh or friendly DFPh');
    expect(aaFireIllegal(pfphEnv, 'aaVeh', 'fb1', 'ge')).toContain('MPh or DFPh');
  });
});
