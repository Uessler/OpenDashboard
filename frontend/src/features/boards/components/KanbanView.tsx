import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  type Announcements,
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Filter, Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaskSummary } from '@/features/tasks/api/tasksApi';
import { translateApiError } from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import type { Status, StatusCategory } from '../api/boardsApi';
import {
  applyOptimisticTaskMove,
  computeKanbanMove,
  groupTasksByStatus,
  type KanbanMoveDescriptor,
  resolveDropDestination,
} from '../lib/kanbanMove';
import { KanbanCardContent, SortableKanbanCard } from './KanbanCard';

const CATEGORY_DOT_CLASS: Record<StatusCategory, string> = {
  TODO: 'bg-zinc-400',
  IN_PROGRESS: 'bg-primary',
  DONE: 'bg-emerald-500',
};

interface KanbanColumnProps {
  status: Status;
  tasks: TaskSummary[];
  dragDisabled: boolean;
  isCreatingTask: boolean;
  onSelectTask: (taskId: string) => void;
  onQuickCreate: (statusId: string, title: string, onSuccess: () => void) => void;
}

function KanbanColumn({
  status,
  tasks,
  dragDisabled,
  isCreatingTask,
  onSelectTask,
  onQuickCreate,
}: KanbanColumnProps) {
  const { t } = useTranslation();
  const [composerOpen, setComposerOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');

  const { setNodeRef, isOver } = useDroppable({
    id: `column:${status.id}`,
    disabled: dragDisabled,
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) {
      return;
    }
    onQuickCreate(status.id, trimmed, () => {
      setQuickTitle('');
      setComposerOpen(false);
    });
  }

  return (
    <section
      aria-label={t('boards.kanban.columnRegion', { status: status.name })}
      data-status-id={status.id}
      className={cn(
        'border-border/80 bg-muted/45 flex w-[min(19.5rem,calc(100vw-3rem))] shrink-0 flex-col rounded-xl border transition-colors sm:w-[19.5rem]',
        isOver && 'border-primary/45 bg-accent/25',
      )}
    >
      <header className="flex items-center justify-between gap-2 px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              'h-2 w-2 shrink-0 rounded-full',
              CATEGORY_DOT_CLASS[status.category],
            )}
            aria-hidden="true"
          />
          <h2 className="text-foreground truncate text-xs font-semibold tracking-wide uppercase">
            {status.name}
          </h2>
        </div>
        <span className="bg-card text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums">
          {tasks.length}
        </span>
      </header>

      <div
        ref={setNodeRef}
        className="flex min-h-[6rem] flex-1 flex-col gap-2.5 px-2.5 pb-2.5"
      >
        <SortableContext
          items={tasks.map((task) => task.id)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.length === 0 ? (
            <div className="border-border/80 text-muted-foreground flex flex-1 items-center justify-center rounded-lg border border-dashed px-3 py-6 text-center text-xs">
              {t('boards.kanban.emptyColumn')}
            </div>
          ) : (
            tasks.map((task) => (
              <SortableKanbanCard
                key={task.id}
                task={task}
                statusCategory={status.category}
                dragDisabled={dragDisabled}
                onSelect={onSelectTask}
              />
            ))
          )}
        </SortableContext>
      </div>

      <footer className="border-border/60 border-t p-2.5">
        {composerOpen ? (
          <form onSubmit={handleSubmit} className="space-y-2">
            <Input
              value={quickTitle}
              onChange={(event) => setQuickTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setComposerOpen(false);
                  setQuickTitle('');
                }
              }}
              maxLength={200}
              placeholder={t('boards.kanban.quickTitlePlaceholder')}
              aria-label={t('boards.kanban.quickTitleLabel', { status: status.name })}
              className="bg-card h-9 text-xs"
              disabled={isCreatingTask}
              autoFocus
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setComposerOpen(false);
                  setQuickTitle('');
                }}
                disabled={isCreatingTask}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isCreatingTask || !quickTitle.trim()}
              >
                {t('boards.kanban.quickSubmit')}
              </Button>
            </div>
          </form>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:bg-card hover:text-foreground w-full justify-start gap-1.5 text-xs"
            onClick={() => setComposerOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('boards.kanban.addTaskButton')}</span>
          </Button>
        )}
      </footer>
    </section>
  );
}

