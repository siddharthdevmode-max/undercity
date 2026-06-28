import { pool } from "../config/database";
import { redis } from "../config/redis";
import { logger } from "../utils/logger";

const CACHE_TTL_SECONDS = 60;
const CACHE_PREFIX = "immune:";

export async function isImmuneFromUAC(firebaseUid: string): Promise<boolean> {
  if (!firebaseUid) return false;

  const cacheKey = `${CACHE_PREFIX}${firebaseUid}`;

  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) return cached === "1";
  } catch (err) {
    logger.warn("immunity cache read failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const result = await pool.query<{ is_admin: boolean; is_developer: boolean }>(
      `SELECT is_admin, is_developer FROM users WHERE firebase_uid = $1 LIMIT 1`,
      [firebaseUid],
    );

    const row = result.rows[0];
    const immune = !!(row && (row.is_admin || row.is_developer));

    try {
      await redis.set(cacheKey, immune ? "1" : "0", "EX", CACHE_TTL_SECONDS);
    } catch {
      // Immunity check failed — default to no immunity
    }

    return immune;
  } catch (err) {
    logger.error("immunity DB check failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return false; // fail-safe: not immune
  }
}

export async function invalidateImmunityCache(firebaseUid: string): Promise<void> {
  try {
    await redis.del(`${CACHE_PREFIX}${firebaseUid}`);
  } catch (err) {
    logger.warn("immunity cache invalidation failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
