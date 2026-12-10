import { type FormEvent, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Status } from '@/features/boards/api/boardsApi';
import { translateApiError } from '@/shared/api/problemDetail';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  type TaskSummary,
  useCreateTask,
  useMoveTask,
  useTaskSubtasks,
} from '../api/tasksApi';

const MAX_TITLE_LENGTH = 200;

interface TaskSubtasksSectionProps {
  taskId: string;
  boardId: string;
  teamId?: string;
  statuses: Status[];
  onSelectTask: (taskId: string) => void;
}

export function TaskSubtasksSection({
  taskId,
  boardId,
  teamId,
  statuses,
  onSelectTask,
}: TaskSubtasksSectionProps) {
  const { t } = useTranslation();
  const [newTitle, setNewTitle] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [movingSubtaskId, setMovingSubtaskId] = useState<string | null>(null);

  const statusIds = useMemo(() => statuses.map((s) => s.id), [statuses]);
  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);
  const firstDoneStatus = useMemo(
    () => statuses.find((s) => s.category === 'DONE'),
    [statuses],
  );
  const reopenTargetStatus = useMemo(
    () =>
      statuses.find((s) => s.category === 'TODO') ??
      statuses.find((s) => s.category !== 'DONE'),
    [statuses],
  );

  const { data: subtasks, isPending, isError, error, refetch } = useTaskSubtasks(taskId);
  const createTask = useCreateTask(boardId, teamId);
  const moveTask = useMoveTask(boardId, statusIds, teamId);

  const list = subtasks ?? [];
  const total = list.length;
  const doneCount = list.filter(
    (item) => statusById.get(item.statusId)?.category === 'DONE',
  ).length;
  const progressPercent = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  function handleCreateSubtask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) {
      return;
    }
    setActionError(null);
    createTask.mutate(
      {
        title: trimmed,
        parentId: taskId,
        priority: 'MEDIUM',
      },
      {
        onSuccess: () => {
          setNewTitle('');
        },
        onError: (err) => {
          setActionError(translateApiError(err, t).message);
        },
      },
    );
  }

  function handleToggleSubtask(subtask: TaskSummary, currentlyDone: boolean) {
    const targetStatus = currentlyDone ? reopenTargetStatus : firstDoneStatus;
    if (!targetStatus) {
      return;
    }
    setActionError(null);
    setMovingSubtaskId(subtask.id);
    moveTask.mutate(
      {
        taskId: subtask.id,
        statusId: targetStatus.id,
        targetIndex: Number.MAX_SAFE_INTEGER,
        parentId: taskId,
      },
      {
        onError: (err) => {
          setActionError(translateApiError(err, t).message);
        },
        onSettled: () => {
          setMovingSubtaskId(null);
        },
      },
    );
  }

  return (
    <section aria-labelledby="task-subtasks-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id="task-subtasks-heading" className="text-foreground text-sm font-semibold">
          {t('tasks.subtasks.title')}
        </h3>
        {total > 0 && (
          <span className="text-muted-foreground text-xs font-medium tabular-nums">
            {t('tasks.subtasks.progress', { done: doneCount, total })}
          </span>
        )}
      </div>

      {total > 0 && (
        <div
          role="progressbar"
          aria-valuenow={doneCount}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-label={t('tasks.subtasks.progressLabel', { done: doneCount, total })}
          className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
        >
          <div
            className="bg-primary h-full rounded-full transition-all duration-200"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      {!firstDoneStatus && total > 0 && (
        <p className="text-muted-foreground text-xs">
          {t('tasks.subtasks.noDoneStatusHint')}
        </p>
      )}

      {!reopenTargetStatus && doneCount > 0 && (
        <p className="text-muted-foreground text-xs">
          {t('tasks.subtasks.noTodoStatusHint')}
        </p>
      )}

      {actionError && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-xs"
        >
          {actionError}
        </div>
      )}

      {isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="border-border flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
        >
          <span className="text-muted-foreground">
            {translateApiError(error, t).message}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : list.length === 0 ? (
        <p className="text-muted-foreground text-xs">{t('tasks.subtasks.empty')}</p>
      ) : (
        <ul className="divide-border/60 border-border divide-y rounded-lg border">
          {list.map((subtask) => {
            const status = statusById.get(subtask.statusId);
            const isDone = status?.category === 'DONE';
            const missingTargetHint = isDone
              ? !reopenTargetStatus
                ? t('tasks.subtasks.noTodoStatusHint')
                : undefined
              : !firstDoneStatus
                ? t('tasks.subtasks.noDoneStatusHint')
                : undefined;
            const checkboxDisabled =
              Boolean(missingTargetHint) || movingSubtaskId === subtask.id;

            return (
              <li
                key={subtask.id}
                className="flex items-center gap-2.5 px-3 py-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={isDone}
                  disabled={checkboxDisabled}
                  title={missingTargetHint}
                  aria-label={
                    isDone
                      ? t('tasks.subtasks.toggleTodoLabel', {
                          number: subtask.number,
                          title: subtask.title,
                        })
                      : t('tasks.subtasks.toggleDoneLabel', {
                          number: subtask.number,
                          title: subtask.title,
                        })
                  }
                  onChange={() => handleToggleSubtask(subtask, isDone)}
                  className="border-input accent-primary focus-visible:ring-ring h-4 w-4 shrink-0 cursor-pointer rounded disabled:cursor-not-allowed disabled:opacity-50"
                />

                <button
                  type="button"
                  onClick={() => onSelectTask(subtask.id)}
                  className="focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 rounded-sm text-left focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span className="text-muted-foreground shrink-0 font-mono text-[11px] tabular-nums">
                    #{subtask.number}
                  </span>{' '}
                  <span
                    className={cn(
                      'truncate text-xs font-medium transition-colors',
                      isDone
                        ? 'text-muted-foreground line-through'
                        : 'text-foreground hover:text-primary',
                    )}
                  >
                    {subtask.title}
                  </span>
                </button>

                {status && (
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    {status.name}
                  </Badge>
                )}

                {subtask.assignee && (
                  <Avatar className="h-5 w-5 shrink-0" title={subtask.assignee.name}>
                    {subtask.assignee.avatarUrl ? (
                      <AvatarImage
                        src={subtask.assignee.avatarUrl}
                        alt={t('auth.menu.avatarAlt', { name: subtask.assignee.name })}
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                    <AvatarFallback className="text-[9px]">
                      {getInitials(subtask.assignee.name)}
                    </AvatarFallback>
                  </Avatar>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={handleCreateSubtask} className="flex items-center gap-2">
        <Input
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          maxLength={MAX_TITLE_LENGTH}
          placeholder={t('tasks.subtasks.inputPlaceholder')}
          aria-label={t('tasks.subtasks.inputLabel')}
          className="h-8 text-xs"
          disabled={createTask.isPending}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="h-8 shrink-0 text-xs"
          disabled={createTask.isPending || !newTitle.trim()}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('tasks.subtasks.addButton')}</span>
        </Button>
      </form>
    </section>
  );
}
