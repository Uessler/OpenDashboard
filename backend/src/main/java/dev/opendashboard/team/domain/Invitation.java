package dev.opendashboard.team.domain;

import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.TeamRole;

import java.time.Instant;
import java.util.UUID;

public record Invitation(UUID id, UUID teamId, String email, TeamRole role, InvitationStatus status,
                         String tokenHash, UUID invitedBy, Instant createdAt, Instant expiresAt) {

    public boolean expiredAt(Instant now) {
        return !expiresAt.isAfter(now);
    }

    public boolean pendingAt(Instant now) {
        return status == InvitationStatus.PENDING && !expiredAt(now);
    }
}
