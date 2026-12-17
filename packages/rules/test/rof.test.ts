import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameState, RuleModule } from '@asl/engine';
import { FP, aslCoreModules, piecesModule, sk2CoreModules, sk3CoreModules, turnModule, fireMarker, moveState, rofChoices, rofDeclineResidual, shownFireMarker, type FireDeclaration, type FireMode, type ResolveFireFn } from '../src';
import { GE_VS_BR, RU_VS_GE, act, makeEngine } from './fixtures';
import { sk1CoreModules } from '../src/sk1';

/** Test-only action: resolve a fire declaration in a given mode. */
const testFire: RuleModule = {
  id: 'test.fire',
  install(r) {
    r.action<Action & { decl: FireDeclaration; mode: FireMode }>({
      type: 'test.fire',
      decisionKinds: ['phase'],
      validate: (env, a) => env.query('fire.illegal', { decl: a.decl, mode: a.mode, side: a.side }, null),
      resolve(ctx: Ctx, a) {
        ctx.proc<ResolveFireFn>(FP.resolve)(ctx, a.decl, a.mode);
      },
    });
  },
};

const terrain = { yP5: { terrain: 'building-stone' } };
// German squad with a MMG (ROF 2) in the DFPh, firing at an American squad 2 hexes away.
const pieces = [
  { id: 'a1', def: 'am.747', side: 'am', hex: 'yN5' },
  { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
  { id: 'gMMG', def: 'ge.MMG', side: 'ge', heldBy: 'g1' },
  { id: 'gL', def: 'ge.L91', side: 'ge', hex: 'yP5' },
];
const rofEvent = (t: { events: { type: string; payload: unknown }[] }) => t.events.find((e) => e.type === 'sk1.fire.rof')?.payload as
  | { colored: number; kept: { sw: string; rof: number }[]; lost: { sw: string; rof: number; why: string }[] }
  | undefined;

describe('ROF across phases', () => {
  it('a MG that kept ROF in the PFPh is marked Prep Fire when the phase ends, and so is the squad that fired it', async () => {
    const { RU_VS_GE } = await import('./fixtures');
    // DR 1+2: colored 2 within the MMG's ROF 2, so the MG stays unmarked and could fire again this phase.
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      startPhase: 'PFPh',
      dice: [1, 2, 4, 4, 4, 4],
      pieces: [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' },
        { id: 'rsq', def: 'ru.447', side: 'ru', hex: 'yM8' },
        { id: 'mmg', def: 'ru.MMG', side: 'ru', heldBy: 'rsq' },
      ],
    });
    const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['mmg'], target: 'yM6' } });
    expect(t.state.pieces['mmg']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['mmg']!.tags['rofFired']).toBe('prep');
    expect(t.state.pieces['rsq']!.tags['fire']).toBeUndefined();
    const fire = (s: GameState, decl: FireDeclaration) => engine.validate(s, { type: 'fire', decl, side: 'ru', decisionId: engine.currentDecision(s)!.id } as never);
    expect(fire(t.state, { units: [], sw: ['mmg'], target: 'yM6' })).toBeNull();
    // The PFPh over: both wear Prep Fire (SK1 3.2.2), so neither fires in the AFPh (3.5) nor moves (3.3).
    let s = act(engine, t.state, { type: 'endPhase' }).state;
    expect(s.pieces['mmg']!.tags).toMatchObject({ fire: 'prep' });
    expect(s.pieces['mmg']!.tags['rofFired']).toBeUndefined();
    expect(s.pieces['rsq']!.tags).toMatchObject({ fire: 'prep', firedSwAs: 'prep' });
    expect(engine.validate(s, { type: 'move.start', units: ['rsq'], side: 'ru', decisionId: engine.currentDecision(s)!.id } as never)).toMatch(/fired in the PFPh/);
    s = act(engine, s, { type: 'endPhase' }).state;
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.phase).toBe('AFPh');
    expect(fire(s, { units: [], sw: ['mmg'], target: 'yM6' })).toMatch(/already fired/);
    expect(fire(s, { units: ['rsq'], sw: [], target: 'yM6' })).toMatch(/already fired/);
    // The AFPh over, the markers come off for the next turn.
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.pieces['mmg']!.tags['fire']).toBeUndefined();
    expect(s.pieces['rsq']!.tags['fire']).toBeUndefined();
  });
});

