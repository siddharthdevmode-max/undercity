-- ============================================================
-- ADD referral_code TO users TABLE
-- ============================================================

-- Enable pgcrypto for gen_random_bytes
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'referral_code'
  ) THEN
    ALTER TABLE users
      ADD COLUMN referral_code VARCHAR(20) NULL;
  END IF;
END $$;

-- Index for fast referral code lookup
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
  ON users(referral_code)
  WHERE referral_code IS NOT NULL;

-- Backfill existing users with generated codes using MD5 (no extension needed)
UPDATE users
SET referral_code = UPPER(SUBSTRING(MD5(id::text || firebase_uid), 1, 8))
WHERE referral_code IS NULL;
