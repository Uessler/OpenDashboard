import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';

export type TimeReport = components['schemas']['TimeReport'];
export type TimeReportByUser = TimeReport['byUser'][number];
export type TimeReportByTask = TimeReport['byTask'][number];
export type TimeReportScope = TimeReport['scope'];

export type ProgressReport = components['schemas']['ProgressReport'];
export type AttentionTask = ProgressReport['attention']['stale']['tasks'][number];
export type DeliveryWeek = ProgressReport['deliveries']['weeks'][number];
export type CycleStatusMetric = ProgressReport['cycle']['statuses'][number];
export type WorkloadRow = ProgressReport['workload'][number];

const REPORT_STALE_TIME_MS = 30_000;

export interface TimeReportQueryParams {
  from: string;
  to: string;
  userId?: string;
  boardId?: string;
}

export interface ProgressReportQueryParams {
  from: string;
  to: string;
  tz: string;
  userId?: string;
  boardId?: string;
  staleDays?: number;
}

export function getBrowserTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim();
    if (!tz || tz.toLowerCase() === 'etc/unknown') {
      return 'UTC';
    }
    return tz;
  } catch {
    return 'UTC';
  }
}

export function teamReportsPrefixKey(teamId: string) {
  return ['teams', teamId, 'reports'] as const;
}

export function teamTimeReportQueryKey(teamId: string, params: TimeReportQueryParams) {
  return [
    ...teamReportsPrefixKey(teamId),
    'time',
    params.from,
    params.to,
    params.userId ?? '',
    params.boardId ?? '',
  ] as const;
}

export function teamProgressReportQueryKey(
  teamId: string,
  params: ProgressReportQueryParams,
) {
  return [
    ...teamReportsPrefixKey(teamId),
    'progress',
    params.from,
    params.to,
    params.tz,
    params.userId ?? '',
    params.boardId ?? '',
    params.staleDays ?? 7,
  ] as const;
}

export function useTimeReport(
  teamId: string | undefined,
  params: TimeReportQueryParams | null,
) {
  return useQuery({
    queryKey:
      teamId && params
        ? teamTimeReportQueryKey(teamId, params)
        : ['teams', teamId ?? 'none', 'reports', 'time', 'disabled'],
    enabled: Boolean(teamId && params),
    staleTime: REPORT_STALE_TIME_MS,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<TimeReport> => {
      if (!teamId || !params) {
        throw new Error('Team id and period are required');
      }
      const query: {
        from: string;
        to: string;
        userId?: string;
        boardId?: string;
      } = {
        from: params.from,
        to: params.to,
      };
      if (params.userId) {
        query.userId = params.userId;
      }
      if (params.boardId) {
        query.boardId = params.boardId;
      }
      const { data, error, response } = await apiClient.GET(
        '/api/teams/{teamId}/reports/time',
        {
          params: {
            path: { teamId },
            query,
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

export function useProgressReport(
  teamId: string | undefined,
  params: ProgressReportQueryParams | null,
) {
  return useQuery({
    queryKey:
      teamId && params
        ? teamProgressReportQueryKey(teamId, params)
        : ['teams', teamId ?? 'none', 'reports', 'progress', 'disabled'],
    enabled: Boolean(teamId && params),
    staleTime: REPORT_STALE_TIME_MS,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ProgressReport> => {
      if (!teamId || !params) {
        throw new Error('Team id and period are required');
      }

      const fetchProgress = async (tz: string) => {
        const query: {
          from: string;
          to: string;
          tz: string;
          userId?: string;
          boardId?: string;
          staleDays?: number;
        } = {
          from: params.from,
          to: params.to,
          tz,
        };
        if (params.userId) {
          query.userId = params.userId;
        }
        if (params.boardId) {
          query.boardId = params.boardId;
        }
        if (params.staleDays !== undefined) {
          query.staleDays = params.staleDays;
        }
        return apiClient.GET('/api/teams/{teamId}/reports/progress', {
          params: {
            path: { teamId },
            query,
          },
        });
      };

      const first = await fetchProgress(params.tz);
      if (first.response.ok && first.data && !first.error) {
        return first.data;
      }

      const firstProblem = isApiProblem(first.error) ? first.error : undefined;
      if (
        first.response.status === 400 &&
        firstProblem?.code === 'report.invalid_timezone' &&
        params.tz !== 'UTC'
      ) {
        const fallback = await fetchProgress('UTC');
        if (fallback.response.ok && fallback.data && !fallback.error) {
          return fallback.data;
        }
        throw new ApiError(
          fallback.response.status,
          isApiProblem(fallback.error) ? fallback.error : undefined,
        );
      }

      throw new ApiError(first.response.status, firstProblem);
    },
  });
}
