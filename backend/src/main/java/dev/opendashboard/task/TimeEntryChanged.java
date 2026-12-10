package dev.opendashboard.task;

import java.util.UUID;

public record TimeEntryChanged(UUID taskId, UUID parentId, UUID boardId, UUID actorId) {
}
