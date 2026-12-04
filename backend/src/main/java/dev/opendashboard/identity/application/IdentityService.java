package dev.opendashboard.identity.application;

import dev.opendashboard.identity.application.port.in.FindCurrentUser;
import dev.opendashboard.identity.application.port.in.LoginForDevelopment;
import dev.opendashboard.identity.application.port.in.LoginWithGoogle;
import dev.opendashboard.identity.domain.User;
import dev.opendashboard.identity.domain.port.out.UserRepository;
import dev.opendashboard.shared.UuidV7;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Service
class IdentityService implements LoginWithGoogle, LoginForDevelopment, FindCurrentUser {

    private final UserRepository users;

    IdentityService(UserRepository users) {
        this.users = users;
    }

    @Override
    @Transactional
    public User login(GoogleProfile profile) {
        return users.upsertProfile(new User(UuidV7.generate(), User.Provider.GOOGLE, profile.subject(),
                profile.email(), profile.name(), profile.avatarUrl(), supportedLocale(profile.locale())));
    }

    @Override
    @Transactional
    public User login(String email, String name, String languageTag) {
        String normalizedEmail = email.strip().toLowerCase(Locale.ROOT);
        return users.upsertProfile(new User(UuidV7.generate(), User.Provider.DEVELOPMENT, normalizedEmail,
                normalizedEmail, name.strip(), null, supportedLocale(languageTag)));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<User> byGoogleSubject(String subject) {
        return users.findByIdentity(User.Provider.GOOGLE, subject);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<User> byId(UUID id) {
        return users.findById(id);
    }

    private static String supportedLocale(String languageTag) {
        if (languageTag != null && "pt".equals(Locale.forLanguageTag(languageTag).getLanguage())) {
            return "pt-BR";
        }
        return "en";
    }
}
