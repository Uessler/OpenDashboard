package dev.opendashboard.task.application;

import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.domain.port.out.FileStorage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.modulith.events.FailedEventPublications;
import org.springframework.modulith.events.ResubmissionOptions;
import org.springframework.modulith.events.core.TargetEventPublication;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.InputStream;
import java.time.Duration;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Component
class AttachmentFiles {

    private static final Logger LOGGER = LoggerFactory.getLogger(AttachmentFiles.class);

    private static final String TASK_CLEANUP = "task.attachments.cleanupTask";
    private static final String ATTACHMENT_CLEANUP = "task.attachments.cleanupAttachment";
    private static final Set<String> CLEANUP_LISTENERS = Set.of(TASK_CLEANUP, ATTACHMENT_CLEANUP);

    private final FileStorage storage;
    private final FailedEventPublications events;

    AttachmentFiles(FileStorage storage, FailedEventPublications events) {
        this.storage = storage;
        this.events = events;
    }

    static String key(UUID taskId, UUID attachmentId) {
        return prefix(taskId) + attachmentId;
    }

    private static String prefix(UUID taskId) {
        return "tasks/" + taskId + "/";
    }

    void put(String key, InputStream content) {
        storage.put(key, content);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) {
                    storage.delete(key);
                }
            }
        });
    }

    Optional<InputStream> open(String key) {
        return storage.open(key);
    }

    @ApplicationModuleListener(id = TASK_CLEANUP)
    public void onTaskDeleted(TaskDeleted event) {
        var eventId = Objects.requireNonNullElse(event.eventId(), event.taskId());
        clean(eventId, () -> storage.deleteAll(prefix(event.taskId())));
    }

    @ApplicationModuleListener(id = ATTACHMENT_CLEANUP)
    public void onAttachmentRemoved(AttachmentRemoved event) {
        var eventId = Objects.requireNonNullElse(event.eventId(), event.attachmentId());
        clean(eventId, () -> storage.delete(key(event.taskId(), event.attachmentId())));
    }

    private void clean(UUID eventId, Runnable operation) {
        try (var ignored = MDC.putCloseable("eventId", eventId.toString())) {
            try {
                operation.run();
            } catch (RuntimeException failure) {
                LOGGER.warn("Attachment cleanup failed ({})", failure.getClass().getSimpleName());
                throw new IllegalStateException("Attachment cleanup failed.");
            }
        }
    }

    @Scheduled(fixedDelayString = "${opendashboard.attachments.retry-interval:PT1M}")
    public void retryFailedCleanup() {
        events.resubmit(ResubmissionOptions.defaults().withMinAge(Duration.ofMinutes(1))
                .withMaxInFlight(20).withBatchSize(20)
                .withFilter(publication -> publication instanceof TargetEventPublication target
                        && CLEANUP_LISTENERS.contains(target.getTargetIdentifier().getValue())));
    }
}
