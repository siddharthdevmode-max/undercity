/**
 * Gym Service — Undercity stat training system.
 *
 * Gym tiers: 1=Bronze, 2=Silver, 3=Diamond, 4=Platinum, 5=Special
 * 10 gyms per tier = 40 standard + 10 special = 50 total
 *
 * Gain formula:
 * - Base gain is random within tier range
 * - Multiplied by gym's gain_multiplier
 * - Higher current stats = higher absolute gains (exponential feel)
 * - Special stat gyms give bonus multiplier for their stat only
 *
 * Blueprint §6.3 — all stat mutations are atomic transactions
 */

import { pool, withTransaction } from "../config/database";
import { ValidationError, NotFoundError } from "../utils/errors";
import { randomInt } from "crypto";

const STAT_COLUMNS = {
  strength: "strength",
  speed: "speed",
  defense: "defense",
  dexterity: "dexterity",
} as const;

type StatKey = keyof typeof STAT_COLUMNS;
const STATS = Object.keys(STAT_COLUMNS) as StatKey[];

// Base energy cost per training session (overridden by gym.energy_per_train)
const DEFAULT_ENERGY_COST = 10;

// Tier base gain ranges (before multiplier)
const TIER_BASE_GAINS: Record<number, [number, number]> = {
  1: [1, 3], // Bronze
  2: [3, 8], // Silver
  3: [8, 20], // Diamond
  4: [20, 60], // Platinum
  5: [60, 200], // Special
};

/**
 * Calculate stat gain for a training session.
 *
 * Formula: gain = floor(base * gym_multiplier * stat_scale * special_bonus)
 *
 * stat_scale uses logarithmic growth: 1 + ln(1 + stat/10000) * 0.5
 * This creates accelerating gains that hit ~100M in 2.5 years
 * for a dedicated player (40 sessions/day, upgrading gyms).
 *
 * Perks (education, gang, merits, happiness) are NOT applied here —
 * they will be applied as a multiplier on top when those systems
 * are built. This function is the BASE gain only.
 */
function calcGain(
  tier: number,
  multiplier: number,
  currentStat: bigint,
  isSpecialStatMatch: boolean,
  energySpent: number = 10,
): number {
  const [min, max] = TIER_BASE_GAINS[tier] ?? [1, 3];
  const base = randomInt(min, max + 1);

  // Energy scaling: spending more energy per session = proportionally more gain
  const energyScale = energySpent / 5;

  // Logarithmic stat scaling: accelerates with current stat level
  // At 0:     1.00x
  // At 10K:   1.35x
  // At 1M:    2.80x
  // At 10M:   3.95x
  // At 100M:  5.10x
  // At 1B:    5.75x
  const statNum = Number(currentStat);
  const statScale = statNum > 0 ? 1 + Math.log(1 + statNum / 10_000) * 0.5 : 1;

  // Special stat gyms give 3x multiplier for their matching stat
  const specialBonus = isSpecialStatMatch ? 3.0 : 1.0;

  const total = Math.floor(base * energyScale * multiplier * statScale * specialBonus);
  return Math.max(1, total);
}

/**
 * Get all gyms a user is subscribed to.
 */
export async function getSubscribedGyms(userId: number) {
  const result = await pool.query(
    `SELECT g.id, g.name, g.tier, g.tier_name, g.gym_number,
            g.energy_per_train, g.subscription_cost, g.gain_multiplier,
            g.special_stat, g.invite_only, g.is_abroad,
            gs.active, gs.energy_spent, gs.subscribed_at, gs.expires_at
     FROM gym_subscriptions gs
     JOIN gyms g ON g.id = gs.gym_id
     WHERE gs.user_id = $1 AND gs.active = TRUE
     ORDER BY g.tier DESC, g.gym_number ASC`,
    [userId],
  );
  return result.rows;
}

/**
 * Get all available gyms (not invite-only, or user is invited).
 */
export async function getAvailableGyms(userId: number) {
  const result = await pool.query(
    `SELECT g.id, g.name, g.tier, g.tier_name, g.gym_number,
            g.energy_per_train, g.subscription_cost, g.gain_multiplier,
            g.special_stat, g.invite_only, g.is_abroad,
            CASE WHEN gs.id IS NOT NULL THEN TRUE ELSE FALSE END as subscribed
     FROM gyms g
     LEFT JOIN gym_subscriptions gs 
       ON gs.gym_id = g.id AND gs.user_id = $1 AND gs.active = TRUE
     WHERE g.is_active = TRUE
       AND (g.invite_only = FALSE OR gs.id IS NOT NULL)
     ORDER BY g.tier ASC, g.gym_number ASC`,
    [userId],
  );
  return result.rows;
}

/**
 * Subscribe a user to a gym.
 * Validates stat requirements (energy_threshold) for special gyms.
 */
