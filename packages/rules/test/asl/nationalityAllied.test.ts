import { describe, expect, it } from 'vitest';
import type { Action, Ctx, Engine, GameEvent, GameState, RuleModule } from '@asl/engine';
import { P as MP, type FailMcFn } from '../../src/sk1/morale';
import {
  CZ_DEF,
  CZ_DEF_ID,
  GURKHA_HTH,
  aslCoreModules,
  captureDrm,
  ccAttackPreview,
  gurkhaHthIllegal,
  isLax,
  isStealthy,
  piecesModule,
  surrenderExempt,
  turnModule,
  type CounterDef,
  type HexTerrainSpec,
  type ScenarioDef,
} from '../../src';

type SsrRef = ScenarioDef['ssr'][number];
import { sk1CoreModules } from '../../src/sk1';
import { assaultFireModule, sk2CoreModules } from '../../src/sk2';
import { sk3CoreModules } from '../../src/sk3';
import { playerTurnLeftovers } from '../../src/common/tagLifecycle';
import { act, makeEngine, type PieceSpec } from '../fixtures';

/*
 * British, Italian and Allied Minor Nationality Distinctions (ASLRB A25.31, A25.42, A25.43, A25.44, A25.63, A25.64, A25.9).
 * Board u is Open Ground (no Ambush unless a test lays out woods). Fixture Kill Numbers at 1:1: 5, Hand-to-Hand 7.
 */

const ASL: RuleModule[] = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const sq = (id: string, nat: string, q: string, fp: number, range: number, morale: number, broken: number, more: Record<string, unknown> = {}): CounterDef =>
  ({ id, nationality: nat, kind: 'squad', quality: q, fp, range, morale, brokenMorale: broken, selfRally: false, assaultFire: false, elrExempt: false, ...more }) as CounterDef;
const hs = (id: string, nat: string, q: string, fp: number, range: number, morale: number, broken: number, more: Record<string, unknown> = {}): CounterDef =>
  ({ ...sq(id, nat, q, fp, range, morale, broken, more), kind: 'hs' }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  [CZ_DEF_ID]: CZ_DEF as unknown as CounterDef,
  'br.458': sq('br.458', 'br', 'E', 4, 5, 8, 8, { elrReplacement: 'br.457', reducesTo: 'br.248' }),
  'br.248': hs('br.248', 'br', 'E', 2, 4, 8, 8),
  'br.248u': hs('br.248u', 'br', 'E', 2, 4, 8, 8, { elrExempt: true }),
  'br.336': sq('br.336', 'br', 'G', 3, 3, 6, 6),
  'br.747': sq('br.747', 'br', 'E', 7, 4, 7, 7, { elrExempt: true }),
  'br.666': sq('br.666', 'br', '1', 6, 6, 6, 6),
  'br.648': sq('br.648', 'br', 'E', 6, 4, 8, 8, { elrExempt: true }),
  'it.346': sq('it.346', 'it', '1', 3, 4, 6, 6, { reducesTo: 'it.146' }),
  'it.447': sq('it.447', 'it', 'E', 4, 4, 7, 7),
  'it.L8': { id: 'it.L8', nationality: 'it', kind: 'leader', morale: 8, brokenMorale: 8, leadership: 0, selfRally: true } as CounterDef,
  'al.457': sq('al.457', 'al', '1', 4, 5, 7, 6, { elrReplacement: 'al.437' }),
  'al.437': sq('al.437', 'al', '2', 4, 3, 7, 6),
  'al.458.po': sq('al.458.po', 'al', 'E', 4, 5, 8, 8, { assaultFire: true }),
};
const BR_GE = (ssr: SsrRef[] = [], elr = 2): Partial<ScenarioDef> => ({
  firstSide: 'br',
  sides: [
    { side: 'br', name: 'British', nationality: 'br', elr },
    { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
  ],
  ssr,
});
const GURKHA: SsrRef = { module: 'gurkha', params: { side: 'br' }, text: '' };
const ANZAC: SsrRef = { module: 'anzac', params: { side: 'br' }, text: '' };
const ev = <T,>(events: GameEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.payload as T);
const testModule: RuleModule = {
  id: 'test.nationalityAllied',
  install(r) {
    r.action<Action & { unit: string; by: number }>({ type: 'test.failMc', decisionKinds: ['phase'], resolve: (ctx: Ctx, a) => ctx.proc<FailMcFn>(MP.failMc)(ctx, a.unit, a.by, 'test MC') });
  },
};

/** A CC in uO5: the advancing side's units carry `advancedInto`; the game stands at the first CC declaration. */
function cc(pieces: PieceSpec[], opts: { scenario?: Partial<ScenarioDef>; dice?: number[]; terrain?: Record<string, HexTerrainSpec> } = {}) {
  const g = makeEngine({ board: 'u', scenario: opts.scenario ?? BR_GE([GURKHA]), modules: ASL, startPhase: 'APh', pieces, counters: COUNTERS, dice: opts.dice, terrain: opts.terrain, hexMarkers: { uO5: { cc: true } } });
  return { engine: g.engine, state: toDeclare(g.engine, act(g.engine, g.state, { type: 'endPhase' }).state) };
}
function toDeclare(engine: Engine, s: GameState) {
  for (let i = 0; i < 10 && ['ccAnnounce', 'ccArrange', 'ccHex'].includes(engine.currentDecision(s)?.kind ?? ''); i++) {
    const legal = engine.legalActions(s, engine.currentDecision(s)!.owner);
    s = act(engine, s, legal.find((a) => a.type === 'cc.announced' || a.type === 'cc.arranged' || a.type === 'cc.chooseHex')!).state;
  }
  return s;
}
const adv = (id: string, def: string, side: string, tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def, side, hex: 'uO5', tags: { advancedInto: 'uO5', ...tags } });
const at = (id: string, def: string, side: string, tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def, side, hex: 'uO5', tags });
const hthOffered = (engine: Engine, s: GameState) =>
  engine
    .legalActions(s, engine.currentDecision(s)!.owner)
    .filter((a) => a.type === 'cc.handToHand')
    .map((a) => ({ type: a.type, hex: a['hex'] }));
