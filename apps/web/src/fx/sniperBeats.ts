import type { HexId, LoggedEvent, PieceId, QueryEnv, SideId } from '@asl/engine';
import { SNIPER_BEAT_MS, SNIPER_EXT, alongGrain, isSniperRoll, hexNamer, hexOfLoc, hexsideForDr, levelOfLoc, sideNameOf, statics, type SniperBeatKind, type SniperState } from '@asl/rules';
import type { SfxName, SfxParams } from '../audio/sfx';
import type { FxLevel } from './settings';
import { sniperTargetName, sniperUnitName } from '../game/sniper';
import { t, type MessageKey } from '../i18n';

/*
 * The full ASL Sniper's sequence as the client plays it back (ASLRB A14.1–A14.4): one beat per step, in the rule's order
 * (A14.2: the Sniper dr first, then a forfeit, then the Random Location DR's direction and distance, the counter's move,
 * the target and the result, and the Sniper Check), each beat filling one line of a Sniper card and drawing its board
 * effect. The beats are built from the events a seat receives, which are public by construction (the attack's tokens, a
 * "?" stack's declared number, `effect: 'unseen'` for a target kept hidden), and each beat's length is its kind's alone, so
 * what a Dummy stack, a hidden unit or an uninspected unit hides changes neither the card, the board effects nor the
 * timing.
 */

/**
 * Each beat's length (ms) by the animation speed (Full / Fast; Off plays none), shared with the server, which puts a
 * window's fixed wait back by the beats before it (`windowLeadMs`). A full effective attack is about 8 s at Full.
 */
export { SNIPER_BEAT_MS, isSniperRoll, SNIPER_ROLL, type SniperBeatKind } from '@asl/rules';

/** One line of the Sniper card: what the step was, its dice, and what it came to. */
export interface SniperLine {
  kind: SniperBeatKind;
  label: string;
  /** The dice of the step, as shown (a coloured die marked). */
  dice?: { value: number; colored: boolean }[];
  text: string;
  tone: 'good' | 'bad' | 'neutral';
}

/** The Sniper card of one attack called for, attached below the toast of the DR that called it. */
export interface SniperCard {
  id: number;
  side: SideId;
  /** "RUSSIAN SNIPER". */
  title: string;
  /** The SAN the activating DR equalled. */
  san: number;
  /** The Sniper side's colour (CSS) and its nationality (for the side's class). */
  color: string;
  nationality: string;
  /** The lines shown so far (one per beat played). */
  lines: SniperLine[];
  /** The sequence has begun on the board (the SAN beat): the crosshair pulses. */
  live: boolean;
  /** The sequence has ended: the card is complete and the toast may fade. */
  done: boolean;
}

/** A board effect of a beat; `delay` from the beat's start (ms). */
export type SniperFx =
  /** The Sniper counter rises and glows for the whole sequence, opened by a flash; `on: false` settles it. */
  | { kind: 'sniperLift'; side: SideId; on: boolean; color: number; delay: number }
  /** A dashed line from the counter along the hex grain across `hexside` (B.8, C1.31), its hexes in `path` (null: off the map). */
  | { kind: 'sniperLine'; side: SideId; from: HexId; hexside: number; path: (HexId | null)[]; ring: boolean; color: number; delay: number }
  /** A target ring on a hex, or on a counter there. */
  | { kind: 'sniperRing'; hex: HexId; piece?: PieceId; color: number; delay: number }
  | { kind: 'text'; hex: HexId; piece?: PieceId; text: string; color: number; delay: number; big?: boolean };

export interface SniperBeat {
  kind: SniperBeatKind;
  card: SniperCard;
  line?: SniperLine;
  fx: SniperFx[];
  sounds: { name: SfxName; delay: number; params?: SfxParams }[];
  /** ms. */
  length: number;
  /** A result beat opened by its target: the effects the attack's events bring (breaks, eliminations) join it, up to its result. */
  open?: boolean;
  /** The result that completes the beat its target opened (its line and board words join that beat). */
  closes?: boolean;
  /** The SAN beat: the card goes live (the crosshair pulses). */
  live?: boolean;
  /** The last beat of the sequence: the card is complete, the counter settles and the toast may fade. */
  done?: boolean;
}

