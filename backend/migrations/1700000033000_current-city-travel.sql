-- Add current_city tracking to users
-- Default 'undercity' = home base
-- Updated by travel system on fly/return

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'current_city'
  ) THEN
    ALTER TABLE users
      ADD COLUMN current_city     VARCHAR(50)  NOT NULL DEFAULT 'undercity',
      ADD COLUMN arrived_at       TIMESTAMPTZ  NULL,
      ADD COLUMN return_flight_at TIMESTAMPTZ  NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_current_city
  ON users(current_city)
  WHERE current_city != 'undercity';
