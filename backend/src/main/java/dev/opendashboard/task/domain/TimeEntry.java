package dev.opendashboard.task.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

public record TimeEntry(UUID id, UUID taskId, UUID userId, int minutes, LocalDate workedOn, String note,
                        long version, Instant createdAt, Instant updatedAt) {

    public static String normalizeNote(String note) {
        return note == null || note.isBlank() ? null : note;
    }
}
