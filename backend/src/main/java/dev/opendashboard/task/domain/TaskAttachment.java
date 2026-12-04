package dev.opendashboard.task.domain;

import java.time.Instant;
import java.util.UUID;

public record TaskAttachment(UUID id, UUID taskId, String fileName, long size, String contentType, UUID uploaderId,
                             Instant createdAt, String storageKey) {
}
