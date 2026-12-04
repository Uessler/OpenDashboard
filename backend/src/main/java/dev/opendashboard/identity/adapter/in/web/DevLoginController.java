package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.application.port.in.LoginForDevelopment;
import dev.opendashboard.shared.EmailAddress;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.context.annotation.Profile;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Locale;

@RestController
@Profile(DevLoginController.PROFILE)
class DevLoginController {

    static final String PROFILE = "(dev | test) & !prod & !production";

    private final LoginForDevelopment login;
    private final SecurityContextRepository contexts;
    private final CookieCsrfTokenRepository csrfTokens;

    DevLoginController(LoginForDevelopment login, SecurityContextRepository contexts,
            CookieCsrfTokenRepository csrfTokens) {
        this.login = login;
        this.contexts = contexts;
        this.csrfTokens = csrfTokens;
    }

    @PostMapping(value = "/api/dev/login", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "devLogin", summary = "Create a development session",
            description = "Available only in the dev and test Spring profiles.",
            security = @SecurityRequirement(name = "csrf"))
    @ApiResponse(responseCode = "200", description = "Session created", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    CurrentUserResponse login(@Valid @RequestBody DevLoginRequest payload, Locale locale,
            HttpServletRequest request, HttpServletResponse response) {
        var user = login.login(payload.email(), payload.name(), locale.toLanguageTag());
        var authentication = UsernamePasswordAuthenticationToken.authenticated(user.id(), null, List.of());

        HttpSession previousSession = request.getSession(false);
        if (previousSession != null) {
            previousSession.invalidate();
        }
        csrfTokens.saveToken(null, request, response);
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context, request, response);

        return CurrentUserResponse.from(user);
    }

    record DevLoginRequest(@NotBlank @Email @Size(max = 254) String email,
                           @NotBlank @Size(max = 200) String name) {

        DevLoginRequest {
            if (email != null) {
                email = EmailAddress.normalize(email);
            }
        }
    }
}
