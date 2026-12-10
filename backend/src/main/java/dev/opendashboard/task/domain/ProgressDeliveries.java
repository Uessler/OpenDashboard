package dev.opendashboard.task.domain;

import java.time.LocalDate;
import java.util.List;

public record ProgressDeliveries(long created, long delivered, long reopened, long openNow, List<Week> weeks) {

    public record Week(LocalDate weekStart, long created, long delivered) {
    }
}
