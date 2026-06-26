/**
 * friendService.ts
 *
 * Simple friend list system.
 * Default max: 10 friends (expandable with tokens later)
 *
 * Friends are one-directional adds (not mutual requirement)
 * but headhunt colour uses whether PLACER has TARGET as friend
 */

import { pool, withTransaction } from "../config/database";
import { ValidationError, NotFoundError } from "../utils/errors";
import { logger } from "../utils/logger";

export interface Friend {
  id:         number;
  friend_id:  number;
  username:   string;
  level:      number;
  created_at: string;
}

// ─────────────────────────────────────────────────────────────
// ADD FRIEND
// ─────────────────────────────────────────────────────────────

export async function addFriend(
  userId:          number,
  friendUsername:  string
): Promise<{ message: string; friend: Friend }> {
  return withTransaction(async (client) => {
    // Find friend
    const friendR = await client.query<{ id: number; username: string; level: number }>(
      `SELECT id, username, level FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [friendUsername]
    );
    if (!friendR.rows[0]) throw new NotFoundError("Player");
    const friend = friendR.rows[0];

    if (friend.id === userId) {
      throw new ValidationError("You cannot add yourself as a friend.");
    }

    // Check current friend count vs max
    const countR = await client.query<{ count: number; max_friends: number }>(
      `SELECT COUNT(*)::int AS count, u.max_friends
       FROM friends f
       JOIN users u ON u.id = $1
       WHERE f.user_id = $1
       GROUP BY u.max_friends`,
      [userId]
    );

    const currentCount = countR.rows[0]?.count ?? 0;
    const maxFriends   = countR.rows[0]?.max_friends ?? 10;

    if (currentCount >= maxFriends) {
      throw new ValidationError(
        `You have reached your friend limit (${maxFriends}). ` +
        `Remove a friend or expand your list with tokens.`
      );
    }

    // Check already friends
    const existingR = await client.query(
      `SELECT id FROM friends WHERE user_id = $1 AND friend_id = $2 LIMIT 1`,
      [userId, friend.id]
    );
    if (existingR.rows[0]) {
      throw new ValidationError(`${friend.username} is already your friend.`);
    }

    // Add friend
    const r = await client.query<{ id: number; created_at: string }>(
      `INSERT INTO friends (user_id, friend_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, friend_id) DO NOTHING
       RETURNING id, created_at`,
      [userId, friend.id]
    );

    logger.info("[Friends] Added", { userId, friendId: friend.id });

    return {
      message: `${friend.username} added to your friends.`,
      friend: {
        id:         r.rows[0]?.id ?? 0,
        friend_id:  friend.id,
        username:   friend.username,
        level:      friend.level,
        created_at: r.rows[0]?.created_at ?? new Date().toISOString(),
      },
    };
  });
}

// ─────────────────────────────────────────────────────────────
// REMOVE FRIEND
// ─────────────────────────────────────────────────────────────

export async function removeFriend(
  userId:   number,
  friendId: number
): Promise<{ message: string }> {
  const r = await pool.query(
    `DELETE FROM friends WHERE user_id = $1 AND friend_id = $2 RETURNING id`,
    [userId, friendId]
  );
  if (!r.rows[0]) throw new NotFoundError("Friend");
  return { message: "Friend removed." };
}

// ─────────────────────────────────────────────────────────────
// LIST FRIENDS
// ─────────────────────────────────────────────────────────────

export async function getFriends(userId: number): Promise<{
  friends:   Friend[];
  count:     number;
  maxSlots:  number;
}> {
  const [friendsR, userR] = await Promise.all([
    pool.query<{
      id: number; friend_id: number; username: string;
      level: number; created_at: string;
    }>(
      `SELECT f.id, f.friend_id, u.username, u.level, f.created_at
       FROM friends f
       JOIN users u ON u.id = f.friend_id
       WHERE f.user_id = $1
       ORDER BY f.created_at DESC`,
      [userId]
    ),
    pool.query<{ max_friends: number }>(
      `SELECT max_friends FROM users WHERE id = $1`,
      [userId]
    ),
  ]);

  return {
    friends:  friendsR.rows,
    count:    friendsR.rows.length,
    maxSlots: userR.rows[0]?.max_friends ?? 10,
  };
}

// ─────────────────────────────────────────────────────────────
// CHECK IF FRIEND
// ─────────────────────────────────────────────────────────────

export async function isFriend(
  userId:   number,
  targetId: number
): Promise<boolean> {
  const r = await pool.query(
    `SELECT id FROM friends WHERE user_id = $1 AND friend_id = $2 LIMIT 1`,
    [userId, targetId]
  );
  return r.rows.length > 0;
}
