package dev.opendashboard.identity.application.port.in;

import dev.opendashboard.identity.UserId;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface ManageAccessTokens {

    List<TokenDetails> list(UserId actor);

    IssuedToken create(UserId actor, String name, Integer expiresInDays);

    void revoke(UserId actor, UUID tokenId);

    record TokenDetails(UUID id, String name, String prefix, Instant createdAt, Instant lastUsedAt, Instant expiresAt) {
    }

    record IssuedToken(TokenDetails details, String secret) {
        @Override
        public String toString() {
            return "IssuedToken[redacted]";
        }
    }
}
