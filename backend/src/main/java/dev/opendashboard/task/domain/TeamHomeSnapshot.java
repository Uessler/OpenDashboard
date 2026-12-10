package dev.opendashboard.task.domain;

import dev.opendashboard.task.TaskPriority;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record TeamHomeSnapshot(MyTasks myTasks, MyTasks unassignedTasks, List<Board> boards, List<Activity> activity) {

    public record MyTasks(long count, List<MyTask> tasks) {
    }

    public record MyTask(UUID taskId, long taskNumber, String taskTitle, Long parentNumber, UUID boardId, String boardName,
                         UUID statusId, String statusName, boolean started, TaskPriority priority, LocalDate dueDate,
                         UUID finishStatusId) {
    }

    public record Board(UUID boardId, String name, long notStarted, long inProgress, long finished, Instant lastActivityAt) {
    }

    public enum ActivityKind {
        HISTORY, COMMENT
    }

    public record Activity(UUID id, ActivityKind kind, UUID actorId, Instant at, UUID taskId, long taskNumber,
                           String taskTitle, UUID boardId, String boardName, String field, Object oldValue, Object newValue) {
    }
}
