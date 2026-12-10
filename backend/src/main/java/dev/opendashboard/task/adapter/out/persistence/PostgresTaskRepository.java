package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.TaskDetails;
import dev.opendashboard.task.domain.TaskDetails.Counts;
import dev.opendashboard.task.domain.TaskDetails.Parent;
import dev.opendashboard.task.domain.TaskFilter;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class PostgresTaskRepository implements TaskRepository {

    private static final String DETAIL_FIELDS = """
            parent.number AS parent_number, parent.title AS parent_title,
            children.total AS subtask_count, children.done AS subtask_done_count,
            (SELECT count(*) FROM comments WHERE task_id = task.id) AS comment_count,
            (SELECT count(*) FROM attachments WHERE task_id = task.id) AS attachment_count
            """;

    private static final String DETAIL_JOINS = """
            LEFT JOIN tasks parent ON parent.id = task.parent_id
            CROSS JOIN LATERAL (
                SELECT count(*) AS total, count(*) FILTER (WHERE child_status.category = 'DONE') AS done
                FROM tasks child JOIN board_statuses child_status ON child_status.id = child.status_id
                WHERE child.parent_id = task.id
            ) children
            """;

    private static final String TASK_ROWS = """
            SELECT task.*, ARRAY(
                SELECT assignment.label_id FROM task_labels assignment
                WHERE assignment.task_id = task.id ORDER BY assignment.label_id
            ) AS label_ids,
            """ + DETAIL_FIELDS + " FROM tasks task " + DETAIL_JOINS;

    private final JdbcClient database;

    @PersistenceContext
    private EntityManager entities;

    PostgresTaskRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public Optional<UUID> findBoardId(UUID taskId) {
        return entities.createQuery("select boardId from TaskEntity where id = :id", UUID.class)
                .setParameter("id", taskId).getResultList().stream().findFirst();
    }

    @Override
    public Optional<UUID> findParentId(UUID taskId) {
        return database.sql("SELECT parent_id FROM tasks WHERE id = :id AND parent_id IS NOT NULL")
                .param("id", taskId).query(UUID.class).optional();
    }

    @Override
    public Optional<UUID> findCreatorId(UUID taskId) {
        return database.sql("SELECT creator_id FROM tasks WHERE id = :id")
                .param("id", taskId).query(UUID.class).optional();
    }

    @Override
    public Optional<TaskIdentity> findIdentity(UUID taskId) {
        return database.sql("SELECT number, title FROM tasks WHERE id = :id")
                .param("id", taskId).query((row, index) -> identity(row)).optional();
    }

    @Override
    public Optional<Task> findTask(UUID taskId) {
        return Optional.ofNullable(entities.find(TaskEntity.class, taskId)).map(task -> task.toDomain(labelIds(taskId)));
    }

    @Override
    public List<TaskRelation> findTaskRelations(UUID boardId) {
        return database.sql("SELECT id, parent_id FROM tasks WHERE board_id = :board ORDER BY number")
                .param("board", boardId).query((row, index) -> new TaskRelation(row.getObject("id", UUID.class),
                        row.getObject("parent_id", UUID.class))).list();
    }

    @Override
    public List<UUID> findChildIds(UUID taskId) {
        return database.sql("SELECT id FROM tasks WHERE parent_id = :parent ORDER BY number")
                .param("parent", taskId).query(UUID.class).list();
    }

    @Override
    public List<TaskRow> findSubtasks(UUID taskId) {
        return database.sql(TASK_ROWS + " WHERE task.parent_id = :parent ORDER BY task.number")
                .param("parent", taskId).query((row, index) -> taskRow(row)).list();
    }

    @Override
    public TaskDetails getDetails(UUID taskId) {
        return database.sql("SELECT task.parent_id, spent.own_minutes + spent.subtask_minutes AS time_spent_minutes, "
                        + DETAIL_FIELDS + " FROM tasks task " + DETAIL_JOINS
                        + " CROSS JOIN (" + PostgresTimeEntryRepository.TASK_TOTALS + ") spent WHERE task.id = :task")
                .param("task", taskId).query((row, index) -> details(row, row.getLong("time_spent_minutes"))).single();
    }

    @Override
    public List<TaskRow> findTasks(UUID boardId, TaskFilter filter) {
        var sql = new StringBuilder(TASK_ROWS + """
                JOIN board_statuses status ON status.id = task.status_id
                WHERE task.board_id = :board
                """);
        var parameters = new LinkedHashMap<String, Object>();
        parameters.put("board", boardId);
        if (!filter.statuses().isEmpty()) {
            sql.append(" AND task.status_id IN (:statuses)");
            parameters.put("statuses", filter.statuses());
        }
        if (filter.assignee() != null) {
            sql.append(" AND task.assignee_id = :assignee");
            parameters.put("assignee", filter.assignee());
        } else if (filter.unassigned()) {
            sql.append(" AND task.assignee_id IS NULL");
        }
        if (!filter.priorities().isEmpty()) {
            sql.append(" AND task.priority IN (:priorities)");
            parameters.put("priorities", filter.priorities().stream().map(TaskPriority::name).toList());
        }
        if (!filter.labels().isEmpty()) {
            sql.append("""
                     AND EXISTS (
                         SELECT 1 FROM task_labels assignment WHERE assignment.task_id = task.id
                             AND assignment.label_id IN (:labels)
                     )
                    """);
            parameters.put("labels", filter.labels());
        }
        if (filter.dueBy() != null) {
            sql.append(" AND task.due_date <= :dueBy");
            parameters.put("dueBy", filter.dueBy());
        }
        if (filter.query() != null && !filter.query().isBlank()) {
            sql.append("""
                     AND (lower(task.title) LIKE lower(:pattern) ESCAPE '!'
                          OR lower(coalesce(task.description, '')) LIKE lower(:pattern) ESCAPE '!')
                    """);
            String literal = filter.query().strip().replace("!", "!!").replace("%", "!%").replace("_", "!_");
            parameters.put("pattern", "%" + literal + "%");
        }
        sql.append(" ORDER BY status.position, task.position");
        return database.sql(sql.toString()).params(parameters).query((row, index) -> taskRow(row)).list();
    }

    @Override
    public Optional<String> lastPosition(UUID statusId) {
        return database.sql("SELECT position FROM tasks WHERE status_id = :status ORDER BY position DESC LIMIT 1")
                .param("status", statusId).query(String.class).optional();
    }

    @Override
    public List<PositionedTask> column(UUID statusId) {
        return database.sql("SELECT id, position FROM tasks WHERE status_id = :status ORDER BY position")
                .param("status", statusId).query((row, index) -> new PositionedTask(
                        row.getObject("id", UUID.class), row.getString("position"))).list();
    }

    @Override
    public void addTask(Task task) {
        entities.persist(new TaskEntity(task));
        entities.flush();
        insertLabels(task);
    }

    @Override
    public Task updateTask(Task task, boolean replaceLabels) {
        var entity = entities.find(TaskEntity.class, task.id());
        entity.update(task);
        entities.flush();
        if (replaceLabels) {
            database.sql("DELETE FROM task_labels WHERE task_id = :id").param("id", task.id()).update();
            insertLabels(task);
        }
        return entity.toDomain(task.labelIds());
    }

    @Override
    public void updatePositions(List<PositionedTask> positions) {
        for (var placement : positions) {
            entities.find(TaskEntity.class, placement.id()).moveToPosition(placement.position());
        }
    }

    @Override
    public void deleteTask(UUID taskId) {
        entities.remove(entities.find(TaskEntity.class, taskId));
    }

    @Override
    public List<LabelRemoval> versionTasksLosingLabel(UUID boardId, UUID labelId) {
        return database.sql("""
                UPDATE tasks AS task SET version = version + 1,
                    updated_at = greatest(updated_at + INTERVAL '1 microsecond', CURRENT_TIMESTAMP)
                WHERE task.board_id = :board AND EXISTS (
                    SELECT 1 FROM task_labels WHERE task_id = task.id AND label_id = :label
                )
                RETURNING task.id, task.parent_id, task.version, task.number, task.title, task.updated_at, ARRAY(
                    SELECT label_id FROM task_labels WHERE task_id = task.id ORDER BY label_id
                ) AS label_ids
                """).param("board", boardId).param("label", labelId).query((row, index) -> new LabelRemoval(
                        row.getObject("id", UUID.class), row.getObject("parent_id", UUID.class),
                        row.getLong("version"), identity(row),
                        row.getObject("updated_at", OffsetDateTime.class).toInstant(),
                        readLabelIds(row)))
                .list();
    }

    private static TaskIdentity identity(ResultSet row) throws SQLException {
        return new TaskIdentity(row.getLong("number"), row.getString("title"));
    }

    private void insertLabels(Task task) {
        for (UUID labelId : task.labelIds()) {
            database.sql("INSERT INTO task_labels (board_id, task_id, label_id) VALUES (:board, :task, :label)")
                    .param("board", task.boardId()).param("task", task.id()).param("label", labelId).update();
        }
    }

    private List<UUID> labelIds(UUID taskId) {
        return database.sql("SELECT label_id FROM task_labels WHERE task_id = :task ORDER BY label_id")
                .param("task", taskId).query(UUID.class).list();
    }

    private static TaskRow taskRow(ResultSet row) throws SQLException {
        var task = new Task(row.getObject("id", UUID.class), row.getObject("board_id", UUID.class),
                row.getObject("parent_id", UUID.class), row.getLong("number"), row.getObject("status_id", UUID.class), row.getString("title"),
                row.getString("description"), TaskPriority.valueOf(row.getString("priority")),
                row.getObject("assignee_id", UUID.class), row.getObject("creator_id", UUID.class),
                row.getObject("due_date", LocalDate.class), row.getString("position"),
                row.getObject("created_at", OffsetDateTime.class).toInstant(),
                row.getObject("updated_at", OffsetDateTime.class).toInstant(), row.getLong("version"), readLabelIds(row));
        return new TaskRow(task, details(row, 0));
    }

    private static TaskDetails details(ResultSet row, long timeSpentMinutes) throws SQLException {
        var parentId = row.getObject("parent_id", UUID.class);
        var parent = parentId == null ? null : new Parent(parentId, row.getLong("parent_number"),
                row.getString("parent_title"));
        return new TaskDetails(parent, new Counts(row.getLong("subtask_count"), row.getLong("subtask_done_count"),
                row.getLong("comment_count"), row.getLong("attachment_count")), timeSpentMinutes);
    }

    private static List<UUID> readLabelIds(ResultSet row) throws SQLException {
        var labels = row.getArray("label_ids");
        try {
            return Arrays.stream((UUID[]) labels.getArray()).toList();
        } finally {
            labels.free();
        }
    }
}
