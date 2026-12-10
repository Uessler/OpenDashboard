package dev.opendashboard.board.adapter.out.persistence;

import dev.opendashboard.board.StatusCategory;
import dev.opendashboard.board.domain.BoardStatus;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.util.UUID;

@Entity
@Table(name = "board_statuses")
class BoardStatusEntity {

    @Id
    private UUID id;
    private UUID boardId;
    private String name;

    @Enumerated(EnumType.STRING)
    private StatusCategory category;
    private boolean countsAsDelivery;
    private String position;

    @Version
    private long version;

    protected BoardStatusEntity() {
    }

    BoardStatusEntity(BoardStatus status) {
        id = status.id();
        boardId = status.boardId();
        update(status);
    }

    void update(BoardStatus status) {
        name = status.name();
        category = status.category();
        countsAsDelivery = status.countsAsDelivery();
        position = status.position();
    }

    BoardStatus toDomain() {
        return new BoardStatus(id, boardId, name, category, countsAsDelivery, position, version);
    }
}
