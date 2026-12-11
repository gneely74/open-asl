import { describe, expect, it } from 'vitest';
import type { GameState, RuleModule } from '@asl/engine';
import {
  aslCoreModules,
  hasLos,
  isBroken,
  piecesModule,
  smokeDrm,
  smokeIn,
  turnModule,
  type HexTerrainSpec,
} from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import {
  OBA_EXT,
  OBA_MODULE,
  blastHexes,
  obaAccessIllegal,
  obaArIllegal,
  obaContactIllegal,
  obaCorrectIllegal,
  obaFfeFp,
  obaFireIllegal,
  obaParams,
  obaSsrModule,
  obaState,
  type ObaModuleConfig,
} from '../../src/asl/oba';
import { wpAt } from '../../src/asl/wp';
import { act, makeEngine, type PieceSpec } from '../fixtures';

const MAP: Record<string, HexTerrainSpec> = {
  // Observer at uF4 has clear open-ground LOS down column F to uF6 (through uF5)
  uE4: { terrain: 'open' },
  uE5: { terrain: 'open' },
  uE6: { terrain: 'woods' },
  uE7: { terrain: 'open' },
  uF4: { terrain: 'open' },
  uF5: { terrain: 'open' },
  uF6: { terrain: 'open' },
  uF7: { terrain: 'building-wood', buildingId: 'u-B1' },
  uF8: { terrain: 'open' },
  uG5: { terrain: 'open' },
  uG6: { terrain: 'woods' },
  uG7: { terrain: 'open' },
  uH5: { terrain: 'open' },
  uH6: { terrain: 'open' },
  uI6: { terrain: 'open' },
  uJ6: { terrain: 'open' },
  uK6: { terrain: 'open' },
  uL6: { terrain: 'open' },
  uM6: { terrain: 'open' },
};

const SK: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules];
const ASL: RuleModule[] = [...SK, ...aslCoreModules, obaSsrModule];

/** Neutral Wind Change DR (total 7: no wind change, no gusts) consumed at each RPh by aslWindModule. */
const WIND_CALM = [3, 4];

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
  for (let i = 0; i < 60; i++) {
    if (stepped && s.phase === targetPhase && (!targetAttacker || s.attacker === targetAttacker)) return s;
    const dec = engine.currentDecision(s);
    if (!dec) break;
    const legal = engine.legalActions(s, dec.owner);
    const pick =
      legal.find((a) => a.type === 'defPass' || a.type === 'volBreak.done' || a.type === 'volBreak.pass' || a.type === 'endPhase') ??
      legal[0];
    if (!pick) break;
    s = engine.submit(s, pick).state;
    stepped = true;
  }
  return s;
}

