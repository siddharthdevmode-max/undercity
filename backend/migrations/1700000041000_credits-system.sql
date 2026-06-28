-- ============================================================
-- CREDITS SYSTEM
-- Rename points → credits
-- Add relationship slot expansion columns
-- ============================================================

-- Rename points column to credits
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'points'
  ) THEN
    ALTER TABLE users RENAME COLUMN points TO credits;
  END IF;
END $$;

-- Add max_enemies and max_targets (max_friends already exists)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'max_enemies'
  ) THEN
    ALTER TABLE users
      ADD COLUMN max_enemies INTEGER NOT NULL DEFAULT 10,
      ADD COLUMN max_targets INTEGER NOT NULL DEFAULT 10;
  END IF;
END $$;

-- Update missions rewards JSON safely
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'missions' AND column_name = 'rewards'
  ) THEN
    UPDATE missions
    SET rewards = REPLACE(rewards::text, '"points":', '"credits":')::jsonb
    WHERE rewards::text LIKE '%"points":%';
  END IF;
END $$;

-- Rename crimes.reward_points → reward_credits
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crimes' AND column_name = 'reward_points'
  ) THEN
    ALTER TABLE crimes RENAME COLUMN reward_points TO reward_credits;
  END IF;
END $$;

-- Rename crime_specials.reward_points → reward_credits
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crime_specials' AND column_name = 'reward_points'
  ) THEN
    ALTER TABLE crime_specials RENAME COLUMN reward_points TO reward_credits;
  END IF;
END $$;

-- Credit spending log
CREATE TABLE IF NOT EXISTS credit_transactions (
  id             BIGSERIAL    PRIMARY KEY,
  user_id        INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type           VARCHAR(50)  NOT NULL CHECK (type IN (
                   'earned_crime',
                   'earned_gang_war',
                   'earned_gang_crime',
                   'earned_purchase',
                   'earned_mission',
                   'spent_energy_refill',
                   'spent_nerve_refill',
                   'spent_casino_refill',
                   'spent_expand_friends',
                   'spent_expand_enemies',
                   'spent_expand_targets',
                   'spent_other',
                   'admin_adjust'
                 )),
  amount         INTEGER      NOT NULL,
  balance_before INTEGER      NOT NULL,
  balance_after  INTEGER      NOT NULL,
  description    TEXT         NULL,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_tx_user
  ON credit_transactions(user_id, created_at DESC);

-- Credit costs config
CREATE TABLE IF NOT EXISTS credit_costs (
  id          SERIAL       PRIMARY KEY,
  action      VARCHAR(50)  NOT NULL UNIQUE,
  cost        INTEGER      NOT NULL CHECK (cost > 0),
  description TEXT         NOT NULL,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO credit_costs (action, cost, description) VALUES
  ('energy_refill',   1, 'Refill energy to maximum'),
  ('nerve_refill',    1, 'Refill nerve to maximum'),
  ('casino_refill',   1, 'Refill casino daily limit'),
  ('expand_friends',  5, 'Expand friend slots by +10'),
  ('expand_enemies',  5, 'Expand enemy slots by +10'),
  ('expand_targets',  5, 'Expand target slots by +10')
ON CONFLICT (action) DO UPDATE SET
  cost = EXCLUDED.cost,
  description = EXCLUDED.description;