/** The colour of a side's Sniper, by its nationality (the HUD's side colours). */
const NATION_COLOR: Record<string, string> = { ge: '#86acd0', ru: '#d0a24e', am: '#9cbb4e', br: '#d9c38a', al: '#8fb36a', it: '#aab4ba', ja: '#e9c22a' };
const BRASS = '#c9a24a';
const hexNum = (css: string) => parseInt(css.slice(1), 16);

/** The events of a sequence after its Sniper dr (A14.2–A14.4). */
const SEQUENCE_EVENTS = new Set(['asl.sniper.forfeit', 'asl.sniper.located', 'asl.sniper.moved', 'asl.sniper.noEligible', 'asl.sniper.compared', 'asl.sniper.declared', 'asl.sniper.selection', 'asl.sniper.target', 'asl.sniper.tieDr', 'asl.sniper.result', 'asl.sniper.noTarget', 'asl.sniper.check']);


const EFFECT_TEXT = {
  eliminated: { text: 'fx.sniperBeats.effectEliminated', tone: 'bad' },
  wounded: { text: 'fx.sniperBeats.effectWounded', tone: 'bad' },
  broken: { text: 'fx.sniperBeats.effectBroken', tone: 'bad' },
  reduced: { text: 'fx.sniperBeats.effectReduced', tone: 'bad' },
  pinned: { text: 'fx.sniperBeats.effectPinned', tone: 'bad' },
  stun: { text: 'fx.sniperBeats.effectStun', tone: 'bad' },
  STUN: { text: 'fx.sniperBeats.effectStunRecall', tone: 'bad' },
  none: { text: 'fx.sniperBeats.effectNone', tone: 'neutral' },
  dummy: { text: 'fx.sniperBeats.effectDummy', tone: 'neutral' },
  dummies: { text: 'fx.sniperBeats.effectDummies', tone: 'neutral' },
  unseen: { text: 'fx.sniperBeats.effectUnseen', tone: 'neutral' },
} as const satisfies Record<string, { text: MessageKey; tone: SniperLine['tone'] }>;
type EffectText = (typeof EFFECT_TEXT)[keyof typeof EFFECT_TEXT];

/** Names run into one ("A and B", "A, then B and C"), two at a time by `pair`. */
const runOn = (names: string[], pair: (first: string, next: string) => string) => (names.length ? names.reduce(pair) : '');

/**
 * Where a target token stands on the viewer's map: its unit's counter when the viewer is shown it; for an unseen unit of an
 * uninspected stack (`u:<n>`, A12.16) the stack's stand-in `?u:<owner>:<loc>`; else the hex of the Location.
 */
export function sniperTokenPlace(env: QueryEnv, sniperSide: SideId, loc: string, t: string): { hex: HexId; piece?: PieceId } {
  const hex = hexOfLoc(loc) as HexId;
  if (t.startsWith('u:')) {
    const owner = env.state.sides.find((s) => s !== sniperSide);
    const standIn = owner ? `?u:${owner}:${loc}` : '';
    return env.state.pieces[standIn] ? { hex, piece: standIn } : { hex };
  }
  if (t !== 'sniper' && t !== 'cz' && !t.startsWith('cz:') && env.state.pieces[t]) return { hex, piece: t };
  return { hex };
}

/** The hexes `n` hexes out from `from` along the grain across hexside `k` (1..n; null where off the map). */
export function grainPath(env: QueryEnv, from: HexId, k: number, n: number): (HexId | null)[] {
  const map = statics(env).map as unknown as { hex(id: HexId): { cube: { q: number; r: number; s: number } } | undefined; atCube?(c: { q: number; r: number; s: number }): { id: HexId } | undefined };
  const origin = map.hex(from)?.cube;
  if (!origin) return [];
  return Array.from({ length: n }, (_, i) => map.atCube?.(alongGrain(origin, k, i + 1))?.id ?? null);
}

const die = (value: number, colored = false) => ({ value, colored });
/** A SAN reduced by the Sniper's elimination (A14.4); below 2 the counter is removed (A14.1). */
const sanText = (san: number) => ` · ${san < 2 ? t('fx.sniperBeats.sanRemoved', { san }) : t('fx.sniperBeats.sanNow', { san })}`;

/**
 * The beats of the Sniper sequences in a seat's event stream, kept across batches: a sequence paused for a decision (the
 * Location, a pick, a tie, an equidistant hex) carries on in the batch after it. `feed` takes every event in order.
 */
