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
import { z } from "zod";
import {
  listCities,
  buyTicket,
  getTravelStatus,
  returnHome,
  getCurrentWeekGroup,
  getWeekEndTime,
} from "../services/travelService";

const router = Router();
router.use(noCache);

async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid],
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

const buyTicketSchema = z.object({
  body: z.object({
    cityId: z.coerce.number().int().positive(),
    transport: z
      .enum([
        "economy",
        "airstrip",
        "private_jet",
        "airstrip_jet",
        "business",
        "super_vip",
        "yacht",
        "big_yacht",
        "cruise",
      ])
      .default("economy"),
  }),
});

router.get(
  "/schedule",
  asyncHandler(async (_req, res) => {
    const weekGroup = getCurrentWeekGroup();
    const weekEndsAt = getWeekEndTime();

    const citiesR = await pool.query(
      `SELECT id, name, country, region, transport_type, flight_cost, flight_time,
            min_level, has_gym, has_bank, has_rehab, has_honeymoon
     FROM cities WHERE is_active = TRUE AND week_group = $1
     ORDER BY flight_cost ASC`,
      [weekGroup],
    );

    res.json({
      currentWeek: weekGroup,
      weekEndsAt: weekEndsAt.toISOString(),
      cities: citiesR.rows,
    });
  }),
);

router.use(verifyFirebaseToken, checkBanStatus);

router.get(
  "/cities",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await listCities(userId);
    res.json(result);
  }),
);

router.post(
  "/buy-ticket",
  bankLimiter,
  validate(buyTicketSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { cityId, transport } = req.body as { cityId: number; transport: string };
    const result = await buyTicket(userId, cityId, transport as Parameters<typeof buyTicket>[2]);
    res.status(201).json(result);
  }),
);

router.get(
  "/status",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await getTravelStatus(userId);
    res.json(result);
  }),
);

router.post(
  "/return",
  bankLimiter,
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await returnHome(userId);
    res.json(result);
  }),
);

export default router;
