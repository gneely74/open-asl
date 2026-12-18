import { describe, expect, it } from 'vitest';
import { moveState, sideToward, statics } from '@asl/rules';
import { mulberry, playRandom, scenarioById } from '../../src';
import { turnBoundaryCheck, withoutOpp, overstacks } from '../randomPlayChecks';
import { slow } from '../../../../testing/slow';
import { withoutSnipers } from '../snipers';

/** Weighted random play of the fortification, Fire and minefield test beds; every Player Turn boundary is checked clean. */

describe('fortifications, minefields and Fire in weighted random play', () => {
  it('asl-testbed: weighted random play places the fortification counters, and every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed')!;
    const counts: Record<string, number> = {};
    const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
    // Place the counters whenever the setup offers it, otherwise play as usual.
    const weigh = withoutOpp((a) => (a.type === 'fort.place' ? 400 : a.type === 'endPhase' ? 4 : 1));
    for (const seed of [1, 2]) {
      const check = turnBoundaryCheck(`asl-testbed forts seed ${seed}`);
      let placed = false;
      const { state, steps } = playRandom(scenario, `forts-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 8000,
        pick: weigh,
        onStep: (st, events, a) => {
          bump(a.type);
          for (const ev of events) if (ev.type.startsWith('asl.fort')) bump(ev.type);
          check(st, events);
          // Once this game's counters are placed they stay where they were put, whatever the turn.
          if (a.type === 'fort.place') placed = true;
          const forts = (st.ext['asl.fortifications'] as { counters: unknown[] } | undefined)?.counters ?? [];
          if (placed) expect(forts.length).toBeGreaterThan(0);
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['fort.place'] ?? 0).toBe(2);
    // The two setup placements, plus any foxhole dug in play (B27.11).
    expect(counts['asl.fort.placed'] ?? 0).toBeGreaterThanOrEqual(2);
  }, slow(60_000));

  it('asl-testbed: weighted random play entrenches, moves in and out of foxholes and routs beneath them, and every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    // Dig whenever the PFPh offers it, go in and out of entrenchments and beneath them in the RtPh, else play as usual.
    const weigh = withoutOpp((a) => (a.type === 'fort.place' ? 400 : a.type === 'entrench.attempt' ? 80 : a.type === 'move.entrenchment' ? 30 : a['beneath'] !== undefined ? 30 : a.type === 'endPhase' ? 4 : 1));
    for (const seed of [11, 12, 13]) {
      const check = turnBoundaryCheck(`asl-testbed entrench seed ${seed}`);
      const { state, steps } = playRandom(scenario, `entrench-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick: weigh,
        onStep: (st, events, a) => {
          bump(a.type);
          if (a['beneath'] !== undefined) bump(`${a.type}:beneath`);
          for (const ev of events) {
            if (ev.type === 'asl.entrench.attempt') bump((ev.payload as { success: boolean }).success ? 'dug' : 'failed');
            if (ev.type === 'asl.entrench.move') bump(`move:${(ev.payload as { phase: string }).phase}`);
            if (ev.type === 'asl.fort.grown') bump('grown');
          }
          check(st, events);
          // Every unit beneath an entrenchment stands in a hex that holds one, and a Labor counter names the Location its unit is in.
          const forts = (st.ext['asl.fortifications'] as { counters: { kind: string; hex: string }[] } | undefined)?.counters ?? [];
          for (const p of Object.values(st.pieces)) {
            if (p.loc.kind !== 'hex') continue;
            if (p.loc.pos?.ent) expect(forts.some((c) => c.hex === (p.loc as { hex: string }).hex && (c.kind === 'foxhole' || c.kind === 'trench' || c.kind === 'ditch')), `${p.id} beneath nothing in ${p.loc.hex}`).toBe(true);
            const labor = typeof p.tags['labor'] === 'string' ? p.tags['labor'] : null;
            if (labor) expect(labor.replace(/^[a-z]+:/, '').replace(/@.*$/, ''), `${p.id} carries Labor away`).toBe(p.loc.hex);
          }
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['entrench.attempt'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['dug'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['move.entrenchment'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect((counts['move:MPh'] ?? 0) + (counts['move:RtPh'] ?? 0) + (counts['move:APh'] ?? 0), JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(120_000));

  it('asl-testbed: weighted random play crosses Wire, makes Wire Exit drs in the MPh and RtPh, and every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    // Head for the Wire hexes and roll whenever it is offered, else play as usual.
    const wireHexes = new Set<string>();
    const weigh = withoutOpp((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      // The movement options this run does not exercise (Double Time, Assault Movement, Dash, Minimum Move, Infantry
      // OVR; they have their own run on the movement test bed): never picked, so the run plays as it did without them.
      if (a.type === 'move.doubleTime' || a.type === 'move.dash' || (a.type === 'move.start' && (a['doubleTime'] || a['assault']))) return 0;
      if (a.type === 'move.step' && (a['ovr'] || (() => {
        const env = engine.env(state);
        const ms = moveState(env);
        const to = String(a['to']);
        const enemy = Object.values(state.pieces).some((p) => p.side !== state.attacker && p.loc.kind === 'hex' && p.loc.hex === to);
        return enemy || (!!ms && ms.units.some((u) => env.query('move.stepCost', { ms, to }, 1) > (ms.allowance[u] ?? 0) - (ms.spent[u] ?? 0)));
      })())) return 0;
      if (a.type === 'move.wire') return 40;
      if (a.type === 'clearance.declare') return 40;
      if (a.type === 'rout.wire') return 20;
      if (a.type === 'wire.drop' || a.type === 'wire.keep') return 5;
      if (a.type === 'move.start') return 20;
      if (a.type === 'move.step') {
        const to = String(a['to']);
        if (wireHexes.has(to)) return 80;
        if (to.includes(':')) return 1;
        const env = engine.env(state);
        const from = moveState(env)?.hex;
        const map = statics(env).map;
        const near = (h: string) => Math.min(99, ...[...wireHexes].map((w) => map.distance(h, w)));
        return from && map.hex(to) && near(to) < near(from) ? 20 : 1;
      }
      if (a.type === 'advance' && wireHexes.has(String(a['to']))) return 30;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    // The Wire where the Germans meet it: the test bed's own placement puts it at P9 (open) and O4 (hidden).
    const toFront = ['uP9', 'uO4'];
    const pick: typeof weigh = (legal, state, engine, rand) => {
      const a = weigh(legal, state, engine, rand);
      const bad = engine.validate(state, a);
      if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
      if (a.type !== 'fort.place') return a;
      let i = 0;
      const counters = (a['counters'] as { kind: string; hex: string }[]).map((c) => (c.kind === 'wire' && i < toFront.length ? { ...c, hex: toFront[i++]! } : c));
      const moved = { ...a, counters };
      return engine.validate(state, moved as never) ? a : (moved as typeof a);
    };
    for (const seed of [30, 31, 32, 33, 34, 35]) {
      const check = turnBoundaryCheck(`asl-testbed wire seed ${seed}`);
      const { state, steps } = playRandom(scenario, `wire-${seed}`, {
        // Its units decline the non-OB "?" (A12.12 "may"): the run weighs these rules on the positions it was tuned for.
        noCz: true,
        rand: mulberry(seed),
        maxSteps: 9000,
        pick,
        onStep: (st, events, a) => {
          bump(a.type);
          const forts = (st.ext['asl.fortifications'] as { counters: { kind: string; hex: string }[] } | undefined)?.counters ?? [];
          for (const c of forts) if (c.kind === 'wire') wireHexes.add(c.hex);
          for (const ev of events) {
            if (ev.type === 'asl.wire.exit') for (const u of (ev.payload as { units: { outcome: string }[]; phase: string }).units) bump(`${(ev.payload as { phase: string }).phase}:${u.outcome}`);
            if (ev.type === 'asl.clearance.dr') bump((ev.payload as { abandoned?: true }).abandoned ? 'task:abandoned' : 'task:rolled');
          }
          check(st, events);
          // Every unit on or beneath Wire stands in a hex that holds Wire (B26.4: the position goes with the counter).
          for (const p of Object.values(st.pieces)) {
            if (p.loc.kind !== 'hex' || !p.loc.pos?.wire) continue;
            expect(forts.some((c) => c.hex === (p.loc as { hex: string }).hex && c.kind === 'wire'), `${p.id} on Wire that is not there in ${p.loc.hex}`).toBe(true);
          }
          // A Wire Exit dr is pending only while its owner decides whether to leave PP on top (B26.4).
          if (st.decisions[st.decisions.length - 1]?.kind !== 'wireDrop') expect(st.ext['asl.wire'], 'a Wire Exit dr left pending').toBeUndefined();
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['MPh:beneath'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['MPh:hung'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect((counts['RtPh:beneath'] ?? 0) + (counts['RtPh:hung'] ?? 0), JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(120_000));

  it('asl-testbed-mines: weighted random play walks, advances and routs into minefields, clears them and uses their Trail Breaks, and every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed-mines')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    // Head for the minefield hexes (the test bed's own placement: P10 recorded, N9 Known with a TB, N10 the Dummy) and
    // take every minefield option offered, else play as usual.
    const mineHexes = new Set<string>();
    const weigh = withoutOpp((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      if (a.type === 'clearance.declare') return 60;
      if (a.type === 'move.removeMines') return 60;
      if (a.type === 'rout.endHere') return 10;
      if (a.type === 'move.start' || a.type === 'vmove.start') return 20;
      if (a.type === 'move.step') {
        const to = String(a['to']);
        if (mineHexes.has(to)) return a['mines'] ? 60 : 80;
        if (to.includes(':')) return 1;
        const env = engine.env(state);
        const from = moveState(env)?.hex;
        const map = statics(env).map;
        const near = (h: string) => Math.min(99, ...[...mineHexes].map((w) => map.distance(h, w)));
        return from && map.hex(to) && near(to) < near(from) ? 20 : 1;
      }
      if (a.type === 'advance' && mineHexes.has(String(a['to']))) return 30;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    for (const seed of [31, 32, 33]) {
      const check = turnBoundaryCheck(`asl-testbed-mines seed ${seed}`);
      const { state, steps } = playRandom(scenario, `mines-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick: (legal, st, engine, rand) => {
          const a = weigh(legal, st, engine, rand);
          const bad = engine.validate(st, a);
          if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
          if (a.type !== 'fort.place') return a;
          // Minefields where the Germans meet them: recorded ones in P10 and O10, Known ones in N9 and M10, a Dummy in N10.
          const front = { hidden: ['uP10', 'uO10'], known: ['uN9', 'uM10'], dummy: ['uN10'] };
          const counters = (a['counters'] as { kind: string; hex: string; mines?: { known?: true; dummy?: true } }[]).map((c) => {
            if (c.kind !== 'mines') return c;
            const list = c.mines?.dummy ? front.dummy : c.mines?.known ? front.known : front.hidden;
            const hex = list.shift();
            return hex ? { ...c, hex } : c;
          });
          const moved = { ...a, counters };
          return engine.validate(st, moved as never) ? a : (moved as typeof a);
        },
        onStep: (st, events, a) => {
          bump(a.type);
          if (a.type === 'move.step' && a['mines']) bump(`step:${String(a['mines'])}`);
          for (const c of (st.ext['asl.fortifications'] as { counters: { kind: string; hex: string }[] } | undefined)?.counters ?? []) if (c.kind === 'mines') mineHexes.add(c.hex);
          for (const ev of events) {
            if (ev.type === 'asl.mines.attack') bump(`attack:${(ev.payload as { by: string }).by}:${(ev.payload as { way: string }).way}`);
            if (ev.type === 'asl.mines.vehicle') bump(`vehicle:${(ev.payload as { kind: string }).kind}`);
            if (ev.type === 'asl.clearance.dr' && (ev.payload as { task: { kind: string } }).task.kind === 'mines') bump('task:mines');
            if (ev.type === 'asl.boobyTrap') bump('boobyTrap');
          }
          check(st, events);
          // A partial TB lies only in a minefield hex, and its units are all there (B24.74).
          const partial = (st.ext['asl.mines.partial'] as Record<string, { units?: string[] }[]> | undefined) ?? {};
          for (const [hex, tbs] of Object.entries(partial))
            for (const t of tbs) for (const u of t.units ?? []) expect((st.pieces[u]?.loc as { hex?: string } | undefined)?.hex, `${u} on a partial TB of ${hex} it has left`).toBe(hex);
          // Nothing of a step's minefield attacks outlives its phase.
          if (st.phase !== 'MPh') expect(st.ext['asl.mines.last'], 'asl.mines.last left after the MPh').toBeUndefined();
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(Object.keys(counts).filter((k) => k.startsWith('attack:')).length, JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(180_000));

  it('asl-testbed: weighted random play crosses the roadblock, claims and loses Wall Advantage, and every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed')!;
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    const near = ['uO9', 'uP8'];
    const weigh = withoutOpp((a, _legal, state, engine) => {
      if (overstacks(engine, state, a)) return 0;
      if (a.type === 'fort.place') return 400;
      // Deploy and Recombine have their own run (T6): not here.
      if (a.type === 'setup.deploy' || a.type === 'rally.deploy' || a.type === 'rally.recombine') return 0;
      if (a.type === 'wa.claim' || a.type === 'wa.forfeit') return 10;
      if (a.type === 'clearance.declare') return 40;
      if (a.type === 'move.start') return 20;
      if (a.type === 'move.step') {
        const to = String(a['to']);
        if (near.includes(to)) return 60;
        if (to.includes(':')) return 1;
        const env = engine.env(state);
        const from = moveState(env)?.hex;
        const map = statics(env).map;
        const d = (h: string) => Math.min(...near.map((n) => map.distance(h, n)));
        return from && map.hex(to) && d(to) < d(from) ? 20 : 1;
      }
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    // The roadblock where the test bed's own placement has it: on the O9–P8 road hexside, open.
    const pick: typeof weigh = (legal, state, engine, rand) => {
      const a = weigh(legal, state, engine, rand);
      if (a.type !== 'fort.place') return a;
      const map = statics(engine.env(state)).map;
      const hexside = sideToward(map, 'uO9', 'uP8');
      const counters = (a['counters'] as { kind: string; hex: string; hidden: boolean }[]).map((c) => (c.kind === 'roadblock' ? { ...c, hex: 'uO9', hexside, hidden: false } : c));
      const moved = { ...a, counters };
      return engine.validate(state, moved as never) ? a : (moved as typeof a);
    };
    for (const seed of [31, 32, 33, 34, 35, 36, 37, 38, 39, 40]) {
      const check = turnBoundaryCheck(`asl-testbed roadblock seed ${seed}`);
      const { state, steps } = playRandom(scenario, `roadblock-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick,
        onStep: (st, events, a) => {
          bump(a.type);
          for (const ev of events) {
            if (ev.type === 'asl.wa.changed') bump((ev.payload as { wa: boolean }).wa ? 'wa:on' : 'wa:off');
            if (ev.type === 'asl.clearance.dr') bump((ev.payload as { abandoned?: true }).abandoned ? 'task:abandoned' : 'task:rolled');
            if (ev.type === 'sk1.move.state') {
              const ms = (ev.payload as { state: { hex?: string; from?: string } | null }).state;
              if (ms?.hex && ms.from && near.includes(ms.hex) && near.includes(ms.from) && ms.hex !== ms.from) bump('crossed');
            }
          }
          check(st, events);
          // Every unit claiming WA stands in the Location it claimed it in, a hex of the roadblock hexside (B9.32, B9.41).
          for (const p of Object.values(st.pieces)) {
            const wa = p.tags['wa'];
            if (typeof wa !== 'string' || p.loc.kind !== 'hex') continue;
            expect(near, `${p.id} claims WA in ${wa}`).toContain(wa);
          }
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['wa:on'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['task:rolled'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(240_000));

  it('asl-testbed-pillbox: weighted random play goes into and out of the pillbox, fires at it and routs into it, and every Player Turn boundary is clean', () => {
    // The seeds were chosen for their courses; the Sniper rules (A14) are kept out so their drs do not change them.
    const scenario = withoutSnipers(scenarioById('asl-testbed-pillbox')!);
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    // The pillbox in P6 facing east, open; stacks steered toward it, into and out of it, fire at it and routs into it.
    const near = ['uP6'];
    const weigh = withoutOpp((a, _legal, state, engine) => {
      if (a.type === 'fort.place') return 400;
      if (a.type === 'move.start' || a.type === 'vmove.start') return 20;
      if (a.type === 'move.step' || a.type === 'rout.step' || a.type === 'advance' || a.type === 'rout.designate') {
        const to = String(a['to']);
        if (to.endsWith(':pb')) return 80;
        if (near.includes(to)) return 40;
        if (a.type !== 'move.step') return 1;
        if (to.includes(':')) return 1;
        const env = engine.env(state);
        const from = moveState(env)?.hex;
        const map = statics(env).map;
        return from && map.hex(to) && map.distance(to, 'uP6') < map.distance(from, 'uP6') ? 20 : 1;
      }
      if ((a.type === 'fire' || a.type === 'defFire') && String((a['decl'] as { target: string }).target).endsWith(':pb')) return 40;
      if ((a.type === 'fire.ordnance' || a.type === 'defFire.ordnance') && String((a['shot'] as { target: string }).target).endsWith(':pb')) return 40;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 4;
      return 1;
    });
    const pick: typeof weigh = (legal, state, engine, rand) => {
      const a = weigh(legal, state, engine, rand);
      const bad = engine.validate(state, a);
      if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
      // A Russian squad set up inside it, for the Germans to fire at and assault.
      if (a.type === 'setup.place' && a.side === 'ru') {
        const placements = { ...(a['placements'] as Record<string, string>) };
        const squad = Object.keys(placements).sort().find((id) => state.pieces[id]?.defId === 'ru.447');
        if (squad) placements[squad] = 'uP6:pb';
        const moved = { ...a, placements };
        return engine.validate(state, moved as never) ? a : (moved as typeof a);
      }
      if (a.type !== 'fort.place') return a;
      const counters = (a['counters'] as { kind: string; hex: string; hidden: boolean; ca?: number }[]).map((c) => (c.kind === 'pillbox' ? { ...c, hex: 'uP6', hidden: false, ca: 0 } : c));
      const moved = { ...a, counters };
      return engine.validate(state, moved as never) ? a : (moved as typeof a);
    };
    // Seeds whose courses still take a stack into the pillbox and fire at it once Voluntary Break is weighed at zero (A10.41),
    // and with the Subsequent First Fire limits on a HS's own FP after its weapon (A8.31).
    for (const seed of [41, 42, 43, 44, 46, 48, 51]) {
      const check = turnBoundaryCheck(`asl-testbed-pillbox seed ${seed}`);
      const { state, steps } = playRandom(scenario, `pillbox-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        pick,
        onStep: (st, events, a) => {
          bump(a.type);
          const to = String(a['to'] ?? '');
          if (a.type === 'move.step' && to.endsWith(':pb')) bump('pb:in');
          if (a.type === 'rout.step' && to.endsWith(':pb')) bump('pb:rout');
          if (a.type === 'advance' && to.endsWith(':pb')) bump('pb:advance');
          for (const ev of events) {
            if (ev.type === 'sk1.fire.attack' && String((ev.payload as { attack: { target: string } }).attack.target).endsWith(':pb')) bump('pb:fired');
            if (ev.type === 'sk2.ordnance.shot' && String((ev.payload as { target: string }).target).endsWith(':pb')) bump('pb:ordnance');
            if (ev.type === 'asl.pb.eliminated') bump('pb:eliminated');
          }
          check(st, events);
          // Units in a pillbox Location are in a pillbox that is there (B30.92: its contents go with it).
          for (const p of Object.values(st.pieces)) {
            if (p.loc.kind !== 'hex' || p.loc.sub !== 'pb') continue;
            const forts = (st.ext['asl.fortifications'] as { counters: { kind: string; hex: string }[] } | undefined)?.counters ?? [];
            expect(forts.some((c) => c.kind === 'pillbox' && c.hex === (p.loc as { hex: string }).hex), `${p.id} in a pillbox that is gone`).toBe(true);
          }
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['pb:in'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
    expect(counts['pb:fired'] ?? 0, JSON.stringify(counts)).toBeGreaterThan(0);
  }, slow(180_000));

  it('asl-testbed-fire: weighted random play kindles, spreads and fights fires, and every Player Turn boundary is clean', () => {
    const scenario = scenarioById('asl-testbed-fire')!;
    const counts: Record<string, number> = {};
    const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
    // Kindle whenever offered, fight a Flame whenever offered, otherwise mostly end phases so the AFPh ends come round.
    const weigh = withoutOpp((a) => (a.type === 'fire.kindle' ? 40 : a.type === 'fire.extinguish' ? 20 : a.type === 'endPhase' ? 6 : a.type === 'blaze.break' ? 5 : 1));
    for (const seed of [1, 2, 3]) {
      const check = turnBoundaryCheck(`asl-testbed-fire seed ${seed}`);
      const { state, steps } = playRandom(scenario, `fire-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 8000,
        pick: weigh,
        onStep: (st, events, a) => {
          bump(a.type);
          for (const ev of events) if (ev.type.startsWith('asl.fire') || ev.type.startsWith('asl.rubble') || ev.type.startsWith('asl.wind')) bump(ev.type);
          check(st, events);
        },
      });
      expect(state.result, `seed ${seed} reached no result in ${steps} steps`).not.toBeNull();
    }
    expect(counts['fire.kindle'] ?? 0).toBeGreaterThan(0);
    expect(counts['asl.fire.blazeCheck'] ?? 0).toBeGreaterThan(0);
    expect(counts['asl.fire.spread'] ?? 0).toBeGreaterThan(0);
    expect(counts['asl.fire.blaze'] ?? 0).toBeGreaterThan(0);
    expect(counts['asl.wind.changeDr'] ?? 0).toBeGreaterThan(0);
  }, slow(120_000));
});
