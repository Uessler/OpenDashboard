package dev.opendashboard.team.adapter.in.web;

import dev.opendashboard.shared.EmailAddress;
import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.application.port.in.InvitationUseCases.InvitationView;
import dev.opendashboard.team.application.port.in.InvitationUseCases.PreviewView;
import dev.opendashboard.team.application.port.in.TeamUseCases.MemberView;
import dev.opendashboard.team.application.port.in.TeamUseCases.TeamView;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

final class TeamDtos {

    private TeamDtos() {
    }

    record TeamNameRequest(@NotBlank @Size(max = 200) String name) {
    }

    record UpdateMemberRoleRequest(@NotNull TeamRole role) {
    }

    record CreateInvitationRequest(@NotBlank @Email @Size(max = 254) String email, @NotNull TeamRole role) {

        CreateInvitationRequest {
            if (email != null) {
                email = EmailAddress.normalize(email);
            }
        }
    }

    @Schema(name = "Team", requiredProperties = {"id", "name", "myRole", "memberCount", "createdAt"})
    record TeamResponse(UUID id, String name, TeamRole myRole, long memberCount, Instant createdAt) {

        static TeamResponse from(TeamView team) {
            return new TeamResponse(team.id(), team.name(), team.myRole(), team.memberCount(), team.createdAt());
        }
    }

    @Schema(name = "Member", requiredProperties = {"userId", "name", "email", "avatarUrl", "role", "joinedAt"})
    record MemberResponse(UUID userId, String name, String email, @Schema(nullable = true) String avatarUrl,
                          TeamRole role, Instant joinedAt) {

        static MemberResponse from(MemberView member) {
            return new MemberResponse(member.userId(), member.name(), member.email(), member.avatarUrl(),
                    member.role(), member.joinedAt());
        }
    }

    @Schema(name = "Invitation", requiredProperties = {"id", "email", "role", "status", "expiresAt", "invitedBy"})
    record InvitationResponse(UUID id, String email, TeamRole role, InvitationStatus status, Instant expiresAt,
                              UUID invitedBy) {

        static InvitationResponse from(InvitationView invitation) {
            return new InvitationResponse(invitation.id(), invitation.email(), invitation.role(), invitation.status(),
                    invitation.expiresAt(), invitation.invitedBy());
        }
    }

    @Schema(name = "InvitationPreview",
            requiredProperties = {"teamName", "invitedByName", "email", "role", "status", "expiresAt"})
    record InvitationPreviewResponse(String teamName, String invitedByName, String email, TeamRole role,
                                     InvitationStatus status, Instant expiresAt) {

        static InvitationPreviewResponse from(PreviewView preview) {
            return new InvitationPreviewResponse(preview.teamName(), preview.invitedByName(), preview.email(),
                    preview.role(), preview.status(), preview.expiresAt());
        }
    }
}
