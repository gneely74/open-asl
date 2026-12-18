import { refreshStaleGame } from '../diagnostics/gameRecovery';
import { prepareRecording } from './recordingRuntime';
import { decodeRecordedAction } from '@asl/content';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { collection, doc, getDocsFromServer, onSnapshot, orderBy, query } from 'firebase/firestore';
import type { Action } from '@asl/engine';
import type { CzChoice, ScenarioDef } from '@asl/rules';
import { COL, COMPUTER_AVAILABLE, COMPUTER_NAME, WINDOW_CLOSE_GRACE_MS, officialProgressFrom, reachedOfficialProgress, type MatchActionDoc, type MatchDoc } from '@asl/platform';
import { useMember } from '../auth/AuthProvider';
import { Splash } from '../auth/RequireMember';
import { api, db, errorOf } from '../firebase';
import { GameScreen } from '../GameScreen';
import { seatNames } from './seatNames';
import { useOnlineGame, type OnlineSession } from '../game/onlineSession';
import { useOnlineGameLegacy } from '../game/onlineSessionLegacy';
import { Modal } from '../ui/Modal';
import { toDate, useNow } from '../ui/time';
import { scenarioForMatch } from './scenarios';
import { WaitingRoom } from './WaitingRoom';
import { aarPath } from '../aar/links';
import type { AarCue } from '../fx/Overlays';
import { useUndoRequest } from './useUndoRequest';
import { useWindowAnswer } from './useWindowAnswer';
import { useDevFixture } from './useDevFixture';
import { type HotseatLock, usePersistedGame } from './usePersistedGame';
import { BOT_VERSION, type ComputerSpeed, useComputerOpponent } from '../ai';
import type { Session } from '../game/session';
import { ChatDock } from '../chat/ChatDock';
import { SUPPORT_NAME } from '../siteConfig';
import { SsSettings } from '../superSpectator/SsSettings';
import { boardShown, playBar, type ShownReport } from './matchBar';
import { t, tx } from '../i18n';

type Loaded = { match: MatchDoc; scenario: ScenarioDef; actions: Action[]; runtimeId?: string };

/** What a finished match did for this player's decorations. */
const myAwards = (match: MatchDoc, uid: string) => match.awards?.[uid] ?? null;

