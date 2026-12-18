import { describe, expect, it } from 'vitest';
import { TAG_LIFECYCLE, entryDir, hasLos, locOf, moveState, sideToward, statics } from '@asl/rules';
import { mulberry, playRandom, scenarioById, weightedPicker } from '../../src';
import { turnBoundaryCheck, isSpray, isMgOption, isSearchOption, isCz58Option } from '../randomPlayChecks';
import { slow } from '../../../../testing/slow';
import { withoutSnipers } from '../snipers';

/** Weighted random play of Opportunity Fire, Spraying Fire, the MG rules, Encirclement, Cowering and FPF. */

describe('Opportunity Fire and the First Fire follow-up in random play (ASLRB A7.25, A8.14)', () => {
  /**
   * T1 and T5, weighted toward designating Opportunity Firers in the PFPh, firing them in the AFPh and moving stacks
   * (Assault Movement half the time) into the enemy's sight. Counts designations, Opportunity Fire attacks, ROF kept in
   * the AFPh and follow-up attacks on broken or pinned movers; every offered action must be accepted and every Player
   * Turn boundary clean (`fire: 'playerTurn'`, `oppFirer: 'playerTurn'`).
   */
  it('T1 and T5: weighted random play designates, fires at full FP and keeps ROF in the AFPh, and attacks stopped movers again', () => {
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const weigh = weightedPicker((a, _legal, state, engine) => {
      // Written before Spraying Fire (A9.5) and the MG rules: it plays as it did.
      if (isSearchOption(a) || isSpray(a) || isMgOption(a) || isCz58Option(a)) return 0;
      if (a.type === 'fort.place') return 400;
      // Designations weighed so that stacks are still left to move: with "?" in play Defensive First Fire is halved against
      // concealed movers (A12.13), so the follow-up at units left behind (A8.14) needs moves to meet.
      if (a.type === 'fire.opportunity') return 10;
      // The PFPh is for designating: no Prep Fire, so the AFPh has firers.
      if (state.phase === 'PFPh' && (a.type === 'fire' || a.type === 'fire.ordnance' || a.type === 'fire.pf')) return 0;
      if (state.phase === 'AFPh' && (a.type === 'fire' || a.type === 'fire.ordnance')) {
        const ids = a.type === 'fire' ? [...(a['decl'] as { units: string[]; sw: string[] }).units, ...(a['decl'] as { sw: string[] }).sw] : [(a['shot'] as { weapon: string }).weapon];
        return ids.some((id) => state.pieces[id]?.tags['fire'] === 'opp') ? 60 : 2;
      }
      if (a.type === 'move.start') return (a['units'] as string[]).length > 1 ? (a['assault'] ? 40 : 20) : 4;
      if (a.type === 'move.step') {
        const ms = moveState(engine.env(state));
        if (ms?.vehicle) return 1;
        const env = engine.env(state);
        const map = statics(env).map;
        const to = String(a['to']);
        const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex').map((p) => (p.loc as { hex: string }).hex);
        const near = (h: string) => Math.min(99, ...enemy.map((e) => map.distance(h, e)));
        return ms?.hex && !to.includes(':') && map.hex(to) && near(to) < near(ms.hex) ? 10 : 1;
      }
      if (a.type === 'defFire' || a.type === 'defFire.ordnance') return 60;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    for (const [id, seeds] of [['asl-testbed', [91, 92, 107]], ['asl-testbed-vehicles', [93, 94]]] as const) {
      const scenario = scenarioById(id)!;
      for (const seed of seeds) {
        const check = turnBoundaryCheck(`${id} seed ${seed}`);
        const { state, steps } = playRandom(scenario, `opp-${seed}`, {
          rand: mulberry(seed),
          maxSteps: 9000,
          pick: (legal, st, engine, rand) => {
            const a = weigh(legal, st, engine, rand);
            const bad = engine.validate(st, a);
            if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
            if (st.phase === 'AFPh' && a.type === 'fire') {
              const d = a['decl'] as { units: string[]; sw: string[] };
              if ([...d.units, ...d.sw].some((p) => st.pieces[p]?.tags['fire'] === 'opp')) bump('oppAttack');
            }
            if (st.phase === 'AFPh' && a.type === 'fire.ordnance' && st.pieces[(a['shot'] as { weapon: string }).weapon]?.tags['fire'] === 'opp') bump('oppShot');
            if (a.type === 'defFire' || a.type === 'defFire.ordnance' || a.type === 'defFire.pf') {
              const ms = moveState(engine.env(st));
              if (ms?.stopped?.some((u) => st.pieces[u]?.loc.kind === 'hex')) bump('followUp');
            }
            return a;
          },
          onStep: (st, events, a) => {
            if (a.type === 'fire.opportunity') bump('designated');
            for (const ev of events) {
              if (ev.type === 'sk1.fire.rof' && st.phase === 'AFPh' && (ev.payload as { kept: unknown[] }).kept.length) bump('afphRofKept');
              if (ev.type === 'sk2.ordnance.rof' && st.phase === 'AFPh' && (ev.payload as { kept: boolean }).kept) bump('afphRofKept');
              if (ev.type === 'sk1.fire.result' && ((ev.payload as { explain?: { id: string }[] }).explain ?? []).some((x) => x.id === 'sk1.drm.broken-assault')) bump('brokenAssaultFfnam');
            }
            check(st, events);
          },
        });
        expect(state.result, `${id} seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
      }
    }
    for (const k of ['designated', 'oppAttack', 'afphRofKept', 'followUp']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
  }, slow(300_000));
});

describe('Spraying Fire in random play (ASLRB A9.5, A9.52, A8.24)', () => {
  /**
   * T1 and T5, weighted toward the sprays `legal()` lists (in every fire phase and in the MPh) and toward moving stacks into
   * the enemy's sight. Counts sprays by phase and the MPh sprays that left Residual FP in both Locations; every offered action
   * must be accepted and every Player Turn boundary clean.
   */
  it('T1 and T5: weighted random play sprays in the PFPh, MPh, DFPh and AFPh, and leaves Residual FP pairs', () => {
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const weigh = weightedPicker((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      // Written before the MG rules and Searching: it plays as it did.
      if (isMgOption(a) || isCz58Option(a) || isSearchOption(a)) return 0;
      // Sprays, the bigger groups most (they reach the IFT columns that leave Residual FP in both Locations).
      if (isSpray(a)) {
        // A spray its firers have a LOS to both Locations of resolves on the IFT (ASLRB A6.11: one without LOS is still
        // fired, at nothing), so it can leave Residual FP; those most.
        const d = a['decl'] as { units: string[]; sw: string[]; target: string; spray: string };
        const env = engine.env(state);
        const from = [...d.units, ...d.sw]
          .map((id) => state.pieces[id])
          .map((p) => (p?.loc.kind === 'held' ? state.pieces[(p.loc as { by: string }).by] : p))
          .filter((p) => p?.loc.kind === 'hex')
          .map((p) => locOf(state, p!)!);
        const seen = from.length > 0 && from.every((l) => hasLos(env, l, d.target) && hasLos(env, l, d.spray));
        return (seen ? 20 : 1) * (d.units.length + d.sw.length) ** 3;
      }
      if (a.type === 'defRofDecline') return 40;
      if (a.type === 'fire.opportunity') return 0;
      if (a.type === 'move.start') return (a['units'] as string[]).length > 1 ? 20 : 4;
      if (a.type === 'move.step') {
        const ms = moveState(engine.env(state));
        if (ms?.vehicle) return 1;
        const map = statics(engine.env(state)).map;
        const to = String(a['to']);
        const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex').map((p) => (p.loc as { hex: string }).hex);
        const near = (h: string) => Math.min(99, ...enemy.map((e) => map.distance(h, e)));
        return ms?.hex && !to.includes(':') && map.hex(to) && near(to) < near(ms.hex) ? 10 : 1;
      }
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    for (const [id, seeds] of [['asl-testbed', [101, 102, 103]], ['asl-testbed-vehicles', [97, 98]]] as const) {
      const scenario = withoutSnipers(scenarioById(id)!);
      for (const seed of seeds) {
        const check = turnBoundaryCheck(`${id} seed ${seed}`);
        let pending: { phase: string; locs: string[] } | null = null;
        // A spray's Residual FP in both its Locations (A8.24), left by the attack or, where a weapon kept ROF, by giving the
        // ROF up for it afterwards (SK1 3.3.1: `defRofDecline`, which marks both Locations of a spray).
        let pair: { locs: string[]; marked: Set<string>; done: boolean } | null = null;
        const { state, steps } = playRandom(scenario, `spray-${seed}`, {
          rand: mulberry(seed),
          maxSteps: 9000,
          pick: (legal, st, engine, rand) => {
            const a = weigh(legal, st, engine, rand);
            const bad = engine.validate(st, a);
            if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
            if (isSpray(a)) pair = { locs: [(a['decl'] as { target: string }).target, (a['decl'] as { spray: string }).spray], marked: new Set(), done: false };
            else if (a.type !== 'defRofDecline') pair = null;
            pending = isSpray(a) ? { phase: st.phase, locs: [(a['decl'] as { target: string }).target, (a['decl'] as { spray: string }).spray] } : null;
            return a;
          },
          onStep: (st, events) => {
            if (pair && !pair.done) {
              for (const e of events) if (e.type === 'hex.marker' && (e.payload as { key: string }).key === 'residualFp' && (e.payload as { value: unknown }).value) pair.marked.add((e.payload as { hex: string }).hex);
              if (pair.locs.every((l) => pair!.marked.has(l))) {
                pair.done = true;
                bump('residualPair');
              }
            }
            if (pending) {
              bump(`spray:${pending.phase}`);
              if (events.filter((e) => e.type === 'sk1.fire.attack').length === 2) bump('twoAttacks');
              pending = null;
            }
            check(st, events);
          },
        });
        expect(state.result, `${id} seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
      }
    }
    for (const k of ['spray:PFPh', 'spray:MPh', 'spray:DFPh', 'spray:AFPh', 'residualPair', 'twoAttacks']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
  }, slow(300_000));
});

describe('MG rules in random play (ASLRB A9.21, A9.22-A9.223, A9.73, A9.8)', () => {
  /**
   * T1 and T5, weighted toward Fire Lanes (declared with Defensive First Fire, a spray's too, every placement `legal()` lists,
   * the owner's order where lanes cross), deliberate
   * malfunctions and dm conversions, and toward moving stacks into the enemy's sight. Counts lanes laid, lane attacks, lane
   * cancellations, fixed arcs, malfunctions and conversions; every offered action must be accepted, every Player Turn boundary
   * clean (no Fire Lane record survives its MPh, every new tag listed in TAG_LIFECYCLE).
   */
  it('T1 and T5: weighted random play lays Fire Lanes, attacks with them, fixes arcs, malfunctions and dismantles', () => {
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const weigh = weightedPicker((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      if (a.type === 'rout.volBreak') return 0;
      if ((a['decl'] as { fireLane?: string[] } | undefined)?.fireLane) return 400;
      if (a.type === 'fireLane.place' || a.type === 'fireLane.snap' || a.type === 'fireLane.inHex' || a.type === 'fireLane.next') return 10;
      if (a.type === 'sw.malfunction') return 2;
      if (a.type.startsWith('dm.')) return 6;
      if (isSearchOption(a) || isSpray(a) || a.type === 'fire.opportunity') return 0;
      if (a.type === 'move.start') return (a['units'] as string[]).length > 1 ? 20 : 4;
      if (a.type === 'move.step') {
        const ms = moveState(engine.env(state));
        if (ms?.vehicle) return 1;
        const map = statics(engine.env(state)).map;
        const to = String(a['to']);
        const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex').map((p) => (p.loc as { hex: string }).hex);
        const near = (h: string) => Math.min(99, ...enemy.map((e) => map.distance(h, e)));
        return ms?.hex && !to.includes(':') && map.hex(to) && near(to) < near(ms.hex) ? 10 : 1;
      }
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    for (const [id, seeds] of [['asl-testbed', [101, 102, 105]], ['asl-testbed-vehicles', [103, 104, 106]]] as const) {
      const scenario = withoutSnipers(scenarioById(id)!);
      for (const seed of seeds) {
        const check = turnBoundaryCheck(`${id} seed ${seed}`);
        const { state, steps } = playRandom(scenario, `mg-${seed}`, {
        // Its units decline the non-OB "?" (A12.12 "may"): the run weighs these rules on the positions it was tuned for.
        noCz: true,
          rand: mulberry(seed),
          maxSteps: 9000,
          pick: (legal, st, engine, rand) => {
            const a = weigh(legal, st, engine, rand);
            const bad = engine.validate(st, a);
            if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
            if (a.type === 'sw.malfunction') bump('malfunction');
            if (a.type.startsWith('dm.')) bump(a.type);
            return a;
          },
          onStep: (st, events) => {
            for (const e of events) {
              if (e.type === 'asl.fireLane.placed') bump('lanePlaced');
              if (e.type === 'asl.fireLane.cancelled') bump('laneCancelled');
              if (e.type === 'asl.fireLane.next') bump('laneOrder');
              if (e.type === 'sk1.fire.attack' && JSON.stringify(e.payload).includes('Fire Lane ')) bump('laneAttack');
              if (e.type === 'piece.tagged' && (e.payload as { tags: Record<string, unknown> }).tags['mgCa'] !== undefined && (e.payload as { tags: Record<string, unknown> }).tags['mgCa'] !== null) bump('mgCa');
            }
            if (st.phase === 'RPh') expect(st.ext['asl.fireLanes'], `${id} seed ${seed}: a Fire Lane record outlived its MPh`).toBeUndefined();
            check(st, events);
          },
        });
        expect(state.result, `${id} seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
      }
    }
    for (const k of ['lanePlaced', 'laneAttack', 'laneCancelled', 'mgCa', 'malfunction', 'dm.dismantle']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
  }, slow(300_000));
});

describe('Encirclement, Cowering and FPF in random play (ASLRB A7.7, A7.72, A7.9, A8.31)', () => {
  /**
   * T1 and T9, weighted toward Prep, Final and Advancing Fire at a Location already attacked this phase (so that attacks from
   * other directions follow one another), toward Defensive Fire (so that units marked Final Fire use FPF), and toward moving
   * at the enemy. Counts Encirclements by fire and their ends, Cowering's Random Selections and FPF checks; every offered
   * action must be accepted and every Player Turn boundary clean (no chain outlives its phase, no Encircled counter without a
   * unit under it, every tag listed).
   */
  it('T1 and T9: weighted random play Encircles by fire, cowers with Random Selection and uses FPF', () => {
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const weigh = weightedPicker((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      if (isSearchOption(a) || isSpray(a) || isMgOption(a) || isCz58Option(a) || a.type === 'fire.opportunity') return 0;
      if (a.type === 'fire' || a.type === 'fire.ordnance') {
        const chain = state.ext['asl.encircleChain'] as { targets: Record<string, { dirs: unknown[] }[]> } | undefined;
        const decl = a['decl'] as { target?: string; units?: string[]; sw?: string[] } | undefined;
        const target = decl?.target ?? (a['shot'] as { target?: string } | undefined)?.target;
        if (!target || !chain?.targets[target]) return 30;
        // At the chain's target from a direction it has not had yet: the next step toward an Encirclement.
        const env = engine.env(state);
        const seen = new Set(chain.targets[target]!.flatMap((e) => e.dirs));
        const firer = [...(decl?.units ?? []), ...(decl?.sw ?? [])].map((id) => state.pieces[id]).find(Boolean);
        const from = firer ? (firer.loc.kind === 'held' ? state.pieces[firer.loc.by] : firer) : undefined;
        const at = from && from.loc.kind === 'hex' ? (from.loc.level ? `${from.loc.hex}:${from.loc.level}` : from.loc.hex) : null;
        const dir = at ? entryDir(env, at, target) : null;
        return dir !== null && !seen.has(dir) ? 3000 : 300;
      }
      // Building hexes whose upper level holds the enemy: stacks within reach head for them, unfired on (A7.72).
      const uppers = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex' && (p.loc.level ?? 0) > 0).map((p) => (p.loc as { hex: string }).hex);
      const map = statics(engine.env(state)).map;
      const toUpper = (h: string) => Math.min(99, ...uppers.map((u) => map.distance(h, u)));
      if (a.type === 'defFire' || a.type === 'defFire.ordnance') {
        const ms = moveState(engine.env(state));
        return ms?.hex && toUpper(ms.hex) <= 3 ? 0.2 : 60;
      }
      if (a.type === 'move.start') return (a['units'] as string[]).some((u) => state.pieces[u]?.loc.kind === 'hex' && toUpper((state.pieces[u]!.loc as { hex: string }).hex) <= 3) ? 200 : 10;
      if (a.type === 'advance' && uppers.includes(String(a['to']))) return 3000;
      // Units holding the ground of such a building stay there.
      const building = (h: string) => map.hex(h)?.buildingId;
      const holding = (u: string) => {
        const p = state.pieces[u];
        return !!p && p.loc.kind === 'hex' && !!building(p.loc.hex) && uppers.some((x) => building(x) === building((p.loc as { hex: string }).hex));
      };
      if ((a.type === 'advance' || a.type === 'move.start') && (a['units'] as string[]).some(holding)) return 0;
      if (a.type === 'move.step') {
        const ms = moveState(engine.env(state));
        if (ms?.vehicle) return 1;
        const to = String(a['to']);
        if (!ms?.hex || to.includes(':') || !map.hex(to)) return 1;
        const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex').map((p) => (p.loc as { hex: string }).hex);
        const friends = new Set(Object.values(state.pieces).filter((p) => p.side === state.attacker && p.loc.kind === 'hex' && !ms.units.includes(p.id)).map((p) => (p.loc as { hex: string }).hex));
        // A step beside an enemy hex opposite a friendly stack already beside it flanks it (A7.7 b).
        const flanks = enemy.some((e) => {
          if (map.distance(e, to) !== 1) return false;
          const k = sideToward(map, e, to);
          return k !== null && map.neighbors(e).some((n) => friends.has(n) && sideToward(map, e, n) === (k + 3) % 6);
        });
        // Into the ground of a building hex whose level above holds the enemy, or toward one by open ground (A7.72).
        if (uppers.includes(to)) return 3000;
        if (toUpper(ms.hex) <= 3) return toUpper(to) < toUpper(ms.hex) && !map.hex(to)?.buildingId ? 2000 : 1;
        if (flanks) return 400;
        const near = (h: string) => Math.min(99, ...enemy.map((e) => map.distance(h, e)));
        return near(to) === 1 ? 30 : near(to) < near(ms.hex) ? 10 : 1;
      }
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 2;
      return 1;
    });
    // From the start, and from the positions the Encirclement and FPF fixtures set up, played on to the end.
    const runs: [string, number, string?][] = [['asl-testbed', 111], ['asl-testbed-british', 113], ['asl-testbed', 115, 'encircle-fire'], ['asl-testbed', 116, 'encircle-upper'], ['asl-testbed', 119, 'encircle-upper'], ['asl-testbed', 120, 'encircle-upper'], ['asl-testbed', 117, 'fpf-two-mg'], ['asl-testbed-british', 118, 'fpf-hs']];
    for (const [id, seed, fixture] of runs) {
      const scenario = scenarioById(id)!;
      {
        const check = turnBoundaryCheck(`${id} seed ${seed}`);
        // A fixture is built with its tests' game seed, where its script is known to hold.
        const { state, steps } = playRandom(scenario, fixture ? 'fixture-test' : `encircle-${seed}`, {
          rand: mulberry(seed),
          maxSteps: 9000,
          ...(fixture ? { fixture } : {}),
          pick: (legal, st, engine, rand) => {
            const a = weigh(legal, st, engine, rand);
            const bad = engine.validate(st, a);
            if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
            return a;
          },
          onStep: (st, events) => {
            for (const e of events) {
              if (e.type === 'asl.encircled') bump(`encircled:${(e.payload as { kind: string }).kind}`);
              if (e.type === 'asl.encircle.ended') bump('ended');
              if (e.type === 'asl.cower.marked') bump((e.payload as { among: string[] }).among.length > 1 ? 'coweredFg' : 'cowered');
              if (e.type === 'sk1.check' && (e.payload as { reason: string }).reason === 'FPF') bump('fpf');
              if (e.type === 'sk1.fire.attack' && JSON.stringify(e.payload).includes('Encircled firer')) bump('encircledFirer');
            }
            check(st, events);
          },
        });
        expect(state.result, `${id} seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
      }
    }
    for (const k of ['encircled:fire', 'encircled:upper', 'ended', 'cowered', 'fpf']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
  }, slow(300_000));
});
