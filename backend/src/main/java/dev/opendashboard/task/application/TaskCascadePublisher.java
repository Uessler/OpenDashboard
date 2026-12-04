package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardTaskChanges;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskChanged.Change;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Component
class TaskCascadePublisher implements BoardTaskChanges {

    private final TaskRepository tasks;
    private final ApplicationEventPublisher events;

    TaskCascadePublisher(TaskRepository tasks, ApplicationEventPublisher events) {
        this.tasks = tasks;
        this.events = events;
    }

    @Override
    public void removingBoard(UserId actor, UUID boardId) {
        Instant now = Instant.now();
        for (UUID taskId : tasks.findTaskIds(boardId)) {
            events.publishEvent(new TaskDeleted(taskId, boardId, actor.value(), now));
        }
    }

    @Override
    public void removingLabel(UserId actor, UUID boardId, UUID labelId) {
        for (var removal : tasks.versionTasksLosingLabel(boardId, labelId)) {
            var remaining = removal.oldLabelIds().stream().filter(id -> !id.equals(labelId)).toList();
            var change = new Change("labelIds", removal.oldLabelIds(), remaining);
            events.publishEvent(new TaskChanged(removal.taskId(), boardId, actor.value(), removal.updatedAt(),
                    List.of(change)));
        }
    }
}
