package dev.opendashboard.team.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.adapter.in.web.TeamDtos.InvitationPreviewResponse;
import dev.opendashboard.team.adapter.in.web.TeamDtos.TeamResponse;
import dev.opendashboard.team.application.port.in.InvitationUseCases;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/invitations/{token}")
@ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
@ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
@ApiResponse(responseCode = "410", ref = "#/components/responses/Gone")
class InvitationController {

    private final InvitationUseCases invitations;

    InvitationController(InvitationUseCases invitations) {
        this.invitations = invitations;
    }

    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "previewInvitation", summary = "Read an invitation by token",
            description = "Available to signed-in users with the token. Unavailable invitations return invitation.gone.",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Invitation preview", useReturnTypeSchema = true)
    InvitationPreviewResponse preview(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable String token) {
        return InvitationPreviewResponse.from(invitations.previewInvitation(actor, token));
    }

    @PostMapping(value = "/accept", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "acceptInvitation", summary = "Accept an invitation using the invited email",
            description = "Returns invitation.email_mismatch, invitation.gone or team.already_member when applicable.",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Joined team", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    TeamResponse accept(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable String token) {
        return TeamResponse.from(invitations.acceptInvitation(actor, token));
    }
}
