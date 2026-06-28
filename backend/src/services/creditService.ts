/**
 * creditService.ts
 *
 * Universal credits system for Undercity.
 *
 * Earning:
 *   - Crime specials (one-time discovery)
 *   - Gang wars (participation)
 *   - Gang crimes (participation)
 *   - Black Card purchase → 100 credits
 *   - Contributor purchase → 1000 credits
 *
 * Spending:
 *   - Energy refill (refill to max)
 *   - Nerve refill (refill to max)
 *   - Casino refill (reset daily limit)
 *   - Expand friend slots (+10)
 *   - Expand enemy slots (+10)
 *   - Expand target slots (+10)
 */

import { pool, withTransaction } from "../config/database";
import { PoolClient } from "pg";
import { ValidationError, InsufficientFundsError, NotFoundError } from "../utils/errors";
import { logger } from "../utils/logger";

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export type CreditTxType =
  | "earned_crime"
  | "earned_gang_war"
  | "earned_gang_crime"
  | "earned_purchase"
  | "earned_mission"
  | "spent_energy_refill"
  | "spent_nerve_refill"
  | "spent_casino_refill"
  | "spent_expand_friends"
  | "spent_expand_enemies"
  | "spent_expand_targets"
  | "spent_other"
  | "admin_adjust";

export type SpendAction =
  | "energy_refill"
  | "nerve_refill"
  | "casino_refill"
  | "expand_friends"
  | "expand_enemies"
  | "expand_targets";

interface CreditCost {
  action: string;
  cost: number;
  description: string;
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

async function getUserCredits(
  client: PoolClient,
  userId: number,
): Promise<{
  id: number;
  credits: number;
  max_friends: number;
  max_enemies: number;
  max_targets: number;
  energy: number;
  max_energy: number;
  nerve: number;
  max_nerve: number;
}> {
  const r = await client.query<{
    id: number;
    credits: number;
    max_friends: number;
    max_enemies: number;
    max_targets: number;
    energy: number;
    max_energy: number;
    nerve: number;
    max_nerve: number;
  }>(
    `SELECT id, credits, max_friends, max_enemies, max_targets,
            energy, max_energy, nerve, max_nerve
     FROM users
     WHERE id = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [userId],
  );

  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0];
}

async function getCreditCost(client: PoolClient, action: SpendAction): Promise<CreditCost> {
  const r = await client.query<CreditCost>(
    `SELECT action, cost, description
     FROM credit_costs
     WHERE action = $1
     LIMIT 1`,
    [action],
  );

  if (!r.rows[0]) throw new ValidationError(`Unknown credit action: ${action}`);
  return r.rows[0];
}

async function logCreditTx(
  client: PoolClient,
  userId: number,
  type: CreditTxType,
  amount: number,
  balanceBefore: number,
  balanceAfter: number,
  description?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO credit_transactions
       (user_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, type, amount, balanceBefore, balanceAfter, description ?? null],
  );
}

// ─────────────────────────────────────────────────────────────
// GET CREDITS INFO
// ─────────────────────────────────────────────────────────────

export async function getCreditsInfo(userId: number): Promise<{
  credits: number;
  costs: CreditCost[];
  slots: {
    friends: { current: number; max: number };
    enemies: { current: number; max: number };
    targets: { current: number; max: number };
  };
}> {
  const [userR, costsR, slotsR] = await Promise.all([
    pool.query<{ credits: number; max_friends: number; max_enemies: number; max_targets: number }>(
      `SELECT credits, max_friends, max_enemies, max_targets
       FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [userId],
    ),
    pool.query<CreditCost>(`SELECT action, cost, description FROM credit_costs ORDER BY id`),
    pool.query<{ type: string; count: number }>(
      `SELECT type, COUNT(*)::int AS count
       FROM player_relationships
       WHERE user_id = $1
       GROUP BY type`,
      [userId],
    ),
  ]);

  if (!userR.rows[0]) throw new NotFoundError("User");

  const user = userR.rows[0];
  const slotCounts = new Map(slotsR.rows.map((r) => [r.type, r.count]));

  return {
    credits: user.credits,
    costs: costsR.rows,
    slots: {
      friends: { current: slotCounts.get("friend") ?? 0, max: user.max_friends },
      enemies: { current: slotCounts.get("enemy") ?? 0, max: user.max_enemies },
      targets: { current: slotCounts.get("target") ?? 0, max: user.max_targets },
    },
  };
}

// ─────────────────────────────────────────────────────────────
// GET CREDIT HISTORY
// ─────────────────────────────────────────────────────────────

export async function getCreditHistory(
  userId: number,
  limit: number,
  offset: number,
): Promise<{ transactions: unknown[]; total: number }> {
  const [countR, rowsR] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM credit_transactions WHERE user_id = $1`,
      [userId],
    ),
    pool.query(
      `SELECT id, type, amount, balance_before, balance_after, description, created_at
       FROM credit_transactions
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    ),
  ]);

  return {
    transactions: rowsR.rows,
    total: countR.rows[0]?.total ?? 0,
  };
}

// ─────────────────────────────────────────────────────────────
// SPEND CREDITS
// ─────────────────────────────────────────────────────────────

