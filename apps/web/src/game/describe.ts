import type { GameState, LoggedEvent, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { isCz, UNKNOWN_DEF_ID, buildingHexes, OPP_EVENT, FORTIFIED_DRM, fortifiedState, STRAY_HIT_EVENT, type StrayHitEvent, SKY_NAME, chartLabel, entrenchmentAt, minefieldAt, rubbleAt, fortifiedKnownTo, defOf, hexOfLoc, levelOfLoc, entryAfterFireParams, entryGroupsParams, secretLengthParams, fortifiedParams, fortKindName, hexOf, shownCounter, type FortRecord, scatterParams, isVisibleTo, isWeaponDef, statics, weatherLabel, type CounterDef, type IftResult, type VariableReinforcementsEvent, type EntryOrderDrEvent, type EntryLossesEvent, entryOrderDrParams, entryOrderLabel, type ForceChartEvent, type ScatterState, type ScatterLanding, type EntryGroupsState, type Weather, NATION, PHASE_NAME, defLabel, hexName, hexNamer, humanize, nameIds, nationName, pieceLabel, sideNameOf, entryStretchParams, type LeaderReliefEvent, type OnceDrEvent, type OnceDrNmcEvent, type OnceDrRallyEvent, type LeaderPtcEvent, type RoutStep, sideNationalities } from '@asl/rules';
import type { SeenPiece } from './lastSeen';
import { oppDesignatedText } from './opportunityFire';
import { sprayText } from './sprayingFire';
import { strayHitText } from './overstacking';
import { t, type MessageKey } from '../i18n';

// The naming helpers live in @asl/rules (labels.ts) so the server can name units too; re-exported for the many callers here.
export { NATION, PHASE_NAME, defLabel, hexName, hexNamer, humanize, nameIds, nationName, pieceLabel, sideNameOf };

/**
 * The side a phase belongs to, to name it by: the DEFENDER's in the Defensive Fire Phase (SK1 3.4: "the DEFENDER may
 * fire"; a card's "Russian Defensive Fire Phase" is the Russians' own), the ATTACKER's otherwise.
 */
export function phaseSide(phase: string, attacker: SideId, sides: readonly SideId[]): SideId {
  return phase === 'DFPh' ? (sides.find((s) => s !== attacker) ?? attacker) : attacker;
}

/** The key a table gives an engine id, if it gives one (the engine sends its ids as strings). */
const keyIn = <K extends MessageKey>(table: Readonly<Record<string, K>>, id: string | undefined): K | undefined => (id === undefined ? undefined : table[id]);

/** Ammunition names for the log (SK4 6.2). */
const AMMO_LABEL = {
  HE: 'game.describe.ammoHe',
  AP: 'game.describe.ammoAp',
  HEAT: 'game.describe.ammoHeat',
  APCR: 'game.describe.ammoApcr',
  APDS: 'game.describe.ammoApds',
  SMOKE: 'game.describe.ammoSmoke',
  WP: 'game.describe.ammoWp',
} as const satisfies Record<string, MessageKey>;
/** An ammunition's name for the log, if it has one. */
const ammoName = (ammo: string | undefined): string | undefined => {
  const key = keyIn(AMMO_LABEL, ammo);
  return key && t(key);
};

const CLEAR_NAME = {
  wire: 'game.describe.clearWire',
  rubble: 'game.describe.clearRubble',
  roadblock: 'game.describe.clearRoadblock',
  mines: 'game.describe.clearMines',
  setDc: 'game.describe.clearSetDc',
} as const satisfies Record<string, MessageKey>;
/** What a Clearance clears, for the log, if the log names it. */
const clearName = (kind: string): string | undefined => {
  const key = keyIn(CLEAR_NAME, kind);
  return key && t(key);
};
const CLEAR_RULE: Record<string, string> = { wire: 'B24.73', rubble: 'B24.71', roadblock: 'B24.76', mines: 'B24.74', setDc: 'B24.75' };
// The IFT results keep their chart forms ("1KIA", "K/2", "1MC"); the engine's own kinds pass through.
const resultText = (r: IftResult) =>
  r.kind === 'none' ? t('game.describe.noEffect') : r.kind === 'KIA' ? `${r.n}KIA` : r.kind === 'K' ? `K/${r.n}` : r.kind === 'MC' ? `${r.n}MC` : r.kind;

/** Why a SW did not keep its Rate of Fire (SK1 1.2.4, 3.2). */
const ROF_LOSS = {
  cowered: 'game.describe.rofCowered',
  pinned: 'game.describe.rofPinned',
  fpf: 'game.describe.rofFpf',
  afph: 'game.describe.rofAfph',
  final: 'game.describe.rofFinal',
  firstFired: 'game.describe.rofFirstFired',
} as const satisfies Record<string, MessageKey>;

/** Why a SW did not keep its ROF, as the log and the dice toast say it (`sk1.fire.rof`'s `why`). */
export const rofLossText = (why: string): string => {
  const key = keyIn(ROF_LOSS, why);
  return key ? t(key) : why;
};

/** Why a Gun did not keep its ROF (`sk2.ordnance.rof`'s `why`), as the log and the toast say it. */
const GUN_ROF_LOSS = {
  intensive: 'game.describe.gunRofIntensive',
  malfunction: 'game.describe.gunRofMalfunction',
  pinned: 'game.describe.gunRofPinned',
  afph: 'game.describe.rofAfph',
  area: 'game.describe.gunRofArea',
} as const satisfies Record<string, MessageKey>;
export const gunRofLossText = (why: string): string => {
  const key = keyIn(GUN_ROF_LOSS, why);
  return key ? t(key) : why;
};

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
  return sniper ? t('game.describe.sniperAttackCause', { rule: `A${sniper[1]!.replace(/^A/, '')}` }) : humanize(env, cause);
}

/**
 * A roll as its toast names it: a wound's severity dr by its cause (A17.11, "Wound severity (Sniper attack, A14.3, A17.11)"),
 * a Sniper attack's other rolls by its rule, anything else with its pieces and hexes named for people.
 */
export function rollLabel(env: QueryEnv, label: string): string {
  const wound = /^(.+): wound severity$/.exec(label);
  if (wound) return t('game.describe.woundSeverity', { cause: woundCause(env, wound[1]!) });
  return humanize(env, label.replace(/^Sniper \(ASLRB ([^)]+)\)/, (_, rule: string) => t('game.describe.sniperAttackRule', { rule })));
}

/** What the log calls each kind of fire attack. */
const FIRE_MODE_NAME = {
  prep: 'game.describe.modePrep',
  first: 'game.describe.modeFirst',
  subsequentFirst: 'game.describe.modeSubsequentFirst',
  fpf: 'game.describe.modeFpf',
  final: 'game.describe.modeFinal',
  advancing: 'game.describe.modeAdvancing',
  bounding: 'game.describe.modeBounding',
} as const satisfies Record<string, MessageKey>;
/** A fire attack's kind as the log calls it; plain "Fire" for a mode it does not name. */
const fireModeName = (mode: string | undefined): string => {
  const key = keyIn(FIRE_MODE_NAME, mode);
  return key ? t(key) : t('game.describe.fire');
};

/** What the log calls each Heat of Battle result (ASLRB A15.1's table), and the rule of each. */
const HOB_RESULT = {
  hero: 'game.describe.hobHero',
  harden: 'game.describe.hobHarden',
  berserk: 'game.describe.hobBerserk',
  surrender: 'game.describe.hobSurrender',
} as const satisfies Record<string, MessageKey>;
/** A Heat of Battle result as the log calls it; the engine's id for one it does not name. */
const hobResult = (r: string): string => {
  const key = keyIn(HOB_RESULT, r);
  return key ? t(key) : r;
};
const HOB_RULE: Record<string, string> = { hero: 'A15.21', harden: 'A15.3', berserk: 'A15.4', surrender: 'A15.5' };

/** The labels of a list of explain notes (`{ id, label? }`) as the events carry them. */
/**
 * A DR written out colored die first, as ASL reads it: "5+3=8" for white 3, colored 5. The log
 * draws every "c+w=t" as the two dice, so each two-dice roll is written this way.
 */
