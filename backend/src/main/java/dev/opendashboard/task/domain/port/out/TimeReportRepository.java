package dev.opendashboard.task.domain.port.out;

import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public interface TimeReportRepository {

    Totals totals(Filter filter);

    List<UserRow> byUser(Filter filter);

    List<TaskRow> byTask(Filter filter);

    record Filter(Set<UUID> boardIds, LocalDate from, LocalDate to, UUID userId) {
    }

    record Totals(long teamMinutes, long selectedMinutes) {
    }

    record UserRow(UUID userId, long minutes, long taskCount) {
    }

    record TaskRow(UUID taskId, long taskNumber, String taskTitle, Long parentNumber, UUID boardId,
                   UUID userId, long minutes, LocalDate lastWorkedOn) {
    }
}
