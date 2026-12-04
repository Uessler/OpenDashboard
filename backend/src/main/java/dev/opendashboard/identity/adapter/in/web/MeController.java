package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.application.port.in.FindCurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@RestController
class MeController {

    private final FindCurrentUser currentUser;

    MeController(FindCurrentUser currentUser) {
        this.currentUser = currentUser;
    }

    @GetMapping(value = "/api/me", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getCurrentUser", summary = "Read the current user",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Current user", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    CurrentUserResponse me(Authentication authentication) {
        var user = switch (authentication.getPrincipal()) {
            case OidcUser google -> currentUser.byGoogleSubject(google.getSubject());
            case UUID id -> currentUser.byId(id);
            default -> throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        };
        return user.map(CurrentUserResponse::from)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }
}