const drText = (dr: readonly number[]) => `${dr[1]}+${dr[0]}=${dr[0]! + dr[1]!}`;
/** The hexsides of the hex grid by `sideToward`'s numbering (0 south-east, clockwise), as the wind and falling rubble name them. */
const HEXSIDE_NAME = [
  'game.describe.hexsideSe',
  'game.describe.hexsideS',
  'game.describe.hexsideSw',
  'game.describe.hexsideNw',
  'game.describe.hexsideN',
  'game.describe.hexsideNe',
] as const satisfies readonly MessageKey[];
/** A hexside's name by its number. */
const hexsideName = (n: number): string | undefined => {
  const key = HEXSIDE_NAME[n];
  return key === undefined ? undefined : t(key);
};
const noteLabels = (xs: unknown) => ((xs as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter((l): l is string => !!l);


/**
 * A morale check's or rally's outcome in words. A SMC is never Casualty Reduced: the casualty-reduction result wounds him
 * (SK1 3.2: Casualty Reduction "wounds a SMC"). A second wound shows nothing new on the board, its only penalty being
 * +1 on any later wound severity dr (SK1 3.2), so the log says "wounded" rather than "reduced".
 */
export function checkOutcomeText(env: QueryEnv, unit: string, outcome: string): string {
  if (outcome === 'stepReduced') return t('game.describe.stepReduced');
  const pc = env.state.pieces[unit];
  if (outcome === 'reduced' && pc && defOf(env, pc).kind === 'leader') return t('game.describe.wounded');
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
    return t('game.describe.forUnits', { label: m ? `${m[1]}${Number(m[2]) * n} ${m[3]}` : l, count: n });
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
  const sniperLoc = (loc: string) => (levelOfLoc(loc) ? t('game.describe.hexLevel', { hex: hexLabel(hexOfLoc(loc)), level: levelOfLoc(loc) }) : hexLabel(hexOfLoc(loc)));
  // A CC Location as players name it (its hex with the board letter, and its level).
  const ccLoc = sniperLoc;
  const sniperSide = (side: unknown) => statics(env).scenario.sides.find((x) => x.side === side)?.name ?? String(side);
  /** A Sniper target by its public token (ASLRB A14.2, A14.23): a unit, a "?" stack or one of its units by number, the enemy Sniper (named by its side). */
  const sniperTarget = (token: string, attacker?: unknown): string => {
    if (token === 'sniper') {
      const side = statics(env).scenario.sides.find((x) => attacker !== undefined && x.side !== attacker)?.name ?? null;
      return side === null ? t('game.describe.sniperTargetEnemy') : t('game.describe.sniperTargetSide', { side });
    }
    return token === 'cz' ? t('game.describe.sniperTargetStack') : token.startsWith('cz:') ? t('game.describe.sniperTargetConcealed', { n: token.slice(3) }) : token.startsWith('u:') ? t('game.describe.sniperTargetUnseen', { n: token.slice(2) }) : env.state.pieces[token] ? pieceLabel(env, env.state.pieces[token]!) : token;
  };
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
  const locText = sniperLoc;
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
    if (!p['cowered']) return t('game.describe.strengthColumn', { column: column ?? '—' });
    const from = fpColumn(p['fp'] as number);
    const shift = p['cowerShift'] as number | undefined;
    if (!shift) return t('game.describe.strengthCowered', { from, column: column ?? '—' });
    const lowest = (env.statics as { tables: { iftColumns: number[] } }).tables.iftColumns[0];
    const why = ((p['inexperienced'] as string[] | undefined) ?? []).map((id) => {
      const q = env.state.pieces[id] ? (defOf(env, env.state.pieces[id]!) as { quality?: string }).quality : undefined;
      return q === 'C' ? t('game.describe.strengthConscript', { unit: name(id) }) : q === 'G' ? t('game.describe.strengthGreen', { unit: name(id) }) : name(id);
    });
    const units = why.join(', ');
    const cower =
      shift > 1 && why.length
        ? shift === 2
          ? t('game.describe.strengthCowerTwoWhy', { units })
          : t('game.describe.strengthCowerManyWhy', { shift, units })
        : shift === 1
          ? t('game.describe.strengthCowerOne')
          : shift === 2
            ? t('game.describe.strengthCowerTwo')
            : t('game.describe.strengthCowerMany', { shift });
    return column === null ? t('game.describe.strengthCowerBelow', { from, cower, lowest: String(lowest) }) : t('game.describe.strengthCowerTo', { from, cower, column });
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
    return ft ? [] : [t('game.describe.fortifiedSecretNote')];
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
          text: t('game.describe.phaseTurn', { turn: String(p['turn']), side: sideNameOf(env, side), phase: PHASE_NAME[p['phase'] as string] ?? String(p['phase']) }),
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
              return why.length ? t('game.describe.attackFpPartWhy', { unit: name(x.piece), base: x.base, fp: x.fp, why: why.join(', ') }) : t('game.describe.attackFpPart', { unit: name(x.piece), base: x.base, fp: x.fp });
            })
          : noteLabels(p['fpExplain']);
        const fp = fpMods.join(fpParts?.length ? '; ' : ', ');
        const secretFort = secretFortifiedNote(p);
        const drm = [...noteLabels(p['explain']), ...secretFort].join(', ');
        // Concealed targets are attacked as Area Fire at a lower FP (SK4 8.3.2): their own figure, without naming them.
        const area = p['area'] as { targets: string[]; fp: number; column: number | null; fpExplain?: unknown } | undefined;
        // A SW MG beyond 16 hexes attacks unbroken Infantry as Area Fire (SK1/SK4 4.1; ASLRB A9.4).
        const mgLong = p['mgLong'] as { targets: string[]; fp: number; column: number | null; fpExplain?: unknown } | undefined;
        const areaCol = area ? (area.column ?? null) : null;
        const mgCol = mgLong ? (mgLong.column ?? null) : null;
        const areaText = `${area ? `; ${areaCol === null ? t('game.describe.attackAreaConcealedNoColumn', { count: area.targets.length, fp: area.fp }) : t('game.describe.attackAreaConcealed', { count: area.targets.length, fp: area.fp, column: areaCol })}` : ''}${mgLong ? `; ${mgCol === null ? t('game.describe.attackAreaMgLongNoColumn', { fp: mgLong.fp }) : t('game.describe.attackAreaMgLong', { fp: mgLong.fp, column: mgCol })}` : ''}`;
        const areaFp = area ? noteLabels(area.fpExplain).join(', ') : '';
        const detail = [fp ? t('game.describe.attackDetailFp', { mods: fp }) : '', areaFp ? t('game.describe.attackDetailAreaFp', { mods: areaFp }) : '', drm ? t('game.describe.attackDetailDrm', { mods: drm }) : ''].filter(Boolean).join(' · ');
        const a = p['attack'] as { target: string; parts: string[]; mode?: string; at?: Record<string, [string, string]>; snap?: [string, string]; spray?: string[] };
        // Full ASL Spraying Fire (ASLRB A9.5): each Location's attack names both; one DR for the two.
        const sprayed = sprayText(a.spray, hexLabel);
        // The hexes fired from: on the event since 2026-10-26, else where the firers (or whoever holds
        // them, for a Gun or SW) stand now.
        const from = (p['from'] as string[] | undefined) ?? [...new Set(a.parts.map(hexOfNow).filter((h): h is string => !!h))];
        const directors = ((a as { directors?: string[] }).directors ?? []).filter((d) => !hiddenFrom(d));
        const drmNotesOf = [...noteLabels(p['explain']), ...secretFort];
        const signedDrm = `${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`;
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
            title: t('game.describe.setDcTitle', { where }),
            rows: [
              { k: t('game.describe.rowStrength'), v: t('game.describe.rowStrengthValue', { fp: String(p['fp']), strength }), mods: fpMods },
              ...(area ? [{ k: t('game.describe.rowAreaFire'), v: areaCol === null ? t('game.describe.rowAreaConcealedNoColumn', { count: area.targets.length, fp: area.fp }) : t('game.describe.rowAreaConcealed', { count: area.targets.length, fp: area.fp, column: areaCol }), mods: noteLabels(area.fpExplain) }] : []),
              { k: t('game.describe.rowRoll'), v: t('game.describe.rowDr', { dr: drText(dr) }) },
              { k: t('game.describe.rowDrmAll'), v: signedDrm, mods: drmNotesOf.length ? drmNotesOf : [t('game.describe.rowDrmNone')] },
            ],
            text: t('game.describe.setDcText', { where, fp: String(p['fp']), strength, area: areaText, dr: drText(dr), drm: signedDrm }),
            ...(detail ? { detail } : {}),
          });
          break;
        }
        if (thrown) {
          const atThrower = thrown.loc === 'thrower';
          out.push({
            seq: e.seq,
            kind: 'fire',
            title: t(atThrower ? 'game.describe.thrownDcTitleOwn' : 'game.describe.thrownDcTitle', { thrower: name(thrown.thrower), hex: hexLabel(a.target) }),
            rows: [
              { k: t('game.describe.rowStrength'), v: t('game.describe.rowStrengthValue', { fp: String(p['fp']), strength }), mods: fpMods },
              ...(area ? [{ k: t('game.describe.rowAreaFire'), v: areaCol === null ? t('game.describe.rowAreaConcealedNoColumn', { count: area.targets.length, fp: area.fp }) : t('game.describe.rowAreaConcealed', { count: area.targets.length, fp: area.fp, column: areaCol }), mods: noteLabels(area.fpExplain) }] : []),
              { k: t('game.describe.rowRoll'), v: t('game.describe.rowDr', { dr: drText(dr) }) },
              { k: t('game.describe.rowDrmAll'), v: signedDrm, mods: drmNotesOf.length ? drmNotesOf : [t('game.describe.rowDrmNone')] },
            ],
            text: t(atThrower ? 'game.describe.thrownDcTextOwn' : 'game.describe.thrownDcText', { thrower: name(thrown.thrower), hex: hexLabel(a.target), fp: String(p['fp']), strength, area: areaText, dr: drText(dr), drm: signedDrm }),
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
            title: t('game.describe.attackTitle', { firers: firers.map(name).join(', '), hex: hexLabel(a.target), kind: t('game.describe.attackWithMol', { mode: fireModeName(a.mode) }) }),
            rows: [
              { k: t('game.describe.rowMol'), v: t('game.describe.molThrowsAt', { unit: name(mol!), target: name(alone) }) },
              { k: t('game.describe.rowRoll'), v: t('game.describe.molRollToKill', { dr: drText(dr) }) },
            ],
            text: t('game.describe.molText', { mode: fireModeName(a.mode), target: name(alone), hex: hexLabel(a.target), dr: drText(dr) }),
            ...(from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target } } : {}),
          });
          break;
        }
        // The kind of fire, with a MOL, a Snap Shot or Spraying Fire said after it: shorter in the heading than in the line.
        const mode = firers.length ? fireModeName(a.mode) : t('game.describe.residualFp');
        const withMol = mol ? t('game.describe.attackWithMol', { mode }) : mode;
        const snapped = a.snap ? t('game.describe.attackSnapShot', { kind: withMol }) : withMol;
        const titleKind = a.spray ? t('game.describe.attackSpraying', { kind: snapped }) : snapped;
        // The line names the two SMC firing a Gun's IFE as a non-qualified MMC (ASLRB A21.13) after the kind of fire.
        const modePair = pair ? t('game.describe.attackPair', { mode, first: name(pair[0]), second: name(pair[1]) }) : mode;
        const withMolText = mol ? t('game.describe.attackWithMol', { mode: modePair }) : modePair;
        const textKind = `${a.snap ? t('game.describe.attackSnapShotAt', { kind: withMolText, hexes: a.snap.map(hexLabel).join('-') }) : withMolText}${sprayed}`;
        out.push({
          seq: e.seq,
          kind: 'fire',
          title: t('game.describe.attackTitle', { firers: firers.length ? firers.map(name).join(', ') : t('game.describe.residualFp'), hex: hexLabel(a.target), kind: titleKind }),
          rows: [
            ...(directors.length ? [{ k: t('game.describe.rowDirected'), v: directors.map(name).join(', ') }] : []),
            // Full ASL: a Gun's IFE fired by two SMC as a non-qualified MMC (ASLRB A21.13, C2.29).
            ...(pair ? [{ k: t('game.describe.rowFiredBy'), v: t('game.describe.firedByPair', { first: name(pair[0]), second: name(pair[1]) }) }] : []),
            ...(mol ? [{ k: t('game.describe.rowMol'), v: t('game.describe.molThrows', { unit: name(mol) }) }] : []),
            { k: t('game.describe.rowStrength'), v: t('game.describe.rowStrengthValue', { fp: String(p['fp']), strength }), mods: fpMods },
            ...(area ? [{ k: t('game.describe.rowAreaFire'), v: areaCol === null ? t('game.describe.rowAreaConcealedNoColumn', { count: area.targets.length, fp: area.fp }) : t('game.describe.rowAreaConcealed', { count: area.targets.length, fp: area.fp, column: areaCol }), mods: noteLabels(area.fpExplain) }] : []),
            ...(mgLong ? [{ k: t('game.describe.rowAreaFire'), v: mgCol === null ? t('game.describe.rowAreaMgLongNoColumn', { fp: mgLong.fp }) : t('game.describe.rowAreaMgLong', { fp: mgLong.fp, column: mgCol }), mods: noteLabels(mgLong.fpExplain) }] : []),
            { k: t('game.describe.rowRoll'), v: t('game.describe.rowDr', { dr: drText(dr) }) },
            // The DRM every target shares; a target's own (its TEM, a FT it holds) is on its result.
            { k: t('game.describe.rowDrmAll'), v: signedDrm, mods: drmNotesOf.length ? drmNotesOf : [t('game.describe.rowDrmNone')] },
          ],
          // A cowering attack (original doubles, no leader directing; SK1 3.2) is resolved columns lower: both shown.
          text: t('game.describe.attackText', { kind: textKind, hex: hexLabel(a.target), fp: String(p['fp']), strength, area: areaText, dr: drText(dr), drm: signedDrm }),
          ...(detail ? { detail } : {}),
          ...(from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target, ...(a.at ? { at: a.at } : {}), ...(a.snap ? { snap: a.snap } : {}) } } : {}),
        });
        break;
      }
      case 'sk1.fire.noLos': {
        const a = p['attack'] as { target: string; parts: string[]; mode?: string; at?: Record<string, [string, string]>; snap?: [string, string]; spray?: string[] };
        const from = (p['from'] as string[]).map(hexLabel).join(', ');
        const snapped = a.snap ? t('game.describe.attackSnapShotAt', { kind: fireModeName(a.mode), hexes: a.snap.map(hexLabel).join('-') }) : fireModeName(a.mode);
        const why = p['obstructed'] ? t('game.describe.noLosObstructed') : t('game.describe.noLosBlocked', { blockers: (p['blockedBy'] as string[]).join('; ') });
        const params = { kind: `${snapped}${sprayText(a.spray, hexLabel)}`, hex: hexLabel(a.target), from, why, units: a.parts.map(name).join(', ') };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: p['dr'] ? t(p['cowered'] ? 'game.describe.noLosTextDrCowers' : 'game.describe.noLosTextDr', { ...params, dr: drText(p['dr'] as number[]) }) : t('game.describe.noLosText', params),
          los: { from: p['from'] as string[], to: a.target, ...(a.at ? { at: a.at } : {}), ...(a.snap ? { snap: a.snap } : {}), blocked: true },
        });
        break;
      }
      case 'sk1.fire.noDr': {
        // Full ASL: an attack whose DR could yield no game result other than a SAN is resolved without one (ASLRB A14.1).
        const a = p['attack'] as { target: string; parts: string[]; mode?: string; at?: Record<string, [string, string]>; snap?: [string, string]; spray?: string[] };
        const kind = a.parts.length ? (fireModeName(a.mode)) : t('game.describe.residualFp');
        const from = (p['from'] as string[] | undefined) ?? [];
        const drm = p['drm'] as number;
        const mods = noteLabels(p['explain']);
        const params = { kind: `${a.snap ? t('game.describe.attackSnapShotAt', { kind, hexes: a.snap.map(hexLabel).join('-') }) : kind}${sprayText(a.spray, hexLabel)}`, hex: hexLabel(a.target), fp: String(p['fp']), drm: `${drm >= 0 ? '+' : ''}${drm}` };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: (p['column'] ?? null) === null ? t('game.describe.noDrTextNoColumn', params) : t('game.describe.noDrText', { ...params, column: String(p['column']) }),
          ...(mods.length ? { detail: t('game.describe.attackDetailDrm', { mods: mods.join(', ') }) } : {}),
          ...(from.length && from.some((h) => h !== a.target) ? { los: { from: from.filter((h) => h !== a.target), to: a.target, ...(a.at ? { at: a.at } : {}), ...(a.snap ? { snap: a.snap } : {}) } } : {}),
        });
        break;
      }
      case 'sk1.fire.result': {
        // A concealed unit the viewer cannot see is its "?" (what the attack did, not what it hit, SK4 8.3); a hidden one is not mentioned.
        if (hiddenFrom(p['unit'] as string)) {
          if (env.state.pieces[p['unit'] as string]?.tags['concealed'] === true) out.push({ seq: e.seq, kind: 'fire', text: `  ${t('game.describe.resultConcealed', { result: resultText(p['result'] as IftResult), dr: String(p['finalDr']) })}` });
          break;
        }
        // A unit's own modifier to the attack's DR (-1 vs a FT possessor) is why its final DR differs.
        const own = noteLabels(p['explain']).join(', ');
        if (p['critical']) {
          out.push({ seq: e.seq, kind: 'fire', text: `  ${t('game.describe.resultCritical', { unit: name(p['unit'] as string) })}` });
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
        const res = { unit: name(p['unit'] as string), result: resultText(p['result'] as IftResult), dr: String(p['finalDr']) };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: `  ${own ? t(noCheck ? 'game.describe.resultLineOwnNoCheck' : 'game.describe.resultLineOwn', { ...res, own }) : t(noCheck ? 'game.describe.resultLineNoCheck' : 'game.describe.resultLine', res)}`,
          rows: [{ k: t('game.describe.rowResult'), v: t('game.describe.resultRow', { unit: res.unit, dr: res.dr }), mods: noteLabels(p['explain']), out: noCheck ? t('game.describe.resultRowNoCheck') : res.result }],
        });
        break;
      }
      case 'sk1.fire.dm': {
        const units = (p['units'] as string[]).filter((u) => !hiddenFrom(u));
        if (units.length) out.push({ seq: e.seq, kind: 'fire', text: `  ${t('game.describe.dmPlaced', { units: units.map(name).join(', ') })}` });
        break;
      }
      case 'sk1.fire.rof': {
        const colored = p['colored'] as number;
        for (const k of p['kept'] as { sw: string; rof: number }[]) {
          out.push({ seq: e.seq, kind: 'fire', text: `  ${t('game.describe.rofKept', { sw: name(k.sw), dr: colored, rof: k.rof })}` });
        }
        for (const l of p['lost'] as { sw: string; rof: number; why: string }[]) {
          out.push({ seq: e.seq, kind: 'fire', text: `  ${l.why === 'exceeded' ? t('game.describe.rofLostExceeded', { sw: name(l.sw), dr: colored, rof: l.rof }) : t('game.describe.rofLost', { sw: name(l.sw), why: rofLossText(l.why) })}` });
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
          const parts = [t('game.describe.residualHalf', { column: r.column, half })];
          if (r.outside) parts.push(t('game.describe.residualOutside', { count: r.outside }));
          if (r.bonus) parts.push(t('game.describe.residualAirBurst', { count: r.bonus }));
          why = parts.join(', ');
        }
        const left = { fp: String(p['value']), hex: hexLabel(p['hex'] as string) };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${why ? t('game.describe.residualLeftWhy', { ...left, why }) : t('game.describe.residualLeft', left)}` });
        break;
      }
      case 'sk1.fire.rofDeclined':
        out.push({ seq: e.seq, kind: 'fire', text: `  ${t('game.describe.rofDeclined', { sw: name(p['sw'] as string), fp: String(p['residual']), hex: hexLabel(p['hex'] as string) })}` });
        break;
      case 'sk1.check': {
        if (hiddenFrom(p['unit'] as string)) break;
        const leaderLoss = /^LL[MT]C$/.test(String(p['reason']));
        const notes = (p['explain'] as { id?: string; label?: string }[] | undefined) ?? [];
        const reversed = leaderLoss ? notes.find((n) => n.id === 'mc.mod')?.label?.match(/^\+\d+/)?.[0] : undefined;
        // What raised the Morale it rolled against (full ASL: a Commissar's +1, ASLRB A25.221).
        const raised = ((p['targetExplain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean);
        const vsText = `${p['target']}${raised.length ? ` (${raised.join(', ')})` : ''}`;
        const fpf = p['reason'] === 'FPF';
        const chk = { unit: name(p['unit'] as string), dr: dr2(p['dr'], p['unit'] as string), final: String(p['final']), vs: vsText };
        const outcome = checkOutcomeText(env, p['unit'] as string, String(p['outcome']));
        const check = String(leaderLoss ? p['reason'] : p['kind']);
        out.push({
          seq: e.seq,
          kind: 'check',
          // An FPF NMC rolls nothing: it is the attack's Original DR, on the units that fired (SK1 3.3.1).
          text: `  ${fpf ? t('game.describe.checkFpf', { ...chk, outcome }) : reversed ? t('game.describe.checkLineReversed', { ...chk, check, mod: reversed, outcome }) : t('game.describe.checkLine', { ...chk, check, outcome })}`,
          detail: [p['reason'] as string, ...((p['explain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean)].join(', '),
          rows: [
            {
              k: fpf ? t('game.describe.checkRowFpf') : String(p['kind']),
              v: fpf
                ? t('game.describe.checkRowFpfValue', chk)
                : p['reason']
                  ? reversed
                    ? t('game.describe.checkRowReasonReversed', { ...chk, reason: String(p['reason']), mod: reversed })
                    : t('game.describe.checkRowReason', { ...chk, reason: String(p['reason']) })
                  : t('game.describe.checkRowValue', chk),
              mods: noteLabels(p['explain']),
              out: outcome,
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
              ? step.by!.some(hiddenFrom)
                ? t('game.describe.routInterdiction')
                : t('game.describe.routInterdictionBy', { units: step.by!.map(name).join(', ') })
              : step.interdiction === 'lowCrawl'
                ? t('game.describe.routNoInterdictionLowCrawl')
                : step.interdiction === 'notOpen'
                  ? t('game.describe.routNoInterdictionNotOpen')
                  : step.interdiction === 'entrenched'
                    ? t('game.describe.routNoInterdictionEntrenched')
                    : t('game.describe.routNoInterdictionNoEnemy');
          // Interdiction is decided along an unhindered LOS, already traced: clicking the line draws it as a shot's does.
          const interdictors = step.interdiction === 'checked' && step.byFrom?.length && !step.by!.some(hiddenFrom) ? [...new Set(step.byFrom)].filter((h) => h !== step.to) : [];
          out.push({ seq: e.seq, kind: 'info', text: t(step.lowCrawl ? 'game.describe.routLowCrawl' : 'game.describe.routStep', { unit: name(step.unit), hex: where, why }), ...(interdictors.length ? { los: { from: interdictors, to: step.to } } : {}) });
          // Full ASL: the destination re-figured on entering (ASLRB A10.51), naming the Known enemy unit that caused it.
          const rf = step.refigured;
          if (rf) {
            const by = rf.enemy && !hiddenFrom(rf.enemy) ? rf.enemy : null;
            const refigured = by ? t(rf.old === rf.from ? 'game.describe.routRefiguredAdjacent' : 'game.describe.routRefiguredInView', { hex: hexLabel(rf.from), unit: name(by) }) : t('game.describe.routRefigured', { hex: hexLabel(rf.from) });
            out.push({ seq: e.seq, kind: 'info', text: `  ↻ ${refigured}` });
          }
          break;
        }
        if (pc && isWeaponDef(defOf(env, pc))) {
          const gun = defOf(env, pc).kind === 'gun';
          if (loc.kind === 'held' && loc.by) out.push({ seq: e.seq, kind: 'info', text: `  ⇄ ${t(gun ? 'game.describe.swManned' : 'game.describe.swCarried', { weapon: name(pc.id), unit: name(loc.by) })}` });
          else if (loc.kind === 'hex' && loc.hex) out.push({ seq: e.seq, kind: 'info', text: `  ⤓ ${t('game.describe.swLeft', { weapon: name(pc.id), hex: hexLabel(loc.hex) })}` });
        }
        break;
      }
      case 'piece.eliminated': {
        const pc = env.state.pieces[p['id'] as string];
        // A full ASL "?" counter coming off (A12.11): the stack's "?" or a Dummy, never a unit.
        if (pc && isCz(pc)) {
          if (dummyCovered.has(e.seq)) break;
          const czWhy = { lost: 'game.describe.czLost', lone: 'game.describe.czLone', combined: 'game.describe.czCombined', detected: 'game.describe.czDetected', moved: 'game.describe.czMoved', open: 'game.describe.czOpen', attacked: 'game.describe.czAttacked', checks: 'game.describe.czChecks', shown: 'game.describe.czShown' } as const satisfies Record<string, MessageKey>;
          const czKey = keyIn(czWhy, p['reason'] as string);
          const why = czKey ? t(czKey) : String(p['reason']);
          out.push({ seq: e.seq, kind: 'info', text: `  ? ${t('game.describe.czRemoved', { why })}` });
          break;
        }
        // One pair of parentheses: a reason that cites its rule joins the citation ("(failed to rally under a Commissar, ASLRB A25.222)").
        const cites = /^(.*) \(([^()]*)\)$/.exec(String(p['reason']));
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${t('game.describe.pieceEliminated', { unit: pc ? pieceLabel(env, pc) : String(p['id']), reason: cites ? `${cites[1]}, ${cites[2]}` : String(p['reason']) })}` });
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
          out.push({ seq: e.seq, kind: 'info', text: `  ◎ ${t(ownFp ? 'game.describe.acqLostOwnFp' : 'game.describe.acqLost', { unit: name(id) })}` });
          break;
        }
        if (tags['malf'] !== true) break;
        const pc = env.state.pieces[p['id'] as string];
        const d = pc && defOf(env, pc);
        if (!pc || !d || d.kind !== 'sw') break;
        const holder = pc.loc.kind === 'held' ? env.state.pieces[pc.loc.by] : undefined;
        const malf = d.fixed && holder ? t('game.describe.swMalfunctionsFixed', { vehicle: pieceLabel(env, holder), weapon: d.type }) : t('game.describe.swMalfunctions', { weapon: name(pc.id) });
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${malf}` });
        break;
      }
      case 'sk3.vehicle.repair': {
        const v = env.state.pieces[p['vehicle'] as string];
        const w = p['weapon'] as string;
        const wp = w !== 'ma' ? env.state.pieces[w] : undefined;
        const wd = wp ? defOf(env, wp) : undefined;
        const what = w === 'ma' ? t('game.describe.repairMa') : wd && wd.kind === 'sw' ? wd.type : t('game.describe.repairMg');
        const rep = { vehicle: v ? pieceLabel(env, v) : String(p['vehicle']), weapon: what, dr: String(p['dr']) };
        const RESULT: Record<string, string> = { repaired: t('game.describe.repairRepaired', rep), disabled: w === 'ma' ? t('game.describe.repairRecalled', rep) : t('game.describe.repairDisabled', rep), none: t('game.describe.repairNone', rep) };
        out.push({ seq: e.seq, kind: 'info', text: `  ${p['result'] === 'repaired' ? '✔' : '✖'} ${RESULT[p['result'] as string] ?? t('game.describe.repairOther', { ...rep, result: String(p['result']) })}` });
        break;
      }
      case 'piece.replaced': {
        // An ELR replacement (and a Japanese Step Reduction) has its own line below, with the reason; losses before entry (SSR) are summed up above.
        if (p['reason'] === 'elr' || p['reason'] === 'ssr' || p['reason'] === 'deploy' || p['reason'] === 'step') break;
        const to = counters[p['defId'] as string];
        // Full ASL Battle Hardening (ASLRB A15.3): an exchange up, not a loss; its own line (`asl.hob.hardened`) says so.
        if (p['reason'] === 'bh') break;
        const swap = { unit: asDef(p['id'] as string, p['from'] as string | undefined), counter: to ? defLabel(to) : String(p['defId']) };
        // Full ASL: an 8-0 or 8-1 made a Commissar at setup (ASLRB A25.22): an exchange, not a loss.
        if (p['reason'] === 'commissar-sub') {
          out.push({ seq: e.seq, kind: 'info', text: `  ★ ${t('game.describe.replacedCommissarSub', swap)}` });
          break;
        }
        // A Casualty Reduction says what caused it when a Commissar did (ASLRB A25.222): its `sk1.casualtyReduced` follows.
        const crWhy = p['reason'] === 'cr' ? (events.slice(i + 1, i + 3).find((f) => f.type === 'sk1.casualtyReduced' && (f.payload as { unit?: string }).unit === p['id'])?.payload as { reason?: string } | undefined)?.reason : undefined;
        if (crWhy && /Commissar/.test(crWhy)) {
          out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${t('game.describe.replacedCommissarCr', swap)}` });
          break;
        }
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ${p['reason'] === 'recombine' ? '↑' : '↓'} ${t(p['reason'] === 'cr' ? 'game.describe.replacedCr' : p['reason'] === 'commissar' ? 'game.describe.replacedCommissar' : p['reason'] === 'rally' ? 'game.describe.replacedRally' : 'game.describe.replacedBecomes', swap)}`,
        });
        break;
      }
      case 'ssr.setup-deploy': {
        // A squad split into two half-squads at setup (SSR).
        const from = counters[p['from'] as string];
        const to = counters[p['to'] as string];
        const dep = { squad: from ? defLabel(from) : String(p['from']), hs: to ? defLabel(to) : String(p['to']) };
        out.push({ seq: e.seq, kind: 'info', text: `  ⇉ ${p['rule'] ? t('game.describe.deployedAsTwoRule', { ...dep, rule: String(p['rule']) }) : t('game.describe.deployedAsTwo', dep)}` });
        break;
      }
      case 'sk1.elr': {
        const to = counters[p['to'] as string];
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ↓ ${t('game.describe.elrReplaced', { unit: asDef(p['unit'] as string, p['from'] as string), counter: to ? defLabel(to) : String(p['to']), failedBy: String(p['failedBy']), elr: String(p['elr']) })}`,
        });
        break;
      }
      case 'sk1.leaderCreation': {
        const leader = p['leader'] as string | null;
        const made = leader && env.state.pieces[leader] ? pieceLabel(env, env.state.pieces[leader]) : null;
        const lc = { unit: name(p['unit'] as string), dr: String(p['dr']) };
        out.push({ seq: e.seq, kind: 'info', text: `  ★ ${made ? t('game.describe.leaderCreated', { ...lc, leader: made }) : p['why'] ? t('game.describe.leaderNotCreatedWhy', { ...lc, why: String(p['why']) }) : t('game.describe.leaderNotCreated', lc)}` });
        break;
      }
      case 'sk1.fortified': {
        // The buildings themselves stay out of the log: the designation is secret (SSR), unless the card makes it open.
        const st = p['state'] as { side: string; buildings: string[]; locations?: string[] };
        const locLabel = locText;
        if (st.locations) {
          if (st.locations.length && fortifiedParams(env)?.open) out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fortifiedLocations', { side: sideNameOf(env, st.side), locations: st.locations.map(locLabel).join(', ') }) });
          else if (st.locations.length) out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fortifiedLocationsSecret', { side: sideNameOf(env, st.side), count: st.locations.length }) });
          break;
        }
        if (st.buildings.length && fortifiedParams(env)?.open) {
          const named = st.buildings.map((b) => [...statics(env).map.hexes()].filter((h) => h.buildingId === b).map((h) => hexLabel(h.id)).join('/')).join(', ');
          out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fortifiedBuildings', { side: sideNameOf(env, st.side), buildings: named }) });
        } else if (st.buildings.length) out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fortifiedBuildingsSecret', { side: sideNameOf(env, st.side), count: st.buildings.length }) });
        break;
      }
      case 'asl.bypass.wireRefused': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const wire = (p['wire'] as string[]).map(hexLabel).join(', ');
        out.push({ seq: e.seq, kind: 'move', text: `  ▣ ${t('game.describe.wireBypassRefused', { wire, units, hex: hexLabel(p['hex'] as string) })}` });
        break;
      }
      case 'asl.wire.vehicleRefused': {
        out.push({ seq: e.seq, kind: 'move', text: `  ▣ ${t('game.describe.wireVehicleRefused', { vehicle: name(p['vehicle'] as string), hex: hexLabel(p['hex'] as string) })}` });
        break;
      }
      case 'asl.ent.vehicleRefused': {
        const what = p['kind'] === 'ditch' ? 'game.describe.entVehicleDitch' : p['kind'] === 'foxhole' ? 'game.describe.entVehicleFoxhole' : 'game.describe.entVehicleTrench';
        out.push({ seq: e.seq, kind: 'move', text: `  ▣ ${t(what, { vehicle: name(p['vehicle'] as string), hex: hexLabel(p['hex'] as string) })}` });
        break;
      }
      case 'asl.fortified.refused': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const loc = p['loc'] as string;
        const where = locText(loc);
        out.push({
          seq: e.seq,
          kind: 'move',
          text:
            p['reason'] === 'gun'
              ? `  ▣ ${t('game.describe.fortifiedGunRefused', { units, where })}`
              : `  ▣ ${t(p['phase'] === 'APh' ? 'game.describe.fortifiedAdvanceRefused' : 'game.describe.fortifiedMoveRefused', { where, units })}`,
        });
        break;
      }
      case 'asl.breach.declared':
        out.push({ seq: e.seq, kind: 'move', text: `  ✸ ${t('game.describe.breachDeclared', { unit: name(p['placer'] as string), hexside: `${hexLabel(hexOfLoc(p['loc'] as string))}/${hexLabel(p['toward'] as string)}` })}` });
        break;
      case 'asl.breach.attempt': {
        const loc = p['loc'] as string;
        const side = `${hexLabel(hexOfLoc(loc))}/${hexLabel(p['toward'] as string)}`;
        // The DR with its DRM when any ("5+3=8 +1"); the IFT result in words when it had none.
        const roll = { hexside: side, dr: `${dr2(p['dr'], 'Breach')}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`, result: p['result'] === 'none' ? t('game.describe.noEffect') : String(p['result']) };
        const text = p['malfunctioned']
          ? `  ✸ ${t('game.describe.breachDud', { hexside: side, dr: dr2(p['dr'], 'Breach') })}`
          : `  ✸ ${p['breached'] ? t('game.describe.breachBreached', roll) : p['unfortified'] ? t('game.describe.breachUnfortified', { ...roll, hex: hexLabel(hexOfLoc(loc)) }) : t('game.describe.breachHolds', roll)}`;
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'asl.breach.he':
      case 'asl.breach': {
        const b = (e.type === 'asl.breach.he' ? { loc: p['loc'], toward: p['toward'], by: 'he' } : p['breach']) as { loc: string; toward: string; by: string };
        // A HE KIA's Breach is told only where it Breached, and only to a viewer who knows the Location is fortified (B23.911).
        if (e.type === 'asl.breach.he' && (!p['breached'] || !fortifiedKnownTo(env, b.loc, viewer))) break;
        const hexside = `${hexLabel(hexOfLoc(b.loc))}/${hexLabel(b.toward)}`;
        const level = levelOfLoc(b.loc);
        const he = b.by === 'he';
        out.push({ seq: e.seq, kind: 'info', text: `  ⟋ ${level ? t(he ? 'game.describe.breachOpenLevelHe' : 'game.describe.breachOpenLevel', { hexside, level }) : t(he ? 'game.describe.breachOpenHe' : 'game.describe.breachOpen', { hexside })}` });
        break;
      }
      // Full ASL Fire, rubble and wind (ASLRB B25, B24, B25.5, B25.63–B25.66).
      case 'asl.ec.set': {
        const ec = p['ec'] as { ec: string; drm: number; dr?: number; monthDrm?: number };
        const ecNames = { snow: 'game.describe.ecSnow', mud: 'game.describe.ecMud', wet: 'game.describe.ecWet', moist: 'game.describe.ecMoist', moderate: 'game.describe.ecModerate', dry: 'game.describe.ecDry', veryDry: 'game.describe.ecVeryDry' } as const satisfies Record<string, MessageKey>;
        const ecKey = keyIn(ecNames, ec.ec);
        const ecp = { ec: ecKey ? t(ecKey) : ec.ec, drm: `${ec.drm >= 0 ? '+' : ''}${ec.drm}` };
        out.push({ seq: e.seq, kind: 'info', text: ec.dr === undefined ? t('game.describe.ecScenario', ecp) : ec.monthDrm ? t('game.describe.ecRolledMonth', { ...ecp, dr: ec.dr, month: `${ec.monthDrm > 0 ? '+' : ''}${ec.monthDrm}` }) : t('game.describe.ecRolled', { ...ecp, dr: ec.dr }) });
        break;
      }
      case 'asl.wind.set': {
        const w = p['wind'] as { force: string; dir?: number; gusts?: boolean };
        const forceNames = { none: 'game.describe.windNone', breeze: 'game.describe.windBreeze', heavy: 'game.describe.windHeavy' } as const satisfies Record<string, MessageKey>;
        const forceKey = keyIn(forceNames, w.force);
        const force = forceKey ? t(forceKey) : w.force;
        const hexside = w.dir !== undefined ? String(hexsideName(w.dir)) : undefined;
        const reason = p['reason'] as string;
        if (reason === 'gusts' || reason === 'gustsOver') break;
        const dr = String(p['dr']);
        const dirDr = p['dirDr'] !== undefined ? String(p['dirDr']) : undefined;
        const why =
          reason === 'dr'
            ? dirDr !== undefined
              ? t('game.describe.windForceDrDir', { dr, dirDr })
              : t('game.describe.windForceDr', { dr })
            : reason === 'card'
              ? t('game.describe.windScenario')
              : reason === 'change'
                ? dirDr !== undefined
                  ? t('game.describe.windChangeDrDir', { dr, dirDr })
                  : t('game.describe.windChangeDr', { dr })
                : '';
        out.push({ seq: e.seq, kind: 'info', text: hexside !== undefined ? (why ? t('game.describe.windTowardWhy', { force, hexside, why }) : t('game.describe.windToward', { force, hexside })) : why ? t('game.describe.windWhy', { force, why }) : t('game.describe.wind', { force }) });
        break;
      }
      case 'asl.wind.changeDr': {
        const dr = p['dr'] as number[];
        const gusts = p['gusts'] as boolean;
        out.push({ seq: e.seq, kind: 'info', text: gusts ? (p['dir'] !== undefined ? t('game.describe.windGustsToward', { dr: drText(dr), hexside: String(hexsideName(p['dir'] as number)) }) : t('game.describe.windGusts', { dr: drText(dr) })) : p['change'] !== null ? t('game.describe.windChanges', { dr: drText(dr) }) : t('game.describe.windNoChange', { dr: drText(dr) }) });
        break;
      }
      case 'asl.wind.smokeCleared':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.windSmokeCleared')}` });
        break;
      case 'asl.wind.smokeGusted':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.windSmokeGusted', { phase: String(p['when']) })}` });
        break;
      case 'asl.entrench.attempt': {
        const ex = (p['explain'] as string[]).join(', ');
        const drm = p['drm'] as number;
        const dig = {
          unit: p['director'] ? t('game.describe.entrenchDirected', { unit: name(p['unit'] as string), director: name(p['director'] as string) }) : name(p['unit'] as string),
          hex: hexLabel(hexOfLoc(p['loc'] as string)),
          dr: `${drText(p['dr'] as number[])}${drm ? ` ${drm > 0 ? '+' : ''}${drm}` : ''}${ex ? ` (${ex})` : ''}`,
        };
        out.push({ seq: e.seq, kind: 'check', text: `  ⛏ ${p['success'] ? t('game.describe.entrenchYes', { ...dig, capacity: String(p['capacity']) }) : p['labor'] !== undefined ? t('game.describe.entrenchNoLabor', { ...dig, labor: String(p['labor']) }) : t('game.describe.entrenchNo', dig)}` });
        break;
      }
      case 'asl.entrench.thMissed': {
        const units = (p['units'] as string[]).map(name).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.entrenchThMissed', { units, final: String(p['final']), extra: String(p['extra']), th: String(p['th']) })}` });
        break;
      }
      case 'asl.entrench.move': {
        // A move in or out of a hidden entrenchment is free and unseen (A12.33): told only to a viewer shown the counter.
        const ent = entrenchmentAt(env, p['hex'] as string);
        if (ent && !shownCounter(ent, viewer)) break;
        const units = (p['units'] as string[]).map(name).join(', ');
        const mf = p['mf'] as number;
        // What it cost, and the rule: a rule reference alone stays as written.
        const how = p['phase'] === 'MPh' ? (mf ? t('game.describe.entrenchMoveMf', { mf }) : t('game.describe.entrenchMoveHidden')) : p['phase'] === 'RtPh' ? t('game.describe.entrenchMoveRout', { mf }) : p['phase'] === 'APh' ? '(ASLRB B27.44)' : '(ASLRB B27.4)';
        out.push({ seq: e.seq, kind: 'move', text: `  ${t(p['beneath'] ? 'game.describe.entrenchBeneath' : 'game.describe.entrenchOut', { units, hex: hexLabel(p['hex'] as string), how })}` });
        break;
      }
      case 'asl.wire.exit': {
        const rs = p['units'] as { unit: string; dr: number; mf: number; outcome: string }[];
        const where = hexLabel(p['hex'] as string);
        if (p['free']) {
          out.push({ seq: e.seq, kind: 'move', text: `  ${t('game.describe.wireExitFree', { units: rs.map((r) => name(r.unit)).join(', '), hex: where })}` });
          break;
        }
        for (const r of rs)
          out.push({ seq: e.seq, kind: 'check', text: `  ⌇ ${r.outcome === 'beneath' ? t(p['phase'] === 'RtPh' ? 'game.describe.wireExitBeneathRout' : 'game.describe.wireExitBeneath', { unit: name(r.unit), hex: where, dr: r.dr, mf: r.mf }) : t(p['phase'] === 'RtPh' ? 'game.describe.wireExitHungRout' : 'game.describe.wireExitHung', { unit: name(r.unit), hex: where, dr: r.dr, mf: r.mf, phase: String(p['phase']) })}` });
        break;
      }
      case 'asl.mines.attack': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const way = p['way'] === 'exit' ? t('game.describe.minesLeaving') : p['by'] === 'rout' ? t('game.describe.minesRouting') : p['by'] === 'advance' ? t('game.describe.minesAdvancing') : t('game.describe.minesOnEntry');
        const factors = p['factors'] as number | undefined;
        const mine = { hex: hexLabel(p['hex'] as string), units, way, dr: drText(p['dr'] as number[]), result: resultText(p['result'] as IftResult) };
        out.push({ seq: e.seq, kind: 'fire', text: `  ✹ ${factors ? t('game.describe.minesAttackFactors', { ...mine, factors }) : t('game.describe.minesAttack', mine)}` });
        break;
      }
      case 'asl.mines.vehicle': {
        const v = name(p['vehicle'] as string);
        const where = hexLabel(p['hex'] as string);
        const k = p['kind'] as string;
        const eff = p['effect'] as string;
        // Each kind's line, built only for its own kind: an event without a DR has no dice to read.
        const ap = (): string => {
          const shot = { hex: where, vehicle: v, dr: drText(p['dr'] as number[]) };
          if (p['factors']) return t(eff === 'immobilized' ? 'game.describe.minesApImmobilizedFactors' : 'game.describe.minesApNoKiaFactors', { ...shot, factors: String(p['factors']) });
          return t(eff === 'immobilized' ? 'game.describe.minesApImmobilized' : 'game.describe.minesApNoKia', shot);
        };
        const atDr = (): string => {
          const roll = { vehicle: v, hex: where, dr: String((p['dr'] as number[])[0]) };
          return eff === 'attack' ? t('game.describe.minesAtDrAttack', { ...roll, factors: String(p['factors']) }) : t('game.describe.minesAtDrNoAttack', roll);
        };
        const atAttack = (): string => {
          const shot = { vehicle: v, dr: drText(p['dr'] as number[]), outcome: eff === 'immobilized' ? t('game.describe.minesAtImmobilized') : eff === 'burningWreck' ? t('game.describe.minesAtBurningWreck') : t('game.describe.minesAtEliminated') };
          return p['drm'] ? t('game.describe.minesAtAttackAerial', { ...shot, drm: String(p['drm']) }) : t('game.describe.minesAtAttack', shot);
        };
        const text =
          k === 'ap'
            ? p['noDr']
              ? `  ✹ ${t('game.describe.minesApNoDr', { hex: where, vehicle: v })}`
              : `  ✹ ${ap()}`
            : k === 'atDr'
              ? `  ✹ ${atDr()}`
              : `  ✹ ${atAttack()}`;
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'asl.mines.clearEntry':
        out.push({ seq: e.seq, kind: 'move', text: `  🧹 ${t('game.describe.minesClearEntry', { units: (p['units'] as string[]).map(name).join(', '), hex: hexLabel(p['hex'] as string) })}` });
        break;
      case 'asl.mines.routEnded':
        out.push({ seq: e.seq, kind: 'move', text: `  ${t('game.describe.minesRoutEnded', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.mines.removal': {
        const rs = p['removals'] as { hex: string; units: string[] }[];
        for (const x of rs) out.push({ seq: e.seq, kind: 'move', text: `  ${t('game.describe.minesRemoval', { units: x.units.map(name).join(', '), hex: hexLabel(x.hex) })}` });
        break;
      }
      case 'asl.boobyTrap': {
        const victims = (p['victims'] as string[]).map(name).join(', ');
        const trap = { level: String(p['level']), unit: name(p['unit'] as string), check: String(p['tc']), dr: String(p['dr']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  ☠ ${victims ? t('game.describe.boobyTrap', { ...trap, victims }) : t('game.describe.boobyTrapNobody', trap)}` });
        break;
      }
      case 'asl.boobyTrap.ptc':
        out.push({ seq: e.seq, kind: 'check', text: `  ${t('game.describe.boobyTrapPtc', { unit: name(p['unit'] as string), dr: String(p['dr']) })}` });
        break;
      case 'asl.pb.eliminated': {
        out.push({ seq: e.seq, kind: 'info', text: `  ✸ ${t('game.describe.pbEliminated', { hex: hexLabel(p['hex'] as string), reason: String(p['reason'] ?? '') })}` });
        break;
      }
      case 'asl.fort.removed': {
        const reason = String(p['reason'] ?? '');
        const params = { hex: hexLabel(p['hex'] as string), reason };
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${p['kind'] === 'mines' ? t(/Dummy/.test(reason) ? 'game.describe.fortRemovedDummyMines' : 'game.describe.fortRemovedMines', params) : t('game.describe.fortRemoved', { ...params, kind: String(p['kind']) })}` });
        break;
      }
      case 'asl.clearance.declared': {
        const task = p['task'] as { kind: string; loc: string; units: string[]; director?: string };
        const units = task.units.map(name).join(', ');
        const hazardous = task.kind === 'roadblock' || task.kind === 'rubble';
        const params = { units: task.director ? t('game.describe.clearanceDirected', { units, director: name(task.director) }) : units, what: clearName(task.kind) ?? task.kind, loc: task.kind === 'setDc' ? locText(task.loc) : hexLabel(hexOfLoc(task.loc)), rule: CLEAR_RULE[task.kind] ?? '' };
        out.push({ seq: e.seq, kind: 'info', text: `  🧹 ${p['joined'] ? t(hazardous ? 'game.describe.clearanceJoinHazardous' : 'game.describe.clearanceJoin', params) : t(hazardous ? 'game.describe.clearanceStartHazardous' : 'game.describe.clearanceStart', params)}` });
        break;
      }
      case 'asl.clearance.dr': {
        const task = p['task'] as { kind: string; loc: string };
        const where = { what: clearName(task.kind) ?? task.kind, hex: hexLabel(hexOfLoc(task.loc)) };
        if (p['abandoned']) {
          out.push({ seq: e.seq, kind: 'info', text: `  🧹 ${t('game.describe.clearanceNoDr', where)}` });
          break;
        }
        const drm = p['drm'] as number;
        const ex = ((p['explain'] as string[] | undefined) ?? []).join(', ');
        const result = p['success'] ? t(task.kind === 'rubble' || task.kind === 'mines' ? 'game.describe.clearanceYesTb' : 'game.describe.clearanceYesRemoved') : p['labor'] !== undefined ? t('game.describe.clearanceNoLabor', { labor: String(p['labor']) }) : t('game.describe.clearanceNo');
        const params = { ...where, dice: `${drText(p['dr'] as number[])}${drm ? ` ${drm > 0 ? '+' : ''}${drm}` : ''}${ex ? ` (${ex})` : ''}`, result, rule: CLEAR_RULE[task.kind] ?? '' };
        out.push({ seq: e.seq, kind: 'check', text: `  🧹 ${t(p['casualty'] ? 'game.describe.clearanceDrCasualty' : 'game.describe.clearanceDr', params)}` });
        break;
      }
      case 'asl.tb': {
        const tbs = p['tbs'] as [number, number][];
        const mined = !!minefieldAt(env, p['hex'] as string) || !rubbleAt(env, p['hex'] as string);
        const hex = hexLabel(p['hex'] as string);
        out.push({
          seq: e.seq,
          kind: 'info',
          text: p['cleared']
            ? `  🧹 ${t('game.describe.tbCleared', { hex })}`
            : mined
              ? tbs.length
                ? `  🧹 ${t('game.describe.tbMinefield', { hex })}`
                : `  ${t('game.describe.tbMinefieldGone', { hex })}`
              : tbs.length
                ? `  🧹 ${t('game.describe.tbRubble', { hex })}`
                : `  ${t('game.describe.tbRubbleGone', { hex })}`,
        });
        break;
      }
      case 'asl.roadblock.he': {
        const where = `${hexLabel(p['a'] as string)}–${hexLabel(p['b'] as string)}`;
        const toHit = p['indirect'] ? t('game.describe.roadblockTheHit') : t('game.describe.roadblockToHit', { final: String(p['final']), needed: String(p['th']) });
        const params = { where, toHit };
        out.push({ seq: e.seq, kind: 'check', text: `  ▥ ${!p['hit'] ? t('game.describe.roadblockMissed', params) : p['noDr'] ? t('game.describe.roadblockNoDr', { ...params, column: String(p['column']) }) : t(p['kia'] ? 'game.describe.roadblockKia' : 'game.describe.roadblockNoKia', { ...params, dr: `${p['dr']}${p['indirect'] ? ' +2' : ''}` })}` });
        break;
      }
      case 'asl.wire.drop':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.wireDrop', { unit: name(p['unit'] as string), sw: (p['sw'] as string[]).map(name).join(', ') })}` });
        break;
      case 'asl.fort.grown':
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t('game.describe.fortGrown', { capacity: String(p['capacity']) })}` });
        break;
      case 'asl.fire.ntc':
        out.push({ seq: e.seq, kind: 'check', text: `  ${t(p['passed'] ? 'game.describe.fireNtcPassed' : 'game.describe.fireNtcFailed', { unit: name(p['unit'] as string), dr: drText(p['dr'] as number[]), target: String(p['target']) })}` });
        break;
      case 'asl.fire.kindle': {
        const ex = (p['explain'] as string[]).join(', ');
        const params = { unit: name(p['unit'] as string), hex: hexLabel(hexOfLoc(p['loc'] as string)), dice: `${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''}`, needed: String(p['needed']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${p['director'] ? t(p['flame'] ? 'game.describe.kindleDirectedFlame' : 'game.describe.kindleDirected', { ...params, director: name(p['director'] as string) }) : t(p['flame'] ? 'game.describe.kindleFlame' : 'game.describe.kindle', params)}` });
        break;
      }
      case 'asl.fire.attackFlame': {
        const ex = (p['explain'] as string[]).join(', ');
        const wp = p['source'] === 'wp';
        const params = { dice: `${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''}`, needed: String(p['needed']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${wp ? t(p['flame'] ? 'game.describe.attackFlameWpFlame' : 'game.describe.attackFlameWp', { ...params, loc: locText(p['loc'] as string) }) : t(p['flame'] ? 'game.describe.attackFlameFlame' : 'game.describe.attackFlame', { ...params, source: String(p['source']).toUpperCase(), hex: hexLabel(hexOfLoc(p['loc'] as string)) })}` });
        break;
      }
      case 'asl.fire.flame': {
        const src = p['source'] as string;
        const from = p['from'] as string | undefined;
        if (src === 'spread' || src === 'gust' || src === 'heavy' || src === 'kindle' || src === 'ft' || src === 'he' || src === 'dc' || src === 'mol' || src === 'wp') break;
        const loc = locText(p['loc'] as string);
        const ssr = src === 'ssr';
        out.push({ seq: e.seq, kind: 'info', text: `  🔥 ${from ? t(ssr ? 'game.describe.fireFlameFromScenario' : 'game.describe.fireFlameFrom', { loc, from: locText(from) }) : t(ssr ? 'game.describe.fireFlameScenario' : 'game.describe.fireFlame', { loc })}` });
        break;
      }
      case 'asl.fire.blaze':
        out.push({ seq: e.seq, kind: 'info', text: `  🔥 ${t(p['source'] === 'rubble' ? 'game.describe.fireBlazeRubble' : p['source'] === 'ssr' ? 'game.describe.fireBlazeScenario' : 'game.describe.fireBlaze', { loc: locText(p['loc'] as string) })}` });
        break;
      case 'asl.smoke.drift': {
        const source = p['source'] as string;
        const counter = source.includes('#');
        const params = { loc: counter ? hexLabel(hexOfLoc(p['loc'] as string)) : locText(p['loc'] as string), drm: String(p['drm']), hexes: (p['hexes'] as string[]).map((h) => hexLabel(h)).join(', ') };
        out.push({ seq: e.seq, kind: 'info', text: `  💨 ${t(p['kind'] === 'wp' ? (counter ? 'game.describe.smokeDriftWpCounter' : 'game.describe.smokeDriftWpBlaze') : counter ? 'game.describe.smokeDriftCounter' : 'game.describe.smokeDriftBlaze', params)}` });
        break;
      }
      case 'asl.smoke.driftGone': {
        const source = p['source'] as string;
        const counter = source.includes('#');
        const why = keyIn({ source: 'game.describe.driftGoneSource', wind: 'game.describe.driftGoneWind', dispersed: 'game.describe.driftGoneDispersed' } as const, p['reason'] as string);
        const params = { loc: counter ? hexLabel(hexOfLoc(p['loc'] as string)) : locText(p['loc'] as string), hexes: (p['hexes'] as string[]).map((h) => hexLabel(h)).join(', '), why: why ? t(why) : String(p['reason']) };
        out.push({ seq: e.seq, kind: 'info', text: `  💨 ${t(counter ? 'game.describe.driftGoneCounter' : 'game.describe.driftGoneBlaze', params)}` });
        break;
      }
      // Older logs: a Blaze's drift before every SMOKE source drifted.
      case 'asl.fire.drift':
        out.push({ seq: e.seq, kind: 'info', text: `  💨 ${t('game.describe.smokeDriftBlaze', { loc: locText(p['source'] as string), drm: 2, hexes: (p['hexes'] as string[]).map((h) => hexLabel(h)).join(', ') })}` });
        break;
      case 'asl.fire.flameGone': {
        const why = p['reason'] as string;
        out.push({ seq: e.seq, kind: 'info', text: `  ${t(why === 'extinguished' ? 'game.describe.flameGoneOut' : why === 'rubble' ? 'game.describe.flameGoneRubble' : 'game.describe.flameGone', { loc: locText(p['loc'] as string) })}` });
        break;
      }
      case 'asl.fire.blazeCheck': {
        const o = p['outcome'] as string;
        const ex = (p['explain'] as string[]).join(', ');
        const params = { loc: locText(p['loc'] as string), dice: `${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''}`, needed: String(p['needed']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${t(o === 'blaze' ? 'game.describe.blazeCheckBlaze' : o === 'out' ? 'game.describe.blazeCheckOut' : 'game.describe.blazeCheckFlame', params)}` });
        break;
      }
      case 'asl.fire.spread': {
        const from = locText(p['from'] as string);
        const to = locText(p['to'] as string);
        if (p['auto']) {
          out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${t(p['auto'] === 'gust' ? (p['far'] ? 'game.describe.spreadGustFar' : 'game.describe.spreadGust') : 'game.describe.spreadHeavy', { from, to })}` });
          break;
        }
        const ex = ((p['explain'] as string[] | undefined) ?? []).join(', ');
        const params = { from, to, dice: `${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''}`, needed: String(p['needed']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  🔥 ${t(p['flame'] ? 'game.describe.spreadFlame' : 'game.describe.spread', params)}` });
        break;
      }
      case 'asl.fire.gustSelect':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.gustSelect', { candidates: (p['candidates'] as string[]).map((l) => hexLabel(hexOfLoc(l))).join(', '), chosen: (p['chosen'] as string[]).map((l) => hexLabel(hexOfLoc(l))).join(', '), count: (p['chosen'] as string[]).length })}` });
        break;
      case 'asl.fire.eliminated':
        out.push({ seq: e.seq, kind: 'info', text: `  ☠ ${t('game.describe.fireEliminated', { units: (p['units'] as string[]).map(name).join(', '), loc: locText(p['loc'] as string) })}` });
        break;
      case 'asl.fire.escape': {
        const c = p['choice'] as string;
        const unit = name(p['unit'] as string);
        out.push({ seq: e.seq, kind: 'move', text: `  ${c === 'break' ? t('game.describe.fireEscapeBreak', { unit }) : c === 'move' ? t(p['interdicted'] ? 'game.describe.fireEscapeMoveInterdicted' : 'game.describe.fireEscapeMove', { unit, hex: hexLabel(hexOfLoc(p['to'] as string)) }) : t('game.describe.fireEscapeStay', { unit })}` });
        break;
      }
      case 'asl.fire.extinguish': {
        const o = p['outcome'] as string;
        const ex = (p['explain'] as string[]).join(', ');
        const who = [...(p['units'] as string[]), ...(p['director'] ? [p['director'] as string] : [])].map(name).join(', ');
        const params = { units: who, loc: locText(p['loc'] as string), dice: `${drText(p['dr'] as number[])}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}${ex ? ` (${ex})` : ''}` };
        out.push({ seq: e.seq, kind: 'check', text: `  🧯 ${o === 'extinguished' ? t('game.describe.extinguishOut', params) : o === 'hampered' ? t('game.describe.extinguishHampered', params) : p['labor'] !== undefined ? t('game.describe.extinguishLabor', { ...params, labor: String(p['labor']) }) : t('game.describe.extinguishNoEffect', params)}` });
        break;
      }
      case 'asl.rubble.check':
        out.push({ seq: e.seq, kind: 'fire', text: `  ▦ ${(p['drm'] as number) ? t(p['rubbled'] ? 'game.describe.rubbleCheckStoneCollapses' : 'game.describe.rubbleCheckStoneStands', { loc: locText(p['loc'] as string), dr: String(p['dr']), drm: String(p['drm']), kia: String(p['kia']) }) : t(p['rubbled'] ? 'game.describe.rubbleCheckCollapses' : 'game.describe.rubbleCheckStands', { loc: locText(p['loc'] as string), dr: String(p['dr']), kia: String(p['kia']) })}` });
        break;
      case 'asl.rubble.whole':
        out.push({ seq: e.seq, kind: 'fire', text: `  ▦ ${t(p['rubbled'] ? 'game.describe.rubbleWholeDown' : 'game.describe.rubbleWholeStands', { hex: hexLabel(p['hex'] as string), dr: `${p['dr']}${(p['drm'] as number) ? ` +${p['drm']}` : ''}` })}` });
        break;
      case 'asl.rubble': {
        const by = p['by'] as string;
        const hex = hexLabel(p['hex'] as string);
        const params = { where: (p['from'] as number) ? t('game.describe.rubbleFromLevel', { hex, level: String(p['from']) }) : hex, kind: String(p['kind']), note: by === 'collapse' ? t('game.describe.rubbleByCollapse') : by === 'falling' ? t('game.describe.rubbleByFalling') : by === 'ssr' ? t('game.describe.rubbleBySsr') : '(ASLRB B24.11)' };
        out.push({ seq: e.seq, kind: 'info', text: `  ▦ ${t(p['burning'] ? 'game.describe.rubbleBurning' : 'game.describe.rubble', params)}` });
        break;
      }
      case 'asl.rubble.falling': {
        const dr = p['dr'] as number[];
        const params = { hex: hexLabel(p['hex'] as string), colored: `${dr[1]}${(p['drm'] as number) ? ` +${p['drm']}` : ''}`, white: String(dr[0]) };
        out.push({ seq: e.seq, kind: 'fire', text: `  ▦ ${p['falls'] ? (p['to'] ? t('game.describe.rubbleFallsInto', { ...params, hexside: String(hexsideName(p['hexside'] as number)), to: hexLabel(p['to'] as string) }) : t('game.describe.rubbleFallsOff', { ...params, hexside: String(hexsideName(p['hexside'] as number)) })) : t('game.describe.rubbleStays', params)}` });
        break;
      }
      case 'asl.rubble.eliminated':
        out.push({ seq: e.seq, kind: 'info', text: `  ☠ ${t(p['falling'] ? 'game.describe.rubbleCrushed' : 'game.describe.rubbleBuried', { units: [...(p['units'] as string[]), ...(p['weapons'] as string[])].map(name).join(', '), hex: hexLabel(p['hex'] as string) })}` });
        break;
      case 'asl.rubble.collapse':
        out.push({ seq: e.seq, kind: 'info', text: `  ▦ ${t('game.describe.rubbleCollapse', { chosen: (p['chosen'] as string[]).map(locText).join(', '), candidates: (p['candidates'] as string[]).map(locText).join(', ') })}` });
        break;
      case 'ssr.variableReinforcements': {
        // The reinforcement dr: what it was for, what it rolled and what it brought.
        const v = p as unknown as VariableReinforcementsEvent;
        const d = counters[v.def];
        const what = d ? defLabel(d) : v.def;
        out.push({
          seq: e.seq,
          kind: 'info',
          text: t('game.describe.ssrReinforcements', { rule: v.rule, side: sideNameOf(env, v.side), dr: v.dr, n: v.count, what }),
          detail: t('game.describe.ssrReinforcementsChart', { turn: v.turn, chart: chartLabel(v.table) }),
        });
        break;
      }
      case 'ssr.entryOrderDr': {
        // The order-of-entry dr (SSR): the turn it gives each group.
        const v = p as unknown as EntryOrderDrEvent;
        const forces = statics(env).scenario.forces;
        const turns = Object.entries(v.turns)
          .map(([f, turn]) => t('game.describe.ssrEntryOrderTurn', { group: forces.find((x) => x.id === f)?.group ?? f, turn }))
          .join('; ');
        const params = entryOrderDrParams(env);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.ssrEntryOrderDr', { rule: v.rule, side: sideNameOf(env, v.side), dr: v.dr, turns }), ...(params ? { detail: entryOrderLabel(env, params) } : {}) });
        break;
      }
      case 'ssr.entryLosses': {
        // Losses before entry (SSR): the dr and the counters it replaced.
        const v = p as unknown as EntryLossesEvent;
        const group = statics(env).scenario.forces.find((x) => x.id === v.force)?.group ?? v.force;
        const from = counters[v.from] ? defLabel(counters[v.from]!) : v.from;
        const to = counters[v.to] ? defLabel(counters[v.to]!) : v.to;
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.ssrEntryLosses', { rule: v.rule, group, dr: v.dr, count: v.count, from, to }) });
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
          text: v.vp !== null ? t('game.describe.ssrForceChartVp', { rule: v.rule, side: sideNameOf(env, v.side), chart: v.chart, dr: v.dr, units: got, vp: v.vp }) : t('game.describe.ssrForceChart', { rule: v.rule, side: sideNameOf(env, v.side), chart: v.chart, dr: v.dr, units: got }),
        });
        break;
      }
      case 'ssr.scatter': {
        // The plan (SSR 1): the first group's rendezvous hex is open, the later groups' secret until they land.
        const st = p['state'] as ScatterState;
        const sp = scatterParams(env);
        if (st.rolled.length || !sp) break;
        const open = sp.groups.map((g, gi) => (g.later ? t('game.describe.ssrScatterSecret', { group: g.label }) : t('game.describe.ssrScatterAt', { group: g.label, hex: hexLabel(st.rendezvous[gi]!) }))).join('; ');
        const stacks = st.groups.map((g, gi) => t('game.describe.ssrScatterStacks', { group: sp.groups[gi]!.label, count: g.length })).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.ssrScatter', { rule: sp.rule ?? 'SSR', side: sideNameOf(env, st.side), groups: open, stacks }) });
        break;
      }
      case 'ssr.scatter.landed': {
        const l = p as unknown as ScatterLanding;
        const DIR = ['game.describe.ssrScatterNorth', 'game.describe.ssrScatterNortheast', 'game.describe.ssrScatterSoutheast', 'game.describe.ssrScatterSouth', 'game.describe.ssrScatterSouthwest', 'game.describe.ssrScatterNorthwest'] as const satisfies readonly MessageKey[];
        const dir = DIR[l.direction - 1];
        const who = l.stack.map((id) => name(id)).join(', ');
        out.push({
          seq: e.seq,
          kind: 'info',
          text: t(l.offMap ? 'game.describe.ssrScatterLandedOff' : 'game.describe.ssrScatterLanded', { rule: l.rule, label: l.label, units: who, colored: l.dice[1], direction: dir ? t(dir) : String(dir), white: l.dice[0], hex: hexLabel(l.to) }),
        });
        break;
      }
      case 'ssr.length.recorded': {
        // Secret (S36 SSR 1): the choosing side reads its own choice; everyone else only that it was made.
        const lp = secretLengthParams(env);
        const opt = lp?.options[p['option'] as number];
        const params = { rule: lp?.rule ?? 'SSR', side: sideNameOf(env, p['side'] as string) };
        out.push({ seq: e.seq, kind: 'info', text: viewer === p['side'] && opt ? t('game.describe.ssrLengthSecret', { ...params, length: opt.label }) : t('game.describe.ssrLengthRecorded', params) });
        break;
      }
      case 'ssr.entryStretch': {
        const sp = entryStretchParams(env);
        const opt = sp?.options[p['option'] as number];
        // A force the card gives no name (S68's "Enter on Turn 3 ...") is the side's reinforcements.
        const forces = statics(env).scenario.forces.filter((f) => !!f.id && !!sp?.forces.includes(f.id)).map((f) => f.group ?? t('game.describe.ssrEntryStretchReinforcements'));
        const params = { side: sideNameOf(env, p['side'] as string), forces: forces.join(', '), label: String(p['label']) };
        out.push({ seq: e.seq, kind: 'info', text: (opt?.hexes.length ?? 0) > 1 ? t('game.describe.ssrEntryStretch', { ...params, from: hexLabel(opt!.hexes[0]!), to: hexLabel(opt!.hexes[opt!.hexes.length - 1]!) }) : t('game.describe.ssrEntryHex', params) });
        break;
      }
      case 'ssr.length.revealed': {
        const lp = secretLengthParams(env);
        const opt = lp?.options[p['option'] as number];
        const removed = (p['removed'] as string[]).map((id) => name(id));
        out.push({
          seq: e.seq,
          kind: 'info',
          text: removed.length ? t('game.describe.ssrLengthRevealedRemoved', { rule: lp?.rule ?? 'SSR', length: String(opt?.label ?? '?'), boards: String(opt?.boards ?? '?'), side: sideNameOf(env, p['side'] as string), units: removed.join(', ') }) : t('game.describe.ssrLengthRevealed', { rule: lp?.rule ?? 'SSR', length: String(opt?.label ?? '?'), boards: String(opt?.boards ?? '?') }),
        });
        break;
      }
      case 'ssr.reinforcementTable': {
        const units = (p['units'] as { def: string; count: number }[]).map((u) => `${u.count > 1 ? `${u.count} × ` : ''}${statics(env).counters[u.def] ? defLabel(statics(env).counters[u.def]!) : u.def}`);
        const params = { rule: String(p['rule']), side: sideNameOf(env, p['side'] as string), dr: String(p['dr']) };
        out.push({ seq: e.seq, kind: 'info', text: units.length ? t('game.describe.ssrReinforcementTable', { ...params, units: units.join(', ') }) : t('game.describe.ssrReinforcementTableNothing', params) });
        break;
      }
      case 'ssr.entryGroups': {
        // Secret (SSR 2): the choosing side reads its own picks online; everyone else only that they were made.
        const st = p['state'] as EntryGroupsState;
        const ep = entryGroupsParams(env);
        if (viewer === st.side) {
          const forces = statics(env).scenario.forces;
          const picks = st.picks.map((x) => t('game.describe.ssrEntryGroupsPick', { group: forces.find((f) => f.id === x.force)?.group?.replace(/^.*: /, '') ?? x.force, turn: x.turn, hex: hexLabel(x.hex) })).join('; ');
          out.push({ seq: e.seq, kind: 'info', text: t('game.describe.ssrEntryGroupsSecret', { rule: ep?.rule ?? 'SSR', side: sideNameOf(env, st.side), picks }) });
        } else out.push({ seq: e.seq, kind: 'info', text: t('game.describe.ssrEntryGroupsPicked', { rule: ep?.rule ?? 'SSR', side: sideNameOf(env, st.side) }) });
        break;
      }
      case 'ssr.leaderPtc': {
        const v = p as unknown as LeaderPtcEvent;
        out.push({ seq: e.seq, kind: 'check', text: t(v.pinned ? 'game.describe.ssrLeaderPtcPinned' : 'game.describe.ssrLeaderPtcPassed', { rule: v.rule, unit: name(v.unit), dr: drText(v.dr), drm: `${v.drm >= 0 ? '+' : ''}${v.drm}`, final: v.final, morale: v.morale }) });
        break;
      }
      // Full ASL Cowering and Encirclement (ASLRB A7.9, A7.7, A7.72).
      // Full ASL Morale (ASLRB A10.41, A19.12, A19.13, A19.131).
      case 'sk1.rout.state': {
        // Full ASL: a destination designated (ASLRB A10.51).
        const des = p['designated'] as { unit: string; to: string } | undefined;
        if (des && !hiddenFrom(des.unit)) out.push({ seq: e.seq, kind: 'info', text: t('game.describe.routDesignates', { unit: name(des.unit), hex: hexLabel(des.to) }) });
        // Full ASL: an enemy unit made Known as the rout ended stands ADJACENT to it (Q&A to A10.5 & A12.3).
        const again = p['reopened'] as { unit: string; loc: string } | undefined;
        if (again) out.push({ seq: e.seq, kind: 'info', text: t('game.describe.routReopened', { unit: name(again.unit), hex: hexLabel(again.loc) }) });
        break;
      }
      case 'asl.volBreak': {
        // A "?" that permitted it is named as the "?" in its hex, as every seat sees it (A12.1).
        const byId = p['by'] as string;
        const byPc = env.state.pieces[byId];
        const czHex = byPc && (isCz(byPc) || byPc.defId === UNKNOWN_DEF_ID) ? hexOfNow(byId) : undefined;
        const by = czHex ? t('game.describe.volBreakByCz', { hex: hexLabel(czHex) }) : name(byId);
        const params = { unit: name(p['unit'] as string), by };
        out.push({ seq: e.seq, kind: 'info', text: t(p['clause'] === 'range' ? 'game.describe.volBreakRange' : 'game.describe.volBreakAdjacent', params) });
        break;
      }
      // Full ASL: declared beside enemy "?" stacks that held only Dummies (A10.41, A12.11).
      case 'asl.volBreak.refused': {
        const locs = (p['locs'] as string[]).map(hexLabel).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.volBreakRefused', { unit: name(p['unit'] as string), locs }) });
        break;
      }
      case 'asl.disrupted':
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${t('game.describe.disrupted', { unit: name(p['unit'] as string), failedBy: String(p['failedBy']), elr: String(p['elr']) })}` });
        break;
      // Full ASL: Gurkhas make a CC Hand-to-Hand (ASLRB A25.43, J2.31).
      case 'asl.gurkha.handToHand':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.gurkhaHandToHand', { side: sideNameOf(env, p['side'] as string), hex: hexLabel(p['hex'] as string) }) });
        break;
      // A19.12 EXC: a unit never Disrupted is only broken (SS opposed by Russians, A25.11; Gurkhas, A25.43).
      case 'asl.notDisrupted':
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${t('game.describe.notDisrupted', { unit: name(p['unit'] as string), failedBy: String(p['failedBy']), elr: String(p['elr']), why: String(p['why']) })}` });
        break;
      // Full ASL Prisoners (ASLRB A20).
      case 'asl.surrender': {
        // A Heat of Battle Surrender has said it already, with the units it surrenders to (A15.5).
        if (p['why'] === 'heatOfBattle' && events.slice(0, at).some((x) => x.type === 'asl.hob.surrender' && (p['units'] as string[]).includes((x.payload as { unit: string }).unit))) break;
        const why = keyIn({ rout: 'game.describe.surrenderRout', disrupted: 'game.describe.surrenderDisrupted', encircled: 'game.describe.surrenderEncircled', disruptedSame: 'game.describe.surrenderDisruptedSame', failure: 'game.describe.surrenderFailure', heatOfBattle: 'game.describe.surrenderHeatOfBattle' } as const, p['why'] as string);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.surrender', { units: (p['units'] as string[]).map(name).join(', '), hex: hexLabel(p['at'] as string), why: why ? t(why) : 'A20.21', count: (p['units'] as string[]).length }) });
        break;
      }
      // Full ASL Heat of Battle (ASLRB A15.1–A15.5, A17.2). A hidden unit's DR stays unread by the other side (A15.42: only
      // a result that reveals it shows it).
      case 'asl.hob': {
        const unit = p['unit'] as string;
        if (hiddenFrom(unit)) break;
        const results = (p['results'] as string[]).map((r) => hobResult(r));
        const refs = ['A15.1', ...(p['results'] as string[]).map((r) => HOB_RULE[r]).filter((r): r is string => !!r)];
        const treated = p['treated'] as { from: string; to: string; why: string } | undefined;
        const barred = (p['barred'] as { result: string; why: string }[] | undefined) ?? [];
        const said = [...results, ...barred.map((b) => t('game.describe.hobBarred', { result: hobResult(b.result), why: b.why }))];
        const source = nameIds(env, String(p['source'] ?? 'MC')).replace(/^IFT /, '');
        const notes = noteLabels(p['explain']);
        const params = { source, unit: name(unit), dr: `${p['dr']}${notes.length ? ` ${notes.join(' ')}` : ''}`, final: String(p['final']), results: said.join(', ') || t('game.describe.noEffect'), rules: [...new Set(refs)].join(', ') };
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ✦ ${treated ? t('game.describe.hobOriginal2Treated', { ...params, from: hobResult(treated.from), to: hobResult(treated.to), why: treated.why }) : t('game.describe.hobOriginal2', params)}`,
          rows: [{ k: t('game.describe.hobRow'), v: t('game.describe.hobRowValue', { unit: name(unit), dr: String(p['dr']), final: String(p['final']) }), mods: notes, out: said.join(', ') || t('game.describe.noEffect') }],
        });
        break;
      }
      case 'asl.hob.hardened': {
        const unit = p['unit'] as string;
        if (hiddenFrom(unit)) break;
        const fanatic = p['to'] === 'fanatic';
        const to = counters[p['to'] as string] ? defLabel(counters[p['to'] as string]!) : String(p['to']);
        const was = asDef(unit, p['from'] as string);
        out.push({
          seq: e.seq,
          kind: 'info',
          text: p['accepted'] ? `  ↑ ${fanatic ? t('game.describe.hobHardensFanatic', { unit: was }) : t('game.describe.hobHardensTo', { unit: was, to })}` : `  ${fanatic ? t('game.describe.hobRefusesFanatic', { unit: was }) : t('game.describe.hobRefusesTo', { unit: was, to })}`,
        });
        break;
      }
      // Full ASL Battlefield Integrity (ASLRB A16): the tally, the check and the regain attempt. No hidden unit is named
      // (A12.3): the cases say what applies, never which leader or which Gun.
      case 'asl.integrity.loss': {
        const unit = p['unit'] as string;
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const what = p['kind'] === 'reduced' ? 'game.describe.integrityLossReduced' : p['kind'] === 'captured' ? 'game.describe.integrityLossCaptured' : 'game.describe.integrityLossEliminated';
        const who = hiddenFrom(unit) ? t('game.describe.integrityAUnit') : asDef(unit, p['defId'] as string);
        out.push({ seq: e.seq, kind: 'info', text: `  ${t(what, { side, bpv: String(p['bpv']), unit: who, tally: String(p['tally']), base: String(p['base']) })}` });
        break;
      }
      case 'asl.integrity.check': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const cases = (p['cases'] as { label: string }[]).map((c) => c.label);
        const elr = (p['elr'] as { group: string; from: number; to: number }[]).filter((x) => x.from !== x.to);
        const side1 = elr.find((x) => x.group === 'side');
        const others = elr.filter((x) => x !== side1).map((x) => `, ${x.group === 'underlined' ? t('game.describe.integrityUnderlined') : x.group} ${x.from} → ${x.to}`).join('');
        const result = !p['lowered'] ? t('game.describe.integrityNoLoss') : !elr.length ? t('game.describe.integrityAlreadyZero') : `${side1 ? t('game.describe.integrityElr', { from: side1.from, to: side1.to }) : t('game.describe.integrityElrLowered')}${others}`;
        const dice = p['dice'] as number[];
        out.push({
          seq: e.seq,
          kind: 'check',
          text: t(p['lowered'] ? 'game.describe.integrityCheckLowered' : 'game.describe.integrityCheck', { side, dr: dice.reduce((a, b) => a + b, 0), cases: cases.join(' '), final: String(p['final']), result }),
          rows: [{ k: t('game.describe.integrityRow'), v: t('game.describe.integrityRowValue', { side, dr: dice.join('+'), final: String(p['final']) }), mods: cases, out: result }],
        });
        break;
      }
      case 'asl.integrity.base': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: t(p['armor'] ? 'game.describe.integrityBaseArmor' : 'game.describe.integrityBase', { side, bpv: String(p['bpv']), added: String(p['added']), base: String(p['base']) }) });
        break;
      }
      case 'asl.integrity.regain': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const hardening = p['trigger'] === 'hardening';
        if (!p['attempt']) {
          out.push({ seq: e.seq, kind: 'info', text: t(hardening ? 'game.describe.regainDeclinesHardening' : 'game.describe.regainDeclinesReinforcements', { side }) });
          break;
        }
        const cases = (p['cases'] as { label: string }[]).map((c) => c.label);
        const dice = p['dice'] as number[];
        const elr = (p['elr'] as { group: string; from: number; to: number }[]).find((x) => x.group === 'side') ?? (p['elr'] as { from: number; to: number }[])[0];
        const cleared = String(p['cleared']);
        const result = !p['success'] ? t('game.describe.regainFails') : elr ? (p['cleared'] ? t('game.describe.regainElrCleared', { from: elr.from, to: elr.to, cleared }) : t('game.describe.integrityElr', { from: elr.from, to: elr.to })) : p['cleared'] ? t('game.describe.regainNoElrLostCleared', { cleared }) : t('game.describe.regainNoElrLost');
        out.push({
          seq: e.seq,
          kind: 'check',
          text: t(hardening ? 'game.describe.regainAttemptHardening' : 'game.describe.regainAttemptReinforcements', { side, dr: `${dice.reduce((a, b) => a + b, 0)}${cases.length ? ` ${cases.join(' ')}` : ''}`, final: String(p['final']), result }),
          rows: [{ k: t('game.describe.regainRow'), v: t('game.describe.regainRowValue', { side, dr: dice.join('+'), final: String(p['final']) }), mods: cases, out: result }],
        });
        break;
      }
      case 'asl.hob.hero': {
        const from = p['from'] as string;
        if (hiddenFrom(from)) break;
        const hero = p['hero'] as string | null;
        out.push({ seq: e.seq, kind: 'info', text: `  ★ ${hero ? t('game.describe.hobHeroCreated', { unit: name(from) }) : p['why'] ? t('game.describe.hobNoHeroWhy', { unit: name(from), why: String(p['why']) }) : t('game.describe.hobNoHero', { unit: name(from) })}` });
        break;
      }
      case 'asl.hob.heroic':
        if (hiddenFrom(p['unit'] as string)) break;
        out.push({ seq: e.seq, kind: 'info', text: `  ★ ${t('game.describe.hobHeroic', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.hob.surrender': {
        const receivers = (p['receivers'] as string[]) ?? [];
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ↓ ${receivers.length ? t('game.describe.hobSurrenders', { unit: name(p['unit'] as string), receivers: receivers.map(name).join(' or ') }) : t('game.describe.hobSurrenderNoOne', { unit: name(p['unit'] as string) })}`,
        });
        break;
      }
      case 'asl.berserk':
        out.push({ seq: e.seq, kind: 'info', text: `  ⚡ ${p['why'] ? t('game.describe.berserkWhy', { unit: name(p['unit'] as string), why: nameIds(env, String(p['why'])) }) : t('game.describe.berserk', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.berserk.tc':
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ⚡ ${t(p['passed'] ? 'game.describe.berserkTcPasses' : 'game.describe.berserkTcFails', { leader: name(p['leader'] as string), unit: name(p['unit'] as string), dr: `${p['dr']}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`, final: String(p['final']), morale: String(p['morale']) })}`,
        });
        break;
      case 'asl.berserk.ended':
        out.push({ seq: e.seq, kind: 'info', text: `  ${p['why'] ? t('game.describe.berserkEndedWhy', { unit: name(p['unit'] as string), why: nameIds(env, String(p['why'])) }) : t('game.describe.berserkEnded', { unit: name(p['unit'] as string) })}` });
        break;
      // The berserk charge (ASLRB A15.43, A15.431).
      case 'asl.charge': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const targets = (p['targets'] as string[]).map(locText);
        const to = targets.length > 1 ? t('game.describe.chargeToEquidistant', { locs: targets.join(' and ') }) : t('game.describe.chargeToNearest', { loc: targets[0] ?? '?' });
        const count = (p['units'] as string[]).length;
        const text =
          p['why'] === 'picked'
            ? t('game.describe.chargePicked', { units, target: targets[0] ?? '?', count })
            : p['why'] === 'retarget'
              ? t('game.describe.chargeRetarget', { units, to, count })
              : t(p['why'] === 'moving' ? 'game.describe.chargeMoving' : 'game.describe.charge', { units, to, count });
        out.push({ seq: e.seq, kind: 'move', text });
        break;
      }
      case 'asl.charge.dropped':
        out.push({ seq: e.seq, kind: 'info', text: `  ${p['why'] ? t('game.describe.chargeDropped', { unit: name(p['unit'] as string), sw: name(p['sw'] as string).replace(/^\S+ /, ''), why: nameIds(env, String(p['why'])).replace(/ \(ASLRB (A[\d.]+)\)$/, ' ($1)') }) : t('game.describe.chargeDroppedRule', { unit: name(p['unit'] as string), sw: name(p['sw'] as string).replace(/^\S+ /, '') })}` });
        break;
      case 'asl.charge.kept': {
        const keep = (p['keep'] as string[]).map((w) => name(w).replace(/^\S+ /, ''));
        out.push({ seq: e.seq, kind: 'info', text: `  ${keep.length ? t('game.describe.chargeKept', { unit: name(p['unit'] as string), sw: keep.join(', ') }) : t('game.describe.chargeKeptNone', { unit: name(p['unit'] as string) })}` });
        break;
      }
      case 'asl.wound.carry':
        out.push({ seq: e.seq, kind: 'move', text: t('game.describe.woundCarry', { by: name(p['by'] as string), unit: name(p['unit'] as string) }) });
        break;
      case 'asl.surrender.refused':
        out.push({ seq: e.seq, kind: 'fire', text: t('game.describe.surrenderRefused', { units: (p['units'] as string[]).map(name).join(', '), hex: hexLabel(p['at'] as string) }) });
        break;
      case 'asl.surrender.freed':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.surrenderFreed', { unit: name(p['unit'] as string), hex: hexLabel(p['at'] as string) }) });
        break;
      case 'asl.prisoners.captured': {
        // A surrender already logged (its cause, A20.21): this line names the Guard it became a prisoner of, not a second surrender,
        // and the Location the Guard holds it in (an adjacent Guard's, not the surrender's).
        const surrendered = p['how'] === 'surrender' && events.slice(0, at).some((x) => (x.type === 'asl.surrender' && ((x.payload as { units: string[] }).units ?? []).includes(p['unit'] as string)) || (x.type === 'asl.hob.surrender' && (x.payload as { unit: string }).unit === p['unit']));
        const mopUp = p['why'] === 'mopUp';
        const params = { unit: asDef(p['unit'] as string, p['from'] as string), guard: name(p['guard'] as string), hex: locText((p['guardAt'] ?? p['at']) as string) };
        const key = surrendered
          ? mopUp ? 'game.describe.prisonersBecomesMopUp' : 'game.describe.prisonersBecomes'
          : p['how'] === 'surrender'
            ? mopUp ? 'game.describe.prisonersSurrendersMopUp' : 'game.describe.prisonersSurrenders'
            : mopUp ? 'game.describe.prisonersCapturedMopUp' : 'game.describe.prisonersCaptured';
        out.push({ seq: e.seq, kind: 'info', text: `  ${t(key, params)}` });
        break;
      }
      case 'asl.prisoners.freed': {
        const why = keyIn({ noEnemy: 'game.describe.prisonersFreedNoEnemy', abandoned: 'game.describe.prisonersFreedAbandoned', excess: 'game.describe.prisonersFreedExcess', escaped: 'game.describe.prisonersFreedEscaped', void: 'game.describe.prisonersFreedVoid' } as const, p['why'] as string);
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.prisonersFreed', { unit: name(p['unit'] as string), hex: hexLabel(p['at'] as string), why: why ? t(why) : '' })}` });
        break;
      }
      case 'asl.prisoners.guard':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t(p['why'] === 'transfer' ? 'game.describe.prisonersGuardTransfer' : p['why'] === 'succession' ? 'game.describe.prisonersGuardSuccession' : 'game.describe.prisonersGuard', { units: (p['units'] as string[]).map(name).join(', '), guard: name(p['guard'] as string) })}` });
        break;
      case 'asl.prisoners.rearmed': {
        const to = counters[p['to'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.prisonersRearmed', { unit: name(p['unit'] as string), to: to ? defLabel(to) : String(p['to']), why: String(p['why']) })}` });
        break;
      }
      case 'asl.prisoners.noQuarter':
        out.push({ seq: e.seq, kind: 'fire', text: t(p['why'] === 'ssr' ? 'game.describe.prisonersNoQuarterSsr' : 'game.describe.prisonersNoQuarter', { side: String((env.statics as { scenario: { sides: { side: string; name: string }[] } }).scenario.sides.find((x) => x.side === p['side'])?.name ?? p['side']) }) });
        break;
      case 'asl.prisoners.massacre':
        out.push({ seq: e.seq, kind: 'fire', text: p['by'] ? t(p['why'] === 'abandoned' ? 'game.describe.prisonersMassacreByAbandoned' : 'game.describe.prisonersMassacreBy', { by: name(p['by'] as string), units: (p['units'] as string[]).map(name).join(', ') }) : t(p['why'] === 'abandoned' ? 'game.describe.prisonersMassacreAbandoned' : 'game.describe.prisonersMassacre', { units: (p['units'] as string[]).map(name).join(', ') }) });
        break;
      case 'asl.prisoners.scrounge':
        out.push({ seq: e.seq, kind: 'info', text: p['to'] ? t('game.describe.prisonersScrounge', { hex: hexLabel(p['hex'] as string), dr: (p['dr'] as number[]).join('+'), unit: name(p['unit'] as string), to: counters[p['to'] as string] ? defLabel(counters[p['to'] as string]!) : String(p['to']) }) : t('game.describe.prisonersScroungeNothing', { hex: hexLabel(p['hex'] as string), dr: (p['dr'] as number[]).join('+') }) });
        break;
      case 'asl.prisoners.fire':
        out.push({ seq: e.seq, kind: 'fire', text: p['kia'] ? `  ${t('game.describe.prisonersFireKia', { unit: name(p['unit'] as string) })}` : `  ${t(p['failed'] ? 'game.describe.prisonersFireFails' : 'game.describe.prisonersFirePasses', { unit: name(p['unit'] as string), why: String(p['why']), dr: `${(p['dr'] as number[]).join('+')}${p['drm'] ? ` ${p['drm']}` : ''}`, morale: String(p['morale']) })}` });
        break;
      case 'asl.escape.ntc':
        out.push({ seq: e.seq, kind: 'info', text: p['dr'] ? t(p['passed'] ? 'game.describe.escapeNtcPasses' : 'game.describe.escapeNtcFails', { unit: name(p['unit'] as string), dr: `${(p['dr'] as number[]).join('+')}${p['drm'] ? ` ${p['drm']}` : ''}`, morale: String(p['morale']) }) : t('game.describe.escapeNoNtc', { unit: name(p['unit'] as string) }) });
        break;
      case 'asl.capture.void':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.captureVoid', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.capture.chosen':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.captureChosen', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.elr.split': {
        const to = counters[p['to'] as string];
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${t('game.describe.elrSplit', { unit: asDef(p['unit'] as string, p['from'] as string), failedBy: String(p['failedBy']), elr: String(p['elr']), to: to ? defLabel(to) : String(p['to']) })}` });
        break;
      }
      case 'asl.ammoShortage': {
        const among = selectionLogged(at, 'Ammunition Shortage') ? [] : (p['among'] as string[]);
        const res = (p['results'] as { unit: string; from: string; to?: string; second?: string; broken?: boolean }[]).map((r) => {
          const to = r.to ? counters[r.to] : undefined;
          const unit = asDef(r.unit, r.from);
          return r.broken ? t('game.describe.ammoShortageBroken', { unit }) : t(r.second ? 'game.describe.ammoShortageTwo' : 'game.describe.ammoShortageOne', { unit, to: to ? defLabel(to) : String(r.to) });
        });
        out.push({ seq: e.seq, kind: 'fire', text: `  ${among.length > 1 ? t('game.describe.ammoShortageRandom', { among: among.map(name).join(', '), results: res.join('; ') }) : t('game.describe.ammoShortage', { results: res.join('; ') })}` });
        break;
      }
      case 'asl.cower.marked': {
        // The Random Selection's own line (its dice, ASLRB A.9) already names the candidates: this one names who is marked.
        const among = selectionLogged(at, 'Cowering') ? [] : (p['among'] as string[]);
        const units = p['units'] as string[];
        const sw = p['sw'] as string[];
        const params = { units: units.map(name).join(' and ') };
        const withSw = { ...params, sw: sw.map(name).join(', ') };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${among.length > 1 ? (sw.length ? t('game.describe.cowerMarkedRandomSw', { ...withSw, among: among.map(name).join(', ') }) : t('game.describe.cowerMarkedRandom', { ...params, among: among.map(name).join(', ') })) : sw.length ? t('game.describe.cowerMarkedSw', withSw) : t('game.describe.cowerMarked', params)}` });
        break;
      }
      case 'asl.encircled': {
        if (p['kind'] === 'upper') {
          out.push({ seq: e.seq, kind: 'info', text: t('game.describe.encircledUpper', { loc: hexLabel(p['loc'] as string) }) });
          break;
        }
        const entries = (p['entries'] as { via: string; by: string[] }[]) ?? [];
        const loc = p['loc'] as string;
        const via = (v: string) => (v === 'above' ? t('game.describe.encircledFromAbove') : v === 'below' ? t('game.describe.encircledFromBelow') : v.includes('-') ? t('game.describe.encircledHexspine', { hexspine: v.split('-').map(hexLabel).join('-') }) : t('game.describe.encircledHexside', { from: hexLabel(v), to: hexLabel(loc) }));
        const parts = entries.map((x) => `${via(x.via)} (${x.by.map(name).join(', ')})`);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.encircled', { loc: hexLabel(p['loc'] as string), fire: parts.join(', ') }) });
        break;
      }
      case 'asl.encircle.ended':
        out.push({ seq: e.seq, kind: 'info', text: t(p['kind'] === 'upper' ? 'game.describe.encircleEndedUpper' : 'game.describe.encircleEnded', { loc: hexLabel(p['loc'] as string), reason: String(p['reason']) }) });
        break;
      case 'asl.encircle.shown':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.encircleShown', { loc: hexLabel(p['loc'] as string) }) });
        break;
      // Full ASL Snipers (ASLRB A14.2): a counter placed before play.
      case 'asl.sniper.placed': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperPlaced', { side, hex: hexLabel(p['hex'] as string), san: String(p['san']) }) });
        break;
      }
      // A DR equal to the enemy SAN calls for a Sniper attack (A14.1); its dr (A14.2); a forfeit and the move (A14.2).
      case 'asl.sniper.activated': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperActivated', { total: String(p['total']), side }) });
        break;
      }
      case 'asl.sniper.dr': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: t(p['effective'] ? 'game.describe.sniperDrEffective' : 'game.describe.sniperDrNoEffect', { side, dr: String(p['dr']) }) });
        break;
      }
      case 'asl.sniper.forfeit': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperForfeit', { side, dr: String(p['dr']) }) });
        break;
      }
      case 'asl.sniper.moved': {
        const side = statics(env).scenario.sides.find((x) => x.side === p['side'])?.name ?? String(p['side']);
        const how = p['reposition'] ? 'game.describe.sniperRepositioned' : p['alternate'] ? 'game.describe.sniperMovedOn' : 'game.describe.sniperMoved';
        out.push({ seq: e.seq, kind: 'info', text: t(how, { side, from: hexLabel(p['from'] as string), to: hexLabel(p['to'] as string), rule: p['alternate'] ? 'A14.21' : 'A14.2' }) });
        break;
      }
      // The target (A14.2, A14.21, A14.22, A14.23): the Random Location DR, the comparison, the choices, Random Selection.
      case 'asl.sniper.located': {
        const side = sniperSide(p['side']);
        const [white, coloured] = p['dr'] as [number, number];
        const params = { side, coloured, hexside: String(p['hexside']), count: white, from: hexLabel(p['from'] as string) };
        out.push({ seq: e.seq, kind: 'info', text: p['to'] ? t('game.describe.sniperLocated', { ...params, to: hexLabel(p['to'] as string) }) : t('game.describe.sniperLocatedOff', params) });
        break;
      }
      case 'asl.sniper.noEligible':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.sniperNoEligible', { loc: sniperLoc(p['loc'] as string) })}` });
        break;
      case 'asl.sniper.compared': {
        const tem = p['tem'] as Record<string, number>;
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.sniperCompared', { hexes: Object.entries(tem).map(([l, v]) => `${sniperLoc(l)} +${v}`).join(', '), lowest: (p['lowest'] as string[]).map(sniperLoc).join(' or ') })}` });
        break;
      }
      case 'asl.sniper.declared': {
        const n = p['n'] as number;
        out.push({ seq: e.seq, kind: 'info', text: `  ${n === 0 ? t('game.describe.sniperDummy', { loc: sniperLoc(p['loc'] as string) }) : t('game.describe.sniperEligible', { loc: sniperLoc(p['loc'] as string), count: n })}` });
        break;
      }
      case 'asl.sniper.selection': {
        const rolls = (p['rolls'] as { target: string; dr: number }[]).map((r) => `${sniperTarget(r.target, p['side'])} ${r.dr}`).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.sniperSelection', { rolls, chosen: (p['chosen'] as string[]).map((x) => sniperTarget(x, p['side'])).join(' and ') })}` });
        break;
      }
      case 'asl.sniper.target': {
        const targets = p['targets'] as string[];
        out.push({ seq: e.seq, kind: 'info', text: t(targets.length > 1 ? 'game.describe.sniperAttacksMany' : 'game.describe.sniperAttacks', { side: sniperSide(p['side']), targets: targets.map((x) => sniperTarget(x, p['side'])).join(', then '), loc: sniperLoc(p['loc'] as string) }) });
        break;
      }
      case 'asl.sniper.tieDr':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t(p['effective'] ? 'game.describe.sniperTieEffective' : 'game.describe.sniperTieNoEffect', { dr: String(p['dr']), target: sniperTarget(p['target'] as string, p['side']) })}` });
        break;
      case 'asl.sniper.noTarget':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperNoTarget', { side: sniperSide(p['side']) }) });
        break;
      // The result (A14.3, A14.31): told by the target's public token; a concealed target that kept its "?" shows nothing.
      case 'asl.sniper.result': {
        // Named as it was when hit (its `def` then); the owner of a target kept unseen reads its true result (`own`, his alone).
        const own = p['own'] as { unit: string; def: string; effect: string } | undefined;
        const unit = own?.unit ?? (p['unit'] as string | undefined);
        const def = own?.def ?? (p['def'] as string | undefined);
        const what = unit && env.state.pieces[unit] ? pieceLabel(env, def && statics(env).counters[def] ? { ...env.state.pieces[unit]!, defId: def } : env.state.pieces[unit]!) : sniperTarget(p['target'] as string, p['side']);
        const effect: Record<string, string> = {
          eliminated: t('game.describe.sniperEffectEliminated'),
          wounded: t('game.describe.sniperEffectWounded'),
          broken: t('game.describe.sniperEffectBroken'),
          reduced: t('game.describe.sniperEffectReduced'),
          pinned: t('game.describe.sniperEffectPinned'),
          stun: t('game.describe.sniperEffectStun'),
          STUN: t('game.describe.sniperEffectStunRecall'),
          none: t('game.describe.sniperEffectNone'),
          dummy: t('game.describe.sniperEffectDummy'),
          dummies: t('game.describe.sniperEffectDummies'),
          unseen: t('game.describe.sniperEffectUnseen'),
        };
        const told = own ? (p['effect'] === 'unseen' ? t('game.describe.sniperEffectOwnUnseen', { effect: effect[own.effect] ?? own.effect }) : (effect[own.effect] ?? own.effect)) : (effect[p['effect'] as string] ?? String(p['effect']));
        // One citation group: the result's own rule joins A14.3 ("wounded (A14.3, A17.1)").
        const cited = /^(.*) \(([^()]*)\)$/.exec(told);
        const result = cited ? t('game.describe.sniperEffectCited', { effect: cited[1]!, rules: cited[2]! }) : t('game.describe.sniperEffectRule', { effect: told });
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperAttackResult', { side: sniperSide(p['side']), dr: p['dr'] as number, target: what, location: sniperLoc(p['loc'] as string), result }) });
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
        const dr = drm !== undefined ? `${p['dr']} ${drm < 0 ? '-' : '+'} ${Math.abs(drm)} = ${own?.final ?? p['final']}` : String(p['dr']);
        const result = p['result'] === 'eliminated' ? t('game.describe.sniperCheckEliminated') : p['result'] === 'pinned' ? t('game.describe.sniperCheckPinned') : t('game.describe.noEffect');
        const check = { side: sniperSide(p['by']), location: sniperLoc(p['loc'] as string), dr, result };
        out.push({ seq: e.seq, kind: 'info', text: units.length ? t('game.describe.sniperCheckBy', { ...check, units: units.join(', ') }) : t('game.describe.sniperCheck', check) });
        break;
      }
      case 'asl.sniper.pinned': {
        const line: LogLine = { seq: e.seq, kind: 'info', text: t(p['how'] === 'check' ? 'game.describe.sniperPinnedByCheck' : 'game.describe.sniperPinnedByAttack', { side: sniperSide(p['side']), by: sniperSide(p['by']) }) };
        if (p['how'] === 'attack' && resultFollows(i)) afterSniperResult.push({ ...line, text: `  ${line.text}` });
        else out.push(line);
        break;
      }
      case 'asl.sniper.unpinned':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperUnpinned', { side: sniperSide(p['side']) }) });
        break;
      case 'asl.sniper.pinnedForfeit':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperPinnedForfeit', { total: p['total'] as number, side: sniperSide(p['side']) }) });
        break;
      case 'asl.sniper.eliminated': {
        const san = p['san'] as number;
        const byCheck = p['how'] === 'check';
        const key = san < 2 ? (byCheck ? 'game.describe.sniperEliminatedByCheckRemoved' : 'game.describe.sniperEliminatedByAttackRemoved') : byCheck ? 'game.describe.sniperEliminatedByCheck' : 'game.describe.sniperEliminatedByAttack';
        const line: LogLine = { seq: e.seq, kind: 'info', text: t(key, { side: sniperSide(p['side']), by: sniperSide(p['by']), san }) };
        if (p['how'] === 'attack' && resultFollows(i)) afterSniperResult.push({ ...line, text: `  ${line.text}` });
        else out.push(line);
        break;
      }
      case 'asl.sniper.dropped':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.sniperDropped', { total: p['total'] as number, side: sniperSide(p['side']) }) });
        break;
      // Full ASL MG rules (ASLRB A9.22-A9.223, A9.61, A9.73, A9.8).
      case 'asl.fireLane.placed': {
        const lane = p['lane'] as { id: string; mg: string; grain: string; end: string; locs: { loc: string; fp: number }[]; path: string[] };
        const grain = lane.grain === 'hex' ? t('game.describe.fireLaneHexGrain') : t(lane.grain === 'alt-left' ? 'game.describe.fireLaneAltGrainLeft' : 'game.describe.fireLaneAltGrainRight');
        const lit = new Set(lane.locs.map((l) => l.loc.split(':')[0]));
        const gaps = lane.path.filter((h) => !lit.has(h));
        const placed = { lane: lane.id, mg: name(lane.mg), grain, end: hexLabel(lane.end), locations: lane.locs.map((l) => t('game.describe.fireLaneFpIn', { fp: l.fp, hex: hexLabel(l.loc) })).join(', ') };
        out.push({ seq: e.seq, kind: 'info', text: gaps.length ? t('game.describe.fireLanePlacedGaps', { ...placed, gaps: gaps.map(hexLabel).join(', ') }) : t('game.describe.fireLanePlaced', placed) });
        break;
      }
      case 'asl.fireLane.cancelled': {
        // The cause names the unit and the MG as players know them: "the 4-4-7 was pinned", "the HMG malfunctioned".
        const unit = p['unit'] as string | undefined;
        let why = String(p['reason']).replace(/^the MG\b/, `the ${name(p['mg'] as string)}`);
        if (unit) why = why.split(unit).join(`the ${name(unit)}`);
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fireLaneCancelled', { lane: p['lane'] as string, reason: why }) });
        break;
      }
      case 'asl.fireLane.none':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fireLaneNone', { mg: name(p['mg'] as string), reason: p['reason'] as string }) });
        break;
      case 'asl.fireLane.next': {
        // Two or more lanes in the Location entered: their owner chose which attacks next (A9.222).
        const others = (p['lanes'] as string[]).filter((l) => l !== p['lane']);
        out.push({ seq: e.seq, kind: 'info', text: `Fire Lane ${p['lane']} attacks in ${hexLabel(p['loc'] as string)} before ${others.map((l) => `Fire Lane ${l}`).join(' and ')}: the order its owner chose (A9.222)` });
        break;
      }
      case 'asl.fireLane.malfunction':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.fireLaneMalfunction', { lane: p['lane'] as string, mg: name(p['mg'] as string), dr: p['dr'] as number }) });
        break;
      case 'asl.sw.malfunctioned':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.swMalfunctioned', { unit: name(p['by'] as string), sw: name(p['sw'] as string) }) });
        break;
      case 'sk1.sw.destroyed':
        out.push({ seq: e.seq, kind: 'info', text: p['ma'] ? t('game.describe.swDestroyedMa', { unit: name(p['by'] as string) }) : t('game.describe.swDestroyed', { unit: name(p['by'] as string), sw: name(p['sw'] as string) }) });
        break;
      case 'asl.dm.converted':
        out.push({ seq: e.seq, kind: 'info', text: t(p['dismantled'] ? 'game.describe.dmDismantled' : 'game.describe.dmReassembled', { unit: name(p['by'] as string), sw: name(p['sw'] as string) }) });
        break;
      case 'asl.wreck.burning':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.wreckBurning', { vehicle: name(p['vehicle'] as string), dr: p['dr'] as number, finalTk: p['finalTk'] as number }) });
        break;
      case 'ssr.sw.assembled':
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.swAssembled', { rule: p['rule'] as string, unit: name(p['by'] as string), sw: name(p['sw'] as string) }) });
        break;
      case 'ssr.onceDr': {
        // A card's once-per-game dr (S64 SSR 2, 3).
        const v = p as unknown as OnceDrEvent;
        // The halted leader by name and hex, unless he is hidden from the reader (then only the card's own words).
        const leader = v.leader && !hiddenFrom(v.leader) ? v.leader : null;
        const what =
          v.effect === 'nmcConcealment'
            ? t('game.describe.onceDrNmcConcealment')
            : !leader
              ? t('game.describe.onceDrHaltedLeader', { turn: v.turn })
              : v.hex
                ? t('game.describe.onceDrHaltedIn', { leader: name(leader), hex: hexLabel(v.hex), turn: v.turn })
                : t('game.describe.onceDrHalted', { leader: name(leader), turn: v.turn });
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.onceDr', { rule: v.rule, dr: v.dr, turn: v.turn, outcome: v.success ? what : t('game.describe.onceDrSpent') }) });
        break;
      }
      case 'ssr.onceDr.nmc': {
        const v = p as unknown as OnceDrNmcEvent;
        if (hiddenFrom(v.unit)) break;
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ${t(v.failed ? (v.concealmentLost ? 'game.describe.onceDrNmcLosesConcealment' : 'game.describe.onceDrNmcFailed') : 'game.describe.onceDrNmcPassed', { unit: name(v.unit), dr: dr2(v.dr, v.unit), final: v.final, morale: v.morale })}`,
          detail: v.rule,
        });
        break;
      }
      case 'ssr.onceDr.rallied': {
        const v = p as unknown as OnceDrRallyEvent;
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.onceDrRallied', { count: v.units.length, rule: v.rule, units: v.units.map(name).join(', '), leader: name(v.leader) })}` });
        break;
      }
      case 'ssr.leaderRelief': {
        // A named leader relieved of command (LMA5 SSR 4): pinned for good, and who replaces him when.
        const v = p as unknown as LeaderReliefEvent;
        out.push({
          seq: e.seq,
          kind: 'info',
          text: t(v.why === 'check' ? 'game.describe.leaderReliefCheck' : 'game.describe.leaderReliefMc', { rule: v.rule, leader: v.name, unit: name(v.unit), replacement: v.replacement.name, turn: v.replacement.turn }),
        });
        break;
      }
      case 'ssr.entryAfterFire': {
        // The first fire attack of the named side sets the reinforcements' turn (SSR).
        const r = p as { force: string; side: string; turn: number; firedOn: number; firer: string };
        const ap = entryAfterFireParams(env);
        const force = statics(env).scenario.forces.find((f) => f.id === r.force);
        const edge = force?.setup.kind === 'enter' ? (({ N: t('game.describe.edgeNorth'), E: t('game.describe.edgeEast'), S: t('game.describe.edgeSouth'), W: t('game.describe.edgeWest') }) as Record<string, string>)[force.setup.edge] ?? force.setup.edge : null;
        const entry = { rule: ap?.rule ?? 'SSR', firedOn: r.firedOn, side: sideNameOf(env, r.side), group: force?.group ?? t('game.describe.entryAfterFireReinforcements'), turn: r.turn };
        out.push({
          seq: e.seq,
          kind: 'info',
          text: ap
            ? edge ? t('game.describe.entryAfterFireEdge', { ...entry, firer: sideNameOf(env, ap.firedBy), edge }) : t('game.describe.entryAfterFire', { ...entry, firer: sideNameOf(env, ap.firedBy) })
            : edge ? t('game.describe.entryAfterFireTheirEdge', { ...entry, edge }) : t('game.describe.entryAfterFireTheir', entry),
        });
        break;
      }
      case 'sk1.appeared': {
        // A reinforcement set up on the map hexes its card names, as its side's RPh begins (ASLRB A2.51).
        const r = p as { side: string; units: string[]; hexes: string[] };
        const who = r.units.map((u) => (env.state.pieces[u] ? pieceLabel(env, env.state.pieces[u]!) : u)).join(', ');
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.reinforcementAppears', { side: sideNameOf(env, r.side), units: who, hexes: r.hexes.map((h) => h.replace(/^[a-z]+(?=[A-Z])/, '')).join(', ') }) });
        break;
      }
      case 'sk1.appearDelayed': {
        // None of its hexes could take it (enemy-held, or full): it comes a Game Turn later (ASLRB A2.5).
        const r = p as { side: string; units: string[]; turn: number };
        out.push({ seq: e.seq, kind: 'info', text: t('game.describe.reinforcementDelayed', { count: r.units.length, side: sideNameOf(env, r.side), turn: r.turn }) });
        break;
      }
      case 'sk1.reserve': {
        const r = p as { side: string; pieces: string[]; turn: number; edges: string[]; label: string | null };
        const edges = r.edges.map((e) => ({ N: t('game.describe.edgeNorth'), E: t('game.describe.edgeEast'), S: t('game.describe.edgeSouth'), W: t('game.describe.edgeWest') })[e] ?? e).join(' or ');
        const reserve = { count: r.pieces.length, side: sideNameOf(env, r.side), turn: r.turn, edges };
        out.push({ seq: e.seq, kind: 'info', text: r.label ? t('game.describe.reserveKeptLabel', { ...reserve, label: r.label }) : t('game.describe.reserveKept', reserve) });
        break;
      }
      case 'weather.dr': {
        const sky = SKY_NAME[p['sky'] as keyof typeof SKY_NAME] ?? String(p['sky']);
        const change = p['change'] as 'begins' | 'ends' | null;
        const dr = dr2(p['dr'], 'Weather DR');
        out.push({ seq: e.seq, kind: 'info', text: change === 'begins' ? t('game.describe.weatherBegins', { dr, sky }) : change === 'ends' ? t('game.describe.weatherEnds', { dr, sky }) : t('game.describe.weatherNoChange', { dr }) });
        break;
      }
      case 'weather.changed': {
        if (p['reason'] === 'start') break;
        out.push({ seq: e.seq, kind: 'info', text: `  ☁ ${t('game.describe.weatherNow', { weather: weatherLabel(p['weather'] as Weather) })}` });
        break;
      }
      case 'asl.fort.placed': {
        // The owner's log names each counter; the other side's shows what it may see (its redacted event) and the count.
        const side = p['side'] as string;
        const counters = p['counters'] as { hex: string; hidden: boolean; kind: string; capacity?: number; pillbox?: unknown; mines?: { known?: true; dummy?: true } }[];
        // One open foxhole on its own is one dug in play (ASLRB B27.11), not a setup placement.
        if (counters.length === 1 && counters[0]!.kind === 'foxhole' && !counters[0]!.hidden) {
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t('game.describe.fortFoxholeDug', { side: sideNameOf(env, side), hex: hexLabel(counters[0]!.hex) })}` });
          break;
        }
        // Anyone else reads only what the board shows them (a hotseat log sees the unredacted event): no hidden counter's
        // hex, no Known minefield's strength, no Dummy (B28.45, B28.47: both are a blank Minefield counter to the enemy).
        const shown = counters.map((c) => shownCounter(c as FortRecord, viewer)).filter((c): c is FortRecord => !!c);
        const named = shown.map((c) => t(c.hidden ? (c.kind === 'mines' ? 'game.describe.fortRecorded' : 'game.describe.fortHidden') : 'game.describe.fortCounter', { kind: fortKindName(c), hex: hexLabel(c.hex) }));
        const secret = counters.length - shown.length;
        const placed = { count: counters.length, side: sideNameOf(env, side), counters: named.join(', '), secret };
        const key = named.length ? (secret ? 'game.describe.fortPlacedShownSecret' : 'game.describe.fortPlacedShown') : secret ? 'game.describe.fortPlacedSecret' : 'game.describe.fortPlaced';
        out.push({ seq: e.seq, kind: 'info', text: viewer === side ? t('game.describe.fortPlacedOwn', placed) : t(key, placed) });
        break;
      }
      case 'asl.fort.revealed': {
        const c = shownCounter(p['counter'] as FortRecord, viewer) ?? (p['counter'] as FortRecord);
        // Full ASL: an attack (or SMOKE) from within a pillbox makes its contents Known (ASLRB B30.7).
        if (c.kind === 'pillbox' && c.known && (p['reason'] === 'attack' || p['reason'] === 'smoke')) {
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t(p['reason'] === 'smoke' ? 'game.describe.pillboxKnownSmoke' : 'game.describe.pillboxKnownAttack', { hex: hexLabel(c.hex) })}` });
          break;
        }
        const how = { los: t('game.describe.fortRevealedByLos'), tem: t('game.describe.fortRevealedByTem'), concealment: t('game.describe.fortRevealedByConcealment'), entry: t('game.describe.fortRevealedByEntry'), attempt: t('game.describe.fortRevealedByAttempt'), attack: t('game.describe.fortRevealedByAttack'), search: t('game.describe.fortRevealedBySearch'), grown: t('game.describe.fortRevealedByGrown'), rout: t('game.describe.fortRevealedByRout'), sniper: t('game.describe.fortRevealedBySniper'), strength: (p['counter'] as FortRecord).hidden ? t('game.describe.fortRevealedByStrengthHidden') : t('game.describe.fortRevealedByStrength'), mineAttack: t('game.describe.fortRevealedByMineAttack'), dummyFound: t('game.describe.fortRevealedByDummyFound') }[p['reason'] as string] ?? String(p['reason']);
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t('game.describe.fortRevealed', { kind: fortKindName(c), hex: hexLabel(c.hex), how })}` });
        break;
      }
      case 'asl.fort.dummies': {
        // A Secret dr (B28.47): its owner alone reads it.
        if (viewer !== p['side']) break;
        const extra = p['extra'] as number;
        const dummies = { side: sideNameOf(env, p['side'] as string), dr: p['dr'] as number };
        out.push({ seq: e.seq, kind: 'info', text: extra ? t('game.describe.fortDummiesExtra', { ...dummies, count: extra }) : t('game.describe.fortDummiesNone', dummies) });
        break;
      }
      case 'sk1.fortified.revealed': {
        const loc = p['loc'] as string | undefined;
        const what = loc ? t('game.describe.fortifiedLocation', { location: levelOfLoc(loc) ? t('game.describe.hexLevel', { hex: hexLabel(hexOfLoc(loc)), level: levelOfLoc(loc) }) : hexLabel(hexOfLoc(loc)) }) : t('game.describe.fortifiedBuilding', { hex: hexLabel(p['hex'] as string) });
        const how = p['reason'] === 'fire' ? 'game.describe.fortifiedRevealedFire' : p['reason'] === 'attempt' ? 'game.describe.fortifiedRevealedAttempt' : 'game.describe.fortifiedRevealedEntry';
        if (p['reason'] === 'sniper') out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t('game.describe.fortifiedRevealedSniper', { what })}` });
        else out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t(how, { what, hex: hexLabel(p['hex'] as string) })}` });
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
          const ambush = { hex: hexLabel(st.hex), rolls: amb.rolls.map(roll).join(', ') };
          out.push({ seq: e.seq, kind: 'cc', text: amb.ambusher ? t('game.describe.ccAmbushBy', { ...ambush, side: sideNameOf(env, amb.ambusher) }) : t('game.describe.ccAmbushNone', ambush) });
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
          if (attacks.length === 0 && prior[side] === undefined) out.push({ seq: e.seq, kind: 'cc', text: t('game.describe.ccNoAttack', { location: ccLoc(st.hex), side: sideNameOf(env, side) }) });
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
        const strength = fp ? { attack: side(fp.attack, true), defense: side(fp.defense, false) } : null;
        // A DRM for some targets only (ASLRB A4.8 EX: the -1 for TI defenders applies to the TI units alone).
        const per = Object.entries((p['targetDrm'] as Record<string, number> | undefined) ?? {});
        // What makes up the DRM ("+1 CX attacker"), where the attack recorded it.
        const drmWhy = ((p['drmLabels'] as string[] | undefined) ?? []).length ? ` [${(p['drmLabels'] as string[]).join(', ')}]` : '';
        // The chart behind the kill number where it is not the Close Combat Chart ("Hand-to-Hand", SK4 8.1.8.4).
        const killLabels = (p['killLabels'] as string[] | undefined) ?? [];
        const perText = per.length ? ` (${per.map(([id, v]) => t('game.describe.ccTargetDrm', { drm: `${v > 0 ? '+' : ''}${v}`, unit: hiddenFrom(id) ? '?' : ccName(id) })).join(', ')})` : '';
        const attack = {
          location: ccLoc(p['hex'] as string),
          side: sideNameOf(env, p['side'] as string),
          odds: p['odds'] as string,
          dr: `${dr2(p['dr'], `CC ${p['side']} in`)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}${drmWhy}` : ''}${perText}`,
          chart: killLabels.join(', '),
          kill: p['kill'] as number,
          result: p['result'] as string,
        };
        const ccText = strength ? t(killLabels.length ? 'game.describe.ccAttackStrengthChart' : 'game.describe.ccAttackStrength', { ...attack, ...strength }) : t(killLabels.length ? 'game.describe.ccAttackChart' : 'game.describe.ccAttack', attack);
        out.push({ seq: e.seq, kind: 'cc', text: ccText });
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
          const rollsOf = (round: { id: string; v: number }[]) => round.map((x) => `${name(x.id)} ${x.v}`).join(', ');
          const text = rounds.map(({ round, reRoll }, k) => (reRoll ? t('game.describe.randomSelectionTie', { rolls: rollsOf(round) }) : k > 0 ? t('game.describe.randomSelectionNext', { rolls: rollsOf(round) }) : rollsOf(round))).join(' · ');
          const selection = { what: sel[1]!, rounds: text };
          out.push({ seq: e.seq, kind: 'info', text: `  ${picked.length ? t('game.describe.randomSelectionPicked', { ...selection, picked: picked.map(name).join(', ') }) : t('game.describe.randomSelection', selection)}` });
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
            if (f.type === 'piece.eliminated' && q['id'] === id) outcome = t('game.describe.interdictionEliminated');
            else if (f.type === 'sk1.casualtyReduced' && q['unit'] === id) outcome = t('game.describe.interdictionCasualty');
          }
          const defId = defAfter[i]?.get(id) ?? env.state.pieces[id]?.defId;
          const d = defId ? (counters[defId] as { brokenMorale?: number } | undefined) : undefined;
          const morale = d?.brokenMorale;
          if (!outcome) outcome = total === 12 ? t('game.describe.interdictionEliminated') : morale !== undefined && total === morale ? t('game.describe.interdictionPinned') : t('game.describe.interdictionPassed');
          let where: string | undefined;
          for (let j = i - 1; j >= 0 && !where; j--) {
            const f = events[j]!;
            if (f.type === 'piece.moved' && (f.payload as { id: string }).id === id) where = ((f.payload as { loc: { hex?: string } }).loc.hex ?? undefined);
          }
          out.push({
            seq: e.seq,
            kind: 'info',
            text: `  ${
              where
                ? morale !== undefined
                  ? t('game.describe.interdictionEnteringMorale', { unit: name(id), hex: hexLabel(where), dr: drText(dice), morale, outcome })
                  : t('game.describe.interdictionEntering', { unit: name(id), hex: hexLabel(where), dr: drText(dice), outcome })
                : morale !== undefined
                  ? t('game.describe.interdictionMorale', { unit: name(id), dr: drText(dice), morale, outcome })
                  : t('game.describe.interdiction', { unit: name(id), dr: drText(dice), outcome })
            }`,
          });
          break;
        }
        const entry = entryRoll(label, (p['dice'] as number[])[0]!);
        if (entry) {
          out.push({ seq: e.seq, kind: 'info', text: t(entry.enters ? 'game.describe.entryDrEnters' : 'game.describe.entryDrNotEnters', { force: entry.force, dr: (p['dice'] as number[])[0]!, need: entry.need }) });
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
          const severity = { dr: (p['dice'] as number[]).join(', '), cause: woundCause(env, wound[1]!) };
          out.push({ seq: e.seq, kind: 'info', text: `  ${t(SNIPER_CAUSE.test(wound[1]!) ? 'game.describe.woundSeveritySniper' : 'game.describe.woundSeverityDr', severity)}` });
          break;
        }
        // Leader Creation has its own line with the outcome.
        if (/Smoke|Recover|Repair|Ambush|wound/i.test(label)) {
          const dice = p['dice'] as number[];
          out.push({ seq: e.seq, kind: 'info', text: `  ${dice.length === 2 ? t('game.describe.rollDr', { label, dr: drText(dice) }) : t('game.describe.rollDrSmall', { label, dice: dice.join(', ') })}` });
        }
        break;
      }
      case 'game.ended': {
        const r = p['result'] as { winner: string | null; reason: string };
        out.push({ seq: e.seq, kind: 'end', text: r.winner ? t('game.describe.gameOverWin', { side: sideNameOf(env, r.winner), reason: r.reason }) : t('game.describe.gameOverDraw', { reason: r.reason }) });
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
        const verdict = outcome === 'noAmmo' ? t('game.describe.shotNoAmmo', { ammo: String(ammoName(ammo) ?? ammo) }) : outcome === 'ch' ? t('game.describe.shotCriticalHit') : outcome === 'hit' ? t('game.describe.shotHit') : t('game.describe.shotMiss');
        const ammoText = ammo && ammo !== 'HE' ? `, ${ammoName(ammo) ?? ammo}` : '';
        const shot = {
          weapon: name(p['weapon'] as string),
          target: hexLabel(p['target'] as string),
          type: `${p['targetType']}${ammoText}`,
          range: p['range'] as number,
          th: p['th'] as number,
          dr: drText(dr),
          drm: `${drm >= 0 ? '+' : ''}${drm}`,
          final: dr[0] + dr[1] + drm,
          result: caseK && outcome !== 'noAmmo' && outcome !== 'miss' ? t(caseK.hit ? 'game.describe.shotCaseKHit' : 'game.describe.shotCaseKNotHit', { result: verdict, th: caseK.th }) : verdict,
        };
        const shotKey = p['intensive'] ? (p['red'] ? 'game.describe.shotIntensiveRed' : 'game.describe.shotIntensive') : p['red'] ? 'game.describe.shotRed' : 'game.describe.shot';
        // Who fired it, where it is not its own crew: two SMC as a non-qualified MMC (A21.13), a light mortar fired alone (C9.2), a hero (A15.23).
        const firer = name(p['firer'] as string);
        const shotFiredBy =
          typeof p['helper'] === 'string'
            ? t('game.describe.shotFiredByPair', { weapon: shot.weapon, firer, helper: name(p['helper']) })
            : p['asLightMortar']
              ? t('game.describe.shotFiredAsLightMortar', { weapon: shot.weapon, firer })
              : p['asHero']
                ? t('game.describe.shotFiredByHero', { weapon: shot.weapon, firer })
                : shot.weapon;
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: t(shotKey, { ...shot, weapon: shotFiredBy }),
          ...(notes ? { detail: t('game.describe.shotThDrm', { notes }) } : {}),
          title: t(p['intensive'] ? 'game.describe.shotTitleIntensive' : 'game.describe.shotTitle', { weapon: shot.weapon, target: shot.target }),
          rows: [
            { k: t('game.describe.rowTarget'), v: t('game.describe.shotRowTarget', { type: `${p['targetType']}${p['targetType'] === 'VTT' && typeof p['targetUnit'] === 'string' && env.state.pieces[p['targetUnit']] ? ` (${name(p['targetUnit'])})` : ''}${ammoText}`, range: shot.range }) },
            { k: t('game.describe.rowToHit'), v: t(p['red'] ? 'game.describe.shotRowThRed' : 'game.describe.shotRowTh', { th: shot.th }) },
            { k: t('game.describe.rowRoll'), v: t('game.describe.rowDr', { dr: drText(dr) }) },
            { k: t('game.describe.rowDrm'), v: shot.drm, mods: notes ? noteLabels(p['explain']) : [t('game.describe.rowDrmNone')] },
            { k: t('game.describe.rowResult'), v: t('game.describe.shotRowResult', { final: shot.final, th: shot.th }), out: verdict },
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
        const what = ammoName(p['ammo'] as string) ?? String(p['ammo']);
        const n = p['depletion'] as number;
        const depletion = { ammo: what, n, dr: dr2(p['dr'], 'To Hit') };
        const RESULT: Record<string, string> = {
          kept: t('game.describe.depletionKept', depletion),
          last: t('game.describe.depletionLast', depletion),
          never: t('game.describe.depletionNever', depletion),
          malf: t('game.describe.depletionMalf', depletion),
        };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${RESULT[p['result'] as string] ?? t('game.describe.depletionOther', { ...depletion, result: String(p['result']) })}` });
        break;
      }
      case 'sk2.smoke.placed':
        out.push({ seq: e.seq, kind: 'fire', text: `  ☁ ${t(p['kind'] === 'wp' ? (p['dispersed'] ? 'game.describe.smokePlacedWpDispersed' : 'game.describe.smokePlacedWp') : p['dispersed'] ? 'game.describe.smokePlacedDispersed' : 'game.describe.smokePlaced', { hex: hexLabel(p['hex'] as string), hindrance: p['kind'] === 'wp' ? (p['dispersed'] ? 1 : 2) : p['dispersed'] ? 2 : 3 })}` });
        break;
      case 'asl.wp.nmc': {
        // Full ASL: every unit in the WP Location takes the NMC, each with its own TEM (ASLRB A24.31).
        const units = (p['units'] as string[]).map(name);
        const crit = p['ch'] ? 'game.describe.wpNmcCh' : p['airBurst'] ? 'game.describe.wpNmcAirBurst' : p['source'] === 'grenade' ? 'game.describe.wpNmcGrenade' : 'game.describe.wpNmc';
        const location = locText(p['loc'] as string);
        out.push({ seq: e.seq, kind: 'fire', text: `  ${units.length ? t(crit, { location, units: units.join(', ') }) : t('game.describe.wpNmcNone', { location })}` });
        break;
      }
      case 'sk2.ordnance.wp': {
        const mod = p['mod'] as number;
        const hit = { units: (p['units'] as string[]).map(name).join(', '), mod: `${mod > 0 ? '+' : ''}${mod}` };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${mod ? t(p['airBurst'] ? 'game.describe.wpHitAirBurst' : p['ch'] ? 'game.describe.wpHitCh' : 'game.describe.wpHitTem', hit) : t('game.describe.wpHit', hit)}` });
        break;
      }
      case 'sk2.ordnance.noLos':
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: (() => {
            const noLos = { weapon: name(p['weapon'] as string), target: `${hexLabel(p['target'] as string)}${p['ammo'] ? ` (${p['ammo']})` : ''}`, blockedBy: p['blockedBy'] as string };
            return p['noAmmo'] ? t('game.describe.noLosNoAmmo', noLos) : p['dr'] ? t('game.describe.noLosFiredDr', { ...noLos, dr: drText(p['dr'] as number[]) }) : t('game.describe.noLosFired', noLos);
          })(),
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
        const gunRof = { weapon: name(p['weapon'] as string), colored: p['colored'] as number, rof: p['rof'] as number };
        const rofText = kept
          ? t('game.describe.gunRofKept', gunRof)
          : why === 'exceeded'
            ? t('game.describe.gunRofLostExceeded', gunRof)
            : !why
              ? t('game.describe.gunRofLost', gunRof)
              : noResidual
                ? t(why === 'intensive' ? 'game.describe.gunRofLostNoResidualIntensive' : 'game.describe.gunRofLostNoResidualMalfunction', { ...gunRof, why: gunRofLossText(why) })
                : t('game.describe.gunRofLostWhy', { ...gunRof, why: gunRofLossText(why) });
        out.push({ seq: e.seq, kind: 'fire', text: `  ${rofText}` });
        break;
      }
      case 'sk2.acquired': {
        const units = (p['units'] as string[] | undefined) ?? [];
        const acquired = { weapon: name(p['weapon'] as string), hex: hexLabel(p['hex'] as string), units: units.map(name).join(', '), level: p['level'] as number };
        const flipped = p['level'] === 2;
        const key = p['type'] === 'ATT' || units.length === 0 ? (flipped ? 'game.describe.acquiredHexFlipped' : 'game.describe.acquiredHex') : flipped ? 'game.describe.acquiredUnitsFlipped' : 'game.describe.acquiredUnits';
        out.push({ seq: e.seq, kind: 'fire', text: `  ◎ ${t(key, acquired)}` });
        break;
      }
      case 'sk2.acq.kept': {
        // The acquired stack scattered; the firer chose where the counter stays (SK4 6.10).
        const units = (p['units'] as string[] | undefined) ?? [];
        const kept = { weapon: name(p['weapon'] as string), hex: hexLabel(p['hex'] as string) };
        out.push({ seq: e.seq, kind: 'info', text: `◎ ${units.length ? t('game.describe.acquiredKeptUnits', { ...kept, units: units.map(name).join(', ') }) : t('game.describe.acquiredKept', kept)}` });
        break;
      }
      case 'sk2.gun.malf':
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${t(p['removed'] ? 'game.describe.gunRemoved' : 'game.describe.gunMalfunctions', { gun: name(p['gun'] as string), dr: dr2(p['dr'], 'To Hit') })}` });
        break;
      case 'sk3.toKill': {
        const dr = p['dr'] as [number, number] | null;
        const r = p['result'] as string;
        const text = p['tk'] === null
          ? t('game.describe.toKillNoNumber', { weapon: name(p['weapon'] as string), target: name(p['target'] as string), location: p['location'] as string, facing: p['facing'] as string, ammo: p['ammo'] as string })
          : p['ammo'] === 'MOL'
            ? (() => {
                // Full ASL: the MOL's To Kill DR is the attack's IFT DR (ASLRB A22.612): < Final TK# a burning wreck, = eliminated.
                const total = dr![0] + dr![1];
                const mol = { target: name(p['target'] as string), location: p['location'] as string, facing: p['facing'] as string, thrower: name(p['weapon'] as string), tk: p['finalTk'] as number, notes: noteLabels(p['explain']).join(', '), dr: drText(dr!) };
                return `  ${t(r === 'kill' ? (total === p['finalTk'] ? 'game.describe.molToKillEliminated' : 'game.describe.molToKillBurning') : 'game.describe.molToKillNoEffect', mol)}`;
              })()
          : p['ammo'] === 'FT'
            ? (() => {
                // Full ASL: the hull or turret and its facing from the TK DR (C3.9, D3.2), DRM to the DR (C7.344); the Starter
                // Kit's HE & Flame table is always hull, side, no DRM (SK4 4.2).
                const drm = (p['drm'] as number | undefined) ?? 0;
                const aspect = p['location'] !== 'hull' || p['facing'] !== 'side';
                const result = r === 'kill' ? (dr![0] + dr![1] + drm === p['finalTk'] ? t('game.describe.toKillEliminatedFinalTk') : t('game.describe.toKillBurns')) : r === 'shock' ? t('game.describe.toKillShock') : r === 'dud' ? t('game.describe.toKillDud') : t('game.describe.noEffect');
                const ft = {
                  target: name(p['target'] as string),
                  location: p['location'] as string,
                  facing: p['facing'] as string,
                  tk: p['finalTk'] as number,
                  notes: noteLabels(p['explain']).join(', '),
                  dr: drText(dr!),
                  drm: `${drm > 0 ? '+' : ''}${drm}`,
                  final: dr![0] + dr![1] + drm,
                  drmNotes: drm ? noteLabels(p['drmExplain']).join(', ') : '',
                  result,
                };
                return t(drm ? (aspect ? 'game.describe.ftToKillAspectDrm' : 'game.describe.ftToKillDrm') : aspect ? 'game.describe.ftToKillAspect' : 'game.describe.ftToKill', ft);
              })()
          : t(p['ch'] ? 'game.describe.toKillCh' : 'game.describe.toKill', {
              target: name(p['target'] as string),
              location: p['location'] as string,
              facing: p['facing'] as string,
              af: p['af'] as number,
              ammo: p['ammo'] as string,
              tk: p['modifiedTk'] as number,
              final: p['finalTk'] as number,
              dr: drText(dr!),
              result:
                r === 'kill' ? t('game.describe.toKillDestroyed') : r === 'immobilized' ? t('game.describe.toKillImmobilized') : r === 'shock' ? t('game.describe.toKillShock') : r === 'stun' ? (p['stunned'] === 'STUN' ? t('game.describe.toKillStunRecall') : t('game.describe.toKillStun')) : r === 'possibleShock' ? t(p['shocked'] ? 'game.describe.toKillPossibleShocked' : 'game.describe.toKillPossibleHolds') : r === 'dud' ? t('game.describe.toKillDud') : t('game.describe.noEffect'),
            });
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'sk3.vehicle.wrecked':
        out.push({ seq: e.seq, kind: 'fire', text: t('game.describe.vehicleWrecked', { vehicle: name(p['vehicle'] as string), by: p['by'] as string }) });
        break;
      case 'sk3.paatc': {
        const dr = p['dr'] as [number, number];
        const reason = p['reason'] as string;
        const paatc = {
          unit: name(p['unit'] as string),
          vehicle: name(p['vehicle'] as string),
          reason: reason === 'advance' ? t('game.describe.paatcAdvance') : reason === 'dc' ? t('game.describe.paatcDc') : t('game.describe.paatcReaction'),
          morale: p['morale'] as number,
          dr: `${drText(dr)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`,
        };
        out.push({ seq: e.seq, kind: 'check', text: t(p['passed'] ? 'game.describe.paatcPasses' : 'game.describe.paatcFails', paatc), detail: noteLabels(p['explain']).join(', ') });
        break;
      }
      case 'sk3.cc.vsVehicle': {
        const dr = p['dr'] as [number, number];
        const r = p['result'] as string;
        const who = (p['attackers'] as string[]).map(name).join(' + ');
        const cc = {
          attackers: who,
          vehicle: name(p['vehicle'] as string),
          ccv: p['ccv'] as number,
          dr: `${drText(dr)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`,
          third: p['third'] as number,
          result: r === 'eliminated' ? t('game.describe.ccVehicleDestroyed') : r === 'immobilized' ? t('game.describe.ccVehicleImmobilized') : r === 'casualtyReduction' ? t('game.describe.ccVehicleCasualty') : t('game.describe.noEffect'),
        };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: p['third'] !== undefined ? t(p['reaction'] ? 'game.describe.ccVehicleReactionThird' : 'game.describe.ccVehicleThird', cc) : t(p['reaction'] ? 'game.describe.ccVehicleReaction' : 'game.describe.ccVehicle', cc),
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
          ...w.map((u) => t(forced.includes(u) ? 'game.describe.ccWithdrawForced' : 'game.describe.ccWithdrawAttempt', { unit: name(u) })),
          ...solo.map((u) => t('game.describe.ccAttacksAlone', { unit: name(u) })),
          ...(dropped.length ? [t('game.describe.ccDropped', { units: dropped.map(name).join(', ') })] : []),
        ];
        out.push({ seq: e.seq, kind: 'cc', text: t('game.describe.ccAnnounces', { location: ccLoc(p['hex'] as string), side: sideNameOf(env, p['side'] as string), parts: parts.join('; ') }) });
        break;
      }
      case 'asl.cc.infiltration': {
        const units = (p['units'] as string[]).map(name).join(', ');
        out.push({ seq: e.seq, kind: 'cc', text: t('game.describe.ccInfiltration', { dr: p['dr'] as number, hex: hexLabel(p['hex'] as string), side: sideNameOf(env, p['side'] as string), units }) });
        break;
      }
      case 'asl.cc.withdrew': {
        const units = (p['units'] as string[]).map(name).join(', ');
        const why = { announced: t('game.describe.ccWithdrawalAnnounced'), broken: t('game.describe.ccWithdrawalBroken'), infiltration: t('game.describe.ccWithdrawalInfiltration'), ambush: t('game.describe.ccWithdrawalAmbush'), street: t('game.describe.ccWithdrawalStreet') }[p['reason'] as string] ?? t('game.describe.ccWithdrawal');
        const to = hexLabel(p['to'] as string);
        const dropped = (p['dropped'] as string[] | undefined) ?? [];
        const text =
          p['outcome'] === 'hidden'
            ? (p['revealed'] as string[] | undefined)?.length
              ? t('game.describe.ccWithdrewHiddenRevealed', { units, to, revealed: (p['revealed'] as string[]).map(name).join(', ') })
              : t('game.describe.ccWithdrewHidden', { units, to })
            : p['outcome'] === 'mines'
              ? t('game.describe.ccWithdrewMines', { units, to })
              : t(p['reason'] === 'street' ? 'game.describe.ccReturned' : 'game.describe.ccWithdrew', { units, to, why });
        out.push({ seq: e.seq, kind: 'cc', text: dropped.length ? t('game.describe.ccLeftBehind', { text, units: dropped.map(name).join(', ') }) : text });
        break;
      }
      case 'asl.cc.failureToRout': {
        out.push({ seq: e.seq, kind: 'cc', text: t('game.describe.ccFailureToRout', { units: (p['units'] as string[]).map(name).join(', '), hex: hexLabel(p['hex'] as string) }) });
        break;
      }
      case 'asl.cc.swLoss': {
        if (!p['lost'] && p['dr'] === undefined) break;
        out.push({ seq: e.seq, kind: 'cc', text: t(p['lost'] ? 'game.describe.ccSwLost' : 'game.describe.ccSwSurvives', { sw: name(p['sw'] as string), unit: name(p['unit'] as string), colored: p['colored'] as number, dr: p['dr'] as number, kill: p['kill'] as number }) });
        break;
      }
      case 'asl.street.reaction': {
        out.push({ seq: e.seq, kind: 'cc', text: t(p['stays'] ? 'game.describe.streetFightStays' : 'game.describe.streetFightBack', { unit: name(p['unit'] as string), vehicle: name(p['vehicle'] as string), road: hexLabel(p['road'] as string), from: hexLabel(p['from'] as string) }) });
        break;
      }
      case 'sk3.dcPlacement': {
        const dr = p['dr'] as [number, number];
        const r = p['result'] as string;
        const dc = {
          vehicle: name(p['vehicle'] as string),
          dr: `${drText(dr)}${(p['drm'] as number) ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`,
          final: p['final'] as number,
          result: r === 'armor' ? (p['aerialAf'] !== undefined ? t('game.describe.dcPlacementAerial', { af: p['aerialAf'] as number }) : t('game.describe.dcPlacementArmor')) : r === 'crew' ? t('game.describe.dcPlacementCrew') : t('game.describe.dcPlacementArea'),
        };
        out.push({ seq: e.seq, kind: 'fire', text: t(p['thrown'] ? 'game.describe.dcPlacementThrown' : 'game.describe.dcPlacement', dc), detail: noteLabels(p['explain']).join(', ') });
        break;
      }
      case 'sk3.vehicle.status': {
        const st = p['status'] as string;
        const params = { vehicle: name(p['vehicle'] as string), by: String(p['by']) };
        out.push({ seq: e.seq, kind: 'fire', text: st === 'immobilized' ? t('game.describe.vehicleStatusImmobilized', params) : st === 'shock' ? t('game.describe.vehicleStatusShocked', params) : st === 'stun' ? t('game.describe.vehicleStatusStunned', params) : st === 'STUN' ? t('game.describe.vehicleStatusStun', params) : st === 'bu' ? t('game.describe.vehicleStatusBu', params) : t('game.describe.vehicleStatusOther', { ...params, status: st }) });
        break;
      }
      case 'sk3.vehicle.check': {
        const dr = p['dr'] as [number, number];
        const morale = `${p['morale']}${p['mod'] ? `, ${(p['mod'] as number) > 0 ? '+' : ''}${p['mod']}` : ''}`;
        out.push({ seq: e.seq, kind: 'check', text: t(p['passed'] ? 'game.describe.vehicleCheckPasses' : 'game.describe.vehicleCheckFails', { vehicle: name(p['vehicle'] as string), check: String(p['kind']), morale, dr: drText(dr) }) });
        break;
      }
      case 'sk3.collateral': {
        const dr = p['dr'] as [number, number];
        const res = p['result'] as IftResult;
        // The IFT result keeps its chart form ("1MC", "K/2", "1KIA").
        const result = res.kind === 'none' ? t('game.describe.noEffect') : res.kind === 'MC' ? `${res.n}MC` : res.kind === 'K' ? `K/${res.n}` : res.kind === 'KIA' ? `${res.n ?? ''}KIA` : res.kind;
        out.push({ seq: e.seq, kind: 'fire', text: t('game.describe.collateralAttack', { target: name(p['target'] as string), column: String(p['column']), dr: drText(dr), drm: String(p['drm']), result }) });
        break;
      }
      case 'sk3.areaHit': {
        const eff = p['effect'] as string;
        if (p['spared']) {
          out.push({ seq: e.seq, kind: 'fire', text: t('game.describe.areaHitSpared', { vehicle: name(p['vehicle'] as string), location: String(p['location']), reason: p['spared'] as string }) });
          break;
        }
        const params = { vehicle: name(p['vehicle'] as string), location: String(p['location']) };
        out.push({ seq: e.seq, kind: 'fire', text: eff === 'kill' ? t('game.describe.areaHitKill', params) : eff === 'shock' ? t('game.describe.areaHitShock', params) : eff === 'immobilized' ? t('game.describe.areaHitImmobilized', params) : t('game.describe.areaHitNone', params) });
        break;
      }
      case 'asl.hd.hullHit':
        out.push({ seq: e.seq, kind: 'fire', text: `  ${t(p['kind'] === 'trench' ? 'game.describe.hdHullHitTrench' : 'game.describe.hdHullHitRoadblock', { target: name(p['target'] as string) })}` });
        break;
      case 'asl.hd.chosen':
        if (p['choice']) out.push({ seq: e.seq, kind: 'info', text: t(p['choice'] === 'tem' ? 'game.describe.hdChosenTem' : 'game.describe.hdChosenHullDown', { vehicle: name(p['vehicle'] as string) }) });
        break;
      case 'asl.manhandle.ti':
        out.push({ seq: e.seq, kind: 'move', text: `  ${t('game.describe.manhandleTi', { units: (p['units'] as string[]).map(name).join(', ') })}` });
        break;
      case 'sk3.vehicle.recuperation': {
        const r = p['result'] as string;
        const params = { vehicle: name(p['vehicle'] as string), dr: String(p['dr']) };
        const text =
          p['from'] === 'uk'
            ? t(r === 'recovered' ? 'game.describe.vehicleRecuperationUkRecovers' : r === 'uk' ? 'game.describe.vehicleRecuperationUkUk' : 'game.describe.vehicleRecuperationUkWreck', params)
            : t(r === 'recovered' ? 'game.describe.vehicleRecuperationShockRecovers' : r === 'uk' ? 'game.describe.vehicleRecuperationShockUk' : 'game.describe.vehicleRecuperationShockWreck', params);
        out.push({ seq: e.seq, kind: 'check', text });
        break;
      }
      case 'sk3.vehicle.smoke': {
        const dr = p['dr'] as [number, number];
        const params = { vehicle: name(p['vehicle'] as string), dispenser: `${p['kind']}${p['n']}`, dr: `${drText(dr)}${(p['drm'] as number) ? ` +${p['drm']}` : ''}` };
        out.push({ seq: e.seq, kind: 'move', text: p['placed'] ? t('game.describe.vehicleSmokePlaced', { ...params, hex: hexLabel(p['hex'] as string) }) : t('game.describe.vehicleSmokeNone', params) });
        break;
      }
      case 'sk3.vehicle.motionAttempt':
        out.push({ seq: e.seq, kind: 'move', text: t(p['success'] ? 'game.describe.vehicleMotionAttemptSucceeds' : 'game.describe.vehicleMotionAttemptFails', { vehicle: name(p['vehicle'] as string), dr: String(p['dr']), mp: String(p['mp']) }) });
        break;
      case 'sk3.vehicle.move': {
        const v = name(p['vehicle'] as string);
        const kind = p['kind'] as string;
        const mp = String(p['mp']);
        const text =
          kind === 'begin' ? t('game.describe.vehicleMoveBegin', { vehicle: v }) :
          kind === 'start' ? (p['mp'] === 0 ? t('game.describe.vehicleMoveOnInMotion', { vehicle: v }) : t('game.describe.vehicleMoveStart', { vehicle: v, mp })) :
          kind === 'restart' ? t('game.describe.vehicleMoveRestart', { vehicle: v }) :
          kind === 'stop' ? ((p['mp'] as number) > 0 ? t('game.describe.vehicleMoveStopMp', { vehicle: v }) : t('game.describe.vehicleMoveStop', { vehicle: v })) :
          kind === 'delay' ? t('game.describe.vehicleMoveDelay', { vehicle: v, mp }) :
          kind === 'turn' ? t('game.describe.vehicleMoveTurn', { vehicle: v, count: p['spines'] as number, mp }) :
          kind === 'turret' ? t('game.describe.vehicleMoveTurret', { vehicle: v }) :
          kind === 'motion' ? t('game.describe.vehicleMoveEndInMotion', { vehicle: v }) : t('game.describe.vehicleMoveEnd', { vehicle: v });
        out.push({ seq: e.seq, kind: 'move', text });
        break;
      }
      case 'sk3.vehicle.motionTurn': {
        const v = name(p['vehicle'] as string);
        const n = p['spines'] as number;
        out.push({ seq: e.seq, kind: 'move', text: p['kind'] === 'hull' ? t('game.describe.vehicleMotionTurnHull', { vehicle: v, count: n }) : t('game.describe.vehicleMotionTurnTurret', { vehicle: v }) });
        break;
      }
      case 'sk3.vehicle.reliability': {
        const dr = p['dr'] as [number, number];
        const r = p['result'] as string;
        const params = { vehicle: name(p['vehicle'] as string), dr: drText(dr) };
        out.push({ seq: e.seq, kind: 'move', text: r === 'ok' ? t('game.describe.vehicleReliabilityRuns', params) : r === 'stall' ? t('game.describe.vehicleReliabilityStalls', { ...params, wasted: String(p['wasted']) }) : t('game.describe.vehicleReliabilityBreaksDown', params) });
        break;
      }
      case 'asl.mol.check': {
        const notes = (p['notes'] as string[]).join(', ');
        const params = { unit: name(p['unit'] as string), roll: `${p['dr']}${p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']} = ${p['final']}` : ''}` };
        const kindle = p['use'] === 'kindle';
        const afv = p['use'] === 'afv';
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: !p['passed']
            ? (kindle ? t('game.describe.molCheckKindlingNone', params) : p['noAttack'] ? t('game.describe.molCheckNoAttack', params) : afv ? t('game.describe.molCheckAfvNone', params) : t('game.describe.molCheckNone', params))
            : kindle ? t('game.describe.molCheckKindling', params) : afv ? t('game.describe.molCheckAfv', params) : t('game.describe.molCheckFp', params),
          ...(notes ? { detail: notes } : {}),
        });
        break;
      }
      case 'asl.dc.throw': {
        const v = p['vehicle'] as string | undefined;
        // The DRM in numbers, the AFPh's included (ASLRB A23.6).
        const params = { thrower: name(p['thrower'] as string), hex: hexLabel(p['target'] as string), mode: fireModeName(p['mode'] as string), x: String(p['x']), drm: `+2${p['afph'] ? ' +1 (AFPh)' : ''}` };
        const own = p['throwerAttack'] ? { from: hexLabel(p['from'] as string), ownDrm: `+3${p['afph'] ? ' +1' : ''}` } : null;
        const reason = String(p['throwerSpared'] ?? '');
        const text = v
          ? own ? t('game.describe.dcThrowVehicle', { ...params, vehicle: name(v), ...own }) : t('game.describe.dcThrowVehicleSpared', { ...params, vehicle: name(v), reason })
          : own ? t('game.describe.dcThrow', { ...params, ...own }) : t('game.describe.dcThrowSpared', { ...params, reason });
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'asl.dc.malfunction': {
        const params = { dr: drText(p['dr'] as [number, number]), x: String(p['x']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${t(p['on'] === 'toKill' ? 'game.describe.dcMalfunctionToKill' : 'game.describe.dcMalfunction', params)}` });
        break;
      }
      case 'asl.dc.set': {
        const params = { setter: name(p['setter'] as string), loc: locText(p['loc'] as string), mf: String(p['mf']) };
        out.push({ seq: e.seq, kind: 'move', text: p['leader'] ? t('game.describe.dcSetAssisted', { ...params, leader: name(p['leader'] as string) }) : t('game.describe.dcSet', params) });
        break;
      }
      case 'asl.dc.setDr': {
        const who = name(p['setter'] as string);
        if (p['why']) {
          out.push({ seq: e.seq, kind: 'move', text: `  ${t('game.describe.dcSetDrWhy', { unit: who, why: String(p['why']) })}` });
          break;
        }
        if (p['dr'] === undefined) {
          out.push({ seq: e.seq, kind: 'move', text: `  ${p['set'] ? t('game.describe.dcSetDrUnrolledSet') : t('game.describe.dcSetDrUnrolledNotSet')}` });
          break;
        }
        const params = { dr: String(p['dr']), us: String(p['us']) };
        const lead = p['drm'] ? { ...params, drm: `${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}`, leader: name(p['leader'] as string) } : null;
        const text = lead ? t(p['set'] ? 'game.describe.dcSetDrLeaderSet' : 'game.describe.dcSetDrLeaderNotSet', lead) : t(p['set'] ? 'game.describe.dcSetDrSet' : 'game.describe.dcSetDrNotSet', params);
        out.push({ seq: e.seq, kind: 'move', text: `  ${text}` });
        break;
      }
      case 'asl.dc.setPlaced': {
        const recs = (p['records'] as { dc: string; loc: string; detonator?: string; hidden: boolean }[]) ?? [];
        for (const r of recs) {
          const loc = locText(r.loc);
          const text = r.detonator
            ? t(!p['ssr'] ? 'game.describe.dcSetPlacedDetonator' : r.hidden ? 'game.describe.dcSetPlacedHiddenDetonator' : 'game.describe.dcSetPlacedSsrDetonator', { loc, detonator: name(r.detonator) })
            : t(!p['ssr'] ? 'game.describe.dcSetPlaced' : r.hidden ? 'game.describe.dcSetPlacedHidden' : 'game.describe.dcSetPlacedSsr', { loc });
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${text}` });
        }
        break;
      }
      case 'asl.dc.setRemoved':
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t('game.describe.dcSetRemoved', { loc: locText(p['loc'] as string), reason: String(p['reason'] ?? '') })}` });
        break;
      case 'asl.dc.setRevealed': {
        const r = p['record'] as { loc: string } | null;
        if (r) out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t(p['reason'] === 'search' ? 'game.describe.dcSetRevealedSearch' : 'game.describe.dcSetRevealedDetonation', { loc: locText(r.loc) })}` });
        break;
      }
      case 'asl.dc.detonate': {
        const det = p['detonator'] as string | undefined;
        const who = det ? `${name(det)}${p['from'] ? ` (${locText(p['from'] as string)})` : ''}` : t('game.describe.dcDetonateItsDetonator');
        const drm = p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : '';
        const params = { who, loc: locText(p['loc'] as string), mode: fireModeName(p['mode'] as string), dr: `${drText(p['dr'] as [number, number])}${drm}` };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: p['morale'] !== undefined
            ? t(p['passed'] ? 'game.describe.dcDetonateVsPassed' : 'game.describe.dcDetonateVsFailed', { ...params, morale: String(p['morale']) })
            : t(p['passed'] ? 'game.describe.dcDetonatePassed' : 'game.describe.dcDetonateFailed', params),
        });
        break;
      }
      case 'asl.dc.setMalfunction': {
        const n = p['enemies'] as number;
        const params = { dr: drText(p['dr'] as [number, number]), x: String(p['x']) };
        out.push({ seq: e.seq, kind: 'fire', text: `  ${n ? t('game.describe.dcSetMalfunctionEnemies', { ...params, count: n }) : t('game.describe.dcSetMalfunction', params)}` });
        break;
      }
      case 'asl.dc.setDestruction':
        out.push({ seq: e.seq, kind: 'fire', text: `  ${p['destroyed'] ? t('game.describe.dcSetDestroyed', { loc: locText(p['loc'] as string), dr: String(p['dr']), column: String(p['column']), result: String(p['result']) }) : t('game.describe.dcSetSurvives', { loc: locText(p['loc'] as string), dr: String(p['dr']), column: String(p['column']) })}` });
        break;
      case 'asl.dc.detonator': {
        const d = p['detonator'] as string | null;
        const c = p['choose'] as string[] | undefined;
        const text = `  ${c
          ? t('game.describe.dcDetonatorChoose', { units: c.map((h) => name(h)).join(' or ') })
          : d
            ? t('game.describe.dcDetonatorRecorded', { unit: name(d) })
            : t('game.describe.dcDetonatorNone')}`;
        out.push({ seq: e.seq, kind: 'info', text });
        break;
      }
      case 'asl.mol.noIft':
        molNoIft.set(p['target'] as string, p['vehicle'] as string);
        break;
      case 'asl.mol.tkNegated':
        out.push({ seq: e.seq, kind: 'fire', text: `  ${t('game.describe.molTkNegated', { thrower: name(p['thrower'] as string) })}` });
        break;
      case 'asl.mol.coloured': {
        const f = p['flame'] as { loc: string; white: number; drm: number; explain: string[]; placed: boolean } | null;
        const what = p['colored'] === 6 ? t(p['breaks'] ? 'game.describe.molColouredVoidedBreaks' : 'game.describe.molColouredVoidedBerserk', { thrower: name(p['thrower'] as string) }) : t('game.describe.molColouredAlight');
        const params = { colored: String(p['colored']), what };
        let text: string;
        if (!f) text = t('game.describe.molColoured', params);
        else if (f.placed) text = t('game.describe.molColouredFlame', { ...params, loc: locText(f.loc) });
        else {
          const white = `${f.white}${f.drm ? ` ${f.drm} = ${f.white + f.drm}` : ''}`;
          text = f.explain.length ? t('game.describe.molColouredNoFlameWhy', { ...params, loc: locText(f.loc), white, why: f.explain.join(', ') }) : t('game.describe.molColouredNoFlame', { ...params, loc: locText(f.loc), white });
        }
        out.push({ seq: e.seq, kind: 'fire', text: `  ${text}` });
        break;
      }
      case 'sk3.pf.check': {
        const r = p['result'] as string;
        const notes = (p['notes'] as string[]).join(', ');
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: t(r === 'pf' ? 'game.describe.pfCheckFires' : r === 'none' ? 'game.describe.pfCheckNone' : r === 'pinned' ? 'game.describe.pfCheckPinned' : 'game.describe.pfCheckBroken', {
            unit: name(p['unit'] as string),
            roll: `${p['dr']}${p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']} = ${p['final']}` : ''}`,
          }),
          ...(notes ? { detail: notes } : {}),
        });
        break;
      }
      case 'ssr.radioless': {
        const dr = p['dr'] as [number, number];
        const params = { vehicle: name(p['vehicle'] as string), dr: drText(dr), need: String(p['need']) };
        out.push({ seq: e.seq, kind: 'move', text: p['rule'] ? t(p['ok'] ? 'game.describe.radiolessRuleMayLeave' : 'game.describe.radiolessRuleMayNotLeave', { ...params, rule: String(p['rule']) }) : t(p['ok'] ? 'game.describe.radiolessMayLeave' : 'game.describe.radiolessMayNotLeave', params) });
        break;
      }
      case 'ssr.immobilization.dr': {
        const dr = p['dr'] as [number, number];
        const params = { vehicle: name(p['vehicle'] as string), hex: hexLabel(p['hex'] as string), dr: drText(dr), atLeast: String(p['atLeast']) };
        out.push({ seq: e.seq, kind: 'move', text: p['rule'] ? t(p['immobilized'] ? 'game.describe.immobilizationRuleImmobilized' : 'game.describe.immobilizationRuleCarriesOn', { ...params, rule: String(p['rule']) }) : t(p['immobilized'] ? 'game.describe.immobilizationImmobilized' : 'game.describe.immobilizationCarriesOn', params) });
        break;
      }
      case 'ssr.sniper.attack': {
        const params = { hex: hexLabel(p['hex'] as string), dr: String(p['dr']) };
        const hit = p['target'] ? { ...params, target: name(p['target'] as string), effect: String(p['effect']) } : null;
        const text = p['rule']
          ? hit ? t('game.describe.ssrSniperRuleHit', { ...hit, rule: String(p['rule']) }) : t('game.describe.ssrSniperRuleNoEffect', { ...params, rule: String(p['rule']) })
          : hit ? t('game.describe.ssrSniperHit', hit) : t('game.describe.ssrSniperNoEffect', params);
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'ssr.oba.contact': {
        const params = { label: String(p['label']), rule: String(p['rule']), observer: name(p['observer'] as string), hex: hexLabel(p['hex'] as string), dr: String(p['dr']), need: String(p['need']) };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: p['contact'] ? t('game.describe.obaContact', { ...params, left: String(p['left']) }) : t('game.describe.obaNoContact', params),
        });
        break;
      }
      case 'ssr.oba.noLos':
        out.push({ seq: e.seq, kind: 'fire', text: t('game.describe.obaNoLos', { label: String(p['label']), rule: String(p['rule']), observer: name(p['observer'] as string), hex: hexLabel(p['hex'] as string) }) });
        break;
      case 'ssr.oba.landed': {
        // The direction dr's directions, from 1 (north) clockwise, named as the hexsides are.
        const dirs = ['game.describe.hexsideN', 'game.describe.hexsideNe', 'game.describe.hexsideSe', 'game.describe.hexsideS', 'game.describe.hexsideSw', 'game.describe.hexsideNw'] as const;
        const dist = p['distance'] as number;
        const toward = dirs[(p['direction'] as number) - 1];
        const params = { label: String(p['label']), rule: String(p['rule']), dr: `${p['dr']} ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`, target: hexLabel(p['target'] as string) };
        const scatter = { ...params, count: dist, toward: toward ? t(toward) : '' };
        const turned = p['direction'] ? { directionDr: String(p['direction']) } : null;
        const text =
          dist === 0
            ? turned ? t('game.describe.obaLandedOnTargetDirection', { ...params, ...turned }) : t('game.describe.obaLandedOnTarget', params)
            : p['landing']
              ? turned ? t('game.describe.obaLandedScatterDirection', { ...scatter, ...turned, landing: hexLabel(p['landing'] as string) }) : t('game.describe.obaLandedScatter', { ...scatter, landing: hexLabel(p['landing'] as string) })
              : turned ? t('game.describe.obaLandedOffMapDirection', { ...scatter, ...turned }) : t('game.describe.obaLandedOffMap', scatter);
        out.push({ seq: e.seq, kind: 'fire', text });
        break;
      }
      case 'ssr.stuka.attack': {
        const dr = p['dr'] as [number, number];
        const afv = (p['afv'] as { vehicle: string; final: number; result: string; tk?: number; tkDr?: [number, number] }[]).map((v) =>
          v.tkDr ? t('game.describe.stukaAfvToKill', { vehicle: name(v.vehicle), final: v.final, dr: drText(v.tkDr), tk: String(v.tk), result: v.result }) : t('game.describe.stukaAfv', { vehicle: name(v.vehicle), final: v.final, result: v.result }),
        );
        const params = { hex: hexLabel(p['hex'] as string), dr: drText(dr) };
        const attack = p['rule'] ? t(p['infantry'] ? 'game.describe.stukaAttackRuleInfantry' : 'game.describe.stukaAttackRule', { ...params, rule: String(p['rule']) }) : t(p['infantry'] ? 'game.describe.stukaAttackInfantry' : 'game.describe.stukaAttack', params);
        // The AFV attacked follow the attack, one after the other.
        out.push({ seq: e.seq, kind: 'fire', text: `${attack}${afv.length ? ` · ${afv.join(' · ')}` : ''}` });
        break;
      }
      case 'ssr.secret-sw.revealed': {
        const reason = p['reason'];
        const params = { holder: p['holder'] ? name(p['holder'] as string) : t('game.describe.secretSwHolderUnknown'), weapon: name(p['weapon'] as string) };
        out.push({ seq: e.seq, kind: 'move', text: reason === 'fired' ? t('game.describe.secretSwFired', params) : reason === 'broken' ? t('game.describe.secretSwBroken', params) : reason === 'enemy' ? t('game.describe.secretSwFound', params) : reason === 'unpossessed' ? t('game.describe.secretSwUnpossessed', params) : t('game.describe.secretSwRevealed', params) });
        break;
      }
      case 'ssr.dig-in.hullHit':
        out.push({ seq: e.seq, kind: 'fire', text: `  ${p['rule'] ? t('game.describe.digInHullHitRule', { target: name(p['target'] as string), rule: String(p['rule']) }) : t('game.describe.digInHullHit', { target: name(p['target'] as string) })}` });
        break;
      case 'sk3.vehicle.bog': {
        const dr = p['dr'] as [number, number];
        out.push({ seq: e.seq, kind: 'move', text: t(p['bogged'] ? 'game.describe.vehicleBogCheckBogged' : 'game.describe.vehicleBogCheckPasses', { vehicle: name(p['vehicle'] as string), hex: hexLabel(p['hex'] as string), dr: `${drText(dr)} ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}` }), detail: noteLabels(p['explain']).join(', ') });
        break;
      }
      case 'sk3.vehicle.unbog': {
        const r = p['result'] as string;
        const params = { vehicle: name(p['vehicle'] as string), colored: String(p['colored']), white: String(p['white']) };
        out.push({ seq: e.seq, kind: 'move', text: r === 'freed' ? t('game.describe.vehicleUnbogFreed', { ...params, mp: String(p['mp']) }) : r === 'mired' ? t('game.describe.vehicleUnbogMired', params) : t('game.describe.vehicleUnbogImmobilized', params) });
        break;
      }
      case 'sk3.vehicle.ce':
        out.push({ seq: e.seq, kind: 'move', text: t(p['ce'] ? 'game.describe.vehicleCeExposed' : 'game.describe.vehicleCeButtonsUp', { vehicle: name(p['vehicle'] as string) }) });
        break;
      case 'sk2.gun.ca': {
        const reason = p['reason'] as string;
        if (reason === 'setup') break;
        const params = { gun: name(p['gun'] as string), count: p['spines'] as number };
        out.push({ seq: e.seq, kind: 'info', text: `  ↻ ${reason === 'fire' ? t('game.describe.gunCaToFire', params) : reason === 'noAmmo' ? t('game.describe.gunCaNoAmmo', params) : reason === 'manhandle' ? t('game.describe.gunCaPushed', params) : t('game.describe.gunCaEndOfPhase', params)}` });
        break;
      }
      case 'sk3.vehicle.faced': {
        const hull = p['vca'] !== undefined;
        const turret = p['tca'] !== undefined;
        const parts = hull && turret ? t('game.describe.vehicleFacedHullAndTurret') : hull ? t('game.describe.vehicleFacedHull') : turret ? t('game.describe.vehicleFacedTurret') : '';
        out.push({ seq: e.seq, kind: 'info', text: `  ↻ ${t(p['noMove'] ? 'game.describe.vehicleFacedNoMove' : 'game.describe.vehicleFaced', { vehicle: name(p['vehicle'] as string), parts })}` });
        break;
      }
      case 'sk2.gun.captured':
        out.push({ seq: e.seq, kind: 'info', text: `  ⚑ ${t('game.describe.gunCaptured', { gun: name(p['gun'] as string), by: name(p['by'] as string) })}` });
        break;
      case 'sk2.gun.destroyed':
        out.push({ seq: e.seq, kind: 'info', text: `  ✖ ${t('game.describe.gunDestroyed', { gun: name(p['gun'] as string), reason: String(p['reason']) })}` });
        break;
      case 'sk2.gun.manhandle': {
        const ok = p['outcome'] as string;
        out.push({
          seq: e.seq,
          kind: 'move',
          // The DR is found by its roll's label, the engine's "Manhandle <gun>".
          text: t(ok === 'moved' ? 'game.describe.gunManhandleMoved' : ok === 'stopped' ? 'game.describe.gunManhandleStopped' : 'game.describe.gunManhandleNotMoved', {
            gun: name(p['gun'] as string),
            hex: hexLabel(p['to'] as string),
            dr: `${dr2(p['dr'], `Manhandle ${p['gun']}`)} ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`,
            m: String(p['m']),
          }),
          detail: noteLabels(p['explain']).join(', '),
        });
        break;
      }
      case 'sk1.exited':
        // Full ASL A26.23: a prisoner leaving with its Guard is the captor's Exit VP; at the end the prisoner rows count again.
        if (p['double']) out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${t('game.describe.exitedPrisonerDouble', { unit: name(p['unit'] as string), vp: String(p['vp']) })}` });
        else if (p['prisoner']) out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${t('game.describe.exitedPrisoner', { unit: name(p['unit'] as string), guard: name(p['guard'] as string), vp: String(p['vp']) })}` });
        else out.push({ seq: e.seq, kind: 'move', text: `  ⇥ ${(p['vp'] as number) > 0 ? t('game.describe.exitedVp', { unit: name(p['unit'] as string), vp: String(p['vp']) }) : t('game.describe.exited', { unit: name(p['unit'] as string) })}` });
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
        const params = { unit: asDef(p['unit'] as string, p['from'] as string | undefined), dr: `${drText(p['dr'] as number[])}${p['drm'] ? ` ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`, morale: String(p['morale']) };
        out.push({ seq: e.seq, kind: 'check', text: `  ${!p['passed'] ? t('game.describe.usmcDeployFailed', params) : halves ? t('game.describe.usmcDeployPassed', { ...params, halves: name(halves[0]!) }) : t('game.describe.usmcDeployPassedHalfSquads', params)}` });
        break;
      }
      case 'asl.deploy': {
        // Full ASL A1.31: the leader-directed NTC.
        const from = counters[p['from'] as string];
        const to = counters[p['to'] as string];
        const drm = p['drm'] as number;
        const params = { unit: asDef(p['unit'] as string, p['from'] as string), leader: name(p['leader'] as string), dr: `${drText(p['dr'] as number[])} ${drm >= 0 ? '+' : ''}${drm}`, morale: String(p['morale']) };
        // A counter the statics do not hold is named generically.
        const passed = { ...params, halves: to ? defLabel(to) : t('game.describe.deployHalfSquads') };
        const failed = { ...params, squad: from ? defLabel(from) : t('game.describe.deployTheSquad') };
        out.push({
          seq: e.seq,
          kind: 'check',
          text: `  ⇉ ${p['offboard'] ? (p['passed'] ? t('game.describe.deployOffboardPassed', passed) : t('game.describe.deployOffboardFailed', failed)) : p['passed'] ? t('game.describe.deployPassed', passed) : t('game.describe.deployFailed', failed)}`,
        });
        break;
      }
      // Full ASL movement options (ASLRB A4.134, A4.5, A4.63, A4.15–A4.152, A8.312).
      case 'asl.move.minimum':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.moveMinimum', { units: (p['units'] as string[]).map(name).join(', '), count: (p['units'] as string[]).length, hex: hexLabel(String(p['to'])), cost: String(p['cost']) })}` });
        break;
      case 'asl.move.doubleTime':
        out.push({ seq: e.seq, kind: 'info', text: `  » ${t('game.describe.moveDoubleTime', { units: (p['units'] as string[]).map(name).join(', ') })}` });
        break;
      case 'asl.move.dash':
        out.push({ seq: e.seq, kind: 'info', text: `  ⇢ ${t('game.describe.moveDash', { units: (p['units'] as string[]).map(name).join(', '), count: (p['units'] as string[]).length, from: hexLabel(String(p['from'])), road: hexLabel(String(p['road'])), to: hexLabel(String(p['to'])) })}` });
        break;
      case 'asl.ovr.ntc': {
        const rolls = p['rolls'] as { unit: string; dr: number[]; drm: number; morale: number; passed: boolean }[];
        for (const r of rolls) {
          const params = { unit: name(r.unit), dr: `${drText(r.dr)}${r.drm ? ` ${r.drm > 0 ? '+' : ''}${r.drm}` : ''}`, morale: r.morale };
          const text = p['by'] === 'leader' ? t(r.passed ? 'game.describe.ovrNtcLeaderPasses' : 'game.describe.ovrNtcLeaderFails', params) : t(r.passed ? 'game.describe.ovrNtcPasses' : 'game.describe.ovrNtcFails', params);
          out.push({ seq: e.seq, kind: 'check', text: `  ⚔ ${text}` });
        }
        break;
      }
      case 'asl.ovr.answer':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t(p['choice'] === 'stay' ? 'game.describe.ovrAnswerStays' : 'game.describe.ovrAnswerSlips', { smc: name(String(p['smc'])) })}` });
        break;
      case 'asl.ovr.slipped':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.ovrSlipped', { smc: name(String(p['smc'])), hex: hexLabel(String(p['to'])) })}` });
        break;
      case 'asl.tpbf.mandatory':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.tpbfMandatory', { hex: hexLabel(String(p['hex'])), units: [...(p['units'] as string[]), ...(p['sw'] as string[])].map(name).join(', ') })}` });
        break;
      case 'asl.ovr.cc': {
        const goOn = p['goOn'] as string[];
        const params = { hex: hexLabel(String(p['loc'])), smc: name(String(p['smc'])) };
        const text =
          p['outcome'] === 'eliminated'
            ? goOn.length ? t('game.describe.ovrCcEliminatedGoOn', { ...params, units: goOn.map(name).join(', ') }) : t('game.describe.ovrCcEliminated', params)
            : p['outcome'] === 'melee' ? t('game.describe.ovrCcMelee', params) : t('game.describe.ovrCcSurvives', params);
        out.push({ seq: e.seq, kind: 'info', text: `  ${text}` });
        break;
      }
      case 'asl.recombined': {
        const to = counters[p['to'] as string];
        const from = counters[p['from'] as string];
        const params = { squad: to ? defLabel(to) : name(p['squad'] as string), leader: name(p['leader'] as string) };
        out.push({ seq: e.seq, kind: 'info', text: `  ⇇ ${from ? t('game.describe.recombined', { ...params, halves: defLabel(from) }) : t('game.describe.recombinedHalfSquads', params)}` });
        break;
      }
      case 'sk4.usmc.recombined':
        out.push({ seq: e.seq, kind: 'info', text: `  ⇇ ${t('game.describe.usmcRecombined', { squad: name(p['squad'] as string), leader: name(p['leader'] as string) })}` });
        break;
      case 'sk4.banzai.declared':
        if (p['vehicle']) {
          out.push({ seq: e.seq, kind: 'move', text: `  ! ${t('game.describe.banzaiDeclaredVehicle', { leader: name(p['leader'] as string), vehicle: name(p['vehicle'] as string), hex: hexLabel(p['target'] as string) })}` });
          break;
        }
        out.push({ seq: e.seq, kind: 'move', text: `  ! ${t('game.describe.banzaiDeclared', { leader: name(p['leader'] as string), units: (p['units'] as string[]).filter((u) => u !== p['leader']).map(name).join(', '), hex: hexLabel(p['target'] as string) })}` });
        break;
      case 'sk4.banzai.step':
        out.push({ seq: e.seq, kind: 'move', text: `  ➜ ${t('game.describe.banzaiStep', { unit: name(p['unit'] as string), from: hexLabel(p['from'] as string), to: hexLabel(p['to'] as string), cost: String(p['cost']), impulse: String(p['impulse']) })}` });
        break;
      case 'sk4.banzai.impulse':
        if ((p['mf'] as number) > 0) out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.banzaiImpulseOver', { impulse: String(p['impulse']), mf: String(p['mf']) })}` });
        else out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.banzaiImpulse', { impulse: String(p['impulse']), units: (p['units'] as string[]).map(name).join(', ') })}` });
        break;
      case 'sk4.banzai.out':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.banzaiOut', { unit: name(p['unit'] as string), why: String(p['why']) })}` });
        break;
      case 'sk4.banzai.tpbf':
        out.push({ seq: e.seq, kind: 'fire', text: `  ✹ ${t('game.describe.banzaiTpbf', { firers: (p['firers'] as string[]).map(name).join(', '), unit: name(p['unit'] as string), hex: hexLabel(p['hex'] as string) })}` });
        break;
      case 'sk4.banzai.ended':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.banzaiEnded')}` });
        break;
      case 'asl.sewer.state':
        break;
      case 'asl.humanWave.declared':
        out.push({ seq: e.seq, kind: 'move', text: `  ! ${t('game.describe.humanWaveDeclared', { leader: name(p['leader'] as string), units: (p['units'] as string[]).filter((u) => u !== p['leader']).map(name).join(', '), hexes: (p['hexes'] as string[]).map(hexLabel).join(', '), hex: hexLabel(p['target'] as string) })}` });
        break;
      case 'asl.humanWave.impulse':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWaveImpulse', { impulse: String(p['impulse']), units: (p['units'] as string[]).map(name).join(', ') })}` });
        break;
      case 'asl.humanWave.impulseEnded':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWaveImpulseOver', { impulse: String(p['impulse']), mf: String(p['mf']) })}` });
        break;
      case 'asl.humanWave.step': {
        const only = !!p['only'];
        const params = { unit: name(p['unit'] as string), to: hexLabel(p['to'] as string), impulse: String(p['impulse']) };
        let text: string;
        if (p['kind'] === 'wire') text = t(only ? 'game.describe.humanWaveStepWireOnly' : 'game.describe.humanWaveStepWire', params);
        else if (p['kind'] === 'above') text = t(only ? 'game.describe.humanWaveStepAboveOnly' : 'game.describe.humanWaveStepAbove', params);
        else if (p['kind'] === 'below') text = t(only ? 'game.describe.humanWaveStepBelowOnly' : 'game.describe.humanWaveStepBelow', params);
        else {
          const surge = { ...params, from: hexLabel(p['from'] as string), cost: String(p['cost']) };
          text = p['forced'] ? t(only ? 'game.describe.humanWaveStepSurgeOnlyForced' : 'game.describe.humanWaveStepSurgeForced', surge) : t(only ? 'game.describe.humanWaveStepSurgeOnly' : 'game.describe.humanWaveStepSurge', surge);
        }
        out.push({ seq: e.seq, kind: 'move', text: `  ➜ ${text}` });
        break;
      }
      case 'asl.humanWave.stays':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWaveStays', { unit: name(p['unit'] as string), why: String(p['why']) })}` });
        break;
      case 'asl.humanWave.out':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWaveOut', { unit: name(p['unit'] as string), why: String(p['why']) })}` });
        break;
      case 'asl.humanWave.minimumMove':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWaveMinimumMove', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.humanWave.ptcExempt':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWavePtcExempt', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.humanWave.ended':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.humanWaveEnded', { why: String(p['why']) })}` });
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
        out.push({ seq: e.seq, kind: 'info', text: `  ↓ ${t(p['broken'] ? 'game.describe.jaStepReducedBroken' : 'game.describe.jaStepReduced', { unit: asDef(p['unit'] as string, p['from'] as string), to: to ? defLabel(to) : String(p['to']) })}` });
        break;
      }
      case 'sk4.ja.leaderPtc':
        out.push({ seq: e.seq, kind: 'check', text: `  ${t('game.describe.jaLeaderPtc', { unit: name(p['unit'] as string) })}` });
        break;
      case 'sk4.ja.leaderWounded':
        out.push({ seq: e.seq, kind: 'info', text: `  ${p['outcome'] === 'eliminated' ? `✖ ${t('game.describe.jaLeaderDies', { unit: name(p['unit'] as string) })}` : `✚ ${t('game.describe.jaLeaderWounded', { unit: name(p['unit'] as string) })}`}` });
        break;
      case 'sk4.ja.handToHand':
        out.push({ seq: e.seq, kind: 'info', text: `  ⚔ ${t('game.describe.jaHandToHand', { hex: hexLabel(p['hex'] as string) })}` });
        break;
      case 'sk4.concealment.gained': {
        const gainedWhy = {
          setup: 'game.describe.concealedWhySetup',
          'setup-unseen': 'game.describe.concealedWhySetupUnseen',
          reinforcement: 'game.describe.concealedWhyReinforcement',
          endOfTurn: 'game.describe.concealedWhyEndOfTurn',
          hip: 'game.describe.concealedWhyHip',
          hipAct: 'game.describe.concealedWhyHipAct',
          comeOut: 'game.describe.concealedWhyComeOut',
        } as const satisfies Record<string, MessageKey>;
        // The enemy reads only of the "?" counter going down: the units under it are its secret (SK4 8.3.2).
        const seen = (p['units'] as string[]).filter((u) => !hiddenFrom(u));
        // Units still hidden (SK2 HIP) show no "?" either: the reader learns nothing of them, nor of their hex (ASLRB A12.3).
        if (!seen.length && !(p['units'] as string[]).some((u) => env.state.pieces[u] && env.query('piece.standIn', { piece: u, viewer }, null))) break;
        const hex = p['hex'] ? hexLabel(p['hex'] as string) : undefined;
        const whyKey = keyIn(gainedWhy, p['reason'] as string);
        let text: string;
        if (seen.length) {
          const concealed = { units: seen.map(name).join(', '), why: whyKey ? t(whyKey) : String(p['reason']) };
          text = hex ? t('game.describe.concealedIn', { ...concealed, hex }) : t('game.describe.concealed', concealed);
        } else {
          const side = sideNameOf(env, p['side'] as string);
          text = hex ? t('game.describe.concealmentCounterIn', { side, hex }) : t('game.describe.concealmentCounter', { side });
        }
        out.push({ seq: e.seq, kind: 'info', text: `  ? ${text}` });
        break;
      }
      case 'sk4.concealment.lost': {
        const lostWhy = {
          ccReaction: 'game.describe.concealLostWhyCcReaction',
          sniper: 'game.describe.concealLostWhySniper',
          detected: 'game.describe.concealLostWhyDetected',
          'setup-unseen': 'game.describe.concealLostWhySetupUnseen',
          endOfTurn: 'game.describe.concealLostWhyEndOfTurn',
          fire: 'game.describe.concealLostWhyFire',
          hit: 'game.describe.concealLostWhyHit',
          smoke: 'game.describe.concealLostWhySmoke',
          dc: 'game.describe.concealLostWhyDc',
          dcThrow: 'game.describe.concealLostWhyDcThrow',
          dcSet: 'game.describe.concealLostWhyDcSet',
          moved: 'game.describe.concealLostWhyMoved',
          open: 'game.describe.concealLostWhyOpen',
          entered: 'game.describe.concealLostWhyEntered',
          entering: 'game.describe.concealLostWhyEntering',
          ca: 'game.describe.concealLostWhyCa',
          transfer: 'game.describe.concealLostWhyTransfer',
          deploy: 'game.describe.concealLostWhyDeploy',
          recombine: 'game.describe.concealLostWhyRecombine',
          leadership: 'game.describe.concealLostWhyLeadership',
          broken: 'game.describe.concealLostWhyBroken',
          wounded: 'game.describe.concealLostWhyWounded',
          reduced: 'game.describe.concealLostWhyReduced',
          voluntary: 'game.describe.concealLostWhyVoluntary',
          cc: 'game.describe.concealLostWhyCc',
          melee: 'game.describe.concealLostWhyMelee',
          searched: 'game.describe.concealLostWhySearched',
          search: 'game.describe.concealLostWhySearch',
          mopUp: 'game.describe.concealLostWhyMopUp',
          berserk: 'game.describe.concealLostWhyBerserk',
          overstacked: 'game.describe.concealLostWhyOverstacked',
          captured: 'game.describe.concealLostWhyCaptured',
          ife: 'game.describe.concealLostWhyIfe',
          range0: 'game.describe.concealLostWhyRange0',
          opportunity: 'game.describe.concealLostWhyOpportunity',
          tc: 'game.describe.concealLostWhyTc',
          lltc: 'game.describe.concealLostWhyLltc',
          entrench: 'game.describe.concealLostWhyEntrench',
          kindle: 'game.describe.concealLostWhyKindle',
          pf: 'game.describe.concealLostWhyPf',
          mol: 'game.describe.concealLostWhyMol',
          clearance: 'game.describe.concealLostWhyClearance',
          sniperCheck: 'game.describe.concealLostWhySniperCheck',
          caseH: 'game.describe.concealLostWhyCaseH',
          motion: 'game.describe.concealLostWhyMotion',
          vehicleHit: 'game.describe.concealLostWhyVehicleHit',
          immobilized: 'game.describe.concealLostWhyImmobilized',
          smokeDispenser: 'game.describe.concealLostWhySmokeDispenser',
          wpNmc: 'game.describe.concealLostWhyWpNmc',
          wreck: 'game.describe.concealLostWhyWreck',
          pushed: 'game.describe.concealLostWhyPushed',
        } as const satisfies Record<string, MessageKey>;
        // A vehicle's "?" goes for MP spent in a Good Order enemy's LOS, at any range (the Concealment Table's vehicle row,
        // Case B; ASLRB A12.2): it has no Assault Movement.
        const units = p['units'] as string[];
        const vehicles = env.query('concealment.fullAsl', {}, false) && units.length > 0 && units.every((u) => env.state.pieces[u] && defOf(env, env.state.pieces[u]!).kind === 'vehicle');
        const whyKey = vehicles && p['reason'] === 'moved' ? 'game.describe.concealLostWhyVehicleMoved' : keyIn(lostWhy, p['reason'] as string);
        const lost = { units: units.map(name).join(', '), why: whyKey ? t(whyKey) : String(p['reason']) };
        out.push({ seq: e.seq, kind: 'info', text: `  ? ${p['hex'] ? t('game.describe.concealmentLostIn', { ...lost, hex: hexLabel(p['hex'] as string) }) : t('game.describe.concealmentLost', lost)}` });
        break;
      }
      case 'asl.cz.dummyRemoved': {
        // A Dummy removed (A12.11): a single "?" left alone goes as part of whatever made it lone, so only the cause is told.
        if (p['reason'] === 'lone') break;
        const dummyWhy = {
          searched: 'game.describe.dummyWhySearched',
          moppedUp: 'game.describe.dummyWhyMoppedUp',
          detected: 'game.describe.dummyWhyDetected',
          detection: 'game.describe.dummyWhyDetection',
          attacked: 'game.describe.dummyWhyAttacked',
          checks: 'game.describe.dummyWhyChecks',
          wp: 'game.describe.dummyWhyWp',
          bypass: 'game.describe.dummyWhyBypass',
          mines: 'game.describe.dummyWhyMines',
          open: 'game.describe.dummyWhyOpen',
          moved: 'game.describe.dummyWhyMoved',
          notEntered: 'game.describe.dummyWhyNotEntered',
          voluntary: 'game.describe.dummyWhyVoluntary',
          paatc: 'game.describe.dummyWhyPaatc',
          cc: 'game.describe.dummyWhyCc',
          vehicleMoved: 'game.describe.dummyWhyVehicleMoved',
          caseH: 'game.describe.dummyWhyCaseH',
          motion: 'game.describe.dummyWhyMotion',
          strip: 'game.describe.dummyWhyStrip',
          hit: 'game.describe.dummyWhyHit',
          hindrance: 'game.describe.dummyWhyHindrance',
          volBreak: 'game.describe.dummyWhyVolBreak',
        } as const satisfies Record<string, MessageKey>;
        const n = p['n'] as number | undefined;
        const whyKey = keyIn(dummyWhy, p['reason'] as string);
        const removed = { hex: hexLabel(p['loc'] as string), why: whyKey ? t(whyKey) : String(p['reason']) };
        const text = p['beneath']
          ? n === undefined ? t('game.describe.dummyRemovedBeneathThe', removed) : t('game.describe.dummyRemovedBeneath', { ...removed, n })
          : n ? t('game.describe.dummyRemovedCount', { ...removed, count: n }) : t('game.describe.dummyRemovedStack', removed);
        out.push({ seq: e.seq, kind: 'info', text: `  ? ${text}` });
        break;
      }
      case 'asl.ft.unseen': {
        const unseen = { ft: name(p['ft'] as string), hex: hexLabel(p['target'] as string) };
        out.push({
          seq: e.seq,
          kind: 'fire',
          text: p['kind'] === 'hidden' ? t('game.describe.ftUnseenHidden', unseen) : t('game.describe.ftUnseenCz', unseen),
        });
        break;
      }
      case 'asl.cz.noVehicle': {
        out.push({ seq: e.seq, kind: 'info', text: `  ? ${t('game.describe.czNoVehicle', { hex: hexLabel(p['loc'] as string) })}` });
        break;
      }
      case 'asl.cz.shown': {
        const shownWhy = {
          strip: 'game.describe.czShownWhyStrip',
          wa: 'game.describe.czShownWhyWa',
          mines: 'game.describe.czShownWhyMines',
          cc: 'game.describe.czShownWhyCc',
          forceOut: 'game.describe.czShownWhyForceOut',
          paatc: 'game.describe.czShownWhyPaatc',
          hindrance: 'game.describe.czShownWhyHindrance',
        } as const satisfies Record<string, MessageKey>;
        const whyKey = keyIn(shownWhy, p['reason'] as string);
        const why = p['reason'] ? (whyKey ? t(whyKey) : String(p['reason'])) : t('game.describe.czShownWhyDemanded');
        out.push({ seq: e.seq, kind: 'info', text: `  ? ${t('game.describe.czShownKeeps', { hex: hexLabel(p['loc'] as string), unit: dl(p['def'] as string), why })}` });
        break;
      }
      case 'asl.search': {
        const units = p['units'] as string[] | undefined;
        const who = units?.length ? units.map(name).join(', ') : t('game.describe.searchCzStack', { side: sideNameOf(env, p['side'] as string) });
        const drm = p['drm'] as number;
        const parts = (p['parts'] as string[] | undefined)?.length ? ` (${(p['parts'] as string[]).join(', ')})` : '';
        const n = p['leaveOut'] as number;
        const search = { who, hex: hexLabel(p['loc'] as string), dr: String(p['dr']), drm: `${drm > 0 ? '+' : ''}${drm}${parts}`, final: String(p['final']) };
        const text = n === 0 ? t('game.describe.searchEvery', search) : n >= (p['hexes'] as string[]).length ? t('game.describe.searchOwn', search) : t('game.describe.searchLeftOut', { ...search, count: n });
        out.push({ seq: e.seq, kind: 'move', text });
        break;
      }
      case 'asl.search.hexes': {
        const left = p['leftOut'] as string[];
        const searched = (p['searched'] as string[]).map(hexLabel).join(' ');
        out.push({ seq: e.seq, kind: 'move', text: `  ${left.length ? t('game.describe.searchHexesLeftOut', { searched, left: left.map(hexLabel).join(' ') }) : t('game.describe.searchHexes', { searched })}` });
        break;
      }
      case 'asl.search.found': {
        const bits: string[] = [];
        const d = p['dummies'] as number;
        if (d) bits.push(t('game.describe.dummiesRemoved', { n: d }));
        for (const u of p['hidden'] as { def: string; loc: string }[]) {
          const level = levelOfLoc(u.loc);
          bits.push(level ? t('game.describe.searchFoundHiddenLevel', { unit: dl(u.def), level }) : t('game.describe.searchFoundHidden', { unit: dl(u.def) }));
        }
        const seenUnits = p['units'] as { def: string; loc: string }[];
        if (seenUnits.length) {
          const units = seenUnits.map((u) => (levelOfLoc(u.loc) ? t('game.describe.searchFoundUnitLevel', { unit: dl(u.def), level: levelOfLoc(u.loc) }) : dl(u.def))).join(', ');
          bits.push(t('game.describe.searchFoundLose', { units, count: seenUnits.length }));
        }
        if (p['mines'] === 'presence') bits.push(t('game.describe.searchFoundMines'));
        if (p['mines'] === 'dummy') bits.push(t('game.describe.searchFoundDummyMines'));
        for (const k of p['forts'] as string[]) bits.push(t('game.describe.searchFoundFort', { fort: k }));
        for (const l of p['fortified'] as string[]) bits.push(levelOfLoc(l) ? t('game.describe.searchFoundFortifiedLevel', { level: levelOfLoc(l) }) : t('game.describe.searchFoundFortifiedGround'));
        for (const l of (p['setDc'] as string[] | undefined) ?? []) bits.push(levelOfLoc(l) ? t('game.describe.searchFoundSetDcLevel', { level: levelOfLoc(l) }) : t('game.describe.searchFoundSetDc'));
        const hex = hexLabel(p['hex'] as string);
        out.push({ seq: e.seq, kind: 'info', text: `  ${bits.length ? t('game.describe.searchFound', { hex, found: bits.join('; ') }) : t('game.describe.searchFoundNothing', { hex })}` });
        break;
      }
      case 'asl.search.casualty': {
        const drm = p['drm'] as number | undefined;
        const mopUp = p['by'] === 'mopUp';
        const result = p['hit'] ? t('game.describe.searchCasualtyReduction', { victims: (p['victims'] as string[]).map(name).join(', ') }) : t('game.describe.noEffect');
        const casualty = { side: sideNameOf(env, p['side'] as string), dr: String(p['dr']), result };
        const text =
          drm === undefined
            ? t(mopUp ? 'game.describe.mopUpCasualtyUndecided' : 'game.describe.searchCasualtyUndecided', casualty)
            : t(mopUp ? 'game.describe.mopUpCasualty' : 'game.describe.searchCasualty', { ...casualty, drm: `${drm > 0 ? '+' : ''}${drm}${(p['parts'] as string[] | undefined)?.length ? ` (${(p['parts'] as string[]).join(', ')})` : ''}`, final: String(p['final']) });
        out.push({ seq: e.seq, kind: 'fire', text: `  ☠ ${text}` });
        break;
      }
      case 'asl.mopUp': {
        const bh = buildingHexes(env, p['building'] as string);
        const label = bh.length > 1 ? `${hexLabel(bh[0]!)}–${hexLabel(bh[bh.length - 1]!)}` : hexLabel(bh[0] ?? '');
        const units = p['units'] as string[];
        out.push({ seq: e.seq, kind: 'move', text: t('game.describe.mopUp', { units: units.map(name).join(', '), building: label, count: units.length }) });
        break;
      }
      case 'asl.mopUp.result': {
        const placed = p['placed'] as string[];
        const bits: string[] = [];
        if (placed.length) bits.push(t('game.describe.mopUpPlaced', { hexes: placed.map(hexLabel).join(', ') }));
        if (p['dummies']) bits.push(t('game.describe.dummiesRemoved', { n: String(p['dummies']) }));
        if (p['secured']) {
          bits.push(t('game.describe.mopUpSecured', { side: sideNameOf(env, p['side'] as string) }));
          for (const l of p['fortified'] as string[]) bits.push(t('game.describe.mopUpFortified', { hex: hexLabel(l) }));
          const n = (p['surrender'] as string[]).length;
          if (n) bits.push(t('game.describe.mopUpSurrender', { count: n }));
        } else bits.push(t('game.describe.mopUpNotSecured'));
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.mopUpResult', { results: bits.join('; ') })}` });
        break;
      }
      case 'asl.mopUp.noGuard':
        out.push({ seq: e.seq, kind: 'info', text: `  ${t('game.describe.mopUpNoGuard', { unit: name(p['unit'] as string) })}` });
        break;
      case 'asl.cz.ovr':
        out.push({ seq: e.seq, kind: 'move', text: `  » ${t('game.describe.czOvr', { smc: name(p['smc'] as string), hex: hexLabel(p['loc'] as string) })}` });
        break;
      case 'sk4.concealment.bounce': {
        const bounce = { units: (p['units'] as string[]).map(name).join(', '), hex: hexLabel(p['hex'] as string) };
        out.push({ seq: e.seq, kind: 'move', text: `  ${(env.statics as { scenario: { ruleset?: string } }).scenario.ruleset === 'full-asl' ? t('game.describe.bounceDetected', bounce) : t('game.describe.bounceConcealed', bounce)}` });
        break;
      }
      case 'sk4.hut.collapsed': {
        const hutWhy = {
          kia: 'game.describe.hutWhyKia',
          'afv-entered': 'game.describe.hutWhyAfvEntered',
          'afv-left': 'game.describe.hutWhyAfvLeft',
          'afv-turned': 'game.describe.hutWhyAfvTurned',
        } as const satisfies Record<string, MessageKey>;
        const afv = name(p['afv'] as string);
        const whyKey = keyIn(hutWhy, p['why'] as string);
        const ptc = p['ptc'] as { unit: string; dr: [number, number]; pinned: boolean }[];
        out.push({
          seq: e.seq,
          kind: 'info',
          text: `  ▣ ${t('game.describe.hutCollapsed', { hex: hexLabel(p['hex'] as string), why: whyKey ? t(whyKey, { afv }) : String(p['why']) })}`,
          detail: ptc.map((x) => t(x.pinned ? 'game.describe.hutPtcPinned' : 'game.describe.hutPtcPasses', { unit: name(x.unit), dr: drText(x.dr) })).join('; '),
        });
        break;
      }
      case 'sk4.bamboo.entered':
        out.push({ seq: e.seq, kind: 'move', text: `  ${t('game.describe.bambooEntered', { units: (p['units'] as string[]).map(name).join(', '), hex: hexLabel(p['hex'] as string) })}` });
        break;
      case 'sk2.hip.revealed':
      case 'sk2.hip.unitRevealed': {
        const hipWhy = {
          fire: 'game.describe.hipWhyFire',
          ca: 'game.describe.hipWhyCa',
          moved: 'game.describe.hipWhyMoved',
          seen: 'game.describe.hipWhySeen',
          entered: 'game.describe.hipWhyEntered',
          hit: 'game.describe.hipWhyHit',
          advanced: 'game.describe.hipWhyAdvanced',
          manhandle: 'game.describe.hipWhyManhandle',
          berserk: 'game.describe.hipWhyBerserk',
          overstacked: 'game.describe.hipWhyOverstacked',
          voluntary: 'game.describe.hipWhyVoluntary',
          paatc: 'game.describe.hipWhyPaatc',
          search: 'game.describe.hipWhySearch',
          wpNmc: 'game.describe.hipWhyWpNmc',
          caseH: 'game.describe.hipWhyCaseH',
        } as const satisfies Record<string, MessageKey>;
        const who = (e.type === 'sk2.hip.revealed' ? p['gun'] : p['unit']) as string;
        if (p['reason'] === 'seen' && env.query('concealment.fullAsl', {}, false)) {
          // Full ASL: out of Concealment Terrain a hidden Gun "must be placed onboard under a '?' as soon as a Good Order enemy
          // ground unit has a LOS to it", at any range (ASLRB A12.34). The other side sees a "?" placed, never what is beneath.
          const pc = env.state.pieces[who];
          const masked = !!pc && pc.side !== viewer && (hiddenFrom(who) || pc.tags['concealed'] === true);
          const hex = hexLabel(p['hex'] as string);
          out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${masked ? t('game.describe.hipCzPlaced', { hex }) : t('game.describe.hipBeneathCz', { unit: name(who), hex })}` });
          break;
        }
        const whyKey = keyIn(hipWhy, p['reason'] as string);
        out.push({ seq: e.seq, kind: 'info', text: `  ▣ ${t('game.describe.hipRevealed', { unit: name(who), hex: hexLabel(p['hex'] as string), why: whyKey ? t(whyKey) : String(p['reason']) })}` });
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
