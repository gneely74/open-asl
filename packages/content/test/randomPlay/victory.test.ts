import { describe, expect, it } from 'vitest';
import type { Action, Engine, GameState, Piece, QueryEnv } from '@asl/engine';
import { ESCORT_EVENT, isArmedPersonnel, isUnarmedDef, moveState, type Casualty, type ExitRow } from '@asl/rules';
import { mulberry, playRandom, scenarioById, weightedPicker } from '../../src';
import { turnBoundaryCheck, isSpray, isMgOption, isSearchOption, isCz58Option } from '../randomPlayChecks';
import { slow } from '../../../../testing/slow';

/** Weighted random play of capture, captured Guns, exit with prisoners and the escort, to the end of the scenario. */

type Counter = { kind: string; nationality?: string };
const counters = (env: QueryEnv) => (env.statics as { counters: Record<string, Counter> }).counters;
const PERSONNEL = new Set(['squad', 'hs', 'leader', 'crew', 'hero', 'smc']);
/** A hex id's column as a number (A..Z, then AA..GG), to weigh steps toward the west edge. */
const col = (hex: string) => {
  const m = /^[a-z]+([A-Z]+)\d+$/.exec(hex);
  return m ? (m[1]!.length - 1) * 26 + m[1]!.charCodeAt(0) - 65 : 0;
};
const hexOf = (st: GameState, p: Piece | undefined): string | undefined => (p?.loc.kind === 'hex' ? p.loc.hex : undefined);
const guards = (st: GameState) => new Set(Object.values(st.pieces).flatMap((p) => (p.loc.kind === 'guarded' ? [p.loc.by] : [])));

/** The invariants of ASLRB A26.222, A20.1, A20.53, A26.11 after every action; the first broken one, or null. */
function violation(env: QueryEnv, st: GameState, prev: GameState | null): string | null {
  const defs = counters(env);
  const rows = (st.ext['sk1.casualties'] as Casualty[] | undefined) ?? [];
  // A26.222, A20.5: what a unit's captures hold is never negative, and nothing for a unit not held.
  const held = new Map<string, number>();
  for (const c of rows) if (c.unit && (c.kind === 'captured' || c.kind === 'released')) held.set(c.unit, (held.get(c.unit) ?? 0) + c.vp);
  for (const [unit, n] of held) {
    if (n < 0) return `${unit} holds ${n} CVP of captures`;
    const p = st.pieces[unit];
    const prisoner = !!p && (p.loc.kind === 'guarded' || p.tags['prisoner'] === true);
    const gun = !!p && defs[p.defId]?.kind === 'gun' && p.tags['capturedFrom'] !== undefined;
    if (n > 0 && p && p.loc.kind !== 'eliminated' && !prisoner && !gun) return `${unit} (${p.defId}, ${JSON.stringify(p.loc)}) holds ${n} CVP of captures but is neither a prisoner nor a captured Gun`;
  }
  // A26.222: `capturedFrom` on exactly the Guns held by the side other than their own (T24's side ids are its nationalities).
  for (const p of Object.values(st.pieces)) {
    const d = defs[p.defId];
    if (d?.kind !== 'gun' || p.loc.kind === 'eliminated') continue;
    const foreign = d.nationality !== undefined && d.nationality !== p.side;
    if (foreign !== (p.tags['capturedFrom'] !== undefined)) return `${p.id} (${p.defId}) of side ${p.side}: capturedFrom ${String(p.tags['capturedFrom'])}`;
  }
  // A20.5: no prisoner guarded by a piece gone from play.
  for (const p of Object.values(st.pieces))
    if (p.loc.kind === 'guarded') {
      const g = st.pieces[p.loc.by];
      if (!g || g.loc.kind === 'eliminated') return `${p.id} guarded by ${p.loc.by}, which is gone`;
    }
  // A26.11: Control newly taken is never taken by Unarmed units alone.
  const ctl = (s: GameState | null) => ((s?.ext['sk1.control'] as { hexes?: Record<string, string> } | undefined)?.hexes ?? {});
  if (prev) {
    const before = ctl(prev);
    for (const [hex, side] of Object.entries(ctl(st))) {
      if (before[hex] === side) continue;
      const there = Object.values(st.pieces).filter((p) => p.side === side && hexOf(st, p) === hex && (PERSONNEL.has(defs[p.defId]?.kind ?? '') || defs[p.defId]?.kind === 'vehicle' || isUnarmedDef(env, p)));
      if (there.length && there.every((p) => isUnarmedDef(env, p) && !isArmedPersonnel(env, p))) return `${hex} taken by ${side} with Unarmed units only: ${there.map((p) => p.id).join(', ')}`;
    }
  }
  // A20.1, A26.222, A26.23: the end's doubled rows only once the scenario has ended.
  const exits = (st.ext['sk1.exited'] as ExitRow[] | undefined) ?? [];
  if (!st.result && (rows.some((c) => c.double === 'end') || exits.some((r) => r.double))) return 'a doubled row before the end of the scenario';
  return null;
}

/**
 * The Recoveries of a loose Gun open to the side to act (A4.44): Recovery is offered on the counter, not in the legal list,
 * so the run adds each one the engine accepts.
 */
