package dev.opendashboard.board.domain;

import java.time.Instant;
import java.util.UUID;

public record Board(UUID id, UUID teamId, String name, String description, long version,
                    Instant createdAt, Instant updatedAt) {
}
