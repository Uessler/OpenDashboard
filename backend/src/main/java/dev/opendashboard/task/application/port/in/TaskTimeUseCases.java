package dev.opendashboard.task.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.application.port.in.TaskUseCases.Person;
import dev.opendashboard.task.domain.TimeEntry;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface TaskTimeUseCases {

    void requireTaskAccess(UserId actor, UUID taskId);

    void requireEntryAccess(UserId actor, UUID entryId);

    TaskTime list(UserId actor, UUID taskId);

    Entry add(UserId actor, UUID taskId, int minutes, LocalDate workedOn, String note);

    Entry edit(UserId actor, UUID entryId, EditEntry edit);

    void delete(UserId actor, UUID entryId);

    record EditEntry(Integer minutes, FieldPatch<LocalDate> workedOn, FieldPatch<String> note, long version) {
    }

    record Entry(TimeEntry entry, Person user) {
    }

    record TaskTime(List<Entry> entries, long ownMinutes, long subtaskMinutes, long totalMinutes) {
    }
}
