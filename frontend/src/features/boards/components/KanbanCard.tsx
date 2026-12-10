import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { TaskSummary } from '@/features/tasks/api/tasksApi';
import { TaskCounters } from '@/features/tasks/components/TaskCounters';
import { hasTaskCounters } from '@/features/tasks/lib/taskCounters';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import type { StatusCategory } from '../api/boardsApi';
import { formatLocalDate, isDueDateOverdue } from '../lib/dueDate';
import { LabelPill } from './LabelPill';
import { PriorityBadge } from './PriorityBadge';

interface KanbanCardContentProps {
  task: TaskSummary;
  statusCategory?: StatusCategory;
  taskPageHref?: string;
  isDragging?: boolean;
  isOverlay?: boolean;
  onSelect?: () => void;
  dragHandleProps?: React.ComponentProps<'button'>;
}

export function KanbanCardContent({
  task,
  statusCategory,
  taskPageHref,
  isDragging = false,
  isOverlay = false,
  onSelect,
  dragHandleProps,
}: KanbanCardContentProps) {
  const { t, i18n } = useTranslation();
  const overdue = isDueDateOverdue(task.dueDate, statusCategory);
  const showFooter = Boolean(task.dueDate || task.assignee || hasTaskCounters(task));

  return (
    <article
      className={cn(
        'group border-border bg-card rounded-lg border p-3.5 transition-colors',
        !isDragging && 'hover:border-primary/40',
        isDragging && 'opacity-40',
        isOverlay && 'border-primary/60 shadow-[0_6px_18px_rgb(0_0_0/0.08)]',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {dragHandleProps && (
            <button
              type="button"
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring -ml-1 cursor-grab rounded p-0.5 transition-colors focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing"
              aria-label={t('boards.kanban.moveTaskHandle', {
                number: task.number,
                title: task.title,
              })}
              {...dragHandleProps}
            >
              <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!isOverlay && taskPageHref ? (
            <Link
              to={taskPageHref}
              target="_blank"
              rel="noopener"
              onMouseDown={(event) => event.stopPropagation()}
              onTouchStart={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              aria-label={t('tasks.fullPage.openTaskInNewTab', {
                number: task.number,
                title: task.title,
              })}
              className="text-muted-foreground hover:text-primary focus-visible:ring-ring rounded-xs font-mono text-[11px] font-medium tabular-nums hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              #{task.number}
            </Link>
          ) : (
            <span className="text-muted-foreground font-mono text-[11px] font-medium tabular-nums">
              #{task.number}
            </span>
          )}
          {task.parentNumber !== null && (
            <span
              className="text-muted-foreground font-mono text-[11px] tabular-nums"
              title={t('tasks.counters.subtaskOf', { number: task.parentNumber })}
            >
              <span aria-hidden="true">
                {t('tasks.counters.subtaskBadge', { number: task.parentNumber })}
              </span>
              <span className="sr-only">
                {t('tasks.counters.subtaskOf', { number: task.parentNumber })}
              </span>
            </span>
          )}
        </div>

        {task.priority !== 'MEDIUM' && <PriorityBadge priority={task.priority} compact />}
      </div>

      <button
        type="button"
        onClick={onSelect}
        className="text-foreground hover:text-primary focus-visible:ring-ring mt-2 block w-full cursor-pointer rounded-sm text-left text-sm leading-snug font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none"
      >
        {task.title}
      </button>

      {task.labels.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {task.labels.map((label) => (
            <LabelPill key={label.id} name={label.name} color={label.color} />
          ))}
        </div>
      )}

      {showFooter && (
        <div className="border-border/60 mt-3 flex items-center justify-between gap-2 border-t pt-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {task.dueDate && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
                  overdue ? 'bg-red-50 text-red-700' : 'text-muted-foreground',
                )}
              >
                <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{formatLocalDate(task.dueDate, i18n.language)}</span>
              </span>
            )}
            <TaskCounters task={task} />
          </div>

          {task.assignee && (
            <Avatar className="h-6 w-6 shrink-0" title={task.assignee.name}>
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
          )}
        </div>
      )}
    </article>
  );
}

interface SortableKanbanCardProps {
  task: TaskSummary;
  statusCategory: StatusCategory;
  taskPageHref?: string;
  dragDisabled?: boolean;
  onSelect: (taskId: string) => void;
}

export function SortableKanbanCard({
  task,
  statusCategory,
  taskPageHref,
  dragDisabled = false,
  onSelect,
}: SortableKanbanCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: dragDisabled });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      data-task-id={task.id}
      className={cn(
        !dragDisabled &&
          'cursor-grab touch-manipulation select-none active:cursor-grabbing',
      )}
      {...(dragDisabled ? undefined : listeners)}
    >
      <KanbanCardContent
        task={task}
        statusCategory={statusCategory}
        taskPageHref={taskPageHref}
        isDragging={isDragging}
        onSelect={() => onSelect(task.id)}
        // Mouse and touch drag the whole card; the handle stays as the keyboard activator.
        dragHandleProps={
          dragDisabled ? undefined : { ...attributes, ref: setActivatorNodeRef }
        }
      />
    </div>
  );
}
