package dev.opendashboard.team.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.Team;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface TeamUseCases {

    TeamView createTeam(UserId actor, String name);

    List<TeamView> listTeams(UserId actor);

    TeamView getTeam(UserId actor, UUID teamId);

    TeamView renameTeam(UserId actor, UUID teamId, String name);

    List<MemberView> listMembers(UserId actor, UUID teamId);

    MemberView changeMemberRole(UserId actor, UUID teamId, UUID userId, TeamRole role);

    void removeMember(UserId actor, UUID teamId, UUID userId);

    record TeamView(UUID id, String name, TeamRole myRole, long memberCount, Instant createdAt) {

        public static TeamView from(Team team, TeamRole role, long count) {
            return new TeamView(team.id(), team.name(), role, count, team.createdAt());
        }
    }

    record MemberView(UUID userId, String name, String email, String avatarUrl, TeamRole role, Instant joinedAt) {
    }
}
