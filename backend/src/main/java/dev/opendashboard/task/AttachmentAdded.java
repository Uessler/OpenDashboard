package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record AttachmentAdded(UUID eventId, UUID attachmentId, UUID taskId, UUID boardId, UUID actorId, Instant at,
                             TaskNotificationSnapshot snapshot, String fileName) {
}
