/**
 * headhuntService.ts
 *
 * Headhunt System — Undercity's bounty mechanic
 *
 * Colours:
 *   RED   — normal player, public
 *   GREEN — friend of placer, anonymous (costs 25% extra)
 *   BLUE  — gang/faction member, anonymous (costs 25% extra)
 *   BLACK — NPC/mission, always public
 *
 * Rules:
 *   Max 10 active headhunts per placer
 *   Max 10 different targets
 *   No refunds on expiry or failed attacks
 *   Highest value headhunt claimed first on hospitalization
 *   Anonymous reveal: pay 50% of total_cost, 25% chance
 */

import { pool, withTransaction } from "../config/database";
import { PoolClient }            from "pg";
import {
  ValidationError,
  NotFoundError,
  InsufficientFundsError,
} from "../utils/errors";
import { logger }         from "../utils/logger";
import { Notifications }  from "./notificationService";

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const ANON_FEE_PCT       = 0.25;   // +25% for anonymous headhunt
// Service fee: 50% on top of bounty (burned from economy)
const REVEAL_COST_PCT    = 0.25;   // 25% of total_cost to attempt reveal
const REVEAL_CHANCE      = 0.25;   // 25% success chance
const MAX_ACTIVE         = 10;     // max headhunts per placer
const EXPIRY_DAYS        = 7;      // headhunts expire after 7 days

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export type HeadhuntColour = "red" | "green" | "blue" | "orange" | "purple" | "black";

export interface Headhunt {
  id:           number;
  placer_id:    number;
  target_id:    number;
  amount:       string;
  total_cost:   string;
  colour:       HeadhuntColour;
  is_anonymous: boolean;
  is_npc:       boolean;
  npc_name:     string | null;
  mission_id:   number | null;
  revealed:     boolean;
  claimed_by:   number | null;
  claimed_at:   string | null;
  expires_at:   string;
  status:       "active" | "claimed" | "expired";
  created_at:   string;
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

async function determineColour(
  client:   PoolClient,
  placerId: number,
  targetId: number
): Promise<HeadhuntColour> {
  // Check enemy first (orange)
  const enemyR = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM player_relationships
     WHERE user_id = $1 AND target_id = $2 AND type = 'enemy'`,
    [placerId, targetId]
  );
  if ((enemyR.rows[0]?.count ?? 0) > 0) return "orange";

  // Check target (purple)
  const targetR = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM player_relationships
     WHERE user_id = $1 AND target_id = $2 AND type = 'target'`,
    [placerId, targetId]
  );
  if ((targetR.rows[0]?.count ?? 0) > 0) return "purple";

  // Check gang (blue)
  const gangR = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM gang_members gm1
     JOIN gang_members gm2 ON gm1.gang_id = gm2.gang_id
     WHERE gm1.user_id = $1 AND gm2.user_id = $2`,
    [placerId, targetId]
  );
  if ((gangR.rows[0]?.count ?? 0) > 0) return "blue";

  // Check friend (green)
  const friendR = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM player_relationships
     WHERE user_id = $1 AND target_id = $2 AND type = 'friend'`,
    [placerId, targetId]
  );
  if ((friendR.rows[0]?.count ?? 0) > 0) return "green";

  return "red";
}

async function getPlacerFirebaseUid(
  client:   PoolClient,
  placerId: number
): Promise<string | null> {
  const r = await client.query<{ firebase_uid: string }>(
    `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`,
    [placerId]
  );
  return r.rows[0]?.firebase_uid ?? null;
}

async function getTargetFirebaseUid(
  client:   PoolClient,
  targetId: number
): Promise<string | null> {
  const r = await client.query<{ firebase_uid: string }>(
    `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`,
    [targetId]
  );
  return r.rows[0]?.firebase_uid ?? null;
}

// ─────────────────────────────────────────────────────────────
// PLACE HEADHUNT
// ─────────────────────────────────────────────────────────────

