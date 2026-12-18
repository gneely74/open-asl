import type { HexId, Piece, QueryEnv } from '@asl/engine';
import { CZ5_DEF_ID, CZ_CA, CZ_CLAIM, UNKNOWN_DEF_ID, cz58Illegal, czAt, type Cz58Dummy, type CzClaim } from '@asl/rules';
import { spineLabel } from './ordnance';
import { t, type MessageKey } from '../i18n';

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

const ADD_LABEL = { vehicle: 'game.cz58Entries.addVehicle', gun: 'game.cz58Entries.addGun' } as const satisfies Record<CzClaim, MessageKey>;
const ADD_HINT = { vehicle: 'game.cz58Entries.addVehicleHint', gun: 'game.cz58Entries.addGunHint' } as const satisfies Record<CzClaim, MessageKey>;
/** The entry that switches the claim, by the claim it switches to. */
const CLAIM_LABEL = { vehicle: 'game.cz58Entries.claimVehicle', gun: 'game.cz58Entries.claimGun' } as const satisfies Record<CzClaim, MessageKey>;
const CLAIM_HINT = { vehicle: 'game.cz58Entries.claimVehicleHint', gun: 'game.cz58Entries.claimGunHint' } as const satisfies Record<CzClaim, MessageKey>;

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
        ((draft.dummies[hex] ?? 0) > 0 || here.concealedHere > 0 ? t('game.cz58Entries.stackHere') : null) ??
        (here.left < 2 ? t('game.cz58Entries.notEnough', { total: here.total }) : null);
      out.push({
        key: `cz58.add.${claim}`,
        label: t(ADD_LABEL[claim], { left: Math.max(0, here.left), total: here.total }),
        hint: why ?? t(ADD_HINT[claim]),
        icon: '?',
        disabled: !!why,
        next: set(d),
      });
    }
  } else {
    const other: CzClaim = mine.claim === 'vehicle' ? 'gun' : 'vehicle';
    out.push({ key: 'cz58.face', label: t('game.cz58Entries.face'), hint: t('game.cz58Entries.faceHint', { arc: spineLabel(env, hex, mine.ca) }), icon: '◠', disabled: false, next: 'face' });
    out.push({ key: 'cz58.claim', label: t(CLAIM_LABEL[other]), hint: t(CLAIM_HINT[other]), icon: '⇄', disabled: false, next: set({ ...mine, claim: other }) });
    out.push({
      key: 'cz58.more',
      label: t('game.cz58Entries.more', { left: Math.max(0, here.left), total: here.total }),
      hint: here.left < 1 ? t('game.cz58Entries.noneLeft', { total: here.total }) : t('game.cz58Entries.moreHint'),
      icon: '?',
      disabled: here.left < 1,
      next: set({ ...mine, n: mine.n + 1 }),
    });
    out.push({ key: 'cz58.less', label: t('game.cz58Entries.less'), hint: mine.n <= 2 ? t('game.cz58Entries.lessBoth') : t('game.cz58Entries.lessOne'), icon: '−', disabled: false, next: set(mine.n <= 2 ? null : { ...mine, n: mine.n - 1 }) });
  }
  if (here.concealedHere > 0) {
    const on = here.holdsGun || draft.big.includes(hex);
    const bigCa = draft.bigCa ?? {};
    const withoutCa = Object.fromEntries(Object.entries(bigCa).filter(([h]) => h !== hex));
    out.push({
      key: 'cz58.big',
      label: on && !here.holdsGun ? t('game.cz58Entries.makeSmall') : t('game.cz58Entries.makeBig'),
      hint: here.holdsGun
        ? t('game.cz58Entries.bigByItself')
        : on
          ? t('game.cz58Entries.backToSmall')
          : t('game.cz58Entries.makeBigHint'),
      icon: '⅝',
      active: on,
      disabled: here.holdsGun,
      next: on ? { ...draft, big: draft.big.filter((h) => h !== hex), bigCa: withoutCa } : { ...draft, big: [...draft.big, hex].sort(), bigCa: { ...withoutCa, [hex]: bigCa[hex] ?? here.defaultCa } },
    });
    // Over Infantry alone the 5/8" "?" is placed with a Covered Arc of its owner's choosing, as a concealed vehicle, Gun or 5/8"
    // Dummy stack is, so the enemy cannot tell it from one (A12.2, A12.1 footnote 18; Q&A to A2.9, A12.3 & C3.2).
    if (on && !here.holdsGun) {
      const ca = bigCa[hex] ?? here.defaultCa;
      out.push({ key: 'cz58.bigFace', label: t('game.cz58Entries.bigFace'), hint: t('game.cz58Entries.bigFaceHint', { arc: spineLabel(env, hex, ca) }), icon: '◠', disabled: false, next: 'face' });
    }
  }
  return out;
}