/** /app/match/:id — opens a match: the board for a hotseat or online game, the waiting room for an open seat. */
export function MatchRoute() {
  const { id } = useParams<{ id: string }>();
  const { user } = useMember();
  const [loaded, setLoaded] = useState<Loaded | { error: string } | null>(null);
  // Bumped to read the recording again (a hotseat board that fell behind another device).
  const [generation, setGeneration] = useState(0);
  const reload = () => {
    setLoaded(null);
    setGeneration((g) => g + 1);
  };

  useEffect(() => {
    if (!id) return;
    let first = true;
    let live = true;
    let loadToken = 0;
    const stop = onSnapshot(
      doc(db, COL.matches, id),
      { includeMetadataChanges: true },
      async (snap) => {
        // Local pending writes (and their rollback) are not another device playing.
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const match = snap.data() as MatchDoc | undefined;
        if (!match) return setLoaded({ error: t('match.matchRoute.noSuchMatch') });
        const scenario = scenarioForMatch(match);
        if (!scenario) return setLoaded({ error: t('match.matchRoute.unknownScenario', { id: match.scenarioId }) });
        if (first) {
          const token = ++loadToken;
          // A hotseat recording is read once; after that this browser is the one writing it.
          // An online game subscribes to its recording itself.
          try {
            const recorded = match.mode === 'hotseat' || match.mode === 'computer' ? await getDocsFromServer(query(collection(snap.ref, COL.actions), orderBy('seq'))) : null;
            const actions = recorded?.docs.map((d) => decodeRecordedAction(d.data() as MatchActionDoc)) ?? [];
            const runtimeId = match.mode !== 'online' ? await prepareRecording(match, actions, match.status === 'active') : undefined;
            if (live && token === loadToken) { first = false; setLoaded({ match, scenario, actions, runtimeId }); }
          } catch (error) { if (live && token === loadToken) setLoaded({ error: (error as Error).message }); }
        } else {
          setLoaded((l) => (l && 'match' in l ? { ...l, match } : l));
        }
      },
      (e) => setLoaded({ error: e.message }),
    );
    return () => { live = false; stop(); };
  }, [id, generation]);

  if (!id || !loaded) return <Splash text={t('match.matchRoute.unpacking')} />;
  if ('error' in loaded) return <Gate title={t('match.matchRoute.unavailable')} text={loaded.error} />;
  if (loaded.match.mode === 'online') {
    if (loaded.match.status === 'open' || loaded.match.status === 'cancelled') return <WaitingRoom matchId={id} match={loaded.match} scenario={loaded.scenario} />;
    return <OnlineMatch matchId={id} match={loaded.match} scenario={loaded.scenario} />;
  }
  if (loaded.match.mode === 'computer') {
    if (!COMPUTER_AVAILABLE) return <Gate title={t('match.matchRoute.noComputer')} text={t('match.matchRoute.noComputerText')} />;
    if (loaded.match.createdBy !== user.uid) return <Gate title={t('match.matchRoute.notYours')} text={t('match.matchRoute.notYoursComputer', { computer: COMPUTER_NAME })} />;
    return <ComputerMatch key={generation} matchId={id} match={loaded.match} scenario={loaded.scenario} actions={loaded.actions} runtimeId={loaded.runtimeId} onReload={reload} />;
  }
  if (loaded.match.createdBy !== user.uid) return <Gate title={t('match.matchRoute.notYours')} text={t('match.matchRoute.notYoursHotseat')} />;
  return <HotseatMatch key={generation} matchId={id} match={loaded.match} scenario={loaded.scenario} actions={loaded.actions} runtimeId={loaded.runtimeId} onReload={reload} />;
}

function Gate({ title, text, warn = true }: { title: string; text: string; warn?: boolean }) {
  return (
    <div className="gate">
      <div className="gate-card">
        <h1>{title}</h1>
        <p className={warn ? 'warn' : undefined}>{text}</p>
        <Link to="/app" className="btn">
          {t('match.matchRoute.backToLobby')}
        </Link>
      </div>
    </div>
  );
}

/**
 * What the victory screen says about the after action report: a private online or computer game
 * gets none; otherwise it is a link once the server has written it (the match is scored) and a
 * waiting button until then. Hotseat games always get one. When the server refused to score the
 * game (`failure`) no report is coming, and the screen says why instead of waiting for ever.
 */
function aarCue(matchId: string, match: MatchDoc, ready: boolean, failure: string | null = null): AarCue {
  if (match.mode !== 'hotseat' && (match.visibility ?? 'public') === 'private') return { kind: 'none', note: t('match.matchRoute.privateNote') };
  if (ready) return { kind: 'link', href: aarPath(matchId) };
  if (failure) return { kind: 'none', note: `${t('match.matchRoute.notRecorded', { reason: failure.replace(/\.$/, '') })} ${SUPPORT_NAME ? t('match.matchRoute.tellUs', { support: SUPPORT_NAME }) : t('match.matchRoute.siteCanRestore')}` };
  return { kind: 'pending' };
}

/** Why the server would not score a finished hotseat or computer game, or null while it is pending or done. */
const scoreFailure = (scored: string): string | null => (scored === 'pending' || scored === 'done' ? null : scored);

/**
 * The gate for a recording that no longer replays. A seated player can end the match here: it is
 * voided on the server (no result, no rating change, nothing counted against anyone).
 */
