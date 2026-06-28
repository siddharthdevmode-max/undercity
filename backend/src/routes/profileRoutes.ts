import { Router } from "express";
import { authMeLimiter } from "../middleware/rateLimiter";
import { shortCache } from "../middleware/cacheHeaders";
import { asyncHandler } from "../utils/asyncHandler";
import { pool } from "../config/database";
import { NotFoundError } from "../utils/errors";

const router = Router();

router.get(
  "/:username",
  authMeLimiter,
  shortCache,
  asyncHandler(async (req, res) => {
    const username = req.params["username"] ?? "";

    const userR = await pool.query(
      `SELECT id, username, level, money, credits, nerve, max_nerve, life, max_life,
            energy, max_energy, happiness, created_at, last_seen_at, last_crime_at,
            current_city, is_memorial, memorial_message
     FROM users
     WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [username],
    );
    if (userR.rows.length === 0) throw new NotFoundError("Player");

    const user = userR.rows[0] as { id: number; [key: string]: unknown };

    const [crimeStatsR, topCrimeR, marriageR, pvpStatsR] = await Promise.all([
      // Crime stats
      pool.query(
        `SELECT
         COUNT(*)::int                        AS total_crimes,
         COALESCE(SUM(attempts), 0)::int      AS total_attempts,
         COALESCE(SUM(successes), 0)::int     AS total_successes,
         COALESCE(SUM(failures), 0)::int      AS total_failures,
         COALESCE(SUM(crit_failures), 0)::int AS total_crit_failures
       FROM user_crime_progress WHERE user_id = $1`,
        [user.id],
      ),

      // Top crime
      pool.query(
        `SELECT ucp.crime_id, c.name, c.crime_key,
              ucp.attempts, ucp.successes, ucp.crime_level
       FROM user_crime_progress ucp
       JOIN crimes c ON c.id = ucp.crime_id
       WHERE ucp.user_id = $1
       ORDER BY ucp.attempts DESC LIMIT 1`,
        [user.id],
      ),

      // Marriage info
      pool.query(
        `SELECT
         m.id             AS marriage_id,
         m.status         AS marriage_status,
         m.wedding_date,
         m.wedding_donation::text AS wedding_donation,
         m.is_church_day_wedding,
         m.honeymoon_completed,
         m.blessing_expires_at,
         rt.name          AS ring_name,
         rt.slug          AS ring_slug,
         rt.rarity        AS ring_rarity,
         rt.icon_color    AS ring_color,
         CASE
           WHEN m.player1_id = $1 THEN u2.username
           ELSE u1.username
         END              AS spouse_name,
         CASE
           WHEN m.player1_id = $1 THEN u2.id
           ELSE u1.id
         END              AS spouse_id,
         EXTRACT(DAY FROM NOW() - m.wedding_date)::int AS days_together
       FROM marriages m
       JOIN ring_types rt ON rt.id = m.ring_type_id
       JOIN users u1 ON u1.id = m.player1_id
       JOIN users u2 ON u2.id = m.player2_id
       WHERE (m.player1_id = $1 OR m.player2_id = $1)
         AND m.status IN ('active', 'widowed')
       LIMIT 1`,
        [user.id],
      ),

      // PvP stats
      pool.query(
        `SELECT
         COUNT(*)::int                                              AS total_attacks,
         COUNT(*) FILTER (WHERE result = 'mugged')::int            AS total_mugged,
         COUNT(*) FILTER (WHERE result = 'hospitalized')::int      AS total_hospitalized,
         COALESCE(SUM(money_stolen), 0)::text                      AS total_stolen
       FROM pvp_attacks WHERE attacker_id = $1`,
        [user.id],
      ),
    ]);

    res.json({
      user,
      crimeStats: crimeStatsR.rows[0] ?? {
        total_crimes: 0,
        total_attempts: 0,
        total_successes: 0,
        total_failures: 0,
        total_crit_failures: 0,
      },
      topCrime: topCrimeR.rows[0] ?? null,
      marriage: marriageR.rows[0] ?? null,
      pvpStats: pvpStatsR.rows[0] ?? {
        total_attacks: 0,
        total_mugged: 0,
        total_hospitalized: 0,
        total_stolen: "0",
      },
    });
  }),
);

export default router;
