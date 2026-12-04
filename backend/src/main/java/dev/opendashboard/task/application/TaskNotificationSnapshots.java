package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardAccess.Scope;
import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.TaskNotificationSnapshot;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import dev.opendashboard.task.domain.port.out.TaskRepository.TaskIdentity;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
class TaskNotificationSnapshots {

    private final TaskRepository tasks;
    private final UserDirectory users;

    TaskNotificationSnapshots(TaskRepository tasks, UserDirectory users) {
        this.tasks = tasks;
        this.users = users;
    }

    TaskNotificationSnapshot capture(UUID taskId, Scope board, UserId actor) {
        var task = tasks.findIdentity(taskId).orElseThrow(TaskAccess::notFound);
        return capture(task, board, actor);
    }

    TaskNotificationSnapshot capture(TaskIdentity task, Scope board, UserId actor) {
        var name = users.findProfile(actor.value()).map(Profile::name).orElse(actor.value().toString());
        return new TaskNotificationSnapshot(board.teamId(), board.boardName(), task.number(), task.title(), name);
    }
}
