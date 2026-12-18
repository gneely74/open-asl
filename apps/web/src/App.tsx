import { lazy, Suspense, useEffect } from 'react';
import { lobbyRoutes, siteRoutes } from './deployment';
import { Navigate, Outlet, Route, Routes } from 'react-router';
import { RequireMember, Splash } from './auth/RequireMember';
import { playSfx } from './audio/engine';
import { InviteListener } from './invites/InviteListener';
import { MatchRoute } from './match/MatchRoute';
import { Landing } from './pages/landing/Landing';
import { Login } from './pages/Login';
import { NotInvited } from './pages/NotInvited';
import { RulesetGate } from './lobby-v2/RulesetGate';
import { LobbyShell } from './lobby-v2/LobbyShell';
import { LobbyHome } from './lobby-v2/LobbyHome';
import { GamesHub } from './lobby-v2/GamesHub';
import { ChatPage } from './lobby-v2/ChatPage';
import { MemberPresence } from './lobby-v2/Presence';
import { AdminAnnouncements } from './lobby-v2/AdminAnnouncements';
import { PublicReplay } from './match/PublicReplay';
import { ProfileRedirect } from './profile/ProfileRedirect';
import { SsBoardRoute } from './superSpectator/SsBoard';
import { SsControlsWindow } from './superSpectator/SsControlsWindow';
import { t } from './i18n';

const ScenarioExplorer = lazy(() => import('./lobby-v2/ScenarioExplorer').then((m) => ({ default: m.ScenarioExplorer })));
const PublicProfilePage = lazy(() => import('./profile/PublicProfilePage').then((m) => ({ default: m.PublicProfilePage })));
const DecorationsPage = lazy(() => import('./profile/decorations/DecorationsPage').then((m) => ({ default: m.DecorationsPage })));
const AarPage = lazy(() => import('./aar/AarPage').then((m) => ({ default: m.AarPage })));
const ChartsWindow = lazy(() => import('./panels/Charts').then((m) => ({ default: m.ChartsWindow })));

export function App() {
  useEffect(() => {
    // Every ordinary button clicks; the wheels and the board make their own sounds.
    const click = (e: MouseEvent) => {
      const b = (e.target as HTMLElement | null)?.closest?.('button');
      if (b && !b.disabled && !b.closest('.aw') && !b.closest('.stack-peek')) playSfx('ui.tick');
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, []);

  return (
    <>
      {/* One presence node per tab for a signed-in member, on every page (see MemberPresence). */}
      <MemberPresence />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/not-invited" element={<NotInvited />} />
        <Route path="/profile/:nickname" element={<Suspense fallback={<Splash text={t('app.app.readingServiceRecord')} />}><PublicProfilePage /></Suspense>} />
        <Route path="/profile/:nickname/decorations" element={<Suspense fallback={<Splash text={t('app.app.readingServiceRecord')} />}><DecorationsPage /></Suspense>} />
        <Route path="/profile/:nickname/decorations/:id" element={<Suspense fallback={<Splash text={t('app.app.readingServiceRecord')} />}><DecorationsPage /></Suspense>} />
        <Route path="/match/:id/replay" element={<PublicReplay />} />
        <Route path="/aar/:matchId" element={<Suspense fallback={<Splash text={t('app.app.readingReport')} />}><AarPage /></Suspense>} />
        {/* The charts popped out of a game into a window of their own. */}
        {siteRoutes()}
        <Route path="/charts" element={<Suspense fallback={<Splash text={t('app.app.openingCharts')} />}><ChartsWindow /></Suspense>} />
        <Route
          path="/app"
          element={
            <RequireMember>
              <MemberArea />
            </RequireMember>
          }
        >
          <Route index element={<RulesetGate />} />
          <Route path=":ruleset" element={<LobbyShell />}>
            <Route index element={<Navigate to="home" replace />} />
            <Route path="home" element={<LobbyHome />} />
            <Route path="scenarios" element={<Suspense fallback={<Splash text={t('app.app.unfoldingAtlas')} />}><ScenarioExplorer /></Suspense>} />
            <Route path="games" element={<GamesHub />} />
            <Route path="players" element={<Navigate to="../home" replace />} />
            <Route path="chat" element={<ChatPage />} />
            {lobbyRoutes()}
            <Route path="admin/announcements" element={<AdminAnnouncements />} />
          </Route>
          <Route path="profile/:uid" element={<ProfileRedirect />} />
          <Route path="match/:id" element={<MatchRoute />} />
          <Route path="match/:id/ss" element={<SsBoardRoute />} />
          <Route path="match/:id/ss/controls" element={<SsControlsWindow />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

/** Everything behind the gate shares the invite popup, whatever page is open. */
function MemberArea() {
  return (
    <>
      <InviteListener />
      <Outlet />
    </>
  );
}
