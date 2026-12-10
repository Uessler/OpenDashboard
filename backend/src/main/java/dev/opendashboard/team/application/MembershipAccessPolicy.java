package dev.opendashboard.team.application;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.TeamAccessPolicy;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.TeamMember;
import dev.opendashboard.team.domain.port.out.TeamRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Component
class MembershipAccessPolicy implements TeamAccessPolicy {

    private final TeamRepository teams;

    MembershipAccessPolicy(TeamRepository teams) {
        this.teams = teams;
    }

    @Override
    public TeamRole requireMember(UUID teamId, UserId actor) {
        return teams.findMemberRole(teamId, actor.value()).orElseThrow(TeamErrors::notFound);
    }

    @Override
    public Set<UUID> memberIds(UUID teamId) {
        return teams.findMembers(teamId).stream().map(TeamMember::userId).collect(Collectors.toUnmodifiableSet());
    }

    @Override
    public Set<UUID> findMemberIds(UUID teamId, Collection<UUID> userIds) {
        return teams.findMemberIds(teamId, userIds, false);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Set<UUID> lockMemberIds(UUID teamId, Collection<UUID> userIds) {
        return teams.findMemberIds(teamId, userIds, true);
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
