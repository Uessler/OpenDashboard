package dev.opendashboard.team.application;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.TeamAccessPolicy;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.TeamMember;
import dev.opendashboard.team.domain.port.out.TeamRepository;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
class MembershipAccessPolicy implements TeamAccessPolicy {

    private final TeamRepository teams;

    MembershipAccessPolicy(TeamRepository teams) {
        this.teams = teams;
    }

    @Override
    public TeamRole requireMember(UUID teamId, UserId actor) {
        return teams.findMember(teamId, actor.value()).map(TeamMember::role).orElseThrow(TeamErrors::notFound);
    }

    void requireManager(UUID teamId, UserId actor) {
        requireManagerRole(requireMember(teamId, actor));
    }

    TeamRole lockForMember(UUID teamId, UserId actor) {
        if (!teams.lockTeamForMember(teamId, actor.value())) {
            throw TeamErrors.notFound();
        }
        return requireMember(teamId, actor);
    }

    TeamRole lockForManager(UUID teamId, UserId actor) {
        return requireManagerRole(lockForMember(teamId, actor));
    }

    private static TeamRole requireManagerRole(TeamRole role) {
        if (!role.canManageTeam()) {
            throw TeamErrors.forbidden();
        }
        return role;
    }
}
