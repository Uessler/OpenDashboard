package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardAccess;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
class TaskAccess {

    private final TaskRepository tasks;
    private final BoardAccess boards;

    TaskAccess(TaskRepository tasks, BoardAccess boards) {
        this.tasks = tasks;
        this.boards = boards;
    }

    UUID requireTask(UserId actor, UUID taskId) {
        UUID boardId = boardId(taskId);
        boards.requireBoard(actor, boardId);
        return boardId;
    }

    UUID boardId(UUID taskId) {
        return tasks.findBoardId(taskId).orElseThrow(TaskAccess::notFound);
    }

    LockedTask lockTask(UserId actor, UUID taskId) {
        UUID boardId = boardId(taskId);
        var scope = boards.lockBoard(actor, boardId);
        // A task can be deleted while this request waits for the board row lock.
        boardId(taskId);
        return new LockedTask(boardId, scope);
    }

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "resource.not_found", "Resource not found.");
    }

    static ApiException forbidden() {
        return new ApiException(HttpStatus.FORBIDDEN, "auth.forbidden", "Access denied.");
    }

    record LockedTask(UUID boardId, BoardAccess.Scope scope) {
    }
}
