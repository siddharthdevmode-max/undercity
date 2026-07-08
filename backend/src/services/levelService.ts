/**
 * Level Service — Undercity player progression.
 *
 * Formula: xp_for_level(n) = floor(250 * n^2.5)
 * Display level: min(100, calcLevel(total_xp))
 * True level: calcLevel(total_xp) — uncapped, leaderboard only
 *
 * XP comes from everything: crimes, attacks, gym, jobs, casino, travel, missions
 * True level does NOT make you stronger. Only battle stats do.
 */

import { pool } from "../config/database";
import { logger } from "../utils/logger";
import { checkReferralMilestones } from "./referralService";

// ── Constants ─────────────────────────────────────────────────

const XP_MULTIPLIER = 250;
const XP_EXPONENT = 2.5;
const DISPLAY_CAP = 100;

// ── XP Required Per Level ─────────────────────────────────────

export function xpForLevel(level: number): number {
  if (level <= 0) return 0;
  return Math.floor(XP_MULTIPLIER * Math.pow(level, XP_EXPONENT));
}

// ── Calculate Level From XP ───────────────────────────────────

export function calcLevel(totalXp: number): number {
  if (totalXp <= 0) return 1;
  // Inverse: level = (totalXp / 250) ^ (1/2.5)
  const raw = Math.pow(totalXp / XP_MULTIPLIER, 1 / XP_EXPONENT);
  return Math.max(1, Math.floor(raw));
}

export function calcDisplayLevel(totalXp: number): number {
  return Math.min(DISPLAY_CAP, calcLevel(totalXp));
}

// ── Level Progress % ──────────────────────────────────────────

export function calcLevelProgress(totalXp: number): {
  level: number;
  displayLevel: number;
  currentXp: number;
  nextLevelXp: number;
  progress: number; // 0-100%
} {
  const trueLevel = calcLevel(totalXp);
  const displayLevel = Math.min(DISPLAY_CAP, trueLevel);
  const currentLevelXp = xpForLevel(trueLevel);
  const nextLevelXp = xpForLevel(trueLevel + 1);
  const range = nextLevelXp - currentLevelXp;
  const progress =
    range > 0
      ? Math.min(100, Math.max(0, Math.round(((totalXp - currentLevelXp) / range) * 100)))
      : 100;

  return { level: trueLevel, displayLevel, currentXp: totalXp, nextLevelXp, progress };
}

// ── Grant XP ──────────────────────────────────────────────────

export type XpSource =
  | "crime"
  | "attack"
  | "gang_war"
  | "gym"
  | "job"
  | "casino"
  | "travel"
  | "mission"
  | "other";

export async function grantXp(
  userId: number,
  amount: number,
  source: XpSource,
): Promise<{
  totalXp: number;
  oldLevel: number;
  newLevel: number;
  displayLevel: number;
  leveledUp: boolean;
}> {
  if (amount <= 0)
    return {
      totalXp: 0,
      oldLevel: 1,
      newLevel: 1,
      displayLevel: 1,
      leveledUp: false,
    };

  // Get current XP + level
  const userR = await pool.query<{ total_xp: string; level: number }>(
    `SELECT total_xp::text, level FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [userId],
  );

  if (userR.rows.length === 0) {
    return { totalXp: 0, oldLevel: 1, newLevel: 1, displayLevel: 1, leveledUp: false };
  }

  const oldXp = Number(userR.rows[0]!.total_xp);
  const oldLevel = calcLevel(oldXp);
  const newXp = oldXp + amount;
  const newLevel = calcLevel(newXp);
  const displayLevel = calcDisplayLevel(newXp);

  // Update XP + level in DB
  await pool.query(
    `UPDATE users
     SET total_xp = $2,
         level    = $3,
         updated_at = NOW()
     WHERE id = $1`,
    [userId, newXp, displayLevel],
  );

  const leveledUp = newLevel > oldLevel;

  if (leveledUp) {
    logger.info("[Level] Player leveled up", {
      userId,
      oldLevel,
      newLevel,
      displayLevel,
      source,
      totalXp: newXp,
    });

    // ── REFERRAL HOOK ──────────────────────────────────────
    // This is THE hook that makes referral milestones work.
    // When player reaches level 20, referrer gets 28 days citizen.
    await checkReferralMilestones(userId, displayLevel);
  }

  return { totalXp: newXp, oldLevel, newLevel, displayLevel, leveledUp };
}

// ── Get Player Level Info ─────────────────────────────────────

export async function getLevelInfo(userId: number): Promise<{
  level: number;
  displayLevel: number;
  totalXp: number;
  nextLevelXp: number;
  progress: number;
}> {
  const r = await pool.query<{ total_xp: string }>(
    `SELECT total_xp::text FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [userId],
  );

  const totalXp = Number(r.rows[0]?.total_xp ?? 0);
  const info = calcLevelProgress(totalXp);

  return {
    level: info.level,
    displayLevel: info.displayLevel,
    totalXp: info.currentXp,
    nextLevelXp: info.nextLevelXp,
    progress: info.progress,
  };
}
