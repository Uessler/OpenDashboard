package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.adapter.in.web.TimeEntryDtos.TaskTimeResponse;
import dev.opendashboard.task.adapter.in.web.TimeEntryDtos.TimeEntryCreateRequest;
import dev.opendashboard.task.adapter.in.web.TimeEntryDtos.TimeEntryPatchRequest;
import dev.opendashboard.task.adapter.in.web.TimeEntryDtos.TimeEntryResponse;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api")
@SecurityRequirement(name = "session")
@ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
@ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
class TimeEntryController {

    private static final String ACTOR = "timeEntryActor";

    private final TaskTimeUseCases time;

    TimeEntryController(TaskTimeUseCases time) {
        this.time = time;
    }

    @ModelAttribute(ACTOR)
    UserId authorizeBeforeReadingBody(@CurrentUser UserId actor, HttpServletRequest request,
            @PathVariable(required = false) UUID taskId, @PathVariable(required = false) UUID timeEntryId) {
        if (HttpMethod.POST.matches(request.getMethod())) {
            time.requireTaskAccess(actor, taskId);
        } else if (HttpMethod.PATCH.matches(request.getMethod())) {
            time.requireEntryAccess(actor, timeEntryId);
        }
        return actor;
    }

    @GetMapping(value = "/tasks/{taskId}/time-entries", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getTaskTime", summary = "Get a task's time entries and totals",
            description = "Entries belong to the requested task and are sorted by work date and creation time, newest first. "
                    + "The total includes direct subtasks.")
    @ApiResponse(responseCode = "200", description = "Task time", useReturnTypeSchema = true)
    TaskTimeResponse list(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return TaskTimeResponse.from(time.list(actor, taskId));
    }

    @PostMapping(value = "/tasks/{taskId}/time-entries", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createTimeEntry", summary = "Log time on a task as the current user",
            description = "Dates from 2000-01-01 through tomorrow in UTC are allowed. "
                    + "Returns time_entry.invalid_date or time_entry.limit_reached when applicable.")
    @ApiResponse(responseCode = "201", description = "Time entry created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    TimeEntryResponse create(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId, @Valid @RequestBody TimeEntryCreateRequest request) {
        return TimeEntryResponse.from(time.add(actor, taskId, request.minutes(),
                TimeEntryDtos.parseDate(request.workedOn()), request.note()));
    }

    @PatchMapping(value = "/time-entries/{timeEntryId}", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateTimeEntry", summary = "Update a time entry as its author",
            description = "Omitted fields stay unchanged. Null or blank clears note. "
                    + "A stale version returns time_entry.version_conflict.")
    @ApiResponse(responseCode = "200", description = "Time entry updated", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    TimeEntryResponse update(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID timeEntryId, @Valid @RequestBody TimeEntryPatchRequest request) {
        return TimeEntryResponse.from(time.edit(actor, timeEntryId, request.toEdit()));
    }

    @DeleteMapping("/time-entries/{timeEntryId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteTimeEntry", summary = "Delete a time entry as its author, the owner or an admin")
    @ApiResponse(responseCode = "204", description = "Time entry deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    void delete(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID timeEntryId) {
        time.delete(actor, timeEntryId);
    }
}
