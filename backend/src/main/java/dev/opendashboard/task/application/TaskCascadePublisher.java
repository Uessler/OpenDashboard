package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardAccess.Scope;
import dev.opendashboard.board.BoardTaskChanges;
import dev.opendashboard.board.Label;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskChanged.Change;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component
class TaskCascadePublisher implements BoardTaskChanges {

    private final TaskRepository tasks;
    private final ApplicationEventPublisher events;
    private final TaskHistory history;
    private final TaskNotificationSnapshots snapshots;

    TaskCascadePublisher(TaskRepository tasks, ApplicationEventPublisher events,
            TaskHistory history, TaskNotificationSnapshots snapshots) {
        this.tasks = tasks;
        this.events = events;
        this.history = history;
        this.snapshots = snapshots;
    }

    @Override
    public void removingBoard(UserId actor, UUID boardId) {
        Instant now = Instant.now();
        for (var task : tasks.findTaskRelations(boardId)) {
            events.publishEvent(new TaskDeleted(task.id(), boardId, actor.value(), now, task.parentId(), UuidV7.generate()));
        }
    }

    @Override
    public void removingLabel(UserId actor, UUID boardId, Scope scope, UUID labelId, List<Label> boardLabels) {
        var removals = tasks.versionTasksLosingLabel(boardId, labelId);
        if (removals.isEmpty()) {
            return;
        }
        var labels = boardLabels.stream().collect(Collectors.toMap(Label::id, Function.identity()));
        for (var removal : removals) {
            var remaining = removal.oldLabelIds().stream().filter(id -> !id.equals(labelId)).toList();
            var recorded = history.recordChange(removal.taskId(), actor, removal.updatedAt(), "labels",
                    removal.oldLabelIds().stream().map(labels::get).toList(),
                    remaining.stream().map(labels::get).toList());
            var change = new Change("labelIds", removal.oldLabelIds(), remaining);
            var snapshot = snapshots.capture(removal.identity(), scope, actor);
            events.publishEvent(new TaskChanged(UuidV7.generate(), removal.taskId(), boardId, actor.value(),
                    removal.updatedAt(), List.of(change), null, snapshot, List.of(recorded), removal.parentId(),
                    removal.version()));
        }
    }
}