function OutdatedGate({ matchId, text, canEnd }: { matchId: string; text: string; canEnd: boolean }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('leaveMatch', { matchId, reason: 'ruleset' });
      navigate('/app');
    } catch (e) {
      setError(errorOf(e).message);
      setBusy(false);
    }
  };
  return (
    <div className="gate">
      <div className="gate-card">
        <h1>{t('match.matchRoute.olderRules')}</h1>
        <p className="warn">{text}</p>
        {canEnd && <p>{t('match.matchRoute.eitherCanEnd')}</p>}
        {error && <p className="warn">{error}</p>}
        <div className="row">
          {canEnd && (
            <button className="primary" disabled={busy} onClick={end}>
              {t('match.matchRoute.endMatch')}
            </button>
          )}
          <Link to="/app" className="btn">
            {t('match.matchRoute.backToLobby')}
          </Link>
        </div>
      </div>
    </div>
  );
}

function HotseatMatch({ matchId, match, scenario, actions, runtimeId, onReload }: { matchId: string; onReload(): void } & Loaded) {
  const { user } = useMember();
  const navigate = useNavigate();
  const { session, writeError, scored, lock } = usePersistedGame(matchId, match, scenario, actions, { runtimeId });
  // Development builds: `?fixture=<id>` starts the game at a dev fixture position.
  const fixtureError = useDevFixture(session);
  if (session.replayError && match.recording) return <Gate title={t('match.matchRoute.savedUnavailable')} text={`${session.replayError} ${t('match.matchRoute.preserved')}`} />;
  if (session.replayError) return <OutdatedGate matchId={matchId} text={`${session.replayError} ${t('match.matchRoute.oldRules')}`} canEnd={match.status === 'active'} />;
  return (
    <>
      <GameScreen scenario={scenario} players={seatNames(match)} session={session} matchId={matchId} onQuit={() => navigate('/app')} aar={aarCue(matchId, match, scored === 'done' || match.status === 'complete', scoreFailure(scored))} awards={myAwards(match, user.uid)} />
      {lock && <LockedBoard lock={lock} onReload={lock !== 'ended' || match.result ? onReload : null} />}
      {fixtureError && <div className="save-warning">{t('match.matchRoute.devFixture', { error: fixtureError })}</div>}
      {!lock && (writeError || (scoreFailure(scored) && match.status !== 'complete')) && <div className="save-warning">{writeError ? t('match.matchRoute.notSaved', { error: writeError }) : t('match.matchRoute.resultNotRecorded', { error: scored })}</div>}
    </>
  );
}

/**
 * A game against the computer: recorded like a hotseat game, but the player commands only their
 * side, there is no undo (decisions stand, as online), and the computer answers its own decisions.
 */
