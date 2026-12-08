package dev.opendashboard;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.security.SecureRandom;
import java.util.Base64;

abstract class PostgresIntegrationTest {

    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17-alpine");
    private static final String INVITATION_SECRET =
            Base64.getEncoder().encodeToString(new SecureRandom().generateSeed(32));

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry registry) {
        registry.add("DB_URL", POSTGRES::getJdbcUrl);
        registry.add("DB_USER", POSTGRES::getUsername);
        registry.add("DB_PASSWORD", POSTGRES::getPassword);
        // Cached application contexts share one PostgreSQL instance in the test JVM.
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> "5");
        registry.add("INVITATION_TOKEN_SECRET", () -> INVITATION_SECRET);
        // Delivery tests trigger individual batches against the shared Testcontainers database.
        registry.add("opendashboard.notifications.delivery-interval", () -> "PT1H");
    }
}
