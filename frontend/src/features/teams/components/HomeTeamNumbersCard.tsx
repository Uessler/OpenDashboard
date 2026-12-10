import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { getTodayIsoLocalDate } from '@/features/boards/lib/dueDate';
import { getBrowserTimeZone, useProgressReport } from '@/features/reports/api/reportsApi';
import { resolvePresetRange } from '@/features/reports/lib/reportPeriods';
import { translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';

interface HomeTeamNumbersCardProps {
  teamId: string;
}

export function HomeTeamNumbersCard({ teamId }: HomeTeamNumbersCardProps) {
  const { t } = useTranslation();

  const [progressParams] = useState(() => {
    const now = new Date();
    return {
      from: resolvePresetRange('this_week', now).from,
      to: getTodayIsoLocalDate(now),
      tz: getBrowserTimeZone(),
    };
  });

  const progressQuery = useProgressReport(teamId, progressParams);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('teams.home.teamNumbers.title')}</CardTitle>
      </CardHeader>

      <CardContent>
        {progressQuery.isPending ? (
          <div className="grid grid-cols-3 gap-2">
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
          </div>
        ) : progressQuery.isError || !progressQuery.data ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg py-1 text-xs"
          >
            <p className="text-muted-foreground">
              {translateApiError(progressQuery.error, t).message}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => void progressQuery.refetch()}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Link
              to={`/teams/${teamId}/reports`}
              className="border-border hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-ring flex min-w-0 flex-col justify-between rounded-lg border p-3 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <span className="text-foreground text-xl font-semibold tabular-nums">
                {progressQuery.data.deliveries.openNow}
              </span>
              <span className="text-muted-foreground mt-1 text-xs leading-snug">
                {t('teams.home.teamNumbers.openNow')}
              </span>
            </Link>

            <Link
              to={`/teams/${teamId}/reports`}
              className="border-border hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-ring flex min-w-0 flex-col justify-between rounded-lg border p-3 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <span className="text-foreground text-xl font-semibold tabular-nums">
                {progressQuery.data.attention.taskCount}
              </span>
              <span className="text-muted-foreground mt-1 text-xs leading-snug">
                {t('teams.home.teamNumbers.needsAttention')}
              </span>
            </Link>

            <Link
              to={`/teams/${teamId}/reports?period=this_week`}
              className="border-border hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-ring flex min-w-0 flex-col justify-between rounded-lg border p-3 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <span className="text-foreground text-xl font-semibold tabular-nums">
                {progressQuery.data.deliveries.delivered}
              </span>
              <span className="text-muted-foreground mt-1 text-xs leading-snug">
                {t('teams.home.teamNumbers.deliveredWeek')}
              </span>
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
