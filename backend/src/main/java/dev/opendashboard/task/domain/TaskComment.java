package dev.opendashboard.task.domain;

import java.time.Instant;
import java.util.UUID;

public record TaskComment(UUID id, UUID taskId, UUID authorId, String body, Instant createdAt, Instant editedAt,
                          long version) {
}
