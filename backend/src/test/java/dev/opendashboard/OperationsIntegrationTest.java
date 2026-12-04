package dev.opendashboard;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.boot.jdbc.health.DataSourceHealthIndicator;
import org.springframework.boot.mail.health.MailHealthIndicator;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestComponent;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.http.MediaType;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.sql.DataSource;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ActiveProfiles("test")
@SpringBootTest(properties = {
        "GOOGLE_CLIENT_ID=", "GOOGLE_CLIENT_SECRET=",
        "SMTP_HOST=127.0.0.1", "SMTP_PORT=1", "SMTP_USERNAME=mail-user", "SMTP_PASSWORD=test-password",
        "SMTP_STARTTLS=true"
})
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class OperationsIntegrationTest extends PostgresIntegrationTest {

    private static final String PRIVATE_FAILURE = "private@example.test invite-token-85983 comment-988 secret-file.txt";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private ApplicationContext context;
    @Autowired
    private JavaMailSenderImpl mail;
    @Autowired
    private DatabaseHealth databaseHealth;

    @Test
    void servesPublicHealthWithoutDetailsAndKeepsOtherActuatorRoutesClosed() throws Exception {
        for (String path : new String[]{"/actuator/health", "/actuator/health/liveness", "/actuator/health/readiness"}) {
            mvc.perform(get(path).accept(MediaType.APPLICATION_JSON))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("UP"))
                    .andExpect(jsonPath("$.components").doesNotExist())
                    .andExpect(jsonPath("$.details").doesNotExist())
                    .andExpect(cookie().doesNotExist("SESSION"));
        }
        for (String path : new String[]{"/actuator", "/actuator/info", "/actuator/metrics", "/actuator/health/db"}) {
            mvc.perform(get(path).with(user("authenticated"))).andExpect(status().isForbidden());
        }
    }

    @Test
    void readinessTracksTheDatabaseWhileLivenessAndMailAreIndependent() throws Exception {
        assertThat(context.getBeansOfType(MailHealthIndicator.class)).isEmpty();
        databaseHealth.down = true;
        try {
            mvc.perform(get("/actuator/health/readiness"))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.status").value("DOWN"))
                    .andExpect(jsonPath("$.components").doesNotExist());
            mvc.perform(get("/actuator/health/liveness"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("UP"));
        } finally {
            databaseHealth.down = false;
        }
    }

    @Test
    void setsSmtpCredentialsAndRequiresStartTlsWhenConfigured() {
        assertThat(mail.getUsername()).isEqualTo("mail-user");
        assertThat(mail.getPassword()).isEqualTo("test-password");
        assertThat(mail.getJavaMailProperties().getProperty("mail.smtp.auth")).isEqualTo("true");
        assertThat(mail.getJavaMailProperties().getProperty("mail.smtp.starttls.enable")).isEqualTo("true");
        assertThat(mail.getJavaMailProperties().getProperty("mail.smtp.starttls.required")).isEqualTo("true");
    }

    @ParameterizedTest
    @ValueSource(strings = {"build-2026-12-04", "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ab"})
    void propagatesTheAcceptedRequestIdAndClearsTheMdc(String id) throws Exception {
        mvc.perform(get("/api/ops-check").with(user("authenticated")).header("X-Request-Id", id))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Request-Id", id))
                .andExpect(jsonPath("$.requestId").value(id));
        assertThat(MDC.get("requestId")).isNull();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "not_valid", "id queued", "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abc"})
    void generatesARequestIdEvenForRejectedRequests(String supplied) throws Exception {
        var request = get("/api/me");
        if (supplied != null) {
            request.header("X-Request-Id", supplied);
        }
        var id = mvc.perform(request).andExpect(status().isUnauthorized()).andReturn().getResponse()
                .getHeader("X-Request-Id");
        assertThat(UUID.fromString(id).version()).isEqualTo(7);
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void logsUnexpectedErrorsWithoutPrivateExceptionMessages(CapturedOutput output) throws Exception {
        var response = mvc.perform(get("/api/ops-check/error").with(user("authenticated")))
                .andExpect(status().isInternalServerError())
                .andExpect(header().exists("X-Request-Id"))
                .andExpect(jsonPath("$.code").value("internal.error"))
                .andReturn().getResponse().getContentAsString();
        assertThat(response).doesNotContain("private@example.test", "invite-token-85983", "comment-988",
                "secret-file.txt", "IllegalStateException", "stackTrace");
        assertThat(output.getAll()).contains("Unhandled API exception (IllegalStateException)",
                "private@example.test", "invite-token-85983", "comment-988", "secret-file.txt");
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class OperationsConfiguration {
        @Bean
        DatabaseHealth dbHealthIndicator(DataSource dataSource) {
            return new DatabaseHealth(dataSource);
        }

        @Bean
        RequestIdProbe requestIdProbe() {
            return new RequestIdProbe();
        }
    }

    static class DatabaseHealth implements HealthIndicator {
        private final HealthIndicator delegate;
        private volatile boolean down;

        DatabaseHealth(DataSource dataSource) {
            delegate = new DataSourceHealthIndicator(dataSource);
        }

        @Override
        public Health health() {
            return down ? Health.down().withDetail("private", "not exposed").build() : delegate.health();
        }
    }

    @TestComponent
    @RestController
    static class RequestIdProbe {
        @GetMapping("/api/ops-check")
        Map<String, String> requestId() {
            return Map.of("requestId", MDC.get("requestId"));
        }

        @GetMapping("/api/ops-check/error")
        void fail() {
            throw new IllegalStateException(PRIVATE_FAILURE);
        }
    }
}
