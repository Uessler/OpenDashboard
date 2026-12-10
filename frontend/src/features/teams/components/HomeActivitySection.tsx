import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { getTaskPagePath } from '@/features/tasks/lib/taskRoutes';
import { formatRelativeTime } from '@/shared/lib/formatRelativeTime';
import { getInitials } from '@/shared/lib/initials';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import type { HomeActivity } from '../api/teamsApi';
import { coalesceHomeActivity, formatHomeActivityAction } from '../lib/teamHome';

const INITIAL_ACTIVITY_LIMIT = 10;
const MAX_ACTIVITY_LIMIT = 30;

interface HomeActivitySectionProps {
  teamId: string;
  activity: HomeActivity[];
  currentUserId?: string;
}

export function HomeActivitySection({
  teamId,
  activity,
  currentUserId,
}: HomeActivitySectionProps) {
  const { t, i18n } = useTranslation();
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_ACTIVITY_LIMIT);

  const coalesced = useMemo(
    () => coalesceHomeActivity(activity).slice(0, MAX_ACTIVITY_LIMIT),
    [activity],
  );
  const visibleItems = coalesced.slice(0, visibleLimit);
  const hasMore = coalesced.length > visibleLimit;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('teams.home.activity.title')}</CardTitle>
      </CardHeader>

      <CardContent className="space-y-3">
        {visibleItems.length === 0 ? (
          <p className="text-muted-foreground py-2 text-xs">
            {t('teams.home.activity.empty')}
          </p>
        ) : (
          <ul className="divide-border/60 divide-y">
            {visibleItems.map((item) => {
              const phrase = formatHomeActivityAction(
                item,
                currentUserId,
                t,
                i18n.language,
              );

              return (
                <li
                  key={item.id}
                  className="flex min-w-0 items-start gap-2.5 py-2.5 first:pt-0.5 last:pb-0.5"
                >
                  <Avatar className="mt-0.5 h-6 w-6 shrink-0">
                    {item.actor.avatarUrl ? (
                      <AvatarImage
                        src={item.actor.avatarUrl}
                        alt={t('auth.menu.avatarAlt', { name: item.actor.name })}
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                    <AvatarFallback className="text-[10px]">
                      {getInitials(item.actor.name)}
                    </AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <Link
                      to={getTaskPagePath(teamId, item.boardId, item.taskId)}
                      className="text-foreground hover:text-primary focus-visible:ring-ring inline rounded-xs text-xs leading-relaxed font-medium [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
                        #{item.taskNumber}
                      </span>{' '}
                      <span>{item.taskTitle}</span>
                    </Link>
                    <p className="text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
                      <span>{phrase}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {formatRelativeTime(item.at, i18n.language)}
                      </span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {hasMore && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground h-9 w-full text-xs"
            onClick={() => setVisibleLimit(MAX_ACTIVITY_LIMIT)}
          >
            {t('teams.home.showMore')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
