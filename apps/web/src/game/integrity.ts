import type { Decision, QueryEnv, SideId } from '@asl/engine';
import { INTEGRITY_REGAIN_DECISION, checkCases, elrGroups, groupElr, integrityOf, sideSetup, statics, type IntegrityCase, type RegainQuestion } from '@asl/rules';
import { t } from '../i18n';

/*
 * Full ASL Battlefield Integrity in the app (ASLRB A16): the HUD's BI cell and the current ELR, and the regain question's
 * text. Pure functions of the game state; no hidden unit is named or located (A12.3): the cases say what applies, never
 * which leader or which Gun. The Starter Kit has no Battlefield Integrity, so none of this shows there.
 */

/** A side's ELR as the HUD shows it: the card's number and the current one (A16.2, A20.4), per nationality the card lists. */
export interface ElrShown {
  nationality: string;
  printed: number;
  current: number;
}
export function elrShown(env: QueryEnv, side: SideId): ElrShown[] {
  const s = sideSetup(env, side);
  const nats = [s.nationality, ...Object.keys(s.elrs ?? {}).filter((n) => n !== s.nationality)];
  return nats.map((n) => {
    const printed = s.elrs?.[n] ?? s.elr;
    return { nationality: n, printed, current: env.query('side.elr', { side, nationality: n }, printed) };
  });
}

/** The HUD's Battlefield Integrity cell of a side, or null without it: "4/9" (tally / base), the losses, and its tooltip. */
export interface IntegrityCell {
  tally: number;
  base: number;
  losses: number;
  text: string;
  tip: string;
}
export function integrityCell(env: QueryEnv, side: SideId): IntegrityCell | null {
  const s = integrityOf(env, side);
  if (!s) return null;
  const name = statics(env).scenario.sides.find((x) => x.side === side)?.name ?? side;
  const next = checkCases(env, side, s.losses + 1);
  const lost = elrGroups(env, side).filter((g) => (s.elrLost[g] ?? 0) > 0);
  const tip = [
    t('game.integrity.tipTally', { side: name, tally: s.tally, base: s.base, count: s.losses }),
    t('game.integrity.tipCheck', { side: name }),
    t('game.integrity.tipNext', { cases: next.map((c) => c.label).join(', '), net: signed(next.reduce((n, c) => n + c.drm, 0)) }),
    ...(lost.length
      ? [
          t('game.integrity.tipLost', {
            groups: lost
              .map((g) => {
                const params = { lost: s.elrLost[g] ?? 0, elr: groupElr(env, side, g) };
                return g === 'underlined' ? t('game.integrity.lostUnderlined', params) : t('game.integrity.lostGroup', { group: g === 'side' ? name : g, ...params });
              })
              .join(', '),
          }),
        ]
      : []),
  ].join('\n');
  return { tally: s.tally, base: s.base, losses: s.losses, text: s.losses ? t('game.integrity.cellLosses', { tally: s.tally, base: s.base, count: s.losses }) : `${s.tally}/${s.base}`, tip };
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** The regain attempt the viewer (`owner`) is asked now (A16.3), with the Modal's text; else null. */
export interface RegainAsk {
  title: string;
  lines: string[];
  cases: IntegrityCase[];
}
export function regainAsk(env: QueryEnv, d: Decision | null | undefined, owner: SideId | null | undefined): RegainAsk | null {
  if (!d || d.kind !== INTEGRITY_REGAIN_DECISION || !owner || d.owner !== owner) return null;
  const q = d.data as unknown as RegainQuestion;
  const s = integrityOf(env, q.side);
  if (!s) return null;
  const cases = q.cases ?? [];
  const drm = cases.reduce((n, c) => n + c.drm, 0);
  const elr = elrShown(env, q.side)[0]!;
  const lostAny = Object.values(s.elrLost).some((n) => n > 0);
  const why =
    q.trigger === 'reinforcements'
      ? q.added
        ? t('game.integrity.reinforcementsRaise', { added: q.added, base: q.base! })
        : t('game.integrity.reinforcements')
      : t('game.integrity.hardened');
  const success = lostAny
    ? t('game.integrity.success', { dr: 2 - drm, elr: elr.current, next: elr.current + 1, losses: s.losses })
    : t('game.integrity.successNoLoss', { dr: 2 - drm, losses: s.losses });
  return {
    title: t('game.integrity.regainTitle'),
    lines: [why, success, cases.length ? t('game.integrity.drm', { cases: cases.map((c) => c.label).join(', ') }) : t('game.integrity.drmNone'), t('game.integrity.once')],
    cases,
  };
}
