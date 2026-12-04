package dev.opendashboard.task.adapter.in.web;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import dev.opendashboard.shared.FieldPatch;
import dev.opendashboard.task.HookChannel;
import dev.opendashboard.task.HookTrigger;
import dev.opendashboard.task.application.port.in.HookUseCases.CreateHook;
import dev.opendashboard.task.application.port.in.HookUseCases.HookView;
import dev.opendashboard.task.application.port.in.HookUseCases.Recipient;
import dev.opendashboard.task.application.port.in.HookUseCases.UpdateHook;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.hibernate.validator.constraints.UniqueElements;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

final class HookDtos {

    private HookDtos() {
    }

    @Schema(name = "HookInput")
    record HookInput(@NotNull HookTrigger trigger,
                     @Schema(nullable = true, description = "Required for STATUS_CHANGED_TO. Ignored for ANY_CHANGE.")
                     UUID targetStatusId,
                     @NotNull @Size(min = 1, max = 50) @UniqueElements @ArraySchema(uniqueItems = true)
                     List<@NotNull UUID> recipientIds,
                     @Schema(defaultValue = "EMAIL") HookChannel channel) {

        CreateHook toCommand() {
            return new CreateHook(trigger, targetStatusId, recipientIds, channel);
        }
    }

    @Schema(name = "HookPatchRequest")
    static final class HookPatchRequest {

        @JsonSetter(nulls = Nulls.FAIL)
        public HookTrigger trigger;

        @JsonSetter(nulls = Nulls.FAIL)
        @Size(min = 1, max = 50) @UniqueElements @ArraySchema(uniqueItems = true)
        public List<@NotNull UUID> recipientIds;

        @JsonSetter(nulls = Nulls.FAIL)
        public Boolean active;

        @NotNull @PositiveOrZero
        public Long version;

        private FieldPatch<UUID> targetStatusId = FieldPatch.absent();

        @Schema(nullable = true)
        public UUID getTargetStatusId() {
            return targetStatusId.value();
        }

        public void setTargetStatusId(UUID value) {
            targetStatusId = FieldPatch.of(value);
        }

        UpdateHook toCommand() {
            return new UpdateHook(trigger, targetStatusId, recipientIds, active, version);
        }
    }

    @Schema(name = "HookRecipient", requiredProperties = {"userId", "name", "avatarUrl", "isMember"})
    record HookRecipientResponse(UUID userId, String name, @Schema(nullable = true) String avatarUrl, boolean isMember) {

        static HookRecipientResponse from(Recipient recipient) {
            return new HookRecipientResponse(recipient.userId(), recipient.name(), recipient.avatarUrl(),
                    recipient.isMember());
        }
    }

    @Schema(name = "Hook", requiredProperties = {"id", "taskId", "trigger", "targetStatusId", "channel", "active",
            "recipients", "version", "createdAt"})
    record HookResponse(UUID id, UUID taskId, HookTrigger trigger, @Schema(nullable = true) UUID targetStatusId,
                        HookChannel channel, boolean active, List<HookRecipientResponse> recipients, long version,
                        Instant createdAt) {

        static HookResponse from(HookView hook) {
            return new HookResponse(hook.id(), hook.taskId(), hook.trigger(), hook.targetStatusId(), hook.channel(),
                    hook.active(), hook.recipients().stream().map(HookRecipientResponse::from).toList(),
                    hook.version(), hook.createdAt());
        }
    }
}
