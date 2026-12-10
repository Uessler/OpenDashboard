package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.adapter.in.web.TaskDetailsDtos.AttachmentResponse;
import dev.opendashboard.task.adapter.in.web.TaskDetailsDtos.AttachmentUploadRequest;
import dev.opendashboard.task.adapter.in.web.TaskDetailsDtos.CommentCreateRequest;
import dev.opendashboard.task.adapter.in.web.TaskDetailsDtos.CommentPatchRequest;
import dev.opendashboard.task.adapter.in.web.TaskDetailsDtos.CommentResponse;
import dev.opendashboard.task.adapter.in.web.TaskDetailsDtos.HistoryEntryResponse;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskSummaryResponse;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ETag;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
@SecurityRequirement(name = "session")
@ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
@ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
class TaskDetailsController {

    private static final String ACTOR = "taskDetailsActor";
    private static final String ATTACHMENT_CACHE_CONTROL = "private, no-cache";
    private static final String ATTACHMENT_ETAG = "Strong ETag containing the quoted attachment UUID.";

    private final TaskDetailsUseCases details;
    private final TaskUseCases tasks;

    TaskDetailsController(TaskDetailsUseCases details, TaskUseCases tasks) {
        this.details = details;
        this.tasks = tasks;
    }

    @ModelAttribute(ACTOR)
    UserId authorizeBeforeReadingBody(@CurrentUser UserId actor, HttpServletRequest request,
            @PathVariable(required = false) UUID taskId, @PathVariable(required = false) UUID commentId) {
        // Keep inaccessible resources hidden even when JSON or multipart parsing fails.
        if (HttpMethod.POST.matches(request.getMethod())) {
            details.requireTaskAccess(actor, taskId);
        } else if (HttpMethod.PATCH.matches(request.getMethod())) {
            details.requireCommentAccess(actor, commentId);
        }
        return actor;
    }

    @GetMapping(value = "/tasks/{taskId}/subtasks", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listSubtasks", summary = "List direct subtasks by task number")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<TaskSummaryResponse> listSubtasks(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return tasks.listSubtasks(actor, taskId).stream().map(TaskSummaryResponse::from).toList();
    }

    @GetMapping(value = "/tasks/{taskId}/comments", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listComments", summary = "List comments oldest first")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<CommentResponse> listComments(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return details.listComments(actor, taskId).stream().map(CommentResponse::from).toList();
    }

