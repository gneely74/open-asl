import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, startAfter, where, type DocumentData, type Query, type QueryDocumentSnapshot } from 'firebase/firestore';
import { Link, useNavigate, useParams } from 'react-router';
import { COL, COMPUTER_UID, nextRank, rankFor, type MatchDoc, type NicknameDoc, type PublicMatchResultDoc, type PublicProfileDoc } from '@asl/platform';
import { scenarioById } from '@asl/content';
import { api, db, errorOf } from '../firebase';
import { toDate } from '../ui/time';
import { useAuth } from '../auth/AuthProvider';
import { Avatar } from './Avatar';
import { AvatarUpload } from './AvatarUpload';
import { ProfileExtras } from '../deployment';
import { Decorations } from './decorations/Decorations';
import { RankInsignia } from './RankInsignia';
import { Emblem } from '../ui/Emblem';
import { ScenarioLink } from '../lobby-v2/ScenarioLink';
import { aarPath, replayPath } from '../aar/links';
import { t, tx } from '../i18n';


/** The public profile a nickname names, live; follows a renamed player's old name. Undefined while loading, null if none. */
export function useProfileByNickname(nickname: string, suffix = ''): PublicProfileDoc | null | undefined {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<PublicProfileDoc | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    setProfile(undefined);
    void (async () => {
      const alias = (await getDoc(doc(db, COL.nicknames, nickname.toLowerCase()))).data() as NicknameDoc | undefined;
      if (!live) return;
      if (!alias) return setProfile(null);
      if (alias.alias && alias.current !== nickname.toLowerCase()) return navigate(`/profile/${alias.current}${suffix}`, { replace: true });
      stop = onSnapshot(doc(db, COL.publicProfiles, alias.uid), (snap) => setProfile((snap.data() as PublicProfileDoc | undefined) ?? null));
    })();
    return () => { live = false; stop?.(); };
  }, [nickname, navigate, suffix]);
  return profile;
}

export function PublicProfilePage() {
  const { nickname = '' } = useParams<{ nickname: string }>();
  const auth = useAuth();
  const profile = useProfileByNickname(nickname);
  const [editing, setEditing] = useState(false);
  if (profile === undefined) return <PublicProfileFrame><p className="profile-loading">{t('profile.publicProfile.reading')}</p></PublicProfileFrame>;
  if (!profile) return <PublicProfileFrame><div className="profile-missing"><h1>{t('profile.publicProfile.noPlayer')}</h1><Link to="/">{t('profile.publicProfile.home')}</Link></div></PublicProfileFrame>;
  const own = auth.status === 'member' && auth.user.uid === profile.uid;
  return <PublicProfileFrame>
    <main className="public-profile">
      <header className="public-profile__hero">
        <Avatar profile={{ ...profile, displayName: profile.nickname, gravatarHash: '' }} size={116} xp={profile.xp} />
        <div><p className="eyebrow">{t('profile.publicProfile.eyebrow')}</p><h1>{profile.nickname}</h1><p>{profile.description || t('profile.publicProfile.noNotes')}</p><div className="public-profile__details">{profile.location && <span>⌖ {profile.location}</span>}<span>{t('profile.publicProfile.language', { code: profile.language.toUpperCase() })}</span></div></div>
        <div className="profile-actions">{own && <button className="btn" onClick={() => setEditing(true)}>{t('profile.publicProfile.edit')}</button>}<ShareProfile nickname={profile.nickname} /></div>
      </header>
      <ProfileStats profile={profile} />
      <section className="profile-section"><header><div><p className="eyebrow">{t('profile.publicProfile.decorations')}</p><h2>{t('profile.publicProfile.ribbons')}</h2></div></header><Decorations medals={profile.medals} base={`/profile/${profile.nicknameNormalized}`} own={own ? auth.profile : null} /></section>
      <section className="profile-section"><header><div><p className="eyebrow">{t('profile.publicProfile.battleLog')}</p><h2>{t('profile.publicProfile.battleHistory')}</h2></div></header><BattleHistory uid={profile.uid} /></section>
      {own && <section className="profile-section"><header><div><p className="eyebrow">{t('profile.publicProfile.onlyYou')}</p><h2>{t('profile.publicProfile.hotseatGames')}</h2></div></header><HotseatHistory uid={profile.uid} /></section>}
      {editing && <ProfileEditor profile={profile} onClose={() => setEditing(false)} />}
    </main>
  </PublicProfileFrame>;
}

