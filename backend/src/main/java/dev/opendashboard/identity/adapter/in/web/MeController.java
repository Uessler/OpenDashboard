package dev.opendashboard.identity.adapter.in.web;

import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.FindCurrentUser;
import dev.opendashboard.identity.application.port.in.UpdateUserLocale;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
class MeController {

    private final FindCurrentUser currentUser;
    private final UpdateUserLocale updateUserLocale;

    MeController(FindCurrentUser currentUser, UpdateUserLocale updateUserLocale) {
        this.currentUser = currentUser;
        this.updateUserLocale = updateUserLocale;
    }

    @GetMapping(value = "/api/me", produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "getCurrentUser", summary = "Read the current user",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Current user", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    CurrentUserResponse me(@CurrentUser @Parameter(hidden = true) UserId user) {
        return currentUser.byId(user.value()).map(CurrentUserResponse::from)
                .orElseThrow(CurrentUserResolver::unauthenticated);
    }

    @PatchMapping(value = "/api/me", consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "updateCurrentUserLocale", summary = "Update the current user's language",
            security = @SecurityRequirement(name = "session"))
    @ApiResponse(responseCode = "200", description = "Updated user", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "409", ref = "#/components/responses/Conflict")
    CurrentUserResponse updateLocale(@CurrentUser @Parameter(hidden = true) UserId user,
            @Valid @RequestBody UpdateLocaleRequest payload) {
        return updateUserLocale.updateLocale(user, payload.locale()).map(CurrentUserResponse::from)
                .orElseThrow(CurrentUserResolver::unauthenticated);
    }

    record UpdateLocaleRequest(@NotNull @Pattern(regexp = "pt-BR|en")
                               @Schema(allowableValues = {"pt-BR", "en"}) String locale) {
    }
}
