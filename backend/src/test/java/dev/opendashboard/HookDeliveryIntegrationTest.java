package dev.opendashboard;

import dev.opendashboard.board.StatusCategory;
import dev.opendashboard.board.application.port.in.BoardUseCases;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.LoginForDevelopment;
import dev.opendashboard.identity.application.port.in.UpdateUserLocale;
import dev.opendashboard.notification.application.NotificationDeliveryJob;
import dev.opendashboard.notification.domain.port.out.NotificationSender;
import dev.opendashboard.notification.domain.port.out.NotificationSender.Email;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.AttachmentAdded;
import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.CommentAdded;
import dev.opendashboard.task.HookTrigger;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.TimeEntryChanged;
import dev.opendashboard.task.application.port.in.HookUseCases;
import dev.opendashboard.task.application.port.in.HookUseCases.CreateHook;
import dev.opendashboard.task.application.port.in.HookUseCases.UpdateHook;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases.CreateTask;
import dev.opendashboard.task.application.port.in.TaskUseCases.UpdateTask;
import dev.opendashboard.team.application.port.in.TeamUseCases;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailSendException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.transaction.support.TransactionTemplate;

import javax.sql.DataSource;
import java.io.ByteArrayInputStream;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

@ActiveProfiles("test")
@SpringBootTest(properties = {
        "opendashboard.notifications.retry-interval=PT1H",
        "APP_BASE_URL=https://app.example.test",
        "GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET="
})
@RecordApplicationEvents
@ExtendWith(OutputCaptureExtension.class)
class HookDeliveryIntegrationTest extends PostgresIntegrationTest {

    @TempDir
    static Path attachments;

    @DynamicPropertySource
    static void configureAttachments(DynamicPropertyRegistry registry) {
        registry.add("ATTACHMENTS_DIR", attachments::toString);
    }

    @Autowired
    private TeamUseCases teams;
    @Autowired
    private BoardUseCases boards;
    @Autowired
    private TaskUseCases tasks;
    @Autowired
    private HookUseCases hooks;
    @Autowired
    private TaskDetailsUseCases details;
    @Autowired
    private TaskTimeUseCases time;
    @Autowired
    private LoginForDevelopment login;
    @Autowired
    private UpdateUserLocale locales;
    @Autowired
    private NotificationDeliveryJob job;
    @Autowired
    private JdbcClient database;
    @Autowired
    private DataSource dataSource;
    @Autowired
    private TransactionTemplate transactions;
    @Autowired
    private ApplicationEventPublisher publisher;
    @Autowired
    private ApplicationEvents events;

    @MockitoBean
    private NotificationSender sender;

    @Test
    void deduplicatesMatchingHooksAndReplayedEventsAndSendsInTheCurrentLocale() throws Exception {
        var fixture = fixture("localized");
        var first = fixture.owner();
        var second = member(fixture, "localized-second", "pt-BR");
        var inactive = member(fixture, "localized-inactive", "en");
        var task = tasks.createTask(first, fixture.board(), new CreateTask("<Task>\nNext line", null, null, null, null,
                null, List.of(), null, List.of(anyChange(first), onDone(fixture, first, second)))).task();
        var disabled = hooks.createHook(first, task.id(), anyChange(inactive));
        hooks.updateHook(first, disabled.id(), new UpdateHook(null, FieldPatch.absent(), null, false, 0));

        tasks.moveTask(first, task.id(), fixture.done(), null, null);
        var moved = lastChange(task.id());
        assertThat(moved.eventId().version()).isEqualTo(7);
        awaitPublication(moved.eventId(), "notification.taskChanged", "COMPLETED", 1);
        assertThat(deliveryCount(moved.eventId())).isEqualTo(2);

        locales.updateLocale(second, "en").orElseThrow();
        boards.updateBoard(first, fixture.board(), "Renamed board", FieldPatch.absent(), 0);
        boards.updateStatus(first, fixture.done(), "Renamed status", null, null, 0);
        transactions.executeWithoutResult(status -> publisher.publishEvent(moved));
        awaitPublication(moved.eventId(), "notification.taskChanged", "COMPLETED", 2);

        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try (var statement = connection.prepareStatement("""
                    SELECT id FROM notification_deliveries WHERE event_id = ? AND recipient_id = ? FOR UPDATE
                    """)) {
                statement.setObject(1, moved.eventId());
                statement.setObject(2, first.value());
                try (var locked = statement.executeQuery()) {
                    assertThat(locked.next()).isTrue();
                    job.sendDueDeliveries();
                    assertThat(state(moved.eventId(), second).status()).isEqualTo("SENT");
                    assertThat(state(moved.eventId(), first).status()).isEqualTo("PENDING");
                }
            } finally {
                connection.rollback();
            }
        }
        job.sendDueDeliveries();
        job.sendDueDeliveries();