export async function placeHeadhunt(
  placerId:       number,
  targetUsername: string,
  amount:         number
): Promise<{
  headhunt:    Headhunt;
  walletMoney: string;
  colour:      HeadhuntColour;
  totalCost:   string;
  message:     string;
}> {
  if (amount < 1) throw new ValidationError("Minimum headhunt is $1.");

  return withTransaction(async (client) => {
    // Find target
    const targetR = await client.query<{
      id: number; username: string; level: number;
    }>(
      `SELECT id, username, level FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [targetUsername]
    );
    if (!targetR.rows[0]) throw new NotFoundError("Player");
    const target = targetR.rows[0];

    if (target.id === placerId) {
      throw new ValidationError("You cannot place a headhunt on yourself.");
    }

    // Check placer's active headhunt count
    const activeR = await client.query<{ count: number; target_count: number }>(
      `SELECT COUNT(*)::int AS count,
              COUNT(DISTINCT target_id)::int AS target_count
       FROM headhunts
       WHERE placer_id = $1 AND status = 'active'`,
      [placerId]
    );
    const activeCount  = activeR.rows[0]?.count ?? 0;
    const targetCount  = activeR.rows[0]?.target_count ?? 0;

    if (activeCount >= MAX_ACTIVE) {
      throw new ValidationError(
        `You have ${MAX_ACTIVE} active headhunts. ` +
        `Wait for one to be claimed or expire before placing more.`
      );
    }
    if (targetCount >= MAX_ACTIVE) {
      throw new ValidationError(
        `You already have headhunts on ${MAX_ACTIVE} different players.`
      );
    }

    // Determine colour + anonymity
    const colour      = await determineColour(client, placerId, target.id);
    // ALL colours can be anonymous (+25% fee)
    // Auto-anonymous for green/blue/orange/purple (relationship-based)
    // Red can optionally be anonymous too
    const isAnonymous = colour !== "red" && colour !== "black";
    const serviceFee  = Math.ceil(amount * 0.50);           // 50% service fee (burned)
    const subtotal    = amount + serviceFee;                  // bounty + service fee
    const anonFee     = isAnonymous
      ? Math.ceil(subtotal * ANON_FEE_PCT)                   // 25% of subtotal
      : 0;
    const totalCost   = BigInt(subtotal) + BigInt(anonFee);  // final total

    // Check placer wallet
    const walletR = await client.query<{ money: string }>(
      `SELECT money::text FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [placerId]
    );
    if (!walletR.rows[0]) throw new NotFoundError("User");
    const wallet = BigInt(walletR.rows[0].money);

    if (wallet < totalCost) {
      throw new InsufficientFundsError(Number(wallet), Number(totalCost));
    }

    // Deduct wallet — MONEY SINK, no escrow, no refund
    const afterR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [placerId, totalCost.toString()]
    );

    await client.query(
      `INSERT INTO bank_transactions
         (user_id, type, amount, balance_before, balance_after, description)
       VALUES ($1, 'item_use', $2, $3, $4, $5)`,
      [placerId, totalCost.toString(), wallet.toString(),
       afterR.rows[0]!.money,
       `Headhunt placed on ${target.username} ($${amount.toLocaleString()}${isAnonymous ? " + anon fee" : ""})`]
    );

    // Create headhunt
    const expiresAt = new Date(Date.now() + EXPIRY_DAYS * 86400_000);
    const r = await client.query<Headhunt & { amount: string; total_cost: string }>(
      `INSERT INTO headhunts
         (placer_id, target_id, amount, total_cost,
          colour, is_anonymous, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [placerId, target.id, amount, totalCost.toString(),
       colour, isAnonymous, expiresAt]
    );

    // Update lifetime stats
    await client.query(
      `UPDATE users SET headhunts_placed = headhunts_placed + 1, updated_at = NOW()
       WHERE id = $1`,
      [placerId]
    );
    await client.query(
      `UPDATE users SET headhunts_received = headhunts_received + 1, updated_at = NOW()
       WHERE id = $1`,
      [target.id]
    );

    // Notify target
    const targetFbUid = await getTargetFirebaseUid(client, target.id);
    const placerR     = await client.query<{ username: string }>(
      `SELECT username FROM users WHERE id = $1 LIMIT 1`, [placerId]
    );
    const placerName = isAnonymous ? "Anonymous" : (placerR.rows[0]?.username ?? "Someone");

    if (targetFbUid) {
      void Notifications.headhuntPlaced(
        { userId: target.id, firebaseUid: targetFbUid },
        { name: placerName, isAnonymous },
        { amount: amount.toString(), colour }
      );
    }

    logger.info("[Headhunt] Placed", {
      placerId, targetId: target.id, amount, colour, isAnonymous,
    });

    return {
      headhunt:    r.rows[0]!,
      walletMoney: afterR.rows[0]!.money,
      colour,
      totalCost:   totalCost.toString(),
      message:     `Headhunt placed on ${target.username}. ${isAnonymous ? "You are listed as Anonymous." : ""} $${totalCost.toLocaleString()} deducted.`,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// CLAIM HEADHUNT (called by attack system on hospitalization)
// Claims the HIGHEST value active headhunt on target
// ─────────────────────────────────────────────────────────────

export async function claimHeadhunt(
  attackerId: number,
  targetId:   number,
  client:     PoolClient
): Promise<{ claimed: boolean; payout: string; headhuntId: number } | null> {
  // Find highest value active headhunt on target
  // EXCLUDE headhunts placed by the attacker (cannot claim your own bounty)
  const headhuntR = await client.query<{
    id: number; placer_id: number; amount: string;
    is_anonymous: boolean; colour: string;
  }>(
    `SELECT id, placer_id, amount::text, is_anonymous, colour
     FROM headhunts
     WHERE target_id = $1 AND status = 'active' AND expires_at > NOW()
       AND placer_id != $2
     ORDER BY amount DESC
     LIMIT 1
     FOR UPDATE SKIP LOCKED`,
    [targetId, attackerId]
  );

  if (!headhuntR.rows[0]) return null;

  const headhunt = headhuntR.rows[0];
  const payout   = BigInt(headhunt.amount);

  // Pay attacker
  await client.query(
    `UPDATE users SET money = money + $2, updated_at = NOW() WHERE id = $1`,
    [attackerId, payout.toString()]
  );

  await client.query(
    `INSERT INTO bank_transactions
       (user_id, type, amount, balance_before, balance_after, description)
     SELECT id, 'admin_adjust', $2,
            money - $2, money,
            'Headhunt claimed'
     FROM users WHERE id = $1`,
    [attackerId, payout.toString()]
  );

  // Mark headhunt claimed
  await client.query(
    `UPDATE headhunts
     SET status     = 'claimed',
         claimed_by = $2,
         claimed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [headhunt.id, attackerId]
  );

  // Update lifetime stats
  await client.query(
    `UPDATE users SET headhunts_claimed = headhunts_claimed + 1, updated_at = NOW()
     WHERE id = $1`,
    [attackerId]
  );
  await client.query(
    `UPDATE users SET headhunts_survived = headhunts_survived + 1, updated_at = NOW()
     WHERE id = $1`,
    [targetId]
  );

  // Notify attacker (claimer)
  const attackerFb = await getPlacerFirebaseUid(client, attackerId);
  const targetR    = await client.query<{ username: string }>(
    `SELECT username FROM users WHERE id = $1 LIMIT 1`, [targetId]
  );
  if (attackerFb && targetR.rows[0]) {
    void Notifications.headhuntClaimed(
      { userId: attackerId, firebaseUid: attackerFb },
      { username: targetR.rows[0].username },
      payout.toString()
    );
  }

  // Notify placer
  const placerFb = await getPlacerFirebaseUid(client, headhunt.placer_id);
  if (placerFb) {
    void Notifications.headhuntPlacerNotified(
      { userId: headhunt.placer_id, firebaseUid: placerFb },
      { username: targetR.rows[0]?.username ?? "your target" }
    );
  }

  // Notify target — "You survived" (they were hospitalized so they lost)
  const targetFb = await getTargetFirebaseUid(client, targetId);
  if (targetFb) {
    void Notifications.headhuntTargetClaimed(
      { userId: targetId, firebaseUid: targetFb },
      payout.toString()
    );
  }

  logger.info("[Headhunt] Claimed", {
    headhuntId: headhunt.id, attackerId, targetId, payout: payout.toString(),
  });

  return { claimed: true, payout: payout.toString(), headhuntId: headhunt.id };
}

// ─────────────────────────────────────────────────────────────
// REVEAL ANONYMOUS HEADHUNT PLACER (church)
// ─────────────────────────────────────────────────────────────

export async function revealHeadhuntPlacer(
  userId:      number,
  headhuntId:  number
): Promise<{
  succeeded:   boolean;
  placerName:  string | null;
  walletMoney: string;
  amountPaid:  string;
}> {
  return withTransaction(async (client) => {
    // Load headhunt
    const hR = await client.query<{
      id: number; target_id: number; placer_id: number;
      is_anonymous: boolean; total_cost: string;
      revealed: boolean; status: string;
    }>(
      `SELECT id, target_id, placer_id, is_anonymous,
              total_cost::text, revealed, status
       FROM headhunts WHERE id = $1 FOR UPDATE`,
      [headhuntId]
    );
    if (!hR.rows[0]) throw new NotFoundError("Headhunt");
    const h = hR.rows[0];

    if (h.target_id !== userId) {
      throw new ValidationError("This headhunt is not on you.");
    }
    if (!h.is_anonymous) {
      // Already public — get placer name free
      const pR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`, [h.placer_id]
      );
      return {
        succeeded:   true,
        placerName:  pR.rows[0]?.username ?? null,
        walletMoney: "0",
        amountPaid:  "0",
      };
    }
    if (h.revealed) {
      const pR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`, [h.placer_id]
      );
      return {
        succeeded:   true,
        placerName:  pR.rows[0]?.username ?? null,
        walletMoney: "0",
        amountPaid:  "0",
      };
    }
    if (h.status !== "active") {
      throw new ValidationError("This headhunt is no longer active.");
    }

    // Cost = 50% of total_cost
    const revealCost = BigInt(Math.ceil(Number(h.total_cost) * REVEAL_COST_PCT));

    const walletR = await client.query<{ money: string }>(
      `SELECT money::text FROM users WHERE id = $1 LIMIT 1`, [userId]
    );
    const wallet = BigInt(walletR.rows[0]?.money ?? "0");
    if (wallet < revealCost) {
      throw new InsufficientFundsError(Number(wallet), Number(revealCost));
    }

    // Deduct cost
    const afterR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, revealCost.toString()]
    );

    // Log the reveal attempt
    const succeeded = Math.random() < REVEAL_CHANCE;
    await client.query(
      `INSERT INTO headhunt_reveals
         (user_id, headhunt_id, amount_paid, succeeded)
       VALUES ($1,$2,$3,$4)`,
      [userId, headhuntId, revealCost.toString(), succeeded]
    );

    let placerName: string | null = null;

    if (succeeded) {
      // Mark headhunt as revealed
      await client.query(
        `UPDATE headhunts SET revealed = TRUE, revealed_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [headhuntId]
      );
      const pR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`, [h.placer_id]
      );
      placerName = pR.rows[0]?.username ?? null;
    }

    logger.info("[Headhunt] Reveal attempt", {
      userId, headhuntId, revealCost: revealCost.toString(), succeeded,
    });

    return {
      succeeded,
      placerName,
      walletMoney: afterR.rows[0]!.money,
      amountPaid:  revealCost.toString(),
    };
  });
}

