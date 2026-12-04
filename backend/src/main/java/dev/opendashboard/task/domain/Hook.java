package dev.opendashboard.task.domain;

import dev.opendashboard.task.HookChannel;
import dev.opendashboard.task.HookTrigger;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record Hook(UUID id, UUID taskId, UUID boardId, HookTrigger trigger, UUID targetStatusId, HookChannel channel,
                   boolean active, List<UUID> recipientIds, long version, Instant createdAt) {

    public Hook {
        recipientIds = List.copyOf(recipientIds);
    }
}
