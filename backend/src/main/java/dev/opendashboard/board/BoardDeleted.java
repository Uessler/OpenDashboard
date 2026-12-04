package dev.opendashboard.board;

import java.time.Instant;
import java.util.UUID;

public record BoardDeleted(UUID boardId, UUID teamId, UUID actorId, Instant at) {
}
