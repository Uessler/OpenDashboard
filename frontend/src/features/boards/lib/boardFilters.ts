export type BoardViewMode = 'board' | 'list';

export interface BoardFilterState {
  status: string[];
  assignee: string;
  priority: string[];
  label: string[];
  dueBy: string;
  q: string;
}

export interface ParsedBoardUrlState {
  view: BoardViewMode;
  filters: BoardFilterState;
  mine: boolean;
  taskId: string | null;
}

export const EMPTY_BOARD_FILTERS: BoardFilterState = {
  status: [],
  assignee: '',
  priority: [],
  label: [],
  dueBy: '',
  q: '',
};

function dedupeNonEmpty(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function parseBoardSearchParams(
  searchParams: URLSearchParams,
): ParsedBoardUrlState {
  const rawView = searchParams.get('view');
  const view: BoardViewMode = rawView === 'list' ? 'list' : 'board';
  const mine = searchParams.get('mine') === '1';
  const taskId = searchParams.get('task')?.trim() || null;

  return {
    view,
    mine,
    taskId,
    filters: {
      status: dedupeNonEmpty(searchParams.getAll('status')),
      assignee: searchParams.get('assignee')?.trim() ?? '',
      priority: dedupeNonEmpty(searchParams.getAll('priority')),
      label: dedupeNonEmpty(searchParams.getAll('label')),
      dueBy: searchParams.get('dueBy')?.trim() ?? '',
      q: searchParams.get('q') ?? '',
    },
  };
}

export function updateBoardSearchParams(
  current: URLSearchParams,
  patch: {
    view?: BoardViewMode;
    filters?: Partial<BoardFilterState>;
    mine?: boolean;
    taskId?: string | null;
  },
): URLSearchParams {
  const parsed = parseBoardSearchParams(current);
  const nextView = patch.view ?? parsed.view;
  const nextMine = patch.mine !== undefined ? patch.mine : parsed.mine;
  const nextTaskId = patch.taskId !== undefined ? patch.taskId : parsed.taskId;
  const nextFilters: BoardFilterState = {
    ...parsed.filters,
    ...patch.filters,
  };

  const params = new URLSearchParams();
  if (nextView === 'list') {
    params.set('view', 'list');
  }
  if (nextMine) {
    params.set('mine', '1');
  }

  for (const statusId of dedupeNonEmpty(nextFilters.status)) {
    params.append('status', statusId);
  }
  if (nextFilters.assignee.trim()) {
    params.set('assignee', nextFilters.assignee.trim());
  }
  for (const priority of dedupeNonEmpty(nextFilters.priority)) {
    params.append('priority', priority);
  }
  for (const labelId of dedupeNonEmpty(nextFilters.label)) {
    params.append('label', labelId);
  }
  if (nextFilters.dueBy.trim()) {
    params.set('dueBy', nextFilters.dueBy.trim());
  }
  if (nextFilters.q.trim()) {
    params.set('q', nextFilters.q.trim());
  }
  if (nextTaskId) {
    params.set('task', nextTaskId);
  }

  return params;
}

export function countActiveFilters(filters: BoardFilterState): number {
  let count = 0;
  count += filters.status.length;
  count += filters.priority.length;
  count += filters.label.length;
  if (filters.assignee.trim()) count += 1;
  if (filters.dueBy.trim()) count += 1;
  if (filters.q.trim()) count += 1;
  return count;
}

export function hasActiveFilters(filters: BoardFilterState): boolean {
  return countActiveFilters(filters) > 0;
}

export function serializeBoardFilterKey(filters: BoardFilterState): string {
  return updateBoardSearchParams(new URLSearchParams(), { filters }).toString();
}
