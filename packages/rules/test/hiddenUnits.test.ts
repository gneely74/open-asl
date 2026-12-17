import { describe, expect, it } from 'vitest';
import type { Engine, GameState } from '@asl/engine';
import { controlState, hiddenUnitsModule, hideIllegal, isVisibleTo, redactState, sk2CoreModules } from '../src';
import { sk3CoreModules } from '../src/sk3';
import { vehicleEntryCost } from '../src/sk3/vehicleMove';
import { GE_VS_BR, RU_VS_GE, act, makeEngine, type PieceSpec } from './fixtures';

/*
 * Hidden units by special rule (S23 SSR 1): any unit of the side may set up hidden with its weapons in
 * a non-Open Ground hex; it is placed on the map when it fires or moves, or when an enemy unit enters or
 * tries to enter its hex; enemy Infantry trying to enter in the MPh is turned back.
 */

const SSR = { module: 'hidden-units', params: { side: 'br', notOpenGround: true, rule: 'SSR 1' }, text: 'SSR 1' };
const extra = [...sk2CoreModules, hiddenUnitsModule];
const WOODS = { yM5: { terrain: 'woods' } };
const hiddenSquad: PieceSpec[] = [
  { id: 'b1', def: 'br.458', side: 'br', hex: 'yM5', tags: { hip: true } },
  { id: 'lmg', def: 'br.LMG', side: 'br', heldBy: 'b1', tags: { hip: true } },
];
const game = (pieces: PieceSpec[], startPhase: string, firstSide = 'ge', dice: number[] = []) =>
  makeEngine({ scenario: { ...GE_VS_BR, firstSide, ssr: [SSR] }, extra, terrain: WOODS, startPhase, pieces, dice });
const settle = (engine: Engine, state: GameState) => {
  let s = state;
  while (engine.currentDecision(s)?.kind === 'firstFire') s = act(engine, s, { type: 'defPass' }).state;
  return s;
};

