import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { bankLimiter as calendarLimiter } from "../middleware/rateLimiter";
import { noCache } from "../middleware/cacheHeaders";
import { validate } from "../middleware/validate";
import { idempotencyCheck } from "../middleware/idempotency";
import { asyncHandler } from "../utils/asyncHandler";
import { pool } from "../config/database";
import { NotFoundError } from "../utils/errors";
import { z } from "zod";
import {
  getGeneralEvents,
  getPersonalEvents,
  createPersonalEvent,
  updatePersonalEvent,
  deletePersonalEvent,
} from "../services/calendarService";

const eventSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().max(1000).default(""),
  eventDate: z.string(),
});

const router = Router();
router.use(noCache);

// ── General Calendar (public) ─────────────────────────────────

router.get(
  "/general",
  asyncHandler(async (req, res) => {
    const month = (req.query["month"] as string) || new Date().toISOString().slice(0, 7);
    const events = await getGeneralEvents(month);
    res.json({ events });
  }),
);

// ── Personal Calendar (auth required) ─────────────────────────

router.get(
  "/personal",
  verifyFirebaseToken,
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const userR = await pool.query(
      "SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL",
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const month = (req.query["month"] as string) || new Date().toISOString().slice(0, 7);
    const events = await getPersonalEvents(userR.rows[0].id, month);
    res.json({ events });
  }),
);

router.post(
  "/personal",
  verifyFirebaseToken,
  calendarLimiter,
  validate(eventSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const userR = await pool.query(
      "SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL",
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const { title, description, eventDate } = req.body as {
      title: string;
      description: string;
      eventDate: string;
    };
    const event = await createPersonalEvent(userR.rows[0].id, title, description, eventDate);
    res.status(201).json(event);
  }),
);

router.put(
  "/personal/:id",
  verifyFirebaseToken,
  calendarLimiter,
  validate(eventSchema),
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const userR = await pool.query(
      "SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL",
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    const { title, description, eventDate } = req.body as {
      title: string;
      description: string;
      eventDate: string;
    };
    const event = await updatePersonalEvent(
      parseInt(req.params["id"]!, 10),
      userR.rows[0].id,
      title,
      description,
      eventDate,
    );
    res.json(event);
  }),
);

router.delete(
  "/personal/:id",
  verifyFirebaseToken,
  calendarLimiter,
  asyncHandler(async (req, res) => {
    const uid = req.firebaseUser!.uid;
    const userR = await pool.query(
      "SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL",
      [uid],
    );
    if (userR.rows.length === 0) throw new NotFoundError("User");
    await deletePersonalEvent(parseInt(req.params["id"]!, 10), userR.rows[0].id);
    res.status(204).send();
  }),
);

export default router;
