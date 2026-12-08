package dev.opendashboard.identity.application;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.AuthenticateAccessToken;
import dev.opendashboard.identity.application.port.in.ManageAccessTokens;
import dev.opendashboard.identity.domain.PersonalAccessToken;
import dev.opendashboard.identity.domain.port.out.AccessTokenRepository;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.UuidV7;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
class AccessTokenService implements ManageAccessTokens, AuthenticateAccessToken {

    private static final String PREFIX = "odp_";
    private static final int MAX_ACTIVE_TOKENS = 20;
    private static final long LAST_USED_INTERVAL_SECONDS = 60;

    private final AccessTokenRepository tokens;
    private final SecureRandom random = new SecureRandom();

    AccessTokenService(AccessTokenRepository tokens) {
        this.tokens = tokens;
    }

    @Override
    @Transactional(readOnly = true)
    public List<TokenDetails> list(UserId actor) {
        return tokens.listActive(actor.value(), now()).stream().map(AccessTokenService::details).toList();
    }

    @Override
    @Transactional
    public IssuedToken create(UserId actor, String name, Integer expiresInDays) {
        UUID owner = actor.value();
        if (!tokens.lockOwner(owner)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "auth.unauthenticated", "Authentication is required.");
        }
        Instant createdAt = now();
        if (tokens.countActive(owner, createdAt) >= MAX_ACTIVE_TOKENS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "access_token.limit_reached",
                    "At most 20 personal access tokens can be active.");
        }

        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String secret = PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Instant expiresAt = expiresInDays == null ? null : createdAt.plus(expiresInDays, ChronoUnit.DAYS);
        var token = new PersonalAccessToken(UuidV7.generate(), name, secret.substring(0, PREFIX.length() + 6),
                createdAt, null, expiresAt);
        tokens.insert(owner, token, sha256(secret));
        return new IssuedToken(details(token), secret);
    }

    @Override
    @Transactional
    public void revoke(UserId actor, UUID tokenId) {
        if (!tokens.revoke(actor.value(), tokenId, now())) {
            throw new ApiException(HttpStatus.NOT_FOUND, "resource.not_found", "Resource not found.");
        }
    }

    @Override
    @Transactional
    public Optional<AuthenticatedToken> authenticate(String secret) {
        Instant usedAt = now();
        Instant cutoff = usedAt.minusSeconds(LAST_USED_INTERVAL_SECONDS);
        return tokens.findActiveByHash(sha256(secret), usedAt).map(credential -> {
            if (credential.lastUsedAt() == null || !credential.lastUsedAt().isAfter(cutoff)) {
                tokens.touchIfDue(credential.tokenId(), usedAt, cutoff);
            }
            return new AuthenticatedToken(credential.tokenId(), credential.owner());
        });
    }

    private static TokenDetails details(PersonalAccessToken token) {
        return new TokenDetails(token.id(), token.name(), token.prefix(), token.createdAt(),
                token.lastUsedAt(), token.expiresAt());
    }

    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }

    private static byte[] sha256(String secret) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is unavailable.", exception);
        }
    }
}
