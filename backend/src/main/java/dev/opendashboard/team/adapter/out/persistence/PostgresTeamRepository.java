package dev.opendashboard.team.adapter.out.persistence;

import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.Team;
import dev.opendashboard.team.domain.TeamMember;
import dev.opendashboard.team.domain.port.out.TeamRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Repository
class PostgresTeamRepository implements TeamRepository {

    private final JdbcClient database;

    PostgresTeamRepository(JdbcClient database) {
        this.database = database;
    }

    @PersistenceContext
    private EntityManager entities;

    @Override
    public void addTeam(Team team) {
        entities.persist(new TeamEntity(team));
    }

    @Override
    public Optional<Team> findTeam(UUID teamId) {
        return Optional.ofNullable(entities.find(TeamEntity.class, teamId)).map(TeamEntity::toDomain);
    }

    @Override
    public Optional<Team> lockTeam(UUID teamId) {
        return Optional.ofNullable(entities.find(TeamEntity.class, teamId, LockModeType.PESSIMISTIC_WRITE))
                .map(TeamEntity::toDomain);
    }

    @Override
    public boolean lockTeamForMember(UUID teamId, UUID userId) {
        return !entities.createQuery("""
                select team from TeamEntity team
                where team.id = :teamId and exists (
                    select 1 from TeamMemberEntity member
                    where member.id.teamId = team.id and member.id.userId = :userId
                )
                """, TeamEntity.class)
                .setParameter("teamId", teamId)
                .setParameter("userId", userId)
                .setLockMode(LockModeType.PESSIMISTIC_WRITE)
                .getResultList().isEmpty();
    }

    @Override
    public Team renameTeam(UUID teamId, String name) {
        var team = entities.find(TeamEntity.class, teamId);
        team.rename(name);
        return team.toDomain();
    }

    @Override
    public List<TeamEntry> findTeamsForUser(UUID userId) {
        return entities.createQuery("""
                select team.id, team.name, team.createdAt, mine.role, count(member)
                from TeamMemberEntity mine join TeamEntity team on team.id = mine.id.teamId
                join TeamMemberEntity member on member.id.teamId = team.id
                where mine.id.userId = :userId
                group by team.id, team.name, team.createdAt, mine.role
                order by team.createdAt, team.id
                """, TeamRow.class)
                .setParameter("userId", userId)
                .getResultList().stream()
                .map(row -> new TeamEntry(new Team(row.id(), row.name(), row.createdAt()), row.role(), row.memberCount()))
                .toList();
    }

    @Override
    public void addMember(TeamMember member) {
        entities.persist(new TeamMemberEntity(member));
    }

    @Override
    public Optional<TeamMember> findMember(UUID teamId, UUID userId) {
        return Optional.ofNullable(entities.find(TeamMemberEntity.class, new TeamMemberEntity.Key(teamId, userId)))
                .map(TeamMemberEntity::toDomain);
    }

    @Override
    public Optional<TeamRole> findMemberRole(UUID teamId, UUID userId) {
        return entities.createQuery("""
                select member.role from TeamMemberEntity member
                where member.id.teamId = :teamId and member.id.userId = :userId
                """, TeamRole.class).setParameter("teamId", teamId).setParameter("userId", userId)
                .getResultList().stream().findFirst();
    }

    @Override
    public List<TeamMember> findMembers(UUID teamId) {
        return entities.createQuery("""
                select member from TeamMemberEntity member where member.id.teamId = :teamId
                order by member.joinedAt, member.id.userId
                """, TeamMemberEntity.class)
                .setParameter("teamId", teamId)
                .getResultList().stream().map(TeamMemberEntity::toDomain).toList();
    }

    @Override
    public Set<UUID> findMemberIds(UUID teamId, Collection<UUID> userIds, boolean lock) {
        if (userIds.isEmpty()) {
            return Set.of();
        }
        String sql = """
                SELECT user_id FROM team_members
                WHERE team_id = :team AND user_id IN (:users)
                ORDER BY user_id
                """;
        if (lock) {
            sql += " FOR KEY SHARE";
        }
        return Set.copyOf(database.sql(sql).param("team", teamId).param("users", userIds).query(UUID.class).list());
    }

    @Override
    public void changeMemberRole(TeamMember member) {
        memberEntity(member).changeRole(member.role());
    }

    @Override
    public void removeMember(TeamMember member) {
        entities.remove(memberEntity(member));
    }

    @Override
    public boolean hasMemberWithEmail(UUID teamId, String email) {
        return database.sql("""
                SELECT EXISTS (
                    SELECT 1 FROM team_members member JOIN users profile ON profile.id = member.user_id
                    WHERE member.team_id = :teamId AND profile.email = :email
                )
                """).param("teamId", teamId).param("email", email).query(Boolean.class).single();
    }

    @Override
    public long countMembers(UUID teamId) {
        return entities.createQuery("""
                select count(member) from TeamMemberEntity member where member.id.teamId = :teamId
                """, Long.class)
                .setParameter("teamId", teamId)
                .getSingleResult();
    }

    @Override
    public long countOwners(UUID teamId) {
        return entities.createQuery("""
                select count(member) from TeamMemberEntity member
                where member.id.teamId = :teamId and member.role = :owner
                """, Long.class)
                .setParameter("teamId", teamId)
                .setParameter("owner", TeamRole.OWNER)
                .getSingleResult();
    }

    private TeamMemberEntity memberEntity(TeamMember member) {
        return entities.find(TeamMemberEntity.class, new TeamMemberEntity.Key(member.teamId(), member.userId()));
    }

    record TeamRow(UUID id, String name, Instant createdAt, TeamRole role, Long memberCount) {
    }
}
