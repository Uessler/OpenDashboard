package dev.opendashboard.task.domain.port.out;

import dev.opendashboard.task.domain.Hook;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface HookRepository {

    Optional<UUID> findTaskId(UUID hookId);

    Optional<Hook> findHook(UUID hookId);

    List<Hook> findHooks(UUID taskId);

    long countHooks(UUID taskId);

    void addHook(Hook hook);

    Hook updateHook(Hook hook, boolean replaceRecipients);

    void deleteHook(UUID hookId);

    Set<UUID> matchingRecipients(UUID taskId, UUID enteredStatusId);
}
