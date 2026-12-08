package dev.opendashboard;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET=", "APP_BASE_URL=https://dashboard.example.test/",
        "SMTP_USERNAME=", "SMTP_PASSWORD=", "SMTP_STARTTLS=false"
})
class TeamIntegrationTest extends PostgresIntegrationTest {

    private static final Pattern INVITATION_LINK = Pattern.compile(
            "https://dashboard\\.example\\.test/invite/([A-Za-z0-9_-]{43})");

    private static final GenericContainer<?> MAILPIT = new GenericContainer<>(DockerImageName.parse("axllent/mailpit:latest"))
            .withExposedPorts(1025, 8025)
            .waitingFor(Wait.forHttp("/api/v1/messages").forPort(8025));

    static {
        MAILPIT.start();
    }

    @DynamicPropertySource
    static void mailProperties(DynamicPropertyRegistry registry) {
        registry.add("SMTP_HOST", MAILPIT::getHost);
        registry.add("SMTP_PORT", () -> MAILPIT.getMappedPort(1025));
    }

    @LocalServerPort
    private int port;

    @Autowired
    private JsonMapper json;

    @Autowired
    private JdbcClient database;

    private final HttpClient mailHttp = HttpClient.newHttpClient();

    @Test
    void createsTeamsAndListsOnlyTheActorsMemberships() throws Exception {
        var owner = login("list-owner", "en");
        var outsider = login("list-outsider", "en");
        var team = createTeam(owner, "  Design  ");
        var otherTeam = createTeam(outsider, "Finance");
        String id = team.path("id").asString();

        assertThat(UUID.fromString(id).version()).isEqualTo(7);
        assertThat(team.path("name").asString()).isEqualTo("Design");
        assertThat(team.path("myRole").asString()).isEqualTo("OWNER");
        assertThat(team.path("memberCount").asLong()).isEqualTo(1);
        assertThat(Instant.parse(team.path("createdAt").asString())).isBeforeOrEqualTo(Instant.now());
        assertThat(body(owner.get("/api/teams"), 200)).containsExactly(team);
        assertThat(body(outsider.get("/api/teams"), 200)).containsExactly(otherTeam);
        assertThat(body(owner.get(teamPath(id)), 200)).isEqualTo(team);

        var members = body(owner.get(teamPath(id) + "/members"), 200);
        assertThat(members).hasSize(1);
        var member = members.get(0);
        assertThat(member.path("userId").asString()).isEqualTo(owner.id());
        assertThat(member.path("email").asString()).isEqualTo(owner.email());
        assertThat(member.path("name").asString()).isEqualTo("list-owner");
        assertThat(member.path("avatarUrl").isNull()).isTrue();
        assertThat(member.path("role").asString()).isEqualTo("OWNER");
        assertThat(member.path("joinedAt")).isEqualTo(team.path("createdAt"));
    }

    @Test
    void hidesAllTeamResourcesFromOtherTeams() throws Exception {
        var owner = login("private-owner", "en");
        var outsider = login("private-outsider", "en");
        String team = teamPath(id(createTeam(owner, "Private")));
        String other = teamPath(id(createTeam(outsider, "Unrelated")));
        String invitationId = id(invite(owner, team, "private-recipient@example.test", "MEMBER"));

        notFound(outsider.get(team));
        notFound(outsider.write("PATCH", team, Map.of("name", "Changed")));
        notFound(outsider.get(team + "/members"));
        notFound(outsider.write("PATCH", team + "/members/" + owner.id(), Map.of("role", "ADMIN")));
        notFound(outsider.write("DELETE", team + "/members/" + owner.id(), null));
        notFound(outsider.write("POST", team + "/invitations", Map.of("email", "new@example.test", "role", "MEMBER")));
        notFound(outsider.get(team + "/invitations"));
        notFound(outsider.write("DELETE", team + "/invitations/" + invitationId, null));
        notFound(outsider.write("DELETE", other + "/invitations/" + invitationId, null));
        notFound(owner.write("PATCH", team + "/members/" + outsider.id(), Map.of("role", "ADMIN")));
        notFound(owner.write("DELETE", team + "/members/" + outsider.id(), null));
    }

