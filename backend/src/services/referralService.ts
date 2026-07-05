/**
 * Referral Service — Undercity referral system.
 *
 * Referral code lives on users.referral_code (permanent per account).
 * Referrer gets tier status when referred player hits level milestones.
 * No cash bonuses. No rewards for the referred player.
 * No merit badges (prevents multi-accounting).
 */

import { pool, withTransaction } from "../config/database";
import { ValidationError, ConflictError } from "../utils/errors";
import { logger } from "../utils/logger";

// ── Milestone definitions ─────────────────────────────────────
interface MilestoneDef {
  level: number;
  rewardType: "citizen" | "contributor";
  rewardDays: number;
}

const MILESTONES: MilestoneDef[] = [];

// Levels 5-60: citizen status (every 5 levels)
for (let lvl = 5; lvl <= 60; lvl += 5) {
  MILESTONES.push({ level: lvl, rewardType: "citizen", rewardDays: 7 });
}

// Levels 65-100: contributor status (every 5 levels)
for (let lvl = 65; lvl <= 100; lvl += 5) {
  MILESTONES.push({ level: lvl, rewardType: "contributor", rewardDays: 7 });
}

// ── Apply referral code at registration ───────────────────────
export async function applyReferralCode(
  newUserId: number,
  code: string,
): Promise<{ applied: boolean; message: string }> {
  return withTransaction(async (client) => {
    const normalizedCode = code.trim().toUpperCase();

    if (normalizedCode.length < 4 || normalizedCode.length > 20) {
      throw new ValidationError("Invalid referral code");
    }

    // Find referrer by their users.referral_code
    const referrerR = await client.query<{ id: number; username: string }>(
      `SELECT id, username FROM users
       WHERE referral_code = $1
         AND deleted_at IS NULL
       LIMIT 1`,
      [normalizedCode],
    );

    if (referrerR.rows.length === 0) {
      throw new ValidationError("Invalid referral code");
    }

    const referrer = referrerR.rows[0]!;

    // Cannot refer yourself
    if (referrer.id === newUserId) {
      throw new ValidationError("You cannot refer yourself");
    }

    // Check not already referred
    const existingRef = await client.query(
      `SELECT id FROM referrals WHERE referred_id = $1 LIMIT 1`,
      [newUserId],
    );
    if (existingRef.rows.length > 0) {
      throw new ConflictError("Referral code already applied");
    }

    // Record referral
    await client.query(
      `INSERT INTO referrals
         (referrer_id, referred_id, referral_code, reward_given)
       VALUES ($1, $2, $3, TRUE)`,
      [referrer.id, newUserId, normalizedCode],
    );

    logger.info("[Referral] Code applied", {
      referrer: referrer.username,
      newUserId,
    });

    // No cash bonus. Rewards come at level milestones.
    return {
      applied: true,
      message: `Referral from ${referrer.username} recorded. They will receive rewards as you progress.`,
    };
  });
}

