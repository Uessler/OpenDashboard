package dev.opendashboard.task.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;

import java.io.InputStream;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

public interface TaskDetailsUseCases {

    void requireTaskAccess(UserId actor, UUID taskId);

    void requireCommentAccess(UserId actor, UUID commentId);

    List<Comment> listComments(UserId actor, UUID taskId);

    Comment addComment(UserId actor, UUID taskId, String body);

    Comment editComment(UserId actor, UUID commentId, String body, long version);

    void deleteComment(UserId actor, UUID commentId);

    List<Attachment> listAttachments(UserId actor, UUID taskId);

    Attachment addAttachment(UserId actor, UUID taskId, String fileName, String contentType, long size,
                             InputStream content);

    Download downloadAttachment(UserId actor, UUID attachmentId);

    void deleteAttachment(UserId actor, UUID attachmentId);

    List<HistoryEntry> listHistory(UserId actor, UUID taskId);

    record Comment(UUID id, UUID taskId, Person author, String body, Instant createdAt, Instant editedAt, long version) {
    }

    record Attachment(UUID id, UUID taskId, String fileName, long size, String contentType, Person uploader,
                      Instant createdAt) {
    }

    record Download(String fileName, String contentType, long size, Supplier<InputStream> openContent) {
    }

    record HistoryEntry(UUID id, Person actor, Instant at, String field, Object oldValue, Object newValue) {
    }
}
