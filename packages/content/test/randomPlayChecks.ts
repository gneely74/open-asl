import { expect } from 'vitest';
import type { Action, Engine, GameState } from '@asl/engine';
import { hasLeftMap, moveState, overstackEntryMf, pieceOf, playerTurnLeftovers, statics, unlistedTags, vehiclesAt } from '@asl/rules';
import { weightedPicker } from '../src';

/**
 * The Location model's Starter Kit invariant (packages/rules/docs/location-model.md): an SK game plays at
 * ground level only, so no piece is ever at a level, sub-Location (but a card's Cave) or position, and every hex marker is
 * keyed by a plain hex id. Null when it holds, else what breaks it.
 */
export function skLocationViolation(state: GameState): string | null {
  // A card's Caves SSR makes each Cave hex hold a Cave Location, `<hex>:cave` (ASLRB A2.8, G11): the one sub-Location an SK game has.
  for (const p of Object.values(state.pieces)) if (p.loc.kind === 'hex' && ('level' in p.loc || ('sub' in p.loc && p.loc.sub !== 'cave') || 'pos' in p.loc)) return `${p.id} at ${JSON.stringify(p.loc)}`;
  for (const k of Object.keys(state.hexMarkers)) if (k.includes(':')) return `hex marker key ${k}`;
  return null;
}

/**
 * Checks every Player Turn boundary of a game (call it after each action): when a new Player Turn's Rally Phase
 * begins, no piece may keep a tag that belongs to the last Player Turn, and every tag on a piece must have a
 * lifecycle in `TAG_LIFECYCLE`: every piece of state needs a lifecycle. A Bounding First Fire marker
 * nothing cleared once froze vehicles for the rest of a game; this is the check that would have caught it.
 */