function ComputerMatch({ matchId, match, scenario, actions, runtimeId, onReload }: { matchId: string; onReload(): void } & Loaded) {
  const { user } = useMember();
  const navigate = useNavigate();
  const ai = match.computer ?? null;
  // The computer's moves are recorded with the bot's version and how long it thought.
  const thinkMs = useRef(0);
  const { session: played, writeError, scored, lock } = usePersistedGame(matchId, match, scenario, actions, {
    runtimeId,
    meta: (a) => (a.side === ai?.side ? { bot: { version: BOT_VERSION, ms: Math.round(thinkMs.current) } } : undefined),
  });
  const mySide = Object.keys(match.seats).find((s) => s !== ai?.side) ?? null;
  const [revealing, setRevealing] = useState(false);
  const [conceding, setConceding] = useState<'ask' | 'busy' | null>(null);
  const [concedeError, setConcedeError] = useState<string | null>(null);
  const [speed, setSpeed] = useState<ComputerSpeed>(() => {
    try {
      return (localStorage.getItem('asl.computerSpeed') as ComputerSpeed | null) ?? 'normal';
    } catch {
      return 'normal';
    }
  });
  const pickSpeed = (s: ComputerSpeed) => {
    setSpeed(s);
    try {
      localStorage.setItem('asl.computerSpeed', s);
    } catch {
      // A private window: the choice lasts this visit only.
    }
  };
  const computer = useComputerOpponent(played, match.scenarioId, match.balance, match.status === 'active' && !lock ? ai : null, { paused: revealing, speed, onMove: (ms) => (thinkMs.current = ms), campaign: match.campaign ?? null });
  const session: Session = { ...played, mySide: match.status === 'active' ? mySide : null, undo: () => {}, canUndo: false, pings: computer.pings };
  if (session.replayError && match.recording) return <Gate title={t('match.matchRoute.savedUnavailable')} text={`${session.replayError} ${t('match.matchRoute.preserved')}`} />;
  if (session.replayError) return <OutdatedGate matchId={matchId} text={`${session.replayError} ${t('match.matchRoute.oldRules')}`} canEnd={match.status === 'active'} />;
  const sideName = (s: string | undefined) => (s ? (scenario.sides.find((x) => x.side === s)?.name ?? s) : '');
  const theirTurn = session.engine.currentDecision(session.state)?.owner === ai?.side;
  // A season battle may be conceded only from half its Player Turns on (the server checks the recording itself).
  const from = officialProgressFrom(scenario);
  const campaignConcedeFrom = match.campaign && !reachedOfficialProgress({ turn: session.state.turn, attacker: session.state.attacker }, scenario)
    ? (from.second ? t('match.matchRoute.concedeFromSecondHalf', { turn: from.turn }) : t('match.matchRoute.concedeFromTurn', { turn: from.turn }))
    : null;
  // A computer game is not scored, so conceding one abandons it, as the lobby's Abandon does.
  const concede = async () => {
    setConceding('busy');
    try {
      await api('leaveMatch', { matchId });
      navigate(match.campaign ? '/app/starter-kit/season' : '/app');
    } catch (e) {
      setConcedeError(errorOf(e).message);
      setConceding('ask');
    }
  };
  return (
    <>
      <GameScreen scenario={scenario} players={seatNames(match)} session={session} matchId={matchId} onQuit={() => navigate(match.campaign ? '/app/starter-kit/season' : '/app')} quitLabel={match.campaign ? t('match.matchRoute.backToCampaign') : undefined} onResolvingChange={setRevealing} slow={speed === 'slow'} aar={aarCue(matchId, match, scored === 'done' || match.status === 'complete', scoreFailure(scored))} awards={myAwards(match, user.uid)} />
      {!session.state.result && (
        <div className={`online-strip ${computer.thinking ? '' : 'mine'}`}>
          <span>
            {tx('match.matchRoute.vsComputer', { side: <b className={`side-${mySide}`}>{sideName(mySide ?? undefined)}</b>, computer: COMPUTER_NAME, computerSide: <small className="muted">({sideName(ai?.side)})</small> })}
          </span>
          <span className="status">
            {theirTurn ? (computer.caption ? `${sideName(ai?.side)} ${computer.caption}` : t('match.matchRoute.thinking', { computer: COMPUTER_NAME })) : computer.caption ? t('match.matchRoute.yourMoveLast', { move: `${sideName(ai?.side)} ${computer.caption}` }) : t('match.matchBar.yourMove')}
          </span>
          <span className="seg small" title={t('match.matchRoute.speedTip', { computer: COMPUTER_NAME })}>
            {(['slow', 'normal', 'fast'] as const).map((s) => (
              <button key={s} className={speed === s ? 'on' : ''} onClick={() => pickSpeed(s)}>
                {s === 'slow' ? t('match.matchRoute.slow') : s === 'normal' ? t('match.matchRoute.normal') : t('match.matchRoute.fast')}
              </button>
            ))}
          </span>
          {match.status === 'active' && (campaignConcedeFrom
            ? <span className="concede-locked" title={t('match.matchRoute.campaignConcedeTip')}>
                <button className="ghost small" disabled>{t('match.matchRoute.concede')}</button>
                <small>{campaignConcedeFrom}</small>
              </span>
            : <button className="ghost small" onClick={() => setConceding('ask')}>
                {t('match.matchRoute.concede')}
              </button>
          )}
        </div>
      )}
      {conceding && (
        <Modal title={t('match.matchRoute.concedeGame')} kicker={t('match.matchRoute.surrender')} onClose={conceding === 'ask' ? () => setConceding(null) : undefined}>
          {match.campaign
            ? <p>{tx('match.matchRoute.campaignConcede', { lost: <b>{t('match.matchRoute.lostForGood')}</b> })}</p>
            : <p>{t('match.matchRoute.computerConcede', { computer: COMPUTER_NAME })}</p>}
          {concedeError && <p className="warn">{concedeError}</p>}
          <div className="buttons">
            <button className="ghost" disabled={conceding === 'busy'} onClick={() => setConceding(null)}>
              {t('match.matchRoute.keepFighting')}
            </button>
            <button className="primary" disabled={conceding === 'busy'} onClick={concede}>
              {t('match.matchRoute.concede')}
            </button>
          </div>
        </Modal>
      )}
      {lock && <LockedBoard lock={lock} onReload={lock !== 'ended' || match.result ? onReload : null} />}
      {!lock && computer.stalled && (
        <Modal title={t('match.matchRoute.stalledTitle', { computer: COMPUTER_NAME })} kicker={t('match.matchRoute.siteUpdated')}>
          <p>{t('match.matchRoute.stalledText', { computer: COMPUTER_NAME })}</p>
          <div className="buttons">
            <button className="primary" onClick={() => window.location.reload()}>
              {t('match.matchRoute.reload')}
            </button>
          </div>
        </Modal>
      )}
      {!lock && (writeError || (scoreFailure(scored) && match.status !== 'complete')) && <div className="save-warning">{writeError ? t('match.matchRoute.notSaved', { error: writeError }) : t('match.matchRoute.resultNotRecorded', { error: scored })}</div>}
    </>
  );
}

