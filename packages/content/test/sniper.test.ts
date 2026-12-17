import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { SNIPER_PLACE_DECISION, scenarioRuleset, sniperPlaceIllegal, sniperPlacement, sniperState } from '@asl/rules';
import { ALL_SCENARIOS, ASL_TESTBED_SCENARIO, FixtureBuilder, fixtureActions, isPlayable, mulberry, newGame, pickMostlyDoing, playRandom, rulesetFor, scenarioById } from '../src';
import { turnBoundaryCheck } from './randomPlayChecks';
import { slow } from '../../../testing/slow';

/*
 * Snipers before play (ASLRB A14.01, A14.1, A14.2) on the full ASL test beds: the SAN of every OB, the placement decisions
 * after the setup, the record across turns, and random play through them.
 */
function placing() {
  const g = newGame(ASL_TESTBED_SCENARIO, 'sniper-content');
  const f = new FixtureBuilder(g.engine, g.state);
  for (const a of fixtureActions(g.engine, g.state, 'sniper-place')) f.act(a as never);
  return { g, f };
}

describe('SAN in the OB (A14.1)', () => {
  it('"A SAN is never > 7": no scenario gives a side more', () => {
    for (const s of ALL_SCENARIOS) for (const side of s.sides) if (side.san !== undefined) expect(side.san, `${s.id} ${side.side}`).toBeLessThanOrEqual(7);
  });

  it('A14.01: every full ASL test bed gives both sides a Sniper; no Starter Kit ruleset installs the Sniper rules', () => {
    for (const s of ALL_SCENARIOS.filter(isPlayable)) {
      const full = scenarioRuleset(s) === 'full-asl';
      if (full) for (const side of s.sides) expect(side.san, `${s.id} ${side.side}`).toBeGreaterThanOrEqual(2);
      expect(rulesetFor(s).modules.some((m) => m.id === 'asl.sniper'), s.id).toBe(full);
    }
  });
});

describe('placement after the setup (A14.2)', () => {
  it('both setups done: the DEFENDER (the Russian, not moving first) places first, on his own view; then the German; then the first RPh', () => {
    const { g, f } = placing();
    let d = g.engine.currentDecision(f.state)!;
    expect([d.kind, d.owner, f.state.phase]).toEqual([SNIPER_PLACE_DECISION, 'ru', 'setup']);
    const env = g.engine.env(f.state);
    const { hexes, need } = sniperPlacement(env, 'ru');
    // The German setup is spread so that no hex is within six hexes of six of its hexes: "if this is not possible ... ≥ five".
    expect(need).toBe(5);
    expect(Math.max(...sniperPlacement(env, 'ru').reach.values())).toBe(5);
    // A German-held hex is occupied, so refused.
    const german = Object.values(f.state.pieces).find((p) => p.side === 'ge' && p.loc.kind === 'hex')!;
    expect(sniperPlaceIllegal(env, 'ru', (german.loc as { hex: string }).hex)).toMatch(/unoccupied/);
    f.act({ type: 'sniper.place', hex: hexes[hexes.length - 1]! });
    d = g.engine.currentDecision(f.state)!;
    expect([d.kind, d.owner]).toEqual([SNIPER_PLACE_DECISION, 'ge']);
    f.act({ type: 'sniper.place', hex: sniperPlacement(g.engine.env(f.state), 'ge').hexes[0]! });
    expect([f.state.phase, f.state.turn, f.state.attacker]).toEqual(['RPh', 1, 'ge']);
    expect(sniperState(g.engine.env(f.state))!.sides['ru']).toEqual({ san: 7, hex: hexes[hexes.length - 1] });
  });

  it('lasting: the record is the same when the next Player Turn begins, and every turn boundary checks out', () => {
    const { g, f } = placing();
    f.pass();
    f.pass();
    const placed = JSON.stringify(f.state.ext['asl.sniper']);
    const check = turnBoundaryCheck('sniper record');
    f.until('RPh', { turn: 1, attacker: 'ru' });
    check(f.state);
    expect(JSON.stringify(f.state.ext['asl.sniper'])).toBe(placed);
    f.until('RPh', { turn: 2, attacker: 'ge' });
    check(f.state);
    expect(JSON.stringify(f.state.ext['asl.sniper'])).toBe(placed);
    // Nothing of the Sniper is asked again once play has begun.
    expect(f.state.decisions.some((d) => d.kind === SNIPER_PLACE_DECISION)).toBe(false);
    expect(g.engine.legalActions(f.state, g.engine.currentDecision(f.state)!.owner).some((a) => a.type === 'sniper.place')).toBe(false);
  }, slow(60_000));

  it('random play from the setup places both counters among the legal hexes and plays on across turns', () => {
    const scenario = scenarioById('asl-testbed')!;
    const check = turnBoundaryCheck('sniper random');
    let placedAt: GameState | null = null;
    const r = playRandom(scenario, 'sniper-random', {
      rand: mulberry(7),
      maxSteps: 1500,
      onStep(state, events) {
        check(state, events);
        if (!placedAt && state.phase === 'RPh') placedAt = state;
      },
    });
    expect(placedAt).not.toBeNull();
    const rec = sniperState(r.engine.env(r.state))!;
    expect(Object.keys(rec.sides).sort()).toEqual(['ge', 'ru']);
    expect(r.state.turn).toBeGreaterThanOrEqual(2);
  }, slow(180_000));
});

