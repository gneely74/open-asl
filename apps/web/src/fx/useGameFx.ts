import { useEffect, useRef, useState } from 'react';
import type { Decision, GameState, HexId, LoggedEvent, PieceId, QueryEnv, SideId } from '@asl/engine';
import { CC_OUTCOME_MS, CZ_WINDOW, DICE_BEAT_MS, DICE_REVEAL_MS, PHASE_EVENTS, SNIPER_CHOICE_DECISION, ccRollOrPromotion, isCcRoll, rollBeatMs, SNIPER_REPOSITION_DECISION, czWindowData, defOf, moveState, banzaiState, type IftResult, type Statics, isVisibleTo, hexOfLoc, isCz } from '@asl/rules';
import { playSfx } from '../audio/engine';
import type { SfxName, SfxParams } from '../audio/sfx';
import { mgSound, ordnanceSound, vehicleMoveSound } from '../audio/weapons';
import { counterImage } from '../game/assets';
import { flameTkDetail } from '../game/molotov';
import { hwWindowCallout } from '../game/humanWave';
import { NATION, checkOutcomeText, defLabel, entryRoll, fpSummary, gunRofLossText, hexNamer, pieceLabel, rofLossText, rollLabel, sideNameOf } from '../game/describe';
import { WHEEL_TIMING, type FxLevel } from './settings';
import { SniperTimeline, isSniperRoll, type SniperBeat, type SniperCard, type SniperFx, type SniperLine } from './sniperBeats';

/* ----------------------------------------------------------------------------- types */

/** A phase-wheel cinematic: the phase / player turn / deployment that just began. */
export interface WheelCue {
  id: number;
  kind: 'phase' | 'playerTurn' | 'setup';
  phase: string;
  turn: number;
  /** Side whose turn (or deployment) it now is. */
  side: SideId;
  defender: SideId;
  /** For a new player turn: whose turn just ended. */
  endedSide?: SideId;
  /** The turn chit on the hub still shows this side when the wheel comes in, then flips to `side`. */
  flipFrom?: SideId;
  /** Deployment of this turn's reinforcements (offboard setup), not the scenario setup. */
  reinforcements?: boolean;
}

/** A short banner for a decision handed to the other player mid-phase (e.g. Defensive First Fire). */
export interface Callout {
  id: number;
  side: SideId;
  title: string;
  text: string;
}

/** A counter shown on a toast: who fired, or who the roll happened to and how it went for them. */
export interface ToastUnit {
  id: PieceId;
  /** Counter image as the unit now stands (broken side, reduced counter, ...). */
  img: string | null;
  label: string;
  /** Short outcome under the counter, e.g. "broken", "1MC", "passed". */
  outcome?: string;
  tone?: 'good' | 'bad';
  dead?: boolean;
}

export interface DiceToast {
  id: number;
  label: string;
  dice: number[];
  /** Extra line under the total, e.g. "8 FP · 8 column · DRM +2". */
  detail?: string;
  /** The units firing (an attack roll). */
  firers: ToastUnit[];
  /** Where the fire went (an attack roll). */
  target?: string;
  /** The units the roll happened to. */
  units: ToastUnit[];
  /** Outcome lines (filled in by the events that follow the roll). */
  results: string[];
  tone: 'neutral' | 'good' | 'bad';
  /** How long (ms) the toast stays before fading. */
  hold: number;
  /**
   * Full ASL: the roll equalled the enemy SAN (ASLRB A14.1). The toast is marked as the SAN (the crosshair on its dice, the
   * strip, the Sniper side's border) and carries the Sniper card its beats fill.
   */
  sniper?: SniperCard;
  /** Kept up while its Sniper sequence plays: it fades only once the card is complete. */
  held?: boolean;
  /** The coloured die ringed, and why (full ASL: a MOL's coloured dr 1 or 6, ASLRB A22.6111). */
  ringColored?: string;
  /** The ring's colour: flame orange by default (a MOL), green when the coloured dr kept a weapon's ROF (ASLRB A9.2, C2.24). */
  ringTone?: 'rof';
}

/**
 * Pacing of the dice: one roll (with its outcome) per beat, so a volley of morale checks reads
 * one at a time instead of landing all at once.
 */
/**
 * `beat`: time between two rolls; `reveal`: from a roll appearing to its results showing on the
 * board (the dice have landed and the first result text is up). A beat without dice (footsteps, a "no LOS" tracer)
 * takes no time of its own: it plays with what follows it, so movement stays responsive. The lengths are the shared
 * ones (`presentationMs`), by which the server starts a window's fixed wait once the window has been shown.
 */
const PACE: Record<FxLevel, { beat: number; hold: number; reveal: number }> = {
  full: { beat: DICE_BEAT_MS.full, hold: 7000, reveal: DICE_REVEAL_MS.full },
  fast: { beat: DICE_BEAT_MS.fast, hold: 4200, reveal: DICE_REVEAL_MS.fast },
  off: { beat: 0, hold: 0, reveal: 0 },
};
const MAX_TOASTS = 3;
/** Effects off: how long a Sniper's toast and its card stay up once its sequence has ended (ms). */
const SNIPER_OFF_HOLD = 6000;
/** Rolls kept for the dice log the player can pull back up. */
export const DICE_LOG_LIMIT = 200;

/** Effects the board draws on the map. */
export type BoardFx =
  /** `side`: the firing side, when known (the board may follow its shots). */
  | { id: number; kind: 'tracer'; from: HexId[]; to: HexId; color: number; side?: SideId }
  | { id: number; kind: 'text'; hex?: HexId; piece?: PieceId; text: string; color: number; delay: number; big?: boolean }
  | { id: number; kind: 'burst'; hex: HexId; color: number; delay: number }
  /** A player pointing a spot out: rings close in on it in their colour. `at` is the exact map point, else the hex centre. */
  | { id: number; kind: 'ping'; hex: HexId; color: number; at?: { x: number; y: number } }
  | { id: number; kind: 'face'; piece: PieceId; change: 'broken' | 'rallied' | 'reduced' | 'malf' | 'repaired' | 'eliminated' | 'wrecked'; delay: number }
  /** Full ASL Sniper (ASLRB A14.2): the counter lifted and glowing for its sequence, the Random Location DR's line, a target ring. */
  | ({ id: number } & Exclude<SniperFx, { kind: 'text' }>);

export interface GameFx {
  wheel: WheelCue | null;
  dismissWheel(): void;
  callout: Callout | null;
  toasts: DiceToast[];
  /** The last rolls shown, oldest first, for the dice log. */
  history: DiceToast[];
  boardFx: BoardFx[];
  /** Whether a `face` effect for this piece is still waiting to play (the board keeps its old face until then). */
  holdsFace(piece: PieceId): boolean;
  /** Show everything now: the rolls still waiting go straight to the dice log, the board jumps to the outcome. */
  skip(): void;
  /** Pulse a spot in a player's colour, with a soft chime: a ping, ours or the opponent's. `at` is the exact map point, else the hex centre. */
  ping(hex: HexId, color: number, at?: { x: number; y: number }): void;
}

/** The part of the presentation the effects drive: what the screen shows and how to reveal more of it. */
export interface PresentationControl {
  state: GameState;
  reveal(seq: number): void;
  flush(): void;
}

/** One step of a Sniper card as a beat plays it: the card goes live, takes a line, or is complete (its toast then fades after `hold`). */
interface SniperStep {
  card: SniperCard;
  line?: SniperLine;
  live?: boolean;
  done?: boolean;
  hold: number;
}

/* ----------------------------------------------------------------------------- helpers */

const resultText = (r: IftResult) =>
  r.kind === 'none' ? 'no effect' : r.kind === 'KIA' ? `${r.n}KIA` : r.kind === 'K' ? `K/${r.n}` : r.kind === 'MC' ? `${r.n}MC` : r.kind;

const OUTCOME_TEXT: Record<string, { text: string; color: number; tone: DiceToast['tone'] }> = {
  passed: { text: 'PASSED', color: 0x9fe07a, tone: 'good' },
  pinned: { text: 'PINNED', color: 0xf0d060, tone: 'bad' },
  broken: { text: 'BROKEN', color: 0xff5f55, tone: 'bad' },
  reduced: { text: 'REDUCED', color: 0xff5f55, tone: 'bad' },
  eliminated: { text: 'ELIMINATED', color: 0xff3b30, tone: 'bad' },
  // A Japanese squad or crew's failed MC (SK4 8.1.2): a step down, not a break.
  stepReduced: { text: 'STEP REDUCED', color: 0xff8a65, tone: 'bad' },
};

const hexOfPiece = (state: GameState, id: PieceId): HexId | undefined => {
  const p = state.pieces[id];
  if (!p) return undefined;
  if (p.loc.kind === 'hex' || p.loc.kind === 'offboard') return p.loc.hex;
  if (p.loc.kind === 'held') return hexOfPiece(state, p.loc.by);
  return undefined;
};

/** The side of the first of these pieces, as a tracer's `side`. */
const sideOfIn = (state: GameState, ids: PieceId[]): { side?: SideId } => {
  const side = ids.map((id) => state.pieces[id]?.side).find((x) => !!x);
  return side ? { side } : {};
};

/* ----------------------------------------------------------------------------- hook */

/**
 * The page is in a background tab. The browser pauses the board's animation frames and the audio there but still
 * runs (throttled) timers, so effects queued meanwhile would all play at once on return: while away, the game is
 * followed silently, as with effects off, and the rolls go to the dice log.
 */
const away = () => typeof document !== 'undefined' && document.hidden;

/**
 * Watches the game for things worth dramatising: phase and player-turn changes (phase wheel),
 * decisions handed to the other side (callouts), dice (toasts) and combat results (board effects).
 */
/**
 * `env` is the real game (the effects are built from the events that produced it); `present` is
 * what the screen shows, revealed beat by beat as the dice play, and `decision` its decision.
 */
/**
 * `seek`: a replay's jump counter (Session.seek). When it changes, the position jumped to is taken as it stands: no
 * wheel, callout, dice or board effect for what was jumped over, and whatever was still playing is dropped.
 */

/**
 * A roll's texts and sounds brought closer together so they all show within its beat (the last at least 600 ms before
 * the beat ends): the beat keeps its shared length (`presentationMs`).
 */
function fitDelays(b: { fx: BoardFx[]; sounds: { delay: number }[] }, length: number) {
  const last = Math.max(0, ...b.fx.map((f) => ('delay' in f ? f.delay : 0)), ...b.sounds.map((s) => s.delay));
  const room = Math.max(0, length - 600);
  if (last <= room) return;
  const k = room / last;
  for (const f of b.fx) if ('delay' in f) (f as { delay: number }).delay = Math.round(f.delay * k);
  for (const s of b.sounds) s.delay = Math.round(s.delay * k);
}

