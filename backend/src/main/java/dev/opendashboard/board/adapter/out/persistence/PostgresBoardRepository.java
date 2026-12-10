package dev.opendashboard.board.adapter.out.persistence;

import dev.opendashboard.board.Label;
import dev.opendashboard.board.domain.Board;
import dev.opendashboard.board.domain.BoardStatus;
import dev.opendashboard.board.domain.port.out.BoardRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@Repository
class PostgresBoardRepository implements BoardRepository {

    private final JdbcClient database;

    @PersistenceContext
    private EntityManager entities;

    PostgresBoardRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public void addBoard(Board board) {
        entities.persist(new BoardEntity(board));
    }

    @Override
    public Optional<Board> findBoard(UUID id) {
        return Optional.ofNullable(entities.find(BoardEntity.class, id)).map(BoardEntity::toDomain);
    }

    @Override
    public Optional<UUID> findTeamId(UUID boardId) {
        return entities.createQuery("select teamId from BoardEntity where id = :id", UUID.class)
                .setParameter("id", boardId).getResultList().stream().findFirst();
    }

    @Override
    public Optional<Board> lockBoard(UUID id) {
        return Optional.ofNullable(entities.find(BoardEntity.class, id, LockModeType.PESSIMISTIC_WRITE))
                .map(BoardEntity::toDomain);
    }

    @Override
    public Board updateBoard(Board board) {
        var entity = entities.find(BoardEntity.class, board.id());
        entity.update(board);
        entities.flush();
        return entity.toDomain();
    }

    @Override
    public void deleteBoard(UUID id) {
        entities.remove(entities.find(BoardEntity.class, id));
    }

    @Override
    public List<Summary> listBoards(UUID teamId) {
        return database.sql("""
                SELECT board.id, board.name, board.updated_at, count(task.id) AS task_count
                FROM boards board LEFT JOIN tasks task ON task.board_id = board.id
                WHERE board.team_id = :team
                GROUP BY board.id
                ORDER BY board.created_at, board.id
                """).param("team", teamId).query((row, number) -> new Summary(
                        row.getObject("id", UUID.class), row.getString("name"), row.getLong("task_count"),
                        row.getObject("updated_at", OffsetDateTime.class).toInstant()))
                .list();
    }

    @Override
    public Map<UUID, String> listNames(UUID teamId) {
        return database.sql("SELECT id, name FROM boards WHERE team_id = :team")
                .param("team", teamId)
                .query((row, index) -> Map.entry(row.getObject("id", UUID.class), row.getString("name")))
                .stream().collect(Collectors.toUnmodifiableMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    @Override
    public long nextTaskNumber(UUID boardId) {
        return database.sql("""
                UPDATE boards SET last_task_number = last_task_number + 1
                WHERE id = :board RETURNING last_task_number
                """).param("board", boardId).query(Long.class).single();
    }

    @Override
    public void addStatus(BoardStatus status) {
        entities.persist(new BoardStatusEntity(status));
    }

    @Override
    public Optional<UUID> findBoardIdByStatus(UUID statusId) {
        return entities.createQuery("select boardId from BoardStatusEntity where id = :id", UUID.class)
                .setParameter("id", statusId).getResultList().stream().findFirst();
    }

    @Override
    public Optional<BoardStatus> findStatus(UUID statusId) {
        return Optional.ofNullable(entities.find(BoardStatusEntity.class, statusId)).map(BoardStatusEntity::toDomain);
    }

    @Override
    public List<BoardStatus> listStatuses(UUID boardId) {
        return entities.createQuery("from BoardStatusEntity where boardId = :board order by position", BoardStatusEntity.class)
                .setParameter("board", boardId).getResultList().stream().map(BoardStatusEntity::toDomain).toList();
    }

    @Override
    public BoardStatus updateStatus(BoardStatus status) {
        var entity = entities.find(BoardStatusEntity.class, status.id());
        entity.update(status);
        entities.flush();
        return entity.toDomain();
    }

    @Override
    public void updateStatusPositions(List<BoardStatus> statuses) {
        for (var status : statuses) {
            entities.find(BoardStatusEntity.class, status.id()).update(status);
        }
        entities.flush();
    }

    @Override
    public boolean statusContainsTasks(UUID statusId) {
        return database.sql("SELECT EXISTS (SELECT 1 FROM tasks WHERE status_id = :status)")
                .param("status", statusId).query(Boolean.class).single();
    }

    @Override
    public void deleteStatus(UUID statusId) {
        entities.remove(entities.find(BoardStatusEntity.class, statusId));
    }

    @Override
    public Optional<UUID> findBoardIdByLabel(UUID labelId) {
        return entities.createQuery("select boardId from BoardLabelEntity where id = :id", UUID.class)
                .setParameter("id", labelId).getResultList().stream().findFirst();
    }

    @Override
    public Optional<Label> findLabel(UUID labelId) {
        return Optional.ofNullable(entities.find(BoardLabelEntity.class, labelId)).map(BoardLabelEntity::toDomain);
    }

    @Override
    public List<Label> listLabels(UUID boardId) {
        return entities.createQuery("from BoardLabelEntity where boardId = :board order by lower(name), id",
                        BoardLabelEntity.class)
                .setParameter("board", boardId).getResultList().stream().map(BoardLabelEntity::toDomain).toList();
    }

    @Override
    public boolean labelNameTaken(UUID boardId, UUID labelId, String name) {
        return entities.createQuery("""
                select count(label) from BoardLabelEntity label where label.boardId = :board
                    and label.id <> :id and lower(label.name) = lower(:name)
                """, Long.class).setParameter("board", boardId).setParameter("id", labelId)
                .setParameter("name", name).getSingleResult() > 0;
    }

    @Override
    public void addLabel(UUID boardId, Label label) {
        entities.persist(new BoardLabelEntity(boardId, label));
    }

    @Override
    public void updateLabel(Label label) {
        entities.find(BoardLabelEntity.class, label.id()).update(label);
    }

    @Override
    public void deleteLabel(UUID labelId) {
        entities.remove(entities.find(BoardLabelEntity.class, labelId));
    }
}
