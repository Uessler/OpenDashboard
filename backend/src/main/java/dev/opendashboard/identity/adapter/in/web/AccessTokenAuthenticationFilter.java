package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.AccessTokenAuthority;
import dev.opendashboard.identity.application.port.in.AuthenticateAccessToken;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

final class AccessTokenAuthenticationFilter extends OncePerRequestFilter {

    private static final Pattern ATTEMPT = Pattern.compile("(?:^|,)\\s*(?i:Bearer)[ \\t]+odp_");
    private static final Pattern HEADER = Pattern.compile("(?i:Bearer)[ \\t]+(odp_[A-Za-z0-9_-]{43})");
    private static final List<SimpleGrantedAuthority> AUTHORITIES =
            List.of(new SimpleGrantedAuthority(AccessTokenAuthority.ACCESS_TOKEN));

    private final AuthenticateAccessToken tokens;
    private final SecurityContextRepository contexts;
    private final AccessTokenRateLimiter limiter;
    private final JsonMapper json;

    AccessTokenAuthenticationFilter(AuthenticateAccessToken tokens, SecurityContextRepository contexts, JsonMapper json) {
        this.tokens = tokens;
        this.contexts = contexts;
        this.limiter = new AccessTokenRateLimiter();
        this.json = json;
    }

    static boolean matches(HttpServletRequest request) {
        var headers = request.getHeaders(HttpHeaders.AUTHORIZATION);
        if (!headers.hasMoreElements()) {
            return false;
        }
        String header = headers.nextElement();
        return headers.hasMoreElements() || ATTEMPT.matcher(header).find();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String secret = credential(request);
        var authenticated = secret == null ? null : tokens.authenticate(secret).orElse(null);
        if (authenticated == null) {
            invalidToken(json, request, response);
            return;
        }

        // Only verified token IDs can occupy a slot in the in-memory limiter.
        int retryAfter = limiter.acquire(authenticated.tokenId());
        if (retryAfter > 0) {
            response.setIntHeader(HttpHeaders.RETRY_AFTER, retryAfter);
            SecurityConfiguration.writeProblem(json, request, response, HttpStatus.TOO_MANY_REQUESTS,
                    "auth.rate_limited", "Personal access token rate limit reached.");
            return;
        }

        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(authenticated.owner(), null,
                AUTHORITIES));
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context, request, response);
        chain.doFilter(request, response);
    }

    static void invalidToken(JsonMapper json, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
        SecurityConfiguration.writeProblem(json, request, response, HttpStatus.UNAUTHORIZED, "auth.invalid_token",
                "Personal access token is invalid, expired or revoked.");
    }

    private static String credential(HttpServletRequest request) {
        var headers = request.getHeaders(HttpHeaders.AUTHORIZATION);
        if (!headers.hasMoreElements()) {
            return null;
        }
        String header = headers.nextElement();
        if (headers.hasMoreElements()) {
            return null;
        }
        var matcher = HEADER.matcher(header.strip());
        return matcher.matches() ? matcher.group(1) : null;
    }
}
