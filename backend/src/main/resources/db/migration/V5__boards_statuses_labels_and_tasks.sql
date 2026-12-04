CREATE TABLE boards (
    id UUID PRIMARY KEY,
    team_id UUID NOT NULL REFERENCES teams (id),
    name VARCHAR(200) NOT NULL,
    description TEXT,
    last_task_number BIGINT NOT NULL DEFAULT 0 CHECK (last_task_number >= 0),
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX boards_team_idx ON boards (team_id);

CREATE TABLE board_statuses (
    id UUID PRIMARY KEY,
    board_id UUID NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    category VARCHAR(16) NOT NULL CHECK (category IN ('TODO', 'IN_PROGRESS', 'DONE')),
    position VARCHAR(32) COLLATE "C" NOT NULL CHECK (position ~ '^[0-9A-Za-z]*[1-9A-Za-z]$'),
    version BIGINT NOT NULL DEFAULT 0,
    UNIQUE (board_id, id),
    UNIQUE (board_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE board_labels (
    id UUID PRIMARY KEY,
    board_id UUID NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    color VARCHAR(16) NOT NULL CHECK (color IN ('gray', 'red', 'orange', 'yellow', 'green', 'teal',
        'blue', 'indigo', 'purple', 'pink')),
    version BIGINT NOT NULL DEFAULT 0,
    UNIQUE (board_id, id)
);

CREATE UNIQUE INDEX board_labels_name_idx ON board_labels (board_id, lower(name));

CREATE TABLE tasks (
    id UUID PRIMARY KEY,
    board_id UUID NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    number BIGINT NOT NULL CHECK (number > 0),
    status_id UUID NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    priority VARCHAR(16) NOT NULL CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    assignee_id UUID REFERENCES users (id),
    creator_id UUID NOT NULL REFERENCES users (id),
    due_date DATE,
    position VARCHAR(32) COLLATE "C" NOT NULL CHECK (position ~ '^[0-9A-Za-z]*[1-9A-Za-z]$'),
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    FOREIGN KEY (board_id, status_id) REFERENCES board_statuses (board_id, id) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE (board_id, id),
    UNIQUE (board_id, number),
    UNIQUE (status_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE task_labels (
    board_id UUID NOT NULL,
    task_id UUID NOT NULL,
    label_id UUID NOT NULL,
    PRIMARY KEY (task_id, label_id),
    FOREIGN KEY (board_id, task_id) REFERENCES tasks (board_id, id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, label_id) REFERENCES board_labels (board_id, id) ON DELETE CASCADE
);

CREATE INDEX task_labels_label_idx ON task_labels (label_id);
