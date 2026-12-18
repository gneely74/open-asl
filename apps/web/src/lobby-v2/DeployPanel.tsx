import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { fixturesFor, optionOff, optionalRulesOf } from '@asl/content';
import { scenarioRuleset, type ScenarioDef } from '@asl/rules';
import { COMPUTER_AVAILABLE, COMPUTER_NAME, COMPUTER_OPPONENTS, RANDOM_SIDE, rankFor, type Competition, type MatchMode, type MatchVisibility, type Pace } from '@asl/platform';
import { useMember } from '../auth/AuthProvider';
import { api, errorOf } from '../firebase';
import { UserPicker } from '../lobby/UserPicker';
import { Avatar } from '../profile/Avatar';
import { usePublicProfile } from '../profile/usePublicProfile';
import { ListingComposer } from './GameListings';
import { SideBadge } from './SideBadge';
import { DecorationHints } from '../profile/decorations/DecorationHints';
import { NOT_AVAILABLE } from './Availability';
import { t, tx, type MessageKey } from '../i18n';

type Mode = 'hotseat' | 'computer' | 'person';

/** What each optional rule does, in a line, beside its switch: the key of its text. */
const OPTIONAL_RULE_TEXT = {
  'battlefield-integrity': 'lobby.deployPanel.battlefieldIntegrity',
} as const satisfies Record<string, MessageKey>;
const optionalRuleText = (id: string) => (Object.hasOwn(OPTIONAL_RULE_TEXT, id) ? t(OPTIONAL_RULE_TEXT[id as keyof typeof OPTIONAL_RULE_TEXT]) : '');

/**
 * The scenario is chosen; now how to play it. Hotseat and the computer start at once. Against a
 * person: a direct challenge, an open seat anyone can take, or a posted session to schedule.
 */
