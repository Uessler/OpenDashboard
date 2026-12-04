import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation } from 'react-router';
import { normalizeLanguage } from '@/locales/i18n';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { useCurrentUser } from '../api/authApi';
import { savePostLoginRedirect } from '../lib/redirectStorage';

export function RequireAuth() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const { data: user, isPending, isError, error, refetch, isFetching } = useCurrentUser();
  const lastSyncedUserLocaleRef = useRef<string | null>(null);

  const shouldRedirectToLogin =
    !isPending &&
    ((isError && error instanceof ApiError && error.status === 401) ||
      (!isError && !user));

  useEffect(() => {
    if (shouldRedirectToLogin && location.pathname !== '/') {
      savePostLoginRedirect(`${location.pathname}${location.search}`);
    }
  }, [location.pathname, location.search, shouldRedirectToLogin]);

  useEffect(() => {
    if (!user?.locale) {
      return;
    }
    const targetLocale = normalizeLanguage(user.locale);
    const syncKey = `${user.id}:${targetLocale}`;
    if (lastSyncedUserLocaleRef.current === syncKey) {
      return;
    }
    lastSyncedUserLocaleRef.current = syncKey;
    const activeLocale = normalizeLanguage(i18n.resolvedLanguage ?? i18n.language);
    if (activeLocale !== targetLocale) {
      void i18n.changeLanguage(targetLocale);
    }
  }, [i18n, user?.id, user?.locale]);

  if (isPending) {
    return (
      <main className="bg-background flex min-h-screen items-center justify-center px-6">
        <div className="flex flex-col items-center gap-3 text-center" role="status">
          <div
            className="border-border border-t-primary h-5 w-5 animate-spin rounded-full border-2"
            aria-hidden="true"
          />
          <p className="text-muted-foreground text-sm">{t('auth.loadingSession')}</p>
        </div>
      </main>
    );
  }

  if (isError) {
    if (error instanceof ApiError && error.status === 401) {
      if (location.pathname !== '/') {
        savePostLoginRedirect(`${location.pathname}${location.search}`);
      }
      return <Navigate to="/login" replace state={{ from: location }} />;
    }

    const translated = translateApiError(error, t);
    return (
      <main className="bg-background flex min-h-screen items-center justify-center px-6">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 p-6 text-center" role="alert">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-base font-semibold">
                {t('auth.sessionErrorTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {translated.message}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
