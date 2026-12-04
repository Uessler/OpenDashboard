package dev.opendashboard.notification.application;

import dev.opendashboard.notification.domain.TaskNotification;
import dev.opendashboard.notification.domain.TaskNotification.Kind;
import dev.opendashboard.notification.domain.port.out.NotificationDeliveryQueue;
import dev.opendashboard.task.AttachmentAdded;
import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.CommentAdded;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskHookRecipients;
import dev.opendashboard.team.TeamAccessPolicy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.modulith.events.EventPublication;
import org.springframework.modulith.events.core.TargetEventPublication;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Set;
import java.util.UUID;

@Component
public class TaskHookEventListener {

    private static final Logger LOGGER = LoggerFactory.getLogger(TaskHookEventListener.class);

    private static final String TASK_CHANGED = "notification.taskChanged";
    private static final String COMMENT_ADDED = "notification.commentAdded";
    private static final String ATTACHMENT_ADDED = "notification.attachmentAdded";
    private static final String ATTACHMENT_REMOVED = "notification.attachmentRemoved";
    private static final Set<String> LISTENERS = Set.of(TASK_CHANGED, COMMENT_ADDED, ATTACHMENT_ADDED, ATTACHMENT_REMOVED);

    private final TaskHookRecipients hooks;
    private final TeamAccessPolicy teams;
    private final NotificationDeliveryQueue deliveries;

    TaskHookEventListener(TaskHookRecipients hooks, TeamAccessPolicy teams, NotificationDeliveryQueue deliveries) {
        this.hooks = hooks;
        this.teams = teams;
        this.deliveries = deliveries;
    }

    @ApplicationModuleListener(id = TASK_CHANGED)
    public void onTaskChanged(TaskChanged event) {
        if (event.changedFields().isEmpty()) {
            return;
        }
        Kind kind = event.enteredStatusId() == null ? Kind.CHANGED : Kind.MOVED;
        enqueue(event.eventId(), event.enteredStatusId(),
                new TaskNotification(event.taskId(), event.boardId(), event.at(), kind, event.snapshot(),
                        event.changedFields(), null));
    }

    @ApplicationModuleListener(id = COMMENT_ADDED)
    public void onCommentAdded(CommentAdded event) {
        enqueue(event.eventId(), null, new TaskNotification(event.taskId(), event.boardId(), event.at(), Kind.COMMENTED,
                event.snapshot(), List.of(), event.excerpt()));
    }

    @ApplicationModuleListener(id = ATTACHMENT_ADDED)
    public void onAttachmentAdded(AttachmentAdded event) {
        enqueue(event.eventId(), null, new TaskNotification(event.taskId(), event.boardId(), event.at(),
                Kind.ATTACHMENT_ADDED, event.snapshot(), List.of(), event.fileName()));
    }

    @ApplicationModuleListener(id = ATTACHMENT_REMOVED)
    public void onAttachmentRemoved(AttachmentRemoved event) {
        enqueue(event.eventId(), null, new TaskNotification(event.taskId(), event.boardId(), event.at(),
                Kind.ATTACHMENT_REMOVED, event.snapshot(), List.of(), event.fileName()));
    }

    static boolean isDeliveryListener(EventPublication publication) {
        return publication instanceof TargetEventPublication target
                && LISTENERS.contains(target.getTargetIdentifier().getValue());
    }

    private void enqueue(UUID eventId, UUID enteredStatusId, TaskNotification notification) {
        try (var ignored = MDC.putCloseable("eventId", eventId.toString())) {
            try {
                var configured = hooks.matchingRecipients(notification.taskId(), enteredStatusId);
                var members = teams.findMemberIds(notification.snapshot().teamId(), configured);
                if (!members.isEmpty()) {
                    deliveries.enqueue(eventId, members, notification);
                }
            } catch (RuntimeException failure) {
                LOGGER.warn("Could not enqueue task event ({})", failure.getClass().getSimpleName());
                throw new IllegalStateException("Could not enqueue task event " + eventId + ".");
            }
        }
    }
}
