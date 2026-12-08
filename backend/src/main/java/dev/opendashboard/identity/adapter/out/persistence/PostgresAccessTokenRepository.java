package dev.opendashboard.identity.adapter.out.persistence;

import dev.opendashboard.identity.domain.PersonalAccessToken;
import dev.opendashboard.identity.domain.port.out.AccessTokenRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class PostgresAccessTokenRepository implements AccessTokenRepository {

    private static final String ACTIVE = "revoked_at IS NULL AND (expires_at IS NULL OR expires_at > :now)";

    private final JdbcClient database;

    PostgresAccessTokenRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public boolean lockOwner(UUID owner) {
        return database.sql("SELECT id FROM users WHERE id = :owner FOR NO KEY UPDATE")
                .param("owner", owner).query(UUID.class).optional().isPresent();
    }

    @Override
    public long countActive(UUID owner, Instant now) {
        return database.sql("SELECT count(*) FROM personal_access_tokens WHERE user_id = :owner AND " + ACTIVE)
                .param("owner", owner).param("now", utc(now)).query(Long.class).single();
    }

    @Override
    public List<PersonalAccessToken> listActive(UUID owner, Instant now) {
        return database.sql("""
                SELECT id, name, prefix, created_at, last_used_at, expires_at
                FROM personal_access_tokens
                WHERE user_id = :owner AND
                """ + ACTIVE + " ORDER BY created_at DESC, id DESC")
                .param("owner", owner).param("now", utc(now))
                .query((row, index) -> new PersonalAccessToken(row.getObject("id", UUID.class),
                        row.getString("name"), row.getString("prefix"), instant(row, "created_at"),
                        instant(row, "last_used_at"), instant(row, "expires_at")))
                .list();
    }

    @Override
    public void insert(UUID owner, PersonalAccessToken token, byte[] hash) {
        database.sql("""
                INSERT INTO personal_access_tokens (id, user_id, name, token_hash, prefix, created_at, expires_at)
                VALUES (:id, :owner, :name, :hash, :prefix, :createdAt, :expiresAt)
                """)
                .param("id", token.id()).param("owner", owner).param("name", token.name()).param("hash", hash)
                .param("prefix", token.prefix()).param("createdAt", utc(token.createdAt()))
                .param("expiresAt", token.expiresAt() == null ? null : utc(token.expiresAt()), Types.TIMESTAMP_WITH_TIMEZONE)
                .update();
    }

    @Override
    public boolean revoke(UUID owner, UUID tokenId, Instant now) {
        return database.sql("""
                UPDATE personal_access_tokens SET revoked_at = COALESCE(revoked_at, :now)
                WHERE id = :id AND user_id = :owner
                """)
                .param("now", utc(now)).param("id", tokenId).param("owner", owner)
                .update() == 1;
    }

    @Override
    public Optional<Credential> findActiveByHash(byte[] hash, Instant now) {
        return database.sql("""
                SELECT id, user_id, last_used_at FROM personal_access_tokens
                WHERE token_hash = :hash AND
                """ + ACTIVE)
                .param("hash", hash).param("now", utc(now))
                .query((row, index) -> new Credential(row.getObject("id", UUID.class),
                        row.getObject("user_id", UUID.class), instant(row, "last_used_at")))
                .optional();
    }

    @Override
    public void touchIfDue(UUID tokenId, Instant usedAt, Instant cutoff) {
        database.sql("""
                UPDATE personal_access_tokens SET last_used_at = :now
                WHERE id = :id AND (last_used_at IS NULL OR last_used_at <= :cutoff) AND
                """ + ACTIVE)
                .param("id", tokenId).param("now", utc(usedAt)).param("cutoff", utc(cutoff))
                .update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        OffsetDateTime value = row.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
