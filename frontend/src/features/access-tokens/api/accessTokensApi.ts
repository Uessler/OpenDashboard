import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';

export type AccessToken = components['schemas']['AccessToken'];
export type CreatedAccessToken = components['schemas']['CreatedAccessToken'];
export type CreateAccessTokenRequest = components['schemas']['CreateAccessTokenRequest'];

export const ACCESS_TOKENS_QUERY_KEY = ['me', 'access-tokens'] as const;

export async function fetchAccessTokens(): Promise<AccessToken[]> {
  const { data, error, response } = await apiClient.GET('/api/me/access-tokens');

  if (error || !response.ok || !data) {
    throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
  }

  return data;
}

export function useAccessTokens() {
  return useQuery({
    queryKey: ACCESS_TOKENS_QUERY_KEY,
    queryFn: fetchAccessTokens,
  });
}

export function useCreateAccessToken() {
  const queryClient = useQueryClient();

  return useMutation({
    gcTime: 0,
    mutationFn: async (body: CreateAccessTokenRequest): Promise<CreatedAccessToken> => {
      const { data, error, response } = await apiClient.POST('/api/me/access-tokens', {
        body,
      });

      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }

      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ACCESS_TOKENS_QUERY_KEY });
    },
  });
}

export function useRevokeAccessToken() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/me/access-tokens/{id}', {
        params: { path: { id } },
      });

      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: (_data, revokedId) => {
      queryClient.setQueryData<AccessToken[]>(ACCESS_TOKENS_QUERY_KEY, (previous) =>
        previous ? previous.filter((token) => token.id !== revokedId) : previous,
      );
      void queryClient.invalidateQueries({ queryKey: ACCESS_TOKENS_QUERY_KEY });
    },
  });
}