// ─────────────────────────────────────────────────────────────
// GET HEADHUNTS ON ME
// ─────────────────────────────────────────────────────────────

export async function getHeadhuntsOnMe(userId: number): Promise<{
  headhunts:  unknown[];
  totalValue: string;
  count:      number;
}> {
  const r = await pool.query(
    `SELECT
       h.id, h.amount::text, h.total_cost::text,
       h.colour, h.is_anonymous, h.revealed,
       h.expires_at, h.created_at,
       CASE
         WHEN h.is_anonymous AND NOT h.revealed THEN 'Anonymous'
         ELSE u.username
       END AS placer_name,
       h.npc_name,
       h.is_npc
     FROM headhunts h
     JOIN users u ON u.id = h.placer_id
     WHERE h.target_id = $1 AND h.status = 'active' AND h.expires_at > NOW()
     ORDER BY h.amount DESC`,
    [userId]
  );

  const totalValue = r.rows.reduce(
    (sum, row) => sum + BigInt((row as { amount: string }).amount),
    0n
  );

  return {
    headhunts:  r.rows,
    totalValue: totalValue.toString(),
    count:      r.rows.length,
  };
}

// ─────────────────────────────────────────────────────────────
// GET MY PLACED HEADHUNTS
// ─────────────────────────────────────────────────────────────

