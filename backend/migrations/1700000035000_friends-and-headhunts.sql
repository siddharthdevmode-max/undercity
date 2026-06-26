-- =============================================================
-- FRIEND SYSTEM + HEADHUNT SYSTEM
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- FRIENDS (simple mutual list)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS friends (
  id           BIGSERIAL   PRIMARY KEY,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT no_self_friend CHECK (user_id != friend_id),
  UNIQUE(user_id, friend_id)
);

CREATE INDEX IF NOT EXISTS idx_friends_user
  ON friends(user_id);
CREATE INDEX IF NOT EXISTS idx_friends_friend
  ON friends(friend_id);

-- Friend slot limit per user (default 10, expandable with tokens)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'max_friends'
  ) THEN
    ALTER TABLE users ADD COLUMN max_friends INTEGER NOT NULL DEFAULT 10;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- HEADHUNTS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS headhunts (
  id             BIGSERIAL    PRIMARY KEY,
  placer_id      INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id      INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- Amount the target is worth
  amount         BIGINT       NOT NULL CHECK (amount >= 1),

  -- Total cost paid by placer (amount + anon fee)
  total_cost     BIGINT       NOT NULL CHECK (total_cost >= 1),

  -- Colour/type
  colour         VARCHAR(10)  NOT NULL CHECK (colour IN ('red','green','blue','black')),

  -- Anonymous (green/blue pay 25% extra)
  is_anonymous   BOOLEAN      NOT NULL DEFAULT FALSE,

  -- Reveal tracking
  revealed       BOOLEAN      NOT NULL DEFAULT FALSE,
  revealed_at    TIMESTAMPTZ  NULL,

  -- NPC headhunt metadata
  is_npc         BOOLEAN      NOT NULL DEFAULT FALSE,
  npc_name       VARCHAR(50)  NULL,
  mission_id     BIGINT       NULL,

  -- Claim tracking
  claimed_by     INTEGER      NULL REFERENCES users(id),
  claimed_at     TIMESTAMPTZ  NULL,

  -- Expiry
  expires_at     TIMESTAMPTZ  NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),

  -- Status
  status         VARCHAR(20)  NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active','claimed','expired')),

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT no_self_headhunt CHECK (placer_id != target_id)
);

CREATE INDEX IF NOT EXISTS idx_headhunts_target
  ON headhunts(target_id, status) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_headhunts_placer
  ON headhunts(placer_id, status);
CREATE INDEX IF NOT EXISTS idx_headhunts_expires
  ON headhunts(expires_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_headhunts_colour
  ON headhunts(colour, status) WHERE status = 'active';

-- ─────────────────────────────────────────────────────────────
-- HEADHUNT HISTORY (public record — lifetime stats per user)
-- ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'headhunts_placed'
  ) THEN
    ALTER TABLE users
      ADD COLUMN headhunts_placed     INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN headhunts_received   INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN headhunts_claimed    INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN headhunts_survived   INTEGER NOT NULL DEFAULT 0;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- HEADHUNT REVEAL ATTEMPTS (church investigation)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS headhunt_reveals (
  id            BIGSERIAL   PRIMARY KEY,
  user_id       INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  headhunt_id   BIGINT      NOT NULL REFERENCES headhunts(id),
  amount_paid   BIGINT      NOT NULL CHECK (amount_paid > 0),
  succeeded     BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_headhunt_reveals_user
  ON headhunt_reveals(user_id);

