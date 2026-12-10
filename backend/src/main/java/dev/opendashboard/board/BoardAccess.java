package dev.opendashboard.board;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.team.TeamRole;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Board operations needed by task commands and queries. Commands share the board row lock. */
public interface BoardAccess {

    Scope requireBoard(UserId actor, UUID boardId);

    Scope lockBoard(UserId actor, UUID boardId);

    /** Lists board names for a team whose membership the caller has already checked. */
    Map<UUID, String> boardNames(UUID teamId);

    List<UUID> orderedStatusIds(UUID boardId);

    String statusName(UUID statusId);

    List<Label> labels(UUID boardId);

    long nextTaskNumber(UUID boardId);

    record Scope(UUID teamId, TeamRole role, String boardName) {
    }
}
