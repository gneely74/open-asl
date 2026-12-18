import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { scenarioById } from '@asl/content';
import { COMPUTER_NAME, MEDALS, THEATRES, TIERS, betaOpen, emptyServiceRecord, isMedalId, measureShare, type ChecklistRow, type Measure, type Medal, type PublicProfileDoc, type UserDoc } from '@asl/platform';
import { useAuth } from '../../auth/AuthProvider';
import { ScenarioLink } from '../../lobby-v2/ScenarioLink';
import { SideBadge } from '../../lobby-v2/SideBadge';
import { PublicProfileFrame, useProfileByNickname } from '../PublicProfilePage';
import { DecorationThumb, PartBars, awardedOn, deployLink, heldById, levelLabel, nationName, useOwnMeasures } from './shared';
import { t, type MessageKey } from '../../i18n';

type Filter = 'all' | 'earned' | 'open' | 'human' | 'bot';
const FILTERS = [
  { id: 'all', label: 'profile.decorationsPage.all' },
  { id: 'earned', label: 'profile.decorationsPage.earned' },
  { id: 'open', label: 'profile.decorationsPage.notYet' },
  { id: 'human', label: 'profile.decorationsPage.againstPlayers' },
  { id: 'bot', label: 'profile.decorationsPage.againstComputer' },
] as const satisfies readonly { id: Filter; label: MessageKey }[];

const poolLabel = (m: Medal) => (m.pool === 'bot' ? t('profile.decorationsPage.againstComputer', { computer: COMPUTER_NAME }) : m.pool === 'human' ? t('profile.decorationsPage.againstPlayers') : t('profile.decorationsPage.beta'));

/**
 * Every decoration a player can earn, by tier, with how far along they are: on their own record the full counts and,
 * for each decoration, the scenarios still to win; on anyone else's, the headline counts only.
 */
export function DecorationsPage() {
  const { nickname = '', id } = useParams<{ nickname: string; id?: string }>();
  const profile = useProfileByNickname(nickname, id ? `/decorations/${id}` : '/decorations');
  const auth = useAuth();
  const own = profile && auth.status === 'member' && auth.user.uid === profile.uid ? auth.profile : null;
  if (profile === undefined) return <PublicProfileFrame><p className="profile-loading">{t('profile.decorationsPage.reading')}</p></PublicProfileFrame>;
  if (!profile) return <PublicProfileFrame><div className="profile-missing"><h1>{t('profile.decorationsPage.noPlayer')}</h1><Link to="/">{t('profile.decorationsPage.home')}</Link></div></PublicProfileFrame>;
  const base = `/profile/${profile.nicknameNormalized}`;
  const medal = id && isMedalId(id) ? MEDALS.find((m) => m.id === id) : undefined;
  return <PublicProfileFrame>
    <main className="public-profile decorations-page">
      {medal ? <AwardDetail medal={medal} profile={profile} own={own} base={base} /> : <AwardList profile={profile} own={own} base={base} />}
    </main>
  </PublicProfileFrame>;
}

