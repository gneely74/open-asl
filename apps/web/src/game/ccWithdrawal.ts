import type { Decision, HexId, PieceId, QueryEnv, SideId } from '@asl/engine';
import {
  CC_ANNOUNCE,
  CC_WITHDRAW,
  announceOptions,
  aslCcState,
  candidateDestinations,
  ccStateOf,
  hexNamer,
  hexOfLoc,
  levelOfLoc,
  pieceLabel,
  refusedWithdrawals,
  withdrawCandidates,
  type AnnounceOption,
  type WithdrawCandidate,
} from '@asl/rules';
import { t } from '../i18n';

/*
 * Full ASL Withdrawal from Melee in the app (ASLRB A11.2, A11.16, A11.21, A11.22, A11.41, A11.8). The announcement is made
 * in the Close Combat overlay, by dragging a unit into its side's Withdraw zone (or a SMC into the solo zone); a unit
 * that may not is refused there with the engine's reason, and a broken unit sits in it locked. The Location of every
 * withdrawal is chosen on the map: its Accessible Locations are lit faintly (a building level by a handle on its hex),
 * the pointer over one says what entering it means, a click withdraws. In the Starter Kit there is none of this.
 */

/** A unit of the side announcing, as the overlay's Withdraw and solo zones show it. */
export interface AnnounceView extends AnnounceOption {
  label: string;
  /** Why it may not go into the Withdraw zone (or must stay there), or null. */
  withdrawWhy: string | null;
  soloWhy: string | null;
}

/** The units of `side` in the Location being announced, with what each may do (empty when no announcement is under way). */
export function announceViews(env: QueryEnv, side: SideId): AnnounceView[] {
  return announceOptions(env, side).map((o) => ({
    ...o,
    label: pieceLabel(env, env.state.pieces[o.unit]).replace(/^\S+ /, ''),
    withdrawWhy: o.forced ? t('game.ccWithdrawal.forced') : o.withdraw,
    soloWhy: o.solo,
  }));
}

/** Every side's announced withdrawers and solo SMC in the Location (public once made, A11.2 "announcing"). */
export function announcedOf(env: QueryEnv, hex: string): { withdraw: PieceId[]; forced: PieceId[]; solo: PieceId[] } {
  const ann = aslCcState(env)?.ann[hex];
  return { withdraw: Object.keys(ann?.withdraw ?? {}).sort(), forced: ann?.forced ?? [], solo: ann?.solo ?? [] };
}

/** The keep options of a withdrawer, as the overlay names them ("keeps LMG", "keeps nothing"). */
export function keepLabel(env: QueryEnv, keep: PieceId[]): string {
  return keep.length ? t('game.ccWithdrawal.keeps', { sw: keep.map((w) => pieceLabel(env, env.state.pieces[w]).replace(/^\S+ /, '')).join(', ') }) : t('game.ccWithdrawal.keepsNone');
}

/** What the withdrawal decision on top is about, for the overlay's banner; null when there is none for this browser. */
export function withdrawBanner(env: QueryEnv, d: Decision | undefined, sideName: (s?: string) => string): string | null {
  if (!d || d.kind !== CC_WITHDRAW) return null;
  const name = (id: PieceId) => pieceLabel(env, env.state.pieces[id]).replace(/^\S+ /, '');
  const cands = withdrawCandidates(env, d);
  if (d.data?.['reason'] === 'infiltration') {
    const dr = d.data?.['dr'];
    return t('game.ccWithdrawal.infiltration', { dr: String(dr), side: sideName(d.owner), units: cands.map((c) => name(c.unit)).join(', ') });
  }
  const must = cands.filter((c) => c.must);
  const opt = cands.filter((c) => !c.must);
  const parts: string[] = [];
  if (must.length) parts.push(t(must.some((c) => c.reason === 'broken') ? 'game.ccWithdrawal.mustBroken' : 'game.ccWithdrawal.must', { units: must.map((c) => name(c.unit)).join(', ') }));
  if (opt.some((c) => c.reason === 'ambush')) parts.push(t('game.ccWithdrawal.ambusher', { units: opt.filter((c) => c.reason === 'ambush').map((c) => name(c.unit)).join(', ') }));
  if (opt.some((c) => c.reason === 'street')) parts.push(t('game.ccWithdrawal.street', { units: opt.filter((c) => c.reason === 'street').map((c) => name(c.unit)).join(', ') }));
  return parts.length ? t('game.ccWithdrawal.endOfCc', { parts: parts.join('; ') }) : null;
}

