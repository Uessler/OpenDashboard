package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record TaskCreated(UUID taskId, UUID boardId, UUID actorId, Instant at, UUID parentId) {
}
