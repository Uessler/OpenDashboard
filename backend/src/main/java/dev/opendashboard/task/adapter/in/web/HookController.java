package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.adapter.in.web.HookDtos.HookInput;
import dev.opendashboard.task.adapter.in.web.HookDtos.HookPatchRequest;
import dev.opendashboard.task.adapter.in.web.HookDtos.HookResponse;
import dev.opendashboard.task.application.port.in.HookUseCases;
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

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
@SecurityRequirement(name = "session")
@ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
@ApiResponse(responseCode = "403", description = "Only the task creator can manage hooks (hook.forbidden).",
        ref = "#/components/responses/Forbidden")
@ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
class HookController {

    private static final String ACTOR = "hookActor";
    static final String VALIDATION_CODES =
            " Returns hook.target_status_required, hook.invalid_status or hook.recipient_not_member for invalid configuration.";

    private final HookUseCases hooks;

    HookController(HookUseCases hooks) {
        this.hooks = hooks;
    }

    @ModelAttribute(ACTOR)
    UserId authorizeBeforeReadingBody(@CurrentUser UserId actor, HttpServletRequest request,
            @PathVariable(required = false) UUID taskId, @PathVariable(required = false) UUID hookId) {
        if (HttpMethod.POST.matches(request.getMethod())) {
            hooks.requireTaskCreator(actor, taskId);
        } else if (HttpMethod.PATCH.matches(request.getMethod())) {
            hooks.requireHookOwner(actor, hookId);
        }
        return actor;
    }

    @GetMapping(value = "/tasks/{taskId}/hooks", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listHooks", summary = "List hooks oldest first",
            description = "Only the task creator can list hooks (hook.forbidden).")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<HookResponse> listHooks(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return hooks.listHooks(actor, taskId).stream().map(HookResponse::from).toList();
    }

    @PostMapping(value = "/tasks/{taskId}/hooks", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createHook", summary = "Create a hook as the task creator",
            description = "Returns hook.forbidden for other members or hook.limit_reached beyond ten hooks."
                    + VALIDATION_CODES)
    @ApiResponse(responseCode = "201", description = "Hook created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    HookResponse createHook(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId, @Valid @RequestBody HookInput request) {
        return HookResponse.from(hooks.createHook(actor, taskId, request.toCommand()));
    }

    @PatchMapping(value = "/hooks/{hookId}", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateHook", summary = "Update a hook as the task creator",
            description = "Omitted fields are unchanged. Membership is checked only when recipientIds is provided."
                    + " Returns hook.forbidden for other members or hook.version_conflict for a stale version."
                    + VALIDATION_CODES)
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    HookResponse updateHook(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID hookId, @Valid @RequestBody HookPatchRequest request) {
        return HookResponse.from(hooks.updateHook(actor, hookId, request.toCommand()));
    }

    @DeleteMapping("/hooks/{hookId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteHook", summary = "Delete a hook as the task creator",
            description = "Returns hook.forbidden for other team members.")
    @ApiResponse(responseCode = "204", description = "Hook deleted")
    void deleteHook(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID hookId) {
        hooks.deleteHook(actor, hookId);
    }
}
