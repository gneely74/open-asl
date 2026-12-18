import type { GameState, LoggedEvent, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { isCz, UNKNOWN_DEF_ID, buildingHexes, OPP_EVENT, FORTIFIED_DRM, fortifiedState, STRAY_HIT_EVENT, type StrayHitEvent, SKY_NAME, chartLabel, entrenchmentAt, minefieldAt, rubbleAt, fortifiedKnownTo, defOf, hexOfLoc, levelOfLoc, entryAfterFireParams, entryGroupsParams, secretLengthParams, fortifiedParams, fortKindName, hexOf, shownCounter, type FortRecord, scatterParams, isVisibleTo, isWeaponDef, statics, weatherLabel, type CounterDef, type IftResult, type VariableReinforcementsEvent, type EntryOrderDrEvent, type EntryLossesEvent, entryOrderDrParams, entryOrderLabel, type ForceChartEvent, type ScatterState, type ScatterLanding, type EntryGroupsState, type Weather, NATION, PHASE_NAME, defLabel, hexName, hexNamer, humanize, nameIds, nationName, pieceLabel, sideNameOf, entryStretchParams, type LeaderReliefEvent, type OnceDrEvent, type OnceDrNmcEvent, type OnceDrRallyEvent, type LeaderPtcEvent, type RoutStep, sideNationalities } from '@asl/rules';
import type { SeenPiece } from './lastSeen';
import { oppDesignatedText } from './opportunityFire';
import { sprayText } from './sprayingFire';
import { strayHitText } from './overstacking';

// The naming helpers live in @asl/rules (labels.ts) so the server can name units too; re-exported for the many callers here.
export { NATION, PHASE_NAME, defLabel, hexName, hexNamer, humanize, nameIds, nationName, pieceLabel, sideNameOf };

/**
 * The side a phase belongs to, to name it by: the DEFENDER's in the Defensive Fire Phase (SK1 3.4: "the DEFENDER may
 * fire"; a card's "Russian Defensive Fire Phase" is the Russians' own), the ATTACKER's otherwise.
 */
export function phaseSide(phase: string, attacker: SideId, sides: readonly SideId[]): SideId {
  return phase === 'DFPh' ? (sides.find((s) => s !== attacker) ?? attacker) : attacker;
}

/** Ammunition names for the log (SK4 6.2). */
const AMMO_LABEL: Record<string, string> = { HE: 'HE', AP: 'AP', HEAT: 'HEAT', APCR: 'APCR', APDS: 'APDS', SMOKE: 'Smoke', WP: 'WP' };

const CLEAR_NAME: Record<string, string> = { wire: 'Wire', rubble: 'rubble', roadblock: 'roadblock', mines: 'minefield', setDc: 'Set DC' };
const CLEAR_RULE: Record<string, string> = { wire: 'B24.73', rubble: 'B24.71', roadblock: 'B24.76', mines: 'B24.74', setDc: 'B24.75' };
const resultText = (r: IftResult) =>
  r.kind === 'none' ? 'no effect' : r.kind === 'KIA' ? `${r.n}KIA` : r.kind === 'K' ? `K/${r.n}` : r.kind === 'MC' ? `${r.n}MC` : r.kind;

/** Why a SW did not keep its Rate of Fire (SK1 1.2.4, 3.2). */
const ROF_LOSS: Record<string, string> = {
  cowered: 'the attack cowered (original doubles, no leader directing) and its unit is marked',
  pinned: 'a pinned unit\'s SW cannot retain ROF',
  fpf: 'Final Protective Fire never retains ROF',
  afph: 'no Rate of Fire in the Advancing Fire Phase',
  final: 'it or its manning unit is marked Final Fire by Subsequent First Fire or FPF, so it may not fire again (SK4 1.2.4.1)',
  firstFired: 'it was marked First Fire, so its Final Fire is one more shot, without ROF (ASLRB A8.41)',
};

/** Why a SW did not keep its ROF, as the log and the dice toast say it (`sk1.fire.rof`'s `why`). */
export const rofLossText = (why: string): string => ROF_LOSS[why] ?? why;

/** Why a Gun did not keep its ROF (`sk2.ordnance.rof`'s `why`), as the log and the toast say it. */
const GUN_ROF_LOSS: Record<string, string> = { intensive: 'Intensive Fire never retains ROF', malfunction: 'the Gun malfunctioned', pinned: 'a pinned crew\'s Gun cannot retain ROF', afph: 'no Rate of Fire in the Advancing Fire Phase', area: 'fire on the Area Target Type uses up all of a Gun\'s ROF (it may still Intensive Fire)' };
export const gunRofLossText = (why: string): string => GUN_ROF_LOSS[why] ?? why;

export interface LogLine {
  seq: number;
  kind: 'phase' | 'fire' | 'check' | 'move' | 'info' | 'cc' | 'end';
  text: string;
  detail?: string;
  /** A shot's LOS, firing hexes to target, so the player can have it drawn on the map again. */
  /** `at`: the corner each firing hex traced to, firing at a stack in Bypass (full ASL, ASLRB A4.34). */
  /** `snap`: the hexside a Snap Shot was aimed at (full ASL, ASLRB A8.15). */
  /** `blocked`: the shot found no LOS (A6.11: declared, then checked). A shot without it had its LOS. */
  los?: { from: string[]; to: string; at?: Record<string, [string, string]>; snap?: [string, string]; blocked?: true };
  /** Set by `phaseSections` on the line that opens an entry (a shot, a check, a move), not its results. */
  opens?: boolean;
  /** On a `phase` line: the Player Turn and phase it opens, for the log's section headings. */
  phase?: { turn: number; side: string; name: string };
  /**
   * The counter nationality whose emblem marks the line: the unit it is about (the firer of a shot, the unit of a
   * result or check), else its side's. A concealed or hidden enemy is its side's, so a mixed force is not told apart.
   */
  nation?: string;
  /** The expanded entry's heading, on the line that opens it (who fired at what). Without it, the line's text. */
  title?: string;
  /** The line spelled out for the expanded entry, every modifier on its own. Without it, the text and detail. */
  rows?: LogRow[];
}

/** One labelled row of an expanded log entry: "DRM +1" with its modifiers ("+2 TEM (trench)", "-1 vs FT possessor"). */
export interface LogRow {
  k: string;
  v: string;
  mods?: string[];
  /** What it came to ("NMC", "broken", "HIT"). */
  out?: string;
}

/** One phase of the log: its heading (none for what came before the first phase) and its lines. */
export interface LogSection {
  head?: LogLine;
  lines: LogLine[];
}

/**
 * The log one section per phase, oldest first like the dice log, so each phase can be shown under its own heading.
 * An entry is a line and the indented lines after it (a shot, then its results and the checks it caused, which
 * `describeEvents` indents); its first line is marked `opens`.
 */
export function phaseSections(lines: LogLine[]): LogSection[] {
  const sections: { head?: LogLine; entries: LogLine[][] }[] = [{ entries: [] }];
  for (const l of lines) {
    const sec = sections[sections.length - 1]!;
    if (l.kind === 'phase') sections.push({ head: l, entries: [] });
    else if (l.text.startsWith(' ') && sec.entries.length) sec.entries[sec.entries.length - 1]!.push(l);
    else sec.entries.push([{ ...l, opens: true }]);
  }
  return sections
    .filter((sec) => sec.head || sec.entries.length)
    .map((sec) => ({ ...(sec.head ? { head: sec.head } : {}), lines: sec.entries.flat() }));
}

/**
 * A provisional reinforcement's entry dr ("enter on a dr < the current Turn number", or a chart of circled numbers):
 * the force, what it needed and whether it enters this Player Turn. The rules record only the roll, labelled
 * "<force>: entry dr (needs < 3)" or "(needs ≤ 2)".
 */
export function entryRoll(label: string, dr: number): { force: string; need: string; enters: boolean } | null {
  const m = /^(.*): entry dr \(needs (<|≤) (\d+)\)$/.exec(label);
  if (!m) return null;
  const n = Number(m[3]);
  return { force: m[1]!, need: `${m[2]} ${n}`, enters: m[2] === '<' ? dr < n : dr <= n };
}

/** The rules' own name for a Sniper attack's effects (A14.3), as a cause in a roll's label. */
const SNIPER_CAUSE = /^Sniper \(ASLRB ([^)]+)\)$/;

/** A wound's cause as the log and a roll's toast name it (A17.11): a Sniper attack with its rules, else the cause humanized. */
function woundCause(env: QueryEnv, cause: string): string {
  const sniper = SNIPER_CAUSE.exec(cause);
  return sniper ? `Sniper attack, A${sniper[1]!.replace(/^A/, '')}, A17.11` : humanize(env, cause);
}

/**
 * A roll as its toast names it: a wound's severity dr by its cause (A17.11, "Wound severity (Sniper attack, A14.3, A17.11)"),
 * a Sniper attack's other rolls by its rule, anything else with its pieces and hexes named for people.
 */
export function rollLabel(env: QueryEnv, label: string): string {
  const wound = /^(.+): wound severity$/.exec(label);
  if (wound) return `Wound severity (${woundCause(env, wound[1]!)})`;
  return humanize(env, label.replace(/^Sniper \(ASLRB ([^)]+)\)/, 'Sniper attack ($1)'));
}

/** What the log calls each kind of fire attack. */
const FIRE_MODE_NAME: Record<string, string> = {
  prep: 'Prep Fire',
  first: 'Defensive First Fire',
  subsequentFirst: 'Subsequent First Fire',
  fpf: 'FPF',
  final: 'Final Fire',
  advancing: 'Advancing Fire',
  bounding: 'Bounding Fire',
};

/** What the log calls each Heat of Battle result (ASLRB A15.1's table), and the rule of each. */
const HOB_RESULT: Record<string, string> = { hero: 'hero', harden: 'Battle Hardening', berserk: 'berserk', surrender: 'Surrender' };
const HOB_RULE: Record<string, string> = { hero: 'A15.21', harden: 'A15.3', berserk: 'A15.4', surrender: 'A15.5' };

/** The labels of a list of explain notes (`{ id, label? }`) as the events carry them. */
/**
 * A DR written out colored die first, as ASL reads it: "5+3=8" for white 3, colored 5. The log
 * draws every "c+w=t" as the two dice, so each two-dice roll is written this way.
 */
