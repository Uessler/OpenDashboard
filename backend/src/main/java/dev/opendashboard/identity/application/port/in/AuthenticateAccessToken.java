package dev.opendashboard.identity.application.port.in;

import java.util.Optional;
import java.util.UUID;

public interface AuthenticateAccessToken {

    Optional<AuthenticatedToken> authenticate(String secret);

    record AuthenticatedToken(UUID tokenId, UUID owner) {
    }
}
