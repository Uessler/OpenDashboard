package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record AttachmentAdded(UUID attachmentId, UUID taskId, UUID boardId, UUID actorId, Instant at) {
}