export class SniperTimeline {
  private queue: SniperCard[] = [];
  private current: SniperCard | null = null;
  /** The last result or Check line, so a DM (A10.62) or a SAN reduction (A14.4) that follows joins it. */
  private lastLine: SniperLine | null = null;
  /** The enemy Sniper counter eliminated by the attack being resolved (A14.4): its SAN, said on that attack's result line. */
  private sanAfterResult: number | null = null;
  private dice: number[] = [];
  private nextId = 1;
  /** A unit's name as it stood at this point of the batch (the caller's), else as it stands now. */
  private unitName: ((id: PieceId) => string) | undefined;
  private name(env: QueryEnv, t: string): string {
    return this.unitName && env.state.pieces[t] ? this.unitName(t) : sniperTargetName(env, t, this.current?.side);
  }

  reset() {
    this.queue = [];
    this.current = null;
    this.lastLine = null;
    this.sanAfterResult = null;
    this.dice = [];
  }

  /** The card of the sequence playing now, if any. */
  get playing(): SniperCard | null {
    return this.current;
  }

  private card(env: QueryEnv, side: SideId, san: number): SniperCard {
    const nationality = statics(env).scenario.sides.find((s) => s.side === side)?.nationality ?? side;
    return { id: this.nextId++, side, title: t('fx.sniperBeats.title', { side: sideNameOf(env, side).toUpperCase() }), san, color: NATION_COLOR[nationality] ?? BRASS, nationality, lines: [], live: false, done: false };
  }

  private beat(env: QueryEnv, level: FxLevel, kind: SniperBeatKind, card: SniperCard, line: Omit<SniperLine, 'kind'> | null, extra: Partial<SniperBeat> = {}): SniperBeat {
    return { kind, card, ...(line ? { line: { kind, ...line } } : {}), fx: [], sounds: [], length: SNIPER_BEAT_MS[level][kind], ...extra };
  }

  private finish(env: QueryEnv, level: FxLevel, card: SniperCard): SniperBeat {
    if (this.current === card) this.current = null;
    this.lastLine = null;
    return this.beat(env, level, 'end', card, null, { done: true, fx: [{ kind: 'sniperLift', side: card.side, on: false, color: hexNum(card.color), delay: 0 }] });
  }

  /**
   * The beats an event starts, and the card it creates (an activation's, to attach to the toast of the DR that called it).
   * Events of no Sniper concern return nothing; a DM placed while a result line is open joins it.
   */
  feed(env: QueryEnv, e: Pick<LoggedEvent, 'type' | 'payload'>, level: FxLevel, unitName?: (id: PieceId) => string): { beats: SniperBeat[]; card?: SniperCard; fresh?: boolean } {
    // A step of a sequence whose start this client never saw (it joined, or reloaded, while the Sniper player chose): the
    // card starts here, on a toast of its own. Its SAN beat takes no time: every screen that saw the start has played it
    // already, and a window this step leads to opens when theirs does (`presentationMs`, ASLRB A12.1 footnote 18).
    const pre: SniperBeat[] = [];
    let fresh: SniperCard | undefined;
    if (!this.current && SEQUENCE_EVENTS.has(e.type)) {
      const side = (e.payload as { side: SideId }).side;
      fresh = this.card(env, side, (env.state.ext[SNIPER_EXT] as SniperState | undefined)?.sides[side]?.san ?? 0);
      this.current = fresh;
      pre.push({ ...this.sanBeat(level, fresh), length: 0 });
    }
    this.unitName = unitName;
    const r = this.feedOne(env, e, level);
    return { beats: [...pre, ...r.beats], ...(r.card ? { card: r.card } : fresh ? { card: fresh, fresh: true } : {}) };
  }

  /** Beat 1, the SAN: the swell, the crosshair pulsing, the counter lifted. */
  private sanBeat(level: FxLevel, card: SniperCard): SniperBeat {
    const san: SniperBeat = { kind: 'san', card, fx: [{ kind: 'sniperLift', side: card.side, on: true, color: hexNum(card.color), delay: 0 }], sounds: [{ name: 'sniper.san', delay: 0 }], length: SNIPER_BEAT_MS[level].san, live: true };
    return san;
  }

