// ============================================================
// AUTH ROUTES — UNDERCITY
// All auth endpoints: register, login, logout, delete, verify.
// ============================================================

import { Router } from "express";
import { randomBytes } from "crypto";
import { verifyFirebaseToken, revokeUserSession } from "../middleware/firebaseAuth";
import {
  authSyncLimiter,
  authMeLimiter,
  usernameCheckLimiter,
  accountDeleteLimiter,
  logoutLimiter,
  resendVerifyLimiter,
} from "../middleware/rateLimiter";
import { validate } from "../middleware/validate";
import { noCache } from "../middleware/cacheHeaders";
import { syncUserSchema, checkUsernameSchema } from "../utils/schemas";
import { asyncHandler } from "../utils/asyncHandler";
import { pool } from "../config/database";
import { getRequestLogger } from "../utils/logger";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors";
import { getEmailQueue } from "../queues/index";
import { invalidateBanCache } from "../middleware/banCheck";
import { invalidateRoleCache } from "../middleware/requireAdmin";
import { invalidateUserCache } from "../services/userCache";

const router = Router();
router.use(noCache);

// ── Field sets ────────────────────────────────────────────────
const USER_FIELDS = `
  id, firebase_uid, email, username,
  level, money, credits,
  nerve, max_nerve,
  life, max_life,
  energy, max_energy,
  happiness,
  jail_until, hospital_until, federal_jail_until,
  last_crime_at, last_seen_at,
  onboarding_completed, onboarding_completed_at,
  is_admin, is_developer, is_moderator,
  user_tier, tier_expires_at,
  created_at
`;

// ── Constants ─────────────────────────────────────────────────
const NEW_USER_DEFAULTS = {
  money: 750,
  level: 1,
  credits: 0,
  nerve: 30,
  max_nerve: 30,
  life: 100,
  max_life: 100,
  energy: 100,
  max_energy: 100,
  happiness: 100,
} as const;

const REFERRAL_BONUS_MONEY = 500;
const ONBOARDING_BONUS_MONEY = 250;
const REFERRAL_REWARD_MONEY = 250;

// ── Helpers ───────────────────────────────────────────────────
function generateBaseUsername(email: string | undefined): string {
  const base = (email ?? "user")
    .split("@")[0]!
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 16);
  return base.length >= 3 ? base : `user${Date.now() % 100000}`;
}

function generateFallbackUsername(base: string): string {
  const suffix = String(Math.floor(Math.random() * 9000) + 1000);
  return base.slice(0, 16) + suffix;
}

function generateReferralCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

async function validateUsername(username: string): Promise<void> {
  if (username.length < 3 || username.length > 20) {
    throw new ValidationError("Username must be 3-20 characters");
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
    throw new ValidationError("Username may only contain letters, numbers, _ and -");
  }

  try {
    const { isValidUsername } = (await import("../utils/profanityFilter")) as {
      isValidUsername: (u: string) => { valid: boolean; reason?: string };
    };
    const check = isValidUsername(username);
    if (!check.valid) throw new ValidationError(check.reason ?? "Invalid username");
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    // profanity filter optional — continue
  }
}