describe('Hidden units (S23 SSR 1)', () => {
  it('may set up hidden only outside Open Ground; a Gun never on a paved road', () => {
    const { engine, state } = makeEngine({
      scenario: { ...GE_VS_BR, ssr: [SSR] },
      extra,
      terrain: { ...WOODS, yK5: { terrain: 'open', features: ['road:paved'] } as never, yK6: { terrain: 'woods', features: ['road:paved'] } as never },
      pieces: [
        { id: 'b1', def: 'br.458', side: 'br', hex: 'yA1' },
        { id: 'c', def: 'br.228c', side: 'br', hex: 'yA2' },
        { id: 'g', def: 'br.AT57L', side: 'br', heldBy: 'c' },
      ],
    });
    const env = engine.env(state);
    expect(hideIllegal(env, 'b1', 'yM5')).toBeNull();
    expect(hideIllegal(env, 'b1', 'yL5')).toMatch(/Open Ground/);
    expect(hideIllegal(env, 'c', 'yK6')).toMatch(/paved road/);
    expect(hideIllegal(env, 'g', 'yM5')).toMatch(/personnel/);
  });

  it('a hidden unit and its weapons are hidden from the other side only', () => {
    const { engine, state } = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yK5' }], 'MPh');
    const env = engine.env(state);
    for (const id of ['b1', 'lmg']) {
      expect(isVisibleTo(env, state.pieces[id]!, 'br')).toBe(true);
      expect(isVisibleTo(env, state.pieces[id]!, 'ge')).toBe(false);
    }
  });

  it('German Infantry trying to enter its hex in the MPh is turned back, and the unit is placed on the map', () => {
    const { engine, state } = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yL5' }], 'MPh');
    let s = act(engine, state, { type: 'move.start', units: ['e1'] }).state;
    const t = act(engine, s, { type: 'move.step', to: 'yM5' });
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'b1', hex: 'yM5', reason: 'entered' });
    expect(t.events.find((e) => e.type === 'sk2.hip.bounce')!.payload).toMatchObject({ hex: 'yM5', gun: null });
    expect(t.state.pieces['e1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
    expect(t.state.pieces['b1']!.tags['hip']).toBeUndefined();
    expect(t.state.pieces['lmg']!.tags['hip']).toBeUndefined();
    s = settle(engine, t.state);
    expect(engine.legalActions(s, 'ge').some((a) => a.type === 'move.step')).toBe(false);
  });

  it('fire at its hex is Area Fire (half FP), and a miss leaves it hidden to fire normally in its own Player Turn (SK4 6.4, ASLRB A12.3)', () => {
    // Two 4-6-7s at range 2: 8 FP, halved to the 4 column. DR 7 +1 woods = 8: a NMC on the 8 column, nothing on the 4.
    const { engine, state } = game(
      [...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yK5' }, { id: 'e2', def: 'ge.467', side: 'ge', hex: 'yK5' }],
      'PFPh',
      'ge',
      [3, 4, 6, 6],
    );
    const t = act(engine, state, { type: 'fire', decl: { units: ['e1', 'e2'], sw: [], target: 'yM5' } });
    expect(t.events.find((e) => e.type === 'sk1.fire.result')!.payload).toMatchObject({ unit: 'b1', result: { kind: 'none' }, finalDr: 8 });
    expect(t.state.pieces['b1']!.tags['hip']).toBe(true);
    // On into the British Player Turn: still hidden, it Prep Fires normally and is placed on the map.
    let s = t.state;
    for (let i = 0; i < 60 && s.attacker === 'ge'; i++) {
      const d = engine.currentDecision(s)!;
      s = act(engine, s, d.kind === 'phase' ? { type: 'endPhase' } : { type: 'defPass' }).state;
    }
    while (s.phase !== 'PFPh') s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.pieces['b1']!.tags['hip']).toBe(true);
    const f = act(engine, s, { type: 'fire', decl: { units: ['b1'], sw: ['lmg'], target: 'yK5' } });
    expect(f.events.find((e) => e.type === 'sk1.fire.attack')!.payload).toMatchObject({ fp: 6 });
    expect(f.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'b1', reason: 'fire' });
  });

  it('an attack with a result on it places it on the map with the SW it holds (ASLRB A12.3)', () => {
    // Two 4-6-7s at range 2: 8 FP, halved to the 4 column. DR 1+2 +1 woods = 4: a result; its MC 1+1 passes.
    const { engine, state } = game(
      [...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yK5' }, { id: 'e2', def: 'ge.467', side: 'ge', hex: 'yK5' }],
      'PFPh',
      'ge',
      [1, 2, 1, 1, 1, 1],
    );
    const t = act(engine, state, { type: 'fire', decl: { units: ['e1', 'e2'], sw: [], target: 'yM5' } });
    expect((t.events.find((e) => e.type === 'sk1.fire.result')!.payload as { result: { kind: string } }).result.kind).not.toBe('none');
    expect(t.state.pieces['b1']!.tags['hip']).toBeUndefined();
    expect(t.state.pieces['lmg']!.tags['hip']).toBeUndefined();
    const env = engine.env(t.state);
    expect(isVisibleTo(env, t.state.pieces['lmg']!, 'ge')).toBe(true);
    expect(redactState(engine, t.state, 'ge').pieces['lmg']).toBeDefined();
  });

  it('is placed on the map when it fires', () => {
    const { engine, state } = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yO5' }], 'PFPh', 'br', [6, 6]);
    const t = act(engine, state, { type: 'fire', decl: { units: ['b1'], sw: ['lmg'], target: 'yO5' } });
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'b1', reason: 'fire' });
    expect(t.state.pieces['b1']!.tags['hip']).toBeUndefined();
    expect(t.state.pieces['lmg']!.tags['hip']).toBeUndefined();
  });

  it('is placed on the map when it moves', () => {
    const { engine, state } = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yA1' }], 'MPh', 'br');
    const s = act(engine, state, { type: 'move.start', units: ['b1'] }).state;
    const t = act(engine, s, { type: 'move.step', to: 'yM6' });
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'b1', reason: 'moved' });
    expect(t.state.pieces['b1']!.tags['hip']).toBeUndefined();
  });

  it('a router may not enter its hex; an advance into it finds it', () => {
    const rout = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yL5', tags: { broken: true } }, { id: 'b2', def: 'br.457', side: 'br', hex: 'yK5' }], 'RtPh');
    const routs = rout.engine.legalActions(rout.state, 'ge').filter((a) => a.type === 'rout.step' && a['to'] === 'yM5' && !a['lowCrawl']);
    expect(routs.length).toBeGreaterThan(0);
    const t = act(rout.engine, rout.state, routs[0]!);
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ reason: 'entered' });
    expect(t.state.pieces['e1']!.loc).toEqual({ kind: 'eliminated' });
    const adv = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yL5' }], 'APh');
    const a = act(adv.engine, adv.state, { type: 'advance', units: ['e1'], to: 'yM5' });
    expect(a.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'b1', reason: 'advanced' });
    expect(a.state.hexMarkers['yM5']).toMatchObject({ cc: true, hipAmbush: 'br' });
  });

  it('a vehicle entering its hex finds it and carries on (only Infantry is turned back)', () => {
    const { engine, state } = makeEngine({
      scenario: { ...GE_VS_BR, ssr: [SSR] },
      extra: [...sk2CoreModules, ...sk3CoreModules, hiddenUnitsModule],
      terrain: { yM5: { terrain: 'orchard' } },
      startPhase: 'MPh',
      pieces: [...hiddenSquad, { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'yM6', tags: { vca: 0, ca: 0 } }],
    });
    let s = settle(engine, act(engine, state, { type: 'vmove.start', vehicle: 'pz' }).state);
    const t = act(engine, s, { type: 'move.step', to: 'yM5' });
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'b1', reason: 'entered' });
    expect(t.events.some((e) => e.type === 'sk2.hip.bounce')).toBe(false);
    s = settle(engine, t.state);
    expect(s.pieces['pz']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(s.pieces['b1']!.tags['hip']).toBeUndefined();
  });
});