const DEFAULT_RADIO_MOD: ObaModuleConfig = {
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

describe('Full ASL Offboard Artillery (ASLRB C1.1–C1.7)', () => {
  it('Radio Contact (<=7), Maintenance (-1 / -2 DRM), Field Phone (<=11), and Original 12 malfunction (C1.2, C1.22, C1.23)', () => {
    const radioMod: ObaModuleConfig = { ...DEFAULT_RADIO_MOD, id: 'r1', caliber: 105, radioType: 'radio' };
    const mtrMod: ObaModuleConfig = { ...DEFAULT_RADIO_MOD, id: 'm1', caliber: 80, fp: 12, radioType: 'radio' };
    const phoneMod: ObaModuleConfig = { ...DEFAULT_RADIO_MOD, id: 'p1', caliber: 105, radioType: 'phone' };

    // 1. Radio Contact fails on DR 8 (4+4), succeeds in next DFPh on DR 7 (3+4), Maintenance passes on DR 8 (4+4, -1 = 7 <= 7)
    const { engine, state: s0 } = makeGame(
      [radioMod],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
      { startPhase: 'PFPh', dice: [4, 4, ...WIND_CALM, 3, 4, ...WIND_CALM, 4, 4] },
    );

    expect(hasLos(engine.env(s0), 'uF4', 'uF6')).toBe(true);
    expect(obaParams(engine.env(s0)).length).toBe(1);
    expect(obaContactIllegal(engine.env(s0), 'am', 'r1', 'obs')).toBeNull();

    // Fail initial Contact (DR 8 > 7)
    const rFail = act(engine, s0, { type: 'oba.contact', moduleId: 'r1', observer: 'obs' });
    expect(obaState(engine.env(rFail.state), 'r1').contact).toBe(false);
    expect(rFail.state.pieces['obs']?.tags['fire']).toBe('prep');
    expect(obaContactIllegal(engine.env(rFail.state), 'am', 'r1', 'obs')).not.toBeNull();

    // Advance to GE Player Turn -> DFPh (AM is defender / phaseOwner)
    const sDfph = advanceTo(engine, rFail.state, 'DFPh', 'ge');
    const rPass = act(engine, sDfph, { type: 'oba.contact', moduleId: 'r1', observer: 'obs' });
    expect(obaState(engine.env(rPass.state), 'r1').contact).toBe(true);
    expect(rPass.state.pieces['obs']?.tags['fire']).toBe('final');

    // Advance to next AM PFPh -> Maintenance DR 8 with -1 DRM => 7 <= 7 succeeds
    const sNextPfph = advanceTo(engine, rPass.state, 'PFPh', 'am');
    const rMaint = act(engine, sNextPfph, { type: 'oba.contact', moduleId: 'r1', observer: 'obs' });
    expect(obaState(engine.env(rMaint.state), 'r1').contact).toBe(true);
    const maintEv = rMaint.events.find((e) => e.type === 'asl.oba.contact');
    expect((maintEv?.payload as { maintenance: boolean; drm: number; success: boolean }).maintenance).toBe(true);
    expect((maintEv?.payload as { drm: number }).drm).toBe(-1);

    // 2. 80mm Mortar OBA Maintenance gets -2 DRM (DR 9 - 2 = 7 <= 7)
    const { engine: e2, state: m0 } = makeGame(
      [mtrMod],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'PFPh', dice: [3, 3, ...WIND_CALM, 5, 4] },
    );
    const m1 = act(e2, m0, { type: 'oba.contact', moduleId: 'm1', observer: 'obs' }).state;
    expect(obaState(e2.env(m1), 'm1').contact).toBe(true);
    const mDfph = advanceTo(e2, m1, 'DFPh', 'ge');
    const m2 = act(e2, mDfph, { type: 'oba.contact', moduleId: 'm1', observer: 'obs' });
    expect(obaState(e2.env(m2.state), 'm1').contact).toBe(true);
    expect((m2.events.find((e) => e.type === 'asl.oba.contact')?.payload as { drm: number }).drm).toBe(-2);

    // 3. Field Phone passes Contact on DR 11 (5+6), malfunctions on Original 12 (6+6)
    const { engine: e3, state: p0 } = makeGame(
      [phoneMod],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'PFPh', dice: [5, 6, ...WIND_CALM, 6, 6] },
    );
    const p1 = act(e3, p0, { type: 'oba.contact', moduleId: 'p1', observer: 'obs' }).state;
    expect(obaState(e3.env(p1), 'p1').contact).toBe(true);
    const pDfph = advanceTo(e3, p1, 'DFPh', 'ge');
    const p2 = act(e3, pDfph, { type: 'oba.contact', moduleId: 'p1', observer: 'obs' }).state;
    expect(obaState(e3.env(p2), 'p1').contact).toBe(false);
    expect(obaState(e3.env(p2), 'p1').malfunctioned).toBe(true);
    expect(obaContactIllegal(e3.env(p2), 'am', 'p1', 'obs')).toContain('malfunctioned');
  });

  it('Battery Access draw pile: Black grants access, 1st Red denies, 2nd Red permanently cancels, extraChit returns to deck (C1.21)', () => {
    // Black-only deck: grants access and removes 1 black chit
    const { engine: eb, state: sb0 } = makeGame(
      [{ ...DEFAULT_RADIO_MOD, id: 'blk', blackChits: 3, redChits: 0 }],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'PFPh', dice: [3, 3] },
    );
    const sb1 = act(eb, sb0, { type: 'oba.contact', moduleId: 'blk', observer: 'obs' }).state;
    const sb2 = act(eb, sb1, { type: 'oba.access', moduleId: 'blk' }).state;
    const stBlk = obaState(eb.env(sb2), 'blk');
    expect(stBlk.access).toBe(true);
    expect(stBlk.deck.length).toBe(2);
    expect(stBlk.redDrawn).toBe(0);
    expect(stBlk.cancelled).toBe(false);

    // Red-only deck: extraChit red does NOT count toward permanent redDrawn; 1st permanent Red denies; 2nd permanent Red cancels!
    const { engine: er, state: sr0 } = makeGame(
      [{ ...DEFAULT_RADIO_MOD, id: 'red', blackChits: 0, redChits: 2 }],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'PFPh', dice: [3, 3, ...WIND_CALM, 3, 3, ...WIND_CALM, 3, 3] },
    );
    let s = act(er, sr0, { type: 'oba.contact', moduleId: 'red', observer: 'obs' }).state;
    // Extra chit draw -> red, returned to deck (length stays 2), redDrawn stays 0, not cancelled
    s = act(er, s, { type: 'oba.access', moduleId: 'red', extraChit: true }).state;
    expect(obaState(er.env(s), 'red').deck.length).toBe(2);
    expect(obaState(er.env(s), 'red').redDrawn).toBe(0);
    expect(obaState(er.env(s), 'red').cancelled).toBe(false);

    // Next DFPh: maintain contact, draw 1st permanent Red -> denies access, deck shrinks to 1, redDrawn = 1, NOT cancelled
    s = advanceTo(er, s, 'DFPh', 'ge');
    s = act(er, s, { type: 'oba.contact', moduleId: 'red', observer: 'obs' }).state;
    s = act(er, s, { type: 'oba.access', moduleId: 'red' }).state;
    expect(obaState(er.env(s), 'red').access).toBe(false);
    expect(obaState(er.env(s), 'red').deck.length).toBe(1);
    expect(obaState(er.env(s), 'red').redDrawn).toBe(1);
    expect(obaState(er.env(s), 'red').cancelled).toBe(false);

    // Next PFPh: maintain contact, draw 2nd permanent Red -> permanently cancelled!
    s = advanceTo(er, s, 'PFPh', 'am');
    s = act(er, s, { type: 'oba.contact', moduleId: 'red', observer: 'obs' }).state;
    s = act(er, s, { type: 'oba.access', moduleId: 'red' }).state;
    const stCancelled = obaState(er.env(s), 'red');
    expect(stCancelled.redDrawn).toBe(2);
    expect(stCancelled.cancelled).toBe(true);
    expect(stCancelled.deck.length).toBe(0);
    expect(obaAccessIllegal(er.env(s), 'am', 'red')).toContain('permanently cancelled');

    // Mixed deck determinism: same seed yields identical chit draw sequence
    const mixed: ObaModuleConfig = { ...DEFAULT_RADIO_MOD, id: 'mix', blackChits: 4, redChits: 4 };
    const runMixed = (seed: string) => {
      const { engine: em, state: sm0 } = makeGame([mixed], [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }], {
        startPhase: 'PFPh',
        dice: [3, 3],
        seed,
      });
      const sm1 = act(em, sm0, { type: 'oba.contact', moduleId: 'mix', observer: 'obs' }).state;
      const res = act(em, sm1, { type: 'oba.access', moduleId: 'mix' });
      return (res.events.find((e) => e.type === 'asl.oba.access')?.payload as { chit: string }).chit;
    };
    expect(runMixed('oba-seed-42')).toBe(runMixed('oba-seed-42'));
  });

  it('AR placement -> Accurate SR (dr <= 2, or dr <= 3 on Pre-Registered Hex C1.732), Inaccurate drift (C1.31), and SR Correction (C1.4)', () => {
    // 1. Normal Accurate SR (dr = 2 <= 2)
    const { engine: e1, state: s0 } = makeGame(
      [DEFAULT_RADIO_MOD],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
      { startPhase: 'PFPh', dice: [3, 3, 2] },
    );
    let s = act(e1, s0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    s = act(e1, s, { type: 'oba.access', moduleId: 'oba1' }).state;
    const arRes = act(e1, s, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'HE' });
    expect(obaState(e1.env(arRes.state), 'oba1').srHex).toBe('uF6');
    expect((arRes.events.find((e) => e.type === 'asl.oba.ar')?.payload as { accurate: boolean }).accurate).toBe(true);

    // 2. Pre-Registered Hex (C1.732): dr = 3 is Accurate!
    const preRegMod: ObaModuleConfig = { ...DEFAULT_RADIO_MOD, preRegHex: 'uF6' };
    const { engine: ePre, state: p0 } = makeGame(
      [preRegMod],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
      { startPhase: 'PFPh', dice: [3, 3, 3] },
    );
    let ps = act(ePre, p0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    ps = act(ePre, ps, { type: 'oba.access', moduleId: 'oba1' }).state;
    const preRes = act(ePre, ps, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'HE' });
    expect(obaState(ePre.env(preRes.state), 'oba1').srHex).toBe('uF6');
    expect((preRes.events.find((e) => e.type === 'asl.oba.ar')?.payload as { accurate: boolean }).accurate).toBe(true);

    // 3. Inaccurate SR (dr = 5 > 2) drifts 1 hex in direction 1 (N) -> lands on a neighbor of uF6, then Corrects back to uF6
    const { engine: eDrift, state: d0 } = makeGame(
      [DEFAULT_RADIO_MOD],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
      // Contact: 3+3; Accuracy: 5 (inaccurate); Extent of Error: white=1 (dist 1), colored=1 (dir 1);
      // RPh wind; Next DFPh Contact maint: 3+3; Correct Accuracy: 1 (accurate)
      { startPhase: 'PFPh', dice: [3, 3, 5, 1, 1, ...WIND_CALM, 3, 3, 1] },
    );
    let ds = act(eDrift, d0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    ds = act(eDrift, ds, { type: 'oba.access', moduleId: 'oba1' }).state;
    const driftRes = act(eDrift, ds, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'HE' });
    const driftedSr = obaState(eDrift.env(driftRes.state), 'oba1').srHex!;
    expect(driftedSr).toBeDefined();
    expect(driftedSr).not.toBe('uF6');
    expect(blastHexes(eDrift.env(driftRes.state), 'uF6')).toContain(driftedSr);

    // Advance to next DFPh and Correct SR back to uF6 (within 6 hexes), while rejecting > 6 hexes (uM6 is 7 hexes from uF6)
    let ds2 = advanceTo(eDrift, driftRes.state, 'DFPh', 'ge');
    ds2 = act(eDrift, ds2, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    expect(obaCorrectIllegal(eDrift.env(ds2), 'am', 'oba1', 'uM6')).toContain('exceeds maximum distance');
    const corrRes = act(eDrift, ds2, { type: 'oba.correct', moduleId: 'oba1', hex: 'uF6' });
    expect(obaState(eDrift.env(corrRes.state), 'oba1').srHex).toBe('uF6');
  });

  it('Converting SR -> FFE:1 resolves HE IFT across 7-hex blast area (with -1 Air Burst in woods) and advances FFE:1 -> FFE:2 -> FFE:C -> removed', () => {
    const { engine, state: s0 } = makeGame(
      [DEFAULT_RADIO_MOD],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'gOpen', def: 'ge.467', side: 'ge', hex: 'uF6' },
        { id: 'gWoods', def: 'ge.467', side: 'ge', hex: 'uE6' },
        { id: 'gBldg', def: 'ge.467', side: 'ge', hex: 'uF7' },
      ],
      {
        startPhase: 'PFPh',
        dice: [
          // Turn 1 PFPh: Contact (3,3), Place AR accurate (1)
          3, 3, 1,
          // RPh (ge)
          ...WIND_CALM,
          // Turn 1 DFPh: Maint (3,3), Convert FFE:1 across uF6 (open), uF7 (bldg), uE6 (woods):
          // All 3 hexes roll 4,4=8:
          // - uF6 (open, DRM 0): Final 8 on 16 FP -> NMC; MC roll 2,2 passes
          // - uF7 (bldg, DRM +2): Final 10 on 16 FP -> no effect
          // - uE6 (woods, Air Burst DRM -1): Final 7 on 16 FP -> 1MC; MC roll 2,2 passes
          3, 3,
          4, 4, 2, 2,
          4, 4,
          4, 4, 2, 2,
          // RPh (am)
          ...WIND_CALM,
          // Turn 2 PFPh: Maint (3,3), Advance FFE:2 (all 3 hexes roll 6,6 -> no effect)
          3, 3, 6, 6, 6, 6, 6, 6,
          // RPh (ge)
          ...WIND_CALM,
          // Turn 2 DFPh: Maint (3,3), Advance FFE:C
          3, 3,
          // RPh (am)
          ...WIND_CALM,
          // Turn 3 PFPh: Maint (3,3), Advance removed
          3, 3,
        ],
      },
    );

    expect(blastHexes(engine.env(s0), 'uF6').length).toBe(7);

    // Phase 1: Contact -> Access -> Place AR (accurate SR at uF6)
    let s = act(engine, s0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    s = act(engine, s, { type: 'oba.access', moduleId: 'oba1' }).state;
    s = act(engine, s, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'HE' }).state;
    expect(obaState(engine.env(s), 'oba1').srHex).toBe('uF6');

    // Phase 2 (DFPh): Maintain Contact -> Convert SR to FFE:1
    s = advanceTo(engine, s, 'DFPh', 'ge');
    s = act(engine, s, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    expect(obaFireIllegal(engine.env(s), 'am', 'oba1')).toBeNull();
    const ffe1 = act(engine, s, { type: 'oba.convertFfe', moduleId: 'oba1' });
    s = ffe1.state;

    expect(obaState(engine.env(s), 'oba1').ffeStage).toBe('FFE:1');
    expect(obaState(engine.env(s), 'oba1').ffeHex).toBe('uF6');
    expect(obaState(engine.env(s), 'oba1').srHex).toBeUndefined();

    // Verify 3 fire attacks were resolved (uF6, uE6 woods, uF7 building) and uE6 received Air Burst -1 DRM!
    const attacks = ffe1.events.filter((e) => e.type === 'sk1.fire.attack');
    expect(attacks.length).toBe(3);
    const woodsAtk = attacks.find((e) => (e.payload as { attack: { target: string } }).attack.target === 'uE6');
    expect(woodsAtk).toBeDefined();
    expect((woodsAtk?.payload as { drm: number }).drm).toBe(-1);
    const bldgAtk = attacks.find((e) => (e.payload as { attack: { target: string } }).attack.target === 'uF7');
    expect((bldgAtk?.payload as { drm: number }).drm).toBe(2);

    // Phase 3 (PFPh): Advance FFE:1 -> FFE:2 (resolves 2nd blast)
    s = advanceTo(engine, s, 'PFPh', 'am');
    s = act(engine, s, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    const ffe2 = act(engine, s, { type: 'oba.advanceFfe', moduleId: 'oba1' });
    s = ffe2.state;
    expect(obaState(engine.env(s), 'oba1').ffeStage).toBe('FFE:2');
    expect(ffe2.events.some((e) => e.type === 'sk1.fire.attack')).toBe(true);

    // Phase 4 (DFPh): Advance FFE:2 -> FFE:C (continuation marker, no new IFT attacks)
    s = advanceTo(engine, s, 'DFPh', 'ge');
    s = act(engine, s, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    const ffeC = act(engine, s, { type: 'oba.advanceFfe', moduleId: 'oba1' });
    s = ffeC.state;
    expect(obaState(engine.env(s), 'oba1').ffeStage).toBe('FFE:C');
    expect(ffeC.events.some((e) => e.type === 'sk1.fire.attack')).toBe(false);

    // Phase 5 (PFPh): Advance FFE:C -> removed (ffeHex cleared, access lost)
    s = advanceTo(engine, s, 'PFPh', 'am');
    s = act(engine, s, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    const removed = act(engine, s, { type: 'oba.advanceFfe', moduleId: 'oba1' });
    s = removed.state;
    const stEnd = obaState(engine.env(s), 'oba1');
    expect(stEnd.ffeStage).toBeUndefined();
    expect(stEnd.ffeHex).toBeUndefined();
    expect(stEnd.access).toBe(false);
  });

  it('Smoke OBA places fresh +3 Smoke across all 7 blast hexes, and WP OBA places WP + triggers WP NMC across all 7 blast hexes (C1.71)', () => {
    // 1. Smoke OBA
    const { engine: eSmoke, state: sm0 } = makeGame(
      [DEFAULT_RADIO_MOD],
      [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }],
      { startPhase: 'PFPh', dice: [3, 3, 1, ...WIND_CALM, 3, 3] },
    );
    let sm = act(eSmoke, sm0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    sm = act(eSmoke, sm, { type: 'oba.access', moduleId: 'oba1' }).state;
    sm = act(eSmoke, sm, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'SMOKE' }).state;
    sm = advanceTo(eSmoke, sm, 'DFPh', 'ge');
    sm = act(eSmoke, sm, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    sm = act(eSmoke, sm, { type: 'oba.convertFfe', moduleId: 'oba1', mission: 'SMOKE' }).state;

    const smokeHexes = blastHexes(eSmoke.env(sm), 'uF6');
    expect(smokeHexes.length).toBe(7);
    for (const h of smokeHexes) {
      expect(smokeIn(eSmoke.env(sm), h)).toBe(true);
      expect(smokeDrm(eSmoke.env(sm), h)).toBe(3);
    }

    // 2. WP OBA places WP in all 7 blast hexes and runs WP NMC on enemy squads
    const { engine: eWp, state: wp0 } = makeGame(
      [DEFAULT_RADIO_MOD],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF6' },
        { id: 'g2', def: 'ge.467', side: 'ge', hex: 'uF5' },
      ],
      { startPhase: 'PFPh', dice: [3, 3, 1, ...WIND_CALM, 3, 3, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6] },
    );
    let ws = act(eWp, wp0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    ws = act(eWp, ws, { type: 'oba.access', moduleId: 'oba1' }).state;
    ws = act(eWp, ws, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'WP' }).state;
    ws = advanceTo(eWp, ws, 'DFPh', 'ge');
    ws = act(eWp, ws, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    const wpRes = act(eWp, ws, { type: 'oba.convertFfe', moduleId: 'oba1', mission: 'WP' });
    ws = wpRes.state;

    const wpHexes = blastHexes(eWp.env(ws), 'uF6');
    expect(wpHexes.length).toBe(7);
    for (const h of wpHexes) {
      expect(wpAt(eWp.env(ws), h).length).toBe(1);
    }
    expect(isBroken(ws.pieces['g1']!)).toBe(true);
    expect(isBroken(ws.pieces['g2']!)).toBe(true);
    expect(wpRes.events.filter((e) => e.type === 'sk1.check').length).toBeGreaterThanOrEqual(2);
  });

  it('Harassing Fire (C1.72) uses reduced FP across the blast area, and oba.cancel cleanly cancels SR or FFE (C1.35)', () => {
    expect(obaFfeFp(DEFAULT_RADIO_MOD, 'HE')).toBe(16);
    expect(obaFfeFp(DEFAULT_RADIO_MOD, 'HARASSING')).toBe(8);
    expect(obaFfeFp(DEFAULT_RADIO_MOD, 'SMOKE')).toBe(0);
    expect(obaFfeFp(DEFAULT_RADIO_MOD, 'WP')).toBe(0);

    const { engine, state: s0 } = makeGame(
      [DEFAULT_RADIO_MOD],
      [
        { id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'uF6' },
      ],
      { startPhase: 'PFPh', dice: [3, 3, 1, ...WIND_CALM, 3, 3, 5, 5] },
    );
    let s = act(engine, s0, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    s = act(engine, s, { type: 'oba.access', moduleId: 'oba1' }).state;
    s = act(engine, s, { type: 'oba.placeAr', moduleId: 'oba1', hex: 'uF6', mission: 'HARASSING' }).state;
    s = advanceTo(engine, s, 'DFPh', 'ge');
    s = act(engine, s, { type: 'oba.contact', moduleId: 'oba1', observer: 'obs' }).state;
    const hfRes = act(engine, s, { type: 'oba.convertFfe', moduleId: 'oba1', mission: 'HARASSING' });
    s = hfRes.state;

    const atk = hfRes.events.find((e) => e.type === 'sk1.fire.attack');
    expect(atk).toBeDefined();
    expect((atk?.payload as { column: number }).column).toBe(8);

    // Cancel FFE -> clears ffeHex/ffeStage and loses Battery Access (C1.35)
    s = act(engine, s, { type: 'oba.cancel', moduleId: 'oba1' }).state;
    const stAfterCancel = obaState(engine.env(s), 'oba1');
    expect(stAfterCancel.ffeHex).toBeUndefined();
    expect(stAfterCancel.ffeStage).toBeUndefined();
    expect(stAfterCancel.access).toBe(false);
    expect(s.ext[OBA_EXT]).toBeDefined();

    // Verify smoke/WP capability checks on a battery without smoke/WP
    const heOnly: ObaModuleConfig = { ...DEFAULT_RADIO_MOD, id: 'heOnly', smoke: false, wp: false };
    const { engine: eHe, state: h0 } = makeGame([heOnly], [{ id: 'obs', def: 'am.L91', side: 'am', hex: 'uF4' }], {
      startPhase: 'PFPh',
      dice: [3, 3],
    });
    let hs = act(eHe, h0, { type: 'oba.contact', moduleId: 'heOnly', observer: 'obs' }).state;
    hs = act(eHe, hs, { type: 'oba.access', moduleId: 'heOnly' }).state;
    expect(obaArIllegal(eHe.env(hs), 'am', 'heOnly', 'uF6', 'SMOKE')).toContain('Smoke capability');
    expect(obaArIllegal(eHe.env(hs), 'am', 'heOnly', 'uF6', 'WP')).toContain('WP capability');
  });
});
