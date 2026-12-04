import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';

export type CurrentUser = components['schemas']['CurrentUserResponse'];
export type DevLoginRequest = components['schemas']['DevLoginRequest'];

export const CURRENT_USER_QUERY_KEY = ['auth', 'me'] as const;

export async function fetchCurrentUser(): Promise<CurrentUser> {
  const { data, error, response } = await apiClient.GET('/api/me');

  if (error || !response.ok || !data) {
    throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
  }

  return data;
}

export function useCurrentUser() {
  return useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: fetchCurrentUser,
  });
}

export function useDevLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: DevLoginRequest): Promise<CurrentUser> => {
      const { data, error, response } = await apiClient.POST('/api/dev/login', {
        body,
      });

      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }

      return data;
    },
    onSuccess: (user) => {
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, user);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const { error, response } = await apiClient.POST('/logout');

      if (response.status === 401) {
        return;
      }

      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: CURRENT_USER_QUERY_KEY });
      queryClient.clear();
    },
  });
}
