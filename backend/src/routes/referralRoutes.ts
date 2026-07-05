import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { referralLimiter } from "../middleware/rateLimiter";
import { noCache } from "../middleware/cacheHeaders";
import { validate } from "../middleware/validate";
import { idempotencyCheck } from "../middleware/idempotency";
import { asyncHandler } from "../utils/asyncHandler";
import { pool } from "../config/database";
import { NotFoundError } from "../utils/errors";
import { referralApplySchema } from "../utils/schemas";
import {
  generateReferralCode,
  applyReferralCode,
  getReferralStats,
} from "../services/referralService";

const router = Router();
router.use(noCache);

// ── GET /my-code — get your permanent referral code ───────────
router.get(
  "/my-code",
  verifyFirebaseToken,
  referralLimiter,
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const userR = await pool.query<{ id: number }>(
      `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const code = await generateReferralCode(userR.rows[0].id);
    res.json({ referralCode: code });
  }),
);

// ── POST /apply — use a referral code at registration ─────────
router.post(
  "/apply",
  verifyFirebaseToken,
  referralLimiter,
  validate(referralApplySchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const { code } = req.body as { code: string };
    const userR = await pool.query<{ id: number }>(
      `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const result = await applyReferralCode(userR.rows[0].id, code);
    res.json(result);
  }),
);

// ── GET /stats — your referral dashboard ──────────────────────
router.get(
  "/stats",
  verifyFirebaseToken,
  referralLimiter,
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const userR = await pool.query<{ id: number }>(
      `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const stats = await getReferralStats(userR.rows[0].id);
    res.json(stats);
  }),
);

export default router;
