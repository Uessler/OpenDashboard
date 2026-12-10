import type { TFunction } from 'i18next';
import { formatLocalDate, getTodayIsoLocalDate } from '@/features/boards/lib/dueDate';
import {
  formatIsoLocalDate,
  parseStrictIsoDate,
} from '@/features/reports/lib/reportPeriods';
import { normalizeLanguage } from '@/locales/i18n';
import type { HomeActivity, HomeMyTask } from '../api/teamsApi';

export type MyTaskGroupKey = 'overdue' | 'today' | 'next7Days' | 'inProgress' | 'todo';

export const MY_TASK_GROUP_ORDER: readonly MyTaskGroupKey[] = [
  'overdue',
  'today',
  'next7Days',
  'inProgress',
  'todo',
] as const;

export interface MyTaskGroup {
  key: MyTaskGroupKey;
  tasks: HomeMyTask[];
}

export type MyTaskFilterKey = 'all' | 'overdue' | 'inProgress' | 'todo';

export const MY_TASK_FILTER_ORDER: readonly MyTaskFilterKey[] = [
  'all',
  'overdue',
  'inProgress',
  'todo',
] as const;

export function isMyTaskOverdue(
  task: Pick<HomeMyTask, 'dueDate'>,
  todayIso: string,
): boolean {
  return Boolean(task.dueDate && task.dueDate < todayIso);
}

export function matchesMyTaskFilter(
  task: Pick<HomeMyTask, 'dueDate' | 'started'>,
  filter: MyTaskFilterKey,
  todayIso: string,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'overdue':
      return isMyTaskOverdue(task, todayIso);
    case 'inProgress':
      return task.started;
    case 'todo':
      return !task.started;
  }
}

export function countMyTaskFilters(
  tasks: readonly Pick<HomeMyTask, 'dueDate' | 'started'>[],
  now: Date = new Date(),
): Record<MyTaskFilterKey, number> {
  const todayIso = getTodayIsoLocalDate(now);
  let overdue = 0;
  let inProgress = 0;
  let todo = 0;

  for (const task of tasks) {
    if (isMyTaskOverdue(task, todayIso)) {
      overdue += 1;
    }
    if (task.started) {
      inProgress += 1;
    } else {
      todo += 1;
    }
  }

  return {
    all: tasks.length,
    overdue,
    inProgress,
    todo,
  };
}

export function filterMyTasks<T extends Pick<HomeMyTask, 'dueDate' | 'started'>>(
  tasks: readonly T[],
  filter: MyTaskFilterKey,
  now: Date = new Date(),
): T[] {
  if (filter === 'all') {
    return [...tasks];
  }
  const todayIso = getTodayIsoLocalDate(now);
  return tasks.filter((task) => matchesMyTaskFilter(task, filter, todayIso));
}

export function hasMultipleBoards(
  tasks: readonly Pick<HomeMyTask, 'boardId'>[],
): boolean {
  let firstBoardId: string | null = null;
  for (const task of tasks) {
    if (firstBoardId === null) {
      firstBoardId = task.boardId;
    } else if (task.boardId !== firstBoardId) {
      return true;
    }
  }
  return false;
}

export function getFirstName(fullName: string | null | undefined): string {
  const trimmed = fullName?.trim() ?? '';
  if (!trimmed) {
    return '';
  }
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

/**
 * Resolves valid adjacent `afterTaskId`/`beforeTaskId` neighbors when undoing a task
 * completion back to its previous column. Falls back to empty object if saved
 * neighbors are no longer in the column.
 */
export function resolveUndoMoveNeighbors(
  columnTasks: ReadonlyArray<{ id: string }>,
  savedAfterId?: string,
  savedBeforeId?: string,
): { afterTaskId?: string; beforeTaskId?: string } {
  if (!savedAfterId && !savedBeforeId) {
    return {};
  }

  const afterIdx = savedAfterId
    ? columnTasks.findIndex((task) => task.id === savedAfterId)
    : -1;
  const beforeIdx = savedBeforeId
    ? columnTasks.findIndex((task) => task.id === savedBeforeId)
    : -1;

  if (afterIdx >= 0 && beforeIdx === afterIdx + 1) {
    return { afterTaskId: savedAfterId, beforeTaskId: savedBeforeId };
  }
  if (afterIdx >= 0) {
    return {
      afterTaskId: columnTasks[afterIdx]!.id,
      beforeTaskId: columnTasks[afterIdx + 1]?.id,
    };
  }
  if (beforeIdx >= 0) {
    return {
      afterTaskId: beforeIdx > 0 ? columnTasks[beforeIdx - 1]?.id : undefined,
      beforeTaskId: columnTasks[beforeIdx]!.id,
    };
  }
  return {};
}

function addLocalDaysIso(now: Date, deltaDays: number): string {
  return formatIsoLocalDate(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + deltaDays),
  );
}