/** Answer any withdrawal offer (A11.2) by staying. */
function stay(engine: Engine, s: GameState) {
  for (let i = 0; i < 5 && engine.currentDecision(s)?.kind === 'ccWithdraw'; i++) {
    s = act(engine, s, engine.legalActions(s, engine.currentDecision(s)!.owner).find((a) => a.type !== 'cc.withdraw')!).state;
  }
  return s;
}

describe('A25.43: Gurkha Hand-to-Hand CC at the Gurkha player\'s option', () => {
  it('the ATTACKER\'s Gurkhas are offered Hand-to-Hand at their declaration; taken, the Location is marked and the CC uses the red Kill Numbers and -1', () => {
    const { engine, state } = cc([adv('g', 'br.458', 'br'), at('e', 'ge.467', 'ge')]);
    expect(engine.currentDecision(state)).toMatchObject({ kind: 'ccDeclare', owner: 'br' });
    const before = ccAttackPreview(engine.env(state), 'uO5', 'br', { attackers: ['g'], targets: ['e'] });
    expect(before).toMatchObject({ odds: '1:1', kill: 5, drm: 0, killNotes: [] });
    expect(hthOffered(engine, state)).toEqual([{ type: 'cc.handToHand', hex: 'uO5' }]);
    const t = act(engine, state, { type: 'cc.handToHand', hex: 'uO5' });
    expect(t.state.hexMarkers['uO5']).toMatchObject({ cc: true, hth: GURKHA_HTH });
    expect(ev(t.events, 'asl.gurkha.handToHand')).toEqual([{ hex: 'uO5', side: 'br' }]);
    // The decision stays: the Gurkha player now declares his attacks.
    expect(engine.currentDecision(t.state)).toMatchObject({ kind: 'ccDeclare', owner: 'br' });
    const env = engine.env(t.state);
    const after = ccAttackPreview(env, 'uO5', 'br', { attackers: ['g'], targets: ['e'] });
    expect(after).toMatchObject({ odds: '1:1', kill: 7, drm: -1, killNotes: ['Hand-to-Hand'] });
    expect(after.drmNotes.map((n) => n.label)).toContain('-1 Gurkha Hand-to-Hand (A25.43)');
    // J2.31: it "affects all units of both sides": the German attack uses the red Kill Numbers too, without the Gurkha -1.
    expect(ccAttackPreview(env, 'uO5', 'ge', { attackers: ['e'], targets: ['g'] })).toMatchObject({ kill: 7, drm: 0 });
    expect(hthOffered(engine, t.state)).toEqual([]);
    expect(gurkhaHthIllegal(env, 'br', 'uO5')).toBe('This Close Combat is already Hand-to-Hand (ASLRB J2.31)');
  });

  it('a pinned Gurkha attacks without the -1 (A25.43 "unless every Gurkha ... is pinned/Unarmed")', () => {
    const { engine, state } = cc([adv('g', 'br.458', 'br'), adv('p', 'br.458', 'br', { pinned: true }), at('e', 'ge.467', 'ge')]);
    const env = engine.env(act(engine, state, { type: 'cc.handToHand', hex: 'uO5' }).state);
    // 2 FP vs 4: 1:2, Hand-to-Hand Kill Number 6.
    expect(ccAttackPreview(env, 'uO5', 'br', { attackers: ['p'], targets: ['e'] })).toMatchObject({ odds: '1:2', kill: 6, drm: 0 });
    expect(ccAttackPreview(env, 'uO5', 'br', { attackers: ['g', 'p'], targets: ['e'] })).toMatchObject({ drm: -1 });
  });

  it('refused with the engine\'s reason: not Gurkhas, every Gurkha pinned, the DEFENDER that did not Ambush, only a vehicle to fight', () => {
    const plain = cc([adv('g', 'br.458', 'br'), at('e', 'ge.467', 'ge')], { scenario: BR_GE() });
    expect(hthOffered(plain.engine, plain.state)).toEqual([]);
    expect(gurkhaHthIllegal(plain.engine.env(plain.state), 'br', 'uO5')).toBe('No unbroken Gurkha Infantry unit in this Close Combat (ASLRB A25.43)');

    const pinned = cc([adv('g', 'br.458', 'br', { pinned: true }), at('e', 'ge.467', 'ge')]);
    expect(hthOffered(pinned.engine, pinned.state)).toEqual([]);
    expect(pinned.engine.validate(pinned.state, { side: 'br', decisionId: pinned.engine.currentDecision(pinned.state)!.id, type: 'cc.handToHand', hex: 'uO5' } as Action)).toBe(
      'Every Gurkha unit here is pinned or withdrawing (ASLRB A25.43)',
    );

    // The Germans advanced in: the Gurkhas are the DEFENDER at their declaration (after the ATTACKER's).
    const defending = cc([adv('e', 'ge.467', 'ge'), at('g', 'br.458', 'br')], { scenario: { ...BR_GE([GURKHA]), firstSide: 'ge' } });
    let s = act(defending.engine, defending.state, { type: 'cc.declare', attacks: [] }).state;
    expect(defending.engine.currentDecision(s)).toMatchObject({ kind: 'ccDeclare', owner: 'br' });
    expect(hthOffered(defending.engine, s)).toEqual([]);
    expect(gurkhaHthIllegal(defending.engine.env(s), 'br', 'uO5')).toBe('Only when a Gurkha unit is the ATTACKER in the CC/Melee, or Ambushes the enemy (ASLRB A25.43, J2.31)');

    const tank = cc([adv('g', 'br.458', 'br'), at('t', 'ge.pzivf2', 'ge', { vca: 0, ca: 0 })]);
    expect(tank.engine.currentDecision(tank.state)).toMatchObject({ kind: 'ccDeclare', owner: 'br' });
    expect(gurkhaHthIllegal(tank.engine.env(tank.state), 'br', 'uO5')).toBe('Never vs a vehicle or a pillbox occupant (ASLRB A25.43, J2.31)');
    s = tank.state;
    expect(hthOffered(tank.engine, s)).toEqual([]);
  });

  it('hidden information: beside a Known tank, a "?" that is a real squad or a Dummy gives the same answer (it may be Infantry)', () => {
    const offered = (hidden: PieceSpec) => {
      const g = cc([adv('g', 'br.458', 'br'), at('t', 'ge.pzivf2', 'ge', { vca: 0, ca: 0 }), hidden]);
      return [g.engine.currentDecision(g.state)?.kind, gurkhaHthIllegal(g.engine.env(g.state), 'br', 'uO5'), hthOffered(g.engine, g.state)];
    };
    const real = offered(at('e', 'ge.467', 'ge', { concealed: true }));
    expect(real).toEqual(['ccDeclare', null, [{ type: 'cc.handToHand', hex: 'uO5' }]]);
    expect(offered({ id: 'e', def: CZ_DEF_ID, side: 'ge', hex: 'uO5' })).toEqual(real);
  });

  it('Ambushed Gurkhas may not; Gurkhas that Ambush may, even as the DEFENDER (A25.43)', () => {
    const woods = { uO5: { terrain: 'woods' } } as Record<string, HexTerrainSpec>;
    // The British advance into woods; Ambush drs: British 6 (-1 Stealthy: 5), German 1: the Germans Ambush.
    const ambushed = cc([adv('g', 'br.458', 'br'), at('e', 'ge.467', 'ge')], { terrain: woods, dice: [6, 1, 6, 6, 6, 6] });
    expect(ambushed.engine.currentDecision(ambushed.state)).toMatchObject({ kind: 'ccDeclare', owner: 'ge' });
    let s = act(ambushed.engine, ambushed.state, { type: 'cc.declare', attacks: [] }).state;
    expect(ambushed.engine.currentDecision(s)).toMatchObject({ kind: 'ccDeclare', owner: 'br' });
    expect(hthOffered(ambushed.engine, s)).toEqual([]);
    expect(gurkhaHthIllegal(ambushed.engine.env(s), 'br', 'uO5')).toBe('Every Gurkha unit here was Ambushed this phase (ASLRB A25.43, J2.31)');

    // The Germans advance into woods; Ambush drs: German 6, British 2 (-1 Stealthy: 1): the Gurkhas Ambush.
    const ambushing = cc([adv('e', 'ge.467', 'ge'), at('g', 'br.458', 'br')], { scenario: { ...BR_GE([GURKHA]), firstSide: 'ge' }, terrain: woods, dice: [6, 2, 6, 6, 6, 6] });
    s = ambushing.state;
    expect(ambushing.engine.currentDecision(s)).toMatchObject({ kind: 'ccDeclare', owner: 'br' });
    expect(hthOffered(ambushing.engine, s)).toEqual([{ type: 'cc.handToHand', hex: 'uO5' }]);
  });

  it('the Hand-to-Hand counter goes when the CC ends without a Melee', () => {
    const { engine, state } = cc([adv('g', 'br.458', 'br'), at('e', 'ge.467', 'ge')], { dice: [1, 1, 6, 6] });
    let s = act(engine, state, { type: 'cc.handToHand', hex: 'uO5' }).state;
    s = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['g'], targets: ['e'] }] }).state;
    s = stay(engine, act(engine, s, { type: 'cc.declare', attacks: [] }).state);
    expect(s.pieces['e']!.loc.kind).toBe('eliminated');
    expect(s.hexMarkers['uO5']?.['hth']).toBeUndefined();
    expect(s.hexMarkers['uO5']?.['cc']).toBeUndefined();
  });

  it('across turns: a Hand-to-Hand Melee stays Hand-to-Hand into the enemy Player Turn, for both sides, and its counter goes with the Melee', () => {
    // Both attacks miss (DR 12): Melee. Then play on to the German CCPh, where the Melee is fought again.
    const { engine, state } = cc([adv('g', 'br.458', 'br'), at('e', 'ge.467', 'ge')], { dice: [6, 6, 6, 6, ...new Array(60).fill(3)] });
    let s = act(engine, state, { type: 'cc.handToHand', hex: 'uO5' }).state;
    s = act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['g'], targets: ['e'] }] }).state;
    s = stay(engine, act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['e'], targets: ['g'] }] }).state);
    expect(s.hexMarkers['uO5']).toMatchObject({ melee: true, hth: GURKHA_HTH });
    for (let i = 0; i < 80 && !(s.attacker === 'ge' && engine.currentDecision(s)?.kind === 'ccDeclare'); i++) {
      const d = engine.currentDecision(s)!;
      const legal = engine.legalActions(s, d.owner);
      const pick = legal.find((a) => a.type === 'endPhase') ?? legal.find((a) => a.type === 'cc.announced' || a.type === 'cc.arranged' || a.type === 'cc.chooseHex') ?? legal[0]!;
      s = act(engine, s, pick).state;
      if (s.attacker === 'ge') expect(s.hexMarkers['uO5']).toMatchObject({ melee: true, hth: GURKHA_HTH });
    }
    expect(s).toMatchObject({ attacker: 'ge', phase: 'CCPh' });
    expect(engine.currentDecision(s)).toMatchObject({ kind: 'ccDeclare', owner: 'ge' });
    // The German ATTACKER's attack is Hand-to-Hand too; the Gurkhas, now the DEFENDER, keep their -1.
    const env = engine.env(s);
    expect(ccAttackPreview(env, 'uO5', 'ge', { attackers: ['e'], targets: ['g'] })).toMatchObject({ kill: 7, drm: 0 });
    expect(ccAttackPreview(env, 'uO5', 'br', { attackers: ['g'], targets: ['e'] })).toMatchObject({ kill: 7, drm: -1 });
    // The Gurkhas eliminate the Germans (DR 2 under 7): the Melee and its Hand-to-Hand end.
    s = act(engine, s, { type: 'cc.declare', attacks: [] }).state;
    s = stay(engine, act(engine, s, { type: 'cc.declare', attacks: [{ attackers: ['g'], targets: ['e'] }] }).state);
    expect(s.pieces['e']!.loc.kind).toBe('eliminated');
    expect(s.hexMarkers['uO5']?.['melee']).toBeUndefined();
    expect(s.hexMarkers['uO5']?.['hth']).toBeUndefined();
    expect(playerTurnLeftovers(s)).toEqual([]);
  });
});

