-- ============================================================
-- CASINO TOKENS
-- 100 daily tokens for P vs Computer games
-- P vs P games are free
-- ============================================================

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'casino_tokens'
  ) THEN
    ALTER TABLE users
      ADD COLUMN casino_tokens     INTEGER NOT NULL DEFAULT 100,
      ADD COLUMN casino_tokens_last_reset DATE NULL;
  END IF;
END $$;
