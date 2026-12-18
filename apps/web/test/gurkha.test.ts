import { describe, expect, it } from 'vitest';
import type { Engine, GameState, LoggedEvent } from '@asl/engine';
import { aslCoreModules, piecesModule, sk1CoreModules, sk2CoreModules, sk3CoreModules, turnModule, type CounterDef, type ScenarioDef } from '@asl/rules';
import { act, makeEngine, type PieceSpec } from '../../../packages/rules/test/fixtures';
import { describeEvents } from '../src/game/describe';
import { alliedCardLines, gurkhaHthEntry, gurkhaHthMarkers, hthCounter } from '../src/game/gurkha';
import { elrCardLines } from '../src/game/nationality';
import { t as text } from '../src/i18n';
import { SK1_TABLES } from '@asl/content';

/*
 * British, Italian and Allied Minor Nationality Distinctions as the player is offered them (ASLRB A25.43, A25.44, A25.64,
 * A25.9): the "Hand-to-Hand (Gurkha)" entry at the Gurkha player's CC declaration, open or greyed with the engine's reason;
 * the H-t-H counters once taken; the log line; the hover card's lines.
 */

const ASL = [piecesModule, turnModule, ...sk1CoreModules, ...sk2CoreModules, ...sk3CoreModules, ...aslCoreModules];
const sq = (id: string, nat: string, q: string, fp: number, morale: number): CounterDef =>
  ({ id, nationality: nat, kind: 'squad', quality: q, fp, range: 4, morale, brokenMorale: morale, selfRally: false, assaultFire: false, elrExempt: false }) as CounterDef;
const COUNTERS: Record<string, CounterDef> = {
  'br.458': sq('br.458', 'br', 'E', 4, 8),
  'br.336': sq('br.336', 'br', 'G', 3, 6),
  'it.346': sq('it.346', 'it', '1', 3, 6),
  'al.457': { ...sq('al.457', 'al', '1', 4, 7), brokenMorale: 6 } as CounterDef,
};
const scenario = (ssr: { module: string; params: Record<string, unknown> }[], ruleset = 'full-asl'): Partial<ScenarioDef> =>
  ({
    firstSide: 'br',
    ruleset,
    sides: [
      { side: 'br', name: 'British', nationality: 'br', elr: 2 },
      { side: 'ge', name: 'German', nationality: 'ge', elr: 3 },
    ],
    ssr,
  }) as Partial<ScenarioDef>;
const GURKHA = { module: 'gurkha', params: { side: 'br' } };

function cc(pieces: PieceSpec[], sc: Partial<ScenarioDef> = scenario([GURKHA])) {
  const g = makeEngine({ board: 'u', scenario: sc, modules: ASL, startPhase: 'APh', pieces, counters: COUNTERS, hexMarkers: { uO5: { cc: true } } });
  let s = act(g.engine, g.state, { type: 'endPhase' }).state;
  for (let i = 0; i < 10 && ['ccAnnounce', 'ccArrange', 'ccHex'].includes(g.engine.currentDecision(s)?.kind ?? ''); i++) {
    const legal = g.engine.legalActions(s, g.engine.currentDecision(s)!.owner);
    s = act(g.engine, s, legal.find((a) => a.type === 'cc.announced' || a.type === 'cc.arranged' || a.type === 'cc.chooseHex')!).state;
  }
  return { engine: g.engine, state: s };
}
const entry = (engine: Engine, s: GameState, hex = 'uO5') => {
  const d = engine.currentDecision(s)!;
  return gurkhaHthEntry(engine.env(s), d, hex, engine.legalActions(s, d.owner));
};
const gurkha = (id: string, tags: PieceSpec['tags'] = {}): PieceSpec => ({ id, def: 'br.458', side: 'br', hex: 'uO5', tags: { advancedInto: 'uO5', ...tags } });
const german: PieceSpec = { id: 'e', def: 'ge.467', side: 'ge', hex: 'uO5' };

