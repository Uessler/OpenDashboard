package dev.opendashboard.identity.application.port.in;

import dev.opendashboard.identity.domain.User;

public interface LoginWithGoogle {

    User login(GoogleProfile profile);

    record GoogleProfile(String subject, String email, String name, String avatarUrl, String locale) {
    }
}
