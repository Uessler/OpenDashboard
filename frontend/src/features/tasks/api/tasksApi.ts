import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { boardTasksPrefixKey, teamBoardsQueryKey } from '@/features/boards/api/boardsApi';
import { teamReportsPrefixKey } from '@/features/reports/api/reportsApi';
import { teamHomeQueryKey } from '@/features/teams/api/teamsApi';
import {
  type BoardFilterState,
  serializeBoardFilterKey,
} from '@/features/boards/lib/boardFilters';
import {
  applyOptimisticTaskMove,
  type KanbanMoveDescriptor,
} from '@/features/boards/lib/kanbanMove';
import {
  apiClient,
  notifyUnauthorized,
  resolveSameOriginBaseUrl,
} from '@/shared/api/client';
import { CSRF_HEADER_NAME, ensureCsrfToken } from '@/shared/api/csrf';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components, paths } from '@/shared/api/schema';

export type Task = components['schemas']['Task'];
export type TaskSummary = components['schemas']['TaskSummary'];
export type TaskPriority = Task['priority'];
export type TaskAssignee = components['schemas']['TaskAssignee'];
export type TaskUser = components['schemas']['TaskUser'];
export type TaskParent = components['schemas']['TaskParent'];
export type TaskCreateRequest = components['schemas']['TaskCreateRequest'];
export type TaskPatchRequest = components['schemas']['TaskPatchRequest'];
export type MoveTaskRequest = components['schemas']['MoveTaskRequest'];

export type Comment = components['schemas']['Comment'];
export type CommentCreateRequest = components['schemas']['CommentCreateRequest'];
export type CommentPatchRequest = components['schemas']['CommentPatchRequest'];

export type Attachment = components['schemas']['Attachment'];

export type HistoryEntry = components['schemas']['HistoryEntry'];
export type HistoryReference = components['schemas']['HistoryReference'];
export type HistoryAttachment = components['schemas']['HistoryAttachment'];

export type TimeEntry = components['schemas']['TimeEntry'];
export type TaskTime = components['schemas']['TaskTime'];
export type TimeEntryCreateRequest =
  paths['/api/tasks/{taskId}/time-entries']['post']['requestBody']['content']['application/json'];
export type TimeEntryPatchRequest =
  paths['/api/time-entries/{timeEntryId}']['patch']['requestBody']['content']['application/json'];

export interface MoveTaskInput extends KanbanMoveDescriptor {
  parentId?: string | null;
}

export function boardTasksQueryKey(boardId: string, filters: BoardFilterState) {
  return [...boardTasksPrefixKey(boardId), serializeBoardFilterKey(filters)] as const;
}

export function taskQueryKey(taskId: string) {
  return ['tasks', taskId] as const;
}

export function taskSubtasksQueryKey(taskId: string) {
  return ['tasks', taskId, 'subtasks'] as const;
}

export function taskCommentsQueryKey(taskId: string) {
  return ['tasks', taskId, 'comments'] as const;
}

export function taskAttachmentsQueryKey(taskId: string) {
  return ['tasks', taskId, 'attachments'] as const;
}

export function taskHistoryQueryKey(taskId: string) {
  return ['tasks', taskId, 'history'] as const;
}

export function taskTimeQueryKey(taskId: string) {
  return ['tasks', taskId, 'time-entries'] as const;
}

export function getAttachmentDownloadUrl(attachmentId: string): string {
  return `/api/attachments/${encodeURIComponent(attachmentId)}/content`;
}

function buildListTasksQuery(filters: BoardFilterState) {
  const query: {
    status?: string[];
    assignee?: string;
    priority?: TaskPriority[];
    label?: string[];
    dueBy?: string;
    q?: string;
  } = {};

  if (filters.status.length > 0) {
    query.status = filters.status;
  }
  if (filters.assignee.trim()) {
    query.assignee = filters.assignee.trim();
  }
  if (filters.priority.length > 0) {
    query.priority = filters.priority as TaskPriority[];
  }
  if (filters.label.length > 0) {
    query.label = filters.label;
  }
  if (filters.dueBy.trim()) {
    query.dueBy = filters.dueBy.trim();
  }
  if (filters.q.trim()) {
    query.q = filters.q.trim();
  }

  return query;
}

