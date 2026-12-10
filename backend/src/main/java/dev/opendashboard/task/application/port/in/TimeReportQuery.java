package dev.opendashboard.task.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface TimeReportQuery {

    Report report(UserId actor, UUID teamId, LocalDate from, LocalDate to, UUID userId, UUID boardId);

    enum Scope {
        TEAM, SELF
    }

    record Report(LocalDate from, LocalDate to, Scope scope, long teamMinutes, long selectedMinutes,
                  List<ByUser> byUser, List<ByTask> byTask) {
    }

    record ByUser(Person user, boolean active, long minutes, long taskCount) {
    }

    record ByTask(UUID taskId, long taskNumber, String taskTitle, Long parentNumber, UUID boardId, String boardName,
                  Person user, long minutes, LocalDate lastWorkedOn) {
    }
}
