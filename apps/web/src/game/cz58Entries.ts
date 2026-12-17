import type { HexId, Piece, QueryEnv } from '@asl/engine';
import { CZ5_DEF_ID, CZ_CA, CZ_CLAIM, UNKNOWN_DEF_ID, cz58Illegal, czAt, type Cz58Dummy, type CzClaim } from '@asl/rules';
import { spineLabel } from './ordnance';

/**
 * Full ASL setup: the 5/8" "?" entries of a hex's wheel (ASLRB A12.2, A12.11). A 5/8" Dummy stack claims a vehicle or an
 * Emplaced Gun and is placed with a Covered Arc (Q&A [K33] to A2.9, A12.3 & C3.2); an OB "?" over Infantry may be taken 5/8"
 * (A12.2); a stack holding a Gun has a 5/8" "?" by itself. The claim is its owner's and never shown.
 */
export interface CzDraft {
  /** 1/2" Dummy "?" per hex. */
  dummies: Record<HexId, number>;
  /** 5/8" Dummy stacks per hex. */
  dummies58: Record<HexId, Cz58Dummy>;
  /** Hexes whose OB "?" over units is taken 5/8". */
  big: HexId[];
  /** The Covered Arc each 5/8" OB "?" over Infantry alone is placed with (ASLRB A12.2; Q&A to A2.9, A12.3 & C3.2). */
  bigCa?: Record<HexId, number>;
}

export interface Cz58Entry {
  key: string;
  label: string;
  hint: string;
  icon: string;
  disabled: boolean;
  active?: boolean;
  /** The draft after the entry, or 'face' to open the Covered Arc handles on the map. */
  next: CzDraft | 'face';
}

export interface Cz58Here {
  /** OB "?" left to place, and the OB's number. */
  left: number;
  total: number;
  /** Units of this hex set up beneath an OB "?" in this draft. */
  concealedHere: number;
  /** Whether the concealed units here hold a Gun or are a vehicle (their "?" is 5/8" by itself, with their CA). */
  holdsGun: boolean;
  /** The Covered Arc a new 5/8" Dummy stack starts with. */
  defaultCa: number;
}

const CLAIM_NAME: Record<CzClaim, string> = { vehicle: 'a vehicle', gun: 'an Emplaced Gun' };
const CLAIM_HINT: Record<CzClaim, string> = {
  vehicle: 'it reads to the enemy as a concealed vehicle would: a 5/8" "?" with a Covered Arc (ASLRB A12.11, A12.2)',
  gun: 'it reads to the enemy as a concealed Emplaced Gun would, without Emplacement TEM: a 5/8" "?" with a Covered Arc (ASLRB A12.11, A12.2)',
};

