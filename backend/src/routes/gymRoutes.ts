import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { bankLimiter as gymLimiter } from "../middleware/rateLimiter";
import { checkBanStatus } from "../middleware/banCheck";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../utils/asyncHandler";
import { pool } from "../config/database";
import { NotFoundError } from "../utils/errors";
import { noCache } from "../middleware/cacheHeaders";
import { z } from "zod";
import {
  train,
  getStats,
  getAvailableGyms,
  getSubscribedGyms,
  subscribeToGym,
} from "../services/gymService";

const trainSchema = z.object({
  stat: z.enum(["strength", "speed", "defense", "dexterity"]),
  gymId: z.number().int().positive(),
});

const subscribeSchema = z.object({
  gymId: z.number().int().positive(),
});

const router = Router();

router.use(verifyFirebaseToken);
router.use(checkBanStatus);
router.use(gymLimiter);
router.use(noCache);

// ── Helpers ───────────────────────────────────────────────────
async function getUserId(uid: string): Promise<number> {
  const r = await pool.query(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid],
  );
  if (r.rows.length === 0) throw new NotFoundError("User");
  return (r.rows[0] as { id: number }).id;
}

// ── GET /gym — current stats ──────────────────────────────────
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = await getUserId(req.firebaseUser!.uid);
    const stats = await getStats(userId);
    res.json(stats);
  }),
);

// ── GET /gym/available — all gyms user can see ────────────────
router.get(
  "/available",
  asyncHandler(async (req, res) => {
    const userId = await getUserId(req.firebaseUser!.uid);
    const gyms = await getAvailableGyms(userId);
    res.json(gyms);
  }),
);

// ── GET /gym/subscriptions — gyms user is subscribed to ───────
router.get(
  "/subscriptions",
  asyncHandler(async (req, res) => {
    const userId = await getUserId(req.firebaseUser!.uid);
    const gyms = await getSubscribedGyms(userId);
    res.json(gyms);
  }),
);

// ── POST /gym/subscribe — join a gym ──────────────────────────
router.post(
  "/subscribe",
  validate(subscribeSchema),
  asyncHandler(async (req, res) => {
    const userId = await getUserId(req.firebaseUser!.uid);
    const { gymId } = req.body as { gymId: number };
    const result = await subscribeToGym(userId, gymId);
    res.status(201).json(result);
  }),
);

// ── POST /gym/train — train a stat ───────────────────────────
router.post(
  "/train",
  validate(trainSchema),
  asyncHandler(async (req, res) => {
    const userId = await getUserId(req.firebaseUser!.uid);
    const { gymId, stat } = req.body as { gymId: number; stat: string };
    const result = await train(userId, gymId, stat);
    res.json(result);
  }),
);

export default router;
