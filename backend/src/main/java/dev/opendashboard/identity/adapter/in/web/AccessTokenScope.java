package dev.opendashboard.identity.adapter.in.web;

import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.headers.Header;
import io.swagger.v3.oas.models.media.Content;
import io.swagger.v3.oas.models.media.IntegerSchema;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.web.util.matcher.RequestMatcher;

import java.util.List;

import static org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher.withDefaults;

@Configuration(proxyBeanMethods = false)
class AccessTokenScope {

    private static final String SCHEME = "bearerAuth";
    private static final List<Route> ROUTES = List.of(
            new Route(HttpMethod.GET, "/api/me"),
            new Route(HttpMethod.GET, "/api/teams"),
            new Route(HttpMethod.GET, "/api/teams/{id}"),
            new Route(HttpMethod.GET, "/api/teams/{id}/members"),
            new Route(HttpMethod.GET, "/api/teams/{teamId}/boards"),
            new Route(HttpMethod.GET, "/api/boards/{boardId}"),
            new Route(HttpMethod.GET, "/api/boards/{boardId}/labels"),
            new Route(HttpMethod.GET, "/api/boards/{boardId}/tasks"),
            new Route(HttpMethod.POST, "/api/boards/{boardId}/tasks"),
            new Route(HttpMethod.GET, "/api/tasks/{taskId}"),
            new Route(HttpMethod.PATCH, "/api/tasks/{taskId}"),
            new Route(HttpMethod.POST, "/api/tasks/{taskId}/move"),
            new Route(HttpMethod.GET, "/api/tasks/{taskId}/subtasks"),
            new Route(HttpMethod.GET, "/api/tasks/{taskId}/comments"),
            new Route(HttpMethod.GET, "/api/tasks/{taskId}/time-entries"),
            new Route(HttpMethod.POST, "/api/tasks/{taskId}/time-entries"));

    static RequestMatcher[] matchers() {
        var matcher = withDefaults();
        return ROUTES.stream().map(route -> matcher.matcher(route.method(), route.path()))
                .toArray(RequestMatcher[]::new);
    }

    @Bean
    OpenApiCustomizer accessTokenOpenApi() {
        return document -> {
            document.getComponents().addSecuritySchemes(SCHEME, new SecurityScheme()
                    .type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("OpenDashboard PAT")
                    .description("Personal access token, with the odp_ prefix."));
            document.getComponents().addResponses("AccessTokenRateLimited", new ApiResponse()
                    .description("Personal access token rate limit reached")
                    .addHeaderObject("Retry-After", new Header().description("Seconds until the limit resets")
                            .schema(new IntegerSchema()))
                    .content(new Content().addMediaType("application/problem+json", new MediaType()
                            .schema(new Schema<>().$ref("#/components/schemas/ApiProblem")))));
            for (Route route : ROUTES) {
                var operation = document.getPaths().get(route.path()).readOperationsMap()
                        .get(PathItem.HttpMethod.valueOf(route.method().name()));
                operation.addSecurityItem(new SecurityRequirement().addList(SCHEME));
                operation.getResponses().addApiResponse("429",
                        new ApiResponse().$ref("#/components/responses/AccessTokenRateLimited"));
            }
        };
    }

    private record Route(HttpMethod method, String path) {
    }
}
