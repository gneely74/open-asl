import type { Decision } from '@asl/engine';
import { formatLeft } from '@asl/platform';
import { czWindowBar } from '../game/czWindowsModel';
import { t } from '../i18n';

/** What the board reports it shows (`GameScreen`'s `onShown`), and the position (the real state's seq) it reports on. */
export interface ShownReport {
  resolving: boolean;
  owner: string | null;
  seq: number;
}

/**
 * What the board shows of the position `realSeq`, for the bar. The board reports after it has drawn a position, so in the
 * render that brings a new one its report is still about the last: until it has reported on this one, it is taken as
 * still revealing it (whose move it showed, no clock). The bar never reads the new position's decision or clock first
 * (ASLRB A12.1 footnote 18: a window opened, an effective Sniper dr, before the beats that lead to it).
 */
export function boardShown(report: ShownReport | null, realSeq: number): { resolving: boolean; owner: string | null } {
  if (!report) return { resolving: true, owner: null };
  return report.seq === realSeq ? { resolving: report.resolving, owner: report.owner } : { resolving: true, owner: report.owner };
}

/** What the bar under an online board knows of the game: what the board shows, and the clock on the latest position. */
export interface PlayBarInput {
  /** The board is still revealing results (the latest position is not shown yet). */
  resolving: boolean;
  /** The side whose decision the board shows; null when none. */
  shownOwner: string | null;
  /** This browser's seat; null for a spectator. */
  mySide: string | null;
  /** The latest position's decision. */
  decision: Decision | undefined;
  /** The latest position's clock, ms left (null: none), and whether it is a window's fixed wait. */
  left: number | null;
  window: boolean;
  /** Who sits at a side (the player's name, else the side's). */
  seatName(side: string): string;
  /** A side's name ("Russian"). */
  sideName(side: string): string;
}

/**
 * The bar's words while the game is on. It follows the board, not the latest position: while the board still reveals
 * results it says whose decision the board shows, with no clock (the latest clock would tell what is coming, ASLRB A12.1
 * footnote 18: a window opened, an effective Sniper dr); once the board has caught up, the latest decision and its clock.
 * A window's clock is the time left to act once its choice is shown.
 */
export function playBar(o: PlayBarInput): string {
  if (o.resolving) return o.shownOwner === null ? '' : o.shownOwner === o.mySide ? t('match.matchBar.yourMove') : t('match.matchBar.waitingFor', { name: o.seatName(o.shownOwner) });
  const owner = o.decision?.owner ?? null;
  const expired = o.left !== null && o.left <= 0;
  // A window's time up reads as its badge on the map does ("Time's up"), from the same moment.
  const clock = o.left === null ? '' : ` · ${o.window ? (expired ? t('match.matchBar.timeUp') : t('match.matchBar.seconds', { n: Math.ceil(o.left / 1000) })) : expired ? t('match.matchBar.outOfTime') : formatLeft(o.left)}`;
  if (o.window) return `${czWindowBar(o.decision, owner !== null && owner === o.mySide, o.mySide === null && owner ? o.sideName(owner) : undefined)}${clock}`;
  if (owner === null) return '';
  return `${owner === o.mySide ? t('match.matchBar.yourMove') : t('match.matchBar.waitingFor', { name: o.seatName(owner) })}${clock}`;
}
