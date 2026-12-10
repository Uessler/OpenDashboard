package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.domain.TeamHomeSnapshot;
import dev.opendashboard.task.domain.port.out.TeamHomeRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.util.UUID;

@Repository
class PostgresTeamHomeRepository implements TeamHomeRepository {

    private final JdbcClient database;
    private final JsonMapper json;
    private final String query;

    PostgresTeamHomeRepository(JdbcClient database, JsonMapper json) throws IOException {
        this.database = database;
        this.json = json;
        this.query = TaskReportingSql.read("team-home.sql");
    }

    @Override
    public TeamHomeSnapshot read(UUID teamId, UUID actorId) {
        return database.sql(query).param("team", teamId).param("actor", actorId)
                .query((row, index) -> json.readValue(row.getString("home"), TeamHomeSnapshot.class)).single();
    }
}
