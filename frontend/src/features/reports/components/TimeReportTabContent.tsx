import { useMemo } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { BoardSummary } from '@/features/boards/api/boardsApi';
import { formatLocalDate } from '@/features/boards/lib/dueDate';
import { getTaskPagePath } from '@/features/tasks/lib/taskRoutes';
import { formatDuration } from '@/shared/lib/duration';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/table';
import type { TimeReport, TimeReportByTask } from '../api/reportsApi';

export type TaskSortField = 'minutes' | 'task' | 'person';
export type SortDirection = 'asc' | 'desc';

const TASK_SORT_COLUMNS = [
  { field: 'minutes', labelKey: 'reports.time.columns.time' },
  { field: 'task', labelKey: 'reports.time.columns.task' },
  { field: 'person', labelKey: 'reports.time.columns.person' },
] as const satisfies readonly { field: TaskSortField; labelKey: string }[];

interface TimeReportTabContentProps {
  teamId: string;
  report: TimeReport;
  sortedTasks: TimeReportByTask[];
  visibleLimit: number;
  boards: BoardSummary[];
  selectedUserId?: string;
  selectedBoardId?: string;
  canClickUsers: boolean;
  isRefreshing: boolean;
  sortField: TaskSortField;
  sortDir: SortDirection;
  onSort: (field: TaskSortField) => void;
  onSelectUser: (userId: string | null) => void;
  onShowMore: () => void;
}

