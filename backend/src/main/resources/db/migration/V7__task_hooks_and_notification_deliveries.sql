CREATE TABLE task_hooks (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL,
    board_id UUID NOT NULL,
    trigger VARCHAR(24) NOT NULL CHECK (trigger IN ('STATUS_CHANGED_TO', 'ANY_CHANGE')),
    target_status_id UUID,
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('EMAIL')),
    active BOOLEAN NOT NULL,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    FOREIGN KEY (board_id, task_id) REFERENCES tasks (board_id, id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, target_status_id) REFERENCES board_statuses (board_id, id) ON DELETE CASCADE,
    CHECK ((trigger = 'STATUS_CHANGED_TO') = (target_status_id IS NOT NULL))
);

CREATE INDEX task_hooks_task_created_idx ON task_hooks (task_id, created_at, id);
CREATE INDEX task_hooks_target_status_idx ON task_hooks (board_id, target_status_id) WHERE target_status_id IS NOT NULL;

CREATE TABLE task_hook_recipients (
    hook_id UUID NOT NULL REFERENCES task_hooks (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users (id),
    PRIMARY KEY (hook_id, user_id)
);

CREATE TABLE notification_deliveries (
    id UUID PRIMARY KEY,
    event_id UUID NOT NULL,
    recipient_id UUID NOT NULL,
    team_id UUID NOT NULL,
    payload JSONB NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING', 'SENT', 'SKIPPED', 'FAILED')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL,
    UNIQUE (event_id, recipient_id)
);

CREATE INDEX notification_deliveries_due_idx ON notification_deliveries (next_attempt_at, id)
    WHERE status = 'PENDING';
