import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Announcements,
  closestCorners,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { ChevronsLeft, ChevronsRight, Filter, Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaskSummary } from '@/features/tasks/api/tasksApi';
import { getTaskPagePath } from '@/features/tasks/lib/taskRoutes';
import { translateApiError } from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import type { Status, StatusCategory } from '../api/boardsApi';
import {
  getCollapsedColumnIds,
  setCollapsedColumnIds,
} from '../lib/collapsedColumnsStorage';
import {
  applyOptimisticTaskMove,
  computeKanbanMoveFromVisibleDrop,
  groupTasksByStatus,
  isOldFinishedTask,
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
  boardId: string;
  teamId?: string;
  status: Status;
  tasks: TaskSummary[];
  totalCount: number;
  hiddenOldCount: number;
  oldDoneCount: number;
  showingOld: boolean;
  collapsed: boolean;
  dragDisabled: boolean;
  isCreatingTask: boolean;
  onToggleCollapsed: () => void;
  onToggleShowOld: () => void;
  onSelectTask: (taskId: string) => void;
  onQuickCreate: (statusId: string, title: string, onSuccess: () => void) => void;
}

function KanbanColumn({
  boardId,
  teamId,
  status,
  tasks,
  totalCount,
  hiddenOldCount,
  oldDoneCount,
  showingOld,
  collapsed,
  dragDisabled,
  isCreatingTask,
  onToggleCollapsed,
  onToggleShowOld,
  onSelectTask,
  onQuickCreate,
}: KanbanColumnProps) {
  const { t } = useTranslation();
  const [composerOpen, setComposerOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const collapseButtonRef = useRef<HTMLButtonElement | null>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const prevComposerOpenRef = useRef(false);
  const shouldRestoreFocusRef = useRef(false);

  const { setNodeRef, isOver } = useDroppable({
    id: `column:${status.id}`,
    disabled: dragDisabled,
  });

  useEffect(() => {
    if (composerOpen && !prevComposerOpenRef.current && !collapsed) {
      composerInputRef.current?.focus();
    }
    prevComposerOpenRef.current = composerOpen;
  }, [composerOpen, collapsed]);

  useEffect(() => {
    if (!shouldRestoreFocusRef.current) {
      return;
    }
    shouldRestoreFocusRef.current = false;
    const target = collapsed ? expandButtonRef.current : collapseButtonRef.current;
    target?.focus({ preventScroll: true });
  }, [collapsed]);

  function handleToggleClick() {
    shouldRestoreFocusRef.current = true;
    onToggleCollapsed();
  }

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

  if (collapsed) {
    const expandLabel = t('boards.kanban.expandColumn', {
      status: status.name,
      count: totalCount,
    });

    return (
      <section
        ref={setNodeRef}
        aria-label={t('boards.kanban.columnRegion', { status: status.name })}
        data-status-id={status.id}
        className={cn(
          'border-border/80 bg-muted/45 flex min-h-[12rem] w-12 shrink-0 flex-col self-stretch rounded-xl border transition-colors',
          isOver && 'border-primary/45 bg-accent/25',
        )}
      >
        <button
          ref={expandButtonRef}
          type="button"
          aria-expanded={false}
          aria-label={expandLabel}
          title={expandLabel}
          onClick={handleToggleClick}
          className="focus-visible:ring-ring hover:bg-muted/70 flex h-full w-full flex-1 cursor-pointer flex-col items-center justify-start gap-2.5 rounded-xl px-1.5 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <ChevronsRight
            className="text-muted-foreground h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          {/* Count rendered through CSS: the aria-label already states it, and WCAG 2.5.3 requires the
              accessible name to contain the visible text in the same order. */}
          <span
            aria-hidden="true"
            data-count={totalCount}
            className="bg-card text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums before:content-[attr(data-count)]"
          />
          <span
            className={cn(
              'h-2 w-2 shrink-0 rounded-full',
              CATEGORY_DOT_CLASS[status.category],
            )}
            aria-hidden="true"
          />
          <span className="text-foreground max-h-48 overflow-hidden text-xs font-semibold tracking-wide text-ellipsis whitespace-nowrap uppercase [writing-mode:vertical-rl]">
            {status.name}
          </span>
        </button>
      </section>
    );
  }

  const collapseLabel = t('boards.kanban.collapseColumn', { status: status.name });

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
        <div className="flex shrink-0 items-center gap-1">
          <span className="bg-card text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums">
            {totalCount}
          </span>
          <Button
            ref={collapseButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:bg-card hover:text-foreground h-6 w-6"
            aria-label={collapseLabel}
            title={collapseLabel}
            aria-expanded={true}
            onClick={handleToggleClick}
          >
            <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div
        ref={setNodeRef}
        className="flex min-h-[6rem] flex-1 flex-col gap-2.5 px-2.5 pb-2.5"
      >
        <SortableContext
          items={tasks.map((task) => task.id)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.length === 0 && hiddenOldCount === 0 ? (
            <div className="border-border/80 text-muted-foreground flex flex-1 items-center justify-center rounded-lg border border-dashed px-3 py-6 text-center text-xs">
              {t('boards.kanban.emptyColumn')}
            </div>
          ) : (
            tasks.map((task) => (
              <SortableKanbanCard
                key={task.id}
                task={task}
                statusCategory={status.category}
                taskPageHref={
                  teamId ? getTaskPagePath(teamId, boardId, task.id) : undefined
                }
                dragDisabled={dragDisabled}
                onSelect={onSelectTask}
              />
            ))
          )}
        </SortableContext>

        {hiddenOldCount > 0 && !showingOld && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleShowOld}
            className="border-border/80 text-muted-foreground hover:bg-card hover:text-foreground h-8 w-full border border-dashed text-xs"
          >
            {t('boards.kanban.showOldDone', { count: hiddenOldCount })}
          </Button>
        )}

        {oldDoneCount > 0 && showingOld && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleShowOld}
            className="text-muted-foreground hover:bg-card hover:text-foreground h-8 w-full text-xs"
          >
            {t('boards.kanban.hideOldDone')}
          </Button>
        )}
      </div>

      <footer className="border-border/60 border-t p-2.5">
        {composerOpen ? (
          <form onSubmit={handleSubmit} className="space-y-2">
            <Input
              ref={composerInputRef}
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
  boardId: string;
  teamId?: string;
  statuses: Status[];
  tasks: TaskSummary[];
  hasFilters?: boolean;
  onlyMine?: boolean;
  currentUserId?: string;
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
  boardId,
  teamId,
  statuses,
  tasks,
  hasFilters = false,
  onlyMine = false,
  currentUserId,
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
  const [droppedPreview, setDroppedPreview] = useState<{
    base: TaskSummary[];
    result: TaskSummary[];
  } | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set(getCollapsedColumnIds(boardId)),
  );
  const [expandedOldColumnIds, setExpandedOldColumnIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [renderNowMs] = useState(() => Date.now());

  useEffect(() => {
    return () => {
      onDraggingChange?.(false);
    };
  }, [onDraggingChange]);

  const sensors = useSensors(
    // The whole card is draggable: a mouse needs a small move (so clicks still open the task)
    // and touch needs a short press (so swiping still scrolls the board).
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const statusIds = useMemo(() => statuses.map((s) => s.id), [statuses]);
  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);

  const handleToggleColumn = useCallback(
    (statusId: string) => {
      setCollapsedIds((prev) => {
        const validStatusIds = new Set(statusIds);
        const next = new Set<string>();
        for (const id of prev) {
          if (validStatusIds.has(id)) {
            next.add(id);
          }
        }
        if (next.has(statusId)) {
          next.delete(statusId);
        } else if (validStatusIds.has(statusId)) {
          next.add(statusId);
        }
        setCollapsedColumnIds(boardId, next);
        return next;
      });
    },
    [boardId, statusIds],
  );

  const handleToggleShowOld = useCallback((statusId: string) => {
    setExpandedOldColumnIds((prev) => {
      const next = new Set(prev);
      if (next.has(statusId)) {
        next.delete(statusId);
      } else {
        next.add(statusId);
      }
      return next;
    });
  }, []);

  const collisionDetection: CollisionDetection = useCallback(
    (args) => {
      if (args.pointerCoordinates && collapsedIds.size > 0) {
        const collapsedContainers = args.droppableContainers.filter((container) => {
          const id = String(container.id);
          return id.startsWith('column:') && collapsedIds.has(id.slice('column:'.length));
        });
        if (collapsedContainers.length > 0) {
          const pointerHits = pointerWithin({
            ...args,
            droppableContainers: collapsedContainers,
          });
          if (pointerHits.length > 0) {
            return pointerHits;
          }
        }
      }
      return closestCorners(args);
    },
    [collapsedIds],
  );

  // The optimistic cache update lands a moment after the drop. Until `tasks` changes, keep showing
  // the dropped order; otherwise the card flashes in its old column and the drop animation flies there.
  if (droppedPreview && droppedPreview.base !== tasks) {
    setDroppedPreview(null);
  }
  const settledTasks = droppedPreview?.base === tasks ? droppedPreview.result : tasks;
  const fullBoardTasks = dragTasks ?? settledTasks;
  const fullColumns = groupTasksByStatus(fullBoardTasks, statusIds);

  const computeColumnView = useCallback(
    (sourceTasks: readonly TaskSummary[], draggedId: string | null) => {
      const grouped = groupTasksByStatus(sourceTasks, statusIds);
      const visibleIds = new Set<string>();
      const byStatus: Record<
        string,
        {
          visibleTasks: TaskSummary[];
          totalCount: number;
          hiddenOldCount: number;
          oldDoneCount: number;
        }
      > = {};

      for (const status of statuses) {
        const rawCol = grouped[status.id] ?? [];
        const mineCol =
          onlyMine && currentUserId
            ? rawCol.filter(
                (task) => task.assignee?.id === currentUserId || task.id === draggedId,
              )
            : rawCol;

        const hideOld =
          !hasFilters &&
          status.category === 'DONE' &&
          !expandedOldColumnIds.has(status.id);

        let oldDoneCount = 0;
        let hiddenOldCount = 0;
        const visibleTasks: TaskSummary[] = [];

        for (const task of mineCol) {
          const isOld =
            !hasFilters && isOldFinishedTask(task, status.category, renderNowMs);
          if (isOld) {
            oldDoneCount += 1;
          }
          if (hideOld && isOld && task.id !== draggedId) {
            hiddenOldCount += 1;
            continue;
          }
          visibleTasks.push(task);
          visibleIds.add(task.id);
        }

        byStatus[status.id] = {
          visibleTasks,
          totalCount: mineCol.length,
          hiddenOldCount,
          oldDoneCount,
        };
      }

      return { byStatus, visibleIds };
    },
    [
      currentUserId,
      expandedOldColumnIds,
      hasFilters,
      onlyMine,
      renderNowMs,
      statusIds,
      statuses,
    ],
  );

  const columnView = computeColumnView(fullBoardTasks, activeTaskId);
  const activeTask = activeTaskId
    ? fullBoardTasks.find((task) => task.id === activeTaskId)
    : undefined;
  const activeTaskStatus = activeTask ? statusById.get(activeTask.statusId) : undefined;
  const hasAnyVisibleTask = Object.values(columnView.byStatus).some(
    (col) => col.totalCount > 0,
  );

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

      const { visibleIds } = computeColumnView(base, draggedId);
      const visibleBase = base.filter(
        (item) => item.id === draggedId || visibleIds.has(item.id),
      );

      const isColumnTarget = overId.startsWith('column:');
      const destination = resolveDropDestination(
        visibleBase,
        statusIds,
        draggedId,
        overId,
        insertAfter,
      );
      if (!destination) {
        return current;
      }

      // Do not live-preview into a collapsed column or the dragged card would unmount mid-drag.
      if (collapsedIds.has(destination.targetStatusId)) {
        return current;
      }

      // Only live-preview cross-column transfers in onDragOver;
      // SortableContext already animates same-column previews smoothly.
      if (destination.targetStatusId === activeItem.statusId) {
        return current;
      }

      const move = computeKanbanMoveFromVisibleDrop(
        base,
        visibleIds,
        statusIds,
        draggedId,
        destination.targetStatusId,
        isColumnTarget ? 'end' : destination.targetIndex,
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

    const { visibleIds: previewVisibleIds } = computeColumnView(previewTasks, draggedId);
    const visiblePreviewTasks = previewTasks.filter(
      (item) => item.id === draggedId || previewVisibleIds.has(item.id),
    );
    const { visibleIds: baseVisibleIds } = computeColumnView(tasks, draggedId);

    let targetStatusId: string;
    let visibleTargetIndex: number | 'end';

    if (overId.startsWith('column:')) {
      const destId = overId.slice('column:'.length);
      if (!statusIds.includes(destId)) {
        return;
      }
      targetStatusId = destId;
      visibleTargetIndex = 'end';
    } else if (draggedId === overId) {
      targetStatusId = previewTask.statusId;
      const visibleCol =
        groupTasksByStatus(visiblePreviewTasks, statusIds)[previewTask.statusId] ?? [];
      visibleTargetIndex = visibleCol.findIndex((item) => item.id === draggedId);
      if (visibleTargetIndex < 0) {
        return;
      }
    } else {
      const destination = resolveDropDestination(
        visiblePreviewTasks,
        statusIds,
        draggedId,
        overId,
        isDroppedBelowMidpoint(event),
      );
      if (!destination || destination.targetIndex < 0) {
        return;
      }
      targetStatusId = destination.targetStatusId;
      visibleTargetIndex = destination.targetIndex;
    }

    const move = computeKanbanMoveFromVisibleDrop(
      tasks,
      baseVisibleIds,
      statusIds,
      draggedId,
      targetStatusId,
      visibleTargetIndex,
    );
    if (!move) {
      return;
    }

    setDroppedPreview({
      base: tasks,
      result: applyOptimisticTaskMove(tasks, statusIds, move),
    });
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

      {(hasFilters && tasks.length === 0) || (onlyMine && !hasAnyVisibleTask) ? (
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
          collisionDetection={collisionDetection}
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
            {statuses.map((status) => {
              const colInfo = columnView.byStatus[status.id] ?? {
                visibleTasks: fullColumns[status.id] ?? [],
                totalCount: (fullColumns[status.id] ?? []).length,
                hiddenOldCount: 0,
                oldDoneCount: 0,
              };
              return (
                <KanbanColumn
                  key={status.id}
                  boardId={boardId}
                  teamId={teamId}
                  status={status}
                  tasks={colInfo.visibleTasks}
                  totalCount={colInfo.totalCount}
                  hiddenOldCount={colInfo.hiddenOldCount}
                  oldDoneCount={colInfo.oldDoneCount}
                  showingOld={expandedOldColumnIds.has(status.id)}
                  collapsed={collapsedIds.has(status.id)}
                  dragDisabled={hasFilters}
                  isCreatingTask={isCreatingTask}
                  onToggleCollapsed={() => handleToggleColumn(status.id)}
                  onToggleShowOld={() => handleToggleShowOld(status.id)}
                  onSelectTask={onSelectTask}
                  onQuickCreate={onQuickCreate}
                />
              );
            })}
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