/**
 * A hotseat board that fell behind its recording: the game was played, undone or ended on
 * another screen since this one opened. Nothing more can be done here until the recording is
 * read again; moves made here after the other screen took over were refused and are gone. An
 * abandoned game has nothing to read again, so it offers only the lobby.
 */
function LockedBoard({ lock, onReload }: { lock: HotseatLock; onReload: (() => void) | null }) {
  const moved = lock === 'moved';
  const updated = lock === 'updated';
  const failed = lock === 'save-failed';
  useEffect(() => {
    if (lock === 'ended') return;
    let active = true;
    void refreshStaleGame(lock === 'updated', () => active);
    return () => { active = false; };
  }, [lock]);
  const recover = async () => {
    if (updated || failed) window.location.reload();
    else if (!await refreshStaleGame()) onReload?.();
  };
  return (
    <Modal title={updated ? t('match.matchRoute.updatedTitle') : failed ? t('match.matchRoute.failedTitle') : moved ? t('match.matchRoute.movedTitle') : t('match.matchRoute.endedTitle')} kicker={t('match.matchRoute.outOfStep')}>
      <p>
        {updated ? t('match.matchRoute.updatedText')
          : failed ? t('match.matchRoute.failedText')
          : moved
          ? t('match.matchRoute.movedText')
          : t('match.matchRoute.endedText')}
      </p>
      <div className="buttons">
        <Link to="/app" className="btn">
          {t('match.matchRoute.backToLobby')}
        </Link>
        {onReload && (
          <button className="primary" onClick={recover}>
            {updated || failed ? t('match.matchRoute.continue') : moved ? t('match.matchRoute.pickUp') : t('match.matchRoute.seeEnd')}
          </button>
        )}
      </div>
    </Modal>
  );
}

/**
 * A seated player's board (or a spectator's) for an online match; the server referees every order. New matches
 * (`model: 'views'`) show the server's redacted view of the position; older ones still replay their open recording.
 */
