import { describe, expect, it } from 'vitest';
import type { GameState } from '@asl/engine';
import { integrityOf, type IntegrityCheckEvent, type IntegrityLossEvent, type IntegrityRegainEvent } from '@asl/rules';
import { mulberry, playRandom, scenarioById, weightedPicker } from '../../src';
import { isMgOption, isSpray, turnBoundaryCheck, isSearchOption, isCz58Option } from '../randomPlayChecks';
import { slow } from '../../../../testing/slow';
import { withoutSnipers } from '../snipers';

/** Weighted random play of Battlefield Integrity (ASLRB A16): the tally, the checks and their cases, ELR drops, regains. */

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
/** `BI_RUNS=n` plays n more games from the start (for counting results over a longer run). */
const extraRuns = Number(env?.['BI_RUNS'] ?? 0);
/** A seed whose dice bring the bi-regain-bh fixture (pixel LOS) to its question. */
const BH_SEED = 'bi-14';

describe('Battlefield Integrity in random play (ASLRB A16.1, A16.11, A16.12, A16.2, A16.21, A16.3)', () => {
  /**
   * T14 from the start and from its fixtures, weighted toward fire and CC as the Heat of Battle run is, answering every
   * regain question both ways (`legal()` lists both). Counts losses, checks by case, ELR drops, multi-check losses,
   * reinforcement receipts and regain attempts by trigger and result. After every action: each side's tally is below its
   * base, the BPV tallied equals the tally plus every base subtracted, and every ELR lies between 0 and the card's
   * (A20.4's +1 aside); every game ends with a result and every Player Turn boundary is clean.
   */
  it(
    'T14: weighted random play tallies losses, checks every case, lowers and regains ELR',
    () => {
      const counts: Record<string, number> = {};
      const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
      const failures: string[] = [];
      const weigh = weightedPicker((a, _legal, state) => {
        if (isSearchOption(a) || isSpray(a) || isMgOption(a) || isCz58Option(a) || a.type === 'fire.opportunity' || a.type === 'rout.volBreak') return 0;
        if (a.type === 'integrity.regain') return 10;
        if (a.type === 'hob.harden') return 20;
        if (a.type === 'cc.declare') return (a['attacks'] as unknown[]).length ? 15 : 1;
        if (a.type === 'fire' || a.type === 'defFire') return 30;
        if (a.type === 'advance') {
          const to = String(a['to']);
          const enemy = Object.values(state.pieces).some((p) => p.side !== state.attacker && p.loc.kind === 'hex' && (p.loc.level ? `${p.loc.hex}:${p.loc.level}` : p.loc.hex) === to);
          return enemy ? 40 : 3;
        }
        if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 2;
        return 2;
      });
      // Every fixture once or twice; the dice decide where each fire fixture stops. bi-regain-bh is built with the
      // pixel LOS of the app and a seed whose dice reach the question.
      const runs: [number, string, string?, 'pixel'?][] = [
        ...Array.from({ length: 10 }, (_, i): [number, string] => [601 + i * 13, `bi-${601 + i * 13}`]),
        [701, 'bi-2', 'bi-check'],
        [702, 'bi-1', 'bi-multi', 'pixel'],
        [703, 'bi-1', 'bi-elr-drop', 'pixel'],
        [704, 'bi-2', 'bi-regain-reinf', 'pixel'],
        [705, 'bi-2', 'bi-regain-reinf', 'pixel'],
        [820, 'bi-40', 'bi-regain-reinf', 'pixel'],
        [821, 'bi-41', 'bi-regain-reinf', 'pixel'],
        [822, 'bi-42', 'bi-regain-reinf', 'pixel'],
        [823, 'bi-43', 'bi-regain-reinf', 'pixel'],
        [824, 'bi-44', 'bi-regain-reinf', 'pixel'],
        [706, BH_SEED, 'bi-regain-bh', 'pixel'],
        [707, 'fixture-test', 'bi-unopposed'],
        [709, 'bi-4', 'bi-elr-drop', 'pixel'],
        [710, 'bi-5', 'bi-elr-drop', 'pixel'],
        [711, 'bi-1', 'bi-no-leader', 'pixel'],
        [712, 'bi-1', 'bi-no-leader', 'pixel'],
        [708, 'bi-5', 'bi-check'],
        ...Array.from({ length: extraRuns }, (_, i): [number, string] => [900 + i, `bi-${900 + i}`]),
      ];
      for (const [n, seed, fixture, los] of runs) {
        const scenario = withoutSnipers(scenarioById('asl-testbed-integrity')!);
        const check = turnBoundaryCheck(`T14 run ${n}${fixture ? ` ${fixture}` : ''}`);
        // Per action: the tally moves by the BPV tallied less every base subtracted (A16.1); the fixture's own actions,
        // played before the first step, are not seen, so the first step only records where the tally stands.
        let prev: Record<string, number> | null = null;
        let tallied: Record<string, number> = {};
        let subtracted: Record<string, number> = {};
        const tallyOf = (st: GameState, side: string) => (st.ext['asl.integrity'] as Record<string, { tally: number }> | undefined)?.[side]?.tally ?? 0;
        const invariants = (st: GameState) => {
          for (const side of st.sides) {
            const s = integrityOf(scenarioEnv(st), side);
            if (!s) continue;
            if (s.tally >= s.base) throw new Error(`${side} tally ${s.tally} ≥ base ${s.base}`);
            if (prev && tallyOf(st, side) !== (prev[side] ?? 0) + (tallied[side] ?? 0) - (subtracted[side] ?? 0)) throw new Error(`${side}: tally ${tallyOf(st, side)} ≠ ${prev[side]} + ${tallied[side] ?? 0} tallied - ${subtracted[side] ?? 0} subtracted`);
            for (const [g, lost] of Object.entries(s.elrLost)) if (lost < 0 || lost > 6) throw new Error(`${side} ${g}: ${lost} levels lost`);
            const elr = scenarioEnv(st).query('side.elr', { side, nationality: scenario.sides.find((x) => x.side === side)!.nationality }, 3);
            if (elr < 0 || elr > 4) throw new Error(`${side} ELR ${elr} outside 0..4 (3, A20.4's +1)`);
          }
          prev = Object.fromEntries(st.sides.map((x) => [x, tallyOf(st, x)]));
          tallied = {};
          subtracted = {};
        };
        let engineRef: ReturnType<typeof playRandom>['engine'] | null = null;
        const scenarioEnv = (st: GameState) => engineRef!.env(st);
        let played: ReturnType<typeof playRandom>;
        try {
          played = playRandom(scenario, seed, {
            // Its units decline the non-OB "?" (A12.12 "may"): the run weighs Integrity on the positions it was tuned for.
            noCz: true,
            rand: mulberry(n),
            maxSteps: 9000,
            ...(los ? { los } : {}),
            ...(fixture ? { fixture } : {}),
            pick: (legal, st, engine, rand) => {
              engineRef = engine;
              const a = weigh(legal, st, engine, rand);
              const bad = engine.validate(st, a);
              if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
              return a;
            },
            onStep: (st, events) => {
              const perSide: Record<string, number> = {};
              for (const e of events) {
                const p = e.payload as Record<string, unknown>;
                if (e.type === 'asl.integrity.loss') {
                  const l = p as unknown as IntegrityLossEvent;
                  bump(`loss:${l.kind}`);
                  tallied[l.side] = (tallied[l.side] ?? 0) + l.bpv;
                }
                if (e.type === 'asl.integrity.check') {
                  const c = p as unknown as IntegrityCheckEvent;
                  bump('check');
                  perSide[c.side] = (perSide[c.side] ?? 0) + 1;
                  subtracted[c.side] = (subtracted[c.side] ?? 0) + c.base;
                  for (const x of c.cases) bump(`case:${x.id}${x.id === 'C' ? (x.drm < 0 ? '-' : '+') : ''}`);
                  if (c.lowered) bump(c.elr.some((x) => x.from !== x.to) ? 'elrDrop' : 'elrAtZero');
                }
                if (e.type === 'asl.integrity.base') bump('reinforcementsReceived');
                if (e.type === 'asl.integrity.regain') {
                  const r = p as unknown as IntegrityRegainEvent;
                  bump(`regain:${r.trigger}:${r.attempt ? 'attempt' : 'decline'}`);
                  if (r.success) bump(`regain:${r.trigger}:success`);
                  if (r.success && r.elr.length) bump('elrRegained');
                }
              }
              if (Object.values(perSide).some((x) => x > 1)) bump('multiCheck');
              invariants(st);
              check(st, events);
            },
          });
        } catch (e) {
          failures.push(`T14 run ${n}${fixture ? ` ${fixture}` : ''} (seed ${seed}): ${(e as Error).message.split('\n')[0]}`);
          continue;
        }
        if (!played.state.result) failures.push(`T14 run ${n} reached no result in ${played.steps} steps`);
        for (const side of played.state.sides) if (!integrityOf(played.engine.env(played.state), side)) failures.push(`T14 run ${n}: ${side} has no Battlefield Integrity`);
        bump('games');
      }
      (globalThis as { console?: { log(s: string): void } }).console?.log(`T14 weighted run: ${JSON.stringify(counts)}`);
      expect(failures).toEqual([]);
      for (const k of ['loss:eliminated', 'loss:reduced', 'check', 'case:A', 'case:B', 'case:C-', 'case:D', 'case:E', 'elrDrop', 'multiCheck', 'reinforcementsReceived', 'regain:reinforcements:attempt', 'regain:reinforcements:decline', 'regain:hardening:attempt'])
        expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
      expect((counts['regain:reinforcements:success'] ?? 0) + (counts['regain:hardening:success'] ?? 0), `a regain success: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
    },
    slow(2_700_000),
  );
});
