export const V2_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS local_notifications (
  id TEXT PRIMARY KEY NOT NULL,
  loan_id TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  group_key TEXT NOT NULL,
  expo_notification_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  scheduled_for TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_local_notifications_active
  ON local_notifications(loan_id, notification_type)
  WHERE status = 'scheduled';

CREATE INDEX IF NOT EXISTS idx_local_notifications_loan_status
  ON local_notifications(loan_id, status);

CREATE INDEX IF NOT EXISTS idx_local_notifications_scheduled_for
  ON local_notifications(scheduled_for);
`;