// ── Check and grant milestone rewards on level-up ─────────────
export async function checkReferralMilestones(playerId: number, newLevel: number): Promise<void> {
  try {
    // Find referral where this player is the referred
    const refR = await pool.query<{
      id: number;
      referrer_id: number;
    }>(
      `SELECT id, referrer_id FROM referrals
       WHERE referred_id = $1
       LIMIT 1`,
      [playerId],
    );

    if (refR.rows.length === 0) return; // Not referred by anyone

    const referral = refR.rows[0]!;

    // Find applicable milestones for this level
    const applicableMilestones = MILESTONES.filter((m) => m.level <= newLevel);

    if (applicableMilestones.length === 0) return;

    for (const milestone of applicableMilestones) {
      // Check if already granted
      const exists = await pool.query(
        `SELECT id FROM referral_milestones
         WHERE referral_id = $1 AND level_reached = $2
         LIMIT 1`,
        [referral.id, milestone.level],
      );

      if (exists.rows.length > 0) continue; // Already granted

      // Grant the reward
      await pool.query(
        `INSERT INTO referral_milestones
           (referral_id, referrer_id, referred_id, level_reached, reward_type, reward_days)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          referral.id,
          referral.referrer_id,
          playerId,
          milestone.level,
          milestone.rewardType,
          milestone.rewardDays,
        ],
      );

      // Extend referrer's tier status
      const tierValue = milestone.rewardType === "citizen" ? "citizen" : "contributor";

      await pool.query(
        `UPDATE users
         SET user_tier = CASE
               WHEN user_tier = 'contributor' THEN 'contributor'
               ELSE $2
             END,
             tier_expires_at = CASE
               WHEN tier_expires_at IS NULL OR tier_expires_at < NOW()
               THEN NOW() + ($3 || ' days')::interval
               ELSE tier_expires_at + ($3 || ' days')::interval
             END,
             updated_at = NOW()
         WHERE id = $1`,
        [referral.referrer_id, tierValue, milestone.rewardDays],
      );

      logger.info("[Referral] Milestone reward granted", {
        referrerId: referral.referrer_id,
        referredId: playerId,
        level: milestone.level,
        reward: `${milestone.rewardDays} days ${milestone.rewardType}`,
      });
    }
  } catch (err) {
    // Referral rewards should never crash the game
    logger.error("[Referral] Milestone check failed", {
      playerId,
      newLevel,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ── Get referral stats for a user ─────────────────────────────
export async function getReferralStats(userId: number): Promise<{
  referralCode: string | null;
  totalReferrals: number;
  milestonesGranted: number;
  totalCitizenDays: number;
  totalContributorDays: number;
  referrals: Array<{
    username: string;
    level: number;
    joinedAt: string;
    lastMilestone: number | null;
  }>;
}> {
  const [codeR, refsR, milestonesR] = await Promise.all([
    // Get user's referral code
    pool.query<{ referral_code: string }>(`SELECT referral_code FROM users WHERE id = $1 LIMIT 1`, [
      userId,
    ]),
    // Get referred players
    pool.query<{
      username: string;
      level: number;
      created_at: string;
      referred_id: number;
    }>(
      `SELECT u.username, u.level, u.created_at, r.referred_id
       FROM referrals r
       JOIN users u ON u.id = r.referred_id
       WHERE r.referrer_id = $1
       ORDER BY u.created_at DESC`,
      [userId],
    ),
    // Get milestone stats
    pool.query<{
      total: number;
      citizen_days: number;
      contributor_days: number;
    }>(
      `SELECT
         COUNT(*)::int as total,
         COALESCE(SUM(CASE WHEN reward_type = 'citizen' THEN reward_days ELSE 0 END), 0)::int as citizen_days,
         COALESCE(SUM(CASE WHEN reward_type = 'contributor' THEN reward_days ELSE 0 END), 0)::int as contributor_days
       FROM referral_milestones
       WHERE referrer_id = $1`,
      [userId],
    ),
  ]);

  // Get last milestone per referred player
  const referrals = [];
  for (const ref of refsR.rows) {
    const lastM = await pool.query<{ level_reached: number }>(
      `SELECT level_reached FROM referral_milestones
       WHERE referred_id = $1
       ORDER BY level_reached DESC LIMIT 1`,
      [ref.referred_id],
    );

    referrals.push({
      username: ref.username,
      level: ref.level,
      joinedAt: ref.created_at,
      lastMilestone: lastM.rows[0]?.level_reached ?? null,
    });
  }

  const ms = milestonesR.rows[0];

  return {
    referralCode: codeR.rows[0]?.referral_code ?? null,
    totalReferrals: refsR.rows.length,
    milestonesGranted: ms?.total ?? 0,
    totalCitizenDays: ms?.citizen_days ?? 0,
    totalContributorDays: ms?.contributor_days ?? 0,
    referrals,
  };
}

// ── Generate referral code (reads from users table) ───────────
export async function generateReferralCode(userId: number): Promise<string> {
  const r = await pool.query<{ referral_code: string }>(
    `SELECT referral_code FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );
  return r.rows[0]?.referral_code ?? "ERROR";
}
