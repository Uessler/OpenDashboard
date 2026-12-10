WITH
    selected_boards AS (
        SELECT id, name, created_at
        FROM boards
        WHERE team_id = :team
    ),
    statuses AS (
        %1$s
    ),
    selected_tasks AS (
        SELECT t.id, t.number, t.board_id, t.status_id, t.created_at, t.assignee_id, t.due_date, t.priority,
               s.done, s.not_started
        FROM tasks t
        JOIN statuses s ON s.board_id = t.board_id AND s.id = t.status_id
    ),
    finish_statuses AS (
        SELECT DISTINCT ON (board_id) board_id, id
        FROM statuses
        WHERE done
        ORDER BY board_id, counts_as_delivery DESC, position
    ),
    my_open AS (
        SELECT t.*, CASE t.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END AS priority_order
        FROM selected_tasks t
        WHERE t.assignee_id = :actor AND NOT t.done
    ),
    my_top AS (
        SELECT *
        FROM my_open
        ORDER BY due_date NULLS LAST, not_started, priority_order, number, board_id
        LIMIT 100
    ),
    board_totals AS (
        SELECT t.board_id,
               count(*) FILTER (WHERE NOT t.done AND t.not_started) AS not_started,
               count(*) FILTER (WHERE NOT t.done AND NOT t.not_started) AS in_progress,
               count(*) FILTER (WHERE t.done) AS finished,
               max(%2$s) AS last_at
        FROM selected_tasks t
        GROUP BY t.board_id
    ),
    -- Each source can contribute at most 30 events per task to the team-wide top 30.
    -- Only candidate keys are read here. The history payload and display metadata are joined after the global limit.
    recent_activity AS MATERIALIZED (
        SELECT candidates.*
        FROM (
            SELECT h.id, t.id AS task_id, h.at, 'HISTORY' AS kind
            FROM selected_tasks t
            CROSS JOIN LATERAL (
                SELECT id, at
                FROM task_history
                WHERE task_id = t.id AND field IN ('created', 'status', 'assignee', 'dueDate', 'attachment')
                ORDER BY at DESC, id DESC
                LIMIT 30
            ) h
            UNION ALL
            SELECT c.id, t.id, c.created_at, 'COMMENT'
            FROM selected_tasks t
            CROSS JOIN LATERAL (
                SELECT id, created_at
                FROM comments
                WHERE task_id = t.id
                ORDER BY created_at DESC, id DESC
                LIMIT 30
            ) c
        ) candidates
        ORDER BY at DESC, id DESC, kind
        LIMIT 30
    )
SELECT jsonb_build_object(
    'myTasks', jsonb_build_object(
        'count', (SELECT count(*) FROM my_open),
        'tasks', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'taskId', mine.id, 'taskNumber', mine.number, 'taskTitle', task.title, 'parentNumber', parent.number,
                'boardId', mine.board_id, 'boardName', board.name, 'statusId', mine.status_id, 'statusName', status.name,
                'started', NOT mine.not_started, 'priority', mine.priority, 'dueDate', mine.due_date, 'finishStatusId', finish.id
            ) ORDER BY mine.due_date NULLS LAST, mine.not_started, mine.priority_order, mine.number, mine.board_id)
            FROM my_top mine
            JOIN tasks task ON task.id = mine.id
            JOIN selected_boards board ON board.id = mine.board_id
            JOIN statuses status ON status.id = mine.status_id AND status.board_id = mine.board_id
            LEFT JOIN tasks parent ON parent.id = task.parent_id AND parent.board_id = mine.board_id
            LEFT JOIN finish_statuses finish ON finish.board_id = mine.board_id
        ), '[]')
    ),
    'boards', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'boardId', board.id, 'name', board.name, 'notStarted', coalesce(totals.not_started, 0),
            'inProgress', coalesce(totals.in_progress, 0), 'finished', coalesce(totals.finished, 0),
            'lastActivityAt', greatest(board.created_at, totals.last_at)
        ) ORDER BY greatest(board.created_at, totals.last_at) DESC, board.id)
        FROM selected_boards board
        LEFT JOIN board_totals totals ON totals.board_id = board.id
    ), '[]'),
    'activity', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'id', event.id, 'kind', event.kind, 'actorId', coalesce(history.actor_id, comment.author_id), 'at', event.at,
            'taskId', task.id, 'taskNumber', task.number, 'taskTitle', task.title, 'boardId', board.id, 'boardName', board.name,
            'field', history.field, 'oldValue', history.old_value, 'newValue', history.new_value
        ) ORDER BY event.at DESC, event.id DESC, event.kind)
        FROM recent_activity event
        JOIN tasks task ON task.id = event.task_id
        JOIN selected_boards board ON board.id = task.board_id
        LEFT JOIN task_history history ON event.kind = 'HISTORY' AND history.id = event.id
        LEFT JOIN comments comment ON event.kind = 'COMMENT' AND comment.id = event.id
    ), '[]')
) AS home
