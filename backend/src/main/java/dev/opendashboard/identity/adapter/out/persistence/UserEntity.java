package dev.opendashboard.identity.adapter.out.persistence;

import dev.opendashboard.identity.domain.User;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "users")
class UserEntity {

    @Id
    private UUID id;

    @Enumerated(EnumType.STRING)
    private User.Provider provider;

    private String subject;
    private String email;
    private String name;
    private String avatarUrl;
    private String locale;
    private Instant createdAt;
    private Instant updatedAt;

    @Version
    private long version;

    protected UserEntity() {
    }

    User toDomain() {
        return new User(id, provider, subject, email, name, avatarUrl, locale);
    }

    void updateLocale(String locale) {
        if (!this.locale.equals(locale)) {
            this.locale = locale;
            this.updatedAt = Instant.now();
        }
    }
}
