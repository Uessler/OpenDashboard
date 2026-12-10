package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.adapter.in.web.ProgressReportDtos.ProgressReportResponse;
import dev.opendashboard.task.application.port.in.ProgressReportQuery;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@SecurityRequirement(name = "session")
class ProgressReportController {

    private final ProgressReportQuery reports;

    ProgressReportController(ProgressReportQuery reports) {
        this.reports = reports;
    }

    @GetMapping(value = "/api/teams/{teamId}/reports/progress", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getProgressReport", summary = "Report task progress for a team",
            description = "The inclusive period applies to deliveries and cycle metrics. Attention and openNow reflect "
                    + "the current board. The userId filter selects the current assignee across the report. Members see "
                    + "the team's progress but only their own workload row. Personal access tokens cannot access this report.")
    @ApiResponse(responseCode = "200", description = "Aggregated progress report", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    ProgressReportResponse report(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID teamId,
            @RequestParam(required = false) @Parameter(required = true, schema = @Schema(type = "string", format = "date")) String from,
            @RequestParam(required = false) @Parameter(required = true, schema = @Schema(type = "string", format = "date")) String to,
            @RequestParam(required = false) @Parameter(description = "IANA timezone", schema = @Schema(defaultValue = "UTC")) String tz,
            @RequestParam(required = false) UUID boardId, @RequestParam(required = false) UUID userId,
            @RequestParam(required = false) @Parameter(schema = @Schema(type = "integer", format = "int32",
                    defaultValue = "7", minimum = "1", maximum = "90"))
            Integer staleDays) {
        return ProgressReportResponse.from(reports.report(actor, teamId, TimeEntryDtos.parseDate(from),
                TimeEntryDtos.parseDate(to), tz, boardId, userId, staleDays));
    }
}
