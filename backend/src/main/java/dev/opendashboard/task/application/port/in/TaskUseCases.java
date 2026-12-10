package dev.opendashboard.task.application.port.in;

import dev.opendashboard.board.Label;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.application.port.in.HookUseCases.CreateHook;
import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.TaskDetails.Counts;
import dev.opendashboard.task.domain.TaskDetails.Parent;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface TaskUseCases {

    TaskView createTask(UserId actor, UUID boardId, CreateTask command);

    List<TaskView> listTasks(UserId actor, UUID boardId, Query query);

    TaskView getTask(UserId actor, UUID taskId);

    List<TaskView> listSubtasks(UserId actor, UUID taskId);

    TaskView updateTask(UserId actor, UUID taskId, UpdateTask command);

    TaskView moveTask(UserId actor, UUID taskId, UUID statusId, UUID afterTaskId, UUID beforeTaskId);

    void deleteTask(UserId actor, UUID taskId);

    record CreateTask(String title, String description, UUID statusId, TaskPriority priority, UUID assigneeId,
                      LocalDate dueDate, List<UUID> labelIds, UUID parentId, List<CreateHook> hooks) {
    }

    record UpdateTask(String title, FieldPatch<String> description, TaskPriority priority, FieldPatch<UUID> assigneeId,
                      FieldPatch<LocalDate> dueDate, List<UUID> labelIds, long version) {
    }

    record Query(List<UUID> statuses, String assignee, List<TaskPriority> priorities, List<UUID> labels,
                 LocalDate dueBy, String text) {
    }

    record Person(UUID id, String name, String avatarUrl) {
    }

    record TaskView(Task task, Person assignee, List<Label> labels, Person creator, Parent parent, Counts counts,
                    long timeSpentMinutes) {
    }
}
