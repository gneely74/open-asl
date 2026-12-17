import { describe, expect, it } from 'vitest';
import { hexOfLoc, moveState, statics } from '@asl/rules';
import { mulberry, playRandom, scenarioById } from '../../src';
import { turnBoundaryCheck, withoutOpp, overstacks } from '../randomPlayChecks';
import { slow } from '../../../../testing/slow';

/** Weighted random play of the movement, stacking and deployment test beds; every Player Turn boundary is checked clean. */

describe('movement, stacking and deployment in weighted random play', () => {
  it('asl-testbed-movement: weighted random play makes Minimum Moves, Double Time during the move, Dashes and Infantry OVR with their First Fire and CC; every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed-movement')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const col = (h: unknown) => (typeof h === 'string' ? (/^u([A-Z]+)/.exec(h)?.[1] ?? '') : '');
    const colIndex = (c: string) => (c.length === 1 ? c.charCodeAt(0) - 64 : 26 + c.charCodeAt(1) - 64);
    // The Germans press west, into enemy Locations where the rules let them (Infantry OVR), Dash and Double Time when
    // offered; the Russians stay and fight an overrun leader as often as they slip away.
    const weigh = withoutOpp((a, _legal, state, engine) => {
      if (a.type === 'move.dash') return 60;
      if (a.type === 'move.doubleTime') return 15;
      if (a.type === 'move.step' && typeof a['to'] === 'string') {
        const to = a['to'] as string;
        const enemy = Object.values(state.pieces).some((p) => p.side !== state.attacker && p.loc.kind === 'hex' && p.loc.hex === to);
        if (enemy) return 400;
        const env = engine.env(state);
        const ms = moveState(env);
        const from = ms?.hex;
        // A step some unit cannot pay for is a Minimum Move (A4.134).
        if (ms && ms.units.some((u) => env.query('move.stepCost', { ms, to }, 1) > (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0))) return 80;
        // Toward the nearest Russian leader standing alone (to overrun him, A4.15).
        const map = statics(env).map;
        const lone = Object.values(state.pieces)
          .filter((p) => p.side === 'ru' && p.loc.kind === 'hex' && p.defId.startsWith('ru.L'))
          .map((p) => (p.loc as { hex: string }).hex)
          .filter((h) => Object.values(state.pieces).filter((q) => q.side === 'ru' && q.loc.kind === 'hex' && (q.loc as { hex: string }).hex === h).length === 1);
        const near = (h: string) => Math.min(99, ...lone.map((l) => map.distance(h, l)));
        if (from && state.attacker === 'ge' && map.hex(hexOfLoc(to)) && near(hexOfLoc(to)) < near(from)) return 30;
        return from && state.attacker === 'ge' && colIndex(col(to)) < colIndex(col(from)) ? 6 : 1;
      }
      if (a.type === 'cc.declare') return (a['attacks'] as unknown[]).length ? 10 : 1;
      // The Russians mostly stay put and hold their fire, so the Germans reach the leaders they overrun.
      if (a.type === 'move.start') return state.attacker === 'ge' ? 40 : 0.2;
      // Advancing into the leaders' hexes would take them in CC first: rarely.
      if (a.type === 'advance') return 0.2;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 3;
      // The overrun leaders keep their SW unfired (and unbroken) until they are overrun: they owe it to mandatory TPBF.
      if (a.type === 'defFire' || a.type === 'fire') {
        const sws = (a['decl'] as { sw?: string[] } | undefined)?.sw ?? [];
        if (sws.some((w) => { const at = state.pieces[w]?.loc; return at?.kind === 'held' && state.pieces[at.by]?.defId.includes('.L'); })) return 0;
      }
      // No German Prep Fire: a unit that fires there may not move (A3.2).
      if (a.type === 'fire') return state.phase === 'PFPh' && state.attacker === 'ge' ? 0 : 2;
      return a.type === 'defFire' ? 0.3 : 1;
    });
    const pick: typeof weigh = (legal, state, engine, rand) => {
      const a = weigh(legal, state, engine, rand);
      const bad = engine.validate(state, a);
      if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
      // Russian leaders set up alone in the buildings on the front line (P5, P7), the 9-1 with his LMG, to be overrun.
      if (a.type === 'setup.place' && a.side === 'ru') {
        const placements = { ...(a['placements'] as Record<string, string>) };
        const of = (def: string) => Object.keys(placements).sort().find((x) => state.pieces[x]?.defId === def);
        const l70 = of('ru.L70');
        const l91 = of('ru.L91');
        if (l70) placements[l70] = 'uP7';
        if (l91) placements[l91] = 'uP5';
        for (const [id, hex] of Object.entries(placements)) if (id !== l70 && id !== l91 && (hex === 'uP7' || hex === 'uP5')) placements[id] = 'uK4';
        const moved = { ...a, placements };
        return engine.validate(state, moved as never) ? a : (moved as typeof a);
      }
      // The German 4-6-7 with three SW (one MF) beside the S3 woods, so that it has a Minimum Move to make.
      if (a.type === 'setup.place' && a.side === 'ge') {
        const placements = { ...(a['placements'] as Record<string, string>) };
        const ids = Object.keys(placements).sort();
        const heavy = ids.find((x) => Object.values(state.pieces).filter((w) => w.loc.kind === 'held' && w.loc.by === x).length === 3);
        // The rest along hexrow S facing the Russian leaders in P5 and P7.
        const front = ['uS5', 'uS6', 'uS7', 'uS8'];
        ids.filter((x) => x !== heavy).forEach((x, i) => (placements[x] = front[i % front.length]!));
        if (heavy) placements[heavy] = 'uS4';
        const moved = { ...a, placements };
        return engine.validate(state, moved as never) ? a : (moved as typeof a);
      }
      return a;
    };
    for (const seed of [71, 72, 87, 110, 114, 124, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145]) {
      const check = turnBoundaryCheck(`asl-testbed-movement seed ${seed}`);
      const { state, steps } = playRandom(scenario, `movement-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick,
        onStep: (st, events, a) => {
          bump(a.type);
          for (const ev of events) {
            if (ev.type === 'asl.move.minimum') bump('minimum');
            if (ev.type === 'asl.move.doubleTime') bump('doubleTime');
            if (ev.type === 'asl.move.dash') bump('dash');
            if (ev.type === 'asl.ovr.ntc') bump('ovr:ntc');
            if (ev.type === 'asl.ovr.answer') bump(`ovr:${(ev.payload as { choice: string }).choice}`);
            if (ev.type === 'asl.tpbf.mandatory') bump('tpbf');
            if (ev.type === 'asl.ovr.cc') bump(`ovr:cc:${(ev.payload as { outcome: string }).outcome}`);
          }
          check(st, events);
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    for (const k of ['minimum', 'doubleTime', 'dash', 'ovr:ntc', 'ovr:stay', 'ovr:slip', 'tpbf']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
    expect((counts['ovr:cc:melee'] ?? 0) + (counts['ovr:cc:eliminated'] ?? 0), JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(1_800_000));

  it('asl-testbed-stacking: weighted random play overstacks by moving, advancing and routing, fires from and at overstacked Locations; every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed-stacking')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const labelsOf = (p: unknown) => ((p as { explain?: { label?: string }[] }).explain ?? []).map((n) => n.label ?? '');
    // Every side presses into Locations its own units hold, so that they overstack; the rest heads for the enemy.
    const weigh = withoutOpp((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      if (a.type === 'move.step' || a.type === 'advance' || a.type === 'rout.step') {
        if (overstacks(engine, state, a)) return a.type === 'rout.step' ? 50 : 200;
        if (a.type !== 'move.step') return 1;
        const to = String(a['to']);
        const env = engine.env(state);
        const from = moveState(env)?.hex;
        const map = statics(env).map;
        const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex').map((p) => (p.loc as { hex: string }).hex);
        const near = (h: string) => Math.min(99, ...enemy.map((e) => map.distance(h, e)));
        return from && !to.includes(':') && map.hex(to) && near(to) < near(from) ? 10 : 1;
      }
      if (a.type === 'move.start') return 30;
      if (a.type === 'move.dash' || a.type === 'move.doubleTime') return 0;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    const pick: typeof weigh = (legal, state, engine, rand) => {
      const a = weigh(legal, state, engine, rand);
      const bad = engine.validate(state, a);
      if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
      if (overstacks(engine, state, a)) bump(`overstack:${a.type}`);
      return a;
    };
    for (const seed of [81, 82, 83, 84]) {
      const check = turnBoundaryCheck(`asl-testbed-stacking seed ${seed}`);
      const { state, steps } = playRandom(scenario, `stacking-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick,
        onStep: (st, events) => {
          for (const ev of events) {
            if (ev.type === 'sk1.fire.attack' && labelsOf(ev.payload).some((l) => l.includes('overstacked firer'))) bump('firer');
            if (ev.type === 'sk1.fire.result' && labelsOf(ev.payload).some((l) => l.includes('vs overstacked'))) bump('target');
            if (ev.type === 'sk1.cc.attack' && labelsOf(ev.payload).some((l) => l.includes('overstacked'))) bump('cc');
          }
          check(st, events);
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    for (const k of ['overstack:move.step', 'overstack:advance', 'firer', 'target']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
  }, slow(240_000));

  it('asl-testbed-deploy: weighted random play deploys at setup and in the RPh, offboard too, and recombines HS of both sides; every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed-deploy')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    // Deploy and Recombine whenever offered (both are an RPh's sole action: the rest of play goes on as usual), the entering
    // group stacked so its leader may direct one offboard (A2.52).
    const weigh = withoutOpp((a) => (a.type === 'setup.deploy' ? 50 : a.type === 'rally.deploy' ? 60 : a.type === 'rally.recombine' ? 80 : a.type === 'endPhase' ? 4 : 1));
    const pick: typeof weigh = (legal, state, engine, rand) => {
      const a = weigh(legal, state, engine, rand);
      const bad = engine.validate(state, a);
      if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
      // The Russian 2-2-6 set up with the 7-0, so that the Russians have a pair to Recombine (A25.2: their HS may).
      if (a.type === 'setup.place' && a.side === 'ru') {
        const placements = { ...(a['placements'] as Record<string, string>) };
        const ids = Object.keys(placements).sort();
        const l70 = ids.find((x) => state.pieces[x]?.defId === 'ru.L70');
        if (l70) for (const x of ids.filter((y) => state.pieces[y]?.defId === 'ru.226h')) placements[x] = placements[l70]!;
        const moved = { ...a, placements };
        return engine.validate(state, moved as never) ? a : (moved as typeof a);
      }
      if (a.type !== 'setup.offboard') return a;
      const placements = a['placements'] as Record<string, string>;
      const hex = Object.values(placements).sort()[0]!;
      const together = { ...a, placements: Object.fromEntries(Object.keys(placements).map((id) => [id, hex])) };
      return engine.validate(state, together as never) ? a : (together as typeof a);
    };
    // Seed 64 since the 8-3-8's DC may be Set in play (ASLRB A23.7): that entry moved the earlier seeds' paths.
    for (const seed of [61, 62, 63, 64]) {
      const check = turnBoundaryCheck(`asl-testbed-deploy seed ${seed}`);
      const { state, steps } = playRandom(scenario, `deploy-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick,
        onStep: (st, events, a) => {
          bump(a.type);
          for (const ev of events) {
            if (ev.type === 'asl.deploy') bump((ev.payload as { passed: boolean; offboard?: boolean }).passed ? ((ev.payload as { offboard?: boolean }).offboard ? 'deploy:offboard' : 'deploy:passed') : 'deploy:failed');
            if (ev.type === 'asl.recombined') bump(`recombined:${st.pieces[(ev.payload as { squad: string }).squad]!.side}`);
          }
          check(st, events);
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['setup.deploy'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['deploy:passed'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['deploy:failed'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['recombined:ru'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['recombined:ge'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(180_000));
});