describe('Rate of Fire (SK1 1.2.4, 3.2, 3.4)', () => {
  it('a MG fired alone keeps ROF on a low colored dr, stays unmarked and fires again; losing it marks the MG', () => {
    // DR 3 (white 1, colored 2): no doubles, colored 2 ≤ ROF 2 (1+1 is the target's MC). Then DR 4+5: colored 5 exceeds it.
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces, dice: [1, 2, 1, 1, 4, 5, 1, 1], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'test.fire', mode: 'final', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(t.state.pieces['g1']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    // It fires again through the real DFPh fire action.
    const t2 = act(engine, t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(t2.state.pieces['gMMG']!.tags['fire']).toBe('final');
    expect(rofEvent(t2)).toEqual({ colored: 5, kept: [], lost: [{ sw: 'gMMG', rof: 2, why: 'exceeded' }] });
  });

  it('a MG fired with its squad in the DFPh keeps ROF on a low colored dr, as in the PFPh: the squad is marked Final Fire, the MG fires again', () => {
    // Multiple ROF works in the DFPh as in the PFPh (SK1 1.2.4; ASLRB A8.41, A9.2): the squad's Final Fire counter does
    // not end its MG's ROF. DR 1+2: colored 2 ≤ ROF 2 (the shot eliminates the target, so no check); then 6+5 exceeds it.
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces, dice: [1, 2, 6, 5, 1, 1], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'test.fire', mode: 'final', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } });
    expect(t.state.pieces['g1']!.tags['fire']).toBe('final');
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['gMMG']!.tags['rofFired']).toBe('final');
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(() => act(engine, t.state, { type: 'fire', decl: { units: ['g1'], sw: [], target: 'yN5' } })).toThrow(/Final Fire/);
    const t2 = act(engine, t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t2)).toEqual({ colored: 5, kept: [], lost: [{ sw: 'gMMG', rof: 2, why: 'exceeded' }] });
    expect(t2.state.pieces['gMMG']!.tags['fire']).toBe('final');
    expect(() => act(engine, t2.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } })).toThrow(/Final Fire/);
  });

  it('a blocked attack is still rolled (ASLRB A6.11): the MG may keep ROF, or break down', () => {
    const woods = { ...terrain, yO5: { terrain: 'woods' }, yO6: { terrain: 'woods' } };
    const fire = { type: 'test.fire', mode: 'final', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } } as const;
    // Colored 2 ≤ ROF 2: the MG fired alone keeps ROF and stays unmarked.
    const keep = makeEngine({ terrain: woods, extra: [testFire], pieces, dice: [1, 2], startPhase: 'DFPh' });
    const t = act(keep.engine, keep.state, { ...fire, decl: { ...fire.decl, units: [] } });
    expect(t.events.find((e) => e.type === 'sk1.fire.noLos')!.payload).toMatchObject({ dr: [1, 2], cowered: false });
    expect(t.events.some((e) => e.type === 'sk1.fire.attack')).toBe(false);
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['g1']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['a1']!.tags['broken']).toBeUndefined();
    // Boxcars: the MG malfunctions though nothing was attacked.
    const malf = makeEngine({ terrain: woods, extra: [testFire], pieces, dice: [6, 6], startPhase: 'DFPh' });
    const t2 = act(malf.engine, malf.state, fire);
    expect(t2.state.pieces['gMMG']!.tags['malf']).toBe(true);
    expect(t2.state.pieces['g1']!.tags['fire']).toBe('final');
  });

  it('original doubles cower a non-directed attack: the MG loses ROF and is marked with the squad', () => {
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces, dice: [1, 1, 6, 6, 6, 6], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'test.fire', mode: 'final', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } });
    const attack = t.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { cowered: boolean };
    expect(attack.cowered).toBe(true);
    expect(t.state.pieces['gMMG']!.tags['fire']).toBe('final');
    expect(rofEvent(t)).toEqual({ colored: 1, kept: [], lost: [{ sw: 'gMMG', rof: 2, why: 'cowered' }] });
    expect(() => act(engine, t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } })).toThrow(/Final Fire/);
  });

  it('a squad that cowers on its own FP is marked with all its SW, so its MG may not fire afterwards (ASLRB A7.9)', () => {
    // PFPh: the 4-4-7 fires its own FP alone and rolls 1+1. SK1 3.2.1 marks the cowering unit; full ASL adds "all of its SW
    // regardless of whether it was using its inherent FP", which the Starter Kit leaves unsaid.
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      startPhase: 'PFPh',
      dice: [1, 1, 4, 4, 4, 4, 4, 4],
      pieces: [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' },
        { id: 'rsq', def: 'ru.447', side: 'ru', hex: 'yM8' },
        { id: 'mmg', def: 'ru.MMG', side: 'ru', heldBy: 'rsq' },
      ],
    });
    const t = act(engine, state, { type: 'fire', decl: { units: ['rsq'], sw: [], target: 'yM6' } });
    expect((t.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { cowered: boolean }).cowered).toBe(true);
    expect(t.state.pieces['rsq']!.tags['fire']).toBe('prep');
    expect(t.state.pieces['mmg']!.tags['fire']).toBe('prep');
    const fire = (s: GameState, decl: FireDeclaration) => engine.validate(s, { type: 'fire', decl, side: 'ru', decisionId: engine.currentDecision(s)!.id } as never);
    expect(fire(t.state, { units: [], sw: ['mmg'], target: 'yM6' })).toMatch(/already fired/);
    // Without the doubles the MG may still fire, at the same target or another (SK4 3.2.2).
    const clean = makeEngine({ scenario: RU_VS_GE, startPhase: 'PFPh', dice: [1, 2, 4, 4, 4, 4], pieces: [
      { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' },
      { id: 'rsq', def: 'ru.447', side: 'ru', hex: 'yM8' },
      { id: 'mmg', def: 'ru.MMG', side: 'ru', heldBy: 'rsq' },
    ] });
    const c = act(clean.engine, clean.state, { type: 'fire', decl: { units: ['rsq'], sw: [], target: 'yM6' } });
    expect(c.state.pieces['mmg']!.tags['fire']).toBeUndefined();
    // Both stay marked through the AFPh (SK1 3.5), and come off when it ends.
    let s = t.state;
    for (let i = 0; i < 3; i++) s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.phase).toBe('AFPh');
    expect(fire(s, { units: [], sw: ['mmg'], target: 'yM6' })).toMatch(/already fired/);
    s = act(engine, s, { type: 'endPhase' }).state;
    expect(s.pieces['rsq']!.tags['fire']).toBeUndefined();
    expect(s.pieces['mmg']!.tags['fire']).toBeUndefined();
  });

  it('a MG fired alone also cowers on doubles (SK1 3.3.1 example)', () => {
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces, dice: [1, 1, 6, 6, 6, 6], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'test.fire', mode: 'final', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBe('final');
    expect(rofEvent(t)?.lost[0]?.why).toBe('cowered');
  });

  it('leader-directed fire never cowers, so double ones keep ROF', () => {
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces, dice: [1, 1, 6, 6, 6, 6], startPhase: 'DFPh' });
    // The MG fires alone: its squad takes no Final Fire counter, so only the dice decide its ROF.
    const t = act(engine, state, { type: 'test.fire', mode: 'final', decl: { units: [], sw: ['gMMG'], target: 'yN5', directors: ['gL'] } });
    const attack = t.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { cowered: boolean };
    expect(attack.cowered).toBe(false);
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['gL']!.tags['fire']).toBe('final');
    expect(rofEvent(t)).toEqual({ colored: 1, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
  });
});

