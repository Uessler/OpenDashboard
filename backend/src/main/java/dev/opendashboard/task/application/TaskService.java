package dev.opendashboard.task.application;

import dev.opendashboard.board.BoardAccess;
import dev.opendashboard.board.Label;
import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.FractionalIndex;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.TaskChanged;
import dev.opendashboard.task.TaskChanged.Change;
import dev.opendashboard.task.TaskCreated;
import dev.opendashboard.task.TaskDeleted;
import dev.opendashboard.task.TaskMoved;
import dev.opendashboard.task.TaskNotificationSnapshot;
import dev.opendashboard.task.TaskPriority;
import dev.opendashboard.task.application.TaskHistory.Reference;
import dev.opendashboard.task.application.port.in.TaskUseCases;
import dev.opendashboard.task.domain.Task;
import dev.opendashboard.task.domain.TaskFilter;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import dev.opendashboard.task.domain.port.out.TaskRepository.PositionedTask;
import dev.opendashboard.task.domain.port.out.TaskRepository.TaskIdentity;
import dev.opendashboard.task.domain.port.out.TaskRepository.TaskRow;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
class TaskService implements TaskUseCases {

    private final TaskRepository tasks;
    private final BoardAccess boards;
    private final TaskAccess access;
    private final TaskHistory history;
    private final TaskHookService hooks;
    private final TaskNotificationSnapshots snapshots;
    private final TeamAccessPolicy teams;
    private final UserDirectory users;
    private final ApplicationEventPublisher events;

    TaskService(TaskRepository tasks, BoardAccess boards, TeamAccessPolicy teams, UserDirectory users,
            ApplicationEventPublisher events, TaskAccess access, TaskHistory history, TaskHookService hooks,
            TaskNotificationSnapshots snapshots) {
        this.tasks = tasks;
        this.boards = boards;
        this.teams = teams;
        this.users = users;
        this.events = events;
        this.access = access;
        this.history = history;
        this.hooks = hooks;
        this.snapshots = snapshots;
    }

