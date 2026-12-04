package dev.opendashboard.team.domain.port.out;

import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.domain.Invitation;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface InvitationRepository {

    void add(Invitation invitation);

    Optional<Invitation> findById(UUID id);

    Optional<Invitation> findByTokenHash(String tokenHash);

    Optional<UUID> findTeamIdByTokenHash(String tokenHash);

    List<Invitation> findPending(UUID teamId, Instant now);

    long countCreatedAfter(UUID teamId, Instant cutoff);

    void revokePendingForEmail(UUID teamId, String email, Instant at);

    void changeStatus(Invitation invitation, InvitationStatus status, Instant at);

    void deleteExpiredAndRevokedBefore(Instant cutoff);

    Optional<Integer> reserveEmailAttempt(UUID id, int limit);
}
