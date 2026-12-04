package dev.opendashboard.team.adapter.out.persistence;

import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.domain.Invitation;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "invitations")
class InvitationEntity {

    @Id
    private UUID id;
    private UUID teamId;
    private String email;

    @Enumerated(EnumType.STRING)
    private TeamRole role;
    @Enumerated(EnumType.STRING)
    private InvitationStatus status;

    private String tokenHash;
    private UUID invitedBy;
    private Instant createdAt;
    private Instant expiresAt;
    private Instant revokedAt;

    @Version
    private long version;

    protected InvitationEntity() {
    }

    InvitationEntity(Invitation invitation) {
        id = invitation.id();
        teamId = invitation.teamId();
        email = invitation.email();
        role = invitation.role();
        status = invitation.status();
        tokenHash = invitation.tokenHash();
        invitedBy = invitation.invitedBy();
        createdAt = invitation.createdAt();
        expiresAt = invitation.expiresAt();
    }

    void changeStatus(InvitationStatus newStatus, Instant at) {
        status = newStatus;
        revokedAt = newStatus == InvitationStatus.REVOKED ? at : null;
    }

    Invitation toDomain() {
        return new Invitation(id, teamId, email, role, status, tokenHash, invitedBy, createdAt, expiresAt);
    }
}