describe('the "Hand-to-Hand (Gurkha)" entry (A25.43)', () => {
  it('offered on the CC Location at the Gurkha ATTACKER\'s declaration; taken, the H-t-H counters and the log line', () => {
    const { engine, state } = cc([gurkha('g'), german]);
    const e = entry(engine, state)!;
    expect(e).toMatchObject({ label: text('game.gurkha.hth'), disabled: null, action: { type: 'cc.handToHand', hex: 'uO5' } });
    expect(e.hint).toMatch(/red Kill Numbers for both sides/);
    // Not on another hex's wheel.
    expect(entry(engine, state, 'uO6')).toBeNull();
    const t = act(engine, state, e.action!);
    expect(gurkhaHthMarkers(t.state.hexMarkers['uO5'])).toBe(true);
    // The CC overlay shows the H-t-H CC counter (the H-t-H Melee counter once the Melee goes on); none for a plain CC.
    expect(hthCounter(t.state.hexMarkers['uO5'])).toBe('H2HCC');
    expect(hthCounter({ ...t.state.hexMarkers['uO5'], melee: true })).toBe('H2H');
    expect(hthCounter(state.hexMarkers['uO5'])).toBeNull();
    expect(describeEvents(engine.env(t.state), t.events as LoggedEvent[]).map((l) => l.text)).toContain(
      "British make the Close Combat in O5 Hand-to-Hand (Gurkhas, A25.43): red Kill Numbers for both sides while the Melee lasts; -1 to an armed, unpinned Gurkha's attack on Infantry (J2.31)",
    );
    // Once taken: greyed with the reason.
    expect(entry(engine, t.state)).toMatchObject({ disabled: 'This Close Combat is already Hand-to-Hand (ASLRB J2.31)', action: null });
  });

  it('greyed with the engine\'s reason when every Gurkha is pinned, or only a vehicle is there to fight', () => {
    const pinned = cc([gurkha('g', { pinned: true }), german]);
    expect(entry(pinned.engine, pinned.state)).toMatchObject({ label: text('game.gurkha.hth'), disabled: 'Every Gurkha unit here is pinned or withdrawing (ASLRB A25.43)', action: null });
    const tank = cc([gurkha('g'), { id: 't', def: 'ge.pzivf2', side: 'ge', hex: 'uO5', tags: { vca: 0, ca: 0 } }]);
    expect(entry(tank.engine, tank.state)).toMatchObject({ disabled: 'Never vs a vehicle or a pillbox occupant (ASLRB A25.43, J2.31)' });
  });

  it('absent without Gurkhas, and in the Starter Kit rules', () => {
    const plain = cc([gurkha('g'), german], scenario([]));
    expect(entry(plain.engine, plain.state)).toBeNull();
    const sk = cc([gurkha('g'), german], scenario([GURKHA], 'sk'));
    expect(entry(sk.engine, sk.state)).toBeNull();
  });
});