export function turnBoundaryCheck(id: string) {
  let last = '';
  return (state: GameState, events: readonly { type: string; payload?: unknown }[] = []) => {
    const turn = `${state.turn}:${state.attacker}`;
    if (state.phase !== 'RPh' || turn === last) return;
    last = turn;
    expect(unlistedTags(state), `${id}: tags with no lifecycle (add each to TAG_LIFECYCLE in packages/rules/src/common/tagLifecycle.ts)`).toEqual([]);
    // A Human Wave lasts at most its MPh (ASLRB A25.23): its record is gone by the next Player Turn.
    expect(state.ext['asl.humanWave'], `${id}: a Human Wave record outlived its MPh`).toBeUndefined();
    // A Gurkha Hand-to-Hand CC lasts as long as its Melee (ASLRB A25.43, J2.31): its marker never stands without a CC or
    // Melee in that Location. (The SK4 Japanese marker, `true`, has its own lifecycle.)
    for (const [hex, m] of Object.entries(state.hexMarkers))
      if (m?.['hth'] === 'gurkha') expect(!!(m['cc'] || m['melee']), `${id}: a Gurkha Hand-to-Hand marker in ${hex} with no CC or Melee`).toBe(true);
    // A Fire Lane lasts at most its MPh (ASLRB A9.223): its record is gone by the next Player Turn.
    expect(state.ext['asl.fireLanes'], `${id}: a Fire Lane record outlived its MPh`).toBeUndefined();
    // A side's Voluntary Break step belongs to its rout step (ASLRB A10.41): no record of it outlives the RtPh.
    expect(state.ext['asl.volBreak'], `${id}: a Voluntary Break step outlived its RtPh`).toBeUndefined();
    // A rout and its designated destination belong to their RtPh (SK1 3.6; ASLRB A10.51): no rout record outlives it.
    expect(state.ext['sk1.rout'], `${id}: a rout record outlived its RtPh`).toBeUndefined();
    // A Close Combat belongs to its CCPh (or its MPh, after an Infantry OVR): no CC record, announcement or Withdrawal
    // choice outlives it (ASLRB A11.12, A11.2, A11.22).
    expect(state.ext['sk1.cc'], `${id}: a CC record outlived its CCPh`).toBeUndefined();
    expect(state.ext['asl.cc'], `${id}: a full ASL CC record outlived its CCPh`).toBeUndefined();
    // Prisoners (ASLRB A20.5, A20.22, A20.552): no capture of a CC Location, defender's choice or Scrounging record outlives
    // its phase; every guarded prisoner's Guard is an enemy unit on the map; no surrender or capture decision is pending.
    const pw = state.ext['asl.prisoners'] as { cc?: unknown[]; scrounged?: unknown[] } | undefined;
    expect(pw?.cc, `${id}: a CC capture record outlived its phase`).toBeUndefined();
    expect(pw?.scrounged, `${id}: a Scrounging record outlived its MPh`).toBeUndefined();
    expect(state.ext['asl.capture.choices'], `${id}: a capture choice outlived its CC`).toBeUndefined();
    // Battlefield Integrity (ASLRB A16.11, A20.221): a CC capture is tallied or voided when its Location's CC ends, so none
    // waits at a Player Turn's start; the tally is always below the base (A16.1: it is subtracted at once).
    for (const [side, r] of Object.entries((state.ext['asl.integrity'] as Record<string, { pending: unknown[]; tally: number; base: number }> | undefined) ?? {})) {
      expect(r.pending, `${id}: a ${side} CC capture still waits for its tally`).toEqual([]);
      expect(r.tally, `${id}: the ${side} Casualty Tally reached its base unchecked`).toBeLessThan(r.base);
    }
    for (const p of Object.values(state.pieces)) {
      if (p.loc.kind !== 'guarded') continue;
      const g = state.pieces[p.loc.by];
      // A Guard that left the map with them (exit or escort, ASLRB A26.23, A20.53) keeps them: they are still captured.
      expect(g && (g.loc.kind === 'hex' || hasLeftMap(g)), `${id}: ${p.id}'s Guard ${p.loc.by} is neither on the map nor gone off it with them: ${JSON.stringify(g?.loc)}`).toBe(true);
      expect(g?.side, `${id}: ${p.id} guarded by its own side`).not.toBe(p.side);
    }
    // Heat of Battle (ASLRB A15.1, A15.41): the Berserk TCs an attack queues are made before its Leader Loss checks, so no
    // record of them outlives its phase; a berserk unit's own record (the hex it charges, A15.43) goes with its status.
    expect(state.ext['asl.hob'], `${id}: a Heat of Battle record outlived its phase`).toBeUndefined();
    const berserkRec = state.ext['asl.berserk'];
    if (berserkRec && typeof berserkRec === 'object')
      for (const k of Object.keys(berserkRec)) if (state.pieces[k]) expect(state.pieces[k]!.tags['berserk'], `${id}: a berserk record for ${k}, which is not berserk`).toBe(true);
    // Mopping Up is a PFPh act (ASLRB A12.153): its record of the buildings Mopped Up goes with the PFPh; a Search's
    // hexes and Guard choices, and a pending Casualty dr (A12.152, A12.154), belong to the action that raised them.
    expect(state.ext['asl.mopUp'], `${id}: a Mopping Up record outlived its PFPh`).toBeUndefined();
    expect(state.ext['asl.search.pending'], `${id}: a Search Casualty dr outlived its action`).toBeUndefined();
    expect(state.decisions.filter((d) => ['searchHexes', 'mopUpGuard', 'searchCasualtyStep', 'mopUpCasualtyStep'].includes(d.kind)), `${id}: a Search or Mopping Up decision outlived its action`).toEqual([]);
    // Snipers (ASLRB A14.1, A14.2): each side's Sniper record lasts the scenario, placed before play (no placement decision
    // is left by a Player Turn's start), its SAN between 1 and 7 (an eliminated Sniper lowers it, A14.4; below 2 the counter
    // is removed and the side's Sniper with it, A14.1), its counter on a hex or removed (a repositioned counter stays where it
    // was moved), and no Sniper still pinned (A14.31: only "during that Player Turn").
    // The Sniper attacks called for (A14.1) are all made by the end of the action that called them (or of the Sniper player's
    // choices of their target), so none is queued, and no forfeit window or repositioning (A14.2) is open.
    expect(state.decisions.filter((d) => d.kind === 'asl.sniperPlace'), `${id}: a Sniper placement outlived the setup`).toEqual([]);
    expect(state.decisions.filter((d) => d.kind === 'asl.sniperReposition' || (d.kind === 'asl.cz.window' && d.data?.['window'] === 'sniperForfeit')), `${id}: a Sniper forfeit or repositioning outlived its action`).toEqual([]);
    expect((state.ext['asl.sniper'] as { pending?: unknown[] } | undefined)?.pending, `${id}: a Sniper attack is still queued`).toBeUndefined();
    // The target sequence of an attack (A14.2, A14.21) ends with the attack: no choice, reveal window or record left over.
    expect(state.decisions.filter((d) => d.kind === 'asl.sniperChoice' || (d.kind === 'asl.cz.window' && d.data?.['window'] === 'sniperReveal')), `${id}: a Sniper target choice outlived its attack`).toEqual([]);
    expect((state.ext['asl.sniper'] as { current?: unknown } | undefined)?.current, `${id}: a Sniper target sequence outlived its attack`).toBeUndefined();
    // A window or repositioning open in an attack (A14.2, A14.21, A14.4) is answered within it: the record's `awaiting` with it.
    expect((state.ext['asl.sniper'] as { awaiting?: unknown } | undefined)?.awaiting, `${id}: a Sniper window outlived its attack`).toBeUndefined();
    // The Sniper Check (A14.4) is made, or not, as its attack ends: no window left open. Its participants' TI is checked with
    // every other `playerTurn` tag (A4.8: off at the end of the CCPh).
    expect(state.decisions.filter((d) => d.kind === 'asl.cz.window' && d.data?.['window'] === 'sniperCheck'), `${id}: a Sniper Check window outlived its attack`).toEqual([]);
    for (const [side, r] of Object.entries((state.ext['asl.sniper'] as { sides: Record<string, { san: number; hex: string | null; pinned?: boolean }> } | undefined)?.sides ?? {})) {
      expect(r.san >= 1 && r.san <= 7, `${id}: the ${side} Sniper record holds SAN ${r.san}`).toBe(true);
      expect(r.hex === null || typeof r.hex === 'string', `${id}: the ${side} Sniper counter is nowhere`).toBe(true);
      if (r.san < 2) expect(r.hex, `${id}: the ${side} Sniper counter is still on the map at SAN ${r.san}`).toBeNull();
      expect(r.pinned, `${id}: the ${side} Sniper is still pinned as a Player Turn begins`).toBeUndefined();
    }
    // A Disrupted unit is a broken one (ASLRB A19.12): rallied, it is no longer Disrupted.
    for (const p of Object.values(state.pieces)) if (p.tags['disrupted'] === true) expect(p.tags['broken'], `${id}: ${p.id} Disrupted but not broken`).toBe(true);
    // The chain of attacks toward an Encirclement belongs to one fire phase (ASLRB A7.7 "consecutively").
    expect(state.ext['asl.encircleChain'], `${id}: an Encirclement chain outlived its fire phase`).toBeUndefined();
    // An Encircled counter stays only while a unit it affects is in its Location (A7.7).
    const enc = state.ext['asl.encirclement'] as { fire: Record<string, { side: string }>; upper: Record<string, string> } | undefined;
    const holds = (loc: string, side: string) =>
      Object.values(state.pieces).some((p) => p.side === side && p.loc.kind === 'hex' && (p.loc.level ? `${p.loc.hex}:${p.loc.level}` : p.loc.hex) === loc);
    for (const [loc, rec] of Object.entries(enc?.fire ?? {})) expect(holds(loc, rec.side), `${id}: Encircled counter on ${loc} with no ${rec.side} unit there`).toBe(true);
    for (const [loc, side] of Object.entries(enc?.upper ?? {})) expect(holds(loc, side), `${id}: upper-level Encirclement of ${loc} with no ${side} unit there`).toBe(true);
    // A tag this very step put on in the new Rally Phase is the new Player Turn's (a pin from a Morale Check an SSR
    // calls for as the RPh opens), not a leftover of the last one.
    const fresh = new Set<string>();
    for (const ev of events) {
      if (ev.type !== 'piece.tagged') continue;
      const { id: pid, tags } = ev.payload as { id: string; tags: Record<string, unknown> };
      for (const [k, v] of Object.entries(tags)) if (v !== null && v !== undefined) fresh.add(`${pid} ${k}=${JSON.stringify(v)}`);
    }
    expect(playerTurnLeftovers(state).filter((x) => !fresh.has(x)), `${id}: Player Turn tags still on as Player Turn ${turn} begins`).toEqual([]);
  };
}

