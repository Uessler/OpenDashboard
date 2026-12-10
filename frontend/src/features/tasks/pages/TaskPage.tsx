import { useCallback, useEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { useBoard } from '@/features/boards/api/boardsApi';
import { useBoardEvents } from '@/features/boards/hooks/useBoardEvents';
import { useTeam, useTeamMembers } from '@/features/teams/api/teamsApi';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import { Skeleton } from '@/shared/ui/skeleton';
import { useTask } from '../api/tasksApi';
import { TaskEditorBody } from '../components/TaskEditorBody';
import { useTaskConflict } from '../hooks/useTaskConflict';
import { getTaskPagePath } from '../lib/taskRoutes';

export function TaskPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { teamId, boardId, taskId } = useParams<{
    teamId: string;
    boardId: string;
    taskId: string;
  }>();

  const pageTopRef = useRef<HTMLDivElement | null>(null);
  const previousTaskIdRef = useRef<string | undefined>(undefined);
  const originalDocumentTitleRef = useRef<string | null>(null);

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
  const {
    data: task,
    isPending: isTaskPending,
    isError: isTaskError,
    error: taskError,
    refetch: refetchTask,
    isFetching: isRefetchingTask,
  } = useTask(taskId);

  const resolvedTeamId = teamId ?? board?.teamId ?? '';
  const isBoardNotFound = boardError instanceof ApiError && boardError.status === 404;
  const isTaskNotFound = taskError instanceof ApiError && taskError.status === 404;
  const isBoardMismatch = Boolean(board && teamId && board.teamId !== teamId);
  const isTaskMismatch = Boolean(
    task &&
    ((board && task.boardId !== board.id) || (boardId && task.boardId !== boardId)),
  );
  const isNotFound =
    isBoardNotFound || isTaskNotFound || isBoardMismatch || isTaskMismatch;
  const hasValidContext = Boolean(
    !isNotFound && !isBoardError && !isTaskError && board && task,
  );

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
    boardId: hasValidContext ? board?.id : undefined,
    teamId: resolvedTeamId || undefined,
    activeTaskId: hasValidContext ? task?.id : null,
    onBoardDeleted: handleBoardDeleted,
    onBoardUnavailable: handleBoardUnavailable,
  });

  const {
    activeConflict,
    syncToken,
    isReloadingConflict,
    handleConflict,
    handleReload,
    clearConflict,
  } = useTaskConflict({
    taskId,
    boardId: board?.id ?? boardId,
    refetchTask,
  });

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    if (originalDocumentTitleRef.current === null) {
      originalDocumentTitleRef.current = document.title;
    }
    return () => {
      if (originalDocumentTitleRef.current !== null) {
        document.title = originalDocumentTitleRef.current;
        originalDocumentTitleRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || !hasValidContext || !task) {
      return;
    }
    if (originalDocumentTitleRef.current === null) {
      originalDocumentTitleRef.current = document.title;
    }
    document.title = t('tasks.fullPage.documentTitle', {
      number: task.number,
      title: task.title,
      appName: t('app.name'),
    });
  }, [hasValidContext, t, task]);

  useEffect(() => {
    if (previousTaskIdRef.current !== undefined && previousTaskIdRef.current !== taskId) {
      try {
        window.scrollTo?.({ top: 0 });
      } catch {
        // Ignore unsupported scrollTo in non-browser environments.
      }
      pageTopRef.current?.focus({ preventScroll: true });
    }
    previousTaskIdRef.current = taskId;
  }, [taskId]);

  if (isBoardPending || isTaskPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-5 w-48 max-w-full" />
        <Skeleton className="h-10 w-2/3 max-w-xl" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-6">
            <Skeleton className="h-36 w-full rounded-xl" />
            <Skeleton className="h-28 w-full rounded-xl" />
            <Skeleton className="h-44 w-full rounded-xl" />
          </div>
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (isNotFound) {
    const canReturnToBoard = Boolean(
      board && !isBoardNotFound && !isBoardMismatch && resolvedTeamId,
    );
    const backHref = canReturnToBoard
      ? `/teams/${resolvedTeamId}/boards/${board!.id}`
      : resolvedTeamId
        ? `/teams/${resolvedTeamId}`
        : '/';
    const backLabel = canReturnToBoard
      ? t('tasks.fullPage.backToBoard')
      : t('tasks.fullPage.backToTeam');

    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center">
          <div className="space-y-1.5">
            <h1 className="text-foreground text-base font-semibold">
              {t('tasks.fullPage.notFoundTitle')}
            </h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t('tasks.fullPage.notFoundDescription')}
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to={backHref}>{backLabel}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (isBoardError || isTaskError || !board || !task) {
    const activeError = taskError ?? boardError;
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center" role="alert">
          <p className="text-muted-foreground text-sm">
            {translateApiError(activeError, t).message}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (isBoardError || !board) {
                void refetchBoard();
              }
              if (isTaskError || !task) {
                void refetchTask();
              }
            }}
            disabled={isRefetchingBoard || isRefetchingTask}
          >
            {t('common.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const canDelete = Boolean(
    currentUser?.id === task.creatorId ||
    team?.myRole === 'OWNER' ||
    team?.myRole === 'ADMIN',
  );
  const boardPath = `/teams/${resolvedTeamId}/boards/${board.id}`;
  const memberList = members ?? [];

  function handleSelectTask(nextTaskId: string) {
    clearConflict();
    void navigate(getTaskPagePath(resolvedTeamId, board!.id, nextTaskId));
  }

  function handleDeleted() {
    clearConflict();
    void navigate(boardPath, { replace: true });
  }

  return (
    <>
      <div
        ref={pageTopRef}
        tabIndex={-1}
        className="min-w-0 space-y-5 focus:outline-none"
      >
        <h1 className="sr-only">
          {t('tasks.fullPage.heading', { number: task.number, title: task.title })}
        </h1>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label={t('tasks.fullPage.breadcrumbLabel')} className="min-w-0">
            <ol className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm">
              <li className="min-w-0">
                <Link
                  to={boardPath}
                  className="hover:text-foreground focus-visible:ring-ring block max-w-[16rem] truncate rounded-sm font-medium transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none sm:max-w-xs"
                >
                  {board.name}
                </Link>
              </li>

              {task.parent && (
                <>
                  <li aria-hidden="true" className="flex items-center">
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                  </li>
                  <li className="min-w-0">
                    <Link
                      to={getTaskPagePath(resolvedTeamId, board.id, task.parent.id)}
                      onClick={() => clearConflict()}
                      className="hover:text-foreground focus-visible:ring-ring inline-flex max-w-[16rem] items-center gap-1 rounded-sm transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none sm:max-w-xs"
                    >
                      <span className="shrink-0 font-mono text-xs tabular-nums">
                        #{task.parent.number}
                      </span>{' '}
                      <span className="truncate">{task.parent.title}</span>
                    </Link>
                  </li>
                </>
              )}

              <li aria-hidden="true" className="flex items-center">
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </li>
              <li>
                <span
                  aria-current="page"
                  className="text-foreground font-mono text-xs font-semibold tabular-nums"
                >
                  #{task.number}
                </span>
              </li>
            </ol>
          </nav>

          {(realtimeStatus === 'live' || realtimeStatus === 'reconnecting') && (
            <span
              role="status"
              aria-live="polite"
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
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

        <TaskEditorBody
          key={`${task.id}:${syncToken}`}
          layout="page"
          task={task}
          boardId={board.id}
          teamId={resolvedTeamId}
          currentUserId={currentUser?.id}
          myRole={team?.myRole}
          canDelete={canDelete}
          statuses={board.statuses}
          labels={board.labels}
          members={memberList}
          hasConflictOpen={Boolean(activeConflict)}
          onConflict={handleConflict}
          onReload={() => void handleReload()}
          onDeleted={handleDeleted}
          onSelectTask={handleSelectTask}
        />
      </div>

      <ConflictDialog
        open={Boolean(activeConflict)}
        attemptedValue={activeConflict?.attemptedValue ?? ''}
        description={activeConflict?.message}
        isReloading={isReloadingConflict}
        onCancel={clearConflict}
        onReload={() => void handleReload()}
      />
    </>
  );
}

export default TaskPage;
