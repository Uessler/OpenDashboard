package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.Hook;
import dev.opendashboard.task.domain.port.out.HookRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Repository
class PostgresHookRepository implements HookRepository {

    private final JdbcClient database;

    @PersistenceContext
    private EntityManager entities;

    PostgresHookRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public Optional<UUID> findTaskId(UUID hookId) {
        return database.sql("SELECT task_id FROM task_hooks WHERE id = :id")
                .param("id", hookId).query(UUID.class).optional();
    }

    @Override
    public Optional<Hook> findHook(UUID hookId) {
        return Optional.ofNullable(entities.find(TaskHookEntity.class, hookId)).map(entity -> {
            var recipients = database.sql("SELECT user_id FROM task_hook_recipients WHERE hook_id = :id ORDER BY user_id")
                    .param("id", hookId).query(UUID.class).list();
            return entity.toDomain(recipients);
        });
    }

    @Override
    public List<Hook> findHooks(UUID taskId) {
        var rows = entities.createQuery("""
                FROM TaskHookEntity WHERE taskId = :task ORDER BY createdAt, id
                """, TaskHookEntity.class).setParameter("task", taskId).getResultList();
        if (rows.isEmpty()) {
            return List.of();
        }
        var recipients = database.sql("""
                SELECT hook_id, user_id FROM task_hook_recipients WHERE hook_id IN (:ids)
                ORDER BY user_id
                """).param("ids", rows.stream().map(TaskHookEntity::id).toList())
                .query((row, index) -> new RecipientRow(row.getObject("hook_id", UUID.class),
                        row.getObject("user_id", UUID.class))).list().stream()
                .collect(Collectors.groupingBy(RecipientRow::hookId,
                        Collectors.mapping(RecipientRow::userId, Collectors.toList())));
        return rows.stream().map(row -> row.toDomain(recipients.getOrDefault(row.id(), List.of()))).toList();
    }

    @Override
    public long countHooks(UUID taskId) {
        return database.sql("SELECT count(*) FROM task_hooks WHERE task_id = :task")
                .param("task", taskId).query(Long.class).single();
    }

    @Override
    public void addHook(Hook hook) {
        entities.persist(new TaskHookEntity(hook));
        entities.flush();
        insertRecipients(hook);
    }

    @Override
    public Hook updateHook(Hook hook, boolean replaceRecipients) {
        var entity = entities.find(TaskHookEntity.class, hook.id());
        entity.update(hook);
        entities.flush();
        if (replaceRecipients) {
            database.sql("DELETE FROM task_hook_recipients WHERE hook_id = :id").param("id", hook.id()).update();
            insertRecipients(hook);
        }
        return entity.toDomain(hook.recipientIds());
    }

    @Override
    public void deleteHook(UUID hookId) {
        entities.remove(entities.find(TaskHookEntity.class, hookId));
    }

    @Override
    public Set<UUID> matchingRecipients(UUID taskId, UUID enteredStatusId) {
        return Set.copyOf(database.sql("""
                SELECT DISTINCT recipient.user_id
                FROM task_hooks hook JOIN task_hook_recipients recipient ON recipient.hook_id = hook.id
                WHERE hook.task_id = :task AND hook.active AND hook.channel = 'EMAIL'
                  AND (hook.trigger = 'ANY_CHANGE' OR hook.target_status_id = :status)
                """).param("task", taskId).param("status", enteredStatusId).query(UUID.class).list());
    }

    private void insertRecipients(Hook hook) {
        database.sql("""
                INSERT INTO task_hook_recipients (hook_id, user_id)
                SELECT :id, profile.id FROM users profile WHERE profile.id IN (:recipients)
                """).param("id", hook.id()).param("recipients", hook.recipientIds()).update();
    }
    private record RecipientRow(UUID hookId, UUID userId) {
    }
}
