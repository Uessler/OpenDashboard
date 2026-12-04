package dev.opendashboard.team.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.adapter.in.web.TeamDtos.CreateInvitationRequest;
import dev.opendashboard.team.adapter.in.web.TeamDtos.InvitationResponse;
import dev.opendashboard.team.adapter.in.web.TeamDtos.MemberResponse;
import dev.opendashboard.team.adapter.in.web.TeamDtos.TeamNameRequest;
import dev.opendashboard.team.adapter.in.web.TeamDtos.TeamResponse;
import dev.opendashboard.team.adapter.in.web.TeamDtos.UpdateMemberRoleRequest;
import dev.opendashboard.team.application.port.in.InvitationUseCases;
import dev.opendashboard.team.application.port.in.TeamUseCases;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/teams")
@ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
class TeamController {

    private final TeamUseCases teams;
    private final InvitationUseCases invitations;

    TeamController(TeamUseCases teams, InvitationUseCases invitations) {
        this.teams = teams;
        this.invitations = invitations;
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createTeam", summary = "Create a team and become its owner",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "201", description = "Team created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    TeamResponse createTeam(@CurrentUser @Parameter(hidden = true) UserId actor,
            @Valid @RequestBody TeamNameRequest request) {
        return TeamResponse.from(teams.createTeam(actor, request.name()));
    }

    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listTeams", summary = "List the current user's teams",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Teams", useReturnTypeSchema = true)
    List<TeamResponse> listTeams(@CurrentUser @Parameter(hidden = true) UserId actor) {
        return teams.listTeams(actor).stream().map(TeamResponse::from).toList();
    }

    @GetMapping(value = "/{id}", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getTeam", summary = "Read a team",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Team", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    TeamResponse getTeam(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id) {
        return TeamResponse.from(teams.getTeam(actor, id));
    }

    @PatchMapping(value = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateTeam", summary = "Rename a team",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Updated team", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    TeamResponse updateTeam(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id,
            @Valid @RequestBody TeamNameRequest request) {
        return TeamResponse.from(teams.renameTeam(actor, id, request.name()));
    }

    @GetMapping(value = "/{id}/members", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listTeamMembers", summary = "List a team's members",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Members", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    List<MemberResponse> listMembers(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id) {
        return teams.listMembers(actor, id).stream().map(MemberResponse::from).toList();
    }

    @PatchMapping(value = "/{id}/members/{userId}", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateTeamMemberRole", summary = "Change a member's role",
            description = "Returns team.last_owner if the change would leave the team without an owner.",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Updated member", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    MemberResponse updateMemberRole(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id,
            @PathVariable UUID userId, @Valid @RequestBody UpdateMemberRoleRequest request) {
        return MemberResponse.from(teams.changeMemberRole(actor, id, userId, request.role()));
    }

    @DeleteMapping("/{id}/members/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "removeTeamMember", summary = "Remove a member or leave the team",
            description = "Returns team.last_owner if the removal would leave the team without an owner.",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "204", description = "Member removed")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    void removeMember(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id,
            @PathVariable UUID userId) {
        teams.removeMember(actor, id, userId);
    }

    @PostMapping(value = "/{id}/invitations", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createInvitation", summary = "Invite a person to the team",
            description = "Replaces a pending invitation for the same email. Returns team.already_member or "
                    + "invitation.rate_limited when applicable.",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "201", description = "Invitation created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    @ApiResponse(responseCode = "429", ref = "#/components/responses/TooManyRequests")
    InvitationResponse createInvitation(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id,
            @Valid @RequestBody CreateInvitationRequest request) {
        return InvitationResponse.from(invitations.createInvitation(actor, id, request.email(), request.role()));
    }

    @GetMapping(value = "/{id}/invitations", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listTeamInvitations", summary = "List pending team invitations",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Pending invitations", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    List<InvitationResponse> listInvitations(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID id) {
        return invitations.listInvitations(actor, id).stream().map(InvitationResponse::from).toList();
    }

    @DeleteMapping("/{id}/invitations/{invitationId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "revokeInvitation", summary = "Revoke a team invitation",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "204", description = "Invitation revoked")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    void revokeInvitation(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id,
            @PathVariable UUID invitationId) {
        invitations.revokeInvitation(actor, id, invitationId);
    }
}
