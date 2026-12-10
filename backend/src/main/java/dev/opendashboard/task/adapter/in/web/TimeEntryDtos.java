package dev.opendashboard.task.adapter.in.web;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskUserResponse;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases.EditEntry;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases.Entry;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.annotation.JsonDeserialize;

import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.UUID;

final class TimeEntryDtos {

    private TimeEntryDtos() {
    }

    record TimeEntryCreateRequest(
            @NotNull @Min(1) @Max(1440) @JsonDeserialize(using = MinutesDeserializer.class) Integer minutes,
            @Schema(format = "date", requiredMode = Schema.RequiredMode.REQUIRED) String workedOn,
            @Size(max = 500) @Schema(nullable = true) String note) {
    }

    static final class TimeEntryPatchRequest {

        @JsonSetter(nulls = Nulls.FAIL)
        @Min(1) @Max(1440) @JsonDeserialize(using = MinutesDeserializer.class)
        public Integer minutes;

        @JsonSetter(nulls = Nulls.FAIL)
        @Schema(format = "date")
        public String workedOn;

        @NotNull @PositiveOrZero
        public Long version;

        private FieldPatch<String> note = FieldPatch.absent();

        @Size(max = 500)
        @Schema(nullable = true)
        public String getNote() {
            return note.value();
        }

        public void setNote(String value) {
            note = FieldPatch.of(value);
        }

        EditEntry toEdit() {
            var date = workedOn == null ? FieldPatch.<LocalDate>absent() : FieldPatch.of(parseDate(workedOn));
            return new EditEntry(minutes, date, note, version);
        }
    }

    @Schema(name = "TimeEntry", requiredProperties = {"id", "taskId", "user", "minutes", "workedOn", "note",
            "createdAt", "updatedAt", "version"})
    record TimeEntryResponse(UUID id, UUID taskId, TaskUserResponse user, int minutes, LocalDate workedOn,
            @Schema(nullable = true) String note, Instant createdAt, Instant updatedAt, long version) {

        static TimeEntryResponse from(Entry view) {
            var entry = view.entry();
            return new TimeEntryResponse(entry.id(), entry.taskId(), TaskUserResponse.from(view.user()),
                    entry.minutes(), entry.workedOn(), entry.note(), entry.createdAt(), entry.updatedAt(), entry.version());
        }
    }

    @Schema(name = "TaskTime", requiredProperties = {"entries", "ownMinutes", "subtaskMinutes", "totalMinutes"})
    record TaskTimeResponse(List<TimeEntryResponse> entries, long ownMinutes, long subtaskMinutes, long totalMinutes) {

        static TaskTimeResponse from(TaskTimeUseCases.TaskTime view) {
            return new TaskTimeResponse(view.entries().stream().map(TimeEntryResponse::from).toList(),
                    view.ownMinutes(), view.subtaskMinutes(), view.totalMinutes());
        }
    }

    @Schema(requiredProperties = {"id", "userId", "userName", "minutes", "workedOn"})
    record HistoryTimeEntry(UUID id, UUID userId, String userName, int minutes, LocalDate workedOn) {
    }

    static LocalDate parseDate(String value) {
        if (value == null || value.length() != 10) {
            return null;
        }
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    static final class MinutesDeserializer extends ValueDeserializer<Integer> {

        @Override
        public Integer deserialize(JsonParser parser, DeserializationContext context) {
            if (!parser.hasToken(JsonToken.VALUE_NUMBER_INT)) {
                return context.reportInputMismatch(Integer.class, "Minutes must be an integer.");
            }
            return parser.getIntValue();
        }
    }
}
