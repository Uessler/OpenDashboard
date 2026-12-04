package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record TaskDeleted(UUID taskId, UUID boardId, UUID actorId, Instant at, UUID parentId, UUID eventId) {
}
