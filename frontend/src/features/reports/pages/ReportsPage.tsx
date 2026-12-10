import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTeamBoards } from '@/features/boards/api/boardsApi';
import { useTeam, useTeamMembers } from '@/features/teams/api/teamsApi';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Skeleton } from '@/shared/ui/skeleton';
import { getBrowserTimeZone, useProgressReport, useTimeReport } from '../api/reportsApi';
import { ProgressTabContent } from '../components/ProgressTabContent';
import {
  type SortDirection,
  type TaskSortField,
  TimeReportTabContent,
} from '../components/TimeReportTabContent';
import { buildTimeReportCsv, buildTimeReportCsvFilename } from '../lib/reportCsv';
import {
  DEFAULT_REPORT_PERIOD,
  parseReportSearchParams,
  REPORT_PERIOD_PRESETS,
  type ReportPeriodPreset,
  type ReportTab,
  updateReportSearchParams,
} from '../lib/reportPeriods';

const ALL_SENTINEL = '__all__';
const PAGE_SIZE = 100;

export function ReportsPage() {
  const { t, i18n } = useTranslation();
  const baseId = useId();
  const { teamId } = useParams<{ teamId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const latestParamsRef = useRef(searchParams);
  const progressTabRef = useRef<HTMLButtonElement | null>(null);
  const timeTabRef = useRef<HTMLButtonElement | null>(null);

  const [sortField, setSortField] = useState<TaskSortField>('minutes');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [visibleLimitState, setVisibleLimitState] = useState<{
    filterKey: string;
    limit: number;
  }>({ filterKey: '', limit: PAGE_SIZE });

  useEffect(() => {
    latestParamsRef.current = searchParams;
  }, [searchParams]);

  const filters = useMemo(() => parseReportSearchParams(searchParams), [searchParams]);
  const filterKey = `${filters.from}|${filters.to}|${filters.userId ?? ''}|${filters.boardId ?? ''}`;
  const visibleLimit =
    visibleLimitState.filterKey === filterKey ? visibleLimitState.limit : PAGE_SIZE;

  const teamQuery = useTeam(teamId);
  const membersQuery = useTeamMembers(teamId);
  const boardsQuery = useTeamBoards(teamId);

  const team = teamQuery.data;
  const boards = boardsQuery.data ?? [];
  const isManager = team?.myRole === 'OWNER' || team?.myRole === 'ADMIN';
  const browserTz = useMemo(() => getBrowserTimeZone(), []);

  // Only the visible tab fetches data
  const progressParams =
    filters.tab === 'progress' && !filters.periodError
      ? {
          from: filters.from,
          to: filters.to,
          tz: browserTz,
          userId: filters.userId,
          boardId: filters.boardId,
        }
      : null;

  const timeParams =
    filters.tab === 'time' && !filters.periodError
      ? {
          from: filters.from,
          to: filters.to,
          userId: filters.userId,
          boardId: filters.boardId,
        }
      : null;

  const progressQuery = useProgressReport(team ? team.id : undefined, progressParams);
  const timeQuery = useTimeReport(team ? team.id : undefined, timeParams);

  const activeQuery = filters.tab === 'progress' ? progressQuery : timeQuery;
  const progressReport = progressQuery.data;
  const timeReport = timeQuery.data;

  // Build person filter options (current members + former members in active report + unknown URL userId)
  const personOptions = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; active: boolean; unknown?: boolean }
    >();
    for (const member of membersQuery.data ?? []) {
      map.set(member.userId, {
        id: member.userId,
        name: member.name,
        active: true,
      });
    }
    if (filters.tab === 'time') {
      for (const row of timeReport?.byUser ?? []) {
        if (!map.has(row.user.id)) {
          map.set(row.user.id, {
            id: row.user.id,
            name: row.user.name,
            active: row.active,
          });
        }
      }
    } else {
      for (const row of progressReport?.workload ?? []) {
        if (!map.has(row.user.id)) {
          map.set(row.user.id, {
            id: row.user.id,
            name: row.user.name,
            active: row.active,
          });
        }
      }
    }
    const sorted = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    if (filters.userId && !map.has(filters.userId)) {
      sorted.push({
        id: filters.userId,
        name: t('reports.time.filters.unknownPerson'),
        active: true,
        unknown: true,
      });
    }
    return sorted;
  }, [
    filters.tab,
    filters.userId,
    membersQuery.data,
    progressReport?.workload,
    t,
    timeReport?.byUser,
  ]);

  const sortedTimeTasks = useMemo(() => {
    const rows = timeReport?.byTask ?? [];
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      switch (sortField) {
        case 'minutes': {
          const diff = (a.minutes - b.minutes) * factor;
          if (diff !== 0) return diff;
          return a.taskTitle.localeCompare(b.taskTitle);
        }
        case 'task': {
          const titleCmp = a.taskTitle.localeCompare(b.taskTitle) * factor;
          if (titleCmp !== 0) return titleCmp;
          return (a.taskNumber - b.taskNumber) * factor;
        }
        case 'person': {
          const personCmp = a.user.name.localeCompare(b.user.name) * factor;
          if (personCmp !== 0) return personCmp;
          return b.minutes - a.minutes;
        }
      }
    });
  }, [sortDir, sortField, timeReport?.byTask]);

  function updateFilters(patch: Parameters<typeof updateReportSearchParams>[1]) {
    const next = updateReportSearchParams(latestParamsRef.current, patch);
    latestParamsRef.current = next;
    setSearchParams(next, { replace: true });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let nextTab: ReportTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      nextTab = filters.tab === 'progress' ? 'time' : 'progress';
    } else if (event.key === 'Home') {
      nextTab = 'progress';
    } else if (event.key === 'End') {
      nextTab = 'time';
    }
    if (!nextTab) {
      return;
    }
    event.preventDefault();
    updateFilters({ tab: nextTab });
    if (nextTab === 'progress') {
      progressTabRef.current?.focus();
    } else {
      timeTabRef.current?.focus();
    }
  }

  function handleSort(field: TaskSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'minutes' ? 'desc' : 'asc');
    }
  }

  function handleDownloadCsv() {
    if (
      filters.tab !== 'time' ||
      !timeReport ||
      sortedTimeTasks.length === 0 ||
      filters.periodError
    ) {
      return;
    }
    const csv = buildTimeReportCsv(
      sortedTimeTasks,
      {
        taskNumber: t('reports.time.csv.columns.taskNumber'),
        title: t('reports.time.csv.columns.title'),
        board: t('reports.time.csv.columns.board'),
        person: t('reports.time.csv.columns.person'),
        lastWorkedOn: t('reports.time.csv.columns.lastWorkedOn'),
        hours: t('reports.time.csv.columns.hours'),
        minutes: t('reports.time.csv.columns.minutes'),
      },
      i18n.language,
    );
    const filename = buildTimeReportCsvFilename(
      team?.name ?? '',
      timeReport.from,
      timeReport.to,
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  if (teamQuery.isPending) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-9 w-56" />
        </div>
        <Skeleton className="h-20 w-full rounded-xl" />
        <div className="grid gap-4 sm:grid-cols-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (teamQuery.isError || !team) {
    if (teamQuery.error instanceof ApiError && teamQuery.error.status === 404) {
      return (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-base font-semibold">
                {t('teams.overview.notFoundTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('teams.overview.notFoundDescription')}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/">{t('teams.overview.backToTeams')}</Link>
            </Button>
          </CardContent>
        </Card>
      );
    }

    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center" role="alert">
          <p className="text-muted-foreground text-sm">
            {translateApiError(teamQuery.error, t).message}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void teamQuery.refetch()}
          >
            {t('common.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const periodErrorMessage = filters.periodError
    ? filters.periodError === 'inverted'
      ? t('reports.time.validation.invertedRange')
      : filters.periodError === 'too_long'
        ? t('reports.time.validation.rangeTooLong')
        : t('reports.time.validation.invalidDates')
    : null;

  const isRefreshingWithPlaceholder =
    activeQuery.isFetching && activeQuery.isPlaceholderData;
  const canExport = Boolean(
    filters.tab === 'time' &&
    timeReport &&
    sortedTimeTasks.length > 0 &&
    !filters.periodError &&
    !timeQuery.isError,
  );

  const progressTabId = `${baseId}-tab-progress`;
  const timeTabId = `${baseId}-tab-time`;
  const progressPanelId = `${baseId}-panel-progress`;
  const timePanelId = `${baseId}-panel-time`;

  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-3">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight">
            {t('reports.title')}
          </h1>

          {/* Accessible tablist */}
          <div
            role="tablist"
            aria-label={t('reports.tabsLabel')}
            className="border-border bg-muted/60 inline-flex items-center rounded-lg border p-0.5"
          >
            <button
              ref={progressTabRef}
              id={progressTabId}
              type="button"
              role="tab"
              tabIndex={filters.tab === 'progress' ? 0 : -1}
              aria-selected={filters.tab === 'progress'}
              aria-controls={progressPanelId}
              onClick={() => updateFilters({ tab: 'progress' })}
              onKeyDown={handleTabKeyDown}
              className={cn(
                'focus-visible:ring-ring cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                filters.tab === 'progress'
                  ? 'bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('reports.tabs.progress')}
            </button>
            <button
              ref={timeTabRef}
              id={timeTabId}
              type="button"
              role="tab"
              tabIndex={filters.tab === 'time' ? 0 : -1}
              aria-selected={filters.tab === 'time'}
              aria-controls={timePanelId}
              onClick={() => updateFilters({ tab: 'time' })}
              onKeyDown={handleTabKeyDown}
              className={cn(
                'focus-visible:ring-ring cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                filters.tab === 'time'
                  ? 'bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('reports.tabs.time')}
            </button>
          </div>
        </div>

        {filters.tab === 'time' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 shrink-0 sm:h-9"
            disabled={!canExport}
            onClick={handleDownloadCsv}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{t('reports.time.downloadCsv')}</span>
          </Button>
        )}
      </header>

      {/* Shared filters */}
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {/* Period preset */}
            <div className="space-y-1.5">
              <Label className="text-xs">{t('reports.time.filters.period')}</Label>
              <Select
                value={filters.period}
                onValueChange={(value) =>
                  updateFilters({ period: value as ReportPeriodPreset })
                }
              >
                <SelectTrigger aria-label={t('reports.time.filters.period')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPORT_PERIOD_PRESETS.map((preset) => (
                    <SelectItem key={preset} value={preset}>
                      {t(`reports.time.periods.${preset}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Person (OWNER/ADMIN only) */}
            {isManager && (
              <div className="space-y-1.5">
                <Label className="text-xs">{t('reports.time.filters.person')}</Label>
                <Select
                  value={filters.userId ?? ALL_SENTINEL}
                  onValueChange={(value) =>
                    updateFilters({
                      userId: value === ALL_SENTINEL ? null : value,
                    })
                  }
                >
                  <SelectTrigger aria-label={t('reports.time.filters.person')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_SENTINEL}>
                      {t('reports.time.filters.allPeople')}
                    </SelectItem>
                    {personOptions.map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {person.active
                          ? person.name
                          : t('reports.time.formerMemberOption', {
                              name: person.name,
                            })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Board */}
            <div className="space-y-1.5">
              <Label className="text-xs">{t('reports.time.filters.board')}</Label>
              <Select
                value={filters.boardId ?? ALL_SENTINEL}
                onValueChange={(value) =>
                  updateFilters({
                    boardId: value === ALL_SENTINEL ? null : value,
                  })
                }
              >
                <SelectTrigger aria-label={t('reports.time.filters.board')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_SENTINEL}>
                    {t('reports.time.filters.allBoards')}
                  </SelectItem>
                  {boards.map((board) => (
                    <SelectItem key={board.id} value={board.id}>
                      {board.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Custom date inputs */}
          {filters.period === 'custom' && (
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2 lg:max-w-lg">
              <div className="space-y-1.5">
                <Label htmlFor="report-from" className="text-xs">
                  {t('reports.time.filters.from')}
                </Label>
                <Input
                  id="report-from"
                  type="date"
                  value={filters.from}
                  onChange={(event) => updateFilters({ from: event.target.value })}
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="report-to" className="text-xs">
                  {t('reports.time.filters.to')}
                </Label>
                <Input
                  id="report-to"
                  type="date"
                  value={filters.to}
                  onChange={(event) => updateFilters({ to: event.target.value })}
                  className="h-10"
                />
              </div>
            </div>
          )}

          {periodErrorMessage && (
            <p role="alert" className="text-destructive text-xs font-medium">
              {periodErrorMessage}
            </p>
          )}
        </CardContent>
      </Card>

      {isRefreshingWithPlaceholder && (
        <div
          role="status"
          aria-live="polite"
          className="text-muted-foreground flex items-center gap-2 text-xs"
        >
          <span
            className="border-border border-t-primary h-3.5 w-3.5 animate-spin rounded-full border-2 motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span>{t('reports.time.updating')}</span>
        </div>
      )}

      {/* Active tab panel */}
      <div
        role="tabpanel"
        id={filters.tab === 'progress' ? progressPanelId : timePanelId}
        aria-labelledby={filters.tab === 'progress' ? progressTabId : timeTabId}
      >
        {periodErrorMessage ? null : activeQuery.isPending ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-4">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
            <Skeleton className="h-48 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : activeQuery.isError ? (
          <Card>
            <CardContent
              className="flex flex-col items-center gap-3 p-8 text-center"
              role="alert"
            >
              <p className="text-muted-foreground text-sm">
                {translateApiError(activeQuery.error, t).message}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {activeQuery.error instanceof ApiError &&
                activeQuery.error.status === 403 &&
                filters.userId ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => updateFilters({ userId: null })}
                  >
                    {t('reports.time.clearPersonFilter')}
                  </Button>
                ) : activeQuery.error instanceof ApiError &&
                  (activeQuery.error.status === 404 ||
                    activeQuery.error.status === 400) &&
                  (filters.period !== DEFAULT_REPORT_PERIOD ||
                    Boolean(filters.userId) ||
                    Boolean(filters.boardId)) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateFilters({
                        period: DEFAULT_REPORT_PERIOD,
                        userId: null,
                        boardId: null,
                      })
                    }
                  >
                    {t('reports.time.clearFilters')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void activeQuery.refetch()}
                  >
                    {t('common.retry')}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ) : filters.tab === 'progress' && progressReport ? (
          <ProgressTabContent
            teamId={team.id}
            report={progressReport}
            boards={boards}
            boardsLoaded={!boardsQuery.isPending}
            selectedBoardId={filters.boardId}
            selectedUserId={filters.userId}
            canClickUsers={Boolean(isManager && progressReport.scope === 'TEAM')}
            isRefreshing={isRefreshingWithPlaceholder}
            onSelectUser={(userId) => updateFilters({ userId })}
          />
        ) : filters.tab === 'time' && timeReport ? (
          <TimeReportTabContent
            teamId={team.id}
            report={timeReport}
            sortedTasks={sortedTimeTasks}
            visibleLimit={visibleLimit}
            boards={boards}
            selectedUserId={filters.userId}
            selectedBoardId={filters.boardId}
            canClickUsers={Boolean(isManager && timeReport.scope === 'TEAM')}
            isRefreshing={isRefreshingWithPlaceholder}
            sortField={sortField}
            sortDir={sortDir}
            onSort={handleSort}
            onSelectUser={(userId) => updateFilters({ userId })}
            onShowMore={() =>
              setVisibleLimitState({
                filterKey,
                limit: visibleLimit + PAGE_SIZE,
              })
            }
          />
        ) : null}
      </div>
    </div>
  );
}

export default ReportsPage;
