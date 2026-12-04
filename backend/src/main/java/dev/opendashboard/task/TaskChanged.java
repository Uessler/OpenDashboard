package dev.opendashboard.task;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TaskChanged(UUID eventId, UUID taskId, UUID boardId, UUID actorId, Instant at, List<Change> changes,
                          UUID enteredStatusId, TaskNotificationSnapshot snapshot,
                          List<TaskNotificationSnapshot.Change> changedFields, UUID parentId, long version) {

    public TaskChanged {
        changes = List.copyOf(changes);
        changedFields = List.copyOf(changedFields);
    }

    public record Change(String field, Object oldValue, Object newValue) {
    }
}
