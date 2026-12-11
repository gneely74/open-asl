import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, RuleModule } from '@asl/engine';
import { aslConcealmentModules, aslCoreModules, piecesModule, turnModule, type HexTerrainSpec, type ScenarioDef } from '../../src';
import { sk1CoreModules } from '../../src/sk1';
import { sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { concealmentModule } from '../../src/sk4/concealment';
import {
  HW_MF,
  HW_MF_WOUNDED_SMC,
  HW_TAG,
  hwCandidates,
  hwDeclareIllegal,
  hwState,
  hwStepIllegal,
  isHwUnit,
} from '../../src/asl/humanWave';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/* Full ASL Human Wave (ASLRB A25.23–A25.234). */

const ASL_HW: RuleModule[] = [
  piecesModule,
  turnModule,
  ...sk1CoreModules,
  ...sk2CoreModules,
  ...sk3CoreModules,
  concealmentModule,
  ...aslCoreModules,
];

const RU_GE: Partial<ScenarioDef> = {
  firstSide: 'ru',
  sides: [
    { side: 'ru', name: 'Russian', nationality: 'ru', elr: 3 },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
};

const GE_RU: Partial<ScenarioDef> = { ...RU_GE, firstSide: 'ge' };

/** Standard valid 3-hex Russian chain (yI5, yJ5, yK5: 6 squads + 1 leader) facing a German squad in yJ2. */
function validChainPieces(extra: PieceSpec[] = []): PieceSpec[] {
  return [
    { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yI5', tags: { concealed: true } },
    { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yI5' },
    { id: 'r3', def: 'ru.447', side: 'ru', hex: 'yJ5' },
    { id: 'r4', def: 'ru.447', side: 'ru', hex: 'yJ5' },
    { id: 'l1', def: 'ru.L81', side: 'ru', hex: 'yJ5' },
    { id: 'r5', def: 'ru.447', side: 'ru', hex: 'yK5' },
    { id: 'r6', def: 'ru.447', side: 'ru', hex: 'yK5' },
    { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yJ2' },
    ...extra,
  ];
}

const CHAIN_UNITS = ['r1', 'r2', 'r3', 'r4', 'l1', 'r5', 'r6'];

function makeHwGame(
  pieces: PieceSpec[],
  opts: {
    scenario?: Partial<ScenarioDef>;
    terrain?: Record<string, HexTerrainSpec>;
    startPhase?: string;
    dice?: number[];
  } = {},
) {
  return makeEngine({
    board: 'y',
    scenario: opts.scenario ?? RU_GE,
    modules: ASL_HW,
    startPhase: opts.startPhase ?? 'MPh',
    pieces,
    ...(opts.terrain ? { terrain: opts.terrain } : {}),
    ...(opts.dice ? { dice: opts.dice } : {}),
  });
}

function passAllFirstFire(engine: Engine, state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 30; i++) {
    const d = engine.currentDecision(s);
    if (!d || d.kind !== 'firstFire') break;
    s = act(engine, s, { type: 'defPass', side: d.owner }).state;
  }
  return s;
}

describe('A25.23: Human Wave declaration', () => {
  it('declares a valid 3-hex Russian Human Wave, drops concealment, grants 8 MF (3 wounded), and adds +1 morale', () => {
    const pieces = validChainPieces([{ id: 'l2', def: 'ru.L91', side: 'ru', hex: 'yK5', tags: { wounds: 1 } }]);
    const units = [...CHAIN_UNITS, 'l2'];
    const { engine, state } = makeHwGame(pieces);

    expect(hwDeclareIllegal(engine.env(state), 'ru', 'yJ2', units)).toBeNull();
    expect(engine.env(state).query('unit.morale', { unit: 'r1' }, 0)).toBe(7);

    const t = act(engine, state, { type: 'hw.declare', target: 'yJ2', units });
    const s = t.state;
    const st = hwState(engine.env(s));

    expect(st).toBeDefined();
    expect(st!.impulse).toBe(1);
    expect(st!.allowance['r1']).toBe(HW_MF);
    expect(st!.allowance['l1']).toBe(HW_MF);
    expect(st!.allowance['l2']).toBe(HW_MF_WOUNDED_SMC);

    // Concealment dropped, `hw` tag set, +1 morale while unbroken, Lax for Ambush.
    expect(s.pieces['r1']!.tags['concealed']).toBeUndefined();
    for (const u of units) expect(isHwUnit(s.pieces[u]!)).toBe(true);
    expect(engine.env(s).query('unit.morale', { unit: 'r1' }, 0)).toBe(8);
    expect(engine.env(s).query('cc.ambushDrm', { hex: 'yJ2', side: 'ru', units: ['r1'] }, 0)).toBe(1);
  });

  it('rejects non-Russian declarations', () => {
    const pieces: PieceSpec[] = [
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yI5' },
      { id: 'g2', def: 'ge.467', side: 'ge', hex: 'yI5' },
      { id: 'g3', def: 'ge.467', side: 'ge', hex: 'yJ5' },
      { id: 'g4', def: 'ge.467', side: 'ge', hex: 'yJ5' },
      { id: 'gl', def: 'ge.L81', side: 'ge', hex: 'yJ5' },
      { id: 'g5', def: 'ge.467', side: 'ge', hex: 'yK5' },
      { id: 'g6', def: 'ge.467', side: 'ge', hex: 'yK5' },
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yJ2' },
    ];
    const { engine, state } = makeHwGame(pieces, { scenario: GE_RU });
    const why = hwDeclareIllegal(engine.env(state), 'ge', 'yJ2', ['g1', 'g2', 'g3', 'g4', 'gl', 'g5', 'g6']);
    expect(why).toMatch(/Russian Infantry/);
  });

  it('rejects < 3 hex chain, non-contiguous chain, < 2 MMC/hex average, missing leader, over-IPC, and Guards', () => {
    // < 3 hexes (only yI5 and yJ5).
    const base = makeHwGame(validChainPieces());
    expect(hwDeclareIllegal(base.engine.env(base.state), 'ru', 'yJ2', ['r1', 'r2', 'r3', 'r4', 'l1'])).toMatch(/at least 3/);

    // Non-contiguous chain (yH5, yJ5, yL5).
    const gap = makeHwGame([
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yH5' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yH5' },
      { id: 'r3', def: 'ru.447', side: 'ru', hex: 'yJ5' },
      { id: 'r4', def: 'ru.447', side: 'ru', hex: 'yJ5' },
      { id: 'l1', def: 'ru.L81', side: 'ru', hex: 'yJ5' },
      { id: 'r5', def: 'ru.447', side: 'ru', hex: 'yL5' },
      { id: 'r6', def: 'ru.447', side: 'ru', hex: 'yL5' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yJ2' },
    ]);
    expect(hwDeclareIllegal(gap.engine.env(gap.state), 'ru', 'yJ2', CHAIN_UNITS)).toMatch(/contiguous/);

    // < 2 MMC/hex average (only 5 MMC across 3 hexes).
    expect(hwDeclareIllegal(base.engine.env(base.state), 'ru', 'yJ2', ['r1', 'r2', 'r3', 'r4', 'l1', 'r5'])).toMatch(/average of at least 2 MMC/);

    // Missing leader.
    expect(hwDeclareIllegal(base.engine.env(base.state), 'ru', 'yJ2', ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'])).toMatch(/leader/);

    // Carrying > IPC (MMG is 5 PP, squad IPC is 3).
    const heavy = makeHwGame(validChainPieces([{ id: 'sw1', def: 'ru.MMG', side: 'ru', heldBy: 'r1' }]));
    expect(hwDeclareIllegal(heavy.engine.env(heavy.state), 'ru', 'yJ2', CHAIN_UNITS)).toMatch(/IPC/);

    // Guard unit.
    const guardPieces = validChainPieces();
    guardPieces[0] = { ...guardPieces[0]!, tags: { guard: true } };
    const guard = makeHwGame(guardPieces);
    expect(hwDeclareIllegal(guard.engine.env(guard.state), 'ru', 'yJ2', CHAIN_UNITS)).toMatch(/Guard/);
  });

  it('rejects chain adjacent to enemy, target > 8 hexes away, or target out of LOS', () => {
    // Enemy adjacent to yJ5 (in yJ4).
    const adj = makeHwGame(validChainPieces([{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'yJ4' }]));
    expect(hwDeclareIllegal(adj.engine.env(adj.state), 'ru', 'yJ2', CHAIN_UNITS)).toMatch(/ADJACENT to an enemy/);

    // Target > 8 hexes away (yS5 is 9+ hexes from yI5/yJ5/yK5).
    const farPieces = validChainPieces().filter((p) => p.id !== 'g1');
    farPieces.push({ id: 'gFar', def: 'ge.467', side: 'ge', hex: 'yT5' });
    const far = makeHwGame(farPieces);
    expect(hwDeclareIllegal(far.engine.env(far.state), 'ru', 'yT5', CHAIN_UNITS)).toMatch(/within 8 hexes/);

    // Target out of LOS (woods wall across row 3).
    const blocked = makeHwGame(validChainPieces(), {
      terrain: {
        yI3: { terrain: 'woods' },
        yJ3: { terrain: 'woods' },
        yK3: { terrain: 'woods' },
        yI4: { terrain: 'woods' },
        yJ4: { terrain: 'woods' },
        yK4: { terrain: 'woods' },
      },
    });
    expect(hwDeclareIllegal(blocked.engine.env(blocked.state), 'ru', 'yJ2', CHAIN_UNITS)).toMatch(/LOS/);
  });
});

describe('A25.231–A25.234: Human Wave Impulse movement, A25.2322, Range counter, and end conditions', () => {
  it('advances all units per Impulse, opens DFF windows at Impulse end, enforces A25.2322, and ends HW on enemy entry', () => {
    // Target is in yJ3 (2 hexes north of yJ5).
    const pieces = validChainPieces().map((p) => (p.id === 'g1' ? { ...p, hex: 'yJ3' } : p));
    const { engine, state } = makeHwGame(pieces);

    let s = act(engine, state, { type: 'hw.declare', target: 'yJ3', units: CHAIN_UNITS }).state;
    expect(hwState(engine.env(s))!.impulse).toBe(1);

    // Impulse 1: step all 7 units one hex north (yI5->yI4, yJ5->yJ4, yK5->yK4).
    const imp1Steps: [string, string][] = [
      ['r1', 'yI4'],
      ['r2', 'yI4'],
      ['r3', 'yJ4'],
      ['r4', 'yJ4'],
      ['l1', 'yJ4'],
      ['r5', 'yK4'],
      ['r6', 'yK4'],
    ];
    for (const [unit, to] of imp1Steps) {
      s = act(engine, s, { type: 'hw.step', unit, to }).state;
    }

    // After all units step in Impulse 1, Impulse-end DFF window opens for DEFENDER ('ge').
    expect(engine.currentDecision(s)?.kind).toBe('firstFire');
    expect(engine.currentDecision(s)?.owner).toBe('ge');
    expect(hwState(engine.env(s))!.spent['r1']).toBe(1);

    // DEFENDER passes all Impulse 1 DFF windows -> Impulse 2 begins.
    s = passAllFirstFire(engine, s);
    expect(hwState(engine.env(s))!.impulse).toBe(2);

    // A25.2322: r3 started in yJ5 and moved to yJ4. It cannot re-enter yJ5 OR enter yI5/yK5 (adjacent to yJ5).
    expect(hwStepIllegal(engine.env(s), 'r3', 'yJ5')).toMatch(/A25\.2322/);
    expect(hwStepIllegal(engine.env(s), 'r3', 'yI5')).toMatch(/A25\.2322/);
    expect(hwStepIllegal(engine.env(s), 'r3', 'yK5')).toMatch(/A25\.2322/);

    // A25.233: r3 is in yJ4, adjacent to enemy-occupied Forward Location yJ3 (devoid of armed friendly).
    // It MUST enter yJ3 (cannot step to empty Forward hex yI4 or yK4).
    expect(hwStepIllegal(engine.env(s), 'r3', 'yI4')).toMatch(/A25\.233/);
    expect(hwStepIllegal(engine.env(s), 'r3', 'yJ3')).toBeNull();

    // Impulse 2: step units into yJ3 (and flanks forward).
    s = act(engine, s, { type: 'hw.step', unit: 'r3', to: 'yJ3' }).state;
    expect(s.hexMarkers['yJ3']?.['cc']).toBe(true);
    // Once r3 (an armed friendly) is in yJ3, r4 is no longer forced into yJ3 if it chooses another Forward hex,
    // or it can enter yJ3 as well.
    s = act(engine, s, { type: 'hw.step', unit: 'r4', to: 'yJ3' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'l1', to: 'yJ3' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'r1', to: 'yI3' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'r2', to: 'yI3' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'r5', to: 'yK3' }).state;
    s = act(engine, s, { type: 'hw.step', unit: 'r6', to: 'yK3' }).state;

    // Pass Impulse 2 DFF -> Impulse 3 begins: r3, r4, l1 leave HW because they start in enemy Location yJ3 (A25.234).
    s = passAllFirstFire(engine, s);
    const st3 = hwState(engine.env(s))!;
    expect(st3.impulse).toBe(3);
    expect(st3.units).not.toContain('r3');
    expect(st3.units).not.toContain('r4');
    expect(st3.units).not.toContain('l1');
    expect(st3.units).toEqual(['r1', 'r2', 'r5', 'r6']);
  });

  it('tracks A25.2321 Range counter when increasing distance to the HW grain and clears it when decreasing', () => {
    const pieces = validChainPieces().map((p) => (p.id === 'g1' ? { ...p, hex: 'yJ1' } : p));
    const { engine, state } = makeHwGame(pieces);
    let s = act(engine, state, { type: 'hw.declare', target: 'yJ1', units: CHAIN_UNITS }).state;

    // Grain is column J ('q' axis through yJ1). r3 starts on the grain at yJ5 (q dist 0).
    // Stepping NW to yI5 (adjacent to yJ5, forward-flank) increases distance from grain (0 -> 1) and marks r3.
    s = act(engine, s, { type: 'hw.step', unit: 'r3', to: 'yI5' }).state;
    expect(hwState(engine.env(s))!.rangeMarked).toContain('r3');

    // Finish Impulse 1 for the other units.
    for (const [unit, to] of [
      ['r1', 'yI4'],
      ['r2', 'yI4'],
      ['r4', 'yJ4'],
      ['l1', 'yJ4'],
      ['r5', 'yK4'],
      ['r6', 'yK4'],
    ] as [string, string][]) {
      s = act(engine, s, { type: 'hw.step', unit, to }).state;
    }
    s = passAllFirstFire(engine, s);

    // In Impulse 2, r3 is at yI5 (grain dist 1) and rangeMarked. Stepping NW to yH4 (grain dist 2) is barred by A25.2321.
    expect(hwStepIllegal(engine.env(s), 'r3', 'yH4')).toMatch(/A25\.2321/);
    // Stepping NE to yJ4 is barred by A25.2322 (yJ4 is adjacent to yJ5), so step N to yI4 (same grain dist 1),
    // then in Impulse 3 step NE to yJ3 (grain dist 0 < 1) which clears rangeMarked!
    s = act(engine, s, { type: 'hw.step', unit: 'r3', to: 'yI4' }).state;
    expect(hwState(engine.env(s))!.rangeMarked).toContain('r3');
    for (const [unit, to] of [
      ['r1', 'yI3'],
      ['r2', 'yI3'],
      ['r4', 'yJ3'],
      ['l1', 'yJ3'],
      ['r5', 'yK3'],
      ['r6', 'yK3'],
    ] as [string, string][]) {
      s = act(engine, s, { type: 'hw.step', unit, to }).state;
    }
    s = passAllFirstFire(engine, s);

    // Impulse 3: r3 at yI4 (left yJ5, yI5) steps NE to yJ3 (grain dist 0 < 1) -> clears rangeMarked!
    expect(hwStepIllegal(engine.env(s), 'r3', 'yJ3')).toBeNull();
    s = act(engine, s, { type: 'hw.step', unit: 'r3', to: 'yJ3' }).state;
    expect(hwState(engine.env(s))!.rangeMarked).not.toContain('r3');
  });

  it('ends the Human Wave when all units exhaust their 8 MF and resumes the MPh', () => {
    // Woods terrain (2 MF per hex) across rows 4, 3, 2, 1 (4 Impulses * 2 MF = 8 MF) with enemy in yJ1.
    const terrain: Record<string, HexTerrainSpec> = {};
    for (const col of ['I', 'J', 'K']) {
      for (const row of [4, 3, 2]) {
        terrain[`y${col}${row}`] = { terrain: 'woods' };
      }
    }
    // Use yI6, yJ6, yK6 -> enemy at yJ1 (distance 5, in LOS because woods are only on rows 4,3,2? Wait: woods block LOS!).
    // Instead put woods on yI4, yI3, yI2, yI1 and open ground on J column so LOS is clear from yJ6 to yJ1!
    const openLosTerrain: Record<string, HexTerrainSpec> = {
      yI5: { terrain: 'woods' },
      yI4: { terrain: 'woods' },
      yI3: { terrain: 'woods' },
      yI2: { terrain: 'woods' },
      yI1: { terrain: 'woods' },
    };
    const pieces: PieceSpec[] = [
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yI6' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yI6' },
      { id: 'r3', def: 'ru.447', side: 'ru', hex: 'yJ6' },
      { id: 'r4', def: 'ru.447', side: 'ru', hex: 'yJ6' },
      { id: 'l1', def: 'ru.L81', side: 'ru', hex: 'yJ6' },
      { id: 'r5', def: 'ru.447', side: 'ru', hex: 'yK6' },
      { id: 'r6', def: 'ru.447', side: 'ru', hex: 'yK6' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yJ1' },
    ];
    const { engine, state } = makeHwGame(pieces, { terrain: openLosTerrain });
    let s = act(engine, state, { type: 'hw.declare', target: 'yJ1', units: CHAIN_UNITS }).state;

    // 4 Impulses of 2 MF (because r1/r2 enter woods at 2 MF, every HW unit is charged the Impulse max of 2 MF -> 8 MF total!).
    for (const row of [5, 4, 3, 2]) {
      for (const [unit, col] of [
        ['r1', 'I'],
        ['r2', 'I'],
        ['r3', 'J'],
        ['r4', 'J'],
        ['l1', 'J'],
        ['r5', 'K'],
        ['r6', 'K'],
      ] as [string, string][]) {
        s = act(engine, s, { type: 'hw.step', unit, to: `y${col}${row}` }).state;
      }
      s = passAllFirstFire(engine, s);
    }

    // All units have spent 8 MF -> Human Wave ended and MPh resumed!
    expect(hwState(engine.env(s))).toBeUndefined();
    expect(s.phase).toBe('MPh');
    expect(engine.currentDecision(s)?.kind).toBe('phase');
    expect(engine.currentDecision(s)?.owner).toBe('ru');
    expect(engine.validate(s, { type: 'endPhase', side: 'ru', decisionId: engine.currentDecision(s)!.id } as Action)).toBeNull();
  });

  it('keeps +1 morale through the Player Turn and clears the hw tag when the Player Turn ends', () => {
    // Use 4 Impulses of 2 MF to finish HW, then advance phases through CCPh.
    const terrain: Record<string, HexTerrainSpec> = {
      yI5: { terrain: 'woods' },
      yI4: { terrain: 'woods' },
      yI3: { terrain: 'woods' },
      yI2: { terrain: 'woods' },
    };
    const pieces: PieceSpec[] = [
      { id: 'r1', def: 'ru.447', side: 'ru', hex: 'yI6' },
      { id: 'r2', def: 'ru.447', side: 'ru', hex: 'yI6' },
      { id: 'r3', def: 'ru.447', side: 'ru', hex: 'yJ6' },
      { id: 'r4', def: 'ru.447', side: 'ru', hex: 'yJ6' },
      { id: 'l1', def: 'ru.L81', side: 'ru', hex: 'yJ6' },
      { id: 'r5', def: 'ru.447', side: 'ru', hex: 'yK6' },
      { id: 'r6', def: 'ru.447', side: 'ru', hex: 'yK6' },
      { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yJ1' },
    ];
    const { engine, state } = makeHwGame(pieces, { terrain });
    let s = act(engine, state, { type: 'hw.declare', target: 'yJ1', units: CHAIN_UNITS }).state;

    for (const row of [5, 4, 3, 2]) {
      for (const [unit, col] of [
        ['r1', 'I'],
        ['r2', 'I'],
        ['r3', 'J'],
        ['r4', 'J'],
        ['l1', 'J'],
        ['r5', 'K'],
        ['r6', 'K'],
      ] as [string, string][]) {
        s = act(engine, s, { type: 'hw.step', unit, to: `y${col}${row}` }).state;
      }
      s = passAllFirstFire(engine, s);
    }

    // HW is over, still in Russian MPh -> +1 morale and `hw` tag persist.
    expect(hwState(engine.env(s))).toBeUndefined();
    expect(isHwUnit(s.pieces['r3']!)).toBe(true);
    expect(engine.env(s).query('unit.morale', { unit: 'r3' }, 0)).toBe(8);

    // Advance through MPh -> DFPh -> AFPh -> RtPh -> APh -> CCPh -> end of Player Turn (ge RPh).
    for (let i = 0; i < 20 && s.attacker === 'ru'; i++) {
      const d = engine.currentDecision(s)!;
      if (s.phase === 'AFPh' || s.phase === 'CCPh') {
        expect(isHwUnit(s.pieces['r3']!)).toBe(true);
        expect(engine.env(s).query('unit.morale', { unit: 'r3' }, 0)).toBe(8);
      }
      if (d.kind === 'phase') {
        s = act(engine, s, { type: 'endPhase', side: d.owner }).state;
      } else {
        const legal = engine.legalActions(s, d.owner);
        const next = legal.find((a) => /pass|done|skip|end/i.test(a.type)) ?? legal.find((a) => a.type !== 'concede')!;
        s = engine.submit(s, next).state;
      }
    }

    // After CCPh ends (new Player Turn), `hw` tag and +1 morale are gone.
    expect(s.attacker).toBe('ge');
    expect(isHwUnit(s.pieces['r3']!)).toBe(false);
    expect(s.pieces['r3']!.tags[HW_TAG]).toBeUndefined();
    expect(engine.env(s).query('unit.morale', { unit: 'r3' }, 0)).toBe(7);
  });

  it('grants pin immunity and HoB exemption while in an active Human Wave', () => {
    const pieces = validChainPieces();
    // Force an attack DR 5 (NMC on 4 FP from g1 in yJ2 at r3 in yJ4 at range 2) and MC DR 1+1 (Original 2 -> would trigger HoB!).
    const { engine, state } = makeHwGame(pieces, { dice: [2, 3, 1, 1] });
    let s = act(engine, state, { type: 'hw.declare', target: 'yJ2', units: CHAIN_UNITS }).state;

    // Step all units north 1 hex.
    for (const [unit, to] of [
      ['r1', 'yI4'],
      ['r2', 'yI4'],
      ['r3', 'yJ4'],
      ['r4', 'yJ4'],
      ['l1', 'yJ4'],
      ['r5', 'yK4'],
      ['r6', 'yK4'],
    ] as [string, string][]) {
      s = act(engine, s, { type: 'hw.step', unit, to }).state;
    }

    // First Fire window opens on yI4 first; switch to yJ4 via hw.window and fire g1 at yJ4!
    expect(engine.currentDecision(s)?.kind).toBe('firstFire');
    s = act(engine, s, { type: 'hw.window', hex: 'yJ4', side: 'ge' }).state;
    const fire = act(engine, s, {
      type: 'defFire',
      side: 'ge',
      decl: { units: ['g1'], sw: [], target: 'yJ4' },
    });
    // Original 2 on MC did NOT trigger Heat of Battle while in active HW.
    expect(fire.events.filter((e) => e.type === 'asl.hob')).toEqual([]);

    // Also test pin immunity: PTC (DR 6 on 4 FP) at r3 in active HW does not pin r3.
    const ptcGame = makeHwGame(validChainPieces(), { dice: [3, 3, 6, 6] });
    let ps = act(ptcGame.engine, ptcGame.state, { type: 'hw.declare', target: 'yJ2', units: CHAIN_UNITS }).state;
    for (const [unit, to] of [
      ['r1', 'yI4'],
      ['r2', 'yI4'],
      ['r3', 'yJ4'],
      ['r4', 'yJ4'],
      ['l1', 'yJ4'],
      ['r5', 'yK4'],
      ['r6', 'yK4'],
    ] as [string, string][]) {
      ps = act(ptcGame.engine, ps, { type: 'hw.step', unit, to }).state;
    }
    ps = act(ptcGame.engine, ps, { type: 'hw.window', hex: 'yJ4', side: 'ge' }).state;
    const ptcFire = act(ptcGame.engine, ps, {
      type: 'defFire',
      side: 'ge',
      decl: { units: ['g1'], sw: [], target: 'yJ4' },
    });
    expect(ptcFire.state.pieces['r3']!.tags['pinned']).toBeUndefined();
    expect(hwCandidates(ptcGame.engine.env(ps), 'r3')).toEqual([]);
  });

  it('does not leak mid-step firstFire decisions when concealed enemy units have LOS (layer > 900)', () => {
    const fullWithCz: RuleModule[] = [
      piecesModule,
      turnModule,
      ...sk1CoreModules,
      ...sk2CoreModules,
      ...sk3CoreModules,
      ...aslCoreModules,
      ...aslConcealmentModules,
    ];
    const pieces = validChainPieces([{ id: 'g2', def: 'ge.467', side: 'ge', hex: 'yL2', tags: { concealed: true } }]);
    const { engine, state } = makeEngine({
      board: 'y',
      scenario: RU_GE,
      modules: fullWithCz,
      startPhase: 'MPh',
      pieces,
    });
    let s = act(engine, state, { type: 'hw.declare', target: 'yJ2', units: CHAIN_UNITS }).state;
    // Step r1 alone — no firstFire decision may be pushed onto the decision stack mid-Impulse.
    s = act(engine, s, { type: 'hw.step', unit: 'r1', to: 'yI4' }).state;
    expect(s.decisions.filter((d) => d.kind === 'firstFire')).toEqual([]);
    expect(s.decisions).toHaveLength(1);
    expect(engine.currentDecision(s)?.kind).toBe('phase');
  });
});
