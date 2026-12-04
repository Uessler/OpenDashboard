package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.FindCurrentUser;
import dev.opendashboard.identity.domain.User;
import dev.opendashboard.shared.ApiException;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Configuration(proxyBeanMethods = false)
class CurrentUserResolver implements HandlerMethodArgumentResolver, WebMvcConfigurer {

    private final FindCurrentUser users;

    CurrentUserResolver(FindCurrentUser users) {
        this.users = users;
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(this);
    }

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.hasParameterAnnotation(CurrentUser.class) && parameter.getParameterType() == UserId.class;
    }

    @Override
    public UserId resolveArgument(MethodParameter parameter, ModelAndViewContainer container,
            NativeWebRequest request, WebDataBinderFactory binderFactory) {
        if (request.getUserPrincipal() instanceof Authentication authentication && authentication.isAuthenticated()) {
            Optional<User> user = switch (authentication.getPrincipal()) {
                case OidcUser google -> users.byGoogleSubject(google.getSubject());
                case UUID id -> users.byId(id);
                case null, default -> Optional.empty();
            };
            if (user.isPresent()) {
                return new UserId(user.get().id());
            }
        }
        throw unauthenticated();
    }

    static ApiException unauthenticated() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "auth.unauthenticated", "Authentication is required.");
    }
}
