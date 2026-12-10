package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskUserResponse;
import dev.opendashboard.task.application.port.in.TeamHomeQuery;
import dev.opendashboard.task.domain.TeamHomeSnapshot.ActivityKind;
import dev.opendashboard.task.domain.TeamHomeSnapshot.Board;
import dev.opendashboard.task.domain.TeamHomeSnapshot.MyTask;
import dev.opendashboard.task.domain.TeamHomeSnapshot.MyTasks;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class TeamHomeDtos {

    private TeamHomeDtos() {
    }

    @Schema(name = "TeamHome", requiredProperties = {"myTasks", "unassignedTasks", "boards", "activity"})
    record TeamHomeResponse(MyTasksResponse myTasks, MyTasksResponse unassignedTasks,
                            List<HomeBoardResponse> boards, List<HomeActivityResponse> activity) {

        static TeamHomeResponse from(TeamHomeQuery.Home home) {
            return new TeamHomeResponse(MyTasksResponse.from(home.myTasks()), MyTasksResponse.from(home.unassignedTasks()),
                    home.boards().stream().map(HomeBoardResponse::from).toList(),
                    home.activity().stream().map(HomeActivityResponse::from).toList());
        }
    }

    @Schema(name = "MyTasks", requiredProperties = {"count", "tasks"})
    record MyTasksResponse(long count, List<MyTaskResponse> tasks) {

        static MyTasksResponse from(MyTasks myTasks) {
            return new MyTasksResponse(myTasks.count(), myTasks.tasks().stream().map(MyTaskResponse::from).toList());
        }
    }

    @Schema(name = "MyTask", requiredProperties = {"taskId", "taskNumber", "taskTitle", "parentNumber", "boardId",
            "boardName", "statusId", "statusName", "started", "priority", "dueDate", "finishStatusId"})
    record MyTaskResponse(UUID taskId, long taskNumber, String taskTitle, @Schema(nullable = true) Long parentNumber,
                          UUID boardId, String boardName, UUID statusId, String statusName, boolean started,
                          TaskPriority priority, @Schema(nullable = true) LocalDate dueDate,
                          @Schema(nullable = true) UUID finishStatusId) {

        static MyTaskResponse from(MyTask task) {
            return new MyTaskResponse(task.taskId(), task.taskNumber(), task.taskTitle(), task.parentNumber(), task.boardId(),
                    task.boardName(), task.statusId(), task.statusName(), task.started(), task.priority(),
                    task.dueDate(), task.finishStatusId());
        }
    }

    @Schema(name = "HomeBoard", requiredProperties = {"boardId", "name", "notStarted", "inProgress", "finished", "lastActivityAt"})
    record HomeBoardResponse(UUID boardId, String name, long notStarted, long inProgress, long finished, Instant lastActivityAt) {

        static HomeBoardResponse from(Board board) {
            return new HomeBoardResponse(board.boardId(), board.name(), board.notStarted(), board.inProgress(), board.finished(),
                    board.lastActivityAt());
        }
    }

    @Schema(name = "HomeActivity", requiredProperties = {"id", "kind", "actor", "at", "taskId", "taskNumber", "taskTitle",
            "boardId", "boardName", "field", "oldValue", "newValue"})
    record HomeActivityResponse(UUID id, ActivityKind kind, TaskUserResponse actor, Instant at, UUID taskId, long taskNumber,
                                String taskTitle, UUID boardId, String boardName,
                                @Schema(nullable = true, allowableValues = {"created", "status", "assignee", "dueDate", "attachment"})
                                String field, Object oldValue, Object newValue) {

        static HomeActivityResponse from(TeamHomeQuery.Activity event) {
            return new HomeActivityResponse(event.id(), event.kind(), TaskUserResponse.from(event.actor()), event.at(),
                    event.taskId(), event.taskNumber(), event.taskTitle(), event.boardId(), event.boardName(),
                    event.field(), event.oldValue(), event.newValue());
        }
    }
}
