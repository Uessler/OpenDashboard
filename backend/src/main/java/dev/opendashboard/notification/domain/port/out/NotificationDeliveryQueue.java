package dev.opendashboard.notification.domain.port.out;

import dev.opendashboard.notification.domain.TaskNotification;

import java.time.Instant;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface NotificationDeliveryQueue {

    void enqueue(UUID eventId, Set<UUID> recipients, TaskNotification notification);

    Optional<Delivery> lockNextDue(Instant now);

    void finish(UUID deliveryId, State state, int attempts, Instant nextAttemptAt);

    void deleteCompletedBefore(Instant cutoff);

    enum State {
        PENDING, SENT, SKIPPED, FAILED
    }

    record Delivery(UUID id, UUID eventId, UUID recipientId, UUID teamId, TaskNotification notification, int attempts) {
    }
}
