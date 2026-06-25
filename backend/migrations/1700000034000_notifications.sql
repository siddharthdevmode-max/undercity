-- =============================================================
-- NOTIFICATION SYSTEM
-- Persistent inbox + real-time socket delivery
-- =============================================================

CREATE TABLE IF NOT EXISTS notifications (
  id          BIGSERIAL    PRIMARY KEY,
  user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- Type for frontend icon/color
  type        VARCHAR(30)  NOT NULL CHECK (type IN (
                'proposal_received',
                'proposal_accepted',
                'proposal_rejected',
                'proposal_delayed',
                'ceremony_completed',
                'blessing_renewed',
                'blessing_expiring',
                'blessing_expired',
                'vault_matured',
                'overseas_matured',
                'charity_triggered',
                'attacked',
                'divorced',
                'tithe_failed',
                'tithe_deducted',
                'system'
              )),

  title       VARCHAR(100) NOT NULL,
  message     TEXT         NOT NULL,

  -- Optional link (e.g. /church, /bank, /attack)
  link        VARCHAR(100) NULL,

  -- Extra data (JSON)
  metadata    JSONB        NULL DEFAULT '{}',

  -- Read state
  read_at     TIMESTAMPTZ  NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications(user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_all
  ON notifications(user_id, created_at DESC);

-- Auto-cleanup: keep only last 100 per user
-- Enforced by trigger
CREATE OR REPLACE FUNCTION cleanup_old_notifications()
RETURNS TRIGGER AS $$
BEGIN
  DELETE FROM notifications
  WHERE user_id = NEW.user_id
    AND id NOT IN (
      SELECT id FROM notifications
      WHERE user_id = NEW.user_id
      ORDER BY created_at DESC
      LIMIT 100
    );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_cleanup_notifications ON notifications;
CREATE TRIGGER trg_cleanup_notifications
  AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION cleanup_old_notifications();
