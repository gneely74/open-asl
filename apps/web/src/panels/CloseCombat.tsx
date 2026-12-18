import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Action, Decision, HexId, LoggedEvent, Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  ccAttackPreview,
  ccDefensiveGroup,
  ccStateOf,
  ccUnits,
  declarationOptions,
  drmNotes,
  isBroken,
  mmc,
  otherSide,
  personnelAt,
  smc,
  stackedOn,
  type AmbushRoll,
  type CcAttack,
  type CcAttackPreview,
  captureDrm,
  captureIllegal,
} from '@asl/rules';
import { playSfx } from '../audio/engine';
import { Die, displayDice } from '../fx/DiceTray';
import { counterImage } from '../game/assets';
import { hexNamer, pieceLabel } from '../game/describe';
import { ccHeroicChips, toggleHeroicIn } from '../game/heatOfBattle';
import { markerImage } from '../game/assets';
import { gurkhaHthEntry, gurkhaHthMarkers, hthCounter } from '../game/gurkha';
import { announceViews, announcedOf, keepLabel, withdrawBanner, withdrawZoneUse, withdrawers, type AnnounceView } from '../game/ccWithdrawal';
import { t, tx, type MessageKey } from '../i18n';

/*
 * The Close Combat overlay (SK1 3.8): both players watch one hex's Close Combat here, from the
 * leaders being arranged, through the ambush dice, each side dragging its units into attack
 * groups and locking them in, to the dice and their results on the counters. Everything shown is
 * read from the presented state and log (the game as far as the dice have been revealed), so the
 * two players, and a replay, see the same thing; the only local state is the draft of the
 * declaring player's groups and the drag in hand.
 */

type Order = Omit<Action, 'side' | 'decisionId'>;

interface Props {
  env: QueryEnv;
  log: LoggedEvent[];
  resolving: boolean;
  decision: Decision | undefined;
  /** The side this browser may act for now (undefined: someone else's move, or results still showing). */
  owner: SideId | undefined;
  waitingOn: SideId | undefined;
  sideName(s?: string): string;
  run(a: Order): string | null;
  check(a: Order): string | null;
  plain(m: string | null | undefined): string | null;
  animate: boolean;
  /** How long (ms) the results stay up once the hex's Close Combat is over; longer at the Slow pace. */
  linger?: number;
  /** Told whether the overlay is up (open, or lingering over its results), so the screen can hold back what would cover it. */
  onShown?(shown: boolean): void;
  /** Told while the overlay lingers over its results, so a computer opponent waits before playing on over them. */
  onLinger?(lingering: boolean): void;
  /**
   * Full ASL: the unit whose withdrawal is being placed on the map (ASLRB A11.21): the overlay steps aside to a slim bar
   * while the board lights its Locations. `onPick` starts (or, with null, cancels) the placing.
   */
  picking?: PieceId | null;
  onPick?(unit: PieceId | null, keep?: PieceId[]): void;
}

interface UnitSnap {
  id: PieceId;
  side: SideId;
  defId: string;
  label: string;
}

interface CcSession {
  hex: HexId;
  /** The seq of the state event that began this hex's Close Combat: its dice come after it. */
  openedSeq: number;
  attacker: SideId;
  units: Record<SideId, UnitSnap[]>;
  /** open → linger (results readable) → out (fading) → gone. */
  phase: 'open' | 'linger' | 'out';
}

interface UnitView extends UnitSnap {
  img: string | null;
  dead: boolean;
  reduced: boolean;
  broken: boolean;
  leader: boolean;
  stackedOn: PieceId | null;
  /** Sequential CC: this unit has made its attack already. */
  spent: boolean;
  /** Full ASL: the Location it withdrew to (ASLRB A11.2, A11.22, A11.41, A11.8), or null. */
  away: string | null;
  /** Full ASL: captured in this CC (ASLRB A20.22): a prisoner now. */
  captured?: boolean;
}

export interface Card {
  key: string;
  side: SideId;
  attackers: PieceId[];
  targets: PieceId[];
  preview: CcAttackPreview | null;
  dice?: number[];
  result?: { odds: string; drm: number; dr: number; kill: number; result: string; killLabels?: string[] };
  note?: string;
}

interface AmbushView {
  /** Each side's die, its drm and the parts that make up the drm (+1 Pinned, -1 leadership). */
  rolls: Partial<Record<SideId, { dr: number; drm: number; notes: string[] }>>;
  /** null: no ambush; undefined: the second die has not shown yet. */
  ambusher: SideId | null | undefined;
}

type Step = 'announce' | 'arrange' | 'ambush' | 'declare' | 'withdraw' | 'resolving' | 'escape' | 'escapeAttack' | 'captureChoice' | 'guardChoice';

interface View {
  hex: HexId;
  attacker: SideId;
  defender: SideId;
  step: Step;
  /** Whose decision it is (arrange / declare), when there is one for this hex. */
  acting?: SideId;
  sequential: boolean;
  ambush: AmbushView | null;
  roster: Record<SideId, UnitView[]>;
  /** Declared and resolved attacks, the side that goes first listed first. */
  cards: Card[];
  order: SideId[];
  melee: boolean;
}

/** How long the results stay up once the hex's Close Combat is over, for both players to read (Close dismisses it sooner). */
const LINGER = 7000;
const FADE = 450;

/** The odds column as the QRDC prints it: "3-2". */
const oddsLabel = (odds: string | null) => (odds ? odds.replace(':', '-') : '—');
/** A result card's odds column: an attack on a vehicle logs its CCV there ("CCV 3"). */
const oddsText = (odds: string) => (odds.startsWith('CCV ') ? t('panels.closeCombat.ccv', { ccv: odds.slice(4) }) : oddsLabel(odds));
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const shortLabel = (env: QueryEnv, p: Piece | undefined) => pieceLabel(env, p).replace(/^\S+ /, '');

const RESULT_TEXT = {
  eliminated: 'panels.closeCombat.eliminated',
  'casualty reduction': 'panels.closeCombat.casualtyReduction',
  'no effect': 'panels.closeCombat.noEffect',
  immobilized: 'panels.closeCombat.immobilized',
} as const satisfies Record<string, MessageKey>;
const resultText = (result: string) => (result in RESULT_TEXT ? t(RESULT_TEXT[result as keyof typeof RESULT_TEXT]) : result);
/** An attack on a vehicle (`sk3.cc.vsVehicle`) as a result card reads it: its CCV in place of the odds column. */
const VS_VEHICLE_RESULT: Record<string, string> = { eliminated: 'eliminated', immobilized: 'immobilized', casualtyReduction: 'casualty reduction', none: 'no effect' };

// ------------------------------------------------------------------ session: when the overlay is up and what it remembers

/** Where in the log this hex's Close Combat began (the first arrange step of `beginHex`). */
function openedSeqOf(log: LoggedEvent[], hex: HexId, fallback: number): number {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!;
    if (e.type !== 'sk1.cc.state') continue;
    const st = (e.payload as { state: { hex?: HexId; step?: string; arranged?: SideId[] } | null }).state;
    if (st?.hex === hex && st.step === 'arrange' && (st.arranged?.length ?? 0) === 0) return e.seq;
  }
  return fallback;
}

