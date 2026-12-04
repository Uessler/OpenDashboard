package dev.opendashboard.team.application;

import dev.opendashboard.team.domain.port.out.InvitationRepository;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

@Component
public class InvitationRetention {

    private final InvitationRepository invitations;

    InvitationRetention(InvitationRepository invitations) {
        this.invitations = invitations;
    }

    @Transactional
    @Scheduled(cron = "${opendashboard.retention.cron:0 0 3 * * *}", zone = "UTC")
    public void purge() {
        invitations.deleteExpiredAndRevokedBefore(Instant.now().minus(Duration.ofDays(30)));
    }
}
