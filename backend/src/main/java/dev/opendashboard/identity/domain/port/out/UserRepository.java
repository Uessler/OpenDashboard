package dev.opendashboard.identity.domain.port.out;

import dev.opendashboard.identity.domain.User;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserRepository {

    User upsertProfile(User user);

    Optional<User> findByIdentity(User.Provider provider, String subject);

    Optional<User> findById(UUID id);

    Optional<User> updateLocale(UUID id, String locale);

    List<User> findByIds(Collection<UUID> ids);

    boolean existsByIdsAndEmail(Collection<UUID> ids, String email);
}
