ALTER TABLE board_statuses ADD COLUMN counts_as_delivery BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX task_history_status_timeline_idx ON task_history (task_id, at, id) WHERE field = 'status';