/**
 * Weights for random play between tank forces, like a player: enter and move the tanks (never ending the MPh while
 * one can still start), shoot when offered at a target in LOS, end a phase when little else is left.
 */
export function tankWeights(a: Action, legal: Action[], state: GameState, engine: Engine): number {
  const idle = new Set(['endPhase', 'vmove.ce', 'vmove.turn', 'vmove.turret', 'vmove.smoke']);
  const busy = legal.some((x) => !idle.has(x.type));
  const seesTarget = (): boolean => {
    const shot = a['shot'] as { weapon: string; target: string } | undefined;
    if (!shot) return true;
    const w = state.pieces[shot.weapon];
    const at = w && (w.loc.kind === 'hex' ? w.loc.hex : w.loc.kind === 'held' ? (state.pieces[w.loc.by]?.loc as { hex?: string } | undefined)?.hex : undefined);
    return !at || at === shot.target || engine.env(state).query('los.trace', { from: at, to: shot.target }, { clear: true, hindrance: 0, parts: [] }).clear;
  };
  // A tank closes on the nearest enemy vehicle, as a player's would; a step that does not is a rarer choice.
  const closes = (): boolean => {
    const env = engine.env(state);
    const from = moveState(env)?.hex;
    const to = String(a['to']).split(':')[0]!;
    if (!from) return true;
    const map = statics(env).map;
    // Off the map (a Recalled AFV leaving by its edge): the move goes on.
    if (!map.hex(to)) return true;
    const enemy = Object.values(state.pieces).filter((p) => p.side !== state.attacker && p.loc.kind === 'hex' && p.tags['vca'] !== undefined);
    if (enemy.length === 0) return true;
    const near = (h: string) => Math.min(...enemy.map((p) => map.distance(h, (p.loc as { hex: string }).hex)));
    return near(to) < near(from);
  };
  const canStep = legal.some((x) => x.type === 'move.step');
  return a.type === 'move.step' ? (closes() ? 20 : 3) : a.type === 'vmove.start' ? 10 : /^(fire|defFire|ordnance|vmove\.bff)/.test(a.type) ? (seesTarget() ? 12 : 0.2) : a.type === 'endPhase' ? (busy ? 0 : 1) : a.type === 'vmove.ce' ? 0.2 : a.type === 'vmove.turn' || a.type === 'vmove.turret' ? 0.5 : /^(vmove\.(end|stop)|move\.end)$/.test(a.type) ? (canStep ? 0.05 : 1) : 1;
}

