/**
 * headhuntRoutes.ts
 *
 * GET  /headhunt/board/public        → Board 1: red headhunts
 * GET  /headhunt/board/underworld    → Board 2: friends/faction/NPC
 * GET  /headhunt/on-me               → headhunts targeting you
 * GET  /headhunt/my                  → your placed headhunts
 * GET  /headhunt/stats/:username     → profile headhunt stats
 * POST /headhunt/place               → place a headhunt
 * POST /headhunt/reveal/:id          → reveal anonymous placer (church)
 */

import { Router }              from "express";
import { verifyFirebaseToken }  from "../middleware/firebaseAuth";
import { checkBanStatus }       from "../middleware/banCheck";
import { bankLimiter, authMeLimiter } from "../middleware/rateLimiter";
import { noCache, shortCache }  from "../middleware/cacheHeaders";
import { idempotencyCheck }     from "../middleware/idempotency";
import { asyncHandler }         from "../utils/asyncHandler";
import { validate }             from "../middleware/validate";
import { pool }                 from "../config/database";
import { NotFoundError }        from "../utils/errors";
import { getPagination, buildPaginatedResponse } from "../utils/pagination";
import { z }                    from "zod";
import {
  placeHeadhunt,
  revealHeadhuntPlacer,
  getHeadhuntsOnMe,
  getMyHeadhunts,
  getPublicBoard,
  getUnderworldBoard,
  getHeadhuntStats,
} from "../services/headhuntService";

const router = Router();

async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid]
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

const placeSchema = z.object({
  body: z.object({
    targetUsername: z.string().min(3).max(20),
    amount:         z.coerce.number().int().min(1),
  }),
});

// ── PUBLIC (no auth needed) ───────────────────────────────────

router.get("/board/public", shortCache, asyncHandler(async (req, res) => {
  const { limit, offset, page } = getPagination(req);
  const result = await getPublicBoard(limit, offset);
  res.json(buildPaginatedResponse(result.headhunts, result.total, { page, limit, offset }));
}));

// ── AUTH REQUIRED ─────────────────────────────────────────────

router.use(verifyFirebaseToken, checkBanStatus);

router.get("/board/underworld", noCache, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await getUnderworldBoard(userId);
  res.json(result);
}));

router.get("/on-me", authMeLimiter, noCache, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await getHeadhuntsOnMe(userId);
  res.json(result);
}));

router.get("/my", authMeLimiter, noCache, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await getMyHeadhunts(userId);
  res.json(result);
}));

router.get("/stats/:username", shortCache, asyncHandler(async (req, res) => {
  const username = req.params["username"]!;
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
    [username]
  );
  if (!r.rows[0]) throw new NotFoundError("Player");
  const stats = await getHeadhuntStats(r.rows[0].id);
  res.json(stats);
}));

router.post(
  "/place",
  bankLimiter,
  validate(placeSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { targetUsername, amount } = req.body as {
      targetUsername: string; amount: number;
    };
    const result = await placeHeadhunt(userId, targetUsername, amount);
    res.status(201).json(result);
  })
);

router.post(
  "/reveal/:id",
  bankLimiter,
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId     = await resolveUserId(req.firebaseUser!.uid);
    const headhuntId = parseInt(req.params["id"]!, 10);
    if (isNaN(headhuntId)) throw new NotFoundError("Headhunt");
    const result = await revealHeadhuntPlacer(userId, headhuntId);
    res.json(result);
  })
);

export default router;
