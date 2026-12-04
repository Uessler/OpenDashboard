package dev.opendashboard.team;

import java.util.UUID;

public record InvitationCreated(UUID invitationId, String inviterLocale, UUID eventId) {
}
