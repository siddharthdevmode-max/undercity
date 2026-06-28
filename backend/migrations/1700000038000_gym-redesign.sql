-- =============================================================
-- GYM REDESIGN
-- 50 gyms across 5 tiers with progression + subscriptions
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- FIX ITEMS CATEGORY CONSTRAINT
-- Add consumable + enhancer categories if not present
-- ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  -- Drop old constraint and recreate with all categories
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'items' AND constraint_name = 'items_category_check'
  ) THEN
    ALTER TABLE items DROP CONSTRAINT items_category_check;
  END IF;

  ALTER TABLE items ADD CONSTRAINT items_category_check
    CHECK (category IN (
      'weapon', 'armor', 'drug', 'medical', 'misc',
      'consumable', 'enhancer', 'ring'
    ));
END $$;

-- ─────────────────────────────────────────────────────────────
-- ADD is_usable ALIAS COLUMN (maps to existing usable column)
-- Migration 22 created column as "usable", gym redesign needs "is_usable"
-- We add is_usable as a generated column alias
-- ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'items' AND column_name = 'is_usable'
  ) THEN
    ALTER TABLE items ADD COLUMN is_usable BOOLEAN NOT NULL DEFAULT false;
    -- Sync existing data
    UPDATE items SET is_usable = usable;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- ADD effect_type + effect_value columns if not present
-- ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'items' AND column_name = 'effect_type'
  ) THEN
    ALTER TABLE items
      ADD COLUMN effect_type  VARCHAR(30) NULL,
      ADD COLUMN effect_value INTEGER     NOT NULL DEFAULT 0;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- GYM DEFINITIONS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS gyms (
  id                SERIAL       PRIMARY KEY,
  name              VARCHAR(100) NOT NULL,
  tier              INTEGER      NOT NULL CHECK (tier BETWEEN 1 AND 5),
  gym_number        INTEGER      NOT NULL CHECK (gym_number BETWEEN 1 AND 10),
  energy_per_train  INTEGER      NOT NULL,
  subscription_cost BIGINT       NOT NULL,
  gain_multiplier   NUMERIC(5,3) NOT NULL DEFAULT 1.000,
  special_stat      VARCHAR(20)  NULL CHECK (special_stat IN (
    'strength', 'speed', 'defense', 'dexterity'
  )),
  invite_only       BOOLEAN      NOT NULL DEFAULT FALSE,
  energy_threshold  INTEGER      NOT NULL DEFAULT 0,
  is_active         BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  UNIQUE(tier, gym_number)
);

-- ─────────────────────────────────────────────────────────────
-- PLAYER GYM SUBSCRIPTIONS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS gym_subscriptions (
  id            BIGSERIAL   PRIMARY KEY,
  user_id       INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gym_id        INTEGER     NOT NULL REFERENCES gyms(id),
  active        BOOLEAN     NOT NULL DEFAULT TRUE,
  energy_spent  BIGINT      NOT NULL DEFAULT 0,
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at    TIMESTAMPTZ NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(user_id, gym_id)
);

CREATE INDEX IF NOT EXISTS idx_gym_subs_user
  ON gym_subscriptions(user_id, active);

