package dev.opendashboard.team.application;

import dev.opendashboard.shared.ApiException;
import org.springframework.http.HttpStatus;

final class TeamErrors {

    private TeamErrors() {
    }

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "resource.not_found", "Resource not found.");
    }

    static ApiException forbidden() {
        return new ApiException(HttpStatus.FORBIDDEN, "auth.forbidden", "Access denied.");
    }

    static ApiException lastOwner() {
        return new ApiException(HttpStatus.CONFLICT, "team.last_owner", "The team must have an owner.");
    }

    static ApiException alreadyMember() {
        return new ApiException(HttpStatus.CONFLICT, "team.already_member", "The user is already a team member.");
    }

    static ApiException invitationGone() {
        return new ApiException(HttpStatus.GONE, "invitation.gone", "The invitation is no longer available.");
    }

    static ApiException emailMismatch() {
        return new ApiException(HttpStatus.FORBIDDEN, "invitation.email_mismatch",
                "The invitation is for a different email address.");
    }

    static ApiException rateLimited() {
        return new ApiException(HttpStatus.TOO_MANY_REQUESTS, "invitation.rate_limited",
                "The team has reached the invitation limit for the last 24 hours.");
    }
}