function useCcSession(env: QueryEnv, log: LoggedEvent[], animate: boolean, linger: number): { session: CcSession | null; dismiss(): void } {
  const [session, setSession] = useState<CcSession | null>(null);
  // A game that ends (a concession, say) with a Close Combat still open lets the overlay go.
  const hex = env.state.result ? undefined : ccStateOf(env)?.hex;
  const seq = env.state.seq;
  useEffect(() => {
    // An undo (or an online rollback) to before the overlay opened: nothing to linger over.
    if (session && seq < session.openedSeq) {
      setSession(null);
      return;
    }
    if (session?.phase === 'open' && session.hex !== hex) {
      setSession({ ...session, phase: 'linger' });
      return;
    }
    if (!session && hex) {
      const sides = env.state.sides;
      const units = Object.fromEntries(
        sides.map((side) => [side, ccUnits(env, hex, side).map((p) => ({ id: p.id, side, defId: p.defId, label: shortLabel(env, p) }))]),
      ) as Record<SideId, UnitSnap[]>;
      setSession({ hex, openedSeq: openedSeqOf(log, hex, seq), attacker: env.state.attacker, units, phase: 'open' });
    }
  }, [session, hex, seq, env, log]);
  useEffect(() => {
    if (session?.phase === 'linger') {
      const t = setTimeout(() => setSession((s) => (s === session ? { ...s, phase: 'out' } : s)), animate ? linger : 0);
      return () => clearTimeout(t);
    }
    if (session?.phase === 'out') {
      const t = setTimeout(() => setSession((s) => (s === session ? null : s)), animate ? FADE : 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [session, animate, linger]);
  const dismiss = useCallback(() => setSession((s) => (s?.phase === 'linger' ? { ...s, phase: 'out' } : s)), []);
  return { session, dismiss };
}

// ------------------------------------------------------------------ view: the hex's Close Combat as far as it has been revealed

type CcSlice = NonNullable<ReturnType<typeof ccStateOf>>;

function buildView(session: CcSession, here: CcSlice, env: QueryEnv, log: LoggedEvent[], decision: Decision | undefined): View {
  const { hex, attacker } = session;
  const defender = otherSide(env.state, attacker);
  // Full ASL: an escape or a capture choice names its Location `loc` (ASLRB A20.55, A20.22).
  const forHex = decision && (decision.data?.['hex'] ?? decision.data?.['loc']) === hex ? decision : undefined;
  const sequential = here.step === 'sequential' || !!forHex?.data?.['sequential'];

  // Units: the snapshot, plus anyone who joined since (a field-promoted leader), as they stand now.
  const roster = {} as Record<SideId, UnitView[]>;
  const toView = (u: UnitSnap): UnitView => {
    const p = env.state.pieces[u.id];
    // A unit that withdrew (full ASL) is on the map elsewhere: gone from the CC, not dead.
    const loc = p?.loc.kind === 'hex' ? (p.loc.level ? `${p.loc.hex}:${p.loc.level}` : p.loc.hex) : null;
    const away = loc && p!.loc.kind === 'hex' && p!.loc.hex !== hex && !p!.loc.sub ? loc : null;
    const dead = !p || p.loc.kind !== 'hex' || p.loc.hex !== hex;
    // Full ASL: captured in this CC (ASLRB A20.22): a prisoner now, shown with its prisoner face.
    const captured = !!p && p.loc.kind === 'guarded';
    const broken = !!p && isBroken(p);
    const defId = p?.defId ?? u.defId;
    return {
      ...u,
      label: p ? shortLabel(env, p) : u.label,
      img: counterImage(defId, broken || captured),
      captured,
      dead,
      reduced: !!p && p.defId !== u.defId,
      broken,
      leader: !!p && !!smc(env, p),
      stackedOn: p && !dead ? stackedOn(env, p) : null,
      spent: !!here.attacked?.includes(u.id),
      away,
    };
  };
  for (const side of env.state.sides) {
    const known = new Set(session.units[side]?.map((u) => u.id));
    const extra = ccUnits(env, hex, side).filter((p) => !known.has(p.id)).map((p) => ({ id: p.id, side, defId: p.defId, label: shortLabel(env, p) }));
    roster[side] = [...(session.units[side] ?? []), ...extra].map(toView);
  }

  // The ambush dice, one per side, as revealed; the verdict once the declarations have begun.
  // The drm is the one the rules logged with the rolls, not worked out again: a unit killed in this CC since would change it.
  const after = log.filter((e) => e.seq > session.openedSeq);
  const logged = after.flatMap((e) => (e.type === 'sk1.cc.state' ? ((e.payload as { ambush?: { rolls: AmbushRoll[] } }).ambush?.rolls ?? []) : []));
  const rolls: AmbushView['rolls'] = {};
  for (const e of after) {
    if (e.type !== 'dice.rolled') continue;
    const p = e.payload as { label: string; dice: number[] };
    for (const side of env.state.sides) {
      if (p.label !== `Ambush dr (${side}) in ${hex}`) continue;
      const mine = logged.find((r) => r.side === side);
      const drm = mine ? { value: mine.drm, notes: mine.notes } : (() => {
        const res = env.explain('cc.ambushDrm', { hex, side, units: personnelAt(env, hex, side).map((x) => x.id) }, 0);
        return { value: res.value, notes: drmNotes(res).flatMap((n) => (n.label ? [n.label] : [])) };
      })();
      rolls[side] = { dr: p.dice[0] ?? 0, drm: drm.value, notes: drm.notes };
    }
  }
  const bothRolled = env.state.sides.every((s) => rolls[s]);
  // The verdict is known once the declarations are under way (the state slice keeps `ambusher`).
  const ambush: AmbushView | null = Object.keys(rolls).length ? { rolls, ambusher: bothRolled && here.step !== 'arrange' ? (here.ambusher ?? null) : undefined } : null;

  // Attacks: each CC roll of a side pairs with its i-th attack event; the declared groups not yet rolled follow.
  const cards: Card[] = [];
  /** Leaders created by a Field Promotion in this hex's CC, and the side whose attack made them. */
  const promoted = new Map<PieceId, SideId>();
  /** When each of them was created, and when each rolled card's dice were rolled. */
  const createdAt = new Map<PieceId, number>();
  const rolledAt = new Map<Card, number>();
  const order: SideId[] = here.ambusher ? [here.ambusher, otherSide(env.state, here.ambusher)] : [attacker, defender];
  for (const side of order) {
    const rolled: { dice: number[]; seq: number }[] = [];
    const events: { attack: CcAttack; odds: string; drm: number; dr: number; kill: number; result: string; killLabels?: string[] }[] = [];
    const notes = new Map<number, string>();
    for (const e of after) {
      const p = e.payload as Record<string, unknown>;
      // An attack on a vehicle rolls under its own label (`CC ru vs <vehicle> in <hex>`), against the attackers' CCV.
      const label = String(p['label'] ?? '');
      if (e.type === 'dice.rolled' && (label === `CC ${side} in ${hex}` || (label.startsWith(`CC ${side} vs `) && label.endsWith(` in ${hex}`)))) rolled.push({ dice: p['dice'] as number[], seq: e.seq });
      else if (e.type === 'sk1.cc.attack' && p['side'] === side && p['hex'] === hex) events.push(p as unknown as (typeof events)[number]);
      else if (e.type === 'sk3.cc.vsVehicle' && p['side'] === side && p['hex'] === hex && !p['reaction']) {
        const dice = p['dice'] as number[] | undefined;
        const dr = (p['dr'] as number[] | undefined) ?? dice ?? [];
        events.push({ attack: { attackers: p['attackers'] as PieceId[], targets: [p['vehicle'] as PieceId] }, odds: `CCV ${p['ccv']}`, drm: p['drm'] as number, dr: dr.reduce((a, b) => a + b, 0), kill: (p['ccv'] as number) - 1, result: VS_VEHICLE_RESULT[p['result'] as string] ?? String(p['result']) });
      }
      // A Field Promotion goes on the card of the attack it was made for: the engine makes every one of a simultaneous
      // CC before applying any result, so it is logged among the other side's rolls too (SK1 5.3).
      else if (e.type === 'sk1.leaderCreation' && env.state.pieces[p['unit'] as PieceId]?.side === side && rolled.length > events.length) {
        const leader = p['leader'] as PieceId | null;
        notes.set(rolled.length - 1, leader ? t('panels.closeCombat.fieldPromotion', { leader: shortLabel(env, env.state.pieces[leader]) }) : t('panels.closeCombat.fieldPromotionFails'));
        if (leader) promoted.set(leader, side);
        if (leader) createdAt.set(leader, e.seq);
      }
    }
    const declared = here.declared[side] ?? [];
    const overlaps = (a: PieceId[], b: PieceId[]) => a.some((x) => b.includes(x));
    const unresolved = declared.filter((g) => !events.some((ev) => overlaps(ev.attack.attackers, g.attackers)));
    let pendingIdx = 0;
    rolled.forEach((r, i) => {
      const ev = events[i];
      const group = ev?.attack ?? unresolved[pendingIdx++];
      if (!group) return;
      const card: Card = {
        key: `${side}:${r.seq}`,
        side,
        attackers: group.attackers,
        targets: group.targets,
        preview: null,
        dice: r.dice,
        ...(ev ? { result: { odds: ev.odds, drm: ev.drm, dr: ev.dr, kill: ev.kill, result: ev.result, ...(ev.killLabels ? { killLabels: ev.killLabels } : {}) } } : {}),
        ...(notes.has(i) ? { note: notes.get(i)! } : {}),
      };
      cards.push(card);
      rolledAt.set(card, r.seq);
    });
    for (const g of unresolved.slice(pendingIdx)) {
      cards.push({ key: `${side}:${g.attackers.join('+')}`, side, attackers: g.attackers, targets: g.targets, preview: ccAttackPreview(env, hex, side, g) });
    }
  }

  // A field-promoted leader stays shown even if the CC has already killed him (he was not in the hex when it opened).
  for (const [leader, side] of promoted) {
    const p = env.state.pieces[leader];
    if (p && !roster[side]?.some((u) => u.id === leader)) roster[side] = [...(roster[side] ?? []), toView({ id: p.id, side, defId: p.defId, label: shortLabel(env, p) })];
  }
  // He also defends against the other side's attack on the MMC he is stacked with (ASLRB A18.12), which is resolved at
  // the odds with him: its result says why its odds are not the ones it was declared at. Only an attack already rolled
  // when he was created (a simultaneous CC, SK1 3.8) has him join it: after an ambush the other side declares once he is
  // there, and any attack on him is its own choice.
  for (const c of cards) {
    const joinedLate = (t: PieceId) => promoted.has(t) && promoted.get(t) !== c.side && (rolledAt.get(c) ?? Infinity) < createdAt.get(t)!;
    const joined = c.result ? c.targets.filter(joinedLate) : [];
    if (!joined.length) continue;
    const why = joined.map((l) => t('panels.closeCombat.joinsDefence', { unit: shortLabel(env, env.state.pieces[l]) })).join(' · ');
    c.note = c.note ? `${c.note} · ${why}` : why;
  }

  let step: Step = 'resolving';
  let acting: SideId | undefined;
  if (forHex?.kind === 'ccAnnounce') {
    step = 'announce';
    acting = forHex.owner;
  } else if (forHex?.kind === 'ccWithdraw') {
    step = 'withdraw';
    acting = forHex.owner;
  } else if (forHex?.kind === 'ccArrange') {
    step = 'arrange';
    acting = forHex.owner;
  } else if (forHex?.kind === 'ccDeclare') {
    step = 'declare';
    acting = forHex.owner;
  } else if (forHex?.kind === 'asl.escape') {
    step = forHex.data?.['step'] === 'attack' ? 'escapeAttack' : 'escape';
    acting = forHex.owner;
  } else if (forHex?.kind === 'asl.captureChoice') {
    step = 'captureChoice';
    acting = forHex.owner;
  } else if (forHex?.kind === 'asl.guardChoice') {
    step = 'guardChoice';
    acting = forHex.owner;
  } else if (ambush && ambush.ambusher === undefined) step = 'ambush';
  return { hex, attacker, defender, step, ...(acting ? { acting } : {}), sequential, ambush, roster, cards, order, melee: env.state.hexMarkers[hex]?.['melee'] === true };
}

/**
 * Keep each attack's card key from one render to the next. A declared attack is keyed by its attackers until it is
 * rolled, then by its roll; a new key would make React mount a fresh card, which replays its entry animation, so the
 * attacks would seem to vanish and come back with their dice. A unit attacks at most once in a hex's Close Combat, so a
 * card sharing an attacker (on the same side) with one shown before is the same attack, even if a Field Promotion has
 * since added a leader to it. A card whose dice are in but whose result is not yet applied also keeps its odds.
 */
export function keepCardKeys(prev: Card[], next: Card[]): Card[] {
  const used = new Set<string>();
  const taken = new Set(next.map((c) => c.key));
  return next.map((c, i) => {
    const before = prev.find((p) => p.side === c.side && !used.has(p.key) && p.attackers.some((a) => c.attackers.includes(a)));
    // Another card of this render may already own that key (its own, freshly built): keep this one's own then.
    let key = before && (before.key === c.key || !taken.has(before.key)) ? before.key : c.key;
    if (used.has(key)) key = `${c.key}#${i}`;
    used.add(key);
    // A roll waiting for its result keeps the odds it was declared at: they cannot be worked out again from the board,
    // where the other side's result may already have been applied (simultaneous CC, SK1 3.8).
    const preview = !c.result && !c.preview && before?.preview ? before.preview : c.preview;
    return key === c.key && preview === c.preview ? c : { ...c, key, preview };
  });
}

// ------------------------------------------------------------------ drag: a counter picked up with the pointer and dropped on a zone

interface DragOpts {
  canDrag(id: PieceId): boolean;
  onDrop(id: PieceId, zone: string | null): void;
  onTap(id: PieceId): void;
}

const zoneAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-cc-zone]')?.getAttribute('data-cc-zone') ?? null;

function useCcDrag(opts: DragOpts) {
  const [ghost, setGhost] = useState<{ id: PieceId; x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drag = useRef<{ id: PieceId; pointerId: number; x: number; y: number; moved: boolean } | null>(null);
  const latest = useRef(opts);
  latest.current = opts;
  const clear = () => {
    drag.current = null;
    setGhost(null);
    setOver(null);
  };
  const handlers = (id: PieceId) => ({
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if (e.button !== 0 || !latest.current.canDrag(id)) return;
      drag.current = { id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
        d.moved = true;
      }
      setGhost({ id, x: e.clientX, y: e.clientY });
      setOver(zoneAt(e.clientX, e.clientY));
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const moved = d.moved;
      clear();
      if (moved) latest.current.onDrop(id, zoneAt(e.clientX, e.clientY));
      else latest.current.onTap(id);
    },
    onPointerCancel: clear,
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clear();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return { handlers, ghost, over, dragging: ghost?.id };
}

// ------------------------------------------------------------------ the overlay

export function CloseCombat(props: Props) {
  const { env, log, decision, animate, linger = LINGER, onShown, onLinger } = props;
  const { session, dismiss } = useCcSession(env, log, animate, linger);
  const shown = !!session;
  useEffect(() => onShown?.(shown), [shown, onShown]);
  const lingering = !!session && session.phase !== 'open';
  useEffect(() => onLinger?.(lingering), [lingering, onLinger]);
  // The hex's slice of the CC state, kept from the last moment it was current: the last roll's
  // result is revealed together with the slice moving on (to the next hex, or cleared), and the
  // overlay still has to show it while it lingers.
  const here = ccStateOf(env);
  const lastHere = useRef<CcSlice | undefined>(undefined);
  if (session && here?.hex === session.hex) lastHere.current = here;
  const slice = lastHere.current;
  const built = useMemo(() => (session && slice ? buildView(session, slice, env, log, decision) : null), [session, slice, env, log, decision]);
  const lastCards = useRef<{ session: CcSession | null; cards: Card[] }>({ session: null, cards: [] });
  const view = useMemo(() => {
    if (!built) return null;
    const prev = lastCards.current.session?.hex === session?.hex && lastCards.current.session?.openedSeq === session?.openedSeq ? lastCards.current.cards : [];
    const cards = keepCardKeys(prev, built.cards);
    lastCards.current = { session, cards };
    return { ...built, cards };
  }, [built, session]);
  if (!session || !view) return null;
  return <Panel key={session.hex} {...props} session={session} view={view} dismiss={dismiss} />;
}

interface PanelProps extends Props {
  session: CcSession;
  view: View;
  /** Ends the linger over the results now. */
  dismiss(): void;
}

function Panel({ env, resolving, decision, owner, waitingOn, sideName, run, check, plain, animate, session, view, dismiss, picking, onPick }: PanelProps) {
  const hexLabel = hexNamer(env);
  const { hex, step, acting, sequential, roster, order } = view;
  const mine = !!owner && acting === owner && session.phase === 'open' && !resolving;
  const me = mine ? owner : undefined;
  const them = me ? otherSide(env.state, me) : undefined;
  const closing = session.phase !== 'open';
  const units = useMemo(() => new Map(env.state.sides.flatMap((s) => (roster[s] ?? []).map((u) => [u.id, u] as const))), [env.state.sides, roster]);
  const unitOf = (id: PieceId) => units.get(id);
  const [error, setError] = useState<string | null>(null);
  // Full ASL: the Gurkha player's Hand-to-Hand option at his declaration, greyed with the engine's reason (ASLRB A25.43).
  const hthAsk: Order = { type: 'cc.handToHand', hex };
  const hth = mine && step === 'declare' ? gurkhaHthEntry(env, decision, hex, check(hthAsk) ? [] : [hthAsk as Action]) : null;
  const hthOn = gurkhaHthMarkers(env.state.hexMarkers[hex]);

  // --- Full ASL: the announcement and the withdrawals (ASLRB A11.2, A11.14, A11.16, A11.22, A11.41).
  const zoneUse = mine ? withdrawZoneUse(env, decision) : null;
  const announced = announcedOf(env, hex);
  const views = useMemo(() => (me && step === 'announce' ? announceViews(env, me) : []), [env, me, step]);
  const viewOf = (id: PieceId): AnnounceView | undefined => views.find((v) => v.unit === id);
  const goers = mine ? withdrawers(env, decision) : [];
  // Full ASL escape (ASLRB A20.55): the prisoners set out to try; the units at the Kill Number of a capture (A20.22).
  const escapeReady = mine && step === 'escape' ? Object.values(env.state.pieces).filter((p) => p.side === me && p.tags['escapeFrom'] !== undefined && p.tags['escaping'] !== true).map((p) => p.id) : [];
  const choosable = mine && step === 'captureChoice' ? ((decision?.data?.['units'] as PieceId[] | undefined) ?? []) : [];
  const guardables = mine && step === 'guardChoice' ? ((decision?.data?.['candidates'] as PieceId[] | undefined) ?? []).filter((id) => !check({ type: 'prisoners.chooseGuard', to: id })) : [];
  const withdrawingNow = (id: PieceId) => announced.withdraw.includes(id) && !unitOf(id)?.dead && !unitOf(id)?.away;

  // --- the declaring player's groups, started afresh for each decision.
  const [draft, setDraft] = useState<{ decisionId: string; groups: CcAttack[]; current: number }>({ decisionId: '', groups: [{ attackers: [], targets: [] }], current: 0 });
  useEffect(() => {
    if (decision && draft.decisionId !== decision.id) setDraft({ decisionId: decision.id, groups: [{ attackers: [], targets: [] }], current: 0 });
  }, [decision, draft.decisionId]);
  const groups = draft.groups;
  const inGroup = (id: PieceId) => groups.findIndex((g) => g.attackers.includes(id) || g.targets.includes(id));
  const setGroups = (gs: CcAttack[], current = draft.current) => {
    // Empty groups go (the dashed card takes new ones); one stays when there is nothing else.
    // A heroic leader named on an attack he has left no longer uses his heroic DRM in it (ASLRB A15.21).
    const kept = gs.filter((g) => g.attackers.length + g.targets.length > 0).map((g) => (g.heroic && g.heroic.some((h) => !g.attackers.includes(h)) ? toggleHeroicIn(g, g.heroic.find((h) => !g.attackers.includes(h))!) : g));
    const list = kept.length ? kept : [{ attackers: [], targets: [] }];
    setDraft({ ...draft, groups: list, current: Math.min(current, list.length - 1) });
    setError(null);
  };
  /** The groups without `id` (a target leaves with the units that defend with it). */
  const without = (id: PieceId): CcAttack[] => {
    const u = unitOf(id);
    const mates = u && u.side === them ? ccDefensiveGroup(env, id) : [id];
    return groups.map((g) => ({ ...g, attackers: g.attackers.filter((x) => x !== id), targets: g.targets.filter((x) => !mates.includes(x)) }));
  };
  const addTo = (gs: CcAttack[], i: number, id: PieceId): CcAttack[] => {
    const u = unitOf(id);
    if (!u || u.dead) return gs;
    const out = gs.map((g) => ({ ...g, attackers: [...g.attackers], targets: [...g.targets] }));
    const g = out[i];
    if (!g) return gs;
    if (u.side === me) {
      g.attackers.push(id);
      // A leader joining MMC defends with the one he is stacked on, so that one attacks with him (SK1 3.8).
      const on = u.stackedOn;
      if (u.leader && on && g.attackers.some((x) => unitOf(x) && !unitOf(x)!.leader) && !g.attackers.includes(on) && !unitOf(on)?.dead && !unitOf(on)?.spent) {
        for (const o of out) o.attackers = o.attackers.filter((x) => x !== on);
        g.attackers.push(on);
      }
    } else if (u.side === them) {
      for (const t of ccDefensiveGroup(env, id)) {
        for (const o of out) o.targets = o.targets.filter((x) => x !== t);
        g.targets.push(t);
      }
    }
    for (const o of out) {
      o.attackers = [...new Set(o.attackers)].sort();
      o.targets = [...new Set(o.targets)].sort();
    }
    return out;
  };

  const canDrag = (id: PieceId) => {
    if (!mine || closing) return false;
    const u = unitOf(id);
    if (!u || u.dead) return false;
    if (step === 'announce') return u.side === me;
    if (step === 'withdraw') return u.side === me && goers.some((c) => c.unit === id);
    if (step === 'arrange') return u.side === me && u.leader && !u.spent;
    // Full ASL escape (ASLRB A20.55): the prisoners that may try, into the Escape zone; then their attack, as a declaration.
    if (step === 'escape') return u.side === me && escapeReady.includes(id);
    if (step !== 'declare' && step !== 'escapeAttack') return false;
    // A unit that has attacked (sequential CC with a vehicle, SK4 3.8) may not attack again, but may still be attacked.
    if (u.side === me) return !u.broken && !u.spent;
    return u.side === them;
  };
  /** A unit dropped into its side's Withdraw zone: announced (A11.2), or its withdrawal placed on the map now (A11.22, A11.41). */
  const toWithdraw = (id: PieceId) => {
    if (step === 'announce') {
      const v = viewOf(id);
      const err = run({ type: 'cc.announce', unit: id, as: 'withdraw', keep: v?.keeps[0] ?? [] });
      setError(plain(err));
      if (!err) playSfx('ui.place');
      return;
    }
    const c = goers.find((x) => x.unit === id);
    if (!c) {
      setError(t(step === 'declare' ? 'panels.closeCombat.onlyAmbusherWithdraws' : 'panels.closeCombat.mayNotWithdraw'));
      return;
    }
    setError(null);
    onPick?.(id, c.keeps?.[0]);
  };
  const drop = (id: PieceId, zone: string | null) => {
    if (!zone) return;
    const u = unitOf(id);
    if (!u) return;
    if (zone === `wd:${me}`) return toWithdraw(id);
    if (step === 'escape') {
      if (zone === `esc:${me}`) {
        const err = run({ type: 'escape.try', unit: id });
        setError(plain(err));
        if (!err) playSfx('ui.place');
      }
      return;
    }
    if (step === 'announce') {
      if (zone === `solo:${me}`) {
        const err = run({ type: 'cc.announce', unit: id, as: 'solo' });
        setError(plain(err));
        if (!err) playSfx('ui.place');
      } else if (zone === `pool:${me}` && (announced.withdraw.includes(id) || announced.solo.includes(id))) setError(plain(run({ type: 'cc.announce', unit: id, as: 'stand' })));
      return;
    }
    if (step === 'withdraw') return;
    if (step === 'arrange') {
      const m = /^stack:(.+)$/.exec(zone);
      if (m && m[1] !== id) {
        const err = run({ type: 'stack.leaderOn', leader: id, on: m[1]! });
        setError(err);
        if (!err) playSfx('ui.flip');
      }
      return;
    }
    const base = without(id);
    let m: RegExpExecArray | null;
    if (/^pool:/.test(zone)) setGroups(base);
    else if ((m = /^g:(\d+):([at])$/.exec(zone))) {
      const i = Number(m[1]);
      if ((m[2] === 'a') !== (u.side === me)) return;
      setGroups(addTo(base, i, id), i);
      playSfx('ui.place');
    } else if (zone === 'new' && !sequential) {
      const gs = [...base, { attackers: [], targets: [] }];
      setGroups(addTo(gs, gs.length - 1, id), gs.length - 1);
      playSfx('ui.place');
    }
  };
  const tap = (id: PieceId) => {
    if (mine && step === 'withdraw' && goers.some((c) => c.unit === id)) return toWithdraw(id);
    // The defender gives up one of the units at the Kill Number to the capture (ASLRB A20.22).
    if (mine && step === 'captureChoice' && choosable.includes(id)) {
      setError(plain(run({ type: 'capture.choose', unit: id })));
      return;
    }
    // The captor picks the Guard among the capturing units able to take the prisoners (ASLRB A20.5).
    if (mine && step === 'guardChoice' && guardables.includes(id)) {
      setError(plain(run({ type: 'prisoners.chooseGuard', to: id })));
      return;
    }
    if ((step !== 'declare' && step !== 'escapeAttack') || !mine) return;
    const i = inGroup(id);
    if (i >= 0) setGroups(without(id), i);
    else {
      setGroups(addTo(groups, draft.current, id));
      playSfx('ui.place');
    }
  };
  const { handlers, ghost, over, dragging } = useCcDrag({ canDrag, onDrop: drop, onTap: tap });

  const attacks = groups.filter((g) => g.attackers.length || g.targets.length);
  const escapeAttack = step === 'escapeAttack' ? attacks[0] : undefined;
  const lockErr =
    mine && step === 'declare' ? plain(check({ type: 'cc.declare', attacks })) : mine && escapeAttack ? plain(check({ type: 'escape.attack', attackers: escapeAttack.attackers, targets: escapeAttack.targets })) : null;
  const lockIn = () => {
    const err = escapeAttack ? run({ type: 'escape.attack', attackers: escapeAttack.attackers, targets: escapeAttack.targets }) : run({ type: 'cc.declare', attacks });
    setError(err);
  };
  const everyone = () => {
    const first = me ? declarationOptions(env, hex, me)[0] : undefined;
    if (first) setGroups([first], 0);
  };

  // --- what each column shows
  const sides = order;
  const unitsOf = (side: SideId) => roster[side] ?? [];
  const free = (u: UnitView) => inGroup(u.id) < 0;
  const unitCls = (u: UnitView) => `cc-unit side-${u.side}${u.away ? ' away' : u.captured ? ' captured' : u.dead ? ' dead' : ''}${u.reduced ? ' reduced' : ''}${u.spent && u.side === me ? ' spent' : ''}${canDrag(u.id) ? ' grab' : ''}${choosable.includes(u.id) || guardables.includes(u.id) ? ' choose' : ''}${dragging === u.id ? ' lifted' : ''}`;
  const unit = (u: UnitView, small = false) => (
    <button key={u.id} type="button" className={`${unitCls(u)}${small ? ' small' : ''}`} data-cc-unit={u.id} title={viewOf(u.id)?.withdrawWhy ? t('panels.closeCombat.unitWhy', { unit: u.label, why: String(plain(viewOf(u.id)!.withdrawWhy)) }) : u.label} {...handlers(u.id)}>
      {u.img ? <img src={u.img} alt={u.label} draggable={false} /> : <i>{u.label}</i>}
      <small>{u.label}</small>
      {u.away && <small className="cc-tag">{t('panels.closeCombat.withdrewTo', { hex: hexLabel(u.away) })}</small>}
      {u.captured && <small className="cc-tag">{t('panels.closeCombat.captured')}</small>}
      {withdrawingNow(u.id) && <small className="cc-tag">{t(announced.forced.includes(u.id) ? 'panels.closeCombat.mustWithdraw' : 'panels.closeCombat.withdrawing')}</small>}
      {announced.solo.includes(u.id) && !u.dead && <small className="cc-tag">{t('panels.closeCombat.attacksAlone')}</small>}
    </button>
  );
  const chips = (ids: PieceId[], small = true) => ids.map((id) => unitOf(id)).filter((u): u is UnitView => !!u).map((u) => unit(u, small));
  /** A side's units not in a group: MMC with the leaders stacked on them, then the rest. */
  const pool = (side: SideId) => {
    const units = unitsOf(side);
    // Announced units sit in their Withdraw (or solo) zone while the announcement goes on.
    const shown = mine && (step === 'declare' || step === 'escapeAttack') && (side === me || side === them) ? units.filter(free) : step === 'announce' ? units.filter((u) => !announced.withdraw.includes(u.id) && !announced.solo.includes(u.id)) : units;
    const mmcs = shown.filter((u) => !u.leader);
    const riders = (m: UnitView) => shown.filter((u) => u.leader && u.stackedOn === m.id);
    const loose = shown.filter((u) => u.leader && !mmcs.some((m) => m.id === u.stackedOn));
    const arranging = mine && step === 'arrange' && side === me;
    const zone = `pool:${side}`;
    return (
      <div key={side} className={`cc-pool side-${side}${over === zone ? ' over' : ''}`} data-cc-zone={zone}>
        <div className="cc-col-head">
          <span className="cw">{sideName(side)}</span>
          <span className="ct">{t(side === view.attacker ? 'panels.closeCombat.attacker' : 'panels.closeCombat.defender')}</span>
        </div>
        <div className="cc-stacks">
          {mmcs.map((m) => (
            <div key={m.id} className={`cc-stack${arranging ? ' target' : ''}${over === `stack:${m.id}` ? ' over' : ''}`} {...(arranging ? { 'data-cc-zone': `stack:${m.id}` } : {})}>
              {unit(m)}
              {riders(m).map((l) => unit(l))}
            </div>
          ))}
          {loose.length > 0 && (
            <div className="cc-stack">
              {loose.map((l) => unit(l))}
            </div>
          )}
          {shown.length === 0 && <div className="cc-empty">{t(units.length ? 'panels.closeCombat.allCommitted' : 'panels.closeCombat.noUnits')}</div>}
        </div>
      </div>
    );
  };

  const groupCard = (g: CcAttack, i: number) => {
    const pv = me ? ccAttackPreview(env, hex, me, g) : null;
    const ready = g.attackers.length > 0 && g.targets.length > 0;
    // Full ASL: the Capture chip of the group (ASLRB A20.22), greyed with the reason; the DRM it brings, per target.
    const full = (env.statics as { scenario: { ruleset?: string } }).scenario.ruleset === 'full-asl' && step === 'declare';
    const capWhy = full && ready ? captureIllegal(env, g.attackers, g.targets) : full ? t('panels.closeCombat.dragFirst') : null;
    const capDrms = full && g.capture && ready ? g.targets.map((x) => t(captureDrm(env, x) < 0 ? 'panels.closeCombat.captureVsInexperienced' : captureDrm(env, x) > 0 ? 'panels.closeCombat.capturePlusOne' : 'panels.closeCombat.captureVsItalians', { unit: unitOf(x)?.label ?? x })) : [];
    const toggleCapture = (e: { stopPropagation(): void }) => {
      e.stopPropagation();
      if (capWhy) return setError(plain(capWhy));
      setGroups(groups.map((x, j) => (j === i ? (x.capture ? { attackers: x.attackers, targets: x.targets, ...(x.heroic?.length ? { heroic: x.heroic } : {}) } : { ...x, capture: true as const }) : x)), i);
    };
    // Full ASL: each heroic leader attacking uses his leadership or his heroic -1, not both (ASLRB A15.21, A15.24): a chip
    // per heroic leader toggles it; the engine's reason greys it.
    const heroics = full ? ccHeroicChips(env, g) : [];
    const toggleHeroic = (id: PieceId) => (e: { stopPropagation(): void }) => {
      e.stopPropagation();
      const next = toggleHeroicIn(g, id);
      const why = me ? ccAttackPreview(env, hex, me, next).illegal : null;
      if (why && ready) return setError(plain(why));
      setGroups(groups.map((x, j) => (j === i ? next : x)), i);
    };
    return (
      <div key={i} className={`cc-group mine side-${me}${i === draft.current ? ' current' : ''}`} onClick={() => setDraft({ ...draft, current: i })}>
        <div className={`cc-zone a${over === `g:${i}:a` ? ' over' : ''}`} data-cc-zone={`g:${i}:a`}>
          {chips(g.attackers)}
          {g.attackers.length === 0 && <span className="cc-hint">{t('panels.closeCombat.dragAttackers')}</span>}
        </div>
        <Odds pv={pv} ready={ready} plain={plain} />
        {full && (
          <button type="button" className={`cc-capture${g.capture ? ' on' : ''}${capWhy ? ' off' : ''}`} title={capWhy ? plain(capWhy) ?? '' : t('panels.closeCombat.captureTitle')} onClick={toggleCapture}>
            ⛓ {t(g.capture ? 'panels.closeCombat.captureOn' : 'panels.closeCombat.capture')}
            {capDrms.length > 0 && <small>{capDrms.join(' · ')}</small>}
          </button>
        )}
        {heroics.map((h) => (
          <button key={h.unit} type="button" className={`cc-capture${h.on ? ' on' : ''}`} title={h.hint} onClick={toggleHeroic(h.unit)}>
            ★ {h.label}
          </button>
        ))}
        <div className={`cc-zone t${over === `g:${i}:t` ? ' over' : ''}`} data-cc-zone={`g:${i}:t`}>
          {chips(g.targets)}
          {g.targets.length === 0 && <span className="cc-hint">{t('panels.closeCombat.dragTargets')}</span>}
        </div>
      </div>
    );
  };

  const resultCard = (c: Card) => {
    const r = c.result;
    const final = r ? r.dr + r.drm : null;
    const tone = r?.result === 'eliminated' ? 'kill' : r?.result === 'casualty reduction' ? 'cr' : r ? 'miss' : '';
    return (
      <div key={c.key} className={`cc-group side-${c.side} ${tone}${r ? ' done' : c.dice ? ' rolling' : ' waiting'}`}>
        <div className="cc-zone a">{chips(c.attackers)}</div>
        <div className="cc-mid">
          {r ? (
            <>
              <div className="cc-odds">{oddsText(r.odds)}</div>
              <div className="cc-dice">
                {displayDice(c.dice ?? []).map((d, i) => (
                  <Die key={i} value={d.value} colored={d.colored} />
                ))}
              </div>
              <div className="cc-math">
                {t('panels.closeCombat.dr', { dr: r.dr })}
                {r.drm ? ` ${signed(r.drm)} = ${final}` : ''} · {r.odds.startsWith('CCV') ? t('panels.closeCombat.eliminateImmobilize', { kill: r.kill, next: r.kill + 1 }) : r.killLabels?.length ? t('panels.closeCombat.killNumberLabels', { labels: r.killLabels.join(', '), kill: r.kill }) : t('panels.closeCombat.killNumber', { kill: r.kill })}
              </div>
              <div className="cc-result">{resultText(r.result)}</div>
              {c.note && <div className="cc-note">{c.note}</div>}
            </>
          ) : c.dice && !closing ? (
            // Rolled, its result not applied yet: a simultaneous CC rolls every DR, and makes every Field Promotion,
            // before any result (SK1 3.8). The dice show with the odds the attack was declared at.
            <>
              {c.preview && <Odds pv={c.preview} ready plain={plain} />}
              <div className="cc-dice">
                {displayDice(c.dice).map((d, i) => (
                  <Die key={i} value={d.value} colored={d.colored} />
                ))}
              </div>
              {c.note && <div className="cc-note">{c.note}</div>}
            </>
          ) : c.dice ? (
            // The hex's CC is over and this roll had no result (its targets were already gone): its dice as rolled.
            <div className="cc-dice">
              {displayDice(c.dice).map((d, i) => (
                <Die key={i} value={d.value} colored={d.colored} />
              ))}
            </div>
          ) : (
            <Odds pv={c.preview} ready plain={plain} />
          )}
        </div>
        <div className="cc-zone t">{chips(c.targets)}</div>
      </div>
    );
  };

  const withdrawText = mine ? withdrawBanner(env, decision, sideName) : null;
  /**
   * A side's Withdraw zone (ASLRB A11.2): its announced withdrawers (a broken one locked, A11.16), each with the SW it
   * keeps within its IPC; for the side announcing, the drop target, its units that may not withdraw greyed with the
   * reason, and the solo zone of its SMC (A11.14). In a withdrawal step, the units that may go now.
   */
  const withdrawZone = (side: SideId) => {
    const acting = mine && side === me;
    const zone = `wd:${side}`;
    const dragged = dragging && unitOf(dragging)?.side === side ? viewOf(dragging) : undefined;
    const refuse = acting && over === zone && step === 'announce' && dragged?.withdrawWhy && !dragged.forced ? dragged.withdrawWhy : null;
    const inZone = announced.withdraw.filter((id) => unitOf(id)?.side === side);
    const ready = acting && step === 'withdraw' ? goers.map((c) => c.unit).filter((id) => !inZone.includes(id)) : [];
    const barred = acting && step === 'announce' ? views.filter((v) => v.withdrawWhy && !v.forced && v.status !== 'withdraw') : [];
    const soloers = announced.solo.filter((id) => unitOf(id)?.side === side);
    const canSolo = acting && step === 'announce' && views.some((v) => !v.soloWhy || v.status === 'solo');
    if (!acting && !inZone.length && !soloers.length) return null;
    return (
      <div key={side} className={`cc-wd-side side-${side}`}>
        <div className={`cc-zone wd${over === zone ? (refuse ? ' refuse' : ' over') : ''}${acting ? ' mine' : ''}`} {...(acting ? { 'data-cc-zone': zone } : {})}>
          <span className="cc-hint">{t(step === 'withdraw' && acting ? 'panels.closeCombat.withdrawZonePick' : 'panels.closeCombat.withdrawZone', { side: sideName(side) })}</span>
          {inZone.map((id) => {
            const v = viewOf(id);
            return (
              <div key={id} className="cc-wd-unit">
                {chips([id])}
                {announced.forced.includes(id) && <span className="cc-lock">🔒 {t('panels.closeCombat.mustWithdrawLocked')}</span>}
                {v && v.keeps.length > 1 && (
                  <span className="cc-keeps">
                    {v.keeps.map((k) => (
                      <button key={k.join('+') || 'none'} type="button" className="ghost" onClick={() => setError(plain(run({ type: 'cc.announce', unit: id, as: 'withdraw', keep: k })))}>
                        {keepLabel(env, k)}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
          {ready.length > 0 && chips(ready)}
          {refuse && <span className="cc-illegal">{plain(refuse)}</span>}
          {acting && step === 'announce' && !inZone.length && !refuse && <span className="cc-hint">{t('panels.closeCombat.withdrawHint')}</span>}
          {acting && zoneUse === 'ambush' && <span className="cc-hint">{t('panels.closeCombat.ambushWithdrawHint')}</span>}
          {barred.length > 0 && (
            <div className="cc-barred">
              {barred.map((v) => (
                <span key={v.unit} className="cc-barred-unit" title={plain(v.withdrawWhy) ?? ''}>
                  {chips([v.unit])}
                  <span className="cc-why">{plain(v.withdrawWhy)}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        {(canSolo || soloers.length > 0) && (
          <div className={`cc-zone solo${over === `solo:${side}` ? ' over' : ''}`} {...(canSolo ? { 'data-cc-zone': `solo:${side}` } : {})}>
            <span className="cc-hint">{t('panels.closeCombat.soloZone')}</span>
            {chips(soloers)}
          </div>
        )}
      </div>
    );
  };
  const title =
    step === 'announce'
      ? t(views.some((v) => !v.soloWhy) ? 'panels.closeCombat.announcesSolo' : 'panels.closeCombat.announces', { side: sideName(acting) })
      : step === 'withdraw'
      ? decision?.data?.['reason'] === 'infiltration'
        ? t('panels.closeCombat.infiltration', { dr: String(decision?.data?.['dr']) })
        : t('panels.closeCombat.withdraws', { side: sideName(acting) })
      : step === 'arrange'
      ? t('panels.closeCombat.arranges', { side: sideName(acting) })
      : step === 'ambush'
      ? t('panels.closeCombat.ambushQuestion')
      : step === 'declare'
      ? t(sequential ? 'panels.closeCombat.declaresOne' : 'panels.closeCombat.declares', { side: sideName(acting) })
      : step === 'escape'
      ? t('panels.closeCombat.escapeTitle', { side: sideName(acting) })
      : step === 'escapeAttack'
      ? t('panels.closeCombat.escapeAttackTitle', { side: sideName(acting) })
      : step === 'captureChoice'
      ? t('panels.closeCombat.captureChoiceTitle', { side: sideName(acting) })
      : step === 'guardChoice'
      ? t('panels.closeCombat.guardChoiceTitle', { side: sideName(acting) })
      : closing
      ? view.melee
        ? t('panels.closeCombat.melee')
        : t('panels.closeCombat.resolved')
      : t('panels.closeCombat.rolling');
  const waiting = !mine && acting && !closing && !resolving ? (waitingOn ? t('panels.closeCombat.waitingFor', { side: sideName(waitingOn) }) : t('panels.closeCombat.toDecide', { side: sideName(acting) })) : null;
  const ambushLine = (side: SideId) => {
    const r = view.ambush?.rolls[side];
    if (!r) return null;
    return (
      <div key={side} className={`cc-ambush-side side-${side}`}>
        <span className="cw">{sideName(side)}</span>
        <Die value={r.dr} />
        <span className="ct">
          {t('panels.closeCombat.ambushDr', { dr: r.dr })}
          {r.drm || r.notes.length ? ` ${signed(r.drm)} = ${r.dr + r.drm}` : ''}
          {r.notes.length ? ` (${r.notes.join(', ')})` : ''}
        </span>
      </div>
    );
  };

  // Placing a withdrawal on the map: the overlay steps aside to a bar over the board (ASLRB A11.21).
  if (picking && mine && unitOf(picking))
    return (
      <div className={`cc-pickbar side-${me}`} role="status">
        <span className="kicker">{t('panels.closeCombat.kicker', { hex: hexLabel(hex) })}</span>
        <span>
          {tx(goers.find((c) => c.unit === picking)?.reason === 'street' ? 'panels.closeCombat.chooseReturn' : 'panels.closeCombat.chooseWithdrawal', { unit: <b>{unitOf(picking)!.label}</b> })}
        </span>
        {error && <span className="cc-error">{error}</span>}
        <button className="ghost" onClick={() => onPick?.(null)}>
          {t('panels.closeCombat.back')}
        </button>
      </div>
    );
  return (
    <div className={`cc-overlay${session.phase === 'out' ? ' out' : ''}${animate ? '' : ' still'}`} role="dialog" aria-label={t('panels.closeCombat.title')}>
      <div className={`cc-panel side-${acting ?? view.attacker}`}>
        <div className="cc-head">
          <span className="kicker">{t('panels.closeCombat.kicker', { hex: hexLabel(hex) })}</span>
          <span className="cc-title">{title}</span>
          {waiting && <span className="cc-wait">{waiting}…</span>}
        </div>

        {view.ambush && (
          <div className={`cc-ambush${view.ambush.ambusher ? ` sprung side-${view.ambush.ambusher}` : ''}`}>
            {sides.map(ambushLine)}
            <span className="cc-verdict">{view.ambush.ambusher === undefined ? '' : view.ambush.ambusher ? t('panels.closeCombat.ambushBy', { side: sideName(view.ambush.ambusher) }) : t('panels.closeCombat.noAmbush')}</span>
          </div>
        )}

        <div className="cc-body">
          {pool(sides[0]!)}
          <div className="cc-arena">
            {view.cards.length > 0 && (
              <div className="cc-cards">
                {view.cards.map(resultCard)}
              </div>
            )}
            {mine && step === 'escape' && (
              <div className={`cc-zone esc${over === `esc:${me}` ? ' over' : ''} mine`} data-cc-zone={`esc:${me}`}>
                <span className="cc-hint">{t(view.melee ? 'panels.closeCombat.escapeHintMelee' : 'panels.closeCombat.escapeHint')}</span>
                {chips(Object.values(env.state.pieces).filter((p) => p.side === me && p.tags['escaping'] === true && p.loc.kind === 'hex' && p.loc.hex === hex).map((p) => p.id))}
              </div>
            )}
            {mine && step === 'captureChoice' && <p className="cc-hint cc-banner">{t('panels.closeCombat.captureChoiceHint')}</p>}
            {mine && step === 'guardChoice' && <p className="cc-hint cc-banner">{t('panels.closeCombat.guardChoiceHint')}</p>}
            {mine && (step === 'declare' || step === 'escapeAttack') && (
              <div className="cc-draft">
                {groups.map(groupCard)}
                {!sequential && step === 'declare' && (
                  <div className={`cc-group new${over === 'new' ? ' over' : ''}`} data-cc-zone="new">
                    <span className="cc-hint">{t('panels.closeCombat.newGroup')}</span>
                  </div>
                )}
              </div>
            )}
            {hthOn && !closing && <p className="cc-hint cc-banner cc-hth">{hthCounter(env.state.hexMarkers[hex]) && <img className="cc-hth-counter" src={markerImage(hthCounter(env.state.hexMarkers[hex])!) ?? undefined} alt={t('panels.closeCombat.hthAlt')} draggable={false} />}{t('panels.closeCombat.hth')}</p>}
            {mine && step === 'arrange' && <p className="cc-hint">{t('panels.closeCombat.arrangeHint')}</p>}
            {withdrawText && <p className="cc-hint cc-banner">{withdrawText}</p>}
            {(zoneUse || announced.withdraw.length > 0 || announced.solo.length > 0) && <div className="cc-wd">{sides.map(withdrawZone)}</div>}
            {step === 'ambush' && <p className="cc-hint">{t('panels.closeCombat.ambushHint')}</p>}
          </div>
          {pool(sides[1]!)}
        </div>

        <div className="cc-foot">
          {session.phase === 'linger' && (
            <button className="ghost" onClick={dismiss}>
              {t('panels.closeCombat.close')}
            </button>
          )}
          {error && <span className="cc-error">{error}</span>}
          {!error && lockErr && attacks.length > 0 && <span className="cc-error">{lockErr}</span>}
          {mine && step === 'arrange' && (
            <button className="primary" onClick={() => setError(run({ type: 'cc.arranged' }))}>
              {t('panels.closeCombat.leadersArranged')}
            </button>
          )}
          {mine && step === 'announce' && (
            <>
              {!error && plain(check({ type: 'cc.announced' })) && <span className="cc-error">{plain(check({ type: 'cc.announced' }))}</span>}
              <button className="primary" disabled={!!check({ type: 'cc.announced' })} onClick={() => setError(plain(run({ type: 'cc.announced' })))}>
                {t('panels.closeCombat.announcementDone')}
              </button>
            </>
          )}
          {mine && step === 'withdraw' && (
            <button className="ghost" disabled={!!check({ type: 'cc.stay' })} title={plain(check({ type: 'cc.stay' })) ?? ''} onClick={() => setError(plain(run({ type: 'cc.stay' })))}>
              {t(decision?.data?.['reason'] === 'infiltration' ? 'panels.closeCombat.stayAndFight' : 'panels.closeCombat.restStay')}
            </button>
          )}
          {mine && step === 'escape' && (
            <button className="primary" onClick={() => setError(plain(run({ type: 'escape.done' })))}>
              {t('panels.closeCombat.noMoreTries')}
            </button>
          )}
          {mine && step === 'escapeAttack' && (
            <>
              <button className="ghost" onClick={() => setError(plain(run({ type: 'escape.done' })))}>
                {t('panels.closeCombat.noEscapeAttack')}
              </button>
              <button className="primary" disabled={!!lockErr || !escapeAttack} onClick={lockIn}>
                {t('panels.closeCombat.attack')}
              </button>
            </>
          )}
          {hth && (
            <button type="button" className="ghost" disabled={!!hth.disabled} title={hth.hint} onClick={() => hth.action && setError(plain(run(hthAsk)))}>
              {hth.label}
            </button>
          )}
          {mine && step === 'declare' && (
            <>
              {!sequential && (
                <button className="ghost" onClick={everyone}>
                  {t('panels.closeCombat.everyoneIn')}
                </button>
              )}
              <button className={attacks.length ? 'primary' : 'ghost'} disabled={!!lockErr} onClick={lockIn}>
                {t(attacks.length ? (sequential ? 'panels.closeCombat.attack' : 'panels.closeCombat.lockIn') : sequential ? 'panels.closeCombat.pass' : 'panels.closeCombat.noAttack')}
              </button>
            </>
          )}
        </div>
      </div>
      {ghost && unitOf(ghost.id) && (
        <img className="cc-ghost" src={unitOf(ghost.id)!.img ?? undefined} alt="" style={{ left: ghost.x, top: ghost.y }} />
      )}
    </div>
  );
}

/** The odds of a prospective attack: "7 vs 4", the column, the DRM and why it could not be declared. */
function Odds({ pv, ready, plain }: { pv: CcAttackPreview | null; ready: boolean; plain(m: string | null): string | null }) {
  if (!pv || !ready) return <div className="cc-mid idle">{t('panels.closeCombat.vs')}</div>;
  const notes = pv.drmNotes.map((n) => n.label).filter(Boolean).join(', ');
  // Against a vehicle: a final DR under the attackers' CCV eliminates it, equal to it Immobilizes (SK4 3.8).
  if (pv.ccv)
    return (
      <div className="cc-mid">
        <div className="cc-fp">{pv.ccv.notes.join(', ')}</div>
        <div className="cc-odds">{t('panels.closeCombat.ccv', { ccv: pv.ccv.value })}</div>
        <div className="cc-math">
          {t('panels.closeCombat.drm', { drm: signed(pv.drm) })}
          {notes ? ` (${notes})` : ''}
        </div>
        <div className="cc-math">
          {t('panels.closeCombat.ccvKill', { ccv: pv.ccv.value })}
        </div>
        {pv.illegal && <div className="cc-illegal">{plain(pv.illegal)}</div>}
      </div>
    );
  return (
    <div className="cc-mid">
      <div className="cc-fp">
        {t('panels.closeCombat.fpVs', { attack: pv.attackFp, defense: pv.defenseFp })}
      </div>
      <div className="cc-odds">{oddsLabel(pv.odds)}</div>
      {pv.odds && (
        <div className="cc-math">
          {t('panels.closeCombat.drm', { drm: signed(pv.drm) })}
          {notes ? ` (${notes})` : ''}
        </div>
      )}
      {/* A final DR under the kill number eliminates, equal to it is Casualty Reduction (SK1 3.8). */}
      {pv.odds && (
        <div className="cc-math">
          {pv.killNotes.length ? t('panels.closeCombat.killNotes', { notes: pv.killNotes.join(', '), kill: pv.kill }) : t('panels.closeCombat.kill', { kill: pv.kill })}
        </div>
      )}
      {pv.fpNotes.map((n) => (
        <div key={n.unit} className="cc-math">
          {plain(n.unit)} {n.note}
        </div>
      ))}
      {pv.illegal && <div className="cc-illegal">{plain(pv.illegal)}</div>}
    </div>
  );
}