    @Override
    @Transactional
    public TaskView createTask(UserId actor, UUID boardId, CreateTask command) {
        var scope = boards.lockBoard(actor, boardId);
        validateParent(command.parentId(), boardId);
        var columns = boards.orderedStatusIds(boardId);
        var statusId = command.statusId() == null ? columns.getFirst() : command.statusId();
        if (!columns.contains(statusId)) {
            throw invalidPosition();
        }
        requireValidAssignee(scope.teamId(), command.assigneeId());
        var labels = labelsById(boardId);
        var labelIds = checkedLabelIds(command.labelIds(), labels);
        String position = FractionalIndex.between(tasks.lastPosition(statusId).orElse(null), null);
        if (position.length() > FractionalIndex.MAX_LENGTH) {
            var column = tasks.column(statusId);
            position = rebalance(column, column.size());
        }
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        var priority = command.priority() == null ? TaskPriority.MEDIUM : command.priority();
        var task = new Task(UuidV7.generate(), boardId, command.parentId(), boards.nextTaskNumber(boardId), statusId,
                command.title().strip(), command.description(), priority, command.assigneeId(), actor.value(),
                command.dueDate(), position, now, now, 0, labelIds);
        tasks.addTask(task);
        hooks.createInitialHooks(task, scope.teamId(), command.hooks());
        history.record(task.id(), actor, now, "created", null, null);
        events.publishEvent(new TaskCreated(task.id(), boardId, actor.value(), now, task.parentId()));
        return view(task, labels);
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<TaskView> listTasks(UserId actor, UUID boardId, Query query) {
        boards.requireBoard(actor, boardId);
        var assignee = parseAssignee(actor, query.assignee());
        var filter = new TaskFilter(listOrEmpty(query.statuses()), assignee, "none".equals(query.assignee()),
                listOrEmpty(query.priorities()), listOrEmpty(query.labels()), query.dueBy(), query.text());
        return views(tasks.findTasks(boardId, filter), labelsById(boardId));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public TaskView getTask(UserId actor, UUID taskId) {
        UUID boardId = access.requireTask(actor, taskId);
        return view(task(taskId), labelsById(boardId));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<TaskView> listSubtasks(UserId actor, UUID taskId) {
        UUID boardId = access.requireTask(actor, taskId);
        return views(tasks.findSubtasks(taskId), labelsById(boardId));
    }

    @Override
    @Transactional
    public TaskView updateTask(UserId actor, UUID taskId, UpdateTask command) {
        var locked = access.lockTask(actor, taskId);
        UUID boardId = locked.boardId();
        var scope = locked.scope();
        var existing = task(taskId);
        if (existing.version() != command.version()) {
            throw new ApiException(HttpStatus.CONFLICT, "task.version_conflict", "The task has changed.");
        }

        UUID assignee = command.assigneeId().resolve(existing.assigneeId());
        if (command.assigneeId().present()) {
            requireValidAssignee(scope.teamId(), assignee);
        }
        var labels = labelsById(boardId);
        var labelIds = command.labelIds() == null ? existing.labelIds() : checkedLabelIds(command.labelIds(), labels);
        var updated = new Task(taskId, boardId, existing.parentId(), existing.number(), existing.statusId(),
                command.title() == null ? existing.title() : command.title().strip(),
                command.description().resolve(existing.description()),
                command.priority() == null ? existing.priority() : command.priority(), assignee, existing.creatorId(),
                command.dueDate().resolve(existing.dueDate()), existing.position(), existing.createdAt(),
                nextUpdate(existing), existing.version(), labelIds);

        var changes = changesBetween(existing, updated);
        if (changes.isEmpty()) {
            return view(existing, labels);
        }
        var saved = tasks.updateTask(updated, !labelIds.equals(existing.labelIds()));
        var recorded = history.recordChanges(saved, actor, changes, labels);
        publishChange(saved, actor, scope, changes, null, recorded);
        return view(saved, labels);
    }

    @Override
    @Transactional
    public TaskView moveTask(UserId actor, UUID taskId, UUID statusId, UUID afterTaskId, UUID beforeTaskId) {
        var locked = access.lockTask(actor, taskId);
        UUID boardId = locked.boardId();
        var existing = task(taskId);
        if (!boards.orderedStatusIds(boardId).contains(statusId)) {
            throw invalidPosition();
        }

        var column = tasks.column(statusId).stream().filter(entry -> !entry.id().equals(taskId)).toList();
        int next = column.size();
        if (afterTaskId != null || beforeTaskId != null) {
            int previous = afterTaskId == null ? -1 : indexOf(column, afterTaskId);
            next = beforeTaskId == null ? column.size() : indexOf(column, beforeTaskId);
            if (next != previous + 1) {
                throw invalidPosition();
            }
        }

        String position = positionAt(column, next);
        var updated = new Task(taskId, boardId, existing.parentId(), existing.number(), statusId, existing.title(),
                existing.description(), existing.priority(), existing.assigneeId(), existing.creatorId(),
                existing.dueDate(), position, existing.createdAt(), nextUpdate(existing), existing.version(),
                existing.labelIds());
        var saved = tasks.updateTask(updated, false);
        events.publishEvent(new TaskMoved(taskId, boardId, actor.value(), saved.updatedAt(), existing.statusId(),
                saved.statusId(), existing.position(), saved.position(), saved.parentId(), saved.version()));
        var changes = changesBetween(existing, saved);
        var labels = labelsById(boardId);
        if (!changes.isEmpty()) {
            UUID enteredStatusId = null;
            List<TaskNotificationSnapshot.Change> recorded = List.of();
            if (!existing.statusId().equals(saved.statusId())) {
                enteredStatusId = saved.statusId();
                recorded = List.of(history.recordChange(taskId, actor, saved.updatedAt(), "status",
                        new Reference(existing.statusId(), boards.statusName(existing.statusId())),
                        new Reference(saved.statusId(), boards.statusName(saved.statusId()))));
            }
            publishChange(saved, actor, locked.scope(), changes, enteredStatusId, recorded);
        }
        return view(saved, labels);
    }

    @Override
    @Transactional
    public void deleteTask(UserId actor, UUID taskId) {
        var locked = access.lockTask(actor, taskId);
        UUID boardId = locked.boardId();
        var scope = locked.scope();
        var task = task(taskId);
        if (!scope.role().canManageTeam() && !actor.value().equals(task.creatorId())) {
            throw TaskAccess.forbidden();
        }
        var childIds = tasks.findChildIds(taskId);
        tasks.deleteTask(taskId);
        Instant now = Instant.now();
        for (UUID childId : childIds) {
            events.publishEvent(new TaskDeleted(childId, boardId, actor.value(), now, taskId, UuidV7.generate()));
        }
        events.publishEvent(new TaskDeleted(taskId, boardId, actor.value(), now, task.parentId(), UuidV7.generate()));
    }

    private void publishChange(Task task, UserId actor, BoardAccess.Scope board, List<Change> changes,
            UUID enteredStatusId, List<TaskNotificationSnapshot.Change> recorded) {
        var snapshot = snapshots.capture(new TaskIdentity(task.number(), task.title()), board, actor);
        events.publishEvent(new TaskChanged(UuidV7.generate(), task.id(), task.boardId(), actor.value(),
                task.updatedAt(), changes, enteredStatusId, snapshot, recorded, task.parentId(), task.version()));
    }

    private String positionAt(List<PositionedTask> column, int index) {
        String lower = index == 0 ? null : column.get(index - 1).position();
        String upper = index == column.size() ? null : column.get(index).position();
        String position = FractionalIndex.between(lower, upper);
        return position.length() <= FractionalIndex.MAX_LENGTH ? position : rebalance(column, index);
    }

    private String rebalance(List<PositionedTask> column, int index) {
        var keys = FractionalIndex.evenlySpaced(column.size() + 1);
        var updated = new ArrayList<PositionedTask>(column.size());
        for (int i = 0; i < column.size(); i++) {
            updated.add(new PositionedTask(column.get(i).id(), keys.get(i < index ? i : i + 1)));
        }
        tasks.updatePositions(updated);
        return keys.get(index);
    }

    private static int indexOf(List<PositionedTask> column, UUID neighbor) {
        for (int i = 0; i < column.size(); i++) {
            if (column.get(i).id().equals(neighbor)) {
                return i;
            }
        }
        throw invalidPosition();
    }

    private void requireValidAssignee(UUID teamId, UUID assignee) {
        if (assignee == null) {
            return;
        }
        try {
            teams.requireMember(teamId, new UserId(assignee));
        } catch (ApiException failure) {
            if (failure.getStatusCode() != HttpStatus.NOT_FOUND) {
                throw failure;
            }
            throw new ApiException(HttpStatus.BAD_REQUEST, "task.assignee_not_member",
                    "The assignee must be a team member.");
        }
    }

    private Map<UUID, Label> labelsById(UUID boardId) {
        return boards.labels(boardId).stream().collect(Collectors.toMap(Label::id, Function.identity()));
    }

    private static List<UUID> checkedLabelIds(List<UUID> ids, Map<UUID, Label> labels) {
        var distinct = listOrEmpty(ids).stream().distinct().sorted().toList();
        if (!labels.keySet().containsAll(distinct)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "task.label_not_in_board", "The label is not on the board.");
        }
        return distinct;
    }

    private TaskView view(Task task, Map<UUID, Label> labels) {
        return views(List.of(new TaskRow(task, tasks.getDetails(task.id()))), labels).getFirst();
    }

    private List<TaskView> views(List<TaskRow> items, Map<UUID, Label> labels) {
        if (items.isEmpty()) {
            return List.of();
        }
        var userIds = new HashSet<UUID>();
        for (TaskRow row : items) {
            var task = row.task();
            userIds.add(task.creatorId());
            if (task.assigneeId() != null) {
                userIds.add(task.assigneeId());
            }
        }
        var profiles = users.findProfiles(userIds);
        return items.stream().map(row -> {
            var task = row.task();
            return new TaskView(task, person(profiles, task.assigneeId()),
                    task.labelIds().stream().map(labels::get).toList(), person(profiles, task.creatorId()),
                    row.details().parent(), row.details().counts(), row.details().timeSpentMinutes());
        }).toList();
    }

    static Person person(Map<UUID, Profile> profiles, UUID id) {
        if (id == null) {
            return null;
        }
        var user = profiles.get(id);
        return new Person(id, user.name(), user.avatarUrl());
    }

    private static UUID parseAssignee(UserId actor, String assignee) {
        if (assignee == null || assignee.isBlank() || assignee.equals("none")) {
            return null;
        }
        if (assignee.equals("me")) {
            return actor.value();
        }
        try {
            UUID id = UUID.fromString(assignee);
            if (id.toString().equalsIgnoreCase(assignee)) {
                return id;
            }
        } catch (IllegalArgumentException ignored) {
            // Return the same problem for malformed and abbreviated UUID values.
        }
        throw new ApiException(HttpStatus.BAD_REQUEST, "request.invalid", "Assignee must be a UUID, me or none.");
    }

    private static List<Change> changesBetween(Task previous, Task next) {
        var changes = new ArrayList<Change>();
        addChange(changes, "title", previous.title(), next.title());
        addChange(changes, "description", previous.description(), next.description());
        addChange(changes, "priority", previous.priority(), next.priority());
        addChange(changes, "assigneeId", previous.assigneeId(), next.assigneeId());
        addChange(changes, "dueDate", previous.dueDate(), next.dueDate());
        addChange(changes, "labelIds", previous.labelIds(), next.labelIds());
        addChange(changes, "statusId", previous.statusId(), next.statusId());
        addChange(changes, "position", previous.position(), next.position());
        return changes;
    }

    private static void addChange(List<Change> changes, String field, Object previous, Object next) {
        if (!Objects.equals(previous, next)) {
            changes.add(new Change(field, previous, next));
        }
    }

    private void validateParent(UUID parentId, UUID boardId) {
        if (parentId != null && tasks.findTask(parentId)
                .filter(parent -> parent.boardId().equals(boardId) && parent.parentId() == null).isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "task.invalid_parent",
                    "The parent must be a top-level task on this board.");
        }
    }

    private Task task(UUID taskId) {
        return tasks.findTask(taskId).orElseThrow(TaskAccess::notFound);
    }

    private static Instant nextUpdate(Task task) {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        return now.isAfter(task.updatedAt()) ? now : task.updatedAt().plus(1, ChronoUnit.MICROS);
    }

    private static <T> List<T> listOrEmpty(List<T> values) {
        return values == null ? List.of() : values;
    }

    private static ApiException invalidPosition() {
        return new ApiException(HttpStatus.BAD_REQUEST, "task.invalid_position", "Invalid position in the destination status.");
    }
}
