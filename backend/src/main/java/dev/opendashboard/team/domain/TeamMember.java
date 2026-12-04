package dev.opendashboard.team.domain;

import dev.opendashboard.team.TeamRole;

import java.time.Instant;
import java.util.UUID;

public record TeamMember(UUID teamId, UUID userId, TeamRole role, Instant joinedAt) {

    public TeamMember withRole(TeamRole newRole) {
        return new TeamMember(teamId, userId, newRole, joinedAt);
    }
}
