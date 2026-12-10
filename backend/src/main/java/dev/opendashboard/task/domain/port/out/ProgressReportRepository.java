package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.ProgressDeliveries;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface ProgressReportRepository {

    Optional<Aggregates> aggregate(Filter filter);

    record Filter(Set<UUID> boardIds, LocalDate from, LocalDate to, ZoneId zone, Instant now, int staleDays,
                  UUID assigneeId, UUID workloadUserId, Set<UUID> activeUsers) {
    }

    record Aggregates(Attention attention, ProgressDeliveries deliveries, Cycle cycle, List<WorkloadRow> workload) {
    }

    record Attention(long taskCount, AttentionList stale, AttentionList overdue, AttentionList unassigned) {
    }

    record AttentionList(long count, List<TaskRow> tasks) {
    }

    record TaskRow(UUID taskId, long taskNumber, String taskTitle, Long parentNumber, UUID boardId, String statusName,
                   UUID assigneeId, LocalDate dueDate, Instant lastActivityAt) {
    }

    record Cycle(long measuredCount, BigDecimal medianHours, BigDecimal p85Hours, List<StatusRow> statuses) {
    }

    record StatusRow(UUID boardId, UUID statusId, String statusName, BigDecimal medianHours, long taskCount) {
    }

    record WorkloadRow(UUID userId, boolean active, long notStarted, long inProgress, long overdue, long stale,
                       long delivered) {
    }
}
