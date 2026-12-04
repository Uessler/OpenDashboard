package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.domain.Task;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "tasks")
class TaskEntity {

    @Id
    private UUID id;
    private UUID boardId;
    private UUID parentId;
    private long number;
    private UUID statusId;
    private String title;
    private String description;

    @Enumerated(EnumType.STRING)
    private TaskPriority priority;

    private UUID assigneeId;
    private UUID creatorId;
    private LocalDate dueDate;
    private String position;
    private Instant createdAt;
    private Instant updatedAt;

    @Version
    private long version;

    protected TaskEntity() {
    }

    TaskEntity(Task task) {
        id = task.id();
        boardId = task.boardId();
        parentId = task.parentId();
        number = task.number();
        creatorId = task.creatorId();
        createdAt = task.createdAt();
        update(task);
    }

    void update(Task task) {
        statusId = task.statusId();
        title = task.title();
        description = task.description();
        priority = task.priority();
        assigneeId = task.assigneeId();
        dueDate = task.dueDate();
        position = task.position();
        updatedAt = task.updatedAt();
    }

    void moveToPosition(String position) {
        this.position = position;
    }

    Task toDomain(List<UUID> labels) {
        return new Task(id, boardId, parentId, number, statusId, title, description, priority, assigneeId, creatorId, dueDate,
                position, createdAt, updatedAt, version, labels);
    }
}