export function cz58SetupEntries(env: QueryEnv, owner: string, hex: HexId, here: Cz58Here, draft: CzDraft): Cz58Entry[] {
  const out: Cz58Entry[] = [];
  const mine = draft.dummies58[hex];
  const set = (d: Cz58Dummy | null): CzDraft => {
    const rest = Object.fromEntries(Object.entries(draft.dummies58).filter(([h]) => h !== hex));
    return { ...draft, dummies58: d ? { ...rest, [hex]: d } : rest };
  };
  if (!mine) {
    for (const claim of ['vehicle', 'gun'] as CzClaim[]) {
      const d: Cz58Dummy = { n: 2, claim, ca: here.defaultCa };
      const why =
        cz58Illegal(env, owner, hex, d) ??
        ((draft.dummies[hex] ?? 0) > 0 || here.concealedHere > 0 ? 'A ⅝" Dummy stack takes no other "?" and no unit beneath it in its Location: this hex has a "?" stack already (ASLRB A12.11)' : null) ??
        (here.left < 2 ? `Not enough "?" left: the OB gives ${here.total}, and a Dummy stack needs two (A12.1 footnote 18)` : null);
      out.push({
        key: `cz58.add.${claim}`,
        label: `Add a ⅝" Dummy stack (2 "?") as ${claim === 'vehicle' ? 'a vehicle' : 'an Emplaced Gun'} (${Math.max(0, here.left)} of ${here.total} "?" left)`,
        hint: why ?? `Two 5/8" "?" with nothing beneath, claiming to be ${CLAIM_NAME[claim]}: ${CLAIM_HINT[claim]}; the claim is never shown`,
        icon: '?',
        disabled: !!why,
        next: set(d),
      });
    }
  } else {
    const other: CzClaim = mine.claim === 'vehicle' ? 'gun' : 'vehicle';
    out.push({ key: 'cz58.face', label: '⅝" Dummy stack: face toward…', hint: `Covered Arc: ${spineLabel(env, hex, mine.ca)} · pick a hexspine on the map (Q&A to ASLRB A2.9, A12.3 & C3.2)`, icon: '◠', disabled: false, next: 'face' });
    out.push({ key: 'cz58.claim', label: `⅝" Dummy stack: claim to be ${CLAIM_NAME[other]} instead`, hint: `It claims to be ${CLAIM_NAME[mine.claim]} now; ${CLAIM_HINT[other]}. Only you know the claim`, icon: '⇄', disabled: false, next: set({ ...mine, claim: other }) });
    out.push({
      key: 'cz58.more',
      label: `Add a ⅝" "?" to the Dummy stack (${Math.max(0, here.left)} of ${here.total} "?" left)`,
      hint: here.left < 1 ? `No "?" left: the OB gives ${here.total}` : 'A taller stack: the enemy sees its height, never what is beneath (ASLRB A12.11)',
      icon: '?',
      disabled: here.left < 1,
      next: set({ ...mine, n: mine.n + 1 }),
    });
    out.push({ key: 'cz58.less', label: 'Take a ⅝" "?" back', hint: mine.n <= 2 ? 'A lone "?" may not stand alone: both go back (A12.1 footnote 18)' : 'One "?" back to the tray', icon: '−', disabled: false, next: set(mine.n <= 2 ? null : { ...mine, n: mine.n - 1 }) });
  }
  if (here.concealedHere > 0) {
    const on = here.holdsGun || draft.big.includes(hex);
    const bigCa = draft.bigCa ?? {};
    const withoutCa = Object.fromEntries(Object.entries(bigCa).filter(([h]) => h !== hex));
    out.push({
      key: 'cz58.big',
      label: on && !here.holdsGun ? 'Make this "?" ½"' : 'Make this "?" ⅝"',
      hint: here.holdsGun
        ? 'This "?" is ⅝" by itself: the stack holds a Gun or a vehicle, whose Covered Arc it shows (ASLRB A12.2)'
        : on
          ? 'Back to a ½" "?"'
          : 'An OB "?" may be a ⅝" counter instead (ASLRB A12.2): the enemy sees a ⅝" "?" with a Covered Arc, as over a Gun or a vehicle; face it on the map',
      icon: '⅝',
      active: on,
      disabled: here.holdsGun,
      next: on ? { ...draft, big: draft.big.filter((h) => h !== hex), bigCa: withoutCa } : { ...draft, big: [...draft.big, hex].sort(), bigCa: { ...withoutCa, [hex]: bigCa[hex] ?? here.defaultCa } },
    });
    // Over Infantry alone the 5/8" "?" is placed with a Covered Arc of its owner's choosing, as a concealed vehicle, Gun or 5/8"
    // Dummy stack is, so the enemy cannot tell it from one (A12.2, A12.1 footnote 18; Q&A to A2.9, A12.3 & C3.2).
    if (on && !here.holdsGun) {
      const ca = bigCa[hex] ?? here.defaultCa;
      out.push({ key: 'cz58.bigFace', label: '⅝" "?": face toward…', hint: `Covered Arc: ${spineLabel(env, hex, ca)} · pick a hexspine on the map; a ⅝" "?" shows one whatever is beneath (ASLRB A12.2; Q&A to A2.9, A12.3 & C3.2)`, icon: '◠', disabled: false, next: 'face' });
    }
  }
  return out;
}

const SPINE = ['NE', 'E', 'SE', 'SW', 'W', 'NW'];

