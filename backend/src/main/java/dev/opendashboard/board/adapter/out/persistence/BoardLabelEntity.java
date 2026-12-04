package dev.opendashboard.board.adapter.out.persistence;

import dev.opendashboard.board.Label;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.util.UUID;

@Entity
@Table(name = "board_labels")
class BoardLabelEntity {

    @Id
    private UUID id;
    private UUID boardId;
    private String name;
    private String color;

    @Version
    private long version;

    protected BoardLabelEntity() {
    }

    BoardLabelEntity(UUID boardId, Label label) {
        this.boardId = boardId;
        id = label.id();
        update(label);
    }

    void update(Label label) {
        name = label.name();
        color = label.color();
    }

    Label toDomain() {
        return new Label(id, name, color);
    }
}
