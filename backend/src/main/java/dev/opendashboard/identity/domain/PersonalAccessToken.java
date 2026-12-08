package dev.opendashboard.identity.domain;

import java.time.Instant;
import java.util.UUID;

public record PersonalAccessToken(UUID id, String name, String prefix, Instant createdAt,
                                  Instant lastUsedAt, Instant expiresAt) {
}
