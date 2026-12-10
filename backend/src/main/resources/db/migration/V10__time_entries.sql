CREATE TABLE time_entries (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users (id),
    minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
    worked_on DATE NOT NULL CHECK (worked_on >= DATE '2000-01-01'),
    note VARCHAR(500),
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX time_entries_task_worked_idx ON time_entries (task_id, worked_on DESC, created_at DESC, id DESC);
CREATE INDEX time_entries_user_worked_idx ON time_entries (user_id, worked_on);
