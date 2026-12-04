package dev.opendashboard.team.adapter.out.persistence;

import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.TeamMember;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "team_members")
class TeamMemberEntity {

    @EmbeddedId
    private Key id;

    @Enumerated(EnumType.STRING)
    private TeamRole role;
    private Instant joinedAt;

    @Version
    private long version;

    protected TeamMemberEntity() {
    }

    TeamMemberEntity(TeamMember member) {
        id = new Key(member.teamId(), member.userId());
        role = member.role();
        joinedAt = member.joinedAt();
    }

    void changeRole(TeamRole newRole) {
        role = newRole;
    }

    TeamMember toDomain() {
        return new TeamMember(id.teamId(), id.userId(), role, joinedAt);
    }

    @Embeddable
    record Key(UUID teamId, UUID userId) implements Serializable {
    }
}
