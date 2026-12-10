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
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;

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