export function useBoardTasks(boardId: string | undefined, filters: BoardFilterState) {
  return useQuery({
    queryKey: boardId
      ? boardTasksQueryKey(boardId, filters)
      : ['boards', 'none', 'tasks'],
    enabled: Boolean(boardId),
    queryFn: async (): Promise<TaskSummary[]> => {
      if (!boardId) {
        throw new Error('Board id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/boards/{boardId}/tasks',
        {
          params: {
            path: { boardId },
            query: buildListTasksQuery(filters),
          },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTask(taskId: string | null | undefined) {
  return useQuery({
    queryKey: taskId ? taskQueryKey(taskId) : ['tasks', 'none'],
    enabled: Boolean(taskId),
    queryFn: async (): Promise<Task> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET('/api/tasks/{taskId}', {
        params: { path: { taskId } },
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTaskSubtasks(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: taskId ? taskSubtasksQueryKey(taskId) : ['tasks', 'none', 'subtasks'],
    enabled: Boolean(taskId) && enabled,
    queryFn: async (): Promise<TaskSummary[]> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/tasks/{taskId}/subtasks',
        {
          params: { path: { taskId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTaskComments(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: taskId ? taskCommentsQueryKey(taskId) : ['tasks', 'none', 'comments'],
    enabled: Boolean(taskId) && enabled,
    queryFn: async (): Promise<Comment[]> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/tasks/{taskId}/comments',
        {
          params: { path: { taskId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTaskAttachments(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: taskId ? taskAttachmentsQueryKey(taskId) : ['tasks', 'none', 'attachments'],
    enabled: Boolean(taskId) && enabled,
    queryFn: async (): Promise<Attachment[]> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/tasks/{taskId}/attachments',
        {
          params: { path: { taskId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTaskHistory(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: taskId ? taskHistoryQueryKey(taskId) : ['tasks', 'none', 'history'],
    enabled: Boolean(taskId) && enabled,
    queryFn: async (): Promise<HistoryEntry[]> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/tasks/{taskId}/history',
        {
          params: { path: { taskId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTaskTime(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: taskId ? taskTimeQueryKey(taskId) : ['tasks', 'none', 'time-entries'],
    enabled: Boolean(taskId) && enabled,
    queryFn: async (): Promise<TaskTime> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/tasks/{taskId}/time-entries',
        {
          params: { path: { taskId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useCreateTask(boardId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: TaskCreateRequest): Promise<Task> => {
      const { data, error, response } = await apiClient.POST(
        '/api/boards/{boardId}/tasks',
        {
          params: { path: { boardId } },
          body,
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (task) => {
      queryClient.setQueryData(taskQueryKey(task.id), task);
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (task.parentId) {
        invalidations.push(
          queryClient.invalidateQueries({
            queryKey: taskSubtasksQueryKey(task.parentId),
          }),
          queryClient.invalidateQueries({ queryKey: taskQueryKey(task.parentId) }),
        );
      }
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamBoardsQueryKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useUpdateTask(boardId: string, taskId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: TaskPatchRequest): Promise<Task> => {
      const { data, error, response } = await apiClient.PATCH('/api/tasks/{taskId}', {
        params: { path: { taskId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (task) => {
      queryClient.setQueryData(taskQueryKey(task.id), task);
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
        queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(task.id) }),
      ];
      if (task.parentId) {
        invalidations.push(
          queryClient.invalidateQueries({
            queryKey: taskSubtasksQueryKey(task.parentId),
          }),
        );
      }
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useMoveTask(
  boardId: string,
  statusIds: readonly string[],
  teamId?: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (move: MoveTaskInput): Promise<Task> => {
      const body: MoveTaskRequest = {
        statusId: move.statusId,
        ...(move.afterTaskId ? { afterTaskId: move.afterTaskId } : {}),
        ...(move.beforeTaskId ? { beforeTaskId: move.beforeTaskId } : {}),
      };
      const { data, error, response } = await apiClient.POST('/api/tasks/{taskId}/move', {
        params: { path: { taskId: move.taskId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onMutate: async (move) => {
      await queryClient.cancelQueries({ queryKey: boardTasksPrefixKey(boardId) });
      const snapshots = queryClient.getQueriesData<TaskSummary[]>({
        queryKey: boardTasksPrefixKey(boardId),
      });

      for (const [key, currentTasks] of snapshots) {
        if (!currentTasks) {
          continue;
        }
        queryClient.setQueryData<TaskSummary[]>(
          key,
          applyOptimisticTaskMove(currentTasks, statusIds, move),
        );
      }

      return { snapshots };
    },
    onError: (_err, _move, context) => {
      if (!context?.snapshots) {
        return;
      }
      for (const [key, previousTasks] of context.snapshots) {
        queryClient.setQueryData(key, previousTasks);
      }
    },
    onSuccess: (task) => {
      queryClient.setQueryData(taskQueryKey(task.id), task);
    },
    onSettled: async (data, _error, move) => {
      const parentId = data?.parentId ?? move.parentId;
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(move.taskId) }),
        queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(move.taskId) }),
      ];
      if (parentId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: taskSubtasksQueryKey(parentId) }),
          queryClient.invalidateQueries({ queryKey: taskQueryKey(parentId) }),
        );
      }
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useQuickMoveTask(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      taskId,
      statusId,
      afterTaskId,
      beforeTaskId,
    }: {
      taskId: string;
      boardId: string;
      statusId: string;
      afterTaskId?: string;
      beforeTaskId?: string;
    }): Promise<Task> => {
      const body: MoveTaskRequest = {
        statusId,
        ...(afterTaskId ? { afterTaskId } : {}),
        ...(beforeTaskId ? { beforeTaskId } : {}),
      };
      const { data, error, response } = await apiClient.POST('/api/tasks/{taskId}/move', {
        params: { path: { taskId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (task, variables) => {
      queryClient.setQueryData(taskQueryKey(task.id), task);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
        queryClient.invalidateQueries({
          queryKey: boardTasksPrefixKey(variables.boardId),
        }),
        queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(task.id) }),
      ]);
    },
  });
}

export function useAssignTaskToMe(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      taskId,
      assigneeId,
    }: {
      taskId: string;
      boardId: string;
      assigneeId: string;
    }): Promise<Task> => {
      const {
        data: currentTask,
        error: getError,
        response: getResponse,
      } = await apiClient.GET('/api/tasks/{taskId}', {
        params: { path: { taskId } },
      });
      if (getError || !getResponse.ok || !currentTask) {
        throw new ApiError(
          getResponse.status,
          isApiProblem(getError) ? getError : undefined,
        );
      }

      const {
        data: updatedTask,
        error: patchError,
        response: patchResponse,
      } = await apiClient.PATCH('/api/tasks/{taskId}', {
        params: { path: { taskId } },
        body: {
          assigneeId,
          version: currentTask.version,
        },
      });
      if (patchError || !patchResponse.ok || !updatedTask) {
        throw new ApiError(
          patchResponse.status,
          isApiProblem(patchError) ? patchError : undefined,
        );
      }
      return updatedTask;
    },
    onSuccess: async (task, variables) => {
      queryClient.setQueryData(taskQueryKey(task.id), task);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        queryClient.invalidateQueries({
          queryKey: boardTasksPrefixKey(variables.boardId),
        }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(task.id) }),
        queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(task.id) }),
        queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
      ]);
    },
  });
}

export function useDeleteTask(boardId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (taskId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/tasks/{taskId}', {
        params: { path: { taskId } },
      });
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async (_data, taskId) => {
      const cachedTask = queryClient.getQueryData<Task>(taskQueryKey(taskId));
      const parentId = cachedTask?.parentId;

      setTimeout(() => {
        queryClient.removeQueries({ queryKey: taskQueryKey(taskId), type: 'inactive' });
      }, 0);

      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (parentId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: taskSubtasksQueryKey(parentId) }),
          queryClient.invalidateQueries({ queryKey: taskQueryKey(parentId) }),
          queryClient.invalidateQueries({ queryKey: taskTimeQueryKey(parentId) }),
        );
      }
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamBoardsQueryKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useCreateComment(boardId: string, taskId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: CommentCreateRequest): Promise<Comment> => {
      const { data, error, response } = await apiClient.POST(
        '/api/tasks/{taskId}/comments',
        {
          params: { path: { taskId } },
          body,
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: taskCommentsQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useUpdateComment(taskId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      commentId,
      body,
    }: {
      commentId: string;
      body: CommentPatchRequest;
    }): Promise<Comment> => {
      const { data, error, response } = await apiClient.PATCH(
        '/api/comments/{commentId}',
        {
          params: { path: { commentId } },
          body,
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: taskCommentsQueryKey(taskId) });
    },
  });
}

export function useDeleteComment(boardId: string, taskId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (commentId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/comments/{commentId}', {
        params: { path: { commentId } },
      });
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: taskCommentsQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useUploadAttachment(boardId: string, taskId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (file: File): Promise<Attachment> => {
      const baseUrl = resolveSameOriginBaseUrl();
      const token = await ensureCsrfToken(baseUrl);
      const formData = new FormData();
      formData.append('file', file);

      const headers = new Headers();
      if (token) {
        headers.set(CSRF_HEADER_NAME, token);
      }

      const url = `${baseUrl}/api/tasks/${encodeURIComponent(taskId)}/attachments`;
      const response = await globalThis.fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: formData,
      });

      if (response.status === 401) {
        notifyUnauthorized(url);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }

      if (!response.ok || !payload) {
        throw new ApiError(response.status, isApiProblem(payload) ? payload : undefined);
      }

      return payload as Attachment;
    },
    onSuccess: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: taskAttachmentsQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useDeleteAttachment(boardId: string, taskId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (attachmentId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE(
        '/api/attachments/{attachmentId}',
        {
          params: { path: { attachmentId } },
        },
      );
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: taskAttachmentsQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(taskId) }),
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
          queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

async function invalidateTaskTimeCaches(
  queryClient: ReturnType<typeof useQueryClient>,
  taskId: string,
  parentId?: string | null,
  teamId?: string,
) {
  const invalidations: Promise<unknown>[] = [
    queryClient.invalidateQueries({ queryKey: taskTimeQueryKey(taskId) }),
    queryClient.invalidateQueries({ queryKey: taskQueryKey(taskId) }),
    queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(taskId) }),
  ];
  if (parentId) {
    invalidations.push(
      queryClient.invalidateQueries({ queryKey: taskTimeQueryKey(parentId) }),
      queryClient.invalidateQueries({ queryKey: taskQueryKey(parentId) }),
      queryClient.invalidateQueries({ queryKey: taskHistoryQueryKey(parentId) }),
    );
  }
  if (teamId) {
    invalidations.push(
      queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
    );
  }
  await Promise.all(invalidations);
}

export function useCreateTimeEntry(
  taskId: string,
  parentId?: string | null,
  teamId?: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: TimeEntryCreateRequest): Promise<TimeEntry> => {
      const { data, error, response } = await apiClient.POST(
        '/api/tasks/{taskId}/time-entries',
        {
          params: { path: { taskId } },
          body,
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      await invalidateTaskTimeCaches(queryClient, taskId, parentId, teamId);
    },
  });
}

export function useUpdateTimeEntry(
  taskId: string,
  parentId?: string | null,
  teamId?: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      timeEntryId,
      body,
    }: {
      timeEntryId: string;
      body: TimeEntryPatchRequest;
    }): Promise<TimeEntry> => {
      const { data, error, response } = await apiClient.PATCH(
        '/api/time-entries/{timeEntryId}',
        {
          params: { path: { timeEntryId } },
          body,
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      await invalidateTaskTimeCaches(queryClient, taskId, parentId, teamId);
    },
  });
}

export function useDeleteTimeEntry(
  taskId: string,
  parentId?: string | null,
  teamId?: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (timeEntryId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE(
        '/api/time-entries/{timeEntryId}',
        {
          params: { path: { timeEntryId } },
        },
      );
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      await invalidateTaskTimeCaches(queryClient, taskId, parentId, teamId);
    },
  });
}
