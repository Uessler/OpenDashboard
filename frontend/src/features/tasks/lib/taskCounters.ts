import type { TaskSummary } from '../api/tasksApi';

export function hasTaskCounters(
  task: Pick<TaskSummary, 'subtaskCount' | 'commentCount' | 'attachmentCount'>,
): boolean {
  return task.subtaskCount > 0 || task.commentCount > 0 || task.attachmentCount > 0;
}
