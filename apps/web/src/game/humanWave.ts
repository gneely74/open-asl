import type { Action, Cube, HexId, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  defOf,
  hexName,
  hexOfLoc,
  humanWaveState,
  humanize,
  hwCandidates,
  hwChoice,
  hwDeclareIllegal,
  hwGrains,
  hwPending,
  hwTargetsIn,
  hwUnitIllegal,
  hwWindowIllegal,
  hwWindowsPending,
  isHwActive,
  mmc,
  parseGrain,
  pieceLabel,
  smc,
  statics,
  swHeldBy,
  type HwOption,
} from '@asl/rules';

/*
 * The Human Wave on the board and the wheel (ASLRB A25.23–A25.234, D14.31, D14.32). The engine decides; this file turns its
 * answers into what the player is offered.
 * - Declaration: "Human Wave…" on the wheel of each unmoved Good Order Russian leader in the side's MPh, greyed with the
 *   engine's reason; it opens a draft on the map: a click on one of the side's hexes ticks or unticks its units, a click on
 *   an enemy hex sets the target (its LOS checked then, Q&A [K33] to A25.23 & G1.5), the candidate Hex Grains (A25.231) are
 *   drawn with the VASL HW Direction counter at the end of each, and a click on one picks it. The leader's wheel then offers
 *   "Declare Human Wave (n MMC, n hexes)", greyed with the reason until it is legal.
 * - Impulses: a HW Unit clicked lights its options: green Forward Locations, amber Side Locations with an enemy unit, a red
 *   ring where A25.233 forces it. Actions in its own hex (up or down, beneath the Wire, out of or beneath an entrenchment)
 *   and dropping a SW (D14.31) are on its wheel. A unit with one option is moved for its owner (`hwAutoStep`).
 */

export interface HwDraft {
  leader: PieceId;
  units: PieceId[];
  target: string | null;
  grain: string | null;
}

/** A wheel entry: its label and hint, the action it sends (none: it opens the draft or is greyed), and why it is greyed. */
export interface HwEntry {
  label: string;
  hint: string;
  action: Action | null;
  disabled: string | null;
}

const short = (env: QueryEnv, p: Piece | undefined) => (p ? pieceLabel(env, p).replace(/^\S+ /, '') : '?');
const plain = (env: QueryEnv, m: string | null): string | null => (m ? humanize(env, m) : null);
const hexOfPiece = (p: Piece | undefined): HexId | null => (p && p.loc.kind === 'hex' ? p.loc.hex : null);
const isRussianLeader = (env: QueryEnv, p: Piece) => defOf(env, p).nationality === 'ru' && smc(env, p)?.kind === 'leader';

/** The units of `side` a draft may tick: Russian MMC and leaders on the map that have not moved, each with why it may not (null: it may). */
export function hwEligible(env: QueryEnv, side: SideId): { id: PieceId; hex: HexId; why: string | null }[] {
  return Object.values(env.state.pieces)
    .filter((p) => p.side === side && p.loc.kind === 'hex' && defOf(env, p).nationality === 'ru' && (!!mmc(env, p) || smc(env, p)?.kind === 'leader'))
    .filter((p) => p.tags['moved'] === undefined && p.tags['broken'] !== true)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((p) => ({ id: p.id, hex: (p.loc as { hex: HexId }).hex, why: plain(env, hwUnitIllegal(env, side, p.id)) }));
}

/** Whether "Human Wave…" goes on this unit's wheel: an unmoved Good Order Russian leader of the side in its MPh. */
export function offersHumanWave(env: QueryEnv, side: SideId, p: Piece): boolean {
  return (
    env.state.phase === 'MPh' &&
    env.state.attacker === side &&
    p.side === side &&
    p.loc.kind === 'hex' &&
    isRussianLeader(env, p) &&
    p.tags['broken'] !== true &&
    p.tags['moved'] === undefined &&
    p.tags['humanWave'] === undefined &&
    !humanWaveState(env)
  );
}

/** The units in the hexes chained to the leader's (as the engine's candidates gather them). */
function chainOf(env: QueryEnv, side: SideId, leader: PieceId): PieceId[] {
  const able = hwEligible(env, side).filter((c) => c.why === null);
  const byHex = new Map<HexId, PieceId[]>();
  for (const c of able) byHex.set(c.hex, [...(byHex.get(c.hex) ?? []), c.id]);
  const start = hexOfPiece(env.state.pieces[leader]);
  if (!start || !byHex.has(start)) return [leader];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const h = queue.shift()!;
    for (const n of statics(env).map.neighbors(h)) if (byHex.has(n) && !seen.has(n)) (seen.add(n), queue.push(n));
  }
  return [...seen].flatMap((h) => byHex.get(h)!).sort();
}