const SPINE = ['game.cz58Entries.ne', 'game.cz58Entries.e', 'game.cz58Entries.se', 'game.cz58Entries.sw', 'game.cz58Entries.w', 'game.cz58Entries.nw'] as const satisfies readonly MessageKey[];
/** A hexspine's compass name, or "?" for none. */
const spine = (n: number) => {
  const key = SPINE[n];
  return key ? t(key) : '?';
};

/** The marker art of a "?" piece or stand-in: VASL's 5/8" `qmark58` for an own 5/8" "?" or a full ASL 5/8" stand-in (ASLRB A12.2). */
export const qmarkArt = (p: Piece, fullAsl: boolean): 'qmark58' | 'qmark' => (p.defId === CZ5_DEF_ID || (fullAsl && p.defId === UNKNOWN_DEF_ID && p.tags['big'] === true) ? 'qmark58' : 'qmark');

/** What an enemy 5/8" stand-in shows beyond its height: its size and Covered Arc (Q&A to ASLRB A2.9, A12.3 & C3.2). */
export function standInNote(p: Piece): string {
  if (p.tags['big'] !== true) return '';
  const ca = p.tags[CZ_CA];
  return typeof ca === 'number' ? ` · ${t('game.cz58Entries.bigArc', { arc: spine(ca) })}` : ' · ⅝"';
}

/** The owner's note on his own "?" stack: a 5/8" Dummy stack's claim and CA, which only he sees (ASLRB A12.11). */
export function ownCzNote(env: QueryEnv, loc: string, side: string): string {
  const cz = czAt(env, loc, side);
  const claimed = cz.find((q) => typeof q.tags[CZ_CLAIM] === 'string');
  if (claimed) return ` · ${t(claimed.tags[CZ_CLAIM] === 'gun' ? 'game.cz58Entries.ownGun' : 'game.cz58Entries.ownVehicle', { arc: spine(Number(claimed.tags['vca'] ?? claimed.tags[CZ_CA])) })}`;
  const faced = cz.find((q) => typeof q.tags[CZ_CA] === 'number');
  if (faced) return ` · ${t('game.cz58Entries.bigArc', { arc: spine(faced.tags[CZ_CA] as number) })}`;
  return cz.some((q) => q.defId === CZ5_DEF_ID) ? ' · ⅝"' : '';
}

/** The setup wheel's "Conceal" entry: how many of the OB's "?" are left, or none. */
export function concealEntryLabel(left: number, total: number): string {
  return left <= 0 ? t('game.cz58Entries.concealNone') : t('game.cz58Entries.conceal', { left, total });
}

/**
 * The hint of the setup wheel's "Conceal" entry: why it is greyed, or what it does. The Starter Kit's text cites SK4 8.3;
 * full ASL's the eASLRB: OB "?" only in terrain listed in red (A12.12), a woods-road or orchard-road hex counting for a
 * vehicle (A12.2), one per stack, every one counted against the OB.
 */
export function concealEntryHint(fullAsl: boolean, o: { terrainOk: boolean; left: number; all: boolean; total: number; vehicle: boolean }): string {
  // None to place comes first: the terrain does not matter then.
  if (o.total <= 0 && !o.all) return fullAsl ? t('game.cz58Entries.noneToPlace') : t('game.cz58Entries.skNoneToPlace');
  if (fullAsl && o.left <= 0 && !o.all) return t('game.cz58Entries.noneLeftRule', { total: o.total });
  if (!fullAsl && o.left <= 0 && !o.all) return t('game.cz58Entries.skNoneLeft', { total: o.total });
  if (!fullAsl) return !o.terrainOk ? t('game.cz58Entries.skNotTerrain') : o.left <= 0 && !o.all ? t('game.cz58Entries.skNoneLeft', { total: o.total }) : t('game.cz58Entries.skCovers');
  if (!o.terrainOk) return t('game.cz58Entries.notTerrain');
  if (o.left <= 0 && !o.all) return t('game.cz58Entries.noneLeftRule', { total: o.total });
  return o.vehicle ? t('game.cz58Entries.coversVehicle') : t('game.cz58Entries.covers');
}
