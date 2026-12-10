package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardAccess;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.task.application.port.in.TimeReportQuery.Scope;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;

@Component
class ReportAccess {

    private static final int MAX_PERIOD_DAYS = 366;
    // Dates far outside this range overflow the timestamps used by the report queries.
    private static final LocalDate EARLIEST_DATE = LocalDate.of(2000, 1, 1);
    private static final LocalDate LATEST_DATE = LocalDate.of(9998, 12, 31);

    private final TeamAccessPolicy teams;
    private final BoardAccess boards;

    ReportAccess(TeamAccessPolicy teams, BoardAccess boards) {
        this.teams = teams;
        this.boards = boards;
    }

    Selection check(UserId actor, UUID teamId, LocalDate from, LocalDate to, UUID userId, UUID boardId) {
        Scope scope = teams.requireMember(teamId, actor).canManageTeam() ? Scope.TEAM : Scope.SELF;
        var boardNames = boardNames(actor, teamId, boardId);
        if (from == null || to == null || from.isBefore(EARLIEST_DATE) || from.isAfter(to) ||
                to.isAfter(LATEST_DATE) || ChronoUnit.DAYS.between(from, to) >= MAX_PERIOD_DAYS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "report.invalid_period",
                    "A report requires an inclusive period of 1 to 366 days.");
        }
        if (scope == Scope.SELF && userId != null && !userId.equals(actor.value())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "report.forbidden_user", "You can only select your own user.");
        }
        return new Selection(scope, boardNames, scope == Scope.SELF ? actor.value() : userId);
    }

    private Map<UUID, String> boardNames(UserId actor, UUID teamId, UUID boardId) {
        if (boardId == null) {
            return boards.boardNames(teamId);
        }
        var board = boards.requireBoard(actor, boardId);
        if (!board.teamId().equals(teamId)) {
            throw TaskAccess.notFound();
        }
        return Map.of(boardId, board.boardName());
    }

    record Selection(Scope scope, Map<UUID, String> boardNames, UUID permittedUserId) {
    }
}
