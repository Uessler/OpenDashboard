package dev.opendashboard.identity.application.port.in;

import dev.opendashboard.identity.domain.User;

public interface LoginForDevelopment {

    User login(String email, String name, String languageTag);
}
