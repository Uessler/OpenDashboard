package dev.opendashboard.task.application;

import dev.opendashboard.board.Label;
import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.TaskChanged.Change;
import dev.opendashboard.task.TaskNotificationSnapshot;
import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.port.out.TaskDetailsRepository;
import dev.opendashboard.task.domain.port.out.TaskDetailsRepository.HistoryRow;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Component
class TaskHistory {

    private final TaskDetailsRepository details;
    private final UserDirectory users;

    TaskHistory(TaskDetailsRepository details, UserDirectory users) {
        this.details = details;
        this.users = users;
    }

    void record(UUID taskId, UserId actor, Instant at, String field, Object oldValue, Object newValue) {
        details.addHistory(taskId, new HistoryRow(UuidV7.generate(), actor.value(), at, field, oldValue, newValue));
    }

    List<TaskNotificationSnapshot.Change> recordChanges(Task task, UserId actor, List<Change> changes,
            Map<UUID, Label> labels) {
        var recorded = new ArrayList<TaskNotificationSnapshot.Change>();
        for (Change change : changes) {
            var at = task.updatedAt();
            var field = switch (change.field()) {
                case "assigneeId" -> recordChange(task.id(), actor, at, "assignee",
                        assignee((UUID) change.oldValue()), assignee((UUID) change.newValue()));
                case "labelIds" -> recordChange(task.id(), actor, at, "labels",
                        labelSnapshots(change.oldValue(), labels), labelSnapshots(change.newValue(), labels));
                default -> recordChange(task.id(), actor, at, change.field(), change.oldValue(), change.newValue());
            };
            recorded.add(field);
        }
        return recorded;
    }

    TaskNotificationSnapshot.Change recordChange(UUID taskId, UserId actor, Instant at, String field,
            Object oldValue, Object newValue) {
        record(taskId, actor, at, field, oldValue, newValue);
        if ("description".equals(field)) {
            return new TaskNotificationSnapshot.Change(field, List.of(), List.of());
        }
        return new TaskNotificationSnapshot.Change(field, displayValues(oldValue), displayValues(newValue));
    }

    private static List<String> displayValues(Object value) {
        return switch (value) {
            case null -> List.of();
            case Reference reference -> List.of(reference.name());
            case List<?> labels -> labels.stream().map(Label.class::cast).map(Label::name).toList();
            default -> List.of(value.toString());
        };
    }

    private Reference assignee(UUID id) {
        return id == null ? null : new Reference(id, users.findProfile(id).map(Profile::name).orElse(id.toString()));
    }

    private static List<Label> labelSnapshots(Object value, Map<UUID, Label> labels) {
        return ((List<?>) value).stream().map(labels::get).toList();
    }

    record Reference(UUID id, String name) {
    }

    record AttachmentSnapshot(UUID id, String fileName) {
    }
}
