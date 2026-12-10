import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { teamReportsPrefixKey } from '@/features/reports/api/reportsApi';
import { teamHomeQueryKey } from '@/features/teams/api/teamsApi';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';

export type Board = components['schemas']['Board'];
export type BoardSummary = components['schemas']['BoardSummary'];
export type BoardCreateRequest = components['schemas']['BoardCreateRequest'];
export type BoardPatchRequest = components['schemas']['BoardPatchRequest'];
export type Status = components['schemas']['Status'];
export type StatusCategory = Status['category'];
export type StatusCreateRequest = components['schemas']['StatusCreateRequest'];
export type StatusPatchRequest = components['schemas']['StatusPatchRequest'];
export type Label = components['schemas']['Label'];
export type LabelColor = Label['color'];
export type LabelCreateRequest = components['schemas']['LabelCreateRequest'];
export type LabelPatchRequest = components['schemas']['LabelPatchRequest'];

export function teamBoardsQueryKey(teamId: string) {
  return ['teams', teamId, 'boards'] as const;
}

export function boardQueryKey(boardId: string) {
  return ['boards', boardId] as const;
}

export function boardTasksPrefixKey(boardId: string) {
  return ['boards', boardId, 'tasks'] as const;
}

export function useTeamBoards(teamId: string | undefined) {
  return useQuery({
    queryKey: teamId ? teamBoardsQueryKey(teamId) : ['teams', 'none', 'boards'],
    enabled: Boolean(teamId),
    queryFn: async (): Promise<BoardSummary[]> => {
      if (!teamId) {
        throw new Error('Team id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/teams/{teamId}/boards',
        {
          params: { path: { teamId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useBoard(boardId: string | undefined) {
  return useQuery({
    queryKey: boardId ? boardQueryKey(boardId) : ['boards', 'none'],
    enabled: Boolean(boardId),
    queryFn: async (): Promise<Board> => {
      if (!boardId) {
        throw new Error('Board id is required');
      }
      const { data, error, response } = await apiClient.GET('/api/boards/{boardId}', {
        params: { path: { boardId } },
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useCreateBoard(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: BoardCreateRequest): Promise<Board> => {
      const { data, error, response } = await apiClient.POST(
        '/api/teams/{teamId}/boards',
        {
          params: { path: { teamId } },
          body,
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (board) => {
      queryClient.setQueryData(boardQueryKey(board.id), board);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamBoardsQueryKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
      ]);
    },
  });
}

export function useUpdateBoard(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      boardId,
      body,
    }: {
      boardId: string;
      body: BoardPatchRequest;
    }): Promise<Board> => {
      const { data, error, response } = await apiClient.PATCH('/api/boards/{boardId}', {
        params: { path: { boardId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (board) => {
      queryClient.setQueryData(boardQueryKey(board.id), board);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamBoardsQueryKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamReportsPrefixKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamHomeQueryKey(teamId) }),
      ]);
    },
  });
}

export function useDeleteBoard(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (boardId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/boards/{boardId}', {
        params: { path: { boardId } },
      });
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: (_data, boardId) => {
      queryClient.setQueryData<BoardSummary[]>(teamBoardsQueryKey(teamId), (prev) =>
        prev?.filter((item) => item.id !== boardId),
      );
      void queryClient.invalidateQueries({
        queryKey: teamBoardsQueryKey(teamId),
        exact: true,
      });
      void queryClient.invalidateQueries({
        queryKey: teamReportsPrefixKey(teamId),
      });
      void queryClient.invalidateQueries({
        queryKey: teamHomeQueryKey(teamId),
      });
      setTimeout(() => {
        queryClient.removeQueries({ queryKey: boardQueryKey(boardId), type: 'inactive' });
      }, 0);
    },
  });
}

export function useCreateStatus(boardId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: StatusCreateRequest): Promise<Status> => {
      const { data, error, response } = await apiClient.POST(
        '/api/boards/{boardId}/statuses',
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
    onSuccess: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({
          queryKey: boardQueryKey(boardId),
          exact: true,
        }),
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

export function useUpdateStatus(boardId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      statusId,
      body,
    }: {
      statusId: string;
      body: StatusPatchRequest;
    }): Promise<Status> => {
      const { data, error, response } = await apiClient.PATCH(
        '/api/statuses/{statusId}',
        {
          params: { path: { statusId } },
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
        queryClient.invalidateQueries({
          queryKey: boardQueryKey(boardId),
          exact: true,
        }),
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

export function useReorderStatuses(boardId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (statusIds: string[]): Promise<Status[]> => {
      const { data, error, response } = await apiClient.PUT(
        '/api/boards/{boardId}/status-order',
        {
          params: { path: { boardId } },
          body: { statusIds },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onMutate: async (statusIds) => {
      await queryClient.cancelQueries({ queryKey: boardQueryKey(boardId), exact: true });
      const previousBoard = queryClient.getQueryData<Board>(boardQueryKey(boardId));

      if (previousBoard) {
        const byId = new Map(previousBoard.statuses.map((s) => [s.id, s]));
        const reordered = statusIds
          .map((id) => byId.get(id))
          .filter((s): s is Status => Boolean(s));
        if (reordered.length === previousBoard.statuses.length) {
          queryClient.setQueryData<Board>(boardQueryKey(boardId), {
            ...previousBoard,
            statuses: reordered,
          });
        }
      }

      return { previousBoard };
    },
    onError: (_err, _vars, context) => {
      if (context?.previousBoard) {
        queryClient.setQueryData(boardQueryKey(boardId), context.previousBoard);
      }
    },
    onSuccess: (statuses) => {
      queryClient.setQueryData<Board>(boardQueryKey(boardId), (prev) =>
        prev ? { ...prev, statuses } : prev,
      );
    },
    onSettled: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: boardQueryKey(boardId), exact: true }),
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

export function useDeleteStatus(boardId: string, teamId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (statusId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/statuses/{statusId}', {
        params: { path: { statusId } },
      });
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      const invalidations: Promise<unknown>[] = [
        queryClient.invalidateQueries({
          queryKey: boardQueryKey(boardId),
          exact: true,
        }),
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

export function useCreateLabel(boardId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: LabelCreateRequest): Promise<Label> => {
      const { data, error, response } = await apiClient.POST(
        '/api/boards/{boardId}/labels',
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
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: boardQueryKey(boardId),
        exact: true,
      });
    },
  });
}

export function useUpdateLabel(boardId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      labelId,
      body,
    }: {
      labelId: string;
      body: LabelPatchRequest;
    }): Promise<Label> => {
      const { data, error, response } = await apiClient.PATCH('/api/labels/{id}', {
        params: { path: { id: labelId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: boardQueryKey(boardId), exact: true }),
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ]);
    },
  });
}

export function useDeleteLabel(boardId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (labelId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/api/labels/{id}', {
        params: { path: { id: labelId } },
      });
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: boardQueryKey(boardId), exact: true }),
        queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) }),
      ]);
    },
  });
}
