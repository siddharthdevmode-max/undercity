-- =============================================================
-- MARRIAGE SYSTEM V2
-- Proposal improvements + engagement status + witness system
-- =============================================================

-- Proposal rejection cooldown tracking
CREATE TABLE IF NOT EXISTS proposal_rejection_cooldowns (
  id             BIGSERIAL   PRIMARY KEY,
  proposer_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rejected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  can_propose_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '1 day'),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_proposal_cooldowns_proposer
  ON proposal_rejection_cooldowns(proposer_id, can_propose_at DESC);

-- Add engaged_to column to users (set when proposal accepted)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'engaged_to'
  ) THEN
    ALTER TABLE users ADD COLUMN engaged_to INTEGER NULL REFERENCES users(id);
  END IF;
END $$;

-- Wedding witnesses table
CREATE TABLE IF NOT EXISTS wedding_witnesses (
  id           BIGSERIAL   PRIMARY KEY,
  marriage_id  BIGINT      NOT NULL REFERENCES marriages(id) ON DELETE CASCADE,
  witness_id   INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  side         VARCHAR(10) NOT NULL CHECK (side IN ('player1', 'player2')),
  invited_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at  TIMESTAMPTZ NULL,
  attended     BOOLEAN     NOT NULL DEFAULT FALSE,
  status       VARCHAR(20) NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending','accepted','declined','attended')),
  donation     BIGINT      NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(marriage_id, witness_id)
);

CREATE INDEX IF NOT EXISTS idx_witnesses_marriage
  ON wedding_witnesses(marriage_id);
CREATE INDEX IF NOT EXISTS idx_witnesses_user
  ON wedding_witnesses(witness_id);

-- Marriage album
CREATE TABLE IF NOT EXISTS marriage_albums (
  id                   BIGSERIAL   PRIMARY KEY,
  marriage_id          BIGINT      NOT NULL UNIQUE REFERENCES marriages(id) ON DELETE CASCADE,
  chat_log             JSONB       NOT NULL DEFAULT '[]',
  trivia_qa            JSONB       NOT NULL DEFAULT '[]',
  coin_results         JSONB       NOT NULL DEFAULT '[]',
  witness_list         JSONB       NOT NULL DEFAULT '[]',
  total_donated        BIGINT      NOT NULL DEFAULT 0,
  reception_started_at TIMESTAMPTZ NULL,
  reception_ended_at   TIMESTAMPTZ NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Gang Sunday Mass tracking
CREATE TABLE IF NOT EXISTS gang_sunday_mass (
  id           BIGSERIAL   PRIMARY KEY,
  gang_id      INTEGER     NOT NULL REFERENCES gangs(id) ON DELETE CASCADE,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sunday_date  DATE        NOT NULL DEFAULT CURRENT_DATE,
  forgiven     BOOLEAN     NOT NULL DEFAULT FALSE,
  forgiven_by  INTEGER     NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(gang_id, user_id, sunday_date)
);

-- ✅ Simple index — no CURRENT_DATE in WHERE clause (not IMMUTABLE)
CREATE INDEX IF NOT EXISTS idx_sunday_mass_gang_date
  ON gang_sunday_mass(gang_id, sunday_date);

-- Gang Sunday Mass weekly buff tracking
CREATE TABLE IF NOT EXISTS gang_weekly_buffs (
  id           BIGSERIAL   PRIMARY KEY,
  gang_id      INTEGER     NOT NULL REFERENCES gangs(id) ON DELETE CASCADE,
  buff_type    VARCHAR(50) NOT NULL,
  buff_value   NUMERIC     NOT NULL,
  week_start   DATE        NOT NULL,
  week_end     DATE        NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(gang_id, buff_type, week_start)
);

-- ✅ FIXED: Removed WHERE week_end >= CURRENT_DATE
-- CURRENT_DATE is STABLE not IMMUTABLE — cannot be used in partial index predicate
-- Filter active buffs in application code instead
CREATE INDEX IF NOT EXISTS idx_gang_buffs_week_end
  ON gang_weekly_buffs(gang_id, week_end);

CREATE INDEX IF NOT EXISTS idx_gang_buffs_week_start
  ON gang_weekly_buffs(gang_id, week_start);

-- Add ring witness limits to ring_types
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'ring_types' AND column_name = 'max_witnesses_per_side'
  ) THEN
    ALTER TABLE ring_types
      ADD COLUMN max_witnesses_per_side INTEGER NOT NULL DEFAULT 5,
      ADD COLUMN reception_minutes      INTEGER NOT NULL DEFAULT 2;
  END IF;
END $$;

-- Update ring tiers with witness limits and reception times
UPDATE ring_types SET max_witnesses_per_side = 5,    reception_minutes = 2  WHERE slug = 'plastic';
UPDATE ring_types SET max_witnesses_per_side = 10,   reception_minutes = 5  WHERE slug = 'silver';
UPDATE ring_types SET max_witnesses_per_side = 20,   reception_minutes = 8  WHERE slug = 'gold';
UPDATE ring_types SET max_witnesses_per_side = 50,   reception_minutes = 12 WHERE slug = 'diamond';
UPDATE ring_types SET max_witnesses_per_side = 100,  reception_minutes = 17 WHERE slug = 'platinum';
UPDATE ring_types SET max_witnesses_per_side = 9999, reception_minutes = 20 WHERE slug = 'ruby';

-- Solo blessing tracking for widowed
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'solo_blessing_active'
  ) THEN
    ALTER TABLE users
      ADD COLUMN solo_blessing_active     BOOLEAN     NOT NULL DEFAULT FALSE,
      ADD COLUMN solo_blessing_expires_at TIMESTAMPTZ NULL;
  END IF;
END $$;

-- Settlement (mutual divorce) tracking
CREATE TABLE IF NOT EXISTS marriage_settlements (
  id                BIGSERIAL   PRIMARY KEY,
  marriage_id       BIGINT      NOT NULL REFERENCES marriages(id) ON DELETE CASCADE,
  player1_agreed    BOOLEAN     NOT NULL DEFAULT FALSE,
  player2_agreed    BOOLEAN     NOT NULL DEFAULT FALSE,
  player1_agreed_at TIMESTAMPTZ NULL,
  player2_agreed_at TIMESTAMPTZ NULL,
  completed_at      TIMESTAMPTZ NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_settlements_marriage
  ON marriage_settlements(marriage_id);
