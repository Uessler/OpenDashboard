package dev.opendashboard.team.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.application.port.in.TeamUseCases.TeamView;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface InvitationUseCases {

    InvitationView createInvitation(UserId actor, UUID teamId, String email, TeamRole role);

    List<InvitationView> listInvitations(UserId actor, UUID teamId);

    void revokeInvitation(UserId actor, UUID teamId, UUID invitationId);

    PreviewView previewInvitation(UserId actor, String token);

    TeamView acceptInvitation(UserId actor, String token);

    record InvitationView(UUID id, String email, TeamRole role, InvitationStatus status, Instant expiresAt,
                          UUID invitedBy) {
    }

    record PreviewView(String teamName, String invitedByName, String email, TeamRole role, InvitationStatus status,
                       Instant expiresAt) {
    }
}
