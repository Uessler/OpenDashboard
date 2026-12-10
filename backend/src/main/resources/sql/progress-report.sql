WITH
    -- Java validates the region first. PostgreSQL may have a different timezone database.
    known_zone AS (
        SELECT name FROM pg_timezone_names WHERE name = :zone
    ),
    parameters AS (
        SELECT CAST(:now AS timestamptz) AS as_of, name AS zone,
               CAST(:from AS date) AS first_day, CAST(:to AS date) AS last_day,
               CAST(:periodStart AS timestamptz) AS period_start, CAST(:periodEnd AS timestamptz) AS period_end,
               (CAST(:now AS timestamptz) AT TIME ZONE name)::date AS today,
               CAST(:staleSince AS timestamptz) AS stale_since
        FROM known_zone
    ),
    statuses AS (
        SELECT id, board_id, name, position, counts_as_delivery, category = 'DONE' AS done,
               category = 'TODO' OR row_number() OVER (PARTITION BY board_id ORDER BY position) = 1 AS not_started
        FROM board_statuses
        WHERE board_id = ANY(:boards)
    ),
    selected_tasks AS (
        SELECT task.id, task.number, task.title, task.parent_id, task.board_id, task.status_id, task.created_at,
               task.due_date, task.assignee_id, status.name AS status_name,
               status.done, status.not_started, status.counts_as_delivery
        FROM tasks task
        JOIN statuses status ON status.board_id = task.board_id AND status.id = task.status_id
        CROSS JOIN parameters p
        WHERE task.created_at <= p.as_of
          AND (CAST(:assignee AS uuid) IS NULL OR task.assignee_id = :assignee)
    ),
    -- Classify current attention once, using indexed per-task lookups for the most recent activity.
    open_tasks AS (
        SELECT t.*, activity.last_at,
               NOT t.not_started AND activity.last_at <= p.stale_since AS stale,
               t.due_date < p.today AS overdue,
               t.assignee_id IS NULL AS unassigned
        FROM selected_tasks t
        CROSS JOIN parameters p
        CROSS JOIN LATERAL (
            SELECT greatest(t.created_at,
                (SELECT h.at FROM task_history h WHERE h.task_id = t.id ORDER BY h.at DESC LIMIT 1),
                (SELECT max(coalesce(c.edited_at, c.created_at)) FROM comments c WHERE c.task_id = t.id)
            ) AS last_at
        ) activity
        WHERE NOT t.done
    ),
    attention_counts AS (
        SELECT count(*) FILTER (WHERE stale OR overdue OR unassigned) AS task_count,
               count(*) FILTER (WHERE stale) AS stale,
               count(*) FILTER (WHERE overdue) AS overdue,
               count(*) FILTER (WHERE unassigned) AS unassigned
        FROM open_tasks
    ),
    attention_items AS (
        SELECT t.*, parent.number AS parent_number
        FROM open_tasks t
        LEFT JOIN tasks parent ON parent.board_id = t.board_id AND parent.id = t.parent_id
        WHERE t.stale OR t.overdue OR t.unassigned
    ),
    attention_top AS (
        (SELECT item.*, 'stale' AS bucket, last_at AS sort_at FROM attention_items item
         WHERE stale ORDER BY last_at, id LIMIT 100)
        UNION ALL
        (SELECT item.*, 'overdue', due_date::timestamp AT TIME ZONE 'UTC' FROM attention_items item
         WHERE overdue ORDER BY due_date, id LIMIT 100)
        UNION ALL
        (SELECT item.*, 'unassigned', created_at FROM attention_items item
         WHERE unassigned ORDER BY created_at, id LIMIT 100)
    ),
    attention_lists AS (
        SELECT bucket, jsonb_agg(jsonb_build_object(
            'taskId', id, 'taskNumber', number, 'taskTitle', title, 'parentNumber', parent_number,
            'boardId', board_id, 'statusName', status_name, 'assigneeId', assignee_id,
            'dueDate', due_date, 'lastActivityAt', last_at
        ) ORDER BY sort_at, id) AS tasks
        FROM attention_top
        GROUP BY bucket
    ),
    -- Start with the old status of the first change. Preserve event order even if a change
    -- predates creation, so clamping legacy timestamps to creation cannot invert the timeline.
    changes AS (
        SELECT h.task_id, h.id, h.at, h.old_value->>'id' AS old_status, h.new_value->>'id' AS new_status,
               row_number() OVER (PARTITION BY h.task_id ORDER BY h.at, h.id) AS seq
        FROM selected_tasks t
        JOIN task_history h ON h.task_id = t.id AND h.field = 'status'
        CROSS JOIN parameters p
        WHERE h.at <= p.as_of
    ),
    points AS (
        SELECT t.id AS task_id, t.board_id, coalesce(first.old_status::uuid, t.status_id) AS status_id,
               t.created_at AS at, 0::bigint AS seq
        FROM selected_tasks t
        LEFT JOIN changes first ON first.task_id = t.id AND first.seq = 1
        UNION ALL
        SELECT t.id, t.board_id, ch.new_status::uuid, greatest(t.created_at, ch.at), ch.seq
        FROM selected_tasks t
        JOIN changes ch ON ch.task_id = t.id
    ),
    timeline AS (
        SELECT point.*, coalesce(s.done, false) AS done, coalesce(s.not_started, false) AS not_started,
               lag(coalesce(s.done, false), 1, false) OVER task_order AS was_done,
               lead(point.at, 1, p.as_of) OVER task_order AS until
        FROM points point
        CROSS JOIN parameters p
        LEFT JOIN statuses s ON s.board_id = point.board_id AND s.id = point.status_id
        WINDOW task_order AS (PARTITION BY point.task_id ORDER BY point.seq)
    ),
    transitions AS (
        SELECT task_id, max(at) FILTER (WHERE done AND NOT was_done) AS last_completion,
               min(at) FILTER (WHERE NOT done AND NOT not_started) AS started,
               count(*) FILTER (
                   WHERE was_done AND NOT done AND (at AT TIME ZONE p.zone)::date BETWEEN p.first_day AND p.last_day
               ) AS reopened
        FROM timeline
        CROSS JOIN parameters p
        GROUP BY task_id
    ),
    outcomes AS (
        SELECT t.id, t.assignee_id, t.created_at, NOT t.done AS open, transition.reopened,
               CASE WHEN t.done AND t.counts_as_delivery THEN transition.last_completion END AS delivered_at,
               transition.started
        FROM selected_tasks t
        JOIN transitions transition ON transition.task_id = t.id
    ),
    period_outcomes AS (
        SELECT outcome.*,
               local_days.created_on BETWEEN p.first_day AND p.last_day AS created_in_period,
               local_days.delivered_on BETWEEN p.first_day AND p.last_day AS delivered_in_period,
               local_days.created_on, local_days.delivered_on
        FROM outcomes outcome
        CROSS JOIN parameters p
        CROSS JOIN LATERAL (
            SELECT (created_at AT TIME ZONE p.zone)::date AS created_on,
                   (delivered_at AT TIME ZONE p.zone)::date AS delivered_on
        ) local_days
    ),
    delivery_counts AS (
        SELECT count(*) FILTER (WHERE created_in_period) AS created,
               count(*) FILTER (WHERE delivered_in_period) AS delivered,
               coalesce(sum(reopened), 0) AS reopened,
               count(*) FILTER (WHERE open) AS open_now
        FROM period_outcomes
    ),
    weekly_events AS (
        SELECT date_trunc('week', created_on::timestamp)::date AS week, 1 AS created, 0 AS delivered
        FROM period_outcomes
        WHERE created_in_period
        UNION ALL
        SELECT date_trunc('week', delivered_on::timestamp)::date, 0, 1
        FROM period_outcomes
        WHERE delivered_in_period
    ),
    weekly_counts AS (
        SELECT week, sum(created) AS created, sum(delivered) AS delivered FROM weekly_events GROUP BY week
    ),
    weeks AS (
        SELECT week.day::date AS week,
               coalesce(counts.created, 0) AS created, coalesce(counts.delivered, 0) AS delivered
        FROM parameters p
        CROSS JOIN LATERAL generate_series(date_trunc('week', p.first_day::timestamp),
            date_trunc('week', p.last_day::timestamp), INTERVAL '1 week') AS week(day)
        LEFT JOIN weekly_counts counts ON counts.week = week.day::date
    ),
    cycle_durations AS (
        SELECT extract(epoch FROM (delivered_at - started)) / 3600 AS hours
        FROM period_outcomes
        WHERE delivered_in_period AND started <= delivered_at
    ),
    cycle_stats AS (
        SELECT count(*) AS measured_count,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::numeric, 1) AS median,
               round(percentile_cont(0.85) WITHIN GROUP (ORDER BY hours)::numeric, 1) AS p85
        FROM cycle_durations
    ),
    -- A qualifying visit includes all of the task's time in that status, across every visit.
    task_status_durations AS (
        SELECT t.task_id, t.board_id, t.status_id, sum(extract(epoch FROM (t.until - t.at))) / 3600 AS hours
        FROM timeline t
        JOIN statuses s ON s.board_id = t.board_id AND s.id = t.status_id
        CROSS JOIN parameters p
        WHERE NOT s.done AND p.period_start < p.period_end
        GROUP BY t.task_id, t.board_id, t.status_id
        HAVING bool_or(t.at < p.period_end AND (t.until > p.period_start OR t.at = p.period_start))
    ),
    status_stats AS (
        SELECT board_id, status_id, count(*) AS task_count,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::numeric, 1) AS median
        FROM task_status_durations
        GROUP BY board_id, status_id
    ),
    workload_stats AS (
        SELECT outcome.assignee_id AS user_id,
               count(*) FILTER (WHERE open.not_started) AS not_started,
               count(*) FILTER (WHERE open.id IS NOT NULL AND NOT open.not_started) AS in_progress,
               count(*) FILTER (WHERE open.overdue) AS overdue,
               count(*) FILTER (WHERE open.stale) AS stale,
               count(*) FILTER (WHERE outcome.delivered_in_period) AS delivered
        FROM period_outcomes outcome
        LEFT JOIN open_tasks open ON open.id = outcome.id
        WHERE outcome.assignee_id IS NOT NULL AND (outcome.open OR outcome.delivered_in_period)
          AND (CAST(:workloadUser AS uuid) IS NULL OR outcome.assignee_id = :workloadUser)
        GROUP BY outcome.assignee_id
    ),
    workload_members AS (
        SELECT member.user_id
        FROM unnest(CAST(:activeUsers AS uuid[])) AS member(user_id)
        WHERE CAST(:workloadUser AS uuid) IS NULL OR member.user_id = :workloadUser
    )
