import { ArrowLeft, Maximize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import type { Label, Status } from '@/features/boards/api/boardsApi';
import type { Member, TeamRole } from '@/features/teams/api/teamsApi';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/sheet';
import { Skeleton } from '@/shared/ui/skeleton';
import { useTask } from '../api/tasksApi';
import { useTaskConflict } from '../hooks/useTaskConflict';
import { getTaskPagePath } from '../lib/taskRoutes';
import { TaskEditorBody } from './TaskEditorBody';

interface TaskDetailDrawerProps {
  taskId: string | null;
  boardId: string;
  teamId?: string;
  myRole?: TeamRole;
  statuses: Status[];
  labels: Label[];
  members: Member[];
  onClose: () => void;
  onSelectTask: (taskId: string) => void;
}

export function TaskDetailDrawer({
  taskId,
  boardId,
  teamId,
  myRole,
  statuses,
  labels,
  members,
  onClose,
  onSelectTask,
}: TaskDetailDrawerProps) {
  const { t } = useTranslation();
  const { data: currentUser } = useCurrentUser();
  const { data: task, isPending, isError, error, refetch, isFetching } = useTask(taskId);

  const {
    activeConflict,
    syncToken,
    isReloadingConflict,
    handleConflict,
    handleReload,
    clearConflict,
  } = useTaskConflict({
    taskId,
    boardId,
    refetchTask: refetch,
  });

  const canDelete = Boolean(
    task &&
    (currentUser?.id === task.creatorId || myRole === 'OWNER' || myRole === 'ADMIN'),
  );

  const taskPageHref =
    task && teamId ? getTaskPagePath(teamId, boardId, task.id) : undefined;

  return (
    <>
      <Sheet
        open={Boolean(taskId)}
        onOpenChange={(open) => {
          if (!open) {
            clearConflict();
            onClose();
          }
        }}
      >
        <SheetContent
          closeLabel={t('common.close')}
          onEscapeKeyDown={(event) => {
            // Radix listens on the document, before React: an inline edit handles Escape by itself.
            if (
              event.target instanceof Element &&
              event.target.closest('[data-inline-edit]')
            ) {
              event.preventDefault();
            }
          }}
        >
          <SheetHeader>
            {task?.parent && (
              <button
                type="button"
                onClick={() => onSelectTask(task.parent!.id)}
                aria-label={t('tasks.drawer.parentLinkLabel', {
                  number: task.parent.number,
                  title: task.parent.title,
                })}
                className="text-muted-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full cursor-pointer items-center gap-1 self-start rounded-sm text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="shrink-0 font-mono tabular-nums">
                  #{task.parent.number}
                </span>{' '}
                <span className="truncate">{task.parent.title}</span>
              </button>
            )}

            <div className="flex items-start justify-between gap-2">
              <SheetTitle className="min-w-0 flex-1 text-base leading-snug font-semibold tracking-tight">
                {task ? (
                  taskPageHref ? (
                    <Link
                      to={taskPageHref}
                      target="_blank"
                      rel="noopener"
                      className="text-foreground hover:text-primary focus-visible:ring-ring line-clamp-2 inline-block max-w-full rounded-sm hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className="text-muted-foreground mr-1.5 font-mono text-sm font-medium tabular-nums">
                        #{task.number}
                      </span>{' '}
                      <span>{task.title}</span>
                      <span className="sr-only">
                        {t('tasks.fullPage.opensInNewTabSuffix')}
                      </span>
                    </Link>
                  ) : (
                    <span className="line-clamp-2">
                      <span className="text-muted-foreground mr-1.5 font-mono text-sm font-medium tabular-nums">
                        #{task.number}
                      </span>{' '}
                      <span>{task.title}</span>
                    </span>
                  )
                ) : (
                  <span className="text-muted-foreground font-mono text-sm font-medium">
                    {t('tasks.drawer.loading')}
                  </span>
                )}
              </SheetTitle>

              {taskPageHref && (
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-foreground -mt-0.5 h-7 w-7 shrink-0"
                >
                  <Link
                    to={taskPageHref}
                    target="_blank"
                    rel="noopener"
                    aria-label={t('tasks.fullPage.openFullScreen')}
                    title={t('tasks.fullPage.openFullScreen')}
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              )}
            </div>

            <SheetDescription className="sr-only">
              {task ? task.title : t('tasks.drawer.loading')}
            </SheetDescription>
          </SheetHeader>

          {isPending ? (
            <div className="space-y-4 p-6">
              <Skeleton className="h-10 w-full" />
              <div className="grid grid-cols-2 gap-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
              <Skeleton className="h-28 w-full" />
            </div>
          ) : isError || !task ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-muted-foreground text-sm" role="alert">
                {error instanceof ApiError && error.status === 404
                  ? t('tasks.drawer.notFound')
                  : translateApiError(error, t).message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            <TaskEditorBody
              key={`${task.id}:${syncToken}`}
              layout="drawer"
              task={task}
              boardId={boardId}
              teamId={teamId}
              currentUserId={currentUser?.id}
              myRole={myRole}
              canDelete={canDelete}
              statuses={statuses}
              labels={labels}
              members={members}
              hasConflictOpen={Boolean(activeConflict)}
              onConflict={handleConflict}
              onReload={() => void handleReload()}
              onDeleted={() => {
                clearConflict();
                onClose();
              }}
              onSelectTask={onSelectTask}
            />
          )}
        </SheetContent>
      </Sheet>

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
