package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.TimeEntry;
import dev.opendashboard.task.domain.port.out.TimeEntryRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class PostgresTimeEntryRepository implements TimeEntryRepository {

    static final String TASK_TOTALS = """
            SELECT COALESCE(sum(entry.minutes) FILTER (WHERE entry.task_id = :task), 0) AS own_minutes,
                   COALESCE(sum(entry.minutes) FILTER (WHERE entry.task_id <> :task), 0) AS subtask_minutes
            FROM (
                SELECT CAST(:task AS uuid) AS id
                UNION ALL
                SELECT id FROM tasks WHERE parent_id = :task
            ) related JOIN time_entries entry ON entry.task_id = related.id
            """;

    private final JdbcClient database;

    @PersistenceContext
    private EntityManager entities;

    PostgresTimeEntryRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public Optional<UUID> findTaskId(UUID entryId) {
        return database.sql("SELECT task_id FROM time_entries WHERE id = :id")
                .param("id", entryId).query(UUID.class).optional();
    }

    @Override
    public Optional<TimeEntry> findEntry(UUID entryId) {
        return Optional.ofNullable(entities.find(TimeEntryEntity.class, entryId)).map(TimeEntryEntity::toDomain);
    }

    @Override
    public List<TimeEntry> listEntries(UUID taskId) {
        return entities.createQuery("""
                FROM TimeEntryEntity WHERE taskId = :task ORDER BY workedOn DESC, createdAt DESC, id DESC
                """, TimeEntryEntity.class).setParameter("task", taskId).getResultList().stream()
                .map(TimeEntryEntity::toDomain).toList();
    }

    @Override
    public long countEntries(UUID taskId) {
        return database.sql("SELECT count(*) FROM time_entries WHERE task_id = :task")
                .param("task", taskId).query(Long.class).single();
    }

    @Override
    public Totals taskTotals(UUID taskId) {
        return database.sql(TASK_TOTALS).param("task", taskId)
                .query((row, index) -> new Totals(row.getLong("own_minutes"), row.getLong("subtask_minutes"))).single();
    }

    @Override
    public void addEntry(TimeEntry entry) {
        entities.persist(new TimeEntryEntity(entry));
    }

    @Override
    public TimeEntry updateEntry(UUID id, int minutes, LocalDate workedOn, String note, Instant updatedAt) {
        var entry = entities.find(TimeEntryEntity.class, id);
        entry.edit(minutes, workedOn, note, updatedAt);
        entities.flush();
        return entry.toDomain();
    }

    @Override
    public void deleteEntry(UUID entryId) {
        entities.remove(entities.find(TimeEntryEntity.class, entryId));
    }
}
