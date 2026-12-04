package dev.opendashboard.team.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.team.MemberRemoved;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.application.port.in.TeamUseCases;
import dev.opendashboard.team.domain.Team;
import dev.opendashboard.team.domain.TeamMember;
import dev.opendashboard.team.domain.port.out.TeamRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

@Service
class TeamService implements TeamUseCases {

    private final TeamRepository teams;
    private final MembershipAccessPolicy access;
    private final UserDirectory users;
    private final ApplicationEventPublisher events;

    TeamService(TeamRepository teams, MembershipAccessPolicy access, UserDirectory users,
            ApplicationEventPublisher events) {
        this.teams = teams;
        this.access = access;
        this.users = users;
        this.events = events;
    }

    @Override
    @Transactional
    public TeamView createTeam(UserId actor, String name) {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        var team = new Team(UuidV7.generate(), name.strip(), now);
        teams.addTeam(team);
        teams.addMember(new TeamMember(team.id(), actor.value(), TeamRole.OWNER, now));
        return TeamView.from(team, TeamRole.OWNER, 1);
    }

    @Override
    @Transactional(readOnly = true)
    public List<TeamView> listTeams(UserId actor) {
        return teams.findTeamsForUser(actor.value()).stream()
                .map(entry -> TeamView.from(entry.team(), entry.role(), entry.memberCount()))
                .toList();
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public TeamView getTeam(UserId actor, UUID teamId) {
        var role = access.requireMember(teamId, actor);
        var team = teams.findTeam(teamId).orElseThrow(TeamErrors::notFound);
        return TeamView.from(team, role, teams.countMembers(teamId));
    }

    @Override
    @Transactional
    public TeamView renameTeam(UserId actor, UUID teamId, String name) {
        var role = access.lockForManager(teamId, actor);
        return TeamView.from(teams.renameTeam(teamId, name.strip()), role, teams.countMembers(teamId));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<MemberView> listMembers(UserId actor, UUID teamId) {
        access.requireMember(teamId, actor);
        var members = teams.findMembers(teamId);
        var profiles = users.findProfiles(members.stream().map(TeamMember::userId).toList());
        return members.stream().map(member -> memberView(member, profiles.get(member.userId()))).toList();
    }

    @Override
    @Transactional
    public MemberView changeMemberRole(UserId actor, UUID teamId, UUID userId, TeamRole role) {
        if (access.lockForMember(teamId, actor) != TeamRole.OWNER) {
            throw TeamErrors.forbidden();
        }
        var member = teams.findMember(teamId, userId).orElseThrow(TeamErrors::notFound);
        if (role != TeamRole.OWNER) {
            requireAnotherOwner(member);
        }
        var updated = member.withRole(role);
        teams.changeMemberRole(updated);
        return memberView(updated, users.findProfile(userId).orElseThrow(TeamErrors::notFound));
    }

    @Override
    @Transactional
    public void removeMember(UserId actor, UUID teamId, UUID userId) {
        var actorRole = access.lockForMember(teamId, actor);
        var member = teams.findMember(teamId, userId).orElseThrow(TeamErrors::notFound);
        if (!actor.value().equals(userId) && !actorRole.canRemove(member.role())) {
            throw TeamErrors.forbidden();
        }
        requireAnotherOwner(member);
        teams.removeMember(member);
        events.publishEvent(new MemberRemoved(teamId, userId, actor.value(), Instant.now()));
    }

    private void requireAnotherOwner(TeamMember member) {
        if (member.role() == TeamRole.OWNER && teams.countOwners(member.teamId()) == 1) {
            throw TeamErrors.lastOwner();
        }
    }

    private static MemberView memberView(TeamMember member, Profile profile) {
        return new MemberView(member.userId(), profile.name(), profile.email(), profile.avatarUrl(),
                member.role(), member.joinedAt());
    }
}
