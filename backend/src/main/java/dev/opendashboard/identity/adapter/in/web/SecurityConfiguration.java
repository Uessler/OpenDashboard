package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.AccessTokenAuthority;
import dev.opendashboard.identity.application.port.in.AuthenticateAccessToken;
import dev.opendashboard.shared.ApiException;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.config.oauth2.client.CommonOAuth2Provider;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.HttpSessionOAuth2AuthorizedClientRepository;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.DelegatingSecurityContextRepository;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.security.web.util.matcher.RequestMatcher;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;

import static org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher.withDefaults;

@Configuration(proxyBeanMethods = false)
class SecurityConfiguration {

    @Bean
    CookieCsrfTokenRepository csrfTokenRepository() {
        return CookieCsrfTokenRepository.withHttpOnlyFalse();
    }

    @Bean
    SecurityContextRepository securityContextRepository() {
        return new DelegatingSecurityContextRepository(
                new RequestAttributeSecurityContextRepository(),
                new HttpSessionSecurityContextRepository());
    }

    @Bean
    @Order(1)
    SecurityFilterChain accessTokenSecurityFilterChain(HttpSecurity http, AuthenticateAccessToken tokens, JsonMapper json)
            throws Exception {
        var contexts = new RequestAttributeSecurityContextRepository();
        return http
                .securityMatcher(AccessTokenAuthenticationFilter::matches)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .securityContext(context -> context.securityContextRepository(contexts))
                .requestCache(AbstractHttpConfigurer::disable)
                .csrf(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .addFilterAfter(new AccessTokenAuthenticationFilter(tokens, contexts, json),
                        SecurityContextHolderFilter.class)
                .authorizeHttpRequests(auth -> auth.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers(AccessTokenScope.matchers())
                        .hasAuthority(AccessTokenAuthority.ACCESS_TOKEN)
                        .anyRequest().denyAll())
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint((request, response, failure) ->
                                AccessTokenAuthenticationFilter.invalidToken(json, request, response))
                        .accessDeniedHandler((request, response, failure) -> writeProblem(json, request, response,
                                HttpStatus.FORBIDDEN, "auth.token_scope",
                                "Personal access token scope does not allow this action.")))
                .build();
    }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, Environment environment, JsonMapper json,
            CookieCsrfTokenRepository csrfTokens, SecurityContextRepository contexts,
            GoogleOidcUserService oidcUsers,
            @Value("${GOOGLE_CLIENT_ID:}") String googleClientId,
            @Value("${GOOGLE_CLIENT_SECRET:}") String googleClientSecret) throws Exception {

        RequestMatcher api = withDefaults().matcher("/api/**");
        RequestMatcher devLogin = withDefaults().matcher(HttpMethod.POST, "/api/dev/login");
        boolean devEndpoints = environment.acceptsProfiles(Profiles.of(DevLoginController.PROFILE));
        http
                .requestCache(AbstractHttpConfigurer::disable)
                .securityContext(context -> context.securityContextRepository(contexts))
                .csrf(csrf -> csrf.spa().csrfTokenRepository(csrfTokens))
                .authorizeHttpRequests(auth -> {
                    if (devEndpoints) {
                        auth.requestMatchers(devLogin).permitAll();
                        auth.requestMatchers(HttpMethod.GET, "/v3/api-docs").permitAll();
                    }
                    auth.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                            .requestMatchers("/oauth2/authorization/google", "/login/oauth2/code/google",
                                    "/actuator/health", "/actuator/health/liveness", "/actuator/health/readiness").permitAll()
                            .requestMatchers(api).authenticated()
                            .anyRequest().denyAll();
                })
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint((request, response, failure) -> {
                            if (!devEndpoints && devLogin.matches(request)) {
                                writeProblem(json, request, response, HttpStatus.NOT_FOUND,
                                        "resource.not_found", "Resource not found.");
                            } else {
                                writeProblem(json, request, response, HttpStatus.UNAUTHORIZED,
                                        "auth.unauthenticated", "Authentication is required.");
                            }
                        })
                        .accessDeniedHandler((request, response, failure) -> writeProblem(json, request,
                                response, HttpStatus.FORBIDDEN,
                                failure instanceof CsrfException ? "auth.csrf_invalid" : "auth.forbidden",
                                "Access denied.")))
                .logout(logout -> logout
                        .logoutRequestMatcher(withDefaults().matcher(HttpMethod.POST, "/logout"))
                        .logoutSuccessHandler((request, response, authentication) ->
                                response.setStatus(HttpServletResponse.SC_NO_CONTENT)));

        if (googleClientId.isBlank() != googleClientSecret.isBlank()) {
            throw new IllegalStateException("Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
        }
        if (!googleClientId.isBlank()) {
            var registration = CommonOAuth2Provider.GOOGLE.getBuilder("google")
                    .clientId(googleClientId)
                    .clientSecret(googleClientSecret)
                    .build();
            http.oauth2Login(oauth2 -> oauth2
                    .clientRegistrationRepository(new InMemoryClientRegistrationRepository(registration))
                    .authorizedClientRepository(new HttpSessionOAuth2AuthorizedClientRepository())
                    .loginPage("/login")
                    .defaultSuccessUrl("/", true)
                    .failureUrl("/login?error")
                    .userInfoEndpoint(userInfo -> userInfo.oidcUserService(oidcUsers)));
        }

        return http.build();
    }

    static void writeProblem(JsonMapper json, HttpServletRequest request, HttpServletResponse response,
            HttpStatus status, String code, String detail) throws IOException {
        var problem = ApiException.problem(status, code, detail);
        problem.setInstance(ApiException.requestInstance(request.getRequestURI()));
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        json.writeValue(response.getOutputStream(), problem);
    }
}
