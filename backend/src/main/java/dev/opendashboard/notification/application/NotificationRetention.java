package dev.opendashboard.notification.application;

import dev.opendashboard.notification.domain.port.out.NotificationDeliveryQueue;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.modulith.events.CompletedEventPublications;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

@Component
public class NotificationRetention {

    private final NotificationDeliveryQueue deliveries;
    private final CompletedEventPublications events;
    private final Duration retention;

    NotificationRetention(NotificationDeliveryQueue deliveries, CompletedEventPublications events,
            @Value("${opendashboard.notifications.retention:P30D}") Duration retention) {
        if (!retention.isPositive()) {
            throw new IllegalArgumentException("opendashboard.notifications.retention must be positive.");
        }
        this.deliveries = deliveries;
        this.events = events;
        this.retention = retention;
    }

    @Transactional
    @Scheduled(cron = "${opendashboard.retention.cron:0 0 3 * * *}", zone = "UTC")
    public void purge() {
        deliveries.deleteCompletedBefore(Instant.now().minus(retention));
        events.deletePublicationsOlderThan(retention);
    }
}
