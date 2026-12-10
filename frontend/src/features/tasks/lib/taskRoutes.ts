export function getTaskPagePath(teamId: string, boardId: string, taskId: string): string {
  return `/teams/${encodeURIComponent(teamId)}/boards/${encodeURIComponent(boardId)}/tasks/${encodeURIComponent(taskId)}`;
}
