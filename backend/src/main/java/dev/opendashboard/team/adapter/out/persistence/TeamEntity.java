package dev.opendashboard.team.adapter.out.persistence;

import dev.opendashboard.team.domain.Team;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "teams")
class TeamEntity {

    @Id
    private UUID id;
    private String name;
    private Instant createdAt;

    @Version
    private long version;

    protected TeamEntity() {
    }

    TeamEntity(Team team) {
        id = team.id();
        name = team.name();
        createdAt = team.createdAt();
    }

    void rename(String newName) {
        name = newName;
    }

    Team toDomain() {
        return new Team(id, name, createdAt);
    }
}
