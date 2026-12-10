package dev.opendashboard;

import dev.opendashboard.board.StatusCategory;
import dev.opendashboard.board.application.port.in.BoardUseCases;
import dev.opendashboard.board.domain.BoardStatus;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases.CreateTask;
import dev.opendashboard.task.application.port.in.TaskUseCases.UpdateTask;
import dev.opendashboard.team.application.port.in.TeamUseCases;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET=",
        "opendashboard.realtime.heartbeat-interval=PT0.1S", "opendashboard.realtime.connection-timeout=PT6S"
})
class RealtimeIntegrationTest extends PostgresIntegrationTest {

    @TempDir
    static Path attachments;

    @DynamicPropertySource
    static void configureAttachments(DynamicPropertyRegistry registry) {
        registry.add("ATTACHMENTS_DIR", attachments::toString);
    }

    @LocalServerPort
    private int port;
    @Autowired
    private JsonMapper json;
    @Autowired
    private TeamUseCases teams;
    @Autowired
    private BoardUseCases boards;
    @Autowired
    private TaskUseCases tasks;
    @Autowired
    private TaskDetailsUseCases details;
    @Autowired
    private TaskTimeUseCases time;
    @Autowired
    private TransactionTemplate transactions;
    @Autowired
    private JdbcClient database;

    @Test
    void deniesAnonymousAndOtherTeamStreamsWithProblemJson() throws Exception {
        var fixture = fixture("private");
        var outsider = login("sse-outsider");

        problem(new Browser(), fixture.board(), 401, "auth.unauthenticated");
        problem(outsider, fixture.board(), 404, "resource.not_found");
        problem(fixture.owner(), UUID.randomUUID(), 404, "resource.not_found");
    }

    @Test
    void sendsTaskChangesOnlyAfterCommitWithParentAndCommittedVersion() throws Exception {
        var fixture = fixture("transaction");
        var actor = fixture.owner().id;
        var viewer = member(fixture, "sse-transaction-viewer");

        try (var stream = open(viewer, fixture.board())) {
            var parent = transactions.execute(status -> {
                var created = create(fixture, "Parent", null);
                stream.expectQuiet(Duration.ofMillis(250));
                return created;
            });
            var top = stream.notice("task.created");
            assertTask(top, parent, actor);
            assertThat(top.has("parentId")).isFalse();
            assertThat(top.has("version")).isFalse();
            assertThat(database.sql("""
                    SELECT count(*) FROM event_publication
                    WHERE event_type = :type AND serialized_event LIKE :task
                    """).param("type", "dev.opendashboard.task.TaskCreated").param("task", "%" + parent + "%")
                    .query(Long.class).single()).isZero();

            var child = create(fixture, "Child", parent);
            var created = stream.notice("task.created");
            assertTask(created, child, actor);
            assertThat(created.path("parentId").asString()).isEqualTo(parent.toString());

            transactions.executeWithoutResult(status -> {
                rename(actor, child, "Rolled back", 0);
                stream.expectQuiet(Duration.ofMillis(250));
                status.setRollbackOnly();
            });
            stream.expectQuiet(Duration.ofMillis(250));
            assertThat(tasks.getTask(actor, child).task().title()).isEqualTo("Child");

            rename(actor, child, "Committed", 0);
            var updated = stream.notice("task.updated");
            assertTask(updated, child, actor);
            assertThat(updated.path("version").asLong()).isEqualTo(1);
            assertThat(updated.path("parentId").asString()).isEqualTo(parent.toString());

            tasks.moveTask(actor, child, fixture.done(), null, null);
            var moved = stream.notice("task.moved");
            assertTask(moved, child, actor);
            assertThat(moved.path("version").asLong()).isEqualTo(2);
            assertThat(moved.path("parentId").asString()).isEqualTo(parent.toString());
            assertThat(stream.notice("task.updated").path("version").asLong()).isEqualTo(2);

            tasks.deleteTask(actor, parent);
            var childDeleted = stream.notice("task.deleted");
            assertTask(childDeleted, child, actor);
            assertThat(childDeleted.path("parentId").asString()).isEqualTo(parent.toString());
            assertTask(stream.notice("task.deleted"), parent, actor);
        }
    }

