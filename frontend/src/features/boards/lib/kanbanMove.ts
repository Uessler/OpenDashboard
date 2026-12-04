export interface MinimalBoardTask {
  id: string;
  statusId: string;
}

export interface KanbanMoveDescriptor {
  taskId: string;
  statusId: string;
  afterTaskId?: string;
  beforeTaskId?: string;
  targetIndex: number;
}

export function groupTasksByStatus<T extends MinimalBoardTask>(
  tasks: readonly T[],
  statusIds: readonly string[],
): Record<string, T[]> {
  const columns: Record<string, T[]> = {};
  for (const statusId of statusIds) {
    columns[statusId] = [];
  }
  for (const task of tasks) {
    const column = columns[task.statusId];
    if (column) {
      column.push(task);
    } else {
      columns[task.statusId] = [task];
    }
  }
  return columns;
}

/**
 * Computes the API move payload (`statusId`, `afterTaskId`, `beforeTaskId`) when moving
 * `activeTaskId` into `targetStatusId` at `targetIndex` (index within the target column
 * AFTER removing `activeTaskId` if it was already in that column).
 *
 * Contract convention:
 * - `afterTaskId`: card directly ABOVE the moved card in the destination column
 * - `beforeTaskId`: card directly BELOW the moved card in the destination column
 * - Both omitted when dropping into an empty column
 *
 * Returns `null` if the drop is a no-op (same status and same position).
 */
export function computeKanbanMove<T extends MinimalBoardTask>(
  tasks: readonly T[],
  statusIds: readonly string[],
  activeTaskId: string,
  targetStatusId: string,
  targetIndex: number,
): KanbanMoveDescriptor | null {
  const activeTask = tasks.find((task) => task.id === activeTaskId);
  if (!activeTask) {
    return null;
  }

  const columns = groupTasksByStatus(tasks, statusIds);
  const sourceColumn = columns[activeTask.statusId] ?? [];
  const originalIndex = sourceColumn.findIndex((task) => task.id === activeTaskId);

  const destinationWithoutActive = (columns[targetStatusId] ?? []).filter(
    (task) => task.id !== activeTaskId,
  );

  const clampedIndex = Math.max(
    0,
    Math.min(targetIndex, destinationWithoutActive.length),
  );

  if (activeTask.statusId === targetStatusId && originalIndex === clampedIndex) {
    return null;
  }

  const cardAbove =
    clampedIndex > 0 ? destinationWithoutActive[clampedIndex - 1] : undefined;
  const cardBelow = destinationWithoutActive[clampedIndex];

  return {
    taskId: activeTaskId,
    statusId: targetStatusId,
    afterTaskId: cardAbove?.id,
    beforeTaskId: cardBelow?.id,
    targetIndex: clampedIndex,
  };
}

/**
 * Resolves the target status and destination index (in the destination column without activeTask)
 * given a dnd-kit drop target (`overId`), where `overId` is either:
 * - a column droppable id (`column:<statusId>`), meaning append at the end of that column, OR
 * - another task card id.
 */
export function resolveDropDestination<T extends MinimalBoardTask>(
  tasks: readonly T[],
  statusIds: readonly string[],
  activeTaskId: string,
  overId: string,
  insertAfterOver = false,
): { targetStatusId: string; targetIndex: number } | null {
  const activeTask = tasks.find((task) => task.id === activeTaskId);
  if (!activeTask) {
    return null;
  }

  const columns = groupTasksByStatus(tasks, statusIds);

  if (overId.startsWith('column:')) {
    const targetStatusId = overId.slice('column:'.length);
    if (!statusIds.includes(targetStatusId)) {
      return null;
    }
    const targetWithoutActive = (columns[targetStatusId] ?? []).filter(
      (task) => task.id !== activeTaskId,
    );
    return {
      targetStatusId,
      targetIndex: targetWithoutActive.length,
    };
  }

  const overTask = tasks.find((task) => task.id === overId);
  if (!overTask) {
    return null;
  }

  const targetStatusId = overTask.statusId;
  const targetColumn = columns[targetStatusId] ?? [];
  const overIndexInFull = targetColumn.findIndex((task) => task.id === overTask.id);
  if (overIndexInFull === -1) {
    return null;
  }

  if (activeTask.statusId === targetStatusId) {
    // Reordering within the same column: moving onto `overTask` places the card
    // at `overTask`'s exact visual index after removing `activeTask`.
    return {
      targetStatusId,
      targetIndex: overIndexInFull,
    };
  }

  // Moving into a different column onto `overTask`: place below `overTask` when
  // dropped past its vertical midpoint, otherwise directly above it.
  return {
    targetStatusId,
    targetIndex: insertAfterOver ? overIndexInFull + 1 : overIndexInFull,
  };
}

export function applyOptimisticTaskMove<T extends MinimalBoardTask>(
  tasks: readonly T[],
  statusIds: readonly string[],
  move: KanbanMoveDescriptor,
): T[] {
  const activeTask = tasks.find((task) => task.id === move.taskId);
  if (!activeTask) {
    return [...tasks];
  }

  const columns = groupTasksByStatus(tasks, statusIds);

  // Remove from original column
  const sourceCol = columns[activeTask.statusId];
  if (sourceCol) {
    columns[activeTask.statusId] = sourceCol.filter((task) => task.id !== move.taskId);
  }

  // Insert into target column with updated statusId
  const destinationCol = [...(columns[move.statusId] ?? [])];
  const clampedIndex = Math.max(0, Math.min(move.targetIndex, destinationCol.length));
  const movedTask: T = { ...activeTask, statusId: move.statusId };
  destinationCol.splice(clampedIndex, 0, movedTask);
  columns[move.statusId] = destinationCol;

  // Flatten back in status order
  const orderedStatusIds = [
    ...statusIds,
    ...Object.keys(columns).filter((id) => !statusIds.includes(id)),
  ];

  const flattened: T[] = [];
  for (const statusId of orderedStatusIds) {
    const col = columns[statusId];
    if (col) {
      flattened.push(...col);
    }
  }
  return flattened;
}
