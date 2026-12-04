package dev.opendashboard.task;

import java.util.Set;
import java.util.UUID;

/** Read access to recipients of active hooks matching a committed task event. */
public interface TaskHookRecipients {

    Set<UUID> matchingRecipients(UUID taskId, UUID enteredStatusId);
}