describe('activation, the Sniper dr and the forfeit in play (A14.1, A14.2)', () => {
  it('random play: DRs equal to the enemy SAN call for Sniper drs, effective ones are forfeited and the counter repositioned or made on a target, and every turn boundary checks out', () => {
    const scenario = scenarioById('asl-testbed')!;
    const check = turnBoundaryCheck('sniper activation');
    const { engine } = newGame(scenario, 'sniper-activation');
    const n: Record<string, number> = {};
    const bump = (k: string) => (n[k] = (n[k] ?? 0) + 1);
    const r = playRandom(scenario, 'sniper-activation', {
      rand: mulberry(11),
      maxSteps: 2500,
      onStep(state, events) {
        check(state, events);
        for (const e of events) {
          if (e.type === 'asl.sniper.activated') bump('activated');
          if (e.type === 'asl.sniper.dr') bump((e.payload as { effective: boolean }).effective ? 'effective' : 'noEffect');
          if (e.type === 'asl.sniper.forfeit') bump('forfeit');
          if (e.type === 'asl.sniper.moved' && (e.payload as { reposition?: boolean }).reposition) {
            bump('moved');
            // A14.2 "within the same placement requirements": the new hex is one placement allows.
            expect(sniperPlaceIllegal(engine.env(state), (e.payload as { side: string }).side, (e.payload as { to: string }).to)).toBeNull();
          }
          if (e.type === 'asl.sniper.located') bump('located');
          if (e.type === 'asl.sniper.result') {
            bump('attacked');
            bump(`effect:${(e.payload as { effect: string }).effect}`);
          }
          if (e.type === 'asl.sniper.pinned') bump('sniperPinned');
          if (e.type === 'asl.sniper.pinnedForfeit') bump('pinnedForfeit');
          if (e.type === 'asl.sniper.noTarget') bump('noTarget');
          if (e.type === 'asl.sniper.moved' && (e.payload as { alternate?: boolean }).alternate) bump('alternate');
          if (e.type === 'asl.sniper.check') {
            // A14.4: every participant the Sniper side sees has become TI (A4.8).
            const c = e.payload as { result: string; units: string[] };
            bump('check');
            bump(`check:${c.result}`);
            for (const u of c.units) if (state.pieces[u]?.loc.kind === 'hex') expect(state.pieces[u]!.tags['ti'], `${u} made a Sniper Check`).toBe(true);
          }
        }
        const d = engine.currentDecision(state);
        if (d?.kind === 'asl.cz.window' && d.data?.['window'] === 'sniperCheck') bump('checkWindow');
        // Every Sniper attack called for is made by the end of the action that called it (A14.1), but while its Sniper
        // player chooses its target: then later ones wait for it. A window raised as that choice is resolved (the Sniper
        // Check, A14.4) suspends it, so the choice is still beneath the window.
        const rec = state.ext['asl.sniper'] as { pending?: unknown[]; current?: unknown } | undefined;
        if (!rec?.current) expect(rec?.pending).toBeUndefined();
        else if (d?.kind === 'asl.cz.window') expect(state.decisions.some((x) => x.kind === 'asl.sniperChoice')).toBe(true);
        else expect(d?.kind).toBe('asl.sniperChoice');
      },
    });
    expect(n['activated'] ?? 0).toBeGreaterThan(0);
    expect((n['effective'] ?? 0) + (n['noEffect'] ?? 0)).toBe(n['activated']);
    expect(n['forfeit'] ?? 0).toBeGreaterThan(0);
    expect(n['moved']).toBe(n['forfeit']);
    // Each effective dr not forfeited makes a Random Location DR (A14.2), and its attack finds a target or none (A14.21).
    expect((n['forfeit'] ?? 0) + (n['located'] ?? 0)).toBe(n['effective']);
    expect(n['attacked'] ?? 0).toBeGreaterThan(0);
    // The side attacked is asked about a Sniper Check after effective attacks (A14.4).
    expect(n['checkWindow'] ?? 0).toBeGreaterThan(0);
    expect(r.state.turn).toBeGreaterThanOrEqual(2);
  }, slow(240_000));
});

