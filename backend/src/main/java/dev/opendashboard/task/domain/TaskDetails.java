package dev.opendashboard.task.domain;

import java.util.UUID;

public record TaskDetails(Parent parent, Counts counts, long timeSpentMinutes) {

    public record Parent(UUID id, long number, String title) {
    }

    public record Counts(long subtaskCount, long subtaskDoneCount, long commentCount, long attachmentCount) {
    }
}
