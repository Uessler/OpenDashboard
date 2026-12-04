package dev.opendashboard.identity.adapter.out.persistence;

import dev.opendashboard.identity.domain.User;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

interface UserJpaRepository extends Repository<UserEntity, UUID> {

    Optional<UserEntity> findById(UUID id);

    Optional<UserEntity> findByProviderAndSubject(User.Provider provider, String subject);

    List<UserEntity> findByIdIn(Collection<UUID> ids);

    boolean existsByIdInAndEmail(Collection<UUID> ids, String email);

    @Modifying
    @Query(value = """
            INSERT INTO users (id, provider, subject, email, name, avatar_url, locale)
            VALUES (:id, :provider, :subject, :email, :name, :avatarUrl, :locale)
            ON CONFLICT (provider, subject) DO UPDATE SET
                email = EXCLUDED.email,
                name = EXCLUDED.name,
                avatar_url = EXCLUDED.avatar_url,
                updated_at = CURRENT_TIMESTAMP,
                version = users.version + 1
            WHERE (users.email, users.name, users.avatar_url)
                IS DISTINCT FROM (EXCLUDED.email, EXCLUDED.name, EXCLUDED.avatar_url)
            """, nativeQuery = true)
    void upsertProfile(UUID id, String provider, String subject, String email, String name,
                       String avatarUrl, String locale);
}