    @Test
    void checksPermissionsForOwnerAdminAndMember() throws Exception {
        var owner = login("roles-owner", "en");
        String team = teamPath(id(createTeam(owner, "Roles")));
        var admin = join(owner, team, "roles-admin", "ADMIN");
        var secondAdmin = join(owner, team, "roles-second-admin", "ADMIN");
        var member = join(admin, team, "roles-member", "MEMBER");
        var leaving = join(admin, team, "roles-leaving", "MEMBER");

        var renamedByAdmin = body(admin.write("PATCH", team, Map.of("name", "Admin name")), 200);
        assertThat(renamedByAdmin.path("myRole").asString()).isEqualTo("ADMIN");
        assertThat(renamedByAdmin.path("name").asString()).isEqualTo("Admin name");
        assertThat(body(owner.write("PATCH", team, Map.of("name", "Owner name")), 200)
                .path("name").asString()).isEqualTo("Owner name");
        assertThat(body(member.get(team), 200).path("myRole").asString()).isEqualTo("MEMBER");
        assertThat(body(member.get(team + "/members"), 200)).hasSize(5);
        forbidden(member.write("PATCH", team, Map.of("name", "Invalid")));

        String memberPath = team + "/members/" + member.id();
        forbidden(admin.write("PATCH", memberPath, Map.of("role", "OWNER")));
        forbidden(member.write("PATCH", memberPath, Map.of("role", "OWNER")));
        assertThat(body(owner.write("PATCH", memberPath, Map.of("role", "ADMIN")), 200)
                .path("role").asString()).isEqualTo("ADMIN");
        body(owner.write("PATCH", memberPath, Map.of("role", "MEMBER")), 200);

        String invitations = team + "/invitations";
        forbidden(admin.write("POST", invitations, Map.of("email", "new-owner@example.test", "role", "OWNER")));
        forbidden(member.write("POST", invitations, Map.of("email", "new-member@example.test", "role", "MEMBER")));
        forbidden(member.get(invitations));
        var pending = invite(admin, team, "pending-admin@example.test", "ADMIN");
        assertThat(body(owner.get(invitations), 200)).containsExactly(pending);
        assertThat(body(admin.get(invitations), 200)).containsExactly(pending);
        forbidden(member.write("DELETE", invitations + "/" + id(pending), null));
        assertThat(admin.write("DELETE", invitations + "/" + id(pending), null).statusCode()).isEqualTo(204);
        var ownerInvitation = invite(owner, team, "pending-owner@example.test", "OWNER");
        assertThat(owner.write("DELETE", invitations + "/" + id(ownerInvitation), null).statusCode()).isEqualTo(204);

        forbidden(member.write("DELETE", team + "/members/" + leaving.id(), null));
        forbidden(admin.write("DELETE", team + "/members/" + owner.id(), null));
        forbidden(admin.write("DELETE", team + "/members/" + secondAdmin.id(), null));
        assertThat(admin.write("DELETE", memberPath, null).statusCode()).isEqualTo(204);
        assertThat(leaving.write("DELETE", team + "/members/" + leaving.id(), null).statusCode()).isEqualTo(204);
        assertThat(owner.write("DELETE", team + "/members/" + secondAdmin.id(), null).statusCode()).isEqualTo(204);
        notFound(leaving.get(team));
        notFound(member.get(team));
        assertThat(body(owner.get(team + "/members"), 200)).hasSize(2);
    }

