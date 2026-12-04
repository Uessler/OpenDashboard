package dev.opendashboard.shared.adapter.in.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.mock.env.MockEnvironment;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ProductionSettingsTest {

    private static final List<String> SETTINGS = List.of("DB_URL", "DB_USER", "DB_PASSWORD", "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET", "INVITATION_TOKEN_SECRET", "APP_BASE_URL", "MAIL_FROM");

    @ParameterizedTest
    @ValueSource(strings = {"DB_URL", "DB_USER", "DB_PASSWORD", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
            "INVITATION_TOKEN_SECRET", "APP_BASE_URL", "MAIL_FROM"})
    void failsFastForEachMissingValueEvenWhenDevIsAlsoActive(String missing) {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("dev", "prod");
        SETTINGS.stream().filter(key -> !key.equals(missing)).forEach(key -> environment.setProperty(key, "test-value"));
        assertThatThrownBy(() -> initialize(environment)).isInstanceOf(IllegalStateException.class)
                .hasMessageEndingWith(missing).hasMessageNotContaining("test-value");
    }

    @Test
    void requiresProductionValuesForTheProductionAlias() {
        var environment = new MockEnvironment().withProperty("DB_URL", " ").withProperty("DB_USER", "user");
        environment.setActiveProfiles("production");
        assertThatThrownBy(() -> initialize(environment)).hasMessageContaining("DB_URL", "MAIL_FROM");
    }

    @Test
    void acceptsDevelopmentDefaultsAndACompleteProductionEnvironment() {
        var dev = new MockEnvironment();
        dev.setActiveProfiles("dev");
        assertThatCode(() -> initialize(dev)).doesNotThrowAnyException();

        var prod = new MockEnvironment();
        prod.setActiveProfiles("prod");
        SETTINGS.forEach(key -> prod.setProperty(key, "test-value"));
        assertThatCode(() -> initialize(prod)).doesNotThrowAnyException();
    }

    private static void initialize(MockEnvironment environment) {
        try (var context = new GenericApplicationContext()) {
            context.setEnvironment(environment);
            new ProductionSettings().initialize(context);
        }
    }
}