  private feedOne(env: QueryEnv, e: Pick<LoggedEvent, 'type' | 'payload'>, level: FxLevel): { beats: SniperBeat[]; card?: SniperCard } {
    const p = e.payload as Record<string, unknown>;
    const hexLabel = hexNamer(env);
    const out: SniperBeat[] = [];
    const cur = this.current;
    const color = (c: SniperCard) => hexNum(c.color);
    switch (e.type) {
      case 'dice.rolled': {
        if (isSniperRoll(String(p['label'] ?? ''))) this.dice = [...((p['dice'] as number[]) ?? [])];
        return { beats: [] };
      }
      case 'piece.tagged': {
        const tags = (p['tags'] ?? {}) as Record<string, unknown>;
        // A10.62: the attack puts DM on every broken enemy unit in the Location; the result says so.
        if (this.lastLine?.kind === 'result' && tags['dm'] === true && !this.lastLine.text.includes(` · ${t('fx.sniperBeats.dm')}`)) this.lastLine.text += ` · ${t('fx.sniperBeats.dm')}`;
        return { beats: [] };
      }
      case 'asl.sniper.activated': {
        const card = this.card(env, p['side'] as SideId, p['total'] as number);
        this.queue.push(card);
        return { beats: [], card };
      }
      case 'asl.sniper.pinnedForfeit': {
        // A14.31: a pinned Sniper forfeits the attack; the SAN is still marked on its roll.
        const card = this.card(env, p['side'] as SideId, p['total'] as number);
        const b = this.beat(env, level, 'note', card, { label: t('fx.sniperBeats.pinned'), text: t('fx.sniperBeats.pinnedText'), tone: 'neutral' }, { done: true });
        b.sounds.push({ name: 'sniper.miss', delay: 0 });
        return { beats: [b], card };
      }
      case 'asl.sniper.dropped': {
        const card = this.queue.shift() ?? this.card(env, p['side'] as SideId, p['total'] as number);
        const b = this.beat(env, level, 'note', card, { label: t('fx.sniperBeats.removed'), text: t('fx.sniperBeats.removedText'), tone: 'neutral' }, { done: true });
        return { beats: [b] };
      }
      case 'asl.sniper.dr': {
        if (cur) out.push(this.finish(env, level, cur));
        const side = p['side'] as SideId;
        const card = this.queue.shift() ?? this.card(env, side, (env.state.ext[SNIPER_EXT] as SniperState | undefined)?.sides[side]?.san ?? 0);
        this.current = card;
        out.push(this.sanBeat(level, card));
        const effective = p['effective'] === true;
        const dr = p['dr'] as number;
        const b = this.beat(env, level, 'dr', card, { label: t('fx.sniperBeats.sniperDr'), dice: [die(dr)], text: effective ? t('fx.sniperBeats.effective') : t('fx.sniperBeats.noAttack'), tone: effective ? 'bad' : 'neutral' });
        b.sounds.push({ name: 'dice.roll', delay: 0 });
        if (!effective) b.sounds.push({ name: 'sniper.miss', delay: 450 });
        out.push(b);
        // A14.2: a 3 to 6 ends it.
        if (!effective) out.push(this.finish(env, level, card));
        return { beats: out };
      }
      case 'asl.sniper.forfeit': {
        if (!cur) return { beats: out };
        return { beats: [this.beat(env, level, 'forfeit', cur, { label: t('fx.sniperBeats.forfeited'), text: t('fx.sniperBeats.forfeitedText'), tone: 'neutral' })] };
      }
      case 'asl.sniper.located': {
        if (!cur) return { beats: out };
        const [white, coloured] = p['dr'] as [number, number];
        const from = p['from'] as HexId;
        const k = hexsideForDr(coloured);
        const to = (p['to'] as HexId | null) ?? null;
        const dir = this.beat(env, level, 'direction', cur, { label: t('fx.sniperBeats.direction'), dice: [die(coloured, true)], text: t('fx.sniperBeats.hexside', { hexside: coloured }), tone: 'neutral' });
        dir.sounds.push({ name: 'dice.roll', delay: 0 });
        dir.fx.push({ kind: 'sniperLine', side: cur.side, from, hexside: k, path: grainPath(env, from, k, 6), ring: false, color: color(cur), delay: 250 });
        const dist = this.beat(env, level, 'distance', cur, { label: t('fx.sniperBeats.distance'), dice: [die(white)], text: to ? t('fx.sniperBeats.distanceTo', { count: white, hex: hexLabel(to) }) : t('fx.sniperBeats.distanceOff', { count: white }), tone: 'neutral' });
        dist.fx.push({ kind: 'sniperLine', side: cur.side, from, hexside: k, path: grainPath(env, from, k, white), ring: true, color: color(cur), delay: 0 });
        if (!to) dist.fx.push({ kind: 'text', hex: from, text: t('fx.sniperBeats.offTheMap'), color: 0xd8d0b0, delay: 400 });
        return { beats: [dir, dist] };
      }
      case 'asl.sniper.moved': {
        if (!cur) return { beats: out };
        const to = p['to'] as HexId;
        if (p['reposition']) {
          const b = this.beat(env, level, 'move', cur, { label: t('fx.sniperBeats.moved'), text: t('fx.sniperBeats.movedTo', { hex: hexLabel(to) }), tone: 'neutral' });
          return { beats: [b, this.finish(env, level, cur)] };
        }
        if (p['alternate']) {
          // A14.21: no target there; the closest hex with one.
          const b = this.beat(env, level, 'move', cur, { label: t('fx.sniperBeats.noTarget'), text: t('fx.sniperBeats.nearest', { hex: hexLabel(to) }), tone: 'neutral' });
          b.fx.push({ kind: 'text', hex: p['from'] as HexId, text: t('fx.sniperBeats.noTargetNearest'), color: 0xd8d0b0, delay: 0 });
          return { beats: [b] };
        }
        return { beats: [this.beat(env, level, 'move', cur, null)] };
      }
      case 'asl.sniper.noEligible': {
        if (!cur) return { beats: out };
        const at = hexOfLoc(p['loc'] as string) as HexId;
        const b = this.beat(env, level, 'note', cur, { label: t('fx.sniperBeats.qStack'), text: t('fx.sniperBeats.noEligibleIn', { hex: hexLabel(at) }), tone: 'neutral' });
        b.fx.push({ kind: 'text', hex: at, text: t('fx.sniperBeats.noEligible'), color: 0xd8d0b0, delay: 0 });
        return { beats: [b] };
      }
      case 'asl.sniper.compared': {
        if (!cur) return { beats: out };
        const tem = p['tem'] as Record<string, number>;
        const byHex = new Map<string, number>();
        for (const [l, v] of Object.entries(tem)) byHex.set(hexOfLoc(l), Math.min(byHex.get(hexOfLoc(l)) ?? Infinity, v));
        const sign = (v: number) => `${v >= 0 ? '+' : ''}${v}`;
        const b = this.beat(env, level, 'compare', cur, { label: t('fx.sniperBeats.equidistant'), text: [...byHex].map(([h, v]) => `${hexLabel(h)} ${sign(v)}`).join(', '), tone: 'neutral' });
        for (const [h, v] of byHex) b.fx.push({ kind: 'text', hex: h as HexId, text: t('fx.sniperBeats.tem', { drm: sign(v) }), color: 0xf0cf72, delay: 0 });
        return { beats: [b] };
      }
      case 'asl.sniper.declared': {
        if (!cur) return { beats: out };
        const n = p['n'] as number;
        const at = hexOfLoc(p['loc'] as string) as HexId;
        const b = this.beat(env, level, 'note', cur, { label: t('fx.sniperBeats.qStack'), text: n ? t('fx.sniperBeats.holds', { count: n }) : t('fx.sniperBeats.dummyStack'), tone: 'neutral' });
        b.fx.push({ kind: 'text', hex: at, text: n ? t('fx.sniperBeats.nEligible', { n }) : t('fx.sniperBeats.dummyStackWord'), color: 0xd8d0b0, delay: 0, big: !n });
        return { beats: [b] };
      }
      case 'asl.sniper.selection': {
        if (!cur) return { beats: out };
        const rolls = p['rolls'] as { target: string; dr: number }[];
        const chosen = p['chosen'] as string[];
        const b = this.beat(env, level, 'note', cur, { label: t('fx.sniperBeats.randomSelection'), text: t('fx.sniperBeats.selection', { rolls: rolls.map((r) => `${this.name(env, r.target)} ${r.dr}`).join(', '), chosen: runOn(chosen.map((x) => this.name(env, x)), (first, next) => t('fx.sniperBeats.and', { first, next })) }), tone: 'neutral' });
        b.sounds.push({ name: 'dice.roll', delay: 0 });
        return { beats: [b] };
      }
      case 'asl.sniper.target': {
        if (!cur) return { beats: out };
        const loc = p['loc'] as string;
        const targets = p['targets'] as string[];
        const first = targets[0]!;
        const names = runOn(targets.map((x) => this.name(env, x)), (first, next) => t('fx.sniperBeats.then', { first, next }));
        const text = levelOfLoc(loc) ? t('fx.sniperBeats.targetAtLevel', { hex: hexLabel(hexOfLoc(loc)), level: levelOfLoc(loc), targets: names }) : t('fx.sniperBeats.targetAt', { hex: hexLabel(hexOfLoc(loc)), targets: names });
        const b = this.beat(env, level, 'target', cur, { label: t('fx.sniperBeats.target'), text, tone: 'neutral' });
        const at = sniperTokenPlace(env, cur.side, loc, first);
        b.fx.push({ kind: 'sniperRing', hex: at.hex, ...(at.piece ? { piece: at.piece } : {}), color: color(cur), delay: 0 });
        out.push(b, this.openResult(level, cur));
        return { beats: out };
      }
      case 'asl.sniper.tieDr': {
        if (!cur) return { beats: out };
        const effective = p['effective'] === true;
        const target = p['target'] as string;
        const b = this.beat(env, level, 'dr', cur, { label: t('fx.sniperBeats.newSniperDr'), dice: [die(p['dr'] as number)], text: effective ? t('fx.sniperBeats.tieEffective', { unit: this.name(env, target) }) : t('fx.sniperBeats.tieNoEffect', { unit: this.name(env, target) }), tone: effective ? 'bad' : 'neutral' });
        b.sounds.push({ name: 'dice.roll', delay: 0 });
        if (!effective) b.sounds.push({ name: 'sniper.miss', delay: 450 });
        out.push(b);
        if (effective) out.push(this.openResult(level, cur));
        return { beats: out };
      }
      case 'asl.sniper.result': {
        if (!cur) return { beats: out };
        // The owner of a target kept unseen is told its true result (`own`, his alone); every other viewer the public one.
        const own = p['own'] as { unit: string; def: string; effect: string } | undefined;
        const known = (EFFECT_TEXT as Partial<Record<string, EffectText>>)[own?.effect ?? (p['effect'] as string)];
        const effect = known ? { text: t(known.text), tone: known.tone } : { text: String(own?.effect ?? p['effect']).toUpperCase(), tone: 'bad' as const };
        const target = p['target'] as string;
        const unit = own?.unit ?? (p['unit'] as string | undefined);
        // Named as it was when hit (A14.3), not as a later LLMC left it.
        const def = own?.def ?? (p['def'] as string | undefined);
        const name = unit && env.state.pieces[unit] ? sniperUnitName(env, unit, def) : this.name(env, target);
        const kept = own && p['effect'] === 'unseen';
        const line: SniperLine = { kind: 'result', label: t('fx.sniperBeats.result'), dice: [die(p['dr'] as number)], text: kept ? t('fx.sniperBeats.resultKept', { unit: name, effect: effect.text }) : t('fx.sniperBeats.resultText', { unit: name, effect: effect.text }), tone: effect.tone };
        this.lastLine = line;
        if (this.sanAfterResult !== null) {
          line.text += sanText(this.sanAfterResult);
          this.sanAfterResult = null;
        }
        const at = unit && env.state.pieces[unit] ? { hex: hexOfLoc(p['loc'] as string) as HexId, piece: unit } : sniperTokenPlace(env, cur.side, p['loc'] as string, target);
        // The result beat is the one the target opened: it takes the line, the shot and the word on the board.
        const fx: SniperFx[] = [{ kind: 'text', hex: at.hex, ...(at.piece ? { piece: at.piece } : {}), text: effect.text, color: effect.tone === 'bad' ? 0xff8a65 : 0xd8d0b0, delay: 300, big: effect.tone === 'bad' }];
        return { beats: [{ kind: 'result', card: cur, line, fx, sounds: [], length: SNIPER_BEAT_MS[level].result, closes: true }] };
      }
      case 'asl.sniper.noTarget': {
        if (!cur) return { beats: out };
        const b = this.beat(env, level, 'note', cur, { label: t('fx.sniperBeats.noTarget'), text: t('fx.sniperBeats.noTargetOnMap'), tone: 'neutral' });
        return { beats: [b, this.finish(env, level, cur)] };
      }
      case 'asl.sniper.check': {
        if (!cur) return { beats: out };
        const dice = this.dice.length === 2 ? this.dice : [];
        const final = p['final'] as number | undefined;
        const drm = p['drm'] as number | undefined;
        const result = p['result'] as string;
        const sum = final !== undefined && drm ? `${p['dr']} ${drm < 0 ? '−' : '+'} ${Math.abs(drm)} = ${final}` : `${p['dr']}`;
        const b = this.beat(env, level, 'check', cur, { label: t('fx.sniperBeats.sniperCheck'), ...(dice.length ? { dice: [die(dice[1]!, true), die(dice[0]!)] } : {}), text: result === 'eliminated' ? t('fx.sniperBeats.checkEliminated', { roll: sum }) : result === 'pinned' ? t('fx.sniperBeats.checkPinned', { roll: sum }) : t('fx.sniperBeats.checkNoEffect', { roll: sum }), tone: result === 'none' ? 'neutral' : 'good' });
        b.sounds.push({ name: 'dice.roll', delay: 0 }, { name: result === 'eliminated' ? 'hit.kia' : result === 'pinned' ? 'hit.pin' : 'hit.none', delay: 500 });
        b.fx.push({ kind: 'text', hex: hexOfLoc(p['loc'] as string) as HexId, text: result === 'eliminated' ? t('fx.sniperBeats.sniperEliminated') : result === 'pinned' ? t('fx.sniperBeats.sniperPinned') : t('fx.sniperBeats.checkNoEffectWord'), color: result === 'none' ? 0xd8d0b0 : 0x9fe07a, delay: 450, big: result !== 'none' });
        this.lastLine = b.line!;
        return { beats: [b] };
      }
      case 'asl.sniper.eliminated': {
        // A14.4: the SAN goes down by one; below 2 the counter is removed (A14.1). Said on the line that did it.
        const san = p['san'] as number;
        // An attack on the counter (A14.31) records it before the attack's result: it joins that result's line.
        if (p['how'] === 'attack') this.sanAfterResult = san;
        else if (this.lastLine) this.lastLine.text += sanText(san);
        return { beats: [] };
      }
      default:
        return { beats: [] };
    }
  }

