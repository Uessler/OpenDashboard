package dev.opendashboard.notification.application;

import dev.opendashboard.team.InvitationCreated;
import org.springframework.modulith.events.FailedEventPublications;
import org.springframework.modulith.events.ResubmissionOptions;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;

@Component
@EnableScheduling
class InvitationEmailRetry {

    private final FailedEventPublications events;

    InvitationEmailRetry(FailedEventPublications events) {
        this.events = events;
    }

    @Scheduled(fixedDelayString = "${opendashboard.notifications.retry-interval:PT1M}")
    public void retryFailedInvitations() {
        events.resubmit(ResubmissionOptions.defaults()
                .withMinAge(Duration.ofMinutes(1))
                .withMaxInFlight(20)
                .withBatchSize(20)
                .withFilter(publication -> publication.getEvent() instanceof InvitationCreated));
    }
}
