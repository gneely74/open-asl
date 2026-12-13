import { describe, expect, it } from 'vitest';
import type { Engine, GameEvent, GameState, QueryEnv, RuleModule } from '@asl/engine';
import { aslCoreModules, piecesModule, turnModule, type CounterDef, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import {
  ABANDONED_TAG,
  CREW_SURVIVAL_EXT,
  abandonIllegal,
  crewDefFor,
  crewSurvivalNumber,
  isAbandoned,
  recrewIllegal,
  scuttleIllegal,
  type CrewSurvivalRollEvent,
  type VehicleAbandonedEvent,
  type VehicleRecrewedEvent,
  type VehicleScuttledEvent,
} from '../../src/asl/crewSurvival';
import { TABLES, act, makeEngine, type PieceSpec } from '../fixtures';

const ASL: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  ...aslCoreModules,
];

const VEHICULAR_CREWS: Record<string, CounterDef> = {
  'ge.127c': { id: 'ge.127c', nationality: 'ge', kind: 'crew', quality: 'E', fp: 1, range: 2, morale: 7, brokenMorale: 7, selfRally: true, assaultFire: false, elrExempt: true },
  'ru.127c': { id: 'ru.127c', nationality: 'ru', kind: 'crew', quality: 'E', fp: 1, range: 2, morale: 7, brokenMorale: 7, selfRally: true, assaultFire: false, elrExempt: true },
  'am.126c': { id: 'am.126c', nationality: 'am', kind: 'crew', quality: 'E', fp: 1, range: 2, morale: 6, brokenMorale: 6, selfRally: true, assaultFire: false, elrExempt: true },
};

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const GE_RU: Partial<ScenarioDef> = {
  firstSide: 'ge',
  sides: [
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
  ],
};

// MG To Kill override so an LMG can deterministically kill or burn a PzKpfw IVF2 (front hull AF 6 -> Final TK 5).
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