SELECT jsonb_build_object(
    'attention', jsonb_build_object(
        'taskCount', attention.task_count,
        'stale', jsonb_build_object('count', attention.stale,
            'tasks', coalesce((SELECT tasks FROM attention_lists WHERE bucket = 'stale'), '[]')),
        'overdue', jsonb_build_object('count', attention.overdue,
            'tasks', coalesce((SELECT tasks FROM attention_lists WHERE bucket = 'overdue'), '[]')),
        'unassigned', jsonb_build_object('count', attention.unassigned,
            'tasks', coalesce((SELECT tasks FROM attention_lists WHERE bucket = 'unassigned'), '[]'))
    ),
    'deliveries', jsonb_build_object(
        'created', delivery.created, 'delivered', delivery.delivered, 'reopened', delivery.reopened,
        'openNow', delivery.open_now,
        'weeks', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'weekStart', week, 'created', created, 'delivered', delivered) ORDER BY week) FROM weeks), '[]')
    ),
    'cycle', jsonb_build_object(
        'measuredCount', cycle.measured_count, 'medianHours', cycle.median, 'p85Hours', cycle.p85,
        'statuses', coalesce((
            SELECT jsonb_agg(jsonb_build_object('boardId', s.board_id, 'statusId', s.id, 'statusName', s.name,
                'medianHours', stats.median, 'taskCount', stats.task_count) ORDER BY s.board_id, s.position)
            FROM status_stats stats
            JOIN statuses s ON s.board_id = stats.board_id AND s.id = stats.status_id
        ), '[]')
    ),
    'workload', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'userId', coalesce(member.user_id, stats.user_id), 'active', member.user_id IS NOT NULL,
            'notStarted', coalesce(stats.not_started, 0), 'inProgress', coalesce(stats.in_progress, 0),
            'overdue', coalesce(stats.overdue, 0), 'stale', coalesce(stats.stale, 0), 'delivered', coalesce(stats.delivered, 0)
        ))
        FROM workload_stats stats
        FULL JOIN workload_members member ON member.user_id = stats.user_id
    ), '[]')
) AS report
FROM attention_counts attention
CROSS JOIN delivery_counts delivery
CROSS JOIN cycle_stats cycle
CROSS JOIN known_zone
