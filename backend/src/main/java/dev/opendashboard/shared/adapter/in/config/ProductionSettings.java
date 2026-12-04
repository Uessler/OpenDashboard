package dev.opendashboard.shared.adapter.in.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.util.StringUtils;

import java.util.List;

public class ProductionSettings implements ApplicationContextInitializer<ConfigurableApplicationContext> {

    private static final Logger LOGGER = LoggerFactory.getLogger(ProductionSettings.class);
    private static final List<String> DATABASE = List.of("DB_URL", "DB_USER", "DB_PASSWORD");
    private static final List<String> PRODUCTION = List.of("DB_URL", "DB_USER", "DB_PASSWORD",
            "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "INVITATION_TOKEN_SECRET", "APP_BASE_URL", "MAIL_FROM");

    @Override
    public void initialize(ConfigurableApplicationContext context) {
        var environment = context.getEnvironment();
        if (!environment.matchesProfiles("prod | production") && environment.matchesProfiles("dev | test")) {
            return;
        }
        var required = environment.matchesProfiles("prod | production") ? PRODUCTION : DATABASE;
        var missing = required.stream().filter(name -> !StringUtils.hasText(environment.getProperty(name))).toList();
        if (!missing.isEmpty()) {
            String variables = String.join(", ", missing);
            LOGGER.error("Missing required environment variables ({})", variables);
            throw new IllegalStateException("Set the required environment variables: " + variables);
        }
    }
}