export async function getMyHeadhunts(userId: number): Promise<{
  active:   unknown[];
  history:  unknown[];
}> {
  const [activeR, historyR] = await Promise.all([
    pool.query(
      `SELECT h.id, h.amount::text, h.total_cost::text,
              h.colour, h.is_anonymous, h.expires_at, h.created_at,
              u.username AS target_name
       FROM headhunts h
       JOIN users u ON u.id = h.target_id
       WHERE h.placer_id = $1 AND h.status = 'active'
       ORDER BY h.created_at DESC`,
      [userId]
    ),
    pool.query(
      `SELECT h.id, h.amount::text, h.total_cost::text,
              h.colour, h.status, h.claimed_at, h.expires_at,
              u.username AS target_name
       FROM headhunts h
       JOIN users u ON u.id = h.target_id
       WHERE h.placer_id = $1 AND h.status != 'active'
       ORDER BY h.updated_at DESC
       LIMIT 20`,
      [userId]
    ),
  ]);

  return {
    active:  activeR.rows,
    history: historyR.rows,
  };
}

// ─────────────────────────────────────────────────────────────
// BOARD 1 — PUBLIC RED BOARD
// Only red headhunts, publicly visible
// ─────────────────────────────────────────────────────────────

export async function getPublicBoard(
  limit  = 20,
  offset = 0
): Promise<{ headhunts: unknown[]; total: number }> {
  const [countR, rowsR] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM headhunts
       WHERE colour = 'red' AND status = 'active' AND expires_at > NOW()`
    ),
    pool.query(
      `SELECT
         h.id, h.amount::text, h.total_cost::text,
         h.expires_at, h.created_at,
         u_placer.username  AS placer_name,
         u_target.username  AS target_name,
         u_target.level     AS target_level
       FROM headhunts h
       JOIN users u_placer ON u_placer.id = h.placer_id
       JOIN users u_target ON u_target.id = h.target_id
       WHERE h.colour = 'red'
         AND h.status = 'active'
         AND h.expires_at > NOW()
       ORDER BY h.amount DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
  ]);

  return {
    headhunts: rowsR.rows,
    total:     countR.rows[0]?.total ?? 0,
  };
}

