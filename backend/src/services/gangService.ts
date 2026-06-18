import { pool, withTransaction } from "../config/database";
import { ValidationError, NotFoundError, ConflictError } from "../utils/errors";

interface Gang {
  id:           number;
  name:         string;
  tag:          string;
  description:  string;
  leader_id:    number;
  bank:         number;
  respect:      number;
  created_at:   string;
  member_count?: string;
}

interface Member {
  id:        number;
  user_id:   number;
  role:      string;
  joined_at: string;
  username:  string;
}

export async function create(
  userId:      number,
  name:        string,
  tag:         string,
  description: string
): Promise<Gang> {
  const existing = await pool.query(
    `SELECT id FROM gang_members WHERE user_id = $1`,
    [userId]
  );
  if (existing.rows.length > 0) throw new ConflictError("Already in a gang");

  const r = await pool.query<Gang>(
    `INSERT INTO gangs (name, tag, description, leader_id)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [name.trim(), tag.trim().toUpperCase(), description.trim(), userId]
  );

  await pool.query(
    `INSERT INTO gang_members (gang_id, user_id, role)
     VALUES ($1, $2, 'leader')`,
    [r.rows[0]!.id, userId]
  );

  return r.rows[0]!;
}

export async function getMyGang(
  userId: number
): Promise<{ gang: Gang; members: Member[] } | null> {
  const memberR = await pool.query(
    `SELECT g.*, gm.role
     FROM gang_members gm
     JOIN gangs g ON g.id = gm.gang_id
     WHERE gm.user_id = $1`,
    [userId]
  );
  if (memberR.rows.length === 0) return null;

  const gang      = memberR.rows[0]!;
  const membersR  = await pool.query(
    `SELECT gm.*, u.username
     FROM gang_members gm
     JOIN users u ON u.id = gm.user_id
     WHERE gm.gang_id = $1
     ORDER BY gm.joined_at`,
    [gang.id]
  );

  return { gang, members: membersR.rows };
}

export async function getGangs(): Promise<Gang[]> {
  const r = await pool.query(`
    SELECT g.*, COUNT(gm.id)::text AS member_count
    FROM gangs g
    LEFT JOIN gang_members gm ON gm.gang_id = g.id
    GROUP BY g.id
    ORDER BY g.respect DESC
  `);
  return r.rows;
}

export async function join(gangId: number, userId: number): Promise<void> {
  const existing = await pool.query(
    `SELECT id FROM gang_members WHERE user_id = $1`,
    [userId]
  );
  if (existing.rows.length > 0) throw new ConflictError("Already in a gang");

  const gangR = await pool.query(
    `SELECT id FROM gangs WHERE id = $1`,
    [gangId]
  );
  if (gangR.rows.length === 0) throw new NotFoundError("Gang");

  await pool.query(
    `INSERT INTO gang_members (gang_id, user_id) VALUES ($1, $2)`,
    [gangId, userId]
  );
}

// BUG FIX: when leader leaves, promote oldest non-leader member
// instead of deleting the entire gang and losing all member data.
// If no other members exist, then dissolve the gang.
export async function leave(userId: number): Promise<void> {
  return withTransaction(async (client) => {
    const memberR = await client.query<{ gang_id: number; role: string }>(
      `SELECT gang_id, role FROM gang_members WHERE user_id = $1`,
      [userId]
    );
    if (memberR.rows.length === 0) throw new NotFoundError("Membership");

    const { gang_id, role } = memberR.rows[0]!;

    // Remove the leaving member first
    await client.query(
      `DELETE FROM gang_members WHERE user_id = $1`,
      [userId]
    );

    if (role !== "leader") return;

    // Leader left — find next oldest member to promote
    const nextR = await client.query<{ user_id: number }>(
      `SELECT user_id FROM gang_members
       WHERE gang_id = $1
       ORDER BY joined_at ASC LIMIT 1`,
      [gang_id]
    );

    if (nextR.rows.length === 0) {
      // No members left — dissolve gang
      await client.query(
        `DELETE FROM gangs WHERE id = $1`,
        [gang_id]
      );
      return;
    }

    // Promote next member to leader
    const nextLeaderId = nextR.rows[0]!.user_id;
    await client.query(
      `UPDATE gang_members SET role = 'leader'
       WHERE gang_id = $1 AND user_id = $2`,
      [gang_id, nextLeaderId]
    );
    await client.query(
      `UPDATE gangs SET leader_id = $2, updated_at = NOW()
       WHERE id = $1`,
      [gang_id, nextLeaderId]
    );
  });
}

export async function kick(leaderId: number, targetUserId: number): Promise<void> {
  const leaderR = await pool.query<{ gang_id: number }>(
    `SELECT gang_id FROM gang_members
     WHERE user_id = $1 AND role = 'leader'`,
    [leaderId]
  );
  if (leaderR.rows.length === 0) throw new ValidationError("Not a leader");

  await pool.query(
    `DELETE FROM gang_members
     WHERE user_id = $1 AND gang_id = $2`,
    [targetUserId, leaderR.rows[0]!.gang_id]
  );
}
