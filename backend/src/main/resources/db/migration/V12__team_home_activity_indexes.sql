CREATE INDEX task_history_home_activity_idx ON task_history (task_id, at DESC, id DESC)
    WHERE field IN ('created', 'status', 'assignee', 'dueDate', 'attachment');

CREATE INDEX comments_task_last_activity_idx ON comments (task_id, (coalesce(edited_at, created_at)) DESC);
