import { describe, expect, it } from 'vitest';
import type { GameState, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  piecesModule,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import {
  OBA_MODULE,
  obaContactIllegal,
  obaSsrModule,
  obaState,
  type ObaModuleConfig,
} from '../../src/asl/oba';
import {
  OBA_ADVANCED_EXT,
  aslObaAdvancedModule,
  harassingFireHexes,
  obaAdvancedState,
  offboardObserverLos,
  radioRepairIllegal,
  rocketObaPatternHexes,
  type OffboardObserverConfig,
  type RadioRepairEvent,
  type RocketObaEvent,
} from '../../src/asl/obaAdvanced';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const MAP: Record<string, HexTerrainSpec> = {
  // Board-edge column F for Offboard Observer LOS test: uF1 (edge) -> uF2 (woods, height 1) -> uF3 (blind hex) -> uF4 (open)
  uF1: { terrain: 'open' },
  uF2: { terrain: 'woods' },
  uF3: { terrain: 'open' },
  // Interior 5x5+ grid around uF6 for Harassing Fire (19-hex radius-2) and Rocket OBA scatter/blast
  uD4: { terrain: 'open' },
  uD5: { terrain: 'open' },
  uD6: { terrain: 'open' },
  uD7: { terrain: 'open' },
  uD8: { terrain: 'open' },
  uE4: { terrain: 'open' },
  uE5: { terrain: 'open' },
  uE6: { terrain: 'open' },
  uE7: { terrain: 'open' },
  uE8: { terrain: 'open' },
  uF4: { terrain: 'open' },
  uF5: { terrain: 'open' },
  uF6: { terrain: 'open' },
  uF7: { terrain: 'building-wood', buildingId: 'u-B1' },
  uF8: { terrain: 'open' },
  uG4: { terrain: 'open' },
  uG5: { terrain: 'open' },
  uG6: { terrain: 'open' },
  uG7: { terrain: 'open' },
  uG8: { terrain: 'open' },
  uH4: { terrain: 'open' },
  uH5: { terrain: 'open' },
  uH6: { terrain: 'open' },
  uH7: { terrain: 'open' },
  uH8: { terrain: 'open' },
};

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules, obaSsrModule];

/** Neutral Wind Change DR (total 7: no wind change, no gusts) consumed at each RPh by aslWindModule. */
const WIND_CALM = [3, 4];

const RADIO_MOD: ObaModuleConfig = {
  id: 'oba1',
  side: 'am',
  caliber: 105,
  fp: 16,
  blackChits: 4,
  redChits: 0,
  radioType: 'radio',
  smoke: true,
  wp: true,
};

const ROCKET_MOD: ObaModuleConfig = {
  id: 'rkt1',
  side: 'ge',
  caliber: 150,
  fp: 30,
  blackChits: 3,
  redChits: 0,
  radioType: 'radio',
};

