import { ListChecks, MessageSquare, Paperclip } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/utils';
import type { TaskSummary } from '../api/tasksApi';
import { hasTaskCounters } from '../lib/taskCounters';

interface TaskCountersProps {
  task: Pick<
    TaskSummary,
    'subtaskCount' | 'subtaskDoneCount' | 'commentCount' | 'attachmentCount'
  >;
  className?: string;
}

export function TaskCounters({ task, className }: TaskCountersProps) {
  const { t } = useTranslation();

  if (!hasTaskCounters(task)) {
    return null;
  }

  const allSubtasksDone =
    task.subtaskCount > 0 && task.subtaskDoneCount === task.subtaskCount;

  const subtasksLabel = t('tasks.counters.subtasks', {
    done: task.subtaskDoneCount,
    total: task.subtaskCount,
  });
  const commentsLabel = t('tasks.counters.comments', { count: task.commentCount });
  const attachmentsLabel = t('tasks.counters.attachments', {
    count: task.attachmentCount,
  });

  return (
    <div
      className={cn(
        'text-muted-foreground inline-flex flex-wrap items-center gap-2 text-[11px] font-medium tabular-nums',
        className,
      )}
    >
      {task.subtaskCount > 0 && (
        <span
          className={cn(
            'inline-flex items-center gap-1',
            allSubtasksDone && 'text-emerald-700',
          )}
          title={subtasksLabel}
        >
          <ListChecks className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span aria-hidden="true">
            {task.subtaskDoneCount}/{task.subtaskCount}
          </span>
          <span className="sr-only">{subtasksLabel}</span>
        </span>
      )}

      {task.commentCount > 0 && (
        <span className="inline-flex items-center gap-1" title={commentsLabel}>
          <MessageSquare className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span aria-hidden="true">{task.commentCount}</span>
          <span className="sr-only">{commentsLabel}</span>
        </span>
      )}

      {task.attachmentCount > 0 && (
        <span className="inline-flex items-center gap-1" title={attachmentsLabel}>
          <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span aria-hidden="true">{task.attachmentCount}</span>
          <span className="sr-only">{attachmentsLabel}</span>
        </span>
      )}
    </div>
  );
}