/*
 * Hidden vehicles (ASLRB A12.3, LMA4 SSR 2 "ALL German units are to set up HIP"): a vehicle hides with its MGs and is
 * revealed when it starts, moves or turns, or an enemy enters its hex; in Open Ground a Good Order enemy that sees it
 * within 16 hexes finds it (as SK4 6.4 for a Gun).
 */
describe('Hidden vehicles (LMA4 SSR 2)', () => {
  const VSSR = { module: 'hidden-units', params: { side: 'ge', rule: 'SSR 2' }, text: 'SSR 2' };
  const hiddenPz: PieceSpec[] = [
    { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'yM5', tags: { vca: 0, ca: 0, hip: true } },
    { id: 'pz.cmg', def: 'ge.pzivf2.cmg', side: 'ge', heldBy: 'pz', tags: { hip: true } },
  ];
  const vgame = (pieces: PieceSpec[], startPhase: string, firstSide: string, terrain: Record<string, never> = WOODS as never) =>
    makeEngine({ scenario: { ...GE_VS_BR, firstSide, ssr: [VSSR] }, extra: [...sk2CoreModules, ...sk3CoreModules, hiddenUnitsModule], terrain, startPhase, pieces });

  it('may set up hidden, with its MGs hidden from the other side', () => {
    const { engine, state } = vgame([...hiddenPz, { id: 'b1', def: 'br.458', side: 'br', hex: 'yA1' }], 'MPh', 'br');
    const env = engine.env(state);
    expect(hideIllegal(env, 'pz', 'yM5')).toBeNull();
    for (const id of ['pz', 'pz.cmg']) expect(isVisibleTo(env, state.pieces[id]!, 'br')).toBe(false);
  });

  it('is revealed, with its MGs, when it starts its move', () => {
    const { engine, state } = vgame([...hiddenPz, { id: 'b1', def: 'br.458', side: 'br', hex: 'yA1' }], 'MPh', 'ge');
    const t = act(engine, state, { type: 'vmove.start', vehicle: 'pz' });
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'pz', reason: 'moved' });
    expect(t.state.pieces['pz']!.tags['hip']).toBeUndefined();
    expect(t.state.pieces['pz.cmg']!.tags['hip']).toBeUndefined();
  });

  it('turns back enemy Infantry trying to enter its hex, and is revealed', () => {
    const { engine, state } = vgame([...hiddenPz, { id: 'b1', def: 'br.458', side: 'br', hex: 'yL5' }], 'MPh', 'br');
    const s = act(engine, state, { type: 'move.start', units: ['b1'] }).state;
    const t = act(engine, s, { type: 'move.step', to: 'yM5' });
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'pz', reason: 'entered' });
    expect(t.state.pieces['b1']!.loc).toEqual({ kind: 'hex', hex: 'yL5' });
  });

  it('adds nothing to the MP of an enemy vehicle entering its hex, which finds it there (SK4 6.4, ASLRB A12.3)', () => {
    // The T-34 in yM6 has 1 MP left; the orchard yM5 costs it 1 MP, +1 for a vehicle already there (SK4 7.4). The
    // hidden PzIV is not on the map, so the entry costs what the Russian player can see, and finds it.
    const rgame = (pz: PieceSpec) =>
      makeEngine({
        scenario: { ...RU_VS_GE, firstSide: 'ru', ssr: [VSSR] },
        extra: [...sk2CoreModules, ...sk3CoreModules, hiddenUnitsModule],
        terrain: { yM5: { terrain: 'orchard' } },
        startPhase: 'MPh',
        pieces: [pz, { id: 't34', def: 'ru.T34M43', side: 'ru', hex: 'yM6', tags: { vca: 0, ca: 0 } }],
      });
    const withMpLeft = (engine: Engine, st: GameState): GameState => {
      const s1 = settle(engine, act(engine, st, { type: 'vmove.start', vehicle: 't34' }).state);
      // Having entered a hex already, so the minimum move (one hex at all its MP, SK4 3.3.2) is not open to it.
      const ms = s1.ext['sk1.move'] as { allowance: Record<string, number>; spent: Record<string, number> };
      return { ...s1, ext: { ...s1.ext, 'sk1.move': { ...ms, hexesEntered: 1, spent: { t34: ms.allowance['t34']! - 1 } } } };
    };
    const { engine, state } = rgame(hiddenPz[0]!);
    let s = withMpLeft(engine, state);
    const view = redactState(engine, s, 'ru');
    expect(view.pieces['pz']).toBeUndefined();
    const step = engine.legalActions(view, 'ru').find((a) => a.type === 'move.step' && a['to'] === 'yM5')!;
    expect(step).toBeDefined();
    // The true state agrees with the Russian view: no refusal that would give the hidden PzIV away.
    expect(engine.validate(s, step)).toBeNull();
    const t = act(engine, s, step);
    expect(t.events.find((e) => e.type === 'sk2.hip.unitRevealed')!.payload).toMatchObject({ unit: 'pz', reason: 'entered' });
    s = settle(engine, t.state);
    expect(s.pieces['t34']!.loc).toEqual({ kind: 'hex', hex: 'yM5' });
    expect(s.pieces['pz']!.tags['hip']).toBeUndefined();
    // Once on the map, the PzIV adds its MP for any vehicle entering after (SK4 7.4).
    const cost = (st: GameState, env = engine.env(st)) => vehicleEntryCost(env, st.pieces['t34']!, 'yM6', 'yM5', { viaRoad: false });
    expect(cost(state)).toBe(1);
    const known = rgame({ ...hiddenPz[0]!, tags: { vca: 0, ca: 0 } });
    expect(cost(known.state, known.engine.env(known.state))).toBe(2);
    const k = withMpLeft(known.engine, known.state);
    expect(known.engine.legalActions(k, 'ru').some((a) => a.type === 'move.step' && a['to'] === 'yM5')).toBe(false);
  });

  it('in Open Ground, is found by a Good Order enemy that sees it within 16 hexes', () => {
    const open = vgame([...hiddenPz, { id: 'b1', def: 'br.458', side: 'br', hex: 'yM8' }], 'MPh', 'br', {} as never);
    expect(open.state.pieces['pz']!.tags['hip']).toBeUndefined();
    expect(open.state.pieces['pz.cmg']!.tags['hip']).toBeUndefined();
    const woods = vgame([...hiddenPz, { id: 'b1', def: 'br.458', side: 'br', hex: 'yM8' }], 'MPh', 'br');
    expect(act(woods.engine, woods.state, { type: 'endPhase' }).state.pieces['pz']!.tags['hip']).toBe(true);
  });
});