// SK1 3.3.1: "a SW that malfunctions or chooses to retain ROF leaves no Residual FP" — so the ROF is a
// choice. A weapon that kept it in Defensive First Fire may give it up for the Residual FP instead.
describe('ROF kept again in the DFPh (SK1 1.2.4)', () => {
  it('a MG whose squad is already marked Final Fire fires in the DFPh and keeps ROF (SK1 1.2.4, 3.4)', () => {
    // The squad fired its own FP in the DFPh (Final Fire); its MMG, not yet fired, fires as an unmarked MG (SK1 3.4) and
    // colored 2 ≤ ROF 2 keeps its ROF, as in the PFPh.
    const marked = pieces.map((p) => (p.id === 'g1' ? { ...p, tags: { fire: 'final' } } : p));
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces: marked, dice: [1, 2, 6, 6], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(engine.validate(t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' }, side: 'ge', decisionId: engine.currentDecision(t.state)!.id } as never)).toBeNull();
  });

  it('a MG that kept ROF alone keeps it when its squad then fires and is marked Final Fire (SK1 1.2.4)', () => {
    // DR 1+2: the MMG alone keeps ROF and stays unmarked (1+1 is the target's MC). Then the squad fires its own FP at the
    // adjacent squad (DR 6+5) and is marked Final Fire; its MMG, still unmarked, may fire again.
    const both = [...pieces, { id: 'a2', def: 'am.747', side: 'am', hex: 'yO5' }];
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces: both, dice: [1, 2, 1, 1, 6, 5, 1, 1], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(t.state.pieces['gMMG']!.tags).toMatchObject({ rofFired: 'final' });
    const t2 = act(engine, t.state, { type: 'fire', decl: { units: ['g1'], sw: [], target: 'yO5' } });
    expect(t2.state.pieces['g1']!.tags['fire']).toBe('final');
    expect(t2.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(t2.state.pieces['gMMG']!.tags['rofFired']).toBe('final');
    expect(engine.validate(t2.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' }, side: 'ge', decisionId: engine.currentDecision(t2.state)!.id } as never)).toBeNull();
  });

  it('a MG that kept ROF in the MPh fires in the DFPh as unmarked, keeps ROF and fires again; its squad marked First Fire does not flip (SK1 3.4)', () => {
    // SK1 3.4: units/MG "not marked with a First or Final Fire counter may fire (including MG that maintained ROF in the
    // MPh)"; one marked First Fire flips only when it fires again itself. The squad fired its own FP in the MPh (First
    // Fire); its MMG kept ROF and was left unmarked. DR 1+2: colored 2 within the MMG's ROF 2 (the 3+3 is the target's
    // check); then 4+5 loses it.
    const marked = pieces.map((p) => (p.id === 'g1' ? { ...p, tags: { fire: 'first' } } : p));
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces: marked, dice: [1, 2, 3, 3, 4, 5, 3, 3], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['g1']!.tags['fire']).toBe('first');
    // On the ROF kept it fires again in the DFPh, at the same non-adjacent hex; losing ROF then marks it Final Fire.
    const t2 = act(engine, t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t2)).toMatchObject({ colored: 5, kept: [], lost: [{ sw: 'gMMG' }] });
    expect(t2.state.pieces['gMMG']!.tags['fire']).toBe('final');
    expect(t2.state.pieces['g1']!.tags['fire']).toBe('first');
  });
});

describe('Keeping ROF or leaving Residual FP (SK1 3.3.1)', () => {
  const terrain = { zJ3: { terrain: 'building-stone' }, zK5: { terrain: 'building-stone' } };
  const setup = (dice: number[]) =>
    makeEngine({
      board: 'z',
      terrain,
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      dice,
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI4' },
        { id: 'r2', def: 'ru.447', side: 'ru', hex: 'zI4' },
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'zK5' },
        { id: 'gMMG', def: 'ge.MMG', side: 'ge', heldBy: 'g1' },
      ],
    });
  /** r1 Double Times zI4 → zJ3 → zK3 (open ground, 1 MF): the defender is asked in zK3. */
  const intoK3 = (dice: number[]) => {
    const { engine, state } = setup(dice);
    let s = act(engine, state, { type: 'move.start', units: ['r1'], doubleTime: true }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ3' }).state;
    s = act(engine, s, { type: 'defPass' }).state;
    s = act(engine, s, { type: 'move.step', to: 'zK3' }).state;
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    return { engine, s };
  };
  const declines = (engine: Engine, s: GameState) => engine.legalActions(s, 'ge').filter((a) => a.type === 'defRofDecline');

  it('a MMG that keeps ROF leaves no Residual FP; its owner may give the ROF up for it while still deciding', () => {
    // r1 into zJ3 (stone building, 2 MF: the MMG may fire twice there). DR 5+2 → 9 on the 4 column (+2 TEM):
    // nothing; colored 2 ≤ ROF 2 keeps it.
    const { engine, state } = setup([5, 2]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'], doubleTime: true }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ3' }).state;
    const t = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zJ3' } });
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(t.state.hexMarkers['zJ3']?.['residualFp']).toBeUndefined();
    expect(t.state.pieces['gMMG']!.tags).toMatchObject({ rofFired: 'first' });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    // The MMG could fire again there, so the defender is still asked; the choice is on the table there.
    expect(engine.currentDecision(t.state)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(rofChoices({ state: t.state } as never)).toEqual([{ hex: 'zJ3', pending: ['gMMG'], declined: [], table: { gMMG: 2 } }]);
    expect(rofDeclineResidual({ state: t.state } as never, 'gMMG')).toEqual({ hex: 'zJ3', residual: 2 });
    expect(declines(engine, t.state)).toEqual([expect.objectContaining({ type: 'defRofDecline', sw: 'gMMG' })]);

    // Giving the ROF up: half the 4 column (2; the TEM is inside the hex) goes down, the MMG wears First
    // Fire, and the defender decides on (the MMG could still fire again, as Subsequent First Fire).
    const d = act(engine, t.state, { type: 'defRofDecline', sw: 'gMMG' });
    expect(d.events.find((e) => e.type === 'sk1.fire.rofDeclined')?.payload).toEqual({ sw: 'gMMG', hex: 'zJ3', residual: 2 });
    expect(d.state.hexMarkers['zJ3']).toMatchObject({ residualFp: 2 });
    expect(d.state.pieces['gMMG']!.tags['fire']).toBe('first');
    expect(d.state.pieces['gMMG']!.tags['rofFired']).toBeUndefined();
    expect(rofChoices({ state: d.state } as never)).toEqual([]);
    expect(engine.currentDecision(d.state)).toMatchObject({ kind: 'firstFire', owner: 'ge' });
    expect(declines(engine, d.state)).toEqual([]);
    expect(engine.validate(d.state, { type: 'defRofDecline', sw: 'gMMG', side: 'ge', decisionId: engine.currentDecision(d.state)!.id } as never)).toMatch(/no ROF to give up/);
    expect(engine.validate(d.state, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zJ3' }, side: 'ge', decisionId: engine.currentDecision(d.state)!.id } as never)).toBeNull();
    // The next mover walks into it.
    let s2 = act(engine, d.state, { type: 'defPass' }).state;
    s2 = act(engine, s2, { type: 'move.end' }).state;
    // Stopping with MF left is a last First Fire chance; pass it.
    s2 = act(engine, s2, { type: 'defPass' }).state;
    s2 = act(engine, s2, { type: 'move.start', units: ['r2'], doubleTime: true }).state;
    const r = act(engine, s2, { type: 'move.step', to: 'zJ3' });
    expect(r.events.some((e) => e.type === 'sk1.fire.attack' && (e.payload as { attack: { parts: string[] } }).attack.parts.length === 0)).toBe(true);
  });

  it('passing keeps the ROF: the MMG stays unmarked, nothing is left in the hex', () => {
    const { engine, s } = intoK3([3, 2]);
    const t = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zK3' } });
    const p = act(engine, t.state, { type: 'defPass' });
    expect(rofChoices({ state: p.state } as never)).toEqual([]);
    expect(p.state.hexMarkers['zK3']?.['residualFp']).toBeUndefined();
    expect(p.state.pieces['gMMG']!.tags).toMatchObject({ rofFired: 'first' });
    expect(p.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(engine.currentDecision(p.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
  });

  it('a squad whose MMG alone fired, keeping ROF, wears no First Fire, then or when the MPh ends; nor does the MMG (SK1 3.3.1, 4.0)', () => {
    const { engine, s } = intoK3([3, 2]);
    let st = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zK3' } }).state;
    st = act(engine, st, { type: 'defPass' }).state;
    expect(fireMarker(st.pieces['g1']!)).toBeUndefined();
    expect(shownFireMarker(st.pieces['g1']!)).toBeUndefined();
    // r1 spent its last MF entering zK3; the MPh ends with r2 unmoved.
    st = act(engine, st, { type: 'endPhase' }).state;
    expect(st.phase).toBe('DFPh');
    // Only a SW "that has fired and exhausted its ROF" takes First Fire (SK1 3.3.1, SK4 3.3.3): the MMG kept it,
    // so it fires in the DFPh as if it had not fired (tester report 2026-11-07), and the squad's own FP is free too.
    expect(fireMarker(st.pieces['gMMG']!)).toBeUndefined();
    expect(st.pieces['gMMG']!.tags['rofFired']).toBeUndefined();
    expect(fireMarker(st.pieces['g1']!)).toBeUndefined();
    expect(shownFireMarker(st.pieces['g1']!)).toBeUndefined();
  });

  it('a squad whose MMG alone fired and cowered is marked Final Fire with it: no own FP left for the DFPh (SK1 3.2.1)', () => {
    const { engine, s } = intoK3([3, 3]);
    let st = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zK3' } }).state;
    expect(fireMarker(st.pieces['gMMG']!)).toBe('final');
    expect(fireMarker(st.pieces['g1']!)).toBe('final');
    expect(shownFireMarker(st.pieces['g1']!)).toBe('final');
    st = act(engine, st, { type: 'endPhase' }).state;
    expect(st.phase).toBe('DFPh');
    expect(fireMarker(st.pieces['g1']!)).toBe('final');
    // Both come off when the DFPh ends: next Player Turn the squad fires again.
    st = act(engine, st, { type: 'endPhase' }).state;
    expect(fireMarker(st.pieces['g1']!)).toBeUndefined();
    expect(fireMarker(st.pieces['gMMG']!)).toBeUndefined();
  });

  it('firing the MMG again uses the ROF: the earlier choice lapses', () => {
    // r1 into zJ3 (2 MF: the MMG may fire twice there). Shot 1 DR 5+2 keeps ROF; shot 2 DR 4+5 loses it.
    const { engine, state } = setup([5, 2, 4, 5]);
    let s = act(engine, state, { type: 'move.start', units: ['r1'], doubleTime: true }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ3' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zJ3' } }).state;
    expect(declines(engine, s)).toHaveLength(1);
    const t = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zJ3' } });
    expect(rofEvent(t)!.lost).toEqual([{ sw: 'gMMG', rof: 2, why: 'exceeded' }]);
    expect(rofChoices({ state: t.state } as never)).toEqual([]);
    expect(declines(engine, t.state)).toEqual([]);
    // Lost ROF the ordinary way: marked, and the second shot's Residual FP down (4 column, +2 TEM inside the hex: 2).
    expect(t.state.pieces['gMMG']!.tags['fire']).toBe('first');
    expect(t.state.hexMarkers['zJ3']).toMatchObject({ residualFp: 2 });
  });

  it('with nothing left to fire, the choice is asked on its own: a Fire Group leaves its squad’s share at once, the MMG’s on request', () => {
    // 4-6-7 + MMG (8 FP) at zK3: DR 3+2 keeps the MMG's ROF. The squad alone leaves 2 (4 column); the whole group 4.
    const { engine, s } = intoK3([3, 2]);
    const t = act(engine, s, { type: 'defFire', decl: { units: ['g1'], sw: ['gMMG'], target: 'zK3' } });
    expect(t.state.hexMarkers['zK3']).toMatchObject({ residualFp: 2 });
    expect(t.state.pieces['g1']!.tags['fire']).toBe('first');
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    // Both have fired at zK3 as often as the 1 MF spent there allows, so no shot is offered: just the choice.
    expect(engine.currentDecision(t.state)).toMatchObject({ kind: 'rofResidual', owner: 'ge', data: { hex: 'zK3', sws: ['gMMG'] } });
    expect(rofChoices({ state: t.state } as never)).toEqual([{ hex: 'zK3', pending: ['gMMG'], declined: [], table: { gMMG: 4 } }]);
    expect(engine.legalActions(t.state, 'ge').map((a) => a.type).sort()).toEqual(['defPass', 'defRofDecline']);
    // Declining raises the counter to the group's 4 and hands the mover its turn back.
    const d = act(engine, t.state, { type: 'defRofDecline', sw: 'gMMG' });
    expect(d.state.hexMarkers['zK3']).toMatchObject({ residualFp: 4 });
    expect(d.state.pieces['gMMG']!.tags['fire']).toBe('first');
    expect(engine.currentDecision(d.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
    // Passing instead keeps it.
    const p = act(engine, t.state, { type: 'defPass' });
    expect(p.state.hexMarkers['zK3']).toMatchObject({ residualFp: 2 });
    expect(p.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(engine.currentDecision(p.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
  });

  it('a stack broken by the shot is gone, but the choice is still asked', () => {
    // MMG at zK3, DR 1+1 → 2 - 2 (FFNAM, FFMO) = 0 on the 4 column: a KIA? No: directed by no leader, doubles cower.
    // Use DR 2+1 (3 - 2 = 1 on 4: KIA) instead... a KIA leaves nothing to decide for, yet the Residual FP still
    // matters to the next mover, so the decision is asked all the same.
    const { engine, s } = intoK3([2, 1]);
    const t = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['gMMG'], target: 'zK3' } });
    expect(rofEvent(t)!.kept).toEqual([{ sw: 'gMMG', rof: 2 }]);
    expect(moveState({ state: t.state } as never)).toBeUndefined();
    expect(engine.currentDecision(t.state)).toMatchObject({ kind: 'rofResidual', owner: 'ge' });
    const d = act(engine, t.state, { type: 'defRofDecline', sw: 'gMMG' });
    expect(d.state.hexMarkers['zK3']).toMatchObject({ residualFp: 2 });
    expect(engine.currentDecision(d.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
  });

  it('an unanswered choice is passed on timeout (the ROF kept)', () => {
    const { engine, s } = intoK3([3, 2]);
    const t = act(engine, s, { type: 'defFire', decl: { units: ['g1'], sw: ['gMMG'], target: 'zK3' } });
    expect(engine.currentDecision(t.state)?.kind).toBe('rofResidual');
    const r = engine.timeout(t.state)!;
    expect(r.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    expect(r.state.hexMarkers['zK3']).toMatchObject({ residualFp: 2 });
    expect(engine.currentDecision(r.state)).toMatchObject({ kind: 'phase', owner: 'ru' });
  });
});

describe('leader direction of ROF shots', () => {
  // A leader directs his HMG's next shot after it kept ROF (this was once refused). He may use his
  // leadership again in the phase "to direct ROF" (SK1 1.2.1; ASLRB A10.7 "Multiple ROF").
  it('a leader who directed the squad and its MG directs the MG again on the ROF it kept', () => {
    const { engine, state } = makeEngine({
      scenario: RU_VS_GE,
      startPhase: 'PFPh',
      // DR 6+1 (colored 1: within the MMG's ROF, final 6 with the leader's -1): no effect, so no MC dice needed.
      dice: [6, 1, 6, 1, 6, 6, 6, 6],
      pieces: [
        { id: 'sq', def: 'ge.467', side: 'ge', hex: 'yM6' },
        { id: 'rsq', def: 'ru.447', side: 'ru', hex: 'yM8' },
        { id: 'hmg', def: 'ru.MMG', side: 'ru', heldBy: 'rsq' },
        { id: 'ldr', def: 'ru.L91', side: 'ru', hex: 'yM8' },
      ],
    });
    const t = act(engine, state, { type: 'fire', decl: { units: ['rsq'], sw: ['hmg'], target: 'yM6', directors: ['ldr'] } });
    expect(t.state.pieces['hmg']!.tags['rofFired']).toBe('prep');
    const fire = (s: GameState, decl: FireDeclaration) => engine.validate(s, { type: 'fire', decl, side: 'ru', decisionId: engine.currentDecision(s)!.id } as never);
    expect(fire(t.state, { units: [], sw: ['hmg'], target: 'yM6', directors: ['ldr'] })).toBeNull();
    // Not a second attack of another kind: the squad, having fired, cannot be directed again (nor fire at all).
    expect(fire(t.state, { units: ['rsq'], sw: [], target: 'yM6', directors: ['ldr'] })).not.toBeNull();
  });

  it('a leader who directed a Defensive First Fire stays First Fire when he directs the MG\u2019s ROF shot; Final only on Subsequent First Fire (ASLRB A7.53)', () => {
    // A German 8-0 with a 2-3-7 HS and its LMG (ROF 1) in a stone building; a Russian squad comes through J3 (stone
    // building, 2 MF) and on into K3 (open, adjacent). Every attack rolls high enough to leave the target unharmed.
    const { engine, state } = makeEngine({
      board: 'z',
      terrain: { zJ3: { terrain: 'building-stone' }, zK5: { terrain: 'building-stone' } },
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      // LMG: 6+1 (colored 1 keeps ROF), +3 TEM -1 FFNAM = 9 on the 2 column. ROF shot: 6+4 (loses ROF; not its B11) = 12.
      // SFF: 6+3, halved to the 1 column.
      dice: [6, 1, 6, 4, 6, 3, 6, 6, 6, 6, 6, 6],
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI4' },
        { id: 'hs', def: 'ge.237', side: 'ge', hex: 'zK5' },
        { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'hs' },
        { id: 'gL', def: 'ge.L80', side: 'ge', hex: 'zK5' },
      ],
    });
    const marks = (s: GameState) => ({ gL: s.pieces['gL']!.tags['fire'], hs: s.pieces['hs']!.tags['fire'], lmg: s.pieces['lmg']!.tags['fire'] });
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ3' }).state;
    // The HS fires its LMG (a HS firing a SW forfeits its own FP), the leader directing: he is marked, the LMG kept ROF.
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zJ3', directors: ['gL'] } }).state;
    expect(marks(s)).toEqual({ gL: 'first', hs: undefined, lmg: undefined });
    // The LMG's ROF shot, directed again: plain First Fire (not halved), and the leader is not firing again.
    const rof = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zJ3', directors: ['gL'] } });
    expect((rof.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { attack: { mode: string } }).attack.mode).toBe('first');
    s = rof.state;
    expect(marks(s)).toEqual({ gL: 'first', hs: undefined, lmg: 'first' });
    // Subsequent First Fire by the same LMG, directed: now he goes to Final Fire, and the LMG with the HS holding it
    // (SK1 3.3.1: a unit firing again is marked Final with its SW).
    // Two shots for the 2 MF spent in J3: the move goes on.
    expect(engine.currentDecision(s)?.owner).toBe('ru');
    s = act(engine, s, { type: 'move.step', to: 'zK3' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zK3', directors: ['gL'] } }).state;
    expect(marks(s)).toEqual({ gL: 'final', hs: 'final', lmg: 'final' });
    // Into the next Player Turn: every fire marker is off.
    for (let i = 0; i < 40 && !(s.turn > 1 || s.attacker !== state.attacker); i++) {
      const d = engine.currentDecision(s)!;
      const l = engine.legalActions(s, d.owner);
      s = engine.submit(s, l.find((a) => a.type === 'endPhase') ?? l.find((a) => a.type === 'defPass') ?? l.find((a) => a.type === 'move.end') ?? l[0]!).state;
    }
    expect(s.attacker).not.toBe(state.attacker);
    expect(marks(s)).toEqual({ gL: undefined, hs: undefined, lmg: undefined });
  });
});

describe('no Rate of Fire in the AFPh (SK4 1.2.4.1 "except the AFPh")', () => {
  it('a MG firing in the AFPh loses ROF on any colored dr and is marked; it may not fire again that phase', () => {
    // German AFPh: a squad with a MMG (ROF 2) fires at a British squad two hexes away. DR 1+2: colored 2 ≤ ROF 2.
    const { engine, state } = makeEngine({
      scenario: GE_VS_BR,
      terrain,
      startPhase: 'AFPh',
      dice: [1, 2, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
      pieces: [
        { id: 'g1', def: 'ge.467', side: 'ge', hex: 'yP5' },
        { id: 'gMMG', def: 'ge.MMG', side: 'ge', heldBy: 'g1' },
        { id: 'b1', def: 'br.457', side: 'br', hex: 'yN5' },
      ],
    });
    const t = act(engine, state, { type: 'fire', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [], lost: [{ sw: 'gMMG', rof: 2, why: 'afph' }] });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBe('adv');
    expect(() => act(engine, t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } })).toThrow();
  });
});


// SK4 1.2.4.1: a multiple-ROF weapon "may fire again in that phase (except the AFPh) until the ROF is exceeded by the
// colored die roll or the Weapon or its manning Infantry is marked with a Final Fire counter (e.g., uses Subsequent First
// Fire)". That ends ROF in Defensive First Fire; in the DFPh Multiple ROF works as in the PFPh (SK1 1.2.4; ASLRB A8.41,
// A9.2), whatever Final Fire counter the shot places.
describe('Final Fire counters and ROF (SK4 1.2.4.1)', () => {
  const adjacent = [...pieces, { id: 'a2', def: 'am.747', side: 'am', hex: 'yO5' }];
  const withLmg = (tags: Record<string, Record<string, string>>) =>
    [...adjacent, { id: 'gLMG', def: 'ge.LMG', side: 'ge', heldBy: 'g1' }].map((p) => (tags[p.id] ? { ...p, tags: tags[p.id] } : p));

  it('a squad marked First Fire and its LMG (ROF kept in the MPh, unmarked) fire at an adjacent hex: the squad flips to Final, the LMG keeps ROF', () => {
    // SK1 3.4: a unit marked First Fire may fire again at an adjacent hex by flipping to Final Fire; its LMG fires with it.
    // DR 2+1: colored 1 ≤ the LMG's ROF 1, so the LMG stays unmarked and may fire again; the squad may not.
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces: withLmg({ g1: { fire: 'first' } }), dice: [2, 1, 1, 1, 1, 1], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'fire', decl: { units: ['g1'], sw: ['gLMG'], target: 'yO5' } });
    expect(rofEvent(t)).toEqual({ colored: 1, kept: [{ sw: 'gLMG', rof: 1 }], lost: [] });
    expect(t.state.pieces['g1']!.tags['fire']).toBe('final');
    expect(t.state.pieces['gLMG']!.tags['fire']).toBeUndefined();
    expect(t.state.pieces['gLMG']!.tags['rofFired']).toBe('final');
    expect(engine.validate(t.state, { type: 'fire', decl: { units: [], sw: ['gLMG'], target: 'yO5' }, side: 'ge', decisionId: engine.currentDecision(t.state)!.id } as never)).toBeNull();
    // The LMG's second shot is offered; the squad's is not.
    const shots = engine.legalActions(t.state, 'ge').filter((a) => a.type === 'fire') as unknown as { decl: FireDeclaration }[];
    expect(shots.some((a) => a.decl.sw.includes('gLMG') && !a.decl.units.includes('g1'))).toBe(true);
    expect(shots.some((a) => a.decl.units.includes('g1'))).toBe(false);
  });

  it('a MG itself marked First Fire fires once more at an adjacent hex in the DFPh, without ROF, and is marked Final Fire (ASLRB A8.41)', () => {
    // Colored 1 ≤ ROF 2, but only a weapon "not marked with a First, Final, Intensive or No Fire counter" keeps Multiple ROF
    // in Final Fire (A8.41): the MG's First Fire marker flips to Final, its ROF lost.
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces: adjacent.map((p) => (p.id === 'gMMG' ? { ...p, tags: { fire: 'first' } } : p)), dice: [3, 1, 1, 1, 1, 1], startPhase: 'DFPh' });
    const t = act(engine, state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yO5' } });
    expect(rofEvent(t)).toEqual({ colored: 1, kept: [], lost: [{ sw: 'gMMG', rof: 2, why: 'firstFired' }] });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBe('final');
    expect(t.state.pieces['gMMG']!.tags['rofFired']).toBeUndefined();
    expect(engine.validate(t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yO5' }, side: 'ge', decisionId: engine.currentDecision(t.state)!.id } as never)).not.toBeNull();
    const shots = engine.legalActions(t.state, 'ge').filter((a) => a.type === 'fire') as unknown as { decl: FireDeclaration }[];
    expect(shots.some((a) => a.decl.sw.includes('gMMG'))).toBe(false);
  });

  it('a squad and its MMG First Fire in the MPh and the MMG loses ROF; in the DFPh they Final Fire once at an adjacent hex, no ROF; next turn all is clear', () => {
    // The MPh shot: 4+6 (colored 6 > ROF 2: lost), no effect at +3 TEM. The DFPh shot: 2+1 (colored 1), no effect.
    const { engine, state } = makeEngine({
      board: 'z',
      terrain: { zK6: { terrain: 'building-stone' } },
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      dice: [4, 6, 2, 1, ...Array.from({ length: 60 }, (_, i) => (i % 2 ? 5 : 6))],
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zK7' },
        { id: 'g', def: 'ge.467', side: 'ge', hex: 'zK5' },
        { id: 'mmg', def: 'ge.MMG', side: 'ge', heldBy: 'g' },
      ],
    });
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zK6' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: ['g'], sw: ['mmg'], target: 'zK6' } }).state;
    expect([s.pieces['g']!.tags['fire'], s.pieces['mmg']!.tags['fire']]).toEqual(['first', 'first']);
    const play = (until: (x: GameState) => boolean) => {
      for (let i = 0; i < 60 && !until(s); i++) {
        const l = engine.legalActions(s, engine.currentDecision(s)!.owner);
        s = engine.submit(s, l.find((a) => a.type === 'defPass') ?? l.find((a) => a.type === 'move.end') ?? l.find((a) => a.type === 'endPhase') ?? l[0]!).state;
      }
      expect(until(s)).toBe(true);
    };
    play((x) => x.phase === 'DFPh');
    const t = act(engine, s, { type: 'fire', decl: { units: ['g'], sw: ['mmg'], target: 'zK6' } });
    expect(rofEvent(t)).toEqual({ colored: 1, kept: [], lost: [{ sw: 'mmg', rof: 2, why: 'firstFired' }] });
    s = t.state;
    expect([s.pieces['g']!.tags['fire'], s.pieces['mmg']!.tags['fire']]).toEqual(['final', 'final']);
    expect(engine.validate(s, { type: 'fire', decl: { units: [], sw: ['mmg'], target: 'zK6' }, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never)).not.toBeNull();
    // The German Player Turn: markers off, the MMG fires in the PFPh and keeps ROF on a low colored dr again.
    play((x) => x.attacker === 'ge' && x.phase === 'PFPh');
    expect([s.pieces['g']!.tags['fire'], s.pieces['mmg']!.tags['fire']]).toEqual([undefined, undefined]);
    expect(engine.validate(s, { type: 'fire', decl: { units: [], sw: ['mmg'], target: 'zK6' }, side: 'ge', decisionId: engine.currentDecision(s)!.id } as never)).toBeNull();
  });

  it('Subsequent First Fire marks the MG Final Fire and says so: its ROF is lost, not kept (SK4 1.2.4.1)', () => {
    // A German HS with a LMG (ROF 1) in a stone building; a Russian squad enters J3 (stone building, 2 MF). The LMG's
    // First Fire rolls 6+2 (colored 2 > ROF 1: marked First Fire). On the second MF there it fires again as Subsequent First
    // Fire: 6+1, colored 1 ≤ ROF 1, but the HS and its LMG flip to Final Fire.
    const { engine, state } = makeEngine({
      board: 'z',
      terrain: { zJ3: { terrain: 'building-stone' }, zK5: { terrain: 'building-stone' } },
      scenario: RU_VS_GE,
      startPhase: 'MPh',
      dice: [6, 2, 6, 1, 6, 6, 6, 6],
      pieces: [
        { id: 'r1', def: 'ru.447', side: 'ru', hex: 'zI4' },
        { id: 'hs', def: 'ge.237', side: 'ge', hex: 'zK5' },
        { id: 'lmg', def: 'ge.LMG', side: 'ge', heldBy: 'hs' },
      ],
    });
    let s = act(engine, state, { type: 'move.start', units: ['r1'] }).state;
    s = act(engine, s, { type: 'move.step', to: 'zJ3' }).state;
    s = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zJ3' } }).state;
    expect(s.pieces['lmg']!.tags['fire']).toBe('first');
    const t = act(engine, s, { type: 'defFire', decl: { units: [], sw: ['lmg'], target: 'zJ3' } });
    expect((t.events.find((e) => e.type === 'sk1.fire.attack')!.payload as { attack: { mode: string } }).attack.mode).toBe('subsequentFirst');
    expect(rofEvent(t)).toEqual({ colored: 1, kept: [], lost: [{ sw: 'lmg', rof: 1, why: 'final' }] });
    expect(t.state.pieces['lmg']!.tags).toMatchObject({ fire: 'final' });
    expect(t.state.pieces['lmg']!.tags['rofFired']).toBeUndefined();
    expect(t.state.pieces['hs']!.tags['fire']).toBe('final');
    expect(rofChoices({ state: t.state } as never)).toEqual([]);
  });

  it('the squad fired with its MMG in the DFPh: through the end of the Player Turn every marker comes off, and next turn the MMG keeps ROF again', () => {
    // Every roll 1+2. DR 1+2 in the DFPh: the squad is marked Final, the MMG keeps ROF unmarked; the phase's end marks it.
    // Then on into the German Player Turn: the PFPh shot with the squad (DR 1+2 again) keeps the MMG's ROF (SK1 3.2.2).
    const { engine, state } = makeEngine({ terrain, extra: [testFire], pieces, dice: [1, 2, 1, 2, 1, 2, 1, 2], startPhase: 'DFPh' });
    let s = act(engine, state, { type: 'fire', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } }).state;
    expect(s.pieces['g1']!.tags['fire']).toBe('final');
    expect(s.pieces['gMMG']!.tags['rofFired']).toBe('final');
    const start = s.attacker;
    for (let i = 0; i < 60 && !(s.attacker !== start && s.phase === 'PFPh'); i++) {
      const d = engine.currentDecision(s)!;
      const l = engine.legalActions(s, d.owner);
      s = engine.submit(s, l.find((a) => a.type === 'endPhase') ?? l.find((a) => a.type === 'defPass') ?? l[0]!).state;
    }
    expect([s.attacker, s.phase]).toEqual(['ge', 'PFPh']);
    for (const id of ['g1', 'gMMG']) {
      expect(s.pieces[id]!.tags['fire'], id).toBeUndefined();
      expect(s.pieces[id]!.tags['rofFired'], id).toBeUndefined();
      expect(s.pieces[id]!.tags['firedSw'], id).toBeUndefined();
    }
    const t = act(engine, s, { type: 'fire', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(t.state.pieces['gMMG']!.tags['rofFired']).toBe('prep');
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
  });
});

// Full ASL keeps A8.41/A9.2: ordinary Final Fire places no counter, so an unmarked MG keeps Multiple ROF in the DFPh
// beside a unit that fired; it is marked only on losing ROF. The Starter Kit's Final Fire counter rule for SFF and FPF
// does not apply either.
describe('Multiple ROF in Final Fire under full ASL (ASLRB A8.41, A9.2)', () => {
  const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];

  it('a MG fired with its squad in the DFPh keeps ROF on a low colored dr and fires again', () => {
    const { engine, state } = makeEngine({ terrain, modules: ASL, extra: [testFire], pieces, dice: [1, 2, 1, 2, 1, 2, 1, 2], startPhase: 'DFPh' });
    expect(engine.env(state).query('fire.finalEndsRof', { mode: 'final' }, true)).toBe(false);
    const t = act(engine, state, { type: 'test.fire', mode: 'final', decl: { units: ['g1'], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
    expect(t.state.pieces['gMMG']!.tags['fire']).toBeUndefined();
    const t2 = act(engine, t.state, { type: 'fire', decl: { units: [], sw: ['gMMG'], target: 'yN5' } });
    expect(rofEvent(t2)).toEqual({ colored: 2, kept: [{ sw: 'gMMG', rof: 2 }], lost: [] });
  });
});
