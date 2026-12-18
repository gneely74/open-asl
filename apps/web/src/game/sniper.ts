import type { Decision, GameState, HexId, QueryEnv, SideId } from '@asl/engine';
import { CZ_ORDER_DEFAULTS, CZ_SIDE_KEY, fortCounters, fortifiedState, sniperPinned, type CzOrders, type CzPrefs, SNIPER_CHOICE_DECISION, SNIPER_EXT, SNIPER_PLACE_DECISION, SNIPER_RANDOM, SNIPER_REPOSITION_DECISION, SNIPER_REACH, currentSan, hasSniper, hexOfLoc, levelOfLoc, pieceLabel, printedSan, sniperPlacement, sniperView, statics, type SniperState } from '@asl/rules';
import { t } from '../i18n';

/*
 * The full ASL Sniper on the board and the HUD (ASLRB A14.01, A14.1, A14.2): the counters drawn on their hexes, the
 * placement before play (the legal hexes lit, the six-hex reach of the one pointed at or chosen, a handle that places
 * it), and each side's current SAN.
 */

/** A side's Sniper counter on the map: its hex and its VASL art (`sniper-<nationality>`; pinned, `SniperBS`). */
export interface SniperCounter {
  side: SideId;
  hex: HexId;
  art: string;
  /** A14.31: pinned for the rest of the Player Turn, its counter on its red-on-white side. */
  pinned: boolean;
}

/** The Sniper counters on the map (A14.2): drawn on top of their hex's stack, as a marker. */
export function sniperCounters(state: Pick<GameState, 'ext'>, sides: { side: SideId; nationality: string }[]): SniperCounter[] {
  const st = state.ext[SNIPER_EXT] as SniperState | undefined;
  const out: SniperCounter[] = [];
  for (const [side, r] of Object.entries(st?.sides ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!r.hex) continue;
    const nat = sides.find((s) => s.side === side)?.nationality ?? side;
    // A14.31: "A pinned Sniper has its counter flipped to its red-on-white side" (VASL's generic pinned Sniper face).
    out.push({ side, hex: r.hex, art: r.pinned ? 'SniperBS' : `sniper-${nat}`, pinned: !!r.pinned });
  }
  return out;
}

/** The SAN as the HUD shows it: the card's and the current one (A14.1, A14.4). */
export function sanShown(env: QueryEnv, side: SideId): { printed: number | undefined; now: number | undefined; sniper: boolean } {
  return { printed: printedSan(env, side), now: currentSan(env, side), sniper: hasSniper(env, side) };
}

/** The HUD's SAN tooltip (A14.01, A14.1). */
export function sanTitle(printed: number | undefined, now: number | undefined, fullAsl: boolean): string {
  if (printed === undefined) return t('game.sniper.sanNone');
  if (!fullAsl) return t('game.sniper.san', { san: printed });
  if (printed < 2) return t('game.sniper.sanBelow2', { san: printed });
  if (now !== undefined && now < 2) return t('game.sniper.sanRemoved', { now, printed });
  if (now !== undefined && now !== printed) return t('game.sniper.sanActiveReduced', { now, printed });
  return t('game.sniper.sanActive', { san: now ?? printed });
}

export interface SniperPlaceUi {
  /** Whether the viewer places the counter now. */
  mine: boolean;
  /** The action that answers: the placement before play, or the repositioning after a forfeit (A14.2). */
  action: 'sniper.place' | 'sniper.reposition';
  /** The hexes the counter may go in (the placer's own). */
  lit: HexId[];
  /** How many enemy-occupied hexes each lit hex reaches (A14.2's "≥ six ... if possible"). */
  need: number;
  /** The lit hex pointed at or chosen, whose reach is shown. */
  focus: HexId | null;
  /** The enemy-occupied hexes within six hexes of `focus`. */
  reach: HexId[];
  /** The hexes exactly six hexes from `focus`: the edge of its reach. */
  edge: HexId[];
  /** The placing handle, on the chosen hex. */
  confirm: { hex: HexId; hint: string } | null;
  /** The read-only line for the panel. */
  note: string;
}

