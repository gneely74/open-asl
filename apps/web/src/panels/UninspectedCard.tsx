import type { Piece, QueryEnv, SideId } from '@asl/engine';
import { pieceLabel, type Statics } from '@asl/rules';
import { UNINSPECTED_TEXT, lastSeenOf, seenWhen, type LastSeenBook, type SeenEntry } from '../game/lastSeen';
import { t } from '../i18n';

/*
 * The stack card's lines for an enemy stack this seat may not inspect (full ASL A12.16): how many counters lie beneath
 * the top one, why they are not shown, and, dimmed, what this seat was last shown of the stack and when.
 */

/** A closed eye, as on the board's chip. */
export function ClosedEye({ size = 36 }: { size?: number }) {
  return (
    <svg className="closed-eye" width={size} height={size} viewBox="0 0 36 36" aria-label={t('panels.uninspectedCard.closedEye')} role="img">
      <rect x="1" y="1" width="34" height="34" rx="4" fill="#14171a" stroke="#c9a24a" />
      <path d="M7 15 Q18 25 29 15 M11 20 L9 24 M18 22 L18 26 M25 20 L27 24" fill="none" stroke="#ffd27f" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The counters of a last-seen entry as names, top first as the seat saw them listed ("German 4-6-7 with LMG"). */
export function seenNames(env: QueryEnv, side: SideId, e: SeenEntry): string[] {
  const out: string[] = [];
  for (const c of e.counters) {
    const name = pieceLabel(env, { id: '', defId: c.defId, side, loc: { kind: 'offboard' }, tags: {} } as Piece).replace(/^\S+ /, '');
    if (c.held && out.length) out[out.length - 1] = t('panels.uninspectedCard.with', { unit: out[out.length - 1]!, weapon: name });
    else out.push(c.broken ? t('panels.uninspectedCard.broken', { name }) : name);
  }
  return out;
}

/** The lines the card shows for the `uninspected` stand-in (`standIn`) of a stack in `env`'s view. */
export function uninspectedLines(env: QueryEnv, standIn: Piece, book: LastSeenBook | undefined): { head: string; reason: string; seen: string | null; seenList: string[] } {
  const n = typeof standIn.tags['counters'] === 'number' ? (standIn.tags['counters'] as number) : 0;
  const sideName = (side: SideId) => (env.statics as Statics).scenario.sides.find((x) => x.side === side)?.name ?? side;
  const e = lastSeenOf(book, env.state, standIn);
  return {
    head: t('panels.uninspectedCard.beneath', { count: n }),
    reason: t(UNINSPECTED_TEXT),
    seen: e ? t(e.how === 'shown' ? 'panels.uninspectedCard.seenShown' : 'panels.uninspectedCard.seenInspected', { when: seenWhen(e, sideName) }) : t('panels.uninspectedCard.neverSeen'),
    seenList: e ? seenNames(env, standIn.side, e) : [],
  };
}

export function UninspectedRow({ env, standIn, book }: { env: QueryEnv; standIn: Piece; book: LastSeenBook | undefined }) {
  const l = uninspectedLines(env, standIn, book);
  return (
    <>
      <ClosedEye />
      <span className="peek-name pname uninspected">
        <span>{l.reason}</span>
        <span className="muted small">{l.head}</span>
        <span className="last-seen">
          {l.seen}
          {l.seenList.length > 0 && (
            <ul>
              {l.seenList.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
        </span>
      </span>
    </>
  );
}