/**
 * Classifies each task into exactly ONE group by priority:
 * overdue -> today -> next 7 days -> in progress (started) -> to do.
 * Returns only non-empty groups, preserving incoming task order within each group.
 */
export function groupMyTasks(
  tasks: readonly HomeMyTask[],
  now: Date = new Date(),
): MyTaskGroup[] {
  const todayIso = getTodayIsoLocalDate(now);
  const next7Iso = addLocalDaysIso(now, 7);

  const buckets: Record<MyTaskGroupKey, HomeMyTask[]> = {
    overdue: [],
    today: [],
    next7Days: [],
    inProgress: [],
    todo: [],
  };

  for (const task of tasks) {
    if (task.dueDate) {
      if (task.dueDate < todayIso) {
        buckets.overdue.push(task);
        continue;
      }
      if (task.dueDate === todayIso) {
        buckets.today.push(task);
        continue;
      }
      if (task.dueDate <= next7Iso) {
        buckets.next7Days.push(task);
        continue;
      }
    }
    if (task.started) {
      buckets.inProgress.push(task);
    } else {
      buckets.todo.push(task);
    }
  }

  return MY_TASK_GROUP_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    tasks: buckets[key],
  }));
}

/**
 * Formats a task due date for the Home list:
 * - overdue: "venceu há 2 dias" / "2 days overdue"
 * - today: "hoje" / "today"
 * - next 1..6 days: weekday name ("sexta" / "Friday")
 * - 7+ days out: formatted local date ("12 de dez." / "Dec 12")
 */
export function formatHomeDueDate(
  dueDate: string,
  t: TFunction,
  language?: string,
  now: Date = new Date(),
): string {
  const parsed = parseStrictIsoDate(dueDate);
  if (!parsed) {
    return dueDate;
  }

  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dueUtc = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  const diffDays = Math.round((dueUtc - todayUtc) / 86_400_000);

  if (diffDays < 0) {
    return t('teams.home.myTasks.dueOverdue', { count: Math.abs(diffDays) });
  }
  if (diffDays === 0) {
    return t('teams.home.myTasks.dueToday');
  }
  if (diffDays >= 1 && diffDays <= 6) {
    const locale = normalizeLanguage(language);
    const localDue = new Date(parsed.year, parsed.month - 1, parsed.day);
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(localDue);
    return locale.startsWith('pt') ? weekday.replace(/-feira$/i, '') : weekday;
  }

  return formatLocalDate(dueDate, language, now);
}

function extractRefIdentity(value: unknown): { id?: string; name: string } | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? { name: trimmed } : null;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.name === 'string' && record.name.trim().length > 0) {
      return {
        id: typeof record.id === 'string' ? record.id : undefined,
        name: record.name.trim(),
      };
    }
  }
  return null;
}

function extractFileName(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.fileName === 'string' && record.fileName.trim().length > 0) {
      return record.fileName.trim();
    }
  }
  return null;
}

function isSameStatusRef(a: unknown, b: unknown): boolean {
  const refA = extractRefIdentity(a);
  const refB = extractRefIdentity(b);
  if (!refA || !refB) {
    return false;
  }
  if (refA.id && refB.id) {
    return refA.id === refB.id;
  }
  return refA.name === refB.name;
}