export async function subscribeToGym(
  userId: number,
  gymId: number,
): Promise<{ message: string; gym: Record<string, unknown> }> {
  return withTransaction(async (client) => {
    // Get gym
    const gymR = await client.query(`SELECT * FROM gyms WHERE id = $1 AND is_active = TRUE`, [
      gymId,
    ]);
    if (gymR.rows.length === 0) throw new NotFoundError("Gym");

    const gym = gymR.rows[0] as {
      id: number;
      tier: number;
      tier_name: string;
      special_stat: string | null;
      invite_only: boolean;
      energy_threshold: number;
      stat_threshold: bigint | number;
      subscription_cost: bigint;
      energy_per_train: number;
    };

    if (gym.invite_only) {
      throw new ValidationError("This gym is invite-only. You cannot subscribe directly.");
    }

    // The Nexus (gym 49) — requires owning any 48 gyms
    if (gym.id === 49) {
      const ownedCount = await client.query(
        `SELECT COUNT(*) as count
         FROM gym_subscriptions
         WHERE user_id = $1 AND active = TRUE`,
        [userId],
      );
      const count = Number((ownedCount.rows[0] as { count: string }).count);
      if (count < 48) {
        throw new ValidationError(
          `The Nexus requires owning 48 gym memberships. You own ${count}.`,
        );
      }
    }

    // Get user stats + money
    const userR = await client.query(
      `SELECT id, money, strength, speed, defense, dexterity
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const user = userR.rows[0] as {
      id: number;
      money: bigint;
      strength: bigint;
      speed: bigint;
      defense: bigint;
      dexterity: bigint;
    };

    // Check stat threshold for special gyms (tier 5)
    if (gym.tier === 5 && gym.special_stat && gym.energy_threshold > 0) {
      const statValue = Number(user[gym.special_stat as StatKey]);
      if (statValue < gym.energy_threshold) {
        throw new ValidationError(
          `This gym requires ${gym.energy_threshold.toLocaleString()} ${gym.special_stat}. ` +
            `You have ${statValue.toLocaleString()}.`,
        );
      }
    }

    // Check cost
    if (BigInt(user.money) < gym.subscription_cost) {
      throw new ValidationError(
        `Insufficient funds. Subscription costs $${Number(gym.subscription_cost).toLocaleString()}.`,
      );
    }

    // Check not already subscribed
    const existing = await client.query(
      `SELECT id FROM gym_subscriptions
       WHERE user_id = $1 AND gym_id = $2 AND active = TRUE`,
      [userId, gymId],
    );
    if (existing.rows.length > 0) {
      throw new ValidationError("You are already subscribed to this gym.");
    }

    // Deduct cost + create subscription
    await client.query(`UPDATE users SET money = money - $2, updated_at = NOW() WHERE id = $1`, [
      userId,
      gym.subscription_cost,
    ]);

    await client.query(
      `INSERT INTO gym_subscriptions (user_id, gym_id, active, energy_spent)
       VALUES ($1, $2, TRUE, 0)
       RETURNING *`,
      [userId, gymId],
    );

    return {
      message: `Subscribed to ${gym.tier_name} gym #${gymR.rows[0].gym_number}`,
      gym: gymR.rows[0] as Record<string, unknown>,
    };
  });
}

/**
 * Train at a gym.
 * Uses the gym's multiplier and the user's current stat level.
 */
export async function train(
  userId: number,
  gymId: number,
  stat: string,
): Promise<{
  stat: string;
  gained: number;
  newValue: bigint;
  energy: number;
  gym: string;
  tier: string;
}> {
  if (!STATS.includes(stat as StatKey)) {
    throw new ValidationError(`Invalid stat. Choose: ${STATS.join(", ")}`);
  }

  return withTransaction(async (client) => {
    // Verify subscription
    const subR = await client.query(
      `SELECT gs.*, g.tier, g.tier_name, g.name, g.energy_per_train,
              g.gain_multiplier, g.special_stat, g.is_abroad
       FROM gym_subscriptions gs
       JOIN gyms g ON g.id = gs.gym_id
       WHERE gs.user_id = $1 AND gs.gym_id = $2 AND gs.active = TRUE`,
      [userId, gymId],
    );
    if (subR.rows.length === 0) {
      throw new ValidationError("You are not subscribed to this gym.");
    }

    const sub = subR.rows[0] as {
      tier: number;
      tier_name: string;
      name: string;
      energy_per_train: number;
      gain_multiplier: number;
      special_stat: string | null;
      is_abroad: boolean;
    };

    // Get user
    const userR = await client.query(
      `SELECT id, energy, strength, speed, defense, dexterity
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const user = userR.rows[0] as {
      id: number;
      energy: number;
      strength: bigint;
      speed: bigint;
      defense: bigint;
      dexterity: bigint;
    };

    const energyCost = sub.energy_per_train || DEFAULT_ENERGY_COST;

    if (user.energy < energyCost) {
      throw new ValidationError(
        `Need ${energyCost} energy to train here. You have ${user.energy}.`,
      );
    }

    // For special stat gyms — only train the matching stat
    if (sub.special_stat && sub.special_stat !== stat) {
      throw new ValidationError(`This gym only trains ${sub.special_stat}. Switch to that stat.`);
    }

    const currentStat = user[stat as StatKey] as bigint;
    const isSpecialMatch = sub.special_stat === stat;

    const gained = calcGain(
      sub.tier,
      Number(sub.gain_multiplier),
      currentStat,
      isSpecialMatch,
      energyCost,
    );

    const newValue = currentStat + BigInt(gained);

    // Update stat + energy + subscription energy_spent
    await client.query(
      `UPDATE users
       SET ${stat} = $2, energy = energy - $3, updated_at = NOW()
       WHERE id = $1`,
      [userId, newValue, energyCost],
    );

    await client.query(
      `UPDATE gym_subscriptions
       SET energy_spent = energy_spent + $2
       WHERE user_id = $1 AND gym_id = $3`,
      [userId, energyCost, gymId],
    );

    return {
      stat,
      gained,
      newValue,
      energy: user.energy - energyCost,
      gym: sub.name,
      tier: sub.tier_name,
    };
  });
}

/**
 * Get a user's current stats.
 */
export async function getStats(userId: number) {
  const result = await pool.query(
    `SELECT strength, speed, defense, dexterity, energy, max_energy
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  if (result.rows.length === 0) throw new NotFoundError("User");
  return result.rows[0];
}
