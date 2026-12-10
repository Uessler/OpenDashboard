package dev.opendashboard.realtime.application;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;

import java.util.UUID;

public final class BoardEventPayloads {

    private BoardEventPayloads() {
    }

    @Schema(requiredProperties = {"taskId", "actorId"})
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record TaskEventData(UUID taskId, UUID parentId, UUID actorId, Long version) {
    }

    @Schema(requiredProperties = {"taskId", "actorId"})
    public record TaskActivityEventData(UUID taskId, UUID actorId) {
    }

    @Schema(requiredProperties = {"taskId", "parentId", "actorId"})
    public record TaskTimeEventData(UUID taskId, @Schema(nullable = true) UUID parentId, UUID actorId) {
    }

    @Schema(requiredProperties = {"boardId", "actorId"})
    public record BoardEventData(UUID boardId, UUID actorId) {
    }
}