/** The Sniper decisions and windows (A14.2, A14.21, A14.4): the decision kinds and the window kinds of `asl.cz.window`. */
const SNIPER_KINDS = new Set(['asl.sniperPlace', 'asl.sniperReposition', 'asl.sniperChoice']);
const SNIPER_WINDOWS = new Set(['sniperForfeit', 'sniperReveal', 'sniperCheck']);
/** The Sniper decision on top, by name (`kind` or `kind:window`), or null. */
function sniperDecision(engine: Engine, state: GameState): string | null {
  const d = engine.currentDecision(state);
  if (!d) return null;
  if (SNIPER_KINDS.has(d.kind)) return d.kind === 'asl.sniperChoice' ? `${d.kind}:${(d.data as { step: string }).step}` : d.kind;
  const w = d.kind === 'asl.cz.window' ? (d.data as { window?: string } | undefined)?.window : undefined;
  return w && SNIPER_WINDOWS.has(w) ? `window:${w}` : null;
}

describe('every choice offered for a Sniper decision is one the rules accept', () => {
  it('random play on the test beds: at every Sniper decision and window reached, each legal() choice validates and is offered to its owner alone', () => {
    const seen: Record<string, number> = {};
    for (const [id, seed, steps] of [
      ['asl-testbed', 3, 1200],
      ['asl-testbed', 4, 1200],
      ['asl-testbed', 6, 1200],
      ['asl-testbed', 7, 1200],
      ['asl-testbed-concealment', 5, 400],
      ['asl-testbed-concealment', 4, 400],
    ] as const) {
      const scenario = scenarioById(id)!;
      playRandom(scenario, `sniper-legal-${id}-${seed}`, {
        rand: mulberry(seed),
        maxSteps: steps,
        pick(legal, state, engine, rand) {
          const name = sniperDecision(engine, state);
          if (name) {
            seen[name] = (seen[name] ?? 0) + 1;
            const d = engine.currentDecision(state)!;
            expect(legal.length, name).toBeGreaterThan(0);
            for (const a of legal) expect(engine.validate(state, a), `${id} ${name} ${JSON.stringify(a)}`).toBeNull();
            // Each is offered to the side whose choice it is, never to anyone else.
            expect(engine.legalActions(state, d.owner === 'ge' ? 'ru' : 'ge').filter((a: Action) => a.decisionId === d.id)).toEqual([]);
          }
          return pickMostlyDoing(legal, state, engine, rand);
        },
      });
    }
    // These runs reach the placement, the forfeit window and the repositioning, the Sniper Check window and the Sniper's
    // choices of the target (the reveal window and the pick come up in longer runs).
    for (const k of ['asl.sniperPlace', 'window:sniperForfeit', 'asl.sniperReposition', 'window:sniperCheck', 'asl.sniperChoice:hex', 'asl.sniperChoice:location', 'asl.sniperChoice:tie']) expect(seen[k] ?? 0, k).toBeGreaterThan(0);
  }, slow(240_000));
});