// ─────────────────────────────────────────────────────────────
// BOARD 2 — UNDERWORLD BOARD (personal)
// Shows headhunts on friends, faction, + NPC/black
// ─────────────────────────────────────────────────────────────

/**
 * Personal Headhunt Board
 * Shows headhunts where target is someone YOU have a relationship with:
 *   🟢 Target is your FRIEND
 *   🔴 Target is your ENEMY (shown as orange context)
 *   🎯 Target is your TARGET (shown as purple context)
 *   🔵 Target is your GANG member
 *   ⚫ NPC headhunts
 * Excludes headhunts YOU placed (you know about those already)
 */
export async function getUnderworldBoard(
  userId: number,
  limit  = 50
): Promise<{ headhunts: unknown[] }> {
  const r = await pool.query(
    `SELECT
       h.id, h.amount::text, h.total_cost::text,
       h.colour, h.is_anonymous, h.is_npc, h.npc_name,
       h.expires_at, h.created_at,
       CASE
         WHEN h.is_anonymous AND NOT h.revealed THEN 'Anonymous'
         ELSE u_placer.username
       END AS placer_name,
       u_target.username AS target_name,
       u_target.level    AS target_level,
       CASE
         WHEN h.is_npc THEN 'npc'
         WHEN EXISTS (
           SELECT 1 FROM player_relationships pr
           WHERE pr.user_id = $1 AND pr.target_id = h.target_id AND pr.type = 'enemy'
         ) THEN 'enemy'
         WHEN EXISTS (
           SELECT 1 FROM player_relationships pr
           WHERE pr.user_id = $1 AND pr.target_id = h.target_id AND pr.type = 'target'
         ) THEN 'target'
         WHEN EXISTS (
           SELECT 1 FROM player_relationships pr
           WHERE pr.user_id = $1 AND pr.target_id = h.target_id AND pr.type = 'friend'
         ) THEN 'friend'
         WHEN EXISTS (
           SELECT 1 FROM gang_members gm1
           JOIN gang_members gm2 ON gm1.gang_id = gm2.gang_id
           WHERE gm1.user_id = $1 AND gm2.user_id = h.target_id
         ) THEN 'faction'
         ELSE 'other'
       END AS relationship
     FROM headhunts h
     JOIN users u_placer ON u_placer.id = h.placer_id
     JOIN users u_target ON u_target.id = h.target_id
     WHERE h.status = 'active'
       AND h.expires_at > NOW()
       AND h.placer_id != $1
       AND (
         h.is_npc
         OR EXISTS (
           SELECT 1 FROM player_relationships pr
           WHERE pr.user_id = $1 AND pr.target_id = h.target_id
         )
         OR EXISTS (
           SELECT 1 FROM gang_members gm1
           JOIN gang_members gm2 ON gm1.gang_id = gm2.gang_id
           WHERE gm1.user_id = $1 AND gm2.user_id = h.target_id
         )
       )
     ORDER BY h.amount DESC
     LIMIT $2`,
    [userId, limit]
  );

  return { headhunts: r.rows };
}

