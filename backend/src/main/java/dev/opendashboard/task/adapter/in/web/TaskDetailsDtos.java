package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskUserResponse;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases.Attachment;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases.Comment;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases.HistoryEntry;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import org.hibernate.validator.constraints.CodePointLength;

import java.time.Instant;
import java.util.UUID;

final class TaskDetailsDtos {

    private TaskDetailsDtos() {
    }

    record CommentCreateRequest(
            @NotBlank @CodePointLength(min = 1, max = 10000) @Schema(minLength = 1, maxLength = 10000) String body) {
    }

    record CommentPatchRequest(
            @NotBlank @CodePointLength(min = 1, max = 10000) @Schema(minLength = 1, maxLength = 10000) String body,
            @NotNull @PositiveOrZero Long version) {
    }

    @Schema(name = "Comment", requiredProperties = {"id", "taskId", "author", "body", "createdAt", "editedAt", "version"})
    record CommentResponse(UUID id, UUID taskId, TaskUserResponse author, String body,
                           Instant createdAt, @Schema(nullable = true) Instant editedAt, long version) {

        static CommentResponse from(Comment comment) {
            return new CommentResponse(comment.id(), comment.taskId(), TaskUserResponse.from(comment.author()),
                    comment.body(), comment.createdAt(), comment.editedAt(), comment.version());
        }
    }

    @Schema(requiredProperties = "file")
    record AttachmentUploadRequest(@Schema(type = "string", format = "binary") String file) {
    }

    @Schema(name = "Attachment", requiredProperties = {"id", "taskId", "fileName", "size", "contentType", "uploader",
            "createdAt"})
    record AttachmentResponse(UUID id, UUID taskId, String fileName, long size, String contentType,
                              TaskUserResponse uploader, Instant createdAt) {

        static AttachmentResponse from(Attachment attachment) {
            return new AttachmentResponse(attachment.id(), attachment.taskId(), attachment.fileName(),
                    attachment.size(), attachment.contentType(), TaskUserResponse.from(attachment.uploader()),
                    attachment.createdAt());
        }
    }

    @Schema(name = "HistoryReference", requiredProperties = {"id", "name"})
    record HistoryReference(UUID id, String name) {
    }

    @Schema(name = "HistoryAttachment", requiredProperties = {"id", "fileName"})
    record HistoryAttachment(UUID id, String fileName) {
    }

    @Schema(name = "HistoryEntry", requiredProperties = {"id", "actor", "at", "field", "oldValue", "newValue"})
    record HistoryEntryResponse(UUID id, TaskUserResponse actor, Instant at,
                                @Schema(allowableValues = {"created", "title", "description", "priority", "dueDate",
                                        "status", "assignee", "labels", "attachment", "time_entry"}) String field,
                                Object oldValue, Object newValue) {

        static HistoryEntryResponse from(HistoryEntry entry) {
            return new HistoryEntryResponse(entry.id(), TaskUserResponse.from(entry.actor()), entry.at(), entry.field(),
                    entry.oldValue(), entry.newValue());
        }
    }
}