/**
 * "Human Wave…" on a leader's wheel: opens the draft, or greyed with the engine's reason (the leader's own, else why no
 * chain of his can declare one at any enemy unit in sight).
 */
export function hwOpenEntry(env: QueryEnv, side: SideId, leader: PieceId): HwEntry {
  const label = 'Human Wave…';
  const hint = 'Draw up a Human Wave on the map: click your hexes to tick their units, then the enemy hex it goes for, then a HW Direction counter (ASLRB A25.23, A25.231)';
  const own = plain(env, hwUnitIllegal(env, side, leader));
  if (own) return { label, hint: own, action: null, disabled: own };
  if (hwCandidates(env, side).some((d) => d.units.includes(leader))) return { label, hint, action: null, disabled: null };
  const units = chainOf(env, side, leader);
  const enemy = Object.values(env.state.pieces).filter((p) => p.side !== side && p.loc.kind === 'hex');
  const targets = [...new Set(enemy.flatMap((p) => hwTargetsIn(env, side, (p.loc as { hex: HexId }).hex)))].sort();
  const reasons = (targets.length ? targets : ['']).map((target) => hwDeclareIllegal(env, side, { leader, units, target, grain: '' })).filter((r): r is string => !!r);
  const why = plain(env, reasons[0] ?? 'No Human Wave can be declared now (ASLRB A25.23)')!;
  return { label, hint: why, action: null, disabled: why };
}

/**
 * A click on one of the side's hexes while the draft is open: ticks every unit there that may take part, or unticks them
 * all when they are all ticked already (the leader stays). An error says why when none of them may.
 */
export function toggleHwHex(env: QueryEnv, side: SideId, draft: HwDraft, hex: HexId): { draft: HwDraft } | { error: string } | null {
  const here = hwEligible(env, side).filter((c) => c.hex === hex && c.id !== draft.leader);
  if (here.length === 0) return null;
  const free = here.filter((c) => c.why === null).map((c) => c.id);
  if (free.length === 0) return { error: here[0]!.why! };
  const all = free.every((id) => draft.units.includes(id));
  const units = all ? draft.units.filter((u) => !free.includes(u)) : [...draft.units, ...free.filter((id) => !draft.units.includes(id))];
  return { draft: { ...draft, units: units.sort(), grain: null } };
}

/**
 * A click on an enemy hex while the draft is open: its Location holding an enemy unit becomes the target (the lowest, if
 * several); null when the hex holds none. Choosing it drops a grain picked for another target.
 */
export function hwTargetAt(env: QueryEnv, side: SideId, hex: HexId): string | null {
  return hwTargetsIn(env, side, hex)[0] ?? null;
}

/** A candidate grain as drawn: its hexes, the hex its HW Direction counter stands on and the hex it points from. */
export interface HwGrainDrawing {
  grain: string;
  /** The hexes of the grain through the target, in the HW Direction. */
  hexes: HexId[];
  /** Where its HW Direction counter stands (the hex a click picks it on). */
  marker: HexId;
  /** The counter points from this hex's centre to the marker's: along the HW Direction. */
  from: HexId;
  active: boolean;
}

const DIRS: Cube[] = [
  { q: 0, r: -1, s: 1 },
  { q: 1, r: -1, s: 0 },
  { q: 1, r: 0, s: -1 },
  { q: 0, r: 1, s: -1 },
  { q: -1, r: 1, s: 0 },
  { q: -1, r: 0, s: 1 },
];
const add = (a: Cube, b: Cube, n = 1): Cube => ({ q: a.q + n * b.q, r: a.r + n * b.r, s: a.s + n * b.s });
const CUBES = new WeakMap<object, Map<string, HexId>>();
function atCube(env: QueryEnv, c: Cube): HexId | undefined {
  const m = statics(env).map;
  let idx = CUBES.get(m);
  if (!idx) {
    idx = new Map();
    for (const h of m.hexes()) idx.set(`${h.cube.q},${h.cube.r}`, h.id);
    CUBES.set(m, idx);
  }
  return idx.get(`${c.q},${c.r}`);
}