describe('A25.43: Gurkhas are Commandos unless Green, Stealthy, never Disrupted, never surrender in the RtPh', () => {
  const game = (pieces: PieceSpec[], ssr: SsrRef[] = [GURKHA]) =>
    makeEngine({ board: 'u', scenario: BR_GE(ssr), modules: ASL, extra: [testModule], startPhase: 'PFPh', pieces, counters: COUNTERS });

  it('ELR 5 for a Gurkha, the side\'s ELR for a Green one or a plain British unit (H1.24); Stealthy unless Lax (A11.17)', () => {
    const { engine, state } = game([
      { id: 'g', def: 'br.458', side: 'br', hex: 'uB2' },
      { id: 'n', def: 'br.336', side: 'br', hex: 'uB4' },
      { id: 'l', def: 'br.L80', side: 'br', hex: 'uB6' },
      { id: 'm', def: 'br.336', side: 'br', hex: 'uB6' },
    ]);
    const env = engine.env(state);
    expect(state.pieces['g']!.tags['gurkha']).toBe(true);
    expect(['g', 'n', 'm'].map((u) => env.query('unit.elr', { unit: u }, 2))).toEqual([5, 2, 2]);
    // The Green Gurkha alone is Inexperienced, so Lax, so not Stealthy; with a leader it is Stealthy.
    expect(['g', 'n', 'm'].map((u) => isStealthy(env, state.pieces[u]!))).toEqual([true, false, true]);
    const plain = game([{ id: 'p', def: 'br.458', side: 'br', hex: 'uB2' }], []);
    expect(plain.engine.env(plain.state).query('unit.elr', { unit: 'p' }, 2)).toBe(2);
    expect(isStealthy(plain.engine.env(plain.state), plain.state.pieces['p']!)).toBe(false);
  });

  it('a Gurkha squad failing a MC by more than 5 is Replaced (its Morale not underscored) and stays a Gurkha', () => {
    const { engine, state } = game([{ id: 'g', def: 'br.458', side: 'br', hex: 'uB2' }]);
    const t = act(engine, state, { type: 'test.failMc', unit: 'g', by: 6 });
    expect(t.state.pieces['g']).toMatchObject({ defId: 'br.457', tags: { broken: true, gurkha: true } });
  });

  it('an underscored Gurkha HS failing by more than 5 is only broken, never Disrupted; it never surrenders in the RtPh', () => {
    const { engine, state } = game([{ id: 'g', def: 'br.248u', side: 'br', hex: 'uB2' }]);
    const t = act(engine, state, { type: 'test.failMc', unit: 'g', by: 6 });
    expect(t.state.pieces['g']!.tags).toMatchObject({ broken: true });
    expect(t.state.pieces['g']!.tags['disrupted']).toBeUndefined();
    expect(ev(t.events, 'asl.notDisrupted')).toEqual([{ unit: 'g', failedBy: 6, elr: 5, why: 'Gurkha: only broken, never Disrupted (ASLRB A25.43, A19.12)' }]);
    expect(surrenderExempt(engine.env(t.state), t.state.pieces['g']!, 'ge')).toBe('Gurkha: never surrenders by the RtPh method (ASLRB A25.43, A20.21)');
  });
});

