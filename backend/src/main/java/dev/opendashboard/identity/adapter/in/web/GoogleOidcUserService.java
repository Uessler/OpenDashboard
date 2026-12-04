package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.application.port.in.LoginWithGoogle;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.stereotype.Component;

@Component
class GoogleOidcUserService implements OAuth2UserService<OidcUserRequest, OidcUser> {

    private final OidcUserService delegate = new OidcUserService();
    private final LoginWithGoogle login;

    GoogleOidcUserService(LoginWithGoogle login) {
        this.login = login;
    }

    @Override
    public OidcUser loadUser(OidcUserRequest request) {
        OidcUser oidcUser = delegate.loadUser(request);
        String subject = oidcUser.getSubject();
        String email = oidcUser.getEmail();
        String name = oidcUser.getFullName();
        String avatarUrl = oidcUser.getPicture();
        if (!Boolean.TRUE.equals(oidcUser.getEmailVerified()) || invalid(subject, 100)
                || invalid(email, 254) || invalid(name, 200)) {
            throw new OAuth2AuthenticationException("invalid_profile");
        }
        if (avatarUrl != null && avatarUrl.length() > 2048) {
            avatarUrl = null;
        }

        login.login(new LoginWithGoogle.GoogleProfile(subject, email, name, avatarUrl, oidcUser.getLocale()));
        return oidcUser;
    }

    private static boolean invalid(String value, int maxLength) {
        return value == null || value.isBlank() || value.length() > maxLength;
    }
}
