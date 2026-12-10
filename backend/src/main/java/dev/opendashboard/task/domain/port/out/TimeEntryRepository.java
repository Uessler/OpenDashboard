package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.TimeEntry;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TimeEntryRepository {

    Optional<UUID> findTaskId(UUID entryId);

    Optional<TimeEntry> findEntry(UUID entryId);

    List<TimeEntry> listEntries(UUID taskId);

    long countEntries(UUID taskId);

    Totals taskTotals(UUID taskId);

    void addEntry(TimeEntry entry);

    TimeEntry updateEntry(UUID id, int minutes, LocalDate workedOn, String note, Instant updatedAt);

    void deleteEntry(UUID entryId);

    record Totals(long ownMinutes, long subtaskMinutes) {
        public long totalMinutes() {
            return Math.addExact(ownMinutes, subtaskMinutes);
        }
    }
}