// ── POST /sync ────────────────────────────────────────────────
// Register new user or return existing user
router.post(
  "/sync",
  authSyncLimiter,
  verifyFirebaseToken,
  validate(syncUserSchema),
  asyncHandler(async (req, res) => {
    const log = getRequestLogger(req.requestId);
    const { uid, email } = req.firebaseUser!;
    const { username, referral } = req.body as {
      username?: string;
      referral?: string;
    };

    // Return existing user
    const existing = await pool.query(
      `SELECT ${USER_FIELDS} FROM users
       WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
      [uid],
    );

    if (existing.rows.length > 0) {
      log.debug("Auth sync — existing user", { uid: uid.substring(0, 8) });
      res.json(existing.rows[0]);
      return;
    }

    // Resolve username
    let resolvedUsername = username?.trim();
    if (!resolvedUsername) {
      resolvedUsername = generateBaseUsername(email);
    }

    await validateUsername(resolvedUsername);

    // Generate referral code for new user
    const referralCode = generateReferralCode();

    const insertUser = async (usernameToUse: string) =>
      pool.query(
        `INSERT INTO users (
           firebase_uid, email, username,
           money, level, credits,
           nerve, max_nerve,
           life, max_life,
           energy, max_energy,
           happiness,
           jail_until, hospital_until, federal_jail_until,
           last_crime_at, onboarding_completed,
           referral_code
         )
         VALUES (
           $1, $2, $3,
           $4, $5, $6,
           $7, $8,
           $9, $10,
           $11, $12,
           $13,
           NULL, NULL, NULL,
           NULL, FALSE,
           $14
         )
         RETURNING ${USER_FIELDS}`,
        [
          uid,
          email,
          usernameToUse,
          NEW_USER_DEFAULTS.money,
          NEW_USER_DEFAULTS.level,
          NEW_USER_DEFAULTS.credits,
          NEW_USER_DEFAULTS.nerve,
          NEW_USER_DEFAULTS.max_nerve,
          NEW_USER_DEFAULTS.life,
          NEW_USER_DEFAULTS.max_life,
          NEW_USER_DEFAULTS.energy,
          NEW_USER_DEFAULTS.max_energy,
          NEW_USER_DEFAULTS.happiness,
          referralCode,
        ],
      );

    let newUser: Awaited<ReturnType<typeof insertUser>>;
    let usernameUsed = resolvedUsername;

    try {
      newUser = await insertUser(resolvedUsername);
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code !== "23505") throw err;

      if (username?.trim()) {
        throw new ConflictError("Username is already taken");
      }

      const fallback = generateFallbackUsername(resolvedUsername);
      usernameUsed = fallback;

      try {
        newUser = await insertUser(fallback);
      } catch (err2: unknown) {
        const pgErr2 = err2 as { code?: string };
        if (pgErr2.code === "23505") {
          throw new ConflictError("Username is already taken. Please choose a different one.");
        }
        throw err2;
      }
    }

    const newUserId = (newUser.rows[0] as { id: number }).id;

    // Process referral if provided
    if (referral) {
      void processReferral(newUserId, referral, uid).catch((err) => {
        log.warn("Referral processing failed", {
          uid: uid.substring(0, 8),
          referralCode: referral,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    // Audit log
    void pool
      .query(
        `INSERT INTO admin_audit_log
         (admin_firebase_uid, action_type, details, ip_address)
       VALUES ($1, 'USER_REGISTERED', $2, $3)`,
        [
          "system",
          JSON.stringify({ username: usernameUsed, uid: uid.substring(0, 8) }),
          req.ip ?? "unknown",
        ],
      )
      .catch(() => {});

    // Welcome email
    if (email) {
      void getEmailQueue()
        .add("email", { type: "welcome", to: email, username: usernameUsed })
        .catch(() => {});
    }

    log.info("New user registered", {
      username: usernameUsed,
      uid: uid.substring(0, 8),
    });

    res.status(201).json(newUser.rows[0]);
  }),
);

// ── GET /me ───────────────────────────────────────────────────
// Return current authenticated user
router.get(
  "/me",
  authMeLimiter,
  verifyFirebaseToken,
  asyncHandler(async (req, res) => {
    const { uid } = req.firebaseUser!;

    const result = await pool.query(
      `SELECT ${USER_FIELDS} FROM users
       WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
      [uid],
    );

    if (result.rows.length === 0) throw new NotFoundError("User");

    res.json(result.rows[0]);
  }),
);

// ── POST /onboarding-complete ─────────────────────────────────
// Mark onboarding done + give starter bonus
router.post(
  "/onboarding-complete",
  authMeLimiter,
  verifyFirebaseToken,
  asyncHandler(async (req, res) => {
    const { uid } = req.firebaseUser!;

    const userResult = await pool.query<{
      id: number;
      onboarding_completed: boolean;
      has_referral: boolean;
    }>(
      `SELECT
         u.id,
         u.onboarding_completed,
         EXISTS(
           SELECT 1 FROM referrals r WHERE r.referred_id = u.id
         ) AS has_referral
       FROM users u
       WHERE u.firebase_uid = $1
         AND u.deleted_at   IS NULL
       LIMIT 1`,
      [uid],
    );

    if (userResult.rows.length === 0) throw new NotFoundError("User");

    const user = userResult.rows[0]!;

    // Idempotent — already completed
    if (user.onboarding_completed) {
      res.json({
        message: "Onboarding already completed.",
        onboarding_completed: true,
        bonus: 0,
      });
      return;
    }

    // Calculate bonus
    const bonus = ONBOARDING_BONUS_MONEY + (user.has_referral ? REFERRAL_BONUS_MONEY : 0);

    await pool.query(
      `UPDATE users
       SET onboarding_completed    = TRUE,
           onboarding_completed_at = NOW(),
           money                   = money + $2,
           updated_at              = NOW()
       WHERE firebase_uid = $1
         AND deleted_at   IS NULL`,
      [uid, bonus],
    );

    await invalidateUserCache(uid);

    res.json({
      message: "Onboarding complete. Welcome to the Undercity.",
      onboarding_completed: true,
      bonus,
      bonus_breakdown: {
        base_bonus: ONBOARDING_BONUS_MONEY,
        referral_bonus: user.has_referral ? REFERRAL_BONUS_MONEY : 0,
      },
    });
  }),
);

