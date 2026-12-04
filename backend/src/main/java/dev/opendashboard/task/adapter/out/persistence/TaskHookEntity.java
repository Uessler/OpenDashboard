package dev.opendashboard.task.adapter.out.persistence;

import dev.opendashboard.task.HookChannel;
import dev.opendashboard.task.HookTrigger;
import dev.opendashboard.task.domain.Hook;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "task_hooks")
class TaskHookEntity {

    @Id
    private UUID id;
    private UUID taskId;
    private UUID boardId;
    @Enumerated(EnumType.STRING)
    private HookTrigger trigger;
    private UUID targetStatusId;
    @Enumerated(EnumType.STRING)
    private HookChannel channel;
    private boolean active;
    @Version
    private long version;
    private Instant createdAt;
    private Instant updatedAt;

    protected TaskHookEntity() {
    }

    TaskHookEntity(Hook hook) {
        id = hook.id();
        taskId = hook.taskId();
        boardId = hook.boardId();
        channel = hook.channel();
        createdAt = hook.createdAt();
        apply(hook);
        updatedAt = createdAt;
    }

    void update(Hook hook) {
        apply(hook);
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        updatedAt = now.isAfter(updatedAt) ? now : updatedAt.plus(1, ChronoUnit.MICROS);
    }

    private void apply(Hook hook) {
        trigger = hook.trigger();
        targetStatusId = hook.targetStatusId();
        active = hook.active();
    }

    UUID id() {
        return id;
    }

    Hook toDomain(List<UUID> recipients) {
        return new Hook(id, taskId, boardId, trigger, targetStatusId, channel, active, recipients, version, createdAt);
    }
}
