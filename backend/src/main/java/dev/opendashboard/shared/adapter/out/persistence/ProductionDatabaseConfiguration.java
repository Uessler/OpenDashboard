package dev.opendashboard.shared.adapter.out.persistence;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@Configuration(proxyBeanMethods = false)
@Profile("(!dev & !test) | prod | production")
class ProductionDatabaseConfiguration {

    ProductionDatabaseConfiguration(@Value("${DB_URL}") String url,
            @Value("${DB_USER}") String username, @Value("${DB_PASSWORD}") String password) {
        if (url.isBlank() || username.isBlank() || password.isBlank()) {
            throw new IllegalStateException("Set DB_URL, DB_USER and DB_PASSWORD in production.");
        }
    }
}