const drText = (dr: readonly number[]) => `${dr[1]}+${dr[0]}=${dr[0]! + dr[1]!}`;
/** The hexsides of the hex grid by `sideToward`'s numbering (0 south-east, clockwise), as the wind and falling rubble name them. */
const HEXSIDE_NAME = ['south-east', 'south', 'south-west', 'north-west', 'north', 'north-east'];
const noteLabels = (xs: unknown) => ((xs as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter((l): l is string => !!l);


/**
 * A morale check's or rally's outcome in words. A SMC is never Casualty Reduced: the casualty-reduction result wounds him
 * (SK1 3.2: Casualty Reduction "wounds a SMC"). A second wound shows nothing new on the board, its only penalty being
 * +1 on any later wound severity dr (SK1 3.2), so the log says "wounded" rather than "reduced".
 */
export function checkOutcomeText(env: QueryEnv, unit: string, outcome: string): string {
  if (outcome === 'stepReduced') return 'Step Reduced';
  const pc = env.state.pieces[unit];
  if (outcome === 'reduced' && pc && defOf(env, pc).kind === 'leader') return 'wounded';
  return outcome;
}
/**
 * What changed an attack's FP, for its toast: over a Fire Group's parts (`fpParts`) each modifier once with the number of
 * units it applied to, a "+n" one summed ("+3 Assault Fire (3 units)", SK1 3.5; ASLRB A7.36); else the event's own list.
 */
export function fpSummary(p: Record<string, unknown>): string[] {
  const parts = p['fpParts'] as { explain?: unknown }[] | undefined;
  if (!parts?.length) return noteLabels(p['fpExplain']);
  const count = new Map<string, number>();
  for (const part of parts) for (const l of new Set(noteLabels(part.explain))) count.set(l, (count.get(l) ?? 0) + 1);
  return [...count].map(([l, n]) => {
    if (n === 1) return l;
    const m = /^([+-])(\d+) (.+)$/.exec(l);
    return m ? `${m[1]}${Number(m[2]) * n} ${m[3]} (${n} units)` : `${l} (${n} units)`;
  });
}

/**
 * Turn engine events into human-readable log lines. `viewer` (a side, or null for a spectator)
 * never reads of a piece still hidden from them (SK2 HIP): such lines are left out.
 * `seen` (the seat's last-seen book, `LastSeenBook.pieces`) names an enemy unit the current view no longer shows as the
 * seat last saw it: a line tells what was seen when it happened, so a unit seen then (in the seat's own Location, A12.16,
 * A11.19) and out of sight now (routed beneath the top counter of a stack it may not inspect, concealed) keeps its name
 * in the lines before, as the units still in sight do. The book holds only what the seat's own views showed it.
 */
export function describeEvents(env: QueryEnv, events: LoggedEvent[], viewer: SideId | null = null, seen?: Readonly<Record<PieceId, SeenPiece>>): LogLine[] {
  // Hexes as players name them: with their board letter on a map of several boards.
  const hexLabel = hexNamer(env);
  const sniperLoc = (loc: string) => `${hexLabel(hexOfLoc(loc))}${levelOfLoc(loc) ? ` level ${levelOfLoc(loc)}` : ''}`;
  // A CC Location as players name it (its hex with the board letter, and its level).
  const ccLoc = sniperLoc;
  const sniperSide = (side: unknown) => statics(env).scenario.sides.find((x) => x.side === side)?.name ?? String(side);
  /** A Sniper target by its public token (ASLRB A14.2, A14.23): a unit, a "?" stack or one of its units by number, the enemy Sniper (named by its side). */
  const sniperTarget = (t: string, attacker?: unknown): string =>
    t === 'sniper' ? `the ${statics(env).scenario.sides.find((x) => attacker !== undefined && x.side !== attacker)?.name ?? 'enemy'} Sniper` : t === 'cz' ? 'the "?" stack' : t.startsWith('cz:') ? `concealed unit ${t.slice(3)}` : t.startsWith('u:') ? `unseen unit ${t.slice(2)}` : env.state.pieces[t] ? pieceLabel(env, env.state.pieces[t]!) : t;
  // "?" counters taken off as part of a Dummy removal the log tells as one line (asl.cz.dummyRemoved, its cause given).
  const dummyCovered = new Set<number>();
  // Full ASL: a MOL at an AFV with no other non-armored unit in its Location makes no IFT attack (ASLRB A22.612): its attack
  // line, which follows, tells only the To Kill DR. Target Location → the AFV.
  const molNoIft = new Map<string, string>();
  events.forEach((e, i) => {
    if (e.type !== 'piece.eliminated') return;
    const reason = (e.payload as { reason?: string }).reason;
    for (let j = i + 1; j < Math.min(events.length, i + 16); j++) {
      const f = events[j]!;
      if (f.type === 'asl.cz.dummyRemoved' && (f.payload as { reason?: string }).reason === reason) {
        dummyCovered.add(e.seq);
        break;
      }
      if (f.type !== 'piece.eliminated' && f.type !== 'asl.cz.state') break;
    }
  });
  /** A counter def by name ("4-4-7"), for the counters a showing or a Search reveals. */
  const dl = (def: string) => (statics(env).counters[def] ? defLabel(statics(env).counters[def]!) : def);
  // A Location for the log: its hex, and the level when above ground.
  const locText = (loc: string) => `${hexLabel(hexOfLoc(loc))}${levelOfLoc(loc) ? ` level ${levelOfLoc(loc)}` : ''}`;
  const out: LogLine[] = [];
  const hiddenFrom = (id: string) => {
    const pc = env.state.pieces[id];
    return !!pc && !isVisibleTo(env, pc, viewer);
  };
  // Units are named as they stood at each event. The state in hand is the one after the whole
  // batch, so the counter replacements in it (ELR, Casualty Reduction) are replayed backwards:
  // a line before a replacement names the old counter, a line after it the new one.
  const defAfter: Map<string, string>[] = new Array<Map<string, string>>(events.length);
  let cur = new Map<string, string>();
  for (let i = events.length - 1; i >= 0; i--) {
    defAfter[i] = cur;
    const e = events[i]!;
    if (e.type === 'piece.replaced') {
      const p = e.payload as { id: string; from?: string };
      if (p.from) cur = new Map(cur).set(p.id, p.from);
    }
    // Full ASL: a captured unit is exchanged for an Unarmed counter (ASLRB A20.5); before it, it was `from`.
    if (e.type === 'asl.prisoners.captured') {
      const p = e.payload as { unit: string; from: string };
      cur = new Map(cur).set(p.unit, p.from);
    }
  }
  // Full ASL: the units each CC attack captured, as the counters they were (ASLRB A20.22): the capture is applied before
  // the attack is logged.
  const ccCapturedFrom = new Map<number, Map<string, string>>();
  {
    let pend = new Map<string, string>();
    events.forEach((e, i) => {
      if (e.type === 'asl.prisoners.captured') pend.set((e.payload as { unit: string }).unit, (e.payload as { from: string }).from);
      if (e.type === 'turn.phaseStarted') pend = new Map();
      if (e.type === 'sk1.cc.attack') {
        if (pend.size) ccCapturedFrom.set(i, pend);
        pend = new Map();
      }
    });
  }
  /** A side's emblem nationality: its first (a side mixing counter sets fields several). */
  const sideNation = (side: string | undefined): string | undefined => {
    if (!side) return undefined;
    try {
      return sideNationalities(env, side)[0];
    } catch {
      return NATION[side] ? side : undefined;
    }
  };
  /** A piece's emblem nationality: its counter's, unless it is captured, or a concealed or hidden enemy (then its side's). */
  const pieceNation = (id: string): string | undefined => {
    const pc = env.state.pieces[id];
    if (!pc) return undefined;
    const nat = defOf(env, pc).nationality;
    const masked = hiddenFrom(id) || (pc.tags['concealed'] === true && pc.side !== viewer);
    let own: string[] = [];
    try {
      own = sideNationalities(env, pc.side);
    } catch {
      /* a side the scenario does not set up: its counters' own nationality */
    }
    return !masked && (own.includes(nat) || !own.length) ? nat : sideNation(pc.side);
  };
  /** The piece an event is about, by the payload keys the events name it with; else its side. */
  const ACTOR_KEYS = ['weapon', 'gun', 'unit', 'vehicle', 'afv', 'sw', 'squad', 'placer', 'holder', 'leader', 'observer', 'director', 'id'];
  const eventNation = (e: LoggedEvent): string | undefined => {
    const p = e.payload as Record<string, unknown>;
    const parts = (p['attack'] as { parts?: string[] } | undefined)?.parts;
    if (parts?.length) return pieceNation(parts[0]!);
    for (const k of ACTOR_KEYS) if (typeof p[k] === 'string' && env.state.pieces[p[k] as string]) return pieceNation(p[k] as string);
    for (const k of ['units', 'attackers']) {
      const xs = p[k];
      if (Array.isArray(xs) && typeof xs[0] === 'string' && env.state.pieces[xs[0]]) return pieceNation(xs[0]);
    }
    return typeof p['side'] === 'string' ? sideNation(p['side']) : undefined;
  };
  const counters = (env.statics as { counters: Record<string, CounterDef> }).counters;
  const asDef = (id: string, defId: string | undefined) => {
    const last = env.state.pieces[id] ? undefined : seen?.[id];
    const pc: Piece | undefined = env.state.pieces[id] ?? (last ? { id, defId: last.defId, side: last.side, loc: { kind: 'eliminated' }, tags: {} } : undefined);
    return pieceLabel(env, pc && defId ? { ...pc, defId } : pc);
  };
  let at = 0;
  const name = (id: string) => asDef(id, defAfter[at]?.get(id));
  /**
   * Whether the Random Selection `label` names was logged on its own line before event `k` (the `dice.rolled` case: its
   * candidates, their dr and the pick, ASLRB A.9), so a later line need not list the candidates again.
   */
  const selectionLogged = (k: number, label: string): boolean => {
    const re = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: random selection \\((.+)\\)$`);
    const ids = events.slice(0, k).flatMap((x) => (x.type === 'dice.rolled' ? (re.exec((x.payload as { label: string }).label)?.[1] ?? []) : []));
    return ids.length > 0 && !ids.some(hiddenFrom);
  };
  // Where a piece stands now (a held Gun or SW: where its holder stands), for recordings made before
  // the fire events named the hex fired from.
  const hexOfNow = (id: string): string | undefined => {
    const pc = env.state.pieces[id];
    return pc ? (hexOf(env.state, pc) ?? undefined) : undefined;
  };
  /** The IFT column an attack of `fp` uses before any shift (the highest column not above it). */
  const fpColumn = (fp: number): number => (env.statics as { tables: { iftColumns: number[] } }).tables.iftColumns.filter((c) => c <= fp).pop() ?? 0;
  /**
   * The column an attack was resolved on. A cowering one (original doubles, no leader directing) shifts one column left,
   * two when an Inexperienced MMC takes part, and a shift below the lowest column has no effect (SK1 3.2, 5.4): said so,
   * with the units that made it two. An event without `cowerShift` (recorded before it was carried) reads as it did.
   */
  const strengthText = (p: Record<string, unknown>): string => {
    const column = p['column'] as number | null;
    if (!p['cowered']) return `${column ?? '—'} column`;
    const from = fpColumn(p['fp'] as number);
    const shift = p['cowerShift'] as number | undefined;
    if (!shift) return `${from} column, cowers to the ${column ?? '—'} column`;
    const lowest = (env.statics as { tables: { iftColumns: number[] } }).tables.iftColumns[0];
    const why = ((p['inexperienced'] as string[] | undefined) ?? []).map((id) => {
      const q = env.state.pieces[id] ? (defOf(env, env.state.pieces[id]!) as { quality?: string }).quality : undefined;
      return `${name(id)}${q === 'C' ? ' Conscript' : q === 'G' ? ' Green, no Good Order leader with it' : ''}`;
    });
    const cower = `cowers ${shift === 1 ? 'one column' : shift === 2 ? 'two columns' : `${shift} columns`}${shift > 1 && why.length ? ` (Inexperienced: ${why.join(', ')})` : ''}`;
    return `${from} column, ${cower}${column === null ? `, below the ${lowest} column: no effect` : ` to the ${column} column`}`;
  };
  /**
   * The fortified building's +1 TEM is applied to every attack on it but told of only when it changes a result, until
   * the building is revealed (SSR; ASLRB B23.9): the event then leaves it out. The fortifying side knows its building is
   * fortified, so its own log says the +1 was there. Never another viewer's: `fortifiedKnownTo` holds for the fortifying
   * side's own screen, or once revealed (when the event carries the +1 itself). A FT ignores TEM (SK1 4.2).
   */
  const secretFortifiedNote = (p: Record<string, unknown>): string[] => {
    const st = fortifiedState(env);
    const a = p['attack'] as { target: string; parts: string[] };
    if (!st || viewer === null || viewer !== st.side || p['column'] === null || !fortifiedKnownTo(env, a.target, viewer)) return [];
    if (((p['explain'] as { id: string }[] | undefined) ?? []).some((x) => x.id === FORTIFIED_DRM)) return [];
    const ft = a.parts.some((id) => {
      const pc = env.state.pieces[id];
      return !!pc && (defOf(env, pc) as { type?: string }).type === 'FT';
    });
    return ft ? [] : ['+1 Fortified Building (kept secret: it changed no result)'];
  };
  // The LOS of a shot from one hex, for the map, when it was fired from somewhere else than the target.
  const losOf = (from: string | undefined, to: string): Pick<LogLine, 'los'> => (from && from !== to ? { los: { from: [from], to } } : {});
  // A DR an event records only as its total (a MC, a CC attack, the weather): the dice come from the
  // roll that made it, the nearest earlier two-dice roll with that total, preferring one whose label
  // names `mention` (the unit that checked). An Original DR reused (FPF, depletion) finds the roll it
  // came from the same way. No such roll in sight: the total alone.
  const dr2 = (total: unknown, mention?: string): string => {
    let any: number[] | undefined;
    for (let j = at - 1; j >= Math.max(0, at - 80); j--) {
      const f = events[j]!;
      if (f.type !== 'dice.rolled') continue;
      const q = f.payload as { label: string; dice: number[]; secret?: string };
      if (q.secret !== undefined && q.secret !== viewer) continue;
      if (q.dice.length !== 2 || q.dice[0]! + q.dice[1]! !== total) continue;
      if (!mention || q.label.includes(mention)) return drText(q.dice);
      any ??= q.dice;
    }
    return any ? drText(any) : String(total);
  };
  /** The rout step a unit's move at event `i` was, from the rout state event that closes it (a few events on at most). */
  const routStepAfter = (i: number, id: string): RoutStep | null => {
    for (let j = i + 1; j < Math.min(events.length, i + 40); j++) {
      const f = events[j]!;
      if (f.type === 'sk1.rout.state') {
        const step = (f.payload as { step?: RoutStep }).step;
        return step?.unit === id ? step : null;
      }
      if (f.type === 'piece.moved' && (f.payload as { id: string }).id === id) return null;
    }
    return null;
  };
  /**
   * What a Sniper attack did to the enemy Sniper counter (A14.31, A14.4), told just after the attack's result, its cause: the
   * rules record the counter's elimination or pin before the result line.
   */
  let afterSniperResult: LogLine[] = [];
  /** Whether the Sniper event after event `i` is an attack's result (the one that did what event `i` records). */
  const resultFollows = (i: number): boolean => {
    for (let j = i + 1; j < events.length; j++) {
      const t = events[j]!.type;
      if (t.startsWith('asl.sniper.')) return t === 'asl.sniper.result';
    }
    return false;
  };
  for (const [i, e] of events.entries()) {
    at = i;
    const p = e.payload as Record<string, unknown>;
    switch (e.type) {
      case 'turn.phaseStarted': {
        const side = phaseSide(p['phase'] as string, p['attacker'] as string, env.state.sides);
        out.push({
          seq: e.seq,
          kind: 'phase',
          text: `Turn ${p['turn']} — ${sideNameOf(env, side)} ${PHASE_NAME[p['phase'] as string] ?? p['phase']}`,
          phase: { turn: p['turn'] as number, side, name: PHASE_NAME[p['phase'] as string] ?? String(p['phase']) },
        });
        break;
      }
      case 'sk1.fire.attack': {
        const dr = p['dr'] as [number, number];
        // How the FP came about (½ Advancing Fire, +1 Assault Fire ...) and every DRM on the attack.
        // A Fire Group: unit by unit, so each modifier reads against the unit it applies to (an event recorded before
        // `fpParts` was carried lists the kinds of modifier, once each).
        const fpParts = p['fpParts'] as { piece: string; base: number; fp: number; explain?: unknown }[] | undefined;
        const fpMods = fpParts?.length
          ? fpParts.map((x) => {
              const why = noteLabels(x.explain);
              return `${name(x.piece)}: ${x.base} → ${x.fp} FP${why.length ? ` (${why.join(', ')})` : ''}`;
            })
          : noteLabels(p['fpExplain']);
        const fp = fpMods.join(fpParts?.length ? '; ' : ', ');
        const secretFort = secretFortifiedNote(p);
        const drm = [...noteLabels(p['explain']), ...secretFort].join(', ');
        // Concealed targets are attacked as Area Fire at a lower FP (SK4 8.3.2): their own figure, without naming them.
        const area = p['area'] as { targets: string[]; fp: number; column: number | null; fpExplain?: unknown } | undefined;
        // A SW MG beyond 16 hexes attacks unbroken Infantry as Area Fire (SK1/SK4 4.1; ASLRB A9.4).
        const mgLong = p['mgLong'] as { targets: string[]; fp: number; column: number | null; fpExplain?: unknown } | undefined;
        const areaText = `${area ? `; vs the concealed unit${area.targets.length === 1 ? '' : 's'}, Area Fire: ${area.fp} FP → ${area.column ?? 'no'} column` : ''}${mgLong ? `; vs Infantry beyond 16 hexes, Area Fire: ${mgLong.fp} FP → ${mgLong.column ?? 'no'} column` : ''}`;
        const areaFp = area ? noteLabels(area.fpExplain).join(', ') : '';
        const detail = [fp ? `FP: ${fp}` : '', areaFp ? `Area Fire FP: ${areaFp}` : '', drm ? `DRM: ${drm}` : ''].filter(Boolean).join(' · ');
        const a = p['attack'] as { target: string; parts: string[]; mode?: string; at?: Record<string, [string, string]>; snap?: [string, string]; spray?: string[] };
        // Full ASL Spraying Fire (ASLRB A9.5): each Location's attack names both; one DR for the two.
        const sprayed = sprayText(a.spray, hexLabel);
        // The hexes fired from: on the event since 2026-10-26, else where the firers (or whoever holds
        // them, for a Gun or SW) stand now.
        const from = (p['from'] as string[] | undefined) ?? [...new Set(a.parts.map(hexOfNow).filter((h): h is string => !!h))];
        const directors = ((a as { directors?: string[] }).directors ?? []).filter((d) => !hiddenFrom(d));
        const drmNotesOf = [...noteLabels(p['explain']), ...secretFort];
        const strength = strengthText(p);
        // Full ASL: a Thrown DC's two attacks (ASLRB A23.6): its thrower names it, and which Location it is.
        const thrown = (a as { dcThrown?: { thrower: string; loc: 'target' | 'thrower' } }).dcThrown;
        // Full ASL: a Set DC's detonation (ASLRB A23.71): 36 FP at -3, no TEM, in its own Location.
        const setDc = (a as { dcSet?: { detonator: string } }).dcSet;
        if (setDc) {
          const where = locText(a.target);
          out.push({
            seq: e.seq,
            kind: 'fire',
            title: `Set DC → ${where}`,
            rows: [
              { k: 'Strength', v: `${p['fp']} FP → ${strength}`, mods: fpMods },
              ...(area ? [{ k: 'Area Fire', v: `vs the concealed unit${area.targets.length === 1 ? '' : 's'}: ${area.fp} FP → ${area.column ?? 'no'} column`, mods: noteLabels(area.fpExplain) }] : []),
              { k: 'Roll', v: `DR ${drText(dr)}` },
              { k: 'DRM, all', v: `${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`, mods: drmNotesOf.length ? drmNotesOf : ['none'] },
            ],
            text: `Set DC detonates in ${where}: ${p['fp']} FP → ${strength}${areaText}, DR ${drText(dr)}, DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']} (no TEM; ASLRB A23.71)`,
            ...(detail ? { detail } : {}),
          });
          break;
        }
        if (thrown) {
          const where = thrown.loc === 'thrower' ? `the Thrower's Location ${hexLabel(a.target)}` : hexLabel(a.target);
          out.push({
            seq: e.seq,
            kind: 'fire',
            title: `${name(thrown.thrower)} → ${where} · Thrown DC`,
            rows: [
              { k: 'Strength', v: `${p['fp']} FP → ${strength}`, mods: fpMods },
              ...(area ? [{ k: 'Area Fire', v: `vs the concealed unit${area.targets.length === 1 ? '' : 's'}: ${area.fp} FP → ${area.column ?? 'no'} column`, mods: noteLabels(area.fpExplain) }] : []),
              { k: 'Roll', v: `DR ${drText(dr)}` },
              { k: 'DRM, all', v: `${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`, mods: drmNotesOf.length ? drmNotesOf : ['none'] },
            ],
            text: `Thrown DC (${name(thrown.thrower)}) on ${where}: ${p['fp']} FP → ${strength}${areaText}, DR ${drText(dr)}, DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`,
            ...(detail ? { detail } : {}),
            ...(thrown.loc === 'target' && from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target } } : {}),
          });
          break;
        }
        // Named only when the viewer may see both, as a director is.
        const pairOf = (a as { smcPair?: [string, string] }).smcPair;
        const pair = pairOf && !pairOf.some(hiddenFrom) ? pairOf : undefined;
        // Full ASL: the unit whose MOL is in the attack (ASLRB A22.611), a firer even when its own FP is not.
        const mol = (a as { mol?: string }).mol;
        const firers = [...a.parts, ...(mol && !a.parts.includes(mol) ? [mol] : [])];
        const alone = mol ? molNoIft.get(a.target) : undefined;
        if (alone !== undefined) {
          molNoIft.delete(a.target);
          out.push({
            seq: e.seq,
            kind: 'fire',
            title: `${firers.map(name).join(', ')} → ${hexLabel(a.target)} · ${FIRE_MODE_NAME[a.mode ?? ''] ?? 'Fire'} with a MOL`,
            rows: [
              { k: 'MOL', v: `${name(mol!)} throws it at ${name(alone)}` },
              { k: 'Roll', v: `DR ${drText(dr)}: the MOL To Kill DR` },
            ],
            text: `${FIRE_MODE_NAME[a.mode ?? ''] ?? 'Fire'} with a MOL at ${name(alone)} in ${hexLabel(a.target)}: DR ${drText(dr)}, the To Kill DR; no IFT attack, no other non-armored unit in its Location (ASLRB A22.612)`,
            ...(from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target } } : {}),
          });
          break;
        }
        out.push({
          seq: e.seq,
          kind: 'fire',
          title: `${firers.length ? firers.map(name).join(', ') : 'Residual FP'} → ${hexLabel(a.target)} · ${firers.length ? (FIRE_MODE_NAME[a.mode ?? ''] ?? 'Fire') : 'Residual FP'}${mol ? ' with a MOL' : ''}${a.snap ? ' (Snap Shot)' : ''}${a.spray ? ' (Spraying Fire)' : ''}`,
          rows: [
            ...(directors.length ? [{ k: 'Directed', v: directors.map(name).join(', ') }] : []),
            // Full ASL: a Gun's IFE fired by two SMC as a non-qualified MMC (ASLRB A21.13, C2.29).
            ...(pair ? [{ k: 'Fired by', v: `${name(pair[0])} and ${name(pair[1])} as a non-qualified MMC (ASLRB A21.13): B# -2, ROF one less` }] : []),
            ...(mol ? [{ k: 'MOL', v: `${name(mol)} throws it: +4 FP after all modification (ASLRB A22.611)` }] : []),
            { k: 'Strength', v: `${p['fp']} FP → ${strength}`, mods: fpMods },
            ...(area ? [{ k: 'Area Fire', v: `vs the concealed unit${area.targets.length === 1 ? '' : 's'}: ${area.fp} FP → ${area.column ?? 'no'} column`, mods: noteLabels(area.fpExplain) }] : []),
            ...(mgLong ? [{ k: 'Area Fire', v: `vs Infantry beyond 16 hexes (SK1 4.1; ASLRB A9.4): ${mgLong.fp} FP → ${mgLong.column ?? 'no'} column`, mods: noteLabels(mgLong.fpExplain) }] : []),
            { k: 'Roll', v: `DR ${drText(dr)}` },
            // The DRM every target shares; a target's own (its TEM, a FT it holds) is on its result.
            { k: 'DRM, all', v: `${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`, mods: drmNotesOf.length ? drmNotesOf : ['none'] },
          ],
          // A cowering attack (original doubles, no leader directing; SK1 3.2) is resolved columns lower: both shown.
          text: `${firers.length ? (FIRE_MODE_NAME[a.mode ?? ''] ?? 'Fire') : 'Residual FP'}${pair ? ` (${name(pair[0])} and ${name(pair[1])} as a non-qualified MMC, A21.13)` : ''}${mol ? ' with a MOL' : ''}${a.snap ? ` (Snap Shot at ${a.snap.map(hexLabel).join('-')})` : ''}${sprayed} on ${hexLabel(a.target)}: ${p['fp']} FP → ${strength}${areaText}, DR ${drText(dr)}, DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`,
          ...(detail ? { detail } : {}),
          ...(from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target, ...(a.at ? { at: a.at } : {}), ...(a.snap ? { snap: a.snap } : {}) } } : {}),
        });
        break;
      }
      case 'sk1.fire.noLos': {
        const a = p['attack'] as { target: string; parts: string[]; mode?: string; at?: Record<string, [string, string]>; snap?: [string, string]; spray?: string[] };
        const from = (p['from'] as string[]).map(hexLabel).join(', ');
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${FIRE_MODE_NAME[a.mode ?? ''] ?? 'Fire'}${a.snap ? ` (Snap Shot at ${a.snap.map(hexLabel).join('-')})` : ''}${sprayText(a.spray, hexLabel)} on ${hexLabel(a.target)} from ${from}: ${p['obstructed'] ? 'LOS obstructed: a FT cannot attack at Long Range through it (ASLRB A22.32)' : `no LOS (${(p['blockedBy'] as string[]).join('; ')})`} — ${a.parts.map(name).join(', ')} fired for nothing${p['dr'] ? ` (DR ${drText(p['dr'] as number[])} for breakdown and ROF${p['cowered'] ? ', cowers' : ''})` : ''}`,
          los: { from: p['from'] as string[], to: a.target, ...(a.at ? { at: a.at } : {}), ...(a.snap ? { snap: a.snap } : {}), blocked: true },
        });
        break;
      }
      case 'sk1.fire.noDr': {
        // Full ASL: an attack whose DR could yield no game result other than a SAN is resolved without one (ASLRB A14.1).
        const a = p['attack'] as { target: string; parts: string[]; mode?: string; at?: Record<string, [string, string]>; snap?: [string, string]; spray?: string[] };
        const kind = a.parts.length ? (FIRE_MODE_NAME[a.mode ?? ''] ?? 'Fire') : 'Residual FP';
        const from = (p['from'] as string[] | undefined) ?? [];
        const drm = p['drm'] as number;
        const mods = noteLabels(p['explain']);
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${kind}${a.snap ? ` (Snap Shot at ${a.snap.map(hexLabel).join('-')})` : ''}${sprayText(a.spray, hexLabel)} on ${hexLabel(a.target)}: ${p['fp']} FP → ${p['column'] ?? 'no'} column, DRM ${drm >= 0 ? '+' : ''}${drm}: no DR made, as even its best roll could have no result there (ASLRB A14.1)`,
          ...(mods.length ? { detail: `DRM: ${mods.join(', ')}` } : {}),
          ...(from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target, ...(a.at ? { at: a.at } : {}), ...(a.snap ? { snap: a.snap } : {}) } } : {}),
        });
        break;
      }
      case 'sk1.fire.result': {
        // A concealed unit the viewer cannot see is its "?" (what the attack did, not what it hit, SK4 8.3); a hidden one is not mentioned.
        if (hiddenFrom(p['unit'] as string)) {
          if (env.state.pieces[p['unit'] as string]?.tags['concealed'] === true) out.push({ seq: e.seq, kind: 'fire', text: `  ? (concealed): ${resultText(p['result'] as IftResult)} (final DR ${p['finalDr']})` });
          break;
        }
        // A unit's own modifier to the attack's DR (-1 vs a FT possessor) is why its final DR differs.
        const own = noteLabels(p['explain']).join(', ');
        if (p['critical']) {
          out.push({ seq: e.seq, kind: 'fire', text: `  ${name(p['unit'] as string)}: eliminated with its Gun (Critical Hit)` });
          break;
        }
        // A PTC rolls nothing for a unit already pinned or broken (SK1 3.2.2: it affects unbroken, unpinned units), so no
        // check line follows; say so, or the pins of an earlier attack read as this PTC's. A CE crew's check is the
        // vehicle's own (SK4 7.7).
        const checks = (x: (typeof events)[number]) =>
          (x.type === 'sk1.check' && (x.payload as { unit: string }).unit === p['unit']) || (x.type === 'sk3.vehicle.check' && (x.payload as { vehicle: string }).vehicle === p['unit']);
        // Only once the attack's results have all been shown and something followed them: a log revealed step by step must
        // not call the PTC "no effect" before its check event arrives.
        const after = events.slice(at + 1);
        const settled = after.some((x) => x.type !== 'sk1.fire.result' && x.type !== 'dice.rolled');
        const noCheck = (p['result'] as IftResult).kind === 'PTC' && settled && !after.some((x, k, rest) => checks(x) && !rest.slice(0, k).some((y) => y.type === 'sk1.fire.attack'));
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ${name(p['unit'] as string)}: ${resultText(p['result'] as IftResult)} (final DR ${p['finalDr']}${own ? `: ${own}` : ''})${noCheck ? ' — no effect: already pinned or broken (a PTC affects only unbroken, unpinned units)' : ''}`,
          rows: [{ k: 'Result', v: `${name(p['unit'] as string)}: final DR ${p['finalDr']}`, mods: noteLabels(p['explain']), out: noCheck ? 'no effect (already pinned or broken)' : resultText(p['result'] as IftResult) }],
        });
        break;
      }
      case 'sk1.fire.dm': {
        const units = (p['units'] as string[]).filter((u) => !hiddenFrom(u));
        if (units.length) out.push({ seq: e.seq, kind: 'fire', text: `  ${units.map(name).join(', ')}: placed under DM (the attack could inflict a NMC)` });
        break;
      }
      case 'sk1.fire.rof': {
        const colored = p['colored'] as number;
        for (const k of p['kept'] as { sw: string; rof: number }[]) {
          out.push({ seq: e.seq, kind: 'fire', text: `  ${name(k.sw)} keeps ROF (colored dr ${colored} ≤ ${k.rof}): it may fire again this phase` });
        }
        for (const l of p['lost'] as { sw: string; rof: number; why: string }[]) {
          out.push({ seq: e.seq, kind: 'fire', text: `  ${name(l.sw)} loses ROF: ${l.why === 'exceeded' ? `colored dr ${colored} > ${l.rof}` : rofLossText(l.why)}` });
        }
        break;
      }
      case 'hex.marker': {
        // A Residual FP counter (SK4 3.3.5, ASLRB A8.26): its size and, where the rules recorded it, how it was found.
        if (p['key'] !== 'residualFp' || !p['value']) break;
        const r = p['residual'] as { column: number; outside: number; bonus: number } | undefined;
        let why = '';
        if (r) {
          const cols = (env.statics as { tables: { iftColumns: number[] } }).tables.iftColumns;
          const half = cols.filter((c) => c <= Math.min(12, Math.floor(r.column / 2))).pop() ?? 0;
          const parts = [`half the ${r.column} column: ${half}`];
          if (r.outside) parts.push(`−${r.outside} column${r.outside === 1 ? '' : 's'} for +${r.outside} DRM from outside the hex`);
          if (r.bonus) parts.push(`+${r.bonus} column${r.bonus === 1 ? '' : 's'} (Air Burst)`);
          why = ` (${parts.join(', ')})`;
        }
        out.push({ seq: e.seq, kind: 'fire', text: `  Residual FP ${p['value']} left in ${hexLabel(p['hex'] as string)}${why}` });
        break;
      }
      case 'sk1.fire.rofDeclined':
        out.push({ seq: e.seq, kind: 'fire', text: `  ${name(p['sw'] as string)} gives up its ROF: ${p['residual']} Residual FP left in ${hexLabel(p['hex'] as string)}` });
        break;
      case 'sk1.check': {
        if (hiddenFrom(p['unit'] as string)) break;
        const leaderLoss = /^LL[MT]C$/.test(String(p['reason']));
        const notes = (p['explain'] as { id?: string; label?: string }[] | undefined) ?? [];
        const reversed = leaderLoss ? notes.find((n) => n.id === 'mc.mod')?.label?.match(/^\+\d+/)?.[0] : undefined;
        const modifier = reversed ? ` ${reversed} reversed leadership` : '';
        // What raised the Morale it rolled against (full ASL: a Commissar's +1, ASLRB A25.221).
        const raised = ((p['targetExplain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean);
        const vsText = `${p['target']}${raised.length ? ` (${raised.join(', ')})` : ''}`;
        out.push({
          seq: e.seq,
          kind: 'check',
          // An FPF NMC rolls nothing: it is the attack's Original DR, on the units that fired (SK1 3.3.1).
          text: `  ${p['reason'] === 'FPF' ? 'FPF NMC on firer' : leaderLoss ? p['reason'] : p['kind']} ${name(p['unit'] as string)}: ${p['reason'] === 'FPF' ? 'Original DR' : 'DR'} ${dr2(p['dr'], p['unit'] as string)}${modifier} → ${p['final']} vs ${vsText} — ${checkOutcomeText(env, p['unit'] as string, String(p['outcome']))}`,
          detail: [p['reason'] as string, ...((p['explain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean)].join(', '),
          rows: [
            {
              k: p['reason'] === 'FPF' ? 'FPF NMC' : String(p['kind']),
              v: `${name(p['unit'] as string)}${p['reason'] && p['reason'] !== 'FPF' ? ` (${p['reason']})` : ''}: ${p['reason'] === 'FPF' ? 'Original DR' : 'DR'} ${dr2(p['dr'], p['unit'] as string)}${modifier} → ${p['final']} vs ${vsText}`,
              mods: noteLabels(p['explain']),
              out: checkOutcomeText(env, p['unit'] as string, String(p['outcome'])),
            },
          ],
        });
        break;
      }
      case 'piece.moved': {
        // Support weapons changing hands or being dropped (units moving is covered by the move log).
        const pc = env.state.pieces[p['id'] as string];
        const loc = p['loc'] as { kind: string; by?: string; hex?: string };
        // A hex of a rout: its state event, after any Interdiction it drew, tells whether it was a Low Crawl and why
        // it was or was not open to Interdiction (SK1 3.6).
        const step = pc && !isWeaponDef(defOf(env, pc)) ? routStepAfter(i, pc.id) : null;
        if (step && !hiddenFrom(step.unit)) {
          const where = hexLabel(step.loc ?? step.to);
          const why =
            step.interdiction === 'checked'
              ? `Interdiction${step.by!.some(hiddenFrom) ? '' : ` by ${step.by!.map(name).join(', ')}`}`
              : step.interdiction === 'lowCrawl'
                ? 'no Interdiction (Low Crawl)'
                : step.interdiction === 'notOpen'
                  ? 'no Interdiction (not Open Ground)'
                  : step.interdiction === 'entrenched'
                    ? 'no Interdiction (beneath the entrenchment, ASLRB B27.41)'
                    : 'no Interdiction (no enemy able to interdict)';
          // Interdiction is decided along an unhindered LOS, already traced: clicking the line draws it as a shot's does.
          const interdictors = step.interdiction === 'checked' && step.byFrom?.length && !step.by!.some(hiddenFrom) ? [...new Set(step.byFrom)].filter((h) => h !== step.to) : [];
          out.push({ seq: e.seq, kind: 'info', text: `${step.lowCrawl ? 'Low Crawl' : 'Rout'}: ${name(step.unit)} to ${where} · ${why}`, ...(interdictors.length ? { los: { from: interdictors, to: step.to } } : {}) });
          // Full ASL: the destination re-figured on entering (ASLRB A10.51), naming the Known enemy unit that caused it.
          const rf = step.refigured;
          if (rf) {
            const by = rf.enemy && !hiddenFrom(rf.enemy) ? rf.enemy : null;
            const cause = by ? (rf.old === rf.from ? `: ${hexLabel(rf.from)} is ADJACENT to the ${name(by)}` : `: the ${name(by)} came into view`) : '';
            out.push({ seq: e.seq, kind: 'info', text: `  ↻ Destination re-figured from ${hexLabel(rf.from)}${cause} (ASLRB A10.51)` });
          }
          break;
        }
        if (pc && isWeaponDef(defOf(env, pc))) {
          const gun = defOf(env, pc).kind === 'gun';
          if (loc.kind === 'held' && loc.by) out.push({ seq: e.seq, kind: 'info', text: `  ⇄ ${name(pc.id)} now ${gun ? 'manned' : 'carried'} by ${name(loc.by)}` });
          else if (loc.kind === 'hex' && loc.hex) out.push({ seq: e.seq, kind: 'info', text: `  ⤓ ${name(pc.id)} left in ${hexLabel(loc.hex)}` });
        }
        break;
      }
      case 'piece.eliminated': {
        const pc = env.state.pieces[p['id'] as string];
        // A full ASL "?" counter coming off (A12.11): the stack's "?" or a Dummy, never a unit.
        if (pc && isCz(pc)) {
          if (dummyCovered.has(e.seq)) break;
          const czWhy: Record<string, string> = { lost: 'it went with the last unit beneath it', lone: 'a "?" may not stand alone (A12.1 footnote 18)', combined: 'two concealed stacks combined (A12.11)', detected: 'a Dummy found by Detection (A12.15)', moved: 'a Dummy moved in the open of a Good Order enemy (A12.11)', open: 'a Dummy in Open Ground in enemy LOS (A12.11)', attacked: 'a Dummy stack attacked (A12.14)', checks: 'a Dummy stack failed its Morale Level 7 check (A12.14)', shown: 'a Dummy stack could not show a real unit (A12.15)' };
          out.push({ seq: e.seq, kind: 'info', text: `  ? A "?" removed${pc.loc.kind === 'hex' ? '' : ''} (${czWhy[p['reason'] as string] ?? p['reason']})` });
          break;
        }
        // One pair of parentheses: a reason that cites its rule joins the citation ("(failed to rally under a Commissar, ASLRB A25.222)").
        const cites = /^(.*) \(([^()]*)\)$/.exec(String(p['reason']));
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${pc ? pieceLabel(env, pc) : p['id']} eliminated (${cites ? `${cites[1]}, ${cites[2]}` : p['reason']})` });
        break;
      }
      case 'piece.tagged': {
        // A weapon breaking down (SK1 1.2.4, SK4 7.8): the counter flips, or for a vehicular MG the
        // vehicle wears the marker, so the log says so. Guns have their own line (sk2.gun.malf).
        const tags = p['tags'] as Record<string, unknown>;
        // An Acquired Target counter coming off (SK4 6.10, 6.11; ASLRB C6.5) is said, with the cause when it was the
        // possessor firing its own FP, so the counter does not seem to vanish. A new acquisition in the same action
        // (a shot at another target) has its own line.
        if ('acq' in tags && tags['acq'] === null && !hiddenFrom(p['id'] as string)) {
          const id = p['id'] as string;
          const reacquired = events.slice(at + 1).some((x) => x.type === 'piece.tagged' && (x.payload as { id: string }).id === id && typeof (x.payload as { tags: Record<string, unknown> }).tags['acq'] === 'string');
          if (reacquired) break;
          const pc = env.state.pieces[id];
          const holder = pc?.loc.kind === 'held' ? pc.loc.by : undefined;
          const ownFp = !!holder && events.slice(0, at).some((x) => x.type === 'sk1.fire.attack' && ((x.payload as { attack: { parts: string[] } }).attack.parts.includes(holder) && !(x.payload as { attack: { parts: string[] } }).attack.parts.includes(id)));
          out.push({ seq: e.seq, kind: 'info', text: `  ◎ ${name(id)} loses its Acquired Target counter${ownFp ? ' (its possessor fired its own FP, SK4 6.10)' : ''}` });
          break;
        }
        if (tags['malf'] !== true) break;
        const pc = env.state.pieces[p['id'] as string];
        const d = pc && defOf(env, pc);
        if (!pc || !d || d.kind !== 'sw') break;
        const holder = pc.loc.kind === 'held' ? env.state.pieces[pc.loc.by] : undefined;
        const who = d.fixed && holder ? `${pieceLabel(env, holder)}'s ${d.type}` : name(pc.id);
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${who} malfunctions` });
        break;
      }
      case 'sk3.vehicle.repair': {
        const v = env.state.pieces[p['vehicle'] as string];
        const w = p['weapon'] as string;
        const wp = w !== 'ma' ? env.state.pieces[w] : undefined;
        const wd = wp ? defOf(env, wp) : undefined;
        const what = w === 'ma' ? 'MA' : wd && wd.kind === 'sw' ? wd.type : 'MG';
        const RESULT: Record<string, string> = { repaired: 'is repaired', disabled: `is disabled for good${w === 'ma' ? ' (Recalled)' : ''}`, none: 'stays malfunctioned' };
        out.push({ seq: e.seq, kind: 'info', text: `  ${p['result'] === 'repaired' ? '✔' : '✖'} ${v ? pieceLabel(env, v) : p['vehicle']}'s ${what} ${RESULT[p['result'] as string] ?? p['result']} (repair dr ${p['dr']})` });
        break;
      }
      case 'piece.replaced': {
        // An ELR replacement (and a Japanese Step Reduction) has its own line below, with the reason; losses before entry (SSR) are summed up above.
        if (p['reason'] === 'elr' || p['reason'] === 'ssr' || p['reason'] === 'deploy' || p['reason'] === 'step') break;
        const to = counters[p['defId'] as string];
        // Full ASL Battle Hardening (ASLRB A15.3): an exchange up, not a loss; its own line (`asl.hob.hardened`) says so.
        if (p['reason'] === 'bh') break;
        // Full ASL: an 8-0 or 8-1 made a Commissar at setup (ASLRB A25.22): an exchange, not a loss.
        if (p['reason'] === 'commissar-sub') {
          out.push({ seq: e.seq, kind: 'info', text: `  ★ ${asDef(p['id'] as string, p['from'] as string | undefined)} is made a ${to ? defLabel(to) : p['defId']} (A25.22)` });
          break;
        }
        // A Casualty Reduction says what caused it when a Commissar did (ASLRB A25.222): its `sk1.casualtyReduced` follows.
        const crWhy = p['reason'] === 'cr' ? (events.slice(i + 1, i + 3).find((f) => f.type === 'sk1.casualtyReduced' && (f.payload as { unit?: string }).unit === p['id'])?.payload as { reason?: string } | undefined)?.reason : undefined;
        if (crWhy && /Commissar/.test(crWhy)) {
          out.push({ seq: e.seq, kind: 'info', text: `  ↓ Failed to rally under the Commissar, Casualty Reduction (A25.222): ${asDef(p['id'] as string, p['from'] as string | undefined)} becomes ${to ? defLabel(to) : p['defId']}` });
          break;
        }
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ${p['reason'] === 'recombine' ? '↑' : '↓'} ${p['reason'] === 'cr' ? 'Casualty Reduction: ' : p['reason'] === 'commissar' ? 'Failed to rally under the Commissar (A25.222): ' : p['reason'] === 'rally' ? 'Failed to rally under a Japanese leader (SK4 8.1.7): ' : ''}${asDef(p['id'] as string, p['from'] as string | undefined)} becomes ${to ? defLabel(to) : p['defId']}`,
        });
        break;
      }
      case 'ssr.setup-deploy': {
        // A squad split into two half-squads at setup (SSR).
        const from = counters[p['from'] as string];
        const to = counters[p['to'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  ⇉ ${p['rule'] ? `${p['rule']}: ` : ''}${from ? defLabel(from) : p['from']} deployed as two ${to ? defLabel(to) : p['to']}` });
        break;
      }
      case 'sk1.elr': {
        const to = counters[p['to'] as string];
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ↓ ELR: ${asDef(p['unit'] as string, p['from'] as string)} becomes ${to ? defLabel(to) : p['to']} (failed by ${p['failedBy']}, ELR ${p['elr']})`,
        });
        break;
      }
      case 'sk1.leaderCreation': {
        const leader = p['leader'] as string | null;
        const made = leader && env.state.pieces[leader] ? pieceLabel(env, env.state.pieces[leader]) : null;
        out.push({ seq: e.seq, kind: 'info', text: `  ★ Leader Creation for ${name(p['unit'] as string)}: dr ${p['dr']} — ${made ? `${made} created` : p['why'] ? `no leader: ${p['why']}` : 'no leader'}` });
        break;
      }
      case 'sk1.fortified': {
        // The buildings themselves stay out of the log: the designation is secret (SSR), unless the card makes it open.
        const st = p['state'] as { side: string; buildings: string[]; locations?: string[] };
        const locLabel = (loc: string) => `${hexLabel(hexOfLoc(loc))}${levelOfLoc(loc) ? ` level ${levelOfLoc(loc)}` : ''}`;
        if (st.locations) {
          if (st.locations.length && fortifiedParams(env)?.open) out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, st.side)} fortified ${st.locations.map(locLabel).join(', ')} (SSR)` });
          else if (st.locations.length) out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, st.side)} secretly designated ${st.locations.length} Fortified Building Location${st.locations.length === 1 ? '' : 's'} (SSR)` });
          break;
        }
        if (st.buildings.length && fortifiedParams(env)?.open) {
          const named = st.buildings.map((b) => [...statics(env).map.hexes()].filter((h) => h.buildingId === b).map((h) => hexLabel(h.id)).join('/')).join(', ');
          out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, st.side)} fortified building ${named} (SSR)` });
        } else if (st.buildings.length) out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, st.side)} secretly designated ${st.buildings.length} fortified building${st.buildings.length === 1 ? '' : 's'} (SSR)` });
        break;
      }
      case 'asl.bypass.wireRefused': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const wire = (p['wire'] as string[]).map(hexLabel).join(', ');
        out.push({ seq: e.seq, kind: 'move', text: `  ▣ Wire in ${wire}: ${units} cannot bypass ${hexLabel(p['hex'] as string)} (ASLRB B26.44); nothing is spent and the move goes on` });
        break;
      }
      case 'asl.wire.vehicleRefused': {
        out.push({ seq: e.seq, kind: 'move', text: `  ▣ ${name(p['vehicle'] as string)} finds Wire in ${hexLabel(p['hex'] as string)}: nothing is spent, and entering it costs its Wire MP and a Bog Check (ASLRB B26.43)` });
        break;
      }
      case 'asl.ent.vehicleRefused': {
        const what = p['kind'] === 'ditch' ? 'an A-T Ditch: no vehicle may enter it (ASLRB B27.56)' : p['kind'] === 'foxhole' ? 'a foxhole: entering its hex costs an Armored Car 2 MP more (ASLRB B27.43)' : 'a trench: no wheeled vehicle or halftrack may enter its hex (ASLRB B27.55)';
        out.push({ seq: e.seq, kind: 'move', text: `  ▣ ${name(p['vehicle'] as string)} finds ${what} in ${hexLabel(p['hex'] as string)}; nothing is spent` });
        break;
      }
      case 'asl.fortified.refused': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const loc = p['loc'] as string;
        const where = `${hexLabel(hexOfLoc(loc))}${levelOfLoc(loc) ? ` level ${levelOfLoc(loc)}` : ''}`;
        out.push({
          seq: e.seq,
          kind: 'move',
          text:
            p['reason'] === 'gun'
              ? `  ▣ ${units} cannot push the Gun into ${where}: a Fortified Building Location (ASLRB B23.93); the MF are spent where they stand and the move is over`
              : `  ▣ ${where} is a Fortified Building Location held by an unpinned Good Order squad: ${units} ${p['phase'] === 'APh' ? 'stays put and loses its advance' : 'stops short, the MF spent where it stands, and its move is over'} (ASLRB B23.922)`,
        });
        break;
      }
      case 'asl.breach.declared':
        out.push({ seq: e.seq, kind: 'move', text: `  ✸ ${name(p['placer'] as string)} places a DC against the ${hexLabel(hexOfLoc(p['loc'] as string))}/${hexLabel(p['toward'] as string)} hexside to Breach it (1 MF, ASLRB B23.9221)` });
        break;
      case 'asl.breach.attempt': {
        const loc = p['loc'] as string;
        const side = `${hexLabel(hexOfLoc(loc))}/${hexLabel(p['toward'] as string)}`;
        const text = p['malfunctioned']
          ? `  ✸ Breach attempt on the ${side} hexside: the DC fails to detonate (DR ${dr2(p['dr'], 'Breach')})`
          : `  ✸ Breach attempt on the ${side} hexside: DR ${dr2(p['dr'], 'Breach')}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''} — ${p['result'] === 'none' ? 'no effect' : p['result']}: ${p['breached'] ? 'the hexside is Breached' : p['unfortified'] ? `no Breach: ${hexLabel(hexOfLoc(loc))} is not a Fortified Building Location, and the DC attacks only as Area Fire (ASLRB B23.9221)` : 'the wall holds'}`;
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'asl.breach.he':
      case 'asl.breach': {
        const b = (e.type === 'asl.breach.he' ? { loc: p['loc'], toward: p['toward'], by: 'he' } : p['breach']) as { loc: string; toward: string; by: string };
        // A HE KIA's Breach is told only where it Breached, and only to a viewer who knows the Location is fortified (B23.911).
        if (e.type === 'asl.breach.he' && (!p['breached'] || !fortifiedKnownTo(env, b.loc, viewer))) break;
        out.push({ seq: e.seq, kind: 'info', text: `  ⟋ Breach: the ${hexLabel(hexOfLoc(b.loc))}/${hexLabel(b.toward)} hexside${levelOfLoc(b.loc) ? ` at level ${levelOfLoc(b.loc)}` : ''} is open${b.by === 'he' ? ' (a HE KIA)' : ''}: Infantry may enter through it (ASLRB B23.9221)` });
        break;
      }
      // Full ASL Fire, rubble and wind (ASLRB B25, B24, B25.5, B25.63–B25.66).
      case 'asl.ec.set': {
        const ec = p['ec'] as { ec: string; drm: number; dr?: number; monthDrm?: number };
        const name = { snow: 'Snow', mud: 'Mud', wet: 'Wet', moist: 'Moist', moderate: 'Moderate', dry: 'Dry', veryDry: 'Very Dry' }[ec.ec] ?? ec.ec;
        out.push({ seq: e.seq, kind: 'info', text: `Environmental Conditions: ${name} (${ec.drm >= 0 ? '+' : ''}${ec.drm} DRM)${ec.dr !== undefined ? ` — dr ${ec.dr}${ec.monthDrm ? ` ${ec.monthDrm > 0 ? '+' : ''}${ec.monthDrm} for the month` : ''} (ASLRB B25.5)` : ' (scenario)'}` });
        break;
      }
      case 'asl.wind.set': {
        const w = p['wind'] as { force: string; dir?: number; gusts?: boolean };
        const force = { none: 'No Wind', breeze: 'Mild Breeze', heavy: 'Heavy Winds' }[w.force] ?? w.force;
        const dir = w.dir !== undefined ? ` toward the ${HEXSIDE_NAME[w.dir]} hexside` : '';
        const reason = p['reason'] as string;
        if (reason === 'gusts' || reason === 'gustsOver') break;
        out.push({ seq: e.seq, kind: 'info', text: `Wind: ${force}${dir}${reason === 'dr' ? ` (Wind Force dr ${p['dr']}${p['dirDr'] !== undefined ? `, direction dr ${p['dirDr']}` : ''}; ASLRB B25.63)` : reason === 'card' ? ' (scenario)' : reason === 'change' ? ` (Wind Change dr ${p['dr']}${p['dirDr'] !== undefined ? `, direction dr ${p['dirDr']}` : ''}; ASLRB B25.65)` : ''}` });
        break;
      }
      case 'asl.wind.changeDr': {
        const dr = p['dr'] as number[];
        const gusts = p['gusts'] as boolean;
        out.push({ seq: e.seq, kind: 'info', text: `Wind Change DR ${drText(dr)}: ${gusts ? `GUSTS this Player Turn${p['dir'] !== undefined ? ` toward the ${HEXSIDE_NAME[p['dir'] as number]} hexside` : ''} — every Blaze spreads downwind, one of them two hexes, Smoke disperses, a burning building may collapse (ASLRB B25.651, B25.66)` : p['change'] !== null ? 'the wind changes (ASLRB B25.65)' : 'no change'}` });
        break;
      }
      case 'asl.wind.smokeCleared':
        out.push({ seq: e.seq, kind: 'info', text: '  Heavy Winds: every Smoke counter is removed (ASLRB A24.6, B25.63)' });
        break;
      case 'asl.wind.smokeGusted':
        out.push({ seq: e.seq, kind: 'info', text: `  Gusts (${p['when']}): Dispersed Smoke removed, the rest flipped to Dispersed (ASLRB A24.62)` });
        break;
      case 'asl.entrench.attempt': {
        const ex = (p['explain'] as string[]).join(', ');
        const drm = p['drm'] as number;
        out.push({ seq: e.seq, kind: 'check', text: `  ⛏ ${name(p['unit'] as string)}${p['director'] ? ` (directed by ${name(p['director'] as string)})` : ''} tries to entrench in ${hexLabel(hexOfLoc(p['loc'] as string))}: DR ${drText(p['dr'] as number[])}${drm ? ` ${drm > 0 ? '+' : ''}${drm}` : ''}${ex ? ` (${ex})` : ''} ≤ 5? ${p['success'] ? `yes: a foxhole ${p['capacity']}S, beneath it` : `no${p['labor'] !== undefined ? `; Labor ${p['labor']} next time` : ''}`}; TI for the Player Turn (ASLRB B27.11, A4.8)` });
        break;
      }
      case 'asl.entrench.thMissed': {
        const units = (p['units'] as string[]).map(name).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `  ${units} beneath the entrenchment not hit: To Hit DR ${p['final']} +${p['extra']} entrenchment TEM > ${p['th']} (ASLRB C3.32, B27.3)` });
        break;
      }
      case 'asl.entrench.move': {
        // A move in or out of a hidden entrenchment is free and unseen (A12.33): told only to a viewer shown the counter.
        const ent = entrenchmentAt(env, p['hex'] as string);
        if (ent && !shownCounter(ent, viewer)) break;
        const units = (p['units'] as string[]).map(name).join(', ');
        const mf = p['mf'] as number;
        out.push({ seq: e.seq, kind: 'move', text: `  ${units} ${p['beneath'] ? 'go beneath' : 'climb out of'} the entrenchment in ${hexLabel(p['hex'] as string)}${p['phase'] === 'MPh' ? ` (${mf ? `${mf} MF` : 'no MF: hidden'})` : p['phase'] === 'RtPh' ? ` (+${mf} MF, no Interdiction there)` : ''} (ASLRB ${p['phase'] === 'RtPh' ? 'B27.41' : p['phase'] === 'APh' ? 'B27.44' : 'B27.4'})` });
        break;
      }
      case 'asl.wire.exit': {
        const rs = p['units'] as { unit: string; dr: number; mf: number; outcome: string }[];
        const where = hexLabel(p['hex'] as string);
        if (p['free']) {
          out.push({ seq: e.seq, kind: 'move', text: `  ${rs.map((r) => name(r.unit)).join(', ')} get beneath their hidden Wire in ${where} (no MF, no dr: ASLRB A12.33)` });
          break;
        }
        for (const r of rs)
          out.push({ seq: e.seq, kind: 'check', text: `  ⌇ ${name(r.unit)} Wire Exit dr in ${where}: ${r.dr}${r.outcome === 'beneath' ? `, beneath the Wire (${r.mf} ${p['phase'] === 'RtPh' ? 'rout ' : ''}MF)` : `, more than its ${r.mf} MF left: hung up on top for this ${p['phase']}`} (ASLRB ${p['phase'] === 'RtPh' ? 'B26.41' : 'B26.4'})` });
        break;
      }
      case 'asl.mines.attack': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const way = p['way'] === 'exit' ? 'leaving' : p['by'] === 'rout' ? 'routing in' : p['by'] === 'advance' ? 'advancing in' : 'on entry';
        const factors = p['factors'] as number | undefined;
        out.push({ seq: e.seq, kind: 'fire', text: `  ✹ Minefield in ${hexLabel(p['hex'] as string)}${factors ? ` (${factors} A-P factors)` : ''} attacks ${units} ${way}: DR ${drText(p['dr'] as number[])}, ${resultText(p['result'] as IftResult)} — no DRM (ASLRB B28.41, B28.3)` });
        break;
      }
      case 'asl.mines.vehicle': {
        const v = name(p['vehicle'] as string);
        const where = hexLabel(p['hex'] as string);
        const k = p['kind'] as string;
        const eff = p['effect'] as string;
        const text =
          k === 'ap'
            ? p['noDr']
              ? `  ✹ Minefield in ${where}: no DR vs ${v}: its A-P factors can make no KIA, no effect on an AFV (ASLRB B28.42, A14.1)`
              : `  ✹ Minefield in ${where}${p['factors'] ? ` (${p['factors']} A-P factors)` : ''} attacks ${v}: DR ${drText(p['dr'] as number[])}, ${eff === 'immobilized' ? 'a KIA: Immobilized' : 'no KIA: no effect on an AFV'} (ASLRB B28.42)`
            : k === 'atDr'
              ? `  ✹ A-T mine dr for ${v} in ${where}: ${(p['dr'] as number[])[0]}${eff === 'attack' ? ` ≤ ${p['factors']} A-T factors: an attack` : ': no attack'} (ASLRB B28.51)`
              : `  ✹ A-T mine attack on ${v}: DR ${drText(p['dr'] as number[])}${p['drm'] ? ` +${p['drm']} Aerial AF` : ''} on the 36+ column: ${eff === 'immobilized' ? 'Immobilized' : eff === 'burningWreck' ? 'a Burning Wreck' : 'eliminated'} (ASLRB B28.52)`;
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'asl.mines.clearEntry':
        out.push({ seq: e.seq, kind: 'move', text: `  🧹 ${(p['units'] as string[]).map(name).join(', ')} enter the minefield in ${hexLabel(p['hex'] as string)} with all their MF to clear it: no attack, a partial Trail Break, TI (ASLRB B24.74)` });
        break;
      case 'asl.mines.routEnded':
        out.push({ seq: e.seq, kind: 'move', text: `  ${name(p['unit'] as string)}, Reduced by the minefield, ends its rout there (ASLRB B28.413)` });
        break;
      case 'asl.mines.removal': {
        const rs = p['removals'] as { hex: string; units: string[] }[];
        for (const x of rs) out.push({ seq: e.seq, kind: 'move', text: `  ${x.units.map(name).join(', ')} spend 1 MF to remove the A-T mines in ${hexLabel(x.hex)}: gone at the end of the MPh unless pinned or broken (ASLRB B28.53)` });
        break;
      }
      case 'asl.boobyTrap': {
        const victims = (p['victims'] as string[]).map(name).join(', ');
        out.push({ seq: e.seq, kind: 'fire', text: `  ☠ Booby Trap (Level ${p['level']}): ${name(p['unit'] as string)}'s Original ${p['tc']} DR ${p['dr']} — Casualty Reduction to ${victims || 'nobody (no Personnel there)'} (ASLRB B28.9)` });
        break;
      }
      case 'asl.boobyTrap.ptc':
        out.push({ seq: e.seq, kind: 'check', text: `  ${name(p['unit'] as string)} takes the PTC for Booby Traps only: DR ${p['dr']} (ASLRB B28.9)` });
        break;
      case 'asl.pb.eliminated': {
        out.push({ seq: e.seq, kind: 'info', text: `  ✸ Pillbox in ${hexLabel(p['hex'] as string)} eliminated, with all its contents: ${String(p['reason'] ?? '')}` });
        break;
      }
      case 'asl.fort.removed': {
        const reason = String(p['reason'] ?? '');
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${p['kind'] === 'mines' ? (/Dummy/.test(reason) ? 'Dummy minefield' : 'minefield') : String(p['kind'])} in ${hexLabel(p['hex'] as string)} removed: ${reason}` });
        break;
      }
      case 'asl.clearance.declared': {
        const t = p['task'] as { kind: string; loc: string; units: string[]; director?: string };
        out.push({ seq: e.seq, kind: 'info', text: `  🧹 ${t.units.map(name).join(', ')}${t.director ? ` (directed by ${name(t.director)})` : ''} ${p['joined'] ? 'join the work on' : 'start clearing'} the ${CLEAR_NAME[t.kind] ?? t.kind} in ${t.kind === 'setDc' ? locText(t.loc) : hexLabel(hexOfLoc(t.loc))}: TI, DR at the end of the CCPh${t.kind === 'roadblock' || t.kind === 'rubble' ? ', Hazardous Movement' : ''} (ASLRB ${CLEAR_RULE[t.kind] ?? ''})` });
        break;
      }
      case 'asl.clearance.dr': {
        const t = p['task'] as { kind: string; loc: string };
        const what = `the ${CLEAR_NAME[t.kind] ?? t.kind} in ${hexLabel(hexOfLoc(t.loc))}`;
        if (p['abandoned']) {
          out.push({ seq: e.seq, kind: 'info', text: `  🧹 no Clearance DR for ${what}: no MMC still at it (ASLRB B24.7)` });
          break;
        }
        const drm = p['drm'] as number;
        const ex = ((p['explain'] as string[] | undefined) ?? []).join(', ');
        out.push({ seq: e.seq, kind: 'check', text: `  🧹 Clearance DR for ${what}: ${drText(p['dr'] as number[])}${drm ? ` ${drm > 0 ? '+' : ''}${drm}` : ''}${ex ? ` (${ex})` : ''} ≤ 2? ${p['success'] ? (t.kind === 'rubble' || t.kind === 'mines' ? 'yes: a Trail Break' : 'yes: removed') : `no${p['labor'] !== undefined ? `; Labor ${p['labor']}` : ''}`}${p['casualty'] ? '; an Original 12: Casualty Reduction to the clearers' : ''} (ASLRB ${CLEAR_RULE[t.kind] ?? ''}, B24.8)` });
        break;
      }
      case 'asl.tb': {
        const tbs = p['tbs'] as [number, number][];
        const mined = !!minefieldAt(env, p['hex'] as string) || !rubbleAt(env, p['hex'] as string);
        out.push({
          seq: e.seq,
          kind: 'info',
          text: p['cleared']
            ? `  🧹 every hexside of ${hexLabel(p['hex'] as string)} is crossed by a Trail Break: the rubble and the TB are removed (ASLRB B24.71)`
            : mined
              ? tbs.length
                ? `  🧹 a Trail Break through the minefield in ${hexLabel(p['hex'] as string)}: entry across its hexsides at twice the MF/MP free of attack, out across them free (ASLRB B28.61)`
                : `  the Trail Breaks in ${hexLabel(p['hex'] as string)} are gone (ASLRB B24.74, B13.4211)`
              : tbs.length
                ? `  🧹 a Trail Break through the rubble in ${hexLabel(p['hex'] as string)}: entry across its hexsides at the pre-rubble cost (ASLRB B24.71)`
                : `  the Trail Breaks in ${hexLabel(p['hex'] as string)} are gone under falling rubble (ASLRB B24.121)`,
        });
        break;
      }
      case 'asl.roadblock.he': {
        const where = `${hexLabel(p['a'] as string)}–${hexLabel(p['b'] as string)}`;
        const th = p['indirect'] ? 'the hit' : `To Hit vs the roadblock: Final ${p['final']} vs ${p['th']}`;
        out.push({ seq: e.seq, kind: 'check', text: `  ▥ roadblock ${where}: ${th}${!p['hit'] ? ', missed' : p['noDr'] ? `, no IFT DR: no KIA possible on the ${p['column']} column (ASLRB A14.1)` : `, IFT DR ${p['dr']}${p['indirect'] ? ' +2' : ''}: ${p['kia'] ? 'KIA, removed' : 'no KIA'}`} (ASLRB B29.5)` });
        break;
      }
      case 'asl.wire.drop':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} leaves ${(p['sw'] as string[]).map(name).join(', ')} on top of the Wire to get beneath it (ASLRB B26.4)` });
        break;
      case 'asl.fort.grown':
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ the foxhole grows to ${p['capacity']}S (ASLRB B27.12)` });
        break;
      case 'asl.fire.ntc':
        out.push({ seq: e.seq, kind: 'check', text: `  ${name(p['unit'] as string)} Kindling NTC: DR ${drText(p['dr'] as number[])} vs ${p['target']}: ${p['passed'] ? 'passed' : 'failed, no attempt'} (ASLRB B25.11)` });
        break;
      case 'asl.fire.kindle': {
        const ex = (p['explain'] as string[]).join(', ');
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${name(p['unit'] as string)}${p['director'] ? ` (directed by ${name(p['director'] as string)})` : ''} tries to Kindle ${hexLabel(hexOfLoc(p['loc'] as string))}: DR ${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''} vs Kindle # ${p['needed']}: ${p['flame'] ? 'a Flame' : 'no fire'}` });
        break;
      }
      case 'asl.fire.attackFlame': {
        const ex = (p['explain'] as string[]).join(', ');
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${String(p['source']).toUpperCase()} fire in ${hexLabel(hexOfLoc(p['loc'] as string))}: Flame DR ${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''} vs Kindle # ${p['needed']}: ${p['flame'] ? 'a Flame' : 'no fire'} (ASLRB B25.12, B25.13)` });
        break;
      }
      case 'asl.fire.flame': {
        const src = p['source'] as string;
        const from = p['from'] as string | undefined;
        if (src === 'spread' || src === 'gust' || src === 'heavy' || src === 'kindle' || src === 'ft' || src === 'he' || src === 'dc' || src === 'mol') break;
        out.push({ seq: e.seq, kind: 'info', text: `  🔥 A Flame in ${locText(p['loc'] as string)}${from ? ` from ${locText(from)}` : ''}${src === 'ssr' ? ' (scenario)' : ''}` });
        break;
      }
      case 'asl.fire.blaze':
        out.push({ seq: e.seq, kind: 'info', text: `  🔥 BLAZE in ${locText(p['loc'] as string)}${p['source'] === 'rubble' ? ': burning rubble' : p['source'] === 'ssr' ? ' (scenario)' : ''} — no entry; its units must leave by the end of the next RtPh; +3 smoke (ASLRB B25.2, B25.4)` });
        break;
      case 'asl.fire.drift':
        out.push({ seq: e.seq, kind: 'info', text: `  💨 Smoke drifts downwind from the Blaze in ${locText(p['source'] as string)}: Dispersed Smoke (+2) in ${(p['hexes'] as string[]).map((h) => hexLabel(h)).join(', ')} (ASLRB A24.61)` });
        break;
      case 'asl.fire.flameGone': {
        const why = p['reason'] as string;
        out.push({ seq: e.seq, kind: 'info', text: `  The Flame in ${locText(p['loc'] as string)} ${why === 'extinguished' ? 'is put out' : why === 'rubble' ? 'is smothered by the rubble' : 'goes out'}` });
        break;
      }
      case 'asl.fire.blazeCheck': {
        const o = p['outcome'] as string;
        const ex = (p['explain'] as string[]).join(', ');
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 Blaze DR for the Flame in ${locText(p['loc'] as string)}: ${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''} vs Spread # ${p['needed']}: ${o === 'blaze' ? 'a Blaze' : o === 'out' ? 'the Flame goes out' : 'still a Flame'} (ASLRB B25.151)` });
        break;
      }
      case 'asl.fire.spread': {
        const from = locText(p['from'] as string);
        const to = locText(p['to'] as string);
        if (p['auto']) {
          out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${p['auto'] === 'gust' ? `Gusts: the Blaze in ${from} spreads${p['far'] ? ' two hexes' : ''} downwind` : `Heavy Winds: the Blaze in ${from} spreads downwind`} to ${to}: a Flame (ASLRB ${p['auto'] === 'gust' ? 'B25.651' : 'B25.63'})` });
          break;
        }
        const ex = ((p['explain'] as string[] | undefined) ?? []).join(', ');
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 Spreading Fire from ${from} to ${to}: DR ${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''} vs Spread # ${p['needed']}: ${p['flame'] ? 'a Flame' : 'no spread'} (ASLRB B25.6)` });
        break;
      }
      case 'asl.fire.gustSelect':
        out.push({ seq: e.seq, kind: 'info', text: `  Gusts: Random Selection among ${(p['candidates'] as string[]).map((l) => hexLabel(hexOfLoc(l))).join(', ')}: ${(p['chosen'] as string[]).map((l) => hexLabel(hexOfLoc(l))).join(', ')} spread${(p['chosen'] as string[]).length === 1 ? 's' : ''} two hexes (ASLRB B25.651)` });
        break;
      case 'asl.fire.eliminated':
        out.push({ seq: e.seq, kind: 'info', text: `  ☠ ${(p['units'] as string[]).map(name).join(', ')} eliminated in the Blaze in ${locText(p['loc'] as string)} (ASLRB B25.4)` });
        break;
      case 'asl.fire.escape': {
        const c = p['choice'] as string;
        out.push({ seq: e.seq, kind: 'move', text: `  ${name(p['unit'] as string)} ${c === 'break' ? 'breaks voluntarily to rout out of the Blaze' : c === 'move' ? `moves out of the Blaze to ${hexLabel(hexOfLoc(p['to'] as string))}${p['interdicted'] ? ', subject to Interdiction' : ''}` : 'stays in the Blaze'} (ASLRB B25.4)` });
        break;
      }
      case 'asl.fire.extinguish': {
        const o = p['outcome'] as string;
        const ex = (p['explain'] as string[]).join(', ');
        const who = [...(p['units'] as string[]), ...(p['director'] ? [p['director'] as string] : [])].map(name).join(', ');
        out.push({ seq: e.seq, kind: 'check', text: `  🧯 ${who} fight the Flame in ${locText(p['loc'] as string)} (TI): Clearance DR ${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''}: ${o === 'extinguished' ? 'the Flame is out' : o === 'hampered' ? 'Hampered: no Blaze this Player Turn' : `no effect${p['labor'] !== undefined ? `; Labor ${p['labor']} next time` : ''}`} (ASLRB B24.72)` });
        break;
      }
      case 'asl.rubble.check':
        out.push({ seq: e.seq, kind: 'fire', text: `  ▦ Rubble dr for ${locText(p['loc'] as string)}: ${p['dr']}${(p['drm'] as number) ? ` +${p['drm']} stone` : ''} vs the ${p['kia']}KIA: ${p['rubbled'] ? 'the building collapses' : 'it stands'} (ASLRB B24.11)` });
        break;
      case 'asl.rubble.whole':
        out.push({ seq: e.seq, kind: 'fire', text: `  ▦ Whole-hex collapse dr for ${hexLabel(p['hex'] as string)}: ${p['dr']}${(p['drm'] as number) ? ` +${p['drm']}` : ''}: ${p['rubbled'] ? 'the whole hex comes down' : 'the lower levels stand'} (ASLRB B24.11)` });
        break;
      case 'asl.rubble': {
        const by = p['by'] as string;
        out.push({ seq: e.seq, kind: 'info', text: `  ▦ ${hexLabel(p['hex'] as string)}${(p['from'] as number) ? ` from level ${p['from']} up` : ''} is ${p['kind']} rubble${p['burning'] ? ', burning' : ''}${by === 'collapse' ? ' (the burning building collapsed, ASLRB B25.66)' : by === 'falling' ? ' (falling rubble, ASLRB B24.121)' : by === 'ssr' ? ' (scenario)' : ' (ASLRB B24.11)'}` });
        break;
      }
      case 'asl.rubble.falling': {
        const dr = p['dr'] as number[];
        out.push({ seq: e.seq, kind: 'fire', text: `  ▦ Falling rubble DR from ${hexLabel(p['hex'] as string)}: colored ${dr[1]}${(p['drm'] as number) ? ` +${p['drm']}` : ''}, white ${dr[0]}: ${p['falls'] ? `it falls across the ${HEXSIDE_NAME[p['hexside'] as number]} hexside${p['to'] ? ` into ${hexLabel(p['to'] as string)}` : ' off the map'}` : 'it stays'} (ASLRB B24.12)` });
        break;
      }
      case 'asl.rubble.eliminated':
        out.push({ seq: e.seq, kind: 'info', text: `  ☠ ${[...(p['units'] as string[]), ...(p['weapons'] as string[])].map(name).join(', ')} ${p['falling'] ? 'crushed by the falling rubble' : 'buried in the rubble'} of ${hexLabel(p['hex'] as string)} (ASLRB B24.11, B24.121)` });
        break;
      case 'asl.rubble.collapse':
        out.push({ seq: e.seq, kind: 'info', text: `  ▦ Collapse: ${(p['chosen'] as string[]).map(locText).join(', ')} (Random Selection among ${(p['candidates'] as string[]).map(locText).join(', ')}) (ASLRB B25.66)` });
        break;
      case 'ssr.variableReinforcements': {
        // The reinforcement dr: what it was for, what it rolled and what it brought.
        const v = p as unknown as VariableReinforcementsEvent;
        const d = counters[v.def];
        const what = d ? defLabel(d) : v.def;
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `${v.rule}: ${sideNameOf(env, v.side)} reinforcement dr ${v.dr} → ${v.count}× ${what} enter this turn`,
          detail: `Chart for Turn ${v.turn}: ${chartLabel(v.table)}`,
        });
        break;
      }
      case 'ssr.entryOrderDr': {
        // The order-of-entry dr (SSR): the turn it gives each group.
        const v = p as unknown as EntryOrderDrEvent;
        const forces = statics(env).scenario.forces;
        const turns = Object.entries(v.turns)
          .map(([f, t]) => `${forces.find((x) => x.id === f)?.group ?? f} enters on Turn ${t}`)
          .join('; ');
        const params = entryOrderDrParams(env);
        out.push({ seq: e.seq, kind: 'info', text: `${v.rule}: ${sideNameOf(env, v.side)} order of entry dr ${v.dr} → ${turns}`, ...(params ? { detail: entryOrderLabel(env, params) } : {}) });
        break;
      }
      case 'ssr.entryLosses': {
        // Losses before entry (SSR): the dr and the counters it replaced.
        const v = p as unknown as EntryLossesEvent;
        const group = statics(env).scenario.forces.find((x) => x.id === v.force)?.group ?? v.force;
        const from = counters[v.from] ? defLabel(counters[v.from]!) : v.from;
        const to = counters[v.to] ? defLabel(counters[v.to]!) : v.to;
        out.push({ seq: e.seq, kind: 'info', text: `${v.rule}: ${group} losses dr ${v.dr} → ${v.count}× ${from} become${v.count === 1 ? 's' : ''} ${to}` });
        break;
      }
      case 'ssr.forceChart': {
        // The order-of-battle roll: what it was, what it brought, and the VP it sets.
        const v = p as unknown as ForceChartEvent;
        const got = Object.entries(v.counts)
          .map(([def, n]) => `${n}× ${counters[def] ? defLabel(counters[def]!) : def}`)
          .join(', ');
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `${v.rule}: ${sideNameOf(env, v.side)} ${v.chart} dr ${v.dr} → ${got}${v.vp !== null ? `; ${v.vp} VP to win` : ''}`,
        });
        break;
      }
      case 'ssr.scatter': {
        // The plan (SSR 1): the first group's rendezvous hex is open, the later groups' secret until they land.
        const st = p['state'] as ScatterState;
        const sp = scatterParams(env);
        if (st.rolled.length || !sp) break;
        const open = sp.groups.map((g, gi) => (g.later ? `${g.label} secretly` : `${g.label} at ${hexLabel(st.rendezvous[gi]!)}`)).join('; ');
        const stacks = st.groups.map((g, gi) => `${sp.groups[gi]!.label} ${g.length} stack${g.length === 1 ? '' : 's'}`).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `${sp.rule ?? 'SSR'}: ${sideNameOf(env, st.side)} rendezvous hexes picked: ${open} (${stacks})` });
        break;
      }
      case 'ssr.scatter.landed': {
        const l = p as unknown as ScatterLanding;
        const DIR = ['north', 'northeast', 'southeast', 'south', 'southwest', 'northwest'];
        const who = l.stack.map((id) => name(id)).join(', ');
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `${l.rule}: ${l.label} stack (${who}) — colored ${l.dice[1]} (${DIR[l.direction - 1]}), white ${l.dice[0]} → ${hexLabel(l.to)}${l.offMap ? ' (off the map: on the nearest edge hex, pinned and CX)' : ''}`,
        });
        break;
      }
      case 'ssr.length.recorded': {
        // Secret (S36 SSR 1): the choosing side reads its own choice; everyone else only that it was made.
        const lp = secretLengthParams(env);
        const opt = lp?.options[p['option'] as number];
        out.push({ seq: e.seq, kind: 'info', text: viewer === p['side'] && opt ? `${lp?.rule ?? 'SSR'}: ${sideNameOf(env, p['side'] as string)} game length (secret): ${opt.label} turns` : `${lp?.rule ?? 'SSR'}: ${sideNameOf(env, p['side'] as string)} secretly recorded the game length` });
        break;
      }
      case 'ssr.entryStretch': {
        const sp = entryStretchParams(env);
        const opt = sp?.options[p['option'] as number];
        // A force the card gives no name (S68's "Enter on Turn 3 ...") is the side's reinforcements.
        const forces = statics(env).scenario.forces.filter((f) => !!f.id && !!sp?.forces.includes(f.id)).map((f) => f.group ?? 'the reinforcements');
        const span = (opt?.hexes.length ?? 0) > 1 ? ` (${hexLabel(opt!.hexes[0]!)}–${hexLabel(opt!.hexes[opt!.hexes.length - 1]!)})` : '';
        out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, p['side'] as string)} entry ${span ? 'stretch' : 'hex'}: ${forces.join(', ')} enter ${p['label']}${span}` });
        break;
      }
      case 'ssr.length.revealed': {
        const lp = secretLengthParams(env);
        const opt = lp?.options[p['option'] as number];
        const removed = (p['removed'] as string[]).map((id) => name(id));
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `${lp?.rule ?? 'SSR'}: the game is ${opt?.label ?? '?'} turns long — boards in play: ${opt?.boards ?? '?'}${removed.length ? ` · removed from the ${sideNameOf(env, p['side'] as string)} OB: ${removed.join(', ')}` : ''}`,
        });
        break;
      }
      case 'ssr.reinforcementTable': {
        const units = (p['units'] as { def: string; count: number }[]).map((u) => `${u.count > 1 ? `${u.count} × ` : ''}${statics(env).counters[u.def] ? defLabel(statics(env).counters[u.def]!) : u.def}`);
        out.push({ seq: e.seq, kind: 'info', text: `${p['rule']}: ${sideNameOf(env, p['side'] as string)} Reinforcement Table dr ${p['dr']} → ${units.join(', ') || 'nothing'}` });
        break;
      }
      case 'ssr.entryGroups': {
        // Secret (SSR 2): the choosing side reads its own picks online; everyone else only that they were made.
        const st = p['state'] as EntryGroupsState;
        const ep = entryGroupsParams(env);
        if (viewer === st.side) {
          const forces = statics(env).scenario.forces;
          const picks = st.picks.map((x) => `${forces.find((f) => f.id === x.force)?.group?.replace(/^.*: /, '') ?? x.force} on Turn ${x.turn} at ${hexLabel(x.hex)}`).join('; ');
          out.push({ seq: e.seq, kind: 'info', text: `${ep?.rule ?? 'SSR'}: ${sideNameOf(env, st.side)} entry groups (secret): ${picks}` });
        } else out.push({ seq: e.seq, kind: 'info', text: `${ep?.rule ?? 'SSR'}: ${sideNameOf(env, st.side)} secretly picked their entry groups, turns and hexes` });
        break;
      }
      case 'ssr.leaderPtc': {
        const v = p as unknown as LeaderPtcEvent;
        out.push({ seq: e.seq, kind: 'check', text: `${v.rule}: 1PTC ${name(v.unit)}: DR ${drText(v.dr)} ${v.drm >= 0 ? '+' : ''}${v.drm} → ${v.final} vs ${v.morale} — ${v.pinned ? 'pinned for this Player Turn' : 'passed'}` });
        break;
      }
      // Full ASL Cowering and Encirclement (ASLRB A7.9, A7.7, A7.72).
      // Full ASL Morale (ASLRB A10.41, A19.12, A19.13, A19.131).
      case 'sk1.rout.state': {
        // Full ASL: a destination designated (ASLRB A10.51).
        const des = p['designated'] as { unit: string; to: string } | undefined;
        if (des && !hiddenFrom(des.unit)) out.push({ seq: e.seq, kind: 'info', text: `Rout: ${name(des.unit)} designates ${hexLabel(des.to)} as its destination (ASLRB A10.51)` });
        // Full ASL: an enemy unit made Known as the rout ended stands ADJACENT to it (Q&A to A10.5 & A12.3).
        const again = p['reopened'] as { unit: string; loc: string } | undefined;
        if (again) out.push({ seq: e.seq, kind: 'info', text: `Rout: ${name(again.unit)} may not end its rout in ${hexLabel(again.loc)} beside an enemy unit made Known there: it must rout on with the MF it has left (ASLRB A10.533, A12.32, A10.51)` });
        break;
      }
      case 'asl.volBreak': {
        // A "?" that permitted it is named as the "?" in its hex, as every seat sees it (A12.1).
        const byId = p['by'] as string;
        const byPc = env.state.pieces[byId];
        const czHex = byPc && (isCz(byPc) || byPc.defId === UNKNOWN_DEF_ID) ? hexOfNow(byId) : undefined;
        const by = czHex ? `a "?" in ${hexLabel(czHex)}` : name(byId);
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['unit'] as string)} breaks voluntarily (A10.41): ${p['clause'] === 'range' ? `in the LOS and Normal Range of ${by}` : `ADJACENT to ${by}`}; DM, it may rout` });
        break;
      }
      // Full ASL: declared beside enemy "?" stacks that held only Dummies (A10.41, A12.11).
      case 'asl.volBreak.refused': {
        const locs = (p['locs'] as string[]).map(hexLabel).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['unit'] as string)} may not break voluntarily: the "?" ADJACENT in ${locs} held no unit, only Dummies, and a Dummy permits no Voluntary Break (ASLRB A10.41, A12.11); it stays as it was` });
        break;
      }
      case 'asl.disrupted':
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${name(p['unit'] as string)} Disrupted (failed by ${p['failedBy']}, ELR ${p['elr']}; no lower unit to Replace it, A19.12): no Self-Rally, surrenders to an ADJACENT Good Order enemy` });
        break;
      // Full ASL: Gurkhas make a CC Hand-to-Hand (ASLRB A25.43, J2.31).
      case 'asl.gurkha.handToHand':
        out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, p['side'] as string)} make the Close Combat in ${hexLabel(p['hex'] as string)} Hand-to-Hand (Gurkhas, A25.43): red Kill Numbers for both sides while the Melee lasts; -1 to an armed, unpinned Gurkha's attack on Infantry (J2.31)` });
        break;
      // A19.12 EXC: a unit never Disrupted is only broken (SS opposed by Russians, A25.11; Gurkhas, A25.43).
      case 'asl.notDisrupted':
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${name(p['unit'] as string)} only broken (failed by ${p['failedBy']}, ELR ${p['elr']}): ${p['why']}` });
        break;
      // Full ASL Prisoners (ASLRB A20).
      case 'asl.surrender': {
        // A Heat of Battle Surrender has said it already, with the units it surrenders to (A15.5).
        if (p['why'] === 'heatOfBattle' && events.slice(0, at).some((x) => x.type === 'asl.hob.surrender' && (p['units'] as string[]).includes((x.payload as { unit: string }).unit))) break;
        const why = { rout: 'it could not rout away without Interdiction or Low Crawl (A20.21)', disrupted: 'Disrupted, it surrenders despite any rout path (A19.12, A20.21)', encircled: 'Encircled, it surrenders despite any rout path (A7.7, A20.21)', disruptedSame: 'Disrupted, in a Location with a Good Order enemy (A19.12)', failure: 'its rout failed beside the enemy (A10.5, A20.21)', heatOfBattle: 'Heat of Battle Surrender, as if in the same Location (A15.5, A20.21)' }[p['why'] as string] ?? 'A20.21';
        out.push({ seq: e.seq, kind: 'info', text: `${(p['units'] as string[]).map(name).join(', ')} in ${hexLabel(p['at'] as string)} surrender${(p['units'] as string[]).length > 1 ? '' : 's'}: ${why}` });
        break;
      }
      // Full ASL Heat of Battle (ASLRB A15.1–A15.5, A17.2). A hidden unit's DR stays unread by the other side (A15.42: only
      // a result that reveals it shows it).
      case 'asl.hob': {
        const unit = p['unit'] as string;
        if (hiddenFrom(unit)) break;
        const results = (p['results'] as string[]).map((r) => HOB_RESULT[r] ?? r);
        const refs = ['A15.1', ...(p['results'] as string[]).map((r) => HOB_RULE[r]).filter((r): r is string => !!r)];
        const treated = p['treated'] as { from: string; to: string; why: string } | undefined;
        const barred = (p['barred'] as { result: string; why: string }[] | undefined) ?? [];
        const said = [...results, ...barred.map((b) => `no ${HOB_RESULT[b.result] ?? b.result}: ${b.why}`)];
        const source = nameIds(env, String(p['source'] ?? 'MC')).replace(/^IFT /, '');
        const notes = noteLabels(p['explain']);
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ✦ Original 2 on the ${source} of ${name(unit)}: Heat of Battle DR ${p['dr']}${notes.length ? ` ${notes.join(' ')}` : ''} = ${p['final']}: ${said.join(', ') || 'no effect'}${treated ? ` (${HOB_RESULT[treated.from] ?? treated.from} treated as ${HOB_RESULT[treated.to] ?? treated.to}: ${treated.why})` : ''} (${[...new Set(refs)].join(', ')})`,
          rows: [{ k: 'Heat of Battle', v: `${name(unit)}: DR ${p['dr']} → ${p['final']}`, mods: notes, out: said.join(', ') || 'no effect' }],
        });
        break;
      }
      case 'asl.hob.hardened': {
        const unit = p['unit'] as string;
        if (hiddenFrom(unit)) break;
        const to = p['to'] === 'fanatic' ? 'Fanatic' : counters[p['to'] as string] ? defLabel(counters[p['to'] as string]!) : String(p['to']);
        out.push({
          seq: e.seq,
          kind: 'info',
          text: p['accepted'] ? `  ↑ ${asDef(unit, p['from'] as string)} Battle Hardens${p['to'] === 'fanatic' ? ': Fanatic (A15.3, A10.8)' : ` to a ${to} (A15.3)`}` : `  ${asDef(unit, p['from'] as string)} refuses Battle Hardening to ${to === 'Fanatic' ? 'Fanatic' : `a ${to}`} (A15.3)`,
        });
        break;
      }
      // Full ASL Battlefield Integrity (ASLRB A16): the tally, the check and the regain attempt. No hidden unit is named
      // (A12.3): the cases say what applies, never which leader or which Gun.
      case 'asl.integrity.loss': {
        const unit = p['unit'] as string;
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const what = p['kind'] === 'reduced' ? 'Reduced to a HS' : p['kind'] === 'captured' ? 'captured' : 'eliminated';
        const who = hiddenFrom(unit) ? 'a unit' : asDef(unit, p['defId'] as string);
        out.push({ seq: e.seq, kind: 'info', text: `  ${side} Casualty Tally +${p['bpv']} BPV (${who} ${what}): ${p['tally']} of an Integrity Base of ${p['base']} (A16.1, A16.11)` });
        break;
      }
      case 'asl.integrity.check': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const cases = (p['cases'] as { label: string }[]).map((c) => c.label);
        const elr = (p['elr'] as { group: string; from: number; to: number }[]).filter((x) => x.from !== x.to);
        const side1 = elr.find((x) => x.group === 'side');
        const result = p['lowered'] ? `ELR ${side1 ? `${side1.from} → ${side1.to}` : 'lowered'}${elr.filter((x) => x !== side1).map((x) => `, ${x.group === 'underlined' ? 'underlined Morale' : x.group} ${x.from} → ${x.to}`).join('')}${elr.length ? '' : ' (already 0, A16.21)'}` : 'no ELR loss';
        const dice = p['dice'] as number[];
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `${side} Integrity Check: DR ${dice.reduce((a, b) => a + b, 0)} ${cases.join(' ')} = ${p['final']}: ${result} (A16.2${p['lowered'] ? ', A16.21' : ''})`,
          rows: [{ k: 'Integrity Check', v: `${side}: DR ${dice.join('+')} → ${p['final']}`, mods: cases, out: result }],
        });
        break;
      }
      case 'asl.integrity.base': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: `${side} reinforcements: ${p['bpv']} MMC BPV${p['armor'] ? ' and armor' : ''} received; the Integrity Base +${p['added']} to ${p['base']} (A16.12)` });
        break;
      }
      case 'asl.integrity.regain': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const why = p['trigger'] === 'hardening' ? 'after a leader\'s Battle Hardening' : 'on receiving reinforcements';
        if (!p['attempt']) {
          out.push({ seq: e.seq, kind: 'info', text: `${side} declines to attempt to regain ELR ${why} (A16.3)` });
          break;
        }
        const cases = (p['cases'] as { label: string }[]).map((c) => c.label);
        const dice = p['dice'] as number[];
        const elr = (p['elr'] as { group: string; from: number; to: number }[]).find((x) => x.group === 'side') ?? (p['elr'] as { from: number; to: number }[])[0];
        const result = p['success'] ? `${elr ? `ELR ${elr.from} → ${elr.to}` : 'no ELR lost'}${p['cleared'] ? `; the +${p['cleared']} Integrity Base Loss DRM cleared` : ''}` : 'fails';
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `${side} attempt to regain ELR ${why}: DR ${dice.reduce((a, b) => a + b, 0)}${cases.length ? ` ${cases.join(' ')}` : ''} = ${p['final']}: ${result} (A16.3)`,
          rows: [{ k: 'Regain ELR', v: `${side}: DR ${dice.join('+')} → ${p['final']} (≤ 2)`, mods: cases, out: result }],
        });
        break;
      }
      case 'asl.hob.hero': {
        const from = p['from'] as string;
        if (hiddenFrom(from)) break;
        const hero = p['hero'] as string | null;
        out.push({ seq: e.seq, kind: 'info', text: hero ? `  ★ Heat of Battle: ${name(from)} creates a hero (1-4-9) in its Location (A15.21)` : `  ★ Heat of Battle: no hero for ${name(from)}${p['why'] ? `: ${p['why']}` : ''} (A15.21)` });
        break;
      }
      case 'asl.hob.heroic':
        if (hiddenFrom(p['unit'] as string)) break;
        out.push({ seq: e.seq, kind: 'info', text: `  ★ Heat of Battle: ${name(p['unit'] as string)} becomes heroic: rallied, Morale 9 or his own, -1 to any attack he is part of (A15.21, A15.24)` });
        break;
      case 'asl.hob.surrender': {
        const receivers = (p['receivers'] as string[]) ?? [];
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ↓ Heat of Battle: ${name(p['unit'] as string)} is broken and Disrupted${receivers.length ? ` and surrenders to ${receivers.map(name).join(' or ')} (A15.5, A19.12)` : `; no ADJACENT Good Order armed enemy to surrender to (A15.5, A19.12)`}`,
        });
        break;
      }
      case 'asl.berserk':
        out.push({ seq: e.seq, kind: 'info', text: `  ⚡ ${name(p['unit'] as string)} goes berserk${p['why'] ? ` (${nameIds(env, String(p['why']))})` : ''}: Morale 10, 8 MF; it charges the nearest Known enemy (A15.4, A15.43)` });
        break;
      case 'asl.berserk.tc':
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ⚡ ${name(p['leader'] as string)} is berserk: ${name(p['unit'] as string)} takes a Berserk TC: DR ${p['dr']}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''} = ${p['final']} vs ${p['morale']}: ${p['passed'] ? 'passes, berserk with him' : 'fails, stays as it is'} (A15.41)`,
        });
        break;
      case 'asl.berserk.ended':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} is no longer berserk${p['why'] ? `: ${nameIds(env, String(p['why']))}` : ''} (A15.46)` });
        break;
      // The berserk charge (ASLRB A15.43, A15.431).
      case 'asl.charge': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const targets = (p['targets'] as string[]).map(locText);
        const to = targets.length > 1 ? `the nearest Known enemy, equidistant in ${targets.join(' and ')}: the owner picks one` : `the nearest Known enemy in ${targets[0] ?? '?'}`;
        const text =
          p['why'] === 'picked'
            ? `Berserk: ${units} charge${(p['units'] as string[]).length > 1 ? '' : 's'} ${targets[0] ?? '?'}, picked among the equidistant targets (A15.43)`
            : p['why'] === 'retarget'
              ? `Berserk: ${units} now charge${(p['units'] as string[]).length > 1 ? '' : 's'} ${to}, closer than before (A15.431)`
              : `Berserk: ${units} charge${(p['units'] as string[]).length > 1 ? '' : 's'} ${to}${p['why'] === 'moving' ? ', berserk while moving' : ''} (A15.43)`;
        out.push({ seq: e.seq, kind: 'move', text });
        break;
      }
      case 'asl.charge.dropped':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} drops the ${name(p['sw'] as string).replace(/^\S+ /, '')}${p['why'] ? `: ${nameIds(env, String(p['why'])).replace(/ \(ASLRB (A[\d.]+)\)$/, ' ($1)')}` : ' (A15.431)'}` });
        break;
      case 'asl.charge.kept': {
        const keep = (p['keep'] as string[]).map((w) => name(w).replace(/^\S+ /, ''));
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} keeps ${keep.length ? `the ${keep.join(', ')}` : 'no SW'} for its charge (A15.431)` });
        break;
      }
      case 'asl.wound.carry':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['by'] as string)} carries the wounded ${name(p['unit'] as string)}: 5 PP, they move as one stack (A17.2)` });
        break;
      case 'asl.surrender.refused':
        out.push({ seq: e.seq, kind: 'fire', text: `Surrender refused: ${(p['units'] as string[]).map(name).join(', ')} eliminated in ${hexLabel(p['at'] as string)}; No Quarter (A20.3)` });
        break;
      case 'asl.surrender.freed':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['unit'] as string)} freed as Unarmed in ${hexLabel(p['at'] as string)}: no Guard has room for it (A20.21, A20.51)` });
        break;
      case 'asl.prisoners.captured': {
        // A surrender already logged (its cause, A20.21): this line names the Guard it became a prisoner of, not a second surrender,
        // and the Location the Guard holds it in (an adjacent Guard's, not the surrender's).
        const surrendered = p['how'] === 'surrender' && events.slice(0, at).some((x) => (x.type === 'asl.surrender' && ((x.payload as { units: string[] }).units ?? []).includes(p['unit'] as string)) || (x.type === 'asl.hob.surrender' && (x.payload as { unit: string }).unit === p['unit']));
        const how = surrendered ? 'becomes the prisoner of' : p['how'] === 'surrender' ? 'surrenders to' : 'is captured by';
        const rule = p['why'] === 'mopUp' ? ', Mopping Up, A12.153, A20.23' : p['how'] === 'surrender' ? ', A20.21' : ', A20.22';
        out.push({ seq: e.seq, kind: 'info', text: `  ${asDef(p['unit'] as string, p['from'] as string)} ${how} ${name(p['guard'] as string)} in ${locText((p['guardAt'] ?? p['at']) as string)}: a prisoner above its Guard (A20.5${rule})` });
        break;
      }
      case 'asl.prisoners.freed': {
        const why = { noEnemy: 'freed: no enemy unit left in its Location, no longer a prisoner (A20.5)', abandoned: 'abandoned: still a prisoner while an enemy unit is there (A20.53)', excess: 'more than its Guard can hold: free (A20.5, A20.51)', escaped: 'escaped (A20.55)', void: 'free (A20.221)' }[p['why'] as string] ?? '';
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} in ${hexLabel(p['at'] as string)}: ${why}` });
        break;
      }
      case 'asl.prisoners.guard':
        out.push({ seq: e.seq, kind: 'info', text: `  ${(p['units'] as string[]).map(name).join(', ')} now guarded by ${name(p['guard'] as string)}${p['why'] === 'transfer' ? ' (transferred, A20.5)' : p['why'] === 'succession' ? ' (its Guard gone, A20.5)' : ' (A20.5)'}` });
        break;
      case 'asl.prisoners.rearmed': {
        const to = counters[p['to'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  Unarmed ${name(p['unit'] as string)} rearmed as a ${to ? defLabel(to) : p['to']}: ${p['why']}` });
        break;
      }
      case 'asl.prisoners.noQuarter':
        out.push({ seq: e.seq, kind: 'fire', text: `No Quarter: the ${(env.statics as { scenario: { sides: { side: string; name: string }[] } }).scenario.sides.find((x) => x.side === p['side'])?.name ?? p['side']} side ${p['why'] === 'ssr' ? 'has declared No Quarter (SSR)' : 'has invoked No Quarter'}; its enemy will never surrender to them by the RtPh method (A20.3)` });
        break;
      case 'asl.prisoners.massacre':
        out.push({ seq: e.seq, kind: 'fire', text: `Massacre${p['by'] ? ` by ${name(p['by'] as string)}` : ''}: ${(p['units'] as string[]).map(name).join(', ')} eliminated (A20.4${p['why'] === 'abandoned' ? ', A20.53: an abandoned prisoner killed by its captors' : ''}); every enemy unit's ELR +1, No Quarter` });
        break;
      case 'asl.prisoners.scrounge':
        out.push({ seq: e.seq, kind: 'info', text: `Scrounging in ${hexLabel(p['hex'] as string)}: DR ${(p['dr'] as number[]).join('+')}${p['to'] ? `, ${name(p['unit'] as string)} rearmed as a ${counters[p['to'] as string] ? defLabel(counters[p['to'] as string]!) : p['to']}` : ', nothing found'} (A20.552)` });
        break;
      case 'asl.prisoners.fire':
        out.push({ seq: e.seq, kind: 'fire', text: p['kia'] ? `  Prisoner ${name(p['unit'] as string)}: KIA on its Guard's Location, Casualty Reduction (A20.54)` : `  Prisoner ${name(p['unit'] as string)}: ${p['why']} as its Guard, DR ${(p['dr'] as number[]).join('+')}${p['drm'] ? ` ${p['drm']}` : ''} vs ${p['morale']}: ${p['failed'] ? 'fails, Casualty Reduction (never broken, A20.54)' : 'passes'}` });
        break;
      case 'asl.escape.ntc':
        out.push({ seq: e.seq, kind: 'info', text: p['dr'] ? `Escape NTC: ${name(p['unit'] as string)} DR ${(p['dr'] as number[]).join('+')}${p['drm'] ? ` ${p['drm']}` : ''} vs ${p['morale']}: ${p['passed'] ? 'passes, it may attack its Guard (A20.55)' : 'fails, it stays a prisoner (A20.55)'}` : `Escape: ${name(p['unit'] as string)} attacks out of Melee with no NTC (A20.55)` });
        break;
      case 'asl.capture.void':
        out.push({ seq: e.seq, kind: 'info', text: `  Capture void: its captor was eliminated in the same CC; ${name(p['unit'] as string)} is as it was (A20.221)` });
        break;
      case 'asl.capture.chosen':
        out.push({ seq: e.seq, kind: 'info', text: `  The defender gives up ${name(p['unit'] as string)} to the capture at the Kill Number (A20.22)` });
        break;
      case 'asl.elr.split': {
        const to = counters[p['to'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ELR: ${asDef(p['unit'] as string, p['from'] as string)} failed by ${p['failedBy']} > ELR ${p['elr']} (underscored Morale, A1.23): two broken ${to ? defLabel(to) : p['to']} (A19.13)` });
        break;
      }
      case 'asl.ammoShortage': {
        const among = selectionLogged(at, 'Ammunition Shortage') ? [] : (p['among'] as string[]);
        const res = (p['results'] as { unit: string; from: string; to?: string; second?: string; broken?: boolean }[]).map((r) => {
          const to = r.to ? counters[r.to] : undefined;
          return `${asDef(r.unit, r.from)} ${r.broken ? 'broken (no lower quality)' : r.second ? `Replaced by two ${to ? defLabel(to) : r.to}` : `Replaced by a ${to ? defLabel(to) : r.to}`}`;
        });
        out.push({ seq: e.seq, kind: 'fire', text: `  Original 12 under Ammunition Shortage (A19.131): ${among.length > 1 ? `Random Selection among ${among.map(name).join(', ')} → ` : ''}${res.join('; ')}` });
        break;
      }
      case 'asl.cower.marked': {
        // The Random Selection's own line (its dice, ASLRB A.9) already names the candidates: this one names who is marked.
        const among = selectionLogged(at, 'Cowering') ? [] : (p['among'] as string[]);
        const units = p['units'] as string[];
        const sw = p['sw'] as string[];
        out.push({ seq: e.seq, kind: 'fire', text: `  Cowers (A7.9): ${among.length > 1 ? `Random Selection among ${among.map(name).join(', ')} → ` : ''}${units.map(name).join(' and ')} marked${sw.length ? ` with ${sw.map(name).join(', ')}` : ''}` });
        break;
      }
      case 'asl.encircled': {
        if (p['kind'] === 'upper') {
          out.push({ seq: e.seq, kind: 'info', text: `${hexLabel(p['loc'] as string)} Encircled (upper level, A7.72): no path down free of armed enemy units and Blazes` });
          break;
        }
        const entries = (p['entries'] as { via: string; by: string[] }[]) ?? [];
        const loc = p['loc'] as string;
        const via = (v: string) => (v === 'above' || v === 'below' ? `from ${v}` : v.includes('-') ? `along the ${v.split('-').map(hexLabel).join('-')} hexspine` : `through the ${hexLabel(v)}-${hexLabel(loc)} hexside`);
        const parts = entries.map((x) => `${via(x.via)} (${x.by.map(name).join(', ')})`);
        out.push({ seq: e.seq, kind: 'info', text: `${hexLabel(p['loc'] as string)} Encircled (A7.7): fire ${parts.join(', ')} — Morale one lower against attacks, +1 to its fire, double MF to leave` });
        break;
      }
      case 'asl.encircle.ended':
        out.push({ seq: e.seq, kind: 'info', text: `${hexLabel(p['loc'] as string)} no longer Encircled${p['kind'] === 'upper' ? ' (upper level)' : ''}: ${p['reason']}` });
        break;
      case 'asl.encircle.shown':
        out.push({ seq: e.seq, kind: 'info', text: `${hexLabel(p['loc'] as string)} is Encircled (A7.7): the Morale drop decided a check there` });
        break;
      // Full ASL Snipers (ASLRB A14.2): a counter placed before play.
      case 'asl.sniper.placed': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: `${side} Sniper counter placed in ${hexLabel(p['hex'] as string)} (SAN ${p['san']}, A14.2)` });
        break;
      }
      // A DR equal to the enemy SAN calls for a Sniper attack (A14.1); its dr (A14.2); a forfeit and the move (A14.2).
      case 'asl.sniper.activated': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: `SAN ${p['total']}: a ${side} Sniper attack is called for (A14.1)` });
        break;
      }
      case 'asl.sniper.dr': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: `${side} Sniper dr ${p['dr']}: ${p['effective'] ? 'effective' : 'no effect'} (A14.2)` });
        break;
      }
      case 'asl.sniper.forfeit': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: `${side} Sniper forfeits the dr ${p['dr']} attack to reposition (A14.2)` });
        break;
      }
      case 'asl.sniper.moved': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const how = p['reposition'] ? 'repositioned' : p['alternate'] ? 'moved on to the closest hex with a target' : 'moved';
        out.push({ seq: e.seq, kind: 'info', text: `${side} Sniper counter ${how} from ${hexLabel(p['from'] as string)} to ${hexLabel(p['to'] as string)} (${p['alternate'] ? 'A14.21' : 'A14.2'})` });
        break;
      }
      // The target (A14.2, A14.21, A14.22, A14.23): the Random Location DR, the comparison, the choices, Random Selection.
      case 'asl.sniper.located': {
        const side = sniperSide(p['side']);
        const [white, coloured] = p['dr'] as [number, number];
        const to = p['to'] ? hexLabel(p['to'] as string) : 'off the map: no target there';
        out.push({ seq: e.seq, kind: 'info', text: `${side} Sniper Random Location DR ${coloured} (coloured: hexside ${p['hexside']}) + ${white} (white: ${white} hex${white === 1 ? '' : 'es'}) from ${hexLabel(p['from'] as string)} → ${to} (A14.2, C1.31)` });
        break;
      }
      case 'asl.sniper.noEligible':
        out.push({ seq: e.seq, kind: 'info', text: `  The "?" stack in ${sniperLoc(p['loc'] as string)} holds no eligible Sniper target (A14.22, A14.23)` });
        break;
      case 'asl.sniper.compared': {
        const tem = p['tem'] as Record<string, number>;
        out.push({ seq: e.seq, kind: 'info', text: `  Equidistant hexes, lowest in-hex TEM/SMOKE DRM: ${Object.entries(tem).map(([l, v]) => `${sniperLoc(l)} +${v}`).join(', ')} → ${(p['lowest'] as string[]).map(sniperLoc).join(' or ')} (A14.21)` });
        break;
      }
      case 'asl.sniper.declared': {
        const n = p['n'] as number;
        out.push({ seq: e.seq, kind: 'info', text: `  The "?" stack in ${sniperLoc(p['loc'] as string)} holds ${n === 0 ? 'no unit: a Dummy stack, eliminated' : `${n} eligible target${n === 1 ? '' : 's'}`} (A14.23)` });
        break;
      }
      case 'asl.sniper.selection': {
        const rolls = (p['rolls'] as { target: string; dr: number }[]).map((r) => `${sniperTarget(r.target, p['side'])} ${r.dr}`).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `  Random Selection: ${rolls} → ${(p['chosen'] as string[]).map((t) => sniperTarget(t, p['side'])).join(' and ')} (A.9, A14.2)` });
        break;
      }
      case 'asl.sniper.target': {
        const t = p['targets'] as string[];
        out.push({ seq: e.seq, kind: 'info', text: `${sniperSide(p['side'])} Sniper attacks ${t.map((x) => sniperTarget(x, p['side'])).join(', then ')} in ${sniperLoc(p['loc'] as string)}${t.length > 1 ? ' (the others each with a new Sniper dr)' : ''} (A14.2)` });
        break;
      }
      case 'asl.sniper.tieDr':
        out.push({ seq: e.seq, kind: 'info', text: `  New Sniper dr ${p['dr']} vs ${sniperTarget(p['target'] as string, p['side'])}: ${p['effective'] ? 'effective' : 'no effect'} (A14.2)` });
        break;
      case 'asl.sniper.noTarget':
        out.push({ seq: e.seq, kind: 'info', text: `${sniperSide(p['side'])} Sniper finds no eligible target on the map (A14.21)` });
        break;
      // The result (A14.3, A14.31): told by the target's public token; a concealed target that kept its "?" shows nothing.
      case 'asl.sniper.result': {
        // Named as it was when hit (its `def` then); the owner of a target kept unseen reads its true result (`own`, his alone).
        const own = p['own'] as { unit: string; def: string; effect: string } | undefined;
        const unit = own?.unit ?? (p['unit'] as string | undefined);
        const def = own?.def ?? (p['def'] as string | undefined);
        const what = unit && env.state.pieces[unit] ? pieceLabel(env, def && statics(env).counters[def] ? { ...env.state.pieces[unit]!, defId: def } : env.state.pieces[unit]!) : sniperTarget(p['target'] as string, p['side']);
        const effect: Record<string, string> = {
          eliminated: 'eliminated',
          wounded: 'wounded (A17.1)',
          broken: 'broken, DM (A10.62)',
          reduced: 'Casualty Reduced',
          pinned: 'pinned',
          stun: 'its CE crew Stunned (D5.34)',
          STUN: 'its CE crew STUNned and Recalled (D5.34)',
          none: 'no further effect',
          dummy: 'a Dummy stack, eliminated',
          dummies: 'Dummies, eliminated',
          unseen: 'no visible effect: it keeps its "?" (A12.121)',
        };
        const told = own ? `${effect[own.effect] ?? own.effect}${p['effect'] === 'unseen' ? '; it keeps its "?", the enemy sees no effect (A12.121)' : ''}` : (effect[p['effect'] as string] ?? String(p['effect']));
        // One citation group: the result's own rule joins A14.3 ("wounded (A14.3, A17.1)").
        const cited = /^(.*) \(([^()]*)\)$/.exec(told);
        const result = cited ? `${cited[1]} (A14.3, ${cited[2]})` : `${told} (A14.3)`;
        out.push({ seq: e.seq, kind: 'info', text: `${sniperSide(p['side'])} Sniper attack (dr ${p['dr']}) on ${what} in ${sniperLoc(p['loc'] as string)}: ${result}` });
        out.push(...afterSniperResult);
        afterSniperResult = [];
        break;
      }
      // The Sniper Check (A14.4): the participants the Sniper side sees, the DR, and the DRM when it sees them all; the side
      // that made it is told all of its own (`own`, its view alone).
      case 'asl.sniper.check': {
        const own = p['own'] as { units: string[]; drm: number; final: number } | undefined;
        const units = (own?.units ?? (p['units'] as string[])).map((u) => (env.state.pieces[u] ? pieceLabel(env, env.state.pieces[u]!) : u));
        const drm = own?.drm ?? (p['drm'] as number | undefined);
        const dr = drm !== undefined ? `DR ${p['dr']} ${drm < 0 ? '-' : '+'} ${Math.abs(drm)} = ${own?.final ?? p['final']}` : `DR ${p['dr']}`;
        const result = p['result'] === 'eliminated' ? 'the Sniper is eliminated' : p['result'] === 'pinned' ? 'the Sniper is pinned' : 'no effect';
        out.push({ seq: e.seq, kind: 'info', text: `${sniperSide(p['by'])} Sniper Check in ${sniperLoc(p['loc'] as string)}${units.length ? ` by ${units.join(', ')} (now TI)` : ''}: ${dr}: ${result} (A14.4)` });
        break;
      }
      case 'asl.sniper.pinned': {
        const line: LogLine = { seq: e.seq, kind: 'info', text: `${sniperSide(p['side'])} Sniper pinned by the ${sniperSide(p['by'])} ${p['how'] === 'check' ? 'Sniper Check (A14.4)' : 'Sniper (A14.31)'}: no further attack or repositioning this Player Turn` };
        if (p['how'] === 'attack' && resultFollows(i)) afterSniperResult.push({ ...line, text: `  ${line.text}` });
        else out.push(line);
        break;
      }
      case 'asl.sniper.unpinned':
        out.push({ seq: e.seq, kind: 'info', text: `${sniperSide(p['side'])} Sniper is no longer pinned (A14.31)` });
        break;
      case 'asl.sniper.pinnedForfeit':
        out.push({ seq: e.seq, kind: 'info', text: `SAN ${p['total']}: the ${sniperSide(p['side'])} Sniper is pinned and forfeits the attack (A14.31)` });
        break;
      case 'asl.sniper.eliminated': {
        const san = p['san'] as number;
        const line: LogLine = { seq: e.seq, kind: 'info', text: `${sniperSide(p['side'])} Sniper eliminated by the ${sniperSide(p['by'])} ${p['how'] === 'check' ? 'Sniper Check' : 'Sniper'}: SAN now ${san}${san < 2 ? ', the counter is removed: no further Sniper attacks (A14.4, A14.1)' : ' (A14.4)'}` };
        if (p['how'] === 'attack' && resultFollows(i)) afterSniperResult.push({ ...line, text: `  ${line.text}` });
        else out.push(line);
        break;
      }
      case 'asl.sniper.dropped':
        out.push({ seq: e.seq, kind: 'info', text: `SAN ${p['total']}: the ${sniperSide(p['side'])} Sniper counter is removed, so the attack called for is not made (A14.1)` });
        break;
      // Full ASL MG rules (ASLRB A9.22-A9.223, A9.61, A9.73, A9.8).
      case 'asl.fireLane.placed': {
        const lane = p['lane'] as { id: string; mg: string; grain: string; end: string; locs: { loc: string; fp: number }[]; path: string[] };
        const grain = lane.grain === 'hex' ? 'the Hex Grain' : `the ${lane.grain === 'alt-left' ? 'left' : 'right'} Alternate Hex Grain`;
        const lit = new Set(lane.locs.map((l) => l.loc.split(':')[0]));
        const gaps = lane.path.filter((h) => !lit.has(h));
        out.push({ seq: e.seq, kind: 'info', text: `Fire Lane ${lane.id} (${name(lane.mg)}) placed along ${grain} to ${hexLabel(lane.end)}: ${lane.locs.map((l) => `${l.fp} FP in ${hexLabel(l.loc)}`).join(', ')}${gaps.length ? `; ${gaps.map(hexLabel).join(', ')} out of its LOS or range` : ''} (A9.22)` });
        break;
      }
      case 'asl.fireLane.cancelled': {
        // The cause names the unit and the MG as players know them: "the 4-4-7 was pinned", "the HMG malfunctioned".
        const unit = p['unit'] as string | undefined;
        let why = String(p['reason']).replace(/^the MG\b/, `the ${name(p['mg'] as string)}`);
        if (unit) why = why.split(unit).join(`the ${name(unit)}`);
        out.push({ seq: e.seq, kind: 'info', text: `Fire Lane ${p['lane']} cancelled: ${why} (A9.223)` });
        break;
      }
      case 'asl.fireLane.none':
        out.push({ seq: e.seq, kind: 'info', text: `No Fire Lane from the ${name(p['mg'] as string)}: ${p['reason']}` });
        break;
      case 'asl.fireLane.next': {
        // Two or more lanes in the Location entered: their owner chose which attacks next (A9.222).
        const others = (p['lanes'] as string[]).filter((l) => l !== p['lane']);
        out.push({ seq: e.seq, kind: 'info', text: `Fire Lane ${p['lane']} attacks in ${hexLabel(p['loc'] as string)} before ${others.map((l) => `Fire Lane ${l}`).join(' and ')}: the order its owner chose (A9.222)` });
        break;
      }
      case 'asl.fireLane.malfunction':
        out.push({ seq: e.seq, kind: 'info', text: `Fire Lane ${p['lane']} malfunctions the ${name(p['mg'] as string)} (Original DR ${p['dr']}, A9.223)` });
        break;
      case 'asl.sw.malfunctioned':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['by'] as string)} deliberately malfunctions the ${name(p['sw'] as string)} (A9.73)` });
        break;
      case 'sk1.sw.destroyed':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['by'] as string)} destroys ${p['ma'] ? 'its Main Armament' : `the ${name(p['sw'] as string)}`} (A9.73)` });
        break;
      case 'asl.dm.converted':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['by'] as string)} ${p['dismantled'] ? 'dismantles' : 'reassembles'} the ${name(p['sw'] as string)} (A9.8)` });
        break;
      case 'asl.wreck.burning':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['vehicle'] as string)} burns: To Kill DR ${p['dr']} is at most half the Final Kill Number ${p['finalTk']} (A9.61)` });
        break;
      case 'ssr.sw.assembled':
        out.push({ seq: e.seq, kind: 'info', text: `${p['rule']}: ${name(p['by'] as string)} assembles the ${name(p['sw'] as string)}` });
        break;
      case 'ssr.onceDr': {
        // A card's once-per-game dr (S64 SSR 2, 3).
        const v = p as unknown as OnceDrEvent;
        // The halted leader by name and hex, unless he is hidden from the reader (then only the card's own words).
        const who = v.leader && !hiddenFrom(v.leader) ? `${name(v.leader)}${v.hex ? ` in ${hexLabel(v.hex)}` : ''}` : 'the leader';
        const what =
          v.effect === 'nmcConcealment'
            ? 'each Good Order MMC not stacked with a Good Order leader takes a NMC'
            : `${who} and every unit stacked with him are halted for Game Turn ${v.turn}: no action but routing or Close Combat`;
        out.push({ seq: e.seq, kind: 'info', text: `${v.rule}: dr ${v.dr} (needs < ${v.turn}) — ${v.success ? what : 'no effect; the dr is spent'}` });
        break;
      }
      case 'ssr.onceDr.nmc': {
        const v = p as unknown as OnceDrNmcEvent;
        if (hiddenFrom(v.unit)) break;
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  NMC ${name(v.unit)}: DR ${dr2(v.dr, v.unit)} → ${v.final} vs ${v.morale} — ${v.failed ? (v.concealmentLost ? 'failed: loses its concealment' : 'failed (no effect)') : 'passed'}`,
          detail: v.rule,
        });
        break;
      }
      case 'ssr.onceDr.rallied': {
        const v = p as unknown as OnceDrRallyEvent;
        out.push({ seq: e.seq, kind: 'info', text: `  ${v.rule}: ${v.units.map(name).join(', ')} rall${v.units.length === 1 ? 'ies' : 'y'} automatically beside ${name(v.leader)}` });
        break;
      }
      case 'ssr.leaderRelief': {
        // A named leader relieved of command (LMA5 SSR 4): pinned for good, and who replaces him when.
        const v = p as unknown as LeaderReliefEvent;
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `${v.rule}: ${v.name} (${name(v.unit)}) ${v.why === 'check' ? 'failed his Morale Check' : 'failed a MC'} and is relieved: Pinned for the rest of the game; ${v.replacement.name} enters on Turn ${v.replacement.turn}`,
        });
        break;
      }
      case 'ssr.entryAfterFire': {
        // The first fire attack of the named side sets the reinforcements' turn (SSR).
        const r = p as { force: string; side: string; turn: number; firedOn: number; firer: string };
        const ap = entryAfterFireParams(env);
        const force = statics(env).scenario.forces.find((f) => f.id === r.force);
        const edge = force?.setup.kind === 'enter' ? (({ N: 'north', E: 'east', S: 'south', W: 'west' }) as Record<string, string>)[force.setup.edge] ?? force.setup.edge : null;
        const firer = ap ? sideNameOf(env, ap.firedBy) : 'their';
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `${ap?.rule ?? 'SSR'}: first ${firer} fire attack (Turn ${r.firedOn}): the ${sideNameOf(env, r.side)} ${force?.group ?? 'reinforcements'} enter on Turn ${r.turn}${edge ? ` along the ${edge} edge` : ''}`,
        });
        break;
      }
      case 'sk1.appeared': {
        // A reinforcement set up on the map hexes its card names, as its side's RPh begins (ASLRB A2.51).
        const r = p as { side: string; units: string[]; hexes: string[] };
        const who = r.units.map((u) => (env.state.pieces[u] ? pieceLabel(env, env.state.pieces[u]!) : u)).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, r.side)} reinforcement appears: ${who} in ${r.hexes.map((h) => h.replace(/^[a-z]+(?=[A-Z])/, '')).join(', ')}` });
        break;
      }
      case 'sk1.appearDelayed': {
        // None of its hexes could take it (enemy-held, or full): it comes a Game Turn later (ASLRB A2.5).
        const r = p as { side: string; units: string[]; turn: number };
        out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, r.side)} reinforcement${r.units.length === 1 ? '' : 's'} cannot appear: no hex for ${r.units.length === 1 ? 'it' : 'them'} to set up in; due on Turn ${r.turn}` });
        break;
      }
      case 'sk1.reserve': {
        const r = p as { side: string; pieces: string[]; turn: number; edges: string[]; label: string | null };
        const edges = r.edges.map((e) => ({ N: 'north', E: 'east', S: 'south', W: 'west' })[e] ?? e).join(' or ');
        out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, r.side)} kept ${r.pieces.length} unit${r.pieces.length === 1 ? '' : 's'} back${r.label ? ` (${r.label})` : ''}: they enter on Turn ${r.turn} along the ${edges} edge` });
        break;
      }
      case 'weather.dr': {
        const sky = SKY_NAME[p['sky'] as keyof typeof SKY_NAME] ?? String(p['sky']);
        const change = p['change'] as 'begins' | 'ends' | null;
        out.push({ seq: e.seq, kind: 'info', text: `Weather DR ${dr2(p['dr'], 'Weather DR')}: ${change === 'begins' ? `${sky} begins` : change === 'ends' ? `${sky} ends` : 'no change'}` });
        break;
      }
      case 'weather.changed': {
        if (p['reason'] === 'start') break;
        out.push({ seq: e.seq, kind: 'info', text: `  ☁ Weather now: ${weatherLabel(p['weather'] as Weather)}` });
        break;
      }
      case 'asl.fort.placed': {
        // The owner's log names each counter; the other side's shows what it may see (its redacted event) and the count.
        const side = p['side'] as string;
        const counters = p['counters'] as { hex: string; hidden: boolean; kind: string; capacity?: number; pillbox?: unknown; mines?: { known?: true; dummy?: true } }[];
        // One open foxhole on its own is one dug in play (ASLRB B27.11), not a setup placement.
        if (counters.length === 1 && counters[0]!.kind === 'foxhole' && !counters[0]!.hidden) {
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${sideNameOf(env, side)} dig a foxhole 1S in ${hexLabel(counters[0]!.hex)} (ASLRB B27.11)` });
          break;
        }
        // Anyone else reads only what the board shows them (a hotseat log sees the unredacted event): no hidden counter's
        // hex, no Known minefield's strength, no Dummy (B28.45, B28.47: both are a blank Minefield counter to the enemy).
        const shown = counters.map((c) => shownCounter(c as FortRecord, viewer)).filter((c): c is FortRecord => !!c);
        const named = shown.map((c) => `${fortKindName(c)} ${hexLabel(c.hex)}${c.hidden ? (c.kind === 'mines' ? ' (recorded)' : ' (hidden)') : ''}`);
        const secret = counters.length - shown.length;
        out.push({ seq: e.seq, kind: 'info', text: viewer === side ? `${sideNameOf(env, side)} placed: ${named.join(', ')} (SSR)` : `${sideNameOf(env, side)} placed ${counters.length} fortification counter${counters.length === 1 ? '' : 's'} (SSR)${named.length ? `: ${named.join(', ')}` : ''}${secret ? `${named.length ? ';' : ':'} ${secret} hidden or recorded` : ''}` });
        break;
      }
      case 'asl.fort.revealed': {
        const c = shownCounter(p['counter'] as FortRecord, viewer) ?? (p['counter'] as FortRecord);
        // Full ASL: an attack (or SMOKE) from within a pillbox makes its contents Known (ASLRB B30.7).
        if (c.kind === 'pillbox' && c.known && (p['reason'] === 'attack' || p['reason'] === 'smoke')) {
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ Pillbox in ${hexLabel(c.hex)}: ${p['reason'] === 'smoke' ? 'SMOKE placed' : 'an attack made'} from within makes its contents Known to the enemy within 16 hexes with a LOS to it (ASLRB B30.7)` });
          break;
        }
        const how = { los: 'a Good Order enemy unit in LOS', tem: 'its TEM being claimed', concealment: 'a unit in it losing concealment', entry: 'a unit entering it', attempt: 'an enemy move it bars', attack: 'its attack', search: 'a Search', grown: 'a new foxhole dug there replacing its counter (ASLRB B27.12)', rout: 'a routing unit going beneath it, out of reach of Interdiction (ASLRB B27.41)', sniper: 'its owner, for an enemy Sniper\'s Alternate Target (ASLRB A14.21)', strength: (p['counter'] as FortRecord).hidden ? 'a minefield attack whose result had to be verified: its strength is shown (ASLRB B28.41)' : 'its strength being shown (ASLRB B28.41, B28.53)', mineAttack: 'its attack on a unit entering or leaving: a Known Minefield counter, strength down (ASLRB B28.1, B28.48)', dummyFound: 'a unit entering it: an unmined hex of the belt, marked with a Dummy (ASLRB B28.47)' }[p['reason'] as string] ?? String(p['reason']);
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${fortKindName(c)} in ${hexLabel(c.hex)} revealed by ${how} (ASLRB A12.33)` });
        break;
      }
      case 'asl.fort.dummies': {
        // A Secret dr (B28.47): its owner alone reads it.
        if (viewer !== p['side']) break;
        const extra = p['extra'] as number;
        out.push({ seq: e.seq, kind: 'info', text: `${sideNameOf(env, p['side'] as string)}: Dummy Minefield Secret dr ${p['dr']} — ${extra ? `${extra} more Dummy counter${extra === 1 ? '' : 's'}` : 'none extra'} (ASLRB B28.47)` });
        break;
      }
      case 'sk1.fortified.revealed': {
        const loc = p['loc'] as string | undefined;
        const what = loc ? `${hexLabel(hexOfLoc(loc))}${levelOfLoc(loc) ? ` level ${levelOfLoc(loc)}` : ''} is a Fortified Building Location` : `Building ${hexLabel(p['hex'] as string)} is fortified`;
        const how = p['reason'] === 'fire' ? 'fire on' : p['reason'] === 'attempt' ? 'a unit trying to enter' : 'a unit entering';
        if (p['reason'] === 'sniper') out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${what} (+1 TEM): revealed by its owner for an enemy Sniper's Alternate Target (ASLRB A14.21)` });
        else out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${what} (+1 TEM): revealed by ${how} ${hexLabel(p['hex'] as string)}` });
        break;
      }
      case 'sk1.cc.state': {
        // The Ambush drs of a new CC with their drm (SK1 3.8: a final dr 3 or more lower than the other side's ambushes).
        const amb = p['ambush'] as { rolls: { side: string; dr: number; drm: number; final: number; notes: string[] }[]; ambusher: string | null } | undefined;
        const st = p['state'] as { hex?: string; declared?: Record<string, unknown[]> } | null;
        if (amb && st?.hex) {
          // Every part of the drm, even ones that cancel out (-1 Japanese, +1 ATTACKER in jungle).
          const roll = (r: (typeof amb.rolls)[number]) =>
            `${sideNameOf(env, r.side)} ${r.dr}${r.drm || r.notes.length ? ` (${r.notes.length ? r.notes.join(', ') : `${r.drm > 0 ? '+' : ''}${r.drm}`}) = ${r.final}` : ''}`;
          const outcome = amb.ambusher ? `${sideNameOf(env, amb.ambusher)} ambush` : 'no ambush';
          out.push({ seq: e.seq, kind: 'cc', text: `Ambush dr in ${hexLabel(st.hex)}: ${amb.rolls.map(roll).join(', ')} → ${outcome}` });
        }
        // A side declaring no attack in a CC hex leaves no roll behind: say so, or the other side's attack seems to come
        // out of turn (CC with a vehicle is one side at a time, SK4 3.8).
        if (!st?.hex || !st.declared) break;
        let prior: Record<string, unknown[]> = {};
        for (let j = i - 1; j >= 0; j--) {
          const f = events[j]!;
          if (f.type !== 'sk1.cc.state') continue;
          const ps = (f.payload as { state: { hex?: string; declared?: Record<string, unknown[]> } | null }).state;
          prior = ps?.hex === st.hex ? (ps.declared ?? {}) : {};
          break;
        }
        for (const [side, attacks] of Object.entries(st.declared)) {
          if (attacks.length === 0 && prior[side] === undefined) out.push({ seq: e.seq, kind: 'cc', text: `CC in ${ccLoc(st.hex)} (${sideNameOf(env, side)}): no attack declared` });
        }
        break;
      }
      case 'sk1.cc.attack': {
        // A unit this attack captured (ASLRB A20.22) is named as the counter it was when attacked.
        const ccTargets = ((p['attack'] as { targets?: string[] } | undefined)?.targets ?? []) as string[];
        const ccName = (id: string) => (ccTargets.includes(id) && ccCapturedFrom.get(at)?.has(id) ? asDef(id, ccCapturedFrom.get(at)!.get(id)) : name(id));
        // The strengths behind the odds, unit by unit (a pinned unit's FP halved), where the rules recorded them.
        const fp = p['fp'] as { attack: [string, number][]; defense: [string, number][]; notes?: Record<string, string> } | undefined;
        const side = (xs: [string, number][], attacking: boolean) => {
          const total = xs.reduce((n, [, v]) => n + v, 0);
          // A strength that is not the printed FP says why (a pinned attacker's halved FP, SK1 3.2.3): as the attack
          // recorded it, the state then (a recording without notes is asked about the unit as it stands now).
          const why = (id: string) => (hiddenFrom(id) ? null : fp?.notes ? (fp.notes[id] ?? null) : env.state.pieces[id] ? env.query('cc.fpNote', { unit: id, attacking }, null) : null);
          const each = xs.map(([id, v]) => `${hiddenFrom(id) ? '?' : ccName(id)} ${v}${why(id) ? ` [${why(id)}]` : ''}`).join(' + ');
          return xs.length > 1 ? `${each} = ${total}` : each;
        };
        const strength = fp ? `${side(fp.attack, true)} vs ${side(fp.defense, false)} → ` : '';
        // A DRM for some targets only (ASLRB A4.8 EX: the -1 for TI defenders applies to the TI units alone).
        const per = Object.entries((p['targetDrm'] as Record<string, number> | undefined) ?? {});
        // What makes up the DRM ("+1 CX attacker"), where the attack recorded it.
        const drmWhy = ((p['drmLabels'] as string[] | undefined) ?? []).length ? ` [${(p['drmLabels'] as string[]).join(', ')}]` : '';
        // The chart behind the kill number where it is not the Close Combat Chart ("Hand-to-Hand", SK4 8.1.8.4).
        const killWhy = ((p['killLabels'] as string[] | undefined) ?? []).length ? `${(p['killLabels'] as string[]).join(', ')} ` : '';
        const perText = per.length ? ` (${per.map(([id, v]) => `${v > 0 ? '+' : ''}${v} vs ${hiddenFrom(id) ? '?' : ccName(id)}`).join(', ')})` : '';
        out.push({ seq: e.seq, kind: 'cc', text: `CC in ${ccLoc(p['hex'] as string)} (${sideNameOf(env, p['side'] as string)}): ${strength}${p['odds']}, DR ${dr2(p['dr'], `CC ${p['side']} in`)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}${drmWhy}` : ''}${perText} vs ${killWhy}kill ${p['kill']} — ${p['result']}` });
        break;
      }
      case 'dice.rolled': {
        const label = p['label'] as string;
        // Random Selection (ASLRB A.9): one dr per unit, highest selected, ties rolled again among the tied. The rules
        // record each dr alone, so the selection's rolls are read together here: one line, round by round, at its first.
        const sel = /^(.+): random selection \((.+)\)$/.exec(label);
        if (sel) {
          const prev = events[i - 1];
          const prevSel = prev?.type === 'dice.rolled' ? /^(.+): random selection \(/.exec((prev.payload as { label: string }).label) : null;
          if (prevSel?.[1] === sel[1]) break;
          const rolls: { id: string; v: number }[] = [];
          for (let j = i; j < events.length; j++) {
            const f = events[j]!;
            const m = f.type === 'dice.rolled' ? /^(.+): random selection \((.+)\)$/.exec((f.payload as { label: string }).label) : null;
            if (!m || m[1] !== sel[1]) break;
            rolls.push({ id: m[2]!, v: (f.payload as { dice: number[] }).dice[0]! });
          }
          if (rolls.some((r) => hiddenFrom(r.id))) break;
          // The first round is every candidate once (it ends where a unit rolls again). A round whose highest dr is
          // shared is followed by a re-roll of the tied units (or, under full ASL A.9, all of them are selected); a
          // clean pick by a round of the units left, if more are to be picked. The rolls may stop partway through a
          // round while the dice are still being revealed.
          let n = rolls.findIndex((r, j) => rolls.slice(0, j).some((x) => x.id === r.id));
          if (n < 0) n = rolls.length;
          const rounds: { round: { id: string; v: number }[]; reRoll: boolean }[] = [{ round: rolls.slice(0, n), reRoll: false }];
          let left = rounds[0]!.round.map((x) => x.id);
          const picked: string[] = [];
          for (;;) {
            const last = rounds[rounds.length - 1]!.round;
            const max = Math.max(...last.map((x) => x.v));
            const top = last.filter((x) => x.v === max).map((x) => x.id);
            const tie = top.length > 1;
            if (!tie) {
              picked.push(top[0]!);
              left = left.filter((id) => id !== top[0]);
            }
            if (n >= rolls.length) {
              if (tie) picked.push(...top);
              break;
            }
            const size = tie ? top.length : left.length;
            rounds.push({ round: rolls.slice(n, n + size), reRoll: tie });
            n += size;
            if (n > rolls.length) break;
          }
          const text = rounds.map(({ round, reRoll }, k) => `${reRoll ? 'tie, re-roll: ' : k > 0 ? 'next: ' : ''}${round.map((x) => `${name(x.id)} ${x.v}`).join(', ')}`).join(' · ');
          out.push({ seq: e.seq, kind: 'info', text: `  ${sel[1]}, Random Selection (highest dr): ${text}${picked.length ? ` → ${picked.map(name).join(', ')}` : ''}` });
          break;
        }
        // Interdiction (SK1 3.6): the rules record only the dice, so the outcome is read from what
        // followed (Casualty Reduction, elimination) or else from the roll against broken morale.
        const intd = /^Interdiction NMC for (.+)$/.exec(label);
        if (intd) {
          const id = intd[1]!;
          const dice = p['dice'] as number[];
          const total = dice.reduce((a, b) => a + b, 0);
          let outcome: string | null = null;
          for (let j = i + 1; j < events.length && !outcome; j++) {
            const f = events[j]!;
            const q = f.payload as Record<string, unknown>;
            if (f.type === 'dice.rolled' || (f.type === 'piece.moved' && q['id'] === id)) break;
            if (f.type === 'piece.eliminated' && q['id'] === id) outcome = 'eliminated';
            else if (f.type === 'sk1.casualtyReduced' && q['unit'] === id) outcome = 'Casualty Reduction';
          }
          const defId = defAfter[i]?.get(id) ?? env.state.pieces[id]?.defId;
          const d = defId ? (counters[defId] as { brokenMorale?: number } | undefined) : undefined;
          const morale = d?.brokenMorale;
          if (!outcome) outcome = total === 12 ? 'eliminated' : morale !== undefined && total === morale ? 'pinned: the rout ends here' : 'passed';
          let where: string | undefined;
          for (let j = i - 1; j >= 0 && !where; j--) {
            const f = events[j]!;
            if (f.type === 'piece.moved' && (f.payload as { id: string }).id === id) where = ((f.payload as { loc: { hex?: string } }).loc.hex ?? undefined);
          }
          out.push({
            seq: e.seq,
            kind: 'info',
            text: `  Interdiction: ${name(id)}${where ? ` entering ${hexLabel(where)}` : ''} — NMC, DR ${drText(dice)}${morale !== undefined ? ` vs broken morale ${morale}` : ''} → ${outcome}`,
          });
          break;
        }
        const entry = entryRoll(label, (p['dice'] as number[])[0]!);
        if (entry) {
          out.push({ seq: e.seq, kind: 'info', text: `${entry.force}: entry dr ${(p['dice'] as number[])[0]} (needs ${entry.need}) → ${entry.enters ? 'enters this turn' : 'does not enter this turn'}` });
          break;
        }
        // Smoke grenades: the hex and the dr that places Smoke there, and whether it did (older recordings: the dr only).
        const grenades = /^(Smoke grenades by \S+ into \S+) \(dr ≤ (-?\d+)\)$/.exec(label);
        if (grenades) {
          const dr = (p['dice'] as number[])[0]!;
          const need = Number(grenades[2]);
          out.push({ seq: e.seq, kind: 'info', text: `  ${grenades[1]}: dr ${dr} (needs ≤ ${need}) → ${dr <= need ? 'Smoke placed' : 'no Smoke'}` });
          break;
        }
        // A wound's severity dr (A17.11; SK1 3.2.1): named for the attack that caused the wound, a Sniper's with its rules.
        const wound = /^(.+): wound severity$/.exec(label);
        if (wound) {
          const cause = SNIPER_CAUSE.test(wound[1]!) ? `a ${woundCause(env, wound[1]!)}` : woundCause(env, wound[1]!);
          out.push({ seq: e.seq, kind: 'info', text: `  Wound severity dr ${(p['dice'] as number[]).join(', ')} (${cause})` });
          break;
        }
        // Leader Creation has its own line with the outcome.
        if (/Smoke|Recover|Repair|Ambush|wound/i.test(label)) {
          const dice = p['dice'] as number[];
          out.push({ seq: e.seq, kind: 'info', text: `  ${label}: ${dice.length === 2 ? `DR ${drText(dice)}` : `dr ${dice.join(', ')}`}` });
        }
        break;
      }
      case 'game.ended': {
        const r = p['result'] as { winner: string | null; reason: string };
        out.push({ seq: e.seq, kind: 'end', text: `Game over — ${r.winner ? `${sideNameOf(env, r.winner)} win` : 'draw'} (${r.reason})` });
        break;
      }
      // ---------------------------------------------------------------- SK2: Guns and ordnance
      case 'sk2.ordnance.shot': {
        const dr = p['dr'] as [number, number];
        const drm = p['drm'] as number;
        const outcome = p['outcome'] as string;
        const ammo = p['ammo'] as string | undefined;
        const notes = noteLabels(p['explain']).join(', ');
        const caseK = p['caseK'] as { th: number; hit: boolean } | undefined;
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${p['intensive'] ? 'Intensive Fire: ' : ''}${name(p['weapon'] as string)}${typeof p['helper'] === 'string' ? ` (fired by ${name(p['firer'] as string)} and ${name(p['helper'])} as a non-qualified MMC, A21.13)` : p['asLightMortar'] ? ` (fired by ${name(p['firer'] as string)} alone as a light mortar: no Multiple ROF, C9.2)` : p['asHero'] ? ` (fired by ${name(p['firer'] as string)} as a hero, as if captured and fired by an enemy crew, A15.23)` : ''} at ${hexLabel(p['target'] as string)} (${p['targetType']}${ammo && ammo !== 'HE' ? `, ${AMMO_LABEL[ammo] ?? ammo}` : ''}, range ${p['range']}): TH ${p['th']}${p['red'] ? ' (red)' : ''}, DR ${drText(dr)} ${drm >= 0 ? '+' : ''}${drm} → ${dr[0] + dr[1] + drm}: ${outcome === 'noAmmo' ? `no ${AMMO_LABEL[ammo ?? ''] ?? ammo}` : outcome === 'ch' ? 'CRITICAL HIT' : outcome === 'hit' ? 'HIT' : 'miss'}${caseK && outcome !== 'noAmmo' && outcome !== 'miss' ? `; the "?" there on TH ${caseK.th} (Case K, ASLRB A12.13): ${caseK.hit ? 'hit too' : 'not hit'}` : ''}`,
          ...(notes ? { detail: `TH DRM: ${notes}` } : {}),
          title: `${name(p['weapon'] as string)} → ${hexLabel(p['target'] as string)} · ${p['intensive'] ? 'Intensive Fire' : 'To Hit'}`,
          rows: [
            { k: 'Target', v: `${p['targetType']}${p['targetType'] === 'VTT' && typeof p['targetUnit'] === 'string' && env.state.pieces[p['targetUnit']] ? ` (${name(p['targetUnit'])})` : ''}${ammo && ammo !== 'HE' ? `, ${AMMO_LABEL[ammo] ?? ammo}` : ''}, range ${p['range']}` },
            { k: 'To Hit', v: `TH ${p['th']}${p['red'] ? ' (red)' : ''}` },
            { k: 'Roll', v: `DR ${drText(dr)}` },
            { k: 'DRM', v: `${drm >= 0 ? '+' : ''}${drm}`, mods: notes ? noteLabels(p['explain']) : ['none'] },
            { k: 'Result', v: `final DR ${dr[0] + dr[1] + drm} vs TH ${p['th']}`, out: outcome === 'noAmmo' ? `no ${AMMO_LABEL[ammo ?? ''] ?? ammo}` : outcome === 'ch' ? 'CRITICAL HIT' : outcome === 'hit' ? 'HIT' : 'miss' },
          ],
          ...losOf((p['from'] as string | undefined) ?? hexOfNow(p['weapon'] as string), p['target'] as string),
        });
        break;
      }
      case OPP_EVENT: {
        // Full ASL: Opportunity Firers designated in the PFPh (ASLRB A7.25).
        out.push({ seq: e.seq, kind: 'fire', text: oppDesignatedText(name, p['units'] as string[], p['weapons'] as string[]) });
        break;
      }
      case STRAY_HIT_EVENT: {
        // Full ASL A5.132: a Vehicle Target Type miss by less than the vehicles in the hex, and the dr for another of them.
        out.push({ seq: e.seq, kind: 'fire', text: strayHitText(p as unknown as StrayHitEvent, name) });
        break;
      }
      case 'sk2.ordnance.ammo': {
        // Depletion (SK4 6.2): the original TH DR against the Depletion Number.
        const what = AMMO_LABEL[p['ammo'] as string] ?? String(p['ammo']);
        const n = p['depletion'] as number;
        const RESULT: Record<string, string> = {
          kept: `the Gun has ${what} and may try for it again`,
          last: `the Gun has ${what} for this shot only and is now out of it`,
          never: `the Gun never had ${what} and has not fired`,
          malf: `the Gun malfunctions and is out of ${what}`,
        };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${what} depletion ${n}, original DR ${dr2(p['dr'], 'To Hit')}: ${RESULT[p['result'] as string] ?? p['result']}` });
        break;
      }
      case 'sk2.smoke.placed':
        out.push({ seq: e.seq, kind: 'fire', text: `  ☁ ${p['dispersed'] ? 'Dispersed ' : ''}${p['kind'] === 'wp' ? 'WP' : 'Smoke'} placed in ${hexLabel(p['hex'] as string)} (+${p['kind'] === 'wp' ? (p['dispersed'] ? 1 : 2) : p['dispersed'] ? 2 : 3} Hindrance)` });
        break;
      case 'sk2.ordnance.wp': {
        const mod = p['mod'] as number;
        out.push({ seq: e.seq, kind: 'fire', text: `  WP hit: ${(p['units'] as string[]).map(name).join(', ')} take a NMC${mod ? ` (${mod > 0 ? '+' : ''}${mod}${p['airBurst'] ? ', Air Burst' : p['ch'] ? ', Critical Hit: TEM added' : ': TEM subtracted'})` : ''}` });
        break;
      }
      case 'sk2.ordnance.noLos':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${name(p['weapon'] as string)} at ${hexLabel(p['target'] as string)}${p['ammo'] ? ` (${p['ammo']})` : ''}: no LOS (${p['blockedBy']}) — ${p['noAmmo'] ? 'and no ammo: it has not fired' : `the Gun has fired for nothing${p['dr'] ? ` (TH DR ${drText(p['dr'] as number[])} for breakdown, depletion and ROF)` : ''}`}`,
          ...(() => {
            const l = losOf((p['from'] as string | undefined) ?? hexOfNow(p['weapon'] as string), p['target'] as string);
            return l.los ? { los: { ...l.los, blocked: true as const } } : {};
          })(),
        });
        break;
      case 'sk2.ordnance.rof': {
        const kept = p['kept'] as boolean;
        const why = p['why'] as string | null;
        // No Multiple ROF to lose (a mortar fired as a light mortar, C9.2; a ROF lowered to none): no line.
        if (!kept && why === 'exceeded' && Number(p['rof']) === 0) break;
        // A Defensive First Fire hit leaves Residual FP, but not from a Weapon that uses Intensive Fire or
        // malfunctions (SK4 3.3.5): said here, since no counter appears.
        let shot: Record<string, unknown> | undefined;
        for (let j = i - 1; j >= 0 && !shot; j--) if (events[j]!.type === 'sk2.ordnance.shot' && (events[j]!.payload as { weapon: string }).weapon === p['weapon']) shot = events[j]!.payload as Record<string, unknown>;
        const noResidual = (why === 'intensive' || why === 'malfunction') && shot && ['first', 'subsequentFirst', 'fpf'].includes(shot['mode'] as string) && (shot['outcome'] === 'hit' || shot['outcome'] === 'ch');
        out.push({ seq: e.seq, kind: 'fire', text: `  ${name(p['weapon'] as string)} ${kept ? `keeps ROF (colored dr ${p['colored']} ≤ ${p['rof']}): it may fire again this phase` : `loses ROF${why === 'exceeded' ? `: colored dr ${p['colored']} > ${p['rof']}` : why ? `: ${gunRofLossText(why)}` : ''}`}${noResidual ? `; no Residual FP (${why === 'intensive' ? 'Intensive Fire' : 'a malfunctioned Weapon'} leaves none)` : ''}` });
        break;
      }
      case 'sk2.acquired': {
        const units = (p['units'] as string[] | undefined) ?? [];
        const what = p['type'] === 'ATT' || units.length === 0 ? `hex ${hexLabel(p['hex'] as string)}` : `${units.map(name).join(', ')} in ${hexLabel(p['hex'] as string)}`;
        out.push({ seq: e.seq, kind: 'fire', text: `  ◎ ${name(p['weapon'] as string)} acquires ${what}: -${p['level']} Acquired Target counter placed${p['level'] === 2 ? ' (flipped)' : ''}` });
        break;
      }
      case 'sk2.acq.kept': {
        // The acquired stack scattered; the firer chose where the counter stays (SK4 6.10).
        const units = (p['units'] as string[] | undefined) ?? [];
        out.push({ seq: e.seq, kind: 'info', text: `◎ ${name(p['weapon'] as string)} keeps its Acquired Target counter on ${units.length ? `${units.map(name).join(', ')} in ` : ''}${hexLabel(p['hex'] as string)} (the acquired units split up)` });
        break;
      }
      case 'sk2.gun.malf':
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${name(p['gun'] as string)} ${p['removed'] ? 'is permanently removed' : 'malfunctions'} (original DR ${dr2(p['dr'], 'To Hit')})` });
        break;
      case 'sk3.toKill': {
        const dr = p['dr'] as [number, number] | null;
        const r = p['result'] as string;
        const text = p['tk'] === null
          ? `${name(p['weapon'] as string)} hits ${name(p['target'] as string)} (${p['location']} ${p['facing']}): ${p['ammo']} has no To Kill number`
          : p['ammo'] === 'MOL'
            ? (() => {
                // Full ASL: the MOL's To Kill DR is the attack's IFT DR (ASLRB A22.612): < Final TK# a burning wreck, = eliminated.
                const total = dr![0] + dr![1];
                const out = r === 'kill' ? (total === p['finalTk'] ? 'eliminated (DR = Final TK#, ASLRB C7.5)' : 'a burning wreck (ASLRB C7.6)') : 'no effect';
                return `  MOL To Kill ${name(p['target'] as string)} (${p['location']} ${p['facing']}), thrown by ${name(p['weapon'] as string)}: TK ${p['finalTk']} (${noteLabels(p['explain']).join(', ')}), the attack's DR ${drText(dr!)} → ${out}`;
              })()
          : p['ammo'] === 'FT'
            ? (() => {
                // Full ASL: the hull or turret and its facing from the TK DR (C3.9, D3.2), DRM to the DR (C7.344); the Starter
                // Kit's HE & Flame table is always hull, side, no DRM (SK4 4.2).
                const drm = (p['drm'] as number | undefined) ?? 0;
                const aspect = p['location'] !== 'hull' || p['facing'] !== 'side' ? ` (${p['location']} ${p['facing']})` : '';
                const drmText = drm ? ` ${drm > 0 ? '+' : ''}${drm} = ${dr![0] + dr![1] + drm}` : '';
                const out = r === 'kill' ? (dr![0] + dr![1] + drm === p['finalTk'] ? 'eliminated (DR = Final TK#, ASLRB C7.5)' : 'burns') : r === 'shock' ? 'Shock' : r === 'dud' ? 'dud' : 'no effect';
                return `Flamethrower To Kill ${name(p['target'] as string)}${aspect}: TK ${p['finalTk']} (${noteLabels(p['explain']).join(', ')}), DR ${drText(dr!)}${drmText}${drm ? ` (${noteLabels(p['drmExplain']).join(', ')})` : ''} → ${out}`;
              })()
          : `To Kill ${name(p['target'] as string)}: ${p['location']} ${p['facing']} AF ${p['af']}, ${p['ammo']}${p['ch'] ? ' CH ×2' : ''} TK ${p['modifiedTk']} − ${p['af']} = ${p['finalTk']}, DR ${drText(dr!)} → ${
              r === 'kill' ? 'destroyed' : r === 'immobilized' ? 'Immobilized' : r === 'shock' ? 'Shock' : r === 'stun' ? (p['stunned'] === 'STUN' ? 'STUN' : 'Stun') : r === 'possibleShock' ? `Possible Shock (${p['shocked'] ? 'Shocked' : 'crew holds'})` : r === 'dud' ? 'dud' : 'no effect'
            }`;
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'sk3.vehicle.wrecked':
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['vehicle'] as string)} is destroyed (${p['by']})` });
        break;
      case 'sk3.paatc': {
        const dr = p['dr'] as [number, number];
        const reason = p['reason'] as string;
        out.push({ seq: e.seq, kind: 'check', text: `${name(p['unit'] as string)} PAATC vs ${name(p['vehicle'] as string)} (${reason === 'advance' ? 'to advance in' : reason === 'dc' ? 'to place the DC' : 'CC Reaction Fire'}; morale ${p['morale']}): DR ${drText(dr)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''} → ${p['passed'] ? 'passes' : 'fails: pinned'}`, detail: noteLabels(p['explain']).join(', ') });
        break;
      }
      case 'sk3.cc.vsVehicle': {
        const dr = p['dr'] as [number, number];
        const r = p['result'] as string;
        const who = (p['attackers'] as string[]).map(name).join(' + ');
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${p['reaction'] ? 'CC Reaction Fire: ' : 'CC: '}${who} vs ${name(p['vehicle'] as string)}: CCV ${p['ccv']}, DR ${drText(dr)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${p['third'] !== undefined ? `, third die ${p['third']}` : ''} → ${r === 'eliminated' ? 'DESTROYED' : r === 'immobilized' ? 'Immobilized' : r === 'casualtyReduction' ? 'original 12: Casualty Reduction for the attacker' : 'no effect'}`,
          detail: [...noteLabels(p['explain']), ...noteLabels(p['drmExplain'])].join(', '),
        });
        break;
      }
      // Full ASL Close Combat: the announcements, the withdrawals and what they met (ASLRB A11.2, A11.16, A11.21, A11.22, A11.41, A11.8).
      case 'asl.cc.announced': {
        const w = p['withdraw'] as string[];
        const forced = p['forced'] as string[];
        const solo = p['solo'] as string[];
        const dropped = p['dropped'] as string[];
        const parts = [
          ...w.map((u) => `${name(u)} ${forced.includes(u) ? 'is broken and must Withdraw from Melee (A11.16)' : 'will attempt to Withdraw from Melee (A11.2)'}`),
          ...solo.map((u) => `${name(u)} attacks alone (A11.14)`),
          ...(dropped.length ? [`dropped in the Location to stay within the IPC: ${dropped.map(name).join(', ')} (A11.21, A4.43)`] : []),
        ];
        out.push({ seq: e.seq, kind: 'cc', text: `CC in ${ccLoc(p['hex'] as string)}, ${sideNameOf(env, p['side'] as string)} announces: ${parts.join('; ')}` });
        break;
      }
      case 'asl.cc.infiltration': {
        const units = (p['units'] as string[]).map(name).join(', ');
        out.push({ seq: e.seq, kind: 'cc', text: `Original ${p['dr']}: Infiltration (A11.22) in ${hexLabel(p['hex'] as string)}: ${sideNameOf(env, p['side'] as string)} may withdraw ${units} at once` });
        break;
      }
      case 'asl.cc.withdrew': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const why = { announced: 'Withdrawal from Melee (A11.2)', broken: 'Withdrawal from Melee, broken (A11.16)', infiltration: 'Infiltration (A11.22)', ambush: 'Ambush Withdrawal (A11.41)', street: 'back from Street Fighting (A11.8)' }[p['reason'] as string] ?? 'Withdrawal';
        const to = hexLabel(p['to'] as string);
        const dropped = (p['dropped'] as string[] | undefined) ?? [];
        const text =
          p['outcome'] === 'hidden'
            ? `${units} withdrew into ${to}, where a hidden enemy unit was: eliminated (A11.21)${(p['revealed'] as string[] | undefined)?.length ? `; ${(p['revealed'] as string[]).map(name).join(', ')} placed on the map` : ''}`
            : p['outcome'] === 'mines'
              ? `${units}: the minefield's exit attack stops the withdrawal to ${to} (B28.412)`
              : `${units} ${p['reason'] === 'street' ? 'returned' : 'withdrew'} to ${to}: ${why}`;
        out.push({ seq: e.seq, kind: 'cc', text: `${text}${dropped.length ? ` (left behind: ${dropped.map(name).join(', ')})` : ''}` });
        break;
      }
      case 'asl.cc.failureToRout': {
        out.push({ seq: e.seq, kind: 'cc', text: `${(p['units'] as string[]).map(name).join(', ')} in ${hexLabel(p['hex'] as string)}: broken, could not Withdraw from Melee: eliminated for Failure to Rout (A11.16)` });
        break;
      }
      case 'asl.cc.swLoss': {
        if (!p['lost'] && p['dr'] === undefined) break;
        out.push({ seq: e.seq, kind: 'cc', text: `${name(p['sw'] as string)} ${p['lost'] ? 'eliminated' : 'survives'} with ${name(p['unit'] as string)} (colored dr ${p['colored']}, dr ${p['dr']} ${p['lost'] ? '≤' : '>'} Kill ${p['kill']}; A11.13)` });
        break;
      }
      case 'asl.street.reaction': {
        out.push({ seq: e.seq, kind: 'cc', text: `${name(p['unit'] as string)} Street Fights ${name(p['vehicle'] as string)} in ${hexLabel(p['road'] as string)} from ${hexLabel(p['from'] as string)} (CC Reaction Fire, A11.8)${p['stays'] ? ': on the Wire there it stays' : ', and goes back'}` });
        break;
      }
      case 'sk3.dcPlacement': {
        const dr = p['dr'] as [number, number];
        const r = p['result'] as string;
        out.push({ seq: e.seq, kind: 'fire', text: `${p['thrown'] ? `Thrown DC Position DR vs ${name(p['vehicle'] as string)} (ASLRB C7.346)` : `DC placement vs ${name(p['vehicle'] as string)}`}: DR ${drText(dr)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''} = ${p['final']} → ${r === 'armor' ? (p['aerialAf'] !== undefined ? `Optimally Positioned: against the Aerial AF ${p['aerialAf']} (TK 16, ASLRB C7.346)` : 'against the armor (TK 16)') : r === 'crew' ? 'a full-strength attack on the CE crew only' : 'Area Fire on the other units in the Location: the AFV is spared'}`, detail: noteLabels(p['explain']).join(', ') });
        break;
      }
      case 'sk3.vehicle.status': {
        const st = p['status'] as string;
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['vehicle'] as string)} ${st === 'immobilized' ? 'is Immobilized' : st === 'shock' ? 'is Shocked' : st === 'stun' ? 'is Stunned' : st === 'STUN' ? 'is STUNNED and Recalled' : st === 'bu' ? 'Buttons Up' : st} (${p['by']})` });
        break;
      }
      case 'sk3.vehicle.check': {
        const dr = p['dr'] as [number, number];
        out.push({ seq: e.seq, kind: 'check', text: `${name(p['vehicle'] as string)} crew ${p['kind']} (morale ${p['morale']}${p['mod'] ? `, +${p['mod']}` : ''}): DR ${drText(dr)} → ${p['passed'] ? 'passes' : 'fails'}` });
        break;
      }
      case 'sk3.collateral': {
        const dr = p['dr'] as [number, number];
        const res = p['result'] as IftResult;
        out.push({ seq: e.seq, kind: 'fire', text: `Collateral Attack on the crew of ${name(p['target'] as string)}: ${p['column']} column, DR ${drText(dr)} +${p['drm']} CE → ${res.kind === 'none' ? 'no effect' : res.kind === 'MC' ? `${res.n}MC` : res.kind === 'K' ? `K/${res.n}` : res.kind === 'KIA' ? `${res.n ?? ''}KIA` : res.kind}` });
        break;
      }
      case 'sk3.areaHit': {
        const eff = p['effect'] as string;
        if (p['spared']) {
          out.push({ seq: e.seq, kind: 'fire', text: `${name(p['vehicle'] as string)} takes an Area Target Type ${p['location']} hit: ${p['spared'] as string}` });
          break;
        }
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['vehicle'] as string)} takes an Area Target Type ${p['location']} hit: ${eff === 'kill' ? 'destroyed' : eff === 'shock' ? 'Shock' : eff === 'immobilized' ? 'Immobilized' : 'no effect on the AFV'}` });
        break;
      }
      case 'asl.hd.hullHit':
        out.push({ seq: e.seq, kind: 'fire', text: `  hull hit on ${name(p['target'] as string)}: no effect, it is Hull Down ${p['kind'] === 'trench' ? 'beneath the trench (ASLRB B27.52, D4.2)' : 'behind the roadblock (ASLRB B9.36, D4.2)'}` });
        break;
      case 'asl.hd.chosen':
        if (p['choice']) out.push({ seq: e.seq, kind: 'info', text: `${name(p['vehicle'] as string)}: ${p['choice'] === 'tem' ? 'the in-hex TEM is taken instead of Hull Down for this shot (ASLRB B9.36, D4.2)' : 'Hull Down for this shot (ASLRB B9.36, D4.2)'}` });
        break;
      case 'asl.manhandle.ti':
        out.push({ seq: e.seq, kind: 'move', text: `  ${(p['units'] as string[]).map(name).join(', ')} TI for the rest of the Player Turn: the pushing has ended (ASLRB C10.3, A4.8)` });
        break;
      case 'sk3.vehicle.recuperation': {
        const r = p['result'] as string;
        out.push({ seq: e.seq, kind: 'check', text: `${name(p['vehicle'] as string)} ${p['from'] === 'uk' ? 'Unconfirmed Kill' : 'Shock'} recuperation dr ${p['dr']}: ${r === 'recovered' ? 'recovers' : r === 'uk' ? 'flips to Unconfirmed Kill' : 'is a wreck'}` });
        break;
      }
      case 'sk3.vehicle.smoke': {
        const dr = p['dr'] as [number, number];
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} ${p['kind']}${p['n']} smoke: DR ${drText(dr)}${(p['drm'] as number) ? ` +${p['drm']}` : ''} → ${p['placed'] ? `Dispersed Smoke in ${hexLabel(p['hex'] as string)}` : 'no smoke'}` });
        break;
      }
      case 'sk3.vehicle.motionAttempt':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} Motion attempt: dr ${p['dr']} vs ${p['mp']} MP in its LOS → ${p['success'] ? 'in Motion' : 'fails'}` });
        break;
      case 'sk3.vehicle.move': {
        const v = name(p['vehicle'] as string);
        const kind = p['kind'] as string;
        const text =
          kind === 'begin' ? `${v} begins its move stopped, without starting` :
          kind === 'start' ? (p['mp'] === 0 ? `${v} moves on in Motion (no start MP)` : `${v} starts (${p['mp']} MP)`) :
          kind === 'restart' ? `${v} starts again (1 MP)` :
          kind === 'stop' ? `${v} stops${(p['mp'] as number) > 0 ? ' (1 MP)' : ''}` :
          kind === 'delay' ? `${v} delays ${p['mp']} MP` :
          kind === 'turn' ? `${v} turns its hull ${p['spines']} hexspine${(p['spines'] as number) === 1 ? '' : 's'} (${p['mp']} MP)` :
          kind === 'turret' ? `${v} points its turret` :
          kind === 'motion' ? `${v} ends its move in Motion` : `${v} ends its move`;
        out.push({ seq: e.seq, kind: 'move', text });
        break;
      }
      case 'sk3.vehicle.motionTurn': {
        const v = name(p['vehicle'] as string);
        const n = p['spines'] as number;
        out.push({ seq: e.seq, kind: 'move', text: p['kind'] === 'hull' ? `${v} turns its hull ${n} hexspine${n === 1 ? '' : 's'} in Motion (free)` : `${v} points its turret (in Motion)` });
        break;
      }
      case 'sk3.vehicle.reliability': {
        const dr = p['dr'] as [number, number];
        const r = p['result'] as string;
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} Mechanical Reliability DR ${drText(dr)}: ${r === 'ok' ? 'runs' : r === 'stall' ? `stalls, ${p['wasted']} MP wasted (Russian Vehicle Note M)` : 'breaks down: Immobilized'}` });
        break;
      }
      case 'asl.mol.check': {
        const notes = (p['notes'] as string[]).join(', ');
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${name(p['unit'] as string)} MOL Check${p['use'] === 'kindle' ? ' (Kindling)' : ''}: dr ${p['dr']}${p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']} = ${p['final']}` : ''} (final 1-3 has a MOL, ASLRB A22.611) → ${
            !p['passed'] ? (p['use'] === 'kindle' ? 'no MOL: the attempt goes on with no DRM (ASLRB A22.613)' : p['noAttack'] ? 'no MOL and no attack: a HS, crew or SMC that fails may not attack at all (ASLRB A22.611)' : p['use'] === 'afv' ? 'no MOL: the attack, less the MOL\'s 4 FP, is made on every non-armored unit in the Location (ASLRB A22.612)' : 'no MOL') : p['use'] === 'kindle' ? 'MOL: +2 to its Kindling DR (ASLRB A22.613)' : p['use'] === 'afv' ? 'MOL: the attack\'s DR is its To Kill DR vs the AFV (ASLRB A22.612)' : 'MOL: +4 FP'
          }`,
          ...(notes ? { detail: notes } : {}),
        });
        break;
      }
      case 'asl.dc.throw': {
        const v = p['vehicle'] as string | undefined;
        const at = `${hexLabel(p['target'] as string)}${v ? ` at ${name(v)}` : ''}`;
        const drm = v ? `the Position DR +2${p['afph'] ? ' +1 (AFPh)' : ''}` : `+2${p['afph'] ? ' +1 (AFPh)' : ''}`;
        const second = p['throwerAttack'] ? `; then its own Location ${hexLabel(p['from'] as string)}, +3${p['afph'] ? ' +1' : ''}` : `; its own Location is not attacked: ${String(p['throwerSpared'] ?? '')}`;
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['thrower'] as string)} Throws a DC at ${at} (${FIRE_MODE_NAME[p['mode'] as string] ?? 'Fire'}; X# ${p['x']}): ${drm}${second} (ASLRB A23.6)` });
        break;
      }
      case 'asl.dc.malfunction': {
        const on = p['on'] === 'toKill' ? 'To Kill DR' : 'DR';
        out.push({ seq: e.seq, kind: 'fire', text: `  The Thrown DC malfunctions: ${on} ${drText(p['dr'] as [number, number])} ≥ X# ${p['x']}; it is removed without detonating, and nothing is attacked (ASLRB A23.4)` });
        break;
      }
      case 'asl.dc.set': {
        const lead = p['leader'] ? `, ${name(p['leader'] as string)} assisting` : '';
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['setter'] as string)} Sets a DC in ${locText(p['loc'] as string)}${lead}: all of its MF (${p['mf']}) as Hazardous Movement (ASLRB A23.7, A4.62)` });
        break;
      }
      case 'asl.dc.setDr': {
        const who = name(p['setter'] as string);
        if (p['why']) {
          out.push({ seq: e.seq, kind: 'move', text: `  ${who} was ${String(p['why'])} before its dr: the DC is not Set (ASLRB A23.7)` });
          break;
        }
        if (p['dr'] === undefined) {
          out.push({ seq: e.seq, kind: 'move', text: `  Set DC dr: ${p['set'] ? 'the DC is Set' : 'the DC is not Set'} (ASLRB A23.7)` });
          break;
        }
        const drm = p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']} (${name(p['leader'] as string)})` : '';
        out.push({ seq: e.seq, kind: 'move', text: `  Set DC dr ${p['dr']}${drm} vs US# ${p['us']}: ${p['set'] ? 'the DC is Set' : 'the DC is not Set; it stays with its unit'} (ASLRB A23.7)` });
        break;
      }
      case 'asl.dc.setPlaced': {
        const recs = (p['records'] as { dc: string; loc: string; detonator?: string; hidden: boolean }[]) ?? [];
        for (const r of recs) {
          const det = r.detonator ? `; detonator ${name(r.detonator)}` : '';
          const how = p['ssr'] ? `Set before play${r.hidden ? ', hidden' : ''}` : 'Set';
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ Set DC in ${locText(r.loc)}: ${how}${det} (ASLRB A23.7)` });
        }
        break;
      }
      case 'asl.dc.setRemoved':
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ Set DC in ${locText(p['loc'] as string)} removed: ${String(p['reason'] ?? '')} (ASLRB A23.72)` });
        break;
      case 'asl.dc.setRevealed': {
        const r = p['record'] as { loc: string } | null;
        if (r) out.push({ seq: e.seq, kind: 'info', text: `  ▣ A hidden Set DC in ${locText(r.loc)} is revealed (${p['reason'] === 'search' ? 'Searching' : 'its detonation'}; ASLRB A23.72)` });
        break;
      }
      case 'asl.dc.detonate': {
        const det = p['detonator'] as string | undefined;
        const who = det ? `${name(det)}${p['from'] ? ` (${locText(p['from'] as string)})` : ''}` : 'its detonator';
        const drm = p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : '';
        const vs = p['morale'] !== undefined ? ` vs ${p['morale']}` : '';
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${who} detonates the Set DC in ${locText(p['loc'] as string)} (${FIRE_MODE_NAME[p['mode'] as string] ?? 'Fire'}): NTC DR ${drText(p['dr'] as [number, number])}${drm}${vs} — ${p['passed'] ? 'passed: it detonates' : 'failed: no detonation; the attempt was its use of a SW'} (ASLRB A23.7)`,
        });
        break;
      }
      case 'asl.dc.setMalfunction': {
        const n = p['enemies'] as number;
        out.push({ seq: e.seq, kind: 'fire', text: `  The Set DC malfunctions: DR ${drText(p['dr'] as [number, number])}${n ? ` +${n} (enemy Infantry unit${n === 1 ? '' : 's'} there)` : ''} ≥ X# ${p['x']}; it is removed without detonating (ASLRB A23.7)` });
        break;
      }
      case 'asl.dc.setDestruction':
        out.push({ seq: e.seq, kind: 'fire', text: `  Random SW Destruction of the Set DC in ${locText(p['loc'] as string)}: dr ${p['dr']} on the ${p['column']} column: ${p['destroyed'] ? `${String(p['result'])}, eliminated` : 'it survives'} (ASLRB A9.74, A23.72)` });
        break;
      case 'asl.dc.detonator': {
        const d = p['detonator'] as string | null;
        const c = p['choose'] as string[] | undefined;
        const text = c
          ? `  Set DC detonator Deployed: record which HS keeps the ability, ${c.map((h) => name(h)).join(' or ')} (Q&A to ASLRB A23.7)`
          : d
            ? `  Set DC detonator recorded: ${name(d)} (Q&A to ASLRB A23.7)`
            : '  The Set DC has no detonator any more: the ability is never transferred (Q&A to ASLRB A23.7)';
        out.push({ seq: e.seq, kind: 'info', text });
        break;
      }
      case 'asl.mol.noIft':
        molNoIft.set(p['target'] as string, p['vehicle'] as string);
        break;
      case 'asl.mol.tkNegated':
        out.push({ seq: e.seq, kind: 'fire', text: `  MOL coloured dr 6: ${name(p['thrower'] as string)}'s To Kill attempt is negated, and no Collateral Attack (ASLRB A22.612)` });
        break;
      case 'asl.mol.coloured': {
        const f = p['flame'] as { loc: string; white: number; drm: number; explain: string[]; placed: boolean } | null;
        const flame = f ? (f.placed ? `; a Flame in ${locText(f.loc)}` : `; no Flame in ${locText(f.loc)} (white dr ${f.white}${f.drm ? ` ${f.drm} = ${f.white + f.drm}` : ''}${f.explain.length ? `: ${f.explain.join(', ')}` : ''})`) : '';
        const what = p['colored'] === 6 ? `${name(p['thrower'] as string)}'s FP and the MOL voided${p['breaks'] ? `, ${name(p['thrower'] as string)} breaks` : ' (berserk: unaffected)'}` : 'the MOL sets the target alight';
        out.push({ seq: e.seq, kind: 'fire', text: `  MOL coloured dr ${p['colored']}: ${what}${flame} (ASLRB A22.6111)` });
        break;
      }
      case 'sk3.pf.check': {
        const r = p['result'] as string;
        const notes = (p['notes'] as string[]).join(', ');
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${name(p['unit'] as string)} Panzerfaust check: dr ${p['dr']}${p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']} = ${p['final']}` : ''} (final 1-3 finds a PF) → ${r === 'pf' ? 'has a PF and fires it' : r === 'none' ? 'no PF' : r === 'pinned' ? 'no PF, pinned (original 6)' : 'no PF, broken (original 6 while pinned)'}`,
          ...(notes ? { detail: notes } : {}),
        });
        break;
      }
      case 'ssr.radioless': {
        const dr = p['dr'] as [number, number];
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} radioless${p['rule'] ? ` (${p['rule']})` : ''}: DR ${drText(dr)} vs ≤ ${p['need']} → ${p['ok'] ? 'may leave its hex this MPh' : 'may not leave its hex this MPh'}` });
        break;
      }
      case 'ssr.immobilization.dr': {
        const dr = p['dr'] as [number, number];
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} enters ${hexLabel(p['hex'] as string)}${p['rule'] ? ` (${p['rule']})` : ''}: DR ${drText(dr)} vs ≥ ${p['atLeast']} → ${p['immobilized'] ? 'Immobilized' : 'carries on'}` });
        break;
      }
      case 'ssr.sniper.attack': {
        out.push({ seq: e.seq, kind: 'fire', text: `Sniper attack${p['rule'] ? ` (${p['rule']})` : ''} on ${hexLabel(p['hex'] as string)}: dr ${p['dr']}${p['target'] ? ` → ${name(p['target'] as string)}: ${p['effect']}` : ' → no effect'}` });
        break;
      }
      case 'ssr.oba.contact': {
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${p['label']} (${p['rule']}): ${name(p['observer'] as string)} calls a fire mission on ${hexLabel(p['hex'] as string)}: dr ${p['dr']} vs ≤ ${p['need']} → ${p['contact'] ? `contact, it lands at the start of the AFPh (${p['left']} left)` : 'no contact'}`,
        });
        break;
      }
      case 'ssr.oba.noLos':
        out.push({ seq: e.seq, kind: 'fire', text: `${p['label']} (${p['rule']}): ${name(p['observer'] as string)} calls a fire mission on ${hexLabel(p['hex'] as string)} but has no LOS to it: no contact, this phase's attempt is spent` });
        break;
      case 'ssr.oba.landed': {
        const dirs = ['north', 'north-east', 'south-east', 'south', 'south-west', 'north-west'];
        const dist = p['distance'] as number;
        const where = dist === 0 ? `on target in ${hexLabel(p['target'] as string)}` : `${dist} hex${dist === 1 ? '' : 'es'} ${dirs[(p['direction'] as number) - 1] ?? ''} of ${hexLabel(p['target'] as string)}, ${p['landing'] ? `in ${hexLabel(p['landing'] as string)}` : 'off the map'}`;
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${p['label']} (${p['rule']}) lands: dr ${p['dr']} ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}${p['direction'] ? `, direction dr ${p['direction']}` : ''} → ${where}; every unit in it and the six hexes around is attacked`,
        });
        break;
      }
      case 'ssr.stuka.attack': {
        const dr = p['dr'] as [number, number];
        const afv = (p['afv'] as { vehicle: string; final: number; result: string; tk?: number; tkDr?: [number, number] }[]).map((v) => `${name(v.vehicle)} (Final ${v.final}${v.tkDr ? `, To Kill ${drText(v.tkDr)} vs ${v.tk}` : ''}): ${v.result}`);
        out.push({ seq: e.seq, kind: 'fire', text: `Stuka attack${p['rule'] ? ` (${p['rule']})` : ''} on ${hexLabel(p['hex'] as string)}: To Hit DR ${drText(dr)}${p['infantry'] ? ' → hits the Infantry' : ''}${afv.length ? ` · ${afv.join(' · ')}` : ''}` });
        break;
      }
      case 'ssr.secret-sw.revealed': {
        const why = { fired: 'fires it', broken: 'is broken', enemy: 'is found by an enemy unit', unpossessed: 'no longer holds it' }[p['reason'] as string] ?? '';
        out.push({ seq: e.seq, kind: 'move', text: `${p['holder'] ? name(p['holder'] as string) : 'A unit'} revealed to possess ${name(p['weapon'] as string)}${why ? ` (${why})` : ''}` });
        break;
      }
      case 'ssr.dig-in.hullHit':
        out.push({ seq: e.seq, kind: 'fire', text: `  hull hit on the dug-in ${name(p['target'] as string)}${p['rule'] ? ` (${p['rule']})` : ''}: a miss` });
        break;
      case 'sk3.vehicle.bog': {
        const dr = p['dr'] as [number, number];
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} Bog Check in ${hexLabel(p['hex'] as string)}: DR ${drText(dr)} ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']} → ${p['bogged'] ? 'bogged' : 'passes'}`, detail: noteLabels(p['explain']).join(', ') });
        break;
      }
      case 'sk3.vehicle.unbog': {
        const r = p['result'] as string;
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} Bog removal: colored ${p['colored']} × white ${p['white']} → ${r === 'freed' ? `freed (${p['mp']} MP to start)` : r === 'mired' ? 'Mired' : 'Immobilized'}` });
        break;
      }
      case 'sk3.vehicle.ce':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} ${p['ce'] ? 'goes Crew Exposed' : 'Buttons Up'}` });
        break;
      case 'sk2.gun.ca': {
        const reason = p['reason'] as string;
        if (reason === 'setup') break;
        out.push({ seq: e.seq, kind: 'info', text: `  ↻ ${name(p['gun'] as string)} turns ${p['spines']} hexspine${p['spines'] === 1 ? '' : 's'}${reason === 'fire' ? ' to fire' : reason === 'noAmmo' ? ' back: no ammo, so it never turned' : reason === 'manhandle' ? ' as it is pushed' : ' (end of the fire phase: it cannot move this Player Turn)'}` });
        break;
      }
      case 'sk3.vehicle.faced': {
        const parts = [p['vca'] !== undefined ? 'its hull' : '', p['tca'] !== undefined ? 'its turret' : ''].filter(Boolean).join(' and ');
        out.push({ seq: e.seq, kind: 'info', text: `  ↻ ${name(p['vehicle'] as string)} turns ${parts} without MP (end of the fire phase: it fires no more this phase${p['noMove'] ? ' and does not move this Player Turn' : ''})` });
        break;
      }
      case 'sk2.gun.captured':
        out.push({ seq: e.seq, kind: 'info', text: `  ⚑ ${name(p['gun'] as string)} captured by ${name(p['by'] as string)}` });
        break;
      case 'sk2.gun.destroyed':
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${name(p['gun'] as string)} destroyed (${p['reason']})` });
        break;
      case 'sk2.gun.manhandle': {
        const ok = p['outcome'] as string;
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `${name(p['gun'] as string)} manhandled toward ${hexLabel(p['to'] as string)}: DR ${dr2(p['dr'], `Manhandle ${p['gun']}`)} ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']} vs M${p['m']} — ${ok === 'moved' ? 'moved on' : ok === 'stopped' ? 'moved and stopped' : 'did not move'}`,
          detail: noteLabels(p['explain']).join(', '),
        });
        break;
      }
      case 'sk1.exited':
        // Full ASL A26.23: a prisoner leaving with its Guard is the captor's Exit VP; at the end the prisoner rows count again.
        if (p['double']) out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${name(p['unit'] as string)}, exited as a prisoner, counts again at the end (${p['vp']} VP, A26.23)` });
        else if (p['prisoner']) out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${name(p['unit'] as string)} leaves the map as a prisoner of ${name(p['guard'] as string)} (${p['vp']} Exit VP to its captor, double at the end, A26.23)` });
        else out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${name(p['unit'] as string)} exits the map${(p['vp'] as number) > 0 ? ` (${p['vp']} VP)` : ''}` });
        break;
      case 'asl.escort.off': {
        // Full ASL A20.53: a Guard escorting its prisoners off its Friendly Board Edge.
        const n = (p['prisoners'] as string[]).length;
        const edge = ({ N: 'north', E: 'east', S: 'south', W: 'west' } as Record<string, string>)[p['edge'] as string] ?? (p['edge'] as string);
        for (const u of p['units'] as string[]) out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${name(u)} escorts ${n} prisoner${n === 1 ? '' : 's'} off the ${edge} edge: not eliminated, the prisoners still captured (A20.53)` });
        break;
      }
      case 'asl.escort.entered': {
        // Full ASL A20.53: an edge through which enemy units have entered is no longer a Friendly Board Edge.
        const edges = (p['edges'] as string[]).map((x) => ({ N: 'north', E: 'east', S: 'south', W: 'west' } as Record<string, string>)[x] ?? x).join(' and ');
        out.push({ seq: e.seq, kind: 'move', text: `  Enemy units have entered through the ${edges} edge: no longer a Friendly Board Edge of the ${sniperSide(p['side'])} (A20.53)` });
        break;
      }
      case 'sk4.usmc.deploy': {
        const halves = p['halves'] as string[] | undefined;
        out.push({ seq: e.seq, kind: 'check', text: `  NTC ${asDef(p['unit'] as string, p['from'] as string | undefined)} to deploy: DR ${drText(p['dr'] as number[])}${p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''} vs ${p['morale']} — ${p['passed'] ? `passed: two ${halves ? name(halves[0]!) : 'half-squads'}` : 'failed (SK4 8.4)'}` });
        break;
      }
      case 'asl.deploy': {
        // Full ASL A1.31: the leader-directed NTC.
        const from = counters[p['from'] as string];
        const to = counters[p['to'] as string];
        const drm = p['drm'] as number;
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ⇉ ${asDef(p['unit'] as string, p['from'] as string)}${p['offboard'] ? ' (offboard)' : ''} deploys under ${name(p['leader'] as string)}: NTC ${drText(p['dr'] as number[])} ${drm >= 0 ? '+' : ''}${drm} vs ${p['morale']} — ${p['passed'] ? `passed: two ${to ? defLabel(to) : 'half-squads'}` : `failed: ${from ? defLabel(from) : 'the squad'} and ${name(p['leader'] as string)} take no other action this RPh`} (ASLRB A1.31)`,
        });
        break;
      }
      // Full ASL movement options (ASLRB A4.134, A4.5, A4.63, A4.15–A4.152, A8.312).
      case 'asl.move.minimum':
        out.push({ seq: e.seq, kind: 'info', text: `  ${(p['units'] as string[]).map(name).join(', ')} ${(p['units'] as string[]).length > 1 ? 'make' : 'makes'} a Minimum Move into ${hexLabel(String(p['to']))} (${p['cost']} MF): pinned and CX once the First Fire at it is over (ASLRB A4.134)` });
        break;
      case 'asl.move.doubleTime':
        out.push({ seq: e.seq, kind: 'info', text: `  » ${(p['units'] as string[]).map(name).join(', ')}: Double Time (+1 MF): CX (ASLRB A4.5)` });
        break;
      case 'asl.move.dash':
        out.push({ seq: e.seq, kind: 'info', text: `  ⇢ ${(p['units'] as string[]).map(name).join(', ')} ${(p['units'] as string[]).length > 1 ? 'Dash' : 'Dashes'} from ${hexLabel(String(p['from']))} across ${hexLabel(String(p['road']))} to ${hexLabel(String(p['to']))} (ASLRB A4.63)` });
        break;
      case 'asl.ovr.ntc': {
        const rolls = p['rolls'] as { unit: string; dr: number[]; drm: number; morale: number; passed: boolean }[];
        for (const r of rolls)
          out.push({ seq: e.seq, kind: 'check', text: `  ⚔ OVR NTC ${name(r.unit)}${p['by'] === 'leader' ? ' (for his stack)' : ''}: ${drText(r.dr)}${r.drm ? ` ${r.drm > 0 ? '+' : ''}${r.drm}` : ''} vs ${r.morale} — ${r.passed ? 'passes' : 'fails: no more movement or action this phase (ASLRB A10.1)'} (ASLRB A4.15)` });
        break;
      }
      case 'asl.ovr.answer':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(String(p['smc']))} ${p['choice'] === 'stay' ? 'stays to fight the overrun' : 'slips away from the overrun'} (ASLRB A4.151)` });
        break;
      case 'asl.ovr.slipped':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(String(p['smc']))} slips away to ${hexLabel(String(p['to']))}, free of fire (ASLRB A4.151)` });
        break;
      case 'asl.tpbf.mandatory':
        out.push({ seq: e.seq, kind: 'info', text: `  Mandatory TPBF in ${hexLabel(String(p['hex']))}: ${[...(p['units'] as string[]), ...(p['sw'] as string[])].map(name).join(', ')} (ASLRB A8.312)` });
        break;
      case 'asl.ovr.cc': {
        const goOn = p['goOn'] as string[];
        const outcome = p['outcome'] === 'eliminated' ? `${name(String(p['smc']))} is eliminated; ${goOn.length ? `${goOn.map(name).join(', ')} may move on with the MF left` : 'nobody moves on'}` : p['outcome'] === 'melee' ? `${name(String(p['smc']))} survives: Melee, CC again in the CCPh` : `${name(String(p['smc']))} survives`;
        out.push({ seq: e.seq, kind: 'info', text: `  CC in the MPh in ${hexLabel(String(p['loc']))}: ${outcome} (ASLRB A4.152)` });
        break;
      }
      case 'asl.recombined': {
        const to = counters[p['to'] as string];
        const from = counters[p['from'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  ⇇ two ${from ? defLabel(from) : 'half-squads'} recombine into ${to ? defLabel(to) : name(p['squad'] as string)} under ${name(p['leader'] as string)}: no casualty (ASLRB A1.32)` });
        break;
      }
      case 'sk4.usmc.recombined':
        out.push({ seq: e.seq, kind: 'info', text: `  ⇇ ${name(p['squad'] as string)}: two half-squads recombine under ${name(p['leader'] as string)} (SK4 8.4.1)` });
        break;
      case 'sk4.banzai.declared':
        if (p['vehicle']) {
          out.push({ seq: e.seq, kind: 'move', text: `  ! Banzai! ${name(p['leader'] as string)} charges alone at ${name(p['vehicle'] as string)} in ${hexLabel(p['target'] as string)} with its DC (SSR 2: in its hex after Defensive First Fire, a CC attack at CCV 5, -3)` });
          break;
        }
        out.push({ seq: e.seq, kind: 'move', text: `  ! Banzai! ${name(p['leader'] as string)} leads ${(p['units'] as string[]).filter((u) => u !== p['leader']).map(name).join(', ')} at ${hexLabel(p['target'] as string)} (SK4 8.1.8.6: 8 MF, +1 morale, one hex per Impulse)` });
        break;
      case 'sk4.banzai.step':
        out.push({ seq: e.seq, kind: 'move', text: `  ➜ ${name(p['unit'] as string)} charges ${hexLabel(p['from'] as string)} → ${hexLabel(p['to'] as string)} (${p['cost']} MF, Impulse ${p['impulse']})` });
        break;
      case 'sk4.banzai.impulse':
        if ((p['mf'] as number) > 0) out.push({ seq: e.seq, kind: 'info', text: `  Impulse ${p['impulse']} over: every Banzai unit is charged ${p['mf']} MF; the defender may fire at each Banzai hex` });
        else out.push({ seq: e.seq, kind: 'info', text: `  Banzai Impulse ${p['impulse']}: ${(p['units'] as string[]).map(name).join(', ')} each move one hex, then the defender may fire (SK4 8.1.8.6)` });
        break;
      case 'sk4.banzai.out':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} leaves the Banzai Charge: ${p['why']}` });
        break;
      case 'sk4.banzai.tpbf':
        out.push({ seq: e.seq, kind: 'fire', text: `  ✹ ${(p['firers'] as string[]).map(name).join(', ')} must fire Triple Point Blank at ${name(p['unit'] as string)} entering ${hexLabel(p['hex'] as string)} (SK4 8.1.8.7)` });
        break;
      case 'sk4.banzai.ended':
        out.push({ seq: e.seq, kind: 'info', text: `  The Banzai Charge is over` });
        break;
      case 'asl.sewer.state':
        break;
      case 'asl.humanWave.declared':
        out.push({ seq: e.seq, kind: 'move', text: `  ! Human Wave! ${name(p['leader'] as string)} leads ${(p['units'] as string[]).filter((u) => u !== p['leader']).map(name).join(', ')} from ${(p['hexes'] as string[]).map(hexLabel).join(', ')} at ${hexLabel(p['target'] as string)} (ASLRB A25.23: 8 MF, +1 Morale, Lax, one Location per Impulse)` });
        break;
      case 'asl.humanWave.impulse':
        out.push({ seq: e.seq, kind: 'info', text: `  Human Wave Impulse ${p['impulse']}: ${(p['units'] as string[]).map(name).join(', ')} each act once, then the defender may fire at each Location (ASLRB D14.31, D14.32)` });
        break;
      case 'asl.humanWave.impulseEnded':
        out.push({ seq: e.seq, kind: 'info', text: `  Impulse ${p['impulse']} over: every HW Unit is charged ${p['mf']} MF (ASLRB D14.31)` });
        break;
      case 'asl.humanWave.step': {
        const how = p['kind'] === 'wire' ? 'tries to get beneath the Wire in' : p['kind'] === 'above' ? 'climbs out of the entrenchment in' : p['kind'] === 'below' ? 'goes beneath the entrenchment in' : null;
        const why = p['only'] ? ', its only option' : '';
        const forced = p['forced'] ? ', forced toward the enemy (ASLRB A25.233)' : '';
        out.push({ seq: e.seq, kind: 'move', text: how ? `  ➜ ${name(p['unit'] as string)} ${how} ${hexLabel(p['to'] as string)} (Impulse ${p['impulse']}${why})` : `  ➜ ${name(p['unit'] as string)} surges ${hexLabel(p['from'] as string)} → ${hexLabel(p['to'] as string)} (${p['cost']} MF, Impulse ${p['impulse']}${why}${forced})` });
        break;
      }
      case 'asl.humanWave.stays':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} stays where it is (ASLRB A25.2322): ${p['why']}` });
        break;
      case 'asl.humanWave.out':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} is no longer a HW Unit: ${p['why']} (ASLRB A25.234)` });
        break;
      case 'asl.humanWave.minimumMove':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)}, wounded, spent its last MF as a Minimum Move: pinned and CX (ASLRB A25.232, A4.134)` });
        break;
      case 'asl.humanWave.ptcExempt':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} takes no PTC: a HW Unit is exempt from pin results (ASLRB A25.23)` });
        break;
      case 'asl.humanWave.ended':
        out.push({ seq: e.seq, kind: 'info', text: `  The Human Wave is over: ${p['why']}` });
        break;
      case 'asl.sewer.tc':
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  Sewer entry 4TC (${name(p['leader'] as string)} in ${hexLabel(p['hex'] as string)}): DR ${p['dr']} — ${p['passed'] ? 'passed' : 'failed (leader pinned, stack marked moved)'} (ASLRB B8.4)`,
        });
        break;
      case 'asl.sewer.moveDr': {
        const drm = Number(p['drm'] ?? 0);
        const drmText = drm ? ` + ${drm} = ${p['final']}` : '';
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ⬇ Sewer Movement (${(p['units'] as string[]).map(name).join(', ')}, ${hexLabel(p['from'] as string)} → ${hexLabel(p['to'] as string)}): dr ${p['dr']}${drmText} — ${p['lost'] ? 'Lost! DEFENDER places the stack' : 'arrived in Sewer'} (ASLRB B8.41)`,
        });
        break;
      }
      case 'asl.sewer.emergence': {
        const drm = Number(p['drm'] ?? 0);
        const drmText = drm > 0 ? ` + ${drm} = ${p['final']}` : drm < 0 ? ` - ${Math.abs(drm)} = ${p['final']}` : '';
        const explain = (p['explain'] as string[] | undefined) ?? [];
        const why = explain.length ? ` [${explain.join(', ')}]` : '';
        const resultLabel = p['result'] === 'emerge' ? 'May Emerge in APh' : p['result'] === 'discovered' ? 'Discovered!' : 'Stay in Sewer';
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  Sewer Emergence in ${hexLabel(p['hex'] as string)} (${(p['units'] as string[]).map(name).join(', ')}): dr ${p['dr']}${drmText}${why} → ${resultLabel} (ASLRB B8.42)`,
        });
        break;
      }
      case 'asl.sewer.emerged':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ⬆ ${(p['units'] as string[]).map(name).join(', ')} emerge from the Sewer into ${hexLabel(p['hex'] as string)}${p['fromEncircled'] ? ' (pinned & CX from Encirclement)' : ''} (ASLRB B8.42)`,
        });
        break;
      case 'asl.wp.updated':
      case 'asl.tunnel.state':
      case 'asl.oba.state':
      case 'asl.ordnance.delibImmob.set':
      case 'asl.specialAmmo.depleted':
        break;
      case 'asl.wp.placed': {
        const marker = p['marker'] as { hex?: string; dispersed?: boolean } | undefined;
        if (marker?.hex) {
          out.push({
            seq: e.seq,
            kind: 'fire',
            text: `  ☁ ${marker.dispersed ? 'Dispersed WP (+1)' : 'WP (+2)'} placed in ${hexLabel(marker.hex)} (ASLRB A24.3)`,
          });
        }
        break;
      }
      case 'asl.wp.grenade':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ☁ WP grenades (${name(p['unit'] as string)} → ${hexLabel(p['to'] as string)}): dr ${p['dr']} ≤ ${p['needed']} — ${p['placed'] ? 'WP placed' : 'no WP'} (ASLRB A24.3, A25.34)`,
        });
        break;
      case 'asl.crest.set': {
        const dirs = ['N', 'NE', 'SE', 'S', 'SW', 'NW'];
        const dir = dirs[Number(p['ca'] ?? 0)] ?? String(p['ca']);
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ▲ ${name(p['unit'] as string)} claims Crest status in ${hexLabel(p['hex'] as string)} facing ${dir} (ASLRB B20.9)`,
        });
        break;
      }
      case 'asl.crest.clear':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ▼ ${name(p['unit'] as string)} drops Crest status (ASLRB B20.95)`,
        });
        break;
      case 'asl.bridge.destroyed':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ✸ Bridge in ${hexLabel(p['hex'] as string)} is destroyed (ASLRB B6.33)`,
        });
        break;
      case 'asl.tunnel.recorded':
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  Tunnel recorded between ${hexLabel(p['a'] as string)} and ${hexLabel(p['b'] as string)} (ASLRB B8.6)`,
        });
        break;
      case 'asl.tunnel.entered':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ⬇ ${(p['units'] as string[]).map(name).join(', ')} enter the tunnel from ${hexLabel(p['from'] as string)} toward ${hexLabel(p['to'] as string)} (ASLRB B8.61)`,
        });
        break;
      case 'asl.tunnel.emerged':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `  ⬆ ${(p['units'] as string[]).map(name).join(', ')} emerge from the tunnel into ${hexLabel(p['hex'] as string)}${p['eliminated'] ? ' — eliminated!' : p['fromEncircled'] ? ' (pinned & CX)' : ''} (ASLRB B8.61)`,
        });
        break;
      case 'asl.ordnance.delibImmob':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ✸ Deliberate Immobilization vs ${name(p['target'] as string)}: ${p['immobilized'] ? 'Immobilized!' : 'no effect'} (ASLRB C5.7)`,
        });
        break;
      case 'asl.specialAmmo.depletion':
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ${name(p['piece'] as string)} ${p['ammo']} check: DR ${p['dr']} vs ${p['depletion']} — ${p['depleted'] ? 'depleted' : 'available'} (ASLRB C8.9)`,
        });
        break;
      case 'asl.specialAmmo.wpHit':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ☁ Ordnance ${p['dispersed'] ? 'Dispersed WP (+1)' : 'WP (+2)'} hit in ${hexLabel(p['hex'] as string)} (ASLRB C8.6)`,
        });
        break;
      case 'asl.oba.contact':
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  📡 OBA ${p['maintenance'] ? 'Maintenance' : 'Contact'} (${name(p['observer'] as string)}): DR ${p['dr']} (final ${p['final']} ≤ ${p['needed']}) — ${p['malfunctioned'] ? 'malfunctioned!' : p['passed'] ? 'Contact' : 'no contact'} (ASLRB C1.2)`,
        });
        break;
      case 'asl.oba.access':
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  🎴 OBA Battery Access draw: ${p['chit'] === 'black' ? 'Black — Access granted' : p['cancelled'] ? '2nd Red — Battery permanently cancelled!' : p['extraChit'] ? 'Red (Extra Chit — returned to deck)' : 'Red — Access denied'} (ASLRB C1.21)`,
        });
        break;
      case 'asl.oba.ar':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ✸ OBA AR at ${hexLabel(p['arHex'] as string)} (${p['mission']}): accuracy dr ${p['accuracyDr']} — ${p['accurate'] ? `Accurate SR in ${hexLabel(p['srHex'] as string)}` : `Inaccurate, drifts to ${hexLabel(p['srHex'] as string)}`} (ASLRB C1.3)`,
        });
        break;
      case 'asl.oba.correct':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ◎ OBA Correction toward ${hexLabel(p['targetHex'] as string)}: accuracy dr ${p['accuracyDr']} — ${p['accurate'] ? `Accurate in ${hexLabel(p['landedHex'] as string)}` : `drifts to ${hexLabel(p['landedHex'] as string)}`} (ASLRB C1.4)`,
        });
        break;
      case 'asl.oba.ffe':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ✸ OBA ${p['stage']} (${p['mission']}) at ${hexLabel(p['hex'] as string)}${p['fp'] ? ` · ${p['fp']} FP across 7-hex blast area` : ''} (ASLRB C1.5)`,
        });
        break;
      case 'asl.oba.cancelled':
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ✖ OBA ${p['wasFfe'] ? 'FFE' : 'SR'} cancelled (ASLRB C1.35)`,
        });
        break;
      case 'sk4.ja.stepReduced': {
        const to = counters[p['to'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ Step Reduction (SK4 8.1.2): ${asDef(p['unit'] as string, p['from'] as string)} becomes ${to ? defLabel(to) : p['to']}${p['broken'] ? ', broken' : ''}` });
        break;
      }
      case 'sk4.ja.leaderPtc':
        out.push({ seq: e.seq, kind: 'check', text: `  PTC ${name(p['unit'] as string)}: a Japanese leader takes no PTC (SK4 8.1.7)` });
        break;
      case 'sk4.ja.leaderWounded':
        out.push({ seq: e.seq, kind: 'info', text: `  ${p['outcome'] === 'eliminated' ? '✖' : '✚'} ${name(p['unit'] as string)} ${p['outcome'] === 'eliminated' ? 'dies of his wound' : 'is wounded'} instead of breaking (SK4 8.1.7)` });
        break;
      case 'sk4.ja.handToHand':
        out.push({ seq: e.seq, kind: 'info', text: `  ⚔ Hand-to-Hand Close Combat in ${hexLabel(p['hex'] as string)} (SK4 8.1.8.4): kill numbers two higher, -1 for each Japanese attack` });
        break;
      case 'sk4.concealment.gained': {
        const why: Record<string, string> = { setup: 'an OB concealment counter', 'setup-unseen': 'no enemy unit can see it', reinforcement: 'entering reinforcements set up concealed', endOfTurn: 'out of every unbroken enemy\'s LOS in Concealment Terrain at the end of the Player Turn', hip: 'a hidden unit placed on the board concealed', hipAct: 'a hidden unit placed on the board beneath a "?" to act (ASLRB A12.31, A12.14)', comeOut: 'a hidden unit came out beneath a "?" (ASLRB A12.31)' };
        // The enemy reads only of the "?" counter going down: the units under it are its secret (SK4 8.3.2).
        const seen = (p['units'] as string[]).filter((u) => !hiddenFrom(u));
        // Units still hidden (SK2 HIP) show no "?" either: the reader learns nothing of them, nor of their hex (ASLRB A12.3).
        if (!seen.length && !(p['units'] as string[]).some((u) => env.state.pieces[u] && env.query('piece.standIn', { piece: u, viewer }, null))) break;
        const where = p['hex'] ? ` in ${hexLabel(p['hex'] as string)}` : '';
        out.push({ seq: e.seq, kind: 'info', text: seen.length ? `  ? ${seen.map(name).join(', ')} concealed${where}: ${why[p['reason'] as string] ?? p['reason']}` : `  ? A ${sideNameOf(env, p['side'] as string)} concealment counter${where}` });
        break;
      }
      case 'sk4.concealment.lost': {
        const why: Record<string, string> = { ccReaction: 'attacked by CC Reaction Fire in a Good Order enemy\'s LOS (ASLRB A12.141, D7.21)', sniper: 'attacked by a Sniper dr in a Good Order enemy\'s LOS (ASLRB A12.121, Case A/E; A14.3)', detected: 'revealed by Detection (ASLRB A12.15)', 'setup-unseen': 'set up out of sight', endOfTurn: 'out of sight at the end of its Player Turn', fire: 'fired in the LOS of a Good Order enemy', hit: 'an attack had a result on it', smoke: 'attempted Smoke', dc: 'attempted a DC placement', dcThrow: 'threw a DC in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', dcSet: 'Set a DC in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', moved: 'moved without Assault Movement in enemy LOS', open: 'in Open Ground in enemy LOS', entered: 'an enemy unit tried to enter its hex', entering: 'tried to enter a hex holding a concealed or hidden enemy (SK4 8.3.2, ASLRB A12.15)', ca: 'changed its Gun\'s or vehicle\'s Covered Arc', transfer: 'took a weapon', deploy: 'deployed', recombine: 'recombined', leadership: 'used its leadership modifier', broken: 'broke', wounded: 'was wounded', reduced: 'suffered Casualty Reduction (ASLRB A12.14)', voluntary: 'dropped it', cc: 'engaged in Close Combat', melee: 'ended the CCPh with an unbroken enemy in its hex', searched: 'in a Location successfully Searched (ASLRB A12.152, Case A/F)', search: 'Searched in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', mopUp: 'declared Mopping Up in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', berserk: 'went berserk in a Good Order enemy\'s LOS (ASLRB A12.14, Case A/E)', overstacked: 'overstacked in a Good Order enemy\'s LOS (ASLRB A12.14, Case A/E)', captured: 'captured (ASLRB A12.121, Case A)', ife: 'its Gun used IFE in a Good Order enemy\'s LOS (ASLRB A12.121, Case G)', range0: 'its Gun fired at a range of zero in a Good Order enemy\'s LOS (ASLRB A12.121, Case G)', opportunity: 'designated an Opportunity Firer in a Good Order enemy\'s LOS (ASLRB A12.14)', tc: 'took a Task Check in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', lltc: 'took a Leader Loss check in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', entrench: 'attempted to entrench in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', kindle: 'attempted to set a Fire in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', pf: 'took a PF check in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', mol: 'took a MOL Check in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', clearance: 'made a Clearance attempt in a Good Order enemy\'s LOS (ASLRB A12.141, Case C)', sniperCheck: 'made a Sniper Check in a Good Order enemy\'s LOS (ASLRB A12.141, Case C; A14.4)', caseH: 'out of Concealment Terrain in a Good Order enemy\'s LOS (ASLRB A12.2, Case H)', motion: 'in Motion in a Good Order enemy\'s LOS (ASLRB A12.2, Case B)', vehicleHit: 'a vehicle hit by ordnance in a Good Order enemy\'s LOS (ASLRB A12.2, Case A)', immobilized: 'Immobilized by A-T mines in a Good Order enemy\'s LOS (ASLRB A12.2, Case A)', smokeDispenser: 'fired its Smoke Dispenser in a Good Order enemy\'s LOS (ASLRB A12.2, Case B)', wreck: 'wrecked: a wreck has no crew (ASLRB A12.1)', pushed: 'pushed its Gun in a Good Order enemy\'s LOS (ASLRB A12.121, Case A)' };
        // A vehicle's "?" goes for MP spent in a Good Order enemy's LOS, at any range (the Concealment Table's vehicle row,
        // Case B; ASLRB A12.2): it has no Assault Movement.
        const units = p['units'] as string[];
        const vehicles = env.query('concealment.fullAsl', {}, false) && units.length > 0 && units.every((u) => env.state.pieces[u] && defOf(env, env.state.pieces[u]!).kind === 'vehicle');
        const reason = vehicles && p['reason'] === 'moved' ? 'spent MP in a Good Order enemy\'s LOS (ASLRB A12.2, Case B)' : (why[p['reason'] as string] ?? p['reason']);
        out.push({ seq: e.seq, kind: 'info', text: `  ? Concealment lost: ${units.map(name).join(', ')}${p['hex'] ? ` in ${hexLabel(p['hex'] as string)}` : ''} (${reason})` });
        break;
      }
      case 'asl.cz.dummyRemoved': {
        // A Dummy removed (A12.11): a single "?" left alone goes as part of whatever made it lone, so only the cause is told.
        if (p['reason'] === 'lone') break;
        const why: Record<string, string> = {
          searched: 'in a Location successfully Searched (ASLRB A12.152, Case A/F)',
          moppedUp: 'in a building Mopped Up (ASLRB A12.153, Case A/F)',
          detected: 'nothing real there to reveal (ASLRB A12.15)',
          detection: 'the moving "?" could show no real unit (ASLRB A12.15)',
          attacked: 'a PTC or worse in a Good Order enemy\'s LOS (ASLRB A12.14, Case A)',
          checks: 'failed a Morale Level 7 check (ASLRB A12.14)',
          bypass: 'an enemy unit ended its MPh in Bypass there (ASLRB A12.151)',
          mines: 'it could show no real unit to the minefield (ASLRB A12.11)',
          open: 'moved into Open Ground in a Good Order enemy\'s LOS (ASLRB A12.11)',
          moved: 'Non-Assault Movement in a Good Order enemy\'s LOS (ASLRB A12.11)',
          notEntered: 'it did not enter by the end of the APh (ASLRB A12.11)',
          voluntary: 'its owner removed it (ASLRB A12.14)',
          paatc: 'failed its PAATC (ASLRB A12.41)',
          cc: 'Dummies are removed before CC designation (ASLRB A11.19)',
          vehicleMoved: 'spent MP, as the vehicle it claims, in a Good Order enemy\'s LOS (ASLRB A12.11, A12.2, Case B)',
          caseH: 'claiming a vehicle, out of Concealment Terrain in a Good Order enemy\'s LOS (ASLRB A12.11, A12.2, Case H)',
          motion: 'claiming a vehicle in Motion, in a Good Order enemy\'s LOS (ASLRB A12.11, A12.2, Case B)',
          strip: 'a concealed enemy unit was shown to force it (ASLRB A12.14)',
          hit: 'a 5/8" Dummy stack hit by ordnance (Q&A to ASLRB A12.11 & D4.2)',
          hindrance: 'its AFV Hindrance would have changed an attack, and it could show no AFV (ASLRB D9.4)',
          volBreak: 'an enemy unit ADJACENT declared a Voluntary Break on its account, and it held no unit (ASLRB A10.41, A12.11)',
        };
        const n = p['n'] as number | undefined;
        const what = p['beneath'] ? `${n ?? 'the'} Dummy "?" beneath the "?" over real units` : `${n ? `${n} ` : ''}Dummy "?"${n === 1 ? '' : ' (a Dummy stack)'}`;
        out.push({ seq: e.seq, kind: 'info', text: `  ? ${hexLabel(p['loc'] as string)}: ${what} removed: ${why[p['reason'] as string] ?? p['reason']}` });
        break;
      }
      case 'asl.ft.unseen': {
        const loc = hexLabel(p['target'] as string);
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: p['kind'] === 'hidden'
            ? `${name(p['ft'] as string)} attacks any hidden vehicle in ${loc}: a To Kill DR whether or not one is there (+2 Case K; ASLRB A22.34, C7.344)`
            : `${name(p['ft'] as string)} predesignates the 5/8" "?" in ${loc} as an AFV (+2 Case K; ASLRB A22.34, C7.344)`,
        });
        break;
      }
      case 'asl.cz.noVehicle': {
        out.push({ seq: e.seq, kind: 'info', text: `  ? The hit on the 5/8" "?" in ${hexLabel(p['loc'] as string)} strikes no vehicle: none is there (ASLRB C3.31)` });
        break;
      }
      case 'asl.cz.shown': {
        const why: Record<string, string> = { strip: 'to strip an enemy "?" (ASLRB A12.14)', wa: 'to keep Wall Advantage (ASLRB B9.324)', mines: 'to a minefield it enters (ASLRB A12.11)', cc: 'its Strength Factor in Close Combat (ASLRB A11.19)', forceOut: 'to force an enemy hidden Gun or concealed vehicle out (ASLRB A12.14, A12.34, A12.2)', paatc: 'a vehicle entering a concealed enemy\'s Location, before the PAATC it calls for (ASLRB A12.41, A12.15)', hindrance: 'its AFV Hindrance changes an attack: no Dummy stack (ASLRB D9.4)' };
        out.push({ seq: e.seq, kind: 'info', text: `  ? A "?" in ${hexLabel(p['loc'] as string)} shows a ${dl(p['def'] as string)} and keeps its "?" (${p['reason'] ? (why[p['reason'] as string] ?? String(p['reason'])) : 'a non-Dummy unit demanded, ASLRB A12.15'})` });
        break;
      }
      case 'asl.search': {
        const units = p['units'] as string[] | undefined;
        const who = units?.length ? units.map(name).join(', ') : `A ${sideNameOf(env, p['side'] as string)} "?" stack`;
        const drm = p['drm'] as number;
        const parts = (p['parts'] as string[] | undefined)?.length ? ` (${(p['parts'] as string[]).join(', ')})` : '';
        const n = p['leaveOut'] as number;
        out.push({ seq: e.seq, kind: 'move', text: `${who} in ${hexLabel(p['loc'] as string)} Searches (1 MF): Search dr ${p['dr']}, drm ${drm > 0 ? '+' : ''}${drm}${parts}, Final ${p['final']}: ${n === 0 ? 'every Accessible hex searched' : n >= (p['hexes'] as string[]).length ? 'only its own hex searched' : `${n} hex${n === 1 ? '' : 'es'} left out`}; TI until the Player Turn ends (ASLRB A12.152)` });
        break;
      }
      case 'asl.search.hexes': {
        const left = p['leftOut'] as string[];
        out.push({ seq: e.seq, kind: 'move', text: `  Searched: ${(p['searched'] as string[]).map(hexLabel).join(' ')}${left.length ? `; left out: ${left.map(hexLabel).join(' ')}` : ''} (ASLRB A12.152)` });
        break;
      }
      case 'asl.search.found': {
        const bits: string[] = [];
        const d = p['dummies'] as number;
        if (d) bits.push(`${d} Dummy "?" removed`);
        for (const u of p['hidden'] as { def: string; loc: string }[]) bits.push(`a hidden ${dl(u.def)}${levelOfLoc(u.loc) ? ` on level ${levelOfLoc(u.loc)}` : ''} placed beneath a "?" and revealed (A12.31, Case A/F)`);
        const seenUnits = p['units'] as { def: string; loc: string }[];
        if (seenUnits.length) bits.push(`${seenUnits.map((u) => `${dl(u.def)}${levelOfLoc(u.loc) ? ` (level ${levelOfLoc(u.loc)})` : ''}`).join(', ')} lose${seenUnits.length === 1 ? 's' : ''} "?" (Case A/F)`);
        if (p['mines'] === 'presence') bits.push('a minefield: its presence, strength unknown (B28.48)');
        if (p['mines'] === 'dummy') bits.push('a Dummy minefield, removed (B28.47)');
        for (const k of p['forts'] as string[]) bits.push(`a hidden ${k} revealed (A12.33)`);
        for (const l of p['fortified'] as string[]) bits.push(`${levelOfLoc(l) ? `level ${levelOfLoc(l)}` : 'the ground level'} is a Fortified Location (B23.911)`);
        for (const l of (p['setDc'] as string[] | undefined) ?? []) bits.push(`a hidden Set DC${levelOfLoc(l) ? ` on level ${levelOfLoc(l)}` : ''} revealed (A23.72)`);
        out.push({ seq: e.seq, kind: 'info', text: `  ${hexLabel(p['hex'] as string)}: ${bits.length ? bits.join('; ') : 'nothing found'}` });
        break;
      }
      case 'asl.search.casualty': {
        const drm = p['drm'] as number | undefined;
        const by = p['by'] === 'mopUp' ? 'Mopping Up' : 'Search';
        const mod = drm === undefined ? ' (its drm not shown: it did not decide)' : `, drm ${drm > 0 ? '+' : ''}${drm}${(p['parts'] as string[] | undefined)?.length ? ` (${(p['parts'] as string[]).join(', ')})` : ''}, Final ${p['final']}`;
        const victims = (p['victims'] as string[]).map(name);
        out.push({ seq: e.seq, kind: 'fire', text: `  ☠ ${sideNameOf(env, p['side'] as string)} ${by} Casualty dr ${p['dr']}${mod}: ${p['hit'] ? `Casualty Reduction to ${victims.join(', ')}` : 'no effect'} (ASLRB A12.154)` });
        break;
      }
      case 'asl.mopUp': {
        const bh = buildingHexes(env, p['building'] as string);
        const label = bh.length > 1 ? `${hexLabel(bh[0]!)}–${hexLabel(bh[bh.length - 1]!)}` : hexLabel(bh[0] ?? '');
        const units = p['units'] as string[];
        out.push({ seq: e.seq, kind: 'move', text: `${units.map(name).join(', ')} Mop${units.length > 1 ? '' : 's'} Up ${label}: TI until the Player Turn ends (ASLRB A12.153)` });
        break;
      }
      case 'asl.mopUp.result': {
        const placed = p['placed'] as string[];
        const bits: string[] = [];
        if (placed.length) bits.push(`hidden units placed beneath a "?" in ${placed.map(hexLabel).join(', ')}`);
        if (p['dummies']) bits.push(`${p['dummies']} Dummy "?" removed`);
        if (p['secured']) {
          bits.push(`secured: ${sideNameOf(env, p['side'] as string)} Control of the building and all its Locations`);
          for (const l of p['fortified'] as string[]) bits.push(`${hexLabel(l)} is a Fortified Location (B23.911)`);
          const n = (p['surrender'] as string[]).length;
          if (n) bits.push(`${n} broken unit${n === 1 ? '' : 's'} surrender${n === 1 ? 's' : ''}`);
        } else bits.push('not secured: a concealed unit remains');
        out.push({ seq: e.seq, kind: 'info', text: `  ${bits.join('; ')} (ASLRB A12.153)` });
        break;
      }
      case 'asl.mopUp.noGuard':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} cannot surrender: no unit in the building has room to guard it (ASLRB A20.51)` });
        break;
      case 'asl.cz.ovr':
        out.push({ seq: e.seq, kind: 'move', text: `  » Detection revealed only ${name(p['smc'] as string)} in ${hexLabel(p['loc'] as string)}: the ATTACKER attempts an Infantry OVR, and any other real unit there must be revealed (ASLRB A12.15, A4.15)` });
        break;
      case 'sk4.concealment.bounce':
        out.push({ seq: e.seq, kind: 'move', text: (env.statics as { scenario: { ruleset?: string } }).scenario.ruleset === 'full-asl' ? `  ${(p['units'] as string[]).map(name).join(', ')} forced back from ${hexLabel(p['hex'] as string)} by Detection: it loses its "?" and ends its MPh where it stands, the MF spent there (ASLRB A12.15)` : `  ${(p['units'] as string[]).map(name).join(', ')} stopped short of ${hexLabel(p['hex'] as string)}: it held only a concealed stack (SK4 8.3.2), the MF are spent where they stand` });
        break;
      case 'sk4.hut.collapsed': {
        const why: Record<string, string> = { kia: 'a KIA result inside it', 'afv-entered': `${name(p['afv'] as string)} drove in`, 'afv-left': `${name(p['afv'] as string)} drove out`, 'afv-turned': `${name(p['afv'] as string)} turned inside it` };
        const ptc = p['ptc'] as { unit: string; dr: [number, number]; pinned: boolean }[];
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ The hut in ${hexLabel(p['hex'] as string)} collapses (${why[p['why'] as string] ?? p['why']}): no TEM from now on`, detail: ptc.map((x) => `${name(x.unit)} PTC vs 8: DR ${drText(x.dr)} → ${x.pinned ? 'pinned' : 'passes'}`).join('; ') });
        break;
      }
      case 'sk4.bamboo.entered':
        out.push({ seq: e.seq, kind: 'move', text: `  ${(p['units'] as string[]).map(name).join(', ')} into the bamboo of ${hexLabel(p['hex'] as string)}: all MF spent (+1 for Defensive First Fire); CX and pinned once the fire is over` });
        break;
      case 'sk2.hip.revealed':
      case 'sk2.hip.unitRevealed': {
        const why: Record<string, string> = { fire: 'it fired', ca: 'it changed its Covered Arc', moved: 'it moved', seen: 'a Good Order enemy within 16 hexes has a LOS to it in Open Ground', entered: 'an enemy unit tried to enter its hex', hit: 'an attack affected it', advanced: 'an enemy unit advanced into its hex', manhandle: 'it was manhandled', berserk: 'it went berserk in a Good Order enemy\'s LOS (ASLRB A12.14, A12.3)', overstacked: 'it is overstacked in a Good Order enemy\'s LOS (ASLRB A12.14, A12.3)', voluntary: 'revealed rather than take the PAATC an enemy vehicle entering its Location calls for (ASLRB A12.41, A12.3)', paatc: 'failed the PAATC an enemy vehicle entering its Location calls for, and is pinned (ASLRB A12.41, A12.3)', search: 'found by a Search (ASLRB A12.152)', caseH: 'on the road out of Concealment Terrain in a Good Order enemy\'s LOS (ASLRB A12.2, A12.3, Case H)' };
        const who = (e.type === 'sk2.hip.revealed' ? p['gun'] : p['unit']) as string;
        if (p['reason'] === 'seen' && env.query('concealment.fullAsl', {}, false)) {
          // Full ASL: out of Concealment Terrain a hidden Gun "must be placed onboard under a '?' as soon as a Good Order enemy
          // ground unit has a LOS to it", at any range (ASLRB A12.34). The other side sees a "?" placed, never what is beneath.
          const pc = env.state.pieces[who];
          const masked = !!pc && pc.side !== viewer && (hiddenFrom(who) || pc.tags['concealed'] === true);
          out.push({ seq: e.seq, kind: 'info', text: masked ? `  ▣ A "?" is placed in ${hexLabel(p['hex'] as string)}: a hidden unit there out of Concealment Terrain is in a Good Order enemy ground unit's LOS (ASLRB A12.34)` : `  ▣ Hidden ${name(who)} in ${hexLabel(p['hex'] as string)} goes beneath a "?": out of Concealment Terrain, it is in a Good Order enemy ground unit's LOS (ASLRB A12.34)` });
          break;
        }
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ Hidden ${name(who)} revealed in ${hexLabel(p['hex'] as string)}: ${why[p['reason'] as string] ?? p['reason']}` });
        break;
      }
      // Full ASL Chapter D (Vehicles) events
      case 'asl.vbm.set':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} enters ${hexLabel(p['hex'] as string)} in VBM (ASLRB D2.3)` });
        break;
      case 'asl.motionAttempt.result':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `${name(p['vehicle'] as string)} Motion Attempt: dr ${p['dr']} vs ≤ ${p['needed']} → ${p['succeeded'] ? 'enters Motion' : 'fails'} (ASLRB D2.401)`,
        });
        break;
      case 'asl.esb.result':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `${name(p['vehicle'] as string)} ESB (+${p['extraMp']} MP): DR ${drText(p['dr'] as [number, number])} vs ≤ ${p['needed']} → ${p['succeeded'] ? `+${p['extraMp']} MP granted` : 'Immobilized!'} (ASLRB D2.5)`,
        });
        break;
      case 'asl.bog.removal':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `${name(p['vehicle'] as string)} Bog Removal: DR ${drText(p['dr'] as [number, number])} → ${p['outcome'] ?? (p['freed'] ? 'freed' : 'remains bogged')} (ASLRB D8.3)`,
        });
        break;
      case 'asl.ovr.attack':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${name(p['vehicle'] as string)} Overruns ${hexLabel(p['hex'] as string)} (${p['fp']} FP, DRM ${p['drm']}): DR ${drText(p['dr'] as [number, number])} (ASLRB D7.1)`,
        });
        break;
      case 'asl.reactionFire.cc':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `CC Reaction Fire vs ${name(p['vehicle'] as string)}: ${p['outcome']} (ASLRB D7.21)`,
        });
        break;
      case 'asl.reactionFire.nonCc':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `${name(p['unit'] as string)} Non-CC Reaction Fire vs ${name(p['vehicle'] as string)}: ${p['outcome']} (ASLRB D7.22)`,
        });
        break;
      case 'asl.gunDuel.resolved':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `Gun Duel (${name(p['attacker'] as string)} DRM ${p['attackerDrm']} vs ${name(p['defender'] as string)} DRM ${p['defenderDrm']}): ${p['winner']} fires first (ASLRB C2.2401, D3.3)`,
        });
        break;
      case 'asl.crewSurvival.roll':
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ${name(p['vehicle'] as string)} Crew Survival: DR ${drText(p['dr'] as [number, number])} vs ≤ ${p['csNumber']} → ${p['survived'] ? 'crew survives!' : 'crew lost'} (ASLRB D5.6)`,
        });
        break;
      case 'asl.vehicle.abandoned':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['vehicle'] as string)} voluntarily abandoned by its crew (ASLRB D5.4)` });
        break;
      case 'asl.vehicle.recrewed':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['crew'] as string)} re-crews ${name(p['vehicle'] as string)} (ASLRB D5.42)` });
        break;
      case 'asl.vehicle.scuttled':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['vehicle'] as string)} scuttled by its crew (ASLRB D5.43)` });
        break;
      case 'asl.armoredAssault.started':
        out.push({ seq: e.seq, kind: 'move', text: `Armored Assault declared with ${name(p['vehicle'] as string)} (ASLRB D9.31)` });
        break;
      case 'asl.armoredAssault.ended':
        out.push({ seq: e.seq, kind: 'move', text: 'Armored Assault ends (ASLRB D9.31)' });
        break;
      case 'asl.prc.loaded':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} boards ${name(p['vehicle'] as string)} as ${p['role']} (ASLRB D6)` });
        break;
      case 'asl.prc.unloaded':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} unloads from ${name(p['vehicle'] as string)} (ASLRB D6.5)` });
        break;
      case 'asl.prc.bailedOut':
        out.push({
          seq: e.seq,
          kind: 'move',
          text: `${name(p['unit'] as string)} Bails Out of ${name(p['vehicle'] as string)} (NMC DR ${drText(p['mcDr'] as [number, number])} → ${p['broken'] ? 'broken' : 'passes'}; ASLRB D6.24)`,
        });
        break;
      case 'asl.prc.towed':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} hooks up ${name(p['gun'] as string)} for towing (ASLRB C10.1)` });
        break;
      case 'asl.prc.unhooked':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['gun'] as string)} unhooked from ${name(p['vehicle'] as string)} (ASLRB C10.1)` });
        break;
      case 'asl.platoon.declared':
        out.push({ seq: e.seq, kind: 'move', text: `Platoon Movement declared for ${(p['vehicles'] as string[]).map(name).join(', ')} (ASLRB D14.1)` });
        break;
      case 'asl.platoon.impulse':
        out.push({ seq: e.seq, kind: 'move', text: `Platoon Movement impulse (${p['mpSpent']} MP spent; ASLRB D14.2)` });
        break;
      case 'asl.platoon.ended':
        out.push({ seq: e.seq, kind: 'move', text: 'Platoon Movement ends (ASLRB D14.2)' });
        break;
      // Full ASL Chapters A–D completion events
      case 'asl.cavalry.mounted':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} mounts Cavalry horses (ASLRB A13.34)` });
        break;
      case 'asl.cavalry.dismounted':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} dismounts Cavalry horses (ASLRB A13.34)` });
        break;
      case 'asl.cavalry.gallop':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} declares Cavalry Gallop (14 MF; ASLRB A13.31)` });
        break;
      case 'asl.cavalry.horseCheck':
        out.push({ seq: e.seq, kind: 'info', text: `  ${name(p['unit'] as string)} Cavalry horse check: ${p['outcome']} (ASLRB A13.5)` });
        break;
      case 'asl.equipment.captured':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['unit'] as string)} captures ${name(p['target'] as string)} (ASLRB A21)` });
        break;
      case 'asl.water.swam':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} enters water swimming (ASLRB B21.4)` });
        break;
      case 'asl.water.drift':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} drifts downstream to ${hexLabel(p['to'] as string)} (ASLRB B21.12)` });
        break;
      case 'asl.cliff.climbed':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} cliff climb to ${hexLabel(p['to'] as string)}: ${p['outcome']} (ASLRB B11.4)` });
        break;
      case 'asl.terrain.shellholeCreated':
        out.push({ seq: e.seq, kind: 'info', text: `  Shellholes created in ${hexLabel(p['hex'] as string)} (ASLRB B24.11)` });
        break;
      case 'asl.oba.radioRepaired':
        out.push({ seq: e.seq, kind: 'info', text: `OBA Radio/Phone repair (${p['moduleId']}): dr ${p['dr']} → ${p['outcome']} (ASLRB C1.22)` });
        break;
      case 'asl.oba.rocketFired':
        out.push({ seq: e.seq, kind: 'fire', text: `Rocket OBA (${p['moduleId']}) impacts ${hexLabel(p['impactHex'] as string)} (7-hex blast; ASLRB C1.9)` });
        break;
      case 'asl.ordnance.canister':
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['gun'] as string)} fires Canister into ${hexLabel(p['targetHex'] as string)} (ASLRB C8.4)` });
        break;
      case 'asl.latw.atmm':
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['unit'] as string)} ATMM check vs ${name(p['vehicle'] as string)}: dr ${p['dr']} → ${p['passed'] ? 'available (-3 CC DRM)' : 'none'} (ASLRB C13.7)` });
        break;
      case 'asl.latw.backblast':
        out.push({ seq: e.seq, kind: 'info', text: `  Backblast in ${hexLabel(p['hex'] as string)} (${p['fp']} FP; ASLRB C13.8)` });
        break;
      case 'asl.vehicle.sN':
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['vehicle'] as string)} fires Nahverteidigungswaffe (${p['mode']}): ${p['succeeded'] ? 'effect' : 'no effect'} (ASLRB D13.5)` });
        break;
      case 'asl.vehicle.reversed':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} reverses into ${hexLabel(p['to'] as string)} (${p['mpCost']} MP; ASLRB D2.23)` });
        break;
      case 'asl.vehicle.rammed':
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['attacker'] as string)} rams ${name(p['target'] as string)} (ASLRB D7.3)` });
        break;
      case 'asl.vehicle.collateral':
        out.push({ seq: e.seq, kind: 'fire', text: `  Collateral Attack vs ${name(p['unit'] as string)} (DRM ${p['drm']}; ASLRB D.8)` });
        break;
      case 'asl.cycle.mounted':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} mounts ${p['kind']} (ASLRB D15)` });
        break;
      case 'asl.cycle.dismounted':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} dismounts ${p['kind']} (ASLRB D15)` });
        break;
      case 'asl.amphibian.ddScreen':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['vehicle'] as string)} ${p['up'] ? 'raises' : 'drops'} DD flotation screen (ASLRB D16)` });
        break;
      // Full ASL Chapters E, F & G events
      case 'asl.night.starshell':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['unit'] as string)} Starshell over ${hexLabel(p['hex'] as string)}: ${p['succeeded'] ? 'Illuminates 3-hex radius' : 'fails'} (ASLRB E1.92)` });
        break;
      case 'asl.night.cloaked':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} enters Cloaking (ASLRB E1.41)` });
        break;
      case 'asl.night.decloaked':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} decloaks (ASLRB E1.42)` });
        break;
      case 'asl.night.strayed':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} strays in darkness toward ${hexLabel(p['to'] as string)} (ASLRB E1.53)` });
        break;
      case 'asl.interrogate.result':
        out.push({ seq: e.seq, kind: 'info', text: `Interrogation by ${name(p['guard'] as string)}: ${p['outcome']} (ASLRB E2.2)` });
        break;
      case 'asl.ski.toggled':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} ${p['on'] ? 'puts on' : 'removes'} Skis (ASLRB E4)` });
        break;
      case 'asl.air.attacked':
        out.push({ seq: e.seq, kind: 'fire', text: `Air Support (${p['aircraftId']}) ${p['attackKind']} run on ${hexLabel(p['targetHex'] as string)} (ASLRB E7.4)` });
        break;
      case 'asl.air.aaFired':
        out.push({ seq: e.seq, kind: 'fire', text: `${name(p['firer'] as string)} Light AA Fire vs ${p['aircraftId']}: ${p['outcome']} (ASLRB E7.5)` });
        break;
      case 'asl.boat.loaded':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} boards boat ${name(p['boat'] as string)} (ASLRB E5)` });
        break;
      case 'asl.boat.unloaded':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} unloads from boat (ASLRB E5)` });
        break;
      case 'asl.boat.beached':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['boat'] as string)} ${p['beached'] ? 'beaches' : 'unbeaches'} (ASLRB E5)` });
        break;
      case 'asl.glider.landed':
        out.push({ seq: e.seq, kind: 'move', text: `Glider ${name(p['glider'] as string)} lands in ${hexLabel(p['landingHex'] as string)}: ${p['outcome']} (ASLRB E8)` });
        break;
      case 'asl.paradrop.landed':
        out.push({ seq: e.seq, kind: 'move', text: `Paratroop ${name(p['unit'] as string)} lands in ${hexLabel(p['landingHex'] as string)}: ${p['outcome']} (ASLRB E9)` });
        break;
      case 'asl.ammoVehicle.resupplied':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['vehicle'] as string)} resupplies ${name(p['target'] as string)} (ASLRB E10.3)` });
        break;
      case 'asl.barrage.fired':
        out.push({ seq: e.seq, kind: 'fire', text: `Barrage (${p['barrageId']}) fires along line (ASLRB E12.2)` });
        break;
      case 'asl.barrage.crept':
        out.push({ seq: e.seq, kind: 'move', text: `Creeping Barrage (${p['barrageId']}) advances 1 hex (ASLRB E12.7)` });
        break;
      case 'asl.desert.dustPlume':
        out.push({ seq: e.seq, kind: 'info', text: `  Vehicular Dust plume kicked up in ${hexLabel(p['hex'] as string)} (ASLRB F11.74)` });
        break;
      case 'asl.pto.thHeroCreated':
        out.push({ seq: e.seq, kind: 'info', text: `Japanese Tank-Hunter Hero created from ${name(p['unit'] as string)} vs ${name(p['targetVehicle'] as string)} (ASLRB G1.42)` });
        break;
      case 'asl.pto.dareDeathDeclared':
        out.push({ seq: e.seq, kind: 'info', text: `${name(p['unit'] as string)} declared Dare-Death Squad (Fanatic, Stealthy; ASLRB G18.6)` });
        break;
      case 'asl.pto.panjiAttack':
        out.push({ seq: e.seq, kind: 'fire', text: `  Panji attack in ${hexLabel(p['hex'] as string)} (ASLRB G9.2)` });
        break;
      case 'asl.cave.complexMoved':
        out.push({ seq: e.seq, kind: 'move', text: `${name(p['unit'] as string)} moves through Cave Complex to ${hexLabel(p['toCave'] as string)} (ASLRB G11.82)` });
        break;
      case 'asl.dozer.cleared':
        out.push({ seq: e.seq, kind: 'info', text: `Bulldozer ${name(p['vehicle'] as string)} clearance of ${p['obstacle']} in ${hexLabel(p['targetHex'] as string)}: ${p['cleared'] ? 'cleared' : 'failed'} (ASLRB G15.4)` });
        break;
      case 'asl.lc.ramp':
        out.push({ seq: e.seq, kind: 'move', text: `Landing Craft ${name(p['craft'] as string)} ${p['down'] ? 'drops' : 'raises'} ramp (ASLRB G12.4)` });
        break;
      case 'asl.lc.beached':
        out.push({ seq: e.seq, kind: 'move', text: `Landing Craft ${name(p['craft'] as string)} ${p['beached'] ? 'beaches' : 'unbeaches'} (ASLRB G12.6)` });
        break;
      case 'asl.navalOba.fired':
        out.push({ seq: e.seq, kind: 'fire', text: `Naval OBA (${p['moduleId']}) fires on ${hexLabel(p['targetHex'] as string)} (ASLRB G14.6)` });
        break;
    }
  }
  // A Sniper attack called for by a DR (ASLRB A14.1), or forfeited by a pinned Sniper (A14.31), is told after the line of the
  // DR that called it and its results: the activation is noted as the DR is rolled, before the attack it belongs to is told.
  const SAN_EVENTS = new Set(['asl.sniper.activated', 'asl.sniper.pinnedForfeit']);
  const typeAt = new Map(events.map((e) => [e.seq, e.type]));
  const isSan = (l: LogLine) => l.kind === 'info' && !l.text.startsWith(' ') && SAN_EVENTS.has(String(typeAt.get(l.seq)));
  // The entry's later rolls may call for attacks too (a LLMC DR after a MC DR): every SAN line of the entry goes after all of
  // it, in the order called, so none of the entry's lines reads as a SAN line's own.
  for (let i = 0; i < out.length; i++) {
    if (!isSan(out[i]!)) continue;
    let j = i + 1;
    while (j < out.length && isSan(out[j]!)) j++;
    // The roll that called it is the last before it. Its line is either above (the rest of its entry, indented, follows) or
    // the next top-level line (told by an event after the roll): the SAN line goes after that entry.
    const sanSeq = out[i]!.seq;
    const rollSeq = Math.max(0, ...events.filter((e) => e.type === 'dice.rolled' && e.seq < sanSeq).map((e) => e.seq));
    const above = i > 0 && out[i - 1]!.seq >= rollSeq && out[i - 1]!.seq < sanSeq;
    let k = j;
    if (!above && k < out.length && !out[k]!.text.startsWith(' ') && out[k]!.kind !== 'phase' && !String(typeAt.get(out[k]!.seq)).startsWith('asl.sniper.')) k++;
    while (k < out.length && (out[k]!.text.startsWith(' ') || isSan(out[k]!))) k++;
    if (k > j) {
      const span = out.slice(i, k);
      out.splice(i, k - i, ...span.filter((l) => !isSan(l)), ...span.filter(isSan));
    }
    i = k - 1;
  }
  // Each line's emblem: the unit it is about, else its side; a result, ROF or Residual FP line without one is its shot's.
  const bySeq = new Map(events.map((e) => [e.seq, e]));
  let entryNation: string | undefined;
  const named = out.map((l) => {
    const e = bySeq.get(l.seq);
    const nation = l.kind === 'phase' ? sideNation(l.phase?.side) : e ? eventNation(e) : undefined;
    if (!l.text.startsWith(' ')) entryNation = nation;
    const n = nation ?? (l.text.startsWith(' ') ? entryNation : undefined);
    return { ...l, ...(n ? { nation: n } : {}) };
  });
  // No line ever shows a raw piece id: anything that slipped through is named here.
  const ids = (t: string) => nameIds(env, t);
  return named.map((l) => ({
    ...l,
    text: ids(l.text),
    ...(l.detail ? { detail: ids(l.detail) } : {}),
    ...(l.title ? { title: ids(l.title) } : {}),
    ...(l.rows ? { rows: l.rows.map((r) => ({ ...r, v: ids(r.v), ...(r.mods ? { mods: r.mods.map(ids) } : {}) })) } : {}),
  }));
}
