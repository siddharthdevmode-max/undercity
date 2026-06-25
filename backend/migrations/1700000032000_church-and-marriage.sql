-- =============================================================
-- CHURCH + MARRIAGE SYSTEM
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- RING DEFINITIONS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ring_types (
  id          SERIAL       PRIMARY KEY,
  name        VARCHAR(50)  NOT NULL UNIQUE,
  slug        VARCHAR(30)  NOT NULL UNIQUE,
  cost        BIGINT       NOT NULL CHECK (cost > 0),
  rarity      VARCHAR(20)  NOT NULL CHECK (rarity IN (
                'common','uncommon','rare','epic','legendary','mythic'
              )),
  icon_color  VARCHAR(20)  NOT NULL DEFAULT 'grey',
  sort_order  INTEGER      NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO ring_types (name, slug, cost, rarity, icon_color, sort_order) VALUES
  ('Plastic Ring',   'plastic',   1000,        'common',    'grey',   1),
  ('Silver Ring',    'silver',    10000,       'uncommon',  'silver', 2),
  ('Gold Ring',      'gold',      100000,      'rare',      'gold',   3),
  ('Diamond Ring',   'diamond',   1000000,     'epic',      'blue',   4),
  ('Platinum Ring',  'platinum',  10000000,    'legendary', 'white',  5),
  ('Red Ruby Ring',  'ruby',      100000000,   'mythic',    'red',    6)
ON CONFLICT (slug) DO NOTHING;

-- ─────────────────────────────────────────────────────────────
-- MARRIAGE PROPOSALS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS marriage_proposals (
  id            BIGSERIAL    PRIMARY KEY,
  proposer_id   INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id  INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ring_type_id  INTEGER      NOT NULL REFERENCES ring_types(id),
  status        VARCHAR(20)  NOT NULL DEFAULT 'pending'
                             CHECK (status IN ('pending','accepted','rejected','expired','cancelled')),
  message       TEXT         NULL,
  expires_at    TIMESTAMPTZ  NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  responded_at  TIMESTAMPTZ  NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT no_self_proposal CHECK (proposer_id != recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_proposals_proposer
  ON marriage_proposals(proposer_id, status);
CREATE INDEX IF NOT EXISTS idx_proposals_recipient
  ON marriage_proposals(recipient_id, status)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_proposals_expires
  ON marriage_proposals(expires_at)
  WHERE status = 'pending';

-- ─────────────────────────────────────────────────────────────
-- MARRIAGES
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS marriages (
  id                    BIGSERIAL    PRIMARY KEY,
  player1_id            INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player2_id            INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  proposal_id           BIGINT       NOT NULL REFERENCES marriage_proposals(id),
  ring_type_id          INTEGER      NOT NULL REFERENCES ring_types(id),

  -- Wedding donation (the flex / divorce stake)
  wedding_donation      BIGINT       NOT NULL DEFAULT 0 CHECK (wedding_donation >= 0),
  donated_by            INTEGER      NOT NULL REFERENCES users(id),

  -- Church day wedding (Sunday = free)
  is_church_day_wedding BOOLEAN      NOT NULL DEFAULT FALSE,

  -- Blessing tracking
  blessing_last_renewed TIMESTAMPTZ  NULL,
  blessing_expires_at   TIMESTAMPTZ  NULL,

  -- Honeymoon tracking
  honeymoon_completed   BOOLEAN      NOT NULL DEFAULT FALSE,
  honeymoon_completed_at TIMESTAMPTZ NULL,

  -- Status
  status                VARCHAR(20)  NOT NULL DEFAULT 'active'
                                     CHECK (status IN ('active','divorced','widowed')),
  wedding_date          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  -- Divorce fields
  divorced_by           INTEGER      NULL REFERENCES users(id),
  divorce_date          TIMESTAMPTZ  NULL,
  divorce_payout_to     INTEGER      NULL REFERENCES users(id),
  divorce_payout_amount BIGINT       NULL,

  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT different_players CHECK (player1_id != player2_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_marriages_active_player1
  ON marriages(player1_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS idx_marriages_active_player2
  ON marriages(player2_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_marriages_status
  ON marriages(status);

-- ─────────────────────────────────────────────────────────────
-- DIVORCE COOLDOWN TRACKING
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS divorce_cooldowns (
  id              BIGSERIAL   PRIMARY KEY,
  user_id         INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  marriage_id     BIGINT      NOT NULL REFERENCES marriages(id),
  can_remarry_at  TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_divorce_cooldowns_user
  ON divorce_cooldowns(user_id, can_remarry_at DESC);

-- ─────────────────────────────────────────────────────────────
-- CHURCH CONFESSIONS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS church_confessions (
  id             BIGSERIAL   PRIMARY KEY,
  user_id        INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_paid    BIGINT      NOT NULL CHECK (amount_paid > 0),
  trust_gained   INTEGER     NOT NULL DEFAULT 0,
  cooldown_until TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_confessions_user
  ON church_confessions(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- ANONYMOUS ATTACK REVEALS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS church_attack_reveals (
  id           BIGSERIAL   PRIMARY KEY,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attack_id    BIGINT      NOT NULL,
  amount_paid  BIGINT      NOT NULL CHECK (amount_paid > 0),
  revealed     BOOLEAN     NOT NULL DEFAULT FALSE,
  attacker_id  INTEGER     NULL REFERENCES users(id),
  attacker_name VARCHAR(50) NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attack_reveals_user
  ON church_attack_reveals(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- TITHE (weekly auto-donation for 1.5x happiness regen)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS church_tithes (
  id                BIGSERIAL   PRIMARY KEY,
  user_id           INTEGER     NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  weekly_amount     BIGINT      NOT NULL CHECK (weekly_amount > 0),
  is_active         BOOLEAN     NOT NULL DEFAULT TRUE,
  total_donated     BIGINT      NOT NULL DEFAULT 0,
  next_deduction_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tithes_active
  ON church_tithes(next_deduction_at)
  WHERE is_active = TRUE;

-- ─────────────────────────────────────────────────────────────
-- DIVINE INTERVENTION (jail break prayer)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS church_jail_prayers (
  id             BIGSERIAL   PRIMARY KEY,
  user_id        INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_paid    BIGINT      NOT NULL CHECK (amount_paid > 0),
  succeeded      BOOLEAN     NOT NULL DEFAULT FALSE,
  attempt_number INTEGER     NOT NULL DEFAULT 1,
  cooldown_until TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jail_prayers_user
  ON church_jail_prayers(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- CHURCH CHARITY FUND (global pool)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS church_charity_pool (
  id                     INTEGER     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  total_donated          BIGINT      NOT NULL DEFAULT 0,
  threshold              BIGINT      NOT NULL DEFAULT 100000000,
  times_triggered        INTEGER     NOT NULL DEFAULT 0,
  last_triggered_at      TIMESTAMPTZ NULL,
  current_buff_name      VARCHAR(100) NULL,
  current_buff_expires   TIMESTAMPTZ NULL,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO church_charity_pool (id) VALUES (1)
  ON CONFLICT (id) DO NOTHING;

-- Donation log for charity
CREATE TABLE IF NOT EXISTS church_charity_donations (
  id         BIGSERIAL   PRIMARY KEY,
  user_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     BIGINT      NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_charity_donations_user
  ON church_charity_donations(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- ABSOLUTION (bounty reduction)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS church_absolutions (
  id                BIGSERIAL   PRIMARY KEY,
  user_id           INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bounty_id         BIGINT      NULL,
  amount_paid       BIGINT      NOT NULL CHECK (amount_paid > 0),
  bounty_reduced_by BIGINT      NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_absolutions_user
  ON church_absolutions(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- CHURCH MARRIAGE RECORDS (public viewing)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW church_marriage_records AS
SELECT
  m.id AS marriage_id,
  u1.username AS player1_name,
  u2.username AS player2_name,
  rt.name     AS ring_name,
  rt.slug     AS ring_slug,
  rt.rarity   AS ring_rarity,
  rt.icon_color AS ring_color,
  rt.cost     AS ring_cost,
  m.wedding_donation,
  m.is_church_day_wedding,
  m.wedding_date,
  m.status,
  m.honeymoon_completed,
  m.divorced_by,
  m.divorce_date,
  CASE
    WHEN m.status = 'active'
    THEN EXTRACT(DAY FROM NOW() - m.wedding_date)::int
    ELSE NULL
  END AS days_together
FROM marriages m
JOIN users u1 ON u1.id = m.player1_id
JOIN users u2 ON u2.id = m.player2_id
JOIN ring_types rt ON rt.id = m.ring_type_id
ORDER BY m.wedding_date DESC;

-- ─────────────────────────────────────────────────────────────
-- ADD COLUMNS TO USERS TABLE
-- ─────────────────────────────────────────────────────────────
DO $$
BEGIN
  -- Mourning period tracking
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'mourning_until'
  ) THEN
    ALTER TABLE users ADD COLUMN mourning_until TIMESTAMPTZ NULL;
  END IF;

  -- Last confession tracking
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'last_confession_at'
  ) THEN
    ALTER TABLE users ADD COLUMN last_confession_at TIMESTAMPTZ NULL;
  END IF;

  -- RIP memorial flag (admin-only, for real-life deaths)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'is_memorial'
  ) THEN
    ALTER TABLE users ADD COLUMN is_memorial BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'memorial_message'
  ) THEN
    ALTER TABLE users ADD COLUMN memorial_message TEXT NULL;
  END IF;

  -- Tithe happiness multiplier flag
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'has_active_tithe'
  ) THEN
    ALTER TABLE users ADD COLUMN has_active_tithe BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
END $$;