function AwardList({ profile, own, base }: { profile: PublicProfileDoc; own: UserDoc | null; base: string }) {
  const [filter, setFilter] = useState<Filter>('all');
  const measured = useOwnMeasures(own);
  const held = heldById(profile.medals, MEDALS);
  const open = betaOpen();
  const shown = MEDALS.filter((m) => {
    // A closed beta's ribbons stay listed only for those who earned them.
    if (m.beta && !open && !held.has(m.id)) return false;
    if (filter === 'earned') return held.has(m.id);
    if (filter === 'open') return !held.has(m.id);
    if (filter === 'human' || filter === 'bot') return m.pool === filter;
    return true;
  });
  const total = MEDALS.filter((m) => !m.beta && m.tier !== 'season').length;
  const earned = MEDALS.filter((m) => !m.beta && m.tier !== 'season' && held.has(m.id)).length;
  return <>
    <header className="decorations-head">
      <Link className="decorations-back" to={base}>{t('profile.decorationsPage.back', { name: profile.nickname })}</Link>
      <h1>{t('profile.decorationsPage.title')}</h1>
      <p>{own ? t('profile.decorationsPage.countOwn', { earned, total, computer: COMPUTER_NAME }) : t('profile.decorationsPage.countOther', { earned, total, name: profile.nickname })}</p>
      <div className="seg decorations-filter" role="tablist" aria-label={t('profile.decorationsPage.show')}>
        {FILTERS.map((f) => <button key={f.id} role="tab" aria-selected={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{t(f.label, { computer: COMPUTER_NAME })}</button>)}
      </div>
    </header>
    {TIERS.map((tier) => {
      const list = shown.filter((m) => m.tier === tier.id);
      if (!list.length) return null;
      return <section key={tier.id} className="decorations-tier">
        <h2>{tier.name}</h2>
        <ul className="award-grid">
          {list.map((m) => {
            const award = held.get(m.id);
            const measure = measured?.measures.get(m.id);
            const pub = profile.awardProgress?.[m.id];
            const parts = measure ? measure.parts : !award && pub ? [{ label: t('profile.decorationsPage.progress'), value: pub[0], goal: pub[1] }] : [];
            return <li key={m.id}>
              <Link to={`${base}/decorations/${m.id}`} className={`award-card ${award ? 'earned' : ''} ${m.art ? 'supreme' : ''}`}>
                <DecorationThumb medal={m} level={award?.level ?? 1} size="card" />
                <span className="award-card-text">
                  <b>{m.name}</b>
                  <small className="award-meta">{nationName(m)} · {poolLabel(m)}</small>
                  <span className="award-criteria">{m.criteria}</span>
                  {award && <small className="decoration-award">{(award.level ?? 1) > 1 ? t('profile.decorationsPage.awardedLevel', { date: awardedOn(award.awardedAt), level: levelLabel(m, award.level ?? 1) }) : t('profile.decorationsPage.awarded', { date: awardedOn(award.awardedAt) })}</small>}
                  {parts.length > 0 && <PartBars parts={parts} />}
                </span>
              </Link>
            </li>;
          })}
        </ul>
      </section>;
    })}
  </>;
}

function AwardDetail({ medal, profile, own, base }: { medal: Medal; profile: PublicProfileDoc; own: UserDoc | null; base: string }) {
  const measured = useOwnMeasures(own);
  const award = heldById(profile.medals, MEDALS).get(medal.id);
  const measure = measured?.measures.get(medal.id);
  const pub = profile.awardProgress?.[medal.id];
  const level = award?.level ?? (award ? 1 : 0);
  return <>
    <header className="decorations-head">
      <Link className="decorations-back" to={`${base}/decorations`}>{t('profile.decorationsPage.allDecorations')}</Link>
    </header>
    <section className={`award-hero ${award ? 'earned' : ''}`}>
      <DecorationThumb medal={medal} level={Math.max(1, level)} size="large" />
      <div>
        <p className="eyebrow">{nationName(medal)} · {TIERS.find((t) => t.id === medal.tier)!.name} · {poolLabel(medal)}</p>
        <h1>{medal.name}</h1>
        <p className="award-criteria">{medal.criteria}</p>
        {award
          ? <p className="decoration-award">{level > 1 ? t('profile.decorationsPage.awardedLevelLast', { date: awardedOn(award.awardedAt), level: levelLabel(medal, level), last: awardedOn(award.levelAt) }) : t('profile.decorationsPage.awarded', { date: awardedOn(award.awardedAt) })}</p>
          : <p className="award-not-yet">{t('profile.decorationsPage.notEarned')}</p>}
        {measure && measure.parts.length > 0 && <><h3>{award ? (medal.classes ? t('profile.decorationsPage.towardClass') : t('profile.decorationsPage.towardStar')) : t('profile.decorationsPage.progress')}</h3><PartBars parts={measure.parts} /></>}
        {!measure && !award && pub && <PartBars parts={[{ label: t('profile.decorationsPage.progress'), value: pub[0], goal: pub[1] }]} />}
        {measure && award && measure.parts.length === 0 && <p className="award-not-yet">{t('profile.decorationsPage.complete')}</p>}
      </div>
    </section>
    {own && measure ? <AwardWork medal={medal} measure={measure} own={own} /> : !own && <p className="decor-hint">{t('profile.decorationsPage.onlyNameSees', { name: profile.nickname })}</p>}
  </>;
}

/** What is left to do: the groups a decoration counts, and its scenarios with the sides that count and the wins so far. */
function AwardWork({ medal, measure, own }: { medal: Medal; measure: Measure; own: UserDoc }) {
  const record = own.service ?? emptyServiceRecord();
  return <>
    {measure.groups && <section className="profile-section">
      <header><div><h2>{measure.groupsTitle}</h2></div></header>
      <ul className="award-groups">
        {measure.groups.map((g) => <li key={g.label} className={g.value >= g.goal ? 'done' : ''}><b>{g.label}</b><PartBars parts={[{ label: t('profile.decorationsPage.wins'), value: g.value, goal: g.goal }]} /></li>)}
      </ul>
    </section>}
    {medal.id === 'us-silver-star' && <p className="decor-hint">{record.winRun.length ? t('profile.decorationsPage.currentRun', { run: record.winRun.map((sid) => scenarioById(sid)?.title ?? sid).join(' · ') }) : t('profile.decorationsPage.currentRunNone')}</p>}
    {(medal.id === 'us-presidential-unit-citation' || medal.id === 'us-soldiers-medal') && <p className="decor-hint">{suddenDeathText((medal.pool === 'bot' ? record.suddenDeath.bot : record.suddenDeath.human).map((sid) => scenarioById(sid)?.title ?? sid).join(' · '))}</p>}
    {medal.id === 'us-good-conduct' && <p className="decor-hint">{t('profile.decorationsPage.goodConduct')}</p>}
    {measure.checklist && <Checklist rows={measure.checklist} vsComputer={medal.pool === 'bot'} complete={measure.level > 0 && measure.parts.length === 0} />}
  </>;
}

/** The sudden-death note, with the scenarios won by sudden death joined in `wins` (empty when there are none). */
const suddenDeathText = (wins: string) => (wins ? t('profile.decorationsPage.suddenDeath', { wins }) : t('profile.decorationsPage.suddenDeathNone'));

type Show = 'todo' | 'done' | 'all';

function Checklist({ rows, vsComputer, complete }: { rows: ChecklistRow[]; vsComputer: boolean; complete: boolean }) {
  const todo = rows.filter((r) => !r.done);
  // A complete decoration's list is a record of where it was won, not a list of games to find.
  const [show, setShow] = useState<Show>(todo.length && !complete ? 'todo' : complete ? 'done' : 'all');
  const [theatre, setTheatre] = useState('');
  const theatres = useMemo(() => THEATRES.filter((t) => rows.some((r) => r.scenario.theatre === t.id)), [rows]);
  const shown = rows.filter((r) => (show === 'all' || (show === 'done') === r.done) && (!theatre || r.scenario.theatre === theatre));
  return <section className="profile-section award-checklist">
    <header>
      <div><h2>{t('profile.decorationsPage.scenarios')}</h2><p className="muted">{vsComputer ? t('profile.decorationsPage.doneComputer', { done: rows.length - todo.length, total: rows.length, computer: COMPUTER_NAME }) : t('profile.decorationsPage.donePlayers', { done: rows.length - todo.length, total: rows.length })}</p></div>
      <div className="award-checklist-tools">
        <div className="seg" role="tablist" aria-label={t('profile.decorationsPage.show')}>
          {(['todo', 'done', 'all'] as const).map((s) => <button key={s} role="tab" aria-selected={show === s} className={show === s ? 'on' : ''} onClick={() => setShow(s)}>{s === 'todo' ? t('profile.decorationsPage.todoCount', { n: todo.length }) : s === 'done' ? t('profile.decorationsPage.doneCount', { n: rows.length - todo.length }) : t('profile.decorationsPage.all')}</button>)}
        </div>
        {theatres.length > 1 && <select aria-label={t('profile.decorationsPage.theatre')} value={theatre} onChange={(e) => setTheatre(e.target.value)}><option value="">{t('profile.decorationsPage.everyTheatre')}</option>{theatres.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
      </div>
    </header>
    {shown.length ? <ol className="award-rows">
      {shown.map((r) => {
        const def = scenarioById(r.scenario.id);
        return <li key={r.scenario.id} className={r.done ? 'done' : ''}>
          <span className="award-row-mark" aria-label={r.done ? t('profile.decorationsPage.rowDone') : t('profile.decorationsPage.rowTodo')}>{r.done ? '✓' : ''}</span>
          <span className="award-row-what"><ScenarioLink scenarioId={r.scenario.id}>{r.scenario.title}</ScenarioLink><small>{THEATRES.find((t) => t.id === r.scenario.theatre)?.name} · {r.scenario.year}</small></span>
          <span className="award-row-sides">
            {r.sides.map((s) => <span key={s.side} className={`award-side ${s.wins ? 'won' : ''}`}>
              <SideBadge scenario={def} side={s.side} />
              <b>{t('profile.decorationsPage.winCount', { count: s.wins })}</b>
              {!s.wins && !complete && <Link className="btn small" to={deployLink(r.scenario.id, s.side, vsComputer)}>{vsComputer ? t('profile.decorationsPage.playComputer', { computer: COMPUTER_NAME }) : t('profile.decorationsPage.findGame')}</Link>}
            </span>)}
          </span>
        </li>;
      })}
    </ol> : <p className="battle-empty">{show === 'todo' ? t('profile.decorationsPage.allDone') : t('profile.decorationsPage.nothing')}</p>}
  </section>;
}
