package dev.opendashboard.task.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;
import dev.opendashboard.task.domain.TeamHomeSnapshot.ActivityKind;
import dev.opendashboard.task.domain.TeamHomeSnapshot.Board;
import dev.opendashboard.task.domain.TeamHomeSnapshot.MyTasks;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface TeamHomeQuery {

    Home home(UserId actor, UUID teamId);

    record Home(MyTasks myTasks, MyTasks unassignedTasks, List<Board> boards, List<Activity> activity) {
    }

    record Activity(UUID id, ActivityKind kind, Person actor, Instant at, UUID taskId, long taskNumber,
                    String taskTitle, UUID boardId, String boardName, String field, Object oldValue, Object newValue) {
    }
}
