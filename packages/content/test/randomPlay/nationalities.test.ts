import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, LoggedEvent, Piece } from '@asl/engine';
import { GURKHA_HTH_EVENT, ewdAfvIllegal, humanWaveState, infantryMoved, isCommissarCounter, isSsUnit, isVolksgrenadier, moveState, opposesRussians, statics } from '@asl/rules';
import { mulberry, playRandom, scenarioById, weightedPicker } from '../../src';
import { turnBoundaryCheck, isSpray, isMgOption, isSearchOption, isCz58Option } from '../randomPlayChecks';
import { slow } from '../../../../testing/slow';
import { withoutSnipers } from '../snipers';

/**
 * Weighted random play of the Nationality Distinctions (ASLRB A25): T24 (Russians) from the start and from its fixtures,
 * weighted toward the Human Wave (declarations, steps), the Commissar's rallies and the T-34 under Early War Doctrine; T25
 * (British and Italians) toward CC and Gurkha Hand-to-Hand; T26 (Late War) toward fire at ELR 1.
 *
 * Counts Human Wave declarations, Impulses, forced entries, mandatory TPBF at an Impulse's end and the wave's ends by cause;
 * Commissar rallies, Replacements and eliminations under him and his Self-Rallies; Gurkha Hand-to-Hand taken; Early War
 * Doctrine's AFV moving first and refused; Late War SS and Volksgrenadier Replacements and Hardenings. After every action:
 * no active Human Wave unit outside the MPh (A25.234), no Range counter after it (A25.2321); no Commissar ever Replaced or
 * Disrupted (A25.221); no SS unit Disrupted facing Russians (A25.11); no Volksgrenadier counter made from another (A25.13);
 * as each RPh ends, every broken unit in a Good Order Commissar's Location has been rolled for (A25.222). At every turn
 * boundary the usual checks.
 */