export function DeployPanel({ scenario, challengeUid, initialSide, vsComputer = false }: { scenario: ScenarioDef; challengeUid?: string; initialSide?: string; vsComputer?: boolean }) {
  const { user, profile } = useMember();
  // A link from a decoration's checklist names the side to play, against a player or the computer.
  const askedSide = initialSide && scenario.sides.some((s) => s.side === initialSide) ? initialSide : undefined;
  const navigate = useNavigate();
  const [balance, setBalance] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode | null>(challengeUid || (askedSide && !vsComputer) ? 'person' : null);
  const [competition, setCompetition] = useState<Competition>('ranked');
  const [visibility, setVisibility] = useState<MatchVisibility>('public');
  const [side, setSide] = useState<string>(askedSide && !vsComputer ? askedSide : RANDOM_SIDE);
  const [picking, setPicking] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Correspondence isn't ready: every online match is Live until the Clock picker returns.
  const pace: Pace = 'live';
  const taken = !!profile.activeMatchId;
  const target = usePublicProfile(challengeUid).profile;

  const rulesetId = scenarioRuleset(scenario);
  // Antigravity plays both Starter Kit and Full ASL scenarios.
  const offerComputer = COMPUTER_AVAILABLE;
  const sideName = (id: string) => scenario.sides.find((s) => s.side === id)?.name ?? id;
  const badge = (id: string) => <SideBadge scenario={scenario} side={id} />;
  const otherSide = (id: string) => scenario.sides.find((s) => s.side !== id)?.side ?? '';
  /** You play: each side with its emblem, or a random draw. */
  const sidePicker = <div><span className="option-label">{t('lobby.deployPanel.youPlay')}</span><div className="seg">{scenario.sides.map((s) => <button key={s.side} className={side === s.side ? 'on' : ''} onClick={() => setSide(s.side)}>{badge(s.side)}</button>)}<button className={side === RANDOM_SIDE ? 'on' : ''} onClick={() => setSide(RANDOM_SIDE)}>{t('lobby.deployPanel.random')}</button></div></div>;
  // When COMPUTER_OPPONENTS has no explicit restriction, Antigravity can play either side of any scenario.
  const computerSides = COMPUTER_OPPONENTS[scenario.id]?.length ? COMPUTER_OPPONENTS[scenario.id]! : scenario.sides.map((s) => s.side);
  // Against the computer the player may take any side it can play against; the first side the card lists by default.
  const humanChoices = scenario.sides.filter((s) => computerSides.includes(otherSide(s.side))).map((s) => s.side);
  const [computerSide, setComputerSide] = useState<string | null>(vsComputer ? (askedSide ?? null) : null);
  const me = usePublicProfile(user.uid).profile;
  const profileBase = me ? `/profile/${me.nicknameNormalized}` : null;
  /** The decorations a win would move: one side's, or each side's while it is left to the draw. */
  const hints = (pool: 'human' | 'bot', sides: string[]) => sides.map((sd) => <DecorationHints key={`${pool}:${sd}`} user={profile} scenario={scenario} side={sd} sideName={sideName(sd)} pool={pool} profileBase={profileBase} />);
  // Games against the computer are public unless the player says otherwise: public ones get a report and a record entry.
  const [computerVisibility, setComputerVisibility] = useState<MatchVisibility>('public');
  const humanSide = computerSide && humanChoices.includes(computerSide) ? computerSide : (humanChoices[0] ?? scenario.sides[0]!.side);
  const effectiveVisibility = competition === 'ranked' ? 'public' : visibility;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(errorOf(e).message); } finally { setBusy(false); }
  };
  const start = (as: MatchMode, openSeat = false, asSide = side, asVisibility: MatchVisibility = effectiveVisibility, fixture?: string) => run(async () => {
    const { matchId } = await api('createMatch', { mode: as, scenarioId: scenario.id, rulesetId, balance, openSeat, side: asSide, pace, competition, visibility: asVisibility });
    navigate(`/app/match/${matchId}${fixture ? `?fixture=${encodeURIComponent(fixture)}` : ''}`);
  });
  // Development builds only: hotseat games that start at a dev fixture position (@asl/content fixtures.ts).
  const devFixtures = import.meta.env.DEV ? fixturesFor(scenario.id) : [];
  const invite = (toUid: string, name: string) => run(async () => {
    await api('sendInvite', { toUid, scenarioId: scenario.id, rulesetId, balance, side, pace, competition, visibility: effectiveVisibility });
    setPicking(false);
    setSentTo(name);
  });

  const options = (
      <div className="person-options">
        <div><span className="option-label">{t('lobby.deployPanel.gameType')}</span><div className="seg"><button className={competition === 'ranked' ? 'on' : ''} onClick={() => { setCompetition('ranked'); setVisibility('public'); }}>{t('lobby.deployPanel.ranked')}</button><button className={competition === 'friendly' ? 'on' : ''} onClick={() => setCompetition('friendly')}>{t('lobby.deployPanel.friendly')}</button></div></div>
        <div><span className="option-label">{t('lobby.deployPanel.visibility')}</span><div className="seg"><button className={effectiveVisibility === 'public' ? 'on' : ''} onClick={() => setVisibility('public')}>{t('lobby.deployPanel.public')}</button><button disabled={competition === 'ranked'} className={effectiveVisibility === 'private' ? 'on' : ''} onClick={() => setVisibility('private')}>{t('lobby.deployPanel.private')}</button></div></div>
        {sidePicker}
        <p className="deploy-note">
          {competition === 'ranked' ? t('lobby.deployPanel.rankedNote') : effectiveVisibility === 'private' ? t('lobby.deployPanel.privateNote') : t('lobby.deployPanel.publicNote')}{' '}
          {side === RANDOM_SIDE ? t('lobby.deployPanel.randomNote') : tx('lobby.deployPanel.opponentTakes', { side: badge(otherSide(side)) })}
        </p>
        {competition === 'ranked' && hints('human', side === RANDOM_SIDE ? scenario.sides.map((s) => s.side) : [side])}
      </div>
  );

  return <div className="deploy-panel">
    {!!scenario.balance?.length && <div className="deploy-balance">
      <h3>{t('lobby.deployPanel.balance')}</h3>
      {scenario.balance.map((b) => <label key={b.side} className={`switch ${b.unavailable ? 'off' : ''}`} title={b.unavailable}>
        <input type="checkbox" disabled={!!b.unavailable || busy} checked={!b.unavailable && balance.includes(b.side)} onChange={(e) => setBalance(e.target.checked ? [...balance, b.side] : balance.filter((x) => x !== b.side))} />
        <span className="knob" />
        <span><b>{sideName(b.side)}</b>: {b.text}{b.unavailable && <span className="muted small"> {t('lobby.deployPanel.notYet', { reason: b.unavailable })}</span>}</span>
      </label>)}
    </div>}

    {optionalRulesOf(scenario).length > 0 && <div className="deploy-balance deploy-optional">
      <h3>{t('lobby.deployPanel.optionalRules')}</h3>
      {/* ASLRB A.4: optional rules are agreed on before play; the card prints them, so they are on unless left out here. */}
      {optionalRulesOf(scenario).map((o) => <label key={o.id} className="switch">
        <input type="checkbox" disabled={busy} checked={!balance.includes(optionOff(o.id))} onChange={(e) => setBalance(e.target.checked ? balance.filter((x) => x !== optionOff(o.id)) : [...balance, optionOff(o.id)])} />
        <span className="knob" />
        <span><b>{o.label}</b> ({o.ref}): {optionalRuleText(o.id)}</span>
      </label>)}
    </div>}

    {challengeUid ? <section className="command-card person-panel challenge-panel">
      <header className="challenge-head">
        {target
          ? <div className="challenge-target"><Avatar profile={{ ...target, displayName: target.nickname, gravatarHash: '' }} size={44} xp={target.xp} /><div><b>{t('lobby.deployPanel.challengeName', { name: target.nickname })}</b><small>{t('lobby.userPicker.record', { rank: rankFor(target.xp).title, elo: target.elo, wins: target.wins, losses: target.losses, draws: target.draws })}</small></div></div>
          : <p className="deploy-note">{t('lobby.deployPanel.finding')}</p>}
      </header>
      {options}
      {taken && <p className="warn">{tx('lobby.deployPanel.seatedChallenge', { open: <Link to={`/app/match/${profile.activeMatchId}`}>{t('lobby.deployPanel.openIt')}</Link> })}</p>}
      {target?.notAvailable && !sentTo && <p className="warn">{t('lobby.deployPanel.targetNotAvailable', { name: target.nickname })}</p>}
      {sentTo
        ? <p className="sent-note">{tx('lobby.deployPanel.sentChallenge', { name: <b>{sentTo}</b>, home: <Link to={`/app/${rulesetId}/home`}>{t('lobby.deployPanel.backHome')}</Link> })}</p>
        : <div className="buttons"><button className="primary" disabled={busy || taken || !target || !!target.notAvailable} title={target?.notAvailable ? t(NOT_AVAILABLE) : undefined} onClick={() => target && invite(target.uid, target.nickname)}>{busy ? t('lobby.deployPanel.sending') : target ? t('lobby.deployPanel.sendTo', { name: target.nickname }) : t('lobby.deployPanel.send')}</button><Link className="btn" to={`/app/${rulesetId}/games?scenario=${scenario.id}`}>{t('lobby.deployPanel.anotherWay')}</Link></div>}
      {error && <p className="warn">{error}</p>}
    </section>
    : <div className={`mode-cards ${offerComputer ? '' : 'two'}`}>
      <button className="mode-card" disabled={busy} onClick={() => { setMode('hotseat'); void start('hotseat'); }}>
        <span className="mode-kicker">{t('lobby.deployPanel.playNow')}</span>
        <b>{t('lobby.deployPanel.hotseat')}</b>
        <p>{t('lobby.deployPanel.hotseatText')}</p>
        <span className="mode-cta">{busy && mode === 'hotseat' ? t('lobby.deployPanel.opening') : t('lobby.deployPanel.startHotseat')}</span>
      </button>
      {offerComputer && <div className={`mode-card ${busy || !humanChoices.length ? 'off' : ''}`} role="button" tabIndex={busy || !humanChoices.length ? -1 : 0} aria-disabled={busy || !humanChoices.length}
        onClick={() => { if (busy || !humanChoices.length) return; setMode('computer'); void start('computer', false, humanSide, computerVisibility); }}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !busy && humanChoices.length) { e.preventDefault(); setMode('computer'); void start('computer', false, humanSide, computerVisibility); } }}>
        <span className="mode-kicker">{t('lobby.deployPanel.playNow')}</span>
        <b>{COMPUTER_NAME}</b>
        {humanChoices.length
          ? <p>{t('lobby.deployPanel.computerText', { side: sideName(humanSide), computer: COMPUTER_NAME, otherSide: sideName(otherSide(humanSide)) })}</p>
          : <p>{t('lobby.deployPanel.computerCannot', { computer: COMPUTER_NAME })}</p>}
        {humanChoices.length > 1 && <div className="mode-side" onClick={(e) => e.stopPropagation()}><span className="option-label">{t('lobby.deployPanel.youPlay')}</span><div className="seg">{humanChoices.map((id) => <button key={id} type="button" className={humanSide === id ? 'on' : ''} disabled={busy} onClick={() => setComputerSide(id)}>{badge(id)}</button>)}</div></div>}
        {humanChoices.length > 0 && <div className="mode-side" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><span className="option-label">{t('lobby.deployPanel.visibility')}</span><div className="seg"><button type="button" className={computerVisibility === 'public' ? 'on' : ''} disabled={busy} onClick={() => setComputerVisibility('public')}>{t('lobby.deployPanel.public')}</button><button type="button" className={computerVisibility === 'private' ? 'on' : ''} disabled={busy} onClick={() => setComputerVisibility('private')}>{t('lobby.deployPanel.private')}</button></div></div>}
        {humanChoices.length > 0 && <div onClick={(e) => e.stopPropagation()}>{hints('bot', [humanSide])}</div>}
        {humanChoices.length > 0 && <p className="deploy-note mode-note">{computerVisibility === 'public' ? t('lobby.deployPanel.computerPublic', { computer: COMPUTER_NAME }) : t('lobby.deployPanel.computerPrivate', { computer: COMPUTER_NAME })}</p>}
        <span className="mode-cta">{busy && mode === 'computer' ? t('lobby.deployPanel.opening') : humanChoices.length ? t('lobby.deployPanel.startComputer', { computer: COMPUTER_NAME }) : t('lobby.availability.off')}</span>
      </div>}
      <button className={`mode-card ${mode === 'person' ? 'on' : ''}`} disabled={busy} onClick={() => setMode(mode === 'person' ? null : 'person')}>
        <span className="mode-kicker">{t('lobby.matchList.online')}</span>
        <b>{t('lobby.deployPanel.anotherPlayer')}</b>
        <p>{t('lobby.deployPanel.personText')}</p>
        <span className="mode-cta">{mode === 'person' ? t('lobby.deployPanel.chooseBelow') : t('lobby.deployPanel.playPerson')}</span>
      </button>
    </div>}

    {!challengeUid && devFixtures.length > 0 && <section className="command-card dev-fixtures">
      <h3>{t('lobby.deployPanel.devFixtures')} <small className="muted">{t('lobby.deployPanel.devOnly')}</small></h3>
      <p className="deploy-note">{t('lobby.deployPanel.devText')}</p>
      <div className="buttons">
        {devFixtures.map((f) => <button key={f.id} disabled={busy} title={f.description} onClick={() => { setMode('hotseat'); void start('hotseat', false, side, effectiveVisibility, f.id); }}>{f.title}</button>)}
      </div>
    </section>}

    {!challengeUid && mode === 'person' && <section className="command-card person-panel">
      {options}
      {taken && <p className="warn">{tx('lobby.deployPanel.seatedStart', { open: <Link to={`/app/match/${profile.activeMatchId}`}>{t('lobby.deployPanel.openIt')}</Link> })}</p>}

      <div className="person-actions">
        <article className="person-action">
          <h3>{t('lobby.deployPanel.challengePlayer')}</h3>
          {target
            ? <div className="challenge-target"><Avatar profile={{ ...target, displayName: target.nickname, gravatarHash: '' }} size={36} xp={target.xp} /><div><b>{target.nickname}</b><small>{rankFor(target.xp).title} · {target.elo} Elo · {target.wins}–{target.losses}–{target.draws}</small></div></div>
            : <p>{t('lobby.deployPanel.challengeText')}</p>}
          {sentTo
            ? <p className="sent-note">{tx('lobby.deployPanel.sent', { name: <b>{sentTo}</b> })}</p>
            : <div className="buttons">
              {target && <button className="primary" disabled={busy || taken || !!target.notAvailable} title={target.notAvailable ? t(NOT_AVAILABLE) : undefined} onClick={() => invite(target.uid, target.nickname)}>{t('lobby.deployPanel.send')}</button>}
              <button className={target ? '' : 'primary'} disabled={busy || taken} onClick={() => setPicking(true)}>{target ? t('lobby.deployPanel.someoneElse') : t('lobby.deployPanel.choosePlayer')}</button>
            </div>}
        </article>
        <article className={`person-action ${effectiveVisibility === 'private' ? 'off' : ''}`}>
          <h3>{t('lobby.deployPanel.openSeat')}</h3>
          {effectiveVisibility === 'private'
            ? <p>{t('lobby.deployPanel.openSeatPrivate')}</p>
            : <p>{t('lobby.deployPanel.openSeatText')}</p>}
          <div className="buttons"><button className="primary" disabled={busy || taken || effectiveVisibility === 'private'} onClick={() => start('online', true)}>{t('lobby.deployPanel.openSeat')}</button></div>
        </article>
        <article className="person-action">
          <h3>{t('lobby.deployPanel.schedule')}</h3>
          <p>{t('lobby.deployPanel.scheduleText')}</p>
          <div className="buttons"><button className={scheduling ? '' : 'primary'} disabled={busy} onClick={() => setScheduling((v) => !v)}>{scheduling ? t('lobby.deployPanel.hideForm') : t('lobby.deployPanel.postAvailability')}</button></div>
        </article>
      </div>
      {scheduling && <ListingComposer scenarioId={scenario.id} competition={competition} visibility={effectiveVisibility} side={side} balance={balance} onPosted={() => setScheduling(false)} />}
      {error && <p className="warn">{error}</p>}
    </section>}
    {!challengeUid && error && mode !== 'person' && <p className="warn">{error}</p>}
    {picking && <UserPicker title={t('lobby.deployPanel.challengePlayer')} busy={busy} onPick={(uid, user) => invite(uid, user.nickname)} onClose={() => setPicking(false)} />}
  </div>;
}