-- ─────────────────────────────────────────────────────────────
-- TRAINING STREAK TRACKING
-- ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'training_streak_weeks'
  ) THEN
    ALTER TABLE users
      ADD COLUMN training_streak_weeks INTEGER     NOT NULL DEFAULT 0,
      ADD COLUMN training_streak_start TIMESTAMPTZ NULL,
      ADD COLUMN daily_energy_spent    INTEGER     NOT NULL DEFAULT 0,
      ADD COLUMN last_energy_reset_day DATE        NULL;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- TRAINING INJURIES
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS training_injuries (
  id            BIGSERIAL    PRIMARY KEY,
  user_id       INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  severity      VARCHAR(10)  NOT NULL CHECK (severity IN ('minor', 'major', 'severe')),
  injury_type   VARCHAR(100) NOT NULL,
  stat_affected VARCHAR(20)  NULL,
  effect        VARCHAR(200) NOT NULL,
  healed_at     TIMESTAMPTZ  NULL,
  expires_at    TIMESTAMPTZ  NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ✅ FIXED: No CURRENT_DATE/NOW() in WHERE clause of partial index
-- Filter healed_at IS NULL in application queries instead
CREATE INDEX IF NOT EXISTS idx_injuries_user_active
  ON training_injuries(user_id, expires_at);

CREATE INDEX IF NOT EXISTS idx_injuries_healed
  ON training_injuries(healed_at)
  WHERE healed_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- SEED 50 GYMS
-- ─────────────────────────────────────────────────────────────

-- TIER 1: 10 gyms, 5e per train
INSERT INTO gyms (name, tier, gym_number, energy_per_train, subscription_cost, gain_multiplier, energy_threshold) VALUES
  ('Iron Pit',          1, 1,  5, 500,     1.000, 0),
  ('Street Sweat',      1, 2,  5, 1500,    1.000, 100),
  ('Rusty Dumbbells',   1, 3,  5, 3000,    1.000, 200),
  ('The Grind Room',    1, 4,  5, 6000,    1.000, 350),
  ('Concrete Jungle',   1, 5,  5, 10000,   1.000, 450),
  ('Basement Brawl',    1, 6,  5, 15000,   1.000, 550),
  ('Midnight Muscle',   1, 7,  5, 22000,   1.000, 700),
  ('Raw Power',         1, 8,  5, 30000,   1.000, 850),
  ('The Cage',          1, 9,  5, 40000,   1.000, 1000),
  ('Underground Arena', 1, 10, 5, 50000,   1.000, 1200)
ON CONFLICT (tier, gym_number) DO UPDATE SET
  name             = EXCLUDED.name,
  subscription_cost = EXCLUDED.subscription_cost,
  energy_threshold  = EXCLUDED.energy_threshold;

-- TIER 2: 10 gyms, 10e per train
INSERT INTO gyms (name, tier, gym_number, energy_per_train, subscription_cost, gain_multiplier, energy_threshold) VALUES
  ('Steel Forge',       2, 1,  10, 250000,  1.500, 3500),
  ('Venom Den',         2, 2,  10, 500000,  1.500, 3700),
  ('Bone Crusher',      2, 3,  10, 800000,  1.500, 3950),
  ('Dark Circuit',      2, 4,  10, 1200000, 1.500, 4150),
  ('The Warzone',       2, 5,  10, 1800000, 1.500, 4350),
  ('Fury Lab',          2, 6,  10, 2500000, 1.500, 4550),
  ('Apex Training',     2, 7,  10, 3200000, 1.500, 4800),
  ('Ghost Compound',    2, 8,  10, 3800000, 1.500, 5100),
  ('Predator Zone',     2, 9,  10, 4500000, 1.500, 5400),
  ('The Furnace',       2, 10, 10, 5000000, 1.500, 5800)
ON CONFLICT (tier, gym_number) DO UPDATE SET
  name              = EXCLUDED.name,
  subscription_cost = EXCLUDED.subscription_cost,
  gain_multiplier   = EXCLUDED.gain_multiplier,
  energy_threshold  = EXCLUDED.energy_threshold;

-- TIER 3: 10 gyms, 15e per train
INSERT INTO gyms (name, tier, gym_number, energy_per_train, subscription_cost, gain_multiplier, energy_threshold) VALUES
  ('Obsidian Hall',     3, 1,  15, 25000000,  2.250, 7800),
  ('Storm Bunker',      3, 2,  15, 40000000,  2.250, 8200),
  ('Iron Throne',       3, 3,  15, 60000000,  2.250, 8700),
  ('The Crucible',      3, 4,  15, 85000000,  2.250, 9200),
  ('Warlord Camp',      3, 5,  15, 110000000, 2.250, 9800),
  ('Titan Quarters',    3, 6,  15, 135000000, 2.250, 10500),
  ('Havoc Chamber',     3, 7,  15, 165000000, 2.250, 11200),
  ('Phantom Dojo',      3, 8,  15, 195000000, 2.250, 12000),
  ('Cerberus Den',      3, 9,  15, 225000000, 2.250, 13000),
  ('The Colosseum',     3, 10, 15, 250000000, 2.250, 14000)
ON CONFLICT (tier, gym_number) DO UPDATE SET
  name              = EXCLUDED.name,
  subscription_cost = EXCLUDED.subscription_cost,
  gain_multiplier   = EXCLUDED.gain_multiplier,
  energy_threshold  = EXCLUDED.energy_threshold;

-- TIER 4: 10 gyms, 20e per train
INSERT INTO gyms (name, tier, gym_number, energy_per_train, subscription_cost, gain_multiplier, energy_threshold) VALUES
  ('Shadow Forge',      4, 1,  20, 500000000,  3.375, 16000),
  ('Dragon Pit',        4, 2,  20, 550000000,  3.375, 16800),
  ('Olympus Gate',      4, 3,  20, 600000000,  3.375, 17600),
  ('Hell Kitchen',      4, 4,  20, 660000000,  3.375, 18500),
  ('Kraken Bay',        4, 5,  20, 720000000,  3.375, 19500),
  ('Void Chamber',      4, 6,  20, 780000000,  3.375, 20600),
  ('Inferno Core',      4, 7,  20, 840000000,  3.375, 21800),
  ('Reaper Hall',       4, 8,  20, 900000000,  3.375, 23000),
  ('Omega Lab',         4, 9,  20, 950000000,  3.375, 24500),
  ('Valhalla Gate',     4, 10, 20, 1000000000, 3.375, 26000)
ON CONFLICT (tier, gym_number) DO UPDATE SET
  name              = EXCLUDED.name,
  subscription_cost = EXCLUDED.subscription_cost,
  gain_multiplier   = EXCLUDED.gain_multiplier,
  energy_threshold  = EXCLUDED.energy_threshold;

-- TIER 5: 10 gyms, 25e per train (special)
INSERT INTO gyms (name, tier, gym_number, energy_per_train, subscription_cost, gain_multiplier, special_stat, invite_only, energy_threshold) VALUES
  ('Titan Strength Academy',  5, 1,  25, 1000000000,  5.000, 'strength',  false, 0),
  ('Hercules Chamber',        5, 2,  25, 2000000000,  5.000, 'strength',  false, 0),
  ('Fortress Defense Lab',    5, 3,  25, 3000000000,  5.000, 'defense',   false, 0),
  ('Iron Wall Sanctuary',     5, 4,  25, 4000000000,  5.000, 'defense',   false, 0),
  ('Mercury Speed Institute', 5, 5,  25, 5000000000,  5.000, 'speed',     false, 0),
  ('Lightning Bolt Arena',    5, 6,  25, 6000000000,  5.000, 'speed',     false, 0),
  ('Shadow Hand Temple',      5, 7,  25, 7000000000,  5.000, 'dexterity', false, 0),
  ('Phantom Reflex Lab',      5, 8,  25, 8000000000,  5.000, 'dexterity', false, 0),
  ('The Nexus',               5, 9,  25, 9000000000,  5.000, NULL,        false, 0),
  ('The Inner Circle',        5, 10, 25, 10000000000, 5.000, NULL,        true,  0)
ON CONFLICT (tier, gym_number) DO UPDATE SET
  name              = EXCLUDED.name,
  subscription_cost = EXCLUDED.subscription_cost,
  gain_multiplier   = EXCLUDED.gain_multiplier,
  special_stat      = EXCLUDED.special_stat,
  invite_only       = EXCLUDED.invite_only;

-- ─────────────────────────────────────────────────────────────
-- SEED ENERGY DRINKS (18 items)
-- Uses is_usable column we added above
-- ─────────────────────────────────────────────────────────────
INSERT INTO items (name, description, category, is_usable, usable, effect_type, effect_value, base_price) VALUES
  ('Quick Boost',     'A small energy shot. +5 energy.',          'consumable', true, true, 'energy', 5,  500),
  ('Street Espresso', 'Strong coffee from the streets. +5 energy.','consumable', true, true, 'energy', 5,  750),
  ('Mini Charge',     'Pocket-sized energy hit. +5 energy.',       'consumable', true, true, 'energy', 5,  1000),
  ('Power Shot',      'Concentrated energy blast. +10 energy.',    'consumable', true, true, 'energy', 10, 2500),
  ('Red Thunder',     'Electric energy drink. +10 energy.',        'consumable', true, true, 'energy', 10, 3500),
  ('Nitro Dose',      'Nitrogen-infused boost. +10 energy.',       'consumable', true, true, 'energy', 10, 5000),
  ('Energy Surge',    'Powerful energy wave. +15 energy.',         'consumable', true, true, 'energy', 15, 10000),
  ('Lightning Flask', 'Bottled lightning. +15 energy.',            'consumable', true, true, 'energy', 15, 15000),
  ('Adrenaline Rush', 'Pure adrenaline hit. +15 energy.',          'consumable', true, true, 'energy', 15, 20000),
  ('Mega Charge',     'Military-grade energy. +20 energy.',        'consumable', true, true, 'energy', 20, 50000),
  ('Dark Matter',     'Experimental formula. +20 energy.',         'consumable', true, true, 'energy', 20, 75000),
  ('Phoenix Fuel',    'Rise from exhaustion. +20 energy.',         'consumable', true, true, 'energy', 20, 100000),
  ('Ultra Boost',     'Elite performance drink. +25 energy.',      'consumable', true, true, 'energy', 25, 250000),
  ('Nuclear Core',    'Radioactive energy. +25 energy.',           'consumable', true, true, 'energy', 25, 400000),
  ('Dragon Blood',    'Ancient recipe. +25 energy.',               'consumable', true, true, 'energy', 25, 500000),
  ('God Mode',        'Transcendent energy. +30 energy.',          'consumable', true, true, 'energy', 30, 1000000),
  ('Void Elixir',     'From the void itself. +30 energy.',         'consumable', true, true, 'energy', 30, 1500000),
  ('Titan Extract',   'Essence of titans. +30 energy.',            'consumable', true, true, 'energy', 30, 2000000)
ON CONFLICT DO NOTHING;

-- ─────────────────────────────────────────────────────────────
-- SEED STAT ENHANCERS (4 items)
-- ─────────────────────────────────────────────────────────────
INSERT INTO items (name, description, category, is_usable, usable, effect_type, effect_value, base_price) VALUES
  ('Wall Breaker Gloves', 'Permanent +1% strength. The gloves that break walls.',      'enhancer', true, true, 'stat_strength',  1, 750000000),
  ('The Punching Bag',    'Permanent +1% defense. Train like the legends.',             'enhancer', true, true, 'stat_defense',   1, 750000000),
  ('Sneakers',            'Permanent +1% speed. Shoes that make you untouchable.',      'enhancer', true, true, 'stat_speed',     1, 750000000),
  ('Book of Evasion',     'Permanent +1% dexterity. Ancient techniques of avoidance.', 'enhancer', true, true, 'stat_dexterity', 1, 750000000)
ON CONFLICT DO NOTHING;
