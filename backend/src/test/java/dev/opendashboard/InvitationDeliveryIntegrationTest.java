package dev.opendashboard;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.LoginForDevelopment;
import dev.opendashboard.notification.domain.port.out.NotificationSender;
import dev.opendashboard.notification.domain.port.out.NotificationSender.Email;
import dev.opendashboard.team.InvitationCreated;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.application.port.in.InvitationUseCases;
import dev.opendashboard.team.application.port.in.TeamUseCases;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.modulith.events.FailedEventPublications;
import org.springframework.modulith.events.ResubmissionOptions;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.UUID;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

@ActiveProfiles("test")
@SpringBootTest(properties = {
        "INVITATION_MAX_EMAIL_ATTEMPTS=2",
        "opendashboard.notifications.retry-interval=PT1H",
        "GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET="
})
@ExtendWith(OutputCaptureExtension.class)
class InvitationDeliveryIntegrationTest extends PostgresIntegrationTest {

    private static final Pattern LINK_TOKEN = Pattern.compile("/invite/([A-Za-z0-9_-]{43})");

    @Autowired
    private TeamUseCases teams;
    @Autowired
    private InvitationUseCases invitations;
    @Autowired
    private LoginForDevelopment login;
    @Autowired
    private FailedEventPublications publications;
    @Autowired
    private JdbcClient database;

    @MockitoBean
    private NotificationSender sender;

    @Test
    void stopsAfterTheConfiguredNumberOfFailuresWithoutLoggingTheToken(CapturedOutput output) {
        String recipient = "delivery-retry@example.test";
        var invitation = failingInvitation(recipient);
        waitForPublication(invitation.id(), "FAILED");
        assertThat(emailAttempts(invitation.id())).isEqualTo(1);

        retry(invitation.id());
        waitForPublication(invitation.id(), "COMPLETED");
        assertThat(emailAttempts(invitation.id())).isEqualTo(2);

        var mail = ArgumentCaptor.forClass(Email.class);
        verify(sender, times(2)).send(mail.capture());
        String token = tokenFrom(mail.getValue());
        assertThat(output.getAll()).contains("Delivery abandoned.").doesNotContain(token);
    }

    @Test
    void stopsDeliveryWhenTheKeyCannotReconstructTheTokenButAcceptsTheOriginalLink() throws Exception {
        String recipient = "delivery-rotation@example.test";
        var invitation = failingInvitation(recipient);
        waitForPublication(invitation.id(), "FAILED");

        String oldToken = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(oldToken.getBytes(StandardCharsets.UTF_8)));
        database.sql("UPDATE invitations SET token_hash = :hash WHERE id = :id")
                .param("hash", hash).param("id", invitation.id()).update();

        retry(invitation.id());
        waitForPublication(invitation.id(), "COMPLETED");
        assertThat(emailAttempts(invitation.id())).isEqualTo(1);
        verify(sender).send(argThat(email -> email.recipient().equals(recipient)));

        UserId invitee = new UserId(login.login(recipient, "Recipient", "en").id());
        assertThat(invitations.previewInvitation(invitee, oldToken).email()).isEqualTo(recipient);
        assertThat(invitations.acceptInvitation(invitee, oldToken).myRole()).isEqualTo(TeamRole.MEMBER);
    }

    private InvitationUseCases.InvitationView failingInvitation(String recipient) {
        doAnswer(call -> {
            String token = tokenFrom(call.getArgument(0));
            throw new IllegalStateException("SMTP error containing " + token);
        }).when(sender).send(argThat(email -> email.recipient().equals(recipient)));

        var owner = new UserId(login.login("delivery-owner@example.test", "Owner", "en").id());
        var team = teams.createTeam(owner, "Delivery");
        return invitations.createInvitation(owner, team.id(), recipient, TeamRole.MEMBER);
    }

    private void retry(UUID id) {
        publications.resubmit(ResubmissionOptions.defaults().withMinAge(Duration.ZERO)
                .withFilter(publication -> publication.getEvent() instanceof InvitationCreated invitation
                        && invitation.invitationId().equals(id)));
    }

    private void waitForPublication(UUID id, String status) {
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(database.sql("""
                SELECT status FROM event_publication WHERE serialized_event LIKE :id
                """).param("id", "%" + id + "%").query(String.class).optional()).contains(status));
    }

    private int emailAttempts(UUID id) {
        return database.sql("SELECT email_attempts FROM invitations WHERE id = :id")
                .param("id", id).query(Integer.class).single();
    }

    private static String tokenFrom(Email mail) {
        var link = LINK_TOKEN.matcher(mail.html());
        assertThat(link.find()).isTrue();
        return link.group(1);
    }
}
