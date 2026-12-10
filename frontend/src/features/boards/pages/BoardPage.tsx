import { useCallback, useState } from 'react';
import { Columns3, List, Plus, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { useBoardTasks, useCreateTask, useMoveTask } from '@/features/tasks/api/tasksApi';
import { CreateTaskDialog } from '@/features/tasks/components/CreateTaskDialog';
import { TaskDetailDrawer } from '@/features/tasks/components/TaskDetailDrawer';
import { useTeam, useTeamMembers } from '@/features/teams/api/teamsApi';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { useBoard } from '../api/boardsApi';
import { BoardFilterBar } from '../components/BoardFilterBar';
import { BoardListView } from '../components/BoardListView';
import { KanbanView } from '../components/KanbanView';
import { useBoardEvents } from '../hooks/useBoardEvents';
import {
  type BoardFilterState,
  type BoardViewMode,
  EMPTY_BOARD_FILTERS,
  hasActiveFilters,
  parseBoardSearchParams,
  updateBoardSearchParams,
} from '../lib/boardFilters';

export function BoardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { teamId, boardId } = useParams<{ teamId: string; boardId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [isDraggingCard, setIsDraggingCard] = useState(false);

  const { view, filters, mine, taskId } = parseBoardSearchParams(searchParams);

  const { data: currentUser } = useCurrentUser();
  const { data: team } = useTeam(teamId);
  const { data: members } = useTeamMembers(teamId);
  const {
    data: board,
    isPending: isBoardPending,
    isError: isBoardError,
    error: boardError,
    refetch: refetchBoard,
    isFetching: isRefetchingBoard,
  } = useBoard(boardId);

  const resolvedBoardId = board?.id ?? boardId ?? '';
  const resolvedTeamId = teamId ?? board?.teamId;
  const statusIds = board?.statuses.map((s) => s.id) ?? [];

  const {
    data: tasks,
    isPending: isTasksPending,
    isError: isTasksError,
    error: tasksError,
    refetch: refetchTasks,
  } = useBoardTasks(board?.id, filters);

  const createTask = useCreateTask(resolvedBoardId, resolvedTeamId);
  const moveTask = useMoveTask(resolvedBoardId, statusIds, resolvedTeamId);

  const handleBoardDeleted = useCallback(() => {
    void navigate(resolvedTeamId ? `/teams/${resolvedTeamId}` : '/', {
      replace: true,
      state: { noticeKey: 'boardDeleted' },
    });
  }, [navigate, resolvedTeamId]);

  const handleBoardUnavailable = useCallback(() => {
    void navigate(resolvedTeamId ? `/teams/${resolvedTeamId}` : '/', {
      replace: true,
      state: { noticeKey: 'boardUnavailable' },
    });
  }, [navigate, resolvedTeamId]);

  const realtimeStatus = useBoardEvents({
    boardId: board && (!teamId || board.teamId === teamId) ? board.id : undefined,
    teamId: resolvedTeamId,
    activeTaskId: taskId,
    isDragging: isDraggingCard || moveTask.isPending,
    onBoardDeleted: handleBoardDeleted,
    onBoardUnavailable: handleBoardUnavailable,
  });

  function handleViewChange(nextView: BoardViewMode) {
    setSearchParams((prev) => updateBoardSearchParams(prev, { view: nextView }), {
      replace: true,
    });
  }

  function handleFiltersChange(patch: Partial<BoardFilterState>) {
    setSearchParams((prev) => updateBoardSearchParams(prev, { filters: patch }), {
      replace: true,
    });
  }

  function handleToggleMine() {
    setSearchParams((prev) => updateBoardSearchParams(prev, { mine: !mine }), {
      replace: true,
    });
  }

  function handleClearAllFilters() {
    setSearchParams(
      (prev) =>
        updateBoardSearchParams(prev, {
          filters: EMPTY_BOARD_FILTERS,
          mine: false,
        }),
      { replace: true },
    );
  }

  function handleOpenTask(nextTaskId: string) {
    setSearchParams((prev) => updateBoardSearchParams(prev, { taskId: nextTaskId }));
  }

  function handleCloseTask() {
    setSearchParams((prev) => updateBoardSearchParams(prev, { taskId: null }), {
      replace: true,
    });
  }

  if (isBoardPending) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-9 w-56 max-w-full" />
          <Skeleton className="h-9 w-48 max-w-full" />
        </div>
        <Skeleton className="h-14 w-full rounded-xl" />
        {view === 'list' ? (
          <div className="border-border bg-card space-y-3 rounded-xl border p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-2">
            <Skeleton className="h-80 w-76 shrink-0 rounded-xl" />
            <Skeleton className="h-80 w-76 shrink-0 rounded-xl" />
            <Skeleton className="h-80 w-76 shrink-0 rounded-xl" />
          </div>
        )}
      </div>
    );
  }

  if (isBoardError || !board || (teamId && board.teamId !== teamId)) {
    if (
      (boardError instanceof ApiError && boardError.status === 404) ||
      (board && teamId && board.teamId !== teamId)
    ) {
      return (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-base font-semibold">
                {t('boards.workspace.notFoundTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('boards.workspace.notFoundDescription')}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to={resolvedTeamId ? `/teams/${resolvedTeamId}` : '/'}>
                {t('boards.workspace.backToTeam')}
              </Link>
            </Button>
          </CardContent>
        </Card>
      );
    }

    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center" role="alert">
          <p className="text-muted-foreground text-sm">
            {translateApiError(boardError, t).message}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refetchBoard()}
            disabled={isRefetchingBoard}
          >
            {t('common.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const taskList = tasks ?? [];
  const memberList = members ?? [];
  const listViewTasks =
    mine && currentUser
      ? taskList.filter((task) => task.assignee?.id === currentUser.id)
      : taskList;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-foreground truncate text-2xl font-semibold tracking-tight">
              {board.name}
            </h1>
            {(realtimeStatus === 'live' || realtimeStatus === 'reconnecting') && (
              <span
                role="status"
                aria-live="polite"
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                  realtimeStatus === 'live'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    realtimeStatus === 'live'
                      ? 'bg-emerald-500'
                      : 'animate-pulse bg-amber-500',
                  )}
                />
                <span aria-hidden="true">
                  {realtimeStatus === 'live'
                    ? t('boards.realtime.live')
                    : t('boards.realtime.reconnecting')}
                </span>
                <span className="sr-only">
                  {realtimeStatus === 'live'
                    ? t('boards.realtime.liveStatusLabel')
                    : t('boards.realtime.reconnectingStatusLabel')}
                </span>
              </span>
            )}
          </div>
          {board.description && (
            <p className="text-muted-foreground line-clamp-2 max-w-2xl text-sm">
              {board.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View mode toggle */}
          <div
            role="group"
            aria-label={t('boards.workspace.viewSwitcherLabel')}
            className="border-border bg-muted/60 inline-flex items-center rounded-lg border p-0.5"
          >
            <button
              type="button"
              aria-pressed={view === 'board'}
              onClick={() => handleViewChange('board')}
              className={cn(
                'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                view === 'board'
                  ? 'bg-card text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('boards.workspace.viewBoard')}</span>
            </button>
            <button
              type="button"
              aria-pressed={view === 'list'}
              onClick={() => handleViewChange('list')}
              className={cn(
                'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                view === 'list'
                  ? 'bg-card text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('boards.workspace.viewList')}</span>
            </button>
          </div>

          <Button asChild variant="outline" size="sm" className="h-9">
            <Link to={`/teams/${resolvedTeamId}/boards/${board.id}/settings`}>
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('boards.workspace.settings')}</span>
            </Link>
          </Button>

          <Button
            type="button"
            size="sm"
            className="h-9"
            onClick={() => setCreateTaskOpen(true)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t('boards.workspace.newTask')}</span>
          </Button>
        </div>
      </div>

      <BoardFilterBar
        filters={filters}
        mine={mine}
        statuses={board.statuses}
        labels={board.labels}
        members={memberList}
        onChange={handleFiltersChange}
        onToggleMine={handleToggleMine}
        onClearAll={handleClearAllFilters}
      />

      {isTasksPending ? (
        view === 'list' ? (
          <div className="border-border bg-card space-y-3 rounded-xl border p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-2">
            <Skeleton className="h-72 w-76 shrink-0 rounded-xl" />
            <Skeleton className="h-72 w-76 shrink-0 rounded-xl" />
            <Skeleton className="h-72 w-76 shrink-0 rounded-xl" />
          </div>
        )
      ) : isTasksError ? (
        <Card>
          <CardContent
            className="flex flex-col items-center gap-3 p-8 text-center"
            role="alert"
          >
            <p className="text-muted-foreground text-sm">
              {translateApiError(tasksError, t).message}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetchTasks()}
            >
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      ) : view === 'list' ? (
        <BoardListView
          boardId={board.id}
          teamId={resolvedTeamId}
          statuses={board.statuses}
          tasks={listViewTasks}
          hasFilters={hasActiveFilters(filters) || mine}
          onClearFilters={handleClearAllFilters}
          onCreateTask={() => setCreateTaskOpen(true)}
          onSelectTask={handleOpenTask}
        />
      ) : (
        <KanbanView
          key={board.id}
          boardId={board.id}
          teamId={resolvedTeamId}
          statuses={board.statuses}
          tasks={taskList}
          hasFilters={hasActiveFilters(filters)}
          onlyMine={mine}
          currentUserId={currentUser?.id}
          moveError={moveTask.error}
          isCreatingTask={createTask.isPending}
          onClearFilters={handleClearAllFilters}
          onDismissMoveError={() => moveTask.reset()}
          onSelectTask={handleOpenTask}
          onMoveTask={(move) => {
            moveTask.reset();
            moveTask.mutate(move);
          }}
          onDraggingChange={setIsDraggingCard}
          onQuickCreate={(statusId, title, onSuccess) => {
            createTask.mutate(
              {
                title,
                statusId,
                priority: 'MEDIUM',
                ...(mine && currentUser ? { assigneeId: currentUser.id } : {}),
              },
              {
                onSuccess: () => onSuccess(),
              },
            );
          }}
        />
      )}

      <CreateTaskDialog
        open={createTaskOpen}
        onOpenChange={setCreateTaskOpen}
        boardId={board.id}
        teamId={resolvedTeamId}
        statuses={board.statuses}
        labels={board.labels}
        members={memberList}
        defaultAssigneeId={mine ? currentUser?.id : undefined}
      />

      <TaskDetailDrawer
        taskId={taskId}
        boardId={board.id}
        teamId={resolvedTeamId}
        myRole={team?.myRole}
        statuses={board.statuses}
        labels={board.labels}
        members={memberList}
        onClose={handleCloseTask}
        onSelectTask={handleOpenTask}
      />
    </div>
  );
}

export default BoardPage;
