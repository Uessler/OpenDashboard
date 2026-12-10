package dev.opendashboard.task.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.task.TimeEntryChanged;
import dev.opendashboard.task.application.TaskAccess.LockedTask;
import dev.opendashboard.task.application.port.in.TaskTimeUseCases;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;
import dev.opendashboard.task.domain.TimeEntry;
import dev.opendashboard.task.domain.port.out.TaskRepository;
import dev.opendashboard.task.domain.port.out.TimeEntryRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
class TaskTimeService implements TaskTimeUseCases {

    private static final int MAX_ENTRIES = 1000;
    private static final LocalDate EARLIEST_DATE = LocalDate.of(2000, 1, 1);
    private static final String HISTORY_FIELD = "time_entry";

    private final TaskAccess access;
    private final TaskRepository tasks;
    private final TimeEntryRepository entries;
    private final TaskHistory history;
    private final UserDirectory users;
    private final ApplicationEventPublisher events;

    TaskTimeService(TaskAccess access, TaskRepository tasks, TimeEntryRepository entries, TaskHistory history,
            UserDirectory users, ApplicationEventPublisher events) {
        this.access = access;
        this.tasks = tasks;
        this.entries = entries;
        this.history = history;
        this.users = users;
        this.events = events;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireTaskAccess(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public void requireEntryAccess(UserId actor, UUID entryId) {
        access.requireTask(actor, taskId(entryId));
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public TaskTime list(UserId actor, UUID taskId) {
        access.requireTask(actor, taskId);
        var records = entries.listEntries(taskId);
        var profiles = users.findProfiles(records.stream().map(TimeEntry::userId).collect(Collectors.toSet()));
        var totals = entries.taskTotals(taskId);
        return new TaskTime(records.stream().map(entry -> new Entry(entry, TaskService.person(profiles, entry.userId())))
                .toList(), totals.ownMinutes(), totals.subtaskMinutes(), totals.totalMinutes());
    }

    @Override
    @Transactional
    public Entry add(UserId actor, UUID taskId, int minutes, LocalDate workedOn, String note) {
        var locked = access.lockTask(actor, taskId);
        requireWorkedOn(workedOn);
        if (entries.countEntries(taskId) >= MAX_ENTRIES) {
            throw new ApiException(HttpStatus.CONFLICT, "time_entry.limit_reached",
                    "A task can have at most 1000 time entries.");
        }
        Instant now = now();
        var entry = new TimeEntry(UuidV7.generate(), taskId, actor.value(), minutes, workedOn,
                TimeEntry.normalizeNote(note), 0, now, now);
        var author = person(actor.value());
        entries.addEntry(entry);
        history.record(taskId, actor, now, HISTORY_FIELD, null, snapshot(entry, author));
        publish(actor, locked, taskId);
        return new Entry(entry, author);
    }

    @Override
    @Transactional
    public Entry edit(UserId actor, UUID entryId, EditEntry edit) {
        UUID taskId = taskId(entryId);
        var locked = access.lockTask(actor, taskId);
        var current = entries.findEntry(entryId).orElseThrow(TaskAccess::notFound);
        if (!current.userId().equals(actor.value())) {
            throw TaskAccess.forbidden();
        }
        if (current.version() != edit.version()) {
            throw new ApiException(HttpStatus.CONFLICT, "time_entry.version_conflict", "The time entry has changed.");
        }
        if (edit.workedOn().present()) {
            requireWorkedOn(edit.workedOn().value());
        }

        int minutes = edit.minutes() == null ? current.minutes() : edit.minutes();
        LocalDate workedOn = edit.workedOn().resolve(current.workedOn());
        String note = TimeEntry.normalizeNote(edit.note().resolve(current.note()));
        var author = person(actor.value());
        if (minutes == current.minutes() && workedOn.equals(current.workedOn()) && Objects.equals(note, current.note())) {
            return new Entry(current, author);
        }

        Instant now = now();
        if (!now.isAfter(current.updatedAt())) {
            now = current.updatedAt().plus(1, ChronoUnit.MICROS);
        }
        var updated = entries.updateEntry(entryId, minutes, workedOn, note, now);
        history.record(taskId, actor, now, HISTORY_FIELD, snapshot(current, author), snapshot(updated, author));
        publish(actor, locked, taskId);
        return new Entry(updated, author);
    }

    @Override
    @Transactional
    public void delete(UserId actor, UUID entryId) {
        UUID taskId = taskId(entryId);
        var locked = access.lockTask(actor, taskId);
        var entry = entries.findEntry(entryId).orElseThrow(TaskAccess::notFound);
        if (!entry.userId().equals(actor.value()) && !locked.scope().role().canManageTeam()) {
            throw TaskAccess.forbidden();
        }
        entries.deleteEntry(entryId);
        history.record(taskId, actor, now(), HISTORY_FIELD, snapshot(entry, person(entry.userId())), null);
        publish(actor, locked, taskId);
    }

    private UUID taskId(UUID entryId) {
        return entries.findTaskId(entryId).orElseThrow(TaskAccess::notFound);
    }

    private Person person(UUID userId) {
        var profile = users.findProfile(userId).orElseThrow(TaskAccess::notFound);
        return new Person(userId, profile.name(), profile.avatarUrl());
    }

    private void publish(UserId actor, LockedTask locked, UUID taskId) {
        events.publishEvent(new TimeEntryChanged(taskId, tasks.findParentId(taskId).orElse(null),
                locked.boardId(), actor.value()));
    }

    private static void requireWorkedOn(LocalDate date) {
        if (date == null || date.isBefore(EARLIEST_DATE) || date.isAfter(LocalDate.now(ZoneOffset.UTC).plusDays(1))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "time_entry.invalid_date",
                    "The work date must be between 2000-01-01 and tomorrow in UTC.");
        }
    }

    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }

    private static Snapshot snapshot(TimeEntry entry, Person author) {
        return new Snapshot(entry.id(), author.id(), author.name(), entry.minutes(), entry.workedOn());
    }

    record Snapshot(UUID id, UUID userId, String userName, int minutes, LocalDate workedOn) {
    }
}
