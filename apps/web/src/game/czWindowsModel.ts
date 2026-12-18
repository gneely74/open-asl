import type { Decision, HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import { CZ_WINDOW, czAt, czStandingChoice, czWindowData, defOf, fortCounters, fortKindName, hexOfLoc, isDummyStack, isVehicleDef, pieceLabel, sniperCheckDrm, type CzChoice, type CzOrders, type CzPrefs, type LocId } from '@asl/rules';
import { t, type MessageKey } from '../i18n';

/* The pure part of the window UI: the prompt's choices, the standing-order wheel entries, the standing answer. */

/** The keys a stack's standing orders are kept under: its "?" ids. */
export const czKeys = (env: QueryEnv, loc: LocId, side: SideId): string[] => czAt(env, loc, side).map((p) => p.id);

/** The answer the standing orders give an open window. */
export const standingChoice = (env: QueryEnv, d: Decision, prefs: CzPrefs) => czStandingChoice(d, prefs, (loc) => czKeys(env, loc, d.owner));

/** One choice of a window prompt, drawn as a handle on the map at `hex`. */
export interface CzPromptChoice {
  id: string;
  hex: HexId;
  glyph: string;
  /** The handle's label on the map. */
  tag: string;
  hint: string;
  choice: CzChoice;
  /**
   * A toggle that builds the answer rather than giving it (the Sniper Check's units): online it is held on the server as
   * any answer is; in a hotseat or computer game it is kept in the prompt until a handle that answers is clicked.
   */
  hold?: boolean;
}

const WHAT = {
  strip: 'game.czWindowsModel.ownerStrip',
  deny: 'game.czWindowsModel.ownerDeny',
  checks: 'game.czWindowsModel.ownerChecks',
  paatc: 'game.czWindowsModel.ownerPaatc',
  wa: 'game.czWindowsModel.ownerWa',
  interdict: 'game.czWindowsModel.ownerInterdict',
  searchCasualty: 'game.czWindowsModel.ownerSearchCasualty',
  forceOut: 'game.czWindowsModel.ownerForceOut',
  sniperForfeit: 'game.czWindowsModel.ownerSniperForfeit',
  sniperReveal: 'game.czWindowsModel.ownerSniperReveal',
  sniperCheck: 'game.czWindowsModel.ownerSniperCheck',
} as const satisfies Record<string, MessageKey>;

/** The same, as the side waiting on the window reads it: only that the enemy may answer something about a "?" here. */
const WAITING = {
  strip: 'game.czWindowsModel.waitingStrip',
  deny: 'game.czWindowsModel.waitingDeny',
  checks: 'game.czWindowsModel.waitingChecks',
  paatc: 'game.czWindowsModel.waitingPaatc',
  wa: 'game.czWindowsModel.waitingWa',
  interdict: 'game.czWindowsModel.waitingInterdict',
  searchCasualty: 'game.czWindowsModel.waitingSearchCasualty',
  forceOut: 'game.czWindowsModel.waitingForceOut',
  sniperForfeit: 'game.czWindowsModel.waitingSniperForfeit',
  sniperReveal: 'game.czWindowsModel.waitingSniperReveal',
  sniperCheck: 'game.czWindowsModel.waitingSniperCheck',
} as const satisfies Record<string, MessageKey>;

/** The same, as a spectator reads it: each side by name (`owner` the window's owner, `enemy` the other side). */
const SPECTATOR = {
  sniperForfeit: 'game.czWindowsModel.spectatorSniperForfeit',
  sniperReveal: 'game.czWindowsModel.spectatorSniperReveal',
  sniperCheck: 'game.czWindowsModel.spectatorSniperCheck',
} as const satisfies Record<string, MessageKey>;

/** The key `table` gives a window's kind, if any (the kind is a string). */
const keyOf = <K extends MessageKey>(table: Readonly<Record<string, K>>, window: string): K | undefined => table[window];

/** Who reads a window's words: its owner, the side waiting on it, or a spectator, told each side by name. */
export type CzReader = 'owner' | 'waiting' | { owner: string; enemy: string };

/**
 * Windows whose prompt is shown to their owner in either mode: the Sniper Check (A14.4), whose standing order makes no Check
 * (its units would become TI), so the choice is put to the player each time; left unanswered, the standing order applies.
 */
export const czAlwaysAsks = (d: Decision | undefined | null): boolean => !!d && d.kind === CZ_WINDOW && czWindowData(d).window === 'sniperCheck';

/** What a window asks, in one line (the prompt's title, the log), as `reader` reads it (`true`: the side waiting on it). */
export const czWindowTitle = (d: Decision, reader: boolean | CzReader = 'owner'): string => {
  const r: CzReader = reader === true ? 'waiting' : reader === false ? 'owner' : reader;
  const w = czWindowData(d).window;
  if (typeof r === 'object') {
    const spectator = keyOf(SPECTATOR, w);
    return spectator ? t(spectator, { owner: r.owner, enemy: r.enemy }) : t('game.czWindowsModel.spectatorChoice', { owner: r.owner });
  }
  const key = r === 'waiting' ? keyOf(WAITING, w) : keyOf(WHAT, w);
  if (key) return t(key);
  return t(r === 'waiting' ? 'game.czWindowsModel.waitingChoice' : 'game.czWindowsModel.ownerChoice');
};

/** The Sniper's windows (ASLRB A14.2, A14.21, A14.4): about a Sniper attack, not about a "?". */
const SNIPER_WINDOWS = new Set(['sniperForfeit', 'sniperReveal', 'sniperCheck']);
const isSniperWindow = (d: Decision) => SNIPER_WINDOWS.has(czWindowData(d).window);

/** The badge over a window's Location: a "?" window marked as one; a Sniper window by what it is about. */
export const czWindowBadge = (d: Decision, reader: boolean | CzReader): string => `${isSniperWindow(d) ? '' : '? '}${czWindowTitle(d, reader).split(':')[0]}`;

/**
 * The match bar while a window's fixed wait runs: whose choice it is, by its kind alone (never by what the owner holds).
 * `mine`: this seat owns it; `ownerName`: a spectator's, the owner's side by name.
 */
export const czWindowBar = (d: Decision | undefined, mine: boolean, ownerName?: string): string => {
  const sniper = !!d && d.kind === CZ_WINDOW && isSniperWindow(d);
  if (ownerName) return t(sniper ? 'game.czWindowsModel.barSideSniper' : 'game.czWindowsModel.barSide', { side: ownerName });
  return t(sniper ? (mine ? 'game.czWindowsModel.barMineSniper' : 'game.czWindowsModel.barOtherSniper') : 'game.czWindowsModel.waitingChoice');
};

/** The choices of a window prompt, each placed on the map where it applies. */
export function czPromptChoices(env: QueryEnv, d: Decision, held: CzChoice | null): CzPromptChoice[] {
  const w = czWindowData(d);
  const at = (w.loc ?? w.stacks?.[0]) as LocId | undefined;
  const hex = at ? hexOfLoc(at) : undefined;
  const yesNo = (yes: string, no: string): CzPromptChoice[] =>
    hex
      ? [
          { id: 'yes', hex, glyph: '✓', tag: t('game.czWindowsModel.yes'), hint: yes, choice: { yes: true } },
          { id: 'no', hex, glyph: '✕', tag: t('game.czWindowsModel.no'), hint: no, choice: { yes: false } },
        ]
      : [];
  switch (w.window) {
    case 'checks':
      return hex
        ? Array.from({ length: Math.max(1, w.max ?? 1) }, (_, k) => ({
            id: `n${k + 1}`,
            hex,
            glyph: String(k + 1),
            tag: t('game.czWindowsModel.checksTag', { count: k + 1 }),
            hint: t('game.czWindowsModel.checksHint', { count: k + 1 }),
            choice: { n: k + 1 },
          }))
        : [];
    case 'strip':
      return yesNo(t('game.czWindowsModel.stripYes'), t('game.czWindowsModel.stripNo'));
    case 'paatc':
      return yesNo(t('game.czWindowsModel.paatcYes'), t('game.czWindowsModel.paatcNo'));
    case 'wa':
      return yesNo(t('game.czWindowsModel.waYes'), t('game.czWindowsModel.waNo'));
    case 'forceOut':
      return yesNo(t('game.czWindowsModel.forceOutYes'), t('game.czWindowsModel.forceOutNo'));
    case 'sniperForfeit':
      return hex
        ? [
            { id: 'attack', hex, glyph: '◎', tag: t('game.czWindowsModel.attackTag'), hint: t('game.czWindowsModel.attackHint'), choice: { yes: false } },
            { id: 'forfeit', hex, glyph: '⇄', tag: t('game.czWindowsModel.forfeitTag'), hint: t('game.czWindowsModel.forfeitHint'), choice: { yes: true } },
          ]
        : [];
    case 'searchCasualty':
      return yesNo(t('game.czWindowsModel.searchCasualtyYes'), t('game.czWindowsModel.searchCasualtyNo'));
    case 'deny': {
      const chosen = new Set(held?.units ?? []);
      const out: CzPromptChoice[] = (w.units ?? []).flatMap((u: PieceId) => {
        const p = env.state.pieces[u];
        if (!p || p.loc.kind !== 'hex') return [];
        const next = chosen.has(u) ? [...chosen].filter((x) => x !== u) : [...chosen, u];
        return [{ id: `deny-${u}`, hex: p.loc.hex, glyph: chosen.has(u) ? '●' : '○', tag: chosen.has(u) ? t('game.czWindowsModel.stayHiddenTag') : t('game.czWindowsModel.denyTag'), hint: chosen.has(u) ? t('game.czWindowsModel.stayHiddenHint') : t('game.czWindowsModel.denyHint'), choice: { units: next } }];
      });
      // Declining is a choice too: every hidden unit stays hidden and the enemy may gain "?".
      if (out.length) out.push({ id: 'deny-none', hex: out[0]!.hex, glyph: '✕', tag: t('game.czWindowsModel.denyNoneTag'), hint: t('game.czWindowsModel.denyNoneHint'), choice: { units: [] } });
      return out;
    }
    case 'sniperReveal': {
      // A14.21: each hidden Fortification of the owner in the compared hexes toggles; keeping all hidden is a choice too.
      const chosen = new Set(held?.forts ?? []);
      const out: CzPromptChoice[] = (w.forts ?? []).flatMap((f) => {
        const c = f.startsWith('fortified:') ? null : fortCounters(env).find((x) => x.id === f);
        const at = f.startsWith('fortified:') ? hexOfLoc(f.slice('fortified:'.length)) : c?.hex;
        if (!at) return [];
        const what = c ? fortKindName(c) : t('game.czWindowsModel.fortifiedBuilding');
        const next = chosen.has(f) ? [...chosen].filter((x) => x !== f) : [...chosen, f];
        return [{ id: `reveal-${f}`, hex: at, glyph: chosen.has(f) ? '●' : '○', tag: chosen.has(f) ? t('game.czWindowsModel.keepHiddenTag') : t('game.czWindowsModel.revealTag'), hint: chosen.has(f) ? t('game.czWindowsModel.keepHiddenHint', { what }) : t('game.czWindowsModel.revealHint', { what }), choice: { forts: next } }];
      });
      if (hex) out.push({ id: 'reveal-none', hex: out[0]?.hex ?? hex, glyph: '✕', tag: t('game.czWindowsModel.revealNoneTag'), hint: t('game.czWindowsModel.revealNoneHint'), choice: { forts: [] } });
      return out;
    }
    case 'sniperCheck': {
      // A14.4: each eligible unit in the target Location toggles; the Check is made with those chosen, or none is made.
      const chosen = (held?.units ?? []).filter((u) => (w.units ?? []).includes(u));
      const out: CzPromptChoice[] = (w.units ?? []).flatMap((u: PieceId) => {
        const p = env.state.pieces[u];
        if (!p || p.loc.kind !== 'hex') return [];
        const on = chosen.includes(u);
        const next = on ? chosen.filter((x) => x !== u) : [...chosen, u];
        const name = pieceLabel(env, p);
        return [{ id: `check-${u}`, hex: p.loc.hex, glyph: on ? '●' : '○', tag: on ? t('game.czWindowsModel.leaveOutTag') : t('game.czWindowsModel.joinCheckTag'), hint: on ? t('game.czWindowsModel.leaveOutHint', { unit: name }) : t('game.czWindowsModel.joinCheckHint', { unit: name }), choice: { units: next }, hold: true }];
      });
      if (!hex) return out;
      if (chosen.length) {
        const { drm, explain } = sniperCheckDrm(env, chosen);
        out.push({ id: 'check-go', hex, glyph: '✓', tag: t('game.czWindowsModel.checkGoTag', { drm: `${drm > 0 ? '+' : ''}${drm}` }), hint: explain.length ? t('game.czWindowsModel.checkGoHintWhy', { why: explain.join(', ') }) : t('game.czWindowsModel.checkGoHint'), choice: { units: chosen } });
      }
      out.push({ id: 'check-none', hex, glyph: '✕', tag: t('game.czWindowsModel.noCheckTag'), hint: t('game.czWindowsModel.noCheckHint'), choice: { units: [] } });
      return out;
    }
    case 'interdict': {
      const chosen = new Set(held?.locs ?? []);
      const units = new Set(held?.units ?? []);
      const stacks: CzPromptChoice[] = (w.stacks ?? []).map((l) => {
        const next = chosen.has(l) ? [...chosen].filter((x) => x !== l) : [...chosen, l];
        return { id: `int-${l}`, hex: hexOfLoc(l), glyph: chosen.has(l) ? '●' : '○', tag: chosen.has(l) ? t('game.czWindowsModel.keepTag') : t('game.czWindowsModel.unmaskTag'), hint: chosen.has(l) ? t('game.czWindowsModel.keepHint') : t('game.czWindowsModel.interdictStackHint'), choice: { locs: next, units: [...units] } };
      });
      // A hidden unit gives up HIP beneath a "?" and forfeits it at once (A12.32 "to affect an enemy unit during that unit's RtPh").
      const hidden: CzPromptChoice[] = (w.units ?? []).flatMap((u: PieceId) => {
        const p = env.state.pieces[u];
        if (!p || p.loc.kind !== 'hex') return [];
        const next = units.has(u) ? [...units].filter((x) => x !== u) : [...units, u];
        return [{ id: `int-${u}`, hex: p.loc.hex, glyph: units.has(u) ? '●' : '○', tag: units.has(u) ? t('game.czWindowsModel.stayHiddenTag') : t('game.czWindowsModel.unmaskTag'), hint: units.has(u) ? t('game.czWindowsModel.stayHiddenHint') : t('game.czWindowsModel.interdictUnitHint'), choice: { locs: [...chosen], units: next } }];
      });
      const all = [...stacks, ...hidden];
      // Declining is a choice too: every "?" kept and every hidden unit left hidden; the rout goes on (A10.533).
      if (all.length) all.push({ id: 'int-none', hex: hex ?? all[0]!.hex, glyph: '✕', tag: t('game.czWindowsModel.keepAllTag'), hint: t('game.czWindowsModel.keepAllHint'), choice: { locs: [], units: [] } });
      return all;
    }
  }
}

/** A wheel toggle for a standing order of an own stack or hidden unit. */
export interface CzOrderEntry {
  key: string;
  label: string;
  active: boolean;
  hint: string;
  patch: CzOrders;
}

/**
 * The standing orders of the owner's "?" stack in a Location (keyed by its first "?"), or of its hidden units there:
 * "Unmask to strip '?'", "Rolls as N units" (a Dummy stack), "Reveal rather than PAATC", "Show to keep WA", "Unmask to
 * Interdict", and for a hidden unit "Unmask to strip '?'", "Unmask to force out", "Unmask to Interdict", "Reveal to deny '?' gain" and (Personnel) "Reveal
 * rather than PAATC".
 */
export function czOrderEntries(env: QueryEnv, loc: LocId, side: SideId, prefs: CzPrefs, hidden: PieceId[]): CzOrderEntry[] {
  const out: CzOrderEntry[] = [];
  const keys = czKeys(env, loc, side);
  const get = <K extends keyof CzOrders>(ks: string[], f: K): CzOrders[K] | undefined => {
    for (const k of ks) if (prefs.orders?.[k]?.[f] !== undefined) return prefs.orders[k]![f];
    return undefined;
  };
  if (keys.length) {
    const key = keys[0]!;
    const strip = get(keys, 'strip') ?? true;
    out.push({ key, label: t('game.czWindowsModel.orderStrip'), active: strip, hint: t(strip ? 'game.czWindowsModel.stackStripOn' : 'game.czWindowsModel.stackStripOff'), patch: { strip: !strip } });
    if (isDummyStack(env, loc, side)) {
      const max = Math.max(1, keys.length - 1);
      const n = Math.min(max, get(keys, 'rollsAs') ?? max);
      const nextN = n >= max ? 1 : n + 1;
      out.push({ key, label: t('game.czWindowsModel.rollsAs', { count: n }), active: true, hint: t('game.czWindowsModel.rollsAsHint', { count: n, next: nextN }), patch: { rollsAs: nextN } });
    }
    const paatc = get(keys, 'revealPaatc') ?? false;
    out.push({ key, label: t('game.czWindowsModel.orderPaatc'), active: paatc, hint: t(paatc ? 'game.czWindowsModel.stackPaatcOn' : 'game.czWindowsModel.stackPaatcOff'), patch: { revealPaatc: !paatc } });
    const wa = get(keys, 'showWa') ?? true;
    out.push({ key, label: t('game.czWindowsModel.orderWa'), active: wa, hint: t(wa ? 'game.czWindowsModel.stackWaOn' : 'game.czWindowsModel.stackWaOff'), patch: { showWa: !wa } });
    const force = get(keys, 'forceOut') ?? true;
    out.push({ key, label: t('game.czWindowsModel.orderForceOut'), active: force, hint: t(force ? 'game.czWindowsModel.stackForceOutOn' : 'game.czWindowsModel.stackForceOutOff'), patch: { forceOut: !force } });
    const int = get(keys, 'interdict') ?? false;
    out.push({ key, label: t('game.czWindowsModel.orderInterdict'), active: int, hint: t(int ? 'game.czWindowsModel.stackInterdictOn' : 'game.czWindowsModel.stackInterdictOff'), patch: { interdict: !int } });
  }
  // Each hidden unit's orders carry its name (two of one name told apart by their place in the list).
  const names = hidden.map((u) => (env.state.pieces[u] ? pieceLabel(env, env.state.pieces[u]!).replace(/^\S+ /, '') : u));
  const nameOf = (k: number) => `${names[k]}${names.filter((n) => n === names[k]).length > 1 ? ` (${names.slice(0, k + 1).filter((n) => n === names[k]).length})` : ''}`;
  for (const [k, u] of hidden.entries()) {
    const who = nameOf(k);
    const at = out.length;
    const strip = get([u], 'strip') ?? false;
    const deny = get([u], 'deny') ?? false;
    out.push({ key: u, label: t('game.czWindowsModel.orderStrip'), active: strip, hint: t(strip ? 'game.czWindowsModel.hiddenStripOn' : 'game.czWindowsModel.hiddenStripOff'), patch: { strip: !strip } });
    const force = get([u], 'forceOut') ?? false;
    out.push({ key: u, label: t('game.czWindowsModel.orderForceOut'), active: force, hint: t(force ? 'game.czWindowsModel.hiddenForceOutOn' : 'game.czWindowsModel.hiddenForceOutOff'), patch: { forceOut: !force } });
    const int = get([u], 'interdict') ?? false;
    out.push({ key: u, label: t('game.czWindowsModel.orderInterdict'), active: int, hint: t(int ? 'game.czWindowsModel.hiddenInterdictOn' : 'game.czWindowsModel.hiddenInterdictOff'), patch: { interdict: !int } });
    out.push({ key: u, label: t('game.czWindowsModel.orderDeny'), active: deny, hint: t(deny ? 'game.czWindowsModel.hiddenDenyOn' : 'game.czWindowsModel.hiddenDenyOff'), patch: { deny: !deny } });
    // A hidden Personnel unit takes A12.41's PAATC (A12.3); a vehicle never does (Q&A to A12.15 & A12.2).
    if (!isVehicleDef(defOf(env, env.state.pieces[u]!))) {
      const paatc = get([u], 'revealPaatc') ?? false;
      out.push({ key: u, label: t('game.czWindowsModel.orderPaatc'), active: paatc, hint: t(paatc ? 'game.czWindowsModel.hiddenPaatcOn' : 'game.czWindowsModel.hiddenPaatcOff'), patch: { revealPaatc: !paatc } });
    }
    for (let i = at; i < out.length; i++) out[i] = { ...out[i]!, label: t('game.czWindowsModel.unitOrder', { unit: who, order: out[i]!.label }) };
  }
  return out;
}

export const isWindow = (d: Decision | undefined): boolean => d?.kind === CZ_WINDOW;
