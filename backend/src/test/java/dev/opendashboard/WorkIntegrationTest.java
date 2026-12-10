package dev.opendashboard;

import dev.opendashboard.shared.FractionalIndex;
import dev.opendashboard.task.AttachmentAdded;
import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.CommentAdded;
import dev.opendashboard.task.CommentDeleted;
import dev.opendashboard.task.CommentEdited;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskCreated;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.TaskMoved;
import dev.opendashboard.task.domain.port.out.FileStorage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import javax.sql.DataSource;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import static java.util.concurrent.Executors.newFixedThreadPool;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET="})
class WorkIntegrationTest extends PostgresIntegrationTest {

    @TempDir
    static Path attachmentDirectory;

    @DynamicPropertySource
    static void attachments(DynamicPropertyRegistry registry) {
        registry.add("ATTACHMENTS_DIR", () -> attachmentDirectory.toString());
    }

    @LocalServerPort
    private int port;

    @Autowired
    private JsonMapper json;

    @Autowired
    private JdbcClient database;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private TaskEvents events;

    @MockitoSpyBean
    private FileStorage storage;

    @Test
    void hidesEveryBoardStatusLabelAndTaskRouteFromOtherTeams() throws Exception {
        var owner = login("isolation-owner", "en");
        var outsider = login("isolation-outsider", "en");
        String team = createTeam(owner);
        createTeam(outsider);
        var board = createBoard(owner, team, "Private work");
        String boardPath = boardPath(id(board));
        String status = id(board.path("statuses").get(0));
        String statusPath = "/api/statuses/" + status;
        String label = id(createLabel(owner, boardPath, "Private label", "indigo"));
        String labelPath = "/api/labels/" + label;
        String taskPath = taskPath(id(createTask(owner, boardPath, Map.of("title", "Private task"))));
        String teamBoards = "/api/teams/" + team + "/boards";

        hidden(outsider.get(teamBoards));
        hidden(outsider.write("POST", teamBoards, Map.of("name", "Forbidden")));
        hidden(outsider.get(boardPath));
        hidden(outsider.write("PATCH", boardPath, Map.of("name", "Forbidden", "version", 0)));
        hidden(outsider.write("DELETE", boardPath, null));
        hidden(outsider.write("POST", boardPath + "/statuses", Map.of("name", "Forbidden", "category", "DONE")));
        hidden(outsider.write("PUT", boardPath + "/status-order", Map.of("statusIds", ids(board.path("statuses")))));
        hidden(outsider.write("PATCH", statusPath, Map.of("name", "Forbidden", "version", 0)));
        hidden(outsider.write("DELETE", statusPath, null));
        hidden(outsider.get(boardPath + "/labels"));
        hidden(outsider.write("POST", boardPath + "/labels", Map.of("name", "Forbidden", "color", "red")));
        hidden(outsider.write("PATCH", labelPath, Map.of("name", "Forbidden")));
        hidden(outsider.write("DELETE", labelPath, null));
        hidden(outsider.get(boardPath + "/tasks"));
        hidden(outsider.write("POST", boardPath + "/tasks", Map.of("title", "Forbidden")));
        hidden(outsider.get(taskPath));
        hidden(outsider.write("PATCH", taskPath, Map.of("title", "Forbidden", "version", 0)));
        hidden(outsider.write("POST", taskPath + "/move", Map.of("statusId", status)));
        hidden(outsider.write("DELETE", taskPath, null));
    }

    @Test
    void onlyManagersDeleteBoardsAndOnlyManagersOrCreatorsDeleteTasks() throws Exception {
        var owner = login("permissions-owner", "en");
        var admin = login("permissions-admin", "en");
        var member = login("permissions-member", "pt-BR");
        var peer = login("permissions-peer", "en");
        String team = createTeam(owner);
        addMember(team, admin, "ADMIN");
        addMember(team, member, "MEMBER");
        addMember(team, peer, "MEMBER");

        var board = createBoard(member, team, "Colaboração");
        String boardPath = boardPath(id(board));
        assertThat(values(board.path("statuses"), "name")).containsExactly("A fazer", "Em andamento", "Concluído");
        assertThat(values(createBoard(owner, team, "English").path("statuses"), "name"))
                .containsExactly("To do", "In progress", "Done");

        String ownTask = taskPath(id(createTask(member, boardPath, Map.of("title", "Made by member"))));
        String peerTask = taskPath(id(createTask(peer, boardPath, Map.of("title", "Made by peer"))));
        String ownerTask = taskPath(id(createTask(owner, boardPath, Map.of("title", "Made by owner"))));

        problem(member.write("DELETE", boardPath, null), 403, "auth.forbidden");
        problem(peer.write("DELETE", ownTask, null), 403, "auth.forbidden");
        empty(member.write("DELETE", ownTask, null));
        empty(admin.write("DELETE", peerTask, null));
        empty(admin.write("DELETE", boardPath, null));
        hidden(owner.get(ownerTask));
        hidden(admin.get(boardPath));
        assertThat(events.of(TaskDeleted.class).stream().map(event -> taskPath(event.taskId().toString())).toList())
                .contains(ownerTask);
    }

    @Test
    void rechecksTheActorRoleAfterWaitingForTheBoardLock() throws Exception {
        var owner = login("lock-owner", "en");
        var admin = login("lock-admin", "en");
        String team = createTeam(owner);
        addMember(team, admin, "ADMIN");
        String board = id(createBoard(owner, team, "Locked"));

        try (var executor = newFixedThreadPool(1); var lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            int holder;
            try (var statement = lock.createStatement(); var row = statement.executeQuery("SELECT pg_backend_pid()")) {
                row.next();
                holder = row.getInt(1);
            }
            try (var statement = lock.prepareStatement("SELECT id FROM boards WHERE id = ? FOR UPDATE")) {
                statement.setObject(1, UUID.fromString(board));
                statement.execute();
            }

            var request = executor.submit(() -> admin.write("DELETE", boardPath(board), null));
            await().atMost(Duration.ofSeconds(5)).until(() -> database.sql("""
                    SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE :holder = ANY (pg_blocking_pids(pid)))
                    """).param("holder", holder).query(Boolean.class).single());

            try (var demote = lock.prepareStatement("UPDATE team_members SET role = 'MEMBER' WHERE team_id = ? AND user_id = ?")) {
                demote.setObject(1, UUID.fromString(team));
                demote.setObject(2, UUID.fromString(admin.id));
                demote.executeUpdate();
            }
            lock.commit();
            problem(request.get(), 403, "auth.forbidden");
        }
        body(owner.get(boardPath(board)), 200);
    }

    @Test
    void updatesBoardAndStatusesWithVersionsAndValidatesCompleteStatusOrders() throws Exception {
        var owner = login("statuses-owner", "en");
        String team = createTeam(owner);
        var board = body(owner.write("POST", "/api/teams/" + team + "/boards",
                Map.of("name", "Iteration", "description", "Keep until cleared")), 201);
        String path = boardPath(id(board));
        var unchanged = body(owner.write("PATCH", path, Map.of("version", 0, "name", "Iteration 2")), 200);
        assertThat(unchanged.path("description").asString()).isEqualTo("Keep until cleared");
        var clear = new HashMap<String, Object>();
        clear.put("version", unchanged.path("version").asLong());
        clear.put("description", null);
        var cleared = body(owner.write("PATCH", path, clear), 200);
        assertThat(cleared.path("description").isNull()).isTrue();
        assertThat(body(owner.write("PATCH", path, Map.of("version", cleared.path("version").asLong())), 200))
                .isEqualTo(cleared);
        problem(owner.write("PATCH", path, Map.of("version", 0, "name", "Stale")), 409, "resource.version_conflict");

        var statuses = ids(board.path("statuses"));
        String oldTodo = statuses.get(0);
        String oldDone = statuses.get(2);
        problem(owner.write("POST", path + "/statuses", Map.of("name", "Invalid category", "category", 0)),
                400, "request.invalid");
        var extra = body(owner.write("POST", path + "/statuses", Map.of("name", "Review", "category", "IN_PROGRESS")), 201);
        String extraId = id(extra);
        assertThat(extra.path("position").asString()).isGreaterThan(board.path("statuses").get(2).path("position").asString());

        var updatedStatus = body(owner.write("PATCH", "/api/statuses/" + extraId,
                Map.of("name", "Validated", "category", "DONE", "version", 0)), 200);
        assertThat(updatedStatus.path("name").asString()).isEqualTo("Validated");
        assertThat(updatedStatus.path("category").asString()).isEqualTo("DONE");
        problem(owner.write("PATCH", "/api/statuses/" + extraId, Map.of("version", 0, "name", "Stale")),
                409, "resource.version_conflict");

        var otherBoard = createBoard(owner, team, "Other board");
        problem(owner.write("PUT", path + "/status-order", Map.of("statusIds", statuses)), 400, "status.order_mismatch");
        problem(owner.write("PUT", path + "/status-order",
                Map.of("statusIds", List.of(oldTodo, oldTodo, oldDone, extraId))), 400, "status.order_mismatch");
        problem(owner.write("PUT", path + "/status-order", Map.of("statusIds",
                List.of(oldTodo, statuses.get(1), oldDone, id(otherBoard.path("statuses").get(0))))),
                400, "status.order_mismatch");

        var order = List.of(extraId, oldDone, oldTodo, statuses.get(1));
        var sorted = body(owner.write("PUT", path + "/status-order", Map.of("statusIds", order)), 200);
        assertThat(ids(sorted)).isEqualTo(order);
        assertThat(values(sorted, "position")).isSorted().doesNotHaveDuplicates();
        var task = createTask(owner, path, Map.of("title", "It uses the first column"));
        assertThat(task.path("statusId").asString()).isEqualTo(extraId);
        problem(owner.write("DELETE", "/api/statuses/" + extraId, null), 409, "status.not_empty");
        for (String statusId : statuses) {
            empty(owner.write("DELETE", "/api/statuses/" + statusId, null));
        }
        empty(owner.write("DELETE", taskPath(id(task)), null));
        problem(owner.write("DELETE", "/api/statuses/" + extraId, null), 409, "board.last_status");
    }

    @Test
    void enforcesBoardScopedLabelNamesAndClearsAssignmentsOnDelete() throws Exception {
        var owner = login("labels-owner", "en");
        String team = createTeam(owner);
        String board = boardPath(id(createBoard(owner, team, "Labels")));
        String other = boardPath(id(createBoard(owner, team, "Other labels")));
        String important = id(createLabel(owner, board, "Important", "red"));
        String temporary = id(createLabel(owner, board, "Temporary", "orange"));
        String foreign = id(createLabel(owner, other, "IMPORTANT", "red"));
        problem(owner.write("POST", board + "/labels", Map.of("name", " important ", "color", "yellow")),
                409, "label.duplicate_name");
        problem(owner.write("PATCH", "/api/labels/" + temporary, Map.of("name", "IMPORTANT")),
                409, "label.duplicate_name");
        var updated = body(owner.write("PATCH", "/api/labels/" + important, Map.of("name", "important", "color", "teal")),
                200);
        assertThat(updated.path("color").asString()).isEqualTo("teal");
        assertThat(body(owner.get(board + "/labels"), 200)).hasSize(2);

        problem(owner.write("POST", board + "/tasks", Map.of("title", "Foreign label", "labelIds", List.of(foreign))),
                400, "task.label_not_in_board");
        var task = createTask(owner, board, Map.of("title", "Labeled task", "labelIds", List.of(important, important)));
        String path = taskPath(id(task));
        assertThat(task.path("labels")).containsExactly(updated);
        empty(owner.write("DELETE", "/api/labels/" + important, null));
        var refreshed = body(owner.get(path), 200);
        assertThat(refreshed.path("labels")).isEmpty();
        assertThat(refreshed.path("version").asLong()).isEqualTo(task.path("version").asLong() + 1);
        var changes = events.of(TaskChanged.class).stream().filter(event -> event.taskId().toString().equals(id(task)))
                .flatMap(event -> event.changes().stream()).toList();
        assertThat(changes).containsExactly(new TaskChanged.Change("labelIds", List.of(UUID.fromString(important)), List.of()));
        problem(owner.write("PATCH", path, Map.of("title", "Stale", "version", task.path("version").asLong())),
                409, "task.version_conflict");
    }

    @Test
    void patchesOmittedAndNullFieldsIndependentlyAndPublishesTaskChanges() throws Exception {
        var owner = login("patch-owner", "en");
        var outsider = login("patch-outsider", "en");
        String board = boardPath(id(createBoard(owner, createTeam(owner), "Patch")));
        String label = id(createLabel(owner, board, "Planning", "blue"));

        problem(owner.write("POST", board + "/tasks", Map.of("title", "Invalid assignee", "assigneeId", outsider.id)),
                400, "task.assignee_not_member");
        problem(owner.write("POST", board + "/tasks", Map.of("title", "Invalid priority", "priority", 0)),
                400, "request.invalid");
        var created = createTask(owner, board, Map.of("title", "Initial", "description", "**Markdown**",
                "assigneeId", owner.id, "dueDate", "2026-12-28", "labelIds", List.of(label)));
        String taskId = id(created);
        String path = taskPath(taskId);
        assertThat(created.path("number").asLong()).isEqualTo(1);
        assertThat(created.path("priority").asString()).isEqualTo("MEDIUM");
        assertThat(created.path("creator").path("id").asString()).isEqualTo(owner.id);
        var renamed = body(owner.write("PATCH", path, Map.of("title", "Updated", "version", 0)), 200);
        assertThat(renamed.path("description").asString()).isEqualTo("**Markdown**");
        assertThat(renamed.path("assignee").path("id").asString()).isEqualTo(owner.id);
        assertThat(renamed.path("dueDate").asString()).isEqualTo("2026-12-28");
        assertThat(ids(renamed.path("labels"))).containsExactly(label);
        long version = renamed.path("version").asLong();
        assertThat(version).isEqualTo(1);
        problem(owner.write("PATCH", path, Map.of("assigneeId", outsider.id, "version", version)),
                400, "task.assignee_not_member");
        problem(owner.write("PATCH", path, "{\"title\":null,\"version\":1}"), 400, "request.invalid");
        problem(owner.write("PATCH", path, Map.of("title", "Stale", "version", 0)), 409, "task.version_conflict");

        var cleared = body(owner.write("PATCH", path, """
                {"description":null,"assigneeId":null,"dueDate":null,"labelIds":[],"version":1}
                """), 200);
        assertThat(cleared.path("title").asString()).isEqualTo("Updated");
        assertThat(cleared.path("description").isNull()).isTrue();
        assertThat(cleared.path("assignee").isNull()).isTrue();
        assertThat(cleared.path("dueDate").isNull()).isTrue();
        assertThat(cleared.path("labels")).isEmpty();
        assertThat(cleared.path("version").asLong()).isEqualTo(2);
        assertThat(body(owner.get(path), 200)).isEqualTo(cleared);

        UUID id = UUID.fromString(taskId);
        assertThat(events.of(TaskCreated.class).stream().filter(event -> event.taskId().equals(id)).toList()).hasSize(1);
        var changes = events.of(TaskChanged.class).stream().filter(event -> event.taskId().equals(id)).toList();
        assertThat(changes).hasSize(2);
        assertThat(changes.get(0).changes()).containsExactly(new TaskChanged.Change("title", "Initial", "Updated"));
        assertThat(changes.get(1).changes()).containsExactly(
                new TaskChanged.Change("description", "**Markdown**", null),
                new TaskChanged.Change("assigneeId", UUID.fromString(owner.id), null),
                new TaskChanged.Change("dueDate", java.time.LocalDate.parse("2026-12-28"), null),
                new TaskChanged.Change("labelIds", List.of(UUID.fromString(label)), List.of()));
        empty(owner.write("DELETE", path, null));
        assertThat(events.of(TaskDeleted.class).stream().filter(event -> event.taskId().equals(id)).toList()).hasSize(1);
    }

