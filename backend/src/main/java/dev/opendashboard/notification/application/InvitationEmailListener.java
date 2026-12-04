package dev.opendashboard.notification.application;

import dev.opendashboard.notification.domain.port.out.NotificationSender;
import dev.opendashboard.notification.domain.port.out.NotificationSender.Email;
import dev.opendashboard.team.InvitationCreated;
import dev.opendashboard.team.InvitationDelivery;
import dev.opendashboard.team.InvitationDelivery.Details;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.MessageSource;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;
import org.thymeleaf.context.Context;
import org.thymeleaf.spring6.SpringTemplateEngine;

import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

@Component
class InvitationEmailListener {

    private static final Logger LOGGER = LoggerFactory.getLogger(InvitationEmailListener.class);

    private final InvitationDelivery invitations;
    private final NotificationSender notifications;
    private final SpringTemplateEngine templates;
    private final MessageSource messages;
    private final String baseUrl;
    private final int maxAttempts;

    InvitationEmailListener(InvitationDelivery invitations, NotificationSender notifications,
            SpringTemplateEngine templates, MessageSource messages,
            @Value("${APP_BASE_URL:http://localhost:5173}") String baseUrl,
            @Value("${INVITATION_MAX_EMAIL_ATTEMPTS:5}") int maxAttempts) {
        if (maxAttempts < 1) {
            throw new IllegalStateException("INVITATION_MAX_EMAIL_ATTEMPTS must be at least 1.");
        }
        this.invitations = invitations;
        this.notifications = notifications;
        this.templates = templates;
        this.messages = messages;
        this.baseUrl = baseUrl;
        this.maxAttempts = maxAttempts;
    }

    @ApplicationModuleListener
    public void onInvitationCreated(InvitationCreated event) {
        var eventId = Objects.requireNonNullElse(event.eventId(), event.invitationId());
        try (var ignored = MDC.putCloseable("eventId", eventId.toString())) {
            try {
                invitations.findPendingInvitation(event.invitationId()).ifPresent(invitation -> deliver(event, invitation));
            } catch (RuntimeException failure) {
                LOGGER.warn("Invitation delivery did not complete ({})", failure.getClass().getSimpleName());
                throw new IllegalStateException("Invitation delivery did not complete.");
            }
        }
    }

    private void deliver(InvitationCreated event, Details invitation) {
        var attempt = invitations.reserveEmailAttempt(event.invitationId(), maxAttempts);
        if (attempt.isEmpty()) {
            LOGGER.warn("No email attempt available for invitation {}: inactive or delivery limit reached.",
                    event.invitationId());
            return;
        }
        try {
            notifications.send(renderEmail(event, invitation));
        } catch (RuntimeException failure) {
            String message = "Invitation %s email delivery failed on attempt %d (%s)."
                    .formatted(event.invitationId(), attempt.get(), failure.getClass().getSimpleName());
            // Transport errors can contain message contents. Keep only the failure type in the outbox error log.
            if (attempt.get() >= maxAttempts) {
                LOGGER.error("{} Delivery abandoned.", message);
                return;
            }
            LOGGER.warn("{}", message);
            throw new IllegalStateException("Invitation email attempt failed.");
        }
    }

    private Email renderEmail(InvitationCreated event, Details invitation) {
        var locale = Locale.forLanguageTag(event.inviterLocale());
        String link = UriComponentsBuilder.fromUriString(baseUrl).pathSegment("invite", invitation.token()).toUriString();
        String role = messages.getMessage("mail.invitation.role." + invitation.role().name(), null, locale);
        String expiresOn = DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(locale)
                .withZone(ZoneOffset.UTC).format(invitation.expiresAt());
        String subject = messages.getMessage("mail.invitation.subject",
                new Object[] {invitation.teamName().replaceAll("\\R", " ")}, locale);
        String body = messages.getMessage("mail.invitation.body",
                new Object[] {invitation.inviterName(), invitation.teamName()}, locale);
        String details = messages.getMessage("mail.invitation.details", new Object[] {role, expiresOn}, locale);
        String accept = messages.getMessage("mail.invitation.accept", null, locale);
        String text = String.join("\n\n", body, details, accept + ": " + link);
        var context = new Context(locale, Map.of(
                "subject", subject, "body", body, "details", details, "invitationLink", link));
        return new Email(invitation.email(), subject, text, templates.process("invitation", context));
    }
}
