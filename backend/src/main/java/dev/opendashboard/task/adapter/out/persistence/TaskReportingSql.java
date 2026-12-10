package dev.opendashboard.task.adapter.out.persistence;

import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

final class TaskReportingSql {

    private static final String STATUSES = """
            SELECT id, board_id, name, position, counts_as_delivery, category = 'DONE' AS done,
                   category = 'TODO' OR row_number() OVER (PARTITION BY board_id ORDER BY position) = 1 AS not_started
            FROM board_statuses
            WHERE board_id IN (SELECT id FROM selected_boards)
            """;

    private static final String LAST_ACTIVITY = """
            greatest(t.created_at,
                (SELECT h.at FROM task_history h WHERE h.task_id = t.id ORDER BY h.at DESC LIMIT 1),
                (SELECT coalesce(c.edited_at, c.created_at) FROM comments c WHERE c.task_id = t.id
                 ORDER BY coalesce(c.edited_at, c.created_at) DESC LIMIT 1))
            """;

    private TaskReportingSql() {
    }

    // Both queries supply selected_boards and use t for the task whose activity they measure.
    static String read(String name) throws IOException {
        return new ClassPathResource("sql/" + name).getContentAsString(StandardCharsets.UTF_8)
                .formatted(STATUSES.strip(), LAST_ACTIVITY.strip());
    }
}
