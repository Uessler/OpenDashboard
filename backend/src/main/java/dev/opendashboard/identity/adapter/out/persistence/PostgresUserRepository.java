package dev.opendashboard.identity.adapter.out.persistence;

import dev.opendashboard.identity.domain.User;
import dev.opendashboard.identity.domain.port.out.UserRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class PostgresUserRepository implements UserRepository {

    private final UserJpaRepository repository;

    PostgresUserRepository(UserJpaRepository repository) {
        this.repository = repository;
    }

    @Override
    public User upsertProfile(User user) {
        repository.upsertProfile(user.id(), user.provider().name(), user.subject(), user.email(),
                user.name(), user.avatarUrl(), user.locale());
        return findByIdentity(user.provider(), user.subject()).orElseThrow();
    }

    @Override
    public Optional<User> findByIdentity(User.Provider provider, String subject) {
        return repository.findByProviderAndSubject(provider, subject).map(UserEntity::toDomain);
    }

    @Override
    public Optional<User> findById(UUID id) {
        return repository.findById(id).map(UserEntity::toDomain);
    }

    @Override
    public Optional<User> updateLocale(UUID id, String locale) {
        return repository.findById(id).map(user -> {
            user.updateLocale(locale);
            return user.toDomain();
        });
    }

    @Override
    public List<User> findByIds(Collection<UUID> ids) {
        return repository.findByIdIn(ids).stream().map(UserEntity::toDomain).toList();
    }

    @Override
    public boolean existsByIdsAndEmail(Collection<UUID> ids, String email) {
        return repository.existsByIdInAndEmail(ids, email);
    }
}
