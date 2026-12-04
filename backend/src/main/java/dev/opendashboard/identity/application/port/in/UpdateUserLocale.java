package dev.opendashboard.identity.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.domain.User;

import java.util.Optional;

public interface UpdateUserLocale {

    Optional<User> updateLocale(UserId user, String locale);
}
