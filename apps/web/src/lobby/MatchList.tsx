import { useState } from 'react';
import { SideBadge } from '../lobby-v2/SideBadge';
import { Link, useNavigate } from 'react-router';
import { COMPUTER_NAME, formatLeft, type MatchDoc } from '@asl/platform';
import { useMember } from '../auth/AuthProvider';
import { api, errorOf } from '../firebase';
import { PHASE_NAME } from '../game/describe';
import { matchOutdated, optionalRulesNote, scenarioById } from '../match/scenarios';
import { Modal } from '../ui/Modal';
import { ago, toDate, useNow } from '../ui/time';
import type { MatchRow } from './useMatches';
import { ScenarioLink } from '../lobby-v2/ScenarioLink';
import { t } from '../i18n';

interface Props {
  rows: MatchRow[];
  empty: string;
  error?: string | null;
}

/** A list of matches with whatever each one lets the viewer do: resume, join, abandon. */
export function MatchList({ rows, empty, error }: Props) {
  if (error) return <p className="warn small">{error}</p>;
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <ul className="match-list">
      {rows.map((r) => (
        <MatchItem key={r.id} id={r.id} match={r.match} />
      ))}
    </ul>
  );
}

function MatchItem({ id, match }: { id: string; match: MatchDoc }) {
  const { user, profile } = useMember();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The ending asked about, while its in-app confirmation is open. */
  const [ask, setAsk] = useState<'abandon' | 'outdated' | null>(null);
  const scenario = scenarioById(match.scenarioId);
  const sideName = (s: string) => scenario?.sides.find((x) => x.side === s)?.name ?? s;
  const mine = match.playerIds.includes(user.uid);
  const [code, ...rest] = match.scenarioTitle.split(' ');
  const seats = Object.entries(match.seats);
  const open = match.status === 'open';
  const outdated = mine && matchOutdated(match);
  const now = useNow(match.mode === 'online' && match.status === 'active' ? 1000 : 60_000);
  const dueAt = toDate(match.deadline?.at)?.getTime();
  const left = match.status === 'active' && dueAt !== undefined ? dueAt - now : null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setAsk(null);
    } catch (e) {
      setError(errorOf(e).message);
    } finally {
      setBusy(false);
    }
  };

  const status = () => {
    if (match.result) {
      const winner = match.result.winner ? t('lobby.matchList.victory', { side: sideName(match.result.winner) }) : t('lobby.matchList.draw');
      return `${winner} · ${match.result.reason}${match.result.eloDelta ? ` · ±${match.result.eloDelta}` : ''}`;
    }
    if (open) return t('lobby.matchList.openSeat');
    if (match.status === 'abandoned') return t('lobby.matchList.abandoned');
    if (match.status === 'cancelled') return t('lobby.matchList.withdrawn');
    if (outdated) return t('lobby.matchList.outdated');
    const s = match.summary;
    const where = s.phase === 'setup' ? t('lobby.matchList.settingUp') : t('lobby.matchList.turn', { turn: s.turn, phase: PHASE_NAME[s.phase] ?? s.phase, side: sideName(s.attacker) });
    const clock = left === null ? '' : left <= 0 ? ` · ${t('lobby.matchList.outOfTime')}` : ` · ${t('lobby.matchList.timeLeft', { time: formatLeft(left) })}`;
    if (match.mode === 'online' && s.toMove && !yourMove) return `${where} · ${t('lobby.matchList.waitingFor', { name: match.seats[s.toMove]?.displayName ?? sideName(s.toMove) })}${clock}`;
    return `${where}${clock}`;
  };
  const yourMove = match.mode === 'online' && match.status === 'active' && !!match.summary.toMove && match.seats[match.summary.toMove]?.uid === user.uid;

  return (
    <li className={`match-item ${open ? 'open' : ''} ${yourMove ? 'your-move' : ''}`}>
      <div className="match-main">
        <span className="code">
          <ScenarioLink scenarioId={match.scenarioId} balance={match.balance}>{code} <span style={{ fontWeight: 400 }}>{rest.join(' ')}</span></ScenarioLink>
        </span>
        <span className="mode-chip">{match.mode === 'hotseat' ? t('lobby.matchList.hotseat') : match.mode === 'online' ? t('lobby.matchList.online') : COMPUTER_NAME}</span>
        {yourMove && <span className="mode-chip your-move">{t('lobby.matchList.yourMove')}</span>}
        <span className="sub">{status()}{optionalRulesNote(match.scenarioId, match.balance) ? ` · ${optionalRulesNote(match.scenarioId, match.balance)}` : ''}</span>
        <span className="players">
          {match.mode === 'hotseat' ? (
            <Link to={`/app/profile/${match.createdBy}`}>{match.seats[seats[0]![0]]?.displayName}</Link>
          ) : match.mode === 'computer' ? (
            <span>
              <Link to={`/app/profile/${match.createdBy}`}>{match.seats[seats.find(([s]) => s !== match.computer?.side)?.[0] ?? '']?.displayName}</Link>
              <span className="muted"> {t('lobby.matchList.vs')} </span>
              <span className={`side-${match.computer?.side}`}>{COMPUTER_NAME} <SideBadge scenario={scenario} side={match.computer?.side ?? ''} /></span>
            </span>
          ) : open && match.randomSides && match.host ? (
            <span>
              <Link to={`/app/profile/${match.host.uid}`}>{match.host.displayName}</Link>
              <span className="muted"> {t('lobby.matchList.vs')} </span>
              <em className="muted">{t('lobby.matchList.open')}</em> <small className="muted">{t('lobby.matchList.sidesByLot')}</small>
            </span>
          ) : (
            seats.map(([side, seat], i) => (
              <span key={side}>
                {i > 0 && <span className="muted"> {t('lobby.matchList.vs')} </span>}
                <span className={`side-${side}`}>
                  {seat ? <Link to={`/app/profile/${seat.uid}`}>{seat.displayName}</Link> : <em className="muted">{t('lobby.matchList.open')}</em>} <SideBadge scenario={scenario} side={side} />
                </span>
              </span>
            ))
          )}
        </span>
        <span className="muted small">{ago(match.completedAt ?? match.updatedAt)}</span>
      </div>
      <div className="match-actions">
        {mine && (match.status === 'active' || open) && (
          <button className="primary" onClick={() => navigate(`/app/match/${id}`)}>
            {match.mode === 'hotseat' || match.mode === 'computer' ? t('lobby.matchList.resume') : t('lobby.matchList.openMatch')}
          </button>
        )}
        {!mine && open && (
          <button className="primary" disabled={busy || !!profile.activeMatchId} title={profile.activeMatchId ? t('lobby.matchList.finishFirst') : undefined} onClick={() => run(() => api('joinOpenMatch', { matchId: id }).then(() => navigate(`/app/match/${id}`)))}>
            {t('lobby.matchList.join')}
          </button>
        )}
        {!mine && match.status === 'active' && (
          <Link to={`/app/match/${id}`} className="btn ghost">
            {t('lobby.matchList.view')}
          </Link>
        )}
        {/* A season battle is never abandoned: it is conceded from the board, as a loss (no retries). */}
        {mine && (match.mode === 'hotseat' || match.mode === 'computer') && match.status === 'active' && !match.campaign && (
          <button className="ghost" disabled={busy} onClick={() => { setError(null); setAsk('abandon'); }}>
            {t('lobby.matchList.abandon')}
          </button>
        )}
        {mine && match.mode === 'online' && outdated && (
          <button className="ghost" disabled={busy} title={t('lobby.matchList.endMatchTip')} onClick={() => { setError(null); setAsk('outdated'); }}>
            {t('lobby.matchList.endMatch')}
          </button>
        )}
        {mine && open && (
          <button className="ghost" disabled={busy} onClick={() => run(() => api('leaveMatch', { matchId: id }))}>
            {t('lobby.matchList.withdraw')}
          </button>
        )}
      </div>
      {error && !ask && <p className="warn small">{error}</p>}
      {ask && (
        <Modal title={ask === 'abandon' ? t('lobby.matchList.abandonTitle') : t('lobby.matchList.endTitle')} kicker={match.scenarioTitle} onClose={busy ? undefined : () => setAsk(null)}>
          <p>{ask === 'abandon' ? t('lobby.matchList.abandonText') : t('lobby.matchList.endText')}</p>
          {error && <p className="warn">{error}</p>}
          <div className="buttons">
            <button className="ghost" disabled={busy} onClick={() => setAsk(null)}>
              {ask === 'abandon' ? t('lobby.matchList.keepIt') : t('lobby.matchList.cancel')}
            </button>
            <button className="primary" disabled={busy} onClick={() => run(() => api('leaveMatch', ask === 'abandon' ? { matchId: id } : { matchId: id, reason: 'ruleset' }))}>
              {ask === 'abandon' ? t('lobby.matchList.abandon') : t('lobby.matchList.endMatch')}
            </button>
          </div>
        </Modal>
      )}
    </li>
  );
}
