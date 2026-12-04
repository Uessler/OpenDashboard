package dev.opendashboard;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.LoginForDevelopment;
import dev.opendashboard.notification.application.NotificationRetention;
import dev.opendashboard.team.application.InvitationRetention;
import dev.opendashboard.team.application.port.in.TeamUseCases;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@ActiveProfiles("test")
@SpringBootTest(properties = {
        "GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET=", "opendashboard.notifications.retention=P10D"
})
class RetentionIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    private NotificationRetention notificationRetention;
    @Autowired
    private InvitationRetention invitationRetention;
    @Autowired
    private JdbcClient database;
    @Autowired
    private LoginForDevelopment login;
    @Autowired
    private TeamUseCases teams;

    @Test
    void purgesOnlyTerminalDeliveriesAndCompletedPublicationsOlderThanTheConfiguredAge() {
        var oldSent = delivery("SENT", 11);
        var oldSkipped = delivery("SKIPPED", 11);
        var oldFailed = delivery("FAILED", 11);
        var recentSent = delivery("SENT", 9);
        var oldPending = delivery("PENDING", 40);
        var oldCompleted = publication("COMPLETED", 11);
        var recentCompleted = publication("COMPLETED", 9);
        var incomplete = publication("FAILED", 40);
        var deliveryIds = List.of(oldSent, oldSkipped, oldFailed, recentSent, oldPending);
        var publicationIds = List.of(oldCompleted, recentCompleted, incomplete);
        try {
            notificationRetention.purge();
            notificationRetention.purge();

            assertThat(database.sql("SELECT id FROM notification_deliveries WHERE id IN (:ids)")
                    .param("ids", deliveryIds).query(UUID.class).list()).containsExactlyInAnyOrder(recentSent, oldPending);
            assertThat(database.sql("SELECT id FROM event_publication WHERE id IN (:ids)")
                    .param("ids", publicationIds).query(UUID.class).list())
                    .containsExactlyInAnyOrder(recentCompleted, incomplete);
        } finally {
            database.sql("DELETE FROM notification_deliveries WHERE id IN (:ids)").param("ids", deliveryIds).update();
            database.sql("DELETE FROM event_publication WHERE id IN (:ids)").param("ids", publicationIds).update();
        }
    }

    @Test
    void retainsAcceptedInvitationsAndMeasuresRevocationAgeFromTheRevocation() {
        var owner = new UserId(login.login("retention-owner@example.test", "Retention owner", "en").id());
        var team = teams.createTeam(owner, "Retention test").id();
        var expired = invitation(team, owner, "PENDING", 31, null);
        var revoked = invitation(team, owner, "REVOKED", 31, 31);
        var recentlyRevoked = invitation(team, owner, "REVOKED", 50, 12);
        var recentlyExpired = invitation(team, owner, "PENDING", 29, null);
        var valid = invitation(team, owner, "PENDING", -1, null);
        var accepted = invitation(team, owner, "ACCEPTED", 50, null);

        invitationRetention.purge();

        assertThat(database.sql("SELECT id FROM invitations WHERE team_id = :team")
                .param("team", team).query(UUID.class).list())
                .containsExactlyInAnyOrder(recentlyRevoked, recentlyExpired, valid, accepted)
                .doesNotContain(expired, revoked);
    }

    private UUID delivery(String status, int age) {
        var id = UUID.randomUUID();
        database.sql("""
                INSERT INTO notification_deliveries (id, event_id, recipient_id, team_id, payload, status, next_attempt_at)
                VALUES (:id, :event, :recipient, :team, '{}'::jsonb, :status, CURRENT_TIMESTAMP - :age * INTERVAL '1 day')
                """).param("id", id).param("event", UUID.randomUUID()).param("recipient", UUID.randomUUID())
                .param("team", UUID.randomUUID()).param("status", status).param("age", age).update();
        return id;
    }

    private UUID publication(String status, int age) {
        var id = UUID.randomUUID();
        database.sql("""
                INSERT INTO event_publication (id, publication_date, listener_id, serialized_event, event_type,
                                               completion_date, status)
                VALUES (:id, CURRENT_TIMESTAMP - :age * INTERVAL '1 day', 'synthetic-retention-listener', '{}',
                    'dev.opendashboard.task.TaskDeleted',
                    CASE WHEN :status = 'COMPLETED' THEN CURRENT_TIMESTAMP - :age * INTERVAL '1 day' END, :status)
                """).param("id", id).param("status", status).param("age", age).update();
        return id;
    }

    private UUID invitation(UUID team, UserId owner, String status, int expiryAge, Integer revocationAge) {
        var id = UUID.randomUUID();
        database.sql("""
                INSERT INTO invitations (id, team_id, email, role, status, token_hash, invited_by, created_at, expires_at,
                                         revoked_at)
                VALUES (:id, :team, :email, 'MEMBER', :status, :hash, :owner,
                    CURRENT_TIMESTAMP - (:expiryAge + 7) * INTERVAL '1 day',
                    CURRENT_TIMESTAMP - :expiryAge * INTERVAL '1 day',
                    CURRENT_TIMESTAMP - CAST(:revocationAge AS INTEGER) * INTERVAL '1 day')
                """).param("id", id).param("team", team).param("email", id + "@example.test").param("status", status)
                .param("hash", id.toString()).param("owner", owner.value())
                .param("expiryAge", expiryAge).param("revocationAge", revocationAge).update();
        return id;
    }
}