describe('hover-card lines (A25.43, A25.44, A25.64, A25.9)', () => {
  it('a unit with an ELR of its own shows it; one with the side\'s does not (A1.23, A25.43, H1.24)', () => {
    const { engine, state } = makeEngine({ board: 'u', scenario: scenario([GURKHA]), modules: ASL, pieces: [{ id: 'g', def: 'br.458', side: 'br', hex: 'uB2' }, { id: 'n', def: 'br.336', side: 'br', hex: 'uB4' }], counters: COUNTERS });
    const env = engine.env(state);
    expect(elrCardLines(env, state.pieces['g']!).map((l) => l.label)).toEqual(['ELR 5, its own: the side\'s is 2 (ASLRB A25.43, H1.24)']);
    // A Green Gurkha is no Commando: the side's ELR.
    expect(elrCardLines(env, state.pieces['n']!)).toEqual([]);
    const sk = makeEngine({ board: 'u', scenario: scenario([GURKHA], 'sk'), modules: ASL, pieces: [{ id: 'g', def: 'br.458', side: 'br', hex: 'uB2' }], counters: COUNTERS });
    expect(elrCardLines(sk.engine.env(sk.state), sk.state.pieces['g']!)).toEqual([]);
  });

  it('Gurkha, ANZAC, a Lax Italian, a Greek broken side vs Italians', () => {
    const lines = (sc: Partial<ScenarioDef>, pieces: PieceSpec[]) => {
      const { engine, state } = makeEngine({ board: 'u', scenario: sc, modules: ASL, pieces, counters: COUNTERS });
      return Object.fromEntries(pieces.map((p) => [p.id, alliedCardLines(engine.env(state), state.pieces[p.id]!).map((l) => l.label)]));
    };
    expect(lines(scenario([GURKHA]), [{ id: 'g', def: 'br.458', side: 'br', hex: 'uB2' }, { id: 'n', def: 'br.336', side: 'br', hex: 'uB4' }])).toEqual({
      g: ['Gurkha: Commando (ELR 5), Stealthy unless Lax; Hand-to-Hand CC at his option; never Disrupted or surrenders in the RtPh (ASLRB A25.43)'],
      n: ['Gurkha: Stealthy unless Lax; Hand-to-Hand CC at his option; never Disrupted or surrenders in the RtPh (ASLRB A25.43)'],
    });
    expect(lines(scenario([{ module: 'anzac', params: { side: 'br' } }]), [{ id: 'a', def: 'br.458', side: 'br', hex: 'uB2' }, { id: 'n', def: 'br.336', side: 'br', hex: 'uB4' }])).toEqual({
      a: ['ANZAC: Stealthy while in Good Order (ASLRB A25.44)'],
      n: ['ANZAC: Green, so not Stealthy (ASLRB A25.44)'],
    });
    const greek = {
      firstSide: 'al',
      ruleset: 'full-asl',
      sides: [
        { side: 'al', name: 'Greek', nationality: 'al', elr: 3, minorNation: 'greek' },
        { side: 'it', name: 'Italian', nationality: 'it', elr: 2 },
      ],
      forces: [{ side: 'it', units: [{ def: 'it.346', count: 1 }], setup: { kind: 'area', description: 'test', hexes: ['uB8'] } }],
    } as unknown as Partial<ScenarioDef>;
    expect(lines(greek, [{ id: 'a', def: 'al.457', side: 'al', hex: 'uB2', tags: { broken: true } }, { id: 'i', def: 'it.346', side: 'it', hex: 'uB8' }])).toEqual({
      a: ['Facing an all-Italian OB: broken Morale 7, one above the printed 6 (ASLRB A25.9)'],
      i: ['Non-elite Italian: always Lax; capturing it has no +1, and as a prisoner it never escapes (ASLRB A25.63, A25.64)'],
    });
  });
});

describe('the Hand-to-Hand Kill Numbers (ASLRB A11.11 CCT, J2.31)', () => {
  it('are the CCT\'s red numbers, each two above the black: at 2-1 a Final DR < 9 eliminates, = 9 Casualty Reduces', () => {
    // The CCT: odds, black Kill Number, red Kill Number.
    const CCT: [string, number, number][] = [['1-8', 1, 3], ['1-6', 2, 4], ['1-4', 3, 5], ['1-2', 4, 6], ['1-1', 5, 7], ['3-2', 6, 8], ['2-1', 7, 9], ['3-1', 8, 10], ['4-1', 9, 11], ['6-1', 10, 12], ['8-1', 11, 13], ['10-1', 12, 14]];
    for (const [odds, black, red] of CCT) expect([odds, SK1_TABLES.ccKill(odds.replace('-', ':')), SK1_TABLES.ccKillHth(odds.replace('-', ':'))]).toEqual([odds, black, red]);
  });
});