/**
 * The placement decision as a seat sees it (A14.2), before play or when repositioning after a forfeited effective dr
 * ("within the same placement requirements"). The placer: the lit hexes (from his own view, as the engine works them
 * out), the reach of the one pointed at or chosen, and the handle that places it. The other seat: who is placing.
 */
export function sniperPlaceUi(env: QueryEnv, decision: Decision | null | undefined, viewer: SideId | null, chosen: HexId | null, hover: HexId | null, label: (h: HexId) => string = (h) => h): SniperPlaceUi | null {
  if (decision?.kind !== SNIPER_PLACE_DECISION && decision?.kind !== SNIPER_REPOSITION_DECISION) return null;
  const moving = decision.kind === SNIPER_REPOSITION_DECISION;
  const action = moving ? 'sniper.reposition' : 'sniper.place';
  const who = statics(env).scenario.sides.find((s) => s.side === decision.owner)?.name ?? decision.owner;
  if (viewer !== decision.owner) {
    const note = t(moving ? 'game.sniper.otherRepositions' : 'game.sniper.otherPlaces', { side: who });
    return { mine: false, action, lit: [], need: 0, focus: null, reach: [], edge: [], confirm: null, note };
  }
  const map = statics(env).map;
  const { hexes, need } = sniperPlacement(env, decision.owner);
  const lit = new Set(hexes);
  const pick = chosen && lit.has(chosen) ? chosen : null;
  const focus = hover && lit.has(hover) ? hover : pick;
  const enemy = [...sniperView(env, decision.owner).enemy];
  const reach = focus ? enemy.filter((h) => map.distance(focus, h) <= SNIPER_REACH).sort() : [];
  const count = (h: HexId) => enemy.filter((e) => map.distance(h, e) <= SNIPER_REACH).length;
  const edge = focus ? [...map.hexes()].map((h) => h.id).filter((h) => map.distance(focus, h) === SNIPER_REACH).sort() : [];
  // A14.2: within six hexes of as many enemy-occupied hexes as possible, up to six.
  const rule = need === 0 ? t('game.sniper.ruleAny') : t(need < 6 ? 'game.sniper.ruleMost' : 'game.sniper.rule', { count: need });
  return {
    mine: true,
    action,
    lit: hexes,
    need,
    focus,
    reach,
    edge,
    confirm: pick ? { hex: pick, hint: t(moving ? 'game.sniper.moveConfirm' : 'game.sniper.placeConfirm', { hex: label(pick), count: count(pick) }) } : null,
    note: t(moving ? 'game.sniper.moveNote' : 'game.sniper.placeNote', { rule }),
  };
}

/** One handle of a Sniper target choice, on the map at `hex`. */
export interface SniperChoiceHandle {
  choice: string;
  hex: HexId;
  glyph: string;
  tag: string;
  hint: string;
}
export interface SniperChoiceUi {
  mine: boolean;
  step: 'hex' | 'location' | 'pick' | 'tie';
  /** Step `hex`: the equidistant hexes tied at the lowest TEM, lit; a click chooses one (A14.21). */
  lit: HexId[];
  /** The other steps: a handle per choice at the target hex. */
  handles: SniperChoiceHandle[];
  /** The read-only line for the panel, for either seat. */
  note: string;
}

/**
 * A Sniper target by its public token (A14.2, A14.23), as a handle or a line names it. The enemy Sniper counter (A14.31) is
 * named by its side when the attacking side is given (a spectator, or the other seat in hotseat, reads whose it is).
 */
export function sniperTargetName(env: QueryEnv, token: string, attacker?: SideId): string {
  if (token === 'sniper') return enemySniperName(env, attacker);
  if (token === 'cz') return t('game.sniper.czStack');
  if (token === SNIPER_RANDOM) return t('game.sniper.randomSelection');
  if (token.startsWith('cz:')) return t('game.sniper.concealedUnit', { n: token.slice(3) });
  if (token.startsWith('u:')) return t('game.sniper.unseenUnit', { n: token.slice(2) });
  const p = env.state.pieces[token];
  return p ? pieceLabel(env, p) : token;
}