export async function spendCredits(
  userId: number,
  action: SpendAction,
): Promise<{
  message: string;
  creditsRemaining: number;
  cost: number;
}> {
  return withTransaction(async (client) => {
    const user = await getUserCredits(client, userId);
    const costConfig = await getCreditCost(client, action);

    if (user.credits < costConfig.cost) {
      throw new InsufficientFundsError(user.credits, costConfig.cost);
    }

    const balanceBefore = user.credits;
    let txType: CreditTxType;
    let description: string;

    switch (action) {
      case "energy_refill": {
        if (user.energy >= user.max_energy) {
          throw new ValidationError("Energy is already at maximum.");
        }
        await client.query(
          `UPDATE users SET energy = max_energy, updated_at = NOW() WHERE id = $1`,
          [userId],
        );
        txType = "spent_energy_refill";
        description = `Energy refilled to ${user.max_energy}`;
        break;
      }

      case "nerve_refill": {
        if (user.nerve >= user.max_nerve) {
          throw new ValidationError("Nerve is already at maximum.");
        }
        await client.query(`UPDATE users SET nerve = max_nerve, updated_at = NOW() WHERE id = $1`, [
          userId,
        ]);
        txType = "spent_nerve_refill";
        description = `Nerve refilled to ${user.max_nerve}`;
        break;
      }

      case "casino_refill": {
        // Reset casino daily usage — placeholder for when casino tracks daily limits
        txType = "spent_casino_refill";
        description = "Casino daily limit reset";
        break;
      }

      case "expand_friends": {
        await client.query(
          `UPDATE users SET max_friends = max_friends + 10, updated_at = NOW()
           WHERE id = $1`,
          [userId],
        );
        txType = "spent_expand_friends";
        description = `Friend slots expanded to ${user.max_friends + 10}`;
        break;
      }

      case "expand_enemies": {
        await client.query(
          `UPDATE users SET max_enemies = max_enemies + 10, updated_at = NOW()
           WHERE id = $1`,
          [userId],
        );
        txType = "spent_expand_enemies";
        description = `Enemy slots expanded to ${user.max_enemies + 10}`;
        break;
      }

      case "expand_targets": {
        await client.query(
          `UPDATE users SET max_targets = max_targets + 10, updated_at = NOW()
           WHERE id = $1`,
          [userId],
        );
        txType = "spent_expand_targets";
        description = `Target slots expanded to ${user.max_targets + 10}`;
        break;
      }

      default:
        throw new ValidationError(`Unknown action: ${action}`);
    }

    // Deduct credits
    const afterR = await client.query<{ credits: number }>(
      `UPDATE users SET credits = credits - $2, updated_at = NOW()
       WHERE id = $1
       RETURNING credits`,
      [userId, costConfig.cost],
    );
    const balanceAfter = afterR.rows[0]!.credits;

    // Log transaction
    await logCreditTx(
      client,
      userId,
      txType,
      costConfig.cost,
      balanceBefore,
      balanceAfter,
      description,
    );

    logger.info("[Credits] Spent", {
      userId,
      action,
      cost: costConfig.cost,
      before: balanceBefore,
      after: balanceAfter,
    });

    return {
      message: description,
      creditsRemaining: balanceAfter,
      cost: costConfig.cost,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// EARN CREDITS (called by other services)
// ─────────────────────────────────────────────────────────────

export async function earnCredits(
  userId: number,
  amount: number,
  type: CreditTxType,
  description?: string,
): Promise<{ creditsAfter: number }> {
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const user = await getUserCredits(client, userId);
    const balanceBefore = user.credits;

    const afterR = await client.query<{ credits: number }>(
      `UPDATE users SET credits = credits + $2, updated_at = NOW()
       WHERE id = $1
       RETURNING credits`,
      [userId, amount],
    );
    const balanceAfter = afterR.rows[0]!.credits;

    await logCreditTx(
      client,
      userId,
      type,
      amount,
      balanceBefore,
      balanceAfter,
      description ?? `Earned ${amount} credits`,
    );

    logger.info("[Credits] Earned", {
      userId,
      amount,
      type,
      before: balanceBefore,
      after: balanceAfter,
    });

    return { creditsAfter: balanceAfter };
  });
}

// ─────────────────────────────────────────────────────────────
// ADMIN ADJUST
// ─────────────────────────────────────────────────────────────

export async function adminAdjustCredits(
  userId: number,
  amount: number,
  reason: string,
): Promise<{ creditsAfter: number }> {
  return withTransaction(async (client) => {
    const user = await getUserCredits(client, userId);
    const balanceBefore = user.credits;

    const afterR = await client.query<{ credits: number }>(
      `UPDATE users SET credits = GREATEST(credits + $2, 0), updated_at = NOW()
       WHERE id = $1
       RETURNING credits`,
      [userId, amount],
    );
    const balanceAfter = afterR.rows[0]!.credits;

    await logCreditTx(
      client,
      userId,
      "admin_adjust",
      Math.abs(amount),
      balanceBefore,
      balanceAfter,
      `Admin: ${reason}`,
    );

    logger.info("[Credits] Admin adjust", {
      userId,
      amount,
      reason,
      before: balanceBefore,
      after: balanceAfter,
    });

    return { creditsAfter: balanceAfter };
  });
}
