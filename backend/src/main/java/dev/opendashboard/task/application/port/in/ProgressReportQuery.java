package dev.opendashboard.task.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;
import dev.opendashboard.task.application.port.in.TimeReportQuery.Scope;
import dev.opendashboard.task.domain.ProgressDeliveries;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface ProgressReportQuery {

    Report report(UserId actor, UUID teamId, LocalDate from, LocalDate to, String timezone, UUID boardId, UUID userId,
                  Integer staleDays);

    record Report(LocalDate from, LocalDate to, Scope scope, Attention attention, ProgressDeliveries deliveries, Cycle cycle,
                  List<Workload> workload) {
    }

    record Attention(int staleDays, long taskCount, AttentionList stale, AttentionList overdue, AttentionList unassigned) {
    }

    record AttentionList(long count, List<AttentionTask> tasks) {
    }

    record AttentionTask(UUID taskId, long taskNumber, String taskTitle, Long parentNumber, UUID boardId,
                         String boardName, String statusName, Person assignee, LocalDate dueDate, Instant lastActivityAt) {
    }

    record Cycle(long measuredCount, BigDecimal medianHours, BigDecimal p85Hours, List<CycleStatus> statuses) {
    }

    record CycleStatus(UUID boardId, String boardName, UUID statusId, String statusName, BigDecimal medianHours,
                       long taskCount) {
    }

    record Workload(Person user, boolean active, long notStarted, long inProgress, long overdue, long stale, long delivered) {
    }
}
