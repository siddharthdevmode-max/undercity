/**
 * creditRoutes.ts
 *
 * GET  /credits           → credits balance + costs + slot info
 * GET  /credits/history   → credit transaction history
 * POST /credits/spend     → spend credits on an action
 */

import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { checkBanStatus } from "../middleware/banCheck";
import { bankLimiter } from "../middleware/rateLimiter";
import { noCache } from "../middleware/cacheHeaders";
import { idempotencyCheck } from "../middleware/idempotency";
import { asyncHandler } from "../utils/asyncHandler";
import { validate } from "../middleware/validate";
import { pool } from "../config/database";
import { NotFoundError } from "../utils/errors";
import { getPagination, buildPaginatedResponse } from "../utils/pagination";
import { z } from "zod";
import {
  getCreditsInfo,
  getCreditHistory,
  spendCredits,
  type SpendAction,
} from "../services/creditService";

const router = Router();
router.use(verifyFirebaseToken, checkBanStatus, noCache);

async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid],
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

const spendSchema = z.object({
  body: z.object({
    action: z.enum([
      "energy_refill",
      "nerve_refill",
      "casino_refill",
      "expand_friends",
      "expand_enemies",
      "expand_targets",
    ]),
  }),
});

// GET /credits — balance + costs + slots
router.get(
  "/",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const info = await getCreditsInfo(userId);
    res.json(info);
  }),
);

// GET /credits/history — transaction log
router.get(
  "/history",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { limit, offset, page } = getPagination(req);
    const result = await getCreditHistory(userId, limit, offset);
    res.json(buildPaginatedResponse(result.transactions, result.total, { page, limit, offset }));
  }),
);

// POST /credits/spend — spend credits on action
router.post(
  "/spend",
  bankLimiter,
  validate(spendSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { action } = req.body as { action: SpendAction };
    const result = await spendCredits(userId, action);
    res.json(result);
  }),
);

export default router;
