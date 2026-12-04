ALTER TABLE tasks
    ADD COLUMN parent_id UUID,
    ADD CONSTRAINT tasks_parent_in_board_fk FOREIGN KEY (board_id, parent_id)
        REFERENCES tasks (board_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT tasks_not_own_parent CHECK (parent_id <> id);

CREATE INDEX tasks_parent_number_idx ON tasks (parent_id, number) WHERE parent_id IS NOT NULL;

CREATE TABLE comments (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users (id),
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    edited_at TIMESTAMP WITH TIME ZONE,
    version BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX comments_task_created_idx ON comments (task_id, created_at, id);

CREATE TABLE attachments (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    uploader_id UUID NOT NULL REFERENCES users (id),
    file_name VARCHAR(255) NOT NULL,
    size BIGINT NOT NULL CHECK (size BETWEEN 1 AND 26214400),
    content_type VARCHAR(255) NOT NULL,
    storage_key VARCHAR(255) NOT NULL UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX attachments_task_created_idx ON attachments (task_id, created_at DESC, id DESC);

CREATE TABLE task_history (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    actor_id UUID NOT NULL REFERENCES users (id),
    field VARCHAR(32) NOT NULL,
    old_value JSONB,
    new_value JSONB,
    at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX task_history_task_at_idx ON task_history (task_id, at DESC, id DESC);
