package dev.opendashboard.shared.adapter.in.web;

import io.swagger.v3.core.converter.ModelConverters;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.Content;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import io.swagger.v3.oas.models.responses.ApiResponses;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;
import java.util.Set;

@Configuration(proxyBeanMethods = false)
class OpenApiConfiguration {

    private static final Set<PathItem.HttpMethod> SAFE_METHODS = Set.of(
            PathItem.HttpMethod.GET, PathItem.HttpMethod.HEAD, PathItem.HttpMethod.OPTIONS, PathItem.HttpMethod.TRACE);

    @Bean
    OpenAPI openApi() {
        Components components = new Components()
                .addSecuritySchemes("session", new SecurityScheme().type(SecurityScheme.Type.APIKEY)
                        .in(SecurityScheme.In.COOKIE).name("SESSION"))
                .addSecuritySchemes("csrf", new SecurityScheme().type(SecurityScheme.Type.APIKEY)
                        .in(SecurityScheme.In.HEADER).name("X-XSRF-TOKEN")
                        .description("Send the value of the XSRF-TOKEN cookie with this request."))
                .addResponses("BadRequest", problem("Invalid request"))
                .addResponses("Forbidden", problem("Access denied or invalid CSRF token"))
                .addResponses("Unauthorized", problem("Authentication required"))
                .addResponses("NotFound", problem("Resource not found"))
                .addResponses("Conflict", problem("Conflict with the current state"))
                .addResponses("Gone", problem("Invitation no longer available"))
                .addResponses("PayloadTooLarge", problem("Attachment exceeds 25 MiB"))
                .addResponses("TooManyRequests", problem("Invitation rate limit reached"));

        ModelConverters.getInstance().readAll(ApiProblem.class).forEach(components::addSchemas);
        return new OpenAPI().info(new Info().title("OpenDashboard API").version("0.1.0"))
                .servers(List.of(new Server().url("/")))
                .components(components)
                .path("/logout", logoutPath());
    }

    @Bean
    OpenApiCustomizer requireCsrfForSessionWrites() {
        return document -> document.getPaths().forEach((path, item) ->
                item.readOperationsMap().forEach((method, operation) -> {
                    if (!SAFE_METHODS.contains(method) && operation.getSecurity() != null) {
                        operation.getSecurity().stream()
                                .filter(requirement -> requirement.containsKey("session"))
                                .forEach(requirement -> requirement.addList("csrf"));
                    }
                }));
    }

    private static PathItem logoutPath() {
        return new PathItem().post(new Operation()
                .operationId("logout")
                .summary("End the current session")
                .addSecurityItem(new SecurityRequirement().addList("csrf"))
                .responses(new ApiResponses()
                        .addApiResponse("204", new ApiResponse().description("Session ended"))
                        .addApiResponse("403", new ApiResponse().$ref("#/components/responses/Forbidden"))));
    }

    private static ApiResponse problem(String description) {
        return new ApiResponse().description(description).content(new Content()
                .addMediaType("application/problem+json", new MediaType()
                        .schema(new Schema<>().$ref("#/components/schemas/ApiProblem"))));
    }
}
