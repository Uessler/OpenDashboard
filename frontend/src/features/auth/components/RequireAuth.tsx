import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { useCurrentUser } from '../api/authApi';

export function RequireAuth() {
  const { t } = useTranslation();
  const location = useLocation();
  const { data: user, isPending, isError, error, refetch, isFetching } = useCurrentUser();

  if (isPending) {
    return (
      <div className="bg-background flex min-h-screen items-center justify-center px-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className="border-border border-t-primary h-5 w-5 animate-spin rounded-full border-2"
            aria-hidden="true"
          />
          <p className="text-muted-foreground text-sm">{t('auth.loadingSession')}</p>
        </div>
      </div>
    );
  }

  if (isError) {
    if (error instanceof ApiError && error.status === 401) {
      return <Navigate to="/login" replace state={{ from: location }} />;
    }

    const translated = translateApiError(error, t);
    return (
      <div className="bg-background flex min-h-screen items-center justify-center px-6">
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
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
