import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PriorityBadge } from '@/features/boards/components/PriorityBadge';
import { getTodayIsoLocalDate } from '@/features/boards/lib/dueDate';
import { useAssignTaskToMe, useQuickMoveTask } from '@/features/tasks/api/tasksApi';
import { getTaskPagePath } from '@/features/tasks/lib/taskRoutes';
import { apiClient } from '@/shared/api/client';
import {
  ApiError,
  isApiProblem,
  isVersionConflictError,
  translateApiError,
} from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { type HomeMyTask, teamHomeQueryKey } from '../api/teamsApi';
import {
  countMyTaskFilters,
  filterMyTasks,
  formatHomeDueDate,
  groupMyTasks,
  hasMultipleBoards,
  isMyTaskOverdue,
  MY_TASK_FILTER_ORDER,
  type MyTaskFilterKey,
  type MyTaskGroupKey,
  resolveUndoMoveNeighbors,
} from '../lib/teamHome';

/** The "my tasks" filters plus the tab with the team's unassigned tasks. */
type HomeTab = MyTaskFilterKey | 'unassigned';

const PAGE_SIZE = 20;
const UNDO_TIMEOUT_MS = 6_000;

interface UndoNotice {
  taskId: string;
  boardId: string;
  taskNumber: number;
  previousStatusId: string;
  finishStatusId: string;
  afterTaskId?: string;
  beforeTaskId?: string;
}

interface HomeMyTasksSectionProps {
  teamId: string;
  tasks: HomeMyTask[];
  unassignedTasks?: HomeMyTask[];
  unassignedCount?: number;
  currentUserId?: string;
}