describe('Nationality Distinctions in random play (ASLRB A25)', () => {
  it(
    'T24, T25, T26: weighted random play declares Human Waves, takes Commissar rallies and Gurkha Hand-to-Hand, and plays Early War Doctrine',
    () => {
      const counts: Record<string, number> = {};
      const bump = (k: string, n = 1) => n && (counts[k] = (counts[k] ?? 0) + n);
      const weigh = weightedPicker((a: Action, legal: Action[], state: GameState, engine: Engine) => {
        if (isSpray(a) || isMgOption(a) || isSearchOption(a) || isCz58Option(a) || a.type === 'fire.opportunity' || a.type === 'rout.volBreak') return 0;
        if (a.type === 'hw.declare') return 400;
        // A Human Wave on offer is taken before any other move of the MPh (each starts a stack that would leave the chain).
        if (legal.some((x) => x.type === 'hw.declare')) return 0.1;
        if (a.type === 'hw.step') return 40;
        if (a.type === 'hw.window') return 4;
        if (a.type === 'hw.drop') return 0.2;
        if (a.type === 'commissar.rallyAll') return 300;
        if (a.type === 'rally.selfRally') return 20;
        if (a.type === 'cc.handToHand') return 300;
        if (a.type === 'vmove.start') return 30;
        if (a.type === 'advance') return 25;
        if (a.type === 'fire' || a.type === 'defFire') return 6;
        if (a.type === 'defPass') return 2;
        if (a.type === 'move.start') return 8;
        if (a.type === 'move.step') {
          const env = engine.env(state);
          const ms = moveState(env);
          const map = statics(env).map;
          const to = String(a['to']).split(':')[0]!;
          if (!ms?.hex || !map.hex(to)) return 1;
          const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex').map((p) => (p.loc as { hex: string }).hex);
          const near = (h: string) => Math.min(99, ...enemy.map((e) => map.distance(h, e)));
          return near(to) < near(ms.hex.split(':')[0]!) ? 12 : 1;
        }
        if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 3;
        return 1;
      });
      const runs: [string, number, string?][] = [
        ['asl-testbed-russians', 701],
        ['asl-testbed-russians', 702, 'hw-declare'],
        ['asl-testbed-russians', 703, 'hw-impulses'],
        ['asl-testbed-russians', 704, 'commissar-rally'],
        ['asl-testbed-russians', 705, 'ewd-afv'],
        ['asl-testbed-russians', 706, 'commissar-mc'],
        ['asl-testbed-russians', 707, 'ss-vs-russians'],
        ['asl-testbed-russians', 708, 'hw-declare'],
        ['asl-testbed-russians', 709, 'commissar-rally'],
        ['asl-testbed-russians', 710, 'hw-impulses'],
        ['asl-testbed-commonwealth', 711],
        ['asl-testbed-commonwealth', 712, 'gurkha-hth'],
        ['asl-testbed-commonwealth', 713, 'anzac-stealth'],
        ['asl-testbed-commonwealth', 714, 'italian-capture'],
        ['asl-testbed-late-war', 721],
        ['asl-testbed-late-war', 722, 'lw-ss-elr'],
      ];
      for (const [id, seed, fixture] of runs) {
        const where = `${id} seed ${seed}${fixture ? ` ${fixture}` : ''}`;
        const check = turnBoundaryCheck(where);
        let engine: Engine | null = null;
        const last: { s: GameState | null } = { s: null };
        /** The units rolled for in the RPh under way (A25.222). */
        let tried = new Set<string>();
        const { steps } = playRandom(withoutSnipers(scenarioById(id)!), fixture ? 'fixture-test' : `nat-${seed}`, {
          rand: mulberry(seed),
          maxSteps: fixture ? 700 : 1200,
          ...(fixture ? { fixture, reseed: `nat-${seed}` } : {}),
          pick: (legal, st, eng, rand) => {
            engine = eng;
            const a = weigh(legal, st, eng, rand);
            const bad = eng.validate(st, a);
            if (bad) throw new Error(`${where}: listed but refused: ${JSON.stringify(a)}: ${bad}`);
            // Early War Doctrine (A25.212): the T-34 offered only while no Russian Infantry has moved this MPh.
            const env = eng.env(st);
            if (st.phase === 'MPh' && st.attacker === 'ru') {
              const tank = Object.values(st.pieces).find((p) => p.defId === 'ru.T34M41' && p.loc.kind === 'hex' && p.tags['moved'] !== true && p.tags['wreck'] !== true);
              if (tank && infantryMoved(env, 'ru').length) {
                expect(legal.some((x) => x.type === 'vmove.start' && x['vehicle'] === tank.id), `${where}: the T-34 offered after Infantry moved`).toBe(false);
                if (ewdAfvIllegal(env, tank.id)) bump('ewd:refused');
              }
              if (a.type === 'vmove.start' && tank && a['vehicle'] === tank.id && !infantryMoved(env, 'ru').length) bump('ewd:afvFirst');
            }
            if (a.type === 'commissar.rallyAll') bump('commissar:rallyAll');
            if (a.type === 'rally.selfRally' && isCommissarCounter(env, st.pieces[a['unit'] as string])) bump('commissar:selfRally');
            return a;
          },
          onStep: (st, events, action) => {
            const prev = last.s;
            const evs = events as LoggedEvent[];
            for (const e of evs) {
              const p = (e.payload ?? {}) as Record<string, unknown>;
              if (e.type === 'asl.humanWave.declared') bump('hw:declared');
              if (e.type === 'asl.humanWave.impulse') bump('hw:impulse');
              if (e.type === 'asl.humanWave.step' && p['forced']) bump('hw:forced');
              if (e.type === 'asl.humanWave.ended') bump(`hw:ended:${String(p['why']).slice(0, 24)}`);
              if (e.type === GURKHA_HTH_EVENT) bump('gurkha:hth');
              if (e.type === 'sk1.check' && p['kind'] === 'rally') tried.add(String(p['unit']));
              if (e.type === 'piece.replaced') {
                const from = String(p['from']);
                const to = String(p['defId']);
                const reason = String(p['reason'] ?? '');
                if (reason === 'commissar') bump('commissar:replaced');
                // No Commissar is ever Replaced (A25.221), other than the exchange at setup.
                expect(reason !== 'commissar-sub' && /^ru\.L(100c|90c|8p1c)$/.test(from), `${where}: a Commissar Replaced: ${JSON.stringify(p)}`).toBe(false);
                // No Volksgrenadier is made from another counter (A25.13).
                expect((to === 'ge.537' || to.endsWith('.vg')) && !(from === 'ge.537' || from.endsWith('.vg')), `${where}: a Volksgrenadier made from ${from}`).toBe(false);
                if (/^ge\..*\.s$/.test(from)) bump(`lwss:${from}>${to}`);
                if (from === 'ge.537') bump(`vg:>${to}`);
              }
              if (e.type === 'piece.eliminated' && prev && isCommissarCounter((engine as Engine).env(prev), prev.pieces[String(p['id'])]) === false) {
                const was = prev.pieces[String(p['id'])];
                if (was && prev.phase === 'RPh' && was.tags['broken'] === true) bump('commissar:rphElimination');
              }
            }
            if (action.type === 'hw.step' || (action.type === 'tpbf.fire' && prev && humanWaveState((engine as Engine).env(prev)))) bump(action.type === 'tpbf.fire' ? 'hw:tpbf' : 'hw:step');
            if (engine) {
              const env = (engine as Engine).env(st);
              // D14.32: an Impulse mover's step holds its First Fire to the Impulse's end, so no First Fire question is ever
              // left under another one or under the mover's own decision.
              const ff = st.decisions.filter((x) => x.kind === 'firstFire');
              expect(ff.length, `${where}: ${ff.length} First Fire questions stacked`).toBeLessThanOrEqual(1);
              if (ff.length) expect(st.decisions[st.decisions.length - 1]!.kind, `${where}: a First Fire question left under the mover's decision`).not.toBe('phase');
              for (const u of Object.values(st.pieces) as Piece[]) {
                // A25.234, A25.2321: active Human Wave units and Range counters only in their MPh.
                if (st.phase !== 'MPh') {
                  expect(u.tags['humanWave'] === 'active', `${where}: ${u.id} still an active Human Wave unit in the ${st.phase}`).toBe(false);
                  expect(u.tags['hwRange'], `${where}: ${u.id} keeps its Range counter in the ${st.phase}`).toBeUndefined();
                }
                if (u.tags['disrupted'] === true) {
                  expect(isCommissarCounter(env, u), `${where}: Commissar ${u.id} Disrupted`).toBe(false);
                  expect(isSsUnit(env, u) && opposesRussians(env, u), `${where}: SS ${u.id} Disrupted facing Russians`).toBe(false);
                }
                if (isVolksgrenadier(u)) bump('vg:seen', 0);
              }
              // A25.222: as the RPh ends, every broken unit in a Good Order Commissar's Location has been rolled for.
              if (prev && prev.phase === 'RPh' && st.phase !== 'RPh') {
                const penv = (engine as Engine).env(prev);
                for (const c of Object.values(st.pieces).filter((x): boolean => x.loc.kind === 'hex' && isCommissarCounter(env, x) && x.tags['broken'] !== true)) {
                  const at = (c.loc as { hex: string; level?: number });
                  const here = Object.values(prev.pieces).filter((x): boolean => x.side === c.side && x.id !== c.id && x.loc.kind === 'hex' && (x.loc as { hex: string }).hex === at.hex && ((x.loc as { level?: number }).level ?? 0) === (at.level ?? 0) && x.tags['broken'] === true && !isCommissarCounter(penv, x));
                  for (const x of here) if (st.pieces[x.id] && prev.pieces[c.id]?.tags['broken'] !== true) expect(tried.has(x.id), `${where}: broken ${x.id} beside Commissar ${c.id} not rolled for in the RPh`).toBe(true);
                }
              }
              if (st.phase !== 'RPh') tried = new Set();
            }
            last.s = st;
            check(st, events);
          },
        });
        bump('games');
        expect(steps, where).toBeGreaterThan(0);
      }
      // NAT_COUNTS=1 shows the counts (as a failure: Vitest keeps a passing test's output to itself).
      if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env['NAT_COUNTS']) expect(JSON.stringify(counts)).toBe('');
      const sum = (re: RegExp) => Object.entries(counts).filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v, 0);
      expect(counts['hw:declared'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(1);
      expect(counts['hw:impulse'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
      expect(counts['hw:forced'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
      expect(sum(/^hw:ended:/), JSON.stringify(counts)).toBeGreaterThan(0);
      expect(counts['commissar:rallyAll'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
      expect(counts['gurkha:hth'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
      expect((counts['ewd:afvFirst'] ?? 0) + (counts['ewd:refused'] ?? 0), JSON.stringify(counts)).toBeGreaterThan(0);
      expect(counts['ewd:refused'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    },
    slow(600_000),
  );
});
