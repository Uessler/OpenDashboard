package dev.opendashboard;

import dev.opendashboard.shared.FractionalIndex;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskCreated;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.TaskMoved;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import javax.sql.DataSource;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;

import static java.util.concurrent.Executors.newFixedThreadPool;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET="})
class WorkIntegrationTest extends PostgresIntegrationTest {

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
        invalidMove(owner, last, Map.of("statusId", columns.get(0)));
        invalidMove(owner, first, Map.of("statusId", columns.get(1), "beforeTaskId", middle));

        move(owner, middle, columns.get(1), null, last);
        move(owner, first, columns.get(1), last, null);
        assertThat(ids(body(owner.get(path + "/tasks"), 200))).containsExactly(middle, last, first);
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
            String csrf = cookies.getCookieStore().getCookies().stream().filter(cookie -> cookie.getName().equals("XSRF-TOKEN"))
                    .findFirst().map(HttpCookie::getValue).orElseThrow();
            var request = request(path).header("X-XSRF-TOKEN", csrf);
            if (payload == null) {
                return send(request.method(method, HttpRequest.BodyPublishers.noBody()));
            }
            String data = payload instanceof String raw ? raw : json.writeValueAsString(payload);
            return send(request.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(data)));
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

        @EventListener({TaskCreated.class, TaskChanged.class, TaskMoved.class, TaskDeleted.class})
        public void record(Object event) {
            published.add(event);
        }

        <T> List<T> of(Class<T> type) {
            return published.stream().filter(type::isInstance).map(type::cast).toList();
        }
    }
}
