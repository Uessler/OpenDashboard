package dev.opendashboard.identity.domain.port.out;

import dev.opendashboard.identity.domain.PersonalAccessToken;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AccessTokenRepository {

    boolean lockOwner(UUID owner);

    long countActive(UUID owner, Instant now);

    List<PersonalAccessToken> listActive(UUID owner, Instant now);

    void insert(UUID owner, PersonalAccessToken token, byte[] hash);

    boolean revoke(UUID owner, UUID tokenId, Instant now);

    Optional<Credential> findActiveByHash(byte[] hash, Instant now);

    void touchIfDue(UUID tokenId, Instant usedAt, Instant cutoff);

    record Credential(UUID tokenId, UUID owner, Instant lastUsedAt) {
    }
}
