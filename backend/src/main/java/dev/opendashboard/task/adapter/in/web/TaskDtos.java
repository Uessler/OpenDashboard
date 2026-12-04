package dev.opendashboard.task.adapter.in.web;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import dev.opendashboard.board.Label;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;
import dev.opendashboard.task.application.port.in.TaskUseCases.TaskView;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class TaskDtos {

    private TaskDtos() {
    }

    record TaskCreateRequest(@NotBlank @Size(max = 200) String title,
                             @Schema(nullable = true) @Size(max = 20000) String description,
                             UUID statusId, @Schema(defaultValue = "MEDIUM") TaskPriority priority,
                             @Schema(nullable = true) UUID assigneeId,
                             @Schema(nullable = true) LocalDate dueDate, List<@NotNull UUID> labelIds) {
    }

    static final class TaskPatchRequest {
        @JsonSetter(nulls = Nulls.FAIL)
        @Size(min = 1, max = 200) @Pattern(regexp = "\\s*\\S[\\s\\S]*")
        public String title;

        @JsonSetter(nulls = Nulls.FAIL)
        public TaskPriority priority;

        @JsonSetter(nulls = Nulls.FAIL)
        public List<@NotNull UUID> labelIds;

        @NotNull @PositiveOrZero
        public Long version;

        private FieldPatch<String> description = FieldPatch.absent();
        private FieldPatch<UUID> assigneeId = FieldPatch.absent();
        private FieldPatch<LocalDate> dueDate = FieldPatch.absent();

        @Size(max = 20000)
        @Schema(nullable = true)
        public String getDescription() {
            return description.value();
        }

        public void setDescription(String value) {
            description = FieldPatch.of(value);
        }

        @Schema(nullable = true)
        public UUID getAssigneeId() {
            return assigneeId.value();
        }

        public void setAssigneeId(UUID value) {
            assigneeId = FieldPatch.of(value);
        }

        @Schema(nullable = true)
        public LocalDate getDueDate() {
            return dueDate.value();
        }

        public void setDueDate(LocalDate value) {
            dueDate = FieldPatch.of(value);
        }

        FieldPatch<String> descriptionPatch() {
            return description;
        }

        FieldPatch<UUID> assigneePatch() {
            return assigneeId;
        }

        FieldPatch<LocalDate> dueDatePatch() {
            return dueDate;
        }
    }

    record MoveTaskRequest(@NotNull UUID statusId,
                           @Schema(description = "The task immediately above the destination") UUID afterTaskId,
                           @Schema(description = "The task immediately below the destination") UUID beforeTaskId) {
    }

    @Schema(name = "TaskUser", requiredProperties = {"id", "name", "avatarUrl"})
    record TaskUserResponse(UUID id, String name, @Schema(nullable = true) String avatarUrl) {

        static TaskUserResponse from(Person person) {
            return new TaskUserResponse(person.id(), person.name(), person.avatarUrl());
        }
    }

    @Schema(name = "TaskAssignee", nullable = true, requiredProperties = {"id", "name", "avatarUrl"})
    record TaskAssigneeResponse(UUID id, String name, @Schema(nullable = true) String avatarUrl) {

        static TaskAssigneeResponse from(Person assignee) {
            return assignee == null ? null : new TaskAssigneeResponse(assignee.id(), assignee.name(), assignee.avatarUrl());
        }
    }

    @Schema(name = "TaskSummary", requiredProperties = {"id", "number", "title", "statusId", "position",
            "priority", "assignee", "dueDate", "labels", "creatorId", "createdAt", "updatedAt", "version"})
    record TaskSummaryResponse(UUID id, long number, String title, UUID statusId, String position, TaskPriority priority,
                               TaskAssigneeResponse assignee,
                               @Schema(nullable = true) LocalDate dueDate, List<TaskLabelResponse> labels,
                               UUID creatorId, Instant createdAt, Instant updatedAt, long version) {

        static TaskSummaryResponse from(TaskView view) {
            var task = view.task();
            return new TaskSummaryResponse(task.id(), task.number(), task.title(), task.statusId(), task.position(),
                    task.priority(), TaskAssigneeResponse.from(view.assignee()), task.dueDate(),
                    taskLabels(view), task.creatorId(), task.createdAt(), task.updatedAt(), task.version());
        }
    }

    @Schema(name = "Task", requiredProperties = {"id", "number", "title", "statusId", "position",
            "priority", "assignee", "dueDate", "labels", "creatorId", "createdAt", "updatedAt", "version",
            "description", "boardId", "creator"})
    record TaskResponse(UUID id, long number, String title, UUID statusId, String position, TaskPriority priority,
                        TaskAssigneeResponse assignee,
                        @Schema(nullable = true) LocalDate dueDate, List<TaskLabelResponse> labels,
                        UUID creatorId, Instant createdAt, Instant updatedAt, long version,
                        @Schema(nullable = true) String description, UUID boardId, TaskUserResponse creator) {

        static TaskResponse from(TaskView view) {
            var task = view.task();
            return new TaskResponse(task.id(), task.number(), task.title(), task.statusId(), task.position(),
                    task.priority(), TaskAssigneeResponse.from(view.assignee()), task.dueDate(), taskLabels(view),
                    task.creatorId(), task.createdAt(), task.updatedAt(), task.version(), task.description(),
                    task.boardId(), TaskUserResponse.from(view.creator()));
        }
    }

    @Schema(name = "Label", requiredProperties = {"id", "name", "color"})
    record TaskLabelResponse(UUID id, String name,
                             @Schema(allowableValues = {"gray", "red", "orange", "yellow", "green", "teal",
                                     "blue", "indigo", "purple", "pink"}) String color) {

        static TaskLabelResponse from(Label label) {
            return new TaskLabelResponse(label.id(), label.name(), label.color());
        }
    }

    private static List<TaskLabelResponse> taskLabels(TaskView view) {
        return view.labels().stream().map(TaskLabelResponse::from).toList();
    }
}