/** The Sniper counter of the side `attacker` attacks: "the German Sniper" (without a side, "the enemy Sniper"). */
export function enemySniperName(env: QueryEnv, attacker?: SideId | null): string {
  const enemy = attacker ? statics(env).scenario.sides.find((s) => s.side !== attacker) : undefined;
  return enemy ? t('game.sniper.sideSniper', { side: enemy.name }) : t('game.sniper.enemySniper');
}

/**
 * A unit a Sniper attack hit, named as it was when hit (`def`: its counter then, ASLRB A14.3): a squad later Reduced by a
 * LLMC is still the squad that was broken. Without `def`, as it stands now.
 */
export function sniperUnitName(env: QueryEnv, unit: string, def?: string): string {
  const p = env.state.pieces[unit];
  if (!p) return unit;
  return pieceLabel(env, def && env.statics && (statics(env).counters as Record<string, unknown>)[def] ? { ...p, defId: def } : p);
}

const locName = (loc: string, label: (h: HexId) => string) => {
  const hex = label(hexOfLoc(loc));
  const level = levelOfLoc(loc);
  if (level) return t('game.sniper.locLevel', { hex, level });
  return loc.includes(':') ? t('game.sniper.locNamed', { hex, name: loc.slice(loc.indexOf(':') + 1) }) : t('game.sniper.locGround', { hex });
};

/**
 * The Sniper player's choices of an attack's target (A14.2, A14.21) as a seat sees them: the tied hexes lit (A14.21), or
 * handles at the target hex for a Location (A14.2), the enemy Sniper or a CE crew before Random Selection (A14.2 EXC), and
 * the targets tied in Random Selection ("concealed unit 1/2" for a "?" stack's, A14.23). The other seat: a note only.
 */
export function sniperChoiceUi(env: QueryEnv, decision: Decision | null | undefined, viewer: SideId | null, label: (h: HexId) => string = (h) => h): SniperChoiceUi | null {
  if (decision?.kind !== SNIPER_CHOICE_DECISION) return null;
  const cur = (env.state.ext[SNIPER_EXT] as SniperState | undefined)?.current;
  if (!cur) return null;
  const who = statics(env).scenario.sides.find((s) => s.side === decision.owner)?.name ?? decision.owner;
  const mine = viewer === decision.owner;
  const at = label(cur.hex);
  const what =
    cur.step === 'hex'
      ? t('game.sniper.whatHex', { hexes: cur.choices.map(label).join(', ') })
      : cur.step === 'location'
        ? t('game.sniper.whatLocation', { hex: at })
        : cur.step === 'pick'
          ? t('game.sniper.whatPick', { location: locName(cur.loc!, label) })
          : t('game.sniper.whatTied');
  if (!mine) return { mine, step: cur.step, lit: [], handles: [], note: t('game.sniper.otherChooses', { side: who, what }) };
  // The tied hexes lit, each with a handle of its own over its counters (as the Search's hexes are), so a busy hex is found.
  if (cur.step === 'hex')
    return {
      mine,
      step: cur.step,
      lit: [...cur.choices],
      handles: cur.choices.map((h) => ({ choice: h, hex: h as HexId, glyph: '◎', tag: t('game.sniper.attackTag'), hint: t('game.sniper.attacksHex', { hex: label(h as HexId) }) })),
      note: t('game.sniper.chooseHex', { what }),
    };
  const handles: SniperChoiceHandle[] = cur.choices.map((c) => {
    if (cur.step === 'location') return { choice: c, hex: cur.hex, glyph: '▤', tag: levelOfLoc(c) ? t('game.sniper.levelTag', { level: levelOfLoc(c) }) : c.includes(':') ? c.slice(c.indexOf(':') + 1).toUpperCase() : t('game.sniper.groundTag'), hint: t('game.sniper.attack', { target: locName(c, label) }) };
    if (c === SNIPER_RANDOM) return { choice: c, hex: cur.hex, glyph: '⚄', tag: t('game.sniper.randomTag'), hint: t('game.sniper.randomHint') };
    const name = sniperTargetName(env, c, decision.owner);
    return { choice: c, hex: cur.hex, glyph: '◎', tag: name.toUpperCase(), hint: cur.step === 'pick' ? t('game.sniper.attack', { target: name }) : t('game.sniper.tiedTakes', { target: name }) };
  });
  return { mine, step: cur.step, lit: [], handles, note: t('game.sniper.choose', { what }) };
}