// ── GET /check-username/:username ─────────────────────────────
// Check username availability
router.get(
  "/check-username/:username",
  usernameCheckLimiter,
  validate(checkUsernameSchema),
  asyncHandler(async (req, res) => {
    const username = String(req.params["username"] ?? "");

    if (username.length < 3 || username.length > 20) {
      res.json({ available: false, reason: "Must be 3-20 characters" });
      return;
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
      res.json({ available: false, reason: "Only letters, numbers, _ and - allowed" });
      return;
    }

    try {
      const { isValidUsername } = (await import("../utils/profanityFilter")) as {
        isValidUsername: (u: string) => { valid: boolean; reason?: string };
      };
      const check = isValidUsername(username);
      if (!check.valid) {
        res.json({ available: false, reason: check.reason });
        return;
      }
    } catch {
      /* profanity filter optional */
    }

    const result = await pool.query(
      `SELECT id FROM users
       WHERE LOWER(username) = LOWER($1)
         AND deleted_at IS NULL
       LIMIT 1`,
      [username],
    );

    res.json({ available: result.rows.length === 0 });
  }),
);

// ── POST /logout ──────────────────────────────────────────────
// Explicit logout — revoke session + clear caches
router.post(
  "/logout",
  logoutLimiter,
  verifyFirebaseToken,
  asyncHandler(async (req, res) => {
    const { uid } = req.firebaseUser!;

    await Promise.allSettled([
      revokeUserSession(uid),
      invalidateBanCache(uid),
      invalidateRoleCache(uid),
      invalidateUserCache(uid),
    ]);

    res.json({ message: "Logged out successfully." });
  }),
);

// ── POST /resend-verification ─────────────────────────────────
// Resend email verification (uses Firebase Admin)
router.post(
  "/resend-verification",
  resendVerifyLimiter,
  verifyFirebaseToken,
  asyncHandler(async (req, res) => {
    const { uid, email } = req.firebaseUser!;

    if (!email) {
      throw new ValidationError("No email address on this account.");
    }

    // Queue email via our email worker
    void getEmailQueue()
      .add("email", {
        type: "verify_email",
        to: email,
        uid,
      })
      .catch(() => {});

    res.json({
      message: "Verification email sent. Check your inbox.",
    });
  }),
);

// ── DELETE /account ───────────────────────────────────────────
// GDPR self-deletion
router.delete(
  "/account",
  accountDeleteLimiter,
  authMeLimiter,
  verifyFirebaseToken,
  asyncHandler(async (req, res) => {
    const { uid, email } = req.firebaseUser!;
    const { confirm } = req.body as { confirm?: string };

    if (confirm !== "DELETE MY ACCOUNT") {
      throw new ValidationError('Send { "confirm": "DELETE MY ACCOUNT" } to confirm deletion');
    }

    const userResult = await pool.query<{ id: number; username: string }>(
      `SELECT id, username FROM users
       WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
      [uid],
    );

    if (userResult.rows.length === 0) throw new NotFoundError("User");

    const user = userResult.rows[0]!;

    await pool.query(
      `UPDATE users
       SET deleted_at      = NOW(),
           deletion_reason = 'Player self-deletion via /api/auth/account',
           email           = $2,
           username        = $3,
           is_hard_banned  = TRUE,
           updated_at      = NOW()
       WHERE firebase_uid = $1`,
      [uid, `deleted_${Date.now()}@deleted.invalid`, `deleted_${user.id}`],
    );

    await Promise.allSettled([
      revokeUserSession(uid),
      invalidateBanCache(uid),
      invalidateRoleCache(uid),
      invalidateUserCache(uid),
    ]);

    void pool
      .query(
        `INSERT INTO admin_audit_log
         (admin_firebase_uid, action_type, details, ip_address)
       VALUES ($1, 'PLAYER_SELF_DELETION', $2, $3)`,
        [uid, JSON.stringify({ userId: user.id, username: user.username }), req.ip ?? "unknown"],
      )
      .catch(() => {});

    if (email && user.username) {
      void getEmailQueue()
        .add("email", {
          type: "ban_notice",
          to: email,
          username: user.username,
          reason: "Account deletion requested by you.",
        })
        .catch(() => {});
    }

    res.json({
      message: "Account deleted. Personal data will be purged within 30 days.",
      deleted_at: new Date().toISOString(),
    });
  }),
);

// ── Helpers ───────────────────────────────────────────────────

async function processReferral(
  newUserId: number,
  referralCode: string,
  _newUid: string,
): Promise<void> {
  const referrerResult = await pool.query<{ id: number; firebase_uid: string }>(
    `SELECT id, firebase_uid FROM users
     WHERE referral_code = $1
       AND deleted_at    IS NULL
     LIMIT 1`,
    [referralCode],
  );

  if (referrerResult.rows.length === 0) return;

  const referrer = referrerResult.rows[0]!;

  // Prevent self-referral
  if (referrer.id === newUserId) return;

  // Record referral
  await pool.query(
    `INSERT INTO referrals (referrer_id, referred_id, referral_code, reward_given)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT DO NOTHING`,
    [referrer.id, newUserId, referralCode],
  );

  // Reward referrer
  await pool.query(
    `UPDATE users
     SET money      = money + $1,
         updated_at = NOW()
     WHERE id = $2`,
    [REFERRAL_REWARD_MONEY, referrer.id],
  );

  await invalidateUserCache(referrer.firebase_uid);
}

export default router;