interface KanbanViewProps {
  statuses: Status[];
  tasks: TaskSummary[];
  hasFilters?: boolean;
  moveError: unknown;
  isCreatingTask: boolean;
  onClearFilters?: () => void;
  onDismissMoveError: () => void;
  onSelectTask: (taskId: string) => void;
  onMoveTask: (move: KanbanMoveDescriptor) => void;
  onQuickCreate: (statusId: string, title: string, onSuccess: () => void) => void;
  onDraggingChange?: (isDragging: boolean) => void;
}

function isDroppedBelowMidpoint(event: DragOverEvent | DragEndEvent): boolean {
  const translated = event.active.rect.current.translated;
  const overRect = event.over?.rect;
  if (!translated || !overRect) {
    return false;
  }
  const activeCenterY = translated.top + translated.height / 2;
  const overMidY = overRect.top + overRect.height / 2;
  return activeCenterY > overMidY;
}

export function KanbanView({
  statuses,
  tasks,
  hasFilters = false,
  moveError,
  isCreatingTask,
  onClearFilters,
  onDismissMoveError,
  onSelectTask,
  onMoveTask,
  onQuickCreate,
  onDraggingChange,
}: KanbanViewProps) {
  const { t } = useTranslation();
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [dragTasks, setDragTasks] = useState<TaskSummary[] | null>(null);

  useEffect(() => {
    return () => {
      onDraggingChange?.(false);
    };
  }, [onDraggingChange]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const statusIds = useMemo(() => statuses.map((s) => s.id), [statuses]);
  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);

  const visibleTasks = dragTasks ?? tasks;
  const columns = groupTasksByStatus(visibleTasks, statusIds);
  const activeTask = activeTaskId
    ? visibleTasks.find((task) => task.id === activeTaskId)
    : undefined;
  const activeTaskStatus = activeTask ? statusById.get(activeTask.statusId) : undefined;

  const announcements: Announcements = useMemo(
    () => ({
      onDragStart({ active }) {
        const task = tasks.find((item) => item.id === String(active.id));
        if (!task) return '';
        return t('boards.kanban.dnd.pickedUp', {
          number: task.number,
          title: task.title,
        });
      },
      onDragOver({ active, over }) {
        if (!over) return '';
        const list = dragTasks ?? tasks;
        const task = list.find((item) => item.id === String(active.id));
        if (!task) return '';
        const overId = String(over.id);
        if (overId.startsWith('column:')) {
          const colStatus = statusById.get(overId.slice('column:'.length));
          return t('boards.kanban.dnd.movedOverColumn', {
            number: task.number,
            title: task.title,
            status: colStatus?.name ?? '',
          });
        }
        const overTask = list.find((item) => item.id === overId);
        if (!overTask) return '';
        const colStatus = statusById.get(overTask.statusId);
        return t('boards.kanban.dnd.movedOverCard', {
          number: task.number,
          title: task.title,
          overNumber: overTask.number,
          overTitle: overTask.title,
          status: colStatus?.name ?? '',
        });
      },
      onDragEnd({ active, over }) {
        const list = dragTasks ?? tasks;
        const task = list.find((item) => item.id === String(active.id));
        if (!task) return '';
        if (!over) {
          return t('boards.kanban.dnd.droppedCancelled', {
            number: task.number,
            title: task.title,
          });
        }
        const overId = String(over.id);
        const destStatusId = overId.startsWith('column:')
          ? overId.slice('column:'.length)
          : (list.find((item) => item.id === overId)?.statusId ?? task.statusId);
        const destStatus = statusById.get(destStatusId);
        return t('boards.kanban.dnd.droppedInColumn', {
          number: task.number,
          title: task.title,
          status: destStatus?.name ?? '',
        });
      },
      onDragCancel({ active }) {
        const task = tasks.find((item) => item.id === String(active.id));
        if (!task) return '';
        return t('boards.kanban.dnd.droppedCancelled', {
          number: task.number,
          title: task.title,
        });
      },
    }),
    [dragTasks, statusById, t, tasks],
  );

  function handleDragStart(event: DragStartEvent) {
    if (hasFilters) {
      return;
    }
    setActiveTaskId(String(event.active.id));
    setDragTasks(tasks);
    onDraggingChange?.(true);
  }

  function handleDragOver(event: DragOverEvent) {
    if (hasFilters || !event.over) {
      return;
    }
    const draggedId = String(event.active.id);
    const overId = String(event.over.id);
    if (draggedId === overId) {
      return;
    }

    const insertAfter = isDroppedBelowMidpoint(event);

    setDragTasks((current) => {
      const base = current ?? tasks;
      const activeItem = base.find((item) => item.id === draggedId);
      if (!activeItem) {
        return current;
      }

      const destination = resolveDropDestination(
        base,
        statusIds,
        draggedId,
        overId,
        insertAfter,
      );
      if (!destination) {
        return current;
      }

      // Only live-preview cross-column transfers in onDragOver;
      // SortableContext already animates same-column previews smoothly.
      if (destination.targetStatusId === activeItem.statusId) {
        return current;
      }

      const move = computeKanbanMove(
        base,
        statusIds,
        draggedId,
        destination.targetStatusId,
        destination.targetIndex,
      );
      if (!move) {
        return current;
      }
      return applyOptimisticTaskMove(base, statusIds, move);
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const previewTasks = dragTasks ?? tasks;
    setActiveTaskId(null);
    setDragTasks(null);
    onDraggingChange?.(false);

    if (hasFilters) {
      return;
    }

    const { active, over } = event;
    if (!over) {
      return;
    }

    const draggedId = String(active.id);
    const overId = String(over.id);

    const previewTask = previewTasks.find((item) => item.id === draggedId);
    if (!previewTask) {
      return;
    }

    const destination =
      draggedId === overId
        ? {
            targetStatusId: previewTask.statusId,
            targetIndex: (
              groupTasksByStatus(previewTasks, statusIds)[previewTask.statusId] ?? []
            ).findIndex((item) => item.id === draggedId),
          }
        : resolveDropDestination(
            previewTasks,
            statusIds,
            draggedId,
            overId,
            isDroppedBelowMidpoint(event),
          );

    if (!destination || destination.targetIndex < 0) {
      return;
    }

    const move = computeKanbanMove(
      tasks,
      statusIds,
      draggedId,
      destination.targetStatusId,
      destination.targetIndex,
    );
    if (!move) {
      return;
    }

    onMoveTask(move);
  }

  function handleDragCancel() {
    setActiveTaskId(null);
    setDragTasks(null);
    onDraggingChange?.(false);
  }

  return (
    <div className="space-y-4">
      {hasFilters && (
        <div className="border-border bg-card text-muted-foreground flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Filter className="text-primary h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('boards.kanban.filteredDragHint')}</span>
          </div>
          {onClearFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-primary h-7 px-2 text-xs"
              onClick={onClearFilters}
            >
              {t('boards.filters.clearAll')}
            </Button>
          )}
        </div>
      )}

      {Boolean(moveError) && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm"
        >
          <span>{translateApiError(moveError, t).message}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive h-7 w-7"
            onClick={onDismissMoveError}
            aria-label={t('common.dismiss')}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}

      {hasFilters && tasks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <div className="space-y-1">
              <h2 className="text-foreground text-base font-semibold">
                {t('boards.filters.emptyResultTitle')}
              </h2>
              <p className="text-muted-foreground text-sm">
                {t('boards.filters.emptyResultDescription')}
              </p>
            </div>
            {onClearFilters && (
              <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                {t('boards.filters.clearAll')}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          accessibility={{
            screenReaderInstructions: {
              draggable: t('boards.kanban.dnd.instructions'),
            },
            announcements,
          }}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex w-full items-start gap-4 overflow-x-auto pb-4">
            {statuses.map((status) => (
              <KanbanColumn
                key={status.id}
                status={status}
                tasks={columns[status.id] ?? []}
                dragDisabled={hasFilters}
                isCreatingTask={isCreatingTask}
                onSelectTask={onSelectTask}
                onQuickCreate={onQuickCreate}
              />
            ))}
          </div>

          <DragOverlay>
            {activeTask ? (
              <KanbanCardContent
                task={activeTask}
                statusCategory={activeTaskStatus?.category}
                isOverlay
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}
