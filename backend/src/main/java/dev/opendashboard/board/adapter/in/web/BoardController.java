package dev.opendashboard.board.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.board.adapter.in.web.BoardDtos.BoardCreateRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.BoardPatchRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.BoardResponse;
import dev.opendashboard.board.adapter.in.web.BoardDtos.BoardSummaryResponse;
import dev.opendashboard.board.adapter.in.web.BoardDtos.LabelCreateRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.LabelPatchRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.LabelResponse;
import dev.opendashboard.board.adapter.in.web.BoardDtos.StatusCreateRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.StatusOrderRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.StatusPatchRequest;
import dev.opendashboard.board.adapter.in.web.BoardDtos.StatusResponse;
import dev.opendashboard.board.application.port.in.BoardUseCases;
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
import org.springframework.web.bind.annotation.PutMapping;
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
@ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
class BoardController {

    private final BoardUseCases boards;

    BoardController(BoardUseCases boards) {
        this.boards = boards;
    }

    @PostMapping(value = "/teams/{teamId}/boards",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createBoard", summary = "Create a board")
    @ApiResponse(responseCode = "201", description = "Resource created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    BoardResponse createBoard(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID teamId,
            @Valid @RequestBody BoardCreateRequest request) {
        return BoardResponse.from(boards.createBoard(actor, teamId, request.name(), request.description()));
    }

    @GetMapping(value = "/teams/{teamId}/boards", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listBoards", summary = "List a team's boards")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<BoardSummaryResponse> listBoards(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID teamId) {
        return boards.listBoards(actor, teamId).stream().map(BoardSummaryResponse::from).toList();
    }

    @GetMapping(value = "/boards/{boardId}", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getBoard", summary = "Read a board")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    BoardResponse getBoard(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId) {
        return BoardResponse.from(boards.getBoard(actor, boardId));
    }

    @PatchMapping(value = "/boards/{boardId}",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateBoard", summary = "Update a board",
            description = "An omitted field stays unchanged. A null description clears it.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    BoardResponse updateBoard(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId,
            @Valid @RequestBody BoardPatchRequest request) {
        return BoardResponse.from(boards.updateBoard(actor, boardId, request.name, request.descriptionPatch(),
                request.version));
    }

    @DeleteMapping(value = "/boards/{boardId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteBoard", summary = "Delete a board")
    @ApiResponse(responseCode = "204", description = "Resource deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    void deleteBoard(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId) {
        boards.deleteBoard(actor, boardId);
    }

    @PostMapping(value = "/boards/{boardId}/statuses",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createStatus", summary = "Add a status at the end of the board")
    @ApiResponse(responseCode = "201", description = "Resource created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    StatusResponse createStatus(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId,
            @Valid @RequestBody StatusCreateRequest request) {
        return StatusResponse.from(boards.createStatus(actor, boardId, request.name(), request.category(),
                !Boolean.FALSE.equals(request.countsAsDelivery())));
    }

    @PatchMapping(value = "/statuses/{statusId}",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateStatus", summary = "Update a status")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    StatusResponse updateStatus(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID statusId,
            @Valid @RequestBody StatusPatchRequest request) {
        return StatusResponse.from(boards.updateStatus(actor, statusId, request.name, request.category,
                request.countsAsDelivery, request.version));
    }

    @PutMapping(value = "/boards/{boardId}/status-order",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "reorderStatuses", summary = "Reorder all statuses on a board",
            description = "The request must contain every status exactly once, otherwise returns status.order_mismatch.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    List<StatusResponse> reorderStatuses(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId,
            @Valid @RequestBody StatusOrderRequest request) {
        return boards.reorderStatuses(actor, boardId, request.statusIds()).stream().map(StatusResponse::from).toList();
    }

    @DeleteMapping(value = "/statuses/{statusId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteStatus", summary = "Delete an empty status",
            description = "Returns status.not_empty if tasks remain or board.last_status if it is the last status.")
    @ApiResponse(responseCode = "204", description = "Resource deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    void deleteStatus(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID statusId) {
        boards.deleteStatus(actor, statusId);
    }

    @GetMapping(value = "/boards/{boardId}/labels", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listLabels", summary = "List a board's labels")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    List<LabelResponse> listLabels(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId) {
        return boards.listLabels(actor, boardId).stream().map(LabelResponse::from).toList();
    }

    @PostMapping(value = "/boards/{boardId}/labels",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createLabel", summary = "Create a label",
            description = "Duplicate names return label.duplicate_name.")
    @ApiResponse(responseCode = "201", description = "Resource created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    LabelResponse createLabel(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId,
            @Valid @RequestBody LabelCreateRequest request) {
        return LabelResponse.from(boards.createLabel(actor, boardId, request.name(), request.color()));
    }

    @PatchMapping(value = "/labels/{id}",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateLabel", summary = "Update a label",
            description = "Duplicate names return label.duplicate_name.")
    @ApiResponse(responseCode = "200", description = "Successful response", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    LabelResponse updateLabel(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID id,
            @Valid @RequestBody LabelPatchRequest request) {
        return LabelResponse.from(boards.updateLabel(actor, id, request.name, request.color));
    }

    @DeleteMapping(value = "/labels/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteLabel", summary = "Delete a label and remove it from tasks")
    @ApiResponse(responseCode = "204", description = "Resource deleted")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    void deleteLabel(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID id) {
        boards.deleteLabel(actor, id);
    }
}
