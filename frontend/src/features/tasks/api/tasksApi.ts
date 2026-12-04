import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { boardTasksPrefixKey, teamBoardsQueryKey } from '@/features/boards/api/boardsApi';
import {
  type BoardFilterState,
  serializeBoardFilterKey,
} from '@/features/boards/lib/boardFilters';
import {
  applyOptimisticTaskMove,
  type KanbanMoveDescriptor,
} from '@/features/boards/lib/kanbanMove';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';

export type Task = components['schemas']['Task'];
export type TaskSummary = components['schemas']['TaskSummary'];
export type TaskPriority = Task['priority'];
export type TaskAssignee = components['schemas']['TaskAssignee'];
export type TaskUser = components['schemas']['TaskUser'];
export type TaskCreateRequest = components['schemas']['TaskCreateRequest'];
export type TaskPatchRequest = components['schemas']['TaskPatchRequest'];
export type MoveTaskRequest = components['schemas']['MoveTaskRequest'];

export function boardTasksQueryKey(boardId: string, filters: BoardFilterState) {
  return [...boardTasksPrefixKey(boardId), serializeBoardFilterKey(filters)] as const;
}

export function taskQueryKey(taskId: string) {
  return ['tasks', taskId] as const;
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
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamBoardsQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}

export function useUpdateTask(boardId: string, taskId: string) {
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
      await queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) });
    },
  });
}

export function useMoveTask(boardId: string, statusIds: readonly string[]) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (move: KanbanMoveDescriptor): Promise<Task> => {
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
    onSettled: async (_data, _error, move) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
        queryClient.invalidateQueries({ queryKey: taskQueryKey(move.taskId) }),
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
      setTimeout(() => {
        queryClient.removeQueries({ queryKey: taskQueryKey(taskId), type: 'inactive' });
      }, 0);
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ];
      if (teamId) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: teamBoardsQueryKey(teamId) }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}
