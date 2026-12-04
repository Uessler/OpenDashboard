package dev.opendashboard.notification.adapter.out.persistence;

import dev.opendashboard.notification.domain.TaskNotification;
import dev.opendashboard.notification.domain.port.out.NotificationDeliveryQueue;
import dev.opendashboard.shared.UuidV7;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.SqlArrayValue;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Repository
class PostgresNotificationDeliveryQueue implements NotificationDeliveryQueue {

    private final JdbcClient database;
    private final JsonMapper json;

    PostgresNotificationDeliveryQueue(JdbcClient database, JsonMapper json) {
        this.database = database;
        this.json = json;
    }

    @Override
    public void enqueue(UUID eventId, Set<UUID> recipients, TaskNotification notification) {
        var recipientIds = recipients.toArray(UUID[]::new);
        var ids = new UUID[recipientIds.length];
        Arrays.setAll(ids, ignored -> UuidV7.generate());
        database.sql("""
                INSERT INTO notification_deliveries
                    (id, event_id, recipient_id, team_id, payload, status, next_attempt_at)
                SELECT rows.id, :event, rows.recipient_id, :team, CAST(:payload AS jsonb), 'PENDING', CURRENT_TIMESTAMP
                FROM unnest(CAST(:ids AS UUID[]), CAST(:recipients AS UUID[])) AS rows(id, recipient_id)
                ORDER BY rows.recipient_id
                ON CONFLICT (event_id, recipient_id) DO NOTHING
                """).param("event", eventId).param("team", notification.snapshot().teamId())
                .param("payload", json.writeValueAsString(notification))
                .param("ids", new SqlArrayValue("uuid", (Object[]) ids))
                .param("recipients", new SqlArrayValue("uuid", (Object[]) recipientIds)).update();
    }

    @Override
    public Optional<Delivery> lockNextDue(Instant now) {
        return database.sql("""
                SELECT id, event_id, recipient_id, team_id, payload, attempts FROM notification_deliveries
                WHERE status = 'PENDING' AND next_attempt_at <= :now
                ORDER BY next_attempt_at, id
                LIMIT 1 FOR UPDATE SKIP LOCKED
                """).param("now", now.atOffset(ZoneOffset.UTC))
                .query((row, index) -> new Delivery(row.getObject("id", UUID.class),
                        row.getObject("event_id", UUID.class), row.getObject("recipient_id", UUID.class),
                        row.getObject("team_id", UUID.class),
                        json.readValue(row.getString("payload"), TaskNotification.class), row.getInt("attempts"))).optional();
    }

    @Override
    public void finish(UUID deliveryId, State state, int attempts, Instant nextAttemptAt) {
        database.sql("""
                UPDATE notification_deliveries SET status = :status, attempts = :attempts, next_attempt_at = :next
                WHERE id = :id
                """).param("status", state.name()).param("attempts", attempts)
                .param("next", nextAttemptAt.atOffset(ZoneOffset.UTC)).param("id", deliveryId).update();
    }

    @Override
    public void deleteCompletedBefore(Instant cutoff) {
        database.sql("""
                DELETE FROM notification_deliveries
                WHERE status IN ('SENT', 'SKIPPED', 'FAILED') AND next_attempt_at < :cutoff
                """).param("cutoff", cutoff.atOffset(ZoneOffset.UTC)).update();
    }
}
