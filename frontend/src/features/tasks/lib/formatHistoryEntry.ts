import type { TFunction } from 'i18next';
import type { Label } from '@/features/boards/api/boardsApi';
import { formatLocalDate } from '@/features/boards/lib/dueDate';
import { formatDuration } from '@/shared/lib/duration';
import type { HistoryAttachment, HistoryEntry, HistoryReference } from '../api/tasksApi';

type HistoryValue = HistoryEntry['oldValue'];

function isStringValue(value: HistoryValue): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isHistoryReference(value: HistoryValue): value is HistoryReference {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'name' in value &&
    typeof value.name === 'string'
  );
}

function isHistoryAttachment(value: HistoryValue): value is HistoryAttachment {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'fileName' in value &&
    typeof value.fileName === 'string'
  );
}

function isLabelArray(value: HistoryValue): value is Label[] {
  return Array.isArray(value);
}

interface HistoryTimeEntryPayload {
  id?: string;
  userId?: string;
  userName?: string;
  minutes: number;
  workedOn: string;
}

function isHistoryTimeEntry(value: unknown): value is HistoryTimeEntryPayload {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.minutes === 'number' &&
    Number.isFinite(record.minutes) &&
    record.minutes >= 0 &&
    typeof record.workedOn === 'string' &&
    record.workedOn.length > 0
  );
}

function translatePriority(value: HistoryValue, t: TFunction): string {
  if (!isStringValue(value)) {
    return t('common.none');
  }
  return t(`tasks.priorities.${value}`, { defaultValue: value });
}

