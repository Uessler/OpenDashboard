package dev.opendashboard.notification.domain;

import dev.opendashboard.task.TaskNotificationSnapshot;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TaskNotification(UUID taskId, UUID boardId, Instant at, Kind kind, TaskNotificationSnapshot snapshot,
                               List<TaskNotificationSnapshot.Change> changes, String detail) {

    public TaskNotification {
        changes = List.copyOf(changes);
    }

    public enum Kind {
        MOVED, CHANGED, COMMENTED, ATTACHMENT_ADDED, ATTACHMENT_REMOVED
    }
}
