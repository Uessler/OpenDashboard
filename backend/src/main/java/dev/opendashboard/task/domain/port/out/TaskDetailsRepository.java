package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.TaskAttachment;
import dev.opendashboard.task.domain.TaskComment;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TaskDetailsRepository {

    List<TaskComment> listComments(UUID taskId);

    Optional<UUID> findCommentTaskId(UUID commentId);

    Optional<TaskComment> findComment(UUID commentId);

    void addComment(TaskComment comment);

    TaskComment editComment(UUID commentId, String body, Instant editedAt);

    void deleteComment(UUID commentId);

    List<TaskAttachment> listAttachments(UUID taskId);

    long countAttachments(UUID taskId);

    Optional<TaskAttachment> findAttachment(UUID attachmentId);

    void addAttachment(TaskAttachment attachment);

    void deleteAttachment(UUID attachmentId);

    List<HistoryRow> listHistory(UUID taskId);

    void addHistory(UUID taskId, HistoryRow entry);

    record HistoryRow(UUID id, UUID actorId, Instant at, String field, Object oldValue, Object newValue) {
    }
}
