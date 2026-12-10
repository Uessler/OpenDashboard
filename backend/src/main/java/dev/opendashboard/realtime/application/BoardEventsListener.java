package dev.opendashboard.realtime.application;

import dev.opendashboard.board.BoardDeleted;
import dev.opendashboard.board.BoardUpdated;
import dev.opendashboard.realtime.application.BoardEventPayloads.BoardEventData;
import dev.opendashboard.realtime.application.BoardEventPayloads.TaskActivityEventData;
import dev.opendashboard.realtime.application.BoardEventPayloads.TaskEventData;
import dev.opendashboard.realtime.application.BoardEventPayloads.TaskTimeEventData;
import dev.opendashboard.realtime.application.port.out.RealtimePublisher;
import dev.opendashboard.task.AttachmentAdded;
import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.CommentAdded;
import dev.opendashboard.task.CommentDeleted;
import dev.opendashboard.task.CommentEdited;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskCreated;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.TaskMoved;
import dev.opendashboard.task.TimeEntryChanged;
import dev.opendashboard.team.MemberRemoved;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.UUID;

@Component
class BoardEventsListener {

    private static final Logger LOGGER = LoggerFactory.getLogger(BoardEventsListener.class);

    private final RealtimePublisher publisher;

    BoardEventsListener(RealtimePublisher publisher) {
        this.publisher = publisher;
    }

    @EventListener({TaskCreated.class, TaskChanged.class, TaskMoved.class, TaskDeleted.class,
            CommentAdded.class, CommentEdited.class, CommentDeleted.class, AttachmentAdded.class,
            AttachmentRemoved.class, TimeEntryChanged.class, BoardUpdated.class, BoardDeleted.class, MemberRemoved.class})
    public void onEvent(Object event) {
        // A synchronous Spring listener registers an after-commit callback without an outbox publication.
        if (!TransactionSynchronizationManager.isActualTransactionActive()
                || !TransactionSynchronizationManager.isSynchronizationActive()) {
            LOGGER.debug("Ignoring realtime event {} outside an active transaction", event.getClass().getSimpleName());
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                forward(event);
            }
        });
    }

    private void forward(Object event) {
        switch (event) {
            case TaskCreated created -> task(created.boardId(), BoardEventType.TASK_CREATED,
                    created.taskId(), created.parentId(), created.actorId(), null);
            case TaskChanged changed -> task(changed.boardId(), BoardEventType.TASK_UPDATED,
                    changed.taskId(), changed.parentId(), changed.actorId(), changed.version());
            case TaskMoved moved -> task(moved.boardId(), BoardEventType.TASK_MOVED,
                    moved.taskId(), moved.parentId(), moved.actorId(), moved.version());
            case TaskDeleted deleted -> task(deleted.boardId(), BoardEventType.TASK_DELETED,
                    deleted.taskId(), deleted.parentId(), deleted.actorId(), null);
            case CommentAdded comment -> comments(comment.boardId(), comment.taskId(), comment.actorId());
            case CommentEdited comment -> comments(comment.boardId(), comment.taskId(), comment.actorId());
            case CommentDeleted comment -> comments(comment.boardId(), comment.taskId(), comment.actorId());
            case AttachmentAdded attachment -> attachments(attachment.boardId(), attachment.taskId(), attachment.actorId());
            case AttachmentRemoved attachment -> attachments(attachment.boardId(), attachment.taskId(), attachment.actorId());
            case TimeEntryChanged change -> publisher.publish(change.boardId(), BoardEventType.TASK_TIME_CHANGED,
                    new TaskTimeEventData(change.taskId(), change.parentId(), change.actorId()));
            case BoardUpdated board -> publisher.publish(board.boardId(), BoardEventType.BOARD_UPDATED,
                    new BoardEventData(board.boardId(), board.actorId()));
            case BoardDeleted board -> publisher.closeBoard(board.boardId(),
                    new BoardEventData(board.boardId(), board.actorId()));
            case MemberRemoved member -> publisher.closeMember(member.teamId(), member.userId());
            default -> {
                // Only event types declared on the listener are forwarded.
            }
        }
    }

    private void task(UUID boardId, BoardEventType type, UUID taskId, UUID parentId, UUID actorId, Long version) {
        publisher.publish(boardId, type, new TaskEventData(taskId, parentId, actorId, version));
    }

    private void comments(UUID boardId, UUID taskId, UUID actorId) {
        publisher.publish(boardId, BoardEventType.TASK_COMMENTS_CHANGED, new TaskActivityEventData(taskId, actorId));
    }

    private void attachments(UUID boardId, UUID taskId, UUID actorId) {
        publisher.publish(boardId, BoardEventType.TASK_ATTACHMENTS_CHANGED, new TaskActivityEventData(taskId, actorId));
    }
}