    @Test
    void preservesTheLastOwnerEvenWhenOwnersLeaveConcurrently() throws Exception {
        var first = login("owners-first", "en");
        String team = teamPath(id(createTeam(first, "Owners")));
        String firstMembership = team + "/members/" + first.id();

        problem(first.write("PATCH", firstMembership, Map.of("role", "ADMIN")), 409, "team.last_owner");
        problem(first.write("DELETE", firstMembership, null), 409, "team.last_owner");

        var second = join(first, team, "owners-second", "OWNER");
        String secondMembership = team + "/members/" + second.id();
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var demotion = executor.submit(() -> {
                start.await();
                return first.write("PATCH", firstMembership, Map.of("role", "ADMIN"));
            });
            var removal = executor.submit(() -> {
                start.await();
                return second.write("DELETE", secondMembership, null);
            });
            start.countDown();

            var demotionResponse = demotion.get();
            var removalResponse = removal.get();
            if (demotionResponse.statusCode() == 200) {
                problem(removalResponse, 409, "team.last_owner");
            } else {
                problem(demotionResponse, 409, "team.last_owner");
                assertThat(removalResponse.statusCode()).isEqualTo(204);
            }
        }
        var members = body(first.get(team + "/members"), 200);
        assertThat(members).filteredOn(node -> node.path("role").asString().equals("OWNER")).hasSize(1);
    }

    @Test
    void sendsLocalizedEmailAndAllowsOnlyTheInvitedAddressToAccept() throws Exception {
        var owner = login("mail-inviter", "pt-BR");
        var invitee = login("mail-recipient", "en");
        var outsider = login("mail-outsider", "en");
        String teamId = id(createTeam(owner, "Produto <Beta> & Dados"));
        String team = teamPath(teamId);
        var invitation = invite(owner, team, " MAIL-Recipient@EXAMPLE.test ", "ADMIN");
        String invitationId = id(invitation);

        assertThat(UUID.fromString(invitationId).version()).isEqualTo(7);
        assertThat(invitation.path("email").asString()).isEqualTo(invitee.email());
        assertThat(invitation.path("invitedBy").asString()).isEqualTo(owner.id());
        assertThat(invitation.path("status").asString()).isEqualTo("PENDING");
        assertThat(Instant.parse(invitation.path("expiresAt").asString()))
                .isBetween(Instant.now().plus(Duration.ofDays(7)).minusSeconds(10),
                        Instant.now().plus(Duration.ofDays(7)));
        assertThat(invitation.has("token")).isFalse();

        var mail = awaitMail(invitee.email(), null);
        assertThat(mail.subject()).isEqualTo("Convite no OpenDashboard: Produto <Beta> & Dados");
        assertThat(mail.html()).contains("mail-inviter convidou você", "Produto &lt;Beta&gt; &amp; Dados",
                "Aceitar convite");
        assertThat(mail.html()).doesNotContain("Produto <Beta>");
        assertThat(mail.text()).contains("Produto <Beta> & Dados", "Papel: Administrador", "Expira em", "UTC", mail.token());
        assertThat(body(owner.get(team + "/invitations"), 200)).containsExactly(invitation);

        String token = mail.token();
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
        assertThat(database.sql("SELECT token_hash FROM invitations WHERE id = :id")
                .param("id", UUID.fromString(invitationId)).query(String.class).single()).isEqualTo(hash);
        assertThat(database.sql("SELECT serialized_event FROM event_publication WHERE serialized_event LIKE :id")
                .param("id", "%" + invitationId + "%").query(String.class).single()).doesNotContain(token);

        String path = invitePath(token);
        problem(new Browser("en").get(path), 401, "auth.unauthenticated");
        notFound(outsider.get(path + "/unknown-route"));
        problem(invitee.send(invitee.request(path + "/accept").POST(HttpRequest.BodyPublishers.noBody())),
                403, "auth.csrf_invalid");
        var preview = body(outsider.get(path), 200);
        assertThat(preview.path("teamName").asString()).isEqualTo("Produto <Beta> & Dados");
        assertThat(preview.path("invitedByName").asString()).isEqualTo("mail-inviter");
        assertThat(preview.path("email").asString()).isEqualTo(invitee.email());
        assertThat(preview.path("expiresAt")).isEqualTo(invitation.path("expiresAt"));
        assertThat(preview.path("role").asString()).isEqualTo("ADMIN");
        assertThat(preview.path("status").asString()).isEqualTo("PENDING");

        problem(outsider.write("POST", path + "/accept", null), 403, "invitation.email_mismatch");
        var joined = body(invitee.write("POST", path + "/accept", null), 200);
        assertThat(id(joined)).isEqualTo(teamId);
        assertThat(joined.path("myRole").asString()).isEqualTo("ADMIN");
        assertThat(joined.path("memberCount").asLong()).isEqualTo(2);
        assertThat(body(invitee.get("/api/teams"), 200)).containsExactly(joined);
        problem(invitee.write("POST", path + "/accept", null), 409, "team.already_member");
        problem(owner.write("POST", team + "/invitations", Map.of("email", invitee.email(), "role", "MEMBER")),
                409, "team.already_member");
        assertThat(body(owner.get(team + "/invitations"), 200)).isEmpty();
    }

    @Test
    void invalidatesExpiredRevokedAndReplacedInvitations() throws Exception {
        var owner = login("invalid-inviter", "en");
        var invitee = login("invalid-recipient", "en");
        String team = teamPath(id(createTeam(owner, "Invitations")));

        var first = invite(owner, team, invitee.email(), "MEMBER");
        var firstMail = awaitMail(invitee.email(), null);
        assertThat(firstMail.subject()).isEqualTo("OpenDashboard invitation: Invitations");
        assertThat(firstMail.html()).contains("Accept invitation");
        var replacement = invite(owner, team, " INVALID-Recipient@EXAMPLE.test ", "ADMIN");
        var replacementMail = awaitMail(invitee.email(), firstMail.token());
        assertThat(id(replacement)).isNotEqualTo(id(first));
        assertThat(body(owner.get(team + "/invitations"), 200)).containsExactly(replacement);
        gone(invitee, firstMail.token());

        assertThat(owner.write("DELETE", team + "/invitations/" + id(replacement), null).statusCode())
                .isEqualTo(204);
        gone(invitee, replacementMail.token());
        assertThat(body(owner.get(team + "/invitations"), 200)).isEmpty();

        var expiring = invite(owner, team, invitee.email(), "MEMBER");
        await().atMost(Duration.ofSeconds(10)).until(() -> database.sql("""
                SELECT count(*) FROM event_publication WHERE serialized_event LIKE :id AND completion_date IS NOT NULL
                """).param("id", "%" + id(expiring) + "%").query(Long.class).single() == 1);
        String expiredToken = awaitMail(invitee.email(), replacementMail.token()).token();
        database.sql("UPDATE invitations SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id = :id")
                .param("id", UUID.fromString(id(expiring))).update();
        gone(invitee, expiredToken);
        notFound(invitee.get(invitePath("unknown-token")));
        notFound(invitee.write("POST", invitePath("unknown-token") + "/accept", null));
        assertThat(body(owner.get(team + "/invitations"), 200)).isEmpty();
    }

    @Test
    void limitsEachTeamToFiftyInvitationsInAConcurrentRollingWindow() throws Exception {
        var owner = login("rate-owner", "en");
        String teamId = id(createTeam(owner, "Rate-limited team"));
        String team = teamPath(teamId);
        String independent = teamPath(id(createTeam(owner, "Independent team")));

        database.sql("""
                INSERT INTO invitations (id, team_id, email, role, status, token_hash, invited_by, created_at, expires_at,
                                         revoked_at)
                SELECT gen_random_uuid(), :team, 'seed-' || item || '@example.test', 'MEMBER', 'REVOKED',
                       encode(sha256(convert_to(item::text, 'UTF8')), 'hex'), :actor,
                       CURRENT_TIMESTAMP - INTERVAL '1 hour', CURRENT_TIMESTAMP + INTERVAL '6 days', CURRENT_TIMESTAMP
                FROM generate_series(1, 49) item
                """).param("team", UUID.fromString(teamId)).param("actor", UUID.fromString(owner.id())).update();

        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> {
                start.await();
                return owner.write("POST", team + "/invitations", Map.of("email", "rate-a@example.test", "role", "MEMBER"));
            });
            var second = executor.submit(() -> {
                start.await();
                return owner.write("POST", team + "/invitations", Map.of("email", "rate-b@example.test", "role", "MEMBER"));
            });
            start.countDown();

            var firstResponse = first.get();
            var secondResponse = second.get();
            assertThat(new int[] {firstResponse.statusCode(), secondResponse.statusCode()})
                    .containsExactlyInAnyOrder(201, 429);
            problem(firstResponse.statusCode() == 429 ? firstResponse : secondResponse, 429, "invitation.rate_limited");
        }
        invite(owner, independent, "rate-independent@example.test", "MEMBER");
        database.sql("""
                UPDATE invitations SET created_at = CURRENT_TIMESTAMP - INTERVAL '25 hours'
                WHERE team_id = :team AND email = 'seed-1@example.test'
                """).param("team", UUID.fromString(teamId)).update();
        invite(owner, team, "rate-available@example.test", "MEMBER");
    }

    private Browser login(String name, String locale) throws Exception {
        var browser = new Browser(locale);
        browser.get("/api/me");
        browser.email = name + "@example.test";
        var login = body(browser.write("POST", "/api/dev/login", Map.of("email", browser.email, "name", name)), 200);
        browser.id = id(login);
        body(browser.get("/api/me"), 200);
        return browser;
    }

    private Browser join(Browser inviter, String team, String name, String role) throws Exception {
        var invitee = login(name, "en");
        invite(inviter, team, invitee.email(), role);
        String path = invitePath(awaitMail(invitee.email(), null).token());
        assertThat(body(invitee.write("POST", path + "/accept", null), 200).path("myRole").asString()).isEqualTo(role);
        return invitee;
    }

    private JsonNode createTeam(Browser owner, String name) throws Exception {
        return body(owner.write("POST", "/api/teams", Map.of("name", name)), 201);
    }

    private JsonNode invite(Browser inviter, String team, String email, String role) throws Exception {
        return body(inviter.write("POST", team + "/invitations", Map.of("email", email, "role", role)), 201);
    }

    private static String teamPath(String id) {
        return "/api/teams/" + id;
    }

    private static String invitePath(String token) {
        return "/api/invitations/" + token;
    }

    private static String id(JsonNode response) {
        return response.path("id").asString();
    }

    private JsonNode body(HttpResponse<String> response, int status) {
        assertThat(response.statusCode()).as("%s %s: %s", response.request().method(), response.uri(), response.body())
                .isEqualTo(status);
        return json.readTree(response.body());
    }

    private void problem(HttpResponse<String> response, int status, String code) {
        var detail = body(response, status);
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/problem+json");
        assertThat(detail.path("status").asInt()).isEqualTo(status);
        assertThat(detail.path("code").asString()).isEqualTo(code);
        String prefix = "/api/invitations/";
        String path = response.uri().getPath();
        if (path.startsWith(prefix)) {
            String token = path.substring(prefix.length()).split("/", 2)[0];
            assertThat(response.body()).doesNotContain(token);
        }
    }

    private void notFound(HttpResponse<String> response) {
        problem(response, 404, "resource.not_found");
    }

    private void forbidden(HttpResponse<String> response) {
        problem(response, 403, "auth.forbidden");
    }

    private void gone(Browser invitee, String token) throws Exception {
        String path = invitePath(token);
        problem(invitee.get(path), 410, "invitation.gone");
        problem(invitee.write("POST", path + "/accept", null), 410, "invitation.gone");
    }

    private Mail awaitMail(String email, String previousToken) {
        return await().atMost(Duration.ofSeconds(10)).until(() -> {
            String query = URLEncoder.encode("to:" + email, StandardCharsets.UTF_8);
            var messages = mailGet("/api/v1/search?query=" + query).path("messages");
            if (messages.isEmpty()) {
                return null;
            }
            var message = mailGet("/api/v1/message/" + messages.get(0).path("ID").asString());
            String html = message.path("HTML").asString();
            var matcher = INVITATION_LINK.matcher(html);
            assertThat(matcher.find()).as("invitation link in %s", html).isTrue();
            String token = matcher.group(1);
            if (token.equals(previousToken)) {
                return null;
            }
            assertThat(message.path("To").get(0).path("Address").asString()).isEqualTo(email);
            return new Mail(message.path("Subject").asString(), html, message.path("Text").asString(), token);
        }, Objects::nonNull);
    }

    private JsonNode mailGet(String path) throws Exception {
        URI uri = URI.create("http://" + MAILPIT.getHost() + ":" + MAILPIT.getMappedPort(8025) + path);
        return body(mailHttp.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(5)).GET().build(),
                HttpResponse.BodyHandlers.ofString()), 200);
    }

    private record Mail(String subject, String html, String text, String token) {
    }

    private final class Browser {
        private final CookieManager cookies = new CookieManager();
        private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).build();
        private final String locale;
        private String id;
        private String email;

        private Browser(String locale) {
            this.locale = locale;
        }

        String id() {
            return id;
        }

        String email() {
            return email;
        }

        HttpResponse<String> get(String path) throws Exception {
            return send(request(path).GET());
        }

        HttpResponse<String> write(String method, String path, Map<String, String> payload) throws Exception {
            String csrf = cookies.getCookieStore().getCookies().stream().filter(cookie -> cookie.getName().equals("XSRF-TOKEN"))
                    .findFirst().map(HttpCookie::getValue).orElseThrow();
            var request = request(path).header("X-XSRF-TOKEN", csrf);
            if (payload == null) {
                return send(request.method(method, HttpRequest.BodyPublishers.noBody()));
            }
            return send(request.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload))));
        }

        private HttpRequest.Builder request(String path) {
            return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .timeout(Duration.ofSeconds(10)).header("Accept-Language", locale);
        }

        private HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
            return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        }
    }
}
