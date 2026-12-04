package dev.opendashboard.team.domain.port.out;

import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.Team;
import dev.opendashboard.team.domain.TeamMember;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TeamRepository {

    void addTeam(Team team);

    Optional<Team> findTeam(UUID teamId);

    Optional<Team> lockTeam(UUID teamId);

    boolean lockTeamForMember(UUID teamId, UUID userId);

    Team renameTeam(UUID teamId, String name);

    List<TeamEntry> findTeamsForUser(UUID userId);

    void addMember(TeamMember member);

    Optional<TeamMember> findMember(UUID teamId, UUID userId);

    Optional<TeamRole> findMemberRole(UUID teamId, UUID userId);

    List<TeamMember> findMembers(UUID teamId);

    void changeMemberRole(TeamMember member);

    void removeMember(TeamMember member);

    boolean hasMemberWithEmail(UUID teamId, String email);

    long countMembers(UUID teamId);

    long countOwners(UUID teamId);

    record TeamEntry(Team team, TeamRole role, long memberCount) {
    }
}
