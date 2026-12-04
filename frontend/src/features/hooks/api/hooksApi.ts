import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';

export type Hook = components['schemas']['Hook'];
export type HookInput = components['schemas']['HookInput'];
export type HookPatchRequest = components['schemas']['HookPatchRequest'];
export type HookRecipient = components['schemas']['HookRecipient'];
export type HookTrigger = Hook['trigger'];
export type HookChannel = Hook['channel'];

export const MAX_HOOKS_PER_TASK = 10;
export const MAX_RECIPIENTS_PER_HOOK = 50;

export function taskHooksQueryKey(taskId: string) {
  return ['tasks', taskId, 'hooks'] as const;
}

export function useTaskHooks(taskId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: taskId ? taskHooksQueryKey(taskId) : ['tasks', 'none', 'hooks'],
    enabled: Boolean(taskId) && enabled,
    queryFn: async (): Promise<Hook[]> => {
      if (!taskId) {
        throw new Error('Task id is required');
      }
      const { data, error, response } = await apiClient.GET('/api/tasks/{taskId}/hooks', {
        params: { path: { taskId } },
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useCreateHook(taskId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: HookInput): Promise<Hook> => {
      const { data, error, response } = await apiClient.POST(
        '/api/tasks/{taskId}/hooks',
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
      await queryClient.invalidateQueries({ queryKey: taskHooksQueryKey(taskId) });
    },
  });
}

export function useUpdateHook(taskId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      hookId,
      body,
    }: {
      hookId: string;
      body: HookPatchRequest;
    }): Promise<Hook> => {
      const { data, error, response } = await apiClient.PATCH('/api/hooks/{hookId}', {
        params: { path: { hookId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: taskHooksQueryKey(taskId) });
    },
  });
}

export function useDeleteHook(taskId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (hookId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/hooks/{hookId}', {
        params: { path: { hookId } },
      });
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: taskHooksQueryKey(taskId) });
    },
  });
}