/** The withdrawal candidates of the decision on top (the ambusher's declaration included, A11.41). */
export const withdrawers = (env: QueryEnv, d: Decision | undefined): WithdrawCandidate[] => (d ? withdrawCandidates(env, d) : []);

/** A Location to withdraw into, as the map marks it. */
export interface WithdrawMark {
  hex: HexId;
  ground: { to: string; cx: boolean } | null;
  levels: { to: string; cx: boolean; level: number }[];
  text: string;
}

/** The Locations the unit being withdrawn may enter, by hex (from what its side knows: A11.21 "Known enemy unit"). */
export function withdrawMarks(env: QueryEnv, d: Decision | undefined, unit: PieceId): Map<HexId, WithdrawMark> {
  const marks = new Map<HexId, WithdrawMark>();
  const c = withdrawers(env, d).find((x) => x.unit === unit);
  if (!c) return marks;
  for (const dest of candidateDestinations(env, c)) {
    const hex = hexOfLoc(dest.to);
    const m = marks.get(hex) ?? { hex, ground: null, levels: [], text: '' };
    const level = levelOfLoc(dest.to);
    if (level > 0) m.levels.push({ to: dest.to, cx: dest.cx, level });
    else m.ground = { to: dest.to, cx: dest.cx };
    marks.set(hex, m);
  }
  const street = c.reason === 'street';
  for (const m of marks.values()) {
    const parts = [...(m.ground ? [m.ground.cx ? t('game.ccWithdrawal.cx') : ''] : []), ...m.levels.map((l) => t(l.cx ? 'game.ccWithdrawal.levelCx' : 'game.ccWithdrawal.level', { level: l.level }))].filter(Boolean);
    m.text = parts.length ? t(street ? 'game.ccWithdrawal.markReturnParts' : 'game.ccWithdrawal.markWithdrawParts', { parts: parts.join(' / ') }) : t(street ? 'game.ccWithdrawal.markReturn' : 'game.ccWithdrawal.markWithdraw');
  }
  return marks;
}

/** What a click on `hex` withdraws into: its ground Location, else its lowest level (the handle picks a level). */
export function withdrawClick(marks: Map<HexId, WithdrawMark>, hex: HexId): string | null {
  const m = marks.get(hex);
  return m ? (m.ground?.to ?? m.levels[0]?.to ?? null) : null;
}

/** The pointer over a hex while a withdrawal is being placed: what entering it means, or why it may not be entered. */
export function withdrawHover(env: QueryEnv, d: Decision | undefined, unit: PieceId, hex: HexId, marks: Map<HexId, WithdrawMark>): { text: string; barred: boolean } | null {
  const name = hexNamer(env);
  const c = withdrawers(env, d).find((x) => x.unit === unit);
  if (!c) return null;
  const to = withdrawClick(marks, hex);
  const who = pieceLabel(env, env.state.pieces[unit]).replace(/^\S+ /, '');
  if (to) {
    const m = marks.get(hex)!;
    const cx = m.ground?.to === to ? m.ground.cx : m.levels.find((l) => l.to === to)?.cx;
    if (c.reason === 'street') return { text: t(cx ? 'game.ccWithdrawal.hoverReturnCx' : 'game.ccWithdrawal.hoverReturn', { who, to: name(to) }), barred: false };
    const why = c.reason === 'infiltration' ? t('game.ccWithdrawal.whyInfiltration') : c.reason === 'ambush' ? t('game.ccWithdrawal.whyAmbush') : t('game.ccWithdrawal.whyMelee');
    return { text: t(cx ? 'game.ccWithdrawal.hoverWithdrawCx' : 'game.ccWithdrawal.hoverWithdraw', { who, to: name(to), why }), barred: false };
  }
  const refused = refusedWithdrawals(env, c.group).find((r) => hexOfLoc(r.to) === hex);
  return refused ? { text: refused.why, barred: true } : null;
}

/** Whether the decision on top is one the Withdraw zone serves: the announcement, a withdrawal, the ambusher's declaration. */
export function withdrawZoneUse(env: QueryEnv, d: Decision | undefined): 'announce' | 'withdraw' | 'ambush' | null {
  if (!d) return null;
  if (d.kind === CC_ANNOUNCE) return 'announce';
  if (d.kind === CC_WITHDRAW) return 'withdraw';
  if (d.kind === 'ccDeclare' && ccStateOf(env)?.step === 'ambusher' && ccStateOf(env)?.ambusher === d.owner && withdrawers(env, d).length) return 'ambush';
  return null;
}
