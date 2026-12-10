package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskAssigneeResponse;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskUserResponse;
import dev.opendashboard.task.application.port.in.ProgressReportQuery;
import dev.opendashboard.task.application.port.in.TimeReportQuery.Scope;
import dev.opendashboard.task.domain.ProgressDeliveries;
import io.swagger.v3.oas.annotations.media.Schema;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class ProgressReportDtos {

    private ProgressReportDtos() {
    }

    @Schema(name = "ProgressReport", requiredProperties = {"from", "to", "scope", "attention", "deliveries", "cycle", "workload"})
    record ProgressReportResponse(LocalDate from, LocalDate to, Scope scope, AttentionResponse attention,
                                  DeliveriesResponse deliveries, CycleResponse cycle, List<WorkloadResponse> workload) {

        static ProgressReportResponse from(ProgressReportQuery.Report report) {
            return new ProgressReportResponse(report.from(), report.to(), report.scope(), AttentionResponse.from(report.attention()),
                    DeliveriesResponse.from(report.deliveries()), CycleResponse.from(report.cycle()),
                    report.workload().stream().map(WorkloadResponse::from).toList());
        }
    }

    @Schema(name = "ProgressAttention", requiredProperties = {"staleDays", "taskCount", "stale", "overdue", "unassigned"})
    record AttentionResponse(int staleDays, long taskCount, AttentionListResponse stale, AttentionListResponse overdue,
                             AttentionListResponse unassigned) {

        static AttentionResponse from(ProgressReportQuery.Attention attention) {
            return new AttentionResponse(attention.staleDays(), attention.taskCount(),
                    AttentionListResponse.from(attention.stale()), AttentionListResponse.from(attention.overdue()),
                    AttentionListResponse.from(attention.unassigned()));
        }
    }

    @Schema(name = "ProgressAttentionList", requiredProperties = {"count", "tasks"})
    record AttentionListResponse(long count, List<AttentionTaskResponse> tasks) {

        static AttentionListResponse from(ProgressReportQuery.AttentionList list) {
            return new AttentionListResponse(list.count(), list.tasks().stream().map(AttentionTaskResponse::from).toList());
        }
    }

    @Schema(name = "AttentionTask", requiredProperties = {"taskId", "taskNumber", "taskTitle", "parentNumber",
            "boardId", "boardName", "statusName", "assignee", "dueDate", "lastActivityAt"})
    record AttentionTaskResponse(UUID taskId, long taskNumber, String taskTitle, @Schema(nullable = true) Long parentNumber,
                                 UUID boardId, String boardName, String statusName,
                                 TaskAssigneeResponse assignee, @Schema(nullable = true) LocalDate dueDate,
                                 Instant lastActivityAt) {

        static AttentionTaskResponse from(ProgressReportQuery.AttentionTask task) {
            return new AttentionTaskResponse(task.taskId(), task.taskNumber(), task.taskTitle(), task.parentNumber(),
                    task.boardId(), task.boardName(), task.statusName(),
                    TaskAssigneeResponse.from(task.assignee()), task.dueDate(), task.lastActivityAt());
        }
    }

    @Schema(name = "ProgressDeliveries", requiredProperties = {"created", "delivered", "reopened", "openNow", "weeks"})
    record DeliveriesResponse(long created, long delivered, long reopened, long openNow, List<WeekResponse> weeks) {

        static DeliveriesResponse from(ProgressDeliveries deliveries) {
            return new DeliveriesResponse(deliveries.created(), deliveries.delivered(), deliveries.reopened(), deliveries.openNow(),
                    deliveries.weeks().stream().map(week -> new WeekResponse(week.weekStart(), week.created(), week.delivered())).toList());
        }
    }

    @Schema(name = "ProgressWeek", requiredProperties = {"weekStart", "created", "delivered"})
    record WeekResponse(LocalDate weekStart, long created, long delivered) {
    }

    @Schema(name = "ProgressCycle", requiredProperties = {"measuredCount", "medianHours", "p85Hours", "statuses"})
    record CycleResponse(long measuredCount, @Schema(nullable = true) BigDecimal medianHours,
                         @Schema(nullable = true) BigDecimal p85Hours, List<CycleStatusResponse> statuses) {

        static CycleResponse from(ProgressReportQuery.Cycle cycle) {
            return new CycleResponse(cycle.measuredCount(), cycle.medianHours(), cycle.p85Hours(), cycle.statuses().stream()
                    .map(row -> new CycleStatusResponse(row.boardId(), row.boardName(), row.statusId(), row.statusName(),
                            row.medianHours(), row.taskCount()))
                    .toList());
        }
    }

    @Schema(name = "ProgressCycleStatus", requiredProperties = {"boardId", "boardName", "statusId", "statusName", "medianHours", "taskCount"})
    record CycleStatusResponse(UUID boardId, String boardName, UUID statusId, String statusName, BigDecimal medianHours,
                               long taskCount) {
    }

    @Schema(name = "ProgressWorkload", requiredProperties = {"user", "active", "notStarted", "inProgress", "overdue", "stale", "delivered"})
    record WorkloadResponse(TaskUserResponse user, boolean active, long notStarted, long inProgress,
                            long overdue, long stale, long delivered) {

        static WorkloadResponse from(ProgressReportQuery.Workload workload) {
            return new WorkloadResponse(TaskUserResponse.from(workload.user()), workload.active(), workload.notStarted(),
                    workload.inProgress(), workload.overdue(), workload.stale(), workload.delivered());
        }
    }
}
