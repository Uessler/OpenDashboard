package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.TaskFilter;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TaskRepository {

    Optional<UUID> findBoardId(UUID taskId);

    Optional<Task> findTask(UUID taskId);

    List<UUID> findTaskIds(UUID boardId);

    List<Task> findTasks(UUID boardId, TaskFilter filter);

    Optional<String> lastPosition(UUID statusId);

    List<PositionedTask> column(UUID statusId);

    void addTask(Task task);

    Task updateTask(Task task, boolean replaceLabels);

    void updatePositions(List<PositionedTask> positions);

    void deleteTask(UUID taskId);

    List<LabelRemoval> versionTasksLosingLabel(UUID boardId, UUID labelId);

    record PositionedTask(UUID id, String position) {
    }

    record LabelRemoval(UUID taskId, Instant updatedAt, List<UUID> oldLabelIds) {
    }
}
