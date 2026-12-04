package dev.opendashboard.identity.application.port.in;

import dev.opendashboard.identity.domain.User;

import java.util.Optional;
import java.util.UUID;

public interface FindCurrentUser {

    Optional<User> byGoogleSubject(String subject);

    Optional<User> byId(UUID id);
}
