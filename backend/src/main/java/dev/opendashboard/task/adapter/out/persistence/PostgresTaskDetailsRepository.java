package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.TaskAttachment;
import dev.opendashboard.task.domain.TaskComment;
import dev.opendashboard.task.domain.port.out.TaskDetailsRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class PostgresTaskDetailsRepository implements TaskDetailsRepository {

    private final JdbcClient database;
    private final JsonMapper json;

    @PersistenceContext
    private EntityManager entities;

    PostgresTaskDetailsRepository(JdbcClient database, JsonMapper json) {
        this.database = database;
        this.json = json;
    }

    @Override
    public List<TaskComment> listComments(UUID taskId) {
        return entities.createQuery("""
                FROM TaskCommentEntity WHERE taskId = :task ORDER BY createdAt, id
                """, TaskCommentEntity.class).setParameter("task", taskId).getResultList().stream()
                .map(TaskCommentEntity::toDomain).toList();
    }

    @Override
    public Optional<UUID> findCommentTaskId(UUID commentId) {
        return database.sql("SELECT task_id FROM comments WHERE id = :id")
                .param("id", commentId).query(UUID.class).optional();
    }

    @Override
    public Optional<TaskComment> findComment(UUID commentId) {
        return Optional.ofNullable(entities.find(TaskCommentEntity.class, commentId)).map(TaskCommentEntity::toDomain);
    }

    @Override
    public void addComment(TaskComment comment) {
        entities.persist(new TaskCommentEntity(comment));
    }

    @Override
    public TaskComment editComment(UUID commentId, String body, Instant editedAt) {
        var comment = entities.find(TaskCommentEntity.class, commentId);
        comment.edit(body, editedAt);
        entities.flush();
        return comment.toDomain();
    }

    @Override
    public void deleteComment(UUID commentId) {
        entities.remove(entities.find(TaskCommentEntity.class, commentId));
    }

    @Override
    public List<TaskAttachment> listAttachments(UUID taskId) {
        return database.sql("SELECT * FROM attachments WHERE task_id = :task ORDER BY created_at DESC, id DESC")
                .param("task", taskId).query((row, index) -> attachment(row)).list();
    }

    @Override
    public long countAttachments(UUID taskId) {
        return database.sql("SELECT count(*) FROM attachments WHERE task_id = :task")
                .param("task", taskId).query(Long.class).single();
    }

    @Override
    public Optional<TaskAttachment> findAttachment(UUID attachmentId) {
        return database.sql("SELECT * FROM attachments WHERE id = :id")
                .param("id", attachmentId).query((row, index) -> attachment(row)).optional();
    }

    @Override
    public void addAttachment(TaskAttachment attachment) {
        database.sql("""
                INSERT INTO attachments (id, task_id, uploader_id, file_name, size, content_type, storage_key, created_at)
                VALUES (:id, :task, :uploader, :fileName, :size, :type, :key, :createdAt)
                """)
                .param("id", attachment.id()).param("task", attachment.taskId())
                .param("uploader", attachment.uploaderId()).param("fileName", attachment.fileName())
                .param("size", attachment.size()).param("type", attachment.contentType())
                .param("key", attachment.storageKey()).param("createdAt", attachment.createdAt().atOffset(ZoneOffset.UTC)).update();
    }

    @Override
    public void deleteAttachment(UUID attachmentId) {
        database.sql("DELETE FROM attachments WHERE id = :id").param("id", attachmentId).update();
    }

    @Override
    public List<HistoryRow> listHistory(UUID taskId) {
        return database.sql("SELECT * FROM task_history WHERE task_id = :task ORDER BY at DESC, id DESC")
                .param("task", taskId).query((row, index) -> new HistoryRow(row.getObject("id", UUID.class),
                        row.getObject("actor_id", UUID.class), instant(row, "at"), row.getString("field"),
                        readValue(row.getString("old_value")), readValue(row.getString("new_value")))).list();
    }

    @Override
    public void addHistory(UUID taskId, HistoryRow entry) {
        database.sql("""
                INSERT INTO task_history (id, task_id, actor_id, field, old_value, new_value, at)
                VALUES (:id, :task, :actor, :field, CAST(:oldValue AS jsonb), CAST(:newValue AS jsonb), :at)
                """)
                .param("id", entry.id()).param("task", taskId).param("actor", entry.actorId())
                .param("field", entry.field()).param("at", entry.at().atOffset(ZoneOffset.UTC))
                .param("oldValue", writeValue(entry.oldValue())).param("newValue", writeValue(entry.newValue())).update();
    }

    private Object readValue(String value) {
        return value == null ? null : json.readTree(value);
    }

    private String writeValue(Object value) {
        return value == null ? null : json.writeValueAsString(value);
    }

    private static TaskAttachment attachment(ResultSet row) throws SQLException {
        return new TaskAttachment(row.getObject("id", UUID.class), row.getObject("task_id", UUID.class),
                row.getString("file_name"), row.getLong("size"), row.getString("content_type"),
                row.getObject("uploader_id", UUID.class), instant(row, "created_at"), row.getString("storage_key"));
    }

    private static Instant instant(ResultSet row, String field) throws SQLException {
        return row.getObject(field, OffsetDateTime.class).toInstant();
    }
}
