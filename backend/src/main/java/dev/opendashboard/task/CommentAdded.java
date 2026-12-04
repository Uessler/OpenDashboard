package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record CommentAdded(UUID commentId, UUID taskId, UUID boardId, UUID actorId, Instant at) {
}
