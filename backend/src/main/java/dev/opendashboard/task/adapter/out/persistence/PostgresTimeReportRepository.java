package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.port.out.TimeReportRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.SqlArrayValue;
import org.springframework.stereotype.Repository;

import java.sql.Types;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Repository
class PostgresTimeReportRepository implements TimeReportRepository {

    private static final String SOURCE = """
            FROM time_entries entry
            JOIN tasks task ON task.id = entry.task_id
            """;

    private static final String PERIOD_AND_BOARDS = """
            WHERE task.board_id = ANY(:boards)
              AND entry.worked_on BETWEEN :from AND :to
            """;

    private static final String SELECTED_USER = """
            AND entry.user_id = :user
            """;

    private final JdbcClient database;

    PostgresTimeReportRepository(JdbcClient database) {
        this.database = database;
    }

    @Override
    public Totals totals(Filter filter) {
        return period("""
                SELECT COALESCE(sum(entry.minutes), 0) AS team_minutes,
                       COALESCE(sum(entry.minutes) FILTER (
                           WHERE CAST(:user AS uuid) IS NULL OR entry.user_id = :user
                       ), 0) AS selected_minutes
                """ + SOURCE + PERIOD_AND_BOARDS, filter)
                .param("user", filter.userId(), Types.OTHER)
                .query((row, index) -> new Totals(row.getLong("team_minutes"), row.getLong("selected_minutes")))
                .single();
    }

    @Override
    public List<UserRow> byUser(Filter filter) {
        return selected("""
                SELECT entry.user_id, sum(entry.minutes) AS minutes, count(DISTINCT entry.task_id) AS task_count
                """ + SOURCE, """
                GROUP BY entry.user_id
                ORDER BY minutes DESC, entry.user_id
                """, filter).query((row, index) -> new UserRow(row.getObject("user_id", UUID.class),
                        row.getLong("minutes"), row.getLong("task_count"))).list();
    }

    @Override
    public List<TaskRow> byTask(Filter filter) {
        return selected("""
                SELECT task.id, task.number, task.title, parent.number AS parent_number, task.board_id,
                       entry.user_id, sum(entry.minutes) AS minutes, max(entry.worked_on) AS last_worked_on
                """ + SOURCE + "LEFT JOIN tasks parent ON parent.id = task.parent_id\n", """
                GROUP BY task.id, parent.number, entry.user_id
                ORDER BY minutes DESC, task.board_id, task.number, entry.user_id
                """, filter).query((row, index) -> new TaskRow(row.getObject("id", UUID.class), row.getLong("number"),
                        row.getString("title"), row.getObject("parent_number", Long.class),
                        row.getObject("board_id", UUID.class), row.getObject("user_id", UUID.class),
                        row.getLong("minutes"), row.getObject("last_worked_on", LocalDate.class))).list();
    }

    private JdbcClient.StatementSpec selected(String query, String grouping, Filter filter) {
        if (filter.userId() == null) {
            return period(query + PERIOD_AND_BOARDS + grouping, filter);
        }
        return period(query + PERIOD_AND_BOARDS + SELECTED_USER + grouping, filter)
                .param("user", filter.userId());
    }

    private JdbcClient.StatementSpec period(String query, Filter filter) {
        return database.sql(query)
                .param("boards", new SqlArrayValue("uuid", filter.boardIds().toArray()))
                .param("from", filter.from()).param("to", filter.to());
    }
}
