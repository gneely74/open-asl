import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import {
  OBA_MODULE,
  aslCoreModules,
  moveState,
  obaSsrModule,
  piecesModule,
  sk1CoreModules,
  sk2CoreModules,
  sk3CoreModules,
  turnModule,
} from '@asl/rules';
import { makeEngine } from '../../../packages/rules/test/fixtures';
import {
  crestEntries,
  obaHudModules,
  obaMarkersAt,
  obaWheelEntries,
  tunnelEntries,
  wpGrenadeEntries,
} from '../src/game/chaptersBcEntries';
import { MOVE_GOES_ON } from '../src/game/movementEntries';

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules, obaSsrModule];

function checkOf(engine: Engine, state: GameState, side: string) {
  const d = engine.currentDecision(state);
  return (a: Record<string, unknown>) => {
    if (!d) return 'No active decision';
    return engine.validate(state, { ...a, side, decisionId: d.id } as Action);
  };
}

describe('Chapter A, B, and C UI helpers', () => {
  it('offers WP grenades for moving US Infantry and keeps move open in MOVE_GOES_ON', () => {
    expect(MOVE_GOES_ON.has('move.wp')).toBe(true);
    const { engine, state: s0 } = makeEngine({
      board: 'u',
      modules: ASL,
      startPhase: 'MPh',
      scenario: {
        firstSide: 'am',
        date: '10 July 1944',
        month: 7,
        sides: [
          { side: 'am', name: 'American', nationality: 'am', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
      },
      pieces: [
        { id: 'us1', def: 'am.747', side: 'am', hex: 'uF5' },
        { id: 'ge1', def: 'ge.467', side: 'ge', hex: 'uF7' },
      ],
    }) as { engine: Engine; state: GameState };

    const d0 = engine.currentDecision(s0)!;
    const s1 = engine.submit(s0, { type: 'move.start', units: ['us1'], side: 'am', decisionId: d0.id } as Action).state;
    const env = engine.env(s1);
    const ms = moveState(env);
    const grp = wpGrenadeEntries(env, ms, checkOf(engine, s1, 'am'));
    expect(grp).not.toBeNull();
    expect(grp!.label).toBe('WP Grenades…');
    expect(grp!.items.some((x) => x.label.includes('1 MF') && !x.disabled)).toBe(true);
    expect(grp!.items.some((x) => x.label.includes('2 MF') && !x.disabled)).toBe(true);
  });

  it('offers 6-direction Claim Crest in a gully and Drop Crest once in Crest', () => {
    const { engine, state: s0 } = makeEngine({
      board: 'u',
      modules: ASL,
      startPhase: 'MPh',
      terrain: {
        uF5: { terrain: 'gully' },
        uF6: { terrain: 'open' },
      },
      scenario: {
        firstSide: 'am',
        sides: [
          { side: 'am', name: 'American', nationality: 'am', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
      },
      pieces: [
        { id: 'us1', def: 'am.666', side: 'am', hex: 'uF5' },
        { id: 'ge1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
    }) as { engine: Engine; state: GameState };

    const d0 = engine.currentDecision(s0)!;
    const s1 = engine.submit(s0, { type: 'move.start', units: ['us1'], side: 'am', decisionId: d0.id } as Action).state;
    const claimOpts = crestEntries(engine.env(s1), 'uF5', ['us1'], checkOf(engine, s1, 'am'));
    expect(claimOpts).toHaveLength(1);
    expect('items' in claimOpts[0]!).toBe(true);
    if ('items' in claimOpts[0]!) {
      expect(claimOpts[0]!.items).toHaveLength(6);
      expect(claimOpts[0]!.items[0]!.disabled).toBe(false);
    }

    const d1 = engine.currentDecision(s1)!;
    const s2 = engine.submit(s1, { type: 'crest.claim', unit: 'us1', ca: 0, side: 'am', decisionId: d1.id } as Action).state;
    const dropOpts = crestEntries(engine.env(s2), 'uF5', ['us1'], checkOf(engine, s2, 'am'));
    expect(dropOpts).toHaveLength(1);
    expect('items' in dropOpts[0]!).toBe(false);
    expect(dropOpts[0]!.label).toContain('Drop Crest');
  });

  it('exposes OBA Contact -> Access -> Place AR -> HUD & hex markers with disabled reasons', () => {
    const { engine, state: s0 } = makeEngine({
      board: 'u',
      modules: ASL,
      startPhase: 'PFPh',
      dice: [2, 3, 1, 2],
      seed: 'oba-ui-test-black',
      terrain: {
        uF4: { terrain: 'open' },
        uF5: { terrain: 'open' },
        uF6: { terrain: 'open' },
      },
      scenario: {
        firstSide: 'am',
        sides: [
          { side: 'am', name: 'American', nationality: 'am', elr: 3 },
          { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
        ],
        ssr: [
          {
            module: OBA_MODULE,
            params: {
              modules: [
                {
                  id: 'us-105',
                  side: 'am',
                  caliber: 105,
                  fp: 20,
                  blackChits: 8,
                  redChits: 0,
                  radioType: 'radio',
                  smoke: true,
                  observerId: 'obs',
                },
              ],
            },
          },
        ],
      },
      pieces: [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'ge1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
    }) as { engine: Engine; state: GameState };

    // Before contact: HUD shows Radio Contact quick action, wheel on observer hex offers Radio Contact
    const hud0 = obaHudModules(engine.env(s0), 'am', 'PFPh', checkOf(engine, s0, 'am'));
    expect(hud0).toHaveLength(1);
    expect(hud0[0]!.statusText).toBe('No contact');
    expect(hud0[0]!.quickActions[0]!.label).toBe('Radio Contact');
    expect(hud0[0]!.quickActions[0]!.disabled).toBe(false);

    const wheel0 = obaWheelEntries(engine.env(s0), 'uF4', 'am', 'PFPh', checkOf(engine, s0, 'am'));
    expect(wheel0).toHaveLength(1);
    expect(wheel0[0]!.label).toContain('Radio Contact');

    // Contact -> Access -> Place AR
    const d0 = engine.currentDecision(s0)!;
    const s1 = engine.submit(s0, { type: 'oba.contact', moduleId: 'us-105', observer: 'obs', side: 'am', decisionId: d0.id } as Action).state;
    const d1 = engine.currentDecision(s1)!;
    const s2 = engine.submit(s1, { type: 'oba.access', moduleId: 'us-105', side: 'am', decisionId: d1.id } as Action).state;

    const wheelTarget = obaWheelEntries(engine.env(s2), 'uF6', 'am', 'PFPh', checkOf(engine, s2, 'am'));
    expect(wheelTarget).toHaveLength(1);
    expect('items' in wheelTarget[0]!).toBe(true);
    if ('items' in wheelTarget[0]!) {
      expect(wheelTarget[0]!.items.map((x) => x.label)).toEqual(
        expect.arrayContaining([expect.stringContaining('Place AR (HE'), expect.stringContaining('Place AR (Smoke')]),
      );
    }

    const d2 = engine.currentDecision(s2)!;
    const s3 = engine.submit(s2, { type: 'oba.placeAr', moduleId: 'us-105', hex: 'uF6', mission: 'HE', side: 'am', decisionId: d2.id } as Action).state;
    const marks = obaMarkersAt(engine.env(s3), 'uF6');
    expect(marks).toHaveLength(1);
    expect(marks[0]!.kind).toBe('SR');

    // Tunnel helper cleanly returns empty when no tunnels are recorded
    expect(tunnelEntries(engine.env(s3), 'uF4', 'am', ['obs'], 'APh', checkOf(engine, s3, 'am'))).toEqual([]);
  });
});