/*
 * Control by a hidden unit (ASLRB A26.15: "control of a Location/hex/building by a concealed or HIP armed unit need not
 * be declared until game end"): the engine keeps it, but the other side's view (and a spectator's) does not show it, so
 * the Control record cannot name a hidden unit's hex. Once the unit is placed on the map, its Control shows.
 */
describe('Hidden units: Control (ASLRB A26.15)', () => {
  const control = (engine: Engine, s: GameState) => controlState(engine.env(s));

  it('Control a hidden unit gains is not in the enemy\'s view, nor in its event stream; the owner sees it; it shows once the unit is placed on the map, and keeps showing into the next Player Turn', () => {
    const { engine, state } = game([...hiddenSquad, { id: 'e1', def: 'ge.467', side: 'ge', hex: 'yA1' }], 'MPh', 'ge');
    expect(control(engine, state).hexes['yM5']).toBe('br');
    expect(control(engine, redactState(engine, state, 'br')).hexes['yM5']).toBe('br');
    for (const viewer of ['ge', null] as const) {
      const view = redactState(engine, state, viewer);
      expect(control(engine, view).hexes['yM5']).toBeUndefined();
      expect(JSON.stringify(view)).not.toMatch(/yM5/);
      // Redacting the view again changes nothing (an online client redacts the server's view).
      expect(redactState(engine, view, viewer).ext).toEqual(view.ext);
    }
    // A German unit gaining Control rewrites the record: the German stream carries the event, without the hidden hex.
    let s = act(engine, state, { type: 'move.start', units: ['e1'] }).state;
    const t = act(engine, s, { type: 'move.step', to: 'yA2' });
    expect(t.events.filter((e) => e.type === 'sk1.control')).toHaveLength(1);
    const seen = engine.redactTransition('ge', (x) => redactState(engine, x, 'ge'), s, t.events);
    expect(seen.filter((e) => e.type === 'sk1.control')).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toMatch(/yM5/);
    expect(engine.applyEvents(redactState(engine, s, 'ge'), seen).ext).toEqual(redactState(engine, t.state, 'ge').ext);
    s = settle(engine, t.state);
    // On into the British Player Turn: the unit is still hidden, and so is its Control.
    for (let i = 0; i < 40 && !(s.attacker === 'br' && s.phase === 'MPh'); i++) {
      const d = engine.currentDecision(s)!;
      s = act(engine, s, { type: d.kind === 'firstFire' ? 'defPass' : 'endPhase', side: d.owner }).state;
    }
    expect(s.attacker).toBe('br');
    expect(s.pieces['b1']!.tags['hip']).toBe(true);
    expect(control(engine, redactState(engine, s, 'ge')).hexes['yM5']).toBeUndefined();
    // It moves: placed on the map, its Control of the hex it left, and of the one it entered, shows.
    s = settle(engine, act(engine, act(engine, s, { type: 'move.start', units: ['b1'] }).state, { type: 'move.step', to: 'yM6' }).state);
    expect(s.pieces['b1']!.tags['hip']).toBeUndefined();
    const view = redactState(engine, s, 'ge');
    expect(control(engine, view).hexes['yM5']).toBe('br');
    expect(control(engine, view).hexes['yM6']).toBe('br');
  });

  it('a hidden AFV\'s hold on its hex is not shown: the enemy sees the Control the hex would revert to', () => {
    const VSSR = { module: 'hidden-units', params: { side: 'ge', rule: 'SSR 2' }, text: 'SSR 2' };
    const { engine, state } = makeEngine({
      scenario: { ...GE_VS_BR, firstSide: 'br', ssr: [VSSR] },
      extra: [...sk2CoreModules, ...sk3CoreModules, hiddenUnitsModule],
      terrain: WOODS as never,
      startPhase: 'MPh',
      pieces: [
        { id: 'pz', def: 'ge.pzivf2', side: 'ge', hex: 'yM5', tags: { vca: 0, ca: 0, hip: true } },
        { id: 'pz.cmg', def: 'ge.pzivf2.cmg', side: 'ge', heldBy: 'pz', tags: { hip: true } },
        { id: 'b1', def: 'br.458', side: 'br', hex: 'yA1' },
      ],
    });
    expect(control(engine, state).hexes['yM5']).toBe('ge');
    const view = redactState(engine, state, 'br');
    expect(control(engine, view).hexes['yM5']).toBeUndefined();
    expect(JSON.stringify(view)).not.toMatch(/yM5/);
    expect(control(engine, redactState(engine, state, 'ge')).hexes['yM5']).toBe('ge');
  });
});