    @Test
    void publishesBoardConfigurationAndTaskActivityChanges() throws Exception {
        var fixture = fixture("activity");
        var actor = fixture.owner().id;
        var task = create(fixture, "Activity", null);
        try (var stream = open(fixture.owner(), fixture.board())) {
            boards.updateBoard(actor, fixture.board(), "Renamed board", FieldPatch.of("Description"), 0);
            assertBoard(stream.notice("board.updated"), fixture);
            var status = boards.createStatus(actor, fixture.board(), "New status", StatusCategory.TODO, true);
            assertBoard(stream.notice("board.updated"), fixture);
            boards.updateStatus(actor, status.id(), null, null, false, status.version());
            assertBoard(stream.notice("board.updated"), fixture);
            var statuses = boards.getBoard(actor, fixture.board()).statuses().stream().map(BoardStatus::id).toList();
            boards.reorderStatuses(actor, fixture.board(), statuses.reversed());
            assertBoard(stream.notice("board.updated"), fixture);
            boards.deleteStatus(actor, status.id());
            assertBoard(stream.notice("board.updated"), fixture);

            var label = boards.createLabel(actor, fixture.board(), "Label", "red");
            assertBoard(stream.notice("board.updated"), fixture);
            boards.updateLabel(actor, label.id(), "Updated label", null);
            assertBoard(stream.notice("board.updated"), fixture);
            boards.deleteLabel(actor, label.id());
            assertBoard(stream.notice("board.updated"), fixture);

            var comment = details.addComment(actor, task, "New comment");
            assertTask(stream.notice("task.comments_changed"), task, actor);
            details.editComment(actor, comment.id(), "Edited comment", 0);
            assertTask(stream.notice("task.comments_changed"), task, actor);
            details.deleteComment(actor, comment.id());
            assertTask(stream.notice("task.comments_changed"), task, actor);

            var file = details.addAttachment(actor, task, "example.txt", "text/plain", 1,
                    new ByteArrayInputStream(new byte[]{42}));
            assertTask(stream.notice("task.attachments_changed"), task, actor);
            details.deleteAttachment(actor, file.id());
            assertTask(stream.notice("task.attachments_changed"), task, actor);
        }
    }

    @Test
    void sendsOnlyTheTimeEventAfterCommitWithTheParentId() throws Exception {
        var fixture = fixture("time");
        var actor = fixture.owner().id;
        var viewer = member(fixture, "sse-time-viewer");
        UUID parent = create(fixture, "Parent", null);
        UUID child = create(fixture, "Child", parent);
        LocalDate day = LocalDate.of(2024, 1, 1);

        try (var stream = open(viewer, fixture.board())) {
            var entry = transactions.execute(status -> {
                var logged = time.add(actor, child, 12, day, null);
                stream.expectQuiet(Duration.ofMillis(200));
                return logged.entry();
            });
            var logged = stream.notice("task.time_changed");
            assertTask(logged, child, actor);
            assertThat(logged.path("parentId").asString()).isEqualTo(parent.toString());
            assertThat(logged.has("version")).isFalse();

            time.edit(actor, entry.id(), new TaskTimeUseCases.EditEntry(15, FieldPatch.absent(),
                    FieldPatch.absent(), 0));
            assertTask(stream.notice("task.time_changed"), child, actor);
            time.delete(actor, entry.id());
            assertTask(stream.notice("task.time_changed"), child, actor);

            transactions.executeWithoutResult(status -> {
                time.add(actor, child, 60, day, null);
                status.setRollbackOnly();
            });
            stream.expectQuiet(Duration.ofMillis(200));
            time.add(actor, parent, 12, day, null);
            var top = stream.notice("task.time_changed");
            assertTask(top, parent, actor);
            assertThat(top.path("parentId").isNull()).isTrue();
        }
    }

    @Test
    void removalAndLeavingCloseOnlyTheMembersStreamsOnThatTeam() throws Exception {
        var fixture = fixture("membership");
        var actor = fixture.owner().id;
        var member = member(fixture, "sse-membership-viewer");
        var secondBoard = boards.createBoard(actor, fixture.team(), "Another board", null).board().id();
        var otherTeam = teams.createTeam(member.id, "Member's team").id();
        var otherBoard = boards.createBoard(member.id, otherTeam, "Member's board", null).board().id();

        try (var first = open(member, fixture.board()); var second = open(member, secondBoard);
                var elsewhere = open(member, otherBoard); var owner = open(fixture.owner(), fixture.board())) {
            teams.removeMember(actor, fixture.team(), member.id.value());
            first.expectEnd(Duration.ofSeconds(2));
            second.expectEnd(Duration.ofSeconds(2));
            problem(member, fixture.board(), 404, "resource.not_found");

            boards.updateBoard(member.id, otherBoard, "Still connected", FieldPatch.absent(), 0);
            assertThat(elsewhere.notice("board.updated").path("boardId").asString()).isEqualTo(otherBoard.toString());
            boards.updateBoard(actor, fixture.board(), "Owner still connected", FieldPatch.absent(), 0);
            assertBoard(owner.notice("board.updated"), fixture);

            addMember(fixture, member);
            try (var rejoined = open(member, fixture.board())) {
                teams.removeMember(member.id, fixture.team(), member.id.value());
                rejoined.expectEnd(Duration.ofSeconds(2));
                problem(member, fixture.board(), 404, "resource.not_found");
            }
        }
    }

