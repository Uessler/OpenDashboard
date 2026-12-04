package dev.opendashboard.identity;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface UserDirectory {

    Optional<Profile> findProfile(UUID userId);

    Map<UUID, Profile> findProfiles(Collection<UUID> userIds);

    boolean hasProfileWithEmail(Collection<UUID> userIds, String email);

    record Profile(String name, String email, String avatarUrl, String locale) {
    }
}
