package dev.opendashboard.board.application;

import dev.opendashboard.board.BoardAccess;
import dev.opendashboard.board.BoardDeleted;
import dev.opendashboard.board.BoardTaskChanges;
import dev.opendashboard.board.BoardUpdated;
import dev.opendashboard.board.Label;
import dev.opendashboard.board.StatusCategory;
import dev.opendashboard.board.application.port.in.BoardUseCases;
import dev.opendashboard.board.domain.Board;
import dev.opendashboard.board.domain.BoardStatus;
import dev.opendashboard.board.domain.port.out.BoardRepository;
import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.shared.FractionalIndex;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.MessageSource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
class BoardService implements BoardUseCases, BoardAccess {

    private static final List<StatusCategory> DEFAULT_CATEGORIES =
            List.of(StatusCategory.TODO, StatusCategory.IN_PROGRESS, StatusCategory.DONE);

    private final BoardRepository boards;
    private final TeamAccessPolicy teams;
    private final UserDirectory users;
    private final MessageSource messages;
    private final BoardTaskChanges taskChanges;
    private final ApplicationEventPublisher events;

    BoardService(BoardRepository boards, TeamAccessPolicy teams, UserDirectory users, MessageSource messages,
            BoardTaskChanges taskChanges, ApplicationEventPublisher events) {
        this.boards = boards;
        this.teams = teams;
        this.users = users;
        this.messages = messages;
        this.taskChanges = taskChanges;
        this.events = events;
    }

