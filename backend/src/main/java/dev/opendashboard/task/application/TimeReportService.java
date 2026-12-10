package dev.opendashboard.task.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.application.port.in.TimeReportQuery;
import dev.opendashboard.task.domain.port.out.TimeReportRepository;
import dev.opendashboard.task.domain.port.out.TimeReportRepository.Filter;
import dev.opendashboard.task.domain.port.out.TimeReportRepository.UserRow;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Service
class TimeReportService implements TimeReportQuery {

    private final TeamAccessPolicy teams;
    private final ReportAccess access;
    private final UserDirectory users;
    private final TimeReportRepository reports;

    TimeReportService(TeamAccessPolicy teams, ReportAccess access, UserDirectory users, TimeReportRepository reports) {
        this.teams = teams;
        this.access = access;
        this.users = users;
        this.reports = reports;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Report report(UserId actor, UUID teamId, LocalDate from, LocalDate to, UUID userId, UUID boardId) {
        var selection = access.check(actor, teamId, from, to, userId, boardId);
        var boardNames = selection.boardNames();
        var scope = selection.scope();
        if (boardNames.isEmpty()) {
            return new Report(from, to, scope, 0, 0, List.of(), List.of());
        }

        // Apply SELF to the SQL filter even when the caller supplies no userId.
        var filter = new Filter(boardNames.keySet(), from, to, selection.permittedUserId());
        var totals = reports.totals(filter);
        var usersWithTime = reports.byUser(filter);
        var userIds = usersWithTime.stream().map(UserRow::userId).toList();
        var profiles = users.findProfiles(userIds);
        var active = teams.findMemberIds(teamId, userIds);

        List<ByUser> byUser = usersWithTime.stream().map(row -> new ByUser(TaskService.person(profiles, row.userId()),
                active.contains(row.userId()), row.minutes(), row.taskCount())).toList();
        List<ByTask> byTask = reports.byTask(filter).stream().map(row -> new ByTask(row.taskId(), row.taskNumber(),
                row.taskTitle(), row.parentNumber(), row.boardId(), boardNames.get(row.boardId()),
                TaskService.person(profiles, row.userId()), row.minutes(), row.lastWorkedOn())).toList();
        return new Report(from, to, scope, totals.teamMinutes(), totals.selectedMinutes(), byUser, byTask);
    }
}