    @Test
    void boardDeletionSendsTerminalNoticeBeforeClosingAndKeepsOtherBoardsOpen() throws Exception {
        var fixture = fixture("deleted");
        var actor = fixture.owner().id;
        var member = member(fixture, "sse-deleted-viewer");
        var otherBoard = boards.createBoard(actor, fixture.team(), "Unrelated board", null).board().id();
        create(fixture, "Cascaded task", null);
        try (var stream = open(member, fixture.board()); var elsewhere = open(member, otherBoard)) {
            boards.deleteBoard(actor, fixture.board());
            assertBoard(stream.notice("board.deleted"), fixture);
            stream.expectEnd(Duration.ofSeconds(2));
            problem(member, fixture.board(), 404, "resource.not_found");
            boards.updateBoard(actor, otherBoard, "Renamed unrelated board", FieldPatch.absent(), 0);
            assertThat(elsewhere.notice("board.updated").path("boardId").asString()).isEqualTo(otherBoard.toString());
        }
    }

    @Test
    void eleventhStreamClosesTheOldestAcrossBoardsWithoutClosingOtherUsers() throws Exception {
        var fixture = fixture("limit");
        var other = member(fixture, "sse-limit-viewer");
        var secondBoard = boards.createBoard(fixture.owner().id, fixture.team(), "Second board", null).board().id();
        var streams = new ArrayList<EventStream>();
        try (var unrelated = open(other, fixture.board())) {
            for (int index = 0; index < 11; index++) {
                streams.add(open(fixture.owner(), index % 2 == 0 ? fixture.board() : secondBoard));
            }
            streams.getFirst().expectEnd(Duration.ofSeconds(2));
            for (var stream : streams.subList(1, streams.size())) {
                assertThat(stream.next().comment()).isEqualTo(" ping");
            }
            assertThat(unrelated.next().comment()).isEqualTo(" ping");
        } finally {
            for (var stream : streams) {
                stream.close();
            }
        }
    }

    @Test
    void sendsCommentHeartbeatsAndClosesAtTheConfiguredLifetime() throws Exception {
        var fixture = fixture("heartbeat");
        long startedAt = System.nanoTime();
        try (var stream = open(fixture.owner(), fixture.board())) {
            var heartbeat = stream.next();
            assertThat(heartbeat.comment()).isEqualTo(" ping");
            assertThat(heartbeat.event()).isNull();
            assertThat(heartbeat.data()).isNull();
            stream.expectEnd(Duration.ofSeconds(10));
            assertThat(Duration.ofNanos(System.nanoTime() - startedAt)).isGreaterThanOrEqualTo(Duration.ofSeconds(5));
        }
        try (var reconnected = open(fixture.owner(), fixture.board())) {
            assertThat(reconnected.next().comment()).isEqualTo(" ping");
        }
    }

    private Fixture fixture(String suffix) throws Exception {
        var owner = login("sse-" + suffix);
        var teamId = teams.createTeam(owner.id, "Team " + suffix).id();
        var board = boards.createBoard(owner.id, teamId, "Board " + suffix, null);
        var done = board.statuses().stream().filter(status -> status.category() == StatusCategory.DONE)
                .findFirst().orElseThrow().id();
        return new Fixture(owner, teamId, board.board().id(), done);
    }

    private Browser member(Fixture fixture, String name) throws Exception {
        var browser = login(name);
        addMember(fixture, browser);
        return browser;
    }

    private void addMember(Fixture fixture, Browser browser) {
        database.sql("""
                INSERT INTO team_members (team_id, user_id, role, joined_at)
                VALUES (:team, :user, 'MEMBER', CURRENT_TIMESTAMP)
                """).param("team", fixture.team()).param("user", browser.id.value()).update();
    }

    private UUID create(Fixture fixture, String title, UUID parent) {
        return tasks.createTask(fixture.owner().id, fixture.board(), new CreateTask(title, null, null, null,
                null, null, List.of(), parent, List.of())).task().id();
    }

    private void rename(UserId actor, UUID taskId, String name, long version) {
        tasks.updateTask(actor, taskId, new UpdateTask(name, FieldPatch.absent(), null, FieldPatch.absent(),
                FieldPatch.absent(), null, version));
    }

    private Browser login(String name) throws Exception {
        var browser = new Browser();
        browser.client.send(request("/api/me").GET().build(), HttpResponse.BodyHandlers.ofString());
        String csrf = browser.cookies.getCookieStore().getCookies().stream()
                .filter(cookie -> cookie.getName().equals("XSRF-TOKEN")).findFirst().map(HttpCookie::getValue).orElseThrow();
        var input = json.writeValueAsString(Map.of("email", name + "@example.test", "name", name));
        var response = browser.client.send(request("/api/dev/login").header("X-XSRF-TOKEN", csrf)
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(input)).build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        browser.id = new UserId(UUID.fromString(json.readTree(response.body()).path("id").asString()));
        return browser;
    }

