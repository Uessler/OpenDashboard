package dev.opendashboard.task.application;

import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.TaskNotificationSnapshot;
import dev.opendashboard.task.domain.port.out.FileStorage;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.modulith.events.FailedEventPublications;
import org.springframework.modulith.events.ResubmissionOptions;
import org.springframework.modulith.events.core.PublicationTargetIdentifier;
import org.springframework.modulith.events.core.TargetEventPublication;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class AttachmentFilesTest {

    @Test
    void retriesOnlyTheFileCleanupListeners() {
        var failed = mock(FailedEventPublications.class);
        var files = new AttachmentFiles(mock(FileStorage.class), failed);
        var options = ArgumentCaptor.forClass(ResubmissionOptions.class);
        var taskId = UUID.randomUUID();
        var boardId = UUID.randomUUID();
        var actorId = UUID.randomUUID();
        var at = Instant.now();
        var taskDeleted = new TaskDeleted(taskId, boardId, actorId, at, null, UUID.randomUUID());
        var snapshot = new TaskNotificationSnapshot(UUID.randomUUID(), "Board", 1, "Task", "Actor");
        var attachmentRemoved = new AttachmentRemoved(UUID.randomUUID(), UUID.randomUUID(), taskId, boardId,
                actorId, at, snapshot, "attachment.txt");

        files.retryFailedCleanup();

        verify(failed).resubmit(options.capture());
        var filter = options.getValue().getFilter();
        assertThat(filter.test(publication(taskDeleted, "task.attachments.cleanupTask"))).isTrue();
        assertThat(filter.test(publication(attachmentRemoved, "task.attachments.cleanupAttachment"))).isTrue();
        assertThat(filter.test(publication(taskDeleted, "notification.onTaskDeleted"))).isFalse();
        assertThat(filter.test(publication(attachmentRemoved, "realtime.onAttachmentRemoved"))).isFalse();
    }

    private static TargetEventPublication publication(Object event, String listener) {
        return TargetEventPublication.of(event, PublicationTargetIdentifier.of(listener));
    }
}
