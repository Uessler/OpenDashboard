package dev.opendashboard.board;

import dev.opendashboard.identity.UserId;

import java.util.List;
import java.util.UUID;

/** Task changes caused by board commands, performed in the same transaction as the cascade. */
public interface BoardTaskChanges {

    void removingBoard(UserId actor, UUID boardId);

    void removingLabel(UserId actor, UUID boardId, BoardAccess.Scope scope, UUID labelId, List<Label> labels);
}
