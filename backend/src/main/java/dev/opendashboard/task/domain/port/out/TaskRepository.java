package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.TaskDetails;
import dev.opendashboard.task.domain.TaskFilter;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TaskRepository {

    Optional<UUID> findBoardId(UUID taskId);

    Optional<UUID> findParentId(UUID taskId);

    Optional<UUID> findCreatorId(UUID taskId);

    Optional<TaskIdentity> findIdentity(UUID taskId);

    Optional<Task> findTask(UUID taskId);

    List<TaskRelation> findTaskRelations(UUID boardId);

    List<UUID> findChildIds(UUID taskId);

    List<TaskRow> findTasks(UUID boardId, TaskFilter filter);

    List<TaskRow> findSubtasks(UUID taskId);

    TaskDetails getDetails(UUID taskId);

    Optional<String> lastPosition(UUID statusId);

    List<PositionedTask> column(UUID statusId);

    void addTask(Task task);

    Task updateTask(Task task, boolean replaceLabels);

    void updatePositions(List<PositionedTask> positions);

    void deleteTask(UUID taskId);

    List<LabelRemoval> versionTasksLosingLabel(UUID boardId, UUID labelId);

    record TaskRow(Task task, TaskDetails details) {
    }

    record PositionedTask(UUID id, String position) {
    }

    record TaskRelation(UUID id, UUID parentId) {
    }

    record TaskIdentity(long number, String title) {
    }

    record LabelRemoval(UUID taskId, UUID parentId, long version, TaskIdentity identity, Instant updatedAt,
                        List<UUID> oldLabelIds) {
    }
}