/**
 * Whether `json` names the piece id anywhere: as a whole string or key, or inside a string built from ids (a record
 * keyed by a stack's units, `a+b#2`). An id followed or preceded by more id characters is another id (`x.1` in `x.10`).
 */
export function namesId(json: string, id: string): boolean {
  return mentionOf(json, id) !== null;
}

/** Where `json` names the piece id (`namesId`): the text around the first mention, or null. */
export function mentionOf(json: string, id: string): string | null {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?<![\\w.:])${esc}(?![\\w.:])`).exec(json);
  return m ? json.slice(Math.max(0, m.index - 160), m.index + id.length + 80) : null;
}

/** A Spraying Fire declaration (full ASL, ASLRB A9.5). */
export const isSpray = (a: Action) => (a['decl'] as { spray?: string } | undefined)?.spray !== undefined;
/** A Fire Lane declaration, a deliberate malfunction or a dm conversion (full ASL, ASLRB A9.22, A9.73, A9.8). */
export const isMgOption = (a: Action) => !!(a['decl'] as { fireLane?: string[] } | undefined)?.fireLane || a.type === 'sw.malfunction' || a.type.startsWith('dm.');
/** A Search or Mopping Up declaration (full ASL, ASLRB A12.152, A12.153): the runs of other rules never make one. */
export const isSearchOption = (a: Action) => a.type === 'move.search' || a.type === 'mopUp.declare';
/**
 * The weighted runs written before Opportunity Fire (ASLRB A7.25), Spraying Fire (A9.5), the MG rules (A9.22, A9.73, A9.8) and
 * Voluntary Break (A10.41) keep playing as they did: they never designate, spray, lay a lane, malfunction, dismantle or break a
 * unit voluntarily.
 */
/**
 * The concealment choices of full ASL that the runs of other features leave out, so that they play as they did before
 * these were listed: a hidden unit coming out beneath a "?" (A12.31), a 5/8" Dummy stack moving as a vehicle (A12.11), the
 * setup's OB "?" taken 5/8" (A12.2). The concealed vehicles' run weighs them.
 */
export const isCz58Option = (a: Action) => a.type === 'hip.comeOut' || a.type === 'cz.movesAs' || (a.type.startsWith('setup.') && (a['big'] !== undefined || a['dummies58'] !== undefined));

export const withoutOpp = (weigh: Parameters<typeof weightedPicker>[0]) => weightedPicker((a, legal, state, engine) => (a.type === 'fire.opportunity' || a.type === 'rout.volBreak' || isSpray(a) || isMgOption(a) || isSearchOption(a) || isCz58Option(a) ? 0 : weigh(a, legal, state, engine)));

/**
 * Whether `a` overstacks a Location (full ASL A5.1, A5.2): an Infantry step, advance or rout step that pays the A5.11 MF,
 * or a vehicle step into a hex holding a friendly vehicle. The runs of other features weigh these at zero, so that they
 * play as they did under the stacking cap; the stacking test bed has its own run.
 */
export function overstacks(engine: Engine, state: GameState, a: Action): boolean {
  const env = engine.env(state);
  const to = typeof a['to'] === 'string' ? (a['to'] as string) : null;
  if (!to) return false;
  if (a.type === 'move.step') {
    const ms = moveState(env);
    if (!ms) return false;
    if (ms.vehicle) return vehiclesAt(env, to, state.attacker, true).some((v) => !ms.units.includes(v.id));
    return overstackEntryMf(env, to, ms.units, state.attacker) > 0;
  }
  if (a.type === 'advance') return overstackEntryMf(env, to, a['units'] as string[], state.attacker) > 0;
  if (a.type === 'rout.step') return overstackEntryMf(env, to, [a['unit'] as string], pieceOf(env, a['unit'] as string).side) > 0;
  return false;
}
