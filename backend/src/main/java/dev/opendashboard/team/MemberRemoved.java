package dev.opendashboard.team;

import java.time.Instant;
import java.util.UUID;

public record MemberRemoved(UUID teamId, UUID userId, UUID actorId, Instant at) {
}
