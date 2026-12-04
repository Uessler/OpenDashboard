package dev.opendashboard.team;

import dev.opendashboard.identity.UserId;

import java.util.UUID;

public interface TeamAccessPolicy {

    TeamRole requireMember(UUID teamId, UserId actor);
}
