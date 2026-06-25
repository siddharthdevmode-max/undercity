-- =============================================================
-- DUAL BANK SYSTEM
-- Bank 1: The Vault      — locked investment, exponential interest, manual claim
-- Bank 2: City Vault     — dead storage, 0.75% withdrawal fee, no interest
-- Banks 3-6: Overseas    — half vault rates, no fee, economic pressure mechanic
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- BANK GLOBAL STATS (singleton, tracks economy pressure)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bank_global_stats (
  id                       INTEGER      PRIMARY KEY DEFAULT 1
                                        CHECK (id = 1),
  total_vault_locked       BIGINT       NOT NULL DEFAULT 0,
  total_city_vault_stored  BIGINT       NOT NULL DEFAULT 0,
  total_overseas_locked    BIGINT       NOT NULL DEFAULT 0,
  -- Economic pressure: vault rate multiplier (1.0 = full rate, 0.0 = zero)
  vault_rate_multiplier    NUMERIC(5,4) NOT NULL DEFAULT 1.0000,
  -- Overseas rate multiplier (separate pressure from vault)
  overseas_rate_multiplier NUMERIC(5,4) NOT NULL DEFAULT 1.0000,
  last_calculated_at       TIMESTAMPTZ  NULL,
  updated_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO bank_global_stats (id) VALUES (1)
  ON CONFLICT (id) DO NOTHING;

-- ─────────────────────────────────────────────────────────────
-- BANK 1: VAULT DEPOSITS
-- Player locks money → earns exponential interest → claims manually
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vault_deposits (
  id             BIGSERIAL    PRIMARY KEY,
  user_id        INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount         BIGINT       NOT NULL CHECK (amount > 0),
  interest_rate  NUMERIC(8,6) NOT NULL CHECK (interest_rate > 0),
  lock_weeks     INTEGER      NOT NULL CHECK (lock_weeks IN (1,2,4,8,16,32)),
  payout_amount  BIGINT       NOT NULL CHECK (payout_amount > 0),
  deposited_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  matures_at     TIMESTAMPTZ  NOT NULL,
  claimed_at     TIMESTAMPTZ  NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active','claimable','claimed','cancelled')),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vault_deposits_user_id
  ON vault_deposits(user_id);
CREATE INDEX IF NOT EXISTS idx_vault_deposits_matures
  ON vault_deposits(matures_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_vault_deposits_user_active
  ON vault_deposits(user_id, status) WHERE status IN ('active','claimable');

-- ─────────────────────────────────────────────────────────────
-- BANK 2: CITY VAULT ACCOUNTS
-- Dead storage, one row per user, no interest, 0.75% withdrawal fee
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS city_vault_accounts (
  id              BIGSERIAL   PRIMARY KEY,
  user_id         INTEGER     NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  balance         BIGINT      NOT NULL DEFAULT 0 CHECK (balance >= 0),
  balance_cap     BIGINT      NOT NULL DEFAULT 10000000000,
  total_deposited BIGINT      NOT NULL DEFAULT 0,
  total_withdrawn BIGINT      NOT NULL DEFAULT 0,
  total_fees_paid BIGINT      NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_city_vault_user
  ON city_vault_accounts(user_id);

-- City vault transaction log
CREATE TABLE IF NOT EXISTS city_vault_transactions (
  id             BIGSERIAL   PRIMARY KEY,
  user_id        INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type           VARCHAR(20) NOT NULL CHECK (type IN ('deposit','withdraw','fee')),
  amount         BIGINT      NOT NULL CHECK (amount > 0),
  fee_amount     BIGINT      NOT NULL DEFAULT 0,
  balance_before BIGINT      NOT NULL,
  balance_after  BIGINT      NOT NULL,
  description    TEXT        NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_city_vault_tx_user
  ON city_vault_transactions(user_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- BANKS 3-6: OVERSEAS BANKS
-- 4 regional banks, 1T each, interest = half vault rates
-- No withdrawal fee. Economic pressure reduces rates globally.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS overseas_banks (
  id                      SERIAL       PRIMARY KEY,
  name                    VARCHAR(100) NOT NULL,
  region_code             VARCHAR(20)  NOT NULL UNIQUE,
  city_ids                INTEGER[]    NOT NULL DEFAULT '{}',
  balance_cap             BIGINT       NOT NULL DEFAULT 1000000000000,
  -- Current rate reduction steps (0 = full rate, 1 = -one step, etc.)
  rate_reduction_steps    INTEGER      NOT NULL DEFAULT 0,
  total_locked            BIGINT       NOT NULL DEFAULT 0,
  is_active               BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO overseas_banks (name, region_code) VALUES
  ('Cartel Banco Norte',   'north_am'),
  ('Black Sea Holdings',   'europe'),
  ('Dragon Vault Pacific', 'asia_pac'),
  ('Sahara Reserve Trust', 'africa_me')
ON CONFLICT (region_code) DO NOTHING;

-- Overseas deposits (same lock mechanic as vault, half rates)
CREATE TABLE IF NOT EXISTS overseas_deposits (
  id             BIGSERIAL    PRIMARY KEY,
  user_id        INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_id        INTEGER      NOT NULL REFERENCES overseas_banks(id),
  amount         BIGINT       NOT NULL CHECK (amount > 0),
  interest_rate  NUMERIC(8,6) NOT NULL CHECK (interest_rate > 0),
  lock_weeks     INTEGER      NOT NULL CHECK (lock_weeks IN (1,2,4,8,16,32)),
  payout_amount  BIGINT       NOT NULL CHECK (payout_amount > 0),
  deposited_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  matures_at     TIMESTAMPTZ  NOT NULL,
  claimed_at     TIMESTAMPTZ  NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active','claimable','claimed','cancelled')),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT fk_overseas_bank FOREIGN KEY (bank_id)
    REFERENCES overseas_banks(id)
);

CREATE INDEX IF NOT EXISTS idx_overseas_deposits_user
  ON overseas_deposits(user_id);
CREATE INDEX IF NOT EXISTS idx_overseas_deposits_bank
  ON overseas_deposits(bank_id);
CREATE INDEX IF NOT EXISTS idx_overseas_deposits_matures
  ON overseas_deposits(matures_at) WHERE status = 'active';

-- Overseas account summary (balance = sum of active deposits)
CREATE TABLE IF NOT EXISTS overseas_accounts (
  id              BIGSERIAL   PRIMARY KEY,
  user_id         INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_id         INTEGER     NOT NULL REFERENCES overseas_banks(id),
  total_deposited BIGINT      NOT NULL DEFAULT 0,
  total_claimed   BIGINT      NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, bank_id)
);

CREATE INDEX IF NOT EXISTS idx_overseas_accounts_user
  ON overseas_accounts(user_id);

