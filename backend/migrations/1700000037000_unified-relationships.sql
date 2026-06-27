-- =============================================================
-- UNIFIED RELATIONSHIP SYSTEM
-- friend, enemy, target — one table, same structure
-- =============================================================

-- Drop old friends table (migrating to unified)
-- Keep data by inserting into new table

CREATE TABLE IF NOT EXISTS player_relationships (
  id           BIGSERIAL   PRIMARY KEY,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         VARCHAR(10) NOT NULL CHECK (type IN ('friend', 'enemy', 'target')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT no_self_relationship CHECK (user_id != target_id),
  UNIQUE(user_id, target_id, type)
);

CREATE INDEX IF NOT EXISTS idx_relationships_user
  ON player_relationships(user_id, type);
CREATE INDEX IF NOT EXISTS idx_relationships_target
  ON player_relationships(target_id, type);
CREATE INDEX IF NOT EXISTS idx_relationships_mutual
  ON player_relationships(user_id, target_id);

-- Relationship cooldown tracking (1 hour)
CREATE TABLE IF NOT EXISTS relationship_cooldowns (
  id           BIGSERIAL   PRIMARY KEY,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         VARCHAR(10) NOT NULL CHECK (type IN ('friend', 'enemy', 'target')),
  can_add_at   TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '1 hour'),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rel_cooldowns_user
  ON relationship_cooldowns(user_id, target_id, type);

-- Migrate old friends data if exists
INSERT INTO player_relationships (user_id, target_id, type, created_at)
SELECT user_id, friend_id, 'friend', created_at
FROM friends
ON CONFLICT DO NOTHING;

