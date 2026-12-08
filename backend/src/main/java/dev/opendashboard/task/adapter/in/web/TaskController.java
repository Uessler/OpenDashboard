package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.adapter.in.web.TaskDtos.MoveTaskRequest;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskCreateRequest;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskPatchRequest;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskResponse;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskSummaryResponse;
import dev.opendashboard.task.application.port.in.TaskUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases.CreateTask;
import dev.opendashboard.task.application.port.in.TaskUseCases.Query;
import dev.opendashboard.task.application.port.in.TaskUseCases.UpdateTask;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
@SecurityRequirement(name = "session")
@ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
@ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
class TaskController {

    private final TaskUseCases tasks;

    TaskController(TaskUseCases tasks) {
        this.tasks = tasks;
    }

    @PostMapping(value = "/boards/{boardId}/tasks",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createTask", summary = "Create a task at the end of a column",
            description = "Returns task.assignee_not_member or task.label_not_in_board for invalid references, or task.invalid_parent unless the parent is a top-level task on this board."
                    + " Hooks require browser authentication and are saved atomically. Returns hook.limit_reached beyond ten hooks."
                    + HookController.VALIDATION_CODES)
    @ApiResponse(responseCode = "201", description = "Resource created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    TaskResponse createTask(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId,
            @Valid @RequestBody TaskCreateRequest request) {
        var command = new CreateTask(request.title(), request.description(), request.statusId(), request.priority(),
                request.assigneeId(), request.dueDate(), request.labelIds(), request.parentId(),
                request.hooks() == null ? List.of() : request.hooks().stream().map(HookDtos.HookInput::toCommand).toList());
        return TaskResponse.from(tasks.createTask(actor, boardId, command));
    }

    @GetMapping(value = "/boards/{boardId}/tasks", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listTasks", summary = "List and filter a board's tasks",
            description = "Values within status, priority and label are ORed. Different filters are ANDed. Assignee accepts a UUID, me or none.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    List<TaskSummaryResponse> listTasks(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId,
            @RequestParam(required = false) List<UUID> status,
            @RequestParam(required = false) String assignee,
            @RequestParam(required = false) List<TaskPriority> priority,
            @RequestParam(required = false) List<UUID> label,
            @Parameter(description = "Inclusive ISO date (YYYY-MM-DD). Excludes tasks without a due date.")
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate dueBy,
            @RequestParam(required = false) String q) {
        var query = new Query(status, assignee, priority, label, dueBy, q);
        return tasks.listTasks(actor, boardId, query).stream().map(TaskSummaryResponse::from).toList();
    }

    @GetMapping(value = "/tasks/{taskId}", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getTask", summary = "Read a task")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    TaskResponse getTask(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return TaskResponse.from(tasks.getTask(actor, taskId));
    }

    @PatchMapping(value = "/tasks/{taskId}",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateTask", summary = "Update a task",
            description = "Omitted fields are unchanged. Null clears description, assigneeId or dueDate. labelIds replaces the full set. A stale version returns task.version_conflict.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    TaskResponse updateTask(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId,
            @Valid @RequestBody TaskPatchRequest request) {
        var command = new UpdateTask(request.title, request.descriptionPatch(), request.priority, request.assigneePatch(),
                request.dueDatePatch(), request.labelIds, request.version);
        return TaskResponse.from(tasks.updateTask(actor, taskId, command));
    }

    @PostMapping(value = "/tasks/{taskId}/move",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "moveTask", summary = "Move a task",
            description = "Omit both neighbors to append. Supply only afterTaskId to place after the last task, only beforeTaskId to place before the first task, or both to place between adjacent tasks. Invalid neighbors return task.invalid_position.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    TaskResponse moveTask(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId,
            @Valid @RequestBody MoveTaskRequest request) {
        return TaskResponse.from(tasks.moveTask(actor, taskId, request.statusId(), request.afterTaskId(),
                request.beforeTaskId()));
    }

    @DeleteMapping(value = "/tasks/{taskId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteTask", summary = "Delete a task")
    @ApiResponse(responseCode = "204", description = "Resource deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    void deleteTask(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        tasks.deleteTask(actor, taskId);
    }
}
