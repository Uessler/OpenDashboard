package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.port.out.ProgressReportRepository;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.SqlArrayValue;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.Types;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;

@Repository
class PostgresProgressReportRepository implements ProgressReportRepository {

    private final JdbcClient database;
    private final JsonMapper json;
    private final String query;

    PostgresProgressReportRepository(JdbcClient database, JsonMapper json) throws IOException {
        this.database = database;
        this.json = json;
        this.query = new ClassPathResource("sql/progress-report.sql").getContentAsString(StandardCharsets.UTF_8);
    }

    @Override
    public Optional<Aggregates> aggregate(Filter filter) {
        return database.sql(query)
                .param("boards", new SqlArrayValue("uuid", filter.boardIds().toArray()))
                .param("now", OffsetDateTime.ofInstant(filter.now(), ZoneOffset.UTC))
                .param("zone", filter.zone().getId())
                .param("from", filter.from()).param("to", filter.to())
                .param("periodStart", filter.from().atStartOfDay(filter.zone()).toOffsetDateTime())
                .param("periodEnd", filter.to().plusDays(1).atStartOfDay(filter.zone()).toOffsetDateTime())
                .param("staleSince", filter.now().atZone(filter.zone()).minusDays(filter.staleDays()).toOffsetDateTime())
                .param("assignee", filter.assigneeId(), Types.OTHER)
                .param("workloadUser", filter.workloadUserId(), Types.OTHER)
                .param("activeUsers", new SqlArrayValue("uuid", filter.activeUsers().toArray()))
                .query((row, index) -> json.readValue(row.getString("report"), Aggregates.class))
                .optional();
    }
}