export function formatHistoryEntryMessage(
  entry: HistoryEntry,
  t: TFunction,
  language?: string,
): string {
  const actor = entry.actor.name;

  switch (entry.field) {
    case 'created':
      return t('tasks.history.created', { actor });

    case 'title':
      return t('tasks.history.titleChanged', {
        actor,
        oldValue: isStringValue(entry.oldValue) ? entry.oldValue : t('common.none'),
        newValue: isStringValue(entry.newValue) ? entry.newValue : t('common.none'),
      });

    case 'description': {
      const hadOld = isStringValue(entry.oldValue);
      const hasNew = isStringValue(entry.newValue);
      if (!hadOld && hasNew) {
        return t('tasks.history.descriptionAdded', { actor });
      }
      if (hadOld && !hasNew) {
        return t('tasks.history.descriptionRemoved', { actor });
      }
      return t('tasks.history.descriptionUpdated', { actor });
    }

    case 'priority':
      return t('tasks.history.priorityChanged', {
        actor,
        oldValue: translatePriority(entry.oldValue, t),
        newValue: translatePriority(entry.newValue, t),
      });

    case 'dueDate': {
      const oldDate = isStringValue(entry.oldValue)
        ? formatLocalDate(entry.oldValue, language)
        : null;
      const newDate = isStringValue(entry.newValue)
        ? formatLocalDate(entry.newValue, language)
        : null;
      if (!oldDate && newDate) {
        return t('tasks.history.dueDateSet', { actor, newValue: newDate });
      }
      if (oldDate && !newDate) {
        return t('tasks.history.dueDateRemoved', { actor, oldValue: oldDate });
      }
      if (oldDate && newDate) {
        return t('tasks.history.dueDateChanged', {
          actor,
          oldValue: oldDate,
          newValue: newDate,
        });
      }
      return t('tasks.history.genericChange', { actor });
    }

    case 'status':
      return t('tasks.history.statusChanged', {
        actor,
        oldValue: isHistoryReference(entry.oldValue)
          ? entry.oldValue.name
          : t('common.none'),
        newValue: isHistoryReference(entry.newValue)
          ? entry.newValue.name
          : t('common.none'),
      });

    case 'assignee': {
      const oldAssignee = isHistoryReference(entry.oldValue) ? entry.oldValue.name : null;
      const newAssignee = isHistoryReference(entry.newValue) ? entry.newValue.name : null;
      if (!oldAssignee && newAssignee) {
        return t('tasks.history.assigneeSet', { actor, newValue: newAssignee });
      }
      if (oldAssignee && !newAssignee) {
        return t('tasks.history.assigneeRemoved', { actor, oldValue: oldAssignee });
      }
      if (oldAssignee && newAssignee) {
        return t('tasks.history.assigneeChanged', {
          actor,
          oldValue: oldAssignee,
          newValue: newAssignee,
        });
      }
      return t('tasks.history.genericChange', { actor });
    }

    case 'labels': {
      const oldLabels = isLabelArray(entry.oldValue) ? entry.oldValue : [];
      const newLabels = isLabelArray(entry.newValue) ? entry.newValue : [];
      const oldIds = new Set(oldLabels.map((label) => label.id));
      const newIds = new Set(newLabels.map((label) => label.id));

      const added = newLabels
        .filter((label) => !oldIds.has(label.id))
        .map((label) => label.name);
      const removed = oldLabels
        .filter((label) => !newIds.has(label.id))
        .map((label) => label.name);

      if (added.length > 0 && removed.length > 0) {
        return t('tasks.history.labelsAddedAndRemoved', {
          actor,
          added: added.join(', '),
          removed: removed.join(', '),
        });
      }
      if (added.length > 0) {
        return t('tasks.history.labelsAdded', {
          actor,
          count: added.length,
          labels: added.join(', '),
        });
      }
      if (removed.length > 0) {
        return t('tasks.history.labelsRemoved', {
          actor,
          count: removed.length,
          labels: removed.join(', '),
        });
      }
      return t('tasks.history.labelsUpdated', { actor });
    }

    case 'attachment': {
      if (isHistoryAttachment(entry.newValue) && !isHistoryAttachment(entry.oldValue)) {
        return t('tasks.history.attachmentAdded', {
          actor,
          fileName: entry.newValue.fileName,
        });
      }
      if (isHistoryAttachment(entry.oldValue) && !isHistoryAttachment(entry.newValue)) {
        return t('tasks.history.attachmentRemoved', {
          actor,
          fileName: entry.oldValue.fileName,
        });
      }
      return t('tasks.history.genericChange', { actor });
    }

    case 'time_entry': {
      const oldTime = isHistoryTimeEntry(entry.oldValue) ? entry.oldValue : null;
      const newTime = isHistoryTimeEntry(entry.newValue) ? entry.newValue : null;

      if (!oldTime && newTime) {
        return t('tasks.history.timeLogged', {
          actor,
          duration: formatDuration(newTime.minutes),
          date: formatLocalDate(newTime.workedOn, language),
        });
      }

      if (oldTime && !newTime) {
        const isOtherOwner =
          typeof oldTime.userId === 'string' &&
          oldTime.userId !== entry.actor.id &&
          typeof oldTime.userName === 'string' &&
          oldTime.userName.length > 0;
        if (isOtherOwner) {
          return t('tasks.history.timeRemovedOther', {
            actor,
            duration: formatDuration(oldTime.minutes),
            owner: oldTime.userName,
            date: formatLocalDate(oldTime.workedOn, language),
          });
        }
        return t('tasks.history.timeRemovedSelf', {
          actor,
          duration: formatDuration(oldTime.minutes),
          date: formatLocalDate(oldTime.workedOn, language),
        });
      }

      if (oldTime && newTime) {
        const oldDuration = formatDuration(oldTime.minutes);
        const newDuration = formatDuration(newTime.minutes);
        const oldDate = formatLocalDate(oldTime.workedOn, language);
        const newDate = formatLocalDate(newTime.workedOn, language);
        const minutesChanged = oldTime.minutes !== newTime.minutes;
        const dateChanged = oldTime.workedOn !== newTime.workedOn;

        if (minutesChanged && dateChanged) {
          return t('tasks.history.timeChangedDurationAndDate', {
            actor,
            oldDuration,
            oldDate,
            newDuration,
            newDate,
          });
        }
        if (minutesChanged) {
          return t('tasks.history.timeChangedDuration', {
            actor,
            oldDuration,
            newDuration,
          });
        }
        if (dateChanged) {
          return t('tasks.history.timeChangedDate', {
            actor,
            oldDate,
            newDate,
          });
        }
        return t('tasks.history.timeUpdated', {
          actor,
          duration: newDuration,
          date: newDate,
        });
      }

      return t('tasks.history.genericChange', { actor });
    }

    default:
      return t('tasks.history.genericChange', { actor });
  }
}