function OnlineMatch({ matchId, match, scenario }: { matchId: string; match: MatchDoc; scenario: ScenarioDef }) {
  const { user } = useMember();
  const mySide = Object.entries(match.seats).find(([, s]) => s?.uid === user.uid)?.[0] ?? null;
  const seat = match.status === 'active' ? mySide : null;
  return match.model === 'views' ? <ViewsMatch matchId={matchId} match={match} scenario={scenario} mySide={mySide} seat={seat} /> : <LegacyMatch matchId={matchId} match={match} scenario={scenario} mySide={mySide} seat={seat} />;
}

function ViewsMatch({ matchId, match, scenario, mySide, seat }: { matchId: string; match: MatchDoc; scenario: ScenarioDef; mySide: string | null; seat: string | null }) {
  const session = useOnlineGame(matchId, scenario, seat, mySide);
  return <OnlineMatchBody matchId={matchId} match={match} scenario={scenario} mySide={mySide} session={session} />;
}

function LegacyMatch({ matchId, match, scenario, mySide, seat }: { matchId: string; match: MatchDoc; scenario: ScenarioDef; mySide: string | null; seat: string | null }) {
  const session = useOnlineGameLegacy(matchId, scenario, match.seed ?? '', seat, match);
  return <OnlineMatchBody matchId={matchId} match={match} scenario={scenario} mySide={mySide} session={session} />;
}

/**
 * Full ASL windows (ASLRB A12.1 footnote 18): either seat asks the server to close the open window once its fixed time is
 * up and the close's grace has passed (the first call plays the answer, the other finds the position moved on); the
 * owner's early answer goes to the server and is held there until then. An answer the server receives after the deadline
 * is refused: the seat is told its time was up.
 */
function useWindowClose(matchId: string, match: MatchDoc, session: OnlineSession, mySide: string | null, now: number) {
  const deadline = match.status === 'active' && match.deadline && match.deadline.seq === session.actionCount && match.deadline.class === 'window' ? match.deadline : null;
  const closeAt = toDate(deadline?.at)?.getTime() ?? null;
  // A window played at once under its owner's standing order is never counted down (it is closed already, or about to be).
  const dueAt = deadline?.atOnce ? null : closeAt;
  const seq = session.actionCount;
  const send = useCallback((s: number, choice: CzChoice) => api('answerWindow', { matchId, seq: s, choice }).then(() => undefined), [matchId]);
  const answers = useWindowAnswer(seq, send, windowErrorCode);
  const asked = useRef<number | null>(null);
  useEffect(() => {
    if (!deadline || !mySide || closeAt === null || now < closeAt + WINDOW_CLOSE_GRACE_MS || asked.current === deadline.seq) return;
    asked.current = deadline.seq;
    void api('closeWindow', { matchId }).catch(() => {
      // The other seat closed it first, or the clocks disagree by a moment: let the next tick try again.
      if (asked.current === deadline.seq) setTimeout(() => (asked.current = null), 1500);
    });
  }, [deadline, mySide, closeAt, now, matchId]);
  return { dueAt, held: answers.held, timeUp: answers.timeUp, answer: answers.answer };
}

const windowErrorCode = (e: unknown) => errorOf(e).code;

