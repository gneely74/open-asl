import type { Piece, PieceId, QueryEnv, SideId } from '@asl/engine';
import { currentElr, defOf, eliteFormationOf, ewdAfvsWaiting, hexName, mmc, printedElr, smc, isAssaultEngineer, isSsUnit, isVolksgrenadier, lateWarSs, opposesRussians, pieceLabel, ssAssaultFire, statics } from '@asl/rules';
import { t } from '../i18n';

/*
 * German and Russian Nationality Distinctions on the wheel and the hover card (ASLRB A25.01, A25.11, A25.111, A25.13,
 * A25.2, A25.212).
 * - Early War Doctrine (A25.212): while an AFV of the moving side could still move, the Infantry "Move" entries warn that
 *   moving Infantry first costs it its move; once Infantry moved, the AFV's start entry is greyed by the engine with the
 *   reason (EWD_AFV_FIRST).
 * - The hover card names what the counter alone does not show: SS never Disrupted facing Russians, SS Assault Fire from
 *   1944, Late War SS Replacement, an Assault Engineer's capped SMOKE exponent, a Volksgrenadier's Fanatic hardening, an
 *   elite formation's Depletion Numbers.
 */

const short = (env: QueryEnv, p: Piece) => pieceLabel(env, p).replace(/^\S+ /, '');

/**
 * The warning on the Infantry Move entries of `units` (A25.212), or null: the side's AFV that may still move first, and
 * would lose its move once one of these units moves. A berserk unit's move does not count.
 */
export function ewdMoveHint(env: QueryEnv, side: SideId, units: PieceId[]): string | null {
  if (units.every((u) => env.state.pieces[u]?.tags['berserk'])) return null;
  const afvs = ewdAfvsWaiting(env, side);
  if (!afvs.length) return null;
  const first = afvs[0]!;
  const afv = short(env, first);
  const others = afvs.length - 1;
  if (first.loc.kind === 'hex') {
    const hex = hexName(env, first.loc.hex);
    return others > 0 ? t('game.nationality.ewdInOthers', { afv, hex, others }) : t('game.nationality.ewdIn', { afv, hex });
  }
  return others > 0 ? t('game.nationality.ewdOthers', { afv, others }) : t('game.nationality.ewd', { afv });
}

/** Hover-card lines for the German and Russian distinctions of `p` (full ASL only). */
export function nationalityCardLines(env: QueryEnv, p: Piece): { label: string }[] {
  if (statics(env).scenario.ruleset !== 'full-asl') return [];
  const out: { label: string }[] = [];
  if (isSsUnit(env, p)) {
    if (opposesRussians(env, p)) out.push({ label: t('game.nationality.ssVsRussians') });
    if (ssAssaultFire(env, p)) out.push({ label: t('game.nationality.ssAssaultFire') });
    if (lateWarSs(env)) out.push({ label: t('game.nationality.lateWarSs') });
  }
  if (isAssaultEngineer(p)) out.push({ label: t('game.nationality.assaultEngineer') });
  if (isVolksgrenadier(p)) out.push({ label: t('game.nationality.volksgrenadier') });
  const formation = eliteFormationOf(env, p);
  if (formation) out.push({ label: formation.formation ? t('game.nationality.formation', { formation: formation.formation }) : t('game.nationality.eliteFormation') });
  return out;
}

/**
 * A hover-card line for a unit whose ELR is its own, not its side's (full ASL only): an underlined Morale's 5 (A1.23, the
 * A25.31 American 7-4-7 and A25.42 6-4-8 among them), a Commando's 5 (H1.24; Gurkhas unless Green, A25.43). The rules
 * that set it are cited.
 */
export function elrCardLines(env: QueryEnv, p: Piece): { label: string }[] {
  if (statics(env).scenario.ruleset !== 'full-asl' || (!mmc(env, p) && !smc(env, p))) return [];
  const side = printedElr(env, p);
  const own = currentElr(env, p);
  const sideNow = env.query('side.elr', { side: p.side, nationality: defOf(env, p).nationality }, side);
  if (own === sideNow) return [];
  const refs = env
    .explain('unit.elr', { unit: p.id }, side)
    .trace.filter((t) => !t.suppressedBy && t.before !== t.after && t.ref)
    .map((t) => t.ref!.replace(/^ASLRB /, ''));
  return [{ label: refs.length ? t('game.nationality.elrOwnRefs', { own, side: sideNow, refs: [...new Set(refs)].join(', ') }) : t('game.nationality.elrOwn', { own, side: sideNow }) }];
}
