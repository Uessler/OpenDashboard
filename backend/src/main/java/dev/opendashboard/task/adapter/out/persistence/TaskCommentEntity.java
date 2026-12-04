package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.TaskComment;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "comments")
class TaskCommentEntity {

    @Id
    private UUID id;
    private UUID taskId;
    private UUID authorId;
    private String body;
    private Instant createdAt;
    private Instant editedAt;

    @Version
    private long version;

    protected TaskCommentEntity() {
    }

    TaskCommentEntity(TaskComment comment) {
        id = comment.id();
        taskId = comment.taskId();
        authorId = comment.authorId();
        body = comment.body();
        createdAt = comment.createdAt();
    }

    void edit(String body, Instant editedAt) {
        this.body = body;
        this.editedAt = editedAt;
    }

    TaskComment toDomain() {
        return new TaskComment(id, taskId, authorId, body, createdAt, editedAt, version);
    }
}