export function PublicProfileFrame({ children }: { children: React.ReactNode }) {
  return <div className="public-profile-shell"><header><Link to="/" className="command-brand" aria-label="Open ASL"><Emblem /><span><b>OPEN ASL</b><small>{t('profile.publicProfile.frameTitle')}</small></span></Link><nav><Link to="/app">{t('profile.publicProfile.enterLobby')}</Link></nav></header>{children}</div>;
}

function ProfileStats({ profile }: { profile: PublicProfileDoc }) {
  const rank = rankFor(profile.xp);
  const next = nextRank(profile.xp);
  return <section className="profile-stat-grid"><div className="stat-rank"><span>{t('profile.publicProfile.rank')}</span><div className="rank-line"><RankInsignia rank={rank} size={46} /><b>{rank.title}</b></div><div className="xp-bar" role="progressbar" aria-valuenow={Math.round((next?.progress ?? 1) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={next ? t('profile.publicProfile.progressTo', { rank: next.rank.title }) : t('profile.publicProfile.topRank')}><span style={{ width: `${Math.round((next?.progress ?? 1) * 100)}%` }} /></div><small>{next ? t('profile.publicProfile.xpNext', { xp: profile.xp, remaining: next.remaining, rank: next.rank.title }) : t('profile.publicProfile.xpTop', { xp: profile.xp })}</small></div><div><span>{t('profile.publicProfile.rating')}</span><b>{profile.elo}</b><small>{t('profile.publicProfile.rankedElo')}</small></div><div><span>{t('profile.publicProfile.record')}</span><b>{profile.wins}–{profile.losses}–{profile.draws}</b><small>{t('profile.publicProfile.recordHelp')}</small></div><div><span>{t('profile.publicProfile.played')}</span><b>{profile.wins + profile.losses + profile.draws}</b><small>{t('profile.publicProfile.rankedMatches')}</small></div></section>;
}

function ShareProfile({ nickname }: { nickname: string }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/profile/${nickname.toLowerCase()}`;
  const share = async () => {
    if (navigator.share) await navigator.share({ title: `${nickname} · Open ASL`, url });
    else { await navigator.clipboard.writeText(url); setCopied(true); }
  };
  return <div className="share-profile"><button className="btn primary" onClick={share}>{copied ? t('profile.publicProfile.linkCopied') : t('profile.publicProfile.share')}</button></div>;
}

export function ProfileEditor({ profile, onClose }: { profile: PublicProfileDoc; onClose(): void }) {
  const [nickname, setNickname] = useState(profile.nickname);
  const [description, setDescription] = useState(profile.description);
  const [locationText, setLocationText] = useState(profile.location);
  const [language, setLanguage] = useState(profile.language);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(null);
    try { const { profile: saved } = await api('updatePublicProfile', { nickname, description, location: locationText, language }); onClose(); if (saved.nicknameNormalized !== profile.nicknameNormalized) window.location.assign(`/profile/${saved.nicknameNormalized}`); }
    catch (e) { setError(errorOf(e).message); setBusy(false); }
  };
  return <div className="profile-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><form className="profile-editor" onSubmit={save}><p className="eyebrow">{t('profile.publicProfile.editorEyebrow')}</p><h2>{t('profile.publicProfile.editorTitle')}</h2><div className="profile-photo-field"><Avatar profile={{ ...profile, displayName: profile.nickname, gravatarHash: '' }} size={72} xp={profile.xp} /><div><b>{t('profile.publicProfile.picture')}</b><AvatarUpload uid={profile.uid} hasPhoto={!!profile.photoURL} /></div></div><ProfileExtras /><label>{t('profile.publicProfile.nickname')}<input value={nickname} maxLength={24} onChange={(e) => setNickname(e.target.value)} /><small>{t('profile.publicProfile.nicknameHelp')}</small></label><label>{t('profile.publicProfile.description')}<textarea value={description} maxLength={500} rows={5} onChange={(e) => setDescription(e.target.value)} /></label><label>{t('profile.publicProfile.location')}<input value={locationText} maxLength={80} onChange={(e) => setLocationText(e.target.value)} /></label><label>{t('profile.publicProfile.preferredLanguage')}<select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="en">English</option><option value="de">Deutsch</option><option value="fr">Français</option><option value="es">Español</option><option value="it">Italiano</option><option value="pl">Polski</option></select></label>{error && <p className="warn">{error}</p>}<div className="profile-editor-actions"><button type="button" className="btn" onClick={onClose}>{t('profile.publicProfile.cancel')}</button><button className="btn primary" disabled={busy}>{t('profile.publicProfile.save')}</button></div></form></div>;
}

const BATTLES_PER_PAGE = 25;

/** One page of a query's documents, newest first; only the page shown is ever loaded. */
function usePages<T>(source: () => Query<DocumentData>, key: string) {
  const starts = useRef<Array<QueryDocumentSnapshot<DocumentData> | null>>([null]);
  const [rows, setRows] = useState<Array<{ id: string; data: T }> | null>(null);
  const [page, setPage] = useState(0);
  const [canNext, setCanNext] = useState(false);
  const [loading, setLoading] = useState(true);
  // The key names the query; the builder itself is new on every render.
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const load = useCallback(async (index: number) => {
    setLoading(true);
    try {
      const cursor = starts.current[index] ?? null;
      const q = cursor ? query(sourceRef.current(), startAfter(cursor), limit(BATTLES_PER_PAGE + 1)) : query(sourceRef.current(), limit(BATTLES_PER_PAGE + 1));
      const snap = await getDocs(q);
      const visible = snap.docs.slice(0, BATTLES_PER_PAGE);
      if (snap.docs.length > BATTLES_PER_PAGE && visible.length) starts.current[index + 1] = visible.at(-1)!;
      setRows(visible.map((d) => ({ id: d.id, data: d.data() as T })));
      setCanNext(snap.docs.length > BATTLES_PER_PAGE);
      setPage(index);
    } catch { setRows([]); } finally { setLoading(false); }
  }, [key]);
  useEffect(() => { starts.current = [null]; void load(0); }, [load]);
  return { rows, page, loading, canPrevious: page > 0, canNext, previous: () => void load(page - 1), next: () => void load(page + 1) };
}

type Pages = Pick<ReturnType<typeof usePages>, 'page' | 'loading' | 'canPrevious' | 'canNext' | 'previous' | 'next'>;

function PageControls({ pages }: { pages: Pages }) {
  if (!pages.canPrevious && !pages.canNext) return null;
  return <div className="live-page-controls battle-pages">
    <button className="ghost" disabled={!pages.canPrevious || pages.loading} onClick={pages.previous}>{t('profile.publicProfile.previous', { n: BATTLES_PER_PAGE })}</button>
    <span>{t('profile.publicProfile.page', { n: pages.page + 1 })}</span>
    <button className="ghost" disabled={!pages.canNext || pages.loading} onClick={pages.next}>{t('profile.publicProfile.next', { n: BATTLES_PER_PAGE })}</button>
  </div>;
}

function BattleHistory({ uid }: { uid: string }) {
  const results = usePages<PublicMatchResultDoc>(() => query(collection(db, COL.publicResults), where('playerIds', 'array-contains', uid), orderBy('completedAt', 'desc')), `results:${uid}`);
  if (!results.rows) return <p className="profile-loading">{t('profile.publicProfile.readingBattles')}</p>;
  if (!results.rows.length && results.page === 0) return <p className="battle-empty">{t('profile.publicProfile.noBattles')}</p>;
  return <div className="battle-log">
    <ol className="battle-list">
      {results.rows.map(({ data: r }) => {
        const scenario = scenarioById(r.scenarioId);
        const mySide = Object.entries(r.players).find(([, p]) => p.uid === uid)?.[0] ?? '';
        const opponent = Object.values(r.players).find((p) => p.uid !== uid);
        const sideName = (side: string) => scenario?.sides.find((s) => s.side === side)?.name ?? side;
        // A game against the computer is scored for nobody: the player's own side tells the outcome.
        const outcome = r.result.winner === null ? 'draw' : r.result.winnerUid ? (r.result.winnerUid === uid ? 'won' : 'lost') : r.result.winner === mySide ? 'won' : 'lost';
        const when = toDate(r.completedAt);
        const friendly = (r.competition ?? 'ranked') === 'friendly';
        const vs = opponent ? (opponent.uid === COMPUTER_UID ? opponent.nickname : <Link to={`/profile/${opponent.nickname.toLowerCase()}`}>{opponent.nickname}</Link>) : null;
        return <li key={r.matchId} className={`battle-row ${outcome}`}>
          <span className="battle-when">{when?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
          <span className="battle-what"><ScenarioLink scenarioId={r.scenarioId}>{r.scenarioTitle}</ScenarioLink><small>{opponent ? tx(friendly ? 'profile.publicProfile.asSideVsFriendly' : 'profile.publicProfile.asSideVs', { side: sideName(mySide), opponent: vs }) : t(friendly ? 'profile.publicProfile.asSideFriendly' : 'profile.publicProfile.asSide', { side: sideName(mySide) })}</small></span>
          <span className="battle-outcome"><b>{outcome === 'won' ? t('profile.publicProfile.victory') : outcome === 'lost' ? t('profile.publicProfile.defeat') : t('profile.publicProfile.draw')}</b><small>{r.result.reason}{r.result.eloDelta ? ` · ${outcome === 'won' ? '+' : outcome === 'lost' ? '−' : '±'}${r.result.eloDelta} Elo` : ''}</small></span>
          <BattleLinks matchId={r.matchId} />
        </li>;
      })}
    </ol>
    <PageControls pages={results} />
  </div>;
}

/** Replay and after action report links of a finished match. */
function BattleLinks({ matchId }: { matchId: string }) {
  return <span className="battle-links">
    <Link className="battle-aar" to={aarPath(matchId)}><svg viewBox="0 0 24 24" aria-hidden><path d="M4 19V5h16v14zM8 15V9M12 15v-4M16 15V7" /></svg>{t('profile.publicProfile.aar')}</Link>
    <Link className="battle-replay" to={replayPath(matchId)}>{t('profile.publicProfile.replay')}</Link>
  </span>;
}

/**
 * The owner's finished hotseat games, newest first, a page at a time. They are never listed to anyone else: only
 * the owner can read them, and nothing public points at them. Their reports are public all the same.
 */
function HotseatHistory({ uid }: { uid: string }) {
  const games = usePages<MatchDoc>(() => query(collection(db, COL.matches), where('playerIds', 'array-contains', uid), where('mode', '==', 'hotseat'), where('status', '==', 'complete'), orderBy('completedAt', 'desc')), `hotseat:${uid}`);
  const rows = games.rows;
  if (!rows) return <p className="profile-loading">{t('profile.publicProfile.readingHotseat')}</p>;
  if (!rows.length && games.page === 0) return <p className="battle-empty">{t('profile.publicProfile.noHotseat')}</p>;
  return <div className="battle-log"><ol className="battle-list">
    {rows.map(({ id, data: match }) => {
      const scenario = scenarioById(match.scenarioId);
      const sideName = (side: string) => scenario?.sides.find((s) => s.side === side)?.name ?? side;
      const when = toDate(match.completedAt);
      const r = match.result;
      return <li key={id} className={`battle-row mine ${r?.winner ? 'won' : 'drew'}`}>
        <span className="battle-when">{when?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
        <span className="battle-what"><ScenarioLink scenarioId={match.scenarioId}>{match.scenarioTitle}</ScenarioLink><small>{tx('profile.publicProfile.hotseatBoth', { note: <span className="only-you">{t('profile.publicProfile.onlyYouNote')}</span> })}</small></span>
        <span className="battle-outcome"><b>{r?.winner ? t('profile.publicProfile.sideVictory', { side: sideName(r.winner) }) : t('profile.publicProfile.draw')}</b><small>{r?.reason ?? ''}</small></span>
        <BattleLinks matchId={id} />
      </li>;
    })}
  </ol><PageControls pages={games} /></div>;
}
