import { useState } from 'react';
import { AlertTriangle, Clock, Info, UserX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { BoardSummary } from '@/features/boards/api/boardsApi';
import { getTaskPagePath } from '@/features/tasks/lib/taskRoutes';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/table';
import type { AttentionTask, ProgressReport } from '../api/reportsApi';
import {
  formatCycleDuration,
  getOverdueDays,
  getStaleDaysSince,
} from '../lib/progressReport';
import { ProgressDeliveriesChart } from './ProgressDeliveriesChart';

const INITIAL_ATTENTION_LIMIT = 5;
const MAX_ATTENTION_RETURNED = 100;

interface ProgressTabContentProps {
  teamId: string;
  report: ProgressReport;
  boards: BoardSummary[];
  boardsLoaded?: boolean;
  selectedBoardId?: string;
  selectedUserId?: string;
  canClickUsers: boolean;
  isRefreshing: boolean;
  onSelectUser: (userId: string | null) => void;
}

type AttentionGroupKey = 'stale' | 'overdue' | 'unassigned';

function AttentionGroup({
  teamId,
  groupKey,
  title,
  hint,
  count,
  tasks,
  icon,
}: {
  teamId: string;
  groupKey: AttentionGroupKey;
  title: string;
  hint?: string;
  count: number;
  tasks: AttentionTask[];
  icon: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const visibleTasks = expanded ? tasks : tasks.slice(0, INITIAL_ATTENTION_LIMIT);

  return (
    <div className="border-border space-y-2.5 rounded-lg border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <div className="min-w-0">
            <h3 className="text-foreground text-sm font-semibold">{title}</h3>
            {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
          </div>
        </div>
        <Badge variant="secondary" className="tabular-nums">
          {count}
        </Badge>
      </div>

      {count === 0 || tasks.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          {t('reports.progress.attention.none')}
        </p>
      ) : (
        <div className="space-y-2">
          <ul className="divide-border/60 divide-y">
            {visibleTasks.map((task) => {
              const reason =
                groupKey === 'stale'
                  ? t('reports.progress.attention.staleReason', {
                      count: getStaleDaysSince(task.lastActivityAt),
                    })
                  : groupKey === 'overdue' && task.dueDate
                    ? t('reports.progress.attention.overdueReason', {
                        count: getOverdueDays(task.dueDate),
                      })
                    : null;

              return (
                <li
                  key={task.taskId}
                  className="flex min-w-0 flex-col gap-1 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <Link
                        to={getTaskPagePath(teamId, task.boardId, task.taskId)}
                        className="text-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full min-w-0 items-baseline gap-1.5 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                      >
                        <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
                          #{task.taskNumber}
                        </span>
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {task.taskTitle}
                        </span>
                      </Link>
                      {task.parentNumber !== null && (
                        <span
                          className="text-muted-foreground shrink-0 font-mono text-[11px] tabular-nums"
                          title={t('tasks.counters.subtaskOf', {
                            number: task.parentNumber,
                          })}
                        >
                          <span aria-hidden="true">
                            {t('tasks.counters.subtaskBadge', {
                              number: task.parentNumber,
                            })}
                          </span>
                          <span className="sr-only">
                            {t('tasks.counters.subtaskOf', {
                              number: task.parentNumber,
                            })}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs [overflow-wrap:anywhere]">
                      <span>{task.boardName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.statusName}</span>
                      {task.assignee && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{task.assignee.name}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {reason && (
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 self-start rounded-md px-2 py-0.5 text-xs font-medium sm:self-center',
                        groupKey === 'overdue'
                          ? 'bg-red-50 text-red-800'
                          : 'bg-amber-50 text-amber-900',
                      )}
                    >
                      {groupKey === 'overdue' ? (
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span>{reason}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          {!expanded && tasks.length > INITIAL_ATTENTION_LIMIT && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground h-9 w-full text-xs"
              onClick={() => setExpanded(true)}
            >
              {t('reports.progress.attention.showAll', { count })}
            </Button>
          )}

          {expanded && count > MAX_ATTENTION_RETURNED && (
            <p className="text-muted-foreground text-xs">
              {t('reports.progress.attention.cappedAt100', { count })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ProgressTabContent({
  teamId,
  report,
  boards,
  boardsLoaded = true,
  selectedBoardId,
  selectedUserId,
  canClickUsers,
  isRefreshing,
  onSelectUser,
}: ProgressTabContentProps) {
  const { t, i18n } = useTranslation();

  const targetBoardId = selectedBoardId ?? boards[0]?.id;
  const hasOpenOrAttention =
    report.deliveries.openNow > 0 ||
    report.attention.taskCount > 0 ||
    report.workload.some((row) => row.notStarted > 0 || row.inProgress > 0);
  const hasPeriodActivity =
    report.deliveries.created > 0 ||
    report.deliveries.delivered > 0 ||
    report.deliveries.reopened > 0 ||
    report.cycle.measuredCount > 0 ||
    report.cycle.statuses.length > 0 ||
    report.workload.some((row) => row.delivered > 0);

  if (!hasOpenOrAttention && !hasPeriodActivity) {
    const anyBoardHasTasks = boards.some((board) => board.taskCount > 0);
    const showTeamHasNoTasksYet =
      !selectedUserId && !selectedBoardId && boardsLoaded && !anyBoardHasTasks;

    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <div className="max-w-md space-y-1.5">
            <p className="text-foreground text-sm font-medium">
              {showTeamHasNoTasksYet
                ? t('reports.progress.emptyTitle')
                : t('reports.progress.emptyPeriodTitle')}
            </p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {showTeamHasNoTasksYet
                ? t('reports.progress.emptyDescription')
                : t('reports.progress.emptyPeriodDescription')}
            </p>
          </div>
          {showTeamHasNoTasksYet && targetBoardId && (
            <Button asChild variant="outline" size="sm" className="h-10 sm:h-9">
              <Link to={`/teams/${teamId}/boards/${targetBoardId}`}>
                {t('reports.openBoard')}
              </Link>
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  const singleBoardSelected = Boolean(selectedBoardId) || boards.length === 1;
  const maxStatusMedianHours = report.cycle.statuses.reduce(
    (max, item) => (item.medianHours > max ? item.medianHours : max),
    0,
  );

  return (
    <div className={cn('space-y-6 transition-opacity', isRefreshing && 'opacity-70')}>
      {/* Four KPI summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {t('reports.progress.cards.delivered')}
            </p>
            <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
              {report.deliveries.delivered}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {t('reports.progress.cards.created')}
            </p>
            <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
              {report.deliveries.created}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {t('reports.progress.cards.openNow')}
            </p>
            <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
              {report.deliveries.openNow}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {t('reports.progress.cards.needsAttention')}
            </p>
            <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
              {report.attention.taskCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Needs attention */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <CardTitle className="text-base">
              {t('reports.progress.attention.title')}
            </CardTitle>
            <CardDescription className="text-xs">
              {t('reports.progress.attention.snapshotHint')}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <AttentionGroup
            teamId={teamId}
            groupKey="stale"
            title={t('reports.progress.attention.staleTitle')}
            hint={t('reports.progress.attention.staleHint', {
              days: report.attention.staleDays,
            })}
            count={report.attention.stale.count}
            tasks={report.attention.stale.tasks}
            icon={
              <Clock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            }
          />

          <AttentionGroup
            teamId={teamId}
            groupKey="overdue"
            title={t('reports.progress.attention.overdueTitle')}
            count={report.attention.overdue.count}
            tasks={report.attention.overdue.tasks}
            icon={
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-red-700"
                aria-hidden="true"
              />
            }
          />

          {!selectedUserId && (
            <AttentionGroup
              teamId={teamId}
              groupKey="unassigned"
              title={t('reports.progress.attention.unassignedTitle')}
              count={report.attention.unassigned.count}
              tasks={report.attention.unassigned.tasks}
              icon={
                <UserX
                  className="text-muted-foreground h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Deliveries per week / month */}
      <ProgressDeliveriesChart deliveries={report.deliveries} />

      {/* Cycle time / where tasks get stuck */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t('reports.progress.cycle.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {report.cycle.measuredCount === 0 ||
          report.cycle.medianHours === null ||
          report.cycle.p85Hours === null ? (
            <p className="text-muted-foreground text-sm">
              {t('reports.progress.cycle.notEnoughData')}
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="border-border rounded-lg border p-3.5">
                  <p className="text-muted-foreground text-xs">
                    {t('reports.progress.cycle.medianLabel')}
                  </p>
                  <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
                    {formatCycleDuration(report.cycle.medianHours, t, i18n.language)}
                  </p>
                </div>
                <div className="border-border rounded-lg border p-3.5">
                  <p className="text-muted-foreground text-xs">
                    {t('reports.progress.cycle.p85Label')}
                  </p>
                  <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
                    {formatCycleDuration(report.cycle.p85Hours, t, i18n.language)}
                  </p>
                </div>
              </div>

              <p className="text-muted-foreground text-xs">
                {t('reports.progress.cycle.basedOn', {
                  count: report.cycle.measuredCount,
                })}
              </p>

              {report.cycle.measuredCount < 5 && (
                <div className="border-border bg-muted/40 text-muted-foreground flex items-start gap-2 rounded-lg border px-3 py-2 text-xs">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('reports.progress.cycle.lowSampleWarning')}</span>
                </div>
              )}
            </div>
          )}

          {/* Median time per column */}
          <div className="border-border space-y-3 border-t pt-4">
            <h3 className="text-foreground text-sm font-medium">
              {t('reports.progress.cycle.byColumnTitle')}
            </h3>

            {!singleBoardSelected ? (
              <p className="text-muted-foreground text-xs">
                {t('reports.progress.cycle.selectBoardHint')}
              </p>
            ) : report.cycle.statuses.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                {t('reports.progress.cycle.noColumnData')}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {report.cycle.statuses.map((statusMetric) => {
                  const widthPercent =
                    maxStatusMedianHours > 0
                      ? Math.max(
                          3,
                          Math.round(
                            (statusMetric.medianHours / maxStatusMedianHours) * 100,
                          ),
                        )
                      : 0;
                  return (
                    <li key={statusMetric.statusId} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-foreground truncate font-medium">
                          {statusMetric.statusName}
                        </span>
                        <span className="text-muted-foreground shrink-0 tabular-nums">
                          {t('reports.progress.cycle.columnTaskCount', {
                            count: statusMetric.taskCount,
                          })}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <div
                          aria-hidden="true"
                          className="bg-muted h-2.5 min-w-0 flex-1 overflow-hidden rounded-full"
                        >
                          <div
                            style={{ width: `${widthPercent}%` }}
                            className="bg-primary h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none"
                          />
                        </div>
                        <span className="text-foreground shrink-0 text-xs font-semibold tabular-nums">
                          {formatCycleDuration(
                            statusMetric.medianHours,
                            t,
                            i18n.language,
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Team workload */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {report.scope === 'SELF'
              ? t('reports.progress.workload.selfTitle')
              : t('reports.progress.workload.teamTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {report.scope === 'SELF' && (
            <div className="border-border bg-muted/40 text-muted-foreground flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs leading-relaxed">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>{t('reports.progress.workload.memberScopeNotice')}</p>
            </div>
          )}

          {report.workload.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              {t('reports.progress.workload.empty')}
            </p>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>
                        {t('reports.progress.workload.columns.person')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.workload.columns.notStarted')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.workload.columns.inProgress')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.workload.columns.overdue')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.workload.columns.stale')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.workload.columns.delivered')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.workload.map((row) => {
                      const isSelected = selectedUserId === row.user.id;
                      const personContent = (
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar className="h-6 w-6 shrink-0">
                            {row.user.avatarUrl ? (
                              <AvatarImage
                                src={row.user.avatarUrl}
                                alt={t('auth.menu.avatarAlt', { name: row.user.name })}
                                referrerPolicy="no-referrer"
                              />
                            ) : null}
                            <AvatarFallback className="text-[10px]">
                              {getInitials(row.user.name)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-foreground truncate text-sm font-medium">
                            {row.user.name}
                          </span>
                          {!row.active && (
                            <Badge
                              variant="secondary"
                              className="text-[10px] font-normal"
                            >
                              {t('reports.time.formerMemberTag')}
                            </Badge>
                          )}
                        </div>
                      );

                      return (
                        <TableRow
                          key={row.user.id}
                          className={cn(isSelected && 'bg-accent/40')}
                        >
                          <TableCell>
                            {canClickUsers ? (
                              <button
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() =>
                                  onSelectUser(isSelected ? null : row.user.id)
                                }
                                className="focus-visible:ring-ring inline-flex max-w-full cursor-pointer items-center rounded-md text-left hover:underline focus-visible:ring-2 focus-visible:outline-none"
                              >
                                {personContent}
                              </button>
                            ) : (
                              personContent
                            )}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {row.notStarted}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {row.inProgress}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {row.overdue}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {row.stale}
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold tabular-nums">
                            {row.delivered}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile cards */}
              <ul className="space-y-2.5 md:hidden">
                {report.workload.map((row) => {
                  const isSelected = selectedUserId === row.user.id;
                  const cardBody = (
                    <div className="space-y-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar className="h-6 w-6 shrink-0">
                          {row.user.avatarUrl ? (
                            <AvatarImage
                              src={row.user.avatarUrl}
                              alt={t('auth.menu.avatarAlt', { name: row.user.name })}
                              referrerPolicy="no-referrer"
                            />
                          ) : null}
                          <AvatarFallback className="text-[10px]">
                            {getInitials(row.user.name)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-foreground truncate text-sm font-medium">
                          {row.user.name}
                        </span>
                        {!row.active && (
                          <Badge variant="secondary" className="text-[10px] font-normal">
                            {t('reports.time.formerMemberTag')}
                          </Badge>
                        )}
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            {t('reports.progress.workload.columns.notStarted')}
                          </dt>
                          <dd className="text-foreground font-medium tabular-nums">
                            {row.notStarted}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            {t('reports.progress.workload.columns.inProgress')}
                          </dt>
                          <dd className="text-foreground font-medium tabular-nums">
                            {row.inProgress}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            {t('reports.progress.workload.columns.overdue')}
                          </dt>
                          <dd className="text-foreground font-medium tabular-nums">
                            {row.overdue}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            {t('reports.progress.workload.columns.stale')}
                          </dt>
                          <dd className="text-foreground font-medium tabular-nums">
                            {row.stale}
                          </dd>
                        </div>
                        <div className="col-span-2 flex items-center justify-between gap-2 border-t pt-1.5">
                          <dt className="text-muted-foreground">
                            {t('reports.progress.workload.columns.delivered')}
                          </dt>
                          <dd className="text-foreground font-semibold tabular-nums">
                            {row.delivered}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  );

                  return (
                    <li key={row.user.id}>
                      {canClickUsers ? (
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onSelectUser(isSelected ? null : row.user.id)}
                          className={cn(
                            'focus-visible:ring-ring block w-full cursor-pointer rounded-lg border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
                            isSelected
                              ? 'border-primary/50 bg-accent/40'
                              : 'border-border hover:bg-muted/50',
                          )}
                        >
                          {cardBody}
                        </button>
                      ) : (
                        <div className="border-border rounded-lg border p-3">
                          {cardBody}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
