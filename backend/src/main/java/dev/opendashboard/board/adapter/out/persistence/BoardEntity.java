package dev.opendashboard.board.adapter.out.persistence;

import dev.opendashboard.board.domain.Board;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "boards")
class BoardEntity {

    @Id
    private UUID id;
    private UUID teamId;
    private String name;
    private String description;
    private Instant createdAt;
    private Instant updatedAt;

    @Version
    private long version;

    protected BoardEntity() {
    }

    BoardEntity(Board board) {
        id = board.id();
        teamId = board.teamId();
        createdAt = board.createdAt();
        update(board);
    }

    void update(Board board) {
        name = board.name();
        description = board.description();
        updatedAt = board.updatedAt();
    }

    Board toDomain() {
        return new Board(id, teamId, name, description, version, createdAt, updatedAt);
    }
}
