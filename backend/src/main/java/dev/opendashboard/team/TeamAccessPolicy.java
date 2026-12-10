package dev.opendashboard.team;

import dev.opendashboard.identity.UserId;

import java.util.Collection;
import java.util.Set;
import java.util.UUID;

public interface TeamAccessPolicy {

    TeamRole requireMember(UUID teamId, UserId actor);

    Set<UUID> memberIds(UUID teamId);

    Set<UUID> findMemberIds(UUID teamId, Collection<UUID> userIds);

    /** Keeps the membership rows returned here from being removed until the caller's transaction ends. */
    Set<UUID> lockMemberIds(UUID teamId, Collection<UUID> userIds);
}
