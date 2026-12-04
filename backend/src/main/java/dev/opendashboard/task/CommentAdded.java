package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record CommentAdded(UUID eventId, UUID commentId, UUID taskId, UUID boardId, UUID actorId, Instant at,
                           TaskNotificationSnapshot snapshot, String excerpt) {
}