function makeScenario(modules: ObaModuleConfig[]) {
  return {
    firstSide: 'am',
    date: '10 July 1944',
    month: 7,
    sides: [
      { side: 'am', name: 'American', nationality: 'am', elr: 3 },
      { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    ],
    ssr: [
      {
        module: OBA_MODULE,
        params: { modules, rule: 'ASLRB C1' },
      },
    ],
  };
}

function makeGame(
  modules: ObaModuleConfig[],
  pieces: PieceSpec[],
  opts: { startPhase?: string; dice?: number[]; seed?: string } = {},
) {
  return makeEngine({
    board: 'u',
    terrain: MAP,
    scenario: makeScenario(modules),
    modules: ASL,
    startPhase: opts.startPhase ?? 'PFPh',
    pieces,
    ...(opts.dice ? { dice: opts.dice } : {}),
    ...(opts.seed ? { seed: opts.seed } : {}),
  });
}

function advanceTo(
  engine: ReturnType<typeof makeEngine>['engine'],
  state: GameState,
  targetPhase: string,
  targetAttacker?: string,
): GameState {
  let s = state;
  let stepped = false;
  for (let i = 0; i < 80; i++) {
    if (stepped && s.phase === targetPhase && (!targetAttacker || s.attacker === targetAttacker)) return s;
    const dec = engine.currentDecision(s);
    if (!dec) break;
    const legal = engine.legalActions(s, dec.owner);
    const pick =
      legal.find(
        (a) =>
          a.type === 'defPass' ||
          a.type === 'volBreak.done' ||
          a.type === 'volBreak.pass' ||
          a.type === 'endPhase',
      ) ?? legal[0];
    if (!pick) break;
    s = engine.submit(s, pick).state;
    stepped = true;
  }
  return s;
}

describe('Full ASL Advanced OBA (ASLRB C1.22–C1.23, C1.63, C1.72, C1.9)', () => {
  it('Radio repair succeeds on dr 1 in RPh, clears malfunction, and enforces 1 attempt per RPh (C1.22, A9.72)', () => {
    const { engine, state: s0 } = makeGame(
      [RADIO_MOD],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      // PFPh Contact rolls 6+6 (Original 12 -> malfunction); next RPh (ge) Wind; next RPh (am) Wind; Repair dr = 1
      { startPhase: 'PFPh', dice: [6, 6, ...WIND_CALM, ...WIND_CALM, 1] },
    );

    // Malfunction radio on Original 12 during PFPh
    let s = act(engine, s0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    expect(obaState(engine.env(s), 'oba1').malfunctioned).toBe(true);
    expect(obaContactIllegal(engine.env(s), 'am', 'oba1', 'obs')).toContain('malfunctioned');

    // Advance to American RPh (Turn 2)
    s = advanceTo(engine, s, 'RPh', 'am');
    expect(s.phase).toBe('RPh');
    expect(radioRepairIllegal(engine.env(s), 'oba1', 'am')).toBeNull();

    // Attempt repair -> dr = 1 repairs the radio
    const res = act(engine, s, { type: 'oba.repairRadio', moduleId: 'oba1' });
    const ev = res.events.find((e) => e.type === 'asl.oba.radioRepaired')?.payload as RadioRepairEvent | undefined;
    expect(ev).toBeDefined();
    expect(ev?.dr).toBe(1);
    expect(ev?.repaired).toBe(true);
    expect(ev?.disabled).toBe(false);

    expect(obaState(engine.env(res.state), 'oba1').malfunctioned).toBeUndefined();
    expect(res.state.ext[OBA_ADVANCED_EXT]).toBeDefined();
    expect(obaAdvancedState(engine.env(res.state)).disabledRadios).toEqual([]);
    // Cannot attempt a second repair in the same RPh (now not malfunctioned / already tried)
    expect(radioRepairIllegal(engine.env(res.state), 'oba1', 'am')).not.toBeNull();
  });

  it('Radio repair permanently disables/eliminates radio on dr 6 (C1.22, A9.72)', () => {
    const { engine, state: s0 } = makeGame(
      [RADIO_MOD],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      // PFPh Contact rolls 6+6 -> malfunction; RPh (ge) Wind; RPh (am) Wind; Repair dr = 6 -> disabled
      { startPhase: 'PFPh', dice: [6, 6, ...WIND_CALM, ...WIND_CALM, 6] },
    );

    let s = act(engine, s0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    s = advanceTo(engine, s, 'RPh', 'am');

    const res = act(engine, s, { type: 'oba.repairRadio', moduleId: 'oba1' });
    const ev = res.events.find((e) => e.type === 'asl.oba.radioRepaired')?.payload as RadioRepairEvent | undefined;
    expect(ev?.dr).toBe(6);
    expect(ev?.repaired).toBe(false);
    expect(ev?.disabled).toBe(true);

    expect(obaAdvancedState(engine.env(res.state)).disabledRadios).toContain('oba1');
    expect(obaState(engine.env(res.state), 'oba1').cancelled).toBe(true);
    expect(radioRepairIllegal(engine.env(res.state), 'oba1', 'am')).toContain('permanently disabled');
  });

  it('Radio repair refuses non-RPh phases, non-malfunctioned radios, and wrong side (C1.22, A9.72)', () => {
    const { engine, state: s0 } = makeGame(
      [RADIO_MOD],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'PFPh', dice: [6, 6] },
    );

    // Wrong phase (PFPh) before malfunction
    expect(radioRepairIllegal(engine.env(s0), 'oba1', 'am')).toContain('Rally Phase');

    // Still wrong phase (PFPh) even after malfunction
    const sMalf = act(engine, s0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    expect(radioRepairIllegal(engine.env(sMalf), 'oba1', 'am')).toContain('Rally Phase');

    // In RPh, non-malfunctioned radio is refused, and wrong side is refused
    const { engine: eRph, state: r0 } = makeGame(
      [RADIO_MOD],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'RPh', dice: [...WIND_CALM] },
    );
    expect(radioRepairIllegal(eRph.env(r0), 'oba1', 'am')).toContain('not malfunctioned');
    expect(radioRepairIllegal(eRph.env(r0), 'oba1', 'ge')).not.toBeNull();
  });

  it('Offboard Observer LOS uses configured board-edge hex & elevation level, sees over obstacles, and has auto-contact / attack immunity (C1.63)', () => {
    const { engine, state: s0 } = makeGame(
      [RADIO_MOD],
      [{ id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF4' }],
      { startPhase: 'PFPh' },
    );
    const env = engine.env(s0);

    // Ground-level (level 0) at edge hex uF1 is blocked by woods in uF2 when looking at uF4
    const groundObs: OffboardObserverConfig = { hex: 'uF1', level: 0, boardEdge: 'N', moduleId: 'oba1' };
    const blockedLos = offboardObserverLos(env, groundObs, 'uF4');
    expect(blockedLos.clear).toBe(false);
    expect(blockedLos.effectiveLevel).toBe(0);
    expect(blockedLos.autoContact).toBe(true);
    expect(blockedLos.immuneToAttack).toBe(true);
    expect(blockedLos.accuracyNeed).toBe(1);

    // Elevated Offboard Observer (level 2) at the same edge hex uF1 sees over level-1 woods in uF2 to uF4 (beyond Blind Hex uF3)
    const elevatedObs: OffboardObserverConfig = { hex: 'uF1', level: 2, boardEdge: 'N', moduleId: 'oba1' };
    const clearLos = offboardObserverLos(env, elevatedObs, 'uF4');
    expect(clearLos.clear).toBe(true);
    expect(clearLos.effectiveLevel).toBe(2);
    expect(clearLos.hindrance).toBe(0);
    expect(clearLos.autoContact).toBe(true);
    expect(clearLos.immuneToAttack).toBe(true);
  });

  it('Harassing Fire template covers center + all hexes within 2 hexes (19-hex radius-2 area, clipped at board edge; C1.72)', () => {
    const { engine, state: s0 } = makeGame([RADIO_MOD], [], { startPhase: 'PFPh' });
    const env = engine.env(s0);

    // Interior hex uF6 has full 19-hex radius-2 template (1 + 6 + 12)
    const fullTemplate = harassingFireHexes(env, 'uF6');
    expect(fullTemplate.length).toBe(19);
    expect(fullTemplate[0]).toBe('uF6');
    expect(new Set(fullTemplate).size).toBe(19);
    for (const h of fullTemplate) {
      expect(engine.env(s0).statics).toBeDefined();
      expect(['uD4', 'uD5', 'uD6', 'uD7', 'uD8', 'uE4', 'uE5', 'uE6', 'uE7', 'uE8', 'uF4', 'uF5', 'uF6', 'uF7', 'uF8', 'uG4', 'uG5', 'uG6', 'uG7', 'uG8', 'uH4', 'uH5', 'uH6', 'uH7', 'uH8']).toContain(h);
    }

    // Board-edge hex uF1 clips cleanly to on-map hexes (< 19)
    const edgeTemplate = harassingFireHexes(env, 'uF1');
    expect(edgeTemplate.length).toBeGreaterThan(0);
    expect(edgeTemplate.length).toBeLessThan(19);
    expect(edgeTemplate).toContain('uF1');
    expect(edgeTemplate).toContain('uF2');
    expect(edgeTemplate).toContain('uF3');
  });

  it('Rocket OBA scatters 1–6 hexes, resolves 7-hex full-FP HE blast without SR, and depletes after 1 mission (C1.9)', () => {
    const { engine, state: s0 } = makeGame(
      [ROCKET_MOD],
      [
        { id: 'obs', def: 'ge.L91', side: 'ge', hex: 'uD6' },
        { id: 't1', def: 'am.666', side: 'am', hex: 'uF5' },
        { id: 't2', def: 'am.666', side: 'am', hex: 'uF6' },
      ],
      // Turn 1 AM -> advance to GE PFPh (RPh Wind);
      // GE PFPh: Contact (3,3), Access (black), Rocket Fire scatter: dist=1 (white), dir=1 (colored = North -> uF6 -> uF5);
      // IFT rolls on uF5 (3,3 -> 6 on 30 FP) and uF6 (4,4 -> 8 on 30 FP), plus MC rolls
      { startPhase: 'PFPh', dice: [...WIND_CALM, 3, 3, 1, 1, 4, 4, 2, 2, 4, 4, 2, 2] },
    );

    // Pure helper check: scatter 1 hex north (dir=1, dist=1) from uF6 lands on uF5 with 7-hex blast area
    const pattern = rocketObaPatternHexes(engine.env(s0), 'uF6', 1, 1);
    expect(pattern.length).toBe(7);
    expect(pattern[0]).toBe('uF5');
    expect(pattern).toContain('uF6');

    // Off-map scatter returns []
    expect(rocketObaPatternHexes(engine.env(s0), 'uF1', 1, 6)).toEqual([]);

    // Advance to German PFPh, establish Contact & Access, then fire Rocket OBA directly (no SR!)
    let s = advanceTo(engine, s0, 'PFPh', 'ge');
    s = act(engine, s, { type: 'oba.contact', moduleId: 'rkt1', observer: 'obs' }).state;
    s = act(engine, s, { type: 'oba.access', moduleId: 'rkt1' }).state;

    const rktRes = act(engine, s, { type: 'oba.rocketFire', moduleId: 'rkt1', centerHex: 'uF6' });
    const ev = rktRes.events.find((e) => e.type === 'asl.oba.rocketFired')?.payload as RocketObaEvent | undefined;
    expect(ev).toBeDefined();
    expect(ev?.scatterDist).toBe(1);
    expect(ev?.scatterDir).toBe(1);
    expect(ev?.impactHex).toBe('uF5');
    expect(ev?.blastHexes.length).toBe(7);
    expect(ev?.fp).toBe(30);
    expect(ev?.missionsUsed).toBe(1);
    expect(ev?.depleted).toBe(true);

    // Verify HE IFT attacks fired on targets in the 7-hex blast area (uF5 and uF6)
    const attacks = rktRes.events.filter((e) => e.type === 'sk1.fire.attack');
    expect(attacks.length).toBe(2);
    expect((attacks[0]?.payload as { column: number }).column).toBe(30);

    // Battery is permanently depleted after 1 mission
    expect(obaAdvancedState(engine.env(rktRes.state)).rocketMissionsUsed['rkt1']).toBe(1);
    expect(obaState(engine.env(rktRes.state), 'rkt1').cancelled).toBe(true);
  });
});
