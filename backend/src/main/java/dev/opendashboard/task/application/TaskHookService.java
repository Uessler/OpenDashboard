package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardAccess;
import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.HookChannel;
import dev.opendashboard.task.HookTrigger;
import dev.opendashboard.task.TaskHookRecipients;
import dev.opendashboard.task.application.port.in.HookUseCases;
import dev.opendashboard.task.domain.Hook;
import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.port.out.HookRepository;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
class TaskHookService implements HookUseCases, TaskHookRecipients {

    private static final int MAX_HOOKS = 10;

    private final HookRepository hooks;
    private final TaskRepository tasks;
    private final TaskAccess access;
    private final BoardAccess boards;
    private final TeamAccessPolicy teams;
    private final UserDirectory users;

    TaskHookService(HookRepository hooks, TaskRepository tasks, TaskAccess access, BoardAccess boards,
                    TeamAccessPolicy teams, UserDirectory users) {
        this.hooks = hooks;
        this.tasks = tasks;
        this.access = access;
        this.boards = boards;
        this.teams = teams;
        this.users = users;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireTaskCreator(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
        requireCreator(actor, taskId);
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireHookOwner(UserId actor, UUID hookId) {
        requireTaskCreator(actor, taskId(hookId));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<HookView> listHooks(UserId actor, UUID taskId) {
        var boardId = access.boardId(taskId);
        var scope = boards.requireBoard(actor, boardId);
        requireCreator(actor, taskId);
        return views(hooks.findHooks(taskId), scope.teamId());
    }

    @Override
    @Transactional
    public HookView createHook(UserId actor, UUID taskId, CreateHook command) {
        var locked = access.lockTask(actor, taskId);
        requireCreator(actor, taskId);
        checkLimit(hooks.countHooks(taskId) + 1);
        var teamId = locked.scope().teamId();
        var hook = addHook(taskId, locked.boardId(), teamId, command);
        return views(List.of(hook), teamId).getFirst();
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void createInitialHooks(Task task, UUID teamId, List<CreateHook> commands) {
        checkLimit(commands.size());
        for (CreateHook command : commands) {
            addHook(task.id(), task.boardId(), teamId, command);
        }
    }

    @Override
    @Transactional
    public HookView updateHook(UserId actor, UUID hookId, UpdateHook command) {
        UUID taskId = taskId(hookId);
        var locked = access.lockTask(actor, taskId);
        requireCreator(actor, taskId);
        var existing = hooks.findHook(hookId).orElseThrow(TaskAccess::notFound);
        if (existing.version() != command.version()) {
            throw new ApiException(HttpStatus.CONFLICT, "hook.version_conflict", "The hook has changed.");
        }

        var trigger = command.trigger() == null ? existing.trigger() : command.trigger();
        var statusId = validatedTarget(locked.boardId(), trigger, command.targetStatusId().resolve(existing.targetStatusId()));
        var teamId = locked.scope().teamId();
        var recipients = command.recipientIds() == null
                ? existing.recipientIds()
                : validatedRecipients(teamId, command.recipientIds());
        boolean active = command.active() == null ? existing.active() : command.active();
        var updated = new Hook(hookId, taskId, locked.boardId(), trigger, statusId, existing.channel(), active,
                recipients, existing.version(), existing.createdAt());
        var saved = updated.equals(existing) ? existing : hooks.updateHook(updated,
                !recipients.equals(existing.recipientIds()));
        return views(List.of(saved), teamId).getFirst();
    }

    @Override
    @Transactional
    public void deleteHook(UserId actor, UUID hookId) {
        UUID taskId = taskId(hookId);
        access.lockTask(actor, taskId);
        requireCreator(actor, taskId);
        hooks.findTaskId(hookId).orElseThrow(TaskAccess::notFound);
        hooks.deleteHook(hookId);
    }

    @Override
    @Transactional(readOnly = true)
    public Set<UUID> matchingRecipients(UUID taskId, UUID enteredStatusId) {
        return hooks.matchingRecipients(taskId, enteredStatusId);
    }

    private Hook addHook(UUID taskId, UUID boardId, UUID teamId, CreateHook command) {
        var statusId = validatedTarget(boardId, command.trigger(), command.targetStatusId());
        var recipients = validatedRecipients(teamId, command.recipientIds());
        var channel = command.channel() == null ? HookChannel.EMAIL : command.channel();
        var hook = new Hook(UuidV7.generate(), taskId, boardId, command.trigger(), statusId, channel, true,
                recipients, 0, Instant.now().truncatedTo(ChronoUnit.MICROS));
        hooks.addHook(hook);
        return hook;
    }

    private UUID validatedTarget(UUID boardId, HookTrigger trigger, UUID statusId) {
        if (trigger == HookTrigger.ANY_CHANGE) {
            return null;
        }
        if (statusId == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "hook.target_status_required", "Choose a target status.");
        }
        if (!boards.orderedStatusIds(boardId).contains(statusId)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "hook.invalid_status", "The target status is not on the board.");
        }
        return statusId;
    }

    private List<UUID> validatedRecipients(UUID teamId, List<UUID> ids) {
        if (teams.lockMemberIds(teamId, ids).size() != ids.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "hook.recipient_not_member",
                    "Every recipient must be a team member.");
        }
        return ids.stream().sorted().toList();
    }

    private List<HookView> views(List<Hook> saved, UUID teamId) {
        if (saved.isEmpty()) {
            return List.of();
        }
        var ids = saved.stream().flatMap(hook -> hook.recipientIds().stream()).collect(Collectors.toSet());
        var profiles = users.findProfiles(ids);
        var members = teams.findMemberIds(teamId, ids);
        return saved.stream().map(hook -> {
            var recipients = hook.recipientIds().stream().map(id -> {
                var profile = profiles.get(id);
                String name = profile == null ? id.toString() : profile.name();
                String avatarUrl = profile == null ? null : profile.avatarUrl();
                return new Recipient(id, name, avatarUrl, members.contains(id));
            }).toList();
            return new HookView(hook.id(), hook.taskId(), hook.trigger(), hook.targetStatusId(), hook.channel(),
                    hook.active(), recipients, hook.version(), hook.createdAt());
        }).toList();
    }

    private UUID taskId(UUID hookId) {
        return hooks.findTaskId(hookId).orElseThrow(TaskAccess::notFound);
    }

    private void requireCreator(UserId actor, UUID taskId) {
        UUID creatorId = tasks.findCreatorId(taskId).orElseThrow(TaskAccess::notFound);
        if (!creatorId.equals(actor.value())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "hook.forbidden", "Only the task creator can manage hooks.");
        }
    }

    private static void checkLimit(long count) {
        if (count > MAX_HOOKS) {
            throw new ApiException(HttpStatus.CONFLICT, "hook.limit_reached", "A task may have up to ten hooks.");
        }
    }
}
