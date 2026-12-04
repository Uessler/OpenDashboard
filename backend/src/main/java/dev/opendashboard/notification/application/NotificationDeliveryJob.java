package dev.opendashboard.notification.application;

import org.springframework.modulith.events.FailedEventPublications;
import org.springframework.modulith.events.ResubmissionOptions;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;

@Component
public class NotificationDeliveryJob {

    private static final int BATCH_SIZE = 20;

    private final NotificationDeliveryWorker worker;
    private final FailedEventPublications events;

    NotificationDeliveryJob(NotificationDeliveryWorker worker, FailedEventPublications events) {
        this.worker = worker;
        this.events = events;
    }

    @Scheduled(fixedDelayString = "${opendashboard.notifications.delivery-interval:PT5S}")
    public void sendDueDeliveries() {
        for (int row = 0; row < BATCH_SIZE; row++) {
            if (!worker.sendNext()) {
                return;
            }
        }
    }

    @Scheduled(fixedDelayString = "${opendashboard.notifications.retry-interval:PT1M}")
    public void retryFailedEvents() {
        events.resubmit(ResubmissionOptions.defaults()
                .withMinAge(Duration.ofMinutes(1))
                .withMaxInFlight(BATCH_SIZE)
                .withBatchSize(BATCH_SIZE)
                .withFilter(TaskHookEventListener::isDeliveryListener));
    }
}