        var emails = sent(2);
        String link = "https://app.example.test/teams/" + fixture.team() + "/boards/" + fixture.board()
                + "?task=" + task.id();
        assertThat(emails).allSatisfy(email -> {
            assertThat(email.subject()).startsWith("#1 <Task> Next line").doesNotContain("\n", "\r", "Renamed");
            assertThat(email.text()).contains(fixture.boardName(), "UTC", "A fazer", "Concluído", link)
                    .doesNotContain("Renamed");
            assertThat(email.html()).contains("&lt;Task&gt;", link).doesNotContain("<Task>");
        });
        assertThat(emails).anyMatch(email -> email.recipient().equals("localized@example.test")
                && email.subject().contains("moveu para Concluído"));
        assertThat(emails).anyMatch(email -> email.recipient().equals("localized-second@example.test")
                && email.subject().contains("moved to Concluído"));
        assertThat(deliveryCount(moved.eventId())).isEqualTo(2);
    }

    @Test
    void matchesOnlyTaskChangesAndCapturesSafeCommentAndAttachmentDetails() {
        var fixture = fixture("changes");
        var owner = fixture.owner();
        var task = tasks.createTask(owner, fixture.board(), new CreateTask("Parent", null, null, null, null, null,
                List.of(), null, List.of(anyChange(owner)))).task();
        var child = tasks.createTask(owner, fixture.board(), new CreateTask("Child", null, null, null, null, null,
                List.of(), task.id(), List.of())).task();

        tasks.updateTask(owner, child.id(), new UpdateTask("Changed child", FieldPatch.absent(), null,
                FieldPatch.absent(), FieldPatch.absent(), null, 0));
        var childEvent = lastChange(child.id());
        awaitPublication(childEvent.eventId(), "notification.taskChanged", "COMPLETED", 1);
        assertThat(deliveryCount(childEvent.eventId())).isZero();

        var reordered = tasks.moveTask(owner, task.id(), fixture.todo(), null, null).task();
        var reorderedEvent = lastChange(task.id());
        assertThat(reorderedEvent.changes()).extracting(TaskChanged.Change::field).containsExactly("position");
        awaitPublication(reorderedEvent.eventId(), "notification.taskChanged", "COMPLETED", 1);
        assertThat(deliveryCount(reorderedEvent.eventId())).isZero();

        tasks.updateTask(owner, task.id(), new UpdateTask(null, FieldPatch.of("secret description"), TaskPriority.HIGH,
                FieldPatch.absent(), FieldPatch.absent(), null, reordered.version()));
        var changed = lastChange(task.id());
        awaitPublication(changed.eventId(), "notification.taskChanged", "COMPLETED", 1);
        assertThat(database.sql("SELECT payload::TEXT FROM notification_deliveries WHERE event_id = :event")
                .param("event", changed.eventId()).query(String.class).single()).doesNotContain("secret description");

        String text = "<strong>comment</strong> " + "🙂".repeat(500) + "marker beyond excerpt";
        var comment = details.addComment(owner, task.id(), text);
        var commentEvent = events.stream(CommentAdded.class).filter(event -> event.commentId().equals(comment.id()))
                .findFirst().orElseThrow();
        assertThat(commentEvent.excerpt().codePointCount(0, commentEvent.excerpt().length())).isEqualTo(500);
        awaitPublication(commentEvent.eventId(), "notification.commentAdded", "COMPLETED", 1);
        details.editComment(owner, comment.id(), "edited text", 0);
        details.deleteComment(owner, comment.id());

        var attachment = details.addAttachment(owner, task.id(), "report.txt", "text/plain", 1,
                new ByteArrayInputStream(new byte[]{42}));
        var added = events.stream(AttachmentAdded.class).filter(event -> event.attachmentId().equals(attachment.id()))
                .findFirst().orElseThrow();
        details.deleteAttachment(owner, attachment.id());
        var removed = events.stream(AttachmentRemoved.class).filter(event -> event.attachmentId().equals(attachment.id()))
                .findFirst().orElseThrow();
        awaitPublication(added.eventId(), "notification.attachmentAdded", "COMPLETED", 1);
        awaitPublication(removed.eventId(), "notification.attachmentRemoved", "COMPLETED", 1);
        job.sendDueDeliveries();

        var received = sent(4);
        assertThat(received).anySatisfy(email -> {
            assertThat(email.subject()).contains("alterou 2 campos");
            assertThat(email.text()).contains("Média → Alta", "Descrição alterada").doesNotContain("secret description");
            assertThat(email.html()).doesNotContain("secret description");
        });
        assertThat(received).anySatisfy(email -> {
            assertThat(email.subject()).contains("comentou");
            assertThat(email.text()).contains("<strong>comment</strong>").doesNotContain("marker beyond excerpt");
            assertThat(email.html()).contains("&lt;strong&gt;comment&lt;/strong&gt;")
                    .doesNotContain("<strong>comment</strong>", "edited text");
        });
        assertThat(received).anyMatch(email -> email.subject().contains("anexou report.txt"));
        assertThat(received).anyMatch(email -> email.subject().contains("removeu report.txt"));
    }

    @Test
    void skipsRemovedMembersAndRetriesOnlyTheRecipientWhoseSenderFailed(CapturedOutput output) {
        var fixture = fixture("retry");
        var creator = member(fixture, "retry-creator", "en");
        var flaky = member(fixture, "retry-flaky", "en");
        var removed = member(fixture, "retry-removed", "en");
        var former = member(fixture, "retry-former", "en");
        var task = tasks.createTask(creator, fixture.board(), new CreateTask("Retry", null, null, null, null,
                null, List.of(), null, List.of(anyChange(fixture.owner(), flaky, removed, former)))).task();
        teams.removeMember(fixture.owner(), fixture.team(), creator.value());
        teams.removeMember(fixture.owner(), fixture.team(), former.value());
        tasks.moveTask(fixture.owner(), task.id(), fixture.done(), null, null);
        var event = lastChange(task.id());
        awaitPublication(event.eventId(), "notification.taskChanged", "COMPLETED", 1);
        assertThat(deliveryCount(event.eventId())).isEqualTo(3);
        assertThat(database.sql("""
                SELECT count(*) FROM notification_deliveries WHERE event_id = :event AND recipient_id = :user
                """).param("event", event.eventId()).param("user", former.value()).query(Long.class).single()).isZero();
        teams.removeMember(fixture.owner(), fixture.team(), removed.value());

        var failures = new AtomicInteger();
        doAnswer(invocation -> {
            Email email = invocation.getArgument(0);
            assertThat(MDC.get("eventId")).isEqualTo(event.eventId().toString());
            assertThat(UUID.fromString(MDC.get("deliveryId")).version()).isEqualTo(7);
            if ("retry-flaky@example.test".equals(email.recipient()) && failures.getAndIncrement() == 0) {
                throw new MailSendException("private body and retry-flaky@example.test");
            }
            return null;
        }).when(sender).send(any(Email.class));

        job.sendDueDeliveries();
        assertThat(state(event.eventId(), removed)).extracting(DeliveryState::status, DeliveryState::attempts)
                .containsExactly("SKIPPED", 0);
        assertThat(state(event.eventId(), fixture.owner()).status()).isEqualTo("SENT");
        assertThat(MDC.get("eventId")).isNull();
        assertThat(MDC.get("deliveryId")).isNull();
        var pending = state(event.eventId(), flaky);
        assertThat(pending.status()).isEqualTo("PENDING");
        assertThat(pending.attempts()).isEqualTo(1);
        assertThat(pending.nextAttemptAt()).isAfter(Instant.now());
        assertThat(tasks.getTask(fixture.owner(), task.id()).task().statusId()).isEqualTo(fixture.done());
        assertThat(output.getAll()).contains("MailSendException").doesNotContain("private body", "retry-flaky@example.test");

        job.sendDueDeliveries();
        verify(sender, times(2)).send(any(Email.class));
        makeDue(event.eventId(), flaky);
        job.sendDueDeliveries();

        assertThat(state(event.eventId(), flaky)).extracting(DeliveryState::status, DeliveryState::attempts)
                .containsExactly("SENT", 2);
        verify(sender, times(2)).send(argThat(email -> email.recipient().equals("retry-flaky@example.test")));
        verify(sender).send(argThat(email -> email.recipient().equals("retry@example.test")));
        verify(sender, times(0)).send(argThat(email -> email.recipient().equals("retry-removed@example.test")));
    }

    @Test
    void backsOffAndStopsAfterFiveFailedAttempts() {
        var fixture = fixture("exhausted");
        var owner = fixture.owner();
        var task = tasks.createTask(owner, fixture.board(), new CreateTask("Unreachable mailbox", null, null, null,
                null, null, List.of(), null, List.of(anyChange(owner)))).task();
        tasks.moveTask(owner, task.id(), fixture.done(), null, null);
        var event = lastChange(task.id());
        awaitPublication(event.eventId(), "notification.taskChanged", "COMPLETED", 1);
        doThrow(new NoClassDefFoundError("simulated renderer failure"), new MailSendException("simulated SMTP failure"))
                .when(sender).send(any(Email.class));

        for (int attempt = 1; attempt <= 4; attempt++) {
            var before = Instant.now();
            long delay = 5L << (attempt - 1);
            job.sendDueDeliveries();
            var pending = state(event.eventId(), owner);
            assertThat(pending.status()).isEqualTo("PENDING");
            assertThat(pending.attempts()).isEqualTo(attempt);
            assertThat(pending.nextAttemptAt()).isBetween(before.plusSeconds(delay),
                    Instant.now().plusSeconds(delay));
            makeDue(event.eventId(), owner);
        }
        job.sendDueDeliveries();
        job.sendDueDeliveries();
        assertThat(state(event.eventId(), owner)).extracting(DeliveryState::status, DeliveryState::attempts)
                .containsExactly("FAILED", 5);
        verify(sender, times(5)).send(any(Email.class));
    }

    @Test
    void resubmitsFailedEventPublicationsBeforeSending() {
        var fixture = fixture("failed-event");
        var owner = fixture.owner();
        var task = tasks.createTask(owner, fixture.board(), new CreateTask("Publication retry", null, null, null,
                null, null, List.of(), null, List.of(anyChange(owner)))).task();
        var saved = tasks.updateTask(owner, task.id(), new UpdateTask("Captured title", FieldPatch.absent(), null,
                FieldPatch.absent(), FieldPatch.absent(), null, 0)).task();
        var original = lastChange(task.id());
        awaitPublication(original.eventId(), "notification.taskChanged", "COMPLETED", 1);
        job.sendDueDeliveries();

        var replayId = UuidV7.generate();
        var replay = new TaskChanged(replayId, task.id(), fixture.board(), owner.value(), saved.updatedAt(),
                original.changes(), null, original.snapshot(), original.changedFields(), original.parentId(), original.version());
        String constraint = "reject_delivery_" + replayId.toString().replace("-", "");
        database.sql("ALTER TABLE notification_deliveries ADD CONSTRAINT " + constraint
                + " CHECK (event_id <> '" + replayId + "')").update();
        try {
            transactions.executeWithoutResult(status -> publisher.publishEvent(replay));
            awaitPublication(replayId, "notification.taskChanged", "FAILED", 1);
            assertThat(deliveryCount(replayId)).isZero();
        } finally {
            database.sql("ALTER TABLE notification_deliveries DROP CONSTRAINT " + constraint).update();
        }
        database.sql("""
                UPDATE event_publication SET publication_date = CURRENT_TIMESTAMP - INTERVAL '2 minutes'
                WHERE listener_id = 'notification.taskChanged' AND serialized_event LIKE :token
                """).param("token", "%" + replayId + "%").update();
        job.retryFailedEvents();
        awaitPublication(replayId, "notification.taskChanged", "COMPLETED", 1);
        assertThat(deliveryCount(replayId)).isEqualTo(1);
        job.sendDueDeliveries();
        assertThat(state(replayId, owner).status()).isEqualTo("SENT");
        assertThat(sent(2)).allMatch(email -> email.subject().contains("Captured title"));
    }

    @Test
    void timeEntriesDoNotQueueOrSendTaskHookEmails() {
        var fixture = fixture("time-no-hook");
        var owner = fixture.owner();
        var task = tasks.createTask(owner, fixture.board(), new CreateTask("Track time", null, null, null, null,
                null, List.of(), null, List.of(anyChange(owner)))).task();
        assertThat(hooks.listHooks(owner, task.id())).hasSize(1);
        var entry = time.add(owner, task.id(), 15, LocalDate.of(2024, 1, 1), null).entry();
        time.edit(owner, entry.id(), new TaskTimeUseCases.EditEntry(30, FieldPatch.absent(), FieldPatch.absent(), 0));
        time.delete(owner, entry.id());
        assertThat(events.stream(TimeEntryChanged.class).filter(event -> event.taskId().equals(task.id())).count())
                .isEqualTo(3);
        assertThat(events.stream(TaskChanged.class).filter(event -> event.taskId().equals(task.id()))).isEmpty();
        assertThat(database.sql("SELECT count(*) FROM notification_deliveries WHERE team_id = :team")
                .param("team", fixture.team()).query(Long.class).single()).isZero();
        job.sendDueDeliveries();
        verify(sender, times(0)).send(argThat(email -> email.recipient().equals("time-no-hook@example.test")));
    }

    private Fixture fixture(String user) {
        var actor = new UserId(login.login(user + "@example.test", "Ana", "pt-BR").id());
        UUID team = teams.createTeam(actor, "Team " + user).id();
        var board = boards.createBoard(actor, team, "Board " + user, null);
        var todo = board.statuses().stream().filter(status -> status.category() == StatusCategory.TODO)
                .findFirst().orElseThrow().id();
        var done = board.statuses().stream().filter(status -> status.category() == StatusCategory.DONE)
                .findFirst().orElseThrow().id();
        return new Fixture(actor, team, board.board().id(), board.board().name(), todo, done);
    }

    private UserId member(Fixture fixture, String name, String locale) {
        var id = new UserId(login.login(name + "@example.test", name, locale).id());
        database.sql("""
                INSERT INTO team_members (team_id, user_id, role, joined_at)
                VALUES (:team, :user, 'MEMBER', CURRENT_TIMESTAMP)
                """).param("team", fixture.team()).param("user", id.value()).update();
        return id;
    }

    private static CreateHook anyChange(UserId... users) {
        return new CreateHook(HookTrigger.ANY_CHANGE, null, List.of(users).stream().map(UserId::value).toList(), null);
    }

    private static CreateHook onDone(Fixture fixture, UserId... users) {
        return new CreateHook(HookTrigger.STATUS_CHANGED_TO, fixture.done(),
                List.of(users).stream().map(UserId::value).toList(), null);
    }

    private TaskChanged lastChange(UUID taskId) {
        return events.stream(TaskChanged.class).filter(event -> event.taskId().equals(taskId))
                .reduce((first, second) -> second).orElseThrow();
    }

    private void awaitPublication(UUID eventId, String listener, String state, long count) {
        await().untilAsserted(() -> assertThat(database.sql("""
                SELECT count(*) FROM event_publication
                WHERE listener_id = :listener AND status = :state AND serialized_event LIKE :event
                """).param("listener", listener).param("state", state).param("event", "%" + eventId + "%")
                .query(Long.class).single()).isEqualTo(count));
    }

    private long deliveryCount(UUID eventId) {
        return database.sql("SELECT count(*) FROM notification_deliveries WHERE event_id = :event")
                .param("event", eventId).query(Long.class).single();
    }

    private DeliveryState state(UUID eventId, UserId user) {
        return database.sql("""
                SELECT status, attempts, next_attempt_at FROM notification_deliveries
                WHERE event_id = :event AND recipient_id = :recipient
                """).param("event", eventId).param("recipient", user.value()).query((row, index) -> new DeliveryState(
                        row.getString("status"), row.getInt("attempts"),
                        row.getObject("next_attempt_at", OffsetDateTime.class).toInstant())).single();
    }

    private void makeDue(UUID eventId, UserId user) {
        database.sql("""
                UPDATE notification_deliveries SET next_attempt_at = CURRENT_TIMESTAMP - INTERVAL '1 second'
                WHERE event_id = :event AND recipient_id = :recipient
                """).param("event", eventId).param("recipient", user.value()).update();
    }

    private List<Email> sent(int count) {
        var capture = ArgumentCaptor.forClass(Email.class);
        verify(sender, times(count)).send(capture.capture());
        return capture.getAllValues();
    }

    private record Fixture(UserId owner, UUID team, UUID board, String boardName, UUID todo, UUID done) {
    }

    private record DeliveryState(String status, int attempts, Instant nextAttemptAt) {
    }
}