function OnlineMatchBody({ matchId, match, scenario, mySide, session }: { matchId: string; match: MatchDoc; scenario: ScenarioDef; mySide: string | null; session: OnlineSession }) {
  const { user } = useMember();
  const navigate = useNavigate();
  const [conceding, setConceding] = useState<'ask' | 'busy' | null>(null);
  const [concedeError, setConcedeError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<'ask' | 'busy' | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  // A window's few seconds tick as finely as its badge on the map does, so the two read alike.
  const now = useNow(match.status === 'active' ? (match.deadline?.class === 'window' ? 250 : 1000) : 60_000, match.status === 'active' && match.deadline?.class === 'window' ? (toDate(match.deadline.at)?.getTime() ?? null) : null);
  const undo = useUndoRequest(matchId, match, session, Object.entries(match.seats).find(([side]) => side !== mySide)?.[1]?.displayName ?? t('match.matchRoute.yourOpponent'));
  const win = useWindowClose(matchId, match, session, mySide, now);
  // What the board shows (it may still be revealing results): the bar follows it, never the latest position ahead of it.
  const [report, setReport] = useState<ShownReport | null>(null);
  const onShown = useCallback((x: ShownReport) => setReport((y) => (y && y.resolving === x.resolving && y.owner === x.owner && y.seq === x.seq ? y : x)), []);
  const shown = boardShown(report, session.state.seq);

  if (session.loadError) return <Gate title={t('match.matchRoute.unavailable')} text={session.loadError} />;
  if (session.replayError && match.recording) return <Gate title={t('match.matchRoute.savedUnavailable')} text={`${session.replayError} ${t('match.matchRoute.preserved')}`} />;
  if (session.replayError) return <OutdatedGate matchId={matchId} text={`${session.replayError} ${t('match.matchRoute.oldRules')}`} canEnd={match.status === 'active' && mySide !== null} />;
  if (!session.ready) return <Splash text={t('match.publicReplay.readingPosition')} />;
  // Ended without the engine reaching a result: a concession.
  if (match.status !== 'active' && !session.state.result) return <WaitingRoom matchId={matchId} match={match} scenario={scenario} />;

  const sideName = (s: string | null | undefined) => (s ? (scenario.sides.find((x) => x.side === s)?.name ?? s) : '');
  const opponent = Object.entries(match.seats).find(([side]) => side !== mySide)?.[1];
  const latest = session.state.result ? undefined : session.engine.currentDecision(session.state);
  // Whose move the bar shows: the board's, while it still reveals results.
  const toMove = shown.resolving ? shown.owner : (latest?.owner ?? null);
  // The clock belongs to the recorded position; while an optimistic order is in flight it is stale, so it is hidden.
  // A window played at once under its owner's standing order is not announced: the bar goes on as while results play.
  const atOnce = !!match.deadline?.atOnce;
  const deadline = match.status === 'active' && match.deadline && match.deadline.seq === session.actionCount && !atOnce ? match.deadline : null;
  const dueAt = toDate(deadline?.at)?.getTime();
  const left = dueAt === undefined ? null : dueAt - now;
  const expired = left !== null && left <= 0;
  const windowOpen = deadline?.class === 'window';
  const status = session.state.result
    ? match.result
      ? match.result.eloDelta ? t('match.matchRoute.scoredElo', { delta: match.result.eloDelta }) : t('match.matchRoute.scored')
      : t('match.matchRoute.scoring')
    : session.sending
      ? t('match.matchRoute.sending')
      : playBar({ resolving: shown.resolving || atOnce, shownOwner: shown.owner, mySide, decision: latest, left, window: windowOpen, seatName: (s) => match.seats[s]?.displayName ?? sideName(s), sideName });
  const officialConcession = reachedOfficialProgress(match.summary, scenario);

  const claim = async (outcome: 'pass' | 'forfeit') => {
    setClaiming('busy');
    setClaimError(null);
    try {
      await api('claimTimeout', { matchId, outcome });
    } catch (e) {
      setClaimError(errorOf(e).message);
    } finally {
      setClaiming(null);
    }
  };

  const concede = async () => {
    setConceding('busy');
    try {
      await api('leaveMatch', { matchId });
      setConceding(null);
    } catch (e) {
      setConcedeError(errorOf(e).message);
      setConceding('ask');
    }
  };

  return (
    <>
      <GameScreen scenario={scenario} players={seatNames(match)} session={mySide && match.status === 'active' ? { ...session, canUndo: undo.canUndo, askUndo: undo.askUndo, czWindow: win, windowDueAt: win.dueAt } : { ...session, windowDueAt: win.dueAt }} onShown={onShown} matchId={matchId} onQuit={() => navigate('/app')} aside={mySide ? <ChatDock variant="rail" channelId={matchId} title={t('match.matchRoute.tableChat')} storageKey="asl.matchChat" /> : undefined} aar={aarCue(matchId, match, match.status === 'complete' && !!match.result)} awards={myAwards(match, user.uid)} settingsExtra={mySide ? undefined : <SsSettings matchId={matchId} match={match} on={false} />} />
      <div className={`online-strip ${toMove && toMove === mySide && !session.sending ? 'mine' : ''}`}>
        {mySide ? (
          <span>
            {tx('match.matchRoute.vsOpponent', { side: <b className={`side-${mySide}`}>{sideName(mySide)}</b>, opponent: opponent ? <Link to={`/app/profile/${opponent.uid}`}>{opponent.displayName}</Link> : '—' })}
          </span>
        ) : (
          <span>{t('match.matchRoute.watching')}</span>
        )}
        <span className={`status ${shown.resolving ? '' : expired ? 'expired' : left !== null && left < 60_000 ? 'urgent' : ''}`}>{status}</span>
        {session.state.result && match.result && (match.visibility ?? 'public') === 'public' && (
          <Link className="btn ghost small" to={aarPath(matchId)}>
            {t('match.waitingRoom.aar')}
          </Link>
        )}
        {expired && deadline && mySide && deadline.side !== mySide && deadline.class === 'interrupt' && (
          <button className="ghost small" disabled={claiming === 'busy'} onClick={() => claim('pass')} title={t('match.matchRoute.passTip')}>
            {t('match.matchRoute.pass')}
          </button>
        )}
        {expired && deadline && mySide && deadline.side !== mySide && !windowOpen && (
          <button className="primary small" disabled={claiming === 'busy'} onClick={() => setClaiming('ask')} title={t('match.matchRoute.claimTip')}>
            {t('match.matchRoute.claim')}
          </button>
        )}
        {mySide && match.status === 'active' && (
          <button className="ghost small" onClick={() => setConceding('ask')}>
            {t('match.matchRoute.concede')}
          </button>
        )}
      </div>
      {(session.sendError || claimError) && <div className="save-warning">{session.sendError ? t('match.matchRoute.refused', { error: session.sendError }) : claimError}</div>}
      {undo.dialogs}
      {claiming === 'ask' && (
        <Modal title={t('match.matchRoute.claimTitle')} kicker={t('match.matchRoute.outOfTime')} onClose={() => setClaiming(null)}>
          <p>{t('match.matchRoute.ranOut', { name: opponent?.displayName ?? sideName(deadline?.side) })} {officialConcession ? t('match.matchRoute.claimScores', { side: sideName(mySide) }) : t('match.matchRoute.claimAbandons')} {t('match.matchRoute.claimWait')}</p>
          <div className="buttons">
            <button className="ghost" onClick={() => setClaiming(null)}>
              {t('match.matchRoute.keepWaiting')}
            </button>
            <button className="primary" onClick={() => claim('forfeit')}>
              {t('match.matchRoute.claim')}
            </button>
          </div>
        </Modal>
      )}
      {conceding && (
        <Modal title={t('match.matchRoute.concedeMatch')} kicker={t('match.matchRoute.surrender')} onClose={conceding === 'ask' ? () => setConceding(null) : undefined}>
          <p>
            {!officialConcession
              ? t('match.matchRoute.concedeAbandons')
              : match.competition === 'friendly'
                ? t('match.matchRoute.concedeFriendly', { side: sideName(Object.keys(match.seats).find((s) => s !== mySide)) })
                : t('match.matchRoute.concedeRanked', { side: sideName(Object.keys(match.seats).find((s) => s !== mySide)) })}
          </p>
          {concedeError && <p className="warn">{concedeError}</p>}
          <div className="buttons">
            <button className="ghost" disabled={conceding === 'busy'} onClick={() => setConceding(null)}>
              {t('match.matchRoute.keepFighting')}
            </button>
            <button className="primary" disabled={conceding === 'busy'} onClick={concede}>
              {t('match.matchRoute.concede')}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