/**
 * The hexes of a grain through the target, in its HW Direction (A25.231): a Hex Grain's line, or an alternate one's
 * zigzag (the step after the target along hexside k, or k+1, as its id says).
 */
export function grainPath(env: QueryEnv, target: string, grain: string): HexId[] {
  const g = parseGrain(grain);
  const t = statics(env).map.hex(hexOfLoc(target))?.cube;
  if (!g || !t) return [];
  const out: HexId[] = [];
  let c = t;
  for (let n = 0; n < 40; n++) {
    const step = g.alternate ? DIRS[((n + g.phase) % 2 === 0 ? g.k : (g.k + 1) % 6)]! : DIRS[g.k]!;
    c = add(c, step);
    const h = atCube(env, c);
    if (!h) break;
    out.push(h);
  }
  return out;
}

/**
 * The grains drawn for a target: each with its HW Direction counter on the first hex along it beyond the target that holds
 * no enemy counter the side sees and no other grain's counter, so a click there picks it.
 */
export function hwGrainDrawings(env: QueryEnv, side: SideId, target: string, grains: string[], chosen: string | null): HwGrainDrawing[] {
  const used = new Set<HexId>([hexOfLoc(target)]);
  const out: HwGrainDrawing[] = [];
  for (const grain of grains) {
    const path = grainPath(env, target, grain);
    let prev: HexId = hexOfLoc(target);
    let marker: HexId | null = null;
    let from: HexId = prev;
    for (const h of path) {
      if (!used.has(h) && hwTargetsIn(env, side, h).length === 0) {
        marker = h;
        from = prev;
        break;
      }
      prev = h;
    }
    if (!marker) continue;
    used.add(marker);
    out.push({ grain, hexes: [hexOfLoc(target), ...path], marker, from, active: grain === chosen });
  }
  return out;
}

/** The draft's state for the map and the panel: the grains, the declaration's refusal, the counts. */
export function hwDraftView(env: QueryEnv, side: SideId, draft: HwDraft) {
  const units = draft.units;
  const hexes = [...new Set(units.map((u) => hexOfPiece(env.state.pieces[u])).filter((h): h is HexId => !!h))].sort();
  const mmcCount = units.filter((u) => !!env.state.pieces[u] && !!mmc(env, env.state.pieces[u]!)).length;
  const grains = draft.target ? hwGrains(env, units, draft.target) : [];
  const decl = { leader: draft.leader, units, target: draft.target ?? '', grain: draft.grain ?? '' };
  // The LOS is checked as the target is chosen (Q&A [K33] to A25.23 & G1.5): a target out of every unit's sight says so.
  const why = !draft.target
    ? 'Click the enemy hex the Human Wave goes for (ASLRB A25.23)'
    : plain(env, hwDeclareIllegal(env, side, { ...decl, grain: '' })) ?? (draft.grain ? plain(env, hwDeclareIllegal(env, side, decl)) : 'Pick a Hex Grain: click one of the HW Direction counters on the map (ASLRB A25.231)');
  return { hexes, mmcCount, grains, why, drawings: draft.target ? hwGrainDrawings(env, side, draft.target, grains, draft.grain) : [] };
}

/** "Declare Human Wave (n MMC, n hexes)" on the draft leader's wheel: the action, or greyed with the reason. */
export function hwDeclareEntry(env: QueryEnv, side: SideId, draft: HwDraft): HwEntry {
  const v = hwDraftView(env, side, draft);
  const label = `Declare Human Wave (${v.mmcCount} MMC, ${v.hexes.length} hex${v.hexes.length === 1 ? '' : 'es'})`;
  if (v.why) return { label, hint: v.why, action: null, disabled: v.why };
  return {
    label,
    hint: `Toward ${hexName(env, draft.target!)}: every unit ticked moves by Impulse along the HW Direction with 8 MF, +1 Morale and Lax for the Player Turn, exempt from pins, PAATC and Heat of Battle (ASLRB A25.23-A25.234)`,
    action: { type: 'hw.declare', leader: draft.leader, units: draft.units, target: draft.target!, grain: draft.grain! } as unknown as Action,
    disabled: null,
  };
}

// ---------------------------------------------------------------- the Impulses

/** How an option is lit on the map: green Forward, amber Side, a red ring where A25.233 forces the entry. */
export interface HwLit {
  hex: HexId;
  tone: 'forward' | 'side';
  forced: boolean;
}

