package dev.opendashboard.team.adapter.out.persistence;

import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.domain.Invitation;
import dev.opendashboard.team.domain.port.out.InvitationRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class PostgresInvitationRepository implements InvitationRepository {

    private final JdbcClient database;

    @PersistenceContext
    private EntityManager entities;

    PostgresInvitationRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public void add(Invitation invitation) {
        entities.persist(new InvitationEntity(invitation));
    }

    @Override
    public Optional<Invitation> findById(UUID id) {
        return Optional.ofNullable(entities.find(InvitationEntity.class, id)).map(InvitationEntity::toDomain);
    }

    @Override
    public Optional<Invitation> findByTokenHash(String tokenHash) {
        return entities.createQuery("from InvitationEntity where tokenHash = :hash", InvitationEntity.class)
                .setParameter("hash", tokenHash)
                .getResultList().stream().findFirst().map(InvitationEntity::toDomain);
    }

    @Override
    public Optional<UUID> findTeamIdByTokenHash(String tokenHash) {
        return entities.createQuery("select teamId from InvitationEntity where tokenHash = :hash", UUID.class)
                .setParameter("hash", tokenHash)
                .getResultList().stream().findFirst();
    }

    @Override
    public List<Invitation> findPending(UUID teamId, Instant now) {
        return entities.createQuery("""
                from InvitationEntity where teamId = :teamId and status = :pending and expiresAt > :now
                order by createdAt desc, id desc
                """, InvitationEntity.class)
                .setParameter("teamId", teamId)
                .setParameter("pending", InvitationStatus.PENDING)
                .setParameter("now", now)
                .getResultList().stream().map(InvitationEntity::toDomain).toList();
    }

    @Override
    public long countCreatedAfter(UUID teamId, Instant cutoff) {
        return entities.createQuery("""
                select count(invitation) from InvitationEntity invitation
                where invitation.teamId = :teamId and invitation.createdAt > :cutoff
                """, Long.class)
                .setParameter("teamId", teamId)
                .setParameter("cutoff", cutoff)
                .getSingleResult();
    }

    @Override
    public void revokePendingForEmail(UUID teamId, String email, Instant at) {
        entities.createQuery("""
                update versioned InvitationEntity set status = :revoked, revokedAt = :at
                where teamId = :teamId and email = :email and status = :pending
                """)
                .setParameter("teamId", teamId)
                .setParameter("email", email)
                .setParameter("pending", InvitationStatus.PENDING)
                .setParameter("revoked", InvitationStatus.REVOKED)
                .setParameter("at", at)
                .executeUpdate();
    }

    @Override
    public void changeStatus(Invitation invitation, InvitationStatus status, Instant at) {
        entities.find(InvitationEntity.class, invitation.id()).changeStatus(status, at);
    }

    @Override
    public void deleteExpiredAndRevokedBefore(Instant cutoff) {
        database.sql("""
                DELETE FROM invitations
                WHERE (status = 'PENDING' AND expires_at < :cutoff)
                   OR (status = 'REVOKED' AND revoked_at < :cutoff)
                """).param("cutoff", cutoff.atOffset(ZoneOffset.UTC)).update();
    }

    @Override
    public Optional<Integer> reserveEmailAttempt(UUID id, int limit) {
        return database.sql("""
                UPDATE invitations SET email_attempts = email_attempts + 1
                WHERE id = :id AND email_attempts < :limit AND status = 'PENDING' AND expires_at > CURRENT_TIMESTAMP
                RETURNING email_attempts
                """).param("id", id).param("limit", limit).query(Integer.class).optional();
    }
}
