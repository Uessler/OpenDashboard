package dev.opendashboard.task;

import java.time.Instant;
import java.util.UUID;

public record TaskMoved(UUID taskId, UUID boardId, UUID actorId, Instant at, UUID oldStatusId, UUID newStatusId,
                        String oldPosition, String newPosition, UUID parentId, long version) {
}
