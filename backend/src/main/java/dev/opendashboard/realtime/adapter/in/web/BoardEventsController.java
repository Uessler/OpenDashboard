package dev.opendashboard.realtime.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.realtime.application.BoardEventPayloads.BoardEventData;
import dev.opendashboard.realtime.application.BoardEventPayloads.TaskActivityEventData;
import dev.opendashboard.realtime.application.BoardEventPayloads.TaskEventData;
import dev.opendashboard.realtime.application.BoardEventPayloads.TaskTimeEventData;
import dev.opendashboard.realtime.application.BoardEventType;
import dev.opendashboard.realtime.application.port.in.SubscribeBoardEvents;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;
import java.util.UUID;

@RestController
@SecurityRequirement(name = "session")
class BoardEventsController {

    private static final Duration MAX_LIFETIME = Duration.ofMinutes(30);

    private final SubscribeBoardEvents events;
    private final long timeoutMillis;

    BoardEventsController(SubscribeBoardEvents events,
            @Value("${opendashboard.realtime.connection-timeout:PT30M}") Duration timeout) {
        if (timeout.toMillis() < 1 || timeout.compareTo(MAX_LIFETIME) > 0) {
            throw new IllegalArgumentException("The SSE connection timeout must be between 1 ms and 30 minutes.");
        }
        this.events = events;
        this.timeoutMillis = timeout.toMillis();
    }

    @GetMapping(value = "/api/boards/{boardId}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(operationId = "subscribeBoardEvents", summary = "Subscribe to committed board changes",
            description = """
                    Each SSE message contains `event: <type>` and `data: <JSON>`.

                    | Event | JSON data |
                    | --- | --- |
                    | `ready` | `{}` |
                    | `task.created`, `task.deleted` | `{taskId, parentId?, actorId}` |
                    | `task.updated`, `task.moved` | `{taskId, parentId?, actorId, version}` |
                    | `task.comments_changed`, `task.attachments_changed` | `{taskId, actorId}` |
                    | `task.time_changed` | `{taskId, parentId, actorId}` (parentId is null for top-level tasks) |
                    | `board.updated`, `board.deleted` | `{boardId, actorId}` |

                    All IDs are UUIDs. `parentId` is present for subtasks. `version` is the committed task version.
                    The server sends a `: ping` comment every 25 seconds by default. A stream lasts at most 30 minutes.
                    The eleventh subscription for a user closes their oldest stream. Leaving the team closes streams for
                    that team. Deleting the board sends `board.deleted` and closes its streams. Reconnect and refetch to
                    resynchronize after a disconnect. The server does not replay events or use Last-Event-ID.
                    """)
    @ApiResponse(responseCode = "200", description = "A stream of board change notices", headers = {
            @Header(name = HttpHeaders.CACHE_CONTROL, schema = @Schema(type = "string", allowableValues = "no-cache")),
            @Header(name = "X-Accel-Buffering", schema = @Schema(type = "string", allowableValues = "no"))
    }, content = @Content(mediaType = MediaType.TEXT_EVENT_STREAM_VALUE,
            schema = @Schema(description = "SSE frames. The referenced types describe the event names and JSON data.",
                    anyOf = {BoardEventType.class, TaskEventData.class, TaskActivityEventData.class,
                            TaskTimeEventData.class, BoardEventData.class}),
            examples = @io.swagger.v3.oas.annotations.media.ExampleObject(value = "event: ready\ndata: {}\n\n: ping\n\n")))
    @ApiResponse(responseCode = "401", description = "Authentication required",
            content = @Content(mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                    schema = @Schema(ref = "#/components/schemas/ApiProblem")))
    @ApiResponse(responseCode = "404", description = "Resource not found",
            content = @Content(mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                    schema = @Schema(ref = "#/components/schemas/ApiProblem")))
    ResponseEntity<SseEmitter> subscribe(@CurrentUser @Parameter(hidden = true) UserId actor,
            @PathVariable UUID boardId) {
        var emitter = new SseEmitter(timeoutMillis);
        var subscription = events.subscribe(actor, boardId, new EmitterClient(emitter));
        emitter.onCompletion(subscription::close);
        emitter.onTimeout(() -> {
            subscription.close();
            emitter.complete();
        });
        emitter.onError(failure -> subscription.close());
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "no-cache")
                .header("X-Accel-Buffering", "no")
                .contentType(MediaType.TEXT_EVENT_STREAM)
                .body(emitter);
    }

    private record EmitterClient(SseEmitter emitter) implements SubscribeBoardEvents.Client {

        @Override
        public void send(String event, Object data) throws IOException {
            emitter.send(SseEmitter.event().name(event).data(data, MediaType.APPLICATION_JSON));
        }

        @Override
        public void heartbeat() throws IOException {
            emitter.send(SseEmitter.event().comment(" ping"));
        }

        @Override
        public void complete() {
            emitter.complete();
        }
    }
}
