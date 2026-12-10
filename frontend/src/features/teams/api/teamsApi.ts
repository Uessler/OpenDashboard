import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ApiError, isApiProblem } from '@/shared/api/problemDetail';
import type { components } from '@/shared/api/schema';
import { clearLastTeamId, getLastTeamId, setLastTeamId } from '../lib/lastTeamStorage';

export type Team = components['schemas']['Team'];
export type TeamRole = Team['myRole'];
export type Member = components['schemas']['Member'];
export type Invitation = components['schemas']['Invitation'];
export type InvitationPreview = components['schemas']['InvitationPreview'];
export type TeamNameRequest = components['schemas']['TeamNameRequest'];
export type CreateInvitationRequest = components['schemas']['CreateInvitationRequest'];
export type UpdateMemberRoleRequest = components['schemas']['UpdateMemberRoleRequest'];
export type TeamHome = components['schemas']['TeamHome'];
export type HomeMyTask = TeamHome['myTasks']['tasks'][number];
export type HomeBoard = TeamHome['boards'][number];
export type HomeActivity = TeamHome['activity'][number];

const HOME_STALE_TIME_MS = 30_000;

export const TEAMS_QUERY_KEY = ['teams'] as const;

export function teamQueryKey(teamId: string) {
  return ['teams', teamId] as const;
}

export function teamHomeQueryKey(teamId: string) {
  return ['teams', teamId, 'home'] as const;
}

export function teamMembersQueryKey(teamId: string) {
  return ['teams', teamId, 'members'] as const;
}

export function teamInvitationsQueryKey(teamId: string) {
  return ['teams', teamId, 'invitations'] as const;
}

export function invitationPreviewQueryKey(token: string) {
  return ['invitations', token] as const;
}

export function useTeams() {
  return useQuery({
    queryKey: TEAMS_QUERY_KEY,
    queryFn: async (): Promise<Team[]> => {
      const { data, error, response } = await apiClient.GET('/api/teams');
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useTeam(teamId: string | undefined) {
  return useQuery({
    queryKey: teamId ? teamQueryKey(teamId) : ['teams', 'none'],
    enabled: Boolean(teamId),
    queryFn: async (): Promise<Team> => {
      if (!teamId) {
        throw new Error('Team id is required');
      }
      const { data, error, response } = await apiClient.GET('/api/teams/{id}', {
        params: { path: { id: teamId } },
      });
      if (error || !response.ok || !data) {
        if (response.status === 404 && getLastTeamId() === teamId) {
          clearLastTeamId();
        }
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      setLastTeamId(data.id);
      return data;
    },
  });
}

export function useTeamHome(teamId: string | undefined) {
  return useQuery({
    queryKey: teamId ? teamHomeQueryKey(teamId) : ['teams', 'none', 'home'],
    enabled: Boolean(teamId),
    staleTime: HOME_STALE_TIME_MS,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<TeamHome> => {
      if (!teamId) {
        throw new Error('Team id is required');
      }
      const { data, error, response } = await apiClient.GET('/api/teams/{teamId}/home', {
        params: { path: { teamId } },
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useCreateTeam() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: TeamNameRequest): Promise<Team> => {
      const { data, error, response } = await apiClient.POST('/api/teams', {
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (team) => {
      setLastTeamId(team.id);
      queryClient.setQueryData(teamQueryKey(team.id), team);
      await queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY });
    },
  });
}

export function useUpdateTeam(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: TeamNameRequest): Promise<Team> => {
      const { data, error, response } = await apiClient.PATCH('/api/teams/{id}', {
        params: { path: { id: teamId } },
        body,
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (team) => {
      queryClient.setQueryData(teamQueryKey(teamId), team);
      await queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY });
    },
  });
}

export function useTeamMembers(teamId: string | undefined) {
  return useQuery({
    queryKey: teamId ? teamMembersQueryKey(teamId) : ['teams', 'none', 'members'],
    enabled: Boolean(teamId),
    queryFn: async (): Promise<Member[]> => {
      if (!teamId) {
        throw new Error('Team id is required');
      }
      const { data, error, response } = await apiClient.GET('/api/teams/{id}/members', {
        params: { path: { id: teamId } },
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useUpdateMemberRole(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      userId,
      role,
    }: {
      userId: string;
      role: UpdateMemberRoleRequest['role'];
    }): Promise<Member> => {
      const { data, error, response } = await apiClient.PATCH(
        '/api/teams/{id}/members/{userId}',
        {
          params: { path: { id: teamId, userId } },
          body: { role },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamMembersQueryKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamQueryKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY }),
      ]);
    },
  });
}

export function useRemoveTeamMember(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      userId,
    }: {
      userId: string;
      isSelf?: boolean;
    }): Promise<void> => {
      const { error, response } = await apiClient.DELETE(
        '/api/teams/{id}/members/{userId}',
        {
          params: { path: { id: teamId, userId } },
        },
      );
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async (_data, variables) => {
      if (variables.isSelf) {
        clearLastTeamId();
        queryClient.setQueryData<Team[]>(TEAMS_QUERY_KEY, (previous) =>
          previous?.filter((team) => team.id !== teamId),
        );
        void queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY, exact: true });
        setTimeout(() => {
          queryClient.removeQueries({ queryKey: teamQueryKey(teamId), type: 'inactive' });
        }, 0);
        return;
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamMembersQueryKey(teamId) }),
        queryClient.invalidateQueries({ queryKey: teamQueryKey(teamId), exact: true }),
        queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY, exact: true }),
      ]);
    },
  });
}

export function useTeamInvitations(teamId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: teamId ? teamInvitationsQueryKey(teamId) : ['teams', 'none', 'invitations'],
    enabled: Boolean(teamId) && enabled,
    queryFn: async (): Promise<Invitation[]> => {
      if (!teamId) {
        throw new Error('Team id is required');
      }
      const { data, error, response } = await apiClient.GET(
        '/api/teams/{id}/invitations',
        {
          params: { path: { id: teamId } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useCreateInvitation(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: CreateInvitationRequest): Promise<Invitation> => {
      const { data, error, response } = await apiClient.POST(
        '/api/teams/{id}/invitations',
        {
          params: { path: { id: teamId } },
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
        queryKey: teamInvitationsQueryKey(teamId),
      });
    },
  });
}

export function useRevokeInvitation(teamId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (invitationId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE(
        '/api/teams/{id}/invitations/{invitationId}',
        {
          params: { path: { id: teamId, invitationId } },
        },
      );
      if (error || !response.ok) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: teamInvitationsQueryKey(teamId),
      });
    },
  });
}

export function useInvitationPreview(token: string | undefined) {
  return useQuery({
    queryKey: token ? invitationPreviewQueryKey(token) : ['invitations', 'none'],
    enabled: Boolean(token),
    queryFn: async (): Promise<InvitationPreview> => {
      if (!token) {
        throw new Error('Invitation token is required');
      }
      const { data, error, response } = await apiClient.GET('/api/invitations/{token}', {
        params: { path: { token } },
      });
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
  });
}

export function useAcceptInvitation(token: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (): Promise<Team> => {
      const { data, error, response } = await apiClient.POST(
        '/api/invitations/{token}/accept',
        {
          params: { path: { token } },
        },
      );
      if (error || !response.ok || !data) {
        throw new ApiError(response.status, isApiProblem(error) ? error : undefined);
      }
      return data;
    },
    onSuccess: async (team) => {
      setLastTeamId(team.id);
      queryClient.setQueryData(teamQueryKey(team.id), team);
      await queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY });
    },
  });
}
