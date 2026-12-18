import { useMemo } from 'react';
import { Link } from 'react-router';
import { rankFor, type MatchDoc } from '@asl/platform';
import { MatchList } from '../lobby/MatchList';
import { useLiveMatches, useMyMatches } from '../lobby/useMatches';
import { useMember } from '../auth/AuthProvider';
import { Avatar } from '../profile/Avatar';
import { usePublicProfile } from '../profile/usePublicProfile';
import { presenceUnavailable, useLobbyUsers } from './LobbyUsers';
import { rulesetName, useLobbyRuleset } from './ruleset';
import { SeasonCard } from '../deployment';
import { SupportDevelopment } from '../ui/SupportDevelopment';
import { t } from '../i18n';

const SHOWN_GAMES = 6;
const SHOWN_LIVE = 4;
const SHOWN_ONLINE = 8;

/** The home dashboard: what needs the player's attention first, then what is going on around them. */
export function LobbyHome() {
  const { user, profile } = useMember();
  const ruleset = useLobbyRuleset();
  const publicRecord = usePublicProfile(user.uid, true).profile;
  const mine = useMyMatches(user.uid, ruleset);
  const live = useLiveMatches(ruleset);
  const lobby = useLobbyUsers();
  const rank = rankFor(profile.xp);
  const nickname = publicRecord?.nickname ?? profile.displayName;

  // Games waiting on this player come first, then other online matches, open seats, and finally solo games.
  const yourMove = (m: MatchDoc) => m.mode === 'online' && m.status === 'active' && !!m.summary.toMove && m.seats[m.summary.toMove]?.uid === user.uid;
  const priority = (m: MatchDoc) => (yourMove(m) ? 0 : m.mode === 'online' && m.status === 'active' ? 1 : m.status === 'open' ? 2 : 3);
  const games = useMemo(() => [...mine.rows].sort((a, b) => priority(a.match) - priority(b.match)), [mine.rows]);
  const waiting = games.filter((r) => yourMove(r.match)).length;
  const others = live.rows.filter((r) => !r.match.playerIds.includes(user.uid));

  return (
    <main className="lobby-dashboard">
      <section className="dashboard-status">
        <Avatar profile={{ ...profile, wreath: publicRecord?.wreath ?? null }} size={58} xp={profile.xp} />
        <div>
          <p className="eyebrow">{rulesetName(ruleset)}</p>
          <h1>{t('lobby.lobbyHome.welcome', { name: nickname })}</h1>
          <p className="dashboard-record">{t('lobby.lobbyHome.record', { rank: rank.title, elo: profile.elo, wins: profile.wins, losses: profile.losses, draws: profile.draws })}</p>
        </div>
        <div className="hero-actions"><Link className="btn primary" to={`/app/${ruleset}/scenarios`}>{t('lobby.lobbyHome.explore')}</Link><Link className="btn" to={`/app/${ruleset}/games`}>{t('lobby.lobbyHome.findGame')}</Link></div>
      </section>

      {/* A deployment's season, when one runs, comes next; the Lobby's own sections follow. */}
      <SeasonCard ruleset={ruleset} />

      <div className="dashboard-grid">
        <div className="dashboard-main">
          <section className="command-card dashboard-games">
            <header>
              <h2>{t('lobby.lobbyHome.yourGames')}</h2>
              <div className="card-tools">
                {mine.ready && games.length > 0 && <span className={waiting ? 'attention' : ''}>{waiting ? t('lobby.lobbyHome.awaiting', { n: waiting }) : t('lobby.lobbyHome.inProgress', { n: games.length })}</span>}
                <Link to={`/app/${ruleset}/games`}>{t('lobby.lobbyHome.gamesDesk')}</Link>
              </div>
            </header>
            {mine.ready && !games.length && !mine.error
              ? <div className="dashboard-empty"><p>{t('lobby.lobbyHome.noGames')}</p><div><Link className="btn primary" to={`/app/${ruleset}/scenarios`}>{t('lobby.lobbyHome.pickScenario')}</Link><Link className="btn" to={`/app/${ruleset}/games`}>{t('lobby.lobbyHome.joinTable')}</Link></div></div>
              : <MatchList rows={games.slice(0, SHOWN_GAMES)} error={mine.error} empty={t('lobby.lobbyHome.loading')} />}
            {games.length > SHOWN_GAMES && <Link className="card-more" to={`/app/${ruleset}/games`}>{t('lobby.lobbyHome.showAll', { n: games.length })}</Link>}
          </section>

          <section className="command-card dashboard-live">
            <header>
              <h2>{t('lobby.lobbyHome.liveTables')}</h2>
              <div className="card-tools"><span className="live-dot">{t('lobby.lobbyHome.live')}</span><Link to={`/app/${ruleset}/games#live-games`}>{t('lobby.lobbyHome.browseAll')}</Link></div>
            </header>
            <MatchList rows={others.slice(0, SHOWN_LIVE)} error={live.error} empty={live.ready ? t('lobby.lobbyHome.noLive') : t('lobby.lobbyHome.loading')} />
          </section>
        </div>

        <aside className="dashboard-side">
          <section className="command-card dashboard-online">
            <header><h2>{t('lobby.lobbyUsers.title')}</h2><span className="online-count">{t('lobby.lobbyUsers.online', { n: lobby.players.length })}</span></header>
            {lobby.players.length
              ? <ul className="lobby-roster">{lobby.players.slice(0, SHOWN_ONLINE).map((p) => <li key={p.uid}><Avatar profile={{ ...p, displayName: p.nickname, gravatarHash: '' }} size={28} xp={p.xp} /><Link to={`/profile/${p.nicknameNormalized}`}>{p.uid === user.uid ? t('lobby.lobbyUsers.you') : p.nickname}</Link></li>)}{lobby.players.length > SHOWN_ONLINE && <li className="roster-more">{t('lobby.lobbyHome.more', { n: lobby.players.length - SHOWN_ONLINE })}</li>}</ul>
              : <p className="empty-state">{lobby.unavailable ? presenceUnavailable(lobby.unavailable) : lobby.ready ? t('lobby.lobbyUsers.quiet') : t('lobby.lobbyUsers.checking')}</p>}
            <Link className="btn" to={`/app/${ruleset}/chat`}>{t('lobby.lobbyHome.openChat')}</Link>
          </section>
          <SupportDevelopment />
        </aside>
      </div>
    </main>
  );
}
