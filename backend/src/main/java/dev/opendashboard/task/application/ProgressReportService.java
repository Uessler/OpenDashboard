package dev.opendashboard.task.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.task.application.port.in.ProgressReportQuery;
import dev.opendashboard.task.application.port.in.TimeReportQuery.Scope;
import dev.opendashboard.task.domain.port.out.ProgressReportRepository;
import dev.opendashboard.task.domain.port.out.ProgressReportRepository.Filter;
import dev.opendashboard.task.domain.port.out.ProgressReportRepository.TaskRow;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

@Service
class ProgressReportService implements ProgressReportQuery {

    private static final Set<String> TIMEZONE_IDS = ZoneId.getAvailableZoneIds();

    private final ReportAccess access;
    private final TeamAccessPolicy teams;
    private final UserDirectory users;
    private final ProgressReportRepository reports;

    ProgressReportService(ReportAccess access, TeamAccessPolicy teams, UserDirectory users,
                          ProgressReportRepository reports) {
        this.access = access;
        this.teams = teams;
        this.users = users;
        this.reports = reports;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Report report(UserId actor, UUID teamId, LocalDate from, LocalDate to, String timezone, UUID boardId,
                         UUID userId, Integer staleDays) {
        var now = Instant.now();
        var selection = access.check(actor, teamId, from, to, userId, boardId);
        var zone = timezone(timezone);
        int days = staleDays == null ? 7 : staleDays;
        if (days < 1 || days > 90) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "report.invalid_stale_days", "staleDays must be between 1 and 90.");
        }

        var activeUsers = activeUsers(actor, teamId, selection);
        var rows = reports.aggregate(new Filter(selection.boardNames().keySet(), from, to, zone, now, days, userId,
                selection.permittedUserId(), activeUsers)).orElseThrow(ProgressReportService::invalidTimezone);
        var attention = rows.attention();
        var assignees = Stream.of(attention.stale(), attention.overdue(), attention.unassigned())
                .flatMap(list -> list.tasks().stream()).map(TaskRow::assigneeId).filter(id -> id != null);
        var workloadUsers = rows.workload().stream().map(ProgressReportRepository.WorkloadRow::userId);
        var profiles = users.findProfiles(Stream.concat(assignees, workloadUsers).distinct().toList());
        var boardNames = selection.boardNames();

        var attentionView = new Attention(days, attention.taskCount(), attentionList(attention.stale(), boardNames, profiles),
                attentionList(attention.overdue(), boardNames, profiles),
                attentionList(attention.unassigned(), boardNames, profiles));
        var cycle = rows.cycle();
        var cycleView = new Cycle(cycle.measuredCount(), cycle.medianHours(), cycle.p85Hours(), cycle.statuses().stream()
                .map(row -> new CycleStatus(row.boardId(), boardNames.get(row.boardId()), row.statusId(),
                        row.statusName(), row.medianHours(), row.taskCount()))
                .toList());
        var workload = rows.workload().stream()
                .map(row -> new Workload(TaskService.person(profiles, row.userId()), row.active(), row.notStarted(),
                        row.inProgress(), row.overdue(), row.stale(), row.delivered()))
                .sorted(Comparator.comparing((Workload row) -> row.user().name(), String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(row -> row.user().id()))
                .toList();
        return new Report(from, to, selection.scope(), attentionView, rows.deliveries(), cycleView, workload);
    }

    private Set<UUID> activeUsers(UserId actor, UUID teamId, ReportAccess.Selection selection) {
        if (selection.scope() == Scope.SELF) {
            return Set.of(actor.value());
        }
        if (selection.permittedUserId() == null) {
            return teams.memberIds(teamId);
        }
        return teams.findMemberIds(teamId, Set.of(selection.permittedUserId()));
    }

    private static ZoneId timezone(String value) {
        if (value == null) {
            return ZoneId.of("UTC");
        }
        if (!TIMEZONE_IDS.contains(value)) {
            throw invalidTimezone();
        }
        return ZoneId.of(value);
    }

    private static ApiException invalidTimezone() {
        return new ApiException(HttpStatus.BAD_REQUEST, "report.invalid_timezone", "A valid IANA timezone is required.");
    }

    private static AttentionList attentionList(ProgressReportRepository.AttentionList list,
                                               Map<UUID, String> boardNames, Map<UUID, Profile> profiles) {
        return new AttentionList(list.count(), list.tasks().stream()
                .map(row -> new AttentionTask(row.taskId(), row.taskNumber(), row.taskTitle(), row.parentNumber(),
                        row.boardId(), boardNames.get(row.boardId()), row.statusName(),
                        row.assigneeId() == null ? null : TaskService.person(profiles, row.assigneeId()), row.dueDate(),
                        row.lastActivityAt()))
                .toList());
    }
}
