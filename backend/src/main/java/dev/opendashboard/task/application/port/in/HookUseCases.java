package dev.opendashboard.task.application.port.in;

import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.HookChannel;
import dev.opendashboard.task.HookTrigger;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface HookUseCases {

    void requireTaskCreator(UserId actor, UUID taskId);

    void requireHookOwner(UserId actor, UUID hookId);

    List<HookView> listHooks(UserId actor, UUID taskId);

    HookView createHook(UserId actor, UUID taskId, CreateHook command);

    HookView updateHook(UserId actor, UUID hookId, UpdateHook command);

    void deleteHook(UserId actor, UUID hookId);

    record CreateHook(HookTrigger trigger, UUID targetStatusId, List<UUID> recipientIds, HookChannel channel) {
    }

    record UpdateHook(HookTrigger trigger, FieldPatch<UUID> targetStatusId, List<UUID> recipientIds, Boolean active,
                      long version) {
    }

    record Recipient(UUID userId, String name, String avatarUrl, boolean isMember) {
    }

    record HookView(UUID id, UUID taskId, HookTrigger trigger, UUID targetStatusId, HookChannel channel, boolean active,
                    List<Recipient> recipients, long version, Instant createdAt) {
    }
}