/** The marker art of a "?" piece or stand-in: VASL's 5/8" `qmark58` for an own 5/8" "?" or a full ASL 5/8" stand-in (ASLRB A12.2). */
export const qmarkArt = (p: Piece, fullAsl: boolean): 'qmark58' | 'qmark' => (p.defId === CZ5_DEF_ID || (fullAsl && p.defId === UNKNOWN_DEF_ID && p.tags['big'] === true) ? 'qmark58' : 'qmark');

/** What an enemy 5/8" stand-in shows beyond its height: its size and Covered Arc (Q&A to ASLRB A2.9, A12.3 & C3.2). */
export function standInNote(p: Piece): string {
  if (p.tags['big'] !== true) return '';
  const ca = p.tags[CZ_CA];
  return ` · ⅝"${typeof ca === 'number' ? `, Covered Arc ${SPINE[ca] ?? '?'}` : ''}`;
}

/** The owner's note on his own "?" stack: a 5/8" Dummy stack's claim and CA, which only he sees (ASLRB A12.11). */
export function ownCzNote(env: QueryEnv, loc: string, side: string): string {
  const cz = czAt(env, loc, side);
  const claimed = cz.find((q) => typeof q.tags[CZ_CLAIM] === 'string');
  if (claimed) return ` · ⅝" Dummy stack claiming to be ${CLAIM_NAME[claimed.tags[CZ_CLAIM] as CzClaim] ?? 'a vehicle'}, Covered Arc ${SPINE[Number(claimed.tags['vca'] ?? claimed.tags[CZ_CA])] ?? '?'} (only you know the claim)`;
  const faced = cz.find((q) => typeof q.tags[CZ_CA] === 'number');
  if (faced) return ` · ⅝", Covered Arc ${SPINE[faced.tags[CZ_CA] as number] ?? '?'}`;
  return cz.some((q) => q.defId === CZ5_DEF_ID) ? ' · ⅝"' : '';
}

/** The setup wheel's "Conceal" entry: how many of the OB's "?" are left, or none. */
export function concealEntryLabel(left: number, total: number): string {
  return left <= 0 ? 'Conceal (none left)' : `Conceal (${left} of ${total} "?" left)`;
}

/**
 * The hint of the setup wheel's "Conceal" entry: why it is greyed, or what it does. The Starter Kit's text cites SK4 8.3;
 * full ASL's the eASLRB: OB "?" only in terrain listed in red (A12.12), a woods-road or orchard-road hex counting for a
 * vehicle (A12.2), one per stack, every one counted against the OB.
 */
export function concealEntryHint(fullAsl: boolean, o: { terrainOk: boolean; left: number; all: boolean; total: number; vehicle: boolean }): string {
  // None to place comes first: the terrain does not matter then.
  if (o.total <= 0 && !o.all) return fullAsl ? 'No "?" to place: this side\'s OB gives none (ASLRB A12.12)' : 'No "?" counters: this side\'s OB gives none';
  if (fullAsl && o.left <= 0 && !o.all) return `No "?" left: the OB gives ${o.total} (ASLRB A12.12)`;
  if (!fullAsl && o.left <= 0 && !o.all) return `No "?" counters left: the OB gives ${o.total}`;
  if (!fullAsl) return !o.terrainOk ? 'Not Concealment Terrain (SK4 8.3): an OB "?" counter may only be placed in jungle, palm trees, kunai, bamboo, huts or buildings' : o.left <= 0 && !o.all ? `No "?" counters left: the OB gives ${o.total}` : 'One concealment counter covers this whole stack; units no enemy can see are concealed anyway once both sides have set up';
  if (!o.terrainOk) return 'Not terrain listed in red on the Terrain Chart: no OB "?" may be placed there (ASLRB A12.12); for a vehicle a woods-road or orchard-road hex counts (A12.2)';
  if (o.left <= 0 && !o.all) return `No "?" left: the OB gives ${o.total} (ASLRB A12.12)`;
  return o.vehicle ? 'One OB "?" covers this whole stack: a ⅝" "?" with the vehicle\'s VCA, its BU/CE status and TCA its own secret (ASLRB A12.12, A12.2)' : 'One OB "?" covers this whole stack (ASLRB A12.12)';
}
