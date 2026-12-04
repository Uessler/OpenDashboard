package dev.opendashboard.task.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.AttachmentAdded;
import dev.opendashboard.task.AttachmentRemoved;
import dev.opendashboard.task.CommentAdded;
import dev.opendashboard.task.CommentDeleted;
import dev.opendashboard.task.CommentEdited;
import dev.opendashboard.task.application.TaskHistory.AttachmentSnapshot;
import dev.opendashboard.task.application.port.in.TaskDetailsUseCases;
import dev.opendashboard.task.domain.TaskAttachment;
import dev.opendashboard.task.domain.TaskComment;
import dev.opendashboard.task.domain.port.out.TaskDetailsRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.http.InvalidMediaTypeException;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.io.InputStream;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
class TaskDetailsService implements TaskDetailsUseCases {

    private static final int MAX_COMMENT_EXCERPT = 500;
    private static final long MAX_FILE_SIZE = 25L * 1024 * 1024;
    private static final int MAX_ATTACHMENTS = 100;
    private static final int MAX_FILE_NAME = 255;
    private static final Set<String> SAFE_DOWNLOAD_TYPES = Set.of(
            "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain");

    private final TaskAccess access;
    private final TaskDetailsRepository details;
    private final UserDirectory users;
    private final AttachmentFiles files;
    private final TaskHistory history;
    private final TaskNotificationSnapshots snapshots;
    private final ApplicationEventPublisher events;

