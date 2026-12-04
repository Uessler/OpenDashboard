package dev.opendashboard.notification.application;

import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.notification.domain.TaskNotification;
import dev.opendashboard.notification.domain.port.out.NotificationSender.Email;
import dev.opendashboard.task.TaskNotificationSnapshot.Change;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.MessageSource;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;
import org.thymeleaf.context.Context;
import org.thymeleaf.spring6.SpringTemplateEngine;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Component
class TaskHookEmailRenderer {

    private final SpringTemplateEngine templates;
    private final MessageSource messages;
    private final String baseUrl;

    TaskHookEmailRenderer(SpringTemplateEngine templates, MessageSource messages,
            @Value("${APP_BASE_URL:http://localhost:5173}") String baseUrl) {
        this.templates = templates;
        this.messages = messages;
        this.baseUrl = baseUrl;
    }

    Email render(TaskNotification notification, Profile recipient) {
        var locale = Locale.forLanguageTag(recipient.locale());
        var snapshot = notification.snapshot();
        var headline = "#%d %s".formatted(snapshot.taskNumber(), snapshot.taskTitle());
        var summary = summary(notification, locale);
        var subject = (headline + " — " + summary).replaceAll("\\R", " ");
        var time = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM).withLocale(locale)
                .withZone(ZoneOffset.UTC).format(notification.at()) + " (UTC)";
        String link = UriComponentsBuilder.fromUriString(baseUrl).pathSegment(
                        "teams", snapshot.teamId().toString(), "boards", notification.boardId().toString())
                .queryParam("task", notification.taskId()).build().encode().toUriString();
        var lines = notification.changes().stream().map(change -> formatChange(change, locale)).toList();
        var context = new Context(locale, Map.of(
                "subject", subject, "headline", headline, "summary", summary,
                "board", message(locale, "board", snapshot.boardName()),
                "actor", message(locale, "actor", snapshot.actorName()),
                "time", message(locale, "at", time), "link", link, "open", message(locale, "open"),
                "changes", lines, "excerpt", notification.kind() == TaskNotification.Kind.COMMENTED
                        ? notification.detail() : ""));
        return new Email(recipient.email(), subject, templates.process("task-hook-text", context),
                templates.process("task-hook", context));
    }

    private String summary(TaskNotification notification, Locale locale) {
        var actor = notification.snapshot().actorName();
        return switch (notification.kind()) {
            case MOVED -> message(locale, "moved", actor, destination(notification));
            case CHANGED -> message(locale, notification.changes().size() == 1 ? "changed.single" : "changed.multiple",
                    actor, notification.changes().size());
            case COMMENTED -> message(locale, "commented", actor);
            case ATTACHMENT_ADDED -> message(locale, "attachment.added", actor, notification.detail());
            case ATTACHMENT_REMOVED -> message(locale, "attachment.removed", actor, notification.detail());
        };
    }

    private static String destination(TaskNotification notification) {
        return notification.changes().stream().filter(change -> "status".equals(change.field()))
                .findFirst().orElseThrow().after().getFirst();
    }

    private String formatChange(Change change, Locale locale) {
        if ("description".equals(change.field())) {
            return message(locale, "description.changed");
        }
        String field = message(locale, "field." + change.field());
        return field + ": " + formatValues(change.field(), change.before(), locale)
                + " → " + formatValues(change.field(), change.after(), locale);
    }

    private String formatValues(String field, List<String> values, Locale locale) {
        if (values.isEmpty()) {
            return "—";
        }
        return switch (field) {
            case "priority" -> message(locale, "priority." + values.getFirst());
            case "dueDate" -> LocalDate.parse(values.getFirst())
                    .format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale));
            default -> String.join(", ", values);
        };
    }

    private String message(Locale locale, String key, Object... arguments) {
        return messages.getMessage("mail.hook." + key, arguments, locale);
    }
}
