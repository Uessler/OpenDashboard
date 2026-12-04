import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './problemDetail';

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 410, 422, 429]);

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && NON_RETRYABLE_STATUSES.has(error.status)) {
            return false;
          }
          return failureCount < 1;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}
