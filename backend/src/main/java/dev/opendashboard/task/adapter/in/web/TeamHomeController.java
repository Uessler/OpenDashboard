package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.adapter.in.web.TeamHomeDtos.TeamHomeResponse;
import dev.opendashboard.task.application.port.in.TeamHomeQuery;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@SecurityRequirement(name = "session")
class TeamHomeController {

    private final TeamHomeQuery homes;

    TeamHomeController(TeamHomeQuery homes) {
        this.homes = homes;
    }

    @GetMapping(value = "/api/teams/{teamId}/home", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getTeamHome", summary = "Get the team home dashboard",
            description = "Returns the caller's open tasks, board progress and the latest team activity. "
                    + "The activity feed excludes comment text and time entries. Personal access tokens cannot access this endpoint.")
    @ApiResponse(responseCode = "200", description = "Team home dashboard", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    TeamHomeResponse home(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID teamId) {
        return TeamHomeResponse.from(homes.home(actor, teamId));
    }
}