    @PostMapping(value = "/tasks/{taskId}/comments", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createComment", summary = "Add a comment")
    @ApiResponse(responseCode = "201", description = "Comment created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    CommentResponse createComment(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId,
            @Valid @RequestBody CommentCreateRequest request) {
        return CommentResponse.from(details.addComment(actor, taskId, request.body()));
    }

    @PatchMapping(value = "/comments/{commentId}", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateComment", summary = "Edit a comment as its author",
            description = "A stale version returns comment.version_conflict.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    CommentResponse updateComment(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID commentId,
            @Valid @RequestBody CommentPatchRequest request) {
        return CommentResponse.from(details.editComment(actor, commentId, request.body(), request.version()));
    }

    @DeleteMapping("/comments/{commentId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteComment", summary = "Delete a comment as its author, the team owner or an admin")
    @ApiResponse(responseCode = "204", description = "Comment deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    void deleteComment(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID commentId) {
        details.deleteComment(actor, commentId);
    }

    @GetMapping(value = "/tasks/{taskId}/attachments", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listAttachments", summary = "List attachments newest first")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<AttachmentResponse> listAttachments(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return details.listAttachments(actor, taskId).stream().map(AttachmentResponse::from).toList();
    }

    @PostMapping(value = "/tasks/{taskId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "uploadAttachment", summary = "Upload an attachment of up to 25 MiB",
            description = "An empty file returns attachment.empty. At most 100 attachments may be stored per task.",
            requestBody = @io.swagger.v3.oas.annotations.parameters.RequestBody(required = true,
                    content = @Content(mediaType = MediaType.MULTIPART_FORM_DATA_VALUE,
                            schema = @Schema(implementation = AttachmentUploadRequest.class))))
    @ApiResponse(responseCode = "201", description = "Attachment uploaded", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    @ApiResponse(responseCode = "413", ref = "#/components/responses/PayloadTooLarge")
    AttachmentResponse uploadAttachment(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId,
            @Parameter(hidden = true) MultipartHttpServletRequest request)
            throws IOException, MissingServletRequestPartException {
        var file = request.getFile("file");
        if (file == null) {
            throw new MissingServletRequestPartException("file");
        }
        try (var content = file.getInputStream()) {
            return AttachmentResponse.from(details.addAttachment(actor, taskId, file.getOriginalFilename(),
                    file.getContentType(), file.getSize(), content));
        }
    }

    @GetMapping("/attachments/{attachmentId}/content")
    @Operation(operationId = "downloadAttachment", summary = "Download an attachment",
            description = "The response uses the safe media type of the file or application/octet-stream. "
                    + "Private caches must revalidate every use. Team access is checked on every request.",
            parameters = @Parameter(name = HttpHeaders.IF_NONE_MATCH, in = ParameterIn.HEADER,
                    description = "An ETag, a comma-separated list of ETags, or *.",
                    schema = @Schema(type = "string")))
    @ApiResponse(responseCode = "200", description = "The file", headers = {
            @Header(name = HttpHeaders.ETAG, description = ATTACHMENT_ETAG, schema = @Schema(type = "string")),
            @Header(name = HttpHeaders.CACHE_CONTROL,
                    schema = @Schema(type = "string", allowableValues = ATTACHMENT_CACHE_CONTROL)),
            @Header(name = "Content-Disposition", schema = @Schema(type = "string")),
            @Header(name = "X-Content-Type-Options", schema = @Schema(type = "string", allowableValues = "nosniff")),
            @Header(name = "Content-Security-Policy", schema = @Schema(type = "string", allowableValues = "sandbox"))
    }, content = @Content(mediaType = "*/*", schema = @Schema(type = "string", format = "binary")))
    @ApiResponse(responseCode = "304", description = "Not modified", content = @Content, headers = {
            @Header(name = HttpHeaders.ETAG, description = ATTACHMENT_ETAG, schema = @Schema(type = "string")),
            @Header(name = HttpHeaders.CACHE_CONTROL,
                    schema = @Schema(type = "string", allowableValues = ATTACHMENT_CACHE_CONTROL))
    })
    ResponseEntity<InputStreamResource> downloadAttachment(
            @ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID attachmentId, @Parameter(hidden = true) HttpServletRequest request) {
        var file = details.downloadAttachment(actor, attachmentId);
        var etag = new ETag(attachmentId.toString(), false);
        // Check after authorizing but before opening a stream that MVC might never write.
        if (matchesIfNoneMatch(request, etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED)
                    .eTag(etag.formattedTag())
                    .header(HttpHeaders.CACHE_CONTROL, ATTACHMENT_CACHE_CONTROL)
                    .build();
        }

        var fileName = ContentDisposition.attachment().filename(file.fileName(), StandardCharsets.UTF_8).build();
        return ResponseEntity.ok()
                .eTag(etag.formattedTag())
                .header(HttpHeaders.CACHE_CONTROL, ATTACHMENT_CACHE_CONTROL)
                .contentType(MediaType.parseMediaType(file.contentType()))
                .contentLength(file.size())
                .headers(headers -> headers.setContentDisposition(fileName))
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "sandbox")
                .body(new InputStreamResource(file.openContent().get()));
    }

    private static boolean matchesIfNoneMatch(HttpServletRequest request, ETag current) {
        return Collections.list(request.getHeaders(HttpHeaders.IF_NONE_MATCH)).stream()
                .flatMap(value -> ETag.parse(value).stream())
                .anyMatch(candidate -> candidate.isWildcard() || candidate.compare(current, false));
    }

    @DeleteMapping("/attachments/{attachmentId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteAttachment",
            summary = "Remove an attachment as its uploader, the team owner or an admin")
    @ApiResponse(responseCode = "204", description = "Attachment deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    void deleteAttachment(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID attachmentId) {
        details.deleteAttachment(actor, attachmentId);
    }

    @GetMapping(value = "/tasks/{taskId}/history", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listTaskHistory", summary = "List task history newest first")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<HistoryEntryResponse> listTaskHistory(@ModelAttribute(value = ACTOR, binding = false) @Parameter(hidden = true) UserId actor,
            @PathVariable UUID taskId) {
        return details.listHistory(actor, taskId).stream().map(HistoryEntryResponse::from).toList();
    }
}
