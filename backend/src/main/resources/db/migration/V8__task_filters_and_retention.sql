CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX tasks_board_assignee_idx ON tasks (board_id, assignee_id);
CREATE INDEX tasks_board_priority_idx ON tasks (board_id, priority);
CREATE INDEX tasks_board_due_date_idx ON tasks (board_id, due_date);
CREATE INDEX tasks_title_trgm_idx ON tasks USING GIN (lower(title) gin_trgm_ops);
CREATE INDEX tasks_description_trgm_idx ON tasks USING GIN (lower(coalesce(description, '')) gin_trgm_ops);

-- Terminal rows store their completion time in next_attempt_at.
CREATE INDEX notification_deliveries_retention_idx ON notification_deliveries (next_attempt_at)
    WHERE status IN ('SENT', 'SKIPPED', 'FAILED');

CREATE INDEX event_publication_completion_idx ON event_publication (completion_date)
    WHERE completion_date IS NOT NULL;

ALTER TABLE invitations ADD COLUMN revoked_at TIMESTAMP WITH TIME ZONE;

-- Revocations made before V8 have no timestamp. Give them a full retention window from the migration.
UPDATE invitations SET revoked_at = CURRENT_TIMESTAMP WHERE status = 'REVOKED';

ALTER TABLE invitations ADD CONSTRAINT invitations_revoked_at_ck
    CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL));

CREATE INDEX invitations_pending_expiration_idx ON invitations (expires_at) WHERE status = 'PENDING';
CREATE INDEX invitations_revoked_at_idx ON invitations (revoked_at) WHERE status = 'REVOKED';
