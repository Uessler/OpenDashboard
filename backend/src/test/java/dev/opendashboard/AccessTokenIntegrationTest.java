package dev.opendashboard;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AccessTokenIntegrationTest extends PostgresIntegrationTest {

    private static final String TOKENS = "/api/me/access-tokens";
    private static final String ME = "/api/me";

    @LocalServerPort
    private int port;

    @Autowired
    private JsonMapper json;

    @Autowired
    private JdbcClient database;

    private final HttpClient bearerClient = HttpClient.newHttpClient();

    @Test
    void managesOnlyActiveTokensAndNeverListsTheSecret() throws Exception {
        Browser owner = login("Owner");
        Browser other = login("Other");
        var first = createToken(owner, Map.of("name", "Temporary", "expiresInDays", 30));
        var second = createToken(owner, Map.of("name", "Ongoing"));
        String secret = first.path("token").asString();
        UUID firstId = UUID.fromString(id(first));

        assertThat(firstId.version()).isEqualTo(7);
        assertThat(secret).matches("odp_[A-Za-z0-9_-]{43}");
        assertThat(first.path("prefix").asString()).isEqualTo(secret.substring(0, 10));
        assertThat(first.path("lastUsedAt").isNull()).isTrue();
        assertThat(Instant.parse(first.path("expiresAt").asString()))
                .isEqualTo(Instant.parse(first.path("createdAt").asString()).plus(Duration.ofDays(30)));
        assertThat(second.path("expiresAt").isNull()).isTrue();

        byte[] storedHash = database.sql("SELECT token_hash FROM personal_access_tokens WHERE id = :id")
                .param("id", firstId).query((row, index) -> row.getBytes(1)).single();
        assertThat(storedHash).isEqualTo(MessageDigest.getInstance("SHA-256")
                .digest(secret.getBytes(StandardCharsets.UTF_8)));

        var active = body(owner.send("GET", TOKENS, null, false), 200);
        assertThat(active).hasSize(2);
        assertThat(id(active.get(0))).isEqualTo(id(second));
        assertThat(id(active.get(1))).isEqualTo(id(first));
        assertThat(active).allSatisfy(item -> assertThat(item.has("token")).isFalse());
        assertThat(body(other.send("GET", TOKENS, null, false), 200)).isEmpty();

        String secondSecret = second.path("token").asString();
        tokenBody(bearer("GET", ME, null, secondSecret), 200);
        problem(other.send("DELETE", TOKENS + "/" + id(second), null, true), 404, "resource.not_found");
        assertThat(owner.send("DELETE", TOKENS + "/" + id(second), null, true).statusCode()).isEqualTo(204);
        invalid(bearer("GET", ME, null, secondSecret));

        expire(id(first));
        invalid(bearer("GET", ME, null, secret));
        assertThat(body(owner.send("GET", TOKENS, null, false), 200)).isEmpty();
    }

    @Test
    void rejectsInvalidCreationAndStillRequiresCsrfForSessions() throws Exception {
        Browser owner = login("Owner");
        problem(owner.send("POST", TOKENS, Map.of("name", "No CSRF"), false), 403, "auth.csrf_invalid");
        problem(owner.send("POST", TOKENS, Map.of("name", " "), true), 400, "request.validation_failed");
        problem(owner.send("POST", TOKENS, Map.of("name", "x".repeat(81)), true), 400, "request.validation_failed");
        problem(owner.send("POST", TOKENS, Map.of("name", "Unsupported", "expiresInDays", 60), true),
                400, "request.validation_failed");
        var issued = createToken(owner, """
                {"name":"No expiration","expiresInDays":null}
                """);
        assertThat(issued.path("expiresAt").isNull()).isTrue();
    }

    @Test
    void usesBearerIdentityEvenWhenAnotherUsersSessionIsPresent() throws Exception {
        Browser browser = login("Browser");
        Browser owner = login("Token owner");
        String token = createToken(owner, Map.of("name", "Client")).path("token").asString();
        String header = "Bearer " + token;

        assertThat(id(body(browser.send("GET", ME, null, false, header), 200))).isEqualTo(owner.id);
        var response = browser.send("GET", ME, null, false, header);
        noCookies(response);
        assertThat(response.headers().allValues("WWW-Authenticate")).isEmpty();

        invalid(browser.send("GET", ME, null, false, "Bearer odp_short"));
        invalid(browser.send("GET", ME, null, false, "Bearer odp_" + "A".repeat(43)));
        invalid(browser.send("GET", ME, null, false, header, "Basic dummy"));
        invalid(browser.send("GET", ME, null, false, "Basic dummy, " + header));
        assertThat(id(body(browser.send("GET", ME, null, false, "Basic dummy"), 200))).isEqualTo(browser.id);
        assertThat(id(body(browser.send("GET", ME, null, false), 200))).isEqualTo(browser.id);
    }

    @Test
    void limitsScopeToExactMethodsAndPaths() throws Exception {
        Browser owner = login("Owner");
        var issued = createToken(owner, Map.of("name", "Client"));
        String token = issued.path("token").asString();
        String task = "/api/tasks/" + UUID.randomUUID();
        for (String path : List.of(TOKENS, ME + "/", task + "/hooks", task + "/attachments", task + "/history",
                "/api/boards/" + UUID.randomUUID() + "/events", "/actuator/health")) {
            tokenProblem(bearer("GET", path, null, token), 403, "auth.token_scope");
        }
        for (String path : List.of(TOKENS, "/logout", "/api/dev/login")) {
            tokenProblem(bearer("POST", path, Map.of(), token), 403, "auth.token_scope");
        }
        tokenProblem(bearer("DELETE", TOKENS + "/" + id(issued), null, token), 403, "auth.token_scope");
        tokenProblem(bearer("DELETE", task, null, token), 403, "auth.token_scope");
        tokenProblem(bearer("PATCH", ME, Map.of("locale", "en"), token), 403, "auth.token_scope");
        tokenProblem(bearer("OPTIONS", ME, null, token), 403, "auth.token_scope");

        var head = bearer("HEAD", ME, null, token);
        assertThat(head.statusCode()).isEqualTo(403);
        noCookies(head);
    }

    @Test
    void createsEditsAndMovesAsTheOwnerWithoutCsrfAndKeepsTeamIsolation() throws Exception {
        Browser owner = login("Owner");
        Browser other = login("Other");
        String token = createToken(owner, Map.of("name", "Client")).path("token").asString();
        String othersToken = createToken(other, Map.of("name", "Other client")).path("token").asString();
        String team = id(body(owner.send("POST", "/api/teams", Map.of("name", "Private team"), true), 201));
        String boards = "/api/teams/" + team + "/boards";
        var board = body(owner.send("POST", boards, Map.of("name", "MCP tasks"), true), 201);
        String tasks = "/api/boards/" + id(board) + "/tasks";

        var createWithHooks = Map.of("title", "Forbidden hooks", "hooks",
                List.of(Map.of("trigger", "ANY_CHANGE", "recipientIds", List.of(owner.id))));
        tokenProblem(bearer("POST", tasks, createWithHooks, token), 403, "auth.token_scope");
        tokenProblem(bearer("POST", tasks, Map.of("title", "Invalid hook", "hooks", List.of(Map.of())), token),
                403, "auth.token_scope");
        assertThat(tokenBody(bearer("GET", tasks, null, token), 200)).isEmpty();

        var created = tokenBody(bearer("POST", tasks, Map.of("title", "From a token", "hooks", List.of()), token), 201);
        assertThat(created.path("creatorId").asString()).isEqualTo(owner.id);
        String task = "/api/tasks/" + id(created);
        assertThat(id(tokenBody(bearer("GET", task, null, token), 200))).isEqualTo(id(created));
        var edited = tokenBody(bearer("PATCH", task,
                Map.of("title", "Edited", "version", created.path("version").asLong()), token), 200);
        assertThat(edited.path("title").asString()).isEqualTo("Edited");
        String target = id(board.path("statuses").get(1));
        var moved = tokenBody(bearer("POST", task + "/move", Map.of("statusId", target), token), 200);
        assertThat(moved.path("statusId").asString()).isEqualTo(target);

        var history = body(owner.send("GET", task + "/history", null, false), 200);
        assertThat(history).hasSizeGreaterThanOrEqualTo(2);
        assertThat(history).allSatisfy(event -> assertThat(id(event.path("actor"))).isEqualTo(owner.id));
        tokenProblem(bearer("GET", task, null, othersToken), 404, "resource.not_found");
        tokenProblem(bearer("PATCH", task,
                Map.of("title", "Other team", "version", moved.path("version").asLong()), othersToken), 404,
                "resource.not_found");
    }

    @Test
    void allowsReadingAndLoggingTimeWithPatButRejectsOtherTimeRoutes() throws Exception {
        Browser owner = login("Time owner");
        Browser other = login("Other owner");
        String token = createToken(owner, Map.of("name", "Time client")).path("token").asString();
        String outsidersToken = createToken(other, Map.of("name", "Other time client")).path("token").asString();
        String team = id(body(owner.send("POST", "/api/teams", Map.of("name", "Time team"), true), 201));
        String board = id(body(owner.send("POST", "/api/teams/" + team + "/boards", Map.of("name", "Time"), true), 201));
        String taskId = id(body(owner.send("POST", "/api/boards/" + board + "/tasks", Map.of("title", "Time"), true), 201));
        String task = "/api/tasks/" + taskId;
        String entries = task + "/time-entries";

        var entry = tokenBody(bearer("POST", entries, Map.of("minutes", 20, "workedOn", "2024-01-01"), token), 201);
        assertThat(id(entry.path("user"))).isEqualTo(owner.id);
        assertThat(tokenBody(bearer("GET", entries, null, token), 200).path("totalMinutes").asLong()).isEqualTo(20);
        assertThat(tokenBody(bearer("GET", task, null, token), 200).path("timeSpentMinutes").asLong()).isEqualTo(20);
        tokenProblem(bearer("GET", entries, null, outsidersToken), 404, "resource.not_found");
        tokenProblem(bearer("POST", entries, Map.of("minutes", 20, "workedOn", "2024-01-01"), outsidersToken),
                404, "resource.not_found");
        String path = "/api/time-entries/" + id(entry);
        tokenProblem(bearer("PATCH", path, Map.of("minutes", 30, "version", 0), token), 403, "auth.token_scope");
        tokenProblem(bearer("DELETE", path, null, token), 403, "auth.token_scope");
        tokenProblem(bearer("GET", "/api/teams/" + team + "/reports/time?from=2024-01-01&to=2024-01-01",
                null, token), 403, "auth.token_scope");
    }

    @Test
    void serializesIssuanceAtTheActiveTokenLimit() throws Exception {
        Browser owner = login("Owner");
        var payload = Map.of("name", "Token");
        var oldest = createToken(owner, payload);
        for (int index = 1; index < 19; index++) {
            createToken(owner, payload);
        }

        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> owner.send("POST", TOKENS, payload, true));
            var second = executor.submit(() -> owner.send("POST", TOKENS, payload, true));
            var responses = List.of(first.get(), second.get());
            assertThat(responses).extracting(HttpResponse::statusCode).containsExactlyInAnyOrder(201, 400);
            problem(responses.stream().filter(response -> response.statusCode() == 400).findFirst().orElseThrow(),
                    400, "access_token.limit_reached");
        }
        assertThat(body(owner.send("GET", TOKENS, null, false), 200)).hasSize(20);
        expire(id(oldest));
        createToken(owner, payload);
        assertThat(body(owner.send("GET", TOKENS, null, false), 200)).hasSize(20);
    }

    @Test
    void touchesLastUsedAtOnlyWhenDue() throws Exception {
        Browser owner = login("Owner");
        var issued = createToken(owner, Map.of("name", "Client"));
        String token = issued.path("token").asString();
        tokenBody(bearer("GET", ME, null, token), 200);
        var first = body(owner.send("GET", TOKENS, null, false), 200).get(0).path("lastUsedAt");
        assertThat(first.isTextual()).isTrue();

        tokenBody(bearer("GET", ME, null, token), 200);
        assertThat(body(owner.send("GET", TOKENS, null, false), 200).get(0).path("lastUsedAt")).isEqualTo(first);
        database.sql("UPDATE personal_access_tokens SET last_used_at = last_used_at - INTERVAL '1 minute' WHERE id = :id")
                .param("id", UUID.fromString(id(issued))).update();
        tokenBody(bearer("GET", ME, null, token), 200);
        var next = body(owner.send("GET", TOKENS, null, false), 200).get(0).path("lastUsedAt");
        assertThat(Instant.parse(next.asString())).isAfter(Instant.parse(first.asString()));
    }

    @Test
    void rateLimitsAfterThreeHundredRequestsPerToken() throws Exception {
        Browser owner = login("Owner");
        String token = createToken(owner, Map.of("name", "Client")).path("token").asString();
        for (int index = 0; index < 300; index++) {
            tokenBody(bearer("GET", ME, null, token), 200);
        }
        var limited = bearer("GET", ME, null, token);
        tokenProblem(limited, 429, "auth.rate_limited");
        assertThat(limited.headers().firstValueAsLong("Retry-After").orElseThrow()).isBetween(1L, 60L);
        String other = createToken(owner, Map.of("name", "Other client")).path("token").asString();
        tokenBody(bearer("GET", ME, null, other), 200);
    }

    private Browser login(String name) throws Exception {
        var browser = new Browser();
        assertThat(browser.send("GET", ME, null, false).statusCode()).isEqualTo(401);
        browser.id = id(body(browser.send("POST", "/api/dev/login",
                Map.of("email", UUID.randomUUID() + "@example.test", "name", name), true), 200));
        body(browser.send("GET", ME, null, false), 200);
        return browser;
    }

    private JsonNode createToken(Browser browser, Object payload) throws Exception {
        var response = browser.send("POST", TOKENS, payload, true);
        assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
        return body(response, 201);
    }

    private void expire(String id) {
        database.sql("UPDATE personal_access_tokens SET expires_at = CURRENT_TIMESTAMP WHERE id = :id")
                .param("id", UUID.fromString(id)).update();
    }

    private void invalid(HttpResponse<String> response) {
        tokenProblem(response, 401, "auth.invalid_token");
        assertThat(response.headers().firstValue("WWW-Authenticate")).hasValue("Bearer");
    }

    private static void noCookies(HttpResponse<String> response) {
        assertThat(response.headers().allValues("Set-Cookie")).isEmpty();
    }

    private void tokenProblem(HttpResponse<String> response, int status, String code) {
        noCookies(response);
        problem(response, status, code);
    }

    private void problem(HttpResponse<String> response, int status, String code) {
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/problem+json");
        assertThat(body(response, status).path("code").asString()).isEqualTo(code);
    }

    private JsonNode tokenBody(HttpResponse<String> response, int status) {
        noCookies(response);
        return body(response, status);
    }

    private JsonNode body(HttpResponse<String> response, int status) {
        assertThat(response.statusCode()).as("%s %s", response.request().method(), response.uri()).isEqualTo(status);
        return json.readTree(response.body());
    }

    private static String id(JsonNode value) {
        return value.path("id").asString();
    }

    private HttpResponse<String> bearer(String method, String path, Object payload, String token) throws Exception {
        return bearerClient.send(request(method, path, payload).header("Authorization", "Bearer " + token).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest.Builder request(String method, String path, Object payload) {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(15));
        if (payload == null) {
            return request.method(method, HttpRequest.BodyPublishers.noBody());
        }
        String data = payload instanceof String raw ? raw : json.writeValueAsString(payload);
        return request.header("Content-Type", "application/json")
                .method(method, HttpRequest.BodyPublishers.ofString(data));
    }

    private final class Browser {
        private final CookieManager cookies = new CookieManager();
        private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).build();
        private String id;

        HttpResponse<String> send(String method, String path, Object payload, boolean withCsrf,
                String... authorization) throws Exception {
            var request = request(method, path, payload);
            if (withCsrf) {
                String csrf = cookies.getCookieStore().getCookies().stream()
                        .filter(cookie -> cookie.getName().equals("XSRF-TOKEN"))
                        .findFirst().map(HttpCookie::getValue).orElseThrow();
                request.header("X-XSRF-TOKEN", csrf);
            }
            for (String header : authorization) {
                request.header("Authorization", header);
            }
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        }
    }
}
