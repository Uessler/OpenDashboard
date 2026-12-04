package dev.opendashboard.identity.domain;

import java.util.UUID;

public record User(UUID id, Provider provider, String subject, String email, String name,
                   String avatarUrl, String locale) {

    public enum Provider {
        GOOGLE,
        DEVELOPMENT
    }
}