// ─────────────────────────────────────────────────────────────
// PROCESS EXPIRED HEADHUNTS (game tick)
// No refund — pure money sink
// ─────────────────────────────────────────────────────────────

export async function processExpiredHeadhunts(): Promise<{ expired: number }> {
  const r = await pool.query<{
    id: number; placer_id: number; target_id: number; amount: string;
  }>(
    `UPDATE headhunts SET status = 'expired', updated_at = NOW()
     WHERE status = 'active' AND expires_at <= NOW()
     RETURNING id, placer_id, target_id, amount::text`
  );

  const expired = r.rowCount ?? 0;

  if (expired > 0) {
    // Send notifications for each expired headhunt
    for (const h of r.rows) {
      try {
        const [placerR, targetR] = await Promise.all([
          pool.query<{ firebase_uid: string; username: string }>(
            `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
            [h.placer_id]
          ),
          pool.query<{ firebase_uid: string; username: string }>(
            `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
            [h.target_id]
          ),
        ]);

        if (placerR.rows[0]) {
          void Notifications.headhuntExpiredPlacer(
            { userId: h.placer_id, firebaseUid: placerR.rows[0].firebase_uid },
            { username: targetR.rows[0]?.username ?? "your target" }
          );
        }
        if (targetR.rows[0]) {
          void Notifications.headhuntSurvived(
            { userId: h.target_id, firebaseUid: targetR.rows[0].firebase_uid }
          );
        }
      } catch { /* non-fatal */ }
    }

    logger.info("[Headhunt] Expired", { count: expired });
  }

  return { expired };
}

// ─────────────────────────────────────────────────────────────
// NPC HEADHUNT (mission system places these)
// ─────────────────────────────────────────────────────────────

export async function placeNpcHeadhunt(
  targetId:  number,
  amount:    number,
  npcName:   string,
  missionId: number
): Promise<Headhunt> {
  const expiresAt = new Date(Date.now() + EXPIRY_DAYS * 86400_000);

  const r = await pool.query<Headhunt>(
    `INSERT INTO headhunts
       (placer_id, target_id, amount, total_cost,
        colour, is_anonymous, is_npc, npc_name, mission_id, expires_at)
     VALUES (
       (SELECT id FROM users WHERE is_admin = TRUE LIMIT 1),
       $1, $2, $2, 'black', FALSE, TRUE, $3, $4, $5
     )
     RETURNING *`,
    [targetId, amount, npcName, missionId, expiresAt]
  );

  await pool.query(
    `UPDATE users SET headhunts_received = headhunts_received + 1 WHERE id = $1`,
    [targetId]
  );

  logger.info("[Headhunt] NPC placed", { targetId, amount, npcName, missionId });
  return r.rows[0]!;
}

// ─────────────────────────────────────────────────────────────
// GET HEADHUNT STATS FOR PROFILE
// ─────────────────────────────────────────────────────────────

export async function getHeadhuntStats(userId: number): Promise<{
  placed:   number;
  received: number;
  claimed:  number;
  survived: number;
  active:   { count: number; totalValue: string };
}> {
  const [statsR, activeR] = await Promise.all([
    pool.query<{
      headhunts_placed:   number;
      headhunts_received: number;
      headhunts_claimed:  number;
      headhunts_survived: number;
    }>(
      `SELECT headhunts_placed, headhunts_received,
              headhunts_claimed, headhunts_survived
       FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    ),
    pool.query<{ count: number; total: string }>(
      `SELECT COUNT(*)::int AS count,
              COALESCE(SUM(amount), 0)::text AS total
       FROM headhunts
       WHERE target_id = $1 AND status = 'active' AND expires_at > NOW()`,
      [userId]
    ),
  ]);

  const s = statsR.rows[0]!;
  const a = activeR.rows[0]!;

  return {
    placed:   s.headhunts_placed,
    received: s.headhunts_received,
    claimed:  s.headhunts_claimed,
    survived: s.headhunts_survived,
    active: {
      count:      a.count,
      totalValue: a.total,
    },
  };
}
