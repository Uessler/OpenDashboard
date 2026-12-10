package dev.opendashboard.board.application.port.in;

import dev.opendashboard.board.Label;
import dev.opendashboard.board.StatusCategory;
import dev.opendashboard.board.domain.Board;
import dev.opendashboard.board.domain.BoardStatus;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.FieldPatch;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface BoardUseCases {

    BoardView createBoard(UserId actor, UUID teamId, String name, String description);

    List<BoardSummary> listBoards(UserId actor, UUID teamId);

    BoardView getBoard(UserId actor, UUID boardId);

    BoardView updateBoard(UserId actor, UUID boardId, String name, FieldPatch<String> description, long version);

    void deleteBoard(UserId actor, UUID boardId);

    BoardStatus createStatus(UserId actor, UUID boardId, String name, StatusCategory category,
                             boolean countsAsDelivery);

    BoardStatus updateStatus(UserId actor, UUID statusId, String name, StatusCategory category,
                             Boolean countsAsDelivery, long version);

    List<BoardStatus> reorderStatuses(UserId actor, UUID boardId, List<UUID> statusIds);

    void deleteStatus(UserId actor, UUID statusId);

    List<Label> listLabels(UserId actor, UUID boardId);

    Label createLabel(UserId actor, UUID boardId, String name, String color);

    Label updateLabel(UserId actor, UUID labelId, String name, String color);

    void deleteLabel(UserId actor, UUID labelId);

    record BoardView(Board board, List<BoardStatus> statuses, List<Label> labels) {
    }

    record BoardSummary(UUID id, String name, long taskCount, Instant updatedAt) {
    }
}
