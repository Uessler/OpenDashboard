package dev.opendashboard.team;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface InvitationDelivery {

    Optional<Details> findPendingInvitation(UUID invitationId);

    Optional<Integer> reserveEmailAttempt(UUID invitationId, int limit);

    record Details(String email, String teamName, String inviterName, TeamRole role, Instant expiresAt, String token) {
    }
}
