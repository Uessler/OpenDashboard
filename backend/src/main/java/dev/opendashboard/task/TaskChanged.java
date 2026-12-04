package dev.opendashboard.task;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TaskChanged(UUID taskId, UUID boardId, UUID actorId, Instant at, List<Change> changes) {

    public TaskChanged {
        changes = List.copyOf(changes);
    }

    public record Change(String field, Object oldValue, Object newValue) {
    }
}
