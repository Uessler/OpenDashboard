import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';
import {
  clearPostLoginRedirect,
  peekPostLoginRedirect,
} from '@/features/auth/lib/redirectStorage';
import { translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { useTeams } from '../api/teamsApi';
import { getLastTeamId, setLastTeamId } from '../lib/lastTeamStorage';

export function RootRedirectPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [postLoginTarget] = useState(() => peekPostLoginRedirect());
  const { data: teams, isPending, isError, error, refetch, isFetching } = useTeams();

  useEffect(() => {
    if (!postLoginTarget) {
      return;
    }
    clearPostLoginRedirect();
    void navigate(postLoginTarget, { replace: true });
  }, [navigate, postLoginTarget]);

  const resolvedTeam =
    !postLoginTarget && teams && teams.length > 0
      ? (teams.find((team) => team.id === getLastTeamId()) ?? teams[0])
      : null;

  useEffect(() => {
    if (resolvedTeam) {
      setLastTeamId(resolvedTeam.id);
    }
  }, [resolvedTeam]);

  if (postLoginTarget) {
    return null;
  }

  if (isPending) {
    return (
      <div className="flex min-h-[16rem] items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className="border-border border-t-primary h-5 w-5 animate-spin rounded-full border-2"
            aria-hidden="true"
          />
          <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
        </div>
      </div>
    );
  }

  if (isError) {
    const translated = translateApiError(error, t);
    return (
      <div className="flex min-h-[16rem] items-center justify-center">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 p-6 text-center" role="alert">
            <p className="text-muted-foreground text-sm">{translated.message}</p>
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

  if (!resolvedTeam) {
    return <Navigate to="/teams/new" replace />;
  }

  return <Navigate to={`/teams/${resolvedTeam.id}`} replace />;
}

export default RootRedirectPage;