  /** The beat a target opens: the shot, then whatever the attack does to it (its events join), then its result line. */
  private openResult(level: FxLevel, card: SniperCard): SniperBeat {
    const nation = card.nationality;
    return { kind: 'result', card, fx: [], sounds: [{ name: 'sniper.shot', delay: 0, params: { nation } }], length: SNIPER_BEAT_MS[level].result, open: true };
  }

  /**
   * The batch's end: a sequence not waiting on a Sniper choice or a window (the record's `current` and `awaiting`, public)
   * has ended. Returns the beat that ends it, if any.
   */
  endBatch(env: QueryEnv, level: FxLevel): SniperBeat | null {
    const cur = this.current;
    if (!cur) return null;
    const st = env.state.ext[SNIPER_EXT] as SniperState | undefined;
    const waiting = !!(st?.current || st?.awaiting);
    if (waiting) return null;
    return this.finish(env, level, cur);
  }

}

/**
 * The beats of a whole event stream as a seat receives it, in order (the timeline a test or a replay reads): each beat's
 * kind, length, card line and sounds. Two streams a seat cannot tell apart give the same list.
 */
export function sniperBeatsOf(env: QueryEnv, events: Pick<LoggedEvent, 'type' | 'payload'>[], level: FxLevel = 'full'): SniperBeat[] {
  const t = new SniperTimeline();
  const out: SniperBeat[] = [];
  for (const e of events)
    for (const b of t.feed(env, e, level).beats) {
      const open = out[out.length - 1];
      if (b.closes && open?.open && open.card === b.card) {
        Object.assign(open, { line: b.line, fx: [...open.fx, ...b.fx], open: false });
      } else out.push(b);
    }
  const end = t.endBatch(env, level);
  if (end) out.push(end);
  return out;
}
