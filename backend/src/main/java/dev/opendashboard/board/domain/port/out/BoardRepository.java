package dev.opendashboard.board.domain.port.out;

import dev.opendashboard.board.Label;
import dev.opendashboard.board.domain.Board;
import dev.opendashboard.board.domain.BoardStatus;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface BoardRepository {

    void addBoard(Board board);

    Optional<Board> findBoard(UUID id);

    Optional<UUID> findTeamId(UUID boardId);

    Optional<Board> lockBoard(UUID id);

    Board updateBoard(Board board);

    void deleteBoard(UUID id);

    List<Summary> listBoards(UUID teamId);

    Map<UUID, String> listNames(UUID teamId);

    long nextTaskNumber(UUID boardId);

    void addStatus(BoardStatus status);

    Optional<UUID> findBoardIdByStatus(UUID statusId);

    Optional<BoardStatus> findStatus(UUID statusId);

    List<BoardStatus> listStatuses(UUID boardId);

    BoardStatus updateStatus(BoardStatus status);

    void updateStatusPositions(List<BoardStatus> statuses);

    boolean statusContainsTasks(UUID statusId);

    void deleteStatus(UUID statusId);

    Optional<UUID> findBoardIdByLabel(UUID labelId);

    Optional<Label> findLabel(UUID labelId);

    List<Label> listLabels(UUID boardId);

    boolean labelNameTaken(UUID boardId, UUID labelId, String name);

    void addLabel(UUID boardId, Label label);

    void updateLabel(Label label);

    void deleteLabel(UUID labelId);

    record Summary(UUID id, String name, long taskCount, Instant updatedAt) {
    }
}
