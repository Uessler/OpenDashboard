package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskUserResponse;
import dev.opendashboard.task.application.port.in.TimeReportQuery;
import dev.opendashboard.task.application.port.in.TimeReportQuery.Scope;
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

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@SecurityRequirement(name = "session")
class TimeReportController {

    private final TimeReportQuery reports;

    TimeReportController(TimeReportQuery reports) {
        this.reports = reports;
    }

    @GetMapping(value = "/api/teams/{teamId}/reports/time", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getTimeReport", summary = "Report time for a team over an inclusive date range",
            description = "Owners and admins see team breakdowns. Members only see their own breakdowns. "
                    + "Everyone on the team can see the aggregate for the selected boards, independent of userId. "
                    + "Returns report.invalid_period for an invalid period and report.forbidden_user if a member selects another user.")
    @ApiResponse(responseCode = "200", description = "Aggregated time report", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    TimeReportResponse report(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID teamId,
            @RequestParam(required = false) @Parameter(required = true, schema = @Schema(type = "string", format = "date")) String from,
            @RequestParam(required = false) @Parameter(required = true, schema = @Schema(type = "string", format = "date")) String to,
            @RequestParam(required = false) UUID userId, @RequestParam(required = false) UUID boardId) {
        var report = reports.report(actor, teamId, TimeEntryDtos.parseDate(from), TimeEntryDtos.parseDate(to),
                userId, boardId);
        return new TimeReportResponse(report.from(), report.to(), report.scope(), report.teamMinutes(),
                report.selectedMinutes(), report.byUser().stream().map(ByUserResponse::from).toList(),
                report.byTask().stream().map(ByTaskResponse::from).toList());
    }

    @Schema(name = "TimeReport", requiredProperties = {"from", "to", "scope", "teamMinutes", "selectedMinutes",
            "byUser", "byTask"})
    record TimeReportResponse(LocalDate from, LocalDate to, Scope scope, long teamMinutes, long selectedMinutes,
            List<ByUserResponse> byUser, List<ByTaskResponse> byTask) {
    }

    @Schema(name = "TimeReportUser", requiredProperties = {"user", "active", "minutes", "taskCount"})
    record ByUserResponse(TaskUserResponse user, boolean active, long minutes, long taskCount) {

        static ByUserResponse from(TimeReportQuery.ByUser row) {
            return new ByUserResponse(TaskUserResponse.from(row.user()), row.active(), row.minutes(), row.taskCount());
        }
    }

    @Schema(name = "TimeReportTask", requiredProperties = {"taskId", "taskNumber", "taskTitle", "parentNumber",
            "boardId", "boardName", "user", "minutes", "lastWorkedOn"})
    record ByTaskResponse(UUID taskId, long taskNumber, String taskTitle, @Schema(nullable = true) Long parentNumber,
            UUID boardId, String boardName, TaskUserResponse user, long minutes, LocalDate lastWorkedOn) {

        static ByTaskResponse from(TimeReportQuery.ByTask row) {
            return new ByTaskResponse(row.taskId(), row.taskNumber(), row.taskTitle(), row.parentNumber(),
                    row.boardId(), row.boardName(), TaskUserResponse.from(row.user()), row.minutes(), row.lastWorkedOn());
        }
    }
}