/** The HW Unit whose options are shown: the one picked, if it may still act, else the first still to act. */
export function hwStepper(env: QueryEnv, picked: PieceId | null): PieceId | null {
  const pending = hwPending(env);
  return picked && pending.includes(picked) ? picked : (pending[0] ?? null);
}

/** The Locations a HW Unit may enter in another hex, as lit on the map (its in-hex actions go on its wheel). */
export function hwLit(env: QueryEnv, unit: PieceId): HwLit[] {
  const c = hwChoice(env, unit);
  const here = hexOfPiece(env.state.pieces[unit]);
  const out = new Map<HexId, HwLit>();
  for (const o of c.options) {
    const hex = hexOfLoc(o.to);
    if (hex === here || (o.kind !== 'forward' && o.kind !== 'side')) continue;
    out.set(hex, { hex, tone: o.kind === 'side' ? 'side' : 'forward', forced: c.forced });
  }
  return [...out.values()];
}

/** A click on `hex` for `unit`: its one option there, or why it may not go there. */
export function hwStepAt(env: QueryEnv, unit: PieceId, hex: HexId): { action: Action } | { error: string } | { several: HwOption[] } {
  const c = hwChoice(env, unit);
  const here = c.options.filter((o) => hexOfLoc(o.to) === hex && o.kind !== 'wire' && o.kind !== 'above' && o.kind !== 'below' && o.kind !== 'updown');
  if (here.length === 1) return { action: { type: 'hw.step', unit, to: here[0]!.to, kind: here[0]!.kind } as unknown as Action };
  if (here.length > 1) return { several: here };
  const refused = Object.entries(c.refused).find(([loc]) => hexOfLoc(loc) === hex)?.[1];
  return { error: plain(env, refused ?? c.why ?? (c.forced ? `${unit} must enter a Location holding a Known enemy unit (ASLRB A25.233)` : `${unit} may not enter ${hex} this Impulse: only its Forward Locations, or a Side Location holding an enemy unit (ASLRB A25.2311)`))! };
}

const KIND_LABEL: Record<string, string> = {
  updown: 'Up/down to',
  wire: 'Beneath the Wire',
  above: 'Out of the entrenchment',
  below: 'Beneath the entrenchment',
};

/**
 * A HW Unit's wheel during an Impulse: its options in its own hex (up or down, Wire, entrenchment), a Location of a hex
 * holding several, and dropping each SW it holds (D14.31); its reason when it has nothing to do.
 */
export function hwUnitEntries(env: QueryEnv, unit: PieceId, hex: HexId): HwEntry[] {
  const st = humanWaveState(env);
  const p = env.state.pieces[unit];
  if (!st || !p || !st.units.includes(unit) || st.dff || st.stepping) return [];
  const name = short(env, p);
  const out: HwEntry[] = [];
  const c = hwChoice(env, unit);
  const here = hexOfPiece(p);
  const byHex = new Map<HexId, HwOption[]>();
  for (const o of c.options) byHex.set(hexOfLoc(o.to), [...(byHex.get(hexOfLoc(o.to)) ?? []), o]);
  for (const o of c.options) {
    const toHex = hexOfLoc(o.to);
    const inPlace = toHex === here;
    // Another hex's single Location is a click on the map; several (levels of a building) go on the wheel too.
    if (!inPlace && (byHex.get(toHex)?.length ?? 0) < 2) continue;
    if (inPlace && hex !== here) continue;
    const where = o.kind === 'updown' || !inPlace ? ` ${hexName(env, o.to)}` : '';
    out.push({
      label: `${name}: ${KIND_LABEL[o.kind] ?? (o.kind === 'side' ? 'Side to' : 'Forward to')}${where}${o.kind === 'wire' ? ' (Exit dr)' : ` · ${o.cost} MF`}${c.only ? ' (its only option)' : ''}`,
      hint: c.forced ? 'Forced toward the Known enemy unit (ASLRB A25.233)' : o.kind === 'wire' ? 'Its own Wire Exit dr: the MF it costs is the Impulse’s if the most (ASLRB B26.4, A25.232)' : 'Its one action this Impulse (ASLRB A25.232)',
      action: { type: 'hw.step', unit, to: o.to, kind: o.kind } as unknown as Action,
      disabled: null,
    });
  }
  if (hex === here) {
    if (!st.moved.includes(unit) && c.why) out.push({ label: `${name}: stays this Impulse`, hint: plain(env, c.why)!, action: null, disabled: plain(env, c.why) });
    for (const w of swHeldBy(env.state, unit).sort((a, b) => (a.id < b.id ? -1 : 1)))
      out.push({ label: `${name}: drop ${short(env, w)}`, hint: 'Dropping a SW costs no MF: allowed during any Impulse (ASLRB D14.31)', action: { type: 'hw.drop', unit, sw: w.id } as unknown as Action, disabled: null });
  }
  return out;
}

