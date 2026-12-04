package dev.opendashboard.team.application;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

@Component
class InvitationTokens {

    private static final String HMAC = "HmacSHA256";
    private static final int KEY_BYTES = 32;
    private static final byte[] DEVELOPMENT_KEY = "OpenDashboard local development key".getBytes(StandardCharsets.UTF_8);

    private final SecretKeySpec key;

    InvitationTokens(Environment environment, @Value("${INVITATION_TOKEN_SECRET:}") String secret) {
        byte[] bytes;
        if (secret.isBlank() && environment.acceptsProfiles(Profiles.of("(dev | test) & !prod & !production"))) {
            bytes = DEVELOPMENT_KEY;
        } else {
            try {
                bytes = Base64.getDecoder().decode(secret);
            } catch (IllegalArgumentException exception) {
                throw invalidKey();
            }
            if (bytes.length < KEY_BYTES) {
                throw invalidKey();
            }
        }
        key = new SecretKeySpec(bytes, HMAC);
    }

    // The delivery listener can recover the token after a restart without storing it in the outbox.
    String tokenFor(UUID invitationId) {
        try {
            Mac mac = Mac.getInstance(HMAC);
            mac.init(key);
            byte[] digest = mac.doFinal(invitationId.toString().getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Cannot derive invitation token.", exception);
        }
    }

    String hash(String token) {
        try {
            var digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Cannot hash invitation token.", exception);
        }
    }

    private static IllegalStateException invalidKey() {
        return new IllegalStateException("Set INVITATION_TOKEN_SECRET to at least 32 random bytes encoded in Base64.");
    }
}