describe('A25.44: ANZAC are Stealthy unless Green', () => {
  it('a Good Order ANZAC squad is Stealthy; a Green one stacked with a leader is neither Lax nor Stealthy; a broken one is not', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: BR_GE([ANZAC]),
      modules: ASL,
      pieces: [
        { id: 'a', def: 'br.458', side: 'br', hex: 'uB2' },
        { id: 'l', def: 'br.L80', side: 'br', hex: 'uB4' },
        { id: 'g', def: 'br.336', side: 'br', hex: 'uB4' },
        { id: 'b', def: 'br.458', side: 'br', hex: 'uB6', tags: { broken: true } },
      ],
      counters: COUNTERS,
    });
    const env = engine.env(state);
    expect(state.pieces['a']!.tags['anzac']).toBe(true);
    expect(isStealthy(env, state.pieces['a']!)).toBe(true);
    expect(isLax(env, state.pieces['g']!)).toBe(false);
    expect(isStealthy(env, state.pieces['g']!)).toBe(false);
    expect(isStealthy(env, state.pieces['b']!)).toBe(false);
    // The ELR stays the side's: ANZAC are not Commandos.
    expect(env.query('unit.elr', { unit: 'a' }, 2)).toBe(2);
  });
});

describe('A25.6: Italians', () => {
  const IT_GE: Partial<ScenarioDef> = { firstSide: 'it', sides: [{ side: 'it', name: 'Italian', nationality: 'it', elr: 2 }, { side: 'br', name: 'British', nationality: 'br', elr: 3 }] };

  it('A25.64: non-elite Italians are Lax (+1 to the Ambush dr); elite Italians and Italian leaders are not', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: IT_GE,
      modules: ASL,
      pieces: [
        { id: 'f', def: 'it.346', side: 'it', hex: 'uB2' },
        { id: 'e', def: 'it.447', side: 'it', hex: 'uB4' },
        { id: 'l', def: 'it.L8', side: 'it', hex: 'uB4' },
      ],
      counters: COUNTERS,
    });
    const env = engine.env(state);
    expect(['f', 'e', 'l'].map((u) => isLax(env, state.pieces[u]!))).toEqual([true, false, false]);
    expect(env.explain('cc.ambushDrm', { hex: 'uB2', side: 'it', units: ['f'] }, 0).value).toBe(1);
    expect(env.explain('cc.ambushDrm', { hex: 'uB4', side: 'it', units: ['e', 'l'] }, 0).value).toBe(0);
    // The Starter Kit's ruleset has no Lax.
    const sk = makeEngine({ board: 'u', scenario: IT_GE, modules: [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules], pieces: [{ id: 'f', def: 'it.346', side: 'it', hex: 'uB2' }], counters: COUNTERS });
    expect(sk.engine.env(sk.state).query('cc.ambushDrm', { hex: 'uB2', side: 'it', units: ['f'] }, 0)).toBe(0);
  });

  it('A25.63: no capture +1 against non-elite Italians, the usual +1 against elite ones', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: IT_GE,
      modules: ASL,
      pieces: [
        { id: 'f', def: 'it.346', side: 'it', hex: 'uB2' },
        { id: 'e', def: 'it.447', side: 'it', hex: 'uB4' },
      ],
      counters: COUNTERS,
    });
    const env = engine.env(state);
    expect([captureDrm(env, 'f'), captureDrm(env, 'e')]).toEqual([0, 1]);
  });
});