/** The step the interface makes for its owner: the first HW Unit still to act with exactly one option (Q2; the log names it). */
export function hwAutoStep(env: QueryEnv): Action | null {
  for (const u of hwPending(env)) {
    const c = hwChoice(env, u);
    if (c.only) return { type: 'hw.step', unit: u, to: c.only.to, kind: c.only.kind } as unknown as Action;
  }
  return null;
}

/** The HW Units of a hex for the map's shading: those still to act this Impulse, and those that have acted. */
export function hwHexes(env: QueryEnv): { toAct: HexId[]; acted: HexId[] } {
  const st = humanWaveState(env);
  if (!st) return { toAct: [], acted: [] };
  const pending = new Set(hwPending(env));
  const toAct = new Set<HexId>();
  const acted = new Set<HexId>();
  for (const u of st.units) {
    const h = hexOfPiece(env.state.pieces[u]);
    if (!h) continue;
    if (pending.has(u)) toAct.add(h);
    else acted.add(h);
  }
  for (const h of toAct) acted.delete(h);
  return { toAct: [...toAct].sort(), acted: [...acted].sort() };
}

/** How the map shows a HW Impulse to its side: each hex's tone, and the rings drawn inside the hex edge. */
export interface HwMarks {
  tones: Map<HexId, 'acted' | 'toAct' | 'target' | 'forward' | 'side'>;
  /** A ring shows through a stack: red where A25.233 forces the entry, else the lit tone where HW Units stand. */
  rings: { hex: HexId; tone: 'forced' | 'forward' | 'side' }[];
}

/**
 * The map during an Impulse (A25.2311, A25.233): HW hexes acted (amber) and to act (blue), the target (red), then the picked
 * unit's lit Locations (green Forward, amber Side) over them, so a Forward Location holding other HW Units still reads as
 * one. A lit hex holding counters also gets a ring of its tone, which the stack does not cover.
 */
export function hwMarks(env: QueryEnv, stepper: PieceId | null): HwMarks {
  const tones: HwMarks['tones'] = new Map();
  const rings: HwMarks['rings'] = [];
  const st = humanWaveState(env);
  if (!st) return { tones, rings };
  const sh = hwHexes(env);
  for (const h of sh.acted) tones.set(h, 'acted');
  for (const h of sh.toAct) tones.set(h, 'toAct');
  tones.set(hexOfLoc(st.target), 'target');
  if (!stepper) return { tones, rings };
  const occupied = new Set<string>(Object.values(env.state.pieces).map((p) => hexOfPiece(p)).filter((h): h is HexId => !!h));
  for (const l of hwLit(env, stepper)) {
    tones.set(l.hex, l.tone);
    if (l.forced) rings.push({ hex: l.hex, tone: 'forced' });
    else if (occupied.has(l.hex)) rings.push({ hex: l.hex, tone: l.tone });
  }
  return { tones, rings };
}

/**
 * A click on the map during the side's Impulse (A25.232): a lit Location steps the picked unit there (a Forward Location
 * holding other HW Units included); else a hex of HW Units still to act picks the next of them; else, beside the picked
 * unit, why it may not go there.
 */
export function hwClickAt(env: QueryEnv, picked: PieceId | null, hex: HexId): { action: Action } | { pick: PieceId } | { error: string } | { several: HwOption[] } | null {
  const stepper = hwStepper(env, picked);
  if (stepper && hwLit(env, stepper).some((l) => l.hex === hex)) return hwStepAt(env, stepper, hex);
  const pendingHere = hwPending(env).filter((u) => hexOfPiece(env.state.pieces[u]) === hex);
  if (pendingHere.length) {
    const at = stepper ? pendingHere.indexOf(stepper) : -1;
    return { pick: pendingHere[(at + 1) % pendingHere.length]! };
  }
  const from = stepper ? hexOfPiece(env.state.pieces[stepper]) : undefined;
  if (stepper && from && statics(env).map.neighbors(from).includes(hex)) {
    const r = hwStepAt(env, stepper, hex);
    return 'error' in r ? r : null;
  }
  return null;
}