describe('Full ASL Crew Survival (D5.6), Abandonment (D5.4), Re-crewing (D5.42), and Scuttling (D5.43)', () => {
  it('crewDefFor resolves vehicular crew counters (<nat>.127c / <nat>.126c) and falls back to any crew of that nationality', () => {
    const withVeh = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'MPh',
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
        { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'uK8' },
      ],
    });
    const env1 = envOf(withVeh.engine, withVeh.state);
    expect(crewDefFor(env1, 'pz')).toBe('ge.127c');
    expect(crewDefFor(env1, 't34')).toBe('ru.127c');

    // Without ge.127c in counters, falls back to fixture's ge.228c.
    const fallback = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      startPhase: 'MPh',
      pieces: [{ id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' }],
    });
    const env2 = envOf(fallback.engine, fallback.state);
    expect(crewDefFor(env2, 'pz')).toBe('ge.228c');
  });

  it('Crew Survival roll passing when AFV becomes a wreck spawns an unbroken vehicular crew in the same hex (D5.6)', () => {
    // TH 2+3=5 (hit); TK 1+2=3 (< Final TK 5, > 2.5 -> plain wreck, not burning); CS roll 2+3=5 <= CS 5 -> survives!
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      tables: MG_TK_TABLES,
      startPhase: 'PFPh',
      dice: [2, 3, 1, 2, 2, 3],
      pieces: [
        { id: 'q', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'm', def: 'ru.LMG', side: 'ru', heldBy: 'q' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK8', tags: { vca: 0, ca: 0 } },
      ],
    });

    const res = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uK8', targetType: 'VTT' } });
    expect(res.state.pieces['pz']!.tags['wreck']).toBe(true);
    expect(res.state.pieces['pz']!.tags['burning']).toBeUndefined();

    const csEv = res.events.find((e: GameEvent) => e.type === 'asl.crewSurvival.roll')?.payload as CrewSurvivalRollEvent;
    expect(csEv).toBeDefined();
    expect(csEv).toMatchObject({ vehicle: 'pz', dr: [2, 3], drm: 0, final: 5, cs: 5, survived: true });
    expect(csEv.crewId).toBeDefined();

    const crew = res.state.pieces[csEv.crewId!]!;
    expect(crew).toBeDefined();
    expect(crew.defId).toBe('ge.127c');
    expect(crew.side).toBe('ge');
    expect(crew.loc).toEqual({ kind: 'hex', hex: 'uK8' });
    expect(crew.tags['broken']).toBeUndefined();
    expect((res.state.ext[CREW_SURVIVAL_EXT] as { rolled: string[] }).rolled).toContain('pz');
  });

  it('Crew Survival roll failing spawns no crew counter (D5.6)', () => {
    // TH 2+3=5 (hit); TK 1+2=3 (plain wreck); CS roll 3+3=6 > CS 5 -> fails!
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      tables: MG_TK_TABLES,
      startPhase: 'PFPh',
      dice: [2, 3, 1, 2, 3, 3],
      pieces: [
        { id: 'q', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'm', def: 'ru.LMG', side: 'ru', heldBy: 'q' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK8', tags: { vca: 0, ca: 0 } },
      ],
    });

    const res = act(engine, state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uK8', targetType: 'VTT' } });
    expect(res.state.pieces['pz']!.tags['wreck']).toBe(true);

    const csEv = res.events.find((e: GameEvent) => e.type === 'asl.crewSurvival.roll')?.payload as CrewSurvivalRollEvent;
    expect(csEv).toMatchObject({ vehicle: 'pz', dr: [3, 3], drm: 0, final: 6, cs: 5, survived: false });
    expect(csEv.crewId).toBeUndefined();

    const crews = Object.values(res.state.pieces).filter((p) => p.defId === 'ge.127c');
    expect(crews).toHaveLength(0);
  });

  it('burning wreck applies +1 DRM penalty on Crew Survival roll; open-topped applies -1 DRM (D5.6)', () => {
    // TH 2+3=5 (hit); TK 1+1=2 (<= 5/2 -> burning wreck); CS roll 2+3=5 + 1 (burning) = 6 > 5 -> fails!
    const burn = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      tables: MG_TK_TABLES,
      startPhase: 'PFPh',
      dice: [2, 3, 1, 1, 2, 3],
      pieces: [
        { id: 'q', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'm', def: 'ru.LMG', side: 'ru', heldBy: 'q' },
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK8', tags: { vca: 0, ca: 0 } },
      ],
    });

    const burnRes = act(burn.engine, burn.state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uK8', targetType: 'VTT' } });
    expect(burnRes.state.pieces['pz']!.tags).toMatchObject({ wreck: true, burning: true });
    const burnCs = burnRes.events.find((e: GameEvent) => e.type === 'asl.crewSurvival.roll')?.payload as CrewSurvivalRollEvent;
    expect(burnCs).toMatchObject({ vehicle: 'pz', dr: [2, 3], drm: 1, final: 6, cs: 5, survived: false });
    expect(burnCs.crewId).toBeUndefined();

    // Open-topped AFV (ge.otv, CS 5, -1 DRM): plain wreck, CS roll 3+3=6 - 1 = 5 <= 5 -> survives!
    const ot = makeEngine({
      board: 'u',
      scenario: RU_GE,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      tables: MG_TK_TABLES,
      startPhase: 'PFPh',
      dice: [2, 3, 1, 2, 3, 3],
      pieces: [
        { id: 'q', def: 'ru.447', side: 'ru', hex: 'uK5' },
        { id: 'm', def: 'ru.LMG', side: 'ru', heldBy: 'q' },
        { id: 'otv', def: 'ge.otv', side: 'ge', hex: 'uK8', tags: { vca: 0, ca: 0 } },
      ],
    });
    const otEnv = envOf(ot.engine, ot.state);
    expect(crewSurvivalNumber(otEnv, 'otv')).toEqual({ cs: 5, drm: -1 });
    const otRes = act(ot.engine, ot.state, { type: 'fire.ordnance', shot: { weapon: 'm', target: 'uK8', targetType: 'VTT' } });
    const otCs = otRes.events.find((e: GameEvent) => e.type === 'asl.crewSurvival.roll')?.payload as CrewSurvivalRollEvent;
    expect(otCs).toMatchObject({ vehicle: 'otv', dr: [3, 3], drm: -1, final: 5, cs: 5, survived: true });
    expect(otCs.crewId).toBeDefined();
  });

  it('Voluntary Abandonment (vehicle.abandon) spawns inherent crew and marks AFV abandoned; refuses invalid states (D5.4)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'MPh',
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { ce: true } },
        { id: 'moving', def: 'ge.pzivf2', side: 'ge', hex: 'uK6', tags: { motion: true } },
        { id: 'stunned', def: 'ge.pzivf2', side: 'ge', hex: 'uK7', tags: { stun: 'fresh' } },
        { id: 'shocked', def: 'ge.pzivf2', side: 'ge', hex: 'uK8', tags: { shock: 'shock' } },
        { id: 'wreck', def: 'ge.pzivf2', side: 'ge', hex: 'uK9', tags: { wreck: true } },
      ],
    });

    // Invalid states rejected with ASLRB D5.4 reasons.
    expect(check(engine, state, { type: 'vehicle.abandon', vehicle: 'moving' })).toMatch(/Motion.*D5\.4/);
    expect(check(engine, state, { type: 'vehicle.abandon', vehicle: 'stunned' })).toMatch(/Stunned.*D5\.4/);
    expect(check(engine, state, { type: 'vehicle.abandon', vehicle: 'shocked' })).toMatch(/Shocked.*D5\.4/);
    expect(check(engine, state, { type: 'vehicle.abandon', vehicle: 'wreck' })).toMatch(/wreck.*D5\.4/);

    // Legal abandonment in MPh.
    expect(engine.legalActions(state, 'ge').some((a) => a.type === 'vehicle.abandon' && (a as unknown as { vehicle: string }).vehicle === 'pz')).toBe(true);
    const res = act(engine, state, { type: 'vehicle.abandon', vehicle: 'pz' });
    expect(isAbandoned(res.state.pieces['pz']!)).toBe(true);
    expect(res.state.pieces['pz']!.tags[ABANDONED_TAG]).toBe(true);
    expect(res.state.pieces['pz']!.tags['ce']).toBeUndefined();

    const abEv = res.events.find((e: GameEvent) => e.type === 'asl.vehicle.abandoned')?.payload as VehicleAbandonedEvent;
    expect(abEv).toBeDefined();
    expect(abEv.vehicle).toBe('pz');
    const crew = res.state.pieces[abEv.crewId]!;
    expect(crew.defId).toBe('ge.127c');
    expect(crew.loc).toEqual({ kind: 'hex', hex: 'uK5' });
    expect(crew.tags['moved']).toBe(true);

    // Cannot abandon again.
    expect(check(engine, res.state, { type: 'vehicle.abandon', vehicle: 'pz' })).toMatch(/already abandoned.*D5\.4/);

    // Wrong phase (PFPh) is refused.
    const pfph = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'PFPh',
      pieces: [{ id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' }],
    });
    const pfphEnv = envOf(pfph.engine, pfph.state);
    expect(abandonIllegal(pfphEnv, 'pz', 'ge')).toMatch(/MPh or APh.*D5\.4/);
  });

  it('Re-crewing (vehicle.recrew) clears abandoned and removes crew counter; refuses invalid crews and states (D5.42)', () => {
    const pieces: PieceSpec[] = [
      { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
      { id: 'okCrew', def: 'ge.127c', side: 'ge', hex: 'uK5' },
      { id: 'brkCrew', def: 'ge.127c', side: 'ge', hex: 'uK5', tags: { broken: true } },
      { id: 'pinCrew', def: 'ge.127c', side: 'ge', hex: 'uK5', tags: { pinned: true } },
      { id: 'farCrew', def: 'ge.127c', side: 'ge', hex: 'uK6' },
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
      { id: 'active', def: 'ge.pzivf2', side: 'ge', hex: 'uK5' },
    ];
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'APh',
      pieces,
    });

    expect(check(engine, state, { type: 'vehicle.recrew', crew: 'brkCrew', vehicle: 'pz' })).toMatch(/broken.*D5\.42/);
    expect(check(engine, state, { type: 'vehicle.recrew', crew: 'pinCrew', vehicle: 'pz' })).toMatch(/pinned.*D5\.42/);
    expect(check(engine, state, { type: 'vehicle.recrew', crew: 'farCrew', vehicle: 'pz' })).toMatch(/same hex.*D5\.42/);
    expect(check(engine, state, { type: 'vehicle.recrew', crew: 'sq', vehicle: 'pz' })).toMatch(/qualified crew.*D5\.42/);
    expect(check(engine, state, { type: 'vehicle.recrew', crew: 'okCrew', vehicle: 'active' })).toMatch(/not abandoned.*D5\.42/);

    // Melee refusal check.
    const melee = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'APh',
      hexMarkers: { uK5: { melee: true } },
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
        { id: 'okCrew', def: 'ge.127c', side: 'ge', hex: 'uK5' },
      ],
    });
    const meleeEnv = envOf(melee.engine, melee.state);
    expect(recrewIllegal(meleeEnv, 'okCrew', 'pz', 'ge')).toMatch(/Melee.*D5\.42/);

    // Legal re-crew in APh.
    const res = act(engine, state, { type: 'vehicle.recrew', crew: 'okCrew', vehicle: 'pz' });
    expect(isAbandoned(res.state.pieces['pz']!)).toBe(false);
    expect(res.state.pieces['okCrew']!.loc).toEqual({ kind: 'eliminated' });
    const rcEv = res.events.find((e: GameEvent) => e.type === 'asl.vehicle.recrewed')?.payload as VehicleRecrewedEvent;
    expect(rcEv).toEqual({ vehicle: 'pz', crewId: 'okCrew' });
  });

  it('Scuttling (vehicle.scuttle) destroys abandoned/immobile vehicle into a wreck on dr <= 4 and fails on dr > 4 (D5.43)', () => {
    // dr = 4 -> destroyed (becomes wreck, no Crew Survival roll triggered).
    const pass = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'MPh',
      dice: [4],
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
        { id: 'mobile', def: 'ge.pzivf2', side: 'ge', hex: 'uK6' },
        { id: 'lonely', def: 'ge.pzivf2', side: 'ge', hex: 'uK7', tags: { [ABANDONED_TAG]: true } },
        { id: 'immob', def: 'ge.pzivf2', side: 'ge', hex: 'uK8', tags: { immob: true } },
      ],
    });

    // Invalid scuttle checks.
    expect(check(pass.engine, pass.state, { type: 'vehicle.scuttle', vehicle: 'mobile' })).toMatch(/abandoned or Immobilized.*D5\.43/);
    expect(check(pass.engine, pass.state, { type: 'vehicle.scuttle', vehicle: 'lonely' })).toMatch(/Good Order friendly MMC.*D5\.43/);
    expect(check(pass.engine, pass.state, { type: 'vehicle.scuttle', vehicle: 'immob' })).toBeNull();

    const resPass = act(pass.engine, pass.state, { type: 'vehicle.scuttle', vehicle: 'pz' });
    expect(resPass.state.pieces['pz']!.tags['wreck']).toBe(true);
    const scPass = resPass.events.find((e: GameEvent) => e.type === 'asl.vehicle.scuttled')?.payload as VehicleScuttledEvent;
    expect(scPass).toEqual({ vehicle: 'pz', dr: 4, destroyed: true });
    // No CS roll should occur for a scuttled vehicle.
    expect(resPass.events.some((e: GameEvent) => e.type === 'asl.crewSurvival.roll')).toBe(false);

    // dr = 5 -> fails; vehicle remains non-wreck.
    const fail = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'MPh',
      dice: [5],
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
      ],
    });
    const resFail = act(fail.engine, fail.state, { type: 'vehicle.scuttle', vehicle: 'pz' });
    expect(resFail.state.pieces['pz']!.tags['wreck']).toBeUndefined();
    const scFail = resFail.events.find((e: GameEvent) => e.type === 'asl.vehicle.scuttled')?.payload as VehicleScuttledEvent;
    expect(scFail).toEqual({ vehicle: 'pz', dr: 5, destroyed: false });

    // Wrong phase (APh) refused.
    const aph = makeEngine({
      board: 'u',
      scenario: GE_RU,
      modules: ASL,
      counters: VEHICULAR_CREWS,
      startPhase: 'APh',
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'uK5', tags: { [ABANDONED_TAG]: true } },
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'uK5' },
      ],
    });
    const aphEnv = envOf(aph.engine, aph.state);
    expect(scuttleIllegal(aphEnv, 'pz', 'ge')).toMatch(/owner's MPh.*D5\.43/);
  });
});