function recoveries(engine: Engine, st: GameState, listed: Action[]): Action[] {
  const first = listed[0];
  if (!first || (st.phase !== 'RPh' && st.phase !== 'MPh')) return [];
  const defs = counters(engine.env(st));
  const type = st.phase === 'RPh' ? 'rally.recover' : 'move.recover';
  const out: Action[] = [];
  for (const g of Object.values(st.pieces)) {
    const hex = hexOf(st, g);
    if (!hex || defs[g.defId]?.kind !== 'gun') continue;
    for (const u of Object.values(st.pieces))
      if (u.side === first.side && hexOf(st, u) === hex && PERSONNEL.has(defs[u.defId]?.kind ?? '')) {
        const a = { side: first.side, decisionId: first.decisionId, type, unit: u.id, sw: g.id } as Action;
        if (!engine.validate(st, a)) out.push(a);
      }
  }
  return out;
}

describe('Victory and capture in random play (ASLRB A26.222, A26.23, A20.1, A20.53, A26.11)', () => {
  /**
   * T24 from the start and from its fixtures, weighted toward capture, the Recovery of enemy Guns, Guards moving west or
   * escorting their prisoners off the east edge, and exits. Counts Gun captures and recaptures, prisoners exited, escorts and
   * the end's doubled rows; every offered action must be accepted, every game must end with a result, the invariants hold
   * after every action and every Player Turn boundary is clean.
   */
  it('T24: weighted random play captures and recaptures Guns, exits and escorts prisoners, and doubles at the end', () => {
    const counts: Record<string, number> = {};
    const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
    let engine: Engine | null = null;
    const weigh = weightedPicker((a0, _legal, state, eng) => {
      const a = a0 as Action & Record<string, unknown>;
      if (isSearchOption(a) || isSpray(a) || isMgOption(a) || isCz58Option(a) || a.type === 'fire.opportunity' || a.type === 'rout.volBreak') return 0;
      const defs = counters(eng.env(state));
      const g = guards(state);
      if (a.type === 'rally.recover' || a.type === 'move.recover') {
        const sw = state.pieces[String(a['sw'])];
        return sw && defs[sw.defId]?.kind === 'gun' ? 60 : 4;
      }
      if (a.type === 'escort.off') return 50;
      if (a.type === 'move.exit') return 40;
      if (a.type === 'move.start') return (a['units'] as string[]).some((u) => g.has(u)) ? 12 : 4;
      if (a.type === 'move.step' || a.type === 'advance') {
        const to = String(a['to']);
        const enemy = Object.values(state.pieces).some((p) => p.side !== state.attacker && hexOf(state, p) === to);
        if (a.type === 'advance' && enemy) return 40;
        const from = a.type === 'move.step' ? moveState(eng.env(state))?.hex : undefined;
        if (from && state.attacker === 'ge') return col(to) < col(from) ? 8 : 2;
        return 3;
      }
      if (a.type === 'cc.declare') {
        const attacks = a['attacks'] as { capture?: boolean }[];
        return attacks.length ? (attacks.some((x) => x.capture) ? 40 : 10) : 1;
      }
      if (a.type === 'surrender.accept') return 20;
      if (a.type === 'fire' || a.type === 'defFire' || a.type === 'fire.ordnance') return 5;
      if (a.type === 'endPhase') return state.phase === 'MPh' ? 1 : 3;
      return 2;
    });
    const runs: [number, string?][] = [[241], [242], [243, 'gun-capture'], [244, 'gun-capture'], [245, 'gun-capture'], [251, 'prisoner-exit'], [254, 'prisoner-exit'], [255, 'prisoner-exit'], [249, 'escort-off'], [250, 'escort-off']];
    for (const [seed, fixture] of runs) {
      const scenario = scenarioById('asl-testbed-victory')!;
      const id = `T24 seed ${seed}${fixture ? ` ${fixture}` : ''}`;
      const check = turnBoundaryCheck(id);
      let prev: GameState | null = null;
      const { state, steps } = playRandom(scenario, fixture ? 'fixture-test' : `vc-${seed}`, {
        rand: mulberry(seed),
        maxSteps: 9000,
        ...(fixture ? { fixture, reseed: `vc-${seed}` } : {}),
        pick: (listed, st, eng, rand) => {
          engine = eng;
          prev = st;
          const a = weigh([...listed, ...recoveries(eng, st, listed)], st, eng, rand);
          const bad = eng.validate(st, a);
          if (bad) throw new Error(`listed but refused: ${JSON.stringify(a)}: ${bad}`);
          return a;
        },
        onStep: (st, events) => {
          const env = engine!.env(st);
          const defs = counters(env);
          for (const e of events) {
            const p = e.payload as Record<string, unknown>;
            if (e.type === 'sk1.casualty') {
              const c = p as unknown as Casualty;
              const gun = defs[c.defId]?.kind === 'gun';
              if (gun && c.kind === 'captured' && !c.double) bump('gunCaptured');
              if (gun && c.kind === 'released' && /recovered by its owner/.test(c.reason)) bump('gunRecaptured');
              if (c.double === 'end') bump(gun ? 'gunDoubled' : 'prisonerDoubled');
            }
            if (e.type === 'sk1.exited') {
              const r = p as unknown as ExitRow;
              if (r.prisoner && !r.double) bump('prisonerExited');
              if (r.double) bump('exitDoubled');
            }
            if (e.type === ESCORT_EVENT) bump('escort');
          }
          const v = violation(env, st, prev);
          if (v) throw new Error(`${id}: ${v}`);
          check(st, events);
        },
      });
      expect(state.result, `${id} reached no result in ${steps} steps`).not.toBeNull();
    }
    (globalThis as { console?: { log(s: string): void } }).console?.log(`T24 weighted run: ${JSON.stringify(counts)}`);
    for (const k of ['gunCaptured', 'prisonerExited', 'escort', 'prisonerDoubled']) expect(counts[k] ?? 0, `${k}: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
  }, slow(1_800_000));
});