export function useGameFx(env: QueryEnv, log: LoggedEvent[], decision: Decision | undefined, level: FxLevel, viewer: SideId | null, present: PresentationControl, seek = 0): GameFx {
  const hexLabel = hexNamer(env);
  const enabled = level !== 'off';
  const state = env.state;
  const shownState = present.state;
  const presentRef = useRef(present);
  presentRef.current = present;
  const nextId = useRef(1);
  /** Toast-expiry timers; the beat and reveal timers still to fire; when the last scheduled beat ends (so new rolls queue behind it). */
  const timers = useRef<number[]>([]);
  const scheduled = useRef<number[]>([]);
  /** Toasts scheduled but not shown yet (a skip sends them to the dice log). */
  const unshown = useRef<DiceToast[]>([]);
  const queueEnd = useRef(0);
  /** The Sniper sequences (ASLRB A14), followed across batches: one paused for a Sniper choice goes on in the next. */
  const sniperTl = useRef(new SniperTimeline());
  /** Sniper card steps built but not played yet (a skip plays them all at once), and the toast that carries each card. */
  const sniperPending = useRef<SniperStep[]>([]);
  const sniperToasts = useRef(new Map<number, DiceToast>());
  const sniperReset = () => {
    sniperTl.current.reset();
    sniperPending.current = [];
    sniperToasts.current.clear();
  };
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      scheduled.current.forEach(clearTimeout);
    },
    [],
  );
  const [wheel, setWheel] = useState<WheelCue | null>(null);
  const [callout, setCallout] = useState<Callout | null>(null);
  const [toasts, setToasts] = useState<DiceToast[]>([]);
  const [history, setHistory] = useState<DiceToast[]>([]);
  const [boardFx, setBoardFx] = useState<BoardFx[]>([]);
  /** Pieces with face effects scheduled but not yet shown: how many, and a deadline in case one never plays. */
  const faceHolds = useRef(new Map<PieceId, { n: number; until: number }>());
  const holdsFace = (piece: PieceId) => {
    const h = faceHolds.current.get(piece);
    return !!h && h.n > 0 && performance.now() < h.until;
  };

  /** The toasts kept up: a Sniper's while its sequence plays (up to MAX_TOASTS of them), and the last MAX_TOASTS others. */
  const keepToasts = (list: DiceToast[]) => {
    const held = list.filter((t) => t.held).slice(-MAX_TOASTS);
    const rest = list.filter((t) => !t.held).slice(-MAX_TOASTS);
    return list.filter((t) => held.includes(t) || rest.includes(t));
  };
  /** The toasts and the dice log drawn again: a Sniper card has a new line. */
  const redrawToasts = () => {
    setToasts((t) => [...t]);
    setHistory((h) => [...h]);
  };
  /** A Sniper card's sequence ended: its toast fades after the usual hold. */
  const releaseSniper = (card: SniperCard, hold: number) => {
    const t = sniperToasts.current.get(card.id);
    if (!t) return;
    sniperToasts.current.delete(card.id);
    t.held = false;
    t.hold = hold;
    timers.current.push(window.setTimeout(() => setToasts((x) => x.filter((y) => y.id !== t.id)), hold + 400));
  };
  /** One step of a Sniper card played: the card goes live, takes its line, or is complete. */
  const playSniperStep = (step: SniperStep) => {
    sniperPending.current = sniperPending.current.filter((x) => x !== step);
    if (step.live) step.card.live = true;
    if (step.line) step.card.lines.push(step.line);
    if (step.done) {
      step.card.done = true;
      step.card.live = false;
      releaseSniper(step.card, step.hold);
    }
  };

  // --- phase wheel: driven by state transitions, not events, so skipped phases collapse into one cue.
  // Deployments are cues of their own: the scenario setup, and each turn's reinforcements set up
  // offboard at the start of the attacker's RPh. The player turn is announced once they are done.
  const setupKind = decision?.kind === 'setup' || decision?.kind === 'offboardSetup' ? decision.kind : null;
  const setupKey = setupKind ? `${setupKind}:${decision!.owner}:${shownState.turn}` : null;
  const prevTurn = useRef<{ phase: string; turn: number; attacker: SideId; setupKey: string | null } | null>(null);
  /** The last player turn the wheel announced, so the next one can say whose turn ended. */
  const lastPlayerTurn = useRef<{ turn: number; attacker: SideId } | null>(null);
  /** The side the turn chit on the wheel's hub last showed; it flips whenever the active side changes. */
  const chitSide = useRef<SideId | null>(null);
  const chitFlip = (side: SideId): { flipFrom?: SideId } => {
    const from = chitSide.current;
    chitSide.current = side;
    return from && from !== side ? { flipFrom: from } : {};
  };
  const wheelSeek = useRef(seek);
  useEffect(() => {
    const now = { phase: shownState.phase, turn: shownState.turn, attacker: shownState.attacker, setupKey };
    const prev = prevTurn.current;
    prevTurn.current = now;
    const sides = shownState.sides;
    const defender = sides.find((s) => s !== shownState.attacker) ?? shownState.attacker;
    if (seek !== wheelSeek.current || away()) {
      // A replay jump, or a change while the tab is in the background: the wheel takes up the new position
      // silently, so the next phase change reads from here.
      wheelSeek.current = seek;
      setWheel(null);
      if (now.phase !== 'setup' && !setupKey) lastPlayerTurn.current = { turn: now.turn, attacker: now.attacker };
      chitSide.current = setupKind && decision ? decision.owner : now.attacker;
      return;
    }
    if (shownState.result) return;
    if (setupKind && decision) {
      if (prev?.setupKey === setupKey) return;
      const owner = decision.owner;
      const other = sides.find((s) => s !== owner) ?? owner;
      setWheel({
        id: nextId.current++,
        kind: 'setup',
        phase: 'setup',
        turn: now.turn,
        side: owner,
        defender: other,
        ...(setupKind === 'offboardSetup' ? { reinforcements: true } : {}),
        ...chitFlip(owner),
      });
      return;
    }
    // Coming out of a deployment, the player turn it opened has not been announced yet.
    const afterSetup = !prev || prev.phase === 'setup' || !!prev.setupKey;
    if (prev && !afterSetup && prev.phase === now.phase && prev.turn === now.turn && prev.attacker === now.attacker) return;
    const playerTurn = afterSetup || prev.attacker !== now.attacker || prev.turn !== now.turn;
    const ended = lastPlayerTurn.current;
    if (playerTurn) lastPlayerTurn.current = { turn: now.turn, attacker: now.attacker };
    setWheel({
      id: nextId.current++,
      kind: playerTurn ? 'playerTurn' : 'phase',
      phase: now.phase,
      turn: now.turn,
      side: now.attacker,
      defender,
      ...(playerTurn && ended && (ended.turn !== now.turn || ended.attacker !== now.attacker) ? { endedSide: ended.attacker } : {}),
      ...chitFlip(now.attacker),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownState.phase, shownState.turn, shownState.attacker, shownState.result, shownState.sides, setupKey, seek]);

  // --- callouts for decisions that switch the acting player inside a phase.
  const prevDecision = useRef<string | undefined>(undefined);
  const calloutSeek = useRef(seek);
  useEffect(() => {
    const key = decision ? `${decision.id}` : undefined;
    if (key === prevDecision.current) return;
    prevDecision.current = key;
    const jumped = seek !== calloutSeek.current;
    calloutSeek.current = seek;
    if (jumped) setCallout(null);
    if (!decision || !enabled || jumped || away()) return;
    const name = sideNameOf(env, decision.owner);
    let c: Omit<Callout, 'id'> | null = null;
    const at = decision.data?.['hex'] ? hexLabel(String(decision.data['hex'])) : '';
    // The player it waits on has the standing "your call" cue (with its Pass or Done button) for Defensive First
    // Fire and the defender's rallies; the banner is news for the other side and for spectators.
    // That player still hears the chime.
    const theirs = viewer !== decision.owner;
    // The RPh is shared: once the attacker has rallied, the defender gets their turn at it.
    const defenderRally = decision.kind === 'phase' && shownState.phase === 'RPh' && decision.owner !== shownState.attacker;
    // A DC being placed waits on this fire (SK4 4.3): the banner says so.
    const dc = decision.kind === 'firstFire' ? moveState({ ...env, state: shownState } as QueryEnv)?.dcPending : undefined;
    const dcText = dc ? ` · DC placement into ${hexLabel(hexOfLoc(dc.target))}` : '';
    // An Impulse's end is no move's end: the callout names the Human Wave (ASLRB D14.32) or Banzai (SK4 8.1.8.6) Impulse.
    const impulseEnd = decision.kind === 'firstFire' ? hwWindowCallout({ ...env, state: shownState } as QueryEnv, at) ?? (banzaiState({ ...env, state: shownState } as QueryEnv)?.dff ? `Banzai Impulse over · First Fire at ${at}` : null) : null;
    if (decision.kind === 'firstFire' && theirs) c = { side: decision.owner, title: name, text: impulseEnd ?? (decision.data?.['ending'] ? `Move over in ${at} · last First Fire chance` : `Defensive First Fire · ${at}${dcText}`) };
    else if (decision.kind === 'ccArrange') c = { side: decision.owner, title: name, text: `Arrange leaders for Close Combat · ${at}` };
    else if (decision.kind === 'ccDeclare') c = { side: decision.owner, title: name, text: `Declare Close Combat · ${at}` };
    else if (decision.kind === 'ccAnnounce') c = { side: decision.owner, title: name, text: `Announce Withdrawals (A11.2) · ${at}` };
    else if (decision.kind === 'ccWithdraw') c = { side: decision.owner, title: name, text: decision.data?.['reason'] === 'infiltration' ? `Infiltration (A11.22) · ${at}` : `Withdraw from Close Combat · ${at}` };
    else if (defenderRally && theirs) c = { side: decision.owner, title: name, text: 'Rally Phase · their rallies' };
    // Full ASL: the Sniper player's choices pause the Sniper's beats (ASLRB A14.2, A14.21).
    else if (decision.kind === SNIPER_REPOSITION_DECISION && theirs) c = { side: decision.owner, title: `${name} Sniper`, text: 'Repositions the Sniper counter (A14.2)' };
    else if (decision.kind === SNIPER_CHOICE_DECISION && theirs) {
      const step = (shownState.ext['asl.sniper'] as { current?: { step?: string } } | undefined)?.current?.step;
      c = { side: decision.owner, title: `${name} Sniper`, text: step === 'hex' ? 'Chooses among the equidistant hexes (A14.21)' : step === 'location' ? 'Chooses the Location (A14.2)' : step === 'pick' ? 'Chooses the target or Random Selection (A14.2)' : 'Chooses which tied target takes the dr (A14.2)' };
    } else if (decision.kind === CZ_WINDOW && theirs && czWindowData(decision).window === 'sniperCheck') c = { side: decision.owner, title: name, text: 'May make a Sniper Check (A14.4)' };
    else if (decision.kind === 'firstFire' || defenderRally) playSfx('callout');
    if (c) {
      const id = nextId.current++;
      playSfx('callout');
      setCallout({ id, ...c });
      const t = setTimeout(() => setCallout((cur) => (cur?.id === id ? null : cur)), 2700);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [decision, enabled, seek]);

  // --- events → dice toasts and board effects.
  const seen = useRef(0);
  const eventSeek = useRef(seek);
  useEffect(() => {
    // After an undo the log is shorter than what was seen: start again from its new end, so
    // the actions replayed from there play their effects.
    const last = log[log.length - 1]?.seq ?? 0;
    const reveal = (seq: number) => presentRef.current.reveal(seq);
    if (seek !== eventSeek.current) {
      // A replay jump: drop what was still to play and start again from where it landed.
      eventSeek.current = seek;
      seen.current = last;
      scheduled.current.forEach(clearTimeout);
      scheduled.current = [];
      unshown.current = [];
      sniperReset();
      faceHolds.current.clear();
      queueEnd.current = 0;
      setToasts([]);
      setBoardFx([]);
      reveal(last);
      return;
    }
    if (last < seen.current) {
      // Whatever was still to be revealed belonged to the undone action, and so do the toasts still up (a Sniper's is held
      // until its sequence ends, which it now never does): they go, so the action played again shows only its own.
      seen.current = last;
      scheduled.current.forEach(clearTimeout);
      scheduled.current = [];
      unshown.current = [];
      sniperReset();
      faceHolds.current.clear();
      queueEnd.current = 0;
      setToasts([]);
      setBoardFx([]);
      return;
    }
    const fresh = log.filter((e) => e.seq > seen.current);
    if (fresh.length === 0) return;
    // The first batch is the game being set up (or restored): nothing to dramatise or hear.
    const firstBatch = seen.current === 0;
    seen.current = last;
    if (firstBatch) {
      reveal(last);
      return;
    }
    const pace = PACE[level];
    /** Run `f` at time `at` (performance.now() clock), or now if that has passed. */
    const at = (when: number, f: () => void) => {
      const t = window.setTimeout(() => {
        scheduled.current = scheduled.current.filter((x) => x !== t);
        f();
      }, Math.max(0, when - performance.now()));
      scheduled.current.push(t);
    };
    // Events are grouped into beats: each die roll starts one, and the effects that follow
    // (attack, results, checks) belong to it until the next roll.
    // Each beat also reveals its events on the board: up to `endSeq`, the events before it included
    // (beats with nothing to show fold into the next one). A phase change inside a beat (`splitSeq`:
    // the last event before it) waits until the beat has played out.
    interface Beat {
      toast: DiceToast | null;
      fx: BoardFx[];
      sounds: { name: SfxName; delay: number; params?: SfxParams }[];
      endSeq: number;
      splitSeq?: number;
      /** A side's Close Combat roll: its outcome is held a while before the other side rolls. */
      cc?: boolean;
      /**
       * A beat's own length (ms) whatever it holds: a Sniper beat's, its kind's alone (ASLRB A14; `SNIPER_BEAT_MS`); the
       * outcomes of simultaneous CC rolls (`CC_OUTCOME_MS`); a secret roll's toast, none (its side alone sees it).
       */
      fixed?: number;
      /** The Sniper card step it plays. */
      sniper?: SniperStep;
    }
    const beats: Beat[] = [];
    let beat: Beat = { toast: null, fx: [], sounds: [], endSeq: 0 };
    const closeBeat = (endSeq: number) => {
      beat.endSeq = endSeq;
      if (beat.toast || beat.fx.length || beat.sounds.length || beat.fixed !== undefined) beats.push(beat);
      else if (beat.splitSeq !== undefined && beats.length) beats[beats.length - 1]!.splitSeq ??= beat.splitSeq;
      beat = { toast: null, fx: [], sounds: [], endSeq: 0 };
    };
    const fx = { push: (f: BoardFx) => beat.fx.push(f) };
    const sideOf = (ids: PieceId[]) => sideOfIn(state, ids);
    let delay = 0;
    let lastToast: DiceToast | null = null;
    // Full ASL: the toast of a MOL attack's DR (ASLRB A22.611, A22.612). What that DR does after the IFT results, and after the
    // Morale Checks they call for (each its own toast), goes back to it: the coloured dr's effects and the To Kill on an AFV.
    let molToast: DiceToast | null = null;
    // The AFV a DC's Position DR put on its Aerial AF (full ASL C7.346 ≤ 5): its To Kill is against that, not a hull or turret face.
    let dcAerial: PieceId | null = null;
    // A MOL at an AFV with no other non-armored unit in its Location: no IFT attack, the DR its To Kill DR (A22.612).
    let molNoIft = false;
    // Full ASL: a FT predesignating what its side cannot see (Q&A to A22.34): heard with its To Kill DR, whatever it finds.
    let ftUnseen: PieceId | null = null;
    const ftHeard = new Set<DiceToast>();
    const ccToasts: Record<string, DiceToast> = {};
    /** Broken targets the current attack put under DM (SK1 3.2.1): their result reads "… · DM". */
    const desperate = new Set<PieceId>();
    const snd = (name: SfxName, at = delay, params?: SfxParams) => beat.sounds.push({ name, delay: at, ...(params ? { params } : {}) });
    // Counters as they stood at each roll. The state in hand is the one after the whole batch, so
    // a chip would otherwise show the half-squad a unit becomes two rolls later: the batch's face
    // changes are replayed backwards to where it began, then forwards as the beats are built.
    interface Face {
      defId: string;
      broken: boolean;
      malf: boolean;
      dead: boolean;
    }
    const counters = (env.statics as Statics).counters;
    const faceNow = new Map<PieceId, Face>();
    const faceAt = (id: PieceId): Face => {
      let f = faceNow.get(id);
      if (!f) {
        const pc = state.pieces[id];
        f = { defId: pc?.defId ?? '', broken: pc?.tags['broken'] === true, malf: pc?.tags['malf'] === true, dead: pc?.loc.kind === 'eliminated' };
        faceNow.set(id, f);
      }
      return f;
    };
    for (const e of [...fresh].reverse()) {
      const p = e.payload as Record<string, unknown>;
      const id = p['id'] as PieceId;
      if (e.type === 'piece.tagged') {
        const tags = p['tags'] as Record<string, unknown>;
        if ('broken' in tags) faceAt(id).broken = tags['broken'] !== true;
        if ('malf' in tags) faceAt(id).malf = tags['malf'] !== true;
      } else if (e.type === 'piece.replaced' && typeof p['from'] === 'string') faceAt(id).defId = p['from'];
      else if (e.type === 'piece.eliminated') faceAt(id).dead = false;
    }
    /** A unit's name as it stood at this point of the batch. */
    const labelOf = (id: PieceId): string => {
      const d = counters[faceAt(id).defId];
      return d ? `${NATION[d.nationality] ?? d.nationality} ${defLabel(d)}` : pieceLabel(env, state.pieces[id]);
    };
    /** A unit as a toast chip, as it stood at this point of the batch. */
    const chip = (id: PieceId): ToastUnit => {
      const f = faceAt(id);
      return { id, img: counterImage(f.defId, f.broken || f.malf), label: labelOf(id), ...(f.dead ? { dead: true } : {}) };
    };
    /** Note on the current toast what happened to a unit (one chip per unit, the latest word wins). */
    const affected = (id: PieceId, outcome?: string, tone?: ToastUnit['tone']) => {
      if (!lastToast || hiddenFrom(id)) return;
      let u = lastToast.units.find((x) => x.id === id);
      if (!u) {
        u = chip(id);
        lastToast.units.push(u);
      } else Object.assign(u, chip(id));
      if (outcome) u.outcome = outcome;
      if (tone) u.tone = tone;
    };
    /** The counter's face changes (or it leaves the board) in step with the text and sound. */
    const face = (unit: PieceId, change: Extract<BoardFx, { kind: 'face' }>['change']) => {
      // One flip per unit per beat: a unit reduced and broken by the same roll turns over once,
      // to the face it ends up with (an elimination still burns it away).
      const prior = beat.fx.find((f): f is Extract<BoardFx, { kind: 'face' }> => f.kind === 'face' && f.piece === unit);
      if (prior) {
        if (change === 'eliminated') prior.change = change;
        return;
      }
      fx.push({ id: nextId.current++, kind: 'face', piece: unit, change, delay });
      const h = faceHolds.current.get(unit);
      faceHolds.current.set(unit, { n: (h?.n ?? 0) + 1, until: performance.now() + 30000 });
    };
    /** A unit still hidden from the viewer (SK2 HIP) gets no floating text or chip. */
    const hiddenFrom = (unit: PieceId) => {
      const pc = state.pieces[unit];
      return !!pc && !isVisibleTo(env, pc, viewer);
    };
    /**
     * A unit as a dice card's result line may name it: a concealed unit the viewer cannot see is its "?" (an attack on it
     * says what it did without saying what it is, SK4 8.3); a hidden (HIP) one is not mentioned at all (null).
     */
    const resultName = (unit: PieceId): string | null => (!hiddenFrom(unit) ? labelOf(unit) : state.pieces[unit]?.tags['concealed'] === true ? '? (concealed)' : null);
    /** A vehicular MG piece (SK4 7.8): the vehicle holding it and its kind (BMG, CMG, AAMG, RMG), else null. */
    const vehicleMgHolder = (id: PieceId): { vehicle: PieceId; type: string } | null => {
      const pc = state.pieces[id];
      if (!pc || pc.loc.kind !== 'held') return null;
      const d = defOf(env, pc);
      if (d.kind !== 'sw' || !d.fixed || state.pieces[pc.loc.by]?.tags['vca'] === undefined) return null;
      return { vehicle: pc.loc.by, type: d.type };
    };
    // One outcome can come as two events (a failed check's "ELIMINATED", then the piece's elimination; "REDUCED", then its
    // replacement): a unit shows each word once per beat (one roll and its results).
    const unitText = (unit: PieceId, text: string, color: number, big = false, sound?: SfxName) => {
      if (hiddenFrom(unit)) return;
      if (beat.fx.some((f) => f.kind === 'text' && f.piece === unit && f.text === text)) return;
      fx.push({ id: nextId.current++, kind: 'text', piece: unit, ...(hexOfPiece(state, unit) ? { hex: hexOfPiece(state, unit)! } : {}), text, color, delay, big });
      if (sound) snd(sound, delay);
      delay += 420;
    };
    /**
     * A weapon kept its Rate of Fire (ASLRB A9.2, C2.24): easy to miss in a toast's detail, so "ROF" rises over each weapon
     * that may fire again, a soft chime plays once, and the coloured die that kept it is ringed in green.
     */
    const rofKept = (weapons: PieceId[], why: string) => {
      const shown = weapons.filter((w) => !hiddenFrom(w));
      if (!shown.length) return;
      if (lastToast) {
        lastToast.ringColored = why;
        lastToast.ringTone = 'rof';
      }
      shown.forEach((w, i) => unitText(w, 'ROF', 0x6ee07a, true, i === 0 ? 'rof.kept' : undefined));
    };
    /** What the firing units sound like: their nation's small arms, plus each machine gun / weapon they used. */
    const weaponSounds = (parts: PieceId[]): { name: SfxName; params: SfxParams }[] => {
      const out: { name: SfxName; params: SfxParams }[] = [];
      let squads = 0;
      let nation: string | undefined;
      let leaders = 0;
      for (const id of parts) {
        const pc = state.pieces[id];
        if (!pc) continue;
        const d = defOf(env, pc);
        if (d.kind === 'gun' || d.kind === 'vehicle') {
          // A Gun or a vehicle's MA firing its IFE (SK4 6.8): the gun itself is heard.
          const w = ordnanceSound(d);
          if (w) out.push(w);
        } else if (d.kind === 'sw') {
          // A captured MG42 still sounds like an MG42: the weapon's own nationality.
          const params = { nation: d.nationality };
          const w = mgSound(d) ?? ordnanceSound(d);
          if (w) out.push(w);
          else if (d.type === 'FT') out.push({ name: 'fire.ft', params });
          else if (d.type === 'DC') out.push({ name: 'fire.explosion', params });
        } else {
          nation = d.nationality;
          if (d.kind === 'squad') squads += 1;
          else if (d.kind === 'hs' || d.kind === 'crew') squads += 0.5;
          else leaders++;
        }
      }
      if (squads) out.push({ name: 'fire.rifle', params: { nation, intensity: squads } });
      else if (leaders) out.push({ name: 'fire.pistol', params: { nation } });
      return out;
    };
    // One footstep sound per batch even when a whole stack moves. A vehicle on the move drowns out
    // the boots of its riders.
    let stepped = false;
    const vehicleMoving = fresh.some((e) => {
      if (e.type !== 'piece.moved' || state.phase === 'setup') return false;
      const pc = state.pieces[(e.payload as { id: PieceId }).id];
      return !!pc && defOf(env, pc).kind === 'vehicle' && (e.payload as { loc: { kind: string } }).loc.kind === 'hex';
    });
    // The ordnance fired in this batch: a hit it scores is resolved on the IFT with the weapon as the
    // attack's only part, and the shot's own beat has already been heard.
    const ordnanceFired = new Set<PieceId>();
    // An engine started in this batch: the first hex it enters is heard once it has caught.
    let engineStarted = false;
    // Events are told as logged: a simultaneous CC rolls every DR, and makes every Field Promotion, before any result
    // is applied (SK1 3.8), so both sides' dice land before either outcome. The outcomes start a beat of their own, so
    // the last dice (or the new leader) are seen before anything they lead to.
    let ccRolls = 0;
    // Full ASL Snipers (ASLRB A14): each step of a sequence is a beat of its own, of its kind's length, filling a line of
    // the Sniper card on the toast of the DR that called it. The result beat stays open for the attack's effects.
    let openSniper: Beat | null = null;
    const sniperFx = (f: SniperFx): BoardFx => (f.kind === 'text' ? { id: nextId.current++, kind: 'text', hex: f.hex, ...(f.piece ? { piece: f.piece } : {}), text: f.text, color: f.color, delay: f.delay, big: !!f.big } : { id: nextId.current++, ...f });
    const pushSniper = (b: SniperBeat, endSeq: number, before: number) => {
      // The Sniper's dice are on its card: nothing it does is noted on the toast of the roll before it.
      lastToast = null;
      if (b.closes && openSniper) {
        const o = openSniper;
        openSniper = null;
        if (b.line) o.sniper!.line = b.line;
        for (const f of b.fx) if (!(f.kind === 'text' && f.piece && o.fx.some((x) => x.kind === 'text' && x.piece === f.piece && x.text === f.text))) o.fx.push(sniperFx(f));
        if (beat === o) closeBeat(endSeq);
        return;
      }
      closeBeat(before);
      const step: SniperStep = { card: b.card, ...(b.line ? { line: b.line } : {}), ...(b.live ? { live: true } : {}), ...(b.done ? { done: true } : {}), hold: level === 'off' ? SNIPER_OFF_HOLD : pace.hold };
      sniperPending.current.push(step);
      const nb: Beat = { toast: null, fx: b.fx.map(sniperFx), sounds: b.sounds.map((x) => ({ ...x })), endSeq, fixed: b.length, sniper: step };
      if (b.open) {
        beat = nb;
        openSniper = nb;
        delay = 350;
      } else beats.push(nb);
    };
    /** An attack called for (A14.1): its card on the toast of the DR that called it, which is marked as the SAN. */
    const attachSniper = (card: SniperCard, seq: number, fresh: boolean) => {
      let t = lastToast;
      if (!t || t.sniper || fresh) {
        closeBeat(seq - 1);
        t = { id: nextId.current++, label: 'Sniper attack', dice: [], firers: [], units: [], results: [], tone: 'neutral', hold: pace.hold };
        beat.toast = t;
        lastToast = t;
        // The card of a sequence this screen joined midway comes up with its next step: no roll's beat of its own (the
        // screens that saw the start have played it; `presentationMs` counts none).
        if (fresh) beat.fixed = 0;
      }
      t.sniper = card;
      t.held = true;
      sniperToasts.current.set(card.id, t);
    };
    for (const e of fresh) {
      const p = e.payload as Record<string, unknown>;
      if (ccRolls && !ccRollOrPromotion(e)) {
        // Every roll has landed: the outcomes are a beat of their own, of a fixed length.
        if (ccRolls > 1) {
          closeBeat(e.seq - 1);
          beat.fixed = CC_OUTCOME_MS[level];
        }
        ccRolls = 0;
      }
      if (PHASE_EVENTS.has(e.type) && beat.splitSeq === undefined) beat.splitSeq = e.seq - 1;
      const sn = sniperTl.current.feed(env, e, level, labelOf);
      if (sn.card) attachSniper(sn.card, e.seq, !!sn.fresh);
      sn.beats.forEach((b, k) => pushSniper(b, k === sn.beats.length - 1 ? e.seq : e.seq - 1, e.seq - 1));
      switch (e.type) {
        case 'dice.rolled': {
          // A secret roll (ASLRB B28.47's Secret dr) is shown only to its side: no dice, no sound for the other.
          if (p['secret'] !== undefined && p['secret'] !== viewer) break;
          // A Sniper's own dice are shown on its card (ASLRB A14.2, A14.4), never as toasts.
          if (isSniperRoll(String(p['label'] ?? ''))) break;
          closeBeat(e.seq - 1);
          delay = 300;
          desperate.clear();
          snd('dice.roll', 0);
          const dice = p['dice'] as number[];
          lastToast = { id: nextId.current++, label: rollLabel(env, p['label'] as string), dice, firers: [], units: [], results: [], tone: 'neutral', hold: pace.hold };
          beat.toast = lastToast;
          if (ftUnseen) {
            for (const w of weaponSounds([ftUnseen])) snd(w.name, 0, w.params);
            ftHeard.add(lastToast);
            ftUnseen = null;
          }
          // A secret roll its side alone sees takes no time: every screen plays the same beats (`presentationMs`).
          if (p['secret'] !== undefined) beat.fixed = 0;
          // Simultaneous CC rolls every DR before any result: each result goes back to its own side's roll.
          const cc = isCcRoll(p['label'] as string) ? /^CC (\S+) in /.exec(p['label'] as string) : null;
          if (cc) {
            ccToasts[cc[1]!] = lastToast;
            beat.cc = true;
            ccRolls++;
          }
          // A provisional reinforcement's entry dr: say whether the force comes on this turn.
          const entry = entryRoll(p['label'] as string, dice[0]!);
          if (entry) {
            lastToast.results.push(entry.enters ? 'ENTERS THIS TURN' : 'NOT THIS TURN');
            lastToast.tone = entry.enters ? 'good' : 'neutral';
          }
          break;
        }
        case 'sk1.fire.attack': {
          const attack = p['attack'] as { target: HexId; parts: PieceId[] };
          const from = [...new Set(attack.parts.map((id) => hexOfPiece(state, id)).filter((h): h is HexId => !!h))];
          fx.push({ id: nextId.current++, kind: 'tracer', from, to: attack.target, color: 0xffc85a, ...sideOf(attack.parts) });
          fx.push({ id: nextId.current++, kind: 'burst', hex: attack.target, color: 0xffa040, delay: 180 });
          const ordnanceHit = attack.parts.length === 1 && ordnanceFired.has(attack.parts[0]!);
          if (!ordnanceHit) for (const w of weaponSounds(attack.parts)) snd(w.name, 0, w.params);
          // Full ASL: a MOL thrown with the attack (ASLRB A22.611): the bottle bursts on the target.
          const molThrown = (p['attack'] as { mol?: PieceId }).mol !== undefined;
          if (molThrown) snd('fire.mol', 150);
          molToast = molThrown ? lastToast : null;
          // Offboard artillery (an OBA SSR) has no firer on the map: the barrage lands.
          if (!attack.parts.length && ((p['explain'] as { id?: string }[] | undefined) ?? []).some((x) => x.id === 'ssr.oba')) {
            snd('fire.explosion', 0);
            snd('fire.explosion', 350);
          }
          delay = 450;
          if (lastToast) {
            const drm = p['drm'] as number;
            const labels = (xs: unknown) => ((xs as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter(Boolean).join(', ');
            // A Fire Group's modifiers summed over its units ("+3 Assault Fire (3 units)"); the log gives them unit by unit.
            const fpx = fpSummary(p).join(', ');
            const drmx = labels(p['explain']);
            // Concealed targets: Area Fire at a lower FP (SK4 8.3.2), shown beside the attack's own figure.
            const area = p['area'] as { fp: number; column: number | null } | undefined;
            // A SW MG beyond 16 hexes vs unbroken Infantry: Area Fire too (SK1/SK4 4.1; ASLRB A9.4).
            const mgLong = p['mgLong'] as { fp: number; column: number | null } | undefined;
            lastToast.detail = molThrown && molNoIft ? 'no IFT attack: no other non-armored unit in the AFV\'s Location; the DR is the MOL To Kill DR (ASLRB A22.612)' : `${p['fp']} FP${fpx ? ` (${fpx})` : ''} · ${p['column'] ?? '—'} column${area ? ` · vs concealed, Area Fire: ${area.fp} FP → ${area.column ?? 'no'} column` : ''}${mgLong ? ` · vs Infantry beyond 16 hexes, Area Fire: ${mgLong.fp} FP → ${mgLong.column ?? 'no'} column` : ''} · DRM ${drm >= 0 ? '+' : ''}${drm}${drmx ? ` (${drmx})` : ''}${p['cowered'] ? ' · cowers' : ''}`;
            lastToast.firers = [...new Set(attack.parts)].map(chip);
            lastToast.target = hexLabel(attack.target);
          }
          molNoIft = false;
          break;
        }
        case 'asl.mol.noIft':
          molNoIft = true;
          break;
        case 'asl.ft.unseen':
          ftUnseen = p['ft'] as PieceId;
          break;
        case 'sk1.fire.rof': {
          if (!lastToast) break;
          const kept = (p['kept'] as { sw: PieceId }[]).map((k) => k.sw);
          if (kept.length) rofKept(kept, `coloured dr ${p['colored']}: ${kept.map((id) => chip(id).label).join(', ')} keeps ROF (ASLRB A9.2)`);
          const lost = p['lost'] as { sw: PieceId; why: string }[];
          const notes = [
            ...(kept.length ? [`${kept.map((id) => chip(id).label).join(', ')} keeps ROF`] : []),
            // Said as the log says it (a phase id or a reason code is never shown).
            ...lost.filter((l) => l.why !== 'exceeded').map((l) => `${chip(l.sw).label} loses ROF: ${rofLossText(l.why)}`),
          ];
          if (notes.length) lastToast.detail = `${lastToast.detail ?? ''} · ${notes.join(' · ')}`;
          break;
        }
        case 'sk1.fire.rofDeclined': {
          fx.push({ id: nextId.current++, kind: 'text', hex: p['hex'] as HexId, text: `${p['residual']} RESIDUAL FP`, color: 0xf0cf72, delay: 0 });
          delay = 300;
          break;
        }
        case 'sk1.fire.noLos': {
          const target = (p['attack'] as { target: HexId }).target;
          const from = p['from'] as HexId[];
          fx.push({ id: nextId.current++, kind: 'tracer', from, to: target, color: 0xff4040, ...sideOf((p['attack'] as { parts: PieceId[] }).parts) });
          for (const h of from) fx.push({ id: nextId.current++, kind: 'text', hex: h, text: p['obstructed'] ? 'LOS OBSTRUCTED: NO FT LONG RANGE' : 'NO LOS', color: 0xff6a6a, delay: 350, big: true });
          // The toast says what the board says (ASLRB A22.32), not the roll's "(no LOS)".
          if (lastToast && p['obstructed']) {
            lastToast.label = `Fire attack on ${hexLabel(target)}: LOS obstructed: no FT Long Range`;
            lastToast.results.push('no attack: a FT cannot attack at Long Range through an obstructed LOS; its DR still counts for its X# (ASLRB A22.32)');
          }
          for (const w of weaponSounds((p['attack'] as { parts: PieceId[] }).parts)) snd(w.name, 0, w.params);
          snd('hit.none', 400);
          delay = 450;
          break;
        }
        case 'sk1.fire.noDr': {
          // Full ASL: no DR made, the attack able to have no result there (ASLRB A14.1); the log line says why.
          const target = (p['attack'] as { target: HexId }).target;
          const from = (p['from'] as HexId[]).filter((h) => h !== target);
          const parts = (p['attack'] as { parts: PieceId[] }).parts;
          if (from.length) fx.push({ id: nextId.current++, kind: 'tracer', from, to: target, color: 0xa8b098, ...sideOf(parts) });
          fx.push({ id: nextId.current++, kind: 'text', hex: target, text: 'NO DR: NO EFFECT POSSIBLE', color: 0xa8b098, delay: from.length ? 350 : 0 });
          for (const w of weaponSounds(parts)) snd(w.name, 0, w.params);
          delay = 450;
          break;
        }
        case 'sk1.fire.dm':
          for (const u of p['units'] as PieceId[]) desperate.add(u);
          break;
        case 'sk1.fire.result': {
          const r = p['result'] as IftResult;
          const text = (p['critical'] ? 'eliminated (Critical Hit)' : resultText(r)) + (desperate.has(p['unit'] as PieceId) ? ' · DM' : '');
          const bad = r.kind !== 'none';
          unitText(p['unit'] as string, text.toUpperCase(), bad ? 0xffb347 : 0xa8b098, r.kind === 'KIA' || r.kind === 'K', r.kind === 'none' ? 'hit.none' : r.kind === 'KIA' || r.kind === 'K' ? 'hit.kia' : 'hit.mc');
          if (lastToast) {
            const own = ((p['explain'] as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter(Boolean).join(', ');
            const who = resultName(p['unit'] as string);
            if (who) lastToast.results.push(`${who}: ${text}${own ? ` (final ${p['finalDr']}: ${own})` : ''}`);
            if (bad) lastToast.tone = 'bad';
          }
          affected(p['unit'] as string, text, bad ? 'bad' : undefined);
          break;
        }
        case 'sk1.check': {
          const kind = p['kind'] as string;
          const rally = kind === 'rally';
          const outcome = p['outcome'] as string;
          // Rally outcomes are their own words (SK1 3.1); morale/pin checks use the IFT outcome table.
          // A SMC's casualty-reduction result is a wound (SK1 3.2): say so, as its counter may not change.
          const wound = outcome === 'reduced' ? checkOutcomeText(env, p['unit'] as string, outcome) : null;
          const woundText = wound && wound !== 'reduced' ? { text: wound.toUpperCase(), color: 0xff5f55, tone: 'bad' as const } : null;
          const o = woundText ?? (rally
            ? outcome === 'rallied'
              ? { text: 'RALLIED', color: 0x9fe07a, tone: 'good' as const }
              : outcome === 'reduced'
                ? { text: 'REDUCED', color: 0xff5f55, tone: 'bad' as const }
                : { text: 'NOT RALLIED', color: 0xf0d060, tone: 'bad' as const }
            : OUTCOME_TEXT[outcome]);
          if (!o) break;
          const good = o.tone === 'good';
          const sound: SfxName = rally
            ? good
              ? 'rally'
              : 'rally.fail'
            : good
              ? 'hit.pass'
              : outcome === 'pinned'
                ? 'hit.pin'
                : outcome === 'broken'
                  ? 'hit.break'
                  : 'hit.kia';
          const unit = p['unit'] as string;
          unitText(unit, o.text, good ? 0x9fe07a : o.color, !good && !rally, sound);
          if (lastToast) {
            // Like a fire attack's detail line: what was needed and every DRM that went into the roll.
            const drm = (p['drm'] as number | undefined) ?? (p['final'] as number) - (p['dr'] as number);
            const notes = ((p['explain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean);
            const fpf = p['reason'] === 'FPF';
            if (fpf) {
              // No roll of its own: the FPF attack's Original DR is a NMC on its firers (SK1 3.3.1), so it
              // joins the attack's card rather than replacing what the attack was.
              const line = `then FPF NMC on the firers: Original DR ${p['dr']}${notes.length ? ` (${notes.join(', ')})` : ''}`;
              if (!lastToast.detail?.includes(line)) lastToast.detail = `${lastToast.detail ?? ''} · ${line}`;
            } else {
              // What raised the Morale (full ASL: a Commissar's +1, ASLRB A25.221); his "no DM" is among the notes (A25.222).
              const raised = ((p['targetExplain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean);
              const need = `${rally ? 'morale' : `${kind} vs`} ${p['target']}${raised.length ? ` (${raised.join(', ')})` : ''}`;
              lastToast.detail = [need, `DRM ${drm >= 0 ? '+' : ''}${drm}`, ...notes].join(' · ');
            }
            const leader = p['leader'] as string | null | undefined;
            if (leader && !lastToast.firers.some((u) => u.id === leader)) lastToast.firers.push(chip(leader));
            const why = rally && outcome === 'reduced' ? `original 12: ${woundText ? wound : 'casualty reduced'}` : `${fpf ? 'FPF NMC ' : ''}${o.text.toLowerCase()} (${p['final']} vs ${p['target']})`;
            const who = resultName(unit);
            if (who) lastToast.results.push(`${who}: ${why}`);
            lastToast.tone = good ? (lastToast.tone === 'bad' ? 'bad' : 'good') : 'bad';
          }
          affected(unit, o.text.toLowerCase(), good ? 'good' : 'bad');
          break;
        }
        case 'ssr.variableReinforcements': {
          // The toast for the dr says what it brought.
          const v = p as { def: string; count: number; rule: string };
          const d = counters[v.def];
          if (lastToast) {
            lastToast.results.push(`${v.count}× ${d ? defLabel(d) : v.def} enter this turn (${v.rule})`);
            lastToast.tone = 'good';
          }
          break;
        }
        case 'ssr.entryOrderDr': {
          const v = p as { turns: Record<string, number> };
          const forces = (env.statics as Statics).scenario.forces;
          if (lastToast) {
            for (const [f, t] of Object.entries(v.turns)) lastToast.results.push(`${forces.find((x) => x.id === f)?.group ?? f}: Turn ${t}`);
            lastToast.tone = 'good';
          }
          break;
        }
        case 'ssr.entryLosses': {
          const v = p as { count: number; from: string; to: string };
          const from = counters[v.from];
          const to = counters[v.to];
          if (lastToast) {
            lastToast.results.push(`${v.count}× ${from ? defLabel(from) : v.from} → ${to ? defLabel(to) : v.to}`);
            lastToast.tone = v.count ? 'bad' : 'good';
          }
          break;
        }

        case 'ssr.leaderRelief': {
          // LMA5 SSR 4: the leader relieved of command and who comes in his place.
          const v = p as { unit: string; name: string; rule: string; replacement: { name: string; turn: number } };
          if (lastToast) {
            lastToast.results.push(`${v.name} relieved: Pinned for the rest of the game · ${v.replacement.name} enters on Turn ${v.replacement.turn} (${v.rule})`);
            lastToast.tone = 'bad';
          }
          unitText(v.unit, 'RELIEVED', 0xff8a65);
          affected(v.unit, 'relieved', 'bad');
          break;
        }
        case 'ssr.forceChart': {
          const v = p as { counts: Record<string, number>; vp: number | null; chart: string };
          if (lastToast) {
            lastToast.results.push(
              `${Object.entries(v.counts)
                .map(([def, n]) => `${n}× ${counters[def] ? defLabel(counters[def]!) : def}`)
                .join(', ')}${v.vp !== null ? ` · ${v.vp} VP to win` : ''} (${v.chart})`,
            );
            lastToast.tone = 'good';
          }
          break;
        }
        case 'sk1.leaderCreation': {
          const leader = p['leader'] as string | null;
          const unit = p['unit'] as string;
          if (lastToast) {
            lastToast.results.push(leader ? `${labelOf(leader)} created: field promotion for ${labelOf(unit)}` : `no leader created (dr ${p['dr']})`);
            if (leader) lastToast.tone = lastToast.tone === 'bad' ? 'bad' : 'good';
          }
          if (leader) {
            unitText(leader, 'LEADER CREATED', 0x9fe07a, true, 'hit.pass');
            affected(leader, 'created', 'good');
          }
          break;
        }
        // Full ASL Heat of Battle (ASLRB A15.1–A15.5): the HoB DR's toast lists what it did; the unit says it on the board.
        case 'asl.hob': {
          const unit = p['unit'] as string;
          const who = resultName(unit);
          const results = (p['results'] as string[]).map((r) => ({ hero: 'hero', harden: 'Battle Hardening', berserk: 'BERSERK', surrender: 'SURRENDER' })[r] ?? r);
          if (lastToast && who) {
            const notes = ((p['explain'] as { label?: string }[] | undefined) ?? []).map((n) => n.label).filter(Boolean);
            lastToast.detail = [`Heat of Battle DR ${p['dr']} → ${p['final']}`, ...notes].join(' · ');
            lastToast.results.push(`${who}: ${results.join(', ')}`);
            lastToast.tone = (p['results'] as string[]).some((r) => r === 'surrender') ? 'bad' : 'good';
          }
          break;
        }
        // Full ASL Battlefield Integrity (ASLRB A16.2, A16.3): the check's or the attempt's toast gives its DRM and result.
        case 'asl.integrity.check': {
          if (lastToast) {
            const elr = (p['elr'] as { group: string; from: number; to: number }[]).find((x) => x.group === 'side');
            lastToast.detail = [`Final ${p['final']}`, ...(p['cases'] as { label: string }[]).map((c) => c.label)].join(' · ');
            lastToast.results.push(p['lowered'] ? `ELR ${elr ? `${elr.from} → ${elr.to}` : 'lowered'}` : 'No ELR loss');
            lastToast.tone = p['lowered'] ? 'bad' : 'good';
          }
          break;
        }
        case 'asl.integrity.regain': {
          if (lastToast && p['attempt']) {
            const elr = (p['elr'] as { group: string; from: number; to: number }[]).find((x) => x.group === 'side');
            lastToast.detail = [`Final ${p['final']} (needs ≤ 2)`, ...(p['cases'] as { label: string }[]).map((c) => c.label)].join(' · ');
            lastToast.results.push(p['success'] ? (elr ? `ELR ${elr.from} → ${elr.to}` : 'Integrity Base Losses cleared') : 'ELR not regained');
            lastToast.tone = p['success'] ? 'good' : 'neutral';
          }
          break;
        }
        case 'asl.hob.hero': {
          const hero = p['hero'] as string | null;
          if (hero) {
            unitText(hero, 'HERO', 0xffd54a, true, 'rally');
            affected(hero, 'hero created', 'good');
          }
          break;
        }
        case 'asl.hob.heroic':
          unitText(p['unit'] as string, 'HEROIC', 0xffd54a, true, 'rally');
          affected(p['unit'] as string, 'heroic', 'good');
          break;
        case 'asl.hob.hardened':
          if (!p['accepted'] && lastToast) lastToast.results.push(`${labelOf(p['unit'] as string)}: Battle Hardening refused`);
          // A Fanatic hardening exchanges no counter: said here (an exchange says it on `piece.replaced`).
          if (p['accepted'] && p['to'] === 'fanatic') {
            unitText(p['unit'] as string, 'FANATIC', 0x9fe07a, false, 'rally');
            affected(p['unit'] as string, 'fanatic', 'good');
          }
          break;
        case 'asl.berserk':
          unitText(p['unit'] as string, 'BERSERK', 0xff8c00, true, 'hit.break');
          affected(p['unit'] as string, 'berserk', 'bad');
          break;
        case 'asl.berserk.tc': {
          if (lastToast) {
            lastToast.results.push(`${labelOf(p['unit'] as string)}: Berserk TC ${p['final']} vs ${p['morale']}: ${p['passed'] ? 'BERSERK' : 'stays'}`);
            lastToast.tone = p['passed'] ? 'bad' : 'neutral';
          }
          break;
        }
        case 'asl.berserk.ended':
          unitText(p['unit'] as string, 'NO LONGER BERSERK', 0x9fe07a, false);
          break;
        case 'asl.hob.surrender':
          unitText(p['unit'] as string, 'SURRENDERS', 0xff5f55, true, 'hit.break');
          affected(p['unit'] as string, 'surrenders', 'bad');
          break;
        // Full ASL Fire, rubble and wind (ASLRB B25, B24): the roll's toast says what it did, the board shows it.
        case 'asl.fire.ntc': {
          if (lastToast) {
            lastToast.results.push(`${labelOf(p['unit'] as string)}: NTC ${p['passed'] ? 'passed' : 'failed: no Kindling attempt'}`);
            lastToast.tone = p['passed'] ? 'good' : 'bad';
          }
          break;
        }
        case 'asl.entrench.attempt': {
          const dug = p['success'] as boolean;
          if (lastToast) {
            lastToast.results.push(`${labelOf(p['unit'] as string)}: needs ≤ ${5 - (p['drm'] as number)}: ${dug ? `a FOXHOLE ${p['capacity']}S` : `no${p['labor'] !== undefined ? ` · Labor ${p['labor']}` : ''}`} · TI`);
            lastToast.tone = dug ? 'good' : 'neutral';
          }
          break;
        }
        case 'asl.fire.kindle': {
          const flame = p['flame'] as boolean;
          if (lastToast) {
            lastToast.results.push(`${labelOf(p['unit'] as string)}: needs ${p['needed']}${(p['drm'] as number) ? ` (${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']})` : ''}: ${flame ? 'a FLAME' : 'no fire'}`);
            lastToast.tone = flame ? 'good' : 'neutral';
          }
          if (flame) fx.push({ id: nextId.current++, kind: 'burst', hex: hexOfLoc(p['loc'] as string), color: 0xff8c00, delay });
          break;
        }
        case 'asl.fire.attackFlame': {
          if (lastToast) {
            lastToast.results.push(`Flame in ${hexLabel(hexOfLoc(p['loc'] as string))}: needs ${p['needed']}: ${p['flame'] ? 'a FLAME' : 'no fire'}`);
            if (p['flame']) lastToast.tone = 'bad';
          }
          break;
        }
        case 'asl.fire.blazeCheck': {
          const o = p['outcome'] as string;
          if (lastToast) {
            lastToast.results.push(`${hexLabel(hexOfLoc(p['loc'] as string))}: ${o === 'blaze' ? 'BLAZE' : o === 'out' ? 'the Flame goes out' : 'still a Flame'} (needs ${p['needed']})`);
            lastToast.tone = o === 'blaze' ? 'bad' : 'neutral';
          }
          if (o === 'blaze') fx.push({ id: nextId.current++, kind: 'burst', hex: hexOfLoc(p['loc'] as string), color: 0xe11e14, delay });
          break;
        }
        case 'asl.fire.spread': {
          const to = p['to'] as string;
          if (p['dr'] && lastToast) {
            lastToast.results.push(`${hexLabel(hexOfLoc(p['from'] as string))} → ${hexLabel(hexOfLoc(to))}: ${p['flame'] ? 'SPREADS' : 'no spread'} (needs ${p['needed']})`);
            if (p['flame']) lastToast.tone = 'bad';
          }
          if (p['flame']) fx.push({ id: nextId.current++, kind: 'text', hex: hexOfLoc(to), text: p['auto'] === 'gust' ? (p['far'] ? 'GUST: FIRE SPREADS 2 HEXES' : 'GUST: FIRE SPREADS') : p['auto'] === 'heavy' ? 'WIND: FIRE SPREADS' : 'FIRE SPREADS', color: 0xff8c00, delay });
          break;
        }
        case 'asl.fire.eliminated': {
          for (const u of p['units'] as string[]) unitText(u, 'LOST IN THE BLAZE', 0xff3b30, true, 'hit.kia');
          break;
        }
        case 'asl.fire.extinguish': {
          const o = p['outcome'] as string;
          if (lastToast) {
            lastToast.results.push(`${hexLabel(hexOfLoc(p['loc'] as string))}: ${o === 'extinguished' ? 'FLAME OUT' : o === 'hampered' ? 'Hampered this Player Turn' : `no effect${p['labor'] !== undefined ? ` · Labor ${p['labor']}` : ''}`}`);
            lastToast.tone = o === 'extinguished' ? 'good' : 'neutral';
          }
          break;
        }
        case 'asl.rubble.check': {
          if (lastToast) {
            lastToast.results.push(`Rubble dr ${p['dr']}${(p['drm'] as number) ? ` +${p['drm']} stone` : ''} vs ${p['kia']}KIA: ${p['rubbled'] ? 'the building COLLAPSES' : 'the building stands'}`);
            if (p['rubbled']) lastToast.tone = 'bad';
          }
          break;
        }
        case 'asl.rubble': {
          const hex = p['hex'] as HexId;
          snd('building.collapse', delay);
          fx.push({ id: nextId.current++, kind: 'burst', hex, color: 0xb0b0b0, delay });
          fx.push({ id: nextId.current++, kind: 'text', hex, text: p['by'] === 'falling' ? 'FALLING RUBBLE' : 'COLLAPSE', color: 0xd0d0d0, delay, big: true });
          delay += 600;
          break;
        }
        case 'asl.rubble.falling': {
          if (lastToast) {
            lastToast.results.push(`Falling rubble from ${hexLabel(p['hex'] as string)}: colored ${(p['dr'] as number[])[1]}${(p['drm'] as number) ? ` +${p['drm']}` : ''}: ${p['falls'] ? `FALLS into ${hexLabel((p['to'] as string | undefined) ?? '')}` : 'stays'}`);
            if (p['falls']) lastToast.tone = 'bad';
          }
          break;
        }
        case 'asl.wind.changeDr': {
          if (lastToast) {
            lastToast.results.push(p['gusts'] ? 'GUSTS this Player Turn' : p['change'] !== null ? 'the wind changes' : 'no change');
            if (p['gusts']) lastToast.tone = 'bad';
          }
          break;
        }
        case 'piece.eliminated': {
          const id = p['id'] as string;
          const pc = state.pieces[id];
          faceAt(id).dead = true;
          face(id, 'eliminated');
          // A "?" taken off the board is no casualty (ASLRB A12.11): no ELIMINATED text, no kill sound, no chip on the DR's card.
          if (pc && isCz(pc)) break;
          if (pc && pc.loc.kind === 'eliminated' && (pc.defId.includes('.L') || !/sw/.test(id))) {
            unitText(id, 'ELIMINATED', 0xff3b30, true, 'hit.kia');
            affected(id, 'eliminated', 'bad');
          }
          // A FT removed on its breakdown DR (SK1 4.2; ASLRB A22.5): on the toast of the DR that removed it, as in the log.
          if (pc && lastToast && /removed/.test(String(p['reason'] ?? '')) && (defOf(env, pc) as { type?: string }).type === 'FT') lastToast.results.push(`${chip(id).label} removed (breakdown: Original DR ≥ its X#)`);
          break;
        }
        case 'piece.tagged': {
          // Flips: a unit breaking or rallying, a weapon malfunctioning or repaired.
          const id = p['id'] as string;
          const tags = p['tags'] as Record<string, unknown>;
          if ('broken' in tags) {
            faceAt(id).broken = tags['broken'] === true;
            face(id, tags['broken'] === true ? 'broken' : 'rallied');
          } else if ('malf' in tags) {
            faceAt(id).malf = tags['malf'] === true;
            // A vehicular MG (SK4 7.8) has no counter of its own: its vehicle reports the malfunction
            // (a repair has its own event below).
            const mg = vehicleMgHolder(id);
            if (mg && tags['malf'] === true) {
              unitText(mg.vehicle, `${mg.type} MALFUNCTION`, 0xff8a65, true, 'hit.break');
              affected(mg.vehicle, `${mg.type} malfunctioned`, 'bad');
            } else if (!mg) face(id, tags['malf'] === true ? 'malf' : 'repaired');
          }
          break;
        }
        case 'sk3.vehicle.repair': {
          // RPh repair of a vehicle's MA or MG (SK4 3.1 c, 7.8): a dr of 1 repairs, a 6 disables it for good.
          const vehicle = p['vehicle'] as PieceId;
          const weapon = p['weapon'] as PieceId | 'ma';
          const what = weapon === 'ma' ? 'MA' : (vehicleMgHolder(weapon)?.type ?? 'MG');
          const result = p['result'] as 'repaired' | 'disabled' | 'none';
          if (result === 'repaired') {
            unitText(vehicle, `${what} REPAIRED`, 0x9fe07a, true);
            affected(vehicle, `${what} repaired`, 'good');
          } else if (result === 'disabled') {
            unitText(vehicle, `${what} DISABLED`, 0xff3b30, true, 'hit.break');
            affected(vehicle, `${what} disabled${weapon === 'ma' ? ' · Recalled' : ''}`, 'bad');
          } else affected(vehicle, `${what} still malfunctioned`);
          break;
        }
        case 'sk1.cc.attack': {
          const hex = p['hex'] as HexId;
          fx.push({ id: nextId.current++, kind: 'burst', hex, color: 0xff6a3a, delay });
          fx.push({ id: nextId.current++, kind: 'text', hex, text: String(p['result']).toUpperCase(), color: 0xffa070, delay: delay + 150, big: true });
          snd('cc', delay);
          delay += 500;
          const toast = ccToasts[p['side'] as string] ?? lastToast;
          if (toast) {
            toast.detail = `${p['odds']} · kill ≤ ${p['kill']}`;
            toast.results.push(String(p['result']));
          }
          break;
        }
        case 'piece.replaced':
          // Losses before entry (SSR) strike counters still offboard: the dr's toast says what they were.
          if (p['reason'] === 'ssr') break;
          faceAt(p['id'] as string).defId = p['defId'] as string;
          // Two half-squads recombined into a squad (SK4 8.4), or a squad deployed into half-squads, is no loss: the counter
          // turns over without the shudder of a bad result, and a recombination says so.
          if (p['reason'] === 'recombine' || p['reason'] === 'deploy') {
            face(p['id'] as string, 'rallied');
            // A squad deployed at setup is part of placing the force: nothing to call out.
            if (p['reason'] === 'recombine' || state.phase !== 'setup') {
              const word = p['reason'] === 'recombine' ? 'recombined' : 'deployed';
              unitText(p['id'] as string, word.toUpperCase(), 0x9fe07a, false, 'ui.flip');
              affected(p['id'] as string, word, 'good');
            }
            break;
          }
          // Full ASL Battle Hardening (ASLRB A15.3): an exchange for a better unit, unbroken and unpinned.
          if (p['reason'] === 'bh') {
            face(p['id'] as string, 'rallied');
            unitText(p['id'] as string, 'BATTLE HARDENED', 0x9fe07a, false, 'rally');
            affected(p['id'] as string, 'battle hardened', 'good');
            break;
          }
          // Full ASL: a leader made a Commissar at setup (ASLRB A25.22): an exchange the owner chose.
          // The exchange is made as setup ends, when the Player Turn's wheel comes on: the float waits until it has gone.
          if (p['reason'] === 'commissar-sub') {
            const wheel = WHEEL_TIMING[level];
            delay = Math.max(delay, wheel.enter + wheel.holdTurn + wheel.exit);
            face(p['id'] as string, 'rallied');
            unitText(p['id'] as string, 'COMMISSAR', 0xff6b5a, false, 'ui.flip');
            break;
          }
          face(p['id'] as string, 'reduced');
          // Full ASL: a unit failing to rally under a Commissar is Replaced by the next lower one (ASLRB A25.222).
          if (p['reason'] === 'commissar') {
            unitText(p['id'] as string, 'COMMISSAR', 0xff6b5a, false, 'hit.break');
            const was = counters[p['from'] as string];
            const now = counters[p['defId'] as string];
            if (lastToast && !hiddenFrom(p['id'] as string)) lastToast.results.push(`${was ? defLabel(was) : String(p['from'] ?? '')} → ${now ? defLabel(now) : String(p['defId'])}: Replaced under the Commissar (ASLRB A25.222)`);
            affected(p['id'] as string, 'replaced', 'bad');
            break;
          }
          // An ELR replacement is not a Casualty Reduction: its own event (next) says what happened; nor is a Japanese Step
          // Reduction (its check's outcome already said so, SK4 8.1.2).
          if (p['reason'] === 'elr' || p['reason'] === 'step') break;
          unitText(p['id'] as string, p['reason'] === 'rally' ? 'REPLACED' : 'REDUCED', 0xff8a65, false, 'hit.break');
          affected(p['id'] as string, 'reduced', 'bad');
          break;
        case 'sk1.elr': {
          const unit = p['unit'] as string;
          const was = counters[p['from'] as string];
          const from = was ? `${NATION[was.nationality] ?? was.nationality} ${defLabel(was)}` : (p['from'] as string);
          unitText(unit, 'ELR', 0xff8a65);
          if (lastToast) lastToast.results.push(`${from} → ${labelOf(unit)}: ELR replacement (failed by ${p['failedBy']}, ELR ${p['elr']})`);
          affected(unit, 'elr', 'bad');
          break;
        }
        case 'piece.moved': {
          // Units on the move (the first of a stack sounds for all); counters set down during setup.
          const pc = state.pieces[p['id'] as string];
          const loc = p['loc'] as { kind: string };
          if (stepped || !pc || defOf(env, pc).kind === 'sw') break;
          if (vehicleMoving && loc.kind === 'hex' && defOf(env, pc).kind !== 'vehicle') break;
          stepped = true;
          if (state.phase === 'setup' || loc.kind === 'offboard') snd('ui.place', 0);
          else if (loc.kind === 'hex' && defOf(env, pc).kind === 'vehicle') snd(vehicleMoveSound(defOf(env, pc)), engineStarted ? 1500 : 0);
          else if (loc.kind === 'hex') snd(state.phase === 'RtPh' ? 'rout' : 'move.step', 0);
          break;
        }
        case 'hex.marker':
          if (p['key'] === 'smoke' && p['value']) snd('move.smoke', 0);
          break;
        // ---------------------------------------------------------------- SK2: Guns and ordnance
        case 'sk2.ordnance.shot': {
          const weapon = p['weapon'] as PieceId;
          const target = p['target'] as HexId;
          const outcome = p['outcome'] as string;
          const ammo = p['ammo'] as string | undefined;
          // The Gun never had the Special Ammo it announced: it has not fired (SK4 6.2).
          if (outcome === 'noAmmo') {
            fx.push({ id: nextId.current++, kind: 'text', hex: hexOfPiece(state, weapon) ?? target, text: `NO ${ammo === 'SMOKE' ? 'SMOKE' : ammo ?? 'AMMO'}`, color: 0xb0b0b0, delay: 0, big: true });
            snd('hit.none', 0);
            delay = 450;
            if (lastToast) {
              lastToast.target = hexLabel(target);
              lastToast.results.push(`no ${ammo === 'SMOKE' ? 'Smoke' : ammo} (not fired)`);
              lastToast.tone = 'neutral';
            }
            break;
          }
          const hit = outcome !== 'miss';
          ordnanceFired.add(weapon);
          const from = hexOfPiece(state, weapon);
          if (from) fx.push({ id: nextId.current++, kind: 'tracer', from: [from], to: target, color: hit ? 0xffc85a : 0xb0b0b0, ...sideOf([weapon]) });
          fx.push({ id: nextId.current++, kind: 'text', hex: target, text: hit && (ammo === 'SMOKE' || ammo === 'WP') ? (ammo === 'WP' ? 'WP' : 'SMOKE') : outcome === 'ch' ? 'CRITICAL HIT!' : hit ? 'HIT' : 'MISS', color: outcome === 'ch' ? 0xff5f55 : hit ? 0xffb347 : 0xa8b098, delay: 250, big: hit });
          // The weapon fires; a moment later the round arrives: Smoke or WP bursts, AP rings off the
          // armor it hit, HE explodes, and a miss tears past to land beyond.
          const wpn = state.pieces[weapon];
          const launch = wpn ? ordnanceSound(defOf(env, wpn)) : null;
          snd(launch?.name ?? 'fire.cannon', 0, launch?.params);
          const kinetic = ammo === 'AP' || ammo === 'APCR' || ammo === 'APDS' || ammo === 'HEAT';
          if (!hit) snd('impact.miss', 300);
          else if (ammo === 'SMOKE' || ammo === 'WP') snd('move.smoke', 350);
          else if (p['targetType'] === 'VTT' && kinetic) snd('impact.armor', 350);
          else snd('fire.explosion', 350);
          delay = 500;
          if (lastToast) {
            const drm = p['drm'] as number;
            const notes = ((p['explain'] as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter(Boolean).join(', ');
            lastToast.detail = `${p['intensive'] ? 'Intensive Fire · ' : ''}${p['targetType']}${ammo && ammo !== 'HE' ? ` · ${ammo === 'SMOKE' ? 'Smoke' : ammo}` : ''} · range ${p['range']} · TH ${p['th']}${p['red'] ? ' (red)' : ''} · DRM ${drm >= 0 ? '+' : ''}${drm}${notes ? ` (${notes})` : ''}`;
            // A Gun shows its crew beside it; a vehicle's Main Armament is the vehicle itself, shown once.
            const firer = p['firer'] as PieceId | undefined;
            lastToast.firers = [chip(weapon), ...(firer && firer !== weapon ? [chip(firer)] : [])];
            lastToast.target = hexLabel(target);
            lastToast.results.push(hit && (ammo === 'SMOKE' || ammo === 'WP') ? `${ammo === 'WP' ? 'WP' : 'Smoke'} placed${outcome === 'ch' ? ' (Critical Hit)' : ''}` : outcome === 'ch' ? 'CRITICAL HIT' : hit ? 'HIT' : 'miss');
            lastToast.tone = hit ? 'bad' : 'neutral';
          }
          break;
        }
        case 'sk2.ordnance.noLos': {
          const weapon = p['weapon'] as PieceId;
          const target = p['target'] as HexId;
          const from = hexOfPiece(state, weapon);
          if (from) {
            fx.push({ id: nextId.current++, kind: 'tracer', from: [from], to: target, color: 0xff4040, ...sideOf([weapon]) });
            fx.push({ id: nextId.current++, kind: 'text', hex: from, text: 'NO LOS', color: 0xff6a6a, delay: 350, big: true });
          }
          snd('hit.none', 400);
          delay = 450;
          break;
        }
        case 'sk2.ordnance.rof': {
          if (!lastToast) break;
          const kept = p['kept'] as boolean;
          const why = p['why'] as string | null;
          if (kept) {
            lastToast.detail = `${lastToast.detail ?? ''} · keeps ROF`;
            rofKept([p['weapon'] as PieceId], `coloured dr ${p['colored']}: keeps ROF (ASLRB C2.24)`);
          }
          else if (why && why !== 'exceeded') lastToast.detail = `${lastToast.detail ?? ''} · loses ROF: ${gunRofLossText(why)}`;
          break;
        }
        case 'sk2.acquired': {
          if (!lastToast) break;
          lastToast.results.push(`acquired (-${p['level']})`);
          break;
        }
        case 'sk2.gun.malf': {
          const gun = p['gun'] as PieceId;
          unitText(gun, p['removed'] ? 'GUN REMOVED' : 'GUN MALFUNCTION', 0xff8a65, true, 'hit.break');
          affected(gun, p['removed'] ? 'removed' : 'malfunctioned', 'bad');
          break;
        }
        case 'sk2.gun.destroyed': {
          const gun = p['gun'] as PieceId;
          unitText(gun, 'GUN DESTROYED', 0xff3b30, true, 'hit.kia');
          affected(gun, 'destroyed', 'bad');
          break;
        }
        case 'sk2.gun.captured': {
          const gun = p['gun'] as PieceId;
          unitText(gun, 'CAPTURED', 0xffc85a, true, 'ui.place');
          break;
        }
        case 'sk2.gun.ca':
          if (p['reason'] !== 'setup') snd('ui.flip', 0);
          break;
        case 'sk3.vehicle.faced':
          snd(p['vca'] !== undefined && p['vca'] !== p['fromVca'] ? 'vehicle.turn' : 'vehicle.turret', 0);
          break;
        case 'sk3.vehicle.motionTurn':
          snd('vehicle.turret', 0);
          break;
        case 'sk2.gun.manhandle': {
          const gun = p['gun'] as PieceId;
          const outcome = p['outcome'] as string;
          unitText(gun, outcome === 'failed' ? 'STUCK' : outcome === 'stopped' ? 'PUSHED (STOPS)' : 'PUSHED', outcome === 'failed' ? 0xff8a65 : 0x9fe07a, false, outcome === 'failed' ? 'ui.deny' : 'move.step');
          if (lastToast) {
            lastToast.detail = `M${p['m']} · DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}`;
            lastToast.results.push(outcome === 'failed' ? 'the Gun does not move' : outcome === 'stopped' ? 'moved, and stops' : 'moved');
            lastToast.tone = outcome === 'failed' ? 'bad' : 'good';
          }
          break;
        }
        case 'sk3.toKill': {
          const target = p['target'] as PieceId;
          const result = p['result'] as string;
          const tk = p['finalTk'] as number | null;
          const mol = p['ammo'] === 'MOL';
          const flame = mol || p['ammo'] === 'FT';
          // A MOL's To Kill DR is its attack's DR (ASLRB A22.612): told on that attack's toast, after the IFT results.
          if (mol && molToast) lastToast = molToast;
          // A FT's To Kill attack has no IFT attack before it: the FT is heard here (ASLRB A22.34).
          if (p['ammo'] === 'FT' && !(lastToast && ftHeard.has(lastToast))) for (const w of weaponSounds([p['weapon'] as PieceId])) snd(w.name, 0, w.params);
          // A MOL: below the Final TK# a burning wreck, equal eliminated (A22.612).
          const tkDr = ((p['dr'] as number[] | null) ?? []).reduce((a, b) => a + b, 0);
          const killText = mol ? (tkDr < (tk ?? 0) ? 'BURNING WRECK' : 'ELIMINATED') : 'DESTROYED';
          if (lastToast) {
            const aerial = p['ammo'] === 'DC' && dcAerial === target;
            lastToast.label = `${mol ? 'MOL ' : p['ammo'] === 'FT' ? 'Flamethrower ' : ''}To Kill: ${aerial ? 'Aerial AF' : `${p['location']} ${p['facing']}`}`;
            lastToast.detail = tk === null ? `${p['ammo']} has no To Kill number` : flame ? flameTkDetail(p) : `${p['ammo']}${p['ch'] ? ' Critical Hit ×2' : ''} TK ${p['modifiedTk']} − ${aerial ? 'Aerial ' : ''}AF ${p['af']} = Final TK ${tk} · kills below ${tk}`;
            lastToast.target = chip(target).label;
            lastToast.results.push(
              `${flame ? `${chip(target).label}: ` : ''}${result === 'kill' ? killText : result === 'immobilized' ? 'IMMOBILIZED' : result === 'shock' ? 'SHOCK' : result === 'stun' ? (p['stunned'] === 'STUN' ? 'STUN' : 'Stun') : result === 'possibleShock' ? (p['shocked'] ? 'Possible Shock: crew fails → SHOCK' : 'Possible Shock: crew holds') : result === 'dud' ? 'dud (12)' : 'no effect'}`,
            );
            lastToast.tone = result === 'none' || result === 'dud' || (result === 'possibleShock' && !p['shocked']) ? 'neutral' : 'bad';
          }
          // The AFV's chip under a flame or DC attack's toast: its result is on the line above, not again under the counter.
          const once = flame || p['ammo'] === 'DC';
          affected(target, once ? undefined : result === 'kill' ? 'destroyed' : result === 'none' || result === 'dud' ? undefined : result, result === 'none' || result === 'dud' ? undefined : 'bad');
          if (result === 'kill') snd('hit.kia', 0);
          else if (result !== 'none' && result !== 'dud') snd('hit.break', 200);
          break;
        }
        case 'sk3.paatc': {
          const unit = p['unit'] as PieceId;
          const passed = p['passed'] as boolean;
          unitText(unit, passed ? 'PAATC PASSED' : 'PAATC FAILED · PINNED', passed ? 0x9fe07a : 0xff8a65, !passed, passed ? 'ui.flip' : 'ui.deny');
          if (lastToast) {
            lastToast.label = `PAATC: ${chip(unit).label} vs ${chip(p['vehicle'] as PieceId).label}`;
            lastToast.detail = `morale ${p['morale']}${(p['drm'] as number) ? ` · DRM ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''}`;
            lastToast.results.push(passed ? 'passes' : 'fails: pinned');
            lastToast.tone = passed ? 'good' : 'bad';
            lastToast.units = [chip(unit)];
          }
          break;
        }
        case 'sk3.cc.vsVehicle': {
          const hex = hexOfPiece(state, p['vehicle'] as PieceId);
          const result = p['result'] as string;
          if (hex) {
            fx.push({ id: nextId.current++, kind: 'burst', hex, color: 0xff6a3a, delay });
            fx.push({ id: nextId.current++, kind: 'text', hex, text: result === 'eliminated' ? 'DESTROYED' : result === 'immobilized' ? 'IMMOBILIZED' : result === 'casualtyReduction' ? 'CASUALTY REDUCTION' : 'NO EFFECT', color: 0xffa070, delay: delay + 150, big: true });
            snd('cc', delay);
            delay += 500;
          }
          if (lastToast) {
            lastToast.label = `${p['reaction'] ? 'CC Reaction Fire' : 'Close Combat'} vs ${chip(p['vehicle'] as PieceId).label}`;
            lastToast.detail = `CCV ${p['ccv']} · DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}${p['third'] !== undefined ? ` · third die ${p['third']}` : ''}`;
            lastToast.results.push(result === 'eliminated' ? 'DESTROYED' : result === 'immobilized' ? 'IMMOBILIZED' : result === 'casualtyReduction' ? 'original 12: Casualty Reduction' : 'no effect');
            lastToast.tone = result === 'none' ? 'neutral' : result === 'casualtyReduction' ? 'bad' : 'good';
          }
          break;
        }
        case 'sk3.dcPlacement': {
          dcAerial = p['aerialAf'] !== undefined ? (p['vehicle'] as PieceId) : null;
          if (lastToast) {
            const r = p['result'] as string;
            lastToast.label = `${p['thrown'] ? 'Thrown DC: Position DR' : 'DC placement'} vs ${chip(p['vehicle'] as PieceId).label}`;
            lastToast.detail = `DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']} · ${p['final']}`;
            lastToast.results.push(r === 'armor' ? (p['aerialAf'] !== undefined ? `against the Aerial AF ${p['aerialAf']}` : 'against the armor') : r === 'crew' ? 'on the CE crew only' : 'Area Fire on the others, the AFV is spared');
          }
          break;
        }
        case 'sk3.vehicle.wrecked': {
          const v = p['vehicle'] as PieceId;
          unitText(v, 'KNOCKED OUT', 0xff3b30, true, 'fire.explosion');
          face(v, 'wrecked');
          break;
        }
        case 'sk3.vehicle.status': {
          const v = p['vehicle'] as PieceId;
          const st = p['status'] as string;
          const label = st === 'immobilized' ? 'IMMOBILIZED' : st === 'shock' ? 'SHOCK' : st === 'stun' ? 'Stun' : st === 'STUN' ? 'STUN · RECALL' : st === 'bu' ? 'BUTTONS UP' : st === 'uk' ? 'UNCONFIRMED KILL' : 'RECOVERED';
          unitText(v, label, st === 'bu' || st === 'recovered' ? 0xffe066 : 0xff8a65, st !== 'bu', st === 'bu' || st === 'recovered' ? 'ui.flip' : 'hit.break');
          break;
        }
        case 'sk3.vehicle.check': {
          if (lastToast) {
            lastToast.label = `${p['kind']} for the crew of ${chip(p['vehicle'] as PieceId).label}`;
            lastToast.detail = `crew morale ${p['morale']}${p['mod'] ? ` · +${p['mod']}` : ''}`;
            lastToast.results.push(p['passed'] ? 'passes' : 'fails');
            lastToast.tone = p['passed'] ? 'good' : 'bad';
            lastToast.units = [chip(p['vehicle'] as PieceId)];
          }
          break;
        }
        // Full ASL Thrown and Set DC (ASLRB A23.4, A23.6, A23.7, A23.71, A9.74): what each roll did, on its toast.
        case 'asl.dc.throw': {
          const t = p['target'] as string;
          unitText(p['thrower'] as string, 'THROWS DC', 0xffa040);
          fx.push({ id: nextId.current++, kind: 'text', hex: hexOfLoc(t), text: 'DC', color: 0xffa040, delay });
          break;
        }
        case 'asl.dc.malfunction':
        case 'asl.dc.setMalfunction': {
          const set = e.type === 'asl.dc.setMalfunction';
          if (lastToast) {
            lastToast.results.push(set ? `MALFUNCTION: DR ${(p['dr'] as number[]).reduce((a, b) => a + b, 0)}${p['enemies'] ? ` +${p['enemies']} (enemy units there)` : ''} ≥ X# ${p['x']}; the Set DC is removed, no attack` : `MALFUNCTION: DR ≥ X# ${p['x']}; the DC is removed, no attack`);
            lastToast.tone = 'bad';
          }
          snd('ui.deny', delay);
          break;
        }
        case 'asl.dc.detonate': {
          if (lastToast) {
            lastToast.label = `Set DC NTC${p['detonator'] ? ` for ${chip(p['detonator'] as PieceId).label}` : ''}`;
            if (p['morale'] !== undefined) lastToast.detail = `DR ≤ ${(p['morale'] as number) - ((p['drm'] as number | undefined) ?? 0)} (Morale ${p['morale']}${p['drm'] ? `, ${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']}` : ''})`;
            lastToast.results.push(p['passed'] ? 'passes: the Set DC detonates' : 'fails: no detonation (a SW use all the same)');
            lastToast.tone = p['passed'] ? 'good' : 'bad';
          }
          break;
        }
        case 'asl.dc.setDr': {
          // Its dr is secret when the setter is unseen (ASLRB A12.1): only the toast of that dr takes the result.
          if (lastToast && p['dr'] !== undefined && /^Set DC dr/.test(lastToast.label)) {
            lastToast.label = `Set DC dr for ${chip(p['setter'] as PieceId).label}`;
            lastToast.detail = `dr ≤ US# ${p['us']}${p['drm'] ? ` (${(p['drm'] as number) > 0 ? '+' : ''}${p['drm']} leader)` : ''}`;
            lastToast.results.push(p['set'] ? 'DC SET' : 'NOT SET: the DC stays with it');
            lastToast.tone = p['set'] ? 'good' : 'bad';
          } else if (!p['set'] && p['why']) unitText(p['setter'] as string, 'NOT SET', 0xa8b098);
          break;
        }
        case 'asl.dc.setDestruction': {
          if (lastToast) {
            lastToast.results.push(p['destroyed'] ? 'the Set DC is destroyed (Random SW Destruction)' : 'the Set DC survives');
            if (p['destroyed']) lastToast.tone = 'good';
          }
          break;
        }
        // Full ASL Molotov Cocktails (ASLRB A22.611, A22.6111, A22.612).
        case 'asl.mol.check': {
          const passed = p['passed'] as boolean;
          unitText(p['unit'] as string, passed ? 'MOL' : 'NO MOL', passed ? 0xffa040 : 0xa8b098, false, passed ? undefined : 'ui.deny');
          if (lastToast) {
            const drm = p['drm'] as number;
            lastToast.label = `MOL Check: ${chip(p['unit'] as PieceId).label}${p['use'] === 'kindle' ? ' (Kindling)' : ''}`;
            lastToast.detail = `dr ${p['dr']}${drm ? ` ${drm > 0 ? '+' : ''}${drm} (${(p['notes'] as string[]).join(', ')}) = ${p['final']}` : ''} · has a MOL on a final 1-3 (ASLRB A22.611)`;
            lastToast.results.push(passed ? (p['use'] === 'kindle' ? 'MOL: +2 to the Kindling DR' : p['use'] === 'afv' ? 'MOL: the attack\'s DR is its To Kill DR' : 'MOL: +4 FP') : p['use'] === 'kindle' ? 'no MOL: the attempt goes on with no DRM' : p['noAttack'] ? 'no MOL: no attack' : 'no MOL');
            lastToast.tone = passed ? 'good' : 'neutral';
            lastToast.units = [chip(p['unit'] as PieceId)];
          }
          break;
        }
        case 'asl.mol.coloured': {
          const thrower = p['thrower'] as PieceId;
          // The coloured dr is the attack's (A22.6111): its effects go on the attack's toast, not a Morale Check's after it.
          if (molToast) lastToast = molToast;
          const flame = p['flame'] as { loc: string; placed: boolean } | null;
          const breaks = p['colored'] === 6;
          if (breaks && p['breaks']) unitText(thrower, 'MOL THROWER BREAKS', 0xff8a65, true, 'hit.break');
          if (flame?.placed) {
            fx.push({ id: nextId.current++, kind: 'burst', hex: hexOfLoc(flame.loc), color: 0xff6a1a, delay });
            fx.push({ id: nextId.current++, kind: 'text', hex: hexOfLoc(flame.loc), text: 'FLAME', color: 0xffa040, delay: delay + 150, big: true });
            snd('fire.mol', delay);
            delay += 450;
          }
          if (lastToast) {
            const where = flame ? hexLabel(hexOfLoc(flame.loc)) : null;
            const flameText = flame ? (flame.placed ? `Flame in ${where}` : `no Flame in ${where}`) : 'no Flame (not Burnable)';
            lastToast.ringColored = breaks ? `coloured dr 6: ${p['breaks'] ? 'the MOL thrower breaks; ' : ''}its FP and the MOL voided; ${flameText} (ASLRB A22.6111)` : `coloured dr 1: ${flameText} (ASLRB A22.6111)`;
            lastToast.results.push(breaks ? `coloured 6: ${chip(thrower).label} ${p['breaks'] ? 'breaks' : 'is berserk: unaffected'}; its FP and the MOL voided · ${flameText}` : `coloured 1: ${flameText}`);
            if (breaks) lastToast.tone = 'bad';
          }
          break;
        }
        case 'asl.mol.tkNegated': {
          if (molToast) lastToast = molToast;
          if (lastToast) lastToast.results.push('coloured 6: the MOL To Kill attempt is negated, no Collateral Attack (ASLRB A22.612)');
          break;
        }
        case 'sk3.collateral': {
          if (lastToast) {
            const res = p['result'] as { kind: string; n?: number };
            lastToast.results.push(`collateral on the CE crew: ${p['column']} column +${p['drm']} → ${res.kind === 'none' ? 'no effect' : res.kind === 'MC' ? `${res.n}MC` : res.kind === 'K' ? `K/${res.n}` : res.kind === 'KIA' ? `${res.n ?? ''}KIA` : res.kind}`);
          }
          break;
        }
        case 'sk3.areaHit': {
          const eff = p['effect'] as string;
          if (lastToast) lastToast.results.push(`AFV ${p['location']} hit: ${p['spared'] ? 'no effect (Hull Down)' : eff === 'kill' ? 'DESTROYED' : eff === 'shock' ? 'SHOCK' : eff === 'immobilized' ? 'IMMOBILIZED' : 'no effect on the AFV'}`);
          break;
        }
        // Full ASL: a hull hit on a Hull Down vehicle is no hit at all (ASLRB D4.2, B27.52, B9.36).
        case 'asl.hd.hullHit': {
          if (lastToast) lastToast.results.push('hull hit: no effect (Hull Down)');
          break;
        }
        case 'sk3.vehicle.recuperation': {
          const v = p['vehicle'] as PieceId;
          const res = p['result'] as string;
          if (lastToast) {
            lastToast.results.push(res === 'recovered' ? 'recovers' : res === 'uk' ? 'Unconfirmed Kill' : 'burns out: a wreck');
            lastToast.tone = res === 'recovered' ? 'good' : 'bad';
            lastToast.units = [chip(v)];
          }
          if (res === 'recovered') unitText(v, 'RECOVERED', 0x9fe07a, false, 'ui.flip');
          else if (res === 'uk') unitText(v, 'UNCONFIRMED KILL', 0xff8a65, false, 'hit.break');
          break;
        }
        case 'sk3.vehicle.reliability': {
          const r = p['result'] as string;
          if (lastToast) {
            lastToast.results.push(r === 'ok' ? 'the engine runs' : r === 'stall' ? `stalls: ${p['wasted']} MP wasted` : 'breaks down: Immobilized');
            lastToast.tone = r === 'ok' ? 'good' : 'bad';
            lastToast.firers = [chip(p['vehicle'] as PieceId)];
          }
          if (r !== 'ok') unitText(p['vehicle'] as PieceId, r === 'stall' ? 'STALLED' : 'IMMOBILIZED', 0xff8a65, true, 'vehicle.stall');
          break;
        }
        case 'sk3.vehicle.bog': {
          const bogged = p['bogged'] as boolean;
          if (lastToast) {
            const labels = ((p['explain'] as { label?: string }[] | undefined) ?? []).map((x) => x.label).filter(Boolean).join(', ');
            lastToast.detail = `DRM ${(p['drm'] as number) >= 0 ? '+' : ''}${p['drm']}${labels ? ` (${labels})` : ''} · bogs on 12`;
            lastToast.results.push(bogged ? 'BOGGED' : 'passes');
            lastToast.tone = bogged ? 'bad' : 'good';
            lastToast.firers = [chip(p['vehicle'] as PieceId)];
          }
          if (bogged) unitText(p['vehicle'] as PieceId, 'BOGGED', 0xff8a65, true, 'vehicle.bog');
          break;
        }
        case 'sk3.vehicle.unbog': {
          const r = p['result'] as string;
          if (lastToast) {
            lastToast.results.push(r === 'freed' ? `freed (${p['mp']} MP)` : r === 'mired' ? 'MIRED' : 'IMMOBILIZED');
            lastToast.tone = r === 'freed' ? 'good' : 'bad';
            lastToast.firers = [chip(p['vehicle'] as PieceId)];
          }
          unitText(p['vehicle'] as PieceId, r === 'freed' ? 'FREED' : r === 'mired' ? 'MIRED' : 'IMMOBILIZED', r === 'freed' ? 0x9fe07a : 0xff8a65, r !== 'freed', r === 'freed' ? 'vehicle.move' : 'vehicle.bog');
          break;
        }
        case 'sk3.vehicle.move': {
          const kind = p['kind'] as string;
          if (kind === 'motion') unitText(p['vehicle'] as PieceId, 'IN MOTION', 0xffe066, false, 'ui.flip');
          else if (kind === 'turn') snd('vehicle.turn', 0);
          else if (kind === 'turret') snd('vehicle.turret', 0);
          // A start that costs MP brings the engine up (SK4 3.3.2); one already in Motion just goes on.
          else if (kind === 'start' && (p['mp'] as number) > 0) {
            snd('vehicle.start', 0);
            engineStarted = true;
          } else if (kind === 'restart') snd('vehicle.move', 0);
          else if (kind === 'stop') snd('vehicle.stop', 0);
          break;
        }
        case 'sk3.pf.check': {
          // The die alone can look like a success: a leader's 2 is a final 4 with the +2 SMC (SK4 4.4.2).
          const unit = p['unit'] as PieceId;
          const r = p['result'] as string;
          const drm = p['drm'] as number;
          const sum = `dr ${p['dr']}${drm ? ` ${drm > 0 ? '+' : ''}${drm} = ${p['final']}` : ''}`;
          if (lastToast) {
            lastToast.label = `Panzerfaust check: ${chip(unit).label}`;
            lastToast.detail = `${sum} · a final 1-3 finds a PF${(p['notes'] as string[]).length ? ` (${(p['notes'] as string[]).join(', ')})` : ''}`;
            lastToast.results.push(r === 'pf' ? 'has a PF: fires it' : r === 'none' ? 'no PF shot' : r === 'pinned' ? 'no PF, pinned (original 6)' : 'no PF, broken (original 6 while pinned)');
            lastToast.tone = r === 'pf' ? 'good' : 'bad';
            lastToast.firers = [chip(unit)];
          }
          unitText(unit, r === 'pf' ? 'PANZERFAUST!' : r === 'none' ? 'NO PF SHOT' : r === 'pinned' ? 'NO PF · PINNED' : 'NO PF · BROKEN', r === 'pf' ? 0x9fe07a : 0xff8a65, r !== 'none', r === 'none' || r === 'pf' ? undefined : 'hit.pin');
          break;
        }
        case 'sk2.smoke.placed':
          snd('move.smoke', 0);
          break;
        case 'sk3.vehicle.smoke': {
          const placed = p['placed'] as boolean;
          if (lastToast) {
            lastToast.detail = `${p['kind']}${p['n']}${(p['drm'] as number) ? ` · DRM +${p['drm']}` : ''}`;
            lastToast.results.push(placed ? 'Dispersed Smoke placed' : 'no smoke');
            lastToast.tone = placed ? 'good' : 'neutral';
            lastToast.units = [chip(p['vehicle'] as PieceId)];
          }
          if (placed) snd('ui.place', 0);
          break;
        }
        case 'sk3.vehicle.motionAttempt': {
          if (lastToast) {
            lastToast.detail = `needs ≤ ${p['mp']} (MP/MF spent in its LOS)`;
            lastToast.results.push(p['success'] ? 'IN MOTION' : 'fails');
            lastToast.tone = p['success'] ? 'good' : 'neutral';
            lastToast.units = [chip(p['vehicle'] as PieceId)];
          }
          if (p['success']) unitText(p['vehicle'] as PieceId, 'IN MOTION', 0xffe066, false, 'ui.flip');
          break;
        }
        case 'sk3.vehicle.ce':
          unitText(p['vehicle'] as PieceId, p['ce'] ? 'CE' : 'BU', 0xffe066, false, 'ui.flip');
          break;
        case 'sk2.hip.revealed': {
          const gun = p['gun'] as PieceId;
          unitText(gun, 'REVEALED', 0xffe066, true, 'ui.flip');
          break;
        }
        case 'sk2.hip.unitRevealed':
          unitText(p['unit'] as PieceId, 'REVEALED', 0xffe066, true, 'ui.flip');
          break;
        // A card's sniper (a Starter Kit SSR): its shot is heard on a dr of 1 or 2, as the full ASL Sniper's is (presentation only).
        case 'ssr.sniper.attack':
          if ((p['dr'] as number) <= 2) snd('sniper.shot', 300, { nation: (env.statics as Statics).scenario.sides.find((x) => x.side === p['side'])?.nationality ?? '' });
          break;
        case 'game.ended':
          snd('game.end', 0);
          break;
      }
    }
    // A Sniper sequence not waiting on a Sniper choice has ended with this batch.
    const ended = sniperTl.current.endBatch(env, level);
    if (ended) pushSniper(ended, last, last);
    closeBeat(last);
    // Effects off, or the tab in the background: nothing plays, but the rolls still go to the dice log (players keep it
    // open to see them all).
    if (!enabled || away()) {
      for (const b of beats) if (b.sniper) playSniperStep(b.sniper);
      const rolls = beats.flatMap((b) => (b.toast ? [b.toast] : []));
      if (rolls.length) setHistory((h) => [...h, ...rolls].slice(-DICE_LOG_LIMIT));
      // Effects off (in view): a Sniper's toast and its card are shown at once, filled, without motion (ASLRB A14.1-A14.4);
      // held while its sequence waits on a choice, else fading after their hold.
      const sniperRolls = enabled || away() ? [] : rolls.filter((t) => t.sniper);
      if (sniperRolls.length) setToasts((t) => keepToasts([...t, ...sniperRolls]));
      faceHolds.current.clear();
      reveal(last);
      return;
    }
    // Play the beats one after another, queued behind anything still playing; the board follows.
    let time = Math.max(performance.now(), queueEnd.current);
    let revealedAt = time;
    for (const b of beats) {
      const start = time;
      // Every beat is of the shared length of its kind (`presentationMs`): a roll's until the next roll may land, with its
      // texts and sounds brought closer together where they would run past it; a beat without dice none of its own.
      const length = b.fixed !== undefined ? b.fixed : b.toast ? rollBeatMs(level, !!b.cc) : 0;
      if (b.toast && b.fixed === undefined) fitDelays(b, length);
      const resultsAt = start + (b.toast ? pace.reveal : 0);
      if (b.toast) unshown.current.push(b.toast);
      const show = () => {
        if (b.toast) {
          const toast = b.toast;
          unshown.current = unshown.current.filter((x) => x !== toast);
          setToasts((t) => keepToasts([...t, toast]));
          setHistory((h) => [...h, toast].slice(-DICE_LOG_LIMIT));
          // A Sniper's SAN toast stays up until its card is complete (it is released then).
          if (!toast.held) timers.current.push(window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== toast.id)), pace.hold + 400));
        }
        if (b.sniper) {
          playSniperStep(b.sniper);
          redrawToasts();
        }
        if (b.fx.length) {
          setBoardFx((f) => [...f.slice(-40), ...b.fx]);
          for (const f of b.fx) {
            if (f.kind !== 'face') continue;
            const h = faceHolds.current.get(f.piece);
            if (h && h.n > 1) h.n--;
            else faceHolds.current.delete(f.piece);
          }
        }
        for (const s of b.sounds) playSfx(s.name, s.delay, s.params);
      };
      at(start, show);
      if (b.splitSeq !== undefined) {
        // The rolls of the old phase show their results; the new phase waits for the beat to end.
        at(resultsAt, () => reveal(b.splitSeq!));
        at(start + length, () => reveal(b.endSeq));
        if (length > 0) revealedAt = start + length;
      } else {
        at(resultsAt, () => reveal(b.endSeq));
        // A Sniper step is shown for its whole length before what follows it: the choice or window it leads to comes once
        // its beat has played (ASLRB A14.2-A14.4; the server's `presentationMs` counts the same lengths). A beat of no
        // length (a sequence's end, footsteps) moves nothing on.
        if (length > 0) revealedAt = b.fixed !== undefined ? start + length : resultsAt;
      }
      time = start + length;
    }
    // Whatever follows the last beat (or a batch with nothing to show) is revealed after it.
    at(revealedAt, () => reveal(last));
    queueEnd.current = Math.max(time, revealedAt);
    timers.current = timers.current.slice(-200);
  }, [log, env, state, enabled, level, seek]);

  const skip = () => {
    scheduled.current.forEach(clearTimeout);
    scheduled.current = [];
    if (unshown.current.length) setHistory((h) => [...h, ...unshown.current].slice(-DICE_LOG_LIMIT));
    unshown.current = [];
    // The Sniper cards take every line still to come; a sequence that has ended settles its counter.
    const steps = [...sniperPending.current];
    for (const st of steps) playSniperStep(st);
    const settled = [...new Set(steps.filter((st) => st.done).map((st) => st.card.side))];
    if (settled.length) setBoardFx((f) => [...f.slice(-40), ...settled.map((side): BoardFx => ({ id: nextId.current++, kind: 'sniperLift', side, on: false, color: 0, delay: 0 }))]);
    if (steps.length) redrawToasts();
    faceHolds.current.clear();
    queueEnd.current = 0;
    presentRef.current.flush();
  };

  // Leaving the tab ends what was still playing: the board jumps to the outcome, as with Skip.
  const skipRef = useRef(skip);
  skipRef.current = skip;
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      skipRef.current();
      setToasts([]);
      setBoardFx([]);
      setWheel(null);
      setCallout(null);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const ping = (hex: HexId, color: number, at?: { x: number; y: number }) => {
    if (away()) return;
    setBoardFx((f) => [...f.slice(-40), { id: nextId.current++, kind: 'ping', hex, color, ...(at ? { at } : {}) }]);
    playSfx('ping');
  };

  return { wheel: enabled ? wheel : null, dismissWheel: () => setWheel(null), callout, toasts, history, boardFx, holdsFace, skip, ping };
}
