import { lazy, Suspense, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { CURRENT_USER_QUERY_KEY } from '@/features/auth/api/authApi';
import { RequireAuth } from '@/features/auth/components/RequireAuth';
import { savePostLoginRedirect } from '@/features/auth/lib/redirectStorage';
import { setUnauthorizedHandler } from '@/shared/api/client';
import { AppShell } from './AppShell';

const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const RootRedirectPage = lazy(() => import('@/features/teams/pages/RootRedirectPage'));
const CreateTeamPage = lazy(() => import('@/features/teams/pages/CreateTeamPage'));
const TeamOverviewPage = lazy(() => import('@/features/teams/pages/TeamOverviewPage'));
const TeamMembersPage = lazy(() => import('@/features/teams/pages/TeamMembersPage'));
const InvitePage = lazy(() => import('@/features/teams/pages/InvitePage'));
const BoardPage = lazy(() => import('@/features/boards/pages/BoardPage'));
const BoardSettingsPage = lazy(() => import('@/features/boards/pages/BoardSettingsPage'));
const TaskPage = lazy(() => import('@/features/tasks/pages/TaskPage'));
const ReportsPage = lazy(() => import('@/features/reports/pages/ReportsPage'));
const AccessTokensPage = lazy(
  () => import('@/features/access-tokens/pages/AccessTokensPage'),
);
const NotFoundPage = lazy(() => import('./NotFoundPage'));

function RouteFallback() {
  return (
    <div className="flex min-h-[12rem] items-center justify-center">
      <div
        className="border-border border-t-primary h-5 w-5 animate-spin rounded-full border-2"
        aria-hidden="true"
      />
    </div>
  );
}

function UnauthorizedBridge() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  useEffect(() => {
    return setUnauthorizedHandler(() => {
      if (location.pathname !== '/login') {
        queryClient.removeQueries({ queryKey: CURRENT_USER_QUERY_KEY });
        if (location.pathname !== '/') {
          savePostLoginRedirect(`${location.pathname}${location.search}`);
        }
        void navigate('/login', { replace: true, state: { from: location } });
      }
    });
  }, [location, navigate, queryClient]);

  return <Outlet />;
}

interface AppRoutesProps {
  showDevLogin?: boolean;
}

export function AppRoutes({ showDevLogin }: AppRoutesProps) {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route element={<UnauthorizedBridge />}>
          <Route path="/login" element={<LoginPage showDevLogin={showDevLogin} />} />
          <Route element={<RequireAuth />}>
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route element={<AppShell />}>
              <Route index element={<RootRedirectPage />} />
              <Route path="/teams/new" element={<CreateTeamPage />} />
              <Route path="/teams/:teamId" element={<TeamOverviewPage />} />
              <Route path="/teams/:teamId/members" element={<TeamMembersPage />} />
              <Route path="/teams/:teamId/reports" element={<ReportsPage />} />
              <Route path="/teams/:teamId/boards/:boardId" element={<BoardPage />} />
              <Route
                path="/teams/:teamId/boards/:boardId/tasks/:taskId"
                element={<TaskPage />}
              />
              <Route
                path="/teams/:teamId/boards/:boardId/settings"
                element={<BoardSettingsPage />}
              />
              <Route path="/settings/access-tokens" element={<AccessTokensPage />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