function isStatusChangeActivity(item: HomeActivity): boolean {
  return item.kind === 'HISTORY' && item.field === 'status';
}

/**
 * Collapses consecutive status changes by the same person on the same task
 * (in newest-first API order) into a single move from the earliest oldValue
 * to the latest newValue. If the task ended up back in its starting status,
 * the collapsed run is omitted.
 */
export function coalesceHomeActivity(items: readonly HomeActivity[]): HomeActivity[] {
  const result: HomeActivity[] = [];
  let index = 0;

  while (index < items.length) {
    const current = items[index]!;
    if (!isStatusChangeActivity(current)) {
      result.push(current);
      index += 1;
      continue;
    }

    let end = index;
    while (end + 1 < items.length) {
      const next = items[end + 1]!;
      if (
        isStatusChangeActivity(next) &&
        next.actor.id === current.actor.id &&
        next.taskId === current.taskId
      ) {
        end += 1;
      } else {
        break;
      }
    }

    const earliest = items[end]!;
    if (end > index && isSameStatusRef(earliest.oldValue, current.newValue)) {
      index = end + 1;
      continue;
    }

    if (end > index) {
      result.push({
        ...current,
        oldValue: earliest.oldValue,
      });
    } else {
      result.push(current);
    }

    index = end + 1;
  }

  return result;
}

/**
 * Formats a short, natural activity phrase for the Home feed.
 * Never throws on unexpected values.
 */
export function formatHomeActivityAction(
  item: HomeActivity,
  currentUserId: string | undefined,
  t: TFunction,
  language?: string,
  now: Date = new Date(),
): string {
  const actor =
    currentUserId && item.actor?.id === currentUserId
      ? t('teams.home.activity.you')
      : getFirstName(item.actor?.name) || item.actor?.name || '';

  if (item.kind === 'COMMENT') {
    return t('teams.home.activity.commented', { actor });
  }

  if (item.kind !== 'HISTORY') {
    return t('teams.home.activity.updated', { actor });
  }

  switch (item.field) {
    case 'created':
      return t('teams.home.activity.created', { actor });

    case 'status': {
      const fromRef = extractRefIdentity(item.oldValue);
      const toRef = extractRefIdentity(item.newValue);
      if (fromRef && toRef) {
        return t('teams.home.activity.moved', {
          actor,
          from: fromRef.name,
          to: toRef.name,
        });
      }
      if (toRef) {
        return t('teams.home.activity.movedTo', { actor, to: toRef.name });
      }
      return t('teams.home.activity.updated', { actor });
    }

    case 'assignee': {
      const newAssignee = extractRefIdentity(item.newValue);
      if (newAssignee) {
        return t('teams.home.activity.assigned', {
          actor,
          assignee: getFirstName(newAssignee.name) || newAssignee.name,
        });
      }
      if (extractRefIdentity(item.oldValue) || item.newValue === null) {
        return t('teams.home.activity.unassigned', { actor });
      }
      return t('teams.home.activity.updated', { actor });
    }

    case 'dueDate': {
      if (typeof item.newValue === 'string' && item.newValue.trim().length > 0) {
        return t('teams.home.activity.dueDateSet', {
          actor,
          date: formatLocalDate(item.newValue.trim(), language, now),
        });
      }
      if (
        (typeof item.oldValue === 'string' && item.oldValue.trim().length > 0) ||
        item.newValue === null
      ) {
        return t('teams.home.activity.dueDateRemoved', { actor });
      }
      return t('teams.home.activity.updated', { actor });
    }

    case 'attachment': {
      const newFile = extractFileName(item.newValue);
      const oldFile = extractFileName(item.oldValue);
      if (newFile && !oldFile) {
        return t('teams.home.activity.attached', { actor, fileName: newFile });
      }
      if (oldFile && !newFile) {
        return t('teams.home.activity.attachmentRemoved', { actor, fileName: oldFile });
      }
      return t('teams.home.activity.updated', { actor });
    }

    default:
      return t('teams.home.activity.updated', { actor });
  }
}
