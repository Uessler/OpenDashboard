package dev.opendashboard;

import dev.opendashboard.identity.application.port.in.LoginWithGoogle;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET=", "SMTP_USERNAME=",
                "SMTP_PASSWORD=ignored-without-username", "SMTP_STARTTLS=false"})
class DevAuthenticationTest extends PostgresIntegrationTest {

    private static final String LOGIN_JSON = """
            {"email":" Ada@example.test ","name":"Ada Lovelace"}
            """;

    @LocalServerPort
    private int port;

    @Autowired
    private JsonMapper json;

    @Autowired
    private LoginWithGoogle googleLogin;

    @Autowired
    private JavaMailSenderImpl mail;

    private final CookieManager cookies = new CookieManager();
    private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).build();

    @Test
    void keepsPlainSmtpAvailableWithoutAUsernameOrStartTls() {
        assertThat(mail.getUsername()).isNull();
        assertThat(mail.getPassword()).isNull();
        assertThat(mail.getJavaMailProperties().getProperty("mail.smtp.auth")).isEqualTo("false");
        assertThat(mail.getJavaMailProperties().getProperty("mail.smtp.starttls.enable")).isEqualTo("false");
        assertThat(mail.getJavaMailProperties().getProperty("mail.smtp.starttls.required")).isEqualTo("false");
    }

    @Test
    void persistsLoginAcrossRequestsAndInvalidatesItOnLogout() throws Exception {
        assertThat(get("/api/me").statusCode()).isEqualTo(401);
        assertThat(cookie("XSRF-TOKEN").isHttpOnly()).isFalse();

        var login = post("/api/dev/login", LOGIN_JSON, true);
        assertThat(login.statusCode()).isEqualTo(200);
        assertThat(cookie("SESSION").isHttpOnly()).isTrue();
        var body = json.readTree(login.body());
        assertThat(UUID.fromString(body.path("id").asText()).version()).isEqualTo(7);
        assertThat(body.path("email").asText()).isEqualTo("ada@example.test");
        assertThat(body.path("name").asText()).isEqualTo("Ada Lovelace");
        assertThat(body.path("avatarUrl").isNull()).isTrue();
        assertThat(body.path("locale").asText()).isEqualTo("pt-BR");

        var me = get("/api/me");
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat(json.readTree(me.body())).isEqualTo(body);

        assertThat(post("/logout", "", false).statusCode()).isEqualTo(403);
        assertThat(post("/logout", "", true).statusCode()).isEqualTo(204);
        assertThat(get("/api/me").statusCode()).isEqualTo(401);
    }

    @ParameterizedTest
    @CsvSource({"en,", "pt-BR,pt-BR"})
    void persistsTheExplicitLanguageOrTheEnglishDefault(String expected, String acceptLanguage) throws Exception {
        get("/api/me");
        var payload = json.writeValueAsString(Map.of(
                "email", "locale-" + expected + "@example.test", "name", "Locale test"));
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/dev/login"))
                .header("Content-Type", "application/json")
                .header("X-XSRF-TOKEN", cookie("XSRF-TOKEN").getValue())
                .POST(HttpRequest.BodyPublishers.ofString(payload));
        if (acceptLanguage != null) {
            request.header("Accept-Language", acceptLanguage);
        }

        var login = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertThat(login.statusCode()).isEqualTo(200);
        assertThat(json.readTree(login.body()).path("locale").asString()).isEqualTo(expected);
        assertThat(json.readTree(get("/api/me").body()).path("locale").asString()).isEqualTo(expected);
    }

    @Test
    void rejectsPostWithoutCsrfEvenAfterIssuingTheCookie() throws Exception {
        get("/api/me");

        var response = post("/api/dev/login", LOGIN_JSON, false);

        assertThat(response.statusCode()).isEqualTo(403);
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/problem+json");
        assertThat(json.readTree(response.body()).path("status").asInt()).isEqualTo(403);
    }

    @Test
    void returnsValidationErrorsAsProblemDetail() throws Exception {
        get("/api/me");

        var response = post("/api/dev/login", """
                {"email":"invalid","name":" "}
                """, true);

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.headers().firstValue("Content-Type").orElseThrow()).startsWith("application/problem+json");
        var errors = json.readTree(response.body()).path("errors");
        assertThat(errors).hasSize(2);
        assertThat(errors).allSatisfy(error -> {
            assertThat(error.path("field").asText()).isIn("email", "name");
            assertThat(error.path("code").asText()).isIn("Email", "NotBlank");
            assertThat(error.path("message").asText()).isNotBlank();
        });
    }

    @Test
    void upsertsGoogleProfilesBySubjectAndKeepsTheInitialLocale() {
        var first = googleLogin.login(new LoginWithGoogle.GoogleProfile(
                "12345", "first@example.test", "First", null, "pt-BR"));
        var latest = googleLogin.login(new LoginWithGoogle.GoogleProfile(
                "12345", " Latest@EXAMPLE.test ", "Latest", "https://example.test/avatar", "en"));

        assertThat(latest.id()).isEqualTo(first.id());
        assertThat(latest.email()).isEqualTo("latest@example.test");
        assertThat(latest.name()).isEqualTo("Latest");
        assertThat(latest.avatarUrl()).isEqualTo("https://example.test/avatar");
        assertThat(latest.locale()).isEqualTo("pt-BR");
    }

    @Test
    void persistsOnlySupportedLocaleChanges() throws Exception {
        get("/api/me");
        assertThat(post("/api/dev/login", LOGIN_JSON, true).statusCode()).isEqualTo(200);
        get("/api/me");

        var invalid = write("PATCH", "/api/me", "{\"locale\":\"fr\"}", true);
        assertThat(invalid.statusCode()).isEqualTo(400);
        assertThat(json.readTree(invalid.body()).path("code").asText()).isEqualTo("request.validation_failed");

        var updated = write("PATCH", "/api/me", "{\"locale\":\"en\"}", true);
        assertThat(updated.statusCode()).isEqualTo(200);
        assertThat(json.readTree(updated.body()).path("locale").asText()).isEqualTo("en");
        assertThat(json.readTree(get("/api/me").body()).path("locale").asText()).isEqualTo("en");

        assertThat(write("PATCH", "/api/me", "{\"locale\":\"pt-BR\"}", true).statusCode()).isEqualTo(200);
    }

    @Test
    void exportOpenApi() throws Exception {
        var response = get("/v3/api-docs");
        assertThat(response.statusCode()).isEqualTo(200);
        var document = json.readTree(response.body());
        assertThat(document.at("/paths/~1api~1me/get/operationId").asText()).isEqualTo("getCurrentUser");
        assertThat(document.at("/paths/~1api~1dev~1login/post/operationId").asText()).isEqualTo("devLogin");
        assertThat(document.at("/paths/~1logout/post/operationId").asText()).isEqualTo("logout");
        var attachmentResponses = document.at("/paths/~1api~1attachments~1{attachmentId}~1content/get/responses");
        assertThat(attachmentResponses.at("/200/content/*~1*/schema/format").asString()).isEqualTo("binary");
        for (String status : new String[]{"200", "304"}) {
            var headers = attachmentResponses.path(status).path("headers");
            assertThat(headers.at("/ETag/schema/type").asString()).isEqualTo("string");
            assertThat(headers.at("/Cache-Control/schema/enum/0").asString()).isEqualTo("private, no-cache");
        }
        assertThat(attachmentResponses.at("/304/content").isMissingNode()).isTrue();
        assertThat(document.at("/paths/~1api~1me/patch/operationId").asText()).isEqualTo("updateCurrentUserLocale");
        assertThat(document.at("/paths/~1api~1teams/post/security/0/session").isArray()).isTrue();
        assertThat(document.at("/paths/~1api~1teams/post/security/0/csrf").isArray()).isTrue();
        assertThat(document.at("/paths/~1api~1invitations~1{token}~1accept/post/security/0/csrf").isArray()).isTrue();
        assertThat(document.at("/components/schemas/ApiProblem/properties/code/type").asText()).isEqualTo("string");
        assertThat(document.at("/components/securitySchemes/csrf/type").asText()).isEqualTo("apiKey");
        assertThat(document.at("/components/securitySchemes/csrf/in").asText()).isEqualTo("header");
        assertThat(document.at("/components/securitySchemes/csrf/name").asText()).isEqualTo("X-XSRF-TOKEN");
        assertThat(document.at("/components/securitySchemes/bearerAuth/scheme").asString()).isEqualTo("bearer");
        var timeEntries = document.at("/paths/~1api~1tasks~1{taskId}~1time-entries");
        assertThat(timeEntries.at("/get/security/1/bearerAuth").isArray()).isTrue();
        assertThat(timeEntries.at("/post/security/0/csrf").isArray()).isTrue();
        assertThat(timeEntries.at("/post/security/1/bearerAuth").isArray()).isTrue();
        var timeEntry = document.at("/paths/~1api~1time-entries~1{timeEntryId}");
        assertThat(timeEntry.at("/patch/security")).hasSize(1);
        assertThat(timeEntry.at("/delete/security")).hasSize(1);
        assertThat(document.at("/paths/~1api~1teams~1{teamId}~1reports~1time/get/security")).hasSize(1);
        assertThat(document.at("/components/schemas/Task/properties/timeSpentMinutes/format").asString())
                .isEqualTo("int64");
        assertThat(document.at("/components/schemas/TaskSummary/properties/timeSpentMinutes").isMissingNode()).isTrue();
        assertThat(document.at("/components/schemas/TimeEntryPatchRequest/properties/note/nullable").asBoolean()).isTrue();
        assertThat(document.at("/components/schemas/BoardEventType/enum").valueStream()
                .map(JsonNode::asString).toList()).contains("task.time_changed");
        assertThat(document.at("/paths/~1api~1boards~1{boardId}~1events/get/description").asString())
                .contains("task.time_changed");
        assertThat(document.at("/paths/~1api~1me/get/security/1/bearerAuth").isArray()).isTrue();
        var taskCreationSecurity = document.at("/paths/~1api~1boards~1{boardId}~1tasks/post/security");
        assertThat(taskCreationSecurity.get(0).path("session").isArray()).isTrue();
        assertThat(taskCreationSecurity.get(0).path("csrf").isArray()).isTrue();
        assertThat(taskCreationSecurity.get(1).path("bearerAuth").isArray()).isTrue();
        assertThat(taskCreationSecurity.get(1).has("csrf")).isFalse();
        var tokenCreationSecurity = document.at("/paths/~1api~1me~1access-tokens/post/security");
        assertThat(tokenCreationSecurity).hasSize(1);
        assertThat(tokenCreationSecurity.get(0).path("session").isArray()).isTrue();
        assertThat(tokenCreationSecurity.get(0).path("csrf").isArray()).isTrue();
        assertThat(document.at("/paths/~1api~1tasks~1{taskId}/delete/security")).hasSize(1);
        assertThat(document.at("/components/schemas/CreateAccessTokenRequest/properties/expiresInDays/enum"))
                .hasSize(3).allSatisfy(value -> assertThat(value.asInt()).isIn(30, 90, 365));
        assertThat(document.at("/paths/~1api~1dev~1login/post/security/0/csrf").isArray()).isTrue();
        assertThat(document.at("/paths/~1logout/post/security/0/csrf").isArray()).isTrue();
        assertThat(document.at("/paths/~1api~1dev~1login/post/parameters").isMissingNode()).isTrue();
        assertThat(document.at("/paths/~1logout/post/parameters").isMissingNode()).isTrue();

        assertProblemResponse(document, "/paths/~1api~1dev~1login/post/responses/400", "BadRequest");
        assertProblemResponse(document, "/paths/~1api~1me/get/responses/401", "Unauthorized");
        assertProblemResponse(document, "/paths/~1api~1dev~1login/post/responses/403", "Forbidden");
        assertProblemResponse(document, "/paths/~1logout/post/responses/403", "Forbidden");

        assertThat(document.at("/components/schemas/CurrentUserResponse/properties/avatarUrl/nullable")
                .asBoolean()).isTrue();
        assertThat(document.at("/components/schemas/ApiProblem/properties/errors/items/$ref").asText())
                .isEqualTo("#/components/schemas/FieldError");
        assertThat(document.at("/components/schemas/FieldError/properties/code/type").asText())
                .isEqualTo("string");

        String output = System.getProperty("opendashboard.openapi.output");
        if (output != null) {
            Files.writeString(Path.of(output), response.body().stripTrailing() + "\n");
        }
    }

    private static void assertProblemResponse(JsonNode document, String responsePath, String componentName) {
        String componentPath = "/components/responses/" + componentName;
        assertThat(document.at(responsePath + "/$ref").asText()).isEqualTo("#" + componentPath);
        assertThat(document.at(componentPath + "/content/application~1problem+json/schema/$ref").asText())
                .isEqualTo("#/components/schemas/ApiProblem");
    }

    private HttpResponse<String> get(String path) throws Exception {
        return client.send(request(path).GET().build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> post(String path, String body, boolean withCsrf) throws Exception {
        return write("POST", path, body, withCsrf);
    }

    private HttpResponse<String> write(String method, String path, String body, boolean withCsrf) throws Exception {
        var request = request(path).header("Content-Type", "application/json")
                .method(method, HttpRequest.BodyPublishers.ofString(body));
        if (withCsrf) {
            request.header("X-XSRF-TOKEN", cookie("XSRF-TOKEN").getValue());
        }
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Accept-Language", "pt-BR");
    }

    private HttpCookie cookie(String name) {
        return cookies.getCookieStore().getCookies().stream()
                .filter(cookie -> cookie.getName().equals(name))
                .findFirst()
                .orElseThrow();
    }
}
