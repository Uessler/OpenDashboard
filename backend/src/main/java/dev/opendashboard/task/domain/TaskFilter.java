package dev.opendashboard.task.domain;

import dev.opendashboard.task.TaskPriority;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record TaskFilter(List<UUID> statuses, UUID assignee, boolean unassigned, List<TaskPriority> priorities,
                         List<UUID> labels, LocalDate dueBy, String query) {
}