    TaskDetailsService(TaskAccess access, TaskDetailsRepository details, UserDirectory users,
            AttachmentFiles files, TaskHistory history, TaskNotificationSnapshots snapshots,
            ApplicationEventPublisher events) {
        this.access = access;
        this.details = details;
        this.users = users;
        this.files = files;
        this.history = history;
        this.snapshots = snapshots;
        this.events = events;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireTaskAccess(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireCommentAccess(UserId actor, UUID commentId) {
        access.requireTask(actor, commentTaskId(commentId));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Comment> listComments(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
        var comments = details.listComments(taskId);
        var profiles = users.findProfiles(comments.stream().map(TaskComment::authorId).collect(Collectors.toSet()));
        return comments.stream().map(comment -> comment(comment, profiles)).toList();
    }

    @Override
    @Transactional
    public Comment addComment(UserId actor, UUID taskId, String body) {
        var locked = access.lockTask(actor, taskId);
        Instant at = now();
        var comment = new TaskComment(UuidV7.generate(), taskId, actor.value(), body, at, null, 0);
        details.addComment(comment);
        var snapshot = snapshots.capture(taskId, locked.scope(), actor);
        String excerpt = body.substring(0, body.offsetByCodePoints(0,
                Math.min(MAX_COMMENT_EXCERPT, body.codePointCount(0, body.length()))));
        events.publishEvent(new CommentAdded(UuidV7.generate(), comment.id(), taskId, locked.boardId(), actor.value(),
                at, snapshot, excerpt));
        return comment(comment, users.findProfiles(Set.of(actor.value())));
    }

    @Override
    @Transactional
    public Comment editComment(UserId actor, UUID commentId, String body, long version) {
        UUID taskId = commentTaskId(commentId);
        UUID boardId = access.lockTask(actor, taskId).boardId();
        var current = details.findComment(commentId).orElseThrow(TaskAccess::notFound);
        if (!current.authorId().equals(actor.value())) {
            throw TaskAccess.forbidden();
        }
        if (current.version() != version) {
            throw new ApiException(HttpStatus.CONFLICT, "comment.version_conflict", "The comment has changed.");
        }
        var profiles = users.findProfiles(Set.of(actor.value()));
        if (current.body().equals(body)) {
            return comment(current, profiles);
        }
        Instant at = now();
        var saved = details.editComment(commentId, body, at);
        events.publishEvent(new CommentEdited(commentId, taskId, boardId, actor.value(), at));
        return comment(saved, profiles);
    }

    @Override
    @Transactional
    public void deleteComment(UserId actor, UUID commentId) {
        UUID taskId = commentTaskId(commentId);
        var locked = access.lockTask(actor, taskId);
        var current = details.findComment(commentId).orElseThrow(TaskAccess::notFound);
        if (!current.authorId().equals(actor.value()) && !locked.scope().role().canManageTeam()) {
            throw TaskAccess.forbidden();
        }
        details.deleteComment(commentId);
        events.publishEvent(new CommentDeleted(commentId, taskId, locked.boardId(), actor.value(), now()));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Attachment> listAttachments(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
        var attachments = details.listAttachments(taskId);
        var profiles = users.findProfiles(attachments.stream().map(TaskAttachment::uploaderId).collect(Collectors.toSet()));
        return attachments.stream().map(attachment -> attachment(attachment, profiles)).toList();
    }

    @Override
    @Transactional
    public Attachment addAttachment(UserId actor, UUID taskId, String fileName, String contentType, long size,
            InputStream content) {
        var locked = access.lockTask(actor, taskId);
        if (size > MAX_FILE_SIZE) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "attachment.too_large", "The file exceeds 25 MiB.");
        }
        if (size <= 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "attachment.empty", "The file is empty.");
        }
        if (details.countAttachments(taskId) >= MAX_ATTACHMENTS) {
            throw new ApiException(HttpStatus.CONFLICT, "attachment.limit_reached", "A task may have up to 100 attachments.");
        }
        UUID id = UuidV7.generate();
        String key = AttachmentFiles.key(taskId, id);
        var attachment = new TaskAttachment(id, taskId, safeFileName(fileName), size, mediaType(contentType),
                actor.value(), now(), key);
        files.put(key, content);
        details.addAttachment(attachment);
        history.record(taskId, actor, attachment.createdAt(), "attachment", null, snapshot(attachment));
        var snapshot = snapshots.capture(taskId, locked.scope(), actor);
        events.publishEvent(new AttachmentAdded(UuidV7.generate(), id, taskId, locked.boardId(), actor.value(),
                attachment.createdAt(), snapshot, attachment.fileName()));
        return attachment(attachment, users.findProfiles(Set.of(actor.value())));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Download downloadAttachment(UserId actor, UUID attachmentId) {
        var attachment = details.findAttachment(attachmentId).orElseThrow(TaskAccess::notFound);
        access.requireTask(actor, attachment.taskId());
        String type = SAFE_DOWNLOAD_TYPES.contains(attachment.contentType())
                ? attachment.contentType() : MediaType.APPLICATION_OCTET_STREAM_VALUE;
        var content = files.open(attachment.storageKey()).orElseThrow(TaskAccess::notFound);
        return new Download(attachment.fileName(), type, attachment.size(), content);
    }

    @Override
    @Transactional
    public void deleteAttachment(UserId actor, UUID attachmentId) {
        var initial = details.findAttachment(attachmentId).orElseThrow(TaskAccess::notFound);
        var locked = access.lockTask(actor, initial.taskId());
        var attachment = details.findAttachment(attachmentId).orElseThrow(TaskAccess::notFound);
        if (!attachment.uploaderId().equals(actor.value()) && !locked.scope().role().canManageTeam()) {
            throw TaskAccess.forbidden();
        }
        details.deleteAttachment(attachmentId);
        Instant at = now();
        history.record(attachment.taskId(), actor, at, "attachment", snapshot(attachment), null);
        var snapshot = snapshots.capture(attachment.taskId(), locked.scope(), actor);
        events.publishEvent(new AttachmentRemoved(UuidV7.generate(), attachmentId, attachment.taskId(), locked.boardId(),
                actor.value(), at, snapshot, attachment.fileName()));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<HistoryEntry> listHistory(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
        var entries = details.listHistory(taskId);
        var profiles = users.findProfiles(entries.stream().map(TaskDetailsRepository.HistoryRow::actorId)
                .collect(Collectors.toSet()));
        return entries.stream().map(entry -> new HistoryEntry(entry.id(), TaskService.person(profiles, entry.actorId()),
                entry.at(), entry.field(), entry.oldValue(), entry.newValue())).toList();
    }

    private UUID commentTaskId(UUID commentId) {
        return details.findCommentTaskId(commentId).orElseThrow(TaskAccess::notFound);
    }

    private static Comment comment(TaskComment comment, Map<UUID, UserDirectory.Profile> profiles) {
        return new Comment(comment.id(), comment.taskId(), TaskService.person(profiles, comment.authorId()),
                comment.body(), comment.createdAt(), comment.editedAt(), comment.version());
    }

    private static Attachment attachment(TaskAttachment attachment, Map<UUID, UserDirectory.Profile> profiles) {
        return new Attachment(attachment.id(), attachment.taskId(), attachment.fileName(), attachment.size(),
                attachment.contentType(), TaskService.person(profiles, attachment.uploaderId()), attachment.createdAt());
    }

    private static AttachmentSnapshot snapshot(TaskAttachment attachment) {
        return new AttachmentSnapshot(attachment.id(), attachment.fileName());
    }

    private static String safeFileName(String original) {
        if (original == null) {
            return "attachment";
        }
        String leaf = original.substring(Math.max(original.lastIndexOf('/'), original.lastIndexOf('\\')) + 1);
        var sanitized = new StringBuilder();
        leaf.codePoints().filter(codePoint -> !Character.isISOControl(codePoint)
                       && Character.getType(codePoint) != Character.FORMAT)
                .limit(MAX_FILE_NAME).forEach(sanitized::appendCodePoint);
        String result = sanitized.toString().strip();
        return result.isEmpty() || result.equals(".") || result.equals("..") ? "attachment" : result;
    }

    private static String mediaType(String contentType) {
        if (contentType != null) {
            try {
                MediaType parsed = MediaType.parseMediaType(contentType);
                String type = parsed.getType() + "/" + parsed.getSubtype();
                if (parsed.isConcrete() && type.length() <= 255) {
                    return type.toLowerCase(Locale.ROOT);
                }
            } catch (InvalidMediaTypeException ignored) {
                // A malformed type is treated as unspecified.
            }
        }
        return MediaType.APPLICATION_OCTET_STREAM_VALUE;
    }

    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