    @Override
    @Transactional
    public BoardView createBoard(UserId actor, UUID teamId, String name, String description) {
        teams.requireMember(teamId, actor);
        var creator = users.findProfile(actor.value()).orElseThrow(BoardService::notFound);
        Locale locale = Locale.forLanguageTag(creator.locale());
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        var board = new Board(UuidV7.generate(), teamId, name.strip(), description, 0, now, now);
        boards.addBoard(board);
        var positions = FractionalIndex.evenlySpaced(DEFAULT_CATEGORIES.size());
        var statuses = new ArrayList<BoardStatus>();
        for (int i = 0; i < DEFAULT_CATEGORIES.size(); i++) {
            var category = DEFAULT_CATEGORIES.get(i);
            String statusName = messages.getMessage("board.default-status." + category.name(), null, locale);
            var status = new BoardStatus(UuidV7.generate(), board.id(), statusName, category, true, positions.get(i), 0);
            boards.addStatus(status);
            statuses.add(status);
        }
        return new BoardView(board, List.copyOf(statuses), List.of());
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<BoardSummary> listBoards(UserId actor, UUID teamId) {
        teams.requireMember(teamId, actor);
        return boards.listBoards(teamId).stream()
                .map(summary -> new BoardSummary(summary.id(), summary.name(), summary.taskCount(), summary.updatedAt()))
                .toList();
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public BoardView getBoard(UserId actor, UUID boardId) {
        requireBoard(actor, boardId);
        return view(board(boardId));
    }

    @Override
    @Transactional
    public BoardView updateBoard(UserId actor, UUID boardId, String name, FieldPatch<String> description, long version) {
        lockBoard(actor, boardId);
        var existing = board(boardId);
        checkVersion(version, existing.version());
        String updatedName = name == null ? existing.name() : name.strip();
        String updatedDescription = description.resolve(existing.description());
        if (updatedName.equals(existing.name()) && Objects.equals(updatedDescription, existing.description())) {
            return view(existing);
        }
        var updated = new Board(existing.id(), existing.teamId(), updatedName, updatedDescription,
                existing.version(), existing.createdAt(), Instant.now().truncatedTo(ChronoUnit.MICROS));
        var saved = boards.updateBoard(updated);
        boardUpdated(actor, boardId, saved.teamId());
        return view(saved);
    }

    @Override
    @Transactional
    public void deleteBoard(UserId actor, UUID boardId) {
        var scope = lockBoard(actor, boardId);
        if (!scope.role().canManageTeam()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "auth.forbidden", "Access denied.");
        }
        // Queue the terminal notice before the task deletion notices from the same transaction.
        events.publishEvent(new BoardDeleted(boardId, scope.teamId(), actor.value(), Instant.now()));
        taskChanges.removingBoard(actor, boardId);
        boards.deleteBoard(boardId);
    }

    @Override
    @Transactional
    public BoardStatus createStatus(UserId actor, UUID boardId, String name, StatusCategory category,
                                    boolean countsAsDelivery) {
        var scope = lockBoard(actor, boardId);
        var existing = boards.listStatuses(boardId);
        String position = FractionalIndex.between(existing.isEmpty() ? null : existing.getLast().position(), null);
        if (position.length() > FractionalIndex.MAX_LENGTH) {
            var positions = FractionalIndex.evenlySpaced(existing.size() + 1);
            boards.updateStatusPositions(withPositions(existing, positions));
            position = positions.getLast();
        }
        var status = new BoardStatus(UuidV7.generate(), boardId, name.strip(), category, countsAsDelivery, position, 0);
        boards.addStatus(status);
        boardUpdated(actor, boardId, scope.teamId());
        return status;
    }

    @Override
    @Transactional
    public BoardStatus updateStatus(UserId actor, UUID statusId, String name, StatusCategory category,
                                    Boolean countsAsDelivery, long version) {
        var boardId = boards.findBoardIdByStatus(statusId).orElseThrow(BoardService::notFound);
        var scope = lockBoard(actor, boardId);
        var existing = boards.findStatus(statusId).orElseThrow(BoardService::notFound);
        checkVersion(version, existing.version());
        var updated = new BoardStatus(statusId, boardId, name == null ? existing.name() : name.strip(),
                category == null ? existing.category() : category,
                countsAsDelivery == null ? existing.countsAsDelivery() : countsAsDelivery,
                existing.position(), existing.version());
        if (updated.equals(existing)) {
            return existing;
        }
        var saved = boards.updateStatus(updated);
        boardUpdated(actor, boardId, scope.teamId());
        return saved;
    }

    @Override
    @Transactional
    public List<BoardStatus> reorderStatuses(UserId actor, UUID boardId, List<UUID> statusIds) {
        var scope = lockBoard(actor, boardId);
        var current = boards.listStatuses(boardId);
        Map<UUID, BoardStatus> byId = current.stream()
                .collect(Collectors.toMap(BoardStatus::id, Function.identity()));
        if (statusIds.size() != current.size()
                || statusIds.stream().distinct().count() != current.size()
                || !byId.keySet().containsAll(statusIds)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "status.order_mismatch",
                    "Include every status on the board exactly once.");
        }

        var desired = statusIds.stream().map(byId::get).toList();
        if (desired.equals(current)) {
            return current;
        }
        boards.updateStatusPositions(withPositions(desired, FractionalIndex.evenlySpaced(desired.size())));
        boardUpdated(actor, boardId, scope.teamId());
        return boards.listStatuses(boardId);
    }

