import { lazy, Suspense, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { CURRENT_USER_QUERY_KEY } from '@/features/auth/api/authApi';
import { RequireAuth } from '@/features/auth/components/RequireAuth';
import { setUnauthorizedHandler } from '@/shared/api/client';
import { AppShell } from './AppShell';

const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const HomePage = lazy(() => import('@/features/home/pages/HomePage'));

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
      queryClient.removeQueries({ queryKey: CURRENT_USER_QUERY_KEY });
      if (location.pathname !== '/login') {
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
            <Route element={<AppShell />}>
              <Route index element={<HomePage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