/** The DEFENDER's wheel at a HW Location whose window is still to come (D14.32): fire there first. */
export function hwWindowEntry(env: QueryEnv, hex: HexId, legal: Action[]): HwEntry | null {
  const loc = hwWindowsPending(env).find((l) => hexOfLoc(l) === hex);
  if (!loc) return null;
  const offer = legal.find((a) => a.type === 'hw.window' && a['loc'] === loc) ?? null;
  // A mandatory TPBF still to come elsewhere goes first (A8.312): the engine's reason says where.
  const why = offer ? null : plain(env, hwWindowIllegal(env, loc));
  const tpbf = why && /mandatory TPBF/.test(why) ? why : null;
  return {
    label: 'Fire at this Human Wave Location now',
    hint: offer
      ? `Turn to ${hexName(env, loc)} first; the Location you leave comes up again after it (ASLRB D14.32)`
      : tpbf ?? `${hexName(env, loc)} comes up in turn: a Location you have already left or come back to is not left again (ASLRB D14.32)`,
    action: offer,
    disabled: offer ? null : tpbf ?? `${hexName(env, loc)} comes up in turn (ASLRB D14.32)`,
  };
}

/**
 * The decision panel's title and text for the DEFENDER while a Human Wave is under way:
 * one Impulse at a time, every HW Unit doing one thing, then the DEFENDER may fire at each HW Location (A25.23, D14.31,
 * D14.32). Null when there is no Human Wave.
 */
export function hwPanel(env: QueryEnv, kind: string, viewer: SideId | null): { title: string; text: string | null } | null {
  const st = humanWaveState(env);
  if (!st || env.state.phase !== 'MPh') return null;
  if (kind === 'firstFire' && st.dff) return { title: `Human Wave Impulse ${st.impulse} over: Defensive First Fire?`, text: null };
  // The ATTACKER's own panel already heads its Human Wave with the Impulse.
  if (kind !== 'phase' || viewer === st.side) return null;
  return {
    title: `Human Wave — Impulse ${st.impulse}`,
    text: `Their Human Wave toward ${hexName(env, st.target)}: each HW Unit does one thing an Impulse. At each Impulse's end you may fire at the HW Units at each Location they stand in, one Location at a time (ASLRB A25.23, D14.32).`,
  };
}

/**
 * The HW Units the ATTACKER's read-only Human Wave panel lists, or null when it is not his to see: the panel is the
 * HW side's own (the DEFENDER has his window's text, `hwPanel`), and a unit eliminated during the Impulse (by the
 * Impulse-end TPBF, say) is no longer a HW Unit (A25.234), so it is not listed.
 */
export function hwPanelUnits(env: QueryEnv, owner: SideId | undefined): PieceId[] | null {
  const st = humanWaveState(env);
  if (!st || env.state.phase !== 'MPh' || owner !== st.side) return null;
  return st.units.filter((u) => env.state.pieces[u]?.loc.kind === 'hex');
}

/**
 * The callout the other seat (the ATTACKER, a spectator) sees as an Impulse-end window opens at `at`: the Human Wave
 * Impulse, not a move's end (D14.32). Null when no Human Wave Impulse is over.
 */
export function hwWindowCallout(env: QueryEnv, at: string): string | null {
  const st = humanWaveState(env);
  return st?.dff ? `Human Wave Impulse ${st.impulse} over · First Fire at ${at}` : null;
}

/** Status lines for a HW Unit's hover card, with their VASL markers (A25.23, A25.2321). */
export function hwCardLines(p: Piece): { label: string; marker?: string }[] {
  const out: { label: string; marker?: string }[] = [];
  if (isHwActive(p)) out.push({ label: 'Human Wave: 8 MF by Impulse, Morale +1, Lax; no pin, PAATC or Heat of Battle (ASLRB A25.23)', marker: 'HumanWave' });
  else if (p.tags['humanWave'] !== undefined) out.push({ label: 'Human Wave this Player Turn: Morale +1 unless broken, Lax (ASLRB A25.23)', marker: 'HumanWaveB' });
  if (p.tags['hwRange'] !== undefined) out.push({ label: 'Range counter: may not enter a hex farther from the HW Hex Grain (ASLRB A25.2321)', marker: 'Hexgrain' });
  return out;
}