describe('A25.31, A25.42: British elite units and the ELR', () => {
  it('a 7-4-7 has ELR 5 beside a 6-6-6 at the side\'s ELR 2 (A25.31: underscored Morale); the 6-4-8 too (A25.42)', () => {
    const { engine, state } = makeEngine({
      board: 'u',
      scenario: BR_GE(),
      modules: ASL,
      pieces: [
        { id: 'a', def: 'br.747', side: 'br', hex: 'uB2' },
        { id: 'b', def: 'br.666', side: 'br', hex: 'uB2' },
        { id: 'c', def: 'br.648', side: 'br', hex: 'uB4' },
      ],
      counters: COUNTERS,
    });
    const env = engine.env(state);
    expect(['a', 'b', 'c'].map((u) => env.query('unit.elr', { unit: u }, 2))).toEqual([5, 2, 5]);
  });
});

describe('A25.9: Allied Minors', () => {
  const vs = (enemyNat: string, nation: string | undefined, enemyUnits: string[] = ['it.346']): Partial<ScenarioDef> =>
    ({
      firstSide: 'al',
      sides: [
        { side: 'al', name: 'Allied', nationality: 'al', elr: 3, ...(nation ? { minorNation: nation } : {}) },
        { side: 'ax', name: 'Axis', nationality: enemyNat, elr: 3 },
      ],
      forces: [{ side: 'ax', units: enemyUnits.map((def) => ({ def, count: 1 })), setup: { kind: 'area', description: 'test', hexes: ['uB8'] } }],
    }) as unknown as Partial<ScenarioDef>;
  const morale = (scenario: Partial<ScenarioDef>, tags: PieceSpec['tags'] = { broken: true }, def = 'al.457') => {
    const { engine, state } = makeEngine({ board: 'u', scenario, modules: ASL, pieces: [{ id: 'a', def, side: 'al', hex: 'uB2', tags }], counters: COUNTERS });
    return engine.env(state).query('unit.morale', { unit: 'a' }, 0);
  };

  it('Greek and Yugoslav broken MMC opposing an all-Italian OB have broken Morale +1; not Polish, not unbroken, not vs a mixed OB', () => {
    expect(morale(vs('it', 'greek'))).toBe(7);
    expect(morale(vs('it', 'yugoslav'))).toBe(7);
    expect(morale(vs('it', 'greek'), {})).toBe(7);
    expect(morale(vs('it', 'polish'))).toBe(6);
    expect(morale(vs('it', undefined))).toBe(6);
    expect(morale(vs('it', 'greek', ['it.346', 'ge.467']))).toBe(6);
    expect(morale(vs('ge', 'greek', ['ge.467']))).toBe(6);
  });

  it('the assault-fire SSR gives a plain Allied Minor squad Assault Fire (A25.9 for Polish and Belgian squads); the Polish counter prints it', () => {
    const scenario = (ssr: SsrRef[]) => ({ ...vs('ge', 'belgian', ['ge.467']), ssr });
    const run = (ssr: SsrRef[], def: string) => {
      const { engine, state } = makeEngine({ board: 'u', scenario: scenario(ssr), modules: ASL, extra: [assaultFireModule], pieces: [{ id: 'a', def, side: 'al', hex: 'uB2' }], counters: COUNTERS });
      return engine.env(state).query('unit.assaultFire', { unit: 'a' }, (COUNTERS[def] as { assaultFire: boolean }).assaultFire);
    };
    expect(run([], 'al.457')).toBe(false);
    expect(run([{ module: 'assault-fire', params: { side: 'al', defs: ['al.457'] }, text: '' }], 'al.457')).toBe(true);
    expect(run([], 'al.458.po')).toBe(true);
  });
});