    private EventStream open(Browser browser, UUID boardId) throws Exception {
        var response = browser.client.send(streamRequest(boardId), HttpResponse.BodyHandlers.ofInputStream());
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Content-Type").orElseThrow()).startsWith("text/event-stream");
        assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-cache");
        assertThat(response.headers().firstValue("X-Accel-Buffering")).hasValue("no");
        var stream = new EventStream(response.body());
        try {
            assertThat(stream.next()).isEqualTo(new Frame("ready", "{}", null, false));
            return stream;
        } catch (RuntimeException | AssertionError failure) {
            stream.close();
            throw failure;
        }
    }

    private void problem(Browser browser, UUID boardId, int status, String code) throws Exception {
        var response = browser.client.send(streamRequest(boardId), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/problem+json");
        assertThat(json.readTree(response.body()).path("code").asString()).isEqualTo(code);
    }

    private HttpRequest streamRequest(UUID boardId) {
        return request("/api/boards/" + boardId + "/events").header("Accept", "text/event-stream").GET().build();
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(10));
    }

    private static void assertTask(JsonNode data, UUID taskId, UserId actor) {
        assertThat(data.path("taskId").asString()).isEqualTo(taskId.toString());
        assertThat(data.path("actorId").asString()).isEqualTo(actor.value().toString());
    }

    private static void assertBoard(JsonNode data, Fixture fixture) {
        assertThat(data.path("boardId").asString()).isEqualTo(fixture.board().toString());
        assertThat(data.path("actorId").asString()).isEqualTo(fixture.owner().id.value().toString());
    }

    private static final class Browser {
        private final CookieManager cookies = new CookieManager();
        private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .cookieHandler(cookies).build();
        private UserId id;
    }

    private record Fixture(Browser owner, UUID team, UUID board, UUID done) {
    }

    private record Frame(String event, String data, String comment, boolean end) {
    }

    private final class EventStream implements AutoCloseable {

        private final InputStream input;
        private final LinkedBlockingQueue<Frame> frames = new LinkedBlockingQueue<>();

        private EventStream(InputStream input) {
            this.input = input;
            Thread.startVirtualThread(this::read);
        }

        private void read() {
            try (var lines = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
                String event = null;
                String data = null;
                String comment = null;
                for (String line; (line = lines.readLine()) != null; ) {
                    if (line.isEmpty()) {
                        frames.add(new Frame(event, data, comment, false));
                        event = null;
                        data = null;
                        comment = null;
                    } else if (line.startsWith("event:")) {
                        event = line.substring("event:".length()).stripLeading();
                    } else if (line.startsWith("data:")) {
                        data = line.substring("data:".length()).stripLeading();
                    } else if (line.startsWith(":")) {
                        comment = line.substring(1);
                    }
                }
            } catch (IOException ignored) {
                // The client may cancel the request while the reader is waiting.
            } finally {
                frames.add(new Frame(null, null, null, true));
            }
        }

        private Frame next() {
            var frame = poll(Duration.ofSeconds(3));
            assertThat(frame).as("next SSE frame").isNotNull();
            return frame;
        }

        private JsonNode notice(String type) {
            Frame frame;
            do {
                frame = next();
            } while (frame.comment() != null);
            assertThat(frame.event()).isEqualTo(type);
            return json.readTree(frame.data());
        }

        private void expectQuiet(Duration duration) {
            long end = System.nanoTime() + duration.toNanos();
            long remaining;
            while ((remaining = end - System.nanoTime()) > 0) {
                var frame = poll(Duration.ofNanos(remaining));
                if (frame == null) {
                    return;
                }
                assertThat(frame.comment()).as("only heartbeat is allowed: %s", frame).isEqualTo(" ping");
            }
        }

        private void expectEnd(Duration timeout) {
            long end = System.nanoTime() + timeout.toNanos();
            while (true) {
                long remaining = Math.max(0, end - System.nanoTime());
                var frame = poll(Duration.ofNanos(remaining));
                assertThat(frame).as("stream should end").isNotNull();
                if (frame.end()) {
                    return;
                }
                assertThat(frame.comment()).as("stream is closing: %s", frame).isEqualTo(" ping");
            }
        }

        private Frame poll(Duration timeout) {
            try {
                return frames.poll(timeout.toNanos(), TimeUnit.NANOSECONDS);
            } catch (InterruptedException failure) {
                Thread.currentThread().interrupt();
                throw new AssertionError("Interrupted while waiting for SSE", failure);
            }
        }

        @Override
        public void close() throws IOException {
            input.close();
        }
    }
}
