package dev.opendashboard.team.application;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.core.env.StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME;
import static org.springframework.core.env.StandardEnvironment.SYSTEM_PROPERTIES_PROPERTY_SOURCE_NAME;

class InvitationTokensConfigurationTest {

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"c2hvcnQ=", "not valid base64"})
    void productionContextRefusesMissingOrInvalidKeys(String key) {
        var contextRunner = contextWithProfiles("prod");
        if (key != null) {
            contextRunner = contextRunner.withPropertyValues("INVITATION_TOKEN_SECRET=" + key);
        }
        contextRunner.run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure())
                    .hasRootCauseInstanceOf(IllegalStateException.class)
                    .hasRootCauseMessage("Set INVITATION_TOKEN_SECRET to at least 32 random bytes encoded in Base64.");
        });
    }

    @Test
    void developmentAndTestShareAFixedKeyWhenTheSettingIsEmpty() {
        UUID id = UUID.randomUUID();
        contextWithProfiles("dev").run(dev -> {
            String token = dev.getBean(InvitationTokens.class).tokenFor(id);
            contextWithProfiles("dev").withPropertyValues("INVITATION_TOKEN_SECRET=").run(restarted -> {
                assertThat(restarted.getBean(InvitationTokens.class).tokenFor(id)).isEqualTo(token);
            });
            contextWithProfiles("test").withPropertyValues("INVITATION_TOKEN_SECRET=").run(test -> {
                assertThat(test.getBean(InvitationTokens.class).tokenFor(id)).isEqualTo(token);
            });
        });
    }

    private static ApplicationContextRunner contextWithProfiles(String... profiles) {
        return new ApplicationContextRunner().withUserConfiguration(InvitationTokens.class).withInitializer(context -> {
            var environment = context.getEnvironment();
            environment.setActiveProfiles(profiles);
            environment.getPropertySources().remove(SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME);
            environment.getPropertySources().remove(SYSTEM_PROPERTIES_PROPERTY_SOURCE_NAME);
        });
    }
}