    @Override
    @Transactional
    public void deleteStatus(UserId actor, UUID statusId) {
        var boardId = boards.findBoardIdByStatus(statusId).orElseThrow(BoardService::notFound);
        var scope = lockBoard(actor, boardId);
        boards.findStatus(statusId).orElseThrow(BoardService::notFound);
        if (boards.statusContainsTasks(statusId)) {
            throw new ApiException(HttpStatus.CONFLICT, "status.not_empty", "Move the tasks before deleting this status.");
        }
        if (boards.listStatuses(boardId).size() == 1) {
            throw new ApiException(HttpStatus.CONFLICT, "board.last_status", "A board must have a status.");
        }
        boards.deleteStatus(statusId);
        boardUpdated(actor, boardId, scope.teamId());
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Label> listLabels(UserId actor, UUID boardId) {
        requireBoard(actor, boardId);
        return boards.listLabels(boardId);
    }

    @Override
    @Transactional
    public Label createLabel(UserId actor, UUID boardId, String name, String color) {
        var scope = lockBoard(actor, boardId);
        var label = new Label(UuidV7.generate(), name.strip(), color);
        requireUniqueName(boardId, label);
        boards.addLabel(boardId, label);
        boardUpdated(actor, boardId, scope.teamId());
        return label;
    }

    @Override
    @Transactional
    public Label updateLabel(UserId actor, UUID labelId, String name, String color) {
        var boardId = boards.findBoardIdByLabel(labelId).orElseThrow(BoardService::notFound);
        var scope = lockBoard(actor, boardId);
        var existing = boards.findLabel(labelId).orElseThrow(BoardService::notFound);
        var label = new Label(labelId, name == null ? existing.name() : name.strip(),
                color == null ? existing.color() : color);
        requireUniqueName(boardId, label);
        boards.updateLabel(label);
        if (!label.equals(existing)) {
            boardUpdated(actor, boardId, scope.teamId());
        }
        return label;
    }

    @Override
    @Transactional
    public void deleteLabel(UserId actor, UUID labelId) {
        var boardId = boards.findBoardIdByLabel(labelId).orElseThrow(BoardService::notFound);
        var scope = lockBoard(actor, boardId);
        boards.findLabel(labelId).orElseThrow(BoardService::notFound);
        taskChanges.removingLabel(actor, boardId, scope, labelId, boards.listLabels(boardId));
        boards.deleteLabel(labelId);
        boardUpdated(actor, boardId, scope.teamId());
    }

    @Override
    public Scope requireBoard(UserId actor, UUID boardId) {
        var board = board(boardId);
        return new Scope(board.teamId(), teams.requireMember(board.teamId(), actor), board.name());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Scope lockBoard(UserId actor, UUID boardId) {
        UUID teamId = boards.findTeamId(boardId).orElseThrow(BoardService::notFound);
        teams.requireMember(teamId, actor);
        var board = boards.lockBoard(boardId).orElseThrow(BoardService::notFound);
        // Membership may have changed while this request waited for the board row.
        return new Scope(teamId, teams.requireMember(teamId, actor), board.name());
    }

    @Override
    public Map<UUID, String> boardNames(UUID teamId) {
        return boards.listNames(teamId);
    }

    @Override
    public List<UUID> orderedStatusIds(UUID boardId) {
        return boards.listStatuses(boardId).stream().map(BoardStatus::id).toList();
    }

    @Override
    public String statusName(UUID statusId) {
        return boards.findStatus(statusId).orElseThrow(BoardService::notFound).name();
    }

    @Override
    public List<Label> labels(UUID boardId) {
        return boards.listLabels(boardId);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public long nextTaskNumber(UUID boardId) {
        return boards.nextTaskNumber(boardId);
    }

    private void boardUpdated(UserId actor, UUID boardId, UUID teamId) {
        events.publishEvent(new BoardUpdated(boardId, teamId, actor.value(), Instant.now()));
    }

    private Board board(UUID boardId) {
        return boards.findBoard(boardId).orElseThrow(BoardService::notFound);
    }

    private BoardView view(Board board) {
        return new BoardView(board, boards.listStatuses(board.id()), boards.listLabels(board.id()));
    }

    private void requireUniqueName(UUID boardId, Label label) {
        if (boards.labelNameTaken(boardId, label.id(), label.name())) {
            throw new ApiException(HttpStatus.CONFLICT, "label.duplicate_name", "A label already uses this name.");
        }
    }

    private static void checkVersion(long expected, long actual) {
        if (expected != actual) {
            throw new ApiException(HttpStatus.CONFLICT, "resource.version_conflict", "The resource has changed.");
        }
    }

    private static List<BoardStatus> withPositions(List<BoardStatus> statuses, List<String> positions) {
        var updated = new ArrayList<BoardStatus>(statuses.size());
        for (int i = 0; i < statuses.size(); i++) {
            updated.add(statuses.get(i).at(positions.get(i)));
        }
        return updated;
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "resource.not_found", "Resource not found.");
    }
}
