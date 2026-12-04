package dev.opendashboard.task.domain;

import dev.opendashboard.task.TaskPriority;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record Task(UUID id, UUID boardId, UUID parentId, long number, UUID statusId, String title, String description,
                   TaskPriority priority, UUID assigneeId, UUID creatorId, LocalDate dueDate, String position,
                   Instant createdAt, Instant updatedAt, long version, List<UUID> labelIds) {

    public Task {
        labelIds = List.copyOf(labelIds);
    }
}