/** A standing order of a Sniper window, as a toggle on a Sniper counter's wheel. */
export interface SniperOrderEntry {
  /** The side whose order it is. */
  side: SideId;
  label: string;
  active: boolean;
  /** Why it does not apply now (the entry is greyed with it), or null. */
  disabled: string | null;
  hint: string;
  patch: CzOrders;
}

const orderOf = (prefs: CzPrefs, f: 'sniperForfeit' | 'sniperReveal' | 'sniperCheck'): boolean => prefs.orders?.[CZ_SIDE_KEY]?.[f] ?? CZ_ORDER_DEFAULTS[f];

/** Whether `side` holds a Fortification the enemy has not been shown (A12.33): its reveal could count for a Sniper (A14.21). */
function hiddenFortificationOf(env: QueryEnv, side: SideId): boolean {
  if (fortCounters(env).some((c) => c.side === side && c.hidden && !c.revealed && (c.kind === 'foxhole' || c.kind === 'trench' || c.kind === 'ditch' || c.kind === 'pillbox'))) return true;
  const st = fortifiedState(env);
  if (!st || st.side !== side) return false;
  return st.locations ? st.locations.some((l) => !(st.revealedLocs ?? []).includes(l)) : st.buildings.some((b) => !st.revealed.includes(b));
}

/**
 * The standing orders a player reaches on a Sniper counter's wheel (A14.2, A14.21, A14.4), for the sides he plays:
 * - on his own Sniper's counter, "Forfeit an effective dr to reposition" (the `sniperForfeit` window; default off: attack);
 * - on the enemy Sniper's counter, the orders of the side it attacks: "Reveal hidden Fortifications for its Alternate Target"
 *   (`sniperReveal`; default off) and "Sniper Check with every eligible unit" (`sniperCheck`; default off; the Check is put
 *   to him each time, the order answers a window he lets close).
 * Each is greyed with the reason when it cannot apply now. Spectators get none.
 */
export function sniperOrderEntries(env: QueryEnv, hex: HexId, mySides: SideId[], prefs: (side: SideId) => CzPrefs): SniperOrderEntry[] {
  const out: SniperOrderEntry[] = [];
  const sides = statics(env).scenario.sides;
  for (const c of sniperCounters(env.state, sides)) {
    if (c.hex !== hex) continue;
    if (mySides.includes(c.side)) {
      const on = orderOf(prefs(c.side), 'sniperForfeit');
      const pinned = sniperPinned(env, c.side);
      out.push({
        side: c.side,
        label: t('game.sniper.forfeitOrder'),
        active: on,
        disabled: pinned ? t('game.sniper.forfeitPinned') : null,
        hint: t(on ? 'game.sniper.forfeitOn' : 'game.sniper.forfeitOff'),
        patch: { sniperForfeit: !on },
      });
      continue;
    }
    for (const mine of mySides) {
      if (mine === c.side) continue;
      const reveal = orderOf(prefs(mine), 'sniperReveal');
      const forts = hiddenFortificationOf(env, mine);
      out.push({
        side: mine,
        label: t('game.sniper.revealOrder'),
        active: reveal,
        disabled: forts ? null : t('game.sniper.revealNone'),
        hint: t(reveal ? 'game.sniper.revealOn' : 'game.sniper.revealOff'),
        patch: { sniperReveal: !reveal },
      });
      const check = orderOf(prefs(mine), 'sniperCheck');
      out.push({
        side: mine,
        label: t('game.sniper.checkOrder'),
        active: check,
        disabled: null,
        hint: t(check ? 'game.sniper.checkOn' : 'game.sniper.checkOff'),
        patch: { sniperCheck: !check },
      });
    }
  }
  return out;
}

/** The HUD's Sniper state of a side (A14.31, A14.1): pinned this Player Turn, or its counter removed. */
export function sniperHudMark(env: QueryEnv, side: SideId): { pinned: boolean; removed: boolean } {
  const rec = (env.state.ext[SNIPER_EXT] as SniperState | undefined)?.sides[side];
  return { pinned: !!rec?.pinned && !!rec.hex, removed: !!rec && !rec.hex };
}
