package dev.opendashboard.identity.application;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.application.port.in.FindCurrentUser;
import dev.opendashboard.identity.application.port.in.LoginForDevelopment;
import dev.opendashboard.identity.application.port.in.LoginWithGoogle;
import dev.opendashboard.identity.application.port.in.UpdateUserLocale;
import dev.opendashboard.identity.domain.User;
import dev.opendashboard.identity.domain.port.out.UserRepository;
import dev.opendashboard.shared.EmailAddress;
import dev.opendashboard.shared.UuidV7;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
class IdentityService implements LoginWithGoogle, LoginForDevelopment, FindCurrentUser, UpdateUserLocale, UserDirectory {

    private final UserRepository users;

    IdentityService(UserRepository users) {
        this.users = users;
    }

    @Override
    @Transactional
    public User login(GoogleProfile profile) {
        return users.upsertProfile(new User(UuidV7.generate(), User.Provider.GOOGLE, profile.subject(),
                EmailAddress.normalize(profile.email()), profile.name(), profile.avatarUrl(), supportedLocale(profile.locale())));
    }

    @Override
    @Transactional
    public User login(String email, String name, String languageTag) {
        String normalizedEmail = EmailAddress.normalize(email);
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

    @Override
    @Transactional
    public Optional<User> updateLocale(UserId user, String locale) {
        return users.updateLocale(user.value(), locale);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Profile> findProfile(UUID userId) {
        return users.findById(userId).map(IdentityService::profile);
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, Profile> findProfiles(Collection<UUID> userIds) {
        return users.findByIds(userIds).stream()
                .collect(Collectors.toUnmodifiableMap(User::id, IdentityService::profile));
    }

    @Override
    @Transactional(readOnly = true)
    public boolean hasProfileWithEmail(Collection<UUID> userIds, String email) {
        return users.existsByIdsAndEmail(userIds, email);
    }

    private static Profile profile(User user) {
        return new Profile(user.name(), user.email(), user.avatarUrl(), user.locale());
    }

    private static String supportedLocale(String languageTag) {
        if (languageTag != null && "pt".equals(Locale.forLanguageTag(languageTag).getLanguage())) {
            return "pt-BR";
        }
        return "en";
    }
}
