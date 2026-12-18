import { useState } from 'react';
import { useNavigate } from 'react-router';
import { levelName, medalById, type MatchAwards } from '@asl/platform';
import type { SideId } from '@asl/engine';
import type { Callout } from './useGameFx';
import { t } from '../i18n';

/** Banner dropped from the top when a decision passes to the other player mid-phase. */
export function CalloutBanner({ callout }: { callout: Callout }) {
  return (
    <div key={callout.id} className={`callout side-${callout.side}`}>
      <span className="cw">{callout.title}</span>
      <span className="ct">{callout.text}</span>
    </div>
  );
}

/**
 * A standing cue while a mid-phase decision waits on this player (Defensive First Fire, a ROF choice,
 * a Motion facing): it stays, pulsing, until the call is answered. The dropped banner above it lasts
 * three seconds and was easy to miss; this is what a player looks for when unsure whose go it is.
 */
export function YourCall({ side, who, title, text, action, onDismiss }: { side: SideId; who: string | null; title: string; text: string; action?: { label: string; onClick(): void; hint?: string } | null; onDismiss?(): void }) {
  return (
    <div className={`your-call side-${side}`} role="status" aria-live="polite">
      <span className="yc-kicker">{who ? t('fx.overlays.yourCallOf', { who }) : t('fx.overlays.yourCall')}</span>
      <span className="yc-body">
        <span className="yc-title">{title}</span>
        <span className="yc-text">{text}</span>
      </span>
      {action && (
        <button className="primary" onClick={action.onClick} title={action.hint}>
          {action.label}
        </button>
      )}
      {onDismiss && (
        <button className="ghost yc-close" onClick={onDismiss} title={t('fx.overlays.hideTitle')} aria-label={t('fx.overlays.hide')}>
          ✕
        </button>
      )}
    </div>
  );
}

/**
 * The after action report's place on the victory screen: a link once the server has written
 * it, a disabled button while it is on its way, or a note on why this game gets none.
 */
export type AarCue = { kind: 'link'; href: string } | { kind: 'pending' } | { kind: 'none'; note: string };

interface GameOverProps {
  winner: SideId | null;
  reason: string;
  /** The winner's victory conditions that decided the game, as the card words them. */
  decidedBy?: string[];
  sideName(s: SideId): string;
  onLobby(): void;
  /** The label of the way out (default "Back to lobby"). */
  lobbyLabel?: string;
  onReview(): void;
  aar?: AarCue | null;
  /** What the match did for this player's decorations, once the server has scored it. */
  awards?: MatchAwards | null;
}

export function GameOver({ winner, reason, decidedBy = [], sideName, onLobby, lobbyLabel = t('fx.overlays.backToLobby'), onReview, aar = null, awards = null }: GameOverProps) {
  const navigate = useNavigate();
  return (
    <div className={`gameover ${winner ? `side-${winner}` : ''}`}>
      <div className="box">
        <div className="kicker">{winner ? t('fx.overlays.victory') : t('fx.overlays.stalemate')}</div>
        <div className="big">{winner ? sideName(winner) : t('fx.overlays.draw')}</div>
        <div className="reason">{reason}</div>
        {decidedBy.length > 0 && (
          <div className="decided">
            <span className="decided-kicker">{t('fx.overlays.decidedBy')}</span>
            <ul>
              {decidedBy.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="buttons">
          <button className="primary" onClick={onLobby}>
            {lobbyLabel}
          </button>
          {aar?.kind === 'link' && <button onClick={() => navigate(aar.href)}>{t('fx.overlays.aar')}</button>}
          {aar?.kind === 'pending' && <button disabled>{t('fx.overlays.preparingReport')}</button>}
          <button onClick={onReview}>{t('fx.overlays.review')}</button>
        </div>
        {awards && (awards.earned.length > 0 || awards.advanced.length > 0) && <MatchAwardsNote awards={awards} />}
        {aar?.kind === 'none' && (
          <div className="no-aar">
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M12 3 4 7v5c0 5 3.5 8 8 9 4.5-1 8-4 8-9V7z" />
              <path d="M9 12h6M12 9v6" />
            </svg>
            <span>
              <b>{t('fx.overlays.noAar')}</b>
              {aar.note}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

const ADVANCED_SHOWN = 5;

/** The decorations a finished match earned or raised, and those it moved closer. */
function MatchAwardsNote({ awards }: { awards: MatchAwards }) {
  const [all, setAll] = useState(false);
  const advanced = all ? awards.advanced : awards.advanced.slice(0, ADVANCED_SHOWN);
  return (
    <div className="gameover-awards">
      {awards.earned.map(({ id, level }) => {
        const m = medalById(id);
        return (
          <div key={id} className="gameover-earned">
            <span className="gameover-earned-kicker">{level > 1 ? (m.classes ? t('fx.overlays.raised') : t('fx.overlays.furtherAward')) : t('fx.overlays.decorated')}</span>
            <b>{levelName(m, level)}</b>
          </div>
        );
      })}
      {advanced.length > 0 && (
        <ul className="gameover-advanced">
          {advanced.map(({ id, value, goal }) => (
            <li key={id}>
              <span>{medalById(id).name}</span>
              <span className="xp-bar"><span style={{ width: `${Math.round(Math.min(1, value / goal) * 100)}%` }} /></span>
              <small>{Math.min(value, goal)} / {goal}</small>
            </li>
          ))}
        </ul>
      )}
      {awards.advanced.length > ADVANCED_SHOWN && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? t('fx.overlays.fewer') : t('fx.overlays.moreCloser', { n: awards.advanced.length - ADVANCED_SHOWN })}</button>}
    </div>
  );
}
