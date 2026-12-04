package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.domain.User;
import io.swagger.v3.oas.annotations.media.Schema;

import java.util.UUID;

@Schema(requiredProperties = {"id", "email", "name", "avatarUrl", "locale"})
record CurrentUserResponse(UUID id, String email, String name, @Schema(nullable = true) String avatarUrl,
                           String locale) {

    static CurrentUserResponse from(User user) {
        return new CurrentUserResponse(user.id(), user.email(), user.name(), user.avatarUrl(), user.locale());
    }
}
