package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.TeamHomeSnapshot;

import java.util.UUID;

public interface TeamHomeRepository {

    TeamHomeSnapshot read(UUID teamId, UUID actorId);
}
