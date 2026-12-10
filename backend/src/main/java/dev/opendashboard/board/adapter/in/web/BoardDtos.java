package dev.opendashboard.board.adapter.in.web;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import dev.opendashboard.board.Label;
import dev.opendashboard.board.StatusCategory;
import dev.opendashboard.board.application.port.in.BoardUseCases.BoardSummary;
import dev.opendashboard.board.application.port.in.BoardUseCases.BoardView;
import dev.opendashboard.board.domain.BoardStatus;
import dev.opendashboard.shared.FieldPatch;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

final class BoardDtos {

    private static final String NON_BLANK = "\\s*\\S[\\s\\S]*";

    private BoardDtos() {
    }

    record BoardCreateRequest(@NotBlank @Size(max = 200) String name,
                              @Size(max = 20000) @Schema(nullable = true) String description) {
    }

    static final class BoardPatchRequest {
        @JsonSetter(nulls = Nulls.FAIL)
        @Size(min = 1, max = 200) @Pattern(regexp = NON_BLANK)
        public String name;

        @NotNull @PositiveOrZero
        public Long version;

        private FieldPatch<String> description = FieldPatch.absent();

        @Size(max = 20000)
        @Schema(nullable = true)
        public String getDescription() {
            return description.value();
        }

        public void setDescription(String value) {
            description = FieldPatch.of(value);
        }

        FieldPatch<String> descriptionPatch() {
            return description;
        }
    }

    record StatusCreateRequest(@NotBlank @Size(max = 200) String name, @NotNull StatusCategory category,
                               @Schema(defaultValue = "true") Boolean countsAsDelivery) {
    }

    static final class StatusPatchRequest {
        @JsonSetter(nulls = Nulls.FAIL)
        @Size(min = 1, max = 200) @Pattern(regexp = NON_BLANK)
        public String name;

        @JsonSetter(nulls = Nulls.FAIL)
        public StatusCategory category;

        @JsonSetter(nulls = Nulls.FAIL)
        public Boolean countsAsDelivery;

        @NotNull @PositiveOrZero
        public Long version;
    }

    record StatusOrderRequest(@NotNull List<@NotNull UUID> statusIds) {
    }

    record LabelCreateRequest(@NotBlank @Size(max = 200) String name,
                              @NotNull @Pattern(regexp = Label.COLORS)
                              @Schema(allowableValues = {"gray", "red", "orange", "yellow", "green", "teal",
                                      "blue", "indigo", "purple", "pink"}) String color) {
    }

    static final class LabelPatchRequest {
        @JsonSetter(nulls = Nulls.FAIL)
        @Size(min = 1, max = 200) @Pattern(regexp = NON_BLANK)
        public String name;

        @JsonSetter(nulls = Nulls.FAIL)
        @Pattern(regexp = Label.COLORS)
        @Schema(allowableValues = {"gray", "red", "orange", "yellow", "green", "teal",
                "blue", "indigo", "purple", "pink"})
        public String color;
    }

    @Schema(name = "Board", requiredProperties = {"id", "teamId", "name", "description", "statuses", "labels",
            "version", "createdAt", "updatedAt"})
    record BoardResponse(UUID id, UUID teamId, String name, @Schema(nullable = true) String description,
                         List<StatusResponse> statuses, List<LabelResponse> labels, long version,
                         Instant createdAt, Instant updatedAt) {

        static BoardResponse from(BoardView view) {
            var board = view.board();
            return new BoardResponse(board.id(), board.teamId(), board.name(), board.description(),
                    view.statuses().stream().map(StatusResponse::from).toList(),
                    view.labels().stream().map(LabelResponse::from).toList(), board.version(), board.createdAt(),
                    board.updatedAt());
        }
    }

    @Schema(name = "BoardSummary", requiredProperties = {"id", "name", "taskCount", "updatedAt"})
    record BoardSummaryResponse(UUID id, String name, long taskCount, Instant updatedAt) {

        static BoardSummaryResponse from(BoardSummary summary) {
            return new BoardSummaryResponse(summary.id(), summary.name(), summary.taskCount(), summary.updatedAt());
        }
    }

    @Schema(name = "Status", requiredProperties = {"id", "name", "category", "countsAsDelivery", "position", "version"})
    record StatusResponse(UUID id, String name, StatusCategory category, boolean countsAsDelivery,
                          String position, long version) {

        static StatusResponse from(BoardStatus status) {
            return new StatusResponse(status.id(), status.name(), status.category(), status.countsAsDelivery(),
                    status.position(), status.version());
        }
    }

    @Schema(name = "Label", requiredProperties = {"id", "name", "color"})
    record LabelResponse(UUID id, String name,
                         @Schema(allowableValues = {"gray", "red", "orange", "yellow", "green", "teal",
                                 "blue", "indigo", "purple", "pink"}) String color) {

        static LabelResponse from(Label label) {
            return new LabelResponse(label.id(), label.name(), label.color());
        }
    }
}