    @Test
    void movesBetweenAndWithinColumnsAndRejectsUnusableNeighbors() throws Exception {
        var owner = login("move-owner", "en");
        var board = createBoard(owner, createTeam(owner), "Moves");
        String path = boardPath(id(board));
        var columns = ids(board.path("statuses"));
        String first = id(createTask(owner, path, Map.of("title", "First")));
        String middle = id(createTask(owner, path, Map.of("title", "Middle")));
        String last = id(createTask(owner, path, Map.of("title", "Last")));
        assertThat(ids(body(owner.get(path + "/tasks"), 200))).containsExactly(first, middle, last);

        var reordered = move(owner, last, columns.get(0), first, middle);
        assertThat(ids(body(owner.get(path + "/tasks"), 200))).containsExactly(first, last, middle);
        assertThat(reordered.path("version").asLong()).isEqualTo(1);
        var moved = move(owner, last, columns.get(1), null, null);
        assertThat(moved.path("statusId").asString()).isEqualTo(columns.get(1));
        assertThat(moved.path("version").asLong()).isEqualTo(2);
        assertThat(events.of(TaskMoved.class).stream().filter(event -> event.taskId().toString().equals(last)).toList())
                .hasSize(2);
        assertThat(events.of(TaskChanged.class).stream().filter(event -> event.taskId().toString().equals(last))
                .flatMap(event -> event.changes().stream()).toList())
                .contains(new TaskChanged.Change("statusId", UUID.fromString(columns.get(0)), UUID.fromString(columns.get(1))));
        problem(owner.write("PATCH", taskPath(last), Map.of("title", "Stale", "version", 1)),
                409, "task.version_conflict");

        var otherBoard = createBoard(owner, board.path("teamId").asString(), "Other");
        String foreignStatus = id(otherBoard.path("statuses").get(0));
        String foreignTask = id(createTask(owner, boardPath(id(otherBoard)), Map.of("title", "Foreign")));
        invalidMove(owner, last, Map.of("statusId", foreignStatus));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "afterTaskId", foreignTask));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "beforeTaskId", foreignTask));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "afterTaskId", last));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "beforeTaskId", last));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "afterTaskId", middle, "beforeTaskId", first));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "afterTaskId", first));
        invalidMove(owner, last, Map.of("statusId", columns.get(0), "beforeTaskId", middle));
        invalidMove(owner, first, Map.of("statusId", columns.get(1), "beforeTaskId", middle));

        move(owner, middle, columns.get(1), null, last);
        move(owner, first, columns.get(1), last, null);
        assertThat(ids(body(owner.get(path + "/tasks"), 200))).containsExactly(middle, last, first);
        invalidMove(owner, first, Map.of("statusId", columns.get(1), "afterTaskId", middle));
        move(owner, middle, columns.get(1), null, null);
        assertThat(ids(body(owner.get(path + "/tasks"), 200))).containsExactly(last, first, middle);
    }

    @Test
    void combinesFiltersAndReturnsStatusThenTaskOrder() throws Exception {
        var owner = login("filters-owner", "en");
        var board = createBoard(owner, createTeam(owner), "Filters");
        String path = boardPath(id(board));
        var columns = ids(board.path("statuses"));
        String red = id(createLabel(owner, path, "Red item", "red"));
        String blue = id(createLabel(owner, path, "Blue item", "blue"));
        String goodProgress = id(createTask(owner, path, Map.of("title", "In progress", "description", "alpha% marker",
                "statusId", columns.get(1), "priority", "URGENT", "labelIds", List.of(blue), "assigneeId", owner.id,
                "dueDate", "2026-12-12")));
        String goodTodo = id(createTask(owner, path, Map.of("title", "ALPHA", "priority", "HIGH", "labelIds", List.of(red),
                "assigneeId", owner.id, "dueDate", "2026-12-11")));
        String unassigned = id(createTask(owner, path, Map.of("title", "Unassigned Alpha", "priority", "HIGH",
                "labelIds", List.of(red), "dueDate", "2026-12-12")));
        String boundary = id(createTask(owner, path, Map.of("title", "Alpha boundary", "priority", "URGENT",
                "labelIds", List.of(blue), "assigneeId", owner.id, "dueDate", "2026-12-20")));
        String afterBoundary = id(createTask(owner, path, Map.of("title", "Alpha after cutoff", "priority", "URGENT",
                "labelIds", List.of(blue), "assigneeId", owner.id, "dueDate", "2026-12-21")));
        String withoutDueDate = id(createTask(owner, path, Map.of("title", "Alpha without due date", "priority", "URGENT",
                "labelIds", List.of(blue), "assigneeId", owner.id)));
        createTask(owner, path, Map.of("title", "Alpha unlabeled", "priority", "HIGH", "assigneeId", owner.id,
                "dueDate", "2026-12-11"));
        createTask(owner, path, Map.of("title", "Alpha done", "priority", "HIGH", "labelIds", List.of(red),
                "assigneeId", owner.id, "dueDate", "2026-12-11", "statusId", columns.get(2)));

        String query = "?status=" + columns.get(0) + "&status=" + columns.get(1)
                + "&assignee=me&priority=URGENT&priority=HIGH&label=" + red + "&label=" + blue
                + "&dueBy=2026-12-20&q=AlPhA";
        var result = body(owner.get(path + "/tasks" + query), 200);
        assertThat(ids(result)).containsExactly(goodTodo, boundary, goodProgress);
        assertThat(ids(body(owner.get(path + "/tasks" + query.replace("assignee=me", "assignee=" + owner.id)), 200)))
                .containsExactly(goodTodo, boundary, goodProgress);
        assertThat(ids(body(owner.get(path + "/tasks?dueBy=2026-12-20"), 200)))
                .contains(boundary).doesNotContain(afterBoundary, withoutDueDate);
        assertThat(ids(body(owner.get(path + "/tasks?assignee=none"), 200))).containsExactly(unassigned);
        assertThat(ids(body(owner.get(path + "/tasks?q=alpha%25"), 200))).containsExactly(goodProgress);
        assertThat(result.get(0).has("description")).isFalse();
        assertThat(result.get(0).has("creatorId")).isTrue();

        String punctuation = id(createTask(owner, path, Map.of("title", "Pair_One!")));
        createTask(owner, path, Map.of("title", "PairXOne!"));
        createTask(owner, path, Map.of("title", "Pair_One"));
        assertThat(ids(body(owner.get(path + "/tasks?q=pair_one%21"), 200))).containsExactly(punctuation);
    }

    @Test
    void givesConcurrentCreationsDistinctSequentialNumbersAndRebalancesLongKeys() throws Exception {
        var owner = login("number-owner", "en");
        String team = createTeam(owner);
        String boardId = id(createBoard(owner, team, "Concurrent"));
        String path = boardPath(boardId);
        var start = new CountDownLatch(1);
        var requests = new ArrayList<Future<JsonNode>>();
        try (var executor = newFixedThreadPool(8)) {
            for (int i = 0; i < 8; i++) {
                String title = "Concurrent " + i;
                requests.add(executor.submit(() -> {
                    start.await();
                    return createTask(owner, path, Map.of("title", title));
                }));
            }
            start.countDown();
            var numbers = new ArrayList<Long>();
            for (var request : requests) {
                numbers.add(request.get().path("number").asLong());
            }
            assertThat(numbers).containsExactlyInAnyOrder(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L);
        }
        var ordered = body(owner.get(path + "/tasks"), 200);
        assertThat(values(ordered, "position")).isSorted().doesNotHaveDuplicates();
        assertThat(body(owner.get("/api/teams/" + team + "/boards"), 200).get(0).path("taskCount").asLong())
                .isEqualTo(8);

        String last = id(ordered.get(7));
        database.sql("UPDATE tasks SET position = :position WHERE id = :id")
                .param("position", "z".repeat(FractionalIndex.MAX_LENGTH))
                .param("id", UUID.fromString(last)).update();
        assertThat(createTask(owner, path, Map.of("title", "Rebalances")).path("number").asLong()).isEqualTo(9);
        var rebalanced = body(owner.get(path + "/tasks"), 200);
        assertThat(ids(rebalanced).subList(0, 8)).containsExactlyElementsOf(ids(ordered));
        assertThat(values(rebalanced, "position")).isSorted().doesNotHaveDuplicates()
                .allMatch(key -> key.length() <= 6);

        String separate = boardPath(id(createBoard(owner, team, "Independent")));
        assertThat(createTask(owner, separate, Map.of("title", "First")).path("number").asLong()).isEqualTo(1);
    }

    @Test
    void hidesEachNewTaskDetailRouteFromOtherTeams() throws Exception {
        var owner = login("detail-owner", "en");
        var outsider = login("detail-outsider", "en");
        createTeam(outsider);
        String boardPath = boardPath(id(createBoard(owner, createTeam(owner), "Private details")));
        String path = taskPath(id(createTask(owner, boardPath, Map.of("title", "Private task"))));
        String comment = "/api/comments/" + id(body(owner.write("POST", path + "/comments", Map.of("body", "Private")), 201));
        String attachment = "/api/attachments/" + id(body(owner.upload(path, "private.txt", "text/plain", new byte[]{42}), 201));

        hidden(outsider.get(path + "/subtasks"));
        hidden(outsider.get(path + "/comments"));
        hidden(outsider.write("POST", path + "/comments", Map.of("body", "Forbidden")));
        hidden(outsider.write("POST", path + "/comments", "{"));
        hidden(outsider.write("PATCH", comment, Map.of("body", "Forbidden", "version", 0)));
        hidden(outsider.write("PATCH", comment, Map.of("body", " ", "version", 0)));
        hidden(outsider.write("DELETE", comment, null));
        hidden(outsider.get(path + "/attachments"));
        hidden(outsider.upload(path, "blocked.txt", "text/plain", new byte[]{42}));
        byte[] oversized = new byte[25 * 1024 * 1024 + 1];
        hidden(outsider.upload(path, "large.txt", "text/plain", oversized));
        hidden(outsider.upload(path, "large.txt", "text/plain", oversized, true, true));
        hidden(outsider.get(attachment + "/content"));
        hidden(outsider.write("DELETE", attachment, null));
        hidden(outsider.get(path + "/history"));
    }

    @Test
    void createsOneLevelOfSubtasksCountsProgressAndCascadesFiles() throws Exception {
        var owner = login("subtasks-owner", "en");
        String team = createTeam(owner);
        var board = createBoard(owner, team, "Subtasks");
        String boardPath = boardPath(id(board));
        var parentTask = createTask(owner, boardPath, Map.of("title", "Parent"));
        assertThat(parentTask.path("parentNumber").isNull()).isTrue();
        String parent = id(parentTask);
        String parentPath = taskPath(parent);
        String doneStatus = id(board.path("statuses").get(2));
        String existing = id(createTask(owner, boardPath, Map.of("title", "Already done", "statusId", doneStatus)));
        var first = createTask(owner, boardPath, Map.of("title", "First", "parentId", parent));
        var second = createTask(owner, boardPath, Map.of("title", "Second", "parentId", parent));
        String firstId = id(first);
        String secondId = id(second);
        assertThat(first.path("parentId").asString()).isEqualTo(parent);
        assertThat(id(first.path("parent"))).isEqualTo(parent);
        assertThat(first.path("parent").path("title").asString()).isEqualTo("Parent");
        assertThat(first.path("parent").path("number").asLong()).isEqualTo(1);
        assertThat(first.path("parentNumber").asLong()).isEqualTo(parentTask.path("number").asLong());
        assertThat(ids(body(owner.get(parentPath + "/subtasks"), 200))).containsExactly(firstId, secondId);

        for (String invalidParent : List.of(firstId, UUID.randomUUID().toString(),
                id(createTask(owner, boardPath(id(createBoard(owner, team, "Separate board"))), Map.of("title", "Other"))))) {
            problem(owner.write("POST", boardPath + "/tasks", Map.of("title", "Invalid", "parentId", invalidParent)),
                    400, "task.invalid_parent");
        }

        move(owner, firstId, doneStatus, null, null);
        var doneTasks = body(owner.get(boardPath + "/tasks?status=" + doneStatus), 200);
        assertThat(ids(doneTasks)).containsExactly(existing, firstId);
        assertThat(doneTasks.get(0).path("parentNumber").isNull()).isTrue();
        assertThat(doneTasks.get(1).path("parentNumber").asLong()).isEqualTo(parentTask.path("number").asLong());
        var attachment = body(owner.upload(taskPath(firstId), "child.txt", "text/plain", new byte[]{42}), 201);
        body(owner.write("POST", parentPath + "/comments", Map.of("body", "Progress")), 201);
        var summary = body(owner.get(boardPath + "/tasks?status=" + id(board.path("statuses").get(0))), 200).get(0);
        assertThat(id(summary)).isEqualTo(parent);
        assertThat(summary.path("subtaskCount").asLong()).isEqualTo(2);
        assertThat(summary.path("subtaskDoneCount").asLong()).isEqualTo(1);
        assertThat(summary.path("commentCount").asLong()).isEqualTo(1);
        assertThat(body(owner.get(parentPath), 200).path("subtaskDoneCount").asLong()).isEqualTo(1);
        assertThat(body(owner.get(parentPath + "/subtasks"), 200).get(0).path("attachmentCount").asLong()).isEqualTo(1);
        assertThat(storedFile(firstId, id(attachment))).exists();

        empty(owner.write("DELETE", parentPath, null));
        hidden(owner.get(taskPath(firstId)));
        hidden(owner.get(taskPath(secondId)));
        assertThat(events.of(TaskDeleted.class).stream().filter(event -> event.boardId().toString().equals(id(board)))
                .map(event -> event.taskId().toString()).toList()).containsExactlyInAnyOrder(parent, firstId, secondId);
        await().untilAsserted(() -> assertThat(storedFile(firstId, id(attachment)).getParent()).doesNotExist());
    }

    @Test
    void validatesCommentsEnforcesPermissionsAndPublishesChanges() throws Exception {
        var owner = login("comments-owner", "en");
        var member = login("comments-author", "en");
        var peer = login("comments-peer", "en");
        var admin = login("comments-admin", "en");
        String team = createTeam(owner);
        addMember(team, member, "MEMBER");
        addMember(team, peer, "MEMBER");
        addMember(team, admin, "ADMIN");
        String board = id(createBoard(owner, team, "Comments"));
        String taskId = id(createTask(owner, boardPath(board), Map.of("title", "Discussion")));
        String path = taskPath(taskId);
        problem(member.write("POST", path + "/comments", Map.of("body", " \t\n")), 400, "request.validation_failed");
        problem(member.write("POST", path + "/comments", Map.of("body", "x".repeat(10001))), 400, "request.validation_failed");
        var first = body(member.write("POST", path + "/comments", Map.of("body", "**First**")), 201);
        String emojiBody = "🙂".repeat(10000);
        var second = body(peer.write("POST", path + "/comments", Map.of("body", emojiBody)), 201);
        assertThat(second.path("body").asString()).isEqualTo(emojiBody);
        problem(peer.write("PATCH", "/api/comments/" + id(second), Map.of("body", emojiBody + "🙂", "version", 0)),
                400, "request.validation_failed");
        String commentId = id(first);
        String commentPath = "/api/comments/" + commentId;
        assertThat(ids(body(owner.get(path + "/comments"), 200))).containsExactly(commentId, id(second));
        assertThat(id(first.path("author"))).isEqualTo(member.id);
        assertThat(first.path("editedAt").isNull()).isTrue();

        problem(owner.write("PATCH", commentPath, Map.of("body", "Forbidden", "version", 0)), 403, "auth.forbidden");
        problem(peer.write("DELETE", commentPath, null), 403, "auth.forbidden");
        var edited = body(member.write("PATCH", commentPath, Map.of("body", "Edited", "version", 0)), 200);
        assertThat(edited.path("body").asString()).isEqualTo("Edited");
        assertThat(edited.path("version").asLong()).isEqualTo(1);
        assertThat(edited.path("editedAt").asString()).isNotBlank();
        problem(member.write("PATCH", commentPath, Map.of("body", "Stale", "version", 0)), 409, "comment.version_conflict");

        empty(admin.write("DELETE", commentPath, null));
        empty(peer.write("DELETE", "/api/comments/" + id(second), null));
        assertThat(body(owner.get(path + "/comments"), 200).size()).isZero();
        assertThat(values(body(owner.get(path + "/history"), 200), "field")).containsExactly("created");

        UUID id = UUID.fromString(commentId);
        UUID task = UUID.fromString(taskId);
        UUID boardId = UUID.fromString(board);
        assertThat(events.of(CommentAdded.class)).anySatisfy(event -> {
            assertThat(event.commentId()).isEqualTo(id);
            assertThat(event.taskId()).isEqualTo(task);
            assertThat(event.boardId()).isEqualTo(boardId);
            assertThat(event.actorId()).isEqualTo(UUID.fromString(member.id));
            assertThat(event.eventId().version()).isEqualTo(7);
            assertThat(event.excerpt()).isEqualTo("**First**");
            assertThat(event.at().toString()).isEqualTo(first.path("createdAt").asString());
        });
        assertThat(events.of(CommentEdited.class)).anySatisfy(event -> {
            assertThat(new CommentEdited(id, task, boardId, UUID.fromString(member.id), event.at())).isEqualTo(event);
            assertThat(event.at().toString()).isEqualTo(edited.path("editedAt").asString());
        });
        assertThat(events.of(CommentDeleted.class)).anyMatch(event -> event.commentId().equals(id)
                && event.taskId().equals(task) && event.boardId().equals(boardId)
                && event.actorId().equals(UUID.fromString(admin.id)) && event.at() != null);
    }

    @Test
    void sanitizesDownloadsAndRemovesFilesAfterCommit() throws Exception {
        var owner = login("attachments-owner", "en");
        var member = login("attachments-uploader", "en");
        var peer = login("attachments-peer", "en");
        String team = createTeam(owner);
        addMember(team, member, "MEMBER");
        addMember(team, peer, "MEMBER");
        String createdBoardId = id(createBoard(owner, team, "Attachments"));
        String board = boardPath(createdBoardId);
        String task = id(createTask(owner, board, Map.of("title", "Files")));
        String path = taskPath(task);
        byte[] content = "<html><p>attachment</p></html>".getBytes(StandardCharsets.UTF_8);
        problem(member.upload(path, "missing.txt", "text/plain", new byte[0]), 400, "attachment.empty");
        problem(member.upload(path, "large.txt", "text/plain", new byte[25 * 1024 * 1024 + 1]),
                413, "attachment.too_large");
        problem(member.upload(path, "above-request-limit.txt", "text/plain", new byte[28 * 1024 * 1024]),
                413, "attachment.too_large");
        problem(member.upload(path, "no-csrf.txt", "text/plain", content, false), 403, "auth.csrf_invalid");

        var unsafe = body(member.upload(path, "../relatório.html", "text/html", content), 201);
        var plain = body(owner.upload(path, "plain.txt", "text/plain; charset=UTF-8", content), 201);
        String unsafeId = id(unsafe);
        String attachmentPath = "/api/attachments/" + unsafeId;
        assertThat(unsafe.path("fileName").asString()).isEqualTo("relatório.html");
        assertThat(unsafe.path("contentType").asString()).isEqualTo("text/html");
        assertThat(unsafe.path("size").asLong()).isEqualTo(content.length);
        assertThat(id(unsafe.path("uploader"))).isEqualTo(member.id);
        assertThat(ids(body(peer.get(path + "/attachments"), 200))).containsExactly(id(plain), unsafeId);
        assertThat(storedFile(task, unsafeId)).hasBinaryContent(content);

        var downloaded = peer.download(attachmentPath + "/content");
        assertThat(downloaded.statusCode()).isEqualTo(200);
        assertThat(downloaded.body()).isEqualTo(content);
        assertThat(downloaded.headers().firstValue("ETag")).hasValue('"' + unsafeId + '"');
        assertThat(downloaded.headers().allValues("Cache-Control")).containsExactly("private, no-cache");
        assertThat(downloaded.headers().firstValue("Content-Disposition")).hasValueSatisfying(value ->
                assertThat(value).startsWith("attachment;").contains("filename*=UTF-8''relat%C3%B3rio.html"));
        assertThat(downloaded.headers().firstValue("Content-Type")).hasValue("application/octet-stream");
        assertThat(downloaded.headers().firstValue("X-Content-Type-Options")).hasValue("nosniff");
        assertThat(downloaded.headers().firstValue("Content-Security-Policy")).hasValue("sandbox");
        assertThat(peer.download("/api/attachments/" + id(plain) + "/content").headers().firstValue("Content-Type"))
                .hasValue("text/plain");

        problem(peer.write("DELETE", attachmentPath, null), 403, "auth.forbidden");
        assertThat(storedFile(task, unsafeId)).exists();
        empty(owner.write("DELETE", attachmentPath, null));
        hidden(peer.get(attachmentPath + "/content"));
        await().untilAsserted(() -> assertThat(storedFile(task, unsafeId)).doesNotExist());
        var history = body(owner.get(path + "/history"), 200);
        assertThat(values(history, "field")).containsExactly("attachment", "attachment", "attachment", "created");
        assertThat(history.get(0).path("oldValue")).isEqualTo(history.get(2).path("newValue"));
        assertThat(history.get(0).path("oldValue").path("fileName").asString()).isEqualTo("relatório.html");
        assertThat(history.get(0).path("newValue").isNull()).isTrue();
        assertThat(history.get(2).path("oldValue").isNull()).isTrue();

        UUID taskId = UUID.fromString(task);
        UUID boardId = UUID.fromString(createdBoardId);
        UUID attachmentId = UUID.fromString(unsafeId);
        assertThat(events.of(AttachmentAdded.class)).anySatisfy(event -> {
            assertThat(event.attachmentId()).isEqualTo(attachmentId);
            assertThat(event.taskId()).isEqualTo(taskId);
            assertThat(event.boardId()).isEqualTo(boardId);
            assertThat(event.actorId()).isEqualTo(UUID.fromString(member.id));
            assertThat(event.eventId().version()).isEqualTo(7);
            assertThat(event.fileName()).isEqualTo("relatório.html");
            assertThat(event.at().toString()).isEqualTo(unsafe.path("createdAt").asString());
        });
        assertThat(events.of(AttachmentRemoved.class)).anyMatch(event -> event.attachmentId().equals(attachmentId)
                && event.taskId().equals(taskId) && event.boardId().equals(boardId)
                && event.actorId().equals(UUID.fromString(owner.id)) && event.at() != null);
        assertThat(events.of(TaskChanged.class)).noneMatch(event -> event.taskId().equals(taskId));
        String lost = id(body(owner.upload(path, "lost.txt", "text/plain", content), 201));
        Files.delete(storedFile(task, lost));
        hidden(owner.get("/api/attachments/" + lost + "/content"));
        assertThat(storedFile(task, id(plain))).exists();

        empty(owner.write("DELETE", board, null));
        hidden(owner.get("/api/attachments/" + id(plain) + "/content"));
        await().untilAsserted(() -> assertThat(storedFile(task, id(plain)).getParent()).doesNotExist());
    }

    @Test
    void revalidatesAttachmentsAfterCheckingAccessWithoutOpeningStorage() throws Exception {
        var owner = login("attachment-cache-owner", "en");
        var outsider = login("attachment-cache-outsider", "en");
        createTeam(outsider);
        String board = boardPath(id(createBoard(owner, createTeam(owner), "Cache")));
        String task = id(createTask(owner, board, Map.of("title", "Files")));
        byte[] content = {1, 2, 3};
        String attachment = id(body(owner.upload(taskPath(task), "preview.png", "image/png", content), 201));
        String attachmentPath = "/api/attachments/" + attachment;
        String contentPath = attachmentPath + "/content";
        String etag = '"' + attachment + '"';

        for (String validator : List.of(etag, "W/" + etag, "\"different\", W/" + etag, "*")) {
            assertAttachmentNotModified(owner.download(contentPath, validator), etag);
        }
        assertAttachmentNotModified(owner.download(contentPath, "\"different\"", etag), etag);
        assertThat(outsider.download(contentPath, etag).statusCode()).isEqualTo(404);
        assertThat(new Browser("en").download(contentPath, etag).statusCode()).isEqualTo(401);
        String storageKey = "tasks/" + task + "/" + attachment;
        verify(storage, never()).open(storageKey);

        var downloaded = owner.download(contentPath, "\"different\"");
        assertThat(downloaded.statusCode()).isEqualTo(200);
        assertThat(downloaded.body()).isEqualTo(content);
        assertThat(downloaded.headers().firstValue("Content-Type")).hasValue("image/png");
        verify(storage).open(storageKey);

        Files.delete(storedFile(task, attachment));
        assertAttachmentNotModified(owner.download(contentPath, etag), etag);
        verify(storage).open(storageKey);
        hidden(owner.get(contentPath));
        empty(owner.write("DELETE", attachmentPath, null));
        assertThat(owner.download(contentPath, etag).statusCode()).isEqualTo(404);
    }

    private static void assertAttachmentNotModified(HttpResponse<byte[]> response, String etag) {
        assertThat(response.statusCode()).isEqualTo(304);
        assertThat(response.body()).isEmpty();
        assertThat(response.headers().firstValue("ETag")).hasValue(etag);
        assertThat(response.headers().allValues("Cache-Control")).containsExactly("private, no-cache");
    }

    @Test
    void clearsUploadedFileWhenTheTransactionRollsBackAndEnforcesAttachmentLimit() throws Exception {
        var owner = login("attachment-rollback-owner", "en");
        String board = boardPath(id(createBoard(owner, createTeam(owner), "Rollback")));
        String task = id(createTask(owner, board, Map.of("title", "Atomic upload")));
        String path = taskPath(task);
        UUID taskId = UUID.fromString(task);
        events.rollbackOnAttachmentChange.add(taskId);
        problem(owner.upload(path, "rollback.txt", "text/plain", new byte[]{42}), 500, "internal.error");
        assertThat(body(owner.get(path + "/attachments"), 200).size()).isZero();
        assertThat(values(body(owner.get(path + "/history"), 200), "field")).containsExactly("created");
        try (var files = Files.list(attachmentDirectory.resolve("tasks").resolve(task))) {
            assertThat(files.toList()).isEmpty();
        }

        database.sql("""
                INSERT INTO attachments (id, task_id, uploader_id, file_name, size, content_type, storage_key, created_at)
                SELECT gen_random_uuid(), :task, :uploader, 'seed.txt', 1, 'text/plain',
                    :prefix || seed, CURRENT_TIMESTAMP FROM generate_series(1, 99) AS seed
                """).param("task", taskId).param("uploader", UUID.fromString(owner.id)).param("prefix", task).update();
        body(owner.upload(path, "last.txt", "text/plain", new byte[]{42}), 201);
        problem(owner.upload(path, "too-many.txt", "text/plain", new byte[]{42}), 409, "attachment.limit_reached");
        assertThat(body(owner.get(path), 200).path("attachmentCount").asLong()).isEqualTo(100);
    }

    @Test
    void historyStoresHistoricalValuesForTaskAndLabelChanges() throws Exception {
        var owner = login("history-owner", "en");
        var assignee = login("history-assignee", "en");
        String team = createTeam(owner);
        addMember(team, assignee, "MEMBER");
        var board = createBoard(owner, team, "History");
        String boardPath = boardPath(id(board));
        var columns = ids(board.path("statuses"));
        String label = id(createLabel(owner, boardPath, "Original label", "purple"));
        String task = id(createTask(owner, boardPath, Map.of("title", "First title")));
        String path = taskPath(task);
        body(owner.write("PATCH", path, Map.of("title", "Second title", "description", "Markdown",
                "priority", "URGENT", "assigneeId", assignee.id, "dueDate", "2026-12-28",
                "labelIds", List.of(label), "version", 0)), 200);
        move(owner, task, columns.get(1), null, null);
        move(owner, task, columns.get(1), null, null);
        body(owner.write("PATCH", "/api/statuses/" + columns.get(1), Map.of("name", "Renamed status", "version", 0)), 200);
        body(owner.write("PATCH", "/api/labels/" + label, Map.of("name", "Renamed label")), 200);
        empty(owner.write("DELETE", "/api/labels/" + label, null));
        database.sql("DELETE FROM team_members WHERE team_id = :team AND user_id = :user")
                .param("team", UUID.fromString(team)).param("user", UUID.fromString(assignee.id)).update();

        var timeline = body(owner.get(path + "/history"), 200);
        var fields = values(timeline, "field");
        assertThat(fields).hasSize(9).startsWith("labels", "status").endsWith("created");
        assertThat(fields.subList(2, 8)).containsExactlyInAnyOrder("title", "description", "priority",
                "dueDate", "assignee", "labels");
        var status = timeline.get(1);
        assertThat(id(status.path("newValue"))).isEqualTo(columns.get(1));
        assertThat(status.path("oldValue").path("name").asString()).isEqualTo("To do");
        assertThat(status.path("newValue").path("name").asString()).isEqualTo("In progress");
        assertThat(id(status.path("actor"))).isEqualTo(owner.id);
        assertThat(timeline.get(0).path("oldValue").get(0).path("name").asString()).isEqualTo("Renamed label");
        assertThat(timeline.get(0).path("newValue").size()).isZero();
        assertThat(timeline.get(fields.lastIndexOf("labels")).path("newValue").get(0).path("name").asString())
                .isEqualTo("Original label");
        assertThat(timeline.get(fields.indexOf("dueDate")).path("newValue").asString()).isEqualTo("2026-12-28");
        assertThat(timeline.get(fields.indexOf("assignee")).path("newValue").path("name").asString())
                .isEqualTo("history-assignee");
        var priority = timeline.get(fields.indexOf("priority"));
        assertThat(priority.path("oldValue").asString()).isEqualTo("MEDIUM");
        assertThat(priority.path("newValue").asString()).isEqualTo("URGENT");
        assertThat(timeline.get(8).path("oldValue").isNull()).isTrue();
        assertThat(timeline.get(8).path("newValue").isNull()).isTrue();
    }

    private static Path storedFile(String taskId, String attachmentId) {
        return attachmentDirectory.resolve("tasks").resolve(taskId).resolve(attachmentId);
    }

    @Test
    void onlyTheTaskCreatorCanReadOrChangeHooks() throws Exception {
        var owner = login("hook-permission-owner", "en");
        var creator = login("hook-permission-creator", "en");
        var admin = login("hook-permission-admin", "en");
        var peer = login("hook-permission-peer", "en");
        var outsider = login("hook-permission-outsider", "en");
        String team = createTeam(owner);
        createTeam(outsider);
        addMember(team, creator, "MEMBER");
        addMember(team, admin, "ADMIN");
        addMember(team, peer, "MEMBER");
        String board = boardPath(id(createBoard(owner, team, "Private hooks")));
        String task = id(createTask(creator, board, Map.of("title", "Creator")));
        String hooks = taskPath(task) + "/hooks";
        var input = Map.of("trigger", "ANY_CHANGE", "recipientIds", List.of(peer.id));
        var hook = body(creator.write("POST", hooks, input), 201);
        String hookPath = "/api/hooks/" + id(hook);

        for (var member : List.of(owner, admin, peer)) {
            problem(member.get(hooks), 403, "hook.forbidden");
            problem(member.write("POST", hooks, input), 403, "hook.forbidden");
            problem(member.write("PATCH", hookPath, Map.of("active", false, "version", 0)), 403, "hook.forbidden");
            problem(member.write("DELETE", hookPath, null), 403, "hook.forbidden");
        }
        hidden(outsider.get(hooks));
        hidden(outsider.write("POST", hooks, input));
        hidden(outsider.write("PATCH", hookPath, Map.of("active", false, "version", 0)));
        hidden(outsider.write("DELETE", hookPath, null));
        hidden(outsider.write("POST", hooks, "{"));

        assertThat(hook.path("channel").asString()).isEqualTo("EMAIL");
        assertThat(hook.path("active").asBoolean()).isTrue();
        assertThat(hook.path("targetStatusId").isNull()).isTrue();
        assertThat(hook.path("recipients").get(0).path("isMember").asBoolean()).isTrue();
        assertThat(hook.path("recipients").get(0).path("userId").asString()).isEqualTo(peer.id);
        var merged = body(creator.write("PATCH", hookPath, Map.of("recipientIds", List.of(creator.id, peer.id),
                "version", 0)), 200);
        assertThat(merged.path("version").asLong()).isEqualTo(1);
        problem(creator.write("PATCH", hookPath, Map.of("active", false, "version", 0)), 409,
                "hook.version_conflict");

        empty(owner.write("DELETE", "/api/teams/" + team + "/members/" + peer.id, null));
        var recipients = body(creator.get(hooks), 200).get(0).path("recipients");
        assertThat(recipients).anyMatch(recipient -> recipient.path("userId").asString().equals(peer.id)
                && !recipient.path("isMember").asBoolean());
        var inactive = body(creator.write("PATCH", hookPath, Map.of("active", false, "version", 1)), 200);
        assertThat(inactive.path("active").asBoolean()).isFalse();
        assertThat(inactive.path("version").asLong()).isEqualTo(2);
        assertThat(inactive.path("recipients")).isEqualTo(recipients);
        var reactivated = body(creator.write("PATCH", hookPath, Map.of("active", true, "version", 2)), 200);
        assertThat(reactivated.path("active").asBoolean()).isTrue();
        assertThat(reactivated.path("version").asLong()).isEqualTo(3);
        assertThat(reactivated.path("recipients")).isEqualTo(recipients);
        problem(creator.write("PATCH", hookPath, Map.of("recipientIds", List.of(creator.id, peer.id), "version", 3)),
                400, "hook.recipient_not_member");
        empty(creator.write("DELETE", hookPath, null));
        assertThat(body(creator.get(hooks), 200).size()).isZero();
    }

    @Test
    void createsHooksAtomicallyWithTasksAndCascadesDeletedStatusesAndTasks() throws Exception {
        var owner = login("hook-atomic-owner", "en");
        var outsider = login("hook-atomic-outsider", "en");
        String team = createTeam(owner);
        String board = boardPath(id(createBoard(owner, team, "Hook transaction")));
        String foreignBoard = boardPath(id(createBoard(outsider, createTeam(outsider), "Other board")));
        var status = body(owner.write("POST", board + "/statuses", Map.of("name", "Target", "category", "DONE")), 201);
        String target = id(status);
        String foreignStatus = id(body(outsider.write("POST", foreignBoard + "/statuses",
                Map.of("name", "Foreign", "category", "DONE")), 201));
        var any = Map.of("trigger", "ANY_CHANGE", "recipientIds", List.of(owner.id), "targetStatusId", foreignStatus);
        var onTarget = Map.of("trigger", "STATUS_CHANGED_TO", "recipientIds", List.of(owner.id),
                "targetStatusId", target);
        String tasks = board + "/tasks";

        problem(owner.write("POST", tasks, Map.of("title", "No status", "hooks", List.of(any,
                Map.of("trigger", "STATUS_CHANGED_TO", "recipientIds", List.of(owner.id))))),
                400, "hook.target_status_required");
        problem(owner.write("POST", tasks, Map.of("title", "Foreign status", "hooks", List.of(any,
                Map.of("trigger", "STATUS_CHANGED_TO", "recipientIds", List.of(owner.id), "targetStatusId", foreignStatus)))),
                400, "hook.invalid_status");
        problem(owner.write("POST", tasks, Map.of("title", "Non-member", "hooks", List.of(any,
                Map.of("trigger", "ANY_CHANGE", "recipientIds", List.of(outsider.id))))),
                400, "hook.recipient_not_member");
        problem(owner.write("POST", tasks, Map.of("title", "Duplicates", "hooks",
                List.of(Map.of("trigger", "ANY_CHANGE", "recipientIds", List.of(owner.id, owner.id))))),
                400, "request.validation_failed");
        problem(owner.write("POST", tasks, Map.of("title", "Too many", "hooks", java.util.Collections.nCopies(11, any))),
                409, "hook.limit_reached");
        assertThat(body(owner.get(tasks), 200).size()).isZero();

        var task = createTask(owner, board, Map.of("title", "Atomic", "hooks", List.of(any, onTarget)));
        assertThat(task.path("number").asLong()).isEqualTo(1);
        String taskId = id(task);
        String hooks = taskPath(taskId) + "/hooks";
        var saved = body(owner.get(hooks), 200);
        assertThat(values(saved, "trigger")).containsExactly("ANY_CHANGE", "STATUS_CHANGED_TO");
        assertThat(saved.get(0).path("targetStatusId").isNull()).isTrue();
        assertThat(saved.get(1).path("targetStatusId").asString()).isEqualTo(target);
        problem(owner.write("PATCH", "/api/hooks/" + id(saved.get(0)),
                Map.of("trigger", "STATUS_CHANGED_TO", "version", 0)), 400, "hook.target_status_required");
        for (int index = 0; index < 8; index++) {
            body(owner.write("POST", hooks, any), 201);
        }
        problem(owner.write("POST", hooks, any), 409, "hook.limit_reached");
        empty(owner.write("DELETE", "/api/statuses/" + target, null));
        assertThat(body(owner.get(hooks), 200).size()).isEqualTo(9);
        hidden(owner.write("PATCH", "/api/hooks/" + id(saved.get(1)), Map.of("active", false, "version", 0)));
        empty(owner.write("DELETE", taskPath(taskId), null));
        assertThat(database.sql("SELECT count(*) FROM task_hooks WHERE task_id = :task")
                .param("task", UUID.fromString(taskId)).query(Long.class).single()).isZero();
    }

    @Test
    void recordsAndEditsTimeWithIndependentVersionsAndHistory() throws Exception {
        var owner = login("time-work-owner", "en");
        var admin = login("time-work-admin", "en");
        var author = login("time-work-author", "en");
        var peer = login("time-work-peer", "en");
        var outsider = login("time-work-outsider", "en");
        String team = createTeam(owner);
        addMember(team, admin, "ADMIN");
        addMember(team, author, "MEMBER");
        addMember(team, peer, "MEMBER");
        String board = boardPath(id(createBoard(owner, team, "Time work")));
        var task = createTask(owner, board, Map.of("title", "Time"));
        String path = taskPath(id(task));
        String entries = path + "/time-entries";
        var date = LocalDate.now(ZoneOffset.UTC);

        var original = body(author.write("POST", entries, Map.of("minutes", 20, "workedOn", date.toString(),
                "note", "Initial note", "userId", owner.id)), 201);
        String entry = "/api/time-entries/" + id(original);
        assertThat(UUID.fromString(id(original)).version()).isEqualTo(7);
        assertThat(id(original.path("user"))).isEqualTo(author.id);
        assertThat(original.path("user").path("name").asString()).isEqualTo("time-work-author");
        assertThat(original.path("user").path("avatarUrl").isNull()).isTrue();
        assertThat(original.path("taskId").asString()).isEqualTo(id(task));
        assertThat(original.path("minutes").asInt()).isEqualTo(20);
        assertThat(original.path("workedOn").asString()).isEqualTo(date.toString());
        assertThat(original.path("note").asString()).isEqualTo("Initial note");
        assertThat(original.path("version").asLong()).isZero();
        assertThat(original.path("updatedAt")).isEqualTo(original.path("createdAt"));

        var second = logTime(peer, path, 10, date.toString());
        var earlier = logTime(author, path, 5, date.minusDays(1).toString());
        var taskTime = body(peer.get(entries), 200);
        assertThat(ids(taskTime.path("entries"))).containsExactly(id(second), id(original), id(earlier));
        assertThat(taskTime.path("ownMinutes").asLong()).isEqualTo(35);
        assertThat(taskTime.path("subtaskMinutes").asLong()).isZero();
        assertThat(taskTime.path("totalMinutes").asLong()).isEqualTo(35);

        for (Browser other : List.of(owner, admin, peer)) {
            problem(other.write("PATCH", entry, Map.of("minutes", 30, "version", 0)), 403, "auth.forbidden");
        }
        problem(peer.write("DELETE", entry, null), 403, "auth.forbidden");
        hidden(outsider.get(entries));
        hidden(outsider.write("POST", entries, "bad JSON"));
        hidden(outsider.write("PATCH", entry, "bad JSON"));
        hidden(outsider.write("DELETE", entry, null));
        hidden(owner.write("PATCH", "/api/time-entries/" + UUID.randomUUID(), "bad JSON"));

        var edited = body(author.write("PATCH", entry, Map.of("minutes", 25, "version", 0)), 200);
        assertThat(edited.path("note").asString()).isEqualTo("Initial note");
        assertThat(edited.path("version").asLong()).isEqualTo(1);
        assertThat(edited.path("updatedAt").asString()).isNotEqualTo(original.path("updatedAt").asString());
        problem(author.write("PATCH", entry, Map.of("minutes", 30, "version", 0)), 409,
                "time_entry.version_conflict");
        var cleared = body(author.write("PATCH", entry, """
                {"note":null,"version":1}
                """), 200);
        assertThat(cleared.path("note").isNull()).isTrue();
        assertThat(cleared.path("version").asLong()).isEqualTo(2);

        var detail = body(owner.get(path), 200);
        assertThat(detail.path("timeSpentMinutes").asLong()).isEqualTo(40);
        assertThat(detail.path("version")).isEqualTo(task.path("version"));
        assertThat(detail.path("updatedAt")).isEqualTo(task.path("updatedAt"));
        assertThat(body(owner.get(board + "/tasks"), 200).get(0).has("timeSpentMinutes")).isFalse();

        empty(admin.write("DELETE", entry, null));
        empty(owner.write("DELETE", "/api/time-entries/" + id(second), null));
        empty(author.write("DELETE", "/api/time-entries/" + id(earlier), null));
        hidden(author.write("DELETE", entry, null));
        var history = body(owner.get(path + "/history"), 200).valueStream()
                .filter(event -> event.path("field").asString().equals("time_entry"))
                .filter(event -> id(event.path("oldValue")).equals(id(original))
                        || id(event.path("newValue")).equals(id(original)))
                .toList();
        assertThat(history).hasSize(4);
        assertThat(history.get(0).path("newValue").isNull()).isTrue();
        assertThat(id(history.get(0).path("actor"))).isEqualTo(admin.id);
        assertThat(history.get(1).path("newValue").path("minutes").asInt()).isEqualTo(25);
        assertThat(history.get(2).path("oldValue").path("minutes").asInt()).isEqualTo(20);
        assertThat(history.get(2).path("newValue").path("minutes").asInt()).isEqualTo(25);
        assertThat(history.get(3).path("oldValue").isNull()).isTrue();
        var snapshot = history.get(3).path("newValue");
        assertThat(snapshot).hasSize(5);
        assertThat(snapshot.path("userId").asString()).isEqualTo(author.id);
        assertThat(snapshot.path("userName").asString()).isEqualTo("time-work-author");
        assertThat(snapshot.path("workedOn").asString()).isEqualTo(date.toString());
    }

    @Test
    void rejectsEmbeddedNullsInJsonWritesAndSearchQueries() throws Exception {
        var owner = login("null-character-owner", "en");
        String board = boardPath(id(createBoard(owner, createTeam(owner), "Input validation")));
        String task = taskPath(id(createTask(owner, board, Map.of("title", "Searchable"))));
        String entries = task + "/time-entries";
        String comments = task + "/comments";
        String invalid = "before" + Character.toString(0) + "after";

        assertNullCharacter(owner.write("POST", entries,
                Map.of("minutes", 30, "workedOn", "2024-01-01", "note", invalid)), "note");
        assertNullCharacter(owner.write("POST", comments, Map.of("body", invalid)), "body");
        assertNullCharacter(owner.write("POST", entries,
                Map.of("minutes", 30, "workedOn", "2024-01-01", "extra", List.of(Map.of("text", invalid)))),
                "extra/0/text");
        assertThat(body(owner.get(entries), 200).path("entries")).isEmpty();
        assertThat(body(owner.get(comments), 200)).isEmpty();

        assertNullCharacter(owner.get(board + "/tasks?q=before%00after"), "q");
        assertThat(body(owner.get(board + "/tasks?q=Searchable"), 200)).hasSize(1);

        String literal = "The sequence " + (char) 92 + "u0000 is allowed.";
        assertThat(body(owner.write("POST", comments, Map.of("body", literal)), 201).path("body").asString())
                .isEqualTo(literal);
    }

    private void assertNullCharacter(HttpResponse<String> response, String field) {
        problem(response, 400, "request.validation_failed");
        var errors = json.readTree(response.body()).path("errors");
        assertThat(errors).hasSize(1);
        assertThat(errors.get(0).path("field").asString()).isEqualTo(field);
        assertThat(errors.get(0).path("code").asString()).isEqualTo("NullCharacter");
    }

    @Test
    void validatesTimeEntryMinutesNotesDatesAndPatches() throws Exception {
        var owner = login("time-validation-owner", "en");
        String board = boardPath(id(createBoard(owner, createTeam(owner), "Validation")));
        String task = taskPath(id(createTask(owner, board, Map.of("title", "Validations"))));
        String path = task + "/time-entries";
        for (int minutes : List.of(0, 1441)) {
            problem(owner.write("POST", path, Map.of("minutes", minutes, "workedOn", "2000-01-01")),
                    400, "request.validation_failed");
        }
        for (Object invalid : List.of(1.5, "30")) {
            assertThat(owner.write("POST", path, Map.of("minutes", invalid, "workedOn", "2000-01-01"))
                    .statusCode()).isEqualTo(400);
        }
        problem(owner.write("POST", path, Map.of("minutes", 1, "workedOn", "2000-01-01", "note", "a".repeat(501))),
                400, "request.validation_failed");
        var tomorrow = LocalDate.now(ZoneOffset.UTC).plusDays(1);
        for (String date : List.of("1999-12-31", "2024-02-30", tomorrow.plusDays(1).toString(), "")) {
            problem(owner.write("POST", path, Map.of("minutes", 1, "workedOn", date)),
                    400, "time_entry.invalid_date");
        }
        problem(owner.write("POST", path, Map.of("minutes", 1)), 400, "time_entry.invalid_date");
        logTime(owner, task, 1, "2000-01-01");
        var last = body(owner.write("POST", path,
                Map.of("minutes", 1440, "workedOn", tomorrow.toString(), "note", "  \t  ")), 201);
        assertThat(last.path("note").isNull()).isTrue();
        String entry = "/api/time-entries/" + id(last);
        problem(owner.write("PATCH", entry, Map.of("workedOn", "1999-12-31", "version", 0)),
                400, "time_entry.invalid_date");
        problem(owner.write("PATCH", entry, Map.of("minutes", 1)), 400, "request.validation_failed");
        problem(owner.write("PATCH", entry, Map.of("minutes", 1, "version", -1)), 400, "request.validation_failed");
        assertThat(owner.write("PATCH", entry, """
                {"version":0,"minutes":null}
                """).statusCode()).isEqualTo(400);
        assertThat(owner.write("PATCH", entry, """
                {"version":0,"workedOn":null}
                """).statusCode()).isEqualTo(400);
    }

    @Test
    void serializesTimeEntryCreationAtOneThousandEntries() throws Exception {
        var owner = login("time-limit-owner", "en");
        String board = boardPath(id(createBoard(owner, createTeam(owner), "Limit")));
        String task = id(createTask(owner, board, Map.of("title", "Time limit")));
        String path = taskPath(task) + "/time-entries";
        database.sql("""
                INSERT INTO time_entries (id, task_id, user_id, minutes, worked_on, created_at, updated_at)
                SELECT gen_random_uuid(), :task, :actor, 1, DATE '2024-01-01', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                FROM generate_series(1, 999)
                """).param("task", UUID.fromString(task)).param("actor", UUID.fromString(owner.id)).update();

        var start = new CountDownLatch(1);
        try (var executor = newFixedThreadPool(2)) {
            java.util.concurrent.Callable<HttpResponse<String>> request = () -> {
                start.await();
                return owner.write("POST", path, Map.of("minutes", 5, "workedOn", "2024-01-01"));
            };
            var first = executor.submit(request);
            var second = executor.submit(request);
            start.countDown();
            var responses = List.of(first.get(), second.get());
            assertThat(responses).extracting(HttpResponse::statusCode).containsExactlyInAnyOrder(201, 409);
            problem(responses.stream().filter(response -> response.statusCode() == 409).findFirst().orElseThrow(),
                    409, "time_entry.limit_reached");
        }
        var result = body(owner.get(path), 200);
        assertThat(result.path("entries")).hasSize(1000);
        assertThat(result.path("totalMinutes").asLong()).isEqualTo(1004);
    }

    @Test
    void aggregatesTimeReportsAndEnforcesCurrentTeamAndRoleFilters() throws Exception {
        var owner = login("time-report-owner", "en");
        var member = login("time-report-member", "en");
        var admin = login("time-report-admin", "en");
        var former = login("time-report-former", "en");
        var outsider = login("time-report-outsider", "en");
        String team = createTeam(owner);
        addMember(team, member, "MEMBER");
        addMember(team, admin, "ADMIN");
        addMember(team, former, "MEMBER");
        String main = id(createBoard(owner, team, "Main"));
        String secondary = id(createBoard(owner, team, "Secondary"));
        String foreignTeam = createTeam(outsider);
        String foreign = id(createBoard(outsider, foreignTeam, "Other team"));
        addMember(foreignTeam, owner, "MEMBER");

        var parent = createTask(owner, boardPath(main), Map.of("title", "Parent"));
        String parentPath = taskPath(id(parent));
        String child = id(createTask(owner, boardPath(main), Map.of("title", "Child", "parentId", id(parent))));
        String childPath = taskPath(child);
        String otherTask = taskPath(id(createTask(owner, boardPath(secondary), Map.of("title", "Other board"))));
        logTime(owner, parentPath, 10, "2024-01-01");
        logTime(owner, parentPath, 20, "2024-01-02");
        logTime(owner, childPath, 40, "2024-12-31");
        logTime(member, parentPath, 20, "2024-01-01");
        logTime(member, childPath, 25, "2024-01-03");
        logTime(member, otherTask, 5, "2024-01-03");
        var formerEntry = logTime(former, childPath, 90, "2024-01-01");
        logTime(member, parentPath, 1, "2025-01-01");
        String formerMembership = "/api/teams/" + team + "/members/" + former.id;
        empty(owner.write("DELETE", formerMembership, null));

        var time = body(owner.get(parentPath + "/time-entries"), 200);
        assertThat(time.path("entries")).hasSize(4);
        assertThat(time.path("ownMinutes").asLong()).isEqualTo(51);
        assertThat(time.path("subtaskMinutes").asLong()).isEqualTo(155);
        assertThat(time.path("totalMinutes").asLong()).isEqualTo(206);
        assertThat(body(owner.get(parentPath), 200).path("timeSpentMinutes")).isEqualTo(time.path("totalMinutes"));

        String prefix = "/api/teams/" + team + "/reports/time";
        String all = prefix + "?from=2024-01-01&to=2024-12-31";
        String boardOnly = all + "&boardId=" + main;
        var report = body(owner.get(all), 200);
        assertThat(report.path("scope").asString()).isEqualTo("TEAM");
        assertThat(report.path("from").asString()).isEqualTo("2024-01-01");
        assertThat(report.path("to").asString()).isEqualTo("2024-12-31");
        assertThat(report.path("teamMinutes").asLong()).isEqualTo(210);
        assertThat(report.path("selectedMinutes").asLong()).isEqualTo(210);
        assertThat(report.path("byUser").valueStream().map(row -> id(row.path("user"))).toList())
                .containsExactly(former.id, owner.id, member.id);
        assertThat(report.path("byUser").get(0).path("active").asBoolean()).isFalse();
        assertThat(report.path("byUser").get(1).path("taskCount").asLong()).isEqualTo(2);
        assertThat(report.path("byTask").valueStream().map(row -> row.path("minutes").asLong()).toList())
                .containsExactly(90L, 40L, 30L, 25L, 20L, 5L);
        var childRow = report.path("byTask").get(0);
        assertThat(childRow.path("taskId").asString()).isEqualTo(child);
        assertThat(childRow.path("taskTitle").asString()).isEqualTo("Child");
        assertThat(childRow.path("boardName").asString()).isEqualTo("Main");
        assertThat(childRow.path("parentNumber").asLong()).isEqualTo(parent.path("number").asLong());
        assertThat(report.path("byTask").get(2).path("lastWorkedOn").asString()).isEqualTo("2024-01-02");
        assertThat(report.path("byTask").get(2).path("parentNumber").isNull()).isTrue();

        var scoped = body(member.get(boardOnly), 200);
        assertThat(scoped.path("scope").asString()).isEqualTo("SELF");
        assertThat(scoped.path("teamMinutes").asLong()).isEqualTo(205);
        assertThat(scoped.path("selectedMinutes").asLong()).isEqualTo(45);
        assertThat(scoped.path("byUser")).hasSize(1)
                .allSatisfy(row -> assertThat(id(row.path("user"))).isEqualTo(member.id));
        assertThat(scoped.path("byTask")).hasSize(2).allSatisfy(row -> {
            assertThat(id(row.path("user"))).isEqualTo(member.id);
            assertThat(row.path("boardId").asString()).isEqualTo(main);
        });
        assertThat(body(member.get(boardOnly + "&userId=" + member.id), 200)).isEqualTo(scoped);
        problem(member.get(boardOnly + "&userId=" + former.id), 403, "report.forbidden_user");
        var adminReport = body(admin.get(boardOnly + "&userId=" + former.id), 200);
        assertThat(adminReport.path("scope").asString()).isEqualTo("TEAM");
        assertThat(adminReport.path("teamMinutes").asLong()).isEqualTo(205);
        assertThat(adminReport.path("selectedMinutes").asLong()).isEqualTo(90);

        var emptyFilter = body(owner.get(all + "&userId=" + outsider.id), 200);
        assertThat(emptyFilter).isEqualTo(body(owner.get(all + "&userId=" + UUID.randomUUID()), 200));
        assertThat(emptyFilter.path("byUser")).isEmpty();
        assertThat(emptyFilter.path("byTask")).isEmpty();
        assertThat(emptyFilter.path("teamMinutes").asLong()).isEqualTo(210);
        assertThat(emptyFilter.path("selectedMinutes").asLong()).isZero();
        hidden(owner.get(all + "&boardId=" + foreign));
        hidden(outsider.get(all));
        hidden(former.get(all));
        hidden(former.get(childPath + "/time-entries"));
        hidden(former.write("POST", childPath + "/time-entries", Map.of("minutes", 1, "workedOn", "2024-01-01")));
        hidden(former.write("PATCH", "/api/time-entries/" + id(formerEntry), Map.of("minutes", 1, "version", 0)));
        hidden(former.write("DELETE", "/api/time-entries/" + id(formerEntry), null));

        for (String query : List.of("", "?from=2024-01-01&to=2025-01-01",
                "?from=2024-02-02&to=2024-02-01", "?from=2024-02-30&to=2024-12-31")) {
            problem(owner.get(prefix + query), 400, "report.invalid_period");
        }
        addMember(team, former, "MEMBER");
        assertThat(body(owner.get(all), 200).path("byUser").get(0).path("active").asBoolean()).isTrue();
        body(owner.write("PATCH", "/api/teams/" + team + "/members/" + member.id, Map.of("role", "ADMIN")), 200);
        assertThat(body(member.get(all), 200)).isEqualTo(body(owner.get(all), 200));
    }

    @Test
    void removesTimeWhenDeletingTasksTheirParentsAndBoards() throws Exception {
        var owner = login("time-cascade-owner", "en");
        String team = createTeam(owner);
        String board = boardPath(id(createBoard(owner, team, "Cascade")));
        String standalone = id(createTask(owner, board, Map.of("title", "Standalone")));
        String parent = id(createTask(owner, board, Map.of("title", "Parent")));
        String child = id(createTask(owner, board, Map.of("title", "Child", "parentId", parent)));
        String last = id(createTask(owner, board, Map.of("title", "Last on board")));
        for (String task : List.of(standalone, parent, child, last)) {
            logTime(owner, taskPath(task), 10, "2024-01-01");
        }

        String reportPath = "/api/teams/" + team + "/reports/time?from=2024-01-01&to=2024-01-01";
        assertThat(body(owner.get(reportPath), 200).path("teamMinutes").asLong()).isEqualTo(40);
        empty(owner.write("DELETE", taskPath(standalone), null));
        assertThat(body(owner.get(reportPath), 200).path("teamMinutes").asLong()).isEqualTo(30);
        empty(owner.write("DELETE", taskPath(parent), null));
        assertThat(body(owner.get(reportPath), 200).path("teamMinutes").asLong()).isEqualTo(10);
        hidden(owner.get(taskPath(child) + "/time-entries"));
        empty(owner.write("DELETE", board, null));
        var report = body(owner.get(reportPath), 200);
        assertThat(report.path("teamMinutes").asLong()).isZero();
        assertThat(report.path("byTask")).isEmpty();
        assertThat(database.sql("SELECT count(*) FROM time_entries WHERE task_id IN (:tasks)")
                .param("tasks", List.of(standalone, parent, child, last).stream().map(UUID::fromString).toList())
                .query(Long.class).single()).isZero();
    }

    @Test
    void reconstructsDeliveriesAndCycleFromCurrentStatusRulesAndHistoricalTransitions() throws Exception {
        var owner = login("progress-timeline-owner", "en");
        String team = createTeam(owner);
        var board = createBoard(owner, team, "Timeline");
        String path = boardPath(id(board));
        var statuses = board.path("statuses");
        String todo = id(statuses.get(0));
        String progress = id(statuses.get(1));
        String done = id(statuses.get(2));
        assertThat(statuses).allSatisfy(status -> assertThat(status.path("countsAsDelivery").asBoolean()).isTrue());
        var canceledStatus = body(owner.write("POST", path + "/statuses",
                Map.of("name", "Canceled", "category", "DONE", "countsAsDelivery", false)), 201);
        String canceled = id(canceledStatus);
        assertThat(canceledStatus.path("countsAsDelivery").asBoolean()).isFalse();
        var renamed = body(owner.write("PATCH", "/api/statuses/" + canceled,
                Map.of("name", "Canceled or duplicate", "version", 0)), 200);
        assertThat(renamed.path("countsAsDelivery").asBoolean()).isFalse();
        var retiredStatus = body(owner.write("POST", path + "/statuses", Map.of("name", "Retired", "category", "DONE")), 201);
        assertThat(retiredStatus.path("countsAsDelivery").asBoolean()).isTrue();
        String retired = id(retiredStatus);
        empty(owner.write("DELETE", "/api/statuses/" + retired, null));

        String day = "2024-03-04T";
        String nextDay = "2024-03-05T";
        historicTask(owner, path, Map.of("title", "Simple", "statusId", done), day + "08:00:00Z",
                change(todo, progress, day + "10:00:00Z"), change(progress, done, day + "20:00:00Z"));
        historicTask(owner, path, Map.of("title", "Reopened then completed", "statusId", done, "assigneeId", owner.id),
                day + "08:00:00Z",
                change(todo, progress, day + "09:00:00Z"), change(progress, done, day + "13:00:00Z"),
                change(done, progress, day + "15:00:00Z"), change(progress, done, nextDay + "09:00:00Z"));
        historicTask(owner, path, Map.of("title", "Canceled", "statusId", canceled), day + "08:00:00Z");
        historicTask(owner, path, Map.of("title", "Canceled then completed", "statusId", done), day + "12:00:00Z",
                change(todo, progress, day + "13:00:00Z"), change(progress, canceled, day + "16:00:00Z"),
                change(canceled, done, nextDay + "20:00:00Z"));
        historicTask(owner, path, Map.of("title", "Born complete", "statusId", done), day + "08:00:00Z");
        historicTask(owner, path, Map.of("title", "Skipped progress", "statusId", done), day + "08:00:00Z",
                change(todo, done, nextDay + "06:00:00Z"));
        historicTask(owner, path, Map.of("title", "Retired old status", "statusId", done), day + "08:00:00Z",
                change(retired, done, day + "16:00:00Z"));
        historicTask(owner, path, Map.of("title", "History predates creation", "statusId", done), nextDay + "12:00:00Z",
                change(todo, progress, nextDay + "11:00:00Z"), change(progress, done, nextDay + "13:00:00Z"));
        historicTask(owner, path, Map.of("title", "Still reopened", "statusId", progress), day + "08:00:00Z",
                change(todo, done, day + "10:00:00Z"), change(done, progress, day + "12:00:00Z"));

        String reportPath = progressPath(team);
        var report = body(owner.get(reportPath + "?from=2024-03-04&to=2024-03-05"), 200);
        var deliveries = report.path("deliveries");
        assertThat(deliveries.path("created").asLong()).isEqualTo(9);
        assertThat(deliveries.path("delivered").asLong()).isEqualTo(7);
        assertThat(deliveries.path("reopened").asLong()).isEqualTo(2);
        assertThat(deliveries.path("openNow").asLong()).isEqualTo(1);
        var cycle = report.path("cycle");
        assertThat(cycle.path("measuredCount").asLong()).isEqualTo(5);
        assertThat(cycle.path("medianHours").asDouble()).isEqualTo(8.0);
        assertThat(cycle.path("p85Hours").asDouble()).isEqualTo(15.6);
        assertThat(values(cycle.path("statuses"), "statusId")).containsExactly(todo, progress);
        assertThat(cycle.path("statuses").get(0).path("medianHours").asDouble()).isEqualTo(1.5);
        assertThat(cycle.path("statuses").get(1).path("taskCount").asLong()).isEqualTo(5);
        assertThat(cycle.path("statuses").get(1).path("medianHours").asDouble()).isEqualTo(10.0);
        assertThat(cycle.path("statuses").get(1).path("boardName").asString()).isEqualTo("Timeline");
        var firstDay = body(owner.get(reportPath + "?from=2024-03-04&to=2024-03-04"), 200);
        assertThat(firstDay.path("deliveries").path("delivered").asLong()).isEqualTo(4);
        assertThat(firstDay.path("deliveries").path("reopened").asLong()).isEqualTo(2);
        var visits = body(owner.get(reportPath + "?from=2024-03-04&to=2024-03-04&userId=" + owner.id), 200);
        assertThat(visits.path("cycle").path("statuses").get(1).path("medianHours").asDouble()).isEqualTo(22.0);

        String sameInstant = "2024-03-06T08:00:00Z";
        historicTask(owner, path, Map.of("title", "First change at creation", "statusId", done), sameInstant,
                change(todo, progress, sameInstant), change(progress, done, "2024-03-06T08:30:00Z"));
        var sameInstantReport = body(owner.get(reportPath + "?from=2024-03-06&to=2024-03-06"), 200);
        assertThat(sameInstantReport.path("cycle").path("medianHours").asDouble()).isEqualTo(0.5);

        var updated = body(owner.write("PATCH", "/api/statuses/" + canceled,
                Map.of("countsAsDelivery", true, "version", renamed.path("version").asLong())), 200);
        assertThat(updated.path("countsAsDelivery").asBoolean()).isTrue();
        assertThat(body(owner.get(reportPath + "?from=2024-03-04&to=2024-03-05"), 200)
                .path("deliveries").path("delivered").asLong()).isEqualTo(8);
        problem(owner.write("PATCH", "/api/statuses/" + canceled, Map.of("countsAsDelivery", false, "version", 0)),
                409, "resource.version_conflict");
    }

    @Test
    void bucketsOnlySelectedLocalDaysAcrossNewYearAndDaylightSaving() throws Exception {
        var owner = login("progress-zone-owner", "en");
        String team = createTeam(owner);
        var board = createBoard(owner, team, "Timezone");
        String path = boardPath(id(board));
        String done = id(board.path("statuses").get(2));
        var task = Map.<String, Object>of("title", "Completed when created", "statusId", done);
        for (String instant : List.of("2023-12-31T04:59:59Z", "2024-01-01T04:59:59Z", "2024-01-01T05:00:00Z",
                "2024-01-16T04:59:59Z", "2024-01-16T05:00:00Z", "2024-03-10T04:59:59Z", "2024-03-10T05:00:00Z",
                "2024-03-11T02:00:00Z", "2024-03-11T03:59:59Z", "2024-03-11T04:00:00Z")) {
            historicTask(owner, path, task, instant);
        }

        String endpoint = progressPath(team);
        var newYear = body(owner.get(endpoint + "?from=2023-12-31&to=2024-01-15&tz=America/New_York"), 200);
        assertThat(newYear.path("from").asString()).isEqualTo("2023-12-31");
        assertThat(newYear.path("to").asString()).isEqualTo("2024-01-15");
        var deliveries = newYear.path("deliveries");
        var weeks = deliveries.path("weeks");
        assertThat(values(weeks, "weekStart")).containsExactly("2023-12-25", "2024-01-01", "2024-01-08", "2024-01-15");
        assertThat(values(weeks, "created")).containsExactly("1", "1", "0", "1");
        assertThat(values(weeks, "delivered")).isEqualTo(values(weeks, "created"));
        for (String field : List.of("created", "delivered")) {
            assertThat(weeks.valueStream().mapToLong(week -> week.path(field).asLong()).sum())
                    .isEqualTo(deliveries.path(field).asLong()).isEqualTo(3);
        }

        var dst = body(owner.get(endpoint + "?from=2024-03-10&to=2024-03-10&tz=America/New_York"), 200);
        assertThat(dst.path("deliveries").path("created").asLong()).isEqualTo(3);
        assertThat(dst.path("deliveries").path("delivered").asLong()).isEqualTo(3);
        assertThat(values(dst.path("deliveries").path("weeks"), "weekStart")).containsExactly("2024-03-04");
        assertThat(dst.path("cycle").path("measuredCount").asLong()).isZero();
        assertThat(dst.path("cycle").path("medianHours").isNull()).isTrue();
        assertThat(dst.path("cycle").path("p85Hours").isNull()).isTrue();
        assertThat(body(owner.get(endpoint + "?from=2024-03-10&to=2024-03-10"), 200)
                .path("deliveries").path("created").asLong()).isEqualTo(2);

        for (String instant : List.of("2024-11-03T04:00:00Z", "2024-11-03T05:00:00Z", "2024-11-04T05:00:00Z")) {
            historicTask(owner, path, task, instant);
        }
        var repeatedMidnight = body(owner.get(endpoint + "?from=2024-11-03&to=2024-11-03&tz=America/Havana"), 200);
        assertThat(repeatedMidnight.path("deliveries").path("created").asLong()).isEqualTo(2);
        assertThat(repeatedMidnight.path("deliveries").path("weeks").get(0).path("delivered").asLong()).isEqualTo(2);
    }

    @Test
    void ranksCurrentAttentionUsingActivityLocalDueDatesAndFirstColumn() throws Exception {
        var owner = login("progress-attention-owner", "en");
        String team = createTeam(owner);
        var board = createBoard(owner, team, "Attention");
        String path = boardPath(id(board));
        String first = id(board.path("statuses").get(0));
        String progress = id(board.path("statuses").get(1));
        body(owner.write("PATCH", "/api/statuses/" + first, Map.of("category", "IN_PROGRESS", "version", 0)), 200);
        var now = Instant.now();
        var zone = ZoneId.of(now.atOffset(ZoneOffset.UTC).getHour() < 10 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati");
        LocalDate today = LocalDate.ofInstant(now, zone);
        assertThat(today).isNotEqualTo(LocalDate.ofInstant(now, ZoneOffset.UTC));
        String oldest = now.minus(Duration.ofDays(30)).truncatedTo(ChronoUnit.MICROS).toString();
        String old = now.minus(Duration.ofDays(20)).toString();

        var firstColumn = historicTask(owner, path,
                Map.of("title", "First column", "dueDate", today.toString()), oldest);
        historicTask(owner, path, Map.of("title", "Assigned in first column", "assigneeId", owner.id), oldest);
        var triple = historicTask(owner, path,
                Map.of("title", "Stale, overdue and unassigned", "statusId", progress, "dueDate", today.minusDays(1).toString()), old);
        var olderStale = historicTask(owner, path, Map.of("title", "Older stale", "statusId", progress,
                "assigneeId", owner.id, "dueDate", today.minusDays(2).toString()), oldest);
        var comment = historicTask(owner, path,
                Map.of("title", "Comment", "statusId", progress, "assigneeId", owner.id), old);
        body(owner.write("POST", taskPath(id(comment)) + "/comments", Map.of("body", "Recent activity")), 201);
        var file = historicTask(owner, path,
                Map.of("title", "Attachment", "statusId", progress, "assigneeId", owner.id), old);
        body(owner.upload(taskPath(id(file)), "activity.txt", "text/plain", new byte[] {1, 2, 3}), 201);
        var time = historicTask(owner, path,
                Map.of("title", "Time entry", "statusId", progress, "assigneeId", owner.id), old);
        logTime(owner, taskPath(id(time)), 15, today.minusDays(1).toString());

        var report = body(owner.get(progressPath(team) + "?from=2020-01-01&to=2020-01-01&tz=" + zone), 200);
        var attention = report.path("attention");
        assertThat(attention.path("staleDays").asInt()).isEqualTo(7);
        assertThat(attention.path("taskCount").asLong()).isEqualTo(3);
        assertThat(report.path("deliveries").path("openNow").asLong()).isEqualTo(7);
        assertAttention(attention, "stale", id(olderStale), id(triple));
        assertAttention(attention, "overdue", id(olderStale), id(triple));
        assertAttention(attention, "unassigned", id(firstColumn), id(triple));
        var row = attention.path("stale").path("tasks").get(0);
        assertThat(row.path("boardName").asString()).isEqualTo("Attention");
        assertThat(id(row.path("assignee"))).isEqualTo(owner.id);
        assertThat(Instant.parse(row.path("lastActivityAt").asString())).isEqualTo(Instant.parse(oldest));
        assertThat(attention.path("unassigned").path("tasks").get(0).path("assignee").isNull()).isTrue();
        assertThat(report.path("workload").get(0).path("inProgress").asLong()).isEqualTo(4);
        assertThat(report.path("workload").get(0).path("notStarted").asLong()).isEqualTo(1);
        assertThat(body(owner.get(progressPath(team) + "?from=2020-01-01&to=2020-01-01&staleDays=90"), 200)
                .path("attention").path("stale").path("count").asLong()).isZero();
    }

    @Test
    void keepsAttentionTotalsUncappedAndCountsSubtasksIndependently() throws Exception {
        var owner = login("progress-limit-owner", "en");
        String team = createTeam(owner);
        var board = createBoard(owner, team, "Attention limit");
        String path = boardPath(id(board));
        String progress = id(board.path("statuses").get(1));
        var parent = historicTask(owner, path, Map.of("title", "Parent", "statusId", progress, "dueDate", "2020-01-01"),
                "2020-01-01T00:00:00Z");
        var child = historicTask(owner, path,
                Map.of("title", "Child", "statusId", progress, "dueDate", "2020-01-02", "parentId", id(parent)),
                "2020-01-02T00:00:00Z");
        database.sql("""
                INSERT INTO tasks (id, board_id, number, status_id, title, priority, creator_id, due_date, position,
                                   created_at, updated_at)
                SELECT gen_random_uuid(), :board, n, :status, 'Backlog', 'MEDIUM', :owner, DATE '2020-01-03',
                       'z' || n || 'a', TIMESTAMPTZ '2020-01-03 00:00Z' + n * INTERVAL '1 minute', CURRENT_TIMESTAMP
                FROM generate_series(101, 199) AS seq(n)
                """).param("board", UUID.fromString(id(board))).param("status", UUID.fromString(progress))
                .param("owner", UUID.fromString(owner.id)).update();

        var report = body(owner.get(progressPath(team) + "?from=2020-01-01&to=2020-01-05"), 200);
        assertThat(report.path("deliveries").path("created").asLong()).isEqualTo(101);
        var attention = report.path("attention");
        assertThat(attention.path("taskCount").asLong()).isEqualTo(101);
        for (String bucket : List.of("stale", "overdue", "unassigned")) {
            var list = attention.path(bucket);
            assertThat(list.path("count").asLong()).isEqualTo(101);
            assertThat(list.path("tasks")).hasSize(100);
            var childRow = list.path("tasks").get(1);
            assertThat(childRow.path("taskId").asString()).isEqualTo(id(child));
            assertThat(childRow.path("parentNumber").asLong()).isEqualTo(parent.path("number").asLong());
        }
    }

    @Test
    void filtersProgressByCurrentAssigneeAndBoardAndRestrictsMemberWorkload() throws Exception {
        var owner = login("progress-filter-owner", "en");
        var admin = login("progress-filter-admin", "en");
        var member = login("progress-filter-member", "en");
        var former = login("progress-filter-former", "en");
        var outsider = login("progress-filter-outsider", "en");
        String team = createTeam(owner);
        addMember(team, admin, "ADMIN");
        addMember(team, member, "MEMBER");
        addMember(team, former, "MEMBER");
        var main = createBoard(owner, team, "Main");
        var other = createBoard(owner, team, "Secondary");
        String board = boardPath(id(main));
        String inProgress = id(main.path("statuses").get(1));
        String done = id(main.path("statuses").get(2));
        String from = "2024-03-04T12:00:00Z";
        var reassigned = historicTask(owner, board, Map.of("title", "Member open", "assigneeId", owner.id), from);
        body(owner.write("PATCH", taskPath(id(reassigned)), Map.of("assigneeId", member.id, "version", 0)), 200);
        historicTask(owner, board, Map.of("title", "Former open", "statusId", inProgress, "assigneeId", former.id), from);
        historicTask(owner, board, Map.of("title", "Former delivered", "statusId", done, "assigneeId", former.id), from);
        historicTask(owner, boardPath(id(other)), Map.of("title", "Another board", "assigneeId", member.id), from);
        String otherTeam = createTeam(outsider);
        addMember(otherTeam, owner, "MEMBER");
        String foreign = id(createBoard(outsider, otherTeam, "Foreign"));
        empty(owner.write("DELETE", "/api/teams/" + team + "/members/" + former.id, null));

        String endpoint = progressPath(team) + "?from=2024-03-04&to=2024-03-04";
        var report = body(owner.get(endpoint), 200);
        assertThat(report.path("scope").asString()).isEqualTo("TEAM");
        assertThat(body(admin.get(endpoint), 200)).isEqualTo(report);
        var rows = report.path("workload");
        assertThat(rows.valueStream().map(row -> id(row.path("user"))).toList())
                .containsExactly(admin.id, former.id, member.id, owner.id);
        assertThat(rows.get(0).path("inProgress").asLong()).isZero();
        assertThat(rows.get(1).path("active").asBoolean()).isFalse();
        assertThat(rows.get(1).path("inProgress").asLong()).isEqualTo(1);
        assertThat(rows.get(1).path("delivered").asLong()).isEqualTo(1);

        var self = body(member.get(endpoint), 200);
        assertThat(self.path("scope").asString()).isEqualTo("SELF");
        assertThat(self.path("attention")).isEqualTo(report.path("attention"));
        assertThat(self.path("deliveries")).isEqualTo(report.path("deliveries"));
        assertThat(self.path("cycle")).isEqualTo(report.path("cycle"));
        assertThat(self.path("workload")).hasSize(1);
        assertThat(id(self.path("workload").get(0).path("user"))).isEqualTo(member.id);
        assertThat(self.path("workload").get(0).path("notStarted").asLong()).isEqualTo(2);
        var filtered = body(member.get(endpoint + "&boardId=" + id(main) + "&userId=" + member.id), 200);
        assertThat(filtered.path("workload").get(0).path("notStarted").asLong()).isEqualTo(1);
        assertThat(filtered.path("deliveries").path("created").asLong()).isEqualTo(1);
        assertThat(filtered.path("deliveries").path("delivered").asLong()).isZero();
        assertThat(filtered.path("attention").path("stale").path("count").asLong()).isZero();
        assertThat(values(filtered.path("cycle").path("statuses"), "boardId")).containsExactly(id(main));
        var formerOnly = body(owner.get(endpoint + "&userId=" + former.id), 200);
        assertThat(formerOnly.path("workload")).hasSize(1);
        assertThat(formerOnly.path("deliveries").path("created").asLong()).isEqualTo(2);
        assertThat(formerOnly.path("attention").path("stale").path("count").asLong()).isEqualTo(1);
        problem(member.get(endpoint + "&boardId=" + id(main) + "&userId=" + former.id), 403, "report.forbidden_user");
        hidden(owner.get(endpoint + "&boardId=" + foreign));
        hidden(outsider.get(endpoint));
        hidden(former.get(endpoint));
        problem(new Browser("en").get(endpoint), 401, "auth.unauthenticated");

        addMember(team, former, "MEMBER");
        assertThat(body(owner.get(endpoint), 200).path("workload").get(1).path("active").asBoolean()).isTrue();
        body(owner.write("PATCH", "/api/teams/" + team + "/members/" + member.id, Map.of("role", "ADMIN")), 200);
        assertThat(body(member.get(endpoint), 200).path("workload")).hasSize(4);
    }

    @Test
    void validatesProgressPeriodTimezoneAndStaleDaysAndRejectsPersonalTokens() throws Exception {
        var owner = login("progress-validation-owner", "en");
        String endpoint = progressPath(createTeam(owner));
        String leapYear = endpoint + "?from=2024-01-01&to=2024-12-31";
        var valid = body(owner.get(leapYear + "&staleDays=1"), 200);
        assertThat(valid.path("deliveries").path("weeks")).hasSize(53);
        assertThat(valid.path("attention").path("staleDays").asInt()).isEqualTo(1);
        assertThat(valid.path("workload")).hasSize(1);
        problem(owner.get(endpoint + "?from=2024-01-01&to=2025-01-01"), 400, "report.invalid_period");
        problem(owner.get(endpoint), 400, "report.invalid_period");
        for (String zone : List.of("Mars/Olympus", "UTC%2B02%3A00", "+02:00", "SystemV/EST5", "")) {
            problem(owner.get(leapYear + "&tz=" + zone), 400, "report.invalid_timezone");
        }
        for (int days : List.of(0, 91)) {
            problem(owner.get(leapYear + "&staleDays=" + days), 400, "report.invalid_stale_days");
        }
        String token = body(owner.write("POST", "/api/me/access-tokens", Map.of("name", "Report client")), 201)
                .path("token").asString();
        var request = owner.request(leapYear).header("Authorization", "Bearer " + token).GET();
        problem(owner.send(request), 403, "auth.token_scope");
    }

    @Test
    void ranksMyOpenTasksAndChoosesTheFirstEligibleFinishStatusOnEachBoard() throws Exception {
        var owner = login("home-ranking-owner", "en");
        var member = login("home-ranking-member", "en");
        String team = createTeam(owner);
        addMember(team, member, "MEMBER");
        var main = createBoard(owner, team, "Main");
        var fallback = createBoard(owner, team, "Fallback");
        var noDone = createBoard(owner, team, "No final column");
        var emptyBoard = createBoard(owner, team, "Empty");
        String mainPath = boardPath(id(main));
        String first = id(main.path("statuses").get(0));
        String started = id(main.path("statuses").get(1));
        String delivered = id(main.path("statuses").get(2));
        body(owner.write("PATCH", "/api/statuses/" + first, Map.of("category", "IN_PROGRESS", "version", 0)), 200);
        String canceled = id(body(owner.write("POST", mainPath + "/statuses",
                Map.of("name", "Canceled", "category", "DONE", "countsAsDelivery", false)), 201));
        String laterDelivery = id(body(owner.write("POST", mainPath + "/statuses",
                Map.of("name", "Shipped", "category", "DONE")), 201));
        String todo = id(body(owner.write("POST", mainPath + "/statuses",
                Map.of("name", "Backlog", "category", "TODO")), 201));
        body(owner.write("PUT", mainPath + "/status-order",
                Map.of("statusIds", List.of(first, started, canceled, delivered, laterDelivery, todo))), 200);

        String fallbackPath = boardPath(id(fallback));
        String fallbackDone = id(fallback.path("statuses").get(2));
        body(owner.write("PATCH", "/api/statuses/" + fallbackDone, Map.of("countsAsDelivery", false, "version", 0)), 200);
        body(owner.write("POST", fallbackPath + "/statuses",
                Map.of("name", "Wont fix", "category", "DONE", "countsAsDelivery", false)), 201);
        String noDonePath = boardPath(id(noDone));
        empty(owner.write("DELETE", "/api/statuses/" + id(noDone.path("statuses").get(2)), null));

        String due = "2024-05-10";
        homeTask(owner, mainPath, "No due", started, member.id, "URGENT", null);
        homeTask(owner, mainPath, "First-column urgent", first, member.id, "URGENT", due);
        homeTask(owner, mainPath, "Started low", started, member.id, "LOW", due);
        var parent = homeTask(owner, mainPath, "Started high first", started, member.id, "HIGH", due);
        homeTask(owner, mainPath, "Started medium", started, member.id, "MEDIUM", due);
        homeTask(owner, mainPath, "Started urgent", started, member.id, "URGENT", due);
        var child = createTask(owner, mainPath, Map.of("title", "Started high second", "statusId", started,
                "assigneeId", member.id, "priority", "HIGH", "dueDate", due, "parentId", id(parent)));
        homeTask(owner, mainPath, "To do outside first column", todo, member.id, "HIGH", due);
        homeTask(owner, mainPath, "No due and not started", first, member.id, "LOW", null);
        homeTask(owner, fallbackPath, "Earlier due", id(fallback.path("statuses").get(0)), member.id, "LOW", "2024-05-09");
        homeTask(owner, noDonePath, "Later due", id(noDone.path("statuses").get(0)), member.id, "URGENT", "2024-05-11");
        homeTask(owner, mainPath, "Assigned to owner", started, owner.id, "URGENT", "2024-05-01");
        homeTask(owner, mainPath, "Member finished", delivered, member.id, "URGENT", "2024-05-01");
        homeTask(owner, mainPath, "Member canceled", canceled, member.id, "URGENT", "2024-05-01");

        var home = body(member.get(homePath(team)), 200);
        assertThat(home.path("unassignedTasks").path("count").asLong()).isZero();
        assertThat(home.path("unassignedTasks").path("tasks").isArray()).isTrue();
        assertThat(home.path("unassignedTasks").path("tasks")).isEmpty();
        var myTasks = home.path("myTasks");
        assertThat(myTasks.path("count").asLong()).isEqualTo(11);
        var rows = myTasks.path("tasks");
        assertThat(values(rows, "taskTitle")).containsExactly("Earlier due", "Started urgent", "Started high first",
                "Started high second", "Started medium", "Started low", "First-column urgent", "To do outside first column",
                "Later due", "No due", "No due and not started");
        assertThat(rows.get(0).path("finishStatusId").asString()).isEqualTo(fallbackDone);
        assertThat(rows.get(1).path("finishStatusId").asString()).isEqualTo(delivered);
        assertThat(rows.get(8).path("finishStatusId").isNull()).isTrue();
        assertThat(rows.get(9).path("dueDate").isNull()).isTrue();
        assertThat(values(rows, "started")).containsExactly("false", "true", "true", "true", "true", "true", "false",
                "false", "false", "true", "false");
        var childRow = rows.get(3);
        assertThat(childRow.path("taskId").asString()).isEqualTo(id(child));
        assertThat(childRow.path("taskNumber").asLong()).isEqualTo(child.path("number").asLong());
        assertThat(childRow.path("parentNumber").asLong()).isEqualTo(parent.path("number").asLong());
        assertThat(childRow.path("statusId").asString()).isEqualTo(started);
        assertThat(childRow.path("statusName").asString()).isEqualTo(main.path("statuses").get(1).path("name").asString());
        assertThat(childRow.path("priority").asString()).isEqualTo("HIGH");

        var boards = home.path("boards");
        assertThat(boards).hasSize(4);
        assertHomeBoard(boards, id(main), 3, 7, 2);
        assertHomeBoard(boards, id(fallback), 1, 0, 0);
        assertHomeBoard(boards, id(noDone), 1, 0, 0);
        assertHomeBoard(boards, id(emptyBoard), 0, 0, 0);
    }

    @Test
    void showsOnlyAllowedRecentActivityAndKeepsFormerMembersAsActors() throws Exception {
        var owner = login("home-activity-owner", "en");
        var former = login("home-activity-former", "en");
        var outsider = login("home-activity-outsider", "en");
        String team = createTeam(owner);
        addMember(team, former, "MEMBER");
        var historyBoard = createBoard(owner, team, "History");
        var commentsBoard = createBoard(owner, team, "Comments");
        var tasksBoard = createBoard(owner, team, "Tasks only");
        var emptyBoard = createBoard(owner, team, "Empty");
        database.sql("UPDATE boards SET created_at = TIMESTAMPTZ '2024-01-01 00:00Z' WHERE team_id = :team")
                .param("team", UUID.fromString(team)).update();
        var historyTask = historicTask(owner, boardPath(id(historyBoard)), Map.of("title", "Original"), "2024-01-02T00:00:00Z");
        var commentTask = historicTask(owner, boardPath(id(commentsBoard)), Map.of("title", "Thread"), "2024-01-02T00:00:00Z");
        var onlyTask = historicTask(owner, boardPath(id(tasksBoard)), Map.of("title", "Only a task"), "2024-01-10T00:00:00Z");
        database.sql("UPDATE task_history SET at = TIMESTAMPTZ '2024-01-01 00:00Z' WHERE task_id = :task")
                .param("task", UUID.fromString(id(onlyTask))).update();

        String task = taskPath(id(historyTask));
        var label = createLabel(owner, boardPath(id(historyBoard)), "Internal label", "purple");
        body(owner.write("PATCH", task, Map.of("title", "Renamed", "description", "Private description", "priority", "URGENT",
                "assigneeId", former.id, "dueDate", "2024-02-01", "labelIds", List.of(id(label)), "version", 0)), 200);
        move(owner, id(historyTask), id(historyBoard.path("statuses").get(1)), null, null);
        body(former.upload(task, "report.txt", "text/plain", new byte[] {1}), 201);
        logTime(former, task, 45, "2024-01-02");
        database.sql("""
                UPDATE task_history SET at = TIMESTAMPTZ '2024-01-01 00:00Z' + INTERVAL '1 day' *
                    CASE field WHEN 'title' THEN 11 WHEN 'time_entry' THEN 10 WHEN 'attachment' THEN 7
                        WHEN 'dueDate' THEN 6 WHEN 'assignee' THEN 5 WHEN 'status' THEN 4 ELSE 2 END
                WHERE task_id = :task AND field <> 'created'
                """).param("task", UUID.fromString(id(historyTask))).update();

        var comment = body(former.write("POST", taskPath(id(commentTask)) + "/comments",
                Map.of("body", "Keep this comment text out of the team feed")), 201);
        database.sql("""
                UPDATE comments SET created_at = TIMESTAMPTZ '2024-01-09 00:00Z',
                    edited_at = TIMESTAMPTZ '2024-01-14 00:00Z' WHERE id = :id
                """).param("id", UUID.fromString(id(comment))).update();
        empty(owner.write("DELETE", "/api/teams/" + team + "/members/" + former.id, null));

        String foreignTeam = createTeam(outsider);
        addMember(foreignTeam, owner, "MEMBER");
        var foreign = createBoard(outsider, foreignTeam, "Another team");
        createTask(outsider, boardPath(id(foreign)), Map.of("title", "Private task", "assigneeId", owner.id));
        String endpoint = homePath(team);
        var response = owner.get(endpoint);
        var home = body(response, 200);
        assertThat(response.body()).doesNotContain("Keep this comment text", "Private description", "Private task", "time_entry");
        assertThat(home.path("myTasks").path("count").asLong()).isZero();

        var boards = home.path("boards");
        assertThat(values(boards, "boardId")).containsExactly(id(commentsBoard), id(historyBoard), id(tasksBoard), id(emptyBoard));
        assertThat(values(boards, "lastActivityAt")).containsExactly("2024-01-14T00:00:00Z", "2024-01-12T00:00:00Z",
                "2024-01-10T00:00:00Z", "2024-01-01T00:00:00Z");

        var activity = home.path("activity");
        assertThat(values(activity, "kind")).containsExactly("COMMENT", "HISTORY", "HISTORY", "HISTORY",
                "HISTORY", "HISTORY", "HISTORY", "HISTORY");
        assertThat(values(activity, "at")).isSortedAccordingTo(Comparator.reverseOrder());
        var commentActivity = activity.get(0);
        assertThat(id(commentActivity)).isEqualTo(id(comment));
        assertThat(id(commentActivity.path("actor"))).isEqualTo(former.id);
        assertThat(commentActivity.path("actor").path("name").asString()).isEqualTo("home-activity-former");
        assertThat(commentActivity.path("at").asString()).isEqualTo("2024-01-09T00:00:00Z");
        assertThat(commentActivity.path("taskId").asString()).isEqualTo(id(commentTask));
        assertThat(commentActivity.path("taskTitle").asString()).isEqualTo("Thread");
        assertThat(commentActivity.path("boardId").asString()).isEqualTo(id(commentsBoard));
        assertThat(commentActivity.path("boardName").asString()).isEqualTo("Comments");
        for (String field : List.of("field", "oldValue", "newValue")) {
            assertThat(commentActivity.path(field).isNull()).isTrue();
        }

        var history = body(owner.get(task + "/history"), 200);
        var taskEvents = activity.valueStream().filter(row -> row.path("taskId").asString().equals(id(historyTask))).toList();
        assertThat(taskEvents).extracting(row -> row.path("field").asString())
                .containsExactly("attachment", "dueDate", "assignee", "status", "created");
        for (var event : taskEvents) {
            var source = history.valueStream().filter(entry -> id(entry).equals(id(event))).findFirst().orElseThrow();
            assertThat(event.path("oldValue")).isEqualTo(source.path("oldValue"));
            assertThat(event.path("newValue")).isEqualTo(source.path("newValue"));
        }
        for (String field : List.of("attachment", "assignee", "status")) {
            var event = taskEvents.stream().filter(row -> row.path("field").asString().equals(field)).findFirst().orElseThrow();
            assertThat(event.path("newValue").isObject()).isTrue();
        }
        hidden(outsider.get(endpoint));
        hidden(former.get(endpoint));
        problem(new Browser("en").get(endpoint), 401, "auth.unauthenticated");
        String token = body(owner.write("POST", "/api/me/access-tokens", Map.of("name", "Home client")), 201)
                .path("token").asString();
        problem(owner.send(owner.request(endpoint).header("Authorization", "Bearer " + token).GET()), 403, "auth.token_scope");
    }

    @Test
    void listsOnlyOpenUnassignedTasksCreatedByTheRequesterOnTheSelectedTeam() throws Exception {
        var owner = login("home-unassigned-owner", "en");
        var member = login("home-unassigned-member", "en");
        String team = createTeam(owner);
        addMember(team, member, "MEMBER");
        var board = createBoard(owner, team, "Shared board");
        String path = boardPath(id(board));
        String started = id(board.path("statuses").get(1));
        String finished = id(board.path("statuses").get(2));

        var noDue = createTask(member, path, Map.of("title", "Unscheduled", "statusId", started, "priority", "URGENT"));
        var toDo = createTask(member, path, Map.of("title", "To do", "dueDate", "2024-05-01", "priority", "URGENT"));
        var inProgress = createTask(member, path,
                Map.of("title", "In progress", "statusId", started, "dueDate", "2024-05-01", "priority", "LOW"));
        var assigned = createTask(member, path, Map.of("title", "Assigned to me", "assigneeId", member.id));
        createTask(member, path, Map.of("title", "Assigned to someone else", "assigneeId", owner.id));
        createTask(member, path, Map.of("title", "Finished", "statusId", finished));
        var byOwner = createTask(owner, path, Map.of("title", "Created by someone else"));
        var foreignBoard = createBoard(member, createTeam(member), "Another team");
        createTask(member, boardPath(id(foreignBoard)), Map.of("title", "Unassigned from another team"));

        String endpoint = homePath(team);
        var home = body(member.get(endpoint), 200);
        var unassigned = home.path("unassignedTasks");
        assertThat(unassigned.path("count").asLong()).isEqualTo(3);
        assertThat(values(unassigned.path("tasks"), "taskId")).containsExactly(id(inProgress), id(toDo), id(noDue));
        assertThat(values(unassigned.path("tasks"), "started")).containsExactly("true", "false", "true");
        assertThat(values(unassigned.path("tasks"), "finishStatusId")).containsOnly(finished);
        assertThat(values(home.path("myTasks").path("tasks"), "taskId")).containsExactly(id(assigned));
        var ownerTasks = body(owner.get(endpoint), 200).path("unassignedTasks");
        assertThat(ownerTasks.path("count").asLong()).isEqualTo(1);
        assertThat(values(ownerTasks.path("tasks"), "taskId")).containsExactly(id(byOwner));

        body(member.write("PATCH", taskPath(id(inProgress)), Map.of("assigneeId", member.id, "version", 0)), 200);
        var after = body(member.get(endpoint), 200);
        assertThat(after.path("unassignedTasks").path("count").asLong()).isEqualTo(2);
        assertThat(values(after.path("unassignedTasks").path("tasks"), "taskId")).containsExactly(id(toDo), id(noDue));
        assertThat(values(after.path("myTasks").path("tasks"), "taskId")).containsExactly(id(inProgress), id(assigned));
    }

    @Test
    void limitsMyTasksAndActivityAcrossALargeHistory() throws Exception {
        var owner = login("home-limit-owner", "en");
        String team = createTeam(owner);
        var board = createBoard(owner, team, "Large history");
        String status = id(board.path("statuses").get(0));
        var task = historicTask(owner, boardPath(id(board)), Map.of("title", "History", "assigneeId", owner.id), "2024-01-01T00:00:00Z");
        var taskId = UUID.fromString(id(task));
        var ownerId = UUID.fromString(owner.id);
        database.sql("""
                INSERT INTO tasks (id, board_id, number, status_id, title, priority, creator_id, assignee_id, position,
                                   created_at, updated_at)
                SELECT gen_random_uuid(), :board, n, :status, 'Backlog', 'MEDIUM', :owner,
                       CASE WHEN n <= 106 THEN :owner END, 'z' || n || 'a',
                       TIMESTAMPTZ '2024-01-01 00:00Z', TIMESTAMPTZ '2024-01-01 00:00Z'
                FROM generate_series(2, 212) AS seq(n)
                """).param("board", UUID.fromString(id(board))).param("status", UUID.fromString(status))
                .param("owner", ownerId).update();
        database.sql("""
                INSERT INTO task_history (id, task_id, actor_id, field, at)
                SELECT gen_random_uuid(), :task, :owner, 'time_entry', TIMESTAMPTZ '2024-02-01 00:00Z' + n * INTERVAL '1 second'
                FROM generate_series(1, 100000) AS seq(n)
                """).param("task", taskId).param("owner", ownerId).update();
        database.sql("""
                INSERT INTO task_history (id, task_id, actor_id, field, at, new_value)
                SELECT gen_random_uuid(), :task, :owner, 'dueDate', TIMESTAMPTZ '2024-01-02 00:00Z' + n * INTERVAL '1 second',
                       to_jsonb((DATE '2024-05-01' + n)::text)
                FROM generate_series(1, 35) AS seq(n)
                """).param("task", taskId).param("owner", ownerId).update();
        database.sql("""
                INSERT INTO comments (id, task_id, author_id, body, created_at)
                SELECT gen_random_uuid(), id, :owner, 'Invisible comment', TIMESTAMPTZ '2024-01-03 00:00Z'
                FROM tasks WHERE board_id = :board AND number = 106
                """).param("owner", ownerId).param("board", UUID.fromString(id(board))).update();

        var home = body(owner.get(homePath(team)), 200);
        assertThat(home.path("myTasks").path("count").asLong()).isEqualTo(106);
        var myTasks = home.path("myTasks").path("tasks");
        assertThat(myTasks).hasSize(100);
        assertThat(myTasks.valueStream().mapToInt(row -> row.path("taskNumber").asInt()).toArray())
                .containsExactly(IntStream.rangeClosed(1, 100).toArray());
        assertThat(home.path("unassignedTasks").path("count").asLong()).isEqualTo(106);
        var unassigned = home.path("unassignedTasks").path("tasks");
        assertThat(unassigned).hasSize(100);
        assertThat(unassigned.valueStream().mapToInt(row -> row.path("taskNumber").asInt()).toArray())
                .containsExactly(IntStream.rangeClosed(107, 206).toArray());
        var activity = home.path("activity");
        assertThat(activity).hasSize(30);
        assertThat(activity.get(0).path("kind").asString()).isEqualTo("COMMENT");
        assertThat(activity.get(0).path("taskNumber").asInt()).isEqualTo(106);
        var at = Instant.parse("2024-01-02T00:00:00Z");
        for (int i = 1; i < activity.size(); i++) {
            var event = activity.get(i);
            assertThat(event.path("field").asString()).isEqualTo("dueDate");
            assertThat(Instant.parse(event.path("at").asString())).isEqualTo(at.plusSeconds(36 - i));
        }
    }

    private JsonNode homeTask(Browser owner, String board, String title, String status, String assignee,
                              String priority, String due) throws Exception {
        var data = new HashMap<String, Object>(Map.of("title", title, "statusId", status, "assigneeId", assignee,
                "priority", priority));
        data.put("dueDate", due);
        return createTask(owner, board, data);
    }

    private static String homePath(String team) {
        return "/api/teams/" + team + "/home";
    }

    private static void assertHomeBoard(JsonNode boards, String boardId, long notStarted, long inProgress, long finished) {
        var board = boards.valueStream().filter(row -> row.path("boardId").asString().equals(boardId)).findFirst().orElseThrow();
        assertThat(board.path("notStarted").asLong()).isEqualTo(notStarted);
        assertThat(board.path("inProgress").asLong()).isEqualTo(inProgress);
        assertThat(board.path("finished").asLong()).isEqualTo(finished);
    }

    private JsonNode historicTask(Browser owner, String board, Map<String, Object> data, String createdAt,
                                  StatusChange... changes) throws Exception {
        var task = createTask(owner, board, data);
        var taskId = UUID.fromString(id(task));
        database.sql("UPDATE tasks SET created_at = CAST(:created AS timestamptz) WHERE id = :task")
                .param("task", taskId).param("created", createdAt).update();
        database.sql("UPDATE task_history SET at = CAST(:created AS timestamptz) WHERE task_id = :task AND field = 'created'")
                .param("task", taskId).param("created", createdAt).update();
        for (var change : changes) {
            database.sql("""
                    INSERT INTO task_history (id, task_id, actor_id, field, old_value, new_value, at)
                    VALUES (gen_random_uuid(), :task, :actor, 'status', CAST(:old AS jsonb), CAST(:new AS jsonb),
                            CAST(:at AS timestamptz))
                    """).param("task", taskId).param("actor", UUID.fromString(owner.id)).param("at", change.at())
                    .param("old", json.writeValueAsString(Map.of("id", change.oldStatus(), "name", "Historical name")))
                    .param("new", json.writeValueAsString(Map.of("id", change.newStatus(), "name", "Historical name"))).update();
        }
        return task;
    }

    private static String progressPath(String team) {
        return "/api/teams/" + team + "/reports/progress";
    }

    private static StatusChange change(String oldStatus, String newStatus, String at) {
        return new StatusChange(oldStatus, newStatus, at);
    }

    private record StatusChange(String oldStatus, String newStatus, String at) {
    }

    private static void assertAttention(JsonNode attention, String bucket, String... taskIds) {
        var list = attention.path(bucket);
        assertThat(list.path("count").asLong()).isEqualTo(taskIds.length);
        assertThat(values(list.path("tasks"), "taskId")).containsExactly(taskIds);
    }

    private JsonNode logTime(Browser browser, String task, int minutes, String date) throws Exception {
        return body(browser.write("POST", task + "/time-entries", Map.of("minutes", minutes, "workedOn", date)), 201);
    }

    private Browser login(String name, String language) throws Exception {
        var browser = new Browser(language);
        browser.get("/api/me");
        var user = body(browser.write("POST", "/api/dev/login", Map.of("email", name + "@example.test", "name", name)), 200);
        browser.id = id(user);
        body(browser.get("/api/me"), 200);
        return browser;
    }

    private String createTeam(Browser browser) throws Exception {
        return id(body(browser.write("POST", "/api/teams", Map.of("name", "Work team")), 201));
    }

    private void addMember(String team, Browser user, String role) {
        database.sql("""
                INSERT INTO team_members (team_id, user_id, role, joined_at)
                VALUES (:team, :user, :role, CURRENT_TIMESTAMP)
                """).param("team", UUID.fromString(team)).param("user", UUID.fromString(user.id))
                .param("role", role).update();
    }

    private JsonNode createBoard(Browser browser, String team, String name) throws Exception {
        return body(browser.write("POST", "/api/teams/" + team + "/boards", Map.of("name", name)), 201);
    }

    private JsonNode createLabel(Browser browser, String board, String name, String color) throws Exception {
        return body(browser.write("POST", board + "/labels", Map.of("name", name, "color", color)), 201);
    }

    private JsonNode createTask(Browser browser, String board, Map<String, Object> data) throws Exception {
        return body(browser.write("POST", board + "/tasks", data), 201);
    }

    private JsonNode move(Browser browser, String taskId, String statusId, String after, String before) throws Exception {
        var data = new HashMap<String, Object>();
        data.put("statusId", statusId);
        data.put("afterTaskId", after);
        data.put("beforeTaskId", before);
        return body(browser.write("POST", taskPath(taskId) + "/move", data), 200);
    }

    private void invalidMove(Browser browser, String taskId, Map<String, Object> data) throws Exception {
        problem(browser.write("POST", taskPath(taskId) + "/move", data), 400, "task.invalid_position");
    }

    private JsonNode body(HttpResponse<String> response, int expected) {
        assertThat(response.statusCode()).as("%s %s: %s", response.request().method(), response.uri(), response.body())
                .isEqualTo(expected);
        return json.readTree(response.body());
    }

    private void problem(HttpResponse<String> response, int expected, String code) {
        var body = body(response, expected);
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/problem+json");
        assertThat(body.path("code").asString()).isEqualTo(code);
    }

    private void hidden(HttpResponse<String> response) {
        problem(response, 404, "resource.not_found");
    }

    private static void empty(HttpResponse<String> response) {
        assertThat(response.statusCode()).as("DELETE %s: %s", response.uri(), response.body()).isEqualTo(204);
        assertThat(response.body()).isEmpty();
    }

    private static String boardPath(String id) {
        return "/api/boards/" + id;
    }

    private static String taskPath(String id) {
        return "/api/tasks/" + id;
    }

    private static String id(JsonNode item) {
        return item.path("id").asString();
    }

    private static List<String> ids(JsonNode items) {
        return values(items, "id");
    }

    private static List<String> values(JsonNode items, String field) {
        var values = new ArrayList<String>();
        items.forEach(item -> values.add(item.path(field).asString()));
        return values;
    }

    private final class Browser {
        private final CookieManager cookies = new CookieManager();
        private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).build();
        private final String language;
        private String id;

        private Browser(String language) {
            this.language = language;
        }

        HttpResponse<String> get(String path) throws Exception {
            return send(request(path).GET());
        }

        HttpResponse<String> write(String method, String path, Object payload) throws Exception {
            var request = request(path).header("X-XSRF-TOKEN", csrf());
            if (payload == null) {
                return send(request.method(method, HttpRequest.BodyPublishers.noBody()));
            }
            String data = payload instanceof String raw ? raw : json.writeValueAsString(payload);
            return send(request.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(data)));
        }

        HttpResponse<String> upload(String taskPath, String fileName, String contentType, byte[] bytes)
                throws Exception {
            return upload(taskPath, fileName, contentType, bytes, true);
        }

        HttpResponse<String> upload(String taskPath, String fileName, String contentType, byte[] bytes,
                boolean withCsrf) throws Exception {
            return upload(taskPath, fileName, contentType, bytes, withCsrf, false);
        }

        HttpResponse<String> upload(String taskPath, String fileName, String contentType, byte[] bytes,
                boolean withCsrf, boolean expectContinue) throws Exception {
            String boundary = "OpenDashboard-boundary";
            String part = "--" + boundary + "\r\n"
                    + "Content-Disposition: form-data; name=\"file\"; filename=\"" + fileName + "\"\r\n"
                    + "Content-Type: " + contentType + "\r\n\r\n";
            var content = HttpRequest.BodyPublishers.concat(HttpRequest.BodyPublishers.ofString(part),
                    HttpRequest.BodyPublishers.ofByteArray(bytes),
                    HttpRequest.BodyPublishers.ofString("\r\n--" + boundary + "--\r\n"));
            var request = request(taskPath + "/attachments").expectContinue(expectContinue)
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary).POST(content);
            if (withCsrf) {
                request.header("X-XSRF-TOKEN", csrf());
            }
            return send(request);
        }

        HttpResponse<byte[]> download(String path, String... validators) throws Exception {
            var request = request(path).GET();
            for (String validator : validators) {
                request.header("If-None-Match", validator);
            }
            return client.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
        }

        private String csrf() {
            return cookies.getCookieStore().getCookies().stream().filter(cookie -> cookie.getName().equals("XSRF-TOKEN"))
                    .findFirst().map(HttpCookie::getValue).orElseThrow();
        }

        private HttpRequest.Builder request(String path) {
            return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .timeout(Duration.ofSeconds(10)).header("Accept-Language", language);
        }

        private HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        }
    }

    @TestConfiguration
    static class EventConfiguration {
        @Bean
        TaskEvents taskEvents() {
            return new TaskEvents();
        }
    }

    static class TaskEvents {
        private final ConcurrentLinkedQueue<Object> published = new ConcurrentLinkedQueue<>();
        private final Set<UUID> rollbackOnAttachmentChange = ConcurrentHashMap.newKeySet();

        @EventListener({TaskCreated.class, TaskChanged.class, TaskMoved.class, TaskDeleted.class,
                CommentAdded.class, CommentEdited.class, CommentDeleted.class, AttachmentAdded.class, AttachmentRemoved.class})
        public void record(Object event) {
            if (event instanceof AttachmentAdded added && rollbackOnAttachmentChange.remove(added.taskId())) {
                throw new IllegalStateException("Force rollback after the attachment is stored and recorded");
            }
            published.add(event);
        }

        <T> List<T> of(Class<T> type) {
            return published.stream().filter(type::isInstance).map(type::cast).toList();
        }
    }
}