export function TimeReportTabContent({
  teamId,
  report,
  sortedTasks,
  visibleLimit,
  boards,
  selectedUserId,
  selectedBoardId,
  canClickUsers,
  isRefreshing,
  sortField,
  sortDir,
  onSort,
  onSelectUser,
  onShowMore,
}: TimeReportTabContentProps) {
  const { t, i18n } = useTranslation();

  const visibleTasks = sortedTasks.slice(0, visibleLimit);
  const hasMoreTasks = sortedTasks.length > visibleLimit;

  const uniqueTaskCount = useMemo(() => {
    return new Set(report.byTask.map((row) => row.taskId)).size;
  }, [report.byTask]);

  const maxUserMinutes = useMemo(() => {
    let max = 0;
    for (const item of report.byUser) {
      if (item.minutes > max) {
        max = item.minutes;
      }
    }
    return max;
  }, [report.byUser]);

  const showSelectedCard =
    report.scope === 'SELF' ||
    (report.scope === 'TEAM' && report.selectedMinutes !== report.teamMinutes);

  const targetBoardId = selectedBoardId ?? boards[0]?.id;
  const hasEntityFilters = Boolean(selectedUserId || selectedBoardId);

  return (
    <div className={cn('space-y-6 transition-opacity', isRefreshing && 'opacity-70')}>
      {report.scope === 'SELF' && (
        <div className="border-border bg-muted/40 text-muted-foreground flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs leading-relaxed">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{t('reports.time.memberScopeNotice')}</p>
        </div>
      )}

      {/* Summary cards */}
      <div
        className={cn(
          'grid gap-4',
          showSelectedCard ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
        )}
      >
        <Card>
          <CardContent className="p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {report.scope === 'SELF'
                ? t('reports.time.cards.teamSelfScope')
                : t('reports.time.cards.teamTotal')}
            </p>
            <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
              {formatDuration(report.teamMinutes)}
            </p>
          </CardContent>
        </Card>

        {showSelectedCard && (
          <Card>
            <CardContent className="p-4">
              <p className="text-muted-foreground text-xs font-medium">
                {report.scope === 'SELF'
                  ? t('reports.time.cards.you')
                  : t('reports.time.cards.selectedTotal')}
              </p>
              <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
                {formatDuration(report.selectedMinutes)}
              </p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {t('reports.time.cards.tasksWithTime')}
            </p>
            <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
              {uniqueTaskCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {report.byUser.length === 0 && report.byTask.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <div className="max-w-md space-y-1.5">
              <p className="text-foreground text-sm font-medium">
                {t('reports.time.emptyTitle')}
              </p>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t('reports.time.emptyHowTo')}
                {hasEntityFilters ? ` ${t('reports.time.emptyAdjustFilters')}` : ''}
              </p>
            </div>
            {targetBoardId && (
              <Button asChild variant="outline" size="sm" className="h-10 sm:h-9">
                <Link to={`/teams/${teamId}/boards/${targetBoardId}`}>
                  {t('reports.openBoard')}
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* By person */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {t('reports.time.byPersonTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <ul className="space-y-2">
                {report.byUser.map((entry) => {
                  const widthPercent =
                    maxUserMinutes > 0
                      ? Math.max(2, Math.round((entry.minutes / maxUserMinutes) * 100))
                      : 0;
                  const isSelected = selectedUserId === entry.user.id;
                  const rowInner = (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar className="h-6 w-6 shrink-0">
                            {entry.user.avatarUrl ? (
                              <AvatarImage
                                src={entry.user.avatarUrl}
                                alt={t('auth.menu.avatarAlt', {
                                  name: entry.user.name,
                                })}
                                referrerPolicy="no-referrer"
                              />
                            ) : null}
                            <AvatarFallback className="text-[10px]">
                              {getInitials(entry.user.name)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-foreground truncate text-sm font-medium">
                            {entry.user.name}
                          </span>
                          {!entry.active && (
                            <Badge
                              variant="secondary"
                              className="text-[10px] font-normal"
                            >
                              {t('reports.time.formerMemberTag')}
                            </Badge>
                          )}
                        </div>
                        <div className="flex shrink-0 items-baseline gap-2.5 text-xs">
                          <span className="text-muted-foreground tabular-nums">
                            {t('reports.time.taskCount', {
                              count: entry.taskCount,
                            })}
                          </span>
                          <span className="text-foreground font-semibold tabular-nums">
                            {formatDuration(entry.minutes)}
                          </span>
                        </div>
                      </div>
                      <div
                        aria-hidden="true"
                        className="bg-muted h-2 w-full overflow-hidden rounded-full"
                      >
                        <div
                          style={{ width: `${widthPercent}%` }}
                          className="bg-primary h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none"
                        />
                      </div>
                    </div>
                  );

                  return (
                    <li key={entry.user.id}>
                      {canClickUsers ? (
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onSelectUser(isSelected ? null : entry.user.id)}
                          className={cn(
                            'focus-visible:ring-ring block w-full cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
                            isSelected
                              ? 'border-primary/50 bg-accent/40'
                              : 'hover:bg-muted/50 border-transparent',
                          )}
                        >
                          {rowInner}
                        </button>
                      ) : (
                        <div className="rounded-lg px-3 py-2.5">{rowInner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          {/* By task */}
          <Card>
            <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">{t('reports.time.byTaskTitle')}</CardTitle>

              <div
                role="group"
                aria-label={t('reports.time.sortGroupLabel')}
                className="flex flex-wrap items-center gap-1.5"
              >
                {TASK_SORT_COLUMNS.map((option) => {
                  const isActive = sortField === option.field;
                  const Icon = !isActive
                    ? ArrowUpDown
                    : sortDir === 'asc'
                      ? ArrowUp
                      : ArrowDown;
                  return (
                    <Button
                      key={option.field}
                      type="button"
                      variant={isActive ? 'secondary' : 'ghost'}
                      size="sm"
                      className="h-9 gap-1 px-2.5 text-xs sm:h-8"
                      aria-pressed={isActive}
                      onClick={() => onSort(option.field)}
                    >
                      <span>{t(option.labelKey)}</span>
                      <Icon className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  );
                })}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>{t('reports.time.columns.task')}</TableHead>
                      <TableHead>{t('reports.time.columns.board')}</TableHead>
                      <TableHead>{t('reports.time.columns.person')}</TableHead>
                      <TableHead>{t('reports.time.columns.lastWorkedOn')}</TableHead>
                      <TableHead className="text-right">
                        {t('reports.time.columns.time')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleTasks.map((row) => (
                      <TableRow key={`${row.taskId}:${row.user.id}`}>
                        <TableCell className="max-w-md min-w-0">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                            <Link
                              to={getTaskPagePath(teamId, row.boardId, row.taskId)}
                              className="text-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full min-w-0 items-baseline gap-1.5 rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                            >
                              <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
                                #{row.taskNumber}
                              </span>
                              <span className="min-w-0 [overflow-wrap:anywhere]">
                                {row.taskTitle}
                              </span>
                            </Link>
                            {row.parentNumber !== null && (
                              <span
                                className="text-muted-foreground shrink-0 font-mono text-[11px] tabular-nums"
                                title={t('tasks.counters.subtaskOf', {
                                  number: row.parentNumber,
                                })}
                              >
                                <span aria-hidden="true">
                                  {t('tasks.counters.subtaskBadge', {
                                    number: row.parentNumber,
                                  })}
                                </span>
                                <span className="sr-only">
                                  {t('tasks.counters.subtaskOf', {
                                    number: row.parentNumber,
                                  })}
                                </span>
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {row.boardName}
                        </TableCell>
                        <TableCell className="text-foreground text-xs">
                          {row.user.name}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs tabular-nums">
                          {formatLocalDate(row.lastWorkedOn, i18n.language)}
                        </TableCell>
                        <TableCell className="text-foreground text-right text-xs font-semibold tabular-nums">
                          {formatDuration(row.minutes)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={4} className="font-semibold">
                        {t('reports.time.totalRowLabel')}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatDuration(report.selectedMinutes)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>

              {/* Mobile cards */}
              <div className="space-y-2.5 md:hidden">
                <ul className="space-y-2.5">
                  {visibleTasks.map((row) => (
                    <li
                      key={`${row.taskId}:${row.user.id}`}
                      className="border-border min-w-0 rounded-lg border p-3"
                    >
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <Link
                            to={getTaskPagePath(teamId, row.boardId, row.taskId)}
                            className="text-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full min-w-0 items-baseline gap-x-1.5 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                          >
                            <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
                              #{row.taskNumber}
                            </span>
                            <span className="min-w-0 [overflow-wrap:anywhere]">
                              {row.taskTitle}
                            </span>
                          </Link>
                          {row.parentNumber !== null && (
                            <span
                              className="text-muted-foreground block font-mono text-[11px] tabular-nums"
                              title={t('tasks.counters.subtaskOf', {
                                number: row.parentNumber,
                              })}
                            >
                              <span aria-hidden="true">
                                {t('tasks.counters.subtaskBadge', {
                                  number: row.parentNumber,
                                })}
                              </span>
                              <span className="sr-only">
                                {t('tasks.counters.subtaskOf', {
                                  number: row.parentNumber,
                                })}
                              </span>
                            </span>
                          )}
                        </div>
                        <span className="text-foreground shrink-0 text-sm font-semibold tabular-nums">
                          {formatDuration(row.minutes)}
                        </span>
                      </div>
                      <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span>{row.boardName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{row.user.name}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatLocalDate(row.lastWorkedOn, i18n.language)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="border-border bg-muted/40 flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm font-semibold">
                  <span>{t('reports.time.totalRowLabel')}</span>
                  <span className="tabular-nums">
                    {formatDuration(report.selectedMinutes)}
                  </span>
                </div>
              </div>

              {hasMoreTasks && (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10 sm:h-9"
                    onClick={onShowMore}
                  >
                    {t('reports.time.showMore')}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
