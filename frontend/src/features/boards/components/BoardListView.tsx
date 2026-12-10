import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Calendar } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { TaskSummary } from '@/features/tasks/api/tasksApi';
import { TaskCounters } from '@/features/tasks/components/TaskCounters';
import { hasTaskCounters } from '@/features/tasks/lib/taskCounters';
import { getTaskPagePath } from '@/features/tasks/lib/taskRoutes';
import { formatShortDate } from '@/shared/lib/formatDate';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/table';
import type { Status } from '../api/boardsApi';
import { formatLocalDate, isDueDateOverdue } from '../lib/dueDate';
import { PRIORITY_WEIGHT } from '../lib/priorityMeta';
import { LabelPill } from './LabelPill';
import { PriorityBadge } from './PriorityBadge';

type SortField = 'title' | 'status' | 'priority' | 'assignee' | 'dueDate' | 'updatedAt';
type SortDirection = 'asc' | 'desc';

interface SortColumnButtonProps {
  field: SortField;
  label: string;
  activeField: SortField | null;
  sortDir: SortDirection;
  onSort: (field: SortField) => void;
}

function SortColumnButton({
  field,
  label,
  activeField,
  sortDir,
  onSort,
}: SortColumnButtonProps) {
  const { t } = useTranslation();
  const isActive = activeField === field;
  const Icon = !isActive ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;

  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      aria-label={t('boards.listView.sortBy', { column: label })}
      className={cn(
        'hover:text-foreground focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-xs font-medium tracking-wide uppercase transition-colors focus-visible:ring-2 focus-visible:outline-none',
        isActive ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      <span>{label}</span>
      <Icon className="h-3 w-3" aria-hidden="true" />
    </button>
  );
}

interface BoardListViewProps {
  boardId?: string;
  teamId?: string;
  statuses: Status[];
  tasks: TaskSummary[];
  hasFilters: boolean;
  onClearFilters: () => void;
  onCreateTask?: () => void;
  onSelectTask: (taskId: string) => void;
}

export function BoardListView({
  boardId,
  teamId,
  statuses,
  tasks,
  hasFilters,
  onClearFilters,
  onCreateTask,
  onSelectTask,
}: BoardListViewProps) {
  const { t, i18n } = useTranslation();
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const statusMap = useMemo(
    () => new Map(statuses.map((status, index) => [status.id, { status, index }])),
    [statuses],
  );

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'priority' || field === 'updatedAt' ? 'desc' : 'asc');
    }
  }

  const sortedTasks = useMemo(() => {
    if (!sortField) {
      return tasks;
    }

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...tasks].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return a.title.localeCompare(b.title) * factor;
        case 'status': {
          const idxA = statusMap.get(a.statusId)?.index ?? 999;
          const idxB = statusMap.get(b.statusId)?.index ?? 999;
          return (idxA - idxB) * factor;
        }
        case 'priority':
          return (PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]) * factor;
        case 'assignee': {
          const nameA = a.assignee?.name ?? '';
          const nameB = b.assignee?.name ?? '';
          if (!nameA && !nameB) return 0;
          if (!nameA) return 1;
          if (!nameB) return -1;
          return nameA.localeCompare(nameB) * factor;
        }
        case 'dueDate': {
          if (!a.dueDate && !b.dueDate) return 0;
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;
          return a.dueDate.localeCompare(b.dueDate) * factor;
        }
        case 'updatedAt':
          return a.updatedAt.localeCompare(b.updatedAt) * factor;
      }
    });
  }, [sortDir, sortField, statusMap, tasks]);

  if (tasks.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <div className="space-y-1">
            <h2 className="text-foreground text-base font-semibold">
              {hasFilters
                ? t('boards.filters.emptyResultTitle')
                : t('boards.listView.emptyTitle')}
            </h2>
            <p className="text-muted-foreground text-sm">
              {hasFilters
                ? t('boards.filters.emptyResultDescription')
                : t('boards.listView.emptyDescription')}
            </p>
          </div>
          {hasFilters ? (
            <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
              {t('boards.filters.clearAll')}
            </Button>
          ) : (
            onCreateTask && (
              <Button type="button" size="sm" onClick={onCreateTask}>
                {t('boards.workspace.newTask')}
              </Button>
            )
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <Table className="min-w-[40rem]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead
              aria-sort={
                sortField === 'title'
                  ? sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              }
            >
              <SortColumnButton
                field="title"
                label={t('boards.listView.columns.title')}
                activeField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
              />
            </TableHead>
            <TableHead
              aria-sort={
                sortField === 'status'
                  ? sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              }
            >
              <SortColumnButton
                field="status"
                label={t('boards.listView.columns.status')}
                activeField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
              />
            </TableHead>
            <TableHead
              aria-sort={
                sortField === 'priority'
                  ? sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              }
            >
              <SortColumnButton
                field="priority"
                label={t('boards.listView.columns.priority')}
                activeField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
              />
            </TableHead>
            <TableHead
              aria-sort={
                sortField === 'assignee'
                  ? sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              }
            >
              <SortColumnButton
                field="assignee"
                label={t('boards.listView.columns.assignee')}
                activeField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
              />
            </TableHead>
            <TableHead
              aria-sort={
                sortField === 'dueDate'
                  ? sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              }
            >
              <SortColumnButton
                field="dueDate"
                label={t('boards.listView.columns.dueDate')}
                activeField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
              />
            </TableHead>
            <TableHead
              className="hidden md:table-cell"
              aria-sort={
                sortField === 'updatedAt'
                  ? sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              }
            >
              <SortColumnButton
                field="updatedAt"
                label={t('boards.listView.columns.updatedAt')}
                activeField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
              />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedTasks.map((task) => {
            const statusEntry = statusMap.get(task.statusId);
            const overdue = isDueDateOverdue(task.dueDate, statusEntry?.status.category);
            const showMetaRow = task.labels.length > 0 || hasTaskCounters(task);
            const taskPageHref =
              teamId && boardId ? getTaskPagePath(teamId, boardId, task.id) : undefined;

            return (
              <TableRow key={task.id}>
                <TableCell className="max-w-md min-w-[14rem]">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {taskPageHref ? (
                        <Link
                          to={taskPageHref}
                          target="_blank"
                          rel="noopener"
                          aria-label={t('tasks.fullPage.openTaskInNewTab', {
                            number: task.number,
                            title: task.title,
                          })}
                          className="text-muted-foreground hover:text-primary focus-visible:ring-ring shrink-0 rounded-xs font-mono text-xs tabular-nums hover:underline focus-visible:ring-2 focus-visible:outline-none"
                        >
                          #{task.number}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground font-mono text-xs tabular-nums">
                          #{task.number}
                        </span>
                      )}
                      {task.parentNumber !== null && (
                        <span
                          className="text-muted-foreground font-mono text-[11px] tabular-nums"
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
                            {t('tasks.counters.subtaskOf', { number: task.parentNumber })}
                          </span>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectTask(task.id)}
                        className="text-foreground hover:text-primary focus-visible:ring-ring min-w-0 cursor-pointer rounded-sm text-left font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none"
                      >
                        {task.title}
                      </button>
                    </div>
                    {showMetaRow && (
                      <div className="flex flex-wrap items-center gap-2">
                        {task.labels.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {task.labels.map((label) => (
                              <LabelPill
                                key={label.id}
                                name={label.name}
                                color={label.color}
                              />
                            ))}
                          </div>
                        )}
                        <TaskCounters task={task} />
                      </div>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{statusEntry?.status.name ?? '—'}</Badge>
                </TableCell>
                <TableCell>
                  <PriorityBadge priority={task.priority} compact />
                </TableCell>
                <TableCell>
                  {task.assignee ? (
                    <div className="flex items-center gap-2">
                      <Avatar className="h-6 w-6">
                        {task.assignee.avatarUrl ? (
                          <AvatarImage
                            src={task.assignee.avatarUrl}
                            alt={t('auth.menu.avatarAlt', { name: task.assignee.name })}
                            referrerPolicy="no-referrer"
                          />
                        ) : null}
                        <AvatarFallback className="text-[10px]">
                          {getInitials(task.assignee.name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-foreground truncate text-xs">
                        {task.assignee.name}
                      </span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground text-xs">
                      {t('boards.listView.unassigned')}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  {task.dueDate ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium tabular-nums',
                        overdue ? 'bg-red-50 text-red-700' : 'text-foreground',
                      )}
                    >
                      <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{formatLocalDate(task.dueDate, i18n.language)}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground text-xs">
                      {t('boards.listView.noDueDate')}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground hidden text-xs md:table-cell">
                  {formatShortDate(task.updatedAt, i18n.language)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