export function HomeMyTasksSection({
  teamId,
  tasks,
  unassignedTasks = [],
  unassignedCount = unassignedTasks.length,
  currentUserId,
}: HomeMyTasksSectionProps) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const queryClient = useQueryClient();
  const quickMove = useQuickMoveTask(teamId);
  const assignTaskToMe = useAssignTaskToMe(teamId);

  const [selectedFilter, setSelectedFilter] = useState<HomeTab>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  // Tracks tasks hidden immediately after completion while waiting for `/home` to refresh.
  // Tied to `baseTasks` so any fresh `/home` fetch clears it automatically (reopened tasks reappear).
  const [hiddenState, setHiddenState] = useState<{
    baseTasks: HomeMyTask[];
    ids: Set<string>;
  } | null>(null);
  const [exitingIds, setExitingIds] = useState<Set<string>>(() => new Set());
  const [undoingIds, setUndoingIds] = useState<Set<string>>(() => new Set());
  const [assigningIds, setAssigningIds] = useState<Set<string>>(() => new Set());
  const [undoNotice, setUndoNotice] = useState<UndoNotice | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const inFlightCompleteRef = useRef<Set<string>>(new Set());
  const inFlightUndoRef = useRef<Set<string>>(new Set());
  const inFlightAssignRef = useRef<Set<string>>(new Set());
  const latestTasksRef = useRef<HomeMyTask[]>(tasks);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowFocusRefs = useRef<Map<string, HTMLElement>>(new Map());
  const assignFocusRefs = useRef<Map<string, HTMLElement>>(new Map());
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const pendingFocusRef = useRef<{
    removedTaskId: string;
    target: string | 'heading';
  } | null>(null);
  const pendingAssignFocusRef = useRef<{
    assignedTaskId: string;
    nextUnassignedId: string | null;
  } | null>(null);

  useEffect(() => {
    latestTasksRef.current = tasks;
  }, [tasks]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  if (hiddenState && hiddenState.baseTasks !== tasks) {
    setHiddenState(null);
  }
  const activeHiddenIds = hiddenState?.baseTasks === tasks ? hiddenState.ids : null;

  const remainingTasks = useMemo(
    () =>
      activeHiddenIds ? tasks.filter((task) => !activeHiddenIds.has(task.taskId)) : tasks,
    [activeHiddenIds, tasks],
  );

  const filterCounts = useMemo(
    (): Record<HomeTab, number> => ({
      ...countMyTaskFilters(remainingTasks),
      unassigned: unassignedCount,
    }),
    [remainingTasks, unassignedCount],
  );

  if (selectedFilter !== 'all' && filterCounts[selectedFilter] === 0) {
    setSelectedFilter('all');
  }
  const activeFilter: HomeTab =
    selectedFilter !== 'all' && filterCounts[selectedFilter] === 0
      ? 'all'
      : selectedFilter;

  const visibleFilterKeys = useMemo(() => {
    if (filterCounts.all === 0 && filterCounts.unassigned === 0) {
      return [];
    }
    const tabs: HomeTab[] = [...MY_TASK_FILTER_ORDER, 'unassigned'];
    return tabs.filter((key) => key === 'all' || filterCounts[key] > 0);
  }, [filterCounts]);

  const filteredTasks = useMemo(
    () =>
      activeFilter === 'unassigned' ? [] : filterMyTasks(remainingTasks, activeFilter),
    [activeFilter, remainingTasks],
  );

  const allGroups = useMemo(() => groupMyTasks(filteredTasks), [filteredTasks]);

  const { visibleGroups, flatVisibleIds, totalFiltered } = useMemo(() => {
    let remainingBudget = visibleLimit;
    const slicedGroups: Array<{
      key: MyTaskGroupKey;
      tasks: HomeMyTask[];
      totalCount: number;
    }> = [];
    const flatIds: string[] = [];

    for (const group of allGroups) {
      if (remainingBudget <= 0) {
        break;
      }
      const slice = group.tasks.slice(0, remainingBudget);
      if (slice.length > 0) {
        slicedGroups.push({
          key: group.key,
          tasks: slice,
          totalCount: group.tasks.length,
        });
        for (const item of slice) {
          flatIds.push(item.taskId);
        }
        remainingBudget -= slice.length;
      }
    }

    return {
      visibleGroups: slicedGroups,
      flatVisibleIds: flatIds,
      totalFiltered: filteredTasks.length,
    };
  }, [allGroups, filteredTasks.length, visibleLimit]);

  const showBoardName = useMemo(
    () =>
      hasMultipleBoards(activeFilter === 'unassigned' ? unassignedTasks : filteredTasks),
    [activeFilter, filteredTasks, unassignedTasks],
  );

  const unassignedTaskIds = useMemo(
    () => unassignedTasks.map((task) => task.taskId),
    [unassignedTasks],
  );

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || flatVisibleIds.includes(pending.removedTaskId)) {
      return;
    }
    pendingFocusRef.current = null;
    if (pending.target === 'heading') {
      headingRef.current?.focus({ preventScroll: true });
      return;
    }
    const element = rowFocusRefs.current.get(pending.target);
    if (element) {
      element.focus({ preventScroll: true });
    } else {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [flatVisibleIds]);

  useEffect(() => {
    const pending = pendingAssignFocusRef.current;
    if (!pending || unassignedTaskIds.includes(pending.assignedTaskId)) {
      return;
    }
    pendingAssignFocusRef.current = null;
    if (pending.nextUnassignedId) {
      const nextBtn = assignFocusRefs.current.get(pending.nextUnassignedId);
      if (nextBtn) {
        nextBtn.focus({ preventScroll: true });
        return;
      }
    }
    const movedRowEl = rowFocusRefs.current.get(pending.assignedTaskId);
    if (movedRowEl) {
      movedRowEl.focus({ preventScroll: true });
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
  }, [flatVisibleIds, unassignedTaskIds]);

  function scheduleUndoClear(taskId: string) {
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = setTimeout(() => {
      undoTimerRef.current = null;
      setUndoNotice((current) => (current?.taskId === taskId ? null : current));
    }, UNDO_TIMEOUT_MS);
  }

  async function handleComplete(task: HomeMyTask) {
    if (!task.finishStatusId || inFlightCompleteRef.current.has(task.taskId)) {
      return;
    }

    const currentIndex = flatVisibleIds.indexOf(task.taskId);
    const nextTaskId =
      currentIndex >= 0
        ? (flatVisibleIds[currentIndex + 1] ?? flatVisibleIds[currentIndex - 1] ?? null)
        : null;
    pendingFocusRef.current = {
      removedTaskId: task.taskId,
      target: nextTaskId ?? 'heading',
    };

    inFlightCompleteRef.current.add(task.taskId);
    setActionError(null);
    setExitingIds((prev) => new Set(prev).add(task.taskId));

    const targetStatusId = task.finishStatusId;

    // Best-effort snapshot of current column neighbors so Undo can restore the original position.
    let afterTaskId: string | undefined;
    let beforeTaskId: string | undefined;
    try {
      const { data: boardTasks, response } = await apiClient.GET(
        '/api/boards/{boardId}/tasks',
        {
          params: { path: { boardId: task.boardId } },
        },
      );
      if (response.ok && Array.isArray(boardTasks)) {
        const col = boardTasks.filter((item) => item.statusId === task.statusId);
        const idx = col.findIndex((item) => item.id === task.taskId);
        if (idx >= 0) {
          afterTaskId = idx > 0 ? col[idx - 1]?.id : undefined;
          beforeTaskId = idx + 1 < col.length ? col[idx + 1]?.id : undefined;
        }
      }
    } catch {
      // Never block task completion if neighbor lookup fails.
    }

    try {
      await quickMove.mutateAsync({
        taskId: task.taskId,
        boardId: task.boardId,
        statusId: targetStatusId,
      });

      // If `/home` has not dropped this task yet (e.g. refetch still settling), hide it until
      // the next `/home` array arrives; once refreshed, `hiddenState` clears automatically.
      const currentList = latestTasksRef.current;
      if (currentList.some((item) => item.taskId === task.taskId)) {
        setHiddenState((prev) => {
          const nextIds = new Set(prev?.baseTasks === currentList ? prev.ids : []);
          nextIds.add(task.taskId);
          return { baseTasks: currentList, ids: nextIds };
        });
      }

      setUndoNotice({
        taskId: task.taskId,
        boardId: task.boardId,
        taskNumber: task.taskNumber,
        previousStatusId: task.statusId,
        finishStatusId: targetStatusId,
        afterTaskId,
        beforeTaskId,
      });
      scheduleUndoClear(task.taskId);
    } catch (err) {
      if (pendingFocusRef.current?.removedTaskId === task.taskId) {
        pendingFocusRef.current = null;
      }
      setHiddenState((prev) => {
        if (!prev || !prev.ids.has(task.taskId)) {
          return prev;
        }
        const nextIds = new Set(prev.ids);
        nextIds.delete(task.taskId);
        return nextIds.size > 0 ? { baseTasks: prev.baseTasks, ids: nextIds } : null;
      });
      setActionError(translateApiError(err, t).message);
    } finally {
      inFlightCompleteRef.current.delete(task.taskId);
      setExitingIds((prev) => {
        if (!prev.has(task.taskId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(task.taskId);
        return next;
      });
    }
  }

  async function handleUndo() {
    if (!undoNotice || inFlightUndoRef.current.has(undoNotice.taskId)) {
      return;
    }
    const notice = undoNotice;
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    inFlightUndoRef.current.add(notice.taskId);
    setUndoingIds((prev) => new Set(prev).add(notice.taskId));
    setActionError(null);

    try {
      const {
        data: currentBoardTasks,
        error: boardTasksError,
        response: boardTasksResponse,
      } = await apiClient.GET('/api/boards/{boardId}/tasks', {
        params: { path: { boardId: notice.boardId } },
      });

      if (
        boardTasksError ||
        !boardTasksResponse.ok ||
        !Array.isArray(currentBoardTasks)
      ) {
        throw new ApiError(
          boardTasksResponse.status,
          isApiProblem(boardTasksError) ? boardTasksError : undefined,
        );
      }

      const currentTask = currentBoardTasks.find((item) => item.id === notice.taskId);
      if (!currentTask || currentTask.statusId !== notice.finishStatusId) {
        setActionError(t('conflict.dialog.description'));
        setUndoNotice((current) => (current?.taskId === notice.taskId ? null : current));
        await queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) });
        return;
      }

      const prevCol = currentBoardTasks.filter(
        (item) => item.statusId === notice.previousStatusId,
      );
      const { afterTaskId, beforeTaskId } = resolveUndoMoveNeighbors(
        prevCol,
        notice.afterTaskId,
        notice.beforeTaskId,
      );

      await quickMove.mutateAsync({
        taskId: notice.taskId,
        boardId: notice.boardId,
        statusId: notice.previousStatusId,
        afterTaskId,
        beforeTaskId,
      });

      setHiddenState((prev) => {
        if (!prev || !prev.ids.has(notice.taskId)) {
          return prev;
        }
        const nextIds = new Set(prev.ids);
        nextIds.delete(notice.taskId);
        return nextIds.size > 0 ? { baseTasks: prev.baseTasks, ids: nextIds } : null;
      });
      setUndoNotice((current) => (current?.taskId === notice.taskId ? null : current));
    } catch (err) {
      if (isVersionConflictError(err)) {
        setActionError(t('conflict.dialog.description'));
        setUndoNotice((current) => (current?.taskId === notice.taskId ? null : current));
        void queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) });
      } else {
        setActionError(translateApiError(err, t).message);
      }
    } finally {
      inFlightUndoRef.current.delete(notice.taskId);
      setUndoingIds((prev) => {
        if (!prev.has(notice.taskId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(notice.taskId);
        return next;
      });
    }
  }

  async function handleAssignToMe(task: HomeMyTask) {
    if (!currentUserId || inFlightAssignRef.current.has(task.taskId)) {
      return;
    }

    const currentIndex = unassignedTaskIds.indexOf(task.taskId);
    const nextUnassignedId =
      currentIndex >= 0
        ? (unassignedTaskIds[currentIndex + 1] ??
          unassignedTaskIds[currentIndex - 1] ??
          null)
        : null;
    pendingAssignFocusRef.current = {
      assignedTaskId: task.taskId,
      nextUnassignedId,
    };

    inFlightAssignRef.current.add(task.taskId);
    setAssigningIds((prev) => new Set(prev).add(task.taskId));
    setActionError(null);

    try {
      await assignTaskToMe.mutateAsync({
        taskId: task.taskId,
        boardId: task.boardId,
        assigneeId: currentUserId,
      });
    } catch (err) {
      if (pendingAssignFocusRef.current?.assignedTaskId === task.taskId) {
        pendingAssignFocusRef.current = null;
      }
      if (isVersionConflictError(err)) {
        setActionError(t('conflict.dialog.description'));
        void queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) });
      } else {
        setActionError(translateApiError(err, t).message);
      }
    } finally {
      inFlightAssignRef.current.delete(task.taskId);
      setAssigningIds((prev) => {
        if (!prev.has(task.taskId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(task.taskId);
        return next;
      });
    }
  }

  const todayIso = getTodayIsoLocalDate();
  const showingUnassigned = activeFilter === 'unassigned';
  const hasMore = showingUnassigned
    ? unassignedTasks.length > visibleLimit
    : totalFiltered > flatVisibleIds.length;
  const isCurrentUndoPending = undoNotice ? undoingIds.has(undoNotice.taskId) : false;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle
            ref={headingRef}
            id={headingId}
            tabIndex={-1}
            className="text-base focus:outline-none"
          >
            {t('teams.home.myTasks.title')}
          </CardTitle>
          {remainingTasks.length > 0 && (
            <span className="text-muted-foreground text-xs tabular-nums">
              {remainingTasks.length}
            </span>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {actionError && (
          <div
            role="alert"
            className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-xs"
          >
            {actionError}
          </div>
        )}

        {visibleFilterKeys.length > 0 && (
          <div
            role="group"
            aria-label={t('teams.home.myTasks.filtersLabel')}
            className="flex flex-wrap items-center gap-1.5"
          >
            {visibleFilterKeys.map((filterKey) => {
              const isSelected = activeFilter === filterKey;
              return (
                <button
                  key={filterKey}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedFilter(filterKey);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={cn(
                    'focus-visible:ring-ring inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    isSelected
                      ? 'border-primary/40 bg-accent text-accent-foreground font-medium'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <span>{t(`teams.home.myTasks.filters.${filterKey}`)}</span>{' '}
                  <span className="tabular-nums opacity-80">
                    {filterCounts[filterKey]}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {showingUnassigned ? (
          <ul
            aria-label={t('teams.home.myTasks.filters.unassigned')}
            className="divide-border/60 divide-y"
          >
            {unassignedTasks.slice(0, visibleLimit).map((task) => {
              const isAssigning = assigningIds.has(task.taskId);
              const dueLabel = task.dueDate
                ? formatHomeDueDate(task.dueDate, t, i18n.language)
                : null;
              const isOverdue = isMyTaskOverdue(task, todayIso);

              return (
                <li
                  key={task.taskId}
                  className="flex min-w-0 flex-wrap items-start justify-between gap-2 py-2.5 first:pt-1 last:pb-1"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <Link
                        to={getTaskPagePath(teamId, task.boardId, task.taskId)}
                        className="text-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full min-w-0 items-baseline gap-1.5 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                      >
                        <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
                          #{task.taskNumber}
                        </span>{' '}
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

                    <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="truncate">{task.statusName}</span>
                      {showBoardName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{task.boardName}</span>
                        </>
                      )}
                      {dueLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={cn(
                              'tabular-nums',
                              isOverdue && 'font-medium text-red-700',
                            )}
                          >
                            {dueLabel}
                          </span>
                        </>
                      )}
                      {task.priority !== 'MEDIUM' && (
                        <PriorityBadge priority={task.priority} compact />
                      )}
                    </div>
                  </div>

                  {currentUserId && (
                    <Button
                      ref={(node) => {
                        if (node) {
                          assignFocusRefs.current.set(task.taskId, node);
                        } else {
                          assignFocusRefs.current.delete(task.taskId);
                        }
                      }}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isAssigning}
                      aria-label={t('teams.home.myTasks.assignToMeAriaLabel', {
                        number: task.taskNumber,
                        title: task.taskTitle,
                      })}
                      onClick={() => void handleAssignToMe(task)}
                      className="h-7 shrink-0 px-2.5 text-xs"
                    >
                      {t('teams.home.myTasks.assignToMe')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : visibleGroups.length === 0 ? (
          <p className="text-muted-foreground py-4 text-sm">
            {t('teams.home.myTasks.empty')}
          </p>
        ) : (
          <div className="space-y-5">
            {visibleGroups.map((group) => (
              <div key={group.key} className="space-y-1.5">
                <h3
                  className={cn(
                    'flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase',
                    group.key === 'overdue' ? 'text-red-700' : 'text-muted-foreground',
                  )}
                >
                  <span>{t(`teams.home.myTasks.groups.${group.key}`)}</span>{' '}
                  <span className="font-normal tabular-nums">{group.totalCount}</span>
                </h3>

                <ul className="divide-border/60 divide-y">
                  {group.tasks.map((task) => {
                    const isExiting = exitingIds.has(task.taskId);
                    const dueLabel = task.dueDate
                      ? formatHomeDueDate(task.dueDate, t, i18n.language)
                      : null;
                    const isOverdue = isMyTaskOverdue(task, todayIso);

                    return (
                      <li
                        key={task.taskId}
                        className={cn(
                          'flex min-w-0 items-start gap-2 py-2.5 transition-all duration-150 first:pt-1 last:pb-1 motion-reduce:transition-none',
                          isExiting && 'scale-[0.98] opacity-0',
                        )}
                      >
                        {task.finishStatusId ? (
                          <button
                            ref={(node) => {
                              if (node) {
                                rowFocusRefs.current.set(task.taskId, node);
                              } else {
                                rowFocusRefs.current.delete(task.taskId);
                              }
                            }}
                            type="button"
                            disabled={isExiting}
                            aria-label={t('teams.home.myTasks.completeAriaLabel', {
                              number: task.taskNumber,
                              title: task.taskTitle,
                            })}
                            onClick={() => void handleComplete(task)}
                            className="group/complete focus-visible:ring-ring -ml-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed"
                          >
                            <span className="border-muted-foreground/50 flex h-5 w-5 items-center justify-center rounded-full border text-transparent transition-colors group-hover/complete:border-emerald-600 group-hover/complete:bg-emerald-50 group-hover/complete:text-emerald-700">
                              <Check className="h-3 w-3" aria-hidden="true" />
                            </span>
                          </button>
                        ) : null}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                            <Link
                              ref={(node) => {
                                if (!task.finishStatusId) {
                                  if (node) {
                                    rowFocusRefs.current.set(task.taskId, node);
                                  } else {
                                    rowFocusRefs.current.delete(task.taskId);
                                  }
                                }
                              }}
                              to={getTaskPagePath(teamId, task.boardId, task.taskId)}
                              className="text-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full min-w-0 items-baseline gap-1.5 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                            >
                              <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
                                #{task.taskNumber}
                              </span>{' '}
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

                          <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            <span className="truncate">{task.statusName}</span>
                            {showBoardName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{task.boardName}</span>
                              </>
                            )}
                            {dueLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={cn(
                                    'tabular-nums',
                                    isOverdue && 'font-medium text-red-700',
                                  )}
                                >
                                  {dueLabel}
                                </span>
                              </>
                            )}
                            {task.priority !== 'MEDIUM' && (
                              <PriorityBadge priority={task.priority} compact />
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}

        {hasMore && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground h-9 w-full text-xs"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
          >
            {t('teams.home.showMore')}
          </Button>
        )}

        {undoNotice && (
          <div
            role="status"
            aria-live="polite"
            className="border-border bg-muted/60 text-foreground flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
          >
            <span>
              {t('teams.home.myTasks.completedToast', {
                number: undoNotice.taskNumber,
              })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={isCurrentUndoPending}
              onClick={() => void handleUndo()}
            >
              {t('teams.home.myTasks.undo')}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
