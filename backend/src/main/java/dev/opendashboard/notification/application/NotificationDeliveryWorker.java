package dev.opendashboard.notification.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.notification.domain.port.out.NotificationDeliveryQueue;
import dev.opendashboard.notification.domain.port.out.NotificationDeliveryQueue.Delivery;
import dev.opendashboard.notification.domain.port.out.NotificationDeliveryQueue.State;
import dev.opendashboard.notification.domain.port.out.NotificationSender;
import dev.opendashboard.team.TeamAccessPolicy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Set;

@Component
class NotificationDeliveryWorker {

    private static final Logger LOGGER = LoggerFactory.getLogger(NotificationDeliveryWorker.class);

    private final NotificationDeliveryQueue deliveries;
    private final TeamAccessPolicy teams;
    private final UserDirectory users;
    private final TaskHookEmailRenderer renderer;
    private final NotificationSender sender;
    private final int maxAttempts;

    NotificationDeliveryWorker(NotificationDeliveryQueue deliveries, TeamAccessPolicy teams, UserDirectory users,
            TaskHookEmailRenderer renderer, NotificationSender sender,
            @Value("${opendashboard.notifications.max-attempts:5}") int maxAttempts) {
        if (maxAttempts < 1) {
            throw new IllegalArgumentException("opendashboard.notifications.max-attempts must be at least 1.");
        }
        this.deliveries = deliveries;
        this.teams = teams;
        this.users = users;
        this.renderer = renderer;
        this.sender = sender;
        this.maxAttempts = maxAttempts;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean sendNext() {
        var delivery = deliveries.lockNextDue(Instant.now()).orElse(null);
        if (delivery == null) {
            return false;
        }
        try (var eventId = MDC.putCloseable("eventId", delivery.eventId().toString());
                var deliveryId = MDC.putCloseable("deliveryId", delivery.id().toString())) {
            deliver(delivery);
        }
        return true;
    }

    private void deliver(Delivery delivery) {
        var members = teams.lockMemberIds(delivery.teamId(), Set.of(delivery.recipientId()));
        if (members.isEmpty()) {
            deliveries.finish(delivery.id(), State.SKIPPED, delivery.attempts(), Instant.now());
            return;
        }
        var recipient = users.findProfile(delivery.recipientId()).orElse(null);
        if (recipient == null) {
            deliveries.finish(delivery.id(), State.SKIPPED, delivery.attempts(), Instant.now());
            return;
        }
        int attempts = delivery.attempts() + 1;
        try {
            sender.send(renderer.render(delivery.notification(), recipient));
        } catch (RuntimeException | LinkageError failure) {
            recordFailure(delivery, attempts, failure);
            return;
        }
        deliveries.finish(delivery.id(), State.SENT, attempts, Instant.now());
    }

    private void recordFailure(Delivery delivery, int attempts, Throwable failure) {
        State state = attempts >= maxAttempts ? State.FAILED : State.PENDING;
        Instant now = Instant.now();
        // Start at five seconds and cap the exponential backoff at one hour.
        long delay = Math.min(3600L, 5L << Math.min(attempts - 1, 10));
        var nextAttemptAt = state == State.FAILED ? now : now.plusSeconds(delay);
        deliveries.finish(delivery.id(), state, attempts, nextAttemptAt);
        LOGGER.warn("Task notification delivery {} for event {} failed ({})",
                delivery.id(), delivery.eventId(), failure.getClass().getSimpleName());
    }
}
