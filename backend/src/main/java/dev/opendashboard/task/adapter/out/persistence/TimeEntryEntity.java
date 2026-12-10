package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.TimeEntry;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "time_entries")
class TimeEntryEntity {

    @Id
    private UUID id;
    private UUID taskId;
    private UUID userId;
    private int minutes;
    private LocalDate workedOn;
    private String note;
    @Version
    private long version;
    private Instant createdAt;
    private Instant updatedAt;

    protected TimeEntryEntity() {
    }

    TimeEntryEntity(TimeEntry entry) {
        id = entry.id();
        taskId = entry.taskId();
        userId = entry.userId();
        minutes = entry.minutes();
        workedOn = entry.workedOn();
        note = entry.note();
        createdAt = entry.createdAt();
        updatedAt = entry.updatedAt();
    }

    void edit(int minutes, LocalDate workedOn, String note, Instant at) {
        this.minutes = minutes;
        this.workedOn = workedOn;
        this.note = note;
        this.updatedAt = at;
    }

    TimeEntry toDomain() {
        return new TimeEntry(id, taskId, userId, minutes, workedOn, note, version, createdAt, updatedAt);
    }
}
