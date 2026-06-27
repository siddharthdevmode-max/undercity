/**
 * relationshipService.ts
 *
 * Unified relationship system: friend, enemy, target
 *
 * Rules:
 *   - 10 slots per TYPE (10 friends, 10 enemies, 10 targets)
 *   - 1-hour cooldown on add/remove for ALL types
 *   - Friend: one-directional, mutual badge if both add each other
 *   - Enemy: one-directional, mutual badge if both add each other
 *   - Target: stealth, no notification ever, no mutual concept
 *   - Only mutual friends/enemies get notification
 *   - Activity tracking: online, hospital, jail, flying, okay
 */

import { pool, withTransaction } from "../config/database";
import { PoolClient }            from "pg";
import {
  ValidationError,
  NotFoundError,
} from "../utils/errors";
import { logger }        from "../utils/logger";
import { Notifications } from "./notificationService";

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const MAX_PER_TYPE       = 10;
const COOLDOWN_HOURS     = 1;

export type RelationshipType = "friend" | "enemy" | "target";

export interface Relationship {
  id:          number;
  user_id:     number;
  target_id:   number;
  type:        RelationshipType;
  username:    string;
  level:       number;
  status:      "online" | "hospital" | "jail" | "flying" | "offline";
  is_mutual:   boolean;
  created_at:  string;
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function getPlayerStatus(row: {
  last_seen_at: string | null;
  hospital_until: string | null;
  jail_until: string | null;
  federal_jail_until: string | null;
  current_city: string;
}): "online" | "hospital" | "jail" | "flying" | "offline" {
  const now = Date.now();

  if (row.hospital_until && new Date(row.hospital_until).getTime() > now) {
    return "hospital";
  }
  if (row.jail_until && new Date(row.jail_until).getTime() > now) {
    return "jail";
  }
  if (row.federal_jail_until && new Date(row.federal_jail_until).getTime() > now) {
    return "jail";
  }
  if (row.current_city && row.current_city !== "undercity") {
    return "flying";
  }

  // Online = seen in last 5 minutes
  if (row.last_seen_at) {
    const diff = now - new Date(row.last_seen_at).getTime();
    if (diff < 5 * 60 * 1000) return "online";
  }

  return "offline";
}

async function checkCooldown(
  client:   PoolClient,
  userId:   number,
  targetId: number,
  type:     RelationshipType
): Promise<void> {
  const r = await client.query<{ can_add_at: string }>(
    `SELECT can_add_at FROM relationship_cooldowns
     WHERE user_id = $1 AND target_id = $2 AND type = $3
     ORDER BY created_at DESC LIMIT 1`,
    [userId, targetId, type]
  );
  if (r.rows[0] && new Date(r.rows[0].can_add_at) > new Date()) {
    const mins = Math.ceil(
      (new Date(r.rows[0].can_add_at).getTime() - Date.now()) / 60000
    );
    throw new ValidationError(
      `Cooldown active. You can modify this ${type} relationship in ${mins} minutes.`
    );
  }
}

async function setCooldown(
  client:   PoolClient,
  userId:   number,
  targetId: number,
  type:     RelationshipType
): Promise<void> {
  await client.query(
    `INSERT INTO relationship_cooldowns (user_id, target_id, type, can_add_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '${COOLDOWN_HOURS} hours')`,
    [userId, targetId, type]
  );
}

// ─────────────────────────────────────────────────────────────
// ADD RELATIONSHIP
// ─────────────────────────────────────────────────────────────

export async function addRelationship(
  userId:         number,
  targetUsername: string,
  type:           RelationshipType
): Promise<{
  message:  string;
  isMutual: boolean;
}> {
  return withTransaction(async (client) => {
    // Find target
    const targetR = await client.query<{
      id: number; username: string; firebase_uid: string;
    }>(
      `SELECT id, username, firebase_uid FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [targetUsername]
    );
    if (!targetR.rows[0]) throw new NotFoundError("Player");
    const target = targetR.rows[0];

    if (target.id === userId) {
      throw new ValidationError(`You cannot add yourself as a ${type}.`);
    }

    // Check cooldown
    await checkCooldown(client, userId, target.id, type);

    // Check capacity for this type
    const countR = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM player_relationships
       WHERE user_id = $1 AND type = $2`,
      [userId, type]
    );
    if ((countR.rows[0]?.count ?? 0) >= MAX_PER_TYPE) {
      throw new ValidationError(
        `Maximum ${MAX_PER_TYPE} ${type}s. Remove one first.`
      );
    }

    // Check not already added
    const existR = await client.query(
      `SELECT id FROM player_relationships
       WHERE user_id = $1 AND target_id = $2 AND type = $3 LIMIT 1`,
      [userId, target.id, type]
    );
    if (existR.rows[0]) {
      throw new ValidationError(`${target.username} is already your ${type}.`);
    }

    // Check conflict: cannot be friend AND enemy of same person
    if (type === "friend") {
      const enemyR = await client.query(
        `SELECT id FROM player_relationships
         WHERE user_id = $1 AND target_id = $2 AND type = 'enemy' LIMIT 1`,
        [userId, target.id]
      );
      if (enemyR.rows[0]) {
        throw new ValidationError(
          `${target.username} is your enemy. Remove them as enemy first.`
        );
      }
    }
    if (type === "enemy") {
      const friendR = await client.query(
        `SELECT id FROM player_relationships
         WHERE user_id = $1 AND target_id = $2 AND type = 'friend' LIMIT 1`,
        [userId, target.id]
      );
      if (friendR.rows[0]) {
        throw new ValidationError(
          `${target.username} is your friend. Remove them as friend first.`
        );
      }
    }

    // Add relationship
    await client.query(
      `INSERT INTO player_relationships (user_id, target_id, type)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, target_id, type) DO NOTHING`,
      [userId, target.id, type]
    );

    // Check if mutual (both added each other)
    const mutualR = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM player_relationships
       WHERE user_id = $1 AND target_id = $2 AND type = $3`,
      [target.id, userId, type]
    );
    const isMutual = (mutualR.rows[0]?.count ?? 0) > 0;

    // Only notify for MUTUAL friend/enemy (not target — never notify)
    if (isMutual && type !== "target") {
      const userR = await client.query<{ username: string; firebase_uid: string }>(
        `SELECT username, firebase_uid FROM users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      if (userR.rows[0]) {
        // Notify both about mutual status
        try {
          await Notifications.friendAdded(
            { userId: target.id, firebaseUid: target.firebase_uid },
            { username: `Mutual ${type}: ${userR.rows[0].username}` }
          );
          await Notifications.friendAdded(
            { userId, firebaseUid: userR.rows[0].firebase_uid },
            { username: `Mutual ${type}: ${target.username}` }
          );
        } catch { /* non-fatal */ }
      }
    }

    logger.info(`[Relationship] Added ${type}`, {
      userId, targetId: target.id, isMutual,
    });

    const typeLabel = type === "friend" ? "friend" : type === "enemy" ? "enemy" : "target";
    return {
      message: isMutual && type !== "target"
        ? `${target.username} is now a mutual ${typeLabel}!`
        : `${target.username} added as ${typeLabel}.`,
      isMutual,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// REMOVE RELATIONSHIP
// ─────────────────────────────────────────────────────────────

export async function removeRelationship(
  userId:   number,
  targetId: number,
  type:     RelationshipType
): Promise<{ message: string }> {
  return withTransaction(async (client) => {
    await checkCooldown(client, userId, targetId, type);

    const r = await client.query(
      `DELETE FROM player_relationships
       WHERE user_id = $1 AND target_id = $2 AND type = $3
       RETURNING id`,
      [userId, targetId, type]
    );
    if (!r.rows[0]) throw new NotFoundError(`${type} relationship`);

    // Set cooldown
    await setCooldown(client, userId, targetId, type);

    return { message: `Removed ${type} relationship.` };
  });
}

// ─────────────────────────────────────────────────────────────
// GET RELATIONSHIPS BY TYPE
// ─────────────────────────────────────────────────────────────

export async function getRelationships(
  userId: number,
  type:   RelationshipType
): Promise<{
  relationships: Relationship[];
  count:         number;
  maxSlots:      number;
}> {
  const r = await pool.query<{
    id: number; user_id: number; target_id: number; type: string;
    username: string; level: number; created_at: string;
    last_seen_at: string | null;
    hospital_until: string | null;
    jail_until: string | null;
    federal_jail_until: string | null;
    current_city: string;
    is_mutual: boolean;
  }>(
    `SELECT
       pr.id, pr.user_id, pr.target_id, pr.type,
       u.username, u.level, pr.created_at,
       u.last_seen_at, u.hospital_until, u.jail_until,
       u.federal_jail_until, u.current_city,
       EXISTS(
         SELECT 1 FROM player_relationships pr2
         WHERE pr2.user_id = pr.target_id
           AND pr2.target_id = pr.user_id
           AND pr2.type = pr.type
       ) AS is_mutual
     FROM player_relationships pr
     JOIN users u ON u.id = pr.target_id
     WHERE pr.user_id = $1 AND pr.type = $2
     ORDER BY pr.created_at DESC`,
    [userId, type]
  );

  const relationships: Relationship[] = r.rows.map((row) => ({
    id:         row.id,
    user_id:    row.user_id,
    target_id:  row.target_id,
    type:       row.type as RelationshipType,
    username:   row.username,
    level:      row.level,
    status:     getPlayerStatus(row),
    is_mutual:  row.is_mutual,
    created_at: row.created_at,
  }));

  return {
    relationships,
    count:    relationships.length,
    maxSlots: MAX_PER_TYPE,
  };
}

// ─────────────────────────────────────────────────────────────
// GET ALL RELATIONSHIPS (for sidebar display)
// ─────────────────────────────────────────────────────────────

export async function getAllRelationships(userId: number): Promise<{
  friends:  Relationship[];
  enemies:  Relationship[];
  targets:  Relationship[];
}> {
  const r = await pool.query<{
    id: number; user_id: number; target_id: number; type: string;
    username: string; level: number; created_at: string;
    last_seen_at: string | null;
    hospital_until: string | null;
    jail_until: string | null;
    federal_jail_until: string | null;
    current_city: string;
    is_mutual: boolean;
  }>(
    `SELECT
       pr.id, pr.user_id, pr.target_id, pr.type,
       u.username, u.level, pr.created_at,
       u.last_seen_at, u.hospital_until, u.jail_until,
       u.federal_jail_until, u.current_city,
       EXISTS(
         SELECT 1 FROM player_relationships pr2
         WHERE pr2.user_id = pr.target_id
           AND pr2.target_id = pr.user_id
           AND pr2.type = pr.type
       ) AS is_mutual
     FROM player_relationships pr
     JOIN users u ON u.id = pr.target_id
     WHERE pr.user_id = $1
     ORDER BY pr.type, pr.created_at DESC`,
    [userId]
  );

  const toRelationship = (row: typeof r.rows[0]): Relationship => ({
    id:         row.id,
    user_id:    row.user_id,
    target_id:  row.target_id,
    type:       row.type as RelationshipType,
    username:   row.username,
    level:      row.level,
    status:     getPlayerStatus(row),
    is_mutual:  row.is_mutual,
    created_at: row.created_at,
  });

  return {
    friends: r.rows.filter(x => x.type === "friend").map(toRelationship),
    enemies: r.rows.filter(x => x.type === "enemy").map(toRelationship),
    targets: r.rows.filter(x => x.type === "target").map(toRelationship),
  };
}

// ─────────────────────────────────────────────────────────────
// HEADHUNT COLOUR DETECTION (replaces old friend check)
// ─────────────────────────────────────────────────────────────

export async function getHeadhuntColour(
  placerId: number,
  targetId: number
): Promise<"red" | "green" | "blue"> {
  // Check gang first
  const gangR = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM gang_members gm1
     JOIN gang_members gm2 ON gm1.gang_id = gm2.gang_id
     WHERE gm1.user_id = $1 AND gm2.user_id = $2`,
    [placerId, targetId]
  );
  if ((gangR.rows[0]?.count ?? 0) > 0) return "blue";

  // Check friend
  const friendR = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM player_relationships
     WHERE user_id = $1 AND target_id = $2 AND type = 'friend'`,
    [placerId, targetId]
  );
  if ((friendR.rows[0]?.count ?? 0) > 0) return "green";

  return "red";
}

// ─────────────────────────────────────────────────────────────
// CHECK RELATIONSHIP
// ─────────────────────────────────────────────────────────────

export async function isRelationship(
  userId:   number,
  targetId: number,
  type:     RelationshipType
): Promise<boolean> {
  const r = await pool.query(
    `SELECT id FROM player_relationships
     WHERE user_id = $1 AND target_id = $2 AND type = $3 LIMIT 1`,
    [userId, targetId, type]
  );
  return r.rows.length > 0;
}

// ─────────────────────────────────────────────────────────────
// MUTUAL CIRCLE (spouse's mutual friends)
// Auto-computed: friends who are mutual with BOTH you AND your spouse
// Only shown if married. Disappears on divorce.
// ─────────────────────────────────────────────────────────────

export async function getMutualCircle(userId: number): Promise<{
  mutualCircle: Relationship[];
  spouseName:   string | null;
}> {
  // Check if married
  const marriageR = await pool.query<{
    player1_id: number; player2_id: number; status: string;
  }>(
    `SELECT player1_id, player2_id, status FROM marriages
     WHERE (player1_id = $1 OR player2_id = $1) AND status = 'active'
     LIMIT 1`,
    [userId]
  );

  if (!marriageR.rows[0]) {
    return { mutualCircle: [], spouseName: null };
  }

  const m = marriageR.rows[0];
  const spouseId = m.player1_id === userId ? m.player2_id : m.player1_id;

  // Get spouse name
  const spouseR = await pool.query<{ username: string }>(
    `SELECT username FROM users WHERE id = $1 LIMIT 1`,
    [spouseId]
  );
  const spouseName = spouseR.rows[0]?.username ?? null;

  // Find mutual friends of spouse
  // Mutual = spouse added them AND they added spouse back
  // Then check if these people are also NOT already your own friend
  const r = await pool.query<{
    id: number; user_id: number; target_id: number; type: string;
    username: string; level: number; created_at: string;
    last_seen_at: string | null;
    hospital_until: string | null;
    jail_until: string | null;
    federal_jail_until: string | null;
    current_city: string;
  }>(
    `SELECT DISTINCT ON (pr1.target_id)
       pr1.id, pr1.user_id, pr1.target_id, 'friend' AS type,
       u.username, u.level, pr1.created_at,
       u.last_seen_at, u.hospital_until, u.jail_until,
       u.federal_jail_until, u.current_city
     FROM player_relationships pr1
     -- Spouse added them as friend
     JOIN player_relationships pr2
       ON pr2.user_id = pr1.target_id
       AND pr2.target_id = pr1.user_id
       AND pr2.type = 'friend'
     -- They added spouse back (mutual)
     JOIN users u ON u.id = pr1.target_id
     WHERE pr1.user_id = $1  -- spouse's friends
       AND pr1.type = 'friend'
       AND pr1.target_id != $2  -- exclude you
       -- Exclude people already in YOUR friend list
       AND NOT EXISTS (
         SELECT 1 FROM player_relationships pr3
         WHERE pr3.user_id = $2
           AND pr3.target_id = pr1.target_id
           AND pr3.type = 'friend'
       )
     ORDER BY pr1.target_id, pr1.created_at`,
    [spouseId, userId]
  );

  const mutualCircle: Relationship[] = r.rows.map((row) => ({
    id:         row.id,
    user_id:    row.user_id,
    target_id:  row.target_id,
    type:       "friend" as RelationshipType,
    username:   row.username,
    level:      row.level,
    status:     getPlayerStatus(row),
    is_mutual:  true,
    created_at: row.created_at,
  }));

  return { mutualCircle, spouseName };
}
