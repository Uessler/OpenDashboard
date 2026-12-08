package dev.opendashboard.identity.adapter.in.web;

import com.fasterxml.jackson.annotation.JsonIgnore;
import dev.opendashboard.identity.CurrentUser;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.identity.application.port.in.ManageAccessTokens;
import dev.opendashboard.identity.application.port.in.ManageAccessTokens.TokenDetails;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/me/access-tokens")
@SecurityRequirement(name = "session")
class AccessTokenController {

    private final ManageAccessTokens tokens;

    AccessTokenController(ManageAccessTokens tokens) {
        this.tokens = tokens;
    }

    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "listAccessTokens", summary = "List active personal access tokens, newest first")
    @ApiResponse(responseCode = "200", description = "Active personal access tokens", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    List<AccessToken> list(@CurrentUser @Parameter(hidden = true) UserId actor) {
        return tokens.list(actor).stream().map(AccessToken::from).toList();
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "createAccessToken", summary = "Create a personal access token",
            description = "The full token is returned only here. At most 20 active tokens per user.")
    @ApiResponse(responseCode = "201", description = "Created personal access token", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", ref = "#/components/responses/BadRequest")
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    ResponseEntity<CreatedAccessToken> create(@CurrentUser @Parameter(hidden = true) UserId actor,
            @Valid @RequestBody CreateAccessTokenRequest request) {
        var issued = tokens.create(actor, request.name(), request.expiresInDays());
        var details = issued.details();
        var body = new CreatedAccessToken(details.id(), details.name(), details.prefix(), details.createdAt(),
                details.lastUsedAt(), details.expiresAt(), issued.secret());
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(body);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "revokeAccessToken", summary = "Revoke a personal access token")
    @ApiResponse(responseCode = "204", description = "Token revoked")
    @ApiResponse(responseCode = "401", ref = "#/components/responses/Unauthorized")
    @ApiResponse(responseCode = "403", ref = "#/components/responses/Forbidden")
    @ApiResponse(responseCode = "404", ref = "#/components/responses/NotFound")
    void revoke(@CurrentUser @Parameter(hidden = true) UserId actor, @PathVariable UUID id) {
        tokens.revoke(actor, id);
    }

    record CreateAccessTokenRequest(@NotBlank @Size(min = 1, max = 80) String name,
            @Schema(type = "integer", allowableValues = {"30", "90", "365"}, nullable = true,
                    description = "Validity in days. Omit or send null for no expiration.") Integer expiresInDays) {
        @AssertTrue(message = "Expiration must be 30, 90 or 365 days, or null.")
        @JsonIgnore
        public boolean isExpirySupported() {
            return expiresInDays == null || expiresInDays == 30 || expiresInDays == 90 || expiresInDays == 365;
        }
    }

    @Schema(requiredProperties = {"id", "name", "prefix", "createdAt", "lastUsedAt", "expiresAt"})
    record AccessToken(UUID id, String name, String prefix, Instant createdAt,
            @Schema(nullable = true) Instant lastUsedAt, @Schema(nullable = true) Instant expiresAt) {

        static AccessToken from(TokenDetails details) {
            return new AccessToken(details.id(), details.name(), details.prefix(), details.createdAt(),
                    details.lastUsedAt(), details.expiresAt());
        }
    }

    @Schema(requiredProperties = {"id", "name", "prefix", "createdAt", "lastUsedAt", "expiresAt", "token"})
    record CreatedAccessToken(UUID id, String name, String prefix, Instant createdAt,
            @Schema(nullable = true) Instant lastUsedAt, @Schema(nullable = true) Instant expiresAt,
            @Schema(description = "Secret shown only once.") String token) {

        @Override
        public String toString() {
            return "CreatedAccessToken[redacted]";
        }
    }
}
