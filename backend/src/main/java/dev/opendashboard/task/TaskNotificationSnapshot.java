package dev.opendashboard.task;

import java.util.List;
import java.util.UUID;

/** Values captured in the task transaction for notification delivery after the commit. */
public record TaskNotificationSnapshot(UUID teamId, String boardName, long taskNumber, String taskTitle,
                                       String actorName) {

    public record Change(String field, List<String> before, List<String> after) {

        public Change {
            before = List.copyOf(before);
            after = List.copyOf(after);
        }
    }
}
